/**
 * 배포 시점 스마트 쿼터 시드 병합 스크립트 (scripts/sync-seed-quotas.js)
 *
 * 배경:
 * - `.github/workflows/deploy.yml`에서 `tar -x --skip-old-files`만 수행할 경우,
 *   서버의 `data/quotas/*.json` 기존 파일(런타임 응답 보존 목적)이 이미 존재하면
 *   원격 Git(`origin/main`)에 새로 추가된 조사원 계정/쿼터 행(예: 지연옥 75건)이 디스크에 반영되지 않음.
 * - 본 스크립트는 `origin/main`의 최신 `data/quotas/*.json`과 서버 로컬 `data/quotas/*.json`을 비교하여,
 *   로컬에 저장된 런타임 진행상태(`submittedAnswers`, `capturedSteps`, `quotaStatus`, `manualClosedOverride` 등)는
 *   100% 보존하면서 신규 추가된 계정·쿼터 슬롯과 최신 시트/휴폐업 메타데이터를 원자적으로 안전 병합합니다.
 */
import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';

function getItemKey(item) {
  if (!item || typeof item !== 'object') return '';
  const scope = String(item.surveyorId || item.accountKey || item.loginId || item.surveyorAccount || item.accountId || '').trim();
  if (item.cellCode || item.sectorCode || item.sheetSyncedRev) {
    const seqNum = item.seq ?? item.index;
    if (seqNum != null) return `${scope}::etp_seq_${seqNum}`;
  }
  if (item.accountId && item.seq != null && item.respondentName) {
    return `${scope}::pl_seq_${item.seq}`;
  }
  const id = String(item.uid ?? item.finalId ?? item.id ?? item.listId ?? item.resid ?? item.capiResid ?? item.bizNumber ?? '').trim();
  if (!id) return '';
  return `${scope}::${id}`;
}

function getFallbackIdKey(item) {
  if (!item || typeof item !== 'object') return '';
  const id = String(item.uid ?? item.finalId ?? item.id ?? item.listId ?? item.resid ?? item.bizNumber ?? '').trim();
  return id ? `::${id}` : '';
}

function writeJsonAtomicSync(filePath, obj) {
  const dir = path.dirname(filePath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.tmp.${process.pid}.${Date.now()}`;
  fs.writeFileSync(tmpPath, JSON.stringify(obj, null, 2), 'utf-8');
  fs.renameSync(tmpPath, filePath);
}

function countSubmittedAnswers(val) {
  if (Array.isArray(val)) return val.length;
  if (val && typeof val === 'object') return Object.keys(val).length;
  return 0;
}

function mergeQuotaItem(prev, remoteItem) {
  if (!prev) return remoteItem;

  const prevAnsLen = countSubmittedAnswers(prev.submittedAnswers);
  const remAnsLen = countSubmittedAnswers(remoteItem.submittedAnswers);

  const manualClosed = Boolean(prev.manualClosedOverride);
  const resolvedClosed = manualClosed ? Boolean(prev.isClosedBiz) : Boolean(remoteItem.isClosedBiz);
  const resolvedBizStatus = manualClosed ? (prev.bizStatus || '') : (remoteItem.bizStatus || prev.bizStatus || '');

  const isEitherDone =
    prev.quotaStatus === 'completed' ||
    remoteItem.quotaStatus === 'completed' ||
    (!/직전|대기/.test(String(prev.status || '')) && String(prev.status || '').includes('완료')) ||
    (!/직전|대기/.test(String(remoteItem.status || '')) && String(remoteItem.status || '').includes('완료'));

  const isPrevSafeWait =
    /98%|99%|완료직전/.test(String(prev.status || '')) ||
    /98%|99%|pilot_done/.test(String(prev.quotaStatus || ''));
  const isRemSafeWait =
    /98%|99%|완료직전/.test(String(remoteItem.status || '')) ||
    /98%|99%|pilot_done/.test(String(remoteItem.quotaStatus || ''));
  const isSafeWait = isPrevSafeWait || isRemSafeWait;

  const resolvedStatus = isEitherDone
    ? (String(remoteItem.status || '').includes('완료') ? remoteItem.status : (prev.status || '완료'))
    : (isPrevSafeWait && !isRemSafeWait
      ? (prev.status || '진행중(98%)')
      : (remoteItem.status || prev.status || ''));

  const isOverQuota =
    String(resolvedStatus).includes('인원초과') ||
    String(remoteItem.rawMeta?.COMPLETE || '').toUpperCase() === 'OVER';

  const resolvedQuotaStatus = (resolvedClosed || isOverQuota || Boolean(remoteItem.hasNoPhone) || Boolean(remoteItem.isExcludedReserve))
    ? 'excluded'
    : (isEitherDone
      ? 'completed'
      : (isSafeWait
        ? (prev.quotaStatus === 'pilot_done' || remoteItem.quotaStatus === 'pilot_done' ? 'pilot_done' : '진행중(98%)')
        : (prev.quotaStatus && prev.quotaStatus !== 'ready' && prev.quotaStatus !== 'excluded'
          ? prev.quotaStatus
          : (remoteItem.quotaStatus || 'ready'))));

  // K-BPI 등 품목별 설정(categoryConfigs)은 로컬 런타임 스캔/선택값을 최우선 보존하고 원격 시드로 빈칸만 보충
  let mergedCategoryConfigs = remoteItem.categoryConfigs;
  if (Array.isArray(prev.categoryConfigs) || Array.isArray(remoteItem.categoryConfigs)) {
    const prevCfgs = Array.isArray(prev.categoryConfigs) ? prev.categoryConfigs : [];
    const remCfgs = Array.isArray(remoteItem.categoryConfigs) ? remoteItem.categoryConfigs : [];
    const maxLen = Math.max(prevCfgs.length, remCfgs.length);
    mergedCategoryConfigs = [];
    const preferRemoteSeedExp = !isEitherDone && !isPrevSafeWait;
    for (let i = 0; i < maxLen; i++) {
      const p = prevCfgs[i] || {};
      const r = remCfgs[i] || {};
      const pTop = String(p.topBrand || '').trim();
      const validPrevTop = pTop && pTop !== '있음' && !/^\d+$/.test(pTop) ? pTop : '';
      const mergedExp = preferRemoteSeedExp
        ? (r.purchaseExp || p.purchaseExp || '')
        : (p.purchaseExp || r.purchaseExp || '');
      const mergedTop = mergedExp === '없음'
        ? '없음'
        : (preferRemoteSeedExp ? (r.topBrand || validPrevTop || '') : (validPrevTop || r.topBrand || ''));
      mergedCategoryConfigs.push({
        slot: i + 1,
        industryKey: p.industryKey || r.industryKey || '',
        categoryName: p.categoryName || r.categoryName || '',
        purchaseExp: mergedExp,
        topBrand: mergedTop,
        channel: mergedExp === '없음' ? '' : (p.channel || r.channel || '')
      });
    }
  }

  const baseSpread = (isEitherDone || isPrevSafeWait)
    ? { ...remoteItem, ...prev }
    : { ...prev, ...remoteItem };

  const fallbackEmptyAns = (prev.submittedAnswers && !Array.isArray(prev.submittedAnswers) && typeof prev.submittedAnswers === 'object') ||
    (remoteItem.submittedAnswers && !Array.isArray(remoteItem.submittedAnswers) && typeof remoteItem.submittedAnswers === 'object')
    ? {}
    : [];

  const isHrcItem = Boolean(remoteItem.surveyorAccount || prev.surveyorAccount || remoteItem.sq12BuildingName || prev.sq12BuildingName);
  const remoteContactUpdated = Boolean(isHrcItem && remoteItem.contactName && remoteItem.contactName !== prev.contactName);
  const isRelimEnriched = Boolean(
    !isEitherDone &&
    !isPrevSafeWait &&
    remoteItem.mbzEnrichedAt &&
    remoteItem.mbzEnrichedAt !== prev.mbzEnrichedAt
  );
  const isAgriItem = Boolean(remoteItem.surveySubType || prev.surveySubType || String(remoteItem.rsid || '') === '3154322641' || String(remoteItem.rsid || '') === '3111898935');
  const remoteBuildingUpdated = Boolean(
    isHrcItem && (
      (remoteItem.buildingName && remoteItem.buildingName !== prev.buildingName) ||
      (remoteItem.sq12BuildingName && remoteItem.sq12BuildingName !== prev.sq12BuildingName)
    )
  );
  const resetErroredHrcRow = Boolean((remoteContactUpdated || remoteBuildingUpdated) && prev.quotaStatus === 'error');

  const mergedOut = {
    ...baseSpread,
    ...(isAgriItem
      ? {
        ...(remoteItem.farmSido !== undefined ? { farmSido: remoteItem.farmSido } : {}),
        ...(remoteItem.farmSigungu !== undefined ? { farmSigungu: remoteItem.farmSigungu } : {}),
        ...(remoteItem.farmSigunguFull !== undefined ? { farmSigunguFull: remoteItem.farmSigunguFull } : {}),
        ...(remoteItem.isSameDistrictFarm !== undefined ? { isSameDistrictFarm: remoteItem.isSameDistrictFarm } : {}),
        ...(remoteItem.farmAddress !== undefined ? { farmAddress: remoteItem.farmAddress } : {}),
        ...(remoteItem.assignedWorkerName !== undefined ? { assignedWorkerName: remoteItem.assignedWorkerName } : {}),
        ...(remoteItem.assignedWorkerGender !== undefined ? { assignedWorkerGender: remoteItem.assignedWorkerGender } : {}),
        ...(remoteItem.hasSheetPhone !== undefined ? { hasSheetPhone: remoteItem.hasSheetPhone } : {})
      }
      : {}),
    ...(isHrcItem && remoteItem.selectionType ? { selectionType: remoteItem.selectionType } : {}),
    ...(isHrcItem && remoteItem.contractPowerKw ? { contractPowerKw: remoteItem.contractPowerKw } : {}),
    ...(isHrcItem && remoteItem.actualGrossAreaM2 ? { actualGrossAreaM2: remoteItem.actualGrossAreaM2, estimatedGrossAreaM2: remoteItem.actualGrossAreaM2 } : {}),
    ...(remoteBuildingUpdated
      ? {
        buildingName: remoteItem.buildingName,
        sq12BuildingName: remoteItem.sq12BuildingName,
        companyName: remoteItem.buildingName || remoteItem.companyName || baseSpread.companyName
      }
      : {}),
    ...(remoteContactUpdated
      ? {
        contactName: remoteItem.contactName,
        ceoName: remoteItem.contactName
      }
      : {}),
    ...(mergedCategoryConfigs ? { categoryConfigs: mergedCategoryConfigs } : {}),
    education: prev.education || remoteItem.education || '',
    job: prev.job || remoteItem.job || '',
    householdIncome: prev.householdIncome || remoteItem.householdIncome || '',
    maritalStatus: prev.maritalStatus || remoteItem.maritalStatus || '',
    familySize: prev.familySize || remoteItem.familySize || '',
    childrenCount: prev.childrenCount || remoteItem.childrenCount || '',
    ...((remoteItem.gpsLabel && remoteItem.gpsLabel !== prev.gpsLabel)
      ? {
        gpsLabel: remoteItem.gpsLabel,
        latitude: remoteItem.latitude,
        longitude: remoteItem.longitude
      }
      : {}),
    surveyDistrict: (remoteItem.gpsLabel && remoteItem.gpsLabel !== prev.gpsLabel)
      ? (remoteItem.surveyDistrict || prev.surveyDistrict || '')
      : (prev.surveyDistrict || remoteItem.surveyDistrict || ''),
    surveyDong: (remoteItem.gpsLabel && remoteItem.gpsLabel !== prev.gpsLabel)
      ? (remoteItem.surveyDong || prev.surveyDong || '')
      : (prev.surveyDong || remoteItem.surveyDong || ''),
    ceoName: remoteContactUpdated
      ? remoteItem.contactName
      : (isRelimEnriched ? (remoteItem.ceoName || prev.ceoName || '') : (prev.ceoName || remoteItem.ceoName || '')),
    ceoGender: isRelimEnriched
      ? (remoteItem.ceoGender || prev.ceoGender || '')
      : (prev.ceoGender || remoteItem.ceoGender || ''),
    storePhone: prev.storePhone || remoteItem.storePhone || '',
    phone: (prev.phoneNeedsSync === false && prev.phone) ? prev.phone : (remoteItem.phone || prev.phone),
    serverPhone: (prev.phoneNeedsSync === false && prev.serverPhone) ? prev.serverPhone : remoteItem.serverPhone,
    phoneNeedsSync: prev.phoneNeedsSync === false ? false : remoteItem.phoneNeedsSync,
    customGuide: prev.customGuide || remoteItem.customGuide,
    manualClosedOverride: manualClosed,
    isClosedBiz: resolvedClosed,
    bizStatus: resolvedBizStatus,
    quotaStatus: resetErroredHrcRow ? 'ready' : resolvedQuotaStatus,
    status: resetErroredHrcRow ? ((prev.progress && prev.progress !== '0%') ? '진행중' : '대기') : resolvedStatus,
    ...(isEitherDone ? { progress: '100%' } : {}),
    completedAt: prev.completedAt || remoteItem.completedAt || '',
    pilotAt: remoteItem.pilotAt || prev.pilotAt || '',
    ...(prev.giftSigned || remoteItem.giftSigned
      ? {
        giftSigned: true,
        giftBrand: prev.giftBrand || remoteItem.giftBrand || '신세계',
        giftValue: prev.giftValue || remoteItem.giftValue || '5000',
        giftSignerName: remoteContactUpdated
          ? remoteItem.contactName
          : (prev.giftSignerName || remoteItem.giftSignerName || ''),
        giftSignerPhone: (isHrcItem && remoteItem.phone)
          ? remoteItem.phone
          : (prev.giftSignerPhone || remoteItem.giftSignerPhone || ''),
        giftStyleLabel: prev.giftStyleLabel || remoteItem.giftStyleLabel || ''
      }
      : {}),
    capturedSteps: (Array.isArray(remoteItem.capturedSteps) && remoteItem.capturedSteps.length > 0)
      ? remoteItem.capturedSteps
      : (prev.capturedSteps || []),
    submittedAnswers: remAnsLen > prevAnsLen
      ? (remoteItem.submittedAnswers ?? fallbackEmptyAns)
      : (prev.submittedAnswers ?? fallbackEmptyAns)
  };
  if (resetErroredHrcRow) {
    delete mergedOut.error;
    delete mergedOut.substitutedByUid;
  }
  if (isEitherDone) {
    delete mergedOut.error;
  }
  return mergedOut;
}

function main() {
  const ref = process.argv[2] || 'origin/main';
  let trackedFiles = [];
  try {
    const out = execFileSync('git', ['-c', 'core.quotepath=false', 'ls-tree', '-r', '--name-only', ref, 'data/quotas'], {
      encoding: 'utf-8',
      maxBuffer: 20 * 1024 * 1024
    });
    trackedFiles = out.split(/\r?\n/).map(s => s.trim()).filter(Boolean);
  } catch (err) {
    console.warn(`[SyncSeedQuotas] git ls-tree 건너뜀 (${ref}): ${err.message}`);
    return;
  }

  const jsonFiles = trackedFiles.filter(f => f.endsWith('.json'));
  const trackedJsonBasenames = new Set(jsonFiles.map(f => path.basename(f)));
  const xlsxSet = new Set(trackedFiles.filter(f => f.endsWith('.xlsx')));

  for (const relPath of jsonFiles) {
    const absPath = path.resolve(relPath);
    const dir = path.dirname(absPath);
    const baseName = path.basename(relPath);
    const runtimeDir = path.resolve('data/runtime/quotas');
    const runtimeAbsPath = path.join(runtimeDir, baseName);
    let remoteRaw = '';
    try {
      remoteRaw = execFileSync('git', ['show', `${ref}:${relPath}`], {
        encoding: 'utf-8',
        maxBuffer: 50 * 1024 * 1024
      });
    } catch (err) {
      console.warn(`[SyncSeedQuotas] 원격 파일 로드 실패 (${relPath}): ${err.message}`);
      continue;
    }

    // HRC 에너지총조사처럼 건수 변경으로 파일명이 바뀐 경우(예: 전체52개 ➔ 전체73개) 구버전 형제 파일 탐색 (runtime + seed 모두 탐색)
    const hrcAccMatch = baseName.match(/^quota_hrc_energy_((?:biz_s2_|biz_|s2b_|s2_)?)2025_(\d+)_/);
    const hrcPrefix = hrcAccMatch ? `quota_hrc_energy_${hrcAccMatch[1] || ''}2025_${hrcAccMatch[2]}_` : '';
    const collectStaleSiblings = (scanDir) => (hrcPrefix && fs.existsSync(scanDir))
      ? fs.readdirSync(scanDir).filter(
        f => f.startsWith(hrcPrefix) &&
          f.endsWith('.json') &&
          f !== baseName &&
          !trackedJsonBasenames.has(f)
      ).map(f => ({ dir: scanDir, file: f }))
      : [];
    const staleSiblingFiles = [
      ...collectStaleSiblings(runtimeDir),
      ...collectStaleSiblings(dir)
    ];

    const hasRuntimeFile = fs.existsSync(runtimeAbsPath);
    const hasSeedFile = fs.existsSync(absPath);

    if (!hasRuntimeFile && !hasSeedFile && staleSiblingFiles.length === 0) {
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(absPath, remoteRaw, 'utf-8');
      console.log(`[SyncSeedQuotas] 신규 쿼터 시드 생성: ${relPath}`);
      continue;
    }

    let remoteObj;
    let localObj = null;
    try {
      remoteObj = JSON.parse(remoteRaw);
      const sourceLocalPath = hasRuntimeFile ? runtimeAbsPath : (hasSeedFile ? absPath : null);
      if (sourceLocalPath) {
        localObj = JSON.parse(fs.readFileSync(sourceLocalPath, 'utf-8'));
      }
    } catch (err) {
      console.warn(`[SyncSeedQuotas] JSON 파싱 건너뜀 (${relPath}): ${err.message}`);
      continue;
    }

    // 구버전 형제 파일에 저장된 런타임 상태(완료/수령증 서명 등)도 빠짐없이 흡수
    const siblingRows = [];
    for (const sibEntry of staleSiblingFiles) {
      try {
        const sibObj = JSON.parse(fs.readFileSync(path.join(sibEntry.dir, sibEntry.file), 'utf-8'));
        const arr = Array.isArray(sibObj?.data)
          ? sibObj.data
          : (Array.isArray(sibObj?.rows) ? sibObj.rows : []);
        siblingRows.push(...arr);
        if (!localObj) localObj = sibObj;
      } catch (_) {}
    }

    if (!localObj) continue;

    const remoteRows = Array.isArray(remoteObj?.data)
      ? remoteObj.data
      : (Array.isArray(remoteObj?.rows) ? remoteObj.rows : null);
    const baseLocalRows = Array.isArray(localObj?.data)
      ? localObj.data
      : (Array.isArray(localObj?.rows) ? localObj.rows : null);

    if (!remoteRows || !baseLocalRows) continue;
    const localRows = siblingRows.length > 0 ? [...siblingRows, ...baseLocalRows] : baseLocalRows;

    const localByKey = new Map();
    for (const r of localRows) {
      const k = getItemKey(r);
      if (k) localByKey.set(k, r);
      const fk = getFallbackIdKey(r);
      if (fk && !localByKey.has(fk)) localByKey.set(fk, r);
    }

    const isAgriworkFile = baseName === 'quota_gallup_agriwork_2025.json';
    const hasRemovedAgriWorkers = isAgriworkFile && localRows.some(locItem => {
      if (locItem.surveySubType !== 'worker') return false;
      const isLocDone = locItem.quotaStatus === 'completed' || locItem.status === '완료' || locItem.status === '조사완료';
      if (isLocDone) return false;
      const k = getItemKey(locItem);
      const fk = getFallbackIdKey(locItem);
      return !remoteRows.some(r => getItemKey(r) === k || (!r.surveyorId && fk && getFallbackIdKey(r) === fk));
    });

    const hasNewRemoteItems = remoteRows.some(r => {
      const k = getItemKey(r);
      const fk = getFallbackIdKey(r);
      return k ? (!localByKey.has(k) && !( !r.surveyorId && fk && localByKey.has(fk) )) : false;
    });
    const hasNewRemoteFields = remoteRows.some(r => {
      const k = getItemKey(r);
      const fk = getFallbackIdKey(r);
      const prev = (k && localByKey.get(k)) || (!r.surveyorId && fk ? localByKey.get(fk) : null);
      if (!prev) return false;
      if (r.mbzEnrichedAt && r.mbzEnrichedAt !== prev.mbzEnrichedAt) return true;
      if (r.financialSource && r.financialSource !== prev.financialSource) return true;
      if (r.sheetSyncedRev && r.sheetSyncedRev !== prev.sheetSyncedRev) return true;
      if (countSubmittedAnswers(r.submittedAnswers) > countSubmittedAnswers(prev.submittedAnswers)) return true;
      if (r.quotaStatus === 'completed' && prev.quotaStatus !== 'completed') return true;
      if (r.quotaStatus && r.quotaStatus !== 'ready' && r.quotaStatus !== prev.quotaStatus && (!prev.quotaStatus || prev.quotaStatus === 'ready')) return true;
      if (r.phoneNeedsSync === false && prev.phoneNeedsSync !== false) return true;
      if (r.taxType && r.taxType !== prev.taxType && !prev.manualClosedOverride) return true;
      const isPrevLocked = prev.quotaStatus === 'completed' || prev.status === '완료' || /완료직전|98%|99%/.test(String(prev.status || '')) || prev.quotaStatus === 'pilot_done';
      if (!isPrevLocked && (
        (r.ranId && r.ranId !== prev.ranId) ||
        (r.slotUrl && r.slotUrl !== prev.slotUrl) ||
        (r.kstatIdSel && r.kstatIdSel !== prev.kstatIdSel)
      )) {
        return true;
      }
      if (hrcAccMatch) {
        if (r.contactName && r.contactName !== prev.contactName) return true;
        if (r.phone && r.phone !== prev.phone) return true;
        if (r.selectionType && r.selectionType !== prev.selectionType) return true;
        if (r.buildingName && r.buildingName !== prev.buildingName) return true;
        if (r.sq12BuildingName && r.sq12BuildingName !== prev.sq12BuildingName) return true;
        if (r.contractPowerKw && r.contractPowerKw !== prev.contractPowerKw) return true;
        if (r.actualGrossAreaM2 && r.actualGrossAreaM2 !== prev.actualGrossAreaM2) return true;
        if (r.b11Raw && r.b11Raw !== prev.b11Raw) return true;
        if (r.cookingFacilityLabel !== prev.cookingFacilityLabel) return true;
      }
      if (isAgriworkFile) {
        const agriSyncKeys = [
          'resSigunguFull', 'farmSido', 'farmSigungu', 'farmSigunguFull', 'isSameDistrictFarm',
          'gender', 'birthYear', 'careerYears', 'areaPyeong', 'incomeManwon',
          'hasEmployed', 'employedLabel', 'workerTypeCode', 'workerTypeLabel',
          'assignedWorkerName', 'assignedWorkerGender',
          'gallupItemCode', 'gallupItemLabel', 'gallupItemEtcText',
          'phone', 'hasSheetPhone', 'farmAddress'
        ];
        if (agriSyncKeys.some(ak => r[ak] !== undefined && r[ak] !== prev[ak])) return true;
      }
      if (baseName.startsWith('quota_kmac_kbpi_')) {
        const isLocked = prev.quotaStatus === 'completed' || prev.status === '완료' ||
          /완료직전/.test(String(prev.status || '')) || prev.quotaStatus === 'pilot_done';
        if (!isLocked && Array.isArray(r.categoryConfigs)) {
          const pCfgs = Array.isArray(prev.categoryConfigs) ? prev.categoryConfigs : [];
          for (let ci = 0; ci < r.categoryConfigs.length; ci++) {
            const rc = r.categoryConfigs[ci] || {};
            const pc = pCfgs[ci] || {};
            if ((rc.categoryName && rc.categoryName !== pc.categoryName) ||
                (rc.purchaseExp && rc.purchaseExp !== pc.purchaseExp) ||
                (rc.topBrand && rc.topBrand !== pc.topBrand)) {
              return true;
            }
          }
        }
      }
      if (baseName.startsWith('quota_public_lang_')) {
        if (r.phone && r.phone !== prev.phone) return true;
        if (r.sq1 && r.sq1 !== prev.sq1) return true;
        if (r.sido && r.sido !== prev.sido) return true;
        if (r.sigungu && r.sigungu !== prev.sigungu) return true;
      }
      return [
        'ceoName', 'ceoGender', 'storePhone', 'excelPhone', 'companyName', 'bizNumber',
        'road', 'district', 'detailAddress', 'fullAddress',
        'education', 'job', 'householdIncome', 'maritalStatus', 'familySize', 'childrenCount',
        'surveyDistrict', 'surveyDong', 'ceilingHeightM', 'phoneDuplicateWarning'
      ].some(field => r[field] && !prev[field]);
    });
    const hasKbpiRateOverrideDiff = baseName.startsWith('quota_kmac_kbpi_') &&
      JSON.stringify(remoteObj.categoryRateOverrides || null) !== JSON.stringify(localObj.categoryRateOverrides || null);
    const hasPublicLangSeedDiff = baseName.startsWith('quota_public_lang_') && (
      !hasSeedFile || fs.readFileSync(absPath, 'utf-8') !== remoteRaw
    );
    const remoteAccLen = Array.isArray(remoteObj.accounts) ? remoteObj.accounts.length : 0;
    const localAccLen = Array.isArray(localObj.accounts) ? localObj.accounts.length : 0;

    if (
      staleSiblingFiles.length === 0 &&
      !hasNewRemoteItems &&
      !hasNewRemoteFields &&
      !hasKbpiRateOverrideDiff &&
      !hasPublicLangSeedDiff &&
      !hasRemovedAgriWorkers &&
      remoteRows.length <= baseLocalRows.length &&
      remoteAccLen <= localAccLen
    ) {
      continue;
    }

    const mergedKeySet = new Set();
    const mergedRows = remoteRows.map((remItem, idx) => {
      const k = getItemKey(remItem);
      const fk = getFallbackIdKey(remItem);
      if (k) mergedKeySet.add(k);
      if (fk) mergedKeySet.add(fk);
      const prev = (k && localByKey.get(k)) || (!remItem.surveyorId && fk ? localByKey.get(fk) : null);
      const merged = mergeQuotaItem(prev, remItem);
      return {
        ...merged,
        index: remItem.index ?? idx + 1,
        seq: remItem.seq ?? idx + 1,
        slotIndex: remItem.slotIndex ?? idx + 1
      };
    });

    // 로컬에만 있던 커스텀/진행 완료 항목 보존 (단, 전화번호 필터링된 HRC 계정 및 농업고용인력 미기입 근로자 슬롯은 재주입하지 않음)
    const phoneDigitsRe = /\d{8,11}/;
    for (const locItem of localRows) {
      const k = getItemKey(locItem);
      const fk = getFallbackIdKey(locItem);
      if ((k && mergedKeySet.has(k)) || (!locItem.surveyorId && fk && mergedKeySet.has(fk))) continue;
      if (hrcAccMatch) {
        const isLocDoneOrActive =
          locItem.quotaStatus === 'completed' ||
          locItem.status === '완료' ||
          Boolean(locItem.giftSigned) ||
          (locItem.progress && locItem.progress !== '0%');
        const hasValidPhone = phoneDigitsRe.test(String(locItem.phone || '').replace(/\D/g, ''));
        if (!isLocDoneOrActive && !hasValidPhone) continue;
      }
      if (isAgriworkFile && locItem.surveySubType === 'worker') {
        const isWorkerDone =
          locItem.quotaStatus === 'completed' ||
          locItem.status === '완료' ||
          locItem.status === '조사완료';
        if (!isWorkerDone) continue;
      }
      const nextIdx = mergedRows.length + 1;
      mergedRows.push({
        ...locItem,
        index: nextIdx,
        seq: nextIdx,
        slotIndex: nextIdx
      });
    }

    const mergedDoc = {
      ...localObj,
      ...remoteObj,
      updatedAt: new Date().toISOString(),
      count: mergedRows.length,
      targetTotal: mergedRows.length,
      ...(typeof remoteObj.totalCount === 'number' ? { totalCount: mergedRows.length } : {}),
      data: mergedRows,
      ...(Array.isArray(remoteObj.items) || Array.isArray(localObj.items) ? { items: mergedRows } : {}),
      ...(Array.isArray(remoteObj.rows) || Array.isArray(localObj.rows) ? { rows: mergedRows } : {})
    };

    const isOnnuriSeedRefresh = baseName.startsWith('quota_onnuri_');
    const isPublicLangSeedRefresh = baseName.startsWith('quota_public_lang_');
    if (!hasSeedFile || baseName.startsWith('quota_kmac_kbpi_') || isOnnuriSeedRefresh || isPublicLangSeedRefresh) {
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(absPath, remoteRaw, 'utf-8');
    }
    writeJsonAtomicSync(runtimeAbsPath, mergedDoc);
    console.log(`[SyncSeedQuotas] 쿼터 시드 안전 병합 완료: data/runtime/quotas/${baseName} (${baseLocalRows.length}건 ➔ ${mergedRows.length}건, 기존 응답 보존)`);

    // 구버전 형제 파일(.json / .xlsx) 정리
    for (const sibEntry of staleSiblingFiles) {
      try { fs.unlinkSync(path.join(sibEntry.dir, sibEntry.file)); } catch (_) {}
      const sibXlsx = sibEntry.file.replace(/\.json$/i, '.xlsx');
      if (!xlsxSet.has(`data/quotas/${sibXlsx}`) && fs.existsSync(path.join(sibEntry.dir, sibXlsx))) {
        try { fs.unlinkSync(path.join(sibEntry.dir, sibXlsx)); } catch (_) {}
      }
      console.log(`[SyncSeedQuotas] 구버전 형제 쿼터 파일 마이그레이션 정리 완료: ${sibEntry.file}`);
    }

    // 대응하는 .xlsx 파일도 원격에 존재하고 로컬 시드에 없거나 온누리 시드 갱신 시 반영
    const matchingXlsx = relPath.replace(/\.json$/i, '.xlsx');
    if (xlsxSet.has(matchingXlsx) && (!fs.existsSync(path.resolve(matchingXlsx)) || isOnnuriSeedRefresh)) {
      try {
        const xlsxBuf = execFileSync('git', ['show', `${ref}:${matchingXlsx}`], {
          maxBuffer: 50 * 1024 * 1024
        });
        fs.writeFileSync(path.resolve(matchingXlsx), xlsxBuf);
        console.log(`[SyncSeedQuotas] 엑셀 시드 반영 완료: ${matchingXlsx}`);
      } catch (err) {
        console.warn(`[SyncSeedQuotas] 엑셀 시드 생성 경고 (${matchingXlsx}): ${err.message}`);
      }
    }
  }
}

main();
