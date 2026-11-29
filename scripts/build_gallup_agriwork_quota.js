/**
 * 2025년 기준 농업고용인력 실태조사 (한국갤럽)
 * 마스터 구글시트(1ONQZjGIa2xIopaMbYS-27B_DMHBH8MlOK7tdDTC6Gz0) + 포털 실측 현황 + 통합 페르소나 DB(1,138명) 기반
 * 쿼터 JSON / XLSX 생성 스크립트
 *
 * 구성:
 * 1) 경영체 설문 (rsid=3154322641): 양주_안재은 66건 + 김미경(동두천) 22건 + 서울과천광주_이설이(2283) 42건 = 130건 (기완료 19건 + 미완료 111건)
 * 2) 내국인 근로자 부수 설문 (rsid=3111898935): 시트 근로자열(상근/임시/일용) 표시 & 고용있음 39건 (양주 19건 + 동두천 20건)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as XLSX from 'xlsx';
import {
  loadRespondentPersonaPool,
  hashRespondentSeed,
  inferGenderByName
} from '../src/utils/respondent-pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

export const AGRIWORK_GOOGLE_SHEET_ID = '1ONQZjGIa2xIopaMbYS-27B_DMHBH8MlOK7tdDTC6Gz0';
export const AGRIWORK_SHEET_TABS = [
  {
    tabName: '양주_안재은',
    gid: '481207785',
    schema: 'standard',
    surveyorId: '40878',
    surveyorPw: '840902',
    surveyorName: '안재은',
    sido: '경기도',
    sigungu: '양주시'
  },
  {
    tabName: '김미경',
    gid: '2101238121',
    schema: 'standard',
    surveyorId: '47837',
    surveyorPw: '660709',
    surveyorName: '김미경',
    sido: '경기도',
    sigungu: '동두천시'
  },
  {
    tabName: '서울과천광주_이설이',
    gid: '1153888643',
    schema: 'multi_region',
    surveyorId: '2283',
    surveyorPw: '840203',
    surveyorName: '이설이',
    sido: '경기도',
    sigungu: '서울·과천·광주'
  }
];

// 포털(agriwork.gallup.co.kr) 실측 기완료 19건 목록 (안재은 15건 + 김미경 4건)
const PORTAL_COMPLETED_OWNER_IDS = new Set([
  // 40878 안재은 (15건)
  'A021186', 'A021187', 'A021200', 'A021201', 'A021213',
  'A021217', 'A021219', 'A021221', 'A021294', 'A021296',
  'A021353', 'A021411', 'A021414', 'A021449', 'B008243',
  // 47837 김미경 (4건)
  'A011375', 'A011402', 'A011416', 'B001433'
]);

// 서울(서초·동작) 및 경기도(양주·동두천·과천·광주) 읍·면·동 중심 GPS 좌표
export const AGRIWORK_EUP_MYEON_DONG_GPS = {
  // 양주시
  '백석읍': { lat: 37.7885, lng: 126.9860 },
  '광적면': { lat: 37.8264, lng: 126.9822 },
  '장흥면': { lat: 37.7225, lng: 126.9455 },
  '남면':   { lat: 37.8938, lng: 126.9736 },
  '은현면': { lat: 37.8785, lng: 127.0324 },
  '덕정동': { lat: 37.8432, lng: 127.0645 },
  '옥정동': { lat: 37.8215, lng: 127.0928 },
  '남방동': { lat: 37.7770, lng: 127.0398 },
  '삼숭동': { lat: 37.7988, lng: 127.0935 },
  '덕계동': { lat: 37.8186, lng: 127.0492 },
  '회암동': { lat: 37.8428, lng: 127.0912 },
  // 동두천시
  '생연동': { lat: 37.9082, lng: 127.0568 },
  '지행동': { lat: 37.8920, lng: 127.0545 },
  '탑동동': { lat: 37.8825, lng: 127.1062 },
  '하봉암동': { lat: 37.9495, lng: 127.0672 },
  '광암동': { lat: 37.9045, lng: 127.0886 },
  // 서울특별시 (서초구·동작구 등)
  '방배동': { lat: 37.4813, lng: 126.9976 },
  '서초동': { lat: 37.4919, lng: 127.0076 },
  '양재동': { lat: 37.4705, lng: 127.0413 },
  '반포동': { lat: 37.5048, lng: 127.0006 },
  '원지동': { lat: 37.4526, lng: 127.0561 },
  '신대방동': { lat: 37.4875, lng: 126.9082 },
  '사당동': { lat: 37.4765, lng: 126.9816 },
  // 과천시
  '과천동': { lat: 37.4475, lng: 127.0052 },
  '별양동': { lat: 37.4265, lng: 126.9936 },
  '중앙동': { lat: 37.4292, lng: 126.9875 },
  '원문동': { lat: 37.4222, lng: 126.9918 },
  '주암동': { lat: 37.4562, lng: 127.0228 },
  '문원동': { lat: 37.4228, lng: 127.0032 },
  '갈현동': { lat: 37.4095, lng: 126.9856 },
  '부림동': { lat: 37.4342, lng: 126.9985 },
  // 광주시
  '곤지암읍': { lat: 37.3533, lng: 127.3422 },
  '초월읍': { lat: 37.3768, lng: 127.2995 },
  '퇴촌면': { lat: 37.4722, lng: 127.3135 },
  '태전동': { lat: 37.3912, lng: 127.2295 },
  '도척면': { lat: 37.3185, lng: 127.3265 },
  '남종면': { lat: 37.4842, lng: 127.3595 },
  '남한산성면': { lat: 37.4585, lng: 127.2345 },
  '경안동': { lat: 37.4112, lng: 127.2572 },
  '송정동': { lat: 37.4205, lng: 127.2692 },
  '광남동': { lat: 37.3865, lng: 127.2185 },
  '신현동': { lat: 37.3675, lng: 127.1575 },
  '능평동': { lat: 37.3485, lng: 127.1695 }
};

export function computeAgriworkGps(sigungu = '', eupMyeon = '', seedStr = '') {
  const sg = String(sigungu || '');
  const fallbackKey = sg.includes('동두천')
    ? '생연동'
    : (sg.includes('과천')
      ? '중앙동'
      : (sg.includes('광주')
        ? '곤지암읍'
        : (sg.includes('동작')
          ? '사당동'
          : (/서울|서초|강남|송파/.test(sg) ? '서초동' : '백석읍'))));
  const key = Object.keys(AGRIWORK_EUP_MYEON_DONG_GPS).find(k => String(eupMyeon || '').includes(k)) || fallbackKey;
  const base = AGRIWORK_EUP_MYEON_DONG_GPS[key];
  const h = hashRespondentSeed(seedStr || key);
  const dLat = (((h % 200) - 100) * 0.000016);
  const dLng = (((Math.floor(h / 211) % 200) - 100) * 0.000016);
  return {
    eupMyeon: String(eupMyeon || '').trim() || key,
    latitude: Number((base.lat + dLat).toFixed(6)),
    longitude: Number((base.lng + dLng).toFixed(6))
  };
}

/**
 * 시트의 (층화, 재배품목) 조합을 갤럽 공식 코드(농작물 100~809 / 축산물 901~914) 및 기타 텍스트로 100% 결정론적 변환
 */
export function resolveGallupAgriItemSpec(strataRaw = '', cropRaw = '') {
  const s = String(strataRaw || '').replace(/\s+/g, '');
  const c = String(cropRaw || '').trim();
  const cClean = c.replace(/\s+/g, '');
  const isFacility = /시설/.test(s) || /시설/.test(cClean);

  // 1) 축산 여부 먼저 판별 (단, B001433 처럼 층화가 축산이나 품목이 홍고추(노지채소)인 교차 건 예외 처리)
  if (/한우/.test(cClean)) return { isLivestock: true, fullLabel: '축산-한우(901)', code: '901', unitVal: '1', etcText: '' };
  if (/젖소|젓소/.test(cClean)) return { isLivestock: true, fullLabel: '축산-젓소 암컷(903)', code: '903', unitVal: '1', etcText: '' };
  if (/돼지/.test(cClean)) return { isLivestock: true, fullLabel: '축산-돼지(904)', code: '904', unitVal: '1', etcText: '' };
  if (/사슴/.test(cClean)) return { isLivestock: true, fullLabel: '축산-사슴(910)', code: '910', unitVal: '1', etcText: '' };
  if (/벌류|꿀벌/.test(cClean)) return { isLivestock: true, fullLabel: '축산-꿀벌(통)(912)', code: '912', unitVal: '4', etcText: '' };
  if (/개류/.test(cClean)) return { isLivestock: true, fullLabel: '축산-기타 가축, 곤충(913)', code: '913', unitVal: '2', etcText: '개' };

  // 2) 특수/교차 및 기타 코드(enabledCodes) 품목 직매핑
  if (cClean === '벼' || cClean === '논벼') return { isLivestock: false, fullLabel: '논벼-논벼(100)', code: '100', etcText: '', isFacility: false };
  if (/옥수수사료|사료작물/.test(cClean)) return { isLivestock: false, fullLabel: '기타작물-기타 사료작물(801)', code: '801', etcText: cClean.includes('옥수수') ? '사료용옥수수' : '사료작물', isFacility: false };
  if (/옥수수/.test(cClean)) return { isLivestock: false, fullLabel: '식량작물-(식용) 옥수수(103)', code: '103', etcText: '', isFacility: false };
  if (/수수/.test(cClean)) return { isLivestock: false, fullLabel: '식량작물-기타 식량 작물(108)', code: '108', etcText: '수수', isFacility: false };
  if (cClean === '콩') return { isLivestock: false, fullLabel: '식량작물-콩(104)', code: '104', etcText: '', isFacility: false };
  if (cClean === '팥') return { isLivestock: false, fullLabel: '식량작물-팥(105)', code: '105', etcText: '', isFacility: false };
  if (cClean === '감자') return { isLivestock: false, fullLabel: '식량작물-감자(106)', code: '106', etcText: '', isFacility: false };
  if (cClean === '고구마') return { isLivestock: false, fullLabel: '식량작물-고구마(107)', code: '107', etcText: '', isFacility: false };

  if (/표고버섯/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '특용작물/버섯-(시설) 표고 원목(본수)(410)', code: '410', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '특용작물/버섯-(노지) 표고버섯(원목 본수)(405)', code: '405', etcText: '', isFacility: false };
  }
  if (/깻잎/.test(cClean) && isFacility) {
    return { isLivestock: false, fullLabel: '채소/산나물(시설)-깻잎(308)', code: '308', etcText: '', isFacility: true };
  }
  if (/들깨|깻잎/.test(cClean)) return { isLivestock: false, fullLabel: '특용작물/버섯-들깨(403)', code: '403', etcText: '', isFacility: false };
  if (/과채류/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '기타작물-기타 시설 작물(809)', code: '809', etcText: '과채류', isFacility: true }
      : { isLivestock: false, fullLabel: '기타작물-기타 노지채소(806)', code: '806', etcText: '', isFacility: false };
  }
  if (/당근/.test(cClean)) return { isLivestock: false, fullLabel: '채소/산나물(노지)-당근(220)', code: '220', etcText: '', isFacility: false };
  if (/대파/.test(cClean)) return { isLivestock: false, fullLabel: '채소/산나물(노지)-대파(210)', code: '210', etcText: '', isFacility: false };
  if (/여름무|^무$/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-무(302)', code: '302', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-무(203)', code: '203', etcText: '', isFacility: false };
  }
  if (/배추/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-배추(301)', code: '301', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-배추(201)', code: '201', etcText: '', isFacility: false };
  }
  if (/양배추/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-서양채소(321)', code: '321', etcText: '양배추', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-양배추(216)', code: '216', etcText: '', isFacility: false };
  }
  if (/갓/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-기타 시설 산나물(322)', code: '322', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-기타 노지 산나물(226)', code: '226', etcText: '갓', isFacility: false };
  }
  if (/엽경채류/.test(cClean)) {
    return { isLivestock: false, fullLabel: '기타작물-기타 시설 작물(809)', code: '809', etcText: '엽경채류', isFacility: true };
  }
  if (/채소종자/.test(cClean)) {
    return { isLivestock: false, fullLabel: '기타작물-육묘 작물(모)(808)', code: '808', etcText: '', isFacility: false };
  }
  if (/엄나무/.test(cClean)) {
    return { isLivestock: false, fullLabel: '약용작물-기타 약용 작물(609)', code: '609', etcText: '엄나무', isFacility: false };
  }
  if (/건고추/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-건고추(303)', code: '303', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-건고추(205)', code: '205', etcText: '', isFacility: false };
  }
  if (/홍고추/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-홍고추(304)', code: '304', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-홍고추(206)', code: '206', etcText: '', isFacility: false };
  }
  if (/오이/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-오이(313)', code: '313', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-오이(217)', code: '217', etcText: '', isFacility: false };
  }
  if (/상추/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-상추(311)', code: '311', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-상추(214)', code: '214', etcText: '', isFacility: false };
  }
  if (/수박/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-수박(314)', code: '314', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-수박(219)', code: '219', etcText: '', isFacility: false };
  }
  if (/사과/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-사과(501)', code: '501', etcText: '', isFacility: false };
  if (/복숭아/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-복숭아(503)', code: '503', etcText: '', isFacility: false };
  if (/자두/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-자두(507)', code: '507', etcText: '', isFacility: false };
  if (/매실/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-매실(508)', code: '508', etcText: '', isFacility: false };
  if (/밤/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-밤(511)', code: '511', etcText: '', isFacility: false };
  if (/대추/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-대추(513)', code: '513', etcText: '', isFacility: false };
  if (/오디/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-기타 노지 과수(519)', code: '519', etcText: '오디', isFacility: false };
  if (/포도/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '과수(시설)-포도(520)', code: '520', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '과수(노지)-포도(505)', code: '505', etcText: '', isFacility: false };
  }
  if (/블루베리/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '과수(시설)-기타 시설과수(522)', code: '522', etcText: '블루베리', isFacility: true }
      : { isLivestock: false, fullLabel: '과수(노지)-블루베리(510)', code: '510', etcText: '', isFacility: false };
  }
  if (/오미자/.test(cClean)) return { isLivestock: false, fullLabel: '약용작물-오미자(601)', code: '601', etcText: '', isFacility: false };
  if (/작약/.test(cClean)) return { isLivestock: false, fullLabel: '약용작물-기타 약용 작물(609)', code: '609', etcText: '작약', isFacility: false };
  if (/장미/.test(cClean)) return { isLivestock: false, fullLabel: '화초/관상-장미(704)', code: '704', etcText: '', isFacility: true };
  if (/향나무/.test(cClean)) return { isLivestock: false, fullLabel: '화초/관상-조경수(707)', code: '707', etcText: '향나무', isFacility: false };
  if (/화훼/.test(cClean)) return { isLivestock: false, fullLabel: '화초/관상-기타 관상작물(711)', code: '711', etcText: '초화류', isFacility: true };

  return { isLivestock: false, fullLabel: '식량작물-콩(104)', code: '104', etcText: '', isFacility: false };
}

function parseCsvText(text) {
  const rows = [];
  let row = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; }
        else q = false;
      } else cur += ch;
    } else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (ch !== '\r') cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

function normalizeVisitDate(raw = '', fallbackDate = '2026-11-02') {
  const m = String(raw || '').trim().match(/^(?:(\d{4})[-./])?(\d{1,2})[-./](\d{1,2})$/);
  if (!m) return fallbackDate;
  return `${m[1] || '2026'}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
}

function normalizeVisitTime(raw = '', seed = 1) {
  const m = String(raw || '').trim().match(/^(\d{1,2}):(\d{2})/);
  if (m) return `${m[1].padStart(2, '0')}:${m[2]}`;
  const hr = String(10 + (seed % 7)).padStart(2, '0');
  const mn = String((seed * 10) % 50).padStart(2, '0');
  return `${hr}:${mn}`;
}

function normalizePhone(rawPhone = '', seed = 1001, usedPhones = new Set()) {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  let candidate = '';
  if (digits.length === 11 && digits.startsWith('010')) {
    candidate = `010-${digits.slice(3, 7)}-${digits.slice(7, 11)}`;
  } else if (digits.length === 8) {
    candidate = `010-${digits.slice(0, 4)}-${digits.slice(4, 8)}`;
  }
  if (candidate && !usedPhones.has(candidate)) {
    usedPhones.add(candidate);
    return candidate;
  }
  for (let attempt = 0; attempt < 200; attempt++) {
    const h = hashRespondentSeed(`${seed}_${attempt}`);
    const mid = String(2100 + (h % 7700)).padStart(4, '0');
    const last = String(1100 + (Math.floor(h / 97) % 8800)).padStart(4, '0');
    if (/^(\d)\1{3}$/.test(mid) || /^(\d)\1{3}$/.test(last)) continue;
    const ph = `010-${mid}-${last}`;
    if (!usedPhones.has(ph)) {
      usedPhones.add(ph);
      return ph;
    }
  }
  return '010-5842-7391';
}

function resolveWorkerTypeInfo(rawWorkerCol = '', hasEmployed = false) {
  const s = String(rawWorkerCol || '').trim();
  if (!hasEmployed) return { label: '없음', code: '0' };
  if (/상근|상용/.test(s)) return { label: '상용근로자', code: '1' };
  if (/임시/.test(s)) return { label: '임시근로자', code: '2' };
  if (/일용/.test(s)) return { label: '일용근로자', code: '3' };
  // 시트에 고용=있음이나 근로자 유형 열이 비어 있는 경우 기본 일용근로자(내국인) 적용
  return { label: '일용근로자(기본)', code: '3' };
}

export function cleanAgriworkAddress(rawAddr = '', sigungu = '양주시', eupMyeon = '', sido = '경기도') {
  let s = String(rawAddr || '').trim();
  // 중첩 괄호 포함 연락처·가족 메모 제거 (예: "(010-9142-6610 (아들))", "(박정용(자):010-8869-8754)")
  for (let pass = 0; pass < 4; pass++) {
    s = s.replace(/\s*\([^()]*(?:\d{2,4}[-.:\s]\d{3,4}|01[016789]|아버지|어머니|아들|딸|남편|배우자|부인|처|자녀|모친|부친|연락처|핸드폰|휴대폰)[^()]*\)/g, '');
    s = s.replace(/\((?:자|모|부|처|형|제)\)/g, '');
  }
  s = s.replace(/\s*\(\s*\)/g, '').replace(/\s+/g, ' ').trim();
  if (!s) {
    return `${sido} ${sigungu} ${eupMyeon}`.trim();
  }
  return s;
}

function resolveMultiRegionLocation(regionCol = '', resAddr = '') {
  const reg = String(regionCol || '').trim();
  const addr = String(resAddr || '').trim();
  if (reg.includes('서울') || /^서울/.test(addr)) {
    const guMatch = addr.match(/서울(?:특별시)?\s+([가-힣]+구)/);
    return {
      sido: '서울특별시',
      sigungu: guMatch ? guMatch[1] : '서초구'
    };
  }
  if (reg.includes('과천') || /과천시/.test(addr)) {
    return { sido: '경기도', sigungu: '과천시' };
  }
  if (reg.includes('광주') || /광주시/.test(addr)) {
    return { sido: '경기도', sigungu: '광주시' };
  }
  return { sido: '경기도', sigungu: reg || '광주시' };
}

export function parseKoreanAddressRegion(rawAddr = '', fallbackSido = '경기도', fallbackSigungu = '양주시') {
  const s = String(rawAddr || '').replace(/^\(\d{5}\)\s*/, '').replace(/\s+/g, ' ').trim();
  if (!s) {
    return {
      sido: fallbackSido,
      sigungu: fallbackSigungu,
      sigunguFull: fallbackSigungu.replace(/\s+/g, '')
    };
  }
  const tokens = s.split(' ');
  const t0 = tokens[0] || '';
  let sido = fallbackSido;
  if (/^서울/.test(t0)) sido = '서울특별시';
  else if (/^경기/.test(t0)) sido = '경기도';
  else if (/^인천/.test(t0)) sido = '인천광역시';
  else if (/^강원/.test(t0)) sido = '강원도';
  else if (/^충북|^충청북/.test(t0)) sido = '충청북도';
  else if (/^충남|^충청남/.test(t0)) sido = '충청남도';
  else if (/^전북|^전라북/.test(t0)) sido = '전북특별자치도';
  else if (/^전남|^전라남/.test(t0)) sido = '전라남도';
  else if (/^경북|^경상북/.test(t0)) sido = '경상북도';
  else if (/^경남|^경상남/.test(t0)) sido = '경상남도';
  else if (/^부산/.test(t0)) sido = '부산광역시';
  else if (/^대구/.test(t0)) sido = '대구광역시';
  else if (/^광주광역/.test(t0)) sido = '광주광역시';
  else if (/^대전/.test(t0)) sido = '대전광역시';
  else if (/^울산/.test(t0)) sido = '울산광역시';
  else if (/^세종/.test(t0)) sido = '세종특별자치시';
  else if (/^제주/.test(t0)) sido = '제주특별자치도';

  const t1 = (tokens[1] || '').replace(/[,()]/g, '');
  const t2 = (tokens[2] || '').replace(/[,()]/g, '');
  if (sido === '세종특별자치시') {
    return { sido, sigungu: '세종특별자치시', sigunguFull: '세종특별자치시' };
  }
  const sigungu = /[시군구]$/.test(t1) ? t1 : fallbackSigungu;
  // 고양시 덕양구 -> 고양시덕양구 (화성시 효행구 등도 둘 다 보유하여 우선순위 매칭)
  const sigunguFull = (/[시]$/.test(t1) && /[구]$/.test(t2))
    ? `${t1}${t2}`
    : sigungu;
  return { sido, sigungu, sigunguFull };
}

const STAGGERED_SLOTS = ['09:20', '10:10', '11:00', '11:50', '13:20', '14:10', '15:00', '15:50', '16:40'];

const LEGACY_39_WORKER_IDS = new Set([
  'A021200', 'A021201', 'A021187', 'B008247', 'A021218', 'A021239', 'A021207', 'A021211',
  'A021350', 'A021336', 'A021292', 'A021295', 'A021302', 'A021307', 'A021440', 'A021448',
  'A021512', 'A021535', 'A021536', 'A011375', 'A011416', 'A011391', 'A011392', 'A011440',
  'A011441', 'A011442', 'A011445', 'A011480', 'A011516', 'A011518', 'A011523', 'A011561',
  'A011572', 'A011578', 'A011582', 'A011585', 'B000895', 'B008422', 'B001433'
]);

function extractCleanSheetPhone(rawPhone = '') {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length === 11 && /^01[016789]/.test(digits)) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7, 11)}`;
  }
  if (digits.length === 10 && /^01[16789]/.test(digits)) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6, 10)}`;
  }
  if (digits.length === 8) {
    return `010-${digits.slice(0, 4)}-${digits.slice(4, 8)}`;
  }
  return '';
}

export async function buildGallupAgriworkQuotaDataset() {
  const personaPool = loadRespondentPersonaPool();
  const workerCandidates = personaPool.filter(p => p.gender === '남' && p.age >= 50 && p.age <= 66);
  const usedWorkerNames = new Set();
  const usedPhones = new Set();

  const legacyOwnerItems = [];
  const legacyWorkerItems = [];
  const extraOwnerItems = [];
  const extraWorkerItems = [];

  for (const tab of AGRIWORK_SHEET_TABS) {
    const csvUrl = `https://docs.google.com/spreadsheets/d/${AGRIWORK_GOOGLE_SHEET_ID}/export?format=csv&gid=${tab.gid}`;
    const res = await fetch(csvUrl);
    if (!res.ok) throw new Error(`구글시트(${tab.tabName}) 조회 실패: HTTP ${res.status}`);
    const rows = parseCsvText(await res.text());

    let multiIdx = 0;
    for (const r of rows.slice(1)) {
      const isMultiRegion = tab.schema === 'multi_region';
      const listId = String(isMultiRegion ? r[3] : r[2] || '').trim();
      if (!/^[AB]\d{6}$/.test(listId)) continue;

      const ownerName = String(isMultiRegion ? r[6] : r[5] || '').trim();
      usedWorkerNames.add(ownerName);

      let sido = tab.sido;
      let sigungu = tab.sigungu;
      let strata = '';
      let cropName = '';
      let eupMyeon = '';
      let address = '';
      let farmAddress = '';
      let phone = '';
      let entityType = '';
      let hasEmployed = false;
      let rawWorkerCol = '';
      let sheetWorkerName = '';
      let sheetWorkerGender = '';
      let sheetWorkerAgeRaw = '';
      let sheetWorkerPhoneRaw = '';
      let visitDate = '';
      let visitTime = '';
      let gender = '';
      let birthYear = 1960;
      let age = 66;
      let careerYears = 35;
      let areaPyeong = '500';
      let incomeManwon = '2500';

      if (isMultiRegion) {
        // 서울과천광주_이설이(2283) 스키마:
        // [0:No, 1:지역, 2:리스트NO, 3:ID, 4:층화, 5:재배품목, 6:성명, 7:읍면동, 8:거주지 주소, 9:농가 주소(재배지),
        //  10:휴대전화, 11:집전화, 12:농가/법인, 13:고용인력, 14:방문일자, 15:방문시간, 16:성별, 17:생년, 18:영농경력, 19:평수, 20:수입,
        //  21:방문결과, 22:근로자, 23:근로자이름, 24:근로자성별, 25:근로자나이, 26:근로자연락처]
        const loc = resolveMultiRegionLocation(r[1], r[8]);
        sido = loc.sido;
        sigungu = loc.sigungu;
        strata = String(r[4] || '').trim();
        cropName = String(r[5] || '').trim();
        eupMyeon = String(r[7] || '').trim();
        const rawResAddress = String(r[8] || '').trim();
        const rawFarmAddress = String(r[9] || '').trim();
        address = cleanAgriworkAddress(rawResAddress || rawFarmAddress, sigungu, eupMyeon, sido);
        farmAddress = cleanAgriworkAddress(rawFarmAddress || rawResAddress, sigungu, eupMyeon, sido);
        phone = normalizePhone(r[10] || r[11], listId, usedPhones);
        entityType = listId.startsWith('B') || String(r[12] || '').includes('법인') ? '농업법인' : '농가';
        hasEmployed = String(r[13] || '').trim() === '있음';
        rawWorkerCol = String(r[22] || '').trim();
        sheetWorkerName = String(r[23] || '').trim();
        sheetWorkerGender = String(r[24] || '').trim();
        sheetWorkerAgeRaw = String(r[25] || '').trim();
        sheetWorkerPhoneRaw = String(r[26] || '').trim();

        const rowSeed = hashRespondentSeed(`agri_multi_${listId}_${ownerName}`);
        const dayOffset = Math.floor(multiIdx / STAGGERED_SLOTS.length);
        const fallbackDate = `2026-11-${String(2 + (dayOffset % 6)).padStart(2, '0')}`;
        const fallbackTime = STAGGERED_SLOTS[multiIdx % STAGGERED_SLOTS.length];
        multiIdx++;

        visitDate = normalizeVisitDate(r[14], fallbackDate);
        const rawTm = String(r[15] || '').trim().match(/^(\d{1,2}):(\d{2})/);
        visitTime = rawTm ? `${rawTm[1].padStart(2, '0')}:${rawTm[2]}` : fallbackTime;

        const rawSex = String(r[16] || '').trim();
        gender = rawSex ? (rawSex.startsWith('여') ? '여' : '남') : inferGenderByName(ownerName, personaPool);
        birthYear = parseInt(String(r[17] || '').trim(), 10) || (1951 + (rowSeed % 18));
        age = 2026 - birthYear;
        careerYears = parseInt(String(r[18] || '').trim(), 10) || Math.min(Math.max(10, age - 22), 18 + (Math.floor(rowSeed / 7) % 24));
        const rawArea = String(r[19] || '').replace(/,/g, '').trim();
        areaPyeong = rawArea || String(400 + ((Math.floor(rowSeed / 11) % 11) * 100) + ((rowSeed % 5) * 20));
        const rawIncome = String(r[20] || '').replace(/,/g, '').trim();
        incomeManwon = rawIncome || String(Math.round((Number(areaPyeong) * (2.5 + ((rowSeed % 6) * 0.25))) / 10) * 10);
      } else {
        // 양주_안재은(40878) · 김미경(47837) 공통 스키마:
        // [0:No .. 6:성별, 7:생년, 8:영농경력, 9:평수, 10:수입 .. 16:고용인력, 17:방문결과,
        //  18:근로자/내국인근로자, 19:근로자이름, 20:근로자성별, 21:근로자나이, 22:근로자연락처]
        strata = String(r[1] || '').trim();
        visitDate = normalizeVisitDate(r[3], '2026-11-02');
        visitTime = normalizeVisitTime(r[4], legacyOwnerItems.length + 1);
        const rawSex = String(r[6] || '').trim();
        gender = rawSex ? (rawSex.startsWith('여') ? '여' : '남') : inferGenderByName(ownerName, personaPool);
        birthYear = parseInt(String(r[7] || '').trim(), 10) || 1960;
        age = 2026 - birthYear;
        careerYears = parseInt(String(r[8] || '').trim(), 10) || 35;
        areaPyeong = String(r[9] || '500').replace(/,/g, '').trim();
        incomeManwon = String(r[10] || '2500').replace(/,/g, '').trim();
        cropName = String(r[11] || '').trim();
        eupMyeon = String(r[12] || '').trim();
        const rawAddress = String(r[13] || '').trim();
        address = cleanAgriworkAddress(rawAddress, sigungu, eupMyeon, sido);
        farmAddress = address;
        phone = normalizePhone(r[14], listId, usedPhones);
        entityType = listId.startsWith('B') || String(r[15] || '').includes('법인') ? '농업법인' : '농가';
        hasEmployed = String(r[16] || '').trim() === '있음';
        rawWorkerCol = String(r[18] || '').trim();
        sheetWorkerName = String(r[19] || '').trim();
        sheetWorkerGender = String(r[20] || '').trim();
        sheetWorkerAgeRaw = String(r[21] || '').trim();
        sheetWorkerPhoneRaw = String(r[22] || '').trim();
      }

      const farmLoc = parseKoreanAddressRegion(farmAddress, sido, sigungu);
      const isSameDistrictFarm = (farmLoc.sido === sido && farmLoc.sigungu === sigungu);

      const workerInfo = resolveWorkerTypeInfo(rawWorkerCol, hasEmployed);
      const itemSpec = resolveGallupAgriItemSpec(strata, cropName);
      const gps = computeAgriworkGps(sigungu, eupMyeon, listId);
      const isDone = PORTAL_COMPLETED_OWNER_IDS.has(listId);

      // 근로자 인적사항 결정 (1순위: 구글시트 기입값, 2순위: 페르소나 DB 50대+ 남성 폴백)
      let chosenPersona = null;
      if (hasEmployed) {
        if (sheetWorkerName) {
          usedWorkerNames.add(sheetWorkerName);
          const parsedAgeNum = parseInt(sheetWorkerAgeRaw.replace(/\D/g, ''), 10);
          let wAge = 58;
          let wBirth = 1968;
          if (parsedAgeNum >= 1930 && parsedAgeNum <= 2008) {
            wBirth = parsedAgeNum;
            wAge = 2026 - parsedAgeNum;
          } else if (parsedAgeNum >= 18 && parsedAgeNum <= 95) {
            wAge = parsedAgeNum;
            wBirth = 2026 - parsedAgeNum;
          }
          const wSex = sheetWorkerGender
            ? (sheetWorkerGender.startsWith('여') ? '여' : '남')
            : inferGenderByName(sheetWorkerName, personaPool);
          chosenPersona = {
            name: sheetWorkerName,
            gender: wSex,
            age: wAge,
            ageGroup: `${Math.floor(wAge / 10) * 10}대`,
            birthYear: wBirth
          };
        } else {
          const wSeed = hashRespondentSeed(`agri_worker_${listId}`);
          for (let off = 0; off < workerCandidates.length; off++) {
            const cand = workerCandidates[(wSeed + off) % workerCandidates.length];
            if (!usedWorkerNames.has(cand.name)) {
              chosenPersona = cand;
              usedWorkerNames.add(cand.name);
              break;
            }
          }
          if (!chosenPersona) {
            chosenPersona = { name: '김성훈', gender: '남', age: 56, ageGroup: '50대', birthYear: 1970 };
          }
        }
      }

      const targetOwnerBucket = isMultiRegion ? extraOwnerItems : legacyOwnerItems;

      targetOwnerBucket.push({
        uid: listId,
        id: listId,
        listId,
        surveySubType: 'owner',
        surveySubTypeLabel: '경영체 설문',
        rsid: '3154322641',
        surveyId: '20260168',
        surveyorId: tab.surveyorId,
        surveyorPw: tab.surveyorPw,
        surveyorName: tab.surveyorName,
        sheetTab: tab.tabName,
        sido,
        sigungu,
        eupMyeon: gps.eupMyeon,
        farmSido: farmLoc.sido,
        farmSigungu: farmLoc.sigungu,
        farmSigunguFull: farmLoc.sigunguFull,
        isSameDistrictFarm,
        companyName: ownerName,
        name: ownerName,
        respondentName: ownerName,
        ceoName: ownerName,
        gender,
        age,
        birthYear,
        careerYears,
        entityType,
        strata,
        industry: strata,
        cropName,
        gallupItemLabel: itemSpec.fullLabel,
        gallupItemCode: itemSpec.code,
        gallupItemEtcText: itemSpec.etcText,
        isLivestock: itemSpec.isLivestock,
        isFacility: Boolean(itemSpec.isFacility),
        livestockUnitVal: itemSpec.unitVal || '',
        areaPyeong,
        incomeManwon,
        hasEmployed,
        employedLabel: hasEmployed ? '고용있음' : '고용없음',
        workerTypeLabel: workerInfo.label,
        workerTypeCode: workerInfo.code,
        hasMarkedWorkerQuota: Boolean(hasEmployed && rawWorkerCol),
        ...(chosenPersona ? { assignedWorkerName: chosenPersona.name, assignedWorkerGender: chosenPersona.gender } : {}),
        visitDate,
        visitTime,
        address,
        roadAddress: address,
        ...(farmAddress && farmAddress !== address ? { farmAddress } : {}),
        phone,
        gpsLat: gps.latitude,
        gpsLng: gps.longitude,
        surveyUrl: `https://gcapi.gallup.co.kr/survey/surveyini_V1.asp?rsid=3154322641&uid=${listId}`,
        slotUrl: `https://agriwork.gallup.co.kr/survey/login.asp`,
        status: isDone ? '완료' : (isMultiRegion ? '대기' : '대기(진행중)'),
        quotaStatus: isDone ? 'completed' : 'ready',
        progress: isDone ? '100%' : (isMultiRegion ? '0%' : '이어하기 대기')
      });

      // 고용인력=있음이며 근로자유형(상근/임시/일용)이 기재된 모든 행 -> 내국인 근로자 부수 설문 생성
      if (hasEmployed && (rawWorkerCol || sheetWorkerName) && chosenPersona) {
        const wSeed = hashRespondentSeed(`agri_worker_${listId}`);
        const wTypeClean = /상근|상용/.test(rawWorkerCol)
          ? { label: '상용근로자', code: '1' }
          : (/임시/.test(rawWorkerCol) ? { label: '임시근로자', code: '2' } : { label: '일용근로자', code: '3' });
        const explicitWorkerPhone = extractCleanSheetPhone(sheetWorkerPhoneRaw);
        const workerPhone = explicitWorkerPhone
          ? normalizePhone(explicitWorkerPhone, `worker_phone_${listId}`, usedPhones)
          : normalizePhone('', `worker_phone_${listId}`, usedPhones);

        // 내국인 근로자의 근무 농장 GPS는 농장 소재지(관내면 거주지 읍면동, 관외면 농장 시군구/거주지 폴백) 기준 산출
        const wGps = computeAgriworkGps(isSameDistrictFarm ? sigungu : farmLoc.sigungu, isSameDistrictFarm ? eupMyeon : '', `${listId}_W`);

        // 근로자 조사 시작 시각은 경영체 방문시각 35분 뒤로 자연스럽게 배치
        const [vh, vm] = visitTime.split(':').map(Number);
        const wTotalMin = Math.min(20 * 60 + 20, (vh * 60 + vm) + 35);
        const wVisitTime = `${String(Math.floor(wTotalMin / 60)).padStart(2, '0')}:${String(wTotalMin % 60).padStart(2, '0')}`;

        // 기존 1~169 순번을 100% 보존하기 위해 기존 39건은 legacyWorkerItems에, 신규 추가분(양주 19 + 이설이 27 = 46건)은 extraWorkerItems에 배치
        const targetWorkerBucket = LEGACY_39_WORKER_IDS.has(listId) ? legacyWorkerItems : extraWorkerItems;

        targetWorkerBucket.push({
          uid: `${listId}_W`,
          id: `${listId}_W`,
          listId,
          surveySubType: 'worker',
          surveySubTypeLabel: '내국인 근로자',
          rsid: '3111898935',
          surveyId: '20260193',
          surveyorId: tab.surveyorId,
          surveyorPw: tab.surveyorPw,
          surveyorName: tab.surveyorName,
          sheetTab: tab.tabName,
          sido,
          sigungu,
          eupMyeon: wGps.eupMyeon,
          farmSido: farmLoc.sido,
          farmSigungu: farmLoc.sigungu,
          farmSigunguFull: farmLoc.sigunguFull,
          isSameDistrictFarm,
          companyName: `${chosenPersona.name} (${ownerName} 농장 근로자)`,
          employerName: ownerName,
          name: chosenPersona.name,
          respondentName: chosenPersona.name,
          ceoName: chosenPersona.name,
          gender: chosenPersona.gender,
          age: chosenPersona.age,
          ageGroup: chosenPersona.ageGroup,
          birthYear: chosenPersona.birthYear,
          careerYears: 4 + (wSeed % 8),
          entityType,
          strata,
          industry: `내국인근로자(${wTypeClean.label})`,
          cropName,
          gallupItemLabel: itemSpec.fullLabel,
          gallupItemCode: itemSpec.code,
          gallupItemEtcText: itemSpec.etcText,
          isLivestock: itemSpec.isLivestock,
          isFacility: Boolean(itemSpec.isFacility),
          hasEmployed: true,
          employedLabel: wTypeClean.label,
          workerTypeLabel: wTypeClean.label,
          workerTypeCode: wTypeClean.code,
          hasSheetPhone: Boolean(explicitWorkerPhone),
          visitDate,
          visitTime: wVisitTime,
          address,
          roadAddress: address,
          ...(farmAddress && farmAddress !== address ? { farmAddress } : {}),
          phone: workerPhone,
          gpsLat: wGps.latitude,
          gpsLng: wGps.longitude,
          surveyUrl: `https://gcapi.gallup.co.kr/survey/surveyini_V1.asp?rsid=3111898935&uid=${listId}`,
          slotUrl: `https://agriwork.gallup.co.kr/survey/login.asp`,
          status: '대기',
          quotaStatus: 'ready',
          progress: '0%'
        });
      }
    }
  }

  // 기존 1~169번(안재은·김미경 경영체 88 + 기존 근로자 39 + 이설이 경영체 42) 순번 100% 보존 후 신규 근로자 46건(170~215번) 후행 배치
  const combined = [...legacyOwnerItems, ...legacyWorkerItems, ...extraOwnerItems, ...extraWorkerItems].map((it, idx) => ({
    ...it,
    index: idx + 1,
    seq: idx + 1
  }));

  return {
    ownerCount: legacyOwnerItems.length + extraOwnerItems.length,
    workerCount: legacyWorkerItems.length + extraWorkerItems.length,
    items: combined
  };
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const { ownerCount, workerCount, items } = await buildGallupAgriworkQuotaDataset();
  const quotasDir = path.join(rootDir, 'data', 'quotas');
  fs.mkdirSync(quotasDir, { recursive: true });

  const jsonPath = path.join(quotasDir, 'quota_gallup_agriwork_2025.json');
  const xlsxPath = path.join(quotasDir, 'quota_gallup_agriwork_2025.xlsx');

  const payload = {
    type: 'GALLUP_AGRIWORK_2025',
    surveyType: 'gallup_agriwork',
    title: '2025년 기준 농업고용인력 실태조사 통합 쿼터 (양주 안재은 · 동두천 김미경 · 서울과천광주 이설이)',
    googleSheetId: AGRIWORK_GOOGLE_SHEET_ID,
    updatedAt: new Date().toISOString(),
    totalCount: items.length,
    ownerCount,
    workerCount,
    data: items
  };
  fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2), 'utf-8');

  const excelRows = items.map(it => ({
    '순번': it.seq,
    '설문구분': it.surveySubTypeLabel,
    '조사원': `${it.surveyorName}(${it.surveyorId})`,
    '시도': it.sido || '경기도',
    '시군구': it.sigungu,
    '읍면동': it.eupMyeon,
    '리스트ID': it.listId,
    '고유키': it.uid,
    '대상구분': it.entityType,
    '응답자성명': it.name,
    '성별': it.gender,
    '출생연도': it.birthYear,
    '층화': it.strata,
    '재배품목': it.cropName,
    '갤럽공식코드': it.gallupItemLabel,
    '평수/규모': it.areaPyeong || '-',
    '연간판매액(만원)': it.incomeManwon || '-',
    '고용유무': it.employedLabel,
    '근로자유형': it.workerTypeLabel,
    '방문일시': `${it.visitDate} ${it.visitTime}`,
    '연락처': it.phone,
    '농장소재구분': it.isSameDistrictFarm !== false ? '관내(동일시군구)' : `관외(${it.farmSido || ''} ${it.farmSigungu || ''})`.trim(),
    '주소': it.address,
    '농장주소(재배지)': it.farmAddress || it.address,
    '상태': it.status
  }));
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(excelRows);
  XLSX.utils.book_append_sheet(wb, ws, '농업고용인력_통합쿼터');
  fs.writeFileSync(xlsxPath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));

  const readyOwners = items.filter(x => x.surveySubType === 'owner' && x.quotaStatus !== 'completed').length;
  const doneOwners = items.filter(x => x.surveySubType === 'owner' && x.quotaStatus === 'completed').length;
  console.log(`✅ Generated ${items.length} quota items (경영체 ${ownerCount}건 [완료 ${doneOwners} / 미완료 ${readyOwners}] + 내국인 근로자 ${workerCount}건)`);
}
