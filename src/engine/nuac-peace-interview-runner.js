/**
 * 평화통일 100만 국민인터뷰 (민주평화통일자문회의 · Google Forms) 자동 입력 러너
 *
 * - 대상 폼: https://docs.google.com/forms/d/e/1FAIpQLSfnbqrZJtyrEwcgCBctj095nYaZ3mD7AdhvF7eIDVdMVJpExw/viewform
 * - 원천 시트: https://docs.google.com/spreadsheets/d/1lzdEV1vurjaOq25simHguvJ8wDKyB0VZQak1F32uCx8/edit?gid=977682730
 * - 7단계 Google Forms 화면(안내 → 기본정보 → 이야기 나누기 3문항 → 개인정보 동의 → 소속지역회의 → 소속협의회 → 자문위원 성함 & 제출)을
 *   Playwright Headless로 정석 DOM 조작(드롭다운/텍스트/라디오/분기 검증)하며 완주합니다.
 * - stopBeforeComplete=true 시 최종 '제출' 버튼 직전에서 안전 대기(Dry-Run 검증),
 *   stopBeforeComplete=false 시 실제 '제출' 클릭 후 접수 완료 화면('응답이 기록되었습니다')을 실측 검증합니다.
 */
import fs from 'fs';
import path from 'path';
import { launchChromium } from '../utils/chromium-launcher.js';

export const NUAC_PEACE_FORM_URL =
  'https://docs.google.com/forms/d/e/1FAIpQLSfnbqrZJtyrEwcgCBctj095nYaZ3mD7AdhvF7eIDVdMVJpExw/viewform';
export const NUAC_PEACE_SHEET_ID = '1lzdEV1vurjaOq25simHguvJ8wDKyB0VZQak1F32uCx8';
export const NUAC_PEACE_SHEET_GID = '977682730';
export const NUAC_PEACE_SHEET_URL =
  `https://docs.google.com/spreadsheets/d/${NUAC_PEACE_SHEET_ID}/edit?gid=${NUAC_PEACE_SHEET_GID}#gid=${NUAC_PEACE_SHEET_GID}`;

export const DEFAULT_NUAC_PEACE_POLICY = {
  stopBeforeComplete: false,
  privacyConsent: '예',
  interSurveyDelayMinSec: 1,
  interSurveyDelayMaxSec: 2,
  advisorRegion: '서울',
  advisorCouncil: '강북구',
  advisorName: '변현주'
};

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function checkAborted(abortSignal) {
  if (abortSignal?.aborted) {
    const err = new Error('사용자 중지 요청으로 작업을 안전하게 중단했습니다.');
    err.isAborted = true;
    throw err;
  }
}

function normalizeFormUrl(rawUrl) {
  const base = String(rawUrl || NUAC_PEACE_FORM_URL).trim();
  try {
    const u = new URL(base);
    u.searchParams.delete('fbzx');
    return u.toString();
  } catch {
    return NUAC_PEACE_FORM_URL;
  }
}

export function normalizeGenderOption(raw) {
  const s = String(raw || '').trim();
  if (s === '남' || s === '남성' || s === 'M' || s === '1') return '남성';
  if (s === '여' || s === '여성' || s === 'F' || s === '2') return '여성';
  return '무응답';
}

export function normalizeRegionOption(raw) {
  const s = String(raw || '').trim();
  if (!s || s === '서울' || s.startsWith('서울')) return '서울';
  if (s.includes('경기') || s.includes('인천')) return '경기·인천';
  if (s.includes('충청') || s.includes('대전') || s.includes('세종') || s.includes('충북') || s.includes('충남')) {
    return '충청(대전, 세종, 충북, 충남)';
  }
  if (s.includes('전라') || s.includes('전남') || s.includes('광주') || s.includes('전북')) {
    return '전라(전남광주, 전북)';
  }
  if (s.includes('경상') || s.includes('부산') || s.includes('대구') || s.includes('울산') || s.includes('경북') || s.includes('경남')) {
    return '경상(부산, 대구, 울산, 경북, 경남)';
  }
  if (s.includes('강원')) return '강원';
  if (s.includes('제주')) return '제주';
  return s;
}

export function normalizeAgeOption(raw) {
  const s = String(raw || '').trim();
  if (s === '70대' || s.includes('70대')) return '70대이상';
  if (['10대', '20대', '30대', '40대', '50대', '60대', '70대이상'].includes(s)) return s;
  return s;
}

/**
 * RFC4180 호환 CSV 파서 (따옴표 내 쉼표·줄바꿈 지원)
 */
export function parseCsvText(csvText) {
  const rows = [];
  let row = [];
  let cell = '';
  let inQuotes = false;
  const text = String(csvText || '').replace(/^\uFEFF/, '');

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          cell += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }
  return rows;
}

/**
 * 구글 시트 CSV 실시간 동기화 (기존 완료 상태 보존)
 */
export async function fetchNuacPeaceSheetRows({
  sheetId = NUAC_PEACE_SHEET_ID,
  gid = NUAC_PEACE_SHEET_GID,
  existingRows = []
} = {}) {
  const csvUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=csv&gid=${gid}`;
  const resp = await fetch(csvUrl, { redirect: 'follow' });
  if (!resp.ok) {
    throw new Error(`구글 시트 CSV 다운로드 실패 (HTTP ${resp.status})`);
  }
  const csvText = await resp.text();
  const parsed = parseCsvText(csvText);

  let advisorRegion = DEFAULT_NUAC_PEACE_POLICY.advisorRegion;
  let advisorCouncil = DEFAULT_NUAC_PEACE_POLICY.advisorCouncil;
  let advisorName = DEFAULT_NUAC_PEACE_POLICY.advisorName;
  let formUrl = NUAC_PEACE_FORM_URL;

  for (const r of parsed) {
    const joined = r.map(c => String(c || '').trim()).filter(Boolean).join(' ');
    if (joined.includes('소속지역회의') && joined.includes('/')) {
      advisorRegion = joined.split('/').slice(1).join('/').trim() || advisorRegion;
    } else if (joined.includes('소속협의회') && joined.includes('/')) {
      advisorCouncil = joined.split('/').slice(1).join('/').trim() || advisorCouncil;
    } else if ((joined.includes('자문의원') || joined.includes('자문위원')) && joined.includes('/')) {
      advisorName = joined.split('/').slice(1).join('/').trim() || advisorName;
    } else if (joined.includes('docs.google.com/forms')) {
      const m = joined.match(/https:\/\/docs\.google\.com\/forms\/[^\s]+/);
      if (m) formUrl = m[0];
    }
  }

  const prevMap = new Map(
    (Array.isArray(existingRows) ? existingRows : []).map(r => [String(r.uid || `nuac_${String(r.seq || r.index).padStart(3, '0')}`), r])
  );

  const items = [];
  for (const r of parsed) {
    const numStr = String(r[0] || '').trim();
    if (!/^\d+$/.test(numStr)) continue;
    const seq = Number(numStr);
    const uid = `nuac_${String(seq).padStart(3, '0')}`;
    const prev = prevMap.get(uid);
    const region = normalizeRegionOption(r[1] || '서울');
    const ageGroup = normalizeAgeOption(r[2] || '');
    const genderRaw = String(r[3] || '').trim();
    const gender = normalizeGenderOption(genderRaw);
    const q1 = String(r[4] || '').trim();
    const q2 = String(r[5] || '').trim();
    const q3 = String(r[6] || '').trim();

    const isCompleted = Boolean(prev?.surveyCompleted || prev?.quotaStatus === 'completed');
    const isPilotDone = !isCompleted && Boolean(prev?.quotaStatus === 'pilot_done');

    items.push({
      index: seq,
      seq,
      uid,
      respondentName: `응답자 #${String(seq).padStart(2, '0')} (${region}·${ageGroup}·${genderRaw || gender})`,
      region,
      ageGroup,
      genderRaw,
      gender,
      q1,
      q2,
      q3,
      privacyConsent: prev?.privacyConsent || DEFAULT_NUAC_PEACE_POLICY.privacyConsent,
      advisorRegion,
      advisorCouncil,
      advisorName,
      surveyUrl: formUrl,
      quotaStatus: isCompleted ? 'completed' : (isPilotDone ? 'pilot_done' : 'ready'),
      status: isCompleted ? (prev?.status || '제출완료(100%)') : (isPilotDone ? (prev?.status || '검증대기(Dry-Run)') : '대기중'),
      progress: isCompleted ? '100%' : (isPilotDone ? '99% (제출직전)' : '0%'),
      surveyCompleted: isCompleted,
      durationSec: prev?.durationSec ?? null,
      completedAt: prev?.completedAt || null,
      pilotAt: prev?.pilotAt || null
    });
  }

  return {
    items,
    advisorMeta: { region: advisorRegion, council: advisorCouncil, name: advisorName },
    formUrl
  };
}

/**
 * Google Forms 커스텀 드롭다운(div[role="listbox"]) 정밀 선택 헬퍼
 */
async function selectGoogleFormDropdown(page, listboxLocator, targetValue, labelForLog) {
  await listboxLocator.scrollIntoViewIfNeeded();
  await listboxLocator.click();
  await sleep(220);

  // Google Forms 팝업 메뉴의 선택 가능한 option 탐색 (data-value 정확 일치 우선)
  const popupOption = page
    .locator(`div.OA0qNb div[role="option"][data-value="${targetValue}"]`)
    .first();

  let clicked = false;
  if ((await popupOption.count()) > 0 && (await popupOption.isVisible())) {
    await popupOption.click();
    clicked = true;
  } else {
    // 폴백: 현재 보이는 div[role="option"] 중 data-value 또는 텍스트 정확 일치 항목 클릭
    const visibleOptions = page.locator('div[role="option"]');
    const total = await visibleOptions.count();
    for (let i = 0; i < total; i++) {
      const opt = visibleOptions.nth(i);
      const isVis = await opt.isVisible();
      if (!isVis) continue;
      const dv = (await opt.getAttribute('data-value')) || '';
      const txt = ((await opt.innerText()) || '').trim();
      if (dv === targetValue || txt === targetValue) {
        await opt.click();
        clicked = true;
        break;
      }
    }
  }

  if (!clicked) {
    throw new Error(`[드롭다운 선택 실패] ${labelForLog}에서 "${targetValue}" 옵션을 찾지 못했습니다.`);
  }
  await sleep(220);

  // 선택 반영 검증
  const selectedText = ((await listboxLocator.innerText()) || '').trim();
  if (!selectedText.includes(targetValue)) {
    throw new Error(`[드롭다운 검증 실패] ${labelForLog} 선택 결과 불일치 (기대="${targetValue}", 실제="${selectedText}")`);
  }
}

/**
 * Google Forms '다음' 버튼 클릭 및 섹션 전환 대기
 */
async function clickNextButton(page, expectedNextHeadingSubstring = '') {
  const prevMarker = await page.evaluate(() => {
    const h = document.querySelector('[role="heading"]');
    const form = document.querySelector('form');
    return `${h ? h.textContent : ''}|${form ? form.getAttribute('data-first-entry') : ''}`;
  });

  const nextBtn = page.locator('div[role="button"]').filter({ hasText: /^(다음|Next)$/ }).first();
  await nextBtn.waitFor({ state: 'visible', timeout: 10000 });
  await nextBtn.scrollIntoViewIfNeeded();
  await nextBtn.click();

  await page.waitForFunction(
    ({ prev, expected }) => {
      const alerts = Array.from(document.querySelectorAll('[role="alert"]'))
        .map(el => (el.textContent || '').trim())
        .filter(Boolean);
      if (alerts.some(t => t.includes('필수 질문') || t.includes('This is a required question'))) {
        return true;
      }
      const bodyText = document.body ? document.body.innerText : '';
      if (expected && bodyText.includes(expected)) return true;
      const h = document.querySelector('[role="heading"]');
      const form = document.querySelector('form');
      const cur = `${h ? h.textContent : ''}|${form ? form.getAttribute('data-first-entry') : ''}`;
      return cur !== prev;
    },
    { prev: prevMarker, expected: expectedNextHeadingSubstring },
    { timeout: 12000 }
  );

  await sleep(200);

  // 필수 누락 등 Validation Alert 체크
  const alertText = await page.evaluate(() => {
    const alerts = Array.from(document.querySelectorAll('[role="alert"]'))
      .map(el => (el.textContent || '').trim())
      .filter(t => t && (t.includes('필수') || t.includes('required') || t.includes('올바른')));
    return alerts.join(' / ');
  });
  if (alertText) {
    throw new Error(`[구글 폼 유효성 오류] ${alertText}`);
  }
}

/**
 * 평화통일 100만 국민인터뷰 단건 실행 러너
 */
export async function runNuacPeaceInterviewSurvey({
  slotData = {},
  policy = {},
  stopBeforeComplete,
  headless = true,
  abortSignal = null,
  reportDir = '',
  emitLog = () => {},
  onProgress = () => {}
} = {}) {
  const startedAt = Date.now();
  const mergedPolicy = {
    ...DEFAULT_NUAC_PEACE_POLICY,
    ...(policy || {})
  };
  const isDryRun = (stopBeforeComplete !== undefined)
    ? Boolean(stopBeforeComplete)
    : Boolean(mergedPolicy.stopBeforeComplete);

  const formUrl = normalizeFormUrl(slotData.surveyUrl || mergedPolicy.formUrl || NUAC_PEACE_FORM_URL);
  const regionVal = normalizeRegionOption(slotData.region || '서울');
  const genderVal = normalizeGenderOption(slotData.gender || slotData.genderRaw || '');
  const ageVal = normalizeAgeOption(slotData.ageGroup || '');
  const q1Text = String(slotData.q1 || '').trim();
  const q2Text = String(slotData.q2 || '').trim();
  const q3Text = String(slotData.q3 || '').trim();
  const consentVal = String(mergedPolicy.privacyConsent ?? slotData.privacyConsent ?? '예').trim();
  const advisorRegionVal = String(mergedPolicy.advisorRegion || slotData.advisorRegion || '서울').trim();
  const advisorCouncilVal = String(mergedPolicy.advisorCouncil || slotData.advisorCouncil || '강북구').trim();
  const advisorNameVal = String(mergedPolicy.advisorName || slotData.advisorName || '변현주').trim();

  if (!regionVal || !genderVal || !ageVal) {
    return {
      success: false,
      completed: false,
      error: `필수 기본정보 누락 (지역="${regionVal}", 성별="${genderVal}", 연령대="${ageVal}")`
    };
  }

  if (reportDir) {
    fs.mkdirSync(reportDir, { recursive: true });
  }

  const capturedSteps = [];
  const captureStep = async (page, filename, label) => {
    if (!reportDir) return;
    const outPath = path.join(reportDir, filename);
    await page.screenshot({ path: outPath, fullPage: true });
    capturedSteps.push({ step: label, file: filename, path: outPath });
  };

  let browser = null;
  try {
    checkAborted(abortSignal);
    onProgress({ step: 'INTRO', percent: 5, message: '구글 폼 접속 중...' });
    emitLog(`#${slotData.seq || slotData.index || 1} (${regionVal}·${ageVal}·${genderVal}) 구글 폼 접속 시작 (${isDryRun ? 'Dry-Run 제출직전 대기' : '100% 최종 제출'})`);

    browser = await launchChromium({
      headless: Boolean(headless),
      surveyType: 'nuac_peace_interview',
      surveyDeviceSeed: `nuac_${slotData.uid || slotData.seq || Date.now()}`,
      regionHint: regionVal
    });

    const context = await browser.newContext({
      locale: 'ko-KR',
      timezoneId: 'Asia/Seoul',
      viewport: { width: 1280, height: 900 }
    });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);

    // ── [STEP 1 / 화면 0] 안내 화면 ──
    await page.goto(formUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
    await page.waitForSelector('form#mG61Hd', { timeout: 15000 });
    checkAborted(abortSignal);

    const pageTitle = await page.title();
    emitLog(`[1/7 안내화면] 페이지 로드 완료: "${pageTitle}"`);
    await clickNextButton(page, '기본 정보');

    // ── [STEP 2 / 화면 1] 1. (인터뷰 답변자) 기본 정보 (필수 3개 드롭다운) ──
    checkAborted(abortSignal);
    onProgress({ step: 'BASIC', percent: 22, message: `기본 정보 입력 (${regionVal} · ${genderVal} · ${ageVal})` });
    const basicListboxes = page.locator('div[role="listitem"] div[role="listbox"]');
    await basicListboxes.first().waitFor({ state: 'visible', timeout: 10000 });
    const lbCount = await basicListboxes.count();
    if (lbCount < 3) {
      throw new Error(`[기본 정보 화면 오류] 드롭다운 3개를 기대했으나 ${lbCount}개만 감지됨`);
    }

    await selectGoogleFormDropdown(page, basicListboxes.nth(0), regionVal, '거주 지역');
    await selectGoogleFormDropdown(page, basicListboxes.nth(1), genderVal, '성별');
    await selectGoogleFormDropdown(page, basicListboxes.nth(2), ageVal, '연령대');
    emitLog(`[2/7 기본정보] 지역="${regionVal}", 성별="${genderVal}", 연령대="${ageVal}" 선택 완료`);
    await captureStep(page, 'step2_basic.png', 'BASIC');
    await clickNextButton(page, '이야기 나누기');

    // ── [STEP 3 / 화면 2] 2. 이야기 나누기 (주관식 3문항 textarea) ──
    checkAborted(abortSignal);
    onProgress({ step: 'STORY', percent: 45, message: '주관식 질문 1·2·3 원문 입력 중...' });
    const textareas = page.locator('div[role="listitem"] textarea');
    await textareas.first().waitFor({ state: 'visible', timeout: 10000 });
    const taCount = await textareas.count();
    if (taCount < 3) {
      throw new Error(`[이야기 나누기 화면 오류] textarea 3개를 기대했으나 ${taCount}개만 감지됨`);
    }

    if (q1Text) await textareas.nth(0).fill(q1Text);
    if (q2Text) await textareas.nth(1).fill(q2Text);
    if (q3Text) await textareas.nth(2).fill(q3Text);
    emitLog(`[3/7 이야기나누기] 질문1(${q1Text.length}자), 질문2(${q2Text.length}자), 질문3(${q3Text.length}자) 입력 완료`);
    await captureStep(page, 'step3_story.png', 'STORY');
    await clickNextButton(page, '개인정보 수집');

    // ── [STEP 4 / 화면 3] 3. 개인정보 수집·이용 동의 ──
    checkAborted(abortSignal);
    onProgress({ step: 'PRIVACY', percent: 62, message: `개인정보 수집·이용 동의: ${consentVal}` });
    if (consentVal === '예' || consentVal === '아니오') {
      const radio = page.locator(`div[role="radio"][data-value="${consentVal}"]`).first();
      await radio.waitFor({ state: 'visible', timeout: 10000 });
      await radio.click();
      await sleep(150);
      const checked = await radio.getAttribute('aria-checked');
      if (checked !== 'true') {
        throw new Error(`[개인정보 동의 검증 실패] "${consentVal}" 라디오 선택 미반영`);
      }
      emitLog(`[4/7 개인정보동의] "${consentVal}" 선택 완료`);
    } else {
      emitLog('[4/7 개인정보동의] 미선택(건너뛰기)');
    }
    await clickNextButton(page, '소속 지역회의');

    // ── [STEP 5 / 화면 4] 4. 자문위원 소속 지역회의 ──
    checkAborted(abortSignal);
    onProgress({ step: 'REGION', percent: 75, message: `소속 지역회의 선택 (${advisorRegionVal})` });
    const regionListbox = page.locator('div[role="listitem"] div[role="listbox"]').first();
    await regionListbox.waitFor({ state: 'visible', timeout: 10000 });
    await selectGoogleFormDropdown(page, regionListbox, advisorRegionVal, '소속 지역회의');
    emitLog(`[5/7 소속지역회의] "${advisorRegionVal}" 선택 완료`);

    // 세종·이북5도는 협의회 섹션 없이 바로 성함 화면으로 직행, 나머지는 지역회의 섹션으로 이동
    const skipsCouncil = (advisorRegionVal === '세종' || advisorRegionVal === '이북5도');
    await clickNextButton(page, skipsCouncil ? '성함을 기재해주세요' : '소속협의회');

    // ── [STEP 6 / 화면 5] 소속협의회 (서울지역회의 → 강북구 등) ──
    if (!skipsCouncil) {
      checkAborted(abortSignal);
      onProgress({ step: 'COUNCIL', percent: 86, message: `소속협의회 선택 (${advisorCouncilVal})` });
      const councilListbox = page.locator('div[role="listitem"] div[role="listbox"]').first();
      await councilListbox.waitFor({ state: 'visible', timeout: 10000 });
      await selectGoogleFormDropdown(page, councilListbox, advisorCouncilVal, `${advisorRegionVal} 소속협의회`);
      emitLog(`[6/7 소속협의회] "${advisorRegionVal} / ${advisorCouncilVal}" 선택 완료`);
      await clickNextButton(page, '성함을 기재해주세요');
    }

    // ── [STEP 7 / 화면 6] 자문위원 성함 입력 & 제출(또는 Dry-Run 대기) ──
    checkAborted(abortSignal);
    onProgress({ step: 'SUBMIT', percent: 94, message: `자문위원 성함("${advisorNameVal}") 입력 중...` });
    const nameInput = page.locator('div[role="listitem"] input[type="text"]').first();
    await nameInput.waitFor({ state: 'visible', timeout: 10000 });
    await nameInput.fill(advisorNameVal);
    await sleep(150);

    const submitBtn = page.locator('div[role="button"]').filter({ hasText: /^(제출|Submit)$/ }).first();
    await submitBtn.waitFor({ state: 'visible', timeout: 10000 });
    await captureStep(page, 'step7_before_submit.png', 'BEFORE_SUBMIT');

    if (isDryRun) {
      const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
      emitLog(`[7/7 Dry-Run 안전대기] 자문위원 "${advisorNameVal}" 입력 및 최종 '제출' 버튼 확인 완료 (미제출 정지 · ${elapsedSec}초)`);
      onProgress({ step: 'SUBMIT', percent: 99, message: 'Dry-Run 검증 완료 (제출 직전 대기)' });
      return {
        success: true,
        completed: false,
        dryRun: true,
        elapsedSec,
        elapsedLabel: `${elapsedSec}초`,
        capturedSteps,
        submittedAnswers: {
          region: regionVal,
          gender: genderVal,
          ageGroup: ageVal,
          q1: q1Text,
          q2: q2Text,
          q3: q3Text,
          privacyConsent: consentVal,
          advisorRegion: advisorRegionVal,
          advisorCouncil: skipsCouncil ? '' : advisorCouncilVal,
          advisorName: advisorNameVal
        }
      };
    }

    // 실제 최종 제출 클릭 및 접수 완료 페이지 검증
    await submitBtn.scrollIntoViewIfNeeded();
    await submitBtn.click();

    await page.waitForFunction(
      () => {
        const href = window.location.href || '';
        const text = document.body ? document.body.innerText : '';
        return (
          href.includes('/formResponse') ||
          text.includes('응답이 기록되었습니다') ||
          text.includes('다른 응답 제출') ||
          text.includes('Your response has been recorded')
        );
      },
      null,
      { timeout: 15000 }
    );
    await sleep(200);
    await captureStep(page, 'step7_submitted.png', 'SUBMITTED');

    const confirmSnippet = await page.evaluate(() => {
      const text = (document.body ? document.body.innerText : '').replace(/\s+/g, ' ').trim();
      return text.slice(0, 140);
    });
    const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    emitLog(`[7/7 최종 제출 완료] 구글 폼 정상 접수 확인 (${elapsedSec}초 · "${confirmSnippet.slice(0, 60)}")`);
    onProgress({ step: 'SUBMIT', percent: 100, message: '구글 폼 최종 제출 완료 (100%)' });

    return {
      success: true,
      completed: true,
      dryRun: false,
      elapsedSec,
      elapsedLabel: `${elapsedSec}초`,
      confirmText: confirmSnippet,
      capturedSteps,
      submittedAnswers: {
        region: regionVal,
        gender: genderVal,
        ageGroup: ageVal,
        q1: q1Text,
        q2: q2Text,
        q3: q3Text,
        privacyConsent: consentVal,
        advisorRegion: advisorRegionVal,
        advisorCouncil: skipsCouncil ? '' : advisorCouncilVal,
        advisorName: advisorNameVal
      }
    };
  } catch (err) {
    const elapsedSec = Math.max(1, Math.round((Date.now() - startedAt) / 1000));
    emitLog(`[오류] ${err.message}`, 'warn');
    return {
      success: false,
      completed: false,
      aborted: Boolean(err.isAborted),
      elapsedSec,
      error: err.message,
      capturedSteps
    };
  } finally {
    if (browser) {
      await browser.close().catch(closeErr => {
        emitLog(`[브라우저 종료 경고] ${closeErr.message}`, 'warn');
      });
    }
  }
}
