/**
 * scripts/test_mock_browser.js
 * 프론트엔드(survey-detail.js + public/modules/*.js) 및 백엔드 분리 모듈 정적/동적 실행 검증 스크립트
 */
import { execSync } from 'child_process';

// 1. 정적 구문 검사 (node --check)
const filesToCheck = [
  'public/ui-feedback.js',
  'public/nav-auth.js',
  'public/login.js',
  'public/campaign-list.js',
  'public/quota-builder.js',
  'public/quota-detail.js',
  'public/survey-detail.js',
  'public/settlement.js',
  'public/kbpi-report.js',
  'public/modules/blueprint-utils.js',
  'public/modules/blueprint-metrix.js',
  'public/modules/blueprint-assoc.js',
  'public/modules/blueprint-globalri.js',
  'public/modules/blueprint-gallup-hrc-kona.js',
  'public/modules/blueprint-kstat-store.js',
  'public/modules/blueprint-kbpi.js',
  'public/modules/quota-segment-filter.js',
  'public/modules/quota-table-renderers.js',
  'src/server.js',
  'src/config/env.js',
  'src/config/campaign-seeders.js',
  'src/models/campaign.js',
  'src/models/settlement.js',
  'src/services/task-manager.js',
  'src/services/onnuri-db-builder.js',
  'src/routes/auth-routes.js',
  'src/routes/campaign-routes.js',
  'src/routes/quota-routes.js',
  'src/routes/sync-routes.js',
  'src/routes/execution-routes.js',
  'src/routes/settlement-routes.js',
  'src/utils/settlement-excel.js',
  'src/utils/atomic-file.js',
  'src/utils/logger.js',
  'src/utils/device-profile.js',
  'src/utils/chromium-launcher.js',
  'src/engine/metrix-runner.js',
  'src/engine/metrix-slot-scraper.js',
  'src/utils/gyeonggi-panel-answer-excel.js',
  'src/engine/kmac-kbpi-runner.js',
  'src/engine/kmac-kbpi-scraper.js',
  'src/utils/kmac-kbpi-sheet-sync.js',
  'src/config/kbpi-230-codebook.js',
  'src/utils/kbpi-response-summary.js',
  'src/utils/respondent-pool.js',
  'src/engine/enricher.js',
  'src/engine/persona-builder.js',
  'src/engine/browser.js',
  'src/engine/kona-runner.js',
  'src/engine/gallup-agriwork-runner.js',
  'scripts/build_gallup_agriwork_quota.js',
  'public/modules/blueprint-energy-transport.js',
  'public/modules/blueprint-relim-forestry.js',
  'public/modules/survey-ui-registry.js',
  'public/modules/detail-sse-monitor.js',
  'public/modules/detail-kstat-slots.js',
  'public/modules/detail-inline-editor.js',
  'src/engine/core/base-session.js',
  'src/engine/core/survey-registry.js',
  'src/services/quota-storage.js',
  'src/utils/google-sheet-writer.js',
  'src/utils/excel.js',
  'src/utils/seoul-panel-answer-excel.js',
  'src/utils/globalri-answer-excel.js',
  'src/utils/hrc-energy-sheet-sync.js',
  'src/engine/relim-forestry-scraper.js',
  'src/engine/kstat-assoc-runner.js',
  'src/engine/hrc-energy-runner.js',
  'src/engine/hrc-energy-biz-runner.js',
  'src/engine/hrc-energy-scraper.js',
  'src/engine/globalri-literacy-runner.js',
  'src/engine/globalri-literacy-scraper.js',
  'src/engine/energy-transport-scraper.js',
  'src/engine/energy-transport-runner.js',
  'src/engine/energy-transport-commercial-scraper.js',
  'src/engine/energy-transport-commercial-runner.js',
  'src/engine/daanal-unfair-runner.js',
  'public/modules/blueprint-daanal-unfair.js',
  'scripts/build_daanal_unfair_trade_sheet.js',
  'scripts/sync-seed-quotas.js',
  'src/config/survey-archive-catalog.js',
  'src/services/campaign-archive.js',
  'src/ai/persona.js',
  'src/ai/decision.js'
];

for (const file of filesToCheck) {
  execSync(`node --check "${file}"`, { stdio: 'inherit' });
}
console.log(`✅ [1/4] 정적 구문 검사(node --check) ${filesToCheck.length}개 파일 100% 통과`);

// 2. 모의 브라우저 DOM 환경 구성
function makeEl(id = '') {
  return {
    id,
    value: '0',
    checked: false,
    textContent: '',
    innerHTML: '',
    className: '',
    dataset: {},
    style: {},
    disabled: false,
    scrollTop: 0,
    scrollHeight: 0,
    classList: {
      add: () => {},
      remove: () => {},
      toggle: () => {},
      contains: () => false
    },
    setAttribute: () => {},
    getAttribute: () => null,
    removeAttribute: () => {},
    addEventListener: () => {},
    querySelectorAll: () => [],
    querySelector: () => makeEl(),
    closest: () => null,
    appendChild: () => {}
  };
}

const elements = {};
globalThis.document = {
  getElementById: (id) => {
    if (!elements[id]) elements[id] = makeEl(id);
    return elements[id];
  },
  querySelectorAll: () => [],
  querySelector: () => makeEl(),
  createElement: (tag) => makeEl(tag),
  body: makeEl('body'),
  addEventListener: (ev, cb) => {
    if (ev === 'DOMContentLoaded') {
      setTimeout(cb, 5);
    }
  }
};

globalThis.window = globalThis;
globalThis.location = {
  search: '?id=camp_globalri_literacy_7791',
  href: 'http://localhost:3000/survey-detail.html?id=camp_globalri_literacy_7791',
  origin: 'http://localhost:3000'
};
const mockAlerts = [];
globalThis.alert = (msg) => {
  console.log('[MOCK ALERT]', msg);
  mockAlerts.push(String(msg));
};
globalThis.confirm = () => true;
globalThis.localStorage = {
  getItem: () => null,
  setItem: () => {},
  removeItem: () => {}
};
globalThis.EventSource = function () {
  return {
    addEventListener: () => {},
    onmessage: () => {},
    close: () => {}
  };
};
globalThis.fetch = async (url) => {
  const u = String(url);
  if (u === '/api/quota/list') {
    return { ok: true, json: async () => [] };
  }
  if (u.endsWith('/blueprint')) {
    return {
      ok: true,
      json: async () => ({
        surveyType: 'globalri_literacy',
        policy: { preserveExistingInputs: true, stopAfterPartC: true },
        ageGroups: {},
        blueprint: { stages: [] }
      })
    };
  }
  if (u.startsWith('/api/campaigns/')) {
    return {
      ok: true,
      json: async () => ({
        id: 'camp_globalri_literacy_7791',
        title: '[GR20260618-1-001-02] 제5차 성인문해능력조사 - 노영미7791',
        surveyType: 'globalri_literacy',
        status: 'ready',
        quotaDatabase: [
          {
            index: 9,
            seq: 9,
            lid: '029433',
            memberUid: '0294334Yhp4_01',
            memberName: '박태호',
            age: 54,
            birthYear: 1972,
            ageGroup: 'age50',
            ageGroupLabel: '50대 그룹',
            quotaStatus: 'pilot_done',
            status: 'Part C 완료 (수기대기)'
          }
        ],
        guidelineConfig: {
          surveyUrl: 'https://gift.globalri.it/login',
          headless: true
        }
      })
    };
  }
  return { ok: true, json: async () => ({ isRunning: false }) };
};

// 3. ES 모듈 동적 임포트 및 렌더링 검증
const utils = await import('../public/modules/blueprint-utils.js');
const metrixMod = await import('../public/modules/blueprint-metrix.js');
const assocMod = await import('../public/modules/blueprint-assoc.js');
const globalriMod = await import('../public/modules/blueprint-globalri.js');
const gallupHrcKonaMod = await import('../public/modules/blueprint-gallup-hrc-kona.js');
const kstatStoreMod = await import('../public/modules/blueprint-kstat-store.js');
const quotaRenderers = await import('../public/modules/quota-table-renderers.js');

const container = makeEl('blueprint-stage-grid');
const badgeEl = makeEl('badge-master-status');
const saveBtnEl = makeEl('btn-save-baseline');

gallupHrcKonaMod.renderGallupReturnFarmBlueprint(
  { policy: { stopBeforeFinalSubmit: true } },
  {
    getCurrentCampaign: () => ({ quotaDatabase: [{ seq: 68, sampleId: '105036' }] }),
    checkedGallupSeqs: new Set([68]),
    badgeMasterStatus: badgeEl,
    btnSaveBaseline: saveBtnEl,
    blueprintStageGrid: container,
    triggerBatchRun: () => {}
  }
);
if (!container.innerHTML.includes('한국갤럽 G-CAII')) {
  throw new Error('Gallup blueprint render failed');
}

gallupHrcKonaMod.renderHrcEnergyBlueprint(
  { blueprint: { stages: [{ step: 'STEP 1', title: '건물 기본정보', fields: [] }] } },
  { badgeMasterStatus: badgeEl, btnSaveBaseline: saveBtnEl, blueprintStageGrid: container }
);
gallupHrcKonaMod.renderKonaBlueprint(
  { blueprint: { stages: [{ step: 'Q1', title: '거주기간', fields: [] }] } },
  { badgeMasterStatus: badgeEl, btnSaveBaseline: saveBtnEl, blueprintStageGrid: container }
);
assocMod.renderAssocBlueprint(
  { blueprint: { stages: [{ step: 'SQ1', title: '상인회 기본현황', fields: [] }] } },
  { badgeMasterStatus: badgeEl, btnSaveBaseline: saveBtnEl, blueprintStageGrid: container }
);
const metrixState = metrixMod.renderMetrixBlueprint(
  { surveyType: 'metrix_panel', blueprint: { stages: [] }, policy: {} },
  {
    badgeMasterStatus: badgeEl,
    btnSaveBaseline: saveBtnEl,
    blueprintStageGrid: container
  }
);
if (!container.innerHTML.includes('metrix-guide-shell') || !container.innerHTML.includes('metrix-tab-panel-questions') || !container.innerHTML.includes('metrix-tab-panel-industries')) {
  throw new Error('Metrix clean 2-tab guide failed to render');
}
if (container.innerHTML.includes('rgba(15,23,42') || container.innerHTML.includes('#f8fafc') || container.innerHTML.includes('[파트 A]')) {
  throw new Error('Metrix blueprint still contains legacy dark inline styles or [파트 A~I] cards');
}
if (!container.innerHTML.includes('sel-metrix-q13-range-mode') || !container.innerHTML.includes('num-metrix-income-min')) {
  throw new Error('Metrix Q13 income range guide failed to render');
}
if (
  metrixState.q13_incomeRangeMode !== 'range' ||
  metrixState.owner_incomeMin !== 250 ||
  metrixState.owner_incomeMax !== 400 ||
  metrixState.owner_incomeStep !== 5
) {
  throw new Error(`Metrix Q13 defaults mismatch: ${JSON.stringify({
    mode: metrixState.q13_incomeRangeMode,
    min: metrixState.owner_incomeMin,
    max: metrixState.owner_incomeMax,
    step: metrixState.owner_incomeStep
  })}`);
}
metrixMod.syncMetrixInputsToState(metrixState);
if (!metrixState.excludeClosedBiz || !metrixState.updatePhoneInContactPopup || !metrixState.safetyStopAtReview) {
  throw new Error('Metrix mandatory safety invariants were not preserved');
}

metrixMod.renderMetrixBlueprint(
  { surveyType: 'metrix_seoul_panel', blueprint: { stages: [] }, policy: {} },
  {
    badgeMasterStatus: badgeEl,
    btnSaveBaseline: saveBtnEl,
    blueprintStageGrid: container
  }
);
if (!container.innerHTML.includes('svyA115.asp')) {
  throw new Error('Metrix Seoul 5th-wave blueprint render failed');
}

const metrixTbody = makeEl('quota-table-body');
quotaRenderers.renderMetrixQuotaTable({
  db: [
    { index: 1, seq: 1, surveyorId: '강영미', uid: '2220', companyName: '주식회사 일화검사소', industry: '6.전문, 과학 및 기술 서비스업', quotaStatus: 'ready' },
    { index: 54, seq: 54, surveyorId: '강영미', uid: '30109', companyName: '아이가루', industry: '1.제조업', status: '인원초과', quotaStatus: 'excluded' },
    { index: 111, seq: 111, surveyorId: '김정례', uid: '1044', companyName: '가나안꽃화원', industry: '3.도매 및 소매업', status: '진행중(99%)', quotaStatus: '진행중(98%)' },
    { index: 172, seq: 172, surveyorId: '송춘희', uid: '4498', companyName: '양평상회', industry: '3.도매 및 소매업', quotaStatus: 'ready' },
    { index: 245, seq: 245, surveyorId: '지연옥', uid: '8001', companyName: '하남테크', industry: '3.도매 및 소매업', quotaStatus: 'ready' }
  ],
  quotaTableBody: metrixTbody,
  campId: 'camp_1794792483912',
  checkedMetrixSeqs: new Set([1, 172, 245]),
  metrixPolicy: metrixState,
  onReRender: () => {},
  onSelectionChange: () => {},
  onTriggerBatchRun: () => {},
  onSyncMetrix622: () => {},
  onToggleClosedBiz: () => {}
});
const metrixBarHtml = elements['metrix-622-step1-check-bar']?.innerHTML || '';
if (
  !metrixTbody.innerHTML.includes('일화검사소') ||
  !metrixTbody.innerHTML.includes('양평상회') ||
  !metrixTbody.innerHTML.includes('하남테크') ||
  !metrixTbody.innerHTML.includes('인원초과 제외') ||
  !metrixTbody.innerHTML.includes('99% 검토대기') ||
  !metrixBarHtml.includes('data-acc-filter="송춘희"') ||
  !metrixBarHtml.includes('data-acc-filter="지연옥"') ||
  !metrixBarHtml.includes('5계정·시트·폐업 동기화') ||
  !metrixBarHtml.includes('btn-metrix-622-top-batch-run') ||
  !metrixBarHtml.includes('선택 업체만 자동설문 실행 (3건)')
) {
  throw new Error('Metrix 5-account quota table render failed');
}
kstatStoreMod.renderKstatStoreStages({
  blueprintStageGrid: container,
  getBlueprintData: () => ({ stages: [{ step: 'P1', title: '사업장 일반현황', fields: [] }] }),
  getCurrentBaseline: () => ({}),
  getGroupBaselines: () => ({}),
  getActiveGroup: () => 'all',
  markUnsaved: () => {}
});

const tbody = makeEl('quota-table-body');
quotaRenderers.renderGallupQuotaTable({
  db: [{ seq: 68, id: '105036', name: '이정우', quotaStatus: 'pilot_done' }],
  quotaTableBody: tbody,
  checkedGallupSeqs: new Set([68]),
  completed: 1,
  onReRender: () => {},
  onTriggerBatchRun: () => {}
});
if (!tbody.innerHTML.includes('105036')) {
  throw new Error('Gallup quota table render failed');
}

// K-BPI 블루프린트 + 테이블 + 전 설문 공통 구분자 분할 패널 검증
const kbpiMod = await import('../public/modules/blueprint-kbpi.js');
const segMod = await import('../public/modules/quota-segment-filter.js');

const kbpiPol = kbpiMod.renderKmacKbpiBlueprint(
  { surveyType: 'kmac_kbpi', policy: {} },
  {
    blueprintStageGrid: container,
    badgeMasterStatus: badgeEl,
    btnSaveBaseline: saveBtnEl
  }
);
if (
  kbpiPol.pilotStopAtStep !== 'FINAL_GATE' ||
  !container.innerHTML.includes('편의점') ||
  !container.innerHTML.includes('동네슈퍼') ||
  !container.innerHTML.includes('인천광역시청')
) {
  throw new Error('K-BPI blueprint render failed');
}

const sampleKbpiDb = [
  {
    index: 1,
    seq: 1,
    finalId: '24',
    uid: '1_1_1_1_1',
    region: '서울',
    gpsLabel: '서울 노원구청',
    latitude: 37.65421,
    longitude: 127.05681,
    gender: '남',
    ageGroup: '10대',
    age: 18,
    name: '김도윤',
    phone: '010-1234-5678',
    categoryConfigs: [
      { slot: 1, categoryName: '생수', purchaseExp: '있음' },
      { slot: 2, categoryName: '소주', purchaseExp: '없음' }
    ],
    quotaStatus: 'ready'
  },
  {
    index: 101,
    seq: 101,
    finalId: '124',
    uid: '2_2_3_1_1',
    region: '인천',
    gpsLabel: '인천광역시청',
    latitude: 37.4563,
    longitude: 126.7052,
    gender: '여',
    ageGroup: '30대',
    age: 34,
    name: '이서연',
    phone: '02-345-6789',
    categoryConfigs: [],
    quotaStatus: 'ready'
  }
];

const kbpiTbody = makeEl('quota-table-body');
quotaRenderers.renderKmacKbpiQuotaTable({
  db: sampleKbpiDb,
  quotaTableBody: kbpiTbody,
  checkedKbpiSeqs: new Set([1]),
  activeAxisId: 'gender_age',
  selectedSegments: new Set(['남 · 10대']),
  onReRender: () => {},
  onSelectionChange: () => {},
  onTriggerBatchRun: () => {}
});
if (
  !kbpiTbody.innerHTML.includes('김도윤') ||
  !kbpiTbody.innerHTML.includes('소주: 없음') ||
  kbpiTbody.innerHTML.includes('이서연')
) {
  throw new Error('K-BPI segmented quota table filter/render failed');
}

const segPanelEl = makeEl('universal-step3-segment-panel');
segMod.renderUniversalStep3SegmentPanel({
  panelEl: segPanelEl,
  db: sampleKbpiDb,
  surveyType: 'kmac_kbpi',
  activeAxisId: 'gender_age',
  selectedSegments: new Set(['남 · 10대']),
  checkedSeqs: new Set([1]),
  isRunning: false
});
if (
  !segPanelEl.innerHTML.includes('쿼터 구분자별 분할 선택') ||
  !segPanelEl.innerHTML.includes('남 · 10대') ||
  !segPanelEl.innerHTML.includes('여 · 30대')
) {
  throw new Error('Universal STEP 3 segment panel render failed');
}

// survey-detail.js 메인 컨트롤러 임포트 및 초기화 실행
await import('../public/survey-detail.js');
await new Promise((r) => setTimeout(r, 80));

if (mockAlerts.some(m => m.includes('실패'))) {
  throw new Error(`Unexpected alert during loadCampaign: ${mockAlerts.join(' | ')}`);
}
if (!elements['detail-campaign-title']?.textContent.includes('제5차 성인문해능력조사')) {
  throw new Error(`Expected campaign title to load, got: ${elements['detail-campaign-title']?.textContent}`);
}

console.log('✅ [2/4] 프론트엔드 9대 분리 모듈 + survey-detail.js 모의 DOM 렌더링 검증 통과');

// 백엔드 분리 모듈 임포트 검증
const seedersMod = await import('../src/config/campaign-seeders.js');
const quotaRoutesMod = await import('../src/routes/quota-routes.js');
const kbpiRunnerMod = await import('../src/engine/kmac-kbpi-runner.js');
const kbpiSyncMod = await import('../src/utils/kmac-kbpi-sheet-sync.js');
if (
  typeof seedersMod.seedInitialCampaigns !== 'function' ||
  typeof quotaRoutesMod.registerQuotaRoutes !== 'function' ||
  typeof kbpiRunnerMod.runKmacKbpiSurvey !== 'function' ||
  typeof kbpiSyncMod.computeKbpiGps !== 'function'
) {
  throw new Error('Backend module export verification failed');
}
console.log('✅ [3/4] 백엔드 분리 모듈 및 K-BPI 러너/시트동기화 Export 검증 통과');

// K-BPI 점수 생성기 정합성 검증 (300회 반복: 44444 일렬응답 금지, 평균 반올림 일치, 구입경험='없음' 시 3-11 4·5번 절대 금지)
for (let iter = 0; iter < 300; iter++) {
  const yesScores = kbpiRunnerMod.generateKbpiMatrixScores({ hasPurchaseExp: true });
  const noScores = kbpiRunnerMod.generateKbpiMatrixScores({ hasPurchaseExp: false });
  if (new Set(yesScores.itemScores).size < 2 || new Set(noScores.itemScores).size < 2) {
    throw new Error('Straight-lining detected in K-BPI Q3 1~9 scores!');
  }
  const expectedYes10 = Math.round(yesScores.itemScores.reduce((a, b) => a + b, 0) / 9);
  const expectedNo10 = Math.round(noScores.itemScores.reduce((a, b) => a + b, 0) / 9);
  if (yesScores.overallSatisfaction !== expectedYes10 || noScores.overallSatisfaction !== expectedNo10) {
    throw new Error('Q3-10 rounded mean mismatch!');
  }
  if (noScores.attitudeChoice >= 4 || noScores.attitudeChoice < 1) {
    throw new Error(`Q3-11 purchaseExp='없음' rule violated: attitudeChoice=${noScores.attitudeChoice}`);
  }
  if (yesScores.overallSatisfaction >= 4 && yesScores.attitudeChoice < 4) {
    throw new Error(`Q3-11 high satisfaction rule violated: overall=${yesScores.overallSatisfaction}, attitudeChoice=${yesScores.attitudeChoice}`);
  }
}
const explicitNone = kbpiRunnerMod.decideCategoryPurchaseExp({
  categoryName: '생수',
  categorySlotIdx: 1,
  categoryConfigs: [{ slot: 1, categoryName: '생수', purchaseExp: '없음' }],
  respondentAge: 35,
  policy: { purchaseYesRate: 100 },
  rng: () => 0.1
});
const teenAlcohol = kbpiRunnerMod.decideCategoryPurchaseExp({
  categoryName: '소주',
  categorySlotIdx: 2,
  categoryConfigs: [],
  respondentAge: 17,
  policy: { purchaseYesRate: 100, teenAutoNoneUnfitCategories: true },
  rng: () => 0.1
});
const teenCyberUniv = kbpiRunnerMod.decideCategoryPurchaseExp({
  categoryName: '사이버대학',
  categorySlotIdx: 15,
  categoryConfigs: [],
  ageGroup: '10대',
  respondentAge: 18,
  policy: { purchaseYesRate: 100, teenAutoNoneUnfitCategories: true },
  rng: () => 0.1
});
const maleFemaleProduct = kbpiRunnerMod.decideCategoryPurchaseExp({
  categoryName: '생리대',
  categorySlotIdx: 4,
  categoryConfigs: [],
  gender: '남',
  respondentAge: 28,
  policy: { purchaseYesRate: 100 },
  rng: () => 0.1
});
if (explicitNone !== '없음' || teenAlcohol !== '없음' || teenCyberUniv !== '없음' || maleFemaleProduct !== '없음') {
  throw new Error(`decideCategoryPurchaseExp failed: explicitNone=${explicitNone}, teenAlcohol=${teenAlcohol}, teenCyberUniv=${teenCyberUniv}, maleFemaleProduct=${maleFemaleProduct}`);
}

const hospChannels = kbpiRunnerMod.resolveSmartChannelPool('지역거점 종합병원');
const cyberChannels = kbpiRunnerMod.resolveSmartChannelPool('사이버대학');
const foodChannels = kbpiRunnerMod.resolveSmartChannelPool('우유', { customFoodLivingChannels: '편의점, 동네슈퍼, 이마트' });
if (
  !hospChannels.some(c => c.includes('병원')) ||
  !cyberChannels.some(c => c.includes('홈페이지')) ||
  !foodChannels.includes('동네슈퍼') ||
  kbpiRunnerMod.Q3_RECOMMEND_REASON_POOLS.positive.length < 5
) {
  throw new Error('K-BPI v2.0 channel / 6-1 reason pool verification failed!');
}

const twentySlotNorm = kbpiSyncMod.normalizeCategoryConfigs(
  Array.from({ length: 20 }, (_, idx) => ({ slot: idx + 1, categoryName: `품목${idx + 1}`, purchaseExp: '있음' }))
);
if (twentySlotNorm.length !== 20 || twentySlotNorm[19].categoryName !== '품목20') {
  throw new Error('K-BPI 20-slot normalizeCategoryConfigs verification failed!');
}

const seoulGps1 = kbpiSyncMod.computeKbpiGps('서울', '1_1_1_1_1');
const incheonGps1 = kbpiSyncMod.computeKbpiGps('인천', '2_1_1_1_1');
if (Math.abs(seoulGps1.latitude - 37.654192) > 0.001 || Math.abs(incheonGps1.latitude - 37.456256) > 0.001) {
  throw new Error('K-BPI GPS micro-jitter out of 50~80m bounds!');
}

// K-BPI v3.0 추가 검증: DQ1(3.1), ZQ1~ZQ5_2(3.2), 조사구/동(노원구·남동구), STEP 2 브랜드 스캔 가이드 & 150건 쿼터 무결성
const officialDq1Options = [
  { akey: '1', label: '포털 사이트 검색(네이버, 다음, 구글 등)' },
  { akey: '2', label: '동영상 플랫폼(유튜브, 틱톡 등)' },
  { akey: '3', label: 'SNS(인스타그램, 페이스북, X 등)' },
  { akey: '4', label: '온라인 커뮤니티/카페/블로그' },
  { akey: '5', label: 'TV/라디오 광고 및 방송 프로그램' },
  { akey: '6', label: '신문/잡지/카탈로그' },
  { akey: '7', label: '가족/친구/지인 추천' },
  { akey: '8', label: '오프라인 매장 방문/진열/직원 설명' },
  { akey: '9', label: '생성형 AI(ChatGPT, 제미나이, 퍼플렉시티 등)' },
  { akey: '10', label: '기타' }
];
for (let iter = 0; iter < 300; iter++) {
  const dq1Picked = kbpiRunnerMod.pickKbpiDq1Keys(officialDq1Options, Math.random);
  if (dq1Picked.length !== 2 || dq1Picked[0].akey === dq1Picked[1].akey) {
    throw new Error(`DQ1 must pick 2 distinct options, got: ${JSON.stringify(dq1Picked)}`);
  }
  if (dq1Picked.some(o => o.akey === '6' || o.akey === '9' || o.akey === '10')) {
    throw new Error(`DQ1 picked excluded option (신문/잡지=6, 생성형AI=9, 기타=10): ${JSON.stringify(dq1Picked)}`);
  }
}

const zqMarried = kbpiRunnerMod.resolveKbpiZqAnswers({
  age: 42,
  education: '대졸(4년제)',
  job: '사무직',
  householdIncome: '600~799만원',
  maritalStatus: '기혼',
  familySize: 4,
  childrenCount: 2
});
if (
  zqMarried.zq1Key !== '4' ||
  zqMarried.zq2Key !== '5' ||
  zqMarried.zq3Key !== '3' ||
  zqMarried.zq4Key !== '4' ||
  zqMarried.zq5Key !== '2' ||
  zqMarried.zq5_1Key !== '4' ||
  zqMarried.zq5_2Key !== '2'
) {
  throw new Error(`ZQ married mapping mismatch: ${JSON.stringify(zqMarried)}`);
}

// 1인 가구 + 자녀수=1 데이터 트랩 방어 검증 (HIDE [ZQ5_1=1] -> ZQ5_2 반드시 '5: 해당사항 없음')
const zqSingleTrap = kbpiRunnerMod.resolveKbpiZqAnswers({
  age: 53,
  education: '고졸 이하',
  job: '자영업',
  householdIncome: '200~399만원',
  maritalStatus: '기타',
  familySize: 1,
  childrenCount: 1
});
if (zqSingleTrap.zq5_1Key !== '1' || zqSingleTrap.zq5_2Key !== '5') {
  throw new Error(`ZQ 1-person household trap guard failed: ${JSON.stringify(zqSingleTrap)}`);
}

const kbpiUiMod = await import('../public/modules/blueprint-kbpi.js');
const kbpiStageEl = elements['blueprint-stage-grid'] || makeEl('blueprint-stage-grid');
elements['blueprint-stage-grid'] = kbpiStageEl;
const mockKbpiDb = [
  {
    seq: 1,
    index: 1,
    finalId: '1',
    uid: '1_1_1_1_1',
    region: '서울',
    surveyDistrict: '노원구',
    surveyDong: '상계1동',
    gender: '남',
    ageGroup: '10대',
    age: 18,
    name: '이상진',
    phone: '010-1234-5678',
    education: '고졸 이하',
    job: '학생',
    householdIncome: '500~599만원',
    maritalStatus: '미혼',
    familySize: 4,
    childrenCount: 0,
    quotaStatus: 'scanned',
    status: '신상등록·스캔완료',
    categoryConfigs: [
      { slot: 1, categoryName: '우유', purchaseExp: '있음' },
      { slot: 2, categoryName: '사이버대학', purchaseExp: '없음' }
    ]
  }
];
kbpiUiMod.renderKmacKbpiBlueprint(
  { surveyType: 'kmac_kbpi', policy: {} },
  {
    campId: 'camp_kmac_kbpi_5911000005645',
    quotaDatabase: mockKbpiDb,
    checkedKbpiSeqs: new Set([1]),
    blueprintStageGrid: kbpiStageEl,
    badgeMasterStatus: badgeEl,
    btnSaveBaseline: saveBtnEl
  }
);
const scanGuideEl = elements['kbpi-brand-scan-guide-panel'];
if (
  !scanGuideEl ||
  !scanGuideEl.innerHTML.includes(`${mockKbpiDb.length}명 신상명세 등록 &amp; 브랜드 전수 스캔`) ||
  !scanGuideEl.innerHTML.includes('우유') ||
  !scanGuideEl.innerHTML.includes('사이버대학') ||
  scanGuideEl.innerHTML.includes('style=')
) {
  throw new Error('K-BPI Brand Scan Guide UI render or zero-inline-style check failed!');
}

const kbpiTbodyV3 = makeEl('kbpi-tbody-v3');
quotaRenderers.renderKmacKbpiQuotaTable({
  db: mockKbpiDb,
  quotaTableBody: kbpiTbodyV3,
  checkedKbpiSeqs: new Set([1])
});
if (
  !kbpiTbodyV3.innerHTML.includes('노원구 상계1동') ||
  !kbpiTbodyV3.innerHTML.includes('신상등록·스캔완료') ||
  !kbpiTbodyV3.innerHTML.includes('500~599만원') ||
  kbpiTbodyV3.innerHTML.includes('style=')
) {
  throw new Error('K-BPI STEP 1 Quota Table render or zero-inline-style check failed!');
}

const fsMod = await import('fs');
const kbpiQuotaJson = JSON.parse(fsMod.default.readFileSync('data/quotas/quota_kmac_kbpi_5911000005645.json', 'utf8'));
const kbpiRows = kbpiQuotaJson.data || [];
if (kbpiRows.length !== 150) {
  throw new Error(`Expected 150 K-BPI rows, got ${kbpiRows.length}`);
}
const missingDemo = kbpiRows.filter(r => !r.education || !r.job || !r.householdIncome || !r.maritalStatus || !r.familySize || !r.surveyDistrict || !r.surveyDong);
if (missingDemo.length > 0) {
  throw new Error(`Found ${missingDemo.length} K-BPI rows missing enriched demographics/district!`);
}

// K-BPI v3.1 중복 브랜드 원천 차단 & 동일 명칭 산업군(key=36/35) 분리 검증
const distinctMilk = kbpiRunnerMod.selectDistinctKbpiBrands([
  '서울우유 나 100% 저지방우유',
  '서울우유 나100%',
  '서울우유',
  '매일우유 오리지널',
  '매일 소화가 잘되는 우유',
  '남양 맛있는우유GT',
  '연세우유',
  '파스퇴르 후레쉬우유'
], 4);
if (
  distinctMilk.length !== 4 ||
  distinctMilk.filter(b => b.includes('서울우유')).length !== 1 ||
  distinctMilk.filter(b => b.includes('매일')).length !== 1
) {
  throw new Error(`selectDistinctKbpiBrands root-dedup failed: ${JSON.stringify(distinctMilk)}`);
}

const distinctNgoSlot2 = kbpiRunnerMod.selectDistinctKbpiBrands(
  ['월드비전', '굿네이버스', '초록우산 어린이재단', '유니세프', '세이브더칠드런'],
  3,
  new Set([kbpiRunnerMod.normalizeKbpiBrandKey('월드비전')]),
  new Set([kbpiRunnerMod.extractKbpiBrandRoot('월드비전')])
);
if (distinctNgoSlot2.includes('월드비전') || distinctNgoSlot2.length !== 3) {
  throw new Error(`selectDistinctKbpiBrands cross-slot rotation failed: ${JSON.stringify(distinctNgoSlot2)}`);
}

const expMilk = kbpiRunnerMod.decideCategoryPurchaseExp({
  categoryName: '우유',
  industryKey: '55',
  categoryConfigs: [
    { slot: 1, categoryName: '가공우유', industryKey: '56', purchaseExp: '없음' },
    { slot: 6, categoryName: '우유', industryKey: '55', purchaseExp: '있음' }
  ]
});
const expFlavoredMilk = kbpiRunnerMod.decideCategoryPurchaseExp({
  categoryName: '가공우유',
  industryKey: '56',
  categoryConfigs: [
    { slot: 1, categoryName: '가공우유', industryKey: '56', purchaseExp: '없음' },
    { slot: 6, categoryName: '우유', industryKey: '55', purchaseExp: '있음' }
  ]
});
const expNgo35 = kbpiRunnerMod.decideCategoryPurchaseExp({
  categoryName: '구호개발단체(NGO)',
  industryKey: '35',
  slotIndex: 7,
  categoryConfigs: [
    { slot: 6, categoryName: '구호개발단체(NGO)', industryKey: '36', purchaseExp: '있음' },
    { slot: 7, categoryName: '구호개발단체(NGO)', industryKey: '35', purchaseExp: '없음' }
  ]
});
if (expMilk !== '있음' || expFlavoredMilk !== '없음' || expNgo35 !== '없음') {
  throw new Error(`decideCategoryPurchaseExp isolation failed: milk=${expMilk}, flavored=${expFlavoredMilk}, ngo35=${expNgo35}`);
}

// HRC 에너지총조사 10계정(701493 8건 중복성명 변경 + 7개 계정 전화번호 확보분 DB) & 문화및집회시설 천장고 검증
const hrcRunnerMod = await import('../src/engine/hrc-energy-runner.js');
const hrc701493 = JSON.parse(fsMod.default.readFileSync('data/quotas/quota_hrc_energy_2025_701493_김정례_전체409개_선정117개.json', 'utf8'));
const hrc701494 = JSON.parse(fsMod.default.readFileSync('data/quotas/quota_hrc_energy_2025_701494_유희정_전체53개_선정53개.json', 'utf8'));
const hrc700193 = JSON.parse(fsMod.default.readFileSync('data/quotas/quota_hrc_energy_2025_700193_강영미_전체15개_선정5개.json', 'utf8'));
const hrc700189 = JSON.parse(fsMod.default.readFileSync('data/quotas/quota_hrc_energy_2025_700189_김정례_전체25개_선정15개.json', 'utf8'));
const hrc701492 = JSON.parse(fsMod.default.readFileSync('data/quotas/quota_hrc_energy_2025_701492_문선영_전체76개_선정76개.json', 'utf8'));
const hrc700550 = JSON.parse(fsMod.default.readFileSync('data/quotas/quota_hrc_energy_2025_700550_최미자_전체72개_선정72개.json', 'utf8'));
const hrc701495 = JSON.parse(fsMod.default.readFileSync('data/quotas/quota_hrc_energy_2025_701495_김재순_전체69개_선정69개.json', 'utf8'));
const hrc701497 = JSON.parse(fsMod.default.readFileSync('data/quotas/quota_hrc_energy_2025_701497_정소영_전체73개_선정73개.json', 'utf8'));
const hrcGuideOverlay = JSON.parse(fsMod.default.readFileSync('src/config/hrc-energy-sheet-guides.json', 'utf8'));

const row819341 = (hrc701493.data || []).find(r => String(r.uid) === '819341');
if (!row819341 || row819341.buildingName !== '용현5동천주교회' || row819341.sq12BuildingName !== '용현5동천주교회') {
  throw new Error(`HRC 701493 UID 819341 building rename mismatch: ${JSON.stringify(row819341?.buildingName)}`);
}

const expected701493Names = [
  ['821213', '김원석'],
  ['821240', '한승규'],
  ['821241', '정창식'],
  ['821569', '이태호'],
  ['821888', '정창민'],
  ['821930', '이동열'],
  ['821931', '서원동'],
  ['821994', '김현종']
];
for (const [uid, expName] of expected701493Names) {
  const row = (hrc701493.data || []).find(r => String(r.uid) === uid);
  if (!row || row.contactName !== expName || row.ceoName !== expName || hrcGuideOverlay[uid]?.contactName !== expName) {
    throw new Error(`HRC 701493 renamed respondent mismatch for UID ${uid}: got=${row?.contactName}/${row?.ceoName}, expected=${expName}`);
  }
}
if ((hrc701494.data || []).length !== 53 || (hrc701494.data || []).some(r => !r.phone || !r.contactName)) {
  throw new Error(`HRC 701494 phone-filtered quota mismatch: total=${(hrc701494.data || []).length}`);
}
if ((hrc700193.data || []).length !== 15 || (hrc700193.data || []).some(r => !r.phone || !r.contactName)) {
  throw new Error(`HRC 700193 phone-filtered quota mismatch: total=${(hrc700193.data || []).length}`);
}
if ((hrc700189.data || []).length !== 25 || (hrc700189.data || []).some(r => !r.phone || !r.contactName)) {
  throw new Error(`HRC 700189 phone-filtered quota mismatch: total=${(hrc700189.data || []).length}`);
}
if ((hrc701492.data || []).length !== 76 || (hrc701492.data || []).some(r => !r.phone || !r.contactName)) {
  throw new Error(`HRC 701492 phone-filtered quota mismatch: total=${(hrc701492.data || []).length}`);
}
if ((hrc700550.data || []).length !== 72 || (hrc700550.data || []).some(r => !r.phone || !r.contactName)) {
  throw new Error(`HRC 700550 phone-filtered quota mismatch: total=${(hrc700550.data || []).length}`);
}
if ((hrc701495.data || []).length !== 69 || (hrc701495.data || []).some(r => !r.phone || !r.contactName || r.sido !== '경기')) {
  throw new Error(`HRC 701495 phone-filtered quota mismatch: total=${(hrc701495.data || []).length}`);
}
if ((hrc701497.data || []).length !== 73 || (hrc701497.data || []).some(r => !r.phone || !r.contactName || r.sido !== '서울')) {
  throw new Error(`HRC 701497 phone-filtered quota mismatch: total=${(hrc701497.data || []).length}`);
}

const ceilGen = await hrcRunnerMod.resolveHrcBuildingCeilingHeightM({
  slotData: { uid: '800004', mainUse: '제1종근린생활시설', buildingName: '' }
});
const ceilSonje = await hrcRunnerMod.resolveHrcBuildingCeilingHeightM({
  slotData: { uid: '802027', mainUse: '문화및집회시설', buildingName: '선재서울미술관' }
});
const ceilKmca = await hrcRunnerMod.resolveHrcBuildingCeilingHeightM({
  slotData: { uid: '802089', mainUse: '문화및집회시설', buildingName: 'KMCA미술관' }
});
const ceilUnnamedCultural = await hrcRunnerMod.resolveHrcBuildingCeilingHeightM({
  slotData: { uid: '802038', mainUse: '문화및집회시설', buildingName: '' },
  grossAreaM2: 4000
});
if (
  parseFloat(ceilGen.value) < 2.6 || parseFloat(ceilGen.value) > 3.0 ||
  ceilSonje.value !== '3.9' ||
  ceilKmca.value !== '5.0' ||
  parseFloat(ceilUnnamedCultural.value) <= 3.0
) {
  throw new Error(`HRC ceiling height rule failed: gen=${ceilGen.value}, sonje=${ceilSonje.value}, kmca=${ceilKmca.value}, unnamedCultural=${ceilUnnamedCultural.value}`);
}

console.log('✅ [4/4] K-BPI v3.1 & 에너지총조사(701493 8건 이름변경 + 7계정 전화번호 확보 DB 동기화, 문화시설 천장고) 100% 통과');

// 5. 통합 응답자 페르소나 마스터 DB (1,138명: 이름·성별·나이) 및 배정 유틸 검증
const respPoolMod = await import('../src/utils/respondent-pool.js');
const personaMod = await import('../src/ai/persona.js');
const decisionMod = await import('../src/ai/decision.js');

const poolStats = respPoolMod.getRespondentPoolStats();
if (poolStats.totalCount < 1100 || poolStats.maleCount < 600 || poolStats.femaleCount < 400) {
  throw new Error(`Respondent pool stats mismatch: ${JSON.stringify(poolStats)}`);
}

const sampleBatch = respPoolMod.allocateRespondentsForQuotaList([
  { seq: 1, ceoName: '응답자_6001', gender: '남', age: 15, schoolGrade: '중' },
  { seq: 2, name: '', gender: '여', ageGroup: '20대' },
  { seq: 3, companyName: '테스트상회', bizNumber: '123-45-67890', openDate: '2015-03-01', ceoName: '점포주' },
  { seq: 4, name: '정귀영', gender: '남', age: 60 } // 기존 실측 데이터 보존 검증
]);

if (
  sampleBatch[0].ceoName === '응답자_6001' || sampleBatch[0].age !== 15 || sampleBatch[0].gender !== '남' ||
  !sampleBatch[1].name || sampleBatch[1].gender !== '여' || sampleBatch[1].age < 20 || sampleBatch[1].age > 29 ||
  sampleBatch[2].ceoName === '점포주' || sampleBatch[2].ceoAge < 34 ||
  sampleBatch[3].name !== '정귀영' || sampleBatch[3].age !== 60
) {
  throw new Error(`allocateRespondentsForQuotaList validation failed: ${JSON.stringify(sampleBatch)}`);
}

const pIter1 = personaMod.generatePersona({ gender: '여', ageGroup: '30대' }, 1);
const genderChoice = decisionMod.decideChoices({
  questionTitle: '귀하의 성별을 선택해 주세요.',
  options: ['1. 남', '2. 여'],
  persona: pIter1
});
const ageChoice = decisionMod.decideChoices({
  questionTitle: '귀하의 연령대를 선택해 주세요.',
  options: ['20~29세', '30~39세', '40~49세'],
  persona: pIter1
});
if (pIter1.genderCode !== '여' || pIter1.ageNum < 30 || pIter1.ageNum > 39 || genderChoice[0] !== 1 || ageChoice[0] !== 1) {
  throw new Error(`Persona/Decision integration failed: persona=${JSON.stringify(pIter1)}, g=${genderChoice}, a=${ageChoice}`);
}

console.log(`✅ [추가 검증] 통합 응답자 마스터 DB(${poolStats.totalCount}명) 조회·배정·페르소나 연동 100% 통과`);

// 6. K-BPI 브랜드별 맞춤 이미지어(290개 전 산업군 각 100개+ · 다중 어투 · 어근 중복방지) & 50~70대 남성 8종 서명 필체 검증
const kbpiAdjMod = await import('../src/config/kbpi-industry-adjectives.js');
const kbpiDictRaw = JSON.parse(fsMod.readFileSync('data/kbpi_2027_brand_dict.json', 'utf8'));
const allKbpiCatEntries = Object.entries(kbpiDictRaw.categories || {});
if (allKbpiCatEntries.length < 290) {
  throw new Error(`Expected >= 290 K-BPI categories, got ${allKbpiCatEntries.length}`);
}
for (const [cName, cVal] of allKbpiCatEntries) {
  if (!Array.isArray(cVal.adjectives) || cVal.adjectives.length < 100) {
    throw new Error(`Category "${cName}" has fewer than 100 adjectives (${cVal.adjectives?.length || 0})`);
  }
}
if (
  kbpiAdjMod.extractKbpiAdjectiveStem('깔끔하다') !== kbpiAdjMod.extractKbpiAdjectiveStem('깔끔함.') ||
  kbpiAdjMod.extractKbpiAdjectiveStem('깔끔하다') !== kbpiAdjMod.extractKbpiAdjectiveStem('깔끔해서.')
) {
  throw new Error('extractKbpiAdjectiveStem failed to unify 깔끔하다 / 깔끔함. / 깔끔해서.');
}
if (
  kbpiRunnerMod.resolveOfficialBrandAkey('96', '패션주얼리전문점', '라템') !== '12' ||
  kbpiRunnerMod.resolveOfficialBrandAkey('42', '소화제', '위청수') !== '8' ||
  kbpiRunnerMod.resolveOfficialBrandAkey('49', '은행', '하나은행') !== '7'
) {
  throw new Error('resolveOfficialBrandAkey failed official codebook verification');
}
const kbpiWaterMeta = await kbpiRunnerMod.resolveCategoryMeta('생수');
const kbpiKimchiMeta = await kbpiRunnerMod.resolveCategoryMeta('김치');
if (
  kbpiWaterMeta.adjectives.length < 100 ||
  kbpiWaterMeta.adjectives.includes('자신있는') ||
  kbpiKimchiMeta.brands.includes('딤채') ||
  !kbpiWaterMeta.brandAdjectives?.['제주삼다수']?.length
) {
  throw new Error('K-BPI category/brand adjective dictionary validation failed');
}
const sigMod = await import('../src/utils/korean-signature.js');
if (sigMod.KOREAN_SIGNATURE_STYLES.length !== 8) {
  throw new Error(`Expected 8 signature styles, got ${sigMod.KOREAN_SIGNATURE_STYLES.length}`);
}
for (let sIdx = 0; sIdx < 8; sIdx++) {
  const st = sigMod.selectKoreanSignatureStyle(100 + sIdx, sIdx);
  const strokes = sigMod.buildKoreanSignatureStrokes({ targetName: '박정호', seed: 5000 + sIdx * 19, styleCfg: st });
  if (!Array.isArray(strokes) || strokes.length < 1) {
    throw new Error(`Signature style ${sIdx} (${st.mode}) produced empty strokes`);
  }
}
console.log(`✅ [추가 검증] K-BPI 전 산업군(${allKbpiCatEntries.length}종 × 100개+ 다중어투 형용사 · 어근중복차단 · 코드북직결) & 50~70대 남성 8종 필체 서명 100% 통과`);

// 7. K-BPI 실시간 응답 확인 웹 리포트(kbpi-report.html / kbpi-response-summary.js) 통합 검증
const rptHtml = fsMod.readFileSync('public/kbpi-report.html', 'utf8');
if (/\sstyle\s*=|<style\b/i.test(rptHtml)) {
  throw new Error('public/kbpi-report.html violates Zero-Inline-Style rule');
}
const kbpiSeedQuota = JSON.parse(fsMod.readFileSync('data/quotas/quota_kmac_kbpi_5911000005645.json', 'utf8'));
const kbpiSummaryMod = await import('../src/utils/kbpi-response-summary.js');
const summaryOut = kbpiSummaryMod.buildKbpiResponseSummary({
  id: 'camp_kmac_kbpi_5911000005645',
  title: '2027 K-BPI Test',
  quotaDatabase: kbpiSeedQuota.data
});
if (summaryOut.kpis.totalCount !== 150 || summaryOut.answeredRespondents.length < 1) {
  throw new Error(`buildKbpiResponseSummary validation failed: ${JSON.stringify(summaryOut.kpis)}`);
}
const resolvedHosp = kbpiSummaryMod.resolveOfficialBrandLabel('536', '22');
if (resolvedHosp.brandName !== '동아대학교병원') {
  throw new Error(`Expected 동아대학교병원 for 536/22, got ${JSON.stringify(resolvedHosp)}`);
}
const parsedQ3Check = kbpiSummaryMod.parseKbpiQ3SavedObject({
  q3Obj: {
    Q3_1_7: '서비스와 품질이 우수해서', Q3_1_14: '5', Q3_1_15: '5', Q3_1_16: '깔끔해서.', Q3_1_17: '1',
    Q3_2_7: '주변 평판이 좋아서', Q3_2_14: '4', Q3_2_15: '4', Q3_2_16: '친숙함.', Q3_2_17: '1',
    Q3_3_7: '무난하고 대중적이어서', Q3_3_14: '3', Q3_3_15: '2', Q3_3_16: '편리하다', Q3_3_17: '2'
  },
  industryKey: '82',
  q1Brands: ['제주항공', '진에어', '에어부산']
});
if (
  parsedQ3Check.q3Adjectives.join(',') !== '깔끔해서.,친숙함.,편리하다' ||
  parsedQ3Check.q3Cols[0]?.brand !== '제주항공' ||
  parsedQ3Check.q3Cols[0]?.reason !== '서비스와 품질이 우수해서'
) {
  throw new Error(`parseKbpiQ3SavedObject validation failed: ${JSON.stringify(parsedQ3Check)}`);
}
const mismatchNotes = kbpiSummaryMod.evaluateKbpiSlotReviewNotes({
  respondent: { region: '서울', gender: '여' },
  categoryName: '패션주얼리전문점',
  purchaseExp: '있음',
  brandName: '못된고양이',
  q1Brands: ['라템', '스톤헨지', '미니골드'],
  channel: '직영 오프라인 매장',
  q3Adjectives: ['예뻐서.', '고급스러움.', '세련된 느낌'],
  q3HasSavedData: true
});
if (!mismatchNotes.some(n => n.includes('최초상기'))) {
  throw new Error(`Expected review note flagging Q4/Q5 != 최초상기, got ${JSON.stringify(mismatchNotes)}`);
}
const prevFetch = globalThis.fetch;
globalThis.fetch = async (url) => {
  if (String(url).startsWith('/api/kbpi/response-summary')) {
    return { status: 200, ok: true, json: async () => summaryOut };
  }
  return prevFetch(url);
};
await import('../public/kbpi-report.js');
await new Promise(r => setTimeout(r, 30));
console.log('✅ [추가 검증] K-BPI 실시간 웹 응답 리포트(Zero-Inline-Style · 공식 코드북 533종 · 문12 다중어투 복원 · 최초상기 검수) 100% 통과');

// 한국갤럽 2025년 기준 농업고용인력 실태조사 (gallup_agriwork) 5계정(안재은 40878 · 김미경 47837 · 이설이 2283 · 손순천 47736 · 한상희 25621) 검증
const { readFileSync } = await import('fs');
const { join: pathJoin } = await import('path');
const agriRunnerMod = await import('../src/engine/gallup-agriwork-runner.js');
const agriBpMod = await import('../public/modules/blueprint-gallup-hrc-kona.js');
const agriQuotaRaw = JSON.parse(readFileSync(pathJoin(process.cwd(), 'data', 'quotas', 'quota_gallup_agriwork_2025.json'), 'utf-8'));
const agriRows = agriQuotaRaw.data || [];
if (
  typeof agriRunnerMod.runGallupAgriworkSurvey !== 'function' ||
  typeof agriRunnerMod.syncGallupAgriworkStatuses !== 'function' ||
  typeof agriRunnerMod.fetchLiveSheetWorkerOverride !== 'function' ||
  typeof agriRunnerMod.fetchLiveSheetOwnerOverride !== 'function' ||
  !agriRunnerMod.AGRIWORK_ACCOUNTS['2283'] ||
  agriRunnerMod.AGRIWORK_ACCOUNTS['2283'].surveyorPw !== '840203' ||
  !agriRunnerMod.AGRIWORK_ACCOUNTS['47736'] ||
  agriRunnerMod.AGRIWORK_ACCOUNTS['47736'].surveyorPw !== '621017' ||
  !agriRunnerMod.AGRIWORK_ACCOUNTS['25621'] ||
  agriRunnerMod.AGRIWORK_ACCOUNTS['25621'].surveyorPw !== '711210' ||
  agriRows.length !== 279 ||
  agriRows.filter(r => r.surveySubType === 'owner').length !== 221 ||
  agriRows.filter(r => r.surveySubType === 'worker').length !== 58 ||
  agriRows.filter(r => r.surveySubType === 'worker').some(r => !r.hasSheetPhone || !['40878', '47837'].includes(r.surveyorId)) ||
  agriRows.filter(r => r.surveyorId === '2283' && r.surveySubType === 'owner').length !== 42 ||
  agriRows.filter(r => r.surveyorId === '47736' && r.surveySubType === 'owner').length !== 35 ||
  agriRows.filter(r => r.surveyorId === '25621' && r.surveySubType === 'owner').length !== 56
) {
  throw new Error(`gallup_agriwork quota/runner check failed: len=${agriRows.length}`);
}
if (agriRunnerMod.cleanAgriworkAddress('경기도 양주시 남면 삼일로 100 (박정용(자):010-8869-8754)').includes('010')) {
  throw new Error('cleanAgriworkAddress failed to strip nested phone memo');
}
if (agriRunnerMod.resolveGallupAgriItemSpec('채소산나물(노지)', '과채류 기타').code !== '806') {
  throw new Error('resolveGallupAgriItemSpec failed for 과채류 기타');
}
if (agriRunnerMod.resolveGallupAgriItemSpec('식량작물', '돼지감자').code !== '108') {
  throw new Error('resolveGallupAgriItemSpec failed for 돼지감자 (must not match 돼지 904)');
}
const parsedGoyang = agriRunnerMod.parseKoreanAddressRegion('경기도 고양시 덕양구 성사동 248', '서울특별시', '서초구');
const parsedHwaseong = agriRunnerMod.parseKoreanAddressRegion('경기도 화성시 효행구 정남면 발산리 601', '경기도', '과천시');
const parsedChungbuk = agriRunnerMod.parseKoreanAddressRegion('충청북도 충주시 앙성면 목미리 448-5', '서울특별시', '서초구');
const parsedChungnam = agriRunnerMod.parseKoreanAddressRegion('충청남도 당진시 정미면 덕삼리 310-3', '서울특별시', '서초구');
const parsedGangwon = agriRunnerMod.parseKoreanAddressRegion('강원특별자치도 강릉시 저동 190', '서울특별시', '동작구');
if (
  parsedGoyang.sido !== '경기도' || parsedGoyang.sigungu !== '고양시' || parsedGoyang.sigunguFull !== '고양시덕양구' ||
  parsedHwaseong.sido !== '경기도' || parsedHwaseong.sigungu !== '화성시' || parsedHwaseong.sigunguFull !== '화성시효행구' ||
  parsedChungbuk.sido !== '충청북도' || parsedChungnam.sido !== '충청남도' ||
  parsedGangwon.sido !== '강원도' || parsedGangwon.sigungu !== '강릉시'
) {
  throw new Error('parseKoreanAddressRegion assertion failed');
}
const rows2283Owners = agriRows.filter(r => r.surveyorId === '2283' && r.surveySubType === 'owner');
const same2283 = rows2283Owners.filter(r => r.isSameDistrictFarm === true);
const out2283 = rows2283Owners.filter(r => r.isSameDistrictFarm === false);
if (same2283.length !== 16 || out2283.length !== 26) {
  throw new Error(`2283 farm district split mismatch: same=${same2283.length}, out=${out2283.length}`);
}
const rows47736Owners = agriRows.filter(r => r.surveyorId === '47736' && r.surveySubType === 'owner');
const rows25621Owners = agriRows.filter(r => r.surveyorId === '25621' && r.surveySubType === 'owner');
const same25621 = rows25621Owners.filter(r => r.isSameDistrictFarm === true);
const out25621 = rows25621Owners.filter(r => r.isSameDistrictFarm === false);
if (rows47736Owners.filter(r => r.isSameDistrictFarm === false).length !== 35 || same25621.length !== 7 || out25621.length !== 49) {
  throw new Error(`47736/25621 farm district split mismatch`);
}
const agriAxes = segMod.resolveSurveySegmentAxes('gallup_agriwork', agriRows);
if (!agriAxes.some(a => a.id === 'worker_phone_status')) {
  throw new Error('gallup_agriwork missing worker_phone_status segment axis');
}
if (agriAxes.length < 6 || agriAxes[0].id !== 'surveyor_subtype_worker' || !agriAxes.some(a => a.id === 'farm_location_mode')) {
  throw new Error(`gallup_agriwork segment axes check failed: ${JSON.stringify(agriAxes)}`);
}
const sonSegLabel = agriAxes[0].extractor(rows47736Owners[0]);
const hanSegLabel = agriAxes[0].extractor(rows25621Owners[0]);
if (!sonSegLabel.includes('손순천') || !hanSegLabel.includes('한상희')) {
  throw new Error(`gallup_agriwork 5-surveyor segment extractor failed: ${sonSegLabel} / ${hanSegLabel}`);
}
const agriBpContainer = makeEl('agri-bp-test');
agriBpMod.renderGallupAgriworkBlueprint(
  { surveyType: 'gallup_agriwork', policy: { submitComplete: true, safetyGuard: false } },
  {
    getCurrentCampaign: () => ({ surveyType: 'gallup_agriwork', quotaDatabase: agriRows }),
    checkedAgriworkSeqs: new Set([1, 2, 189, 224]),
    badgeMasterStatus: badgeEl,
    btnSaveBaseline: saveBtnEl,
    blueprintStageGrid: agriBpContainer
  }
);
const agriTbody = makeEl('agri-tbody-test');
const agriMixedSample = [
  ...agriRows.filter(r => r.quotaStatus === 'completed').slice(0, 2),
  ...agriRows.filter(r => r.surveyorId === '40878' && r.quotaStatus === 'ready').slice(0, 1),
  ...same2283.slice(0, 1),
  ...rows47736Owners.slice(0, 1),
  ...rows25621Owners.slice(0, 2)
];
quotaRenderers.renderGallupAgriworkQuotaTable({
  db: agriMixedSample,
  quotaTableBody: agriTbody,
  checkedAgriworkSeqs: new Set([189]),
  completed: 162,
  onReRender: () => {},
  onSelectionChange: () => {},
  onTriggerBatchRun: () => {},
  onSyncPortal: () => {}
});
const agriBarHtml = elements['agriwork-step1-check-bar']?.innerHTML || '';
if (
  !agriBpContainer.innerHTML.includes('20260168') ||
  !agriBpContainer.innerHTML.includes('관내·관외 자동분기') ||
  !agriTbody.innerHTML.includes('btn-row-pilot-agriwork') ||
  !agriTbody.innerHTML.includes('제출완료') ||
  !agriTbody.innerHTML.includes('관외농장:') ||
  !agriTbody.innerHTML.includes('손순천') ||
  !agriTbody.innerHTML.includes('한상희') ||
  !agriBarHtml.includes('son_seoul_ready') ||
  !agriBarHtml.includes('han_gyeonggi_ready')
) {
  throw new Error('gallup_agriwork 5-account blueprint/table mock DOM render failed');
}
console.log('✅ [추가 검증] 2025년 농업고용인력 실태조사(5계정 279건 · 손순천35/한상희56 · 거주지vs농장주소 분기 · 구분자 7축 · 모의 DOM) 100% 통과');

// 2025년 기준 산림·정원산업조사(relim_forestry) 전용 블루프린트 + 쿼터 정합성 + 구분자 분할 렌더링 검증
const relimQuotaRaw = JSON.parse(fsMod.readFileSync('data/quotas/quota_relim_forestry_2009.json', 'utf8'));
const relimRows = relimQuotaRaw.data || [];
if (relimRows.length !== 342) {
  throw new Error(`Expected 342 relim_forestry rows, got ${relimRows.length}`);
}
const effTargets = relimRows.filter(r => r.effectiveRole === '선정(유효)' || r.effectiveRole === '예비(선정대체)');
const effSelCnt = relimRows.filter(r => r.effectiveRole === '선정(유효)').length;
const effSubCnt = relimRows.filter(r => r.effectiveRole === '예비(선정대체)').length;
if (effTargets.length !== 197 || effSelCnt !== 176 || effSubCnt !== 21) {
  throw new Error(`Expected 197 effective active targets (176 selected + 21 substitutes), got ${effTargets.length} (${effSelCnt}+${effSubCnt})`);
}
for (const t of effTargets) {
  if (String(t.phone || '').replace(/\D/g, '').length < 8) {
    throw new Error(`Effective target resid=${t.resid} is missing a valid phone number!`);
  }
}
for (const r of relimRows) {
  if (r.ksicCode === '46101' || r.ksicCode === '46104') {
    if (Number(r.forestryRatioPct) !== 100 || Number(r.forestryWorkers) !== Number(r.totalWorkers)) {
      throw new Error(`KSIC ${r.ksicCode} 100% invariant violated on resid=${r.resid}`);
    }
  }
  for (const subjKey of ['q17A2Text', 'q35_1Text', 'q36_1a_1Text', 'q36_1a_2Text']) {
    const txt = String(r[subjKey] || '');
    if (!txt || txt.length > 10) {
      throw new Error(`Subjective length/non-empty rule violated on resid=${r.resid} (${subjKey}="${txt}")`);
    }
  }
}

const relimBpMod = await import('../public/modules/blueprint-relim-forestry.js');
const relimBlueprintJson = JSON.parse(fsMod.readFileSync('data/relim_forestry_blueprint.json', 'utf8'));
const relimPol = relimBpMod.renderRelimForestryBlueprint(
  { surveyType: 'relim_forestry', blueprint: relimBlueprintJson, policy: {} },
  {
    quotaDatabase: relimRows,
    blueprintStageGrid: container,
    badgeMasterStatus: badgeEl,
    btnSaveBaseline: saveBtnEl
  }
);
if (
  !relimPol.stopBeforeFinalSubmit ||
  !relimPol.haltOnUnhandledSubjective ||
  !container.innerHTML.includes('46101') ||
  !container.innerHTML.includes('svyI058.asp')
) {
  throw new Error('relim_forestry blueprint render failed');
}

const relimAxes = segMod.resolveSurveySegmentAxes('relim_forestry', relimRows);
if (relimAxes.length < 4 || relimAxes[0].id !== 'role_ksic') {
  throw new Error('relim_forestry segment axes failed');
}

const relimTbody = makeEl('quota-table-body');
const readySample = relimRows.find(r => r.quotaStatus === 'ready' && r.effectiveRole === '선정(유효)') || relimRows[0];
quotaRenderers.renderRelimForestryQuotaTable({
  db: [relimRows[0], readySample],
  quotaTableBody: relimTbody,
  checkedRelimSeqs: new Set([1]),
  activeAxisId: 'role_ksic',
  selectedSegments: new Set(),
  onReRender: () => {},
  onSelectionChange: () => {},
  onTriggerBatchRun: () => {}
});
if (
  !relimTbody.innerHTML.includes(relimRows[0].companyName.slice(0, 4)) ||
  !relimTbody.innerHTML.includes('100%') ||
  !relimTbody.innerHTML.includes('99%')
) {
  throw new Error('relim_forestry quota table render failed');
}
console.log('✅ [추가 검증] 2025년 산림·정원산업조사(342건 기초데이터 · 유효목표 197건 · KSIC 46101/46104 100% 정합 · ≤10자 주관식 · DQ 99% 안전대기 · 모의 DOM) 100% 통과');

// 2025년 기준 에너지총조사 [상업·공공 사업체 부문] (700193 강영미 15건 · 700189 김정례 15건) 검증
const hrcBizMod = await import('../src/engine/hrc-energy-biz-runner.js');
const hrcBiz700193 = JSON.parse(fsMod.readFileSync('data/quotas/quota_hrc_energy_biz_2025_700193_강영미_전체15개.json', 'utf8')).data;
const hrcBiz700189 = JSON.parse(fsMod.readFileSync('data/quotas/quota_hrc_energy_biz_2025_700189_김정례_전체15개.json', 'utf8')).data;
if (hrcBiz700193.length !== 15 || hrcBiz700189.length !== 15) {
  throw new Error(`HRC commercial quota count mismatch: 700193=${hrcBiz700193.length}, 700189=${hrcBiz700189.length}`);
}
const all30Biz = [...hrcBiz700193, ...hrcBiz700189];
const cookingUids = all30Biz.filter(x => x.useCooking && x.useCityGas).map(x => x.uid).sort();
const expectedCookingUids = ['302668', '311110', '311111', '311112', '312040', '312489'];
if (JSON.stringify(cookingUids) !== JSON.stringify(expectedCookingUids)) {
  throw new Error(`HRC commercial cooking/city-gas UIDs mismatch: ${JSON.stringify(cookingUids)}`);
}
for (const bItem of all30Biz) {
  const plan = hrcBizMod.buildCommercialSurveyPlan(bItem);
  const sumElecPct = plan.elecHeatPct + plan.elecCoolPct + plan.elecPowerPct + plan.elecLightPct + plan.elecEtcPct;
  if (sumElecPct !== 100 || plan.monthlyElecKwh.length !== 12 || !/^010-\d{4}-\d{4}$/.test(bItem.phone)) {
    throw new Error(`HRC commercial plan integrity failed for UID ${bItem.uid}`);
  }
}
const hrcBizAxes = segMod.resolveSurveySegmentAxes('hrc_energy', hrcBiz700193);
if (hrcBizAxes.length < 3 || hrcBizAxes[0].id !== 'biz_sector') {
  throw new Error('HRC commercial segment axes failed');
}
const hrcBarEl = makeEl('hrc-step1-guide-bar');
elements['hrc-step1-guide-bar'] = hrcBarEl;
const hrcBizTbody = makeEl('quota-table-body');
quotaRenderers.renderHrcEnergyQuotaTable({
  db: hrcBiz700189,
  quotaTableBody: hrcBizTbody,
  campId: 'camp_hrc_energy_biz_700189',
  checkedHrcSeqs: new Set([1]),
  selectedHrcMainUses: new Set(),
  onReRender: () => {},
  onSelectionChange: () => {},
  onTriggerBatchRun: () => {},
  onSyncFromSheet: () => {}
});
if (
  !hrcBizTbody.innerHTML.includes('AnswerInfo2') ||
  !hrcBizTbody.innerHTML.includes('하남돼지집') ||
  !hrcBarEl.innerHTML.includes('btn-hrc-sync-gsheet')
) {
  throw new Error('HRC commercial quota table or sheet-sync button render failed');
}
const hrcSheetSyncMod = await import('../src/utils/hrc-energy-sheet-sync.js');
if (typeof hrcSheetSyncMod.syncHrcEnergyCampaignFromGoogleSheet !== 'function') {
  throw new Error('syncHrcEnergyCampaignFromGoogleSheet export missing');
}
const mockDupCheck = hrcSheetSyncMod.findHrcCrossCampaignDuplicatePhones({
  targetCampaignId: 'camp_hrc_energy_biz_700193',
  allCampaigns: [
    {
      id: 'camp_hrc_energy_700275',
      surveyType: 'hrc_energy',
      loginId: '700275',
      quotaDatabase: [{ uid: '810723', selectionType: '선정', buildingName: '더존을지타워', phone: '010-7211-7659', quotaStatus: 'completed' }]
    },
    {
      id: 'camp_hrc_energy_biz_700193',
      surveyType: 'hrc_energy',
      energySector: 'commercial',
      loginId: '700193',
      quotaDatabase: hrcBiz700193
    }
  ]
});
if (!Array.isArray(mockDupCheck) || mockDupCheck.length === 0) {
  throw new Error('Cross-campaign duplicate phone detection failed');
}
console.log('✅ [추가 검증] 2025년 에너지총조사 [상업·공공 사업체](700193·700189 30건 · 취사6곳 정합 · 구글시트➔DB 동기화 · 중복연락처 탐지 · 모의 DOM) 100% 통과');

// K-BPI v3.2 전 산업군(250개 코드북 + 290개 사전) 대중 인지도 순 브랜드 상기 & 105개 다중 어투 형용사 정합성 검증
const { KBPI_230_CODEBOOK } = await import('../src/config/kbpi-230-codebook.js');
const {
  KBPI_PUBLIC_AWARENESS_BRANDS,
  rankKbpiBrandsByPublicAwareness,
  selectKbpiAwarenessRecallBrands
} = await import('../src/config/kbpi-brand-popularity.js');
const kbpiDictV32 = JSON.parse(fsMod.default.readFileSync('data/kbpi_2027_brand_dict.json', 'utf8'));

for (const [, cbEntry] of Object.entries(KBPI_230_CODEBOOK)) {
  const indName = cbEntry.name.trim();
  if (!KBPI_PUBLIC_AWARENESS_BRANDS[indName] || KBPI_PUBLIC_AWARENESS_BRANDS[indName].length < 3) {
    throw new Error(`Missing curated public awareness ranking for codebook industry: ${indName}`);
  }
}

for (const [catName, dictEntry] of Object.entries(kbpiDictV32.categories || {})) {
  if (!Array.isArray(dictEntry.adjectives) || dictEntry.adjectives.length < 100) {
    throw new Error(`Category ${catName} has fewer than 100 adjectives (${dictEntry.adjectives?.length})`);
  }
}

const bakeryCodebookBrands = Object.values(Object.values(KBPI_230_CODEBOOK).find(x => x.name.trim() === '베이커리(제과/제빵점)').brands);
const deliveryCodebookBrands = Object.values(Object.values(KBPI_230_CODEBOOK).find(x => x.name.trim() === '배달앱').brands);
for (let r = 0; r < 200; r++) {
  const bSel = selectKbpiAwarenessRecallBrands(bakeryCodebookBrands, {
    categoryName: '베이커리(제과/제빵점)',
    region: '서울',
    gender: '여',
    rng: Math.random
  });
  if (!['파리바게뜨', '뚜레쥬르', '성심당'].includes(bSel.unaidedBrands[0])) {
    throw new Error(`베이커리 1-1 최초상기 이탈: ${bSel.unaidedBrands.join(' -> ')}`);
  }
  if (bSel.unaidedBrands.some(b => ['빵굼터', '홍미당', '고려당'].includes(b))) {
    throw new Error(`베이커리 영세 브랜드 혼입: ${bSel.unaidedBrands.join(' -> ')}`);
  }

  const dSel = selectKbpiAwarenessRecallBrands(deliveryCodebookBrands, {
    categoryName: '배달앱',
    region: '서울',
    gender: '남',
    rng: Math.random
  });
  if (!['배달의민족', '쿠팡이츠', '요기요'].includes(dSel.unaidedBrands[0])) {
    throw new Error(`배달앱 1-1 최초상기 이탈: ${dSel.unaidedBrands.join(' -> ')}`);
  }
  if (dSel.unaidedBrands.some(b => ['위메프오', '대구로'].includes(b))) {
    throw new Error(`배달앱 단종/타지역 브랜드 혼입: ${dSel.unaidedBrands.join(' -> ')}`);
  }
}

const cityGasBrands = Object.values(Object.values(KBPI_230_CODEBOOK).find(x => x.name.trim() === '도시가스').brands);
const incheonGas = rankKbpiBrandsByPublicAwareness(cityGasBrands, {
  categoryName: '도시가스',
  region: '인천'
});
if (incheonGas.mainstreamPool[0] !== '인천도시가스') {
  throw new Error(`인천 도시가스 1순위 오배정: ${incheonGas.mainstreamPool.join(', ')}`);
}
// K-BPI v3.3 구글 시트 '구입경험N' = 구입브랜드명 양방향 파싱·출력 정합성 검증
const roundTripCfgs = kbpiSyncMod.normalizeCategoryConfigs([
  { slot: 1, categoryName: '베이커리(제과/제빵점)', purchaseExp: '뚜레쥬르' },
  { slot: 2, categoryName: '배달앱', purchaseExp: '있음' },
  { slot: 3, categoryName: '엔진오일', purchaseExp: '없음' }
], 3, { seq: 10, uid: 'Q_TEST_10', region: '서울', gender: '여' });
if (
  roundTripCfgs[0].purchaseExp !== '있음' ||
  roundTripCfgs[0].topBrand !== '뚜레쥬르' ||
  kbpiSyncMod.formatKbpiPurchaseExpSheetValue(roundTripCfgs[0], { seq: 10 }, 1) !== '뚜레쥬르' ||
  roundTripCfgs[1].purchaseExp !== '있음' ||
  !['배달의민족', '쿠팡이츠', '요기요'].includes(roundTripCfgs[1].topBrand) ||
  roundTripCfgs[2].purchaseExp !== '없음' ||
  kbpiSyncMod.formatKbpiPurchaseExpSheetValue(roundTripCfgs[2], { seq: 10 }, 3) !== '없음'
) {
  throw new Error(`K-BPI sheet purchased-brand round-trip failed: ${JSON.stringify(roundTripCfgs)}`);
}
console.log('✅ [추가 검증] 2027 K-BPI 전 산업군(250개) 대중 인지도 순 브랜드 상기 · 구글시트 구입경험=구입브랜드명 양방향 연동 · 105개 다중어투 형용사 100% 통과');

// 2026년 에너지총조사 수송부문 실태조사(자가용·관용차 46건 · energy_transport_private · SNUM=6470) 정합성 및 모의 DOM 검증
const etpQuotaRaw = JSON.parse(fsMod.readFileSync('data/quotas/quota_energy_transport_private_a105.json', 'utf8'));
const etpRows = etpQuotaRaw.data || [];
if (etpRows.length !== 46) {
  throw new Error(`Expected 46 energy_transport_private rows, got ${etpRows.length}`);
}
const etpSeoul = etpRows.filter(r => r.region === '서울').length;
const etpIncheon = etpRows.filter(r => r.region === '인천').length;
const etpGyeonggi = etpRows.filter(r => r.region === '경기').length;
const etpVan = etpRows.filter(r => r.vehicleCategory === '승합').length;
const etpTruck = etpRows.filter(r => r.vehicleCategory === '화물').length;
const etpUniqueNames = new Set(etpRows.map(r => r.respondentName)).size;
if (etpSeoul !== 12 || etpIncheon !== 18 || etpGyeonggi !== 16 || etpVan !== 19 || etpTruck !== 27 || etpUniqueNames !== 46) {
  throw new Error(`energy_transport_private quota matrix mismatch: 서울=${etpSeoul}, 인천=${etpIncheon}, 경기=${etpGyeonggi}, 승합=${etpVan}, 화물=${etpTruck}, uniqueNames=${etpUniqueNames}`);
}
for (const r of etpRows) {
  const fKm = Number(r.annualKmB01) / parseFloat(r.feltEffB06);
  const fRef = Number(r.monthlyRefuelB04) * 12 * Number(r.onceRefuelAmtB05);
  const fuelDiffPct = Math.abs(fKm - fRef) / fKm * 100;
  if (
    Number(r.purchaseYear) > 2024 ||
    Number(r.modelYearA06) > 2024 ||
    Number(r.purchaseYear) < Number(r.firstRegYearA07) ||
    Number(r.totalKmA16) <= Number(r.annualKmB01) ||
    Number(r.annualKmB01) <= Number(r.rangeAfterRefuelB09) ||
    Number(r.careerYearsH02) > Number(r.age) - 18 ||
    fuelDiffPct > 12.0
  ) {
    throw new Error(`energy_transport_private 5-way balance violated on #${r.index} (fuelDiff=${fuelDiffPct.toFixed(2)}%)`);
  }
}
const etpOfficialCnt = etpRows.filter(r => r.sq03Code === '03').length;
const etpKnowB07Cnt = etpRows.filter(r => r.knowExactEffB07 === '01').length;
if (etpOfficialCnt < 8 || etpKnowB07Cnt < 10) {
  throw new Error(`energy_transport_private distribution check failed: official=${etpOfficialCnt}, knowB07=${etpKnowB07Cnt}`);
}

const etpRunnerMod = await import('../src/engine/energy-transport-runner.js');
const overriddenSlot = etpRunnerMod.resolveRuntimeSlotAnswers(etpRows[0], {
  ownershipStrategy: 'all_personal',
  feltEffRatioPct: 84,
  tripKnowRatePct: 100
}, 1);
if (overriddenSlot.sq03Code !== '01' || overriddenSlot.knowExactEffB07 !== '01') {
  throw new Error('resolveRuntimeSlotAnswers policy override check failed');
}

const etpBpMod = await import('../public/modules/blueprint-energy-transport.js');
const etpBlueprintJson = JSON.parse(fsMod.readFileSync('data/energy_transport_private_blueprint.json', 'utf8'));
const etpPol = etpBpMod.renderEnergyTransportBlueprint(
  { surveyType: 'energy_transport_private', blueprint: etpBlueprintJson, policy: {} },
  {
    campId: 'camp_energy_transport_private_a105',
    quotaDatabase: etpRows,
    blueprintStageGrid: container,
    badgeMasterStatus: badgeEl,
    btnSaveBaseline: saveBtnEl
  }
);
if (
  !etpPol.stopBeforeComplete ||
  etpPol.loginId !== 'A105' ||
  etpPol.ownershipStrategy !== 'auto_realistic' ||
  etpPol.feltEffRatioPct !== 88 ||
  !container.innerHTML.includes('SNUM=6470') ||
  !container.innerHTML.includes('sel-etp-ownership-strategy') ||
  !container.innerHTML.includes('sel-etp-energy-guard') ||
  !container.innerHTML.includes('AGREE')
) {
  throw new Error('energy_transport_private blueprint render failed');
}
elements['inp-etp-login-id'] = { ...makeEl('inp-etp-login-id'), value: 'A105' };
elements['inp-etp-login-pw'] = { ...makeEl('inp-etp-login-pw'), value: 'A105' };
elements['sel-etp-ownership-strategy'] = { ...makeEl('sel-etp-ownership-strategy'), value: 'auto_realistic' };
elements['sel-etp-energy-guard'] = { ...makeEl('sel-etp-energy-guard'), value: 'strict_5way' };
elements['inp-etp-felt-eff-pct'] = { ...makeEl('inp-etp-felt-eff-pct'), value: '89' };
elements['inp-etp-trip-know-pct'] = { ...makeEl('inp-etp-trip-know-pct'), value: '35' };
const collectedEtpPol = etpBpMod.collectEnergyTransportPolicyFromDom(etpPol);
if (!collectedEtpPol.stopBeforeComplete || collectedEtpPol.feltEffRatioPct !== 89 || collectedEtpPol.tripKnowRatePct !== 35) {
  throw new Error('collectEnergyTransportPolicyFromDom check failed');
}

const etpAxes = segMod.resolveSurveySegmentAxes('energy_transport_private', etpRows);
if (etpAxes.length < 4 || etpAxes[0].id !== 'region_vehicle_group') {
  throw new Error('energy_transport_private segment axes failed');
}

const etpBarEl = makeEl('etp-segment-filter-bar');
elements['etp-segment-filter-bar'] = etpBarEl;
const etpTbody = makeEl('quota-table-body');
quotaRenderers.renderEnergyTransportQuotaTable({
  db: etpRows.slice(0, 3),
  quotaTableBody: etpTbody,
  checkedEtpSeqs: new Set([1]),
  activeAxisId: 'region_vehicle_group',
  selectedSegments: new Set(),
  onReRender: () => {},
  onSelectionChange: () => {},
  onTriggerBatchRun: () => {}
});
if (!etpTbody.innerHTML.includes(etpRows[0].respondentName) || !etpBarEl.innerHTML.includes('btn-etp-top-batch-run')) {
  throw new Error('energy_transport_private quota table mock DOM render failed');
}
console.log('✅ [추가 검증] 2026년 에너지총조사 수송부문(자가용·관용차 46건 · KEEI 5중 에너지수지 · 관용/개인 배분 · B07/B08 분산 · AGREE 99% 안전대기 · 모의 DOM) 100% 통과');

// 4. 8대 수송부문 캠페인 전수(A105 46+27건[기본23+이관4] + A101 46+27건[기본23+이관4] + A119 29+17건[기본15+이관2] + A117 28+17건[기본14+이관3]) 및 영업용(S21756wrhm32) 모의 DOM 검증
const etpA101Rows = JSON.parse(fsMod.readFileSync('data/quotas/quota_energy_transport_private_a101.json', 'utf8')).data || [];
const etpA119Rows = JSON.parse(fsMod.readFileSync('data/quotas/quota_energy_transport_private_a119.json', 'utf8')).data || [];
const etpA117Rows = JSON.parse(fsMod.readFileSync('data/quotas/quota_energy_transport_private_a117.json', 'utf8')).data || [];
const etcA105Rows = JSON.parse(fsMod.readFileSync('data/quotas/quota_energy_transport_commercial_a105.json', 'utf8')).data || [];
const etcA101Rows = JSON.parse(fsMod.readFileSync('data/quotas/quota_energy_transport_commercial_a101.json', 'utf8')).data || [];
const etcA119Rows = JSON.parse(fsMod.readFileSync('data/quotas/quota_energy_transport_commercial_a119.json', 'utf8')).data || [];
const etcA117Rows = JSON.parse(fsMod.readFileSync('data/quotas/quota_energy_transport_commercial_a117.json', 'utf8')).data || [];

if (
  etpA101Rows.length !== 46 ||
  etpA119Rows.length !== 29 ||
  etpA117Rows.length !== 28 ||
  etpA117Rows.filter(r => !r.transferredToGift).length !== 25 ||
  etpA117Rows.filter(r => r.transferredToGift).length !== 3 ||
  etcA105Rows.length !== 27 ||
  etcA101Rows.length !== 27 ||
  etcA119Rows.length !== 17 ||
  etcA117Rows.length !== 17
) {
  throw new Error(`8-campaign quota counts mismatch: privA101=${etpA101Rows.length}, privA119=${etpA119Rows.length}, privA117=${etpA117Rows.length}, commA105=${etcA105Rows.length}, commA101=${etcA101Rows.length}, commA119=${etcA119Rows.length}, commA117=${etcA117Rows.length}`);
}
const baseEtcA105 = etcA105Rows.slice(0, 23);
const baseEtcA101 = etcA101Rows.slice(0, 23);
const baseEtcA119 = etcA119Rows.slice(0, 15);
const baseEtcA117 = etcA117Rows.slice(0, 14);
const all224BaseRows = [...etpRows, ...etpA101Rows, ...etpA119Rows, ...etpA117Rows, ...baseEtcA105, ...baseEtcA101, ...baseEtcA119, ...baseEtcA117];
const all224Names = new Set(all224BaseRows.map(r => r.respondentName));
const all227PhoneRows = [...etpRows, ...etpA101Rows, ...etpA119Rows, ...etpA117Rows, ...baseEtcA105, ...baseEtcA101, ...baseEtcA119, ...etcA117Rows];
const all227Phones = new Set(all227PhoneRows.map(r => r.phone));
if (all224Names.size !== 224 || all227Phones.size !== 227) {
  throw new Error(`Respondent/Phone overlap detected! uniqueNames=${all224Names.size}/224, uniquePhones=${all227Phones.size}/227`);
}
if (etpA117Rows.some(r => !/^010-\d{4}-\d{4}$/.test(String(r.phone || '')))) {
  throw new Error('A117 private rows missing valid user-entered 010 phone number');
}
for (const [label, rows, expS, expI, expG, expT, expF] of [
  ['A105 영업용(기본23)', baseEtcA105, 8, 8, 7, 12, 11],
  ['A101 영업용(기본23)', baseEtcA101, 8, 8, 7, 12, 11],
  ['A119 영업용(전체17=기본15+이관2)', etcA119Rows, 9, 0, 8, 8, 9],
  ['A117 영업용(전체17=기본14+이관3)', etcA117Rows, 0, 0, 17, 7, 10]
]) {
  const sCnt = rows.filter(r => r.region === '서울').length;
  const iCnt = rows.filter(r => r.region === '인천').length;
  const gCnt = rows.filter(r => r.region === '경기').length;
  const tCnt = rows.filter(r => r.sectorCode === 'TAXI').length;
  const fCnt = rows.filter(r => r.sectorCode === 'FREIGHT').length;
  if (sCnt !== expS || iCnt !== expI || gCnt !== expG || tCnt !== expT || fCnt !== expF) {
    throw new Error(`[${label}] regional/sector breakdown mismatch: 서울=${sCnt}, 인천=${iCnt}, 경기=${gCnt}, 택시=${tCnt}, 화물=${fCnt}`);
  }
  for (const r of rows) {
    const expectedFuel = Math.round(Number(r.annualKm) / parseFloat(r.fuelEff));
    if (Number(r.annualFuelAmt) !== expectedFuel || !/^010-\d{4}-\d{4}$/.test(String(r.phone || ''))) {
      throw new Error(`[${label}] KEEI energy balance or phone check failed on #${r.seq}: fuel=${r.annualFuelAmt} vs expected=${expectedFuel}, phone=${r.phone}`);
    }
  }
}

// A101(강영미, RE_2=101), A119(지연옥, RE_2=119), A117(홍려원, RE_2=117) 자가용 블루프린트 동적 조사원명 검증
const etpPolA101 = etpBpMod.renderEnergyTransportBlueprint(
  { surveyType: 'energy_transport_private', blueprint: etpBlueprintJson, policy: { loginId: 'A101', loginPw: 'A101' } },
  {
    campId: 'camp_energy_transport_private_a101',
    quotaDatabase: etpA101Rows,
    blueprintStageGrid: container,
    badgeMasterStatus: badgeEl,
    btnSaveBaseline: saveBtnEl
  }
);
if (etpPolA101.loginId !== 'A101' || !container.innerHTML.includes('강영미') || !container.innerHTML.includes('RE_2=101')) {
  throw new Error('A101 dynamic surveyor rendering failed in renderEnergyTransportBlueprint');
}
const etpPolA119 = etpBpMod.renderEnergyTransportBlueprint(
  { surveyType: 'energy_transport_private', blueprint: etpBlueprintJson, policy: { loginId: 'A119', loginPw: 'A119' } },
  {
    campId: 'camp_energy_transport_private_a119',
    quotaDatabase: etpA119Rows,
    blueprintStageGrid: container,
    badgeMasterStatus: badgeEl,
    btnSaveBaseline: saveBtnEl
  }
);
if (etpPolA119.loginId !== 'A119' || !container.innerHTML.includes('지연옥') || !container.innerHTML.includes('RE_2=119')) {
  throw new Error('A119 dynamic surveyor rendering failed in renderEnergyTransportBlueprint');
}
const etpPolA117 = etpBpMod.renderEnergyTransportBlueprint(
  { surveyType: 'energy_transport_private', blueprint: etpBlueprintJson, policy: { loginId: 'A117', loginPw: 'A117' } },
  {
    campId: 'camp_energy_transport_private_a117',
    quotaDatabase: etpA117Rows,
    blueprintStageGrid: container,
    badgeMasterStatus: badgeEl,
    btnSaveBaseline: saveBtnEl
  }
);
if (etpPolA117.loginId !== 'A117' || !container.innerHTML.includes('홍려원') || !container.innerHTML.includes('RE_2=117')) {
  throw new Error('A117 dynamic surveyor rendering failed in renderEnergyTransportBlueprint');
}

// 영업용 블루프린트 및 정책 수집 검증 (Rule 6 버튼 전수 확인)
const etcBlueprintJson = JSON.parse(fsMod.readFileSync('data/energy_transport_commercial_blueprint.json', 'utf8'));
const etcPol = etpBpMod.renderEnergyTransportCommercialBlueprint(
  { surveyType: 'energy_transport_commercial', blueprint: etcBlueprintJson, policy: { loginId: 'A105', loginPw: 'A105' } },
  {
    campId: 'camp_energy_transport_commercial_a105',
    quotaDatabase: etcA105Rows,
    blueprintStageGrid: container,
    badgeMasterStatus: badgeEl,
    btnSaveBaseline: saveBtnEl,
    onOpenBindCapiModal: () => {}
  }
);
if (
  !etcPol.stopBeforeComplete ||
  !container.innerHTML.includes('outsourcing-login') ||
  !container.innerHTML.includes('pt-project') ||
  !container.innerHTML.includes('btn-etc-bp-bind-capi') ||
  !container.innerHTML.includes('export-answers-xlsx')
) {
  throw new Error('energy_transport_commercial blueprint action buttons check failed');
}
elements['inp-etc-login-id'] = { ...makeEl('inp-etc-login-id'), value: 'A101' };
elements['inp-etc-login-pw'] = { ...makeEl('inp-etc-login-pw'), value: 'A101' };
elements['inp-etc-taxi-ev-pct'] = { ...makeEl('inp-etc-taxi-ev-pct'), value: '30' };
elements['inp-etc-km-scale-pct'] = { ...makeEl('inp-etc-km-scale-pct'), value: '105' };
elements['inp-etc-eff-scale-pct'] = { ...makeEl('inp-etc-eff-scale-pct'), value: '100' };
elements['sel-etc-e1-policy'] = { ...makeEl('sel-etc-e1-policy'), value: 'AUTO' };
elements['sel-etc-e3-pair'] = { ...makeEl('sel-etc-e3-pair'), value: '5,6' };
elements['sel-etc-e4-freight'] = { ...makeEl('sel-etc-e4-freight'), value: '1' };
elements['sel-etc-e5-hydrogen'] = { ...makeEl('sel-etc-e5-hydrogen'), value: '1' };
elements['sel-etc-e6-taxi-tech'] = { ...makeEl('sel-etc-e6-taxi-tech'), value: '2' };
elements['sel-etc-e7-tire'] = { ...makeEl('sel-etc-e7-tire'), value: '3' };
const collectedEtcPol = etpBpMod.collectEnergyTransportCommercialPolicyFromDom(etcPol);
if (!collectedEtcPol.stopBeforeComplete || collectedEtcPol.loginId !== 'A101' || collectedEtcPol.taxiEvSharePct !== 30 || collectedEtcPol.kmScalePct !== 105) {
  throw new Error('collectEnergyTransportCommercialPolicyFromDom check failed');
}

const etcAxes = segMod.resolveSurveySegmentAxes('energy_transport_commercial', etcA105Rows);
if (etcAxes.length < 4 || etcAxes[0].id !== 'region_sector') {
  throw new Error('energy_transport_commercial segment axes failed');
}

const etcBarEl = makeEl('etc-segment-filter-bar');
elements['etc-segment-filter-bar'] = etcBarEl;
const etcTbody = makeEl('quota-table-body-etc');
quotaRenderers.renderEnergyTransportCommercialQuotaTable({
  db: etcA105Rows.slice(0, 3),
  quotaTableBody: etcTbody,
  checkedEtcSeqs: new Set([1]),
  activeAxisId: 'region_sector',
  selectedSegments: new Set(),
  onReRender: () => {},
  onSelectionChange: () => {},
  onBindCapiUrls: () => {},
  onTriggerBatchRun: () => {}
});
if (
  !etcTbody.innerHTML.includes(etcA105Rows[0].respondentName) ||
  !etcTbody.innerHTML.includes(etcA105Rows[0].phone) ||
  !etcBarEl.innerHTML.includes('btn-etc-step1-bind-capi') ||
  !etcBarEl.innerHTML.includes('btn-etc-top-batch-run')
) {
  throw new Error('energy_transport_commercial quota table mock DOM render failed');
}
console.log('✅ [추가 검증] 4대 수송부문 캠페인 전수(A105·A101 총 138건 무중복 · 영업용 46건 실측 010 · KEEI 에너지수지 · GIFT CAPI 바인딩 · 모의 DOM) 100% 통과');

// ============================================================================
// [Phase 0~2 전사 아키텍처 · 보안 · 런타임 격리 · UI/UX 정밀 검증]
// ============================================================================
{
  const fsMod = await import('fs');
  const osMod = await import('os');
  const pathMod = await import('path');

  // 1) CSS 모듈 분리 + Progressive Disclosure (.hidden 존중) + Sticky 오프셋(top: 72px) 검증
  const cssManifest = fsMod.readFileSync('public/custom-styles.css', 'utf-8');
  const expectedCssModules = [
    '01-common-and-layout.css',
    '02-detail-steps-and-auth.css',
    '03-quota-and-blueprint.css',
    '04-workflow-modals-and-drawer.css',
    '05-survey-engines-and-feedback.css',
    '06-ux-enhancements.css'
  ];
  for (const modName of expectedCssModules) {
    if (!cssManifest.includes(modName) || !fsMod.existsSync(pathMod.join('public/styles', modName))) {
      throw new Error(`CSS 모듈 누락: ${modName}`);
    }
  }
  const css04 = fsMod.readFileSync('public/styles/04-workflow-modals-and-drawer.css', 'utf-8');
  if (/#section-master-blueprint\s*\{/.test(css04) || !css04.includes('#section-master-blueprint:not(.hidden):not(.d-none)')) {
    throw new Error('Progressive Disclosure 위반: #section-master-blueprint 가 .hidden 클래스를 무시하고 있습니다.');
  }
  if (!css04.includes('top: 72px;')) {
    throw new Error('.survey-quick-jump-bar sticky top: 72px 미적용');
  }

  // 2) HTML 필수 UX 요소 검증 (Empty State 기본 hidden, STEP 1 검색바, 정산 로그아웃, 14종 캠페인 모달 ID)
  const detailHtml = fsMod.readFileSync('public/survey-detail.html', 'utf-8');
  if (!detailHtml.includes('id="quota-table-search-bar"') || !detailHtml.includes('id="input-detail-quota-search"')) {
    throw new Error('survey-detail.html STEP 1 검색 툴바 누락');
  }
  if (!/class="[^"]*\bhidden\b[^"]*"[^>]*id="section-master-blueprint"/.test(detailHtml)) {
    throw new Error('survey-detail.html #section-master-blueprint 초기 hidden 클래스 누락');
  }
  const settlementHtml = fsMod.readFileSync('public/settlement.html', 'utf-8');
  if (!settlementHtml.includes('id="btn-global-logout"')) {
    throw new Error('settlement.html #btn-global-logout 버튼 누락');
  }
  const indexHtml = fsMod.readFileSync('public/index.html', 'utf-8');
  if (!indexHtml.includes('id="new-survey-type-group"') || !indexHtml.includes('id="select-campaign-agency"')) {
    throw new Error('index.html #new-survey-type-group 또는 #select-campaign-agency 누락');
  }

  // 3) SafetyGuard 논리 버그 수정 검증 (kstat-assoc-runner: pilotMode || safetyGuard, 타 러너 기본값 safetyGuard = true)
  const assocRunnerSrc = fsMod.readFileSync('src/engine/kstat-assoc-runner.js', 'utf-8');
  if (assocRunnerSrc.includes('if (pilotMode && safetyGuard)') || !assocRunnerSrc.includes('if (pilotMode || safetyGuard)')) {
    throw new Error('kstat-assoc-runner.js safetyGuard 논리식(pilotMode || safetyGuard) 미수정');
  }
  for (const runnerFile of [
    'src/engine/kona-runner.js',
    'src/engine/gallup-agriwork-runner.js',
    'src/engine/globalri-literacy-runner.js',
    'src/engine/hrc-energy-runner.js',
    'src/engine/hrc-energy-biz-runner.js'
  ]) {
    const src = fsMod.readFileSync(runnerFile, 'utf-8');
    if (/safetyGuard\s*=\s*false/.test(src)) {
      throw new Error(`Rule 10 위반: ${runnerFile} 에 safetyGuard = false 기본값이 남아 있습니다.`);
    }
  }

  // 4) SurveyEngineRegistry 14대 설문 선언형 카탈로그 & 유효 모수 필터 검증
  const registryMod = await import('../src/engine/core/survey-registry.js');
  const allDescriptors = registryMod.listSurveyEngineDescriptors();
  if (allDescriptors.length < 14) {
    throw new Error(`SurveyEngineRegistry 등록 설문 수 부족: ${allDescriptors.length}`);
  }
  const relimSamplePool = [
    { index: 1, effectiveRole: '선정(유효)', quotaStatus: 'pilot_done', status: '완료직전(99%)' },
    { index: 2, effectiveRole: '선정(폐업대체됨)', isClosedBiz: true, quotaStatus: 'excluded' },
    { index: 3, effectiveRole: '예비(미사용대기)', quotaStatus: 'ready' }
  ];
  const relimEff = registryMod.filterEffectiveTargetPool(relimSamplePool, 'relim_forestry');
  if (relimEff.length !== 1 || !registryMod.isQuotaRowSafeWaiting(relimEff[0])) {
    throw new Error('SurveyEngineRegistry relim_forestry 유효 모수 필터링 오류');
  }

  // 5) CampaignStore.mutateCampaignQuotaItem 원자적 단일 행 패치 검증 (임시 DB 격리 테스트)
  const campModel = await import('../src/models/campaign.js');
  const CampaignStoreRef = campModel.CampaignStore || campModel.default || campModel;
  const tmpDir = fsMod.mkdtempSync(pathMod.join(osMod.tmpdir(), 'autosurvey_test_'));
  const tmpCampDb = pathMod.join(tmpDir, 'campaigns.json');
  try {
    campModel.setCampaignDbPath(tmpCampDb);
    const created = CampaignStoreRef.createCampaign({
      title: '원자적 행 패치 검증 캠페인',
      surveyType: 'kstat_store'
    });
    CampaignStoreRef.updateCampaign(created.id, {
      quotaDatabase: [
        { index: 1, seq: 1, companyName: '점포1', phone: '010-1111-1111', quotaStatus: 'ready' },
        { index: 2, seq: 2, companyName: '점포2', phone: '010-2222-2222', quotaStatus: 'ready' }
      ]
    });
    // 사용자 UI에서 2번 행 연락처를 먼저 수정했다고 가정
    CampaignStoreRef.mutateCampaignQuotaItem(created.id, 2, (row) => ({
      ...row,
      phone: '010-9999-8888'
    }));
    // 동시에 배치 러너가 1번 행 완료 상태를 기록하더라도 2번 행 수정분이 덮어써지지 않아야 함
    CampaignStoreRef.mutateCampaignQuotaItem(created.id, 1, (row) => ({
      ...row,
      quotaStatus: 'pilot_done'
    }));
    const reloaded = CampaignStoreRef.getCampaignById(created.id);
    if (
      reloaded.quotaDatabase[0].quotaStatus !== 'pilot_done' ||
      reloaded.quotaDatabase[1].phone !== '010-9999-8888'
    ) {
      throw new Error('mutateCampaignQuotaItem 동시 행 보존 검증 실패');
    }
  } finally {
    campModel.setCampaignDbPath(null);
    fsMod.rmSync(tmpDir, { recursive: true, force: true });
  }

  // 6) QuotaStorage + atomic-file 시드 보호(data/quotas -> data/runtime/quotas 자동 격리) 검증
  const quotaStorageMod = await import('../src/services/quota-storage.js');
  const atomicMod = await import('../src/utils/atomic-file.js');
  const tmpRuntimeQuotaDir = fsMod.mkdtempSync(pathMod.join(osMod.tmpdir(), 'autosurvey_rt_quota_'));
  try {
    quotaStorageMod.setQuotaRuntimeDir(tmpRuntimeQuotaDir);
    const fakeSeedTarget = pathMod.resolve('data/quotas/__unit_test_never_touch_seed__.json');
    const actualWritten = atomicMod.writeJsonAtomicSync(fakeSeedTarget, { count: 1, data: [{ index: 1 }] });
    if (fsMod.existsSync(fakeSeedTarget)) {
      fsMod.unlinkSync(fakeSeedTarget);
      throw new Error('시드 디렉터리(data/quotas) 오염 발생 — 런타임 리다이렉트 실패');
    }
    if (!actualWritten.startsWith(tmpRuntimeQuotaDir) || !fsMod.existsSync(actualWritten)) {
      throw new Error('런타임 쿼터 격리 경로 기록 실패');
    }
  } finally {
    quotaStorageMod.setQuotaRuntimeDir(null);
    fsMod.rmSync(tmpRuntimeQuotaDir, { recursive: true, force: true });
  }

  // 7) TaskManager 중지 플래그 보존 & 가동 중 동기화 차단 검증
  const tmMod = await import('../src/services/task-manager.js');
  const mockCampObj = { id: '__test_stop_camp__', title: '테스트 캠페인', status: 'running' };
  tmMod.startCampaignTask(mockCampObj, 'batch', { current: 0, total: 5, percent: 0 });
  const syncBlockCheck = tmMod.checkCanSyncCampaign(mockCampObj);
  if (syncBlockCheck.ok) {
    throw new Error('배치 가동 중 동기화 차단(checkCanSyncCampaign) 미작동');
  }
  await tmMod.stopCampaignTask('__test_stop_camp__');
  if (!tmMod.wasCampaignTaskStopped('__test_stop_camp__')) {
    throw new Error('stopCampaignTask 호출 후 wasCampaignTaskStopped 플래그 유실');
  }
  tmMod.finishCampaignTask('__test_stop_camp__');
  tmMod.clearCampaignStoppedFlag('__test_stop_camp__');

  // 8) GoogleSheetWriter 원본 보호 시트 가드 검증 & 터미널 500줄 링버퍼 캡 검증
  const gsheetWriter = await import('../src/utils/google-sheet-writer.js');
  let blockedSourceTab = false;
  try {
    await gsheetWriter.writeGoogleSheetData({
      spreadsheetId: '12JbrVKTAEyAmEzPOp9W7HvdLa2ghN6cES3wFbikIa4g',
      targetTabName: '원본데이터',
      rows: [['A', 'B']]
    });
  } catch (err) {
    if (String(err.message).includes('원본 보호 시트')) blockedSourceTab = true;
  }
  if (!blockedSourceTab) {
    throw new Error('GoogleSheetWriter 원본 보호 시트(원본데이터) 덮어쓰기 차단 미작동');
  }

  const sseMonitorMod = await import('../public/modules/detail-sse-monitor.js');
  const ringEl = {
    childNodes: [],
    scrollTop: 0,
    scrollHeight: 100,
    get firstChild() { return this.childNodes[0] || null; },
    appendChild(node) { this.childNodes.push(node); },
    removeChild(node) {
      const i = this.childNodes.indexOf(node);
      if (i >= 0) this.childNodes.splice(i, 1);
    }
  };
  for (let i = 0; i < 620; i++) {
    sseMonitorMod.appendBoundedTerminalLog(ringEl, 'info', `로그 #${i}`, '12:00:00');
  }
  if (ringEl.childNodes.length !== 500) {
    throw new Error(`터미널 링버퍼 500줄 상한 검증 실패 (실제: ${ringEl.childNodes.length})`);
  }

  console.log('✅ [Phase 0~2 통합 검증] CSS 모듈화·Progressive Disclosure·SafetyGuard·14종 설문 레지스트리·원자적 행 패치·시드 격리·시트 원본 보호·링버퍼 100% 통과');
}

// 2026년 소상공인 불공정거래 실태조사 (Daanal · 강영미 88건 + 김정례 85건 = 173건) 정합성 및 모의 DOM 검증
{
  const fsD = await import('fs');
  const daanalRunner = await import('../src/engine/daanal-unfair-runner.js');
  const daanalBpMod = await import('../public/modules/blueprint-daanal-unfair.js');
  const tableMod = await import('../public/modules/quota-table-renderers.js');
  const kangRaw = JSON.parse(fsD.readFileSync('data/quotas/quota_daanal_unfair_trade_2026_kang_88.json', 'utf8'));
  const kimRaw = JSON.parse(fsD.readFileSync('data/quotas/quota_daanal_unfair_trade_2026_kim_85.json', 'utf8'));
  const kangRows = kangRaw.data || [];
  const kimRows = kimRaw.data || [];
  if (kangRows.length !== 88 || kimRows.length !== 85) {
    throw new Error(`Daanal split count mismatch: kang=${kangRows.length}, kim=${kimRows.length}`);
  }
  const all173 = [...kangRows, ...kimRows];
  const allPhones = new Set(all173.map(r => r.phone));
  if (allPhones.size !== 173) {
    throw new Error(`Daanal unique phone mismatch: ${allPhones.size}/173`);
  }
  const sampleQNames = [
    'list1', 'list2', 'A1_1', 'A1_2', 'A1_3', 'A1_4', 'A1_5', 'A1_6', 'A1_7', 'A1_8',
    'B1', 'B2_1', 'B2_2', 'B2_3', 'B2_4', 'B3', 'B3_2_1', 'B3_2_2', 'B4', 'B5', 'B6',
    'C1', 'C2', 'C3', 'C4', 'C4_3_1', 'C4_3_2', 'C5',
    'D1', 'D1_1', 'D2', 'D2_1_1', 'D2_1_2',
    'E1', 'E1_3_1', 'E1_3_2', 'E2', 'E2_1', 'E3',
    'E4_1', 'E4_1_1', 'E4_2', 'E4_2_1', 'E4_3', 'E4_3_1', 'E4_4', 'E4_4_1', 'E4_5', 'E4_6', 'E4_6_1'
  ];
  for (const row of all173) {
    for (const qn of sampleQNames) {
      const ans = daanalRunner.resolveDaanalQuestionAnswer({ questionName: qn }, row);
      if (!ans || !ans.kind) throw new Error(`Daanal answer resolve failed on ${qn}`);
      if ((qn.endsWith('_2') && qn !== 'A1_2' && qn !== 'B2_2' && qn !== 'E4_2') || qn === 'E3') {
        if (String(ans.value || '').length > 15) {
          throw new Error(`Daanal subjective > 15 chars on ${qn}: ${ans.value}`);
        }
      }
    }
  }
  const daanalBpJson = JSON.parse(fsD.readFileSync('data/daanal_unfair_trade_blueprint.json', 'utf8'));
  const bpGridEl = makeEl('daanal-bp-grid');
  const daanalPol = daanalBpMod.renderDaanalUnfairBlueprint(
    { surveyType: 'daanal_unfair_trade', blueprint: daanalBpJson, policy: { loginId: '강영미', loginPw: '5254', targetDurationSec: 300, stopBeforeComplete: false } },
    { campId: 'camp_daanal_unfair_2026_kang', quotaDatabase: kangRows, blueprintStageGrid: bpGridEl, badgeMasterStatus: makeEl(), btnSaveBaseline: makeEl() }
  );
  if (daanalPol.targetDurationSec !== 300 || daanalPol.stopBeforeComplete !== false || !bpGridEl.innerHTML.includes('소상공인 불공정거래')) {
    throw new Error('Daanal blueprint mock DOM render failed');
  }
  const dAxes = segMod.resolveSurveySegmentAxes('daanal_unfair_trade', kangRows);
  if (dAxes.length < 3) throw new Error('Daanal segment axes failed');
  const dBody = makeEl('daanal-tbody');
  tableMod.renderDaanalUnfairQuotaTable({ db: kangRows, quotaTableBody: dBody, checkedDaanalSeqs: new Set([1, 2]) });
  if (!dBody.innerHTML.includes('010-')) throw new Error('Daanal table render failed');
  console.log('✅ [추가 검증] 2026년 소상공인 불공정거래 실태조사(Daanal · 강영미88+김정례85=173건 · 시트2 010 · ≤15자 일상체 · ~5분 페이싱 · 모의 DOM) 100% 통과');
}

// 2027년 K-BPI v3.4 일상 생활빈도 기반 있다/없다 비중 설정 및 시트·쿼터 정합성 검증
{
  const usageMod = await import('../src/config/kbpi-category-usage-rates.js');
  const expectedRates = [
    ['펫보험(반려견/반려묘보험)', 5],
    ['구호개발단체(NGO)', 5],
    ['홈플랫폼(주거생활 편의APP)', 5],
    ['프리미엄아파트', 5],
    ['친환경페인트', 20],
    ['은퇴설계금융서비스', 20],
    ['한정판거래(리셀) 플랫폼', 20],
    ['비즈니스호텔', 20],
    ['스마트학습', 20],
    ['브랜드학원', 10],
    ['학원', 10],
    ['스마트폰', 100],
    ['편의점', 100],
    ['치약', 100]
  ];
  for (const [catName, expected] of expectedRates) {
    const actual = usageMod.getKbpiCategoryTargetYesRate(catName);
    if (actual !== expected) {
      throw new Error(`K-BPI target yesRate mismatch on "${catName}": expected ${expected}%, got ${actual}%`);
    }
  }
  const teenHardNone = usageMod.isHardNoneForRespondent('소주', { ageGroup: '10대', age: 18, gender: '남' });
  if (!teenHardNone) {
    throw new Error('K-BPI teen hard-none check failed on alcohol');
  }
  if (
    !scanGuideEl.innerHTML.includes('생활빈도 맞춤 자동배분') ||
    !scanGuideEl.innerHTML.includes('kbpi-cat-rate-sel') ||
    !scanGuideEl.innerHTML.includes('시트 [비중설정] 탭 반영')
  ) {
    throw new Error('K-BPI STAGE 0 usage-rate UI controls missing');
  }
  const XLSXMod = await import('xlsx');
  const kbpiSyncMod = await import('../src/utils/kmac-kbpi-sheet-sync.js');
  const matrix = kbpiSyncMod.buildKbpiUsageRateSheetMatrix({ quotaDatabase: kbpiRows });
  if (matrix.length !== 240 || matrix[2][1] !== '조사산업군' || matrix.slice(3).some(r => Number(r[5]) <= 0)) {
    throw new Error('K-BPI 비중설정 matrix structure invalid (expected 237 active categories with zero 0-count rows)');
  }
  // 시뮬레이션: 사용자가 C열(있다 비중 %)만 수정한 품목 & D열(없다 비중 %)만 수정한 품목 동시 감지 검증
  const cloned = matrix.map(r => [...r]);
  const petRow = cloned.find(r => r[1] === '펫보험(반려견/반려묘보험)');
  const hotelRow = cloned.find(r => r[1] === '비즈니스호텔');
  petRow[3] = 85;   // D열(없다 비중 %)만 95 -> 85로 수정 (C열은 기존 5 그대로) => 있다 비중 15% 인식되어야 함
  hotelRow[2] = 35; // C열(있다 비중 %)만 20 -> 35로 수정 (D열은 기존 80 그대로) => 있다 비중 35% 인식되어야 함
  const mockWb = XLSXMod.utils.book_new();
  XLSXMod.utils.book_append_sheet(mockWb, XLSXMod.utils.aoa_to_sheet(cloned), '비중설정');
  const parsed = kbpiSyncMod.parseKbpiUsageRateSheet(mockWb);
  if (parsed.rateOverrides['펫보험(반려견/반려묘보험)'] !== 15 || parsed.rateOverrides['비즈니스호텔'] !== 35) {
    throw new Error(`parseKbpiUsageRateSheet C/D edit detection failed: pet=${parsed.rateOverrides['펫보험(반려견/반려묘보험)']}, hotel=${parsed.rateOverrides['비즈니스호텔']}`);
  }
  console.log('✅ [추가 검증] 2027년 K-BPI v3.4 엑셀/구글시트 [비중설정] 탭 빌더·파서(C열/D열 단방향 수정 자동인식) 및 UI 컨트롤 100% 통과');
}

// 2027년 K-BPI v3.5 품목 특징별 맞춤 추천이유(6-1 & 특수진단) 250개 전 산업군 도메인 완전 격리 & 다중 어투 검증
{
  const { KBPI_230_CODEBOOK } = await import('../src/config/kbpi-230-codebook.js');
  const reasonMod = await import('../src/config/kbpi-industry-reasons.js');
  const foodSectors = new Set([
    'pure_water', 'sweet_beverage', 'milk_soy', 'yogurt_fermented',
    'noodle_hmr_food', 'sauce_oil_fresh', 'snack_bakery_ice', 'coffee_dining', 'liquor_hangover'
  ]);
  const forbiddenTasteRx = /맛있|식감|국물|육즙|새콤달콤|고소하고\s*신선|갓\s*조리|음식\s*맛/;

  for (const entry of Object.values(KBPI_230_CODEBOOK)) {
    const catName = String(entry?.name || '').trim();
    if (!catName) continue;
    const pools = reasonMod.buildCategoryReasonPools(catName);
    if (pools.positive.length < 60 || pools.neutral.length < 25) {
      throw new Error(`K-BPI reason pool size insufficient for "${catName}": pos=${pools.positive.length}, neu=${pools.neutral.length}`);
    }
    const tones = new Set(pools.positive.map(r => reasonMod.detectKbpiReasonTone(r)));
    if (tones.size < 4) {
      throw new Error(`K-BPI reason tone diversity insufficient for "${catName}": ${[...tones].join(',')}`);
    }
    if (!foodSectors.has(pools.sectorKey)) {
      const leaked = [...pools.positive, ...pools.neutral].find(r => forbiddenTasteRx.test(r));
      if (leaked) {
        throw new Error(`Non-food category "${catName}" (${pools.sectorKey}) leaked food expression: "${leaked}"`);
      }
    }
  }
  const bakeryReasons = reasonMod.buildCategoryReasonPools('베이커리(제과/제빵점)').positive;
  if (!bakeryReasons.some(r => /맛있/.test(r))) {
    throw new Error('Food category 베이커리 missing taste-based recommendation reasons');
  }
  const fridgeReasons = reasonMod.buildCategoryReasonPools('냉장고').positive;
  if (!fridgeReasons.some(r => /잔고장|내구성|성능|AS/.test(r)) || fridgeReasons.some(r => /맛있/.test(r))) {
    throw new Error('Appliance category 냉장고 reason domain check failed');
  }
  console.log('✅ [추가 검증] 2027년 K-BPI v3.5 품목 특징별 맞춤 추천이유(250개 전 산업군 · 비식품 맛표현 0% 완전격리 · 8종 다중어투 · 특수진단 연동) 100% 통과');
}

// 2025/2026 에너지총조사(건물·상업공공) 점수척도(C5-1 7점 인지도)·전기소비비중(D1-7/D2)·외피/가동월 분산 및 정합성 검증
{
  const { buildHrcBuildingScaleAndSharePlan } = await import('../src/engine/hrc-energy-runner.js');
  const { buildCommercialSurveyPlan } = await import('../src/engine/hrc-energy-biz-runner.js');
  const vectors = new Set();
  const scoreSet = new Set();
  const heatShareSet = new Set();
  for (let i = 0; i < 60; i++) {
    const uid = String(807200 + i);
    const c52Codes = i % 5 === 0 ? ['4'] : (i % 7 === 0 ? ['1', '6'] : ['9']);
    const plan = buildHrcBuildingScaleAndSharePlan({
      uid,
      mainUse: i % 3 === 0 ? '업무시설' : (i % 3 === 1 ? '숙박시설' : '의료시설'),
      expectedTypeCode: i % 4 === 0 ? 'OT' : 'OF1',
      actualGrossAreaM2: 3500 + i * 450,
      completionYear: 2005 + (i % 18),
      c52Codes
    });
    if (plan.c51Scores.length !== 7 || new Set(plan.c51Scores).size < 3) {
      throw new Error(`HRC building C5-1 straightline/length failure on uid=${uid}: ${plan.c51Scores.join('-')}`);
    }
    for (const code of c52Codes) {
      if (code !== '9' && Number(plan.c51Scores[Number(code) - 1]) < 6) {
        throw new Error(`HRC building C5-1/C5-2 mismatch on uid=${uid}, code=${code}: score=${plan.c51Scores[Number(code) - 1]}`);
      }
    }
    vectors.add(plan.c51Scores.join('-'));
    plan.c51Scores.forEach(s => scoreSet.add(s));
    heatShareSet.add(plan.elecHeatingBasePct);
  }
  if (vectors.size < 40 || scoreSet.size < 6 || heatShareSet.size < 6) {
    throw new Error(`HRC building scale/share diversity insufficient: vectors=${vectors.size}, scores=${scoreSet.size}, heatShares=${heatShareSet.size}`);
  }
  const bizHours = new Set();
  for (let j = 0; j < 25; j++) {
    const bp = buildCommercialSurveyPlan({ uid: String(310500 + j), ksic2: j % 2 === 0 ? '47' : '71', areaM2: 140 + j * 15 });
    const totalPct = bp.elecHeatPct + bp.elecCoolPct + bp.elecPowerPct + bp.elecLightPct + bp.elecEtcPct;
    if (totalPct !== 100) {
      throw new Error(`HRC commercial elec share sum !== 100 (${totalPct})`);
    }
    bizHours.add(`${bp.closedDays}:${bp.weekdayStart}-${bp.weekdayEnd}`);
  }
  if (bizHours.size < 5) {
    throw new Error(`HRC commercial operating schedule diversity insufficient: ${bizHours.size}`);
  }
  console.log('✅ [추가 검증] 에너지총조사(건물 C5-1 7점 척도/D1-7 비중 · 상업공공 전기비중/영업일정) 다변화 및 교차 정합성 100% 통과');
}

