/**
 * [KMAC 2027년 K-BPI 조사 - 전 산업군(250개 코드북 + 확장 사전) 일상 생활사용 빈도 기반 '구입경험 있음(있다)' 비중 설정 엔진]
 *
 * 핵심 기준:
 * - 국민 일상 필수재(스마트폰, 편의점, 생수, 치약, 칫솔, 택배, 오픈마켓 등): 100% 있다 (0% 없다)
 * - 보편 식음료·유통·결제·필수가전(라면, 우유, 베이커리, 커피, 은행, 배달앱 등): 85~95% 있다 (5~15% 없다)
 * - 일반 선택 소비재(영양제, 항공, 숙박앱, 패밀리레스토랑, 보험, 승용차 등): 55~75% 있다 (25~45% 없다)
 * - 부분 이용 품목(로봇청소기, 식기세척기, 안마의자, 알뜰폰, 렌터카, 워터파크 등): 35~50% 있다 (50~65% 없다)
 * - 저빈도 생활·특수 품목 [사용자 기준 80% 없다 = 20% 있다]:
 *   친환경페인트(20%), 은퇴설계금융서비스(20%), 한정판거래(리셀) 플랫폼(20%), 비즈니스호텔(20%), 스마트학습(20%),
 *   창호재·벽지·바닥재·욕실리모델링·요소수·담배·미용의료플랫폼·초등교육·온라인외국어학원 등(15~25%)
 * - 희소·특수계층 품목 [사용자 기준 90% 없다 = 10% 있다]:
 *   브랜드학원/학원(10%), 에너지젤(10%), 사이버대학(8%), 전기자동차(12%), 전기차 충전 서비스(10%), 사회공헌(10%) 등
 * - 초희소 품목 [사용자 기준 95% 없다 = 5% 있다]:
 *   펫보험(반려견/반려묘보험)(5%), 구호개발단체(NGO)(5%), 홈플랫폼(주거생활 편의APP)(5%), 프리미엄아파트(5%),
 *   프라이빗뱅킹(5%), 시니어리빙케어(5%), 시니어케어서비스(5%), 모터사이클(5%) 등
 */

export const KBPI_CATEGORY_YES_RATES = {
  // === [Tier S] 100% 있다 (0% 없다) — 전 국민 일상 필수재 ===
  '스마트폰': 100,
  '편의점': 100,
  '생수': 100,
  '치약': 100,
  '칫솔': 100,
  '이동통신서비스': 100,
  '택배서비스': 100,
  '오픈마켓': 100,
  '화장지': 100,

  // === [Tier A+] 92~96% 있다 (4~8% 없다) — 보편적 일상 식음료·생활유통·금융·기본가전 ===
  '은행': 96,
  '모바일뱅킹': 95,
  '간편결제(페이,앱카드)서비스': 95,
  '통합금융플랫폼': 94,
  '체크카드': 94,
  '초고속인터넷': 94,
  '세탁세제': 95,
  '섬유유연제': 92,
  '샴푸': 95,
  '우유': 94,
  '국물라면': 95,
  '비빔/볶음라면': 92,
  '즉석밥': 94,
  '과자': 95,
  '아이스크림': 95,
  '참치캔': 94,
  '조미김': 94,
  '식용유': 94,
  '장류': 92,
  '냉동만두': 92,
  '탄산음료': 92,
  '베이커리(제과/제빵점)': 95,
  '대형커피전문점': 94,
  '저가형커피전문점': 94,
  '패스트푸드점': 94,
  '치킨전문점': 95,
  '브랜드치킨전문점': 95,
  '대형할인점': 95,
  '대형슈퍼마켓': 92,
  '백화점': 90,
  'OTT플랫폼': 92,
  'TV': 95,
  '냉장고': 96,
  '밥솥': 94,
  '일반청소기': 92,
  '드럼세탁기': 90,
  '에어컨': 92,
  '해열진통제': 95,
  '감기약': 94,
  '소화제': 92,
  '상처/흉터치료제': 92,
  '밀폐용기': 92,
  '주방용품': 92,

  // === [Tier A] 80~88% 있다 (12~20% 없다) — 대중적 고빈도 소비재 ===
  '배달앱': 88,
  '신용카드': 88,
  '인터넷전문은행': 85,
  '도시가스': 88,
  '엘리베이터': 88,
  '디지털도어락': 84,
  '헤어&뷰티샵': 88,
  '헤어&뷰티브랜드샵': 88,
  '떠먹는 요구르트': 86,
  '가공우유': 84,
  '주스': 86,
  '김치': 82,
  '냉장/냉동육': 88,
  '농산물': 86,
  '축산물': 86,
  '수산물': 85,
  '수산가공식품': 85,
  '냉동국물': 80,
  '상온국물': 80,
  '자연조미료': 80,
  '파스타소스': 78,
  '참치액': 75,
  '텀블러': 85,
  '캐주얼웨어': 85,
  '캐주얼화': 85,
  'SPA': 85,
  '스포츠웨어': 85,
  '언더웨어/란제리': 85,
  '소염진통제': 82,
  '자양강장제': 82,
  '점안액(인공눈물)': 78,
  '종합문구': 82,
  '인터넷서점': 80,
  '중고거래플랫폼': 80,
  '뷰티플랫폼': 80,
  '정수기': 80,
  '가정용보일러': 80,
  '가스레인지': 75,
  '랜드마크': 85,

  // === [Tier B] 55~75% 있다 (25~45% 없다) — 일반 라이프스타일 소비재 ===
  '두유': 74,
  '기능성 마시는 요구르트': 75,
  '그릭요거트': 62,
  '에너지드링크': 65,
  '유산균제품': 76,
  '종합영양제': 75,
  '건강식품': 72,
  '프리미엄고함량비타민': 60,
  '단백질 보충제': 55,
  '위장약(짜먹는현탁액)': 68,
  '변비약': 55,
  '김치냉장고': 75,
  '공기청정기': 75,
  '비데': 74,
  '복합오븐': 65,
  '전기레인지(인덕션)': 65,
  '의류건조기': 65,
  '가정용제습기': 60,
  '커피머신': 58,
  '노트북컴퓨터': 78,
  '블루투스이어폰': 78,
  '모빌리티(택시)': 76,
  '생성형 AI': 72,
  '온라인패션플랫폼': 74,
  '복합쇼핑몰': 78,
  '전자전문점': 75,
  '패밀리레스토랑': 72,
  '홈패션(침구류)': 74,
  '리빙SPA': 76,
  '가정용가구': 74,
  '침대': 75,
  '소주': 68,
  '맥주': 72,
  '전통주(막걸리)': 55,
  '숙취해소': 55,
  '더마코스메틱': 65,
  'K-Beauty(스킨케어)': 68,
  'K-Beauty(색조화장품)': 55,
  '여성화장품': 58,
  '남성화장품': 55,
  '탈모샴푸': 58,
  '비즈니스캐주얼': 65,
  '정장': 60,
  '남성정장구두': 55,
  '여성정장구두': 55,
  '애슬레저웨어': 58,
  '패션주얼리전문점': 55,
  '종합숙박예약플랫폼': 70,
  '저비용항공(LCC)': 68,
  '항공(FSC)': 62,
  '테마파크': 65,
  '박물관': 60,
  '미술관': 55,
  'IPTV(인터넷TV)': 72,
  '생명보험': 65,
  '장기보험': 65,
  '증권회사': 60,
  '다이렉트자동차보험': 58,
  '승용차': 65,
  '일반 승용차(일반 세단, 해치백)': 58,
  'SUV': 58,
  '주유소': 68,
  '휘발유': 68,
  '휴게소': 72,
  '내비게이션': 70,
  '블랙박스': 60,
  '자동차정비/관리': 60,
  '승용차타이어': 58,
  '타이어전문점': 56,
  '자동차용품': 56,
  '건강검진센터': 65,
  '종합병원': 65,
  '아파트': 62,

  // === [Tier C] 35~50% 있다 (50~65% 없다) — 부분 이용 품목 ===
  '건강간편식': 48,
  'K-Fragrance(향수, 디퓨저)': 50,
  '식기세척기': 45,
  '로봇청소기': 45,
  '의류관리기': 42,
  '의류관리서비스': 48,
  '가전렌탈서비스': 45,
  '스마트워치/밴드': 45,
  '알뜰폰(MVNO)': 35,
  '음식물처리기': 35,
  '안마의자': 35,
  '콘도/리조트': 50,
  '워터파크': 48,
  '지역축제': 48,
  '여행사': 48,
  '면세점': 50,
  '대형호텔': 40,
  '고속버스': 48,
  'TV홈쇼핑': 45,
  '전자책/오디오북 플랫폼': 45,
  '부동산플랫폼': 48,
  '채용 플랫폼': 48,
  '렌터카': 45,
  '자동차배터리': 45,
  '엔진오일': 45,
  '아토피케어제품': 42,
  '다이어트 유산균': 40,
  '여성유산균(질건강유산균)': 38,
  '병원예약/비대면진료 플랫폼': 45,
  '한방병원': 40,
  '지역거점 종합병원': 35,
  '방범보안서비스': 35,
  '사무용복합기': 35,
  '금융지주(그룹)': 40,
  '연예기획사': 35,
  '빔프로젝터': 30,

  // === [Tier D] 15~25% 있다 (75~85% 없다) — 사용자 지정 '80% 없다(20% 있다)' 핵심 품목군 ===
  '친환경페인트': 20,              // 사용자 지정: 80% 없다
  '은퇴설계금융서비스': 20,        // 사용자 지정: 80% 없다
  '한정판거래(리셀) 플랫폼': 20,   // 사용자 지정: 80% 없다
  '비즈니스호텔': 20,              // 사용자 지정: 80% 없다
  '스마트학습': 20,                // 사용자 지정: 80% 없다
  '펫푸드(반려견/반려묘사료)': 25,
  '담배': 20,
  '궐련형전자담배': 15,
  '가상자산거래소': 22,
  '카셰어링': 25,
  '중고차플랫폼': 25,
  '뷰티케어가전': 20,
  'AI 외국어 학습 서비스': 20,
  '온라인외국어학원': 20,
  '초등교육서비스': 20,
  '유아교육서비스': 15,
  '중고등교재': 20,
  '학생교복': 15,
  '창호재': 20,
  '벽지': 20,
  '가정용바닥재': 20,
  '욕실위생도기': 20,
  '욕실리모델링': 18,
  '스마트홈네트워크시스템(홈오토/도어폰)': 20,
  '요소수': 20,
  '임플란트': 22,
  '탈모치료제': 15,
  '팬덤플랫폼': 20,
  'e-Sports(프로게임단)': 22,
  '미용의료 플랫폼': 20,
  '지방은행': 15,

  // === [Tier E] 8~15% 있다 (85~92% 없다) — 사용자 지정 '10% 있다(90% 없다)' 학원·고관여 특수군 ===
  '학원': 10,                      // 사용자 지정: 10% 있다 (90% 없다)
  '브랜드학원': 10,                // 사용자 지정: 10% 있다 (90% 없다)
  '오프라인외국어학원': 12,
  'AI 학습 문제 풀이 플랫폼': 12,
  '사이버대학': 8,
  '에너지젤(파워젤)': 10,
  '수입승용차': 15,
  '전기자동차': 12,
  '전기차 충전 서비스': 10,
  '척추의료기기': 12,
  '환기청정기': 10,
  '금거래소': 12,
  '프리미엄 유모차': 10,
  '사회공헌': 10,

  // === [Tier F] 5~8% 있다 (92~95% 없다) — 사용자 지정 '95% 없다(5% 있다)' 초희소 품목군 ===
  '펫보험(반려견/반려묘보험)': 5,        // 사용자 지정: 95% 없다
  '구호개발단체(NGO)': 5,                // 사용자 지정: 95% 없다
  '홈플랫폼(주거생활 편의APP)': 5,       // 사용자 지정: 95% 없다
  '프리미엄아파트': 5,                   // 사용자 지정: 95% 없다
  '프라이빗뱅킹': 5,
  '프리미엄 승용차(럭셔리 세단)': 8,
  '시니어리빙케어': 5,
  '시니어케어서비스': 5,
  '환자영양식': 8,
  '비만치료제': 8,
  '모터사이클': 5,

  // === 확장 사전 40개 일반 카테고리 호환 ===
  '라면': 95,
  '발효유': 86,
  '캔커피': 85,
  '커피전문점': 95,
  '피자전문점': 88,
  '패스트푸드': 94,
  '베이커리': 95,
  '건강기능식품': 75,
  '숙취해소제': 55,
  '무선청소기': 90,
  '노트북': 78,
  '세탁기': 92,
  '전기밥솥': 94,
  '운동화': 92,
  '아웃도어': 80,
  'SPA브랜드': 85,
  '헬스앤뷰티스토어': 85,
  '온라인쇼핑몰': 98,
  'OTT': 92,
  '이동통신': 100,
  '증권': 60,
  '손해보험': 65,
  '타이어': 58,
  '항공사': 68,
  '택배': 100,
  '전문병원': 45,
  '홈쇼핑': 45,
  '호텔': 40,
  '자동차': 65,
  '학습지': 20,
  '온라인교육': 20,
  '영화관': 88,
  'IPTV': 72,
  '간편결제': 95
};

const TEEN_HARD_NONE_KEYWORDS = [
  '소주', '맥주', '위스키', '와인', '막걸리', '전통주', '주류', '숙취', '담배', '전자담배',
  '승용차', 'SUV', '수입차', '전기차', '중고차', '타이어', '주유소', '휘발유', '충전', '내비게이션', '블랙박스', '렌터카', '카셰어링', '요소수', '자동차', '엔진오일',
  '운전자보험', '생명보험', '손해보험', '장기보험', '펫보험', '보험', '은퇴설계', '프라이빗뱅킹', '신용카드', '증권', '금융지주', '가상자산', '금거래소',
  '사이버대학', '초등교육', '유아교육', '유모차', '시니어',
  '음식물처리기', '김치냉장고', '식기세척기', '비데', '정수기', '안마의자', '척추의료기기', '보일러', '환기청정기', '전기레인지', '가스레인지', '복합오븐', '가전렌탈',
  '창호', '벽지', '바닥재', '페인트', '욕실', '스마트홈네트워크', '홈플랫폼', '방범보안', '아파트', '도시가스',
  '건강검진센터', '임플란트', '비만치료제', '탈모치료제', '환자영양식', '구호개발단체', 'NGO', '사회공헌'
];

const MALE_HARD_NONE_CATEGORIES = new Set([
  '여성화장품',
  '여성정장구두',
  '여성유산균(질건강유산균)',
  '미용의료 플랫폼'
]);

const FEMALE_HARD_NONE_CATEGORIES = new Set([
  '남성화장품',
  '남성정장구두'
]);

function normalizeCatLookupKey(raw = '') {
  return String(raw || '')
    .replace(/[\s()[\]{}·•,./'"`’‘“”_-]+/g, '')
    .toLowerCase()
    .trim();
}

const NORMALIZED_RATE_LOOKUP = new Map(
  Object.entries(KBPI_CATEGORY_YES_RATES).map(([k, v]) => [normalizeCatLookupKey(k), v])
);

function lookupRateOverride(categoryName = '', rateOverrides = null) {
  if (!rateOverrides) return null;
  const raw = String(categoryName || '').trim();
  if (!raw) return null;
  const stripped = raw.replace(/브랜드$/g, '').trim();
  const norm1 = normalizeCatLookupKey(raw);
  const norm2 = normalizeCatLookupKey(stripped);

  const entries = rateOverrides instanceof Map
    ? Array.from(rateOverrides.entries())
    : (typeof rateOverrides === 'object' ? Object.entries(rateOverrides) : []);

  for (const [k, v] of entries) {
    const num = Number(v);
    if (isNaN(num)) continue;
    const clamped = Math.max(0, Math.min(100, Math.round(num)));
    const keyTrim = String(k || '').trim();
    if (keyTrim === raw || keyTrim === stripped) return clamped;
    const keyNorm = normalizeCatLookupKey(keyTrim);
    if (keyNorm && (keyNorm === norm1 || keyNorm === norm2)) return clamped;
  }
  return null;
}

/**
 * 산업군별 목표 '구입경험 있음(있다)' 비중(0~100%) 조회
 * - 시트 [비중설정] 탭 오버라이드(rateOverrides)가 있으면 최우선 반영
 */
export function getKbpiCategoryTargetYesRate(categoryName = '', fallbackYesRate = 75, rateOverrides = null) {
  const ov = lookupRateOverride(categoryName, rateOverrides);
  if (ov !== null) return ov;

  const raw = String(categoryName || '').trim();
  if (!raw) return fallbackYesRate;
  if (KBPI_CATEGORY_YES_RATES[raw] !== undefined) return KBPI_CATEGORY_YES_RATES[raw];

  const stripped = raw.replace(/브랜드$/g, '').trim();
  if (KBPI_CATEGORY_YES_RATES[stripped] !== undefined) return KBPI_CATEGORY_YES_RATES[stripped];

  const norm1 = normalizeCatLookupKey(raw);
  if (NORMALIZED_RATE_LOOKUP.has(norm1)) return NORMALIZED_RATE_LOOKUP.get(norm1);

  const norm2 = normalizeCatLookupKey(raw.replace(/브랜드/g, ''));
  if (NORMALIZED_RATE_LOOKUP.has(norm2)) return NORMALIZED_RATE_LOOKUP.get(norm2);

  return fallbackYesRate;
}

export function describeKbpiUsageRateTier(yesRate = 75) {
  const r = Number(yesRate);
  if (r >= 98) return '필수 생활재 (100% 있다)';
  if (r >= 88) return '고빈도 대중재 (88~96% 있다)';
  if (r >= 70) return '보편 소비재 (70~87% 있다)';
  if (r >= 50) return '중빈도 일반재 (50~69% 있다)';
  if (r >= 30) return '선택 내구/서비스 (30~49% 있다)';
  if (r >= 15) return '저빈도 특수군 (~80% 없다)';
  if (r >= 9) return '고관여/학원군 (~90% 없다)';
  if (r >= 1) return '초희소 품목군 (~95% 없다)';
  return '전원 미이용 (100% 없다)';
}

export function describeKbpiCategoryDemographicRule(categoryName = '') {
  const cat = String(categoryName || '').trim();
  const stripped = cat.replace(/브랜드$/g, '').trim();
  if (MALE_HARD_NONE_CATEGORIES.has(cat) || MALE_HARD_NONE_CATEGORIES.has(stripped)) {
    return '여성 전용 (남성 100% 없음)';
  }
  if (FEMALE_HARD_NONE_CATEGORIES.has(cat) || FEMALE_HARD_NONE_CATEGORIES.has(stripped)) {
    return '남성 전용 (여성 100% 없음)';
  }
  const rules = [];
  if (TEEN_HARD_NONE_KEYWORDS.some(kw => cat.includes(kw) || stripped.includes(kw))) {
    rules.push('10대 100% 없음');
  }
  if (/은퇴설계|시니어|프라이빗뱅킹|임플란트|척추의료/.test(cat)) {
    rules.push('50~60대 우선 배정');
  } else if (/스마트학습|초등교육|유아교육|어린이|유모차/.test(cat)) {
    rules.push('유자녀 기혼 전용');
  } else if (/학원|중고등교재|학생교복|문제\s*풀이/.test(cat) && !/외국어/.test(cat)) {
    rules.push('10대 학생·유자녀 학부모 전용');
  } else if (/리셀|한정판|팬덤|e-Sports|가상자산|카셰어링/.test(cat)) {
    rules.push('10~30대 우선 배정');
  } else if (/페인트|창호|벽지|바닥재|욕실|아파트|식기세척기|음식물처리기/.test(cat)) {
    rules.push('30대+ 기혼 가구 우선 배정');
  }
  return rules.length > 0 ? rules.join(' · ') : '전 연령·성별 고른 배분';
}

/**
 * 특정 응답자(연령·성별·혼인·자녀·학생여부)에게 물리적/논리적으로 구입경험이 100% 불가한 품목인지 판정
 * - ZQ1~ZQ5_2 통계 배경변인(미혼/자녀 해당사항 없음/대학생)과 앞선 구입경험 응답 간의 모순을 원천 차단
 */
export function isHardNoneForRespondent(
  categoryName = '',
  {
    age = 30,
    ceoAge,
    ageGroup = '',
    gender = '',
    ceoGender = '',
    maritalStatus = '',
    childrenCount = '',
    job = '',
    householdIncome = '',
    teenAutoNone = true
  } = {}
) {
  const cleanCat = String(categoryName || '').trim();
  const stripped = cleanCat.replace(/브랜드$/g, '').trim();
  const effAge = Number(age || ceoAge || 30);
  const cleanGender = String(gender || ceoGender || '').trim();
  const isTeen = String(ageGroup || '').includes('10대') || (effAge > 0 && effAge <= 19);

  if (isTeen && teenAutoNone !== false) {
    if (TEEN_HARD_NONE_KEYWORDS.some(kw => cleanCat.includes(kw) || stripped.includes(kw))) {
      return true;
    }
  }
  if (cleanGender.startsWith('남') && (MALE_HARD_NONE_CATEGORIES.has(cleanCat) || MALE_HARD_NONE_CATEGORIES.has(stripped))) {
    return true;
  }
  if (cleanGender.startsWith('여') && (FEMALE_HARD_NONE_CATEGORIES.has(cleanCat) || FEMALE_HARD_NONE_CATEGORIES.has(stripped))) {
    return true;
  }

  // 1) 성인(20세+)인데 미혼/비혼이거나 자녀가 '해당사항 없음(0명)'으로 확정된 경우:
  //    유모차·유아교육·초등교육·학생교복·중고등교재·스마트학습 '있음' 배정 원천 차단 (ZQ5·ZQ5_2와 100% 정합)
  const marTrim = String(maritalStatus || '').trim();
  const childTrim = String(childrenCount || '').trim();
  const explicitlyChildless =
    /^(미혼|비혼)$/.test(marTrim) ||
    (childTrim !== '' && /해당\s*사항\s*없음|해당없음|없음|^0(?:\.0+)?$/.test(childTrim));
  if (!isTeen && effAge >= 20 && explicitlyChildless) {
    if (/유모차|유아교육|초등교육|학생교복|중고등교재|스마트학습/.test(cleanCat)) {
      return true;
    }
  }

  // 2) 부모 연령 ↔ 자녀 학령기 물리적 정합성 (리체크 원천 차단):
  //    - 20~36세 성인 또는 55세+ 성인: 중고등교재·학생교복·입시학원('학원') '있음' 배제 (10대 본인 또는 37~54세 유자녀 학부모만 허용)
  //    - 48세+ 성인: 프리미엄 유모차·유아교육서비스 '있음' 배제 (28~47세 유자녀 가구만 허용)
  //    - 20~31세 성인 또는 53세+ 성인: 초등교육서비스·스마트학습 '있음' 배제 (32~52세 유자녀 가구 및 10대만 허용)
  if (!isTeen && effAge >= 20) {
    if ((effAge <= 36 || effAge >= 55) && (/학생교복|중고등교재/.test(cleanCat) || cleanCat === '학원' || stripped === '학원')) {
      return true;
    }
    if (effAge >= 48 && /유모차|유아교육/.test(cleanCat)) {
      return true;
    }
    if ((effAge <= 31 || effAge >= 53) && /초등교육|스마트학습/.test(cleanCat)) {
      return true;
    }
  }

  // 3) 연령·가구소득 ↔ 고자산/럭셔리 품목(프리미엄 승용차·수입승용차·프라이빗뱅킹·프리미엄아파트) 정합성:
  //    만 29세 이하 사회초년생 또는 월 가구소득 400만원 미만(200만원 미만 / 200~399만원)은 100% '없음' 처리
  const incTrim = String(householdIncome || '').trim();
  const isLowOrLowerMidIncome = incTrim !== '' && /200\s*만?\s*원?\s*미만|200\s*[~-]\s*399/.test(incTrim);
  if (/프리미엄\s*승용차|수입승용차|프라이빗뱅킹|프리미엄아파트/.test(cleanCat)) {
    if (effAge <= 29 || isLowOrLowerMidIncome) {
      return true;
    }
  }

  // 4) 연령 ↔ 시니어·은퇴설계·고령의료 품목 정합성:
  if (effAge <= 39 && /시니어케어|시니어리빙|은퇴설계/.test(cleanCat)) {
    return true;
  }
  if (effAge <= 34 && /임플란트|척추의료|환자영양식/.test(cleanCat)) {
    return true;
  }

  // 5) 미혼 대학생(25세 이하)인 경우: 자동차 부품·정비 및 주거 시공·시니어·은퇴설계 품목 '있음' 원천 차단
  const jobTrim = String(job || '').trim();
  if (effAge <= 25 && /대학생/.test(jobTrim) && (!marTrim || /미혼|비혼/.test(marTrim))) {
    if (/엔진오일|승용차타이어|타이어전문점|자동차배터리|요소수|자동차정비|보일러|창호재|벽지|가정용바닥재|친환경페인트|욕실리모델링|욕실위생도기|환기청정기|프리미엄아파트|임플란트|시니어|은퇴설계|프라이빗뱅킹/.test(cleanCat)) {
      return true;
    }
  }

  return false;
}

function hashDeterministicFloat(seedStr = '') {
  let h = 2166136261;
  const s = String(seedStr || 'kbpi_affinity');
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let state = Math.abs(h >>> 0) || 135792468;
  for (let w = 0; w < 3; w++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  }
  return state / 4294967296;
}

/**
 * 응답자 인구통계(연령·성별·결혼·자녀·직업·소득)와 품목 간 현실 이용 친화도 점수(0~100) 산출
 * - 부분 사용비율(예: 5%, 10%, 20%, 45%) 할당 시 실제 그 품목을 가장 쓸 법한 계층이 우선 '있음'으로 배정되도록 보정
 */
export function scoreRespondentCategoryAffinity(categoryName = '', respondent = {}) {
  if (isHardNoneForRespondent(categoryName, respondent)) {
    return -9999;
  }

  const cat = String(categoryName || '').trim();
  const age = Number(respondent.age || respondent.ceoAge || 30);
  const gender = String(respondent.gender || respondent.ceoGender || '').trim();
  const isFemale = gender.startsWith('여');
  const isMale = gender.startsWith('남');
  const isTeen = age <= 19 || String(respondent.ageGroup || '').includes('10대');
  const marital = String(respondent.maritalStatus || '').trim();
  const isMarried = marital.includes('기혼');
  const childStr = String(respondent.childrenCount || '').trim();
  const hasChildren = isMarried && childStr && !/없음|^0/.test(childStr);
  const job = String(respondent.job || '').trim();
  const income = String(respondent.householdIncome || '').trim();
  const uid = String(respondent.uid || respondent.seq || '');

  // 기본 결정론적 지터 (0 ~ 35점)
  let score = 50 + hashDeterministicFloat(`affinity_${uid}_${respondent.seq}_${cat}`) * 35;

  // 0) 프리미엄 승용차·수입승용차·프라이빗뱅킹·프리미엄아파트 -> 고소득(600~799 / 800만원 이상) 및 전문·관리·자영업 중장년 최우선
  if (/프리미엄\s*승용차|수입승용차|프라이빗뱅킹|프리미엄아파트/.test(cat)) {
    if (/800/.test(income)) score += 45;
    else if (/600\s*[~-]\s*799/.test(income)) score += 30;
    if (/전문직|관리직|자영업/.test(job)) score += 18;
    if (age >= 38) score += 15;
  }

  // 1) 학원·교재·교복·AI문제풀이 -> 10대 학생 및 유자녀 40대 학부모 최우선
  if (/학원|중고등교재|학생교복|문제\s*풀이/.test(cat) && !/외국어/.test(cat)) {
    if (isTeen) score += 45;
    else if (hasChildren && age >= 39 && age <= 52) score += 32;
    else score -= 25;
  }

  // 2) 스마트학습·초등교육·유아교육·유모차·비대면진료(똑닥) -> 유자녀 30~40대 기혼 가구 최우선
  if (/스마트학습|초등교육|유아교육|유모차|비대면진료/.test(cat)) {
    if (hasChildren && age >= 32 && age <= 46) score += 40;
    else if (isTeen && /스마트학습/.test(cat)) score += 25;
    else if (!isMarried) score -= 30;
  }

  // 3) 은퇴설계·프라이빗뱅킹·시니어·임플란트·척추의료·환자영양식·한방병원 -> 40~50대 중장년층 우선
  if (/은퇴설계|프라이빗뱅킹|시니어|임플란트|척추의료|환자영양식|한방병원|건강식품/.test(cat)) {
    if (age >= 50) score += 38;
    else if (age >= 40) score += 20;
    else if (age <= 29) score -= 30;
  }

  // 4) 한정판 리셀(크림)·팬덤·e-Sports·AI외국어·가상자산·카셰어링 -> MZ(10~30대) 우선
  if (/한정판거래|리셀|팬덤플랫폼|e-Sports|AI\s*외국어|가상자산|카셰어링/.test(cat)) {
    if (age >= 18 && age <= 34) score += 35;
    else if (age >= 50) score -= 28;
  }

  // 5) 친환경페인트·창호·벽지·바닥재·욕실·보일러·환기·홈플랫폼·프리미엄아파트 -> 기혼 30~50대 가구 우선
  if (/친환경페인트|창호재|벽지|바닥재|욕실|보일러|환기청정기|홈플랫폼|프리미엄아파트|식기세척기|음식물처리기|의류관리기/.test(cat)) {
    if (isMarried && age >= 32) score += 30;
    else if (age <= 26) score -= 25;
  }

  // 6) 비즈니스호텔·사무용복합기·채용플랫폼 -> 사무/관리/전문직 직장인 우선
  if (/비즈니스호텔|사무용복합기|채용\s*플랫폼/.test(cat)) {
    if (/사무|관리|전문|기술|자영업/.test(job) && age >= 25 && age <= 52) score += 28;
    else if (isTeen) score -= 35;
  }

  // 7) 색조·뷰티케어가전·미용의료·다이어트유산균·향수·주얼리·애슬레저 -> 여성 친화 가중치
  if (/색조화장품|뷰티케어가전|미용의료|다이어트\s*유산균|패션주얼리|애슬레저/.test(cat)) {
    if (isFemale) score += 30;
    else if (isMale) score -= 25;
  }

  // 8) 담배·전자담배·모터사이클·요소수·엔진오일·자동차배터리 -> 성인 남성 친화 가중치
  if (/담배|모터사이클|요소수|엔진오일|자동차배터리/.test(cat)) {
    if (isMale && age >= 22) score += 22;
    else if (isFemale) score -= 15;
  }

  return score;
}

/**
 * 단건(런타임/폴백) 기준 품목 구입경험('있음' | '없음') 결정기
 */
export function decideRealisticPurchaseExpSingle({
  categoryName = '',
  respondent = {},
  teenAutoNone = true,
  rateOverrides = null,
  rng = null
} = {}) {
  if (isHardNoneForRespondent(categoryName, { ...respondent, teenAutoNone })) {
    return '없음';
  }
  const targetYesRate = getKbpiCategoryTargetYesRate(categoryName, 75, rateOverrides);
  if (targetYesRate >= 100) return '있음';
  if (targetYesRate <= 0) return '없음';

  const roll0to100 = typeof rng === 'function'
    ? rng() * 100
    : hashDeterministicFloat(`single_exp_${respondent.uid || ''}_${respondent.seq || 1}_${categoryName}`) * 100;
  return roll0to100 < targetYesRate ? '있음' : '없음';
}

/**
 * [150명 쿼터 DB 전체 일괄 배분 엔진]
 * - 각 산업군별로 목표 '있다 비중(시트 [비중설정] 탭 오버라이드 최우선 -> KBPI_CATEGORY_YES_RATES 폴백)'에 정확히 부합하는 인원수 산출
 * - 이미 설문 응답이 완료되었거나 완료직전 대기(ZQ6) 중인 응답자는 기존 값을 100% 보존하고 목표 인원 계산에 반영
 * - 대기/스캔완료 응답자 중 인구통계 친화도(scoreRespondentCategoryAffinity) 상위 순으로 '있음'을 배정하고 나머지는 '없음'으로 배정!
 */
export function applyRealisticUsageRatesAcrossQuotaDb(
  quotaDb = [],
  {
    targetSeqSet = null,
    preserveCompletedAndZq6 = true,
    teenAutoNone = true,
    rateOverrides = null,
    targetCountOverrides = null
  } = {}
) {
  if (!Array.isArray(quotaDb) || quotaDb.length === 0) {
    return { updatedRespondents: 0, updatedSlots: 0 };
  }

  const isRowLocked = (row) => {
    if (!preserveCompletedAndZq6) return false;
    const qs = String(row?.quotaStatus || '').trim();
    const st = String(row?.status || '').trim();
    if (qs === 'completed' || st === '완료') return true;
    if ((qs === 'pilot_done' && !/문항4/.test(st)) || /완료직전/.test(st)) return true;
    return false;
  };

  // 카테고리별 전체 출제 슬롯 수집 (번호중복 제외·빈칸 제외 행은 활성 모수에서 분리)
  const occurrencesByCat = new Map();
  quotaDb.forEach((row, rIdx) => {
    const qs = String(row?.quotaStatus || '').trim();
    const st = String(row?.status || '').trim();
    if (qs === 'excluded' || /번호중복\s*제외|빈칸/.test(st)) {
      return;
    }
    const rowSeq = Number(row?.seq || row?.index || (rIdx + 1));
    const rowKey = `${row?.loginId || ''}_${row?.uid || rowSeq}`;
    const inTargetScope = !targetSeqSet || targetSeqSet.has(rowSeq);
    const locked = isRowLocked(row) || !inTargetScope;
    const cfgs = Array.isArray(row?.categoryConfigs) ? row.categoryConfigs : [];

    cfgs.forEach((cfg, sIdx) => {
      const catName = String(cfg?.categoryName || '').trim();
      if (!catName) return;
      if (!occurrencesByCat.has(catName)) {
        occurrencesByCat.set(catName, []);
      }
      occurrencesByCat.get(catName).push({
        row,
        rowSeq,
        rowKey,
        cfg,
        sIdx,
        locked,
        hardNone: isHardNoneForRespondent(catName, { ...row, teenAutoNone }),
        affinity: scoreRespondentCategoryAffinity(catName, row)
      });
    });
  });

  const changedRowSeqs = new Set();
  let updatedSlots = 0;

  for (const [catName, occs] of occurrencesByCat.entries()) {
    const totalCount = occs.length;
    const targetYesRate = getKbpiCategoryTargetYesRate(catName, 75, rateOverrides);

    const exactCntSpec = targetCountOverrides ? targetCountOverrides[catName] : null;
    const hasExactCount = exactCntSpec != null && (
      typeof exactCntSpec === 'number' ||
      (typeof exactCntSpec === 'object' && (!exactCntSpec.refTotal || Number(exactCntSpec.refTotal) === totalCount))
    );

    // 총 목표 '있음' 건수 계산 (시트 G/H열 직접 지정 목표 인원이 있으면 무손실 최우선 적용)
    let desiredTotalYes;
    if (hasExactCount) {
      const rawCnt = typeof exactCntSpec === 'number' ? exactCntSpec : Number(exactCntSpec.targetYes);
      desiredTotalYes = Math.max(0, Math.min(totalCount, Math.round(rawCnt)));
    } else {
      desiredTotalYes = Math.round((totalCount * targetYesRate) / 100);
      if (targetYesRate > 0 && totalCount >= 8 && desiredTotalYes === 0) {
        desiredTotalYes = 1; // 5~10% 희소 품목도 표본이 8건 이상이면 최소 1건은 실제 이용자 존재 보장
      }
      if (targetYesRate >= 100) {
        desiredTotalYes = totalCount;
      }
      if (targetYesRate <= 0) {
        desiredTotalYes = 0;
      }
    }

    const lockedYesCount = occs.filter(o => o.locked && o.cfg.purchaseExp !== '없음').length;
    const unlocked = occs.filter(o => !o.locked);

    // Hard-None(미성년 주류·담배·자동차, 이성 전용 화장품 등)은 무조건 '없음'
    const eligibleUnlocked = unlocked.filter(o => !o.hardNone);
    const hardNoneUnlocked = unlocked.filter(o => o.hardNone);

    for (const hn of hardNoneUnlocked) {
      if (hn.cfg.purchaseExp !== '없음' || hn.cfg.topBrand !== '없음') {
        hn.cfg.purchaseExp = '없음';
        hn.cfg.topBrand = '없음';
        hn.cfg.channel = '';
        changedRowSeqs.add(hn.rowKey);
        updatedSlots++;
      }
    }

    // 만약 targetYesRate === 100 (직접 목표인원 미지정 시)이면 자격 있는 모든 응답자 전원 '있음'
    let remainingYesQuota = (!hasExactCount && targetYesRate >= 100)
      ? eligibleUnlocked.length
      : Math.max(0, Math.min(eligibleUnlocked.length, desiredTotalYes - lockedYesCount));

    // 인구통계 친화도 높은 순 정렬
    eligibleUnlocked.sort((a, b) => b.affinity - a.affinity);

    eligibleUnlocked.forEach((item, idx) => {
      const nextExp = idx < remainingYesQuota ? '있음' : '없음';
      if (nextExp === '없음') {
        if (item.cfg.purchaseExp !== '없음' || item.cfg.topBrand !== '없음') {
          item.cfg.purchaseExp = '없음';
          item.cfg.topBrand = '없음';
          item.cfg.channel = '';
          changedRowSeqs.add(item.rowKey);
          updatedSlots++;
        }
      } else {
        if (item.cfg.purchaseExp !== '있음' || !item.cfg.topBrand || item.cfg.topBrand === '없음') {
          item.cfg.purchaseExp = '있음';
          if (item.cfg.topBrand === '없음') item.cfg.topBrand = '';
          changedRowSeqs.add(item.rowKey);
          updatedSlots++;
        }
      }
    });
  }

  return {
    updatedRespondents: changedRowSeqs.size,
    updatedSlots
  };
}
