/**
 * [2025년 기준 에너지총조사 - 시트2 (1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w) 설문지 입력정보 생성 및 시트 동기화 스크립트]
 *
 * 대상 시트(총 7개 조사원 데이터 탭 · 287건 = 건물 129건 + 상업공공 사업체 158건):
 *   1. 김윤아 701502       : 상업공공 3건 (17 환경 정화 및 복원업)
 *   2. 이신애 701498       : 상업공공 6건 (33 골프장 운영업)
 *   3. 지달순 701500       : 상업공공 117건 (14 수도사업 / 22 사업시설관리 / 23 사업지원 / 29 스포츠·오락 / 31 수리업)
 *   4. 최미자700550        : 건물 6건 (서울 추가 선정분, gid=1518131174)
 *   5. 우순경 문선영 701492 : 건물 32건 (경기 32부 선정분)
 *   6. 강영미-700193       : 상단 건물 31건 + 하단 상업공공 29건 (서울 노원구)
 *   7. 노영미 700832       : 상단 건물 60건 + 하단 상업공공 3건 (인천 남동·미추홀 등)
 *
 * 사용법:
 *   node scripts/populate_hrc_sheet2.js          # TAPI 실시간 조회 + 로컬 완성본 XLSX 생성 + 시트 쓰기 권한 점검
 *   node scripts/populate_hrc_sheet2.js --push   # 시트 편집 권한 활성화 시 구글 시트 전 탭 자동 기입
 */
import fs from 'fs';
import https from 'https';
import path from 'path';
import { fileURLToPath } from 'url';
import * as XLSX from 'xlsx';
import {
  createRespondentUsedState,
  isValidRespondentName,
  pickRespondentFromPool
} from '../src/utils/respondent-pool.js';
import {
  computeRealisticContractPowerKw,
  hashUidUnit
} from '../src/utils/hrc-contract-power.js';
import { resolveHrcBuildingCeilingHeightM } from '../src/engine/hrc-energy-runner.js';
import { buildCommercialSurveyPlan } from '../src/engine/hrc-energy-biz-runner.js';
import { EXPECTED_TYPE_PRESETS } from './import_hrc_energy_quotas.js';
import { writeGoogleSheetData } from '../src/utils/google-sheet-writer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

export const SHEET2_ID = '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w';
const SHEET2_EXPORT_URL = `https://docs.google.com/spreadsheets/d/${SHEET2_ID}/export?format=xlsx`;
const CACHE_PATH = path.join('/tmp', 'hrc_sheet2_tapi_cache.json');
const OUT_XLSX_PATH = path.join(rootDir, 'reports', '에너지총조사_건물_업체선정리스트2_설문입력완성.xlsx');

function httpRequest(urlStr, { method = 'GET', headers = {}, body = null, timeoutMs = 8000 } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const req = https.request(
      {
        hostname: u.hostname,
        port: u.port || 443,
        path: u.pathname + u.search,
        method,
        headers: {
          'User-Agent': 'Mozilla/5.0',
          Connection: 'close',
          ...headers
        },
        timeout: timeoutMs
      },
      (res) => {
        const chunks = [];
        res.on('data', (d) => chunks.push(d));
        res.on('end', () => {
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            buffer: Buffer.concat(chunks)
          });
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error(`Timeout after ${timeoutMs}ms: ${urlStr}`));
    });
    req.on('error', reject);
    if (body) req.write(body);
    req.end();
  });
}

async function fetchFollowRedirects(urlStr, maxRedirects = 5) {
  let cur = urlStr;
  for (let i = 0; i <= maxRedirects; i++) {
    const res = await httpRequest(cur, { timeoutMs: 20000 });
    if ([301, 302, 303, 307, 308].includes(res.status) && res.headers.location) {
      cur = new URL(res.headers.location, cur).toString();
      continue;
    }
    return res;
  }
  throw new Error(`Too many redirects: ${urlStr}`);
}

async function loginTapiAccount(accountId) {
  const cookies = new Map();
  const absorb = (headers) => {
    const sc = headers['set-cookie'] || [];
    for (const raw of (Array.isArray(sc) ? sc : [sc])) {
      const kv = String(raw || '').split(';')[0];
      const idx = kv.indexOf('=');
      if (idx > 0) cookies.set(kv.slice(0, idx).trim(), kv.slice(idx + 1).trim());
    }
  };
  const cookieStr = () => [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');

  const r1 = await httpRequest('https://tapi.hrcglobal.com/Home/Login', { timeoutMs: 8000 });
  absorb(r1.headers);

  const postBody = new URLSearchParams({ uid: accountId, password: accountId }).toString();
  const r2 = await httpRequest('https://tapi.hrcglobal.com/Home/Login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(postBody),
      Cookie: cookieStr()
    },
    body: postBody,
    timeoutMs: 8000
  });
  absorb(r2.headers);
  return cookieStr();
}

function normalizeSidoShort(raw = '') {
  const s = String(raw || '').trim();
  if (s.includes('서울')) return '서울';
  if (s.includes('인천')) return '인천';
  if (s.includes('경기')) return '경기';
  return s;
}

function extractSigunguFromAddr(addr = '') {
  const s = String(addr || '').trim();
  const m = s.match(/^(?:서울특별시|서울|인천광역시|인천|경기도|경기)\s+([가-힣]+(?:시\s+[가-힣]+구|시|구|군))/);
  return m ? m[1].trim() : '';
}

function parseAnswerInfoHtml(html, sector) {
  const clean = (s) =>
    String(s || '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<option[\s\S]*?<\/option>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const out = { sector };
  const trs = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  for (const tr of trs) {
    const rawTds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    const txts = rawTds.map(clean);
    for (let i = 0; i < txts.length - 1; i++) {
      const k = txts[i];
      const v = txts[i + 1];
      if (k === '광역시도') out.sido = normalizeSidoShort(v);
      if (k === '시군구') out.sigungu = v;
      if (k === '주용도') out.mainUse = v;
      if (k === '면적규모') out.areaScale = v;
      if (k === '업종') out.tapiIndustry = v;
      if (k === '종사자규모') out.empScale = v;
      if (k === '사업체명') out.companyName = v;
      if (k === '대표자명') out.ceoName = v;
      if (k === '도로명') out.roadAddress = v;
      if (k === '지번') out.jibunAddress = v;
      if (k === '상세주소') out.detailAddress = v;
      if (k === '건물명') out.siteBuildingName = v;
    }
  }
  if (!out.sido) {
    out.sido = normalizeSidoShort(out.roadAddress || out.jibunAddress || '');
  }
  if (!out.sigungu) {
    out.sigungu = extractSigunguFromAddr(out.roadAddress || out.jibunAddress || '');
  }
  out.contact1Name = ((html.match(/id="contact1Name"[^>]*value="([^"]*)"/i) || [])[1] || '').trim();
  out.giftSigned = html.includes('서명 완료');
  return out;
}

function inferBuildingTypeCode({ mainUse = '', areaScale = '', sigungu = '', buildingName = '' }) {
  const bName = String(buildingName || '');
  const sgg = String(sigungu || '');
  const isSmall = String(areaScale).includes('3,000-5,000');
  const isLarge10k = /10,000|30,000|50,000/.test(String(areaScale));
  const isLarge30k = /30,000|50,000/.test(String(areaScale));
  const isSongdo = sgg.includes('연수') && /송도|테크노|바이오|센트럴|아이타워|포스코|지타워|컨벤시아/.test(bName);

  if (mainUse.includes('근린생활')) {
    if (/메디컬|의원|치과|병원|클리닉/.test(bName)) return 'MD';
    if (/주민센터|행정복지|우체국|파출소|보건소|청사/.test(bName)) return 'PS';
    return isSmall ? 'G1' : 'G2';
  }
  if (mainUse.includes('판매')) {
    if (isLarge10k || /백화점|마트|아울렛|몰|이마트|롯데|현대|홈플러스|코스트코|타임스퀘어|아이파크|디지털센터/.test(bName)) {
      return isSmall && /디지털센터|프라자|상가/.test(bName) ? 'G2' : 'RT';
    }
    return isSmall ? 'G1' : 'G2';
  }
  if (mainUse.includes('의료')) {
    if (isLarge30k || /대학병원|의료원|성모|아산|세브란스|백병원|길병원|종합병원/.test(bName)) return 'HB';
    return isSmall ? 'H1' : 'H2';
  }
  if (mainUse.includes('교육연구')) {
    if (isSongdo && /연구|R&D|센터|기술원/.test(bName)) return 'RD';
    if (/초등|중학교|고등학교|유치원/.test(bName) && !/대학교|대학원/.test(bName)) return 'SC';
    return 'UN';
  }
  if (mainUse.includes('문화')) {
    if (/구민|문화원|아트센터|회관|도서관|체육|복지|박물관|기념관|과학관|미술관|시립|구립|국립/.test(bName)) return 'PB';
    return 'CN';
  }
  if (mainUse.includes('숙박')) {
    return isLarge10k || /관광호텔/.test(bName) ? 'HL' : 'HT';
  }
  if (mainUse.includes('방송통신')) return 'TL';
  if (mainUse.includes('업무')) {
    if (isSongdo && isLarge10k) return 'SD';
    if (/오피스텔|주상복합|아크로텔|효성해링턴|포레나|더샵|자이|푸르지오|롯데캐슬/.test(bName)) return 'OT';
    if (/구청|시청|세무서|법원|검찰|경찰|공단|공사|청사|행정복지/.test(bName)) return 'PS';
    if (isLarge30k) return 'OL';
    if (isLarge10k) return 'OF2';
    return 'OF1';
  }
  return isSmall ? 'G1' : 'G2';
}

function parseB11CodesForKw(b11Text = '') {
  const primary = String(b11Text || '').replace(/\([^)]*또는[^)]*\)/g, ' ');
  const codes = [];
  const rx = /(?:^|[^\d])(1[0-5]|[1-9]|20|21)\s*\./g;
  let m;
  while ((m = rx.exec(primary)) !== null) {
    const c = String(Number(m[1]));
    if (!codes.includes(c)) codes.push(c);
  }
  return codes.length ? codes : ['4'];
}

async function buildBuildingRowGuide({
  uid,
  buildingName,
  siteBuildingName,
  mainUse,
  areaScale,
  sigungu,
  existingFieldNote = ''
}) {
  const effName = (buildingName && buildingName !== '(건물명 없음)') ? buildingName : (siteBuildingName || '');
  const typeCode = inferBuildingTypeCode({ mainUse, areaScale, sigungu, buildingName: effName });
  const preset = EXPECTED_TYPE_PRESETS[typeCode] || EXPECTED_TYPE_PRESETS.G1;
  const b11Codes = parseB11CodesForKw(preset.b11);
  const d21UseGas = preset.gas.includes('사용한다') ? '1' : '2';

  const contractKw = computeRealisticContractPowerKw({
    uid,
    areaScale,
    expectedTypeCode: typeCode,
    mainUse,
    b11Codes,
    d21UseGas
  });

  // 상가/근생 점포 개별계약 건물은 관리실 공용계약 예상치도 병기, 단독건물은 contractKw 동일/근사치
  let practicalKw = contractKw;
  if (['G1', 'G2', 'OT'].includes(typeCode) && /공용부분만|개별계약|프라자|상가|오피스텔/.test(`${existingFieldNote} ${effName}`)) {
    const ratio = 0.28 + hashUidUnit(uid, 59) * 0.14;
    practicalKw = Math.max(60, Math.round((contractKw * ratio) / 10) * 10);
  }

  const ceilInfo = await resolveHrcBuildingCeilingHeightM({
    slotData: { uid, mainUse, buildingName: effName }
  });

  let fieldNote = String(existingFieldNote || '').trim();
  if (!fieldNote) {
    const sq12Hint = (!buildingName || buildingName === '(건물명 없음)') ? 'SQ12="없음" 입력 · ' : '';
    if (mainUse.includes('문화')) {
      fieldNote = `${sq12Hint}천장고(A1-4)=${ceilInfo.value}m(${ceilInfo.source}) · 비상발전기(T71=10) 포함`;
    } else if (['G1', 'G2', 'MD', 'OT'].includes(typeCode)) {
      fieldNote = `${sq12Hint}천장고 ${ceilInfo.value}m · 상가/집합건물 전체 기준 전력·공조 확인(공용만 고지 시 약 ${practicalKw}kW)`;
    } else if (['H1', 'H2', 'HB'].includes(typeCode)) {
      fieldNote = `${sq12Hint}천장고 ${ceilInfo.value}m · 의료시설 24시간 가동·급탕/난방 보일러 도시가스 확인`;
    } else if (['HT', 'HL'].includes(typeCode)) {
      fieldNote = `${sq12Hint}천장고 ${ceilInfo.value}m · 숙박시설 24시간 운영·객실 EHP 및 급탕용 온수보일러(도시가스) 확인`;
    } else if (['SC', 'UN'].includes(typeCode)) {
      fieldNote = `${sq12Hint}천장고 ${ceilInfo.value}m · 교육연구시설 방학/학기 부하편차 및 캠퍼스 통합계량 여부 확인`;
    } else {
      fieldNote = `${sq12Hint}천장고 ${ceilInfo.value}m · 단독/업무건물 한전 계약전력(${contractKw}kW 내외) 확인`;
    }
  }

  return {
    a51: preset.a51,
    t41: preset.t41,
    b11: preset.b11,
    c52: preset.c52,
    renew: preset.renew,
    contractKw,
    gas: preset.gas,
    typeCode,
    practicalKw,
    ceilingM: ceilInfo.value,
    fieldNote
  };
}

/**
 * 상업·공공 사업체(3xxxxx) 업종·규모 기반 Survey2 + 시트 공통 가이드 산출
 */
function buildCommercialRowGuide({
  uid,
  companyName = '',
  industryHint = '',
  empScale = '',
  detailAddress = '',
  siteBuildingName = ''
}) {
  const u1 = hashUidUnit(uid, 17);
  const u2 = hashUidUnit(uid, 43);
  const nameAndInd = `${companyName} ${industryHint}`.trim();

  // 1) 종사자수(A4) 결정론 산출 (empScale 구간 100% 준수)
  let totalEmp = 4;
  const sc = String(empScale || '').trim();
  if (sc.includes('500인 이상')) totalEmp = Math.round(520 + u1 * 340);
  else if (sc.includes('200-499')) totalEmp = Math.round(215 + u1 * 180);
  else if (sc.includes('100-499')) totalEmp = Math.round(115 + u1 * 145);
  else if (sc.includes('50-499')) totalEmp = Math.round(56 + u1 * 84);
  else if (sc.includes('50-199')) totalEmp = Math.round(54 + u1 * 76);
  else if (sc.includes('20-99')) totalEmp = Math.round(24 + u1 * 38);
  else if (sc.includes('20-49')) totalEmp = Math.round(22 + u1 * 22);
  else if (sc.includes('10-99')) totalEmp = Math.round(16 + u1 * 36);
  else if (sc.includes('10-19')) totalEmp = Math.round(11 + u1 * 8);
  else if (sc.includes('5-19')) totalEmp = Math.round(6 + u1 * 9);
  else if (sc.includes('5-9')) totalEmp = Math.round(5 + u1 * 4);
  else totalEmp = Math.max(2, Math.round(2 + u1 * 2)); // 5인 미만 -> 2~4명

  // 2) 표준산업분류(A7: ksic2), 취사(B3)/도시가스(D4), 관리주체(SQ7), 대표공간(B4), 예상유형 결정
  let ksic2 = '75';
  let ksicLabel = '사업지원 서비스업(사무실)';
  let useCooking = false;
  let cookingFacilityLabel = '';
  let isBuildingManager = false;
  let totalBuildings = 1;
  let repSpaceName = '사무실';
  let b6Codes = ['11', '12']; // 컴퓨터·복합기 등 사무기기
  let expectedTypeCode = 'OF1';
  let c52 = '없음 (참여 안함)';
  let renew = '없음';
  let workDayCode = '1'; // 1: 주중만, 3: 주중+주말
  let closedDays = 8;

  if (/17\s*환경|정화|복원|하수|폐기물/.test(nameAndInd)) {
    ksic2 = '39';
    ksicLabel = '환경 정화 및 복원업';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/33\s*골프장|씨씨|CC|링스|체력단련|컨트리/.test(nameAndInd)) {
    ksic2 = '91';
    ksicLabel = '골프장 운영업(클럽하우스 식당·조리실 포함)';
    useCooking = true;
    cookingFacilityLabel = '클럽하우스 조리실(취사함)';
    isBuildingManager = true;
    totalBuildings = totalEmp >= 100 ? 3 : 2;
    repSpaceName = '클럽하우스 로비·라운지';
    b6Codes = ['11', '12', '15'];
    expectedTypeCode = 'CN';
    workDayCode = '3';
    closedDays = 2;
  } else if (/14\s*수도|정수장|수도사업소|상수도|상하수도|건설용수/.test(nameAndInd)) {
    ksic2 = '36';
    ksicLabel = /정수장|수도사업소/.test(companyName) ? '수도업(공공 정수·수도시설)' : '수도·용수 공급업';
    if (/정수장|수도사업소/.test(companyName)) {
      isBuildingManager = true;
      totalBuildings = totalEmp >= 50 ? 3 : 1;
      c52 = '3.ESCO, 4.신재생에너지 지원사업';
      renew = '태양광';
      expectedTypeCode = 'PS';
      repSpaceName = '중앙제어·관리실';
      workDayCode = '3';
      closedDays = 0;
    } else {
      expectedTypeCode = 'OF1';
      repSpaceName = '사무실';
    }
  } else if (/22\s*사업시설|종합관리|건물관리|시설관리|경비|미화/.test(nameAndInd)) {
    ksic2 = '74';
    ksicLabel = '사업시설 유지·관리 서비스업';
    repSpaceName = '사무실';
    expectedTypeCode = totalEmp >= 100 ? 'OF2' : 'OF1';
  } else if (/23\s*사업지원|인력|용역|여행|렌트카|렌터카/.test(nameAndInd)) {
    ksic2 = /렌트카|렌터카/.test(companyName) ? '76' : '75';
    ksicLabel = /렌트카|렌터카/.test(companyName) ? '자동차 임대업(사무실)' : '사업지원 서비스업';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/29\s*스포츠|오락|체육|피트니스|헬스|볼링|당구|수영|스크린|테니스|매치포인트|선수촌/.test(nameAndInd)) {
    ksic2 = '91';
    ksicLabel = '스포츠 및 오락관련 서비스업';
    repSpaceName = '실내 체육·운동장';
    expectedTypeCode = 'CN';
    workDayCode = '3';
    closedDays = 4;
  } else if (/31\s*수리|자동차\s*공업|정비|카센터|모터스|수리업/.test(nameAndInd)) {
    ksic2 = '95';
    ksicLabel = '자동차·기계 및 소비용품 수리업';
    repSpaceName = '정비·작업장';
    expectedTypeCode = 'G1';
    workDayCode = '3';
    closedDays = 4;
  } else if (/장어|음식|식당|한우|갈비|강강술래|레스토랑|카페/.test(companyName)) {
    ksic2 = '56';
    const isCafe = /카페|커피/.test(companyName);
    ksicLabel = isCafe ? '음식점 및 주점업(카페)' : '음식점업(주방·조리실 취사 포함)';
    useCooking = !isCafe;
    cookingFacilityLabel = useCooking ? '주방·조리실(취사함)' : '';
    repSpaceName = '홀·객석';
    expectedTypeCode = 'G1';
    workDayCode = '3';
    closedDays = 4;
  } else if (/요양병원|의료법인|병원/.test(companyName)) {
    ksic2 = '86';
    ksicLabel = '보건업(의료·요양병원 · 구내식당 조리실 포함)';
    useCooking = true;
    cookingFacilityLabel = '구내식당·조리실(취사함)';
    isBuildingManager = totalEmp >= 50 || !detailAddress;
    repSpaceName = '병동·진료실';
    expectedTypeCode = totalEmp >= 100 ? 'H2' : 'H1';
    workDayCode = '3';
    closedDays = 0;
  } else if (/요양원|실버센터|재가복지|사회활동지원|복지회|자활센터|복지/.test(companyName)) {
    ksic2 = '87';
    const hasMeal = /요양원|실버센터/.test(companyName);
    ksicLabel = hasMeal ? '사회복지 서비스업(노인요양 · 조리실 포함)' : '사회복지 서비스업(재가·복지센터)';
    useCooking = hasMeal;
    cookingFacilityLabel = hasMeal ? '조리실(취사함)' : '';
    isBuildingManager = !detailAddress && /센터|요양원/.test(companyName) && totalEmp >= 30;
    repSpaceName = hasMeal ? '생활실·프로그램실' : '사무·상담실';
    expectedTypeCode = isBuildingManager ? 'PB' : 'OF1';
    if (isBuildingManager) {
      c52 = '4.신재생에너지 지원사업, 6.그린리모델링';
      renew = '태양광';
    }
  } else if (/어린이집|유치원/.test(companyName)) {
    ksic2 = '85';
    ksicLabel = '교육 서비스업(어린이집·유치원 · 조리실 포함)';
    useCooking = true;
    cookingFacilityLabel = '조리실(취사함)';
    isBuildingManager = !/호/.test(detailAddress);
    repSpaceName = '보육실·교실';
    expectedTypeCode = 'G1';
  } else if (/학원|교육/.test(companyName)) {
    ksic2 = '85';
    ksicLabel = '교육 서비스업(학원·교육기관)';
    repSpaceName = '강의실·사무실';
    expectedTypeCode = 'G1';
  } else if (/대리점|유통|마트/.test(companyName)) {
    ksic2 = /자동차/.test(companyName) ? '45' : '47';
    ksicLabel = /자동차/.test(companyName) ? '자동차 판매업(전시장)' : '소매·유통업(매장)';
    repSpaceName = '매장·전시장';
    expectedTypeCode = 'G1';
    workDayCode = '3';
    closedDays = 4;
  } else if (/국가유산청|관리소|청사|행정/.test(companyName)) {
    ksic2 = '84';
    ksicLabel = '공공 행정(국가·공공 관리기관)';
    isBuildingManager = true;
    c52 = '4.신재생에너지 지원사업, 6.그린리모델링';
    renew = '태양광';
    repSpaceName = '관리사무실';
    expectedTypeCode = 'PS';
  } else if (/교회|성당|사찰/.test(companyName)) {
    ksic2 = '94';
    ksicLabel = '종교단체(예배·사무실)';
    repSpaceName = '예배실·사무실';
    expectedTypeCode = 'G1';
    workDayCode = '3';
    closedDays = 4;
  } else if (/전기|시스템|정보통신|랩|컴즈/.test(companyName)) {
    ksic2 = '72';
    ksicLabel = '전문·기술·엔지니어링 서비스업(사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/농원|농업회사/.test(companyName)) {
    ksic2 = '46';
    ksicLabel = '농축산물 도매·유통업(사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  }

  // 3) 이용면적(A6, ㎡) 산출
  let baseAreaM2;
  if (ksic2 === '91' && /골프장|씨씨|CC|링스|체력단련/.test(nameAndInd)) {
    baseAreaM2 = Math.round(2800 + u2 * 4600); // 클럽하우스·관리동 건축 연면적
  } else if (ksic2 === '36' && isBuildingManager) {
    baseAreaM2 = Math.round(1400 + u2 * 2800);
  } else if (ksic2 === '86') {
    baseAreaM2 = Math.round(Math.max(950, totalEmp * (26 + u2 * 14)));
  } else if (totalEmp >= 300) {
    // 인력파견·경비·미화 본사 사무실(현장 파견직 포함)인 경우 사무실 실사용 면적 현실화
    baseAreaM2 = /74|75/.test(ksic2)
      ? Math.round(320 + u2 * 380)
      : Math.round(2400 + u2 * 3600);
  } else if (totalEmp >= 50) {
    baseAreaM2 = /74|75/.test(ksic2)
      ? Math.round(165 + u2 * 185)
      : Math.round(420 + u2 * 880);
  } else if (totalEmp >= 20) {
    baseAreaM2 = Math.round(180 + u2 * 240);
  } else if (totalEmp >= 10) {
    baseAreaM2 = Math.round(125 + u2 * 155);
  } else if (totalEmp >= 5) {
    baseAreaM2 = Math.round(78 + u2 * 82);
  } else {
    baseAreaM2 = Math.round(48 + u2 * 67);
  }

  const plan = buildCommercialSurveyPlan({
    uid,
    isBuildingManager,
    totalBuildings,
    fullUseBuildings: isBuildingManager ? totalBuildings : 0,
    areaM2: baseAreaM2,
    totalEmp,
    regularEmp: totalEmp,
    ksic2,
    workMonths: 12,
    closedDays,
    workDayCode,
    useCooking,
    cookingGasDevices: totalEmp >= 50 ? 5 : 3,
    useCityGas: useCooking,
    repSpaceName,
    b6Codes,
    departmentName: isBuildingManager ? '시설관리팀' : '관리팀'
  });

  const annualElecKwh = plan.monthlyElecKwh.reduce((a, b) => a + b, 0);
  const annualGasNm3 = useCooking ? plan.monthlyGasNm3.reduce((a, b) => a + b, 0) : 0;
  const estContractKw = Math.max(
    5,
    plan.areaM2 >= 1000
      ? Math.round((plan.areaM2 * 0.12) / 10) * 10
      : Math.round((plan.areaM2 * 0.11) / 5) * 5
  );

  const a51Text = '③ 개별방식';
  const t41Text = useCooking
    ? cookingFacilityLabel
    : (isBuildingManager ? '방재실(취사안함)' : (/매장|홀|운동|작업/.test(repSpaceName) ? '식음료·판매/근생(취사안함)' : '해당 없음(취사안함)'));
  const b11Text = useCooking
    ? '냉난방 개별 4.시스템에어컨(EHP)[전기31] + B3 취사(도시가스23)'
    : '냉난방 개별 4.시스템에어컨(EHP)[전기31]';
  const gasText = useCooking
    ? `사용한다 (${cookingFacilityLabel.replace(/\(취사함\)/, '').trim()} · 연 ${annualGasNm3.toLocaleString()}N㎥)`
    : '사용하지 않는다';

  return {
    ksic2,
    ksicDisplay: `A7:${ksic2} (${ksicLabel})`,
    mgmtDisplay: isBuildingManager
      ? `1.관리주체 (${plan.totalBuildings}동 전체)`
      : `2.입주사업체 (1동 일부${siteBuildingName ? ` · ${siteBuildingName}` : ''})`,
    areaM2: plan.areaM2,
    empDisplay: `${plan.totalEmp}명 (상용 ${plan.regularEmp}명 / 남 ${plan.maleTotal}명)`,
    workDisplay: plan.workDayCode === '3'
      ? `주중+주말 (월휴무 ${plan.closedDays}일 · 09~18/10~21시)`
      : `주중만 (월휴무 ${plan.closedDays}일 · 09~18시)`,
    hvacDisplay: `개별난방(${plan.heatingRatio}%)·개별냉방(${plan.coolingRatio}%) EHP[전기31]`,
    cookingDisplay: useCooking
      ? `취사함 (${cookingFacilityLabel} · 도시가스 ${plan.cookingGasDevices}대 · 연 ${annualGasNm3.toLocaleString()}N㎥)`
      : '취사안함 (도시가스 미사용)',
    repSpaceDisplay: `${plan.repSpaceName} (${plan.repSpaceAvgM2}㎡ · 비중 ${plan.repSpaceRatio}% · LED ${plan.ledCount}개)`,
    b6Display: `코드 ${plan.b6Codes.join(',')} (사무·업무기기)`,
    elecDisplay: `예상 ${estContractKw}kW / 연 ${annualElecKwh.toLocaleString()}kWh (난방${plan.elecHeatPct}·냉방${plan.elecCoolPct}·조명${plan.elecLightPct}·동력${plan.elecPowerPct}·기타${plan.elecEtcPct}%)`,
    deptName: plan.departmentName,
    // 건물·사업체 통합 시트 포맷(강영미-700193 / 노영미 700832 하단 표) 호환 필드
    a51Text,
    t41Text,
    b11Text,
    c52Text: c52,
    renewText: renew,
    estContractKw,
    gasText,
    expectedTypeCode
  };
}

function loadExistingHrcPhonesMap() {
  const quotasDir = path.join(rootDir, 'data', 'quotas');
  const map = new Map(); // digits -> "accountId:uid"
  if (!fs.existsSync(quotasDir)) return map;
  for (const f of fs.readdirSync(quotasDir)) {
    if (!f.startsWith('quota_hrc_energy') || !f.endsWith('.json')) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(path.join(quotasDir, f), 'utf-8'));
      const acc = parsed.loginId || (f.match(/_(7\d{5})_/) || [])[1] || f;
      for (const r of (parsed.data || [])) {
        const d = String(r.phone || '').replace(/\D/g, '');
        if (d.length >= 9 && !map.has(d)) {
          map.set(d, `${acc}:${r.uid}`);
        }
      }
    } catch (_) {}
  }
  return map;
}

async function main() {
  const shouldPush = process.argv.includes('--push');
  console.log(`📥 시트2(${SHEET2_ID}) 최신 XLSX 다운로드 중...`);
  const dl = await fetchFollowRedirects(SHEET2_EXPORT_URL);
  if (dl.status !== 200 || dl.buffer.length < 2000) {
    throw new Error(`시트2 다운로드 실패: HTTP ${dl.status}`);
  }
  fs.writeFileSync('/tmp/new_hrc_sheet.xlsx', dl.buffer);
  const wb = XLSX.read(dl.buffer, { type: 'buffer' });

  let tapiCache = {};
  if (fs.existsSync(CACHE_PATH)) {
    try { tapiCache = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf-8')); } catch (_) {}
  }

  const tabSpecs = [
    { tab: '김윤아 701502', acc: '701502', mode: 'commercial_only' },
    { tab: '이신애 701498', acc: '701498', mode: 'commercial_only' },
    { tab: '지달순 701500', acc: '701500', mode: 'commercial_only' },
    { tab: '최미자700550', acc: '700550', mode: 'building_compact_11', defaultSido: '서울', gid: '1518131174' },
    { tab: '우순경 문선영 701492', acc: '701492', mode: 'building_compact_13', defaultSido: '경기' },
    { tab: '강영미-700193 ', acc: '700193', mode: 'dual_tables', defaultSido: '서울' },
    { tab: '노영미 700832', acc: '700832', mode: 'dual_tables', defaultSido: '인천' }
  ];

  // TAPI 조회가 필요한 UID 수집 (캐시에 없는 항목만 조회)
  const toFetch = [];
  for (const spec of tabSpecs) {
    const ws = wb.Sheets[spec.tab];
    if (!ws) continue;
    const range = XLSX.utils.decode_range(ws['!ref']);
    for (let r = range.s.r; r <= range.e.r; r++) {
      const uid = String(ws[XLSX.utils.encode_cell({ r, c: 1 })]?.v || '').trim();
      const key = `${spec.acc}:${uid}`;
      if (/^8\d{5}$/.test(uid) && !tapiCache[key]) {
        toFetch.push({ acc: spec.acc, uid, sector: 'building', key });
      } else if (/^3\d{5}$/.test(uid) && !tapiCache[key]) {
        toFetch.push({ acc: spec.acc, uid, sector: 'commercial', key });
      }
    }
  }

  if (toFetch.length > 0) {
    console.log(`🌐 TAPI 실시간 기본정보(AnswerInfo4/AnswerInfo2) ${toFetch.length}건 조회 시작...`);
    const cookiesByAcc = {};
    for (const acc of new Set(toFetch.map((x) => x.acc))) {
      cookiesByAcc[acc] = await loginTapiAccount(acc);
    }
    const BATCH = 10;
    for (let i = 0; i < toFetch.length; i += BATCH) {
      const slice = toFetch.slice(i, i + BATCH);
      await Promise.all(
        slice.map(async (item) => {
          const ep = item.sector === 'building' ? 'AnswerInfo4' : 'AnswerInfo2';
          const url = `https://tapi.hrcglobal.com/q260342/${ep}?pid=${item.uid}&page=1`;
          try {
            const resp = await httpRequest(url, {
              headers: { Cookie: cookiesByAcc[item.acc] },
              timeoutMs: 8000
            });
            tapiCache[item.key] = parseAnswerInfoHtml(resp.buffer.toString('utf-8'), item.sector);
          } catch (err) {
            tapiCache[item.key] = { sector: item.sector, error: err.message };
          }
        })
      );
      if ((i + BATCH) % 50 === 0 || i + BATCH >= toFetch.length) {
        console.log(`  ... TAPI 조회 진행: ${Math.min(i + BATCH, toFetch.length)} / ${toFetch.length}`);
      }
    }
    fs.writeFileSync(CACHE_PATH, JSON.stringify(tapiCache, null, 2));
  }

  const existingPhonesMap = loadExistingHrcPhonesMap();
  const sheet2SeenPhones = new Map();
  const usedPersonaState = createRespondentUsedState();

  // 시트 내 기존 기입된 모든 성명/대표자명을 먼저 등록해 중복 배정 원천 차단
  for (const spec of tabSpecs) {
    const ws = wb.Sheets[spec.tab];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    for (const r of rows) {
      for (const cell of r) {
        const s = String(cell || '').trim();
        if (isValidRespondentName(s)) usedPersonaState.usedNames.add(s);
      }
    }
  }

  const writeJobs = []; // { tab, gid, blocks: [{ anchorCell, rows }] }
  const summaryStats = [];

  const setWsBlock = (ws, anchorCell, matrix) => {
    const start = XLSX.utils.decode_cell(anchorCell);
    const curRange = XLSX.utils.decode_range(ws['!ref'] || 'A1:A1');
    for (let rOff = 0; rOff < matrix.length; rOff++) {
      const rowArr = matrix[rOff];
      for (let cOff = 0; cOff < rowArr.length; cOff++) {
        const val = rowArr[cOff];
        if (val === null || val === undefined) continue;
        const r = start.r + rOff;
        const c = start.c + cOff;
        const addr = XLSX.utils.encode_cell({ r, c });
        if (typeof val === 'number') {
          ws[addr] = { t: 'n', v: val };
        } else {
          ws[addr] = { t: 's', v: String(val) };
        }
        if (r > curRange.e.r) curRange.e.r = r;
        if (c > curRange.e.c) curRange.e.c = c;
        if (r < curRange.s.r) curRange.s.r = r;
        if (c < curRange.s.c) curRange.s.c = c;
      }
    }
    ws['!ref'] = XLSX.utils.encode_range(curRange);
  };

  const checkPhoneNote = (rawPhone, acc, uid) => {
    const d = String(rawPhone || '').replace(/\D/g, '');
    if (d.length < 9) return '전화번호 미기입';
    const prevKey = existingPhonesMap.get(d);
    if (prevKey && prevKey !== `${acc}:${uid}`) {
      return `⚠️기존계정 번호중복(${prevKey})`;
    }
    const s2Key = sheet2SeenPhones.get(d);
    if (s2Key && s2Key !== `${acc}:${uid}`) {
      return `⚠️시트2내 번호중복(${s2Key})`;
    }
    sheet2SeenPhones.set(d, `${acc}:${uid}`);
    return '';
  };

  for (const spec of tabSpecs) {
    const ws = wb.Sheets[spec.tab];
    if (!ws) continue;
    const range = XLSX.utils.decode_range(ws['!ref']);
    const cellVal = (r0, c0) => {
      const cell = ws[XLSX.utils.encode_cell({ r: r0, c: c0 })];
      return cell && cell.v !== undefined ? String(cell.v).trim() : '';
    };

    const blocks = [];
    let bldgCount = 0;
    let commCount = 0;
    let dupCount = 0;

    if (spec.mode === 'building_compact_11') {
      // 최미자700550: Header Row 4 (r0=3), Data Rows 5..10 (r0=4..9)
      // A:No B:UID C:건물명=sq12 D:표본구분 E:주용도 F:면적규모 G:시군구 H:도로명 I:지번 J:이름 K:전화번호
      const hjRows = [];
      const lwRows = [[
        '사이트 건물명',
        'a5-1 이용방식',
        't41',
        'b1-1 에너지 설비현황',
        'c5-2 에너지효율개선',
        '신재생에너지',
        'd1-2-1 계약전력용량(kW, 예상)',
        'd2-1 도시가스',
        '예상유형(코드)',
        '계약전력 실제 예상(kW)',
        '천장고(A1-4, m)',
        '현장 확인 포인트'
      ]];
      let firstDataR1 = null;
      for (let r0 = 4; r0 <= range.e.r; r0++) {
        const uid = cellVal(r0, 1);
        if (!/^8\d{5}$/.test(uid)) continue;
        if (!firstDataR1) firstDataR1 = r0 + 1;
        bldgCount++;
        const meta = tapiCache[`${spec.acc}:${uid}`] || {};
        const bName = cellVal(r0, 2);
        const mainUse = cellVal(r0, 4) || meta.mainUse || '';
        const areaScale = cellVal(r0, 5) || meta.areaScale || '';
        const sigungu = cellVal(r0, 6) || meta.sigungu || '';
        const road = cellVal(r0, 7) || meta.roadAddress || '';
        const jibun = cellVal(r0, 8) || meta.jibunAddress || '';
        const curName = cellVal(r0, 9) || meta.contact1Name || '';
        const name = isValidRespondentName(curName)
          ? curName
          : pickRespondentFromPool({ gender: '남', minAge: 50, maxAge: 68, seed: uid, usedState: usedPersonaState }).name;
        const phoneWarn = checkPhoneNote(cellVal(r0, 10), spec.acc, uid);
        if (phoneWarn.startsWith('⚠️')) dupCount++;

        const guide = await buildBuildingRowGuide({
          uid,
          buildingName: bName,
          siteBuildingName: meta.siteBuildingName || '',
          mainUse,
          areaScale,
          sigungu
        });

        hjRows.push([road, jibun, name]);
        lwRows.push([
          meta.siteBuildingName || '',
          guide.a51,
          guide.t41,
          guide.b11,
          guide.c52,
          guide.renew,
          guide.contractKw,
          guide.gas,
          guide.typeCode,
          guide.practicalKw,
          `${guide.ceilingM}m`,
          phoneWarn ? `${phoneWarn} · ${guide.fieldNote}` : guide.fieldNote
        ]);
      }
      if (firstDataR1) {
        blocks.push({ anchorCell: `H${firstDataR1}`, rows: hjRows });
        blocks.push({ anchorCell: 'L4', rows: lwRows });
      }
    } else if (spec.mode === 'building_compact_13') {
      // 우순경 문선영 701492: Header Row 4 (r0=3), Data Rows 5..36 (r0=4..35)
      // A:No B:UID C:건물명=sq12 D:표본구분 E:주용도 F:면적규모 G:시군구 H:도로명 I:지번 J:사이트건물명 K:이름 L:전화번호 M:메모
      const hkRows = [];
      const nxRows = [[
        'a5-1 이용방식',
        't41',
        'b1-1 에너지 설비현황',
        'c5-2 에너지효율개선',
        '신재생에너지',
        'd1-2-1 계약전력용량(kW, 예상)',
        'd2-1 도시가스',
        '예상유형(코드)',
        '계약전력 실제 예상(kW)',
        '천장고(A1-4, m)',
        '현장 확인 포인트'
      ]];
      let firstDataR1 = null;
      for (let r0 = 4; r0 <= range.e.r; r0++) {
        const uid = cellVal(r0, 1);
        if (!/^8\d{5}$/.test(uid)) continue;
        if (!firstDataR1) firstDataR1 = r0 + 1;
        bldgCount++;
        const meta = tapiCache[`${spec.acc}:${uid}`] || {};
        const bName = cellVal(r0, 2);
        const mainUse = cellVal(r0, 4) || meta.mainUse || '';
        const areaScale = cellVal(r0, 5) || meta.areaScale || '';
        const sigungu = cellVal(r0, 6) || meta.sigungu || '';
        const road = cellVal(r0, 7) || meta.roadAddress || '';
        const jibun = cellVal(r0, 8) || meta.jibunAddress || '';
        const siteBName = cellVal(r0, 9) || meta.siteBuildingName || '';
        const curName = cellVal(r0, 10) || meta.contact1Name || '';
        const name = isValidRespondentName(curName)
          ? curName
          : pickRespondentFromPool({ gender: '남', minAge: 50, maxAge: 68, seed: uid, usedState: usedPersonaState }).name;
        const phoneWarn = checkPhoneNote(cellVal(r0, 11), spec.acc, uid);
        if (phoneWarn.startsWith('⚠️')) dupCount++;

        const guide = await buildBuildingRowGuide({
          uid,
          buildingName: bName,
          siteBuildingName: siteBName,
          mainUse,
          areaScale,
          sigungu
        });

        hkRows.push([road, jibun, siteBName, name]);
        nxRows.push([
          guide.a51,
          guide.t41,
          guide.b11,
          guide.c52,
          guide.renew,
          guide.contractKw,
          guide.gas,
          guide.typeCode,
          guide.practicalKw,
          `${guide.ceilingM}m`,
          phoneWarn ? `${phoneWarn} · ${guide.fieldNote}` : guide.fieldNote
        ]);
      }
      if (firstDataR1) {
        blocks.push({ anchorCell: `H${firstDataR1}`, rows: hkRows });
        blocks.push({ anchorCell: 'N4', rows: nxRows });
      }
    } else if (spec.mode === 'dual_tables') {
      // 강영미-700193  및 노영미 700832 (상단 건물 표 + 하단 사업체 표)
      const gjBldgRows = [];
      const mvBldgRows = [];
      let firstBldgR1 = null;

      const fkCommRows = [];
      const mzCommRows = [];
      let commHeaderR1 = null;
      let firstCommR1 = null;

      for (let r0 = range.s.r; r0 <= range.e.r; r0++) {
        const aTxt = cellVal(r0, 0);
        const cTxt = cellVal(r0, 2);
        if (aTxt === 'No' && cTxt === '사업체명') {
          commHeaderR1 = r0 + 1;
          continue;
        }
        const uid = cellVal(r0, 1);
        if (/^8\d{5}$/.test(uid)) {
          if (!firstBldgR1) firstBldgR1 = r0 + 1;
          bldgCount++;
          const meta = tapiCache[`${spec.acc}:${uid}`] || {};
          const bName = cellVal(r0, 2);
          const mainUse = cellVal(r0, 4) || meta.mainUse || '';
          const areaScale = cellVal(r0, 5) || meta.areaScale || '';
          const road = cellVal(r0, 6) || meta.roadAddress || '';
          const jibun = cellVal(r0, 7) || meta.jibunAddress || '';
          const siteBName = cellVal(r0, 8) || meta.siteBuildingName || '';
          const curName = cellVal(r0, 9) || meta.contact1Name || '';
          const name = isValidRespondentName(curName)
            ? curName
            : pickRespondentFromPool({ gender: '남', minAge: 50, maxAge: 68, seed: uid, usedState: usedPersonaState }).name;
          const phoneWarn = checkPhoneNote(cellVal(r0, 10), spec.acc, uid);
          if (phoneWarn.startsWith('⚠️')) dupCount++;
          const existingV = cellVal(r0, 21);

          const guide = await buildBuildingRowGuide({
            uid,
            buildingName: bName,
            siteBuildingName: siteBName,
            mainUse,
            areaScale,
            sigungu: meta.sigungu || extractSigunguFromAddr(road || jibun),
            existingFieldNote: existingV
          });

          gjBldgRows.push([road, jibun, siteBName, name]);
          mvBldgRows.push([
            guide.a51,
            guide.t41,
            guide.b11,
            guide.c52,
            guide.renew,
            guide.contractKw,
            guide.gas,
            guide.typeCode,
            guide.practicalKw,
            phoneWarn ? `${phoneWarn} · ${guide.fieldNote}` : guide.fieldNote
          ]);
        } else if (/^3\d{5}$/.test(uid)) {
          if (!firstCommR1) firstCommR1 = r0 + 1;
          commCount++;
          const meta = tapiCache[`${spec.acc}:${uid}`] || {};
          const compName = cellVal(r0, 2) || meta.companyName || '';
          const empScale = cellVal(r0, 4) || meta.empScale || '5인 미만';
          const ceo = cellVal(r0, 5) || meta.ceoName || '';
          const road = cellVal(r0, 6) || meta.roadAddress || '';
          const jibun = cellVal(r0, 7) || meta.jibunAddress || '';
          const detail = cellVal(r0, 8) || meta.detailAddress || '';
          const siteBName = cellVal(r0, 9) || meta.siteBuildingName || '';
          const curName = cellVal(r0, 10) || meta.contact1Name || '';
          const name = isValidRespondentName(curName)
            ? curName
            : (isValidRespondentName(ceo)
              ? ceo
              : pickRespondentFromPool({ gender: '남', minAge: 45, maxAge: 66, seed: uid, usedState: usedPersonaState }).name);
          const phoneWarn = checkPhoneNote(cellVal(r0, 11), spec.acc, uid);
          if (phoneWarn.startsWith('⚠️')) dupCount++;

          const sido = cellVal(r0, 15) || meta.sido || spec.defaultSido || '서울';
          const sigungu = cellVal(r0, 16) || meta.sigungu || extractSigunguFromAddr(road || jibun) || (spec.acc === '700193' ? '노원구' : '');

          const bizGuide = buildCommercialRowGuide({
            uid,
            companyName: compName,
            industryHint: meta.tapiIndustry || '',
            empScale,
            detailAddress: detail,
            siteBuildingName: siteBName
          });

          fkCommRows.push([ceo, road, jibun, detail, siteBName, name]);
          mzCommRows.push([
            `${empScale} (${bizGuide.empDisplay})`,
            bizGuide.ksicDisplay,
            `${bizGuide.areaM2}㎡`,
            sido,
            sigungu,
            bizGuide.a51Text,
            bizGuide.t41Text,
            bizGuide.b11Text,
            bizGuide.c52Text,
            bizGuide.renewText,
            bizGuide.estContractKw,
            bizGuide.gasText,
            bizGuide.expectedTypeCode,
            `${phoneWarn ? `${phoneWarn} · ` : ''}${bizGuide.mgmtDisplay} | ${bizGuide.workDisplay} | B4:${bizGuide.repSpaceDisplay} | D2:${bizGuide.elecDisplay}`
          ]);
        }
      }

      if (firstBldgR1) {
        blocks.push({ anchorCell: `G${firstBldgR1}`, rows: gjBldgRows });
        blocks.push({ anchorCell: `M${firstBldgR1}`, rows: mvBldgRows });
      }
      if (commHeaderR1) {
        blocks.push({ anchorCell: `Z${commHeaderR1}`, rows: [['Survey2 설문입력 요약(관리주체·영업·조명B4·연간전력D2)']] });
      }
      if (firstCommR1) {
        blocks.push({ anchorCell: `F${firstCommR1}`, rows: fkCommRows });
        blocks.push({ anchorCell: `M${firstCommR1}`, rows: mzCommRows });
      }
    } else if (spec.mode === 'commercial_only') {
      // 김윤아 701502 (A4:P4), 이신애 701498 (A4:M4), 지달순 701500 (A4:O4)
      // 모두 I열(index 8)이 '이름' 컬럼!
      const isLee701498 = spec.acc === '701498';
      const guideStartColIdx = spec.acc === '701502' ? 16 : (isLee701498 ? 13 : 15);
      const guideStartColLetter = XLSX.utils.encode_col(guideStartColIdx);

      const nameColRows = [];
      const commonHeaders = [
        '표준산업분류(A7)',
        '관리주체(SQ7)·이용동수',
        '이용면적(A6, ㎡)',
        '총종사자(상용/남성, A4)',
        '영업일·운영시간(A5)',
        '냉난방설비·비율(B1·B2)',
        '취사설비·도시가스(B3·D4)',
        '대표공간·LED(B4)·다소비기기(B6)',
        '예상계약전력(kW)·연간전력(D2)',
        '응답부서(G)·확인포인트'
      ];
      const guideHeader = isLee701498
        ? ['대표자(TAPI)', '도로명·지번·상세주소(TAPI)', ...commonHeaders]
        : commonHeaders;
      const guideRows = [guideHeader];
      let firstDataR1 = null;

      for (let r0 = 4; r0 <= range.e.r; r0++) {
        const uid = cellVal(r0, 1);
        if (!/^3\d{5}$/.test(uid)) continue;
        if (!firstDataR1) firstDataR1 = r0 + 1;
        commCount++;

        const meta = tapiCache[`${spec.acc}:${uid}`] || {};
        const compName = cellVal(r0, 2) || meta.companyName || '';
        const indHint = cellVal(r0, 4) || meta.tapiIndustry || '';
        const empScale = cellVal(r0, 5) || meta.empScale || '5인 미만';
        const curName = cellVal(r0, 8) || meta.contact1Name || '';
        const sheetGender = isLee701498 ? cellVal(r0, 9) : '';
        const rawPhone = isLee701498 ? cellVal(r0, 10) : cellVal(r0, 9);
        const ceo = spec.acc === '701502'
          ? (cellVal(r0, 11) || meta.ceoName || '')
          : (spec.acc === '701500' ? (cellVal(r0, 12) || meta.ceoName || '') : (meta.ceoName || ''));
        const detail = spec.acc === '701502'
          ? (cellVal(r0, 14) || meta.detailAddress || '')
          : (spec.acc === '701500' ? (cellVal(r0, 14) || meta.detailAddress || '') : (meta.detailAddress || ''));

        let resolvedName = curName;
        if (!isValidRespondentName(resolvedName)) {
          if (!sheetGender && isValidRespondentName(ceo)) {
            resolvedName = ceo;
          } else {
            resolvedName = pickRespondentFromPool({
              gender: sheetGender === '여' ? '여' : '남',
              minAge: 42,
              maxAge: 65,
              seed: uid,
              usedState: usedPersonaState
            }).name;
          }
        }

        const phoneWarn = checkPhoneNote(rawPhone, spec.acc, uid);
        if (phoneWarn.startsWith('⚠️')) dupCount++;

        const bizGuide = buildCommercialRowGuide({
          uid,
          companyName: compName,
          industryHint: indHint,
          empScale,
          detailAddress: detail,
          siteBuildingName: meta.siteBuildingName || ''
        });

        nameColRows.push([resolvedName]);
        const commonCells = [
          bizGuide.ksicDisplay,
          bizGuide.mgmtDisplay,
          `${bizGuide.areaM2}㎡`,
          bizGuide.empDisplay,
          bizGuide.workDisplay,
          bizGuide.hvacDisplay,
          bizGuide.cookingDisplay,
          `${bizGuide.repSpaceDisplay} / ${bizGuide.b6Display}`,
          bizGuide.elecDisplay,
          phoneWarn ? `${bizGuide.deptName} (${phoneWarn})` : bizGuide.deptName
        ];

        if (isLee701498) {
          const fullAddr = [
            meta.roadAddress,
            meta.jibunAddress ? `(${meta.jibunAddress})` : '',
            meta.detailAddress
          ].filter(Boolean).join(' ');
          guideRows.push([
            meta.ceoName || '',
            fullAddr,
            ...commonCells
          ]);
        } else {
          guideRows.push(commonCells);
        }
      }

      if (firstDataR1) {
        blocks.push({ anchorCell: `I${firstDataR1}`, rows: nameColRows });
        blocks.push({ anchorCell: `${guideStartColLetter}4`, rows: guideRows });
      }
    }

    for (const blk of blocks) {
      setWsBlock(ws, blk.anchorCell, blk.rows);
    }

    writeJobs.push({
      tab: spec.tab,
      gid: spec.gid || null,
      blocks
    });
    summaryStats.push({
      tab: spec.tab,
      acc: spec.acc,
      buildingRows: bldgCount,
      commercialRows: commCount,
      phoneDupWarnings: dupCount,
      blocksCount: blocks.length
    });
  }

  fs.mkdirSync(path.dirname(OUT_XLSX_PATH), { recursive: true });
  XLSX.writeFile(wb, OUT_XLSX_PATH);
  console.log(`\n✅ 로컬 설문입력정보 완성본 엑셀 저장 완료: ${OUT_XLSX_PATH}`);
  console.table(summaryStats);

  if (shouldPush) {
    console.log(`\n🚀 구글 스프레드시트(${SHEET2_ID}) 전 탭 자동 기입 시작...`);
    for (const job of writeJobs) {
      if (!job.blocks.length) continue;
      const res = await writeGoogleSheetData({
        spreadsheetId: SHEET2_ID,
        gid: job.gid,
        targetTabName: job.tab,
        clearBeforeWrite: false,
        blocks: job.blocks,
        ensureTabCallback: async (page) => {
          const targetTrim = job.tab.trim();
          const tabs = page.locator('.docs-sheet-tab');
          const cnt = await tabs.count();
          for (let idx = 0; idx < cnt; idx++) {
            const tabEl = tabs.nth(idx);
            const nameEl = tabEl.locator('.docs-sheet-tab-name');
            const txt = ((await nameEl.textContent()) || '').trim();
            if (txt === targetTrim) {
              await tabEl.scrollIntoViewIfNeeded().catch(() => {});
              await tabEl.click({ timeout: 5000 });
              await page.waitForTimeout(1800);
              break;
            }
          }
          const activeTrim = await page.evaluate(() => {
            const el = document.querySelector('.docs-sheet-active-tab .docs-sheet-tab-name');
            return el ? (el.textContent || '').trim() : '';
          });
          if (activeTrim !== targetTrim) {
            throw new Error(`탭 전환 검증 실패: 목표="${targetTrim}", 현재 활성="${activeTrim}"`);
          }
        },
        label: `HRC-Sheet2-${job.tab.trim()}`
      });
      console.log(`  ✔ [${job.tab}] 동기화 결과:`, res);
    }

    // 실제 구글 시트 재다운로드 교차 검증
    console.log(`\n🔍 구글 시트 반영 결과 실시간 재다운로드 검증 중...`);
    const verifyDl = await fetchFollowRedirects(SHEET2_EXPORT_URL);
    const verifyWb = XLSX.read(verifyDl.buffer, { type: 'buffer' });
    const verifySummary = [];
    for (const spec of tabSpecs) {
      const vws = verifyWb.Sheets[spec.tab];
      const vrows = XLSX.utils.sheet_to_json(vws, { header: 1, defval: '' });
      let uidTotal = 0;
      let filledRows = 0;
      for (const r of vrows) {
        const u = String(r[1] || '').trim();
        if (/^[38]\d{5}$/.test(u)) {
          uidTotal++;
          const nonEmptyCols = r.filter((c) => String(c || '').trim() !== '').length;
          if (nonEmptyCols >= 14) filledRows++;
        }
      }
      verifySummary.push({ tab: spec.tab, uidTotal, filledRows });
    }
    console.table(verifySummary);
  }
}

main().catch((err) => {
  console.error('❌ 실행 오류:', err.message);
  process.exit(1);
});
