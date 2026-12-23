/**
 * [2026년 에너지총조사 수송부문 실태조사 - 영업용 개인택시·개인화물 (PID=S21756wrhm32)]
 * Playwright Headless SP7 설문 자동화 실행 엔진
 * - 플랫폼: GIFT(gift.globalri.it) ➔ svybx.kr/sp7/S21756wrhm32/
 * - 핵심 보정:
 *   1) 신규 발급 CAPI_ 슬롯의 svyF003.asp A3 hidden 공백 버그(frmChkExecA3 미정의 / D1·D3 분기 누락) 자동 보정
 *   2) svyF008(D1 화물) · svyF010(D3 택시) RepeatDataModuleBeta 동적 행 추가(getSubIdx ➔ 저장 ➔ 완료확인)
 *   3) KEEI 에너지수지(연간소비량 == 연간주행거리 ÷ 평균연비) 런타임 재산출 및 정책 오버라이드 반영
 *   4) 기본 안전 원칙(대전제 10번): Out.asp 직전 최종 문항(개인택시 svyF017 E7 / 개인화물 svyF015 E5) 입력 후 99% 안전 대기
 */
import fs from 'fs';
import path from 'path';
import { launchChromium } from '../utils/chromium-launcher.js';
import { logger } from '../utils/logger.js';
import {
  ENERGY_TRANSPORT_COMMERCIAL_PID,
  ENERGY_TRANSPORT_COMMERCIAL_SURVEY_BASE_URL,
  computeCommercialEnergyBalance
} from './energy-transport-commercial-scraper.js';

function generateTestResid(prefix = 'TTX') {
  const ts = String(Date.now()).slice(-5);
  const rnd = Math.floor(100 + Math.random() * 900);
  return `${prefix}_${ts}${rnd}`;
}

function sanitizeSp7Text(val, fallback = '') {
  const cleaned = String(val ?? fallback)
    .replace(/[^0-9A-Za-z가-힣\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || fallback;
}

/**
 * 캠페인 STEP 2 오토서베이 가이드 정책 오버라이드 반영 런타임 슬롯 계산
 */
export function resolveRuntimeCommercialSlot(slot = {}, policy = {}) {
  const s = { ...slot };
  const p = policy && typeof policy === 'object' ? policy : {};
  const seq = Number(s.seq || s.index || 1);
  const forceOverride = Boolean(p.forcePolicyOverride);

  const kmScalePct = Number(p.kmScalePct) || 100;
  const effScalePct = Number(p.effScalePct) || 100;

  // 택시 전기 비중 오버라이드 (슬롯에 고유 연료·차종이 미지정되었거나 forcePolicyOverride=true일 때만 적용하여 쿼터 원본 보존)
  const hasExplicitFuelSpec = Boolean(s.fuelLabel || s.d3_3 || s.d1_4);
  if (s.sectorCode === 'TAXI' && (forceOverride || !hasExplicitFuelSpec) && p.taxiEvSharePct !== undefined && p.taxiEvSharePct !== '') {
    const evPct = Math.min(100, Math.max(0, Number(p.taxiEvSharePct)));
    const wantEv = ((seq * 29) % 100) < evPct;
    if (wantEv && s.d3_3 !== '5') {
      s.d3_1 = '4';
      s.d3_3 = '5';
      s.fuelLabel = '전기';
      s.fuelUnitCode = '4';
      s.effUnitCode = '4';
      s.fuelEff = '4.8';
      s.e1Code = '1';
      s.e6Code = '2';
      s.e7_1 = '1';
    } else if (!wantEv && s.d3_3 === '5') {
      s.d3_1 = '3';
      s.d3_3 = '2';
      s.fuelLabel = 'LPG';
      s.fuelUnitCode = '1';
      s.effUnitCode = '1';
      s.fuelEff = '8.1';
      s.e1Code = '4';
      s.e7_1 = '3';
    }
  }

  // 주행·연비 배율이 100%이고 쿼터에 이미 정합 산출된 연간소비량이 있으면 원본 그대로 보존
  if (kmScalePct !== 100 || effScalePct !== 100 || !s.annualKm || !s.fuelEff || !s.annualFuelAmt) {
    const balanced = computeCommercialEnergyBalance({
      sectorCode: s.sectorCode || 'TAXI',
      annualKm: Number(s.annualKm) || (s.sectorCode === 'TAXI' ? 54000 : 45000),
      fuelEff: Number(s.fuelEff) || (s.sectorCode === 'TAXI' ? 8.1 : 7.8),
      tonRange: [Number(s.annualTransportAmt || 300), Number(s.annualTransportAmt || 300)],
      kmScalePct,
      effScalePct,
      seq
    });

    s.annualKm = balanced.annualKm;
    s.fuelEff = balanced.fuelEff;
    s.annualFuelAmt = balanced.annualFuelAmt;
    s.avgKmPerVehicle = balanced.avgKmPerVehicle;
    s.annualTransportAmt = balanced.annualTransportAmt;
  } else {
    s.annualKm = Number(s.annualKm);
    s.annualFuelAmt = Number(s.annualFuelAmt);
    s.avgKmPerVehicle = Number(s.avgKmPerVehicle || s.annualKm);
    s.annualTransportAmt = Number(s.annualTransportAmt);
  }

  // 슬롯별 다변화된 객관식 응답(E1~E7) 보존: 슬롯 값이 비어 있거나 forcePolicyOverride=true일 때만 정책 기본값 적용
  if ((forceOverride || !s.e1Code) && p.e1DefaultPolicy && p.e1DefaultPolicy !== 'AUTO' && s.d3_3 !== '5' && s.d1_4 !== '5') {
    s.e1Code = String(p.e1DefaultPolicy);
  }
  if ((forceOverride || !Array.isArray(s.e3Ranks) || s.e3Ranks.length < 2) && p.e3PrimaryPair && typeof p.e3PrimaryPair === 'string' && p.e3PrimaryPair.includes(',')) {
    const parts = p.e3PrimaryPair.split(',').map(v => v.trim()).filter(Boolean);
    if (parts.length >= 2) s.e3Ranks = parts.slice(0, 2);
  }
  if ((forceOverride || !s.e4Code) && p.e4FreightPolicy && s.sectorCode === 'FREIGHT') {
    s.e4Code = String(p.e4FreightPolicy);
  }
  if ((forceOverride || !s.e5Code) && p.e5HydrogenPolicy) {
    s.e5Code = String(p.e5HydrogenPolicy);
  }
  if ((forceOverride || !s.e6Code) && p.e6TaxiTechPolicy && s.sectorCode === 'TAXI' && s.d3_3 !== '5') {
    s.e6Code = String(p.e6TaxiTechPolicy);
  }
  if ((forceOverride || !s.e7_2 || !s.e7_3) && p.e7TireGradePolicy && s.sectorCode === 'TAXI') {
    s.e7_2 = String(p.e7TireGradePolicy);
    s.e7_3 = String(p.e7TireGradePolicy);
  }

  return s;
}

async function dismissImpromptuIfPresent(page) {
  const clicked = await page.evaluate(() => {
    const btn = document.querySelector('.jqibuttons button, .jqi button');
    if (btn) {
      const txt = (document.querySelector('.jqimessage')?.innerText || '').trim();
      btn.click();
      return txt || 'dismissed';
    }
    return '';
  });
  if (clicked) {
    await page.waitForTimeout(250);
  }
  return clicked;
}

async function waitForSp7InteractivePage(page, timeoutMs = 30000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const state = await page.evaluate(() => {
        const href = window.location.href || '';
        if (/Out\.asp|gateout\.asp/i.test(href) || (/(redirect\.asp|globalri\.it)/i.test(href) && /[?&]st=/i.test(href))) {
          return { settled: true, promptError: '' };
        }
        const onloadAttr = String(document.body?.getAttribute('onload') || '');
        if (/frm\.submit/i.test(onloadAttr)) return { settled: false, promptError: '' };
        if (document.readyState !== 'complete') return { settled: false, promptError: '' };
        const hasInteractive = Boolean(
          document.querySelector('#BtnNextPage, #btnStart, #btnAddData, .jqimessage')
        );
        const promptEl = document.querySelector('.jqimessage');
        return {
          settled: hasInteractive,
          promptError: promptEl ? promptEl.innerText.trim() : ''
        };
      });
      if (state.settled) {
        await page.waitForTimeout(250);
        return state.promptError;
      }
    } catch (navErr) {
      // 연속 리다이렉트(svyF004 ➔ svyF005 ➔ svyF010 등) 중 컨텍스트 전환은 정상 대기 후 재확인
      logger.debug?.(`[SP7 연속 분기 대기중] ${navErr.message}`);
    }
    await page.waitForTimeout(220);
  }
  return '';
}

async function clickNextAndWaitNavigation(page, currentStepName) {
  const prevUrl = page.url();
  await page.evaluate(() => {
    const nextBtn = document.querySelector('#BtnNextPage, #btnStart, input[type="submit"]');
    if (nextBtn) {
      nextBtn.click();
    } else if (typeof window.frmFormChk === 'function') {
      window.frmFormChk();
    }
  });
  await page.waitForTimeout(300);

  const promptError = await waitForSp7InteractivePage(page, 30000);
  if (promptError && page.url() === prevUrl) {
    await dismissImpromptuIfPresent(page);
    throw new Error(`[${currentStepName}] 설문 유효성 알림 발생: ${promptError}`);
  }
}

async function selectSp7Radio(page, qName, value, etcText = '') {
  const ok = await page.evaluate(({ name, val, etc }) => {
    const target = document.querySelector(`input[type="radio"][name="${name}"][value="${val}"]`)
      || document.querySelector(`#obj${name}_${val}`);
    if (!target) return false;
    if (!target.checked) target.click();
    target.checked = true;
    if (typeof window.checkedtd === 'function' && typeof window.checkedcolor !== 'undefined') {
      window.checkedtd(name, window.checkedcolor, '#ffffff');
    }
    if (etc) {
      const etcInput = document.querySelector(`#obj${name}_${val}_etc`);
      if (etcInput) {
        etcInput.disabled = false;
        etcInput.className = 'b_normal';
        etcInput.value = etc;
        if (typeof window.$ !== 'undefined') {
          window.$(etcInput).prop('disabled', false).val(etc).trigger('keyup').trigger('change');
        }
      }
    }
    return true;
  }, { name: qName, val: String(value), etc: String(etcText || '') });
  await page.waitForTimeout(150);
  return ok;
}

async function selectSp7OrderRanks(page, qName, rankValues = []) {
  const maxRank = rankValues.length;
  await page.evaluate(({ name, max, choices }) => {
    if (typeof window.frmOrderReset === 'function') {
      window.frmOrderReset(name, String(max), '', '', '');
    }
    choices.forEach((choiceVal, idx) => {
      const inp = document.querySelector(`#obj${name}_${choiceVal}`);
      if (inp) {
        inp.click();
      }
      const hidden = document.querySelector(`#hiddenobj${name}_${idx + 1}`);
      if (hidden && !hidden.value) {
        hidden.value = String(choiceVal);
      }
      if (inp && !inp.value) {
        inp.value = String(idx + 1);
      }
    });
    if (typeof window.checkedtd === 'function' && typeof window.checkedcolor !== 'undefined') {
      window.checkedtd(name, window.checkedcolor, '#ffffff');
    }
  }, { name: qName, max: maxRank, choices: rankValues.map(String) });
  await page.waitForTimeout(200);
}

async function fillRepeatVehicleModule(page, slot, mode = 'TAXI') {
  // 재진입/초기화 링크에 이전 미완성·잔존 차량 행(.btnDelete)이 있으면 먼저 정리 후 현 슬롯 차량·연료를 정확히 새로 등록
  for (let delGuard = 0; delGuard < 4; delGuard++) {
    const hasDel = await page.evaluate(() => {
      const btn = document.querySelector('.btnDelete');
      if (btn) {
        btn.click();
        return true;
      }
      return false;
    });
    if (!hasDel) break;
    await page.waitForSelector('.jqibuttons button', { state: 'visible', timeout: 5000 }).catch(e => logger.debug?.(e.message));
    await page.evaluate(() => {
      const btns = Array.from(document.querySelectorAll('.jqibuttons button'));
      const yesBtn = btns.find(b => b.innerText.trim() === '예' || b.innerText.includes('확인')) || btns[0];
      if (yesBtn) yesBtn.click();
    });
    await page.waitForTimeout(450);
    await dismissImpromptuIfPresent(page);
    await page.waitForTimeout(250);
  }

  const existingCnt = await page.evaluate(() => Number(document.querySelector('#objCntComplete')?.value || 0));
  if (existingCnt < 1) {
    await page.waitForSelector('#btnAddData', { state: 'visible', timeout: 15000 });
    await page.click('#btnAddData');

    // getSubIdx AJAX 완료 및 입력 래퍼 활성화 대기
    await page.waitForFunction(
      () => {
        const saveBtn = document.querySelector('#btnSaveData');
        const subidx = document.querySelector('#subidx');
        return Boolean(saveBtn && saveBtn.offsetParent !== null && subidx && String(subidx.value || '').trim().length > 0);
      },
      null,
      { timeout: 15000 }
    );
    await page.waitForTimeout(350);

    if (mode === 'TAXI') {
      await selectSp7Radio(page, 'D3_1', slot.d3_1 || '3');
      await selectSp7Radio(page, 'D3_2', slot.d3_2 || '2');
      await selectSp7Radio(page, 'D3_3', slot.d3_3 || '2');

      await page.evaluate(({ fleet, km, fuelAmt, fuelUnit, eff, effUnit, avgKm, pax }) => {
        const $ = window.$;
        const setInput = (sel, val) => {
          const el = document.querySelector(sel);
          if (!el) return;
          el.value = String(val);
          if ($) $(el).val(String(val)).trigger('keyup').trigger('change').trigger('blur');
        };
        const setSelect = (sel, val) => {
          const el = document.querySelector(sel);
          if (!el) return;
          el.value = String(val);
          if ($) $(el).val(String(val)).trigger('change');
        };

        setInput('#objD3_4', fleet);
        // 개인택시 자동변속 차량: D3_5(수동변속 차량대수)는 min=1 제약이므로 D3_5none='1' 설정
        const d35 = document.querySelector('#objD3_5');
        if (d35) d35.value = '';
        const d35None = document.querySelector('#objD3_5none');
        if (d35None) d35None.value = '1';

        setInput('#objD3_6', km);
        setInput('#objD3_7', fuelAmt);
        setSelect('#objD3_7a', fuelUnit);
        setInput('#objD3_8', eff);
        setSelect('#objD3_8a', effUnit);
        setInput('#objD3_9', avgKm);
        setInput('#objD3_10', pax);
      }, {
        fleet: slot.fleetCount || 1,
        km: slot.annualKm,
        fuelAmt: slot.annualFuelAmt,
        fuelUnit: slot.fuelUnitCode || '1',
        eff: slot.fuelEff,
        effUnit: slot.effUnitCode || '1',
        avgKm: slot.avgKmPerVehicle || slot.annualKm,
        pax: slot.annualTransportAmt
      });
    } else {
      await selectSp7Radio(page, 'D1_1', slot.d1_1 || '1');
      await selectSp7Radio(page, 'D1_2', slot.d1_2 || '1');
      await selectSp7Radio(page, 'D1_3', slot.d1_3 || '1');
      await selectSp7Radio(page, 'D1_4', slot.d1_4 || '1');

      await page.evaluate(({ fleet, km, fuelAmt, fuelUnit, eff, effUnit, avgKm, ton }) => {
        const $ = window.$;
        const setInput = (sel, val) => {
          const el = document.querySelector(sel);
          if (!el) return;
          el.value = String(val);
          if ($) $(el).val(String(val)).trigger('keyup').trigger('change').trigger('blur');
        };
        const setSelect = (sel, val) => {
          const el = document.querySelector(sel);
          if (!el) return;
          el.value = String(val);
          if ($) $(el).val(String(val)).trigger('change');
        };

        setInput('#objD1_5', fleet);
        setInput('#objD1_6', km);
        setInput('#objD1_7', fuelAmt);
        setSelect('#objD1_7a', fuelUnit);
        setInput('#objD1_8', eff);
        setSelect('#objD1_8a', effUnit);
        setInput('#objD1_9', avgKm);
        setInput('#objD1_10', ton);
      }, {
        fleet: slot.fleetCount || 1,
        km: slot.annualKm,
        fuelAmt: slot.annualFuelAmt,
        fuelUnit: slot.fuelUnitCode || '1',
        eff: slot.fuelEff,
        effUnit: slot.effUnitCode || '1',
        avgKm: slot.avgKmPerVehicle || slot.annualKm,
        ton: slot.annualTransportAmt
      });
    }

    await page.waitForTimeout(250);
    await page.click('#btnSaveData');

    // 저장 완료 후 리스트 카운트(#objCntComplete >= 1) 갱신 대기
    await page.waitForFunction(
      () => {
        const cnt = Number(document.querySelector('#objCntComplete')?.value || 0);
        const promptMsg = document.querySelector('.jqimessage')?.innerText || '';
        return cnt >= 1 || promptMsg.includes('응답해') || promptMsg.includes('오류');
      },
      null,
      { timeout: 15000 }
    );
    await page.waitForTimeout(350);

    const afterSaveCnt = await page.evaluate(() => Number(document.querySelector('#objCntComplete')?.value || 0));
    if (afterSaveCnt < 1) {
      const errMsg = await dismissImpromptuIfPresent(page);
      throw new Error(`[${mode} 차량행 저장 실패] ${errMsg || '저장 카운트 미증가'}`);
    }
    // "저장되었습니다." 알림 닫기
    await dismissImpromptuIfPresent(page);
  }

  // #BtnNextPage 클릭 ➔ "모두 입력하셨습니까?" 확인 모달 승인 ➔ 다음 페이지 이동
  await page.click('#BtnNextPage');
  await page.waitForSelector('.jqibuttons button', { state: 'visible', timeout: 10000 });
  await page.evaluate(() => {
    const btns = Array.from(document.querySelectorAll('.jqibuttons button'));
    const confirmBtn = btns.find(b => b.innerText.includes('확인') || b.innerText.includes('예')) || btns[0];
    if (confirmBtn) confirmBtn.click();
  });
  await page.waitForTimeout(300);
  await waitForSp7InteractivePage(page, 30000);
}

/**
 * 단일 슬롯 실행 (기본: Out.asp 직전 최종 문항에서 99% 안전 대기)
 */
export async function runEnergyTransportCommercialSlot({
  slot = {},
  policy = {},
  testMode = false,
  allowFinalSubmit = false,
  screenshotsDir = '',
  onProgress = null
} = {}) {
  const effectiveSlot = resolveRuntimeCommercialSlot(slot, policy);
  const alerts = [];
  const visitedSteps = [];

  let entryUrl = '';
  let effectiveResid = '';
  if (testMode) {
    effectiveResid = generateTestResid(effectiveSlot.sectorCode === 'TAXI' ? 'TTX' : 'TFR');
    entryUrl = `${ENERGY_TRANSPORT_COMMERCIAL_SURVEY_BASE_URL}?pid=${ENERGY_TRANSPORT_COMMERCIAL_PID}&grpid=test&resid=${encodeURIComponent(effectiveResid)}&rtype=9`;
  } else {
    const boundUrl = String(effectiveSlot.slotUrl || effectiveSlot.surveyUrl || '').trim();
    const residMatch = boundUrl.match(/[?&]resid=([A-Za-z0-9_\-]+)/i);
    effectiveResid = String(effectiveSlot.capiResid || (residMatch ? residMatch[1] : '')).trim();
    if (!boundUrl || !effectiveResid) {
      throw new Error(
        `슬롯 #${effectiveSlot.seq || 1}(${effectiveSlot.respondentName || ''})에 GIFT CAPI 설문 URL이 바인딩되지 않았습니다. ` +
        `GIFT(pt-project)에서 [조사 새로 시작] ➔ [조사시작] URL을 복사하여 먼저 바인딩해 주세요.`
      );
    }
    entryUrl = boundUrl;
  }

  let browser = null;
  try {
    browser = await launchChromium({
      headless: true,
      args: ['--ignore-certificate-errors', '--disable-gpu']
    });
    const context = await browser.newContext({
      deviceMode: 'survey',
      surveyType: 'energy_transport_commercial',
      surveyDeviceSeed: String(effectiveResid || effectiveSlot?.uid || effectiveSlot?.companyName || 1),
      regionHint: String(effectiveSlot?.region || effectiveSlot?.sigungu || effectiveSlot?.sido || ''),
      viewport: { width: 1360, height: 920 },
      ignoreHTTPSErrors: true
    });

    const attachDialogLogger = (p) => {
      p.on('dialog', async (dlg) => {
        const msg = dlg.message();
        alerts.push(msg);
        logger.warn(`[영업용 수송 ALERT] ${msg}`);
        await dlg.accept().catch(e => logger.warn(`[Dialog 승인 경고] ${e.message}`));
      });
    };

    let page = await context.newPage();
    attachDialogLogger(page);

    const report = (step, pct, msg) => {
      if (typeof onProgress === 'function') {
        onProgress({ step, progress: pct, message: msg, resid: effectiveResid });
      }
    };

    report('INIT', '5%', `설문 진입 (${effectiveResid})`);
    for (let navAttempt = 1; navAttempt <= 3; navAttempt++) {
      try {
        await page.goto(entryUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
        break;
      } catch (gotoErr) {
        if (navAttempt < 3 && /crashed|closed/i.test(String(gotoErr.message || ''))) {
          logger.warn(`[영업용 수송 초기 진입 재시도 ${navAttempt}/3] ${gotoErr.message}`);
          await page.close().catch(e => logger.debug?.(e.message));
          await new Promise(r => setTimeout(r, 400));
          page = await context.newPage();
          attachDialogLogger(page);
          continue;
        }
        throw gotoErr;
      }
    }
    await page.waitForTimeout(400);

    const isAlreadyDoneAlert = () => alerts.some(a => /이미\s*(설문에\s*)?(참여|응답|완료)|완료된\s*설문/.test(a));

    if (alerts.some(a => a.includes('정상적인 접근이 아닙니다'))) {
      throw new Error(`유효하지 않은 GIFT CAPI 코드(${effectiveResid})입니다. GIFT 포털에서 실제 발급된 URL인지 확인해 주세요.`);
    }

    let stoppedAtStep = '';
    if (isAlreadyDoneAlert()) {
      stoppedAtStep = 'OUT_COMPLETE';
    } else {
      await waitForSp7InteractivePage(page, 20000);
      if (isAlreadyDoneAlert()) {
        stoppedAtStep = 'OUT_COMPLETE';
      } else {
        // 인트로(#btnStart) 버튼이 있는 경우 진입 클릭
        const hasIntroBtn = await page.evaluate(() => Boolean(document.querySelector('#btnStart')));
        if (hasIntroBtn) {
          await page.click('#btnStart');
          await page.waitForTimeout(300);
          await waitForSp7InteractivePage(page, 25000);
        }
        if (isAlreadyDoneAlert()) {
          stoppedAtStep = 'OUT_COMPLETE';
        }
      }
    }

    let stepGuard = 0;
    let interactiveCount = 0;
    let crashRecoveries = 0;
    const surveyStartedAt = Date.now();
    const rawTargetSec = testMode
      ? Math.max(0, Number(policy?.testDurationSec || 0))
      : Math.max(0, Number(policy?.targetDurationSec ?? 175));
    const jitterSec = rawTargetSec >= 60
      ? ((((Number(effectiveSlot.seq) || 1) % 5) - 2) * 3 + Math.floor(Math.random() * 9))
      : 0;
    const targetTotalMs = rawTargetSec > 0 ? Math.max(8000, (rawTargetSec + jitterSec) * 1000) : 0;

    const paceInteractiveStep = async (isFinalStep = false) => {
      interactiveCount++;
      if (targetTotalMs <= 0) return;
      const elapsedMs = Date.now() - surveyStartedAt;
      const remainingMs = targetTotalMs - elapsedMs;
      if (isFinalStep) {
        if (remainingMs > 0) {
          await page.waitForTimeout(Math.max(1500, remainingMs + 1500));
        }
        return;
      }
      if (remainingMs <= 1200) return;
      const visitsF012 = String(effectiveSlot.e1Code) === '5' || String(effectiveSlot.e1Code) === '6';
      const estTotalPages = effectiveSlot.sectorCode === 'FREIGHT'
        ? (visitsF012 ? 8 : 7)
        : (visitsF012 ? 9 : 8);
      const stepsLeft = Math.max(2, estTotalPages - interactiveCount + 1);
      const baseDelay = Math.max(2200, (remainingMs / stepsLeft) - 1000);
      const delayMs = Math.min(32000, Math.max(1500, Math.round(baseDelay * (0.88 + Math.random() * 0.24))));
      await page.waitForTimeout(delayMs);
    };

    const reopenAndResume = async (reason) => {
      crashRecoveries++;
      logger.warn(`[영업용 수송 탭 재오픈 복구 ${crashRecoveries}/6] ${reason}`);
      await page.close().catch(e => logger.debug?.(e.message));
      await new Promise(r => setTimeout(r, 450));
      page = await context.newPage();
      attachDialogLogger(page);
      await page.goto(entryUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForTimeout(400);
      await waitForSp7InteractivePage(page, 20000);
      const restartBtn = await page.evaluate(() => Boolean(document.querySelector('#btnStart')));
      if (restartBtn) {
        await page.click('#btnStart');
        await page.waitForTimeout(300);
        await waitForSp7InteractivePage(page, 25000);
      }
    };

    let vehicleFuelSaved = false;
    let rewoundForMissingVehicle = false;

    const verifyOrRecoverVehicleRow = async (curPageLabel, forceLiveQuery = false) => {
      if (vehicleFuelSaved && !forceLiveQuery) return 'ok';
      const checkRes = await page.evaluate(async ({ sector }) => {
        const ridx = document.querySelector('#idx, input[name="idx"]')?.value || '';
        if (!ridx) return { ok: false, reason: 'ridx 미발견' };
        const grpQn = sector === 'FREIGHT' ? 'D1' : 'D3';
        const fields = sector === 'FREIGHT' ? 'D1_1,D1_4,D1_5' : 'D3_1,D3_3,D3_4';
        const body = new URLSearchParams({ action: 'list', ridx, grpQn, fields });
        const resp = await fetch('pageUserScript_include_list_add_Exec.asp', {
          method: 'POST',
          headers: { 'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8' },
          body: body.toString(),
          credentials: 'same-origin'
        });
        const json = await resp.json();
        const rows = Array.isArray(json?.data) ? json.data : [];
        const fuelKey = sector === 'FREIGHT' ? 'D1_4' : 'D3_3';
        const validRows = rows.filter(r => r && r.onpage !== 'p' && String(r[fuelKey] || '').trim().length > 0);
        return { ok: validRows.length >= 1, count: validRows.length, total: rows.length };
      }, { sector: effectiveSlot.sectorCode || 'TAXI' });

      if (checkRes?.ok) {
        vehicleFuelSaved = true;
        return 'ok';
      }

      vehicleFuelSaved = false;
      if (!rewoundForMissingVehicle) {
        rewoundForMissingVehicle = true;
        const backed = await page.evaluate(() => {
          if (typeof window.goPrevPage === 'function') {
            window.goPrevPage('003');
            return true;
          }
          return false;
        });
        if (backed) {
          logger.warn(`[영업용 수송 D1/D3 누락 감지 -> svyF003 자동 복귀] ${curPageLabel} 진입 시 서버 저장 차량행 0건`);
          await page.waitForTimeout(350);
          await waitForSp7InteractivePage(page, 25000);
          return 'rewound';
        }
      }

      throw new Error(
        `[D1/D3 차량·연료 데이터 누락 차단] ${curPageLabel} 시점에 서버(RepeatDataModuleBeta)에 저장된 차량·연료 완료 행이 0건입니다. 진행을 즉시 중단합니다.`
      );
    };

    while (!stoppedAtStep && stepGuard < 30) {
      stepGuard++;
      try {
        const curUrl = page.url();
        const pageMatch = curUrl.match(/(svyF\d{3}\.asp|Out\.asp|gateout\.asp|redirect\.asp)/i);
        const pageName = pageMatch ? pageMatch[1] : path.basename(new URL(curUrl).pathname);
        if (visitedSteps[visitedSteps.length - 1] !== pageName) {
          visitedSteps.push(pageName);
        }

      if (/Out\.asp|gateout\.asp/i.test(pageName) || (/(redirect\.asp|globalri\.it)/i.test(curUrl) && /[?&]st=c\b/i.test(curUrl)) || isAlreadyDoneAlert()) {
        stoppedAtStep = 'OUT_COMPLETE';
        break;
      }

      if (/svyF001\.asp/i.test(pageName)) {
        report('svyF001', '12%', '표지 확인');
        await paceInteractiveStep(false);
        await clickNextAndWaitNavigation(page, 'svyF001');
        continue;
      }

      if (/svyF002\.asp/i.test(pageName)) {
        report('svyF002', '24%', `SQ1 작성자 정보 입력 (${effectiveSlot.respondentName})`);
        const dept = sanitizeSp7Text(effectiveSlot.sq1Dept, effectiveSlot.sectorCode === 'TAXI' ? '개인택시' : '개별화물');
        const title = sanitizeSp7Text(effectiveSlot.sq1Title, '대표');
        const name = sanitizeSp7Text(effectiveSlot.respondentName, '');
        const rawPhone = String(effectiveSlot.phone || '').trim();
        if (!rawPhone && !testMode) {
          throw new Error(`#${effectiveSlot.seq || ''} (${effectiveSlot.respondentName || ''}) 전화번호 미입력 슬롯입니다. 시트에 전화번호를 입력한 후 동기화해 주세요.`);
        }
        const phone = rawPhone || '010-1234-5678';
        const email = String(effectiveSlot.email || '').trim();

        await page.evaluate(({ sqDept, sqTitle, sqName, sqPhone, sqEmail }) => {
          const $ = window.$;
          const setField = (sel, val) => {
            const el = document.querySelector(sel);
            if (!el) return;
            el.value = String(val);
            if ($) $(el).val(String(val)).trigger('keyup').trigger('change').trigger('blur');
          };
          setField('#objSQ1_1', sqDept);
          setField('#objSQ1_2', sqTitle);
          setField('#objSQ1_3', sqName);
          setField('#objSQ1_4', sqPhone);

          if (sqEmail) {
            setField('#objSQ1_5', sqEmail);
          } else {
            const emailEl = document.querySelector('#objSQ1_5');
            if (emailEl) emailEl.value = '';
            const noneEl = document.querySelector('#objSQ1_5none');
            if (noneEl) noneEl.value = '1';
          }
        }, { sqDept: dept, sqTitle: title, sqName: name, sqPhone: phone, sqEmail: email });

        await paceInteractiveStep(false);
        await clickNextAndWaitNavigation(page, 'svyF002');
        continue;
      }

      if (/svyF003\.asp/i.test(pageName)) {
        if (!visitedSteps.some(s => /svyF002\.asp/i.test(s))) {
          const backedToF002 = await page.evaluate(() => {
            if (window.__ETP_BACKED_TO_002__) return false;
            window.__ETP_BACKED_TO_002__ = true;
            if (typeof window.goPrevPage === 'function') {
              window.goPrevPage('002');
              return true;
            }
            return false;
          });
          if (backedToF002) {
            await page.waitForTimeout(300);
            await waitForSp7InteractivePage(page, 25000);
            continue;
          }
        }
        report('svyF003', '38%', `A1~A3 사업체 현황 입력 (${effectiveSlot.companyName} · A3=${effectiveSlot.a3Code})`);
        const compName = sanitizeSp7Text(effectiveSlot.companyName, `${effectiveSlot.respondentName}운수`);
        const ceoName = sanitizeSp7Text(effectiveSlot.respondentName, '');
        const rawPhone = String(effectiveSlot.phone || '').trim();
        if (!rawPhone && !testMode) {
          throw new Error(`#${effectiveSlot.seq || ''} (${effectiveSlot.respondentName || ''}) 전화번호 미입력 슬롯입니다. 시트에 전화번호를 입력한 후 동기화해 주세요.`);
        }
        const phone = rawPhone || '010-1234-5678';
        const a3Code = String(effectiveSlot.a3Code || (effectiveSlot.sectorCode === 'TAXI' ? '4' : '10'));

        const a3Result = await page.evaluate(({ company, ceo, tel, targetA3, sector, etcLabel }) => {
          const $ = window.$;
          const setField = (sel, val) => {
            const el = document.querySelector(sel);
            if (!el) return;
            el.value = String(val);
            if ($) $(el).val(String(val)).trigger('keyup').trigger('change').trigger('blur');
          };

          setField('#objA1_1', company);
          const homeEl = document.querySelector('#objA1_2');
          if (homeEl) homeEl.value = '';
          setField('#objA1_3', ceo);
          setField('#objA1_4', tel);

          // A2 조직형태: #objA2_3(개인사업체) 존재 시 선택, CAPI 신규 슬롯처럼 #objA2_5(기타)만 존재 시 기타('개인사업자') 입력
          const a23 = document.querySelector('#objA2_3');
          const a25 = document.querySelector('#objA2_5');
          if (a23) {
            if (!a23.checked) a23.click();
            a23.checked = true;
          } else if (a25) {
            if (!a25.checked) a25.click();
            a25.checked = true;
            const etcEl = document.querySelector('#objA2_5_etc');
            if (etcEl) {
              etcEl.disabled = false;
              etcEl.className = 'b_normal';
              etcEl.value = etcLabel;
              if ($) $(etcEl).prop('disabled', false).val(etcLabel).trigger('keyup').trigger('change');
            }
          }

          // A3 사업형태:
          // 1) GIFT grpid=list 실전 화면: radio(#objA3_4 개인택시 / #objA3_10 개인 화물자동차 운송) — 화물(10·11)은 #objA3_10으로 매핑
          // 2) 구형 다중 체크박스 화면: checkbox(#objA3_x)
          // 3) grpid=test 화면: input[type="hidden"][name="A3"]만 존재 시 값 주입 + frmChkExecA3='N'
          const fallbackA3 = sector === 'FREIGHT' ? '10' : '4';
          const a3Radios = Array.from(document.querySelectorAll('input[type="radio"][name="A3"]'));
          const a3Checkboxes = Array.from(document.querySelectorAll('input[type="checkbox"][name="A3"]'));

          if (a3Radios.length > 0) {
            const targetRadio = document.querySelector(`input[type="radio"][name="A3"][value="${targetA3}"]`)
              || document.querySelector(`input[type="radio"][name="A3"][value="${fallbackA3}"]`)
              || a3Radios.find(r => String(r.value) === targetA3 || String(r.value) === fallbackA3);
            if (!targetRadio) {
              return { ok: false, mode: 'radio', reason: `A3 라디오 옵션 미발견 (target=${targetA3}, fallback=${fallbackA3})` };
            }
            if (!targetRadio.checked) targetRadio.click();
            targetRadio.checked = true;
            if (typeof window.checkedtd === 'function' && typeof window.checkedcolor !== 'undefined') {
              window.checkedtd('A3', window.checkedcolor, '#ffffff');
            }
            return { ok: Boolean(targetRadio.checked), mode: 'radio', value: String(targetRadio.value) };
          }

          if (a3Checkboxes.length > 0) {
            const targetChk = document.querySelector(`#objA3_${targetA3}`)
              || a3Checkboxes.find(c => String(c.value) === targetA3)
              || document.querySelector(`#objA3_${fallbackA3}`)
              || a3Checkboxes.find(c => String(c.value) === fallbackA3);
            if (!targetChk) {
              return { ok: false, mode: 'checkbox', reason: `A3 체크박스 옵션 미발견 (target=${targetA3}, fallback=${fallbackA3})` };
            }
            a3Checkboxes.forEach(chk => {
              if (chk.checked && chk !== targetChk) chk.click();
            });
            if (!targetChk.checked) targetChk.click();
            targetChk.checked = true;
            if (typeof window.checkedtd === 'function' && typeof window.checkedcolor !== 'undefined') {
              window.checkedtd('A3', window.checkedcolor, '#ffffff');
            }
            return { ok: Boolean(targetChk.checked), mode: 'checkbox', value: String(targetChk.value) };
          }

          const hiddenA3 = document.querySelector('input[type="hidden"][name="A3"]');
          if (hiddenA3) {
            hiddenA3.value = targetA3;
            const subName = `A3_${targetA3}`;
            let subHidden = document.querySelector(`input[name="${subName}"]`);
            if (!subHidden && document.frm) {
              subHidden = document.createElement('input');
              subHidden.type = 'hidden';
              subHidden.name = subName;
              document.frm.appendChild(subHidden);
            }
            if (subHidden) subHidden.value = targetA3;
            window.frmChkExecA3 = 'N';
            return { ok: true, mode: 'hidden', value: String(hiddenA3.value) };
          }

          return { ok: false, mode: 'missing', reason: 'svyF003 화면에 A3 입력 요소(radio/checkbox/hidden)가 없습니다.' };
        }, {
          company: compName,
          ceo: ceoName,
          tel: phone,
          targetA3: a3Code,
          sector: effectiveSlot.sectorCode || 'TAXI',
          etcLabel: effectiveSlot.a2EtcText || '개인사업자'
        });

        if (!a3Result?.ok) {
          throw new Error(`[svyF003 A3 선택 실패] ${a3Result?.reason || '알 수 없는 오류'}`);
        }

        await paceInteractiveStep(false);
        await clickNextAndWaitNavigation(page, 'svyF003');
        continue;
      }

      if (/svyF008\.asp/i.test(pageName)) {
        if (effectiveSlot.sectorCode === 'FREIGHT') {
          report('svyF008', '58%', `D1 영업용 화물차량 운행·연비·소비량 등록 (${effectiveSlot.annualKm.toLocaleString()}km)`);
          await paceInteractiveStep(false);
          await fillRepeatVehicleModule(page, effectiveSlot, 'FREIGHT');
          vehicleFuelSaved = true;
          continue;
        }
        const hasD1Ui = await page.evaluate(() => Boolean(document.querySelector('#btnAddData')));
        if (hasD1Ui) {
          const backed = await page.evaluate(() => {
            if (window.__ETP_SECTOR_REWOUND__) return false;
            window.__ETP_SECTOR_REWOUND__ = true;
            if (typeof window.goPrevPage === 'function') {
              window.goPrevPage('002');
              return true;
            }
            return false;
          });
          if (backed) {
            await page.waitForTimeout(350);
            await waitForSp7InteractivePage(page, 25000);
            continue;
          }
        }
      }

      if (/svyF010\.asp/i.test(pageName)) {
        if (effectiveSlot.sectorCode !== 'FREIGHT') {
          report('svyF010', '58%', `D3 개인택시 운행·연비·소비량 등록 (${effectiveSlot.annualKm.toLocaleString()}km)`);
          await paceInteractiveStep(false);
          await fillRepeatVehicleModule(page, effectiveSlot, 'TAXI');
          vehicleFuelSaved = true;
          continue;
        }
        const hasD3Ui = await page.evaluate(() => Boolean(document.querySelector('#btnAddData')));
        if (hasD3Ui) {
          const backed = await page.evaluate(() => {
            if (window.__ETP_SECTOR_REWOUND__) return false;
            window.__ETP_SECTOR_REWOUND__ = true;
            if (typeof window.goPrevPage === 'function') {
              window.goPrevPage('002');
              return true;
            }
            return false;
          });
          if (backed) {
            await page.waitForTimeout(350);
            await waitForSp7InteractivePage(page, 25000);
            continue;
          }
        }
      }

      if (/svyF01[1-7]\.asp/i.test(pageName)) {
        const vStatus = await verifyOrRecoverVehicleRow(pageName);
        if (vStatus === 'rewound') continue;
      }

      if (/svyF011\.asp/i.test(pageName)) {
        report('svyF011', '70%', `E1 친환경 차량 도입 계획 (${effectiveSlot.e1Code})`);
        await selectSp7Radio(page, 'E1', effectiveSlot.e1Code || '4');
        await paceInteractiveStep(false);
        await clickNextAndWaitNavigation(page, 'svyF011');
        continue;
      }

      if (/svyF012\.asp/i.test(pageName)) {
        report('svyF012', '76%', 'E2 친환경 차량 미도입 이유 1~3순위 선택');
        await selectSp7OrderRanks(page, 'E2', effectiveSlot.e2Ranks || ['1', '2', '4']);
        await paceInteractiveStep(false);
        await clickNextAndWaitNavigation(page, 'svyF012');
        continue;
      }

      if (/svyF013\.asp/i.test(pageName)) {
        report('svyF013', '82%', 'E3 에너지절약·온실가스 감축 정책 1~2순위 선택');
        await selectSp7OrderRanks(page, 'E3', effectiveSlot.e3Ranks || ['5', '6']);
        await paceInteractiveStep(false);
        await clickNextAndWaitNavigation(page, 'svyF013');
        continue;
      }

      if (/svyF014\.asp/i.test(pageName)) {
        if (effectiveSlot.sectorCode === 'FREIGHT') {
          const finalV = await verifyOrRecoverVehicleRow(pageName, true);
          if (finalV === 'rewound') continue;
        }
        await selectSp7Radio(page, 'E4', effectiveSlot.e4Code || '1');
        await paceInteractiveStep(effectiveSlot.sectorCode === 'FREIGHT');
        // 개인화물(FREIGHT)은 현재 svyF014(E4) 제출 시 E5~E7을 건너뛰고 즉시 Out.asp(100% 완료)로 직행하므로 여기서 안전 대기!
        if (effectiveSlot.sectorCode === 'FREIGHT' && !allowFinalSubmit) {
          stoppedAtStep = 'svyF014_SAFE_WAIT';
          report('svyF014', '99%', '최종 제출 직전(E4 입력 완료 · Out.asp 직전 안전 대기)');
          break;
        }
        report('svyF014', '96%', 'E4 노후 경유 화물차 친환경 교체 지원 정책 (최종 제출)');
        await clickNextAndWaitNavigation(page, 'svyF014');
        continue;
      }

      if (/svyF015\.asp/i.test(pageName)) {
        await selectSp7Radio(page, 'E5', effectiveSlot.e5Code || '1');
        await paceInteractiveStep(effectiveSlot.sectorCode === 'FREIGHT');
        if (effectiveSlot.sectorCode === 'FREIGHT' && !allowFinalSubmit) {
          stoppedAtStep = 'svyF015_SAFE_WAIT';
          report('svyF015', '99%', '최종 제출 직전(E5 입력 완료 · Out.asp 직전 안전 대기)');
          break;
        }
        report('svyF015', '90%', 'E5 수소 버스 보급 정책 응답');
        await clickNextAndWaitNavigation(page, 'svyF015');
        continue;
      }

      if (/svyF016\.asp/i.test(pageName)) {
        report('svyF016', '94%', 'E6 향후 교체 희망 신기술 택시 선택');
        await selectSp7Radio(page, 'E6', effectiveSlot.e6Code || '2');
        await paceInteractiveStep(false);
        await clickNextAndWaitNavigation(page, 'svyF016');
        continue;
      }

      if (/svyF017\.asp/i.test(pageName)) {
        const finalV = await verifyOrRecoverVehicleRow(pageName, true);
        if (finalV === 'rewound') continue;
        await selectSp7Radio(page, 'E7_1', effectiveSlot.e7_1 || '3');
        await selectSp7Radio(page, 'E7_2', effectiveSlot.e7_2 || '3');
        await selectSp7Radio(page, 'E7_3', effectiveSlot.e7_3 || '3');
        await paceInteractiveStep(true);
        // 개인택시(TAXI)는 svyF017 제출 시 즉시 Out.asp(100% 완료)로 직행하므로 여기서 안전 대기!
        if (!allowFinalSubmit) {
          stoppedAtStep = 'svyF017_SAFE_WAIT';
          report('svyF017', '99%', '최종 제출 직전(E7 입력 완료 · Out.asp 직전 안전 대기)');
          break;
        }
        report('svyF017', '98%', 'E7 효율등급 입력 및 연료DB 최종검증 완료 (최종 제출)');
        await clickNextAndWaitNavigation(page, 'svyF017');
        continue;
      }

      // SP7 중간 자동분기 패스스루 페이지(svyF004~svyF009, svyF018 등 onload="document.frm.submit()") 대기·복구
      if (/svyF0(0[4-9]|18)\.asp/i.test(pageName)) {
        await page.evaluate(() => {
          const onloadAttr = String(document.body?.getAttribute('onload') || '');
          const hasUi = Boolean(document.querySelector('#BtnNextPage, #btnAddData'));
          if (!hasUi && document.frm && (/frm\.submit/i.test(onloadAttr) || document.readyState === 'complete')) {
            document.frm.submit();
          }
        }).catch(err => logger.debug?.(`[SP7 패스스루 전환 중] ${err.message}`));
        await page.waitForTimeout(400);
        await waitForSp7InteractivePage(page, 25000);
        continue;
      }

        throw new Error(`예상치 못한 설문 페이지 도달: ${pageName} (${curUrl})`);
      } catch (stepErr) {
        if (crashRecoveries < 6 && /crashed|closed|Target page/i.test(String(stepErr.message || ''))) {
          await reopenAndResume(stepErr.message);
          continue;
        }
        throw stepErr;
      }
    }

    let screenshotPath = '';
    if (screenshotsDir) {
      if (!fs.existsSync(screenshotsDir)) {
        fs.mkdirSync(screenshotsDir, { recursive: true });
      }
      const fileName = `etp_commercial_${effectiveSlot.surveyorId || 'A105'}_seq${effectiveSlot.seq || 1}_${Date.now()}.png`;
      screenshotPath = path.join(screenshotsDir, fileName);
      await page.screenshot({ path: screenshotPath, fullPage: true }).catch(err => logger.debug?.(`[최종 스크린샷 스킵] ${err.message}`));
    }

    const finalUrl = page.isClosed() ? entryUrl : page.url();
    const isCompleted = stoppedAtStep === 'OUT_COMPLETE';
    const isSafeWait = stoppedAtStep === 'svyF014_SAFE_WAIT' || stoppedAtStep === 'svyF015_SAFE_WAIT' || stoppedAtStep === 'svyF017_SAFE_WAIT';
    const unexpectedAlerts = alerts.filter(a => !/이미\s*(설문에\s*)?(참여|응답|완료)|완료된\s*설문/.test(a));

    return {
      success: (isSafeWait || isCompleted) && unexpectedAlerts.length === 0,
      resid: effectiveResid,
      testMode,
      stoppedAtStep,
      finalUrl,
      visitedSteps,
      alerts,
      screenshotPath,
      appliedMetrics: {
        sectorCode: effectiveSlot.sectorCode,
        a3Code: effectiveSlot.a3Code,
        annualKm: effectiveSlot.annualKm,
        fuelEff: effectiveSlot.fuelEff,
        annualFuelAmt: effectiveSlot.annualFuelAmt,
        annualTransportAmt: effectiveSlot.annualTransportAmt
      },
      statusLabel: isCompleted ? '완료(100%)' : '완료직전(99%)',
      quotaStatus: isCompleted ? 'completed' : 'pilot_done',
      progressLabel: isCompleted ? '100%' : `99% (${stoppedAtStep.replace('_SAFE_WAIT', '')} 대기)`
    };
  } finally {
    if (browser) {
      await browser.close().catch(err => logger.warn(`[영업용 수송 브라우저 종료 경고] ${err.message}`));
    }
  }
}

export async function runEnergyTransportCommercialSurvey({
  slotData = {},
  slot = null,
  policy = {},
  safetyGuard = true,
  testMode = false,
  reportDir = '',
  screenshotsDir = '',
  onProgress = null
} = {}) {
  const targetSlot = slot || slotData || {};
  const res = await runEnergyTransportCommercialSlot({
    slot: targetSlot,
    policy,
    testMode,
    allowFinalSubmit: safetyGuard === false,
    screenshotsDir: screenshotsDir || reportDir || '',
    onProgress
  });
  return {
    ...res,
    uid: res.resid,
    surveyUrl: res.finalUrl
  };
}

