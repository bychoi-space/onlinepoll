/**
 * 캠페인·쿼터 경량 요약기 및 완료/종료 설문 아카이브 보관·정리 서비스
 * (src/services/campaign-archive.js)
 *
 * 1. [로딩 최적화 - 3단계] `GET /api/campaigns` 목록 조회 시 수십 MB의 `quotaDatabase` 전체 행을 전송하지 않고,
 *    단일 O(N) 패스로 집계한 `quotaSummary`(~300B)만 포함한 초경량 목록 아이템(`buildLightCampaignListItem`)을 생성합니다.
 * 2. [영구 요약 보관소] 오래된 완료 캠페인이나 종료된 과제(예: `전통시장 점포 경영 실태 (온누리)`)를 삭제할 때,
 *    설문 방식·조사원·표본/완료 통계·구분자 분포·적용 기준점(Policy 요약)을
 *    Git 비추적 런타임 안전 경로(`data/runtime/archived_campaigns.json`)에 영구 스냅샷으로 먼저 백업합니다.
 * 3. [재부팅 부활 차단] 삭제/아카이브된 캠페인 ID를 `purgedCampaignIds`에 기록하여,
 *    `seedInitialCampaigns`가 서버 재기동 시 삭제된 시드 캠페인을 다시 되살리는 현상을 원천 방지합니다.
 */
import fs from 'fs';
import path from 'path';
import { ROOT_DIR } from '../config/env.js';
import { writeJsonAtomicSync } from '../utils/atomic-file.js';
import { getSurveyEngineDescriptor } from '../engine/core/survey-registry.js';
import {
  resolveQuotaReadPath,
  listMergedQuotaFiles,
  deleteQuotaFiles
} from './quota-storage.js';

const defaultArchiveFile = path.join(ROOT_DIR, 'data', 'runtime', 'archived_campaigns.json');

let customArchiveDbPath = process.env.CAMPAIGN_ARCHIVE_DB_PATH || null;
let cachedArchiveStore = null;
let lastArchiveMtimeMs = 0;

function getArchivePath() {
  return customArchiveDbPath || defaultArchiveFile;
}

export function setArchiveDbPath(filePath = null) {
  customArchiveDbPath = filePath || null;
  cachedArchiveStore = null;
  lastArchiveMtimeMs = 0;
}

function createEmptyArchiveStore() {
  return {
    version: 1,
    migrations: {},
    purgedCampaignIds: [],
    archivedCampaigns: [],
    archivedQuotas: []
  };
}

export function loadArchiveStore() {
  const targetFile = getArchivePath();
  const dir = path.dirname(targetFile);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(targetFile)) {
    const empty = createEmptyArchiveStore();
    writeJsonAtomicSync(targetFile, empty);
    cachedArchiveStore = empty;
    try {
      lastArchiveMtimeMs = fs.statSync(targetFile).mtimeMs;
    } catch (_) {}
    return cachedArchiveStore;
  }

  try {
    const stat = fs.statSync(targetFile);
    if (cachedArchiveStore && stat.mtimeMs === lastArchiveMtimeMs) {
      return cachedArchiveStore;
    }
    const raw = fs.readFileSync(targetFile, 'utf-8');
    const parsed = JSON.parse(raw || '{}');
    cachedArchiveStore = {
      version: 1,
      migrations: (parsed.migrations && typeof parsed.migrations === 'object') ? parsed.migrations : {},
      purgedCampaignIds: Array.isArray(parsed.purgedCampaignIds) ? parsed.purgedCampaignIds.map(String) : [],
      archivedCampaigns: Array.isArray(parsed.archivedCampaigns) ? parsed.archivedCampaigns : [],
      archivedQuotas: Array.isArray(parsed.archivedQuotas) ? parsed.archivedQuotas : []
    };
    lastArchiveMtimeMs = stat.mtimeMs;
    return cachedArchiveStore;
  } catch (err) {
    console.warn('[CampaignArchive] 아카이브 파일 로드 경고:', err.message);
    return cachedArchiveStore || createEmptyArchiveStore();
  }
}

function saveArchiveStore(store) {
  const targetFile = getArchivePath();
  const dir = path.dirname(targetFile);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  cachedArchiveStore = store;
  writeJsonAtomicSync(targetFile, store);
  try {
    lastArchiveMtimeMs = fs.statSync(targetFile).mtimeMs;
  } catch (_) {}
}

/**
 * 해당 캠페인 ID가 사용자 삭제 또는 종료 아카이브 처리되어 자동 재시드 금지 대상인지 확인
 */
export function isCampaignPurged(campaignId) {
  if (!campaignId) return false;
  const store = loadArchiveStore();
  return store.purgedCampaignIds.includes(String(campaignId));
}

export function markCampaignPurged(campaignId) {
  if (!campaignId) return;
  const store = loadArchiveStore();
  const key = String(campaignId);
  if (!store.purgedCampaignIds.includes(key)) {
    store.purgedCampaignIds.push(key);
    saveArchiveStore(store);
  }
}

export function unmarkCampaignPurged(campaignId) {
  if (!campaignId) return false;
  const store = loadArchiveStore();
  const key = String(campaignId);
  const before = store.purgedCampaignIds.length;
  store.purgedCampaignIds = store.purgedCampaignIds.filter(id => id !== key);
  if (store.purgedCampaignIds.length !== before) {
    saveArchiveStore(store);
    return true;
  }
  return false;
}

/**
 * 단일 O(N) 순회로 대시보드 카드/테이블/정렬에 필요한 모든 쿼터 집계 요약을 생성합니다.
 */
export function summarizeCampaignQuota(campaign = {}) {
  const list = Array.isArray(campaign?.quotaDatabase) ? campaign.quotaDatabase : [];
  const sType = String(campaign?.surveyType || '').toLowerCase();
  const isHrcEnergy = sType === 'hrc_energy';

  let totalCount = 0;
  let doneItemCount = 0;
  let selCount = 0;
  let doneSelCount = 0;
  let waitQqCount = 0;
  let waitDisCount = 0;
  let wait025Count = 0;
  let wait99Count = 0;
  let boundCount = 0;
  let owCnt = 0;
  let wkCnt = 0;
  let effCount = 0;
  let kbpiValidCount = 0;
  let kbpiDoneCnt = 0;
  let kbpiWaitCnt = 0;
  let excludedCount = 0;
  let latestMs = 0;
  let latestCompletedAt = null;

  for (let i = 0; i < list.length; i++) {
    const q = list[i];
    if (!q || typeof q !== 'object') continue;
    totalCount++;

    const qStatus = String(q.quotaStatus || '');
    const statusStr = String(q.status || '');
    const isPilotDone = qStatus === 'pilot_done';

    if (qStatus === 'excluded' || q.isClosedBiz === true) {
      excludedCount++;
    }

    const isDoneItem =
      q.isPriorCompleted === true ||
      qStatus === 'completed' ||
      qStatus === 'used' ||
      statusStr === '완료' ||
      statusStr === '완료(c)' ||
      statusStr.includes('완료(100%)') ||
      statusStr.includes('완료(포털)') ||
      q.surveyCompleted === true ||
      q.serverStatus === '99';

    if (isDoneItem) {
      doneItemCount++;
    }

    if (isHrcEnergy && q.selectionType === '선정') {
      selCount++;
      if (qStatus === 'completed' || statusStr === '완료') {
        doneSelCount++;
      }
    }

    if (isPilotDone || statusStr.includes('완료직전') || statusStr.includes('QQ')) {
      waitQqCount++;
    }
    if (isPilotDone || statusStr.includes('완료직전') || statusStr.includes('DDQ')) {
      waitDisCount++;
    }
    if (isPilotDone || /완료직전|025/.test(statusStr)) {
      wait025Count++;
    }
    if (isPilotDone || statusStr.includes('99%')) {
      wait99Count++;
    }
    if (q.capiResid || q.slotUrl || q.surveyUrl) {
      boundCount++;
    }
    if (q.surveySubType === 'owner') {
      owCnt++;
    } else if (q.surveySubType === 'worker') {
      wkCnt++;
    }
    if (q.effectiveRole === '선정(유효)' || q.effectiveRole === '예비(선정대체)') {
      effCount++;
    }

    if (qStatus !== 'excluded') {
      kbpiValidCount++;
      if (qStatus === 'completed' || statusStr === '완료') {
        kbpiDoneCnt++;
      } else if ((isPilotDone && !/문항4/.test(statusStr)) || /완료직전/.test(statusStr)) {
        kbpiWaitCnt++;
      }
    }

    const ts = q.completedAt || q.usedAt || q.updatedAt;
    if (ts) {
      const ms = new Date(ts).getTime();
      if (!Number.isNaN(ms) && ms > latestMs) {
        latestMs = ms;
        latestCompletedAt = ts;
      }
    }
  }

  return {
    totalCount,
    doneItemCount,
    selCount,
    doneSelCount,
    waitQqCount,
    waitDisCount,
    wait025Count,
    wait99Count,
    boundCount,
    owCnt,
    wkCnt,
    effCount,
    kbpiValidCount,
    kbpiDoneCnt,
    kbpiWaitCnt,
    excludedCount,
    latestCompletedAt
  };
}

/**
 * `GET /api/campaigns` 목록 응답용 초경량 캠페인 객체 생성 (`quotaDatabase` 및 대용량 정책 배열 제외)
 */
export function buildLightCampaignListItem(camp, liveTask = null) {
  const quotaSummary = camp.quotaSummary && !Array.isArray(camp.quotaDatabase)
    ? camp.quotaSummary
    : summarizeCampaignQuota(camp);

  const hasMasterBaseline = Boolean(
    camp.hasMasterBaseline ||
    (camp.masterBaseline && typeof camp.masterBaseline === 'object' && Object.keys(camp.masterBaseline).length > 0)
  );

  const lightQuotaConfig = camp.quotaConfig
    ? {
        targetCount: camp.quotaConfig.targetCount,
        marketName: camp.quotaConfig.marketName,
        quotaFileName: camp.quotaConfig.quotaFileName,
        quotaTitle: camp.quotaConfig.quotaTitle,
        quotaSource: camp.quotaConfig.quotaSource,
        b2bKeyword: camp.quotaConfig.b2bKeyword
      }
    : undefined;

  return {
    id: camp.id,
    title: camp.title,
    description: camp.description || '',
    quotaType: camp.quotaType || 'b2b',
    surveyType: camp.surveyType || 'kstat_store',
    status: liveTask ? 'running' : camp.status,
    createdAt: camp.createdAt,
    updatedAt: camp.updatedAt,
    ...(camp.manualCompletedAt || camp.completedAt || quotaSummary.latestCompletedAt
      ? { completedAt: camp.manualCompletedAt || camp.completedAt || quotaSummary.latestCompletedAt }
      : {}),
    ...(camp.manualCompleted ? { manualCompleted: true } : {}),
    ...(camp.manualArchivedToVault ? { manualArchivedToVault: true } : {}),
    ...(camp.manualCompletedAt ? { manualCompletedAt: camp.manualCompletedAt } : {}),
    ...(camp.manualReopened ? { manualReopened: true } : {}),
    ...(lightQuotaConfig ? { quotaConfig: lightQuotaConfig } : {}),
    ...(camp.quotaSourceFile ? { quotaSourceFile: camp.quotaSourceFile } : {}),
    ...(camp.quotaFileName ? { quotaFileName: camp.quotaFileName } : {}),
    ...(camp.quotaFilePrefix ? { quotaFilePrefix: camp.quotaFilePrefix } : {}),
    ...(camp.loginId ? { loginId: camp.loginId } : {}),
    ...(camp.kstatLoginId ? { kstatLoginId: camp.kstatLoginId } : {}),
    ...(camp.surveyorName ? { surveyorName: camp.surveyorName } : {}),
    ...(camp.accountKeys ? { accountKeys: camp.accountKeys } : {}),
    ...(camp.energySector ? { energySector: camp.energySector } : {}),
    ...(camp.googleSheetUrl ? { googleSheetUrl: camp.googleSheetUrl } : {}),
    hasMasterBlueprint: Boolean(camp.hasMasterBlueprint || hasMasterBaseline),
    hasMasterBaseline,
    quotaSummary,
    liveTask: liveTask || null
  };
}

/**
 * 아카이브 보관용 구분자/업종 분포 추출 (최대 12개 주요 세그먼트)
 */
function extractSegmentBreakdown(campaign = {}) {
  const list = Array.isArray(campaign?.quotaDatabase) ? campaign.quotaDatabase : [];
  if (list.length === 0) return {};

  const counts = {};
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const key = String(
      row.handledItems ||
      row.mainUse ||
      row.industry ||
      row.ageGroupLabel ||
      row.ageGroup ||
      row.region ||
      row.sido ||
      row.eupMyeon ||
      row.surveySubType ||
      row.selectionType ||
      '기타'
    ).trim();
    if (!key) continue;
    counts[key] = (counts[key] || 0) + 1;
  }

  return Object.fromEntries(
    Object.entries(counts)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 12)
  );
}

/**
 * 아카이브 보관용 캠페인 응답 가이드·기준점 핵심 요약 추출 (대용량 배열 제거)
 */
function extractPolicyDigest(campaign = {}) {
  const sType = String(campaign?.surveyType || 'kstat_store').trim();
  const digest = {};

  if (campaign.guidelineConfig?.surveyUrl) {
    digest.surveyUrl = campaign.guidelineConfig.surveyUrl;
  }
  if (campaign.kstatListUrl) {
    digest.listUrl = campaign.kstatListUrl;
  }

  if (sType === 'kstat_store' && campaign.masterBaseline) {
    const mb = campaign.masterBaseline;
    const sample = mb.groups?.group1 || mb.groups?.group2 || mb;
    digest.has3GroupBaseline = Boolean(mb.groups);
    for (const k of ['creditCardRatio', 'onnuriRatio', 'onnuriPaperRatio', 'nonLocalUnknownRate', 'profitMarginRate', 'rentAdoptionRate', 'debtAdoptionRate', 'employeeFamily']) {
      if (sample && sample[k] !== undefined) digest[k] = sample[k];
    }
    return digest;
  }

  const desc = getSurveyEngineDescriptor(sType);
  const rawPol = campaign[desc.policyKey] || campaign.surveyBlueprintPolicy || campaign.masterBaseline?.policy || null;
  if (rawPol && typeof rawPol === 'object') {
    const skipLargeKeys = new Set(['categoryRateOverrides', 'industryPolicies', 'ageGroups', 'rawMeta']);
    for (const [k, v] of Object.entries(rawPol)) {
      if (skipLargeKeys.has(k)) continue;
      if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) {
        digest[k] = v;
      } else if (Array.isArray(v) && v.length <= 10) {
        digest[k] = v;
      }
    }
  }

  return digest;
}

/**
 * 캠페인 객체를 영구 보관용 요약 레코드로 변환
 */
export function buildArchivedCampaignRecord(campaign, { reason = 'manual_archive', deletedQuotaFile = null } = {}) {
  const sType = String(campaign?.surveyType || 'kstat_store').trim();
  const desc = getSurveyEngineDescriptor(sType);
  const qSum = summarizeCampaignQuota(campaign);
  const nowIso = new Date().toISOString();

  const surveyorAccounts = Array.isArray(campaign.accounts) && campaign.accounts.length > 0
    ? campaign.accounts.map(a => a.loginId).filter(Boolean).join(', ')
    : (campaign.surveyorName || campaign.loginId || campaign.kstatLoginId || (Array.isArray(campaign.accountKeys) ? campaign.accountKeys.join(', ') : '') || '-');

  return {
    id: campaign.id,
    title: campaign.title || '무제 캠페인',
    description: campaign.description || '',
    surveyType: sType,
    surveyTypeLabel: desc.shortLabel || desc.label || sType,
    agencyLabel: desc.agencyLabel || '-',
    quotaType: campaign.quotaType || desc.quotaType || 'b2b',
    finalStatus: campaign.status || 'completed',
    surveyorAccounts,
    marketName: campaign.quotaConfig?.marketName || '',
    quotaSourceFile: campaign.quotaSourceFile || campaign.quotaConfig?.quotaFileName || '',
    deletedQuotaFile: deletedQuotaFile || null,
    googleSheetUrl: campaign.googleSheetUrl || '',
    createdAt: campaign.createdAt || null,
    completedAt: campaign.completedAt || qSum.latestCompletedAt || campaign.updatedAt || null,
    archivedAt: nowIso,
    archiveReason: reason,
    quotaStats: {
      totalRows: qSum.totalCount,
      completedRows: qSum.doneItemCount,
      selectedRows: qSum.selCount || undefined,
      selectedCompletedRows: qSum.doneSelCount || undefined,
      safeWaitingRows: Math.max(qSum.wait99Count, qSum.waitQqCount, qSum.waitDisCount, qSum.wait025Count, qSum.kbpiWaitCnt),
      excludedRows: qSum.excludedCount
    },
    segmentBreakdown: extractSegmentBreakdown(campaign),
    policyDigest: extractPolicyDigest(campaign)
  };
}

/**
 * 쿼터 파일을 삭제하기 전 요약 메타데이터 레코드 생성
 */
export function buildArchivedQuotaRecord(fileName, quotaDoc = {}, { reason = 'quota_cleanup' } = {}) {
  const rows = quotaDoc.data || quotaDoc.items || quotaDoc.rows || quotaDoc.results || [];
  const dist = {};
  let doneCount = 0;
  for (const r of rows) {
    if (!r || typeof r !== 'object') continue;
    const k = String(r.handledItems || r.industry || r.mainUse || r.region || '기타').trim();
    dist[k] = (dist[k] || 0) + 1;
    if (r.quotaStatus === 'completed' || r.quotaStatus === 'used' || r.status === '완료' || r.surveyCompleted === true) {
      doneCount++;
    }
  }

  return {
    fileName,
    title: quotaDoc.title || quotaDoc.name || fileName,
    marketName: quotaDoc.marketName || '',
    surveyType: quotaDoc.surveyType || (fileName.startsWith('quota_onnuri_') ? 'kstat_store' : ''),
    totalRows: rows.length,
    completedRows: doneCount,
    segmentBreakdown: Object.fromEntries(Object.entries(dist).sort((a, b) => b[1] - a[1]).slice(0, 12)),
    createdAt: quotaDoc.createdAt || null,
    updatedAt: quotaDoc.updatedAt || null,
    archivedAt: new Date().toISOString(),
    archiveReason: reason
  };
}

function upsertArchivedCampaignRecord(store, record) {
  const idx = store.archivedCampaigns.findIndex(r => r.id === record.id);
  if (idx >= 0) {
    store.archivedCampaigns[idx] = record;
  } else {
    store.archivedCampaigns.unshift(record);
  }
}

function upsertArchivedQuotaRecord(store, record) {
  const idx = store.archivedQuotas.findIndex(r => r.fileName === record.fileName);
  if (idx >= 0) {
    store.archivedQuotas[idx] = record;
  } else {
    store.archivedQuotas.unshift(record);
  }
}

/**
 * 단일 캠페인을 요약 아카이브에 백업하고 정산 스냅샷을 보호한 뒤 영구 삭제(재시드 방지 포함)
 */
export function archiveAndPurgeCampaign(campaignId, {
  CampaignStore,
  SettlementStore = null,
  quotasDir = null,
  deleteLinkedQuota = false,
  reason = 'manual_archive'
} = {}) {
  const campaign = CampaignStore.getCampaignById(campaignId);
  const store = loadArchiveStore();

  if (!campaign) {
    if (!store.purgedCampaignIds.includes(String(campaignId))) {
      store.purgedCampaignIds.push(String(campaignId));
      saveArchiveStore(store);
    }
    return { archived: false, alreadyMissing: true };
  }

  // 1. 정산 시스템 연동 프로젝트가 있다면 캠페인 삭제 전 최종 완료 건수 스냅샷 보존
  if (SettlementStore && typeof SettlementStore.snapshotArchivedCampaignStats === 'function') {
    try {
      SettlementStore.snapshotArchivedCampaignStats(campaign);
    } catch (err) {
      console.warn('[CampaignArchive] 정산 스냅샷 보존 경고:', err.message);
    }
  }

  // 2. 연결된 쿼터 파일도 함께 삭제 요청된 경우, 다른 활성 캠페인이 공유 중이지 않을 때만 요약 기록 후 삭제
  let deletedQuotaFile = null;
  if (deleteLinkedQuota && quotasDir) {
    const linkedFile = campaign.quotaSourceFile || campaign.quotaConfig?.quotaFileName || null;
    if (linkedFile) {
      const safeFile = path.basename(linkedFile);
      const otherUsing = CampaignStore.getAllCampaigns().some(c =>
        c.id !== campaign.id &&
        (c.quotaSourceFile === safeFile || c.quotaConfig?.quotaFileName === safeFile)
      );
      if (!otherUsing) {
        const qPath = resolveQuotaReadPath(safeFile, quotasDir);
        if (qPath && fs.existsSync(qPath)) {
          try {
            const qDoc = JSON.parse(fs.readFileSync(qPath, 'utf-8'));
            upsertArchivedQuotaRecord(store, buildArchivedQuotaRecord(safeFile, qDoc, { reason }));
          } catch (_) {}
          deleteQuotaFiles(safeFile, quotasDir);
          deletedQuotaFile = safeFile;
        }
      }
    }
  }

  // 3. 캠페인 요약 스냅샷 저장 + 재시드 차단 ID 등록
  const record = buildArchivedCampaignRecord(campaign, { reason, deletedQuotaFile });
  upsertArchivedCampaignRecord(store, record);
  if (!store.purgedCampaignIds.includes(String(campaign.id))) {
    store.purgedCampaignIds.push(String(campaign.id));
  }
  saveArchiveStore(store);

  // 4. 런타임 캠페인 DB에서 제거
  CampaignStore.deleteCampaign(campaign.id);

  return {
    archived: true,
    record,
    deletedQuotaFile
  };
}

/**
 * 다수 완료 캠페인 일괄 아카이브 백업 및 영구 정리
 */
export function bulkArchiveCampaigns({
  campaignIds = [],
  CampaignStore,
  SettlementStore = null,
  quotasDir = null,
  deleteLinkedQuota = false,
  isCampaignTaskRunning = () => false,
  reason = 'bulk_completed_cleanup'
} = {}) {
  const archivedRecords = [];
  const skippedRunningIds = [];
  const deletedQuotaFiles = [];

  CampaignStore.withDeferredFlush(() => {
    for (const rawId of campaignIds) {
      const id = String(rawId || '').trim();
      if (!id) continue;
      if (isCampaignTaskRunning(id)) {
        skippedRunningIds.push(id);
        continue;
      }
      const res = archiveAndPurgeCampaign(id, {
        CampaignStore,
        SettlementStore,
        quotasDir,
        deleteLinkedQuota,
        reason
      });
      if (res.archived && res.record) {
        archivedRecords.push(res.record);
        if (res.deletedQuotaFile) deletedQuotaFiles.push(res.deletedQuotaFile);
      }
    }
  });

  return {
    archivedCount: archivedRecords.length,
    archivedRecords,
    deletedQuotaFiles,
    skippedRunningIds
  };
}

/**
 * 완전히 종료된 `[전통시장 점포 경영 실태 (온누리)]` (`kstat_store` & `quota_onnuri_*`)
 * 누적 캠페인 및 온누리 점포 쿼터 자동 아카이브 백업 & 정리 마이그레이션
 *
 * - 주의: `kstat_assoc` (상인회 실태조사) 및 타 설문은 절대 건드리지 않습니다.
 */
export function runTerminatedTraditionalStoreCleanup({
  CampaignStore,
  SettlementStore = null,
  quotasDir = null,
  isCampaignTaskRunning = () => false
} = {}) {
  const store = loadArchiveStore();
  let archivedCampCount = 0;
  let archivedQuotaCount = 0;

  // 1. 1회성 런타임 `kstat_store` 종료 캠페인 자동 아카이브 & 정리
  if (!store.migrations.kstatStoreTerminatedCleanupV1) {
    const allCamps = CampaignStore.getAllCampaigns();
    const targetCamps = allCamps.filter(c => {
      if (!c || isCampaignTaskRunning(c.id)) return false;
      const sType = String(c.surveyType || '').trim().toLowerCase();
      if (sType === 'kstat_store' || sType === 'kstat') return true;
      if (!sType) {
        const title = String(c.title || '');
        const qFile = String(c.quotaSourceFile || c.quotaConfig?.quotaFileName || '');
        if (title.includes('상인회') || qFile.startsWith('quota_assoc_')) return false;
        return qFile.startsWith('quota_onnuri_') || Boolean(c.kstatLoginId) || Boolean(c.masterBaseline?.groups);
      }
      return false;
    });

    if (targetCamps.length > 0) {
      const res = bulkArchiveCampaigns({
        campaignIds: targetCamps.map(c => c.id),
        CampaignStore,
        SettlementStore,
        quotasDir,
        deleteLinkedQuota: true,
        isCampaignTaskRunning,
        reason: 'kstat_store_survey_terminated'
      });
      archivedCampCount = res.archivedCount;
    }

    // 구 시드 ID(`camp_kstat_anyang1_ug_30`)도 재시드 영구 차단
    if (!store.purgedCampaignIds.includes('camp_kstat_anyang1_ug_30')) {
      store.purgedCampaignIds.push('camp_kstat_anyang1_ug_30');
    }

    // 디스크(시드 또는 런타임)에 남아 있는 미연결 `quota_onnuri_*` 파일들도 요약 스냅샷 후 정리
    if (quotasDir) {
      const remainingCampaignFiles = new Set(
        CampaignStore.getAllCampaigns()
          .map(c => c.quotaSourceFile || c.quotaConfig?.quotaFileName)
          .filter(Boolean)
      );
      const onnuriEntries = listMergedQuotaFiles(quotasDir, '.json')
        .filter(e => e.fileName.startsWith('quota_onnuri_') && !remainingCampaignFiles.has(e.fileName));

      for (const entry of onnuriEntries) {
        try {
          const qDoc = JSON.parse(fs.readFileSync(entry.fullPath, 'utf-8'));
          upsertArchivedQuotaRecord(store, buildArchivedQuotaRecord(entry.fileName, qDoc, {
            reason: 'kstat_store_survey_terminated'
          }));
        } catch (_) {}
        deleteQuotaFiles(entry.fileName, quotasDir);
        archivedQuotaCount++;
      }
    }

    store.migrations.kstatStoreTerminatedCleanupV1 = true;
    saveArchiveStore(store);

    if (archivedCampCount > 0 || archivedQuotaCount > 0) {
      console.log(`[CampaignArchive] 종료된 전통시장 점포조사(온누리) 정리 완료: 캠페인 ${archivedCampCount}건, 온누리 쿼터 ${archivedQuotaCount}건 아카이브 요약 보관 후 삭제`);
    }
  }

  return { archivedCampCount, archivedQuotaCount };
}

export function deleteArchivedCampaignRecord(id) {
  const store = loadArchiveStore();
  const before = store.archivedCampaigns.length;
  store.archivedCampaigns = store.archivedCampaigns.filter(r => r.id !== String(id));
  if (store.archivedCampaigns.length !== before) {
    saveArchiveStore(store);
    return true;
  }
  return false;
}

export function archiveQuotaFileBeforeDelete(fileName, quotasDir, reason = 'user_quota_delete') {
  const safeFile = path.basename(String(fileName || ''));
  if (!safeFile || !quotasDir) return null;
  const qPath = resolveQuotaReadPath(safeFile, quotasDir);
  if (!qPath || !fs.existsSync(qPath)) return null;
  try {
    const qDoc = JSON.parse(fs.readFileSync(qPath, 'utf-8'));
    const store = loadArchiveStore();
    const record = buildArchivedQuotaRecord(safeFile, qDoc, { reason });
    upsertArchivedQuotaRecord(store, record);
    saveArchiveStore(store);
    return record;
  } catch (_) {
    return null;
  }
}

