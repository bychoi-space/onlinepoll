/**
 * [2026년 제2차 성인디지털문해능력 예비조사 (SNUM=6699)]
 * Playwright Headless 설문 자동화 실행 엔진 + g-smartdata 가구원 포털 실시간 동기화 모듈
 * - 포털: https://g-smartdata.co.kr/Custom/6699/household/admin.html (계정 0201 작전1동 / 0501 구월1동)
 * - 본설문: seolmoon.com (GetData v2, SNUM=6699)
 * - 특징: 연령대별 오답률(B1~B35) + 실습과제(B36~B40 APP_SCENARIO 만점/부분/스킵) + C/DQ 정합성
 * - 기본 안전 원칙: QQ (ZOOM 인지면접 의향, COMPLETE 직전) 화면에서 99% 안전 대기 (대전제 10번 준수)
 */
import fs from 'fs';
import path from 'path';
import { launchChromium } from '../utils/chromium-launcher.js';
import { logger } from '../utils/logger.js';

export const DIGITAL_LITERACY_6699_PORTAL_BASE = 'https://g-smartdata.co.kr/Custom/6699/household/';
export const DIGITAL_LITERACY_6699_ADMIN_URL = `${DIGITAL_LITERACY_6699_PORTAL_BASE}admin.html`;
export const DIGITAL_LITERACY_6699_GOOGLE_SHEET_URL =
  'https://docs.google.com/spreadsheets/d/1ksmxxuIlNGmBh90i5_agX5N1xOWOzFR40dEidWiuthM/edit';

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

async function sleepWithAbort(ms, abortSignal = null) {
  const total = Math.max(0, Math.round(Number(ms) || 0));
  if (total === 0) return;
  if (!abortSignal) {
    await sleep(total);
    return;
  }
  const chunk = 250;
  let elapsed = 0;
  while (elapsed < total) {
    if (abortSignal.aborted) {
      throw new Error('사용자에 의해 작업이 중단되었습니다.');
    }
    const wait = Math.min(chunk, total - elapsed);
    await sleep(wait);
    elapsed += wait;
  }
}

/**
 * 1명당 인간형 목표 소요시간(초) 산출 (기본 420~600초 = 7~10분)
 * - 연령대(고령일수록 약간 여유)와 실습 수행 개수에 따라 구간 내 자연 분산
 */
export function computeTargetDurationSec(slotData = {}, policy = {}) {
  const minSec = Math.max(60, Number(policy.targetDurationMinSec ?? 420));
  const maxSec = Math.max(minSec, Number(policy.targetDurationMaxSec ?? 600));
  if (maxSec <= minSec) return minSec;

  const span = maxSec - minSec;
  const age = Number(slotData.age || 45);
  const scnRunCnt = Number(
    slotData.scenarioRunCount ??
    Object.values(slotData.scenarios || {}).filter(v => v === '만점' || v === '부분').length
  );

  // 연령·실습량 기반 소폭 가중(0.0 ~ 0.35) + 균등 랜덤(0.0 ~ 0.65)
  const ageBias = Math.min(1, Math.max(0, (age - 25) / 55));
  const scnBias = Math.min(1, Math.max(0, scnRunCnt / 5));
  const profileBias = (ageBias * 0.5 + scnBias * 0.5) * 0.35;
  const ratio = Math.min(1, Math.max(0, profileBias + Math.random() * 0.65));
  return Math.round(minSec + span * ratio);
}

/**
 * 문항 유형별 읽기·생각 시간 가중치
 */
function getQuestionPacingWeight(sig = '') {
  const s = String(sig || '');
  if (/^C(1|2|3_\d+|4)\b/.test(s)) return 1.55; // 다행 리커트 매트릭스
  if (/^B([1-9]|[12]\d|3[0-5])(?:_(?:ANDROID|IOS))?\b/.test(s)) return 1.20; // 객관식 35문항(지문·이미지 읽기)
  if (/^(A3|C5|C7_2|C7_3|C8_2)\b/.test(s)) return 1.15; // 복수선택
  if (/^(DQ|SQ1|SQ3|A1|A2|C6|C7|C7_1|C8_1)\b/.test(s)) return 0.75; // 단문/배경문항
  return 1.0;
}

/**
 * 현재 문항 기준 QQ 도달까지 남은 예상 단계 수
 */
function estimateRemainingSteps(sig = '', currentStep = 1) {
  const s = String(sig || '');
  if (/^INTRO|^SQ|^A[1-3]/.test(s)) return Math.max(58, 72 - currentStep);
  const bMatch = s.match(/^B(\d+)/);
  if (bMatch) {
    const bNum = Number(bMatch[1]);
    if (bNum <= 35) return Math.max(20, (35 - bNum) + 23); // 남은 B문항 + 실습5 + C/DQ ~18
    if (bNum <= 40) return Math.max(15, (40 - bNum) + 17);
  }
  if (/^C1/.test(s)) return 16;
  if (/^C2/.test(s)) return 15;
  if (/^C3/.test(s)) return 13;
  if (/^C4/.test(s)) return 11;
  if (/^C5/.test(s)) return 10;
  if (/^C6/.test(s)) return 9;
  if (/^C7/.test(s)) return 8;
  if (/^C8/.test(s)) return 7;
  const dqMatch = s.match(/^DQ(\d+)/);
  if (dqMatch) {
    const dqNum = Number(dqMatch[1]);
    return Math.max(1, 7 - dqNum);
  }
  if (/^QQ/.test(s)) return 1;
  return Math.max(3, 72 - currentStep);
}

function deterministicHash(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h);
}

/**
 * g-smartdata.co.kr/Custom/6699/household/Admin 로그인 세션 생성
 */
async function createPortalSession(password) {
  const loginRes = await fetch(`${DIGITAL_LITERACY_6699_PORTAL_BASE}Admin`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ACTION: 'login', password: String(password) })
  });
  const cookies = typeof loginRes.headers.getSetCookie === 'function'
    ? loginRes.headers.getSetCookie()
    : [loginRes.headers.get('set-cookie')].filter(Boolean);
  const cookieHeader = cookies.map(c => c.split(';')[0]).join('; ');
  const loginJson = await loginRes.json().catch(() => ({}));
  if (!loginRes.ok || loginJson.RESULT !== 'OK') {
    throw new Error(`포털(${password}) 로그인 실패: ${loginJson.ERR || loginRes.status}`);
  }

  return {
    post: async (action, data = {}) => {
      const res = await fetch(`${DIGITAL_LITERACY_6699_PORTAL_BASE}Admin`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
        body: JSON.stringify({ ACTION: action, ...data })
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || json.RESULT !== 'OK') {
        throw new Error(`포털(${password}) ACTION=${action} 실패: ${json.ERR || res.status}`);
      }
      return json;
    },
    logout: async () => {
      try {
        await fetch(`${DIGITAL_LITERACY_6699_PORTAL_BASE}Admin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
          body: JSON.stringify({ ACTION: 'logout' })
        });
      } catch (err) {
        logger.warn(`[디지털문해6699 포털 로그아웃 경고] ${err.message}`);
      }
    }
  };
}

/**
 * 포털에서 개별 가구원의 본설문 진입 URL 발급
 */
export async function issueDigitalLiteracy6699JoinUrl({ loginCode, ref, hhid, memberNo }) {
  const pw = String(loginCode || (String(hhid || '').startsWith('05-01') ? '0501' : '0201'));
  const targetRef = ref || `field:${hhid}`;
  const session = await createPortalSession(pw);
  try {
    const res = await session.post('join', { ref: targetRef, number: Number(memberNo) });
    if (!res.url) throw new Error(`진입 URL이 응답에 없습니다 (${targetRef} #${memberNo})`);
    return res.url;
  } finally {
    await session.logout();
  }
}

/**
 * 작전1동(0201) + 구월1동(0501) 포털 실시간 현황 동기화
 */
export async function syncDigitalLiteracy6699Portal(loginCodes = ['0201', '0501']) {
  const byKey = new Map();
  const summaries = [];

  for (const code of loginCodes) {
    const session = await createPortalSession(code);
    try {
      const data = await session.post('list');
      const households = Array.isArray(data.households) ? data.households : [];
      let total = 0;
      let complete = 0;
      let inProgress = 0;
      let notStarted = 0;

      for (const hh of households) {
        for (const m of (hh.members || [])) {
          total++;
          const st = String(m.state || 'NOT_STARTED');
          if (st === 'COMPLETE') complete++;
          else if (st === 'IN_PROGRESS') inProgress++;
          else notStarted++;
          const key = `${hh.hhid}_${m.number}`;
          byKey.set(key, {
            loginCode: code,
            hhid: hh.hhid,
            ref: hh.ref,
            area: hh.area,
            address: hh.address,
            finalized: Boolean(hh.finalized),
            localComplete: Boolean(hh.localComplete),
            memberNo: Number(m.number),
            name: m.name,
            state: st,
            contact: m.contact || ''
          });
        }
      }
      summaries.push({ loginCode: code, households: households.length, total, complete, inProgress, notStarted });
    } finally {
      await session.logout();
    }
  }

  return {
    syncedAt: new Date().toISOString(),
    byKey,
    summaries
  };
}

/**
 * 현재 화면에 렌더링된 GetData 문항 목록 및 종료/경고 상태 추출
 */
async function extractPageState(page) {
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
    const progressText = (document.querySelector('.progress-percent, .progress-bar, #progress')?.innerText || '').trim();
    const bodyText = (document.body?.innerText || '').trim();
    const hasNext = Boolean(document.querySelector('#next:not([disabled])'));

    return {
      cannotText,
      questions,
      qNames: questions.map(q => q.name),
      warnText,
      toastText,
      progressText,
      hasNext,
      isLoading: bodyText === 'Loading..' || bodyText.includes('Loading..'),
      isCompletedText:
        bodyText.includes('설문이 완료되었습니다') ||
        bodyText.includes('조사에 참여해 주셔서 감사합니다') ||
        bodyText.includes('응답이 완료되었습니다')
    };
  });
}

async function waitForQuestionReady(page, timeoutMs = 60000) {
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
  await page.waitForTimeout(180);
  return ok;
}

async function selectQuestionCheckboxes(page, qName, values) {
  const wantedList = (Array.isArray(values) ? values : String(values || '').split(','))
    .map(v => String(v).trim())
    .filter(Boolean);
  const count = await page.evaluate(({ questionName, wanted }) => {
    const qDiv = document.querySelector(`[question-name="${questionName}"]`);
    if (!qDiv) return 0;
    const chks = Array.from(qDiv.querySelectorAll('input[type="checkbox"]')).filter(c => !c.disabled);
    // 먼저 기존 체크 해제 (원하지 않는 항목)
    for (const c of chks) {
      const k = String(c.value || c.getAttribute('akey') || '');
      if (c.checked && !wanted.includes(k)) {
        c.click();
        if (c.checked) {
          c.checked = false;
          if (typeof window.$ !== 'undefined') window.$(c).prop('checked', false).trigger('change');
        }
      }
    }
    let checkedCnt = 0;
    for (const w of wanted) {
      const target = chks.find(c => String(c.value) === w || String(c.getAttribute('akey') || '') === w);
      if (target) {
        if (!target.checked) {
          target.click();
          if (!target.checked) {
            target.checked = true;
            if (typeof window.$ !== 'undefined') window.$(target).prop('checked', true).trigger('change');
          }
        }
        checkedCnt++;
      }
    }
    return checkedCnt;
  }, { questionName: qName, wanted: wantedList });
  await page.waitForTimeout(180);
  return count;
}

async function fillQuestionTexts(page, qName, values) {
  const filled = await page.evaluate(({ questionName, vals }) => {
    const qDiv = document.querySelector(`[question-name="${questionName}"]`);
    if (!qDiv) return 0;
    const inputs = Array.from(qDiv.querySelectorAll('input[type="text"], input[type="tel"], input[type="number"], textarea'))
      .filter(el => !el.disabled && !el.readOnly && window.getComputedStyle(el).display !== 'none');
    let cnt = 0;
    inputs.forEach((inp, idx) => {
      if (idx >= vals.length) return;
      const val = String(vals[idx] ?? '');
      inp.focus();
      inp.value = val;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      if (typeof window.$ !== 'undefined') {
        window.$(inp).val(val).trigger('keyup').trigger('change').trigger('blur');
      } else {
        inp.dispatchEvent(new Event('change', { bubbles: true }));
      }
      cnt++;
    });
    return cnt;
  }, { questionName: qName, vals: values });
  await page.waitForTimeout(160);
  return filled;
}

/**
 * RADIOSETS (C1, C2, C3_1~C3_7, C4) 연령대별 자연스러운 척도 응답 (직선 응답 방지)
 */
async function fillRadiosetsByAge(page, qName, slotData) {
  const age = Number(slotData.age || 45);
  const seed = deterministicHash(`${slotData.hhid}_${slotData.memberNo}_${qName}`);
  const filled = await page.evaluate(({ questionName, userAge, baseSeed }) => {
    const qDiv = document.querySelector(`[question-name="${questionName}"]`);
    if (!qDiv) return 0;
    const allRadios = Array.from(qDiv.querySelectorAll('input[type="radio"]')).filter(r => !r.disabled);
    const groups = new Map();
    for (const r of allRadios) {
      const grp = r.name || r.getAttribute('vkey') || 'default';
      if (!groups.has(grp)) groups.set(grp, []);
      groups.get(grp).push(r);
    }

    let rowIdx = 0;
    let filledRows = 0;
    for (const [, radios] of groups.entries()) {
      const maxOpt = radios.length;
      if (!maxOpt) continue;
      const h = Math.abs(baseSeed + rowIdx * 2654435761) % 100;

      // 연령대별 자연스러운 응답 분포 (직선응답 회피)
      let targetIdx;
      if (maxOpt === 4) {
        // C2 (1: 전혀 할 수 없다 ~ 4: 혼자서 충분히 할 수 있다)
        if (userAge < 40) targetIdx = h < 75 ? 3 : 2;
        else if (userAge < 55) targetIdx = h < 55 ? 3 : (h < 90 ? 2 : 1);
        else if (userAge < 68) targetIdx = h < 20 ? 3 : (h < 70 ? 2 : 1);
        else if (userAge < 78) targetIdx = h < 45 ? 1 : (h < 80 ? 2 : 0);
        else targetIdx = h < 55 ? 0 : 1;
      } else if (maxOpt === 5) {
        if (userAge < 40) targetIdx = h < 45 ? 4 : (h < 85 ? 3 : 2);
        else if (userAge < 55) targetIdx = h < 25 ? 4 : (h < 75 ? 3 : 2);
        else if (userAge < 68) targetIdx = h < 45 ? 2 : (h < 80 ? 3 : 1);
        else if (userAge < 78) targetIdx = h < 45 ? 1 : (h < 85 ? 2 : 0);
        else targetIdx = h < 50 ? 1 : (h < 80 ? 0 : 2);
      } else {
        targetIdx = h % maxOpt;
      }

      const safeIdx = Math.max(0, Math.min(maxOpt - 1, targetIdx));
      const target = radios[safeIdx];
      if (target) {
        if (!target.checked) {
          target.click();
          if (!target.checked) {
            target.checked = true;
            if (typeof window.$ !== 'undefined') {
              window.$(target).prop('checked', true).trigger('change');
            } else {
              target.dispatchEvent(new Event('change', { bubbles: true }));
            }
          }
        }
        filledRows++;
      }
      rowIdx++;
    }
    return filledRows;
  }, { questionName: qName, userAge: age, baseSeed: seed });

  await page.waitForTimeout(220);
  return filled;
}

/**
 * APP_SCENARIO (B36~B40) 화면 실습 자동 수행기
 * - mode === '스킵': 하단 .scn-skip -> .scn-dlg .scn-y 클릭으로 건너뛰기
 * - mode === '만점' | '부분': 화면별 data-screen-id를 추적하며 핫스팟 클릭 / 입력 / 선택 수행
 */
const SCENARIO_SCRIPTS = {
  B36: {
    만점: {
      s1: { click: 'start' },
      s2: { click: 'map' },
      s3: { click: 'dir' },
      s4: { click: 'field' },
      s4i: { input: '대전역' },
      s4b: { click: 'res' },
      s5: { click: 'r1' }
    },
    부분: {
      s1: { click: 'start' },
      s2: { click: 'map' },
      s3: { click: 'dir' },
      s4: { click: 'field' },
      s4i: { input: '대전역' },
      s4b: { click: 'res' },
      s5: { click: 'r2' }
    }
  },
  B37: {
    만점: {
      s1: { click: 'start' },
      s2: { click: 'korail' },
      h0: { click: 'dep' },
      dI: { input: '대전' },
      dL: { click: 'st3' },
      h1: { click: 'arr' },
      aI_p: { input: '서울' },
      aL_p: { click: 'ar4' },
      h3: { click: 'date' },
      c1: { click: 'd9' },
      c2: { click: 'h4' },
      l1: { click: 't744' },
      l2: { click: 'seatsel' },
      st: { click: 'seat6D' },
      bk: { click: 'book' },
      pay: { click: 'easy' },
      pay2: { click: 'go' },
      pw: { input: '36258984' },
      dn: { click: 'ticket' }
    },
    부분: {
      s1: { click: 'start' },
      s2: { click: 'korail' },
      h0: { click: 'dep' },
      dI: { input: '대전' },
      dL: { click: 'st3' },
      h1: { click: 'arr' },
      aI_p: { input: '서울' },
      aL_p: { click: 'ar4' },
      h3: { click: 'date' },
      c1: { click: 'd9' },
      c2: { click: 'h4' },
      l1: { click: 't744' },
      l2: { click: 'buy' },
      pay_p: { click: 'easy' },
      pay2_p: { click: 'go' },
      pw_p: { input: '36258984' },
      dn_p: { click: 'ticket' }
    }
  },
  B38: {
    만점: {
      s1: { click: 'start' },
      s2: { click: 'begin' },
      s3: { click: 'reserved' },
      s4: { input: '김나라' },
      s5: { input: '600315', extraInputs: { '휴대폰 번호': '010-1234-5678' } },
      s6: { click: 'card' },
      s6b: { click: 'go' },
      s7: { click: 'print' },
      s8: { click: 'num' },
      s9: { input: '17' }
    },
    부분: {
      s1: { click: 'start' },
      s2: { click: 'begin' },
      s3: { click: 'reserved' },
      s4: { input: '김나라' },
      s5: { input: '600315', extraInputs: { '휴대폰 번호': '010-1234-5678' } },
      s6: { click: 'card' },
      s6b: { click: 'go' },
      s7: { click: 'ok' }
    }
  },
  B39: {
    만점: {
      s1: { click: 'start' },
      s2: { click: 'shop' },
      s3: { click: 'helper' },
      s4: { click: 'sports' },
      s5: { click: 'dumbbell' },
      s6: { choiceLabels: ['무게', '금액', '배송일자', '수량'] },
      s7: { click: 'p2' },
      s8: { input: '27900', extraInputs: { '도착 예정일 월': '12', '도착 예정일 일': '11' } }
    },
    부분: {
      s1: { click: 'start' },
      s2: { click: 'shop' },
      s3: { click: 'helper' },
      s4: { click: 'sports' },
      s5: { click: 'dumbbell' },
      s6: { choiceLabels: ['무게', '금액', '배송일자', '수량'] },
      s7: { click: 'p1' },
      s8_x: { input: '27900', extraInputs: { '도착 예정일 월': '12', '도착 예정일 일': '11' } }
    }
  },
  B40: {
    만점: {
      s1: { click: 'start' },
      s2: { click: 'bank' },
      s3: { click: 'transfer' },
      s4: { input: '877-1234-1846' },
      s5: { input: '27900' },
      s6: { click: 'doit' },
      s7: { input: '607616' },
      s8: { click: 'ok' }
    },
    부분: {
      s1: { click: 'start' },
      s2: { click: 'bank' },
      s3: { click: 'transfer' },
      s4: { input: '877-1234-1840' },
      s5_p: { input: '27900' },
      s6_p: { click: 'doit' },
      s7_p: { input: '607616' },
      s8_p: { click: 'ok' }
    }
  }
};

async function skipScenarioQuestion(page, qName, emitLog, runtimeOpts = {}) {
  const { pacingMode = 'human', abortSignal = null } = runtimeOpts;
  // 인간형 모드: 실습 과제를 잠깐 읽어보고 '어렵다/넘어가기' 판단하는 자연스러운 대기(2.4~4.8초)
  const preWaitMs = pacingMode === 'fast' ? 450 : 2400 + Math.floor(Math.random() * 2400);
  await sleepWithAbort(preWaitMs, abortSignal);
  const clickedSkip = await page.evaluate(({ questionName }) => {
    const qDiv = document.querySelector(`[question-name="${questionName}"]`);
    if (!qDiv) return false;
    const skipBtn = qDiv.querySelector('.scn-skip');
    if (skipBtn) {
      skipBtn.click();
      return true;
    }
    return false;
  }, { questionName: qName });

  if (clickedSkip) {
    await sleepWithAbort(pacingMode === 'fast' ? 250 : 650 + Math.floor(Math.random() * 550), abortSignal);
    const confirmed = await page.evaluate(() => {
      const yesBtn = document.querySelector('.scn-dlg .scn-y');
      if (yesBtn) {
        yesBtn.click();
        return true;
      }
      return false;
    });
    if (confirmed) {
      emitLog?.(`[${qName}] 실습과제 스킵(.scn-skip → 예) 완료`, 'info');
      await sleepWithAbort(500, abortSignal);
      return true;
    }
  }

  // 폴백: ANSWER_CHECK=false 이므로 #next 클릭으로 이동
  await page.evaluate(() => {
    const nextBtn = document.querySelector('#next');
    if (nextBtn) nextBtn.click();
  });
  emitLog?.(`[${qName}] 실습과제 스킵(#next 폴백) 완료`, 'info');
  await sleepWithAbort(500, abortSignal);
  return true;
}

async function runAppScenarioQuestion(page, qName, mode, emitLog, runtimeOpts = {}) {
  const { pacingMode = 'human', abortSignal = null } = runtimeOpts;
  const normalizedMode = mode === '만점' || mode === '부분' ? mode : '스킵';
  if (normalizedMode === '스킵') {
    return skipScenarioQuestion(page, qName, emitLog, runtimeOpts);
  }

  const stepsMap = SCENARIO_SCRIPTS[qName]?.[normalizedMode];
  if (!stepsMap) {
    emitLog?.(`[${qName}] 알 수 없는 시나리오 모드(${mode}) → 스킵 처리`, 'warn');
    return skipScenarioQuestion(page, qName, emitLog, runtimeOpts);
  }

  emitLog?.(`[${qName}] 화면 실습(${normalizedMode}) 시작`, 'info');
  const maxTurns = 30;
  let lastScreenId = '';
  let sameScreenRepeats = 0;

  for (let turn = 0; turn < maxTurns; turn++) {
    if (abortSignal?.aborted) {
      throw new Error('사용자에 의해 작업이 중단되었습니다.');
    }
    const turnDelayMs = pacingMode === 'fast' ? 350 : 1100 + Math.floor(Math.random() * 1100);
    await sleepWithAbort(turnDelayMs, abortSignal);

    // 이미 다음 문항으로 넘어갔는지 확인
    const stillHere = await page.evaluate(({ questionName }) => {
      const el = document.querySelector(`[question-name="${questionName}"]`);
      if (!el) return false;
      const st = window.getComputedStyle(el);
      return st.display !== 'none' && st.visibility !== 'hidden';
    }, { questionName: qName });
    if (!stillHere) {
      emitLog?.(`[${qName}] 화면 실습(${normalizedMode}) 완료 및 자동 이동 확인`, 'info');
      return true;
    }

    const screenId = await page.evaluate(({ questionName }) => {
      const qDiv = document.querySelector(`[question-name="${questionName}"]`);
      if (!qDiv) return '';
      const screens = Array.from(qDiv.querySelectorAll('.app-scn-screen')).filter(el => {
        const st = window.getComputedStyle(el);
        return st.display !== 'none' && st.visibility !== 'hidden';
      });
      const active = screens[screens.length - 1];
      return active ? (active.getAttribute('data-screen-id') || '') : '';
    }, { questionName: qName });

    if (!screenId) {
      await sleepWithAbort(300, abortSignal);
      continue;
    }

    if (screenId === lastScreenId) {
      sameScreenRepeats++;
      if (sameScreenRepeats >= 4) {
        emitLog?.(`[${qName}] 화면(${screenId}) 4회 정체 → 안전 스킵 폴백`, 'warn');
        return skipScenarioQuestion(page, qName, emitLog, runtimeOpts);
      }
    } else {
      lastScreenId = screenId;
      sameScreenRepeats = 0;
    }

    // END 화면 도달 확인
    if (['e', 'fin', 'fin_p', 'fin_x', 'done', 'done_x', 'noprint', 'nonum', 'fail'].includes(screenId)) {
      await sleepWithAbort(pacingMode === 'fast' ? 600 : 1200 + Math.floor(Math.random() * 700), abortSignal);
      const stillOnEnd = await page.evaluate(({ questionName }) => {
        const el = document.querySelector(`[question-name="${questionName}"]`);
        return Boolean(el && window.getComputedStyle(el).display !== 'none');
      }, { questionName: qName });
      if (stillOnEnd) {
        await page.evaluate(() => {
          const nextBtn = document.querySelector('#next');
          if (nextBtn) nextBtn.click();
        });
        await sleepWithAbort(450, abortSignal);
      }
      emitLog?.(`[${qName}] 화면 실습(${normalizedMode}) 종료 화면(${screenId}) 도달`, 'info');
      return true;
    }

    const action = stepsMap[screenId];
    if (!action) {
      emitLog?.(`[${qName}] 정의되지 않은 화면(${screenId}) → 스킵 폴백`, 'warn');
      return skipScenarioQuestion(page, qName, emitLog, runtimeOpts);
    }

    if (action.click) {
      const ok = await page.evaluate(({ questionName, scrId, actId }) => {
        const scr = document.querySelector(`[question-name="${questionName}"] .app-scn-screen[data-screen-id="${scrId}"]`);
        if (!scr) return false;
        const btn = scr.querySelector(`[data-action-id="${actId}"]`);
        if (!btn) return false;
        btn.click();
        return true;
      }, { questionName: qName, scrId: screenId, actId: action.click });
      if (!ok) {
        emitLog?.(`[${qName}.${screenId}] 핫스팟(${action.click}) 미발견`, 'warn');
      }
    } else if (action.choiceLabels) {
      await page.evaluate(({ questionName, scrId, labels }) => {
        const scr = document.querySelector(`[question-name="${questionName}"] .app-scn-screen[data-screen-id="${scrId}"]`);
        if (!scr) return;
        const chks = Array.from(scr.querySelectorAll('input[type="checkbox"]'));
        for (const chk of chks) {
          const lbl = (chk.closest('label')?.textContent || '').trim();
          const want = labels.includes(lbl);
          if (chk.checked !== want) {
            chk.click();
            if (chk.checked !== want) {
              chk.checked = want;
              if (typeof window.$ !== 'undefined') window.$(chk).prop('checked', want).trigger('change');
            }
          }
        }
        const submitBtn = scr.querySelector('button[data-action-id="SUBMIT"]');
        if (submitBtn) submitBtn.click();
      }, { questionName: qName, scrId: screenId, labels: action.choiceLabels });
    } else if (action.input !== undefined) {
      await page.evaluate(({ questionName, scrId, val, extras }) => {
        const scr = document.querySelector(`[question-name="${questionName}"] .app-scn-screen[data-screen-id="${scrId}"]`);
        if (!scr) return;
        const setVal = (el, v) => {
          el.focus();
          el.value = String(v);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          if (typeof window.$ !== 'undefined') {
            window.$(el).val(String(v)).trigger('input').trigger('keyup').trigger('change');
          }
        };
        const allInputs = Array.from(scr.querySelectorAll('input.scn-in, .app-scn-field input, input[type="text"], input[type="password"], input[type="tel"], input[type="number"]'));
        const extraKeys = extras ? Object.keys(extras) : [];
        // 먼저 extraInputs(휴대폰 번호, 도착 예정일 월/일) 채우기
        for (const [ariaLbl, extraVal] of Object.entries(extras || {})) {
          const exInp = allInputs.find(el => (el.getAttribute('aria-label') || '').trim() === ariaLbl);
          if (exInp) setVal(exInp, extraVal);
        }
        // 메인 입력란 채우기 (extraInputs가 아닌 첫 번째 입력란)
        const mainInp = allInputs.find(el => !extraKeys.includes((el.getAttribute('aria-label') || '').trim())) || allInputs[0];
        if (mainInp) setVal(mainInp, val);

        // 비밀번호 등 자동 제출되지 않은 경우 SUBMIT 버튼 클릭
        setTimeout(() => {
          const stillScr = document.querySelector(`[question-name="${questionName}"] .app-scn-screen[data-screen-id="${scrId}"]`);
          if (!stillScr || window.getComputedStyle(stillScr).display === 'none') return;
          const submitBtn = stillScr.querySelector('button[data-action-id="SUBMIT"]');
          if (submitBtn) submitBtn.click();
        }, 160);
      }, { questionName: qName, scrId: screenId, val: action.input, extras: action.extraInputs || {} });
      await sleepWithAbort(pacingMode === 'fast' ? 350 : 850 + Math.floor(Math.random() * 650), abortSignal);
    }
  }

  emitLog?.(`[${qName}] 최대 턴 초과 → 안전 스킵 폴백`, 'warn');
  return skipScenarioQuestion(page, qName, emitLog, runtimeOpts);
}

/**
 * 개별 문항 응답기 (SQ / A / B1~B35 / C / DQ / QQ)
 */
async function answerQuestionOnPage(page, qInfo, slotData, policy, emitLog, runtimeOpts = {}) {
  const { name, type } = qInfo;
  const bAnswers = slotData.bAnswers || {};
  const cPlan = slotData.cPlan || {};
  const dqPlan = slotData.dqPlan || {};

  if (type === 'DESC' || name === 'INTRO') {
    return { answered: true, detail: 'INTRO/DESC 확인' };
  }

  if (name === 'SQ2') {
    // URL 파라미터로 자동 채움·이동되는 경우가 많지만 비어 있으면 직접 입력
    const needFill = await page.evaluate(() => {
      const t1 = document.querySelector('[qname="SQ2"][data-column="TEXT_1"]');
      const t2 = document.querySelector('[qname="SQ2"][data-column="TEXT_2"]');
      return Boolean((t1 && !t1.value) || (t2 && !t2.value));
    });
    if (needFill) {
      await fillQuestionTexts(page, 'SQ2', [String(slotData.memberNo || '1'), String(slotData.hhid || '')]);
    }
    return { answered: true, detail: `가구번호=${slotData.hhid}, 원번=${slotData.memberNo}` };
  }

  if (name === 'SQ2A' || name === 'CHG') {
    await page.waitForTimeout(450);
    return { answered: true, detail: `${name} 자동연동 확인` };
  }

  if (name === 'SQ3') {
    const val = String(slotData.sq3 || '1');
    await selectQuestionRadio(page, 'SQ3', val);
    return { answered: true, detail: `SQ3=${val}` };
  }

  if (name === 'A1') {
    const val = String(slotData.a1 || '1');
    await selectQuestionRadio(page, 'A1', val);
    return { answered: true, detail: `A1=${val}` };
  }

  if (name === 'A2') {
    const val = String(slotData.a2 || '1');
    await selectQuestionRadio(page, 'A2', val);
    return { answered: true, detail: `A2=${val}` };
  }

  if (name === 'A3') {
    const vals = String(slotData.a3 || '1,2,3,4,5').split(',').map(v => v.trim()).filter(Boolean);
    await selectQuestionCheckboxes(page, 'A3', vals);
    return { answered: true, detail: `A3=[${vals.join(',')}]` };
  }

  // B1_ANDROID / B2_ANDROID / B1_IOS / B2_IOS / B3 ~ B35
  const bMatch = name.match(/^(B\d+)(?:_(?:ANDROID|IOS))?$/);
  if (bMatch && type === 'RADIO') {
    const baseKey = bMatch[1];
    const val = String(bAnswers[baseKey] || bAnswers[name] || '1');
    await selectQuestionRadio(page, name, val);
    return { answered: true, detail: `${name}=${val}` };
  }

  // B36 ~ B40 (APP_SCENARIO)
  if (type === 'APP_SCENARIO' || /^B(36|37|38|39|40)$/.test(name)) {
    const mode = slotData.scenarios?.[name] || slotData[name] || '스킵';
    await runAppScenarioQuestion(page, name, mode, emitLog, runtimeOpts);
    return { answered: true, autoAdvanced: true, detail: `${name}=${mode}` };
  }

  // C1 ~ C4 (RADIOSETS)
  if (type === 'RADIOSETS' || /^C(1|2|3_\d+|4)$/.test(name)) {
    const rows = await fillRadiosetsByAge(page, name, slotData);
    return { answered: true, detail: `${name} (${rows}행)` };
  }

  if (name === 'C5') {
    const vals = String(cPlan.c5 || '9').split(',').filter(Boolean);
    await selectQuestionCheckboxes(page, 'C5', vals);
    return { answered: true, detail: `C5=[${vals.join(',')}]` };
  }

  if (name === 'C6') {
    const val = String(cPlan.c6 || '2');
    await selectQuestionRadio(page, 'C6', val);
    return { answered: true, detail: `C6=${val}` };
  }

  if (name === 'C7') {
    const val = String(cPlan.c7 || '1');
    await selectQuestionRadio(page, 'C7', val);
    return { answered: true, detail: `C7=${val}` };
  }

  if (name === 'C7_1') {
    const val = String(cPlan.c7_1 || '1');
    await selectQuestionRadio(page, 'C7_1', val);
    return { answered: true, detail: `C7_1=${val}` };
  }

  if (name === 'C7_2') {
    const vals = String(cPlan.c7_2 || '1,2').split(',').filter(Boolean).slice(0, 2);
    await selectQuestionCheckboxes(page, 'C7_2', vals.length === 2 ? vals : ['1', '2']);
    return { answered: true, detail: `C7_2=[${vals.join(',')}]` };
  }

  if (name === 'C7_3') {
    const vals = String(cPlan.c7_3 || '2,7,8').split(',').filter(Boolean);
    await selectQuestionCheckboxes(page, 'C7_3', vals.length ? vals : ['2', '7']);
    return { answered: true, detail: `C7_3=[${vals.join(',')}]` };
  }

  if (name === 'C8_1') {
    const val = String(cPlan.c8_1 || '4');
    await selectQuestionRadio(page, 'C8_1', val);
    return { answered: true, detail: `C8_1=${val}` };
  }

  if (name === 'C8_2') {
    const vals = String(cPlan.c8_2 || '1,2').split(',').filter(Boolean).slice(0, 2);
    await selectQuestionCheckboxes(page, 'C8_2', vals.length === 2 ? vals : ['1', '2']);
    return { answered: true, detail: `C8_2=[${vals.join(',')}]` };
  }

  // DQ1 ~ DQ6
  if (name === 'DQ1') {
    const val = String(dqPlan.dq1 || '4');
    await selectQuestionRadio(page, 'DQ1', val);
    return { answered: true, detail: `DQ1=${val}` };
  }
  if (name === 'DQ1_1') {
    const val = String(dqPlan.dq1_1 || '5');
    await selectQuestionRadio(page, 'DQ1_1', val);
    return { answered: true, detail: `DQ1_1=${val}` };
  }
  if (name === 'DQ2') {
    const val = String(dqPlan.dq2 || '1');
    await selectQuestionRadio(page, 'DQ2', val);
    return { answered: true, detail: `DQ2=${val}` };
  }
  if (name === 'DQ3') {
    const val = String(dqPlan.dq3 || '4');
    await selectQuestionRadio(page, 'DQ3', val);
    if (val === '11') {
      await page.waitForTimeout(200);
      await fillQuestionTexts(page, 'DQ3', [dqPlan.dq3_etc || '기타']);
    }
    return { answered: true, detail: `DQ3=${val}${val === '11' ? `(${dqPlan.dq3_etc || '기타'})` : ''}` };
  }
  if (name === 'DQ3_1') {
    const val = String(dqPlan.dq3_1 || '1');
    await selectQuestionRadio(page, 'DQ3_1', val);
    return { answered: true, detail: `DQ3_1=${val}` };
  }
  if (name === 'DQ3_2') {
    const val = String(dqPlan.dq3_2 || '1');
    await selectQuestionRadio(page, 'DQ3_2', val);
    return { answered: true, detail: `DQ3_2=${val}` };
  }
  if (name === 'DQ4') {
    const val = String(dqPlan.dq4 || '4');
    await selectQuestionRadio(page, 'DQ4', val);
    return { answered: true, detail: `DQ4=${val}` };
  }
  if (name === 'DQ4_1') {
    const val = String(dqPlan.dq4_1 || '3');
    await selectQuestionRadio(page, 'DQ4_1', val);
    return { answered: true, detail: `DQ4_1=${val}` };
  }
  if (name === 'DQ5') {
    const val = String(dqPlan.dq5 || '4');
    await selectQuestionRadio(page, 'DQ5', val);
    return { answered: true, detail: `DQ5=${val}` };
  }
  if (name === 'DQ6') {
    const val = String(dqPlan.dq6 || '3');
    await selectQuestionRadio(page, 'DQ6', val);
    return { answered: true, detail: `DQ6=${val}` };
  }

  if (name === 'QQ') {
    const val = String(policy.qqChoice ?? slotData.qqChoice ?? '2');
    await selectQuestionRadio(page, 'QQ', val);
    return { answered: true, detail: `QQ=${val}` };
  }

  if (name === 'QQ1') {
    await fillQuestionTexts(page, 'QQ1', [String(slotData.name || ''), String(slotData.phone || '')]);
    return { answered: true, detail: `QQ1=${slotData.name}` };
  }

  // 알 수 없는 일반 문항 폴백
  if (type === 'RADIO') {
    await selectQuestionRadio(page, name, '1');
    return { answered: true, detail: `${name}=1(폴백)` };
  }
  if (type === 'CHECK') {
    await selectQuestionCheckboxes(page, name, ['1']);
    return { answered: true, detail: `${name}=[1](폴백)` };
  }

  return { answered: false, detail: `${name}(${type}) 미처리` };
}

/**
 * 제2차 성인디지털문해능력 예비조사 (SNUM=6699) 1인 자동화 실행 메인 함수
 */
export async function runDigitalLiteracy6699Survey({
  slotData = {},
  policy = {},
  stopBeforeComplete = true,
  pacingMode = 'human',
  abortSignal = null,
  reportDir = '',
  emitLog = null,
  onProgress = null
} = {}) {
  const startedAt = Date.now();
  const safeWait = stopBeforeComplete !== false; // 대전제 10번: 기본값 무조건 true (QQ 99% 안전 대기)
  const log = (msg, level = 'info') => {
    if (emitLog) emitLog(msg, level);
    else if (level === 'warn') logger.warn(msg);
    else if (level === 'error') logger.error(msg);
    else logger.info(msg);
  };

  if (reportDir) {
    fs.mkdirSync(reportDir, { recursive: true });
  }

  let joinUrl = slotData.slotUrl || slotData.surveyUrl || '';
  if (!joinUrl || !joinUrl.includes('seolmoon.com')) {
    log(`[포털 URL 발급] ${slotData.hhid} #${slotData.memberNo} ${slotData.name} (계정 ${slotData.loginCode})`);
    joinUrl = await issueDigitalLiteracy6699JoinUrl({
      loginCode: slotData.loginCode,
      ref: slotData.ref,
      hhid: slotData.hhid,
      memberNo: slotData.memberNo
    });
  }

  const browser = await launchChromium({ headless: true });
  const submittedAnswers = {};
  const capturedSteps = [];
  const alerts = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1280, height: 900 },
      locale: 'ko-KR',
      ...(slotData.gpsLat && slotData.gpsLng
        ? {
            geolocation: {
              latitude: Number(slotData.gpsLat),
              longitude: Number(slotData.gpsLng),
              accuracy: 10
            },
            permissions: ['geolocation']
          }
        : {})
    });
    const page = await context.newPage();

    page.on('dialog', async (dialog) => {
      const msg = dialog.message();
      alerts.push(msg);
      log(`[ALERT] 🔔 ${msg}`, 'warn');
      await dialog.accept().catch(err => logger.warn(`[다이얼로그 닫기 경고] ${err.message}`));
    });

    const targetDurationSec = pacingMode === 'fast'
      ? 60
      : computeTargetDurationSec(slotData, policy);
    const targetDurationMs = targetDurationSec * 1000;
    log(`[설문 진입] ${slotData.hhid} #${slotData.memberNo} ${slotData.name} (${slotData.ageGroup}, 목표오답 ${slotData.wrongCnt}/35, 실습 ${slotData.scenarioRunCount ?? '-'}/5 · ${pacingMode === 'fast' ? '고속 검증' : `인간형 목표 ${Math.floor(targetDurationSec / 60)}분 ${targetDurationSec % 60}초`})`);
    await page.goto(joinUrl, { waitUntil: 'domcontentloaded', timeout: 60000 });
    await waitForQuestionReady(page, 60000);
    await sleepWithAbort(pacingMode === 'fast' ? 500 : 1800 + Math.floor(Math.random() * 1400), abortSignal);

    const maxLoops = 120;
    let lastPageSig = '';
    let repeatCount = 0;

    for (let step = 1; step <= maxLoops; step++) {
      if (abortSignal?.aborted) {
        throw new Error('사용자에 의해 작업이 중단되었습니다.');
      }

      const st = await extractPageState(page);
      if (st.cannotText) {
        throw new Error(`설문 진입 불가: ${st.cannotText}`);
      }
      if (st.isCompletedText || st.qNames.some(q => q.startsWith('TXT_COMPLETE') || q === 'COMPLETE')) {
        const elapsedSec = Math.round((Date.now() - startedAt) / 1000);
        log(`✅ [설문 최종 완료 확인] ${slotData.name} (${elapsedSec}초 소요)`, 'info');
        return {
          success: true,
          completed: true,
          stoppedAt: 'COMPLETE',
          progress: '100%',
          joinUrl,
          elapsedSec,
          elapsedLabel: `${Math.floor(elapsedSec / 60)}분 ${elapsedSec % 60}초`,
          submittedAnswers,
          capturedSteps,
          alerts
        };
      }

      if (!st.questions.length) {
        await sleepWithAbort(500, abortSignal);
        continue;
      }

      const sig = st.qNames.join(',');
      if (sig === lastPageSig) {
        repeatCount++;
        if (repeatCount >= 5) {
          const warnInfo = st.warnText || st.toastText || '페이지 전환 정체';
          throw new Error(`문항 [${sig}]에서 5회 이상 정체됨 (${warnInfo})`);
        }
      } else {
        lastPageSig = sig;
        repeatCount = 0;
      }

      // ★ 완료 직전 안전 대기(99%): QQ 도달 시 처리 (대전제 10번 준수)
      if (st.qNames.includes('QQ')) {
        if (pacingMode !== 'fast') {
          const remainingBeforeQqMs = targetDurationMs - (Date.now() - startedAt);
          if (remainingBeforeQqMs > 4000) {
            const finalReviewMs = Math.min(45000, remainingBeforeQqMs);
            log(`[페이싱 마무리] QQ 진입 전 자연 검토 대기 (${Math.round(finalReviewMs / 1000)}초)`);
            await sleepWithAbort(finalReviewMs, abortSignal);
          }
        }
        const qqVal = String(policy.qqChoice ?? slotData.qqChoice ?? '2');
        await selectQuestionRadio(page, 'QQ', qqVal);
        submittedAnswers.QQ = qqVal;
        capturedSteps.push({ step, qNames: st.qNames, detail: `QQ=${qqVal} (${safeWait ? '안전대기' : '최종제출'})` });

        if (safeWait) {
          if (reportDir) {
            await page.screenshot({ path: path.join(reportDir, 'safe_wait_QQ.png'), fullPage: true })
              .catch(err => logger.warn(`[스크린샷 저장 경고] ${err.message}`));
          }
          const elapsedSec = Math.round((Date.now() - startedAt) / 1000);
          log(`🛡️ [99% 안전 대기 도달] ${slotData.name} (${slotData.hhid} #${slotData.memberNo}) — QQ 화면에서 최종 제출 직전 정지 (${Math.floor(elapsedSec / 60)}분 ${elapsedSec % 60}초)`, 'info');
          onProgress?.({ currentQuestion: 'QQ', progress: '99% (QQ 대기)', step });
          return {
            success: true,
            completed: false,
            stoppedAt: 'QQ',
            progress: '99% (QQ 대기)',
            joinUrl,
            elapsedSec,
            elapsedLabel: `${Math.floor(elapsedSec / 60)}분 ${elapsedSec % 60}초`,
            submittedAnswers,
            capturedSteps,
            alerts
          };
        }
      }

      let anyAutoAdvanced = false;
      const details = [];
      for (const qInfo of st.questions) {
        const ansRes = await answerQuestionOnPage(page, qInfo, slotData, policy, log, { pacingMode, abortSignal });
        submittedAnswers[qInfo.name] = ansRes.detail;
        details.push(ansRes.detail);
        if (ansRes.autoAdvanced) anyAutoAdvanced = true;
      }

      capturedSteps.push({ step, qNames: st.qNames, detail: details.join(' | ') });
      onProgress?.({ currentQuestion: sig, progress: st.progressText || `${step}단계`, step });

      if (step === 1 || step % 10 === 0 || /^B(36|37|38|39|40)$/.test(sig) || sig.startsWith('C1') || sig.startsWith('DQ1')) {
        const elSec = Math.round((Date.now() - startedAt) / 1000);
        log(`[진행 ${step} · ${Math.floor(elSec / 60)}분${String(elSec % 60).padStart(2, '0')}초] ${sig} → ${details.join(' / ')}`);
      }

      if (!anyAutoAdvanced) {
        let delayMs;
        if (pacingMode === 'fast') {
          delayMs = /^SQ2|CHG/.test(sig) ? 200 : 220;
        } else if (/^SQ2|CHG/.test(sig)) {
          delayMs = 350 + Math.floor(Math.random() * 250);
        } else {
          const elapsedMs = Date.now() - startedAt;
          const remSteps = estimateRemainingSteps(sig, step);
          // 각 단계당 기본 브라우저/전환 오버헤드(~850ms)를 제외한 순수 읽기·응답 예산 계산
          const remBudgetMs = Math.max(remSteps * 1100, (targetDurationMs - elapsedMs) - (remSteps * 850));
          const basePerStepMs = remBudgetMs / Math.max(1, remSteps);
          const weight = getQuestionPacingWeight(sig);
          const jitter = 0.65 + Math.random() * 0.70; // 0.65x ~ 1.35x 자연 분산
          delayMs = Math.round(Math.max(1100, Math.min(16000, basePerStepMs * weight * jitter)));
        }
        await sleepWithAbort(delayMs, abortSignal);

        // 현재 페이지가 아직 동일한 문항이면 #next 클릭
        const stillSame = await page.evaluate(({ expectedSig }) => {
          const qDivs = Array.from(document.querySelectorAll('.question-container [question-name], [question-name]'))
            .filter(el => {
              const s = window.getComputedStyle(el);
              return s.display !== 'none' && s.visibility !== 'hidden';
            });
          const cur = qDivs.map(el => el.getAttribute('question-name') || '').filter(Boolean).join(',');
          return cur === expectedSig;
        }, { expectedSig: sig });

        if (stillSame) {
          await page.evaluate(() => {
            const btn = document.querySelector('#next');
            if (btn) btn.click();
          });
          await sleepWithAbort(pacingMode === 'fast' ? 350 : 480 + Math.floor(Math.random() * 240), abortSignal);
        }
      }
    }

    throw new Error(`최대 단계(${maxLoops}) 초과 — 최종 QQ/COMPLETE 미도달 (마지막 문항: ${lastPageSig})`);
  } finally {
    await browser.close().catch(err => logger.warn(`[브라우저 종료 경고] ${err.message}`));
  }
}
