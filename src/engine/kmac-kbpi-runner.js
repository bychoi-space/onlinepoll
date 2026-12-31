/**
 * [KMAC 2027년 한국산업의브랜드파워(K-BPI) 조사 - 전용 자동화 러너]
 * - 대상 포털: https://isurvey.kmaresearch.co.kr/sy/login (ID: 230)
 * - 핵심 기능:
 *   1. 지역별 브라우저 GPS 강제 주입 (서울=노원구청 / 인천=인천광역시청 + 응답자 고유 시드 미세 분산)
 *   2. 신상정보 자동 분기 (010 휴대폰 vs 02 일반전화) 및 SQ1 "모두 없다" 스크리닝 통과
 *   3. 산업군(카테고리) 동적 감지 + 마스터 브랜드 사전 & 실시간 학습 캐시 + Gemini AI 폴백
 *   4. 문항 1~8 정합성 엔진:
 *      - 문항 3(1~9): 44444 일렬 금지, 3·4·5 분산 / 3-10: 평균 반올림
 *      - 구입경험 '없음' 시: 3-11(1·2·3번 중 선택, 4·5번 절대 금지) + 3-13(전원 아니오) + 문4·문5(없음)
 *      - 구입경험 '있음' 시: 3-13(1번열 예) + 3-11(만족도 4~5->4·5번 / 3->2·3번) + 문4(1번열 브랜드) + 문4-1(편의점·동네슈퍼 등 맞춤 채널) + 문5(문4 동일)
 *      - 문항 6(아니오 80 : 예 20) / 문항 7(1·2순위 랜덤, 기타 절대 금지) / 문항 8(랜덤 2개, 기타·없음 제외)
 *   5. 파일럿 모드 기본 문항 4 도달 시 안전 정지(stopAtStep: 'Q4') 및 완료 직전 안전 대기(Rule 10) 지원
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { launchChromium } from '../utils/chromium-launcher.js';
import { writeJsonAtomicSync } from '../utils/atomic-file.js';
import { getAllCampaigns } from '../models/campaign.js';
import {
  KBPI_DEFAULT_LOGIN_ID,
  resolveKbpiSeoulProfile,
  resolveKbpiExpectedGpsLabel,
  computeKbpiGps,
  computeKbpiDistrictDong,
  enrichKbpiRespondentDemographics,
  normalizeCategoryConfigs,
  normalizeKoreanPhone
} from '../utils/kmac-kbpi-sheet-sync.js';
import {
  KMAC_ISURVEY_LOGIN_URL,
  loginAndEnterKbpiCapiList
} from './kmac-kbpi-scraper.js';
import { KBPI_230_CODEBOOK } from '../config/kbpi-230-codebook.js';
import { formatKbpiSpokenUnaidedBrand } from '../config/kbpi-spoken-brand-normalizer.js';
import {
  buildCategoryAdjectivePool100,
  extractKbpiAdjectiveStem,
  detectKbpiAdjectiveTone,
  varyKbpiAdjectiveTone,
  humanizeKbpiSubjectiveText,
  sanitizeKbpiAdjectiveText
} from '../config/kbpi-industry-adjectives.js';
import {
  buildCategoryReasonPools,
  extractKbpiReasonStem,
  resolveDiagCategoryName,
  KBPI_BRAND_SPECIFIC_SUBJECTIVES,
  KBPI_CONVERSATIONAL_POS_REASONS_EXP,
  KBPI_CONVERSATIONAL_POS_REASONS_NONEXP,
  KBPI_CONVERSATIONAL_NEU_REASONS_NONEXP,
  KBPI_CONVERSATIONAL_NEU_REASONS_EXP,
  KBPI_CONVERSATIONAL_TRUST_ADJECTIVES,
  KBPI_CONVERSATIONAL_NONUSER_ADJECTIVES,
  resolveKbpiFieldworkCrispAdjectives
} from '../config/kbpi-industry-reasons.js';
import {
  KBPI_DEFUNCT_OR_OBSCURE_BRANDS,
  extractAwarenessBrandRoot,
  rankKbpiBrandsByPublicAwareness,
  selectKbpiAwarenessRecallBrands
} from '../config/kbpi-brand-popularity.js';
import {
  getKbpiCategoryTargetYesRate,
  isHardNoneForRespondent,
  decideRealisticPurchaseExpSingle
} from '../config/kbpi-category-usage-rates.js';

export { rankKbpiBrandsByPublicAwareness, selectKbpiAwarenessRecallBrands, getKbpiCategoryTargetYesRate };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const brandDictPath = path.join(rootDir, 'data', 'kbpi_2027_brand_dict.json');
const learnedDictPath = path.join(rootDir, 'data', 'kbpi_2027_learned_categories.json');

export const KBPI_DEFAULT_URL = KMAC_ISURVEY_LOGIN_URL;

export const DEFAULT_KBPI_POLICY = {
  pilotStopAtStep: 'FINAL_GATE',  // 단건(파일럿) 실행 시에도 문항 4에서 멈추지 않고 최종 제출 직전(ZQ6)까지 진행 후 안전 대기
  stopBeforeFinalSubmit: true,    // 배치 실행 시에도 기본 완료 직전 대기 (Rule 10)
  purchaseYesRate: 90,            // 시트 미지정 품목의 구입경험 '있음' 비율 (기본 90%)
  unaided4thBrandRate: 35,        // 문항 1-4 추가 브랜드 1개 입력 비율 (나머지 65%는 '없음' 체크)
  aidedProportionalMode: true,    // 문항 2 보조인지도: 보기 수 × 품목 대중성(30%~82%) 비례 현실적 다수 선택 모드
  aidedExtraMin: 4,               // 문항 2 최소 추가 선택 하한
  aidedExtraMax: 16,              // 문항 2 최대 추가 선택 상한
  q6NoRate: 80,                   // 문항 6 '아니오' 선택 비율 (기본 80%)
  targetLoiMinutes: 7,            // 1인당 본설문 목표 소요시간(분) — 문항 난이도별 랜덤 분산 페이싱 (기본 7분, 0=제한없음)
  teenAutoNoneUnfitCategories: true, // 10대 미성년자에게 주류/자동차/금융/대형주방가전 출제 시 시트 미지정이면 '없음' 자동 보정
  autoSyncGoogleSheet: true,      // 진행 후 구글 시트 자동 기록 여부
  proxyServer: ''                 // 필요 시 서울 리전 프록시 경유 주소
};

/**
 * [문항 2 보조인지도 현실적 다수 선택 산출기]
 * - 화면의 유효 브랜드 보기 개수(totalValidOptions)와 품목 대중 인지도(categoryYesRate)에 비례하여
 *   소비자가 실제로 "이름을 들어본 적 있는" 브랜드 개수를 자연스럽게 산출합니다.
 *   * 초대중 일상 품목(yesRate >= 85: 치킨·우유·커피·편의점·라면·은행·카드 등): 유효 보기의 58%~82% (최대 22개)
 *   * 중고관여 대중 품목(yesRate 60~84: 맥주·소주·주유소·아파트·종합병원·가전 등): 유효 보기의 46%~68% (최대 18개)
 *   * 중관여 품목(yesRate 35~59: 여행사·렌터카·로봇청소기·안마의자 등): 유효 보기의 36%~56% (최대 14개)
 *   * 저관여·전문 품목(yesRate < 35: 창호재·요소수·은퇴설계·바닥재 등): 유효 보기의 28%~46% (최대 10개)
 */
export function computeRealisticKbpiAidedTargetCount({
  totalValidOptions = 12,
  alreadyCheckedCount = 3,
  categoryYesRate = 75,
  hasPurchaseExp = true,
  rng = Math.random
} = {}) {
  const validTotal = Math.max(1, Number(totalValidOptions) || 1);
  const baseChecked = Math.max(0, Number(alreadyCheckedCount) || 0);
  const yesRate = Number.isFinite(Number(categoryYesRate)) ? Number(categoryYesRate) : 75;
  const roll = typeof rng === 'function' ? rng() : 0.5;

  let minRatio;
  let maxRatio;
  let maxCap;
  if (yesRate >= 85) {
    minRatio = 0.58;
    maxRatio = 0.82;
    maxCap = 22;
  } else if (yesRate >= 60) {
    minRatio = 0.46;
    maxRatio = 0.68;
    maxCap = 18;
  } else if (yesRate >= 35) {
    minRatio = 0.36;
    maxRatio = 0.56;
    maxCap = 14;
  } else {
    minRatio = 0.28;
    maxRatio = 0.46;
    maxCap = 10;
  }

  let ratio = minRatio + roll * (maxRatio - minRatio);
  if (!hasPurchaseExp) {
    ratio = Math.max(0.25, ratio - 0.06);
  }

  // 전체선택(100% 몰표) 인상을 피하기 위해 보기가 6개 이상이면 최소 1개 이상은 미선택으로 남김
  const hardCeiling = validTotal >= 6 ? Math.min(maxCap, validTotal - 1) : validTotal;
  const minFloor = Math.min(hardCeiling, Math.max(baseChecked + 2, yesRate >= 60 ? 6 : 4));
  const desiredTotal = Math.max(minFloor, Math.min(hardCeiling, Math.round(validTotal * ratio)));

  return {
    desiredTotal,
    extraToPick: Math.max(0, desiredTotal - baseChecked),
    ratioPct: Math.round((desiredTotal / validTotal) * 100)
  };
}

const TEEN_UNFIT_CATEGORY_KEYWORDS = [
  '소주', '맥주', '위스키', '와인', '막걸리', '전통주', '주류', '숙취', '담배', '전자담배',
  '자동차', '수입차', '전기차', '중고차', '타이어', '주유소', '충전소', '내비게이션', '블랙박스', '렌터카', '카셰어링',
  '운전자보험', '생명보험', '손해보험', '실손보험', '연금', '보험', '신용카드', '증권', '자산관리', '펀드', '대출', '저축은행', '신탁',
  '사이버대학', '대학원', 'MBA', '평생교육', '결혼정보', '웨딩', '상조', '산후조리', '기저귀', '분유', '유모차', '카시트', '유아',
  '음식물처리기', '김치냉장고', '식기세척기', '비데', '정수기', '안마의자', '침대', '매트리스', '보일러', '온수기', '부엌가구', '인테리어', '창호', '아파트', '오피스텔',
  '건강검진센터', '임플란트', '구호개발단체', 'NGO', '자선'
];

const MALE_UNFIT_CATEGORY_KEYWORDS = [
  '생리대', '여성청결제', '여성복', '여성정장', '여성화장품', '여성유산균', '미용의료 플랫폼', '여성언더웨어', '산부인과', '산후조리'
];

const FEMALE_UNFIT_CATEGORY_KEYWORDS = [
  '남성정장', '남성화장품', '전기면도기', '면도기', '남성복'
];

export const Q3_RECOMMEND_REASON_POOLS = {
  positive: [
    '인지도가 높고 신뢰가 가서',
    '서비스와 품질이 우수해서',
    '주변 평판이 좋아서',
    '이용이 편리하고 만족스러워서',
    '전문성과 시스템이 믿음직해서',
    '기대만큼 만족도가 높아서',
    '대중적이고 평이 좋아서',
    '안정적이고 믿을 수 있어서',
    '전반적인 품질이 뛰어나서',
    '오래 이용해 봐서 믿음이 가서',
    '가성비와 만족도가 좋아서',
    '접근성이 좋고 이용하기 편해서',
    '브랜드 이미지가 깔끔하고 좋아서',
    '기본기가 탄탄하고 실용적이어서',
    '주변 지인들도 많이 이용해서',
    '꾸준히 좋은 품질을 유지해서',
    '타 브랜드보다 만족스러워서',
    '실제로 써보니 기대 이상이어서',
    '대중적으로 검증된 곳이라서',
    '선택의 폭이 넓고 편리해서',
    '늘 일정한 수준을 보여줘서',
    '믿고 선택할 수 있는 브랜드라서',
    '만족스러운 경험이 많아서',
    '호감이 가고 친숙해서'
  ],
  neutral: [
    '무난하고 대중적이어서',
    '보통 수준이라고 생각해서',
    '익숙하지만 무난해서',
    '주변에서 종종 들어봐서',
    '특별한 단점 없이 평범해서',
    '기본적인 수준은 갖추고 있어서',
    '대체로 무난한 편이라서',
    '익숙한 브랜드이긴 해서',
    '크게 불편한 점은 없어서',
    '평소 인식이 보통이라서',
    '알고는 있지만 평범해서',
    '평균적인 품질이라고 느껴서'
  ]
};

export const KBPI_DIAG_OPEN_TEXT_POOL = [
  '품질이 우수하고 신뢰가 가서',
  '인지도가 높고 평판이 좋아서',
  '성능이 안정적이고 만족스러워서',
  '주변에서 많이 사용하고 무난해서',
  '사후관리와 서비스가 믿음직해서',
  '내구성이 좋고 사용하기 편리해서',
  '브랜드 이미지가 깔끔하고 친숙해서',
  '기능이 실용적이고 만족도가 높아서',
  '오래된 브랜드라 안심하고 쓸 수 있어서',
  '전반적인 품질과 시스템이 탄탄해서'
];

export function sanitizeKbpiChannelText(raw = '') {
  const cleaned = String(raw || '')
    .replace(/[·•/]+/g, ' ')
    .replace(/[()[\]{}<>'"`’‘“”,.:;!?~@#$%^&*+=|\\_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return cleaned || '매장 방문';
}

export function resolveSmartChannelPool(categoryName = '', policy = {}, baseDict = {}) {
  const cleanCat = String(categoryName || '').replace(/브랜드$/g, '').trim();
  const customFoodChannels = String(policy.customFoodLivingChannels || '')
    .split(',')
    .map(s => String(s || '').trim())
    .filter(Boolean)
    .map(s => sanitizeKbpiChannelText(s))
    .filter(Boolean);
  const cleanList = (arr) => arr.map(sanitizeKbpiChannelText).filter(Boolean);

  // 1) 전문/처방 중심 치료제 및 일반의약품 ('파스타소스'의 '파스' 부분매칭 원천 차단!)
  if (/비만치료제/.test(cleanCat)) {
    return cleanList(['병원 처방 후 약국', '의원 진료 후 약국']);
  }
  if (/탈모치료제/.test(cleanCat)) {
    return cleanList(['약국', '병원 처방 후 약국', '동네 약국']);
  }
  if (/자양강장제/.test(cleanCat)) {
    return cleanList(['약국', '편의점', '대형마트', '쿠팡']);
  }
  if (/변비약|소화제|소염진통제|해열진통제|진통제|위장약|감기약|점안액|인공눈물|상처\/흉터|흉터치료제|(^|소염|진통)파스$|연고|무좀약|구내염|치질약|알레르기약|멀미약|제산제|지사제/.test(cleanCat)) {
    return cleanList(['약국', '동네 약국', '집 근처 약국']);
  }

  // 2) 담배 · 궐련형/액상형 전자담배 (대한민국 법상 온라인 구매 불가 -> 오프라인 소매점 전용)
  if (/담배/.test(cleanCat)) {
    return cleanList(['편의점', 'GS25', 'CU', '세븐일레븐', '동네 마트']);
  }

  // 3) 모바일 앱 전용 서비스 (택시호출·내비게이션·카셰어링·배달앱·병원예약·홈앱·중고거래·팬덤 — '공식 웹사이트' 배제!)
  if (/모빌리티|내비게이션|카셰어링|배달앱|병원예약|비대면진료|홈플랫폼|중고거래플랫폼|팬덤플랫폼|간편결제|모바일뱅킹|통합금융플랫폼/.test(cleanCat)) {
    return cleanList(['모바일 앱', '스마트폰 앱', '공식 앱']);
  }
  if (/생성형\s*AI|인터넷서점|OTT|전자책|오디오북|가상자산거래소|다이렉트.*보험/.test(cleanCat)) {
    return cleanList(['모바일 앱', '공식 홈페이지', '스마트폰 앱']);
  }
  if (/AI.*학습|사이버대학|온라인.*학원|인강|온라인교육|이러닝|화상영어|학습앱/.test(cleanCat)) {
    return cleanList(['공식 홈페이지', '모바일 앱']);
  }
  if (/플랫폼|오픈마켓|소셜커머스|온라인쇼핑|숙박앱|부동산앱|포털|음원|웹툰/.test(cleanCat)) {
    return cleanList(['모바일 앱', '스마트폰 앱', '공식 홈페이지']);
  }
  if (/알뜰폰/.test(cleanCat)) {
    return cleanList(['공식 홈페이지', '편의점 유심 구매', '온라인 개통 신청', '모바일 앱']);
  }
  if (/초고속인터넷|IPTV|이동통신/.test(cleanCat)) {
    return cleanList(['통신사 대리점', '공식 홈페이지', '고객센터 신청', '모바일 앱']);
  }

  // 4) 병원 · 의료원 · 의원 · 치과 · 한방병원 · 건강검진 · 임플란트
  if (/병원|의료원|의원|치과|안과|한의원|검진|임플란트/.test(cleanCat)) {
    return cleanList(['병원 방문', '전화 예약', '홈페이지 예약']);
  }

  // 5) 미용실(헤어&뷰티샵) — 화장품 '뷰티'보다 반드시 선행 매칭!
  if (/헤어&뷰티/.test(cleanCat)) {
    return cleanList(['네이버 예약 방문', '전화 예약 방문', '동네 매장 직접 방문']);
  }

  // 6) 유통매장 · TV홈쇼핑 · 전자전문점 ('TV홈쇼핑'이 가전 'TV'보다 반드시 선행 매칭!)
  if (/TV홈쇼핑|홈쇼핑/.test(cleanCat)) {
    return cleanList(['모바일 앱 주문', 'TV 방송 보고 앱 주문', '전화 주문']);
  }
  if (/전자전문점/.test(cleanCat)) {
    return cleanList(['직영 매장', '오프라인 매장', '공식 온라인몰']);
  }
  if (/편의점/.test(cleanCat)) {
    return cleanList(['집 근처 매장', '동네 매장', '오프라인 매장']);
  }
  if (/면세점/.test(cleanCat)) {
    return cleanList(['인터넷 면세점 앱', '공항 면세점 매장', '시내 면세점 매장']);
  }
  if (/백화점|복합쇼핑몰|아울렛/.test(cleanCat)) {
    return cleanList(['오프라인 매장', '직접 방문', '공식 온라인몰']);
  }
  if (/대형할인점|슈퍼마켓|창고형할인매장|드럭스토어|헬스앤뷰티/.test(cleanCat)) {
    return cleanList(['오프라인 매장', '모바일 앱 배송', '동네 매장']);
  }

  // 7) 교육 · 학습지 · 학원 · 교재 · 문구
  if (/스마트학습|초등교육|유아교육|학습지/.test(cleanCat)) {
    return cleanList(['홈페이지 신청', '전화 상담 신청', '지국 상담']);
  }
  if (/학원|어학원|교육|대학/.test(cleanCat)) {
    return cleanList(['학원 방문 상담', '홈페이지 수강신청']);
  }
  if (/중고등교재|참고서|문제집|교재/.test(cleanCat)) {
    return cleanList(['교보문고', '예스24', '알라딘', '동네 서점']);
  }
  if (/종합문구|문구|필기구/.test(cleanCat)) {
    return cleanList(['핫트랙스', '동네 문구점', '아트박스', '쿠팡', '네이버쇼핑']);
  }

  // 8) 금융 · 은행 · PB · 카드 · 보험 · 증권 · 금거래소
  if (/프라이빗뱅킹|은퇴설계|자산관리/.test(cleanCat)) {
    return cleanList(['영업점 방문 상담', 'PB센터 방문', '모바일 앱']);
  }
  if (/금거래소/.test(cleanCat)) {
    return cleanList(['직영 매장', '종로 매장', '공식 온라인몰']);
  }
  if (/금융지주/.test(cleanCat)) {
    return cleanList(['주거래 은행 영업점', '모바일 앱', '영업점 방문']);
  }
  if (/은행|뱅킹|카드|보험|증권|페이|결제|금융|저축/.test(cleanCat)) {
    return cleanList(['모바일 앱', '영업점 방문', '공식 홈페이지']);
  }

  // 9) 항공 · 여행 · 호텔 · 테마/워터파크 · 고속버스 · 휴게소 · 렌터카 · 문화/엔터
  if (/저비용항공|항공\(FSC\)|항공사|항공권/.test(cleanCat)) {
    return cleanList(['항공사 홈페이지', '모바일 앱', '여행사 앱']);
  }
  if (/여행사/.test(cleanCat)) {
    return cleanList(['공식 홈페이지', '모바일 앱', '전화 예약']);
  }
  if (/호텔|리조트|콘도/.test(cleanCat)) {
    return cleanList(['숙박 예약 앱', '공식 홈페이지', '모바일 앱']);
  }
  if (/테마파크|워터파크/.test(cleanCat)) {
    return cleanList(['온라인 예매', '모바일 앱 예매', '네이버 예약']);
  }
  if (/고속버스/.test(cleanCat)) {
    return cleanList(['고속버스 티머니 앱', '터미널 현장 발권', '코버스 홈페이지']);
  }
  if (/휴게소/.test(cleanCat)) {
    return cleanList(['고속도로 이동 중 방문', '현장 방문']);
  }
  if (/렌터카/.test(cleanCat)) {
    return cleanList(['모바일 앱 예약', '공식 홈페이지', '지점 방문']);
  }
  if (/미술관|박물관/.test(cleanCat)) {
    return cleanList(['현장 방문', '온라인 사전 예매', '홈페이지 예매']);
  }
  if (/지역축제|랜드마크/.test(cleanCat)) {
    return cleanList(['현장 방문', '직접 방문']);
  }
  if (/e-Sports|연예기획사/.test(cleanCat)) {
    return cleanList(['유튜브 채널', '온라인 중계 시청', '공식 팬 앱']);
  }

  // 10) 자동차 · 모터사이클 · 주유 · 충전 · 정비 · 배터리 · 자동차용품
  if (/전기차\s*충전/.test(cleanCat)) {
    return cleanList(['충전소 방문', '아파트 단지 충전기', '전용 앱']);
  }
  if (/주유소|휘발유|경유|LPG/.test(cleanCat)) {
    return cleanList(['주유소 방문', '셀프주유소']);
  }
  if (/자동차배터리/.test(cleanCat)) {
    return cleanList(['카센터', '자동차 정비소', '배터리 전문점']);
  }
  if (/요소수/.test(cleanCat)) {
    return cleanList(['주유소', '대형마트', '쿠팡', '네이버쇼핑']);
  }
  if (/타이어|자동차정비|엔진오일/.test(cleanCat)) {
    return cleanList(['정비소 방문', '카센터', '타이어 전문점']);
  }
  if (/블랙박스|자동차용품/.test(cleanCat)) {
    return cleanList(['쿠팡', '네이버쇼핑', '대형마트', '장착 전문점']);
  }
  if (/모터사이클/.test(cleanCat)) {
    return cleanList(['공식 대리점', '오토바이 매장', '직영 전시장']);
  }
  if (/승용차|SUV|전기자동차|자동차|수입차/.test(cleanCat)) {
    return cleanList(['자동차 전시장', '공식 대리점', '직영 지점']);
  }

  // 11) 주거 · 아파트 · 인테리어 · 건자재 · 설비 · 보안 · 도시가스
  if (/아파트|오피스텔/.test(cleanCat)) {
    return cleanList(['공인중개사', '모델하우스 방문', '청약홈']);
  }
  if (/엘리베이터|스마트홈네트워크/.test(cleanCat)) {
    return cleanList(['아파트 내 설치 시설', '건물 내 설치 시설']);
  }
  if (/도시가스/.test(cleanCat)) {
    return cleanList(['도시가스 고객센터', '공식 홈페이지', '모바일 앱']);
  }
  if (/방범보안/.test(cleanCat)) {
    return cleanList(['고객센터 신청', '공식 홈페이지', '대리점 상담']);
  }
  if (/환기청정기/.test(cleanCat)) {
    return cleanList(['공식 대리점', '공식 홈페이지', '인테리어 대리점']);
  }
  if (/창호|벽지|리모델링|위생도기|바닥재|페인트|인테리어|부엌가구/.test(cleanCat)) {
    return cleanList(['인테리어 대리점', '공식 전시장', '인테리어 업체']);
  }
  if (/디지털도어락|도어락/.test(cleanCat)) {
    return cleanList(['도어락 전문점', '네이버 브랜드스토어', '쿠팡']);
  }

  // 12) 가전 · 디지털 · 보일러 · 사무기기 · 가구 · 유모차
  if (/가전렌탈/.test(cleanCat)) {
    return cleanList(['공식 홈페이지', '직영 매장', '고객센터 신청']);
  }
  if (/보일러|온수기/.test(cleanCat)) {
    return cleanList(['보일러 대리점', '공식 대리점', '고객센터 신청']);
  }
  if (/사무용복합기|복합기|프린터/.test(cleanCat)) {
    return cleanList(['공식 대리점', '공식 온라인몰', '네이버쇼핑']);
  }
  if (/의류관리기|의류건조기|뷰티케어가전|스마트워치|스마트폰|노트북|태블릿|이어폰|빔프로젝터|프로젝터|^TV$|냉장고|세탁기|에어컨|공기청정기|제습기|청소기|정수기|비데|처리기|식기세척기|전기레인지|인덕션|가스레인지|복합오븐|오븐|커피머신|밥솥|안마의자|척추의료기기|의료기기|가전/.test(cleanCat)) {
    return cleanList(['백화점 매장', '롯데하이마트', '브랜드 공식 스토어', '공식 온라인몰', '네이버 브랜드스토어']);
  }
  if (/침대|매트리스|가구/.test(cleanCat)) {
    return cleanList(['공식 대리점', '백화점 매장', '공식 온라인몰']);
  }
  if (/유모차|카시트/.test(cleanCat)) {
    return cleanList(['백화점 매장', '베이비페어', '공식 온라인몰']);
  }

  // 13) NGO · 사회공헌 · 시니어케어 · 세탁/택배 생활서비스
  if (/구호개발단체|NGO|자선|사회공헌/.test(cleanCat)) {
    return cleanList(['공식 홈페이지', '온라인 후원']);
  }
  if (/시니어케어|시니어리빙/.test(cleanCat)) {
    return cleanList(['센터 방문 상담', '전화 상담', '공식 홈페이지']);
  }
  if (/의류관리서비스/.test(cleanCat)) {
    return cleanList(['동네 매장 방문', '모바일 앱 수거 신청']);
  }
  if (/택배|물류|포장이사|퀵서비스/.test(cleanCat)) {
    return cleanList(['편의점 택배', '모바일 앱 예약', '온라인 쇼핑몰']);
  }

  // 14) 영화관 · 외식 · 카페 · 베이커리 · 치킨 · 패스트푸드
  if (/영화관/.test(cleanCat)) {
    return cleanList(['모바일 앱 예매', '현장 키오스크']);
  }
  if (/패밀리레스토랑/.test(cleanCat)) {
    return cleanList(['오프라인 매장', '네이버 예약', '전화 예약']);
  }
  if (/치킨|피자/.test(cleanCat)) {
    return cleanList(['배달의민족', '쿠팡이츠', '전화 포장 주문', '요기요', '매장 포장']);
  }
  if (/커피전문점|카페/.test(cleanCat)) {
    return cleanList(['매장 테이크아웃', '오프라인 매장', '모바일 앱 주문', '키오스크 주문']);
  }
  if (/베이커리|제과|제빵/.test(cleanCat)) {
    return cleanList(['동네 매장', '오프라인 매장', '배달의민족']);
  }
  if (/패스트푸드/.test(cleanCat)) {
    return cleanList(['매장 키오스크', '배달의민족', '드라이브스루', '오프라인 매장']);
  }
  if (/외식|레스토랑|아이스크림전문점/.test(cleanCat)) {
    return cleanList(['오프라인 매장', '배달의민족', '포장 주문']);
  }

  // 15) 패션 · 의류 · 교복 · 주얼리 · 침구
  if (/학생교복|교복/.test(cleanCat)) {
    return cleanList(['교복 대리점', '학교 공동구매 매장']);
  }
  if (/리빙SPA|홈패션|침구/.test(cleanCat)) {
    return cleanList(['백화점 매장', '직영 매장', '공식 온라인몰']);
  }
  if (/SPA|스포츠웨어|애슬레저|아웃도어|의류|웨어|패션|정장|캐주얼|구두|운동화|언더웨어|란제리|주얼리|가방/.test(cleanCat)) {
    return cleanList(['백화점 매장', '직영 매장', '공식 온라인몰', '무신사']);
  }

  // 16) 뷰티 · 화장품 · 더마코스메틱 · 아토피케어 · 샴푸 · 구강용품
  if (/치약|칫솔/.test(cleanCat)) {
    return cleanList(['이마트', '쿠팡', '올리브영', '홈플러스', '편의점']);
  }
  if (/화장품|코스메틱|아토피케어|뷰티|스킨케어|샴푸|바디|향수|염모제/.test(cleanCat)) {
    return cleanList(['올리브영', '백화점 매장', '공식 온라인몰', '쿠팡']);
  }

  // 17) 주류 · 숙취해소 · 건강기능식품 · 펫푸드 · 주방용품 · 식자재
  if (/소주|맥주|전통주|막걸리|와인|위스키|주류/.test(cleanCat)) {
    return cleanList(['편의점', '이마트', '롯데마트', '홈플러스', '동네슈퍼']);
  }
  if (/숙취해소/.test(cleanCat)) {
    return cleanList(['편의점', '약국', '올리브영', '쿠팡']);
  }
  if (/건강기능식품|건강식품|비타민|영양제|유산균|보충제|에너지젤|환자영양식/.test(cleanCat)) {
    return cleanList(['약국', '올리브영', '쿠팡', '네이버 브랜드스토어', '대형마트']);
  }
  if (/펫푸드|반려견|반려묘/.test(cleanCat)) {
    return cleanList(['쿠팡', '네이버쇼핑', '반려동물용품점', '이마트']);
  }
  if (/주방용품|밀폐용기|텀블러/.test(cleanCat)) {
    return cleanList(['이마트', '쿠팡', '백화점 매장', '네이버 브랜드스토어', '홈플러스']);
  }
  if (/농산물|축산물|수산물|냉장\/냉동육|참치액|식용유|자연조미료|장류|파스타소스|세탁세제|섬유유연제|화장지/.test(cleanCat)) {
    return cleanList(['이마트', '홈플러스', '롯데마트', '하나로마트', '쿠팡', '컬리']);
  }
  if (/아이스크림|에너지드링크|가공우유|탄산음료|생수/.test(cleanCat)) {
    return cleanList(['편의점', '이마트', '쿠팡', '롯데마트', '홈플러스', '동네슈퍼']);
  }

  // 18) 일반 식음료 · 간편식 · 생활소비재 기본 풀
  if (customFoodChannels.length > 0) {
    return customFoodChannels;
  }
  return cleanList(baseDict.channelPools?.food_living || ['이마트', '쿠팡', '홈플러스', '롯데마트', '편의점', '동네슈퍼']);
}

function hashSeed(str = '') {
  const s = String(str || '1');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0);
}

function makeSeededRng(seedStr = '') {
  let state = hashSeed(seedStr) || 123456789;
  for (let w = 0; w < 3; w++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
  }
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 4294967296;
  };
}

function shuffleWithRng(arr, rng) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function normalizeKbpiBrandKey(raw = '') {
  return String(raw || '')
    .replace(/브랜드$/g, '')
    .replace(/[\s()[\]{}·•,./'"`’‘“”_-]+/g, '')
    .toLowerCase()
    .trim();
}

export function extractKbpiBrandRoot(raw = '') {
  return extractAwarenessBrandRoot(raw);
}

/**
 * [중복 브랜드 원천 차단 선택기]
 * 1순위: 정규화 문자열 중복 X + 모브랜드(Root) 중복 X + 동일 응답자의 이전 품목에서 사용한 브랜드(priorUsedNorms) X
 * 2순위: 정규화 문자열 중복 X + 모브랜드(Root) 중복 X
 * 3순위: 정규화 문자열 중복 X (모브랜드 수가 적은 소규모 산업군 대비, 동일 문자열 중복은 100% 금지)
 */
export function selectDistinctKbpiBrands(
  candidates = [],
  maxCount = 4,
  priorUsedNorms = new Set(),
  priorUsedRoots = new Set()
) {
  const validItems = [];
  const seenInputNorm = new Set();
  for (const raw of (Array.isArray(candidates) ? candidates : [])) {
    const label = String(raw || '').trim();
    if (!label) continue;
    if (/^(없음|모름|선택|해당\s*없음|잘\s*모르|생각나지|더\s*이상\s*없음)$/i.test(label) || /(^|\s)기타(\s|$)/.test(label)) {
      continue;
    }
    const norm = normalizeKbpiBrandKey(label);
    if (!norm || seenInputNorm.has(norm)) continue;
    seenInputNorm.add(norm);
    validItems.push({
      label,
      norm,
      root: extractKbpiBrandRoot(label)
    });
  }

  const chosen = [];
  const chosenNorms = new Set();
  const chosenRoots = new Set();

  // Pass 1: 모브랜드 고유 + 응답자 내 타 슬롯 미사용 브랜드 최우선
  for (const item of validItems) {
    if (chosen.length >= maxCount) break;
    if (chosenNorms.has(item.norm) || chosenRoots.has(item.root)) continue;
    if (priorUsedNorms?.has(item.norm) || priorUsedRoots?.has(item.root)) continue;
    chosen.push(item.label);
    chosenNorms.add(item.norm);
    if (item.root) chosenRoots.add(item.root);
  }

  // Pass 2: 모브랜드 고유 (현재 문항 내 모브랜드 중복 100% 차단)
  for (const item of validItems) {
    if (chosen.length >= maxCount) break;
    if (chosenNorms.has(item.norm) || chosenRoots.has(item.root)) continue;
    chosen.push(item.label);
    chosenNorms.add(item.norm);
    if (item.root) chosenRoots.add(item.root);
  }

  // Pass 3: 산업군 내 기업 수가 부족한 경우에도 동일 브랜드명 중복은 100% 차단
  for (const item of validItems) {
    if (chosen.length >= maxCount) break;
    if (chosenNorms.has(item.norm)) continue;
    chosen.push(item.label);
    chosenNorms.add(item.norm);
  }

  return chosen;
}

function loadBrandDictionary() {
  let baseDict = { defaultAdjectives: { positive: [], neutral: [] }, channelPools: {}, categories: {} };
  try {
    if (fs.existsSync(brandDictPath)) {
      baseDict = JSON.parse(fs.readFileSync(brandDictPath, 'utf8'));
    }
  } catch (err) {
    console.warn('[K-BPI Dict 로드 경고]', err.message);
  }

  let learned = {};
  try {
    if (fs.existsSync(learnedDictPath)) {
      learned = JSON.parse(fs.readFileSync(learnedDictPath, 'utf8'));
    }
  } catch (err) {
    console.warn('[K-BPI Learned Dict 로드 경고]', err.message);
  }

  return { baseDict, learned };
}

function saveLearnedCategoryBrands(categoryName, brands = []) {
  const cleanCat = String(categoryName || '').trim();
  const seenNorm = new Set();
  const cleanBrands = [];
  for (const raw of (Array.isArray(brands) ? brands : [])) {
    const b = String(raw || '').trim();
    if (!b || b === '없음' || b === '모름' || b.includes('기타')) continue;
    const nk = normalizeKbpiBrandKey(b);
    if (!nk || seenNorm.has(nk)) continue;
    seenNorm.add(nk);
    cleanBrands.push(b);
  }
  if (!cleanCat || cleanBrands.length < 3) return;

  try {
    let learned = {};
    if (fs.existsSync(learnedDictPath)) {
      learned = JSON.parse(fs.readFileSync(learnedDictPath, 'utf8'));
    }
    learned[cleanCat] = {
      brands: cleanBrands,
      updatedAt: new Date().toISOString()
    };
    writeJsonAtomicSync(learnedDictPath, learned);
  } catch (err) {
    console.warn('[K-BPI Learned Dict 저장 경고]', err.message);
  }
}

export function resolveCodebookBrandMap(industryKey = '', categoryName = '') {
  const ik = String(industryKey || '').trim();
  if (ik && KBPI_230_CODEBOOK[ik]?.brands) {
    return KBPI_230_CODEBOOK[ik].brands;
  }
  const cleanCat = String(categoryName || '').replace(/브랜드$/g, '').trim();
  if (!cleanCat) return null;
  const targetNorm = normalizeKbpiBrandKey(cleanCat);
  const strippedNorm = normalizeKbpiBrandKey(cleanCat.replace(/브랜드/g, ''));
  for (const entry of Object.values(KBPI_230_CODEBOOK)) {
    const entryNorm = normalizeKbpiBrandKey(entry?.name || '');
    if (entryNorm && (entryNorm === targetNorm || (strippedNorm && entryNorm === strippedNorm)) && entry.brands) {
      return entry.brands;
    }
  }
  return null;
}

export function resolveOfficialBrandAkey(industryKey = '', categoryName = '', brandLabel = '') {
  const bTrim = String(brandLabel || '').trim();
  if (!bTrim || bTrim === '없음') return '';
  const bMap = resolveCodebookBrandMap(industryKey, categoryName);
  if (!bMap) return '';
  const entries = Object.entries(bMap);
  const exact = entries.find(([, label]) => String(label || '').trim() === bTrim);
  if (exact) return String(exact[0]);
  const bNorm = normalizeKbpiBrandKey(bTrim);
  if (!bNorm) return '';
  const normHit = entries.find(([, label]) => normalizeKbpiBrandKey(label) === bNorm);
  if (normHit) return String(normHit[0]);
  const partialHit = entries.find(([, label]) => {
    const ln = normalizeKbpiBrandKey(label);
    return ln.length >= 2 && (ln.includes(bNorm) || bNorm.includes(ln));
  });
  return partialHit ? String(partialHit[0]) : '';
}

export function orderBrandsForRespondentContext(brands = [], { categoryName = '', region = '', gender = '' } = {}) {
  const list = Array.isArray(brands) ? brands.filter(Boolean) : [];
  if (list.length <= 1) return list;
  const { rankedAll } = rankKbpiBrandsByPublicAwareness(list, { categoryName, region, gender });
  return rankedAll.length > 0 ? rankedAll : list;
}

export function resolveDomainAdjectives(categoryName = '') {
  return buildCategoryAdjectivePool100(categoryName, [], 105);
}

function isSafePartialDictMatch(cleanCat, dictKey) {
  if (!cleanCat || !dictKey) return false;
  // 역방향 부분일치('김치냉장고'.includes('김치')) 금지 — 정방향 cleanCat.includes(dictKey)만 허용하되 파생 이종 업종 제외
  if (!cleanCat.includes(dictKey)) return false;
  if (dictKey === '자동차' && /보험|배터리|정비|용품|충전|중고차|렌터카/.test(cleanCat)) return false;
  if (dictKey === '라면' && /비빔|볶음/.test(cleanCat)) return false;
  if (dictKey === '우유' && /가공|두유|발효/.test(cleanCat)) return false;
  if (dictKey === '세제' && /주방/.test(cleanCat)) return false;
  return true;
}

export function pickBrandMatchedAdjective({
  brandName = '',
  categoryAdjectives = [],
  brandAdjectivesMap = {},
  usedInMatrix = new Set(),
  usedStemsInMatrix = new Set(),
  priorUsed = new Set(),
  priorUsedStems = new Set(),
  usedTonesInMatrix = new Set(),
  toneSeed = 0,
  fallback = '친숙하다'
} = {}) {
  const bTrim = String(brandName || '').trim();
  const bNorm = normalizeKbpiBrandKey(bTrim);
  let matchedBrandWords = [];

  if (bTrim && brandAdjectivesMap && typeof brandAdjectivesMap === 'object') {
    if (Array.isArray(brandAdjectivesMap[bTrim])) {
      matchedBrandWords = brandAdjectivesMap[bTrim];
    } else if (bNorm) {
      const entries = Object.entries(brandAdjectivesMap);
      const exactNorm = entries.find(([k]) => normalizeKbpiBrandKey(k) === bNorm);
      if (exactNorm && Array.isArray(exactNorm[1])) {
        matchedBrandWords = exactNorm[1];
      } else {
        const partial = entries
          .filter(([k]) => {
            const kn = normalizeKbpiBrandKey(k);
            return kn.length >= 2 && (bNorm.includes(kn) || kn.includes(bNorm));
          })
          .sort((a, b) => b[0].length - a[0].length)[0];
        if (partial && Array.isArray(partial[1])) {
          matchedBrandWords = partial[1];
        }
      }
    }
  }

  const rawCandidates = Array.from(new Set([
    ...matchedBrandWords,
    ...(Array.isArray(categoryAdjectives) ? categoryAdjectives : []),
    fallback
  ].map(s => String(s || '').trim()).filter(Boolean)));

  const candidates = toneSeed
    ? Array.from(new Set(rawCandidates.flatMap((w, idx) => [varyKbpiAdjectiveTone(w, toneSeed + idx * 3), w])))
    : rawCandidates;

  const isStemFresh = (w) => {
    const st = extractKbpiAdjectiveStem(w);
    if (!st) return true;
    return !usedStemsInMatrix?.has(st) && !priorUsedStems?.has(st);
  };
  const isMatrixStemFresh = (w) => {
    const st = extractKbpiAdjectiveStem(w);
    return !st || !usedStemsInMatrix?.has(st);
  };

  // 1순위: 단어·어근 모두 미사용 + 현재 매트릭스 내 다른 어투 우선
  const freshTonePick = candidates.find(w =>
    !usedInMatrix?.has(w) &&
    !priorUsed?.has(w) &&
    isStemFresh(w) &&
    !usedTonesInMatrix?.has(detectKbpiAdjectiveTone(w))
  );
  if (freshTonePick) return freshTonePick;

  // 2순위: 단어·어근 모두 미사용
  const freshStemPick = candidates.find(w => !usedInMatrix?.has(w) && !priorUsed?.has(w) && isStemFresh(w));
  if (freshStemPick) return freshStemPick;

  // 3순위: 단어 미사용 + 매트릭스 내 어근 미사용
  const freshPick = candidates.find(w => !usedInMatrix?.has(w) && !priorUsed?.has(w) && isMatrixStemFresh(w));
  if (freshPick) return freshPick;

  // 4순위: 매트릭스 내 단어·어근 미사용
  const matrixDistinctPick = candidates.find(w => !usedInMatrix?.has(w) && isMatrixStemFresh(w))
    || candidates.find(w => !usedInMatrix?.has(w));
  if (matrixDistinctPick) return matrixDistinctPick;

  return candidates[0] || fallback;
}

export async function resolveCategoryMeta(categoryName, policy = {}, industryKey = '') {
  const cleanCat = String(categoryName || '').replace(/브랜드$/g, '').trim() || '일반소비재';
  const { baseDict, learned } = loadBrandDictionary();

  // 1) 정확히 일치하거나 안전한 정방향 키워드 부분 일치 사전 항목 탐색 (역방향 '김치'->'김치냉장고' 오매칭 원천 차단)
  let matchedEntry = baseDict.categories?.[cleanCat] || null;
  if (!matchedEntry) {
    const keys = Object.keys(baseDict.categories || {}).sort((a, b) => b.length - a.length);
    const partialKey = keys.find(k => isSafePartialDictMatch(cleanCat, k));
    if (partialKey) matchedEntry = baseDict.categories[partialKey];
  }

  const codebookMap = resolveCodebookBrandMap(industryKey, cleanCat);
  const codebookBrands = codebookMap ? Object.values(codebookMap).map(s => String(s || '').trim()).filter(Boolean) : [];

  let brands = [];
  if (codebookBrands.length >= 3 || learned[cleanCat]?.brands?.length >= 3 || matchedEntry?.brands?.length >= 3) {
    const rawMerged = [...codebookBrands, ...(learned[cleanCat]?.brands || []), ...(matchedEntry?.brands || [])];
    const { rankedDistinctAll } = rankKbpiBrandsByPublicAwareness(rawMerged, { categoryName: cleanCat });
    brands = rankedDistinctAll.slice(0, 32);
  }

  // 2) 사전에 없는 미등록 산업군 등장 시 Gemini AI 실시간 추론 폴백
  if (brands.length < 3 && process.env.GEMINI_API_KEY) {
    try {
      const { GoogleGenerativeAI } = await import('@google/generative-ai');
      const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
      const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });
      const prompt = `한국능률협회컨설팅 K-BPI 소비자 브랜드 조사에서 "${cleanCat}" 산업군에 해당하는 대한민국 실제 유명 대표 브랜드명 6개(중복 없는 서로 다른 기업/단체 브랜드)와, 소비자가 떠올리는 짧은 이미지 표현(다양한 어투 예: 깔끔하다, 깔끔함., 깔끔해서., 편리한 편) 20개, 실제 주 구매/이용 경로 4개를 JSON으로만 반환해줘. 형식: {"brands":["..."],"adjectives":["..."],"channels":["..."]}`;
      const resp = await model.generateContent(prompt);
      const txt = resp.response.text().replace(/```json|```/g, '').trim();
      const parsed = JSON.parse(txt);
      if (Array.isArray(parsed.brands) && parsed.brands.length >= 3) {
        brands = selectDistinctKbpiBrands(parsed.brands, 12);
        saveLearnedCategoryBrands(cleanCat, brands);
        return {
          categoryName: cleanCat,
          brands,
          adjectives: buildCategoryAdjectivePool100(cleanCat, parsed.adjectives || [], 105),
          brandAdjectives: baseDict.brandAdjectives || {},
          channels: resolveSmartChannelPool(cleanCat, policy, baseDict)
        };
      }
    } catch (aiErr) {
      console.warn(`[K-BPI Gemini 브랜드 추론 폴백 경고: ${cleanCat}]`, aiErr.message);
    }
  }

  if (brands.length < 3) {
    if (/구호개발단체|NGO|자선|후원/.test(cleanCat)) {
      brands = ['월드비전', '굿네이버스', '초록우산 어린이재단', '유니세프', '세이브더칠드런', '대한적십자사', '사랑의열매'];
    } else if (/병원|의료원|검진/.test(cleanCat)) {
      brands = ['서울아산병원', '세브란스병원', '삼성서울병원', '서울대학교병원', '가천대길병원', '인하대병원', '분당서울대학교병원', '아주대학교병원'];
    } else if (/대학|학교/.test(cleanCat)) {
      brands = ['서울대학교', '연세대학교', '고려대학교', '성균관대학교', '한양대학교', '인하대학교'];
    } else if (/백화점|아울렛|면세점/.test(cleanCat)) {
      brands = ['신세계백화점', '롯데백화점', '현대백화점', '갤러리아백화점', 'AK플라자'];
    } else if (/호텔|리조트|콘도/.test(cleanCat)) {
      brands = ['신라호텔', '롯데호텔', '조선호텔', '워커힐', '한화리조트', '소노호텔앤리조트'];
    } else if (/여행사/.test(cleanCat)) {
      brands = ['하나투어', '모두투어', '노랑풍선', '인터파크투어', '참좋은여행'];
    } else if (/교육|학습지|학원|인강/.test(cleanCat)) {
      brands = ['구몬학습', '눈높이', '웅진씽크빅', '메가스터디', '해커스', 'YBM'];
    } else if (/아파트|건설/.test(cleanCat)) {
      brands = ['래미안', '자이', '힐스테이트', '롯데캐슬', '푸르지오', '더샵'];
    } else {
      brands = ['삼성', 'LG', '롯데', 'CJ', '현대', '신세계'];
    }
  }

  const channels = resolveSmartChannelPool(cleanCat, policy, baseDict);

  // 산업군별로 항상 100개 이상의 다중 어투 맞춤형 연상 형용사 풀 보장 (중점 기호·이유어미·피동기본형 100% 자연화)
  const useFreshSectorPool = /펫보험|반려견|반려묘|건강간편식|요소수|자동차배터리|엔진오일|프라이빗뱅킹|은퇴설계|장류|식용유|아파트|오피스텔|김치냉장고|척추의료기기|안마의자|밥솥|정수기|공기청정기|복합오븐|뷰티케어가전|음식물처리기|유모차|비즈니스캐주얼|모바일뱅킹|통합금융플랫폼|채용\s*플랫폼|부동산플랫폼|중고차플랫폼|숙박예약플랫폼|전자책|오디오북|미용의료\s*플랫폼|병원예약|비대면진료|홈플랫폼|중고거래플랫폼|비만치료제|탈모치료제|아토피케어|더마코스메틱|헤어&뷰티|샴푸|보일러|온수기|내비게이션|모빌리티|카셰어링|렌터카|주유소|휘발유|전기차\s*충전|호텔|콘도\/리조트|리조트|항공|고속버스|여행사|테마파크|워터파크|영화관|휴게소|시니어|숙취해소|소주|맥주|막걸리|전통주|세탁세제|섬유유연제|화장지|주방용품|밀폐용기|텀블러|알뜰폰|이동통신|초고속인터넷|IPTV/.test(cleanCat);
  const catAdjs = (!useFreshSectorPool && Array.isArray(matchedEntry?.adjectives))
    ? matchedEntry.adjectives.map(sanitizeKbpiAdjectiveText).filter(Boolean)
    : [];
  const adjectives = (catAdjs.length >= 95
    ? Array.from(new Set(catAdjs))
    : buildCategoryAdjectivePool100(cleanCat, catAdjs, 105)).map(sanitizeKbpiAdjectiveText).filter(Boolean);

  const sanitizedBrandAdjs = {};
  if (baseDict.brandAdjectives && typeof baseDict.brandAdjectives === 'object') {
    for (const [bk, arr] of Object.entries(baseDict.brandAdjectives)) {
      if (Array.isArray(arr)) {
        sanitizedBrandAdjs[bk] = Array.from(new Set(arr.map(sanitizeKbpiAdjectiveText).filter(Boolean)));
      }
    }
  }

  return {
    categoryName: cleanCat,
    brands,
    adjectives,
    brandAdjectives: sanitizedBrandAdjs,
    channels
  };
}

/**
 * 문항 3(1~9번) 점수 생성기:
 * - 절대 동일 점수 일렬(444444444 등) 금지!
 * - 3, 4, 5점 범위 내에서 자연스러운 분산 보장
 * - 11번 태도(attitudeChoice)도 주 이용 열(col 0)과 보조 열(col 1~2) 간 획일화 방지
 */
export function generateKbpiMatrixScores(rngOrOpts = Math.random, hasPurchaseExpArg = true, colIdxArg = 0) {
  const isObj = rngOrOpts && typeof rngOrOpts === 'object';
  const rng = typeof rngOrOpts === 'function' ? rngOrOpts : (typeof rngOrOpts?.rng === 'function' ? rngOrOpts.rng : Math.random);
  const hasPurchaseExp = isObj ? (rngOrOpts.hasPurchaseExp !== false) : Boolean(hasPurchaseExpArg);
  const colIdx = isObj ? Number(rngOrOpts.colIdx || 0) : Number(colIdxArg || 0);
  const pool = hasPurchaseExp
    ? (colIdx === 0 ? [3, 4, 4, 5, 5, 5] : [3, 3, 4, 4, 4, 5])
    : [3, 3, 3, 4, 4, 5];
  let scores = [];
  for (let attempt = 0; attempt < 10; attempt++) {
    scores = [];
    for (let i = 0; i < 9; i++) {
      scores.push(pool[Math.floor(rng() * pool.length)]);
    }
    if (new Set(scores).size >= 2) break;
  }
  if (new Set(scores).size < 2) {
    scores[0] = 4;
    scores[1] = 3;
    scores[2] = 5;
  }
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  const overallSatisfaction = Math.max(3, Math.min(5, Math.round(avg)));

  // 11번 평소 태도 보기 결정 (핵심 절대 규칙 + 열 간 동일응답 분산):
  // - 구입경험이 '없음(아니오)'이면 4·5번 체크 절대 불가 -> 반드시 1, 2, 3번 중(2 또는 3번 우선) 선택!
  // - 구입경험이 '있음(예)'일 때 1번열(주 이용)은 4·5번 균형 배분, 2~3번열(보조 경험)은 3·4·5번 자연 분산!
  let attitudeChoice;
  if (!hasPurchaseExp) {
    attitudeChoice = rng() < 0.45 ? 2 : 3;
  } else if (colIdx === 0) {
    attitudeChoice = overallSatisfaction >= 4 ? (rng() < 0.48 ? 5 : 4) : 3;
  } else if (overallSatisfaction === 5) {
    attitudeChoice = rng() < 0.50 ? 5 : 4;
  } else if (overallSatisfaction === 4) {
    attitudeChoice = rng() < 0.45 ? 3 : 4;
  } else {
    attitudeChoice = rng() < 0.25 ? 2 : 3;
  }

  return {
    itemScores: scores,
    overallSatisfaction,
    attitudeChoice
  };
}

/**
 * 해당 산업군에 대한 구입경험('있음' | '없음') 결정
 * 우선순위: 0) ZQ 신상명세(10대/성별/무자녀/학령/소득/미혼대학생) 절대 불가 품목 안전 보정 -> 1) 시트 설정 -> 2) 목표 비중 확률
 */
export function decideCategoryPurchaseExp({
  categoryName,
  industryKey = '',
  categorySlotIdx = 0,
  categoryConfigs = [],
  ageGroup = '',
  age = 30,
  gender = '',
  maritalStatus = '',
  childrenCount = '',
  job = '',
  householdIncome = '',
  respondentAge,
  policy = {},
  rng = Math.random
}) {
  const cleanCat = String(categoryName || '').replace(/브랜드$/g, '').trim();
  const cleanKey = String(industryKey || '').trim();
  const effAge = respondentAge !== undefined ? Number(respondentAge) : Number(age);
  const cleanGender = String(gender || '').trim();
  const isTeen = String(ageGroup || '').includes('10대') || (effAge > 0 && effAge <= 19);

  // 0) 10대(미성년)·성별 전용·무자녀/부모연령 학령기·저소득 럭셔리·미혼대학생 차량정비/시공 품목은 구버전 캐시보다 우선하여 100% '없음' 강제 보정!
  if (isHardNoneForRespondent(categoryName, {
    age: effAge,
    ageGroup,
    gender: cleanGender,
    maritalStatus,
    childrenCount,
    job,
    householdIncome,
    teenAutoNone: policy.teenAutoNoneUnfitCategories !== false
  })) {
    return '없음';
  }
  if (isTeen && policy.teenAutoNoneUnfitCategories !== false) {
    if (TEEN_UNFIT_CATEGORY_KEYWORDS.some(kw => cleanCat.includes(kw))) {
      return '없음';
    }
  }
  if (cleanGender.startsWith('남') && MALE_UNFIT_CATEGORY_KEYWORDS.some(kw => cleanCat.includes(kw))) {
    return '없음';
  }
  if (cleanGender.startsWith('여') && FEMALE_UNFIT_CATEGORY_KEYWORDS.some(kw => cleanCat.includes(kw))) {
    return '없음';
  }

  // 1-A) 고유 산업군 코드(industryKey) 정확 일치 설정 최우선 적용 (35 vs 36 등 동일명 코드 분리 보장)
  if (cleanKey) {
    const keyCfg = categoryConfigs.find(c => String(c?.industryKey || '').trim() === cleanKey);
    if (keyCfg && (keyCfg.purchaseExp === '없음' || keyCfg.purchaseExp === '있음')) {
      return keyCfg.purchaseExp;
    }
  }

  // 1-B) 해당 순번 슬롯의 카테고리명이 정확히 일치하는 경우 적용
  const slotDirectCfg = categoryConfigs.find(c => Number(c?.slot) === Number(categorySlotIdx) + 1) || categoryConfigs[categorySlotIdx];
  if (slotDirectCfg) {
    const slotCn = String(slotDirectCfg.categoryName || '').replace(/브랜드$/g, '').trim();
    if (slotCn && slotCn === cleanCat && (slotDirectCfg.purchaseExp === '없음' || slotDirectCfg.purchaseExp === '있음')) {
      return slotDirectCfg.purchaseExp;
    }
  }

  // 1-C) 카테고리명 완전 일치('우유' vs '가공우유' 부분 오매칭 방지) -> 없을 때만 부분 일치 폴백
  const exactNamedCfg = categoryConfigs.find(c => {
    const cn = String(c?.categoryName || '').replace(/브랜드$/g, '').trim();
    return cn && cn === cleanCat;
  });
  const namedCfg = exactNamedCfg || categoryConfigs.find(c => {
    const cn = String(c?.categoryName || '').replace(/브랜드$/g, '').trim();
    return cn && (cleanCat.includes(cn) || cn.includes(cleanCat));
  });
  if (namedCfg && (namedCfg.purchaseExp === '없음' || namedCfg.purchaseExp === '있음')) {
    return namedCfg.purchaseExp;
  }

  // 2) 해당 순번 슬롯(0-based index 또는 slot = categorySlotIdx + 1)에 '없음'/'있음'이 사전 기재된 경우
  if (slotDirectCfg && !slotDirectCfg.categoryName && (slotDirectCfg.purchaseExp === '없음' || slotDirectCfg.purchaseExp === '있음')) {
    return slotDirectCfg.purchaseExp;
  }

  // 3) 품목별 일상 생활사용 빈도(및 구글 시트 [비중설정] 탭 오버라이드) 기반 '있음(있다)' 목표 비중 적용
  const fallbackRate = Number(policy.purchaseYesRate ?? 75);
  const yesRate = getKbpiCategoryTargetYesRate(categoryName, fallbackRate, policy.categoryRateOverrides || null);
  if (yesRate >= 100) return '있음';
  if (yesRate <= 0) return '없음';
  return (rng() * 100 < yesRate) ? '있음' : '없음';
}

/**
 * 스캔된 품목의 초기 권장 구입경험('있음' | '없음') 산출
 * - 품목별 일상 생활사용 빈도 비중 + 응답자 연령·성별 정합성을 반영하여 결정론적 추천값 반환
 */
export function recommendDefaultPurchaseExp({
  categoryName = '',
  ageGroup = '',
  age = 30,
  gender = '',
  seq = 1,
  uid = '',
  teenAutoNone = true,
  rateOverrides = null
} = {}) {
  return decideRealisticPurchaseExpSingle({
    categoryName,
    respondent: { age, ageGroup, gender, seq, uid },
    teenAutoNone,
    rateOverrides
  });
}

/**
 * [요구사항 3.1] DQ1 정보 습득 경로(2개 응답): '생성형 AI', '신문/잡지/카탈로그', '기타' 제외 후 랜덤 2개 선택
 */
export function pickKbpiDq1Keys(options = [], rng = Math.random) {
  const isExcludedDq1 = (opt) => {
    const ak = String(opt?.akey || opt?.K || '').trim();
    const lb = String(opt?.label || opt?.V || '').trim();
    if (ak === '6' || ak === '9' || ak === '10') return true;
    if (/생성형\s*AI|\bAI\b|신문|잡지|카탈로그|(^|\s)기타(\s|$)|없음|모름/i.test(lb)) return true;
    return false;
  };
  const valid = (Array.isArray(options) ? options : []).filter(o => !isExcludedDq1(o));
  const shuffled = shuffleWithRng(valid, rng);
  return shuffled.slice(0, 2);
}

/**
 * [요구사항 3.2] 구글 스프레드시트의 (연령·학력·직업·가구소득·결혼여부·가족수·자녀수) 데이터를
 * Survey 230의 ZQ1 ~ ZQ5_2 공식 보기 코드(akey)로 1:1 정밀 매핑
 */
export function resolveKbpiZqAnswers(rawSlot = {}) {
  const enriched = enrichKbpiRespondentDemographics(rawSlot);
  const age = Number(rawSlot.age || rawSlot.ceoAge || 30);

  // ZQ1: 연령대 (만 나이 십의 자리와 100% 일치 필수 — CONFIRM 검증 통과 보장)
  const zq1Key = String(Math.min(5, Math.max(1, Math.floor(age / 10))));

  // ZQ2: 학력 (1:중졸이하, 2:고졸이하, 3:중/고등학생, 4:대학생, 5:대졸, 6:대학원 재학/졸업)
  const edu = String(rawSlot.education || enriched.education || '').trim();
  let zq2Key = '5';
  if (/대학원|석사|박사/.test(edu)) zq2Key = '6';
  else if (/대학생|대학\s*재학/.test(edu)) zq2Key = '4';
  else if (/중\/고등|중고등|고등학생|중학생|고교\s*재학/.test(edu)) zq2Key = '3';
  else if (/중졸/.test(edu)) zq2Key = '1';
  else if (/고졸/.test(edu)) zq2Key = '2';
  else if (/대졸|대학\s*졸업|전문대/.test(edu)) zq2Key = '5';
  else if (age <= 19) zq2Key = '3';

  // ZQ3: 직업 (1:농림어업, 2:자영업, 3:사무직, 4:판매/서비스직, 5:관리직, 6:생산직, 7:전문직, 8:기술직, 9:중/고등학생, 10:대학생, 11:주부, 12:무직, 13:기타)
  const job = String(rawSlot.job || enriched.job || '').trim();
  let zq3Key = '3';
  let zq3EtcText = '';
  if (/농업|어업|임업/.test(job)) zq3Key = '1';
  else if (/자영업|사업/.test(job)) zq3Key = '2';
  else if (/사무/.test(job)) zq3Key = '3';
  else if (/판매|서비스/.test(job)) zq3Key = '4';
  else if (/관리|임원/.test(job)) zq3Key = '5';
  else if (/생산|노무|기능/.test(job)) zq3Key = '6';
  else if (/전문|의사|약사|교사|강사/.test(job)) zq3Key = '7';
  else if (/기술|엔지니어|개발/.test(job)) zq3Key = '8';
  else if (/중\/고등|중고등|고등학생|중학생/.test(job)) zq3Key = '9';
  else if (/대학생/.test(job)) zq3Key = '10';
  else if (/주부/.test(job)) zq3Key = '11';
  else if (/무직|취준|구직/.test(job)) zq3Key = '12';
  else if (job) {
    zq3Key = '13';
    zq3EtcText = job.replace(/^기타\s*[:()-]?\s*/, '').trim() || '프리랜서';
  }

  // ZQ4: 월평균 가구소득 (1:200만원 미만, 2:200~399만원, 3:400~599만원, 4:600~799만원, 5:800만원 이상)
  const inc = String(rawSlot.householdIncome || enriched.householdIncome || '').trim();
  let zq4Key = '3';
  if (/200\s*만?\s*원?\s*미만|^1\b|^1\d\d/.test(inc)) zq4Key = '1';
  else if (/200\s*[~-]\s*399|200|300/.test(inc)) zq4Key = '2';
  else if (/400\s*[~-]\s*599|400|500/.test(inc)) zq4Key = '3';
  else if (/600\s*[~-]\s*799|600|700/.test(inc)) zq4Key = '4';
  else if (/800|900|1,?000|이상/.test(inc)) zq4Key = '5';

  // ZQ5: 결혼 여부 (1:미혼, 2:기혼, 3:기타(이혼/사별/별거), 4:비혼)
  const mar = String(rawSlot.maritalStatus || enriched.maritalStatus || '').trim();
  let zq5Key = age <= 29 ? '1' : '2';
  if (/비혼/.test(mar)) zq5Key = '4';
  else if (/기타|이혼|사별|별거/.test(mar)) zq5Key = '3';
  else if (/기혼/.test(mar)) zq5Key = '2';
  else if (/미혼/.test(mar)) zq5Key = '1';

  // ZQ5_1: 가족 수 (1:1명(본인), 2:2명, 3:3명, 4:4명, 5:5명 이상)
  const fam = String(rawSlot.familySize || enriched.familySize || '4명').trim();
  const famMatch = fam.match(/(\d+)/);
  const famNum = famMatch ? Number(famMatch[1]) : 4;
  const zq5_1Key = String(Math.min(5, Math.max(1, famNum)));

  // ZQ5_2: 자녀 수 (1:1명, 2:2명, 3:3명, 4:4명 이상, 5:해당사항 없음)
  // 주의: Survey 230 HIDE 규칙상 [ZQ5_1=1](가족수 1명)일 때 1~4번 보기가 숨겨지고 5번(해당사항 없음)만 활성화됨!
  const ch = String(rawSlot.childrenCount || enriched.childrenCount || '').trim();
  let zq5_2Key = '5';
  if (zq5_1Key === '1') {
    zq5_2Key = '5';
  } else if (/해당\s*사항\s*없음|해당없음|없음|^0(?:\.0+)?$/.test(ch) || !ch) {
    zq5_2Key = '5';
  } else {
    const chMatch = ch.match(/(\d+)/);
    const chNum = chMatch ? Number(chMatch[1]) : 0;
    zq5_2Key = chNum <= 0 ? '5' : String(Math.min(4, chNum));
  }

  return {
    zq1Key,
    zq2Key,
    zq3Key,
    zq3EtcText,
    zq4Key,
    zq5Key,
    zq5_1Key,
    zq5_2Key,
    labels: {
      education: edu,
      job,
      householdIncome: inc,
      maritalStatus: mar,
      familySize: fam,
      childrenCount: zq5_1Key === '1' ? '해당사항 없음(1인가구 보정)' : (ch || '해당사항 없음')
    }
  };
}

/**
 * 슬롯 목록 화면에서 대상 응답자(고유번호 uid / 최종id finalId / 지역 / 성별 / 연령대) 행을 찾아 [시작] 클릭
 */
async function findAndStartRespondentSlot({
  context,
  listPage,
  slotData,
  emitLog
}) {
  const uid = String(slotData.uid || '').trim();
  const finalId = String(slotData.finalId || '').trim();
  const region = String(slotData.region || '').trim();
  const gender = String(slotData.gender || slotData.ceoGender || '').trim();
  const ageGroup = String(slotData.ageGroup || '').trim();

  emitLog(`[슬롯 탐색] #${slotData.seq || slotData.index} ${slotData.name} (${region}/${gender}/${ageGroup}, 최종id=${finalId}, 고유번호=${uid}) 탐색... (URL: ${listPage.url()})`);

  // GetData(/Cati/Capi/) 페이지당 표시 개수(10개씩..100개씩/전체) 셀렉터가 있으면 '전체'(또는 최대치)로 확장
  const expandListRowsToMax = async () => {
    const changedTo = await listPage.evaluate(() => {
      const selects = Array.from(document.querySelectorAll('select'));
      for (const sel of selects) {
        const opts = Array.from(sel.options || []).map(o => ({
          val: String(o.value ?? ''),
          txt: (o.textContent || '').trim()
        }));
        const isPageSizeSel =
          sel.matches('select.ROW_PER_PAGE, [name*="per" i], [name*="size" i]') ||
          opts.some(o => /^(20|30|50|100)(개씩|개|건)$/.test(o.txt));
        if (!isPageSizeSel) continue;

        const bestOpt =
          opts.find(o => /^전체$/.test(o.txt) || /^(all|-1|9999|1000|500)$/i.test(o.val)) ||
          ['500', '300', '200', '100']
            .map(t => opts.find(o => o.val === t || new RegExp(`^${t}(개씩|개|건|\\b)`).test(o.txt)))
            .find(Boolean);

        if (bestOpt && String(sel.value) !== bestOpt.val) {
          sel.value = bestOpt.val;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          if (typeof window.$ !== 'undefined') window.$(sel).val(bestOpt.val).trigger('change');
          return bestOpt.txt || bestOpt.val;
        }
      }
      return '';
    }).catch(err => {
      console.warn('[K-BPI 페이지 크기 확장 경고]', err.message);
      return '';
    });
    if (changedTo) {
      await listPage.waitForTimeout(1800);
    }
  };
  await expandListRowsToMax();

  const scanCurrentDomForSlot = async () => {
    return listPage.evaluate(({ targetUid, targetFinalId, targetReg, targetGen, targetAg }) => {
      document.querySelectorAll('[data-kbpi-target-start]').forEach(el => el.removeAttribute('data-kbpi-target-start'));

      const rawRows = Array.from(
        document.querySelectorAll('table.list-data tbody tr, table tbody tr, [role="row"], .ag-row, .tui-grid-row')
      ).filter(r => {
        if (r.closest('thead')) return false;
        const t = (r.innerText || '').trim();
        if (!t) return false;
        if (/최종\s*id/i.test(t) && /조사지역/.test(t)) return false;
        return true;
      });

      // 주의: '진행중'(상태 열 텍스트)이나 '참여'(헤더/필터 텍스트)가 매칭되지 않도록 실제 버튼 태그 + 명확한 시작 동사만 허용!
      const btnTextRegex = /^(시작|조사\s*시작|이어하기|재시작|계속|계속하기|설문\s*참여|참여하기)$/;
      const excludeBtnRegex = /삭제|취소|중단|제외|초기화/;

      for (const rowEl of rawRows) {
        let rowObj = {};
        const rawObjAttr = rowEl.getAttribute('data-object');
        if (rawObjAttr) {
          try { rowObj = JSON.parse(rawObjAttr); } catch (e) { rowObj = {}; }
        }
        const rowAttrUid = String(
          rowEl.getAttribute('data-uid') ||
          rowEl.getAttribute('data-id') ||
          rowObj._id ||
          rowObj.UID ||
          rowObj['고유번호'] ||
          ''
        ).trim();
        const rowAttrFinalId = String(rowObj['최종id'] ?? rowObj['최종ID'] ?? '').trim();

        const cellEls = Array.from(
          rowEl.querySelectorAll('td, [role="gridcell"], [role="cell"], .ag-cell, .tui-grid-cell')
        );
        const cells = cellEls.length > 0
          ? cellEls.map(c => (c.innerText || '').trim())
          : (rowEl.innerText || '').split(/[\t\n]+/).map(s => s.trim()).filter(Boolean);
        const fullText = cells.join(' | ');

        const hasUid = Boolean(
          targetUid && (rowAttrUid === targetUid || fullText.includes(targetUid))
        );
        const hasExactFinalId = Boolean(
          targetFinalId && (rowAttrFinalId === targetFinalId || cells.some(c => c === targetFinalId))
        );
        const demoMatches =
          (!targetReg || fullText.includes(targetReg) || String(rowObj['조사지역'] || '').includes(targetReg)) &&
          (!targetGen || cells.includes(targetGen) || String(rowObj['성별'] || '') === targetGen) &&
          (!targetAg || fullText.includes(targetAg) || String(rowObj['연령'] || '').includes(targetAg));

        if (!hasUid && !(hasExactFinalId && demoMatches)) continue;

        // GetData(r.survey.co.kr) 세션 기반 직접 설문 URL 백업 산출
        let directSurveyUrl = '';
        try {
          const resolvedUid = rowAttrUid || targetUid;
          const akList = Array.isArray(window.ACCESS_KEYS) ? window.ACCESS_KEYS : [];
          const realAk = (akList.find(k => k.NAME === 'REAL') || akList[0])?._id || '';
          const cuLoginId = sessionStorage.CU_LOGIN_ID || '';
          const cuId = sessionStorage.CU_ID || '';
          const domain = window.DOMAIN || location.host;
          if (realAk && resolvedUid && /survey\.co\.kr|kmaresearch\.co\.kr/i.test(domain)) {
            directSurveyUrl = `https://${domain}/?ACCESS_KEY=${encodeURIComponent(realAk)}&UID=${encodeURIComponent(resolvedUid)}` +
              (cuId ? `&__CU_ID=${encodeURIComponent(cuId)}` : '') +
              (cuLoginId ? `&__CU_LOGIN_ID=${encodeURIComponent(cuLoginId)}` : '');
          }
        } catch (urlErr) {
          directSurveyUrl = '';
        }

        // 완료 상태 먼저 확인 (상태 코드 COMPLETE 또는 완료 텍스트 — 2순위 Y좌표 탐색 시 인접 아랫행 버튼 오클릭 원천 차단!)
        const compCode = String(rowObj.COMPLETE || '').toUpperCase();

        // 1순위: 동일 행(rowEl) 내부의 실제 <button> / <a> / <input> 요소만 탐색 (span/div 상태셀 배제!)
        const realRowControls = Array.from(
          rowEl.querySelectorAll('button, a, input[type="button"], input[type="submit"]')
        ).filter(el => !el.disabled && !excludeBtnRegex.test((el.innerText || el.value || '').trim()));

        let matchedBtn =
          realRowControls.find(el => el.matches('button.join, button[class*="join"], button[class*="start"], a[class*="join"]')) ||
          realRowControls.find(el => btnTextRegex.test((el.innerText || el.value || '').trim())) ||
          realRowControls[0] ||
          null;

        if (!matchedBtn && (compCode === 'COMPLETE' || cells.includes('COMPLETE') || cells.includes('완료'))) {
          return { found: true, hasBtn: false, alreadyDone: true, rowText: fullText.slice(0, 160) };
        }

        // 2순위: 우측 고정 열 분리 테이블 구조인 경우 tbody 내 실제 <button>/<a>만 동일 행 Y좌표(0.35행 이내) 정렬 매칭
        if (!matchedBtn) {
          rowEl.scrollIntoView({ block: 'center', inline: 'nearest' });
          const rowRect = rowEl.getBoundingClientRect();
          const rowMidY = rowRect.top + rowRect.height / 2;
          const tolerance = Math.max(8, rowRect.height * 0.35);
          const tbodyBtns = Array.from(
            document.querySelectorAll('table tbody button, table tbody a, .fixed-right button, [role="gridcell"] button')
          ).filter(el => {
            if (el.disabled || el.offsetParent === null) return false;
            const txt = (el.innerText || el.value || '').trim();
            return !excludeBtnRegex.test(txt) && (btnTextRegex.test(txt) || el.matches('.join, [class*="start"]'));
          });
          const aligned = tbodyBtns
            .map(btn => {
              const br = btn.getBoundingClientRect();
              return { btn, diffY: Math.abs((br.top + br.height / 2) - rowMidY) };
            })
            .filter(x => x.diffY <= tolerance)
            .sort((a, b) => a.diffY - b.diffY);
          if (aligned[0]) matchedBtn = aligned[0].btn;
        }

        if (matchedBtn) {
          matchedBtn.scrollIntoView({ block: 'center', inline: 'center' });
          matchedBtn.setAttribute('data-kbpi-target-start', '1');
          return {
            found: true,
            hasBtn: true,
            rowText: fullText.slice(0, 160),
            btnText: (matchedBtn.innerText || matchedBtn.value || '시작').trim(),
            btnTag: `${matchedBtn.tagName}.${matchedBtn.className || ''}`,
            directSurveyUrl
          };
        }

        if (/\b완료\b/.test(fullText) && !directSurveyUrl) {
          return { found: true, hasBtn: false, alreadyDone: true, rowText: fullText.slice(0, 160) };
        }

        if (directSurveyUrl) {
          return {
            found: true,
            hasBtn: false,
            rowText: fullText.slice(0, 160),
            directSurveyUrl
          };
        }
      }

      return { found: false, rowCount: rawRows.length };
    }, {
      targetUid: uid,
      targetFinalId: finalId,
      targetReg: region,
      targetGen: gender,
      targetAg: ageGroup
    });
  };

  const waitGetDataSurveyReady = async (targetPage, timeoutMs = 15000) => {
    await targetPage.waitForFunction(
      () => {
        const txt = (document.body?.innerText || '').trim();
        return txt.length > 0 && txt !== 'Loading..' && !/^Loading\.+$/i.test(txt);
      },
      { timeout: timeoutMs }
    ).catch(err => emitLog(`설문 초기 로딩 대기 경고: ${err.message}`, 'warn'));
  };

  const clickMatchedStartButton = async (matchInfo) => {
    if (matchInfo.alreadyDone && !matchInfo.hasBtn) {
      return { alreadyCompleted: true, page: listPage };
    }

    const beforePagesCount = context.pages().length;
    const beforeUrl = listPage.url();
    const isFreshStart =
      /^(시작|조사\s*시작|설문\s*참여|참여하기)$/.test(String(matchInfo.btnText || '').trim()) ||
      /\|\s*할당\s*\|/.test(String(matchInfo.rowText || ''));

    if (matchInfo.hasBtn) {
      emitLog(`[슬롯 매칭 완료] "${matchInfo.rowText}" ➔ [${matchInfo.btnText}] (${matchInfo.btnTag}) 클릭!`);
      const popupPromise = context.waitForEvent('page', { timeout: 8500 }).catch(() => null);

      // 가로 스크롤 고정 헤더 간섭 방지를 위해 DOM 네이티브 클릭 우선 수행 (GetData button.join 표준 방식)
      await listPage.evaluate(() => {
        const btn = document.querySelector('[data-kbpi-target-start="1"]');
        if (btn) {
          btn.scrollIntoView({ block: 'center', inline: 'center' });
          btn.click();
        }
      });

      const popupPage = await popupPromise;
      if (popupPage) {
        await popupPage.waitForLoadState('domcontentloaded').catch(err => emitLog(`설문 팝업 로드 경고: ${err.message}`, 'warn'));
        await waitGetDataSurveyReady(popupPage, 15000);
        emitLog(`[설문 새 창 진입 완료] URL: ${popupPage.url()}`);
        return { alreadyCompleted: false, isFreshStart, page: popupPage };
      }

      // 만약 모달 확인창이 뜬 경우 승인 클릭 후 팝업 재확인
      const modalConfirmed = await listPage.evaluate(() => {
        const modals = Array.from(
          document.querySelectorAll('[role="dialog"], .modal, .swal2-container, .ant-modal, .layer-popup, .popup')
        ).filter(m => m.offsetParent !== null);
        for (const modal of modals) {
          const confirmBtn = Array.from(modal.querySelectorAll('button, a, input[type="button"]'))
            .find(b => b.offsetParent !== null && /^(확인|예|시작|조사\s*시작|계속|진행)$/.test((b.innerText || b.value || '').trim()));
          if (confirmBtn) {
            confirmBtn.click();
            return (confirmBtn.innerText || confirmBtn.value || '').trim();
          }
        }
        return '';
      }).catch(() => '');

      if (modalConfirmed) {
        emitLog(`[시작 확인 모달 승인] "${modalConfirmed}" 클릭`);
        const popupPage2 = await context.waitForEvent('page', { timeout: 7000 }).catch(() => null);
        if (popupPage2) {
          await popupPage2.waitForLoadState('domcontentloaded').catch(err => emitLog(`설문 팝업 로드 경고: ${err.message}`, 'warn'));
          await waitGetDataSurveyReady(popupPage2, 15000);
          emitLog(`[설문 새 창 진입 완료] URL: ${popupPage2.url()}`);
          return { alreadyCompleted: false, isFreshStart, page: popupPage2 };
        }
      }

      const currentPages = context.pages();
      if (currentPages.length > beforePagesCount) {
        const latestPg = currentPages[currentPages.length - 1];
        await waitGetDataSurveyReady(latestPg, 15000);
        return { alreadyCompleted: false, isFreshStart, page: latestPg };
      }
      if (listPage.url() !== beforeUrl) {
        await waitGetDataSurveyReady(listPage, 15000);
        return { alreadyCompleted: false, isFreshStart, page: listPage };
      }
    }

    // 백업: GetData 세션 직접 설문 URL(ACCESS_KEY + UID)로 새 탭 진입
    if (matchInfo.directSurveyUrl) {
      emitLog(`[GetData 직접 설문 URL 진입] ${matchInfo.directSurveyUrl}`);
      const directPage = await context.newPage();
      await directPage.goto(matchInfo.directSurveyUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await waitGetDataSurveyReady(directPage, 20000);
      return { alreadyCompleted: false, isFreshStart, page: directPage };
    }

    return null;
  };

  // 0) 먼저 현재 열려 있는 페이지에서 즉시 탐색 (이미 '전체' 확장 또는 동일 페이지인 경우 0ms 매칭)
  const immediateMatch = await scanCurrentDomForSlot();
  if (immediateMatch.found) {
    const startedNow = await clickMatchedStartButton(immediateMatch);
    if (startedNow) return startedNow;
  }

  // 현재 URL이 PAGE=2 이상이면 PAGE=1로 복귀 후 1페이지부터 전수 순회 (역순 슬롯 탐색 누락 원천 차단)
  const curListUrl = listPage.url() || '';
  if (/[?&]PAGE=([2-9]|\d{2,})\b/i.test(curListUrl)) {
    const page1Url = curListUrl.replace(/([?&]PAGE=)\d+/i, '$11');
    emitLog(`[슬롯 페이지 복귀] 현재 페이지(${curListUrl}) ➔ 1페이지(${page1Url}) 재진입...`);
    await listPage.goto(page1Url, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(err => {
      emitLog(`1페이지 URL 이동 경고: ${err.message}`, 'warn');
    });
    await listPage.waitForTimeout(1400);
    await expandListRowsToMax();
  }

  // Pass 1: 1페이지부터 순차 스캔 + GetData 숫자형 페이지네이션 / URL PAGE 파라미터 순회
  const getUrlPageNum = (u = '') => {
    const m = String(u).match(/[?&]PAGE=(\d+)/i);
    return m ? Number(m[1]) : 1;
  };
  const visitedPages = new Set([getUrlPageNum(listPage.url())]);
  for (let pageAttempt = 0; pageAttempt < 16; pageAttempt++) {
    const matchInfo = await scanCurrentDomForSlot();
    if (matchInfo.found) {
      const started = await clickMatchedStartButton(matchInfo);
      if (started) return started;
    }

    const curPgNum = getUrlPageNum(listPage.url());
    visitedPages.add(curPgNum);
    const targetNextPg = curPgNum + 1;

    const nextPageAction = await listPage.evaluate(({ seenPages, nextPgTarget }) => {
      document.querySelectorAll('[data-kbpi-next-page]').forEach(el => el.removeAttribute('data-kbpi-next-page'));

      // 1) GetData 표준 숫자 페이지 링크 (.pagination .page-link[data-page], .paging a[data-page])
      const dataPageLinks = Array.from(
        document.querySelectorAll('.pagination .page-link[data-page], .paging a[data-page], a[data-page], button[data-page]')
      )
        .map(el => ({ el, pg: Number(el.getAttribute('data-page')) }))
        .filter(x => Number.isFinite(x.pg) && x.pg >= 1 && !seenPages.includes(x.pg))
        .sort((a, b) => a.pg - b.pg);

      if (dataPageLinks[0]) {
        dataPageLinks[0].el.setAttribute('data-kbpi-next-page', '1');
        return { hasNext: true, nextPgNum: dataPageLinks[0].pg };
      }

      // 2) CAPI SPA 숫자 페이지 버튼("1", "2", "3", "4"...) 탐색 (테이블 바깥)
      const clickablesOutsideTable = Array.from(
        document.querySelectorAll('nav button, nav a, ul li button, ul li a, .pagination button, .pagination a, .paging button, .paging a, button, a, li[role="listitem"], span[role="button"]')
      ).filter(el => {
        if (el.closest('table')) return false;
        if (el.offsetParent === null || el.disabled) return false;
        if (el.classList.contains('disabled') || el.closest('.disabled') || el.getAttribute('aria-disabled') === 'true') return false;
        return true;
      });

      if (!seenPages.includes(nextPgTarget)) {
        const exactNumBtn = clickablesOutsideTable.find(el => (el.innerText || '').trim() === String(nextPgTarget));
        if (exactNumBtn) {
          exactNumBtn.setAttribute('data-kbpi-next-page', '1');
          return { hasNext: true, nextPgNum: nextPgTarget };
        }
      }

      // 3) 일반 다음(>, ›, 다음) 페이지 버튼
      const nextPg = clickablesOutsideTable
        .find(el => {
          const t = (el.innerText || el.getAttribute('aria-label') || '').trim();
          return /^(다음|다음\s*페이지|next|>|›|»)$/i.test(t);
        });
      if (nextPg && !seenPages.includes(nextPgTarget)) {
        nextPg.setAttribute('data-kbpi-next-page', '1');
        return { hasNext: true, nextPgNum: nextPgTarget };
      }
      return { hasNext: false };
    }, { seenPages: Array.from(visitedPages), nextPgTarget: targetNextPg });

    if (nextPageAction.hasNext) {
      visitedPages.add(nextPageAction.nextPgNum);
      const prevUrl = listPage.url();
      await listPage.evaluate(() => {
        const el = document.querySelector('[data-kbpi-next-page="1"]');
        if (el) el.click();
      });
      await listPage.waitForTimeout(1400);
      if (listPage.url() === prevUrl && /[?&]PAGE=\d+/i.test(prevUrl)) {
        const nextUrl = prevUrl.replace(/([?&]PAGE=)\d+/i, `$1${nextPageAction.nextPgNum}`);
        await listPage.goto(nextUrl, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(err => {
          emitLog(`페이지 #${nextPageAction.nextPgNum} URL 이동 경고: ${err.message}`, 'warn');
        });
        await listPage.waitForTimeout(1200);
      }
    } else {
      break;
    }
  }

  // 실패 시 원인 즉시 파악을 위한 현재 화면 진단 스냅샷 로깅
  const diag = await listPage.evaluate(() => {
    const headers = Array.from(document.querySelectorAll('th, [role="columnheader"]'))
      .map(el => (el.innerText || '').trim())
      .filter(Boolean)
      .slice(0, 18);
    const sampleRows = Array.from(document.querySelectorAll('table tbody tr, [role="row"]'))
      .slice(0, 4)
      .map(r => (r.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 140));
    return {
      url: location.href,
      title: document.title,
      headers,
      sampleRows,
      bodyPreview: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 260)
    };
  }).catch(err => ({ url: listPage.url(), err: err.message }));

  emitLog(
    `[슬롯 탐색 진단] URL=${diag.url} | 헤더=[${(diag.headers || []).join(', ')}] | 샘플행=${JSON.stringify(diag.sampleRows || [])} | 본문="${diag.bodyPreview || ''}"`,
    'warn',
    'SLOT_DIAG'
  );

  throw new Error(`CAPI 리스트에서 고유번호(${uid}) / 최종id(${finalId}) 슬롯을 찾을 수 없습니다. (현재 URL: ${diag.url || listPage.url()})`);
}

/**
 * 설문이 메인 문서가 아닌 iframe 내부에서 렌더링되는 경우 해당 Frame을 반환
 */
async function resolveActiveSurveyFrame(page) {
  const frames = page.frames();
  if (frames.length <= 1) return page;
  for (const frame of frames) {
    if (frame === page.mainFrame()) continue;
    const hasSurveyDom = await frame.evaluate(() => {
      const txt = (document.body?.innerText || '').trim();
      return txt.length > 15 && (/GP1|응답자\s*확인|다음|브랜드|\bSQ\s*1\b/i.test(txt) || document.querySelectorAll('input, select, button').length > 0);
    }).catch(() => false);
    if (hasSurveyDom) return frame;
  }
  return page;
}

/**
 * 현재 설문 화면의 단계 유형과 출제 산업군명(예: '생수', '음식물처리기')을 정밀 분류 (Survey 230 전 문항 100% 대응)
 */
async function classifyCurrentScreen(target) {
  return target.evaluate(() => {
    const bodyText = (document.body?.innerText || '').trim();
    const cleanLoadingProbe = bodyText.replace(/글자\s*크기|[─┼\-+]/g, '').trim();

    // GetData 비동기 전환 초기 Loading.. 상태 감지 ("글자크기 ─ ┼ Loading.." 포함)
    if (!cleanLoadingProbe || /^Loading\.{0,5}$/i.test(cleanLoadingProbe)) {
      return { screenType: 'LOADING', categoryName: '', progressPct: null, buttonTexts: [] };
    }

    const buttonTexts = Array.from(document.querySelectorAll('#next, button, input[type="button"], input[type="submit"], a'))
      .filter(el => el.offsetParent !== null)
      .map(el => (el.innerText || el.value || '').replace(/\s+/g, ' ').trim())
      .filter(t => t && t.length <= 24)
      .slice(0, 10);

    // 아직 CAPI 슬롯 리스트 화면에 머물러 있는 경우 명시적 분류
    if ((/실사코드/.test(bodyText) && /최종\s*id/i.test(bodyText)) || /진행\s*대상\s*리스트/.test(bodyText)) {
      return {
        screenType: 'CAPI_LIST_PENDING',
        categoryName: '',
        progressPct: null,
        buttonTexts,
        bodySnippet: bodyText.replace(/\s+/g, ' ').slice(0, 220)
      };
    }

    let categoryName = '';
    const bracketMatch = bodyText.match(/【\s*([^】]+?)\s*】/);
    const quoteBrandMatch = bodyText.match(/[‘'"]\s*([^’'"]+?)\s*브랜드\s*[’'"]\s*에\s*대한\s*내용/);
    if (bracketMatch) {
      categoryName = bracketMatch[1].trim();
    } else if (quoteBrandMatch) {
      categoryName = quoteBrandMatch[1].trim();
    }

    const pctMatch = bodyText.match(/(\d{1,3})\s*%/);
    const progressPct = pctMatch ? Number(pctMatch[1]) : null;
    const bodySnippet = bodyText.replace(/\s+/g, ' ').slice(0, 220);

    const visibleQNameEls = Array.from(
      document.querySelectorAll('[question-name], [question-type]')
    ).filter(el => el.offsetParent !== null);
    const visibleQNames = Array.from(new Set(
      visibleQNameEls
        .map(el => (el.getAttribute('question-name') || el.getAttribute('qname') || '').trim())
        .filter(Boolean)
    ));

    const qTypeEl = visibleQNameEls[visibleQNameEls.length - 1] || document.querySelector('[question-type]');
    const qNameAttr = visibleQNames[0] ||
      (qTypeEl ? (qTypeEl.getAttribute('question-name') || qTypeEl.getAttribute('qname') || '') : '');
    const indMatch = (visibleQNames.find(n => /--\d+$/.test(n)) || qNameAttr).match(/--(\d+)$/);
    const industryKey = indMatch ? indMatch[1] : '';

    if (!categoryName && industryKey && window.QO?.INDUSTRY?.ANSWERS) {
      const indItem = (window.QO.INDUSTRY.ANSWERS || []).find(x => String(x.K) === industryKey);
      if (indItem) {
        categoryName = String(indItem.DISPLAY || indItem.V || '').replace(/브랜드$/g, '').trim();
      }
    }

    const visibleControlCount = Array.from(
      document.querySelectorAll('input:not([type="hidden"]), select, textarea, .s-gradeclick')
    ).filter(el => el.offsetParent !== null).length;
    const domMeta = `qNames=[${visibleQNames.join(',')}],qType=${qTypeEl?.getAttribute('question-type') || '-'},grade=${document.querySelectorAll('.s-gradeclick').length},sel=${document.querySelectorAll('select').length},rad=${document.querySelectorAll('input[type="radio"]').length},cb=${document.querySelectorAll('input[type="checkbox"]').length},txt=${document.querySelectorAll('input[type="text"],input[type="number"],textarea').length}`;

    const baseRet = { qNameAttr, visibleQNames, industryKey, visibleControlCount, categoryName, progressPct, buttonTexts, bodySnippet, domMeta };

    // 스크리닝 탈락 / 쿼터 초과 화면 감지
    if (visibleQNames.some(q => /^(OUT|TXT_OUT|OVER|TXT_OVER|BAD|TXT_BAD)/i.test(q))) {
      return { screenType: 'SCREENED_OUT', ...baseRet };
    }

    // 설문 완료 화면 감지 (TXT_COMPLETE / COMPLETE)
    if (
      visibleQNames.some(q => /^(TXT_COMPLETE|COMPLETE\d*$)/i.test(q)) ||
      (/설문이\s*종료|조사가\s*완료|끝까지\s*응답해\s*주셔서\s*대단히\s*감사|응답해\s*주셔서\s*감사|참여해\s*주셔서\s*대단히\s*감사|수고하셨습니다/.test(bodyText) &&
        visibleControlCount === 0 &&
        !document.querySelector('#next'))
    ) {
      return { screenType: 'COMPLETED', ...baseRet };
    }

    // 0) 초기 안내문(TITLE + DESC)
    if (visibleQNames.includes('DESC') || visibleQNames.includes('TITLE')) {
      return { screenType: 'INTRO_DESC', ...baseRet };
    }

    // 1) GP1 위치 확인
    if (visibleQNames.includes('GP1') || (/GP1/.test(bodyText) && /현재\s*위치를\s*확인/.test(bodyText))) {
      return { screenType: 'GP1', ...baseRet };
    }

    // 2) WOKERD_DUP 응답자 신상명세 확인
    if (visibleQNames.includes('WOKERD_DUP') || document.querySelector('.worker-info-card') || (/응답자\s*확인/.test(bodyText) && /연령\s*\(\s*만\s*\)/.test(bodyText))) {
      return { screenType: 'PROFILE', ...baseRet };
    }

    // 3) SQ1 / SQ2 / SQ3 / M_CHECK
    if (visibleQNames.includes('SQ1')) return { screenType: 'SQ1', ...baseRet };
    if (visibleQNames.includes('SQ2')) return { screenType: 'SQ2_AGE', ...baseRet };
    if (visibleQNames.includes('SQ3')) return { screenType: 'SQ3_GENDER', ...baseRet };
    if (visibleQNames.includes('M_CHECK') || document.querySelector('[question-name="M_CHECK"] select')) {
      return { screenType: 'M_CHECK_REGION', ...baseRet };
    }
    if (visibleQNames.some(q => /^(GO_|KBPI_KNOWN)/i.test(q))) {
      return { screenType: 'ROUTING_INTERMEDIATE', ...baseRet };
    }
    if (document.querySelector('[question-name="INDUSTRY_ORDER"]') && visibleQNames.length === 0) {
      return { screenType: 'ALLOCATING_INDUSTRIES', ...baseRet };
    }

    // 4) 본 설문 산업군별 문항 (KBPI_Q1 ~ KBPI_Q8 및 특수 진단 블록)
    if (visibleQNames.some(q => /^KBPI_Q1_\d+--/i.test(q))) return { screenType: 'Q1_UNAIDED', ...baseRet };
    if (visibleQNames.some(q => /^KBPI_Q2--/i.test(q))) return { screenType: 'Q2_AIDED', ...baseRet };
    if (visibleQNames.some(q => /^KBPI_Q3--/i.test(q))) return { screenType: 'Q3_MATRIX', ...baseRet };
    if (visibleQNames.some(q => /^KBPI_Q4--/i.test(q))) return { screenType: 'Q4_RECENT_BRAND', ...baseRet };
    if (visibleQNames.some(q => /^KBPI_Q41--/i.test(q))) return { screenType: 'Q4_1_FACTOR', ...baseRet };
    if (visibleQNames.some(q => /^KBPI_Q41_CHANNEL--/i.test(q))) return { screenType: 'Q4_1_CHANNEL', ...baseRet };
    if (visibleQNames.some(q => /^KBPI_Q42--/i.test(q))) return { screenType: 'Q4_2_DETERGENT', ...baseRet };
    if (visibleQNames.some(q => /^KBPI_Q5--/i.test(q))) return { screenType: 'Q5_SAME_AS_Q4', ...baseRet };
    if (visibleQNames.some(q => /^KBPI_Q6(_?[12])?--/i.test(q))) return { screenType: 'Q6_YES_NO', ...baseRet };
    if (visibleQNames.some(q => /^KBPI_Q7--/i.test(q))) return { screenType: 'Q7_RANK_1_2', ...baseRet };
    if (visibleQNames.some(q => /^KBPI_Q8--/i.test(q))) return { screenType: 'Q8_RANK_1_2', ...baseRet };
    if (visibleQNames.some(q => /^KBPI_NGO/i.test(q))) return { screenType: 'KBPI_NGO_SPECIAL', ...baseRet };
    if (visibleQNames.some(q => /^KBPI_DIAG_/i.test(q))) return { screenType: 'KBPI_DIAG_SPECIAL', ...baseRet };

    // 5) 후반부 의견 및 배경변인 (3.1 DQ1 / 3.2 ZQ1~ZQ5_2 / 3.3 ZQ6 패널가입)
    if (visibleQNames.includes('DQ1')) return { screenType: 'DQ1_INFO_SOURCE', ...baseRet };
    if (visibleQNames.some(q => /^ZQ([1-5]|5_1|5_2)$/i.test(q))) return { screenType: 'ZQ_DEMOGRAPHICS', ...baseRet };
    if (visibleQNames.some(q => /^ZQ6(_1)?$/i.test(q)) || /한국능률협회컨설팅\s*패널로\s*가입/.test(bodyText)) {
      return { screenType: 'ZQ6_PANEL_INTENT', ...baseRet };
    }

    // 6) 텍스트·배지 폴백 (문항 코드가 변형된 경우 대비)
    if (!categoryName && (/\bSQ\s*1\b/i.test(bodyText) || /광고회사나\s*조사회사/.test(bodyText))) {
      return { screenType: 'SQ1', ...baseRet };
    }
    if (/1-1/.test(bodyText) && /가장\s*먼저\s*생각나는\s*브랜드/.test(bodyText)) {
      return { screenType: 'Q1_UNAIDED', ...baseRet };
    }
    if (/알고\s*계시는\s*브랜드를\s*모두/.test(bodyText)) {
      return { screenType: 'Q2_AIDED', ...baseRet };
    }
    if (/1점\s*~\s*5점으로\s*평가/.test(bodyText) || /전반적으로\s*만족한다/.test(bodyText)) {
      return { screenType: 'Q3_MATRIX', ...baseRet };
    }
    if (/고려하신\s*가장\s*중요한\s*요인/.test(bodyText)) {
      return { screenType: 'Q4_1_FACTOR', ...baseRet };
    }
    if (/어느\s*채널\s*\(\s*경로\s*\)\s*을?\s*통해서/.test(bodyText)) {
      return { screenType: 'Q4_1_CHANNEL', ...baseRet };
    }
    if (/가장\s*최근에[^\n]{0,35}(구입|이용|방문|사용)/.test(bodyText)) {
      return { screenType: 'Q4_RECENT_BRAND', ...baseRet };
    }

    let firstBadge = '';
    if (categoryName) {
      const badgeTexts = Array.from(document.querySelectorAll('div, span, th, td, strong'))
        .filter(el => el.children.length === 0 && el.offsetParent !== null)
        .map(el => (el.innerText || '').trim())
        .filter(t => /^(4|5|6|7|8)$/.test(t));
      firstBadge = badgeTexts[0] || '';

      if (firstBadge === '4') return { screenType: 'Q4_RECENT_BRAND', ...baseRet };
      if (firstBadge === '5' || /주\s*구입|가장\s*선호|주로\s*이용|가장\s*자주/.test(bodyText)) return { screenType: 'Q5_SAME_AS_Q4', ...baseRet };
      if (firstBadge === '6') return { screenType: 'Q6_YES_NO', ...baseRet };
      if (firstBadge === '7') return { screenType: 'Q7_RANK_1_2', ...baseRet };
      if (firstBadge === '8') return { screenType: 'Q8_RANK_1_2', ...baseRet };
    }

    const hasFinalBtn = Array.from(document.querySelectorAll('#next, button, input[type="button"], input[type="submit"], a'))
      .some(el => /조사\s*완료|설문\s*완료|최종\s*제출|완료하기|설문\s*종료/.test((el.innerText || el.value || '').trim()));
    const isEndOutroScreen = /^(END|OUTRO|FINISH|COMPLETE|LAST|SIGN|AGREE)/i.test(qNameAttr) ||
      /설문을?\s*마치|응답을?\s*완료하시려면|설문이\s*모두\s*끝났|개인정보\s*수집.*동의/.test(bodyText);
    if (hasFinalBtn || isEndOutroScreen) {
      return { screenType: 'FINAL_SUBMIT_GATE', ...baseRet };
    }

    return {
      screenType: 'GENERIC_STEP',
      badge: firstBadge,
      ...baseRet
    };
  });
}

/**
 * GetData 내장 상태(PD('INDUSTRY_ORDER') / A.PREV_DATA.INDUSTRY_ORDER / AO.INDUSTRY_ORDER + QO.INDUSTRY.ANSWERS)에서
 * 해당 응답자에게 배정된 전체 18~20개 브랜드(산업군) 순서를 일괄 추출
 */
async function extractAssignedIndustriesFromPage(target) {
  return target.evaluate(() => {
    try {
      let orderStr = '';
      if (typeof window.PD === 'function') {
        const pdObj = window.PD('INDUSTRY_ORDER');
        if (pdObj && pdObj.TEXT_1) orderStr = String(pdObj.TEXT_1);
      }
      if (!orderStr && window.A?.PREV_DATA?.INDUSTRY_ORDER?.TEXT_1) {
        orderStr = String(window.A.PREV_DATA.INDUSTRY_ORDER.TEXT_1);
      }
      if (!orderStr && window.AO?.INDUSTRY_ORDER?.TEXT_1) {
        orderStr = String(window.AO.INDUSTRY_ORDER.TEXT_1);
      }
      if (!orderStr && typeof window.Replacer === 'function') {
        const rep = String(window.Replacer('[KEY:INDUSTRY_ORDER/TEXT_1]') || '');
        if (rep && !rep.includes('KEY:INDUSTRY_ORDER')) orderStr = rep;
      }
      if (!orderStr) {
        const inp = document.querySelector('[question-name="INDUSTRY_ORDER"] input[data-column="TEXT_1"]');
        if (inp && inp.value) orderStr = String(inp.value);
      }

      const rawKeys = orderStr.split(',').map(s => s.trim()).filter(Boolean);
      const answers = Array.isArray(window.QO?.INDUSTRY?.ANSWERS) ? window.QO.INDUSTRY.ANSWERS : [];
      const byKey = new Map(answers.map(a => [String(a.K), a]));

      const assigned = [];
      const seenKeys = new Set();
      const displayCounts = new Map();

      for (const k of rawKeys) {
        const keyStr = String(k);
        if (seenKeys.has(keyStr)) continue;
        seenKeys.add(keyStr);

        const item = byKey.get(keyStr);
        const dispTitle = item ? String(item.DISPLAY || '').replace(/브랜드$/g, '').trim() : '';
        const vTitle = item ? String(item.INDUSTRY || item.V || '').replace(/브랜드$/g, '').trim() : '';
        const baseTitle = dispTitle || vTitle || keyStr;
        if (!baseTitle) continue;

        const prevCnt = displayCounts.get(baseTitle) || 0;
        displayCounts.set(baseTitle, prevCnt + 1);

        // 동일 표시명(DISPLAY) 품목이 2개 코드(예: 35·36 구호개발단체)로 배정된 경우 세부 산업군명(INDUSTRY/V) 우선 표기
        let finalTitle = baseTitle;
        if (prevCnt > 0 && vTitle && vTitle !== baseTitle) {
          finalTitle = vTitle;
        }

        assigned.push({
          industryKey: keyStr,
          categoryName: finalTitle,
          special: String(item?.SPECIAL || '')
        });
      }
      return assigned;
    } catch (err) {
      return [];
    }
  }).catch(err => {
    console.warn('[K-BPI 배정 산업군 추출 경고]', err.message);
    return [];
  });
}

function mergeAssignedIndustriesIntoConfigs({
  assigned = [],
  categoryConfigs = [],
  ageGroup = '',
  age = 30,
  gender = '',
  policy = {}
} = {}) {
  if (!Array.isArray(assigned) || assigned.length === 0) return categoryConfigs;

  const prevList = Array.isArray(categoryConfigs) ? [...categoryConfigs] : [];
  const usedPrevIndices = new Set();

  const nextConfigs = assigned.map((item, idx) => {
    const itemKey = String(item.industryKey || '').trim();
    const cleanItemCat = String(item.categoryName || '').replace(/브랜드$/g, '').trim();

    // 1순위: industryKey 일치 -> 2순위: 동일 슬롯 순번 + 카테고리명 일치 -> 3순위: 미사용 동일 카테고리명 -> 4순위: 동일 슬롯 순번
    let matchIdx = itemKey
      ? prevList.findIndex((c, pIdx) => !usedPrevIndices.has(pIdx) && String(c?.industryKey || '').trim() === itemKey)
      : -1;
    if (matchIdx < 0 && prevList[idx] && !usedPrevIndices.has(idx)) {
      const slotCat = String(prevList[idx]?.categoryName || '').replace(/브랜드$/g, '').trim();
      if (!slotCat || slotCat === cleanItemCat) matchIdx = idx;
    }
    if (matchIdx < 0 && cleanItemCat) {
      matchIdx = prevList.findIndex((c, pIdx) => !usedPrevIndices.has(pIdx) && String(c?.categoryName || '').replace(/브랜드$/g, '').trim() === cleanItemCat);
    }
    if (matchIdx >= 0) usedPrevIndices.add(matchIdx);

    const prevMatch = matchIdx >= 0 ? prevList[matchIdx] : (prevList[idx] || {});
    let exp = String(prevMatch.purchaseExp || '').trim();
    if (exp !== '있음' && exp !== '없음') {
      exp = recommendDefaultPurchaseExp({
        categoryName: item.categoryName,
        ageGroup,
        age,
        gender,
        teenAutoNone: policy.teenAutoNoneUnfitCategories !== false
      });
    }
    const mergedSlot = {
      slot: idx + 1,
      industryKey: itemKey || prevMatch.industryKey || '',
      categoryName: item.categoryName,
      purchaseExp: exp,
      topBrand: prevMatch.topBrand || '',
      channel: prevMatch.channel || ''
    };
    if (Array.isArray(prevMatch.q1Brands) && prevMatch.q1Brands.length > 0) mergedSlot.q1Brands = prevMatch.q1Brands;
    if (Array.isArray(prevMatch.q3Adjectives) && prevMatch.q3Adjectives.length > 0) mergedSlot.q3Adjectives = prevMatch.q3Adjectives;
    if (Array.isArray(prevMatch.q3Cols) && prevMatch.q3Cols.length > 0) mergedSlot.q3Cols = prevMatch.q3Cols;
    if (prevMatch.q3Summary) mergedSlot.q3Summary = prevMatch.q3Summary;
    return mergedSlot;
  });

  categoryConfigs.splice(0, categoryConfigs.length, ...nextConfigs);
  return categoryConfigs;
}

async function rawClickNextButton(target) {
  const preState = await target.evaluate(() => {
    const visQs = Array.from(document.querySelectorAll('[question-name], [question-type]'))
      .filter(el => el.offsetParent !== null)
      .map(el => (el.getAttribute('question-name') || el.getAttribute('qname') || '').trim())
      .filter(Boolean)
      .join(',');
    const pct = ((document.body?.innerText || '').match(/(\d{1,3})\s*%/) || [])[1] || '';
    return `${visQs}|${pct}`;
  }).catch(err => {
    console.warn(`[K-BPI rawClickNextButton preState 경고] ${err.message}`);
    return '';
  });

  const clicked = await target.evaluate(() => {
    const gdNext = document.querySelector('#next');
    if (gdNext && gdNext.offsetParent !== null && !gdNext.disabled) {
      gdNext.scrollIntoView({ block: 'center', inline: 'nearest' });
      gdNext.click();
      return (gdNext.innerText || gdNext.value || '다음').trim();
    }

    const nextRegex = /^(다음|다음으로|다음\s*단계|응답자\s*확인|확인|저장\s*후\s*다음|설문\s*시작|조사\s*시작|시작하기|동의|동의합니다|동의\s*후\s*시작)$/;
    const primaryCandidates = Array.from(document.querySelectorAll('button, input[type="button"], input[type="submit"], a'));
    const primaryBtn = primaryCandidates.find(el => {
      const txt = (el.innerText || el.value || '').replace(/\s+/g, ' ').trim();
      return el.offsetParent !== null && !el.disabled && nextRegex.test(txt);
    });
    if (primaryBtn) {
      primaryBtn.scrollIntoView({ block: 'center', inline: 'nearest' });
      primaryBtn.click();
      return (primaryBtn.innerText || primaryBtn.value || '').trim();
    }
    const fallbackBtn = Array.from(document.querySelectorAll('div, span')).find(el => {
      const txt = (el.innerText || '').trim();
      return el.offsetParent !== null && el.children.length === 0 && nextRegex.test(txt);
    });
    if (fallbackBtn) {
      fallbackBtn.click();
      return (fallbackBtn.innerText || '').trim();
    }
    return '';
  });

  if (clicked && preState) {
    // GetData /Join/Next 비동기 전환 대기 (최대 7.5초, 빠른 전환 시 200ms 내 즉시 반환)
    for (let w = 0; w < 36; w++) {
      await new Promise(res => setTimeout(res, 210));
      const post = await target.evaluate(({ prevSig }) => {
        const bodyTxt = (document.body?.innerText || '').trim();
        const cleanProbe = bodyTxt.replace(/글자\s*크기|[─┼\-+]/g, '').trim();
        if (!cleanProbe || /^Loading\.{0,5}$/i.test(cleanProbe)) {
          return 'LOADING';
        }
        const hasModal = Array.from(
          document.querySelectorAll('.bootbox.modal, .modal.in, .modal.show, .swal2-container, .ui-dialog, .tooltip-inner, .s-alert')
        ).some(m => m.offsetParent !== null && (m.innerText || '').trim().length > 0);
        if (hasModal) return 'ALERT';
        const visQs = Array.from(document.querySelectorAll('[question-name], [question-type]'))
          .filter(el => el.offsetParent !== null)
          .map(el => (el.getAttribute('question-name') || el.getAttribute('qname') || '').trim())
          .filter(Boolean)
          .join(',');
        const pct = (bodyTxt.match(/(\d{1,3})\s*%/) || [])[1] || '';
        const curSig = `${visQs}|${pct}`;
        return curSig !== prevSig ? 'CHANGED' : 'SAME';
      }, { prevSig: preState }).catch(err => {
        console.warn(`[K-BPI rawClickNextButton 전환감지 경고] ${err.message}`);
        return 'CHANGED';
      });

      if (post === 'CHANGED' || post === 'ALERT') break;
      if (post === 'LOADING') {
        // Loading.. 진입 확인 — 새 화면 렌더링 완료까지 최대 6초 추가 대기
        for (let lw = 0; lw < 25; lw++) {
          await new Promise(res => setTimeout(res, 240));
          const loaded = await target.evaluate(() => {
            const cleanProbe = (document.body?.innerText || '').replace(/글자\s*크기|[─┼\-+]/g, '').trim();
            return Boolean(cleanProbe && !/^Loading\.{0,5}$/i.test(cleanProbe));
          }).catch(err => {
            console.warn(`[K-BPI rawClickNextButton 로딩해제 경고] ${err.message}`);
            return true;
          });
          if (loaded) break;
        }
        break;
      }
      // 약 3.8초가 지나도 동일 화면에 머물고 Loading도 아니면 루프에 제어권 반환하여 재입력 허용
      if (w >= 18) break;
    }
  }

  return clicked;
}

export async function runKmacKbpiSurvey({
  campaign = null,
  slotData = {},
  policy: rawPolicy = {},
  quotaIndex = 1,
  pilotMode = false,
  safetyGuard = true,
  stopAtStepOverride = null,
  sharedSession = null,
  captureHtmlDumpPath = null,
  reportDir = null,
  recordVideo = false,
  onProgress = null
} = {}) {
  const policy = {
    ...DEFAULT_KBPI_POLICY,
    ...(campaign?.kbpiPolicy || campaign?.masterBaseline?.policy || {}),
    ...(rawPolicy || {})
  };

  const stopAtStep = stopAtStepOverride || (pilotMode ? (policy.pilotStopAtStep || 'FINAL_GATE') : (safetyGuard ? 'FINAL_GATE' : 'NONE'));
  const loginId = String(campaign?.loginId || slotData.loginId || KBPI_DEFAULT_LOGIN_ID).trim();
  const loginPw = String(campaign?.loginPw || loginId).trim();
  const seq = Number(slotData.seq || slotData.index || quotaIndex || 1);
  const uid = String(slotData.uid || '').trim();
  const finalId = String(slotData.finalId || '').trim();
  const region = String(slotData.region || '서울').trim();
  const gender = String(slotData.gender || slotData.ceoGender || '남').trim();
  const ageGroup = String(slotData.ageGroup || '20대').trim();
  const age = Number(slotData.age || slotData.ceoAge || 25);
  const respondentName = String(slotData.name || slotData.ceoName || '').trim();
  const phone = normalizeKoreanPhone(slotData.phone || '');

  const demoEnriched = enrichKbpiRespondentDemographics({
    ...slotData,
    loginId,
    seq,
    finalId,
    region,
    gender,
    age,
    ageGroup
  });
  const distInfo = computeKbpiDistrictDong(region, finalId, seq, loginId);
  let surveyDistrict = String(demoEnriched.surveyDistrict || distInfo.surveyDistrict).trim();
  let surveyDong = String(demoEnriched.surveyDong || distInfo.surveyDong).trim();
  const cityCode = distInfo.cityCode;

  const expectedGpsLabel = resolveKbpiExpectedGpsLabel(region, loginId, surveyDistrict);
  const gps = (slotData.latitude && slotData.longitude && slotData.gpsLabel === expectedGpsLabel)
    ? { baseLabel: slotData.gpsLabel, latitude: Number(slotData.latitude), longitude: Number(slotData.longitude) }
    : computeKbpiGps(region, finalId, seq, loginId, surveyDistrict);

  const categoryConfigs = normalizeCategoryConfigs(slotData.categoryConfigs || [], 20);
  const rng = makeSeededRng(`${uid}_${finalId}_${seq}_${respondentName}`);

  const emitLog = (message, level = 'info', step = '진행') => {
    if (typeof onProgress === 'function') {
      onProgress({ step, message, level });
    }
  };

  // [대전제 #13] 신상명세 등록·설문 실행 전 동일 계정 및 타 K-BPI 계정 전화번호 중복 100% 사전 차단 게이트
  const selfStatus = String(slotData.status || '').trim();
  const selfQs = String(slotData.quotaStatus || '').trim();
  const isSelfAlreadyExecuted =
    selfQs === 'completed' ||
    selfStatus === '완료' ||
    selfQs === 'pilot_done' ||
    /완료직전/.test(selfStatus);
  const phoneDigits = phone.replace(/\D/g, '');
  if (!isSelfAlreadyExecuted && phoneDigits.length >= 9) {
    const rankRow = (q = {}) => {
      const qs = String(q.quotaStatus || '').trim();
      const st = String(q.status || '').trim();
      if (qs === 'completed' || st === '완료') return 5;
      if ((qs === 'pilot_done' && !/문항4/.test(st)) || /완료직전/.test(st)) return 4;
      if (qs === 'q4_wait' || /문항4/.test(st)) return 3;
      if (qs === 'scanned' || /신상등록|스캔완료/.test(st)) return 2;
      return 1;
    };
    const selfRank = rankRow(slotData);
    const currentCampId = String(campaign?.id || '').trim();
    const allKbpiCamps = [];
    if (campaign && Array.isArray(campaign.quotaDatabase)) {
      allKbpiCamps.push(campaign);
    }
    try {
      for (const c of (getAllCampaigns() || [])) {
        if (!c || c.surveyType !== 'kmac_kbpi' || !Array.isArray(c.quotaDatabase)) continue;
        if (currentCampId && String(c.id).trim() === currentCampId) continue;
        allKbpiCamps.push(c);
      }
    } catch (storeErr) {
      // ignore store lookup failure in isolated unit tests
    }

    const extPhoneOwners = {
      ...(resolveKbpiSeoulProfile(loginId)?.capiExternalPhoneOwners || {}),
      ...(policy?.capiCompletedPhoneOwners || {})
    };
    let dupOwnerDesc = extPhoneOwners[phoneDigits] || '';
    if (!dupOwnerDesc) {
      for (const c of allKbpiCamps) {
        const isSameCamp = !currentCampId || String(c.id || '').trim() === currentCampId;
        for (const other of (c.quotaDatabase || [])) {
          if (!other) continue;
          const otherSeq = Number(other.seq || other.index || 0);
          const otherUid = String(other.uid || '').trim();
          if (isSameCamp && ((uid && otherUid === uid) || otherSeq === seq)) continue;
          const otherPh = normalizeKoreanPhone(other.phone || '').replace(/\D/g, '');
          if (!otherPh || otherPh !== phoneDigits) continue;
          const otherRank = rankRow(other);
          if (!isSameCamp || otherRank > selfRank || (otherRank === selfRank && otherSeq < seq)) {
            dupOwnerDesc = `${c.loginId || c.id}#${otherSeq} ${other.name || ''} (${other.status || other.quotaStatus || '활성'})`;
            break;
          }
        }
        if (dupOwnerDesc) break;
      }
    }

    if (dupOwnerDesc) {
      const dupMsg = `[전화번호 중복 사전 차단] #${seq} ${respondentName}(${phone}) — 기존 등록/배정 슬롯 [${dupOwnerDesc}]과 연락처가 중복되어 CAPI 진입을 원천 차단했습니다.`;
      emitLog(dupMsg, 'warn', 'DUP_PHONE_BLOCKED');
      return {
        success: false,
        excluded: true,
        duplicatePhoneBlocked: true,
        error: dupMsg,
        statusLabel: '번호중복 제외(확인필요)',
        quotaStatus: 'excluded',
        categoryConfigs,
        gps,
        surveyDistrict,
        surveyDong
      };
    }
  }

  const effectiveProxy = policy.proxyServer || process.env.KBPI_PROXY_SERVER || '';
  let browser = null;
  let context = sharedSession?.context || null;
  let openedSurveyTab = null;
  let activeSurveyPageRef = null;
  const ownsBrowser = !sharedSession;
  const alertHistory = [];
  const seenCategoriesOrder = [];
  const capturedSteps = [];
  let finalVideoUrl = '';
  let assignedIndustriesSynced = false;

  const cleanReportDir = reportDir ? String(reportDir).trim() : '';
  let reportWebBase = '';
  if (cleanReportDir) {
    try {
      if (!fs.existsSync(cleanReportDir)) {
        fs.mkdirSync(cleanReportDir, { recursive: true });
      }
      const normDir = cleanReportDir.replace(/\\/g, '/');
      const repIdx = normDir.lastIndexOf('/reports/');
      reportWebBase = repIdx >= 0 ? normDir.slice(repIdx) : `/reports/${path.basename(normDir)}`;
    } catch (mkErr) {
      console.warn('[K-BPI 리포트 폴더 생성 경고]', mkErr.message);
    }
  }

  const finalizeSessionMedia = async () => {
    if (!ownsBrowser) return finalVideoUrl;
    let rawVideoPath = '';
    const vidPage = openedSurveyTab || activeSurveyPageRef;
    if (cleanReportDir && recordVideo && vidPage && typeof vidPage.video === 'function') {
      try {
        const vidObj = vidPage.video();
        if (vidObj) {
          rawVideoPath = await vidObj.path();
        }
      } catch (vErr) {
        console.warn('[K-BPI 비디오 경로 조회 경고]', vErr.message);
      }
    }
    if (context) {
      await context.close().catch(e => console.warn('[K-BPI Context 종료 경고]', e.message));
      context = null;
    }
    if (browser) {
      await browser.close().catch(e => console.warn('[K-BPI Runner Browser 종료 경고]', e.message));
      browser = null;
    }
    if (rawVideoPath && cleanReportDir && fs.existsSync(rawVideoPath)) {
      try {
        const destVideoName = 'survey_recording.webm';
        const destVideoPath = path.join(cleanReportDir, destVideoName);
        if (path.resolve(rawVideoPath) !== path.resolve(destVideoPath)) {
          fs.copyFileSync(rawVideoPath, destVideoPath);
        }
        finalVideoUrl = `${reportWebBase}/${destVideoName}`;
      } catch (cpErr) {
        console.warn('[K-BPI 녹화 파일 저장 경고]', cpErr.message);
      }
    }
    return finalVideoUrl;
  };

  const htmlInspectionDump = captureHtmlDumpPath
    ? {
        extractedAt: new Date().toISOString(),
        respondent: { seq, uid, finalId, name: respondentName, region, gender, ageGroup, age },
        networkJoinPayloads: [],
        windowSchema: null,
        screens: [],
        seenCategories: [],
        alertHistory: [],
        finalOutcome: null
      }
    : null;
  const seenHtmlTemplateKeys = new Set();

  try {
    let listPage = sharedSession?.listPage || null;

    if (ownsBrowser) {
      browser = await launchChromium({
        headless: true,
        args: ['--ignore-certificate-errors'],
        ...(effectiveProxy ? { proxy: { server: effectiveProxy } } : {})
      });

      context = await browser.newContext({
        deviceMode: 'survey',
        surveyType: 'kmac_kbpi',
        surveyDeviceSeed: String(slotData?.uid || slotData?.seq || slotData?.name || quotaIndex || 1),
        regionHint: String(slotData?.region || slotData?.address || '서울특별시'),
        viewport: { width: 1360, height: 920 },
        locale: 'ko-KR',
        timezoneId: 'Asia/Seoul',
        geolocation: {
          latitude: gps.latitude,
          longitude: gps.longitude,
          accuracy: 14
        },
        permissions: ['geolocation'],
        ignoreHTTPSErrors: true,
        ...(cleanReportDir && recordVideo
          ? { recordVideo: { dir: cleanReportDir, size: { width: 1360, height: 920 } } }
          : {})
      });

      await context.addInitScript(({ lat, lng }) => {
        const mockPos = {
          coords: {
            latitude: lat,
            longitude: lng,
            accuracy: 14,
            altitude: null,
            altitudeAccuracy: null,
            heading: null,
            speed: null
          },
          timestamp: Date.now()
        };
        if (navigator.geolocation) {
          navigator.geolocation.getCurrentPosition = (success) => {
            setTimeout(() => success(mockPos), 120);
          };
          navigator.geolocation.watchPosition = (success) => {
            setTimeout(() => success(mockPos), 120);
            return 1;
          };
        }
      }, { lat: gps.latitude, lng: gps.longitude });

      if (htmlInspectionDump) {
        context.on('response', async (resp) => {
          try {
            const rUrl = resp.url() || '';
            if (!/\/Join\/|\/Survey\/|SNUM=230/i.test(rUrl)) return;
            const ct = (resp.headers()['content-type'] || '').toLowerCase();
            if (!ct.includes('json') && !/\/Join\/(Init|Next|Start|Load|GetData)/i.test(rUrl)) return;
            if (htmlInspectionDump.networkJoinPayloads.length >= 120) return;
            const bodyTxt = await resp.text();
            if (bodyTxt && bodyTxt.length <= 2500000) {
              let parsed = null;
              try { parsed = JSON.parse(bodyTxt); } catch (e) { parsed = bodyTxt.slice(0, 20000); }
              htmlInspectionDump.networkJoinPayloads.push({
                url: rUrl,
                status: resp.status(),
                data: parsed
              });
            }
          } catch (respErr) {
            console.warn('[K-BPI HTML 분석 응답 캡처 경고]', respErr.message);
          }
        });
      }

      const rootPage = await context.newPage();
      const attachDialogHandler = (pg) => {
        pg.on('dialog', async (dialog) => {
          const msg = dialog.message() || '';
          alertHistory.push(msg);
          emitLog(`[설문 알림] 🔔 "${msg}"`, 'warn', 'ALERT');
          try {
            await dialog.accept();
          } catch (err) {
            emitLog(`알림 수락 경고: ${err.message}`, 'warn', 'ALERT');
          }
        });
      };
      attachDialogHandler(rootPage);
      context.on('page', (newPg) => attachDialogHandler(newPg));

      listPage = await loginAndEnterKbpiCapiList({
        context,
        page: rootPage,
        loginId,
        loginPw,
        emitLog: (m, lv) => emitLog(m, lv, 'LOGIN')
      });
    } else {
      // 공유 세션 모드: 응답자별 고유 GPS 좌표를 즉시 갱신
      await context.setGeolocation({
        latitude: gps.latitude,
        longitude: gps.longitude,
        accuracy: 14
      });
    }

    // 2. 대상 응답자 슬롯 매칭 및 [시작] 클릭
    const slotEntry = await findAndStartRespondentSlot({
      context,
      listPage,
      slotData,
      emitLog: (m, lv) => emitLog(m, lv, 'SLOT')
    });

    if (slotEntry.alreadyCompleted) {
      emitLog(`[이미 완료된 슬롯] #${seq} ${respondentName} (${uid})는 CAPI 서버상 이미 완료 상태입니다.`, 'info', 'DONE');
      return {
        success: true,
        completed: true,
        alreadyCompleted: true,
        statusLabel: '완료',
        quotaStatus: 'completed',
        progress: '100%',
        categoryConfigs,
        gps,
        surveyDistrict,
        surveyDong
      };
    }

    let surveyPage = slotEntry.page;
    if (surveyPage !== listPage) {
      openedSurveyTab = surveyPage;
    }
    if (slotEntry.isFreshStart && categoryConfigs.length > 0) {
      emitLog(
        `[CAPI 초기(할당/시작) 상태 감지] #${seq} ${respondentName} (${uid}) — 기존 스캔/응답 캐시(${categoryConfigs.length}개 품목)를 비우고 신규 배정 품목 기준으로 재진행합니다.`,
        'info',
        'RESET_CACHE'
      );
      categoryConfigs.splice(0, categoryConfigs.length);
    }
    // 응답자 탭 내부 navigator.geolocation 2중 보강 (공유 세션에서도 개별 좌표 보장)
    await surveyPage.evaluate(({ lat, lng }) => {
      const mockPos = {
        coords: {
          latitude: lat,
          longitude: lng,
          accuracy: 14,
          altitude: null,
          altitudeAccuracy: null,
          heading: null,
          speed: null
        },
        timestamp: Date.now()
      };
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition = (success) => {
          setTimeout(() => success(mockPos), 90);
        };
        navigator.geolocation.watchPosition = (success) => {
          setTimeout(() => success(mockPos), 90);
          return 1;
        };
      }
    }, { lat: gps.latitude, lng: gps.longitude }).catch(err => console.warn('[K-BPI 탭 GPS 보강 경고]', err.message));

    await surveyPage.waitForTimeout(1100);

    const categoryRuntimeMap = new Map();
    const claimedConfigSlots = new Set();
    const usedFirstBrandsByCategoryName = new Map();
    const respondentUsedAdjectives = new Set();
    const respondentUsedAdjectiveStems = new Set();
    const respondentUsedReasons = new Set();
    const respondentUsedReasonStems = new Set();

    const syncAssignedIndustriesOnce = async (targetFrame) => {
      if (assignedIndustriesSynced) return;
      const assigned = await extractAssignedIndustriesFromPage(targetFrame);
      if (assigned.length > 0) {
        mergeAssignedIndustriesIntoConfigs({
          assigned,
          categoryConfigs,
          ageGroup,
          age,
          gender,
          policy
        });
        assignedIndustriesSynced = true;
        emitLog(
          `[배정 브랜드 전수 스캔 완료] 총 ${assigned.length}개 품목 확인: [${assigned.map((a, i) => `${i + 1}.${a.categoryName}(${categoryConfigs[i]?.purchaseExp || '있음'})`).join(', ')}]`,
          'info',
          'SCAN'
        );
      }
    };

    const getOrInitCategoryState = async (catNameRaw, indKeyRaw = '', targetFrame = null) => {
      const cleanCat = String(catNameRaw || '').replace(/브랜드$/g, '').trim() || `품목${seenCategoriesOrder.length + 1}`;
      const cleanIndKey = String(indKeyRaw || '').trim();
      const runtimeKey = cleanIndKey ? `${cleanCat}__${cleanIndKey}` : cleanCat;

      // industryKey 없이 먼저 생성된 상태가 있거나 역방향 조회 시 호환 매칭
      if (!categoryRuntimeMap.has(runtimeKey) && !cleanIndKey) {
        for (const [rk, rv] of categoryRuntimeMap.entries()) {
          if (rk.startsWith(`${cleanCat}__`)) return rv;
        }
      }

      if (!categoryRuntimeMap.has(runtimeKey)) {
        const frameToQuery = targetFrame || surveyPage;
        if (frameToQuery) {
          await syncAssignedIndustriesOnce(frameToQuery);
        }

        const catIdx = seenCategoriesOrder.length;
        seenCategoriesOrder.push(runtimeKey);

        let liveOfficialBrandMap = {};
        if (frameToQuery) {
          liveOfficialBrandMap = await frameToQuery.evaluate(({ iKey, cName }) => {
            const answers = window.QO?.INDUSTRY?.ANSWERS;
            if (!Array.isArray(answers) || answers.length === 0) return {};
            const norm = (s) => String(s || '').replace(/브랜드$/g, '').replace(/\s+/g, '').toLowerCase();
            const targetNorm = norm(cName);
            const found = (iKey && answers.find(x => String(x.K) === String(iKey))) ||
              answers.find(x => norm(x.DISPLAY || x.INDUSTRY || x.V) === targetNorm);
            if (!found) return {};
            const out = {};
            for (let b = 1; b <= 58; b++) {
              const val = String(found['B' + b] || '').trim();
              if (val && val !== '없음') {
                out[String(b)] = val;
              }
            }
            return out;
          }, { iKey: cleanIndKey, cName: cleanCat }).catch(err => {
            console.warn('[K-BPI QO 브랜드 조회 경고]', err.message);
            return {};
          });
        }

        const liveOfficialBrands = Object.values(liveOfficialBrandMap);
        const staticCodebookMap = resolveCodebookBrandMap(cleanIndKey, cleanCat) || {};
        const mergedOfficialMap = Object.keys(liveOfficialBrandMap).length >= 3
          ? { ...staticCodebookMap, ...liveOfficialBrandMap }
          : staticCodebookMap;
        const lookupBrandAkey = (bLabel = '') => {
          const bt = String(bLabel || '').trim();
          if (!bt || bt === '없음') return '';
          const entries = Object.entries(mergedOfficialMap);
          const ex = entries.find(([, lb]) => String(lb || '').trim() === bt);
          if (ex) return String(ex[0]);
          const bn = normalizeKbpiBrandKey(bt);
          if (!bn) return '';
          const nh = entries.find(([, lb]) => normalizeKbpiBrandKey(lb) === bn);
          if (nh) return String(nh[0]);
          return resolveOfficialBrandAkey(cleanIndKey, cleanCat, bt);
        };

        const meta = await resolveCategoryMeta(cleanCat, policy, cleanIndKey);
        if (liveOfficialBrands.length >= 3) {
          saveLearnedCategoryBrands(cleanCat, liveOfficialBrands);
        }
        const codebookOfficialBrands = Object.values(mergedOfficialMap);
        const brandSource = liveOfficialBrands.length >= 3
          ? liveOfficialBrands
          : (codebookOfficialBrands.length >= 3 ? codebookOfficialBrands : meta.brands);

        // 슬롯 인덱스 매칭: 1) industryKey 일치 -> 2) 아직 배정되지 않은 동일 categoryName 슬롯 -> 3) 순차 catIdx
        let existingSlotIdx = cleanIndKey
          ? categoryConfigs.findIndex((c, sIdx) => !claimedConfigSlots.has(sIdx) && String(c?.industryKey || '').trim() === cleanIndKey)
          : -1;
        if (existingSlotIdx < 0) {
          existingSlotIdx = categoryConfigs.findIndex((c, sIdx) => {
            if (claimedConfigSlots.has(sIdx)) return false;
            const cn = String(c?.categoryName || '').replace(/브랜드$/g, '').trim();
            return cn && cn === cleanCat;
          });
        }
        const targetCfgIdx = existingSlotIdx >= 0 ? existingSlotIdx : catIdx;
        claimedConfigSlots.add(targetCfgIdx);

        const purchaseExp = decideCategoryPurchaseExp({
          categoryName: cleanCat,
          industryKey: cleanIndKey,
          categorySlotIdx: targetCfgIdx,
          categoryConfigs,
          ageGroup,
          age,
          gender,
          maritalStatus: demoEnriched.maritalStatus,
          childrenCount: demoEnriched.childrenCount,
          job: demoEnriched.job,
          householdIncome: demoEnriched.householdIncome,
          policy,
          rng
        });

        const presetSheetBrand = purchaseExp === '없음'
          ? ''
          : String(categoryConfigs[targetCfgIdx]?.topBrand || '').trim();

        // [대중 인지도 순 브랜드 상기 & 시트 '구입브랜드명' 1:1 연동 규칙]
        // - 구글 시트 '구입경험N'에 기재된 구입브랜드명(presetSheetBrand)이 있으면 1-1 최초상기(=Q4=Q5)로 최우선 고정
        // - 이종 산업 간(예: 스마트폰 ➔ TV ➔ 냉장고) 삼성/LG/CJ/KB 등 대기업 모브랜드 억제 금지
        // - 오직 완전히 동일한 품목명(예: 구호개발단체 복수 코드) 재출제 시에만 최초상기 분산 적용
        const sameCatUsedSet = usedFirstBrandsByCategoryName.get(cleanCat) || null;
        const awarenessSelection = selectKbpiAwarenessRecallBrands(brandSource, {
          categoryName: cleanCat,
          region,
          gender,
          rng,
          priorSameCategoryNorms: sameCatUsedSet,
          preferredFirstBrand: presetSheetBrand
        });
        const unaidedTargetBrands = awarenessSelection.unaidedBrands;
        const distinctBrands = awarenessSelection.allDistinctBrands;

        if (unaidedTargetBrands[0]) {
          if (!usedFirstBrandsByCategoryName.has(cleanCat)) {
            usedFirstBrandsByCategoryName.set(cleanCat, new Set());
          }
          usedFirstBrandsByCategoryName.get(cleanCat).add(normalizeKbpiBrandKey(unaidedTargetBrands[0]));
        }

        // 응답자 고유 시드 기반 다중 어투 변주 결합 (응답자 간 동일 문구·어투 반복 방지 + 이유어미·피동기본형 정제)
        const baseShuffledAdjs = shuffleWithRng(meta.adjectives, rng);
        const respondentToneSeed = hashSeed(`${seq}_${uid}_${cleanIndKey}_${cleanCat}_${catIdx}`);
        const shuffledAdjs = Array.from(new Set(
          baseShuffledAdjs.map((w, idx) => sanitizeKbpiAdjectiveText(idx % 2 === 0 ? varyKbpiAdjectiveTone(w, respondentToneSeed + idx * 5) : w))
            .concat(baseShuffledAdjs.map(sanitizeKbpiAdjectiveText))
            .filter(Boolean)
        ));
        const firstRecalledBrand = unaidedTargetBrands[0] || '';
        const firstRecalledAkey = lookupBrandAkey(firstRecalledBrand);

        let effectiveChannels = meta.channels;
        if (/탈모치료제/.test(cleanCat)) {
          const isRxAlopecia = /프로페시아|프로스카|아보다트|모나드|두타모아|피나테드/.test(firstRecalledBrand);
          effectiveChannels = isRxAlopecia
            ? ['병원 처방 후 약국', '의원 진료 후 약국']
            : ['동네 약국', '약국', '집 근처 약국'];
        }
        const shuffledChannels = Array.from(new Set(shuffleWithRng(effectiveChannels, rng)));
        const domainReasonPools = buildCategoryReasonPools(cleanCat);
        const shuffledPosReasons = Array.from(new Set(shuffleWithRng(domainReasonPools.positive, rng)));
        const shuffledNeuReasons = Array.from(new Set(shuffleWithRng(domainReasonPools.neutral, rng)));

        const aiSearched = (rng() * 100) >= Number(policy.q6NoRate ?? 80);

        while (categoryConfigs.length <= targetCfgIdx) {
          categoryConfigs.push({ slot: categoryConfigs.length + 1, categoryName: '', purchaseExp: '' });
        }
        categoryConfigs[targetCfgIdx].slot = targetCfgIdx + 1;
        if (cleanIndKey) categoryConfigs[targetCfgIdx].industryKey = cleanIndKey;
        categoryConfigs[targetCfgIdx].categoryName = categoryConfigs[targetCfgIdx].categoryName || cleanCat;
        categoryConfigs[targetCfgIdx].purchaseExp = purchaseExp;
        categoryConfigs[targetCfgIdx].topBrand = purchaseExp === '없음' ? '없음' : firstRecalledBrand;
        categoryConfigs[targetCfgIdx].channel = purchaseExp === '없음' ? '' : (shuffledChannels[0] || '');

        categoryRuntimeMap.set(runtimeKey, {
          slotIndex: targetCfgIdx,
          categoryName: cleanCat,
          industryKey: cleanIndKey,
          purchaseExp,
          aiSearched,
          unaidedBrands: unaidedTargetBrands,
          firstRecalledBrand,
          firstRecalledAkey,
          officialBrandMap: mergedOfficialMap,
          lookupBrandAkey,
          allDistinctBrands: distinctBrands,
          q2CheckedBrands: [],
          adjectives: shuffledAdjs,
          brandAdjectives: meta.brandAdjectives || {},
          posReasons: shuffledPosReasons,
          neuReasons: shuffledNeuReasons,
          selectedChannel: shuffledChannels[0] || '편의점',
          q4SelectedBrand: purchaseExp === '없음' ? '없음' : firstRecalledBrand,
          q4SelectedAkey: purchaseExp === '없음' ? '' : firstRecalledAkey
        });

        emitLog(
          `[품목 #${targetCfgIdx + 1} 감지: ${cleanCat}${cleanIndKey ? `(코드:${cleanIndKey})` : ''}${liveOfficialBrands.length >= 3 ? ` (공식B:${liveOfficialBrands.length}개)` : ''}] 구입경험="${purchaseExp}" | AI검색="${aiSearched ? '예' : '아니오'}" | 최초상기="${firstRecalledBrand}"${firstRecalledAkey ? `[코드:${firstRecalledAkey}]` : ''} | 상기=[${unaidedTargetBrands.slice(0, 3).join(', ')}]${purchaseExp === '있음' ? ` | 채널="${shuffledChannels[0]}"` : ''}`,
          'info',
          `CAT${targetCfgIdx + 1}`
        );
      }
      return categoryRuntimeMap.get(runtimeKey);
    };

    // 3. 단계별 설문 진행 루프 (20개 산업군 완주 대응 450회 상한 + 1인당 ~7분 자연 페이싱)
    let sameScreenStuckCount = 0;
    let lastSignature = '';
    let currentScreenInfo = null;
    let mainSurveyStartMs = 0;
    let mainScreenCount = 0;
    let completedWeightUnits = 0;
    let totalPacingInjectedMs = 0;

    const isResumingFromFinalGate = Boolean(
      !slotEntry.isFreshStart && (
        (slotData.quotaStatus === 'pilot_done' && !/문항4/.test(String(slotData.status || ''))) ||
        /완료직전/.test(String(slotData.status || ''))
      )
    );
    const rawTargetLoiMin = Number(policy.targetLoiMinutes ?? 7);
    const targetLoiMin = Number.isFinite(rawTargetLoiMin) ? Math.max(0, Math.min(25, rawTargetLoiMin)) : 7;
    const jitterRand = () => 0.4 * rng() + 0.6 * Math.random();
    // 응답자마다 목표 시간도 ±9% 자연 편차 부여 (단, 이미 완료직전 대기(ZQ6) 도달 후 최종 제출만 수행하는 경우 추가 대기 생략)
    let respondentTargetMs = (!isResumingFromFinalGate && targetLoiMin > 0)
      ? Math.round(targetLoiMin * 60 * 1000 * (0.91 + jitterRand() * 0.18))
      : 0;

    const NON_PACED_SCREENS = new Set([
      'INTRO_DESC',
      'GP1',
      'PROFILE',
      'SQ1',
      'SQ2_AGE',
      'SQ3_GENDER',
      'M_CHECK_REGION',
      'ALLOCATING_INDUSTRIES',
      'ROUTING_INTERMEDIATE',
      'LOADING',
      'CAPI_LIST_PENDING'
    ]);
    const TOTAL_EXPECTED_WEIGHT = 113;

    const resolveScreenPacingSpec = (sType) => {
      switch (sType) {
        case 'Q3_MATRIX':
          // 13개 척도 매트릭스 + 이미지 형용사 + 추천 이유 주관식
          return { w: 2.4, minMs: 900, maxMs: 9500 };
        case 'Q1_UNAIDED':
          // 비보조 최초/2·3차 브랜드 직접 타이핑 주관식
          return { w: 1.25, minMs: 500, maxMs: 5500 };
        case 'KBPI_DIAG_SPECIAL':
        case 'KBPI_NGO_SPECIAL':
          return { w: 1.1, minMs: 400, maxMs: 5000 };
        case 'DQ1_INFO_SOURCE':
        case 'ZQ_DEMOGRAPHICS':
          return { w: 0.9, minMs: 350, maxMs: 4500 };
        default:
          // Q2 보조인지, Q4 구입경험, Q5~Q8 단일·복수 객관식
          return { w: 0.32, minMs: 120, maxMs: 3500 };
      }
    };

    const SKIP_CAPTURE_SCREENS = new Set([
      'LOADING',
      'CAPI_LIST_PENDING',
      'ALLOCATING_INDUSTRIES',
      'ROUTING_INTERMEDIATE'
    ]);

    const captureCurrentStepSnapshot = async (target, labelOverride = '') => {
      if (!cleanReportDir || stopAtStep === 'SCAN_BRANDS' || !surveyPage || surveyPage.isClosed()) {
        return;
      }
      const sType = currentScreenInfo?.screenType || 'STEP';
      if (!labelOverride && SKIP_CAPTURE_SCREENS.has(sType)) {
        return;
      }
      try {
        const stepNo = capturedSteps.length + 1;
        const rawQName = String(currentScreenInfo?.qNameAttr || '').trim();
        const rawCat = String(currentScreenInfo?.categoryName || '').trim();
        const safeType = String(sType).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 24) || 'STEP';
        const safeQName = rawQName.replace(/[^A-Za-z0-9_-]/g, '').slice(0, 28);
        const fileName = `step_${String(stepNo).padStart(3, '0')}_${safeType}${safeQName ? `_${safeQName}` : ''}.png`;
        const shotPath = path.join(cleanReportDir, fileName);
        await surveyPage.screenshot({ path: shotPath, fullPage: true });

        let filledInputs = [];
        if (target) {
          filledInputs = await target.evaluate(() => {
            const out = [];
            const txts = Array.from(document.querySelectorAll('input[type="text"], textarea, input:not([type])'))
              .filter(el => el.offsetParent !== null && !['radio', 'checkbox', 'hidden', 'button', 'submit'].includes(el.type));
            for (const inp of txts) {
              const v = String(inp.value || '').trim();
              if (!v) continue;
              const nm = inp.getAttribute('custom-save-name') || inp.name || inp.id || '';
              out.push({ kind: 'text', name: nm, value: v });
            }
            const sels = Array.from(document.querySelectorAll('select')).filter(el => el.offsetParent !== null);
            for (const sel of sels) {
              const opt = sel.options?.[sel.selectedIndex];
              const v = (opt?.text || sel.value || '').trim();
              if (!v || /^선택/.test(v)) continue;
              const nm = sel.getAttribute('custom-save-name') || sel.name || sel.id || '';
              out.push({ kind: 'select', name: nm, value: v });
            }
            return out.slice(0, 40);
          }).catch(e => {
            console.warn('[K-BPI 스냅샷 입력값 추출 경고]', e.message);
            return [];
          });
        }

        const title = labelOverride
          || `${rawCat ? `[${rawCat}] ` : ''}${rawQName || sType} (${currentScreenInfo?.progressPct || 0}%)`;
        capturedSteps.push({
          step: rawQName || sType,
          stepIndex: stepNo,
          screenType: sType,
          categoryName: rawCat,
          progressPct: currentScreenInfo?.progressPct || 0,
          title,
          file: fileName,
          url: `${reportWebBase}/${fileName}`,
          filledInputs
        });
      } catch (shotErr) {
        console.warn('[K-BPI 단계 스크린샷 캡처 경고]', shotErr.message);
      }
    };

    const clickNextButton = async (target) => {
      const sType = currentScreenInfo?.screenType || '';
      if (
        stopAtStep !== 'SCAN_BRANDS' &&
        respondentTargetMs > 0 &&
        sType &&
        !NON_PACED_SCREENS.has(sType) &&
        sameScreenStuckCount === 0
      ) {
        if (!mainSurveyStartMs) {
          mainSurveyStartMs = Date.now() - 1200;
        }
        const { w, minMs, maxMs } = resolveScreenPacingSpec(sType);
        const elapsedMs = Date.now() - mainSurveyStartMs;
        const rawProg = Number(currentScreenInfo?.progressPct || 0);
        const progressFrac = rawProg >= 6 && rawProg <= 99
          ? Math.min(0.985, Math.max(0.04, (rawProg - 4) / 95))
          : Math.min(0.985, completedWeightUnits / TOTAL_EXPECTED_WEIGHT);

        const avgOverheadMs = mainScreenCount >= 4
          ? Math.min(2800, Math.max(1100, (elapsedMs - totalPacingInjectedMs) / mainScreenCount))
          : 1480;
        const estTotalScreens = mainScreenCount >= 8 && progressFrac >= 0.12
          ? Math.min(195, Math.max(135, Math.round(mainScreenCount / progressFrac)))
          : 164;
        const estRemScreens = Math.max(1, estTotalScreens - mainScreenCount);
        const remWeight = Math.max(w, (1 - progressFrac) * TOTAL_EXPECTED_WEIGHT);
        const estRemOverheadMs = estRemScreens * avgOverheadMs;
        const neededExtraMs = (respondentTargetMs - elapsedMs) - estRemOverheadMs;

        let delayMs = 0;
        if (neededExtraMs > 0) {
          const rawShareMs = neededExtraMs * (w / remWeight) * (0.76 + jitterRand() * 0.48);
          const dynamicCapMs = Math.min(maxMs, Math.max(minMs, Math.round(neededExtraMs + 1200)));
          delayMs = Math.round(Math.min(dynamicCapMs, Math.max(minMs, rawShareMs)));
        } else {
          delayMs = Math.round(90 + jitterRand() * 220);
        }

        if (delayMs > 0) {
          await surveyPage.waitForTimeout(delayMs);
          totalPacingInjectedMs += delayMs;
        }
        completedWeightUnits += w;
        mainScreenCount++;
      }
      if (sameScreenStuckCount === 0) {
        await captureCurrentStepSnapshot(target);
      }
      return rawClickNextButton(target);
    };

    activeSurveyPageRef = surveyPage;

    for (let stepIter = 0; stepIter < 450; stepIter++) {
      await surveyPage.waitForTimeout(650);

      const allOpenPages = context.pages().filter(p => p !== listPage && p.url() && p.url() !== 'about:blank');
      if (allOpenPages.length > 0 && allOpenPages[allOpenPages.length - 1] !== surveyPage) {
        surveyPage = allOpenPages[allOpenPages.length - 1];
        openedSurveyTab = surveyPage;
        activeSurveyPageRef = surveyPage;
      }

      const activeTarget = await resolveActiveSurveyFrame(surveyPage);

      const modalAlertMsg = await activeTarget.evaluate(() => {
        const modals = Array.from(
          document.querySelectorAll('.bootbox.modal, .modal.in, .modal.show, .swal2-container, .ui-dialog')
        ).filter(m => m.offsetParent !== null);
        for (const m of modals) {
          const msg = (m.innerText || '').replace(/\s+/g, ' ').trim();
          const okBtn = Array.from(m.querySelectorAll('button, a, input[type="button"]'))
            .find(b => b.offsetParent !== null && /^(확인|닫기|OK|예)$/i.test((b.innerText || b.value || '').trim()));
          if (okBtn) {
            okBtn.click();
            return msg.slice(0, 140);
          }
        }
        return '';
      }).catch(err => {
        console.warn('[K-BPI 모달 감지 경고]', err.message);
        return '';
      });
      if (modalAlertMsg) {
        alertHistory.push(modalAlertMsg);
        emitLog(`[레이어 알림 감지] 🔔 "${modalAlertMsg}"`, 'warn', 'MODAL_ALERT');
        await surveyPage.waitForTimeout(350);
      }

      const info = await classifyCurrentScreen(activeTarget);
      currentScreenInfo = info;
      if (info.screenType === 'LOADING') {
        await surveyPage.waitForTimeout(550);
        continue;
      }
      if (
        !mainSurveyStartMs &&
        stopAtStep !== 'SCAN_BRANDS' &&
        respondentTargetMs > 0 &&
        info.screenType &&
        !NON_PACED_SCREENS.has(info.screenType)
      ) {
        mainSurveyStartMs = Date.now();
        const initPct = Number(info.progressPct || 0);
        if (initPct >= 15 && initPct <= 99) {
          const remRatio = Math.max(0.03, Math.min(0.9, (100 - initPct) / 96));
          respondentTargetMs = Math.round(respondentTargetMs * remRatio);
        }
        const tgtSec = Math.round(respondentTargetMs / 1000);
        emitLog(
          `[자연 페이싱 활성화] 잔여 목표 소요시간 약 ${Math.floor(tgtSec / 60)}분 ${String(tgtSec % 60).padStart(2, '0')}초${initPct >= 15 ? ` (${initPct}% 이어하기 비례 적용)` : ''} (문항 난이도 가중 · 랜덤 분산)`,
          'info',
          'PACING'
        );
      }
      const sig = `${info.screenType}|${info.qNameAttr || ''}|${info.categoryName}|${info.progressPct}`;
      if (sig === lastSignature) {
        sameScreenStuckCount++;
        if (sameScreenStuckCount >= 8) {
          if (htmlInspectionDump) {
            const stuckDom = await activeTarget.evaluate(() => {
              const visQs = Array.from(document.querySelectorAll('[question-type]')).filter(el => el.offsetParent !== null);
              const container = visQs[visQs.length - 1] || document.querySelector('#question, .question-wrap, main') || document.body;
              return {
                url: location.href,
                fullText: (document.body?.innerText || '').slice(0, 4000),
                outerHTML: (container?.outerHTML || '').slice(0, 45000)
              };
            }).catch(e => ({ err: e.message }));
            htmlInspectionDump.screens.push({
              stepIter,
              stalled: true,
              screenType: info.screenType,
              qNameAttr: info.qNameAttr,
              categoryName: info.categoryName,
              progressPct: info.progressPct,
              domMeta: info.domMeta,
              ...stuckDom
            });
          }
          throw new Error(
            `동일 화면 반복 정체 감지 (${sig}) | DOM=[${info.domMeta || '-'}] | URL=${surveyPage.url()} | 버튼=[${(info.buttonTexts || []).join(', ')}] | 요약="${(info.bodySnippet || '').slice(0, 150)}" — 최근 알림: ${alertHistory.slice(-2).join(' / ') || '없음'}`
          );
        }
        emitLog(
          `[화면 전환 재시도 ${sameScreenStuckCount}/7] ${info.screenType}${info.categoryName ? ` (${info.categoryName})` : ''}${info.qNameAttr ? ` [${info.qNameAttr}]` : ''} — 응답 재주입 및 전환 대기`,
          'warn',
          'RETRY'
        );
        await surveyPage.waitForTimeout(900 * Math.min(3, sameScreenStuckCount));
      } else {
        sameScreenStuckCount = 0;
        lastSignature = sig;
        emitLog(
          `[화면 진입] ${info.screenType}${info.categoryName ? ` (${info.categoryName})` : ''}${info.qNameAttr ? ` [${info.qNameAttr}]` : ''} | 진행률=${info.progressPct ?? '-'}% | [${info.domMeta || '-'}]`,
          'info',
          'STEP'
        );

        if (htmlInspectionDump) {
          if (!htmlInspectionDump.windowSchema && info.screenType !== 'CAPI_LIST_PENDING') {
            htmlInspectionDump.windowSchema = await activeTarget.evaluate(() => {
              const iframe = document.createElement('iframe');
              iframe.style.display = 'none';
              document.body.appendChild(iframe);
              const baseKeys = new Set(Object.keys(iframe.contentWindow || {}));
              iframe.remove();

              const customKeys = Object.keys(window).filter(k =>
                !baseKeys.has(k) && !/^(\$|jQuery|webkit|moz|__)/i.test(k)
              );
              const scriptSrcs = Array.from(document.querySelectorAll('script[src]')).map(s => s.src);
              const snapshot = { customWindowKeys: customKeys, scriptSrcs, values: {} };
              const priorityKeys = ['Survey', 'Questions', 'Q', 'QO'].filter(k => customKeys.includes(k));
              for (const k of [...priorityKeys, ...customKeys.filter(x => !priorityKeys.includes(x))].slice(0, 25)) {
                const v = window[k];
                if (typeof v === 'function') {
                  snapshot.values[k] = `[Function: ${String(v).slice(0, 240)}]`;
                  continue;
                }
                try {
                  const s = JSON.stringify(v);
                  if (s && s.length <= 600000) snapshot.values[k] = JSON.parse(s);
                  else if (s) snapshot.values[k] = `[Large Object: ${s.length} chars] ` + s.slice(0, 15000);
                } catch (e) {
                  snapshot.values[k] = `[Unserializable: ${typeof v}]`;
                }
              }
              return snapshot;
            }).catch(e => ({ err: e.message }));
          }

          const templateKey = `${info.screenType}|${info.domMeta}`;
          const includeFullHtml = !seenHtmlTemplateKeys.has(templateKey) || info.screenType === 'GENERIC_STEP' || info.screenType === 'FINAL_SUBMIT_GATE';
          seenHtmlTemplateKeys.add(templateKey);

          const screenSnap = await activeTarget.evaluate(({ wantHtml }) => {
            const visQs = Array.from(document.querySelectorAll('[question-type]')).filter(el => el.offsetParent !== null);
            const qBox = visQs[visQs.length - 1] || document.querySelector('#question, .question-box, main') || document.body;
            const controls = Array.from(
              document.querySelectorAll('input:not([type="hidden"]), select, textarea, .s-gradeclick')
            )
              .filter(el => el.offsetParent !== null)
              .slice(0, 80)
              .map(el => ({
                tag: el.tagName,
                type: el.type || (el.classList.contains('s-gradeclick') ? 's-gradeclick' : ''),
                name: el.name || '',
                qname: el.getAttribute('qname') || '',
                akey: el.getAttribute('akey') || '',
                vkey: el.getAttribute('vkey') || '',
                hkey: el.getAttribute('hkey') || '',
                disabled: Boolean(el.disabled),
                readOnly: Boolean(el.readOnly),
                label: (el.closest('label, tr, li, div')?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 90),
                options: el.tagName === 'SELECT'
                  ? Array.from(el.options).slice(0, 12).map(o => `${o.value}:${o.text.trim()}`)
                  : undefined
              }));
            const inlineScripts = Array.from(qBox.querySelectorAll('script'))
              .map(s => (s.textContent || '').trim())
              .filter(Boolean)
              .join('\n---\n')
              .slice(0, 15000);
            return {
              url: location.href,
              qNameAttr: qBox.getAttribute?.('question-name') || qBox.getAttribute?.('qname') || '',
              qTypeAttr: qBox.getAttribute?.('question-type') || '',
              bodyText: (document.body?.innerText || '').replace(/[ \t]+/g, ' ').trim().slice(0, 2500),
              controls,
              inlineScripts: inlineScripts || undefined,
              outerHTML: wantHtml ? (qBox.outerHTML || '').slice(0, 35000) : undefined
            };
          }, { wantHtml: includeFullHtml }).catch(e => ({ err: e.message }));

          htmlInspectionDump.screens.push({
            stepIter,
            screenType: info.screenType,
            categoryName: info.categoryName,
            progressPct: info.progressPct,
            domMeta: info.domMeta,
            buttonTexts: info.buttonTexts,
            ...screenSnap
          });
        }
      }

      if (info.screenType === 'CAPI_LIST_PENDING') {
        const retryAction = await activeTarget.evaluate(() => {
          const marked = document.querySelector('[data-kbpi-target-start="1"]');
          if (marked) {
            const href = marked.getAttribute('href') || marked.closest('a')?.getAttribute('href') || '';
            const onclick = marked.getAttribute('onclick') || '';
            marked.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, view: window }));
            if (typeof marked.click === 'function') marked.click();
            return { retried: true, tag: marked.tagName, href, onclick };
          }
          return { retried: false };
        }).catch(err => ({ retried: false, err: err.message }));
        emitLog(`[CAPI 리스트 대기 재시도] ${JSON.stringify(retryAction)} | URL=${surveyPage.url()}`, 'warn', 'SLOT_RETRY');
        await surveyPage.waitForTimeout(1200);
        continue;
      }

      if (info.screenType === 'SCREENED_OUT') {
        throw new Error(`설문 스크리닝/쿼터 중단 화면 도달 (${info.qNameAttr}): "${(info.bodySnippet || '').slice(0, 140)}"`);
      }

      if (info.screenType === 'COMPLETED') {
        emitLog(`[설문 최종 완료] #${seq} ${respondentName} (${uid}) 100% 완료 확인!`, 'info', 'DONE');
        return {
          success: true,
          completed: true,
          statusLabel: '완료',
          quotaStatus: 'completed',
          progress: '100%',
          categoryConfigs,
          gps,
          surveyDistrict,
          surveyDong
        };
      }

      // [TITLE / DESC] 초기 조사 안내문
      if (info.screenType === 'INTRO_DESC') {
        emitLog('[안내문 통과] K-BPI 조사 안내 화면 [다음] 클릭...', 'info', 'INTRO');
        await clickNextButton(activeTarget);
        continue;
      }

      // [GP1] 현재 위치 확인 (이미 CAPI에 좌표가 저장된 경우 기존 좌표 보존 후 바로 다음 진행)
      if (info.screenType === 'GP1') {
        const alreadyHasCoords = await activeTarget.evaluate(() => {
          const txt = document.body?.innerText || '';
          if (/위도\s*:\s*3\d\./.test(txt) || /37\.\d{3,}/.test(txt)) return true;
          return Array.from(document.querySelectorAll('[question-name="GP1"] input')).some(inp => /37\.\d+/.test(inp.value || ''));
        }).catch(err => {
          console.warn('[GP1 기존 좌표 확인 경고]', err.message);
          return false;
        });
        if (alreadyHasCoords) {
          emitLog('[GP1 위치 확인] 기존 CAPI 위치확인 좌표 저장 상태 감지 ➔ 기존 좌표 보존 후 [다음] 진행...', 'info', 'GP1');
        } else {
          emitLog(`[GP1 위치 확인] ${gps.baseLabel} 기준 GPS(${gps.latitude}, ${gps.longitude}) 주입 및 [위치 확인] 클릭...`, 'info', 'GP1');
          const locBtn = activeTarget.locator('button:has-text("위치 확인"), a:has-text("위치 확인"), input[value*="위치 확인"], :text-is("위치 확인")').first();
          if ((await locBtn.count()) > 0) {
            await locBtn.click();
            for (let gWait = 0; gWait < 12; gWait++) {
              await surveyPage.waitForTimeout(350);
              const hasCoords = await activeTarget.evaluate(() => {
                const txt = document.body?.innerText || '';
                if (/위도\s*:\s*3\d\./.test(txt) || /37\.\d{3,}/.test(txt)) return true;
                return Array.from(document.querySelectorAll('[question-name="GP1"] input')).some(inp => /37\.\d+/.test(inp.value || ''));
              }).catch(err => {
                console.warn('[GP1 좌표 대기 경고]', err.message);
                return false;
              });
              if (hasCoords) break;
            }
          }
        }
        await clickNextButton(activeTarget);
        continue;
      }

      // [WOKERD_DUP] 응답자 신상명세 등록 및 외부 DB [응답자 확인] AJAX 통과
      if (info.screenType === 'PROFILE') {
        emitLog(`[신상명세 등록] 이름=${respondentName}, 성별=${gender}, 만=${age}세, 연락처=${phone} (${/^01[016789]/.test(phone) ? '휴대폰' : '일반전화'})`, 'info', 'PROFILE');
        const profileResult = await activeTarget.evaluate(({ rName, rGender, rAge, rPhone }) => {
          const root = document.querySelector('[question-name="WOKERD_DUP"]') || document.querySelector('.worker-info-card')?.parentElement || document;
          if (typeof window.$ !== 'undefined') {
            const jqRoot = window.$(root);
            if (jqRoot.data('workerApiSaved') === true) {
              return { alreadySaved: true };
            }
          }

          const setField = (sel, val) => {
            const el = root.querySelector(sel);
            if (!el || el.disabled || el.readOnly) return false;
            if (el.tagName === 'SELECT' && val !== '' && !Array.from(el.options || []).some(o => o.value === String(val))) {
              const opt = document.createElement('option');
              opt.value = String(val);
              opt.textContent = String(val);
              el.appendChild(opt);
            }
            el.focus();
            el.value = String(val);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(el).val(String(val)).trigger('input').trigger('change');
            el.blur();
            return true;
          };

          setField('[custom-save-name="WORKER_NAME"], input[name="WORKER_NAME"], input[placeholder*="이름"]', rName);

          const wantGenderCode = String(rGender || '').startsWith('여') ? 'F' : 'M';
          const genderInp = root.querySelector(`input[custom-save-name="GENDER"][value="${wantGenderCode}"]`) ||
            Array.from(root.querySelectorAll('input[type="radio"]')).find(r => r.value === wantGenderCode);
          if (genderInp) {
            if (!genderInp.checked) genderInp.click();
            genderInp.checked = true;
            genderInp.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(genderInp).prop('checked', true).trigger('change');
          }

          setField('[custom-save-name="AGE"], input[name="AGE"], input[placeholder*="숫자"]', rAge);

          let parts = String(rPhone || '').split('-').map(s => s.trim()).filter(Boolean);
          if (parts.length !== 3) {
            let d = String(rPhone || '').replace(/\D/g, '');
            if (d.length === 10 && d.startsWith('10')) d = `0${d}`;
            if (/^02\d{7,8}$/.test(d)) {
              parts = ['02', d.slice(2, d.length - 4), d.slice(-4)];
            } else if (/^(01[016789]|0[3-7]\d)\d{7,8}$/.test(d)) {
              parts = [d.slice(0, 3), d.slice(3, d.length - 4), d.slice(-4)];
            }
          }
          if (parts.length === 3) {
            if (/^01[016789]$/.test(parts[0])) {
              setField('[custom-save-name="MOBILE_1"]', parts[0]);
              setField('[custom-save-name="MOBILE_2"]', parts[1]);
              setField('[custom-save-name="MOBILE_3"]', parts[2]);
              setField('[custom-save-name="TEL_1"]', '');
              setField('[custom-save-name="TEL_2"]', '');
              setField('[custom-save-name="TEL_3"]', '');
            } else {
              setField('[custom-save-name="MOBILE_1"]', '');
              setField('[custom-save-name="MOBILE_2"]', '');
              setField('[custom-save-name="MOBILE_3"]', '');
              setField('[custom-save-name="TEL_1"]', parts[0]);
              setField('[custom-save-name="TEL_2"]', parts[1]);
              setField('[custom-save-name="TEL_3"]', parts[2]);
            }
          }

          const submitBtn = root.querySelector('.worker-api-submit');
          if (submitBtn && !submitBtn.disabled) {
            submitBtn.click();
            return { clickedSubmit: true };
          }
          return { clickedSubmit: false };
        }, { rName: respondentName, rGender: gender, rAge: age, rPhone: phone });

        if (profileResult.alreadySaved) {
          await clickNextButton(activeTarget);
          continue;
        }

        // WorkerCheck(IDENTITY -> CHECK) 비동기 응답 및 자동 페이지 전환 대기 (최대 16초, 일시 연결 오류 시 최대 3회 자동 재시도)
        let workerErr = '';
        let transientConnRetry = 0;
        for (let wIdx = 0; wIdx < 32; wIdx++) {
          await surveyPage.waitForTimeout(500);
          const checkState = await activeTarget.evaluate(() => {
            const wBox = document.querySelector('[question-name="WOKERD_DUP"]');
            if (!wBox || wBox.offsetParent === null) {
              return { transitioned: true };
            }
            const jqSaved = (typeof window.$ !== 'undefined') ? Boolean(window.$(wBox).data('workerApiSaved')) : false;
            const resBox = wBox.querySelector('.worker-api-result');
            const resVisible = Boolean(resBox && resBox.offsetParent !== null && (resBox.innerText || '').trim());
            const isSuccess = Boolean(resBox && resBox.classList.contains('is-success'));
            const resMsg = resBox ? (resBox.innerText || '').replace(/\s+/g, ' ').trim() : '';
            const btnDisabled = Boolean(wBox.querySelector('.worker-api-submit')?.disabled);
            return { transitioned: false, jqSaved, resVisible, isSuccess, resMsg, btnDisabled };
          }).catch(evalErr => {
            console.warn('[WOKERD_DUP 상태 조회 경고]', evalErr.message);
            return { transitioned: true };
          });

          if (checkState.transitioned) break;
          if (checkState.jqSaved) {
            await surveyPage.waitForTimeout(350);
            await clickNextButton(activeTarget);
            break;
          }
          if (checkState.resVisible && !checkState.isSuccess && !checkState.btnDisabled && checkState.resMsg) {
            if (/연결 상태를 확인/i.test(checkState.resMsg) && transientConnRetry < 3) {
              transientConnRetry++;
              emitLog(`[신상명세 AJAX 일시 지연 재시도 ${transientConnRetry}/3] #${seq} ${respondentName}(${phone})...`, 'warn', 'PROFILE_RETRY');
              await surveyPage.waitForTimeout(1200);
              const reclicked = await activeTarget.evaluate(() => {
                const wBox = document.querySelector('[question-name="WOKERD_DUP"]');
                const resBox = wBox?.querySelector('.worker-api-result');
                if (resBox) resBox.textContent = '';
                const btn = wBox?.querySelector('.worker-api-submit');
                if (btn && !btn.disabled) {
                  btn.click();
                  return true;
                }
                return false;
              }).catch(reErr => {
                console.warn('[WOKERD_DUP 재클릭 경고]', reErr.message);
                return false;
              });
              if (reclicked) {
                wIdx = -1;
                continue;
              }
            }
            workerErr = checkState.resMsg;
            break;
          }
        }
        if (workerErr) {
          throw new Error(`[신상명세 등록 거부] #${seq} ${respondentName}(${phone}): ${workerErr}`);
        }
        continue;
      }

      // [SQ1] 광고회사/조사회사 종사 가족 유무 -> 2번 '없다' 선택
      if (info.screenType === 'SQ1') {
        emitLog('[SQ1 스크리닝] "없다(2)" 선택...', 'info', 'SQ1');
        await activeTarget.evaluate(() => {
          const sq1None = document.querySelector('input[qname="SQ1"][akey="2"]') ||
            Array.from(document.querySelectorAll('[question-name="SQ1"] input[type="radio"], input[type="radio"], input[type="checkbox"]'))
              .find(inp => !inp.disabled && /모두\s*없다|해당\s*없음|^없다$|^없음$/.test((inp.closest('label, li, tr, td, div')?.innerText || '').trim()));
          if (sq1None) {
            if (!sq1None.checked) sq1None.click();
            sq1None.checked = true;
            sq1None.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(sq1None).prop('checked', true).trigger('change');
          }
        });
        await surveyPage.waitForTimeout(350);
        await clickNextButton(activeTarget);
        continue;
      }

      // [SQ2] 만 나이 입력 (15~59세)
      if (info.screenType === 'SQ2_AGE') {
        emitLog(`[SQ2 연령] 만 ${age}세 입력...`, 'info', 'SQ2');
        await activeTarget.evaluate(({ rAge }) => {
          const inp = document.querySelector('[question-name="SQ2"] input[data-column="NUMBER_1"], input[qname="SQ2"]') ||
            document.querySelector('[question-name="SQ2"] input:not([type="hidden"])');
          if (inp && !inp.disabled && !inp.readOnly) {
            inp.focus();
            inp.value = String(rAge);
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            inp.dispatchEvent(new Event('change', { bubbles: true }));
            inp.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(inp).val(String(rAge)).trigger('input').trigger('change').trigger('keyup');
            inp.blur();
          }
        }, { rAge: age });
        await surveyPage.waitForTimeout(350);
        await clickNextButton(activeTarget);
        continue;
      }

      // [SQ3] 성별 선택 (1: 남자 / 2: 여자)
      if (info.screenType === 'SQ3_GENDER') {
        const sq3Akey = gender.startsWith('여') ? '2' : '1';
        emitLog(`[SQ3 성별] "${gender}" (akey=${sq3Akey}) 선택...`, 'info', 'SQ3');
        await activeTarget.evaluate(({ ak }) => {
          const r = document.querySelector(`input[qname="SQ3"][akey="${ak}"]`) ||
            Array.from(document.querySelectorAll('[question-name="SQ3"] input[type="radio"]'))[ak === '2' ? 1 : 0];
          if (r && !r.disabled) {
            if (!r.checked) r.click();
            r.checked = true;
            r.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(r).prop('checked', true).trigger('change');
          }
        }, { ak: sq3Akey });
        await surveyPage.waitForTimeout(350);
        await clickNextButton(activeTarget);
        continue;
      }

      // [M_CHECK + INDUSTRY_ORDER] 조사지역·조사구·조사동 선택 및 배정 브랜드 할당 대기 (CAPI에 이미 선택된 구/동이 있으면 보존)
      if (info.screenType === 'M_CHECK_REGION') {
        const mCheckApplied = await activeTarget.evaluate(async ({ cCode, sDist, sDong, dSeed }) => {
          const waitMs = (ms) => new Promise(res => setTimeout(res, ms));
          const box = document.querySelector('[question-name="M_CHECK"]') || document;
          const preDistSel = box.querySelector('select[custom-save-name="ZQ2"]');
          const preDongSel = box.querySelector('select[custom-save-name="ZQ3"]');
          const preDistOpt = preDistSel ? preDistSel.options[preDistSel.selectedIndex] : null;
          const preDongOpt = preDongSel ? preDongSel.options[preDongSel.selectedIndex] : null;
          const existingDist = (preDistSel && preDistSel.value !== '' && preDistOpt && !/선택/.test(preDistOpt.text))
            ? (preDistOpt.text.trim() || preDistSel.value)
            : '';
          const existingDong = (preDongSel && preDongSel.value !== '' && preDongOpt && !/선택/.test(preDongOpt.text))
            ? (preDongOpt.text.trim() || preDongSel.value)
            : '';

          if (existingDist && existingDong) {
            return { preserved: true, actualDist: existingDist, actualDong: existingDong };
          }

          const cityRadio = box.querySelector(`input[custom-save-name="ZQ1"][value="${cCode}"]`);
          if (cityRadio) {
            if (!cityRadio.checked) cityRadio.click();
            cityRadio.checked = true;
            cityRadio.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(cityRadio).prop('checked', true).trigger('change');
          }
          await waitMs(180);

          const distSel = box.querySelector('select[custom-save-name="ZQ2"]');
          let actualDist = existingDist;
          if (distSel && !distSel.disabled && !existingDist) {
            const distOpt = Array.from(distSel.options).find(o => o.value === sDist || o.text.trim() === sDist) ||
              Array.from(distSel.options).find(o => o.value !== '' && !/선택/.test(o.text));
            if (distOpt) {
              distSel.value = distOpt.value;
              distSel.dispatchEvent(new Event('change', { bubbles: true }));
              if (typeof window.$ !== 'undefined') window.$(distSel).val(distOpt.value).trigger('change');
              actualDist = distOpt.text.trim() || distOpt.value;
            }
          }
          await waitMs(180);

          const dongSel = box.querySelector('select[custom-save-name="ZQ3"]');
          let actualDong = existingDong;
          if (dongSel && !dongSel.disabled && !existingDong) {
            const normDong = (v) => String(v || '').replace(/\s+/g, '').replace(/제(\d+)/g, '$1').trim();
            const wantNorm = normDong(sDong);
            const stemPrefix = wantNorm.replace(/(\d+|[·.])?동$/, '');
            const validOpts = Array.from(dongSel.options).filter(o => o.value !== '' && !/선택/.test(o.text));
            const stemOpts = stemPrefix.length >= 1
              ? validOpts.filter(o => normDong(o.text).startsWith(stemPrefix) || normDong(o.value).startsWith(stemPrefix))
              : [];
            const seedIdx = Math.abs(Number(dSeed) || 1);
            const dongOpt = Array.from(dongSel.options).find(o => o.value === sDong || o.text.trim() === sDong || normDong(o.text) === wantNorm || normDong(o.value) === wantNorm) ||
              (stemOpts.length > 0 ? stemOpts[seedIdx % stemOpts.length] : null) ||
              validOpts[seedIdx % Math.max(1, validOpts.length)];
            if (dongOpt) {
              dongSel.value = dongOpt.value;
              dongSel.dispatchEvent(new Event('change', { bubbles: true }));
              if (typeof window.$ !== 'undefined') window.$(dongSel).val(dongOpt.value).trigger('change');
              actualDong = dongOpt.text.trim() || dongOpt.value;
            }
          }
          return { preserved: false, actualDist, actualDong };
        }, { cCode: cityCode, sDist: surveyDistrict, sDong: surveyDong, dSeed: seq }).catch(err => {
          console.warn('[M_CHECK 지역 선택 경고]', err.message);
          return { preserved: false, actualDist: '', actualDong: '' };
        });

        if (mCheckApplied.actualDist) surveyDistrict = mCheckApplied.actualDist;
        if (mCheckApplied.actualDong) surveyDong = mCheckApplied.actualDong;
        emitLog(
          mCheckApplied.preserved
            ? `[조사지역 보존] 기존 CAPI 저장 지역(${region} ${surveyDistrict} ${surveyDong}) 그대로 보존 및 브랜드 할당 확인...`
            : `[조사지역 입력] 지역=${region}(코드:${cityCode}) · 조사구=${surveyDistrict} · 조사동=${surveyDong} 선택 및 브랜드 할당 대기...`,
          'info',
          'M_CHECK'
        );

        // INDUSTRY_ORDER(/Custom/230/KbpiContext) 비동기 할당 완료(ready === true)까지 최대 15초 대기
        const waitIndustryOrderReady = async () => {
          for (let iWait = 0; iWait < 30; iWait++) {
            const orderState = await activeTarget.evaluate(() => {
              const w = document.querySelector('div[question-name="INDUSTRY_ORDER"]');
              if (!w || typeof window.$ === 'undefined') return { ready: true, pickerVisible: false };
              const jqW = window.$(w);
              const ready = Boolean(jqW.data('ready'));
              const err = String(jqW.data('error') || '');
              const pickerVisible = Boolean(w.querySelector('.kbpi-test-picker') && w.offsetParent !== null);
              return { ready, err, pickerVisible };
            }).catch(() => ({ ready: true, pickerVisible: false }));
            if (orderState.ready) return orderState;
            await surveyPage.waitForTimeout(450);
          }
          return { ready: true, pickerVisible: false };
        };

        const initOrderState = await waitIndustryOrderReady();

        // 만약 테스트 피커(.kbpi-test-picker)가 노출된 경우 동일 DISPLAY 품목 중복 체크 방지
        if (initOrderState.pickerVisible) {
          await activeTarget.evaluate(() => {
            const w = document.querySelector('div[question-name="INDUSTRY_ORDER"]');
            if (!w) return;
            const seenLabels = new Set();
            w.querySelectorAll('.kbpi-test-picker input[type="checkbox"]').forEach(cb => {
              const lb = (cb.closest('label, li, div')?.innerText || '').replace(/브랜드$/g, '').trim();
              if (cb.checked && lb) {
                if (seenLabels.has(lb) && !cb.disabled) {
                  cb.click();
                  if (cb.checked) cb.checked = false;
                } else {
                  seenLabels.add(lb);
                }
              }
            });
          }).catch(err => console.warn('[K-BPI 테스트 피커 중복 점검 경고]', err.message));
        }

        // 신규 배정 시 동일 표시명(예: 구호개발단체 2건)이 중복 배정된 경우, 동일 조사구 내 다른 조사동으로 1회 재할당 요청 시도
        const firstAssigned = await extractAssignedIndustriesFromPage(activeTarget);
        const firstNames = firstAssigned.map(a => a.categoryName).filter(Boolean);
        if (firstNames.length > 0 && new Set(firstNames).size < firstNames.length) {
          const retriedDong = await activeTarget.evaluate(async () => {
            const box = document.querySelector('[question-name="M_CHECK"]') || document;
            const dongSel = box.querySelector('select[custom-save-name="ZQ3"]');
            if (!dongSel || dongSel.disabled) return '';
            const curVal = dongSel.value;
            const altOpt = Array.from(dongSel.options).find(o => o.value !== '' && o.value !== curVal && !/선택/.test(o.text));
            if (!altOpt) return '';
            const w = document.querySelector('div[question-name="INDUSTRY_ORDER"]');
            if (w && typeof window.$ !== 'undefined') window.$(w).data('ready', false);
            dongSel.value = altOpt.value;
            dongSel.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(dongSel).val(altOpt.value).trigger('change');
            return altOpt.text.trim() || altOpt.value;
          }).catch(() => '');
          if (retriedDong) {
            surveyDong = retriedDong;
            emitLog(`[중복 출제품목 재할당 시도] 동일 품목명 중복 배정 감지 ➔ 조사동 "${retriedDong}"으로 KbpiContext 재요청...`, 'info', 'M_CHECK_DEDUP');
            await surveyPage.waitForTimeout(350);
            await waitIndustryOrderReady();
          }
        }

        await syncAssignedIndustriesOnce(activeTarget);
        await surveyPage.waitForTimeout(350);
        await clickNextButton(activeTarget);
        continue;
      }

      // [INDUSTRY_ORDER 비동기 자동 배정 대기 — KBPI_Q1_1 진입 및 서버 영구 저장 보장]
      if (info.screenType === 'ALLOCATING_INDUSTRIES') {
        emitLog('[업종 자동 배정 대기] KbpiContext 배정 결과 서버 저장 및 문항 1 진입 대기...', 'info', 'ALLOC');
        for (let iWait = 0; iWait < 25; iWait++) {
          const st = await activeTarget.evaluate(() => {
            const q1 = document.querySelector('[question-name^="KBPI_Q1_1--"]');
            if (q1 && q1.offsetParent !== null) return { movedToQ1: true, ready: true };
            const w = document.querySelector('div[question-name="INDUSTRY_ORDER"]');
            const ready = w && typeof window.$ !== 'undefined' ? Boolean(window.$(w).data('ready')) : false;
            return { movedToQ1: false, ready };
          }).catch(() => ({ movedToQ1: false, ready: false }));
          if (st.movedToQ1) break;
          if (st.ready && iWait >= 4) {
            await clickNextButton(activeTarget);
            break;
          }
          await surveyPage.waitForTimeout(350);
        }
        continue;
      }

      if (info.screenType === 'ROUTING_INTERMEDIATE') {
        await syncAssignedIndustriesOnce(activeTarget);
        if (stopAtStep === 'SCAN_BRANDS' && categoryConfigs.filter(c => c && c.categoryName).length > 0) {
          // 이미 INDUSTRY_ORDER가 배정된 상태(예: KBPI_KNOWN / GO_INDUSTRY_EMPTY)면 바로 아래 SCAN_BRANDS 블록으로 진입
        } else {
          await surveyPage.waitForTimeout(550);
          await clickNextButton(activeTarget).catch(err => emitLog(`중간 분기 화면 다음 클릭 경고: ${err.message}`, 'warn'));
          continue;
        }
      }

      // [신상명세 등록 + 배정 브랜드 스캔 전용 정지 지점 (stopAtStep === 'SCAN_BRANDS')]
      // M_CHECK 통과 직후 Q1_UNAIDED(또는 이미 진행 중인 슬롯의 현재 화면)에서 배정된 전 품목(18~20개)을 추출하고 즉시 안전 정지!
      if (stopAtStep === 'SCAN_BRANDS') {
        await syncAssignedIndustriesOnce(activeTarget);
        const savedRegionMeta = await activeTarget.evaluate(() => {
          const merged = Object.assign({}, window.A?.PREV_DATA || {}, window.AO || {});
          const mc = merged.M_CHECK || {};
          let dist = String(mc.ZQ2 || mc.CUSTOM_ZQ2 || '').trim();
          let dong = String(mc.ZQ3 || mc.CUSTOM_ZQ3 || '').trim();
          const vals = Object.values(mc).map(v => String(v || '').trim()).filter(Boolean);
          if (!/[가-힣]+구$/.test(dist)) {
            const foundDist = vals.find(v => /[가-힣]+구$/.test(v));
            if (foundDist) dist = foundDist;
          }
          if (!/[가-힣0-9·.]+동$/.test(dong)) {
            const foundDong = vals.find(v => /[가-힣0-9·.]+동$/.test(v));
            if (foundDong) dong = foundDong;
          }
          return { dist, dong };
        }).catch(err => {
          console.warn('[SCAN_BRANDS M_CHECK 조회 경고]', err.message);
          return { dist: '', dong: '' };
        });
        if (savedRegionMeta.dist && /[가-힣]+구$/.test(savedRegionMeta.dist)) {
          surveyDistrict = savedRegionMeta.dist;
        }
        if (savedRegionMeta.dong && /[가-힣0-9·.]+동$/.test(savedRegionMeta.dong)) {
          surveyDong = savedRegionMeta.dong;
        }

        const scannedItems = categoryConfigs.filter(c => c && c.categoryName);
        if (scannedItems.length === 0 && info.categoryName) {
          await getOrInitCategoryState(info.categoryName, info.industryKey, activeTarget);
        }
        let finalScannedCount = categoryConfigs.filter(c => c && c.categoryName).length;
        if (finalScannedCount === 0 && sameScreenStuckCount < 3) {
          await surveyPage.waitForTimeout(800);
          await syncAssignedIndustriesOnce(activeTarget);
          finalScannedCount = categoryConfigs.filter(c => c && c.categoryName).length;
          if (finalScannedCount === 0) {
            await clickNextButton(activeTarget).catch(err => emitLog(`스캔 대기 다음 클릭 경고: ${err.message}`, 'warn'));
            continue;
          }
        }
        const keepPrevPilot = !slotEntry.isFreshStart && slotData.quotaStatus === 'pilot_done' && /완료직전/.test(String(slotData.status || ''));
        const nextStatusLabel = keepPrevPilot ? slotData.status : '신상등록·스캔완료';
        const nextQuotaStatus = keepPrevPilot ? 'pilot_done' : 'scanned';

        emitLog(
          `✅ [신상명세 등록 & 브랜드 스캔 완료] #${seq} ${respondentName} (${surveyDistrict} ${surveyDong}) — 총 ${finalScannedCount}개 출제 브랜드 스캔 완료!`,
          'info',
          'SCAN_DONE'
        );
        return {
          success: true,
          scannedOnly: true,
          safetyStopped: true,
          stoppedAt: 'SCAN_BRANDS',
          scannedCount: finalScannedCount,
          statusLabel: nextStatusLabel,
          quotaStatus: nextQuotaStatus,
          progress: info.progressPct ? `${info.progressPct}%` : '12%',
          categoryConfigs,
          gps,
          surveyDistrict,
          surveyDong,
          capiVerifiedDistrict: Boolean(savedRegionMeta.dist && /[가-힣]+구$/.test(savedRegionMeta.dist))
        };
      }

      // [문항 1] 1-1 ~ 1-4 비보조 인지도 (실제 소비자 구어체 브랜드명 입력 + 중복 브랜드 입력 100% 원천 차단 + 1-4 NOA 체크박스 지원)
      if (info.screenType === 'Q1_UNAIDED') {
        const catState = await getOrInitCategoryState(info.categoryName, info.industryKey, activeTarget);
        const primaryUnaided = Array.isArray(catState.unaidedBrands) ? catState.unaidedBrands : [];
        const candidatePool = Array.isArray(catState.allDistinctBrands) && catState.allDistinctBrands.length > 0
          ? catState.allDistinctBrands
          : primaryUnaided;
        const spokenSeedBase = hashSeed(`${seq}_${uid}_${catState.industryKey || ''}_${catState.categoryName || ''}`);
        const primaryPairs = primaryUnaided.map((b, idx) => ({
          canonical: b,
          spoken: formatKbpiSpokenUnaidedBrand(b, catState.categoryName, spokenSeedBase + idx * 13)
        }));
        const poolPairs = candidatePool.map((b, idx) => ({
          canonical: b,
          spoken: formatKbpiSpokenUnaidedBrand(b, catState.categoryName, spokenSeedBase + 101 + idx * 17)
        }));
        const fill4th = (
          sameScreenStuckCount >= 2 ||
          (rng() * 100) < Number(policy.unaided4thBrandRate ?? 35)
        ) && poolPairs.length >= 4;

        const q1Applied = await activeTarget.evaluate(async ({ primaryList, pool, use4th, isRetry }) => {
          const waitMs = (ms) => new Promise(res => setTimeout(res, ms));
          const normKey = (s) => String(s || '')
            .replace(/브랜드$/g, '')
            .replace(/[\s()[\]{}·•,./'"`’‘“”_-]+/g, '')
            .toLowerCase()
            .trim();
          const rootKey = (s) => {
            const clean = String(s || '').replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
            const tok = (clean.split(/\s+/)[0] || clean).toLowerCase();
            return normKey(tok.length >= 2 ? tok : clean);
          };

          const triggerVal = (el, val) => {
            if (!el || el.disabled || el.readOnly) return false;
            el.focus();
            el.value = String(val);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
            if (typeof window.$ !== 'undefined') {
              window.$(el).val(String(val)).trigger('input').trigger('change').trigger('keyup');
            }
            el.blur();
            return true;
          };

          const findNoaLabel = (noaInp) => {
            if (!noaInp) return null;
            return (noaInp.id ? document.querySelector(`label[for="${CSS.escape(noaInp.id)}"]`) : null) ||
              noaInp.closest('label');
          };

          const uncheckNoa = (noaInp) => {
            if (noaInp && !noaInp.disabled && noaInp.checked) {
              const lb = findNoaLabel(noaInp);
              if (lb && lb.offsetParent !== null) lb.click();
              if (noaInp.checked) noaInp.click();
              if (noaInp.checked) {
                noaInp.checked = false;
                noaInp.dispatchEvent(new Event('change', { bubbles: true }));
                if (typeof window.$ !== 'undefined') window.$(noaInp).prop('checked', false).trigger('change');
              }
            }
          };

          const checkNoa = (noaInp) => {
            if (!noaInp || noaInp.disabled) return;
            const lb = findNoaLabel(noaInp);
            if (!noaInp.checked || isRetry) {
              if (lb && lb.offsetParent !== null) lb.click();
              if (!noaInp.checked) noaInp.click();
            }
            noaInp.checked = true;
            noaInp.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(noaInp).prop('checked', true).trigger('change');
          };

          const findVisibleTextInput = (qn) => {
            const qBox = document.querySelector(`[question-name="${qn}"]`);
            const cands = [
              ...(qBox ? Array.from(qBox.querySelectorAll('input[data-column="TEXT_1"], input[type="text"], input:not([type])')) : []),
              ...Array.from(document.querySelectorAll(`input[qname="${qn}"]`))
            ];
            return cands.find(el =>
              el &&
              el.offsetParent !== null &&
              !el.disabled &&
              !el.readOnly &&
              !['checkbox', 'radio', 'hidden', 'button', 'submit'].includes(String(el.type || '').toLowerCase())
            ) || null;
          };

          const findNoaCheckbox = (qn) => {
            const qBox = document.querySelector(`[question-name="${qn}"]`);
            return document.querySelector(`input[name^="NOA_${qn}"], input.NOA[noa-qname="${qn}"]`) ||
              (qBox ? qBox.querySelector('input[type="checkbox"]:not(:disabled)') : null);
          };

          const usedNorms = new Set();
          const usedSpokenNorms = new Set();
          const usedRoots = new Set();
          const hasSpokenSubstringOverlap = (sk) => {
            if (!sk || sk.length < 2) return false;
            for (const prev of usedSpokenNorms) {
              if (prev.length >= 2 && (sk.includes(prev) || prev.includes(sk))) return true;
            }
            return false;
          };
          const registerPairUsed = (ck, sk, cr, sr) => {
            if (ck) usedNorms.add(ck);
            if (sk) {
              usedNorms.add(sk);
              usedSpokenNorms.add(sk);
            }
            if (cr) usedRoots.add(cr);
            if (sr) usedRoots.add(sr);
          };
          const pickNextUniqueBrand = () => {
            // 0순위: 서버에서 대중 인지도 순 + 정밀 모브랜드 중복검증을 마친 primaryList 순서 그대로 소비 (구어체 변환 후 동일명·부분포함 충돌까지 원천 차단)
            for (const item of (Array.isArray(primaryList) ? primaryList : [])) {
              const cand = item?.canonical || '';
              const spk = item?.spoken || cand;
              const ck = normKey(cand);
              const sk = normKey(spk);
              if (!ck || !sk || usedNorms.has(ck) || usedNorms.has(sk) || hasSpokenSubstringOverlap(sk)) continue;
              registerPairUsed(ck, sk, rootKey(cand), rootKey(spk));
              return { canonical: cand, spoken: spk };
            }
            // 1순위 폴백: 정규화명 & 구어체 부분포함 & 모브랜드 모두 미사용
            for (const item of pool) {
              const cand = item?.canonical || '';
              const spk = item?.spoken || cand;
              const ck = normKey(cand);
              const sk = normKey(spk);
              const cr = rootKey(cand);
              const sr = rootKey(spk);
              if (!ck || !sk || usedNorms.has(ck) || usedNorms.has(sk) || hasSpokenSubstringOverlap(sk) || (cr && usedRoots.has(cr)) || (sr && usedRoots.has(sr))) continue;
              registerPairUsed(ck, sk, cr, sr);
              return { canonical: cand, spoken: spk };
            }
            // 2순위 폴백: 구어체 부분포함 및 정규화명 미사용 (절대 동일·유사 구어체 브랜드 중복 불가)
            for (const item of pool) {
              const cand = item?.canonical || '';
              const spk = item?.spoken || cand;
              const ck = normKey(cand);
              const sk = normKey(spk);
              if (!ck || !sk || usedNorms.has(ck) || usedNorms.has(sk) || hasSpokenSubstringOverlap(sk)) continue;
              registerPairUsed(ck, sk, '', '');
              return { canonical: cand, spoken: spk };
            }
            return null;
          };

          const entered = [];
          const firstBox = Array.from(document.querySelectorAll('[question-name^="KBPI_Q1_1--"]')).find(el => el.offsetParent !== null) ||
            document.querySelector('[question-name^="KBPI_Q1_1--"]');
          if (firstBox) {
            const indKey = (firstBox.getAttribute('question-name') || '').split('--')[1] || '';
            for (let n = 1; n <= 3; n++) {
              const qn = `KBPI_Q1_${n}--${indKey}`;
              const noa = findNoaCheckbox(qn);
              let inp = findVisibleTextInput(qn);
              const picked = pickNextUniqueBrand();
              if (picked && picked.spoken) {
                uncheckNoa(noa);
                await waitMs(35);
                if (!inp) inp = findVisibleTextInput(qn);
                if (inp) {
                  triggerVal(inp, picked.spoken);
                  entered.push(picked);
                  await waitMs(80);
                  continue;
                }
              }
              if (noa) {
                if (inp) triggerVal(inp, '');
                checkNoa(noa);
                entered.push({ canonical: '', spoken: '없음(NOA)' });
              }
            }

            const qn4 = `KBPI_Q1_4--${indKey}`;
            const noa4 = findNoaCheckbox(qn4);
            let inp4 = findVisibleTextInput(qn4);
            const picked4 = use4th ? pickNextUniqueBrand() : null;
            if (picked4 && picked4.spoken && (inp4 || noa4)) {
              uncheckNoa(noa4);
              await waitMs(45);
              if (!inp4) inp4 = findVisibleTextInput(qn4);
              if (inp4) {
                triggerVal(inp4, picked4.spoken);
                entered.push(picked4);
              } else if (noa4) {
                checkNoa(noa4);
                entered.push({ canonical: '', spoken: '없음(NOA)' });
              }
            } else if (inp4 || noa4) {
              if (inp4 && inp4.value) triggerVal(inp4, '');
              checkNoa(noa4);
              entered.push({ canonical: '', spoken: '없음(NOA)' });
            }

            // 단일 KBPI_Q1 컨테이너 내부에 복수 TEXT 컬럼이 배치된 변형 레이아웃 보완 (NOA 체크된 슬롯은 절대 건드리지 않음)
            const extraQ1Inputs = Array.from(
              document.querySelectorAll('[question-name^="KBPI_Q1_"] input[type="text"], [question-name^="KBPI_Q1_"] input:not([type])')
            ).filter(el => {
              if (el.offsetParent === null || el.readOnly || el.disabled) return false;
              if (['checkbox', 'radio', 'hidden', 'button', 'submit'].includes(String(el.type || '').toLowerCase())) return false;
              const parentQ = el.closest('[question-name^="KBPI_Q1_"]');
              const parentQn = parentQ?.getAttribute('question-name') || '';
              if (!use4th && parentQn.startsWith('KBPI_Q1_4--')) return false;
              return true;
            });
            const maxFill = use4th ? 4 : 3;
            let curFilled = entered.filter(v => v && v.spoken && v.spoken !== '없음(NOA)').length;
            for (const exInp of extraQ1Inputs) {
              if (curFilled >= maxFill) break;
              if (String(exInp.value || '').trim()) continue;
              const nextP = pickNextUniqueBrand();
              if (nextP && nextP.spoken && triggerVal(exInp, nextP.spoken)) {
                entered.push(nextP);
                curFilled++;
                await waitMs(60);
              }
            }
            return entered;
          }

          // 일반 텍스트 입력칸 폴백
          const textInputs = Array.from(document.querySelectorAll('input[type="text"], input:not([type])'))
            .filter(inp => inp.offsetParent !== null && !inp.readOnly && !inp.disabled);
          for (let i = 0; i < Math.min(3, textInputs.length); i++) {
            const bPair = pickNextUniqueBrand();
            if (bPair && bPair.spoken) {
              triggerVal(textInputs[i], bPair.spoken);
              entered.push(bPair);
              await waitMs(80);
            }
          }
          const bPair4 = use4th ? pickNextUniqueBrand() : null;
          if (bPair4 && bPair4.spoken && textInputs[3]) {
            triggerVal(textInputs[3], bPair4.spoken);
            entered.push(bPair4);
          } else {
            if (textInputs[3] && textInputs[3].value) triggerVal(textInputs[3], '');
            const noneCheckboxes = Array.from(document.querySelectorAll('input[type="checkbox"]'))
              .filter(cb => (cb.closest('label, div, td')?.innerText || '').trim().includes('없음') && !cb.disabled && (cb.offsetParent !== null || cb.closest('label, div')?.offsetParent !== null));
            const lastNoneCb = noneCheckboxes[noneCheckboxes.length - 1];
            checkNoa(lastNoneCb);
            entered.push({ canonical: '', spoken: '없음(NOA)' });
          }
          return entered;
        }, { primaryList: primaryPairs, pool: poolPairs, use4th: fill4th, isRetry: sameScreenStuckCount > 0 });

        const validUnaidedPairs = (q1Applied || []).filter(e => e && e.spoken && e.spoken !== '없음(NOA)');
        if (validUnaidedPairs.length > 0) {
          const actualCanonical = validUnaidedPairs.map(e => e.canonical || e.spoken);
          const actualSpoken = validUnaidedPairs.map(e => e.spoken);
          const firstBrand = actualCanonical[0];
          const firstAkey = typeof catState.lookupBrandAkey === 'function'
            ? catState.lookupBrandAkey(firstBrand)
            : resolveOfficialBrandAkey(catState.industryKey, catState.categoryName, firstBrand);
          catState.unaidedBrands = actualCanonical;
          catState.unaidedSpokenBrands = actualSpoken;
          catState.firstRecalledBrand = firstBrand;
          catState.firstRecalledSpoken = actualSpoken[0];
          catState.firstRecalledAkey = firstAkey;
          if (catState.purchaseExp !== '없음') {
            catState.q4SelectedBrand = firstBrand;
            catState.q4SelectedAkey = firstAkey;
          }
          if (categoryConfigs[catState.slotIndex]) {
            categoryConfigs[catState.slotIndex].q1Brands = actualSpoken;
            if (catState.purchaseExp !== '없음') {
              categoryConfigs[catState.slotIndex].topBrand = firstBrand;
            }
          }
        }
        emitLog(`[${catState.categoryName} - 문항 1] 구어체 인지도 순 입력 통과 (최초상기="${catState.firstRecalledSpoken || catState.firstRecalledBrand || '-'}"${catState.firstRecalledAkey ? `[코드:${catState.firstRecalledAkey}]` : ''}) ➔ [${(q1Applied || []).map((v, i) => `1-${i + 1}="${v?.spoken || v}"`).join(', ')}]`, 'info', 'Q1');

        await surveyPage.waitForTimeout(550);
        await clickNextButton(activeTarget);
        continue;
      }

      // [문항 2] 보조 인지도 (문항 1 응답 브랜드 필수 포함 + 보기 수·품목 대중성[28%~82%] 비례 현실적 다수 브랜드 선택)
      if (info.screenType === 'Q2_AIDED') {
        const catState = await getOrInitCategoryState(info.categoryName, info.industryKey, activeTarget);
        const extraMin = Number(policy.aidedExtraMin ?? 4);
        const extraMax = Math.max(extraMin, Number(policy.aidedExtraMax ?? 16));
        const fallbackExtraCount = extraMin + Math.floor(rng() * (extraMax - extraMin + 1));
        const catYesRate = getKbpiCategoryTargetYesRate(
          catState.categoryName,
          Number(policy.purchaseYesRate ?? 75),
          policy.categoryRateOverrides || null
        );
        const rankedAwarenessList = Array.isArray(catState.allDistinctBrands) ? catState.allDistinctBrands : [];
        const defunctList = Array.from(KBPI_DEFUNCT_OR_OBSCURE_BRANDS);

        const q2Result = await activeTarget.evaluate(({
          unaidedList,
          firstAkey,
          fallbackAddCount,
          useProportional,
          categoryYesRate,
          hasPurchaseExp,
          proportionalRoll,
          randSeed,
          rankedAwarenessBrands,
          excludedNames
        }) => {
          const normKey = (s) => String(s || '')
            .replace(/브랜드$/g, '')
            .replace(/[\s()[\]{}·•,./'"`’‘“”_-]+/g, '')
            .toLowerCase()
            .trim();
          const visQBox = Array.from(document.querySelectorAll('[question-name^="KBPI_Q2--"]')).find(el => el.offsetParent !== null) || document;
          const checkboxes = Array.from(visQBox.querySelectorAll('input[type="checkbox"]')).filter(cb =>
            !cb.disabled && (cb.offsetParent !== null || cb.closest('label, .s-check, .answer-unit-box, li, tr, div')?.offsetParent !== null)
          );
          const allOfficialLabels = [];
          const uncheckedNormal = [];
          const checkedNorms = new Set();
          const checkedLabels = [];
          const awarenessRankMap = new Map();
          (Array.isArray(rankedAwarenessBrands) ? rankedAwarenessBrands : []).forEach((b, idx) => {
            const nk = normKey(b);
            if (nk && !awarenessRankMap.has(nk)) awarenessRankMap.set(nk, idx);
          });
          const excludedNormSet = new Set((Array.isArray(excludedNames) ? excludedNames : []).map(normKey).filter(Boolean));

          const getCbLabel = (cb) => {
            const directLb = cb.closest('label');
            const forLb = cb.id ? document.querySelector(`label[for="${CSS.escape(cb.id)}"]`) : null;
            const unitLb = cb.closest('.s-check, .answer-unit-box, li, tr, div');
            return ((directLb?.innerText || forLb?.innerText || unitLb?.innerText || '')).replace(/\s+/g, ' ').trim();
          };

          const setCbChecked = (cb) => {
            if (!cb.checked) cb.click();
            if (!cb.checked && cb.closest('label')) cb.closest('label').click();
            cb.checked = true;
            cb.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(cb).prop('checked', true).trigger('change');
          };

          let nonExcludedTotal = 0;
          for (const cb of checkboxes) {
            const labelText = getCbLabel(cb);
            if (!labelText) continue;
            const cbAkey = String(cb.getAttribute('akey') || cb.value || '').trim();
            if (labelText === '없음' || labelText.includes('모름') || /^NOA_/i.test(cb.name || '') || cbAkey === '99' || cbAkey === '999') {
              if (cb.checked && !cb.disabled) {
                cb.click();
                if (cb.checked) cb.checked = false;
                if (typeof window.$ !== 'undefined') window.$(cb).prop('checked', false).trigger('change');
              }
              continue;
            }
            allOfficialLabels.push(labelText);
            const lbNorm = normKey(labelText);
            const isExcluded = excludedNormSet.has(lbNorm);
            if (!isExcluded) nonExcludedTotal++;

            const matchesFirstAkey = Boolean(firstAkey && cbAkey === String(firstAkey));
            const matchesUnaided = matchesFirstAkey || unaidedList.some(u => {
              if (!u) return false;
              const uNorm = normKey(u);
              return labelText === u || labelText.includes(u) || u.includes(labelText) || (uNorm && lbNorm && (lbNorm.includes(uNorm) || uNorm.includes(lbNorm)));
            });
            if (cb.checked) {
              if (lbNorm) checkedNorms.add(lbNorm);
              checkedLabels.push(labelText);
            } else if (matchesUnaided && !checkedNorms.has(lbNorm)) {
              setCbChecked(cb);
              if (lbNorm) checkedNorms.add(lbNorm);
              checkedLabels.push(labelText);
            } else {
              const rankIdx = awarenessRankMap.has(lbNorm) ? awarenessRankMap.get(lbNorm) : 999;
              uncheckedNormal.push({
                cb,
                labelText,
                lbNorm,
                rankIdx,
                isExcluded
              });
            }
          }

          // 보기 수 × 품목 대중성 비례 목표 선택 수 계산
          let addCount = fallbackAddCount;
          if (useProportional && nonExcludedTotal > 0) {
            const yesR = Number.isFinite(Number(categoryYesRate)) ? Number(categoryYesRate) : 75;
            let minR = 0.28;
            let maxR = 0.46;
            let maxCap = 10;
            if (yesR >= 85) { minR = 0.58; maxR = 0.82; maxCap = 22; }
            else if (yesR >= 60) { minR = 0.46; maxR = 0.68; maxCap = 18; }
            else if (yesR >= 35) { minR = 0.36; maxR = 0.56; maxCap = 14; }

            let ratio = minR + (Number(proportionalRoll) || 0.5) * (maxR - minR);
            if (!hasPurchaseExp) ratio = Math.max(0.25, ratio - 0.06);

            const hardCeiling = nonExcludedTotal >= 6 ? Math.min(maxCap, nonExcludedTotal - 1) : nonExcludedTotal;
            const minFloor = Math.min(hardCeiling, Math.max(checkedLabels.length + 2, yesR >= 60 ? 6 : 4));
            const desiredTotal = Math.max(minFloor, Math.min(hardCeiling, Math.round(nonExcludedTotal * ratio)));
            addCount = Math.max(0, desiredTotal - checkedLabels.length);
          }

          let s = randSeed || 777;
          const shuffleInPlace = (arr) => {
            for (let i = arr.length - 1; i > 0; i--) {
              s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
              const j = s % (i + 1);
              [arr[i], arr[j]] = [arr[j], arr[i]];
            }
            return arr;
          };

          // 1군(Top 1~8 대표 브랜드) ➔ 2군(Rank 9~20 중상위 인지도 브랜드) ➔ 3군(일반 유효 브랜드) 순으로 현실적 선택
          // 폐업·타지역 제외 브랜드(isExcluded)는 다수 선택 풀에서 배제하여 어색한 브랜드 체크 원천 방지
          const tier1 = shuffleInPlace(uncheckedNormal.filter(x => !x.isExcluded && x.rankIdx < 8));
          const tier2 = shuffleInPlace(uncheckedNormal.filter(x => !x.isExcluded && x.rankIdx >= 8 && x.rankIdx < 20));
          const tier3 = shuffleInPlace(uncheckedNormal.filter(x => !x.isExcluded && x.rankIdx >= 20));
          const nonExcludedCandidates = [...tier1, ...tier2, ...tier3];

          const pickedExtra = [];
          for (const target of nonExcludedCandidates) {
            if (pickedExtra.length >= addCount) break;
            if (target.lbNorm && checkedNorms.has(target.lbNorm)) continue;
            setCbChecked(target.cb);
            if (target.lbNorm) checkedNorms.add(target.lbNorm);
            pickedExtra.push(target.labelText);
            checkedLabels.push(target.labelText);
          }

          // 최소 1개 이상 체크 보장 (만약 모든 보기가 제외 대상이었던 극단적 예외 시에만 폴백)
          if (checkedLabels.length === 0) {
            const fallbackTarget = nonExcludedCandidates[0] || uncheckedNormal[0];
            if (fallbackTarget) {
              setCbChecked(fallbackTarget.cb);
              pickedExtra.push(fallbackTarget.labelText);
              checkedLabels.push(fallbackTarget.labelText);
            }
          }

          return { allOfficialLabels, nonExcludedTotal, pickedExtra, checkedLabels };
        }, {
          unaidedList: catState.unaidedBrands,
          firstAkey: catState.firstRecalledAkey || '',
          fallbackAddCount: fallbackExtraCount,
          useProportional: policy.aidedProportionalMode !== false,
          categoryYesRate: catYesRate,
          hasPurchaseExp: catState.purchaseExp !== '없음',
          proportionalRoll: rng(),
          randSeed: Math.floor(rng() * 1000000),
          rankedAwarenessBrands: rankedAwarenessList,
          excludedNames: defunctList
        });

        if (Array.isArray(q2Result.checkedLabels) && q2Result.checkedLabels.length > 0) {
          catState.q2CheckedBrands = q2Result.checkedLabels;
        }
        if (q2Result.allOfficialLabels?.length >= 3) {
          saveLearnedCategoryBrands(catState.categoryName, q2Result.allOfficialLabels);
        }
        emitLog(
          `[${catState.categoryName} - 문항 2] 보조인지도 전체 ${q2Result.allOfficialLabels?.length || 0}개 중 총 ${q2Result.checkedLabels?.length || 0}개 선택 (추가 ${q2Result.pickedExtra.length}개: [${q2Result.pickedExtra.join(', ')}])`,
          'info',
          'Q2'
        );

        await surveyPage.waitForTimeout(500);
        await clickNextButton(activeTarget);
        continue;
      }

      // [문항 3] 다중 브랜드 매트릭스 (최초상기 브랜드 우선 배치/이용경험 보장 + 100개+ 다중 어투·어근 중복방지 형용사 엔진)
      if (info.screenType === 'Q3_MATRIX') {
        const catState = await getOrInitCategoryState(info.categoryName, info.industryKey, activeTarget);
        const sanitizeAdj = (w) => {
          const s = humanizeKbpiSubjectiveText(w);
          return s.replace(/[.!?]+$/g, '').trim();
        };

        const freshStemAdjs = catState.adjectives.filter((w) => {
          const st = extractKbpiAdjectiveStem(w);
          return !respondentUsedAdjectives.has(w) && (!st || !respondentUsedAdjectiveStems.has(st));
        });
        const freshWordAdjs = catState.adjectives.filter(w => !respondentUsedAdjectives.has(w) && !freshStemAdjs.includes(w));
        const reusedCatAdjs = catState.adjectives.filter(w => respondentUsedAdjectives.has(w));
        const rawOrderedAdjs = Array.from(new Set([
          ...freshStemAdjs,
          ...freshWordAdjs,
          ...reusedCatAdjs,
          '신뢰가는', '믿음직함', '친숙하다', '깔끔함', '실용적임', '안정적인 편', '대중적임', '만족스러움'
        ].map(sanitizeAdj).filter(Boolean)));
        // 12번(떠오르는 이미지·단어) 입력칸 잘림 및 문장형 광고문구 방지를 위해 13자 이하 간결 표현을 최우선 배치
        const uniqueAdjs = [
          ...rawOrderedAdjs.filter(w => w.length <= 13),
          ...rawOrderedAdjs.filter(w => w.length > 13)
        ];

        const convTrustAdjs = shuffleWithRng(KBPI_CONVERSATIONAL_TRUST_ADJECTIVES, rng).map(sanitizeAdj).filter(Boolean);
        const convNonUserAdjs = shuffleWithRng(KBPI_CONVERSATIONAL_NONUSER_ADJECTIVES, rng).map(sanitizeAdj).filter(Boolean);
        const crispSpec = resolveKbpiFieldworkCrispAdjectives(catState.categoryName || info.categoryName || '');
        const catCrispPosAdjs = shuffleWithRng(crispSpec.pos || [], rng).map(sanitizeAdj).filter(Boolean);
        const catCrispNeuAdjs = shuffleWithRng(crispSpec.neu || [], rng).map(sanitizeAdj).filter(Boolean);
        const convPosExpReasons = shuffleWithRng(KBPI_CONVERSATIONAL_POS_REASONS_EXP, rng).map(sanitizeAdj).filter(Boolean);
        const convPosNonExpReasons = shuffleWithRng(KBPI_CONVERSATIONAL_POS_REASONS_NONEXP, rng).map(sanitizeAdj).filter(Boolean);
        const convNeuNonExpReasons = shuffleWithRng(KBPI_CONVERSATIONAL_NEU_REASONS_NONEXP, rng).map(sanitizeAdj).filter(Boolean);
        const convNeuExpReasons = shuffleWithRng(KBPI_CONVERSATIONAL_NEU_REASONS_EXP, rng).map(sanitizeAdj).filter(Boolean);

        const allPosReasons = Array.from(new Set(
          (catState.posReasons || []).map(sanitizeAdj).filter(Boolean)
        ));
        const freshStemPosReasons = allPosReasons.filter((r) => {
          const st = extractKbpiReasonStem(r);
          return !respondentUsedReasons.has(r) && (!st || !respondentUsedReasonStems.has(st));
        });
        const uniquePosReasons = Array.from(new Set([
          ...freshStemPosReasons,
          ...allPosReasons.filter(r => !respondentUsedReasons.has(r)),
          ...allPosReasons,
          ...Q3_RECOMMEND_REASON_POOLS.positive.map(sanitizeAdj)
        ]));

        const allNeuReasons = Array.from(new Set(
          (catState.neuReasons || []).map(sanitizeAdj).filter(Boolean)
        ));
        const freshStemNeuReasons = allNeuReasons.filter((r) => {
          const st = extractKbpiReasonStem(r);
          return !respondentUsedReasons.has(r) && (!st || !respondentUsedReasonStems.has(st));
        });
        const uniqueNeuReasons = Array.from(new Set([
          ...freshStemNeuReasons,
          ...allNeuReasons.filter(r => !respondentUsedReasons.has(r)),
          ...allNeuReasons,
          ...Q3_RECOMMEND_REASON_POOLS.neutral.map(sanitizeAdj)
        ]));

        const curCatLabel = String(catState.categoryName || '');
        const brandAdjectiveLookup = {};
        const mergedBrandAdjSource = { ...(catState.brandAdjectives || {}) };
        for (const [bKey, specObj] of Object.entries(KBPI_BRAND_SPECIFIC_SUBJECTIVES || {})) {
          if (specObj?.cat && !new RegExp(specObj.cat).test(curCatLabel)) continue;
          if (Array.isArray(specObj?.adjectives) && specObj.adjectives.length > 0) {
            mergedBrandAdjSource[bKey] = Array.from(new Set([...(mergedBrandAdjSource[bKey] || []), ...specObj.adjectives]));
          }
        }
        for (const [bKey, bWords] of Object.entries(mergedBrandAdjSource)) {
          if (!Array.isArray(bWords) || bWords.length === 0) continue;
          const shuffled = shuffleWithRng(bWords, rng).map(sanitizeAdj).filter(Boolean);
          brandAdjectiveLookup[bKey] = [
            ...shuffled.filter((w) => {
              const st = extractKbpiAdjectiveStem(w);
              return !respondentUsedAdjectives.has(w) && (!st || !respondentUsedAdjectiveStems.has(st));
            }),
            ...shuffled.filter(w => !respondentUsedAdjectives.has(w)),
            ...shuffled.filter(w => respondentUsedAdjectives.has(w))
          ];
        }

        const brandReasonsLookup = {};
        for (const [bKey, specObj] of Object.entries(KBPI_BRAND_SPECIFIC_SUBJECTIVES || {})) {
          if (specObj?.cat && !new RegExp(specObj.cat).test(curCatLabel)) continue;
          const posArr = shuffleWithRng(specObj?.posReasons || [], rng).map(sanitizeAdj).filter(Boolean);
          const neuArr = shuffleWithRng(specObj?.neuReasons || [], rng).map(sanitizeAdj).filter(Boolean);
          if (posArr.length > 0 || neuArr.length > 0) {
            brandReasonsLookup[bKey] = { pos: posArr, neu: neuArr };
          }
        }

        const buildSingleColPlan = (colIdx, forcePrimaryExp = false) => {
          let colHasExp;
          if (catState.purchaseExp === '없음') {
            colHasExp = false; // 구입경험 '없음' 지정 시 전 열 13번 '아니오' + 11번 태도 1·2·3번만 + 6-2번 3·4번만!
          } else if (forcePrimaryExp || colIdx === 0) {
            colHasExp = true;  // 최초상기 브랜드 열(및 기본 1열)은 100% '예' 보장 -> 문4·문5 활성화 직결!
          } else {
            colHasExp = rng() < 0.75;
          }
          const scorePlan = generateKbpiMatrixScores(rng, colHasExp, forcePrimaryExp ? 0 : colIdx);
          const extraPool = colHasExp ? [3, 4, 4, 5, 4, 5] : [3, 3, 4, 3, 4, 5];
          const extendedScores = [...scorePlan.itemScores];
          for (let ex = 0; ex < 16; ex++) {
            extendedScores.push(extraPool[Math.floor(rng() * extraPool.length)]);
          }

          const aiSearchedCol = catState.aiSearched
            ? ((forcePrimaryExp || colIdx === 0) ? true : (colIdx === 1 ? rng() < 0.35 : false))
            : false;

          const rec27PosIdx = Math.floor(rng() * 4);
          const rec27NonUseIdx = rng() < 0.45 ? 2 : 3;

          return {
            colIdx,
            hasPurchaseExp: colHasExp,
            aiSearchedCol,
            rec27PosIdx,
            rec27NonUseIdx,
            ...scorePlan,
            extendedScores,
            adjective: uniqueAdjs[colIdx] || `${uniqueAdjs[colIdx % uniqueAdjs.length]}`,
            posReason: uniquePosReasons[colIdx % uniquePosReasons.length] || '믿음이 간다.',
            neuReason: (colHasExp ? convNeuExpReasons[colIdx % convNeuExpReasons.length] : convNeuNonExpReasons[colIdx % convNeuNonExpReasons.length]) || '무난하다.'
          };
        };

        const primaryFirstBrandPlan = buildSingleColPlan(0, catState.purchaseExp !== '없음');
        const colPlans = [];
        for (let colIdx = 0; colIdx < 6; colIdx++) {
          colPlans.push(colIdx === 0 ? primaryFirstBrandPlan : buildSingleColPlan(colIdx, false));
        }

        // 1~3열 태도(11번)가 우연히 모두 같은 번호로 겹치면 보조열을 자연 분산
        if (colPlans.length >= 3 && colPlans[0].attitudeChoice === colPlans[1].attitudeChoice && colPlans[1].attitudeChoice === colPlans[2].attitudeChoice) {
          if (colPlans[1].hasPurchaseExp) {
            colPlans[1].attitudeChoice = colPlans[1].attitudeChoice === 4
              ? (colPlans[1].overallSatisfaction >= 5 ? 5 : 3)
              : 4;
          } else {
            colPlans[1].attitudeChoice = colPlans[1].attitudeChoice === 3 ? 2 : 3;
          }
        }

        const firstRecalledTarget = catState.firstRecalledBrand || catState.unaidedBrands?.[0] || '';
        const preferredHeaderBrands = Array.from(new Set([
          firstRecalledTarget,
          ...(catState.unaidedBrands || []),
          ...(catState.q2CheckedBrands || []),
          ...(catState.allDistinctBrands || [])
        ].filter(Boolean)));
        const knownOfficialBrands = Object.values(catState.officialBrandMap || {});

        const matrixApplied = await activeTarget.evaluate(async ({
          plans,
          primaryPlan,
          hasCategoryPurchaseExp,
          firstBrand,
          firstSpokenBrand,
          firstAkey,
          respondentSeed,
          preferredBrands,
          officialBrands,
          brandAdjectivesMap,
          brandReasonsMap,
          categoryAdjs,
          posReasonPool,
          neuReasonPool,
          convTrustAdjPool,
          convNonUserAdjPool,
          catCrispPosPool,
          catCrispNeuPool,
          convPosExpPool,
          convPosNonExpPool,
          convNeuNonExpPool,
          convNeuExpPool,
          priorUsedAdjs,
          priorUsedStems,
          priorUsedReasons,
          priorUsedReasonStems
        }) => {
          const waitMs = (ms) => new Promise(res => setTimeout(res, ms));
          const normKey = (s) => String(s || '')
            .replace(/브랜드$/g, '')
            .replace(/[\s()[\]{}·•,./'"`’‘“”_-]+/g, '')
            .toLowerCase()
            .trim();

          // 브라우저 컨텍스트 경량 어근(Stem) & 어투(Tone) 분석기
          const stemOf = (raw) => {
            let s = String(raw || '').replace(/[.!?~…,'"()[\]{}·•\s]+/g, '').trim();
            if (!s) return '';
            for (const ws of ['한느낌', '느낌', '한편', '편', '이미지', '스타일', '분위기']) {
              if (s.length >= ws.length + 2 && s.endsWith(ws)) {
                s = s.slice(0, -ws.length);
                break;
              }
            }
            const sufs = [
              '스러워서', '스러움', '스러운', '스럽다', '스러워요',
              '적이라서', '적임', '적인', '적이다', '적이에요', '직해서', '직함', '직한', '직하다',
              '이라서', '이어서', '여서', '라서', '해서', '해요', '하다', '함', '한',
              '좋아서', '좋음', '좋은', '좋다', '좋아요', '있어서', '있음', '있는', '있다', '있어요',
              '없어서', '없음', '없는', '없다', '없어요', '돼서', '됨', '된', '되다',
              '워서', '워요', '움', '운', '아서', '어서', '아요', '어요', '이다', '임'
            ];
            for (const sf of sufs) {
              if (s.length >= sf.length + 2 && s.endsWith(sf)) {
                s = s.slice(0, -sf.length);
                break;
              }
            }
            const irr = { '부드러': '부드럽', '고급스러': '고급', '만족스러': '만족', '세련됐': '세련', '세련된': '세련', '믿음직': '믿음', '신뢰가': '신뢰', '빨라': '빠르', '빠른': '빠르', '빠름': '빠르', '알찬': '알차', '알참': '알차', '맑은': '맑', '맑음': '맑' };
            return irr[s] || s.slice(0, 6);
          };

          const toneOf = (raw) => {
            const s = String(raw || '').trim();
            const dot = s.endsWith('.');
            const b = dot ? s.slice(0, -1).trim() : s;
            if (/(해서|아서|어서|여서|라서)$/.test(b)) return dot ? 'rsn_d' : 'rsn';
            if (/(해요|아요|어요|네요|예요|이에요)$/.test(b)) return dot ? 'pol_d' : 'pol';
            if (/(함|임|음|움|됨|남|감)$/.test(b)) return dot ? 'noun_d' : 'noun';
            if (/다$/.test(b)) return dot ? 'da_d' : 'da';
            if (/(느낌|편|이미지|스타일|분위기)$/.test(b)) return 'phrase';
            return dot ? 'etc_d' : 'etc';
          };

          const triggerInput = (el, val) => {
            if (!el || el.disabled || el.readOnly) return false;
            el.focus();
            el.value = String(val);
            el.dispatchEvent(new Event('input', { bubbles: true }));
            el.dispatchEvent(new Event('change', { bubbles: true }));
            el.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
            if (typeof window.$ !== 'undefined') {
              window.$(el).val(String(val)).trigger('input').trigger('change').trigger('keyup');
            }
            el.blur();
            return true;
          };

          const setSelectVal = (sel, val) => {
            if (!sel || sel.disabled) return false;
            sel.focus();
            sel.value = String(val);
            sel.dispatchEvent(new Event('input', { bubbles: true }));
            sel.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') {
              window.$(sel).val(String(val)).trigger('input').trigger('change');
            }
            sel.blur();
            return true;
          };

          const setRadioChecked = (r) => {
            if (!r || r.disabled) return false;
            const lb = r.closest('label') || (r.id ? document.querySelector(`label[for="${CSS.escape(r.id)}"]`) : null);
            if (!r.checked) {
              if (r.offsetParent !== null) r.click();
              else if (lb && lb.offsetParent !== null) lb.click();
              else r.click();
            }
            r.checked = true;
            r.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') {
              window.$(r).prop('checked', true).trigger('change');
            }
            return true;
          };

          const uncheckSkipCheckboxesInCell = (cell) => {
            cell.querySelectorAll('input[type="checkbox"]').forEach(cb => {
              if (!cb.disabled && cb.checked) {
                cb.click();
                if (cb.checked) {
                  cb.checked = false;
                  if (typeof window.$ !== 'undefined') window.$(cb).prop('checked', false).trigger('change');
                }
              }
            });
          };

          const findMatrixTables = () => {
            const allTables = Array.from(document.querySelectorAll('table')).filter(t =>
              t.offsetParent !== null && (t.querySelector('input, select, textarea') || /평가항목/.test(t.innerText || ''))
            );
            return allTables.filter(t => !allTables.some(other => other !== t && t.contains(other)));
          };

          let tables = findMatrixTables();
          if (tables.length === 0) return { ok: false, reason: '평가 테이블 미발견' };

          // 상단 '평가항목' 브랜드 헤더 행 판별기 (1)~13) 문항 본문 행과 100% 분리!)
          const isHeaderBrandRow = (tr) => {
            if (!tr) return false;
            if (tr.closest('thead')) return true;
            const txt = (tr.innerText || '').replace(/\s+/g, ' ').trim();
            if (/^\d{1,2}(?:-\d+)?\s*[).]/.test(txt)) return false;
            if (/이\s*브랜드|후원\s*노력|전반적으로\s*만족|추천할\s*의향|신뢰가\s*간다|떠오르는\s*이미지|평소\s*생각과\s*가장|경험이\s*있으십니까/.test(txt)) {
              return false;
            }
            return true;
          };

          const isPlaceholderOptText = (txt) => /^(선택|-\s*선택\s*-?|브랜드\s*선택|평가항목|--)$/i.test(String(txt || '').trim());

          // 화면 상단 '알고 계신 브랜드 : ...' 배너는 후순위 보조 힌트로만 두고, 문항 1 최초상기(firstBrand) 및 비보조상기(preferredBrands)를 무조건 최우선 배치!
          const bodyFullText = document.body?.innerText || '';
          const bannerMatch = bodyFullText.match(/알고\s*계신\s*브랜드\s*[:：]\s*([^\n\r]+)/);
          const bannerBrands = bannerMatch
            ? bannerMatch[1].split(/[,，·|/]+/).map(s => s.trim()).filter(Boolean)
            : [];
          const orderedBrandHints = Array.from(new Set([
            firstBrand,
            ...(Array.isArray(preferredBrands) ? preferredBrands : []),
            ...bannerBrands
          ].map(s => String(s || '').trim()).filter(Boolean)));

          const knownBrandNormSet = new Set(
            [...orderedBrandHints, ...(Array.isArray(officialBrands) ? officialBrands : [])]
              .map(normKey)
              .filter(Boolean)
          );
          const firstBrandNorm = normKey(firstBrand);
          const firstSpokenNorm = normKey(firstSpokenBrand);
          const matchesFirstBrand = (label = '', val = '') => {
            if (firstAkey && String(val) === String(firstAkey)) return true;
            if (/^ETC1$/i.test(String(val))) return true;
            const lt = String(label || '').trim();
            if (!lt) return false;
            if ((firstBrand && lt === firstBrand) || (firstSpokenBrand && lt === firstSpokenBrand)) return true;
            const ln = normKey(lt);
            if (!ln) return false;
            if (firstSpokenNorm && (ln === firstSpokenNorm || ln.includes(firstSpokenNorm) || firstSpokenNorm.includes(ln))) {
              return true;
            }
            if (!firstBrandNorm) return false;
            return ln === firstBrandNorm || ln.includes(firstBrandNorm) || firstBrandNorm.includes(ln);
          };

          // =========================================================================
          // [Phase 1] 상단 '평가항목' 브랜드 드롭다운(<select>) 순차 선택
          // - 1열(targetIdx === 0)에는 무조건 문항 1-1 '최초상기 브랜드(firstBrand)'를 최우선 배정!
          // - 열 간 동일 브랜드 중복 선택 100% 금지 (usedHeaderVals + usedHeaderNorms 추적)
          // =========================================================================
          let filledHeaderSel = 0;
          const usedHeaderVals = new Set();
          const usedHeaderNorms = new Set();
          const headerBrandByCol = [];

          for (let hPass = 0; hPass < 8; hPass++) {
            tables = findMatrixTables();
            const headerSelects = [];
            for (const tb of tables) {
              const allTrs = Array.from(tb.querySelectorAll('thead tr, tbody tr'));
              for (const tr of allTrs) {
                if (!isHeaderBrandRow(tr)) continue;
                Array.from(tr.querySelectorAll('select')).forEach(sel => {
                  if (sel.offsetParent !== null || sel.closest('th, td')?.offsetParent !== null) {
                    headerSelects.push(sel);
                  }
                });
              }
            }
            if (headerSelects.length === 0) break;

            // 이미 선택되어 있는 헤더 브랜드 수집 (중복 방지 기준선)
            headerSelects.forEach((sel, sIdx) => {
              const curOpt = sel.options[sel.selectedIndex];
              const curTxt = (curOpt?.text || '').trim();
              if (sel.value && curTxt && !isPlaceholderOptText(curTxt)) {
                usedHeaderVals.add(String(sel.value));
                const nk = normKey(curTxt);
                if (nk) usedHeaderNorms.add(nk);
                headerBrandByCol[sIdx] = curTxt;
              }
            });

            // 아직 선택되지 않은 첫 번째 활성 헤더 <select> 탐색
            const targetIdx = headerSelects.findIndex(sel => {
              if (sel.disabled) return false;
              const curOpt = sel.options[sel.selectedIndex];
              const curTxt = (curOpt?.text || '').trim();
              return !sel.value || isPlaceholderOptText(curTxt);
            });
            if (targetIdx < 0) break;

            const targetSel = headerSelects[targetIdx];
            const candidateOpts = Array.from(targetSel.options).filter(o => {
              const t = (o.text || '').trim();
              if (o.value === '' || !t || isPlaceholderOptText(t)) return false;
              if (/(^|\s)기타(\s|$)|모름/.test(t)) return false;
              return true;
            });

            const realBrandOpts = candidateOpts.filter(o => !/^(없음|해당\s*없음|더\s*이상\s*없음)$/.test((o.text || '').trim()));
            const noneOpts = candidateOpts.filter(o => /^(없음|해당\s*없음|더\s*이상\s*없음)$/.test((o.text || '').trim()));

            // 이미 앞 열에서 선택된 브랜드는 100% 배제!
            const unusedRealOpts = realBrandOpts.filter(o => {
              const nk = normKey(o.text);
              return !usedHeaderVals.has(String(o.value)) && (!nk || !usedHeaderNorms.has(nk));
            });

            let pickOpt = null;
            if (unusedRealOpts.length > 0) {
              // 1열 선택 시 최초상기 브랜드(akey 또는 텍스트 또는 ETC1) 최우선 고정
              if (targetIdx === 0 && (firstBrand || firstAkey)) {
                pickOpt = unusedRealOpts.find(o => matchesFirstBrand(o.text, o.value)) || null;
              }
              if (!pickOpt) {
                for (const hint of orderedBrandHints) {
                  const hNorm = normKey(hint);
                  if (!hNorm) continue;
                  const matched = unusedRealOpts.find(o => {
                    const oTxt = (o.text || '').trim();
                    const oNorm = normKey(oTxt);
                    return oTxt === hint || oNorm === hNorm || oTxt.includes(hint) || hint.includes(oTxt);
                  });
                  if (matched) {
                    pickOpt = matched;
                    break;
                  }
                }
              }
              if (!pickOpt) pickOpt = unusedRealOpts[0];
            } else if (noneOpts.length > 0) {
              pickOpt = noneOpts[0];
            }

            if (!pickOpt) break;

            setSelectVal(targetSel, pickOpt.value);
            const pickedTxt = (pickOpt.text || '').trim();
            usedHeaderVals.add(String(pickOpt.value));
            const pickedNorm = normKey(pickedTxt);
            if (pickedNorm && !/^(없음|해당없음|더이상없음)$/.test(pickedNorm)) {
              usedHeaderNorms.add(pickedNorm);
            }
            headerBrandByCol[targetIdx] = pickedTxt;
            filledHeaderSel++;

            // 헤더 브랜드 선택 직후 하위 1)~13) 평가 셀 동적 생성 및 다음 열 잠금 해제 대기
            await waitMs(230);
          }

          if (filledHeaderSel > 0) {
            await waitMs(260);
            tables = findMatrixTables();
          }

          // 상단 평가 브랜드 열 헤더 이름 파악 (좌측 질문항목 제목 셀을 배제하고 실제 브랜드 열만 정확 추출!)
          const nonBrandHeaderRx = /^(평가\s*항목|세부\s*항목|설문\s*문항|설문\s*항목|질문\s*내용|문항\s*내용|질문|항목|구분|문항|내용|분류|번호|\d+)$/i;
          const isValidHeaderBrandLabel = (txt, cellIdx = 1) => {
            const s = String(txt || '').replace(/\s+/g, ' ').trim();
            if (!s || s.length > 42 || isPlaceholderOptText(s)) return false;
            if (/평가항목/.test(s) || nonBrandHeaderRx.test(s)) return false;
            if (cellIdx === 0 && knownBrandNormSet.size > 0 && !knownBrandNormSet.has(normKey(s))) {
              return false;
            }
            return true;
          };

          const colBrandNames = headerBrandByCol.filter(b => b && !/^(없음|해당\s*없음|더\s*이상\s*없음|선택)$/.test(b) && isValidHeaderBrandLabel(b, 1));
          if (colBrandNames.length === 0) {
            // 1순위: KMAC Q3 고정 브랜드 헤더 input(Q3_BRAND_1, Q3_BRAND_2, Q3_BRAND_3...) 직접 정밀 추출 (rowspan=2 헤더 오프셋 밀림 100% 방지!)
            const brandHeaderInputs = Array.from(
              document.querySelectorAll('input[name^="Q3_BRAND_"], input[custom-save-name^="Q3_BRAND_"]')
            ).filter(inp => inp.offsetParent !== null || inp.closest('th, td')?.offsetParent !== null);
            if (brandHeaderInputs.length > 0) {
              brandHeaderInputs
                .map(inp => {
                  const nm = inp.getAttribute('custom-save-name') || inp.name || '';
                  const m = nm.match(/Q3_BRAND_(\d+)/i);
                  return { idx: m ? Number(m[1]) : 99, val: String(inp.value || '').replace(/\s+/g, ' ').trim() };
                })
                .filter(item => item.val && !isPlaceholderOptText(item.val))
                .sort((a, b) => a.idx - b.idx)
                .forEach(item => {
                  if (colBrandNames.length < 6) colBrandNames.push(item.val);
                });
            }
          }
          if (colBrandNames.length === 0) {
            tables.forEach(tb => {
              const hdrRows = Array.from(tb.querySelectorAll('thead tr, tbody tr')).filter(isHeaderBrandRow);
              for (const hr of hdrRows) {
                const cells = Array.from(hr.querySelectorAll(':scope > th, :scope > td'));
                cells.forEach((cell, cIdx) => {
                  if (colBrandNames.length >= 6) return;
                  const sel = cell.querySelector('select');
                  const inp = cell.querySelector('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"])');
                  const rawTxt = sel
                    ? (sel.options[sel.selectedIndex]?.text || '')
                    : (inp ? (inp.value || '') : (cell.innerText || ''));
                  const cleanTxt = rawTxt.replace(/\s+/g, ' ').trim();
                  // sel/inp 컨트롤이 들어 있는 셀은 rowspan=2 둘째 줄의 1열 브랜드이므로 건너뛰지 않음!
                  if (!sel && !inp && cells.length >= 2 && cIdx === 0 && (!isValidHeaderBrandLabel(cleanTxt, 0))) {
                    return;
                  }
                  if (isValidHeaderBrandLabel(cleanTxt, sel || inp ? 1 : cIdx) && !colBrandNames.includes(cleanTxt)) {
                    colBrandNames.push(cleanTxt);
                  }
                });
                if (colBrandNames.length > 0) break;
              }
            });
          }

          // 고정 열 매트릭스(코드북 번호순 정렬 등)에서 최초상기 브랜드(firstBrand)가 몇 번째 열인지 역추적!
          const detectedFirstBrandColIdx = colBrandNames.findIndex(b => matchesFirstBrand(b, ''));
          const matchedFirstBrandLabel = detectedFirstBrandColIdx >= 0 ? colBrandNames[detectedFirstBrandColIdx] : '';

          const getEffectivePlanForCol = (cIdx) => {
            if (!hasCategoryPurchaseExp) {
              return plans[cIdx] || plans[0];
            }
            // 최초상기 브랜드 열이 확인되면 해당 열에 무조건 구입경험 '예' + 주 이용 고만족 플랜 강제 부여!
            if (detectedFirstBrandColIdx >= 0 && cIdx === detectedFirstBrandColIdx) {
              return primaryPlan || plans[0];
            }
            // 만약 테이블 헤더에서 열 브랜드명이 추출되지 않은 특수 스킨이면 평가 열(0~3열) 모두 구입경험 '예'를 보장하여 Q4에서 최초상기가 절대 비활성화되지 않도록 보호!
            if (detectedFirstBrandColIdx < 0 && colBrandNames.length === 0 && cIdx <= 3) {
              const base = plans[cIdx] || plans[0];
              return { ...base, hasPurchaseExp: true };
            }
            return plans[cIdx] || plans[0];
          };

          const enteredScoresByCol = [[], [], [], [], [], []];
          const lastScoreByCol = [4, 4, 4, 4, 4, 4];
          const colActualHasExp = [null, null, null, null, null, null];
          const isUnfamiliarCol = [false, false, false, false, false, false];
          const priorUsedSet = new Set(Array.isArray(priorUsedAdjs) ? priorUsedAdjs : []);
          const priorUsedStemSet = new Set(Array.isArray(priorUsedStems) ? priorUsedStems : []);
          const priorUsedRsnSet = new Set(Array.isArray(priorUsedReasons) ? priorUsedReasons : []);
          const priorUsedRsnStemSet = new Set(Array.isArray(priorUsedReasonStems) ? priorUsedReasonStems : []);
          const usedMatrixAdjs = new Set();
          const usedMatrixStems = new Set();
          const usedMatrixTones = new Set();
          const assignedAdjByCol = [];
          const usedMatrixReasons = new Set();
          const usedMatrixReasonStems = new Set();
          const usedMatrixReasonTones = new Set();
          const usedMatrixCoreTokens = new Set();
          const colUsedCoreTokens = [new Set(), new Set(), new Set(), new Set(), new Set(), new Set()];
          const assignedReasonByCol = [];
          const chosenAttitudeIdxByCol = [];
          let filledTxt = 0;
          let filledSel = filledHeaderSel;
          let filledRad = 0;
          let processedRows = 0;

          const mixHash = (a, b = 0, c = 0) => {
            let h = (Number(a || 0) ^ Math.imul(Number(b || 0) + 1, 0x9e3779b1) ^ Math.imul(Number(c || 0) + 7, 0x85ebca6b)) >>> 0;
            h ^= h >>> 16;
            h = Math.imul(h, 0x7feb352d) >>> 0;
            h ^= h >>> 15;
            h = Math.imul(h, 0x846ca68b) >>> 0;
            h ^= h >>> 16;
            return h >>> 0;
          };

          const rotatePool = (arr, hashVal) => {
            if (!Array.isArray(arr) || arr.length <= 1) return Array.isArray(arr) ? arr.slice() : [];
            const off = Math.abs(Number(hashVal || 0)) % arr.length;
            return [...arr.slice(off), ...arr.slice(0, off)];
          };

          const CORE_TOKEN_RULES = [
            ['믿음', /믿음|믿을|믿고/],
            ['신뢰', /신뢰/],
            ['안심', /안심|안전/],
            ['든든', /든든/],
            ['유명', /유명|알려져/],
            ['인지도', /인지도/],
            ['친숙', /친숙|친근|익숙/],
            ['쾌적', /쾌적/],
            ['깔끔', /깔끔|깨끗|청결/],
            ['편하', /편리|편함|편해|편하|간편/],
            ['무난', /무난/],
            ['보통', /보통/],
            ['평범', /평범/],
            ['비슷', /비슷/],
            ['생소', /생소/],
            ['모르', /모른|모름|몰라|모르겠|알지\s*못/],
            ['들어만', /들어만|이름만/],
            ['미사용', /써\s*본\s*적.*없|이용해\s*본\s*적.*없|안\s*써\s*봐|접해\s*본\s*적.*없/],
            ['고급', /고급|세련/],
            ['전문', /전문|체계/],
            ['튼튼', /튼튼|견고/],
            ['실용', /실용|실속|가성비/]
          ];

          const extractCoreTokens = (raw) => {
            const s = String(raw || '');
            if (!s) return [];
            const out = [];
            for (const [tok, rx] of CORE_TOKEN_RULES) {
              if (rx.test(s)) out.push(tok);
            }
            return out;
          };

          const hasCoreTokenConflict = (raw, colIdx) => {
            const toks = extractCoreTokens(raw);
            if (toks.length === 0) return false;
            const colSet = colUsedCoreTokens[colIdx] || new Set();
            return toks.some(t => usedMatrixCoreTokens.has(t) || colSet.has(t));
          };

          const registerCoreTokens = (raw, colIdx) => {
            const toks = extractCoreTokens(raw);
            const colSet = colUsedCoreTokens[colIdx];
            for (const t of toks) {
              usedMatrixCoreTokens.add(t);
              if (colSet) colSet.add(t);
            }
          };

          const reasonStemOf = (raw) => {
            let s = String(raw || '').replace(/[.!?~…,'"()[\]{}·•\s]+/g, '').trim();
            if (!s) return '';
            for (const suf of [
              '편이기때문입니다', '편이기때문이에요', '편이기때문이다', '편이기때문임', '편이기때문에', '편이기때문',
              '정도이기때문입니다', '정도이기때문이에요', '정도이기때문이다', '정도이기때문임', '정도이기때문에', '정도이기때문',
              '이기때문입니다', '이기때문이에요', '이기때문이다', '이기때문임', '이기때문에', '이기때문',
              '라기때문입니다', '라기때문이에요', '라기때문이다', '라기때문임', '라기때문에', '라기때문',
              '하기때문입니다', '하기때문이에요', '하기때문이다', '하기때문임', '하기때문에', '하기때문',
              '기때문입니다', '기때문이에요', '기때문이다', '기때문임', '기때문에', '기때문',
              '편이라서요', '편이라서', '편이어서', '편입니다', '편이에요', '편이다', '편임', '편',
              '정도라서요', '정도라서', '정도입니다', '정도예요', '정도이다', '정도임', '정도다',
              '것같아서요', '것같아서', '것같아요', '것같음', '것같다',
              '스러워서요', '스러워서', '스러움', '스럽다', '스러워요',
              '직해서요', '직해서', '직함', '직하다', '직해요',
              '적이라서', '적이어서', '적임', '적이다', '적이에요',
              '좋아서요', '좋아서', '좋음', '좋다', '좋아요', '좋은편',
              '없어서요', '없어서', '없음', '없다', '없어요',
              '있어서요', '있어서', '있음', '있다', '있어요',
              '많아서요', '많아서', '많음', '적어서요', '적어서', '적음',
              '편해서요', '편해서', '편함', '편하다', '편해요',
              '빨라서요', '빨라서', '빠름', '빠르다', '빨라요',
              '높아서요', '높아서', '높음', '높다', '높아요',
              '넓어서요', '넓어서', '넓음', '깊어서요', '깊어서', '깊음',
              '가서요', '가서', '감', '간다', '가요',
              '돼서요', '돼서', '됨', '된다', '돼요',
              '나서요', '나서', '남', '난다', '나요',
              '이라서요', '이라서', '이어서', '여서', '라서',
              '해서요', '해서', '함', '하다', '해요',
              '아서요', '아서', '어서요', '어서', '아요', '어요',
              '입니다', '이에요', '예요', '이다', '음', '임', '다'
            ]) {
              if (s.length >= suf.length + 3 && s.endsWith(suf)) {
                s = s.slice(0, -suf.length);
                break;
              }
            }
            return s.slice(0, 10);
          };

          const hasMatrixAdjOverlap = (st) => {
            if (!st) return false;
            if (usedMatrixStems.has(st)) return true;
            for (const prevSt of usedMatrixStems) {
              if (prevSt.length >= 2 && st.length >= 2 && (st.startsWith(prevSt) || prevSt.startsWith(st))) {
                return true;
              }
            }
            return false;
          };

          const hasMatrixReasonOverlap = (st) => {
            if (!st) return false;
            if (usedMatrixReasonStems.has(st)) return true;
            const pfx = st.slice(0, 5);
            for (const prevSt of usedMatrixReasonStems) {
              if (prevSt.length >= 4 && st.length >= 4 && (st.startsWith(prevSt) || prevSt.startsWith(st))) {
                return true;
              }
              if (pfx.length >= 5 && prevSt.slice(0, 5) === pfx) {
                return true;
              }
            }
            return false;
          };

          const FIRST_HAND_USAGE_RE = /(써보|써봤|써본|쓰고\s*있|늘\s*쓰|계속\s*쓰|자주\s*쓰|오래\s*써|오랫동안\s*써|자주\s*씀|먹어보|먹어봤|오래\s*먹어|언제\s*먹어도|매일\s*마셔|늘\s*사|자주\s*사|사\s*먹|사\s*마시|재구매|애용|단골|자주\s*이용|늘\s*이용|오랫동안\s*이용|오랫동안\s*사용|오래\s*거래|오래\s*이용|자주\s*가|늘\s*찾|자주\s*찾|자주\s*신|오래\s*입|입어보|발라보|마셔보|타보|다녀보|챙겨\s*마심|쟁여|상비해\s*둠|상비약으로\s*둠|구비해\s*두|급여함|자주\s*켜|늘\s*켜|피워온|보험금\s*청구가\s*간편|청구해\s*보|계좌와\s*연동해\s*관리|교환\s*후|냉동실에\s*두고|조리만\s*해도|믿고\s*쓰|믿고\s*쓸)/;
          const NEGATED_USAGE_RE = /(?:써\s*본|써\s*보|이용해\s*본|사용해\s*본|먹어\s*본|마셔\s*본|타\s*본|가\s*본|다녀\s*본|입어\s*본|발라\s*본|접해\s*본|가입해\s*본)\s*적(?:이|은|도)?\s*없|(?:아직\s*)?(?:안|못)\s*(?:써\s*봐|써\s*보|이용해\s*봐|사용해\s*봐|먹어\s*봐)/;
          const NON_USER_ONLY_NUANCE_RE = /(생소|들어만\s*봤|들어만\s*봐|들어만\s*본|들어만\s*봄|이름만\s*들|이름만\s*알|잘\s*모른|잘\s*몰라|잘\s*모름|^몰라서|^모름|^모른다|^모르겠|자세히.*모르|알지\s*못해|익숙하지\s*않)/;
          const UNFAMILIAR_REASON_RE = /(생소|모른|모름|몰라|모르겠|알지\s*못|들어만|이름만|익숙하지\s*않|접해\s*본\s*적.*없)/;

          const hasFirstHandUsageClaim = (txt) => {
            const s = String(txt || '');
            if (!s) return false;
            if (NEGATED_USAGE_RE.test(s)) return false;
            return FIRST_HAND_USAGE_RE.test(s);
          };

          const isOnlyForNonUser = (txt) => {
            const s = String(txt || '');
            if (!s) return false;
            return NEGATED_USAGE_RE.test(s) || NON_USER_ONLY_NUANCE_RE.test(s);
          };

          const pickColBrandAdjective = (colIdx, fallbackAdj = '친숙하다', colHasExp = true) => {
            if (assignedAdjByCol[colIdx]) return assignedAdjByCol[colIdx];
            const brandRaw = String(headerBrandByCol[colIdx] || colBrandNames[colIdx] || '').trim();
            const brandNorm = normKey(brandRaw);
            let matchedBrandPool = [];

            if (brandRaw && brandAdjectivesMap && typeof brandAdjectivesMap === 'object') {
              if (Array.isArray(brandAdjectivesMap[brandRaw])) {
                matchedBrandPool = brandAdjectivesMap[brandRaw];
              } else if (brandNorm) {
                const entries = Object.entries(brandAdjectivesMap);
                const exact = entries.find(([k]) => normKey(k) === brandNorm);
                if (exact && Array.isArray(exact[1])) {
                  matchedBrandPool = exact[1];
                } else {
                  const partial = entries
                    .filter(([k]) => {
                      const kn = normKey(k);
                      return kn.length >= 2 && (brandNorm.includes(kn) || kn.includes(brandNorm));
                    })
                    .sort((a, b) => b[0].length - a[0].length)[0];
                  if (partial && Array.isArray(partial[1])) {
                    matchedBrandPool = partial[1];
                  }
                }
              }
            }

            matchedBrandPool = rotatePool(
              matchedBrandPool.filter(w => String(w || '').trim().length <= 13),
              mixHash(respondentSeed, colIdx, 19)
            );

            const recScore = lastScoreByCol[colIdx] || 4;
            const catConcise = rotatePool(
              (Array.isArray(categoryAdjs) ? categoryAdjs : []).filter(w => String(w || '').trim().length <= 13),
              mixHash(respondentSeed, colIdx, 29)
            );
            const convTrustRot = rotatePool(
              Array.isArray(convTrustAdjPool) ? convTrustAdjPool : [],
              mixHash(respondentSeed, colIdx, 41)
            );
            const convNonUserRot = rotatePool(
              Array.isArray(convNonUserAdjPool) ? convNonUserAdjPool : [],
              mixHash(respondentSeed, colIdx, 59)
            );
            const crispPosRot = rotatePool(
              Array.isArray(catCrispPosPool) ? catCrispPosPool : [],
              mixHash(respondentSeed, colIdx, 67)
            );
            const crispNeuRot = rotatePool(
              Array.isArray(catCrispNeuPool) ? catCrispNeuPool : [],
              mixHash(respondentSeed, colIdx, 71)
            );

            const stripPeriod = (s) => String(s || '').replace(/[.!?]+$/g, '').trim();
            const safeFallbackAdj = (!colHasExp && hasFirstHandUsageClaim(fallbackAdj))
              ? (isUnfamiliarCol[colIdx] ? '보통이다' : '유명하다')
              : (stripPeriod(fallbackAdj).length <= 13 ? stripPeriod(fallbackAdj) : '깔끔하다');

            const blendRoll = mixHash(respondentSeed, colIdx, 73) % 100;
            let blended = [];
            if (!colHasExp && recScore <= 3) {
              const safeCrispNeu = isUnfamiliarCol[colIdx]
                ? crispNeuRot.filter(w => !/비싸|값비싼|까다롭|어렵/.test(w))
                : crispNeuRot;
              if (blendRoll < 32) {
                blended = [...convNonUserRot, ...safeCrispNeu, ...catConcise, ...matchedBrandPool];
              } else if (blendRoll < 58) {
                blended = [...safeCrispNeu, ...convNonUserRot, ...catConcise, ...matchedBrandPool];
              } else if (blendRoll < 82) {
                blended = [...catConcise, ...safeCrispNeu, ...convNonUserRot, ...matchedBrandPool];
              } else {
                blended = [...matchedBrandPool.slice(0, 1), ...catConcise, ...convNonUserRot, ...safeCrispNeu, ...matchedBrandPool.slice(1)];
              }
            } else if (blendRoll < 30 && matchedBrandPool.length > 0) {
              // 1) 기존 브랜드별 맞춤 형용사 최우선 (~30%)
              blended = [...matchedBrandPool, ...catConcise, ...crispPosRot, ...convTrustRot];
            } else if (blendRoll < 58) {
              // 2) 기존 산업군별 100개+ 다중어투 고유 형용사 최우선 (~28~58%)
              blended = [...catConcise, ...matchedBrandPool, ...crispPosRot, ...convTrustRot];
            } else if (blendRoll < 84) {
              // 3) 신규 추가된 품목맞춤 현장 단답형 형용사 최우선 (~26%)
              blended = [...crispPosRot, ...catConcise, ...matchedBrandPool, ...convTrustRot];
            } else {
              // 4) 신규 추가된 공통 신뢰·호감 단답형 형용사 최우선 (~16%)
              blended = [...convTrustRot, ...crispPosRot, ...catConcise, ...matchedBrandPool];
            }

            const rawCandidates = Array.from(new Set([
              ...blended,
              safeFallbackAdj
            ].map(stripPeriod).filter(s => s.length >= 2 && s.length <= 14)));

            const expFiltered = rawCandidates.filter((w) => {
              if (!colHasExp && hasFirstHandUsageClaim(w)) return false;
              if (colHasExp && isOnlyForNonUser(w)) return false;
              if (isUnfamiliarCol[colIdx] && /친숙|친근|익숙|단골|최고|1위|가장\s*좋/.test(w)) return false;
              return true;
            });
            const candidates = expFiltered.length > 0
              ? expFiltered
              : (isUnfamiliarCol[colIdx]
                  ? ['무난하다', '보통임', '평범함', '깔끔한 느낌']
                  : ['믿음직함', '깔끔하다', '친숙하다', '인지도가 높다']);

            const isFreshBoth = (w) => {
              const st = stemOf(w);
              return !usedMatrixAdjs.has(w) &&
                !priorUsedSet.has(w) &&
                !hasCoreTokenConflict(w, colIdx) &&
                (!st || (!hasMatrixAdjOverlap(st) && !priorUsedStemSet.has(st)));
            };
            const isFreshMatrixStem = (w) => {
              const st = stemOf(w);
              return !usedMatrixAdjs.has(w) &&
                !hasCoreTokenConflict(w, colIdx) &&
                (!st || !hasMatrixAdjOverlap(st));
            };

            // 1순위: 응답자 전체 어근 미중복 + 동일 테이블 핵심 의미어 미중복 + 어투(종결어미)까지 다른 표현
            const chosen = stripPeriod(
              candidates.find(w => isFreshBoth(w) && !usedMatrixTones.has(toneOf(w))) ||
              candidates.find(w => isFreshBoth(w)) ||
              candidates.find(w => !priorUsedSet.has(w) && isFreshMatrixStem(w)) ||
              candidates.find(w => isFreshMatrixStem(w)) ||
              candidates.find(w => !usedMatrixAdjs.has(w) && (!stemOf(w) || !hasMatrixAdjOverlap(stemOf(w)))) ||
              candidates.find(w => !usedMatrixAdjs.has(w)) ||
              candidates[0] ||
              safeFallbackAdj
            );

            usedMatrixAdjs.add(chosen);
            const chosenStem = stemOf(chosen);
            if (chosenStem) usedMatrixStems.add(chosenStem);
            usedMatrixTones.add(toneOf(chosen));
            registerCoreTokens(chosen, colIdx);
            assignedAdjByCol[colIdx] = chosen;
            return chosen;
          };

          const pickColReasonText = (colIdx, isPositive, fallbackReason, colHasExp = true) => {
            if (assignedReasonByCol[colIdx]) return assignedReasonByCol[colIdx];
            const stripPeriod = (s) => String(s || '').replace(/[.!?]+$/g, '').trim();
            const brandRaw = String(headerBrandByCol[colIdx] || colBrandNames[colIdx] || '').trim();
            const brandNorm = normKey(brandRaw);
            let matchedBrandReasons = [];
            if (brandRaw && brandReasonsMap && typeof brandReasonsMap === 'object') {
              const directObj = brandReasonsMap[brandRaw];
              if (directObj) {
                matchedBrandReasons = isPositive ? (directObj.pos || []) : (directObj.neu || []);
              } else if (brandNorm) {
                const entries = Object.entries(brandReasonsMap);
                const exact = entries.find(([k]) => normKey(k) === brandNorm);
                if (exact && exact[1]) {
                  matchedBrandReasons = isPositive ? (exact[1].pos || []) : (exact[1].neu || []);
                } else {
                  const partial = entries
                    .filter(([k]) => {
                      const kn = normKey(k);
                      return kn.length >= 2 && (brandNorm.includes(kn) || kn.includes(brandNorm));
                    })
                    .sort((a, b) => b[0].length - a[0].length)[0];
                  if (partial && partial[1]) {
                    matchedBrandReasons = isPositive ? (partial[1].pos || []) : (partial[1].neu || []);
                  }
                }
              }
            }
            matchedBrandReasons = rotatePool(
              matchedBrandReasons.map(stripPeriod).filter(r => r.length >= 2 && r.length <= 18),
              mixHash(respondentSeed, colIdx, 23)
            );

            const baseCatPool = isPositive
              ? (Array.isArray(posReasonPool) ? posReasonPool : [])
              : (Array.isArray(neuReasonPool) ? neuReasonPool : []);
            const conciseCatPool = rotatePool(
              baseCatPool.map(stripPeriod).filter(r => r.length >= 2 && r.length <= 18),
              mixHash(respondentSeed, colIdx, 37)
            );
            const longerCatPool = rotatePool(
              baseCatPool.map(stripPeriod).filter(r => r.length > 18),
              mixHash(respondentSeed, colIdx, 43)
            );

            const convPool = rotatePool(
              (isPositive
                ? (colHasExp ? (convPosExpPool || []) : (convPosNonExpPool || []))
                : (colHasExp ? (convNeuExpPool || []) : (convNeuNonExpPool || []))
              ).map(stripPeriod).filter(Boolean),
              mixHash(respondentSeed, colIdx, 53)
            );

            const cleanFb = stripPeriod(fallbackReason);
            const safeFallbackReason = (!colHasExp && hasFirstHandUsageClaim(cleanFb))
              ? (isPositive ? '믿음이 간다' : '잘 모른다')
              : (colHasExp && isOnlyForNonUser(cleanFb) ? '무난해서' : (cleanFb || '무난해서'));

            const rollR = mixHash(respondentSeed, colIdx, 89) % 100;
            let orderedReasons = [];
            if (isPositive) {
              // 긍정·신뢰(4~5점): 브랜드 고유 긍정·신뢰 뉘앙스(~55%) + 업종 고유 특징(~27%) + 범용 신뢰 구어체(~18%) 자연 배합
              if (rollR < 55 && matchedBrandReasons.length > 0) {
                orderedReasons = [...matchedBrandReasons, ...conciseCatPool, ...convPool, ...longerCatPool];
              } else if (rollR < 82) {
                orderedReasons = [...conciseCatPool, ...matchedBrandReasons, ...convPool, ...longerCatPool];
              } else {
                orderedReasons = [...convPool, ...matchedBrandReasons, ...conciseCatPool, ...longerCatPool];
              }
            } else {
              if (rollR < 22 && matchedBrandReasons.length > 0) {
                orderedReasons = [...matchedBrandReasons, ...convPool, ...conciseCatPool, ...longerCatPool];
              } else if (rollR < 80) {
                orderedReasons = [...convPool, ...conciseCatPool, ...matchedBrandReasons, ...longerCatPool];
              } else {
                orderedReasons = [...conciseCatPool, ...convPool, ...matchedBrandReasons, ...longerCatPool];
              }
            }

            const rawCandidates = Array.from(new Set(
              [...orderedReasons, safeFallbackReason].map(stripPeriod).filter(Boolean)
            ));
            const expFiltered = rawCandidates.filter((r) => {
              if (!colHasExp && hasFirstHandUsageClaim(r)) return false;
              if (colHasExp && isOnlyForNonUser(r)) return false;
              return true;
            });
            const candidates = expFiltered.length > 0
              ? expFiltered
              : (isPositive
                  ? ['믿음이 간다', '인지도가 높아서', '평이 좋아서']
                  : (colHasExp
                      ? ['무난해서', '보통이다', '평범해서']
                      : ['잘 모른다', '생소하다', '들어만 봤다']));

            const isFreshBothRsn = (r) => {
              const st = reasonStemOf(r);
              return !usedMatrixReasons.has(r) &&
                !priorUsedRsnSet.has(r) &&
                !hasCoreTokenConflict(r, colIdx) &&
                (!st || (!hasMatrixReasonOverlap(st) && !priorUsedRsnStemSet.has(st)));
            };
            const isFreshRsnStem = (r) => {
              const st = reasonStemOf(r);
              return !usedMatrixReasons.has(r) &&
                !hasCoreTokenConflict(r, colIdx) &&
                (!st || !hasMatrixReasonOverlap(st));
            };
            const chosen = stripPeriod(
              candidates.find(r => isFreshBothRsn(r) && !usedMatrixReasonTones.has(toneOf(r))) ||
              candidates.find(r => isFreshBothRsn(r)) ||
              candidates.find(r => !priorUsedRsnSet.has(r) && isFreshRsnStem(r) && !usedMatrixReasonTones.has(toneOf(r))) ||
              candidates.find(r => isFreshRsnStem(r) && !usedMatrixReasonTones.has(toneOf(r))) ||
              candidates.find(r => isFreshRsnStem(r)) ||
              candidates.find(r => !usedMatrixReasons.has(r) && (!reasonStemOf(r) || !hasMatrixReasonOverlap(reasonStemOf(r)))) ||
              candidates.find(r => !usedMatrixReasons.has(r)) ||
              candidates[0] ||
              safeFallbackReason
            );

            usedMatrixReasons.add(chosen);
            const rSt = reasonStemOf(chosen);
            if (rSt) usedMatrixReasonStems.add(rSt);
            usedMatrixReasonTones.add(toneOf(chosen));
            registerCoreTokens(chosen, colIdx);
            if (!colHasExp && UNFAMILIAR_REASON_RE.test(chosen)) {
              isUnfamiliarCol[colIdx] = true;
            }
            assignedReasonByCol[colIdx] = chosen;
            return chosen;
          };

          // =========================================================================
          // [Phase 2] 본문 1)~13) / 6-1~6-3 평가 행 정밀 기입 (동적 언하이드 행 2회 패스 지원)
          // =========================================================================
          const fillBodyRowsPass = (isRetryPass = false) => {
            for (const tb of tables) {
              const trs = Array.from(tb.querySelectorAll('tbody tr')).filter(tr => tr.offsetParent !== null);
              for (const tr of trs) {
                if (isHeaderBrandRow(tr)) {
                  if (!isRetryPass && colBrandNames.length === 0) {
                    const cells = Array.from(tr.querySelectorAll(':scope > td, :scope > th'));
                    cells.forEach((td, cIdx) => {
                      const hdrInp = td.querySelector('input:not([type="hidden"]):not([type="radio"]):not([type="checkbox"])');
                      const hdrSel = td.querySelector('select');
                      const bv = (hdrSel ? (hdrSel.options[hdrSel.selectedIndex]?.text || '') : (hdrInp?.value || td.innerText || '')).replace(/\s+/g, ' ').trim();
                      if (!hdrInp && !hdrSel && cells.length >= 2 && cIdx === 0 && !isValidHeaderBrandLabel(bv, 0)) return;
                      if (isValidHeaderBrandLabel(bv, hdrInp || hdrSel ? 1 : cIdx) && !colBrandNames.includes(bv) && colBrandNames.length < 6) {
                        colBrandNames.push(bv);
                      }
                    });
                  }
                  continue;
                }

                const dataCells = Array.from(tr.querySelectorAll('td, th')).filter(cell => {
                  if (cell.offsetParent === null) return false;
                  return Boolean(
                    cell.querySelector(
                      'select:not(:disabled), textarea:not(:disabled):not([readonly]), input[type="radio"]:not(:disabled), input[type="checkbox"]:not(:disabled), input[type="number"]:not(:disabled):not([readonly]), input[type="text"]:not(:disabled):not([readonly]), input:not([type]):not(:disabled):not([readonly])'
                    )
                  );
                });
                if (dataCells.length === 0) continue;

                const firstCell = tr.querySelector('th, td');
                const rowTitle = ((firstCell && !dataCells.includes(firstCell) ? firstCell.innerText : tr.innerText) || '')
                  .replace(/\s+/g, ' ')
                  .trim();
                if (!rowTitle || /^평가항목(\s+[1-6])*$/.test(rowTitle)) continue;

                if (!isRetryPass) processedRows++;
                const isOverallSatRow = /전반적으로\s*만족|전반적\s*만족/.test(rowTitle);
                const isRecScoreRow6 = /(^|\s)6\s*\)\s*다른\s*사람에게|추천할\s*의향/.test(rowTitle);
                const isReasonWordRow = /\b6-1\s*\)|점수를\s*주신\s*이유|이유는\s*무엇/.test(rowTitle);
                const isRecExpRow = /\b6-2\s*\)|추천하거나.*추천\s*받은/.test(rowTitle);
                const isAiExpRow = /\b6-3\s*\)|생성형\s*AI/.test(rowTitle);
                const isAttitudeRow11 = /(^|\s)11\s*\)|평소.*생각|선호\s*태도|편익.*동의/.test(rowTitle);
                const isImageWordRow = /(^|\s)12\s*\)|(^|\s)6\s*\)\s*떠오르는|떠오르는\s*이미지|형용사|단어|연상|생각나는\s*이미지/.test(rowTitle);
                const isExpRow = /(^|\s)13\s*\)|이용\/구입해\s*보신|구입해\s*보신|이용해\s*보신|방문해\s*보신|후원을?\s*하신|후원\/이용해\s*본|진료/.test(rowTitle);
                const isNegativeRow = /전환|이탈|불만|피해|부작용|중단/.test(rowTitle);

                dataCells.forEach((td, cIdx) => {
                  const plan = getEffectivePlanForCol(cIdx);
                  if (!plan) return;
                  const isPrimaryBrandCol = (detectedFirstBrandColIdx >= 0 ? cIdx === detectedFirstBrandColIdx : cIdx === 0);
                  const safeCol = Math.min(cIdx, enteredScoresByCol.length - 1);
                  const colBucket = enteredScoresByCol[safeCol];

                  // 1) <select> 드롭다운 셀 (11번 평소 태도 등 — 점수 4~5점인데 '좋은지 나쁜지 모르는 브랜드' 선택 원천 차단!)
                  const sel = td.querySelector('select:not(:disabled)');
                  if (sel && (sel.offsetParent !== null || td.offsetParent !== null)) {
                    const curOptTxt = (sel.options[sel.selectedIndex]?.text || '').trim();
                    if (isRetryPass && sel.value && !isPlaceholderOptText(curOptTxt)) return;
                    const validOpts = Array.from(sel.options).filter(o => o.value !== '' && !isPlaceholderOptText(o.text));
                    if (validOpts.length > 0) {
                      let choiceIdx = plan.attitudeChoice - 1;
                      const dynAvg = colBucket.length > 0
                        ? Math.round(colBucket.reduce((a, b) => a + b, 0) / colBucket.length)
                        : (plan.overallSatisfaction || 4);
                      const maxColScore = colBucket.length > 0 ? Math.max(...colBucket) : dynAvg;
                      const recColScore = colBucket.length >= 6 ? colBucket[5] : dynAvg;
                      const unknownOptIdx = validOpts.findIndex(o => /좋은지\s*나쁜지\s*모르는/.test(o.text || ''));
                      const okayOptIdx = validOpts.findIndex(o => /괜찮은\s*브랜드|적은\s*없지만\s*앞으로/.test(o.text || ''));

                      if (!plan.hasPurchaseExp) {
                        // 미이용자('아니오'): 절대 4·5번(흔히 구입 / 가장 선호) 금지 + 4~5점을 준 열에서 '좋은지 나쁜지 모르는 브랜드' 선택 원천 차단!
                        choiceIdx = Math.min(2, Math.max(1, choiceIdx));
                        if (maxColScore >= 4 || recColScore >= 4 || dynAvg >= 4) {
                          choiceIdx = okayOptIdx >= 0 ? okayOptIdx : 2;
                        } else if (unknownOptIdx >= 0 && maxColScore <= 3 && recColScore <= 3) {
                          choiceIdx = unknownOptIdx;
                        }
                      } else if (isPrimaryBrandCol) {
                        if (dynAvg >= 4 && choiceIdx < 3) choiceIdx = 3;
                        else if (dynAvg <= 3 && choiceIdx >= 3) choiceIdx = 2;
                      } else {
                        // 보조 이용 열: 3번(괜찮은)·4번(흔히 구입)·5번(선호하는) 자연 분산 허용
                        if (dynAvg >= 4 && choiceIdx < 2) choiceIdx = 2;
                        else if (dynAvg <= 3 && choiceIdx >= 3) choiceIdx = 2;
                      }
                      // 보조열 분산 보정 시에도 4~5점을 준 열은 절대 '좋은지 나쁜지 모르는 브랜드'(unknownOptIdx)로 내리지 않음!
                      if (!isPrimaryBrandCol && cIdx >= 2 && chosenAttitudeIdxByCol.slice(0, cIdx).length >= 2 && chosenAttitudeIdxByCol.slice(0, cIdx).every(v => v === choiceIdx)) {
                        if (!plan.hasPurchaseExp) {
                          if (maxColScore <= 3 && recColScore <= 3 && unknownOptIdx >= 0) {
                            choiceIdx = choiceIdx === okayOptIdx ? unknownOptIdx : (okayOptIdx >= 0 ? okayOptIdx : 2);
                          }
                        } else {
                          choiceIdx = choiceIdx === 3 ? (dynAvg >= 5 ? 4 : 2) : 3;
                        }
                      }
                      chosenAttitudeIdxByCol[cIdx] = choiceIdx;
                      const targetOpt = validOpts[Math.max(0, Math.min(validOpts.length - 1, choiceIdx))] || validOpts[0];
                      if (setSelectVal(sel, targetOpt.value)) filledSel++;
                    }
                    return;
                  }

                  // 2) 텍스트 / 숫자 입력 셀 (점수 평가, 6-1 추천사유 단답형, 10 전반적만족도, 11 태도, 12 연상이미지)
                  const txtInp = Array.from(
                    td.querySelectorAll('textarea, input[type="number"], input[type="text"], input:not([type])')
                  ).find(inp => (inp.offsetParent !== null || td.offsetParent !== null) && !inp.disabled && !inp.readOnly && !['radio', 'checkbox', 'hidden', 'button', 'submit'].includes(inp.type));

                  if (txtInp) {
                    if (isRetryPass && String(txtInp.value || '').trim() !== '') return;
                    uncheckSkipCheckboxesInCell(td);
                    if (isReasonWordRow) {
                      const prevRecScore = lastScoreByCol[safeCol] || 4;
                      const isPos = prevRecScore >= 4;
                      const reasonText = pickColReasonText(safeCol, isPos, isPos ? plan.posReason : plan.neuReason, Boolean(plan.hasPurchaseExp));
                      if (triggerInput(txtInp, reasonText)) filledTxt++;
                    } else if (isImageWordRow) {
                      const adjText = pickColBrandAdjective(safeCol, plan.adjective, Boolean(plan.hasPurchaseExp));
                      if (triggerInput(txtInp, adjText)) filledTxt++;
                    } else if (isAttitudeRow11 && !plan.hasPurchaseExp) {
                      const cappedAtt = Math.min(3, Math.max(1, Number(plan.attitudeChoice || 2)));
                      if (triggerInput(txtInp, cappedAtt)) filledTxt++;
                    } else if (isOverallSatRow) {
                      let avgScore = colBucket.length > 0
                        ? Math.max(3, Math.min(5, Math.round(colBucket.reduce((a, b) => a + b, 0) / colBucket.length)))
                        : plan.overallSatisfaction;
                      if (isUnfamiliarCol[safeCol] && avgScore > 4) avgScore = 3;
                      if (triggerInput(txtInp, avgScore)) filledTxt++;
                    } else {
                      const sIdx = colBucket.length;
                      const isPersonalLikeRow8 = /좋아하는\s*브랜드/.test(rowTitle);
                      let scoreVal = plan.extendedScores[sIdx % plan.extendedScores.length];
                      if (isRecScoreRow6 && isPrimaryBrandCol && plan.hasPurchaseExp && scoreVal < 4) {
                        scoreVal = 4;
                      }
                      if (isUnfamiliarCol[safeCol]) {
                        scoreVal = isPersonalLikeRow8 ? 3 : Math.min(4, scoreVal);
                      }
                      if (sIdx >= 2 && colBucket.every(v => v === scoreVal)) {
                        scoreVal = isUnfamiliarCol[safeCol] ? (scoreVal === 3 ? 4 : 3) : (scoreVal === 4 ? 5 : 4);
                      }
                      colBucket.push(scoreVal);
                      lastScoreByCol[safeCol] = scoreVal;
                      if (triggerInput(txtInp, scoreVal)) filledTxt++;
                    }
                    return;
                  }

                  // 3) 라디오 버튼 셀 (6-2 추천경험 4지선다 / 6-3 AI검색 예·아니오 / 11번 태도 5지선다 / 13번 이용·후원경험 예·아니오 / 5점척도)
                  const cellRadios = Array.from(td.querySelectorAll('input[type="radio"]')).filter(r => !r.disabled);
                  if (cellRadios.length > 0) {
                    const byName = new Map();
                    cellRadios.forEach(r => {
                      const k = r.name || '__cell_radio__';
                      if (!byName.has(k)) byName.set(k, []);
                      byName.get(k).push(r);
                    });

                    for (const [rName, grp] of byName.entries()) {
                      if (isRetryPass && grp.some(r => r.checked)) continue;
                      if (grp.length >= 5) {
                        const sIdx = colBucket.length;
                        const isPersonalLikeRow8 = /좋아하는\s*브랜드/.test(rowTitle);
                        let scoreVal;
                        if (isAttitudeRow11) {
                          scoreVal = !plan.hasPurchaseExp
                            ? Math.min(3, Math.max(1, Number(plan.attitudeChoice || 2)))
                            : Math.min(5, Math.max(3, Number(plan.attitudeChoice || 4)));
                        } else if (isOverallSatRow) {
                          scoreVal = colBucket.length > 0
                            ? Math.max(3, Math.min(5, Math.round(colBucket.reduce((a, b) => a + b, 0) / colBucket.length)))
                            : plan.overallSatisfaction;
                          if (isUnfamiliarCol[safeCol] && scoreVal > 4) scoreVal = 3;
                        } else {
                          scoreVal = plan.extendedScores[sIdx % plan.extendedScores.length];
                          if (isRecScoreRow6 && isPrimaryBrandCol && plan.hasPurchaseExp && scoreVal < 4) {
                            scoreVal = 4;
                          }
                          if (isUnfamiliarCol[safeCol]) {
                            scoreVal = isPersonalLikeRow8 ? 3 : Math.min(4, scoreVal);
                          }
                          if (sIdx >= 2 && colBucket.every(v => v === scoreVal)) {
                            scoreVal = isUnfamiliarCol[safeCol] ? (scoreVal === 3 ? 4 : 3) : (scoreVal === 4 ? 5 : 4);
                          }
                          colBucket.push(scoreVal);
                          lastScoreByCol[safeCol] = scoreVal;
                        }
                        const pickR = grp.find(r => String(r.value) === String(scoreVal) || String(r.getAttribute('akey') || '') === String(scoreVal)) || grp[Math.min(grp.length - 1, scoreVal - 1)];
                        if (setRadioChecked(pickR)) filledRad++;
                      } else if (isRecExpRow || /_REC\d+$/i.test(rName) || grp.length === 4) {
                        const usePositiveRec = plan.hasPurchaseExp && (lastScoreByCol[safeCol] || 4) >= 4;
                        const targetIdx = usePositiveRec ? plan.rec27PosIdx : plan.rec27NonUseIdx;
                        const pickR = grp[Math.max(0, Math.min(grp.length - 1, targetIdx))] || grp[grp.length - 1];
                        if (setRadioChecked(pickR)) filledRad++;
                      } else if (isAiExpRow || /_AI\d+$/i.test(rName)) {
                        const wantLabel = plan.aiSearchedCol ? /^(예|있다|있음)$/ : /^(아니오|아니요|없다|없음)$/;
                        const byLb = grp.find(r => wantLabel.test((r.closest('label, span, div')?.innerText || (r.id ? document.querySelector(`label[for="${CSS.escape(r.id)}"]`)?.innerText : '') || '').trim()));
                        const fallbackR = plan.aiSearchedCol ? grp[0] : grp[grp.length - 1];
                        if (setRadioChecked(byLb || fallbackR)) filledRad++;
                      } else {
                        const wantPositive = isNegativeRow ? false : (isExpRow ? plan.hasPurchaseExp : plan.hasPurchaseExp);
                        const wantLabel = wantPositive ? /^(예|있다|있음|그렇다)$/ : /^(아니오|아니요|없다|없음|아니다)$/;
                        const byLb = grp.find(r => {
                          const lbTxt = (r.closest('label, span, div')?.innerText || (r.id ? document.querySelector(`label[for="${CSS.escape(r.id)}"]`)?.innerText : '') || '').trim();
                          return wantLabel.test(lbTxt);
                        });
                        const fallbackR = wantPositive ? grp[0] : grp[grp.length - 1];
                        if (setRadioChecked(byLb || fallbackR)) {
                          filledRad++;
                          if (isExpRow) colActualHasExp[safeCol] = wantPositive;
                        }
                      }
                    }
                    return;
                  }

                  // 4) 단독 체크박스 셀
                  const cellCbs = Array.from(td.querySelectorAll('input[type="checkbox"]'))
                    .filter(cb => !cb.disabled && (cb.offsetParent !== null || td.offsetParent !== null));
                  if (cellCbs.length > 0 && !cellCbs.some(cb => cb.checked)) {
                    const validCb = cellCbs.find(cb => !/없음|모름|기타/.test((cb.closest('label, span, div')?.innerText || '').trim())) || cellCbs[0];
                    if (validCb && !validCb.checked) {
                      validCb.click();
                      validCb.checked = true;
                      if (typeof window.$ !== 'undefined') window.$(validCb).prop('checked', true).trigger('change');
                    }
                  }
                });
              }
            }
          };

          fillBodyRowsPass(false);
          await waitMs(160);
          tables = findMatrixTables();
          fillBodyRowsPass(true);

          // [Phase 3] 테이블 외부 또는 누락된 필수 컨트롤 최종 스윕 (헤더 드롭다운 중복 방지 유지!)
          document.querySelectorAll('select:not(:disabled)').forEach((sel, idx) => {
            if (sel.offsetParent === null && sel.closest('th, td, div')?.offsetParent === null) return;
            const curTxt = (sel.options[sel.selectedIndex]?.text || '').trim();
            if (sel.value && curTxt && !isPlaceholderOptText(curTxt)) return;

            const inHeader = isHeaderBrandRow(sel.closest('tr'));
            const validOpts = Array.from(sel.options).filter(o => o.value !== '' && !isPlaceholderOptText(o.text) && !/(^|\s)기타(\s|$)|모름/.test(o.text));
            if (validOpts.length === 0) return;

            let targetOpt = null;
            if (inHeader) {
              targetOpt = validOpts.find(o => !usedHeaderVals.has(String(o.value)) && !usedHeaderNorms.has(normKey(o.text))) || validOpts[0];
              if (targetOpt) {
                usedHeaderVals.add(String(targetOpt.value));
                const nk = normKey(targetOpt.text);
                if (nk) usedHeaderNorms.add(nk);
              }
            } else {
              const plan = getEffectivePlanForCol(idx % plans.length);
              const safeIdx = plan.hasPurchaseExp ? (plan.attitudeChoice - 1) : Math.min(2, plan.attitudeChoice - 1);
              targetOpt = validOpts[Math.max(0, Math.min(validOpts.length - 1, safeIdx))] || validOpts[0];
            }
            if (targetOpt && setSelectVal(sel, targetOpt.value)) {
              filledSel++;
            }
          });

          const allVisibleRadios = Array.from(document.querySelectorAll('input[type="radio"]:not(:disabled)'))
            .filter(r => r.offsetParent !== null || r.closest('td, div, label')?.offsetParent !== null);
          const globalRadioGroups = new Map();
          allVisibleRadios.forEach(r => {
            if (!r.name) return;
            if (!globalRadioGroups.has(r.name)) globalRadioGroups.set(r.name, []);
            globalRadioGroups.get(r.name).push(r);
          });
          let gIdx = 0;
          for (const grp of globalRadioGroups.values()) {
            if (!grp.some(r => r.checked) && grp.length > 0) {
              const plan = getEffectivePlanForCol(gIdx % plans.length);
              const pick = grp.length >= 5
                ? (grp[Math.min(grp.length - 1, (plan.overallSatisfaction || 4) - 1)] || grp[0])
                : (plan.hasPurchaseExp ? grp[0] : grp[grp.length - 1]);
              if (setRadioChecked(pick)) filledRad++;
            }
            gIdx++;
          }

          const usedFallbackWords = new Set(usedMatrixAdjs);
          document.querySelectorAll('textarea, input[type="number"], input[type="text"], input:not([type])').forEach((inp, idx) => {
            if (inp.offsetParent === null || inp.disabled || inp.readOnly) return;
            if (['radio', 'checkbox', 'hidden', 'button', 'submit', 'reset', 'file'].includes(inp.type)) return;
            if (inp.classList.contains('input-etc') || /etc/i.test(inp.name || '') || /기타/.test((inp.closest('label, li, span')?.innerText || ''))) return;
            if (String(inp.value || '').trim() !== '') return;
            const trTxt = (inp.closest('tr, div')?.innerText || '').trim();
            const colGuess = idx % plans.length;
            const plan = getEffectivePlanForCol(colGuess);
            let val = /6-1|이유/.test(trTxt)
              ? pickColReasonText(colGuess, Boolean(plan.hasPurchaseExp), plan.hasPurchaseExp ? plan.posReason : plan.neuReason, Boolean(plan.hasPurchaseExp))
              : (/이미지|형용사|단어/.test(trTxt) ? pickColBrandAdjective(colGuess, plan.adjective, Boolean(plan.hasPurchaseExp)) : plan.overallSatisfaction);
            if (typeof val === 'string' && usedFallbackWords.has(val) && !/이미지|형용사|단어/.test(trTxt)) {
              val = `${val} 느낌`;
            }
            if (typeof val === 'string') usedFallbackWords.add(val);
            if (triggerInput(inp, val)) filledTxt++;
          });

          const emptyControls = Array.from(document.querySelectorAll('input:not([type="hidden"]):not(:disabled):not([readonly]), select:not(:disabled), textarea:not(:disabled)'))
            .filter(el => {
              if (el.offsetParent === null && el.closest('td, th, label')?.offsetParent === null) return false;
              if (el.classList.contains('input-etc') || /etc/i.test(el.name || '')) return false;
              if (el.type === 'radio') return !globalRadioGroups.get(el.name)?.some(x => x.checked);
              if (el.type === 'checkbox') return false;
              if (el.tagName === 'SELECT') {
                const t = (el.options[el.selectedIndex]?.text || '').trim();
                return !el.value || isPlaceholderOptText(t);
              }
              return String(el.value || '').trim() === '';
            })
            .slice(0, 5)
            .map(el => `${el.tagName}[name=${el.name || el.id || '-'}]`);

          return {
            ok: true,
            filledHeaderSel,
            colBrandNames,
            detectedFirstBrandColIdx,
            matchedFirstBrandLabel,
            colActualHasExp,
            pickedAdjectives: assignedAdjByCol.filter(Boolean),
            pickedReasons: assignedReasonByCol.filter(Boolean),
            rowCount: processedRows,
            filledTxt,
            filledSel,
            filledRad,
            emptyControls
          };
        }, {
          plans: colPlans,
          primaryPlan: primaryFirstBrandPlan,
          hasCategoryPurchaseExp: catState.purchaseExp !== '없음',
          firstBrand: firstRecalledTarget,
          firstSpokenBrand: catState.firstRecalledSpoken || '',
          firstAkey: catState.firstRecalledAkey || '',
          respondentSeed: hashSeed(`${seq}_${uid}_${catState.categoryName || ''}`),
          preferredBrands: preferredHeaderBrands,
          officialBrands: knownOfficialBrands,
          brandAdjectivesMap: brandAdjectiveLookup,
          brandReasonsMap: brandReasonsLookup,
          categoryAdjs: uniqueAdjs,
          posReasonPool: uniquePosReasons,
          neuReasonPool: uniqueNeuReasons,
          convTrustAdjPool: convTrustAdjs,
          convNonUserAdjPool: convNonUserAdjs,
          catCrispPosPool: catCrispPosAdjs,
          catCrispNeuPool: catCrispNeuAdjs,
          convPosExpPool: convPosExpReasons,
          convPosNonExpPool: convPosNonExpReasons,
          convNeuNonExpPool: convNeuNonExpReasons,
          convNeuExpPool: convNeuExpReasons,
          priorUsedAdjs: Array.from(respondentUsedAdjectives),
          priorUsedStems: Array.from(respondentUsedAdjectiveStems),
          priorUsedReasons: Array.from(respondentUsedReasons),
          priorUsedReasonStems: Array.from(respondentUsedReasonStems)
        });

        for (const usedAdj of (matrixApplied.pickedAdjectives || [])) {
          if (usedAdj) {
            respondentUsedAdjectives.add(usedAdj);
            const st = extractKbpiAdjectiveStem(usedAdj);
            if (st) respondentUsedAdjectiveStems.add(st);
          }
        }
        for (const usedRsn of (matrixApplied.pickedReasons || [])) {
          if (usedRsn) {
            respondentUsedReasons.add(usedRsn);
            const rSt = extractKbpiReasonStem(usedRsn);
            if (rSt) respondentUsedReasonStems.add(rSt);
          }
        }

        if (categoryConfigs[catState.slotIndex] && Array.isArray(matrixApplied.pickedAdjectives) && matrixApplied.pickedAdjectives.length > 0) {
          const fallbackBrands = [...(catState.unaidedBrands || []), ...(catState.q2CheckedBrands || [])];
          categoryConfigs[catState.slotIndex].q3Adjectives = matrixApplied.pickedAdjectives;
          if (Array.isArray(matrixApplied.pickedReasons) && matrixApplied.pickedReasons.length > 0) {
            categoryConfigs[catState.slotIndex].q3Reasons = matrixApplied.pickedReasons;
          }
          categoryConfigs[catState.slotIndex].q3Cols = matrixApplied.pickedAdjectives.map((adj, cIdx) => ({
            col: cIdx + 1,
            brand: matrixApplied.colBrandNames?.[cIdx] || fallbackBrands[cIdx] || '',
            adjective: adj,
            ...(matrixApplied.pickedReasons?.[cIdx] ? { reason: matrixApplied.pickedReasons[cIdx] } : {})
          }));
        }

        // [핵심 절대 규칙] 문항 4(최근구입) · 문항 5(향후선호) 브랜드는 다른 열 브랜드(colBrandNames[0])로 절대 덮어쓰지 않고
        // 무조건 문항 1-1 '최초상기 브랜드(firstRecalledBrand)'를 100% 유지!
        if (catState.purchaseExp === '있음') {
          const lockedFirst = catState.firstRecalledBrand || matrixApplied.matchedFirstBrandLabel || catState.unaidedBrands?.[0] || catState.q4SelectedBrand;
          if (lockedFirst) {
            catState.q4SelectedBrand = lockedFirst;
            if (!catState.q4SelectedAkey) {
              catState.q4SelectedAkey = typeof catState.lookupBrandAkey === 'function'
                ? catState.lookupBrandAkey(lockedFirst)
                : resolveOfficialBrandAkey(catState.industryKey, catState.categoryName, lockedFirst);
            }
            if (categoryConfigs[catState.slotIndex]) {
              categoryConfigs[catState.slotIndex].topBrand = lockedFirst;
            }
          }
        }

        emitLog(
          `[${catState.categoryName} - 문항 3] 평가 완료 (${matrixApplied.filledHeaderSel ? `평가항목브랜드선택=${matrixApplied.filledHeaderSel}열([${(matrixApplied.colBrandNames || []).join(', ')}]), ` : ''}${matrixApplied.pickedAdjectives?.length ? `이미지=[${matrixApplied.pickedAdjectives.join(', ')}], ` : ''}최초상기열=${matrixApplied.detectedFirstBrandColIdx >= 0 ? `${matrixApplied.detectedFirstBrandColIdx + 1}열` : '보호모드'}, 행=${matrixApplied.rowCount}, 입력=${matrixApplied.filledTxt}, 선택=${matrixApplied.filledSel}, 라디오=${matrixApplied.filledRad}${matrixApplied.emptyControls?.length ? `, 미입력=${matrixApplied.emptyControls.join(',')}` : ''})`,
          'info',
          'Q3'
        );

        await surveyPage.waitForTimeout(600);
        await clickNextButton(activeTarget);
        continue;
      }

      // [문항 4] 가장 최근에 구입/이용한 브랜드 (GetData ControlsV2 스킨·분류이동 라디오·비활성 보기 완벽 대응)
      if (info.screenType === 'Q4_RECENT_BRAND') {
        const catState = await getOrInitCategoryState(info.categoryName, info.industryKey, activeTarget);

        if (stopAtStep === 'Q4') {
          emitLog(
            `🛑 [파일럿 문항 4 안전 정지] #${seq} ${respondentName} — "${catState.categoryName}" 품목의 문항 4 화면에 도달하여 설정된 정지 옵션에 따라 대기합니다.`,
            'info',
            'Q4_WAIT'
          );
          return {
            success: true,
            safetyStopped: true,
            stoppedAt: 'Q4',
            statusLabel: '문항4 대기(파일럿)',
            quotaStatus: 'q4_wait',
            progress: info.progressPct ? `${info.progressPct}%` : '4%',
            categoryConfigs,
            gps,
            surveyDistrict,
            surveyDong
          };
        }

        const firstTargetBrand = catState.firstRecalledBrand || catState.unaidedBrands?.[0] || catState.q4SelectedBrand || '';
        const firstTargetSpoken = catState.firstRecalledSpoken || formatKbpiSpokenUnaidedBrand(firstTargetBrand, catState.categoryName) || firstTargetBrand;
        const firstTargetAkey = catState.firstRecalledAkey || catState.q4SelectedAkey || (
          typeof catState.lookupBrandAkey === 'function'
            ? catState.lookupBrandAkey(firstTargetBrand)
            : resolveOfficialBrandAkey(catState.industryKey, catState.categoryName, firstTargetBrand)
        );

        const pickedQ4 = await activeTarget.evaluate(({ targetBrand, spokenTargetBrand, targetAkey, isNone, forceClick }) => {
          const normKey = (s) => String(s || '')
            .replace(/브랜드$/g, '')
            .replace(/[\s()[\]{}·•,./'"`’‘“”_-]+/g, '')
            .toLowerCase()
            .trim();
          const visQBox = Array.from(document.querySelectorAll('[question-name^="KBPI_Q4--"]')).find(el => el.offsetParent !== null) || document;

          const getRadioMeta = (r) => {
            const directLabel = r.closest('label');
            const forLabel = r.id ? document.querySelector(`label[for="${CSS.escape(r.id)}"]`) : null;
            const unitBox = r.closest('.answer-unit-box, .s-radio, li, tr');
            const isVis = r.offsetParent !== null ||
              directLabel?.offsetParent !== null ||
              forLabel?.offsetParent !== null ||
              unitBox?.offsetParent !== null;
            const isDis = Boolean(
              r.disabled ||
              r.getAttribute('aria-disabled') === 'true' ||
              directLabel?.classList.contains('disabled') ||
              forLabel?.classList.contains('disabled') ||
              unitBox?.classList.contains('disabled')
            );
            const spanTxt = (directLabel?.querySelector('.radio-value')?.innerText || forLabel?.querySelector('.radio-value')?.innerText || '').trim();
            const rawTxt = spanTxt || (forLabel?.innerText || directLabel?.innerText || unitBox?.innerText || '').replace(/\s+/g, ' ').trim();
            const akey = String(r.getAttribute('akey') || r.value || '').trim();
            const isNoneOpt = akey === '99' || akey === '999' || /^(없음|해당\s*없음|구입.*없음|이용.*없음)$/.test(rawTxt);
            return { r, directLabel, forLabel, unitBox, isVis, isDis, label: rawTxt, norm: normKey(rawTxt), akey, isNoneOpt };
          };

          const allCandidates = Array.from(visQBox.querySelectorAll('input[type="radio"]'))
            .map(getRadioMeta)
            .filter(m => m.isVis && !m.isDis);

          if (allCandidates.length === 0) {
            return { ok: false, label: '', akey: '' };
          }

          const targetNorm = normKey(targetBrand);
          let chosen = null;

          if (isNone) {
            chosen = allCandidates.find(m => m.isNoneOpt || m.label.includes('없음')) || allCandidates[allCandidates.length - 1];
          } else {
            const brandCandidates = allCandidates.filter(m => !m.isNoneOpt);
            if (brandCandidates.length > 0) {
              chosen =
                (targetAkey && brandCandidates.find(m => m.akey === String(targetAkey))) ||
                (targetBrand && brandCandidates.find(m => m.label === targetBrand)) ||
                (targetNorm && brandCandidates.find(m => m.norm && m.norm === targetNorm)) ||
                (targetBrand && brandCandidates.find(m => m.label && !/^ETC/i.test(m.akey) && (m.label.includes(targetBrand) || targetBrand.includes(m.label)))) ||
                (targetNorm && brandCandidates.find(m => m.norm && !/^ETC/i.test(m.akey) && (m.norm.includes(targetNorm) || targetNorm.includes(m.norm)))) ||
                brandCandidates.find(m => /^ETC1$/i.test(m.akey)) ||
                brandCandidates.find(m => !/^ETC/i.test(m.akey)) ||
                brandCandidates[0];
            } else {
              chosen = allCandidates[0];
            }
          }

          if (chosen) {
            const visLabel = (chosen.forLabel?.offsetParent !== null ? chosen.forLabel : null) ||
              (chosen.directLabel?.offsetParent !== null ? chosen.directLabel : null);
            if (!chosen.r.checked || forceClick) {
              if (visLabel) visLabel.click();
              if (!chosen.r.checked) chosen.r.click();
            }
            chosen.r.checked = true;
            chosen.r.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') {
              window.$(chosen.r).prop('checked', true).trigger('change');
            }
            const etcInp = chosen.unitBox?.querySelector('input.input-etc') ||
              chosen.directLabel?.querySelector('input.input-etc') ||
              chosen.forLabel?.querySelector('input.input-etc') ||
              (/^ETC/i.test(chosen.akey) ? visQBox.querySelector('input.input-etc:not(:disabled)') : null);
            if (etcInp && !etcInp.disabled) {
              const fillBrand = String(spokenTargetBrand || targetBrand || chosen.label || '').replace(/^\d{1,2}\s*[.)]\s+/, '').replace(/^기타.*$/, '').trim() || '주요 브랜드';
              etcInp.focus();
              etcInp.value = fillBrand;
              etcInp.dispatchEvent(new Event('input', { bubbles: true }));
              etcInp.dispatchEvent(new Event('change', { bubbles: true }));
              etcInp.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
              if (typeof window.$ !== 'undefined') {
                window.$(etcInp).val(fillBrand).trigger('input').trigger('change').trigger('keyup');
              }
              etcInp.blur();
            }
            return {
              ok: true,
              label: chosen.label || targetBrand || '',
              akey: chosen.akey,
              isNoneOpt: chosen.isNoneOpt
            };
          }
          return { ok: false, label: '', akey: '' };
        }, {
          targetBrand: firstTargetBrand,
          spokenTargetBrand: firstTargetSpoken,
          targetAkey: firstTargetAkey,
          isNone: catState.purchaseExp === '없음',
          forceClick: sameScreenStuckCount > 0
        });

        if (pickedQ4?.ok) {
          const finalQ4Label = pickedQ4.isNoneOpt ? '없음' : (pickedQ4.label || firstTargetBrand);
          if (finalQ4Label) catState.q4SelectedBrand = finalQ4Label;
          catState.q4SelectedAkey = pickedQ4.akey || firstTargetAkey || '';
          if (pickedQ4.isNoneOpt) {
            catState.purchaseExp = '없음';
          }
          if (categoryConfigs[catState.slotIndex]) {
            categoryConfigs[catState.slotIndex].topBrand = finalQ4Label;
          }
        }
        emitLog(`[${catState.categoryName} - 문항 4] 최근 구입/이용 브랜드(최초상기 고정) = "${pickedQ4?.label || catState.q4SelectedBrand}" (akey=${pickedQ4?.akey || '-'})`, 'info', 'Q4');

        await surveyPage.waitForTimeout(450);
        await clickNextButton(activeTarget);
        continue;
      }

      // [문항 4-1 요인] 고려하신 가장 중요한 요인 (RADIO 1~9)
      if (info.screenType === 'Q4_1_FACTOR') {
        const catState = await getOrInitCategoryState(info.categoryName, info.industryKey, activeTarget);
        const factorSeed = Math.floor(rng() * 1000);
        const pickedFactor = await activeTarget.evaluate(({ fSeed, forceClick }) => {
          const visQBox = Array.from(document.querySelectorAll('[question-name^="KBPI_Q41--"]')).find(el => el.offsetParent !== null) || document;
          const radios = Array.from(visQBox.querySelectorAll('input[type="radio"]')).filter(r =>
            !r.disabled && (r.offsetParent !== null || r.closest('label, .s-radio, .answer-unit-box, li, tr, div')?.offsetParent !== null)
          );
          const nonEtcRadios = radios.filter(r => {
            const box = r.closest('label, .answer-unit-box, li, tr');
            const lb = (box?.innerText || '').trim();
            return !/(^|\s)기타(\s|$)/.test(lb) && !box?.querySelector('input.input-etc') && !/^ETC/i.test(r.getAttribute('akey') || '');
          });
          const pool = nonEtcRadios.length > 0 ? nonEtcRadios : radios;
          const preferredAkeys = ['2', '3', '1', '9', '8', '4', '6'];
          const targetAk = preferredAkeys[fSeed % preferredAkeys.length];
          const chosen = pool.find(r => r.getAttribute('akey') === targetAk) || pool[fSeed % Math.max(1, pool.length)];
          if (chosen) {
            const forLb = chosen.id ? document.querySelector(`label[for="${CSS.escape(chosen.id)}"]`) : null;
            const dirLb = chosen.closest('label');
            const lbEl = (forLb?.offsetParent !== null ? forLb : null) || (dirLb?.offsetParent !== null ? dirLb : null) || forLb || dirLb;
            if (!chosen.checked || forceClick) {
              if (lbEl && lbEl.offsetParent !== null) lbEl.click();
              if (!chosen.checked) chosen.click();
            }
            chosen.checked = true;
            chosen.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(chosen).prop('checked', true).trigger('change');
            return ((lbEl?.innerText || chosen.closest('li, tr, .answer-unit-box')?.innerText || '')).replace(/\s+/g, ' ').trim().slice(0, 36);
          }
          return '';
        }, { fSeed: factorSeed, forceClick: sameScreenStuckCount > 0 });
        emitLog(`[${catState.categoryName} - 문항 4-1(요인)] "${pickedFactor}" 선택`, 'info', 'Q4-1F');
        await surveyPage.waitForTimeout(380);
        await clickNextButton(activeTarget);
        continue;
      }

      // [문항 4-1 채널] 구입/이용 채널 경로 주관식 (숨김 META_PARENT 인풋 제외, 가시 TEXT_1 정확 타겟팅 + 특수문자 정제)
      if (info.screenType === 'Q4_1_CHANNEL') {
        const catState = await getOrInitCategoryState(info.categoryName, info.industryKey, activeTarget);
        const safeChannel = sanitizeKbpiChannelText(catState.selectedChannel);
        catState.selectedChannel = safeChannel;
        emitLog(`[${catState.categoryName} - 문항 4-1(채널)] 구입/이용 채널 = "${safeChannel}"`, 'info', 'Q4-1');
        await activeTarget.evaluate(({ channelText }) => {
          const visQBox = Array.from(document.querySelectorAll('[question-name^="KBPI_Q41_CHANNEL--"]')).find(el => el.offsetParent !== null) || document;
          const candidates = [
            ...Array.from(visQBox.querySelectorAll('input[data-column="TEXT_1"]')),
            ...Array.from(visQBox.querySelectorAll('input[type="text"], textarea, input:not([type])'))
          ];
          const inp = candidates.find(el =>
            el &&
            el.offsetParent !== null &&
            !el.disabled &&
            !el.readOnly &&
            !['hidden', 'checkbox', 'radio', 'button', 'submit'].includes(String(el.type || '').toLowerCase()) &&
            !el.classList.contains('input-etc')
          );
          if (inp) {
            inp.focus();
            inp.value = channelText;
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            inp.dispatchEvent(new Event('change', { bubbles: true }));
            inp.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
            if (typeof window.$ !== 'undefined') {
              window.$(inp).val(channelText).trigger('input').trigger('change').trigger('keyup');
            }
            inp.blur();
          }
        }, { channelText: safeChannel });

        await surveyPage.waitForTimeout(400);
        await clickNextButton(activeTarget);
        continue;
      }

      // [문항 4-2 세제 제형] 세제류 전용 복수선택 (가루형/액체형/캡슐형/시트형)
      if (info.screenType === 'Q4_2_DETERGENT') {
        const catState = await getOrInitCategoryState(info.categoryName, info.industryKey, activeTarget);
        const detPicked = await activeTarget.evaluate(({ seedN, forceClick }) => {
          const visQBox = Array.from(document.querySelectorAll('[question-name^="KBPI_Q42--"]')).find(el => el.offsetParent !== null) || document;
          const cbs = Array.from(visQBox.querySelectorAll('input[type="checkbox"]')).filter(c =>
            !c.disabled && (c.offsetParent !== null || c.closest('label, .s-check, .answer-unit-box, div, li')?.offsetParent !== null)
          );
          const prefer = cbs.find(c => /액체|캡슐/.test((c.closest('label, div, li')?.innerText || ''))) || cbs[seedN % Math.max(1, cbs.length)];
          if (prefer && (!prefer.checked || forceClick)) {
            const forLb = prefer.id ? document.querySelector(`label[for="${CSS.escape(prefer.id)}"]`) : null;
            const dirLb = prefer.closest('label');
            const visLb = (forLb?.offsetParent !== null ? forLb : null) || (dirLb?.offsetParent !== null ? dirLb : null);
            if (visLb) visLb.click();
            if (!prefer.checked) prefer.click();
            prefer.checked = true;
            prefer.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(prefer).prop('checked', true).trigger('change');
          }
          return prefer ? (prefer.closest('label, div, li')?.innerText || '').trim() : '';
        }, { seedN: Math.floor(rng() * 100), forceClick: sameScreenStuckCount > 0 });
        emitLog(`[${catState.categoryName} - 문항 4-2(제형)] "${detPicked}" 선택`, 'info', 'Q4-2');
        await surveyPage.waitForTimeout(380);
        await clickNextButton(activeTarget);
        continue;
      }

      // [문항 5] 향후 구입/이용 선호 브랜드 (무조건 문항 1-1 최초상기 브랜드 = 문항 4 응답 브랜드와 100% 일치 선택)
      if (info.screenType === 'Q5_SAME_AS_Q4') {
        const catState = await getOrInitCategoryState(info.categoryName, info.industryKey, activeTarget);
        const firstPreferBrand = catState.firstRecalledBrand || catState.unaidedBrands?.[0] || catState.q4SelectedBrand || '';
        const firstPreferSpoken = catState.firstRecalledSpoken || formatKbpiSpokenUnaidedBrand(firstPreferBrand, catState.categoryName) || firstPreferBrand;
        const firstPreferAkey = catState.q4SelectedAkey || catState.firstRecalledAkey || (
          typeof catState.lookupBrandAkey === 'function'
            ? catState.lookupBrandAkey(firstPreferBrand)
            : resolveOfficialBrandAkey(catState.industryKey, catState.categoryName, firstPreferBrand)
        );
        const pickedQ5 = await activeTarget.evaluate(({ sameBrand, spokenPreferBrand, sameAkey, isNone, forceClick }) => {
          const normKey = (s) => String(s || '')
            .replace(/브랜드$/g, '')
            .replace(/[\s()[\]{}·•,./'"`’‘“”_-]+/g, '')
            .toLowerCase()
            .trim();
          const visQBox = Array.from(document.querySelectorAll('[question-name^="KBPI_Q5--"]')).find(el => el.offsetParent !== null) || document;
          const allCandidates = Array.from(visQBox.querySelectorAll('input[type="radio"]'))
            .map(r => {
              const directLabel = r.closest('label');
              const forLabel = r.id ? document.querySelector(`label[for="${CSS.escape(r.id)}"]`) : null;
              const unitBox = r.closest('.answer-unit-box, .s-radio, li, tr');
              const isVis = r.offsetParent !== null || directLabel?.offsetParent !== null || forLabel?.offsetParent !== null || unitBox?.offsetParent !== null;
              const isDis = Boolean(
                r.disabled ||
                r.getAttribute('aria-disabled') === 'true' ||
                directLabel?.classList.contains('disabled') ||
                forLabel?.classList.contains('disabled') ||
                unitBox?.classList.contains('disabled')
              );
              const spanTxt = (directLabel?.querySelector('.radio-value')?.innerText || forLabel?.querySelector('.radio-value')?.innerText || '').trim();
              const label = spanTxt || (forLabel?.innerText || directLabel?.innerText || unitBox?.innerText || '').replace(/\s+/g, ' ').trim();
              const akey = String(r.getAttribute('akey') || r.value || '').trim();
              const isNoneOpt = akey === '99' || akey === '999' || /^(없음|해당\s*없음|구입.*없음|이용.*없음)$/.test(label);
              return { r, directLabel, forLabel, unitBox, isVis, isDis, label, norm: normKey(label), akey, isNoneOpt };
            })
            .filter(m => m.isVis && !m.isDis);

          if (allCandidates.length === 0) return '';

          const sameNorm = normKey(sameBrand);
          let chosen = null;
          if (isNone) {
            chosen = allCandidates.find(m => m.isNoneOpt || m.label.includes('없음')) || allCandidates[allCandidates.length - 1];
          } else {
            const brandCands = allCandidates.filter(m => !m.isNoneOpt);
            if (brandCands.length > 0) {
              chosen =
                (sameAkey && brandCands.find(m => m.akey === String(sameAkey))) ||
                (sameBrand && brandCands.find(m => m.label === sameBrand)) ||
                (sameNorm && brandCands.find(m => m.norm && m.norm === sameNorm)) ||
                (sameBrand && brandCands.find(m => m.label && !/^ETC/i.test(m.akey) && (m.label.includes(sameBrand) || sameBrand.includes(m.label)))) ||
                (sameNorm && brandCands.find(m => m.norm && !/^ETC/i.test(m.akey) && (m.norm.includes(sameNorm) || sameNorm.includes(m.norm)))) ||
                brandCands.find(m => /^ETC1$/i.test(m.akey)) ||
                brandCands.find(m => !/^ETC/i.test(m.akey)) ||
                brandCands[0];
            } else {
              chosen = allCandidates[0];
            }
          }

          if (chosen) {
            const visLabel = (chosen.forLabel?.offsetParent !== null ? chosen.forLabel : null) ||
              (chosen.directLabel?.offsetParent !== null ? chosen.directLabel : null);
            if (!chosen.r.checked || forceClick) {
              if (visLabel) visLabel.click();
              if (!chosen.r.checked) chosen.r.click();
            }
            chosen.r.checked = true;
            chosen.r.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(chosen.r).prop('checked', true).trigger('change');

            const etcInp = chosen.unitBox?.querySelector('input.input-etc') ||
              chosen.directLabel?.querySelector('input.input-etc') ||
              chosen.forLabel?.querySelector('input.input-etc') ||
              (/^ETC/i.test(chosen.akey) ? visQBox.querySelector('input.input-etc:not(:disabled)') : null);
            if (etcInp && !etcInp.disabled) {
              const fillBrand = String(spokenPreferBrand || sameBrand || chosen.label || '').replace(/^\d{1,2}\s*[.)]\s+/, '').replace(/^기타.*$/, '').trim() || '주요 브랜드';
              etcInp.focus();
              etcInp.value = fillBrand;
              etcInp.dispatchEvent(new Event('input', { bubbles: true }));
              etcInp.dispatchEvent(new Event('change', { bubbles: true }));
              etcInp.dispatchEvent(new KeyboardEvent('keyup', { bubbles: true }));
              if (typeof window.$ !== 'undefined') {
                window.$(etcInp).val(fillBrand).trigger('input').trigger('change').trigger('keyup');
              }
              etcInp.blur();
            }
            return chosen.label || sameBrand || '';
          }
          return '';
        }, {
          sameBrand: firstPreferBrand,
          spokenPreferBrand: firstPreferSpoken,
          sameAkey: firstPreferAkey,
          isNone: catState.purchaseExp === '없음',
          forceClick: sameScreenStuckCount > 0
        });
        emitLog(`[${catState.categoryName} - 문항 5] 향후 선호 브랜드(최초상기·문항 4 동일) = "${pickedQ5}"`, 'info', 'Q5');

        await surveyPage.waitForTimeout(420);
        await clickNextButton(activeTarget);
        continue;
      }

      // [문항 6 + 조건부 6-1·6-2] 생성형 AI 브랜드 질문 경험 (문항 3 6-3 응답값 연동 + 이어하기 정합성 자동 보정)
      if (info.screenType === 'Q6_YES_NO') {
        const catState = await getOrInitCategoryState(info.categoryName, info.industryKey, activeTarget);
        const baseChooseNo = !catState.aiSearched;
        const chooseNo = sameScreenStuckCount >= 3 ? !baseChooseNo : baseChooseNo;
        const targetLabel = chooseNo ? '아니오' : '예';
        const q6SubScore1 = rng() < 0.65 ? '4' : '5';
        const q6SubScore2 = rng() < 0.7 ? '4' : '3';

        await activeTarget.evaluate(async ({ want, isYes, sc1, sc2, forceClick }) => {
          const waitMs = (ms) => new Promise(res => setTimeout(res, ms));
          const clickRadioSafe = (r) => {
            if (!r || r.disabled) return;
            const forLb = r.id ? document.querySelector(`label[for="${CSS.escape(r.id)}"]`) : null;
            const dirLb = r.closest('label');
            const visLb = (forLb?.offsetParent !== null ? forLb : null) || (dirLb?.offsetParent !== null ? dirLb : null);
            if (!r.checked || forceClick) {
              if (visLb) visLb.click();
              if (!r.checked) r.click();
            }
            r.checked = true;
            r.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(r).prop('checked', true).trigger('change');
          };

          const visQBox = Array.from(document.querySelectorAll('[question-name^="KBPI_Q6--"]')).find(el => el.offsetParent !== null);
          if (visQBox) {
            const radios = Array.from(visQBox.querySelectorAll('input[type="radio"]')).filter(r =>
              !r.disabled &&
              (!r.closest('[question-name]') || r.closest('[question-name]') === visQBox) &&
              (r.offsetParent !== null || r.closest('label, .s-radio, .answer-unit-box, li, tr, div')?.offsetParent !== null)
            );
            const getLb = (r) => {
              const lb = (r.id ? document.querySelector(`label[for="${CSS.escape(r.id)}"]`) : null) || r.closest('label') || r.closest('.answer-unit-box, li, tr');
              return (lb?.innerText || '').replace(/\s+/g, ' ').trim();
            };
            const wantAkey = want === '아니오' ? '2' : '1';
            const chosen = radios.find(r => getLb(r) === want)
              || radios.find(r => String(r.getAttribute('akey') || r.value || '') === wantAkey)
              || radios.find(r => (want === '아니오' ? /^(아니오|아니요|없다|없음)/ : /^(예|있다|있음)/).test(getLb(r)))
              || radios.find(r => getLb(r).includes(want))
              || (want === '아니오' ? radios[1] : radios[0]);
            clickRadioSafe(chosen);
          }

          await waitMs(isYes ? 320 : 120);

          const fillScaleBox = (box, score) => {
            if (!box) return false;
            const boxRadios = Array.from(box.querySelectorAll('input[type="radio"]:not(:disabled)'));
            if (boxRadios.length === 0) return false;
            const pick = box.querySelector(`input[type="radio"][akey="${score}"]:not(:disabled)`) ||
              box.querySelector('input[type="radio"][akey="4"]:not(:disabled)') ||
              boxRadios[Math.min(3, boxRadios.length - 1)];
            clickRadioSafe(pick);
            return true;
          };

          const q61Box = Array.from(document.querySelectorAll('[question-name^="KBPI_Q61--"], [question-name^="KBPI_Q6_1--"]'))
            .find(el => el.offsetParent !== null);
          if (q61Box) {
            fillScaleBox(q61Box, sc1);
            await waitMs(180);
          }
          const q62Box = Array.from(document.querySelectorAll('[question-name^="KBPI_Q62--"], [question-name^="KBPI_Q6_2--"]'))
            .find(el => el.offsetParent !== null);
          if (q62Box) {
            fillScaleBox(q62Box, sc2);
            await waitMs(120);
          }

          // '예' 선택 후 노출되었으나 다른 question-name을 가진 미응답 가시 라디오 그룹 안전 보완
          if (isYes || !visQBox) {
            const visRadios = Array.from(document.querySelectorAll('input[type="radio"]:not(:disabled)')).filter(r =>
              r.offsetParent !== null || r.closest('label, .s-radio, .answer-unit-box, li, tr')?.offsetParent !== null
            );
            const groups = new Map();
            for (const r of visRadios) {
              if (visQBox && r.closest('[question-name]') === visQBox) continue;
              const nm = r.name || r.closest('[question-name]')?.getAttribute('question-name') || '';
              if (!nm) continue;
              if (!groups.has(nm)) groups.set(nm, []);
              groups.get(nm).push(r);
            }
            for (const grp of groups.values()) {
              if (!grp.some(r => r.checked)) {
                const pick = grp.find(r => String(r.getAttribute('akey') || r.value || '') === '4') || grp[Math.min(3, grp.length - 1)];
                clickRadioSafe(pick);
              }
            }
          }
        }, { want: targetLabel, isYes: !chooseNo, sc1: q6SubScore1, sc2: q6SubScore2, forceClick: sameScreenStuckCount > 0 });

        emitLog(`[${catState.categoryName} - 문항 6] "${targetLabel}" 선택${!chooseNo ? ` (6-1=${q6SubScore1}점, 6-2=${q6SubScore2}점)` : ''}${sameScreenStuckCount >= 3 ? ' [재시도 교차보정]' : ' (6-3 동기화)'}`, 'info', 'Q6');
        await surveyPage.waitForTimeout(420);
        await clickNextButton(activeTarget);
        continue;
      }

      // [문항 7 & 문항 8] 생성형 AI 활용 상황(Q7) · 확인 내용(Q8) — 1순위 · 2순위 GRADE 선택 ('기타' 행 절대 배제!)
      if (info.screenType === 'Q7_RANK_1_2' || info.screenType === 'Q8_RANK_1_2') {
        const isQ8 = info.screenType === 'Q8_RANK_1_2';
        const qLabelNum = isQ8 ? '8' : '7';
        const catState = await getOrInitCategoryState(info.categoryName, info.industryKey, activeTarget);
        const seedNum = Math.floor(rng() * 10000) + (isQ8 ? 37 : 0);

        const gradeClickPlan = await activeTarget.evaluate(({ sNum }) => {
          const isForbiddenLabel = (txt) => /기타|없음|모름|생각나지|잘\s*모르/.test(txt);
          document.querySelectorAll('[data-kbpi-rank-pick]').forEach(el => el.removeAttribute('data-kbpi-rank-pick'));

          const visQBox = Array.from(document.querySelectorAll('[question-type]')).filter(el => el.offsetParent !== null).pop() || document;
          const gradeEls = Array.from(visQBox.querySelectorAll('.s-gradeclick')).filter(el => el.offsetParent !== null);
          if (gradeEls.length < 2) return { isGradeClick: false };

          const reBtn = visQBox.querySelector('button.re-select');
          let didReset = false;
          if (reBtn && reBtn.offsetParent !== null) {
            reBtn.click();
            didReset = true;
          } else {
            const activeOnes = gradeEls.filter(el =>
              el.classList.contains('selected') || el.classList.contains('active') || el.classList.contains('on') || /(1순위|2순위)/.test(el.innerText || '')
            );
            if (activeOnes.length > 0) {
              activeOnes.forEach(el => el.click());
              didReset = true;
            }
          }

          const validGrades = gradeEls.filter(el => {
            if (el.querySelector('input.input-etc, textarea.input-etc')) return false;
            const txt = (el.innerText || '').replace(/\s+/g, ' ').trim();
            return !isForbiddenLabel(txt);
          });
          if (validGrades.length < 2) return { isGradeClick: false };

          const idx1 = sNum % validGrades.length;
          let idx2 = (sNum + 1 + ((sNum >> 2) % (validGrades.length - 1))) % validGrades.length;
          if (idx2 === idx1) idx2 = (idx1 + 1) % validGrades.length;

          validGrades[idx1].setAttribute('data-kbpi-rank-pick', '1');
          validGrades[idx2].setAttribute('data-kbpi-rank-pick', '2');

          return {
            isGradeClick: true,
            didReset,
            r1: (validGrades[idx1].innerText || '').replace(/\s+/g, ' ').trim(),
            r2: (validGrades[idx2].innerText || '').replace(/\s+/g, ' ').trim()
          };
        }, { sNum: seedNum });

        let rankInfo = { r1: '', r2: '', mode: '' };

        if (gradeClickPlan.isGradeClick) {
          if (gradeClickPlan.didReset) {
            await surveyPage.waitForTimeout(320);
          }
          const rank1Loc = activeTarget.locator('[data-kbpi-rank-pick="1"]').first();
          const rank2Loc = activeTarget.locator('[data-kbpi-rank-pick="2"]').first();
          if ((await rank1Loc.count()) > 0) {
            await rank1Loc.scrollIntoViewIfNeeded().catch(err => emitLog(`1순위 스크롤 경고: ${err.message}`, 'warn'));
            await rank1Loc.click();
            await surveyPage.waitForTimeout(350);
          }
          if ((await rank2Loc.count()) > 0) {
            await rank2Loc.scrollIntoViewIfNeeded().catch(err => emitLog(`2순위 스크롤 경고: ${err.message}`, 'warn'));
            await rank2Loc.click();
            await surveyPage.waitForTimeout(300);
          }
          rankInfo = { r1: gradeClickPlan.r1, r2: gradeClickPlan.r2, mode: 'GRADE_CLICK' };
        } else {
          // GetData 테이블형 GRADE (초기 상태에서 2순위 hkey="2" 라디오가 전부 disabled + invisible 이며, 1순위 클릭 후 활성화됨!)
          const radioGradePlan = await activeTarget.evaluate(({ sNum }) => {
            const isForbiddenLabel = (txt) => /(^|\s)기타(\s|:|$)|없음|모름|생각나지|잘\s*모르/.test(txt);
            document.querySelectorAll('[data-kbpi-r1], [data-kbpi-r2], [data-kbpi-r1-inp], [data-kbpi-r2-inp]').forEach(el => {
              el.removeAttribute('data-kbpi-r1');
              el.removeAttribute('data-kbpi-r2');
              el.removeAttribute('data-kbpi-r1-inp');
              el.removeAttribute('data-kbpi-r2-inp');
            });

            const visQBox = Array.from(document.querySelectorAll('[question-type]')).filter(el => el.offsetParent !== null).pop() || document;
            const etcKeys = new Set();
            Array.from(visQBox.querySelectorAll('input.input-etc, textarea.input-etc')).forEach(inp => {
              ['vkey', 'akey', 'data-vkey', 'data-akey'].forEach(attr => {
                const v = inp.getAttribute(attr);
                if (v) etcKeys.add(String(v).trim());
              });
              const tr = inp.closest('tr[vkey]');
              if (tr?.getAttribute('vkey')) etcKeys.add(String(tr.getAttribute('vkey')).trim());
              const dc = String(inp.getAttribute('data-column') || '');
              const dcMatch = dc.match(/^(\d+)_ETC/i);
              if (dcMatch) etcKeys.add(dcMatch[1]);
              const nm = String(inp.name || inp.id || '');
              const m = nm.match(/(?:ETC|_|-)(\d+)$/i);
              if (m) etcKeys.add(m[1]);
            });

            const isRadioInEtcRow = (r) => {
              const vk = String(r.getAttribute('vkey') || '').trim();
              const ak = String(r.getAttribute('akey') || '').trim();
              const val = String(r.value || '').trim();
              if (vk === '99' || vk === '999' || /^ETC/i.test(vk) || /^ETC/i.test(ak)) return true;
              if (vk && etcKeys.has(vk)) return true;
              // 주의: td 자체가 .answer-unit-box 클래스를 가지므로 반드시 tr/li 행 컨테이너를 먼저 탐색해야 함!
              const rowEl = r.closest('tr, li, .grade-row, .matrix-row') || r.closest('.answer-unit-box');
              if (rowEl && rowEl.tagName !== 'TD') {
                if (rowEl.querySelector('input.input-etc, textarea.input-etc')) return true;
                const firstCellTxt = ((rowEl.querySelector('td, th') || rowEl).innerText || '').replace(/\s+/g, ' ').trim();
                if (isForbiddenLabel(firstCellTxt)) return true;
              }
              if (!vk && val && etcKeys.has(val)) return true;
              return false;
            };

            // 중요: 초기에는 hkey="2"(2순위)가 전부 disabled="disabled" 상태이므로 disabled 사전 필터링 없이 전체 라디오를 수집!
            const allRadiosRaw = Array.from(visQBox.querySelectorAll('input[type="radio"]'));
            if (allRadiosRaw.length < 4) return { isRadioGrade: false };

            let r1Pool = [];
            let r2Pool = [];
            let getRowId = (r, idx) => String(r.getAttribute('vkey') || r.getAttribute('akey') || r.value || idx);

            const h1 = allRadiosRaw.filter(r => (r.getAttribute('hkey') || r.getAttribute('gkey') || r.getAttribute('data-column')) === '1');
            const h2 = allRadiosRaw.filter(r => (r.getAttribute('hkey') || r.getAttribute('gkey') || r.getAttribute('data-column')) === '2');
            if (h1.length >= 2 && h2.length >= 2) {
              r1Pool = h1;
              r2Pool = h2;
            } else {
              const byName = new Map();
              for (const r of allRadiosRaw) {
                const nm = r.name || '__noname__';
                if (!byName.has(nm)) byName.set(nm, []);
                byName.get(nm).push(r);
              }
              const groups = Array.from(byName.values());
              if (groups.length === 2 && groups[0].length >= 3 && groups[1].length === groups[0].length) {
                r1Pool = groups[0];
                r2Pool = groups[1];
              } else if (groups.length >= 3 && groups.every(g => g.length >= 2)) {
                r1Pool = groups.map(g => g[0]);
                r2Pool = groups.map(g => g[1]);
                getRowId = (r) => String(r.name || r.getAttribute('vkey') || '');
              } else if (allRadiosRaw.length % 2 === 0) {
                for (let i = 0; i < allRadiosRaw.length; i += 2) {
                  r1Pool.push(allRadiosRaw[i]);
                  r2Pool.push(allRadiosRaw[i + 1]);
                }
                getRowId = (_r, idx) => String(idx);
              }
            }

            if (r1Pool.length < 2 || r2Pool.length < 2) return { isRadioGrade: false };

            const hasEtcInputInBox = Boolean(visQBox.querySelector('input.input-etc, textarea.input-etc'));
            let r1Valid = r1Pool.map((r, idx) => ({ r, idx, rowId: getRowId(r, idx) }))
              .filter(item => !item.r.disabled && !isRadioInEtcRow(item.r));
            if (hasEtcInputInBox && r1Valid.length === r1Pool.length && r1Valid.length > 2) {
              r1Valid = r1Valid.slice(0, -1);
            }
            if (r1Valid.length < 2) return { isRadioGrade: false };

            const c1 = r1Valid[sNum % r1Valid.length];
            let r2Valid = r2Pool.map((r, idx) => ({ r, idx, rowId: getRowId(r, idx) }))
              .filter(item => item.rowId !== c1.rowId && item.idx !== c1.idx && !isRadioInEtcRow(item.r));
            if (hasEtcInputInBox && r2Valid.length >= r2Pool.length - 1 && r2Pool.length > 3) {
              const lastIdx = r2Pool.length - 1;
              const trimmed = r2Valid.filter(item => item.idx !== lastIdx);
              if (trimmed.length > 0) r2Valid = trimmed;
            }
            const c2 = r2Valid[(sNum + 1) % Math.max(1, r2Valid.length)];
            if (!c2) return { isRadioGrade: false };

            const tagTarget = (r, attrTag, inpTag) => {
              r.setAttribute(inpTag, '1');
              const forLb = r.id ? document.querySelector(`label[for="${CSS.escape(r.id)}"]`) : null;
              const dirLb = r.closest('label');
              const tdBox = r.closest('td.td-radio, .answer-unit-box');
              const clickEl = forLb || dirLb || tdBox || r;
              clickEl.setAttribute(attrTag, '1');
              const tr = r.closest('tr, li');
              return ((tr?.querySelector('td, th') || tr || clickEl)?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 32) || String(r.getAttribute('vkey') || r.value || '');
            };

            const label1 = tagTarget(c1.r, 'data-kbpi-r1', 'data-kbpi-r1-inp');
            const label2 = tagTarget(c2.r, 'data-kbpi-r2', 'data-kbpi-r2-inp');
            return { isRadioGrade: true, r1: label1 || c1.rowId, r2: label2 || c2.rowId };
          }, { sNum: seedNum });

          if (radioGradePlan?.isRadioGrade) {
            // 1단계: 1순위 클릭 -> GetData가 2순위(hkey="2")의 disabled 및 invisible 클래스를 자동 해제하도록 유도
            const r1Loc = activeTarget.locator('[data-kbpi-r1="1"]').first();
            if ((await r1Loc.count()) > 0) {
              await r1Loc.scrollIntoViewIfNeeded().catch(err => emitLog(`1순위 라디오 스크롤 경고: ${err.message}`, 'warn'));
              await r1Loc.click({ force: true }).catch(err => emitLog(`1순위 라디오 클릭 경고: ${err.message}`, 'warn'));
            }
            await activeTarget.evaluate(() => {
              const inp1 = document.querySelector('input[data-kbpi-r1-inp="1"]');
              if (inp1 && !inp1.disabled) {
                if (!inp1.checked) {
                  const lb1 = inp1.id ? document.querySelector(`label[for="${CSS.escape(inp1.id)}"]`) : inp1.closest('label');
                  if (lb1) lb1.click();
                  if (!inp1.checked) inp1.click();
                }
                inp1.checked = true;
                inp1.dispatchEvent(new Event('click', { bubbles: true }));
                inp1.dispatchEvent(new Event('change', { bubbles: true }));
                if (typeof window.$ !== 'undefined') window.$(inp1).prop('checked', true).trigger('click').trigger('change');
              }
            });
            await surveyPage.waitForTimeout(340);

            // 2단계: 활성화된 2순위 라디오 클릭 및 검증
            const r2Loc = activeTarget.locator('[data-kbpi-r2="1"]').first();
            if ((await r2Loc.count()) > 0) {
              await r2Loc.click({ force: true }).catch(err => emitLog(`2순위 라디오 클릭 경고: ${err.message}`, 'warn'));
            }
            await activeTarget.evaluate(() => {
              const inp2 = document.querySelector('input[data-kbpi-r2-inp="1"]');
              if (inp2) {
                if (inp2.disabled) {
                  inp2.disabled = false;
                  inp2.classList.remove('invisible');
                }
                if (!inp2.checked) {
                  const lb2 = inp2.id ? document.querySelector(`label[for="${CSS.escape(inp2.id)}"]`) : inp2.closest('label');
                  if (lb2) lb2.click();
                  if (!inp2.checked) inp2.click();
                }
                inp2.checked = true;
                inp2.dispatchEvent(new Event('click', { bubbles: true }));
                inp2.dispatchEvent(new Event('change', { bubbles: true }));
                if (typeof window.$ !== 'undefined') window.$(inp2).prop('checked', true).trigger('click').trigger('change');
              }
            });
            await surveyPage.waitForTimeout(220);
            rankInfo = { r1: radioGradePlan.r1, r2: radioGradePlan.r2, mode: 'GRADE_TABLE_RADIO' };
          } else {
            rankInfo = await activeTarget.evaluate(async ({ sNum }) => {
              const isForbiddenLabel = (txt) => /(^|\s)기타(\s|:|$)|없음|모름|생각나지|잘\s*모르/.test(txt);
              const waitMs = (ms) => new Promise(res => setTimeout(res, ms));
              const visQBox = Array.from(document.querySelectorAll('[question-type]')).filter(el => el.offsetParent !== null).pop() || document;

            const selects = Array.from(visQBox.querySelectorAll('select')).filter(s => !s.disabled && s.offsetParent !== null);
            if (selects.length >= 2) {
              const opts1 = Array.from(selects[0].options).filter(o => o.value !== '' && !/선택/.test(o.text) && !isForbiddenLabel(o.text));
              if (opts1.length >= 2) {
                const pick1 = opts1[sNum % opts1.length];
                selects[0].value = pick1.value;
                selects[0].dispatchEvent(new Event('change', { bubbles: true }));
                if (typeof window.$ !== 'undefined') window.$(selects[0]).val(pick1.value).trigger('change');
                await waitMs(250);

                const opts2 = Array.from(selects[1].options).filter(o => o.value !== '' && o.value !== pick1.value && !/선택/.test(o.text) && !isForbiddenLabel(o.text));
                if (opts2.length > 0) {
                  const pick2 = opts2[(sNum + 1) % opts2.length];
                  selects[1].value = pick2.value;
                  selects[1].dispatchEvent(new Event('change', { bubbles: true }));
                  if (typeof window.$ !== 'undefined') window.$(selects[1]).val(pick2.value).trigger('change');
                  return { r1: pick1.text.trim(), r2: pick2.text.trim(), mode: 'SELECT_2' };
                }
              }
            }

            const allCbs = Array.from(visQBox.querySelectorAll('input[type="checkbox"]')).filter(cb =>
              !cb.disabled && (cb.offsetParent !== null || cb.closest('label, tr, td, li, .answer-unit-box')?.offsetParent !== null)
            );
            if (allCbs.length >= 2) {
              for (const cb of allCbs) {
                if (cb.checked) {
                  const lb = (cb.id ? document.querySelector(`label[for="${CSS.escape(cb.id)}"]`) : null) || cb.closest('label');
                  if (lb && lb.offsetParent !== null) lb.click();
                  if (cb.checked) cb.click();
                  if (cb.checked) cb.checked = false;
                }
              }
              await waitMs(120);
              const validCbs = allCbs.filter(cb => {
                const row = cb.closest('label, tr, td, li, .answer-unit-box');
                if (row?.querySelector('input.input-etc')) return false;
                const t = (row?.innerText || '').trim();
                return t && !isForbiddenLabel(t) && !/^NOA_/i.test(cb.name || '');
              });
              if (validCbs.length >= 2) {
                const i1 = sNum % validCbs.length;
                const i2 = (i1 + 1) % validCbs.length;
                const clickCb = (c) => {
                  const lb = (c.id ? document.querySelector(`label[for="${CSS.escape(c.id)}"]`) : null) || c.closest('label');
                  if (lb && lb.offsetParent !== null) lb.click();
                  if (!c.checked) c.click();
                  c.checked = true;
                  c.dispatchEvent(new Event('change', { bubbles: true }));
                  if (typeof window.$ !== 'undefined') window.$(c).prop('checked', true).trigger('change');
                };
                clickCb(validCbs[i1]);
                await waitMs(160);
                clickCb(validCbs[i2]);
                return {
                  r1: (validCbs[i1].closest('label, tr, td, li, .answer-unit-box')?.innerText || '').trim().slice(0, 30),
                  r2: (validCbs[i2].closest('label, tr, td, li, .answer-unit-box')?.innerText || '').trim().slice(0, 30),
                  mode: 'CHECKBOX_2'
                };
              }
            }

            return { r1: '', r2: '', mode: 'NONE' };
            }, { sNum: seedNum });
          }
        }

        emitLog(`[${catState.categoryName} - 문항 ${qLabelNum} (${rankInfo.mode})] 1순위="${rankInfo.r1}", 2순위="${rankInfo.r2}" (기타 배제 완료)`, 'info', `Q${qLabelNum}`);
        await surveyPage.waitForTimeout(420);
        await clickNextButton(activeTarget);
        continue;
      }

      // [KBPI_NGO 특수 블록] 구호개발단체(NGO) 세부진단 (국내/해외 중복 단체 입력 및 계단식/일자 척도 원천 차단)
      if (info.screenType === 'KBPI_NGO_SPECIAL') {
        emitLog('[특수 진단: 구호개발단체(NGO)] 문항 1~11 중복 없는 자연 응답 입력...', 'info', 'NGO');
        const ngoSlotCfg = (categoryConfigs || []).find(c => String(c?.industryKey || '') === String(info.industryKey || '36')) ||
          (categoryConfigs || []).find(c => /구호개발|NGO/i.test(c?.categoryName || ''));
        const ngoHasExp = age >= 20 && ngoSlotCfg?.purchaseExp === '있음';
        const ngoTopBrand = (ngoHasExp && ngoSlotCfg?.topBrand && ngoSlotCfg.topBrand !== '없음')
          ? String(ngoSlotCfg.topBrand).replace(/\s*어린이재단$/, '').trim()
          : '';

        await activeTarget.evaluate(({ sNum, hasExp, topBrand, respAge, isRetryNgo }) => {
          const visBoxes = Array.from(document.querySelectorAll('[question-name^="KBPI_NGO"]')).filter(el => el.offsetParent !== null);
          const queryAllInBoxes = (sel) => {
            if (visBoxes.length === 0) return Array.from(document.querySelectorAll(sel));
            const out = [];
            visBoxes.forEach(b => out.push(...Array.from(b.querySelectorAll(sel))));
            return out;
          };
          const normKey = (s) => String(s || '').replace(/어린이재단|한국/g, '').replace(/[\s()[\]{}·•,./'"`_-]+/g, '').toLowerCase().trim();
          const usedAssocNorms = new Set();
          const usedAssocRoots = new Set();

          const extractAssocRoots = (txt) => {
            const s = String(txt || '');
            const r = [];
            if (/믿음|믿을|신뢰/.test(s)) r.push('TRUST');
            if (/친숙|익숙|친근|낯익/.test(s)) r.push('FAMILIAR');
            if (/따뜻|따스|온기/.test(s)) r.push('WARM');
            if (/유명|인지도|명성|평판/.test(s)) r.push('FAMOUS');
            if (/후원/.test(s)) r.push('SPONSOR');
            if (/구호/.test(s)) r.push('RELIEF');
            if (/어린이|아동|아이들/.test(s)) r.push('CHILD');
            if (/기부|모금|성금/.test(s)) r.push('DONATE');
            if (/봉사/.test(s)) r.push('VOLUNTEER');
            if (/나눔/.test(s)) r.push('SHARE');
            if (/생소|모른|모름|몰라|들어만|이름만|익숙하지/.test(s)) r.push('UNFAMILIAR');
            if (/정직|투명|진실|진정성|성실|올바르|반듯|공평/.test(s)) r.push('HONEST');
            return r;
          };

          const pickUniqueFromSet = (pool, usedSet, startIdx = 0, avoidSet = null) => {
            if (avoidSet) {
              for (let i = 0; i < pool.length; i++) {
                const cand = pool[(startIdx + i) % pool.length];
                const nk = normKey(cand);
                if (!nk || usedSet.has(nk) || avoidSet.has(nk)) continue;
                usedSet.add(nk);
                return cand;
              }
            }
            for (let i = 0; i < pool.length; i++) {
              const cand = pool[(startIdx + i) % pool.length];
              const nk = normKey(cand);
              if (!nk || usedSet.has(nk)) continue;
              usedSet.add(nk);
              return cand;
            }
            return '';
          };

          const pickDistinctAssoc = (pool, startIdx = 0) => {
            // 1차: 완전 미사용 + 핵심 어근(후원/구호/믿음/친숙/생소 등)도 겹치지 않는 표현 우선 선택
            for (let i = 0; i < pool.length; i++) {
              const cand = String(pool[(startIdx + i) % pool.length] || '').replace(/[.]+$/g, '').trim();
              const nk = normKey(cand);
              if (!nk || usedAssocNorms.has(nk)) continue;
              const roots = extractAssocRoots(cand);
              if (roots.some(rt => usedAssocRoots.has(rt))) continue;
              usedAssocNorms.add(nk);
              roots.forEach(rt => usedAssocRoots.add(rt));
              return cand;
            }
            // 2차 폴백: 문자열 중복만 회피
            for (let i = 0; i < pool.length; i++) {
              const cand = String(pool[(startIdx + i) % pool.length] || '').replace(/[.]+$/g, '').trim();
              const nk = normKey(cand);
              if (!nk || usedAssocNorms.has(nk)) continue;
              usedAssocNorms.add(nk);
              extractAssocRoots(cand).forEach(rt => usedAssocRoots.add(rt));
              return cand;
            }
            return '따스하다';
          };

          const setTxt = (inp, val) => {
            if (!inp || inp.disabled || inp.readOnly) return;
            const cleanVal = String(val ?? '').replace(/[.]+$/g, '').trim();
            inp.focus();
            inp.value = cleanVal;
            inp.dispatchEvent(new Event('input', { bubbles: true }));
            inp.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(inp).val(cleanVal).trigger('input').trigger('change');
            inp.blur();
          };

          // 1) 국내 취약계층아동 NGO / 2) 해외아동 NGO: 국내·해외 성격에 맞고 일상 구어체 단체명으로 분리 (국내/해외 동일 단체 중복 원천 방지)
          const ngoDomesticTop1 = [
            '초록우산', '굿네이버스', '월드비전', '세이브더칠드런',
            '초록우산', '굿네이버스', '사랑의열매', '기아대책', '대한적십자사'
          ];
          const ngoDomesticUnaided = [
            '초록우산', '굿네이버스', '월드비전', '세이브더칠드런',
            '기아대책', '사랑의열매', '대한적십자사', '굿피플'
          ];
          const ngoOverseasTop1 = [
            '유니세프', '월드비전', '세이브더칠드런', '굿네이버스', '컴패션',
            '유니세프', '월드비전', '기아대책', '국경없는의사회'
          ];
          const ngoOverseasUnaided = [
            '유니세프', '월드비전', '세이브더칠드런', '굿네이버스',
            '컴패션', '기아대책', '국경없는의사회', '굿피플'
          ];

          const isOverseasOnlyTop = /^(유니세프|컴패션|국경없는의사회)$/.test(topBrand);
          const domForceFirst = (topBrand && !isOverseasOnlyTop) ? topBrand : '';
          const ovsForceFirst = (topBrand && isOverseasOnlyTop) ? topBrand : '';

          // 응답자별 1개~4개 자연 분산 + 미후원자 가끔 '없다'(~7%, 단 Q1·Q2 동시 '없다' 방지 및 재시도 시 안전 1개 이상 보장)
          const pickNgoRecallCount = (seedVal, allowNone) => {
            const r = Math.abs(seedVal) % 100;
            if (allowNone && !isRetryNgo && r < 7) return 0; // 가끔 '없다'
            if (r < 33) return 1; // 1개 (~26%)
            if (r < 68) return 2; // 2개 (~35%)
            if (r < 90) return 3; // 3개 (~22%)
            return 4;             // 4개 (~10%)
          };
          const q1TargetCount = domForceFirst ? Math.max(1, pickNgoRecallCount(sNum * 31 + 7, false)) : pickNgoRecallCount(sNum * 31 + 7, !hasExp);
          const q2TargetCount = ovsForceFirst ? Math.max(1, pickNgoRecallCount(sNum * 47 + 19, false)) : pickNgoRecallCount(sNum * 47 + 19, !hasExp && q1TargetCount > 0);
          const nonePhrases = ['없다', '없음'];

          const mixNgoHash = (a, b = 0, c = 0) => {
            let h = (Number(a || 0) ^ Math.imul(Number(b || 0) + 1, 0x9e3779b1) ^ Math.imul(Number(c || 0) + 7, 0x85ebca6b)) >>> 0;
            h ^= h >>> 16;
            h = Math.imul(h, 0x7feb352d) >>> 0;
            h ^= h >>> 15;
            h = Math.imul(h, 0x846ca68b) >>> 0;
            h ^= h >>> 16;
            return h >>> 0;
          };

          // 3~7) 5대 구호단체별 55개+ 일상 명사·연상어 및 현장 단답형 형용사 풀 (어근 중복 차단 + 마침표 없음)
          const ngoBrandAssocPools = {
            worldvision: [
              '아프리카', '해외후원', '해외 아동', '아프리카 어린이', '식수 지원',
              '국제 구호', '결연', '기아 돕기', '식량 지원', '오래된 단체',
              '유명하다', '유명한', '인지도가 높다', '대표적인', '전통 있는',
              '믿음이 간다', '믿을 만하다', '믿을 수 있다', '믿음직스럽다', '든든하다',
              '친숙하다', '익숙하다', '낯익다', '따스하다', '따뜻한 나눔',
              '기부', '봉사', '나눔', '성실하다', '책임감 있는',
              '도움 되는', '이로운', '가치 있는', '소중하다', '감동적이다',
              '글로벌 단체', '구호활동', '정기후원', '빈곤아동', '어린이 돕기',
              '선도하는', '모범적', '진정성', '열정적이다', '관대하다',
              ...(hasExp ? ['뿌듯하다', '보람차다'] : ['보통이다', '무난하다'])
            ],
            unicef: [
              '유엔', '국제기구', '난민', '세계 어린이', '백신',
              '파란색 로고', '유엔 산하', '전쟁지역 구호', '지구촌 어린이', '해외 구호',
              '가장 유명함', '유명하다', '명성 높은', '상징적인', '인지도가 높다',
              '공신력이 높다', '믿음직하다', '믿을 수 있다', '믿음이 간다', '든든하다',
              '정직하다', '투명하다', '공평하다', '올바르다', '반듯한',
              '기부', '모금', '봉사활동', '생명 보호', '긴급 지원',
              '전문적인', '체계적', '가치 있는', '값지다', '중요하다',
              '인상 깊다', '호의적인', '도움 되는', '우수하다', '훌륭하다',
              '친숙하다', '익숙하다', '어린이 보호', '세계적인 단체', '구호기금',
              ...(hasExp ? ['자부심 있는'] : ['보통이다', '무난하다'])
            ],
            goodneighbors: [
              '이웃돕기', '좋은 이웃', '주변 이웃', '불우이웃', '결식아동',
              '국내외 지원', '위기가정', '소외계층', '복지단체', '아동 보호',
              '친근하다', '친근한', '친숙하다', '익숙하다', '가깝다',
              '따스하다', '따뜻하다', '따뜻한 느낌', '상냥하다', '친절하다',
              '나눔', '기부 캠페인', '후원', '봉사', '급식 지원',
              '성실하다', '정직하다', '진실된', '진정성', '책임감',
              '믿음직한 단체', '믿을 만하다', '든든하다', '소중하다', '도움 되는',
              '이로운', '유익하다', '공감 가는', '소통하는', '호의적인',
              '모범적', '바람직하다', '긍정적', '부지런하다', '노력하는',
              ...(hasExp ? ['믿음이 간다'] : ['무난하다', '평범하다'])
            ],
            greenumbrella: [
              '어린이재단', '초록색 우산', '우산 로고', '국내 어린이', '보육원 지원',
              '어린이 복지', '소외아동', '장학금', '국내 재단', '아픈 아이들',
              '오래된 재단', '전통 있는', '친숙하다', '친근한', '낯익다',
              '따스하다', '아늑하다', '든든한 우산', '든든하다', '듬직하다',
              '아이들 돕기', '기부', '나눔 활동', '후원 방송', '자선단체',
              '정직하다', '진실된', '성실하다', '올바르다', '반듯한',
              '믿을 만하다', '믿음직함', '유명하다', '평판 좋은', '인지도가 높다',
              '소중하다', '귀하다', '가치 있는', '감동적이다', '도움 되는',
              '모범적', '바람직하다', '관대하다', '좋은 일', '선한 영향력',
              ...(hasExp ? ['뿌듯함'] : ['무난하다', '보통이다'])
            ],
            msf: [
              '의료봉사', '의사들', '무료 진료', '응급 의료', '해외 의사',
              '전쟁터 치료', '재난 현장', '긴급 수술', '생명 구조', '환자 치료',
              '헌신적이다', '전문적인', '전문적', '노련하다', '열정적이다',
              '존경스럽다', '대단하다', '훌륭하다', '뛰어나다', '감동적이다',
              '진정성', '진실된', '책임감 있는', '용기 있는', '자발적이다',
              '구호 의료진', '국경 없는 봉사', '봉사단체', '의사 파견', '치료 지원',
              '믿을 수 있다', '믿음직하다', '가치 있는', '값지다', '중요하다',
              '이로운', '도움 되는', '인상적이다', '인상 깊다', '차별적',
              ...(hasExp
                ? ['믿음이 간다', '든든하다']
                : ['생소하다', '잘 모른다', '들어만 봤다', '이름만 들어봄', '익숙하지 않음', '잘 모름'])
            ],
            fallback: [
              '기부 단체', '이웃 돕기', '따스하다', '나눔 활동', '믿을 만하다',
              '봉사 단체', '정직하다', '도움 되는', '소중하다', '좋은 일'
            ]
          };

          const resolveNgoAssocBrandKey = (inp, cName) => {
            let cur = inp;
            for (let depth = 0; depth < 5 && cur; depth++) {
              const prevSibTxt = (cur.previousElementSibling?.innerText || '').trim();
              const selfTxt = depth > 0 ? (cur.innerText || '').trim() : '';
              const probe = `${prevSibTxt} ${selfTxt.length <= 160 ? selfTxt : ''}`;
              if (/월드비전/.test(probe)) return 'worldvision';
              if (/유니세프/.test(probe)) return 'unicef';
              if (/굿네이버스/.test(probe)) return 'goodneighbors';
              if (/초록우산/.test(probe)) return 'greenumbrella';
              if (/국경없는\s*의사회/.test(probe)) return 'msf';
              cur = cur.parentElement;
            }
            if (/(?:^|_Q?)3(?:$|_)/i.test(cName)) return 'worldvision';
            if (/(?:^|_Q?)4(?:$|_)/i.test(cName)) return 'unicef';
            if (/(?:^|_Q?)5(?:$|_)/i.test(cName)) return 'goodneighbors';
            if (/(?:^|_Q?)6(?:$|_)/i.test(cName)) return 'greenumbrella';
            if (/(?:^|_Q?)7(?:$|_)/i.test(cName)) return 'msf';
            return '';
          };

          const usedDomNorms = new Set();
          const usedOvsNorms = new Set();
          let q1SlotCursor = 0;
          let q2SlotCursor = 0;

          const allTxt = queryAllInBoxes('input[type="text"], textarea, input:not([type])')
            .filter(el => el.offsetParent !== null && !el.disabled && !el.readOnly && !['radio', 'checkbox', 'hidden', 'button'].includes(el.type));
          allTxt.forEach((inp, idx) => {
            const cName = inp.getAttribute('custom-save-name') || inp.name || '';
            const nearTxt = (inp.closest('tr, li, .answer-unit-box')?.innerText || '').trim();
            const qBoxTxt = (inp.closest('[question-name], div')?.innerText || '').slice(0, 220).trim();
            const hSeed = mixNgoHash(sNum, idx * 37 + 11, cName.length);

            const mQ1 = cName.match(/(?:_Q?1_|^Q?1_)([1-4])$/i);
            const mQ2 = cName.match(/(?:_Q?2_|^Q?2_)([1-4])$/i);
            const isDomesticSlot = Boolean(mQ1) || (!mQ2 && /국내\s*취약계층|국내.*아동.*NGO/.test(qBoxTxt) && /[1-4]\s*순위/.test(nearTxt || qBoxTxt));
            const isOverseasSlot = Boolean(mQ2) || (!mQ1 && /해외\s*아동.*NGO|해외.*지원.*NGO/.test(qBoxTxt) && /[1-4]\s*순위/.test(nearTxt || qBoxTxt));

            if (isDomesticSlot) {
              const rankNum = mQ1 ? Number(mQ1[1]) : (++q1SlotCursor);
              if (q1TargetCount === 0) {
                if (rankNum === 1) {
                  const noaCb = Array.from((inp.closest('[question-name]') || inp.parentElement)?.querySelectorAll('input[type="checkbox"]') || [])
                    .find(cb => !cb.disabled && /없음|없다|모름/.test((cb.closest('label, span, div')?.innerText || '').trim()));
                  if (noaCb) {
                    if (!noaCb.checked) noaCb.click();
                    noaCb.checked = true;
                  } else {
                    setTxt(inp, nonePhrases[sNum % nonePhrases.length]);
                  }
                } else {
                  setTxt(inp, '');
                }
              } else if (rankNum <= q1TargetCount) {
                if (rankNum === 1 && domForceFirst) {
                  usedDomNorms.add(normKey(domForceFirst));
                  setTxt(inp, domForceFirst);
                } else {
                  const domPool = rankNum === 1 ? ngoDomesticTop1 : ngoDomesticUnaided;
                  setTxt(inp, pickUniqueFromSet(domPool, usedDomNorms, hSeed));
                }
              } else {
                setTxt(inp, '');
              }
              return;
            }

            if (isOverseasSlot) {
              const rankNum = mQ2 ? Number(mQ2[1]) : (++q2SlotCursor);
              if (q2TargetCount === 0) {
                if (rankNum === 1) {
                  const noaCb = Array.from((inp.closest('[question-name]') || inp.parentElement)?.querySelectorAll('input[type="checkbox"]') || [])
                    .find(cb => !cb.disabled && /없음|없다|모름/.test((cb.closest('label, span, div')?.innerText || '').trim()));
                  if (noaCb) {
                    if (!noaCb.checked) noaCb.click();
                    noaCb.checked = true;
                  } else {
                    setTxt(inp, nonePhrases[(sNum + 1) % nonePhrases.length]);
                  }
                } else {
                  setTxt(inp, '');
                }
              } else if (rankNum <= q2TargetCount) {
                if (rankNum === 1 && ovsForceFirst) {
                  usedOvsNorms.add(normKey(ovsForceFirst));
                  setTxt(inp, ovsForceFirst);
                } else {
                  const ovsPool = rankNum === 1 ? ngoOverseasTop1 : ngoOverseasUnaided;
                  // 1번(국내)에 적은 단체와 중복되지 않는 해외 NGO를 최우선 배정
                  const picked = pickUniqueFromSet(ovsPool, usedOvsNorms, hSeed, usedDomNorms);
                  setTxt(inp, picked);
                }
              } else {
                setTxt(inp, '');
              }
              return;
            }

            // 문항 3~7: 브랜드별 맞춤 연상 단어(명사/형용사) 기입 (한 화면 내 어근 중복 0건 보장)
            const bKey = resolveNgoAssocBrandKey(inp, cName);
            const targetPool = (bKey && ngoBrandAssocPools[bKey]) ? ngoBrandAssocPools[bKey] : ngoBrandAssocPools.fallback;
            const existingVal = String(inp.value || '').trim();
            if (!existingVal || usedAssocNorms.has(normKey(existingVal))) {
              setTxt(inp, pickDistinctAssoc(targetPool, hSeed));
            } else {
              usedAssocNorms.add(normKey(existingVal));
              extractAssocRoots(existingVal).forEach(rt => usedAssocRoots.add(rt));
            }
          });

          // 드롭다운(select) 열/문항 간 중복 선택 및 단순 순차 패턴 방지
          const usedSelVals = new Set();
          queryAllInBoxes('select:not(:disabled)').forEach((sel, sIdx) => {
            if (sel.offsetParent === null && sel.closest('td, th, div')?.offsetParent === null) return;
            const curTxt = (sel.options[sel.selectedIndex]?.text || '').trim();
            if (sel.value && curTxt && !/선택/.test(curTxt)) {
              usedSelVals.add(String(sel.value));
              return;
            }
            const validOpts = Array.from(sel.options).filter(o => o.value !== '' && !/선택|기타|모름/.test(o.text));
            const nonDupOpts = validOpts.filter(o => !usedSelVals.has(String(o.value)));
            const pool = nonDupOpts.length > 0 ? nonDupOpts : validOpts;
            const pick = pool[Math.abs(sNum * 17 + sIdx * 11 + 5) % Math.max(1, pool.length)];
            if (pick) {
              sel.value = pick.value;
              sel.dispatchEvent(new Event('change', { bubbles: true }));
              if (typeof window.$ !== 'undefined') window.$(sel).val(pick.value).trigger('change');
              usedSelVals.add(String(pick.value));
            }
          });

          const radios = queryAllInBoxes('input[type="radio"]:not(:disabled)');
          const byGroup = new Map();
          radios.forEach(r => {
            const k = r.getAttribute('custom-save-name') || r.name || '';
            if (!k) return;
            if (!byGroup.has(k)) byGroup.set(k, []);
            byGroup.get(k).push(r);
          });
          let gIdx = 0;
          let prevCampaignHeardYes = false;
          for (const grp of byGroup.values()) {
            const visGrp = grp.filter(r => r.offsetParent !== null || r.closest('label, td, div')?.offsetParent !== null);
            if (visGrp.length > 0 && !visGrp.some(r => r.checked)) {
              const hSeed = Math.abs(sNum * 19 + gIdx * 13 + 7);
              const optLabels = visGrp.map(r => (r.closest('label, span, td, div')?.innerText || '').trim());
              const isScaleGroup = visGrp.length >= 5 && (
                visGrp.every(r => /^\d+$/.test(String(r.value || ''))) &&
                optLabels.some(t => /전혀|매우|보통|만족|그렇다|신뢰/.test(t))
              );
              const isNgoBrandGuessGroup = !isScaleGroup && optLabels.some(t => /월드비전|유니세프|굿네이버스/.test(t));
              let pick = null;
              if (isScaleGroup) {
                const bandWeights = [0.6, 0.78, 0.78, 0.95, 0.42, 0.78, 0.95];
                const frac = bandWeights[hSeed % bandWeights.length];
                const targetIdx = Math.min(visGrp.length - 1, Math.max(Math.floor(visGrp.length * 0.4), Math.round((visGrp.length - 1) * frac)));
                pick = visGrp[targetIdx];
              } else if (isNgoBrandGuessGroup) {
                const wvOpt = visGrp.find(r => /월드비전/.test((r.closest('label, span, td, div')?.innerText || '')));
                const childReliefOpts = visGrp.filter(r => /월드비전|유니세프|굿네이버스|초록우산|세이브더칠드런|컴패션/.test((r.closest('label, span, td, div')?.innerText || '')));
                if (prevCampaignHeardYes && wvOpt && (hSeed % 5 !== 0)) {
                  pick = wvOpt;
                } else if (childReliefOpts.length > 0 && (hSeed % 7 !== 0)) {
                  pick = childReliefOpts[hSeed % childReliefOpts.length];
                } else {
                  pick = visGrp[hSeed % visGrp.length];
                }
                prevCampaignHeardYes = false;
              } else {
                const yesOpt = visGrp.find(r => /^(?:\d+\)\s*)?(예|있다|있음|경험\s*있)/.test((r.closest('label, span, div')?.innerText || '').trim()));
                const noOpt = visGrp.find(r => /아니오|모른다|없다|없음/.test((r.closest('label, span, div')?.innerText || '').trim()));
                if (yesOpt && noOpt) {
                  const wantYes = (hasExp && respAge >= 20 && (hSeed % 3 !== 0)) || (!hasExp && respAge >= 25 && (hSeed % 5 === 0));
                  pick = wantYes ? yesOpt : noOpt;
                  prevCampaignHeardYes = (pick === yesOpt);
                } else if (noOpt) {
                  pick = noOpt;
                  prevCampaignHeardYes = false;
                } else {
                  const nonEtc = visGrp.filter(r => !/기타/.test((r.closest('label, span, div')?.innerText || '').trim()));
                  const pool = nonEtc.length > 0 ? nonEtc : visGrp;
                  pick = pool[hSeed % pool.length];
                }
              }
              if (pick) {
                const lb = pick.closest('label') || (pick.id ? document.querySelector(`label[for="${CSS.escape(pick.id)}"]`) : null);
                if (pick.offsetParent !== null) pick.click();
                else if (lb && lb.offsetParent !== null) lb.click();
                else pick.click();
                pick.checked = true;
                pick.dispatchEvent(new Event('change', { bubbles: true }));
                if (typeof window.$ !== 'undefined') window.$(pick).prop('checked', true).trigger('change');
              }
            }
            gIdx++;
          }
        }, { sNum: Math.floor(rng() * 997) + seq * 17, hasExp: ngoHasExp, topBrand: ngoTopBrand, respAge: age, isRetryNgo: sameScreenStuckCount >= 1 });

        await surveyPage.waitForTimeout(450);
        await clickNextButton(activeTarget);
        continue;
      }

      // [KBPI_DIAG_* 특수 블록] 가정용보일러 · 신용카드 · 자동차배터리 세부진단 (문항별 정밀 정합성 + 간결한 일상 주관식)
      if (info.screenType === 'KBPI_DIAG_SPECIAL') {
        emitLog(`[특수 진단 블록: ${info.qNameAttr}] 조건부 문항 정합성 기반 순차 응답...`, 'info', 'DIAG');
        const diagCatName = resolveDiagCategoryName(info.qNameAttr) || info.categoryName || '';
        const qUpper = String(info.qNameAttr || '').toUpperCase();
        const diagType = (qUpper.includes('CARD') || qUpper.includes('--320')) ? 'CARD'
          : (qUpper.includes('BOILER') || qUpper.includes('--280')) ? 'BOILER'
          : (qUpper.includes('BATTERY') || qUpper.includes('--300')) ? 'BATTERY'
          : '';
        const rawDiagReasons = (diagCatName
          ? buildCategoryReasonPools(diagCatName).positive
          : KBPI_DIAG_OPEN_TEXT_POOL).map(humanizeKbpiSubjectiveText).filter(Boolean);
        const diagOpenPool = [
          ...rawDiagReasons.filter(r => !respondentUsedReasons.has(r) && !respondentUsedReasonStems.has(extractKbpiReasonStem(r))),
          ...rawDiagReasons.filter(r => !respondentUsedReasons.has(r)),
          ...rawDiagReasons
        ];
        const usedDiagOpenTexts = await activeTarget.evaluate(async ({ isBoilerSkip, respAge, sNum, openPool, diagType }) => {
          const waitMs = (ms) => new Promise(res => setTimeout(res, ms));
          const box = Array.from(document.querySelectorAll('[question-name^="KBPI_DIAG_"]')).find(el => el.offsetParent !== null) || document;
          const usedTexts = [];

          const cardOneWordImpressions = [
            '세련됨', '세련된', '깔끔함', '깔끔하다', '심플함', '심플하다', '모던함', '감각적',
            '트렌디함', '트렌디한', '트렌디하다', '산뜻함', '고급스러움', '고급스럽다', '프리미엄',
            '친근함', '친근하다', '친근한', '친숙하다', '익숙하다', '단정함', '단정하다', '반듯한',
            '실용적', '유용하다', '스마트함', '차분함', '차분하다', '도시적', '차별적', '혁신적인', '혁신적',
            '신선하다', '경쾌하다', '상쾌하다', '인상적', '인상적이다', '인상 깊다', '섬세한',
            '화사함', '깔끔한 느낌', '믿음직함', '믿을 만하다', '무난하다', '보통이다', '평범하다'
          ];
          const cardNoneAnswers = ['없다', '없음', '특별히 없다', '특별히 없음'];
          const cardDesignExpectations = [
            '깔끔한 디자인', '심플한 색감', '질리지 않는 색상', '세련된 디자인',
            '고급스러운 느낌', '유행 안 타는 디자인', '심플하고 깔끔한 색', '단정한 색상',
            '세련된 무광 컬러', '깔끔한 로고', '눈에 잘 띄는 색감', '고급스러운 메탈 느낌',
            '차분한 색감', '심플한 무광 디자인', '지갑에 잘 어울리는 색', '군더더기 없이 깔끔한 것',
            '은은한 파스텔 톤', '깔끔하고 단정한 느낌', '고급스러운 블랙 톤', '오래 봐도 안 질리는 색'
          ];
          const cardShapeProposals = [
            '지금 형태가 편함', '기존 직사각형이 좋음', '미니 카드', '작은 사이즈 카드',
            '모서리가 둥근 카드', '얇고 가벼운 카드', '작은 정사각형 형태', '투명 카드',
            '열쇠고리형 작은 카드', '세로형 미니 카드', '핸드폰에 붙이기 좋은 얇은 카드',
            '지갑에 쏙 들어가는 얇은 카드', '지금 모양 그대로가 편하다.', '작고 가벼운 미니형',
            '슬림한 카드', '그립감 좋은 둥근 모서리 카드'
          ];
          const boilerChannelReasons = {
            dealer: [
              '집 근처라 바로 설치하기 편해서', '동네 매장이라 믿음이 가서.',
              '기사님께 직접 설명 듣고 설치할 수 있어서', '가까운 대리점이라 AS 문의하기 편해서.',
              '직접 상담받으니 믿음직스러워서', '설치와 사후 관리를 맡기기 든든해서.',
              '동네 대리점이 믿을 수 있어서.', '급할 때 바로 방문해 상담받기 좋아서'
            ],
            online: [
              '가격 비교가 쉽고 저렴해서.', '설치비 포함 가격과 후기를 보기 편해서',
              '온라인이 할인 혜택이 많아서.', '여러 모델 가격을 한눈에 비교할 수 있어서',
              '후기가 많아서 믿을 수 있어서.', '집에서 편하게 가격 비교하고 주문할 수 있어서',
              '카드 할인이 잘 돼서 합리적이라서.'
            ],
            hq: [
              '본사라 믿음이 간다.', '본사 정품 설치라 믿을 수 있어서.',
              '공식 접수라 설치와 AS가 확실해서', '본사 기사님이 직접 와서 믿음직스러워서.',
              '정품 보증과 사후 관리가 깔끔해서.', '본사 직영이라 안심이 돼서'
            ],
            mart: [
              '실물을 직접 보고 비교하기 편해서.', '여러 모델을 한자리에서 상담받기 좋아서',
              '카드 할인이나 무이자 혜택이 좋아서.', '대형 매장이라 믿음이 가서',
              '직접 보고 고를 수 있어 믿음직해서.'
            ],
            tv: [
              '설치 조건과 혜택을 비교하기 편해서', '무이자 할부와 혜택 구성이 괜찮아서.',
              '설명을 자세히 들어보고 신청할 수 있어서', '사은품과 할부 조건이 좋아서.',
              '방송으로 보증 조건을 확인해 믿음이 가서'
            ],
            interior: [
              '집 구조에 맞춰 바로 시공 상담받기 편해서', '설치와 배관 점검을 함께 맡기기 좋아서.',
              '공사하면서 같이 설치하기 편해서', '아는 설비 업체라 믿을 수 있어서.'
            ],
            fallback: [
              '상담과 설치가 간편하고 믿음이 가서.', '가격과 설치 조건이 합리적이라서',
              '믿고 맡길 수 있어서.', '설치와 AS가 편해 보여서'
            ]
          };

          const mixHash = (a, b = 0, c = 0) => {
            let h = (Number(a || 0) ^ Math.imul(Number(b || 0) + 1, 0x9e3779b1) ^ Math.imul(Number(c || 0) + 7, 0x85ebca6b)) >>> 0;
            h ^= h >>> 16;
            h = Math.imul(h, 0x7feb352d) >>> 0;
            h ^= h >>> 15;
            h = Math.imul(h, 0x846ca68b) >>> 0;
            h ^= h >>> 16;
            return h >>> 0;
          };

          const shuffleDet = (arr, seedVal) => {
            const copy = arr.slice();
            for (let i = copy.length - 1; i > 0; i--) {
              const j = mixHash(seedVal, i, copy.length) % (i + 1);
              const tmp = copy[i];
              copy[i] = copy[j];
              copy[j] = tmp;
            }
            return copy;
          };

          const getOptLabel = (el) => (el?.closest('label, span, td, div')?.innerText || '').replace(/\s+/g, ' ').trim();
          const getQuestionContext = (el) => {
            if (!el) return '';
            const diagSec = el.closest('[data-diag]');
            if (diagSec && diagSec !== box) {
              return (diagSec.innerText || '').replace(/\s+/g, ' ').slice(0, 260).trim();
            }
            let cur = el;
            while (cur && cur !== box && cur.parentElement && cur.parentElement !== box) {
              const t = (cur.innerText || '').replace(/\s+/g, ' ').trim();
              if (/^\d+(?:-\d+)?[\.\)]\s*\S/.test(t) && t.length <= 420) return t.slice(0, 260);
              const prev = (cur.previousElementSibling?.innerText || '').replace(/\s+/g, ' ').trim();
              if (/^\d+(?:-\d+)?[\.\)]\s*\S/.test(prev)) return `${prev} ${t}`.slice(0, 260);
              cur = cur.parentElement;
            }
            if (cur && cur !== box) {
              const prev = (cur.previousElementSibling?.innerText || '').replace(/\s+/g, ' ').trim();
              const selfT = (cur.innerText || '').replace(/\s+/g, ' ').trim();
              return `${prev} ${selfT}`.slice(0, 260);
            }
            return '';
          };

          const clickRadio = (r) => {
            if (!r) return;
            r.click();
            r.checked = true;
            r.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(r).prop('checked', true).trigger('change');
          };
          const checkCb = (cb) => {
            if (!cb || cb.checked) return;
            cb.click();
            cb.checked = true;
            cb.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(cb).prop('checked', true).trigger('change');
          };

          // 보일러(BOILER) ELIGIBLE 게이트: 부스터 유효 성인(만 18세 이상) 전원 '1'(예) 선택으로 10개 산업군 100% 응답 보장
          const eligRadios = Array.from(box.querySelectorAll('input[type="radio"][custom-save-name="ELIGIBLE"]'));
          if (eligRadios.length >= 2) {
            const wantCode = isBoilerSkip ? '2' : '1';
            const pickElig = eligRadios.find(r => r.value === wantCode) || eligRadios[0];
            clickRadio(pickElig);
            await waitMs(200);
            if (wantCode === '2') return usedTexts;

            const purRadios = Array.from(box.querySelectorAll('input[type="radio"][custom-save-name="PURCHASE"]'));
            const validPur = purRadios.filter(r => !/기타|없음|아니오/.test(getOptLabel(r)));
            const purBase = validPur.length > 0 ? validPur : purRadios;
            const pickPur = purBase[mixHash(sNum, 101, purBase.length) % Math.max(1, purBase.length)];
            if (pickPur) {
              clickRadio(pickPur);
              await waitMs(180);
            }
          }

          const selectedBySelectName = new Map();
          let pickedCardCharacterStyle = false;
          let batteryRocketAware = false;
          let batteryAgmKnow = false;

          // 조건부 섹션이 열릴 수 있으므로 최대 4회 반복 스윕
          for (let pass = 0; pass < 4; pass++) {
            // 1) 순위/일반 select 선행 처리 (응답자별 32-bit 해시 셔플 + BOILER 4-1 -> 4-2 및 7-1 -> 7-2 연동 보장)
            const sels = Array.from(box.querySelectorAll('select:not(:disabled)')).filter(s => s.offsetParent !== null);
            const chosenByPrefix = new Map();
            let selIdx = 0;
            for (const sel of sels) {
              selIdx++;
              const cName = sel.getAttribute('custom-save-name') || sel.name || '';
              const basePrefix = cName.replace(/_[12]$/, '');
              const prevVals = chosenByPrefix.get(basePrefix) || new Set();
              if (!sel.value) {
                const validOpts = Array.from(sel.options).filter(o =>
                  o.value !== '' &&
                  !prevVals.has(o.value) &&
                  !/선택|기타|정보탐색하지|없음/.test(o.text)
                );
                const shuffledOpts = shuffleDet(validOpts, mixHash(sNum, selIdx * 31, 17));
                const pickOpt = shuffledOpts[0] ||
                  Array.from(sel.options).find(o => o.value !== '' && !prevVals.has(o.value));
                if (pickOpt) {
                  sel.value = pickOpt.value;
                  sel.dispatchEvent(new Event('change', { bubbles: true }));
                  if (typeof window.$ !== 'undefined') window.$(sel).val(pickOpt.value).trigger('change');
                  prevVals.add(pickOpt.value);
                  chosenByPrefix.set(basePrefix, prevVals);
                }
              } else {
                prevVals.add(sel.value);
                chosenByPrefix.set(basePrefix, prevVals);
              }
              if (cName && sel.value) {
                const selTxt = (sel.options[sel.selectedIndex]?.text || '').replace(/\s+/g, ' ').trim();
                selectedBySelectName.set(cName.toUpperCase(), { value: String(sel.value), text: selTxt });
              }
            }

            // 2) 복수선택 체크박스 선행 처리 (BATTERY 1번 기업 인지도 -> 2번·8번 로케트 문항과 100% 정합 연동 + {3,6} 고정패턴 해소!)
            const allVisCbs = Array.from(box.querySelectorAll('input[type="checkbox"]:not(:disabled)')).filter(c => c.offsetParent !== null);
            const cbGroups = [];
            const diagSecs = Array.from(box.querySelectorAll('[data-diag]')).filter(sec => sec.offsetParent !== null);
            if (diagSecs.length > 0) {
              diagSecs.forEach(sec => {
                const cbs = Array.from(sec.querySelectorAll('input[type="checkbox"]:not(:disabled)')).filter(c => c.offsetParent !== null);
                if (cbs.length > 0) cbGroups.push(cbs);
              });
            }
            // [data-diag] 바깥에 있는 체크박스 그룹도 name prefix 기준으로 누락 없이 수집
            const coveredCbs = new Set(cbGroups.flat());
            const extraCbMap = new Map();
            allVisCbs.forEach(cb => {
              if (coveredCbs.has(cb)) return;
              const rawNm = cb.getAttribute('custom-save-name') || cb.name || '';
              const grpPref = rawNm.replace(/_?\d+$/, '') || '__cb_grp__';
              if (!extraCbMap.has(grpPref)) extraCbMap.set(grpPref, []);
              extraCbMap.get(grpPref).push(cb);
            });
            for (const g of extraCbMap.values()) {
              if (g.length > 0) cbGroups.push(g);
            }

            cbGroups.forEach((cbs, gIdx) => {
              const labelsJoined = cbs.map(c => getOptLabel(c)).join(' ');
              const isBatteryMakerGroup = diagType === 'BATTERY' && /세방전지|로케트/.test(labelsJoined) && /델코|아트라스/.test(labelsJoined);
              const isBatteryCategoryQ3 = diagType === 'BATTERY' && /자동차용배터리/.test(labelsJoined) && /산업용배터리/.test(labelsJoined);
              const isRocketWhereQ81 = diagType === 'BATTERY' && /야구장\s*광고|택시\s*광고/.test(labelsJoined);

              if (!cbs.some(c => c.checked)) {
                const validCbs = cbs.filter(c => !/기타|없음|모름|해당\s*없/.test(getOptLabel(c)));
                const pool = validCbs.length > 0 ? validCbs : cbs;
                const gHash = mixHash(sNum, gIdx * 43 + 11, pass);

                if (isBatteryMakerGroup) {
                  // 메이저(로케트·델코·아트라스·보쉬) 가중 셔플 후 2~4개 다양한 조합 선택
                  const majors = shuffleDet(pool.filter(c => /세방전지|로케트|델코|아트라스|보쉬/.test(getOptLabel(c))), gHash);
                  const minors = shuffleDet(pool.filter(c => !/세방전지|로케트|델코|아트라스|보쉬/.test(getOptLabel(c))), gHash ^ 0x55aa);
                  const ordered = [...majors, ...minors];
                  const wantCnt = Math.min(ordered.length, 2 + (gHash % 3)); // 2, 3, or 4개 분산
                  for (let k = 0; k < wantCnt; k++) checkCb(ordered[k]);
                } else if (isBatteryCategoryQ3) {
                  const autoCb = pool.find(c => /자동차용배터리/.test(getOptLabel(c))) || pool[0];
                  checkCb(autoCb);
                  if (gHash % 3 === 0) {
                    const extras = shuffleDet(pool.filter(c => c !== autoCb && /일반\s*건전지|모터사이클|산업용/.test(getOptLabel(c))), gHash);
                    if (extras[0]) checkCb(extras[0]);
                  }
                } else if (isRocketWhereQ81) {
                  // 세방전지 홈페이지보다는 야구장·택시·화물차·대리점 광고 위주 현실 선택 (1~2개)
                  const adPool = shuffleDet(pool.filter(c => !/공장/.test(getOptLabel(c))), gHash);
                  const base = adPool.length > 0 ? adPool : shuffleDet(pool, gHash);
                  const wantCnt = (gHash % 3 === 0 && base.length >= 2) ? 2 : 1;
                  for (let k = 0; k < wantCnt; k++) checkCb(base[k]);
                } else {
                  const shuffled = shuffleDet(pool, gHash);
                  const wantCnt = (pool.length >= 6) ? (1 + (gHash % 3)) : ((pool.length >= 4 && (gHash % 2 === 0)) ? 2 : 1);
                  for (let k = 0; k < Math.min(wantCnt, shuffled.length); k++) checkCb(shuffled[k]);
                }
              }

              if (isBatteryMakerGroup) {
                const rocketCb = cbs.find(c => /세방전지|로케트/.test(getOptLabel(c)));
                batteryRocketAware = Boolean(rocketCb?.checked);
              }
            });

            // 3) 라디오 그룹 (도메인별 전후 문항 100% 논리 정합 + 응답자별 독립 해시 분산)
            const radios = Array.from(box.querySelectorAll('input[type="radio"]:not(:disabled)'))
              .filter(r => r.offsetParent !== null || r.closest('label, div, td')?.offsetParent !== null);
            const radGroups = new Map();
            radios.forEach(r => {
              const k = r.getAttribute('custom-save-name') || r.name || '';
              if (!k) return;
              if (!radGroups.has(k)) radGroups.set(k, []);
              radGroups.get(k).push(r);
            });
            let radIdx = 0;
            for (const [grpKey, grp] of radGroups.entries()) {
              radIdx++;
              const grpUpper = grpKey.toUpperCase();
              const optTexts = grp.map(r => getOptLabel(r));
              const optJoined = optTexts.join(' ');
              const qCtxText = getQuestionContext(grp[0]);
              const rHash = mixHash(sNum, radIdx * 53 + 7, grpUpper.length);

              // [BOILER 4-2] '위의 문4-1. 보기 중 가장 믿을 만한 정보' -> 반드시 Q4_1_1 또는 Q4_1_2 중 하나와 일치!
              const isBoilerQ42 = diagType === 'BOILER' && (/(?:^|_)Q?4_2$/i.test(grpUpper) || /4-1.*보기\s*중|탐색한\s*정보.*믿을/.test(qCtxText));
              if (isBoilerQ42) {
                const s1 = selectedBySelectName.get('Q4_1_1');
                const s2 = selectedBySelectName.get('Q4_1_2');
                const allowed = [s1, s2].filter(Boolean);
                if (allowed.length > 0) {
                  const stripNum = (t) => String(t || '').replace(/^\d+\)\s*/, '').replace(/\s+/g, '').trim();
                  const matchRadio = (selInfo) => grp.find(r =>
                    String(r.value) === selInfo.value ||
                    (stripNum(selInfo.text) && stripNum(getOptLabel(r)).includes(stripNum(selInfo.text).slice(0, 8)))
                  );
                  const candRadios = allowed.map(matchRadio).filter(Boolean);
                  if (candRadios.length > 0 && !candRadios.some(r => r.checked)) {
                    const targetR = (candRadios.length >= 2 && (rHash % 4 === 0)) ? candRadios[1] : candRadios[0];
                    clickRadio(targetR);
                  }
                  if (candRadios.some(r => r.checked)) continue;
                }
              }

              if (grp.some(r => r.checked)) {
                const curR = grp.find(r => r.checked);
                const curLb = getOptLabel(curR);
                if (diagType === 'CARD' && (/(?:^|_)Q?3$/i.test(grpUpper) || optTexts.some(t => /캐릭터형/.test(t)))) {
                  pickedCardCharacterStyle = /캐릭터형/.test(curLb);
                }
                if (diagType === 'BATTERY' && (/(?:^|_)Q?6$/i.test(grpUpper) || (/안다/.test(optJoined) && /들어본\s*적/.test(optJoined)))) {
                  batteryAgmKnow = /(?:^|\)\s*)안다$/.test(curLb);
                }
                continue;
              }

              const nonEtc = grp.filter(r => !/기타/.test(getOptLabel(r)));
              const pool = nonEtc.length > 0 ? nonEtc : grp;
              const poolTexts = pool.map(r => getOptLabel(r));

              const isScale = pool.length >= 5 && (
                pool.every(r => /^\d+$/.test(String(r.value || ''))) &&
                poolTexts.some(t => /전혀|매우|보통|만족|그렇다|중요|경쟁력|영향|어울린|효과/.test(t))
              );
              let pick = null;

              if (diagType === 'BOILER' && (optTexts.some(t => /가스보일러/.test(t)) || /보일러\s*종류/.test(qCtxText))) {
                const gasOpt = pool.find(r => /가스보일러/.test(getOptLabel(r)));
                const elecOpt = pool.find(r => /전기보일러/.test(getOptLabel(r)));
                pick = ((rHash % 14 === 0) && elecOpt) ? elecOpt : (gasOpt || pool[0]);
              } else if (diagType === 'BOILER' && (/구입에\s*관여한\s*경험/.test(optJoined) || /구입.*경험이\s*있음/.test(optJoined))) {
                const expOpt = pool.find(r => /구입\s*경험이\s*있음/.test(getOptLabel(r))) || pool[0];
                pick = expOpt;
              } else if (diagType === 'BOILER' && (/(?:^|_)Q?5_2$/i.test(grpUpper) || /다른\s*브랜드.*선택하지\s*않/.test(qCtxText))) {
                const chosen51 = new Set([selectedBySelectName.get('Q5_1_1')?.value, selectedBySelectName.get('Q5_1_2')?.value].filter(Boolean));
                const diffPool = pool.filter(r => !chosen51.has(String(r.value)));
                const b52Pool = diffPool.length > 0 ? diffPool : pool;
                pick = b52Pool[rHash % b52Pool.length];
              } else if (diagType === 'CARD' && (optTexts.some(t => /캐릭터형/.test(t)) || /(?:^|_)Q?3$/i.test(grpUpper))) {
                const adultStyles = respAge >= 45 ? pool.filter(r => !/캐릭터형/.test(getOptLabel(r))) : pool;
                const stylePool = adultStyles.length > 0 ? adultStyles : pool;
                pick = stylePool[rHash % stylePool.length];
                pickedCardCharacterStyle = /캐릭터형/.test(getOptLabel(pick));
              } else if (diagType === 'CARD' && (/플레이트.*기억에\s*남는/.test(qCtxText) || /(?:^|_)Q?4$/i.test(grpUpper))) {
                const yesOpt = pool.find(r => /있음|예/.test(getOptLabel(r)));
                const noOpt = pool.find(r => /없음|아니오/.test(getOptLabel(r)));
                pick = ((rHash % 10) < 5 ? yesOpt : noOpt) || pool[rHash % pool.length];
              } else if (diagType === 'CARD' && (/나의\s*취향/.test(optJoined) || /(?:^|_)Q?10$/i.test(grpUpper))) {
                const likeOpt = pool.find(r => /취향이다/.test(getOptLabel(r)));
                const dislikeOpt = pool.find(r => /취향이\s*아니다/.test(getOptLabel(r)));
                pick = ((rHash % 8 === 0) && dislikeOpt) ? dislikeOpt : (likeOpt || pool[0]);
              } else if (diagType === 'CARD' && (optTexts.some(t => /캐릭터.*협업|캐릭터\s*디자인/.test(t)) || /(?:^|_)Q?13$/i.test(grpUpper))) {
                const q7R = Array.from(box.querySelectorAll('input[type="radio"]:checked'))
                  .find(r => /(?:^|_)Q?7$/i.test(r.getAttribute('custom-save-name') || r.name || ''));
                const q7VeryImp = q7R && String(q7R.value || '') === '5';
                if (pickedCardCharacterStyle) {
                  const posChar = pool.filter(r => /기대된다|만족한다|늘어났으면/.test(getOptLabel(r)));
                  pick = (posChar.length > 0 ? posChar : pool)[rHash % Math.max(1, posChar.length || pool.length)];
                } else {
                  const cPool = pool.filter(r => !/기대된다/.test(getOptLabel(r)) && (!q7VeryImp || !/혜택이\s*더\s*중요/.test(getOptLabel(r))));
                  const safePool = cPool.length > 0 ? cPool : pool;
                  pick = safePool[rHash % safePool.length];
                }
              } else if (diagType === 'BATTERY' && (/(?:^|_)Q?2$/i.test(grpUpper) || /로케트\s*배터리.*구입/.test(qCtxText))) {
                // 1번에서 세방전지(로케트)를 인지한 응답자만 로케트 구입경험 '예' 가능 (~45%), 미인지자는 100% '아니오'!
                const yesOpt = pool.find(r => /예|있다|있음/.test(getOptLabel(r)));
                const noOpt = pool.find(r => /아니오|없다|없음/.test(getOptLabel(r)));
                pick = (batteryRocketAware && (rHash % 10 < 4) ? yesOpt : noOpt) || noOpt || pool[0];
              } else if (diagType === 'BATTERY' && (/(?:^|_)Q?6$/i.test(grpUpper) || (/안다/.test(optJoined) && /들어본\s*적/.test(optJoined)))) {
                pick = pool[rHash % pool.length];
                batteryAgmKnow = /(?:^|\)\s*)안다$/.test(getOptLabel(pick));
              } else if (diagType === 'BATTERY' && (/(?:^|_)Q?7$/i.test(grpUpper) || /AGM.*구매하신/.test(qCtxText))) {
                // 6번 AGM 배터리를 '1) 안다'고 답한 경우에만 '예' 가능, '들어본 적 있다'/'모른다'면 100% '아니오'!
                const yesOpt = pool.find(r => /예|있다|있음/.test(getOptLabel(r)));
                const noOpt = pool.find(r => /아니오|없다|없음/.test(getOptLabel(r)));
                pick = (batteryAgmKnow && (rHash % 2 === 0) ? yesOpt : noOpt) || noOpt || pool[0];
              } else if (diagType === 'BATTERY' && (/(?:^|_)Q?8$/i.test(grpUpper) || /ROCKET\s*BOY|캐릭터.*보신/.test(qCtxText))) {
                // 1번 세방전지(로케트) 인지자 중 약 25%만 ROCKET BOY 캐릭터 인지('예'), 미인지자는 100% '아니오'!
                const yesOpt = pool.find(r => /예|있다|있음/.test(getOptLabel(r)));
                const noOpt = pool.find(r => /아니오|없다|없음/.test(getOptLabel(r)));
                pick = (batteryRocketAware && (rHash % 4 === 0) ? yesOpt : noOpt) || noOpt || pool[0];
              } else if (isScale) {
                const scaleNoUnknown = pool.filter(r => !/잘\s*알지\s*못|모른다/.test(getOptLabel(r)));
                const sBase = scaleNoUnknown.length >= 4 ? scaleNoUnknown : pool;
                const valNums = sBase.map(r => Number(r.value));
                const isAscending1ToN = valNums.every((n, i) => !isNaN(n) && n === i + 1);
                // 3점·4점·5점을 비대칭 가중(3점 25%, 4점 45%, 5점 30%)으로 섞어 응답자·문항별 척도 중복 원천 방지
                if (isAscending1ToN && sBase.length >= 5) {
                  const roll = rHash % 20;
                  const targetIdx = roll < 5 ? 2 : (roll < 14 ? 3 : 4);
                  pick = sBase[Math.min(sBase.length - 1, targetIdx)];
                } else {
                  const highPref = isAscending1ToN ? sBase.slice(Math.max(0, Math.floor(sBase.length * 0.4))) : sBase;
                  pick = highPref[rHash % Math.max(1, highPref.length)];
                }
              } else if (pool.length === 2) {
                const yesOpt = pool.find(r => /^(?:\d+\)\s*)?(예|있다|있음|보유)/.test(getOptLabel(r)));
                const noOpt = pool.find(r => /^(?:\d+\)\s*)?(아니오|없다|없음|미보유)/.test(getOptLabel(r)));
                if (yesOpt && noOpt) {
                  if (respAge <= 19 || /불만|고장|피해|문제|사고|불편|재구입\s*하셨/.test(qCtxText) || /TROUBLE|PROBLEM|FAIL/i.test(grpKey)) {
                    pick = noOpt;
                  } else if (/ELIG/i.test(grpKey)) {
                    pick = yesOpt;
                  } else {
                    pick = (rHash % 10 < 3) ? yesOpt : noOpt;
                  }
                } else {
                  pick = pool[rHash % pool.length];
                }
              } else {
                pick = pool[rHash % Math.max(1, pool.length)];
              }

              if (pick) clickRadio(pick);
            }

            // [BATTERY 양방향 안전장치] 혹시라도 2번(로케트 구입) 또는 8번(ROCKET BOY)에 '예'가 선택되어 있으면 1번 세방전지(로케트) 체크박스를 100% 강제 체크!
            if (diagType === 'BATTERY') {
              const anyRocketYes = Array.from(box.querySelectorAll('input[type="radio"]:checked')).some(r => {
                const nm = (r.getAttribute('custom-save-name') || r.name || '').toUpperCase();
                const qT = getQuestionContext(r);
                const isQ2orQ8 = /(?:^|_)Q?[28]$/i.test(nm) || /로케트\s*배터리|ROCKET\s*BOY/.test(qT);
                return isQ2orQ8 && /예|있다|있음/.test(getOptLabel(r));
              });
              if (anyRocketYes) {
                const rocketMakerCb = Array.from(box.querySelectorAll('input[type="checkbox"]:not(:disabled)'))
                  .find(c => c.offsetParent !== null && /세방전지|로케트\s*\)|\(로케트\)/.test(getOptLabel(c)));
                if (rocketMakerCb) {
                  checkCb(rocketMakerCb);
                  batteryRocketAware = true;
                }
              }
            }
            await waitMs(150);

            // 4) 주관식 텍스트 (문항 의미 100% 매칭: 카드 한단어 디자인/기대점/형태 제안['없다' 자연 혼합] & 보일러 1순위 구입처 이유)
            const q7Checked = Array.from(box.querySelectorAll('input[type="radio"]:checked'))
              .find(r => /(?:^|_)Q?7$/i.test(r.getAttribute('custom-save-name') || r.name || ''));
            const isCardDesignVeryImportant = q7Checked && String(q7Checked.value || '') === '5';
            const usedLocalTexts = new Set(usedTexts);
            let cardQ9UsedNone = false;
            box.querySelectorAll('input[type="text"]:not(:disabled), textarea:not(:disabled)').forEach((inp, tIdx) => {
              if (inp.offsetParent === null || inp.readOnly) return;
              const cName = (inp.getAttribute('custom-save-name') || inp.name || '').trim();
              if (/_ETC$/i.test(cName) || inp.closest('[data-other]')) return;
              const curVal = String(inp.value || '').trim();
              if (curVal) {
                if ((/(?:^|_)Q?9$/i.test(cName)) && /없다|없음/.test(curVal)) cardQ9UsedNone = true;
                return;
              }
              const qNearTxt = getQuestionContext(inp);
              const tHash = mixHash(sNum, tIdx * 37 + 19, cName.length);
              let customPool = null;
              if (diagType === 'CARD') {
                if (/(?:^|_)Q?5$/i.test(cName) || /한\s*단어/.test(qNearTxt)) {
                  customPool = cardOneWordImpressions;
                } else if (/(?:^|_)Q?9$/i.test(cName) || /기대되는\s*점/.test(qNearTxt)) {
                  const useNoneQ9 = !isCardDesignVeryImportant && (tHash % 10 < 3);
                  if (useNoneQ9) {
                    customPool = cardNoneAnswers;
                    cardQ9UsedNone = true;
                  } else {
                    customPool = cardDesignExpectations;
                  }
                } else if (/(?:^|_)Q?11$/i.test(cName) || /취향이\s*아닌/.test(qNearTxt)) {
                  customPool = [
                    '색상이 너무 평범해서', '디자인이 단조로워서', '로고 배치가 아쉬워서', '색감이 내 취향과 달라서',
                    '조금 딱딱해 보여서', '눈에 잘 안 띄어서', '무늬가 심심해서', '더 심플한 걸 좋아해서',
                    '색이 약간 어두워서', '평범한 느낌이라서', '특징이 잘 안 보여서', '취향이랑 좀 안 맞아서',
                    '다소 흔해 보여서', '색상이 너무 튀어서', '조금 복잡해 보여서', '무난하기만 해서',
                    '더 깔끔한 스타일을 선호해서', '색 배합이 어색해 보여서', '예전 카드 느낌이라서', '개성이 부족해 보여서',
                    '내 스타일이 아니라서', '조금 무거워 보여서', '산뜻한 느낌이 덜해서', '세련된 느낌이 부족해서',
                    '그냥 평범해 보여서', '차분한 톤을 더 좋아해서', '질릴 것 같은 디자인이라', '포인트가 부족해서',
                    '글씨와 그림 배치가 복잡해서', '고급스러운 느낌이 덜해서', '비슷비슷해 보여서', '특별한 매력이 안 느껴져서'
                  ];
                } else if (/(?:^|_)Q?12$/i.test(cName) || /실물\s*카드\s*형태|도형\s*형태/.test(qNearTxt)) {
                  const useNoneQ12 = !cardQ9UsedNone && (tHash % 10 < 5);
                  customPool = useNoneQ12 ? cardNoneAnswers : cardShapeProposals;
                }
              } else if (diagType === 'BOILER' && (/(?:^|_)Q?7_2$/i.test(cName) || /구입\s*장소.*이유/.test(qNearTxt))) {
                const ch1Text = selectedBySelectName.get('Q7_1_1')?.text || '';
                if (/대리점/.test(ch1Text)) customPool = boilerChannelReasons.dealer;
                else if (/인터넷|쇼핑몰|온라인/.test(ch1Text)) customPool = boilerChannelReasons.online;
                else if (/본사|홈페이지|콜센터/.test(ch1Text)) customPool = boilerChannelReasons.hq;
                else if (/할인마트|전문점|백화점/.test(ch1Text)) customPool = boilerChannelReasons.mart;
                else if (/홈쇼핑/.test(ch1Text)) customPool = boilerChannelReasons.tv;
                else if (/설비|인테리어/.test(ch1Text)) customPool = boilerChannelReasons.interior;
                else customPool = boilerChannelReasons.fallback;
              }

              const activePool = ((Array.isArray(customPool) && customPool.length > 0) ? customPool : openPool)
                .map(s => String(s || '').replace(/[.]+$/g, '').trim())
                .filter(Boolean);
              let pickedTxt = '';
              for (let off = 0; off < activePool.length; off++) {
                const cand = activePool[(tHash + off) % activePool.length];
                if (cand && !usedLocalTexts.has(cand)) {
                  pickedTxt = cand;
                  break;
                }
              }
              if (!pickedTxt) pickedTxt = activePool[tHash % Math.max(1, activePool.length)] || '없다';
              pickedTxt = String(pickedTxt).replace(/[.]+$/g, '').trim();
              usedLocalTexts.add(pickedTxt);
              usedTexts.push(pickedTxt);
              inp.value = pickedTxt;
              inp.dispatchEvent(new Event('input', { bubbles: true }));
              inp.dispatchEvent(new Event('change', { bubbles: true }));
              if (typeof window.$ !== 'undefined') window.$(inp).val(inp.value).trigger('input').trigger('change');
            });
            await waitMs(150);
          }
          return usedTexts;
        }, { isBoilerSkip: age <= 17, respAge: age, sNum: (Math.floor(rng() * 0x7fffffff) ^ Math.imul(seq, 2654435761)) >>> 0, openPool: diagOpenPool, diagType });

        if (Array.isArray(usedDiagOpenTexts)) {
          usedDiagOpenTexts.forEach((txt) => {
            if (txt) {
              respondentUsedReasons.add(txt);
              const st = extractKbpiReasonStem(txt);
              if (st) respondentUsedReasonStems.add(st);
            }
          });
        }

        await surveyPage.waitForTimeout(420);
        await clickNextButton(activeTarget);
        continue;
      }

      // =========================================================================
      // [요구사항 3.1] DQ1 정보 습득 경로(2개 응답): '생성형 AI' · '신문/잡지/카탈로그' · '기타' 제외 랜덤 2개 선택
      // =========================================================================
      if (info.screenType === 'DQ1_INFO_SOURCE') {
        const availableOpts = await activeTarget.evaluate(() => {
          const box = document.querySelector('[question-name="DQ1"]') || document;
          return Array.from(box.querySelectorAll('input[type="checkbox"]:not(:disabled)'))
            .filter(cb => cb.offsetParent !== null || cb.closest('label, div')?.offsetParent !== null)
            .map(cb => ({
              akey: cb.getAttribute('akey') || cb.value || '',
              name: cb.name || '',
              label: (cb.closest('label, li, div')?.innerText || '').replace(/\s+/g, ' ').trim()
            }));
        });

        const pickedTwo = pickKbpiDq1Keys(availableOpts, rng);
        const targetAkeys = pickedTwo.map(o => String(o.akey));

        await activeTarget.evaluate(async ({ akeys }) => {
          const waitMs = (ms) => new Promise(res => setTimeout(res, ms));
          const box = document.querySelector('[question-name="DQ1"]') || document;
          const cbs = Array.from(box.querySelectorAll('input[type="checkbox"]:not(:disabled)'));

          for (const cb of cbs) {
            if (cb.checked) {
              cb.click();
              if (cb.checked) {
                cb.checked = false;
                if (typeof window.$ !== 'undefined') window.$(cb).prop('checked', false).trigger('change');
              }
            }
          }
          await waitMs(100);

          for (const ak of akeys) {
            const cb = cbs.find(c => String(c.getAttribute('akey') || c.value) === String(ak));
            if (cb && !cb.checked) {
              cb.click();
              cb.checked = true;
              cb.dispatchEvent(new Event('change', { bubbles: true }));
              if (typeof window.$ !== 'undefined') window.$(cb).prop('checked', true).trigger('change');
              await waitMs(90);
            }
          }
        }, { akeys: targetAkeys });

        emitLog(
          `[DQ1 정보습득 경로 (3.1)] 생성형 AI·신문잡지·기타 제외 랜덤 2개 선택 완료 ➔ [${pickedTwo.map(x => x.label).join(', ')}]`,
          'info',
          'DQ1'
        );
        await surveyPage.waitForTimeout(420);
        await clickNextButton(activeTarget);
        continue;
      }

      // =========================================================================
      // [요구사항 3.2] ZQ1 ~ ZQ5_2 통계처리 배경변인: 구글 스프레드시트 데이터 기반 순차 자동 선택
      // =========================================================================
      if (info.screenType === 'ZQ_DEMOGRAPHICS') {
        const zqPlan = resolveKbpiZqAnswers({
          ...slotData,
          ...demoEnriched,
          age,
          ageGroup
        });

        const zqApplied = await activeTarget.evaluate(async ({ plan }) => {
          const waitMs = (ms) => new Promise(res => setTimeout(res, ms));
          const pickedLabels = [];

          const selectZqRadio = async (qName, akey, etcText = '') => {
            const box = document.querySelector(`[question-name="${qName}"]`) || document;
            let r = box.querySelector(`input[type="radio"][qname="${qName}"][akey="${akey}"]`) ||
              box.querySelector(`input[type="radio"][akey="${akey}"]`);

            // ZQ5_2에서 [ZQ5_1=1](1인가구) HIDE 조건으로 해당 보기가 숨겨진 경우 5번(해당사항 없음) 안전 폴백
            if (qName === 'ZQ5_2' && (!r || r.disabled || (r.offsetParent === null && r.closest('label, div')?.offsetParent === null))) {
              r = box.querySelector('input[type="radio"][qname="ZQ5_2"][akey="5"]') ||
                Array.from(box.querySelectorAll('input[type="radio"]:not(:disabled)')).pop();
            }

            if (r && !r.disabled) {
              if (!r.checked) r.click();
              r.checked = true;
              r.dispatchEvent(new Event('change', { bubbles: true }));
              if (typeof window.$ !== 'undefined') window.$(r).prop('checked', true).trigger('change');

              if (etcText) {
                await waitMs(80);
                const etcInp = box.querySelector('input[data-column="TEXT_1"], input.input-etc, input[type="text"]');
                if (etcInp && !etcInp.disabled) {
                  etcInp.value = etcText;
                  etcInp.dispatchEvent(new Event('input', { bubbles: true }));
                  etcInp.dispatchEvent(new Event('change', { bubbles: true }));
                  if (typeof window.$ !== 'undefined') window.$(etcInp).val(etcText).trigger('input').trigger('change');
                }
              }

              const lb = (r.closest('label, li, div')?.innerText || '').replace(/\s+/g, ' ').trim();
              pickedLabels.push(`${qName}=${lb || akey}`);
            }
          };

          await selectZqRadio('ZQ1', plan.zq1Key);
          await waitMs(130);
          await selectZqRadio('ZQ2', plan.zq2Key);
          await waitMs(130);
          await selectZqRadio('ZQ3', plan.zq3Key, plan.zq3EtcText);
          await waitMs(130);
          await selectZqRadio('ZQ4', plan.zq4Key);
          await waitMs(130);
          await selectZqRadio('ZQ5', plan.zq5Key);
          await waitMs(130);
          await selectZqRadio('ZQ5_1', plan.zq5_1Key);
          await waitMs(220); // ZQ5_2 DYNAMIC_REMAKE 반영 대기
          await selectZqRadio('ZQ5_2', plan.zq5_2Key);
          await waitMs(120);

          return pickedLabels;
        }, { plan: zqPlan });

        emitLog(
          `[통계 배경변인 ZQ1~ZQ5_2 (3.2 시트기반)] [${zqApplied.join(' | ')}] 선택 완료`,
          'info',
          'ZQ1_5'
        );
        await surveyPage.waitForTimeout(450);
        await clickNextButton(activeTarget);
        continue;
      }

      // =========================================================================
      // [요구사항 3.3] ZQ6 한국능률협회컨설팅 패널 가입 의향: 전원 '없다(akey=2)' 선택 + 완료 직전 안전 대기
      // =========================================================================
      if (info.screenType === 'ZQ6_PANEL_INTENT') {
        await activeTarget.evaluate(({ forceClick }) => {
          const box = document.querySelector('[question-name="ZQ6"]') || document;
          const noRadio = box.querySelector('input[type="radio"][qname="ZQ6"][akey="2"]') ||
            Array.from(box.querySelectorAll('input[type="radio"]:not(:disabled)'))
              .find(r => /없다|아니오/.test((r.closest('label, li, div')?.innerText || (r.id ? document.querySelector(`label[for="${CSS.escape(r.id)}"]`)?.innerText : '') || '').trim())) ||
            box.querySelectorAll('input[type="radio"]:not(:disabled)')[1];
          if (noRadio) {
            const forLb = noRadio.id ? document.querySelector(`label[for="${CSS.escape(noRadio.id)}"]`) : null;
            const dirLb = noRadio.closest('label');
            const visLb = (forLb?.offsetParent !== null ? forLb : null) || (dirLb?.offsetParent !== null ? dirLb : null);
            if (!noRadio.checked || forceClick) {
              if (visLb) visLb.click();
              if (!noRadio.checked) noRadio.click();
            }
            noRadio.checked = true;
            noRadio.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(noRadio).prop('checked', true).trigger('change');
          }
        }, { forceClick: sameScreenStuckCount > 0 });

        emitLog('[패널 가입 의향 ZQ6 (3.3)] "없다(2)" 선택 완료!', 'info', 'ZQ6');

        const effectiveSafeWait = Boolean(safetyGuard) || stopAtStep === 'FINAL_GATE';
        const totalSec = mainSurveyStartMs ? Math.round((Date.now() - mainSurveyStartMs) / 1000) : 0;
        const durText = totalSec > 0
          ? ` [소요시간: ${Math.floor(totalSec / 60)}분 ${String(totalSec % 60).padStart(2, '0')}초]`
          : '';

        if (effectiveSafeWait) {
          await captureCurrentStepSnapshot(activeTarget, '완료직전 안전대기 (ZQ6)');
          await finalizeSessionMedia();
          emitLog(
            `🛡️ [완료 직전 안전 대기] #${seq} ${respondentName} — 마지막 문항 ZQ6("없다")까지 모든 응답 입력을 마치고 최종 제출 직전(${info.progressPct || 100}%)에서 안전 정지했습니다!${durText}`,
            'info',
            'SAFE_WAIT'
          );
          return {
            success: true,
            safetyStopped: true,
            stoppedAt: 'FINAL_GATE',
            statusLabel: '완료직전 대기(ZQ6)',
            quotaStatus: 'pilot_done',
            progress: '99%',
            categoryConfigs,
            gps,
            surveyDistrict,
            surveyDong,
            capturedSteps,
            videoUrl: finalVideoUrl
          };
        }

        await surveyPage.waitForTimeout(550);
        await captureCurrentStepSnapshot(activeTarget, '최종 제출 직전 (ZQ6)');
        await rawClickNextButton(activeTarget);
        for (let cWait = 0; cWait < 18; cWait++) {
          if (surveyPage.isClosed()) {
            await finalizeSessionMedia();
            emitLog(`🎉 [설문 최종 완료] #${seq} ${respondentName} (${uid}) 100% 최종 제출 완료(창 자동 닫힘 확인)!${durText}`, 'info', 'DONE');
            return {
              success: true,
              completed: true,
              statusLabel: '완료',
              quotaStatus: 'completed',
              progress: '100%',
              categoryConfigs,
              gps,
              surveyDistrict,
              surveyDong,
              capturedSteps,
              videoUrl: finalVideoUrl
            };
          }
          await surveyPage.waitForTimeout(450).catch(err => {
            if (!surveyPage.isClosed()) emitLog(`완료 대기 타이머 경고: ${err.message}`, 'warn');
          });
          if (surveyPage.isClosed()) continue;
          const postTarget = await resolveActiveSurveyFrame(surveyPage).catch(err => {
            if (!surveyPage.isClosed()) emitLog(`완료 후 프레임 조회 경고: ${err.message}`, 'warn');
            return null;
          });
          if (!postTarget) continue;
          const postInfo = await classifyCurrentScreen(postTarget).catch(err => {
            if (!surveyPage.isClosed()) emitLog(`완료 후 화면 판별 경고: ${err.message}`, 'warn');
            return { screenType: 'LOADING' };
          });
          if (postInfo.screenType === 'COMPLETED' || postInfo.screenType === 'CAPI_LIST_PENDING') {
            await finalizeSessionMedia();
            emitLog(`🎉 [설문 최종 완료] #${seq} ${respondentName} (${uid}) 100% 최종 제출 완료!${durText}`, 'info', 'DONE');
            return {
              success: true,
              completed: true,
              statusLabel: '완료',
              quotaStatus: 'completed',
              progress: '100%',
              categoryConfigs,
              gps,
              surveyDistrict,
              surveyDong,
              capturedSteps,
              videoUrl: finalVideoUrl
            };
          }
        }
        continue;
      }

      // [종료 안내 화면 / 0컨트롤 완료 관문] Rule 10 안전 대기 (safetyGuard 활성 시에만 정지, 해제 시 최종 완료 제출)
      if (info.screenType === 'FINAL_SUBMIT_GATE' || (seenCategoriesOrder.length >= 1 && info.visibleControlCount === 0)) {
        if (Boolean(safetyGuard) || stopAtStep === 'FINAL_GATE') {
          await captureCurrentStepSnapshot(activeTarget, `완료직전 안전대기 (${info.qNameAttr || info.screenType})`);
          await finalizeSessionMedia();
          emitLog(
            `🛡️ [완료 직전 안전 대기] #${seq} ${respondentName} — 종료 직전 관문(${info.qNameAttr || info.screenType}, ${info.progressPct || 99}%)에서 안전 정지했습니다.`,
            'info',
            'SAFE_WAIT'
          );
          return {
            success: true,
            safetyStopped: true,
            stoppedAt: 'FINAL_GATE',
            statusLabel: `완료직전 대기(${info.progressPct || 99}%)`,
            quotaStatus: 'pilot_done',
            progress: `${info.progressPct || 99}%`,
            categoryConfigs,
            gps,
            surveyDistrict,
            surveyDong,
            capturedSteps,
            videoUrl: finalVideoUrl
          };
        }
        await activeTarget.evaluate(() => {
          const finBtn = Array.from(document.querySelectorAll('#next, button, input[type="button"], input[type="submit"], a'))
            .find(el => el.offsetParent !== null && !el.disabled && /(조사\s*완료|설문\s*완료|최종\s*제출|완료하기|설문\s*종료|다음|확인)/.test((el.innerText || el.value || '').trim()));
          if (finBtn) finBtn.click();
        }).catch(err => emitLog(`최종 제출 버튼 클릭 경고: ${err.message}`, 'warn'));
        await surveyPage.waitForTimeout(800).catch(err => {
          if (!surveyPage.isClosed()) emitLog(`최종 제출 대기 경고: ${err.message}`, 'warn');
        });
        if (surveyPage.isClosed()) {
          await finalizeSessionMedia();
          return {
            success: true,
            completed: true,
            statusLabel: '완료',
            quotaStatus: 'completed',
            progress: '100%',
            categoryConfigs,
            gps,
            surveyDistrict,
            surveyDong,
            capturedSteps,
            videoUrl: finalVideoUrl
          };
        }
        continue;
      }

      // [기타 미분류 일반 문항 폴백]
      await activeTarget.evaluate(async ({ seedNum }) => {
        const waitMs = (ms) => new Promise(res => setTimeout(res, ms));
        const isForbidden = (txt) => /(^|\s)기타(\s|$)|모름|거절|무응답/.test(txt);
        const visQBox = Array.from(document.querySelectorAll('[question-type]')).filter(el => el.offsetParent !== null).pop() || document.body;

        const radios = Array.from(visQBox.querySelectorAll('input[type="radio"]')).filter(r => !r.disabled && r.offsetParent !== null);
        const groups = new Map();
        for (const r of radios) {
          if (!groups.has(r.name)) groups.set(r.name, []);
          groups.get(r.name).push(r);
        }
        for (const grp of groups.values()) {
          if (grp.some(r => r.checked)) continue;
          const valid = grp.filter(r => !isForbidden((r.closest('label, li, tr, td, div')?.innerText || '').trim()));
          const pick = valid[seedNum % Math.max(1, valid.length)] || grp[0];
          if (pick) {
            pick.click();
            pick.checked = true;
            pick.dispatchEvent(new Event('change', { bubbles: true }));
            if (typeof window.$ !== 'undefined') window.$(pick).prop('checked', true).trigger('change');
            await waitMs(80);
          }
        }
      }, { seedNum: Math.floor(rng() * 1000) });

      await surveyPage.waitForTimeout(450);
      const clickedBtn = await clickNextButton(activeTarget);
      if (!clickedBtn && stopAtStep === 'FINAL_GATE') {
        await finalizeSessionMedia();
        return {
          success: true,
          safetyStopped: true,
          stoppedAt: 'FINAL_GATE',
          statusLabel: '완료직전 대기',
          quotaStatus: 'pilot_done',
          progress: `${info.progressPct || 99}%`,
          categoryConfigs,
          gps,
          surveyDistrict,
          surveyDong,
          capturedSteps,
          videoUrl: finalVideoUrl
        };
      }
    }

    throw new Error('최대 단계 반복 횟수(450회)를 초과했습니다.');
  } catch (err) {
    if (htmlInspectionDump) {
      htmlInspectionDump.finalOutcome = { success: false, error: err.message };
    }
    await finalizeSessionMedia();
    emitLog(`[K-BPI 실행 오류] ${err.message}`, 'error', 'ERROR');
    return {
      success: false,
      error: err.message,
      categoryConfigs,
      gps,
      surveyDistrict,
      surveyDong,
      capturedSteps,
      videoUrl: finalVideoUrl
    };
  } finally {
    if (htmlInspectionDump && captureHtmlDumpPath) {
      try {
        htmlInspectionDump.seenCategories = seenCategoriesOrder;
        htmlInspectionDump.alertHistory = alertHistory;
        htmlInspectionDump.categoryConfigs = categoryConfigs;
        if (!htmlInspectionDump.finalOutcome) {
          htmlInspectionDump.finalOutcome = { success: true, note: '안전 대기 지점 도달 및 캡처 완료' };
        }
        const dumpDir = path.dirname(captureHtmlDumpPath);
        if (!fs.existsSync(dumpDir)) fs.mkdirSync(dumpDir, { recursive: true });
        writeJsonAtomicSync(captureHtmlDumpPath, htmlInspectionDump);
        emitLog(`[HTML 구조 분석 저장 완료] 총 ${htmlInspectionDump.screens.length}개 화면 · 네트워크 패킷 ${htmlInspectionDump.networkJoinPayloads.length}건 저장됨`, 'info', 'HTML_DUMP');
      } catch (dumpErr) {
        console.warn('[K-BPI HTML 분석 리포트 저장 경고]', dumpErr.message);
      }
    }
    if (!ownsBrowser && openedSurveyTab) {
      await openedSurveyTab.close().catch(e => console.warn('[K-BPI 공유세션 탭 닫기 경고]', e.message));
    }
    if (ownsBrowser && (context || browser)) {
      await finalizeSessionMedia();
    }
  }
}

/**
 * [150명 고속 일괄 신상명세 등록 & 배정 브랜드 전수 스캔 엔진]
 * - CAPI 포털에 단 1회 로그인한 뒤 공유 브라우저 세션에서 대상 슬롯들을 순차 진입하여
 *   GP1(GPS) -> WOKERD_DUP(신상명세 확인) -> SQ1~SQ3 -> M_CHECK(노원구/남동구)까지만 수행하고
 *   배정된 18~20개 브랜드 목록(INDUSTRY_ORDER)을 스캔한 직후 탭을 닫아 고속으로 처리합니다.
 */
export async function scanKmacKbpiBrandsBatch({
  campaign = null,
  targets = [],
  policy: rawPolicy = {},
  shouldStop = () => false,
  onItemDone = async () => {},
  onProgress = () => {}
} = {}) {
  const policy = {
    ...DEFAULT_KBPI_POLICY,
    ...(campaign?.kbpiPolicy || campaign?.masterBaseline?.policy || {}),
    ...(rawPolicy || {})
  };
  const loginId = String(campaign?.loginId || KBPI_DEFAULT_LOGIN_ID).trim();
  const loginPw = String(campaign?.loginPw || loginId).trim();
  const effectiveProxy = policy.proxyServer || process.env.KBPI_PROXY_SERVER || '';

  let browser = null;
  let scannedSuccessCount = 0;
  let skippedAlreadyScannedCount = 0;
  let failCount = 0;

  const emitBatch = (message, level = 'info', step = 'SCAN_BATCH', extra = {}) => {
    onProgress({ step, message, level, ...extra });
  };

  try {
    browser = await launchChromium({
      headless: true,
      args: ['--ignore-certificate-errors'],
      ...(effectiveProxy ? { proxy: { server: effectiveProxy } } : {})
    });

    const createSharedSession = async () => {
      const context = await browser.newContext({
        viewport: { width: 1400, height: 920 },
        locale: 'ko-KR',
        timezoneId: 'Asia/Seoul',
        geolocation: { latitude: 37.654192, longitude: 127.056794, accuracy: 14 },
        permissions: ['geolocation'],
        ignoreHTTPSErrors: true
      });
      const rootPage = await context.newPage();
      const attachDialog = (pg) => {
        pg.on('dialog', async (dialog) => {
          const msg = dialog.message() || '';
          emitBatch(`[설문 알림] 🔔 "${msg}"`, 'warn', 'ALERT');
          await dialog.accept().catch(e => console.warn('[Dialog 수락 경고]', e.message));
        });
      };
      attachDialog(rootPage);
      context.on('page', newPg => attachDialog(newPg));

      const listPage = await loginAndEnterKbpiCapiList({
        context,
        page: rootPage,
        loginId,
        loginPw,
        emitLog: (m, lv) => emitBatch(m, lv, 'LOGIN')
      });
      return { context, listPage };
    };

    let sharedSession = await createSharedSession();

    const resetListPageToFirst = async (lp) => {
      const curU = lp.url() || '';
      if (/[?&]PAGE=([2-9]|\d{2,})\b/i.test(curU)) {
        const p1Url = curU.replace(/([?&]PAGE=)\d+/i, '$11');
        await lp.goto(p1Url, { waitUntil: 'domcontentloaded', timeout: 20000 }).catch(err => {
          console.warn('[K-BPI 1페이지 URL 복귀 경고]', err.message);
        });
        await lp.waitForTimeout(1200);
        return;
      }
      await lp.evaluate(() => {
        const p1 = document.querySelector('.pagination .page-link[data-page="1"], .paging a[data-page="1"], a[data-page="1"], button[data-page="1"]') ||
          Array.from(document.querySelectorAll('nav button, nav a, ul li button, ul li a, .pagination button, .pagination a, button, a'))
            .find(el => !el.closest('table') && el.offsetParent !== null && (el.innerText || '').trim() === '1');
        if (p1 && !p1.closest('.active')) {
          p1.click();
        }
      }).catch(err => console.warn('[K-BPI 1페이지 복귀 경고]', err.message));
      await lp.waitForTimeout(750);
    };

    const collectFreshAssignedUids = async (lp) => {
      const uids = new Set();
      try {
        await lp.evaluate(() => {
          const selects = Array.from(document.querySelectorAll('select'));
          for (const sel of selects) {
            const opts = Array.from(sel.options || []);
            const best = ['500', '300', '200', '100']
              .map(v => opts.find(o => o.value === v || new RegExp(`^${v}(개|건|\\b)`).test((o.textContent || '').trim())))
              .find(Boolean);
            if (best && sel.value !== best.value) {
              sel.value = best.value;
              sel.dispatchEvent(new Event('change', { bubbles: true }));
              return true;
            }
          }
          return false;
        }).catch(err => console.warn('[K-BPI 할당 UID 조회 페이지확장 경고]', err.message));
        await lp.waitForTimeout(1200);

        for (let pg = 1; pg <= 6; pg++) {
          const snap = await lp.evaluate(({ targetNextPg }) => {
            const freshList = [];
            const trs = Array.from(document.querySelectorAll('table tbody tr')).filter(tr => !tr.closest('thead'));
            for (const tr of trs) {
              const txt = (tr.innerText || '').replace(/\s+/g, ' ').trim();
              const uidMatch = txt.match(/Q\d{8,}/);
              if (!uidMatch) continue;
              const hasStartBtn = Array.from(tr.querySelectorAll('button, a, input[type="button"]'))
                .some(b => /^(시작|조사\s*시작)$/.test((b.innerText || b.value || '').trim()));
              const tds = Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').trim());
              if (hasStartBtn || tds.includes('할당')) {
                freshList.push(uidMatch[0]);
              }
            }
            document.querySelectorAll('[data-kbpi-fresh-pg]').forEach(el => el.removeAttribute('data-kbpi-fresh-pg'));
            const nextBtn = Array.from(
              document.querySelectorAll('nav button, nav a, ul li button, ul li a, .pagination button, .pagination a, .paging button, .paging a, button, a')
            ).find(el => !el.closest('table') && el.offsetParent !== null && !el.disabled && (el.innerText || '').trim() === String(targetNextPg));
            if (nextBtn) nextBtn.setAttribute('data-kbpi-fresh-pg', '1');
            return { freshList, hasNext: Boolean(nextBtn) };
          }, { targetNextPg: pg + 1 });

          for (const u of (snap.freshList || [])) uids.add(u);
          if (!snap.hasNext) break;
          await lp.evaluate(() => {
            const el = document.querySelector('[data-kbpi-fresh-pg="1"]');
            if (el) el.click();
          });
          await lp.waitForTimeout(1100);
        }
        await resetListPageToFirst(lp);
      } catch (scanUidErr) {
        console.warn('[K-BPI 할당 슬롯 사전 조회 경고]', scanUidErr.message);
      }
      return uids;
    };

    const capiFreshAssignedUids = await collectFreshAssignedUids(sharedSession.listPage);
    const accProf = resolveKbpiSeoulProfile(loginId);
    let learnedSessionDistrict = '';
    const learnedSessionDongs = [];

    for (let i = 0; i < targets.length; i++) {
      if (shouldStop()) {
        emitBatch('사용자에 의해 신상명세 등록 및 브랜드 스캔 배치가 안전하게 중지되었습니다.', 'warn', 'STOPPED');
        break;
      }

      const item = targets[i];
      if (accProf?.allowAnyCityDistrict && learnedSessionDistrict && !String(item.region || '').includes('인천')) {
        item.surveyDistrict = learnedSessionDistrict;
        if (learnedSessionDongs.length > 0) {
          item.surveyDong = learnedSessionDongs[i % learnedSessionDongs.length];
        } else {
          item.surveyDong = '';
        }
      }
      const seq = Number(item.seq || item.index || (i + 1));
      const itemUid = String(item.uid || '').trim();
      const isCapiResetToFresh = Boolean(itemUid && capiFreshAssignedUids.has(itemUid));
      if (isCapiResetToFresh && Array.isArray(item.categoryConfigs) && item.categoryConfigs.length > 0) {
        emitBatch(
          `[${i + 1}/${targets.length}] #${seq} ${item.name} (${itemUid}) — CAPI 삭제/초기화(할당·시작) 상태 감지 ➔ 기존 캐시 초기화 후 신상명세 재등록 & 브랜드 재스캔 진행`,
          'info',
          'CAPI_RESET_DETECTED',
          { quotaIndex: seq, itemNumber: i + 1, totalItems: targets.length }
        );
        item.categoryConfigs = [];
      }
      const existingCats = (item.categoryConfigs || []).filter(c => c && c.categoryName);

      // 이미 전수 스캔 완료된 항목(본조사 15개+, 부스터 8개+ / 단, CAPI에서 삭제·초기화되어 '할당/시작' 상태인 슬롯은 제외!)은 불필요한 재진입 생략
      const minScannedThreshold = (Number(item.finalId || 0) >= 20000 || /^Q262010012/.test(itemUid)) ? 8 : 15;
      if (existingCats.length >= minScannedThreshold && !policy.forceRescanAll && !isCapiResetToFresh) {
        skippedAlreadyScannedCount++;
        emitBatch(
          `[${i + 1}/${targets.length}] #${seq} ${item.name} (${item.uid}) — 이미 ${existingCats.length}개 브랜드 스캔 완료 상태 보존`,
          'info',
          'SKIP_SCANNED',
          { quotaIndex: seq, itemNumber: i + 1, totalItems: targets.length }
        );
        await onItemDone(item, {
          success: true,
          skipped: true,
          scannedCount: existingCats.length,
          statusLabel: item.status || '신상등록·스캔완료',
          quotaStatus: item.quotaStatus || 'scanned',
          categoryConfigs: item.categoryConfigs
        }, i, targets.length);
        continue;
      }

      emitBatch(
        `[${i + 1}/${targets.length}] #${seq} ${item.name} (${item.region}/${item.gender}/${item.ageGroup}, ${item.uid}) 신상명세 등록 & 출제 브랜드 스캔 시작...`,
        'info',
        'SCAN_ITEM',
        { quotaIndex: seq, itemNumber: i + 1, totalItems: targets.length }
      );

      let res = await runKmacKbpiSurvey({
        campaign,
        slotData: item,
        policy,
        quotaIndex: seq,
        pilotMode: false,
        safetyGuard: true,
        stopAtStepOverride: 'SCAN_BRANDS',
        sharedSession,
        onProgress: (info) => emitBatch(info.message, info.level, info.step, {
          quotaIndex: seq,
          itemNumber: i + 1,
          totalItems: targets.length
        })
      });

      // 페이지네이션 역방향이거나 세션 만료로 슬롯 미발견 시 1페이지 복귀/재로그인 후 1회 자동 재시도
      if (!res.success && /슬롯을 찾을 수 없습니다|Target page, context or browser has been closed/i.test(String(res.error || ''))) {
        emitBatch(`[세션/페이지 복구 재시도] #${seq} ${item.name} 슬롯 재탐색 중...`, 'warn', 'RETRY');
        try {
          const curListUrl = String(sharedSession?.listPage?.url?.() || '');
          if (/closed|\/Sso\/|\/Login|sy\/login/i.test(String(res.error || '')) || /\/Sso\/|\/Login|sy\/login/i.test(curListUrl)) {
            await sharedSession.context.close().catch(e => console.warn(e.message));
            sharedSession = await createSharedSession();
          } else {
            await resetListPageToFirst(sharedSession.listPage);
          }
          res = await runKmacKbpiSurvey({
            campaign,
            slotData: item,
            policy,
            quotaIndex: seq,
            pilotMode: false,
            safetyGuard: true,
            stopAtStepOverride: 'SCAN_BRANDS',
            sharedSession,
            onProgress: (info) => emitBatch(info.message, info.level, info.step, {
              quotaIndex: seq,
              itemNumber: i + 1,
              totalItems: targets.length
            })
          });
        } catch (retryErr) {
          emitBatch(`[재시도 경고] ${retryErr.message}`, 'warn', 'RETRY_WARN');
        }
      }

      if (res.success) {
        scannedSuccessCount++;
        if (res.capiVerifiedDistrict && res.surveyDistrict && /[가-힣]+구$/.test(res.surveyDistrict)) {
          if (!learnedSessionDistrict) {
            learnedSessionDistrict = res.surveyDistrict;
            emitBatch(`[CAPI 실측 조사구 학습] #${seq} ${item.name} 기존 저장 조사구 "${learnedSessionDistrict}" 감지 ➔ 동일 계정 후속 슬롯 기본 조사구로 적용`, 'info', 'LEARN_DIST');
          }
          if (res.surveyDong && !learnedSessionDongs.includes(res.surveyDong) && learnedSessionDongs.length < 4) {
            learnedSessionDongs.push(res.surveyDong);
          }
        }
      } else {
        failCount++;
      }

      await onItemDone(item, res, i, targets.length);
    }

    await sharedSession.context.close().catch(e => console.warn('[K-BPI Scan Context 종료 경고]', e.message));

    return {
      success: true,
      scannedSuccessCount,
      skippedAlreadyScannedCount,
      failCount,
      totalProcessed: scannedSuccessCount + skippedAlreadyScannedCount + failCount
    };
  } finally {
    if (browser) {
      await browser.close().catch(e => console.warn('[K-BPI Scan Browser 종료 경고]', e.message));
    }
  }
}

