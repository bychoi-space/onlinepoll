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
import { writeJsonAtomicSync } from '../utils/atomic-file.js';
import {
  createRespondentUsedState,
  pickRespondentFromPool
} from '../utils/respondent-pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const defaultQuotasDir = path.join(rootDir, 'data', 'quotas');

export const ENERGY_TRANSPORT_PRIVATE_SNUM = 6470;
export const ENERGY_TRANSPORT_PRIVATE_GPID = 'GR20260827-1-001-03';
export const ENERGY_TRANSPORT_PRIVATE_PORTAL_URL = 'https://g-smartdata.co.kr/Contact/Login/?SNUM=6470';
export const ENERGY_TRANSPORT_PRIVATE_JOIN_DOMAIN = 'https://seolmoon.com';
export const ENERGY_TRANSPORT_PRIVATE_REAL_AK = '45c51119ab2b4c0bbc8a';
export const ENERGY_TRANSPORT_PRIVATE_TEST_AK = 'c1f673da55e247869e8c';
export const ENERGY_TRANSPORT_PRIVATE_DEFAULT_CU_ID = '42ebb030-d7a7-4a85-98c0-255192c17e94';
export const ENERGY_TRANSPORT_PRIVATE_QUOTA_JSON = 'quota_energy_transport_private_a105.json';
export const ENERGY_TRANSPORT_PRIVATE_QUOTA_XLSX = 'quota_energy_transport_private_a105.xlsx';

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
    minDriverAge: 31,
    maxDriverAge: 62,
    preferredGender: '',
    models: [
      { lid: '367', brand: '현대', model: 'STARIA (US4) DSL (11인승)', seats: 11, fuelCode: '02', fuelLabel: '경유', eff: '10.8', transCode: '01', yearRange: [2021, 2024], purposeCode: '02' },
      { lid: '341', brand: '현대', model: 'GRAND STAREX DSL (11인승)', seats: 11, fuelCode: '02', fuelLabel: '경유', eff: '9.8', transCode: '01', yearRange: [2017, 2021], purposeCode: '02' },
      { lid: '677', brand: '기아', model: 'CARNIVAL (KA4) 2.2 DSL (11인승)', seats: 11, fuelCode: '02', fuelLabel: '경유', eff: '11.4', transCode: '01', yearRange: [2020, 2024], purposeCode: '01' },
      { lid: '342', brand: '현대', model: 'GRAND STAREX DSL (12인승)', seats: 12, fuelCode: '02', fuelLabel: '경유', eff: '9.5', transCode: '01', yearRange: [2018, 2021], purposeCode: '02' },
      { lid: '375', brand: '현대', model: 'STARIA (US4) LPG (11인승)', seats: 11, fuelCode: '03', fuelLabel: 'LPG', eff: '7.0', transCode: '01', yearRange: [2022, 2024], purposeCode: '02' },
      { lid: '349', brand: '현대', model: 'SOLATI (15인승)', seats: 15, fuelCode: '02', fuelLabel: '경유', eff: '8.9', transCode: '01', yearRange: [2018, 2023], purposeCode: '02', allowOfficial: true }
    ],
    annualKmRange: [14000, 26000],
    dailyKmRange: [42, 75],
    weeklyDaysRange: [5, 6],
    monthlyRefuelRange: [3, 5],
    onceRefuelAmtRange: [48, 60],
    rangeAfterRefuel: [460, 580]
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
    minDriverAge: 38,
    maxDriverAge: 62,
    preferredGender: '남',
    models: [
      { lid: '314', brand: '현대', model: 'COUNTY (25인승)', seats: 25, fuelCode: '02', fuelLabel: '경유', eff: '6.8', transCode: '01', yearRange: [2018, 2023], purposeCode: '02', sq03Code: '03' }
    ],
    annualKmRange: [18000, 28000],
    dailyKmRange: [55, 85],
    weeklyDaysRange: [5, 5],
    monthlyRefuelRange: [4, 6],
    onceRefuelAmtRange: [65, 80],
    rangeAfterRefuel: [420, 500]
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
    minDriverAge: 42,
    maxDriverAge: 63,
    preferredGender: '남',
    models: [
      { lid: '385', brand: '현대', model: 'UNIVERSE (46인승)', seats: 46, fuelCode: '02', fuelLabel: '경유', eff: '4.8', transCode: '02', yearRange: [2018, 2023], purposeCode: '02', sq03Code: '03' }
    ],
    annualKmRange: [24000, 36000],
    dailyKmRange: [75, 110],
    weeklyDaysRange: [5, 5],
    monthlyRefuelRange: [5, 7],
    onceRefuelAmtRange: [120, 160],
    rangeAfterRefuel: [520, 640]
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
    minDriverAge: 30,
    maxDriverAge: 58,
    preferredGender: '남',
    models: [
      { lid: '2176', brand: 'KG모빌리티(구. 쌍용 포함)', model: 'KORANDO SPORTS 2.2 DSL', payloadKg: 400, fuelCode: '02', fuelLabel: '경유', eff: '11.2', transCode: '01', yearRange: [2017, 2021], purposeCode: '01' },
      { lid: '2149', brand: 'KG모빌리티(구. 쌍용 포함)', model: 'MUSSO SPORTS 2.2 DSL', payloadKg: 500, fuelCode: '02', fuelLabel: '경유', eff: '10.4', transCode: '01', yearRange: [2019, 2023], purposeCode: '02' },
      { lid: '1719', brand: '한국지엠(구. GM DAEWOO)', model: 'COLORADO 3.6', payloadKg: 450, fuelCode: '01', fuelLabel: '휘발유', eff: '8.3', transCode: '01', yearRange: [2020, 2023], purposeCode: '03' }
    ],
    annualKmRange: [13000, 22000],
    dailyKmRange: [40, 65],
    weeklyDaysRange: [5, 6],
    monthlyRefuelRange: [3, 4],
    onceRefuelAmtRange: [45, 58],
    rangeAfterRefuel: [450, 560]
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
    minDriverAge: 34,
    maxDriverAge: 64,
    preferredGender: '남',
    models: [
      { lid: '427', brand: '현대', model: 'PORTER DSL', payloadKg: 1000, fuelCode: '02', fuelLabel: '경유', eff: '9.6', transCode: '01', yearRange: [2017, 2023], purposeCode: '02' },
      { lid: '764', brand: '기아', model: 'BONGO 1T', payloadKg: 1000, fuelCode: '02', fuelLabel: '경유', eff: '9.4', transCode: '01', yearRange: [2018, 2023], purposeCode: '02' },
      { lid: '429', brand: '현대', model: 'PORTER LPG', payloadKg: 1000, fuelCode: '03', fuelLabel: 'LPG', eff: '6.5', transCode: '01', yearRange: [2023, 2024], purposeCode: '02' }
    ],
    annualKmRange: [16000, 28000],
    dailyKmRange: [50, 85],
    weeklyDaysRange: [5, 6],
    monthlyRefuelRange: [4, 6],
    onceRefuelAmtRange: [45, 55],
    rangeAfterRefuel: [380, 480]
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
    minDriverAge: 38,
    maxDriverAge: 63,
    preferredGender: '남',
    models: [
      { lid: '427', brand: '현대', model: 'PORTER DSL', payloadKg: 1000, fuelCode: '02', fuelLabel: '경유', eff: '8.9', transCode: '02', yearRange: [2018, 2023], purposeCode: '02' }
    ],
    annualKmRange: [15000, 24000],
    dailyKmRange: [48, 76],
    weeklyDaysRange: [5, 6],
    monthlyRefuelRange: [4, 6],
    onceRefuelAmtRange: [45, 55],
    rangeAfterRefuel: [360, 440]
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
    minDriverAge: 33,
    maxDriverAge: 60,
    preferredGender: '남',
    models: [
      { lid: '2246', brand: '르노코리아(구. 르노삼성)', model: 'MASTER VAN L', payloadKg: 1300, fuelCode: '02', fuelLabel: '경유', eff: '10.5', transCode: '02', yearRange: [2019, 2023], purposeCode: '02' },
      { lid: '2245', brand: '르노코리아(구. 르노삼성)', model: 'MASTER VAN S', payloadKg: 1200, fuelCode: '02', fuelLabel: '경유', eff: '10.8', transCode: '02', yearRange: [2019, 2023], purposeCode: '02' },
      { lid: '760', brand: '기아', model: 'BONGO 1.2 / 1.4T', payloadKg: 1200, fuelCode: '02', fuelLabel: '경유', eff: '8.8', transCode: '01', yearRange: [2018, 2023], purposeCode: '02' }
    ],
    annualKmRange: [20000, 34000],
    dailyKmRange: [65, 105],
    weeklyDaysRange: [5, 6],
    monthlyRefuelRange: [5, 7],
    onceRefuelAmtRange: [50, 65],
    rangeAfterRefuel: [440, 540]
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
    minDriverAge: 36,
    maxDriverAge: 62,
    preferredGender: '남',
    models: [
      { lid: '404', brand: '현대', model: '2.5T MIGHTY', payloadKg: 2500, fuelCode: '02', fuelLabel: '경유', eff: '7.4', transCode: '02', yearRange: [2018, 2023], purposeCode: '02' },
      { lid: '742', brand: '기아', model: '1.4T', payloadKg: 1400, fuelCode: '02', fuelLabel: '경유', eff: '8.6', transCode: '02', yearRange: [2018, 2022], purposeCode: '02' }
    ],
    annualKmRange: [22000, 35000],
    dailyKmRange: [70, 110],
    weeklyDaysRange: [5, 6],
    monthlyRefuelRange: [5, 8],
    onceRefuelAmtRange: [65, 85],
    rangeAfterRefuel: [450, 560]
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
    minDriverAge: 38,
    maxDriverAge: 62,
    preferredGender: '남',
    models: [
      { lid: '404', brand: '현대', model: '2.5T MIGHTY', payloadKg: 2500, fuelCode: '02', fuelLabel: '경유', eff: '6.9', transCode: '02', yearRange: [2018, 2023], purposeCode: '02' }
    ],
    annualKmRange: [18000, 28000],
    dailyKmRange: [60, 90],
    weeklyDaysRange: [5, 6],
    monthlyRefuelRange: [5, 7],
    onceRefuelAmtRange: [65, 85],
    rangeAfterRefuel: [420, 510]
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
    minDriverAge: 38,
    maxDriverAge: 62,
    preferredGender: '남',
    models: [
      { lid: '412', brand: '현대', model: '3.5T TRUCK', payloadKg: 3500, fuelCode: '02', fuelLabel: '경유', eff: '6.5', transCode: '02', yearRange: [2018, 2023], purposeCode: '02' },
      { lid: '414', brand: '현대', model: '4.5T TRUCK', payloadKg: 4500, fuelCode: '02', fuelLabel: '경유', eff: '5.8', transCode: '02', yearRange: [2017, 2022], purposeCode: '02' },
      { lid: '2521', brand: '타타대우(구. 대우상용)', model: '4.5T CARGO', payloadKg: 4500, fuelCode: '02', fuelLabel: '경유', eff: '5.7', transCode: '02', yearRange: [2018, 2023], purposeCode: '02' }
    ],
    annualKmRange: [28000, 44000],
    dailyKmRange: [90, 140],
    weeklyDaysRange: [5, 6],
    monthlyRefuelRange: [6, 9],
    onceRefuelAmtRange: [90, 130],
    rangeAfterRefuel: [500, 620]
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
    minDriverAge: 40,
    maxDriverAge: 62,
    preferredGender: '남',
    models: [
      { lid: '416', brand: '현대', model: '5T TRUCK', payloadKg: 5000, fuelCode: '02', fuelLabel: '경유', eff: '5.4', transCode: '02', yearRange: [2018, 2023], purposeCode: '02' },
      { lid: '2523', brand: '타타대우(구. 대우상용)', model: '5T CARGO', payloadKg: 5500, fuelCode: '02', fuelLabel: '경유', eff: '5.2', transCode: '02', yearRange: [2019, 2023], purposeCode: '02' }
    ],
    annualKmRange: [32000, 50000],
    dailyKmRange: [105, 160],
    weeklyDaysRange: [5, 6],
    monthlyRefuelRange: [7, 10],
    onceRefuelAmtRange: [120, 160],
    rangeAfterRefuel: [550, 680]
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
    minDriverAge: 42,
    maxDriverAge: 63,
    preferredGender: '남',
    models: [
      { lid: '418', brand: '현대', model: '8.5T CARGO', payloadKg: 8500, fuelCode: '02', fuelLabel: '경유', eff: '4.6', transCode: '02', yearRange: [2018, 2023], purposeCode: '02' },
      { lid: '2525', brand: '타타대우(구. 대우상용)', model: '8.5T CARGO', payloadKg: 8500, fuelCode: '02', fuelLabel: '경유', eff: '4.5', transCode: '02', yearRange: [2019, 2023], purposeCode: '02' }
    ],
    annualKmRange: [38000, 58000],
    dailyKmRange: [125, 185],
    weeklyDaysRange: [5, 6],
    monthlyRefuelRange: [8, 12],
    onceRefuelAmtRange: [160, 220],
    rangeAfterRefuel: [620, 760]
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
    minDriverAge: 32,
    maxDriverAge: 60,
    preferredGender: '남',
    models: [
      { lid: '428', brand: '현대', model: 'PORTER EV', payloadKg: 1000, fuelCode: '04', fuelLabel: '전기', evEff: '3.1', transCode: '04', yearRange: [2020, 2024], purposeCode: '02', plateColorCode: '03' },
      { lid: '765', brand: '기아', model: 'BONGO 1T EV', payloadKg: 1000, fuelCode: '04', fuelLabel: '전기', evEff: '3.1', transCode: '04', yearRange: [2020, 2024], purposeCode: '02', plateColorCode: '03' }
    ],
    annualKmRange: [14000, 22000],
    dailyKmRange: [45, 72],
    weeklyDaysRange: [5, 6],
    monthlyRefuelRange: [8, 14],
    onceRefuelAmtRange: [36, 48],
    rangeAfterRefuel: [180, 210]
  }
};

/**
 * 첨부 배정표(서울 12 + 인천 18 + 경기 16 = 총 46건) 정확 1:1 매트릭스 정의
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

export const ENERGY_TRANSPORT_QUOTA_COLUMNS = [
  { key: 'seq', label: '번호' },
  { key: 'region', label: '조사지역' },
  { key: 'sigungu', label: '거주시군구' },
  { key: 'vehicleCategory', label: '차종대분류' },
  { key: 'cellLabel', label: '배정셀(톤급·형태)' },
  { key: 'vehicleBrand', label: '제조사' },
  { key: 'vehicleModel', label: '차량모델명(LID)' },
  { key: 'fuelLabel', label: '연료' },
  { key: 'purchaseYearMonth', label: '최초등록(구입)년월' },
  { key: 'specSummary', label: '인승/적재량' },
  { key: 'annualKmB01', label: '2025주행거리(km)' },
  { key: 'respondentName', label: '응답자성명' },
  { key: 'gender', label: '성별' },
  { key: 'age', label: '만연령' },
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
 * 46건 정밀 쿼터 시트 배열 생성 (통합 응답자 마스터 DB 1,138명 결정론적 배정)
 */
export function buildDefaultEnergyTransportPrivateQuota({
  surveyorId = 'A105',
  surveyorName = '김정례'
} = {}) {
  const usedState = createRespondentUsedState();
  const rows = [];
  let seq = 1;

  for (const spec of ASSIGNMENT_MATRIX) {
    const regMeta = REGION_SPECS[spec.region];
    const tpl = VEHICLE_CELL_TEMPLATES[spec.cellCode];

    for (let cellIdx = 0; cellIdx < spec.count; cellIdx++) {
      const seed = seq * 131 + cellIdx * 37;
      const modelSpec = tpl.models[(seq + cellIdx) % tpl.models.length];
      const dist = regMeta.districts[(seq + cellIdx * 3) % regMeta.districts.length];

      // 승합 15인승 이하는 남/여 자연 혼합(남 80%, 여 20%), 화물/중대형승합은 남성 우선 배정
      const wantedGender = tpl.preferredGender || (seq % 5 === 0 ? '여' : '남');
      const persona = pickRespondentFromPool({
        gender: wantedGender,
        minAge: tpl.minDriverAge,
        maxAge: tpl.maxDriverAge,
        seed: 647000 + seq * 17,
        usedState
      });

      const age = Math.max(26, Math.min(72, Number(persona.age) || 45));
      const genderLabel = persona.gender === '여' ? '여' : '남';
      const genderCodeH03 = genderLabel === '여' ? '02' : '01';
      const maxCareer = Math.max(2, age - 19);
      const careerYearsH02 = Math.min(maxCareer, Math.max(4, Math.round(maxCareer * 0.65) + (seq % 4)));

      const purchaseYear = detBetween(modelSpec.yearRange[0], modelSpec.yearRange[1], seed);
      const purchaseMonthNum = detBetween(1, 11, seed + 5);
      const purchaseMonth = String(purchaseMonthNum).padStart(2, '0');
      const yearsOwned = Math.max(1.5, 2025.9 - (purchaseYear + purchaseMonthNum / 12));

      const rawAnnual = detBetween(tpl.annualKmRange[0], tpl.annualKmRange[1], seed + 11);
      const annualKmB01 = Math.round(rawAnnual / 500) * 500;
      const totalKmA16 = Math.max(annualKmB01 + 3500, Math.round((annualKmB01 * yearsOwned) / 1000) * 1000);
      const weeklyDaysB03 = detBetween(tpl.weeklyDaysRange[0], tpl.weeklyDaysRange[1], seed + 19);
      const computedDaily = Math.max(12, Math.round(annualKmB01 / (weeklyDaysB03 * 50)));
      const dailyKmB02 = Math.min(annualKmB01 - 100, computedDaily);

      const monthlyRefuelB04 = detBetween(tpl.monthlyRefuelRange[0], tpl.monthlyRefuelRange[1], seed + 23);
      const onceRefuelAmtB05 = detBetween(tpl.onceRefuelAmtRange[0], tpl.onceRefuelAmtRange[1], seed + 29);
      const isEv = modelSpec.fuelCode === '04';

      const officialEffNum = parseFloat(isEv ? modelSpec.evEff : modelSpec.eff);
      const feltDelta = ((seq % 3) - 1) * 0.3;
      const feltEffB06 = Math.max(2.0, Number((officialEffNum - 0.4 + feltDelta).toFixed(1))).toFixed(1);
      const rangeAfterRefuelB09 = Math.min(
        annualKmB01 - 500,
        Math.round(detBetween(tpl.rangeAfterRefuel[0], tpl.rangeAfterRefuel[1], seed + 31) / 10) * 10
      );

      const sq03Code = modelSpec.sq03Code || (modelSpec.allowOfficial && cellIdx === 0 ? '03' : '01');
      const sq03Label = sq03Code === '03' ? '관용차량 전담 운용' : '개인 차량 보유';
      const plateColorCode = modelSpec.plateColorCode || (isEv ? '03' : '02');
      const plateColorLabel = plateColorCode === '03' ? '파란색(전기차)' : '흰색(일반)';

      const carShareChoices = [70, 75, 80, 85, 90];
      const carSharePctI04 = carShareChoices[seq % carShareChoices.length];
      const transitSharePctI04 = 100 - carSharePctI04;

      const eduChoices = ['03', '05', '06', '06', '03'];
      const jobChoices = tpl.vehicleCategory === '화물'
        ? ['07', '08', '05', '04', '03']
        : ['03', '04', '05', '02', '08'];
      const incomeChoices = ['04', '05', '06', '05', '07'];
      const housingChoices = ['01', '01', '03', '02', '01'];
      const parkingChoices = ['01', '01', '03', '02', '01'];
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
        surveyorId,
        surveyorName,
        agencyCode: '1',
        interviewerCode: '105',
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
        purchaseYear,
        purchaseMonth,
        purchaseYearMonth: `${purchaseYear}-${purchaseMonth}`,
        purposeCodeA02: modelSpec.purposeCode || '02',
        seatsA09: modelSpec.seats || null,
        payloadKgA10: modelSpec.payloadKg || null,
        specSummary,
        fuelCodeA11: modelSpec.fuelCode,
        fuelLabel: modelSpec.fuelLabel,
        effA12: isEv ? '' : modelSpec.eff,
        evEffA13: isEv ? modelSpec.evEff : '',
        transCodeA15: modelSpec.transCode,
        totalKmA16,
        annualKmB01,
        dailyKmB02,
        weeklyDaysB03,
        monthlyRefuelB04,
        onceRefuelAmtB05,
        unitB05_1: isEv ? '03' : '02',
        feltEffB06,
        unitB06_1: isEv ? '03' : '02',
        knowExactEffB07: '02',
        rangeAfterRefuelB09,
        respondentName: persona.name,
        ceoName: persona.name,
        companyName: `[${regMeta.region}] ${tpl.cellLabel} #${cellIdx + 1} (${modelSpec.model})`,
        industry: `${regMeta.region} · ${tpl.vehicleGroupLabel}`,
        handledItems: `${modelSpec.brand} ${modelSpec.model} (${specSummary} · ${modelSpec.fuelLabel})`,
        gender: genderLabel,
        ceoGender: genderLabel,
        genderCodeH03,
        age,
        ceoAge: age,
        ageGroup: persona.ageGroup || `${Math.floor(age / 10) * 10}대`,
        birthYear: 2026 - age,
        careerYearsH02,
        eduCodeH04: eduChoices[seq % eduChoices.length],
        jobCodeH05: jobChoices[seq % jobChoices.length],
        incomeCodeH06: incomeChoices[seq % incomeChoices.length],
        householdSizeH07: detBetween(2, 4, seed + 41),
        housingCodeI01: housingChoices[seq % housingChoices.length],
        parkingCodeI02: parkingChoices[seq % parkingChoices.length],
        transitWalkCodeI03: walkChoices[seq % walkChoices.length],
        carSharePctI04,
        transitSharePctI04,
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
  surveyorName = '김정례'
} = {}) {
  if (!fs.existsSync(quotasDir)) {
    fs.mkdirSync(quotasDir, { recursive: true });
  }
  const jsonPath = path.join(quotasDir, ENERGY_TRANSPORT_PRIVATE_QUOTA_JSON);
  const xlsxPath = path.join(quotasDir, ENERGY_TRANSPORT_PRIVATE_QUOTA_XLSX);

  const regionBreakdown = {};
  for (const row of quotaDatabase) {
    const r = row.region || '기타';
    regionBreakdown[r] = (regionBreakdown[r] || 0) + 1;
  }

  const payload = {
    title: `[SNUM 6470] 2026년 에너지총조사 수송부문(자가용·관용차) - ${surveyorName}(${surveyorId}) 46건`,
    type: 'ENERGY_TRANSPORT_PRIVATE_2026',
    surveyType: 'energy_transport_private',
    snum: ENERGY_TRANSPORT_PRIVATE_SNUM,
    gpid: ENERGY_TRANSPORT_PRIVATE_GPID,
    surveyorId,
    surveyorName,
    marketName: `에너지총조사 수송부문(자가용·관용차) · ${surveyorName}(${surveyorId})`,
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
    '최초등록년월': it.purchaseYearMonth || '',
    '제원(인승/적재량)': it.specSummary || '',
    '누적주행(km)': it.totalKmA16 || 0,
    '2025주행(km)': it.annualKmB01 || 0,
    '응답자성명': it.respondentName || '',
    '성별': it.gender || '',
    '만연령': it.age || '',
    '운전경력(년)': it.careerYearsH02 || '',
    '컨택UID': it.uid || '(미발번)',
    '진행상태': it.status || '대기',
    '진행률': it.progress || '0%'
  }));

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(excelRows);
  XLSX.utils.book_append_sheet(wb, ws, '자가용관용차_46건');
  XLSX.writeFile(wb, xlsxPath);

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
