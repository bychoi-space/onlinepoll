/**
 * AutoSurvey AI — 대한민국(Korea) 위치·시간대·언어 표준화 및 응답 디바이스 프로필 배정 엔진
 *
 * 핵심 정책:
 * 1. 모든 설문 세션의 브라우저 로케일(`ko-KR`), 타임존(`Asia/Seoul`), Accept-Language,
 *    HTML5 Geolocation 좌표를 100% 대한민국 기준으로 일치시킨다.
 * 2. 설문 응답 세션(`mode: 'survey'`)은 응답자 고유 시드(결정론적 해시)를 기준으로
 *    기본 [태블릿 80% / 모바일 10% / PC 10%] 비율로 기기를 고정 배정한다 (재실행·이어하기 시 동일 기기 유지).
 * 3. 구형 다단 테이블·다중 iframe·필기 캔버스 전용 설문(`LEGACY_MOBILE_PROTECTED_SURVEY_TYPES`)은
 *    모바일 화면에서 문항 구조가 깨지지 않도록 모바일 당첨 시 태블릿/PC로 자동 보호한다.
 * 4. HeadlessChrome·Linux x86_64·navigator.webdriver 흔적을 CDP `Emulation.setUserAgentOverride`
 *    및 `addInitScript`로 완벽히 제거하여 실제 한국 내 기기 환경과 동일하게 동작시킨다.
 */
import { AsyncLocalStorage } from 'async_hooks';

export const KOREA_LOCALE = 'ko-KR';
export const KOREA_TIMEZONE = 'Asia/Seoul';
export const KOREA_ACCEPT_LANGUAGE = 'ko-KR,ko,en-US,en';

export const DEFAULT_SURVEY_DEVICE_RATIOS = Object.freeze({
  tablet: 80,
  mobile: 10,
  pc: 10
});

/**
 * 구형 Classic ASP 다중 프레임/다열 재무표 또는 필기 캔버스 전용 설문 목록
 * - 모바일 UA 또는 좁은 화면 진입 시 문항 구조·캔버스 좌표계가 변형될 수 있어 태블릿/PC로 자동 보호
 */
export const LEGACY_MOBILE_PROTECTED_SURVEY_TYPES = new Set([
  'kstat_store',
  'kstat_assoc',
  'kstat_eval',
  'metrix_panel',
  'metrix_seoul_panel',
  'relim_forestry',
  'globalri_literacy'
]);

/**
 * 모던 반응형 모바일 세로 뷰포트(412x915)를 그대로 허용하는 설문 목록
 * - 그 외 다열 그리드형 CAPI 설문에서 모바일(10%)이 배정될 경우, UA/Client Hints는 모바일로 유지하되
 *   뷰포트는 가로/데스크톱 보기 폭을 유지하여 CSS 테이블 숨김을 원천 방지한다.
 */
export const NATIVE_NARROW_MOBILE_VIEWPORT_SURVEY_TYPES = new Set([
  'b2c',
  'b2b',
  'general',
  'kona_youth'
]);

/**
 * 대한민국 주요 시·도 및 시·군·구 중심 좌표 테이블 (실제 행정청 기준)
 */
const KOREA_REGIONAL_ANCHORS = [
  { keywords: ['구리'], label: '경기 구리시', lat: 37.5943, lng: 127.1296 },
  { keywords: ['의정부'], label: '경기 의정부시', lat: 37.7381, lng: 127.0337 },
  { keywords: ['남양주'], label: '경기 남양주시', lat: 37.6360, lng: 127.2165 },
  { keywords: ['노원'], label: '서울 노원구', lat: 37.6542, lng: 127.0568 },
  { keywords: ['송파'], label: '서울 송파구', lat: 37.5145, lng: 127.1059 },
  { keywords: ['강남'], label: '서울 강남구', lat: 37.5172, lng: 127.0473 },
  { keywords: ['구로'], label: '서울 구로구', lat: 37.4954, lng: 126.8874 },
  { keywords: ['용산'], label: '서울 용산구', lat: 37.5326, lng: 126.9900 },
  { keywords: ['종로', '광장시장'], label: '서울 종로구', lat: 37.5730, lng: 126.9794 },
  { keywords: ['강동', '풍납'], label: '서울 강동·송파', lat: 37.5301, lng: 127.1238 },
  { keywords: ['화성', '동탄'], label: '경기 화성시', lat: 37.2006, lng: 127.0749 },
  { keywords: ['수원'], label: '경기 수원시', lat: 37.2636, lng: 127.0286 },
  { keywords: ['성남', '분당'], label: '경기 성남시', lat: 37.4200, lng: 127.1267 },
  { keywords: ['고양', '일산'], label: '경기 고양시', lat: 37.6584, lng: 126.8320 },
  { keywords: ['용인'], label: '경기 용인시', lat: 37.2411, lng: 127.1776 },
  { keywords: ['부천'], label: '경기 부천시', lat: 37.5034, lng: 126.7660 },
  { keywords: ['안산'], label: '경기 안산시', lat: 37.3219, lng: 126.8309 },
  { keywords: ['홍천'], label: '강원 홍천군', lat: 37.6970, lng: 127.8887 },
  { keywords: ['서울'], label: '서울특별시', lat: 37.5665, lng: 126.9780 },
  { keywords: ['인천'], label: '인천광역시', lat: 37.4563, lng: 126.7052 },
  { keywords: ['경기'], label: '경기도', lat: 37.2750, lng: 127.0094 },
  { keywords: ['부산', '자갈치'], label: '부산광역시', lat: 35.1796, lng: 129.0756 },
  { keywords: ['대구'], label: '대구광역시', lat: 35.8714, lng: 128.6014 },
  { keywords: ['대전'], label: '대전광역시', lat: 36.3504, lng: 127.3845 },
  { keywords: ['광주'], label: '광주광역시', lat: 35.1595, lng: 126.8526 },
  { keywords: ['울산'], label: '울산광역시', lat: 35.5384, lng: 129.3114 },
  { keywords: ['세종'], label: '세종특별자치시', lat: 36.4800, lng: 127.2890 },
  { keywords: ['강원', '춘천', '원주', '강릉'], label: '강원특별자치도', lat: 37.8813, lng: 127.7298 },
  { keywords: ['충북', '충청북도', '청주'], label: '충청북도', lat: 36.6424, lng: 127.4890 },
  { keywords: ['충남', '충청남도', '천안', '아산'], label: '충청남도', lat: 36.6588, lng: 126.6728 },
  { keywords: ['전북', '전북특별자치도', '전주', '익산'], label: '전북특별자치도', lat: 35.8242, lng: 127.1480 },
  { keywords: ['전남', '전라남도', '목포', '여수', '순천'], label: '전라남도', lat: 34.8161, lng: 126.4629 },
  { keywords: ['경북', '경상북도', '포항', '구미', '경주'], label: '경상북도', lat: 36.5760, lng: 128.5056 },
  { keywords: ['경남', '경상남도', '창원', '김해', '진주'], label: '경상남도', lat: 35.2383, lng: 128.6922 },
  { keywords: ['제주', '서귀포'], label: '제주특별자치도', lat: 33.4996, lng: 126.5312 }
];

const DEFAULT_KOREA_METRO_POOL = [
  { label: '서울 중구', lat: 37.5665, lng: 126.9780 },
  { label: '서울 강남구', lat: 37.5172, lng: 127.0473 },
  { label: '서울 마포구', lat: 37.5663, lng: 126.9019 },
  { label: '서울 송파구', lat: 37.5145, lng: 127.1059 },
  { label: '경기 성남시', lat: 37.4200, lng: 127.1267 },
  { label: '경기 수원시', lat: 37.2636, lng: 127.0286 },
  { label: '인천 남동구', lat: 37.4473, lng: 126.7314 },
  { label: '부산 해운대구', lat: 35.1631, lng: 129.1636 }
];

/**
 * 한국 시장 실사용 점유율 기반 디바이스 카탈로그
 * - 태블릿(80%): 삼성 갤럭시 탭 시리즈 (Android Chrome Tablet — UA 내 Mobile 토큰 미포함 표준 규격)
 * - 모바일(10%): 삼성 갤럭시 S/Z 국내 정식 출시('N' 모델) 스마트폰 (Android Chrome Mobile)
 * - PC(10%): Windows 10/11 데스크톱 Chrome
 */
export const KOREA_DEVICE_CATALOG = Object.freeze({
  tablet: [
    {
      id: 'galaxy_tab_s9',
      category: 'tablet',
      deviceName: 'Samsung Galaxy Tab S9',
      model: 'SM-X710',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X710) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: false,
      navigatorPlatform: 'Linux armv81',
      maxTouchPoints: 5,
      chPlatform: 'Android',
      chPlatformVersion: '14.0.0',
      chArchitecture: 'arm',
      chMobile: false,
      chromeMajor: '131',
      chromeFull: '131.0.6778.135'
    },
    {
      id: 'galaxy_tab_s9_fe',
      category: 'tablet',
      deviceName: 'Samsung Galaxy Tab S9 FE',
      model: 'SM-X510',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X510) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: false,
      navigatorPlatform: 'Linux armv81',
      maxTouchPoints: 5,
      chPlatform: 'Android',
      chPlatformVersion: '14.0.0',
      chArchitecture: 'arm',
      chMobile: false,
      chromeMajor: '131',
      chromeFull: '131.0.6778.135'
    },
    {
      id: 'galaxy_tab_s8',
      category: 'tablet',
      deviceName: 'Samsung Galaxy Tab S8',
      model: 'SM-X700',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X700) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: false,
      navigatorPlatform: 'Linux armv81',
      maxTouchPoints: 5,
      chPlatform: 'Android',
      chPlatformVersion: '14.0.0',
      chArchitecture: 'arm',
      chMobile: false,
      chromeMajor: '130',
      chromeFull: '130.0.6723.107'
    },
    {
      id: 'galaxy_tab_a9_plus',
      category: 'tablet',
      deviceName: 'Samsung Galaxy Tab A9+',
      model: 'SM-X210',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X210) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 800 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: false,
      navigatorPlatform: 'Linux armv81',
      maxTouchPoints: 5,
      chPlatform: 'Android',
      chPlatformVersion: '14.0.0',
      chArchitecture: 'arm',
      chMobile: false,
      chromeMajor: '131',
      chromeFull: '131.0.6778.135'
    },
    {
      id: 'galaxy_tab_s9_plus',
      category: 'tablet',
      deviceName: 'Samsung Galaxy Tab S9+',
      model: 'SM-X810',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-X810) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      viewport: { width: 1312, height: 820 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: false,
      navigatorPlatform: 'Linux armv81',
      maxTouchPoints: 5,
      chPlatform: 'Android',
      chPlatformVersion: '14.0.0',
      chArchitecture: 'arm',
      chMobile: false,
      chromeMajor: '131',
      chromeFull: '131.0.6778.135'
    },
    {
      id: 'galaxy_tab_s6_lite',
      category: 'tablet',
      deviceName: 'Samsung Galaxy Tab S6 Lite',
      model: 'SM-P620',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-P620) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      viewport: { width: 1200, height: 800 },
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: false,
      navigatorPlatform: 'Linux armv81',
      maxTouchPoints: 5,
      chPlatform: 'Android',
      chPlatformVersion: '14.0.0',
      chArchitecture: 'arm',
      chMobile: false,
      chromeMajor: '130',
      chromeFull: '130.0.6723.107'
    }
  ],
  mobile: [
    {
      id: 'galaxy_s24_kr',
      category: 'mobile',
      deviceName: 'Samsung Galaxy S24 (KR)',
      model: 'SM-S921N',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S921N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      viewport: { width: 412, height: 915 },
      deviceScaleFactor: 3,
      hasTouch: true,
      isMobile: true,
      navigatorPlatform: 'Linux armv81',
      maxTouchPoints: 5,
      chPlatform: 'Android',
      chPlatformVersion: '14.0.0',
      chArchitecture: 'arm',
      chMobile: true,
      chromeMajor: '131',
      chromeFull: '131.0.6778.135'
    },
    {
      id: 'galaxy_s24_ultra_kr',
      category: 'mobile',
      deviceName: 'Samsung Galaxy S24 Ultra (KR)',
      model: 'SM-S928N',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S928N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      viewport: { width: 412, height: 915 },
      deviceScaleFactor: 3,
      hasTouch: true,
      isMobile: true,
      navigatorPlatform: 'Linux armv81',
      maxTouchPoints: 5,
      chPlatform: 'Android',
      chPlatformVersion: '14.0.0',
      chArchitecture: 'arm',
      chMobile: true,
      chromeMajor: '131',
      chromeFull: '131.0.6778.135'
    },
    {
      id: 'galaxy_s23_kr',
      category: 'mobile',
      deviceName: 'Samsung Galaxy S23 (KR)',
      model: 'SM-S911N',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-S911N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Mobile Safari/537.36',
      viewport: { width: 393, height: 851 },
      deviceScaleFactor: 3,
      hasTouch: true,
      isMobile: true,
      navigatorPlatform: 'Linux armv81',
      maxTouchPoints: 5,
      chPlatform: 'Android',
      chPlatformVersion: '14.0.0',
      chArchitecture: 'arm',
      chMobile: true,
      chromeMajor: '130',
      chromeFull: '130.0.6723.107'
    },
    {
      id: 'galaxy_z_flip5_kr',
      category: 'mobile',
      deviceName: 'Samsung Galaxy Z Flip5 (KR)',
      model: 'SM-F731N',
      userAgent: 'Mozilla/5.0 (Linux; Android 14; SM-F731N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36',
      viewport: { width: 412, height: 915 },
      deviceScaleFactor: 2.625,
      hasTouch: true,
      isMobile: true,
      navigatorPlatform: 'Linux armv81',
      maxTouchPoints: 5,
      chPlatform: 'Android',
      chPlatformVersion: '14.0.0',
      chArchitecture: 'arm',
      chMobile: true,
      chromeMajor: '131',
      chromeFull: '131.0.6778.135'
    }
  ],
  pc: [
    {
      id: 'windows_11_chrome_131',
      category: 'pc',
      deviceName: 'Windows 10/11 Desktop (Chrome 131)',
      model: '',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      viewport: { width: 1366, height: 768 },
      deviceScaleFactor: 1,
      hasTouch: false,
      isMobile: false,
      navigatorPlatform: 'Win32',
      maxTouchPoints: 0,
      chPlatform: 'Windows',
      chPlatformVersion: '15.0.0',
      chArchitecture: 'x86',
      chMobile: false,
      chromeMajor: '131',
      chromeFull: '131.0.6778.135'
    },
    {
      id: 'windows_10_chrome_131_fhd',
      category: 'pc',
      deviceName: 'Windows 10/11 Desktop FHD (Chrome 131)',
      model: '',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
      hasTouch: false,
      isMobile: false,
      navigatorPlatform: 'Win32',
      maxTouchPoints: 0,
      chPlatform: 'Windows',
      chPlatformVersion: '10.0.0',
      chArchitecture: 'x86',
      chMobile: false,
      chromeMajor: '131',
      chromeFull: '131.0.6778.135'
    },
    {
      id: 'windows_10_chrome_130',
      category: 'pc',
      deviceName: 'Windows 10/11 Desktop (Chrome 130)',
      model: '',
      userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
      viewport: { width: 1280, height: 900 },
      deviceScaleFactor: 1,
      hasTouch: false,
      isMobile: false,
      navigatorPlatform: 'Win32',
      maxTouchPoints: 0,
      chPlatform: 'Windows',
      chPlatformVersion: '10.0.0',
      chArchitecture: 'x86',
      chMobile: false,
      chromeMajor: '130',
      chromeFull: '130.0.6723.107'
    }
  ]
});

const surveyDeviceContextStorage = new AsyncLocalStorage();

/**
 * 설문 응답 세션 단위로 디바이스·위치 메타데이터 컨텍스트를 바인딩하여 실행합니다.
 * @param {object} meta
 * @param {Function} fn
 */
export function runWithSurveyDeviceContext(meta = {}, fn) {
  const prev = surveyDeviceContextStorage.getStore() || {};
  const merged = {
    ...prev,
    mode: 'survey',
    ...meta
  };
  return surveyDeviceContextStorage.run(merged, fn);
}

/**
 * 현재 비동기 실행 컨텍스트에 바인딩된 설문 디바이스 메타데이터를 반환합니다.
 */
export function getCurrentSurveyDeviceContext() {
  return surveyDeviceContextStorage.getStore() || null;
}

/**
 * 결정론적 32-bit FNV-1a 해시 생성 (동일 응답자 재실행 시 동일 기기·좌표 보장)
 * @param {string|number} rawSeed
 * @returns {number}
 */
export function hashSeed32(rawSeed = '') {
  const str = String(rawSeed || 'autosurvey-kr-default');
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * 쿼터/대상자 객체에서 결정론적 응답자 시드 문자열과 지역 힌트를 추출합니다.
 * @param {object} [item]
 * @param {string|number} [fallbackIndex]
 * @returns {{ respondentSeed: string, regionHint: string }}
 */
export function extractRespondentDeviceMeta(item = {}, fallbackIndex = 1) {
  if (!item || typeof item !== 'object') {
    return {
      respondentSeed: `idx_${fallbackIndex}`,
      regionHint: ''
    };
  }

  const seedParts = [
    item.uid,
    item.resid,
    item.capiResid,
    item.memberUid,
    item.listId,
    item.lid,
    item.id,
    item.idx,
    item.bizNumber,
    item.slotUrl,
    item.url,
    item.companyName,
    item.buildingName,
    item.marketName,
    item.respondentName,
    item.name,
    item.index ?? fallbackIndex
  ]
    .map(v => String(v ?? '').trim())
    .filter(Boolean);

  const regionParts = [
    item.roadAddress,
    item.emdLocation,
    item.cityName,
    item.address,
    item.jibunAddress,
    item.region,
    item.sido,
    item.sigungu,
    item.eupMyeon,
    item.dongLabel,
    item.marketName
  ]
    .map(v => String(v ?? '').trim())
    .filter(Boolean);

  return {
    respondentSeed: seedParts.slice(0, 3).join('|') || `idx_${fallbackIndex}`,
    regionHint: regionParts.join(' ')
  };
}

/**
 * 대한민국 내 주소/지역 힌트와 시드를 바탕으로 자연스러운 한국 GPS 좌표를 산출합니다.
 * @param {object} [opts]
 * @returns {{ latitude: number, longitude: number, accuracy: number, regionLabel: string }}
 */
export function resolveKoreaGeolocation({ seed = 'kr-default', regionHint = '' } = {}) {
  const h1 = hashSeed32(`geo:${seed}`);
  const h2 = hashSeed32(`geo-jitter:${seed}`);
  const hint = String(regionHint || '').trim();

  let base = null;
  if (hint) {
    for (const anchor of KOREA_REGIONAL_ANCHORS) {
      if (anchor.keywords.some(kw => hint.includes(kw))) {
        base = anchor;
        break;
      }
    }
  }
  if (!base) {
    base = DEFAULT_KOREA_METRO_POOL[h1 % DEFAULT_KOREA_METRO_POOL.length];
  }

  // 반경 약 50m ~ 160m 내 결정론적 미세 오프셋
  const angle = ((h1 % 360) * Math.PI) / 180;
  const distMeters = 50 + (h2 % 111);
  const dLat = (distMeters * Math.cos(angle)) / 111320;
  const dLng = (distMeters * Math.sin(angle)) / (111320 * Math.cos((base.lat * Math.PI) / 180));
  const accuracy = 12 + (h2 % 12);

  return {
    latitude: Number((base.lat + dLat).toFixed(6)),
    longitude: Number((base.lng + dLng).toFixed(6)),
    accuracy,
    regionLabel: base.label
  };
}

/**
 * 응답자 고유 시드와 설문 유형을 기반으로 디바이스 프로필을 결정론적으로 선정합니다.
 * - 기본 비율: 태블릿 80% (bucket 0..79) / 모바일 10% (bucket 80..89) / PC 10% (bucket 90..99)
 * - 구형 설문 보호: LEGACY_MOBILE_PROTECTED_SURVEY_TYPES 해당 시 모바일 당첨 건을 태블릿/PC로 안전 승격
 * @param {object} [options]
 */
export function selectSurveyDeviceProfile(options = {}) {
  const {
    seed = 'default-respondent',
    campaignId = '',
    surveyType = '',
    mode = 'survey',
    allowMobile = null,
    deviceCategoryOverride = '',
    ratios = DEFAULT_SURVEY_DEVICE_RATIOS
  } = options;

  const normalizedType = String(surveyType || '').trim().toLowerCase();

  // 스크래퍼/구글시트 동기화 등 비설문 작업은 한국어 Windows 데스크톱 고정
  if (mode === 'desktop_kr' || mode === 'scraper') {
    const h = hashSeed32(`desktop:${campaignId}:${seed}`);
    const pcProfile = KOREA_DEVICE_CATALOG.pc[h % KOREA_DEVICE_CATALOG.pc.length];
    return {
      ...pcProfile,
      bucket: 95,
      requestedCategory: 'pc',
      protectedFromMobile: false
    };
  }

  const compositeSeed = `${campaignId || normalizedType || 'survey'}::${seed}`;
  const hash = hashSeed32(compositeSeed);
  const modelHash = hashSeed32(`model::${compositeSeed}`);
  const bucket = hash % 100;

  const tabletCut = Math.max(0, Math.min(100, Number(ratios?.tablet ?? 80)));
  const mobileCut = Math.max(tabletCut, Math.min(100, tabletCut + Number(ratios?.mobile ?? 10)));

  let requestedCategory = 'pc';
  if (deviceCategoryOverride && KOREA_DEVICE_CATALOG[deviceCategoryOverride]) {
    requestedCategory = deviceCategoryOverride;
  } else if (bucket < tabletCut) {
    requestedCategory = 'tablet';
  } else if (bucket < mobileCut) {
    requestedCategory = 'mobile';
  } else {
    requestedCategory = 'pc';
  }

  let effectiveCategory = requestedCategory;
  let protectedFromMobile = false;

  const isLegacyProtected =
    allowMobile === false ||
    (allowMobile !== true && LEGACY_MOBILE_PROTECTED_SURVEY_TYPES.has(normalizedType));

  if (requestedCategory === 'mobile' && isLegacyProtected) {
    // 구형 테이블·필기 캔버스 설문은 모바일 10% 구간(80..89) 중 90%를 태블릿, 10%를 PC로 안전 분배
    effectiveCategory = (bucket % 10 === 9) ? 'pc' : 'tablet';
    protectedFromMobile = true;
  }

  const pool = KOREA_DEVICE_CATALOG[effectiveCategory] || KOREA_DEVICE_CATALOG.tablet;
  const chosen = pool[modelHash % pool.length];

  return {
    ...chosen,
    bucket,
    requestedCategory,
    protectedFromMobile
  };
}

/**
 * CDP `Emulation.setUserAgentOverride` 페이로드를 구성합니다 (HeadlessChrome Client Hints 완벽 제거).
 */
export function buildCdpUserAgentOverride(profile) {
  const brands = [
    { brand: 'Google Chrome', version: profile.chromeMajor },
    { brand: 'Chromium', version: profile.chromeMajor },
    { brand: 'Not_A Brand', version: '24' }
  ];
  const fullVersionList = [
    { brand: 'Google Chrome', version: profile.chromeFull },
    { brand: 'Chromium', version: profile.chromeFull },
    { brand: 'Not_A Brand', version: '24.0.0.0' }
  ];

  return {
    userAgent: profile.userAgent,
    acceptLanguage: KOREA_ACCEPT_LANGUAGE,
    platform: profile.navigatorPlatform,
    userAgentMetadata: {
      brands,
      fullVersionList,
      fullVersion: profile.chromeFull,
      platform: profile.chPlatform,
      platformVersion: profile.chPlatformVersion,
      architecture: profile.chArchitecture,
      model: profile.model || '',
      mobile: Boolean(profile.chMobile),
      bitness: '64',
      wow64: false
    }
  };
}

/**
 * 개별 Playwright Page에 CDP User-Agent & Client Hints 오버라이드를 적용합니다.
 */
async function applyCdpProfileToPage(context, page, cdpPayload) {
  if (!page) return;
  if (page.__krCdpPromise) return page.__krCdpPromise;
  page.__krCdpPromise = (async () => {
    try {
      const cdp = await context.newCDPSession(page);
      await cdp.send('Emulation.setUserAgentOverride', cdpPayload);
    } catch (err) {
      if (!String(err?.message || '').includes('Target page, context or browser has been closed')) {
        console.warn('[DeviceProfile] CDP UA 오버라이드 경고:', err.message);
      }
    }
  })();
  return page.__krCdpPromise;
}

/**
 * Playwright Browser 인스턴스의 `newContext()`를 래핑하여
 * 모든 컨텍스트가 대한민국 위치·언어·시간대 및 지정된 디바이스 프로필로 동작하도록 보장합니다.
 * @param {import('playwright').Browser} browser
 * @param {object} [launchMeta]
 */
export function enhanceBrowserWithKoreaDeviceProfile(browser, launchMeta = {}) {
  if (!browser || typeof browser.newContext !== 'function' || browser.__krDeviceEnhanced) {
    return browser;
  }

  const rawNewContext = browser.newContext.bind(browser);
  let fallbackCounter = 0;

  browser.newContext = async function patchedNewContext(rawOptions = {}) {
    fallbackCounter += 1;
    const {
      surveyDeviceSeed,
      surveyType: optSurveyType,
      campaignId: optCampaignId,
      regionHint: optRegionHint,
      deviceMode: optDeviceMode,
      allowMobile: optAllowMobile,
      deviceCategoryOverride: optCategoryOverride,
      deviceRatios: optRatios,
      ...playwrightOptions
    } = rawOptions || {};

    const store = getCurrentSurveyDeviceContext();
    const effectiveMode =
      optDeviceMode ||
      launchMeta.deviceMode ||
      (surveyDeviceSeed || optSurveyType ? 'survey' : (store?.mode || 'desktop_kr'));

    const effectiveSurveyType = optSurveyType || launchMeta.surveyType || store?.surveyType || '';
    const effectiveCampaignId = optCampaignId || launchMeta.campaignId || store?.campaignId || '';
    const effectiveSeed =
      surveyDeviceSeed ||
      launchMeta.surveyDeviceSeed ||
      store?.respondentSeed ||
      `session_${fallbackCounter}`;
    const effectiveRegionHint = optRegionHint || launchMeta.regionHint || store?.regionHint || '';
    const effectiveAllowMobile =
      optAllowMobile !== undefined
        ? optAllowMobile
        : (launchMeta.allowMobile !== undefined ? launchMeta.allowMobile : (store?.allowMobile ?? null));
    const effectiveCategoryOverride =
      optCategoryOverride || launchMeta.deviceCategoryOverride || store?.deviceCategoryOverride || '';

    const profile = selectSurveyDeviceProfile({
      seed: effectiveSeed,
      campaignId: effectiveCampaignId,
      surveyType: effectiveSurveyType,
      mode: effectiveMode,
      allowMobile: effectiveAllowMobile,
      deviceCategoryOverride: effectiveCategoryOverride,
      ratios: optRatios || store?.deviceRatios || DEFAULT_SURVEY_DEVICE_RATIOS
    });

    // 뷰포트 결정:
    // - 반응형 모바일 허용 설문(b2c/b2b/kona_youth 등)에서 mobile 당첨 시 네이티브 스마트폰 세로 해상도(412x915) 사용
    // - 다열 그리드 CAPI 설문에서 mobile(10%) 당첨 시 모바일 UA/ClientHints는 그대로 전송하되,
    //   뷰포트 폭은 와이드(최소 1280px 또는 호출자 지정 폭)를 유지하여 CSS 반응형 테이블 붕괴 방지
    // - 태블릿/PC는 프로필 해상도와 호출자 지정 최소 해상도 중 넓은 쪽을 안전하게 수용
    const normalizedType = String(effectiveSurveyType || '').trim().toLowerCase();
    const allowNarrowViewport =
      effectiveMode === 'survey' &&
      profile.category === 'mobile' &&
      (NATIVE_NARROW_MOBILE_VIEWPORT_SURVEY_TYPES.has(normalizedType) || effectiveAllowMobile === true);

    const callerVp = playwrightOptions.viewport;
    let finalViewport = { ...profile.viewport };
    let finalIsMobile = Boolean(profile.isMobile);

    if (effectiveMode === 'desktop_kr' || effectiveMode === 'scraper') {
      if (callerVp && callerVp.width && callerVp.height) {
        finalViewport = callerVp;
      }
      finalIsMobile = false;
    } else if (profile.category === 'mobile' && !allowNarrowViewport) {
      finalViewport = (callerVp && callerVp.width >= 1024)
        ? callerVp
        : { width: 1280, height: 900 };
      finalIsMobile = false;
    } else if (profile.category !== 'mobile' && callerVp && callerVp.width && callerVp.height) {
      finalViewport = {
        width: Math.max(profile.viewport.width, callerVp.width),
        height: Math.max(profile.viewport.height, callerVp.height)
      };
    }

    const callerHasExplicitGeo = Boolean(
      playwrightOptions.geolocation &&
      typeof playwrightOptions.geolocation.latitude === 'number' &&
      typeof playwrightOptions.geolocation.longitude === 'number'
    );
    const resolvedGeo = callerHasExplicitGeo
      ? playwrightOptions.geolocation
      : resolveKoreaGeolocation({ seed: effectiveSeed, regionHint: effectiveRegionHint });

    const mergedPermissions = Array.from(
      new Set([...(Array.isArray(playwrightOptions.permissions) ? playwrightOptions.permissions : []), 'geolocation'])
    );

    const finalContextOptions = {
      ...playwrightOptions,
      locale: KOREA_LOCALE,
      timezoneId: KOREA_TIMEZONE,
      userAgent: profile.userAgent,
      viewport: finalViewport,
      hasTouch: playwrightOptions.hasTouch !== undefined ? playwrightOptions.hasTouch : Boolean(profile.hasTouch),
      isMobile: playwrightOptions.isMobile !== undefined ? playwrightOptions.isMobile : finalIsMobile,
      deviceScaleFactor: playwrightOptions.deviceScaleFactor || profile.deviceScaleFactor || 1,
      geolocation: {
        latitude: resolvedGeo.latitude,
        longitude: resolvedGeo.longitude,
        accuracy: resolvedGeo.accuracy ?? 15
      },
      permissions: mergedPermissions
    };

    const context = await rawNewContext(finalContextOptions);
    context.__krDeviceProfile = {
      ...profile,
      viewport: finalViewport,
      geolocation: finalContextOptions.geolocation,
      locale: KOREA_LOCALE,
      timezoneId: KOREA_TIMEZONE
    };

    const cdpPayload = buildCdpUserAgentOverride(profile);

    // 모든 프레임 및 팝업에 JS 환경 속성 일관성 보장 (단일 객체 인자 전달 — 대전제 8번 준수)
    await context.addInitScript(({ prof, geo, installGeoFallback }) => {
      try {
        Object.defineProperty(navigator, 'webdriver', { get: () => false, configurable: true });
        Object.defineProperty(navigator, 'platform', { get: () => prof.navigatorPlatform, configurable: true });
        Object.defineProperty(navigator, 'maxTouchPoints', { get: () => prof.maxTouchPoints, configurable: true });
        Object.defineProperty(navigator, 'language', { get: () => 'ko-KR', configurable: true });
        Object.defineProperty(navigator, 'languages', {
          get: () => ['ko-KR', 'ko', 'en-US', 'en'],
          configurable: true
        });

        const brands = [
          { brand: 'Google Chrome', version: prof.chromeMajor },
          { brand: 'Chromium', version: prof.chromeMajor },
          { brand: 'Not_A Brand', version: '24' }
        ];
        const fullVersionList = [
          { brand: 'Google Chrome', version: prof.chromeFull },
          { brand: 'Chromium', version: prof.chromeFull },
          { brand: 'Not_A Brand', version: '24.0.0.0' }
        ];
        const uadObj = {
          brands,
          mobile: Boolean(prof.chMobile),
          platform: prof.chPlatform,
          getHighEntropyValues: async () => ({
            architecture: prof.chArchitecture,
            bitness: '64',
            brands,
            fullVersionList,
            mobile: Boolean(prof.chMobile),
            model: prof.model || '',
            platform: prof.chPlatform,
            platformVersion: prof.chPlatformVersion,
            uaFullVersion: prof.chromeFull,
            wow64: false
          }),
          toJSON: () => ({
            brands,
            mobile: Boolean(prof.chMobile),
            platform: prof.chPlatform
          })
        };
        Object.defineProperty(navigator, 'userAgentData', {
          get: () => uadObj,
          configurable: true
        });

        if (installGeoFallback && navigator.geolocation) {
          const mockPos = {
            coords: {
              latitude: geo.latitude,
              longitude: geo.longitude,
              accuracy: geo.accuracy || 15,
              altitude: null,
              altitudeAccuracy: null,
              heading: null,
              speed: null
            },
            timestamp: Date.now()
          };
          navigator.geolocation.getCurrentPosition = function (success) {
            if (typeof success === 'function') {
              setTimeout(() => success({ ...mockPos, timestamp: Date.now() }), 60);
            }
          };
          navigator.geolocation.watchPosition = function (success) {
            if (typeof success === 'function') {
              setTimeout(() => success({ ...mockPos, timestamp: Date.now() }), 60);
            }
            return 1;
          };
        }
      } catch (err) {
        console.warn('[DeviceProfile InitScript 경고]', err?.message || err);
      }
    }, {
      prof: {
        navigatorPlatform: profile.navigatorPlatform,
        maxTouchPoints: profile.maxTouchPoints,
        chromeMajor: profile.chromeMajor,
        chromeFull: profile.chromeFull,
        chMobile: Boolean(profile.chMobile),
        chPlatform: profile.chPlatform,
        chPlatformVersion: profile.chPlatformVersion,
        chArchitecture: profile.chArchitecture,
        model: profile.model || ''
      },
      geo: finalContextOptions.geolocation,
      installGeoFallback: !callerHasExplicitGeo
    });

    // 새로 열리는 탭 및 window.open 팝업 모두에 CDP Client Hints 적용
    context.on('page', (popupPage) => {
      applyCdpProfileToPage(context, popupPage, cdpPayload).catch(err => {
        console.warn('[DeviceProfile 팝업 CDP 경고]', err.message);
      });
    });

    const rawNewPage = context.newPage.bind(context);
    context.newPage = async function patchedNewPage(...args) {
      const page = await rawNewPage(...args);
      await applyCdpProfileToPage(context, page, cdpPayload);
      return page;
    };

    return context;
  };

  browser.__krDeviceEnhanced = true;
  return browser;
}
