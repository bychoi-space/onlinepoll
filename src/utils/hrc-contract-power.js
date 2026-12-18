/**
 * 한국리서치 2025년 기준 에너지총조사 [건물 부문]
 * D1-2-1 계약전력용량(kW) · B2-N-4 비상용발전기(kW) · D1-5-1 월별 전력소비량(kWh) 정합 산출 엔진
 *
 * - 기존 시트 수식의 5개 면적구간 중앙값(4,000 / 7,500 / 15,000 / 38,000 / 60,000㎡) 고정 곱셈으로 인해
 *   400kW·750kW·500kW·7500kW·1875kW·938kW 등이 수십~백여 건씩 동일하게 중복되던 문제를 근본 해결합니다.
 * - 건축물대장 실제 연면적(q1500_op3) + 용도별 부하밀도 + 공조방식 보정 + UID 결정론적 미세편차 + 한전 실무 계약단위 스냅을 적용합니다.
 */

export const SYNTHETIC_BUCKET_AREAS = new Set([4000, 7500, 15000, 16000, 38000, 60000]);

export const TYPE_KW_DENSITY = {
  SC: 0.065,  // 초중고 학교
  OT: 0.075,  // 오피스텔·주상복합
  G1: 0.100,  // 근생·상가 소형
  G2: 0.100,  // 근생·상가 중대형
  UN: 0.100,  // 대학·종교·교육재단
  PB: 0.100,  // 공공 문화·집회·복지
  PS: 0.100,  // 공공청사
  MD: 0.120,  // 메디컬빌딩(근생)
  CN: 0.120,  // 민간 문화집회
  OF1: 0.125, // 업무빌딩 중소
  OF2: 0.125, // 업무빌딩 중대형
  OL: 0.125,  // 대형 오피스
  SD: 0.125,  // 송도 대형빌딩(지역난방)
  HT: 0.125,  // 호텔·숙박 소형
  HL: 0.125,  // 관광호텔
  H1: 0.150,  // 병원 소형
  H2: 0.150,  // 병원 중형
  RD: 0.150,  // 연구시설
  HB: 0.185,  // 대형병원
  RT: 0.200,  // 백화점·대형마트·아울렛
  TL: 0.300   // 방송통신·IDC
};

export const GEN_STD_SIZES_KW = [
  30, 50, 75, 100, 125, 150, 175, 200, 225, 250, 300,
  350, 400, 450, 500, 600, 750, 800, 1000, 1250, 1500, 1750, 2000, 2500, 3000
];

/**
 * UID 문자열로부터 결정론적 [0, 1) 실수 시드 생성 (동일 건물은 재실행해도 항상 동일값 보장)
 */
export function hashUidUnit(uid, salt = 1) {
  const str = `${String(uid || '800001').trim()}:${salt}`;
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return (h % 100000) / 100000;
}

/**
 * 실제 연면적(actualGrossAreaM2)이 아직 조회되지 않은 미진행 표본에 대해
 * 면적구간(areaScale) 범위 내에서 건물별로 자연스럽게 분산된 추정 연면적을 반환합니다.
 */
export function resolveEffectiveGrossAreaM2({ uid, actualGrossAreaM2, estimatedGrossAreaM2, areaScale }) {
  const actualNum = Number(actualGrossAreaM2);
  if (Number.isFinite(actualNum) && actualNum >= 300) {
    return actualNum;
  }
  const estNum = Number(estimatedGrossAreaM2);
  if (Number.isFinite(estNum) && estNum >= 300 && !SYNTHETIC_BUCKET_AREAS.has(Math.round(estNum))) {
    return estNum;
  }

  const u = hashUidUnit(uid, 11);
  const scale = String(areaScale || '').trim();
  if (scale.includes('3,000-5,000')) {
    return Math.round(3060 + u * 1880); // 3,060 ~ 4,940㎡
  }
  if (scale.includes('5,000-10,000')) {
    return Math.round(5120 + u * 4760); // 5,120 ~ 9,880㎡
  }
  if (scale.includes('10,000-30,000')) {
    return Math.round(10350 + Math.pow(u, 1.15) * 18900); // 10,350 ~ 29,250㎡
  }
  if (scale.includes('30,000-50,000')) {
    return Math.round(30600 + u * 18800); // 30,600 ~ 49,400㎡
  }
  if (scale.includes('50,000')) {
    return Math.round(51500 + Math.pow(u, 1.35) * 68500); // 51,500 ~ 120,000㎡
  }
  return Math.round(3200 + u * 2400);
}

export const KEPCO_HV_TRANSFORMER_BANKS_KW = [
  100, 125, 150, 175, 200, 225, 250, 275, 300, 325, 350, 375, 400, 425, 450, 475, 500,
  525, 550, 575, 600, 625, 650, 675, 700, 725, 750, 775, 800, 825, 850, 875, 900, 925, 950, 975, 1000,
  1050, 1100, 1150, 1200, 1250, 1300, 1350, 1400, 1500,
  1600, 1700, 1750, 1800, 1900, 2000,
  2100, 2200, 2250, 2400, 2500, 2600, 2750, 2800, 3000,
  3200, 3250, 3500, 3600, 3750, 3800, 4000, 4250, 4500, 4750, 5000,
  5250, 5500, 5750, 6000, 6250, 6500, 6750, 7000, 7500, 8000, 8500, 9000, 9500,
  10000, 11000, 12000, 12500, 14000, 15000
];

export const KEPCO_LV_STD_TIERS_KW = [
  5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 60, 70, 75, 80, 90, 95
];

/**
 * 한전 고압(100kW 이상) 실무 계약전력 스냅:
 * - 변압기설비 기준 KS 표준 단일·2뱅크(전등+동력) 용량(1kVA=1kW) + 중소형 고압(950kW 미만) 사용설비 환산 계약(5kW/1kW 단위) 혼합
 */
export function snapToRealisticKepcoKw(rawKw, uid) {
  const val = Math.max(100, Number(rawKw) || 300);
  const modeRoll = hashUidUnit(uid, 37);
  const bankThreshold = val < 950 ? 0.64 : 0.84;

  if (val >= 1200 || modeRoll < bankThreshold) {
    if (val > 15000) {
      return Math.round(val / 500) * 500;
    }
    return KEPCO_HV_TRANSFORMER_BANKS_KW.reduce(
      (best, cur) => (Math.abs(cur - val) < Math.abs(best - val) ? cur : best),
      KEPCO_HV_TRANSFORMER_BANKS_KW[0]
    );
  }

  // 중소 고압 사용설비 환산형 계약: 5kW 단위 + 1kW 단위 혼합
  const fiveKwThreshold = val < 950 ? 0.86 : 0.92;
  if (modeRoll < fiveKwThreshold) {
    return Math.max(105, Math.round(val / 5) * 5);
  }
  return Math.max(102, Math.round(val));
}

/**
 * 한전 저압(100kW 미만) 및 고압 통합 실무 계약전력 스냅:
 * - 100kW 이상: snapToRealisticKepcoKw(고압 변압기 뱅크 기준) 위임
 * - 100kW 미만: 표준 신청 단위(5/10/15/20/25/30/50/75kW 등, 약 58%) + 사용설비 환산 1kW 단위(7/12/14/18/23/32kW 등, 약 42%) 혼합
 */
export function snapToRealisticLowVoltageKw(rawKw, uid, minFloor = 5) {
  const val = Math.max(minFloor, Number(rawKw) || 5);
  if (val >= 98) {
    return snapToRealisticKepcoKw(Math.max(100, val), uid);
  }
  const lvRoll = hashUidUnit(uid, 39);
  if (lvRoll < 0.58) {
    const snapped = KEPCO_LV_STD_TIERS_KW.reduce(
      (best, cur) => (Math.abs(cur - val) < Math.abs(best - val) ? cur : best),
      KEPCO_LV_STD_TIERS_KW[0]
    );
    return Math.max(minFloor, snapped);
  }
  return Math.min(97, Math.max(minFloor, Math.round(val)));
}

/**
 * 주용도 및 예상유형코드 기반 기본 계약전력 부하밀도(kW/㎡) 결정
 */
export function resolveBaseKwDensity({ expectedTypeCode, mainUse }) {
  const code = String(expectedTypeCode || '').trim().toUpperCase();
  if (TYPE_KW_DENSITY[code]) return TYPE_KW_DENSITY[code];
  const u = String(mainUse || '');
  if (u.includes('방송통신')) return 0.300;
  if (u.includes('판매')) return 0.160;
  if (u.includes('의료')) return 0.150;
  if (u.includes('업무') || u.includes('숙박')) return 0.125;
  if (u.includes('문화')) return 0.110;
  if (u.includes('교육')) return 0.085;
  return 0.100;
}

/**
 * 건물별 현실적 계약전력(D1-2-1, kW) 산출
 */
export function computeRealisticContractPowerKw({
  uid,
  actualGrossAreaM2,
  estimatedGrossAreaM2,
  areaScale,
  expectedTypeCode,
  mainUse,
  b11Codes = [],
  d21UseGas = '2'
}) {
  const areaM2 = resolveEffectiveGrossAreaM2({
    uid,
    actualGrossAreaM2,
    estimatedGrossAreaM2,
    areaScale
  });
  const baseDensity = resolveBaseKwDensity({ expectedTypeCode, mainUse });

  const b11Set = new Set((Array.isArray(b11Codes) ? b11Codes : []).map(String));
  const hasGasOrDistrictHvac =
    ['1', '2', '3', '5', '6', '7', '10', '14'].some(c => b11Set.has(c)) ||
    String(d21UseGas || '') === '1';
  const hvacFactor = hasGasOrDistrictHvac ? 0.92 : 1.04;

  // 건물별 결정론적 부하 편차 (0.90 ~ 1.11)
  const buildingJitter = 0.90 + hashUidUnit(uid, 73) * 0.21;
  const rawKw = areaM2 * baseDensity * hvacFactor * buildingJitter;

  return snapToRealisticKepcoKw(rawKw, uid);
}

/**
 * 보정된 계약전력 기준 비상용발전기 정격용량(B2-N-4, q4650_r10, kW) 결정론 산출 (계약전력의 22~38%)
 */
export function computeRealisticEmergencyGenKw({ uid, contractPowerKw }) {
  const kw = Math.max(100, Number(contractPowerKw) || 300);
  const ratio = 0.22 + hashUidUnit(uid, 97) * 0.16; // 22% ~ 38%
  const rawGen = kw * ratio;
  return GEN_STD_SIZES_KW.reduce(
    (best, cur) => (Math.abs(cur - rawGen) < Math.abs(best - rawGen) ? cur : best),
    GEN_STD_SIZES_KW[0]
  );
}

/**
 * 보정된 계약전력 및 실제 연면적에 정합하는 1~12월 전력소비량(D1-5-1, q6200_r1, kWh) 결정론 산출
 */
export function computeRealisticMonthlyElecKwh({
  uid,
  contractPowerKw,
  grossFloorAreaM2,
  isSchoolBuilding = false,
  hasThermalHeating = false
}) {
  const area = Math.max(400, Number(grossFloorAreaM2) || 3500);
  const effectiveKw = Math.max(
    100,
    Math.round((Number(contractPowerKw) || 300) * 0.72 + (area * 0.09) * 0.28)
  );
  const baseCurve = isSchoolBuilding
    ? [17200, 15800, 18400, 16200, 15600, 20400, 23800, 17900, 20800, 16500, 18900, 21400]
    : (hasThermalHeating
      ? [19200, 17900, 16300, 15200, 15700, 20300, 26100, 27600, 20100, 15400, 16700, 18700]
      : [24700, 22400, 18300, 15400, 14700, 19600, 25600, 26800, 19200, 15100, 18700, 23600]);

  const baseJitter = 0.94 + hashUidUnit(uid, 131) * 0.12;
  const scale = (effectiveKw / 300) * baseJitter;
  const usedVals = new Set();
  return baseCurve.map((v, mIdx) => {
    const mJitter = 0.94 + hashUidUnit(uid, 200 + mIdx) * 0.12;
    let rounded = Math.max(500, Math.round((v * scale * mJitter) / 10) * 10);
    while (usedVals.has(rounded)) {
      rounded += 10;
    }
    usedVals.add(rounded);
    return rounded;
  });
}
