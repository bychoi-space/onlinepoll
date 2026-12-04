/**
 * 설문 자동화 작업 상태 관리 서비스 (최대 2개 캠페인 동시 가동 이중화 지원)
 * - 동일 캠페인 중복 실행 차단
 * - 동일 외부 조사원 계정(단일 loginId / kstatLoginId / 다중 accounts / accountKeys) 충돌 방지
 * - MAX_CONCURRENT_TASKS 슬롯 상태, AbortController, 사용자 중지 플래그 보존 및 브라우저 안전 강제 종료(SIGKILL 폴백) 관리
 */
import * as CampaignStore from '../models/campaign.js';
import { logger } from '../utils/logger.js';
import { onChromiumLaunched } from '../utils/chromium-launcher.js';

export const MAX_CONCURRENT_TASKS = Math.max(1, parseInt(process.env.MAX_CONCURRENT_TASKS || '2', 10));
export const runningTasks = new Map(); // campaignId -> { campaignId, title, isRunning, aborted, abortController, browsers, progress, startTime, mode }

// 사용자가 [배치 중지]를 클릭한 뒤 러너의 catch/finally 블록이 완료될 때까지 '사용자 중지' 원인을 보존 (error 오염 방지)
const recentlyStoppedTasks = new Map(); // campaignId -> stoppedAtMs
const STOPPED_FLAG_TTL_MS = 3 * 60 * 1000;
const BROWSER_CLOSE_TIMEOUT_MS = 5000;

function pruneStoppedFlags() {
  const now = Date.now();
  for (const [cid, ts] of recentlyStoppedTasks.entries()) {
    if (now - ts > STOPPED_FLAG_TTL_MS) {
      recentlyStoppedTasks.delete(cid);
    }
  }
}

async function closeBrowserWithTimeout(browser, campaignId = '') {
  if (!browser) return;
  let timer = null;
  try {
    await Promise.race([
      browser.close(),
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('browser.close() timeout')), BROWSER_CLOSE_TIMEOUT_MS);
      })
    ]);
  } catch (err) {
    console.warn(`[TaskManager] 브라우저 종료 지연/경고 (${campaignId}): ${err.message} -> SIGKILL 시도`);
    try {
      const proc = typeof browser.process === 'function' ? browser.process() : null;
      if (proc && !proc.killed) {
        proc.kill('SIGKILL');
      }
    } catch (killErr) {
      console.warn(`[TaskManager] 브라우저 SIGKILL 경고 (${campaignId}): ${killErr.message}`);
    }
  } finally {
    if (timer) clearTimeout(timer);
  }
}

// 캠페인 컨텍스트 내에서 실행된 모든 설문 Chromium 브라우저를 자동 추적하여 [배치 중지] 시 즉시 종료 지원
onChromiumLaunched((browser) => {
  const cid = logger.getCurrentCampaignId();
  if (!cid) return;
  const task = runningTasks.get(cid);
  if (!task || !task.isRunning || task.aborted) {
    // 이미 중지된 캠페인에서 뒤늦게 기동된 고아 브라우저는 즉시 닫음
    if (wasCampaignTaskStopped(cid)) {
      closeBrowserWithTimeout(browser, cid).catch(() => {});
    }
    return;
  }
  task.browsers.add(browser);
  browser.on('disconnected', () => {
    task.browsers.delete(browser);
  });
});

/**
 * 캠페인에 연결된 모든 외부 조사원 계정 식별자를 추출합니다.
 */
export function extractCampaignAccountKeys(campaign) {
  const keys = new Set();
  if (!campaign) return keys;

  const primary = String(campaign.loginId || campaign.kstatLoginId || '').trim();
  if (primary) {
    primary.split(',').map(s => s.trim()).filter(Boolean).forEach(k => keys.add(k));
  }

  if (Array.isArray(campaign.accounts)) {
    for (const acc of campaign.accounts) {
      const id = typeof acc === 'string' ? acc.trim() : String(acc?.id || acc?.loginId || '').trim();
      if (id) keys.add(id);
    }
  }

  if (Array.isArray(campaign.accountKeys)) {
    for (const k of campaign.accountKeys) {
      const id = String(k || '').trim();
      if (id) keys.add(id);
    }
  }

  return keys;
}

export function getActiveTasksList() {
  const list = [];
  for (const [cid, task] of runningTasks.entries()) {
    if (task && task.isRunning && !task.aborted) {
      list.push({
        campaignId: task.campaignId,
        title: task.title,
        mode: task.mode,
        isRunning: task.isRunning,
        progress: task.progress,
        startTime: task.startTime
      });
    } else if (!task || !task.isRunning) {
      runningTasks.delete(cid);
    }
  }
  return list;
}

export function isCampaignTaskRunning(campaignId) {
  if (!campaignId) return getActiveTasksList().length > 0;
  const task = runningTasks.get(campaignId);
  return Boolean(task && task.isRunning && !task.aborted);
}

/**
 * 해당 캠페인이 사용자 [배치 중지]에 의해 중단되었는지 여부 확인
 */
export function wasCampaignTaskStopped(campaignId) {
  if (!campaignId) return false;
  pruneStoppedFlags();
  const task = runningTasks.get(campaignId);
  if (task?.aborted) return true;
  return recentlyStoppedTasks.has(campaignId);
}

export function clearCampaignStoppedFlag(campaignId) {
  if (!campaignId) return;
  recentlyStoppedTasks.delete(campaignId);
}

export function getCampaignAbortSignal(campaignId) {
  const task = runningTasks.get(campaignId);
  return task?.abortController?.signal || null;
}

/**
 * 동기화/스크래핑 실행 전 현재 캠페인 또는 동일 조사원 계정의 배치 실행 여부 검증
 */
export function checkCanSyncCampaign(campaign) {
  if (!campaign) return { ok: true };
  if (isCampaignTaskRunning(campaign.id)) {
    return {
      ok: false,
      error: `현재 "${campaign.title}" 캠페인의 자동화 배치가 가동 중입니다. 외부 서버 세션 충돌 방지를 위해 배치 완료 또는 중지 후 동기화를 실행해 주세요.`
    };
  }

  const myAccounts = extractCampaignAccountKeys(campaign);
  if (myAccounts.size > 0) {
    for (const activeTask of getActiveTasksList()) {
      const otherCamp = CampaignStore.getCampaignById(activeTask.campaignId);
      if (!otherCamp || otherCamp.surveyType !== campaign.surveyType) continue;
      const otherAccounts = extractCampaignAccountKeys(otherCamp);
      const shared = [...myAccounts].filter(acc => otherAccounts.has(acc));
      if (shared.length > 0) {
        return {
          ok: false,
          error: `동일한 조사원 계정("${shared.join(', ')}")을 사용하는 "${otherCamp.title}" 배치가 가동 중입니다. 세션 충돌 방지를 위해 잠시 후 동기화해 주세요.`
        };
      }
    }
  }
  return { ok: true };
}

export function checkCanStartCampaignTask(campaign) {
  const activeList = getActiveTasksList();
  if (isCampaignTaskRunning(campaign.id)) {
    return {
      ok: false,
      error: `이미 현재 캠페인("${campaign.title}")의 설문 작업이 가동 중입니다.`
    };
  }

  const syncConflict = checkCanSyncCampaign(campaign);
  if (!syncConflict.ok) {
    return syncConflict;
  }

  if (activeList.length >= MAX_CONCURRENT_TASKS) {
    const runningLabels = activeList.map((t, idx) => `[슬롯 ${idx + 1}/${MAX_CONCURRENT_TASKS}] "${t.title || t.campaignId}"`).join('\n');
    return {
      ok: false,
      error: `현재 최대 동시 실행 한도(${MAX_CONCURRENT_TASKS}개)가 모두 가동 중입니다.\n${runningLabels}\n\n진행 중인 작업 중 1개가 완료되거나 [배치 중지] 후 다시 실행해 주세요.`
    };
  }

  return { ok: true, activeCount: activeList.length, maxConcurrency: MAX_CONCURRENT_TASKS };
}

export function startCampaignTask(campaign, mode = 'batch', progress = { current: 0, total: 0, percent: 0 }) {
  recentlyStoppedTasks.delete(campaign.id);
  const taskObj = {
    campaignId: campaign.id,
    title: campaign.title || campaign.id,
    mode,
    isRunning: true,
    aborted: false,
    abortController: new AbortController(),
    browsers: new Set(),
    progress,
    startTime: new Date().toISOString()
  };
  runningTasks.set(campaign.id, taskObj);
  return taskObj;
}

/**
 * 실행 중인 특정 캠페인 작업을 즉시 중단하고 연결된 Chromium 인스턴스를 안전하게 종료합니다.
 */
export async function stopCampaignTask(campaignId) {
  if (!campaignId) return false;
  recentlyStoppedTasks.set(campaignId, Date.now());

  const task = runningTasks.get(campaignId);
  if (!task) return false;

  task.aborted = true;
  task.isRunning = false;
  try {
    task.abortController?.abort();
  } catch (abortErr) {
    logger.warn(`[TaskManager] AbortController 경고 (${campaignId}): ${abortErr.message}`);
  }

  const browsersToClose = [...(task.browsers || [])];
  task.browsers?.clear();
  runningTasks.delete(campaignId);

  if (browsersToClose.length > 0) {
    await Promise.allSettled(
      browsersToClose.map((b) => closeBrowserWithTimeout(b, campaignId))
    );
  }
  return true;
}

/**
 * 실행 중인 모든 캠페인 작업을 일괄 중단하고 브라우저를 종료합니다.
 */
export async function stopAllCampaignTasks() {
  const ids = [...runningTasks.keys()];
  await Promise.allSettled(ids.map((cid) => stopCampaignTask(cid)));
  return ids;
}

export function finishCampaignTask(campaignId) {
  if (!campaignId) return;
  const task = runningTasks.get(campaignId);
  if (task) {
    task.isRunning = false;
    const residualBrowsers = [...(task.browsers || [])];
    task.browsers?.clear();
    if (residualBrowsers.length > 0) {
      Promise.allSettled(
        residualBrowsers.map((b) => closeBrowserWithTimeout(b, campaignId))
      ).catch(() => {});
    }
  }
  runningTasks.delete(campaignId);
}
