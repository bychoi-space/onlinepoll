/**
 * 프론트엔드 설문 엔진 UI 선언형 레지스트리 (public/modules/survey-ui-registry.js)
 *
 * - 대시보드(campaign-list.js): 발주/수행기관 필터 매핑, 신규 캠페인 생성 모달 엔진 옵션 제공
 * - 상세 작업실(survey-detail.js): 설문 유형별 실시간 모니터링 타임라인 단계 칩(Timeline Chips) 동적 구성
 */

export const SURVEY_AGENCY_OPTIONS = [
  { value: 'all', label: '전체 수행기관' },
  { value: 'kstat', label: '케이스탯 (Kstat)' },
  { value: 'metrix', label: '메트릭스 (Metrix)' },
  { value: 'hrc', label: '한국리서치 (HRC)' },
  { value: 'globalri', label: '글로벌리서치' },
  { value: 'gallup', label: '한국갤럽' },
  { value: 'kmac', label: '한국능률협회컨설팅 (KMAC)' },
  { value: 'daanal', label: '크리액티브 (Daanal)' },
  { value: 'nuac', label: '민주평통 (Google Forms)' },
  { value: 'relim', label: '리림리서치 · 기타' }
];

const KSTAT_STORE_CHIPS = [
  'Q1', 'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7',
  'P8', 'P9', 'P10', 'P11', 'P12', 'P13', 'P14', 'Agree'
];

export const SURVEY_UI_REGISTRY = {
  kstat_store: {
    surveyType: 'kstat_store',
    agency: 'kstat',
    agencyLabel: '케이스탯',
    quotaType: 'b2b',
    archived: true,
    modalLabel: '케이스탯 전통시장 점포조사 (15단계 · 종료 아카이브)',
    timelineTitle: '15단계 점포 실태조사 타임라인',
    timelineSteps: KSTAT_STORE_CHIPS
  },
  kstat_assoc: {
    surveyType: 'kstat_assoc',
    agency: 'kstat',
    agencyLabel: '케이스탯',
    quotaType: 'b2b',
    modalLabel: '케이스탯 상인회 실태조사 (24단계)',
    timelineTitle: '24단계 상인회 실태조사 타임라인',
    timelineSteps: ['Q1', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'Agree']
  },
  metrix_panel: {
    surveyType: 'metrix_panel',
    agency: 'metrix',
    agencyLabel: '메트릭스',
    quotaType: 'b2b',
    modalLabel: '메트릭스 경기도 소상공인패널 3차 (SNUM=622)',
    timelineTitle: '경기도 소상공인패널 진행 타임라인',
    timelineSteps: ['LOGIN', 'SQ', 'A(사업체)', 'B(창업)', 'C(영업)', 'D(재무)', 'E(고용)', 'F(정책)', '98%대기']
  },
  metrix_seoul_panel: {
    surveyType: 'metrix_seoul_panel',
    agency: 'metrix',
    agencyLabel: '메트릭스',
    quotaType: 'b2b',
    modalLabel: '메트릭스 서울시 소상공인패널 5차',
    timelineTitle: '서울시 소상공인패널 진행 타임라인',
    timelineSteps: ['A(기본)', 'B(운영)', 'C(매출)', 'D(고용)', 'K(경기)', 'M/N(정책)', 'Step115(99%)']
  },
  hrc_energy: {
    surveyType: 'hrc_energy',
    agency: 'hrc',
    agencyLabel: '한국리서치',
    quotaType: 'b2b',
    modalLabel: '한국리서치 에너지총조사 (건물·사업체)',
    timelineTitle: '에너지총조사 TAPI 진행 타임라인',
    timelineSteps: ['LOGIN', 'SQ(개요)', 'A(공조)', 'B(설비)', 'C(효율)', 'D(연료)', '91%검증대기']
  },
  energy_transport_private: {
    surveyType: 'energy_transport_private',
    agency: 'globalri',
    agencyLabel: '글로벌리서치',
    quotaType: 'b2b',
    modalLabel: '에너지총조사 수송부문 (자가용·관용차)',
    timelineTitle: '에너지 수송(자가·관용) 타임라인',
    timelineSteps: ['LOGIN', 'SQ', 'A(차량)', 'B(주행/연비)', 'C(유류비)', 'D(운행)', 'AGREE(99%)']
  },
  energy_transport_commercial: {
    surveyType: 'energy_transport_commercial',
    agency: 'globalri',
    agencyLabel: '글로벌리서치',
    quotaType: 'b2b',
    modalLabel: '에너지총조사 수송부문 (영업용 택시·화물)',
    timelineTitle: '에너지 수송(영업용) 타임라인',
    timelineSteps: ['CAPI진입', 'SQ', 'A(차량)', 'B(영업주행)', 'C(연료비)', 'E(인식)', '99%안전대기']
  },
  globalri_literacy: {
    surveyType: 'globalri_literacy',
    agency: 'globalri',
    agencyLabel: '글로벌리서치',
    quotaType: 'b2c',
    modalLabel: '글로벌리서치 제5차 성인문해능력조사',
    timelineTitle: '제5차 성인문해능력조사 타임라인',
    timelineSteps: ['LOGIN', 'Part A(선별)', 'Part B', 'Part C(수기대기)', 'Part D/E', 'Part F(98%)']
  },
  gallup_return_farm: {
    surveyType: 'gallup_return_farm',
    agency: 'gallup',
    agencyLabel: '한국갤럽',
    quotaType: 'b2c',
    modalLabel: '한국갤럽 귀농귀촌 실태조사 (20263603)',
    timelineTitle: '귀농귀촌 실태조사 진행 타임라인',
    timelineSteps: ['GPS/접속', '기본사항', '귀농준비', '영농현황', '소득/생활', '전자서명', 'P118(99%)']
  },
  gallup_agriwork: {
    surveyType: 'gallup_agriwork',
    agency: 'gallup',
    agencyLabel: '한국갤럽',
    quotaType: 'b2b',
    modalLabel: '한국갤럽 농업고용인력 실태조사',
    timelineTitle: '농업고용인력 실태조사 타임라인',
    timelineSteps: ['포털로그인', '방문기록', 'SQ/기본', '문A(상용)', '문B(일용)', '배경변인', '안전대기']
  },
  kmac_kbpi: {
    surveyType: 'kmac_kbpi',
    agency: 'kmac',
    agencyLabel: 'KMAC',
    quotaType: 'b2c',
    modalLabel: 'KMAC 2027 한국산업의 브랜드파워 (K-BPI)',
    timelineTitle: 'K-BPI 브랜드파워 진행 타임라인',
    timelineSteps: ['GP1/신상', 'M_CHECK', '품목스캔', 'Q1~Q3(인지)', 'Q4~Q12(연상)', 'ZQ1~ZQ6(대기)']
  },
  relim_forestry: {
    surveyType: 'relim_forestry',
    agency: 'relim',
    agencyLabel: '리림리서치',
    quotaType: 'b2b',
    modalLabel: '리림 2025년 산림·정원산업조사',
    timelineTitle: '산림·정원산업조사 진행 타임라인',
    timelineSteps: ['접속', 'SQ/KSIC', '매출/비중', '고용현황', '경영애로', 'DQ(99%대기)']
  },
  daanal_unfair_trade: {
    surveyType: 'daanal_unfair_trade',
    agency: 'daanal',
    agencyLabel: '크리액티브(Daanal)',
    quotaType: 'b2b',
    modalLabel: '2026년 소상공인 불공정거래 실태조사 (Daanal)',
    timelineTitle: '소상공인 불공정거래 실태조사 타임라인 (~5분 페이싱)',
    timelineSteps: ['LOGIN/발번', 'list1·list2(쿼터)', 'A-1.일반현황', 'B.가맹설문', 'C.수위탁·하도급', 'D.상가임대차', 'E.공통·최신피해', '조사완료']
  },
  public_lang_vulnerable: {
    surveyType: 'public_lang_vulnerable',
    agency: 'randr',
    agencyLabel: '리서치앤리서치',
    quotaType: 'b2c',
    modalLabel: '취약계층 공공언어 이해도 및 소통 환경 실태조사',
    timelineTitle: '공공언어 이해도 조사 타임라인 (5~7분 페이싱 · 1~2분 간격)',
    timelineSteps: ['LOGIN/발급', 'SQ1~SQ4', 'SQ5~7(이주민)', 'SQ8~Q4(이해도)', 'Q5(50단어)', 'Q6~DQ3', 'DQ4/DQ5(대기)']
  },
  kona_youth: {
    surveyType: 'kona_youth',
    agency: 'relim',
    agencyLabel: '코나체인',
    quotaType: 'b2c',
    modalLabel: '화성특례시 청소년 만족도 설문조사',
    timelineTitle: '청소년 만족도 설문 타임라인',
    timelineSteps: ['SQ(대상)', '만족도1', '만족도2', '정책수요', '배경문항', '제출직전대기']
  },
  metrix_disability: {
    surveyType: 'metrix_disability',
    agency: 'metrix',
    agencyLabel: '메트릭스 (SNUM=666)',
    quotaType: 'b2c',
    modalLabel: '2026년 장애인 재난안전 실태조사 (SNUM=666 · 자동화)',
    timelineTitle: '장애인 재난안전 실태조사 자동화 타임라인',
    timelineSteps: ['QQ/SQ', 'A.장애특성', 'B~E.취약·대비', 'F~G.복구·욕구', 'DQ2(답례품)', 'DDQ(안전대기)']
  },
  digital_literacy_6699: {
    surveyType: 'digital_literacy_6699',
    agency: 'g-smartdata',
    agencyLabel: '글로벌알앤씨 (SNUM=6699)',
    quotaType: 'b2c',
    modalLabel: '2026년 제2차 성인디지털문해능력 예비조사 (SNUM=6699)',
    timelineTitle: '제2차 성인디지털문해능력 예비조사 타임라인',
    timelineSteps: ['SQ/A.스크리닝', 'B1~B35.객관식', 'B36~B40.실습', 'C.활용·교육', 'DQ.인구통계', 'QQ(99%대기)']
  },
  nuac_peace_interview: {
    surveyType: 'nuac_peace_interview',
    agency: 'nuac',
    agencyLabel: '민주평통 (Google Forms)',
    quotaType: 'b2c',
    modalLabel: '평화통일 100만 국민인터뷰 (민주평통 · Google Forms)',
    timelineTitle: '평화통일 100만 국민인터뷰 타임라인 (7단계 Google Forms)',
    timelineSteps: ['INTRO(안내)', 'BASIC(기본정보)', 'STORY(질문1~3)', 'PRIVACY(동의)', 'REGION(지역회의)', 'COUNCIL(협의회)', 'SUBMIT(성함·제출)']
  },
  metrix_disability_semi_auto: {
    surveyType: 'metrix_disability_semi_auto',
    agency: 'metrix',
    agencyLabel: '메트릭스 (반자동)',
    quotaType: 'b2c',
    modalLabel: '2026년 장애인 재난안전 실태조사 (SNUM=666 · 반자동)',
    timelineTitle: '장애인 재난안전 실태조사 반자동 타임라인',
    timelineSteps: ['QQ/SQ', 'A.장애특성', 'B~E.취약·대비', 'F~G.복구·욕구', 'DQ2(답례품)', 'DDQ(안전정지)']
  },
  generic_b2c: {
    surveyType: 'generic_b2c',
    agency: 'relim',
    agencyLabel: '범용설문',
    quotaType: 'b2c',
    modalLabel: '일반 개인(B2C) 온라인 설문 (표준 DOM)',
    timelineTitle: '온라인 설문 진행 타임라인',
    timelineSteps: ['시작', '문항탐색', '응답주입', '검증대기']
  }
};

export function getSurveyUiSpec(surveyType = '') {
  const key = String(surveyType || '').trim();
  if (key === 'kstat') return SURVEY_UI_REGISTRY.kstat_store;
  return SURVEY_UI_REGISTRY[key] || SURVEY_UI_REGISTRY.kstat_store;
}

export function resolveCampaignAgencyKey(campaign = {}) {
  const sType = String(campaign?.surveyType || '').trim();
  if (SURVEY_UI_REGISTRY[sType]) {
    return SURVEY_UI_REGISTRY[sType].agency;
  }
  const title = String(campaign?.title || '').toLowerCase();
  if (title.includes('평화통일') || title.includes('민주평통') || title.includes('100만 국민인터뷰')) return 'nuac';
  if (title.includes('불공정거래') || title.includes('daanal')) return 'daanal';
  if (title.includes('메트릭스') || title.includes('metrix')) return 'metrix';
  if (title.includes('한국리서치') || title.includes('hrc')) return 'hrc';
  if (title.includes('글로벌리서치') || title.includes('문해')) return 'globalri';
  if (title.includes('갤럽') || title.includes('귀농') || title.includes('농업고용')) return 'gallup';
  if (title.includes('kmac') || title.includes('k-bpi') || title.includes('브랜드파워')) return 'kmac';
  if (title.includes('산림') || title.includes('코나')) return 'relim';
  return 'kstat';
}

