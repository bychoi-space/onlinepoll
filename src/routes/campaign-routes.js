import fs from 'fs';
import path from 'path';
import * as CampaignStore from '../models/campaign.js';
import * as SettlementStore from '../models/settlement.js';
import { getSurveyArchiveCatalog } from '../config/survey-archive-catalog.js';
import {
  summarizeCampaignQuota,
  buildLightCampaignListItem,
  loadArchiveStore,
  archiveAndPurgeCampaign,
  bulkArchiveCampaigns,
  unmarkCampaignPurged,
  deleteArchivedCampaignRecord
} from '../services/campaign-archive.js';
import { exportBusinessesToExcel } from '../utils/excel.js';
import { getIndustryGroupKey } from '../engine/persona-builder.js';
import { getAgeGroupFromBirthYear } from '../engine/globalri-literacy-scraper.js';
import { SEOUL_PANEL_DEFAULT_GSHEET_URL } from '../utils/seoul-panel-answer-excel.js';
import {
  KBPI_DEFAULT_SHEET_URL,
  normalizeCategoryConfigs,
  persistKbpiQuotaDatabase,
  syncKbpiProgressToGoogleSheet
} from '../utils/kmac-kbpi-sheet-sync.js';
import {
  DEFAULT_KBPI_POLICY,
  recommendDefaultPurchaseExp
} from '../engine/kmac-kbpi-runner.js';
import {
  applyRealisticUsageRatesAcrossQuotaDb,
  isHardNoneForRespondent,
  scoreRespondentCategoryAffinity
} from '../config/kbpi-category-usage-rates.js';
import {
  MAX_CONCURRENT_TASKS,
  getActiveTasksList,
  isCampaignTaskRunning,
  checkCanSyncCampaign
} from '../services/task-manager.js';
import { resolveQuotaReadPath } from '../services/quota-storage.js';
import { writeJsonAtomicSync } from '../utils/atomic-file.js';
import { logger } from '../utils/logger.js';
import {
  buildKbpiResponseSummary,
  fetchReadOnlyKbpiCapiAnswers
} from '../utils/kbpi-response-summary.js';
import {
  RELIM_FORESTRY_MLIST_URL,
  RELIM_FORESTRY_SHEET_URL
} from '../engine/relim-forestry-scraper.js';
import {
  DIGITAL_LITERACY_6699_ADMIN_URL,
  DIGITAL_LITERACY_6699_GOOGLE_SHEET_URL,
  syncDigitalLiteracy6699Portal
} from '../engine/digital-literacy-6699-runner.js';
import {
  NUAC_PEACE_FORM_URL,
  NUAC_PEACE_SHEET_URL,
  DEFAULT_NUAC_PEACE_POLICY,
  fetchNuacPeaceSheetRows
} from '../engine/nuac-peace-interview-runner.js';

export function registerCampaignRoutes({
  app,
  dataDir,
  quotasDir,
  reportsDir,
  syncAssocCampaignToQuotaFile,
  ensureAssocCampaignQuotaFiles
}) {
  // 구버전/외부 북마크 호환을 위한 설문 블루프린트 안전 리다이렉트
  app.get('/survey-blueprint.html', (req, res) => {
    const id = req.query.id;
    return res.redirect(id ? `/survey-detail.html?id=${encodeURIComponent(String(id))}#section-master-blueprint` : '/index.html');
  });

  // 전체 캠페인 목록 조회 (무거운 quotaDatabase 원본을 제외하고 경량 quotaSummary만 반환하여 대시보드 로딩 즉시화)
  app.get('/api/campaigns', (req, res) => {
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0'
    });
    const includeFullQuota = String(req.query.includeQuota || '') === '1';
    const activeTasks = getActiveTasksList();
    const activeMap = new Map();
    activeTasks.forEach((t, idx) => {
      activeMap.set(t.campaignId, {
        ...t,
        slotNumber: idx + 1,
        maxConcurrency: MAX_CONCURRENT_TASKS
      });
    });

    const hasPendingPreCompletionQuotas = (camp) => {
      if (!camp || camp.manualCompleted || !Array.isArray(camp.quotaDatabase) || camp.quotaDatabase.length === 0) {
        return false;
      }
      const pool = camp.surveyType === 'hrc_energy'
        ? camp.quotaDatabase.filter(b => b && b.selectionType === '선정')
        : (camp.surveyType === 'relim_forestry'
          ? camp.quotaDatabase.filter(b => b && (b.effectiveRole === '선정(유효)' || b.effectiveRole === '예비(선정대체)'))
          : camp.quotaDatabase);
      return pool.some(b => {
        if (!b || b.isClosedBiz || b.substitutedByUid) return false;
        const qs = String(b.quotaStatus || '').trim();
        const st = String(b.status || '').trim();
        if (qs === 'excluded' || st.includes('인원초과')) return false;
        return qs === 'pilot_done' || /완료직전|검증대기|동의서대기|98%|99%/.test(st) || /98%|99%/.test(qs);
      });
    };

    const campaigns = CampaignStore.withDeferredFlush(() =>
      CampaignStore.getAllCampaigns().map(camp => {
        const liveTask = activeMap.get(camp.id) || null;
        if (!liveTask && camp.status === 'running') {
          CampaignStore.updateCampaign(camp.id, { status: 'ready' });
          camp = { ...camp, status: 'ready' };
        } else if (!liveTask && camp.status === 'completed' && hasPendingPreCompletionQuotas(camp)) {
          CampaignStore.updateCampaign(camp.id, { status: 'ready', completedAt: null });
          camp = { ...camp, status: 'ready', completedAt: null };
        }
        if (includeFullQuota) {
          return {
            ...camp,
            status: liveTask ? 'running' : camp.status,
            quotaSummary: summarizeCampaignQuota(camp),
            liveTask
          };
        }
        return buildLightCampaignListItem(camp, liveTask);
      })
    );
    res.json(campaigns);
  });

  // 새 캠페인 생성
  app.post('/api/campaigns', (req, res) => {
    const newCamp = CampaignStore.createCampaign(req.body);
    logger.info(`[캠페인 생성] "${newCamp.title}" (ID: ${newCamp.id})`);
    res.status(201).json(newCamp);
  });

  // 특정 캠페인 상세 조회
  app.get('/api/campaigns/:id', (req, res) => {
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0'
    });
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    // 현재 서버에서 실행 중인 캠페인이 아닌데 과거 비정상 종료·교차 오염 등으로
    // quotaStatus === 'running' 또는 campaign.status === 'running'이 남아있는 경우 즉시 'ready'로 자동 보정
    const isThisCampaignRunning = isCampaignTaskRunning(campaign.id);
    if (!isThisCampaignRunning) {
      let fixedStaleRunning = false;
      if (Array.isArray(campaign.quotaDatabase)) {
        campaign.quotaDatabase.forEach(item => {
          if (item && item.quotaStatus === 'running') {
            item.quotaStatus = 'ready';
            fixedStaleRunning = true;
          }
        });
      }
      const prematureCompleted =
        campaign.status === 'completed' &&
        !campaign.manualCompleted &&
        Array.isArray(campaign.quotaDatabase) &&
        campaign.quotaDatabase.some(b => {
          if (!b || b.isClosedBiz || b.substitutedByUid) return false;
          if (campaign.surveyType === 'hrc_energy' && b.selectionType !== '선정') return false;
          if (campaign.surveyType === 'relim_forestry' && b.effectiveRole !== '선정(유효)' && b.effectiveRole !== '예비(선정대체)') return false;
          const qs = String(b.quotaStatus || '').trim();
          const st = String(b.status || '').trim();
          if (qs === 'excluded' || st.includes('인원초과')) return false;
          return qs === 'pilot_done' || /완료직전|검증대기|동의서대기|98%|99%/.test(st) || /98%|99%/.test(qs);
        });
      if (fixedStaleRunning || campaign.status === 'running' || prematureCompleted) {
        const nextStatus = (campaign.status === 'running' || prematureCompleted) ? 'ready' : campaign.status;
        CampaignStore.updateCampaign(campaign.id, {
          quotaDatabase: campaign.quotaDatabase,
          status: nextStatus,
          ...(prematureCompleted ? { completedAt: null } : {})
        });
        campaign.status = nextStatus;
        if (prematureCompleted) campaign.completedAt = null;
      }
    }

    res.json(campaign);
  });

  // 캠페인 정보 수정 (1차/2차 설정 저장)
  app.put('/api/campaigns/:id', (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    // kstatLoginId가 변경되었을 때 quotaDatabase 각 항목의 surveyorAccount도 함께 동기화
    if (req.body.kstatLoginId && Array.isArray(campaign.quotaDatabase)) {
      const newSurveyor = String(req.body.kstatLoginId).trim();
      campaign.quotaDatabase.forEach(q => {
        q.surveyorAccount = newSurveyor;
      });
      req.body.quotaDatabase = campaign.quotaDatabase;
    }

    const updated = CampaignStore.updateCampaign(req.params.id, req.body);
    res.json(updated);
  });

  // 캠페인 수동 마감(완료된 설문 보관함 즉시 이동) ⇄ 진행 목록 복원 토글
  app.post('/api/campaigns/:id/completion-archive', (req, res) => {
    const targetId = String(req.params.id || '').trim();
    const campaign = CampaignStore.getCampaignById(targetId);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }
    if (isCampaignTaskRunning(targetId)) {
      return res.status(409).json({
        error: '현재 자동 배치가 가동 중인 캠페인은 먼저 배치를 중지한 후 완료 보관함으로 이동해 주세요.'
      });
    }

    const action = String(req.body?.action || '').trim();
    const moveToArchive = action === 'move_to_archive' || (action !== 'restore_to_active' && req.body?.archived === true);
    const nowIso = new Date().toISOString();

    let updated;
    if (moveToArchive) {
      updated = CampaignStore.updateCampaign(targetId, {
        status: 'completed',
        manualCompleted: true,
        manualArchivedToVault: true,
        manualReopened: false,
        manualCompletedAt: nowIso,
        completedAt: campaign.completedAt || nowIso
      });
      logger.info(`[완료 보관함 이동] "${campaign.title}" (ID: ${targetId}) 캠페인을 수동 마감하여 완료된 설문 보관함으로 이동했습니다.`);
    } else {
      updated = CampaignStore.updateCampaign(targetId, {
        status: 'ready',
        manualCompleted: false,
        manualArchivedToVault: false,
        manualReopened: true,
        manualCompletedAt: null,
        completedAt: null
      });
      logger.info(`[진행 목록 복원] "${campaign.title}" (ID: ${targetId}) 캠페인을 완료 보관함에서 진행·대기 목록으로 복원했습니다.`);
    }

    res.json({
      success: true,
      action: moveToArchive ? 'move_to_archive' : 'restore_to_active',
      campaign: buildLightCampaignListItem(updated, null)
    });
  });

  // 캠페인 삭제 (삭제 전 요약 메타데이터·기준점 아카이브 백업, 정산 스냅샷 보호 및 시드 자동 부활 차단)
  app.delete('/api/campaigns/:id', (req, res) => {
    const targetId = String(req.params.id || '').trim();
    if (isCampaignTaskRunning(targetId)) {
      return res.status(409).json({ error: '현재 자동 배치가 실행 중인 캠페인은 먼저 중지한 후 삭제해 주세요.' });
    }
    const deleteLinkedQuota = String(req.query.deleteQuota || '') === '1';
    const result = archiveAndPurgeCampaign(targetId, {
      CampaignStore,
      SettlementStore,
      quotasDir,
      deleteLinkedQuota,
      reason: 'user_delete'
    });
    res.json({
      message: '캠페인 진행 요약이 아카이브에 보관된 후 삭제되었습니다.',
      archived: result.archived,
      deletedQuotaFile: result.deletedQuotaFile || null
    });
  });

  // [설문 아카이브 API] 18종 설문 마스터 히스토리·가이드 카탈로그 + 정리된 캠페인/쿼터 요약 기록 조회
  app.get('/api/archive/overview', (_req, res) => {
    res.set({
      'Cache-Control': 'no-store, no-cache, must-revalidate, proxy-revalidate',
      'Pragma': 'no-cache',
      'Expires': '0'
    });
    const store = loadArchiveStore();
    res.json({
      catalog: getSurveyArchiveCatalog(),
      archivedCampaigns: store.archivedCampaigns || [],
      archivedQuotas: store.archivedQuotas || [],
      purgedCampaignIds: store.purgedCampaignIds || []
    });
  });

  // [설문 아카이브 API] 완료된 과거 캠페인 선택/일괄 요약 아카이브 보관 및 영구 삭제
  app.post('/api/archive/campaigns/bulk-purge', (req, res) => {
    const rawIds = Array.isArray(req.body?.campaignIds) ? req.body.campaignIds : [];
    const deleteLinkedQuota = Boolean(req.body?.deleteLinkedQuota);
    if (rawIds.length === 0) {
      return res.status(400).json({ error: '아카이브 정리할 캠페인을 1개 이상 선택해 주세요.' });
    }
    const result = bulkArchiveCampaigns({
      campaignIds: rawIds,
      CampaignStore,
      SettlementStore,
      quotasDir,
      deleteLinkedQuota,
      isCampaignTaskRunning,
      reason: 'bulk_completed_cleanup'
    });
    logger.info(`[아카이브 정리] 완료 캠페인 ${result.archivedCount}건 요약 보관 후 삭제 완료 (연결 쿼터 정리: ${result.deletedQuotaFiles.length}건)`);
    res.json({
      success: true,
      ...result
    });
  });

  // [설문 아카이브 API] 삭제되어 재시드가 차단된 캠페인 ID의 자동 시드 복원 허용
  app.post('/api/archive/restore-seed/:id', (req, res) => {
    const restored = unmarkCampaignPurged(req.params.id);
    res.json({
      success: true,
      restored,
      message: restored
        ? '해당 시드 캠페인의 재시드 차단이 해제되었습니다. (다음 서버 기동 시 시드 파일이 존재하면 복원됩니다.)'
        : '차단 목록에 없는 캠페인 ID입니다.'
    });
  });

  // [설문 아카이브 API] 보관된 런타임 캠페인 요약 스냅샷 개별 삭제
  app.delete('/api/archive/records/:id', (req, res) => {
    const removed = deleteArchivedCampaignRecord(req.params.id);
    if (!removed) {
      return res.status(404).json({ error: '해당 아카이브 요약 기록을 찾을 수 없습니다.' });
    }
    res.json({ success: true, message: '아카이브 요약 기록이 삭제되었습니다.' });
  });

  // 캠페인 쿼터 DB 업데이트 (대표자 성별, 나이, 점포 수동 추가, 개별 슬롯 URL 수정 및 보관 파일 동기화)
  app.put('/api/campaigns/:id/quota', (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    const { quotaDatabase } = req.body;
    if (!Array.isArray(quotaDatabase)) {
      return res.status(400).json({ error: 'quotaDatabase는 배열이어야 합니다.' });
    }

    const isAssoc = (campaign.surveyType === 'kstat_assoc');
    quotaDatabase.forEach((item, idx) => {
      item.index = idx + 1;
      item.seq = idx + 1;
      if (item.slotUrl && String(item.slotUrl).trim()) {
        let cleanUrl = String(item.slotUrl).trim();
        if (!/^https?:\/\//i.test(cleanUrl) && /^[A-Za-z0-9_-]{6,20}$/.test(cleanUrl)) {
          cleanUrl = isAssoc
            ? `https://kstat.surveys.kr/2026/P26042401A/index.asp?KID=${cleanUrl}&type=tapi&prid=2026070801&mnid=900001364&srt=1`
            : `https://kstat.surveys.kr/2026/P26042401B/index.asp?KID=${cleanUrl}&type=tapi&prid=2026070802&mnid=900001346&srt=1`;
        }
        item.slotUrl = cleanUrl;
        item.surveyUrl = cleanUrl;
        const kidMatch = cleanUrl.match(/[?&]KID=([^&#\s]+)/i);
        if (kidMatch) {
          item.ranId = kidMatch[1];
          if (!item.evalUrl) {
            item.evalUrl = isAssoc
              ? `https://kstat.surveys.kr/2026/P26042401AA/index.asp?KID=${item.ranId}&type=tapi&prid=2026070801&mnid=900001364&srt=2`
              : `https://kstat.surveys.kr/2026/P26042401BA/index.asp?KID=${item.ranId}&type=tapi&prid=2026070802&mnid=900001346&srt=2`;
          }
        }
        if (!item.slotIndex) item.slotIndex = idx + 1;
        if (!item.slotExtra) item.slotExtra = `(${idx})추가`;
      }
    });

    // 1. 캠페인 쿼터 DB 갱신
    const updatedCamp = CampaignStore.updateCampaign(campaign.id, { quotaDatabase });
    logger.broadcast({
      type: 'QUOTA_UPDATED',
      campaignId: campaign.id,
      quotaSummary: summarizeCampaignQuota(updatedCamp || { ...campaign, quotaDatabase }),
      quotaDatabase
    });

    // 2. 연관된 쿼터 파일(JSON & XLSX)만 선별 동기화 (무관한 대용량 쿼터 파일 스캔 방지 및 O(1) 매칭)
    try {
      const rawLinkedFile = campaign.quotaConfig?.quotaFileName || campaign.quotaSourceFile || campaign.quotaFileName || null;
      let targetFiles = [];
      if (rawLinkedFile) {
        const safeLinked = path.basename(rawLinkedFile);
        if (fs.existsSync(path.join(quotasDir, safeLinked))) {
          targetFiles = [safeLinked];
        }
      } else if (campaign.quotaConfig?.marketName) {
        const targetMarket = String(campaign.quotaConfig.marketName).trim();
        if (targetMarket) {
          targetFiles = fs.readdirSync(quotasDir).filter(f => f.endsWith('.json') && f.includes(targetMarket));
        }
      }

      if (targetFiles.length > 0) {
        const campByUid = new Map();
        const campByBizNo = new Map();
        const campBySeq = new Map();
        const campByName = new Map();
        const nameCounts = new Map();
        for (const c of quotaDatabase) {
          if (!c || typeof c !== 'object') continue;
          if (c.companyName) {
            const nk = String(c.companyName);
            nameCounts.set(nk, (nameCounts.get(nk) || 0) + 1);
          }
        }
        for (const c of quotaDatabase) {
          if (!c || typeof c !== 'object') continue;
          if (c.uid) campByUid.set(String(c.uid), c);
          if (c.bizNumber) campByBizNo.set(String(c.bizNumber), c);
          const seqNo = Number(c.seq || c.index || 0);
          if (seqNo > 0) campBySeq.set(seqNo, c);
          if (c.companyName && nameCounts.get(String(c.companyName)) === 1) {
            campByName.set(String(c.companyName), c);
          }
        }

        const syncKeys = [
          'companyName', 'industry', 'bizNumber', 'ceoName', 'respondentName', 'ceoGender', 'ceoAge',
          'phone', 'openDate', 'address', 'handledItems', 'mainProducts',
          'capiResid', 'uid', 'status', 'quotaStatus', 'progress',
          'slotUrl', 'surveyUrl', 'evalUrl', 'slotIndex', 'slotExtra', 'ranId', 'customGuide'
        ];

        for (const qf of targetFiles) {
          const qPath = path.join(quotasDir, qf);
          const qContent = JSON.parse(fs.readFileSync(qPath, 'utf-8'));
          if (Array.isArray(qContent.data) && qContent.data.length > 0) {
            let matched = false;
            const sameLengthSeqSync = qContent.data.length === quotaDatabase.length;
            const existingUidSet = new Set();
            const existingBizSet = new Set();
            const existingNameSet = new Set();

            for (const qItem of qContent.data) {
              const qSeq = Number(qItem.seq || qItem.index || 0);
              const seqCandidate = (sameLengthSeqSync && qSeq > 0) ? campBySeq.get(qSeq) : null;
              const matchedCampItem =
                (qItem.uid && campByUid.get(String(qItem.uid))) ||
                (qItem.bizNumber && campByBizNo.get(String(qItem.bizNumber))) ||
                seqCandidate ||
                (qItem.companyName && campByName.get(String(qItem.companyName))) ||
                null;

              if (matchedCampItem) {
                for (const k of syncKeys) {
                  if (matchedCampItem[k] !== undefined) qItem[k] = matchedCampItem[k];
                }
                matched = true;
              }

              if (qItem.uid) existingUidSet.add(String(qItem.uid));
              if (qItem.bizNumber) existingBizSet.add(String(qItem.bizNumber));
              if (qItem.companyName) existingNameSet.add(String(qItem.companyName));
            }

            // 캠페인에서 수동 추가된 신규 점포도 연결된 원본 쿼터 파일에 반영
            for (const cItem of quotaDatabase) {
              if (!cItem || !cItem.companyName) continue;
              const existsInFile =
                (cItem.uid && existingUidSet.has(String(cItem.uid))) ||
                (cItem.bizNumber && existingBizSet.has(String(cItem.bizNumber))) ||
                existingNameSet.has(String(cItem.companyName));

              if (!existsInFile) {
                const newSeq = qContent.data.length + 1;
                qContent.data.push({
                  seq: newSeq,
                  source: cItem.source || 'MANUAL_USER_ADDED',
                  marketName: cItem.marketName || qContent.marketName || '전통시장',
                  companyName: cItem.companyName,
                  industry: cItem.industry || '기타소매',
                  bizNumber: cItem.bizNumber || '',
                  ceoName: cItem.ceoName || null,
                  ceoGender: cItem.ceoGender || null,
                  ceoAge: cItem.ceoAge || null,
                  phone: cItem.phone || null,
                  openDate: cItem.openDate || null,
                  address: cItem.address || null,
                  handledItems: cItem.handledItems || cItem.industry || '기타소매',
                  mainProducts: cItem.mainProducts || null,
                  status: cItem.status || '정상가맹',
                  paperAccepted: cItem.paperAccepted || 'Y',
                  digitalAccepted: cItem.digitalAccepted || 'Y',
                  ...(cItem.slotUrl ? {
                    slotUrl: cItem.slotUrl,
                    surveyUrl: cItem.surveyUrl || cItem.slotUrl,
                    evalUrl: cItem.evalUrl || null,
                    slotIndex: cItem.slotIndex || newSeq,
                    slotExtra: cItem.slotExtra || `(${newSeq - 1})추가`,
                    ranId: cItem.ranId || null
                  } : {})
                });
                if (cItem.uid) existingUidSet.add(String(cItem.uid));
                if (cItem.bizNumber) existingBizSet.add(String(cItem.bizNumber));
                existingNameSet.add(String(cItem.companyName));
                matched = true;
              }
            }

            if (matched) {
              qContent.count = qContent.data.length;
              qContent.updatedAt = new Date().toISOString();
              writeJsonAtomicSync(qPath, qContent);
              const xlsxPath = path.join(quotasDir, qf.replace('.json', '.xlsx'));
              exportBusinessesToExcel({
                data: qContent.data,
                columns: qContent.columns,
                filePath: xlsxPath
              });
              logger.info(`[쿼터 동기화] "${qf}" 및 Excel 동기화 완료`);
            }
          }
        }
      }
    } catch (syncErr) {
      logger.warn('[쿼터 동기화 경고]', syncErr.message);
    }

    logger.success(`[캠페인 쿼터 갱신] "${campaign.title}" 쿼터 DB ${quotaDatabase.length}건 저장 완료!`);
    res.json({ success: true, message: '쿼터 DB가 성공적으로 업데이트되었습니다.', count: quotaDatabase.length, quotaDatabase });
  });

  // 마스터 설문 블루프린트 조회 API
  app.get('/api/campaigns/:id/blueprint', (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    // 상인회 조사 전용 블루프린트 분기 (완전 격리)
    if (campaign.surveyType === 'kstat_assoc') {
      const assocBlueprintPath = path.join(dataDir, 'kstat_assoc_blueprint.json');
      let assocBlueprint = null;
      if (fs.existsSync(assocBlueprintPath)) {
        try {
          assocBlueprint = JSON.parse(fs.readFileSync(assocBlueprintPath, 'utf-8'));
        } catch (err) {
          console.error('상인회 블루프린트 파일 파싱 실패:', err);
        }
      }
      if (!assocBlueprint) {
        assocBlueprint = {
          surveyId: 'kstat_merchant_assoc_2026',
          title: '2025년 기준 전통시장·상점가 및 점포경영 실태조사 (B.상인회조사)',
          defaultPolicy: {
            F5_emptyStoreReason: '1',
            F6_emptyStorePolicy: '1',
            G1_overchargeReason: '1',
            G2_overchargeSolution: '1',
            G3_program: '2',
            G3_famousStore: '2',
            G3_nightLight: '2',
            G3_tourLink: '2',
            G3_communitySpace: '1',
            G3_certifiedStoreCount: '0',
            G4_cooling_aircon: true,
            G4_cooling_fan: true,
            G4_cooling_arcade: true,
            G4_heating_warmAir: true,
            G4_flood_pump: true,
            G4_flood_wall: false,
            G4_flood_activity_2025: true,
            G4_flood_activity_2026: true,
            eval_H1_1_cleanliness: 4,
            eval_H1_2_entrance: 4,
            eval_H1_3_parking: 3,
            eval_H1_4_floor: 4,
            eval_H1_jitter: true,
            eval_H2_1_specialStreet: '2',
            eval_H2_1_customText: '먹거리 및 패션 특화골목',
            eval_H2_2_specialProduct: '2',
            eval_H2_2_customText: '지역 대표 먹거리 및 신선식품',
            eval_H2_3_brandMark: '2',
            eval_H2_3_customText: '',
            eval_H2_4_brandUsage: '2',
            eval_H2_4_customText: ''
          }
        };
      }
      const effectivePolicy = {
        ...(assocBlueprint.defaultPolicy || {}),
        ...(campaign.assocPolicy || {})
      };
      return res.json({
        surveyType: 'kstat_assoc',
        blueprint: assocBlueprint,
        policy: effectivePolicy,
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length
      });
    }

    // 메트릭스 패널조사 전용 블루프린트 분기 (완전 격리 + 8대 업종별 맞춤 가이드 및 통계)
    if (campaign.surveyType === 'metrix_panel') {
      const metrixBlueprintPath = path.join(dataDir, 'metrix_survey_blueprint.json');
      let metrixBlueprint = null;
      if (fs.existsSync(metrixBlueprintPath)) {
        try {
          metrixBlueprint = JSON.parse(fs.readFileSync(metrixBlueprintPath, 'utf-8'));
        } catch (err) {
          console.error('메트릭스 블루프린트 파일 파싱 실패:', err);
        }
      }
      const defaultPol = metrixBlueprint?.defaultPolicy || {};
      const savedPol = campaign.metrixPolicy || campaign.masterBaseline?.policy || {};
      const defaultIndPols = defaultPol.industryPolicies || {};
      const savedIndPols = savedPol.industryPolicies || {};
      const mergedIndustryPolicies = {};
      const indKeys = ['ind_1', 'ind_2', 'ind_3', 'ind_5', 'ind_6', 'ind_7', 'ind_8', 'ind_9'];
      indKeys.forEach(k => {
        mergedIndustryPolicies[k] = {
          ...(defaultIndPols[k] || {}),
          ...(savedIndPols[k] || {})
        };
      });

      const industryStats = {
        ind_1: { key: 'ind_1', code: '1.제조업', label: '1. 제조업', count: 0, stores: [] },
        ind_2: { key: 'ind_2', code: '2.건설업', label: '2. 건설업', count: 0, stores: [] },
        ind_3: { key: 'ind_3', code: '3.도매 및 소매업', label: '3. 도매 및 소매업', count: 0, stores: [] },
        ind_5: { key: 'ind_5', code: '5.음식 및 주점업', label: '5. 음식 및 주점업', count: 0, stores: [] },
        ind_6: { key: 'ind_6', code: '6.전문, 과학 및 기술 서비스업', label: '6. 전문·과학·기술 서비스업', count: 0, stores: [] },
        ind_7: { key: 'ind_7', code: '7.교육 서비스업', label: '7. 교육 서비스업', count: 0, stores: [] },
        ind_8: { key: 'ind_8', code: '8.예술, 스포츠 및 여가 관련 서비스업', label: '8. 예술·스포츠·여가 서비스업', count: 0, stores: [] },
        ind_9: { key: 'ind_9', code: '9.수리 및 개인 서비스업', label: '9. 수리 및 개인 서비스업', count: 0, stores: [] }
      };
      (campaign.quotaDatabase || []).forEach(q => {
        const s = String(q.industry || '').trim();
        let ik = q.industryKey || 'ind_3';
        if (!industryStats[ik]) {
          if (s.startsWith('1.') || s.includes('제조')) ik = 'ind_1';
          else if (s.startsWith('2.') || s.includes('건설')) ik = 'ind_2';
          else if (s.startsWith('3.') || s.includes('도매') || s.includes('소매')) ik = 'ind_3';
          else if (s.startsWith('5.') || s.includes('음식') || s.includes('주점')) ik = 'ind_5';
          else if (s.startsWith('6.') || s.includes('전문') || s.includes('과학') || s.includes('기술')) ik = 'ind_6';
          else if (s.startsWith('7.') || s.includes('교육')) ik = 'ind_7';
          else if (s.startsWith('8.') || s.includes('예술') || s.includes('스포츠') || s.includes('여가')) ik = 'ind_8';
          else if (s.startsWith('9.') || s.includes('수리') || s.includes('개인')) ik = 'ind_9';
          else ik = 'ind_3';
        }
        if (industryStats[ik]) {
          industryStats[ik].count++;
          industryStats[ik].stores.push(`${q.companyName}(${q.surveyorId || '-'})`);
        }
      });

      const effectivePolicy = {
        ...defaultPol,
        ...savedPol,
        industryPolicies: mergedIndustryPolicies
      };
      return res.json({
        surveyType: 'metrix_panel',
        blueprint: metrixBlueprint,
        policy: effectivePolicy,
        industryPolicies: mergedIndustryPolicies,
        industryStats,
        googleSheetUrl: campaign.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1rp3yBon3PEHrSc71v_j_rs9zdQP2Vv_WS4chL5AUrUM/edit?gid=1453131911#gid=1453131911',
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: !!campaign.metrixPolicy
      });
    }

    // 메트릭스 서울시 소상공인 사업체 패널조사(5차) 전용 블루프린트 분기
    if (campaign.surveyType === 'metrix_seoul_panel') {
      const defaultSeoulPolicy = {
        preserveExistingInputs: true,
        haltBeforeFinalSubmit: true,
        B8: '2',
        M1_ranks: ['6', '12', '5'],
        M2_ranks: ['2', '3'],
        M3_ranks: ['5', '2', '7'],
        N1_1: '2',
        N1_2: '3',
        N1_3: '2',
        N1_4: '4',
        N1_6: '3',
        N1_7: '4',
        N2_1_1: '2',
        N2_1_2: '3',
        N2_2_1: '2',
        N2_2_2: '3',
        N2_3_1: '3',
        N2_3_2: '4',
        N3_ranks: ['1', '2'],
        N4: '2',
        N5: '3',
        N6: '1',
        N6_1_1: '2',
        N6_1_2: '1',
        N6_1_3: '2',
        O1: '1'
      };
      const effectivePolicy = {
        ...defaultSeoulPolicy,
        ...(campaign.surveyBlueprintPolicy || campaign.masterBaseline?.policy || {})
      };
      return res.json({
        surveyType: 'metrix_seoul_panel',
        blueprint: {
          title: '(신규/유지) 2026년 서울시 소상공인 사업체 패널조사(5차)',
          defaultPolicy: defaultSeoulPolicy
        },
        policy: effectivePolicy,
        googleSheetUrl: campaign.googleSheetUrl || SEOUL_PANEL_DEFAULT_GSHEET_URL,
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: true
      });
    }

    // 코나체인 화성특례시 청소년 설문조사 전용 블루프린트 분기 (완전 격리)
    if (campaign.surveyType === 'kona_youth') {
      const konaBlueprintPath = path.join(dataDir, 'kona_youth_blueprint.json');
      let konaBlueprint = null;
      if (fs.existsSync(konaBlueprintPath)) {
        try {
          konaBlueprint = JSON.parse(fs.readFileSync(konaBlueprintPath, 'utf-8'));
        } catch (err) {
          console.error('코나체인 블루프린트 파일 파싱 실패:', err);
        }
      }
      const effectivePolicy = {
        ...(konaBlueprint?.defaultPolicy || {}),
        ...(campaign.konaPolicy || {})
      };
      return res.json({
        surveyType: 'kona_youth',
        blueprint: konaBlueprint,
        policy: effectivePolicy,
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: !!campaign.konaPolicy
      });
    }

    // 한국리서치 TAPI 2025년 기준 에너지총조사 [건물 부문] 전용 블루프린트 분기 (완전 격리)
    if (campaign.surveyType === 'hrc_energy') {
      const hrcBlueprintPath = path.join(dataDir, 'hrc_energy_blueprint.json');
      let hrcBlueprint = null;
      if (fs.existsSync(hrcBlueprintPath)) {
        try {
          hrcBlueprint = JSON.parse(fs.readFileSync(hrcBlueprintPath, 'utf-8'));
        } catch (err) {
          console.error('에너지총조사 블루프린트 파일 파싱 실패:', err);
        }
      }
      const effectivePolicy = {
        ...(hrcBlueprint?.defaultPolicy || {}),
        ...(campaign.hrcEnergyPolicy || {})
      };
      return res.json({
        surveyType: 'hrc_energy',
        energySector: campaign.energySector || 'building',
        blueprint: hrcBlueprint,
        policy: effectivePolicy,
        campaignTitle: campaign.title,
        googleSheetUrl: campaign.googleSheetUrl || '',
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: !!campaign.hrcEnergyPolicy
      });
    }

    // 글로벌리서치 제5차 성인문해능력조사 (GR20260618-1-001-02 / SNUM 5963) 나이대별 그룹 가이드 분기
    if (campaign.surveyType === 'globalri_literacy') {
      const globalriBlueprintPath = path.join(dataDir, 'globalri_literacy_blueprint.json');
      let globalriBlueprint = null;
      if (fs.existsSync(globalriBlueprintPath)) {
        try {
          globalriBlueprint = JSON.parse(fs.readFileSync(globalriBlueprintPath, 'utf-8'));
        } catch (err) {
          console.error('성인문해능력조사 블루프린트 파싱 실패:', err);
        }
      }
      const defaultPolicy = globalriBlueprint?.defaultPolicy || { ageGroups: {} };
      const savedPolicy = campaign.globalriLiteracyPolicy || campaign.masterBaseline?.policy || campaign.masterBaseline || {};
      const mergedAgeGroups = {};
      const ageKeys = ['age20', 'age30', 'age40', 'age50', 'age60', 'age70'];
      ageKeys.forEach(k => {
        mergedAgeGroups[k] = {
          ...(defaultPolicy.ageGroups?.[k] || {}),
          ...(savedPolicy.ageGroups?.[k] || savedPolicy.groups?.[k] || {})
        };
      });

      const ageGroupStats = {
        age20: { key: 'age20', label: '20대 (18~29세)', shortLabel: '20대', count: 0, members: [] },
        age30: { key: 'age30', label: '30대 (30~39세)', shortLabel: '30대', count: 0, members: [] },
        age40: { key: 'age40', label: '40대 (40~49세)', shortLabel: '40대', count: 0, members: [] },
        age50: { key: 'age50', label: '50대 (50~59세)', shortLabel: '50대', count: 0, members: [] },
        age60: { key: 'age60', label: '60대 (60~69세)', shortLabel: '60대', count: 0, members: [] },
        age70: { key: 'age70', label: '70대 이상 (70세~)', shortLabel: '70대 이상', count: 0, members: [] }
      };
      (campaign.quotaDatabase || []).forEach(q => {
        const ageInfo = getAgeGroupFromBirthYear(q.birthYear || (2026 - (q.age || q.ceoAge || 40)));
        const rawKey = String(q.ageGroupKey || q.ageGroup || '');
        const gk = /^age(20|30|40|50|60|70)$/.test(rawKey)
          ? rawKey
          : (ageInfo.ageGroup || 'age50');
        if (ageGroupStats[gk]) {
          ageGroupStats[gk].count++;
          ageGroupStats[gk].members.push(`${q.memberName || q.respondentName || q.ceoName || q.companyName}(${q.age || ageInfo.age}세/LID ${q.lid || '-'})`);
        }
      });

      const effectivePolicy = {
        ...defaultPolicy,
        ...savedPolicy,
        ageGroups: mergedAgeGroups
      };

      return res.json({
        surveyType: 'globalri_literacy',
        blueprint: globalriBlueprint,
        policy: effectivePolicy,
        ageGroups: mergedAgeGroups,
        ageGroupStats,
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: !!(campaign.globalriLiteracyPolicy || campaign.masterBaseline)
      });
    }

    // 2025년 기준 산림·정원산업조사(relim_forestry / S21629axjxr5) 전용 블루프린트 분기
    if (campaign.surveyType === 'relim_forestry') {
      const relimBpPath = path.join(dataDir, 'relim_forestry_blueprint.json');
      let relimBlueprint = {
        title: '[한국산림복지진흥원·한국임업진흥원] 2025년 기준 산림·정원산업조사',
        defaultPolicy: {
          stopBeforeFinalSubmit: true,
          haltOnUnhandledSubjective: true,
          autoSyncGoogleSheet: true,
          ksic100PercentCodes: ['46101', '46104'],
          subjectiveMaxChars: 10
        },
        stages: []
      };
      if (fs.existsSync(relimBpPath)) {
        try {
          relimBlueprint = JSON.parse(fs.readFileSync(relimBpPath, 'utf-8'));
        } catch (err) {
          logger.warn(`[RelimBlueprint] 파싱 경고: ${err.message}`);
        }
      }
      const effectivePolicy = {
        ...(relimBlueprint.defaultPolicy || {}),
        ...(campaign.relimPolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline?.policy || {})
      };
      return res.json({
        surveyType: 'relim_forestry',
        policy: effectivePolicy,
        blueprint: relimBlueprint,
        googleSheetUrl: campaign.googleSheetUrl || RELIM_FORESTRY_SHEET_URL,
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: !!(campaign.relimPolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline)
      });
    }

    // 2026년 에너지총조사 (수송부문 - 자가용·관용차, SNUM=6470) 전용 블루프린트 분기
    if (campaign.surveyType === 'energy_transport_private') {
      const etpBpPath = path.join(dataDir, 'energy_transport_private_blueprint.json');
      let etpBlueprint = {
        title: '2026년 에너지총조사 수송부문 실태조사 (자가용·관용차)',
        defaultPolicy: {
          stopBeforeComplete: true,
          loginId: campaign.loginId || 'A105',
          loginPw: campaign.loginPw || campaign.loginId || 'A105'
        },
        stages: []
      };
      if (fs.existsSync(etpBpPath)) {
        try {
          etpBlueprint = JSON.parse(fs.readFileSync(etpBpPath, 'utf-8'));
        } catch (err) {
          logger.warn(`[EnergyTransportBlueprint] 파싱 경고: ${err.message}`);
        }
      }
      const effectivePolicy = {
        ...(etpBlueprint.defaultPolicy || {}),
        loginId: campaign.loginId || 'A105',
        loginPw: campaign.loginPw || campaign.loginId || 'A105',
        ...(campaign.energyTransportPolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline?.policy || {})
      };
      return res.json({
        surveyType: 'energy_transport_private',
        policy: effectivePolicy,
        blueprint: etpBlueprint,
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: !!(campaign.energyTransportPolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline)
      });
    }

    // 2026년 에너지총조사 (수송부문 - 영업용 개인택시·개인화물, PID=S21756wrhm32) 전용 블루프린트 분기
    if (campaign.surveyType === 'energy_transport_commercial') {
      const etcBpPath = path.join(dataDir, 'energy_transport_commercial_blueprint.json');
      let etcBlueprint = {
        title: '2026년 에너지총조사 수송부문 실태조사 (개인택시·개인화물)',
        defaultPolicy: {
          stopBeforeComplete: true,
          loginId: campaign.loginId || 'A105',
          loginPw: campaign.loginPw || campaign.loginId || 'A105',
          taxiEvSharePct: 25,
          kmScalePct: 100,
          effScalePct: 100,
          e1DefaultPolicy: 'AUTO',
          e3PrimaryPair: '5,6',
          e4FreightPolicy: '1',
          e5HydrogenPolicy: '1',
          e6TaxiTechPolicy: '2',
          e7TireGradePolicy: '3'
        },
        stages: []
      };
      if (fs.existsSync(etcBpPath)) {
        try {
          etcBlueprint = JSON.parse(fs.readFileSync(etcBpPath, 'utf-8'));
        } catch (err) {
          logger.warn(`[EnergyTransportCommercialBlueprint] 파싱 경고: ${err.message}`);
        }
      }
      const effectivePolicy = {
        ...(etcBlueprint.defaultPolicy || {}),
        loginId: campaign.loginId || 'A105',
        loginPw: campaign.loginPw || campaign.loginId || 'A105',
        ...(campaign.energyTransportCommercialPolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline?.policy || {})
      };
      return res.json({
        surveyType: 'energy_transport_commercial',
        policy: effectivePolicy,
        blueprint: etcBlueprint,
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: !!(campaign.energyTransportCommercialPolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline)
      });
    }

    // 2026년 소상공인 불공정거래 실태조사 (Daanal AdvanceOn) 전용 블루프린트 분기
    if (campaign.surveyType === 'daanal_unfair_trade') {
      const dBpPath = path.join(dataDir, 'daanal_unfair_trade_blueprint.json');
      let dBlueprint = {
        title: '2026년 소상공인 불공정거래 실태조사 (Daanal AdvanceOn)',
        defaultPolicy: {
          stopBeforeComplete: false,
          targetDurationSec: 300,
          subjectiveMaxChars: 15,
          autoExcludeQuotaOverflow: true
        },
        stages: []
      };
      if (fs.existsSync(dBpPath)) {
        try {
          dBlueprint = JSON.parse(fs.readFileSync(dBpPath, 'utf-8'));
        } catch (err) {
          logger.warn(`[DaanalBlueprint] 파싱 경고: ${err.message}`);
        }
      }
      const effectivePolicy = {
        ...(dBlueprint.defaultPolicy || {}),
        loginId: campaign.loginId || '강영미',
        loginPw: campaign.loginPw || (campaign.loginId === '김정례' ? '3995' : '5254'),
        ...(campaign.daanalUnfairPolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline?.policy || {})
      };
      return res.json({
        surveyType: 'daanal_unfair_trade',
        policy: effectivePolicy,
        blueprint: dBlueprint,
        googleSheetUrl: campaign.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1DtTHioh2Rf3EqeF8-6cwn9JlAhvbONOaD4DJYPg8hv8/edit',
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: !!(campaign.daanalUnfairPolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline)
      });
    }

    // 2026 취약계층 공공언어 이해도 및 소통 환경 실태조사 전용 블루프린트 분기
    if (campaign.surveyType === 'public_lang_vulnerable') {
      const plBpPath = path.join(dataDir, 'public_lang_vulnerable_blueprint.json');
      let plBlueprint = {
        title: '취약계층의 공공언어 이해도 및 소통 환경 실태 조사',
        defaultPolicy: {
          stopBeforeComplete: true,
          pacingMode: 'human',
          targetDurationMinSec: 310,
          targetDurationMaxSec: 410,
          interSurveyDelayMinSec: 60,
          interSurveyDelayMaxSec: 120,
          dq5Skip: false
        },
        stages: []
      };
      if (fs.existsSync(plBpPath)) {
        try {
          plBlueprint = JSON.parse(fs.readFileSync(plBpPath, 'utf-8'));
        } catch (err) {
          logger.warn(`[PublicLangBlueprint] 파싱 경고: ${err.message}`);
        }
      }
      const effectivePolicy = {
        ...(plBlueprint.defaultPolicy || {}),
        loginId: String(campaign.loginId || '6211'),
        ...(campaign.publicLangPolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline?.policy || {})
      };
      return res.json({
        surveyType: 'public_lang_vulnerable',
        loginId: campaign.loginId || '6211',
        surveyorName: campaign.surveyorName || '',
        policy: effectivePolicy,
        blueprint: plBlueprint,
        googleSheetUrl: campaign.googleSheetUrl || plBlueprint.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Y8e1eg1gRUEPNWOW8LT-riLexS-lpLs21kaZ8jZxp9g/edit',
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: !!(campaign.publicLangPolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline)
      });
    }

    // 2026년 장애인 재난안전 실태조사(메트릭스 SNUM=666) 전용 블루프린트 분기
    if (campaign.surveyType === 'metrix_disability') {
      const disDefaultPolicy = {
        stopBeforeComplete: true,
        pacingMode: 'human',
        targetDurationMinSec: 135,
        targetDurationMaxSec: 175,
        interSurveyDelayMinSec: 15,
        interSurveyDelayMaxSec: 35
      };
      const effectivePolicy = {
        ...disDefaultPolicy,
        ...(campaign.disabilityPolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline?.policy || {})
      };
      const disBlueprint = {
        title: '2026년 장애인 재난안전 실태조사 (SNUM=666)',
        snum: 666,
        defaultPolicy: disDefaultPolicy,
        stages: [
          {
            stage: 1,
            pages: 'QQ1~QQ23 · SQ/SQQ',
            title: '일반현황 · 활동지원 · 대리응답 · 가구원',
            rules: [
              'QQ1 3단계 행정구역(시도→시군구→읍면동) 비동기 선택',
              '활동지원 이용 23명 월 90~180시간(QQ13) 동적 입력',
              '발달10+정신4=14명 대리응답(부모11·배우자2·활동지원사1), 신체외부 중증은 본인응답'
            ]
          },
          {
            stage: 2,
            pages: 'A1~A11_1 · B1~B9',
            title: '장애특성 및 재난취약성',
            rules: [
              '5대 장애군(신체외부16·감각6·내부8·발달10·정신4) × 중증/경증 100% 정합',
              'B1 동적 하위 체크박스 및 B3~B9 13종 재난 취약성 척도 분산'
            ]
          },
          {
            stage: 3,
            pages: 'C1~C6_1 · D1~D2_1',
            title: '재난 예방 · 재난안전교육',
            rules: [
              'C1 19종 시설(C1_4 DOM제거 행 안전 스킵) + C1_1 완강기',
              'C3 예방습관 비해당(38%) 현실 혼합 · D1 교육 18.2% · D2 맞춤형 9.1%(센터4명) · 7번 기타 공란'
            ]
          },
          {
            stage: 4,
            pages: 'E1~E12_6 · F1~F3',
            title: '대비·대응 · 정책인지 · 10년 피해',
            rules: [
              'E1 13번 기타 공란 · E3/E4 대피장소·경로 모른다(2) 위주(92~96%)',
              'E6 17종 정책 현실화(평균 1.5개 인지) · E7_1 119안심콜 9.1% · F1 10년 피해 9.1%(4명)'
            ]
          },
          {
            stage: 5,
            pages: 'G1~G19 · DQ1~DQ2',
            title: '우선정책 · 주관식 · 답례품(1만원)',
            rules: [
              'G1 순위선택(1·2순위) · G19 주관식 단문 22명(27~33자) / 공란 22명',
              'DQ1 동의(1) + DQ2 실측 성명 및 44명 고유 010 전화번호 3칸 자동입력'
            ]
          },
          {
            stage: 6,
            pages: 'DDQ (완료 직전 관문)',
            title: '조사원 출처 확인 및 완료 직전 안전정지',
            rules: [
              '노원 센터 4부(24 북부복지관 2 · 25 상이군경 1 · 1226 독립생활센터 1) 기관명 자동입력',
              '자체리스트 40부(2번) 선택 · 안전가드 ON 시 DDQ에서 99% 정지(스크린샷 저장)'
            ]
          }
        ]
      };
      return res.json({
        surveyType: 'metrix_disability',
        policy: effectivePolicy,
        blueprint: disBlueprint,
        googleSheetUrl: campaign.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Yn6o4EDXNiPTGvBDJ9nh5X6t7Qm3U9F36vza-sgaRPI/edit',
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: !!(campaign.disabilityPolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline)
      });
    }

    // 2026년 제2차 성인디지털문해능력 예비조사(SNUM=6699) 전용 블루프린트 분기
    if (campaign.surveyType === 'digital_literacy_6699') {
      const litDefaultPolicy = {
        stopBeforeComplete: true,
        pacingMode: 'human',
        targetDurationMinSec: 90,
        targetDurationMaxSec: 150,
        interSurveyDelayMinSec: 12,
        interSurveyDelayMaxSec: 25,
        qqChoice: 2,
        allowScenarioSkip: true
      };
      const effectivePolicy = {
        ...litDefaultPolicy,
        ...(campaign.digitalLiteracyPolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline?.policy || {})
      };
      let bpJson = null;
      try {
        const bpPath = path.join(dataDir, 'digital_literacy_6699_blueprint.json');
        if (fs.existsSync(bpPath)) {
          bpJson = JSON.parse(fs.readFileSync(bpPath, 'utf-8'));
        }
      } catch (err) {
        logger.warn(`[디지털문해6699 블루프린트 로드 경고] ${err.message}`);
      }
      return res.json({
        surveyType: 'digital_literacy_6699',
        policy: effectivePolicy,
        blueprint: bpJson || {
          title: '제2차 성인디지털문해능력 예비조사 (SNUM=6699)',
          snum: 6699,
          defaultPolicy: litDefaultPolicy,
          portalUrl: DIGITAL_LITERACY_6699_ADMIN_URL
        },
        googleSheetUrl: campaign.googleSheetUrl || DIGITAL_LITERACY_6699_GOOGLE_SHEET_URL,
        portalUrl: DIGITAL_LITERACY_6699_ADMIN_URL,
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: !!(campaign.digitalLiteracyPolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline)
      });
    }

    // 민주평통 평화통일 100만 국민인터뷰 (Google Forms) 전용 블루프린트 분기
    if (campaign.surveyType === 'nuac_peace_interview') {
      const effectivePolicy = {
        ...DEFAULT_NUAC_PEACE_POLICY,
        ...(campaign.nuacPeacePolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline?.policy || {})
      };
      let bpJson = null;
      try {
        const bpPath = path.join(dataDir, 'nuac_peace_interview_blueprint.json');
        if (fs.existsSync(bpPath)) {
          bpJson = JSON.parse(fs.readFileSync(bpPath, 'utf-8'));
        }
      } catch (err) {
        logger.warn(`[평화통일 국민인터뷰 블루프린트 로드 경고] ${err.message}`);
      }
      return res.json({
        surveyType: 'nuac_peace_interview',
        policy: effectivePolicy,
        blueprint: bpJson || {
          title: '평화통일 100만 국민인터뷰 (민주평통 · Google Forms)',
          defaultPolicy: DEFAULT_NUAC_PEACE_POLICY,
          formUrl: NUAC_PEACE_FORM_URL
        },
        googleSheetUrl: campaign.googleSheetUrl !== undefined ? campaign.googleSheetUrl : NUAC_PEACE_SHEET_URL,
        formUrl: campaign.guidelineConfig?.surveyUrl || NUAC_PEACE_FORM_URL,
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: !!(campaign.nuacPeacePolicy || campaign.surveyBlueprintPolicy || campaign.masterBaseline)
      });
    }

    // KMAC 2027년 한국산업의브랜드파워(K-BPI) 조사 전용 블루프린트 분기
    if (campaign.surveyType === 'kmac_kbpi') {
      const effectiveKbpiPolicy = {
        ...DEFAULT_KBPI_POLICY,
        customFoodLivingChannels: '편의점, 동네슈퍼, 이마트, 쿠팡, 홈플러스, 롯데마트, GS25, CU, 컬리, 네이버쇼핑',
        ...(campaign.kbpiPolicy || campaign.masterBaseline?.policy || {})
      };
      return res.json({
        surveyType: 'kmac_kbpi',
        policy: effectiveKbpiPolicy,
        blueprint: {
          title: '[KMAC] 2027년 한국산업의브랜드파워(K-BPI) 조사',
          defaultPolicy: effectiveKbpiPolicy,
          stages: []
        },
        googleSheetUrl: campaign.googleSheetUrl || KBPI_DEFAULT_SHEET_URL,
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: !!(campaign.kbpiPolicy || campaign.masterBaseline)
      });
    }

    // 한국갤럽 2025년 기준 농업고용인력 실태조사 전용 블루프린트 분기
    if (campaign.surveyType === 'gallup_agriwork') {
      const agriBlueprintPath = path.join(dataDir, 'gallup_agriwork_blueprint.json');
      let agriBlueprint = null;
      if (fs.existsSync(agriBlueprintPath)) {
        try {
          agriBlueprint = JSON.parse(fs.readFileSync(agriBlueprintPath, 'utf-8'));
        } catch (err) {
          console.error('농업고용인력 블루프린트 파일 파싱 실패:', err);
        }
      }
      const defaultAgriPolicy = agriBlueprint?.defaultPolicy || {
        preserveExistingInputs: true,
        preserveExistingSignatures: true,
        skipCompletedSlots: true,
        defaultBlankWorkerType: '3',
        submitComplete: true,
        safetyGuard: false,
        shortageMode: 'none',
        tabletNo: ''
      };
      const effectivePolicy = {
        ...defaultAgriPolicy,
        ...(campaign.gallupAgriworkPolicy || campaign.masterBaseline?.policy || {})
      };
      const db = campaign.quotaDatabase || [];
      const ownerTotal = db.filter(q => q.surveySubType === 'owner').length;
      const ownerDone = db.filter(q => q.surveySubType === 'owner' && (q.quotaStatus === 'completed' || q.status === '완료')).length;
      const workerTotal = db.filter(q => q.surveySubType === 'worker').length;
      const workerDone = db.filter(q => q.surveySubType === 'worker' && (q.quotaStatus === 'completed' || q.status === '완료')).length;

      return res.json({
        surveyType: 'gallup_agriwork',
        policy: effectivePolicy,
        blueprint: agriBlueprint || {
          title: '[한국갤럽] 2025년 기준 농업고용인력 실태조사',
          defaultPolicy: defaultAgriPolicy,
          stages: []
        },
        stats: {
          total: db.length,
          ownerTotal,
          ownerDone,
          ownerReady: ownerTotal - ownerDone,
          workerTotal,
          workerDone,
          workerReady: workerTotal - workerDone
        },
        googleSheetUrl: campaign.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1ONQZjGIa2xIopaMbYS-27B_DMHBH8MlOK7tdDTC6Gz0/edit?gid=481207785#gid=481207785',
        campaignTitle: campaign.title,
        slotCount: db.length,
        hasCustomBaseline: !!(campaign.gallupAgriworkPolicy || campaign.masterBaseline)
      });
    }

    // 한국갤럽 20263603 귀농귀촌 실태조사(귀농) 전용 블루프린트 분기
    if (campaign.surveyType === 'gallup_return_farm') {
      const gallupTemplatesPath = path.join(dataDir, 'gallup_20263603_templates.json');
      let templateCount = 0;
      if (fs.existsSync(gallupTemplatesPath)) {
        try {
          const templates = JSON.parse(fs.readFileSync(gallupTemplatesPath, 'utf-8'));
          templateCount = (templates && typeof templates === 'object') ? Object.keys(templates).length : 0;
        } catch (err) {
          console.error('귀농귀촌 템플릿 파일 파싱 실패:', err);
        }
      }
      const defaultGallupPolicy = {
        stopBeforeFinalSubmit: true,
        preserveExistingInputs: true
      };
      const effectivePolicy = {
        ...defaultGallupPolicy,
        ...(campaign.gallupReturnFarmPolicy || campaign.masterBaseline?.policy || {})
      };
      return res.json({
        surveyType: 'gallup_return_farm',
        policy: effectivePolicy,
        blueprint: {
          title: '[한국갤럽 20263603] 2026년 귀농귀촌 실태조사(귀농)',
          templateCount,
          defaultPolicy: defaultGallupPolicy,
          stages: []
        },
        googleSheetUrl: campaign.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Hoai6ggQWxNVTW5SyxEsvpNtMOlBO1z_ThmM6cZ6gRg/edit?gid=1470110969#gid=1470110969',
        campaignTitle: campaign.title,
        slotCount: (campaign.quotaDatabase || []).length,
        hasCustomBaseline: !!(campaign.gallupReturnFarmPolicy || campaign.masterBaseline)
      });
    }

    const blueprintPath = path.join(dataDir, 'kstat_survey_blueprint.json');
    if (!fs.existsSync(blueprintPath)) {
      return res.status(404).json({ error: '마스터 설문 블루프린트 파일이 존재하지 않습니다.' });
    }

    const blueprint = JSON.parse(fs.readFileSync(blueprintPath, 'utf-8'));
    const baseline = campaign.masterBaseline || blueprint.defaultBaseline;

    // 3대 업종 그룹별 대상 점포 통계 및 목록 계산
    const groupStats = {
      group1: { name: '1번 그룹 [식품군]', subtext: '농산물 · 축산물 · 수산물 · 가공식품', count: 0, stores: [] },
      group2: { name: '2번 그룹 [공산·생활·서비스군]', subtext: '의류신발 · 가정용품 · 기타소매 · 근린상권', count: 0, stores: [] },
      group3: { name: '3번 그룹 [외식·음식점업군]', subtext: '음식점업 (한식/중식/피자/카페)', count: 0, stores: [] }
    };
    (campaign.quotaDatabase || []).forEach(q => {
      const k = getIndustryGroupKey(q.industry, q.handledItems);
      if (groupStats[k]) {
        groupStats[k].count++;
        groupStats[k].stores.push(q.companyName);
      }
    });

    const defaultGroupBaselines = {
      group1: {
        ...baseline,
        employeeFamily: 0,
        employeeFamilyMin: 0,
        employeeFamilyMax: 0,
        employeeRegular: 0,
        employeeRegularMin: 0,
        employeeRegularMax: 0,
        employeeTemp: 0,
        employeeTempMin: 0,
        employeeTempMax: 0,
        empSalesLink: 'auto',
        originLabelTarget: 'yes',
        deliveryFoodAdoption: 15,
        deliverySalesRatio: 10,
        onnuriRatio: 18,
        onnuriCustomerAvg: 7,
        onnuriPaperMember: 'yes',
        costRentRatio: 18,
        costLaborRatio: 22,
        costTaxRatio: 10,
        profitMarginRate: 22
      },
      group2: {
        ...baseline,
        employeeFamily: 0,
        employeeFamilyMin: 0,
        employeeFamilyMax: 0,
        employeeRegular: 0,
        employeeRegularMin: 0,
        employeeRegularMax: 0,
        employeeTemp: 0,
        employeeTempMin: 0,
        employeeTempMax: 0,
        empSalesLink: 'auto',
        originLabelTarget: 'no',
        deliveryFoodAdoption: 5,
        deliverySalesRatio: 5,
        creditCardRatio: 72,
        onnuriRatio: 12,
        costRentRatio: 24,
        costLaborRatio: 20,
        costTaxRatio: 10,
        profitMarginRate: 28
      },
      group3: {
        ...baseline,
        employeeFamily: 0,
        employeeFamilyMin: 0,
        employeeFamilyMax: 0,
        employeeRegular: 0,
        employeeRegularMin: 0,
        employeeRegularMax: 0,
        employeeTemp: 0,
        employeeTempMin: 0,
        employeeTempMax: 0,
        empSalesLink: 'auto',
        originLabelTarget: 'yes',
        deliveryFoodAdoption: 85,
        deliverySalesRatio: 35,
        posAdoptionRate: 90,
        smartOrderAdoption: 45,
        costLaborRatio: 32,
        costRentRatio: 22,
        costTaxRatio: 10,
        profitMarginRate: 30,
        fireInsurance: 'yes',
        liabilityInsurance: 'yes',
        dailyBusinessHours: 13
      }
    };

    const groupBaselines = campaign.masterBaseline?.groups || defaultGroupBaselines;
    ['group1', 'group2', 'group3'].forEach(g => {
      if (groupBaselines[g]) {
        if (groupBaselines[g].employeeFamilyMin === 1 && groupBaselines[g].employeeFamilyMax === 1) {
          groupBaselines[g].employeeFamily = 0;
          groupBaselines[g].employeeFamilyMin = 0;
          groupBaselines[g].employeeFamilyMax = 0;
        }
      }
    });

    res.json({
      blueprint,
      baseline,
      groupBaselines,
      groupStats,
      campaignId: campaign.id,
      campaignTitle: campaign.title,
      quotaCount: campaign.quotaDatabase?.length || 0,
      hasCustomBaseline: !!campaign.masterBaseline
    });
  });

  // 마스터 기준점(Baseline Template) 저장 API
  app.post('/api/campaigns/:id/baseline', (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    const baseline = req.body;
    const isAssoc = (campaign.surveyType === 'kstat_assoc');
    const isMetrix = (campaign.surveyType === 'metrix_panel');
    const isMetrixSeoul = (campaign.surveyType === 'metrix_seoul_panel');
    const isKona = (campaign.surveyType === 'kona_youth');
    const isHrcEnergy = (campaign.surveyType === 'hrc_energy');
    const isGlobalriLiteracy = (campaign.surveyType === 'globalri_literacy');
    const isGallupReturnFarm = (campaign.surveyType === 'gallup_return_farm');
    const isGallupAgriwork = (campaign.surveyType === 'gallup_agriwork');
    const isKmacKbpi = (campaign.surveyType === 'kmac_kbpi');
    const isRelimForestry = (campaign.surveyType === 'relim_forestry');
    const isEnergyTransportPrivate = (campaign.surveyType === 'energy_transport_private');
    const isEnergyTransportCommercial = (campaign.surveyType === 'energy_transport_commercial');
    const isDaanalUnfairTrade = (campaign.surveyType === 'daanal_unfair_trade');
    const isPublicLangVulnerable = (campaign.surveyType === 'public_lang_vulnerable');
    const isMetrixDisability = (campaign.surveyType === 'metrix_disability');
    const isDigitalLiteracy6699 = (campaign.surveyType === 'digital_literacy_6699');
    const isNuacPeaceInterview = (campaign.surveyType === 'nuac_peace_interview');

    CampaignStore.updateCampaign(campaign.id, {
      masterBaseline: baseline,
      hasMasterBlueprint: true,
      ...(isAssoc ? { assocPolicy: baseline.policy || baseline } : {}),
      ...(isMetrix ? { metrixPolicy: baseline.policy || baseline } : {}),
      ...(isMetrixSeoul ? {
        surveyBlueprintPolicy: baseline.policy || baseline,
        ...(baseline.googleSheetUrl ? { googleSheetUrl: baseline.googleSheetUrl } : {})
      } : {}),
      ...(isRelimForestry ? {
        relimPolicy: baseline.policy || baseline.relimPolicy || baseline,
        surveyBlueprintPolicy: baseline.policy || baseline.relimPolicy || baseline,
        ...(baseline.googleSheetUrl ? { googleSheetUrl: baseline.googleSheetUrl } : {})
      } : {}),
      ...(isEnergyTransportPrivate ? {
        energyTransportPolicy: baseline.policy || baseline.energyTransportPolicy || baseline,
        surveyBlueprintPolicy: baseline.policy || baseline.energyTransportPolicy || baseline
      } : {}),
      ...(isEnergyTransportCommercial ? {
        energyTransportCommercialPolicy: baseline.policy || baseline.energyTransportCommercialPolicy || baseline,
        surveyBlueprintPolicy: baseline.policy || baseline.energyTransportCommercialPolicy || baseline
      } : {}),
      ...(isDaanalUnfairTrade ? {
        daanalUnfairPolicy: baseline.policy || baseline.daanalUnfairPolicy || baseline,
        surveyBlueprintPolicy: baseline.policy || baseline.daanalUnfairPolicy || baseline
      } : {}),
      ...(isPublicLangVulnerable ? {
        publicLangPolicy: baseline.policy || baseline.publicLangPolicy || baseline,
        surveyBlueprintPolicy: baseline.policy || baseline.publicLangPolicy || baseline
      } : {}),
      ...(isMetrixDisability ? {
        disabilityPolicy: baseline.policy || baseline.disabilityPolicy || baseline,
        surveyBlueprintPolicy: baseline.policy || baseline.disabilityPolicy || baseline
      } : {}),
      ...(isDigitalLiteracy6699 ? {
        digitalLiteracyPolicy: baseline.policy || baseline.digitalLiteracyPolicy || baseline,
        surveyBlueprintPolicy: baseline.policy || baseline.digitalLiteracyPolicy || baseline
      } : {}),
      ...(isNuacPeaceInterview ? {
        nuacPeacePolicy: baseline.policy || baseline.nuacPeacePolicy || baseline,
        surveyBlueprintPolicy: baseline.policy || baseline.nuacPeacePolicy || baseline
      } : {}),
      ...(isKona ? { konaPolicy: baseline.policy || baseline } : {}),
      ...(isHrcEnergy ? { hrcEnergyPolicy: baseline.policy || baseline } : {}),
      ...(isGlobalriLiteracy ? { globalriLiteracyPolicy: baseline.policy || baseline } : {}),
      ...(isGallupReturnFarm ? {
        gallupReturnFarmPolicy: req.body.policy || req.body.gallupReturnFarmPolicy || req.body
      } : {}),
      ...(isGallupAgriwork ? {
        gallupAgriworkPolicy: req.body.policy || req.body.gallupAgriworkPolicy || req.body
      } : {}),
      ...(isKmacKbpi ? {
        kbpiPolicy: baseline.policy || baseline.kbpiPolicy || baseline
      } : {})
    });

    logger.success(`[마스터 기준점 저장] 캠페인 "${campaign.title}"의 ${isDaanalUnfairTrade ? '2026년 소상공인 불공정거래 실태조사 자동화 정책' : (isEnergyTransportPrivate ? '2026년 에너지총조사 수송부문(자가용·관용차) 오토서베이 응답 가이드' : (isEnergyTransportCommercial ? '2026년 에너지총조사 수송부문(개인택시·개인화물) 오토서베이 응답 가이드' : (isGallupAgriwork ? '2025 농업고용인력 실태조사 응답 정책' : (isRelimForestry ? '산림·정원산업조사 응답 정합성 가이드' : (isKmacKbpi ? '2027 K-BPI 응답 가이드' : (isGallupReturnFarm ? '귀농귀촌 실태조사(귀농) 응답 가이드' : (isMetrixSeoul ? '서울시 소상공인 패널조사(5차) 응답 가이드' : (isGlobalriLiteracy ? '제5차 성인문해능력조사 나이대별 그룹 가이드' : (isHrcEnergy ? '에너지총조사 건물 부문 응답 규칙' : (isKona ? '코나체인 청소년 설문 기준 가이드' : (isMetrix ? '메트릭스 패널조사 기준 가이드' : (isAssoc ? '상인회 25단계 정책 가이드' : '17단계 마스터 기준점'))))))))))))}이 저장되었습니다! 🎯`);
    res.json({
      success: true,
      message: isDaanalUnfairTrade
        ? '2026년 소상공인 불공정거래 실태조사 자동화 정책(페이싱·안전가드)이 저장되었습니다.'
        : isEnergyTransportPrivate
        ? '2026년 에너지총조사 수송부문(자가용·관용차) 오토서베이 응답 가이드가 성공적으로 저장되었습니다.'
        : (isEnergyTransportCommercial
          ? '2026년 에너지총조사 수송부문(개인택시·개인화물) 오토서베이 응답 가이드가 성공적으로 저장되었습니다.'
          : (isGallupAgriwork
          ? '2025년 기준 농업고용인력 실태조사 응답 정책이 성공적으로 저장되었습니다.'
          : (isRelimForestry
            ? '2025년 기준 산림·정원산업조사 응답 정합성 가이드라인 및 구글 시트 연동 설정이 성공적으로 저장되었습니다.'
            : (isKmacKbpi
              ? '2027년 K-BPI 브랜드파워 조사 응답 가이드라인이 성공적으로 저장되었습니다.'
              : (isGallupReturnFarm
                ? '2026년 귀농귀촌 실태조사(귀농) 응답 가이드라인이 성공적으로 저장되었습니다.'
                : (isMetrixSeoul
                  ? '서울시 소상공인 사업체 패널조사(5차) 응답 가이드라인 및 구글 시트 설정이 성공적으로 저장되었습니다.'
                  : (isGlobalriLiteracy
                    ? '제5차 성인문해능력조사 나이대별(20대/30대/40대/50대/60대/70대+) 그룹 가이드라인이 성공적으로 저장되었습니다.'
                    : (isHrcEnergy
                      ? '2025년 기준 에너지총조사 [건물 부문] 응답 기준 가이드라인(기입력 보존 정책 포함)이 성공적으로 저장되었습니다.'
                      : (isKona
                        ? '화성특례시 청소년 설문조사 기준 가이드라인이 성공적으로 저장되었습니다.'
                        : (isMetrix
                          ? '메트릭스 패널조사 기준 가이드라인이 성공적으로 저장되었습니다.'
                          : (isAssoc
                            ? '상인회 정책 가이드라인이 성공적으로 저장되었습니다.'
                            : '마스터 기준점(Baseline)이 성공적으로 저장되었습니다. 이제 전체 배치 자동화를 가동할 수 있습니다.'))))))))))),
      baseline
    });
  });

  // 선택한 쿼터 항목들에 개별 설문 응답 가이드(customGuide) 일괄 부여·저장 API
  app.post('/api/campaigns/:id/apply-selected-guide', (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    const { targetIndices = [], customGuide = null, guide = {}, guideSummary = '', presetLabel = '' } = req.body;
    const effectiveGuide = (customGuide && typeof customGuide === 'object' && Object.keys(customGuide).length > 0)
      ? customGuide
      : (guide && typeof guide === 'object' ? guide : {});
    if (!Array.isArray(targetIndices) || targetIndices.length === 0) {
      return res.status(400).json({ error: '가이드를 적용할 대상자를 먼저 STEP 1 쿼터 목록에서 체크해 주세요.' });
    }

    const indexSet = new Set(targetIndices.map(n => Number(n)).filter(n => !isNaN(n)));
    const quotaDb = Array.isArray(campaign.quotaDatabase) ? campaign.quotaDatabase : [];
    let appliedCount = 0;
    const appliedNames = [];

    quotaDb.forEach((item, idx) => {
      const seq = Number(item.index || item.seq || (idx + 1));
      if (indexSet.has(seq)) {
        item.customGuide = { ...effectiveGuide };
        item.guideApplied = true;
        if (campaign.surveyType === 'metrix_panel') {
          item.guideSummary = guideSummary || `${presetLabel || item.industry || '맞춤가이드'} · 영업 ${effectiveGuide.operating_openHour || '09'}~${effectiveGuide.operating_closeHour || '20'}시 · 원재료 ${effectiveGuide.cost_materialRatio ?? 55}%`;
        } else {
          item.guideSummary = guideSummary || `Part C: ${effectiveGuide.partC_correctCountMin ?? 18}~${effectiveGuide.partC_correctCountMax ?? 20}점 · D5(${String(effectiveGuide.D5_1_healthLiteracy || '4_5').replace('_', '~')})`;
        }
        item.guidePresetLabel = presetLabel || '';
        item.guideUpdatedAt = new Date().toISOString();
        appliedCount++;
        appliedNames.push(`#${seq} ${item.companyName || item.memberName || item.respondentName || item.ceoName || '-'}`);
      }
    });

    CampaignStore.updateCampaign(campaign.id, {
      quotaDatabase: quotaDb,
      hasMasterBlueprint: true
    });

    logger.broadcast({
      type: 'QUOTA_UPDATED',
      campaignId: campaign.id,
      quotaDatabase: quotaDb
    });

    logger.success(`[선택 쿼터 가이드 부여] "${campaign.title}" ➔ 선택된 ${appliedCount}명(${appliedNames.join(', ')})에게 맞춤 응답 가이드 적용 완료!`);
    res.json({
      success: true,
      appliedCount,
      appliedNames,
      message: `선택한 대상자 ${appliedCount}명(${appliedNames.join(', ')})에게 설문 응답 가이드가 적용·저장되었습니다.`,
      quotaDatabase: quotaDb
    });
  });

  // 다른 캠페인에서 마스터 기준점 복제해오기 API
  app.post('/api/campaigns/:id/import-baseline', (req, res) => {
    const { sourceCampaignId } = req.body;
    const targetCamp = CampaignStore.getCampaignById(req.params.id);
    const sourceCamp = CampaignStore.getCampaignById(sourceCampaignId);

    if (!targetCamp) return res.status(404).json({ error: '대상 캠페인을 찾을 수 없습니다.' });
    if (!sourceCamp) return res.status(404).json({ error: '원본 캠페인을 찾을 수 없습니다.' });

    if (!sourceCamp.masterBaseline) {
      return res.status(400).json({ error: `"${sourceCamp.title}" 캠페인에 저장된 마스터 기준점이 없습니다.` });
    }

    const copiedBaseline = JSON.parse(JSON.stringify(sourceCamp.masterBaseline));
    CampaignStore.updateCampaign(targetCamp.id, {
      masterBaseline: copiedBaseline,
      hasMasterBlueprint: true
    });

    logger.success(`[마스터 기준점 복제] "${sourceCamp.title}"의 기준점이 "${targetCamp.title}"로 복사되었습니다.`);
    res.json({
      success: true,
      message: `"${sourceCamp.title}"의 1/2/3그룹 마스터 기준점이 성공적으로 복사되었습니다.`,
      baseline: copiedBaseline
    });
  });

  // 캠페인 내 특정 쿼터 항목 단건 삭제 API (상인회 등 불필요/기완료 항목 즉시 제외)
  app.delete('/api/campaigns/:id/quota-item/:seq', (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }
      const targetSeq = parseInt(req.params.seq, 10);
      if (!targetSeq || !Array.isArray(campaign.quotaDatabase)) {
        return res.status(400).json({ error: '유효하지 않은 순번이거나 쿼터 데이터가 없습니다.' });
      }

      const beforeLen = campaign.quotaDatabase.length;
      const removedItem = campaign.quotaDatabase.find((item, idx) => Number(item.index || item.seq || (idx + 1)) === targetSeq);
      const remaining = campaign.quotaDatabase
        .filter((item, idx) => Number(item.index || item.seq || (idx + 1)) !== targetSeq)
        .map((item, idx) => ({
          ...item,
          seq: idx + 1,
          index: idx + 1,
          slotIndex: idx + 1
        }));

      if (remaining.length === beforeLen) {
        return res.status(404).json({ error: `순번 #${targetSeq} 항목을 찾을 수 없습니다.` });
      }

      const updated = CampaignStore.updateCampaign(campaign.id, {
        quotaDatabase: remaining,
        quotaConfig: {
          ...(campaign.quotaConfig || {}),
          targetCount: remaining.length
        }
      });

      if (updated.surveyType === 'kstat_assoc' || String(updated.title || '').includes('상인회')) {
        syncAssocCampaignToQuotaFile(updated, true);
      }

      logger.info(`[쿼터 항목 삭제] 캠페인 "${campaign.title}"에서 #${targetSeq} (${removedItem?.marketName || removedItem?.companyName || removedItem?.memberName || ''}) 제외 완료 (잔여: ${remaining.length}건)`);
      res.json({
        success: true,
        message: `선택한 항목이 쿼터에서 삭제되었습니다. (잔여 ${remaining.length}건)`,
        removedItem,
        quotaDatabase: remaining,
        campaign: updated
      });
    } catch (err) {
      logger.error('[캠페인 쿼터 항목 삭제 오류]:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // 캠페인 내 복수 쿼터 항목 일괄 삭제 API
  app.post('/api/campaigns/:id/delete-quota-items', (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }
      const { seqList } = req.body || {};
      if (!Array.isArray(seqList) || seqList.length === 0 || !Array.isArray(campaign.quotaDatabase)) {
        return res.status(400).json({ error: '삭제할 항목 번호 목록(seqList)이 필요합니다.' });
      }
      const seqSet = new Set(seqList.map(n => Number(n)));
      const remaining = campaign.quotaDatabase
        .filter((item, idx) => !seqSet.has(Number(item.index || item.seq || (idx + 1))))
        .map((item, idx) => ({
          ...item,
          seq: idx + 1,
          index: idx + 1,
          slotIndex: idx + 1
        }));

      const removedCount = campaign.quotaDatabase.length - remaining.length;
      const updated = CampaignStore.updateCampaign(campaign.id, {
        quotaDatabase: remaining,
        quotaConfig: {
          ...(campaign.quotaConfig || {}),
          targetCount: remaining.length
        }
      });

      if (updated.surveyType === 'kstat_assoc' || String(updated.title || '').includes('상인회')) {
        syncAssocCampaignToQuotaFile(updated, true);
      }

      logger.info(`[쿼터 일괄 삭제] 캠페인 "${campaign.title}"에서 ${removedCount}건 제외 완료 (잔여: ${remaining.length}건)`);
      res.json({
        success: true,
        message: `총 ${removedCount}개 항목이 쿼터에서 삭제되었습니다. (잔여 ${remaining.length}건)`,
        removedCount,
        quotaDatabase: remaining,
        campaign: updated
      });
    } catch (err) {
      logger.error('[캠페인 쿼터 일괄 삭제 오류]:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // 1차 제반 작업: 조사 쿼터(Quota) DB 구축 API
  app.post('/api/campaigns/:id/build-quota', async (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    const syncCheck = checkCanSyncCampaign(campaign);
    if (!syncCheck.ok) {
      return res.status(409).json({ error: syncCheck.error });
    }

    const { b2bKeyword, targetCount = 2, selectedFields = [] } = req.body;
    const keyword = b2bKeyword || campaign.quotaConfig?.b2bKeyword || '소프트웨어';
    const count = parseInt(targetCount, 10) || campaign.quotaConfig?.targetCount || 2;

    logger.info(`[1차 작업] 캠페인 "${campaign.title}"의 사업자 제반 DB 구축 시작... (키워드: "${keyword}", 수량: ${count}개)`);

    res.json({ message: '조사 쿼터 DB 수집 작업이 시작되었습니다.', status: 'started' });

    // 비동기 백그라운드 수집 실행
    (async () => {
      try {
        CampaignStore.updateCampaign(campaign.id, { status: 'building' });
        const { fetchMarketBzBusinesses } = await import('../engine/marketbz.js');
        const businesses = await fetchMarketBzBusinesses({ keyword, count });

        if (businesses.length === 0) {
          throw new Error('MarketBz에서 사업자 데이터를 수집하지 못했습니다.');
        }

        // 각 사업자 객체에 초기 쿼터 상태 태그 추가
        const quotaDb = businesses.map((b, idx) => ({
          index: idx + 1,
          ...b,
          quotaStatus: 'ready', // 'ready' | 'used' | 'failed'
          usedAt: null
        }));

        // 캠페인에 저장
        CampaignStore.updateCampaign(campaign.id, {
          status: 'ready',
          quotaConfig: {
            b2bKeyword: keyword,
            targetCount: count,
            selectedFields
          },
          quotaDatabase: quotaDb
        });

        logger.success(`[1차 작업 완료] 캠페인 "${campaign.title}"에 총 ${quotaDb.length}건의 실제 사업자 DB가 구축되었습니다! 🎉`);
      } catch (err) {
        logger.error('[1차 작업 실패] 조사 쿼터 DB 구축 오류:', err);
        CampaignStore.updateCampaign(campaign.id, { status: 'ready' });
      }
    })();
  });

  // 쿼터 파일을 기존 캠페인으로 불러오기 (Import)
  app.post('/api/campaigns/:id/import-quota', (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    const { quotaFileName } = req.body;
    if (!quotaFileName) {
      return res.status(400).json({ error: '불러올 quotaFileName이 필요합니다.' });
    }

    const safeFilename = path.basename(quotaFileName);
    let jsonPath = resolveQuotaReadPath(safeFilename, quotasDir);

    if (!jsonPath || !fs.existsSync(jsonPath)) {
      ensureAssocCampaignQuotaFiles();
      jsonPath = resolveQuotaReadPath(safeFilename, quotasDir);
    }

    if (!jsonPath || !fs.existsSync(jsonPath)) {
      return res.status(404).json({ error: '쿼터 파일을 찾을 수 없습니다.' });
    }

    try {
      const quotaMeta = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
      const businesses = quotaMeta.data || quotaMeta.rows || quotaMeta.results || [];
      const lowerName = safeFilename.toLowerCase();
      const isMetrixSeoul = (
        quotaMeta.type === 'METRIX_SEOUL_PANEL' ||
        quotaMeta.surveyType === 'metrix_seoul_panel' ||
        lowerName.includes('seoul_panel') ||
        lowerName.includes('metrix_seoul') ||
        safeFilename.includes('S21401') ||
        String(quotaMeta.surveyUrl || '').includes('S21401')
      );
      const isMetrix = !isMetrixSeoul && (
        quotaMeta.type === 'METRIX_PANEL' ||
        quotaMeta.surveyType === 'metrix_panel' ||
        lowerName.includes('metrix')
      );
      const isAssoc = (quotaMeta.type === 'KSTAT_ASSOC' || quotaMeta.surveyType === 'kstat_assoc' || safeFilename.startsWith('quota_assoc_'));
      const isGlobalriLiteracy = (quotaMeta.type === 'GLOBALRI_ADULT_LITERACY' || quotaMeta.surveyType === 'globalri_literacy' || lowerName.includes('globalri_adult_literacy'));
      const isGallupAgriwork = (quotaMeta.type === 'GALLUP_AGRIWORK_2025' || quotaMeta.surveyType === 'gallup_agriwork' || lowerName.includes('agriwork'));
      const isGallupReturnFarm = !isGallupAgriwork && (quotaMeta.type === 'GALLUP_RETURN_FARM' || quotaMeta.surveyType === 'gallup_return_farm' || lowerName.includes('gallup'));
      const isHrcEnergy = (quotaMeta.type === 'HRC_ENERGY_BUILDING' || quotaMeta.surveyType === 'hrc_energy' || lowerName.includes('hrc_energy'));
      const isKona = (quotaMeta.type === 'KONA_YOUTH' || quotaMeta.surveyType === 'kona_youth' || lowerName.includes('kona'));
      const isKmacKbpi = (quotaMeta.type === 'KMAC_KBPI' || quotaMeta.surveyType === 'kmac_kbpi' || lowerName.includes('kbpi') || lowerName.includes('kmac'));
      const isRelimForestry = (quotaMeta.type === 'RELIM_FORESTRY_2025' || quotaMeta.surveyType === 'relim_forestry' || quotaMeta.projectCode === 'S21629axjxr5' || lowerName.includes('relim_forestry'));
      const isEnergyTransportPrivate = (quotaMeta.type === 'ENERGY_TRANSPORT_PRIVATE_2026' || quotaMeta.surveyType === 'energy_transport_private' || lowerName.includes('energy_transport_private'));
      const isEnergyTransportCommercial = (quotaMeta.type === 'ENERGY_TRANSPORT_COMMERCIAL_2026' || quotaMeta.surveyType === 'energy_transport_commercial' || lowerName.includes('energy_transport_commercial'));
      const isPublicLangVulnerable = (quotaMeta.type === 'PUBLIC_LANG_VULNERABLE_2026' || quotaMeta.surveyType === 'public_lang_vulnerable' || lowerName.includes('public_lang'));

      if (businesses.length === 0) {
        return res.status(400).json({ error: '쿼터 파일 내에 사업자 데이터가 없습니다.' });
      }

      // 쿼터 DB 변환
      const quotaDb = businesses.map((b, idx) => ({
        seq: idx + 1,
        index: idx + 1,
        slotIndex: idx + 1,
        ...b,
        quotaStatus: b.quotaStatus || (String(b.status || '').includes('완료') ? 'completed' : 'ready'),
        usedAt: b.usedAt || null
      }));

      const resolvedQuotaTitle = quotaMeta.title || quotaMeta.name || safeFilename;
      const updated = CampaignStore.updateCampaign(campaign.id, {
        status: 'ready',
        quotaType: (isPublicLangVulnerable || isGlobalriLiteracy || isGallupReturnFarm || isKona || isKmacKbpi) ? 'b2c' : 'b2b',
        quotaSourceFile: safeFilename,
        ...(isPublicLangVulnerable ? {
          surveyType: 'public_lang_vulnerable',
          loginId: quotaMeta.interviewerId || quotaMeta.surveyorId || campaign.loginId || '6211',
          surveyorName: quotaMeta.surveyorName || campaign.surveyorName || `면접원 ${quotaMeta.interviewerId || '6211'}`,
          surveyUrl: quotaMeta.surveyUrl || campaign.surveyUrl || 'https://svybx.kr/sp7/S21617bz2928/in.asp',
          googleSheetUrl: quotaMeta.googleSheetUrl || campaign.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Y8e1eg1gRUEPNWOW8LT-riLexS-lpLs21kaZ8jZxp9g/edit',
          publicLangPolicy: {
            pacingMode: 'human',
            targetDurationMinSec: 310,
            targetDurationMaxSec: 410,
            interSurveyDelayMinSec: 60,
            interSurveyDelayMaxSec: 120,
            stopBeforeComplete: true,
            ...(campaign.publicLangPolicy || {})
          }
        } : {}),
        ...(isEnergyTransportPrivate ? {
          surveyType: 'energy_transport_private',
          loginId: quotaMeta.surveyorId || campaign.loginId || 'A105',
          loginPw: quotaMeta.surveyorId || campaign.loginPw || 'A105',
          surveyorName: quotaMeta.surveyorName || campaign.surveyorName || '김정례'
        } : {}),
        ...(isEnergyTransportCommercial ? {
          surveyType: 'energy_transport_commercial',
          loginId: quotaMeta.surveyorId || campaign.loginId || 'A105',
          loginPw: quotaMeta.surveyorId || campaign.loginPw || 'A105',
          surveyorName: quotaMeta.surveyorName || campaign.surveyorName || '김정례'
        } : {}),
        ...(isGallupAgriwork ? {
          surveyType: 'gallup_agriwork',
          loginId: '40878,47837,2283,47736,25621',
          surveyorName: '안재은·김미경·이설이·손순천·한상희',
          googleSheetUrl: `https://docs.google.com/spreadsheets/d/${quotaMeta.googleSheetId || '1ONQZjGIa2xIopaMbYS-27B_DMHBH8MlOK7tdDTC6Gz0'}/edit?gid=481207785#gid=481207785`
        } : {}),
        ...(isRelimForestry ? {
          surveyType: 'relim_forestry',
          accountKey: quotaMeta.accountKey || campaign.accountKey || '2009',
          surveyorName: quotaMeta.surveyorName || campaign.surveyorName || '지연옥',
          surveyUrl: quotaMeta.surveyUrl || campaign.surveyUrl || RELIM_FORESTRY_MLIST_URL,
          googleSheetUrl: quotaMeta.googleSheetUrl || campaign.googleSheetUrl || RELIM_FORESTRY_SHEET_URL
        } : {}),
        ...(isKmacKbpi ? {
          surveyType: 'kmac_kbpi',
          loginId: quotaMeta.loginId || campaign.loginId || '5911000005645',
          loginPw: quotaMeta.loginId || campaign.loginPw || '5911000005645',
          googleSheetUrl: quotaMeta.googleSheetUrl || campaign.googleSheetUrl || KBPI_DEFAULT_SHEET_URL
        } : {}),
        ...(isMetrixSeoul ? {
          surveyType: 'metrix_seoul_panel',
          accountKeys: Array.isArray(quotaMeta.accounts)
            ? quotaMeta.accounts.map(a => a.akey || a.accountKey).filter(Boolean)
            : (campaign.accountKeys || ['2010', '2016']),
          googleSheetUrl: quotaMeta.googleSheetUrl || campaign.googleSheetUrl || SEOUL_PANEL_DEFAULT_GSHEET_URL
        } : {}),
        ...(isMetrix ? {
          surveyType: 'metrix_panel',
          ...(quotaMeta.accounts ? { accounts: quotaMeta.accounts } : {}),
          ...(quotaMeta.googleSheetUrl ? { googleSheetUrl: quotaMeta.googleSheetUrl } : {})
        } : {}),
        ...(isAssoc ? {
          surveyType: 'kstat_assoc',
          kstatLoginId: quotaMeta.surveyorId || businesses[0]?.surveyorAccount || campaign.kstatLoginId || '가온박정순',
          kstatLoginPw: quotaMeta.kstatLoginPw || campaign.kstatLoginPw || '1234',
          kstatListUrl: quotaMeta.kstatListUrl || campaign.kstatListUrl || 'https://survey.kstat.co.kr/kstat_survey/survey/2026070801/list.php?pridSel=2026070801&josa=tapi'
        } : {}),
        ...(isGlobalriLiteracy ? {
          surveyType: 'globalri_literacy',
          loginId: quotaMeta.loginId || campaign.loginId || '01071447791',
          loginPw: quotaMeta.loginPw || campaign.loginPw || '2038020',
          surveyorName: quotaMeta.surveyorName || campaign.surveyorName || '노영미7791'
        } : {}),
        ...(isGallupReturnFarm ? {
          surveyType: 'gallup_return_farm',
          loginId: quotaMeta.surveyorId || campaign.loginId || '076_000009',
          surveyorName: quotaMeta.surveyorName || campaign.surveyorName || '백영자',
          googleSheetUrl: quotaMeta.googleSheetUrl || campaign.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Hoai6ggQWxNVTW5SyxEsvpNtMOlBO1z_ThmM6cZ6gRg/edit?gid=1470110969#gid=1470110969'
        } : {}),
        ...(isHrcEnergy ? {
          surveyType: 'hrc_energy',
          loginId: quotaMeta.surveyorId || campaign.loginId || '700275',
          loginPw: quotaMeta.surveyorId || campaign.loginPw || '700275',
          surveyorName: quotaMeta.surveyorName || campaign.surveyorName || ''
        } : {}),
        quotaConfig: {
          quotaSource: 'FILE_IMPORT',
          quotaFileName: safeFilename,
          quotaTitle: resolvedQuotaTitle,
          marketName: quotaMeta.marketName || null,
          targetCount: quotaDb.length,
          selectedFields: (quotaMeta.columns || []).map(c => c.key)
        },
        quotaDatabase: quotaDb
      });

      logger.success(`[쿼터 불러오기 완료] 캠페인 "${campaign.title}"에 "${resolvedQuotaTitle}" (${quotaDb.length}건) 제반 DB가 성공적으로 탑재되었습니다! 🎉`);

      res.json({
        success: true,
        message: `조사 쿼터(${quotaDb.length}건)를 성공적으로 탑재했습니다.`,
        campaign: updated
      });
    } catch (err) {
      logger.error('[쿼터 불러오기 실패]', err);
      res.status(500).json({ error: '쿼터 파일을 불러오는 중 오류가 발생했습니다: ' + err.message });
    }
  });

  // 쿼터 파일 기반으로 새 설문 캠페인 즉시 생성 (Create from Quota)
  app.post('/api/campaigns/create-from-quota', (req, res) => {
    const { quotaFileName, title } = req.body;
    if (!quotaFileName) {
      return res.status(400).json({ error: 'quotaFileName이 필요합니다.' });
    }

    const safeFilename = path.basename(quotaFileName);
    let jsonPath = resolveQuotaReadPath(safeFilename, quotasDir);

    if (!jsonPath || !fs.existsSync(jsonPath)) {
      ensureAssocCampaignQuotaFiles();
      jsonPath = resolveQuotaReadPath(safeFilename, quotasDir);
    }

    if (!jsonPath || !fs.existsSync(jsonPath)) {
      return res.status(404).json({ error: '쿼터 파일을 찾을 수 없습니다.' });
    }

    try {
      const quotaMeta = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
      const businesses = quotaMeta.data || quotaMeta.rows || quotaMeta.results || [];
      const resolvedQuotaTitle = quotaMeta.title || quotaMeta.name || safeFilename;
      const campTitle = title || quotaMeta.title || quotaMeta.name || `새 설문조사 (${path.basename(safeFilename, '.json')})`;

      const lowerName = safeFilename.toLowerCase();
      const isMetrixSeoul = (
        quotaMeta.type === 'METRIX_SEOUL_PANEL' ||
        quotaMeta.surveyType === 'metrix_seoul_panel' ||
        lowerName.includes('seoul_panel') ||
        lowerName.includes('metrix_seoul') ||
        safeFilename.includes('S21401') ||
        String(quotaMeta.surveyUrl || '').includes('S21401')
      );
      const isMetrix = !isMetrixSeoul && (
        quotaMeta.type === 'METRIX_PANEL' ||
        quotaMeta.surveyType === 'metrix_panel' ||
        lowerName.includes('metrix')
      );
      const isAssoc = (quotaMeta.type === 'KSTAT_ASSOC' || quotaMeta.surveyType === 'kstat_assoc' || safeFilename.startsWith('quota_assoc_'));
      const isKona = (quotaMeta.type === 'KONA_YOUTH' || quotaMeta.surveyType === 'kona_youth' || lowerName.includes('kona'));
      const isHrcEnergy = (quotaMeta.type === 'HRC_ENERGY_BUILDING' || quotaMeta.surveyType === 'hrc_energy' || lowerName.includes('hrc_energy'));
      const isGallupAgriwork = (quotaMeta.type === 'GALLUP_AGRIWORK_2025' || quotaMeta.surveyType === 'gallup_agriwork' || lowerName.includes('agriwork'));
      const isGallupReturnFarm = !isGallupAgriwork && (quotaMeta.type === 'GALLUP_RETURN_FARM' || quotaMeta.surveyType === 'gallup_return_farm' || lowerName.includes('gallup'));
      const isGlobalriLiteracy = (quotaMeta.type === 'GLOBALRI_ADULT_LITERACY' || quotaMeta.surveyType === 'globalri_literacy' || lowerName.includes('globalri_adult_literacy'));
      const isKmacKbpi = (quotaMeta.type === 'KMAC_KBPI' || quotaMeta.surveyType === 'kmac_kbpi' || lowerName.includes('kbpi') || lowerName.includes('kmac'));
      const isRelimForestry = (quotaMeta.type === 'RELIM_FORESTRY_2025' || quotaMeta.surveyType === 'relim_forestry' || quotaMeta.projectCode === 'S21629axjxr5' || lowerName.includes('relim_forestry'));
      const isEnergyTransportPrivate = (quotaMeta.type === 'ENERGY_TRANSPORT_PRIVATE_2026' || quotaMeta.surveyType === 'energy_transport_private' || lowerName.includes('energy_transport_private'));
      const isEnergyTransportCommercial = (quotaMeta.type === 'ENERGY_TRANSPORT_COMMERCIAL_2026' || quotaMeta.surveyType === 'energy_transport_commercial' || lowerName.includes('energy_transport_commercial'));
      const isPublicLangVulnerable = (quotaMeta.type === 'PUBLIC_LANG_VULNERABLE_2026' || quotaMeta.surveyType === 'public_lang_vulnerable' || lowerName.includes('public_lang'));

      const newCamp = CampaignStore.createCampaign({
        title: campTitle,
        description: isPublicLangVulnerable
          ? `SurveyBox SP7(S21617bz2928) 취약계층의 공공언어 이해도 및 소통 환경 실태 조사 · 면접원 ${quotaMeta.interviewerId || '6211'} · 건당 5~7분 · 다음 설문 1~2분 대기 · svyG025.asp 완료직전 안전대기`
          : (isEnergyTransportPrivate
            ? 'g-smartdata.co.kr Contact(SNUM=6470) 2026년 에너지총조사 수송부문(자가용·관용차) · 서울 12 + 인천 18 + 경기 16 = 46건 · AGREE(99%) 안전 대기'
            : (isEnergyTransportCommercial
              ? 'GIFT(gift.globalri.it [면접원]) ➔ svybx.kr(PID=S21756wrhm32) 2026년 에너지총조사 수송부문(개인택시·개인화물) · 서울 8 + 인천 8 + 경기 7 = 23건 · Out.asp 직전 99% 안전 대기'
              : (isGallupAgriwork
                ? '한국갤럽 G-CAPI V3 · 2025년 기준 농업고용인력 실태조사 (경영체 20260168 + 내국인 근로자 20260193 · 안재은·김미경·이설이·손순천·한상희)'
                : (isRelimForestry
                  ? `SurveyBox SP7(S21629axjxr5) 2025년 기준 산림·정원산업조사 · 선정 197 + 예비 145건 · KSIC 46101/46104 산림비중 100% · DQ(svyI058.asp, 99%) 완료직전 안전대기`
                  : (isKmacKbpi
                    ? `KMA Research CAPI(ID:230) 2027년 한국산업의브랜드파워(K-BPI) 조사 · 서울 노원구청/인천시청 미세분산 GPS · 품목별 구입경험 연동`
                    : (isGallupReturnFarm
                      ? `한국갤럽 G-CAII(20263603) 2026년 귀농귀촌 실태조사(귀농) · 강원 홍천군 GPS 자동 주입 · 방문기록 검증 · 8종 필체 전자서명 · 완료 직전(Page 118) 안전 정지`
                      : (isMetrixSeoul
                        ? `메트릭스 Surveybox(S21401by41s3) 2026년 서울시 소상공인 사업체 패널조사(5차) · 동의서(svyA115.asp, 99%) 안전 대기`
                        : (isGlobalriLiteracy
                          ? `글로벌리서치 통합조사시스템(GIFT) 제5차 성인문해능력조사 (${quotaMeta.surveyorName || ''})`
                          : (isHrcEnergy
                            ? `한국리서치 TAPI(2026-89-0342C) 건물 부문 에너지총조사 (조사원: ${quotaMeta.surveyorId || ''} ${quotaMeta.surveyorName || ''} · 기입력 항목 보존)`
                            : (isKona
                              ? '화성특례시 만족도 청소년 설문조사 (코나체인 리서치플랫폼)'
                              : (isMetrix
                                ? '메트릭스 경기도 소상공인 사업체패널 3차조사'
                                : (isAssoc
                                  ? `2026년 전통시장 및 상점가 조사 (상인회 전용 · 조사원: ${quotaMeta.surveyorId || businesses[0]?.surveyorAccount || ''})`
                                  : (quotaMeta.marketName
                                    ? `${quotaMeta.marketName} 온누리상품권 가맹 소상공인 대상 설문조사`
                                    : `${quotaMeta.keyword || '사업주'} 대상 설문조사`))))))))))))),
        quotaType: (isPublicLangVulnerable || isKona || isGallupReturnFarm || isGlobalriLiteracy || isKmacKbpi) ? 'b2c' : 'b2b',
        surveyType: isPublicLangVulnerable
          ? 'public_lang_vulnerable'
          : (isEnergyTransportPrivate
            ? 'energy_transport_private'
            : (isEnergyTransportCommercial
              ? 'energy_transport_commercial'
              : (isGallupAgriwork
                ? 'gallup_agriwork'
                : (isRelimForestry
                  ? 'relim_forestry'
                  : (isKmacKbpi
                    ? 'kmac_kbpi'
                    : (isGallupReturnFarm
                      ? 'gallup_return_farm'
                      : (isMetrixSeoul
                        ? 'metrix_seoul_panel'
                        : (isGlobalriLiteracy
                          ? 'globalri_literacy'
                          : (isHrcEnergy
                            ? 'hrc_energy'
                            : (isKona
                              ? 'kona_youth'
                              : (isMetrix ? 'metrix_panel' : (isAssoc ? 'kstat_assoc' : 'kstat_store')))))))))))),
        quotaSourceFile: safeFilename,
        ...(isPublicLangVulnerable ? {
          loginId: quotaMeta.interviewerId || quotaMeta.surveyorId || '6211',
          surveyorName: quotaMeta.surveyorName || `면접원 ${quotaMeta.interviewerId || '6211'}`,
          surveyUrl: quotaMeta.surveyUrl || 'https://svybx.kr/sp7/S21617bz2928/in.asp',
          googleSheetUrl: quotaMeta.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Y8e1eg1gRUEPNWOW8LT-riLexS-lpLs21kaZ8jZxp9g/edit',
          publicLangPolicy: {
            pacingMode: 'human',
            targetDurationMinSec: 310,
            targetDurationMaxSec: 410,
            interSurveyDelayMinSec: 60,
            interSurveyDelayMaxSec: 120,
            stopBeforeComplete: true
          }
        } : {}),
        ...(isGallupAgriwork ? {
          loginId: '40878,47837,2283,47736,25621',
          surveyorName: '안재은·김미경·이설이·손순천·한상희',
          googleSheetUrl: `https://docs.google.com/spreadsheets/d/${quotaMeta.googleSheetId || '1ONQZjGIa2xIopaMbYS-27B_DMHBH8MlOK7tdDTC6Gz0'}/edit?gid=481207785#gid=481207785`
        } : {}),
        ...(isRelimForestry ? {
          accountKey: quotaMeta.accountKey || '2009',
          surveyorName: quotaMeta.surveyorName || '지연옥',
          surveyUrl: quotaMeta.surveyUrl || RELIM_FORESTRY_MLIST_URL,
          googleSheetUrl: quotaMeta.googleSheetUrl || RELIM_FORESTRY_SHEET_URL
        } : {}),
        ...(isKmacKbpi ? {
          loginId: quotaMeta.loginId || '5911000005645',
          loginPw: quotaMeta.loginId || '5911000005645',
          googleSheetUrl: quotaMeta.googleSheetUrl || KBPI_DEFAULT_SHEET_URL
        } : {}),
        ...(isMetrixSeoul ? {
          accountKeys: Array.isArray(quotaMeta.accounts)
            ? quotaMeta.accounts.map(a => a.akey || a.accountKey).filter(Boolean)
            : ['2010', '2016'],
          googleSheetUrl: quotaMeta.googleSheetUrl || SEOUL_PANEL_DEFAULT_GSHEET_URL
        } : {}),
        ...(isMetrix ? {
          ...(quotaMeta.accounts ? { accounts: quotaMeta.accounts } : {}),
          ...(quotaMeta.googleSheetUrl ? { googleSheetUrl: quotaMeta.googleSheetUrl } : {})
        } : {}),
        ...(isAssoc ? {
          kstatLoginId: quotaMeta.surveyorId || businesses[0]?.surveyorAccount || '가온박정순',
          kstatLoginPw: quotaMeta.kstatLoginPw || '1234',
          kstatListUrl: quotaMeta.kstatListUrl || 'https://survey.kstat.co.kr/kstat_survey/survey/2026070801/list.php?pridSel=2026070801&josa=tapi'
        } : {}),
        ...(isGlobalriLiteracy ? {
          loginId: quotaMeta.loginId || '01071447791',
          loginPw: quotaMeta.loginPw || '2038020',
          surveyorName: quotaMeta.surveyorName || '노영미7791',
          quotaSourceFile: safeFilename
        } : {}),
        ...(isHrcEnergy ? {
          loginId: quotaMeta.surveyorId || '700275',
          loginPw: quotaMeta.surveyorId || '700275',
          surveyorName: quotaMeta.surveyorName || ''
        } : {}),
        ...(isGallupReturnFarm ? {
          loginId: quotaMeta.surveyorId || '076_000009',
          surveyorName: quotaMeta.surveyorName || '백영자',
          googleSheetUrl: quotaMeta.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Hoai6ggQWxNVTW5SyxEsvpNtMOlBO1z_ThmM6cZ6gRg/edit?gid=1470110969#gid=1470110969'
        } : {})
      });

      const quotaDb = businesses.map((b, idx) => ({
        seq: idx + 1,
        index: idx + 1,
        slotIndex: idx + 1,
        ...b,
        quotaStatus: b.quotaStatus || (String(b.status || '').includes('완료') ? 'completed' : 'ready'),
        usedAt: b.usedAt || null
      }));

      // 기존 캠페인 중 사용자가 커스텀 설정한 masterBaseline이 있으면 신규 캠페인에 자동 복제 장착
      let inheritedBaseline = null;
      const allCamps = CampaignStore.getAllCampaigns();
      const bestSource = (isPublicLangVulnerable || isGallupAgriwork || isRelimForestry || isMetrixSeoul || isGallupReturnFarm || isMetrix || isHrcEnergy || isKona)
        ? allCamps.find(c => c.id !== newCamp.id && c.surveyType === newCamp.surveyType && c.masterBaseline)
        : (isGlobalriLiteracy
          ? allCamps.find(c => c.id !== newCamp.id && c.surveyType === 'globalri_literacy' && c.masterBaseline)
          : (isAssoc
            ? (allCamps.find(c => c.id !== newCamp.id && (c.surveyType === 'kstat_assoc' || String(c.title || '').includes('상인회')) && c.masterBaseline && c.masterBaseline.assocMode) ||
               allCamps.find(c => c.id !== newCamp.id && (c.surveyType === 'kstat_assoc' || String(c.title || '').includes('상인회')) && c.masterBaseline))
            : (allCamps.find(c => c.id !== newCamp.id && (!c.surveyType || c.surveyType === 'kstat_store') && c.masterBaseline && c.masterBaseline.groups) ||
               allCamps.find(c => c.id !== newCamp.id && (!c.surveyType || c.surveyType === 'kstat_store') && c.masterBaseline))));
      if (bestSource && bestSource.masterBaseline) {
        inheritedBaseline = JSON.parse(JSON.stringify(bestSource.masterBaseline));
        if (inheritedBaseline.groups) {
          ['group1', 'group2', 'group3'].forEach(g => {
            if (inheritedBaseline.groups[g]) {
              if (inheritedBaseline.groups[g].employeeFamilyMin === 1 && inheritedBaseline.groups[g].employeeFamilyMax === 1) {
                inheritedBaseline.groups[g].employeeFamily = 0;
                inheritedBaseline.groups[g].employeeFamilyMin = 0;
                inheritedBaseline.groups[g].employeeFamilyMax = 0;
              }
            }
          });
        }
        logger.info(`[마스터 기준점 자동 계승] 기존 캠페인 "${bestSource.title}"의 기준점 설정을 신규 캠페인에 자동 복제 장착했습니다.`);
      }

      const updated = CampaignStore.updateCampaign(newCamp.id, {
        status: 'ready',
        quotaSourceFile: safeFilename,
        quotaConfig: {
          quotaSource: 'FILE_IMPORT',
          quotaFileName: safeFilename,
          quotaTitle: resolvedQuotaTitle,
          marketName: quotaMeta.marketName || null,
          targetCount: quotaDb.length,
          selectedFields: (quotaMeta.columns || []).map(c => c.key)
        },
        quotaDatabase: quotaDb,
        ...(inheritedBaseline ? { masterBaseline: inheritedBaseline } : {}),
        hasMasterBlueprint: Boolean(newCamp.hasMasterBlueprint || inheritedBaseline)
      });

      logger.success(`[새 설문 캠페인 생성] 쿼터 "${resolvedQuotaTitle}" 기반으로 캠페인 "${campTitle}" (ID: ${newCamp.id})이 생성되었습니다!`);

      res.status(201).json({
        success: true,
        message: '설문 캠페인이 성공적으로 생성되었습니다.',
        campaign: updated
      });
    } catch (err) {
      logger.error('[캠페인 생성 실패]', err);
      res.status(500).json({ error: '캠페인 생성 중 오류가 발생했습니다: ' + err.message });
    }
  });

  // 캠페인 쿼터와 케이스탯 1:1 슬롯 매핑 바인딩
  app.post('/api/campaigns/:id/bind-slots', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }

      const { slots = [], resetStatus = false } = req.body;
      if (!Array.isArray(slots) || slots.length === 0) {
        return res.status(400).json({ error: '매핑할 슬롯 데이터 목록이 없습니다.' });
      }

      const quotaDb = campaign.quotaDatabase || [];
      if (quotaDb.length === 0) {
        return res.status(400).json({ error: '캠페인에 등록된 쿼터 데이터가 없습니다.' });
      }

      const isAssoc = (campaign.surveyType === 'kstat_assoc');
      let mappedCount = 0;
      const usedSlotUrls = new Set();
      const usedRanIds = new Set();

      for (let idx = 0; idx < quotaDb.length; idx++) {
        const biz = quotaDb[idx];
        const rowNum = biz.index || biz.seq || idx + 1;
        let slot = slots.find(s => Number(s.index || s.seq) === Number(rowNum));
        if (!slot) {
          slot = slots[idx];
        }

        if (slot && slot.slotUrl !== undefined) {
          let rawUrl = String(slot.slotUrl || '').trim();
          if (!rawUrl) {
            delete biz.slotUrl;
            delete biz.surveyUrl;
            delete biz.evalUrl;
            delete biz.ranId;
            delete biz.slotIndex;
            delete biz.slotExtra;
            continue;
          }

          if (!/^https?:\/\//i.test(rawUrl) && /^[A-Za-z0-9_-]{6,20}$/.test(rawUrl)) {
            rawUrl = isAssoc
              ? `https://kstat.surveys.kr/2026/P26042401A/index.asp?KID=${rawUrl}&type=tapi&prid=2026070801&mnid=900001364&srt=1`
              : `https://kstat.surveys.kr/2026/P26042401B/index.asp?KID=${rawUrl}&type=tapi&prid=2026070802&mnid=900001346&srt=1`;
          }

          const extractedRanId = slot.ranId || slot.ran_id || (rawUrl.match(/[?&]KID=([^&#\s]+)/i)?.[1] || null);
          if (usedSlotUrls.has(rawUrl) || (extractedRanId && usedRanIds.has(extractedRanId))) {
            return res.status(409).json({
              error: `[#${rowNum} ${biz.companyName || biz.marketName || '점포'}] 다른 점포와 중복된 슬롯 URL(KID: ${extractedRanId || rawUrl})이 감지되었습니다. 각 점포마다 고유한 슬롯을 매핑해 주세요.`
            });
          }

          const prevUrl = biz.slotUrl || '';
          usedSlotUrls.add(rawUrl);
          if (extractedRanId) usedRanIds.add(extractedRanId);

          biz.slotUrl = rawUrl;
          biz.surveyUrl = rawUrl;
          biz.slotIndex = slot.slotIndex || rowNum;
          biz.slotExtra = slot.slotExtra || slot.extraLabel || `(${rowNum - 1})추가`;
          biz.ranId = extractedRanId;
          if (extractedRanId) {
            biz.evalUrl = slot.evalUrl || (isAssoc
              ? `https://kstat.surveys.kr/2026/P26042401AA/index.asp?KID=${extractedRanId}&type=tapi&prid=2026070801&mnid=900001364&srt=2`
              : `https://kstat.surveys.kr/2026/P26042401BA/index.asp?KID=${extractedRanId}&type=tapi&prid=2026070802&mnid=900001346&srt=2`);
          }
          mappedCount++;

          if (resetStatus) {
            biz.quotaStatus = 'ready';
            biz.pilotAt = null;
            biz.completedAt = null;
            biz.usedAt = null;
            biz.capturedSteps = [];
          } else if (prevUrl !== rawUrl && biz.quotaStatus === 'error') {
            biz.quotaStatus = 'ready';
          }
        } else if (biz.slotUrl) {
          mappedCount++;
        }
      }

      const firstSlot = quotaDb[0]?.slotUrl;
      const guidelineConfig = {
        ...(campaign.guidelineConfig || {}),
        ...(firstSlot ? { surveyUrl: firstSlot } : {})
      };

      const updated = CampaignStore.updateCampaign(campaign.id, {
        quotaDatabase: quotaDb,
        guidelineConfig,
        ...(resetStatus ? { status: 'ready' } : {})
      });

      // 원본 쿼터 JSON/XLSX 동기화
      try {
        const quotaFiles = fs.readdirSync(quotasDir).filter(f => f.endsWith('.json'));
        const linkedQuotaFile = campaign.quotaConfig?.quotaFileName || campaign.quotaSourceFile || campaign.quotaFileName;
        const marketName = quotaDb[0]?.marketName;
        const matchedFile = quotaFiles.find(f => {
          if (linkedQuotaFile && f === linkedQuotaFile) return true;
          if (marketName && f.includes(marketName)) return true;
          return false;
        });

        if (matchedFile) {
          const fullJsonPath = path.join(quotasDir, matchedFile);
          const quotaJson = JSON.parse(fs.readFileSync(fullJsonPath, 'utf8'));
          const qList = quotaJson.data || quotaJson.merchants || [];
          qList.forEach((qm, qIdx) => {
            const matchedBiz = quotaDb.find(b => (b.bizNumber && b.bizNumber === qm.bizNumber) || ((b.index || b.seq) === (qm.seq || qm.index || qIdx + 1)));
            if (matchedBiz) {
              qm.slotUrl = matchedBiz.slotUrl || '';
              qm.surveyUrl = matchedBiz.surveyUrl || matchedBiz.slotUrl || '';
              qm.evalUrl = matchedBiz.evalUrl || '';
              qm.slotIndex = matchedBiz.slotIndex || null;
              qm.slotExtra = matchedBiz.slotExtra || '';
              qm.ranId = matchedBiz.ranId || null;
            }
          });
          writeJsonAtomicSync(fullJsonPath, quotaJson);

          const xlsxPath = fullJsonPath.replace(/\.json$/, '.xlsx');
          if (qList.length > 0) {
            exportBusinessesToExcel({
              data: qList,
              columns: quotaJson.columns,
              filePath: xlsxPath
            });
          }
        }
      } catch (syncErr) {
        logger.warn('[슬롯 매핑 쿼터파일 동기화 주의]', syncErr.message);
      }

      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: updated.quotaDatabase
      });
      logger.success(`[슬롯 1:1 매핑 완료] 캠페인 "${campaign.title}": 총 ${quotaDb.length}개 중 ${mappedCount}개 슬롯 바인딩 완료!`);

      res.json({
        success: true,
        message: `총 ${quotaDb.length}개 쿼터 중 ${mappedCount}개 점포에 케이스탯 슬롯(본 설문 + 조사원 평가 URL)이 1:1 매칭되었습니다.${resetStatus ? ' (전체 상태가 대기로 초기화되었습니다)' : ' (기존 완료 점포 상태 유지)'}`,
        mappedCount,
        totalCount: quotaDb.length,
        quotaDatabase: updated.quotaDatabase
      });
    } catch (err) {
      logger.error('[슬롯 매핑 실패]', err);
      res.status(500).json({ error: '슬롯 매핑 중 오류가 발생했습니다: ' + err.message });
    }
  });

  // 한국리서치 에너지총조사(hrc_energy) 쿼터별 T41(입점시설) / B1-1(냉난방설비) 가이드 저장
  app.post('/api/campaigns/:id/hrc-quota-guide', (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }
      const quotaDb = Array.isArray(campaign.quotaDatabase) ? campaign.quotaDatabase : [];
      if (quotaDb.length === 0) {
        return res.status(400).json({ error: '캠페인에 등록된 쿼터 데이터가 없습니다.' });
      }

      const { targetSeqs = [], targetUids = [], t41Codes, b11Codes, ehpUnitKw } = req.body || {};
      const seqSet = new Set((Array.isArray(targetSeqs) ? targetSeqs : []).map(n => Number(n)));
      const uidSet = new Set((Array.isArray(targetUids) ? targetUids : []).map(u => String(u).trim()));

      let updatedCount = 0;
      quotaDb.forEach((item, idx) => {
        const seq = Number(item.index || item.seq || (idx + 1));
        const uid = String(item.uid || '').trim();
        if (seqSet.has(seq) || (uid && uidSet.has(uid))) {
          if (Array.isArray(t41Codes)) {
            item.t41Codes = t41Codes.map(String).filter(Boolean);
          }
          if (Array.isArray(b11Codes)) {
            item.b11Codes = b11Codes.map(String).filter(Boolean);
          }
          if (ehpUnitKw !== undefined && ehpUnitKw !== null && ehpUnitKw !== '') {
            const parsedKw = Number(ehpUnitKw);
            if (!Number.isNaN(parsedKw) && parsedKw > 0) {
              item.ehpUnitKw = parsedKw;
            }
          }
          updatedCount++;
        }
      });

      const updated = CampaignStore.updateCampaign(campaign.id, {
        quotaDatabase: quotaDb
      });

      // 원본 쿼터 JSON 파일(quota_hrc_energy_260342.json 등) 동기화
      try {
        const hrcQuotaPath = path.join(quotasDir, 'quota_hrc_energy_260342.json');
        if (fs.existsSync(hrcQuotaPath)) {
          const qJson = JSON.parse(fs.readFileSync(hrcQuotaPath, 'utf8'));
          const qList = qJson.data || qJson.merchants || [];
          qList.forEach((qm, qIdx) => {
            const qUid = String(qm.uid || '').trim();
            const matched = quotaDb.find(b => (qUid && String(b.uid || '').trim() === qUid) || Number(b.index || b.seq) === Number(qm.index || qm.seq || (qIdx + 1)));
            if (matched) {
              if (Array.isArray(matched.t41Codes)) qm.t41Codes = matched.t41Codes;
              if (Array.isArray(matched.b11Codes)) qm.b11Codes = matched.b11Codes;
              if (matched.ehpUnitKw) qm.ehpUnitKw = matched.ehpUnitKw;
            }
          });
          writeJsonAtomicSync(hrcQuotaPath, qJson);
        }
      } catch (syncErr) {
        logger.warn('[HRC 에너지총조사 쿼터 가이드 파일 동기화 주의]', syncErr.message);
      }

      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: updated.quotaDatabase
      });

      res.json({
        success: true,
        updatedCount,
        message: `${updatedCount}개 건물 쿼터에 T41(입점시설) 및 B1-1(냉난방설비) 가이드가 저장되었습니다.`,
        quotaDatabase: updated.quotaDatabase
      });
    } catch (err) {
      logger.error('[HRC 쿼터 가이드 저장 실패]', err);
      res.status(500).json({ error: '쿼터 가이드 저장 중 오류가 발생했습니다: ' + err.message });
    }
  });

  // 단계별 화면 캡처 목록 조회 (쿼터 사업자별 1:1 매핑)
  app.get('/api/campaigns/:id/screenshots', (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    const quotaDb = campaign.quotaDatabase || [];
    const quotaIndex = req.query.quotaIndex ? parseInt(req.query.quotaIndex, 10) : null;

    if (quotaIndex) {
      const targetBiz = quotaDb.find(b => (b.index || b.seq) === quotaIndex);
      if (!targetBiz) {
        return res.status(404).json({ error: '해당 순번의 쿼터 사업자를 찾을 수 없습니다.' });
      }

      if (targetBiz.capturedSteps && targetBiz.capturedSteps.length > 0) {
        return res.json({
          success: true,
          bizName: targetBiz.companyName || targetBiz.name,
          quotaIndex,
          videoUrl: targetBiz.videoUrl || null,
          screenshots: targetBiz.capturedSteps
        });
      }

      const itemDir = path.join(reportsDir, campaign.id, `item_${quotaIndex}`);
      if (fs.existsSync(itemDir)) {
        const files = fs.readdirSync(itemDir).filter(f => f.endsWith('.png'));
        const order = ['Q1', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10', 'P11', 'P12', 'P13', 'P14', 'Agree'];
        const screenshots = [];
        order.forEach((step, idx) => {
          const matchFile = files.find(f => f.includes(`step_${step}_`));
          if (matchFile) {
            screenshots.push({
              step,
              stepIndex: idx + 1,
              title: step === 'Agree' ? '개인정보 수집 동의' : `${step} 단계 응답 완료`,
              file: matchFile,
              url: `/reports/${campaign.id}/item_${quotaIndex}/${matchFile}`
            });
          }
        });

        if (screenshots.length > 0) {
          return res.json({
            success: true,
            bizName: targetBiz.companyName || targetBiz.name,
            quotaIndex,
            screenshots
          });
        }
      }

      return res.json({
        success: true,
        bizName: targetBiz.companyName || targetBiz.name,
        quotaIndex,
        screenshots: [],
        message: `"${targetBiz.companyName || targetBiz.name}" 점포의 캡처 파일이 아직 없습니다.`
      });
    }

    const executedBizList = quotaDb.filter(b => b.capturedSteps && b.capturedSteps.length > 0);
    if (executedBizList.length > 0) {
      const latestBiz = executedBizList[executedBizList.length - 1];
      return res.json({
        success: true,
        bizName: latestBiz.companyName || latestBiz.name,
        quotaIndex: latestBiz.index || latestBiz.seq,
        videoUrl: latestBiz.videoUrl || null,
        screenshots: latestBiz.capturedSteps
      });
    }

    res.json({ success: true, screenshots: [], message: '실행 완료된 스크린샷이 없습니다.' });
  });

  // K-BPI 개별 응답자 품목 슬롯의 구입경험('있음' ⇄ '없음') 토글 API
  app.post('/api/campaigns/:id/kbpi-toggle-exp', (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }
    const { seq, slot, syncSheet = false } = req.body || {};
    const quotaDb = campaign.quotaDatabase || [];
    const target = quotaDb.find((q, idx) => Number(q.seq || q.index || (idx + 1)) === Number(seq));
    if (!target) {
      return res.status(404).json({ error: '대상 쿼터 행을 찾을 수 없습니다.' });
    }

    const configs = normalizeCategoryConfigs(target.categoryConfigs || [], Math.max(20, Number(slot) || 1), target);
    const slotIdx = Math.max(0, Number(slot) - 1);
    const hasScannedName = Boolean(String(configs[slotIdx]?.categoryName || '').trim());
    const cur = configs[slotIdx]?.purchaseExp || '';
    const nextExp = hasScannedName
      ? (cur === '있음' ? '없음' : '있음')
      : (cur === '있음' ? '없음' : (cur === '없음' ? '' : '있음'));
    configs[slotIdx].purchaseExp = nextExp;
    if (nextExp === '없음') configs[slotIdx].topBrand = '없음';
    else if (nextExp === '있음' && configs[slotIdx].topBrand === '없음') configs[slotIdx].topBrand = '';
    target.categoryConfigs = normalizeCategoryConfigs(configs, Math.max(20, Number(slot) || 1), target);

    const kbpiAccountId = String(campaign.loginId || '5911000005645').trim();
    CampaignStore.updateCampaign(campaign.id, { quotaDatabase: quotaDb });
    persistKbpiQuotaDatabase({ quotaDatabase: quotaDb, quotasDir, loginId: kbpiAccountId, tabName: kbpiAccountId });
    logger.broadcast({
      type: 'QUOTA_UPDATED',
      campaignId: campaign.id,
      quotaDatabase: quotaDb
    });

    if (syncSheet) {
      syncKbpiProgressToGoogleSheet({
        quotaDatabase: quotaDb,
        sheetUrl: campaign.googleSheetUrl || KBPI_DEFAULT_SHEET_URL,
        tabName: kbpiAccountId,
        quotasDir
      }).catch(err => logger.warn(`[K-BPI 토글 시트 동기화 경고] ${err.message}`));
    }

    res.json({
      success: true,
      seq: Number(seq),
      slot: Number(slot),
      categoryName: target.categoryConfigs[slotIdx]?.categoryName || '',
      purchaseExp: nextExp,
      topBrand: target.categoryConfigs[slotIdx]?.topBrand || '',
      quotaDatabase: quotaDb
    });
  });

  // K-BPI 출제 브랜드 스캔 가이드 전용 구입경험('있음' / '없음') 일괄 제어 API
  app.post('/api/campaigns/:id/kbpi-bulk-category-exp', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }
      const {
        mode = 'category',
        categoryName = '',
        purchaseExp = '있음',
        yesRate = null,
        targetSeqs = null,
        seq = null,
        slots = [],
        syncSheet = false
      } = req.body || {};

      const quotaDb = campaign.quotaDatabase || [];
      const seqSet = (Array.isArray(targetSeqs) && targetSeqs.length > 0)
        ? new Set(targetSeqs.map(n => Number(n)).filter(n => !isNaN(n)))
        : null;
      const cleanTargetCat = String(categoryName || '').replace(/브랜드$/g, '').trim();
      const validExp = purchaseExp === '없음' ? '없음' : (purchaseExp === '' ? '' : '있음');

      let updatedRespondents = 0;
      let updatedSlots = 0;

      if (mode === 'auto_recommend') {
        const resStats = applyRealisticUsageRatesAcrossQuotaDb(quotaDb, {
          targetSeqSet: seqSet,
          preserveCompletedAndZq6: true,
          rateOverrides: campaign.kbpiPolicy?.categoryRateOverrides || null
        });
        quotaDb.forEach((q) => {
          q.categoryConfigs = normalizeCategoryConfigs(q.categoryConfigs || [], 20, q);
        });
        updatedRespondents = resStats.updatedRespondents;
        updatedSlots = resStats.updatedSlots;
      } else if (mode === 'category_rate' && cleanTargetCat && yesRate !== null && !isNaN(Number(yesRate))) {
        const pct = Math.max(0, Math.min(100, Number(yesRate)));
        const occs = [];
        quotaDb.forEach((q, idx) => {
          const rowSeq = Number(q.seq || q.index || (idx + 1));
          const inScope = !seqSet || seqSet.has(rowSeq);
          const qs = String(q.quotaStatus || '').trim();
          const st = String(q.status || '').trim();
          const locked = !inScope || qs === 'completed' || st === '완료' || ((qs === 'pilot_done' && !/문항4/.test(st)) || /완료직전/.test(st));
          q.categoryConfigs = normalizeCategoryConfigs(q.categoryConfigs || [], 20, q);
          q.categoryConfigs.forEach((cfg) => {
            const cName = String(cfg?.categoryName || '').replace(/브랜드$/g, '').trim();
            if (cName === cleanTargetCat) {
              occs.push({
                q,
                rowSeq,
                cfg,
                locked,
                hardNone: isHardNoneForRespondent(cfg.categoryName, q),
                affinity: scoreRespondentCategoryAffinity(cfg.categoryName, q)
              });
            }
          });
        });
        const desiredTotalYes = pct >= 100 ? occs.length : Math.round((occs.length * pct) / 100);
        const lockedYes = occs.filter(o => o.locked && o.cfg.purchaseExp !== '없음').length;
        const unlocked = occs.filter(o => !o.locked);
        const changedRows = new Set();
        unlocked.filter(o => o.hardNone).forEach(o => {
          o.cfg.purchaseExp = '없음';
          o.cfg.topBrand = '없음';
          o.cfg.channel = '';
          changedRows.add(o.q);
          updatedSlots++;
        });
        const eligible = unlocked.filter(o => !o.hardNone).sort((a, b) => b.affinity - a.affinity);
        const remainYes = pct >= 100 ? eligible.length : Math.max(0, Math.min(eligible.length, desiredTotalYes - lockedYes));
        eligible.forEach((o, i) => {
          if (i < remainYes) {
            o.cfg.purchaseExp = '있음';
            if (o.cfg.topBrand === '없음') o.cfg.topBrand = '';
          } else {
            o.cfg.purchaseExp = '없음';
            o.cfg.topBrand = '없음';
            o.cfg.channel = '';
          }
          changedRows.add(o.q);
          updatedSlots++;
        });
        changedRows.forEach(q => {
          q.categoryConfigs = normalizeCategoryConfigs(q.categoryConfigs, 20, q);
        });
        updatedRespondents = changedRows.size;
      } else {
        quotaDb.forEach((q, idx) => {
          const rowSeq = Number(q.seq || q.index || (idx + 1));
          if (mode === 'respondent_slots') {
            if (Number(seq) !== rowSeq) return;
            const configs = normalizeCategoryConfigs(q.categoryConfigs || [], 20, q);
            let rowChanged = false;
            (Array.isArray(slots) ? slots : []).forEach(s => {
              const sIdx = Math.max(0, Number(s.slot || 1) - 1);
              if (configs[sIdx]) {
                const sExp = s.purchaseExp === '없음' ? '없음' : (s.purchaseExp === '' ? '' : '있음');
                configs[sIdx].purchaseExp = sExp;
                if (sExp === '없음') configs[sIdx].topBrand = '없음';
                else if (sExp === '있음' && configs[sIdx].topBrand === '없음') configs[sIdx].topBrand = '';
                updatedSlots++;
                rowChanged = true;
              }
            });
            if (rowChanged) {
              q.categoryConfigs = normalizeCategoryConfigs(configs, 20, q);
              updatedRespondents++;
            }
            return;
          }

          if (seqSet && !seqSet.has(rowSeq)) return;
          const configs = normalizeCategoryConfigs(q.categoryConfigs || [], 20, q);
          let rowChanged = false;

          configs.forEach((cfg) => {
            const cName = String(cfg?.categoryName || '').replace(/브랜드$/g, '').trim();
            if (!cName) return;
            if (mode === 'category') {
              if (cName === cleanTargetCat) {
                cfg.purchaseExp = validExp;
                if (validExp === '없음') cfg.topBrand = '없음';
                else if (validExp === '있음' && cfg.topBrand === '없음') cfg.topBrand = '';
                updatedSlots++;
                rowChanged = true;
              }
            } else if (mode === 'all') {
              cfg.purchaseExp = validExp;
              if (validExp === '없음') cfg.topBrand = '없음';
              else if (validExp === '있음' && cfg.topBrand === '없음') cfg.topBrand = '';
              updatedSlots++;
              rowChanged = true;
            }
          });

          if (rowChanged) {
            q.categoryConfigs = normalizeCategoryConfigs(configs, 20, q);
            updatedRespondents++;
          }
        });
      }

      const kbpiAccountId = String(campaign.loginId || '5911000005645').trim();
      CampaignStore.updateCampaign(campaign.id, { quotaDatabase: quotaDb });
      persistKbpiQuotaDatabase({ quotaDatabase: quotaDb, quotasDir, loginId: kbpiAccountId, tabName: kbpiAccountId });
      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: quotaDb
      });

      if (syncSheet) {
        syncKbpiProgressToGoogleSheet({
          quotaDatabase: quotaDb,
          sheetUrl: campaign.googleSheetUrl || KBPI_DEFAULT_SHEET_URL,
          tabName: kbpiAccountId,
          quotasDir
        }).catch(err => logger.warn(`[K-BPI 가이드 일괄 시트 동기화 경고] ${err.message}`));
      }

      res.json({
        success: true,
        mode,
        updatedRespondents,
        updatedSlots,
        message: `${updatedRespondents}명 (${updatedSlots}개 품목 슬롯)의 구입경험 설정이 반영되었습니다.${syncSheet ? ' (구글 시트 동기화 진행 중)' : ''}`,
        quotaDatabase: quotaDb
      });
    } catch (err) {
      logger.error('[K-BPI 구입경험 일괄 변경 오류]', err);
      res.status(500).json({ error: err.message });
    }
  });

  // [KMAC 2027 K-BPI] 현재까지 응답한 내용 웹 확인용 실시간 요약 조회 API
  const resolveTargetKbpiCampaign = (idParam = '') => {
    const cleanId = String(idParam || '').trim();
    if (cleanId) {
      const byId = CampaignStore.getCampaignById(cleanId);
      if (byId) return byId;
    }
    const defaultCamp = CampaignStore.getCampaignById('camp_kmac_kbpi_5911000005645');
    if (defaultCamp) return defaultCamp;
    const all = CampaignStore.getAllCampaigns() || [];
    return all.find(c => c.surveyType === 'kmac_kbpi') || null;
  };

  app.get('/api/kbpi/response-summary', (req, res) => {
    try {
      const campaign = resolveTargetKbpiCampaign(req.query.id);
      if (!campaign) {
        return res.status(404).json({ error: 'K-BPI 설문 캠페인을 찾을 수 없습니다.' });
      }
      res.json(buildKbpiResponseSummary(campaign));
    } catch (err) {
      logger.error('[K-BPI 응답 리포트 조회 오류]', err);
      res.status(500).json({ error: err.message });
    }
  });

  app.get('/api/campaigns/:id/kbpi-response-summary', (req, res) => {
    try {
      const campaign = resolveTargetKbpiCampaign(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }
      res.json(buildKbpiResponseSummary(campaign));
    } catch (err) {
      logger.error('[K-BPI 캠페인별 응답 리포트 조회 오류]', err);
      res.status(500).json({ error: err.message });
    }
  });

  // [KMAC 2027 K-BPI] CAPI 서버에 실제 저장된 응답(PREV_DATA) 읽기 전용 동기화 API (제출/수정 절대 없음)
  app.post('/api/campaigns/:id/kbpi-sync-capi-answers', async (req, res) => {
    try {
      const campaign = resolveTargetKbpiCampaign(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }
      if (isCampaignTaskRunning(campaign.id)) {
        return res.status(409).json({ error: '현재 해당 캠페인의 자동화 배치가 실행 중입니다. 완료 후 조회해 주세요.' });
      }

      const quotaDb = Array.isArray(campaign.quotaDatabase) ? campaign.quotaDatabase : [];
      const reqSeqs = Array.isArray(req.body?.targetSeqs)
        ? new Set(req.body.targetSeqs.map(n => Number(n)).filter(n => !isNaN(n)))
        : null;

      const targetItems = quotaDb.filter((q, idx) => {
        const seq = Number(q.seq || q.index || (idx + 1));
        if (reqSeqs && reqSeqs.size > 0) return reqSeqs.has(seq);
        const qs = String(q.quotaStatus || '');
        const st = String(q.status || '');
        return qs === 'pilot_done' || qs === 'completed' || /완료직전|^완료$/.test(st);
      });

      if (targetItems.length === 0) {
        return res.status(400).json({ error: '동기화할 응답 완료(또는 완료직전 대기) 대상자가 없습니다.' });
      }

      const syncOut = await fetchReadOnlyKbpiCapiAnswers({
        campaign,
        targetItems,
        onProgress: ({ message }) => logger.info(`[K-BPI 읽기전용 응답동기화] ${message}`)
      });

      const kbpiAccountId = String(campaign.loginId || '5911000005645').trim();
      CampaignStore.updateCampaign(campaign.id, { quotaDatabase: quotaDb });
      persistKbpiQuotaDatabase({ quotaDatabase: quotaDb, quotasDir, loginId: kbpiAccountId, tabName: kbpiAccountId });

      const summary = buildKbpiResponseSummary(campaign);
      res.json({
        ...summary,
        syncedResults: syncOut.syncedResults
      });
    } catch (err) {
      logger.error('[K-BPI CAPI 읽기전용 응답 동기화 오류]', err);
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * 제2차 성인디지털문해능력 예비조사 (SNUM=6699) 포털(0201·0501) 실시간 진행상태 동기화
   */
  app.post('/api/campaigns/:id/sync-digital-literacy-6699', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign || campaign.surveyType !== 'digital_literacy_6699') {
        return res.status(404).json({ error: '성인디지털문해능력(SNUM=6699) 캠페인을 찾을 수 없습니다.' });
      }
      const syncCheck = checkCanSyncCampaign(campaign.id);
      if (!syncCheck.allowed) {
        return res.status(409).json({ error: syncCheck.reason || '실행 중에는 동기화할 수 없습니다.' });
      }

      const syncRes = await syncDigitalLiteracy6699Portal(['0201', '0501']);
      const quotaDb = Array.isArray(campaign.quotaDatabase) ? campaign.quotaDatabase : [];
      let updatedCount = 0;
      let completedCount = 0;
      let inProgressCount = 0;

      for (const item of quotaDb) {
        const key = String(item.uid || `${item.hhid}_${item.memberNo}`);
        const live = syncRes.byKey.get(key);
        if (!live) continue;
        item.portalState = live.state;
        if (live.state === 'COMPLETE') {
          completedCount++;
          if (!item.surveyCompleted || item.quotaStatus !== 'completed') {
            item.surveyCompleted = true;
            item.quotaStatus = 'completed';
            item.status = '완료(포털)';
            item.progress = '100%';
            item.completedAt = item.completedAt || new Date().toISOString();
            updatedCount++;
          }
        } else if (live.state === 'IN_PROGRESS') {
          inProgressCount++;
          if (item.quotaStatus !== 'pilot_done' && !item.surveyCompleted) {
            item.status = '진행중(포털)';
            updatedCount++;
          }
        }
      }

      CampaignStore.updateCampaign(campaign.id, {
        quotaDatabase: quotaDb,
        status: completedCount >= quotaDb.length ? 'completed' : 'ready'
      });

      logger.success(`[디지털문해6699 포털 동기화] 완료=${completedCount}명, 진행중=${inProgressCount}명, 갱신=${updatedCount}건`);
      res.json({
        success: true,
        syncedAt: syncRes.syncedAt,
        summaries: syncRes.summaries,
        completedCount,
        inProgressCount,
        updatedCount,
        totalCount: quotaDb.length
      });
    } catch (err) {
      logger.error('[디지털문해6699 포털 동기화 오류]', err);
      res.status(500).json({ error: err.message });
    }
  });

  /**
   * 평화통일 100만 국민인터뷰 (Google Forms) 구글 시트 원문 실시간 동기화
   * - 시트에서 수정된 문항·응답을 반영하되 이미 제출 완료된 행의 완료 상태는 보존합니다.
   */
  app.post('/api/campaigns/:id/sync-nuac-peace', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign || campaign.surveyType !== 'nuac_peace_interview') {
        return res.status(404).json({ error: '평화통일 100만 국민인터뷰 캠페인을 찾을 수 없습니다.' });
      }
      if (!String(campaign.googleSheetUrl || '').trim()) {
        return res.status(400).json({ error: '엑셀 파일(남북설문.xlsx) 기반 캠페인은 구글 시트 동기화 대상이 아닙니다.' });
      }
      const syncCheck = checkCanSyncCampaign(campaign.id);
      if (!syncCheck.allowed) {
        return res.status(409).json({ error: syncCheck.reason || '실행 중에는 동기화할 수 없습니다.' });
      }

      const existingRows = Array.isArray(campaign.quotaDatabase) ? campaign.quotaDatabase : [];
      const synced = await fetchNuacPeaceSheetRows({ existingRows });
      const doneCnt = synced.items.filter(x => x.surveyCompleted).length;
      const mergedPol = {
        ...DEFAULT_NUAC_PEACE_POLICY,
        ...(campaign.nuacPeacePolicy || campaign.surveyBlueprintPolicy || {}),
        advisorRegion: synced.advisorMeta.region,
        advisorCouncil: synced.advisorMeta.council,
        advisorName: synced.advisorMeta.name
      };

      CampaignStore.updateCampaign(campaign.id, {
        quotaDatabase: synced.items,
        nuacPeacePolicy: mergedPol,
        surveyBlueprintPolicy: mergedPol,
        status: doneCnt >= synced.items.length ? 'completed' : 'ready'
      });

      logger.success(`[평화통일 국민인터뷰 시트 동기화] 총 ${synced.items.length}건 동기화 완료 (제출완료 ${doneCnt}건 보존 · 자문위원 ${synced.advisorMeta.region} ${synced.advisorMeta.council} ${synced.advisorMeta.name})`);
      res.json({
        success: true,
        totalCount: synced.items.length,
        completedCount: doneCnt,
        advisorMeta: synced.advisorMeta,
        formUrl: synced.formUrl
      });
    } catch (err) {
      logger.error('[평화통일 국민인터뷰 시트 동기화 오류]', err);
      res.status(500).json({ error: err.message });
    }
  });
}
