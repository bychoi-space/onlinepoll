/**
 * 2026년 장애인 재난안전 실태조사 (SNUM=666, 강영미·김정례 44부) 반자동 대시보드 API 라우터
 * - GET  /api/disability-semi-auto/state              : 44명 레코드 + 예비링크 + 서버 영속 완료상태 조회
 * - POST /api/disability-semi-auto/done               : 개별 완료 토글/자동반영 또는 일괄 동기화(syncMap)
 * - GET  /api/disability-semi-auto/userscript.user.js : 최신 Tampermonkey 유저스크립트 직접 서빙(원클릭 설치·복사)
 */
import fs from 'fs';
import path from 'path';
import { ROOT_DIR } from '../config/env.js';
import { writeJsonAtomicSync } from '../utils/atomic-file.js';
import * as CampaignStore from '../models/campaign.js';

export const DISABILITY_SEMI_AUTO_CAMPAIGN_ID = 'camp_metrix_disability_2026_semi_auto';

const RECORDS_CONFIG_PATH = path.join(ROOT_DIR, 'src', 'config', 'disability-semi-auto-records.json');
const USERSCRIPT_PATH = path.join(ROOT_DIR, 'scripts', 'semi_auto', '2026_장애인재난안전_반자동_템퍼몽키.user.js');
const RUNTIME_STATE_PATH = path.join(ROOT_DIR, 'data', 'runtime', 'disability_semi_auto_state.json');

export function loadDisabilitySemiAutoConfig() {
  if (!fs.existsSync(RECORDS_CONFIG_PATH)) {
    return null;
  }
  try {
    return JSON.parse(fs.readFileSync(RECORDS_CONFIG_PATH, 'utf-8'));
  } catch (err) {
    console.warn('[DisabilitySemiAuto] 설정 JSON 로드 실패:', err.message);
    return null;
  }
}

export function loadDisabilitySemiAutoState() {
  if (!fs.existsSync(RUNTIME_STATE_PATH)) {
    return { done: {}, meta: {}, updatedAt: null };
  }
  try {
    const raw = JSON.parse(fs.readFileSync(RUNTIME_STATE_PATH, 'utf-8'));
    return {
      done: (raw && typeof raw.done === 'object' && raw.done) ? raw.done : {},
      meta: (raw && typeof raw.meta === 'object' && raw.meta) ? raw.meta : {},
      updatedAt: raw?.updatedAt || null
    };
  } catch (_) {
    return { done: {}, meta: {}, updatedAt: null };
  }
}

function saveDisabilitySemiAutoState(stateObj) {
  const payload = {
    done: stateObj.done || {},
    meta: stateObj.meta || {},
    updatedAt: new Date().toISOString()
  };
  writeJsonAtomicSync(RUNTIME_STATE_PATH, payload);
  return payload;
}

function syncCampaignCompletionState(stateObj) {
  try {
    const camp = CampaignStore.getCampaignById(DISABILITY_SEMI_AUTO_CAMPAIGN_ID);
    if (!camp || !Array.isArray(camp.quotaDatabase)) return;

    const doneMap = stateObj.done || {};
    const metaMap = stateObj.meta || {};
    let doneCount = 0;

    const nextDb = camp.quotaDatabase.map((row) => {
      const uidStr = String(row.uid || '');
      const isDone = Boolean(doneMap[uidStr]);
      if (isDone) doneCount += 1;
      const m = metaMap[uidStr] || null;
      return {
        ...row,
        quotaStatus: isDone ? 'completed' : 'ready',
        status: isDone ? '완료' : '대기',
        surveyCompleted: isDone,
        elapsedSec: isDone && m && m.elapsedSec != null ? Number(m.elapsedSec) : null,
        completedAt: isDone && m && m.completedAt ? new Date(m.completedAt).toISOString() : (isDone ? (row.completedAt || new Date().toISOString()) : null)
      };
    });

    const total = nextDb.length || 44;
    const nextStatus = camp.manualCompleted
      ? 'completed'
      : (camp.manualReopened ? 'ready' : (doneCount >= total ? 'completed' : 'ready'));
    CampaignStore.updateCampaign(DISABILITY_SEMI_AUTO_CAMPAIGN_ID, {
      status: nextStatus,
      completedAt: nextStatus === 'completed' ? (camp.manualCompletedAt || camp.completedAt || new Date().toISOString()) : null,
      quotaDatabase: nextDb
    });
  } catch (err) {
    console.warn('[DisabilitySemiAuto] 캠페인 상태 동기화 경고:', err.message);
  }
}

export function registerDisabilitySemiAutoRoutes({ app }) {
  app.get('/api/disability-semi-auto/state', (_req, res) => {
    const cfg = loadDisabilitySemiAutoConfig();
    if (!cfg) {
      return res.status(404).json({ error: '장애인 재난안전 반자동 데이터 설정 파일을 찾을 수 없습니다.' });
    }
    const state = loadDisabilitySemiAutoState();
    return res.json({
      version: cfg.version || '1.5.1',
      surveyTitle: cfg.surveyTitle,
      snum: cfg.snum || 666,
      baseUrl: cfg.baseUrl,
      googleSheetUrl: cfg.googleSheetUrl,
      reserveKang: cfg.reserveKang || [],
      reserveKim: cfg.reserveKim || [],
      records: cfg.records || [],
      done: state.done,
      meta: state.meta,
      updatedAt: state.updatedAt
    });
  });

  app.post('/api/disability-semi-auto/done', (req, res) => {
    const body = req.body || {};
    const state = loadDisabilitySemiAutoState();
    let changed = false;

    // 1) 벌크 동기화 (GM / localStorage -> 서버 병합, 완료 항목만 승격)
    if (body.syncMap && typeof body.syncMap === 'object') {
      for (const [rawUid, entry] of Object.entries(body.syncMap)) {
        const uidStr = String(rawUid || '').trim();
        if (!uidStr || !entry) continue;
        if (!state.done[uidStr]) {
          state.done[uidStr] = true;
          changed = true;
        }
        const prevMeta = state.meta[uidStr] || {};
        const nextMeta = {
          elapsedSec: entry.elapsedSec != null ? Number(entry.elapsedSec) : prevMeta.elapsedSec,
          completedAt: entry.completedAt || prevMeta.completedAt || Date.now()
        };
        if (JSON.stringify(prevMeta) !== JSON.stringify(nextMeta)) {
          state.meta[uidStr] = nextMeta;
          changed = true;
        }
      }
    }

    // 2) 단건 업데이트 (설문 완료 자동 수신 또는 수동 체크/해제)
    if (body.uid != null && String(body.uid).trim() !== '') {
      const uidStr = String(body.uid).trim();
      const isDone = Boolean(body.done);
      if (isDone) {
        state.done[uidStr] = true;
        const prevMeta = state.meta[uidStr] || {};
        state.meta[uidStr] = {
          elapsedSec: body.elapsedSec != null ? Number(body.elapsedSec) : prevMeta.elapsedSec,
          completedAt: body.completedAt || prevMeta.completedAt || Date.now()
        };
      } else {
        delete state.done[uidStr];
        delete state.meta[uidStr];
      }
      changed = true;
    }

    const saved = changed ? saveDisabilitySemiAutoState(state) : state;
    if (changed) {
      syncCampaignCompletionState(saved);
    }
    return res.json({
      ok: true,
      done: saved.done,
      meta: saved.meta,
      updatedAt: saved.updatedAt
    });
  });

  app.get('/api/disability-semi-auto/userscript.user.js', (_req, res) => {
    if (!fs.existsSync(USERSCRIPT_PATH)) {
      return res.status(404).type('text/plain; charset=utf-8').send('// Tampermonkey script not found');
    }
    const content = fs.readFileSync(USERSCRIPT_PATH, 'utf-8');
    res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache');
    return res.send(content);
  });
}
