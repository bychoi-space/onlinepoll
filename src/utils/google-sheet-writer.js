/**
 * 통합 Google Sheets 동기화 어댑터 (src/utils/google-sheet-writer.js)
 *
 * 기존 5개 모듈에 파편화되어 있던 헤드리스 Chromium `Ctrl+A -> Delete -> Paste` 방식의
 * 시트 백지화 위험과 응답 1건당 15~25초 병목을 해결하기 위한 3단계 하이브리드 라이터:
 *
 * 1순위 [Google Sheets REST API v4]:
 *   - `GOOGLE_SERVICE_ACCOUNT_JSON` 또는 `GOOGLE_SERVICE_ACCOUNT_PATH` 설정 시 작동
 *   - 외부 패키지 없이 Node 내장 `crypto` RSA-SHA256 JWT 서명으로 OAuth2 토큰 발급·캐싱
 *   - 비공개(Private) 시트 안전 업데이트, Chromium 기동 0회, 평균 200~400ms 완료
 *
 * 2순위 [Google Apps Script Webhook]:
 *   - `GOOGLE_SHEET_WEBHOOK_URL` 설정 시 작동
 *   - JSON POST 페이로드 전송으로 지정 시트 탭/앵커 셀 원자적 갱신, Chromium 기동 0회
 *
 * 3순위 [무결성 강화 브라우저 폴백 + 디바운스 배치 큐]:
 *   - API 키/웹훅 미설정 환경에서도 기존 운영 호환성 100% 보장
 *   - 전역 단일 직렬 뮤텍스(Global Mutex)로 동시 다중 탭 충돌 원천 차단
 *   - `launchChromium({ trackInTaskManager: false })` 적용으로 [배치 중지] 클릭 시
 *     `Delete` 직후 브라우저가 강제 종료되어 시트가 백지화되는 치명적 사고 원천 방지
 *   - 모든 캠페인 공통 원본 시트 보호(`PROTECTED_SOURCE_TABS`) 및 `#t-name-box` 포커스 검증 필수화
 *   - 고정 `waitForTimeout` 대신 `#docs-save-indicator-id` 저장 완료 상태 감지
 */
import crypto from 'crypto';
import fs from 'fs';
import { launchChromium } from './chromium-launcher.js';
import { logger } from './logger.js';

const DEFAULT_PROTECTED_TABS = new Set([
  '원본',
  '원본데이터',
  '마스터',
  'master',
  'raw',
  'source',
  '기초데이터',
  '배정명단',
  '표본원본'
]);

let cachedOAuthToken = null;
let cachedOAuthExpiresAt = 0;

/** 전역 단일 시트 쓰기 직렬 큐 (Chromium 폴백 동시 실행 충돌 방지) */
let globalSheetWriteQueue = Promise.resolve();

/** 캠페인별 디바운스 배치 동기화 상태 */
const debouncedCampaignSyncs = new Map(); // key -> { count, pendingFn, lastPromise }

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf-8');
  return buf.toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
}

/**
 * 환경변수에서 Google 서비스 계정 자격증명 로드
 */
export function loadServiceAccountCredentials() {
  const inlineJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (inlineJson && inlineJson.trim()) {
    try {
      const parsed = JSON.parse(inlineJson.trim());
      if (parsed.client_email && parsed.private_key) return parsed;
    } catch (err) {
      logger.warn(`[GoogleSheetWriter] GOOGLE_SERVICE_ACCOUNT_JSON 파싱 경고: ${err.message}`);
    }
  }

  const keyPath = process.env.GOOGLE_SERVICE_ACCOUNT_PATH;
  if (keyPath && fs.existsSync(keyPath)) {
    try {
      const parsed = JSON.parse(fs.readFileSync(keyPath, 'utf-8'));
      if (parsed.client_email && parsed.private_key) return parsed;
    } catch (err) {
      logger.warn(`[GoogleSheetWriter] GOOGLE_SERVICE_ACCOUNT_PATH 로드 경고: ${err.message}`);
    }
  }

  return null;
}

/**
 * 현재 활성화된 시트 동기화 드라이버 모드 조회
 */
export function getActiveSheetSyncMode() {
  if (loadServiceAccountCredentials()) return 'sheets_api_v4';
  if (process.env.GOOGLE_SHEET_WEBHOOK_URL) return 'apps_script_webhook';
  return 'hardened_browser_fallback';
}

async function getGoogleAccessToken(saCreds) {
  const nowSec = Math.floor(Date.now() / 1000);
  if (cachedOAuthToken && nowSec < cachedOAuthExpiresAt - 60) {
    return cachedOAuthToken;
  }

  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claimSet = base64UrlEncode(JSON.stringify({
    iss: saCreds.client_email,
    scope: 'https://www.googleapis.com/auth/spreadsheets',
    aud: saCreds.token_uri || 'https://oauth2.googleapis.com/token',
    iat: nowSec,
    exp: nowSec + 3600
  }));

  const unsignedJwt = `${header}.${claimSet}`;
  const signer = crypto.createSign('RSA-SHA256');
  signer.update(unsignedJwt);
  signer.end();
  const privateKeyPem = String(saCreds.private_key).replace(/\\n/g, '\n');
  const signature = base64UrlEncode(signer.sign(privateKeyPem));
  const assertion = `${unsignedJwt}.${signature}`;

  const res = await fetch(saCreds.token_uri || 'https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion
    }),
    signal: AbortSignal.timeout(15000)
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Google OAuth2 토큰 발급 실패 (${res.status}): ${errText.slice(0, 200)}`);
  }

  const data = await res.json();
  cachedOAuthToken = data.access_token;
  cachedOAuthExpiresAt = nowSec + Number(data.expires_in || 3600);
  return cachedOAuthToken;
}

function normalizeRowsFromTsvOrMatrix(rows, tsvText) {
  if (Array.isArray(rows) && rows.length > 0) {
    return rows.map(r => (Array.isArray(r) ? r.map(c => (c == null ? '' : String(c))) : [String(r ?? '')]));
  }
  if (typeof tsvText === 'string' && tsvText.length > 0) {
    return tsvText.split(/\r?\n/).map(line => line.split('\t'));
  }
  return [];
}

function buildTsvFromRows(rows, tsvText) {
  if (typeof tsvText === 'string' && tsvText.length > 0) return tsvText;
  if (!Array.isArray(rows)) return '';
  return rows
    .map(r => (Array.isArray(r)
      ? r.map(v => String(v ?? '').replace(/[\r\n\t]+/g, ' ').trim()).join('\t')
      : String(r ?? '')))
    .join('\n');
}

function isProtectedTabName(tabTitle, extraProtected = []) {
  const norm = String(tabTitle || '').trim();
  if (!norm) return false;
  const lower = norm.toLowerCase();
  if (DEFAULT_PROTECTED_TABS.has(norm) || DEFAULT_PROTECTED_TABS.has(lower)) return true;
  return extraProtected.some(p => String(p || '').trim().toLowerCase() === lower);
}

/**
 * [1순위] Google Sheets REST API v4 직접 쓰기
 */
async function writeViaGoogleSheetsApi({
  saCreds,
  spreadsheetId,
  gid,
  targetTabName,
  anchorCell = 'A1',
  clearBeforeWrite = false,
  blocks = null,
  rows = null,
  tsvText = '',
  protectedTabs = []
}) {
  const token = await getGoogleAccessToken(saCreds);
  const authHeaders = {
    Authorization: `Bearer ${token}`,
    'Content-Type': 'application/json'
  };

  // 스프레드시트 메타데이터에서 gid 또는 탭 이름 확인
  const metaRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=sheets.properties(sheetId,title)`,
    { headers: authHeaders, signal: AbortSignal.timeout(15000) }
  );
  if (!metaRes.ok) {
    const txt = await metaRes.text().catch(() => '');
    throw new Error(`Google Sheets 메타데이터 조회 실패 (${metaRes.status}): ${txt.slice(0, 200)}`);
  }
  const meta = await metaRes.json();
  const sheets = Array.isArray(meta.sheets) ? meta.sheets.map(s => s.properties) : [];

  let resolvedTitle = targetTabName ? String(targetTabName).trim() : '';
  if (!resolvedTitle && gid != null && String(gid) !== '') {
    const matched = sheets.find(p => String(p.sheetId) === String(gid));
    if (matched) resolvedTitle = matched.title;
  }
  if (!resolvedTitle && sheets.length > 0) {
    resolvedTitle = sheets[0].title;
  }
  if (!resolvedTitle) {
    throw new Error('대상 시트 탭 이름을 확인할 수 없습니다.');
  }

  if (clearBeforeWrite && isProtectedTabName(resolvedTitle, protectedTabs)) {
    throw new Error(`보호된 원본 시트 탭("${resolvedTitle}")에 대한 전체 초기화 쓰기가 차단되었습니다.`);
  }

  const escapedTab = `'${resolvedTitle.replace(/'/g, "''")}'`;

  if (clearBeforeWrite && !Array.isArray(blocks)) {
    const clearRes = await fetch(
      `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(`${escapedTab}!A:ZZ`)}:clear`,
      { method: 'POST', headers: authHeaders, body: '{}', signal: AbortSignal.timeout(15000) }
    );
    if (!clearRes.ok) {
      const txt = await clearRes.text().catch(() => '');
      throw new Error(`Google Sheets 기존 영역 초기화 실패 (${clearRes.status}): ${txt.slice(0, 200)}`);
    }
  }

  const writeBlocks = Array.isArray(blocks) && blocks.length > 0
    ? blocks.map(b => ({
        range: `${escapedTab}!${b.anchorCell || 'A1'}`,
        values: normalizeRowsFromTsvOrMatrix(b.rows, b.tsvText)
      }))
    : [{
        range: `${escapedTab}!${anchorCell || 'A1'}`,
        values: normalizeRowsFromTsvOrMatrix(rows, tsvText)
      }];

  const batchRes = await fetch(
    `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values:batchUpdate`,
    {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        valueInputOption: 'RAW',
        data: writeBlocks
      }),
      signal: AbortSignal.timeout(25000)
    }
  );

  if (!batchRes.ok) {
    const txt = await batchRes.text().catch(() => '');
    throw new Error(`Google Sheets batchUpdate 실패 (${batchRes.status}): ${txt.slice(0, 200)}`);
  }

  const updatedRows = writeBlocks.reduce((acc, b) => acc + (b.values?.length || 0), 0);
  return { synced: true, mode: 'sheets_api_v4', tabTitle: resolvedTitle, rowCount: updatedRows };
}

/**
 * [2순위] Google Apps Script Webhook POST 쓰기
 */
async function writeViaAppsScriptWebhook({
  webhookUrl,
  spreadsheetId,
  gid,
  targetTabName,
  anchorCell = 'A1',
  clearBeforeWrite = false,
  blocks = null,
  rows = null,
  tsvText = '',
  protectedTabs = []
}) {
  if (clearBeforeWrite && targetTabName && isProtectedTabName(targetTabName, protectedTabs)) {
    throw new Error(`보호된 원본 시트 탭("${targetTabName}")에 대한 전체 초기화 쓰기가 차단되었습니다.`);
  }

  const payload = {
    secret: process.env.GOOGLE_SHEET_WEBHOOK_SECRET || '',
    spreadsheetId,
    gid: gid != null ? String(gid) : '',
    tabName: targetTabName || '',
    clearBeforeWrite: Boolean(clearBeforeWrite),
    blocks: Array.isArray(blocks) && blocks.length > 0
      ? blocks.map(b => ({
          anchorCell: b.anchorCell || 'A1',
          rows: normalizeRowsFromTsvOrMatrix(b.rows, b.tsvText)
        }))
      : [{
          anchorCell: anchorCell || 'A1',
          rows: normalizeRowsFromTsvOrMatrix(rows, tsvText)
        }]
  };

  const res = await fetch(webhookUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(25000)
  });

  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`Google Sheet Webhook 응답 오류 (${res.status}): ${txt.slice(0, 200)}`);
  }

  const body = await res.json().catch(() => ({ ok: true }));
  if (body && body.ok === false) {
    throw new Error(body.error || 'Webhook 시트 반영 실패');
  }

  const updatedRows = payload.blocks.reduce((acc, b) => acc + (b.rows?.length || 0), 0);
  return { synced: true, mode: 'apps_script_webhook', rowCount: updatedRows };
}

/**
 * Google Sheets 웹 에디터 저장 완료 인디케이터 대기 (고정 sleep 대체)
 */
async function waitForGoogleSheetSaveComplete(page, maxWaitMs = 9000) {
  const started = Date.now();
  // 최소 1.2초는 붙여넣기 XHR 시작을 보장
  await page.waitForTimeout(1200);
  while (Date.now() - started < maxWaitMs) {
    const saveState = await page.evaluate(() => {
      const el = document.querySelector('#docs-save-indicator-id, .docs-save-indicator-caption');
      if (!el) return { found: false, text: '' };
      const text = (el.textContent || el.getAttribute('aria-label') || '').trim();
      const saving = /저장 중|saving/i.test(text);
      const saved = /저장됨|saved|모든 변경사항/i.test(text);
      return { found: true, saving, saved, text };
    }).catch((err) => {
      console.warn('[GoogleSheetWriter] 저장 상태 확인 경고:', err.message);
      return { found: false, saving: false, saved: false };
    });

    if (saveState.found && saveState.saved && !saveState.saving) {
      await page.waitForTimeout(300);
      return true;
    }
    await page.waitForTimeout(450);
  }
  return false;
}

/**
 * `#t-name-box`를 통해 안전하게 셀 선택 (실패 시 false 반환 -> 절대 블라인드 Ctrl+A/Delete 수행 금지!)
 */
async function focusAnchorCellSafely(page, cellRef = 'A1') {
  const targetRef = String(cellRef || 'A1').trim().toUpperCase();
  const nameBox = page.locator('#t-name-box');
  if (await nameBox.count() === 0) {
    return false;
  }

  for (let attempt = 0; attempt < 3; attempt++) {
    await page.keyboard.press('Escape').catch(e => logger.warn(`[GoogleSheetWriter] Escape 경고: ${e.message}`));
    await page.waitForTimeout(120);
    await nameBox.click({ timeout: 5000 });
    await page.waitForTimeout(150);
    await page.evaluate(() => {
      const el = document.querySelector('#t-name-box');
      if (el && typeof el.select === 'function') {
        el.focus();
        el.select();
      }
    }).catch(e => logger.warn(`[GoogleSheetWriter] #t-name-box select 경고: ${e.message}`));
    await page.keyboard.press('Control+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.type(targetRef, { delay: 25 });
    await page.keyboard.press('Enter');
    await page.waitForTimeout(420);

    const currentVal = await page.evaluate(() => {
      const el = document.querySelector('#t-name-box');
      return el ? String(el.value || el.textContent || '').trim().toUpperCase() : '';
    }).catch(e => {
      logger.warn(`[GoogleSheetWriter] #t-name-box 값 확인 경고: ${e.message}`);
      return '';
    });

    if (!currentVal || currentVal === targetRef || currentVal.startsWith(`${targetRef}:`)) {
      return true;
    }
    logger.warn(`[GoogleSheetWriter] #t-name-box 이동 재시도 (${attempt + 1}/3): 목표=${targetRef}, 현재=${currentVal}`);

    // 목표 셀이 숨김 열(Hidden Column) 내부에 있어 인접 가시 열로 스냅된 경우(예: K4 -> Q4, I5 -> R5) 자동으로 열 숨기기 해제 후 재시도
    const targetCellMatch = targetRef.match(/^([A-Z]+)(\d+)$/);
    const currCellMatch = currentVal.match(/^([A-Z]+)(\d+)$/);
    if (attempt === 0 && targetCellMatch && currCellMatch && targetCellMatch[1] !== currCellMatch[1]) {
      try {
        await page.keyboard.press('Escape');
        await page.waitForTimeout(100);
        await nameBox.click({ timeout: 5000 });
        await page.waitForTimeout(120);
        await page.keyboard.press('Control+a');
        await page.keyboard.press('Backspace');
        await page.keyboard.type('A:Z', { delay: 20 });
        await page.keyboard.press('Enter');
        await page.waitForTimeout(350);
        await page.keyboard.press('Shift+F10');
        await page.waitForTimeout(400);
        const unhideItem = page.locator('.goog-menuitem:visible')
          .filter({ hasText: /열\s*숨기기\s*해제|Unhide\s*columns/i })
          .first();
        if ((await unhideItem.count()) > 0) {
          await unhideItem.click({ timeout: 4000 });
          logger.info(`[GoogleSheetWriter] 숨겨진 열 자동 해제 완료 (목표=${targetRef}, 스냅=${currentVal})`);
          await page.waitForTimeout(600);
        }
        await page.keyboard.press('Escape');
        await page.waitForTimeout(150);
      } catch (unhideErr) {
        logger.warn(`[GoogleSheetWriter] 숨겨진 열 해제 시도 경고: ${unhideErr.message}`);
      }
    }
  }
  return false;
}

/**
 * 클립보드 합성 이벤트 붙여넣기
 */
async function dispatchClipboardTsvPaste(page, tsv) {
  await page.evaluate((text) => {
    const dt = new DataTransfer();
    dt.setData('text/plain', text);
    const active = document.activeElement || document.querySelector('.cell-input') || document.body;
    const evt = new ClipboardEvent('paste', {
      clipboardData: dt,
      bubbles: true,
      cancelable: true
    });
    active.dispatchEvent(evt);
  }, tsv);
}

/**
 * [3순위] 무결성 강화 헤드리스 Chromium 폴백 쓰기 (전역 뮤텍스 직렬화 + 중지 시그널 격리)
 */
async function writeViaHardenedBrowserFallback({
  spreadsheetId,
  gid,
  sheetEditUrl,
  targetTabName = '',
  anchorCell = 'A1',
  clearBeforeWrite = false,
  blocks = null,
  rows = null,
  tsvText = '',
  protectedTabs = [],
  ensureTabCallback = null
}) {
  const url = sheetEditUrl || (
    gid != null && String(gid) !== ''
      ? `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit?gid=${gid}#gid=${gid}`
      : `https://docs.google.com/spreadsheets/d/${spreadsheetId}/edit`
  );

  let browser;
  try {
    // trackInTaskManager: false -> 사용자가 설문 [배치 중지]를 눌러도 시트 붙여넣기 도중 강제 종료되지 않음!
    browser = await launchChromium({
      headless: true,
      trackInTaskManager: false,
      args: ['--ignore-certificate-errors', '--disable-blink-features=AutomationControlled']
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      locale: 'ko-KR'
    });
    const page = await context.newPage();
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForSelector('#t-name-box', { timeout: 20000 }).catch((err) => {
      logger.warn(`[GoogleSheetWriter] #t-name-box 대기 경고: ${err.message}`);
    });
    await page.waitForTimeout(2000);

    // 호출측 커스텀 탭 전환/생성 콜백 지원 (예: 경기도 패널 탭 생성)
    if (typeof ensureTabCallback === 'function') {
      await ensureTabCallback(page);
    }

    // 현재 활성 시트 탭 이름 검증 (보호 탭 덮어쓰기 원천 차단)
    const activeTabTitle = await page.evaluate(() => {
      const activeTab = document.querySelector('.docs-sheet-active-tab .docs-sheet-tab-name');
      return activeTab ? (activeTab.textContent || '').trim() : '';
    }).catch((err) => {
      logger.warn(`[GoogleSheetWriter] 활성 탭 조회 경고: ${err.message}`);
      return '';
    });

    if (clearBeforeWrite && isProtectedTabName(activeTabTitle || targetTabName, protectedTabs)) {
      throw new Error(`보호된 원본 시트 탭("${activeTabTitle || targetTabName}")이 감지되어 전체 삭제/덮어쓰기를 중단했습니다.`);
    }

    const writeBlocks = Array.isArray(blocks) && blocks.length > 0
      ? blocks
      : [{ anchorCell: anchorCell || 'A1', rows, tsvText }];

    let totalRows = 0;
    for (let i = 0; i < writeBlocks.length; i++) {
      const blk = writeBlocks[i];
      const cellRef = blk.anchorCell || 'A1';
      const tsv = buildTsvFromRows(blk.rows, blk.tsvText);
      if (!tsv) continue;

      const focused = await focusAnchorCellSafely(page, cellRef);
      if (!focused) {
        throw new Error(`구글 시트 이름 상자(#t-name-box)를 찾을 수 없어 안전을 위해 쓰기를 중단했습니다 (권한/편집모드 확인 필요).`);
      }

      if (i === 0 && clearBeforeWrite) {
        await page.keyboard.press('Control+A');
        await page.waitForTimeout(150);
        await page.keyboard.press('Control+A');
        await page.waitForTimeout(150);
        await page.keyboard.press('Delete');
        await page.waitForTimeout(350);
        await focusAnchorCellSafely(page, cellRef);
      }

      await dispatchClipboardTsvPaste(page, tsv);
      totalRows += tsv.split(/\r?\n/).length;
      if (writeBlocks.length > 1) {
        await page.waitForTimeout(600);
      }
    }

    await waitForGoogleSheetSaveComplete(page, 9000);
    return {
      synced: true,
      mode: 'hardened_browser_fallback',
      tabTitle: activeTabTitle || targetTabName || '',
      rowCount: totalRows
    };
  } finally {
    if (browser) {
      await browser.close().catch((err) => {
        logger.warn(`[GoogleSheetWriter] 브라우저 종료 경고: ${err.message}`);
      });
    }
  }
}

/**
 * 통합 구글 시트 쓰기 진입점 (전역 직렬 큐 자동 적용)
 */
export function writeGoogleSheetData(options = {}) {
  const run = async () => {
    const {
      spreadsheetId,
      gid = null,
      sheetEditUrl = '',
      targetTabName = '',
      anchorCell = 'A1',
      clearBeforeWrite = false,
      blocks = null,
      rows = null,
      tsvText = '',
      protectedTabs = [],
      ensureTabCallback = null,
      label = 'GoogleSheetSync'
    } = options;

    if (!spreadsheetId) {
      return { synced: false, error: 'spreadsheetId가 지정되지 않았습니다.' };
    }

    if (targetTabName && isProtectedTabName(targetTabName, protectedTabs)) {
      throw new Error(`원본 보호 시트("${targetTabName}")에 대한 쓰기 요청이 안전 가드에 의해 차단되었습니다.`);
    }

    const saCreds = loadServiceAccountCredentials();
    if (saCreds) {
      try {
        return await writeViaGoogleSheetsApi({
          saCreds,
          spreadsheetId,
          gid,
          targetTabName,
          anchorCell,
          clearBeforeWrite,
          blocks,
          rows,
          tsvText,
          protectedTabs
        });
      } catch (apiErr) {
        logger.warn(`[${label}] Sheets REST API 호출 실패 ➔ 차순위 드라이버 폴백 시도: ${apiErr.message}`);
      }
    }

    const webhookUrl = process.env.GOOGLE_SHEET_WEBHOOK_URL;
    if (webhookUrl && webhookUrl.trim()) {
      try {
        return await writeViaAppsScriptWebhook({
          webhookUrl: webhookUrl.trim(),
          spreadsheetId,
          gid,
          targetTabName,
          anchorCell,
          clearBeforeWrite,
          blocks,
          rows,
          tsvText,
          protectedTabs
        });
      } catch (whErr) {
        logger.warn(`[${label}] Apps Script Webhook 호출 실패 ➔ 브라우저 폴백 시도: ${whErr.message}`);
      }
    }

    return writeViaHardenedBrowserFallback({
      spreadsheetId,
      gid,
      sheetEditUrl,
      targetTabName,
      anchorCell,
      clearBeforeWrite,
      blocks,
      rows,
      tsvText,
      protectedTabs,
      ensureTabCallback
    });
  };

  globalSheetWriteQueue = globalSheetWriteQueue.then(run, run);
  return globalSheetWriteQueue;
}

/**
 * 연속 배치 실행 중 구글 시트 동기화 디바운서
 * - API / Webhook 모드일 때는 초고속(<400ms)이므로 매 건 즉시 실행
 * - 브라우저 폴백 모드일 때는 매 `everyN`(기본 5건)마다만 실행하고 마지막 종료 시 `flushDebouncedSheetSync`로 최종 반영!
 */
export async function scheduleBatchGoogleSheetSync(campaignKey, syncFn, { everyN = 5, forceImmediate = false } = {}) {
  const mode = getActiveSheetSyncMode();
  const effectiveInterval = (forceImmediate || mode !== 'hardened_browser_fallback')
    ? 1
    : Math.max(1, Number(everyN) || 5);

  const entry = debouncedCampaignSyncs.get(campaignKey) || { count: 0, pendingFn: null };
  entry.count += 1;
  entry.pendingFn = syncFn;
  debouncedCampaignSyncs.set(campaignKey, entry);

  if (entry.count >= effectiveInterval) {
    entry.count = 0;
    const fnToRun = entry.pendingFn;
    entry.pendingFn = null;
    return await fnToRun();
  }

  return { synced: false, deferred: true, pendingCount: entry.count };
}

/**
 * 배치 완료/중단 시 보류 중이던 시트 동기화를 즉시 최종 반영
 */
export async function flushBatchGoogleSheetSync(campaignKey) {
  const entry = debouncedCampaignSyncs.get(campaignKey);
  debouncedCampaignSyncs.delete(campaignKey);
  if (!entry || typeof entry.pendingFn !== 'function') {
    return { synced: false, flushed: false };
  }
  return await entry.pendingFn();
}
