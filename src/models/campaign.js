/**
 * 설문 캠페인 및 조사 쿼터 DB 관리 모델 (Campaign Store)
 * - data/campaigns.json 파일에 설문 캠페인과 수집된 실존 사업자 DB를 원자적으로 영구 저장합니다.
 * - SurveyEngineRegistry 연동으로 14종 설문 정책 필드 정합성 보장 (`globalriLiteracyPolicy`, `kbpiPolicy`, `relimForestryPolicy` 등)
 * - 장시간 배치 가동 중 사용자 UI 편집/시트 동기화 유실(Lost Update)을 원천 방지하는 행 단위 원자적 패치(`mutateCampaignQuotaItem`) 지원
 * - 서버 부팅 시더(`seedInitialCampaigns`) 대량 병합 시 디스크 I/O를 1회로 압축하는 트랜잭션 배치 플러시(`withDeferredFlush`) 지원
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { writeJsonAtomicSync } from '../utils/atomic-file.js';
import { ingestRespondentsIntoPool } from '../utils/respondent-pool.js';
import {
  getSurveyEngineDescriptor,
  loadDefaultBlueprintPolicy
} from '../engine/core/survey-registry.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const defaultDataDir = path.join(rootDir, 'data');
const defaultCampaignsFile = path.join(defaultDataDir, 'campaigns.json');

let customCampaignDbPath = process.env.CAMPAIGN_DB_PATH || null;
let cachedCampaigns = null;
let lastLoadedMtimeMs = 0;
let deferFlushDepth = 0;
let deferredDirty = false;

function getStorePath() {
  return customCampaignDbPath || defaultCampaignsFile;
}

/**
 * 캠페인/쿼터 저장 시 마스터 DB에 없는 유효 실명(이름·성별·나이)을 자동 누적합니다.
 * - 단위 테스트 격리 DB(`setCampaignDbPath`) 사용 시에는 별도 `RESPONDENT_POOL_ADDITIONS_PATH`가 지정된 경우에만 기록
 */
function safeAutoIngestQuotaRows(rows, campaignTitle = '') {
  if (!Array.isArray(rows) || rows.length === 0) return;
  if (process.env.DISABLE_POOL_AUTO_INGEST === '1') return;
  if (customCampaignDbPath && !process.env.RESPONDENT_POOL_ADDITIONS_PATH) return;
  try {
    const label = campaignTitle ? `오토서베이 캠페인 (${campaignTitle})` : '오토서베이 캠페인 자동 누적';
    const res = ingestRespondentsIntoPool(rows, { sourceLabel: label });
    if (res && res.addedCount > 0) {
      console.log(`[RespondentPool] 신규 실명 ${res.addedCount}명 자동 누적 완료 (${label}, 총 ${res.totalCount}명)`);
    }
  } catch (err) {
    console.warn('[RespondentPool] 캠페인 저장 중 자동 누적 경고:', err.message);
  }
}

/**
 * 단위 테스트 격리용 DB 경로 지정 헬퍼 (실제 data/campaigns.json 오염 방지)
 */
export function setCampaignDbPath(filePath = null) {
  customCampaignDbPath = filePath || null;
  cachedCampaigns = null;
  lastLoadedMtimeMs = 0;
  deferFlushDepth = 0;
  deferredDirty = false;
}

// data 디렉터리 및 파일 초기화 (AGENTS.md 제2원칙: 거짓/더미 캠페인 생성 금지)
function initStore() {
  const targetFile = getStorePath();
  const dir = path.dirname(targetFile);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  if (!fs.existsSync(targetFile)) {
    writeJsonAtomicSync(targetFile, []);
  }
}

initStore();

function flushCacheToDisk(campaigns) {
  cachedCampaigns = campaigns;
  if (deferFlushDepth > 0) {
    deferredDirty = true;
    return;
  }
  const targetFile = getStorePath();
  writeJsonAtomicSync(targetFile, campaigns);
  try {
    lastLoadedMtimeMs = fs.statSync(targetFile).mtimeMs;
  } catch (err) {
    console.warn('[CampaignStore] mtime 갱신 경고:', err.message);
  }
}

/**
 * 다건 연속 시드/갱신 작업을 묶어 디스크 쓰기를 마지막 1회로 병합합니다.
 */
export function withDeferredFlush(fn) {
  getAllCampaigns();
  deferFlushDepth += 1;
  try {
    return fn();
  } finally {
    deferFlushDepth = Math.max(0, deferFlushDepth - 1);
    if (deferFlushDepth === 0 && deferredDirty && cachedCampaigns) {
      deferredDirty = false;
      flushCacheToDisk(cachedCampaigns);
    }
  }
}

/**
 * 전체 캠페인 목록 조회
 */
export function getAllCampaigns() {
  initStore();
  const targetFile = getStorePath();
  try {
    const stat = fs.statSync(targetFile);
    if (cachedCampaigns && (deferFlushDepth > 0 || stat.mtimeMs === lastLoadedMtimeMs)) {
      return cachedCampaigns;
    }
    const content = fs.readFileSync(targetFile, 'utf-8');
    cachedCampaigns = JSON.parse(content || '[]');
    lastLoadedMtimeMs = stat.mtimeMs;
    return cachedCampaigns;
  } catch (err) {
    console.error('[CampaignStore] 읽기 실패:', err);
    return cachedCampaigns || [];
  }
}

/**
 * 특정 캠페인 상세 조회
 */
export function getCampaignById(id) {
  const campaigns = getAllCampaigns();
  return campaigns.find(c => c.id === id) || null;
}

/**
 * 새 캠페인 생성 (SurveyEngineRegistry 표준 정책 연동)
 */
export function createCampaign(data = {}) {
  const campaigns = getAllCampaigns();
  const resolvedSurveyType = data.surveyType || (data.quotaType === 'b2c' ? 'generic_b2c' : 'kstat_store');
  const desc = getSurveyEngineDescriptor(resolvedSurveyType);
  const resolvedQuotaType = data.quotaType || desc.quotaType || 'b2b';
  const defaultSurveyUrl = desc.defaultSurveyUrl || '';

  const loadedBp = loadDefaultBlueprintPolicy(resolvedSurveyType);
  const bpDefaultPolicy = loadedBp?.defaultPolicy || null;
  const bpRaw = loadedBp?.blueprint || null;

  const isAssoc = resolvedSurveyType === 'kstat_assoc';
  const isMetrix = resolvedSurveyType === 'metrix_panel';
  const isMetrixSeoul = resolvedSurveyType === 'metrix_seoul_panel';
  const isKona = resolvedSurveyType === 'kona_youth';
  const isHrcEnergy = resolvedSurveyType === 'hrc_energy';
  const isGlobalriLiteracy = resolvedSurveyType === 'globalri_literacy';
  const isGallupReturnFarm = resolvedSurveyType === 'gallup_return_farm';
  const isGallupAgriwork = resolvedSurveyType === 'gallup_agriwork';
  const isKmacKbpi = resolvedSurveyType === 'kmac_kbpi';
  const isRelimForestry = resolvedSurveyType === 'relim_forestry';
  const isEnergyTransportPrivate = resolvedSurveyType === 'energy_transport_private';
  const isEnergyTransportCommercial = resolvedSurveyType === 'energy_transport_commercial';
  const isDaanalUnfairTrade = resolvedSurveyType === 'daanal_unfair_trade';
  const isPublicLangVulnerable = resolvedSurveyType === 'public_lang_vulnerable';
  const isMetrixDisability = resolvedSurveyType === 'metrix_disability';
  const isDigitalLiteracy6699 = resolvedSurveyType === 'digital_literacy_6699';
  const isNuacPeaceInterview = resolvedSurveyType === 'nuac_peace_interview';

  const fallbackAssocPolicy = bpDefaultPolicy || {
    preserveExistingInputs: true,
    skipCompletedSlots: true,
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
  };

  const mergedGlobalriPolicy = isGlobalriLiteracy
    ? {
        ...(bpDefaultPolicy || {}),
        ...(data.globalriPolicy || {}),
        ...(data.globalriLiteracyPolicy || {})
      }
    : null;

  const newCampaign = {
    id: data.id || ('camp_' + Date.now()),
    title: data.title || desc.defaultTitle || '새로운 설문조사 캠페인',
    description: data.description || '',
    quotaType: resolvedQuotaType,
    surveyType: resolvedSurveyType,
    status: 'ready',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    quotaConfig: data.quotaConfig || {
      b2bKeyword: '소프트웨어',
      targetCount: 1,
      selectedFields: ['companyName', 'bizNumber', 'ceoName', 'address', 'industry']
    },
    quotaDatabase: data.quotaDatabase || [],
    guidelineConfig: data.guidelineConfig ? {
      surveyUrl: defaultSurveyUrl,
      topic: '',
      positiveRatio: 70,
      neutralRatio: 20,
      negativeRatio: 10,
      textGuidelines: '',
      iterations: 1,
      headless: true,
      ...data.guidelineConfig,
      ...(data.guidelineConfig.surveyUrl ? { surveyUrl: data.guidelineConfig.surveyUrl } : { surveyUrl: defaultSurveyUrl })
    } : {
      surveyUrl: defaultSurveyUrl,
      topic: '',
      positiveRatio: 70,
      neutralRatio: 20,
      negativeRatio: 10,
      textGuidelines: '',
      iterations: 1,
      headless: true
    },
    results: [],
    ...(data.kstatLoginId ? { kstatLoginId: data.kstatLoginId } : {}),
    ...(data.kstatLoginPw ? { kstatLoginPw: data.kstatLoginPw } : {}),
    ...(data.kstatListUrl ? { kstatListUrl: data.kstatListUrl } : {}),
    ...(data.snum ? { snum: data.snum } : {}),
    ...(data.accounts ? { accounts: data.accounts } : {}),
    ...(data.sparePhones ? { sparePhones: data.sparePhones } : {}),
    ...(data.masterBaseline ? { masterBaseline: data.masterBaseline } : {}),
    ...(isMetrixSeoul ? {
      accountKeys: data.accountKeys || ['2010', '2016'],
      googleSheetUrl: data.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1-Zh2ERZGkeetwdg_oNlfPBfuVMOAGBL1-J8nYnjURTs/edit?gid=506086780#gid=506086780',
      quotaSourceFile: data.quotaSourceFile || 'quota_metrix_seoul_panel_163.json',
      surveyBlueprintPolicy: {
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
        O1: '1',
        ...(data.surveyBlueprintPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isAssoc ? {
      assocPolicy: {
        ...fallbackAssocPolicy,
        ...(data.assocPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isMetrix ? {
      ...(data.googleSheetUrl ? { googleSheetUrl: data.googleSheetUrl } : {}),
      ...(data.quotaSourceFile ? { quotaSourceFile: data.quotaSourceFile } : {}),
      metrixPolicy: {
        ...(bpDefaultPolicy || {}),
        ...(data.metrixPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isKona ? {
      konaPolicy: {
        preserveExistingInputs: true,
        ...(bpDefaultPolicy || {}),
        ...(data.konaPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isHrcEnergy ? {
      loginId: data.loginId || '',
      loginPw: data.loginPw || data.loginId || '',
      surveyorName: data.surveyorName || '',
      ...(data.energySector ? { energySector: data.energySector } : {}),
      quotaSourceFile: data.quotaSourceFile || '',
      hrcEnergyPolicy: {
        ...(bpDefaultPolicy || {}),
        ...(data.hrcEnergyPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isGlobalriLiteracy ? {
      loginId: data.loginId || '',
      loginPw: data.loginPw || '',
      surveyorName: data.surveyorName || '',
      projectCode: data.projectCode || 'GR20260618-1-001-02',
      quotaSourceFile: data.quotaSourceFile || 'quota_globalri_adult_literacy_7791.json',
      // 양쪽 키 모두 호환 유지 (`globalriLiteracyPolicy` + `globalriPolicy`)
      globalriLiteracyPolicy: mergedGlobalriPolicy,
      globalriPolicy: mergedGlobalriPolicy,
      ageGroupBaselines: data.ageGroupBaselines || bpRaw?.defaultAgeGroupBaselines || bpDefaultPolicy?.ageGroups || {},
      hasMasterBlueprint: true
    } : {}),
    ...(isGallupReturnFarm ? {
      loginId: data.loginId || '',
      surveyorName: data.surveyorName || '',
      googleSheetUrl: data.googleSheetUrl || '',
      quotaSourceFile: data.quotaSourceFile || 'quota_gallup_20263603_hongcheon.json',
      gallupReturnFarmPolicy: {
        stopBeforeFinalSubmit: true,
        preserveExistingInputs: true,
        ...(data.gallupReturnFarmPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isGallupAgriwork ? {
      loginId: data.loginId || '',
      surveyorName: data.surveyorName || '',
      googleSheetUrl: data.googleSheetUrl || '',
      quotaSourceFile: data.quotaSourceFile || 'quota_gallup_agriwork_2025.json',
      gallupAgriworkPolicy: {
        preserveExistingInputs: true,
        preserveExistingSignatures: true,
        skipCompletedSlots: true,
        defaultBlankWorkerType: '3',
        submitComplete: false,
        safetyGuard: true,
        shortageMode: 'none',
        tabletNo: '',
        ...(bpDefaultPolicy || {}),
        ...(data.gallupAgriworkPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isKmacKbpi ? {
      loginId: data.loginId || '',
      loginPw: data.loginPw || '',
      surveyorName: data.surveyorName || '',
      googleSheetUrl: data.googleSheetUrl || '',
      quotaSourceFile: data.quotaSourceFile || `quota_kmac_kbpi_${String(data.loginId || '5911000005645').trim()}.json`,
      kbpiPolicy: {
        pilotStopAtStep: 'FINAL_WAIT',
        stopBeforeComplete: true,
        autoSyncGoogleSheet: true,
        ...(data.kbpiPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isRelimForestry ? {
      loginId: data.loginId || '',
      loginPw: data.loginPw || '',
      surveyorName: data.surveyorName || '',
      googleSheetUrl: data.googleSheetUrl || '',
      quotaSourceFile: data.quotaSourceFile || 'quota_relim_forestry_2009.json',
      relimForestryPolicy: {
        stopBeforeFinalSubmit: true,
        haltOnUnhandledSubjective: true,
        autoSyncGoogleSheet: true,
        ksic100PercentCodes: ['46101', '46104'],
        subjectiveMaxChars: 10,
        ...(bpDefaultPolicy || {}),
        ...(data.relimForestryPolicy || data.surveyBlueprintPolicy || {})
      },
      surveyBlueprintPolicy: {
        stopBeforeFinalSubmit: true,
        haltOnUnhandledSubjective: true,
        autoSyncGoogleSheet: true,
        ksic100PercentCodes: ['46101', '46104'],
        subjectiveMaxChars: 10,
        ...(bpDefaultPolicy || {}),
        ...(data.relimForestryPolicy || data.surveyBlueprintPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isEnergyTransportPrivate ? {
      loginId: data.loginId || 'A105',
      loginPw: data.loginPw || data.loginId || 'A105',
      surveyorName: data.surveyorName || (data.loginId === 'A101' ? '강영미' : '김정례'),
      quotaSourceFile: data.quotaSourceFile || `quota_energy_transport_private_${String(data.loginId || 'a105').toLowerCase()}.json`,
      energyTransportPolicy: {
        stopBeforeComplete: true,
        loginId: data.loginId || 'A105',
        loginPw: data.loginPw || data.loginId || 'A105',
        ownershipStrategy: 'auto_realistic',
        energyBalanceGuard: 'strict_5way',
        feltEffRatioPct: 88,
        tripKnowRatePct: 30,
        ...(bpDefaultPolicy || {}),
        ...(data.energyTransportPolicy || data.surveyBlueprintPolicy || {})
      },
      surveyBlueprintPolicy: {
        stopBeforeComplete: true,
        loginId: data.loginId || 'A105',
        loginPw: data.loginPw || data.loginId || 'A105',
        ownershipStrategy: 'auto_realistic',
        energyBalanceGuard: 'strict_5way',
        feltEffRatioPct: 88,
        tripKnowRatePct: 30,
        ...(bpDefaultPolicy || {}),
        ...(data.energyTransportPolicy || data.surveyBlueprintPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isEnergyTransportCommercial ? {
      loginId: data.loginId || 'A105',
      loginPw: data.loginPw || data.loginId || 'A105',
      surveyorName: data.surveyorName || (data.loginId === 'A101' ? '강영미' : '김정례'),
      quotaSourceFile: data.quotaSourceFile || `quota_energy_transport_commercial_${String(data.loginId || 'a105').toLowerCase()}.json`,
      energyTransportCommercialPolicy: {
        stopBeforeComplete: true,
        loginId: data.loginId || 'A105',
        loginPw: data.loginPw || data.loginId || 'A105',
        taxiEvSharePct: 25,
        kmScalePct: 100,
        effScalePct: 100,
        e1DefaultPolicy: 'AUTO',
        e3PrimaryPair: '5,6',
        e4FreightPolicy: '1',
        e5HydrogenPolicy: '1',
        e6TaxiTechPolicy: '2',
        e7TireGradePolicy: '3',
        ...(bpDefaultPolicy || {}),
        ...(data.energyTransportCommercialPolicy || data.surveyBlueprintPolicy || {})
      },
      surveyBlueprintPolicy: {
        stopBeforeComplete: true,
        loginId: data.loginId || 'A105',
        loginPw: data.loginPw || data.loginId || 'A105',
        taxiEvSharePct: 25,
        kmScalePct: 100,
        effScalePct: 100,
        e1DefaultPolicy: 'AUTO',
        e3PrimaryPair: '5,6',
        e4FreightPolicy: '1',
        e5HydrogenPolicy: '1',
        e6TaxiTechPolicy: '2',
        e7TireGradePolicy: '3',
        ...(bpDefaultPolicy || {}),
        ...(data.energyTransportCommercialPolicy || data.surveyBlueprintPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isDaanalUnfairTrade ? {
      loginId: data.loginId || '강영미',
      loginPw: data.loginPw || (data.loginId === '김정례' ? '3995' : '5254'),
      surveyorName: data.surveyorName || data.loginId || '강영미',
      quotaSourceFile: data.quotaSourceFile || (data.loginId === '김정례'
        ? 'quota_daanal_unfair_trade_2026_kim_85.json'
        : 'quota_daanal_unfair_trade_2026_kang_88.json'),
      googleSheetUrl: data.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1DtTHioh2Rf3EqeF8-6cwn9JlAhvbONOaD4DJYPg8hv8/edit',
      daanalUnfairPolicy: {
        stopBeforeComplete: false,
        targetDurationSec: 300,
        subjectiveMaxChars: 15,
        autoExcludeQuotaOverflow: true,
        loginId: data.loginId || '강영미',
        loginPw: data.loginPw || (data.loginId === '김정례' ? '3995' : '5254'),
        ...(bpDefaultPolicy || {}),
        ...(data.daanalUnfairPolicy || data.surveyBlueprintPolicy || {})
      },
      surveyBlueprintPolicy: {
        stopBeforeComplete: false,
        targetDurationSec: 300,
        subjectiveMaxChars: 15,
        autoExcludeQuotaOverflow: true,
        loginId: data.loginId || '강영미',
        loginPw: data.loginPw || (data.loginId === '김정례' ? '3995' : '5254'),
        ...(bpDefaultPolicy || {}),
        ...(data.daanalUnfairPolicy || data.surveyBlueprintPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isPublicLangVulnerable ? {
      loginId: String(data.loginId || '6211'),
      loginPw: String(data.loginPw || data.loginId || '6211'),
      surveyorName: data.surveyorName || `면접원 ${data.loginId || '6211'}`,
      quotaSourceFile: data.quotaSourceFile || `quota_public_lang_${String(data.loginId || '6211').trim()}.json`,
      googleSheetUrl: data.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1AcXumeK-z_ThDoECknCrpN-x9OYuXVdoCVquArCojhM/edit',
      publicLangPolicy: {
        stopBeforeComplete: true,
        pacingMode: 'human',
        targetDurationMinSec: 310,
        targetDurationMaxSec: 410,
        interSurveyDelayMinSec: 60,
        interSurveyDelayMaxSec: 120,
        dq5Skip: false,
        loginId: String(data.loginId || '6211'),
        ...(bpDefaultPolicy || {}),
        ...(data.publicLangPolicy || data.surveyBlueprintPolicy || {})
      },
      surveyBlueprintPolicy: {
        stopBeforeComplete: true,
        pacingMode: 'human',
        targetDurationMinSec: 310,
        targetDurationMaxSec: 410,
        interSurveyDelayMinSec: 60,
        interSurveyDelayMaxSec: 120,
        dq5Skip: false,
        loginId: String(data.loginId || '6211'),
        ...(bpDefaultPolicy || {}),
        ...(data.publicLangPolicy || data.surveyBlueprintPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isMetrixDisability ? {
      quotaSourceFile: data.quotaSourceFile || 'quota_metrix_disability_disaster_2026_all_44.json',
      googleSheetUrl: data.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Yn6o4EDXNiPTGvBDJ9nh5X6t7Qm3U9F36vza-sgaRPI/edit',
      disabilityPolicy: {
        stopBeforeComplete: true,
        pacingMode: 'human',
        targetDurationMinSec: 135,
        targetDurationMaxSec: 175,
        interSurveyDelayMinSec: 15,
        interSurveyDelayMaxSec: 35,
        ...(bpDefaultPolicy || {}),
        ...(data.disabilityPolicy || data.surveyBlueprintPolicy || {})
      },
      surveyBlueprintPolicy: {
        stopBeforeComplete: true,
        pacingMode: 'human',
        targetDurationMinSec: 135,
        targetDurationMaxSec: 175,
        interSurveyDelayMinSec: 15,
        interSurveyDelayMaxSec: 35,
        ...(bpDefaultPolicy || {}),
        ...(data.disabilityPolicy || data.surveyBlueprintPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isDigitalLiteracy6699 ? {
      quotaSourceFile: data.quotaSourceFile || 'quota_digital_literacy_6699_all_40.json',
      googleSheetUrl: data.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1ksmxxuIlNGmBh90i5_agX5N1xOWOzFR40dEidWiuthM/edit',
      digitalLiteracyPolicy: {
        stopBeforeComplete: true,
        pacingMode: 'human',
        targetDurationMinSec: 420,
        targetDurationMaxSec: 600,
        interSurveyDelayMinSec: 12,
        interSurveyDelayMaxSec: 25,
        qqChoice: 2,
        allowScenarioSkip: true,
        ...(bpDefaultPolicy || {}),
        ...(data.digitalLiteracyPolicy || data.surveyBlueprintPolicy || {})
      },
      surveyBlueprintPolicy: {
        stopBeforeComplete: true,
        pacingMode: 'human',
        targetDurationMinSec: 420,
        targetDurationMaxSec: 600,
        interSurveyDelayMinSec: 12,
        interSurveyDelayMaxSec: 25,
        qqChoice: 2,
        allowScenarioSkip: true,
        ...(bpDefaultPolicy || {}),
        ...(data.digitalLiteracyPolicy || data.surveyBlueprintPolicy || {})
      },
      hasMasterBlueprint: true
    } : {}),
    ...(isNuacPeaceInterview ? {
      quotaSourceFile: data.quotaSourceFile || 'quota_nuac_peace_interview_50.json',
      googleSheetUrl: data.googleSheetUrl !== undefined ? data.googleSheetUrl : 'https://docs.google.com/spreadsheets/d/1lzdEV1vurjaOq25simHguvJ8wDKyB0VZQak1F32uCx8/edit?gid=977682730#gid=977682730',
      nuacPeacePolicy: {
        stopBeforeComplete: false,
        privacyConsent: '예',
        interSurveyDelayMinSec: 1,
        interSurveyDelayMaxSec: 2,
        advisorRegion: '서울',
        advisorCouncil: '강북구',
        advisorName: '변현주',
        ...(bpDefaultPolicy || {}),
        ...(data.nuacPeacePolicy || data.surveyBlueprintPolicy || {})
      },
      surveyBlueprintPolicy: {
        stopBeforeComplete: false,
        privacyConsent: '예',
        interSurveyDelayMinSec: 1,
        interSurveyDelayMaxSec: 2,
        advisorRegion: '서울',
        advisorCouncil: '강북구',
        advisorName: '변현주',
        ...(bpDefaultPolicy || {}),
        ...(data.nuacPeacePolicy || data.surveyBlueprintPolicy || {})
      },
      hasMasterBlueprint: true
    } : {})
  };

  campaigns.unshift(newCampaign);
  flushCacheToDisk(campaigns);
  if (Array.isArray(newCampaign.quotaDatabase) && newCampaign.quotaDatabase.length > 0) {
    safeAutoIngestQuotaRows(newCampaign.quotaDatabase, newCampaign.title);
  }
  return newCampaign;
}

/**
 * 캠페인 정보 업데이트 (id 불변성 보호 포함)
 */
export function updateCampaign(id, updateData = {}) {
  const campaigns = getAllCampaigns();
  const index = campaigns.findIndex(c => c.id === id);
  if (index === -1) return null;

  const prev = campaigns[index];
  const nowIso = new Date().toISOString();
  let completedAt = prev.completedAt;
  if (updateData.completedAt !== undefined) {
    completedAt = updateData.completedAt;
  } else if (updateData.status === 'completed' && prev.status !== 'completed') {
    completedAt = nowIso;
  }

  // 외부 API 요청(PUT)에 의한 캠페인 ID 변조 방지
  const { id: _ignoredId, ...safeUpdateData } = updateData || {};

  campaigns[index] = {
    ...prev,
    ...safeUpdateData,
    id: prev.id,
    ...(completedAt ? { completedAt } : {}),
    updatedAt: nowIso
  };

  flushCacheToDisk(campaigns);
  if (Array.isArray(safeUpdateData.quotaDatabase) && safeUpdateData.quotaDatabase.length > 0) {
    safeAutoIngestQuotaRows(safeUpdateData.quotaDatabase, campaigns[index].title);
  }
  return campaigns[index];
}

/**
 * 최신 저장소 상태 위에서 안전하게 캠페인 부분 변이(Mutate) 수행
 */
export function mutateCampaign(id, mutatorFn) {
  const campaigns = getAllCampaigns();
  const index = campaigns.findIndex(c => c.id === id);
  if (index === -1) return null;

  const current = campaigns[index];
  const maybeNext = mutatorFn(current);
  const resolved = (maybeNext && typeof maybeNext === 'object') ? maybeNext : current;
  resolved.id = current.id;
  resolved.updatedAt = new Date().toISOString();
  if (resolved.status === 'completed' && !resolved.completedAt) {
    resolved.completedAt = resolved.updatedAt;
  }
  campaigns[index] = resolved;
  flushCacheToDisk(campaigns);
  if (Array.isArray(resolved.quotaDatabase) && resolved.quotaDatabase.length > 0) {
    safeAutoIngestQuotaRows(resolved.quotaDatabase, resolved.title);
  }
  return campaigns[index];
}

function getStableQuotaIdentity(item) {
  if (!item || typeof item !== 'object') return '';
  const scope = String(item.surveyorId || item.accountKey || item.loginId || '').trim();
  const uid = String(item.uid ?? item.memberUid ?? item.finalId ?? item.listId ?? item.resid ?? item.ranId ?? '').trim();
  if (uid) return `${scope}::uid::${uid}`;
  const seq = item.seq ?? item.index;
  if (seq != null) return `${scope}::seq::${seq}`;
  return '';
}

/**
 * 장시간 배치 실행 중 다른 행의 사용자 편집/동기화 내역을 절대 덮어쓰지 않고
 * 지정된 단일 쿼터 행(targetRefOrPredicate)만 최신 DB 위에서 원자적으로 패치합니다.
 */
export function mutateCampaignQuotaItem(id, targetRefOrPredicate, itemPatchOrFn, campaignMetaPatch = {}) {
  const campaigns = getAllCampaigns();
  const index = campaigns.findIndex(c => c.id === id);
  if (index === -1) return null;

  const current = campaigns[index];
  const list = Array.isArray(current.quotaDatabase) ? current.quotaDatabase : [];

  let rowIdx = -1;
  if (typeof targetRefOrPredicate === 'function') {
    rowIdx = list.findIndex(targetRefOrPredicate);
  } else if (typeof targetRefOrPredicate === 'number') {
    rowIdx = list.findIndex(row => Number(row?.index ?? row?.seq) === targetRefOrPredicate);
    if (rowIdx === -1 && targetRefOrPredicate >= 0 && targetRefOrPredicate < list.length) {
      rowIdx = targetRefOrPredicate;
    }
  } else if (targetRefOrPredicate && typeof targetRefOrPredicate === 'object') {
    rowIdx = list.indexOf(targetRefOrPredicate);
    if (rowIdx === -1) {
      const targetKey = getStableQuotaIdentity(targetRefOrPredicate);
      if (targetKey) {
        rowIdx = list.findIndex(row => getStableQuotaIdentity(row) === targetKey);
      }
    }
    if (rowIdx === -1) {
      const targetSeq = targetRefOrPredicate.index ?? targetRefOrPredicate.seq;
      if (targetSeq != null) {
        const targetSeqNum = Number(targetSeq);
        const targetScope = String(targetRefOrPredicate.surveyorId || targetRefOrPredicate.accountKey || targetRefOrPredicate.loginId || targetRefOrPredicate.accountId || '').trim();
        rowIdx = list.findIndex(row => {
          const rowSeq = Number(row?.index ?? row?.seq);
          if (rowSeq !== targetSeqNum) return false;
          if (!targetScope) return true;
          const rowScope = String(row?.surveyorId || row?.accountKey || row?.loginId || row?.accountId || '').trim();
          return !rowScope || rowScope === targetScope;
        });
      }
    }
  }

  let updatedItem = null;
  if (rowIdx >= 0 && rowIdx < list.length) {
    const prevItem = list[rowIdx];
    if (typeof itemPatchOrFn === 'function') {
      const res = itemPatchOrFn(prevItem, rowIdx);
      updatedItem = (res && typeof res === 'object') ? res : prevItem;
    } else if (itemPatchOrFn && typeof itemPatchOrFn === 'object') {
      updatedItem = { ...prevItem, ...itemPatchOrFn };
    } else {
      updatedItem = prevItem;
    }
    list[rowIdx] = updatedItem;
  }

  const nowIso = new Date().toISOString();
  const { id: _ignoredId, quotaDatabase: _ignoredDb, ...safeMeta } = campaignMetaPatch || {};
  let completedAt = current.completedAt;
  if (safeMeta.status === 'completed' && current.status !== 'completed') {
    completedAt = nowIso;
  }

  campaigns[index] = {
    ...current,
    ...safeMeta,
    quotaDatabase: list,
    ...(completedAt ? { completedAt } : {}),
    updatedAt: nowIso
  };

  flushCacheToDisk(campaigns);
  if (updatedItem) {
    safeAutoIngestQuotaRows([updatedItem], campaigns[index].title);
  }
  return {
    campaign: campaigns[index],
    rowIndex: rowIdx,
    item: updatedItem
  };
}

/**
 * 캠페인 삭제
 */
export function deleteCampaign(id) {
  const campaigns = getAllCampaigns();
  const filtered = campaigns.filter(c => c.id !== id);
  flushCacheToDisk(filtered);
  return true;
}
