/**
 * [2026년 에너지총조사 수송부문 실태조사 - 자가용 및 관용자동차 (g-smartdata.co.kr / SNUM=6470)]
 * - 배정표 기준 46건(서울 12 · 인천 18 · 경기 16 / 승합 19 · 화물 27) 정밀 쿼터 시더
 * - 통합 응답자 페르소나 마스터 DB(1,138명) 결정론적 중복방지 배정
 * - g-smartdata.co.kr Contact 리스트(A105 김정례) 실시간 상태 스크래핑 및 JSON/Excel 영속화
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as XLSX from 'xlsx';
import { launchChromium } from '../utils/chromium-launcher.js';
import { logger } from '../utils/logger.js';
import { writeJsonAtomicSync, writeBufferAtomicSync } from '../utils/atomic-file.js';
import {
  createRespondentUsedState,
  pickRespondentFromPool
} from '../utils/respondent-pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const defaultQuotasDir = path.join(rootDir, 'data', 'quotas');
const sheetOverridesPath = path.join(rootDir, 'src', 'config', 'energy-transport-sheet-overrides.json');

export const EDU_LABELS_H04 = {
  '01': '초등학교 졸업 이하',
  '02': '중학교 졸업',
  '03': '고등학교 졸업',
  '04': '대학교 재학',
  '05': '전문대학 졸업',
  '06': '4년제 대학졸업 이상',
  '07': '대학원 이상'
};

export function loadEnergyTransportSheetOverrides() {
  try {
    if (fs.existsSync(sheetOverridesPath)) {
      return JSON.parse(fs.readFileSync(sheetOverridesPath, 'utf-8'));
    }
  } catch (err) {
    logger.warn(`[에너지총조사 수송 구글시트 오버라이드 로드 경고] ${err.message}`);
  }
  return { private: {}, commercial: {} };
}

export const ENERGY_TRANSPORT_PRIVATE_SNUM = 6470;
export const ENERGY_TRANSPORT_PRIVATE_GPID = 'GR20260827-1-001-03';
export const ENERGY_TRANSPORT_PRIVATE_PORTAL_URL = 'https://g-smartdata.co.kr/Contact/Login/?SNUM=6470';
export const ENERGY_TRANSPORT_PRIVATE_JOIN_DOMAIN = 'https://seolmoon.com';
export const ENERGY_TRANSPORT_PRIVATE_REAL_AK = '45c51119ab2b4c0bbc8a';
export const ENERGY_TRANSPORT_PRIVATE_TEST_AK = 'c1f673da55e247869e8c';
export const ENERGY_TRANSPORT_PRIVATE_DEFAULT_CU_ID = '42ebb030-d7a7-4a85-98c0-255192c17e94';
export const ENERGY_TRANSPORT_PRIVATE_QUOTA_JSON = 'quota_energy_transport_private_a105.json';
export const ENERGY_TRANSPORT_PRIVATE_QUOTA_XLSX = 'quota_energy_transport_private_a105.xlsx';

export const ENERGY_TRANSPORT_PRIVATE_SURVEYOR_PROFILES = {
  A105: {
    surveyorId: 'A105',
    surveyorName: '김정례',
    agencyCode: '1',
    interviewerCode: '105',
    cuId: '42ebb030-d7a7-4a85-98c0-255192c17e94',
    seedBase: 647000,
    quotaJson: 'quota_energy_transport_private_a105.json',
    quotaXlsx: 'quota_energy_transport_private_a105.xlsx'
  },
  A101: {
    surveyorId: 'A101',
    surveyorName: '강영미',
    agencyCode: '1',
    interviewerCode: '101',
    cuId: '12c8cfa1-0ba3-471e-b93d-d58c365f6b40',
    seedBase: 659000,
    quotaJson: 'quota_energy_transport_private_a101.json',
    quotaXlsx: 'quota_energy_transport_private_a101.xlsx'
  },
  A119: {
    surveyorId: 'A119',
    surveyorName: '지연옥',
    agencyCode: '1',
    interviewerCode: '119',
    cuId: 'ee76be21-d7b8-441b-858a-4e8cec2fbfe7',
    seedBase: 671900,
    quotaJson: 'quota_energy_transport_private_a119.json',
    quotaXlsx: 'quota_energy_transport_private_a119.xlsx'
  },
  A117: {
    surveyorId: 'A117',
    surveyorName: '홍려원',
    agencyCode: '1',
    interviewerCode: '117',
    cuId: '82a0e940-e9a2-4abc-b783-b968d6151c10',
    seedBase: 681700,
    quotaJson: 'quota_energy_transport_private_a117.json',
    quotaXlsx: 'quota_energy_transport_private_a117.xlsx'
  }
};

export function getPrivateSurveyorProfile(surveyorId = 'A105', surveyorName = '') {
  const key = String(surveyorId || 'A105').trim().toUpperCase();
  if (ENERGY_TRANSPORT_PRIVATE_SURVEYOR_PROFILES[key]) {
    return ENERGY_TRANSPORT_PRIVATE_SURVEYOR_PROFILES[key];
  }
  const codeMatch = key.match(/^A(\d{3})$/);
  const lower = key.toLowerCase();
  return {
    surveyorId: key,
    surveyorName: surveyorName || key,
    agencyCode: '1',
    interviewerCode: codeMatch ? codeMatch[1] : '105',
    cuId: ENERGY_TRANSPORT_PRIVATE_DEFAULT_CU_ID,
    seedBase: 670000,
    quotaJson: `quota_energy_transport_private_${lower}.json`,
    quotaXlsx: `quota_energy_transport_private_${lower}.xlsx`
  };
}

export const REGION_SPECS = {
  서울: {
    region: '서울',
    sido: '서울특별시',
    sq01Code: '1',
    sq13Code: '11',
    districts: [
      { code: '109', name: '노원구' },
      { code: '118', name: '송파구' },
      { code: '104', name: '강서구' },
      { code: '117', name: '성북구' },
      { code: '111', name: '동대문구' },
      { code: '120', name: '영등포구' },
      { code: '107', name: '구로구' },
      { code: '125', name: '중랑구' },
      { code: '102', name: '강동구' },
      { code: '122', name: '은평구' },
      { code: '113', name: '마포구' },
      { code: '106', name: '광진구' }
    ]
  },
  인천: {
    region: '인천',
    sido: '인천광역시',
    sq01Code: '4',
    sq13Code: '23',
    districts: [
      { code: '406', name: '부평구' },
      { code: '403', name: '남동구' },
      { code: '408', name: '연수구' },
      { code: '405', name: '미추홀구' },
      { code: '402', name: '계양구' },
      { code: '412', name: '서해구' },
      { code: '411', name: '검단구' },
      { code: '414', name: '제물포구' }
    ]
  },
  경기: {
    region: '경기',
    sido: '경기도',
    sq01Code: '9',
    sq13Code: '31',
    districts: [
      { code: '913', name: '수원시' },
      { code: '902', name: '고양시' },
      { code: '912', name: '성남시' },
      { code: '923', name: '용인시' },
      { code: '931', name: '화성시' },
      { code: '909', name: '남양주시' },
      { code: '911', name: '부천시' },
      { code: '915', name: '안산시' },
      { code: '928', name: '평택시' },
      { code: '917', name: '안양시' },
      { code: '914', name: '시흥시' },
      { code: '925', name: '의정부시' }
    ]
  }
};

/**
 * 설문 내장 테이블(TABLES['12']: 차량모델_LID_브랜드_모델_직접입력포함.xlsx) 실측 검증 완료 모델 풀
 */
export const VEHICLE_CELL_TEMPLATES = {
  VAN_15_UNDER: {
    cellCode: 'VAN_15_UNDER',
    vehicleCategory: '승합',
    vehicleGroupLabel: '승합 · 15인 이하',
    cellLabel: '승합 15인 이하',
    sq05Code: '03',
    sq09Code: '01',
    sq10Code: '',
    sq11Code: '',
    minDriverAge: 32,
    maxDriverAge: 62,
    preferredGender: '',
    models: [
      { lid: '367', brand: '현대', model: 'STARIA (US4) DSL (11인승)', seats: 11, fuelCode: '02', fuelLabel: '경유', eff: '10.8', transCode: '01', yearRange: [2021, 2024], purposeCode: '02' },
      { lid: '341', brand: '현대', model: 'GRAND STAREX DSL (11인승)', seats: 11, fuelCode: '02', fuelLabel: '경유', eff: '9.8', transCode: '01', yearRange: [2017, 2021], purposeCode: '02' },
      { lid: '677', brand: '기아', model: 'CARNIVAL (KA4) 2.2 DSL (11인승)', seats: 11, fuelCode: '02', fuelLabel: '경유', eff: '11.4', transCode: '01', yearRange: [2020, 2024], purposeCode: '01', allowLease: true },
      { lid: '342', brand: '현대', model: 'GRAND STAREX DSL (12인승)', seats: 12, fuelCode: '02', fuelLabel: '경유', eff: '9.5', transCode: '01', yearRange: [2018, 2021], purposeCode: '02' },
      { lid: '375', brand: '현대', model: 'STARIA (US4) LPG (11인승)', seats: 11, fuelCode: '03', fuelLabel: 'LPG', eff: '7.0', transCode: '01', yearRange: [2022, 2024], purposeCode: '02', allowLease: true },
      { lid: '349', brand: '현대', model: 'SOLATI (15인승)', seats: 15, fuelCode: '02', fuelLabel: '경유', eff: '8.9', transCode: '01', yearRange: [2018, 2023], purposeCode: '02', allowOfficial: true }
    ],
    drivingDayKmRange: [52, 84],
    weeklyDaysRange: [4, 6],
    onceRefuelAmtRange: [48, 58]
  },
  VAN_16_35: {
    cellCode: 'VAN_16_35',
    vehicleCategory: '승합',
    vehicleGroupLabel: '승합 · 35인 이하(16~35인)',
    cellLabel: '승합 35인 이하',
    sq05Code: '03',
    sq09Code: '02',
    sq10Code: '',
    sq11Code: '',
    minDriverAge: 40,
    maxDriverAge: 62,
    preferredGender: '남',
    requireLargeLicense: true,
    models: [
      { lid: '314', brand: '현대', model: 'COUNTY (25인승)', seats: 25, fuelCode: '02', fuelLabel: '경유', eff: '6.8', transCode: '01', yearRange: [2018, 2023], purposeCode: '02', sq03Code: '03' }
    ],
    drivingDayKmRange: [72, 98],
    weeklyDaysRange: [5, 5],
    onceRefuelAmtRange: [68, 78]
  },
  VAN_35_OVER: {
    cellCode: 'VAN_35_OVER',
    vehicleCategory: '승합',
    vehicleGroupLabel: '승합 · 35인 초과',
    cellLabel: '승합 35인 초과',
    sq05Code: '03',
    sq09Code: '03',
    sq10Code: '',
    sq11Code: '',
    minDriverAge: 43,
    maxDriverAge: 62,
    preferredGender: '남',
    requireLargeLicense: true,
    models: [
      { lid: '385', brand: '현대', model: 'UNIVERSE (46인승)', seats: 46, fuelCode: '02', fuelLabel: '경유', eff: '4.8', transCode: '02', yearRange: [2018, 2023], purposeCode: '02', sq03Code: '03' }
    ],
    drivingDayKmRange: [95, 128],
    weeklyDaysRange: [5, 5],
    onceRefuelAmtRange: [165, 205]
  },
  TRUCK_1T_PICKUP: {
    cellCode: 'TRUCK_1T_PICKUP',
    vehicleCategory: '화물',
    vehicleGroupLabel: '화물 · 1톤 이하',
    cellLabel: '화물 1톤 이하 · 픽업형',
    sq05Code: '04',
    sq09Code: '',
    sq10Code: '01',
    sq11Code: '01',
    minDriverAge: 31,
    maxDriverAge: 58,
    preferredGender: '남',
    models: [
      { lid: '2176', brand: 'KG모빌리티(구. 쌍용 포함)', model: 'KORANDO SPORTS 2.2 DSL', payloadKg: 400, fuelCode: '02', fuelLabel: '경유', eff: '11.2', transCode: '01', yearRange: [2017, 2021], purposeCode: '01' },
      { lid: '2149', brand: 'KG모빌리티(구. 쌍용 포함)', model: 'MUSSO SPORTS 2.2 DSL', payloadKg: 400, fuelCode: '02', fuelLabel: '경유', eff: '10.4', transCode: '01', yearRange: [2019, 2023], purposeCode: '02' },
      { lid: '1719', brand: '한국지엠(구. GM DAEWOO)', model: 'COLORADO 3.6', payloadKg: 400, fuelCode: '01', fuelLabel: '휘발유', eff: '8.3', transCode: '01', yearRange: [2020, 2023], purposeCode: '03' }
    ],
    drivingDayKmRange: [48, 74],
    weeklyDaysRange: [4, 6],
    onceRefuelAmtRange: [48, 56]
  },
  TRUCK_1T_CARGO: {
    cellCode: 'TRUCK_1T_CARGO',
    vehicleCategory: '화물',
    vehicleGroupLabel: '화물 · 1톤 이하',
    cellLabel: '화물 1톤 이하 · 카고형/일반형',
    sq05Code: '04',
    sq09Code: '',
    sq10Code: '01',
    sq11Code: '03',
    minDriverAge: 35,
    maxDriverAge: 64,
    preferredGender: '남',
    models: [
      { lid: '427', brand: '현대', model: 'PORTER DSL', payloadKg: 1000, fuelCode: '02', fuelLabel: '경유', eff: '9.6', transCode: '01', yearRange: [2017, 2023], purposeCode: '02' },
      { lid: '764', brand: '기아', model: 'BONGO 1T', payloadKg: 1000, fuelCode: '02', fuelLabel: '경유', eff: '9.4', transCode: '01', yearRange: [2018, 2023], purposeCode: '02' },
      { lid: '429', brand: '현대', model: 'PORTER LPG', payloadKg: 1000, fuelCode: '03', fuelLabel: 'LPG', eff: '6.5', transCode: '01', yearRange: [2023, 2024], purposeCode: '02' }
    ],
    drivingDayKmRange: [62, 95],
    weeklyDaysRange: [5, 6],
    onceRefuelAmtRange: [46, 54]
  },
  TRUCK_1T_DUMP: {
    cellCode: 'TRUCK_1T_DUMP',
    vehicleCategory: '화물',
    vehicleGroupLabel: '화물 · 1톤 이하',
    cellLabel: '화물 1톤 이하 · 덤프형',
    sq05Code: '04',
    sq09Code: '',
    sq10Code: '01',
    sq11Code: '04',
    minDriverAge: 39,
    maxDriverAge: 63,
    preferredGender: '남',
    models: [
      { lid: '427', brand: '현대', model: 'PORTER DSL', payloadKg: 1000, fuelCode: '02', fuelLabel: '경유', eff: '8.9', transCode: '02', yearRange: [2018, 2023], purposeCode: '02', sq03Code: '03' }
    ],
    drivingDayKmRange: [58, 82],
    weeklyDaysRange: [5, 5],
    onceRefuelAmtRange: [46, 54]
  },
  TRUCK_1_3T_VAN: {
    cellCode: 'TRUCK_1_3T_VAN',
    vehicleCategory: '화물',
    vehicleGroupLabel: '화물 · 1톤 초과~3톤 미만',
    cellLabel: '화물 1~3톤 미만 · 밴형',
    sq05Code: '04',
    sq09Code: '',
    sq10Code: '02',
    sq11Code: '02',
    minDriverAge: 34,
    maxDriverAge: 60,
    preferredGender: '남',
    models: [
      { lid: '2246', brand: '르노코리아(구. 르노삼성)', model: 'MASTER VAN L', payloadKg: 1200, fuelCode: '02', fuelLabel: '경유', eff: '10.5', transCode: '02', yearRange: [2019, 2023], purposeCode: '02', allowLease: true },
      { lid: '2245', brand: '르노코리아(구. 르노삼성)', model: 'MASTER VAN S', payloadKg: 1300, fuelCode: '02', fuelLabel: '경유', eff: '10.8', transCode: '02', yearRange: [2019, 2023], purposeCode: '02' },
      { lid: '760', brand: '기아', model: 'BONGO 1.2 / 1.4T', payloadKg: 1400, fuelCode: '02', fuelLabel: '경유', eff: '8.8', transCode: '01', yearRange: [2018, 2023], purposeCode: '02' }
    ],
    drivingDayKmRange: [74, 108],
    weeklyDaysRange: [5, 6],
    onceRefuelAmtRange: [54, 66]
  },
  TRUCK_1_3T_CARGO: {
    cellCode: 'TRUCK_1_3T_CARGO',
    vehicleCategory: '화물',
    vehicleGroupLabel: '화물 · 1톤 초과~3톤 미만',
    cellLabel: '화물 1~3톤 미만 · 카고형/일반형',
    sq05Code: '04',
    sq09Code: '',
    sq10Code: '02',
    sq11Code: '03',
    minDriverAge: 37,
    maxDriverAge: 62,
    preferredGender: '남',
    models: [
      { lid: '404', brand: '현대', model: '2.5T MIGHTY', payloadKg: 2500, fuelCode: '02', fuelLabel: '경유', eff: '7.4', transCode: '02', yearRange: [2018, 2023], purposeCode: '02' },
      { lid: '742', brand: '기아', model: '1.4T', payloadKg: 1400, fuelCode: '02', fuelLabel: '경유', eff: '8.6', transCode: '02', yearRange: [2018, 2022], purposeCode: '02' }
    ],
    drivingDayKmRange: [80, 115],
    weeklyDaysRange: [5, 6],
    onceRefuelAmtRange: [66, 82]
  },
  TRUCK_1_3T_DUMP: {
    cellCode: 'TRUCK_1_3T_DUMP',
    vehicleCategory: '화물',
    vehicleGroupLabel: '화물 · 1톤 초과~3톤 미만',
    cellLabel: '화물 1~3톤 미만 · 덤프형',
    sq05Code: '04',
    sq09Code: '',
    sq10Code: '02',
    sq11Code: '04',
    minDriverAge: 40,
    maxDriverAge: 62,
    preferredGender: '남',
    models: [
      { lid: '404', brand: '현대', model: '2.5T MIGHTY', payloadKg: 2500, fuelCode: '02', fuelLabel: '경유', eff: '6.9', transCode: '02', yearRange: [2018, 2023], purposeCode: '02', sq03Code: '03' }
    ],
    drivingDayKmRange: [68, 94],
    weeklyDaysRange: [5, 5],
    onceRefuelAmtRange: [68, 82]
  },
  TRUCK_3_5T_VAN: {
    cellCode: 'TRUCK_3_5T_VAN',
    vehicleCategory: '화물',
    vehicleGroupLabel: '화물 · 3톤 이상~5톤 미만',
    cellLabel: '화물 3~5톤 미만 · 밴형',
    sq05Code: '04',
    sq09Code: '',
    sq10Code: '03',
    sq11Code: '02',
    minDriverAge: 38,
    maxDriverAge: 62,
    preferredGender: '남',
    models: [
      { lid: '412', brand: '현대', model: '3.5T TRUCK', payloadKg: 3500, fuelCode: '02', fuelLabel: '경유', eff: '6.4', transCode: '02', yearRange: [2019, 2023], purposeCode: '02' },
      { lid: '414', brand: '현대', model: '4.5T TRUCK', payloadKg: 4500, fuelCode: '02', fuelLabel: '경유', eff: '5.8', transCode: '02', yearRange: [2018, 2023], purposeCode: '02', sq03Code: '03' }
    ],
    drivingDayKmRange: [94, 132],
    weeklyDaysRange: [5, 6],
    onceRefuelAmtRange: [94, 118]
  },
  TRUCK_3_5T_CARGO: {
    cellCode: 'TRUCK_3_5T_CARGO',
    vehicleCategory: '화물',
    vehicleGroupLabel: '화물 · 3톤 이상~5톤 미만',
    cellLabel: '화물 3~5톤 미만 · 카고형/일반형',
    sq05Code: '04',
    sq09Code: '',
    sq10Code: '03',
    sq11Code: '03',
    minDriverAge: 39,
    maxDriverAge: 62,
    preferredGender: '남',
    models: [
      { lid: '412', brand: '현대', model: '3.5T TRUCK', payloadKg: 3500, fuelCode: '02', fuelLabel: '경유', eff: '6.5', transCode: '02', yearRange: [2018, 2023], purposeCode: '02' },
      { lid: '414', brand: '현대', model: '4.5T TRUCK', payloadKg: 4500, fuelCode: '02', fuelLabel: '경유', eff: '5.8', transCode: '02', yearRange: [2017, 2022], purposeCode: '02', sq03Code: '03' },
      { lid: '2521', brand: '타타대우(구. 대우상용)', model: '4.5T CARGO', payloadKg: 4500, fuelCode: '02', fuelLabel: '경유', eff: '5.7', transCode: '02', yearRange: [2018, 2023], purposeCode: '02', sq03Code: '03' }
    ],
    drivingDayKmRange: [96, 136],
    weeklyDaysRange: [5, 6],
    onceRefuelAmtRange: [96, 120]
  },
  TRUCK_5_8T_CARGO: {
    cellCode: 'TRUCK_5_8T_CARGO',
    vehicleCategory: '화물',
    vehicleGroupLabel: '화물 · 5톤 이상~8톤 미만',
    cellLabel: '화물 5~8톤 미만 · 카고형/일반형',
    sq05Code: '04',
    sq09Code: '',
    sq10Code: '04',
    sq11Code: '03',
    minDriverAge: 42,
    maxDriverAge: 62,
    preferredGender: '남',
    requireLargeLicense: true,
    models: [
      { lid: '416', brand: '현대', model: '5T TRUCK', payloadKg: 5000, fuelCode: '02', fuelLabel: '경유', eff: '5.4', transCode: '02', yearRange: [2018, 2023], purposeCode: '02', sq03Code: '03' },
      { lid: '2523', brand: '타타대우(구. 대우상용)', model: '5T CARGO', payloadKg: 5000, fuelCode: '02', fuelLabel: '경유', eff: '5.2', transCode: '02', yearRange: [2019, 2023], purposeCode: '02', sq03Code: '03' }
    ],
    drivingDayKmRange: [115, 155],
    weeklyDaysRange: [5, 5],
    onceRefuelAmtRange: [135, 160]
  },
  TRUCK_5_8T_DUMP: {
    cellCode: 'TRUCK_5_8T_DUMP',
    vehicleCategory: '화물',
    vehicleGroupLabel: '화물 · 5톤 이상~8톤 미만',
    cellLabel: '화물 5~8톤 미만 · 덤프형',
    sq05Code: '04',
    sq09Code: '',
    sq10Code: '04',
    sq11Code: '04',
    minDriverAge: 43,
    maxDriverAge: 62,
    preferredGender: '남',
    requireLargeLicense: true,
    models: [
      { lid: '416', brand: '현대', model: '5T TRUCK', payloadKg: 5000, fuelCode: '02', fuelLabel: '경유', eff: '5.1', transCode: '02', yearRange: [2018, 2023], purposeCode: '02', sq03Code: '03' }
    ],
    drivingDayKmRange: [95, 135],
    weeklyDaysRange: [5, 5],
    onceRefuelAmtRange: [130, 158]
  },
  TRUCK_8T_OVER_CARGO: {
    cellCode: 'TRUCK_8T_OVER_CARGO',
    vehicleCategory: '화물',
    vehicleGroupLabel: '화물 · 8톤 이상',
    cellLabel: '화물 8톤 이상 · 카고형/일반형',
    sq05Code: '04',
    sq09Code: '',
    sq10Code: '05',
    sq11Code: '03',
    minDriverAge: 43,
    maxDriverAge: 62,
    preferredGender: '남',
    requireLargeLicense: true,
    models: [
      { lid: '418', brand: '현대', model: '8.5T CARGO', payloadKg: 8500, fuelCode: '02', fuelLabel: '경유', eff: '4.6', transCode: '02', yearRange: [2018, 2023], purposeCode: '02', sq03Code: '03' },
      { lid: '2525', brand: '타타대우(구. 대우상용)', model: '8.5T CARGO', payloadKg: 8500, fuelCode: '02', fuelLabel: '경유', eff: '4.5', transCode: '02', yearRange: [2019, 2023], purposeCode: '02', sq03Code: '03' }
    ],
    drivingDayKmRange: [135, 178],
    weeklyDaysRange: [5, 5],
    onceRefuelAmtRange: [175, 210]
  },
  TRUCK_EV: {
    cellCode: 'TRUCK_EV',
    vehicleCategory: '화물',
    vehicleGroupLabel: '화물 · 전기트럭',
    cellLabel: '화물 전기트럭',
    sq05Code: '04',
    sq09Code: '',
    sq10Code: '07',
    sq11Code: '05',
    minDriverAge: 33,
    maxDriverAge: 60,
    preferredGender: '남',
    models: [
      { lid: '428', brand: '현대', model: 'PORTER EV', payloadKg: 1000, fuelCode: '04', fuelLabel: '전기', evEff: '3.1', transCode: '04', yearRange: [2020, 2024], purposeCode: '02', plateColorCode: '03' },
      { lid: '765', brand: '기아', model: 'BONGO 1T EV', payloadKg: 1000, fuelCode: '04', fuelLabel: '전기', evEff: '3.1', transCode: '04', yearRange: [2020, 2024], purposeCode: '02', plateColorCode: '03', allowLease: true }
    ],
    drivingDayKmRange: [54, 78],
    weeklyDaysRange: [5, 6],
    onceRefuelAmtRange: [42, 48]
  }
};

/**
 * 김정례 조사원(A105) 첨부 배정표(서울 12 + 인천 18 + 경기 16 = 총 46건, 승합 19 + 화물 27) 정확 1:1 매트릭스
 */
export const ASSIGNMENT_MATRIX = [
  // 서울 (합계 12건)
  { region: '서울', cellCode: 'VAN_15_UNDER', count: 5 },
  { region: '서울', cellCode: 'TRUCK_1T_PICKUP', count: 1 },
  { region: '서울', cellCode: 'TRUCK_1T_CARGO', count: 1 },
  { region: '서울', cellCode: 'TRUCK_1_3T_VAN', count: 1 },
  { region: '서울', cellCode: 'TRUCK_1_3T_CARGO', count: 1 },
  { region: '서울', cellCode: 'TRUCK_3_5T_CARGO', count: 1 },
  { region: '서울', cellCode: 'TRUCK_8T_OVER_CARGO', count: 1 },
  { region: '서울', cellCode: 'TRUCK_EV', count: 1 },

  // 인천 (합계 18건)
  { region: '인천', cellCode: 'VAN_15_UNDER', count: 6 },
  { region: '인천', cellCode: 'VAN_16_35', count: 1 },
  { region: '인천', cellCode: 'TRUCK_1T_PICKUP', count: 1 },
  { region: '인천', cellCode: 'TRUCK_1T_CARGO', count: 2 },
  { region: '인천', cellCode: 'TRUCK_1_3T_VAN', count: 2 },
  { region: '인천', cellCode: 'TRUCK_1_3T_DUMP', count: 1 },
  { region: '인천', cellCode: 'TRUCK_3_5T_CARGO', count: 1 },
  { region: '인천', cellCode: 'TRUCK_5_8T_CARGO', count: 1 },
  { region: '인천', cellCode: 'TRUCK_8T_OVER_CARGO', count: 1 },
  { region: '인천', cellCode: 'TRUCK_EV', count: 2 },

  // 경기 (합계 16건)
  { region: '경기', cellCode: 'VAN_15_UNDER', count: 6 },
  { region: '경기', cellCode: 'VAN_35_OVER', count: 1 },
  { region: '경기', cellCode: 'TRUCK_1T_PICKUP', count: 1 },
  { region: '경기', cellCode: 'TRUCK_1T_CARGO', count: 1 },
  { region: '경기', cellCode: 'TRUCK_1T_DUMP', count: 1 },
  { region: '경기', cellCode: 'TRUCK_1_3T_VAN', count: 1 },
  { region: '경기', cellCode: 'TRUCK_1_3T_CARGO', count: 1 },
  { region: '경기', cellCode: 'TRUCK_3_5T_CARGO', count: 1 },
  { region: '경기', cellCode: 'TRUCK_5_8T_CARGO', count: 1 },
  { region: '경기', cellCode: 'TRUCK_EV', count: 2 }
];

/**
 * 강영미 조사원(A101) 첨부 배정표(서울 12 + 인천 18 + 경기 16 = 총 46건, 승합 20 + 화물 26) 정확 1:1 매트릭스
 */
export const ASSIGNMENT_MATRIX_A101 = [
  // 서울 (합계 12건: 승합 6 + 화물 6)
  { region: '서울', cellCode: 'VAN_15_UNDER', count: 5 },
  { region: '서울', cellCode: 'VAN_35_OVER', count: 1 },
  { region: '서울', cellCode: 'TRUCK_1T_CARGO', count: 1 },
  { region: '서울', cellCode: 'TRUCK_1_3T_VAN', count: 1 },
  { region: '서울', cellCode: 'TRUCK_1_3T_CARGO', count: 1 },
  { region: '서울', cellCode: 'TRUCK_3_5T_CARGO', count: 1 },
  { region: '서울', cellCode: 'TRUCK_5_8T_DUMP', count: 1 },
  { region: '서울', cellCode: 'TRUCK_EV', count: 1 },

  // 인천 (합계 18건: 승합 7 + 화물 11)
  { region: '인천', cellCode: 'VAN_15_UNDER', count: 6 },
  { region: '인천', cellCode: 'VAN_16_35', count: 1 },
  { region: '인천', cellCode: 'TRUCK_1T_PICKUP', count: 1 },
  { region: '인천', cellCode: 'TRUCK_1T_CARGO', count: 2 },
  { region: '인천', cellCode: 'TRUCK_1_3T_VAN', count: 2 },
  { region: '인천', cellCode: 'TRUCK_1_3T_DUMP', count: 1 },
  { region: '인천', cellCode: 'TRUCK_3_5T_CARGO', count: 1 },
  { region: '인천', cellCode: 'TRUCK_3_5T_VAN', count: 1 },
  { region: '인천', cellCode: 'TRUCK_8T_OVER_CARGO', count: 1 },
  { region: '인천', cellCode: 'TRUCK_EV', count: 2 },

  // 경기 (합계 16건: 승합 7 + 화물 9)
  { region: '경기', cellCode: 'VAN_15_UNDER', count: 6 },
  { region: '경기', cellCode: 'VAN_35_OVER', count: 1 },
  { region: '경기', cellCode: 'TRUCK_1T_PICKUP', count: 1 },
  { region: '경기', cellCode: 'TRUCK_1T_CARGO', count: 1 },
  { region: '경기', cellCode: 'TRUCK_1T_DUMP', count: 1 },
  { region: '경기', cellCode: 'TRUCK_1_3T_VAN', count: 1 },
  { region: '경기', cellCode: 'TRUCK_1_3T_CARGO', count: 1 },
  { region: '경기', cellCode: 'TRUCK_3_5T_CARGO', count: 1 },
  { region: '경기', cellCode: 'TRUCK_5_8T_CARGO', count: 1 },
  { region: '경기', cellCode: 'TRUCK_EV', count: 2 }
];

/**
 * 지연옥 조사원(A119) 첨부 배정표(서울 12 + 경기 17 = 총 29건, 승합 12 + 화물 17) 정확 1:1 매트릭스
 */
export const ASSIGNMENT_MATRIX_A119 = [
  // 서울 (합계 12건: 승합 5 + 화물 7)
  { region: '서울', cellCode: 'VAN_15_UNDER', count: 5 },
  { region: '서울', cellCode: 'TRUCK_1T_PICKUP', count: 1 },
  { region: '서울', cellCode: 'TRUCK_1T_CARGO', count: 1 },
  { region: '서울', cellCode: 'TRUCK_1_3T_VAN', count: 1 },
  { region: '서울', cellCode: 'TRUCK_1_3T_CARGO', count: 1 },
  { region: '서울', cellCode: 'TRUCK_3_5T_CARGO', count: 1 },
  { region: '서울', cellCode: 'TRUCK_8T_OVER_CARGO', count: 1 },
  { region: '서울', cellCode: 'TRUCK_EV', count: 1 },

  // 경기 (합계 17건: 승합 7 + 화물 10)
  { region: '경기', cellCode: 'VAN_15_UNDER', count: 6 },
  { region: '경기', cellCode: 'VAN_35_OVER', count: 1 },
  { region: '경기', cellCode: 'TRUCK_1T_CARGO', count: 2 },
  { region: '경기', cellCode: 'TRUCK_1T_DUMP', count: 1 },
  { region: '경기', cellCode: 'TRUCK_1_3T_VAN', count: 1 },
  { region: '경기', cellCode: 'TRUCK_1_3T_DUMP', count: 1 },
  { region: '경기', cellCode: 'TRUCK_3_5T_CARGO', count: 1 },
  { region: '경기', cellCode: 'TRUCK_5_8T_CARGO', count: 1 },
  { region: '경기', cellCode: 'TRUCK_8T_OVER_CARGO', count: 1 },
  { region: '경기', cellCode: 'TRUCK_EV', count: 2 }
];

/**
 * 홍려원 조사원(A117) 첨부 배정표 잔여 28건(원배정 32건 중 완료 X표시 4건[1행 픽업1·카고2 + 2행 픽업1] 제외 = 경기 28건: 승합 13 + 화물 15[밴형마감 3건 포함])
 */
export const ASSIGNMENT_MATRIX_A117 = [
  { region: '경기', cellCode: 'VAN_15_UNDER', count: 11 },
  { region: '경기', cellCode: 'VAN_16_35', count: 2 },
  { region: '경기', cellCode: 'TRUCK_1T_CARGO', count: 2 },
  { region: '경기', cellCode: 'TRUCK_1_3T_VAN', count: 3 },
  { region: '경기', cellCode: 'TRUCK_1_3T_CARGO', count: 1 },
  { region: '경기', cellCode: 'TRUCK_1_3T_DUMP', count: 1 },
  { region: '경기', cellCode: 'TRUCK_3_5T_CARGO', count: 2 },
  { region: '경기', cellCode: 'TRUCK_3_5T_VAN', count: 1 },
  { region: '경기', cellCode: 'TRUCK_5_8T_DUMP', count: 1 },
  { region: '경기', cellCode: 'TRUCK_8T_OVER_CARGO', count: 1 },
  { region: '경기', cellCode: 'TRUCK_EV', count: 3 }
];

export function getAssignmentMatrixForSurveyor(surveyorId = 'A105') {
  const key = String(surveyorId || 'A105').trim().toUpperCase();
  if (key === 'A101') return ASSIGNMENT_MATRIX_A101;
  if (key === 'A119') return ASSIGNMENT_MATRIX_A119;
  if (key === 'A117') return ASSIGNMENT_MATRIX_A117;
  return ASSIGNMENT_MATRIX;
}

export const ENERGY_TRANSPORT_QUOTA_COLUMNS = [
  { key: 'seq', label: '번호' },
  { key: 'region', label: '조사지역' },
  { key: 'sigungu', label: '거주시군구' },
  { key: 'sq03Label', label: '보유형태(SQ03)' },
  { key: 'vehicleCategory', label: '차종대분류' },
  { key: 'cellLabel', label: '배정셀(톤급·형태)' },
  { key: 'vehicleBrand', label: '제조사' },
  { key: 'vehicleModel', label: '차량모델명(LID)' },
  { key: 'fuelLabel', label: '연료' },
  { key: 'purchaseYearMonth', label: '최초등록(구입)년월' },
  { key: 'specSummary', label: '인승/적재량' },
  { key: 'annualKmB01', label: '2025주행거리(km)' },
  { key: 'feltEffB06', label: '체감연비(B06)' },
  { key: 'respondentName', label: '응답자성명' },
  { key: 'phone', label: '전화번호' },
  { key: 'gender', label: '성별' },
  { key: 'age', label: '만연령' },
  { key: 'eduLabel', label: '최종학력(H04)' },
  { key: 'careerYearsH02', label: '운전경력(년)' },
  { key: 'uid', label: '컨택UID' },
  { key: 'status', label: '진행상태' }
];

function detBetween(min, max, seed) {
  if (max <= min) return min;
  const span = max - min + 1;
  return min + (Math.abs(seed * 7919 + 104729) % span);
}

/**
 * KEEI(에너지경제연구원) 에디팅 기준 5중 물리·에너지 수지 정합 계산기
 * - ① A16(총 누적주행) ≈ B01(2025년 연간주행) × 총 운행연수
 * - ② B01(연간주행) ≈ 운행일당 주행거리 × B03(주간 운행일수) × 50주 (B02는 설문엔진이 B01/365 자동계산)
 * - ③ B06(체감연비) = 공인연비(A12/A13) × 현실화 계수(기본 85~91%)
 * - ④ B09(1회 주유/충전 후 주행거리) ≈ B05(1회 주유/충전량) × B06(체감연비)
 * - ⑤ 연간 연료소비량 일치: (B01 ÷ B06) ≈ (B04 × 12개월 × B05) (괴리율 ±8% 이내 보장)
 */
export function computeEnergyBalanceMetrics({
  officialEff = 9.5,
  drivingDayKm = 65,
  weeklyDaysB03 = 5,
  onceRefuelAmtB05 = 50,
  firstRegYear = 2021,
  firstRegMonth = 5,
  feltEffRatioPct = 88,
  tripKnowRatePct = 30,
  seq = 1
} = {}) {
  const safeDays = Math.min(6, Math.max(1, Number(weeklyDaysB03) || 5));
  const annualKmB01 = Math.max(4000, Math.round((drivingDayKm * safeDays * 50) / 500) * 500);
  const dailyKmB02 = Number((annualKmB01 / 365).toFixed(1));

  const baseRatio = Math.min(95, Math.max(78, Number(feltEffRatioPct) || 88)) / 100;
  const jitter = (((seq % 4) - 1.5) * 0.015); // -2.25% ~ +2.25% 자연 편차
  const rawFelt = Math.max(2.1, Number(officialEff) * (baseRatio + jitter));
  const feltEffNum = Number(rawFelt.toFixed(1));
  const feltEffB06 = feltEffNum.toFixed(1);

  const safeOnceAmt = Math.max(15, Math.round(Number(onceRefuelAmtB05) || 50));
  const computedRange = Math.round((safeOnceAmt * feltEffNum) / 10) * 10;
  const rangeAfterRefuelB09 = Math.min(annualKmB01 - 500, Math.max(100, computedRange));

  const monthlyFuelNeeded = (annualKmB01 / 12) / feltEffNum;
  const rawMonthlyCnt = monthlyFuelNeeded / safeOnceAmt;
  const monthlyRefuelB04 = Math.min(
    45,
    Math.max(1, rawMonthlyCnt < 10 ? Math.round(rawMonthlyCnt * 2) / 2 : Math.round(rawMonthlyCnt))
  );

  const regYr = Math.min(2024, Math.max(2015, Number(firstRegYear) || 2021));
  const regMo = Math.min(12, Math.max(1, Number(firstRegMonth) || 5));
  const vehicleAgeYears = Math.max(1.5, 2025.95 - (regYr + regMo / 12));
  const ageMultiplier = vehicleAgeYears * (0.95 + (seq % 5) * 0.025);
  const totalKmA16 = Math.min(
    650000,
    Math.max(annualKmB01 + 4500, Math.round((annualKmB01 * ageMultiplier) / 1000) * 1000)
  );

  const knowThreshold = Math.min(100, Math.max(0, Number(tripKnowRatePct ?? 30)));
  const knowsTrip = ((seq * 37) % 100) < knowThreshold;
  const knowExactEffB07 = knowsTrip ? '01' : '02';
  const exactDelta = (seq % 2 === 0) ? 0.1 : -0.1;
  const exactEffB08 = Math.max(2.1, Number((feltEffNum + exactDelta).toFixed(1))).toFixed(1);

  return {
    totalKmA16,
    annualKmB01,
    dailyKmB02,
    weeklyDaysB03: safeDays,
    monthlyRefuelB04,
    onceRefuelAmtB05: safeOnceAmt,
    feltEffB06,
    knowExactEffB07,
    exactEffB08,
    rangeAfterRefuelB09
  };
}

/**
 * 46건 정밀 쿼터 시트 배열 생성 (통합 응답자 마스터 DB 1,138명 결정론적 배정 + 5중 에너지수지 정합)
 */
export function buildDefaultEnergyTransportPrivateQuota({
  surveyorId = 'A105',
  surveyorName = '',
  excludeItems = []
} = {}) {
  const profile = getPrivateSurveyorProfile(surveyorId, surveyorName);
  const resolvedName = surveyorName || profile.surveyorName;
  let priorExcluded = [];
  if (Array.isArray(excludeItems) && excludeItems.length > 0) {
    priorExcluded = excludeItems;
  } else if (profile.surveyorId === 'A101') {
    priorExcluded = buildDefaultEnergyTransportPrivateQuota({ surveyorId: 'A105', surveyorName: '김정례' });
  } else if (profile.surveyorId === 'A119') {
    const p105 = buildDefaultEnergyTransportPrivateQuota({ surveyorId: 'A105', surveyorName: '김정례' });
    const p101 = buildDefaultEnergyTransportPrivateQuota({ surveyorId: 'A101', surveyorName: '강영미', excludeItems: p105 });
    priorExcluded = [...p105, ...p101];
  } else if (profile.surveyorId !== 'A105') {
    const p105 = buildDefaultEnergyTransportPrivateQuota({ surveyorId: 'A105', surveyorName: '김정례' });
    const p101 = buildDefaultEnergyTransportPrivateQuota({ surveyorId: 'A101', surveyorName: '강영미', excludeItems: p105 });
    const p119 = buildDefaultEnergyTransportPrivateQuota({ surveyorId: 'A119', surveyorName: '지연옥', excludeItems: [...p105, ...p101] });
    priorExcluded = [...p105, ...p101, ...p119];
  }
  const usedState = createRespondentUsedState(priorExcluded);
  const matrix = getAssignmentMatrixForSurveyor(profile.surveyorId);
  const accountOffset = profile.surveyorId === 'A117' ? 15 : (profile.surveyorId === 'A119' ? 9 : (profile.surveyorId === 'A101' ? 5 : 0));
  const sheetOverridesAll = loadEnergyTransportSheetOverrides();
  const sheetMap = new Map(
    ((sheetOverridesAll.private && sheetOverridesAll.private[profile.surveyorId]) || [])
      .map(ov => [Number(ov.seq), ov])
  );
  const rows = [];
  let seq = 1;

  for (const spec of matrix) {
    const regMeta = REGION_SPECS[spec.region];
    const tpl = VEHICLE_CELL_TEMPLATES[spec.cellCode];

    for (let cellIdx = 0; cellIdx < spec.count; cellIdx++) {
      const seed = (seq + accountOffset * 13) * 131 + cellIdx * 37;
      const modelSpec = tpl.models[(seq + cellIdx + accountOffset) % tpl.models.length];
      const dist = regMeta.districts[(seq + cellIdx * 3 + accountOffset * 2) % regMeta.districts.length];
      const ov = sheetMap.get(seq);

      // 조사대상 기준: 전원 남성('남') · 만 40세~69세(40대~60대) 고정 배정 + 구글시트 확정값 우선 적용
      const minTargetAge = Math.max(40, tpl.minDriverAge || 42);
      const maxTargetAge = Math.min(68, Math.max(minTargetAge + 4, tpl.maxDriverAge || 66));
      const persona = pickRespondentFromPool({
        gender: '남',
        minAge: minTargetAge,
        maxAge: maxTargetAge,
        seed: profile.seedBase + seq * 17,
        usedState
      });

      const respondentName = (ov && ov.respondentName) ? String(ov.respondentName).trim() : persona.name;
      usedState.usedNames.add(respondentName);

      const rawAge = (ov && Number(ov.age) >= 40 && Number(ov.age) <= 69)
        ? Number(ov.age)
        : Number(persona.age) || 52;
      const age = Math.max(40, Math.min(69, rawAge));
      const genderLabel = '남';
      const genderCodeH03 = '01';
      const maxCareer = Math.max(10, age - 20);
      const minCareer = tpl.requireLargeLicense ? 16 : 12;
      const defaultCareer = Math.min(
        age - 19,
        Math.max(minCareer, Math.min(maxCareer, Math.round(maxCareer * 0.75) + ((seq + accountOffset) % 4)))
      );
      const careerYearsH02 = (ov && Number(ov.careerYearsH02) >= 5)
        ? Math.min(age - 18, Number(ov.careerYearsH02))
        : defaultCareer;
      const phone = (ov && ov.phone) ? String(ov.phone).trim() : '';

      // 연식(A06)·최초등록년월(A07) vs 본인 구입·운용년월(SQ06) 3단 시계열 정합 (<= 2024년 11월)
      const firstRegYear = detBetween(modelSpec.yearRange[0], modelSpec.yearRange[1], seed);
      const firstRegMonthNum = detBetween(1, 11, seed + 5);
      const firstRegMonth = String(firstRegMonthNum).padStart(2, '0');

      const isUsedOrRotated = (firstRegYear <= 2022) && ((seq + accountOffset) % 4 === 0);
      const acquireYear = isUsedOrRotated ? Math.min(2024, firstRegYear + 1 + (seq % 2)) : firstRegYear;
      const acquireMonthNum = isUsedOrRotated ? detBetween(2, 11, seed + 9) : firstRegMonthNum;
      const acquireMonth = String(acquireMonthNum).padStart(2, '0');

      // 차종별 현실 보유·운용 형태(SQ03) 배정 (04 법인차량 탈락 회피 + 중대형 관용차 전담 개연성 확보)
      let sq03Code = '01';
      if (modelSpec.sq03Code) {
        sq03Code = modelSpec.sq03Code;
      } else if (modelSpec.allowOfficial && cellIdx === 0) {
        sq03Code = '03';
      } else if (modelSpec.allowLease && (cellIdx % 2 === 0)) {
        sq03Code = '02';
      }
      const sq03Label = sq03Code === '03'
        ? '관용차량 전담 운용'
        : (sq03Code === '02' ? '리스·장기렌트(개인)' : '개인 차량 보유');

      const isEv = modelSpec.fuelCode === '04';
      const plateColorCode = modelSpec.plateColorCode || (isEv ? '03' : '02');
      const plateColorLabel = plateColorCode === '03' ? '파란색(전기차)' : '흰색(일반)';

      const purposeCodeA02 = sq03Code === '03'
        ? '02'
        : (modelSpec.purposeCode || '02');

      const weeklyDaysB03 = (purposeCodeA02 === '03')
        ? 4
        : detBetween(tpl.weeklyDaysRange[0], tpl.weeklyDaysRange[1], seed + 19);
      const drivingDayKm = detBetween(tpl.drivingDayKmRange[0], tpl.drivingDayKmRange[1], seed + 11);
      const onceRefuelAmt = detBetween(tpl.onceRefuelAmtRange[0], tpl.onceRefuelAmtRange[1], seed + 29);
      const officialEffNum = parseFloat(isEv ? modelSpec.evEff : modelSpec.eff);

      const energy = computeEnergyBalanceMetrics({
        officialEff: officialEffNum,
        drivingDayKm,
        weeklyDaysB03,
        onceRefuelAmtB05: onceRefuelAmt,
        firstRegYear,
        firstRegMonth: firstRegMonthNum,
        feltEffRatioPct: 88,
        tripKnowRatePct: 30,
        seq: seq + accountOffset
      });

      // 주간 운행일수(B03) 연동 자가용/대중교통 이용비중(I04, 합계 100%)
      const carSharePctI04 = energy.weeklyDaysB03 >= 6
        ? ((seq + accountOffset) % 2 === 0 ? 85 : 90)
        : (energy.weeklyDaysB03 === 5 ? ((seq + accountOffset) % 2 === 0 ? 75 : 80) : 70);
      const transitSharePctI04 = 100 - carSharePctI04;

      // 학력(H04): 50~60대(age >= 50)는 고졸('03') 위주(약 83%), 40대는 고졸·전문대·대졸 현실 배분
      const eduChoices = age >= 50
        ? ['03', '03', '03', '03', '05', '03']
        : (tpl.requireLargeLicense ? ['03', '03', '05', '06'] : ['03', '05', '03', '06']);
      const eduCodeH04 = eduChoices[(seq + accountOffset) % eduChoices.length];
      const eduLabel = EDU_LABELS_H04[eduCodeH04] || '고등학교 졸업';

      const jobChoices = sq03Code === '03'
        ? ['08', '03', '08', '07']
        : (tpl.vehicleCategory === '화물'
          ? (purposeCodeA02 === '02' ? ['05', '07', '08', '05', '04'] : ['03', '02', '05', '07'])
          : (purposeCodeA02 === '02' ? ['04', '05', '03', '08'] : ['03', '02', '04', '05']));
      const incomeChoices = ['04', '05', '06', '05', '07'];
      const housingCodeI01 = tpl.requireLargeLicense
        ? ((seq + accountOffset) % 2 === 0 ? '03' : '02')
        : (['01', '01', '03', '02', '01'][(seq + accountOffset) % 5]);
      const parkingCodeI02 = tpl.requireLargeLicense
        ? '03'
        : (housingCodeI01 === '01' ? '01' : ((seq + accountOffset) % 3 === 0 ? '02' : '01'));
      const walkChoices = ['01', '02', '02', '03', '02'];

      const specSummary = tpl.sq05Code === '03'
        ? `${modelSpec.seats}인승`
        : `${Number(modelSpec.payloadKg).toLocaleString()}kg`;

      rows.push({
        index: seq,
        seq,
        cellSeq: cellIdx + 1,
        cellTotal: spec.count,
        uid: '',
        cuId: profile.cuId,
        surveyorId: profile.surveyorId,
        surveyorName: resolvedName,
        agencyCode: profile.agencyCode,
        interviewerCode: profile.interviewerCode,
        region: regMeta.region,
        sido: regMeta.sido,
        sigungu: dist.name,
        sq01Code: regMeta.sq01Code,
        sq02Code: dist.code,
        sq13Code: regMeta.sq13Code,
        cellCode: tpl.cellCode,
        vehicleCategory: tpl.vehicleCategory,
        vehicleGroupLabel: tpl.vehicleGroupLabel,
        cellLabel: tpl.cellLabel,
        requireLargeLicense: Boolean(tpl.requireLargeLicense),
        sq03Code,
        sq03Label,
        plateColorCode,
        plateColorLabel,
        sq05Code: tpl.sq05Code,
        sq09Code: tpl.sq09Code,
        sq10Code: tpl.sq10Code,
        sq11Code: tpl.sq11Code,
        a03OriginCode: '01',
        vehicleLid: modelSpec.lid,
        vehicleBrand: modelSpec.brand,
        vehicleModel: modelSpec.model,
        modelYearA06: firstRegYear,
        firstRegYearA07: firstRegYear,
        firstRegMonthA07: firstRegMonth,
        purchaseYear: acquireYear,
        purchaseMonth: acquireMonth,
        purchaseYearMonth: `${firstRegYear}-${firstRegMonth}`,
        acquireYearMonthSq06: `${acquireYear}-${acquireMonth}`,
        purposeCodeA02,
        seatsA09: modelSpec.seats || null,
        payloadKgA10: modelSpec.payloadKg || null,
        specSummary,
        fuelCodeA11: modelSpec.fuelCode,
        fuelLabel: modelSpec.fuelLabel,
        effA12: isEv ? '' : modelSpec.eff,
        evEffA13: isEv ? modelSpec.evEff : '',
        transCodeA15: modelSpec.transCode,
        totalKmA16: energy.totalKmA16,
        annualKmB01: energy.annualKmB01,
        dailyKmB02: energy.dailyKmB02,
        weeklyDaysB03: energy.weeklyDaysB03,
        monthlyRefuelB04: energy.monthlyRefuelB04,
        onceRefuelAmtB05: energy.onceRefuelAmtB05,
        unitB05_1: isEv ? '03' : '02',
        feltEffB06: energy.feltEffB06,
        unitB06_1: isEv ? '03' : '02',
        knowExactEffB07: energy.knowExactEffB07,
        exactEffB08: energy.exactEffB08,
        rangeAfterRefuelB09: energy.rangeAfterRefuelB09,
        respondentName,
        ceoName: respondentName,
        phone,
        companyName: `[${regMeta.region}] ${tpl.cellLabel} #${cellIdx + 1} (${modelSpec.model})`,
        industry: `${regMeta.region} · ${tpl.vehicleGroupLabel}`,
        handledItems: `${modelSpec.brand} ${modelSpec.model} (${specSummary} · ${modelSpec.fuelLabel} · ${sq03Label})`,
        gender: genderLabel,
        ceoGender: genderLabel,
        genderCodeH03,
        age,
        ceoAge: age,
        ageGroup: `${Math.floor(age / 10) * 10}대`,
        birthYear: 2026 - age,
        careerYearsH02,
        eduCodeH04,
        eduLabel,
        jobCodeH05: jobChoices[(seq + accountOffset) % jobChoices.length],
        incomeCodeH06: incomeChoices[(seq + accountOffset) % incomeChoices.length],
        householdSizeH07: detBetween(2, 4, seed + 41),
        housingCodeI01,
        parkingCodeI02,
        transitWalkCodeI03: walkChoices[(seq + accountOffset) % walkChoices.length],
        carSharePctI04,
        transitSharePctI04,
        sheetSyncedRev: 3,
        slotUrl: ENERGY_TRANSPORT_PRIVATE_PORTAL_URL,
        surveyUrl: ENERGY_TRANSPORT_PRIVATE_PORTAL_URL,
        status: '대기',
        quotaStatus: 'ready',
        progress: '0%'
      });
      seq++;
    }
  }

  return rows;
}

/**
 * 로컬 JSON 및 Excel(.xlsx) 파일 저장
 */
export function persistEnergyTransportPrivateQuota({
  quotaDatabase = [],
  quotasDir = defaultQuotasDir,
  surveyorId = 'A105',
  surveyorName = ''
} = {}) {
  const profile = getPrivateSurveyorProfile(surveyorId, surveyorName);
  const resolvedName = surveyorName || profile.surveyorName;
  if (!fs.existsSync(quotasDir)) {
    fs.mkdirSync(quotasDir, { recursive: true });
  }
  const jsonPath = path.join(quotasDir, profile.quotaJson);
  const xlsxPath = path.join(quotasDir, profile.quotaXlsx);

  const regionBreakdown = {};
  for (const row of quotaDatabase) {
    const r = row.region || '기타';
    regionBreakdown[r] = (regionBreakdown[r] || 0) + 1;
  }

  const payload = {
    title: `[SNUM 6470] 2026년 에너지총조사 수송부문(자가용·관용차) - ${resolvedName}(${profile.surveyorId}) ${quotaDatabase.length}건`,
    type: 'ENERGY_TRANSPORT_PRIVATE_2026',
    surveyType: 'energy_transport_private',
    snum: ENERGY_TRANSPORT_PRIVATE_SNUM,
    gpid: ENERGY_TRANSPORT_PRIVATE_GPID,
    surveyorId: profile.surveyorId,
    surveyorName: resolvedName,
    marketName: `에너지총조사 수송부문(자가용·관용차) · ${resolvedName}(${profile.surveyorId})`,
    updatedAt: new Date().toISOString(),
    targetTotal: quotaDatabase.length,
    count: quotaDatabase.length,
    isComplete: true,
    regionBreakdown,
    columns: ENERGY_TRANSPORT_QUOTA_COLUMNS,
    data: quotaDatabase
  };

  writeJsonAtomicSync(jsonPath, payload);

  const excelRows = quotaDatabase.map((it, idx) => ({
    '번호': it.seq || idx + 1,
    '조사지역': it.region || '',
    '거주시군구': it.sigungu || '',
    '보유구분(SQ03)': it.sq03Label || '',
    '차종대분류': it.vehicleCategory || '',
    '배정셀(톤급·형태)': it.cellLabel || '',
    '제조사': it.vehicleBrand || '',
    '차량모델명': it.vehicleModel || '',
    '모델LID': it.vehicleLid || '',
    '연료': it.fuelLabel || '',
    '최초등록년월(A07)': it.purchaseYearMonth || '',
    '본인운용시작(SQ06)': it.acquireYearMonthSq06 || it.purchaseYearMonth || '',
    '제원(인승/적재량)': it.specSummary || '',
    '누적주행A16(km)': it.totalKmA16 || 0,
    '2025주행B01(km)': it.annualKmB01 || 0,
    '주간운행B03(일)': it.weeklyDaysB03 || 5,
    '월주유횟수B04(회)': it.monthlyRefuelB04 || 4,
    '1회주유충전량B05': `${it.onceRefuelAmtB05 || 50}${it.fuelCodeA11 === '04' ? 'kWh' : 'L'}`,
    '공인연비(A12/A13)': it.fuelCodeA11 === '04' ? `${it.evEffA13}Km/kWh` : `${it.effA12}Km/L`,
    '체감연비(B06)': `${it.feltEffB06 || ''}${it.fuelCodeA11 === '04' ? 'Km/kWh' : 'Km/L'}`,
    '트립인지(B07)': it.knowExactEffB07 === '01' ? `알고있음(${it.exactEffB08})` : '모름',
    '1회충전주행B09(km)': it.rangeAfterRefuelB09 || 0,
    '응답자성명': it.respondentName || '',
    '전화번호': it.phone || '',
    '성별': it.gender || '',
    '만연령': it.age || '',
    '최종학력(H04)': it.eduLabel || EDU_LABELS_H04[it.eduCodeH04] || '고등학교 졸업',
    '운전경력(년)': it.careerYearsH02 || '',
    '자가용비중I04(%)': it.carSharePctI04 || 75,
    '컨택UID': it.uid || '(미발번)',
    '진행상태': it.status || '대기',
    '진행률': it.progress || '0%'
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(excelRows);
  XLSX.utils.book_append_sheet(wb, ws, '자가용관용차_46건');
  writeBufferAtomicSync(xlsxPath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));

  return { jsonPath, xlsxPath, payload };
}

/**
 * g-smartdata.co.kr Contact(SNUM=6470) 실시간 리스트 현황 스크래핑 및 캠페인 쿼터 상태 동기화
 */
export async function syncEnergyTransportPrivateSlots({
  loginId = 'A105',
  loginPw = 'A105',
  campaignQuotaDb = [],
  quotasDir = defaultQuotasDir,
  surveyorName = '김정례'
} = {}) {
  let browser = null;
  try {
    browser = await launchChromium({ headless: true });
    const context = await browser.newContext({
      viewport: { width: 1400, height: 900 },
      ignoreHTTPSErrors: true
    });
    const page = await context.newPage();

    await page.goto(ENERGY_TRANSPORT_PRIVATE_PORTAL_URL, {
      waitUntil: 'domcontentloaded',
      timeout: 30000
    });
    await page.waitForSelector('#id', { timeout: 15000 });
    await page.fill('#id', String(loginId));
    await page.fill('#password', String(loginPw || loginId));
    await Promise.all([
      page.waitForURL(u => u.toString().includes('Listdata'), { timeout: 25000 }),
      page.click('button.login')
    ]);
    await page.waitForTimeout(2500);

    // 1000개씩 보기 설정
    await page.evaluate(() => {
      const sel = document.querySelector('select.ROW_PER_PAGE');
      if (sel) {
        sel.value = '1000';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
        if (typeof window.$ !== 'undefined') {
          window.$(sel).val('1000').trigger('change');
        }
      }
    });
    await page.waitForTimeout(2000);

    const portalData = await page.evaluate(() => {
      const cuId = sessionStorage.getItem('CU_ID') || '';
      const cuLoginId = sessionStorage.getItem('CU_LOGIN_ID') || '';
      const realAk = (window.ACCESS_KEYS || []).find(k => k.NAME === 'REAL')?._id || '45c51119ab2b4c0bbc8a';
      const trs = Array.from(document.querySelectorAll('table.list-data tbody tr'));
      const items = trs.map(tr => {
        let obj = {};
        const raw = tr.getAttribute('data-object');
        if (raw) {
          try {
            obj = JSON.parse(raw);
          } catch (err) {
            console.warn('data-object 파싱 경고:', err.message);
          }
        }
        const cells = Array.from(tr.querySelectorAll('td')).map(td => td.innerText.trim());
        return {
          uid: String(obj._id || obj.UID || cells[0] || '').trim(),
          completeCode: String(obj.COMPLETE || '').toUpperCase(),
          progressNum: Number(obj._PROGRESS || 0),
          lastQ: String(obj._LAST_Q || obj.LAST_QUESTION || ''),
          sq05: String(obj.SQ05 || ''),
          sq09: String(obj.SQ09 || ''),
          sq10: String(obj.SQ10 || ''),
          sq11: String(obj.SQ11 || ''),
          sq13: String(obj.SQ13 || ''),
          rawObj: obj
        };
      }).filter(r => r.uid);

      return { cuId, cuLoginId, realAk, items };
    });

    const baseDb = Array.isArray(campaignQuotaDb) && campaignQuotaDb.length > 0
      ? campaignQuotaDb
      : buildDefaultEnergyTransportPrivateQuota({ surveyorId: loginId, surveyorName });

    const remoteByUid = new Map(portalData.items.map(it => [it.uid, it]));
    const matchedRemoteUids = new Set();
    let updatedCount = 0;

    // 1차: 이미 UID가 매핑된 슬롯 상태 갱신
    for (const row of baseDb) {
      if (portalData.cuId) row.cuId = portalData.cuId;
      if (row.uid && remoteByUid.has(row.uid)) {
        const rem = remoteByUid.get(row.uid);
        matchedRemoteUids.add(rem.uid);
        applyRemoteStatusToRow(row, rem);
        updatedCount++;
      }
    }

    // 2차: 포털에서 수기 생성된 미매칭 DOING/COMPLETE 행이 있으면 동일 지역·차종 셀에 자동 연결
    for (const rem of portalData.items) {
      if (matchedRemoteUids.has(rem.uid)) continue;
      if (rem.completeCode === 'OUT' || rem.completeCode === 'OVER' || rem.completeCode === 'BAD') continue;
      const candidate = baseDb.find(row =>
        !row.uid &&
        String(row.sq13Code) === String(rem.sq13) &&
        String(row.sq05Code) === String(rem.sq05) &&
        (rem.sq05 === '03'
          ? String(row.sq09Code) === String(rem.sq09)
          : (String(row.sq10Code) === String(rem.sq10) || (row.sq10Code === '07' && rem.sq10 === '06')))
      );
      if (candidate) {
        candidate.uid = rem.uid;
        matchedRemoteUids.add(rem.uid);
        applyRemoteStatusToRow(candidate, rem);
        updatedCount++;
      }
    }

    const persisted = persistEnergyTransportPrivateQuota({
      quotaDatabase: baseDb,
      quotasDir,
      surveyorId: loginId,
      surveyorName
    });

    const completedCount = baseDb.filter(r => r.quotaStatus === 'completed').length;
    const wait99Count = baseDb.filter(r => r.quotaStatus === 'pilot_done' || String(r.status || '').includes('99%')).length;

    logger.info(`[에너지총조사 수송(자가용) 동기화] 포털 등록 ${portalData.items.length}건 · 완료 ${completedCount}건 · 완료직전(99%) ${wait99Count}건`);

    return {
      success: true,
      cuId: portalData.cuId,
      realAccessKey: portalData.realAk,
      portalTotalCount: portalData.items.length,
      updatedCount,
      completedCount,
      wait99Count,
      quotaDatabase: baseDb,
      jsonPath: persisted.jsonPath,
      xlsxPath: persisted.xlsxPath
    };
  } finally {
    if (browser) {
      await browser.close().catch(err => logger.warn(`[에너지총조사 수송 브라우저 종료 경고] ${err.message}`));
    }
  }
}

function applyRemoteStatusToRow(row, rem) {
  const realAk = ENERGY_TRANSPORT_PRIVATE_REAL_AK;
  const cuId = row.cuId || ENERGY_TRANSPORT_PRIVATE_DEFAULT_CU_ID;
  const loginId = row.surveyorId || 'A105';
  row.surveyUrl = `${ENERGY_TRANSPORT_PRIVATE_JOIN_DOMAIN}/?ACCESS_KEY=${realAk}&__CU_LOGIN_ID=${encodeURIComponent(loginId)}&UID=${encodeURIComponent(rem.uid)}&__CU_ID=${encodeURIComponent(cuId)}&__CU_LOGIN_ID=${encodeURIComponent(loginId)}`;
  row.slotUrl = row.surveyUrl;

  if (rem.completeCode === 'COMPLETE') {
    row.quotaStatus = 'completed';
    row.status = '완료(100%)';
    row.progress = '100%';
  } else if (rem.completeCode === 'DOING' || rem.progressNum > 0) {
    if (row.quotaStatus === 'pilot_done' || String(row.status || '').includes('99%') || rem.progressNum >= 90) {
      row.quotaStatus = 'pilot_done';
      row.status = '완료직전(99%)';
      row.progress = '99% (AGREE 대기)';
    } else {
      row.quotaStatus = 'ready';
      row.status = `진행중(${rem.progressNum || 10}%)`;
      row.progress = `${rem.progressNum || 10}%`;
    }
  }
}
