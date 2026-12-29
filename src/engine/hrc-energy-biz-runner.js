import { launchChromium } from '../utils/chromium-launcher.js';
import fs from 'fs';
import path from 'path';
import { logger } from '../utils/logger.js';
import {
  KOREAN_SIGNATURE_STYLES,
  buildKoreanSignatureStrokes
} from '../utils/korean-signature.js';
import {
  parsePhoneParts,
  normalizeHrcSignerName,
  normalizeHrcSignerPhoneParts
} from './hrc-energy-runner.js';
import {
  createHrcDistributedPacer,
  sanitizeHrcKoreanEnglishName
} from '../utils/hrc-energy-pacing.js';

const HRC_BASE_URL = 'https://tapi.hrcglobal.com';

/**
 * 한국리서치 TAPI [상업·공공 사업체 부문] (AnswerInfo2) 답례품 수령증 전자서명
 * - 신세계상품권 5,000원 선택 + 응답자 성명·휴대폰 + 8종 한글 자모 필체 서명 저장
 */
export async function signHrcEnergyBizGiftReceipt(page, {
  uid,
  loginId = '700189',
  loginPw = '700189',
  contactName = '',
  fallbackName = '',
  tel1 = '',
  tel2 = '',
  tel3 = '',
  rawPhone = '',
  forcedStyleIndex = null,
  reportDir = null,
  capturedSteps = null
} = {}) {
  const uidStr = String(uid || '').trim();
  if (!uidStr) {
    return { ok: false, reason: 'missing_uid' };
  }

  const uidSeed = parseInt(uidStr.replace(/\D/g, ''), 10) || 300602;
  const nameSeed = Array.from(String(contactName || fallbackName || '')).reduce((acc, ch) => acc + ch.charCodeAt(0), 0);
  const combinedSeed = uidSeed + nameSeed * 17;
  const styleIdx = (forcedStyleIndex !== null && forcedStyleIndex !== undefined && forcedStyleIndex !== 'auto')
    ? (Number(forcedStyleIndex) % KOREAN_SIGNATURE_STYLES.length)
    : (combinedSeed % KOREAN_SIGNATURE_STYLES.length);
  const styleCfg = KOREAN_SIGNATURE_STYLES[styleIdx];

  const answerInfoUrl = `${HRC_BASE_URL}/q260342/AnswerInfo2?pid=${uidStr}&page=1`;
  await page.goto(answerInfoUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });

  if (page.url().includes('/Home/Login')) {
    await page.fill('input[type="text"]', String(loginId));
    await page.fill('input[type="password"]', String(loginPw || loginId));
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }),
      page.click('button[type="submit"], input[type="submit"]')
    ]);
    const hasProjectLink = await page.$('a[onclick*="2026-89-0342C"]');
    if (hasProjectLink) {
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 25000 }),
        page.click('a[onclick*="2026-89-0342C"]')
      ]);
    }
    await page.goto(answerInfoUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
  }

  await page.waitForTimeout(400);

  const answerInfoStatus = await page.evaluate(() => {
    const c1Name = (document.querySelector('#contact1Name')?.value || '').trim();
    const c1P1 = (document.querySelector('#contact1TelPrefix')?.value || '').trim();
    const c1P2 = (document.querySelector('#contact1Tel2')?.value || '').trim();
    const c1P3 = (document.querySelector('#contact1Tel3')?.value || '').trim();
    const completeBoxText = (document.querySelector('.gift-complete-box')?.innerText || '').trim();
    const sigBtn = document.querySelector('#insertSignature, button[onclick*="Signature"], a[href*="Signature"]');
    const sigOnclick = sigBtn?.getAttribute('onclick') || '';
    const sigHref = sigBtn?.getAttribute('href') || '';
    const scriptsText = Array.from(document.querySelectorAll('script')).map(s => s.innerText).join('\n');
    const urlMatch = (sigOnclick + '\n' + sigHref + '\n' + scriptsText).match(/Signature\?[^'"\s)]+/);
    return {
      c1Name,
      c1P1,
      c1P2,
      c1P3,
      alreadySigned: completeBoxText.includes('서명 완료'),
      completeBoxText,
      hasInsertBtn: Boolean(sigBtn),
      extractedSigPath: urlMatch ? urlMatch[0] : ''
    };
  });

  const signerName = normalizeHrcSignerName(
    contactName || answerInfoStatus.c1Name,
    fallbackName || contactName || '김철수'
  );
  const [hp1, hp2, hp3] = normalizeHrcSignerPhoneParts(
    tel1 || answerInfoStatus.c1P1,
    tel2 || answerInfoStatus.c1P2,
    tel3 || answerInfoStatus.c1P3,
    rawPhone,
    uidSeed
  );
  const fullPhone = `${hp1}-${hp2}-${hp3}`;

  if (!answerInfoStatus.c1Name || !answerInfoStatus.c1P2 || !answerInfoStatus.c1P3) {
    await page.evaluate(async ({ sName, p1, p2, p3 }) => {
      const nameEl = document.querySelector('#contact1Name');
      const preEl = document.querySelector('#contact1TelPrefix');
      const midEl = document.querySelector('#contact1Tel2');
      const lastEl = document.querySelector('#contact1Tel3');
      if (nameEl && !nameEl.value.trim()) nameEl.value = sName;
      if (preEl && (!preEl.value || preEl.value === 'NONE')) preEl.value = p1;
      if (midEl && !midEl.value.trim()) midEl.value = p2;
      if (lastEl && !lastEl.value.trim()) lastEl.value = p3;
      if (typeof window.buildSaveData === 'function' && typeof window.$ !== 'undefined') {
        await new Promise(resolve => {
          window.$.post('./SaveInfo2', window.buildSaveData(), () => resolve()).fail(() => resolve());
        });
      }
    }, { sName: signerName, p1: hp1, p2: hp2, p3: hp3 }).catch(err => logger.warn(`[HRC 사업체 SaveInfo2 경고] ${err.message}`));
  }

  if (answerInfoStatus.alreadySigned) {
    logger.info(`[HRC 사업체 답례품 서명] UID=${uidStr} 이미 서명 완료 상태입니다 (${answerInfoStatus.completeBoxText})`);
    return {
      ok: true,
      alreadySigned: true,
      uid: uidStr,
      signerName,
      phone: fullPhone,
      signerPhone: fullPhone,
      giftBrand: '신세계',
      giftValue: '5000',
      giftLabel: '신세계상품권 5,000원',
      styleLabel: styleCfg.label
    };
  }

  const sigUrl = `${HRC_BASE_URL}/q260342/Signature?pn=q260342&pid=${uidStr}&listName=q260342_List`;

  await page.goto(sigUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
  await page.waitForSelector('#giftItem', { timeout: 15000 });
  await page.waitForSelector('#sig canvas', { timeout: 15000 });
  await page.waitForTimeout(250);

  const denseStrokes = buildKoreanSignatureStrokes({
    targetName: signerName,
    seed: combinedSeed,
    styleCfg,
    canvasWidth: 558,
    canvasHeight: 158
  });

  const drawRes = await page.evaluate(({ targetName, p1, p2, p3, denseStrokes, styleCfg }) => {
    window.__hrcSigSaved = false;
    window.opener = {
      location: {
        reload: function () {
          window.__hrcSigSaved = true;
        }
      }
    };
    window.close = function () {
      window.__hrcSigSaved = true;
    };

    const giftSel = document.querySelector('#giftItem');
    if (!giftSel) return { ok: false, reason: '#giftItem not found' };
    const shinsegaeOpt =
      giftSel.querySelector('option[data-brand="신세계"]') ||
      Array.from(giftSel.options).find(o => (o.text || '').includes('신세계')) ||
      giftSel.options[1];
    if (shinsegaeOpt) {
      shinsegaeOpt.selected = true;
      giftSel.dispatchEvent(new Event('change', { bubbles: true }));
    }

    const nameInput = document.querySelector('#name');
    if (nameInput) {
      nameInput.value = targetName;
      nameInput.dispatchEvent(new Event('input', { bubbles: true }));
      nameInput.dispatchEvent(new Event('change', { bubbles: true }));
    }

    const hp1Sel = document.querySelector('#hp1');
    const hp2Input = document.querySelector('#hp2');
    const hp3Input = document.querySelector('#hp3');
    if (hp1Sel) {
      hp1Sel.value = p1;
      hp1Sel.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (hp2Input) {
      hp2Input.value = p2;
      hp2Input.dispatchEvent(new Event('input', { bubbles: true }));
      hp2Input.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (hp3Input) {
      hp3Input.value = p3;
      hp3Input.dispatchEvent(new Event('input', { bubbles: true }));
      hp3Input.dispatchEvent(new Event('change', { bubbles: true }));
    }

    const canvas = document.querySelector('#sig canvas');
    if (!canvas) return { ok: false, reason: '#sig canvas not found' };
    const cw = canvas.width || canvas.offsetWidth || 558;
    const ch = canvas.height || canvas.offsetHeight || 158;

    if (typeof window.$ !== 'undefined' && window.$('#sig').signature) {
      window.$('#sig').signature('clear');
      window.$('#sig').signature('draw', { lines: denseStrokes });
    }

    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cw, ch);
      ctx.strokeStyle = '#111827';
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      for (const line of denseStrokes) {
        for (let i = 0; i < line.length - 1; i++) {
          const progress = i / Math.max(1, line.length - 1);
          const pressure = Math.sin(progress * Math.PI);
          ctx.lineWidth = styleCfg.minW + (styleCfg.maxW - styleCfg.minW) * (0.35 + 0.65 * pressure);
          ctx.beginPath();
          ctx.moveTo(line[i][0], line[i][1]);
          ctx.lineTo(line[i + 1][0], line[i + 1][1]);
          ctx.stroke();
        }
      }
    }

    const dataUrl = canvas.toDataURL('image/png');
    const sigInput = document.querySelector('#signatureID');
    if (sigInput) {
      sigInput.value = dataUrl;
    }

    return {
      ok: Boolean(dataUrl && dataUrl.startsWith('data:image/')),
      strokeCount: denseStrokes.length
    };
  }, {
    targetName: signerName,
    p1: hp1,
    p2: hp2,
    p3: hp3,
    denseStrokes,
    styleCfg
  });

  if (!drawRes?.ok) {
    throw new Error(`[UID ${uidStr}] 사업체 답례품 수령증 서명 생성 실패: ${drawRes?.reason || '알 수 없는 오류'}`);
  }

  if (reportDir) {
    const fileName = `step_GIFT_SIGN_${uidStr}_${Date.now()}.png`;
    await page.screenshot({ path: path.join(reportDir, fileName), fullPage: true }).catch(err => logger.warn(`[Screenshot 경고] ${err.message}`));
    if (Array.isArray(capturedSteps)) {
      capturedSteps.push({
        step: 'GIFT_SIGNATURE',
        stepIndex: capturedSteps.length + 1,
        title: `답례품 수령증 서명 (${signerName} · 신세계 5,000원 · ${styleCfg.label})`,
        file: fileName,
        url: `/reports/${path.basename(path.dirname(reportDir))}/${path.basename(reportDir)}/${fileName}`
      });
    }
  }

  await page.click('#ok');
  for (let w = 0; w < 30; w++) {
    await page.waitForTimeout(200);
    const done = await page.evaluate(() => Boolean(window.__hrcSigSaved));
    if (done) break;
  }

  await page.goto(answerInfoUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
  await page.waitForTimeout(300);
  const verified = await page.evaluate(() => {
    const txt = (document.querySelector('.gift-complete-box')?.innerText || '').trim();
    return {
      signed: txt.includes('서명 완료'),
      text: txt
    };
  });

  logger.info(`[HRC 사업체 답례품 서명 완료] UID=${uidStr}, 성명=${signerName}, 연락처=${fullPhone}, 상품권=신세계 5,000원, 필체="${styleCfg.label}", 확인="${verified.text || '저장됨'}"`);

  return {
    ok: verified.signed,
    alreadySigned: false,
    uid: uidStr,
    signerName,
    phone: fullPhone,
    signerPhone: fullPhone,
    giftBrand: '신세계',
    giftValue: '5000',
    giftLabel: '신세계상품권 5,000원',
    styleLabel: styleCfg.label,
    verifiedText: verified.text
  };
}

async function waitForRpsReady(page) {
  let ready = true;
  await page.waitForFunction(() => {
    const jqActive = (typeof window.$ !== 'undefined' && typeof window.$.active === 'number') ? window.$.active : 0;
    if (jqActive > 0) return false;
    const qv = document.querySelector('#QuestionView');
    const txt = (qv?.innerText || document.body?.innerText || '');
    if (txt.includes('조사완료') && txt.includes('정상적으로 완료')) return true;
    const cv = document.querySelector('#CurrentVariable')?.value || '';
    const err = document.querySelector('#ErrorMessage')?.value || '';
    const alertMsg = document.querySelector('#AlertMessage')?.value || '';
    return qv && qv.innerHTML.trim().length > 80 && cv !== '' && (
      (typeof window.isRun !== 'undefined' && window.isRun === false) ||
      err !== '' ||
      alertMsg !== ''
    );
  }, { timeout: 35000 }).catch(err => {
    ready = false;
    logger.warn(`[HRC 사업체 waitForRpsReady 경고] ${err.message}`);
  });

  if (!ready) {
    // GoNext XHR 요청이 아직 진행 중(isRun=true 또는 $.active>0)이면 중복 GoNext 발사 방지를 위해 추가 대기
    await page.waitForFunction(() => {
      const jqActive = (typeof window.$ !== 'undefined' && typeof window.$.active === 'number') ? window.$.active : 0;
      return jqActive === 0 && (typeof window.isRun === 'undefined' || window.isRun === false);
    }, { timeout: 20000 }).then(() => {
      ready = true;
    }).catch(err => {
      logger.warn(`[HRC 사업체 XHR 지연 지속] ${err.message}`);
    });
  }
  await page.waitForTimeout(250);
  return ready;
}

async function extractRpsStep(page) {
  return await page.evaluate(() => {
    const qv = document.querySelector('#QuestionView');
    const cv = document.querySelector('#CurrentVariable')?.value || '';
    const pct = document.querySelector('#progress_num_txt')?.innerText?.trim() || '';
    const err = document.querySelector('#ErrorMessage')?.value || '';
    const alertMsg = document.querySelector('#AlertMessage')?.value || '';
    const text = (qv?.innerText || document.body?.innerText || '').replace(/\s+/g, ' ').trim();
    const isCompleted = text.includes('조사완료') && text.includes('정상적으로 완료');
    const q1300Filled = (document.querySelector('#q1300_op9')?.value || '').trim() !== '';
    return { cv, pct, err, alertMsg, text, isCompleted, q1300Filled };
  });
}

function hashBizUnit(uid, salt = 1) {
  const str = `${String(uid || '300602').trim()}:${salt}`;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 100000) / 100000;
}

/**
 * 사업체 슬롯별 엔지니어링 응답 플랜 생성기
 */
export function buildCommercialSurveyPlan(slotData = {}) {
  const uidStr = String(slotData.uid || '300602').trim();
  const uidNum = parseInt(uidStr.replace(/\D/g, ''), 10) || 300602;
  const randInt = (min, max, salt) => min + Math.floor(hashBizUnit(uidStr, salt) * (max - min + 1));
  const randChoice = (arr, salt) => arr[randInt(0, arr.length - 1, salt)];

  const isBuildingManager = Boolean(slotData.isBuildingManager);
  const totalBuildings = Math.max(1, Number(slotData.totalBuildings) || 1);
  const fullUseBuildings = isBuildingManager
    ? Math.max(1, Number(slotData.fullUseBuildings ?? totalBuildings))
    : 0;
  const areaM2 = Math.max(20, Math.round(Number(slotData.areaM2 || slotData.estimatedGrossAreaM2 || 120)));

  const totalEmp = Math.max(1, Number(slotData.totalEmp) || 4);
  const regularEmp = Math.min(totalEmp, Math.max(0, Number(slotData.regularEmp ?? totalEmp)));
  const otherEmp = Math.max(0, totalEmp - regularEmp);
  const maleRatio = 0.44 + hashBizUnit(uidStr, 11) * 0.24;
  let maleRegular = Math.min(regularEmp, Math.max(0, Number(slotData.maleRegular ?? Math.round(regularEmp * maleRatio))));
  const respGender = String(slotData.respondentGender || '').trim();
  if (regularEmp >= 1) {
    if (respGender.startsWith('남') && maleRegular < 1) maleRegular = 1;
    if (respGender.startsWith('여') && maleRegular >= regularEmp) maleRegular = Math.max(0, regularEmp - 1);
  }
  const maleOther = Math.min(otherEmp, Math.max(0, Number(slotData.maleOther ?? Math.round(otherEmp * 0.5))));
  const maleTotal = maleRegular + maleOther;

  const ksic2 = String(slotData.ksic2 || '71').trim();
  const isLodging = ksic2 === '55';
  const isCampLodging = isLodging && /캠핑|글램핑|풀빌라|야영/.test(String(slotData.companyName || ''));
  const workMonths = Math.min(12, Math.max(1, Number(slotData.workMonths) || 12));
  const isRetailOrService = ['45', '47', '56', '86', '90', '91', '95'].includes(ksic2);
  const defaultClosedDays = isLodging
    ? (isCampLodging ? randInt(1, 3, 18) : 0)
    : (isRetailOrService ? randInt(4, 8, 18) : randChoice([8, 8, 9, 9, 10], 18));
  const closedDays = Math.min(25, Math.max(0, Number(slotData.closedDays ?? defaultClosedDays)));
  const workDayCode = String(slotData.workDayCode || (isLodging || (isRetailOrService && defaultClosedDays <= 6) ? '3' : '1')); // '1': 주중만, '3': 주중+주말
  const defaultWeekdayStart = isLodging
    ? (isCampLodging ? 8 : 0)
    : (isRetailOrService ? randChoice([8, 9, 9, 10], 19) : randChoice([8, 9, 9, 9, 10], 19));
  const defaultWeekdayEnd = isLodging
    ? (isCampLodging ? 22 : 23)
    : (isRetailOrService ? randChoice([18, 19, 20, 21], 20) : randChoice([18, 18, 18, 19, 19], 20));
  const weekdayStart = Number(slotData.weekdayStart ?? defaultWeekdayStart);
  const weekdayEnd = Number(slotData.weekdayEnd ?? defaultWeekdayEnd);
  const weekendStart = Number(slotData.weekendStart ?? (isLodging ? (isCampLodging ? 8 : 0) : randChoice([9, 10, 10], 23)));
  const weekendEnd = Number(slotData.weekendEnd ?? (isLodging ? (isCampLodging ? 22 : 23) : randChoice([18, 19, 20, 21], 24)));

  const heatingRatio = Number(slotData.heatingRatio) || randInt(80, 96, 21);
  const coolingRatio = Number(slotData.coolingRatio) || randInt(80, 96, 22);

  // B3 취사 및 D4 도시가스
  const useCooking = Boolean(slotData.useCooking);
  const cookingGasDevices = Math.max(
    1,
    Number(slotData.cookingGasDevices) || (isLodging ? (totalEmp >= 200 ? 10 : (totalEmp >= 50 ? 6 : 4)) : 3)
  );
  const useCityGas = Boolean(slotData.useCityGas || useCooking);
  const hasSolar = Boolean(slotData.hasSolar);

  // B4 대표공간 및 조명 (120㎡·LED 17개 고정 클론 원천 제거 -> 실사용 면적·비중과 100% 정합)
  const repSpaceName = String(slotData.repSpaceName || (isLodging ? (isCampLodging ? '객실·글램핑동' : '객실') : '사무실')).trim();
  const repSpaceRatio = Math.min(
    95,
    Math.max(
      50,
      Number(slotData.repSpaceRatio)
        || (isLodging
          ? (totalEmp >= 50 ? randInt(62, 74, 31) : randInt(70, 84, 31))
          : (areaM2 >= 1500 ? randInt(52, 74, 31) : randInt(64, 88, 31)))
    )
  );
  let computedRepAvgM2;
  if (isLodging && /객실/.test(repSpaceName)) {
    // 숙박업 대표공간 '객실' 1실 평균 면적: 5성급/대형 32~46㎡, 중형 호텔 24~34㎡, 소형 모텔/스테이 19~28㎡, 글램핑/풀빌라 26~42㎡
    if (isCampLodging) computedRepAvgM2 = randInt(26, 42, 32);
    else if (totalEmp >= 50) computedRepAvgM2 = randInt(32, 46, 32);
    else if (totalEmp >= 10) computedRepAvgM2 = randInt(24, 34, 32);
    else computedRepAvgM2 = randInt(19, 28, 32);
  } else if (areaM2 <= 800) {
    // 단일 사업장: 전체 면적 × 대표공간 비중(%)과 일치
    computedRepAvgM2 = Math.round(areaM2 * (repSpaceRatio / 100));
  } else {
    // 다층·대형 시설(골프장 클럽하우스, 대형병원, 정수장 등): 층/홀 단위 대표공간 평균면적 다양화
    const subSpaces = Math.max(2, Math.min(18, Math.round(areaM2 / randInt(320, 620, 32))));
    computedRepAvgM2 = Math.round((areaM2 * (repSpaceRatio / 100)) / subSpaces);
  }
  const repSpaceAvgM2 = Math.max(
    15,
    Math.min(areaM2, Math.round(Number(slotData.repSpaceAvgM2) || computedRepAvgM2))
  );
  const sqmPerFixture = (isLodging && /객실/.test(repSpaceName))
    ? (4.2 + hashBizUnit(uidStr, 33) * 1.8) // 객실 1실당 조명 약 4~9개
    : (5.6 + hashBizUnit(uidStr, 33) * 3.6); // 5.6 ~ 9.2㎡당 등기구 1개
  const totalFixtures = Math.max(4, Math.min(500, Math.round(repSpaceAvgM2 / sqmPerFixture)));

  const bldgHint = `${String(slotData.siteBuildingName || slotData.buildingName || '')} ${String(slotData.detailAddress || '')} ${String(slotData.companyName || '')}`;
  const isModernTower = /테크노|디지털|타워|센터|밸리|플레이스|스퀘어|플라자|포레나|위워크|아르테온|헤센|비즈|U1|KCP/i.test(bldgHint);
  const isSpotLightEligible = ksic2 === '59'
    || /스튜디오|영상|프로덕션|필름|미디어|은행|금고|신협|증권|전시|매장/.test(bldgHint);
  const lightMixSeed = hashBizUnit(uidStr, 35);

  let defaultFluorescent = 0;
  let defaultHalogen = 0;
  let defaultLed = totalFixtures;

  if (isSpotLightEligible && lightMixSeed >= 0.76) {
    // 영상·스튜디오·창구/영업장 일부: LED 주력 + 할로겐(스팟·촬영조명 2~6개) 혼용
    defaultHalogen = Math.min(6, Math.max(2, 2 * randInt(1, 3, 36)));
    if (!isModernTower && totalFixtures >= 12 && hashBizUnit(uidStr, 37) >= 0.55) {
      defaultFluorescent = 2 * randInt(1, 2, 38);
    }
    defaultLed = Math.max(3, totalFixtures - defaultFluorescent - Math.floor(defaultHalogen / 2));
  } else if (
    (!isModernTower && totalEmp < 100 && lightMixSeed < 0.42)
    || (isModernTower && totalEmp < 30 && lightMixSeed < 0.14)
  ) {
    // 일반 중소 빌딩·소규모 호실 약 25%: LED 주력 + 형광등(보조실·창고·기존 등기구 짝수 2~14개) 혼용
    const rawFl = Math.max(2, Math.round(totalFixtures * (0.18 + hashBizUnit(uidStr, 37) * 0.16)));
    defaultFluorescent = Math.min(16, Math.max(2, Math.round(rawFl / 2) * 2));
    if (defaultFluorescent >= totalFixtures - 1) {
      defaultFluorescent = Math.max(2, Math.floor((totalFixtures - 2) / 2) * 2);
    }
    defaultLed = Math.max(2, totalFixtures - defaultFluorescent);
  }

  const fluorescentCount = slotData.fluorescentCount !== undefined && slotData.fluorescentCount !== null
    ? Math.max(0, Number(slotData.fluorescentCount) || 0)
    : defaultFluorescent;
  const halogenCount = slotData.halogenCount !== undefined && slotData.halogenCount !== null
    ? Math.max(0, Number(slotData.halogenCount) || 0)
    : defaultHalogen;
  const ledCount = Math.max(
    2,
    Math.min(500, Number(slotData.ledCount) || defaultLed)
  );

  // B6 에너지다소비 기기 코드 목록 (서버실 없음[B5-1=2]과 정합하도록 21 서버용컴퓨터는 제외하고 규모·업종별 자연 분화)
  let defaultB6 = ['11', '12'];
  if (isLodging) {
    defaultB6 = totalEmp >= 50
      ? ['11', '12', '13', '14', '22', '31', '33', '34']
      : (totalEmp >= 10 ? ['11', '12', '13', '31', '33', '34'] : (isCampLodging ? ['11', '13', '31'] : ['11', '13', '33', '34']));
  } else {
    const b6Seed = hashBizUnit(uidStr, 39);
    const isVideoSector = ksic2 === '59';
    if (totalEmp < 5) {
      if (isVideoSector) defaultB6 = b6Seed < 0.5 ? ['11', '23'] : ['11', '12', '23'];
      else defaultB6 = b6Seed < 0.45 ? ['11'] : ['11', '12'];
    } else if (totalEmp < 10) {
      if (isVideoSector) defaultB6 = b6Seed < 0.5 ? ['11', '12', '23'] : ['11', '12', '13', '23'];
      else if (b6Seed < 0.52) defaultB6 = ['11', '12'];
      else if (b6Seed < 0.78) defaultB6 = ['11', '12', '13'];
      else defaultB6 = ['11', '12', '14'];
    } else if (totalEmp < 20) {
      if (isVideoSector) defaultB6 = b6Seed < 0.5 ? ['11', '12', '13', '23'] : ['11', '12', '14', '22', '23'];
      else if (b6Seed < 0.34) defaultB6 = ['11', '12'];
      else if (b6Seed < 0.62) defaultB6 = ['11', '12', '13'];
      else if (b6Seed < 0.84) defaultB6 = ['11', '12', '14'];
      else defaultB6 = ['11', '12', '22'];
    } else if (totalEmp < 50) {
      if (isVideoSector) defaultB6 = ['11', '12', '13', '14', '23'];
      else if (b6Seed < 0.30) defaultB6 = ['11', '12', '13'];
      else if (b6Seed < 0.58) defaultB6 = ['11', '12', '14'];
      else if (b6Seed < 0.82) defaultB6 = ['11', '12', '13', '22'];
      else defaultB6 = ['11', '12', '13', '14', '22'];
    } else {
      if (isVideoSector) {
        defaultB6 = ['11', '12', '13', '14', '22', '23'];
      } else if (totalEmp >= 100 && b6Seed >= 0.65) {
        defaultB6 = ['11', '12', '13', '14', '22', '24'];
      } else if (b6Seed < 0.35) {
        defaultB6 = ['11', '12', '13', '22'];
      } else {
        defaultB6 = ['11', '12', '13', '14', '22'];
      }
    }
  }
  const b6Codes = (Array.isArray(slotData.b6Codes) && slotData.b6Codes.length > 0)
    ? slotData.b6Codes.map(String)
    : defaultB6;

  // D2 월별 일반전기 소비량 (kWh) — 업종별 현실 부하밀도 + UID별 연속 분산
  const densityJitter = 0.88 + hashBizUnit(uidStr, 41) * 0.26;
  let baseDensity = 104;
  if (ksic2 === '36') baseDensity = isBuildingManager ? 285 : 125; // 상수도 정수장(펌프 상시가동) vs 일반 용수사무실
  else if (ksic2 === '37') baseDensity = 195; // 하수·폐수·분뇨 처리업(펌프·폭기·처리설비)
  else if (ksic2 === '38') baseDensity = 158; // 폐기물 수집운반·처리 및 원료재생업
  else if (ksic2 === '39') baseDensity = 118; // 환경 정화 및 복원업
  else if (ksic2 === '55') baseDensity = totalEmp >= 200 ? 188 : (isCampLodging || /고우헌|언커먼/.test(String(slotData.companyName || '')) ? 136 : 168); // 숙박업(호텔·모텔·리조트·캠핑)
  else if (ksic2 === '56') baseDensity = 245; // 음식점·카페
  else if (ksic2 === '58') baseDensity = 116; // 출판업(서적·SW·게임 개발·공급)
  else if (ksic2 === '59') baseDensity = 134; // 영상·오디오 기록물 제작 및 배급업(편집·스튜디오 장비)
  else if (ksic2 === '62') baseDensity = 126; // 컴퓨터 프로그래밍, 시스템 통합 및 관리업
  else if (ksic2 === '63') baseDensity = 124; // 정보서비스업(데이터·포털·호스팅·플랫폼)
  else if (ksic2 === '64') baseDensity = /은행|신용협동조합|신협|금고|농협|수협/.test(String(slotData.companyName || '')) ? 128 : 112; // 금융업(영업점·사무실)
  else if (ksic2 === '66') baseDensity = 108; // 금융 및 보험 관련 서비스업
  else if (ksic2 === '86') baseDensity = 200; // 요양병원·의료기관
  else if (ksic2 === '47' || ksic2 === '45') baseDensity = 172; // 판매·전시장·소매 매장
  else if (ksic2 === '91') baseDensity = 148; // 피트니스·골프·실내체육시설
  else if (ksic2 === '95') baseDensity = 132; // 자동차·기계 수리·정비업
  else if (ksic2 === '90') baseDensity = 135; // 창작·독서실
  else if (ksic2 === '70') baseDensity = 128; // 연구개발업(시험·연구장비)
  else if (ksic2 === '72') baseDensity = 112; // 건축기술·엔지니어링·과학기술 서비스업
  else if (ksic2 === '85') baseDensity = 114; // 교육·유치원·학원
  else if (ksic2 === '87') baseDensity = useCooking ? 138 : 98; // 어린이집·입소요양원 vs 재가복지 사무실
  const annualKwhPerM2 = Number(slotData.annualKwhPerM2) || Math.round(baseDensity * densityJitter);

  const resolvedElecSeasonCurve = (ksic2 === '36' && isBuildingManager)
    ? [0.084, 0.079, 0.082, 0.080, 0.083, 0.086, 0.091, 0.092, 0.083, 0.080, 0.079, 0.081] // 정수장 연중 균등+하절기 소폭 상승
    : (isLodging
      ? [0.092, 0.086, 0.078, 0.071, 0.072, 0.083, 0.102, 0.109, 0.081, 0.071, 0.074, 0.081] // 숙박업 24시간 상시조명·급탕 + 동하절기 냉난방 피크
      : [0.097, 0.090, 0.074, 0.065, 0.067, 0.082, 0.105, 0.113, 0.080, 0.066, 0.072, 0.089]);
  const baseAnnualKwh = Math.max(1800, Math.round(areaM2 * annualKwhPerM2));
  const monthlyElecKwh = resolvedElecSeasonCurve.map((w, mIdx) => {
    const mJitter = 0.94 + hashBizUnit(uidStr, 100 + mIdx) * 0.12;
    return Math.max(95, Math.round(baseAnnualKwh * w * mJitter));
  });

  // D2 전기 용도별 소비비중 (합계 100%, 업종 특성 반영 + UID 독립 해시로 3패턴 클론 제거)
  let elecHeatPct;
  let elecCoolPct;
  let elecPowerPct;
  let elecLightPct;
  let elecEtcLabel = '사무기기';

  if (ksic2 === '36' && isBuildingManager) {
    // 정수장·수도사업소: 취수·송수 펌프 동력 중심
    elecPowerPct = randInt(54, 64, 51);
    elecHeatPct = randInt(9, 14, 52);
    elecCoolPct = randInt(8, 12, 53);
    elecLightPct = randInt(7, 11, 54);
    elecEtcLabel = '제어·계측설비';
  } else if (isLodging) {
    // 숙박업: 난방/급탕 + 객실냉방 + 24시간 조명 + 엘리베이터·급배수펌프 동력 + 객실가전·세탁설비
    if (areaM2 >= 2000) {
      elecHeatPct = randInt(26, 33, 51);
      elecCoolPct = randInt(23, 29, 52);
      elecPowerPct = randInt(13, 19, 53);
      elecLightPct = randInt(15, 20, 54);
    } else {
      elecHeatPct = randInt(32, 39, 51);
      elecCoolPct = randInt(22, 28, 52);
      elecPowerPct = randInt(7, 12, 53);
      elecLightPct = randInt(15, 21, 54);
    }
    elecEtcLabel = '객실가전·세탁설비';
  } else if (ksic2 === '95') {
    // 자동차·기계 수리업: 리프트·컴프레서 동력 비중 반영
    elecPowerPct = randInt(24, 34, 51);
    elecHeatPct = randInt(21, 28, 52);
    elecCoolPct = randInt(18, 24, 53);
    elecLightPct = randInt(13, 18, 54);
    elecEtcLabel = '정비·공구기기';
  } else if (ksic2 === '91') {
    // 스포츠·피트니스·골프: 공조 + 조명 + 운동·시뮬레이터 기기
    elecHeatPct = randInt(24, 32, 51);
    elecCoolPct = randInt(25, 33, 52);
    elecLightPct = randInt(18, 25, 53);
    elecPowerPct = randInt(8, 14, 54);
    elecEtcLabel = '운동·시설기기';
  } else if (ksic2 === '56') {
    elecHeatPct = randInt(22, 28, 51);
    elecCoolPct = randInt(25, 32, 52);
    elecLightPct = randInt(14, 20, 53);
    elecPowerPct = randInt(9, 15, 54);
    elecEtcLabel = '주방·매장기기';
  } else if (ksic2 === '86') {
    elecHeatPct = randInt(25, 32, 51);
    elecCoolPct = randInt(23, 30, 52);
    elecLightPct = randInt(17, 22, 53);
    elecPowerPct = randInt(10, 16, 54);
    elecEtcLabel = '의료·병동기기';
  } else if (ksic2 === '47' || ksic2 === '45') {
    elecHeatPct = randInt(22, 29, 51);
    elecCoolPct = randInt(25, 32, 52);
    elecLightPct = randInt(22, 29, 53);
    elecPowerPct = randInt(6, 11, 54);
    elecEtcLabel = '매장기기';
  } else if (ksic2 === '59') {
    elecHeatPct = randInt(22, 29, 51);
    elecCoolPct = randInt(24, 31, 52);
    elecLightPct = randInt(16, 22, 53);
    elecPowerPct = randInt(5, 10, 54);
    const videoLabels = ['영상 편집장비', '편집 및 사무기기', '촬영 및 편집장비', '음향 편집장비', '제작 장비 및 PC'];
    elecEtcLabel = videoLabels[randInt(0, videoLabels.length - 1, 56)];
  } else if (ksic2 === '62' || ksic2 === '63' || ksic2 === '58') {
    elecHeatPct = randInt(23, 31, 51);
    elecCoolPct = randInt(24, 31, 52);
    elecLightPct = randInt(15, 21, 53);
    elecPowerPct = randInt(5, 10, 54);
    const itLabels = ['PC 및 사무기기', '컴퓨터 등 사무기기', '사무용 전산기기', '전산 및 사무기기', '사무기기', 'OA 및 전산장비'];
    elecEtcLabel = itLabels[randInt(0, itLabels.length - 1, 56)];
  } else if (ksic2 === '64' || ksic2 === '66') {
    elecHeatPct = randInt(26, 34, 51);
    elecCoolPct = randInt(24, 31, 52);
    elecLightPct = randInt(17, 23, 53);
    elecPowerPct = randInt(5, 11, 54);
    const finLabels = ['사무기기', 'PC 및 사무기기', '전산 및 사무기기', 'OA기기', '컴퓨터 및 사무용기기'];
    elecEtcLabel = finLabels[randInt(0, finLabels.length - 1, 56)];
  } else {
    elecHeatPct = randInt(27, 36, 51);
    elecCoolPct = randInt(23, 31, 52);
    elecLightPct = randInt(16, 24, 53);
    elecPowerPct = randInt(5, 12, 54);
    const officeLabels = ['사무기기', 'PC 및 사무기기', 'OA기기', '컴퓨터 등 사무기기'];
    elecEtcLabel = officeLabels[randInt(0, officeLabels.length - 1, 56)];
  }
  if (slotData.elecEtcLabel && String(slotData.elecEtcLabel).trim()) {
    elecEtcLabel = String(slotData.elecEtcLabel).trim();
  }
  let elecEtcPct = 100 - (elecHeatPct + elecCoolPct + elecPowerPct + elecLightPct);
  if (elecEtcPct < 5) {
    const need = 5 - elecEtcPct;
    elecHeatPct = Math.max(8, elecHeatPct - need);
    elecEtcPct = 100 - (elecHeatPct + elecCoolPct + elecPowerPct + elecLightPct);
  }

  // D4 월별 도시가스 소비량 (N㎥, 취사 사용 사업체)
  const gasSeasonCurve = [0.105, 0.098, 0.088, 0.078, 0.072, 0.068, 0.065, 0.065, 0.074, 0.084, 0.098, 0.105];
  const gasJitter = 0.88 + hashBizUnit(uidStr, 61) * 0.24;
  const baseAnnualGasNm3 = Number(slotData.annualGasNm3) || Math.round((
    isLodging
      ? (totalEmp >= 200 ? 38500 : (totalEmp >= 50 ? 18500 : 8400))
      : (ksic2 === '56' ? 5600
        : (ksic2 === '86' ? 11500
          : (ksic2 === '91' ? 6800
            : (areaM2 > 50000 ? areaM2 * 0.45 : 1650))))
  ) * gasJitter);
  const monthlyGasNm3 = gasSeasonCurve.map((w, mIdx) => {
    const jitter = 0.94 + hashBizUnit(uidStr, 150 + mIdx) * 0.12;
    return Math.max(30, Math.round(baseAnnualGasNm3 * w * jitter));
  });

  const rawCeoForRole = String(slotData.tapiCeoName || '').trim();
  const rawContactForRole = String(slotData.contactName || slotData.respondentName || '').trim();
  const isCeoRespondent = Boolean(
    slotData.isCeoRespondent === true ||
    (rawCeoForRole && rawContactForRole && rawCeoForRole === rawContactForRole)
  );
  const rawDept = String(slotData.departmentName || '').trim();
  const departmentName = isCeoRespondent
    ? (rawDept || '대표자')
    : ((rawDept && rawDept !== '대표자') ? rawDept : (isLodging && totalEmp >= 10 ? '시설관리팀' : '관리팀'));
  const emailLocal = slotData.respondentEmailMode === 'uid_based' ? `biz${uidNum}` : '9999999';

  return {
    isBuildingManager,
    totalBuildings,
    fullUseBuildings,
    areaM2,
    totalEmp,
    regularEmp,
    otherEmp,
    maleRegular,
    maleOther,
    maleTotal,
    ksic2,
    workMonths,
    closedDays,
    workDayCode,
    weekdayStart,
    weekdayEnd,
    weekendStart,
    weekendEnd,
    heatingRatio,
    coolingRatio,
    useCooking,
    cookingGasDevices,
    useCityGas,
    hasSolar,
    repSpaceName,
    repSpaceAvgM2,
    repSpaceRatio,
    ledCount,
    fluorescentCount,
    halogenCount,
    b6Codes,
    monthlyElecKwh,
    elecHeatPct,
    elecCoolPct,
    elecPowerPct,
    elecLightPct,
    elecEtcPct,
    elecEtcLabel,
    monthlyGasNm3,
    departmentName,
    emailLocal
  };
}

/**
 * 한국리서치 2025년 기준 에너지총조사 [상업·공공 사업체 부문] (List2 / AnswerInfo2 / Survey2) 러너
 */
export async function runHrcEnergyBizSurvey(options = {}) {
  const {
    slotData = {},
    policy = {},
    loginId: rawLoginId,
    loginPw: rawLoginPw,
    quotaIndex = 1,
    safetyGuard = true,
    reportDir = null,
    onProgress = () => {}
  } = options;

  const uid = String(slotData.uid || slotData.UID || '').trim();
  if (!uid) {
    throw new Error('실행할 사업체 쿼터의 UID가 없습니다.');
  }

  const loginId = String(rawLoginId || slotData.surveyorId || slotData.surveyorAccount || '700189').replace(/\D/g, '') || '700189';
  const loginPw = String(rawLoginPw || loginId).trim();

  if (reportDir && !fs.existsSync(reportDir)) {
    fs.mkdirSync(reportDir, { recursive: true });
  }

  const capturedSteps = [];
  let browser = null;

  try {
    browser = await launchChromium({ headless: true });
    const context = await browser.newContext({
      deviceMode: 'survey',
      surveyType: 'hrc_energy_biz',
      surveyDeviceSeed: String(slotData.uid || slotData.companyName || quotaIndex || 1),
      regionHint: String(slotData.roadAddress || slotData.address || slotData.region || ''),
      ignoreHTTPSErrors: true,
      viewport: { width: 1360, height: 920 }
    });
    const page = await context.newPage();

    page.on('dialog', async dialog => {
      try {
        await dialog.accept();
      } catch (e) {
        logger.warn(`[HRC 사업체 Dialog 경고] ${e.message}`);
      }
    });

    const respondentName = String(slotData.contactName || slotData.respondentName || slotData.ceoName || '').trim();
    const [p1, p2, p3] = parsePhoneParts(slotData.phone);
    const parsedPhoneDigits = `${p1}${p2}${p3}`.replace(/\D/g, '');
    if (!respondentName || parsedPhoneDigits.length < 9 || !p1 || !p2 || !p3) {
      throw new Error(`[UID ${uid}] 응답자 성명("${respondentName}") 또는 3칸 연락처("${slotData.phone || ''}") 형식이 유효하지 않아 중단합니다.`);
    }
    const bizPlan = buildCommercialSurveyPlan(slotData);

    const rawParticipationCode = String(
      options.participationCode || slotData.participationCode || slotData.joinCode || ''
    ).trim().toUpperCase();
    const codeParts = rawParticipationCode.match(/^([A-Z]{3})[-\s]?(\d{3})[-\s]?(\d{3})$/);
    let rpsUrl = String(options.directRpsUrl || slotData.rpsUrl || '').trim();
    let basicInfoState = {
      contactName: respondentName,
      tel1: p1,
      tel2: p2,
      tel3: p3,
      tapiCompanyName: slotData.companyName || '',
      tapiCeoName: slotData.tapiCeoName || slotData.ceoName || respondentName,
      roadAddress: slotData.roadAddress || '',
      jibunAddress: slotData.jibunAddress || '',
      detailAddress: slotData.detailAddress || ''
    };

    if (rpsUrl && rpsUrl.includes('rpssurvey.hrcglobal.com') && !rpsUrl.includes('qn=q260344L')) {
      onProgress({
        step: 'LOGIN',
        stepIndex: 1,
        totalSteps: 8,
        progress: 1,
        message: `[UID ${uid}] RPS 사업체 설문 URL 직접 접속 중...`
      });
      await page.goto(rpsUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await waitForRpsReady(page);
      rpsUrl = page.url();
    } else if (codeParts) {
      // [에너지총조사.com 신규 진입 경로] https://rpssurvey.hrcglobal.com/?qn=q260344L + 참여번호(XXX-000-000)
      const formattedCode = `${codeParts[1]}-${codeParts[2]}-${codeParts[3]}`;
      onProgress({
        step: 'LOGIN',
        stepIndex: 1,
        totalSteps: 8,
        progress: 1,
        message: `[UID ${uid}] 에너지총조사.com 참여번호(${formattedCode})로 본설문 접속 중...`
      });
      await page.goto('https://rpssurvey.hrcglobal.com/?qn=q260344L', { waitUntil: 'networkidle', timeout: 35000 });
      await page.waitForSelector('#q10_op1', { timeout: 20000 });
      await page.fill('#q10_op1', codeParts[1]);
      await page.fill('#q10_op2', codeParts[2]);
      await page.fill('#q10_op3', codeParts[3]);
      await page.click('#fakeNext');
      await page.waitForFunction(() => {
        const cv = document.querySelector('#CurrentVariable')?.value || '';
        const err = document.querySelector('#ErrorMessage')?.value || '';
        return cv === 'q20' || Boolean(err);
      }, { timeout: 20000 });

      const q20Meta = await page.evaluate(() => {
        const cv = document.querySelector('#CurrentVariable')?.value || '';
        const err = document.querySelector('#ErrorMessage')?.value || '';
        const rows = Array.from(document.querySelectorAll('.modern-info-table tr, table tr')).map(tr =>
          Array.from(tr.querySelectorAll('th, td')).map(c => c.innerText.trim())
        );
        let companyName = '';
        let roadAddress = '';
        let jibunAddress = '';
        let detailAddress = '';
        for (const r of rows) {
          if (r[0] === '사업체명') companyName = r[1] || '';
          if (r[0] === '주소' && r[1] === '도로명') roadAddress = r[2] || '';
          if (r[0] === '도로명') roadAddress = r[1] || '';
          if (r[0] === '지번') jibunAddress = r[1] || '';
          if (r[0] === '상세주소') detailAddress = r[1] || '';
        }
        return { cv, err, companyName, roadAddress, jibunAddress, detailAddress };
      });

      if (q20Meta.err || q20Meta.cv !== 'q20') {
        throw new Error(`[UID ${uid}] 참여번호(${formattedCode}) 인증 오류: ${q20Meta.err || `예상치 못한 화면(${q20Meta.cv})`}`);
      }
      if (q20Meta.companyName) basicInfoState.tapiCompanyName = q20Meta.companyName;
      if (q20Meta.roadAddress && !basicInfoState.roadAddress) basicInfoState.roadAddress = q20Meta.roadAddress;
      if (q20Meta.jibunAddress && !basicInfoState.jibunAddress) basicInfoState.jibunAddress = q20Meta.jibunAddress;
      if (q20Meta.detailAddress && q20Meta.detailAddress !== '-' && !basicInfoState.detailAddress) {
        basicInfoState.detailAddress = q20Meta.detailAddress;
      }

      logger.info(`[HRC 사업체 러너] UID=${uid} 에너지총조사.com 참여번호(${formattedCode}) 확인 완료 (${basicInfoState.tapiCompanyName} / ${basicInfoState.roadAddress})`);
      await page.locator('button', { hasText: '다음' }).first().click({ timeout: 15000 });
      await page.waitForFunction(() => {
        const cv = document.querySelector('#CurrentVariable')?.value || '';
        const txt = document.body?.innerText || '';
        return (cv !== '' && cv !== 'q20') || (txt.includes('조사완료') && txt.includes('정상적으로 완료'));
      }, { timeout: 30000 });
      await waitForRpsReady(page);
      rpsUrl = page.url();
    } else {
      // 1. 기존 TAPI 로그인 및 AnswerInfo2 진입
      onProgress({
        step: 'LOGIN',
        stepIndex: 1,
        totalSteps: 8,
        progress: 1,
        message: `[UID ${uid}] TAPI 로그인(${loginId}) 및 사업체 [기본정보] 확인 중...`
      });

      for (let loginAttempt = 1; loginAttempt <= 4; loginAttempt++) {
        try {
          await page.goto(`${HRC_BASE_URL}/Home/Login`, { waitUntil: 'domcontentloaded', timeout: 35000 });
          break;
        } catch (navErr) {
          if (loginAttempt === 4) throw navErr;
          await page.waitForTimeout(1500 * loginAttempt);
        }
      }

      await page.fill('input[type="text"]', loginId);
      await page.fill('input[type="password"]', loginPw);
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }),
        page.click('button[type="submit"], input[type="submit"]')
      ]);

      await page.waitForSelector('a[onclick*="2026-89-0342C"]', { timeout: 20000 });
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 25000 }),
        page.click('a[onclick*="2026-89-0342C"]')
      ]);

      const answerInfoUrl = `${HRC_BASE_URL}/q260342/AnswerInfo2?pid=${uid}&page=1`;
      await page.goto(answerInfoUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForSelector('#survey', { timeout: 15000 });
      await page.waitForTimeout(300);

      // AnswerInfo2 연락처1에 시트 응답자 성명·휴대폰 등록 (기존 유선번호가 연락처1에 있으면 연락처2로 안전 백업)
      basicInfoState = await page.evaluate(({ rName, p1, p2, p3 }) => {
        const c1Pre = document.querySelector('#contact1TelPrefix');
        const c1Mid = document.querySelector('#contact1Tel2');
        const c1Last = document.querySelector('#contact1Tel3');
        const c2Pre = document.querySelector('#contact2TelPrefix');
        const c2Mid = document.querySelector('#contact2Tel2');
        const c2Last = document.querySelector('#contact2Tel3');

        const curP1 = (c1Pre?.value || '').trim();
        const curP2 = (c1Mid?.value || '').trim();
        const curP3 = (c1Last?.value || '').trim();
        const curFull = `${curP1}-${curP2}-${curP3}`;
        const nextFull = `${p1}-${p2}-${p3}`;

        if (curP1 && curP1 !== 'NONE' && curP2 && curFull !== nextFull && c2Pre && c2Mid && c2Last && !c2Mid.value.trim()) {
          c2Pre.value = curP1;
          c2Pre.dispatchEvent(new Event('change', { bubbles: true }));
          c2Mid.value = curP2;
          c2Mid.dispatchEvent(new Event('input', { bubbles: true }));
          c2Last.value = curP3;
          c2Last.dispatchEvent(new Event('input', { bubbles: true }));
        }

        const nameEl = document.querySelector('#contact1Name');
        if (nameEl) {
          nameEl.value = rName;
          nameEl.dispatchEvent(new Event('input', { bubbles: true }));
          nameEl.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (c1Pre) {
          c1Pre.value = p1;
          c1Pre.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (c1Mid) {
          c1Mid.value = p2;
          c1Mid.dispatchEvent(new Event('input', { bubbles: true }));
          c1Mid.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (c1Last) {
          c1Last.value = p3;
          c1Last.dispatchEvent(new Event('input', { bubbles: true }));
          c1Last.dispatchEvent(new Event('change', { bubbles: true }));
        }

        const lines = document.body.innerText.split('\n').map(l => l.trim()).filter(Boolean);
        const getField = (label) => {
          const line = lines.find(l => l.startsWith(label + '\t') || l === label);
          if (!line) return '';
          return line.replace(new RegExp('^' + label + '\\s*'), '').trim();
        };

        return {
          contactName: rName,
          tel1: p1,
          tel2: p2,
          tel3: p3,
          tapiCompanyName: getField('사업체명'),
          tapiCeoName: getField('대표자명'),
          roadAddress: getField('주소\t도로명') || getField('도로명'),
          jibunAddress: getField('지번'),
          detailAddress: getField('상세주소')
        };
      }, { rName: respondentName, p1, p2, p3 });

      logger.info(`[HRC 사업체 러너] UID=${uid} (${slotData.companyName}) [기본정보] 저장 및 본설문 진입: 응답자=${respondentName} (${p1}-${p2}-${p3})`);

      await Promise.all([
        page.waitForURL(u => u.toString().includes('rpssurvey.hrcglobal.com'), { waitUntil: 'domcontentloaded', timeout: 35000 }),
        page.click('#survey')
      ]);
      await waitForRpsReady(page);
      rpsUrl = page.url();
    }

    // 처음 진입 시 이미 조사완료 상태인지 확인, 아니면 SQ 처음(isqpart)부터 전 문항 정합성 있게 진행
    const initialStep = await extractRpsStep(page);
    const pacer = createHrcDistributedPacer({
      uid,
      sector: 'commercial',
      policy,
      optionsPacingMode: options.pacingMode,
      slotData,
      initPct: initialStep.pct
    });
    if (pacer.enabled) {
      logger.info(`[HRC 사업체 러너] ⏱️ [자연 분산 페이싱 활성화] UID=${uid} 사업체 목표 소요시간 약 ${pacer.targetDurationLabel} (문항 난이도 가중 · 랜덤 분산)`);
      onProgress({
        step: 'PACING_INIT',
        stepIndex: 2,
        totalSteps: 8,
        progress: 3,
        message: `[UID ${uid}] 자연 분산 페이싱 활성화 — 목표 소요시간 약 ${pacer.targetDurationLabel} (문항 난이도 가중 분산)`
      });
    }
    if (!initialStep.isCompleted && initialStep.cv !== 'q1000') {
      const startUrl = new URL(rpsUrl);
      startUrl.searchParams.set('qnum', 'isqpart');
      await page.goto(startUrl.toString(), { waitUntil: 'domcontentloaded', timeout: 25000 });
      await waitForRpsReady(page);
    }

    const cleanCompanyName = sanitizeHrcKoreanEnglishName(
      basicInfoState.tapiCompanyName || slotData.companyName,
      sanitizeHrcKoreanEnglishName(slotData.companyName, `사업체 ${uid}`)
    ) || `사업체 ${uid}`;
    const cleanCeoName = sanitizeHrcKoreanEnglishName(
      basicInfoState.tapiCeoName || slotData.tapiCeoName || slotData.contactName || slotData.ceoName,
      sanitizeHrcKoreanEnglishName(slotData.contactName || slotData.ceoName, respondentName)
    ) || respondentName;

    const stepTrace = [];
    let q1390RecoveryCount = 0;

    for (let stepIdx = 0; stepIdx < 120; stepIdx++) {
      const step = await extractRpsStep(page);

      if (step.isCompleted) {
        if (reportDir) {
          const fileName = `step_BIZ_COMPLETE_${uid}_${Date.now()}.png`;
          await page.screenshot({ path: path.join(reportDir, fileName), fullPage: true }).catch(err => logger.warn(`[Screenshot 경고] ${err.message}`));
          capturedSteps.push({
            step: 'COMPLETE',
            stepIndex: capturedSteps.length + 1,
            title: '100% 조사완료 (상업·공공 사업체)',
            file: fileName,
            url: `/reports/${path.basename(path.dirname(reportDir))}/${path.basename(reportDir)}/${fileName}`
          });
        }

        onProgress({
          step: 'GIFT_SIGN',
          stepIndex: 8,
          totalSteps: 8,
          progress: 98,
          message: `[UID ${uid}] 100% 조사완료! 답례품(신세계 5,000원) 수령증 전자서명 진행 중...`
        });

        let giftSignResult = null;
        try {
          giftSignResult = await signHrcEnergyBizGiftReceipt(page, {
            uid,
            loginId,
            loginPw,
            contactName: basicInfoState.contactName,
            fallbackName: respondentName,
            tel1: basicInfoState.tel1,
            tel2: basicInfoState.tel2,
            tel3: basicInfoState.tel3,
            rawPhone: slotData.phone,
            forcedStyleIndex: policy.signatureStyleIndex ?? null,
            reportDir,
            capturedSteps
          });
        } catch (giftErr) {
          logger.warn(`[HRC 사업체 러너] UID=${uid} 답례품 서명 예외: ${giftErr.message}`);
          giftSignResult = { ok: false, uid, error: giftErr.message };
        }

        const elapsedSummary = pacer.getElapsedSummary();
        onProgress({
          step: 'COMPLETE',
          stepIndex: 8,
          totalSteps: 8,
          progress: 100,
          message: `[UID ${uid}] 100% 조사완료 및 답례품 서명 완료 (${giftSignResult?.signerName || respondentName}) [소요시간: ${elapsedSummary.elapsedLabel}]`
        });

        return {
          success: true,
          status: 'completed',
          uid,
          rpsUrl,
          basicInfoState,
          giftSignResult,
          stepTrace,
          capturedSteps,
          elapsedSec: elapsedSummary.elapsedSec,
          elapsedLabel: elapsedSummary.elapsedLabel,
          targetDurationSec: elapsedSummary.targetDurationSec
        };
      }

      // [자가 복구 가드] q1400 진입 시 상단 표에 '총 종사자 수 0 명'(직전 q1390 미저장)이 감지되면 q1390으로 복귀해 재저장
      if (step.cv === 'q1400' && /총\s*종사자\s*수\s*[:：]?\s*0\s*명/.test(step.text) && q1390RecoveryCount < 2) {
        q1390RecoveryCount++;
        logger.warn(`[HRC 사업체 러너] UID=${uid} q1400 진입 시 총 종사자 수 0명(q1390 미저장) 감지 ➔ q1390 복귀 재저장(${q1390RecoveryCount}/2)`);
        const fixUrl = new URL(rpsUrl);
        fixUrl.searchParams.set('qnum', 'q1390');
        await page.goto(fixUrl.toString(), { waitUntil: 'domcontentloaded', timeout: 25000 });
        await waitForRpsReady(page);
        continue;
      }

      const pctNum = parseInt(String(step.pct).replace(/\D/g, ''), 10) || 0;
      onProgress({
        step: step.cv || `STEP_${stepIdx + 1}`,
        stepIndex: Math.min(7, Math.max(2, Math.ceil((pctNum / 100) * 7))),
        totalSteps: 8,
        progress: pctNum,
        message: `[UID ${uid}] (${step.pct || '진행중'}) ${cleanCompanyName || slotData.companyName || ''} — 문항 ${step.cv} 처리 중...`
      });

      const actionDesc = await page.evaluate(async ({ cv, text, slotData, basicInfoState, bizPlan, cleanCompanyName, cleanCeoName }) => {
        function clk(el) {
          if (el && (el.type === 'radio' || el.type === 'checkbox') && !el.checked && !el.disabled) {
            el.click();
            return true;
          }
          return false;
        }
        function unclk(el) {
          if (el && el.type === 'checkbox' && el.checked && !el.disabled) {
            el.click();
            return true;
          }
          return false;
        }
        function setVal(el, rawVal, allowEnable = false) {
          if (!el) return false;
          if (el.readOnly) {
            if (allowEnable) el.readOnly = false;
            else return false;
          }
          if (el.disabled) {
            if (allowEnable) el.disabled = false;
            else return false;
          }
          const strVal = String(rawVal ?? '');
          el.value = strVal;
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new KeyboardEvent('keyup', { key: '0', code: 'Digit0', keyCode: 48, which: 48, bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          el.dispatchEvent(new Event('blur', { bubbles: true }));
          return true;
        }

        const qv = document.querySelector('#QuestionView');
        if (!qv) return 'no_qv';

        // [SQ 파트]
        if (cv === 'q1000') {
          clk(document.querySelector('#q1000_1, input[variable="q1000"][value="1"]'));
          return 'q1000: 1(조사원)';
        }
        if (cv === 'q1120') {
          clk(document.querySelector('#q1120_1_2')); // 2: 영업 중
          clk(document.querySelector('#q1120_2_2')); // 2: 이전하지 않음
          clk(document.querySelector(bizPlan.isBuildingManager ? '#q1120_3_1' : '#q1120_3_2'));
          const q4_1 = document.querySelector('#q1120_4_1');
          if (q4_1) clk(q4_1);
          return `q1120: 영업중/미이전/관리주체=${bizPlan.isBuildingManager ? 1 : 2}`;
        }
        if (cv === 'q1150' || text.includes('소비량 확인 가능 여부')) {
          const r1 = qv.querySelector('input[type="radio"][value^="1"], #q1150_1');
          clk(r1);
          return `${cv}: 소비량 확인 가능(1)`;
        }

        // 섹션 인트로 / 요약 화면 (입력 없음)
        if (/^i/.test(cv) || cv === 'q6055') {
          return `${cv}: info_screen`;
        }

        // 특이사항 메모 화면 (AM=q1530, BM=q2000, CM=q3070, DM=q4110, EM, FM)
        if (['q1530', 'q2000', 'q3070', 'q4110', 'q5110', 'q6070'].includes(cv)) {
          return `${cv}: memo_skip`;
        }

        // [A. 업체 일반사항]
        if (cv === 'q1240') {
          const hasBadNameChars = (val) => /[\u2E80-\u2EFF\u3131-\u318E\u31C0-\u31EF\u3200-\u32FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/.test(String(val || ''));
          const op1 = document.querySelector('#OpenList_q1240_op1_, input[variable="q1240_op1"]');
          const op2 = document.querySelector('#OpenList_q1240_op2_, input[variable="q1240_op2"]');
          if (op1 && (!op1.value.trim() || hasBadNameChars(op1.value))) {
            setVal(op1, cleanCompanyName, true);
          }
          if (op2 && (!op2.value.trim() || hasBadNameChars(op2.value))) {
            setVal(op2, cleanCeoName, true);
          }
          return `q1240: 사업체명/대표자명 확인 (${op1?.value} / ${op2?.value})`;
        }

        if (cv === 'q1300') {
          const op9 = document.querySelector('#q1300_op9');
          const op10 = document.querySelector('#q1300_op10');
          const roadTarget = (slotData.roadAddress || basicInfoState.roadAddress || '').trim();
          const jibunTarget = (slotData.jibunAddress || basicInfoState.jibunAddress || '').trim();
          const detailTarget = (slotData.detailAddress || basicInfoState.detailAddress || '1층').trim();

          if ((!op9 || !op9.value.trim()) && document.formAPIDiv && typeof window.searchDivButton === 'function') {
            const legacyIncheon = (s) => /^인천(?:광역시)?\s+(?:검단구|서해구)\s+/.test(s)
              ? s.replace(/^인천(광역시)?\s+(?:검단구|서해구)\s+/, '인천$1 서구 ')
              : '';
            const searchQueries = Array.from(new Set([
              roadTarget,
              jibunTarget,
              legacyIncheon(roadTarget),
              legacyIncheon(jibunTarget)
            ].filter(Boolean)));
            for (const q of searchQueries) {
              document.formAPIDiv.keyword.value = q;
              window.searchDivButton();
              let picked = false;
              for (let w = 0; w < 14; w++) {
                await new Promise(r => setTimeout(r, 250));
                const firstLink = document.querySelector('#listDiv a');
                if (firstLink) {
                  const href = firstLink.getAttribute('href') || '';
                  if (href.startsWith('javascript:')) {
                    eval(href.replace(/^javascript:/i, ''));
                  } else {
                    firstLink.click();
                  }
                  picked = true;
                  break;
                }
              }
              if (picked && document.querySelector('#q1300_op9')?.value) break;
            }
          }
          if (!document.querySelector('#q1300_op9')?.value && typeof window.openApiDivCallBack === 'function') {
            const fullRoad = roadTarget || jibunTarget;
            const fullJibun = jibunTarget || roadTarget;
            const isSeoul = slotData.sido === '서울' || /^서울/.test(fullRoad || fullJibun);
            const isIncheon = slotData.sido === '인천' || /^인천/.test(fullRoad || fullJibun);
            const emdMatch = `${fullJibun} ${fullRoad}`.match(/([가-힣0-9]+(?:읍|면|동|가))\b/);
            const fallbackEmd = emdMatch ? emdMatch[1] : (isSeoul ? '상계동' : (isIncheon ? '구월동' : '다산동'));
            window.openApiDivCallBack(
              fullRoad,
              fullRoad,
              detailTarget,
              '',
              fullJibun,
              isSeoul ? '01800' : (isIncheon ? '21556' : '12200'),
              isSeoul ? '1135010300' : (isIncheon ? '2820010100' : '4136010100'),
              '',
              '',
              '',
              isSeoul ? '서울특별시' : (isIncheon ? '인천광역시' : '경기도'),
              slotData.sigungu || (isSeoul ? '노원구' : (isIncheon ? '남동구' : '남양주시')),
              fallbackEmd
            );
          }
          if (op10 && !op10.value.trim()) {
            setVal(op10, detailTarget || '1층', true);
          }
          return `q1300: 주소 입력 (${document.querySelector('#q1300_op9')?.value || roadTarget} / ${op10?.value || detailTarget})`;
        }

        if (cv === 'q1390') {
          setVal(document.querySelector('#q1390_op1, input[variable="q1390_op1"]'), bizPlan.totalEmp);
          setVal(document.querySelector('#q1390_op2, input[variable="q1390_op2"]'), bizPlan.regularEmp);
          return `q1390: 총종사자=${bizPlan.totalEmp}, 상용=${bizPlan.regularEmp}`;
        }

        if (cv === 'q1400') {
          document.querySelectorAll('#QuestionView input[type="checkbox"]:checked').forEach(c => unclk(c));
          setVal(document.querySelector('#q1400_op2, input[variable="q1400_op2"]'), bizPlan.maleTotal);
          const op5 = document.querySelector('#q1400_op5, input[variable="q1400_op5"]');
          if (op5 && !op5.disabled && !op5.readOnly) {
            setVal(op5, bizPlan.maleRegular);
          }
          return `q1400: 남자 총=${bizPlan.maleTotal}, 상용남=${bizPlan.maleRegular}`;
        }

        if (cv === 'q1420') {
          setVal(document.querySelector('#OpenList_q1420_op1_, input[variable="q1420_op1"]'), bizPlan.workMonths);
          setVal(document.querySelector('#OpenList_q1420_op2_, input[variable="q1420_op2"]'), bizPlan.closedDays);
          clk(document.querySelector(`#q1420_1_${bizPlan.workDayCode}`));
          return `q1420: ${bizPlan.workMonths}개월, 휴무 ${bizPlan.closedDays}일, 요일=${bizPlan.workDayCode}`;
        }

        if (cv === 'q1425' || cv === 'q1430') {
          const wkdBoxes = Array.from(qv.querySelectorAll('input[variable="q1430_1"], input[variable="q1425_1"]'));
          const wkendBoxes = Array.from(qv.querySelectorAll('input[variable="q1430_2"], input[variable="q1425_2"]'));
          if (wkdBoxes.length > 0) {
            wkdBoxes.forEach(c => {
              const hr = parseInt(c.value, 10);
              if (hr === 24) return;
              if (hr >= bizPlan.weekdayStart && hr <= bizPlan.weekdayEnd) clk(c);
              else unclk(c);
            });
          }
          if (wkendBoxes.length > 0) {
            wkendBoxes.forEach(c => {
              const hr = parseInt(c.value, 10);
              if (hr === 24) return;
              if (hr >= bizPlan.weekendStart && hr <= bizPlan.weekendEnd) clk(c);
              else unclk(c);
            });
          }
          if (wkdBoxes.length === 0 && wkendBoxes.length === 0) {
            Array.from(qv.querySelectorAll('input[type="checkbox"]')).forEach(c => {
              const hr = parseInt(c.value, 10);
              if (hr === 24) return;
              if (hr >= bizPlan.weekdayStart && hr <= bizPlan.weekdayEnd) clk(c);
              else unclk(c);
            });
          }
          return `${cv}: 영업시간 체크 (${bizPlan.weekdayStart}~${bizPlan.weekdayEnd}시)`;
        }

        if (cv === 'q1510') {
          setVal(document.querySelector('#OpenList_q1510_op1_, input[variable="q1510_op1"]'), bizPlan.totalBuildings);
          setVal(document.querySelector('#OpenList_q1510_op2_, input[variable="q1510_op2"]'), bizPlan.fullUseBuildings);
          const pyeongEl = document.querySelector('#OpenList_q1510_2_op2_, input[variable="q1510_2_op2"]');
          if (pyeongEl && pyeongEl.value) setVal(pyeongEl, '');
          setVal(document.querySelector('#OpenList_q1510_2_op1_, input[variable="q1510_2_op1"]'), bizPlan.areaM2);
          return `q1510: 동수=${bizPlan.totalBuildings}/${bizPlan.fullUseBuildings}, 면적=${bizPlan.areaM2}㎡`;
        }

        if (cv === 'q1515') {
          const op9 = document.querySelector('#q1515_op9');
          const op10 = document.querySelector('#q1515_op10');
          const roadTarget = (slotData.roadAddress || basicInfoState.roadAddress || '').trim();
          const jibunTarget = (slotData.jibunAddress || basicInfoState.jibunAddress || '').trim();
          const uidStr = String(slotData.uid || '');
          const secondDetail = uidStr === '311110'
            ? '창학관 외 캠퍼스 내 32개동'
            : (uidStr === '311111'
              ? '살렘관 외 캠퍼스 내 34개동'
              : (uidStr === '311112'
                ? '학생누리관 외 캠퍼스 내 19개동'
                : '별관동 전체'));

          if ((!op9 || !op9.value.trim()) && document.formAPIDiv && typeof window.searchDivButton === 'function') {
            const searchQueries = [roadTarget, jibunTarget].filter(Boolean);
            for (const q of searchQueries) {
              document.formAPIDiv.keyword.value = q;
              window.searchDivButton();
              let picked = false;
              for (let w = 0; w < 14; w++) {
                await new Promise(r => setTimeout(r, 250));
                const firstLink = document.querySelector('#listDiv a');
                if (firstLink) {
                  const href = firstLink.getAttribute('href') || '';
                  if (href.startsWith('javascript:')) {
                    eval(href.replace(/^javascript:/i, ''));
                  } else {
                    firstLink.click();
                  }
                  picked = true;
                  break;
                }
              }
              if (picked && document.querySelector('#q1515_op9')?.value) break;
            }
          }
          setVal(op10, secondDetail, true);
          return `q1515: 추가 이용 건물 주소 입력 (${document.querySelector('#q1515_op9')?.value || roadTarget} / ${secondDetail})`;
        }

        if (cv === 'q1520') {
          const targetRadio = document.querySelector(`#q1520_${bizPlan.ksic2}, input[variable="q1520"][value="${bizPlan.ksic2}"]`)
            || document.querySelector('#q1520_71');
          clk(targetRadio);
          return `q1520: 표준산업분류 코드 ${bizPlan.ksic2}`;
        }

        // [B. 에너지 이용 설비 현황]
        if (cv === 'q1540') {
          clk(document.querySelector('#q1540_2')); // 2: 개별난방
          return 'q1540: 2(개별난방)';
        }
        if (cv === 'q1550') {
          Array.from(qv.querySelectorAll('input[type="checkbox"]')).forEach(c => {
            if (c.value === '1') clk(c);
            else unclk(c);
          });
          return 'q1550: 1(EHP 시스템 냉온풍기)';
        }
        if (cv.startsWith('q1560')) {
          Array.from(qv.querySelectorAll('input[type="checkbox"]')).forEach(c => {
            if (c.value === '31') clk(c);
            else unclk(c);
          });
          return `${cv}: 31(구입전기 일반)`;
        }
        if (cv === 'q1580') {
          setVal(document.querySelector('#OpenList_q1580_op1_, input[variable="q1580_op1"]'), bizPlan.heatingRatio);
          return `q1580: 난방면적비율 ${bizPlan.heatingRatio}%`;
        }

        if (cv === 'q1640') {
          clk(document.querySelector('#q1640_2')); // 2: 개별냉방
          return 'q1640: 2(개별냉방)';
        }
        if (cv === 'q1650') {
          Array.from(qv.querySelectorAll('input[type="checkbox"]')).forEach(c => {
            if (c.value === '1') clk(c);
            else unclk(c);
          });
          return 'q1650: 1(EHP 시스템 냉온풍기)';
        }
        if (cv.startsWith('q1660')) {
          Array.from(qv.querySelectorAll('input[type="checkbox"]')).forEach(c => {
            if (c.value === '31') clk(c);
            else unclk(c);
          });
          return `${cv}: 31(구입전기 일반)`;
        }
        if (cv === 'q1670' || cv === 'q1680') {
          setVal(qv.querySelector('input[type="text"], input[type="tel"]'), bizPlan.coolingRatio);
          return `${cv}: 냉방면적비율 ${bizPlan.coolingRatio}%`;
        }

        // B3 취사설비
        if (cv === 'q1700') {
          clk(document.querySelector(bizPlan.useCooking ? '#q1700_1' : '#q1700_2'));
          return `q1700: 취사=${bizPlan.useCooking ? '1(운영함)' : '2(운영안함)'}`;
        }
        if (cv === 'q1710') {
          clk(document.querySelector('#q1710_23')); // 23: 도시가스
          return 'q1710: 주취사연료 23(도시가스)';
        }
        if (cv === 'q1720') {
          setVal(document.querySelector('#OpenList_q1720_op1_, input[variable="q1720_op1"]'), bizPlan.cookingGasDevices);
          return `q1720: 도시가스 취사기기 ${bizPlan.cookingGasDevices}대`;
        }
        if (cv === 'q1730') {
          clk(document.querySelector('#q1730_2')); // 2: 보조 취사 연료 사용 안함
          return 'q1730: 보조취사연료 사용안함(2)';
        }

        // B4 조명설비
        if (cv === 'q1760') {
          const pyeongEl = document.querySelector('#OpenList_q1760_2_op2_');
          if (pyeongEl && pyeongEl.value) setVal(pyeongEl, '');
          setVal(document.querySelector('#OpenList_q1760_1_op1_'), bizPlan.repSpaceName);
          setVal(document.querySelector('#OpenList_q1760_2_op1_'), bizPlan.repSpaceAvgM2);
          setVal(document.querySelector('#OpenList_q1760_3_op1_'), bizPlan.repSpaceRatio);
          return `q1760: 대표공간=${bizPlan.repSpaceName}, ${bizPlan.repSpaceAvgM2}㎡, ${bizPlan.repSpaceRatio}%`;
        }
        if (cv === 'q1770') {
          setVal(document.querySelector('#OpenList_q1770_op1_'), bizPlan.ledCount);
          setVal(document.querySelector('#OpenList_q1770_op2_'), bizPlan.fluorescentCount || 0);
          setVal(document.querySelector('#OpenList_q1770_op3_'), bizPlan.halogenCount || 0);
          return `q1770: LED=${bizPlan.ledCount}개, 형광등=${bizPlan.fluorescentCount || 0}개, 할로겐=${bizPlan.halogenCount || 0}개`;
        }
        if (cv === 'q1780') {
          clk(document.querySelector('#q1780_2')); // 2: 스마트LED 보유 안함
          return 'q1780: 스마트LED 보유안함(2)';
        }

        // B5 서버실 / 외부 클라우드
        if (cv === 'q1790') {
          clk(document.querySelector('#q1790_2')); // 2: 사업장 내 없음
          return 'q1790: 서버실 없음(2)';
        }
        if (cv === 'q1860') {
          clk(document.querySelector('#q1860_2')); // 2: 외부 클라우드 이용 안함
          return 'q1860: 클라우드 이용안함(2)';
        }

        // B6 에너지다소비 기기
        if (cv === 'q1880') {
          const codeSet = new Set(bizPlan.b6Codes);
          Array.from(qv.querySelectorAll('input[type="checkbox"]')).forEach(c => {
            if (codeSet.has(String(c.value))) clk(c);
            else unclk(c);
          });
          return `q1880: 기기=[${bizPlan.b6Codes.join(',')}]`;
        }

        // [C. 연간 에너지소비량 — 차량용 제외]
        if (cv === 'q3010') {
          clk(document.querySelector('#q3010_1'));
          return 'q3010: 1(사업체 담당자)';
        }
        if (cv === 'q3020') {
          Array.from(qv.querySelectorAll('input[type="checkbox"]')).forEach(c => {
            if (String(c.value) === '99') clk(c);
            else unclk(c);
          });
          return 'q3020: 99(석유·가스류 이용하지 않음)';
        }

        // [D. 월별 에너지소비량]
        if (cv === 'q4010') {
          clk(document.querySelector('#q4010_1'));
          return 'q4010: 1(사업체 담당자)';
        }
        if (cv === 'q4020') {
          Array.from(qv.querySelectorAll('input[type="checkbox"]')).forEach(c => {
            const v = String(c.value);
            if (v === '1' || (v === '3' && bizPlan.useCityGas)) clk(c);
            else unclk(c);
          });
          return `q4020: 일반전기(1)${bizPlan.useCityGas ? '+도시가스(3)' : ''}`;
        }
        if (cv.startsWith('q4040')) {
          clk(document.querySelector(`#${cv}_1_1`)); // 1: 요금/관리비 고지서
          clk(document.querySelector(`#${cv}_2_1`)); // 1: 사업체 기준
          return `${cv}: 고지서(1)/사업체(1)`;
        }
        if (cv === 'q4060_r1') {
          clk(document.querySelector('#q4060_r1_1')); // 1: kWh
          return 'q4060_r1: 1(kWh)';
        }
        if (cv === 'q4060_r3') {
          clk(document.querySelector('#q4060_r3_3')); // 3: N㎥
          return 'q4060_r3: 3(N㎥)';
        }
        if (cv === 'q4070_r1') {
          bizPlan.monthlyElecKwh.forEach((val, idx) => {
            setVal(document.querySelector(`#OpenList_q4070_r1_op${idx + 1}_`), val);
          });
          return `q4070_r1: 월별 전기 입력 (연 ${bizPlan.monthlyElecKwh.reduce((a, b) => a + b, 0)} kWh)`;
        }
        if (cv === 'q4070_r3') {
          bizPlan.monthlyGasNm3.forEach((val, idx) => {
            setVal(document.querySelector(`#OpenList_q4070_r3_op${idx + 1}_`), val);
          });
          return `q4070_r3: 월별 도시가스 입력 (연 ${bizPlan.monthlyGasNm3.reduce((a, b) => a + b, 0)} N㎥)`;
        }
        if (cv === 'q4080_r1') {
          setVal(document.querySelector('#OpenList_q4080_r1_op1_'), bizPlan.elecHeatPct);
          setVal(document.querySelector('#OpenList_q4080_r1_op2_'), bizPlan.elecCoolPct);
          setVal(document.querySelector('#OpenList_q4080_r1_op3_'), '0');
          setVal(document.querySelector('#OpenList_q4080_r1_op5_'), bizPlan.elecPowerPct);
          setVal(document.querySelector('#OpenList_q4080_r1_op6_'), bizPlan.elecLightPct);
          setVal(document.querySelector('#OpenList_q4080_r1_op97_'), bizPlan.elecEtcLabel);
          setVal(document.querySelector('#OpenList_q4080_r1_op7_'), bizPlan.elecEtcPct);
          return `q4080_r1: 전기 비중 100% (${bizPlan.elecHeatPct}/${bizPlan.elecCoolPct}/0/${bizPlan.elecPowerPct}/${bizPlan.elecLightPct}/${bizPlan.elecEtcPct})`;
        }
        if (cv === 'q4080_r3') {
          setVal(document.querySelector('#OpenList_q4080_r3_op1_'), '0');
          setVal(document.querySelector('#OpenList_q4080_r3_op2_'), '0');
          setVal(document.querySelector('#OpenList_q4080_r3_op3_'), '100');
          setVal(document.querySelector('#OpenList_q4080_r3_op4_'), '0');
          setVal(document.querySelector('#OpenList_q4080_r3_op7_'), '0');
          return 'q4080_r3: 도시가스 취사 100%';
        }

        // [F. 자가발전 및 열생산 설비]
        if (cv === 'q6010') {
          clk(document.querySelector(bizPlan.isBuildingManager ? '#q6010_1' : '#q6010_3'));
          return `q6010: ${bizPlan.isBuildingManager ? '1(사업체 담당자)' : '3(건물 설비 담당자)'}`;
        }
        if (cv === 'q6020') {
          Array.from(qv.querySelectorAll('input[type="checkbox"]')).forEach(c => {
            if (String(c.value) === '99') clk(c);
            else unclk(c);
          });
          return 'q6020: 99(자가발전 이용 없음)';
        }
        if (cv === 'q6060') {
          for (let row = 1; row <= 7; row++) {
            const boxes = Array.from(qv.querySelectorAll(`input[variable="q6060_${row}"], input[Variable="q6060_${row}"]`));
            boxes.forEach(c => {
              if (String(c.value) === '5') clk(c);
              else unclk(c);
            });
          }
          Array.from(qv.querySelectorAll('input[variable="q6060_8"], input[Variable="q6060_8"]')).forEach(c => unclk(c));
          return 'q6060: 신재생 설비 설치계획 없음(5)';
        }

        // [G. 응답자 일반사항]
        if (cv === 'q90000') {
          setVal(document.querySelector('#OpenList_q90000_op1_, input[variable="q90000_op1"]'), '1');
          return 'q90000: 응답자 1명';
        }
        if (cv.startsWith('q90010') || cv.startsWith('q90015')) {
          Array.from(qv.querySelectorAll('input[type="checkbox"]:not(:disabled)')).forEach(c => clk(c));
          return `${cv}: 작성부문 전체 체크`;
        }
        if (cv.startsWith('q90020_r')) {
          const deptEl = document.querySelector(`#OpenList_${cv}_op2_, input[variable="${cv}_op2"]`);
          const nameEl = document.querySelector(`#OpenList_${cv}_op3_, input[variable="${cv}_op3"]`);
          const tel1El = document.querySelector(`#${cv}_op4, input[variable="${cv}_op4"]`);
          const tel2El = document.querySelector(`#${cv}_op5, input[variable="${cv}_op5"]`);
          const tel3El = document.querySelector(`#${cv}_op6, input[variable="${cv}_op6"]`);
          const emailLocalEl = document.querySelector(`#${cv}_op7, input[variable="${cv}_op7"]`);
          const emailDomEl = document.querySelector(`#${cv}_op8, input[variable="${cv}_op8"]`);
          const emailSelEl = document.querySelector(`#${cv}_op9, select[variable="${cv}_op9"]`);

          setVal(deptEl, bizPlan.departmentName, true);
          setVal(nameEl, basicInfoState.contactName, true);
          setVal(tel1El, basicInfoState.tel1, true);
          setVal(tel2El, basicInfoState.tel2, true);
          setVal(tel3El, basicInfoState.tel3, true);

          if (!emailLocalEl?.value?.trim() || emailLocalEl.value.trim() === '9999999') {
            setVal(emailLocalEl, bizPlan.emailLocal, true);
            if (emailSelEl) {
              emailSelEl.value = '4'; // naver.com
              if (typeof window.domaincheck === 'function') window.domaincheck();
              emailSelEl.dispatchEvent(new Event('change', { bubbles: true }));
            }
            setVal(emailDomEl, 'naver.com', true);
          }
          return `${cv}: 부서=${bizPlan.departmentName}, 성명=${basicInfoState.contactName}, 연락처=${basicInfoState.tel1}-${basicInfoState.tel2}-${basicInfoState.tel3}`;
        }

        // 안전 폴백
        const radios = Array.from(qv.querySelectorAll('input[type="radio"]:not(:disabled)'));
        if (radios.length > 0) {
          const groups = Array.from(new Set(radios.map(r => r.name)));
          groups.forEach(g => {
            const gr = radios.filter(r => r.name === g);
            if (!gr.some(r => r.checked)) {
              clk(gr.find(r => String(r.value).startsWith('2')) || gr[0]);
            }
          });
          return `${cv}: fallback_radio`;
        }

        return `${cv}: unhandled`;
      }, {
        cv: step.cv,
        text: step.text,
        slotData,
        basicInfoState,
        bizPlan,
        cleanCompanyName,
        cleanCeoName
      });

      stepTrace.push({
        stepNo: stepIdx + 1,
        cv: step.cv,
        pct: step.pct,
        action: actionDesc
      });

      // 문항 난이도 가중 · 랜덤 분산 페이싱 적용
      const stepDelayMs = pacer.computeStepDelayMs({ cv: step.cv, pctStr: step.pct });
      if (stepDelayMs > 0) {
        await page.waitForTimeout(stepDelayMs);
      }

      if (safetyGuard && step.cv.startsWith('q90020_r')) {
        if (reportDir) {
          const fileName = `step_BIZ_GUARD_${uid}_${Date.now()}.png`;
          await page.screenshot({ path: path.join(reportDir, fileName), fullPage: true }).catch(err => logger.warn(`[Screenshot 경고] ${err.message}`));
          capturedSteps.push({
            step: step.cv,
            stepIndex: capturedSteps.length + 1,
            title: '94% 제출 직전 안전 대기 (G 응답자 일반사항)',
            file: fileName,
            url: `/reports/${path.basename(path.dirname(reportDir))}/${path.basename(reportDir)}/${fileName}`
          });
        }
        const elapsedSummary = pacer.getElapsedSummary();
        logger.info(`[HRC 사업체 러너] UID=${uid} 안전가드(${step.pct} ${step.cv}) 도달 — 제출 전 안전 대기 [소요시간: ${elapsedSummary.elapsedLabel}]`);
        return {
          success: true,
          status: 'stopped_at_review',
          stoppedAtPct: step.pct || '94%',
          uid,
          rpsUrl,
          basicInfoState,
          stepTrace,
          capturedSteps,
          elapsedSec: elapsedSummary.elapsedSec,
          elapsedLabel: elapsedSummary.elapsedLabel,
          targetDurationSec: elapsedSummary.targetDurationSec
        };
      }

      const prevCv = step.cv;
      await page.evaluate(() => window.GoNext(false, false));
      await page.waitForTimeout(300);
      const nextReady = await waitForRpsReady(page);
      if (!nextReady) {
        logger.warn(`[HRC 사업체 러너] UID=${uid} 문항 ${prevCv} 서버 응답 지연 지속 ➔ 중복 GoNext 차단 및 현재 세션 재동기화`);
        await page.goto(rpsUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
        await waitForRpsReady(page);
        continue;
      }

      let after = await extractRpsStep(page);
      if (after.alertMsg) {
        logger.info(`[HRC 사업체 러너] UID=${uid} 문항 ${prevCv} 확인 알림 승인: ${after.alertMsg}`);
        await page.evaluate(() => window.GoNext(false, true));
        await page.waitForTimeout(300);
        const alertReady = await waitForRpsReady(page);
        if (!alertReady) {
          await page.goto(rpsUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
          await waitForRpsReady(page);
          continue;
        }
        after = await extractRpsStep(page);
      }

      if (after.err) {
        await page.evaluate(() => {
          const btn = document.querySelector('#MessageNo, .notipop button');
          if (btn) btn.click();
          const errEl = document.querySelector('#ErrorMessage');
          if (errEl) errEl.value = '';
          window.isRun = false;
        }).catch(err => logger.warn(`[HRC 사업체 오류팝업 정리 경고] ${err.message}`));

        if (after.err.includes('인터넷 연결 오류')) {
          logger.warn(`[HRC 사업체 러너] UID=${uid} 문항 ${after.cv} 통신 지연 재시도...`);
          await page.waitForTimeout(800);
          continue;
        }
        if (after.cv === 'q1400' && after.err.includes('전체 합계 인원보다 남자') && q1390RecoveryCount < 2) {
          q1390RecoveryCount++;
          logger.warn(`[HRC 사업체 러너] UID=${uid} q1400 인원 교차오류 감지 ➔ q1390 복귀 후 총 종사자 수 재저장(${q1390RecoveryCount}/2)`);
          const fixUrl = new URL(rpsUrl);
          fixUrl.searchParams.set('qnum', 'q1390');
          await page.goto(fixUrl.toString(), { waitUntil: 'domcontentloaded', timeout: 25000 });
          await waitForRpsReady(page);
          continue;
        }
        throw new Error(`[UID ${uid}] 문항 ${after.cv} 검증 오류: ${after.err.replace(/<[^>]+>/g, ' ').trim()}`);
      }
    }

    throw new Error(`[UID ${uid}] 최대 단계 수(120단계)를 초과하여 중단되었습니다.`);
  } finally {
    if (browser) {
      await browser.close().catch(e => logger.warn(`[Browser close 경고] ${e.message}`));
    }
  }
}
