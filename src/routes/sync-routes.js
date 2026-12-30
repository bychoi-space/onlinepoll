import fs from 'fs';
import path from 'path';
import * as CampaignStore from '../models/campaign.js';
import { exportBusinessesToExcel } from '../utils/excel.js';
import { scrapeKstatSlots } from '../engine/kstat-slot-scraper.js';
import {
  syncCampaignKstatSlots,
  bulkUpdateKstatAccountProgress
} from '../engine/kstat-sync.js';
import { scrapeKstatAssocSlots } from '../engine/kstat-assoc-slot-scraper.js';
import { scrapeHrcEnergySlots, scrapeHrcEnergyBizSlots } from '../engine/hrc-energy-scraper.js';
import { signAllCompletedHrcEnergySlots } from '../engine/hrc-energy-runner.js';
import { scrapeGlobalriLiteracyQuotas } from '../engine/globalri-literacy-scraper.js';
import {
  buildGlobalriAnswersExcel,
  buildGlobalriSheetsData,
  syncGlobalriQuotaAnswersFromSeolmoon,
  syncGlobalriAnswersToGoogleSheet
} from '../utils/globalri-answer-excel.js';
import {
  SEOUL_PANEL_DEFAULT_GSHEET_URL,
  buildSeoulPanelSheetsData,
  buildSeoulPanelAnswersExcel,
  persistSeoulPanelQuotaDatabase,
  syncSeoulPanelAnswersToGoogleSheet
} from '../utils/seoul-panel-answer-excel.js';
import { syncGallupReturnFarmStatuses } from '../engine/gallup-return-farm-runner.js';
import { syncGallupAgriworkStatuses } from '../engine/gallup-agriwork-runner.js';
import {
  scrapeMetrix622AllAccounts,
  verifyBizStatusViaHometax,
  METRIX_622_GOOGLE_SHEET_URL
} from '../engine/metrix-slot-scraper.js';
import {
  KBPI_DEFAULT_SHEET_ID,
  KBPI_DEFAULT_SHEET_URL,
  KBPI_DEFAULT_TAB_NAME,
  resolveKbpiCampaignSheetId,
  pullKbpiSheetOverrides,
  syncKbpiProgressToGoogleSheet,
  syncKbpiUsageRateTabToGoogleSheet,
  applyKbpiUsageRateSheetAndSync,
  applyKbpiUsageRateSheetAcrossCampaigns
} from '../utils/kmac-kbpi-sheet-sync.js';
import { scrapeKmacKbpiSlots } from '../engine/kmac-kbpi-scraper.js';
import {
  RELIM_FORESTRY_SHEET_URL,
  RELIM_FORESTRY_QUOTA_XLSX,
  persistRelimForestryQuota,
  fetchRelimLiveStatus,
  syncRelimForestryToGoogleSheet
} from '../engine/relim-forestry-scraper.js';
import {
  ENERGY_TRANSPORT_PRIVATE_QUOTA_XLSX,
  persistEnergyTransportPrivateQuota,
  syncEnergyTransportPrivateSlots
} from '../engine/energy-transport-scraper.js';
import {
  bindCommercialCapiUrls,
  persistEnergyTransportCommercialQuota,
  scrapeCommercialCapiUrlsFromGift
} from '../engine/energy-transport-commercial-scraper.js';
import {
  fetchDaanalGyeonggiQuotaStatus
} from '../engine/daanal-unfair-runner.js';
import {
  fetchPublicLangPortalStatus,
  persistPublicLangAccountQuota
} from '../engine/public-lang-scraper.js';
import { logger } from '../utils/logger.js';
import { writeJsonAtomicSync } from '../utils/atomic-file.js';
import {
  syncHrcEnergyCampaignFromGoogleSheet,
  findHrcCrossCampaignDuplicatePhones
} from '../utils/hrc-energy-sheet-sync.js';
import { checkCanSyncCampaign } from '../services/task-manager.js';

export function registerSyncRoutes({
  app,
  quotasDir,
  syncAssocCampaignToQuotaFile
}) {
  // 배치가 가동 중인 캠페인(또는 동일 조사원 계정)에 대해 외부 포털 스크래핑/동기화가 세션을 튕기지 않도록 보호
  app.use('/api/campaigns/:id', (req, res, next) => {
    if (req.method !== 'POST') return next();
    const subPath = String(req.path || '');
    const isExternalSyncOrBind = /^\/(sync-|bind-)/.test(subPath);
    if (!isExternalSyncOrBind) return next();
    const camp = CampaignStore.getCampaignById(req.params.id);
    if (!camp) return next();
    const check = checkCanSyncCampaign(camp);
    if (!check.ok) {
      logger.warn(`[동기화 충돌 차단] ${check.error}`);
      return res.status(409).json({ error: check.error });
    }
    return next();
  });

  // 케이스탯 슬롯 파싱 및 쿼터 바인딩 API
  app.post('/api/kstat/fetch-slots', async (req, res) => {
    const { listUrl, marketName = '', maxPages = 15, loginId, loginPw } = req.body;
    if (!listUrl) {
      return res.status(400).json({ error: '케이스탯 list.php URL이 필요합니다.' });
    }

    try {
      const result = await scrapeKstatSlots(listUrl, {
        marketName,
        maxPages,
        loginId: loginId ? String(loginId).trim() : (process.env.KSTAT_LOGIN_ID || '가온김영옥'),
        loginPw: loginPw ? String(loginPw).trim() : (process.env.KSTAT_LOGIN_PW || '1234')
      });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/campaigns/:id/bind-kstat-slots', async (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    const { listUrl, marketName = '', slots: inputSlots, loginId, loginPw, maxPages = 15 } = req.body;
    let slots = inputSlots;

    const effectiveLoginId = (loginId || campaign.kstatLoginId || process.env.KSTAT_LOGIN_ID || '가온김영옥').trim();
    const effectiveLoginPw = (loginPw || campaign.kstatLoginPw || process.env.KSTAT_LOGIN_PW || '1234').trim();

    if (!slots && listUrl) {
      const scrapeResult = await scrapeKstatSlots(listUrl, {
        marketName,
        maxPages,
        loginId: effectiveLoginId,
        loginPw: effectiveLoginPw
      });
      if (!scrapeResult.success) {
        return res.status(500).json({ error: '슬롯 파싱 실패: ' + scrapeResult.error });
      }
      slots = scrapeResult.slots;
    }

    if (!slots || slots.length === 0) {
      return res.status(400).json({ error: '바인딩할 슬롯 데이터가 없습니다.' });
    }

    const quotaDb = campaign.quotaDatabase || [];
    if (quotaDb.length === 0) {
      return res.status(400).json({ error: '캠페인에 등록된 조사 쿼터가 없습니다. 먼저 쿼터를 로드해 주세요.' });
    }

    // 0단계: 기존 잔류 슬롯 필드 완전 초기화 (재바인딩 시 완료 슬롯 잔류 데이터로 인한 중복·오매핑 방지)
    quotaDb.forEach((q) => {
      delete q.slotIndex;
      delete q.slotExtra;
      delete q.ranId;
      delete q.slotUrl;
      delete q.surveyUrl;
      delete q.evalUrl;
      delete q.surveyCompleted;
      delete q.evalCompleted;
      delete q.idSel;
      delete q.kid;
      delete q.gid;
      delete q.kstatIdSel;
      delete q.kstatKid;
      delete q.kstatGid;
      delete q.kstatMeta;
    });

    const assignSlotFields = (q, s) => {
      q.slotIndex = s.slotIndex;
      q.slotExtra = s.extraLabel;
      q.ranId = s.ran_id;
      q.slotUrl = s.surveyUrl;
      q.surveyUrl = s.surveyUrl;
      q.evalUrl = s.evalUrl;
      q.surveyCompleted = Boolean(s.surveyCompleted);
      q.evalCompleted = Boolean(s.evalCompleted);
      q.idSel = s.idSel;
      q.kid = s.kid;
      q.gid = s.gid || '0';
      q.kstatIdSel = s.idSel;
      q.kstatKid = s.kid;
      q.kstatGid = s.gid || '0';
      q.kstatMeta = { idSel: s.idSel, kid: s.kid, gid: s.gid || '0', mkCode: s.mkCode, regNum: s.regNum };
    };

    let boundCount = 0;
    const usedSlots = new Set();

    // 1차 패스: 상호명(점포명) 기준 매칭 (Kstat 슬롯에 동일 점포명이 이미 입력된 경우에만 매칭)
    quotaDb.forEach((q) => {
      const qName = String(q.companyName || '').replace(/[\s\(\)·]/g, '').toLowerCase();
      const matchedSlot = slots.find(s => {
        if (usedSlots.has(s.ran_id)) return false;
        const sName = String(s.storeName || '').replace(/[\s\(\)·]/g, '').toLowerCase();
        return qName.length > 1 && sName.length > 1 && (qName === sName || qName.includes(sName) || sName.includes(qName));
      });

      if (matchedSlot) {
        usedSlots.add(matchedSlot.ran_id);
        assignSlotFields(q, matchedSlot);
        boundCount++;
      }
    });

    // 2차 패스: 미할당 쿼터는 반드시 '빈 슬롯(미완료 & 점포명 공란)'에만 (N)추가 번호 순으로 1:1 할당 (기존 완료 슬롯 보호)
    const parseExtraOrder = (label = '') => {
      const m = String(label).match(/\((\d+)\)/);
      return m ? parseInt(m[1], 10) : Number.MAX_SAFE_INTEGER;
    };
    const isSlotOccupiedOrDone = (s) =>
      Boolean(s.surveyCompleted || s.evalCompleted || String(s.storeName || '').trim().length > 0);

    const skippedOccupiedCount = slots.filter(s => !usedSlots.has(s.ran_id) && isSlotOccupiedOrDone(s)).length;
    const emptyRemainingSlots = slots
      .filter(s => !usedSlots.has(s.ran_id) && !isSlotOccupiedOrDone(s))
      .sort((a, b) => parseExtraOrder(a.extraLabel) - parseExtraOrder(b.extraLabel));

    let remIdx = 0;
    quotaDb.forEach((q) => {
      if (!q.ranId && remIdx < emptyRemainingSlots.length) {
        const s = emptyRemainingSlots[remIdx++];
        usedSlots.add(s.ran_id);
        assignSlotFields(q, s);
        boundCount++;
      }
    });

    // 3차 패스: 슬롯 고유성(Uniqueness) 철저 검증 - 중복 슬롯 발생 시 즉시 방어
    const seenRanIds = new Set();
    for (const q of quotaDb) {
      if (q.ranId) {
        if (seenRanIds.has(q.ranId)) {
          logger.error(`[슬롯 바인딩 오류] 중복 슬롯 ID 감지: [${q.companyName}] 점포에 중복된 슬롯(${q.ranId})이 감지되어 바인딩을 차단합니다.`);
          return res.status(409).json({ error: `슬롯 중복 매핑 감지: [${q.companyName}] 점포에 중복된 슬롯 ID(${q.ranId})가 발생했습니다.` });
        }
        seenRanIds.add(q.ranId);
      }
    }

    const firstSlotUrl = quotaDb.find(q => q.slotUrl)?.slotUrl;
    CampaignStore.updateCampaign(campaign.id, {
      quotaDatabase: quotaDb,
      kstatListUrl: listUrl || campaign.kstatListUrl,
      kstatLoginId: effectiveLoginId,
      kstatLoginPw: effectiveLoginPw,
      ...(firstSlotUrl ? { guidelineConfig: { ...(campaign.guidelineConfig || {}), surveyUrl: firstSlotUrl } } : {})
    });

    const skippedNotice = skippedOccupiedCount > 0
      ? ` (기존 완료/기입력 슬롯 ${skippedOccupiedCount}개 제외, 빈 슬롯 우선 매칭)`
      : '';
    logger.success(`[Kstat 슬롯 바인딩 완료] 캠페인 "${campaign.title}" (조사원: ${effectiveLoginId}) ➔ 총 ${boundCount}/${quotaDb.length}개 쿼터에 슬롯 바인딩 완료!${skippedNotice}`);
    logger.broadcast({
      type: 'QUOTA_UPDATED',
      campaignId: campaign.id,
      quotaDatabase: quotaDb
    });

    res.json({
      success: true,
      message: `총 ${boundCount}/${quotaDb.length}개 쿼터에 케이스탯 빈 슬롯 (조사원: ${effectiveLoginId})이 바인딩되었습니다.${skippedNotice}`,
      boundCount,
      skippedOccupiedCount,
      emptySlotCount: emptyRemainingSlots.length,
      loginId: effectiveLoginId,
      totalQuotas: quotaDb.length,
      quotaDatabase: quotaDb
    });
  });

  // 상인회 슬롯 목록 스크랩 API (완전 격리)
  app.post('/api/kstat/fetch-assoc-slots', async (req, res) => {
    try {
      const { listUrl, loginId, loginPw } = req.body;
      logger.info(`[상인회 슬롯 API] 스크랩 요청 수신 (조사원: ${loginId || '가온박정순'})`);
      const result = await scrapeKstatAssocSlots(listUrl, {
        loginId: loginId || '가온박정순',
        loginPw: loginPw || '1234'
      });
      res.json(result);
    } catch (err) {
      logger.error('[상인회 슬롯 API] 오류 발생:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // 상인회 슬롯 1:1 자동 바인딩 API (완전 격리)
  app.post('/api/campaigns/:id/bind-assoc-slots', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }

      const { slots, loginId, loginPw, listUrl } = req.body;
      let targetSlots = slots;

      if (!Array.isArray(targetSlots) || targetSlots.length === 0) {
        logger.info(`[상인회 슬롯 바인딩] 슬롯 즉시 자동 스크랩 가동...`);
        const scrapResult = await scrapeKstatAssocSlots(listUrl, {
          loginId: loginId || campaign.kstatLoginId || '가온박정순',
          loginPw: loginPw || campaign.kstatLoginPw || '1234'
        });
        targetSlots = scrapResult.slots;
      }

      if (!targetSlots || targetSlots.length === 0) {
        return res.status(400).json({ error: '추출된 상인회 슬롯이 없습니다.' });
      }

      const targetSurveyor = (loginId || campaign.kstatLoginId || '가온이강윤').trim();

      const quotaDb = targetSlots.map((s, idx) => ({
        seq: idx + 1,
        index: idx + 1,
        slotIndex: idx + 1,
        surveyorAccount: targetSurveyor,
        marketCode: s.marketCode,
        regNumber: s.regNumber,
        marketName: s.marketName,
        companyName: s.marketName,
        marketType: s.marketType,
        industry: s.marketType || '상인회',
        sido: s.sido,
        sigungu: s.sigungu,
        assocPhone: s.assocPhone,
        leaderName: s.leaderName,
        ceoName: s.leaderName,
        phone: s.leaderPhone || s.assocPhone,
        leaderPhone: s.leaderPhone,
        address: s.address,
        office: s.office,
        zone: s.zone,
        ranId: s.ranId,
        idSel: s.idSel || (s.kid ? String(Number(s.kid) + 1) : null),
        kid: s.kid,
        gid: s.gid || '0',
        slotUrl: s.slotUrl,
        evalUrl: s.evalUrl,
        quotaStatus: 'ready'
      }));

      const updatePayload = {
        surveyType: 'kstat_assoc',
        quotaDatabase: quotaDb,
        kstatLoginId: targetSurveyor,
        kstatLoginPw: loginPw || campaign.kstatLoginPw || '1234',
        kstatListUrl: listUrl || 'https://survey.kstat.co.kr/kstat_survey/survey/2026070801/list.php?pridSel=2026070801&josa=tapi'
      };

      const updated = CampaignStore.updateCampaign(campaign.id, updatePayload);
      syncAssocCampaignToQuotaFile(updated, true);
      logger.success(`[상인회 슬롯 바인딩 완료] 캠페인 "${campaign.title}" ➔ 총 ${quotaDb.length}개 상인회 바인딩 및 쿼터 보관함 동기화 성공`);
      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: quotaDb
      });

      res.json({
        success: true,
        message: `총 ${quotaDb.length}개 상인회 슬롯이 캠페인에 성공적으로 바인딩되었습니다.`,
        boundCount: quotaDb.length,
        quotaDatabase: quotaDb,
        campaign: updated
      });
    } catch (err) {
      logger.error('[상인회 슬롯 바인딩 실패]:', err);
      res.status(500).json({ error: err.message });
    }
  });

  // Kstat TAPI list.php 실시간 상태 동기화 및 [조사 진행상태] '조사완료' 자동 저장 API
  app.post('/api/campaigns/:id/sync-kstat-status', async (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    try {
      logger.info(`[Kstat 상태 일괄 동기화 시작] 캠페인 "${campaign.title}" (${campaign.id})`);
      const syncRes = await syncCampaignKstatSlots(campaign);
      const progCount = syncRes.progressUpdateSummary?.updatedCount || 0;
      const bothCount = syncRes.progressUpdateSummary?.bothCompletedCount || 0;
      logger.success(`[Kstat 상태 일괄 동기화 완료] 총 ${syncRes.syncedCount}개 슬롯 동기화 및 ${progCount}건 [조사 진행상태: 조사완료] 신규 저장 성공 (둘다완료 총 ${bothCount}건)`);
      res.json({
        success: true,
        message: `총 ${syncRes.syncedCount}개 슬롯 상태 동기화 및 [조사표+평가 완료] ${bothCount}건 중 ${progCount}건의 [조사 진행상태]를 '조사완료'로 저장했습니다.`,
        details: syncRes
      });
    } catch (err) {
      logger.error(`[Kstat 상태 동기화 오류] ${err.message}`);
      res.status(500).json({ error: err.message });
    }
  });

  // Kstat 조사원 계정 단위 [조사 진행상태] '조사완료' 일괄 변경 API
  app.post('/api/kstat/bulk-complete-progress', async (req, res) => {
    try {
      const { loginId, loginPw = '1234', pridSel = '2026070802' } = req.body || {};
      if (!loginId) {
        return res.status(400).json({ error: '조사원 로그인 계정(loginId)을 입력해 주세요.' });
      }
      const result = await bulkUpdateKstatAccountProgress({
        loginId: String(loginId).trim(),
        loginPw: String(loginPw || '1234').trim(),
        pridSel: String(pridSel || '2026070802').trim()
      });
      res.json({
        success: true,
        message: `[${loginId}] 조사표+평가 둘다완료 ${result.bothCompletedCount}건 중 ${result.updatedCount}건을 '조사완료'로 신규 저장했습니다. (기존 완료: ${result.alreadyCompletedCount}건)`,
        ...result
      });
    } catch (err) {
      logger.error(`[Kstat 일괄 진행상태 저장 오류] ${err.message}`);
      res.status(500).json({ error: err.message });
    }
  });

  // 한국리서치 TAPI 2025년 기준 에너지총조사 [건물] 실시간 상태 동기화 API
  app.post('/api/campaigns/:id/sync-hrc-energy', async (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    try {
      const loginId = String(req.body?.loginId || campaign.loginId || '700275').trim();
      const loginPw = String(req.body?.loginPw || campaign.loginPw || loginId).trim();
      const isCommercialCamp = (
        campaign.energySector === 'commercial' ||
        String(campaign.id || '').includes('_biz_') ||
        (campaign.quotaDatabase || []).some(q => /^3\d{5}$/.test(String(q?.uid || '')))
      );
      logger.info(`[에너지총조사 상태 동기화 시작] 캠페인 "${campaign.title}" (조사원 ID: ${loginId}, 부문: ${isCommercialCamp ? '사업체' : '건물'})`);

      const syncRes = isCommercialCamp
        ? await scrapeHrcEnergyBizSlots({
            loginId,
            loginPw,
            quotaSourceFile: campaign.quotaSourceFile,
            filePrefix: campaign.quotaFilePrefix
          })
        : await scrapeHrcEnergySlots({
            loginId,
            loginPw,
            quotaSourceFile: campaign.quotaSourceFile,
            filePrefix: campaign.quotaFilePrefix,
            onProgress: (msg) => logger.info(`[HRC TAPI 동기화] ${msg}`)
          });

      const slotHintMap = {};
      (campaign.quotaDatabase || []).forEach(q => {
        if (q.uid) slotHintMap[String(q.uid)] = q;
      });
      const hasScopedHints = Object.keys(slotHintMap).length > 0;
      let giftSignSummary = null;
      if (!isCommercialCamp && req.body?.skipGiftSign !== true) {
        const completedUids = (syncRes.scrapedSlots || [])
          .filter(s => (!hasScopedHints || Object.prototype.hasOwnProperty.call(slotHintMap, String(s.uid)))
            && (s.siteStatus === '완료' || (parseInt(String(s.progress).replace(/[^0-9]/g, ''), 10) || 0) >= 100))
          .map(s => String(s.uid));
        if (completedUids.length > 0) {
          giftSignSummary = await signAllCompletedHrcEnergySlots({
            loginId,
            loginPw,
            targetUids: completedUids,
            slotHintMap,
            onProgress: (p) => logger.info(`[HRC 답례품 자동서명] ${p.message}`)
          }).catch(err => {
            logger.warn(`[HRC 답례품 자동서명 경고] ${err.message}`);
            return null;
          });
        }
      }

      const signedUidMap = new Map(
        (giftSignSummary?.signedItems || []).map(s => [String(s.uid), s])
      );

      const baseData = (Array.isArray(syncRes.mergedData) && syncRes.mergedData.length > 0)
        ? syncRes.mergedData
        : (campaign.quotaDatabase || []);

      if (baseData.length > 0) {
        const liveMap = new Map((syncRes.scrapedSlots || []).map(s => [String(s.uid), s]));
        const updatedQuotaDb = baseData.map((item, idx) => {
          const uidStr = String(item.uid || '').trim();
          const live = liveMap.get(uidStr);
          const signedMeta = signedUidMap.get(uidStr);
          const pctNum = live ? (parseInt(String(live.progress).replace(/[^0-9]/g, ''), 10) || 0) : (parseInt(String(item.progress || '').replace(/[^0-9]/g, ''), 10) || 0);
          const isComp = (live && (live.siteStatus === '완료' || pctNum >= 100)) || item.quotaStatus === 'completed' || item.status === '완료';
          return {
            ...item,
            index: item.index || idx + 1,
            seq: item.seq || idx + 1,
            ...(isCommercialCamp ? { energySector: 'commercial' } : {}),
            siteStatus: live?.siteStatus || item.siteStatus,
            progress: live?.progress || item.progress || (isComp ? '100%' : '0%'),
            status: isComp ? '완료' : (pctNum > 0 ? `진행중(${pctNum}%)` : (item.status || '대기')),
            quotaStatus: isComp ? 'completed' : (item.quotaStatus === 'completed' ? 'completed' : 'ready'),
            surveyCompleted: isComp ? '완료' : (item.surveyCompleted || '대기'),
            giftSigned: signedMeta ? true : Boolean(item.giftSigned || isComp),
            giftBrand: '신세계',
            giftValue: '5000',
            giftSignerName: signedMeta?.signerName || item.giftSignerName || item.contactName || '',
            giftSignerPhone: signedMeta?.signerPhone || item.giftSignerPhone || item.phone || '',
            giftStyleLabel: signedMeta?.styleLabel || item.giftStyleLabel || '',
            companyName: item.companyName || item.buildingName || `${isCommercialCamp ? '사업체' : '건물'}_${uidStr}`,
            ceoName: signedMeta?.signerName || item.contactName || item.ceoName || '담당자',
            slotUrl: `https://tapi.hrcglobal.com/q260342/${isCommercialCamp ? 'AnswerInfo2' : 'AnswerInfo4'}?pid=${uidStr}&page=1`,
            surveyUrl: `https://tapi.hrcglobal.com/q260342/${isCommercialCamp ? 'Survey2' : 'Survey4'}?pid=${uidStr}&page=1`
          };
        });

        CampaignStore.updateCampaign(campaign.id, {
          quotaDatabase: updatedQuotaDb,
          loginId,
          loginPw
        });

        logger.broadcast({
          type: 'QUOTA_UPDATED',
          campaignId: campaign.id,
          quotaDatabase: updatedQuotaDb
        });
      }

      const doneCount = (CampaignStore.getCampaignById(campaign.id)?.quotaDatabase || []).filter(d => d.quotaStatus === 'completed' || d.status === '완료').length;
      const newlySigned = giftSignSummary?.newlySignedCount || 0;
      const totalSigned = (giftSignSummary?.alreadySignedCount || 0) + newlySigned;
      logger.success(`[에너지총조사 상태 동기화 완료] 조사원 ${loginId}: 총 ${syncRes.totalScraped}건 스크랩, 완료 ${doneCount}건 (답례품 서명완료: ${totalSigned}건, 신규서명: ${newlySigned}건)`);

      res.json({
        success: true,
        message: `한국리서치 TAPI(${loginId}) 실시간 동기화 완료! (총 ${syncRes.totalScraped}건 확인 / 완료 ${doneCount}건 / 신세계 5,000원 답례품 서명완료 ${totalSigned}건)`,
        totalScraped: syncRes.totalScraped,
        completedCount: doneCount,
        giftSignSummary,
        quotaDatabase: CampaignStore.getCampaignById(campaign.id)?.quotaDatabase || []
      });
    } catch (err) {
      logger.error(`[에너지총조사 동기화 오류] ${err.message}`);
      res.status(500).json({ error: err.message });
    }
  });

  // [한국리서치 에너지총조사] 마스터 구글 스프레드시트 수정분(이름·전화번호·건물명) ➔ DB + 쿼터파일 + TAPI 원클릭 반영 API
  app.post('/api/campaigns/:id/sync-hrc-sheet', async (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    try {
      const pushToTapi = req.body?.pushToTapi !== false;
      logger.info(`[에너지총조사 구글시트➔DB 동기화] 캠페인 "${campaign.title}" (TAPI 동시 반영: ${pushToTapi ? 'ON' : 'OFF'}) 시작...`);

      const sheetSyncRes = await syncHrcEnergyCampaignFromGoogleSheet({
        campaign,
        allCampaigns: CampaignStore.getAllCampaigns(),
        quotasDir,
        pushToTapi,
        onProgress: (msg) => logger.info(msg)
      });

      const hasNewReadySelected = sheetSyncRes.quotaDatabase.some(
        q => q.selectionType === '선정' && (!q.quotaStatus || q.quotaStatus === 'ready')
      );
      const nextStatus = (!campaign.manualCompleted && campaign.status === 'completed' && hasNewReadySelected)
        ? 'ready'
        : campaign.status;

      const selectedCnt = sheetSyncRes.quotaDatabase.filter(q => q.selectionType === '선정').length;
      const nextTitle = String(campaign.title || '').replace(/전화번호 확보 선정\s*\d+건/, `전화번호 확보 선정 ${selectedCnt}건`);
      const nextDesc = String(campaign.description || '').replace(/전화번호 확보 선정\s*\d+건/, `전화번호 확보 선정 ${selectedCnt}건`);

      CampaignStore.updateCampaign(campaign.id, {
        title: nextTitle || campaign.title,
        description: nextDesc || campaign.description,
        status: nextStatus,
        quotaDatabase: sheetSyncRes.quotaDatabase,
        quotaSourceFile: sheetSyncRes.quotaSourceFile || campaign.quotaSourceFile
      });

      const duplicateWarnings = findHrcCrossCampaignDuplicatePhones({
        targetCampaignId: campaign.id,
        allCampaigns: CampaignStore.getAllCampaigns()
      });

      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: sheetSyncRes.quotaDatabase
      });

      const summaryParts = [
        `총 ${sheetSyncRes.totalCount}건 확인`,
        `이름·연락처 변경 ${sheetSyncRes.updatedContactCount}건`,
        ...(sheetSyncRes.addedCount > 0 ? [`신규 번호확보 추가 ${sheetSyncRes.addedCount}건`] : []),
        ...(sheetSyncRes.buildingRenamedCount > 0 ? [`건물명 갱신 ${sheetSyncRes.buildingRenamedCount}건`] : []),
        ...(pushToTapi && sheetSyncRes.tapiSyncedCount > 0 ? [`TAPI 서버 반영 ${sheetSyncRes.tapiSyncedCount}건`] : [])
      ];
      const dupSuffix = duplicateWarnings.length > 0
        ? ` | ⚠️ 남은 중복 연락처 ${duplicateWarnings.length}건 (${duplicateWarnings.map(d => `${d.phone}: ${d.items.map(i => `[${i.uid}]${i.name}`).join('↔')}`).join(', ')})`
        : ' | ✅ 타 계정 포함 중복 연락처 0건';
      const msg = `구글 시트 ➔ DB 동기화 완료! (${summaryParts.join(' · ')})${dupSuffix}`;

      if (sheetSyncRes.changeDetails.length > 0) {
        logger.success(`[구글시트 변경 상세] ${sheetSyncRes.changeDetails.join(' / ')}`);
      }
      logger.success(`[에너지총조사 구글시트➔DB 동기화 완료] ${msg}`);

      return res.json({
        success: true,
        message: msg,
        ...sheetSyncRes,
        duplicateWarnings
      });
    } catch (err) {
      logger.error(`[에너지총조사 구글시트➔DB 동기화 오류] ${err.message}`);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  app.post('/api/quota/sync-hrc-energy', async (req, res) => {
    try {
      const loginId = String(req.body?.loginId || '700275').trim();
      const loginPw = String(req.body?.loginPw || loginId).trim();
      const syncRes = await scrapeHrcEnergySlots({
        loginId,
        loginPw,
        onProgress: (msg) => logger.info(`[HRC 쿼터 동기화] ${msg}`)
      });
      res.json({
        success: true,
        message: `조사원 ${loginId} 쿼터 동기화 완료 (${syncRes.totalScraped}건)`,
        ...syncRes
      });
    } catch (err) {
      logger.error(`[HRC 쿼터 동기화 오류] ${err.message}`);
      res.status(500).json({ error: err.message });
    }
  });

  // [에너지총조사.com] 참여번호(HXX-8XX-XXX / GXX-3XX-XXX) 읽기 전용 미입력·대상정보 실시간 검증 API
  app.post('/api/hrc-energy/verify-codes', async (req, res) => {
    const rawItems = Array.isArray(req.body?.items) ? req.body.items.slice(0, 30) : [];
    if (rawItems.length === 0) {
      return res.status(400).json({ error: '검증할 참여번호 목록(items)을 전달해 주세요.' });
    }
    const { launchChromium } = await import('../utils/chromium-launcher.js');
    let browser = null;
    try {
      browser = await launchChromium({ headless: true, trackInTaskManager: false });
      const results = [];
      for (const item of rawItems) {
        const uid = String(item?.uid || '').trim();
        const rawCode = String(item?.code || item?.participationCode || '').trim().toUpperCase();
        const match = rawCode.match(/^([A-Z]{3})[-\s]?(\d{3})[-\s]?(\d{3})$/);
        if (!match) {
          results.push({ uid, code: rawCode, valid: false, error: '참여번호 형식 오류' });
          continue;
        }
        const formattedCode = `${match[1]}-${match[2]}-${match[3]}`;
        const ctx = await browser.newContext();
        const page = await ctx.newPage();
        try {
          await page.goto('https://rpssurvey.hrcglobal.com/?qn=q260344L', { waitUntil: 'networkidle', timeout: 35000 });
          await page.waitForSelector('#q10_op1', { timeout: 20000 });
          await page.fill('#q10_op1', match[1]);
          await page.fill('#q10_op2', match[2]);
          await page.fill('#q10_op3', match[3]);
          await page.click('#fakeNext');
          await page.waitForFunction(() => {
            const cv = document.querySelector('#CurrentVariable')?.value || '';
            const err = document.querySelector('#ErrorMessage')?.value || '';
            return cv === 'q20' || Boolean(err);
          }, { timeout: 20000 });
          const q20Meta = await page.evaluate(() => {
            const cv = document.querySelector('#CurrentVariable')?.value || '';
            const err = document.querySelector('#ErrorMessage')?.value || '';
            const rows = Array.from(document.querySelectorAll('.modern-info-table tr, table tr')).map(tr =>
              Array.from(tr.querySelectorAll('th, td')).map(c => c.innerText.trim())
            );
            let sector = '';
            let buildingName = '';
            let roadAddress = '';
            let jibunAddress = '';
            const cleanDash = (v) => (/^[-─—없음]+$/.test(String(v || '').trim()) ? '' : String(v || '').trim());
            for (const r of rows) {
              if (r[0] === '조사 대상 부문') sector = cleanDash(r[1]);
              if (r[0] === '건물명' || r[0] === '사업체명') buildingName = cleanDash(r[1]);
              if (r[0] === '주소' && r[1] === '도로명') roadAddress = cleanDash(r[2]);
              if (r[0] === '도로명') roadAddress = cleanDash(r[1]);
              if (r[0] === '지번') jibunAddress = cleanDash(r[1]);
            }
            return { cv, err, sector, buildingName, roadAddress, jibunAddress, rows };
          });
          if (q20Meta.err || q20Meta.cv !== 'q20') {
            results.push({
              uid,
              code: formattedCode,
              valid: false,
              error: q20Meta.err || `예상치 못한 화면(${q20Meta.cv})`
            });
            continue;
          }
          await page.locator('button', { hasText: '다음' }).first().click({ timeout: 15000 });
          await page.waitForTimeout(2400);
          await page.waitForLoadState('networkidle').catch(err => {
            logger.warn(`[HRC 참여번호 검증 networkidle 대기 경고] ${formattedCode}: ${err.message}`);
          });
          const status = await page.evaluate(() => {
            const cv = document.querySelector('#CurrentVariable')?.value || '';
            const txt = (document.querySelector('#QuestionView')?.innerText || document.body?.innerText || '').trim();
            const pctMatch = (document.body?.innerText || '').match(/(\d{1,3})\s*%/);
            const done = txt.includes('조사완료') && txt.includes('정상적으로 완료');
            return {
              cv,
              pct: done ? '100%' : (pctMatch ? `${pctMatch[1]}%` : ''),
              done,
              snippet: txt.replace(/\s+/g, ' ').slice(0, 180)
            };
          });
          results.push({
            uid,
            code: formattedCode,
            valid: true,
            q20: {
              sector: q20Meta.sector,
              buildingName: q20Meta.buildingName,
              roadAddress: q20Meta.roadAddress,
              jibunAddress: q20Meta.jibunAddress,
              rows: q20Meta.rows
            },
            ...status
          });
        } catch (itemErr) {
          results.push({ uid, code: formattedCode, valid: false, error: itemErr.message });
        } finally {
          await ctx.close();
        }
      }
      return res.json({ success: true, count: results.length, results });
    } catch (err) {
      logger.error(`[HRC 참여번호 검증 오류] ${err.message}`);
      return res.status(500).json({ success: false, error: err.message });
    } finally {
      if (browser) {
        await browser.close().catch(err => logger.warn(`[HRC 참여번호 검증 브라우저 종료 경고] ${err.message}`));
      }
    }
  });

  // 글로벌리서치 제5차 성인문해능력조사 (GR20260618-1-001-02) 실시간 쿼터 동기화 및 LID 필터링 API
  app.post('/api/campaigns/:id/sync-globalri-literacy', async (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    try {
      const loginId = String(req.body?.loginId || campaign.loginId || '01071447791').trim();
      const loginPw = String(req.body?.loginPw || campaign.loginPw || '2038020').trim();
      const lidFilter = String(req.body?.lidFilter || '').trim();
      const onlyInProgress = (req.body?.onlyInProgress !== false);

      logger.info(`[성인문해능력조사 쿼터 동기화] 캠페인 "${campaign.title}" (면접원 ID: ${loginId}, LID 필터: ${lidFilter || '결과값1=완료 & 결과값2=완료 전체'})`);

      const syncRes = await scrapeGlobalriLiteracyQuotas({
        loginId,
        loginPw,
        lidFilter,
        onlyInProgress
      });

      const updatedQuotaDb = (syncRes.quotaMembers || []).map((item, idx) => ({
        ...item,
        index: idx + 1,
        seq: idx + 1
      }));

      try {
        await syncGlobalriQuotaAnswersFromSeolmoon({ quotaDatabase: updatedQuotaDb });
        const ansXlsxPath = path.join(quotasDir, `globalri_literacy_answers_${loginId.slice(-4) || '7791'}.xlsx`);
        buildGlobalriAnswersExcel({ quotaDatabase: updatedQuotaDb, filePath: ansXlsxPath });
        await syncGlobalriAnswersToGoogleSheet({ quotaDatabase: updatedQuotaDb, pullFromSeolmoon: false });
      } catch (syncAnsErr) {
        logger.warn(`[성인문해능력조사 문항답변/구글시트 동기화 경고] ${syncAnsErr.message}`);
      }

      CampaignStore.updateCampaign(campaign.id, {
        quotaDatabase: updatedQuotaDb,
        loginId,
        loginPw,
        quotaSourceFile: syncRes.jsonFileName
      });

      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: updatedQuotaDb
      });

      res.json({
        success: true,
        message: `글로벌리서치(GIFT) 실시간 동기화 및 구글 시트 업데이트 완료! (${syncRes.totalHouseholdsChecked}가구 확인 ➔ 설문 대상 가구원 ${updatedQuotaDb.length}명)`,
        totalHouseholdsChecked: syncRes.totalHouseholdsChecked,
        totalMembers: updatedQuotaDb.length,
        ageGroupBreakdown: syncRes.ageGroupBreakdown,
        quotaDatabase: updatedQuotaDb
      });
    } catch (err) {
      logger.error(`[성인문해능력조사 동기화 오류] ${err.message}`);
      res.status(500).json({ error: err.message });
    }
  });

  app.post('/api/quota/sync-globalri-literacy', async (req, res) => {
    try {
      const loginId = String(req.body?.loginId || '01071447791').trim();
      const loginPw = String(req.body?.loginPw || '2038020').trim();
      const lidFilter = String(req.body?.lidFilter || '').trim();
      const syncRes = await scrapeGlobalriLiteracyQuotas({
        loginId,
        loginPw,
        lidFilter
      });
      res.json({
        success: true,
        message: `제5차 성인문해능력조사 쿼터 동기화 완료 ('진행 중' 대상자 ${syncRes.totalMembers}명)`,
        ...syncRes
      });
    } catch (err) {
      logger.error(`[성인문해능력조사 쿼터 동기화 오류] ${err.message}`);
      res.status(500).json({ error: err.message });
    }
  });

  // 한국갤럽 2026년 귀농귀촌 실태조사(귀농) (20263603) 실시간 서버 상태 동기화 API
  app.post('/api/campaigns/:id/sync-gallup-status', async (req, res) => {
    const campaign = CampaignStore.getCampaignById(req.params.id);
    if (!campaign) {
      return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
    }

    try {
      const quotaDb = campaign.quotaDatabase || [];
      logger.info(`[귀농귀촌 실태조사 상태 동기화] 캠페인 "${campaign.title}" (${quotaDb.length}명) 한국갤럽 G-CAII 서버 실시간 조회 시작...`);

      const syncRes = await syncGallupReturnFarmStatuses({
        quotaDatabase: quotaDb,
        onProgress: (msg) => logger.info(msg)
      });

      CampaignStore.updateCampaign(campaign.id, {
        quotaDatabase: syncRes.updatedList
      });

      const gallupJsonPath = path.join(quotasDir, 'quota_gallup_20263603_hongcheon.json');
      if (fs.existsSync(gallupJsonPath)) {
        try {
          const qJson = JSON.parse(fs.readFileSync(gallupJsonPath, 'utf-8'));
          qJson.data = syncRes.updatedList;
          qJson.updatedAt = new Date().toISOString();
          writeJsonAtomicSync(gallupJsonPath, qJson);
          exportBusinessesToExcel({
            data: syncRes.updatedList,
            columns: qJson.columns,
            filePath: gallupJsonPath.replace(/\.json$/, '.xlsx')
          });
        } catch (err) {
          logger.warn(`[귀농귀촌 쿼터 JSON/Excel 저장 경고] ${err.message}`);
        }
      }

      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: syncRes.updatedList
      });

      logger.success(`[귀농귀촌 실태조사 동기화 완료] 총 ${syncRes.updatedList.length}명 확인 (완료(99): ${syncRes.completedCount}명 / 진행·완료직전(01): ${syncRes.inProgressCount}명 / 대기: ${syncRes.readyCount}명)`);

      res.json({
        success: true,
        message: `한국갤럽(20263603) 실시간 동기화 완료! (조사완료 ${syncRes.completedCount}명 · 진행중/완료직전 ${syncRes.inProgressCount}명 · 미진행 ${syncRes.readyCount}명)`,
        completedCount: syncRes.completedCount,
        inProgressCount: syncRes.inProgressCount,
        readyCount: syncRes.readyCount,
        quotaDatabase: syncRes.updatedList
      });
    } catch (err) {
      logger.error(`[귀농귀촌 실태조사 동기화 오류] ${err.message}`);
      res.status(500).json({ error: err.message });
    }
  });

  // 성인문해능력조사 / 서울시 소상공인 패널조사 응답자별 제출 문항·답변 내역 Excel(.xlsx) 다운로드 및 시트 동기화 API
  app.get('/api/campaigns/:id/export-answers-xlsx', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }
      const quotaDb = campaign.quotaDatabase || [];
      if (campaign.surveyType === 'daanal_unfair_trade') {
        const xlsxPath = path.join(quotasDir, 'quota_daanal_unfair_trade_2026_gyeonggi_173.xlsx');
        if (fs.existsSync(xlsxPath)) {
          const buffer = fs.readFileSync(xlsxPath);
          const downloadName = encodeURIComponent('2026년_소상공인_불공정거래_실태조사_경기173개_쿼터및응답시트.xlsx');
          res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
          res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${downloadName}`);
          return res.send(buffer);
        }
      }
      if (campaign.surveyType === 'energy_transport_private') {
        const persisted = persistEnergyTransportPrivateQuota({
          quotaDatabase: quotaDb,
          quotasDir,
          surveyorId: campaign.loginId || 'A105',
          surveyorName: campaign.surveyorName || '김정례'
        });
        const xlsxPath = persisted?.xlsxPath || path.join(quotasDir, ENERGY_TRANSPORT_PRIVATE_QUOTA_XLSX);
        const buffer = fs.readFileSync(xlsxPath);
        const downloadName = encodeURIComponent(`2026년_에너지총조사_수송부문_자가용관용차_${quotaDb.length}건_${campaign.loginId || 'A105'}_${campaign.surveyorName || '김정례'}.xlsx`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${downloadName}`);
        return res.send(buffer);
      }
      if (campaign.surveyType === 'energy_transport_commercial') {
        const persisted = persistEnergyTransportCommercialQuota({
          quotaDatabase: quotaDb,
          quotasDir,
          surveyorId: campaign.loginId || 'A105',
          surveyorName: campaign.surveyorName || '김정례'
        });
        const xlsxPath = persisted?.xlsxPath;
        const buffer = fs.readFileSync(xlsxPath);
        const downloadName = encodeURIComponent(`2026년_에너지총조사_수송부문_개인택시개인화물_${quotaDb.length}건_${campaign.loginId || 'A105'}_${campaign.surveyorName || '김정례'}.xlsx`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${downloadName}`);
        return res.send(buffer);
      }
      if (campaign.surveyType === 'relim_forestry') {
        const persisted = persistRelimForestryQuota({
          quotaDatabase: quotaDb,
          quotasDir,
          accountKey: campaign.accountKey || '2009',
          surveyorName: campaign.surveyorName || '지연옥'
        });
        const xlsxPath = persisted?.xlsxPath || path.join(quotasDir, RELIM_FORESTRY_QUOTA_XLSX);
        const buffer = fs.readFileSync(xlsxPath);
        const downloadName = encodeURIComponent(`2025년_기준_산림정원산업조사_선정명단_${campaign.accountKey || '2009'}_${campaign.surveyorName || '지연옥'}.xlsx`);
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${downloadName}`);
        return res.send(buffer);
      }
      if (campaign.surveyType === 'metrix_seoul_panel') {
        const ansXlsxPath = path.join(quotasDir, 'seoul_panel_answers_163.xlsx');
        const buffer = buildSeoulPanelAnswersExcel({ quotaDatabase: quotaDb, filePath: ansXlsxPath });
        const downloadName = encodeURIComponent('2026년_서울시_소상공인_사업체패널조사_5차_응답내역_163건.xlsx');
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${downloadName}`);
        return res.send(buffer);
      }
      if (campaign.surveyType === 'globalri_literacy' || quotaDb.some(b => b.memberUid)) {
        const syncStats = await syncGlobalriQuotaAnswersFromSeolmoon({ quotaDatabase: quotaDb });
        if (syncStats.updatedCount > 0) {
          CampaignStore.updateCampaign(campaign.id, { quotaDatabase: quotaDb });
        }
      }
      const ansXlsxPath = path.join(quotasDir, `globalri_literacy_answers_${campaign.loginId?.slice(-4) || '7791'}.xlsx`);
      const buffer = buildGlobalriAnswersExcel({ quotaDatabase: quotaDb, filePath: ansXlsxPath });
      const downloadName = encodeURIComponent(`제5차_성인문해능력조사_제출문항답변내역_${campaign.surveyorName || '노영미7791'}.xlsx`);
      res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
      res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${downloadName}`);
      res.send(buffer);
    } catch (err) {
      logger.error('[문항답변 엑셀 내보내기 실패]', err);
      res.status(500).json({ error: '문항답변 엑셀 생성 실패: ' + err.message });
    }
  });

  app.get('/api/campaigns/:id/answers-sheet-data', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }
      const quotaDb = campaign.quotaDatabase || [];
      if (campaign.surveyType === 'metrix_seoul_panel') {
        if (req.query.syncSheet === '1') {
          persistSeoulPanelQuotaDatabase({ quotaDatabase: quotaDb });
          const ansXlsxPath = path.join(quotasDir, 'seoul_panel_answers_163.xlsx');
          buildSeoulPanelAnswersExcel({ quotaDatabase: quotaDb, filePath: ansXlsxPath });
          syncSeoulPanelAnswersToGoogleSheet({
            quotaDatabase: quotaDb,
            sheetUrl: campaign.googleSheetUrl || SEOUL_PANEL_DEFAULT_GSHEET_URL
          }).catch(err => {
            logger.warn(`[서울시 패널 구글시트 동기화 경고] ${err.message}`);
          });
        }
        const sheets = buildSeoulPanelSheetsData({ quotaDatabase: quotaDb });
        return res.json({ success: true, sheets, googleSheetUrl: campaign.googleSheetUrl || SEOUL_PANEL_DEFAULT_GSHEET_URL });
      }
      if (campaign.surveyType === 'globalri_literacy' || quotaDb.some(b => b.memberUid)) {
        const syncStats = await syncGlobalriQuotaAnswersFromSeolmoon({ quotaDatabase: quotaDb });
        if (syncStats.updatedCount > 0 || req.query.syncSheet === '1') {
          CampaignStore.updateCampaign(campaign.id, { quotaDatabase: quotaDb });
          const ansXlsxPath = path.join(quotasDir, `globalri_literacy_answers_${campaign.loginId?.slice(-4) || '7791'}.xlsx`);
          buildGlobalriAnswersExcel({ quotaDatabase: quotaDb, filePath: ansXlsxPath });
          syncGlobalriAnswersToGoogleSheet({ quotaDatabase: quotaDb, pullFromSeolmoon: false }).catch(err => {
            logger.warn(`[문항답변 구글시트 동기화 경고] ${err.message}`);
          });
        }
      }
      const sheets = buildGlobalriSheetsData({ quotaDatabase: quotaDb });
      res.json({ success: true, sheets });
    } catch (err) {
      logger.error('[문항답변 시트 데이터 조회 실패]', err);
      res.status(500).json({ error: '문항답변 시트 조회 실패: ' + err.message });
    }
  });

  app.post('/api/campaigns/:id/sync-seoul-panel-sheet', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }
      const quotaDb = campaign.quotaDatabase || [];
      persistSeoulPanelQuotaDatabase({ quotaDatabase: quotaDb });
      const ansXlsxPath = path.join(quotasDir, 'seoul_panel_answers_163.xlsx');
      buildSeoulPanelAnswersExcel({ quotaDatabase: quotaDb, filePath: ansXlsxPath });
      const syncRes = await syncSeoulPanelAnswersToGoogleSheet({
        quotaDatabase: quotaDb,
        sheetUrl: campaign.googleSheetUrl || SEOUL_PANEL_DEFAULT_GSHEET_URL
      });
      if (!syncRes.success) {
        return res.status(500).json({ success: false, error: syncRes.error || '구글 스프레드시트 동기화 실패' });
      }
      const answeredCount = quotaDb.filter(q => q.submittedAnswers && Object.keys(q.submittedAnswers).length > 0).length;
      const wait99Count = quotaDb.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
      const completedCount = quotaDb.filter(q => q.quotaStatus === 'completed' || String(q.status || '').includes('완료')).length;
      res.json({
        success: true,
        message: `서울시 소상공인 사업체 패널조사(5차) 통합 ${quotaDb.length}건(2010 송준희 74건 · 2016 정소영 89건 / 99% 대기 ${wait99Count}건 · 완료 ${completedCount}건 · 응답기록 ${answeredCount}건) 구글 스프레드시트(시트2) 및 엑셀 동기화가 완료되었습니다!`,
        googleSheetUrl: campaign.googleSheetUrl || SEOUL_PANEL_DEFAULT_GSHEET_URL,
        ...syncRes
      });
    } catch (err) {
      logger.error('[서울시 소상공인 패널 구글시트 동기화 실패]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // [경기도 소상공인 사업체패널 3차조사 SNUM=622] 다중 조사원 계정(강영미/김정례/노영미/송춘희/지연옥) + 구글시트 휴대폰 + 홈택스 폐업조회 통합 동기화 API
  app.post('/api/campaigns/:id/sync-metrix-622', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }

      logger.info(`[경기도 소상공인 SNUM=622 통합 동기화] 캠페인 "${campaign.title}" 전체 조사원 계정 + 구글시트 휴대폰 + 사업자번호 폐업조회 시작...`);

      const syncRes = await scrapeMetrix622AllAccounts({
        snum: campaign.snum || '622',
        verifyBizStatus: req.body?.verifyBizStatus !== false,
        existingQuotaList: campaign.quotaDatabase || []
      });

      const slots = syncRes.slots || [];
      const closedCount = slots.filter(s => s.isClosedBiz).length;
      const phoneChangedCount = slots.filter(s => s.phoneNeedsSync).length;
      const wait98Count = slots.filter(s => String(s.status || '').includes('98%') || s.quotaStatus === '진행중(98%)').length;
      const accBreakdownMap = new Map();
      slots.forEach(s => {
        const k = s.surveyorId || '기타';
        accBreakdownMap.set(k, (accBreakdownMap.get(k) || 0) + 1);
      });
      const accSummaryStr = Array.from(accBreakdownMap.entries()).map(([k, v]) => `${k} ${v}건`).join('·');
      const accCount = accBreakdownMap.size || 5;

      CampaignStore.updateCampaign(campaign.id, {
        accounts: syncRes.quotaDbData?.accounts || campaign.accounts,
        quotaDatabase: slots,
        sparePhones: syncRes.sparePhones || [],
        googleSheetUrl: campaign.googleSheetUrl || METRIX_622_GOOGLE_SHEET_URL,
        quotaSourceFile: syncRes.jsonFileName || 'quota_metrix_gyeonggi_622_all.json'
      });

      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: slots
      });

      logger.success(`[경기도 소상공인 SNUM=622 동기화 완료] 총 ${slots.length}건 (${accSummaryStr} / 시트 휴대폰 변경대상 ${phoneChangedCount}건 / 폐업 제외 ${closedCount}건 / 98% 대기 ${wait98Count}건)`);

      res.json({
        success: true,
        message: `메트릭스(SNUM 622) ${accCount}개 계정(${slots.length}건: ${accSummaryStr}) + 구글시트 휴대폰(${phoneChangedCount}건 변경대상) + 국세청 사업자번호 조회(폐업 제외 ${closedCount}건) 동기화가 완료되었습니다!`,
        totalCount: slots.length,
        closedCount,
        phoneChangedCount,
        wait98Count,
        sparePhones: syncRes.sparePhones || [],
        quotaDatabase: slots
      });
    } catch (err) {
      logger.error('[경기도 소상공인 SNUM=622 동기화 실패]', err);
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // [경기도 소상공인 SNUM=622] 개별 사업체 폐업 제외 토글 및 시트 휴대폰 번호 즉시 수정 API
  app.post('/api/campaigns/:id/toggle-closed-biz', (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }
      const { index, seq, uid, isClosedBiz, excelPhone } = req.body || {};
      const targetIdx = index !== undefined ? index : seq;
      const quotaDb = Array.isArray(campaign.quotaDatabase) ? campaign.quotaDatabase : [];
      const target = quotaDb.find(q =>
        (targetIdx !== undefined && Number(q.index || q.seq) === Number(targetIdx)) ||
        (uid !== undefined && String(q.uid) === String(uid))
      );
      if (!target) {
        return res.status(404).json({ error: '해당 사업체 항목을 찾을 수 없습니다.' });
      }

      if (typeof isClosedBiz === 'boolean') {
        target.isClosedBiz = isClosedBiz;
        target.manualClosedOverride = true;
        target.bizStatus = isClosedBiz ? '폐업자(수동제외)' : '계속사업자';
        if (isClosedBiz) {
          target.quotaStatus = 'excluded';
        } else {
          target.quotaStatus = String(target.status || '').includes('완료')
            ? 'completed'
            : (String(target.status || '').includes('98%') ? '진행중(98%)' : 'ready');
        }
      }

      if (typeof excelPhone === 'string') {
        target.excelPhone = excelPhone.trim();
        target.phone = target.excelPhone || target.serverPhone || '';
        target.phoneNeedsSync = Boolean(target.excelPhone && target.excelPhone !== target.serverPhone);
      }

      CampaignStore.updateCampaign(campaign.id, { quotaDatabase: quotaDb });
      const ggPath = path.join(quotasDir, 'quota_metrix_gyeonggi_622_all.json');
      if (fs.existsSync(ggPath)) {
        try {
          const ggJson = JSON.parse(fs.readFileSync(ggPath, 'utf-8'));
          ggJson.data = quotaDb;
          ggJson.rows = quotaDb;
          ggJson.updatedAt = new Date().toISOString();
          writeJsonAtomicSync(ggPath, ggJson);
        } catch (err) {
          logger.warn(`[Metrix 622 쿼터 JSON 저장 경고] ${err.message}`);
        }
      }

      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: quotaDb
      });

      const statusMsg = typeof excelPhone === 'string' && typeof isClosedBiz !== 'boolean'
        ? `[#${target.index} ${target.companyName}] 컨택 휴대폰 번호가 "${target.phone}"(으)로 수정되었습니다.`
        : (target.isClosedBiz
          ? `[#${target.index} ${target.companyName}] 폐업 제외 처리되었습니다.`
          : `[#${target.index} ${target.companyName}] 정상 조사 대상으로 설정되었습니다.`);

      res.json({
        success: true,
        message: statusMsg,
        target,
        quotaDatabase: quotaDb
      });
    } catch (err) {
      res.status(500).json({ success: false, error: err.message });
    }
  });

  // [KMAC K-BPI] 구글 스프레드시트(5911000005645 탭 + 비중설정 탭) 양방향 동기화 API (direction: 'pull' | 'push' | 'apply_rate_sheet')
  app.post('/api/campaigns/:id/sync-kbpi-sheet', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }
      const direction = String(req.body?.direction || 'pull').toLowerCase();
      const prevRateOverrides = campaign.kbpiPolicy?.categoryRateOverrides || null;
      const accountTabName = String(campaign.loginId || KBPI_DEFAULT_TAB_NAME).trim();
      const targetSheetId = resolveKbpiCampaignSheetId(campaign);

      const allKbpiCampaigns = (CampaignStore.getAllCampaigns() || [])
        .filter(c => c.surveyType === 'kmac_kbpi' && resolveKbpiCampaignSheetId(c) === targetSheetId);
      const otherKbpiQuotas = allKbpiCampaigns
        .filter(c => c.id !== campaign.id)
        .flatMap(c => c.quotaDatabase || []);

      if (direction === 'apply_rate_sheet') {
        const applied = await applyKbpiUsageRateSheetAcrossCampaigns({
          campaigns: allKbpiCampaigns.length > 0 ? allKbpiCampaigns : [campaign],
          primaryCampaignId: campaign.id,
          sheetId: targetSheetId,
          sheetUrl: campaign.googleSheetUrl || KBPI_DEFAULT_SHEET_URL,
          baseOverrides: prevRateOverrides,
          quotasDir,
          syncBackToGoogleSheet: true,
          refreshUnexecutedTopBrands: Boolean(req.body?.refreshUnexecutedTopBrands)
        });
        for (const upd of (applied.updatedCampaigns || [])) {
          const targetCamp = CampaignStore.getCampaignById(upd.campaignId);
          if (!targetCamp) continue;
          const nextKbpiPolicy = {
            ...(targetCamp.kbpiPolicy || {}),
            categoryRateOverrides: applied.rateOverrides || {},
            ...(applied.targetCountOverrides ? { categoryTargetCountOverrides: applied.targetCountOverrides } : {})
          };
          CampaignStore.updateCampaign(upd.campaignId, {
            quotaDatabase: upd.quotaDatabase,
            kbpiPolicy: nextKbpiPolicy
          });
          logger.broadcast({
            type: 'QUOTA_UPDATED',
            campaignId: upd.campaignId,
            quotaDatabase: upd.quotaDatabase
          });
        }
        const customCnt = Array.isArray(applied.customizedCategories) ? applied.customizedCategories.length : 0;
        const syncedTabNames = (applied.syncedTabs || []).map(t => t.accountTab).join(' · ') || accountTabName;
        const msg = `구글 시트 [비중설정] 탭의 비율·목표 인원을 읽어 [${syncedTabNames}] 시트 및 대시보드에 일괄 반영·재정렬했습니다. (변경 응답자 ${applied.rateAppliedStats?.updatedRespondents || 0}명 · 변경 슬롯 ${applied.rateAppliedStats?.updatedSlots || 0}건 · 커스텀 품목 ${customCnt}종)`;
        logger.success(`[K-BPI 비중설정 시트 반영 완료] ${msg}`);
        return res.json({
          success: true,
          message: msg,
          customizedCategories: applied.customizedCategories || [],
          rateAppliedStats: applied.rateAppliedStats,
          syncedTabs: applied.syncedTabs || [],
          quotaDatabase: applied.quotaDatabase
        });
      }

      if (direction === 'push') {
        const pushRes = await syncKbpiProgressToGoogleSheet({
          quotaDatabase: campaign.quotaDatabase || [],
          sheetUrl: campaign.googleSheetUrl || KBPI_DEFAULT_SHEET_URL,
          tabName: accountTabName,
          rateOverrides: prevRateOverrides,
          quotasDir
        });
        if (!pushRes.success) {
          return res.status(500).json({ error: `구글 시트 내보내기 실패: ${pushRes.error}` });
        }
        await syncKbpiUsageRateTabToGoogleSheet({
          quotaDatabase: [...otherKbpiQuotas, ...(campaign.quotaDatabase || [])],
          rateOverrides: prevRateOverrides,
          sheetUrl: campaign.googleSheetUrl || KBPI_DEFAULT_SHEET_URL
        });
        logger.success(`[K-BPI 구글시트 내보내기 완료] [${accountTabName}] ${pushRes.syncedRows}명 진행상태·품목별 구입경험이 시트에 기록되었습니다.`);
        return res.json({
          success: true,
          message: `구글 시트 [${accountTabName}] 탭에 ${pushRes.syncedRows}명의 진행상태·품목·구입경험 내역을 기록했습니다.`,
          quotaDatabase: campaign.quotaDatabase || []
        });
      }

      const pullRes = await pullKbpiSheetOverrides({
        quotaDatabase: campaign.quotaDatabase || [],
        sheetId: targetSheetId,
        tabName: accountTabName,
        baseOverrides: prevRateOverrides,
        applyRateSheet: Boolean(req.body?.applyRateSheet),
        quotasDir
      });
      const nextKbpiPolicy = (pullRes.rateSheetExists && pullRes.rateOverrides)
        ? { ...(campaign.kbpiPolicy || {}), categoryRateOverrides: pullRes.rateOverrides }
        : campaign.kbpiPolicy;
      CampaignStore.updateCampaign(campaign.id, {
        quotaDatabase: pullRes.quotaDatabase,
        ...(nextKbpiPolicy ? { kbpiPolicy: nextKbpiPolicy } : {})
      });
      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: pullRes.quotaDatabase
      });
      logger.success(`[K-BPI 구글시트 불러오기 완료] 총 ${pullRes.totalCount}명 쿼터 점검 (변경 반영 ${pullRes.updatedCount}건)`);
      return res.json({
        success: true,
        message: `구글 시트에서 최신 구입경험(구입브랜드명/없음) 설정을 불러왔습니다. (총 ${pullRes.totalCount}명 · 변경 반영 ${pullRes.updatedCount}건)`,
        updatedCount: pullRes.updatedCount,
        quotaDatabase: pullRes.quotaDatabase
      });
    } catch (err) {
      logger.error('[K-BPI 구글시트 동기화 오류]', err);
      return res.status(500).json({ error: '구글 시트 동기화 실패: ' + err.message });
    }
  });

  // [KMAC K-BPI] 신규 조사원 계정 CAPI 슬롯 현황(전 페이지) 실시간 조회·스크랩 API
  app.post('/api/kbpi/scrape-slots', async (req, res) => {
    try {
      const loginId = String(req.body?.loginId || KBPI_DEFAULT_TAB_NAME).trim();
      const loginPw = String(req.body?.loginPw || loginId).trim();
      const baseCamp = CampaignStore.getCampaignById('camp_kmac_kbpi_5911000005645');
      const proxyServer = String(
        req.body?.proxyServer ||
        baseCamp?.kbpiPolicy?.proxyServer ||
        process.env.KBPI_PROXY_SERVER ||
        ''
      ).trim();

      logger.info(`[K-BPI 슬롯 스크랩 시작] loginId=${loginId} (proxy=${proxyServer || 'direct'})`);
      const scraped = await scrapeKmacKbpiSlots({
        loginId,
        loginPw,
        proxyServer,
        emitLog: (msg) => logger.info(msg)
      });
      logger.success(`[K-BPI 슬롯 스크랩 완료] loginId=${loginId}, 수집 슬롯=${scraped.totalCount}건`);
      return res.json(scraped);
    } catch (err) {
      logger.error('[K-BPI 슬롯 스크랩 오류]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // [한국갤럽 농업고용인력 실태조사] 구글시트(5개 계정 기초값·근로자 이름·성별·나이·전화번호) + 포털(agriwork.gallup.co.kr) 통합 동기화 API
  app.post('/api/campaigns/:id/sync-gallup-agriwork', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }
      // 1) 구글시트 최신 근로자 이름·성별·나이·연락처 병합 (연락처 기입된 근로자만 활성 유지, 완료 상태는 100% 보존)
      let quotaDb = [...(campaign.quotaDatabase || [])];
      let sheetSyncedCount = 0;
      let sheetPhoneFilledCount = 0;
      try {
        const { buildGallupAgriworkQuotaDataset } = await import('../../scripts/build_gallup_agriwork_quota.js');
        const sheetDataset = await buildGallupAgriworkQuotaDataset();
        const freshItems = sheetDataset.items || [];
        const freshByUid = new Map(freshItems.map(q => [String(q.uid || q.id || '').trim(), q]));

        const prevLen = quotaDb.length;
        quotaDb = quotaDb.filter(q => {
          const uidKey = String(q.uid || q.id || '').trim();
          if (freshByUid.has(uidKey)) return true;
          if (q.surveySubType !== 'worker') return true;
          return q.quotaStatus === 'completed' || q.status === '완료' || q.status === '조사완료';
        });
        if (quotaDb.length !== prevLen) sheetSyncedCount += Math.abs(prevLen - quotaDb.length);

        const existingByUid = new Map(quotaDb.map(q => [String(q.uid || q.id || '').trim(), q]));
        for (const fresh of freshItems) {
          const uidKey = String(fresh.uid || fresh.id || '').trim();
          const cur = existingByUid.get(uidKey);
          if (!cur) {
            quotaDb.push({ ...fresh });
            sheetSyncedCount++;
            if (fresh.hasSheetPhone) sheetPhoneFilledCount++;
          } else {
            const syncKeys = [
              'name', 'respondentName', 'ceoName', 'companyName', 'employerName',
              'gender', 'age', 'ageGroup', 'birthYear', 'careerYears', 'areaPyeong', 'incomeManwon',
              'hasEmployed', 'workerTypeLabel', 'workerTypeCode',
              'employedLabel', 'hasMarkedWorkerQuota', 'assignedWorkerName', 'assignedWorkerGender',
              'phone', 'hasSheetPhone', 'sido', 'sigungu', 'resSigunguFull', 'eupMyeon', 'farmSido', 'farmSigungu',
              'farmSigunguFull', 'isSameDistrictFarm', 'address', 'roadAddress', 'farmAddress',
              'gallupItemLabel', 'gallupItemCode', 'gallupItemEtcText', 'gpsLat', 'gpsLng',
              'surveyorId', 'surveyorName', 'surveyorPw', 'accountKey'
            ];
            let rowChanged = false;
            for (const k of syncKeys) {
              if (fresh[k] !== undefined && cur[k] !== fresh[k]) {
                cur[k] = fresh[k];
                rowChanged = true;
              }
            }
            if (rowChanged) sheetSyncedCount++;
            if (cur.surveySubType === 'worker' && cur.hasSheetPhone) sheetPhoneFilledCount++;
          }
        }
        quotaDb.forEach((it, idx) => {
          it.index = idx + 1;
          it.seq = idx + 1;
        });
      } catch (sheetErr) {
        logger.warn(`[농업고용인력 구글시트 동기화 경고] ${sheetErr.message}`);
      }

      // 2) 포털 실시간 완료 현황 동기화
      let syncRes = {
        success: true,
        portalRowCount: 0,
        updatedCount: 0,
        ownerCompletedCount: quotaDb.filter(x => x.surveySubType === 'owner' && x.quotaStatus === 'completed').length,
        workerCompletedCount: quotaDb.filter(x => x.surveySubType === 'worker' && x.quotaStatus === 'completed').length,
        quotaDatabase: quotaDb
      };
      try {
        syncRes = await syncGallupAgriworkStatuses({ quotaDatabase: quotaDb });
      } catch (portalErr) {
        logger.warn(`[농업고용인력 포털 조회 경고 - 시트 동기화만 우선 반영] ${portalErr.message}`);
      }

      const newTitle = `[한국갤럽] 2025년 기준 농업고용인력 실태조사 - 안재은·김미경·이설이·손순천·한상희 (총 ${syncRes.quotaDatabase.length}건)`;
      CampaignStore.updateCampaign(campaign.id, {
        title: newTitle,
        loginId: '40878,47837,2283,47736,25621',
        surveyorName: '안재은·김미경·이설이·손순천·한상희',
        quotaDatabase: syncRes.quotaDatabase
      });

      const agriQuotaPath = path.join(quotasDir, 'quota_gallup_agriwork_2025.json');
      if (fs.existsSync(agriQuotaPath)) {
        try {
          const agriJson = JSON.parse(fs.readFileSync(agriQuotaPath, 'utf-8'));
          agriJson.data = syncRes.quotaDatabase;
          agriJson.totalCount = syncRes.quotaDatabase.length;
          agriJson.ownerCount = syncRes.quotaDatabase.filter(x => x.surveySubType === 'owner').length;
          agriJson.workerCount = syncRes.quotaDatabase.filter(x => x.surveySubType === 'worker').length;
          agriJson.updatedAt = new Date().toISOString();
          writeJsonAtomicSync(agriQuotaPath, agriJson);
        } catch (fileErr) {
          logger.warn(`[농업고용인력 쿼터 JSON 저장 경고] ${fileErr.message}`);
        }
      }

      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: syncRes.quotaDatabase
      });

      const msg = `시트·포털 통합 동기화 완료! (시트 갱신 ${sheetSyncedCount}건 · 근로자연락처 기입 ${sheetPhoneFilledCount}건 · 경영체 완료 ${syncRes.ownerCompletedCount}건 · 근로자 완료 ${syncRes.workerCompletedCount}건)`;
      logger.success(`[농업고용인력 통합 동기화 완료] ${msg}`);
      return res.json({
        success: true,
        message: msg,
        sheetSyncedCount,
        sheetPhoneFilledCount,
        ...syncRes
      });
    } catch (err) {
      logger.error('[농업고용인력 통합 동기화 실패]', err);
      return res.status(500).json({ success: false, error: '동기화 실패: ' + err.message });
    }
  });

  // [2025년 기준 산림·정원산업조사 (S21629axjxr5)] 컨택시스템 실시간 현황 조회 + 구글 스프레드시트('선정명단') 동기화 API
  app.post('/api/campaigns/:id/sync-relim-forestry', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ error: '캠페인을 찾을 수 없습니다.' });
      }
      const quotaDb = Array.isArray(campaign.quotaDatabase) ? campaign.quotaDatabase : [];
      const checkLive = req.body?.checkLive !== false;
      const syncSheet = req.body?.syncSheet !== false;

      let updatedCount = 0;
      let ksicQuotaMap = {};
      if (checkLive) {
        const liveRes = await fetchRelimLiveStatus({ accountKey: campaign.accountKey || '2009' });
        ksicQuotaMap = liveRes.ksicQuotaMap || {};
        const webMap = liveRes.webStatusByResid || {};
        for (const it of quotaDb) {
          const st = webMap[String(it.resid)];
          if (st) {
            if (st.webStatus === 'Complete' && it.quotaStatus !== 'completed') {
              it.quotaStatus = 'completed';
              it.status = '완료(100%)';
              it.progress = '100%';
              updatedCount++;
            } else if (st.webStatus === 'Drop' && (!it.quotaStatus || it.quotaStatus === 'ready')) {
              it.quotaStatus = 'pilot_done';
              it.status = '완료직전대기(99%)';
              it.progress = '99%';
              updatedCount++;
            }
          }
        }
      }

      const persisted = persistRelimForestryQuota({
        quotaDatabase: quotaDb,
        quotasDir,
        accountKey: campaign.accountKey || '2009',
        surveyorName: campaign.surveyorName || '지연옥'
      });
      const nextDb = persisted?.items || quotaDb;
      CampaignStore.updateCampaign(campaign.id, { quotaDatabase: nextDb });
      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: nextDb
      });

      let sheetRes = null;
      if (syncSheet) {
        sheetRes = await syncRelimForestryToGoogleSheet({
          quotaDatabase: nextDb,
          sheetUrl: campaign.googleSheetUrl || RELIM_FORESTRY_SHEET_URL,
          quotasDir
        });
      }

      const wait99Cnt = nextDb.filter(x => x.quotaStatus === 'pilot_done' || String(x.status || '').includes('99%')).length;
      const doneCnt = nextDb.filter(x => x.quotaStatus === 'completed' || String(x.status || '').includes('완료(100%)')).length;
      logger.success(`[산림·정원산업조사 동기화 완료] 총 ${nextDb.length}건 (완료직전 99% ${wait99Cnt}건 · 완료 ${doneCnt}건 · 실시간 반영 ${updatedCount}건)`);

      return res.json({
        success: true,
        message: `산림·정원산업조사 실시간 현황 조회 및 구글 시트('선정명단') 동기화가 완료되었습니다! (완료직전 99%: ${wait99Cnt}건 · 완료: ${doneCnt}건)`,
        updatedCount,
        wait99Count: wait99Cnt,
        completedCount: doneCnt,
        ksicQuotaMap,
        sheetResult: sheetRes,
        quotaDatabase: nextDb
      });
    } catch (err) {
      logger.error('[산림·정원산업조사 동기화 오류]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2026년 에너지총조사 (수송부문 - 자가용·관용차, SNUM=6470) 실시간 Contact 리스트 동기화
  app.post('/api/campaigns/:id/sync-energy-transport-status', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ success: false, error: '캠페인을 찾을 수 없습니다.' });
      }
      const pol = campaign.energyTransportPolicy || campaign.surveyBlueprintPolicy || {};
      const loginId = req.body?.loginId || pol.loginId || campaign.loginId || 'A105';
      const loginPw = req.body?.loginPw || pol.loginPw || campaign.loginPw || loginId;

      const syncRes = await syncEnergyTransportPrivateSlots({
        loginId,
        loginPw,
        campaignQuotaDb: campaign.quotaDatabase || [],
        quotasDir,
        surveyorName: campaign.surveyorName || '김정례'
      });

      CampaignStore.updateCampaign(campaign.id, {
        loginId,
        loginPw,
        quotaDatabase: syncRes.quotaDatabase
      });
      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: syncRes.quotaDatabase
      });

      return res.json({
        success: true,
        message: `Contact(SNUM=6470) 실시간 동기화 완료! (포털 등록 ${syncRes.portalTotalCount}건 · 완료직전 99% ${syncRes.wait99Count}건 · 완료 ${syncRes.completedCount}건)`,
        ...syncRes
      });
    } catch (err) {
      logger.error('[에너지총조사 수송(자가용) 동기화 오류]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2026년 소상공인 불공정거래 실태조사 (Daanal AdvanceOn) 경기 업종별 실시간 잔량 및 조사원 현황 조회
  app.post('/api/campaigns/:id/sync-daanal-status', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ success: false, error: '캠페인을 찾을 수 없습니다.' });
      }
      const pol = campaign.daanalUnfairPolicy || campaign.surveyBlueprintPolicy || {};
      const loginId = req.body?.loginId || pol.loginId || campaign.loginId || '강영미';
      const loginPw = req.body?.loginPw || pol.loginPw || campaign.loginPw || (loginId === '김정례' ? '3995' : '5254');

      const live = await fetchDaanalGyeonggiQuotaStatus({ loginId, loginPw });
      const totalGyeonggi = live.gyeonggiByIndustry?.['전체'] || null;
      const myStat = (live.surveyors || []).find(s => s.user_name === loginId) || null;
      const myCompleted = myStat ? Number(myStat.f_15 || 0) : 0;

      logger.info(`[Daanal 실시간 현황 - ${loginId}] 경기 전체 완료 ${totalGyeonggi?.completed ?? '-'} / 목표 ${totalGyeonggi?.target ?? 173} (잔량 ${totalGyeonggi?.remaining ?? '-'}) · ${loginId} 완료 ${myCompleted}건`);

      return res.json({
        success: true,
        message: `Daanal 실시간 조회 완료! [9.경기] 완료 ${totalGyeonggi?.completed ?? 0}건 / 목표 ${totalGyeonggi?.target ?? 173}건 (잔량 ${totalGyeonggi?.remaining ?? 0}건) · [${loginId}] 완료 ${myCompleted}건`,
        gyeonggiByIndustry: live.gyeonggiByIndustry,
        surveyors: live.surveyors,
        myCompleted
      });
    } catch (err) {
      logger.error('[Daanal 실시간 동기화 오류]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2026년 에너지총조사 (수송부문 - 영업용 개인택시·개인화물, PID=S21756wrhm32) GIFT CAPI URL 일괄/개별 바인딩
  app.post('/api/campaigns/:id/bind-commercial-capi-urls', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ success: false, error: '캠페인을 찾을 수 없습니다.' });
      }
      const rawInput = String(req.body?.rawInput || req.body?.urlsText || '').trim();
      const overwriteExisting = Boolean(req.body?.overwriteExisting);
      if (!rawInput) {
        return res.status(400).json({ success: false, error: '바인딩할 GIFT CAPI URL 또는 CAPI_ 코드를 입력해 주세요.' });
      }

      const quotaDb = campaign.quotaDatabase || [];
      const bindRes = bindCommercialCapiUrls({
        quotaDatabase: quotaDb,
        rawInput,
        overwriteExisting
      });

      if (bindRes.boundCount === 0) {
        return res.status(400).json({
          success: false,
          error: bindRes.skippedDuplicates.length > 0
            ? `입력된 CAPI 코드(${bindRes.skippedDuplicates.join(', ')})가 이미 바인딩되어 있습니다.`
            : '유효한 svybx.kr CAPI URL 또는 CAPI_ 코드를 찾지 못했거나 바인딩 가능한 빈 슬롯이 없습니다.'
        });
      }

      persistEnergyTransportCommercialQuota({
        quotaDatabase: quotaDb,
        quotasDir,
        surveyorId: campaign.loginId || 'A105',
        surveyorName: campaign.surveyorName || '김정례'
      });

      CampaignStore.updateCampaign(campaign.id, { quotaDatabase: quotaDb });
      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: quotaDb
      });
      logger.success(`[에너지총조사 수송(영업용) CAPI 바인딩] "${campaign.title}" — 신규 ${bindRes.boundCount}건 바인딩 완료 (총 바인딩 ${bindRes.totalBoundSlots}/${quotaDb.length}건)`);

      return res.json({
        success: true,
        message: `GIFT CAPI 설문 URL ${bindRes.boundCount}건이 슬롯에 성공적으로 바인딩되었습니다! (총 ${bindRes.totalBoundSlots}/${quotaDb.length}건 바인딩됨)`,
        ...bindRes,
        quotaDatabase: quotaDb
      });
    } catch (err) {
      logger.error('[에너지총조사 수송(영업용) CAPI 바인딩 오류]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // 2026년 에너지총조사 (수송부문 - 영업용 개인택시·개인화물) GIFT 포털 자동 로그인 ➔ CAPI URL 전수 추출 및 일괄 바인딩
  app.post('/api/campaigns/:id/auto-bind-gift-capi', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ success: false, error: '캠페인을 찾을 수 없습니다.' });
      }
      const pol = campaign.energyTransportCommercialPolicy || campaign.surveyBlueprintPolicy || {};
      const loginId = String(req.body?.loginId || pol.loginId || campaign.loginId || 'A105').trim();
      const loginPw = String(req.body?.loginPw || pol.loginPw || campaign.loginPw || loginId).trim();
      const overwriteExisting = Boolean(req.body?.overwriteExisting);
      const dryRun = Boolean(req.body?.dryRun);

      const scrapeRes = await scrapeCommercialCapiUrlsFromGift({ loginId, loginPw });
      if (!scrapeRes.foundUrls || scrapeRes.foundUrls.length === 0) {
        return res.status(400).json({
          success: false,
          error: `GIFT 포털(${loginId})에서 생성된 미완료 CAPI URL을 찾지 못했습니다.`,
          scrapeRes
        });
      }

      if (dryRun) {
        return res.json({
          success: true,
          dryRun: true,
          scrapeRes
        });
      }

      const quotaDb = campaign.quotaDatabase || [];
      const bindRes = bindCommercialCapiUrls({
        quotaDatabase: quotaDb,
        rawInput: scrapeRes.foundUrls.join('\n'),
        overwriteExisting
      });

      if (bindRes.boundCount > 0) {
        persistEnergyTransportCommercialQuota({
          quotaDatabase: quotaDb,
          quotasDir,
          surveyorId: campaign.loginId || loginId,
          surveyorName: campaign.surveyorName || '김정례'
        });
        CampaignStore.updateCampaign(campaign.id, { quotaDatabase: quotaDb });
        logger.broadcast({
          type: 'QUOTA_UPDATED',
          campaignId: campaign.id,
          quotaDatabase: quotaDb
        });
      }

      logger.success(`[에너지총조사 수송(영업용) GIFT 자동 바인딩] "${campaign.title}" (${loginId}) — 수집 ${scrapeRes.foundUrls.length}건 ➔ 신규 바인딩 ${bindRes.boundCount}건 (총 ${bindRes.totalBoundSlots}/${quotaDb.length}건)`);

      return res.json({
        success: true,
        message: `GIFT 포털(${loginId})에서 URL ${scrapeRes.foundUrls.length}건을 수집하여 ${bindRes.boundCount}건을 바인딩했습니다! (총 ${bindRes.totalBoundSlots}/${quotaDb.length}건 바인딩됨)`,
        scrapeRes,
        ...bindRes,
        quotaDatabase: quotaDb
      });
    } catch (err) {
      logger.error('[에너지총조사 수송(영업용) GIFT 자동 바인딩 오류]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });

  // [2026 취약계층 공공언어 이해도 및 소통 환경 실태조사 (svybx / S21617bz2928)] 포털(in.asp) 실시간 현황 동기화
  app.post('/api/campaigns/:id/sync-public-lang', async (req, res) => {
    try {
      const campaign = CampaignStore.getCampaignById(req.params.id);
      if (!campaign) {
        return res.status(404).json({ success: false, error: '캠페인을 찾을 수 없습니다.' });
      }
      const accountId = String(req.body?.accountId || campaign.loginId || campaign.publicLangPolicy?.loginId || '6211').trim();
      const live = await fetchPublicLangPortalStatus({ accountId });

      const quotaDb = Array.isArray(campaign.quotaDatabase) ? campaign.quotaDatabase : [];
      const rowByResid = new Map();
      quotaDb.forEach(row => {
        if (row.resid) rowByResid.set(String(row.resid).trim(), row);
      });

      let updatedByResid = 0;
      let assignedFromPortal = 0;

      // 1단계: 이미 resid가 매핑된 행들의 상태를 포털 실측값으로 정확히 갱신
      for (const rec of live.records) {
        const existing = rowByResid.get(rec.resid);
        if (!existing) continue;
        if (rec.status === 'c') {
          existing.quotaStatus = 'completed';
          existing.status = '완료(c)';
          existing.progress = '100%';
          existing.surveyCompleted = true;
          delete existing.error;
          updatedByResid++;
        } else if (rec.status === '025') {
          existing.quotaStatus = 'pilot_done';
          existing.status = '완료직전대기(025)';
          existing.progress = '100% (완료직전)';
          existing.surveyCompleted = false;
          delete existing.error;
          updatedByResid++;
        }
      }

      // 2단계: resid 미매핑 상태인 포털 완료(c) / 완료직전(025) 건을 아직 미완료·미매핑인 쿼터 행에 시간순 보정 매핑
      const priorMaxResidNum = Number(campaign.publicLangPolicy?.priorPortalMaxResidNum || 0);
      const parseResidNum = (resStr = '') => {
        const m = String(resStr || '').match(/R(\d+)$/i);
        return m ? Number(m[1]) : 0;
      };
      const unmappedPortalDoneOrWait = live.records.filter(rec => {
        if ((rec.status !== 'c' && rec.status !== '025') || rowByResid.has(rec.resid)) return false;
        if (priorMaxResidNum > 0 && parseResidNum(rec.resid) <= priorMaxResidNum) return false;
        return true;
      });
      if (unmappedPortalDoneOrWait.length > 0) {
        const candidateRows = quotaDb.filter(row =>
          !row.isPriorCompleted &&
          !row.resid &&
          row.quotaStatus !== 'completed' &&
          row.quotaStatus !== 'pilot_done' &&
          row.quotaStatus !== 'running'
        );
        // 이전 버전 완료 리다이렉트 오인식으로 'error' 마킹된 행을 최우선 복구 매핑
        candidateRows.sort((a, b) => {
          const ae = a.quotaStatus === 'error' ? 0 : 1;
          const be = b.quotaStatus === 'error' ? 0 : 1;
          if (ae !== be) return ae - be;
          return Number(a.seq || a.index || 0) - Number(b.seq || b.index || 0);
        });
        for (let i = 0; i < Math.min(unmappedPortalDoneOrWait.length, candidateRows.length); i++) {
          const rec = unmappedPortalDoneOrWait[i];
          const row = candidateRows[i];
          row.resid = rec.resid;
          if (rec.status === 'c') {
            row.quotaStatus = 'completed';
            row.status = '완료(c)';
            row.progress = '100%';
            row.surveyCompleted = true;
          } else {
            row.quotaStatus = 'pilot_done';
            row.status = '완료직전대기(025)';
            row.progress = '100% (완료직전)';
            row.surveyCompleted = false;
          }
          delete row.error;
          rowByResid.set(rec.resid, row);
          assignedFromPortal++;
        }
      }

      // 3단계: 동기화 이후에도 미완료로 남은 행들은 이전 오류 정리 (기존 SQ1/시도/시군구는 절대 덮어쓰지 않고 빈 경우에만 보완)
      let clearedErrorCount = 0;
      for (const row of quotaDb) {
        if (row.quotaStatus === 'error' && !row.resid && !String(row.status || '').includes('전화번호중복')) {
          row.quotaStatus = 'ready';
          row.status = row.phone ? '대기' : '대기(전화번호입력필요)';
          delete row.error;
          clearedErrorCount++;
        }
        if (!row.sq1) {
          row.sq1 = accountId === '01023256668' ? '1' : '2';
          row.sq1Label = accountId === '01023256668' ? '서울특별시' : '인천광역시';
          row.sido = row.sq1Label;
          row.sigungu = accountId === '01023256668' ? '구로구' : '서구';
        }
      }

      persistPublicLangAccountQuota({
        quotaDatabase: quotaDb,
        quotasDir,
        accountId,
        quotaSourceFile: campaign.quotaSourceFile
      });
      CampaignStore.updateCampaign(campaign.id, { quotaDatabase: quotaDb });
      logger.broadcast({
        type: 'QUOTA_UPDATED',
        campaignId: campaign.id,
        quotaDatabase: quotaDb
      });

      const msg = `포털(${accountId}) 실시간 동기화 완료! 완료(c) ${live.completedCount}건 · 완료직전(025) ${live.wait025Count}건 · 진행중 ${live.inProgressCount}건 · 비대상(s) ${live.screenoutCount}건 (대시보드 반영: 기존매칭 ${updatedByResid}건 + 신규매핑 ${assignedFromPortal}건)`;
      logger.success(`[공공언어 포털 동기화] ${msg}`);
      return res.json({
        success: true,
        message: msg,
        portal: live,
        updatedByResid,
        assignedFromPortal,
        quotaDatabase: quotaDb
      });
    } catch (err) {
      logger.error('[공공언어 포털 동기화 오류]', err);
      return res.status(500).json({ success: false, error: err.message });
    }
  });
}


