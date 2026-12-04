/**
 * 설문 자동화 러너 공통 브라우저 세션 & 생명주기 헬퍼 (src/engine/core/base-session.js)
 *
 * 15개 개별 러너에 중복 복사되어 있던:
 * - 표준 Chromium 기동 및 안티-디텍션 Context 생성
 * - 선택적 GPS 위치정보 스푸핑
 * - 네이티브 Alert / Confirm 다이얼로그 로깅 및 무한 알림 트랩 차단기
 * - 단계별 스크린샷 저장 및 `/reports/...` URL 표준 변환
 * - AbortSignal 기반 즉시 중단 가드 (`assertNotAborted`)
 * - 목표 소요시간(LOI) 결정론적 페이싱 (`paceToTargetLoi`)
 * - 예외 은폐 없는 안전한 DOM 클릭/입력 헬퍼 및 `finally` 브라우저 정리
 * 를 단일 표준 세션 추상화로 제공합니다.
 */
import fs from 'fs';
import path from 'path';
import { launchChromium } from '../../utils/chromium-launcher.js';
import { logger } from '../../utils/logger.js';

const DEFAULT_USER_AGENT =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export class SurveyAbortedError extends Error {
  constructor(message = '사용자에 의해 설문 자동화 작업이 중지되었습니다.') {
    super(message);
    this.name = 'SurveyAbortedError';
    this.isAborted = true;
  }
}

/**
 * 중단 시그널 검증 헬퍼
 */
export function assertSurveyNotAborted(signal) {
  if (signal && signal.aborted) {
    throw new SurveyAbortedError();
  }
}

/**
 * AbortSignal을 준수하는 안전한 대기 함수
 */
export function abortableSleep(ms, signal = null) {
  const duration = Math.max(0, Number(ms) || 0);
  if (duration === 0) {
    assertSurveyNotAborted(signal);
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      return reject(new SurveyAbortedError());
    }
    const onAbort = () => {
      clearTimeout(timer);
      reject(new SurveyAbortedError());
    };
    const timer = setTimeout(() => {
      if (signal) signal.removeEventListener('abort', onAbort);
      resolve();
    }, duration);
    if (signal) {
      signal.addEventListener('abort', onAbort, { once: true });
    }
  });
}

/**
 * 목표 LOI(설문 응답 최소 소요시간) 충족을 위한 결정론적 잔여 시간 페이싱
 */
export async function paceToTargetLoi({
  startedAtMs,
  targetDurationMs,
  signal = null,
  label = 'LOI Pacing'
}) {
  if (!targetDurationMs || targetDurationMs <= 0) return 0;
  const elapsed = Date.now() - startedAtMs;
  const remaining = targetDurationMs - elapsed;
  if (remaining <= 0) return 0;
  logger.info(`⏳ [${label}] 자연스러운 응답 시간 확보를 위해 ${(remaining / 1000).toFixed(1)}초 페이싱 대기...`);
  await abortableSleep(remaining, signal);
  return remaining;
}

/**
 * 표준 설문 브라우저 세션 실행 래퍼
 */
export async function withSurveyBrowserSession(options = {}, handler) {
  const {
    headless = true,
    launchArgs = ['--ignore-certificate-errors'],
    viewport = { width: 1366, height: 900 },
    locale = 'ko-KR',
    timezoneId = 'Asia/Seoul',
    userAgent = DEFAULT_USER_AGENT,
    geolocation = null, // { latitude, longitude, accuracy }
    reportDir = null,
    reportsRootDir = path.resolve('reports'),
    maxIdenticalAlerts = 5,
    signal = null,
    onAlert = null
  } = options;

  assertSurveyNotAborted(signal);

  if (reportDir && !fs.existsSync(reportDir)) {
    fs.mkdirSync(reportDir, { recursive: true });
  }

  const capturedSteps = [];
  const alertCounts = new Map();
  let lastAlertMessage = '';
  let browser = null;

  try {
    browser = await launchChromium({ headless, args: launchArgs });
    assertSurveyNotAborted(signal);

    const contextOptions = {
      viewport,
      locale,
      timezoneId,
      userAgent,
      ignoreHTTPSErrors: true,
      ...(geolocation
        ? {
            geolocation: {
              latitude: Number(geolocation.latitude),
              longitude: Number(geolocation.longitude),
              accuracy: Number(geolocation.accuracy || 15)
            },
            permissions: ['geolocation']
          }
        : {})
    };

    const context = await browser.newContext(contextOptions);
    const page = await context.newPage();

    page.on('dialog', async (dialog) => {
      const msg = String(dialog.message() || '').trim();
      lastAlertMessage = msg;
      const nextCnt = (alertCounts.get(msg) || 0) + 1;
      alertCounts.set(msg, nextCnt);

      logger.warn(`[ALERT] 🔔 [설문 알림 #${nextCnt}] (${dialog.type()}): ${msg}`);
      if (typeof onAlert === 'function') {
        try {
          onAlert({ type: dialog.type(), message: msg, count: nextCnt });
        } catch (cbErr) {
          logger.warn(`[BaseSession] onAlert 콜백 경고: ${cbErr.message}`);
        }
      }

      try {
        await dialog.accept();
      } catch (dlgErr) {
        logger.warn(`[BaseSession] 다이얼로그 닫기 경고: ${dlgErr.message}`);
      }

      if (nextCnt >= maxIdenticalAlerts) {
        logger.error(`🛑 [BaseSession] 동일 설문 알림이 ${nextCnt}회 반복되어 무한 루프 방지를 위해 페이지를 중단합니다: "${msg}"`);
        page.close().catch(() => {});
      }
    });

    const captureStep = async (stepKey, stepLabel = '') => {
      assertSurveyNotAborted(signal);
      if (!reportDir) return null;
      const safeKey = String(stepKey || `step_${capturedSteps.length + 1}`).replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileName = `${String(capturedSteps.length + 1).padStart(2, '0')}_${safeKey}.png`;
      const absFile = path.join(reportDir, fileName);
      try {
        await page.screenshot({ path: absFile, fullPage: true });
        const relUrl = '/reports/' + path.relative(reportsRootDir, absFile).split(path.sep).join('/');
        const entry = {
          step: stepKey,
          label: stepLabel || stepKey,
          path: absFile,
          url: relUrl,
          capturedAt: new Date().toISOString()
        };
        capturedSteps.push(entry);
        return entry;
      } catch (shotErr) {
        logger.warn(`[BaseSession] 단계 캡처 경고 (${stepKey}): ${shotErr.message}`);
        return null;
      }
    };

    return await handler({
      browser,
      context,
      page,
      capturedSteps,
      captureStep,
      getLastAlert: () => lastAlertMessage,
      assertNotAborted: () => assertSurveyNotAborted(signal),
      sleep: (ms) => abortableSleep(ms, signal)
    });
  } finally {
    if (browser) {
      await browser.close().catch((closeErr) => {
        logger.warn(`[BaseSession] 브라우저 종료 경고: ${closeErr.message}`);
      });
    }
  }
}
