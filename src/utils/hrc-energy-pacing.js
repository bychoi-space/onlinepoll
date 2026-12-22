/**
 * 한국리서치 2025년 기준 에너지총조사 (건물 부문 Survey4 / 상업·공공 사업체 부문 Survey2)
 * 문항 난이도 가중 · 슬롯별 랜덤 분산 페이싱(Distributed Human Pacing) 엔진
 *
 * - 기계적인 고정 딜레이나 일괄 동일 소요시간(LOI) 패턴이 남지 않도록:
 *   1) 슬롯(UID)별로 목표 소요시간 자체에 ±14% 자연 편차 부여
 *      · 건물 부문(Survey4, 72~95+화면): 기본 5.5분 (약 4분 44초 ~ 6분 16초 분산)
 *      · 상업·공공 사업체(Survey2, 45~54화면): 기본 3.5분 (약 3분 00초 ~ 4분 00초 분산)
 *   2) 문항 유형별 인지·입력 난이도 가중치 차등 배분
 *      · 고난도(w=2.45): 12개월 전력/가스/열 고지서 표, 냉난방·열원 설비 제원/용량, 시간표·조명비율 표
 *      · 중난도(w=1.30): 계약전력, 에너지 용도별 100% 구성비, 주소·산업분류·면적·점포/근로자 수, 응답자 정보
 *      · 단순문항(w=0.42): 단일 라디오·예/아니오·단순 확인 화면
 *   3) 실시간 네트워크/렌더링 오버헤드를 자동 차감하여 서버 지연 시 과도한 시간 초과 방지
 *   4) 이미 완료 직전(91% / 94% 안전대기)까지 입력된 슬롯을 재진입해 마감할 때는 불필요한 중복 대기 생략
 */

export const DEFAULT_HRC_PACING_POLICY = {
  pacingMode: 'human',                // 'human' (문항 난이도 가중 분산 페이싱) | 'fast' (고속 입력 · 대기 없음)
  buildingTargetLoiMinutes: 5.5,      // 건물 부문(Survey4) 1건당 기본 목표 소요시간(분) (0 = 제한없음)
  commercialTargetLoiMinutes: 3.5,    // 상업·공공 사업체(Survey2) 1건당 기본 목표 소요시간(분) (0 = 제한없음)
  interSurveyDelayMinSec: 8,          // 배치 연속 실행 시 다음 슬롯 시작 전 최소 랜덤 대기(초)
  interSurveyDelayMaxSec: 18          // 배치 연속 실행 시 다음 슬롯 시작 전 최대 랜덤 대기(초)
};

function hashUidSeed(str) {
  const s = String(str || 'hrc_2025');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  return h >>> 0;
}

function createSeededRng(seedNum) {
  let a = (seedNum >>> 0) || 123456789;
  return function nextRand() {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function formatDurationMinSec(totalSec) {
  const sec = Math.max(0, Math.round(Number(totalSec) || 0));
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m}분 ${String(s).padStart(2, '0')}초` : `${s}초`;
}

/**
 * RPS 문항 변수코드(#CurrentVariable)별 난이도 가중치 및 허용 지연 범위 산출
 */
export function resolveHrcQuestionPacingSpec(cv = '') {
  const code = String(cv || '').trim().toLowerCase();

  // [Tier 3 — 고난도] 12개월 에너지 사용량 고지서 표, 열원·공조 설비 제원/용량/연료, 운영·영업시간 매트릭스, 조명비율 표
  if (
    /^q(7250|7650|7850|8150|8350|3800|3950|2200|5300)/.test(code) ||
    /^q(4250|4300|4350|4400|4450|4500|4550|5050)/.test(code)
  ) {
    return { tier: 'heavy_table', w: 2.45, minMs: 900, maxMs: 11500 };
  }

  // [Tier 2 — 중난도] 주소·표준산업분류·면적·층수·천장고·입주업체/근로자·계약전력·100% 용도배분·응답자 정보
  if (
    /^q(1200|1260|1300|1350|1500|1520|1550|1600|1650|1700|1800|1850)/.test(code) ||
    /^q(2100|2150|2250|2350|2400|2500|2600|3150|3650|3700)/.test(code) ||
    /^q(7050|7100|7150|7550|7950|90020)/.test(code)
  ) {
    return { tier: 'medium_numeric', w: 1.3, minMs: 450, maxMs: 6500 };
  }

  // [Tier 1 — 단순 객관식/확인] 단일 라디오, 설비 보유 유무, 예/아니오 분기 문항
  return { tier: 'simple_choice', w: 0.42, minMs: 140, maxMs: 3600 };
}

/**
 * 슬롯 단위 분산 페이싱 컨트롤러 생성
 */
export function createHrcDistributedPacer({
  uid = '',
  sector = 'building',
  policy = {},
  optionsPacingMode = undefined,
  slotData = {},
  initPct = 0
} = {}) {
  const startedAtMs = Date.now();
  const isCommercial = sector === 'commercial' || slotData?.energySector === 'commercial' || String(uid || '').trim().startsWith('3');

  const effectiveMode = String(optionsPacingMode || policy?.pacingMode || DEFAULT_HRC_PACING_POLICY.pacingMode).trim().toLowerCase();
  const defaultMin = isCommercial
    ? DEFAULT_HRC_PACING_POLICY.commercialTargetLoiMinutes
    : DEFAULT_HRC_PACING_POLICY.buildingTargetLoiMinutes;

  const rawConfiguredMin = isCommercial
    ? (policy?.commercialTargetLoiMinutes ?? policy?.targetLoiMinutes ?? defaultMin)
    : (policy?.buildingTargetLoiMinutes ?? policy?.targetLoiMinutes ?? defaultMin);
  const parsedMin = Number(rawConfiguredMin);
  const baseLoiMinutes = Number.isFinite(parsedMin) ? Math.max(0, Math.min(25, parsedMin)) : defaultMin;

  const rawRangeMin = Number(isCommercial ? policy?.commercialMinLoiMinutes : policy?.buildingMinLoiMinutes);
  const rawRangeMax = Number(isCommercial ? policy?.commercialMaxLoiMinutes : policy?.buildingMaxLoiMinutes);
  const hasExplicitRange =
    Number.isFinite(rawRangeMin) &&
    Number.isFinite(rawRangeMax) &&
    rawRangeMin > 0 &&
    rawRangeMax > rawRangeMin &&
    Math.abs(baseLoiMinutes - ((rawRangeMin + rawRangeMax) / 2)) <= 0.4;

  const parsedInitPct = typeof initPct === 'number'
    ? initPct
    : (parseInt(String(initPct || '0').replace(/\D/g, ''), 10) || 0);

  const statusText = String(slotData?.status || '');
  const isResumingFromFinalGate = Boolean(
    parsedInitPct >= 85 ||
    slotData?.quotaStatus === 'pilot_done' ||
    /검증대기|91%|94%/.test(statusText)
  );

  const rng = createSeededRng(hashUidSeed(`${uid}_${isCommercial ? 'biz' : 'bldg'}_${Date.now() % 9973}`));
  const uidDetRng = createSeededRng(hashUidSeed(`slot_loi_${uid}_${slotData?.areaScale || ''}_${slotData?.mainUse || ''}`));
  const blendRand = () => 0.45 * rng() + 0.55 * Math.random();

  let targetTotalMs = 0;
  let resumeScale = 1;
  if (effectiveMode !== 'fast' && baseLoiMinutes > 0 && !isResumingFromFinalGate) {
    if (parsedInitPct >= 15 && parsedInitPct < 85) {
      resumeScale = Math.max(0.35, Math.min(1, (96 - parsedInitPct) / 90));
    }
    if (hasExplicitRange) {
      const minSec = Math.round(rawRangeMin * 60);
      const maxSec = Math.round(rawRangeMax * 60);
      const preAssignedSec = Number(slotData?.targetLoiSec);
      let chosenSec;
      if (Number.isFinite(preAssignedSec) && preAssignedSec >= minSec && preAssignedSec <= maxSec) {
        const microJitter = Math.round((blendRand() - 0.5) * 14);
        chosenSec = Math.max(minSec + 3, Math.min(maxSec - 3, preAssignedSec + microJitter));
      } else {
        // 건물 규모·가스/신재생 복잡도 가중 + UID 고유 시드 + 런타임 지터로 설문마다 서로 다른 시간 배정
        const areaStr = String(slotData?.areaScale || '');
        const complexityBias =
          (/10,000|30,000|50,000/.test(areaStr) ? 0.14 : (/5,000/.test(areaStr) ? 0.05 : -0.06)) +
          (String(slotData?.d21UseGas || '') === '1' ? 0.05 : -0.03) +
          (Array.isArray(slotData?.t71Codes) && !slotData.t71Codes.includes('77') ? 0.04 : 0);
        const rawUnit = Math.max(0.02, Math.min(0.98, 0.62 * uidDetRng() + 0.23 * blendRand() + 0.15 * 0.5 + complexityBias));
        chosenSec = Math.round((minSec + 4) + rawUnit * Math.max(10, (maxSec - minSec - 8)));
      }
      targetTotalMs = Math.round(chosenSec * 1000 * resumeScale);
    } else {
      // 슬롯마다 ±14% (0.86 ~ 1.14배) 고유 목표 시간 분산 부여
      const slotVariance = 0.86 + blendRand() * 0.28;
      targetTotalMs = Math.round(baseLoiMinutes * 60 * 1000 * resumeScale * slotVariance);
    }
  }

  const enabled = targetTotalMs > 0;
  const expectedTotalScreens = isCommercial ? 49 : 80;
  const expectedTotalWeight = isCommercial ? 44 : 74;
  const baselineRefSec = isCommercial ? 210 : 330;
  const maxDelayScale = enabled ? Math.max(1, Math.min(3.2, (targetTotalMs / 1000) / baselineRefSec)) : 1;

  let pacedScreenCount = 0;
  let completedWeightUnits = 0;
  let totalInjectedMs = 0;
  const pacedCvSet = new Set();

  return {
    enabled,
    pacingMode: enabled ? 'human' : (isResumingFromFinalGate ? 'resume_skip' : 'fast'),
    isResumingFromFinalGate,
    baseLoiMinutes,
    targetTotalMs,
    targetDurationSec: Math.round(targetTotalMs / 1000),
    targetDurationLabel: formatDurationMinSec(Math.round(targetTotalMs / 1000)),

    /**
     * 각 문항 입력 완료 직후 GoNext 호출 전 대기할 밀리초(ms) 계산
     */
    computeStepDelayMs({ cv = '', pctStr = '' } = {}) {
      if (!enabled) return 0;
      const cleanCv = String(cv || '').trim();
      if (!cleanCv) return 0;

      // 동일 문항 재시도/점프 재방문 시 중복 대기 방지
      if (pacedCvSet.has(cleanCv)) {
        return Math.round(110 + blendRand() * 150);
      }
      pacedCvSet.add(cleanCv);

      const { w, minMs, maxMs } = resolveHrcQuestionPacingSpec(cleanCv);
      const scaledMaxMs = Math.round(maxMs * maxDelayScale);
      const elapsedMs = Date.now() - startedAtMs;
      const rawPct = parseInt(String(pctStr || '0').replace(/\D/g, ''), 10) || 0;

      const weightProgress = Math.min(0.98, completedWeightUnits / expectedTotalWeight);
      const progressFrac = (rawPct >= 4 && rawPct <= 98 && pacedScreenCount >= 3)
        ? Math.min(0.985, Math.max(0.03, (0.65 * (rawPct / 96)) + (0.35 * weightProgress)))
        : weightProgress;

      const avgOverheadMs = pacedScreenCount >= 4
        ? Math.min(2600, Math.max(650, (elapsedMs - totalInjectedMs) / pacedScreenCount))
        : (isCommercial ? 820 : 950);

      const estTotalScreens = (pacedScreenCount >= 8 && progressFrac >= 0.14)
        ? Math.min(isCommercial ? 68 : 115, Math.max(isCommercial ? 38 : 62, Math.round(pacedScreenCount / progressFrac)))
        : expectedTotalScreens;

      const estRemScreens = Math.max(1, estTotalScreens - pacedScreenCount);
      const remWeight = Math.max(w, (1 - progressFrac) * expectedTotalWeight);
      const estRemOverheadMs = estRemScreens * avgOverheadMs;
      const neededExtraMs = (targetTotalMs - elapsedMs) - estRemOverheadMs;

      let delayMs = 0;
      if (neededExtraMs > 0) {
        // 문항마다 0.72 ~ 1.32배 추가 랜덤 변동 부여
        const rawShareMs = neededExtraMs * (w / remWeight) * (0.72 + blendRand() * 0.60);
        const dynamicCapMs = Math.min(scaledMaxMs, Math.max(minMs, Math.round(neededExtraMs + 900)));
        delayMs = Math.round(Math.min(dynamicCapMs, Math.max(minMs, rawShareMs)));
      } else {
        delayMs = Math.round(90 + blendRand() * 190);
      }

      totalInjectedMs += delayMs;
      completedWeightUnits += w;
      pacedScreenCount++;
      return delayMs;
    },

    getElapsedSummary() {
      const elapsedMs = Date.now() - startedAtMs;
      const elapsedSec = Math.max(1, Math.round(elapsedMs / 1000));
      return {
        enabled,
        pacingMode: enabled ? 'human' : (isResumingFromFinalGate ? 'resume_skip' : 'fast'),
        elapsedSec,
        elapsedLabel: formatDurationMinSec(elapsedSec),
        targetDurationSec: Math.round(targetTotalMs / 1000),
        targetDurationLabel: formatDurationMinSec(Math.round(targetTotalMs / 1000)),
        totalInjectedSec: Math.round(totalInjectedMs / 1000),
        pacedScreenCount
      };
    }
  };
}

/**
 * 한국리서치 RPS 텍스트 문항(A1 사업체명 q1240, A2 대표자명, 건물명 q1300 등)에서
 * "완성형 한글 또는 영문으로 입력해 주세요" 오류를 유발하는 한자(CJK) 및 단독 자모 검출/정규화
 */
const HRC_DISALLOWED_NAME_REGEX = /[\u2E80-\u2EFF\u3131-\u318E\u31C0-\u31EF\u3200-\u32FF\u3400-\u4DBF\u4E00-\u9FFF\uF900-\uFAFF]/;

const HANJA_PHRASE_MAP = [
  [/株式會社\s*/g, '주식회사 '],
  [/有限會社\s*/g, '유한회사 '],
  [/合資會社\s*/g, '합자회사 '],
  [/合名會社\s*/g, '합명회사 '],
  [/財團法人\s*/g, '재단법인 '],
  [/社團法人\s*/g, '사단법인 '],
  [/醫療法人\s*/g, '의료법인 '],
  [/學校法人\s*/g, '학교법인 '],
  [/[（(]株[)）]|㈱/g, '(주)'],
  [/[（(]有[)）]|㈲/g, '(유)'],
  [/[（(]財[)）]/g, '(재)'],
  [/[（(]社[)）]/g, '(사)'],
  [/[（(]醫[)）]/g, '(의)'],
  [/[（(]學[)）]/g, '(학)']
];

const HANJA_CHAR_TO_HANGUL = {
  先: '선', 進: '진', 情: '정', 報: '보', 通: '통', 信: '신', 美: '미',
  株: '주', 式: '식', 會: '회', 社: '사', 有: '유', 限: '한', 新: '신',
  韓: '한', 國: '국', 東: '동', 西: '서', 南: '남', 北: '북', 中: '중',
  央: '앙', 大: '대', 小: '소', 山: '산', 江: '강', 海: '해', 京: '경',
  仁: '인', 川: '천', 光: '광', 州: '주', 釜: '부', 蔚: '울', 世: '세',
  界: '계', 第: '제', 一: '일', 二: '이', 三: '삼', 四: '사', 五: '오',
  六: '육', 七: '칠', 八: '팔', 九: '구', 十: '십', 百: '백', 千: '천',
  萬: '만', 建: '건', 設: '설', 産: '산', 業: '업', 開: '개', 發: '발',
  技: '기', 術: '술', 電: '전', 氣: '기', 子: '자', 商: '상', 事: '사',
  物: '물', 企: '기', 實: '실', 工: '공', 環: '환', 境: '경', 醫: '의',
  療: '료', 院: '원', 學: '학', 校: '교', 館: '관', 堂: '당', 寺: '사',
  敎: '교', 協: '협', 聯: '연', 合: '합', 總: '총', 本: '본', 部: '부',
  支: '지', 店: '점', 金: '김', 李: '이', 朴: '박', 崔: '최', 鄭: '정',
  姜: '강', 趙: '조', 尹: '윤', 張: '장', 林: '임', 吳: '오', 申: '신',
  權: '권', 黃: '황', 安: '안', 宋: '송', 柳: '유', 洪: '홍', 高: '고',
  文: '문', 梁: '양', 孫: '손', 裴: '배', 白: '백', 許: '허', 劉: '유',
  全: '전', 盧: '노', 河: '하', 郭: '곽', 成: '성', 車: '차', 朱: '주',
  禹: '우', 具: '구', 羅: '나', 辛: '신', 任: '임', 田: '전', 閔: '민',
  兪: '유', 陳: '진', 嚴: '엄', 蔡: '채', 元: '원', 方: '방', 公: '공',
  康: '강', 玄: '현', 咸: '함', 卞: '변', 廉: '염', 楊: '양', 邊: '변',
  呂: '여', 秋: '추', 魯: '노', 徐: '서', 蘇: '소', 愼: '신', 石: '석',
  宣: '선', 薛: '설', 吉: '길', 延: '연', 魏: '위', 表: '표', 明: '명',
  奇: '기', 房: '방', 王: '왕', 琴: '금', 玉: '옥', 陸: '육', 印: '인'
};

function decodeHtmlEntitiesForHrcName(input = '') {
  return String(input || '')
    .replace(/&(?:sim|tilde);/gi, '~')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&middot;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '(')
    .replace(/&gt;/gi, ')')
    .replace(/&(?:quot|apos);/gi, ' ')
    .replace(/&#(\d+);/g, (_, dec) => {
      const code = parseInt(dec, 10);
      return Number.isFinite(code) && code >= 32 ? String.fromCharCode(code) : ' ';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code >= 32 ? String.fromCharCode(code) : ' ';
    })
    .replace(/&[a-z0-9]+;/gi, ' ');
}

export function containsHrcDisallowedNameChars(raw = '') {
  const s = String(raw || '');
  return HRC_DISALLOWED_NAME_REGEX.test(s) || /&[a-z0-9#]+;/i.test(s);
}

export function sanitizeHrcKoreanEnglishName(raw = '', fallback = '') {
  let s = decodeHtmlEntitiesForHrcName(raw).trim();
  if (!s) {
    return fallback ? sanitizeHrcKoreanEnglishName(fallback, '') : '';
  }

  for (const [pattern, rep] of HANJA_PHRASE_MAP) {
    s = s.replace(pattern, rep);
  }

  const romanMap = {
    'Ⅰ': '1', 'Ⅱ': '2', 'Ⅲ': '3', 'Ⅳ': '4', 'Ⅴ': '5',
    'Ⅵ': '6', 'Ⅶ': '7', 'Ⅷ': '8', 'Ⅸ': '9', 'Ⅹ': '10',
    'ⅰ': '1', 'ⅱ': '2', 'ⅲ': '3', 'ⅳ': '4', 'ⅴ': '5'
  };
  let mapped = '';
  for (const ch of s) {
    if (Object.prototype.hasOwnProperty.call(romanMap, ch)) {
      mapped += romanMap[ch];
    } else if (Object.prototype.hasOwnProperty.call(HANJA_CHAR_TO_HANGUL, ch)) {
      mapped += HANJA_CHAR_TO_HANGUL[ch];
    } else {
      mapped += ch;
    }
  }

  let cleaned = mapped
    .replace(new RegExp(HRC_DISALLOWED_NAME_REGEX.source, 'g'), '')
    .replace(/\s+/g, ' ')
    .trim();

  // RPS "완성형 한글 또는 영문으로 입력해 주세요" 제약: 숫자·기호만 남은 경우(예: "59", "1~21") '동'을 붙여 한글 포함 보장
  if (cleaned && cleaned !== '-' && !/[가-힣a-zA-Z]/.test(cleaned)) {
    if (/\d/.test(cleaned)) {
      cleaned = `${cleaned}동`;
    } else {
      cleaned = '';
    }
  }

  if (cleaned) return cleaned;
  if (fallback && fallback !== raw) {
    return sanitizeHrcKoreanEnglishName(fallback, '');
  }
  return '';
}

