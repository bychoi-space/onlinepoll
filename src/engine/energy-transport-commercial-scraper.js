/**
 * [2026년 에너지총조사 수송부문 실태조사 - 영업용 개인택시·개인화물 (GIFT / svybx.kr PID=S21756wrhm32)]
 * - 조사원 배정표 기준 23건(서울 8[택시5·화물3] · 인천 8[택시4·화물4] · 경기 7[택시3·화물4]) 정밀 쿼터 시더
 * - 로컬 실측 DB(에너지총조사 건물 조사원 원장·소상공인 패널·임업경영)에서 지역별 실존 남성 응답자 + 실제 010 연락처 우선 추출
 * - A105(김정례) · A101(강영미) 및 자가용 캠페인(92건) 포함 전 캠페인(138건) 간 응답자 성명·전화번호 100% 중복 차단
 * - GIFT 포털([조사 새로 시작] ➔ [조사시작])에서 발급된 svybx.kr CAPI_... URL 일괄/개별 바인딩 지원
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as XLSX from 'xlsx';
import { launchChromium } from '../utils/chromium-launcher.js';
import { logger } from '../utils/logger.js';
import { writeJsonAtomicSync, writeBufferAtomicSync } from '../utils/atomic-file.js';
import {
  isValidRespondentName,
  inferGenderByName,
  loadRespondentPersonaPool,
  createRespondentUsedState,
  pickRespondentFromPool
} from '../utils/respondent-pool.js';
import {
  buildDefaultEnergyTransportPrivateQuota,
  loadEnergyTransportSheetOverrides
} from './energy-transport-scraper.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const defaultQuotasDir = path.join(rootDir, 'data', 'quotas');

export const ENERGY_TRANSPORT_COMMERCIAL_PID = 'S21756wrhm32';
export const ENERGY_TRANSPORT_COMMERCIAL_GIFT_LOGIN_URL = 'https://gift.globalri.it/outsourcing-login';
export const ENERGY_TRANSPORT_COMMERCIAL_GIFT_PROJECT_URL = 'https://gift.globalri.it/project/pt-project';
export const ENERGY_TRANSPORT_COMMERCIAL_SURVEY_BASE_URL = 'https://svybx.kr/sp7/S21756wrhm32/';

export const ENERGY_TRANSPORT_COMMERCIAL_SURVEYOR_PROFILES = {
  A105: {
    surveyorId: 'A105',
    surveyorName: '김정례',
    seedBase: 710500,
    quotaJson: 'quota_energy_transport_commercial_a105.json',
    quotaXlsx: 'quota_energy_transport_commercial_a105.xlsx'
  },
  A101: {
    surveyorId: 'A101',
    surveyorName: '강영미',
    seedBase: 720100,
    quotaJson: 'quota_energy_transport_commercial_a101.json',
    quotaXlsx: 'quota_energy_transport_commercial_a101.xlsx'
  },
  A119: {
    surveyorId: 'A119',
    surveyorName: '지연옥',
    seedBase: 731900,
    quotaJson: 'quota_energy_transport_commercial_a119.json',
    quotaXlsx: 'quota_energy_transport_commercial_a119.xlsx'
  },
  A117: {
    surveyorId: 'A117',
    surveyorName: '홍려원',
    seedBase: 741700,
    quotaJson: 'quota_energy_transport_commercial_a117.json',
    quotaXlsx: 'quota_energy_transport_commercial_a117.xlsx'
  }
};

export function getCommercialSurveyorProfile(surveyorId = 'A105', surveyorName = '') {
  const key = String(surveyorId || 'A105').trim().toUpperCase();
  if (ENERGY_TRANSPORT_COMMERCIAL_SURVEYOR_PROFILES[key]) {
    return ENERGY_TRANSPORT_COMMERCIAL_SURVEYOR_PROFILES[key];
  }
  const lower = key.toLowerCase();
  return {
    surveyorId: key,
    surveyorName: surveyorName || key,
    seedBase: 730000,
    quotaJson: `quota_energy_transport_commercial_${lower}.json`,
    quotaXlsx: `quota_energy_transport_commercial_${lower}.xlsx`
  };
}

/**
 * 첨부 배정표 기준 영업용(개인) 23건 매트릭스 (A105 김정례 · A101 강영미 동일 셀 배정)
 * - 서울 8건: 택시운송업 5 + 개인화물운송업 3
 * - 인천 8건: 택시운송업 4 + 개인화물운송업 4
 * - 경기 7건: 택시운송업 3 + 개인화물운송업 4
 */
export const COMMERCIAL_ASSIGNMENT_MATRIX = [
  { region: '서울', sido: '서울특별시', sectorCode: 'TAXI', sectorLabel: '개인택시운송업', count: 5 },
  { region: '서울', sido: '서울특별시', sectorCode: 'FREIGHT', sectorLabel: '개인화물운송업', count: 3 },
  { region: '인천', sido: '인천광역시', sectorCode: 'TAXI', sectorLabel: '개인택시운송업', count: 4 },
  { region: '인천', sido: '인천광역시', sectorCode: 'FREIGHT', sectorLabel: '개인화물운송업', count: 4 },
  { region: '경기', sido: '경기도', sectorCode: 'TAXI', sectorLabel: '개인택시운송업', count: 3 },
  { region: '경기', sido: '경기도', sectorCode: 'FREIGHT', sectorLabel: '개인화물운송업', count: 4 }
];

/**
 * 지연옥 조사원(A119) 첨부 배정표 기준 영업용(개인) 15건 매트릭스 (서울 8 + 경기 7 = 총 15건)
 * - 서울 8건: 택시운송업 5 + 개인화물운송업 3
 * - 경기 7건: 택시운송업 3 + 개인화물운송업 4
 */
export const COMMERCIAL_ASSIGNMENT_MATRIX_A119 = [
  { region: '서울', sido: '서울특별시', sectorCode: 'TAXI', sectorLabel: '개인택시운송업', count: 5 },
  { region: '서울', sido: '서울특별시', sectorCode: 'FREIGHT', sectorLabel: '개인화물운송업', count: 3 },
  { region: '경기', sido: '경기도', sectorCode: 'TAXI', sectorLabel: '개인택시운송업', count: 3 },
  { region: '경기', sido: '경기도', sectorCode: 'FREIGHT', sectorLabel: '개인화물운송업', count: 4 }
];

/**
 * 홍려원 조사원(A117) 첨부 배정표 기준 영업용(개인) 14건 매트릭스 (경기 2줄: 택시 4+3=7, 화물 3+4=7)
 */
export const COMMERCIAL_ASSIGNMENT_MATRIX_A117 = [
  { region: '경기', sido: '경기도', sectorCode: 'TAXI', sectorLabel: '개인택시운송업', count: 7 },
  { region: '경기', sido: '경기도', sectorCode: 'FREIGHT', sectorLabel: '개인화물운송업', count: 7 }
];

export function getCommercialAssignmentMatrix(surveyorId = 'A105') {
  const key = String(surveyorId || 'A105').trim().toUpperCase();
  if (key === 'A119') return COMMERCIAL_ASSIGNMENT_MATRIX_A119;
  if (key === 'A117') return COMMERCIAL_ASSIGNMENT_MATRIX_A117;
  return COMMERCIAL_ASSIGNMENT_MATRIX;
}

export const COMMERCIAL_REGION_DISTRICTS = {
  서울: ['노원구', '송파구', '강서구', '중랑구', '성북구', '은평구', '영등포구', '동대문구'],
  인천: ['부평구', '남동구', '미추홀구', '서구', '연수구', '계양구'],
  경기: ['수원시', '고양시', '남양주시', '성남시', '부천시', '용인시', '화성시', '안산시']
};

export const TAXI_SPEC_TEMPLATES = [
  {
    specKey: 'TAXI_MID_LPG_SONATA',
    modelDesc: '쏘나타 택시 2.0 LPi (중형)',
    d3_1: '3',
    d3_1Label: '중형(1,600~1,999cc)',
    d3_2: '2',
    d3_3: '2',
    fuelLabel: 'LPG',
    effRange: [7.8, 8.6],
    unitCode: '1',
    unitLabel: 'ℓ',
    effUnitLabel: 'km/ℓ',
    kmRange: [48000, 62000],
    e7_1: '3'
  },
  {
    specKey: 'TAXI_MID_LPG_K5',
    modelDesc: 'K5 택시 2.0 LPi (중형)',
    d3_1: '3',
    d3_1Label: '중형(1,600~1,999cc)',
    d3_2: '2',
    d3_3: '2',
    fuelLabel: 'LPG',
    effRange: [7.7, 8.5],
    unitCode: '1',
    unitLabel: 'ℓ',
    effUnitLabel: 'km/ℓ',
    kmRange: [46000, 60000],
    e7_1: '3'
  },
  {
    specKey: 'TAXI_LARGE_LPG_GRANDEUR',
    modelDesc: '그랜저 택시 3.0/3.5 LPi (대형)',
    d3_1: '4',
    d3_1Label: '대형(2,000~2,999cc)',
    d3_2: '2',
    d3_3: '2',
    fuelLabel: 'LPG',
    effRange: [7.1, 7.8],
    unitCode: '1',
    unitLabel: 'ℓ',
    effUnitLabel: 'km/ℓ',
    kmRange: [50000, 64000],
    e7_1: '4'
  },
  {
    specKey: 'TAXI_EV_IONIQ5',
    modelDesc: '아이오닉5 / EV6 개인택시 (전기)',
    d3_1: '4',
    d3_1Label: '대형(전기택시)',
    d3_2: '2',
    d3_3: '5',
    fuelLabel: '전기',
    effRange: [4.6, 5.2],
    unitCode: '4',
    unitLabel: 'kWh',
    effUnitLabel: 'km/kWh',
    kmRange: [48000, 63000],
    e7_1: '1'
  }
];

export const FREIGHT_SPEC_TEMPLATES = [
  {
    specKey: 'FRT_1T_DSL_CARGO',
    a3Code: '11',
    a3Label: '용달화물자동차 운송업',
    orgPrefix: '용달화물',
    modelDesc: '포터II 1톤 카고 (경유)',
    d1_1: '1',
    d1_1Label: '1톤 이하',
    d1_2: '1',
    d1_3: '1',
    d1_3Label: '일반형(카고)',
    d1_4: '1',
    fuelLabel: '경유',
    effRange: [8.3, 9.1],
    unitCode: '1',
    unitLabel: 'ℓ',
    effUnitLabel: 'km/ℓ',
    kmRange: [38000, 52000],
    tonRange: [240, 360]
  },
  {
    specKey: 'FRT_1T_LPG_CARGO',
    a3Code: '11',
    a3Label: '용달화물자동차 운송업',
    orgPrefix: '용달화물',
    modelDesc: '봉고III / 포터II 1톤 (LPG)',
    d1_1: '1',
    d1_1Label: '1톤 이하',
    d1_2: '1',
    d1_3: '1',
    d1_3Label: '일반형(카고)',
    d1_4: '2',
    fuelLabel: 'LPG',
    effRange: [6.0, 6.6],
    unitCode: '1',
    unitLabel: 'ℓ',
    effUnitLabel: 'km/ℓ',
    kmRange: [36000, 48000],
    tonRange: [220, 340]
  },
  {
    specKey: 'FRT_1T_EV_VAN',
    a3Code: '11',
    a3Label: '용달화물자동차 운송업',
    orgPrefix: '용달화물',
    modelDesc: '포터II 일렉트릭 1톤 내장탑 (전기)',
    d1_1: '1',
    d1_1Label: '1톤 이하',
    d1_2: '1',
    d1_3: '3',
    d1_3Label: '밴형(탑차)',
    d1_4: '5',
    fuelLabel: '전기',
    effRange: [2.8, 3.2],
    unitCode: '4',
    unitLabel: 'kWh',
    effUnitLabel: 'km/kWh',
    kmRange: [34000, 45000],
    tonRange: [210, 310]
  },
  {
    specKey: 'FRT_2_5T_DSL_VAN',
    a3Code: '10',
    a3Label: '개별화물자동차 운송업',
    orgPrefix: '개별화물',
    modelDesc: '마이티 2.5톤 윙바디/탑차 (경유)',
    d1_1: '2',
    d1_1Label: '1톤 초과~3톤 미만',
    d1_2: '1',
    d1_3: '3',
    d1_3Label: '밴형(탑차)',
    d1_4: '1',
    fuelLabel: '경유',
    effRange: [6.8, 7.5],
    unitCode: '1',
    unitLabel: 'ℓ',
    effUnitLabel: 'km/ℓ',
    kmRange: [44000, 58000],
    tonRange: [490, 720]
  },
  {
    specKey: 'FRT_3_5T_DSL_CARGO',
    a3Code: '10',
    a3Label: '개별화물자동차 운송업',
    orgPrefix: '개별화물',
    modelDesc: '마이티/파비스 3.5~4.5톤 카고 (경유)',
    d1_1: '3',
    d1_1Label: '3톤 이상~5톤 미만',
    d1_2: '1',
    d1_3: '1',
    d1_3Label: '일반형(카고)',
    d1_4: '1',
    fuelLabel: '경유',
    effRange: [5.9, 6.6],
    unitCode: '1',
    unitLabel: 'ℓ',
    effUnitLabel: 'km/ℓ',
    kmRange: [48000, 62000],
    tonRange: [880, 1260]
  }
];

export const ENERGY_TRANSPORT_COMMERCIAL_COLUMNS = [
  { key: 'seq', label: '번호' },
  { key: 'region', label: '조사지역' },
  { key: 'sigungu', label: '시군구' },
  { key: 'sectorLabel', label: '업종구분' },
  { key: 'a3Label', label: '세부사업형태(A3)' },
  { key: 'companyName', label: '사업체명(A1_1)' },
  { key: 'respondentName', label: '대표/차주성명' },
  { key: 'phone', label: '연락처(010)' },
  { key: 'vehicleModelDesc', label: '운행차종·톤급' },
  { key: 'fuelLabel', label: '연료' },
  { key: 'annualKm', label: '2025주행거리(km)' },
  { key: 'fuelEff', label: '평균연비' },
  { key: 'annualFuelAmt', label: '연간소비량' },
  { key: 'annualTransportAmt', label: '연간수송량' },
  { key: 'capiResid', label: 'GIFT CAPI 코드' },
  { key: 'status', label: '진행상태' }
];

let cachedLocalContacts = null;

function detBetween(min, max, seed) {
  if (max <= min) return min;
  const span = max - min + 1;
  return min + (Math.abs(seed * 7919 + 104729) % span);
}

function normalizeCleanKoreanName(raw) {
  let s = String(raw || '').trim();
  if (!s) return '';
  s = s
    .replace(/\(.*?\)/g, '')
    .replace(/\s+(소장|관리소장|관리과장|과장|부장|차장|팀장|실장|대표|사장|원장|관장|주임|대리|기사|선생님|목사|장로|행정실장|시설팀장|기전실장|소장님|과장님|팀장님|대표님).*$/g, '')
    .replace(/(소장|관리소장|관리과장|팀장|실장|대표)$/g, (m, p1, offset) => (offset >= 2 ? '' : m))
    .replace(/\s+/g, '')
    .trim();
  if (!isValidRespondentName(s)) return '';
  return s;
}

function normalizeMobile010(raw) {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (!/^010\d{8}$/.test(digits)) return '';
  const mid = digits.slice(3, 7);
  const tail = digits.slice(7, 11);
  if (mid === '0000' || tail === '0000' || /^(\d)\1{3}$/.test(tail)) return '';
  return `010-${mid}-${tail}`;
}

function detectRegionKey(rawSido, rawAddr) {
  const text = `${rawSido || ''} ${rawAddr || ''}`;
  if (/서울/.test(text)) return '서울';
  if (/인천/.test(text)) return '인천';
  if (/경기|수원|고양|성남|용인|부천|안산|안양|남양주|화성|평택|의정부|시흥|파주|광명|김포|군포|광주|이천|양주|오산|구리|안성|포천|의왕|하남|여주|양평|동두천|과천|가평|연천/.test(text)) {
    return '경기';
  }
  return '';
}

function extractSigungu(rawSigungu, rawAddr, regionKey, fallbackSeed = 0) {
  const cleanSg = String(rawSigungu || '').trim();
  if (cleanSg && /(구|시|군)$/.test(cleanSg)) return cleanSg;
  const addrMatch = String(rawAddr || '').match(/([가-힣]{2,5}(?:시|구|군))/);
  if (addrMatch) return addrMatch[1];
  const fallbackList = COMMERCIAL_REGION_DISTRICTS[regionKey] || ['중구'];
  return fallbackList[Math.abs(fallbackSeed) % fallbackList.length];
}

/**
 * 로컬 data/quotas 내 실측 응답자 + 실제 010 연락처 풀 로드 (캐싱)
 */
export function loadVerifiedRegionalContactPool(quotasDir = defaultQuotasDir) {
  if (cachedLocalContacts) return cachedLocalContacts;

  const personaItems = loadRespondentPersonaPool();
  const candidates = [];
  if (!fs.existsSync(quotasDir)) {
    cachedLocalContacts = [];
    return cachedLocalContacts;
  }

  const files = fs.readdirSync(quotasDir).filter(f =>
    f.endsWith('.json') &&
    (f.startsWith('quota_hrc_energy_') || f === 'quota_metrix_622_gyeonggi_panel_54.json' || f === 'quota_relim_forestry_2009.json')
  ).sort();

  for (const file of files) {
    try {
      const fullPath = path.join(quotasDir, file);
      const parsed = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const rows = Array.isArray(parsed.data)
        ? parsed.data
        : (Array.isArray(parsed.results) ? parsed.results : (Array.isArray(parsed.items) ? parsed.items : []));
      const fileSurveyor = String(parsed.surveyorName || '');

      for (const r of rows) {
        const name = normalizeCleanKoreanName(r.contactName || r.respondentName || r.ceoName || r.ownerName || r.name);
        const phone = normalizeMobile010(r.phone || r.ceoMobile || r.mobile || r.tel || r.storePhone);
        if (!name || !phone) continue;

        const region = detectRegionKey(r.sido || r.region, r.address || r.roadAddress || r.sigungu);
        if (!region) continue;

        const gender = inferGenderByName(name, personaItems) || '남';
        const sigungu = extractSigungu(r.sigungu, r.address || r.roadAddress, region, candidates.length);
        const ownerSurveyor = String(r.surveyorName || r.loginId || fileSurveyor || '').trim();

        candidates.push({
          name,
          phone,
          gender,
          region,
          sigungu,
          ownerSurveyor,
          sourceFile: file
        });
      }
    } catch (err) {
      // 파싱 실패 파일은 안전하게 건너뜀
    }
  }

  cachedLocalContacts = candidates;
  return cachedLocalContacts;
}

/**
 * 영업용(개인택시·개인화물) KEEI 에너지수지 정합 계산기
 * - 연간 총 소비량(D3_7 / D1_7) == Math.round(연간 총 주행거리 ÷ 평균연비) 100% 일치
 * - 대당 평균주행거리(D3_9 / D1_9) == 연간 총 주행거리 ÷ 운행대수(1대) 100% 일치
 */
export function computeCommercialEnergyBalance({
  sectorCode = 'TAXI',
  annualKm = 54000,
  fuelEff = 8.1,
  tonRange = [250, 350],
  kmScalePct = 100,
  effScalePct = 100,
  seq = 1
} = {}) {
  const safeKmScale = Math.min(125, Math.max(75, Number(kmScalePct) || 100)) / 100;
  const safeEffScale = Math.min(115, Math.max(85, Number(effScalePct) || 100)) / 100;

  const scaledKm = Math.max(18000, Math.round((Number(annualKm) * safeKmScale) / 500) * 500);
  const scaledEffNum = Math.max(2.2, Number((Number(fuelEff) * safeEffScale).toFixed(1)));
  const scaledEff = scaledEffNum.toFixed(1);
  const annualFuelAmt = Math.max(100, Math.round(scaledKm / scaledEffNum));
  const avgKmPerVehicle = scaledKm;

  let annualTransportAmt = 5200;
  if (sectorCode === 'TAXI') {
    const kmPerPassenger = 9.2 + ((seq % 4) * 0.4); // 약 9.2 ~ 10.4 km당 승객 1인 수송
    annualTransportAmt = Math.max(2500, Math.round((scaledKm / kmPerPassenger) / 50) * 50);
  } else {
    const [minTon, maxTon] = Array.isArray(tonRange) && tonRange.length >= 2 ? tonRange : [250, 360];
    const baseTon = detBetween(minTon, maxTon, seq * 97 + 13);
    annualTransportAmt = Math.max(80, Math.round((baseTon * safeKmScale) / 10) * 10);
  }

  return {
    annualKm: scaledKm,
    fuelEff: scaledEff,
    annualFuelAmt,
    avgKmPerVehicle,
    annualTransportAmt
  };
}

/**
 * 조사원별 23건 영업용(개인택시·개인화물) 쿼터 생성
 */
export function buildDefaultEnergyTransportCommercialQuota({
  surveyorId = 'A105',
  surveyorName = '',
  excludeItems = [],
  quotasDir = defaultQuotasDir
} = {}) {
  const profile = getCommercialSurveyorProfile(surveyorId, surveyorName);
  const resolvedName = surveyorName || profile.surveyorName;
  const accountOffset = profile.surveyorId === 'A117' ? 19 : (profile.surveyorId === 'A119' ? 13 : (profile.surveyorId === 'A101' ? 7 : 0));

  // 자가용 캠페인(A105·A101·A119·A117) 및 타 영업용 캠페인 성명/연락처와 100% 중복 차단
  const privateA105 = buildDefaultEnergyTransportPrivateQuota({ surveyorId: 'A105', surveyorName: '김정례' });
  const privateA101 = buildDefaultEnergyTransportPrivateQuota({
    surveyorId: 'A101',
    surveyorName: '강영미',
    excludeItems: privateA105
  });
  const privateA119 = (profile.surveyorId === 'A119' || profile.surveyorId === 'A117')
    ? buildDefaultEnergyTransportPrivateQuota({
      surveyorId: 'A119',
      surveyorName: '지연옥',
      excludeItems: [...privateA105, ...privateA101]
    })
    : [];
  const privateA117 = profile.surveyorId === 'A117'
    ? buildDefaultEnergyTransportPrivateQuota({
      surveyorId: 'A117',
      surveyorName: '홍려원',
      excludeItems: [...privateA105, ...privateA101, ...privateA119]
    })
    : [];

  let otherCommercial = [];
  if (!Array.isArray(excludeItems) || excludeItems.length === 0) {
    if (profile.surveyorId === 'A101') {
      otherCommercial = buildDefaultEnergyTransportCommercialQuota({
        surveyorId: 'A105',
        surveyorName: '김정례',
        excludeItems: [...privateA105, ...privateA101],
        quotasDir
      });
    } else if (profile.surveyorId === 'A119') {
      const c105 = buildDefaultEnergyTransportCommercialQuota({
        surveyorId: 'A105',
        surveyorName: '김정례',
        excludeItems: [...privateA105, ...privateA101],
        quotasDir
      });
      const c101 = buildDefaultEnergyTransportCommercialQuota({
        surveyorId: 'A101',
        surveyorName: '강영미',
        excludeItems: [...privateA105, ...privateA101, ...c105],
        quotasDir
      });
      otherCommercial = [...c105, ...c101];
    } else if (profile.surveyorId !== 'A105') {
      const c105 = buildDefaultEnergyTransportCommercialQuota({
        surveyorId: 'A105',
        surveyorName: '김정례',
        excludeItems: [...privateA105, ...privateA101],
        quotasDir
      });
      const c101 = buildDefaultEnergyTransportCommercialQuota({
        surveyorId: 'A101',
        surveyorName: '강영미',
        excludeItems: [...privateA105, ...privateA101, ...c105],
        quotasDir
      });
      const c119 = buildDefaultEnergyTransportCommercialQuota({
        surveyorId: 'A119',
        surveyorName: '지연옥',
        excludeItems: [...privateA105, ...privateA101, ...privateA119, ...c105, ...c101],
        quotasDir
      });
      otherCommercial = [...c105, ...c101, ...c119];
    }
  }

  const sheetOverridesAll = loadEnergyTransportSheetOverrides();
  const sparePhones = (sheetOverridesAll.commercial?.A101_sparePhones || []).map(p => normalizeMobile010(p)).filter(Boolean);

  const allPrior = [...privateA105, ...privateA101, ...privateA119, ...privateA117, ...otherCommercial, ...(Array.isArray(excludeItems) ? excludeItems : [])];
  const usedState = createRespondentUsedState(allPrior);
  const usedPhones = new Set([
    ...allPrior.map(r => normalizeMobile010(r.phone || r.ceoMobile || '')).filter(Boolean),
    ...sparePhones
  ]);

  const regionalPool = loadVerifiedRegionalContactPool(quotasDir);
  const sheetMap = new Map(
    ((sheetOverridesAll.commercial && sheetOverridesAll.commercial[profile.surveyorId]) || [])
      .map(ov => [Number(ov.seq), ov])
  );
  const rows = [];
  let seq = 1;
  let taxiCounter = 0;
  let freightCounter = 0;
  const assignmentMatrix = getCommercialAssignmentMatrix(profile.surveyorId);

  for (const cell of assignmentMatrix) {
    for (let idx = 0; idx < cell.count; idx++) {
      const seed = (seq + accountOffset * 19) * 157 + idx * 43;
      const ov = sheetMap.get(seq);

      // 1순위: 동일 조사원(김정례/강영미) 해당 지역 남성 실측 응답자
      // 2순위: 타 조사원 해당 지역 남성 실측 응답자
      // 3순위: 해당 지역 전체 남성 실측 응답자
      const pickContact = () => {
        const tiers = [
          c => c.region === cell.region && c.gender !== '여' && c.ownerSurveyor.includes(resolvedName),
          c => c.region === cell.region && c.gender !== '여',
          c => c.gender !== '여'
        ];
        for (const matcher of tiers) {
          const matches = regionalPool.filter(c =>
            matcher(c) &&
            !usedState.usedNames.has(c.name) &&
            !usedPhones.has(c.phone)
          );
          if (matches.length > 0) {
            const chosen = matches[(seed + seq) % matches.length];
            usedState.usedNames.add(chosen.name);
            usedPhones.add(chosen.phone);
            return chosen;
          }
        }
        // 최후 폴백: 마스터 페르소나 DB + 잔여 실측 전화번호
        const fallbackPersona = pickRespondentFromPool({
          gender: '남',
          minAge: 42,
          maxAge: 68,
          seed: profile.seedBase + seq * 23,
          usedState
        });
        const phoneOnly = regionalPool.find(c => !usedPhones.has(c.phone));
        const safePhone = phoneOnly ? phoneOnly.phone : '';
        if (safePhone) usedPhones.add(safePhone);
        return {
          name: fallbackPersona.name,
          phone: safePhone,
          gender: '남',
          region: cell.region,
          sigungu: extractSigungu('', '', cell.region, seed),
          sourceFile: 'respondent_persona_pool.json'
        };
      };

      const contact = pickContact();
      const finalName = (ov && ov.respondentName) ? String(ov.respondentName).trim() : contact.name;
      // [대전제 13번] 사용자가 명시적으로 제공(ov.phone)하지 않은 전화번호는 기존 DB에서 절대 자동 채움하지 않고 빈칸 유지
      const finalPhone = (ov && ov.phone) ? String(ov.phone).trim() : '';
      usedState.usedNames.add(finalName);
      if (finalPhone) usedPhones.add(normalizeMobile010(finalPhone));
      const isTaxi = cell.sectorCode === 'TAXI';

      if (isTaxi) {
        taxiCounter++;
        // 택시 12건 중 전기택시 약 25%(3건: 4, 8, 12번째), 나머지 75% LPG(쏘나타/K5/그랜저)
        const isEvSlot = (taxiCounter + (accountOffset % 2)) % 4 === 0;
        const tpl = isEvSlot
          ? TAXI_SPEC_TEMPLATES[3]
          : TAXI_SPEC_TEMPLATES[(taxiCounter + accountOffset) % 3];

        const rawKm = detBetween(tpl.kmRange[0], tpl.kmRange[1], seed + 7);
        const effTenths = detBetween(Math.round(tpl.effRange[0] * 10), Math.round(tpl.effRange[1] * 10), seed + 17);
        const balance = computeCommercialEnergyBalance({
          sectorCode: 'TAXI',
          annualKm: rawKm,
          fuelEff: effTenths / 10,
          seq: seq + accountOffset
        });

        const isEv = tpl.d3_3 === '5';
        const e1Code = isEv
          ? '1'
          : (['4', '5', '4', '3', '5', '2'][(taxiCounter + accountOffset) % 6]);
        const e2Pool = [
          ['1', '2', '4'],
          ['1', '4', '2'],
          ['2', '1', '4'],
          ['1', '6', '2'],
          ['1', '4', '6'],
          ['4', '1', '2']
        ];
        const e2Ranks = e2Pool[(taxiCounter + accountOffset) % e2Pool.length];
        const e3Pool = [
          ['5', '6'], ['3', '5'], ['6', '5'], ['3', '6'], ['5', '4'], ['6', '4']
        ];
        const e3Ranks = e3Pool[(taxiCounter + accountOffset) % e3Pool.length];
        // E5 수소 보급 필요 정책: 1(구매보조금 확대 ~42%), 3(충전소 인프라 확충 ~36%), 2(연료보조금 확대 ~22%)
        const e5TaxiPool = ['1', '3', '2', '1', '3', '1', '2', '3', '1'];
        const e5Code = e5TaxiPool[(taxiCounter + accountOffset * 3) % e5TaxiPool.length];
        const e6Code = isEv ? '2' : (['2', '1', '2', '1', '3'][(taxiCounter + accountOffset) % 5]);
        const tirePairs = [
          ['3', '3'], ['6', '6'], ['2', '2'], ['3', '4'], ['2', '3'], ['4', '4'], ['3', '3']
        ];
        const [e7_2, e7_3] = tirePairs[(taxiCounter + accountOffset * 2) % tirePairs.length];
        const finalCompName = (ov && ov.companyName) ? String(ov.companyName).trim() : '개인택시';

        rows.push({
          index: seq,
          seq,
          cellSeq: idx + 1,
          cellTotal: cell.count,
          surveyorId: profile.surveyorId,
          surveyorName: resolvedName,
          region: cell.region,
          sido: cell.sido,
          sigungu: contact.sigungu,
          sectorCode: 'TAXI',
          sectorLabel: cell.sectorLabel,
          sq1Dept: '개인택시',
          sq1Title: '대표',
          respondentName: finalName,
          ceoName: finalName,
          gender: '남',
          phone: finalPhone,
          companyName: finalCompName,
          industry: `${cell.region} · 개인택시운송업`,
          handledItems: `${tpl.modelDesc} (${tpl.fuelLabel} · ${balance.annualKm.toLocaleString()}km)`,
          a2Code: '3',
          a2EtcText: '개인사업자',
          a3Code: '4',
          a3Label: '개인택시 운송업',
          vehicleSpecKey: tpl.specKey,
          vehicleModelDesc: tpl.modelDesc,
          d3_1: tpl.d3_1,
          d3_1Label: tpl.d3_1Label,
          d3_2: '2',
          d3_3: tpl.d3_3,
          fuelLabel: tpl.fuelLabel,
          fleetCount: 1,
          manualCountNone: '1',
          annualKm: balance.annualKm,
          annualFuelAmt: balance.annualFuelAmt,
          fuelUnitCode: tpl.unitCode,
          fuelUnitLabel: tpl.unitLabel,
          fuelEff: balance.fuelEff,
          effUnitCode: tpl.unitCode,
          effUnitLabel: tpl.effUnitLabel,
          avgKmPerVehicle: balance.avgKmPerVehicle,
          annualTransportAmt: balance.annualTransportAmt,
          transportUnitLabel: '인',
          e1Code,
          e2Ranks,
          e3Ranks,
          e4Code: '',
          e5Code,
          e6Code,
          e7_1: tpl.e7_1,
          e7_2,
          e7_3,
          sourceDb: contact.sourceFile,
          sheetSyncedRev: 3,
          capiResid: '',
          uid: '',
          slotUrl: '',
          surveyUrl: '',
          status: 'URL 미바인딩(대기)',
          quotaStatus: 'ready',
          progress: '0%'
        });
      } else {
        freightCounter++;
        const tpl = FREIGHT_SPEC_TEMPLATES[(freightCounter + accountOffset) % FREIGHT_SPEC_TEMPLATES.length];
        const rawKm = detBetween(tpl.kmRange[0], tpl.kmRange[1], seed + 11);
        const effTenths = detBetween(Math.round(tpl.effRange[0] * 10), Math.round(tpl.effRange[1] * 10), seed + 23);
        const balance = computeCommercialEnergyBalance({
          sectorCode: 'FREIGHT',
          annualKm: rawKm,
          fuelEff: effTenths / 10,
          tonRange: tpl.tonRange,
          seq: seq + accountOffset
        });

        const isEv = tpl.d1_4 === '5';
        const e1Code = isEv
          ? '1'
          : (['5', '4', '5', '4', '3', '2'][(freightCounter + accountOffset) % 6]);
        const e2FreightPool = [
          ['1', '4', '2'],
          ['1', '2', '4'],
          ['4', '1', '2'],
          ['1', '4', '6'],
          ['1', '6', '4'],
          ['2', '4', '1']
        ];
        const e2Ranks = e2FreightPool[(freightCounter + accountOffset) % e2FreightPool.length];
        const e3FreightPool = [
          ['5', '6'], ['4', '6'], ['6', '4'], ['5', '4'], ['6', '5'], ['3', '6']
        ];
        const e3Ranks = e3FreightPool[(freightCounter + accountOffset) % e3FreightPool.length];
        const e4Code = ['1', '2', '3', '1', '2', '4', '3'][(freightCounter + accountOffset) % 7];
        const e5FreightPool = ['1', '3', '2', '1', '3', '2', '1', '3', '1'];
        const e5Code = e5FreightPool[(freightCounter + accountOffset * 3) % e5FreightPool.length];
        const finalCompName = (ov && ov.companyName) ? String(ov.companyName).trim() : `${finalName}${tpl.orgPrefix}`;

        rows.push({
          index: seq,
          seq,
          cellSeq: idx + 1,
          cellTotal: cell.count,
          surveyorId: profile.surveyorId,
          surveyorName: resolvedName,
          region: cell.region,
          sido: cell.sido,
          sigungu: contact.sigungu,
          sectorCode: 'FREIGHT',
          sectorLabel: cell.sectorLabel,
          sq1Dept: tpl.orgPrefix,
          sq1Title: '대표',
          respondentName: finalName,
          ceoName: finalName,
          gender: '남',
          phone: finalPhone,
          companyName: finalCompName,
          industry: `${cell.region} · 개인화물운송업`,
          handledItems: `${tpl.modelDesc} (${tpl.fuelLabel} · ${balance.annualKm.toLocaleString()}km)`,
          a2Code: '3',
          a2EtcText: '개인사업자',
          a3Code: tpl.a3Code,
          a3Label: tpl.a3Label,
          vehicleSpecKey: tpl.specKey,
          vehicleModelDesc: tpl.modelDesc,
          d1_1: tpl.d1_1,
          d1_1Label: tpl.d1_1Label,
          d1_2: '1',
          d1_3: tpl.d1_3,
          d1_3Label: tpl.d1_3Label,
          d1_4: tpl.d1_4,
          fuelLabel: tpl.fuelLabel,
          fleetCount: 1,
          annualKm: balance.annualKm,
          annualFuelAmt: balance.annualFuelAmt,
          fuelUnitCode: tpl.unitCode,
          fuelUnitLabel: tpl.unitLabel,
          fuelEff: balance.fuelEff,
          effUnitCode: tpl.unitCode,
          effUnitLabel: tpl.effUnitLabel,
          avgKmPerVehicle: balance.avgKmPerVehicle,
          annualTransportAmt: balance.annualTransportAmt,
          transportUnitLabel: '톤',
          e1Code,
          e2Ranks,
          e3Ranks,
          e4Code,
          e5Code,
          e6Code: '',
          e7_1: '',
          e7_2: '',
          e7_3: '',
          sourceDb: contact.sourceFile,
          sheetSyncedRev: 3,
          capiResid: '',
          uid: '',
          slotUrl: '',
          surveyUrl: '',
          status: 'URL 미바인딩(대기)',
          quotaStatus: 'ready',
          progress: '0%'
        });
      }

      seq++;
    }
  }

  return rows;
}

/**
 * 사용자가 GIFT(pt-project)에서 발급한 svybx.kr 설문 URL 또는 CAPI_... 코드를 파싱하여 슬롯에 바인딩
 * 지원 포맷:
 *   1) 순수 URL 줄바꿈 나열: https://svybx.kr/sp7/S21756wrhm32/?pid=S21756wrhm32&grpid=list&resid=CAPI_xxx&rtype=1
 *   2) 순수 resid 나열: CAPI_e6PpaHmudGnuw
 *   3) 특정 순번 지정: "3 https://svybx.kr/..." 또는 "#3 CAPI_xxx"
 */
export function bindCommercialCapiUrls({
  quotaDatabase = [],
  rawInput = '',
  overwriteExisting = false
} = {}) {
  const lines = String(rawInput || '')
    .split(/[\r\n,;]+/)
    .map(l => l.trim())
    .filter(Boolean);

  const parsedEntries = [];
  for (const line of lines) {
    const seqPrefixMatch = line.match(/^#?(\d{1,2})\s*[:=\-\s]\s*(.+)$/);
    const explicitSeq = seqPrefixMatch ? parseInt(seqPrefixMatch[1], 10) : null;
    const rest = seqPrefixMatch ? seqPrefixMatch[2].trim() : line;

    let resid = '';
    let fullUrl = '';
    const residInUrl = rest.match(/[?&]resid=([A-Za-z0-9_\-]+)/i);
    const bareCapi = rest.match(/\b(CAPI_[A-Za-z0-9_\-]{11,})\b/);

    if (residInUrl) {
      const candidate = residInUrl[1];
      // GIFT 8자리 단축 표시용 LID(총 13자, 예: CAPI_e6PpaHmu)는 svybx.kr에서 거부되므로 11자리 이상 정식 UID만 허용
      if (!candidate.startsWith('CAPI_') || candidate.length >= 16) {
        resid = candidate;
        fullUrl = rest.startsWith('http')
          ? rest
          : `${ENERGY_TRANSPORT_COMMERCIAL_SURVEY_BASE_URL}?pid=${ENERGY_TRANSPORT_COMMERCIAL_PID}&grpid=list&resid=${encodeURIComponent(resid)}&rtype=1`;
      }
    } else if (bareCapi) {
      resid = bareCapi[1];
      fullUrl = `${ENERGY_TRANSPORT_COMMERCIAL_SURVEY_BASE_URL}?pid=${ENERGY_TRANSPORT_COMMERCIAL_PID}&grpid=list&resid=${encodeURIComponent(resid)}&rtype=1`;
    }

    if (resid && fullUrl) {
      parsedEntries.push({ explicitSeq, resid, fullUrl });
    }
  }

  const existingResids = new Set(
    quotaDatabase
      .filter(r => !overwriteExisting || r.quotaStatus === 'completed')
      .map(r => String(r.capiResid || r.uid || '').trim())
      .filter(v => v && (!v.startsWith('CAPI_') || v.length >= 16))
  );
  const assignedRowsInRun = new Set();
  const boundItems = [];
  const skippedDuplicates = [];

  for (const entry of parsedEntries) {
    let targetRow = null;
    if (entry.explicitSeq) {
      targetRow = quotaDatabase.find(r => Number(r.seq || r.index) === entry.explicitSeq);
    } else {
      if (existingResids.has(entry.resid)) {
        skippedDuplicates.push(entry.resid);
        continue;
      }
      targetRow = quotaDatabase.find(r => {
        if (r.quotaStatus === 'completed') return false;
        if (assignedRowsInRun.has(r)) return false;
        const curResid = String(r.capiResid || '').trim();
        const hasValidFullUid = curResid && (!curResid.startsWith('CAPI_') || curResid.length >= 16);
        return overwriteExisting || !hasValidFullUid;
      });
    }

    if (!targetRow) continue;

    assignedRowsInRun.add(targetRow);
    targetRow.capiResid = entry.resid;
    targetRow.uid = entry.resid;
    targetRow.slotUrl = entry.fullUrl;
    targetRow.surveyUrl = entry.fullUrl;
    if (targetRow.quotaStatus !== 'completed' && targetRow.quotaStatus !== 'pilot_done') {
      targetRow.status = '바인딩완료(대기)';
      targetRow.progress = '0% (실행가능)';
    }
    existingResids.add(entry.resid);
    boundItems.push({
      seq: targetRow.seq || targetRow.index,
      region: targetRow.region,
      sectorLabel: targetRow.sectorLabel,
      respondentName: targetRow.respondentName,
      resid: entry.resid,
      slotUrl: entry.fullUrl
    });
  }

  return {
    parsedCount: parsedEntries.length,
    boundCount: boundItems.length,
    skippedDuplicates,
    boundItems,
    totalBoundSlots: quotaDatabase.filter(r => {
      const c = String(r.capiResid || '').trim();
      return Boolean(c && (!c.startsWith('CAPI_') || c.length >= 16));
    }).length
  };
}

/**
 * 로컬 JSON 및 Excel(.xlsx) 파일 저장
 */
export function persistEnergyTransportCommercialQuota({
  quotaDatabase = [],
  quotasDir = defaultQuotasDir,
  surveyorId = 'A105',
  surveyorName = ''
} = {}) {
  const profile = getCommercialSurveyorProfile(surveyorId, surveyorName);
  const resolvedName = surveyorName || profile.surveyorName;
  if (!fs.existsSync(quotasDir)) {
    fs.mkdirSync(quotasDir, { recursive: true });
  }
  const jsonPath = path.join(quotasDir, profile.quotaJson);
  const xlsxPath = path.join(quotasDir, profile.quotaXlsx);

  const regionBreakdown = {};
  const sectorBreakdown = {};
  for (const row of quotaDatabase) {
    const r = row.region || '기타';
    const s = row.sectorLabel || '기타';
    regionBreakdown[r] = (regionBreakdown[r] || 0) + 1;
    sectorBreakdown[s] = (sectorBreakdown[s] || 0) + 1;
  }

  const payload = {
    title: `[S21756wrhm32] 2026년 에너지총조사 수송부문(개인택시·개인화물) - ${resolvedName}(${profile.surveyorId}) ${quotaDatabase.length}건`,
    type: 'ENERGY_TRANSPORT_COMMERCIAL_2026',
    surveyType: 'energy_transport_commercial',
    pid: ENERGY_TRANSPORT_COMMERCIAL_PID,
    portalUrl: ENERGY_TRANSPORT_COMMERCIAL_GIFT_LOGIN_URL,
    projectUrl: ENERGY_TRANSPORT_COMMERCIAL_GIFT_PROJECT_URL,
    surveyorId: profile.surveyorId,
    surveyorName: resolvedName,
    marketName: `에너지총조사 수송부문(개인택시·개인화물) · ${resolvedName}(${profile.surveyorId})`,
    updatedAt: new Date().toISOString(),
    targetTotal: quotaDatabase.length,
    count: quotaDatabase.length,
    isComplete: true,
    regionBreakdown,
    sectorBreakdown,
    columns: ENERGY_TRANSPORT_COMMERCIAL_COLUMNS,
    data: quotaDatabase
  };

  writeJsonAtomicSync(jsonPath, payload);

  const excelRows = quotaDatabase.map((it, idx) => ({
    '번호': it.seq || idx + 1,
    '조사지역': it.region || '',
    '시군구': it.sigungu || '',
    '업종구분': it.sectorLabel || '',
    '세부사업형태(A3)': it.a3Label || '',
    '사업체명(A1_1)': it.companyName || '',
    '대표/차주성명(SQ1_3/A1_3)': it.respondentName || '',
    '실측연락처(010)': it.phone || '',
    '운행차종·규모': it.vehicleModelDesc || '',
    '연료': it.fuelLabel || '',
    '운행대수': it.fleetCount || 1,
    '2025연간주행(km)': it.annualKm || 0,
    '평균연비': `${it.fuelEff || ''}${it.effUnitLabel || ''}`,
    '2025연간소비량': `${(it.annualFuelAmt || 0).toLocaleString()}${it.fuelUnitLabel || ''}`,
    '2025연간수송량': `${(it.annualTransportAmt || 0).toLocaleString()}${it.transportUnitLabel || ''}`,
    '친환경도입계획(E1)': it.e1Code || '',
    'GIFT CAPI 코드': it.capiResid || '(미바인딩)',
    '설문URL': it.slotUrl || '',
    '진행상태': it.status || '대기',
    '진행률': it.progress || '0%'
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(excelRows);
  XLSX.utils.book_append_sheet(wb, ws, '영업용개인_23건');
  writeBufferAtomicSync(xlsxPath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));

  return { jsonPath, xlsxPath, payload };
}

/**
 * GIFT 외주·면접원 포털(https://gift.globalri.it/outsourcing-login ➔ /project/pt-project)에 로그인하여
 * 사전 생성된 영업용(PID=S21756wrhm32) CAPI_... 설문 URL 목록을 자동 추출
 * - 주의: [조사 새로 시작] 버튼은 절대 클릭하지 않으며, 이미 생성된 그리드 행의 URL만 수집
 */
export async function scrapeCommercialCapiUrlsFromGift({
  loginId = 'A105',
  loginPw = ''
} = {}) {
  const effectiveId = String(loginId || 'A105').trim();
  const effectivePw = String(loginPw || effectiveId).trim();
  const interceptedSurveyUrls = [];
  const apiDiscoveredResids = new Set();
  const completedInGiftResids = new Set();
  const giftRecordsMap = new Map();
  let interviewerStats = null;
  const apiEndpoints = [];

  const isFullCapiUid = (val) => typeof val === 'string' && /^CAPI_[A-Za-z0-9_\-]{11,}$/.test(val.trim());

  const inspectGiftJsonNode = (node) => {
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node)) {
      for (const item of node) inspectGiftJsonNode(item);
      return;
    }
    if (node.interviewerID && (node.assignCount !== undefined || node.completeCount !== undefined)) {
      interviewerStats = {
        interviewerID: node.interviewerID,
        assignCount: node.assignCount,
        completeCount: node.completeCount
      };
    }

    // 객체 내부에서 정식 CAPI UID(16자 이상) 탐색
    let foundFullUid = '';
    let foundShortLid = '';
    for (const [k, v] of Object.entries(node)) {
      if (typeof v === 'string') {
        const trimmed = v.trim();
        if (isFullCapiUid(trimmed)) {
          if (k.toLowerCase() === 'uid' || !foundFullUid) foundFullUid = trimmed;
        } else if (/^CAPI_[A-Za-z0-9_\-]{6,10}$/.test(trimmed)) {
          foundShortLid = trimmed;
        }
      }
    }

    if (foundFullUid) {
      const rc = node.resultCode ?? node.ResultCode ?? node.result_code ?? node.status ?? '';
      const crc = node.cResultCode ?? node.CResultCode ?? node.c_result_code ?? '';
      const rl = String(node.resultLabel ?? node.ResultLabel ?? node.statusLabel ?? '');
      const crl = String(node.cResultLabel ?? node.CResultLabel ?? '');
      const rcStr = String(rc ?? '').trim();
      const isUncompletedDefault = rcStr === '' || rcStr === '0';
      const hasDoneLabel = /(조사\s*완료|\b완료\b|COMPLETE)/i.test(`${rl} ${crl}`) && !/미완료/.test(`${rl} ${crl}`);
      const hasCompleteStamp = Boolean(
        String(node.completeFieldInterviewerID || node.completeOnlineInterviewerID || node.completeDate || node.completeFieldDate || '').trim()
      );
      const isCompletedOrUsed = (!isUncompletedDefault && rcStr !== 'undefined') || hasDoneLabel || hasCompleteStamp || node.isComplete === true;

      // 지역·사업형태 등 부가 메타데이터 요약 보존
      const metaSummary = {};
      for (const [mk, mv] of Object.entries(node)) {
        if (mv !== null && mv !== undefined && typeof mv !== 'object' && String(mv).trim() !== '') {
          if (/지역|사업|업종|result|status|lid|uid|연번|order|complete/i.test(mk)) {
            metaSummary[mk] = mv;
          }
        }
      }
      giftRecordsMap.set(foundFullUid, {
        uid: foundFullUid,
        lid: foundShortLid || String(node.lid || node.LID || ''),
        resultCode: rcStr,
        cResultCode: String(crc ?? ''),
        resultLabel: rl,
        isCompletedOrUsed,
        meta: metaSummary
      });

      if (isCompletedOrUsed) {
        completedInGiftResids.add(foundFullUid);
        apiDiscoveredResids.delete(foundFullUid);
      } else if (!completedInGiftResids.has(foundFullUid)) {
        apiDiscoveredResids.add(foundFullUid);
      }
    }

    for (const v of Object.values(node)) {
      if (v && typeof v === 'object') inspectGiftJsonNode(v);
    }
  };

  let browser = null;
  try {
    browser = await launchChromium({
      headless: true,
      args: ['--ignore-certificate-errors', '--disable-gpu']
    });
    const context = await browser.newContext({
      viewport: { width: 1440, height: 960 },
      ignoreHTTPSErrors: true,
      locale: 'ko-KR',
      timezoneId: 'Asia/Seoul'
    });

    await context.addInitScript(() => {
      window.__GIFT_OPEN_URLS__ = [];
      window.open = function (url) {
        if (url) {
          window.__GIFT_OPEN_URLS__.push(String(url));
        }
        return { close() {}, focus() {}, closed: false };
      };
    });

    await context.route('**/*svybx.kr/**', async (route) => {
      const reqUrl = route.request().url();
      if (reqUrl) interceptedSurveyUrls.push(reqUrl);
      await route.abort().catch(err => logger.warn(`[GIFT svybx 라우트 차단 경고] ${err.message}`));
    });

    const page = await context.newPage();
    page.on('dialog', async (dlg) => {
      logger.info(`[GIFT 포털 알림] (${effectiveId}) ${dlg.message()}`);
      await dlg.accept().catch(err => logger.warn(`[GIFT 알림 수락 경고] ${err.message}`));
    });

    page.on('response', async (res) => {
      const u = res.url();
      if (!/globalri\.it/i.test(u) || /\.(js|css|png|jpg|svg|woff2?|ico)(\?|$)/i.test(u)) return;
      try {
        const ct = String(res.headers()['content-type'] || '');
        if (!ct.includes('json') && !ct.includes('text')) return;
        const txt = await res.text();
        if (apiEndpoints.length < 50) {
          apiEndpoints.push({ status: res.status(), url: u.slice(0, 180), sample: txt.slice(0, 260) });
        }
        if (ct.includes('json') || txt.trim().startsWith('{') || txt.trim().startsWith('[')) {
          try {
            const parsed = JSON.parse(txt);
            inspectGiftJsonNode(parsed);
          } catch (jsonErr) {
            logger.debug?.(`[GIFT JSON 파싱 폴백] ${jsonErr.message}`);
          }
        }
        const capiMatches = txt.match(/\bCAPI_[A-Za-z0-9_\-]{11,}\b/g) || [];
        for (const code of capiMatches) {
          if (!completedInGiftResids.has(code)) {
            apiDiscoveredResids.add(code);
          }
        }
      } catch (err) {
        logger.debug?.(`[GIFT 응답 파싱 스킵] ${err.message}`);
      }
    });

    logger.info(`[GIFT 영업용 URL 수집] ${effectiveId} 계정으로 outsourcing-login 접속 중...`);
    await page.goto(ENERGY_TRANSPORT_COMMERCIAL_GIFT_LOGIN_URL, {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    });
    await page.waitForSelector('input', { timeout: 20000 });
    await page.waitForTimeout(1200);

    // 1) MUI 사용자 유형 Select 드롭다운('직원' ➔ '면접원') 선택 (MUI Select는 mousedown 기반이므로 Playwright locator.click 사용)
    let interviewerTabSelected = false;
    const comboLoc = page.locator('[role="combobox"], .MuiSelect-select').first();
    if (await comboLoc.count() > 0 && await comboLoc.isVisible()) {
      const curComboTxt = (await comboLoc.innerText().catch(() => '')).trim();
      if (curComboTxt.includes('면접원')) {
        interviewerTabSelected = true;
      } else {
        await comboLoc.click();
        await page.waitForTimeout(450);
        const optLoc = page.locator('[role="option"], ul[role="listbox"] li, .MuiMenuItem-root').filter({ hasText: '면접원' }).first();
        if (await optLoc.count() > 0 && await optLoc.isVisible()) {
          await optLoc.click();
          interviewerTabSelected = true;
          await page.waitForTimeout(450);
        }
      }
    }
    if (!interviewerTabSelected) {
      interviewerTabSelected = await page.evaluate(() => {
        const candidates = Array.from(document.querySelectorAll('button, [role="tab"], label, li, span, div, a'));
        for (const el of candidates) {
          const txt = (el.innerText || el.textContent || '').trim();
          if (txt === '면접원' && el.offsetParent !== null) {
            el.click();
            return true;
          }
        }
        return false;
      });
    }

    // 2) ID / 비밀번호 입력 및 로그인 클릭
    const visibleTextInputs = page.locator('input:not([type="password"]):not([type="hidden"]):not([type="radio"]):not([type="checkbox"])');
    const idCount = await visibleTextInputs.count();
    for (let i = 0; i < idCount; i++) {
      const inp = visibleTextInputs.nth(i);
      if (await inp.isVisible()) {
        await inp.fill(effectiveId);
        break;
      }
    }
    const pwInput = page.locator('input[type="password"]').first();
    if (await pwInput.isVisible()) {
      await pwInput.fill(effectivePw);
    }
    await page.waitForTimeout(350);

    let loginClicked = '';
    const loginBtnLoc = page.locator('button, input[type="submit"]').filter({ hasText: /로그인|Login/i }).first();
    if (await loginBtnLoc.count() > 0 && await loginBtnLoc.isVisible()) {
      loginClicked = (await loginBtnLoc.innerText().catch(() => '로그인')).trim();
      await loginBtnLoc.click();
    }

    // SSO 체인 완료 대기: outsourcing-login ➔ sign.html ➔ /auth ➔ /project
    await page.waitForURL(
      (u) => {
        const s = u.toString();
        return s.includes('gift.globalri.it') &&
          !s.includes('outsourcing-login') &&
          !s.includes('/auth?') &&
          !s.includes('sign.html');
      },
      { timeout: 20000 }
    ).catch(err => logger.warn(`[GIFT SSO 리다이렉트 대기 경고] ${err.message}`));
    await page.waitForTimeout(2000);

    // 3) pt-project 이동
    if (!page.url().includes('pt-project')) {
      await page.goto(ENERGY_TRANSPORT_COMMERCIAL_GIFT_PROJECT_URL, {
        waitUntil: 'domcontentloaded',
        timeout: 30000
      }).catch(err => logger.warn(`[GIFT pt-project 직접 이동 경고] ${err.message}`));
    }
    await page.waitForTimeout(3500);

    // 4) 상단 프로젝트 그리드/셀렉트에서 '에너지총조사' / '수송' / '육상운송' / '개인택시' 프로젝트 클릭 시도
    let selectedProjectLabel = '';
    const projRowLoc = page.locator('[role="row"], .MuiDataGrid-row, .ag-row, tr, .MuiMenuItem-root, li')
      .filter({ hasText: /수송|육상운송|개인택시|에너지총조사|S21756/i });
    const projRowCnt = await projRowLoc.count();
    if (projRowCnt > 0) {
      for (let pi = 0; pi < projRowCnt; pi++) {
        const cand = projRowLoc.nth(pi);
        if (await cand.isVisible()) {
          const txt = (await cand.innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
          if (!txt.includes('조사시작')) {
            selectedProjectLabel = txt.slice(0, 90);
            await cand.click().catch(err => logger.debug?.(`[프로젝트 행 클릭 경고] ${err.message}`));
            await page.waitForTimeout(2800);
            break;
          }
        }
      }
    }

    // MUI TablePagination / DataGrid 페이지 크기(100 / 50) 확대 시도
    const pageSizeCombo = page.locator('.MuiTablePagination-select, [aria-label*="rows per page" i], [aria-labelledby*="RowsPerPage" i]').first();
    if (await pageSizeCombo.count() > 0 && await pageSizeCombo.isVisible()) {
      await pageSizeCombo.click().catch(err => logger.debug?.(`[페이지크기 클릭 스킵] ${err.message}`));
      await page.waitForTimeout(400);
      const bigOpt = page.locator('[role="option"], .MuiMenuItem-root').filter({ hasText: /^(100|50)$/ }).last();
      if (await bigOpt.count() > 0 && await bigOpt.isVisible()) {
        await bigOpt.click().catch(err => logger.debug?.(`[페이지크기 옵션 스킵] ${err.message}`));
        await page.waitForTimeout(1800);
      } else {
        await page.keyboard.press('Escape').catch(err => logger.debug?.(err.message));
      }
    }

    // 5) 그리드 스크롤·페이지네이션 순회하며 DOM 링크 및 [조사시작] 클릭 URL 수집 ([조사 새로 시작]은 절대 클릭 금지!)
    const orderedResids = [];
    const seenResids = new Set();
    const recordUrlOrResid = (rawStr, isCompletedRow = false) => {
      const s = String(rawStr || '');
      const m1 = s.match(/[?&]resid=([A-Za-z0-9_\-]+)/i);
      const m2 = s.match(/\b(CAPI_[A-Za-z0-9_\-]{11,})\b/);
      const code = m1 ? m1[1] : (m2 ? m2[1] : '');
      if (!code) return;
      // 8자리 단축 LID(총 13자, 예: CAPI_e6PpaHmu) 원천 차단 (정식 13자리 suffix UID 총 18자만 허용)
      if (code.startsWith('CAPI_') && code.length < 16) return;
      if (isCompletedRow || completedInGiftResids.has(code)) {
        completedInGiftResids.add(code);
        return;
      }
      if (!seenResids.has(code)) {
        seenResids.add(code);
        orderedResids.push(code);
      }
    };

    let totalStartButtonsClicked = 0;
    for (let pageNo = 1; pageNo <= 6; pageNo++) {
      // 가상 스크롤 그리드(.MuiDataGrid-virtualScroller / .ag-body-viewport) 대응: 스크롤 단계별 스윕
      for (let scrollStep = 0; scrollStep < 5; scrollStep++) {
        const domHarvest = await page.evaluate(() => {
          const found = [];
          const startBtnCount = Array.from(document.querySelectorAll('button, a, span[role="button"], input[type="button"]'))
            .filter(el => {
              if (el.offsetParent === null) return false;
              const t = (el.innerText || el.value || '').replace(/\s+/g, '');
              return t.includes('조사시작') && !t.includes('새로');
            }).length;

          const rowEls = Array.from(document.querySelectorAll('tbody tr, [role="row"], .MuiDataGrid-row, .ag-row'));
          for (const r of rowEls) {
            const rText = (r.innerText || '').replace(/\s+/g, ' ').trim();
            const isDone = /(조사\s*완료|\b완료\b|COMPLETE)/i.test(rText) && !/미완료/.test(rText);
            const html = r.innerHTML || '';
            const matches = html.match(/\bCAPI_[A-Za-z0-9_\-]{11,}\b/g) || [];
            for (const c of matches) {
              found.push({ code: c, isDone, text: rText.slice(0, 120) });
            }
          }
          return { found, startBtnCount };
        });

        for (const item of domHarvest.found) {
          recordUrlOrResid(item.code, item.isDone);
        }

        // [조사시작] 버튼 순차 클릭으로 window.open / svybx.kr 라우트 URL 포획
        const startBtns = page.locator('button, a, [role="button"]')
          .filter({ hasText: /조사\s*시작/ })
          .filter({ hasNotText: /새로/ });
        const visibleBtnCnt = await startBtns.count();

        for (let btnIdx = 0; btnIdx < visibleBtnCnt; btnIdx++) {
          const btn = startBtns.nth(btnIdx);
          if (!(await btn.isVisible().catch(() => false))) continue;

          const rowCheck = await btn.evaluate((el) => {
            window.__GIFT_OPEN_URLS__ = [];
            const rowEl = el.closest('tr, [role="row"], .MuiDataGrid-row, .ag-row');
            const rowTxt = rowEl ? (rowEl.innerText || '').replace(/\s+/g, ' ').trim() : '';
            const rowId = rowEl?.getAttribute('data-id') || rowEl?.getAttribute('row-index') || rowTxt.slice(0, 60);
            const isDone = /(조사\s*완료|\b완료\b|COMPLETE)/i.test(rowTxt) && !/미완료/.test(rowTxt);
            const href = el.getAttribute('href') || '';
            return { rowId, rowTxt: rowTxt.slice(0, 100), isDone, href };
          });

          if (rowCheck.href) recordUrlOrResid(rowCheck.href, rowCheck.isDone);
          if (rowCheck.isDone) continue;

          // 이미 같은 rowId 클릭했는지 중복 방지
          const alreadyClickedRow = await page.evaluate(({ rKey }) => {
            window.__GIFT_CLICKED_ROWS__ = window.__GIFT_CLICKED_ROWS__ || {};
            if (rKey && window.__GIFT_CLICKED_ROWS__[rKey]) return true;
            if (rKey) window.__GIFT_CLICKED_ROWS__[rKey] = true;
            return false;
          }, { rKey: rowCheck.rowId });
          if (alreadyClickedRow) continue;

          await btn.click({ timeout: 5000 }).catch(err => logger.debug?.(`[조사시작 클릭 경고] ${err.message}`));
          totalStartButtonsClicked++;
          await page.waitForTimeout(320);

          const asyncOpened = await page.evaluate(() => {
            const arr = Array.from(window.__GIFT_OPEN_URLS__ || []);
            window.__GIFT_OPEN_URLS__ = [];
            return arr;
          });
          for (const u of asyncOpened) {
            recordUrlOrResid(u, false);
          }
          while (interceptedSurveyUrls.length > 0) {
            recordUrlOrResid(interceptedSurveyUrls.shift(), false);
          }
        }

        // 가상 스크롤 컨테이너 아래로 스크롤 가능한지 체크
        const scrolledMore = await page.evaluate(() => {
          const scroller = document.querySelector('.MuiDataGrid-virtualScroller, .ag-body-viewport');
          if (!scroller) return false;
          const prev = scroller.scrollTop;
          if (prev + scroller.clientHeight >= scroller.scrollHeight - 4) return false;
          scroller.scrollTop = prev + Math.max(240, Math.floor(scroller.clientHeight * 0.8));
          return scroller.scrollTop > prev;
        });
        if (!scrolledMore) break;
        await page.waitForTimeout(600);
      }

      // 다음 페이지 버튼 확인 (MUI Pagination / 일반 숫자 페이지네이션)
      const nextArrow = page.locator('button[aria-label*="next page" i]:not([disabled]), button[title*="다음"]:not([disabled])').first();
      if (await nextArrow.count() > 0 && await nextArrow.isVisible() && await nextArrow.isEnabled()) {
        await nextArrow.click();
        await page.waitForTimeout(1600);
        continue;
      }
      const movedNext = await page.evaluate(({ nextPageNum }) => {
        const pageBtns = Array.from(document.querySelectorAll('button, a, li'))
          .filter(el => el.offsetParent !== null && !el.disabled && !el.classList.contains('disabled') && !el.classList.contains('Mui-disabled'));
        const exactNum = pageBtns.find(el => (el.innerText || '').trim() === String(nextPageNum));
        if (exactNum) {
          exactNum.click();
          return true;
        }
        return false;
      }, { nextPageNum: pageNo + 1 });

      if (!movedNext) break;
      await page.waitForTimeout(1600);
    }

    // 네트워크 응답에서 포획된 CAPI 코드 보강
    while (interceptedSurveyUrls.length > 0) {
      recordUrlOrResid(interceptedSurveyUrls.shift(), false);
    }
    for (const apiCode of apiDiscoveredResids) {
      if (!completedInGiftResids.has(apiCode)) {
        recordUrlOrResid(apiCode, false);
      }
    }

    const finalValidResids = orderedResids.filter(r => !completedInGiftResids.has(r));

    const pageSnapshot = await page.evaluate(() => ({
      url: window.location.href,
      title: document.title,
      buttons: Array.from(document.querySelectorAll('button, a[role="button"]'))
        .filter(b => b.offsetParent !== null)
        .map(b => (b.innerText || '').replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .slice(0, 30),
      visibleTextSample: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 1200)
    }));

    const foundUrls = finalValidResids.map(
      resid => `${ENERGY_TRANSPORT_COMMERCIAL_SURVEY_BASE_URL}?pid=${ENERGY_TRANSPORT_COMMERCIAL_PID}&grpid=list&resid=${encodeURIComponent(resid)}&rtype=1`
    );

    logger.info(`[GIFT 영업용 URL 수집 완료] ${effectiveId}: 미완료 유효 UID ${foundUrls.length}건 (완료제외 ${completedInGiftResids.size}건, 버튼클릭 ${totalStartButtonsClicked}회)`);

    return {
      success: foundUrls.length > 0,
      loginId: effectiveId,
      foundResids: finalValidResids,
      foundUrls,
      completedInGiftResids: Array.from(completedInGiftResids),
      interviewerStats,
      giftRecords: Array.from(giftRecordsMap.values()),
      diagnostics: {
        interviewerTabSelected,
        loginClicked,
        selectedProjectLabel,
        totalStartButtonsClicked,
        apiDiscoveredCount: apiDiscoveredResids.size,
        pageSnapshot,
        apiEndpoints: apiEndpoints.slice(0, 25)
      }
    };
  } finally {
    if (browser) {
      await browser.close().catch(err => logger.warn(`[GIFT 수집 브라우저 종료 경고] ${err.message}`));
    }
  }
}
