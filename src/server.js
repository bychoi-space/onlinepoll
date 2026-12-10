import './config/env.js';

import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import zlib from 'zlib';
import { ROOT_DIR as rootDir } from './config/env.js';

import { logger } from './utils/logger.js';
import * as CampaignStore from './models/campaign.js';
import * as SettlementStore from './models/settlement.js';
import {
  exportBusinessesToExcel,
  generateQuotaTemplateBuffer,
  parseExcelQuotaBuffer
} from './utils/excel.js';
import { scrapeMetrixSlots } from './engine/metrix-slot-scraper.js';
import { findHrcQuotaJsonPath, findHrcBizQuotaJsonPath } from './engine/hrc-energy-scraper.js';
import { findGlobalriQuotaJsonPath } from './engine/globalri-literacy-scraper.js';
import { GALLUP_20263603_DEFAULT_URL } from './engine/gallup-return-farm-runner.js';
import { seedInitialCampaigns } from './config/campaign-seeders.js';
import { createAssocQuotaSyncHelpers } from './utils/assoc-quota-sync.js';
import { authGate, registerAuthAndSseRoutes } from './routes/auth-routes.js';
import { registerCampaignRoutes } from './routes/campaign-routes.js';
import { registerSyncRoutes } from './routes/sync-routes.js';
import { registerExecutionRoutes } from './routes/execution-routes.js';
import { registerQuotaRoutes } from './routes/quota-routes.js';
import { registerSettlementRoutes } from './routes/settlement-routes.js';
import { registerDisabilitySemiAutoRoutes } from './routes/disability-semi-auto-routes.js';

import { listSurveyEngineDescriptors } from './engine/core/survey-registry.js';

const app = express();
const PORT = process.env.PORT || 3000;

if (process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true') {
  app.set('trust proxy', 1);
}

const allowedOriginsSet = new Set(
  String(process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(s => s.trim())
    .filter(Boolean)
);

// 보안 헤더 및 동일 출처(Same-Origin) / 허용 도메인 전용 CORS 보호
app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  next();
});

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (!origin) return next();
  let allow = allowedOriginsSet.has(origin);
  if (!allow) {
    try {
      const originHost = new URL(origin).host;
      if (originHost && originHost === req.headers.host) {
        allow = true;
      }
    } catch (_) {
      allow = false;
    }
  }
  if (!allow) {
    return cors({ origin: false })(req, res, next);
  }
  return cors({ origin, credentials: true })(req, res, next);
});

// 대용량 JSON API 응답 자동 Gzip 압축 (SSE 스트림·바이너리 엑셀에는 전혀 간섭하지 않도록 res.json만 타겟팅)
app.use((req, res, next) => {
  const acceptEnc = String(req.headers['accept-encoding'] || '');
  if (!/\bgzip\b/i.test(acceptEnc)) return next();

  const origJson = res.json.bind(res);
  res.json = (body) => {
    try {
      if (res.headersSent || res.getHeader('Content-Encoding')) {
        return origJson(body);
      }
      const rawJson = JSON.stringify(body);
      if (!rawJson || Buffer.byteLength(rawJson, 'utf8') < 1024) {
        return origJson(body);
      }
      const gz = zlib.gzipSync(Buffer.from(rawJson, 'utf8'), { level: 6 });
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Vary', 'Accept-Encoding');
      res.setHeader('Content-Length', String(gz.length));
      return res.send(gz);
    } catch (_) {
      return origJson(body);
    }
  };
  next();
});

app.use(express.json({ limit: '20mb' }));
app.use(authGate); // 모든 정적 파일, /reports 스크린샷 및 API 보호
app.get('/api/survey-engines', (_req, res) => {
  res.json({ engines: listSurveyEngineDescriptors() });
});
app.use(express.static(path.join(rootDir, 'public')));

// 리포트 및 쿼터 디렉터리 준비
const reportsDir = path.join(rootDir, 'reports');
if (!fs.existsSync(reportsDir)) {
  fs.mkdirSync(reportsDir, { recursive: true });
}
app.use('/reports', express.static(reportsDir));

const dataDir = path.join(rootDir, 'data');
const quotasDir = path.join(dataDir, 'quotas');
if (!fs.existsSync(quotasDir)) {
  fs.mkdirSync(quotasDir, { recursive: true });
}

// 서버 기동 시 비정상 중단된 running 상태 초기화, 종료 과제 아카이브 정리 및 활성 캠페인 자동 시드
seedInitialCampaigns({
  CampaignStore,
  SettlementStore,
  quotasDir,
  findHrcQuotaJsonPath,
  findHrcBizQuotaJsonPath,
  findGlobalriQuotaJsonPath,
  GALLUP_20263603_DEFAULT_URL
});

// 상인회 캠페인 ⇄ 쿼터 보관함 동기화 헬퍼 생성
const {
  buildAssocQuotaColumns,
  normalizeAssocQuotaItem,
  syncAssocCampaignToQuotaFile,
  ensureAssocCampaignQuotaFiles
} = createAssocQuotaSyncHelpers({ quotasDir });

// [0] 인증 및 실시간 SSE(/api/events, /api/logs) 라우트
registerAuthAndSseRoutes(app);

// [1] 캠페인 관리, 블루프린트/가이드라인, 쿼터 빌드/임포트 라우트
registerCampaignRoutes({
  app,
  dataDir,
  quotasDir,
  reportsDir,
  syncAssocCampaignToQuotaFile,
  ensureAssocCampaignQuotaFiles
});

// [2] 외부 조사서버(Kstat / HRC TAPI / GIFT / 한국갤럽) 슬롯·상태·엑셀·구글시트 동기화 라우트
registerSyncRoutes({
  app,
  quotasDir,
  syncAssocCampaignToQuotaFile
});

// [3] 설문 자동화 실행(파일럿 / 연속 배치 / 개별 1건 / 중지 / 상태 조회) 라우트
registerExecutionRoutes({
  app,
  quotasDir,
  reportsDir
});

// [4] 조사 쿼터(Quota) 생성 및 Excel/JSON 내보내기 전용 라우트
registerQuotaRoutes({
  app,
  quotasDir,
  CampaignStore,
  logger,
  exportBusinessesToExcel,
  parseExcelQuotaBuffer,
  generateQuotaTemplateBuffer,
  scrapeMetrixSlots,
  ensureAssocCampaignQuotaFiles,
  normalizeAssocQuotaItem,
  buildAssocQuotaColumns
});

// [5] 조사원 2티어 전용 설문조사 정산 시스템 라우트 (/settlement, /api/settlement/*)
registerSettlementRoutes({ app });

// [6] 2026 장애인 재난안전 실태조사(SNUM=666) 반자동 대시보드 전용 라우트 (/api/disability-semi-auto/*)
registerDisabilitySemiAutoRoutes({ app });

app.listen(PORT, () => {
  console.log(`=======================================================`);
  console.log(` AutoSurvey AI 캠페인 & 쿼터 DB 시스템 가동!`);
  console.log(` 메인 목차 대시보드: http://localhost:${PORT}`);
  console.log(`=======================================================`);
});

export default app;
