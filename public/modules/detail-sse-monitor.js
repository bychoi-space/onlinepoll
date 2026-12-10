/**
 * 상세 작업실 실시간 SSE 스트리밍 · 순단 자동 복구 · 링버퍼 콘솔 & 타임라인 제어 모듈
 * (public/modules/detail-sse-monitor.js)
 *
 * 해결 과제:
 * 1) 1~2시간 배치 가동 중 네트워크 순단/슬립으로 SSE가 끊겼을 때 자동 재동기화(onopen/onerror)
 * 2) 실행 중(`isRunning`) 10초 주기 `/api/survey/status` 경량 폴백 하트비트로 완료/중단 이벤트 누락 원천 방지
 * 3) 터미널 로그 DOM 무한 증가(8,000+ 노드) 방지를 위한 최대 500개 링버퍼 캡 적용
 * 4) 비-Kstat 설문에서도 각 설문에 맞는 타임라인 단계 칩 동적 렌더링
 */
import { escapeHtml } from './blueprint-utils.js?v=20261204_sys_v5';
import { getSurveyUiSpec } from './survey-ui-registry.js?v=20261210_nuac_v1';

const MAX_TERMINAL_LOG_NODES = 500;
const FALLBACK_STATUS_POLL_MS = 10000;

/**
 * 설문 유형에 맞는 진행 타임라인 칩 렌더링
 */
export function renderSurveyTimelineChips(surveyType, {
  timelineTitleEl,
  timelineChipsStripEl
} = {}) {
  const spec = getSurveyUiSpec(surveyType);
  if (timelineTitleEl && spec.timelineTitle) {
    timelineTitleEl.textContent = spec.timelineTitle;
  }
  if (!timelineChipsStripEl) return;

  const steps = Array.isArray(spec.timelineSteps) && spec.timelineSteps.length > 0
    ? spec.timelineSteps
    : ['START', 'PROGRESS', 'SAFE_WAIT'];

  timelineChipsStripEl.innerHTML = steps
    .map((step, idx) => {
      const isLast = idx === steps.length - 1;
      return `<span class="step-chip${isLast ? ' step-chip-final' : ''}" data-step="${escapeHtml(step)}">${escapeHtml(step)}</span>`;
    })
    .join('');
}

/**
 * 최대 500줄 링버퍼가 적용된 터미널 로그 추가 헬퍼
 */
export function appendBoundedTerminalLog(terminalLogsEl, level = 'info', msg = '', time = null) {
  if (!terminalLogsEl) return;
  const timeStr = time || new Date().toLocaleTimeString('ko-KR', { hour12: false });
  const div = document.createElement('div');
  div.className = `log-entry ${level}`;
  const badgeText = String(level || 'info').toUpperCase();

  div.innerHTML = `
    <span class="log-time">[${escapeHtml(timeStr)}]</span>
    <span class="log-badge ${escapeHtml(level)}">${escapeHtml(badgeText)}</span>
    <span class="log-msg">${escapeHtml(msg)}</span>
  `;

  terminalLogsEl.appendChild(div);
  while (terminalLogsEl.childNodes && terminalLogsEl.childNodes.length > MAX_TERMINAL_LOG_NODES) {
    if (typeof terminalLogsEl.removeChild === 'function' && terminalLogsEl.firstChild) {
      terminalLogsEl.removeChild(terminalLogsEl.firstChild);
    } else {
      break;
    }
  }
  terminalLogsEl.scrollTop = terminalLogsEl.scrollHeight;
}

/**
 * SSE 연결 + 순단 복구 + 10초 폴백 상태 감시 매니저 생성
 */
export function createResilientSseMonitor({
  campaignId,
  onEventData,
  onReconnectResync,
  isUiRunning,
  onServerStoppedUnexpectedly
}) {
  let eventSource = null;
  let hadInitialOpen = false;
  let sseHealthy = false;
  let pollTimer = null;

  const updateConnectionIndicator = (connected) => {
    sseHealthy = connected;
    if (typeof document === 'undefined') return;
    const titleEl = document.querySelector('.monitor-terminal .term-title, .term-title');
    if (titleEl) {
      titleEl.textContent = connected
        ? 'AutoSurvey Execution Logs (실시간 연결됨)'
        : 'AutoSurvey Execution Logs (재연결 대기중...)';
    }
  };

  const connect = () => {
    if (typeof EventSource === 'undefined') return null;
    if (eventSource) {
      try { eventSource.close(); } catch (_) {}
    }

    const sseUrl = campaignId
      ? `/api/events?campaignId=${encodeURIComponent(campaignId)}`
      : '/api/events';
    eventSource = new EventSource(sseUrl);

    eventSource.onopen = () => {
      updateConnectionIndicator(true);
      if (hadInitialOpen && typeof onReconnectResync === 'function') {
        onReconnectResync();
      }
      hadInitialOpen = true;
    };

    eventSource.onerror = () => {
      updateConnectionIndicator(false);
    };

    eventSource.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        if (typeof onEventData === 'function') {
          onEventData(data);
        }
      } catch (err) {
        console.warn('[SSEMonitor] 이벤트 파싱 경고:', err.message);
      }
    };

    // 가동 중이거나 SSE가 불안정할 때 10초 주기로 서버 실제 가동 상태를 교차 확인하여 영구 락(Lock) 방지
    if (!pollTimer && typeof setInterval === 'function') {
      pollTimer = setInterval(async () => {
        const uiRunningNow = typeof isUiRunning === 'function' ? Boolean(isUiRunning()) : false;
        if (!uiRunningNow && sseHealthy) return;
        try {
          const qs = campaignId ? `?campaignId=${encodeURIComponent(campaignId)}` : '';
          const res = await fetch(`/api/survey/status${qs}`);
          if (!res.ok) return;
          const st = await res.json();
          if (uiRunningNow && !st.isRunning && typeof onServerStoppedUnexpectedly === 'function') {
            await onServerStoppedUnexpectedly(st);
          }
        } catch (_) {
          // 일시적 오프라인 시 다음 주기에 재시도
        }
      }, FALLBACK_STATUS_POLL_MS);
      if (typeof pollTimer.unref === 'function') {
        pollTimer.unref();
      }
    }

    return eventSource;
  };

  const destroy = () => {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (eventSource) {
      try { eventSource.close(); } catch (_) {}
      eventSource = null;
    }
  };

  return {
    connect,
    destroy
  };
}
