/**
 * 오토서베이 통합 응답자 페르소나 마스터 DB (이름·성별·나이 7,000명+ 자동 누적) 관리 및 배정 유틸리티
 * - 시드 DB(Git 추적): data/respondent_persona_pool.json (7,000명: 연령대×성별 각 500명, 100% 고유 이름)
 * - 런타임 자동 누적 DB(Git 제외): data/runtime/respondent_persona_additions.json
 * - 연동 구글 시트(7,000명 마스터): https://docs.google.com/spreadsheets/d/1w8znhqCDpEqRbk4mYPqiyAVQwPKbpj_g6WZVhEphezs/edit
 * - 역할:
 *   1) 신규/범용 B2C·B2B 설문 쿼터 생성 및 설문 자동 응답 실행 시 조건(성별, 나이, 연령대)에 맞는
 *      응답자 프로필(이름·성별·나이)을 캠페인 내 중복 없이 결정론적으로 배정·재활용합니다.
 *   2) 오토서베이에 기존 풀에 없는 유효 실명(이름·성별·나이)이 유입될 때마다
 *      런타임 누적 DB에 자동으로 중복 없이 추가·영속화하여 풀을 지속적으로 확장합니다.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { writeJsonAtomicSync } from './atomic-file.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const RESPONDENT_POOL_PATH = path.resolve(__dirname, '..', '..', 'data', 'respondent_persona_pool.json');
export const DEFAULT_RESPONDENT_POOL_ADDITIONS_PATH = path.resolve(
  __dirname,
  '..',
  '..',
  'data',
  'runtime',
  'respondent_persona_additions.json'
);
export const LEGACY_CEO_POOL_PATH = path.resolve(__dirname, '..', '..', 'data', 'ceo_persona_pool.json');
export const RESPONDENT_POOL_GOOGLE_SHEET_ID = '1w8znhqCDpEqRbk4mYPqiyAVQwPKbpj_g6WZVhEphezs';
export const RESPONDENT_POOL_GOOGLE_SHEET_URL = `https://docs.google.com/spreadsheets/d/${RESPONDENT_POOL_GOOGLE_SHEET_ID}/edit`;
export const LEGACY_RESPONDENT_POOL_GOOGLE_SHEET_ID = '13mKKRWN09YHep3Aodt2F9h_xoPgDmX6QOLTBbTqtIQ0';

const PLACEHOLDER_NAME_PATTERNS = [
  /^응답자/,
  /^미배정/,
  /^테스트/,
  /^대표자$/,
  /^점포주$/,
  /^관리소장$/,
  /^관리인$/,
  /^담당자$/,
  /^무기명$/,
  /^미상$/,
  /^합계$/,
  /^거절$/,
  /^없음$/,
  /^모름$/,
  /^비해당$/,
  /^미정$/,
  /^공란$/,
  /^익명$/,
  /^본인$/,
  /^미확인$/,
  /^불명$/,
  /^기타$/,
  /^홍길동$/,
  /^(김|이|박)(철수|영희)$/,
  /^null$/i,
  /^undefined$/i,
  /^\-+$/,
  /\*/
];

const FEMALE_LAST_SYLLABLES = new Set([
  '순', '숙', '희', '자', '옥', '정', '연', '미', '은', '혜', '선', '영', '화', '주',
  '경', '란', '아', '나', '진', '애', '례', '임', '심', '리', '율', '서', '원', '림'
]);
const MALE_LAST_SYLLABLES = new Set([
  '우', '구', '호', '만', '종', '준', '열', '흥', '익', '성', '현', '근', '환', '석',
  '명', '수', '웅', '덕', '찬', '철', '민', '남', '길', '균', '인', '섭', '규', '재',
  '복', '용', '렬', '두', '강', '혁', '훈', '창', '학', '형', '욱', '완', '식'
]);

let customAdditionsPath = process.env.RESPONDENT_POOL_ADDITIONS_PATH || null;
let cachedPoolPayload = null;
let cachedPoolNameSet = null;
let cachedSeedMtimeMs = -1;
let cachedAdditionsMtimeMs = -1;
let cachedAdditionsResolvedPath = null;

export function getRespondentPoolAdditionsPath() {
  return customAdditionsPath ? path.resolve(customAdditionsPath) : DEFAULT_RESPONDENT_POOL_ADDITIONS_PATH;
}

/**
 * 단위 테스트 격리용 런타임 누적 DB 경로 지정 헬퍼
 */
export function setRespondentPoolAdditionsPath(filePath = null) {
  customAdditionsPath = filePath || null;
  invalidateRespondentPoolCache();
}

export function invalidateRespondentPoolCache() {
  cachedPoolPayload = null;
  cachedPoolNameSet = null;
  cachedSeedMtimeMs = -1;
  cachedAdditionsMtimeMs = -1;
  cachedAdditionsResolvedPath = null;
}

/**
 * 나이를 표준 연령대 문자열('10대' ~ '70대 이상')로 변환
 */
export function resolveAgeGroupLabel(age) {
  const n = parseInt(age, 10);
  if (isNaN(n) || n < 20) return '10대';
  if (n < 30) return '20대';
  if (n < 40) return '30대';
  if (n < 50) return '40대';
  if (n < 60) return '50대';
  if (n < 70) return '60대';
  return '70대 이상';
}

/**
 * 성별 입력값('남', '남성', '남자', '1', 'M' 등)을 표준 '남' | '여' | '' 로 정규화
 */
export function normalizePoolGender(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const lower = s.toLowerCase();
  if (s === '남' || s === '남자' || s === '남성' || s === '1' || lower === 'm' || lower === 'male') return '남';
  if (s === '여' || s === '여자' || s === '여성' || s === '2' || lower === 'f' || lower === 'female') return '여';
  return '';
}

/**
 * 연령대 텍스트('20대', '20대 초반 대학생', 'age70', '30대이하', '60대 이상' 등)에서 [minAge, maxAge] 범위 파싱
 */
export function parseAgeRangeConstraint(ageGroupOrText) {
  const s = String(ageGroupOrText ?? '').trim();
  if (!s) return null;

  if (/10대|청소년|중학|고등/.test(s)) return { minAge: 14, maxAge: 19 };
  if (/20대\s*초반/.test(s)) return { minAge: 20, maxAge: 24 };
  if (/20대\s*후반/.test(s)) return { minAge: 25, maxAge: 29 };
  if (/30대\s*이하/.test(s)) return { minAge: 20, maxAge: 39 };
  if (/70대|age70|70세\s*이상/.test(s)) return { minAge: 70, maxAge: 100 };
  if (/60대\s*이상/.test(s)) return { minAge: 60, maxAge: 100 };

  const decadeMatch = s.match(/(10|20|30|40|50|60|70)\s*대/);
  if (decadeMatch) {
    const base = parseInt(decadeMatch[1], 10);
    return { minAge: base, maxAge: base === 70 ? 100 : base + 9 };
  }

  const ageCodeMatch = s.match(/^age(10|20|30|40|50|60|70)$/i);
  if (ageCodeMatch) {
    const base = parseInt(ageCodeMatch[1], 10);
    return { minAge: base, maxAge: base === 70 ? 100 : base + 9 };
  }

  const exactNum = parseInt(s, 10);
  if (!isNaN(exactNum) && String(exactNum) === s && exactNum >= 10 && exactNum <= 105) {
    return { minAge: exactNum, maxAge: exactNum };
  }

  return null;
}

/**
 * 유효한 실명인지 판별 (플레이스홀더·마스킹·공란 제외)
 */
export function isValidRespondentName(name) {
  const s = String(name ?? '').trim();
  if (!s || s.length < 2) return false;
  for (const pat of PLACEHOLDER_NAME_PATTERNS) {
    if (pat.test(s)) return false;
  }
  const cleaned = s.replace(/\(.*?\)/g, '').replace(/\s+외\s*\d+.*$/, '').replace(/\s+/g, '');
  return /^[가-힣]{2,5}$/.test(cleaned);
}

export function hashRespondentSeed(seedValue) {
  const s = String(seedValue ?? 'respondent_seed');
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  // Murmur3 32-bit finalizer (연속 시드 row_1, row_2, row_3 간 나이/인덱스 쏠림 원천 차단)
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b);
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35);
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * 한글 이름 기반 성별 추론 (풀 내 실측 일치 우선 ➔ 끝글자 규칙 ➔ 풀 빈도)
 */
export function inferGenderByName(name, poolItems = []) {
  if (!name || typeof name !== 'string') return '남';
  const trimmed = name.trim();
  const exact = poolItems.find(p => p.name === trimmed);
  if (exact && (exact.gender === '남' || exact.gender === '여')) {
    return exact.gender;
  }
  const given2 = trimmed.slice(-2);
  if (['성민', '궁민', '정민', '철민', '영민', '종민', '동민', '현민'].includes(given2)) {
    return '남';
  }
  const lastChar = trimmed[trimmed.length - 1];
  if (FEMALE_LAST_SYLLABLES.has(lastChar) && !MALE_LAST_SYLLABLES.has(lastChar)) return '여';
  if (MALE_LAST_SYLLABLES.has(lastChar) && !FEMALE_LAST_SYLLABLES.has(lastChar)) return '남';

  let maleHits = 0;
  let femaleHits = 0;
  for (const p of poolItems) {
    if (p.name && p.name[p.name.length - 1] === lastChar) {
      if (p.gender === '남') maleHits++;
      else if (p.gender === '여') femaleHits++;
    }
  }
  return femaleHits > maleHits ? '여' : '남';
}

function getFileMtimeMs(filePath) {
  try {
    return fs.existsSync(filePath) ? fs.statSync(filePath).mtimeMs : 0;
  } catch (_) {
    return 0;
  }
}

function normalizePoolEntry(it, fallbackSeq) {
  if (!it || typeof it !== 'object') return null;
  const name = String(it.name || '').trim();
  const gender = normalizePoolGender(it.gender);
  const ageNum = parseInt(it.age, 10);
  if (!name || !gender || isNaN(ageNum) || ageNum < 10 || ageNum > 105) return null;
  return {
    seq: it.seq || fallbackSeq,
    name,
    gender,
    age: ageNum,
    ageGroup: it.ageGroup || resolveAgeGroupLabel(ageNum),
    birthYear: it.birthYear || (2026 - ageNum),
    origin: it.origin || 'real',
    sources: Array.isArray(it.sources) ? it.sources : [],
    ...(it.addedAt ? { addedAt: it.addedAt } : {})
  };
}

/**
 * 통합 응답자 페르소나 마스터 DB 로드 (시드 DB + 런타임 자동 누적 DB 통합, mtime 캐싱 지원)
 * @returns {Array<{seq:number, name:string, gender:string, age:number, ageGroup:string, birthYear:number, origin?:string, sources?:string[]}>}
 */
export function loadRespondentPersonaPool() {
  const additionsPath = getRespondentPoolAdditionsPath();
  const seedMtime = getFileMtimeMs(RESPONDENT_POOL_PATH);
  const additionsMtime = getFileMtimeMs(additionsPath);

  if (
    cachedPoolPayload &&
    Array.isArray(cachedPoolPayload.items) &&
    cachedSeedMtimeMs === seedMtime &&
    cachedAdditionsMtimeMs === additionsMtime &&
    cachedAdditionsResolvedPath === additionsPath
  ) {
    return cachedPoolPayload.items;
  }

  let baseMeta = {};
  const merged = [];
  const nameSet = new Set();
  let maxSeq = 0;

  try {
    if (fs.existsSync(RESPONDENT_POOL_PATH)) {
      const parsed = JSON.parse(fs.readFileSync(RESPONDENT_POOL_PATH, 'utf-8'));
      const rawItems = Array.isArray(parsed) ? parsed : (parsed.items || []);
      if (!Array.isArray(parsed) && parsed && typeof parsed === 'object') {
        baseMeta = parsed;
      }
      for (let i = 0; i < rawItems.length; i++) {
        const entry = normalizePoolEntry(rawItems[i], i + 1);
        if (!entry || nameSet.has(entry.name)) continue;
        nameSet.add(entry.name);
        if (entry.seq > maxSeq) maxSeq = entry.seq;
        merged.push(entry);
      }
    }
  } catch (err) {
    console.warn('[RespondentPool] 마스터 DB 로드 경고:', err.message);
  }

  // 폴백: 시드 DB가 비어 있을 때만 legacy ceo_persona_pool.json 사용
  if (merged.length === 0) {
    try {
      if (fs.existsSync(LEGACY_CEO_POOL_PATH)) {
        const legacy = JSON.parse(fs.readFileSync(LEGACY_CEO_POOL_PATH, 'utf-8'));
        if (Array.isArray(legacy)) {
          for (let i = 0; i < legacy.length; i++) {
            const it = legacy[i];
            const entry = normalizePoolEntry({
              ...it,
              age: parseInt(it?.age, 10) || 45,
              sources: ['기존 이름모음 (CEO 페르소나 풀)']
            }, i + 1);
            if (!entry || nameSet.has(entry.name)) continue;
            nameSet.add(entry.name);
            if (entry.seq > maxSeq) maxSeq = entry.seq;
            merged.push(entry);
          }
        }
      }
    } catch (err) {
      console.warn('[RespondentPool] 레거시 CEO 풀 로드 경고:', err.message);
    }
  }

  // 런타임 자동 누적 DB(data/runtime/respondent_persona_additions.json) 병합
  let runtimeAddedCount = 0;
  try {
    if (fs.existsSync(additionsPath)) {
      const parsedAdd = JSON.parse(fs.readFileSync(additionsPath, 'utf-8'));
      const rawAdditions = Array.isArray(parsedAdd) ? parsedAdd : (parsedAdd.items || []);
      for (let i = 0; i < rawAdditions.length; i++) {
        const candidate = rawAdditions[i];
        const entry = normalizePoolEntry({
          ...candidate,
          seq: maxSeq + 1,
          origin: 'real'
        }, maxSeq + 1);
        if (!entry || nameSet.has(entry.name)) continue;
        nameSet.add(entry.name);
        maxSeq += 1;
        runtimeAddedCount += 1;
        merged.push(entry);
      }
    }
  } catch (err) {
    console.warn('[RespondentPool] 런타임 누적 DB 로드 경고:', err.message);
  }

  cachedPoolPayload = {
    ...baseMeta,
    runtimeAddedCount,
    items: merged
  };
  cachedPoolNameSet = nameSet;
  cachedSeedMtimeMs = seedMtime;
  cachedAdditionsMtimeMs = additionsMtime;
  cachedAdditionsResolvedPath = additionsPath;
  return merged;
}

/**
 * 단일 쿼터/응답자 레코드에서 풀 자동 누적용 표준 프로필(이름·성별·나이) 추출
 * - 이름·성별·나이 3개 항목이 모두 명확히 유효한 경우에만 반환 (추정/가짜 데이터 생성 및 전화번호 저장 원천 금지)
 */
export function extractNormalizedRespondentProfile(row, sourceLabel = '오토서베이 런타임 추가') {
  if (!row || typeof row !== 'object') return null;

  const rawName = row.name || row.respondentName || row.ceoName || row.memberName || '';
  if (!isValidRespondentName(rawName)) return null;
  const cleanName = String(rawName)
    .trim()
    .replace(/\(.*?\)/g, '')
    .replace(/\s+외\s*\d+.*$/, '')
    .replace(/\s+/g, '');
  if (!/^[가-힣]{2,4}$/.test(cleanName)) return null;

  const gender = normalizePoolGender(row.gender || row.ceoGender || row.genderFull || row.sex);
  if (gender !== '남' && gender !== '여') return null;

  let ageNum = parseInt(row.age ?? row.ceoAge, 10);
  if (isNaN(ageNum) || ageNum < 14 || ageNum > 95) {
    const by = parseInt(row.birthYear ?? row.birth, 10);
    if (!isNaN(by) && by >= 1931 && by <= 2012) {
      ageNum = 2026 - by;
    }
  }
  if (isNaN(ageNum) || ageNum < 14 || ageNum > 95) return null;

  const srcText = String(sourceLabel || '오토서베이 런타임 추가').trim();
  return {
    name: cleanName,
    gender,
    age: ageNum,
    ageGroup: resolveAgeGroupLabel(ageNum),
    birthYear: 2026 - ageNum,
    origin: 'real',
    sources: srcText ? [srcText] : ['오토서베이 런타임 추가']
  };
}

/**
 * 오토서베이에 새로 유입된 쿼터/응답자 목록 중 마스터 DB에 없는 유효 실명(이름·성별·나이)만
 * 런타임 누적 DB(data/runtime/respondent_persona_additions.json)에 중복 없이 원자적 자동 추가합니다.
 */
export function ingestRespondentsIntoPool(rows = [], options = {}) {
  const list = Array.isArray(rows) ? rows : (rows ? [rows] : []);
  if (list.length === 0) {
    return { addedCount: 0, totalCount: loadRespondentPersonaPool().length, addedNames: [] };
  }

  const pool = loadRespondentPersonaPool();
  const knownNames = cachedPoolNameSet || new Set(pool.map(it => it.name));
  const sourceLabel = options.sourceLabel || '오토서베이 런타임 추가';

  const newEntries = [];
  const batchSeen = new Set();

  for (const row of list) {
    const candidates = [];
    const primary = extractNormalizedRespondentProfile(row, sourceLabel);
    if (primary) candidates.push(primary);
    if (row && typeof row === 'object' && row.ceoName && row.ceoName !== row.name && row.ceoName !== row.respondentName) {
      const ceoProfile = extractNormalizedRespondentProfile({
        name: row.ceoName,
        gender: row.ceoGender,
        age: row.ceoAge,
        birthYear: row.ceoBirthYear
      }, sourceLabel);
      if (ceoProfile) candidates.push(ceoProfile);
    }
    for (const profile of candidates) {
      if (knownNames.has(profile.name) || batchSeen.has(profile.name)) continue;
      batchSeen.add(profile.name);
      newEntries.push(profile);
    }
  }

  if (newEntries.length === 0) {
    return { addedCount: 0, totalCount: pool.length, addedNames: [] };
  }

  const targetPath = options.additionsPath
    ? path.resolve(options.additionsPath)
    : getRespondentPoolAdditionsPath();
  const nowIso = new Date().toISOString();

  let existingAdditions = [];
  try {
    if (fs.existsSync(targetPath)) {
      const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf-8'));
      existingAdditions = Array.isArray(parsed) ? parsed : (Array.isArray(parsed?.items) ? parsed.items : []);
    }
  } catch (err) {
    console.warn('[RespondentPool] 기존 런타임 누적 DB 읽기 경고:', err.message);
  }

  const existingAddNameSet = new Set(existingAdditions.map(it => String(it?.name || '').trim()).filter(Boolean));
  const appended = [];
  for (const entry of newEntries) {
    if (existingAddNameSet.has(entry.name)) continue;
    existingAddNameSet.add(entry.name);
    appended.push({
      ...entry,
      addedAt: nowIso
    });
  }

  if (appended.length === 0) {
    return { addedCount: 0, totalCount: pool.length, addedNames: [] };
  }

  const nextItems = [...existingAdditions, ...appended];
  const payload = {
    version: '2.0',
    title: '오토서베이 통합 응답자 페르소나 런타임 자동 누적 DB',
    updatedAt: nowIso,
    totalCount: nextItems.length,
    items: nextItems
  };

  writeJsonAtomicSync(targetPath, payload, 2);
  invalidateRespondentPoolCache();
  const refreshed = loadRespondentPersonaPool();

  return {
    addedCount: appended.length,
    totalCount: refreshed.length,
    addedNames: appended.map(it => it.name),
    additionsPath: targetPath
  };
}

/**
 * 통합 응답자 페르소나 풀 메타데이터 및 연령대×성별 통계 조회
 */
export function getRespondentPoolStats() {
  const items = loadRespondentPersonaPool();
  const bands = ['10대', '20대', '30대', '40대', '50대', '60대', '70대 이상'];
  const summaryByAgeGroup = {};
  for (const b of bands) {
    summaryByAgeGroup[b] = { male: 0, female: 0, total: 0 };
  }
  let maleCount = 0;
  let femaleCount = 0;
  let realCount = 0;
  let statisticalCount = 0;
  for (const it of items) {
    const b = summaryByAgeGroup[it.ageGroup] ? it.ageGroup : resolveAgeGroupLabel(it.age);
    if (it.gender === '남') {
      maleCount++;
      summaryByAgeGroup[b].male++;
    } else {
      femaleCount++;
      summaryByAgeGroup[b].female++;
    }
    if (it.origin === 'statistical') {
      statisticalCount++;
    } else {
      realCount++;
    }
    summaryByAgeGroup[b].total++;
  }
  return {
    title: cachedPoolPayload?.title || '오토서베이 통합 응답자 페르소나 마스터 DB (이름·성별·나이 7,000명+)',
    googleSheetId: RESPONDENT_POOL_GOOGLE_SHEET_ID,
    googleSheetUrl: RESPONDENT_POOL_GOOGLE_SHEET_URL,
    referenceYear: cachedPoolPayload?.referenceYear || 2026,
    totalCount: items.length,
    maleCount,
    femaleCount,
    realCount,
    statisticalCount,
    runtimeAddedCount: cachedPoolPayload?.runtimeAddedCount || 0,
    summaryByAgeGroup
  };
}

/**
 * 캠페인/배치 단위 중복 방지 및 나이 균등 분산 상태 객체 생성
 */
export function createRespondentUsedState(existingItems = []) {
  const state = {
    usedSeqs: new Set(),
    usedNames: new Set(),
    usedAgeCounts: new Map(),
    lastPickedAge: null,
    lastPickedAgeByKey: new Map()
  };
  if (Array.isArray(existingItems)) {
    for (const row of existingItems) {
      if (!row) continue;
      const rawName = row.name || row.respondentName || row.ceoName || row.memberName;
      if (isValidRespondentName(rawName)) {
        state.usedNames.add(String(rawName).trim());
      }
      const existingAge = parseInt(row.age ?? row.ceoAge, 10);
      if (!isNaN(existingAge) && existingAge >= 10 && existingAge <= 105) {
        state.usedAgeCounts.set(existingAge, (state.usedAgeCounts.get(existingAge) || 0) + 1);
      }
    }
  }
  return state;
}

function recordPickedRespondent(state, picked, scopeKey) {
  state.usedSeqs.add(picked.seq);
  state.usedNames.add(picked.name);
  if (!(state.usedAgeCounts instanceof Map)) {
    state.usedAgeCounts = new Map();
  }
  if (!(state.lastPickedAgeByKey instanceof Map)) {
    state.lastPickedAgeByKey = new Map();
  }
  state.usedAgeCounts.set(picked.age, (state.usedAgeCounts.get(picked.age) || 0) + 1);
  state.lastPickedAge = picked.age;
  if (scopeKey) {
    state.lastPickedAgeByKey.set(scopeKey, picked.age);
  }
}

/**
 * 조건(성별, 정확 나이, 최소/최대 나이, 연령대)에 부합하는 응답자 1명을 마스터 DB에서 중복 없이 선택
 * - 동일 연령대 내 나이가 특정 값(예: 21, 21, 21, 21)에 몰리지 않도록
 *   사용 횟수가 가장 적은 나이를 우선하고 직전 선택 나이와 연속 중복을 회피하며 자연스럽게 분산(예: 21, 26, 27, 25)합니다.
 */
export function pickRespondentFromPool({
  gender = '',
  exactAge = null,
  minAge = null,
  maxAge = null,
  ageGroup = '',
  seed = 1,
  usedState = null
} = {}) {
  const pool = loadRespondentPersonaPool();
  if (pool.length === 0) {
    return { seq: 0, name: '김민수', gender: '남', age: 35, ageGroup: '30대', birthYear: 1991, sources: [] };
  }

  const state = usedState || createRespondentUsedState();
  if (!(state.usedAgeCounts instanceof Map)) state.usedAgeCounts = new Map();
  if (!(state.lastPickedAgeByKey instanceof Map)) state.lastPickedAgeByKey = new Map();

  const targetGender = normalizePoolGender(gender);
  const parsedRange = parseAgeRangeConstraint(ageGroup);

  const exactAgeNum = (exactAge !== null && exactAge !== undefined && !isNaN(parseInt(exactAge, 10)))
    ? parseInt(exactAge, 10)
    : null;
  const minA = (minAge !== null && minAge !== undefined && !isNaN(parseInt(minAge, 10)))
    ? parseInt(minAge, 10)
    : (exactAgeNum !== null ? exactAgeNum : (parsedRange ? parsedRange.minAge : 10));
  const maxA = (maxAge !== null && maxAge !== undefined && !isNaN(parseInt(maxAge, 10)))
    ? parseInt(maxAge, 10)
    : (exactAgeNum !== null ? exactAgeNum : (parsedRange ? parsedRange.maxAge : 100));

  const scopeKey = `${targetGender || 'all'}|${minA}-${maxA}`;
  const prevScopeAge = state.lastPickedAgeByKey.has(scopeKey)
    ? state.lastPickedAgeByKey.get(scopeKey)
    : state.lastPickedAge;

  // 단계별 매칭:
  // pass 0: 미사용 이름 + 성별 일치 + 정확 연령 범위 [minA, maxA]
  // pass 1: 미사용 이름 + 성별 일치 + 근접 연령 범위 [minA-3, maxA+3]
  // pass 2: 미사용 이름 + 성별 일치 + 성인/청소년 구분 유지 (minA >= 20 이면 20세 이상)
  // pass 3: 미사용 seq + 성별 일치 + [minA, maxA]
  // pass 4: 성별 일치 아무나
  const adultFloor = minA >= 20 ? 20 : 10;
  for (let pass = 0; pass < 5; pass++) {
    const ageBuckets = new Map();

    for (let i = 0; i < pool.length; i++) {
      const cand = pool[i];
      if (targetGender && cand.gender !== targetGender) continue;

      if (pass <= 2 && (state.usedSeqs.has(cand.seq) || state.usedNames.has(cand.name))) continue;
      if (pass === 3 && state.usedSeqs.has(cand.seq)) continue;

      if (pass === 0 && (cand.age < minA || cand.age > maxA)) continue;
      if (pass === 1 && (cand.age < Math.max(adultFloor, minA - 3) || cand.age > maxA + 3)) continue;
      if (pass === 2 && cand.age < adultFloor) continue;
      if (pass === 3 && (cand.age < minA || cand.age > maxA)) continue;

      let bucket = ageBuckets.get(cand.age);
      if (!bucket) {
        bucket = [];
        ageBuckets.set(cand.age, bucket);
      }
      bucket.push(cand);
    }

    if (ageBuckets.size === 0) continue;

    const availableAges = Array.from(ageBuckets.keys()).sort((a, b) => a - b);
    let minUsage = Infinity;
    for (const age of availableAges) {
      const u = state.usedAgeCounts.get(age) || 0;
      if (u < minUsage) minUsage = u;
    }

    // 1순위: 현재까지 가장 적게 뽑힌 나이들 (연령대 내 전 연령 균등 배치 보장)
    let candidateAges = availableAges.filter(age => (state.usedAgeCounts.get(age) || 0) === minUsage);

    // 2순위: 직전 선택 나이와 연속 동일 나이 방지 (예: 21, 21 방지 -> 21, 26, 27, 25)
    if (prevScopeAge !== null && prevScopeAge !== undefined && availableAges.length > 1) {
      const nonRepeat = candidateAges.filter(age => age !== prevScopeAge);
      if (nonRepeat.length > 0) {
        candidateAges = nonRepeat;
      } else {
        // 최소 사용 횟수 나이가 직전 나이 1개뿐이면 다음으로 적게 쓰인 다른 나이 허용
        const otherAges = availableAges.filter(age => age !== prevScopeAge);
        let nextMin = Infinity;
        for (const age of otherAges) {
          const u = state.usedAgeCounts.get(age) || 0;
          if (u < nextMin) nextMin = u;
        }
        candidateAges = otherAges.filter(age => (state.usedAgeCounts.get(age) || 0) === nextMin);
      }
    }

    const ageIdx = hashRespondentSeed(`${seed}|age|${pass}|${scopeKey}|${state.usedNames.size}`) % candidateAges.length;
    const chosenAge = candidateAges[ageIdx];
    const bucket = ageBuckets.get(chosenAge);
    const candIdx = hashRespondentSeed(`${seed}|cand|${pass}|${chosenAge}|${state.usedNames.size}`) % bucket.length;
    const picked = bucket[candIdx];

    recordPickedRespondent(state, picked, scopeKey);
    return { ...picked };
  }

  const fallback = pool[hashRespondentSeed(seed) % pool.length];
  recordPickedRespondent(state, fallback, scopeKey);
  return { ...fallback };
}

/**
 * 단일 설문 쿼터 객체에서 이름·성별·나이 중 누락되거나 플레이스홀더('응답자_6001', '대표자', '점포주' 등)인 항목만
 * 마스터 DB(7,000명+)에서 정합성 있게 채워 반환합니다. (기존 실측값은 100% 보존)
 */
export function fillMissingRespondentProfile(quotaItem = {}, options = {}) {
  const {
    mode = 'auto', // 'b2c' | 'b2b' | 'youth' | 'auto'
    minAge = null,
    maxAge = null,
    usedState = null,
    seedFallback = 1
  } = options;

  const pool = loadRespondentPersonaPool();
  if (pool.length === 0 || !quotaItem || typeof quotaItem !== 'object') return quotaItem;

  const state = usedState || createRespondentUsedState();
  const item = { ...quotaItem };

  const rawName = item.name || item.respondentName || item.ceoName || item.memberName || '';
  const hasRealName = isValidRespondentName(rawName);
  const cleanExistingName = hasRealName
    ? String(rawName).replace(/\(.*?\)/g, '').replace(/\s+외\s*\d+.*$/, '').replace(/\s+/g, '')
    : '';

  const existingGender = normalizePoolGender(item.gender || item.ceoGender || item.genderFull);
  const hasGender = Boolean(existingGender);

  let existingAge = parseInt(item.age ?? item.ceoAge, 10);
  if ((isNaN(existingAge) || existingAge < 10) && item.birthYear) {
    const by = parseInt(item.birthYear, 10);
    if (!isNaN(by) && by >= 1920 && by <= 2016) {
      existingAge = 2026 - by;
    }
  }
  const hasAge = !isNaN(existingAge) && existingAge >= 10 && existingAge <= 105;

  if (hasRealName && hasGender && hasAge) {
    state.usedNames.add(cleanExistingName);
    return item;
  }

  // 모드 및 부가 필드(학교급, 개업연도, 연령대)에 따른 연령 범위 산출
  const inferredMode = mode !== 'auto'
    ? mode
    : ((item.schoolGrade || item.schoolFull) ? 'youth' : ((item.bizNumber || item.openDate || item.marketName) ? 'b2b' : 'b2c'));

  let targetMinAge = minAge;
  let targetMaxAge = maxAge;

  if (hasAge) {
    targetMinAge = existingAge;
    targetMaxAge = existingAge;
  } else {
    const rangeFromGroup = parseAgeRangeConstraint(item.ageGroup || item.ageGroupLabel || item.ageGroupKey);
    if (rangeFromGroup) {
      targetMinAge = rangeFromGroup.minAge;
      targetMaxAge = rangeFromGroup.maxAge;
    } else if (inferredMode === 'youth') {
      if (item.schoolGrade === '중' || item.schoolFull === '중학생') {
        targetMinAge = 14;
        targetMaxAge = 16;
      } else if (item.schoolGrade === '고' || item.schoolFull === '고등학생') {
        targetMinAge = 17;
        targetMaxAge = 18;
      } else {
        targetMinAge = 14;
        targetMaxAge = 18;
      }
    } else if (inferredMode === 'b2b') {
      let minCeoAge = 31;
      if (item.openDate) {
        const openYear = parseInt(String(item.openDate).slice(0, 4), 10);
        if (!isNaN(openYear) && openYear >= 1960 && openYear <= 2026) {
          minCeoAge = Math.min(68, Math.max(31, (2026 - openYear) + 23));
        }
      }
      targetMinAge = targetMinAge ?? minCeoAge;
      targetMaxAge = targetMaxAge ?? 72;
    } else {
      targetMinAge = targetMinAge ?? 20;
      targetMaxAge = targetMaxAge ?? 75;
    }
  }

  const seed = item.uid || item.idx || item.bizNumber || item.respondId || item.companyName || item.seq || item.index || seedFallback;

  let finalName = cleanExistingName;
  let finalGender = existingGender;
  let finalAge = hasAge ? existingAge : null;

  if (!hasRealName) {
    const chosen = pickRespondentFromPool({
      gender: existingGender,
      exactAge: hasAge ? existingAge : null,
      minAge: targetMinAge,
      maxAge: targetMaxAge,
      ageGroup: item.ageGroup || item.ageGroupLabel || '',
      seed,
      usedState: state
    });
    finalName = chosen.name;
    if (!finalGender) finalGender = chosen.gender;
    if (finalAge === null) finalAge = hasAge ? existingAge : chosen.age;
  } else {
    state.usedNames.add(cleanExistingName);
    const exactInPool = pool.find(
      p => p.name === cleanExistingName &&
        (!existingGender || p.gender === existingGender) &&
        p.age >= (targetMinAge ?? 10) &&
        p.age <= (targetMaxAge ?? 100)
    ) || pool.find(p => p.name === cleanExistingName && (!existingGender || p.gender === existingGender));

    if (exactInPool) {
      if (!finalGender) finalGender = exactInPool.gender;
      if (finalAge === null) {
        finalAge = Math.max(targetMinAge ?? 10, Math.min(targetMaxAge ?? 100, exactInPool.age));
      }
      state.usedSeqs.add(exactInPool.seq);
    } else {
      if (!finalGender) finalGender = inferGenderByName(cleanExistingName, pool);
      if (finalAge === null) {
        const ageRef = pickRespondentFromPool({
          gender: finalGender,
          minAge: targetMinAge,
          maxAge: targetMaxAge,
          seed,
          usedState: { usedSeqs: state.usedSeqs, usedNames: new Set() }
        });
        finalAge = Math.max(targetMinAge ?? 10, Math.min(targetMaxAge ?? 100, ageRef.age));
      }
    }
  }

  // 기존 스키마 호환 필드 일괄 반영 (기존 실측 필드는 덮어쓰지 않고 누락/플레이스홀더만 채움)
  if (!hasRealName) {
    if ('name' in item || inferredMode !== 'b2b') item.name = finalName;
    if ('respondentName' in item) item.respondentName = finalName;
    if ('ceoName' in item || inferredMode === 'b2b') item.ceoName = finalName;
  }
  if (!hasGender) {
    if ('gender' in item || inferredMode !== 'b2b') item.gender = finalGender;
    if ('ceoGender' in item || inferredMode === 'b2b') item.ceoGender = finalGender;
    if ('genderFull' in item) item.genderFull = finalGender === '여' ? '여자' : '남자';
  }
  if (!hasAge && finalAge !== null) {
    if ('age' in item || inferredMode !== 'b2b') item.age = finalAge;
    if ('ceoAge' in item || inferredMode === 'b2b') item.ceoAge = finalAge;
    if (!item.ageGroup) item.ageGroup = resolveAgeGroupLabel(finalAge);
    if (!item.birthYear) item.birthYear = 2026 - finalAge;
  }

  return item;
}

/**
 * 쿼터 배열 전체에 대해 중복 없이 응답자 이름·성별·나이 결측치/플레이스홀더를 일괄 배정
 */
export function allocateRespondentsForQuotaList(quotaList = [], options = {}) {
  if (!Array.isArray(quotaList) || quotaList.length === 0) return [];
  const usedState = options.usedState || createRespondentUsedState(quotaList);
  return quotaList.map((row, idx) =>
    fillMissingRespondentProfile(row, {
      ...options,
      usedState,
      seedFallback: idx + 1
    })
  );
}
