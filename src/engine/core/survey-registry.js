/**
 * 설문 엔진 선언형 통합 레지스트리 (src/engine/core/survey-registry.js)
 *
 * 백엔드 전반(`campaign.js`, `settlement.js`, `execution-routes.js`, `campaign-routes.js`, `quota-routes.js`)에
 * 195회 이상 파편화되어 있던 `surveyType` 분기와 완료/안전대기/제외 상태 판정 로직을 단일 레지스트리로 일원화합니다.
 */
import fs from 'fs';
import path from 'path';
import { ROOT_DIR } from '../../config/env.js';

const dataDir = path.join(ROOT_DIR, 'data');

/**
 * 모든 설문 엔진 공통 메타데이터 및 정책 스펙 카탈로그
 */
export const SURVEY_ENGINE_CATALOG = Object.freeze({
  kstat_store: {
    surveyType: 'kstat_store',
    label: '케이스탯 전통시장 점포경영 실태조사 (15단계)',
    shortLabel: '전통시장 점포조사',
    agency: 'kstat',
    agencyLabel: '케이스탯(Kstat)',
    category: 'traditional',
    quotaType: 'b2b',
    defaultTitle: '2026 전통시장 및 점포경영 실태조사 캠페인',
    defaultSurveyUrl: '',
    policyKey: 'masterBaseline',
    blueprintFile: 'kstat_survey_blueprint.json',
    haltBatchOnItemError: false,
    defaultSafetyGuard: true
  },
  kstat_assoc: {
    surveyType: 'kstat_assoc',
    label: '케이스탯 전통시장 상인회 실태조사 (24단계)',
    shortLabel: '상인회 실태조사',
    agency: 'kstat',
    agencyLabel: '케이스탯(Kstat)',
    category: 'assoc',
    quotaType: 'b2b',
    defaultTitle: '2026 상인회 조사 캠페인',
    defaultSurveyUrl: '',
    policyKey: 'assocPolicy',
    blueprintFile: 'kstat_assoc_blueprint.json',
    haltBatchOnItemError: false,
    defaultSafetyGuard: true
  },
  metrix_panel: {
    surveyType: 'metrix_panel',
    label: '메트릭스 경기도 소상공인 사업체패널 3차 (SNUM=622)',
    shortLabel: '경기도 소상공인패널',
    agency: 'metrix',
    agencyLabel: '메트릭스(Metrix)',
    category: 'smallbiz',
    quotaType: 'b2b',
    defaultTitle: '2026 메트릭스 경기도 소상공인 패널조사',
    defaultSurveyUrl: 'https://survey.metrix.co.kr/Contact/?SNUM=622',
    policyKey: 'metrixPolicy',
    blueprintFile: 'metrix_survey_blueprint.json',
    haltBatchOnItemError: true,
    defaultSafetyGuard: true
  },
  metrix_seoul_panel: {
    surveyType: 'metrix_seoul_panel',
    label: '메트릭스 서울시 소상공인 사업체패널 5차',
    shortLabel: '서울시 소상공인패널',
    agency: 'metrix',
    agencyLabel: '메트릭스(Metrix)',
    category: 'smallbiz',
    quotaType: 'b2b',
    defaultTitle: '[메트릭스] (신규/유지) 2026년 서울시 소상공인 사업체 패널조사(5차)',
    defaultSurveyUrl: 'https://metrix.svybx.kr/sp7/S21401by41s3/mlist.asp',
    policyKey: 'surveyBlueprintPolicy',
    blueprintFile: null,
    haltBatchOnItemError: false,
    defaultSafetyGuard: true
  },
  hrc_energy: {
    surveyType: 'hrc_energy',
    label: '한국리서치 에너지총조사 (건물·사업체 부문)',
    shortLabel: '에너지총조사(건물·사업체)',
    agency: 'hrc',
    agencyLabel: '한국리서치(HRC)',
    category: 'special',
    quotaType: 'b2b',
    defaultTitle: '2025년 기준 에너지총조사 (건물 부문)',
    defaultSurveyUrl: 'https://tapi.hrcglobal.com/Home/Login',
    policyKey: 'hrcEnergyPolicy',
    blueprintFile: 'hrc_energy_blueprint.json',
    haltBatchOnItemError: false,
    defaultSafetyGuard: true
  },
  energy_transport_private: {
    surveyType: 'energy_transport_private',
    label: '글로벌리서치 에너지총조사 수송부문 (자가용·관용차)',
    shortLabel: '에너지수송(자가·관용)',
    agency: 'globalri',
    agencyLabel: '글로벌리서치',
    category: 'special',
    quotaType: 'b2b',
    defaultTitle: '[글로벌리서치] 2026년 에너지총조사 (수송부문 - 자가용·관용차)',
    defaultSurveyUrl: 'https://g-smartdata.co.kr/Contact/Login/?SNUM=6470',
    policyKey: 'energyTransportPolicy',
    blueprintFile: 'energy_transport_private_blueprint.json',
    haltBatchOnItemError: true,
    defaultSafetyGuard: true
  },
  energy_transport_commercial: {
    surveyType: 'energy_transport_commercial',
    label: '글로벌리서치 에너지총조사 수송부문 (영업용 택시·화물)',
    shortLabel: '에너지수송(영업용)',
    agency: 'globalri',
    agencyLabel: '글로벌리서치',
    category: 'special',
    quotaType: 'b2b',
    defaultTitle: '[글로벌리서치] 2026년 에너지총조사 (수송부문 - 개인택시·개인화물)',
    defaultSurveyUrl: 'https://gift.globalri.it/outsourcing-login',
    policyKey: 'energyTransportCommercialPolicy',
    blueprintFile: 'energy_transport_commercial_blueprint.json',
    haltBatchOnItemError: false,
    defaultSafetyGuard: true
  },
  globalri_literacy: {
    surveyType: 'globalri_literacy',
    label: '글로벌리서치 제5차 성인문해능력조사',
    shortLabel: '성인문해능력조사',
    agency: 'globalri',
    agencyLabel: '글로벌리서치',
    category: 'special',
    quotaType: 'b2c',
    defaultTitle: '[GR20260618-1-001-02] 제5차 성인문해능력조사',
    defaultSurveyUrl: 'https://gift.globalri.it/login',
    policyKey: 'globalriLiteracyPolicy',
    legacyPolicyKeys: ['globalriPolicy'],
    blueprintFile: 'globalri_literacy_blueprint.json',
    haltBatchOnItemError: false,
    defaultSafetyGuard: true
  },
  gallup_return_farm: {
    surveyType: 'gallup_return_farm',
    label: '한국갤럽 귀농귀촌 실태조사 (20263603)',
    shortLabel: '귀농귀촌 실태조사',
    agency: 'gallup',
    agencyLabel: '한국갤럽',
    category: 'special',
    quotaType: 'b2c',
    defaultTitle: '[한국갤럽 20263603] 2026년 귀농귀촌 실태조사(귀농)',
    defaultSurveyUrl: 'https://www.gallup.co.kr',
    policyKey: 'gallupReturnFarmPolicy',
    blueprintFile: 'gallup_20263603_templates.json',
    haltBatchOnItemError: false,
    defaultSafetyGuard: true
  },
  gallup_agriwork: {
    surveyType: 'gallup_agriwork',
    label: '한국갤럽 농업고용인력 실태조사',
    shortLabel: '농업고용인력 실태조사',
    agency: 'gallup',
    agencyLabel: '한국갤럽',
    category: 'special',
    quotaType: 'b2b',
    defaultTitle: '[한국갤럽] 2025년 기준 농업고용인력 실태조사',
    defaultSurveyUrl: 'https://agriwork.gallup.co.kr/survey/login.asp',
    policyKey: 'gallupAgriworkPolicy',
    blueprintFile: 'gallup_agriwork_blueprint.json',
    haltBatchOnItemError: false,
    defaultSafetyGuard: true
  },
  kmac_kbpi: {
    surveyType: 'kmac_kbpi',
    label: 'KMAC 2027 한국산업의 브랜드파워 (K-BPI)',
    shortLabel: 'K-BPI 브랜드파워',
    agency: 'kmac',
    agencyLabel: '한국능률협회컨설팅(KMAC)',
    category: 'special',
    quotaType: 'b2c',
    defaultTitle: '[KMAC] 2027년 한국산업의 브랜드파워(K-BPI) 조사',
    defaultSurveyUrl: 'https://kmac.surveybox.kr',
    policyKey: 'kbpiPolicy',
    blueprintFile: null,
    haltBatchOnItemError: true,
    defaultSafetyGuard: true
  },
  relim_forestry: {
    surveyType: 'relim_forestry',
    label: '리림 2025년 기준 산림·정원산업조사',
    shortLabel: '산림·정원산업조사',
    agency: 'relim',
    agencyLabel: '리림리서치',
    category: 'special',
    quotaType: 'b2b',
    defaultTitle: '2025년 기준 산림·정원산업조사',
    defaultSurveyUrl: 'https://relim.svybx.kr/sp7/S21629axjxr5/mlist.asp',
    policyKey: 'relimForestryPolicy',
    legacyPolicyKeys: ['surveyBlueprintPolicy'],
    blueprintFile: 'relim_forestry_blueprint.json',
    haltBatchOnItemError: true,
    defaultSafetyGuard: true
  },
  kona_youth: {
    surveyType: 'kona_youth',
    label: '코나체인 화성특례시 청소년 만족도 설문조사',
    shortLabel: '청소년 만족도 조사',
    agency: 'kona',
    agencyLabel: '코나체인',
    category: 'special',
    quotaType: 'b2c',
    defaultTitle: '2026 화성특례시 만족도 청소년 설문조사',
    defaultSurveyUrl: 'https://voting.konachain.co.kr/s-a/IADHBGDHCEFBJQCL',
    policyKey: 'konaPolicy',
    blueprintFile: null,
    haltBatchOnItemError: false,
    defaultSafetyGuard: true
  },
  daanal_unfair_trade: {
    surveyType: 'daanal_unfair_trade',
    label: '크리액티브/Daanal 2026년 소상공인 불공정거래 실태조사',
    shortLabel: '소상공인 불공정거래 실태조사',
    agency: 'daanal',
    agencyLabel: '크리액티브(Daanal)',
    category: 'smallbiz',
    quotaType: 'b2b',
    defaultTitle: '[소상공인 불공정거래 실태조사] 경기 쿼터 캠페인',
    defaultSurveyUrl: 'https://www.daanal.com/login/login.aspx',
    policyKey: 'daanalUnfairPolicy',
    blueprintFile: 'daanal_unfair_trade_blueprint.json',
    haltBatchOnItemError: false,
    defaultSafetyGuard: false
  },
  public_lang_vulnerable: {
    surveyType: 'public_lang_vulnerable',
    label: '리서치앤리서치 취약계층 공공언어 이해도 및 소통 환경 실태조사',
    shortLabel: '취약계층 공공언어 조사',
    agency: 'randr',
    agencyLabel: '리서치앤리서치(국어문화원연합회)',
    category: 'special',
    quotaType: 'b2c',
    defaultTitle: '[공공언어 이해도 실태조사] 취약계층 쿼터 캠페인',
    defaultSurveyUrl: 'https://svybx.kr/sp7/S21617bz2928/in.asp',
    policyKey: 'publicLangPolicy',
    legacyPolicyKeys: ['surveyBlueprintPolicy'],
    blueprintFile: 'public_lang_vulnerable_blueprint.json',
    haltBatchOnItemError: false,
    defaultSafetyGuard: true
  },
  metrix_disability: {
    surveyType: 'metrix_disability',
    label: '메트릭스 2026년 장애인 재난안전 실태조사 (SNUM=666)',
    shortLabel: '장애인 재난안전 실태조사',
    agency: 'metrix',
    agencyLabel: '메트릭스(한국장애인개발원)',
    category: 'special',
    quotaType: 'b2c',
    defaultTitle: '2026년 장애인 재난안전 실태조사 (강영미·김정례 44부)',
    defaultSurveyUrl: 'https://survey.metrix.co.kr/?ACCESS_KEY=9bd8c5d7fb6341259b9f&grpid=&UID=',
    policyKey: 'disabilityPolicy',
    legacyPolicyKeys: ['surveyBlueprintPolicy'],
    blueprintFile: 'metrix_disability_disaster_2026_blueprint.json',
    haltBatchOnItemError: false,
    defaultSafetyGuard: true
  },
  digital_literacy_6699: {
    surveyType: 'digital_literacy_6699',
    label: '글로벌알앤씨 제2차 성인디지털문해능력 예비조사 (SNUM=6699)',
    shortLabel: '성인디지털문해능력 조사',
    agency: 'g-smartdata',
    agencyLabel: '글로벌알앤씨(국가평생교육진흥원)',
    category: 'special',
    quotaType: 'b2c',
    defaultTitle: '2026년 제2차 성인디지털문해능력 예비조사 (작전1동·구월1동 40명)',
    defaultSurveyUrl: 'https://g-smartdata.co.kr/Custom/6699/household/admin.html',
    policyKey: 'digitalLiteracyPolicy',
    legacyPolicyKeys: ['surveyBlueprintPolicy'],
    blueprintFile: 'digital_literacy_6699_blueprint.json',
    haltBatchOnItemError: false,
    defaultSafetyGuard: true
  },
  nuac_peace_interview: {
    surveyType: 'nuac_peace_interview',
    label: '민주평통 평화통일 100만 국민인터뷰 (Google Forms)',
    shortLabel: '평화통일 100만 국민인터뷰',
    agency: 'nuac',
    agencyLabel: '민주평통 (Google Forms)',
    category: 'special',
    quotaType: 'b2c',
    defaultTitle: '평화통일 100만 국민인터뷰 (서울 강북구 · 변현주 자문위원 50건)',
    defaultSurveyUrl: 'https://docs.google.com/forms/d/e/1FAIpQLSfnbqrZJtyrEwcgCBctj095nYaZ3mD7AdhvF7eIDVdMVJpExw/viewform',
    policyKey: 'nuacPeacePolicy',
    legacyPolicyKeys: ['surveyBlueprintPolicy'],
    blueprintFile: 'nuac_peace_interview_blueprint.json',
    haltBatchOnItemError: false,
    defaultSafetyGuard: false
  },
  generic_b2c: {
    surveyType: 'generic_b2c',
    label: '일반 개인(B2C) 온라인 설문조사 (표준 DOM)',
    shortLabel: '일반 B2C 설문',
    agency: 'generic',
    agencyLabel: '범용 온라인 설문',
    category: 'special',
    quotaType: 'b2c',
    defaultTitle: '새로운 개인(B2C) 설문조사 캠페인',
    defaultSurveyUrl: '',
    policyKey: 'policy',
    blueprintFile: null,
    haltBatchOnItemError: false,
    defaultSafetyGuard: true
  }
});

export function getSurveyEngineDescriptor(surveyType) {
  const key = String(surveyType || '').trim();
  if (key === 'kstat') return SURVEY_ENGINE_CATALOG.kstat_store;
  return SURVEY_ENGINE_CATALOG[key] || SURVEY_ENGINE_CATALOG.kstat_store;
}

export function listSurveyEngineDescriptors() {
  return Object.values(SURVEY_ENGINE_CATALOG);
}

/**
 * 블루프린트 기본 정책(`defaultPolicy`) 안전 로드
 */
export function loadDefaultBlueprintPolicy(surveyType) {
  const desc = getSurveyEngineDescriptor(surveyType);
  if (!desc.blueprintFile) return null;
  const bpPath = path.join(dataDir, desc.blueprintFile);
  if (!fs.existsSync(bpPath)) return null;
  try {
    const parsed = JSON.parse(fs.readFileSync(bpPath, 'utf-8'));
    return {
      defaultPolicy: parsed.defaultPolicy || null,
      blueprint: parsed
    };
  } catch (_) {
    return null;
  }
}

/**
 * 캠페인 내 파편화된 정책 필드(`globalriLiteracyPolicy` vs `globalriPolicy`, `kbpiPolicy` 등)를
 * 누락 없이 단일 정책 객체로 해석
 */
export function resolveCampaignPolicy(campaign = {}, overridePolicy = {}) {
  const desc = getSurveyEngineDescriptor(campaign.surveyType);
  const candidates = [
    campaign.policy,
    campaign[desc.policyKey],
    ...(Array.isArray(desc.legacyPolicyKeys) ? desc.legacyPolicyKeys.map(k => campaign[k]) : []),
    campaign.surveyBlueprintPolicy,
    campaign.guidelineConfig?.[desc.policyKey]
  ].filter(v => v && typeof v === 'object');

  return Object.assign({}, ...candidates, overridePolicy || {});
}

/**
 * 쿼터 행이 휴폐업·인원초과 등으로 제외(Excluded)되었는지 표준 판정
 */
export function isQuotaRowExcluded(item) {
  if (!item || typeof item !== 'object') return true;
  if (item.isClosedBiz || item.quotaStatus === 'excluded') return true;
  const statusStr = String(item.status || '');
  if (statusStr.includes('인원초과') || statusStr.includes('쿼터마감')) return true;
  if (String(item.rawMeta?.COMPLETE || '').toUpperCase() === 'OVER') return true;
  return false;
}

/**
 * 쿼터 행이 100% 최종 제출 완료(Completed) 상태인지 표준 판정 ('완료직전' 오탐 완벽 차단)
 */
export function isQuotaRowCompleted(item) {
  if (!item || typeof item !== 'object') return false;
  if (isQuotaRowExcluded(item)) return false;
  if (item.quotaStatus === 'completed' || item.quotaStatus === 'used' || item.surveyCompleted === true) {
    return true;
  }
  if (String(item.serverStatus || '') === '99') return true;
  const statusStr = String(item.status || '').trim();
  if (!statusStr) return false;
  if (/직전|대기|98%|99%/.test(statusStr)) return false;
  return statusStr === '완료' || statusStr === '조사완료' || statusStr.includes('완료(100%)');
}

/**
 * 쿼터 행이 '완료 직전 안전 대기(Pre-Completion Safe Wait, 98%/99%/pilot_done)' 상태인지 표준 판정
 */
export function isQuotaRowSafeWaiting(item) {
  if (!item || typeof item !== 'object') return false;
  if (isQuotaRowExcluded(item) || isQuotaRowCompleted(item)) return false;
  const qStat = String(item.quotaStatus || '');
  const sStat = String(item.status || '');
  return (
    qStat === 'pilot_done' ||
    /98%|99%|완료직전/.test(qStat) ||
    /98%|99%|완료직전/.test(sStat)
  );
}

/**
 * 설문 유형별 유효 목표 표본 풀 필터링 (`settlement.js`, `execution-routes.js` 공통)
 */
export function filterEffectiveTargetPool(quotaDatabase = [], surveyType = '') {
  const list = Array.isArray(quotaDatabase) ? quotaDatabase.filter(Boolean) : [];
  const sType = String(surveyType || '').trim();

  if (sType === 'hrc_energy') {
    const selected = list.filter(q => q.selectionType === '선정');
    if (selected.length > 0) return selected;
  }

  if (sType === 'relim_forestry') {
    const valid = list.filter(q => q.effectiveRole === '선정(유효)' || q.effectiveRole === '예비(선정대체)');
    if (valid.length > 0) return valid;
  }

  return list.filter(q => !isQuotaRowExcluded(q));
}

/**
 * 쿼터 파일명 / 메타데이터로부터 설문 엔진 타입을 결정론적으로 추론
 */
export function inferSurveyTypeFromQuotaMeta({ fileName = '', surveyType = '', source = '', title = '' } = {}) {
  const explicit = String(surveyType || '').trim();
  if (explicit && SURVEY_ENGINE_CATALOG[explicit]) return explicit;

  const hay = `${fileName} ${source} ${title}`.toLowerCase();
  if (hay.includes('nuac_peace') || hay.includes('평화통일') || hay.includes('100만 국민인터뷰') || hay.includes('민주평통')) {
    return 'nuac_peace_interview';
  }
  if (hay.includes('digital_literacy_6699') || hay.includes('성인디지털문해') || hay.includes('디지털문해능력') || hay.includes('6699')) {
    return 'digital_literacy_6699';
  }
  if (hay.includes('disability_disaster') || hay.includes('장애인 재난안전') || hay.includes('장애인_재난안전')) {
    return 'metrix_disability';
  }
  if (hay.includes('public_lang') || hay.includes('공공언어') || hay.includes('s21617bz2928')) {
    return 'public_lang_vulnerable';
  }
  if (hay.includes('daanal') || hay.includes('unfair_trade') || hay.includes('불공정거래')) {
    return 'daanal_unfair_trade';
  }
  if (hay.includes('energy_transport_commercial') || hay.includes('수송') && (hay.includes('택시') || hay.includes('영업용'))) {
    return 'energy_transport_commercial';
  }
  if (hay.includes('energy_transport') || (hay.includes('수송') && hay.includes('자가용'))) {
    return 'energy_transport_private';
  }
  if (hay.includes('relim_forestry') || hay.includes('산림') || hay.includes('정원산업')) {
    return 'relim_forestry';
  }
  if (hay.includes('kmac_kbpi') || hay.includes('k-bpi') || hay.includes('브랜드파워')) {
    return 'kmac_kbpi';
  }
  if (hay.includes('agriwork') || hay.includes('농업고용')) {
    return 'gallup_agriwork';
  }
  if (hay.includes('20263603') || hay.includes('귀농')) {
    return 'gallup_return_farm';
  }
  if (hay.includes('globalri') || hay.includes('문해')) {
    return 'globalri_literacy';
  }
  if (hay.includes('hrc_energy') || hay.includes('에너지총조사')) {
    return 'hrc_energy';
  }
  if (hay.includes('seoul_panel') || hay.includes('서울시 소상공인')) {
    return 'metrix_seoul_panel';
  }
  if (hay.includes('metrix') || hay.includes('경기도 소상공인')) {
    return 'metrix_panel';
  }
  if (hay.includes('kona') || hay.includes('청소년')) {
    return 'kona_youth';
  }
  if (hay.includes('assoc') || hay.includes('상인회')) {
    return 'kstat_assoc';
  }
  return 'kstat_store';
}

