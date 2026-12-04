/**
 * [2026년 소상공인 불공정거래 실태조사] (소상공인시장진흥공단 법무팀 / Daanal AdvanceOn)
 * Playwright Headless CAPI 설문 자동화 실행 엔진 (src/engine/daanal-unfair-runner.js)
 *
 * - 대상 URL: https://www.daanal.com/login/login.aspx
 * - 프로젝트: project_no = G02sshwwCweQ%2bwIxML%2f5zA%3d%3d (63), project_wave = 2, select_work = 3 (TAPI)
 * - 조사원 계정: 강영미 / 5254 (88건), 김정례 / 3995 (85건) — 2계정 독립 세션 병렬 실행 지원
 * - 입력 페이싱: 문항별 자연 응답 딜레이 + End 화면 잔여 대기 합산 건당 약 5분(기본 300초, 286~316초 자연 편차)
 */
import fs from 'fs';
import path from 'path';
import { launchChromium } from '../utils/chromium-launcher.js';
import {
  getCurrentSurveyDeviceContext,
  runWithSurveyDeviceContext
} from '../utils/device-profile.js';
import { writeJsonAtomicSync } from '../utils/atomic-file.js';
import { logger } from '../utils/logger.js';

export const DAANAL_LOGIN_URL = 'https://www.daanal.com/login/login.aspx';
export const DAANAL_PROJECT_NO = 'G02sshwwCweQ%2bwIxML%2f5zA%3d%3d';
export const DAANAL_PROJECT_WAVE = '2';

const ACCOUNT_DEFAULT_PASSWORDS = Object.freeze({
  '강영미': '5254',
  '김정례': '3995'
});

function deterministicHash(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

async function abortableSleep(ms, isAborted) {
  const total = Math.max(0, Math.round(ms));
  if (total === 0) return;
  const step = 400;
  let waited = 0;
  while (waited < total) {
    if (typeof isAborted === 'function' && isAborted()) {
      throw new Error('사용자에 의해 설문 실행이 안전하게 중지되었습니다.');
    }
    const chunk = Math.min(step, total - waited);
    await new Promise(r => setTimeout(r, chunk));
    waited += chunk;
  }
}

/**
 * 해당 응답 표본이 실제로 거치게 될 활성 문항 화면 수를 정밀 추정 (페이싱 분배용)
 */
export function estimateExpectedScreenCount(slotData = {}) {
  let screens = 22; // list1, list2, A1_1..A1_8(10), B1, C1, D1, E1, E2, E3, E4_1..E4_6(6)
  if (Number(slotData.b1Code) === 1) screens += 8; // B2_1..B2_4, B3..B6
  if (Number(slotData.c1Code) === 1) screens += 4; // C2..C5
  if (Number(slotData.d1Code) === 2) screens += 2; // D1_1, D2
  if (Number(slotData.e2Code) === 1) screens += 1; // E2_1
  if (Number(slotData.e41Code) === 2) screens += 1;
  if (Number(slotData.e42Code) === 2) screens += 1;
  if (Number(slotData.e43Code) === 2) screens += 1;
  if (Number(slotData.e44Code) === 2) screens += 1;
  if (Number(slotData.e46Code) === 3) screens += 1;

  for (const key of ['b3Details', 'b4Details', 'b5Details', 'b6Details', 'c2Details', 'c3Details', 'c4Details', 'c5Details', 'd2Details', 'e1Details']) {
    const det = slotData[key];
    if (det && typeof det === 'object') {
      screens += Object.keys(det).length * 2;
    }
  }
  return Math.max(20, screens);
}

/**
 * Daanal 문항명(question_name) -> 목표 응답값 결정기
 */
export function resolveDaanalQuestionAnswer(qState, slotData = {}) {
  const qName = String(qState?.questionName || '').trim();

  // 1) B3~E1 하위 발생시점(_1) 및 구체적 내용(_2) 106개 파생 문항 처리
  const subMatch = qName.match(/^(B3|B4|B5|B6|C2|C3|C4|C5|D2|E1)_(\d+)_([12])$/);
  if (subMatch) {
    const prefix = subMatch[1].toLowerCase();
    const itemCode = subMatch[2];
    const subType = subMatch[3];
    const detMap = slotData[`${prefix}Details`] || {};
    const entry = detMap[itemCode] || detMap[Number(itemCode)] || null;
    if (subType === '1') {
      const m = Math.min(12, Math.max(1, Number(entry?.month || 5)));
      return { kind: 'number', value: m, summary: `${m}월` };
    }
    const txt = String(entry?.text || '계약 조건 불이행').trim().slice(0, 15);
    return { kind: 'text', value: txt, summary: txt };
  }

  switch (qName) {
    case 'list1':
      return { kind: 'radio', code: Number(slotData.daanalList1Code || 2), summary: slotData.daanalList1Label || String(slotData.daanalList1Code || 2) };
    case 'list2':
      return { kind: 'radio', code: Number(slotData.daanalList2Code || 9), summary: slotData.daanalList2Label || '9. 경기' };

    case 'A1_1':
      return { kind: 'text', value: String(slotData.companyName || '').trim(), summary: String(slotData.companyName || '') };
    case 'A1_2':
      return { kind: 'text', value: String(slotData.mainProducts || '생활잡화 및 일반 소비재').trim(), summary: String(slotData.mainProducts || '') };
    case 'A1_3':
      return { kind: 'radio', code: Number(slotData.a13Code || 1), summary: slotData.a13Label || String(slotData.a13Code || 1) };
    case 'A1_4':
      return { kind: 'text', value: String(slotData.emdLocation || '경기도 구리시 수택동').trim(), summary: String(slotData.emdLocation || '') };
    case 'A1_5':
      return { kind: 'radio', code: Number(slotData.ownerGenderCode || 1), summary: slotData.ownerGenderLabel || '① 남성' };
    case 'A1_6': {
      const by = Math.min(2005, Math.max(1935, Number(slotData.birthYear || 1975)));
      return { kind: 'number', value: by, summary: `${by}년생` };
    }
    case 'A1_7': {
      const oy = Math.min(2025, Math.max(1950, Number(slotData.openYear || 2019)));
      return { kind: 'number', value: oy, summary: `${oy}년 창업` };
    }
    case 'A1_8': {
      const s26 = Math.max(1, Math.round(Number(slotData.sales2026 || 15)));
      const s25 = Math.max(1, Math.round(Number(slotData.sales2025 || 16)));
      const s24 = Math.max(0, Math.round(Number(slotData.sales2024 ?? s25)));
      return {
        kind: 'matrix_number',
        values: { 1: s26, 2: s25, 3: s24 },
        summary: `26년 ${s26} / 25년 ${s25} / 24년 ${s24} 백만원`
      };
    }

    case 'B1':
      return { kind: 'radio', code: Number(slotData.b1Code || 2), summary: slotData.b1Label || (Number(slotData.b1Code) === 1 ? '① 그렇다' : '② 아니다') };
    case 'B2_1': {
      const yrs = Math.min(50, Math.max(0, Number(slotData.b2Years ?? 2)));
      const mos = Math.min(11, Math.max(0, Number(slotData.b2Months ?? 0)));
      return {
        kind: 'matrix_number',
        values: { 1: yrs, 2: mos },
        summary: `${yrs}년 ${mos}개월`
      };
    }
    case 'B2_2':
      return { kind: 'radio', code: Number(slotData.b2RouteCode || 1), summary: slotData.b2RouteLabel || '① 가맹본부를 통해' };
    case 'B2_3':
      return { kind: 'text', value: String(slotData.b2Brand || slotData.companyName || '가맹점').trim(), summary: String(slotData.b2Brand || '') };
    case 'B2_4':
      return { kind: 'radio', code: Number(slotData.b2StoreTypeCode || 1), summary: slotData.b2StoreTypeLabel || '① 완전가맹형' };
    case 'B3': {
      const codes = Array.isArray(slotData.b3Codes) && slotData.b3Codes.length > 0 ? slotData.b3Codes.map(Number) : [4];
      return { kind: 'checkbox', codes, summary: codes.join(',') };
    }
    case 'B4': {
      const codes = Array.isArray(slotData.b4Codes) && slotData.b4Codes.length > 0 ? slotData.b4Codes.map(Number) : [5];
      return { kind: 'checkbox', codes, summary: codes.join(',') };
    }
    case 'B5': {
      const codes = Array.isArray(slotData.b5Codes) && slotData.b5Codes.length > 0 ? slotData.b5Codes.map(Number) : [9];
      return { kind: 'checkbox', codes, summary: codes.join(',') };
    }
    case 'B6': {
      const codes = Array.isArray(slotData.b6Codes) && slotData.b6Codes.length > 0 ? slotData.b6Codes.map(Number) : [5];
      return { kind: 'checkbox', codes, summary: codes.join(',') };
    }

    case 'C1':
      return { kind: 'radio', code: Number(slotData.c1Code || 2), summary: slotData.c1Label || (Number(slotData.c1Code) === 1 ? '① 그렇다' : '② 아니다') };
    case 'C2': {
      const codes = Array.isArray(slotData.c2Codes) && slotData.c2Codes.length > 0 ? slotData.c2Codes.map(Number) : [3];
      return { kind: 'checkbox', codes, summary: codes.join(',') };
    }
    case 'C3': {
      const codes = Array.isArray(slotData.c3Codes) && slotData.c3Codes.length > 0 ? slotData.c3Codes.map(Number) : [8];
      return { kind: 'checkbox', codes, summary: codes.join(',') };
    }
    case 'C4': {
      const codes = Array.isArray(slotData.c4Codes) && slotData.c4Codes.length > 0 ? slotData.c4Codes.map(Number) : [5];
      return { kind: 'checkbox', codes, summary: codes.join(',') };
    }
    case 'C5': {
      const codes = Array.isArray(slotData.c5Codes) && slotData.c5Codes.length > 0 ? slotData.c5Codes.map(Number) : [6];
      return { kind: 'checkbox', codes, summary: codes.join(',') };
    }

    case 'D1':
      return { kind: 'radio', code: Number(slotData.d1Code || 2), summary: slotData.d1Label || (Number(slotData.d1Code) === 1 ? '① 자가' : '② 임대') };
    case 'D1_1': {
      const rent = Math.min(9999, Math.max(10, Math.round(Number(slotData.d1RentManwon || 150))));
      return { kind: 'number', value: rent, summary: `월 ${rent}만원` };
    }
    case 'D2': {
      const codes = Array.isArray(slotData.d2Codes) && slotData.d2Codes.length > 0 ? slotData.d2Codes.map(Number) : [8];
      return { kind: 'checkbox', codes, summary: codes.join(',') };
    }

    case 'E1': {
      const codes = Array.isArray(slotData.e1Codes) && slotData.e1Codes.length > 0 ? slotData.e1Codes.map(Number) : [10];
      return { kind: 'checkbox', codes, summary: codes.join(',') };
    }
    case 'E2':
      return { kind: 'radio', code: Number(slotData.e2Code || 2), summary: slotData.e2Label || '② 아니다' };
    case 'E2_1': {
      const loss = Math.max(1, Math.round(Number(slotData.e21LossManwon || 200)));
      return { kind: 'number', value: loss, summary: `${loss}만원` };
    }
    case 'E3': {
      const e3 = String(slotData.e3Text || '해당 없음').trim().slice(0, 15);
      return { kind: 'text', value: e3, summary: e3 };
    }

    case 'E4_1':
      return { kind: 'radio', code: Number(slotData.e41Code || 1), summary: slotData.e41Label || '1) 해당 없음' };
    case 'E4_1_1': {
      const cnt = Math.min(99, Math.max(1, Number(slotData.e41Count || 2)));
      const amt = Math.min(9999, Math.max(1, Number(slotData.e41Amount || 30)));
      return { kind: 'matrix_number', values: { 1: cnt, 2: amt }, summary: `${cnt}회 / ${amt}만원` };
    }
    case 'E4_2':
      return { kind: 'radio', code: Number(slotData.e42Code || 1), summary: slotData.e42Label || '1) 해당 없음' };
    case 'E4_2_1': {
      const cnt = Math.min(99, Math.max(1, Number(slotData.e42Count || 2)));
      const amt = Math.min(9999, Math.max(1, Number(slotData.e42MonthlyLoss || 50)));
      return { kind: 'matrix_number', values: { 1: cnt, 2: amt }, summary: `${cnt}회 / 월${amt}만원` };
    }
    case 'E4_3':
      return { kind: 'radio', code: Number(slotData.e43Code || 1), summary: slotData.e43Label || '1) 해당 없음' };
    case 'E4_3_1': {
      const amt = Math.min(9999, Math.max(1, Number(slotData.e43Amount || 120)));
      return { kind: 'number', value: amt, summary: `${amt}만원` };
    }
    case 'E4_4':
      return { kind: 'radio', code: Number(slotData.e44Code || 1), summary: slotData.e44Label || '1) 해당 없음' };
    case 'E4_4_1': {
      const amt = Math.min(9999, Math.max(1, Number(slotData.e44Amount || 100)));
      return { kind: 'number', value: amt, summary: `${amt}만원` };
    }
    case 'E4_5':
      return { kind: 'radio', code: Number(slotData.e45Code || 1), summary: slotData.e45Label || '1) 해당 없음' };
    case 'E4_6':
      return { kind: 'radio', code: Number(slotData.e46Code || 1), summary: slotData.e46Label || '1) 해당 없음' };
    case 'E4_6_1': {
      const amt = Math.min(9999, Math.max(1, Number(slotData.e46Amount || 320)));
      return { kind: 'number', value: amt, summary: `${amt}만원` };
    }

    default:
      throw new Error(`미지원 Daanal 문항명 감지: "${qName}" (seq=${qState?.questionSeq}, progress=${qState?.progressNo})`);
  }
}

function mapTimelineStepFromQuestion(qName = '') {
  if (qName === 'list1' || qName === 'list2') return 'list1·list2(쿼터)';
  if (qName.startsWith('A1_')) return 'A-1.일반현황';
  if (qName.startsWith('B')) return 'B.가맹설문';
  if (qName.startsWith('C')) return 'C.수위탁·하도급';
  if (qName.startsWith('D')) return 'D.상가임대차';
  if (qName.startsWith('E')) return 'E.공통·최신피해';
  return '조사완료';
}

/**
 * 문항 유형별 자연스러운 인간 응답 가중치 (단순 단일선택은 짧게, 다문항·주관식은 여유 있게)
 */
function questionWeightFactor(qName = '', spec = {}) {
  if (qName === 'A1_8' || qName === 'B3' || qName === 'B4' || qName === 'B5' || qName === 'C3' || qName === 'D2' || qName === 'E1') {
    return 1.35;
  }
  if (spec.kind === 'text' || spec.kind === 'matrix_number') {
    return 1.15;
  }
  if (qName === 'list1' || qName === 'list2' || qName === 'A1_5' || qName === 'B1' || qName === 'C1' || qName === 'D1') {
    return 0.72;
  }
  return 0.95;
}

/**
 * Daanal 실시간 경기(list2=9) 업종별 완료/잔량 및 조사원 실적 조회 (Read-Only HTTP)
 */
export async function fetchDaanalGyeonggiQuotaStatus({
  loginId = '강영미',
  loginPw = '5254'
} = {}) {
  const jar = new Map();
  const getCookieHeader = () => [...jar.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  const saveCookies = (res) => {
    const rawCookies = res.headers.getSetCookie?.() || [];
    for (const c of rawCookies) {
      const [kv] = c.split(';');
      const idx = kv.indexOf('=');
      if (idx > 0) jar.set(kv.slice(0, idx).trim(), kv.slice(idx + 1).trim());
    }
  };

  const r0 = await fetch(DAANAL_LOGIN_URL);
  saveCookies(r0);
  const html0 = await r0.text();
  const vs = html0.match(/id="__VIEWSTATE" value="([^"]+)"/)?.[1] || '';
  const vsg = html0.match(/id="__VIEWSTATEGENERATOR" value="([^"]+)"/)?.[1] || '';

  const r1 = await fetch(DAANAL_LOGIN_URL, {
    method: 'POST',
    redirect: 'manual',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Cookie: getCookieHeader()
    },
    body: new URLSearchParams({
      __EVENTTARGET: 'btnLogin',
      __EVENTARGUMENT: '',
      __VIEWSTATE: vs,
      __VIEWSTATEGENERATOR: vsg,
      txtId: loginId,
      txtPwd: loginPw || ACCOUNT_DEFAULT_PASSWORDS[loginId] || '5254'
    })
  });
  saveCookies(r1);

  const rq = await fetch('https://www.daanal.com/handler/quota.ashx', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      Cookie: getCookieHeader()
    },
    body: new URLSearchParams({
      job_request: 'quota_table_total_get',
      project_no: DAANAL_PROJECT_NO,
      project_wave: DAANAL_PROJECT_WAVE,
      quota_type: '3'
    })
  });
  const qHtml = await rq.text();
  const rows = [...qHtml.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)].map(m =>
    [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map(c => c[1].replace(/<[^>]+>/g, '').trim())
  );

  const gyeonggiByIndustry = {};
  for (const row of rows.slice(1)) {
    const label = row[0] || '';
    const cell = row[9] || ''; // 9. 경기
    const parts = cell.split('_').map(x => parseInt(x, 10));
    if (parts.length >= 3 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
      gyeonggiByIndustry[label] = {
        completed: parts[0],
        target: parts[1],
        remaining: Math.max(0, parts[1] - parts[0])
      };
    }
  }

  const rs = await fetch('https://www.daanal.com/handler/situation.ashx', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
      Cookie: getCookieHeader()
    },
    body: new URLSearchParams({
      job_request: 'field_list_get',
      project_no: DAANAL_PROJECT_NO,
      project_wave: DAANAL_PROJECT_WAVE,
      user_area: '0'
    })
  });
  let surveyors = [];
  try {
    surveyors = JSON.parse(await rs.text());
  } catch (_) {
    surveyors = [];
  }

  return {
    gyeonggiByIndustry,
    surveyors
  };
}

/**
 * 계정별 쿼터 JSON 디스크 영속화 헬퍼
 */
export function persistDaanalAccountQuota({
  quotaDatabase = [],
  quotasDir,
  quotaSourceFile = ''
} = {}) {
  if (!quotasDir || !quotaSourceFile) return;
  const targetPath = path.join(quotasDir, quotaSourceFile);
  let baseObj = {};
  if (fs.existsSync(targetPath)) {
    try {
      baseObj = JSON.parse(fs.readFileSync(targetPath, 'utf-8'));
    } catch (_) {
      baseObj = {};
    }
  }
  writeJsonAtomicSync(targetPath, {
    ...baseObj,
    type: 'DAANAL_UNFAIR_TRADE_2026',
    surveyType: 'daanal_unfair_trade',
    updatedAt: new Date().toISOString(),
    totalCount: quotaDatabase.length,
    data: quotaDatabase
  });
}

/**
 * 단일 표본 Daanal CAPI 자동화 실행
 */
export async function runDaanalUnfairTradeSurvey({
  campaign = {},
  slotData = {},
  policy = {},
  loginId = '',
  loginPw = '',
  quotaIndex = 1,
  safetyGuard = false,
  abortSignal = null,
  reportDir = '',
  onProgress = null
} = {}) {
  const effectiveLoginId = String(
    loginId || policy.loginId || campaign.loginId || slotData.surveyorName || '강영미'
  ).trim();
  const effectiveLoginPw = String(
    loginPw || policy.loginPw || campaign.loginPw || ACCOUNT_DEFAULT_PASSWORDS[effectiveLoginId] || '5254'
  ).trim();

  const stopBeforeComplete = Boolean(safetyGuard);
  const baseTargetSec = (policy.targetDurationSec !== undefined && policy.targetDurationSec !== null)
    ? Number(policy.targetDurationSec)
    : 300;

  const seed = deterministicHash(`${slotData.bizNumber || ''}_${slotData.globalSeq || slotData.seq || quotaIndex}_${effectiveLoginId}`);
  const jitterSec = baseTargetSec >= 60 ? ((seed % 31) - 14) : 0; // -14s ~ +16s (286s ~ 316s)
  const targetDurationMs = Math.max(0, (baseTargetSec + jitterSec) * 1000);

  const isAborted = () => Boolean(abortSignal?.aborted);
  const emitProgress = (step, message, extra = {}) => {
    if (typeof onProgress === 'function') {
      onProgress({ step, message, ...extra });
    }
  };

  const executeCore = async () => {
    if (reportDir) {
      fs.mkdirSync(reportDir, { recursive: true });
    }

    const browser = await launchChromium({ headless: true });
    let context = null;
    let page = null;
    const dialogMessages = [];
    const stepTrace = [];
    const capturedSteps = [];

    const saveShot = async (tag) => {
      if (!reportDir || !page) return null;
      try {
        const fileName = `${String(capturedSteps.length + 1).padStart(2, '0')}_${tag}.png`;
        const fullPath = path.join(reportDir, fileName);
        await page.screenshot({ path: fullPath, fullPage: false });
        const relIndex = fullPath.indexOf(`${path.sep}reports${path.sep}`);
        const webUrl = relIndex >= 0
          ? fullPath.slice(relIndex).split(path.sep).join('/')
          : fullPath;
        capturedSteps.push({ step: tag, screenshot: webUrl, timestamp: new Date().toISOString() });
        return webUrl;
      } catch (shotErr) {
        logger.warn(`[Daanal 스크린샷 경고 - ${tag}] ${shotErr.message}`);
        return null;
      }
    };

    try {
      context = await browser.newContext({
        viewport: { width: 1280, height: 900 }
      });
      page = await context.newPage();

      page.on('dialog', async (dialog) => {
        const msg = dialog.message();
        dialogMessages.push(msg);
        logger.warn(`[Daanal Alert 감지 - ${effectiveLoginId} #${quotaIndex}] ${msg}`);
        await dialog.accept().catch(err => logger.warn(`[Daanal Alert 닫기 경고] ${err.message}`));
      });

      // 1. 로그인 화면 진입 및 인증
      emitProgress('LOGIN/발번', `[${effectiveLoginId}] Daanal 포털 로그인 및 프로젝트 진입 중...`);
      await page.goto(DAANAL_LOGIN_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
      await page.waitForSelector('#txtId', { timeout: 15000 });
      await page.fill('#txtId', effectiveLoginId);
      await page.fill('#txtPwd', effectiveLoginPw);

      await Promise.all([
        page.waitForURL(u => u.toString().includes('frm_project.aspx'), { timeout: 25000 }),
        page.click('button.login_btn')
      ]);

      // 2. 프로젝트 목록 로드 대기 후 2026년 소상공인 불공정거래 실태조사[2차] TAPI(selectWork=3) 진입
      await page.waitForFunction(
        () => typeof window.selectWork === 'function' && document.querySelectorAll('#project_list_body tr').length > 0,
        null,
        { timeout: 20000 }
      );

      await Promise.all([
        page.waitForURL(u => u.toString().includes('frm_tapi_greetings.aspx'), { timeout: 25000 }),
        page.evaluate(({ projNo, projWave }) => {
          window.selectWork(projNo, projWave, '3');
        }, { projNo: DAANAL_PROJECT_NO, projWave: DAANAL_PROJECT_WAVE })
      ]);

      // 3. 인사말 화면에서 GPS/IP 로드 및 list_no 자동 할당 대기 (ipify 지연 시 greetingsGet 안전 폴백)
      try {
        await page.waitForFunction(
          () => {
            const listNoEl = document.querySelector('#list_no');
            const startBtn = document.querySelector('#message_2');
            return Boolean(
              listNoEl &&
              String(listNoEl.value || '').trim().length > 0 &&
              startBtn &&
              window.getComputedStyle(startBtn).display !== 'none'
            );
          },
          null,
          { timeout: 9000 }
        );
      } catch (_) {
        logger.warn(`[Daanal #${quotaIndex}] ipify/GPS 응답 지연 감지 ➔ greetingsGet() 수동 폴백 실행`);
        await page.evaluate(() => {
          if (!document.querySelector('#list_no')?.value && typeof window.greetingsGet === 'function') {
            window.greetingsGet();
          }
        });
        await page.waitForFunction(
          () => {
            const listNoEl = document.querySelector('#list_no');
            const startBtn = document.querySelector('#message_2');
            return Boolean(listNoEl && String(listNoEl.value || '').trim().length > 0 && startBtn);
          },
          null,
          { timeout: 12000 }
        );
      }

      const allocatedListNo = await page.evaluate(() => String(document.querySelector('#list_no')?.value || '').trim());
      if (!allocatedListNo) {
        throw new Error('Daanal 응답자 번호(list_no)를 발급받지 못했습니다.');
      }

      // 만약 프로젝트 설정에서 response_info_value == 1(사전 응답자 정보 입력)이 켜진 경우 자동 입력
      await page.evaluate(({ rName, rTel, rComp, rAddr }) => {
        if (String(document.querySelector('#response_info_value')?.value || '0') === '1') {
          const setVal = (sel, val) => {
            const el = document.querySelector(sel);
            if (el) el.value = val;
          };
          setVal('#response_name', rName);
          setVal('#response_tel', rTel);
          setVal('#response_company', rComp);
          setVal('#response_add', rAddr);
        }
      }, {
        rName: String(slotData.ownerName || '').trim(),
        rTel: String(slotData.phone || '').replace(/-/g, '').trim(),
        rComp: String(slotData.companyName || '').trim(),
        rAddr: String(slotData.roadAddress || slotData.emdLocation || '').trim()
      });

      // 4. [설문시작] 클릭 ➔ respondent_new_insert 호출 시점이 서버 설문 시작시각!
      const surveyStartMs = Date.now();
      const expectedScreens = estimateExpectedScreenCount(slotData);
      emitProgress(
        'LOGIN/발번',
        `[${effectiveLoginId}] list_no=${allocatedListNo} 발번 완료 ➔ "${slotData.companyName}" 설문 시작 (목표 소요시간: 약 ${Math.round(targetDurationMs / 1000)}초)`
      );

      await Promise.all([
        page.waitForURL(u => u.toString().includes('frm_interview.aspx'), { timeout: 25000 }),
        page.click('#message_2')
      ]);

      await page.waitForFunction(
        () => {
          const seq = document.querySelector('#question_seq')?.value;
          return Boolean(seq && String(seq).trim().length > 0);
        },
        null,
        { timeout: 20000 }
      );

      // 5. 문항 순차 응답 루프
      let answeredScreens = 0;
      let stuckRetries = 0;
      let lastKey = '';

      for (let iter = 0; iter < 180; iter++) {
        if (isAborted()) {
          throw new Error('사용자에 의해 설문 실행이 안전하게 중지되었습니다.');
        }

        const qState = await page.evaluate(() => {
          const val = (sel) => String(document.querySelector(sel)?.value || '').trim();
          const isVis = (sel) => {
            const el = document.querySelector(sel);
            if (!el) return false;
            const st = window.getComputedStyle(el);
            return st.display !== 'none' && st.visibility !== 'hidden';
          };
          return {
            progressNo: val('#progress_no'),
            questionSeq: Number(val('#question_seq') || 0),
            questionName: val('#question_name'),
            questionChar: Number(val('#question_character') || 0),
            questionStruct: Number(val('#question_structure') || 0),
            noAnswer: Number(val('#no_answer') || 1),
            minAnswer: Number(val('#min_answer') || 0),
            textType: Number(val('#text_type') || 1),
            textLength: Number(val('#text_length') || 0),
            listNo: val('#list_no'),
            listState: Number(val('#list_state') || 0),
            hasNextBtn: isVis('#message_4'),
            hasCompleteBtn: isVis('#message_5'),
            questionTitle: String(document.querySelector('#question')?.innerText || '').trim().slice(0, 120)
          };
        });

        // 종료 화면 (997: NotSubject, 998: QuarterOver, 999: End)
        if (qState.questionSeq >= 997) {
          if (qState.questionSeq === 997) {
            await saveShot('not_subject_997');
            return {
              success: false,
              listNo: allocatedListNo,
              error: `조사 비대상(NotSubject, seq=997) 판정: ${qState.questionTitle}`
            };
          }

          if (qState.questionSeq === 998) {
            // 해당 업종 경기 쿼터가 타 조사원에 의해 방금 마감된 경우 -> 정상 종료 정리 후 quota_over 반환
            logger.warn(`[Daanal 쿼터마감 감지 - ${effectiveLoginId}] "${slotData.companyName}" (${slotData.daanalList1Label} / 9.경기) 실시간 서버 쿼터 만석(seq=998)`);
            const shotUrl = await saveShot('quota_over_998');
            if (qState.hasCompleteBtn) {
              await Promise.all([
                page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 20000 }).catch(e => logger.warn(`[QuarterOver 이동 경고] ${e.message}`)),
                page.click('#message_5')
              ]);
            }
            return {
              success: true,
              quotaOverflow: true,
              status: 'quota_over',
              quotaStatus: 'excluded',
              statusLabel: '쿼터마감(제외)',
              progressLabel: '쿼터마감',
              listNo: allocatedListNo,
              screenshot: shotUrl,
              capturedSteps,
              stepTrace
            };
          }

          // seq === 999 (정상 마지막 End 화면 도달 — 전 문항 응답 서버 저장 완료!)
          if (stopBeforeComplete) {
            const shotUrl = await saveShot('safe_wait_999');
            const elapsedSec = Math.round((Date.now() - surveyStartMs) / 1000);
            emitProgress(
              '조사완료',
              `[${effectiveLoginId}] "${slotData.companyName}" (list_no=${allocatedListNo}) 전 문항 저장 후 완료 직전(End) 안전 대기 (${elapsedSec}초)`,
              { screenshot: shotUrl }
            );
            return {
              success: true,
              status: 'stopped_before_complete',
              quotaStatus: 'pilot_done',
              statusLabel: '완료직전(99%)',
              progressLabel: '99% (완료직전)',
              listNo: allocatedListNo,
              durationSec: elapsedSec,
              screenshot: shotUrl,
              capturedSteps,
              stepTrace
            };
          }

          // 100% 최종 완료 모드: 목표 소요시간(~5분)까지 잔여 시간을 자연스럽게 대기 후 completeInterview() 클릭
          const elapsedNowMs = Date.now() - surveyStartMs;
          const remainWaitMs = Math.max(1500, targetDurationMs - elapsedNowMs);
          if (remainWaitMs > 3000) {
            emitProgress(
              '조사완료',
              `[${effectiveLoginId}] "${slotData.companyName}" (list_no=${allocatedListNo}) 전 문항 입력 완료 ➔ 목표 입력시간(${Math.round(targetDurationMs / 1000)}초) 맞춤 대기 중 (잔여 ${Math.round(remainWaitMs / 1000)}초)...`
            );
            let leftMs = remainWaitMs;
            while (leftMs > 0) {
              const chunk = Math.min(15000, leftMs);
              await abortableSleep(chunk, isAborted);
              leftMs -= chunk;
              if (leftMs >= 10000) {
                const curElapsedSec = Math.round((Date.now() - surveyStartMs) / 1000);
                emitProgress(
                  '조사완료',
                  `[${effectiveLoginId}] "${slotData.companyName}" 완료 제출 대기 중... (경과 ${curElapsedSec}초 / 목표 ${Math.round(targetDurationMs / 1000)}초)`
                );
              }
            }
          } else {
            await abortableSleep(remainWaitMs, isAborted);
          }

          // 만약 프로젝트 설정에서 response_info_value == 2(종료 시 응답자 정보 입력)가 켜진 경우 자동 입력
          const toKstLocalIso = (epochMs) => {
            const kst = new Date(epochMs + 9 * 3600 * 1000);
            return kst.toISOString().slice(0, 16);
          };
          const respInfoMode = await page.evaluate(({ rName, rTel, rComp, rAddr, tStart, tEnd }) => {
            const mode = String(document.querySelector('#response_info_value')?.value || '0');
            if (mode === '2') {
              const setVal = (sel, val) => {
                const el = document.querySelector(sel);
                if (el) el.value = val;
              };
              setVal('#response_name', rName);
              setVal('#response_tel', rTel);
              setVal('#response_company', rComp);
              setVal('#response_add', rAddr);
              setVal('#response_start_time', tStart);
              setVal('#response_end_time', tEnd);
            }
            return mode;
          }, {
            rName: String(slotData.ownerName || '').trim(),
            rTel: String(slotData.phone || '').replace(/-/g, '').trim(),
            rComp: String(slotData.companyName || '').trim(),
            rAddr: String(slotData.roadAddress || slotData.emdLocation || '').trim(),
            tStart: toKstLocalIso(surveyStartMs),
            tEnd: toKstLocalIso(Date.now())
          });

          const endShotUrl = await saveShot('end_before_submit_999');
          if (respInfoMode === '2') {
            await page.click('#message_5');
            await abortableSleep(600, isAborted);
          } else {
            await Promise.all([
              page.waitForURL(u => {
                const s = u.toString();
                return s.includes('frm_project.aspx') || s.includes('completed.aspx');
              }, { timeout: 25000 }).catch(err => logger.warn(`[Daanal 완료 리다이렉트 대기 경고] ${err.message}`)),
              page.click('#message_5')
            ]);
          }

          const finalDurationSec = Math.round((Date.now() - surveyStartMs) / 1000);
          const doneShotUrl = await saveShot('completed_100');
          emitProgress(
            '조사완료',
            `✅ [${effectiveLoginId}] "${slotData.companyName}" (list_no=${allocatedListNo}) 최종 완료 제출 성공! (소요시간: ${Math.floor(finalDurationSec / 60)}분 ${finalDurationSec % 60}초)`,
            { screenshot: doneShotUrl || endShotUrl }
          );

          return {
            success: true,
            status: 'completed',
            quotaStatus: 'completed',
            statusLabel: '완료(100%)',
            progressLabel: '100%',
            listNo: allocatedListNo,
            durationSec: finalDurationSec,
            screenshot: doneShotUrl || endShotUrl,
            capturedSteps,
            stepTrace
          };
        }

        // 동일 문항 정체 감지
        const stateKey = `${qState.progressNo}:${qState.questionSeq}:${qState.questionName}`;
        if (stateKey === lastKey) {
          stuckRetries += 1;
          if (stuckRetries > 2) {
            await saveShot(`error_stuck_${qState.questionName}`);
            const lastAlert = dialogMessages[dialogMessages.length - 1] || '원인 미상 검증 차단';
            throw new Error(`문항 [${qState.questionName}] 진행 차단 (Alert: ${lastAlert})`);
          }
        } else {
          stuckRetries = 0;
          lastKey = stateKey;
        }

        // 현재 문항의 응답값 계산
        const answerSpec = resolveDaanalQuestionAnswer(qState, slotData);
        const timelineStep = mapTimelineStepFromQuestion(qState.questionName);

        // DOM 응답 주입 (단일 객체 파라미터 엄수 + 네이티브 클릭 및 이벤트 발생)
        const injectRes = await page.evaluate(({ spec }) => {
          const triggerInputEvents = (el) => {
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('keyup', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof el.onkeyup === 'function') {
              try { el.onkeyup(); } catch (_) {}
            }
          };

          if (spec.kind === 'radio') {
            const targetId = `0_0_${spec.code}_`;
            const radio = document.getElementById(targetId);
            if (!radio) {
              return { ok: false, reason: `라디오 버튼을 찾을 수 없음 (#${targetId})` };
            }
            radio.click();
            radio.checked = true;
            if (typeof window.$ === 'function') {
              window.$(radio).prop('checked', true).trigger('change');
            }
            return { ok: true };
          }

          if (spec.kind === 'checkbox') {
            const targetIds = new Set(spec.codes.map(c => `0_0_${c}_`));
            // 기존 선택 해제
            const allChecked = Array.from(document.querySelectorAll('input[name="result_value_1"]:checked'));
            for (const chk of allChecked) {
              if (!targetIds.has(chk.id) && !chk.disabled) {
                chk.click();
                chk.checked = false;
              }
            }
            for (const code of spec.codes) {
              const targetId = `0_0_${code}_`;
              const chk = document.getElementById(targetId);
              if (!chk) {
                return { ok: false, reason: `체크박스를 찾을 수 없음 (#${targetId})` };
              }
              if (!chk.checked) {
                chk.click();
              }
              chk.checked = true;
              if (typeof window.$ === 'function') {
                window.$(chk).prop('checked', true).trigger('change');
              }
            }
            return { ok: true };
          }

          if (spec.kind === 'number') {
            const numInput = document.getElementById('0_0_');
            if (!numInput) {
              return { ok: false, reason: '숫자 입력칸(#0_0_)을 찾을 수 없음' };
            }
            if (numInput.disabled) numInput.disabled = false;
            numInput.focus();
            numInput.value = String(spec.value);
            triggerInputEvents(numInput);
            return { ok: true };
          }

          if (spec.kind === 'matrix_number') {
            for (const [rowKey, val] of Object.entries(spec.values || {})) {
              const cellId = `${rowKey}_0_`;
              const cellInput = document.getElementById(cellId);
              if (!cellInput) {
                return { ok: false, reason: `복합 숫자 입력칸(#${cellId})을 찾을 수 없음` };
              }
              if (cellInput.disabled) cellInput.disabled = false;
              cellInput.focus();
              cellInput.value = String(val);
              triggerInputEvents(cellInput);
            }
            return { ok: true };
          }

          if (spec.kind === 'text') {
            const txtInput = document.getElementById('0_0_0_1_') || document.querySelector('[name="result_value_1"]');
            if (!txtInput) {
              return { ok: false, reason: '텍스트 입력칸(#0_0_0_1_)을 찾을 수 없음' };
            }
            if (txtInput.disabled) txtInput.disabled = false;
            txtInput.focus();
            txtInput.value = String(spec.value);
            triggerInputEvents(txtInput);
            return { ok: true };
          }

          return { ok: false, reason: `알 수 없는 입력 타입: ${spec.kind}` };
        }, { spec: answerSpec });

        if (!injectRes?.ok) {
          await saveShot(`inject_fail_${qState.questionName}`);
          throw new Error(`[${qState.questionName}] 응답 주입 실패: ${injectRes?.reason || 'unknown'}`);
        }

        // 문항별 자연 응답 딜레이 (전체 목표 시간의 ~86%를 활성 문항들에 유기적으로 분배)
        if (targetDurationMs > 0) {
          const elapsedSoFar = Date.now() - surveyStartMs;
          const questionPhaseBudgetMs = Math.max(0, targetDurationMs * 0.86 - elapsedSoFar);
          const screensLeft = Math.max(2, expectedScreens - answeredScreens);
          const baseStepMs = questionPhaseBudgetMs / screensLeft;
          const weight = questionWeightFactor(qState.questionName, answerSpec);
          const stepHash = deterministicHash(`${allocatedListNo}_${qState.questionName}_${iter}`);
          const jitterFactor = 0.82 + ((stepHash % 37) / 100); // 0.82 ~ 1.18
          const waitStepMs = Math.min(18000, Math.max(800, Math.round(baseStepMs * weight * jitterFactor)));
          await abortableSleep(waitStepMs, isAborted);
        } else {
          await abortableSleep(220, isAborted);
        }

        // 주요 관문 스크린샷 기록 (과도한 디스크 I/O 방지를 위해 핵심 문항만 캡처)
        if (
          qState.questionName === 'list2' ||
          qState.questionName === 'A1_8' ||
          qState.questionName === 'D1' ||
          qState.questionName === 'E3' ||
          qState.questionName === 'E4_6'
        ) {
          await saveShot(`step_${qState.questionName}`);
        }

        // [다음] 버튼(#message_4) 클릭
        const alertsBefore = dialogMessages.length;
        await page.click('#message_4');

        // AJAX 동기 전환 완료 후 짧은 안정화 대기
        await abortableSleep(180, isAborted);

        if (dialogMessages.length > alertsBefore) {
          const latestAlert = dialogMessages[dialogMessages.length - 1];
          logger.warn(`[Daanal 문항 알림 - ${qState.questionName}] ${latestAlert}`);
        } else {
          answeredScreens += 1;
          stepTrace.push({
            progressNo: qState.progressNo,
            seq: qState.questionSeq,
            question: qState.questionName,
            answer: answerSpec.summary
          });
          if (answeredScreens === 1 || answeredScreens % 5 === 0 || qState.questionName === 'E4_6') {
            const curSec = Math.round((Date.now() - surveyStartMs) / 1000);
            emitProgress(
              timelineStep,
              `[${effectiveLoginId} · list_no=${allocatedListNo}] ${qState.questionName} → ${answerSpec.summary} (${answeredScreens}문항 완료 · 경과 ${curSec}초)`
            );
          }
        }
      }

      throw new Error('최대 문항 반복 횟수(180회)를 초과하여 안전 중단되었습니다.');
    } finally {
      if (context) {
        await context.close().catch(e => logger.warn(`[Daanal Context 종료 경고] ${e.message}`));
      }
      await browser.close().catch(e => logger.warn(`[Daanal Browser 종료 경고] ${e.message}`));
    }
  };

  // 상위 호출자가 이미 디바이스 컨텍스트를 설정했으면 그대로 실행, 아니면 응답자 고유 시드+소재지(구리/의정부/남양주)로 설정
  if (getCurrentSurveyDeviceContext()) {
    return executeCore();
  }
  return runWithSurveyDeviceContext({
    campaignId: campaign?.id || `daanal_${effectiveLoginId}`,
    surveyType: 'daanal_unfair_trade',
    respondentSeed: `${slotData.bizNumber || ''}_${slotData.globalSeq || slotData.seq || quotaIndex}`,
    regionHint: slotData.emdLocation || slotData.cityName || '경기도 구리시'
  }, executeCore);
}
