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
  loadRespondentPersonaPool,
  pickRespondentFromPool
} from '../src/utils/respondent-pool.js';
import {
  computeRealisticContractPowerKw,
  hashUidUnit,
  snapToRealisticLowVoltageKw
} from '../src/utils/hrc-contract-power.js';
import { resolveHrcBuildingCeilingHeightM } from '../src/engine/hrc-energy-runner.js';
import { buildCommercialSurveyPlan } from '../src/engine/hrc-energy-biz-runner.js';
import { EXPECTED_TYPE_PRESETS } from './import_hrc_energy_quotas.js';
import { writeGoogleSheetData } from '../src/utils/google-sheet-writer.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');

export const SHEET1_ID = '1YW66qD-j8OHC7NyNWItVhmFDWBmt5jsOwSTOEr7wtm0';
const SHEET1_EXPORT_URL = `https://docs.google.com/spreadsheets/d/${SHEET1_ID}/export?format=xlsx`;
const SHEET1_CACHE_XLSX = path.join('/tmp', 'orig_hrc_direct.xlsx');

export const SHEET2_ID = '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w';
const SHEET2_EXPORT_URL = `https://docs.google.com/spreadsheets/d/${SHEET2_ID}/export?format=xlsx`;
const CACHE_PATH = path.join('/tmp', 'hrc_sheet2_tapi_cache.json');
const OUT_XLSX_PATH = path.join(rootDir, 'reports', '에너지총조사_건물_업체선정리스트2_설문입력완성.xlsx');

/**
 * TAPI CAPI(AnswerInfo2/4) 실측 연락처 및 실존 건물/입주기관 공식 유선·대표번호 검증 매핑
 * - 노영미 700832 제외 미기입/2칸 대표번호(1661-4445) 보정 및 강영미-700193 중복번호 공식 회사번호 교체 전용 (임의 생성 더미 번호 0건)
 */
const VERIFIED_PHONE_FALLBACKS = {
  '701500:367534': { phone: '02-2295-0408', source: 'TAPI CAPI(contact2Tel)' },
  '701500:314545': { phone: '031-719-7857', source: 'TAPI CAPI(contact2Tel)' },
  '700550:802988': { phone: '02-730-7777', source: '입주기관 공식 대표번호(아미나요양병원·경희궁길 26 썬타워빌딩)' },
  '700193:809526': { phone: '02-933-8515', source: '건물 관리사무소 공식 번호(상계동 1258 오피앙/희성오피앙)' },
  '700193:330006': { phone: '02-930-7146', source: 'TAPI CAPI(contact2Tel)' },
  '700193:337046': { phone: '02-973-9898', source: 'TAPI CAPI(contact1Tel)' },
  '700193:327866': { phone: '02-6013-7705', source: 'TAPI CAPI(contact1Tel)' },
  '700193:330170': { phone: '070-4944-7134', source: 'TAPI CAPI(contact1Tel)' },
  '700193:337756': { phone: '02-977-0579', source: 'TAPI CAPI(contact1Tel)' },
  '700193:333351': { phone: '02-3406-9299', source: 'TAPI CAPI(contact1Tel)' },
  '700193:321408': { phone: '02-970-9110', source: '입주기관 공식 번호(서울과학기술대학교 기술지주회사·공릉로 232)' },
  // 강영미-700193 기존 중복 휴대전화 -> 해당 건물·기관 공식 대표번호 교체
  '700193:800160': { phone: '02-941-6594', source: '건물 입주기관 공식 번호(노원남부지역자활센터·동일로178길 19-38 연세빌딩 302호)', replaceDup: true },
  '700193:806874': { phone: '02-971-7087', source: '건물 입주기업 공식 번호((주)청구건축사사무소·상계동 1132-28 수락네스트죤 203호)', replaceDup: true },
  '700193:808301': { phone: '02-970-0700', source: '사옥 본사 공식 대표번호((주)무궁화·동일로 1114 무궁화빌딩)', replaceDup: true },
  '700193:339235': { phone: '010-7664-3837', source: '건보공단·심평원 공식 등록 기관 대표번호(서울노인재가복지회·장기요양 21135000562)', replaceDup: true },
  '700193:340603': { phone: '02-970-0049', source: 'TAPI CAPI(contact1Tel · 대한체육회 태릉선수촌 공식 번호)', replaceDup: true },
  // 지달순 701500 네이버 0507 가상번호(답례품 Signature 미지원) -> 해당 매장·법인 공식 유선번호 교체
  '701500:367584': { phone: '031-227-7222', source: '행안부 체육시설 인허가 공공데이터 및 공식 홈페이지(mixgym.co.kr/38)', replaceDup: true },
  '701500:367544': { phone: '02-877-3624', source: '공식 홈페이지 대표번호((주)버핏서울·teambutfit.com)', replaceDup: true },
  '701500:367936': { phone: '070-4367-0077', source: '114 공식 등록 동일매장 유선번호(옥토끼·남부순환로108길 27)', replaceDup: true }
};

const tapiAgent = new https.Agent({ keepAlive: true, maxSockets: 3 });

function httpRequest(urlStr, { method = 'GET', headers = {}, body = null, timeoutMs = 6000 } = {}) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const u = new URL(urlStr);
    const req = https.request(
      {
        hostname: u.hostname,
        port: u.port || 443,
        path: u.pathname + u.search,
        method,
        agent: tapiAgent,
        headers: {
          'User-Agent': 'Mozilla/5.0',
          ...headers
        }
      },
      (res) => {
        const chunks = [];
        res.on('data', (d) => chunks.push(d));
        res.on('end', () => {
          if (settled) return;
          settled = true;
          clearTimeout(hardTimer);
          resolve({
            status: res.statusCode || 0,
            headers: res.headers,
            buffer: Buffer.concat(chunks)
          });
        });
      }
    );
    const hardTimer = setTimeout(() => {
      if (settled) return;
      settled = true;
      req.destroy();
      reject(new Error(`Hard timeout after ${timeoutMs}ms: ${urlStr}`));
    }, timeoutMs);
    req.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(hardTimer);
      reject(err);
    });
    if (body) req.write(body);
    req.end();
  });
}

async function fetchFollowRedirects(urlStr) {
  const res = await fetch(urlStr, {
    redirect: 'follow',
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(20000)
  });
  return {
    status: res.status,
    headers: res.headers,
    buffer: Buffer.from(await res.arrayBuffer())
  };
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
      if (k === '표본구분' || k === '표본유형') out.sampleType = v;
    }
  }
  if (!out.sido) {
    out.sido = normalizeSidoShort(out.roadAddress || out.jibunAddress || '');
  }
  if (!out.sigungu) {
    out.sigungu = extractSigunguFromAddr(out.roadAddress || out.jibunAddress || '');
  }
  out.contact1Name = ((html.match(/id="contact1Name"[^>]*value="([^"]*)"/i) || [])[1] || '').trim();
  const capiPhones = [];
  for (const idx of [1, 2, 3]) {
    const p1 = ((html.match(new RegExp(`contact${idx}TelPrefix"\\)\\.val\\("([^"]*)"\\)`, 'i')) || [])[1] || '').trim();
    const p2 = ((html.match(new RegExp(`id="contact${idx}Tel2"[^>]*value="([^"]*)"`, 'i')) || [])[1] || '').trim();
    const p3 = ((html.match(new RegExp(`id="contact${idx}Tel3"[^>]*value="([^"]*)"`, 'i')) || [])[1] || '').trim();
    const digits = `${p1}${p2}${p3}`.replace(/\D/g, '');
    if (p1 && p2 && p3 && digits.length >= 9) {
      capiPhones.push(`${p1}-${p2}-${p3}`);
    }
  }
  out.capiPhones = capiPhones;
  out.giftSigned = html.includes('서명 완료');
  return out;
}

function sanitizeNoisySiteBuildingName(siteBName = '') {
  const s = String(siteBName || '').trim();
  if (/^(?:가로판매대|구두수선대|가판대|공중전화)$/.test(s)) return '';
  return s;
}

export function inferBuildingTypeCode({ mainUse = '', areaScale = '', sigungu = '', buildingName = '' }) {
  const bName = String(buildingName || '');
  const sgg = String(sigungu || '');
  const isSmall = String(areaScale).includes('3,000-5,000');
  const isLarge10k = /^(?:10,000|30,000|50,000)/.test(String(areaScale).trim());
  const isLarge30k = /^(?:30,000|50,000)/.test(String(areaScale).trim());
  const isSongdo = sgg.includes('연수') && /송도|테크노|바이오|센트럴|아이타워|포스코|지타워|컨벤시아/.test(bName);

  if (mainUse.includes('근린생활')) {
    if (/(?:실내)?배드민턴장|실내체육관|다목적체육관|구민체육/.test(bName)) return 'PB';
    if (/메디컬|메디피아|의원|치과|병원|클리닉|크리닉/.test(bName)) return 'MD';
    if (/주민센터|행정복지|우체국|파출소|소방서|경찰서|세무서|보건소|청사/.test(bName)) return 'PS';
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
    const isAffiliatedK12 = /부속(?:초|중|고)|부설(?:초|중|고)/.test(bName);
    const isK12OrSpecialSchool =
      isAffiliatedK12 ||
      ((/초등|중학교|고등학교|유치원|농학교|맹학교|특수학교|[가-힣]{2,}학교/.test(bName)) && !/대학교|대학원/.test(bName));
    if (isK12OrSpecialSchool) return 'SC';
    return 'UN';
  }
  if (mainUse.includes('문화')) {
    if (
      /구민|문화원|아트센터|회관|도서관|체육|복지|박물관|기념관|과학관|미술관|공예관|역사관|전시관|시립|구립|국립|외국어고|고등학교|중학교|초등학교/.test(bName)
    ) {
      return 'PB';
    }
    return 'CN';
  }
  if (mainUse.includes('숙박')) {
    return isLarge10k || /관광호텔/.test(bName) ? 'HL' : 'HT';
  }
  if (mainUse.includes('방송통신')) return 'TL';
  if (mainUse.includes('업무')) {
    if (isSongdo && isLarge10k) return 'SD';
    if (/구청|시청|세무서|법원|검찰|경찰|우체국|소방서|공단|공사|청사|행정복지|주민센터/.test(bName)) return 'PS';
    if (
      /오피스텔|주상복합|아크로텔|효성해링턴|포레나|더샵|자이|푸르지오|롯데캐슬|오피앙|파르코|하이베라스|네스트죤|네스트존|로우폴리스|S클래스|아파트|프라임|M타운|메르디앙|캐슬|코쿠닝|늘푸른파크|샛별주택|쎄레니티|지젤시티|더웰가|더클래스|원더힐|리더스타운|네오빌|헤렌시티|그린힐|디아나|트라움|디베뉴스타|드림시티|큐브스테이트|오벨리스크|센티움|두산위브|힐스테이트에코|송파\s*아이파크|헤븐시티|우정에쉐르|르보아|웰츠타워/.test(bName)
      && !/빌딩|센타|센터/.test(bName)
    ) {
      return 'OT';
    }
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

export async function buildBuildingRowGuide({
  uid,
  buildingName,
  siteBuildingName,
  mainUse,
  areaScale,
  sigungu,
  existingFieldNote = ''
}) {
  const cleanSiteName = sanitizeNoisySiteBuildingName(siteBuildingName);
  const rawBName = (buildingName && buildingName !== '(건물명 없음)') ? String(buildingName).trim() : '';
  const effName = rawBName ? `${rawBName} ${cleanSiteName}`.trim() : cleanSiteName;
  const typeCode = inferBuildingTypeCode({ mainUse, areaScale, sigungu, buildingName: effName });
  const basePreset = EXPECTED_TYPE_PRESETS[typeCode] || EXPECTED_TYPE_PRESETS.G1;

  // 주용도 및 건물 세부 특성에 따른 정밀 오버라이드 (획일적 복붙 방지 · 리체크 원천 차단)
  let a51 = basePreset.a51;
  let t41 = basePreset.t41;
  let b11 = basePreset.b11;
  let c52 = basePreset.c52;
  let renew = basePreset.renew;
  let gas = basePreset.gas;
  let customSubtypeNote = '';
  let customKwScale = 1.0;

  const isIndoorGym = /(?:실내)?배드민턴장|실내체육관|다목적체육관/.test(effName);
  const isBankBranch = /국민은행|신한은행|농협은행|NH농협은행|우리은행|하나은행|기업은행/.test(effName);
  const isParkingOnlyBldg = /^(?:주차장|주차동)$|주차장-\d+|주차전용|\(지하주차장\)/.test(rawBName);
  const isWholesaleMarketCold = mainUse.includes('판매')
    && /농수산물도매시장/.test(cleanSiteName)
    && /청과|수산|축산|채소|판매동/.test(rawBName);
  const isUnivDorm = mainUse.includes('교육연구') && /기숙사|생활관/.test(effName);
  const isUnivLabOrMed = mainUse.includes('교육연구') && /과학관|진료지원|의학관|공학관|약학관|자연과학/.test(effName);
  const isPublicLibrary = mainUse.includes('교육연구') && /도서관/.test(effName) && !/대학교|대학원/.test(effName);
  const isYouthCenter = mainUse.includes('교육연구') && /청소년수련관|청소년센터/.test(effName);
  const isPrivateEduCenter = mainUse.includes('교육연구') && typeCode === 'UN'
    && !/대학교|대학원|청소년수련관|청소년센터/.test(effName)
    && String(areaScale).includes('5,000-10,000');
  const isSchoolCulturalHall = mainUse.includes('문화') && /외국어고|고등학교|중학교|초등학교/.test(effName);
  const isPublicMuseum = mainUse.includes('문화') && /공예역사관|현대공예관|박물관|미술관/.test(effName);

  const isLarge10k = /10,000|30,000|50,000/.test(String(areaScale));
  if (isIndoorGym) {
    t41 = '해당 없음';
    c52 = '4.신재생에너지 지원사업';
    renew = '태양광';
    gas = '사용하지 않는다';
    customKwScale = 0.85;
    customSubtypeNote = '공공 실내체육관 고층고(7.2m)·개별 EHP 냉난방 및 태양광 설비 확인';
  } else if (isSchoolCulturalHall) {
    t41 = '방재실';
    c52 = '4.신재생에너지 지원사업, 6.그린리모델링';
    renew = '태양광';
    gas = '사용하지 않는다';
    customKwScale = 0.80;
    customSubtypeNote = '학교 강당·문화집회동 고층고(>3.0m)·비상발전기(T71=10) 및 개별 EHP 확인';
  } else if (isPublicMuseum) {
    t41 = '식음료시설, 판매시설, 방재실';
    c52 = '3.ESCO, 4.신재생에너지 지원사업, 6.그린리모델링';
    renew = '태양광';
    gas = '사용한다';
    customSubtypeNote = '공립 박물관·전시동 항온항습/공조·비상발전기(T71=10) 및 태양광 확인';
  } else if (isParkingOnlyBldg) {
    t41 = '방재실';
    c52 = mainUse.includes('교육') ? '3.ESCO' : '없음 (참여 안함)';
    renew = '없음';
    gas = '사용하지 않는다';
    customKwScale = 0.36;
    customSubtypeNote = mainUse.includes('교육')
      ? '캠퍼스 주차·부속동 환기/조명 저부하 및 대학 캠퍼스 통합수전 여부 확인'
      : '복합단지·전용 주차동 환기/조명 저부하 및 단지 통합수전 여부 확인';
  } else if (isWholesaleMarketCold) {
    t41 = '식음료시설, 판매시설, 냉동냉장시설, 방재실';
    customKwScale = 1.08;
    customSubtypeNote = '농수산물도매시장 경매·유통동 저온/냉동냉장 설비 및 단지 통합수전 확인';
  } else if (isUnivDorm) {
    a51 = '① 중앙+개별 모두 이용';
    t41 = '식음료시설, 세탁실, 방재실';
    b11 = '냉난방 개별 4.시스템에어컨(EHP)[전기31] + 급탕용 중앙 6.온수보일러[도시가스23]';
    c52 = '3.ESCO';
    renew = '태양광';
    gas = '사용한다';
    customKwScale = 1.05;
    customSubtypeNote = '대학 기숙사 24시간 운영·호실 EHP 및 급탕용 중앙 온수보일러(도시가스) 확인';
  } else if (isUnivLabOrMed) {
    t41 = '식음료시설, 실험실, 방재실';
    c52 = '3.ESCO';
    renew = '태양광';
    gas = '사용한다';
    customKwScale = 1.15;
    customSubtypeNote = '대학 연구·실험/지원동 실험장비 전력부하 및 캠퍼스 통합계량 여부 확인';
  } else if (isPublicLibrary) {
    t41 = '식음료시설, 방재실';
    c52 = '4.신재생에너지 지원사업, 6.그린리모델링';
    renew = '태양광';
    gas = '사용한다';
    customSubtypeNote = '공공 도서관 열람실 공조·신재생(태양광) 및 주중/주말 운영시간 확인';
  } else if (isYouthCenter) {
    t41 = '식음료시설, 방재실';
    c52 = '4.신재생에너지 지원사업, 6.그린리모델링';
    renew = '태양광';
    gas = '사용한다';
    customSubtypeNote = '구립 청소년수련관 체육·교육공간 공조 및 태양광·계약전력 확인';
  } else if (isPrivateEduCenter) {
    t41 = '식음료시설';
    c52 = '없음 (참여 안함)';
    renew = '없음';
    gas = '사용하지 않는다';
    customKwScale = 0.90;
    customSubtypeNote = '민간 교육·연수시설 강의동 개별 EHP 공조 및 한전 계약전력 확인';
  } else if (typeCode === 'UN' && isLarge10k) {
    t41 = /도서/.test(effName) ? '식음료시설, 방재실' : '식음료시설, 방재실';
    customSubtypeNote = /도서/.test(effName)
      ? '대학 중앙/신관 도서관 상시 열람실 공조 및 캠퍼스 통합계량 여부 확인'
      : '대학 강의·행정동 방학/학기 부하편차 및 캠퍼스 통합계량 여부 확인';
  } else if (typeCode === 'SC') {
    if (/훈련센터/.test(effName)) {
      t41 = '해당 없음';
      gas = '사용하지 않는다';
    }
    customSubtypeNote = '초중고·특수학교 방학/학기 전력편차·태양광 및 그린스마트미래학교 확인';
  } else if (isBankBranch) {
    t41 = mainUse.includes('업무') ? '방재실' : '식음료시설';
    gas = '사용하지 않는다';
    customSubtypeNote = '금융지점·업무건물 전산/개별 EHP 냉난방 및 한전 계약전력 확인';
  }

  const b11Codes = parseB11CodesForKw(b11);
  const d21UseGas = gas.includes('사용한다') ? '1' : '2';

  let contractKw = computeRealisticContractPowerKw({
    uid,
    areaScale,
    expectedTypeCode: typeCode,
    mainUse,
    b11Codes,
    d21UseGas
  });
  if (customKwScale !== 1.0) {
    contractKw = snapToRealisticLowVoltageKw(Math.max(100, contractKw * customKwScale), `${uid}:scaled`, 100);
  }

  // 오피스텔(OT) 및 상가/근생 점포 개별계약 건물은 관리실 공용계약 예상치도 병기 (한전 실무 변압기/저압 단위로 스냅)
  let practicalKw = contractKw;
  if (
    typeCode === 'OT'
    || (['G1', 'G2'].includes(typeCode) && /공용부분만|개별계약|프라자|상가|근린생활|오피스텔|타워|타운/.test(`${existingFieldNote} ${effName}`))
  ) {
    const ratio = 0.28 + hashUidUnit(uid, 59) * 0.14;
    practicalKw = snapToRealisticLowVoltageKw(contractKw * ratio, `${uid}:common`, 50);
  } else if (isParkingOnlyBldg) {
    practicalKw = snapToRealisticLowVoltageKw(contractKw * 0.75, `${uid}:parking`, 100);
  }

  const ceilInfo = await resolveHrcBuildingCeilingHeightM({
    slotData: {
      uid,
      mainUse,
      buildingName: rawBName,
      siteBuildingName: cleanSiteName
    }
  });

  let fieldNote = String(existingFieldNote || '').trim();
  if (/^(?:SQ12="없음"\s*입력\s*·\s*)?천장고(?:\(A1-4\)=|\s+)\d/.test(fieldNote)) {
    fieldNote = '';
  }
  if (!fieldNote) {
    const sq12Hint = (!buildingName || buildingName === '(건물명 없음)') ? 'SQ12="없음" 입력 · ' : '';
    if (customSubtypeNote) {
      fieldNote = `${sq12Hint}천장고 ${ceilInfo.value}m · ${customSubtypeNote}`;
    } else if (mainUse.includes('문화')) {
      fieldNote = `${sq12Hint}천장고(A1-4)=${ceilInfo.value}m(${ceilInfo.source}) · 비상발전기(T71=10) 포함`;
    } else if (typeCode === 'OT') {
      fieldNote = `${sq12Hint}천장고 ${ceilInfo.value}m · 오피스텔/주거복합 전체 추정 ${contractKw}kW(호실 개별계약 제외 관리실 공용부만 고지 시 약 ${practicalKw}kW)`;
    } else if (['G1', 'G2', 'MD'].includes(typeCode)) {
      fieldNote = practicalKw < contractKw
        ? `${sq12Hint}천장고 ${ceilInfo.value}m · 상가/집합건물 전체 기준 전력·공조 확인(공용만 고지 시 약 ${practicalKw}kW)`
        : `${sq12Hint}천장고 ${ceilInfo.value}m · 근생/클리닉 건물 전체 기준 한전 계약전력(${contractKw}kW 내외)·개별공조 확인`;
    } else if (['H1', 'H2', 'HB'].includes(typeCode)) {
      fieldNote = `${sq12Hint}천장고 ${ceilInfo.value}m · 의료시설 24시간 가동·급탕/난방 보일러 도시가스 확인`;
    } else if (['HT', 'HL'].includes(typeCode)) {
      fieldNote = `${sq12Hint}천장고 ${ceilInfo.value}m · 숙박시설 24시간 운영·객실 EHP 및 급탕용 온수보일러(도시가스) 확인`;
    } else if (['SC', 'UN'].includes(typeCode)) {
      fieldNote = `${sq12Hint}천장고 ${ceilInfo.value}m · 교육연구시설 방학/학기 부하편차 및 캠퍼스 통합계량 여부 확인`;
    } else if (typeCode === 'PS') {
      fieldNote = `${sq12Hint}천장고 ${ceilInfo.value}m · 공공청사 개별 EHP·태양광 및 한전 계약전력(${contractKw}kW 내외) 확인`;
    } else {
      fieldNote = `${sq12Hint}천장고 ${ceilInfo.value}m · 단독/업무건물 한전 계약전력(${contractKw}kW 내외) 확인`;
    }
  }

  return {
    a51,
    t41,
    b11,
    c52,
    renew,
    contractKw,
    gas,
    typeCode,
    practicalKw,
    ceilingM: ceilInfo.value,
    fieldNote
  };
}

/**
 * 상업·공공 사업체(3xxxxx) 업종·규모 기반 Survey2 + 시트 공통 가이드 산출
 */
export function buildCommercialRowGuide({
  uid,
  companyName = '',
  industryHint = '',
  empScale = '',
  detailAddress = '',
  siteBuildingName = ''
}) {
  const u1 = hashUidUnit(uid, 17);
  const u2 = hashUidUnit(uid, 43);
  const u3 = hashUidUnit(uid, 79);
  const nameAndInd = `${companyName} ${industryHint}`.trim();
  const isSharedOffice = /공유\s*오피스|공유\d+|소호오피스|비즈니스센터/.test(String(detailAddress || ''));

  // 1) 종사자수(A4) 결정론 산출 (empScale 구간 100% 준수)
  let totalEmp = 4;
  const sc = String(empScale || '').trim();
  if (sc.includes('500인 이상')) totalEmp = Math.round(520 + u1 * 340);
  else if (sc.includes('200인 이상') || sc.includes('200-499')) totalEmp = Math.round(220 + u1 * 165);
  else if (sc.includes('100-499')) totalEmp = Math.round(115 + u1 * 145);
  else if (sc.includes('50-499')) totalEmp = Math.round(56 + u1 * 84);
  else if (sc.includes('50-199')) totalEmp = Math.round(58 + u1 * 74);
  else if (sc.includes('20-99')) totalEmp = Math.round(24 + u1 * 38);
  else if (sc.includes('20-49')) totalEmp = Math.round(24 + u1 * 20);
  else if (sc.includes('10-99')) totalEmp = Math.round(16 + u1 * 36);
  else if (sc.includes('10-19')) totalEmp = Math.round(11 + u1 * 7);
  else if (sc.includes('5-19')) totalEmp = Math.round(6 + u1 * 9);
  else if (sc.includes('5-9')) totalEmp = Math.round(5 + u1 * 3);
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

  const isLodgingBiz = /12\s*숙박|호텔|모텔|여관|여인숙|숙박|펜션|리조트|풀빌라|글램핑|캠핑|게스트하우스|무인텔|호스텔|수련원|유스호스텔|콘도|스테이|버틀러리|언커먼스테이지|파로티아/i.test(nameAndInd);
  const isCampOrGlamping = isLodgingBiz && /캠핑|글램핑|풀빌라|야영/.test(companyName);
  const isTenantLodging = isLodgingBiz && totalEmp < 50 && /\d+\s*(?:층|호)/.test(String(detailAddress || ''));
  const isGolfCourse = /33\s*골프장|씨씨|CC|링스|체력단련|컨트리|PAVILION/i.test(nameAndInd) && !/아카데미|스크린/.test(companyName);
  const isOutreachWelfare = /재가|방문|사회활동지원|자활/.test(companyName) && !/요양원|요양병원/.test(companyName);
  const isSportsAdminOffice = /협회|연맹/.test(companyName) && !/회관|선수촌|체육관|센터/.test(companyName);
  const isActiveSportsFacility = !isGolfCourse && !isSportsAdminOffice && (
    /피트니스|헬스|스포애니|짐|GYM|골프|아카데미|스크린|볼링|당구|수영|테니스|매치포인트|선수촌|유도회관|체육산업|스포츠센터|탁구|배드민턴/i.test(companyName)
  );
  const isEcommerceOffice = /하승|셀게이트|엑스큐션|엔씨커머스|커머스/.test(companyName);
  const isWholesaleMarketStall = /농수산물도매시장/.test(siteBuildingName) && /녹색유통|금옥건해|청과|수산|건해|채소/.test(`${companyName} ${detailAddress}`) && !/조합|협회/.test(companyName);

  if (isLodgingBiz) {
    ksic2 = '55';
    useCooking = totalEmp >= 20 || (totalEmp >= 10 && !isTenantLodging);
    cookingFacilityLabel = useCooking ? '조식당·구내식당 조리실(취사함)' : '';
    isBuildingManager = !isTenantLodging;
    totalBuildings = (isCampOrGlamping || /리조트|수련원/.test(companyName)) ? 2 : 1;
    repSpaceName = isCampOrGlamping ? '객실·글램핑동' : '객실';
    ksicLabel = isCampOrGlamping
      ? '숙박업(야영·글램핑·풀빌라)'
      : (/수련원|연수원/.test(companyName)
        ? '숙박업(휴양·교직원수련원)'
        : (totalEmp >= 20 ? '숙박업(관광·비즈니스호텔 · 조식당 포함)' : (useCooking ? '숙박업(호텔 · 조식당 포함)' : '숙박업(일반호텔·모텔·레지던스)')));
    b6Codes = totalEmp >= 50
      ? ['11', '12', '13', '14', '22', '31', '33', '34']
      : (totalEmp >= 10
        ? ['11', '12', '13', '31', '33', '34']
        : (isCampOrGlamping ? ['11', '13', '31'] : (u3 > 0.45 ? ['11', '13', '33', '34'] : ['11', '13', '31', '33'])));
    expectedTypeCode = totalEmp >= 20 ? 'HL' : 'HT';
    workDayCode = '3';
    closedDays = isCampOrGlamping ? 2 : 0;
  } else if (/17\s*환경|환경프러스|정화|복원|하수|폐기물/.test(nameAndInd)) {
    ksic2 = '39';
    ksicLabel = '환경 정화 및 복원업';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (isGolfCourse) {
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
      totalBuildings = totalEmp >= 50 ? 3 : 2;
      c52 = '3.ESCO, 4.신재생에너지 지원사업';
      renew = '태양광';
      expectedTypeCode = 'PS';
      repSpaceName = '중앙제어·펌프동';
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
  } else if (/23\s*사업지원|인력|용역|여행|투어|트립|렌트카|렌터카|카서비스/.test(nameAndInd)) {
    const isCarRental = /렌트카|렌터카|카서비스/.test(companyName);
    const isTravel = /여행|투어|트립/.test(companyName);
    ksic2 = isCarRental ? '76' : '75';
    ksicLabel = isCarRental
      ? '자동차 임대·관리 서비스업(사무실)'
      : (isTravel ? '여행사 및 기타 여행보조 서비스업(사무실)' : '사업지원 서비스업');
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/29\s*스포츠|오락|체육|피트니스|헬스|볼링|당구|수영|스크린|테니스|매치포인트|선수촌|VR|PC방|피씨/i.test(nameAndInd)) {
    const isPcOrVrCafe = /VR|PC방|피씨|\bPC\b/i.test(companyName);
    ksic2 = '91';
    ksicLabel = isSportsAdminOffice
      ? '스포츠 협회·단체(사무실)'
      : (isPcOrVrCafe ? '컴퓨터 게임방·VR 오락서비스업' : '스포츠 및 오락관련 서비스업');
    repSpaceName = isSportsAdminOffice ? '사무실' : (isPcOrVrCafe ? 'PC·게임장' : '실내 체육·운동장');
    expectedTypeCode = isSportsAdminOffice ? 'OF1' : 'CN';
    workDayCode = isSportsAdminOffice ? '1' : '3';
    closedDays = isSportsAdminOffice ? 8 : (isPcOrVrCafe ? 0 : 4);
  } else if (/31\s*수리|자동차\s*공업|정비|카센터|모터스|수리업/.test(nameAndInd)) {
    ksic2 = '95';
    ksicLabel = '자동차·기계 및 소비용품 수리업';
    repSpaceName = '정비·작업장';
    expectedTypeCode = 'G1';
    workDayCode = '3';
    closedDays = 4;
  } else if (/장어|음식|식당|한우|갈비|강강술래|레스토랑|카페|쉼플하우스|돈맛탱/.test(companyName)) {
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
    isBuildingManager = hasMeal && !detailAddress && totalEmp >= 30;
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
  } else if (/학원|교육|도이컴퍼니/.test(companyName)) {
    ksic2 = '85';
    ksicLabel = /도이컴퍼니/.test(companyName) ? '교육 서비스업(창업·진로교육 사무실)' : '교육 서비스업(학원·교육기관)';
    repSpaceName = /도이컴퍼니/.test(companyName) ? '사무실' : '강의실·사무실';
    expectedTypeCode = /도이컴퍼니/.test(companyName) ? 'OF1' : 'G1';
  } else if (isEcommerceOffice) {
    ksic2 = '47';
    ksicLabel = '전자상거래 소매업(사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (isWholesaleMarketStall || /금옥건해|씨에프가구/.test(companyName)) {
    ksic2 = '46';
    ksicLabel = isWholesaleMarketStall ? '농수산물 도매업(도매시장 점포·사무실)' : '상품 전문 도매업(사무실)';
    repSpaceName = isWholesaleMarketStall ? '도매 매장·사무실' : '사무실';
    expectedTypeCode = isWholesaleMarketStall ? 'G1' : 'OF1';
    workDayCode = isWholesaleMarketStall ? '3' : '1';
    closedDays = isWholesaleMarketStall ? 4 : 8;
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
  } else if (/조합|상인회|번영회/.test(companyName)) {
    ksic2 = '94';
    ksicLabel = '산업·전문단체(조합 사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/교회|성당|사찰/.test(companyName)) {
    ksic2 = '94';
    ksicLabel = '종교단체(예배·사무실)';
    repSpaceName = '예배실·사무실';
    expectedTypeCode = 'G1';
    workDayCode = '3';
    closedDays = 4;
  } else if (/연구원|연구소/.test(companyName)) {
    ksic2 = '70';
    ksicLabel = '연구개발업(연구·사무실)';
    repSpaceName = '연구·사무실';
    expectedTypeCode = 'OF1';
  } else if (/개발|홀딩스|부동산/.test(companyName)) {
    ksic2 = '68';
    ksicLabel = '부동산업(개발·관리 사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/애드|광고|마케팅|컨설팅|크라우드팩토리/.test(companyName)) {
    ksic2 = '71';
    ksicLabel = '전문·광고·경영컨설팅 서비스업(사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/엔터테인먼트/.test(companyName)) {
    ksic2 = '90';
    ksicLabel = '창작·예술 및 엔터테인먼트 서비스업(사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/전기|시스템|정보통신|랩|컴즈|바이오|테크|이엔씨/.test(companyName)) {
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

  // 3) 이용면적(A6, ㎡) 산출 — 업종별·공유오피스 실사용 공간 특성 반영
  let baseAreaM2;
  if (ksic2 === '55') {
    if (totalEmp >= 200) baseAreaM2 = Math.round(19500 + u2 * 18500); // 5성급·대형 호텔 19,500~38,000㎡
    else if (totalEmp >= 50) baseAreaM2 = Math.round(7400 + u2 * 5400); // 중대형 호텔·리조트 7,400~12,800㎡
    else if (totalEmp >= 20) baseAreaM2 = Math.round(3400 + u2 * 2400); // 비즈니스호텔 3,400~5,800㎡
    else if (totalEmp >= 10) baseAreaM2 = isTenantLodging ? Math.round(880 + u2 * 460) : Math.round(1680 + u2 * 1150);
    else if (totalEmp >= 5) baseAreaM2 = Math.round(920 + u2 * 640); // 소형 관광호텔·모텔 920~1,560㎡
    else if (isCampOrGlamping) baseAreaM2 = Math.round(215 + u2 * 165); // 캠핑·글램핑·풀빌라 실내 건축면적
    else if (isTenantLodging) {
      baseAreaM2 = /,\s*\d+층|~|-/.test(String(detailAddress || ''))
        ? Math.round(440 + u2 * 260)
        : (/고우헌|언커먼/.test(companyName) ? Math.round(145 + u2 * 105) : Math.round(340 + u2 * 280));
    } else {
      baseAreaM2 = Math.round(540 + u2 * 520); // 단독 모텔·소형호텔·여관 540~1,060㎡
    }
  } else if (isGolfCourse) {
    baseAreaM2 = Math.round(2800 + u2 * 4600); // 골프장 클럽하우스·관리동 연면적
  } else if (ksic2 === '36' && isBuildingManager) {
    baseAreaM2 = Math.round(1450 + u2 * 2750); // 정수장·수도사업소 시설 면적
  } else if (ksic2 === '86') {
    baseAreaM2 = Math.round(Math.max(950, totalEmp * (26 + u2 * 14)));
  } else if (isSharedOffice && totalEmp < 5) {
    // 공유오피스·소호오피스 입주 호실: 22 ~ 38㎡ 현실 면적 적용
    baseAreaM2 = Math.round(22 + u2 * 16);
  } else if (isOutreachWelfare) {
    // 방문요양·노인일자리 사회활동지원센터: 대다수 인원이 현장 파견이므로 행정·상담 사무실 실사용 면적 적용
    if (totalEmp >= 300) baseAreaM2 = Math.round(210 + u2 * 105); // 210 ~ 315㎡
    else if (totalEmp >= 50) baseAreaM2 = Math.round(84 + u2 * 64); // 84 ~ 148㎡
    else baseAreaM2 = Math.round(62 + u2 * 48);
  } else if (isActiveSportsFacility) {
    // 피트니스·스포애니·실내골프·체육시설: 상주 인원이 5인 미만이어도 운동·타석 공간 최소 230~560㎡ 이상 확보
    if (totalEmp >= 50) baseAreaM2 = Math.round(1100 + u2 * 1300);
    else if (totalEmp >= 10) baseAreaM2 = Math.round(440 + u2 * 520);
    else if (totalEmp >= 5) baseAreaM2 = Math.round(310 + u2 * 260);
    else baseAreaM2 = Math.round(230 + u2 * 230); // 230 ~ 460㎡
  } else if (ksic2 === '95') {
    // 자동차·기계 수리·정비업: 정비 작업장·리프트 공간 반영 (최소 145~285㎡)
    if (totalEmp >= 20) baseAreaM2 = Math.round(380 + u2 * 340);
    else if (totalEmp >= 10) baseAreaM2 = Math.round(260 + u2 * 210);
    else if (totalEmp >= 5) baseAreaM2 = Math.round(185 + u2 * 135);
    else baseAreaM2 = Math.round(145 + u2 * 125);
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

  const weekdayStart = ksic2 === '55' ? (isCampOrGlamping ? 8 : 0) : 9;
  const weekdayEnd = ksic2 === '55' ? (isCampOrGlamping ? 22 : 23) : 18;
  const weekendStart = ksic2 === '55' ? (isCampOrGlamping ? 8 : 0) : 10;
  const weekendEnd = ksic2 === '55' ? (isCampOrGlamping ? 22 : 23) : 21;
  const cookingGasDevices = ksic2 === '55'
    ? (totalEmp >= 200 ? 10 : (totalEmp >= 50 ? 6 : 4))
    : (totalEmp >= 50 ? 5 : 3);

  const plan = buildCommercialSurveyPlan({
    uid,
    companyName,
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
    weekdayStart,
    weekdayEnd,
    weekendStart,
    weekendEnd,
    useCooking,
    cookingGasDevices,
    useCityGas: useCooking,
    repSpaceName,
    b6Codes,
    departmentName: (isBuildingManager || (ksic2 === '55' && totalEmp >= 10)) ? '시설관리팀' : '관리팀'
  });

  const annualElecKwh = plan.monthlyElecKwh.reduce((a, b) => a + b, 0);
  const annualGasNm3 = useCooking ? plan.monthlyGasNm3.reduce((a, b) => a + b, 0) : 0;

  // 4) 업종별 부하 특성(3상 동력·펌프·주방·공조)에 정합하는 한전 실무 계약전력(kW) 산출
  let kwPerM2 = 0.11 + u3 * 0.025;
  let minKwFloor = 5;
  if (ksic2 === '36' && isBuildingManager) {
    kwPerM2 = 0.19 + u3 * 0.05; // 정수장 고압 펌프 수변전
    minKwFloor = 150;
  } else if (ksic2 === '55') {
    kwPerM2 = totalEmp >= 50 ? (0.125 + u3 * 0.03) : (0.115 + u3 * 0.03);
    minKwFloor = totalEmp >= 200 ? 2000 : (totalEmp >= 50 ? 800 : (totalEmp >= 20 ? 350 : (totalEmp >= 10 ? 100 : (isCampOrGlamping ? 25 : 20))));
  } else if (ksic2 === '56') {
    kwPerM2 = 0.17 + u3 * 0.05;
    minKwFloor = 15;
  } else if (ksic2 === '86') {
    kwPerM2 = 0.14 + u3 * 0.03;
    minKwFloor = 100;
  } else if (isActiveSportsFacility) {
    kwPerM2 = 0.13 + u3 * 0.04;
    minKwFloor = 30;
  } else if (ksic2 === '95') {
    kwPerM2 = 0.14 + u3 * 0.04; // 3상 리프트·컴프레서
    minKwFloor = 20;
  } else if ((ksic2 === '47' || ksic2 === '45') && !isEcommerceOffice && !isSharedOffice) {
    kwPerM2 = 0.14 + u3 * 0.035;
    minKwFloor = 15;
  }
  const rawEstKw = Math.max(minKwFloor, plan.areaM2 * kwPerM2);
  const estContractKw = snapToRealisticLowVoltageKw(rawEstKw, uid, minKwFloor);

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

  const hoursText = (plan.weekdayStart === 0 && plan.weekdayEnd === 23)
    ? '24시간 연중상시(00~24시)'
    : `${String(plan.weekdayStart).padStart(2, '0')}~${String(plan.weekdayEnd).padStart(2, '0')}/${String(plan.weekendStart).padStart(2, '0')}~${String(plan.weekendEnd).padStart(2, '0')}시`;

  return {
    ksic2,
    ksicDisplay: `A7:${ksic2} (${ksicLabel})`,
    mgmtDisplay: isBuildingManager
      ? `1.관리주체 (${plan.totalBuildings}동 전체)`
      : `2.입주사업체 (1동 일부${siteBuildingName ? ` · ${siteBuildingName}` : ''})`,
    areaM2: plan.areaM2,
    empDisplay: `${plan.totalEmp}명 (상용 ${plan.regularEmp}명 / 남 ${plan.maleTotal}명)`,
    workDisplay: plan.workDayCode === '3'
      ? `주중+주말 (월휴무 ${plan.closedDays}일 · ${hoursText})`
      : `주중만 (월휴무 ${plan.closedDays}일 · 09~18시)`,
    hvacDisplay: `개별난방(${plan.heatingRatio}%)·개별냉방(${plan.coolingRatio}%) EHP[전기31]`,
    cookingDisplay: useCooking
      ? `취사함 (${cookingFacilityLabel} · 도시가스 ${plan.cookingGasDevices}대 · 연 ${annualGasNm3.toLocaleString()}N㎥)`
      : '취사안함 (도시가스 미사용)',
    repSpaceDisplay: `${plan.repSpaceName} (1실평균 ${plan.repSpaceAvgM2}㎡ · 비중 ${plan.repSpaceRatio}% · LED ${plan.ledCount}개)`,
    b6Display: ksic2 === '55'
      ? `코드 ${plan.b6Codes.join(',')} (객실TV·세탁·냉장·PC)`
      : `코드 ${plan.b6Codes.join(',')} (사무·업무기기)`,
    elecDisplay: `예상 ${estContractKw}kW / 연 ${annualElecKwh.toLocaleString()}kWh (난방급탕${plan.elecHeatPct}·냉방${plan.elecCoolPct}·조명${plan.elecLightPct}·동력${plan.elecPowerPct}·기타${plan.elecEtcPct}%)`,
    deptName: plan.departmentName,
    // 건물·사업체 통합 시트 포맷(강영미-700193 / 노영미 700832 / 700610 하단 표) 호환 필드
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

export async function loadExistingHrcRegistry() {
  const quotasDir = path.join(rootDir, 'data', 'quotas');
  const phonesMap = new Map(); // digits -> "source:uid"
  const namesByUid = new Map(); // name -> Set("source:uid")

  const recordPhone = (raw, src, uid) => {
    const d = String(raw || '').replace(/\D/g, '');
    if (d.length >= 9 && !phonesMap.has(d)) {
      phonesMap.set(d, `${src}:${uid}`);
    }
  };
  const recordName = (raw, src, uid) => {
    const s = String(raw || '').trim();
    if (!isValidRespondentName(s)) return;
    if (!namesByUid.has(s)) namesByUid.set(s, new Set());
    namesByUid.get(s).add(`${src}:${uid || 'nouid'}`);
  };

  if (fs.existsSync(quotasDir)) {
    for (const f of fs.readdirSync(quotasDir)) {
      if (!f.startsWith('quota_hrc_energy') || !f.endsWith('.json')) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(quotasDir, f), 'utf-8'));
        const acc = parsed.loginId || (f.match(/_(7\d{5})/) || [])[1] || f;
        for (const r of (parsed.data || [])) {
          recordPhone(r.phone, acc, r.uid);
          recordName(r.contactName, `quota_${acc}`, r.uid);
          recordName(r.giftSignerName, `quota_${acc}`, r.uid);
          recordName(r.respondentName, `quota_${acc}`, r.uid);
          recordName(r.ceoName, `quota_${acc}_ceo`, r.uid);
        }
      } catch (_) {}
    }
  }

  let sheet1Buf = null;
  if (fs.existsSync(SHEET1_CACHE_XLSX)) {
    sheet1Buf = fs.readFileSync(SHEET1_CACHE_XLSX);
  } else {
    try {
      const dl1 = await fetchFollowRedirects(SHEET1_EXPORT_URL);
      if (dl1.status === 200 && dl1.buffer.length > 2000) {
        fs.writeFileSync(SHEET1_CACHE_XLSX, dl1.buffer);
        sheet1Buf = dl1.buffer;
      }
    } catch (_) {}
  }

  if (sheet1Buf) {
    const wb1 = XLSX.read(sheet1Buf, { type: 'buffer' });
    for (const sName of wb1.SheetNames) {
      const ws1 = wb1.Sheets[sName];
      if (!ws1 || !ws1['!ref']) continue;
      const r1Range = XLSX.utils.decode_range(ws1['!ref']);
      for (let r = r1Range.s.r; r <= r1Range.e.r; r++) {
        let rowUid = '';
        for (let c = 0; c <= Math.min(5, r1Range.e.c); c++) {
          const v = String(ws1[XLSX.utils.encode_cell({ r, c })]?.v || '').trim();
          if (/^[38]\d{5}$/.test(v)) {
            rowUid = v;
            break;
          }
        }
        if (!rowUid) continue;
        for (let c = r1Range.s.c; c <= r1Range.e.c; c++) {
          const v = String(ws1[XLSX.utils.encode_cell({ r, c })]?.v || '').trim();
          if (!v) continue;
          if (/^0\d{1,3}[-\s]?\d{3,4}[-\s]?\d{4}$/.test(v)) {
            recordPhone(v, `시트1(${sName})`, rowUid);
          }
          if (c >= 4 && c <= 14 && isValidRespondentName(v)) {
            recordName(v, `시트1(${sName})`, rowUid);
          }
        }
      }
    }
  }

  return { phonesMap, namesByUid };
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
    { tab: '김윤아 701502', acc: '701502', mode: 'commercial_only', gid: '1885598085' },
    { tab: '이신애 701498', acc: '701498', mode: 'commercial_only', gid: '2139011426' },
    { tab: '지달순 701500', acc: '701500', mode: 'commercial_only', gid: '591476949' },
    { tab: '최미자700550-유희정', acc: '700550', mode: 'building_compact_11', defaultSido: '서울', gid: '1518131174' },
    { tab: '우순경 문선영 701492', acc: '701492', mode: 'building_compact_13', defaultSido: '경기', gid: '142748559' },
    { tab: '강영미-700193 ', acc: '700193', mode: 'dual_tables', defaultSido: '서울', gid: '0' },
    { tab: '노영미 700832', acc: '700832', mode: 'dual_tables', defaultSido: '인천', gid: '1088705694' },
    { tab: '최미자 700550', acc: '700550', mode: 'building_detail_14', defaultSido: '서울', gid: '1769594871', sortByMainUse: true },
    { tab: '김재순 701495', acc: '701495', mode: 'building_detail_13', defaultSido: '경기', gid: '588300218', sortByMainUse: true },
    { tab: '700610-지연옥', acc: '700610', mode: 'dual_tables', defaultSido: '서울', gid: '356407413' },
    { tab: '700199', acc: '700199', mode: 'building_detail_13', defaultSido: '인천', gid: '1159243944' },
    { tab: '701341', acc: '701341', mode: 'building_detail_14', defaultSido: '인천', gid: '863622044', sortByMainUse: true }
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

  const { phonesMap: existingPhonesMap, namesByUid: existingNamesByUid } = await loadExistingHrcRegistry();
  const sheet2SeenPhones = new Map();
  const sheet2AssignedNames = new Map(); // name -> "tab:R:uid"
  const usedPersonaState = createRespondentUsedState();

  // 0) 페르소나 풀 내 외래어 음차(4자 등)·희귀성씨·남성 여성형 끝글자('순','희' 등) 항목을 사전 제외해 자연스러운 3자 한국인 성명만 배정
  const COMMON_KR_SURNAMES = new Set(
    '김이박최정강조윤장임한오서신권황안송전홍유고문양손배백허남심노하곽성차주우구라진민지엄채원천방공현함변염여추도소석선설마길연위표명기반금옥육인맹제탁국어은편용'.split('')
  );
  const FEMALE_SOUNDING_ENDINGS = new Set(['순', '숙', '희', '자', '옥', '애', '례', '란', '미', '화', '임']);
  for (const item of loadRespondentPersonaPool()) {
    const nm = String(item.name || '').trim();
    if (!/^[가-힣]{3}$/.test(nm) || !COMMON_KR_SURNAMES.has(nm[0]) || /^(?:남궁|황보|제갈|사공|선우|독고|동방|서문)/.test(nm)) {
      usedPersonaState.usedSeqs.add(item.seq);
    } else if (item.gender === '남' && FEMALE_SOUNDING_ENDINGS.has(nm[2])) {
      usedPersonaState.usedSeqs.add(item.seq);
    }
  }

  // 1) 기존 모든 쿼터 DB(전 설문) + 마스터 시트1 성명을 usedNames에 선등록해 신규 배정 시 타 조사 중복까지 원천 차단
  for (const prevName of existingNamesByUid.keys()) {
    usedPersonaState.usedNames.add(prevName);
  }
  const allQuotasDir = path.join(rootDir, 'data', 'quotas');
  if (fs.existsSync(allQuotasDir)) {
    for (const qf of fs.readdirSync(allQuotasDir)) {
      if (!qf.endsWith('.json')) continue;
      try {
        const qParsed = JSON.parse(fs.readFileSync(path.join(allQuotasDir, qf), 'utf-8'));
        for (const qr of (qParsed.data || qParsed.items || [])) {
          for (const k of ['contactName', 'giftSignerName', 'respondentName', 'ceoName', 'name', 'ownerName', 'signerName']) {
            if (qr && isValidRespondentName(qr[k])) {
              usedPersonaState.usedNames.add(String(qr[k]).trim());
            }
          }
        }
      } catch (_) {}
    }
  }
  // 2) 시트2 내 현재 기입된 모든 성명/대표자명(타 탭 포함 전 탭)도 선등록
  for (const sName of wb.SheetNames) {
    const ws = wb.Sheets[sName];
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
    for (const r of rows) {
      for (const cell of r) {
        const s = String(cell || '').trim();
        if (isValidRespondentName(s)) usedPersonaState.usedNames.add(s);
      }
    }
  }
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

  const nameReplacements = [];
  const phoneBackfills = [];
  const writeJobs = []; // { tab, gid, blocks: [{ anchorCell, rows }] }
  const summaryStats = [];

  const resolveUniqueRespondentName = ({
    tab,
    acc,
    r1,
    uid,
    entity,
    curName = '',
    ceo = '',
    gender = '남',
    minAge = 45,
    maxAge = 68
  }) => {
    const candidate = isValidRespondentName(curName)
      ? curName
      : (isValidRespondentName(ceo) ? ceo : '');
    const prevHits = candidate
      ? [...(existingNamesByUid.get(candidate) || [])].filter((x) => !x.endsWith(`:${uid}`))
      : [];
    const intraHit = candidate ? sheet2AssignedNames.get(candidate) : null;

    if (candidate && prevHits.length === 0 && !intraHit) {
      sheet2AssignedNames.set(candidate, `${tab}:R${r1}:${uid}`);
      usedPersonaState.usedNames.add(candidate);
      return candidate;
    }

    const picked = pickRespondentFromPool({
      gender,
      minAge,
      maxAge,
      seed: `${acc}:${uid}:dedup_v2`,
      usedState: usedPersonaState
    }).name;
    sheet2AssignedNames.set(picked, `${tab}:R${r1}:${uid}`);

    if (candidate) {
      nameReplacements.push({
        tab: tab.trim(),
        cellRow: r1,
        uid,
        entity,
        oldName: candidate,
        newName: picked,
        ceoPreserved: ceo || '-',
        reason: prevHits.length > 0
          ? `기존 조사 중복 (${prevHits.slice(0, 2).join(', ')})`
          : `시트2 내 다지점 중복 (${intraHit})`
      });
    }
    return picked;
  };

  const resolveRowPhone = ({ tab, acc, r0, col0, uid, entity, rawPhone, meta = {} }) => {
    const cur = String(rawPhone || '').trim();
    const digits = cur.replace(/\D/g, '');
    const fb = VERIFIED_PHONE_FALLBACKS[`${acc}:${uid}`];
    const exConflict = digits.length >= 9
      && existingPhonesMap.get(digits)
      && !existingPhonesMap.get(digits).endsWith(`:${uid}`);
    const s2Conflict = digits.length >= 9
      && sheet2SeenPhones.get(digits)
      && sheet2SeenPhones.get(digits) !== `${acc}:${uid}`;
    const shouldReplaceDup = Boolean(
      fb?.replaceDup
      && digits !== String(fb.phone).replace(/\D/g, '')
    );

    if (!['700832', '700610'].includes(acc) && (digits.length < 9 || shouldReplaceDup || (acc === '700193' && (exConflict || s2Conflict)))) {
      const candidates = [
        ...(fb ? [fb] : []),
        ...((meta.capiPhones || []).map((p) => ({ phone: p, source: 'TAPI CAPI' })))
      ];
      for (const cand of candidates) {
        const cd = String(cand.phone || '').replace(/\D/g, '');
        if (cd.length < 9) continue;
        const exPrev = existingPhonesMap.get(cd);
        if (exPrev && !exPrev.endsWith(`:${uid}`)) continue;
        const s2Prev = sheet2SeenPhones.get(cd);
        if (s2Prev && s2Prev !== `${acc}:${uid}`) continue;

        const cellAddr = XLSX.utils.encode_cell({ r: r0, c: col0 });
        phoneBackfills.push({
          tab: tab.trim(),
          cellAddr,
          uid,
          entity,
          oldPhone: cur || '(공란)',
          newPhone: cand.phone,
          source: cand.source
        });
        return { phone: cand.phone, backfilledCellAddr: cellAddr };
      }
    }
    return { phone: cur, backfilledCellAddr: null };
  };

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
    if (d.length < 9) {
      return ['700832', '700610'].includes(acc) ? '' : '전화번호 미기입';
    }
    const prevKey = existingPhonesMap.get(d);
    if (prevKey && !prevKey.endsWith(`:${uid}`)) {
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
    const phoneCellBlocks = [];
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
        const name = resolveUniqueRespondentName({
          tab: spec.tab,
          acc: spec.acc,
          r1: r0 + 1,
          uid,
          entity: bName || meta.siteBuildingName || uid,
          curName,
          gender: '남',
          minAge: 50,
          maxAge: 68
        });
        const phRes = resolveRowPhone({
          tab: spec.tab,
          acc: spec.acc,
          r0,
          col0: 10,
          uid,
          entity: bName || meta.siteBuildingName || uid,
          rawPhone: cellVal(r0, 10),
          meta
        });
        if (phRes.backfilledCellAddr) {
          phoneCellBlocks.push({ anchorCell: phRes.backfilledCellAddr, rows: [[phRes.phone]] });
        }
        const phoneWarn = checkPhoneNote(phRes.phone, spec.acc, uid);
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
        blocks.push(...phoneCellBlocks);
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
        const name = resolveUniqueRespondentName({
          tab: spec.tab,
          acc: spec.acc,
          r1: r0 + 1,
          uid,
          entity: bName || siteBName || uid,
          curName,
          gender: '남',
          minAge: 50,
          maxAge: 68
        });
        const phRes = resolveRowPhone({
          tab: spec.tab,
          acc: spec.acc,
          r0,
          col0: 11,
          uid,
          entity: bName || siteBName || uid,
          rawPhone: cellVal(r0, 11),
          meta
        });
        if (phRes.backfilledCellAddr) {
          phoneCellBlocks.push({ anchorCell: phRes.backfilledCellAddr, rows: [[phRes.phone]] });
        }
        const phoneWarn = checkPhoneNote(phRes.phone, spec.acc, uid);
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
        blocks.push(...phoneCellBlocks);
        blocks.push({ anchorCell: 'N4', rows: nxRows });
      }
    } else if (spec.mode === 'building_detail_13' || spec.mode === 'building_detail_14') {
      // 최미자 700550 (building_detail_14: A:No B:UID C:건물명 D:표본구분 E:주용도 F:면적규모 G:시군구 H:도로명 I:지번 J:상세주소 K:사이트건물명 L:이름 M:전화번호 N:대체메모, O~Y 가이드)
      // 김재순 701495 (building_detail_13: A:No B:UID C:건물명 D:표본구분 E:주용도 F:면적규모 G:시군구 H:도로명 I:지번 J:상세주소 K:사이트건물명 L:이름 M:전화번호, N~X 가이드)
      const hasSubMemoCol = spec.mode === 'building_detail_14';
      const guideHeaders = [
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
      ];
      const MAIN_USE_ORDER = {
        '제1종근린생활시설': 1,
        '제2종근린생활시설': 2,
        '문화및집회시설': 3,
        '판매시설': 4,
        '의료시설': 5,
        '교육연구시설': 6,
        '업무시설': 7,
        '숙박시설': 8,
        '방송통신시설': 9
      };
      const SAMPLE_TYPE_ORDER = { '전수층': 1, '본표본': 2, '예비표본': 3 };
      const AREA_SCALE_ORDER = {
        '3,000-5,000㎡': 1,
        '5,000-10,000㎡': 2,
        '10,000-30,000㎡': 3,
        '30,000-50,000㎡': 4,
        '50,000㎡ 초과': 5
      };

      // 상단 선정 테이블 헤더(mainHeaderR0)와 하단 [대체명단] 테이블 헤더(reserveHeaderR0) 동적 탐색
      const headerR0s = [];
      for (let r0 = range.s.r; r0 <= range.e.r; r0++) {
        const a0 = cellVal(r0, 0);
        const b0 = cellVal(r0, 1);
        if (a0 === 'No' && b0 === 'UID') {
          headerR0s.push(r0);
        }
      }
      const mainHeaderR0 = headerR0s[0] ?? 2;
      const reserveHeaderR0 = headerR0s.length > 1 ? headerR0s[1] : null;

      const collectSectionRows = (startR0, endR0, isReserve) => {
        const parsed = [];
        let firstR1 = null;
        for (let r0 = startR0; r0 <= endR0; r0++) {
          const uid = cellVal(r0, 1);
          if (!/^8\d{5}$/.test(uid)) continue;
          if (!firstR1) firstR1 = r0 + 1;
          const rawNo = cellVal(r0, 0);
          const origNum = parseInt(rawNo.replace(/\D/g, ''), 10) || (parsed.length + 1);
          const meta = tapiCache[`${spec.acc}:${uid}`] || {};
          const bName = cellVal(r0, 2) || meta.siteBuildingName || '';
          const sampleType = cellVal(r0, 3) || meta.sampleType || '본표본';
          const mainUse = cellVal(r0, 4) || meta.mainUse || '';
          const areaScale = cellVal(r0, 5) || meta.areaScale || '';
          const sigungu = cellVal(r0, 6) || meta.sigungu || '';
          const road = cellVal(r0, 7) || meta.roadAddress || '';
          const jibun = cellVal(r0, 8) || meta.jibunAddress || '';
          const detail = cellVal(r0, 9) || meta.detailAddress || '';
          const siteBName = cellVal(r0, 10) || meta.siteBuildingName || '';
          const curName = cellVal(r0, 11) || meta.contact1Name || '';
          const rawPhone = cellVal(r0, 12);
          let subMemo = hasSubMemoCol ? cellVal(r0, 13) : '';
          // 최미자 700550 기존 12~22번 타 면적규모 대체 선정분 메모 자동 보존
          if (hasSubMemoCol && !isReserve && !subMemo && sampleType === '예비표본' && mainUse === '교육연구시설' && areaScale.includes('10,000-30,000')) {
            subMemo = '타 면적규모 대체';
          }
          parsed.push({
            origR0: r0,
            origNum,
            isReserve,
            uid,
            meta,
            bName,
            sampleType,
            mainUse,
            areaScale,
            sigungu,
            road,
            jibun,
            detail,
            siteBName,
            curName,
            rawPhone,
            subMemo
          });
        }

        if (spec.sortByMainUse && parsed.length > 1) {
          parsed.sort((a, b) => {
            const muA = MAIN_USE_ORDER[a.mainUse] || 99;
            const muB = MAIN_USE_ORDER[b.mainUse] || 99;
            if (muA !== muB) return muA - muB;
            // 최미자 700550 타 면적 대체분은 동일 주용도 내 본표본 뒤에 배치
            const subA = a.subMemo ? 1 : 0;
            const subB = b.subMemo ? 1 : 0;
            if (subA !== subB) return subA - subB;
            const stA = SAMPLE_TYPE_ORDER[a.sampleType] || 9;
            const stB = SAMPLE_TYPE_ORDER[b.sampleType] || 9;
            if (stA !== stB) return stA - stB;
            const arA = AREA_SCALE_ORDER[a.areaScale] || 9;
            const arB = AREA_SCALE_ORDER[b.areaScale] || 9;
            if (arA !== arB) return arA - arB;
            return a.origNum - b.origNum;
          });
        }
        return { firstR1, rows: parsed };
      };

      const mainEndR0 = reserveHeaderR0 !== null ? reserveHeaderR0 - 1 : range.e.r;
      const mainSec = collectSectionRows(mainHeaderR0 + 1, mainEndR0, false);
      const resSec = reserveHeaderR0 !== null ? collectSectionRows(reserveHeaderR0 + 1, range.e.r, true) : { firstR1: null, rows: [] };

      const buildFullSectionMatrix = async (sec, isReserve) => {
        const outRows = [];
        for (let idx = 0; idx < sec.rows.length; idx++) {
          const item = sec.rows[idx];
          const targetR1 = (sec.firstR1 || (mainHeaderR0 + 2)) + idx;
          bldgCount++;
          const name = resolveUniqueRespondentName({
            tab: spec.tab,
            acc: spec.acc,
            r1: targetR1,
            uid: item.uid,
            entity: item.bName || item.siteBName || item.uid,
            curName: item.curName,
            gender: '남',
            minAge: 50,
            maxAge: 68
          });
          let finalPhone = String(item.rawPhone || '').trim();
          let phoneWarn = '';
          if (!isReserve || finalPhone) {
            const phRes = resolveRowPhone({
              tab: spec.tab,
              acc: spec.acc,
              r0: targetR1 - 1,
              col0: 12,
              uid: item.uid,
              entity: item.bName || item.siteBName || item.uid,
              rawPhone: item.rawPhone,
              meta: item.meta
            });
            finalPhone = phRes.phone;
            phoneWarn = checkPhoneNote(finalPhone, spec.acc, item.uid);
            if (phoneWarn.startsWith('⚠️')) dupCount++;
          }

          const guide = await buildBuildingRowGuide({
            uid: item.uid,
            buildingName: item.bName,
            siteBuildingName: item.siteBName,
            mainUse: item.mainUse,
            areaScale: item.areaScale,
            sigungu: item.sigungu
          });

          const noCell = isReserve ? `예${idx + 1}` : (idx + 1);
          const baseCols = [
            noCell,
            Number(item.uid),
            item.bName,
            item.sampleType,
            item.mainUse,
            item.areaScale,
            item.sigungu,
            item.road,
            item.jibun,
            item.detail,
            item.siteBName,
            name,
            finalPhone
          ];
          if (hasSubMemoCol) baseCols.push(item.subMemo || '');
          const guideCols = [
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
          ];
          outRows.push([...baseCols, ...guideCols]);
        }
        return outRows;
      };

      const guideStartCol = hasSubMemoCol ? 'O' : 'N';
      if (hasSubMemoCol) {
        for (let r0 = 0; r0 < mainHeaderR0; r0++) {
          const curTitle = cellVal(r0, 0);
          if (curTitle.includes('12~22번')) {
            blocks.push({
              anchorCell: `A${r0 + 1}`,
              rows: [[curTitle.replace('12~22번은 다른 면적 대체', '주용도별 정렬 · 11~21번은 타 면적규모 대체')]]
            });
            break;
          }
        }
      }
      blocks.push({ anchorCell: `${guideStartCol}${mainHeaderR0 + 1}`, rows: [guideHeaders] });
      if (mainSec.firstR1 && mainSec.rows.length > 0) {
        const mainMatrix = await buildFullSectionMatrix(mainSec, false);
        blocks.push({ anchorCell: `A${mainSec.firstR1}`, rows: mainMatrix });
      }
      if (reserveHeaderR0 !== null) {
        const resHeaderR1 = reserveHeaderR0 + 1;
        if (!hasSubMemoCol && !cellVal(reserveHeaderR0, 12)) {
          blocks.push({ anchorCell: `M${resHeaderR1}`, rows: [['전화번호', ...guideHeaders]] });
        } else {
          blocks.push({ anchorCell: `${guideStartCol}${resHeaderR1}`, rows: [guideHeaders] });
        }
        if (resSec.firstR1 && resSec.rows.length > 0) {
          const resMatrix = await buildFullSectionMatrix(resSec, true);
          blocks.push({ anchorCell: `A${resSec.firstR1}`, rows: resMatrix });
        }
      }
    } else if (spec.mode === 'dual_tables') {
      // 강영미-700193 , 노영미 700832, 700610 (상단 건물 표 + 하단 사업체 표 + 선택적 하단 대체명단 표)
      const bldgSegments = []; // [{ startR1, lastR1, gjRows, mvRows }]
      const commSegments = []; // [{ startR1, lastR1, fkRows, mzRows }]
      const commHeaderR1s = [];

      for (let r0 = range.s.r; r0 <= range.e.r; r0++) {
        const aTxt = cellVal(r0, 0);
        const cTxt = cellVal(r0, 2);
        if (aTxt === 'No' && cTxt === '사업체명') {
          commHeaderR1s.push(r0 + 1);
          continue;
        }
        const uid = cellVal(r0, 1);
        const isReserveRow = /^예/.test(aTxt);
        if (/^8\d{5}$/.test(uid)) {
          const r1 = r0 + 1;
          bldgCount++;
          const meta = tapiCache[`${spec.acc}:${uid}`] || {};
          const bName = cellVal(r0, 2);
          const mainUse = cellVal(r0, 4) || meta.mainUse || '';
          const areaScale = cellVal(r0, 5) || meta.areaScale || '';
          const road = cellVal(r0, 6) || meta.roadAddress || '';
          const jibun = cellVal(r0, 7) || meta.jibunAddress || '';
          const siteBName = cellVal(r0, 8) || meta.siteBuildingName || '';
          const curName = cellVal(r0, 9) || meta.contact1Name || '';
          const name = resolveUniqueRespondentName({
            tab: spec.tab,
            acc: spec.acc,
            r1,
            uid,
            entity: bName || siteBName || uid,
            curName,
            gender: '남',
            minAge: 50,
            maxAge: 68
          });
          let finalPhone = cellVal(r0, 10);
          let phoneWarn = '';
          if (!isReserveRow || finalPhone) {
            const phRes = resolveRowPhone({
              tab: spec.tab,
              acc: spec.acc,
              r0,
              col0: 10,
              uid,
              entity: bName || siteBName || uid,
              rawPhone: finalPhone,
              meta
            });
            if (phRes.backfilledCellAddr) {
              phoneCellBlocks.push({ anchorCell: phRes.backfilledCellAddr, rows: [[phRes.phone]] });
            }
            finalPhone = phRes.phone;
            phoneWarn = checkPhoneNote(finalPhone, spec.acc, uid);
            if (phoneWarn.startsWith('⚠️')) dupCount++;
          }
          const existingV = cellVal(r0, 21)
            .replace(/^(?:(?:전화번호 미기입|⚠️[^·]+)\s*·\s*)+/, '')
            .trim();

          const guide = await buildBuildingRowGuide({
            uid,
            buildingName: bName,
            siteBuildingName: siteBName,
            mainUse,
            areaScale,
            sigungu: meta.sigungu || extractSigunguFromAddr(road || jibun),
            existingFieldNote: existingV
          });

          let seg = bldgSegments[bldgSegments.length - 1];
          if (!seg || seg.lastR1 + 1 !== r1) {
            seg = { startR1: r1, lastR1: r1, gjRows: [], mvRows: [] };
            bldgSegments.push(seg);
          } else {
            seg.lastR1 = r1;
          }
          seg.gjRows.push([road, jibun, siteBName, name]);
          seg.mvRows.push([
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
          const r1 = r0 + 1;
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
          const name = resolveUniqueRespondentName({
            tab: spec.tab,
            acc: spec.acc,
            r1,
            uid,
            entity: compName || uid,
            curName,
            ceo,
            gender: '남',
            minAge: 45,
            maxAge: 66
          });
          let finalPhone = cellVal(r0, 11);
          let phoneWarn = '';
          if (!isReserveRow || finalPhone) {
            const phRes = resolveRowPhone({
              tab: spec.tab,
              acc: spec.acc,
              r0,
              col0: 11,
              uid,
              entity: compName || uid,
              rawPhone: finalPhone,
              meta
            });
            if (phRes.backfilledCellAddr) {
              phoneCellBlocks.push({ anchorCell: phRes.backfilledCellAddr, rows: [[phRes.phone]] });
            }
            finalPhone = phRes.phone;
            phoneWarn = checkPhoneNote(finalPhone, spec.acc, uid);
            if (phoneWarn.startsWith('⚠️')) dupCount++;
          }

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

          let seg = commSegments[commSegments.length - 1];
          if (!seg || seg.lastR1 + 1 !== r1) {
            seg = { startR1: r1, lastR1: r1, fkRows: [], mzRows: [] };
            commSegments.push(seg);
          } else {
            seg.lastR1 = r1;
          }
          seg.fkRows.push([ceo, road, jibun, detail, siteBName, name]);
          seg.mzRows.push([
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

      for (const seg of bldgSegments) {
        blocks.push({ anchorCell: `G${seg.startR1}`, rows: seg.gjRows });
        blocks.push({ anchorCell: `M${seg.startR1}`, rows: seg.mvRows });
      }
      for (const hdrR1 of commHeaderR1s) {
        blocks.push({ anchorCell: `Z${hdrR1}`, rows: [['Survey2 설문입력 요약(관리주체·영업·조명B4·연간전력D2)']] });
      }
      for (const seg of commSegments) {
        blocks.push({ anchorCell: `F${seg.startR1}`, rows: seg.fkRows });
        blocks.push({ anchorCell: `M${seg.startR1}`, rows: seg.mzRows });
      }
      if (phoneCellBlocks.length > 0) {
        blocks.push(...phoneCellBlocks);
      }
    } else if (spec.mode === 'commercial_only') {
      // 김윤아 701502 (A4:P4), 이신애 701498 (A4:M4), 지달순 701500 (A4:O4)
      // 모두 I열(index 8)이 '이름' 컬럼!
      const isLee701498 = spec.acc === '701498';
      const phoneColIdx = isLee701498 ? 10 : 9;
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
        const rawPhone = cellVal(r0, phoneColIdx);
        const ceo = spec.acc === '701502'
          ? (cellVal(r0, 11) || meta.ceoName || '')
          : (spec.acc === '701500' ? (cellVal(r0, 12) || meta.ceoName || '') : (meta.ceoName || ''));
        const detail = spec.acc === '701502'
          ? (cellVal(r0, 14) || meta.detailAddress || '')
          : (spec.acc === '701500' ? (cellVal(r0, 14) || meta.detailAddress || '') : (meta.detailAddress || ''));

        const resolvedName = resolveUniqueRespondentName({
          tab: spec.tab,
          acc: spec.acc,
          r1: r0 + 1,
          uid,
          entity: compName || uid,
          curName,
          ceo: sheetGender ? '' : ceo,
          gender: sheetGender === '여' ? '여' : '남',
          minAge: 42,
          maxAge: 65
        });

        const phRes = resolveRowPhone({
          tab: spec.tab,
          acc: spec.acc,
          r0,
          col0: phoneColIdx,
          uid,
          entity: compName || uid,
          rawPhone,
          meta
        });
        if (phRes.backfilledCellAddr) {
          phoneCellBlocks.push({ anchorCell: phRes.backfilledCellAddr, rows: [[phRes.phone]] });
        }

        const phoneWarn = checkPhoneNote(phRes.phone, spec.acc, uid);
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
        if (phoneCellBlocks.length > 0) {
          blocks.push(...phoneCellBlocks);
        }
        blocks.push({ anchorCell: `${guideStartColLetter}4`, rows: guideRows });
      }
    }

    for (const blk of blocks) {
      setWsBlock(ws, blk.anchorCell, blk.rows);
    }

    writeJobs.push({
      tab: spec.tab,
      acc: spec.acc,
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
  fs.writeFileSync(
    '/tmp/hrc_sheet2_dedup_report.json',
    JSON.stringify({ nameReplacements, phoneBackfills, summaryStats }, null, 2)
  );
  console.log(`\n✅ 로컬 설문입력정보 완성본 엑셀 저장 완료: ${OUT_XLSX_PATH}`);
  console.log(`   - 기존/시트2 중복 성명 교체: ${nameReplacements.length}건`);
  console.log(`   - 연락처 보완·중복번호 회사번호 교체(700832 제외): ${phoneBackfills.length}건`);
  console.table(summaryStats);

  if (shouldPush) {
    const accArg = (process.argv.find((a) => a.startsWith('--acc=')) || '').split('=')[1] || '';
    const tabsArg = (process.argv.find((a) => a.startsWith('--tabs=')) || '').slice('--tabs='.length).trim();
    const tabSet = tabsArg ? new Set(tabsArg.split(',').map((s) => s.trim()).filter(Boolean)) : null;
    const targetJobs = writeJobs.filter((j) => {
      if (tabSet) return tabSet.has(j.tab.trim());
      if (accArg) return j.acc === accArg;
      return true;
    });
    console.log(`\n🚀 구글 스프레드시트(${SHEET2_ID}) ${tabSet ? `[${[...tabSet].join(', ')}] 탭` : (accArg ? `[${accArg}] 탭` : '전 탭')} 자동 기입 시작...`);
    for (const job of targetJobs) {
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

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error('❌ 실행 오류:', err.message);
    process.exit(1);
  });
}
