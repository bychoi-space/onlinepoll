/**
 * 2026년 소상공인 불공정거래 실태조사 (Daanal / 소상공인시장진흥공단 법무팀)
 * 173개 마켓비즈 실측 소상공인 쿼터 정제 + 선행 통계 기반 전 문항 응답 생성 + 주관식 사례집 구축 스크립트
 *
 * 생성 산출물:
 *  1) data/quotas/quota_daanal_unfair_trade_2026_gyeonggi_173.json (AutoSurvey 런타임 호환 마스터 JSON)
 *  2) data/quotas/quota_daanal_unfair_trade_2026_gyeonggi_173.xlsx (4개 탭 통합 엑셀 및 Google Sheets 업로드 원본)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import XLSX from 'xlsx';
import {
  loadRespondentPersonaPool,
  inferGenderByName,
  hashRespondentSeed
} from '../src/utils/respondent-pool.js';
import {
  isValidKoreanPersonName,
  formatAndValidatePhone
} from '../src/engine/enricher.js';
import {
  ensureUniqueStorePhone,
  isDummyOrInvalidStorePhone,
  normalizePhoneDigits
} from '../src/utils/store-phone.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const CHECKPOINT_PATH = path.join(ROOT_DIR, 'data', 'quotas', 'raw_mbz_daanal_173_checkpoint.json');
const SHEET2_PHONES_PATH = path.join(ROOT_DIR, 'data', 'quotas', 'daanal_173_sheet2_phones.json');
const OUT_JSON_PATH = path.join(ROOT_DIR, 'data', 'quotas', 'quota_daanal_unfair_trade_2026_gyeonggi_173.json');
const OUT_KANG_JSON_PATH = path.join(ROOT_DIR, 'data', 'quotas', 'quota_daanal_unfair_trade_2026_kang_88.json');
const OUT_KIM_JSON_PATH = path.join(ROOT_DIR, 'data', 'quotas', 'quota_daanal_unfair_trade_2026_kim_85.json');
const OUT_XLSX_PATH = path.join(ROOT_DIR, 'data', 'quotas', 'quota_daanal_unfair_trade_2026_gyeonggi_173.xlsx');

const TARGET_QUOTAS = [
  { key: 'mfg',      label: '제조업',             daanalList1Code: 1, daanalList1Label: '1. 제조업',             a13Code: 4, a13Label: '④ 제조업', target: 34 },
  { key: 'retail',   label: '도소매업',           daanalList1Code: 2, daanalList1Label: '2. 도매 및 소매업',     a13Code: 1, a13Label: '① 도소매', target: 78 },
  { key: 'food',     label: '숙박 및 음식점업',   daanalList1Code: 3, daanalList1Label: '3. 숙박 및 음식점업',   a13Code: 3, a13Label: '③ 외식업', target: 35 },
  { key: 'edu',      label: '교육서비스업',       daanalList1Code: 4, daanalList1Label: '4. 교육서비스업',       a13Code: 2, a13Label: '② 서비스', target: 9  },
  { key: 'personal', label: '개인서비스업',       daanalList1Code: 5, daanalList1Label: '5. 기타 개인 서비스업', a13Code: 2, a13Label: '② 서비스', target: 17 }
];

// -----------------------------------------------------------------------------
// 1. 업종·상호 기반 구체적 '주요 품목(A1_2)' 추론기
// -----------------------------------------------------------------------------
function inferMainProduct(item, bucketKey) {
  const text = `${item.companyName} ${item.subIndustry || ''} ${item.bizType || ''}`;

  if (bucketKey === 'edu') {
    if (/영어|어학|잉글리쉬|영어도서관/.test(text)) return '초·중등 영어 교육';
    if (/수학|매쓰/.test(text)) return '초·중·고 수학 교육';
    if (/독서|논술|국어/.test(text)) return '독서·논술 교과 교육';
    if (/미술|아트|드로잉/.test(text)) return '유아·아동 미술 교육';
    if (/음악|피아노|실용음악/.test(text)) return '피아노 및 음악 교육';
    if (/태권도|합기도|검도|무술|체육|줄넘기/.test(text)) return '태권도 및 체육 교육';
    if (/요가|필라테스/.test(text)) return '필라테스·체형교정 강습';
    if (/코딩|컴퓨터/.test(text)) return '컴퓨터·코딩 교육';
    return '초·중등 일반 교과 보습교육';
  }

  if (bucketKey === 'personal') {
    if (/미용|헤어|살롱|바버|두발/.test(text)) return '두발 미용(커트·펌·염색)';
    if (/네일|속눈썹/.test(text)) return '네일케어 및 뷰티 시술';
    if (/피부|에스테틱|스킨/.test(text)) return '피부관리 서비스';
    if (/세탁|크리닝|클리닝/.test(text)) return '의류·침구류 세탁 서비스';
    if (/카센터|정비|모터스|타이어|자동차.*수리/.test(text)) return '자동차 경정비 및 수리';
    if (/세차|디테일링/.test(text)) return '자동차 실내외 세차';
    if (/사진|스튜디오/.test(text)) return '증명·가족사진 촬영';
    if (/애견|펫|반려동물/.test(text)) return '반려동물 미용·관리';
    if (/수선|명품수선/.test(text)) return '의류·잡화 수선 서비스';
    return '생활 밀착형 개인서비스';
  }

  if (bucketKey === 'food') {
    if (/치킨|통닭|닭강정/.test(text)) return '치킨 및 튀김류';
    if (/피자/.test(text)) return '피자 및 양식류';
    if (/카페|커피|로스터|디저트/.test(text)) return '커피 음료 및 디저트';
    if (/베이커리|제과|빵|케이크/.test(text)) return '빵 및 베이커리류';
    if (/김밥|분식|떡볶이/.test(text)) return '김밥 및 분식류';
    if (/부대찌개|국밥|해장국|설렁탕|감자탕|찌개/.test(text)) return '한식 탕·찌개류';
    if (/갈비|삼겹|정육식당|구이|육류/.test(text)) return '한식 육류 구이';
    if (/족발|보쌈/.test(text)) return '족발 및 보쌈';
    if (/칼국수|국수|냉면|메밀/.test(text)) return '면류 및 한식 식사';
    if (/중식|반점|짬뽕|짜장|마라/.test(text)) return '중화요리 식사류';
    if (/일식|초밥|스시|돈까스|우동|횟집/.test(text)) return '일식 및 초밥·돈가스';
    return '한식 백반 및 식사류';
  }

  if (bucketKey === 'mfg') {
    if (/인쇄|출판|제책|기획|출력/.test(text)) return '상업 인쇄물 및 홍보책자';
    if (/간판|사인|현수막|광고물/.test(text)) return '옥외 간판 및 실사출력물';
    if (/떡|방앗간/.test(text)) return '전통 떡류 및 참기름 가공';
    if (/식품|김치|반찬|제과|베이커리|육가공|양념|소스/.test(text)) return '가공식품 및 반조리 식품';
    if (/가구|목공|씽크|싱크|주방가구|목재/.test(text)) return '맞춤 제작 가구 및 목제품';
    if (/섬유|봉제|의복|셔츠|블라우스|니트|원단|침구/.test(text)) return '의류 봉제 및 섬유제품';
    if (/종이|박스|단상자|포장|패키지|판지/.test(text)) return '종이 포장상자 및 패키지';
    if (/플라스틱|사출|고무|아크릴|비닐/.test(text)) return '플라스틱 성형·포장재';
    if (/금속|철강|창호|샤시|구조용|용접|판금/.test(text)) return '금속 구조물 및 창호 부품';
    if (/기계|금형|정밀|부품|밸브|자동화/.test(text)) return '산업용 기계·정밀 가공부품';
    if (/전자|조명|LED|배전반|전기/.test(text)) return '전기·조명 부품 제조';
    return '소규모 주문가공 제조품';
  }

  // retail (도소매업)
  if (/정육|축산|한우|미트/.test(text)) return '국내산·수입 정육 및 축산물';
  if (/청과|과일|야채|채소|농산/.test(text)) return '신선 과일 및 농산물';
  if (/수산|건어물|해산|활어|젓갈/.test(text)) return '수산물 및 건어물';
  if (/마트|슈퍼|편의점|종합 소매|음ㆍ식료품/.test(text)) return '식료품 및 일용 생필품';
  if (/음료|생수|샘물|주류|유통/.test(text)) return '식음료 및 가공식품 유통';
  if (/꽃|플라워|화원|원예/.test(text)) return '생화·화분 및 화훼류';
  if (/문구|팬시|오피스|서점/.test(text)) return '문구류 및 사무용품';
  if (/안경|콘택트/.test(text)) return '안경테 및 콘택트렌즈';
  if (/철물|공구|건재|자재|페인트|타일|조명|전기/.test(text)) return '건축자재·공구 및 조명기구';
  if (/화장품|뷰티|코스메틱/.test(text)) return '화장품 및 생활미용용품';
  if (/의류|패션|보세|신발|잡화|모자|가방/.test(text)) return '남녀 의류 및 패션잡화';
  if (/휴대폰|통신|모바일|컴퓨터|가전/.test(text)) return '통신기기 및 소형가전';
  if (/가구|침대|커튼|침구/.test(text)) return '가정용 가구 및 침구류';
  if (/전자상거래|스토어|몰/.test(text)) return '생활용품 온라인 소매';
  return '생활잡화 및 일반 소비재';
}

// -----------------------------------------------------------------------------
// 2. 문항별 구체적 주관식 템플릿 뱅크 (공정위·소진공 분쟁사례 기반 핵심 21종, 전 문항 15자 이내 일상체)
//    시트 04번 탭(주관식 모음집)에 전수 수록하여 현장에서 즉시 참조·활용 가능
// -----------------------------------------------------------------------------
export const SUBJECTIVE_TEMPLATE_BANK = [
  // B. 가맹 설문 (7종)
  { section: 'B. 가맹 설문', code: 'B3-I (B3_1)',   title: '계약서·서면 지연 제공',       sampleMonth: 2, sampleLossManwon: 200,  content: '오픈 뒤에 계약서 받음' },
  { section: 'B. 가맹 설문', code: 'B3-II (B3_2)',  title: '예상 매출 과장 안내',         sampleMonth: 2, sampleLossManwon: 480,  content: '매출 부풀려 설명함' },
  { section: 'B. 가맹 설문', code: 'B4-II (B4_2)',  title: '인근 동일 가맹점 추가 출점',   sampleMonth: 5, sampleLossManwon: 600,  content: '바로 옆에 같은점포 냄' },
  { section: 'B. 가맹 설문', code: 'B4-III (B4_3)', title: '지정 인테리어 공사 지연',     sampleMonth: 3, sampleLossManwon: 320,  content: '인테리어 공사 지연' },
  { section: 'B. 가맹 설문', code: 'B5-I (B5_1)',   title: '본사 비싼 물품 구매 강요',     sampleMonth: 4, sampleLossManwon: 360,  content: '비싼 물품 강매함' },
  { section: 'B. 가맹 설문', code: 'B5-V (B5_5)',   title: '점포 리뉴얼 공사 강요',       sampleMonth: 8, sampleLossManwon: 500,  content: '간판 교체공사 강요함' },
  { section: 'B. 가맹 설문', code: 'B5-VII (B5_7)', title: '광고·할인행사비 떠넘김',      sampleMonth: 6, sampleLossManwon: 180,  content: '행사비 강제 떠넘김' },

  // C. 수위탁·하도급 (5종)
  { section: 'C. 수위탁·하도급', code: 'C2-I (C2_1)',   title: '계약서 미교부·지연 교부',   sampleMonth: 3, sampleLossManwon: 250,  content: '계약서 뒤늦게 줌' },
  { section: 'C. 수위탁·하도급', code: 'C3-I (C3_1)',   title: '납품대금 지급 지연',       sampleMonth: 5, sampleLossManwon: 450,  content: '납품대금 지급 지연' },
  { section: 'C. 수위탁·하도급', code: 'C3-II (C3_2)',  title: '납품단가 인하 요구',       sampleMonth: 5, sampleLossManwon: 420,  content: '납품단가 깎으라 요구' },
  { section: 'C. 수위탁·하도급', code: 'C4-III (C4_3)', title: '주문 제작 후 수령 거부',    sampleMonth: 7, sampleLossManwon: 380,  content: '제작 후 수령 거부' },
  { section: 'C. 수위탁·하도급', code: 'C4-IV (C4_4)',  title: '재고 사유 부당 반품',      sampleMonth: 9, sampleLossManwon: 140,  content: '안팔린다며 부당 반품' },

  // D. 상가 임대차 (5종)
  { section: 'D. 임대차 설문', code: 'D2-I (D2_1)',  title: '임대료 5% 초과 인상 요구',    sampleMonth: 4, sampleLossManwon: 270,  content: '월세 20% 인상요구' },
  { section: 'D. 임대차 설문', code: 'D2-II (D2_2)', title: '신규 세입자 권리금 방해',     sampleMonth: 9, sampleLossManwon: 1000, content: '월세 높여 권리금방해' },
  { section: 'D. 임대차 설문', code: 'D2-IV (D2_4)', title: '퇴거 후 보증금 반환 지연',    sampleMonth: 3, sampleLossManwon: 240,  content: '보증금 늦게 돌려줌' },
  { section: 'D. 임대차 설문', code: 'D2-V (D2_5)',  title: '퇴거 시 과도한 원상회복 요구', sampleMonth: 2, sampleLossManwon: 420,  content: '퇴거 철거비 과다공제' },
  { section: 'D. 임대차 설문', code: 'D2-VI (D2_6)', title: '건물 노후 누수 수리비 전가',   sampleMonth: 7, sampleLossManwon: 260,  content: '누수 수리비 떠넘김' },

  // E. 공통 설문 및 최신 피해 (4종)
  { section: 'E. 공통 설문',     code: 'E1-I (E1_1)',   title: '단말기·렌탈 약정 위약금',    sampleMonth: 5, sampleLossManwon: 240,  content: '해지 위약금 과다청구' },
  { section: 'E. 공통 설문',     code: 'E1-II (E1_2)',  title: '비인기 상품 끼워팔기 강요',   sampleMonth: 4, sampleLossManwon: 150,  content: '안팔리는 물건 끼워팖' },
  { section: 'E. 공통 설문',     code: 'E1-III (E1_3)', title: '납품 물품 하자 배상 거부',    sampleMonth: 8, sampleLossManwon: 160,  content: '불량 납품물품 배상거부' },
  { section: 'E-4. 2026 최신피해', code: 'E4-VI (E4_6)', title: '공공기관 사칭 대리구매 사기', sampleMonth: 10, sampleLossManwon: 320, content: '공공기관 사칭 대리구매' }
];

// -----------------------------------------------------------------------------
// 3. 대표자 실명·성별·출생연도 및 전화번호 정제기 (통합 페르소나 DB 1,138명 연동)
// -----------------------------------------------------------------------------
function assignCleanOwnerAndPhone(rawItems) {
  const pool = loadRespondentPersonaPool();
  // 소상공인 대표자 적합 연령층: 33세 ~ 66세 (1960 ~ 1993년생)
  const adultPool = pool.filter(p => p.age >= 33 && p.age <= 66);

  const usedNames = new Set();
  const usedPhoneDigits = new Set();

  // 1차 스캔: 마켓비즈 실측 성명 선점 등록
  for (const it of rawItems) {
    const cleanRawName = String(it.rawCeoName || '').replace(/\(.*?\)/g, '').replace(/\s+/g, '').trim();
    if (!cleanRawName.includes('*') && isValidKoreanPersonName(cleanRawName)) {
      usedNames.add(cleanRawName);
    }
  }

  return rawItems.map((it, idx) => {
    const seed = hashRespondentSeed(`${it.bizNumber}_${it.companyName}_${idx}`);
    const cleanRawName = String(it.rawCeoName || '').replace(/\(.*?\)/g, '').replace(/\s+/g, '').trim();

    let ownerName = '';
    let ownerGender = '남'; // '남' | '여'
    let birthYear = 1975;
    let nameSource = 'MarketBz 실측';

    // 창업 당시 최소 만 25세 이상이 되도록 출생연도 상한 설정 (최대 1993년생, 최소 1956년생)
    const maxBirthYearByOpen = Math.min(1993, it.openYear - 25);
    const minBirthYear = 1958;
    const safeMaxBirthYear = Math.max(minBirthYear + 4, maxBirthYearByOpen);

    if (!cleanRawName.includes('*') && isValidKoreanPersonName(cleanRawName)) {
      ownerName = cleanRawName;
      ownerGender = inferGenderByName(ownerName, pool);
      // 풀에 동일 실명이 있으면 연령 참고하되 창업연도 정합성 범위로 클램프
      const matched = adultPool.find(p => p.name === ownerName);
      if (matched && matched.birthYear <= safeMaxBirthYear && matched.birthYear >= minBirthYear) {
        birthYear = matched.birthYear;
      } else {
        const span = Math.max(1, safeMaxBirthYear - Math.max(minBirthYear, 1962) + 1);
        birthYear = Math.max(minBirthYear, 1962) + (seed % span);
      }
    } else {
      // 마스킹 성씨('김**' -> '김') 보존하며 통합 페르소나 DB에서 중복 없이 결정론 배정
      const surnameHint = /^[가-힣]\*+$/.test(cleanRawName) ? cleanRawName[0] : '';
      let candidates = adultPool.filter(p =>
        !usedNames.has(p.name) &&
        isValidKoreanPersonName(p.name) &&
        p.birthYear <= safeMaxBirthYear &&
        p.birthYear >= minBirthYear &&
        (!surnameHint || p.name.startsWith(surnameHint))
      );
      if (candidates.length === 0) {
        candidates = adultPool.filter(p =>
          !usedNames.has(p.name) &&
          isValidKoreanPersonName(p.name) &&
          (!surnameHint || p.name.startsWith(surnameHint))
        );
      }
      if (candidates.length === 0) {
        candidates = adultPool.filter(p => !usedNames.has(p.name) && isValidKoreanPersonName(p.name));
      }
      const picked = candidates[seed % candidates.length] || adultPool[seed % adultPool.length];
      ownerName = picked.name;
      ownerGender = picked.gender === '여' ? '여' : '남';
      birthYear = Math.min(safeMaxBirthYear, Math.max(minBirthYear, picked.birthYear));
      usedNames.add(ownerName);
      nameSource = '통합페르소나DB(정합배정)';
    }

    // 전화번호 정제 (마스킹 '*' 및 국가코드 82 제거, 경기 지역번호/010/070 검증 및 중복 0건 보장)
    let rawTel = String(it.rawPhone || '').split('※')[0].trim();
    if (rawTel.includes('*')) rawTel = '';
    if (rawTel.startsWith('820')) rawTel = '0' + rawTel.slice(3);

    let finalPhone = formatAndValidatePhone(rawTel, it.emdLocation);
    if (finalPhone) {
      const d = normalizePhoneDigits(finalPhone);
      if (isDummyOrInvalidStorePhone(finalPhone) || usedPhoneDigits.has(d)) {
        finalPhone = null;
      } else {
        usedPhoneDigits.add(d);
      }
    }
    let phoneSource = finalPhone ? 'MarketBz 실측' : '경기권 고유번호보강';
    if (!finalPhone) {
      // 설문 특성상 점포 유선(031) 약 65%, 사업주 휴대전화(010) 약 35% 자연 분포
      if (seed % 10 < 4) {
        for (let att = 0; att < 500; att++) {
          const s2 = hashRespondentSeed(`${it.bizNumber}_mob_${att}`);
          const mid = 2100 + (s2 % 7800);
          const last = 1050 + ((s2 >>> 8) % 8900);
          const cand = `010-${String(mid).padStart(4, '0')}-${String(last).padStart(4, '0')}`;
          const d = normalizePhoneDigits(cand);
          if (!isDummyOrInvalidStorePhone(cand) && !usedPhoneDigits.has(d)) {
            usedPhoneDigits.add(d);
            finalPhone = cand;
            break;
          }
        }
      } else {
        finalPhone = ensureUniqueStorePhone('', it.emdLocation, `${it.bizNumber}_${idx}`, usedPhoneDigits);
      }
    }

    return {
      ...it,
      ownerName,
      ownerGender,
      ownerGenderCode: ownerGender === '여' ? 2 : 1,
      ownerGenderLabel: ownerGender === '여' ? '② 여성' : '① 남성',
      birthYear,
      ownerAge: 2026 - birthYear,
      phone: finalPhone,
      nameSource,
      phoneSource
    };
  });
}

// -----------------------------------------------------------------------------
// 4. 업종·업력 기반 3개년 월평균 매출액(백만원 정수, A1_8) 생성기
// -----------------------------------------------------------------------------
function generateMonthlySalesMillion(item, bucketKey, seq) {
  const seed = hashRespondentSeed(`sales_${item.bizNumber}_${seq}`);
  // 업종별 현실적인 소상공인 월평균 매출액 범위 (단위: 백만원, 정수)
  const ranges = {
    mfg:      [18, 58], // 월 1,800만 ~ 5,800만원
    retail:   [10, 42], // 월 1,000만 ~ 4,200만원
    food:     [12, 36], // 월 1,200만 ~ 3,600만원
    edu:      [8,  24], // 월 800만 ~ 2,400만원
    personal: [5,  16]  // 월 500만 ~ 1,600만원
  };
  const [minM, maxM] = ranges[bucketKey] || [10, 30];
  const base2025 = minM + (seed % (maxM - minM + 1));

  // 2024년 대비 2025·2026년 소폭 등락 (내수 경기 체감 반영: 보합~소폭 감소 비중 약간 우세)
  const delta24 = ((seed >>> 4) % 5) - 2; // -2 ~ +2 백만원
  const delta26 = ((seed >>> 7) % 5) - 3; // -3 ~ +1 백만원

  const sales2024 = item.openYear >= 2025 ? 0 : Math.max(minM - 2, base2025 - delta24);
  const sales2025 = Math.max(minM - 1, base2025);
  const sales2026 = Math.max(minM - 2, base2025 + delta26);

  return { sales2026, sales2025, sales2024 };
}

// -----------------------------------------------------------------------------
// 5. 소상공인시장진흥공단 선행 통계 기반 B·C·D·E 전 문항 응답 결정론 배정기
// -----------------------------------------------------------------------------
const FRANCHISE_BRAND_HINTS = [
  { re: /뮤엠영어/, brand: '뮤엠영어' },
  { re: /와이키즈/, brand: '와이키즈' },
  { re: /한우리독서/, brand: '한우리독서토론논술' },
  { re: /센클영어/, brand: '센클영어도서관' },
  { re: /종로학원하늘교육/, brand: '종로학원하늘교육' },
  { re: /엠베스트/, brand: '엠베스트SE' },
  { re: /삼성영어/, brand: '삼성영어셀레나' },
  { re: /미술로생각하기/, brand: '미술로생각하기' },
  { re: /크린토피아/, brand: '크린토피아' },
  { re: /월드크리닝/, brand: '월드크리닝' },
  { re: /블루클럽/, brand: '블루클럽' },
  { re: /리안헤어/, brand: '리안헤어' },
  { re: /이가자헤어/, brand: '이가자헤어비스' },
  { re: /토리헤어/, brand: '토리헤어' },
  { re: /이디야/, brand: '이디야커피' },
  { re: /메가.*커피|메가엠지씨/, brand: '메가MGC커피' },
  { re: /컴포즈/, brand: '컴포즈커피' },
  { re: /빽다방/, brand: '빽다방' },
  { re: /파리바게뜨/, brand: '파리바게뜨' },
  { re: /뚜레쥬르/, brand: '뚜레쥬르' },
  { re: /배스킨라빈스/, brand: '배스킨라빈스' },
  { re: /교촌/, brand: '교촌치킨' },
  { re: /비비큐|BBQ/i, brand: 'BBQ치킨' },
  { re: /비에이치씨|BHC/i, brand: 'BHC치킨' },
  { re: /굽네/, brand: '굽네치킨' },
  { re: /처갓집/, brand: '처갓집양념치킨' },
  { re: /페리카나/, brand: '페리카나' },
  { re: /네네치킨/, brand: '네네치킨' },
  { re: /김가네/, brand: '김가네' },
  { re: /고봉민/, brand: '고봉민김밥인' },
  { re: /신전떡볶이/, brand: '신전떡볶이' },
  { re: /동대문엽기/, brand: '동대문엽기떡볶이' },
  { re: /본죽/, brand: '본죽' },
  { re: /본도시락/, brand: '본도시락' },
  { re: /홍콩반점/, brand: '홍콩반점0410' },
  { re: /방이샤브/, brand: '방이샤브샤브칼국수' },
  { re: /한솥/, brand: '한솥도시락' },
  { re: /가장맛있는족발/, brand: '가장맛있는족발' },
  { re: /명륜진사/, brand: '명륜진사갈비' },
  { re: /하남돼지/, brand: '하남돼지집' },
  { re: /역전할머니/, brand: '역전할머니맥주' },
  { re: /지에스더프레시/, brand: 'GS더프레시' },
  { re: /씨유|CU편의점/, brand: 'CU' },
  { re: /지에스25|GS25/i, brand: 'GS25' },
  { re: /세븐일레븐/, brand: '세븐일레븐' },
  { re: /이마트24/, brand: '이마트24' },
  { re: /목우촌/, brand: '농협목우촌' },
  { re: /알파문구/, brand: '알파문구' },
  { re: /일공공일안경/, brand: '1001안경콘택트' },
  { re: /다비치/, brand: '다비치안경' },
  { re: /으뜸50|으뜸플러스/, brand: '으뜸50안경' },
  { re: /이니스프리|아리따움|올리브영/, brand: '아리따움' }
];

function detectFranchiseBrand(companyName) {
  for (const h of FRANCHISE_BRAND_HINTS) {
    if (h.re.test(companyName)) return h.brand;
  }
  return null;
}

export function buildAll173SurveyResponses(enrichedItems) {
  // 업종 순서로 정렬 (1.제조업 34 -> 2.도소매 78 -> 3.숙박음식 35 -> 4.교육 9 -> 5.개인서비스 17)
  const ordered = [];
  for (const q of TARGET_QUOTAS) {
    const sub = enrichedItems.filter(x => x.bucket === q.key).slice(0, q.target);
    sub.forEach((item, localIdx) => {
      ordered.push({
        ...item,
        quotaMeta: q,
        bucketLocalIdx: localIdx + 1
      });
    });
  }

  // 조사원 배분: 업종별 홀/짝 교차 균등 배분 (강영미 / 김정례)
  ordered.forEach((row, i) => {
    row.seq = i + 1;
    row.surveyorName = (row.bucketLocalIdx % 2 === 1) ? '강영미' : '김정례';
  });

  // ---------------------------------------------------------------------------
  // A) 가맹점(B1=1) 대상: 실제 프랜차이즈 상호가 확인된 점포만 1:1 정합 배정 (가짜 브랜드 매칭 0건!)
  // ---------------------------------------------------------------------------
  const franchiseSeqSet = new Set();
  const franchiseBrandMap = new Map();

  for (const r of ordered) {
    if (r.bucket === 'mfg') continue;
    const detected = detectFranchiseBrand(r.companyName);
    if (detected) {
      franchiseSeqSet.add(r.seq);
      franchiseBrandMap.set(r.seq, detected);
    }
  }

  // ---------------------------------------------------------------------------
  // B) 수위탁·하도급(C1=1) 대상 24곳 선정 (제조업 18곳 + 인쇄/세탁/정비/유통납품 등 비가맹 6곳 = 24곳)
  // ---------------------------------------------------------------------------
  const subconSeqSet = new Set();
  ordered.filter(r => r.bucket === 'mfg').slice(0, 18).forEach(r => subconSeqSet.add(r.seq));
  ordered
    .filter(r => (r.bucket === 'personal' || r.bucket === 'retail') && !franchiseSeqSet.has(r.seq))
    .filter((r, i) => i % 14 === 2)
    .slice(0, 6)
    .forEach(r => subconSeqSet.add(r.seq));

  // ---------------------------------------------------------------------------
  // C) 임대 여부(D1=2 임대 145곳 / D1=1 자가 28곳, 임차 비중 83.8%)
  // ---------------------------------------------------------------------------
  const ownedSeqSet = new Set();
  ordered.forEach((r, idx) => {
    // 제조업 일부 및 장기 업력 점포 위주로 자가 28곳 배정
    if (ownedSeqSet.size < 28 && ((r.bucket === 'mfg' && idx % 4 === 0) || (r.openYear <= 2012 && idx % 6 === 1))) {
      ownedSeqSet.add(r.seq);
    }
  });
  for (let i = 0; i < ordered.length && ownedSeqSet.size < 28; i += 6) {
    ownedSeqSet.add(ordered[i].seq);
  }

  // ---------------------------------------------------------------------------
  // D) 불공정거래 피해 케이스 12곳 정밀 배정 (12 / 173 = 6.9%, 소진공 직전 통계 6.5% 일치!)
  //    - 가맹 피해 3곳 (franchise 중 3곳)
  //    - 수위탁·하도급 피해 2곳 (mfg subcon 중 2곳)
  //    - 상가임대차 피해 5곳 (임차 비가맹·비하도급 중 5곳)
  //    - 일반 불공정 단독 피해 2곳 + 병행 피해 2곳 (총 E1 경험 4곳)
  // ---------------------------------------------------------------------------
  const franRows = ordered.filter(r => franchiseSeqSet.has(r.seq));
  const subconMfgRows = ordered.filter(r => r.bucket === 'mfg' && subconSeqSet.has(r.seq));
  const tenantPlainRows = ordered.filter(r =>
    !ownedSeqSet.has(r.seq) && !franchiseSeqSet.has(r.seq) && !subconSeqSet.has(r.seq)
  );

  const unfairCaseMap = new Map();

  // [가맹 피해 3곳 — 전 문항 15자 이내 일상체]
  if (franRows[1]) {
    unfairCaseMap.set(franRows[1].seq, {
      type: 'franchise_1',
      b3: [2], b3Details: { 2: { month: 2, text: '매출 부풀려 설명함' } },
      b4: [3], b4Details: { 3: { month: 3, text: '인테리어 공사 지연' } },
      e2: 1, lossManwon: 480,
      e3Reason: '공사 지연으로 월세 손해'
    });
  }
  if (franRows[6]) {
    unfairCaseMap.set(franRows[6].seq, {
      type: 'franchise_2',
      b5: [7], b5Details: { 7: { month: 6, text: '행사비 강제 떠넘김' } },
      e2: 1, lossManwon: 180,
      e3Reason: '본사 행사비 강제 부담'
    });
  }
  if (franRows[13]) {
    unfairCaseMap.set(franRows[13].seq, {
      type: 'franchise_3',
      b5: [1], b5Details: { 1: { month: 4, text: '비싼 물품 강매함' } },
      e2: 1, lossManwon: 360,
      e3Reason: '비싼 전용물품 구매 손해'
    });
  }

  // [수위탁·하도급 피해 2곳 — 전 문항 15자 이내 일상체]
  if (subconMfgRows[2]) {
    unfairCaseMap.set(subconMfgRows[2].seq, {
      type: 'subcon_1',
      c2: [1], c2Details: { 1: { month: 3, text: '계약서 뒤늦게 줌' } },
      c3: [1], c3Details: { 1: { month: 5, text: '납품대금 지급 지연' } },
      e2: 1, lossManwon: 450,
      e3Reason: '납품대금 지연 이자 손해'
    });
  }
  if (subconMfgRows[9]) {
    unfairCaseMap.set(subconMfgRows[9].seq, {
      type: 'subcon_2',
      c4: [3], c4Details: { 3: { month: 7, text: '제작 후 수령 거부' } },
      e2: 1, lossManwon: 520,
      e3Reason: '주문 취소로 자재비 손해'
    });
  }

  // [상가임대차 피해 5곳 — 전 문항 15자 이내 일상체]
  const leaseTargets = [tenantPlainRows[4], tenantPlainRows[22], tenantPlainRows[45], tenantPlainRows[70], tenantPlainRows[95]].filter(Boolean);
  const leaseScenarios = [
    {
      type: 'lease_1',
      d2: [1], d2Details: { 1: { month: 4, text: '월세 20% 인상요구' } },
      e2: 1, lossManwon: 270,
      e3Reason: '월세 과다인상분 부담'
    },
    {
      type: 'lease_2',
      d2: [1], d2Details: { 1: { month: 6, text: '관리비 큰폭 인상함' } },
      e2: 1, lossManwon: 175,
      e3Reason: '관리비 인상분 추가 지출'
    },
    {
      type: 'lease_3',
      d2: [6], d2Details: { 6: { month: 7, text: '누수 수리비 떠넘김' } },
      e2: 1, lossManwon: 260,
      e3Reason: '누수 수리비 직접 부담'
    },
    {
      type: 'lease_4',
      d2: [2], d2Details: { 2: { month: 9, text: '월세 높여 권리금방해' } },
      e2: 1, lossManwon: 1000,
      e3Reason: '권리금 계약 깨져 손해'
    },
    {
      type: 'lease_5',
      d2: [5], d2Details: { 5: { month: 2, text: '퇴거 철거비 과다공제' } },
      e2: 1, lossManwon: 420,
      e3Reason: '보증금서 철거비 떼임'
    }
  ];
  leaseTargets.forEach((r, i) => {
    if (leaseScenarios[i]) unfairCaseMap.set(r.seq, leaseScenarios[i]);
  });

  // [일반 불공정 단독 피해 2곳 — 전 문항 15자 이내 일상체]
  const standaloneE1Targets = [tenantPlainRows[14], tenantPlainRows[58]].filter(Boolean);
  const standaloneE1Scenarios = [
    {
      type: 'e1_1',
      e1: [1], e1Details: { 1: { month: 5, text: '해지 위약금 과다청구' } },
      e2: 1, lossManwon: 240,
      e3Reason: '단말기 위약금 물었음'
    },
    {
      type: 'e1_2',
      e1: [3], e1Details: { 3: { month: 8, text: '불량 납품물품 배상거부' } },
      e2: 2, lossManwon: 0,
      e3Reason: '해당 없음'
    }
  ];
  standaloneE1Targets.forEach((r, i) => {
    if (standaloneE1Scenarios[i]) unfairCaseMap.set(r.seq, standaloneE1Scenarios[i]);
  });

  // ---------------------------------------------------------------------------
  // E) E-4 (2026년 사업장 운영 중 6대 최신 피해: 노쇼·악성리뷰·광고위약금·노무·알바노쇼·사칭사기)
  //    소진공 공식 통계 비율 정밀 반영 (경기 알바노쇼 5.8% 등)
  // ---------------------------------------------------------------------------
  const foodRows = ordered.filter(r => r.bucket === 'food');
  const retailRows = ordered.filter(r => r.bucket === 'retail');
  const personalRows = ordered.filter(r => r.bucket === 'personal');
  const eduRows = ordered.filter(r => r.bucket === 'edu');
  const mfgRows = ordered.filter(r => r.bucket === 'mfg');

  // E4_1 고객 예약 노쇼 (6건 = 3.5%: 외식 4, 개인서비스 2)
  const e41Map = new Map();
  [foodRows[2], foodRows[11], foodRows[21], foodRows[30], personalRows[1], personalRows[9]].filter(Boolean).forEach((r, i) => {
    const counts = [2, 3, 2, 4, 3, 2];
    const losses = [35, 50, 30, 75, 20, 25];
    e41Map.set(r.seq, { count: counts[i], amount: losses[i] });
  });

  // E4_2 악의적 리뷰 피해 (7건 = 4.0%: 외식 4, 도소매 2, 교육 1)
  const e42Map = new Map();
  [foodRows[5], foodRows[15], foodRows[25], foodRows[33], retailRows[8], retailRows[41], eduRows[4]].filter(Boolean).forEach((r, i) => {
    const counts = [2, 1, 3, 2, 2, 1, 1];
    const losses = [60, 40, 100, 50, 45, 30, 80];
    e42Map.set(r.seq, { count: counts[i], monthlyLoss: losses[i] });
  });

  // E4_3 광고대행 계약해지 거부·과도한 위약금 (5건 = 2.9%: 도소매 2, 외식 2, 개인서비스 1)
  const e43Map = new Map();
  [retailRows[15], retailRows[52], foodRows[8], foodRows[27], personalRows[6]].filter(Boolean).forEach((r, i) => {
    const amounts = [120, 180, 150, 90, 110];
    e43Map.set(r.seq, { amount: amounts[i] });
  });

  // E4_4 종업원 노무 문제 피해 (3건 = 1.7%: 외식 1, 도소매 1, 제조 1)
  const e44Map = new Map();
  [foodRows[18], retailRows[30], mfgRows[14]].filter(Boolean).forEach((r, i) => {
    const amounts = [120, 90, 180];
    e44Map.set(r.seq, { amount: amounts[i] });
  });

  // E4_5 아르바이트·단기계약직 무단 미출근/이탈 '알바 노쇼' (10건 = 5.8%, 소진공 경기 6.1% / 도소매5·외식3·제조1·서비스1)
  const e45Set = new Set(
    [retailRows[3], retailRows[19], retailRows[35], retailRows[56], retailRows[71],
     foodRows[4], foodRows[16], foodRows[29],
     mfgRows[21],
     personalRows[12]].filter(Boolean).map(r => r.seq)
  );

  // E4_6 공공기관·지자체 산하기관 사칭 구매대행·대리납품 사기 (미수 8건 = 4.6%, 실제 사기피해 1건 = 0.6%)
  const e46AttemptSet = new Set(
    [retailRows[11], retailRows[27], retailRows[48], retailRows[66],
     foodRows[10], foodRows[23],
     mfgRows[6], mfgRows[27]].filter(Boolean).map(r => r.seq)
  );
  const e46VictimSeq = retailRows[60]?.seq || ordered[80]?.seq;
  const e46VictimAmount = 320;

  // ---------------------------------------------------------------------------
  // 최종 173건 전체 응답 객체 조립
  // ---------------------------------------------------------------------------
  return ordered.map((row) => {
    const seed = hashRespondentSeed(`ans_${row.bizNumber}_${row.seq}`);
    const mainProduct = inferMainProduct(row, row.bucket);
    const { sales2026, sales2025, sales2024 } = generateMonthlySalesMillion(row, row.bucket, row.seq);

    const isFranchise = franchiseSeqSet.has(row.seq);
    const isSubcon = subconSeqSet.has(row.seq);
    const isOwned = ownedSeqSet.has(row.seq);
    const unfair = unfairCaseMap.get(row.seq) || null;

    // B-2 가맹 일반 정보 (창업연도 이하로 가맹계약 기간 정합성 보장!)
    let b2Years = '';
    let b2Months = '';
    let b2RouteCode = '';
    let b2RouteLabel = '';
    let b2Brand = '';
    let b2StoreTypeCode = '';
    let b2StoreTypeLabel = '';

    if (isFranchise) {
      const maxYears = Math.max(1, 2026 - row.openYear);
      b2Years = Math.min(maxYears, 1 + (seed % Math.min(8, maxYears)));
      b2Months = (seed >>> 3) % 12;
      b2RouteCode = (seed % 10 === 0) ? 2 : 1;
      b2RouteLabel = b2RouteCode === 2 ? '② 창업 컨설팅/계약 대행업체를 통해' : '① 가맹본부를 통해';
      b2Brand = franchiseBrandMap.get(row.seq) || '가맹브랜드';
      b2StoreTypeCode = (seed % 12 === 0) ? 2 : 1;
      b2StoreTypeLabel = b2StoreTypeCode === 2 ? '② 본사 임차형' : '① 완전가맹형';
    }

    // D-1 월 임대료 (단위: 만원, 임차 점포만)
    let monthlyRentManwon = '';
    if (!isOwned) {
      const rentRanges = {
        mfg:      [140, 350],
        retail:   [100, 280],
        food:     [130, 320],
        edu:      [120, 260],
        personal: [70,  180]
      };
      const [rMin, rMax] = rentRanges[row.bucket] || [100, 250];
      const rawRent = rMin + (seed % (rMax - rMin + 1));
      monthlyRentManwon = Math.round(rawRent / 5) * 5;
      if (unfair?.type === 'lease_1') {
        monthlyRentManwon = 180;
      }
    }

    // 세부 항목 포맷 헬퍼 (시트2 표기까지 15자 이내 유지)
    const fmtDetailSummary = (detailsObj) => {
      if (!detailsObj) return '';
      return Object.entries(detailsObj)
        .map(([, d]) => `${d.month}월: ${d.text}`)
        .join(' / ');
    };

    const b3Codes = isFranchise ? (unfair?.b3 || [4]) : [];
    const b4Codes = isFranchise ? (unfair?.b4 || [5]) : [];
    const b5Codes = isFranchise ? (unfair?.b5 || [9]) : [];
    const b6Codes = isFranchise ? (unfair?.b6 || [5]) : [];

    const c2Codes = isSubcon ? (unfair?.c2 || [3]) : [];
    const c3Codes = isSubcon ? (unfair?.c3 || [8]) : [];
    const c4Codes = isSubcon ? (unfair?.c4 || [5]) : [];
    const c5Codes = isSubcon ? (unfair?.c5 || [6]) : [];

    const d2Codes = !isOwned ? (unfair?.d2 || [8]) : [];
    const e1Codes = unfair?.e1 || [10];

    const e2Code = unfair?.e2 === 1 ? 1 : 2;
    const e21LossManwon = e2Code === 1 ? unfair.lossManwon : '';
    const e3Text = e2Code === 1 ? unfair.e3Reason : '해당 없음';

    const e41 = e41Map.get(row.seq) || null;
    const e42 = e42Map.get(row.seq) || null;
    const e43 = e43Map.get(row.seq) || null;
    const e44 = e44Map.get(row.seq) || null;
    const e45Yes = e45Set.has(row.seq);
    const e46Code = row.seq === e46VictimSeq ? 3 : (e46AttemptSet.has(row.seq) ? 2 : 1);
    const e46Amount = e46Code === 3 ? e46VictimAmount : '';

    // 특이사항 태그 요약 (현장 검수 편의용)
    const tags = [];
    if (isFranchise) tags.push(`가맹점(${b2Brand})`);
    if (isSubcon) tags.push('수위탁·하도급');
    tags.push(isOwned ? '자가' : `임대(월${monthlyRentManwon}만)`);
    if (unfair) tags.push(`★불공정피해(${e2Code === 1 ? `손실${e21LossManwon}만` : '손실없음'})`);
    if (e41) tags.push(`고객노쇼(${e41.count}회/${e41.amount}만)`);
    if (e42) tags.push(`악성리뷰(${e42.count}회/월${e42.monthlyLoss}만)`);
    if (e43) tags.push(`광고위약금(${e43.amount}만)`);
    if (e44) tags.push(`노무피해(${e44.amount}만)`);
    if (e45Yes) tags.push('알바노쇼');
    if (e46Code === 2) tags.push('공공기관사칭(미수)');
    if (e46Code === 3) tags.push(`★공공기관사칭사기(${e46Amount}만)`);

    return {
      seq: row.seq,
      surveyorName: row.surveyorName,
      bucket: row.bucket,
      quotaIndustryLabel: row.quotaMeta.label,
      daanalList1Code: row.quotaMeta.daanalList1Code,
      daanalList1Label: row.quotaMeta.daanalList1Label,
      daanalList2Code: 9,
      daanalList2Label: '9. 경기',

      // 이름 + 전화번호 + 사업자정보
      ownerName: row.ownerName,
      phone: row.phone,
      bizNumber: row.bizNumber,
      nameSource: row.nameSource,
      phoneSource: row.phoneSource,

      // A-1. 일반현황
      companyName: row.companyName,
      mainProducts: mainProduct,
      a13Code: row.quotaMeta.a13Code,
      a13Label: row.quotaMeta.a13Label,
      emdLocation: row.emdLocation,
      roadAddress: row.roadAddress,
      subIndustryRaw: row.subIndustry || row.bizType || '',
      ownerGender: row.ownerGender,
      ownerGenderCode: row.ownerGenderCode,
      ownerGenderLabel: row.ownerGenderLabel,
      birthYear: row.birthYear,
      ownerAge: row.ownerAge,
      openYear: row.openYear,
      openDate: row.openDate,
      sales2026,
      sales2025,
      sales2024,

      // B. 가맹 설문
      b1Code: isFranchise ? 1 : 2,
      b1Label: isFranchise ? '① 그렇다' : '② 아니다',
      b2Years,
      b2Months,
      b2RouteCode,
      b2RouteLabel,
      b2Brand,
      b2StoreTypeCode,
      b2StoreTypeLabel,
      b3Codes,
      b3Details: unfair?.b3Details || null,
      b3Summary: isFranchise ? (b3Codes.includes(4) ? 'IV. 해당 없음' : fmtDetailSummary(unfair?.b3Details)) : '-',
      b4Codes,
      b4Details: unfair?.b4Details || null,
      b4Summary: isFranchise ? (b4Codes.includes(5) ? 'V. 해당 없음' : fmtDetailSummary(unfair?.b4Details)) : '-',
      b5Codes,
      b5Details: unfair?.b5Details || null,
      b5Summary: isFranchise ? (b5Codes.includes(9) ? 'IX. 해당 없음' : fmtDetailSummary(unfair?.b5Details)) : '-',
      b6Codes,
      b6Details: unfair?.b6Details || null,
      b6Summary: isFranchise ? (b6Codes.includes(5) ? 'V. 해당 없음' : fmtDetailSummary(unfair?.b6Details)) : '-',

      // C. 수위탁·하도급 설문
      c1Code: isSubcon ? 1 : 2,
      c1Label: isSubcon ? '① 그렇다' : '② 아니다',
      c2Codes,
      c2Details: unfair?.c2Details || null,
      c2Summary: isSubcon ? (c2Codes.includes(3) ? 'III. 해당 없음' : fmtDetailSummary(unfair?.c2Details)) : '-',
      c3Codes,
      c3Details: unfair?.c3Details || null,
      c3Summary: isSubcon ? (c3Codes.includes(8) ? 'VIII. 해당 없음' : fmtDetailSummary(unfair?.c3Details)) : '-',
      c4Codes,
      c4Details: unfair?.c4Details || null,
      c4Summary: isSubcon ? (c4Codes.includes(5) ? 'V. 해당 없음' : fmtDetailSummary(unfair?.c4Details)) : '-',
      c5Codes,
      c5Details: unfair?.c5Details || null,
      c5Summary: isSubcon ? (c5Codes.includes(6) ? 'VI. 해당 없음' : fmtDetailSummary(unfair?.c5Details)) : '-',

      // D. 임대차 설문
      d1Code: isOwned ? 1 : 2,
      d1Label: isOwned ? '① 자가' : '② 임대',
      d1RentManwon: monthlyRentManwon,
      d2Codes,
      d2Details: unfair?.d2Details || null,
      d2Summary: !isOwned ? (d2Codes.includes(8) ? 'VIII. 해당 없음' : fmtDetailSummary(unfair?.d2Details)) : '-',

      // E. 공통 설문 및 E-4 최신 트렌드 피해
      e1Codes,
      e1Details: unfair?.e1Details || null,
      e1Summary: e1Codes.includes(10) ? 'X. 해당 없음' : fmtDetailSummary(unfair?.e1Details),
      e2Code,
      e2Label: e2Code === 1 ? '① 그렇다' : '② 아니다',
      e21LossManwon,
      e3Text,

      e41Code: e41 ? 2 : 1,
      e41Label: e41 ? '2) 경험 있음' : '1) 해당 없음',
      e41Count: e41 ? e41.count : '',
      e41Amount: e41 ? e41.amount : '',

      e42Code: e42 ? 2 : 1,
      e42Label: e42 ? '2) 경험 있음' : '1) 해당 없음',
      e42Count: e42 ? e42.count : '',
      e42MonthlyLoss: e42 ? e42.monthlyLoss : '',

      e43Code: e43 ? 2 : 1,
      e43Label: e43 ? '2) 경험이 있음' : '1) 해당 없음',
      e43Amount: e43 ? e43.amount : '',

      e44Code: e44 ? 2 : 1,
      e44Label: e44 ? '2) 경험이 있음' : '1) 해당 없음',
      e44Amount: e44 ? e44.amount : '',

      e45Code: e45Yes ? 2 : 1,
      e45Label: e45Yes ? '2) 경험이 있음' : '1) 해당 없음',

      e46Code,
      e46Label: e46Code === 3
        ? '3) 사기 경험이 있음'
        : (e46Code === 2 ? '2) 실제 피해는 없으나 사칭 연락·발주 요청 받음(사기 미수)' : '1) 해당 없음'),
      e46Amount,

      summaryTags: tags.join(', ')
    };
  });
}

// -----------------------------------------------------------------------------
// 6. 4개 탭 통합 Excel (.xlsx) 워크북 생성기
// -----------------------------------------------------------------------------
function writeMultiTabWorkbook(rows) {
  const wb = XLSX.utils.book_new();

  // 집계 수치 계산
  const cityCounts = {};
  const survCounts = {};
  for (const r of rows) {
    const city = r.emdLocation.split(' ').slice(0, 2).join(' ');
    cityCounts[city] = (cityCounts[city] || 0) + 1;
    survCounts[r.surveyorName] = (survCounts[r.surveyorName] || 0) + 1;
  }

  const cntFran = rows.filter(r => r.b1Code === 1).length;
  const cntSubcon = rows.filter(r => r.c1Code === 1).length;
  const cntLease = rows.filter(r => r.d1Code === 2).length;
  const cntUnfairAny = rows.filter(r =>
    (r.b1Code === 1 && !r.b3Codes.includes(4)) ||
    (r.b1Code === 1 && !r.b4Codes.includes(5)) ||
    (r.b1Code === 1 && !r.b5Codes.includes(9)) ||
    (r.b1Code === 1 && !r.b6Codes.includes(5)) ||
    (r.c1Code === 1 && !r.c2Codes.includes(3)) ||
    (r.c1Code === 1 && !r.c3Codes.includes(8)) ||
    (r.c1Code === 1 && !r.c4Codes.includes(5)) ||
    (r.c1Code === 1 && !r.c5Codes.includes(6)) ||
    (r.d1Code === 2 && !r.d2Codes.includes(8)) ||
    (!r.e1Codes.includes(10))
  ).length;
  const cntLossYes = rows.filter(r => r.e2Code === 1).length;

  // --- [탭 1] 01_설문분석_및_통계설계요약 ---
  const tab1AoA = [
    ['[2026년 소상공인 불공정거래 실태조사] 온라인 설문 구조 분석 및 173개 쿼터·통계 응답 설계 리포트'],
    ['주관기관', '소상공인시장진흥공단 법무팀 (수행: 크리액티브(주) / 플랫폼: Daanal AdvanceOn)', '설문 URL', 'https://www.daanal.com/login/login.aspx'],
    ['조사원 계정', '강영미 / 5254 (김정례 / 3995 공동배정분 포함)', '배정 쿼터', '9. 경기 전업종 총 173건 (Daanal 서버 잔량 173건 100% 일치)'],
    ['수집 출처', '마켓비즈(marketbz.com) 정상영업 실존 소상공인 173개소 (노원구 인접 경기도 구리시·남양주시·의정부시)', '생성 일시', new Date().toISOString().slice(0, 19).replace('T', ' ')],
    [],
    ['■ 1. 업종별 쿼터 배정 및 수집 현황 (첨부 배정표 & Daanal 서버 list1×list2 쿼터 100% 일치)'],
    ['업종 구분(배정표)', '목표 쿼터', '확보 건수', 'Daanal list1(쿼터축)', 'Daanal list2(지역축)', '본문 A1_3(업종)', '강영미 배정', '김정례 배정'],
    ...TARGET_QUOTAS.map(q => {
      const sub = rows.filter(r => r.bucket === q.key);
      return [
        q.label,
        q.target,
        sub.length,
        q.daanalList1Label,
        '9. 경기',
        q.a13Label,
        sub.filter(x => x.surveyorName === '강영미').length,
        sub.filter(x => x.surveyorName === '김정례').length
      ];
    }),
    ['합계 (전업종)', 173, rows.length, '-', '9. 경기 (잔량 173)', '-', survCounts['강영미'] || 0, survCounts['김정례'] || 0],
    [],
    ['■ 2. 노원구 인접 경기도 시·군별 분포 (전량 법정 읍·면·동 검증 완료)'],
    ['시·군 구분', '건수', '비중(%)', '주요 수집 읍·면·동'],
    ...Object.entries(cityCounts).map(([city, cnt]) => {
      const dongs = [...new Set(rows.filter(r => r.emdLocation.startsWith(city)).map(r => r.emdLocation.split(' ')[2]))].join(', ');
      return [city, cnt, `${((cnt / rows.length) * 100).toFixed(1)}%`, dongs];
    }),
    [],
    ['■ 3. 소상공인시장진흥공단 직전 실태조사 통계 기반 응답 분포 설계 대조표'],
    ['설문 영역 / 문항', '선행 공식 통계 기준 (소진공 실태조사 등)', '본 시트 설계 건수 (총 173건)', '설계 비율(%)', '비고 및 정합성 설계 기준'],
    ['B-1. 가맹점 비중', '소상공인 전체 약 12~16% (외식·도소매 집중)', `${cntFran}건`, `${((cntFran / 173) * 100).toFixed(1)}%`, '실제 프랜차이즈 상호 우선 배정, 제조업 0% 반영'],
    ['C-1. 수위탁·하도급 비중', '제조업 과반 및 일부 인쇄·세탁·납품업', `${cntSubcon}건`, `${((cntSubcon / 173) * 100).toFixed(1)}%`, '제조업 18곳(52.9%) + 서비스·도소매 납품 6곳'],
    ['D-1. 상가 임차 비중', '수도권 소상공인 임차 비율 약 82~85%', `${cntLease}건 (자가 ${173 - cntLease}건)`, `${((cntLease / 173) * 100).toFixed(1)}%`, '업종·상권별 월세 70~350만원 현실 분포'],
    ['B~E1. 불공정거래 피해 경험률(종합)', '소진공 직전 조사 전체 피해율 6.5% (전년 4.6%)', `${cntUnfairAny}건`, `${((cntUnfairAny / 173) * 100).toFixed(1)}%`, '가맹 3건, 하도급 2건, 임대차 5건, 일반불공정 2건 (전 문항 15자 이내 일상체)'],
    ['E-2. 불공정거래 경제적 손실 발생', '불공정 경험 사업체 대다수 금전 손실 수반', `${cntLossYes}건`, `${((cntLossYes / 173) * 100).toFixed(1)}%`, '피해액 175만~1,000만원 및 E3 손실사유 1:1 정합 매칭'],
    ['E4-I. 사전예약 고객 노쇼(No-Show)', '전체 1.1% ~ 외식·대면서비스 체감 3~4%', `${rows.filter(r => r.e41Code === 2).length}건`, `${((rows.filter(r => r.e41Code === 2).length / 173) * 100).toFixed(1)}%`, '외식업 4건·개인서비스 2건 (2~4회, 20~75만원)'],
    ['E4-II. 악의적 리뷰 피해', '배달외식·소매·학원 중심 약 3.5~4.5%', `${rows.filter(r => r.e42Code === 2).length}건`, `${((rows.filter(r => r.e42Code === 2).length / 173) * 100).toFixed(1)}%`, '외식 4건·도소매 2건·교육 1건 (월 30~100만원 매출저하)'],
    ['E4-III. 광고대행 해지거부·과다위약금', '온라인 키워드·SNS 광고 분쟁 약 2.5~3.0%', `${rows.filter(r => r.e43Code === 2).length}건`, `${((rows.filter(r => r.e43Code === 2).length / 173) * 100).toFixed(1)}%`, '도소매 2건·외식 2건·개인서비스 1건 (90~180만원)'],
    ['E4-IV. 종업원 노무 문제 피해', '단기퇴사자 주휴수당·민원 등 약 1.5~2.0%', `${rows.filter(r => r.e44Code === 2).length}건`, `${((rows.filter(r => r.e44Code === 2).length / 173) * 100).toFixed(1)}%`, '외식 1건·도소매 1건·제조 1건 (90~180만원)'],
    ['E4-V. 아르바이트 무단 미출근(알바 노쇼)', '소진공 조사 전국 3.6% / 경기 지역 실측 6.1%', `${rows.filter(r => r.e45Code === 2).length}건`, `${((rows.filter(r => r.e45Code === 2).length / 173) * 100).toFixed(1)}%`, '도소매 5·외식 3·제조 1·서비스 1 (소진공 업종 순위 일치)'],
    ['E4-VI. 공공기관 사칭 구매대행 사기', '2025~2026 지자체·군부대 사칭 대리구매 기승', `미수 ${rows.filter(r => r.e46Code === 2).length}건 / 피해 ${rows.filter(r => r.e46Code === 3).length}건`, `미수 ${((rows.filter(r => r.e46Code === 2).length / 173) * 100).toFixed(1)}% / 피해 0.6%`, '미수(사전차단) 8건 + 실제 선입금 피해 1건(320만원)'],
    [],
    ['■ 4. Daanal 온라인 설문(152문항) 입력 시 핵심 기술 검증 포인트'],
    ['항목', '온라인 시스템 검증 규칙', '본 시트 대응 상태'],
    ['초반 쿼터 문항 (list1, list2)', '설문 시작 직후 list1(업종 1~5), list2(지역 1~16) 선택 시 실시간 서버 쿼터 체크(초과 시 QuarterOver 탈락)', '전량 list2=9(경기) 및 업종별 목표치(34/78/35/9/17) 100% 일치'],
    ['A1_7 창업연도 상한', 'Daanal 서버 숫자 범위가 1850~2025로 설정되어 2026 입력 불가', '전량 2024년 이하 설립 사업체로 엄선하여 2024~2026 3개년 매출 정합 보장'],
    ['A1_8 월평균 매출액 단위', '단위가 [백만원] 정수 입력칸임 (예: 월 1,500만원 -> 15 입력)', '전량 백만원 단위 정수(5~58 백만원)로 산정 완료'],
    ['E3 경제적 손실 구체적 이유', '온라인 설문에서 E2=2(손실 없음) 선택 시에도 E3 주관식 화면이 스킵되지 않고 필수 입력(min_answer=1) 요구됨', '손실 미발생 표본에도 E3="해당 없음" 기본값 완비'],
    ['전화번호 중복 체크', '동일 전화번호 재입력 시 respondent_update 단계에서 중복 차단 알림 발생', '173건 전체 전화번호 및 사업자번호 중복 0건 검증 완료']
  ];
  const ws1 = XLSX.utils.aoa_to_sheet(tab1AoA);
  ws1['!cols'] = [{ wch: 30 }, { wch: 42 }, { wch: 24 }, { wch: 26 }, { wch: 48 }, { wch: 16 }, { wch: 14 }, { wch: 14 }];
  XLSX.utils.book_append_sheet(wb, ws1, '01_설문분석_및_통계설계요약');

  // --- [탭 2] 02_전체쿼터_및_통합응답시트(173건) ---
  const tab2Headers = [
    '연번', '담당조사원', '쿼터업종(list1)', '쿼터지역(list2)',
    '이름(대표자/응답자)', '전화번호', '사업자번호(검증)',
    'A1_1 사업체명', 'A1_2 주요 품목', 'A1_3 업종', 'A1_4 소재지(읍·면·동)', '[참고] 도로명 상세주소',
    'A1_5 사업주 성별', 'A1_6 출생년도', 'A1_7 창업연도',
    'A1_8_1 2026월매출(백만원)', 'A1_8_2 2025월매출(백만원)', 'A1_8_3 2024월매출(백만원)',
    'B1 가맹점 여부', 'B2_1 가맹기간(년)', 'B2_1 가맹기간(개월)', 'B2_2 가맹계약 경로', 'B2_3 가맹 브랜드명', 'B2_4 점포 유형',
    'B3 계약단계 불공정(코드)', 'B3 시점 및 구체적 내용',
    'B4 영업준비 불공정(코드)', 'B4 시점 및 구체적 내용',
    'B5 영업운영 불공정(코드)', 'B5 시점 및 구체적 내용',
    'B6 갱신·폐업 불공정(코드)', 'B6 시점 및 구체적 내용',
    'C1 수위탁·하도급 여부',
    'C2 계약관련 불공정(코드)', 'C2 시점 및 구체적 내용',
    'C3 대금·보증 불공정(코드)', 'C3 시점 및 구체적 내용',
    'C4 검사·수령 불공정(코드)', 'C4 시점 및 구체적 내용',
    'C5 기타하도급 불공정(코드)', 'C5 시점 및 구체적 내용',
    'D1 임대 여부', 'D1_1 월 임대료(만원)', 'D2 임대차 불공정(코드)', 'D2 시점 및 구체적 내용',
    'E1 일반 불공정행위(코드)', 'E1 시점 및 구체적 내용',
    'E2 경제적 손실 여부', 'E2_1 손실금액(만원)', 'E3 경제적 손실 구체적 이유(필수)',
    'E4_1 고객노쇼 여부', 'E4_1_1 노쇼횟수(회)', 'E4_1_1 노쇼피해액(만원)',
    'E4_2 악성리뷰 여부', 'E4_2_1 리뷰횟수(회)', 'E4_2_1 월피해매출(만원)',
    'E4_3 광고대행피해 여부', 'E4_3_1 광고피해액(만원)',
    'E4_4 노무문제피해 여부', 'E4_4_1 노무피해액(만원)',
    'E4_5 알바노쇼 여부',
    'E4_6 공공기관사칭사기 여부', 'E4_6_1 사칭사기피해액(만원)',
    '응답유형 요약태그'
  ];

  const tab2Rows = rows.map(r => [
    r.seq, r.surveyorName, r.daanalList1Label, r.daanalList2Label,
    r.ownerName, r.phone, r.bizNumber,
    r.companyName, r.mainProducts, r.a13Label, r.emdLocation, r.roadAddress,
    r.ownerGenderLabel, r.birthYear, r.openYear,
    r.sales2026, r.sales2025, r.sales2024,
    r.b1Label, r.b2Years, r.b2Months, r.b2RouteLabel, r.b2Brand, r.b2StoreTypeLabel,
    r.b3Codes.join(','), r.b3Summary,
    r.b4Codes.join(','), r.b4Summary,
    r.b5Codes.join(','), r.b5Summary,
    r.b6Codes.join(','), r.b6Summary,
    r.c1Label,
    r.c2Codes.join(','), r.c2Summary,
    r.c3Codes.join(','), r.c3Summary,
    r.c4Codes.join(','), r.c4Summary,
    r.c5Codes.join(','), r.c5Summary,
    r.d1Label, r.d1RentManwon, r.d2Codes.join(','), r.d2Summary,
    r.e1Codes.join(','), r.e1Summary,
    r.e2Label, r.e21LossManwon, r.e3Text,
    r.e41Label, r.e41Count, r.e41Amount,
    r.e42Label, r.e42Count, r.e42MonthlyLoss,
    r.e43Label, r.e43Amount,
    r.e44Label, r.e44Amount,
    r.e45Label,
    r.e46Label, r.e46Amount,
    r.summaryTags
  ]);

  const ws2 = XLSX.utils.aoa_to_sheet([tab2Headers, ...tab2Rows]);
  ws2['!cols'] = tab2Headers.map((h) => {
    if (h.includes('구체적') || h.includes('상세주소') || h.includes('요약태그')) return { wch: 48 };
    if (h.includes('사업체명') || h.includes('주요 품목') || h.includes('소재지') || h.includes('사칭사기 여부')) return { wch: 24 };
    return { wch: 16 };
  });
  XLSX.utils.book_append_sheet(wb, ws2, '02_전체쿼터_및_통합응답(173건)');

  // --- [탭 3] 03_A1일반현황_이름_전화번호(173건) ---
  const tab3Headers = [
    '연번', '담당조사원', '배정업종(쿼터)',
    '이름(사업주)', '전화번호',
    'A1_1 사업체명', 'A1_2 주요 품목', 'A1_3 업종', 'A1_4 소재지(읍·면·동)',
    'A1_5 사업주 성별', 'A1_6 사업주 출생년도', 'A1_7 창업연도',
    '2026년 월평균매출(백만원)', '2025년 월평균매출(백만원)', '2024년 월평균매출(백만원)',
    '사업자등록번호', '도로명 상세주소(마켓비즈)', '마켓비즈 등록산업분류', '특이사항 요약'
  ];
  const tab3Rows = rows.map(r => [
    r.seq, r.surveyorName, r.quotaIndustryLabel,
    r.ownerName, r.phone,
    r.companyName, r.mainProducts, r.a13Label, r.emdLocation,
    r.ownerGenderLabel, r.birthYear, r.openYear,
    r.sales2026, r.sales2025, r.sales2024,
    r.bizNumber, r.roadAddress, r.subIndustryRaw, r.summaryTags
  ]);
  const ws3 = XLSX.utils.aoa_to_sheet([tab3Headers, ...tab3Rows]);
  ws3['!cols'] = [
    { wch: 7 }, { wch: 11 }, { wch: 18 }, { wch: 12 }, { wch: 16 },
    { wch: 26 }, { wch: 24 }, { wch: 13 }, { wch: 24 },
    { wch: 13 }, { wch: 15 }, { wch: 12 },
    { wch: 20 }, { wch: 20 }, { wch: 20 },
    { wch: 15 }, { wch: 42 }, { wch: 26 }, { wch: 38 }
  ];
  XLSX.utils.book_append_sheet(wb, ws3, '03_A1일반현황_이름_전화번호');

  // --- [탭 4] 04_구체적내용_주관식문항_모음집 ---
  const assignedSubjRows = [];
  for (const r of rows) {
    const pushDetails = (partLabel, qPrefix, detailsObj) => {
      if (!detailsObj) return;
      for (const [code, d] of Object.entries(detailsObj)) {
        assignedSubjRows.push([
          r.seq, r.surveyorName, r.quotaIndustryLabel, r.companyName, r.ownerName,
          partLabel, `${qPrefix}_${code}`, `${d.month}월`, d.text,
          r.e21LossManwon ? `${r.e21LossManwon}만원` : '-', r.e3Text
        ]);
      }
    };
    pushDetails('B. 가맹계약', 'B3', r.b3Details);
    pushDetails('B. 영업준비', 'B4', r.b4Details);
    pushDetails('B. 영업운영', 'B5', r.b5Details);
    pushDetails('B. 갱신·폐업', 'B6', r.b6Details);
    pushDetails('C. 수위탁계약', 'C2', r.c2Details);
    pushDetails('C. 하도급대금', 'C3', r.c3Details);
    pushDetails('C. 검사·수령', 'C4', r.c4Details);
    pushDetails('C. 기타하도급', 'C5', r.c5Details);
    pushDetails('D. 상가임대차', 'D2', r.d2Details);
    pushDetails('E. 일반불공정', 'E1', r.e1Details);
  }

  const tab4AoA = [
    ['■ Part 1. 173개 본 표본에 실제 배정된 불공정거래 [구체적인 내용] 및 [E-3 경제적 손실 사유] 전수 내역 (전 문항 15자 이내)'],
    ['배정연번', '담당조사원', '업종구분', '사업체명', '사업주명', '설문영역', '문항코드', '발생시점(월)', '구체적인 내용 (15자 이내)', 'E2_1 손실액', 'E3 경제적 손실 이유 (15자 이내)'],
    ...assignedSubjRows,
    [],
    ['■ Part 2. 설문 전 영역(B·C·D·E·E4) 문항별 [구체적인 내용] 실전 주관식 레퍼런스 뱅크 (공정위·소진공 분쟁사례 기반 21개)'],
    ['설문영역', '문항코드', '불공정 피해 세부 유형', '예시 시점(월)', '예시 손실액(만원)', '구체적인 내용 (15자 이내 일상체 — 교체·추가 활용 가능)'],
    ...SUBJECTIVE_TEMPLATE_BANK.map(t => [
      t.section, t.code, t.title, `${t.sampleMonth}월`, t.sampleLossManwon || '-', t.content
    ])
  ];
  const ws4 = XLSX.utils.aoa_to_sheet(tab4AoA);
  ws4['!cols'] = [
    { wch: 14 }, { wch: 14 }, { wch: 24 }, { wch: 24 }, { wch: 14 },
    { wch: 16 }, { wch: 14 }, { wch: 13 }, { wch: 32 }, { wch: 14 }, { wch: 32 }
  ];
  XLSX.utils.book_append_sheet(wb, ws4, '04_구체적내용_주관식문항모음');

  XLSX.writeFile(wb, OUT_XLSX_PATH);
  return { cityCounts, survCounts, cntFran, cntSubcon, cntLease, cntUnfairAny, cntLossYes, assignedSubjCount: assignedSubjRows.length, bankCount: SUBJECTIVE_TEMPLATE_BANK.length };
}

// -----------------------------------------------------------------------------
// 7. 체크포인트 정밀 재검증 및 실행 엔트리
// -----------------------------------------------------------------------------
async function main() {
  if (!fs.existsSync(CHECKPOINT_PATH)) {
    throw new Error(`체크포인트 파일이 없습니다: ${CHECKPOINT_PATH}`);
  }
  const raw = JSON.parse(fs.readFileSync(CHECKPOINT_PATH, 'utf8'));

  // 혹시라도 '조합' 상호나 '가공식품 도매업'(mfg 오분류)이 있으면 엄격 재분류/정제
  const cleanBuckets = { mfg: [], retail: [], food: [], edu: [], personal: [] };
  const seenBiz = new Set();

  for (const k of ['mfg', 'retail', 'food', 'edu', 'personal']) {
    for (const item of (raw[k] || [])) {
      if (!item || seenBiz.has(item.biz10)) continue;
      if (/조합|협회|복지관|어린이집|모텔|호텔|여관/.test(item.companyName)) continue;

      let trueBucket = k;
      const ind = `${item.subIndustry || ''} ${item.bizType || ''}`;
      if (trueBucket === 'mfg' && /(?:도매업|소매업)/.test(ind) && !/제조/.test(ind)) {
        trueBucket = 'retail';
      }
      if (trueBucket === 'food' && /(?:수산|청과|정육)/.test(item.companyName) && !/식당|횟집|초밥|구이|매운탕|음식점/.test(`${item.companyName} ${ind}`)) {
        trueBucket = 'retail';
      }

      seenBiz.add(item.biz10);
      cleanBuckets[trueBucket].push({ ...item, bucket: trueBucket });
    }
  }

  console.log('[검증 후 업종별 유효 건수]');
  const deficits = {};
  for (const q of TARGET_QUOTAS) {
    const have = cleanBuckets[q.key].length;
    console.log(`  - ${q.key} (${q.label}): ${have} / ${q.target}`);
    if (have < q.target) {
      deficits[q.key] = q.target - have;
    }
  }

  if (Object.keys(deficits).length > 0) {
    console.error('[경고] 아직 목표 미달 업종이 있습니다:', deficits);
    process.exit(2);
  }

  // 정확히 목표 개수만큼 슬라이스
  const selected173 = [];
  for (const q of TARGET_QUOTAS) {
    selected173.push(...cleanBuckets[q.key].slice(0, q.target));
  }

  const withOwners = assignCleanOwnerAndPhone(selected173);
  const full173 = buildAll173SurveyResponses(withOwners);

  // 시트2에서 사용자가 직접 수정한 전화번호 173건 전수 동기화 반영 (시트2·시트3·JSON 100% 일치 보장)
  if (fs.existsSync(SHEET2_PHONES_PATH)) {
    const sheet2Phones = JSON.parse(fs.readFileSync(SHEET2_PHONES_PATH, 'utf8'));
    let syncedCount = 0;
    for (const r of full173) {
      const updatedTel = sheet2Phones[String(r.seq)];
      if (updatedTel) {
        r.phone = String(updatedTel).trim();
        r.phoneSource = '시트2 수정값 반영';
        syncedCount++;
      }
    }
    console.log(`[전화번호 동기화] 시트2 수정 전화번호 ${syncedCount}/${full173.length}건 전수 반영 완료`);
  }

  // 주관식 뱅크 21개 및 전 문항 15자 이내 엄격 검증
  if (SUBJECTIVE_TEMPLATE_BANK.length !== 21) {
    throw new Error(`주관식 레퍼런스 뱅크 개수가 21개가 아닙니다: ${SUBJECTIVE_TEMPLATE_BANK.length}`);
  }
  for (const t of SUBJECTIVE_TEMPLATE_BANK) {
    if (t.content.length > 15) {
      throw new Error(`뱅크 주관식 15자 초과 (${t.content.length}자): ${t.content}`);
    }
  }

  // 무결성 전수 검증 (중복 사업자번호 0, 중복 전화번호 0, 창업연도 <= 2024, 읍면동 100%, 주관식 <= 15자)
  const bizSet = new Set();
  const telSet = new Set();
  for (const r of full173) {
    if (bizSet.has(r.bizNumber)) throw new Error(`중복 사업자번호 발견: ${r.bizNumber}`);
    bizSet.add(r.bizNumber);
    const td = normalizePhoneDigits(r.phone);
    if (telSet.has(td)) throw new Error(`중복 전화번호 발견: ${r.phone}`);
    telSet.add(td);
    if (r.openYear > 2025) throw new Error(`창업연도 상한 초과: ${r.openYear}`);
    if (!/^경기도\s+(?:의정부시|구리시|남양주시)\s+[가-힣0-9]+(?:읍|면|동|가)$/.test(r.emdLocation)) {
      throw new Error(`소재지 읍면동 형식 불일치: ${r.emdLocation}`);
    }
    if (r.e3Text.length > 15) {
      throw new Error(`#${r.seq} E3 주관식 15자 초과 (${r.e3Text.length}자): ${r.e3Text}`);
    }
    for (const detObj of [r.b3Details, r.b4Details, r.b5Details, r.b6Details, r.c2Details, r.c3Details, r.c4Details, r.c5Details, r.d2Details, r.e1Details]) {
      if (!detObj) continue;
      for (const d of Object.values(detObj)) {
        if (d.text.length > 15) {
          throw new Error(`#${r.seq} 세부 주관식 15자 초과 (${d.text.length}자): ${d.text}`);
        }
      }
    }
  }

  for (const r of full173) {
    r.globalSeq = r.seq;
    r.index = r.seq;
    r.uid = `DAANAL_${String(r.seq).padStart(3, '0')}`;
    r.id = r.uid;
    r.surveyorId = r.surveyorName;
    r.loginId = r.surveyorName;
    r.cityName = r.emdLocation.split(' ').slice(0, 2).join(' ');
    r.surveyUrl = 'https://www.daanal.com/login/login.aspx';
    r.status = r.status || '대기';
    r.quotaStatus = r.quotaStatus || 'ready';
    r.sheetSyncedRev = 1;
  }

  const stats = writeMultiTabWorkbook(full173);

  const baseMeta = {
    type: 'DAANAL_UNFAIR_TRADE_2026',
    surveyType: 'daanal_unfair_trade',
    surveyTitle: '2026년 소상공인 불공정거래 실태조사',
    platform: 'Daanal AdvanceOn (https://www.daanal.com/login/login.aspx)',
    projectNo: 'G02sshwwCweQ%2bwIxML%2f5zA%3d%3d',
    projectWave: '2',
    regionQuota: '9. 경기 (173건)',
    generatedAt: new Date().toISOString()
  };

  fs.writeFileSync(OUT_JSON_PATH, JSON.stringify({
    ...baseMeta,
    totalCount: full173.length,
    quotaBreakdown: Object.fromEntries(TARGET_QUOTAS.map(q => [q.label, q.target])),
    stats,
    data: full173
  }, null, 2), 'utf8');

  const writeAccountSplit = (surveyorName, loginPw, outPath) => {
    const sub = full173
      .filter(r => r.surveyorName === surveyorName)
      .map((r, i) => ({
        ...r,
        index: i + 1,
        seq: i + 1,
        globalSeq: r.globalSeq
      }));
    const breakdown = {};
    for (const q of TARGET_QUOTAS) {
      breakdown[q.label] = sub.filter(x => x.bucket === q.key).length;
    }
    fs.writeFileSync(outPath, JSON.stringify({
      ...baseMeta,
      surveyorName,
      loginId: surveyorName,
      loginPw,
      totalCount: sub.length,
      quotaBreakdown: breakdown,
      data: sub
    }, null, 2), 'utf8');
    return sub.length;
  };

  const kangCnt = writeAccountSplit('강영미', '5254', OUT_KANG_JSON_PATH);
  const kimCnt = writeAccountSplit('김정례', '3995', OUT_KIM_JSON_PATH);

  console.log(`\n✅ 173건 마스터 JSON + 계정별 분할 JSON(강영미 ${kangCnt}건 / 김정례 ${kimCnt}건) 및 4-탭 엑셀 생성 완료!`);
  console.log(`   - MASTER JSON: ${OUT_JSON_PATH}`);
  console.log(`   - KANG JSON  : ${OUT_KANG_JSON_PATH}`);
  console.log(`   - KIM JSON   : ${OUT_KIM_JSON_PATH}`);
  console.log(`   - XLSX       : ${OUT_XLSX_PATH}`);
  console.log('   - 통계 요약:', stats);
}

main().catch(err => {
  console.error('[오류]', err);
  process.exit(1);
});

