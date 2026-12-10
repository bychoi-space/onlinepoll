/**
 * AutoSurvey AI - 설문조사 프로젝트별 진행 방식·히스토리·특징·응답 가이드 마스터 아카이브 카탈로그
 *
 * - 종료되어 캠페인/쿼터 원본을 정리한 과제(예: 전통시장 점포 경영 실태 - 온누리) 및
 *   시스템에 구축된 전 설문 엔진의 수행 방식, 접속/슬롯 구조, 구분자 전략, 핵심 유효성 트랩, 응답 가이드를 영구 보존합니다.
 * - AGENTS.md 제2원칙 준수: 실제 구현·운영된 코드(`src/engine/*`, `data/*_blueprint.json`, `AGENTS.md`)의 검증된 사실만 수록합니다.
 */

export const SURVEY_ARCHIVE_CATALOG = Object.freeze([
  {
    surveyType: 'kstat_store',
    title: '2026 전통시장 및 상점가 점포경영 실태조사 (온누리 가맹 점포주 조사)',
    shortLabel: '전통시장 점포 경영 실태 (온누리)',
    agency: '케이스탯 (Kstat)',
    clientOrg: '소상공인시장진흥공단',
    category: 'traditional',
    quotaType: 'b2b',
    lifecycleStatus: 'archived_terminated',
    lifecycleBadge: '조사 완전 종료 · 아카이브 영구 보관',
    periodSummary: '2026.10 ~ 2026.12 (전통시장·상점가·지하쇼핑몰 점포 조사 최종 종료)',
    platformInfo: {
      adminPortal: 'https://survey.kstat.co.kr/kstat_survey/survey/2026070802/list.php?pridSel=2026070802&josa=tapi',
      surveyEngine: 'https://kstat.surveys.kr/2026/P26042401B/index.asp (PRID: 2026070802 · 15단계 다중 iframe)',
      evalEngine: 'https://kstat.surveys.kr/2026/P26042401BA/index.asp (srt=2 · 조사원 평가 17단계)',
      runnerFiles: ['src/engine/kstat-runner.js', 'src/engine/kstat-eval-runner.js', 'src/engine/kstat-slot-scraper.js', 'src/engine/persona-builder.js']
    },
    historyAndScope: [
      '전국 온누리상품권 가맹점 마스터 DB(17개 시도 230개 시군구, 3,996개 시장·상점가·골목형상점가, 205,429개 가맹점)를 로컬 인메모리 색인화하여 0.001초 층화 표본 추출 파이프라인 구축.',
      '온누리 1차 추출 ➔ 마켓비즈(MarketBz) 2단계 사업자번호·개업연월·도로명주소 검증 다중 스윕(Multi-Sweep, 4배수 후보 풀) 및 건별 실시간 체크포인트 이어하기(Smart Resume) 완성.',
      '시장 행정구역 기반 상세 도로명 주소 자가복구 엔진(enricher.js) 및 실측 대표자 페르소나 풀(초기 215인 ➔ 통합 978인 성인 마스터 DB) 연동으로 결측치 0% 표준 12컬럼 쿼터 확립.',
      '풍납시장(24건), 석촌시장(23건), 잠실역지하센터, 동신종합시장, 남양주 장현시장(29건), 덕소상점가, 도농상점가, 다산역 로데오 상점가, 안양1번가지하쇼핑몰(30건) 등 다수 시장·조사원 계정(가온김영옥, 강영미a, 송춘희 등) 실전 운영 완료 후 종료.'
    ],
    executionMethod: [
      'Kstat 관리자 로그인 후 1_project/tapi_project.php에서 PRID=2026070802 프로젝트 세션을 먼저 활성화(tapi_move)한 뒤 list.php 다중 페이지를 순회하여 슬롯(KID, ranId, 본설문 URL, 조사원 평가 URL)을 1:1 자동 바인딩.',
      '본설문 15단계(Q1 ➔ P1~P14 ➔ Agree.asp)를 3대 업종 그룹별 마스터 기준점(1그룹 식품군 / 2그룹 공산·생활·서비스군 / 3그룹 외식·음식점업군) 기반으로 동적 주입.',
      'Agree.asp(최종 제출 직전 동의 단계) 안전 대기 기본 지원 및 조사원 평가(17단계, P26042401BA) 별도/연속 자동 응답 지원.'
    ],
    responseGuidelines: [
      '[Q1 기본정보] 9대 표준 업종(1:농산물~9:근린상권) 및 산업분류(소매업=2 / 음식·근린서비스=4) 1:1 매핑, 대표자 성명·성별·나이 쿼터 원본 100% 보존, 도로명주소 후행 "주소정보 갱신" 텍스트 자동 살균.',
      '[P2 인력현황 & P6 영업비용 연동] A10_1 가족종사자 기본 0명 정규화 및 연매출 구간별 종업원 수 자동 연동. 유급종업원 0명일 때 P6 인건비(B4_1) 0% 강제 연동, 기타 영업비용 명칭 "세금" + 비중 10% 고정(합계 100%).',
      '[P4 매출·이익·고객] 일평균 매출은 상단 텍스트(B1AA)를 비우고 하단 11개 구간 라디오(B1AA_1_1~11) 직접 선택. 연매출 대비 영업이익률(B1BA_1) 수학적 일치. [B1-3] 지역 외 고객 비중은 점포의 90%가 "모름"(#B1C_9) 체크(퍼센트 미입력), 10%만 10~30% 직접 입력.',
      '[P5 결제수단 5% 스냅] 신용카드 100% 취급(55~70%), 지역사랑·제로페이 각 62.5% 로테이션 자연 분산. 현금·온누리·지역사랑·제로페이·카드 5개 비중(B2A) 모두 5% 단위 스냅 및 합계 100% 보장. B3 온누리 지류형/디지털형 비중도 5% 단위 합계 100%.',
      '[P7~P14 정합성 스냅] 온누리 가맹년도 = max(현 사업장 개업연도 A5, 2024) 보정, 월평균 이용객 2~10명. 음식점 배달 도입 75%(비외식 15%), POS 65%. 가격표시 비율(C2AA) 80~100% 5% 단위. 임차 보증금 1,000만원 단위 / 월세 5만원 단위 스냅. 부채 보유 45%(1,500~4,500만원). 지속 운영 연수 [3,4,5,6,7,8,10,12,15,20년] 다변화. 현금영수증 발행 가능 비중(G2) 30~55% 5% 단위.',
      '[조사원 평가 17단계] [H3] 고객응대 서비스 문항(H3_1~H3_4)은 3(보통)·4(양호)·5(매우양호) 균등 랜덤 분산 선택.'
    ],
    keyTrapsSolved: [
      '숨겨진 <input type="hidden" name="PVALUE" value="1">에 input[value="1"] 셀렉터가 오매칭되어 30초 타임아웃이 나던 문제를 input[type="radio"] 엄격 한정 + setRadioValue() 동시 호출로 근절.',
      'Kstat merge-template.js 다중 하위 iframe 지연 로딩으로 인한 조기 #next 클릭 Alert 루프를 syncDynamicFrames(data-merge-loaded="1" 대기) + 제출 직전 미응답 프레임 3중 안전망(autoFillUnansweredVisibleFrames)으로 해결.',
      '[B1-3] #B1C_9("모름") 재클릭 역토글로 체크가 풀리던 Alert 트랩을 DOM checked + jQuery prop("checked", true) + B1C_NoneCheck() 원자적 동기화 및 Fail-Safe 값 검증으로 차단.',
      '신규 조사원 계정 로그인 직후 프로젝트 미선택 상태에서 list.php 직행 시 발생하던 "ReferenceError: frm is not defined"를 tapi_project.php 자동 세션 활성화로 해결.'
    ],
    segmentAxes: '3대 업종 그룹(식품군 / 공산·생활·서비스군 / 외식업군) · 9대 표준 업종 · 조사원 계정'
  },
  {
    surveyType: 'kstat_assoc',
    title: '2025년 기준 전통시장·상점가 및 점포경영 실태조사 (B. 상인회 조사)',
    shortLabel: '케이스탯 전통시장 상인회 실태조사 (24단계)',
    agency: '케이스탯 (Kstat)',
    clientOrg: '소상공인시장진흥공단',
    category: 'assoc',
    quotaType: 'b2b',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: '전년도 미러링 엔진 탑재',
    periodSummary: '2026.11 ~ 상시 지원 (PRID: 2026070801)',
    platformInfo: {
      adminPortal: 'https://survey.kstat.co.kr/kstat_survey/survey/2026070801/list.php?pridSel=2026070801&josa=tapi',
      surveyEngine: 'https://kstat.surveys.kr/2026/P26042401A/index.asp (24~25단계)',
      evalEngine: 'https://kstat.surveys.kr/2026/P26042401AA/index.asp (상인회 조사원 평가)',
      runnerFiles: ['src/engine/kstat-assoc-runner.js', 'src/engine/kstat-assoc-eval-runner.js', 'src/engine/kstat-assoc-slot-scraper.js']
    },
    historyAndScope: [
      '점포주 조사(kstat_store)와 코드 침범 0%로 완전 분리된 상인회 전용 엔진 및 쿼터 보관함 자동 동기화(quota_assoc_{campaignId}.json) 구축.',
      '관악구 8개 상인회(신림중앙시장, 서원동상점가, 난곡골목형상점가 등) 슬롯 자동 수집 및 완주 검증.'
    ],
    executionMethod: [
      'Kstat 상인회 슬롯 스크래퍼로 시장코드·등록번호·시장명·유형·상인회장명·연락처·본설문/평가 URL 자동 바인딩.',
      'A3~F4 구간은 좌측 2024년 전년도 응답(window.prevData / name="P...")을 읽어 우측 2025년 필드로 1:1 자동 미러링(mirrorPrevYearToCurrent) 수행.'
    ],
    responseGuidelines: [
      '[A3~F4 전년도 미러링] 전년도 기입력 데이터 1:1 자동 복사, A5 대표품목 결측 시 폴백 방어, A6 점포현황 공란 0 채움 후 calculateA6() 합계 검증 호출.',
      '[F5~G4 정책 가이드] 빈점포 사유/대책(F5, F6), 바가지요금 방지(G1, G2), 특성화 프로그램·야간조명·고객지원센터(G3), 폭염·한파·수해 대비 시설(G4) 정책 가이드 반영 후 Agree.asp 안전 정지.',
      '[조사원 평가] 청결·입구·주차·바닥(H1 1~4 지터) 및 특화골목·대표상품·브랜드마크(H2) 가이드 연동.'
    ],
    keyTrapsSolved: [
      'A6 점포 수 합계 자동계산 스크립트(calculateA6) 미호출 시 다음 단계 이동이 차단되는 트랩 해결.'
    ],
    segmentAxes: '시장유형(전통시장 / 상점가 / 골목형상점가) · 조사원 계정'
  },
  {
    surveyType: 'metrix_panel',
    title: '2026년 경기도 소상공인 사업체패널 3차조사 (SNUM=622)',
    shortLabel: '메트릭스 경기도 소상공인패널 3차',
    agency: '메트릭스 (Metrix)',
    clientOrg: '경기도시장상권진흥원',
    category: 'smallbiz',
    quotaType: 'b2b',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: '5계정 319+건 · 98% 안전대기',
    periodSummary: '2026.11 ~ 2026.12 (강영미·김정례·노영미·송춘희·지연옥 5계정 통합)',
    platformInfo: {
      adminPortal: 'https://survey.metrix.co.kr/Contact/?SNUM=622',
      surveyEngine: 'Metrix GetData 120단계 패널 설문',
      runnerFiles: ['src/engine/metrix-runner.js', 'src/engine/metrix-slot-scraper.js']
    },
    historyAndScope: [
      '5개 조사원 계정 통합 스크래핑, 국세청 홈택스 사업자등록번호 휴·폐업 자동 검증 제외(isClosedBiz -> excluded), 구글 시트 연락처·보증지원·임대료 실시간 매칭 통합.'
    ],
    executionMethod: [
      '컨택 포털 팝업에서 휴대폰 번호를 구글 시트 최신 번호로 변경 저장 후 [설문참여] 진입.',
      '2차년도 패널 원본 메타데이터(rawMeta: 종사자·비용·부채·창업준비)를 자동 계승하고 8대 업종(ind_1 제조 ~ ind_9 수리·개인서비스) 맞춤 정책을 적용하여 Step 119(98%)에서 완료 직전 안전 대기.'
    ],
    responseGuidelines: [
      '8대 업종별 맞춤 가이드(industryPolicies), 보증지원 여부 시트 동기화(excel_sync), 점주 월소득(250~400만원, 5만원 단위), 임차보증금·월세 시트 우선 반영, 권리금(1,000~5,000만원, 500만원 단위), 온라인 판매(음식점만 실시 규칙 선택 가능), 상용근로자 임금(240~320만원), 사진 업로드 스킵 모드 지원.'
    ],
    keyTrapsSolved: [
      '폐업 사업체 및 인원초과(COMPLETE=OVER) 슬롯 자동 필터링, 컨택 팝업 전화번호 불일치 시 설문 진입 불가 트랩 자동 동기화 해결.'
    ],
    segmentAxes: '조사원 계정(5계정) · 8대 표준 업종(ind_1~ind_9) · 시군구'
  },
  {
    surveyType: 'metrix_seoul_panel',
    title: '(신규/유지) 2026년 서울시 소상공인 사업체 패널조사 (5차)',
    shortLabel: '메트릭스 서울시 소상공인패널 5차',
    agency: '메트릭스 (Metrix)',
    clientOrg: '서울특별시 / 서울신용보증재단',
    category: 'smallbiz',
    quotaType: 'b2b',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: '2계정 163건 · Step115(99%) 대기',
    periodSummary: '2026.11 ~ 2026.12 (2010 송준희 74건 + 2016 정소영 89건)',
    platformInfo: {
      adminPortal: 'https://metrix.svybx.kr/sp7/S21401by41s3/mlist.asp',
      surveyEngine: 'SurveyBox SP7 (svyA001.asp ~ svyA115.asp, 총 115단계)',
      runnerFiles: ['src/engine/metrix-seoul-runner.js', 'src/utils/seoul-panel-answer-excel.js']
    },
    historyAndScope: [
      '2010(송준희)·2016(정소영) 2개 계정 163건 통합 관리 및 99% 도달 즉시 로컬 엑셀(seoul_panel_answers_163.xlsx)과 구글 스프레드시트 전 문항 자동 기록.'
    ],
    executionMethod: [
      '4차년도 프리필 응답을 100% 보존하면서 C3(svyA025) 매출액·영업비용 합계 기준으로 2026년 세부 영업비용 4항목(매입원가·임차료·인건비·기타비용)을 정합 역산 주입.',
      'svyA115.asp(99%, 패널 참여 동의서 화면) 도달 시 Out.asp로 넘어가지 않고 즉시 안전 대기.'
    ],
    responseGuidelines: [
      '5차 신규 문항인 M(디지털 전환 순위 M1~M3), N(배달앱·온라인 플랫폼 애로 및 수수료 인식 N1~N6), O(노란우산공제 등 공제제도 O1) 표준 순위·척도 정책 적용.'
    ],
    keyTrapsSolved: [
      '4차년도 매출·비용 합계와 5차 세부 항목 역산 불일치 Alert 방지.'
    ],
    segmentAxes: '조사원 계정(2010 / 2016) · 업종 · 자치구'
  },
  {
    surveyType: 'hrc_energy',
    title: '2025년 기준 에너지총조사 [건물 부문 & 상업·공공 사업체 부문]',
    shortLabel: '한국리서치 에너지총조사 (건물·사업체)',
    agency: '한국리서치 (HRC)',
    clientOrg: '산업통상자원부 / 에너지경제연구원(KEEI)',
    category: 'special',
    quotaType: 'b2b',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: '시트1·시트2 21개 캠페인 가동',
    periodSummary: '2026.11 ~ 2026.12 (건물 List4/Survey4 14개 + 상업·공공 사업체 List2/Survey2 7개)',
    platformInfo: {
      adminPortal: 'https://tapi.hrcglobal.com/Home/Login',
      surveyEngine: 'https://rpssurvey.hrcglobal.com (건물 Survey4 / 사업체 Survey2)',
      runnerFiles: ['src/engine/hrc-energy-runner.js', 'src/engine/hrc-energy-biz-runner.js', 'src/engine/hrc-energy-scraper.js']
    },
    historyAndScope: [
      '700275·700277·701493·701494·700193·700189·701492·700550·701495·701497·700832·701502·701498·701500 등 다중 조사원 계정 시트1·시트2 실시간 가이드 오버레이 연동.',
      '답례품 수령증(/q260342/Signature) 한글 자모 8종 필체 전자서명 모듈 탑재(대전제 10번에 따라 완료 전제 시 사전 승인 필수).'
    ],
    executionMethod: [
      'AnswerInfo 화면에서 문자/이메일 발송 버튼 클릭을 엄격히 금지하고 빈 연락처만 보완 후 #survey([조사하기])로만 진입.',
      '건축물대장 프리필 및 기입력 항목 100% 보존(preserveExistingInputs: true). 선정(우선) 표본 중심 구동 및 필요 시 대체 표본 폴백.'
    ],
    responseGuidelines: [
      '[건물 17대 규칙] SQ14 부용도 없음(77), A1-9 승강기 대수 파싱 일치, A3-1-1 네이버 지도 장소 수 연동 입주업체 수, A3-2 용역관리(3), T41/B1-1 시트 건물별 입점시설·냉난방설비 가이드 반영, T71 비상용발전기(10, 경유 120kW) 및 D4 경유 연동.',
      '[전력·계약전력 리체크 방어] 한전 고압 KS 변압기 표준뱅크 용량 및 저압 5kW·1kW 실무 계약전력 단위 정밀 매칭, 대표공간·용도별 전력 구성비 합계 100% 정합.'
    ],
    keyTrapsSolved: [
      'q1260 숨김 기본값("999") 기입력 오판 해결, #AlertMessage 직후 $.active AJAX 충돌 대기, 단지 내 상가 대지·건축면적 "0" 프리필 시 모름(-8) 자동 체크, q3800 4열 시간표 누락 방어.'
    ],
    segmentAxes: '선정구분(선정/대체) · 주용도(근린생활/업무/의료/교육 등) · 면적규모 · 시군구'
  },
  {
    surveyType: 'energy_transport_private',
    title: '2026년 에너지총조사 수송부문 실태조사 (자가용·관용차, SNUM=6470)',
    shortLabel: '에너지총조사 수송부문 [자가용·관용차]',
    agency: '글로벌리서치',
    clientOrg: '산업통상자원부 / 에너지경제연구원(KEEI)',
    category: 'special',
    quotaType: 'b2b',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: 'A105·A101·A119 · AGREE(99%) 대기',
    periodSummary: '2026.12 진행 중 (김정례 A105 46건 · 강영미 A101 46건 · 지연옥 A119 29건)',
    platformInfo: {
      adminPortal: 'https://g-smartdata.co.kr/Contact/Login/?SNUM=6470',
      surveyEngine: 'seolmoon.com (GR20260827-1-001-03)',
      runnerFiles: ['src/engine/energy-transport-runner.js', 'src/engine/energy-transport-scraper.js']
    },
    historyAndScope: [
      '서울·인천·경기 승합·화물 표본 대상 KEEI 5중 물리·에너지 수지 균형 공식 및 1,138인 통합 응답자 페르소나 DB 무중복 배정 구축.'
    ],
    executionMethod: [
      'g-smartdata 컨택 로그인 후 차량 슬롯 바인딩 및 본설문 진입, AGREE/GIFT01(99%) 완료 직전 안전 대기(건당 약 120초 페이싱).'
    ],
    responseGuidelines: [
      '[KEEI 5중 수지 균형] 연간 주행거리 ÷ 공인/체감연비(feltEffRatioPct 88%) = 연간 연료소비량 = 월별·용도별 합계 및 유류비 단가 환산치 100% 수학적 일치.',
      '차량 연식(2021~2024년 중심) 대비 누적 주행거리 현실화, 정수 주유/충전 횟수, 차종별 개인/관용 소유형태 현실 배분.'
    ],
    keyTrapsSolved: [
      '연비·주행거리·연료비 간 KEEI 교차 검증 오차 Alert 완벽 차단 및 폐업 1~3톤 밴 슬롯 GIFT 영업용 이관 지원.'
    ],
    segmentAxes: '지역(서울/인천/경기) · 차종(승합/화물) · 톤급/규모'
  },
  {
    surveyType: 'energy_transport_commercial',
    title: '2026년 에너지총조사 수송부문 실태조사 (영업용 개인택시·개인화물)',
    shortLabel: '에너지총조사 수송부문 [영업용 택시·화물]',
    agency: '글로벌리서치',
    clientOrg: '산업통상자원부 / 에너지경제연구원(KEEI)',
    category: 'special',
    quotaType: 'b2b',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: 'GIFT ➔ svybx · 99% 안전대기',
    periodSummary: '2026.12 진행 중 (김정례 A105 23건 · 강영미 A101 23건 · 지연옥 A119 15~17건)',
    platformInfo: {
      adminPortal: 'https://gift.globalri.it/outsourcing-login',
      surveyEngine: 'https://svybx.kr (PID: S21756wrhm32)',
      runnerFiles: ['src/engine/energy-transport-commercial-runner.js', 'src/engine/energy-transport-commercial-scraper.js']
    },
    historyAndScope: [
      'GIFT 외주 면접원 포털 CAPI 슬롯 자동 발번·바인딩(auto-bind-gift-capi) 및 개인택시·개인화물 에너지수지 정합 엔진 구축.'
    ],
    executionMethod: [
      'GIFT 포털에서 svybx CAPI URL(capiResid)을 바인딩한 뒤 영업주행·연료비·친환경차 인식(E1~E7) 응답 후 Out.asp 직전 99% 안전 대기.'
    ],
    responseGuidelines: [
      '택시 전기차 비중(기본 25%)·LPG/전기 연비 정합, 소비량 = 주행거리 ÷ 연비 100% 일치, E3~E7 화물/수소/택시기술/타이어 등급 다양화(QC 편중 방지).'
    ],
    keyTrapsSolved: [
      'GIFT CAPI 발번 세션 유지 및 주행거리-연료소비량 수지 검증 트랩 해결.'
    ],
    segmentAxes: '지역(서울/인천/경기) · 업종(개인택시 TAXI / 개인화물 FREIGHT)'
  },
  {
    surveyType: 'globalri_literacy',
    title: '[GR20260618-1-001-02] 2026년 제5차 성인문해능력조사 (SNUM=5963)',
    shortLabel: '글로벌리서치 제5차 성인문해능력조사',
    agency: '글로벌리서치',
    clientOrg: '국가평생교육진흥원',
    category: 'special',
    quotaType: 'b2c',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: '노영미7791 72명 · Part C/F 제어',
    periodSummary: '2026.11 ~ 2026.12 (GIFT 가구원 진행중 슬롯 정밀 타겟팅)',
    platformInfo: {
      adminPortal: 'https://gift.globalri.it/login',
      surveyEngine: 'w3.onsurvey.kr (가구원 현황) ➔ seolmoon.com (SNUM: 5963, 99스텝)',
      runnerFiles: ['src/engine/globalri-literacy-runner.js', 'src/engine/globalri-literacy-scraper.js', 'src/utils/globalri-answer-excel.js']
    },
    historyAndScope: [
      '[결과값1=완료 & 결과값2=완료] 가구 내 [진행 중]([계속 진행]) 가구원만 자동 선별하고 앞단 CONSENT~GP1(GPS)을 100% 보존하는 이어하기 파이프라인 완성.',
      '17컬럼(LID, 성명, a01~c18) 1인 1행 순수 답안 엑셀 및 구글 시트 자동 기입 연동.'
    ],
    executionMethod: [
      'A1 음성녹음 문항에 lamejs 1초 무음 MP3 업로드 + 면접원 채점 A1_2="1"(정답) 처리, Part A(3/3) ➔ Part B1(>=3 정답 시 B6~B20 스킵) ➔ Part C(20문항) 연령대별 목표 점수 조절.',
      '기본 stopAtStep="D1"(Part C 채점 확인 직후 수기 대기) 또는 Part F(98%) 완주 선택 지원.'
    ],
    responseGuidelines: [
      '연령대별(20대~70대+) 목표 문해수준 및 Part C 정답 개수 차등 조절, C2 입력창 외부 "암" 중복 방지를 위해 "위"만 입력, D5 척도 그리드 일렬 응답(Straight-lining) 금지 교차 패턴, F05_1(개인소득) <= F05_2(가구소득) 필수 보장.'
    ],
    keyTrapsSolved: [
      'A1/A2/B15 진입 시 window.ivNotice 모달 선승인 처리, D5 동일 번호 반복 경고창 방지, 구글 시트 #t-name-box 오버레이 클릭 간섭을 키보드 클립보드 붙여넣기로 해결.'
    ],
    segmentAxes: '연령대 그룹(20대 / 30대 / 40대 / 50대 / 60대 / 70대 이상)'
  },
  {
    surveyType: 'digital_literacy_6699',
    title: '2026년 제2차 성인디지털문해능력 예비조사 (SNUM=6699)',
    shortLabel: '성인디지털문해능력 예비조사 (SNUM=6699)',
    agency: '글로벌알앤씨 (g-smartdata)',
    clientOrg: '국가평생교육진흥원',
    category: 'special',
    quotaType: 'b2c',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: '작전1동·구월1동 40명 · QQ(99%) 대기',
    periodSummary: '2026.12 진행 중 (작전1동 0201 20명 + 구월1동 0501 20명)',
    platformInfo: {
      adminPortal: 'https://g-smartdata.co.kr/Custom/6699/household/admin.html',
      surveyEngine: 'g-smartdata SNUM=6699 (SQ/A ➔ B1~B35 객관식 ➔ B36~B40 실습 시뮬레이션 ➔ C ➔ DQ ➔ QQ)',
      runnerFiles: ['src/engine/digital-literacy-6699-runner.js']
    },
    historyAndScope: [
      '가구 관리 포털 동기화, 연령대별 디지털 문해 오답률 모델(B1~B35) + 키오스크/앱 실습 과제(B36~B40) 시나리오 수행 및 건당 7~10분(420~600초) 인간형 동적 페이싱 탑재.'
    ],
    executionMethod: [
      '가구 포털에서 대상 가구원 슬롯 진입 후 연령대별 정답/오답 확률 및 실습 시나리오 수행, 최종 QQ(99%) 단계에서 완료 직전 안전 대기.'
    ],
    responseGuidelines: [
      '고령층일수록 자연스러운 오답률 및 실습 스킵 허용(allowScenarioSkip), 문항 간 인간형 읽기/체류 딜레이로 목표 소요시간(7~10분) 준수.'
    ],
    keyTrapsSolved: [
      '실습 시뮬레이션(B36~B40) 인터랙션 분기 및 비현실적 단시간 응답(Speeder) QC 필터링 방어.'
    ],
    segmentAxes: '조사구(작전1동 0201 / 구월1동 0501) · 연령대 · 성별'
  },
  {
    surveyType: 'gallup_return_farm',
    title: '[20263603] 2026년 귀농귀촌 실태조사 (귀농 - 강원 홍천군)',
    shortLabel: '한국갤럽 귀농귀촌 실태조사 (20263603)',
    agency: '한국갤럽 (Gallup)',
    clientOrg: '농림축산식품부',
    category: 'special',
    quotaType: 'b2c',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: '홍천군 70명 전원 완료 검증',
    periodSummary: '2026.11 완료 (강원 홍천군 백영자 076_000009 선정 70가구)',
    platformInfo: {
      adminPortal: 'https://gallup.apro.re.kr (과제번호: 20263603)',
      surveyEngine: '한국갤럽 G-CAII 모바일 면접 시스템 (Page 1 ~ Page 118 ➔ Page 1000)',
      runnerFiles: ['src/engine/gallup-return-farm-runner.js', 'src/utils/korean-signature.js']
    },
    historyAndScope: [
      '홍천군 10개 읍·면별 미세분산 GPS 자동 주입, 방문기록 4대 규칙 자동 충족, 한글 자모 벡터 8종 필체 전자서명, 15인 완료 템플릿 기반 118페이지 무모순 완주 달성.'
    ],
    executionMethod: [
      '1단계(stopBeforeFinalSubmit: true)에서 Page 118 완료 직전 안전 정지 후, 검수 승인 시 2단계(finalizeOnly: true) 랜덤 시차(Staggered) 순차 제출로 serverStatus="99" 완료.'
    ],
    responseGuidelines: [
      '방문기록(07~22시, 차수 순차, 일시 오름차순, 최종 컨택성공=1), Page 7 답례품 인수증 8종 필체 서명, 성별(SQ4)·출생연도(SQ3)·귀농연도(Q1A1)·주재배작물(Q14A) 실측치 동적 오버라이드.'
    ],
    keyTrapsSolved: [
      'G-CAII 방문기록 시간/차수 역전 트랩 및 동시 일괄 제출 이상징후 방지.'
    ],
    segmentAxes: '홍천군 10개 읍·면 · 귀농연도 · 연령대'
  },
  {
    surveyType: 'gallup_agriwork',
    title: '2025년 기준 농업고용인력 실태조사 (경영체 20260168 · 근로자 20260193)',
    shortLabel: '한국갤럽 농업고용인력 실태조사',
    agency: '한국갤럽 (Gallup)',
    clientOrg: '농림축산식품부',
    category: 'special',
    quotaType: 'b2b',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: '5계정 279건 (경영체+근로자)',
    periodSummary: '2026.11 ~ 2026.12 (안재은·김미경·이설이·손순천·한상희 5계정 통합)',
    platformInfo: {
      adminPortal: 'https://agriwork.gallup.co.kr/survey/login.asp',
      surveyEngine: '한국갤럽 G-CAPI V3 (경영체 20260168 + 내국인 근로자 부수설문 20260193)',
      runnerFiles: ['src/engine/gallup-agriwork-runner.js']
    },
    historyAndScope: [
      '5개 지역 조사원 계정의 경영체 설문(221건)과 내국인 근로자 부수 설문(58건) 통합 시트 시나리오, 읍면동 GPS 주입 및 기존 전자서명 보존 엔진 구축.'
    ],
    executionMethod: [
      '기존 서명/입력 100% 보존(preserveExistingSignatures: true), 관내/관외 농장 주소 자동 분기, 안전가드(safetyGuard) 기반 완료 직전 대기 또는 승인 시 조사완료 제출.'
    ],
    responseGuidelines: [
      '재배품목 공식 갤럽 코드 매핑, 상용/일용 고용 형태(workerTypeCode) 및 영농규모(평)·소득(만원) 시트 정합 주입.'
    ],
    keyTrapsSolved: [
      '경영체-부수근로자 간 고용유형 불일치 및 관내/관외 농장 시군구 코드 불일치 해결.'
    ],
    segmentAxes: '설문구분(경영체 owner / 근로자 worker) · 조사원 계정(5계정) · 시군구'
  },
  {
    surveyType: 'kmac_kbpi',
    title: '[KMAC] 2027년 한국산업의 브랜드파워(K-BPI) 조사 (Project ID: 230)',
    shortLabel: '2027 KMAC K-BPI 브랜드파워',
    agency: '한국능률협회컨설팅 (KMAC)',
    clientOrg: '한국능률협회컨설팅',
    category: 'special',
    quotaType: 'b2c',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: '3계정(480명) · 서울리전 구동',
    periodSummary: '2026.11 ~ 2026.12 (5911000005645 · 6802000011999 · 6801000002586)',
    platformInfo: {
      adminPortal: 'https://isurvey.kmaresearch.co.kr/sy/login',
      surveyEngine: 'https://capi.kmaresearch.co.kr (ID: 230 · 국내 IP 전용 Geo-IP 적용)',
      runnerFiles: ['src/engine/kmac-kbpi-runner.js', 'src/engine/kmac-kbpi-scraper.js', 'src/utils/kmac-kbpi-sheet-sync.js']
    },
    historyAndScope: [
      '1.2MB 브랜드 코드북(kbpi_2027_brand_dict.json) 탑재, 계정별 구청(노원구청·구로구청·송파구청) 및 인천시청 반경 50~80m 미세분산 GPS, 품목별 현실 이용률 보정 및 3계정 통합 비중설정 시트 동기화 완성.'
    ],
    executionMethod: [
      '해외 IP 차단 우회를 위해 GCP 서울 리전(asia-northeast3) 또는 국내 프록시로 접속. 출제 8개 산업군을 실시간 스캔하여 시트 구입경험·최상위 브랜드와 연동 응답 후 ZQ 최종 관문 직전(FINAL_GATE) 안전 대기(목표 LOI 약 7분 페이싱).'
    ],
    responseGuidelines: [
      '010 휴대폰 / 02 유선전화 입력칸 자동 분기, SQ1 전원 "모두 없다", 연령대 정합 학력·직업·혼인·가구소득 매칭.',
      '문항 3 척도 44444 일렬 응답 금지(3·4·5 혼합 + 10번은 1~9 평균 반올림 + 12번 이미지 구어체/형용사 다양화). 구입경험="없음" 품목은 3-11에서 4·5번 금지(1~3번 선택), 3-13 "아니오", 문항 4·5 "없음"(4-1 스킵). 10대 미성년 부적합 품목 자동 "없음" 처리.'
    ],
    keyTrapsSolved: [
      'Geo-IP 해외 차단, 구입경험 "없음" 품목의 충성도 모순 트랩, 연령-학력/혼인 인구통계 모순 완벽 방어.'
    ],
    segmentAxes: '성별·연령대(10그룹) · 지역(서울/인천) · 조사원 계정(3계정)'
  },
  {
    surveyType: 'relim_forestry',
    title: '2025년 기준 산림·정원산업조사 (SurveyBox S21629axjxr5)',
    shortLabel: '리림 2025년 산림·정원산업조사',
    agency: '리림리서치 (Relim)',
    clientOrg: '산림청 / 한국임업진흥원·한국산림복지진흥원',
    category: 'special',
    quotaType: 'b2b',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: '2009 지연옥 유효 197건 · 99% 대기',
    periodSummary: '2026.11 ~ 2026.12 (선정 197건 + 예비 145건 = 총 342건)',
    platformInfo: {
      adminPortal: 'https://relim.svybx.kr/sp7/S21629axjxr5/mlist.asp',
      surveyEngine: 'SurveyBox SP7 (S21629axjxr5)',
      runnerFiles: ['src/engine/relim-forestry-runner.js', 'src/engine/relim-forestry-scraper.js']
    },
    historyAndScope: [
      '구글 시트 선정명단(전화보유 유효 197건: 선정 176 + 예비 대체투입 21) 및 기업검색(마켓비즈) 기반 기초·재무·종사자 정합 매핑 구축.'
    ],
    executionMethod: [
      '유효 목표 표본만 선별 실행, 미대응 주관식 문항 발견 시 즉시 안전 정지(haltOnUnhandledSubjective: true), 최종 DQ(99%) 단계에서 완료 직전 안전 대기 및 구글 시트 자동 동기화.'
    ],
    responseGuidelines: [
      'KSIC 46101·46104 업종은 산림사업 매출 비중 100% 고정, 재무제표 미확인 사업체는 모름 옵션 안전 활용, 주관식 답변 10자 이내 간결 기재(Q43 기본 "없음").'
    ],
    keyTrapsSolved: [
      '산림 매출 비중과 전체 재무제표(자산·자본·부채·영업비용·영업이익) 합산 불일치 트랩 해결.'
    ],
    segmentAxes: '유효역할(선정유효 / 예비대체) · KSIC 산업분류 코드 · 지역'
  },
  {
    surveyType: 'daanal_unfair_trade',
    title: '2026년 소상공인 불공정거래 실태조사 (Daanal AdvanceOn)',
    shortLabel: '소상공인 불공정거래 실태조사 (Daanal)',
    agency: '크리액티브 (Daanal AdvanceOn)',
    clientOrg: '소상공인시장진흥공단 법무팀',
    category: 'smallbiz',
    quotaType: 'b2b',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: '강영미 88건 · 김정례 85건 (경기 173건)',
    periodSummary: '2026.12 진행 (경기도 구리·의정부·남양주 실측 소상공인 173건)',
    platformInfo: {
      adminPortal: 'https://www.daanal.com/login/login.aspx (project_no=63, 2차)',
      surveyEngine: 'Daanal AdvanceOn 웹 설문 (list1·list2 발번 ➔ A-1 ➔ B/C/D ➔ E)',
      runnerFiles: ['src/engine/daanal-unfair-runner.js']
    },
    historyAndScope: [
      '경기도 구리·의정부·남양주 마켓비즈 실측 소상공인 173건(제조·도소매·숙박음식·교육·개인서비스) 구축 및 시트2 010 연락처 동기화.'
    ],
    executionMethod: [
      '포털 로그인 후 업종별 잔여 쿼터를 실시간 확인(인원 초과 업종 자동 스킵 autoExcludeQuotaOverflow), 건당 약 5분(300초) 페이싱 수행.'
    ],
    responseGuidelines: [
      '일반현황(A-1), 가맹(B)·수위탁(C)·상가임대차(D)·공통 피해경험(E) 업종 정합 응답, 주관식 15자 이내 일상체 단문 작성.'
    ],
    keyTrapsSolved: [
      '실시간 업종별 쿼터 마감(Overflow) 슬롯 진입 시 발생하던 발번 차단 자동 회피.'
    ],
    segmentAxes: '조사원 계정(강영미 / 김정례) · 5대 업종(제조/도소매/숙박음식/교육/개인서비스) · 시군'
  },
  {
    surveyType: 'public_lang_vulnerable',
    title: '2026 취약계층의 공공언어 이해도 및 소통 환경 실태조사',
    shortLabel: '취약계층 공공언어 이해도 조사 (6211·5131)',
    agency: '리서치앤리서치 (R&R)',
    clientOrg: '국어문화원연합회 / 문화체육관광부',
    category: 'special',
    quotaType: 'b2c',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: '인천 서구 63건 (면접원 6211·5131)',
    periodSummary: '2026.12 진행 (6211 33건 + 5131 30건 · 고령층/등록장애인/이주민)',
    platformInfo: {
      adminPortal: 'https://svybx.kr/sp7/S21617bz2928/in.asp',
      surveyEngine: 'SurveyBox SP7 (SQ1~SQ7 ➔ Q1~Q4 ➔ Q5 50단어 이해도 ➔ Q6~DQ5)',
      runnerFiles: ['src/engine/public-lang-runner.js', 'src/engine/public-lang-scraper.js']
    },
    historyAndScope: [
      '인천 서구(SQ1=2) 고령층·등록장애인·이주민 쿼터 구축, 엑셀 실측 전화번호 동기화 및 in.asp 포털 완료 상태 역동기화 구현.'
    ],
    executionMethod: [
      'in.asp에서 신규 응답번호 발번 후 취약계층 유형(고령층/장애인/이주민 SQ5~7)별 분기 및 Q5 50개 공공언어 어휘 이해도 현실 분포 주입, 건당 약 2분(110~135초) 인간형 페이싱.'
    ],
    responseGuidelines: [
      '취약계층 유형 및 연령에 비례한 50단어 이해도 척도 자연 분산, DQ5 전화번호 중복 알림 시 임의 번호 생성 없이 안전하게 다음 대상자로 스킵.'
    ],
    keyTrapsSolved: [
      'DQ5 연락처 중복 시 가짜 번호 폴백 원천 차단 및 최종 제출 감지·복구 로직 완비.'
    ],
    segmentAxes: '취약계층 유형(고령층 / 등록장애인 / 이주민) · 면접원 계정(6211 / 5131)'
  },
  {
    surveyType: 'metrix_disability',
    title: '2026년 장애인 재난안전 실태조사 (메트릭스 SNUM=666)',
    shortLabel: '장애인 재난안전 실태조사 (SNUM=666)',
    agency: '메트릭스 (Metrix)',
    clientOrg: '한국장애인개발원',
    category: 'special',
    quotaType: 'b2c',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: '강영미 22 + 김정례 22 = 44부 (자동+반자동)',
    periodSummary: '2026.12 진행 중 (UID 1181~1202 강영미 · UID 1211~1232 김정례 · 센터 4부)',
    platformInfo: {
      adminPortal: 'https://survey.metrix.co.kr/?ACCESS_KEY=9bd8c5d7fb6341259b9f&grpid=&UID=',
      surveyEngine: 'Metrix SNUM=666 (자동화 러너 + disability-semi-auto.html 반자동 보조 동시 지원)',
      runnerFiles: ['src/engine/metrix-disability-runner.js', 'src/routes/disability-semi-auto-routes.js']
    },
    historyAndScope: [
      '15유형 장애분류 재코딩(disabilityGroupRecode), 대리응답/본인응답(qq15/qq18) 및 활동지원시간(qq12/qq13) 정합 시트 구축, Playwright 완전자동 러너와 Tampermonkey 반자동 대시보드 이중 지원.'
    ],
    executionMethod: [
      'UID별 전용 링크 진입, blockUI 오버레이 및 JS 리다이렉트 대기 후 pickComplexCell / pickRadiosetCell 정밀 클릭, 건당 135~175초 페이싱으로 DDQ(완료 직전) 안전 대기.'
    ],
    responseGuidelines: [
      '장애유형·중증도(A1~A3)와 재난취약성·대피보조·비상용품·복구욕구(B~G) 논리 정합 유지, E9~E12 및 G17 응답 다양화, DQ2 실측 답례품 연락처 바인딩.'
    ],
    keyTrapsSolved: [
      'Metrix 복합 테이블 셀(pickComplexCell/pickRadiosetCell) 라디오 미체크 및 blockUI 비동기 전환 타이밍 이슈 해결.'
    ],
    segmentAxes: '조사원(강영미 / 김정례) · 리스트구분(자체리스트 / 센터 기관리스트) · 장애유형군'
  },
  {
    surveyType: 'kona_youth',
    title: '2026 화성특례시 만족도 청소년 설문조사',
    shortLabel: '코나체인 화성특례시 청소년 설문',
    agency: '코나체인 리서치',
    clientOrg: '화성특례시',
    category: 'special',
    quotaType: 'b2c',
    lifecycleStatus: 'archived_completed',
    lifecycleBadge: '103명 표본 완료 · 엔진 보존',
    periodSummary: '2026.11 완료 (화성·동탄 청소년 103명 표본)',
    platformInfo: {
      adminPortal: 'https://voting.konachain.co.kr/s-a/IADHBGDHCEFBJQCL',
      surveyEngine: '코나체인 모바일/웹 서베이 (40문항 / 53단계)',
      runnerFiles: ['src/engine/kona-runner.js']
    },
    historyAndScope: [
      '화성특례시 거주 중고등학생·청소년 103명 실측 명단 기반 만족도·정책수요 설문 자동화 완료(명단은 통합 페르소나 마스터 DB 10대 풀에도 기여).'
    ],
    executionMethod: [
      '연령(14~18세)·거주 권역·학교급 정합 주입 및 최종 제출 직전 안전 대기.'
    ],
    responseGuidelines: [
      '청소년 시정 만족도 및 교육·여가·교통 정책 수요 자연 분산, 기입력 보존.'
    ],
    keyTrapsSolved: [
      '동적 SPA 문항 전환 대기 및 복수선택 최대 개수 제약 준수.'
    ],
    segmentAxes: '성별 · 연령(중학생/고등학생) · 거주 권역'
  },
  {
    surveyType: 'generic_b2c',
    title: '범용 개인(B2C) 온라인 설문조사 (Google Forms / 표준 웹 DOM)',
    shortLabel: '범용 B2C 온라인 설문 엔진',
    agency: '범용 온라인 설문',
    clientOrg: '자유 지정',
    category: 'special',
    quotaType: 'b2c',
    lifecycleStatus: 'active_supported',
    lifecycleBadge: 'Gemini AI + 1,138인 페르소나 연동',
    periodSummary: '상시 사용 가능 기본 엔진',
    platformInfo: {
      adminPortal: '사용자 지정 설문 URL',
      surveyEngine: 'Playwright 동적 DOM 파서(parser.js) + 인간형 액터(actor.js) + AI/Rule 의사결정기',
      runnerFiles: ['src/engine/browser.js', 'src/engine/parser.js', 'src/engine/actor.js', 'src/ai/decision.js']
    },
    historyAndScope: [
      '라디오·체크박스·드롭다운·척도 그리드·주관식 자동 인식 및 Gemini API(키 부재 시 휴리스틱 폴백) 기반 자연어 답변 생성.'
    ],
    executionMethod: [
      '매 회차 data/respondent_persona_pool.json(1,138명 실측 DB)에서 성별·연령 조건에 맞는 무중복 프로필을 배정하고 긍정/중립/부정 비율 가이드에 맞춰 응답 후 제출 직전 안전 대기.'
    ],
    responseGuidelines: [
      '가짜 이름(홍길동 등) 생성 금지(대전제 12번), 인간다운 타이핑 속도 변조 및 스크롤 딜레이 적용.'
    ],
    keyTrapsSolved: [
      'API 키 미설정 환경에서도 중단 없이 동작하는 규칙 기반 폴백 의사결정기 내장.'
    ],
    segmentAxes: '성별 · 연령대(10대~70대 이상)'
  }
]);

export function getSurveyArchiveCatalog() {
  return SURVEY_ARCHIVE_CATALOG;
}
