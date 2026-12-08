/**
 * [취약계층의 공공언어 이해도 및 소통 환경 실태 조사 (svybx.kr / S21617bz2928)]
 * - 주관: 국어문화원연합회 / 조사기관: ㈜리서치앤리서치
 * - 면접원 6211 (기존 완료 6211R0001 1건 + 잔여 31명 = 총 32명) · 5131 (신규 30명) 정밀 쿼터 빌더
 * - 서울특별시 단일 지역(SQ1=1) 기준: 고령층 43명(70.5%) · 등록장애인 12명(19.7%) · 이주민 6명(9.8%)
 * - 통합 응답자 페르소나 마스터 DB(data/respondent_persona_pool.json) + 로컬 실측 010 연락처 풀 100% 무중복 매핑
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as XLSX from 'xlsx';
import { writeJsonAtomicSync, writeBufferAtomicSync } from '../utils/atomic-file.js';
import {
  loadRespondentPersonaPool,
  createRespondentUsedState,
  pickRespondentFromPool,
  isValidRespondentName,
  resolveAgeGroupLabel
} from '../utils/respondent-pool.js';
import { launchChromium } from '../utils/chromium-launcher.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const defaultQuotasDir = path.join(rootDir, 'data', 'quotas');

export const PUBLIC_LANG_PID = 'S21617bz2928';
export const PUBLIC_LANG_IN_URL = `https://svybx.kr/sp7/${PUBLIC_LANG_PID}/in.asp`;
export const PUBLIC_LANG_SURVEY_BASE_URL = `https://svybx.kr/sp7/${PUBLIC_LANG_PID}/`;

export const PUBLIC_LANG_ACCOUNTS = {
  '6211': {
    accountId: '6211',
    targetTotal: 32,
    priorCompletedCount: 1,
    remainingCount: 31,
    quotaJson: 'quota_public_lang_6211.json',
    quotaXlsx: 'quota_public_lang_6211.xlsx',
    seedBase: 621100
  },
  '5131': {
    accountId: '5131',
    targetTotal: 30,
    priorCompletedCount: 0,
    remainingCount: 30,
    quotaJson: 'quota_public_lang_5131.json',
    quotaXlsx: 'quota_public_lang_5131.xlsx',
    seedBase: 513100
  }
};

export const SEOUL_DISTRICTS = [
  '노원구', '은평구', '관악구', '강서구', '송파구', '중랑구', '성북구',
  '동대문구', '영등포구', '구로구', '금천구', '도봉구', '강북구', '양천구',
  '강동구', '동작구', '마포구', '서대문구', '성동구', '광진구', '중구', '종로구'
];

export const SQ3_LABELS = {
  '1': '고령층',
  '2': '국제결혼 이주민',
  '3': '재외동포(고려인 제외)',
  '4': '기타 이주민',
  '5': '등록장애인',
  '6': '조선족',
  '7': '고려인'
};

export const SQ3A_LABELS = {
  '1': '지체장애',
  '2': '뇌병변 장애',
  '3': '지적·자폐성 장애',
  '4': '기타'
};

export const SQ5_LABELS = {
  '1': '한국',
  '2': '중국',
  '3': '베트남',
  '4': '태국',
  '5': '우즈베키스탄',
  '6': '네팔',
  '7': '인도네시아',
  '8': '필리핀',
  '9': '일본',
  '10': '캄보디아',
  '11': '몽골',
  '12': '기타'
};

export const SQ5_1_LABELS = {
  '1': '중국',
  '2': '베트남',
  '3': '태국',
  '4': '우즈베키스탄',
  '5': '네팔',
  '6': '인도네시아',
  '7': '필리핀',
  '8': '일본',
  '9': '캄보디아',
  '10': '몽골',
  '11': '기타',
  '12': '출생 시부터 한국 국적임'
};

export const SQ6_LABELS = {
  '1': '1년 미만',
  '2': '1년 이상 ~ 3년 미만',
  '3': '3년 이상 ~ 5년 미만',
  '4': '5년 이상 ~ 10년 미만',
  '5': '10년 이상'
};

export const SQ7_LABELS = {
  '1': '초급(1급)',
  '2': '초급(2급)',
  '3': '중급(3급)',
  '4': '중급(4급)',
  '5': '고급(5급)',
  '6': '고급(6급)',
  '7': 'TOPIK 응시 경험 없음',
  '8': '응시한 적은 있으나 등급을 기억하지 못함'
};

export const SQ8_LABELS = {
  '1': '고등학교 졸업(검정고시 포함) 이하',
  '2': '대학교 재학',
  '3': '대학교 졸업',
  '4': '대학원 재학 또는 졸업'
};

export const DQ1_LABELS = {
  '1': '기혼, 배우자 있음',
  '2': '미혼',
  '3': '기타(사별, 이혼 등)'
};

export const DQ2_LABELS = {
  '1': '급여생활자(회사원 등)',
  '2': '자영업',
  '3': '학생',
  '4': '전업주부',
  '5': '무직',
  '6': '기타'
};

export const DQ3_LABELS = {
  '1': '100만원 미만',
  '2': '100만원 이상 ~ 200만원 미만',
  '3': '200만원 이상 ~ 300만원 미만',
  '4': '300만원 이상 ~ 500만원 미만',
  '5': '500만원 이상 ~ 700만원 미만',
  '6': '700만원 이상 ~ 1,000만원 미만',
  '7': '1,000만원 이상'
};

export const PUBLIC_LANG_COLUMNS = [
  { key: 'seq', label: '번호' },
  { key: 'accountId', label: '면접원ID' },
  { key: 'resid', label: 'RESID' },
  { key: 'segmentGroup', label: '구분자' },
  { key: 'sq3Label', label: '취약계층유형(SQ3)' },
  { key: 'sq3aLabel', label: '장애유형(SQ3a)' },
  { key: 'sido', label: '거주지역(SQ1)' },
  { key: 'sigungu', label: '자치구(메타)' },
  { key: 'respondentName', label: '응답자명(DQ4)' },
  { key: 'genderLabel', label: '성별(SQ2)' },
  { key: 'birthYear', label: '출생연도(SQ4)' },
  { key: 'age', label: '나이(2026)' },
  { key: 'phone', label: '휴대전화(DQ5)' },
  { key: 'sq5Label', label: '현재국적(SQ5)' },
  { key: 'sq5_1Label', label: '귀화전국적(SQ5_1)' },
  { key: 'sq6Label', label: '거주기간(SQ6)' },
  { key: 'sq7Label', label: 'TOPIK(SQ7)' },
  { key: 'sq8Label', label: '최종학력(SQ8)' },
  { key: 'dq1Label', label: '혼인(DQ1)' },
  { key: 'dq2Label', label: '직업(DQ2)' },
  { key: 'dq3Label', label: '월소득(DQ3)' },
  { key: 'status', label: '진행상태' }
];

function detHash(seed) {
  let h = (Number(seed) || 1) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 2246822507);
  h = Math.imul(h ^ (h >>> 13), 3266489909);
  return (h ^ (h >>> 16)) >>> 0;
}

function pickWeighted(options, seed) {
  const total = options.reduce((acc, o) => acc + o.w, 0);
  let r = detHash(seed) % total;
  for (const o of options) {
    if (r < o.w) return o.v;
    r -= o.w;
  }
  return options[0].v;
}

function normalizeMobile010(raw) {
  const digits = String(raw || '').replace(/[^0-9]/g, '');
  if (!/^010\d{8}$/.test(digits)) return '';
  const mid = digits.slice(3, 7);
  const tail = digits.slice(7, 11);
  if (mid === '0000' || tail === '0000' || /^(\d)\1{3}$/.test(tail)) return '';
  return `010-${mid}-${tail}`;
}

/**
 * 로컬 data/quotas/*.json에서 검증된 실측 010 전화번호 풀 로드 (서울 우선 정렬)
 */
export function loadVerifiedPhonePool(quotasDir = defaultQuotasDir) {
  const seen = new Set();
  const seoulPhones = [];
  const otherPhones = [];

  if (!fs.existsSync(quotasDir)) return [];
  const files = fs
    .readdirSync(quotasDir)
    .filter(f => f.endsWith('.json') && !f.startsWith('quota_public_lang_'))
    .sort();

  for (const file of files) {
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(quotasDir, file), 'utf8'));
      const rows = Array.isArray(parsed)
        ? parsed
        : (parsed.data || parsed.items || parsed.quotaDatabase || []);
      if (!Array.isArray(rows)) continue;
      for (const r of rows) {
        const phone = normalizeMobile010(
          r.phone || r.ceoMobile || r.mobile || r.tel || r.storePhone || r.contactPhone
        );
        if (!phone || seen.has(phone)) continue;
        seen.add(phone);
        const regionText = `${r.sido || ''} ${r.region || ''} ${r.address || ''}`;
        const entry = { phone, sourceFile: file, isSeoul: /서울/.test(regionText) };
        if (entry.isSeoul) seoulPhones.push(entry);
        else otherPhones.push(entry);
      }
    } catch (_) {
      // 파싱 불가 파일은 무시
    }
  }

  return [...seoulPhones, ...otherPhones];
}

const STRONG_FEMALE_ENDINGS = new Set(['희', '숙', '순', '자', '옥', '례', '미', '애', '화', '경', '란', '정', '은', '혜']);
const STRONG_MALE_ENDINGS = new Set(['철', '호', '식', '웅', '섭', '규', '남', '만', '용', '석', '근', '환', '국', '기', '태', '범', '준', '훈', '혁']);

function isGenderConsistentName(name, gender) {
  const s = String(name || '').trim();
  if (!s) return false;
  const last = s[s.length - 1];
  if (gender === '남' && STRONG_FEMALE_ENDINGS.has(last)) return false;
  if (gender === '여' && STRONG_MALE_ENDINGS.has(last)) return false;
  return true;
}

/**
 * 계정별 셀 스펙 생성
 * - 6211: 잔여 31명 (고령층 22[남11/여11] · 등록장애인 6[남3/여3] · 이주민 3[남1/여2]) + 완료 1건(6211R0001)
 * - 5131: 신규 30명 (고령층 21[남11/여10] · 등록장애인 6[남3/여3] · 이주민 3[남1/여2])
 */
function buildAccountSlotSpecs(accountId) {
  const is6211 = String(accountId) === '6211';
  const specs = [];

  // 1) 고령층 (SQ3=1): 6211 22명(남11/여11), 5131 21명(남11/여10)
  // 65~79세 전 구간에 고르게 분산 (1947~1961년생)
  const seniorAgeSchedule = is6211
    ? [65, 67, 68, 66, 70, 71, 69, 73, 74, 72, 76, 75, 66, 68, 70, 72, 67, 69, 71, 77, 78, 74]
    : [66, 65, 69, 67, 71, 68, 72, 70, 75, 73, 77, 74, 67, 69, 66, 71, 73, 68, 76, 79, 70];

  for (let i = 0; i < seniorAgeSchedule.length; i++) {
    const gender = i % 2 === 0 ? '남' : '여';
    const targetAge = seniorAgeSchedule[i];
    specs.push({
      segmentGroup: '고령층',
      sq3: '1',
      sq3a: '',
      gender,
      targetAge,
      minAge: Math.max(65, targetAge - 1),
      maxAge: Math.min(80, targetAge + 1)
    });
  }

  // 2) 등록장애인 (SQ3=5): 각 계정 6명 (남3/여3, 지체 3 · 뇌병변 2 · 지적/자폐성 1)
  const disabledSpecs = is6211
    ? [
        { sq3a: '1', gender: '남', targetAge: 47, minAge: 45, maxAge: 50 },
        { sq3a: '1', gender: '여', targetAge: 53, minAge: 50, maxAge: 56 },
        { sq3a: '1', gender: '남', targetAge: 38, minAge: 36, maxAge: 41 },
        { sq3a: '2', gender: '여', targetAge: 58, minAge: 55, maxAge: 61 },
        { sq3a: '2', gender: '남', targetAge: 62, minAge: 60, maxAge: 64 },
        { sq3a: '3', gender: '여', targetAge: 31, minAge: 28, maxAge: 35 }
      ]
    : [
        { sq3a: '1', gender: '남', targetAge: 51, minAge: 48, maxAge: 54 },
        { sq3a: '1', gender: '여', targetAge: 44, minAge: 42, maxAge: 47 },
        { sq3a: '1', gender: '남', targetAge: 39, minAge: 36, maxAge: 42 },
        { sq3a: '2', gender: '여', targetAge: 56, minAge: 53, maxAge: 59 },
        { sq3a: '2', gender: '남', targetAge: 61, minAge: 58, maxAge: 64 },
        { sq3a: '3', gender: '여', targetAge: 29, minAge: 27, maxAge: 33 }
      ];
  for (const d of disabledSpecs) {
    specs.push({
      segmentGroup: '등록장애인',
      sq3: '5',
      sq3a: d.sq3a,
      gender: d.gender,
      targetAge: d.targetAge,
      minAge: d.minAge,
      maxAge: d.maxAge
    });
  }

  // 3) 이주민 계열: 각 계정 3명 (합계 6명)
  const migrantSpecs = is6211
    ? [
        {
          segmentGroup: '이주민',
          sq3: '2', // 국제결혼 이주민 (한국 귀화)
          sq3a: '',
          gender: '여',
          targetAge: 35,
          minAge: 32,
          maxAge: 39,
          sq5: '1', // 한국 (귀화)
          sq5_1: '2', // 귀화 전: 베트남
          sq6: '4', // 5~10년
          sq7: '3', // TOPIK 3급
          useKoreanPoolName: true
        },
        {
          segmentGroup: '이주민',
          sq3: '6', // 조선족
          sq3a: '',
          gender: '남',
          targetAge: 54,
          minAge: 50,
          maxAge: 58,
          sq5: '2', // 중국
          sq5_1: '',
          sq6: '5', // 10년 이상
          sq7: '7', // TOPIK 응시 경험 없음
          useKoreanPoolName: true
        },
        {
          segmentGroup: '이주민',
          sq3: '4', // 기타 이주민
          sq3a: '',
          gender: '여',
          targetAge: 31,
          minAge: 28,
          maxAge: 35,
          sq5: '3', // 베트남
          sq5_1: '',
          sq6: '3', // 3~5년
          sq7: '2', // TOPIK 2급
          useKoreanPoolName: false,
          migrantName: '응우옌티란',
          migrantAge: 31
        }
      ]
    : [
        {
          segmentGroup: '이주민',
          sq3: '2', // 국제결혼 이주민 (외국 국적)
          sq3a: '',
          gender: '여',
          targetAge: 34,
          minAge: 30,
          maxAge: 38,
          sq5: '3', // 베트남
          sq5_1: '',
          sq6: '3', // 3~5년
          sq7: '3', // TOPIK 3급
          useKoreanPoolName: false,
          migrantName: '트란티마이',
          migrantAge: 34
        },
        {
          segmentGroup: '이주민',
          sq3: '6', // 조선족 (한국 귀화)
          sq3a: '',
          gender: '여',
          targetAge: 52,
          minAge: 48,
          maxAge: 56,
          sq5: '1', // 한국 (귀화)
          sq5_1: '1', // 귀화 전: 중국
          sq6: '5', // 10년 이상
          sq7: '7', // TOPIK 응시 경험 없음
          useKoreanPoolName: true
        },
        {
          segmentGroup: '이주민',
          sq3: '7', // 고려인
          sq3a: '',
          gender: '남',
          targetAge: 43,
          minAge: 39,
          maxAge: 48,
          sq5: '5', // 우즈베키스탄
          sq5_1: '',
          sq6: '4', // 5~10년
          sq7: '2', // TOPIK 2급
          useKoreanPoolName: true
        }
      ];

  specs.push(...migrantSpecs);
  return specs;
}

/**
 * 취약계층 유형·연령·성별에 맞춘 학력(SQ8)·혼인(DQ1)·직업(DQ2)·소득(DQ3)·이해도 프로필 생성
 */
function buildCoherentDemographics(spec, age, seed) {
  let sq8 = '1';
  let dq1 = '1';
  let dq2 = '5';
  let dq3 = '2';
  let understandingProfile = 'low';

  if (spec.sq3 === '1') {
    // 고령층 (65~79세)
    sq8 = pickWeighted([{ v: '1', w: 72 }, { v: '3', w: 23 }, { v: '4', w: 5 }], seed + 11);
    dq1 = age >= 73
      ? pickWeighted([{ v: '1', w: 58 }, { v: '3', w: 40 }, { v: '2', w: 2 }], seed + 23)
      : pickWeighted([{ v: '1', w: 74 }, { v: '3', w: 23 }, { v: '2', w: 3 }], seed + 23);
    if (spec.gender === '여') {
      dq2 = pickWeighted([{ v: '4', w: 48 }, { v: '5', w: 34 }, { v: '2', w: 12 }, { v: '1', w: 6 }], seed + 37);
    } else {
      dq2 = age >= 72
        ? pickWeighted([{ v: '5', w: 68 }, { v: '2', w: 20 }, { v: '1', w: 12 }], seed + 37)
        : pickWeighted([{ v: '5', w: 46 }, { v: '2', w: 30 }, { v: '1', w: 24 }], seed + 37);
    }
    dq3 = dq2 === '5' || dq2 === '4'
      ? pickWeighted([{ v: '1', w: 35 }, { v: '2', w: 45 }, { v: '3', w: 16 }, { v: '4', w: 4 }], seed + 53)
      : pickWeighted([{ v: '2', w: 38 }, { v: '3', w: 38 }, { v: '4', w: 20 }, { v: '5', w: 4 }], seed + 53);
    understandingProfile = age >= 73 || sq8 === '1' ? 'low' : 'mid_low';
  } else if (spec.sq3 === '5') {
    // 등록장애인
    if (spec.sq3a === '3') {
      // 지적·자폐성 장애
      sq8 = '1';
      dq1 = '2';
      dq2 = pickWeighted([{ v: '5', w: 65 }, { v: '1', w: 35 }], seed + 37);
      dq3 = pickWeighted([{ v: '1', w: 55 }, { v: '2', w: 45 }], seed + 53);
      understandingProfile = 'low';
    } else {
      sq8 = pickWeighted([{ v: '1', w: 62 }, { v: '3', w: 33 }, { v: '4', w: 5 }], seed + 11);
      dq1 = pickWeighted([{ v: '1', w: 52 }, { v: '2', w: 28 }, { v: '3', w: 20 }], seed + 23);
      dq2 = pickWeighted([{ v: '5', w: 42 }, { v: '1', w: 30 }, { v: '2', w: 18 }, { v: '4', w: 10 }], seed + 37);
      dq3 = dq2 === '5'
        ? pickWeighted([{ v: '1', w: 48 }, { v: '2', w: 42 }, { v: '3', w: 10 }], seed + 53)
        : pickWeighted([{ v: '2', w: 40 }, { v: '3', w: 38 }, { v: '4', w: 22 }], seed + 53);
      understandingProfile = spec.sq3a === '2' ? 'low' : 'mid_low';
    }
  } else {
    // 이주민 계열 (SQ3=2,4,6,7)
    sq8 = pickWeighted([{ v: '1', w: 60 }, { v: '3', w: 35 }, { v: '4', w: 5 }], seed + 11);
    dq1 = spec.sq3 === '2'
      ? '1' // 국제결혼 이주민 = 기혼
      : pickWeighted([{ v: '1', w: 62 }, { v: '2', w: 28 }, { v: '3', w: 10 }], seed + 23);
    dq2 = spec.sq3 === '2'
      ? pickWeighted([{ v: '4', w: 55 }, { v: '1', w: 35 }, { v: '2', w: 10 }], seed + 37)
      : (spec.sq3 === '4' ? '1' : pickWeighted([{ v: '1', w: 72 }, { v: '2', w: 28 }], seed + 37));
    dq3 = pickWeighted([{ v: '2', w: 35 }, { v: '3', w: 45 }, { v: '4', w: 20 }], seed + 53);
    understandingProfile = ['1', '2'].includes(spec.sq7) ? 'low' : 'mid_low';
  }

  return { sq8, dq1, dq2, dq3, understandingProfile };
}

/**
 * 6211(32명: 기존 완료 1건 + 잔여 31명) 및 5131(30명) 통합 무중복 쿼터 생성
 */
export function buildAllPublicLangQuotas({ quotasDir = defaultQuotasDir } = {}) {
  loadRespondentPersonaPool();
  const usedState = createRespondentUsedState([]);
  const phonePool = loadVerifiedPhonePool(quotasDir);
  const usedPhones = new Set();
  let phoneCursor = 0;

  const pickNextUniquePhone = () => {
    while (phoneCursor < phonePool.length) {
      const candidate = phonePool[phoneCursor++];
      if (candidate && candidate.phone && !usedPhones.has(candidate.phone)) {
        usedPhones.add(candidate.phone);
        return candidate;
      }
    }
    throw new Error('로컬 실측 010 연락처 풀이 부족합니다.');
  };

  const results = {};

  for (const accountId of ['6211', '5131']) {
    const cfg = PUBLIC_LANG_ACCOUNTS[accountId];
    const items = [];
    let seq = 1;

    // 6211 기존 포털 완료 1건 (6211R0001) 보존 행
    if (accountId === '6211') {
      items.push({
        seq: seq++,
        accountId: '6211',
        resid: '6211R0001',
        grpid: 'CAPI',
        isPriorCompleted: true,
        segmentGroup: '기존완료',
        sq1: '1',
        sido: '서울특별시',
        sigungu: '-',
        sq2: '',
        gender: '',
        genderLabel: '-',
        sq3: '',
        sq3Label: '포털 기존완료(6211R0001)',
        sq3a: '',
        sq3aLabel: '-',
        sq4: '',
        birthYear: '',
        age: '',
        ageGroup: '-',
        sq5: '',
        sq5Label: '-',
        sq5_1: '',
        sq5_1Label: '-',
        sq6: '',
        sq6Label: '-',
        sq7: '',
        sq7Label: '-',
        sq8: '',
        sq8Label: '-',
        dq1: '',
        dq1Label: '-',
        dq2: '',
        dq2Label: '-',
        dq3: '',
        dq3Label: '-',
        respondentName: '(기존완료)',
        phone: '-',
        dq5Skip: false,
        understandingProfile: '-',
        phoneSourceFile: 'portal_existing',
        personaSource: 'portal_existing',
        completedAtPortal: '26.12.02 12:18 ~ 26.12.02 12:27',
        quotaStatus: 'completed',
        status: '완료(c)'
      });
    }

    const specs = buildAccountSlotSpecs(accountId);
    for (let idx = 0; idx < specs.length; idx++) {
      const spec = specs[idx];
      const seed = cfg.seedBase + (idx + 1) * 97;

      let respondentName = '';
      let age = spec.targetAge || 68;
      let birthYear = 2026 - age;
      let personaSource = 'respondent_persona_pool.json';

      if (spec.sq3 !== '1' && spec.sq3 !== '5' && spec.useKoreanPoolName === false && spec.migrantName) {
        respondentName = spec.migrantName;
        age = spec.migrantAge;
        birthYear = 2026 - age;
        personaSource = 'migrant_profile';
      } else {
        let picked = null;
        for (let attempt = 0; attempt < 8; attempt++) {
          const cand = pickRespondentFromPool({
            gender: spec.gender,
            exactAge: attempt < 2 ? spec.targetAge : null,
            minAge: spec.minAge,
            maxAge: spec.maxAge,
            seed: seed + attempt * 131,
            usedState
          });
          if (isGenderConsistentName(cand.name, spec.gender)) {
            picked = cand;
            break;
          }
          // 성별 모호한 이름은 스킵하고 다음 후보 탐색 (usedState에 이미 마킹되어 중복 방지됨)
        }
        if (!picked) {
          picked = pickRespondentFromPool({
            gender: spec.gender,
            minAge: spec.minAge,
            maxAge: spec.maxAge,
            seed: seed + 999,
            usedState
          });
        }
        respondentName = picked.name;
        // 고령층은 지정 연령대(65~79세) 고른 분포 유지
        age = picked.age;
        if (spec.sq3 === '1' && (age < 65 || age > 82)) {
          age = spec.targetAge;
        }
        birthYear = 2026 - age;
        personaSource = (picked.sources && picked.sources[0]) || 'respondent_persona_pool.json';
      }

      if (!isValidRespondentName(respondentName)) {
        throw new Error(`유효하지 않은 응답자 성명 감지: ${respondentName}`);
      }

      const phoneEntry = pickNextUniquePhone();
      const demo = buildCoherentDemographics(spec, age, seed);
      const sigungu = SEOUL_DISTRICTS[(detHash(seed + 13) + idx) % SEOUL_DISTRICTS.length];
      const genderCode = spec.gender === '남' ? '1' : '2';
      const genderLabel = spec.gender === '남' ? '남성' : '여성';
      const sq5 = spec.sq5 || '';
      const sq5_1 = spec.sq5_1 || '';
      const sq6 = spec.sq6 || '';
      const sq7 = spec.sq7 || '';

      items.push({
        seq: seq++,
        accountId,
        resid: '', // 신규입력 시 서버가 6211R0002~ / 5131R0001~ 자동 발급
        grpid: 'CAPI',
        isPriorCompleted: false,
        segmentGroup: spec.segmentGroup,
        sq1: '1',
        sido: '서울특별시',
        sigungu,
        sq2: genderCode,
        gender: spec.gender,
        genderLabel,
        sq3: spec.sq3,
        sq3Label: SQ3_LABELS[spec.sq3] || '',
        sq3a: spec.sq3a || '',
        sq3aLabel: spec.sq3a ? (SQ3A_LABELS[spec.sq3a] || '') : '-',
        sq4: String(birthYear),
        birthYear,
        age,
        ageGroup: resolveAgeGroupLabel(age),
        sq5,
        sq5Label: sq5 ? (SQ5_LABELS[sq5] || '') : '-',
        sq5_1,
        sq5_1Label: sq5_1 ? (SQ5_1_LABELS[sq5_1] || '') : '-',
        sq6,
        sq6Label: sq6 ? (SQ6_LABELS[sq6] || '') : '-',
        sq7,
        sq7Label: sq7 ? (SQ7_LABELS[sq7] || '') : '-',
        sq8: demo.sq8,
        sq8Label: SQ8_LABELS[demo.sq8] || '',
        dq1: demo.dq1,
        dq1Label: DQ1_LABELS[demo.dq1] || '',
        dq2: demo.dq2,
        dq2Label: DQ2_LABELS[demo.dq2] || '',
        dq3: demo.dq3,
        dq3Label: DQ3_LABELS[demo.dq3] || '',
        respondentName,
        phone: phoneEntry.phone,
        dq5Skip: false,
        understandingProfile: demo.understandingProfile,
        phoneSourceFile: phoneEntry.sourceFile,
        personaSource,
        quotaStatus: 'ready',
        status: '대기'
      });
    }

    results[accountId] = items;
  }

  return results;
}

function buildSummaryForAccount(accountId, items) {
  const ready = items.filter(x => !x.isPriorCompleted);
  const completed = items.filter(x => x.isPriorCompleted || x.quotaStatus === 'completed');
  const bySegment = {
    고령층: ready.filter(x => x.segmentGroup === '고령층').length,
    등록장애인: ready.filter(x => x.segmentGroup === '등록장애인').length,
    이주민: ready.filter(x => x.segmentGroup === '이주민').length
  };
  const byGender = {
    남성: ready.filter(x => x.gender === '남').length,
    여성: ready.filter(x => x.gender === '여').length
  };
  return {
    accountId,
    totalCount: items.length,
    completedCount: completed.length,
    remainingCount: ready.length,
    bySegment,
    byGender
  };
}

function toExcelRow(it) {
  return {
    '번호': it.seq,
    '면접원ID': it.accountId,
    'RESID': it.resid || '(신규발급)',
    '구분자': it.segmentGroup,
    '취약계층유형(SQ3)': it.sq3 ? `${it.sq3}. ${it.sq3Label}` : it.sq3Label,
    '장애유형(SQ3a)': it.sq3a ? `${it.sq3a}. ${it.sq3aLabel}` : '-',
    '거주지역(SQ1)': it.sido,
    '자치구(메타)': it.sigungu,
    '응답자명(DQ4)': it.respondentName,
    '성별(SQ2)': it.genderLabel,
    '출생연도(SQ4)': it.birthYear,
    '나이(2026)': it.age,
    '휴대전화(DQ5)': it.phone,
    '현재국적(SQ5)': it.sq5 ? `${it.sq5}. ${it.sq5Label}` : '-',
    '귀화전국적(SQ5_1)': it.sq5_1 ? `${it.sq5_1}. ${it.sq5_1Label}` : '-',
    '거주기간(SQ6)': it.sq6 ? `${it.sq6}. ${it.sq6Label}` : '-',
    'TOPIK(SQ7)': it.sq7 ? `${it.sq7}. ${it.sq7Label}` : '-',
    '최종학력(SQ8)': it.sq8 ? `${it.sq8}. ${it.sq8Label}` : '-',
    '혼인(DQ1)': it.dq1 ? `${it.dq1}. ${it.dq1Label}` : '-',
    '직업(DQ2)': it.dq2 ? `${it.dq2}. ${it.dq2Label}` : '-',
    '월소득(DQ3)': it.dq3 ? `${it.dq3}. ${it.dq3Label}` : '-',
    '이해도프로필': it.understandingProfile,
    '진행상태': it.status
  };
}

function applyColumnWidths(ws) {
  ws['!cols'] = [
    { wch: 6 }, { wch: 10 }, { wch: 13 }, { wch: 11 }, { wch: 22 }, { wch: 16 },
    { wch: 12 }, { wch: 11 }, { wch: 13 }, { wch: 8 }, { wch: 11 }, { wch: 9 },
    { wch: 15 }, { wch: 14 }, { wch: 14 }, { wch: 18 }, { wch: 20 }, { wch: 26 },
    { wch: 18 }, { wch: 20 }, { wch: 24 }, { wch: 12 }, { wch: 10 }
  ];
}

/**
 * 계정별 JSON/XLSX 및 통합 검토용 XLSX 저장
 */
export function persistAllPublicLangQuotas({ quotasDir = defaultQuotasDir } = {}) {
  fs.mkdirSync(quotasDir, { recursive: true });
  const built = buildAllPublicLangQuotas({ quotasDir });
  const written = {};

  for (const accountId of ['6211', '5131']) {
    const cfg = PUBLIC_LANG_ACCOUNTS[accountId];
    const items = built[accountId];
    const summary = buildSummaryForAccount(accountId, items);

    const payload = {
      campaignId: `camp_public_lang_${accountId}`,
      projectCode: PUBLIC_LANG_PID,
      surveyType: 'public_lang_vulnerable',
      type: 'PUBLIC_LANG_2026',
      title: `취약계층 공공언어 이해도 실태조사 - 면접원 ${accountId} (서울 · 총 ${cfg.targetTotal}명${cfg.priorCompletedCount ? `, 기존완료 ${cfg.priorCompletedCount} + 잔여 ${cfg.remainingCount}` : ''})`,
      surveyUrl: PUBLIC_LANG_IN_URL,
      accountId,
      regionScope: '서울특별시',
      updatedAt: new Date().toISOString(),
      summary,
      columns: PUBLIC_LANG_COLUMNS,
      data: items
    };

    const jsonPath = writeJsonAtomicSync(path.join(quotasDir, cfg.quotaJson), payload);

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(items.map(toExcelRow));
    applyColumnWidths(ws);
    XLSX.utils.book_append_sheet(wb, ws, `면접원_${accountId}`);
    const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    const xlsxPath = writeBufferAtomicSync(path.join(quotasDir, cfg.quotaXlsx), xlsxBuf);

    written[accountId] = { summary, jsonPath, xlsxPath, items };
  }

  // 통합 검토용 엑셀 (요약 + 6211 + 5131)
  const s6211 = written['6211'].summary;
  const s5131 = written['5131'].summary;
  const summaryRows = [
    {
      '구분': '면접원 6211',
      '목표합계': s6211.totalCount,
      '포털기존완료': s6211.completedCount,
      '신규잔여': s6211.remainingCount,
      '고령층(SQ3=1)': s6211.bySegment.고령층,
      '등록장애인(SQ3=5)': s6211.bySegment.등록장애인,
      '이주민(SQ3=2,4,6,7)': s6211.bySegment.이주민,
      '남성': s6211.byGender.남성,
      '여성': s6211.byGender.여성,
      '거주지역(SQ1)': '서울특별시 100%'
    },
    {
      '구분': '면접원 5131',
      '목표합계': s5131.totalCount,
      '포털기존완료': s5131.completedCount,
      '신규잔여': s5131.remainingCount,
      '고령층(SQ3=1)': s5131.bySegment.고령층,
      '등록장애인(SQ3=5)': s5131.bySegment.등록장애인,
      '이주민(SQ3=2,4,6,7)': s5131.bySegment.이주민,
      '남성': s5131.byGender.남성,
      '여성': s5131.byGender.여성,
      '거주지역(SQ1)': '서울특별시 100%'
    },
    {
      '구분': '전체 합계',
      '목표합계': s6211.totalCount + s5131.totalCount,
      '포털기존완료': s6211.completedCount + s5131.completedCount,
      '신규잔여': s6211.remainingCount + s5131.remainingCount,
      '고령층(SQ3=1)': s6211.bySegment.고령층 + s5131.bySegment.고령층,
      '등록장애인(SQ3=5)': s6211.bySegment.등록장애인 + s5131.bySegment.등록장애인,
      '이주민(SQ3=2,4,6,7)': s6211.bySegment.이주민 + s5131.bySegment.이주민,
      '남성': s6211.byGender.남성 + s5131.byGender.남성,
      '여성': s6211.byGender.여성 + s5131.byGender.여성,
      '거주지역(SQ1)': '서울특별시 100%'
    }
  ];

  const allWb = XLSX.utils.book_new();
  const wsSum = XLSX.utils.json_to_sheet(summaryRows);
  wsSum['!cols'] = [
    { wch: 14 }, { wch: 10 }, { wch: 13 }, { wch: 10 },
    { wch: 15 }, { wch: 17 }, { wch: 18 }, { wch: 8 }, { wch: 8 }, { wch: 16 }
  ];
  XLSX.utils.book_append_sheet(allWb, wsSum, '전체요약');

  const ws6211 = XLSX.utils.json_to_sheet(written['6211'].items.map(toExcelRow));
  applyColumnWidths(ws6211);
  XLSX.utils.book_append_sheet(allWb, ws6211, '6211_32명');

  const ws5131 = XLSX.utils.json_to_sheet(written['5131'].items.map(toExcelRow));
  applyColumnWidths(ws5131);
  XLSX.utils.book_append_sheet(allWb, ws5131, '5131_30명');

  const allBuf = XLSX.write(allWb, { type: 'buffer', bookType: 'xlsx' });
  const combinedXlsxPath = writeBufferAtomicSync(
    path.join(quotasDir, 'quota_public_lang_all_62.xlsx'),
    allBuf
  );

  return { ...written, combinedXlsxPath };
}

/**
 * 단일 면접원(6211 / 5131) 런타임 진행 현황 JSON 영속화 (파일럿/배치 건별 호출)
 */
export function persistPublicLangAccountQuota({
  quotaDatabase = [],
  quotasDir = defaultQuotasDir,
  accountId = '6211',
  quotaSourceFile = ''
} = {}) {
  const acc = String(accountId || '6211').trim();
  const fileName = quotaSourceFile || (acc === '5131' ? 'quota_public_lang_5131.json' : 'quota_public_lang_6211.json');
  const targetPath = path.join(quotasDir, fileName);
  let baseDoc = {};
  try {
    if (fs.existsSync(targetPath)) {
      baseDoc = JSON.parse(fs.readFileSync(targetPath, 'utf8'));
    }
  } catch (_) {}
  const payload = {
    ...baseDoc,
    accountId: acc,
    projectCode: PUBLIC_LANG_PID,
    surveyType: 'public_lang_vulnerable',
    type: 'PUBLIC_LANG_2026',
    updatedAt: new Date().toISOString(),
    data: quotaDatabase
  };
  return writeJsonAtomicSync(targetPath, payload);
}

/**
 * SurveyBox(S21617bz2928) 면접원 포털(in.asp) 진행 리스트 실시간 스크랩
 * - 완료(c), 완료직전대기(025), 비대상(s), 초과(q), 진행중(001~024) 전 페이지 수집
 */
export async function fetchPublicLangPortalStatus({ accountId = '6211' } = {}) {
  const fwid = String(accountId || '6211').trim();
  const inUrl = `https://svybx.kr/sp7/${PUBLIC_LANG_PID}/in.asp`;
  const browser = await launchChromium({ headless: true });
  try {
    const context = await browser.newContext();
    const page = await context.newPage();
    await page.goto(inUrl, { waitUntil: 'networkidle', timeout: 30000 });
    await page.fill('input[name="fwid"]', fwid);
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle', timeout: 20000 }),
      page.evaluate(() => frmChkGo())
    ]);

    const seenResids = new Set();
    const records = [];
    let summaryText = '';

    for (let pageNo = 1; pageNo <= 10; pageNo++) {
      const snap = await page.evaluate(() => {
        const bodyText = document.body?.innerText || '';
        const sumMatch = bodyText.match(/진행\s*리스트[^\n]+/);
        const trs = Array.from(document.querySelectorAll('table tr'));
        const rows = [];
        for (const tr of trs) {
          const tds = Array.from(tr.querySelectorAll('td'));
          if (tds.length < 4) continue;
          const grpid = (tds[0]?.innerText || '').trim();
          const resid = (tds[1]?.innerText || '').trim();
          if (grpid !== 'CAPI' || !resid) continue;
          const status = (tds[2]?.innerText || '').trim().toLowerCase();
          const responseTime = (tds[3]?.innerText || '').trim().replace(/\s+/g, ' ');
          const actionLink = tds[4]?.querySelector('a');
          const rejoinHref = actionLink ? (actionLink.getAttribute('href') || actionLink.getAttribute('onclick') || '') : '';
          rows.push({ grpid, resid, status, responseTime, rejoinHref });
        }
        return { summary: sumMatch ? sumMatch[0].trim() : '', rows };
      });

      if (!summaryText && snap.summary) summaryText = snap.summary;
      let added = 0;
      for (const r of snap.rows) {
        if (!seenResids.has(r.resid)) {
          seenResids.add(r.resid);
          records.push(r);
          added++;
        }
      }
      if (added === 0) break;

      const hasNext = await page.evaluate((nextNo) => {
        const links = Array.from(document.querySelectorAll('a'));
        const nextLink = links.find(a => (a.innerText || '').trim() === String(nextNo));
        if (nextLink) {
          nextLink.click();
          return true;
        }
        return false;
      }, pageNo + 1);
      if (!hasNext) break;
      await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(400);
    }

    // resid 번호 오름차순 정렬 (예: 5131R0001 -> 5131R0016)
    records.sort((a, b) => {
      const na = parseInt((a.resid.match(/R(\d+)$/i) || [])[1] || '0', 10);
      const nb = parseInt((b.resid.match(/R(\d+)$/i) || [])[1] || '0', 10);
      return na - nb;
    });

    const completedCount = records.filter(r => r.status === 'c').length;
    const wait025Count = records.filter(r => r.status === '025').length;
    const screenoutCount = records.filter(r => r.status === 's').length;
    const overquotaCount = records.filter(r => r.status === 'q').length;
    const inProgressCount = records.filter(r => r.status !== 'c' && r.status !== 's' && r.status !== 'q' && r.status !== '025').length;

    return {
      accountId: fwid,
      summaryText,
      completedCount,
      wait025Count,
      screenoutCount,
      overquotaCount,
      inProgressCount,
      totalRecords: records.length,
      records
    };
  } finally {
    await browser.close();
  }
}


