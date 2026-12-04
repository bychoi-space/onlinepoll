/**
 * [2026년 에너지총조사 수송부문 실태조사 - 자가용 및 관용자동차 (SNUM=6470)]
 * Playwright Headless 설문 자동화 실행 엔진
 * - 플랫폼: g-smartdata.co.kr (Contact) ➔ seolmoon.com (GetData Join, GPID: GR20260827-1-001-03)
 * - 기본 안전 원칙: AGREE / GIFT01 / GIFT02 최종 제출 직전 화면에서 99% 안전 대기 (대전제 10번 준수)
 */
import fs from 'fs';
import path from 'path';
import { launchChromium } from '../utils/chromium-launcher.js';
import { logger } from '../utils/logger.js';
import {
  ENERGY_TRANSPORT_PRIVATE_PORTAL_URL,
  ENERGY_TRANSPORT_PRIVATE_JOIN_DOMAIN,
  ENERGY_TRANSPORT_PRIVATE_REAL_AK,
  ENERGY_TRANSPORT_PRIVATE_TEST_AK,
  ENERGY_TRANSPORT_PRIVATE_DEFAULT_CU_ID,
  computeEnergyBalanceMetrics
} from './energy-transport-scraper.js';

function generateGetDataRandomUid() {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const pad2 = (n) => String(n).padStart(2, '0');
  const ts =
    kst.getUTCFullYear() +
    pad2(kst.getUTCMonth() + 1) +
    pad2(kst.getUTCDate()) +
    pad2(kst.getUTCHours()) +
    pad2(kst.getUTCMinutes()) +
    pad2(kst.getUTCSeconds());
  const rand4 = String(Math.floor(1000 + Math.random() * 9000));
  return `R${ts}${rand4}`;
}

/**
 * g-smartdata.co.kr 포털에서 조사원 계정(A105)의 CU_ID 조회
 */
async function resolveContactCuId(context, { loginId = 'A105', loginPw = 'A105' } = {}) {
  const portalPage = await context.newPage();
  try {
    await portalPage.goto(ENERGY_TRANSPORT_PRIVATE_PORTAL_URL, {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    });
    await portalPage.waitForSelector('#id', { timeout: 15000 });
    await portalPage.fill('#id', String(loginId));
    await portalPage.fill('#password', String(loginPw || loginId));
    await Promise.all([
      portalPage.waitForURL(u => u.toString().includes('Listdata'), { timeout: 25000 }),
      portalPage.click('button.login')
    ]);
    await portalPage.waitForTimeout(1200);
    const info = await portalPage.evaluate(() => ({
      cuId: sessionStorage.getItem('CU_ID') || '',
      realAk: (window.ACCESS_KEYS || []).find(k => k.NAME === 'REAL')?._id || ''
    }));
    return {
      cuId: info.cuId || ENERGY_TRANSPORT_PRIVATE_DEFAULT_CU_ID,
      realAk: info.realAk || ENERGY_TRANSPORT_PRIVATE_REAL_AK
    };
  } catch (err) {
    logger.warn(`[에너지총조사 수송 CU_ID 조회 폴백] ${err.message}`);
    return {
      cuId: ENERGY_TRANSPORT_PRIVATE_DEFAULT_CU_ID,
      realAk: ENERGY_TRANSPORT_PRIVATE_REAL_AK
    };
  } finally {
    await portalPage.close().catch(e => logger.warn(`[포털 탭 닫기 경고] ${e.message}`));
  }
}

/**
 * 현재 화면에 렌더링된 GetData 문항 목록 및 종료/경고 상태 추출
 */
async function extractCurrentPageState(page) {
  return page.evaluate(() => {
    const cannotEl = document.querySelector('.cannot-join:not(.display-none)');
    const cannotText = cannotEl ? cannotEl.innerText.trim() : '';
    const qDivs = Array.from(document.querySelectorAll('.question-container [question-name], [question-name]'))
      .filter(el => {
        const st = window.getComputedStyle(el);
        return st.display !== 'none' && st.visibility !== 'hidden';
      });
    const questions = qDivs.map(el => ({
      name: el.getAttribute('question-name') || '',
      type: el.getAttribute('question-type') || ''
    })).filter(q => q.name);

    const warnText = (document.querySelector('.main-warning')?.innerText || '').trim();
    const toastText = (document.querySelector('.toast-message, .jq-toast-single')?.innerText || '').trim();
    const bodyText = (document.body?.innerText || '').trim();

    return {
      cannotText,
      questions,
      qNames: questions.map(q => q.name),
      warnText,
      toastText,
      isLoading: bodyText === 'Loading..' || bodyText.includes('Loading..')
    };
  });
}

async function waitForQuestionReady(page, timeoutMs = 90000) {
  await page.waitForFunction(
    () => {
      const cannot = document.querySelector('.cannot-join:not(.display-none)');
      if (cannot && cannot.innerText.trim().length > 0) return true;
      const qDivs = Array.from(document.querySelectorAll('.question-container [question-name], [question-name]'))
        .filter(el => {
          const st = window.getComputedStyle(el);
          return st.display !== 'none' && st.visibility !== 'hidden';
        });
      return qDivs.length > 0;
    },
    null,
    { timeout: timeoutMs }
  );
}

/**
 * 특정 question-name 컨테이너 안의 라디오 옵션 선택 (단일 이벤트 발생으로 DYNAMIC_REMAKE 중복 재생성 방지)
 */
async function selectQuestionRadio(page, qName, value) {
  const ok = await page.evaluate(({ questionName, targetVal }) => {
    const qDiv = document.querySelector(`[question-name="${questionName}"]`);
    if (!qDiv) return false;
    const radios = Array.from(qDiv.querySelectorAll('input[type="radio"]')).filter(r => !r.disabled);
    const wanted = String(targetVal);
    const target = radios.find(r =>
      String(r.value) === wanted ||
      String(r.getAttribute('akey') || '') === wanted ||
      String(r.getAttribute('vkey') || '') === wanted ||
      String(r.getAttribute('hkey') || '') === wanted
    ) || radios[0];
    if (!target) return false;
    if (target.checked) return true;
    target.click();
    if (!target.checked) {
      target.checked = true;
      if (typeof window.$ !== 'undefined') {
        window.$(target).prop('checked', true).trigger('change');
      } else {
        target.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    return true;
  }, { questionName: qName, targetVal: String(value) });
  await page.waitForTimeout(200);
  return ok;
}

/**
 * 특정 question-name 컨테이너 안의 텍스트/숫자 입력란 순서대로 기입
 */
async function fillQuestionInputs(page, qName, values) {
  const filledCount = await page.evaluate(({ questionName, inputValues }) => {
    const qDiv = document.querySelector(`[question-name="${questionName}"]`);
    if (!qDiv) return 0;
    const inputs = Array.from(qDiv.querySelectorAll('input[type="text"], input[type="number"], input[type="tel"], textarea'))
      .filter(el => !el.disabled && !el.readOnly && window.getComputedStyle(el).display !== 'none');
    let count = 0;
    inputs.forEach((inp, idx) => {
      if (idx >= inputValues.length) return;
      const val = String(inputValues[idx] ?? '');
      inp.focus();
      inp.value = val;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      if (typeof window.$ !== 'undefined') {
        window.$(inp).val(val).trigger('keyup').trigger('change').trigger('blur');
      } else {
        inp.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      }
      count++;
    });
    return count;
  }, { questionName: qName, inputValues: values });
  await page.waitForTimeout(180);
  return filledCount;
}

/**
 * CHECK + 내부 NUMBER_1 + 후속 단위 RADIO(B05+B05_1, B06+B06_1, B08+B08_1) 처리
 */
async function fillCheckWithNumberAndUnit(page, { checkQName, checkVal = '01', numberVal, unitQName, unitVal }) {
  await page.evaluate(({ questionName, cVal }) => {
    const qDiv = document.querySelector(`[question-name="${questionName}"]`);
    if (!qDiv) return;
    const chks = Array.from(qDiv.querySelectorAll('input[type="checkbox"]')).filter(c => !c.disabled);
    const targetChk = chks.find(c => String(c.value) === String(cVal) || String(c.getAttribute('akey') || '') === String(cVal)) || chks[0];
    if (targetChk && !targetChk.checked) {
      targetChk.click();
      if (!targetChk.checked) {
        targetChk.checked = true;
        if (typeof window.$ !== 'undefined') {
          window.$(targetChk).prop('checked', true).trigger('change');
        } else {
          targetChk.dispatchEvent(new Event('change', { bubbles: true }));
        }
      }
    }
  }, { questionName: checkQName, cVal: checkVal });

  await page.waitForTimeout(300);
  await fillQuestionInputs(page, checkQName, [String(numberVal)]);
  await page.waitForTimeout(220);
  if (unitQName && unitVal) {
    await selectQuestionRadio(page, unitQName, unitVal);
  }
}

/**
 * A03 + A03_1 + A03_2 (DEPTH 브랜드/모델 2단 비동기 드롭다운: /Join/DEPTH_getChildList) 정밀 선택
 */
async function fillVehicleModelDepth(page, { originCode = '01', brandName, modelName, vehicleLid }) {
  await selectQuestionRadio(page, 'A03_1', originCode);

  // 1단(브랜드, data-depth="1") 옵션 비동기 로딩 및 _initTracker 완료 대기
  await page.waitForFunction(
    () => {
      const trackerBusy = Boolean(window.Modules?.DEPTH?._initTracker?.isActive?.('A03_2'));
      if (trackerBusy) return false;
      const sel1 = document.querySelector('select[qname="A03_2"][data-depth="1"], [question-name="A03_2"] select');
      return Boolean(sel1 && sel1.options && sel1.options.length > 1);
    },
    null,
    { timeout: 20000 }
  );

  // A03_2 DEPTH 1단(브랜드) 선택 — 반드시 단일 change 이벤트만 발생시켜 중복 JSONP 요청 방지
  const brandResult = await page.evaluate(({ bName }) => {
    const sel1 = document.querySelector('select[qname="A03_2"][data-depth="1"]')
      || document.querySelector('[question-name="A03_2"] select');
    if (!sel1) return { ok: false, reason: 'no_sel1' };
    const opts = Array.from(sel1.options).filter(o => o.value !== '');
    const exact = opts.find(o => o.text.trim() === bName || o.value === bName)
      || opts.find(o => o.text.includes(bName) || bName.includes(o.text.trim()))
      || opts[0];
    if (!exact) return { ok: false, reason: 'no_brand_opts' };
    if (sel1.value !== exact.value || !document.querySelector('select[qname="A03_2"][data-depth="2"]')) {
      if (typeof window.$ !== 'undefined') {
        window.$(sel1).val(exact.value).trigger('change');
      } else {
        sel1.value = exact.value;
        sel1.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    return { ok: true, chosenBrand: exact.text };
  }, { bName: brandName });

  // 2단(모델, data-depth="2") 옵션 비동기 로딩 완료 대기
  await page.waitForFunction(
    () => {
      const sel2 = document.querySelector('select[qname="A03_2"][data-depth="2"]');
      return Boolean(sel2 && sel2.options && sel2.options.length > 1);
    },
    null,
    { timeout: 20000 }
  );

  // A03_2 DEPTH 2단(모델 / option[data-id] = 관리용 LID) 단일 이벤트 선택
  const modelResult = await page.evaluate(({ lid, mName }) => {
    const sel2 = document.querySelector('select[qname="A03_2"][data-depth="2"]');
    if (!sel2) return { ok: false, reason: 'no_sel2' };
    const opts = Array.from(sel2.options).filter(o => o.value !== '');
    const targetOpt =
      opts.find(o => String(o.getAttribute('data-id') || '') === String(lid) || String(o.value) === String(lid)) ||
      opts.find(o => o.text.trim() === mName) ||
      opts.find(o => o.text.includes(mName) || mName.includes(o.text.trim())) ||
      opts.find(o => !o.text.includes('직접입력')) ||
      opts[0];
    if (!targetOpt) return { ok: false, optCount: opts.length };
    if (sel2.value !== targetOpt.value) {
      if (typeof window.$ !== 'undefined') {
        window.$(sel2).val(targetOpt.value).trigger('change');
      } else {
        sel2.value = targetOpt.value;
        sel2.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }
    return {
      ok: true,
      chosenValue: targetOpt.value,
      chosenDataId: targetOpt.getAttribute('data-id') || '',
      chosenText: targetOpt.text
    };
  }, { lid: String(vehicleLid), mName: modelName });

  await page.waitForTimeout(300);

  // 직접입력(900001~ / 999999) 선택 시 노출되는 A03_TEXT 보강
  await page.evaluate(({ bName, mName }) => {
    const txtDiv = document.querySelector('[question-name="A03_TEXT"]');
    if (!txtDiv || window.getComputedStyle(txtDiv).display === 'none') return;
    const inps = Array.from(txtDiv.querySelectorAll('input[type="text"]')).filter(el => !el.disabled);
    if (inps[0]) {
      if (typeof window.$ !== 'undefined') window.$(inps[0]).val(bName).trigger('input').trigger('change');
      else inps[0].value = bName;
    }
    if (inps[1]) {
      if (typeof window.$ !== 'undefined') window.$(inps[1]).val(mName).trigger('input').trigger('change');
      else inps[1].value = mName;
    }
  }, { bName: brandName, mName: modelName });

  return { brandResult, modelResult };
}

/**
 * 확인 모달(Survey.Confirm / bootbox / blockUI) 출현 시 자동 확인 클릭
 */
async function acceptAnySurveyConfirmModal(page) {
  const clicked = await page.evaluate(() => {
    const selectors = [
      '.question-confirm button[confirm-type="ok"]',
      '.question-confirm button.s-btn-ok',
      '.blockUI button[confirm-type="ok"]',
      '.blockMsg button',
      '.modal.show button.btn-primary',
      '.bootbox button.bootbox-accept'
    ];
    for (const sel of selectors) {
      const btn = document.querySelector(sel);
      if (btn && btn.offsetParent !== null) {
        btn.click();
        return sel;
      }
    }
    return '';
  });
  if (clicked) {
    await page.waitForTimeout(300);
  }
  return clicked;
}

/**
 * STEP 2 오토서베이 응답 가이드(policy)를 개별 슬롯 응답값에 동적 반영 및 5중 에너지수지 검증
 */
export function resolveRuntimeSlotAnswers(slotData = {}, policy = {}, quotaIndex = 1) {
  const seq = Number(slotData.seq || slotData.index || quotaIndex || 1);
  const isEv = String(slotData.fuelCodeA11 || '') === '04';
  const ownershipStrategy = String(policy.ownershipStrategy || 'auto_realistic');
  const energyGuard = String(policy.energyBalanceGuard || 'strict_5way');
  const feltEffRatioPct = Math.min(95, Math.max(78, Number(policy.feltEffRatioPct ?? 88)));
  const tripKnowRatePct = Math.min(100, Math.max(0, Number(policy.tripKnowRatePct ?? 30)));

  let sq03Code = String(slotData.sq03Code || '01');
  if (ownershipStrategy === 'all_personal') {
    sq03Code = '01';
  } else if (ownershipStrategy === 'prefer_official') {
    const isMediumOrLarge = (Number(slotData.seatsA09) >= 15) || (Number(slotData.payloadKgA10) >= 2500) || slotData.sq11Code === '04';
    if (isMediumOrLarge) sq03Code = '03';
  }
  if (sq03Code === '04' || sq03Code === '05') sq03Code = '01';

  const firstRegYear = Math.min(2024, Math.max(2015, Number(slotData.firstRegYearA07 || slotData.modelYearA06 || slotData.purchaseYear) || 2021));
  const firstRegMonth = String(slotData.firstRegMonthA07 || slotData.purchaseMonth || '05').padStart(2, '0');
  const acquireYear = Math.min(2024, Math.max(firstRegYear, Number(slotData.purchaseYear) || firstRegYear));
  const acquireMonthNum = (acquireYear === firstRegYear)
    ? Math.max(Number(firstRegMonth), Number(slotData.purchaseMonth) || Number(firstRegMonth))
    : (Number(slotData.purchaseMonth) || 6);
  const acquireMonth = String(Math.min(12, Math.max(1, acquireMonthNum))).padStart(2, '0');

  const officialEff = parseFloat(isEv ? (slotData.evEffA13 || '3.1') : (slotData.effA12 || '9.5'));
  const weeklyDays = Math.min(6, Math.max(1, Number(slotData.weeklyDaysB03) || 5));
  const baseAnnual = Number(slotData.annualKmB01) || 18000;
  const drivingDayKm = Math.max(25, Math.round(baseAnnual / (weeklyDays * 50)));

  const needDynamicRebalance =
    energyGuard !== 'quota_raw' &&
    (feltEffRatioPct !== 88 || tripKnowRatePct !== 30 || !slotData.exactEffB08);

  const balanced = needDynamicRebalance
    ? computeEnergyBalanceMetrics({
        officialEff,
        drivingDayKm,
        weeklyDaysB03: weeklyDays,
        onceRefuelAmtB05: Number(slotData.onceRefuelAmtB05) || (isEv ? 45 : 52),
        firstRegYear,
        firstRegMonth: Number(firstRegMonth),
        feltEffRatioPct,
        tripKnowRatePct,
        seq
      })
    : null;

  return {
    ...slotData,
    sq03Code,
    purposeCodeA02: sq03Code === '03' ? '02' : (slotData.purposeCodeA02 || '02'),
    modelYearA06: firstRegYear,
    firstRegYearA07: firstRegYear,
    firstRegMonthA07: firstRegMonth,
    purchaseYear: acquireYear,
    purchaseMonth: acquireMonth,
    ...(balanced ? {
      totalKmA16: balanced.totalKmA16,
      annualKmB01: balanced.annualKmB01,
      dailyKmB02: balanced.dailyKmB02,
      weeklyDaysB03: balanced.weeklyDaysB03,
      monthlyRefuelB04: balanced.monthlyRefuelB04,
      onceRefuelAmtB05: balanced.onceRefuelAmtB05,
      feltEffB06: balanced.feltEffB06,
      knowExactEffB07: balanced.knowExactEffB07,
      exactEffB08: balanced.exactEffB08,
      rangeAfterRefuelB09: balanced.rangeAfterRefuelB09
    } : {})
  };
}

/**
 * 2026년 에너지총조사 수송부문(자가용·관용차, SNUM=6470) 단일 슬롯 실행
 */
export async function runEnergyTransportPrivateSurvey(options = {}) {
  const {
    slotData: rawSlotData = {},
    policy = {},
    quotaIndex = 1,
    safetyGuard = true,
    testMode = false,
    reportDir = null,
    onProgress = () => {}
  } = options;

  const slotData = resolveRuntimeSlotAnswers(rawSlotData, policy, quotaIndex);

  const stopBeforeComplete = (options.safetyGuard !== undefined)
    ? Boolean(options.safetyGuard)
    : ((policy.stopBeforeComplete !== undefined) ? Boolean(policy.stopBeforeComplete) : true);

  const rawTargetSec = testMode
    ? Math.max(0, Number(policy.testDurationSec || 0))
    : Math.max(0, Number(policy.targetDurationSec ?? 120));
  const jitterSec = rawTargetSec >= 30
    ? (((Number(quotaIndex) % 5) - 2) * 3 + Math.floor(Math.random() * 7))
    : 0;
  const targetTotalMs = rawTargetSec > 0 ? Math.max(8000, (rawTargetSec + jitterSec) * 1000) : 0;

  const loginId = String(slotData.surveyorId || policy.loginId || 'A105').trim();
  const loginPw = String(policy.loginPw || loginId).trim();
  const respondentName = String(slotData.respondentName || slotData.ceoName || `응답자_${quotaIndex}`).trim();
  const cellDesc = `[${slotData.region || '서울'}] ${slotData.cellLabel || '자가용'} (${slotData.vehicleModel || ''})`;

  if (reportDir && !fs.existsSync(reportDir)) {
    fs.mkdirSync(reportDir, { recursive: true });
  }

  let browser = null;
  let page = null;
  const capturedSteps = [];
  const stepTrace = [];
  const alertHistory = [];

  async function captureShot(stepCode, title) {
    if (!reportDir || !page) return;
    const safe = String(stepCode || 'STEP').replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileName = `step_${String(capturedSteps.length + 1).padStart(2, '0')}_${safe}_${Date.now()}.png`;
    const fullPath = path.join(reportDir, fileName);
    await page.screenshot({ path: fullPath, fullPage: true }).catch(err => {
      logger.warn(`[스크린샷 저장 경고] ${err.message}`);
    });
    const relUrl = `/reports/${path.basename(path.dirname(reportDir))}/${path.basename(reportDir)}/${fileName}`;
    capturedSteps.push({
      step: stepCode,
      stepIndex: capturedSteps.length + 1,
      title,
      file: fileName,
      url: relUrl
    });
  }

  try {
    browser = await launchChromium({ headless: true });
    const context = await browser.newContext({
      deviceMode: 'survey',
      surveyType: 'energy_transport_private',
      surveyDeviceSeed: String(slotData?.uid || slotData?.respondentName || slotData?.companyName || quotaIndex || 1),
      regionHint: String(slotData?.region || slotData?.address || ''),
      viewport: { width: 1360, height: 920 },
      ignoreHTTPSErrors: true
    });

    let targetUid = String(slotData.uid || '').trim();
    let entryUrl = '';
    let cuId = String(slotData.cuId || '').trim();

    if (testMode) {
      targetUid = `TEST_ETP_${String(quotaIndex).padStart(2, '0')}_${Date.now().toString().slice(-5)}`;
      entryUrl = `${ENERGY_TRANSPORT_PRIVATE_JOIN_DOMAIN}/?ACCESS_KEY=${ENERGY_TRANSPORT_PRIVATE_TEST_AK}&__CU_LOGIN_ID=${encodeURIComponent(loginId)}&UID=${encodeURIComponent(targetUid)}&TEST=true`;
    } else {
      if (!cuId) {
        const resolved = await resolveContactCuId(context, { loginId, loginPw });
        cuId = resolved.cuId;
      }
      if (!targetUid) {
        targetUid = generateGetDataRandomUid();
      }
      entryUrl =
        `${ENERGY_TRANSPORT_PRIVATE_JOIN_DOMAIN}/?ACCESS_KEY=${ENERGY_TRANSPORT_PRIVATE_REAL_AK}` +
        `&__CU_LOGIN_ID=${encodeURIComponent(loginId)}` +
        `&UID=${encodeURIComponent(targetUid)}` +
        `&__CU_ID=${encodeURIComponent(cuId)}` +
        `&__CU_LOGIN_ID=${encodeURIComponent(loginId)}`;
    }

    page = await context.newPage();
    page.on('dialog', async (dialog) => {
      const msg = dialog.message();
      alertHistory.push(msg);
      logger.warn(`[에너지총조사 수송 다이얼로그] (${targetUid}) ${msg}`);
      await dialog.accept().catch(err => logger.warn(`[다이얼로그 수락 경고] ${err.message}`));
    });

    logger.info(`[에너지총조사 수송 러너] #${quotaIndex} ${cellDesc} · 응답자 "${respondentName}" (${slotData.age}세/${slotData.gender}/경력${slotData.careerYearsH02}년) · UID=${targetUid} (${testMode ? 'TEST검증' : 'REAL실전'}${targetTotalMs > 0 ? ` · 목표소요 ${Math.round(targetTotalMs / 1000)}초` : ''}) 진입`);
    onProgress({
      step: 'ENTRY',
      percent: 5,
      message: `${cellDesc} 설문 세션(${targetUid}) 로딩 중...`
    });

    for (let navAttempt = 1; navAttempt <= 2; navAttempt++) {
      try {
        await page.goto(entryUrl, { waitUntil: 'domcontentloaded', timeout: 45000 });
        await page.waitForURL(u => u.toString().includes('/Join/'), { timeout: 25000 }).catch(err => {
          logger.warn(`[에너지총조사 수송 Join 리다이렉트 대기 경고] ${err.message}`);
        });
        await waitForQuestionReady(page, 90000);
        break;
      } catch (entryErr) {
        if (navAttempt >= 2) throw entryErr;
        logger.warn(`[에너지총조사 수송 초기 로딩 재시도 (${navAttempt}/2)] ${entryErr.message}`);
        await page.waitForTimeout(1500);
      }
    }
    const surveyStartedAt = Date.now();
    await page.waitForTimeout(500);
    await captureShot('ENTRY', `${cellDesc} 진입`);

    let lastPageKey = '';
    let stuckCount = 0;

    for (let stepIdx = 0; stepIdx < 180; stepIdx++) {
      await acceptAnySurveyConfirmModal(page);
      const state = await extractCurrentPageState(page);

      if (state.cannotText) {
        throw new Error(`[접속 제한] ${state.cannotText}`);
      }

      const qNames = state.qNames;
      if (qNames.length === 0) {
        await page.waitForTimeout(600);
        continue;
      }

      const pageKey = qNames.join('+');
      if (pageKey === lastPageKey) {
        stuckCount++;
        if (stuckCount >= 4) {
          throw new Error(`문항 [${pageKey}] 단계에서 진행 정체 발생 (경고: ${state.warnText || state.toastText || '없음'})`);
        }
      } else {
        stuckCount = 0;
        lastPageKey = pageKey;
      }

      // 탈락(OUT) 또는 쿼터초과(OVER) 감지
      if (qNames.some(n => /^(OUT|OUT2|OUT3|TXT_OUT|TXT_OUT2|TXT_OUT3)$/.test(n))) {
        await captureShot('SCREEN_OUT', `스크리닝 탈락 (${pageKey})`);
        throw new Error(`스크리닝 탈락(${pageKey}) 발생 — 차종·연식·번호판 조건을 확인해 주세요.`);
      }
      if (qNames.some(n => /^(OVER|TXT_OVER)$/.test(n))) {
        await captureShot('QUOTA_OVER', `쿼터 마감 (${pageKey})`);
        return {
          success: false,
          status: 'quota_over',
          error: `해당 지역·차종 셀(${cellDesc})의 서버 쿼터가 마감(OVER)되었습니다.`,
          uid: targetUid,
          cuId,
          surveyUrl: entryUrl,
          capturedSteps,
          stepTrace,
          alertHistory
        };
      }
      // 최종 종료 안내(TXT_COMPLETE) 도달 시 즉시 완료 반환
      if (qNames.some(n => /^(TXT_COMPLETE|TXT_COMPLETE2|TXT_COMPLETE3)$/.test(n))) {
        const elapsedSec = Math.round((Date.now() - surveyStartedAt) / 1000);
        await captureShot('COMPLETED', `설문 100% 완료 (${respondentName} · ${elapsedSec}초)`);
        return {
          success: true,
          status: 'completed',
          progress: '100%',
          elapsedSec,
          uid: targetUid,
          cuId,
          surveyUrl: entryUrl,
          capturedSteps,
          stepTrace,
          alertHistory
        };
      }
      // COMPLETE 중간 완료 커밋 노드 도달 시: #next 버튼이 보이면 클릭하여 TXT_COMPLETE까지 커밋 확정, 숨김 상태면 즉시 완료 반환
      if (qNames.some(n => /^(COMPLETE|COMPLETE2|COMPLETE3)$/.test(n))) {
        const hasVisibleNext = await page.evaluate(() => {
          const btn = document.querySelector('#next');
          if (!btn) return false;
          const st = window.getComputedStyle(btn);
          return st.display !== 'none' && st.visibility !== 'hidden' && btn.offsetParent !== null;
        });
        if (hasVisibleNext) {
          await page.evaluate(() => {
            const btn = document.querySelector('#next');
            if (btn) {
              btn.disabled = false;
              btn.classList.remove('pure-button-disabled');
              btn.click();
            }
          });
          await page.waitForFunction(
            () => Array.from(document.querySelectorAll('[question-name]')).some(el => /^TXT_COMPLETE/.test(el.getAttribute('question-name') || '')),
            null,
            { timeout: 8000 }
          ).catch(err => logger.debug?.(`[COMPLETE -> TXT_COMPLETE 전환 대기] ${err.message}`));
          await acceptAnySurveyConfirmModal(page);
        }
        const elapsedSec = Math.round((Date.now() - surveyStartedAt) / 1000);
        await captureShot('COMPLETED', `설문 100% 완료 (${respondentName} · ${elapsedSec}초)`);
        return {
          success: true,
          status: 'completed',
          progress: '100%',
          elapsedSec,
          uid: targetUid,
          cuId,
          surveyUrl: entryUrl,
          capturedSteps,
          stepTrace,
          alertHistory
        };
      }

      const isAgreeGiftPage = qNames.includes('AGREE') || qNames.includes('GIFT01') || qNames.includes('GIFT02');

      // [대전제 10번] 완료 직전 안전 대기 관문 (AGREE + GIFT01 + GIFT02 페이지)
      if (isAgreeGiftPage && stopBeforeComplete) {
        const elapsedSec = Math.round((Date.now() - surveyStartedAt) / 1000);
        await captureShot('PRE_COMPLETE_AGREE', `완료 직전 안전 대기 (AGREE · ${respondentName})`);
        logger.info(`[에너지총조사 수송 99% 안전 대기] #${quotaIndex} ${cellDesc} (${targetUid}) — I04까지 전 문항 서버 저장 완료 (${elapsedSec}초), AGREE/GIFT01 화면에서 안전 대기`);
        onProgress({
          step: 'AGREE',
          percent: 99,
          message: `[99% 완료직전 안전 대기] ${cellDesc} · 응답자 ${respondentName} (AGREE/GIFT01 대기 · ${elapsedSec}초)`
        });
        return {
          success: true,
          status: 'pilot_done',
          stoppedAtStep: 'AGREE',
          progress: '99% (AGREE 대기)',
          elapsedSec,
          uid: targetUid,
          cuId,
          surveyUrl: entryUrl,
          capturedSteps,
          stepTrace,
          alertHistory
        };
      }

      let pct = 15;
      const firstQ = qNames[0] || '';
      if (/^(RE_|NOTICE)/.test(firstQ)) pct = 8;
      else if (/^SQ0[1-6]/.test(firstQ) || firstQ.startsWith('A03')) pct = 20;
      else if (/^(SQ0[7-9]|SQ1|LIST_|QUOTA_)/.test(firstQ)) pct = 35;
      else if (/^A(0[26789]|1[0-6])/.test(firstQ)) pct = 52;
      else if (/^B0/.test(firstQ)) pct = 70;
      else if (/^[CDEFG]0/.test(firstQ)) pct = 80;
      else if (/^H0/.test(firstQ)) pct = 88;
      else if (/^I0/.test(firstQ)) pct = 96;
      else if (isAgreeGiftPage) pct = 99;
      onProgress({
        step: pageKey,
        percent: pct,
        message: `${cellDesc} ➔ [${pageKey}] 응답 주입 중...`
      });

      const actions = [];

      if (isAgreeGiftPage) {
        const cleanPhone = String(slotData.phone || '').replace(/\D/g, '');
        if (/^010\d{8}$/.test(cleanPhone)) {
          await selectQuestionRadio(page, 'GIFT01', '01');
          await page.waitForFunction(
            () => {
              const g2 = document.querySelector('[question-name="GIFT02"]');
              if (!g2) return false;
              const st = window.getComputedStyle(g2);
              const nextBtn = document.querySelector('#next');
              return st.display !== 'none' && st.visibility !== 'hidden' && (!nextBtn || !nextBtn.classList.contains('pure-button-disabled'));
            },
            null,
            { timeout: 10000 }
          ).catch(err => logger.warn(`[GIFT02 노출 대기 경고] ${err.message}`));
          await page.evaluate(({ rName, rPhone }) => {
            const g2 = document.querySelector('[question-name="GIFT02"]');
            if (!g2) return;
            const inps = Array.from(g2.querySelectorAll('input[type="text"], input[type="tel"], input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"])'))
              .filter(el => !el.disabled && el.offsetParent !== null);
            inps.forEach((inp, idx) => {
              const rowText = (inp.closest('tr')?.innerText || '').trim();
              const isPhoneField = rowText.includes('연락처') || rowText.includes('휴대전화') || (inp.maxLength > 0 && inp.maxLength <= 13) || idx === 1;
              const val = isPhoneField ? rPhone : rName;
              inp.value = val;
              if (typeof window.$ !== 'undefined') {
                window.$(inp).val(val).trigger('input').trigger('keyup').trigger('change').trigger('blur');
              } else {
                inp.dispatchEvent(new Event('input', { bubbles: true }));
                inp.dispatchEvent(new Event('change', { bubbles: true }));
              }
            });
          }, { rName: respondentName, rPhone: cleanPhone });
          await page.waitForTimeout(250);
          await captureShot('GIFT02_FILLED', `답례품 동의 및 연락처 입력 (${respondentName})`);
          actions.push(`GIFT01=01(동의), GIFT02=${respondentName}/${cleanPhone}`);
        } else {
          await selectQuestionRadio(page, 'GIFT01', '02');
          actions.push('GIFT01=02(미동의)');
        }
      } else {
        for (const q of state.questions) {
          const qName = q.name;

        if (qName === 'RE_1') {
          await selectQuestionRadio(page, 'RE_1', slotData.agencyCode || '1');
          actions.push(`RE_1=${slotData.agencyCode || '1'}`);
        } else if (qName === 'RE_2') {
          await selectQuestionRadio(page, 'RE_2', slotData.interviewerCode || '105');
          actions.push(`RE_2=${slotData.interviewerCode || '105'}`);
        } else if (qName === 'NOTICE1') {
          actions.push('NOTICE1 확인');
        } else if (qName === 'SQ01') {
          await selectQuestionRadio(page, 'SQ01', slotData.sq01Code || '1');
          await page.waitForTimeout(350);
          await selectQuestionRadio(page, 'SQ02', slotData.sq02Code || '109');
          actions.push(`SQ01=${slotData.sq01Code || '1'}(${slotData.sido || '서울'}), SQ02=${slotData.sq02Code || '109'}(${slotData.sigungu || ''})`);
        } else if (qName === 'SQ02') {
          // SQ01에서 이미 선택 완료된 경우 유지, 단독 노출 시 보강 선택
          await selectQuestionRadio(page, 'SQ02', slotData.sq02Code || '109');
        } else if (qName === 'SQ03') {
          await selectQuestionRadio(page, 'SQ03', slotData.sq03Code || '01');
          actions.push(`SQ03=${slotData.sq03Code || '01'}`);
        } else if (qName === 'SQ04') {
          await selectQuestionRadio(page, 'SQ04', slotData.plateColorCode || '02');
          actions.push(`SQ04=${slotData.plateColorCode || '02'}`);
        } else if (qName === 'SQ05') {
          await selectQuestionRadio(page, 'SQ05', slotData.sq05Code || '04');
          actions.push(`SQ05=${slotData.sq05Code || '04'}`);
        } else if (qName === 'A03') {
          const depthRes = await fillVehicleModelDepth(page, {
            originCode: slotData.a03OriginCode || '01',
            brandName: slotData.vehicleBrand || '현대',
            modelName: slotData.vehicleModel || 'PORTER DSL',
            vehicleLid: slotData.vehicleLid || '427'
          });
          actions.push(`A03=${slotData.vehicleBrand} ${slotData.vehicleModel} (LID:${depthRes.modelResult?.chosenValue || slotData.vehicleLid})`);
        } else if (qName === 'A03_1' || qName === 'A03_2' || qName === 'A03_TEXT') {
          // A03 블록에서 통합 처리됨
        } else if (qName === 'SQ06') {
          const yr = String(Math.min(2024, Number(slotData.purchaseYear) || 2021));
          const mo = String(slotData.purchaseMonth || '05').padStart(2, '0');
          await fillQuestionInputs(page, 'SQ06', [yr, mo]);
          actions.push(`SQ06=${yr}-${mo}`);
        } else if (qName === 'SQ09') {
          await selectQuestionRadio(page, 'SQ09', slotData.sq09Code || '01');
          actions.push(`SQ09=${slotData.sq09Code || '01'}`);
        } else if (qName === 'SQ10') {
          await selectQuestionRadio(page, 'SQ10', slotData.sq10Code || '01');
          actions.push(`SQ10=${slotData.sq10Code || '01'}`);
        } else if (qName === 'SQ11') {
          await selectQuestionRadio(page, 'SQ11', slotData.sq11Code || '03');
          actions.push(`SQ11=${slotData.sq11Code || '03'}`);
        } else if (qName === 'SQ13A') {
          await selectQuestionRadio(page, 'SQ13A', slotData.sq13Code || '11');
          actions.push(`SQ13A=${slotData.sq13Code || '11'}`);
        } else if (qName === 'SQ14') {
          await selectQuestionRadio(page, 'SQ14', slotData.sq13Code || '11');
          actions.push(`SQ14=${slotData.sq13Code || '11'}`);
        } else if (qName === 'SQ13') {
          await selectQuestionRadio(page, 'SQ13', slotData.sq13Code || '11');
          actions.push(`SQ13=${slotData.sq13Code || '11'}`);
        } else if (qName === 'A02') {
          await selectQuestionRadio(page, 'A02', slotData.purposeCodeA02 || '02');
          actions.push(`A02=${slotData.purposeCodeA02 || '02'}`);
        } else if (qName === 'A06') {
          const yr = String(Math.min(2024, Number(slotData.modelYearA06 || slotData.firstRegYearA07 || slotData.purchaseYear) || 2021));
          await fillQuestionInputs(page, 'A06', [yr]);
          actions.push(`A06=${yr}`);
        } else if (qName === 'A07') {
          const yr = String(Math.min(2024, Number(slotData.firstRegYearA07 || slotData.modelYearA06 || slotData.purchaseYear) || 2021));
          const mo = String(slotData.firstRegMonthA07 || slotData.purchaseMonth || '05').padStart(2, '0');
          await fillQuestionInputs(page, 'A07', [yr, mo]);
          actions.push(`A07=${yr}-${mo}`);
        } else if (qName === 'A08') {
          await fillQuestionInputs(page, 'A08', [String(slotData.displacementCcA08 || 2199)]);
          actions.push('A08 배기량 입력');
        } else if (qName === 'A09') {
          const seats = Math.max(11, Number(slotData.seatsA09) || 11);
          await fillQuestionInputs(page, 'A09', [String(seats)]);
          actions.push(`A09=${seats}명`);
        } else if (qName === 'A10') {
          const kg = Math.max(300, Number(slotData.payloadKgA10) || 1000);
          await fillQuestionInputs(page, 'A10', [String(kg)]);
          actions.push(`A10=${kg}kg`);
        } else if (qName === 'A11') {
          await selectQuestionRadio(page, 'A11', slotData.fuelCodeA11 || '02');
          actions.push(`A11=${slotData.fuelCodeA11 || '02'}(${slotData.fuelLabel || '경유'})`);
        } else if (qName === 'A12') {
          await fillQuestionInputs(page, 'A12', [String(slotData.effA12 || '9.5')]);
          actions.push(`A12=${slotData.effA12 || '9.5'}km/L`);
        } else if (qName === 'A13') {
          await fillQuestionInputs(page, 'A13', [String(slotData.evEffA13 || '3.1')]);
          actions.push(`A13=${slotData.evEffA13 || '3.1'}km/kWh`);
        } else if (qName === 'A14') {
          await fillQuestionInputs(page, 'A14', ['8.5']);
          actions.push('A14=8.5');
        } else if (qName === 'A15') {
          const trans = slotData.fuelCodeA11 === '04' ? '04' : (slotData.transCodeA15 || '01');
          await selectQuestionRadio(page, 'A15', trans);
          actions.push(`A15=${trans}`);
        } else if (qName === 'A16') {
          const totalKm = Math.max(Number(slotData.annualKmB01 || 18000) + 3000, Number(slotData.totalKmA16) || 65000);
          await fillQuestionInputs(page, 'A16', [String(totalKm)]);
          actions.push(`A16=${totalKm}km`);
        } else if (qName === 'B01') {
          const annualKm = Number(slotData.annualKmB01) || 18000;
          await fillQuestionInputs(page, 'B01', [String(annualKm)]);
          actions.push(`B01=${annualKm}km`);
        } else if (qName === 'B02') {
          const dailyKm = Math.min((Number(slotData.annualKmB01) || 18000) - 100, Number(slotData.dailyKmB02) || 55);
          await fillQuestionInputs(page, 'B02', [String(dailyKm)]);
          actions.push(`B02=${dailyKm}km`);
        } else if (qName === 'B03') {
          const days = Math.min(7, Math.max(1, Number(slotData.weeklyDaysB03) || 5));
          await fillQuestionInputs(page, 'B03', [String(days)]);
          actions.push(`B03=${days}일`);
        } else if (qName === 'B04') {
          const cnt = Math.min(60, Math.max(1, Number(slotData.monthlyRefuelB04) || 4));
          await fillQuestionInputs(page, 'B04', [String(cnt)]);
          actions.push(`B04=월${cnt}회`);
        } else if (qName === 'B05') {
          const isEv = slotData.fuelCodeA11 === '04';
          await fillCheckWithNumberAndUnit(page, {
            checkQName: 'B05',
            checkVal: '01',
            numberVal: slotData.onceRefuelAmtB05 || (isEv ? 45 : 50),
            unitQName: 'B05_1',
            unitVal: slotData.unitB05_1 || (isEv ? '03' : '02')
          });
          actions.push(`B05=${slotData.onceRefuelAmtB05 || 50}(단위:${slotData.unitB05_1 || '02'})`);
        } else if (qName === 'B05_1') {
          // B05에서 통합 처리됨
        } else if (qName === 'B06') {
          const isEv = slotData.fuelCodeA11 === '04';
          await fillCheckWithNumberAndUnit(page, {
            checkQName: 'B06',
            checkVal: '01',
            numberVal: slotData.feltEffB06 || (isEv ? '2.8' : '8.8'),
            unitQName: 'B06_1',
            unitVal: slotData.unitB06_1 || (isEv ? '03' : '02')
          });
          actions.push(`B06=${slotData.feltEffB06 || '8.8'}`);
        } else if (qName === 'B06_1') {
          // B06에서 통합 처리됨
        } else if (qName === 'B07') {
          await selectQuestionRadio(page, 'B07', slotData.knowExactEffB07 || '02');
          actions.push(`B07=${slotData.knowExactEffB07 || '02'}`);
        } else if (qName === 'B08') {
          const isEv = slotData.fuelCodeA11 === '04';
          const exactVal = slotData.exactEffB08 || slotData.feltEffB06 || (isEv ? '2.8' : '8.9');
          await fillCheckWithNumberAndUnit(page, {
            checkQName: 'B08',
            checkVal: '01',
            numberVal: exactVal,
            unitQName: 'B08_1',
            unitVal: slotData.unitB06_1 || (isEv ? '03' : '02')
          });
          actions.push(`B08=${exactVal}`);
        } else if (qName === 'B08_1') {
          // B08에서 통합 처리됨
        } else if (qName === 'B09') {
          const maxB09 = Math.max(100, (Number(slotData.annualKmB01) || 18000) - 500);
          const rangeKm = Math.min(maxB09, Number(slotData.rangeAfterRefuelB09) || 450);
          await fillQuestionInputs(page, 'B09', [String(rangeKm)]);
          actions.push(`B09=${rangeKm}km`);
        } else if (qName === 'H01') {
          const age = Math.min(90, Math.max(22, Number(slotData.age) || 45));
          await fillQuestionInputs(page, 'H01', [String(age)]);
          actions.push(`H01=만${age}세`);
        } else if (qName === 'H02') {
          const age = Math.min(90, Math.max(22, Number(slotData.age) || 45));
          const career = Math.min(age - 18, Math.max(1, Number(slotData.careerYearsH02) || 15));
          await fillQuestionInputs(page, 'H02', [String(career)]);
          actions.push(`H02=경력${career}년`);
        } else if (qName === 'H03') {
          await selectQuestionRadio(page, 'H03', slotData.genderCodeH03 || '01');
          actions.push(`H03=${slotData.genderCodeH03 || '01'}`);
        } else if (qName === 'H04') {
          await selectQuestionRadio(page, 'H04', slotData.eduCodeH04 || '06');
          actions.push(`H04=${slotData.eduCodeH04 || '06'}`);
        } else if (qName === 'H05') {
          await selectQuestionRadio(page, 'H05', slotData.jobCodeH05 || '03');
          actions.push(`H05=${slotData.jobCodeH05 || '03'}`);
        } else if (qName === 'H06') {
          await selectQuestionRadio(page, 'H06', slotData.incomeCodeH06 || '05');
          actions.push(`H06=${slotData.incomeCodeH06 || '05'}`);
        } else if (qName === 'H07') {
          const hhSize = Math.min(10, Math.max(1, Number(slotData.householdSizeH07) || 3));
          await fillQuestionInputs(page, 'H07', [String(hhSize)]);
          actions.push(`H07=${hhSize}명`);
        } else if (qName === 'I01') {
          await selectQuestionRadio(page, 'I01', slotData.housingCodeI01 || '01');
          actions.push(`I01=${slotData.housingCodeI01 || '01'}`);
        } else if (qName === 'I02') {
          await selectQuestionRadio(page, 'I02', slotData.parkingCodeI02 || '01');
          actions.push(`I02=${slotData.parkingCodeI02 || '01'}`);
        } else if (qName === 'I03') {
          await selectQuestionRadio(page, 'I03', slotData.transitWalkCodeI03 || '02');
          actions.push(`I03=${slotData.transitWalkCodeI03 || '02'}`);
        } else if (qName === 'I04') {
          const carPct = Number(slotData.carSharePctI04) || 75;
          const transitPct = 100 - carPct;
          await fillQuestionInputs(page, 'I04', [String(carPct), String(transitPct)]);
          await captureShot('I04_BEFORE_AGREE', `I04 교통수단 비중 (${carPct}% / ${transitPct}%)`);
          actions.push(`I04=${carPct}/${transitPct}`);
        } else if (q.type === 'RADIO' || q.type === 'RADIOSET') {
          await selectQuestionRadio(page, qName, '01');
          actions.push(`${qName}=기본선택`);
        }
        }
      }

      stepTrace.push({ step: pageKey, actions: actions.join(', ') });

      // 동적 하위 문항(DYNAMIC_REMAKE / DEPTH) 생성 완료로 #next 잠금(pure-button-disabled)이 해제될 때까지 대기
      await page.waitForFunction(
        () => {
          const nextBtn = document.querySelector('#next');
          if (!nextBtn) return false;
          return !nextBtn.classList.contains('pure-button-disabled') && window.Save?.loading !== true;
        },
        null,
        { timeout: 10000 }
      ).catch(err => {
        logger.warn(`[#next 잠금 해제 대기 경고: ${pageKey}] ${err.message}`);
      });

      // 건당 목표 입력시간(기본 약 2분 = 120초) 자연 분배: 각 문항별 TIME_MS 및 전체 LOI 현실화
      if (targetTotalMs > 0) {
        const elapsedMs = Date.now() - surveyStartedAt;
        const remainingMs = targetTotalMs - elapsedMs;
        if (remainingMs > 600) {
          let stepDelayMs = 0;
          if (qNames.includes('I04')) {
            const reserveAfterI04 = stopBeforeComplete ? 1200 : 4000;
            stepDelayMs = Math.min(45000, Math.max(1500, remainingMs - reserveAfterI04));
          } else if (isAgreeGiftPage) {
            stepDelayMs = Math.min(12000, Math.max(800, remainingMs));
          } else {
            const estStepsLeft = Math.max(2, 40 - stepIdx);
            const avgPerStep = Math.max(250, (remainingMs / estStepsLeft) - 850);
            stepDelayMs = Math.min(6500, Math.max(250, Math.round(avgPerStep * (0.85 + Math.random() * 0.3))));
          }
          if (stepDelayMs > 0) {
            await page.waitForTimeout(stepDelayMs);
          }
        }
      }

      // 입력에 의해 같은 페이지 내 하위 문항(SQ02, A03_2, B05_1 등)이 펼쳐진 뒤의 키를 기준으로 전환 감지
      const beforeClickState = await extractCurrentPageState(page);
      const beforeClickKey = beforeClickState.qNames.join('+') || pageKey;

      // 다음(#next) 클릭 후 실제 화면 문항 전환 대기 (네트워크 RTT 자동 적응)
      await page.evaluate(() => {
        const nextBtn = document.querySelector('#next');
        if (nextBtn) {
          nextBtn.style.display = '';
          nextBtn.disabled = false;
          nextBtn.classList.remove('pure-button-disabled');
          nextBtn.click();
        }
      });
      await page.waitForFunction(
        (prevKey) => {
          const confirmBtn = document.querySelector('.question-confirm button[confirm-type="ok"], .question-confirm button.s-btn-ok, .blockUI button[confirm-type="ok"]');
          if (confirmBtn && confirmBtn.offsetParent !== null) return true;
          const warn = (document.querySelector('.main-warning')?.innerText || '').trim();
          if (warn.length > 0) return true;
          const curNames = Array.from(document.querySelectorAll('.question-container [question-name], [question-name]'))
            .filter(el => {
              const st = window.getComputedStyle(el);
              return st.display !== 'none' && st.visibility !== 'hidden';
            })
            .map(el => el.getAttribute('question-name') || '')
            .filter(Boolean)
            .join('+');
          return curNames.length > 0 && curNames !== prevKey;
        },
        beforeClickKey,
        { timeout: 10000 }
      ).catch(err => {
        logger.warn(`[문항 전환 대기 폴백: ${beforeClickKey}] ${err.message}`);
      });
      await acceptAnySurveyConfirmModal(page);
      await waitForQuestionReady(page, 45000);
    }

    throw new Error(`[#${quotaIndex} ${cellDesc}] 최대 페이지 순회 한도(180단계)를 초과하였습니다.`);
  } finally {
    if (browser) {
      await browser.close().catch(err => logger.warn(`[에너지총조사 수송 브라우저 종료 경고] ${err.message}`));
    }
  }
}
