/**
 * 설문조사 상세 작업실 제어 스크립트 (survey-detail.js)
 * 2-Tier 와이드 쿼터 뷰, 쿼터 항목별 진행 트래커, 2-Phase 파일럿 & 배치 파이프라인 제어
 */
import { escapeHtml, configureStep2Header } from './modules/blueprint-utils.js?v=20261204_sys_v5';
import { syncMetrixInputsToState, renderMetrixBlueprint } from './modules/blueprint-metrix.js?v=20261204_sys_v5';
import { renderAssocBlueprint } from './modules/blueprint-assoc.js?v=20261204_sys_v5';
import {
  resolveGlobalriAgeGroupKey,
  createGlobalriBlueprintController
} from './modules/blueprint-globalri.js?v=20261204_sys_v5';
import {
  renderKonaBlueprint,
  renderHrcEnergyBlueprint,
  collectHrcEnergyPolicyFromDom,
  renderGallupReturnFarmBlueprint,
  renderGallupAgriworkBlueprint
} from './modules/blueprint-gallup-hrc-kona.js?v=20261222_hrc_701341_v1';
import {
  renderKmacKbpiBlueprint,
  refreshKbpiBrandScanGuidePanel,
  collectKmacKbpiPolicyFromDom
} from './modules/blueprint-kbpi.js?v=20261230_kbpi_3425';
import {
  renderRelimForestryBlueprint,
  collectRelimForestryPolicyFromDom
} from './modules/blueprint-relim-forestry.js?v=20261205_relim_v2';
import {
  renderEnergyTransportBlueprint,
  collectEnergyTransportPolicyFromDom,
  renderEnergyTransportCommercialBlueprint,
  collectEnergyTransportCommercialPolicyFromDom
} from './modules/blueprint-energy-transport.js?v=20261223_etp_v7';
import {
  renderDaanalUnfairBlueprint
} from './modules/blueprint-daanal-unfair.js?v=20261204_sys_v6';
import {
  renderUniversalStep3SegmentPanel,
  resolveSurveySegmentAxes,
  isQuotaItemDone
} from './modules/quota-segment-filter.js?v=20261217_hrc_lodging_v1';
import {
  PRESET_STANDARD,
  PRESET_GROWTH,
  PRESET_TRADITIONAL,
  PRESET_ROTATION,
  renderKstatStoreStages
} from './modules/blueprint-kstat-store.js?v=20261204_sys_v5';
import {
  renderQuotaTableHead,
  renderEmptyQuotaTableRow,
  renderGallupAgriworkQuotaTable,
  renderGallupQuotaTable,
  renderGlobalriQuotaTable,
  renderHrcEnergyQuotaTable,
  renderHrcStep3MainUsePanel,
  getHrcItemMainUse,
  isHrcItemDone,
  isHrcItemExcluded,
  hasHrcPhone,
  renderKonaQuotaTable,
  renderMetrixQuotaTable,
  renderMetrixSeoulQuotaTable,
  renderAssocQuotaTable,
  renderKmacKbpiQuotaTable,
  renderRelimForestryQuotaTable,
  renderEnergyTransportQuotaTable,
  renderEnergyTransportCommercialQuotaTable,
  renderDaanalUnfairQuotaTable,
  renderPublicLangQuotaTable,
  renderDisabilityQuotaTable,
  renderDigitalLiteracy6699QuotaTable,
  renderNuacPeaceInterviewTable
} from './modules/quota-table-renderers.js?v=20261229_hrc_sheet8_38_v1';
import { renderPublicLangBlueprint } from './modules/blueprint-public-lang.js?v=20261216_public_lang_v6';
import { renderDisabilityBlueprint } from './modules/blueprint-disability.js?v=20261207_dis_v2';
import { renderDigitalLiteracyBlueprint } from './modules/blueprint-digital-literacy.js?v=20261209_lit6699_v1';
import { renderNuacPeaceBlueprint } from './modules/blueprint-nuac-peace.js?v=20261215_nuac100_v1';
import {
  createResilientSseMonitor,
  appendBoundedTerminalLog
} from './modules/detail-sse-monitor.js?v=20261204_sys_v5';
import { initKstatSlotAndMerchantModals } from './modules/detail-kstat-slots.js?v=20261204_sys_v5';
import {
  handleEditableQuotaCellClick,
  createAutoSaveCampaignQuotas
} from './modules/detail-inline-editor.js?v=20261204_sys_v5';
import {
  showToast,
  showConfirmModal,
  showPromptModal,
  showSelectModal
} from './ui-feedback.js?v=20261204_sys_v5';


async function initSurveyDetailPage() {
  const urlParams = new URLSearchParams(window.location.search);
  const campId = urlParams.get('id');

  if (!campId) {
    showToast('잘못된 접근입니다. 캠페인 ID가 없습니다.', 'error');
    window.location.href = 'index.html';
    return;
  }

  // ------------------------------------------------------------------------
  // DOM 요소 참조
  // ------------------------------------------------------------------------
  const titleEl = document.getElementById('detail-campaign-title');
  const quotaBadge = document.getElementById('detail-quota-badge');
  const statusBadge = document.getElementById('detail-status-badge');
  const statusIndicator = document.getElementById('system-status-indicator');
  const statusText = document.getElementById('system-status-text');
  const btnHeaderToggleVault = document.getElementById('btn-header-toggle-vault');
  const iconHeaderToggleVault = document.getElementById('icon-header-toggle-vault');
  const labelHeaderToggleVault = document.getElementById('label-header-toggle-vault');

  // KPI 요약 칩
  const kpiTotal = document.getElementById('kpi-total-count');
  const kpiReady = document.getElementById('kpi-ready-count');
  const kpiPilot = document.getElementById('kpi-pilot-count');
  const kpiCompleted = document.getElementById('kpi-completed-count');
  const kpiRate = document.getElementById('kpi-progress-rate');

  // 쿼터 테이블 및 불러오기
  const quotaTableBody = document.getElementById('quota-table-body');
  const selectSavedQuota = document.getElementById('select-saved-quota');
  const btnImportQuota = document.getElementById('btn-import-quota');
  const btnEnrichCampaign = document.getElementById('btn-enrich-campaign-quota');
  let isQuotaReplaceOpen = false;

  // 마켓비즈 직접 검색
  const inputB2bKeyword = document.getElementById('input-b2b-keyword');
  const inputTargetCount = document.getElementById('input-target-count');
  const btnFieldsAll = document.getElementById('btn-fields-all');
  const btnFieldsCore = document.getElementById('btn-fields-core');
  const b2bCheckboxes = document.querySelectorAll('input[name="b2b-fields"]');
  const btnBuildQuotaDb = document.getElementById('btn-build-quota-db');

  // STEP 2: 실행 제어 & 설문 URL/엔진
  const inputSurveyUrl = document.getElementById('input-survey-url');
  const selectSurveyEngine = document.getElementById('select-survey-engine');
  const inputSurveyTopic = document.getElementById('input-survey-topic');
  const checkSafetyGuard = document.getElementById('check-safety-guard');
  const btnPilot = document.getElementById('btn-pilot-simulation');
  const btnBatch = document.getElementById('btn-batch-automation');
  const btnStop = document.getElementById('btn-stop-automation');
  const badgeBlueprintStatus = document.getElementById('badge-blueprint-status');
  const btnSaveQuotaChanges = document.getElementById('btn-save-quota-changes');
  const quotaSyncStatusMsg = document.getElementById('quota-sync-status-msg');
  const step2ConfigCard = document.getElementById('step2-execution-card');

  // 3대 핵심 영역 퀵 점프 네비게이션
  const quickJumpPills = document.querySelectorAll('.quick-jump-pill');

  // STEP 3: 최하단 마스터 설문 블루프린트 (15단계 전수 복제)
  const sectionMasterBlueprint = document.getElementById('section-master-blueprint');
  const blueprintLockBanner = document.getElementById('blueprint-runtime-lock-banner');
  const badgeMasterStatus = document.getElementById('badge-master-status');
  const blueprintStageGrid = document.getElementById('blueprint-stage-grid');
  const btnSaveBaseline = document.getElementById('btn-save-baseline');
  const btnPresetStandard = document.getElementById('btn-preset-standard');
  const btnPresetGrowth = document.getElementById('btn-preset-growth');
  const btnPresetTraditional = document.getElementById('btn-preset-traditional');
  const btnPresetRotation = document.getElementById('btn-preset-rotation');

  // 실시간 모니터링 & 프로그레스 바
  const progressSummaryLabel = document.getElementById('progress-summary-label');
  const progressPercentLabel = document.getElementById('progress-percent-label');
  const monitorProgressFill = document.getElementById('monitor-progress-fill');
  const currentActiveStoreLabel = document.getElementById('current-active-store-label');
  const currentStorePulse = document.getElementById('current-store-pulse');
  const floatingMonitorDrawer = document.getElementById('floating-monitor-drawer');
  const floatingMonitorLauncher = document.getElementById('floating-monitor-launcher');
  const btnToggleMonitor = document.getElementById('btn-toggle-monitor');
  const btnMinimizeMonitor = document.getElementById('btn-minimize-monitor');
  const btnQuickOpenMonitor = document.getElementById('btn-quick-open-monitor');
  const launcherMiniProgress = document.getElementById('launcher-mini-progress');

  // 실시간 로그
  const btnClearLogs = document.getElementById('btn-clear-logs');
  const terminalLogs = document.getElementById('terminal-logs');
  const currentStepLabel = document.getElementById('current-step-label');
  const timelineStepperTitle = document.getElementById('timeline-stepper-title');
  let timelineChips = document.querySelectorAll('.step-chip');

  let currentCampaign = null;

  if (btnHeaderToggleVault) {
    btnHeaderToggleVault.addEventListener('click', async () => {
      if (!currentCampaign || currentCampaign.status === 'running') return;
      const isCompleted = currentCampaign.status === 'completed';
      const moveToArchive = !isCompleted;
      const qList = Array.isArray(currentCampaign.quotaDatabase) ? currentCampaign.quotaDatabase : [];
      const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || q.surveyCompleted || q.status === '완료' || /완료\(100%\)|완료\(포털\)|완료\(c\)/.test(String(q.status || ''))).length;

      const ok = await showConfirmModal(
        moveToArchive
          ? {
              title: '📦 완료된 설문 보관함으로 이동 (수동 마감)',
              message: `"${currentCampaign.title}" 캠페인${qList.length > 0 ? ` (현재 완료 ${doneCnt}/${qList.length}건)` : ''}을 마감 처리하여 메인 대시보드의 [완료된 설문 보관함]으로 이동하시겠습니까?\n\n• 잔여 미진행 쿼터가 있어도 서버 재기동 시 다시 진행 목록으로 올라오지 않습니다.\n• 기존 응답 데이터는 100% 보존되며 언제든 다시 [진행 목록 복원]이 가능합니다.`,
              confirmText: '완료 보관함으로 이동',
              cancelText: '취소',
              danger: false
            }
          : {
              title: '🔄 진행·대기 설문 목록으로 복원',
              message: `"${currentCampaign.title}" 캠페인을 완료 보관함에서 메인 상단 진행·대기 목록으로 복원하시겠습니까?`,
              confirmText: '진행 목록으로 복원',
              cancelText: '취소',
              danger: false
            }
      );
      if (!ok) return;

      try {
        const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/completion-archive`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ action: moveToArchive ? 'move_to_archive' : 'restore_to_active' })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          showToast(data.error || '보관함 상태 변경에 실패했습니다.', 'error');
          return;
        }
        showToast(
          moveToArchive
            ? '캠페인이 [완료된 설문 보관함]으로 이동되었습니다.'
            : '캠페인이 상단 진행·대기 설문 목록으로 복원되었습니다.',
          'success'
        );
        await loadCampaign();
      } catch (err) {
        showToast('보관함 상태 변경 오류: ' + err.message, 'error');
      }
    });
  }

  // ------------------------------------------------------------------------
  // 1. 캠페인 데이터 로드 및 UI 렌더링
  // ------------------------------------------------------------------------
  async function loadCampaign() {
    try {
      const res = await fetch(`/api/campaigns/${campId}?_t=${Date.now()}`, { cache: 'no-store' });
      if (!res.ok) throw new Error('캠페인을 찾을 수 없습니다.');
      currentCampaign = await res.json();
      renderCampaignDetails(currentCampaign);
    } catch (err) {
      alert('캠페인 로드 실패: ' + err.message);
      window.location.href = 'index.html';
    }
  }

  function renderCampaignDetails(camp) {
    titleEl.textContent = camp.title;

    const isAssoc = (camp.surveyType === 'kstat_assoc');
    const isMetrix = (camp.surveyType === 'metrix_panel');
    const isMetrixSeoul = (camp.surveyType === 'metrix_seoul_panel');
    const isKona = (camp.surveyType === 'kona_youth');
    const isHrcEnergy = (camp.surveyType === 'hrc_energy');
    const isGlobalriLiteracy = (camp.surveyType === 'globalri_literacy');
    const isGallupReturnFarm = (camp.surveyType === 'gallup_return_farm');
    const isGallupAgriwork = (camp.surveyType === 'gallup_agriwork');
    const isKmacKbpi = (camp.surveyType === 'kmac_kbpi');
    const isRelimForestry = (camp.surveyType === 'relim_forestry');
    const isEnergyTransportPrivate = (camp.surveyType === 'energy_transport_private');
    const isEnergyTransportCommercial = (camp.surveyType === 'energy_transport_commercial');
    const isPublicLangVulnerable = (camp.surveyType === 'public_lang_vulnerable');
    const isMetrixDisability = (camp.surveyType === 'metrix_disability');
    const isDigitalLiteracy6699 = (camp.surveyType === 'digital_literacy_6699');
    const isNuacPeaceInterview = (camp.surveyType === 'nuac_peace_interview');

    // 배지 상태 및 완료 보관함 이동/복원 헤더 버튼 동기화
    statusBadge.className = `badge-status ${camp.status || 'ready'}`;
    statusBadge.textContent = camp.status === 'running'
      ? '실행 중'
      : (camp.status === 'completed'
        ? (camp.manualCompleted ? '수동 마감 (보관함)' : '완료')
        : '준비 완료');

    if (btnHeaderToggleVault) {
      if (camp.status === 'running') {
        btnHeaderToggleVault.classList.add('d-none');
      } else {
        btnHeaderToggleVault.classList.remove('d-none');
        const isComp = camp.status === 'completed';
        btnHeaderToggleVault.classList.toggle('btn-header-vault-restore', isComp);
        if (iconHeaderToggleVault) {
          iconHeaderToggleVault.className = isComp ? 'fa-solid fa-rotate-left' : 'fa-solid fa-box-archive';
        }
        if (labelHeaderToggleVault) {
          labelHeaderToggleVault.textContent = isComp ? '진행 목록 복원' : '완료 보관함 이동';
        }
      }
    }

    if (quotaBadge) {
      if (isNuacPeaceInterview) {
        const qList = camp.quotaDatabase || [];
        const dryCnt = qList.filter(q => !q.surveyCompleted && q.quotaStatus === 'pilot_done').length;
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || q.surveyCompleted || /100%/.test(String(q.status || ''))).length;
        quotaBadge.className = 'badge-quota-type b2c';
        quotaBadge.textContent = `민주평통 Google Forms (총 ${qList.length}건 · 제출완료 ${doneCnt}${dryCnt > 0 ? ` · Dry-Run ${dryCnt}` : ''})`;
      } else if (isDigitalLiteracy6699) {
        const qList = camp.quotaDatabase || [];
        const waitCnt = qList.filter(q => q.quotaStatus === 'pilot_done' || /완료직전|QQ/.test(String(q.status || ''))).length;
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || q.surveyCompleted || /완료\(100%\)|완료\(포털\)/.test(String(q.status || ''))).length;
        quotaBadge.className = 'badge-quota-type b2c';
        quotaBadge.textContent = `성인디지털문해 SNUM=6699 (작전1동 20 · 구월1동 20 · 총 ${qList.length}명 · QQ대기 ${waitCnt} · 완료 ${doneCnt})`;
      } else if (isMetrixDisability) {
        const qList = camp.quotaDatabase || [];
        const waitCnt = qList.filter(q => q.quotaStatus === 'pilot_done' || /완료직전|DDQ/.test(String(q.status || ''))).length;
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || q.surveyCompleted || /완료\(100%\)/.test(String(q.status || ''))).length;
        quotaBadge.className = 'badge-quota-type b2c';
        quotaBadge.textContent = `장애인 재난안전 SNUM=666 (강영미 22 · 김정례 22 · 총 ${qList.length}부 · DDQ대기 ${waitCnt} · 완료 ${doneCnt})`;
      } else if (isPublicLangVulnerable) {
        const qList = camp.quotaDatabase || [];
        const waitCnt = qList.filter(q => q.quotaStatus === 'pilot_done' || /완료직전|025/.test(String(q.status || ''))).length;
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || /완료\(c\)|완료\(100%\)/.test(String(q.status || ''))).length;
        quotaBadge.className = 'badge-quota-type b2c';
        quotaBadge.textContent = `공공언어 [취약계층] (면접원 ${camp.loginId || '6211'} · 총 ${qList.length}건 · 직전대기 ${waitCnt} · 완료 ${doneCnt})`;
      } else if (isEnergyTransportCommercial) {
        const qList = camp.quotaDatabase || [];
        const boundCnt = qList.filter(q => Boolean(q.capiResid || q.slotUrl || q.surveyUrl)).length;
        const wait99Cnt = qList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || String(q.status || '').includes('완료(100%)')).length;
        quotaBadge.className = 'badge-quota-type b2b';
        quotaBadge.textContent = `에너지총조사 [수송·영업용] (서울 8 · 인천 8 · 경기 7 · 총 ${qList.length}건 · 바인딩 ${boundCnt} · 99%대기 ${wait99Cnt} · 완료 ${doneCnt})`;
      } else if (isEnergyTransportPrivate) {
        const qList = camp.quotaDatabase || [];
        const wait99Cnt = qList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || String(q.status || '').includes('완료(100%)')).length;
        quotaBadge.className = 'badge-quota-type b2c';
        quotaBadge.textContent = `에너지총조사 [수송·자가용] (서울 12 · 인천 18 · 경기 16 · 총 ${qList.length}건 · 99%대기 ${wait99Cnt} · 완료 ${doneCnt})`;
      } else if (isGallupAgriwork) {
        const qList = camp.quotaDatabase || [];
        const ownerCnt = qList.filter(q => q.surveySubType === 'owner').length;
        const workerCnt = qList.filter(q => q.surveySubType === 'worker').length;
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || q.status === '완료' || q.status === '조사완료').length;
        quotaBadge.className = 'badge-quota-type b2b';
        quotaBadge.textContent = `2025년 농업고용인력 (경영체 ${ownerCnt} · 내국인근로자 ${workerCnt} · 총 ${qList.length}건 · 완료 ${doneCnt})`;
      } else if (isRelimForestry) {
        const qList = camp.quotaDatabase || [];
        const effCnt = qList.filter(q => q.effectiveRole === '선정(유효)' || q.effectiveRole === '예비(선정대체)').length || 197;
        const wait99Cnt = qList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || String(q.status || '').includes('완료(100%)')).length;
        quotaBadge.className = 'badge-quota-type b2b';
        quotaBadge.textContent = `산림·정원산업조사 (유효목표 ${effCnt}건 · 전체 ${qList.length}건 · 99% 대기 ${wait99Cnt} · 완료 ${doneCnt})`;
      } else if (isKmacKbpi) {
        const qList = camp.quotaDatabase || [];
        const seoulCnt = qList.filter(q => q.region === '서울').length;
        const incheonCnt = qList.filter(q => q.region === '인천').length;
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || q.status === '완료').length;
        quotaBadge.className = 'badge-quota-type b2c';
        quotaBadge.textContent = `2027년 K-BPI 브랜드파워 (서울 ${seoulCnt} · 인천 ${incheonCnt} · 총 ${qList.length}명 · 완료 ${doneCnt})`;
      } else if (isGallupReturnFarm) {
        const qList = camp.quotaDatabase || [];
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || q.status === '조사완료').length;
        const waitCnt = qList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('완료직전')).length;
        quotaBadge.className = 'badge-quota-type b2c';
        quotaBadge.textContent = `한국갤럽 귀농실태조사 (선정 ${qList.length}명 · 완료 ${doneCnt} · 완료직전대기 ${waitCnt})`;
      } else if (isGlobalriLiteracy) {
        quotaBadge.className = 'badge-quota-type b2c';
        quotaBadge.textContent = `성인문해능력조사 (진행중 ${(camp.quotaDatabase || []).length}명 · 나이대별 가이드)`;
      } else if (isHrcEnergy) {
        const selCnt = (camp.quotaDatabase || []).filter(q => q.selectionType === '선정').length;
        quotaBadge.className = 'badge-quota-type b2b';
        quotaBadge.textContent = `에너지총조사 [건물] (선정 ${selCnt}건 / 기입력 보존)`;
      } else if (isKona) {
        quotaBadge.className = 'badge-quota-type b2c';
        quotaBadge.textContent = '청소년 만족도 (40문항/53단계)';
      } else if (isMetrixSeoul) {
        const qList = camp.quotaDatabase || [];
        const wait99Cnt = qList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || String(q.status || '').includes('완료')).length;
        quotaBadge.className = 'badge-quota-type metrix';
        quotaBadge.textContent = `서울시 소상공인 패널 5차 (총 ${qList.length}건 · 99% 대기 ${wait99Cnt} · 완료 ${doneCnt})`;
      } else if (isMetrix) {
        quotaBadge.className = 'badge-quota-type metrix';
        quotaBadge.textContent = '메트릭스 패널 (120단계)';
      } else if (isAssoc) {
        quotaBadge.className = 'badge-quota-type assoc';
        quotaBadge.textContent = '상인회 대상 (24단계)';
      } else if (isKmacKbpi) {
        const qList = camp.quotaDatabase || [];
        const validList = qList.filter(q => q.quotaStatus !== 'excluded');
        const doneCnt = validList.filter(q => q.quotaStatus === 'completed' || q.status === '완료').length;
        const waitCnt = validList.filter(q => (q.quotaStatus === 'pilot_done' && !/문항4/.test(String(q.status || ''))) || /완료직전/.test(String(q.status || ''))).length;
        const remainCnt = Math.max(0, validList.length - doneCnt - waitCnt);
        quotaBadge.className = 'badge-quota-type b2c';
        quotaBadge.textContent = `2027 K-BPI (유효 ${validList.length}명 · 완료 ${doneCnt}명 · 남음 ${remainCnt}명${waitCnt > 0 ? ` · 완료직전 ${waitCnt}명` : ''})`;
      } else {
        quotaBadge.className = `badge-quota-type ${camp.quotaType === 'b2b' ? 'b2b' : 'b2c'}`;
        quotaBadge.textContent = camp.quotaType === 'b2b' ? '사업주 대상 (B2B)' : '개인 대상 (B2C)';
      }
    }

    const KBPI_SEOUL_OFFICE_MAP = {
      '6802000011999': '구로구청',
      '6801000002586': '송파구청',
      '6703000004357': '구로·강서·양천구청',
      '6509000006982': '광진구청',
      '5904000000069': '은평구청',
      '6211000006994': '서대문구청',
      '6701000000235': 'CAPI 저장 위치 보존',
      '6810000003425': 'CAPI 저장 위치 보존',
      '6202000002855': '노원역'
    };
    const kbpiSeoulOfficeLabel = KBPI_SEOUL_OFFICE_MAP[camp.loginId] || '노원구청';

    // 조사원 연동 계정 바인딩
    const defaultSurveyor = isNuacPeaceInterview
      ? `${camp.nuacPeacePolicy?.advisorRegion || '서울'} ${camp.nuacPeacePolicy?.advisorCouncil || '강북구'} · ${camp.nuacPeacePolicy?.advisorName || '변현주'} 자문위원`
      : isDigitalLiteracy6699
      ? `${camp.surveyorName || '0201 작전1동 · 0501 구월1동'} (SNUM=6699 · 40명)`
      : isMetrixDisability
      ? `${camp.surveyorName || '강영미·김정례'} (SNUM=666 · 44부)`
      : (isPublicLangVulnerable
      ? `${camp.loginId || '6211'} (${camp.surveyorName || '면접원'})`
      : ((isEnergyTransportPrivate || isEnergyTransportCommercial)
      ? `${camp.loginId || 'A105'} (${camp.surveyorName || (camp.loginId === 'A101' ? '강영미' : '김정례')})`
      : (isGallupAgriwork
        ? '40878 안재은 · 47837 김미경 · 2283 이설이 · 47736 손순천 · 25621 한상희'
        : (isRelimForestry
          ? `${camp.accountKey || '2009'} (${camp.surveyorName || '지연옥'})`
          : (isKmacKbpi
            ? `${camp.loginId || '5911000005645'} (KMA Research CAPI)`
            : (isMetrixSeoul
              ? `${camp.loginId || '2010·2016'} (${camp.surveyorName || '송준희·정소영'})`
              : (isGallupReturnFarm
                ? `${camp.loginId || '076_000009'} (${camp.surveyorName || '백영자'})`
                : (isGlobalriLiteracy
                  ? `${camp.loginId || '01071447791'} (${camp.surveyorName || '노영미7791'})`
                  : (isHrcEnergy
                    ? `${camp.loginId || '700275'} (${camp.surveyorName || ''})`
                    : (isKona ? '코나체인(익명)' : (isAssoc ? (camp.kstatLoginId || '가온이강윤') : '가온김영옥')))))))))));
    const inputKstatAccountId = document.getElementById('input-kstat-account-id');
    const inputKstatAccountPw = document.getElementById('input-kstat-account-pw');
    const badgeCurrentKstatAccount = document.getElementById('badge-current-kstat-account');
    if (inputKstatAccountId) inputKstatAccountId.value = camp.loginId || camp.kstatLoginId || defaultSurveyor;
    if (inputKstatAccountPw) inputKstatAccountPw.value = camp.loginPw || camp.kstatLoginPw || '1234';
    if (badgeCurrentKstatAccount) {
      badgeCurrentKstatAccount.innerHTML = `<i class="fa-solid fa-user-check"></i> 연동 계정: <strong>${escapeHtml(camp.loginId || camp.kstatLoginId || defaultSurveyor)}</strong>`;
    }

    // STEP 2 헤더 및 상단 퀵점프 문구 동적 커스터마이징
    const step2TitleEl = document.querySelector('#section-master-blueprint .step-card-title');
    const step2DescEl = document.querySelector('#section-master-blueprint .font-caption.text-dim');
    const quickJumpStep2Label = document.getElementById('quick-jump-step2-label');
    if (isNuacPeaceInterview) {
      const nuacCnt = (camp.quotaDatabase || []).length;
      if (step2TitleEl) step2TitleEl.textContent = '평화통일 100만 국민인터뷰 (Google Forms) · 동의·간격·자문위원 실행 기준점';
      if (step2DescEl) step2DescEl.textContent = `설문 정리 원문 ${nuacCnt}건(질문 1·2·3)을 그대로 구글 폼에 자동 입력합니다. 개인정보 수집·이용 동의("예"), 건당 대기시간(1~2초), 권유 자문위원 정보 및 Dry-Run 안전대기 여부를 설정합니다.`;
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-brands fa-google"></i> 구글 폼 입력 기준점';
    } else if (isDigitalLiteracy6699) {
      if (step2TitleEl) step2TitleEl.textContent = '2026년 제2차 성인디지털문해능력 예비조사 (SNUM=6699) · 연령대별 오답률·실습 선택 · QQ(99%) 안전대기 기준점';
      if (step2DescEl) step2DescEl.textContent = '작전1동(0201 · 아파트 10가구 20명) · 구월1동(0501 · 일반 10가구 20명) · B1~B35 연령대별 오답률 차등, B36~B40 앱 실습 선택 수행/스킵, QQ 완료직전 99% 안전 대기 기준점을 설정합니다.';
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-tablet-screen-button"></i> 성인디지털문해 실행 기준점';
    } else if (isMetrixDisability) {
      if (step2TitleEl) step2TitleEl.textContent = '2026년 장애인 재난안전 실태조사 (SNUM=666) · 2분15초~2분55초 페이싱 · DDQ 완료직전 안전대기 기준점';
      if (step2DescEl) step2DescEl.textContent = '강영미 22부(1181~1202) · 김정례 22부(1211~1232) · 센터 4부 · 010 실번호 · C3 비해당 혼합 · E3/E4 모른다 위주 · G19 반단답/없음 · 전 237노드 Playwright 자동화 기준점을 설정합니다.';
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-wheelchair"></i> 장애인 재난안전 실행 기준점';
    } else if (isPublicLangVulnerable) {
      if (step2TitleEl) step2TitleEl.textContent = '취약계층 공공언어 이해도 조사(S21617bz2928) · 페이싱(5~7분) · 설문 간격(1~2분) · 연령×학력 이해도 가이드';
      if (step2DescEl) step2DescEl.textContent = `면접원 ${camp.loginId || '6211'} (${camp.surveyorName || ''}) · 연령×학력×취약계층 이해도 차등, Q5 50단어 5티어 어휘 난이도 배분, 건당 5~7분 페이싱, 다음 설문 1~2분 랜덤 대기 및 svyG025.asp 완료 직전 안전 대기를 설정합니다.`;
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-language"></i> 공공언어 이해도 &amp; 페이싱 가이드';
    } else if (isEnergyTransportCommercial) {
      if (step2TitleEl) step2TitleEl.textContent = '2026년 에너지총조사 수송부문(영업용 개인택시·화물 S21756wrhm32) · 4단계 KEEI 에너지수지 & GIFT 연동 가이드';
      if (step2DescEl) step2DescEl.textContent = `${camp.loginId || 'A105'}(${camp.surveyorName || (camp.loginId === 'A101' ? '강영미' : '김정례')}) 서울 8 · 인천 8 · 경기 7 (총 23건: 개인택시 12 · 개인화물 11) 실측 DB 배정표, GIFT CAPI URL 바인딩, 연간소비량=주행거리÷연비 정합성 및 Out.asp 직전(99%) 안전 대기를 관리합니다.`;
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-taxi"></i> 수송(영업용) 정합성 가이드';
    } else if (isEnergyTransportPrivate) {
      if (step2TitleEl) step2TitleEl.textContent = '2026년 에너지총조사 수송부문(자가용·관용차 SNUM=6470) · 4단계 차종·제원·연비 정합성 가이드';
      if (step2DescEl) step2DescEl.textContent = `${camp.loginId || 'A105'}(${camp.surveyorName || (camp.loginId === 'A101' ? '강영미' : '김정례')}) 서울 12 · 인천 18 · 경기 16 (총 46건) 배정표와 공인 차종 LID(TABLES 12), 주행거리·연비 상관 제약식, AGREE/GIFT01 완료직전(99%) 안전 대기를 관리합니다.`;
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-truck-front"></i> 수송(자가용) 정합성 가이드';
    } else if (isGallupAgriwork) {
      if (step2TitleEl) step2TitleEl.textContent = '2025년 기준 농업고용인력 실태조사 (경영체 + 내국인 근로자) · 시트 정합 시나리오 & 자동완주 정책';
      if (step2DescEl) step2DescEl.textContent = '마스터 구글시트 기초값(방문일시·성명·생년·경력·평수·수입·품목·고용유형) 100% 정합 시나리오, 현장 기존서명 보존 + 8종 전자서명 자동생성, 포털 5계정(안재은·김미경·이설이·손순천·한상희) 실시간 연동 정책을 설정합니다.';
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-tractor"></i> 농업고용인력 자동완주 정책';
    } else if (isRelimForestry) {
      if (step2TitleEl) step2TitleEl.textContent = '2025년 기준 산림·정원산업조사 · 5단계 응답 정합성 가이드 & 구글 시트(선정명단) 연동';
      if (step2DescEl) step2DescEl.textContent = '대표자 성별·연령 추정, 실측 홈페이지/업태/종목, KSIC 46101·46104 산림비중·종사자 100% 고정, NICE 재무·고용 정합성, 10자 이내 다변화 단답 주관식(미정의 시 즉시중단) 및 svyI058.asp(DQ 99%) 안전 대기를 관리합니다.';
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-sliders"></i> 산림산업조사 정합성 가이드';
    } else if (isKmacKbpi) {
      if (step2TitleEl) step2TitleEl.textContent = '2027년 K-BPI 브랜드파워 조사 전 문항 응답 가이드라인';
      if (step2DescEl) step2DescEl.textContent = `GP1 위치 미세분산(서울 ${kbpiSeoulOfficeLabel} · 인천광역시청) · 신상정보 · SQ1 모두 없다 · 산업군별 문항 1~8 점수/구입경험 연동 및 구글 시트 자동 기록 설정을 관리합니다.`;
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-sliders"></i> K-BPI 응답 가이드 &amp; 구입경험 정합성 규칙';
    } else if (isMetrixSeoul) {
      if (step2TitleEl) step2TitleEl.textContent = '(신규/유지) 2026년 서울시 소상공인 사업체 패널조사(5차) · svyA115(99%) 안전 대기 & 구글시트 자동 기록 가이드';
      if (step2DescEl) step2DescEl.textContent = '4차년도 서버 기주입값 100% 보존 + C3(2026년 세부 비용 4항목 정합성 자동 산출) + 5차 신규 문항(M·N·O) + svyA115.asp(99%) 안전 대기 및 구글 스프레드시트(시트2) 자동 기록을 설정합니다.';
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-sliders"></i> 서울시 패널 5차 설문 가이드';
    } else if (isMetrix) {
      if (step2TitleEl) step2TitleEl.textContent = '경기도 소상공인 패널 3차 설문 응답 가이드';
      if (step2DescEl) step2DescEl.textContent = '3차 본조사 문항별 응답 규칙(문10~문69)과 8대 업종별 기본 수치를 한곳에서 설정합니다.';
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-sliders"></i> 설문 응답 가이드 설정';
    } else if (isGallupReturnFarm) {
      if (step2TitleEl) step2TitleEl.textContent = '2026년 귀농귀촌 실태조사(귀농) · 4대 자동화 검증 규칙 및 전자서명 필체 다변화 가이드';
      if (step2DescEl) step2DescEl.textContent = '1) 홍천군 읍·면별 브라우저 GPS 강제 주입, 2) 방문기록 입력 검증 규칙 준수, 3) 답례품 인수증 전자서명 8종 필체 다변화, 4) 최종 제출 직전(Page 118) 안전 대기 정책을 설정합니다.';
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-sliders"></i> 귀농실태조사 응답 가이드';
    } else if (isGlobalriLiteracy) {
      if (step2TitleEl) step2TitleEl.textContent = '제5차 성인문해능력조사 나이대별(20대~70대+) 그룹 응답 가이드 설정';
      if (step2DescEl) step2DescEl.textContent = '조사 대상자의 출생연도(나이대)에 따라 문해력 목표 점수(Part A~C), 문해력 자가진단(D5), 문해교육 수요(Part E), 학력·경제활동·소득(Part F) 가이드를 그룹별로 설정합니다.';
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-sliders"></i> 나이대별 응답 가이드 설정';
    } else if (isHrcEnergy) {
      if (step2TitleEl) step2TitleEl.textContent = '2025년 기준 에너지총조사 [건물 부문] 응답 규칙 및 기입력 보존 정책';
      if (step2DescEl) step2DescEl.textContent = '한국리서치 TAPI(2026-89-0342C) 건물 기본정보 및 본설문(A1~E1-5) 자동화 규칙입니다. 이미 입력되어 있는 모든 항목은 절대 수정하지 않고 100% 그대로 보존합니다.';
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-sliders"></i> 에너지총조사 응답 규칙';
    } else if (isKona) {
      if (step2TitleEl) step2TitleEl.textContent = '화성특례시 만족도 청소년 설문조사 기준점 및 응답 규칙 (40문항/53단계 전수)';
      if (step2DescEl) step2DescEl.textContent = '코나체인 리서치 청소년 설문 1~40번 문항(조건부 하위 문항 포함 총 53단계) 확률 분포 및 제출 직전 스크린샷 규칙을 확인합니다.';
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-sliders"></i> 청소년 설문 기준점 검토';
    } else if (isAssoc) {
      if (step2TitleEl) step2TitleEl.textContent = '상인회 실태조사 기준점 및 가이드라인 검토 (24단계 전수)';
      if (step2DescEl) step2DescEl.textContent = '케이스탯 상인회 실태조사 1~24단계 구조 및 기본 응답 규칙을 확인하고 조정합니다.';
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-sliders"></i> 상인회 기준점 검토 (24단계)';
    } else {
      if (step2TitleEl) step2TitleEl.textContent = '마스터 설문조사 & 조사원 평가 기준점 검토 (15단계 + 평가 17단계)';
      if (step2DescEl) step2DescEl.textContent = '케이스탯 본 설문 1~15단계 및 조사원 평가 17단계 구조가 전수 복제되었습니다.';
      if (quickJumpStep2Label) quickJumpStep2Label.innerHTML = '<i class="fa-solid fa-sliders"></i> 마스터 설문 &amp; 조사원 평가 기준점 검토 (15단계)';
    }

    // 실시간 모니터링 레이어 타임라인 칩 & 제목 동적 렌더링
    renderTimelineChips(camp.surveyType);

    // STEP 3 캡처 버튼 문구 동적화
    const btnViewPilotCaptures = document.getElementById('btn-view-pilot-captures');
    if (btnViewPilotCaptures) {
      btnViewPilotCaptures.textContent = (isNuacPeaceInterview || isDigitalLiteracy6699 || isMetrixDisability || isPublicLangVulnerable || isEnergyTransportCommercial || isEnergyTransportPrivate || isGallupAgriwork || isRelimForestry || isGallupReturnFarm || isMetrixSeoul || isKmacKbpi) ? '단계별 설문 캡처 보기' : (isGlobalriLiteracy ? '단계별 설문 캡처 보기' : (isHrcEnergy ? '설문 완료 캡처 보기' : (isKona ? '제출 직전 캡처 보기' : (isAssoc ? '24단계 캡처 전체보기' : '15단계 캡처 전체보기'))));
    }

    // 대상 설문 요약 스트립 동적화
    const labelExecTargetMarket = document.getElementById('label-exec-target-market');
    if (labelExecTargetMarket) {
      labelExecTargetMarket.textContent = isNuacPeaceInterview
        ? `[민주평통 Google Forms] ${camp.title || `평화통일 100만 국민인터뷰 (${(camp.quotaDatabase || []).length}건)`}`
        : isDigitalLiteracy6699
        ? '[SNUM=6699] 2026년 제2차 성인디지털문해능력 예비조사 (0201 작전1동 20명 · 0501 구월1동 20명)'
        : isMetrixDisability
        ? '[SNUM=666] 2026년 장애인 재난안전 실태조사 (강영미 22부 · 김정례 22부 · 노원 센터 4부)'
        : (isPublicLangVulnerable
        ? `[PID=S21617bz2928] 취약계층의 공공언어 이해도 및 소통 환경 실태 조사 (${camp.loginId || '6211'} ${camp.surveyorName || ''})`
        : (isEnergyTransportCommercial
        ? `[PID=S21756wrhm32] 2026년 에너지총조사 수송부문 실태조사 - 영업용 개인택시·화물 (${camp.loginId || 'A105'} ${camp.surveyorName || '김정례'})`
        : (isEnergyTransportPrivate
          ? `[SNUM=6470] 2026년 에너지총조사 수송부문 실태조사 - 자가용·관용차 (${camp.loginId || 'A105'} ${camp.surveyorName || '김정례'})`
          : (isGallupAgriwork
            ? '[20260168/20260193] 2025년 기준 농업고용인력 실태조사 - 안재은·김미경·이설이·손순천·한상희'
            : (isRelimForestry
              ? `[S21629axjxr5] 2025년 기준 산림·정원산업조사 (${camp.accountKey || '2009'} ${camp.surveyorName || '지연옥'})`
              : (isKmacKbpi
                ? `[ID: 230] 2027년 한국산업의브랜드파워(K-BPI) 조사 (${camp.loginId || '5911000005645'})`
                : (isMetrixSeoul
                  ? `[S21401by41s3] 2026년 서울시 소상공인 사업체 패널조사(5차) - 2010 송준희 · 2016 정소영`
                  : (isGallupReturnFarm
                    ? `[20263603] 2026년 귀농귀촌 실태조사(귀농) - 강원 홍천군 (${camp.loginId || '076_000009'} ${camp.surveyorName || '백영자'})`
                    : (isGlobalriLiteracy
                      ? `[GR20260618-1-001-02] 제5차 성인문해능력조사 (${camp.loginId || '01071447791'} ${camp.surveyorName || '노영미7791'})`
                      : (isHrcEnergy
                        ? `2026-89-0342C 2025년 기준 에너지총조사 [건물 부문] (${camp.loginId || ''} ${camp.surveyorName || ''})`
                        : (isKona
                          ? '2026 화성특례시 만족도 청소년 설문조사 (코나체인 Event 2085)'
                          : (isMetrix
                            ? '2026 경기도 소상공인 사업체패널조사 (메트릭스 SNUM 622)'
                            : (isAssoc ? '2026 전통시장 및 상점가 실태조사 (상인회)' : '2026 전통시장 및 점포경영 실태조사')))))))))))));
    }
    const badgeBlueprintStatus = document.getElementById('badge-blueprint-status');
    if (badgeBlueprintStatus) {
      const agriPol = camp.gallupAgriworkPolicy || camp.masterBaseline?.policy || {};
      const agriSafeWait = Boolean(agriPol.safetyGuard ?? (agriPol.submitComplete === false));
      badgeBlueprintStatus.innerHTML = isNuacPeaceInterview
        ? `<i class="fa-brands fa-google"></i> 설문 원문 ${(camp.quotaDatabase || []).length}건 · 동의 "예" · 건당 1~2초 · 서울 강북구 변현주`
        : isDigitalLiteracy6699
        ? '<i class="fa-solid fa-tablet-screen-button"></i> 0201·0501 40명 · 연령대별 오답률·실습 선택 · QQ(99%) 안전대기'
        : isMetrixDisability
        ? '<i class="fa-solid fa-wheelchair"></i> 237노드 정합 · 44명 010 · 센터4부 · 대리14부 · DDQ 안전대기'
        : (isPublicLangVulnerable
        ? '<i class="fa-solid fa-language"></i> 연령×학력 이해도 차등 · Q5 50단어 5티어 · 건당 5~7분 · 다음 설문 1~2분 대기 · svyG025 안전대기'
        : (isEnergyTransportCommercial
        ? '<i class="fa-solid fa-taxi"></i> 서울8·인천8·경기7 (택시12·화물11) · 실측DB 무중복 · Out.asp 직전(99%) 안전대기'
        : (isEnergyTransportPrivate
          ? '<i class="fa-solid fa-truck-front"></i> 서울12·인천18·경기16 (46건) · 공인차종LID 매핑 · AGREE/GIFT01(99%) 안전대기'
          : (isGallupAgriwork
            ? `<i class="fa-solid fa-tractor"></i> 시트 정합 시나리오 · 기존서명 보존 · ${agriSafeWait ? 'Page LAST 완료직전 대기' : '최종 [조사완료] 100% 제출'}`
            : (isRelimForestry
              ? '<i class="fa-solid fa-shield-halved"></i> KSIC 46101·46104 100% 정합 · 주관식 누락 즉시중단 · svyI058(DQ 99%) 안전대기'
              : (isKmacKbpi
                ? `<i class="fa-solid fa-location-crosshairs"></i> ${kbpiSeoulOfficeLabel}·인천시청 GPS 미세분산 · ~7분 자연페이싱 · 완료직전/최종완료 지원`
                : (isMetrixSeoul
                  ? '<i class="fa-solid fa-shield-halved"></i> svyA115.asp(99%) 안전 대기 · 4차 기입력 보존 · 구글시트(시트2) 자동 기록'
                  : (isGallupReturnFarm
                    ? '<i class="fa-solid fa-location-crosshairs"></i> 홍천군 GPS 주입 · 8종 전자서명 · Page 118 완료직전 정지 활성'
                    : (isGlobalriLiteracy
                      ? '<i class="fa-solid fa-layer-group"></i> 나이대별(20대~70대+) 6개 그룹 가이드 활성'
                      : (isHrcEnergy
                        ? '<i class="fa-solid fa-shield-halved"></i> 기입력 항목 100% 보존 &amp; 증빙 자동 생략'
                        : (isKona
                          ? '<i class="fa-solid fa-check-double"></i> 40문항/53단계 기준점 연동 완료'
                          : (isMetrix
                            ? '<i class="fa-solid fa-check-double"></i> 120단계 기준점 연동 완료'
                            : (isAssoc ? '<i class="fa-solid fa-check-double"></i> 24단계 기준점 연동 완료' : '<i class="fa-solid fa-check-double"></i> 15단계 기준점 연동 완료')))))))))))));
    }
    const badgeExecEngine = document.getElementById('badge-exec-engine');
    if (badgeExecEngine) {
      badgeExecEngine.textContent = isNuacPeaceInterview
        ? 'Google Forms 7단계 자동입력 (평화통일 100만 국민인터뷰)'
        : isDigitalLiteracy6699
        ? '글로벌알앤씨 g-smartdata / seolmoon (SNUM=6699 · QQ 99% 안전대기)'
        : isMetrixDisability
        ? '메트릭스 GetData (SNUM=666 · 237노드 · DDQ 안전대기)'
        : (isPublicLangVulnerable
        ? 'SurveyBox SP7 (S21617bz2928 · 7개 다국어 · svyG025 안전대기)'
        : (isEnergyTransportCommercial
        ? '글로벌리서치 GIFT ➔ svybx SP7 (S21756wrhm32 · 99% 안전대기)'
        : (isEnergyTransportPrivate
          ? 'g-smartdata / seolmoon (SNUM=6470 · 99% 안전대기)'
          : (isGallupAgriwork
            ? '한국갤럽 G-CAPI V3 (경영체·내국인근로자)'
            : (isRelimForestry
              ? 'SurveyBox SP7 (S21629axjxr5 · 99% 안전대기)'
              : (isKmacKbpi
                ? 'KMA Research CAPI (ID: 230)'
                : (isMetrixSeoul
                  ? '메트릭스 Surveybox (sp7 · 99% 안전대기)'
                  : (isGallupReturnFarm
                    ? '한국갤럽 G-CAII (20263603)'
                    : (isGlobalriLiteracy
                      ? '글로벌리서치 온서베이 (SNUM 5963)'
                      : (isHrcEnergy
                        ? '한국리서치 TAPI 전용'
                        : (isKona ? '코나체인 리서치 전용' : (isMetrix ? '메트릭스 패널 전용' : (isAssoc ? '케이스탯 상인회 전용' : '케이스탯 TAPI 전용')))))))))))));
    }
    const execSurveyorLabel = document.getElementById('exec-surveyor-label');
    if (execSurveyorLabel) {
      execSurveyorLabel.textContent = isNuacPeaceInterview
        ? `서울 강북구 · 변현주 자문위원 · 총 ${(camp.quotaDatabase || []).length}건`
        : isDigitalLiteracy6699
        ? `0201 작전1동(20명) · 0501 구월1동(20명) · 총 ${(camp.quotaDatabase || []).length}명`
        : isMetrixDisability
        ? `4번 강영미(22부) · 5번 김정례(22부) · 총 ${(camp.quotaDatabase || []).length}부`
        : isPublicLangVulnerable
        ? `${camp.loginId || '6211'} (${camp.surveyorName || '면접원'}) · 총 ${(camp.quotaDatabase || []).length}건`
        : (isEnergyTransportCommercial
        ? `${camp.loginId || 'A105'} ${camp.surveyorName || '김정례'} (서울 8 · 인천 8 · 경기 7)`
        : (isEnergyTransportPrivate
          ? `${camp.loginId || 'A105'} ${camp.surveyorName || '김정례'} (서울 12 · 인천 18 · 경기 16)`
          : (isGallupAgriwork
            ? '40878 안재은 · 47837 김미경 · 2283 이설이 · 47736 손순천 · 25621 한상희'
            : (isRelimForestry
              ? `${camp.accountKey || '2009'} ${camp.surveyorName || '지연옥'} (선정 197 · 예비 145)`
              : (isKmacKbpi
                ? `${camp.loginId || '5911000005645'} (서울 100 · 인천 50)`
                : (isMetrixSeoul
                  ? '2010 송준희 (74건) · 2016 정소영 (89건)'
                  : (isGallupReturnFarm
                    ? `${camp.loginId || '076_000009'} (${camp.surveyorName || '백영자'})`
                    : (isGlobalriLiteracy
                      ? `${camp.loginId || '01071447791'} (${camp.surveyorName || '노영미7791'})`
                      : (isHrcEnergy
                        ? `${camp.loginId || '700275'} (${camp.surveyorName || '조사원'})`
                        : (isKona ? '동탄구 청소년 (6001~6103)' : (isMetrix ? (camp.loginId || '강영미') : (isAssoc ? (camp.kstatLoginId || '가온이강윤') : (camp.kstatLoginId || '가온김영옥')))))))))))));
    }

    // 슬롯 바인딩 버튼 UI 튜닝
    const btnOpenBindSlots = document.getElementById('btn-open-bind-slots');
    if (btnOpenBindSlots) {
      if (isAssoc) {
        btnOpenBindSlots.innerHTML = '<i class="fa-solid fa-rotate"></i> Kstat 상인회 슬롯 재바인딩';
        btnOpenBindSlots.title = 'Kstat 상인회 관리자(2026070801)에서 슬롯을 다시 수집하여 동기화';
      } else {
        btnOpenBindSlots.innerHTML = '<i class="fa-solid fa-bolt"></i> Kstat 슬롯 자동 바인딩';
        btnOpenBindSlots.title = 'Kstat 관리자 list.php에서 슬롯을 1초 만에 자동 수집 및 바인딩';
      }
    }

    // 엔진 전환 시 동적 삽입된 시트 바로가기 버튼 초기화 (노출 누수 방지)
    const prevExportBtn = document.getElementById('btn-export-globalri-answers-top');
    if (prevExportBtn) prevExportBtn.style.display = 'none';
    const prevViewBtn = document.getElementById('btn-view-globalri-answers-top');
    if (prevViewBtn) prevViewBtn.style.display = 'none';
    const prevHrcSheetBtn = document.getElementById('btn-sync-hrc-gsheet-top');
    if (prevHrcSheetBtn) prevHrcSheetBtn.style.display = 'none';

    // 농업고용인력 / 귀농실태조사 / 성인문해능력조사 / 에너지총조사 / 코나체인 청소년 / 메트릭스 모드 시 Kstat 전용 버튼 제어 및 STEP 3 스트립 갱신
    const btnOpenSlotModalToolbar = document.getElementById('btn-open-slot-modal');
    const btnOpenCampaignAddMerchant = document.getElementById('btn-open-campaign-add-merchant');
    if (isGallupAgriwork) {
      if (btnOpenBindSlots) btnOpenBindSlots.style.display = 'none';
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) {
        btnSyncKstat.style.display = 'inline-flex';
        btnSyncKstat.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i> 포털(안재은·김미경·이설이·손순천·한상희) 실시간 현황 동기화';
        let btnExportAns = document.getElementById('btn-export-globalri-answers-top');
        const gsheetUrl = camp.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1ONQZjGIa2xIopaMbYS-27B_DMHBH8MlOK7tdDTC6Gz0/edit?gid=481207785#gid=481207785';
        if (!btnExportAns && btnSyncKstat.parentElement) {
          btnExportAns = document.createElement('a');
          btnExportAns.id = 'btn-export-globalri-answers-top';
          btnExportAns.className = 'btn-pill btn-pill-primary font-bold';
          btnExportAns.style.textDecoration = 'none';
          btnExportAns.target = '_blank';
          btnExportAns.rel = 'noopener noreferrer';
          btnSyncKstat.parentElement.insertBefore(btnExportAns, btnSyncKstat.nextSibling);
        }
        if (btnExportAns) {
          btnExportAns.href = gsheetUrl;
          btnExportAns.target = '_blank';
          btnExportAns.rel = 'noopener noreferrer';
          btnExportAns.innerHTML = '<i class="fa-solid fa-table"></i> 농업고용인력 마스터 구글 스프레드시트 열기';
          btnExportAns.title = '2025년 기준 농업고용인력 실태조사 안재은·김미경·이설이·손순천·한상희 마스터 구글 스프레드시트를 엽니다';
          btnExportAns.style.display = 'inline-flex';
        }
      }
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';
      const qList = camp.quotaDatabase || [];
      const ownerCnt = qList.filter(q => q.surveySubType === 'owner').length;
      const workerCnt = qList.filter(q => q.surveySubType === 'worker').length;
      const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || q.status === '완료' || q.status === '조사완료').length;
      const waitCnt = qList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('완료직전')).length;
      const kstatPill = document.getElementById('badge-kstat-account-pill');
      if (kstatPill) {
        kstatPill.innerHTML = `<i class="fa-solid fa-tractor text-primary-color"></i> <span>면접원: <strong>40878 안재은(양주) · 47837 김미경(동두천) · 2283 이설이(서울·과천·광주) · 47736 손순천(서울) · 25621 한상희(수원·성남·오산)</strong> · 경영체 <strong>${ownerCnt}건</strong> + 내국인근로자 <strong>${workerCnt}건</strong> (완료 ${doneCnt} · 직전대기 ${waitCnt})</span>`;
      }

      const pol = camp.gallupAgriworkPolicy || camp.masterBaseline?.policy || {};
      const isSafeWait = Boolean(pol.safetyGuard ?? (pol.submitComplete === false));

      const badgeExec = document.getElementById('badge-exec-engine');
      if (badgeExec) {
        badgeExec.className = 'badge-status ready font-bold';
        badgeExec.textContent = '한국갤럽 G-CAPI V3 (20260168 · 20260193)';
      }
      const labelMarket = document.getElementById('label-exec-target-market');
      if (labelMarket) {
        labelMarket.textContent = camp.title || '2025년 기준 농업고용인력 실태조사 (경영체 + 내국인 근로자)';
      }
      const labelSurveyor = document.getElementById('exec-surveyor-label');
      if (labelSurveyor) {
        labelSurveyor.textContent = '40878 안재은 · 47837 김미경 · 2283 이설이 · 47736 손순천 · 25621 한상희';
      }
      const slotCountLabel = document.getElementById('exec-slot-count-label');
      if (slotCountLabel) {
        slotCountLabel.textContent = `총 ${qList.length}건 장착 (경영체 ${ownerCnt} + 근로자 ${workerCnt})`;
      }
      const badgeBp = document.getElementById('badge-blueprint-status');
      if (badgeBp) {
        badgeBp.className = 'badge-status badge-blueprint ready';
        badgeBp.innerHTML = `<i class="fa-solid fa-signature text-success"></i> 시트 정합 시나리오 · 기존서명 보존 · ${isSafeWait ? 'Page LAST 완료직전 대기' : '최종 [조사완료] 100% 제출'}`;
      }

      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) {
        titleBatch.textContent = '2025년 기준 농업고용인력 실태조사 (경영체 + 내국인 근로자) 구분자별 자동 완주 배치';
      }
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        descBatch.textContent = '1) 포털(agriwork.gallup.co.kr) 방문일시·상태 사전 등록 및 완료건 자동 스킵, 2) 마스터 구글시트 기초값(성명·생년·경력·평수·수입·재배품목·고용유형) 100% 정합 응답, 3) 현장 기존 서명 보존 + 미서명 패드 8종 한글 전자서명 업로드, 4) 서울·경기(양주·동두천·과천·광주·수원·성남·오산) 읍면동별 GPS 미세분산 주입 후 최종 [조사완료](또는 Page LAST 안전 대기)를 수행합니다.';
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = '최종 제출 직전 Page LAST(연락처 중복검증 완료)에서 안전 대기 (해제 시 최종 [조사완료] 100% 제출 처리)';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = isSafeWait;
      }

      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = isSafeWait
          ? '<i class="fa-solid fa-flask"></i> 미완료 대상 1건 완료 직전(Page LAST)까지 검증 실행'
          : '<i class="fa-solid fa-bolt"></i> 미완료 대상 1건 단건 실행 (100% 조사완료)';
      }
    } else if (isGallupReturnFarm) {
      if (btnOpenBindSlots) btnOpenBindSlots.style.display = 'none';
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) {
        btnSyncKstat.style.display = 'inline-flex';
        btnSyncKstat.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i> 한국갤럽(20263603) 실시간 상태 동기화';
        let btnExportAns = document.getElementById('btn-export-globalri-answers-top');
        const gsheetUrl = camp.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Hoai6ggQWxNVTW5SyxEsvpNtMOlBO1z_ThmM6cZ6gRg/edit?gid=1470110969#gid=1470110969';
        if (!btnExportAns && btnSyncKstat.parentElement) {
          btnExportAns = document.createElement('a');
          btnExportAns.id = 'btn-export-globalri-answers-top';
          btnExportAns.className = 'btn-pill btn-pill-primary font-bold';
          btnExportAns.style.textDecoration = 'none';
          btnExportAns.target = '_blank';
          btnExportAns.rel = 'noopener noreferrer';
          btnSyncKstat.parentElement.insertBefore(btnExportAns, btnSyncKstat.nextSibling);
        }
        if (btnExportAns) {
          btnExportAns.href = gsheetUrl;
          btnExportAns.target = '_blank';
          btnExportAns.rel = 'noopener noreferrer';
          btnExportAns.innerHTML = '<i class="fa-solid fa-table"></i> 선정명단 구글 스프레드시트 열기';
          btnExportAns.title = '2026년 귀농귀촌 실태조사(귀농) 강원 홍천군 선정명단(70명) 구글 스프레드시트를 엽니다';
          btnExportAns.style.display = 'inline-flex';
        }
      }
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';
      const kstatPill = document.getElementById('badge-kstat-account-pill');
      if (kstatPill) {
        const qList = camp.quotaDatabase || [];
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || q.status === '조사완료').length;
        const waitCnt = qList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('완료직전')).length;
        kstatPill.innerHTML = `<i class="fa-solid fa-location-crosshairs text-primary-color"></i> <span>면접원: <strong>${escapeHtml(camp.loginId || '076_000009')} (${escapeHtml(camp.surveyorName || '백영자')})</strong> · 강원 홍천군 <strong>${qList.length}명</strong> (완료 ${doneCnt} · 완료직전대기 ${waitCnt})</span>`;
      }

      const badgeExec = document.getElementById('badge-exec-engine');
      if (badgeExec) {
        badgeExec.className = 'badge-status ready font-bold';
        badgeExec.textContent = '한국갤럽 G-CAII (Page 1~118 완료직전)';
      }
      const labelMarket = document.getElementById('label-exec-target-market');
      if (labelMarket) {
        labelMarket.textContent = camp.title || '[20263603] 2026년 귀농귀촌 실태조사(귀농) - 강원 홍천군';
      }
      const labelSurveyor = document.getElementById('exec-surveyor-label');
      if (labelSurveyor) {
        labelSurveyor.textContent = `${camp.loginId || '076_000009'} (${camp.surveyorName || '백영자'})`;
      }
      const slotCountLabel = document.getElementById('exec-slot-count-label');
      if (slotCountLabel) {
        slotCountLabel.textContent = `선정명단 ${(camp.quotaDatabase || []).length}명 장착 완료`;
      }
      const badgeBp = document.getElementById('badge-blueprint-status');
      if (badgeBp) {
        badgeBp.className = 'badge-status badge-blueprint ready';
        badgeBp.innerHTML = '<i class="fa-solid fa-signature text-success"></i> 홍천군 GPS · 방문기록 · 8종 전자서명 · Page 118 정지 활성';
      }

      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) {
        titleBatch.textContent = `2026년 귀농귀촌 실태조사(귀농) 선택 대상자 일괄 자동 진행 (완료 직전 Page 118 대기)`;
      }
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        descBatch.textContent = '1) 대상자 주소지(홍천군 10개 읍·면) 브라우저 GPS 위치정보 강제 주입, 2) 방문 기록 검증 규칙(07~22시·컨택성공) 준수, 3) 답례품 인수증 전자서명 패드(Page 7) 8종 한글 필체 다변화, 4) 최종 제출하지 않고 Page 118(NAME·PHONE·ADDR) 저장 후 완료 직전 상태에서 정지합니다.';
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = '최종 제출([조사완료]) 클릭 직전 Page 118에서 자동 정지 (검토 후 수기 완료 가능 · 필수 권장)';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = true;
      }

      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 미완료 대상자 1건 완료 직전(Page 118)까지 단건 실행';
      }
    } else if (isGlobalriLiteracy) {
      if (btnOpenBindSlots) btnOpenBindSlots.style.display = 'none';
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) {
        btnSyncKstat.style.display = 'inline-flex';
        btnSyncKstat.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i> 글로벌리서치 GIFT 동기화 / LID 지정 필터';
        let btnViewAns = document.getElementById('btn-view-globalri-answers-top');
        if (!btnViewAns && btnSyncKstat.parentElement) {
          btnViewAns = document.createElement('button');
          btnViewAns.type = 'button';
          btnViewAns.id = 'btn-view-globalri-answers-top';
          btnViewAns.className = 'btn-pill btn-pill-primary font-bold';
          btnViewAns.innerHTML = '<i class="fa-solid fa-table-list"></i> 📊 제출 문항·답변 시트 바로보기 & 복사/엑셀';
          btnViewAns.addEventListener('click', () => {
            if (globalriCtrl && typeof globalriCtrl.openAnswersSheetModal === 'function') {
              globalriCtrl.openAnswersSheetModal();
            }
          });
          btnSyncKstat.parentElement.insertBefore(btnViewAns, btnSyncKstat.nextSibling);
        }
        if (btnViewAns) btnViewAns.style.display = 'inline-flex';
        let btnExportAns = document.getElementById('btn-export-globalri-answers-top');
        const gsheetUrl = camp.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1-Zh2ERZGkeetwdg_oNlfPBfuVMOAGBL1-J8nYnjURTs/edit?usp=sharing';
        if (!btnExportAns && btnSyncKstat.parentElement) {
          btnExportAns = document.createElement('a');
          btnExportAns.id = 'btn-export-globalri-answers-top';
          btnExportAns.className = 'btn-pill btn-pill-secondary font-bold';
          btnExportAns.style.textDecoration = 'none';
          btnExportAns.target = '_blank';
          btnExportAns.rel = 'noopener noreferrer';
          btnExportAns.innerHTML = '<i class="fa-solid fa-up-right-from-square"></i> 구글 스프레드시트 열기';
          btnExportAns.title = '제출된 Part A ~ Part C 문항과 답변, 공식 정답표, 채점 결과가 기록되는 구글 스프레드시트를 엽니다';
          btnSyncKstat.parentElement.insertBefore(btnExportAns, (btnViewAns || btnSyncKstat).nextSibling);
        }
        if (btnExportAns) {
          btnExportAns.href = gsheetUrl;
          btnExportAns.target = '_blank';
          btnExportAns.rel = 'noopener noreferrer';
          btnExportAns.style.display = 'inline-flex';
        }
      }
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';
      const kstatPill = document.getElementById('badge-kstat-account-pill');
      if (kstatPill) {
        const qList = camp.quotaDatabase || [];
        const hhCnt = new Set(qList.map(q => q.lid)).size;
        kstatPill.innerHTML = `<i class="fa-solid fa-book-open-reader text-primary-color"></i> <span>면접원: <strong>${escapeHtml(camp.loginId || '01071447791')} (${escapeHtml(camp.surveyorName || '노영미7791')})</strong> · 완료가구 <strong>${hhCnt}가구</strong> · 대상 <strong>${qList.length}명</strong> (Part C 완료 후 D1 수기전환)</span>`;
      }

      const badgeExec = document.getElementById('badge-exec-engine');
      if (badgeExec) {
        badgeExec.className = 'badge-status ready font-bold';
        badgeExec.textContent = '글로벌리서치 온서베이 (Part A~C 자동화)';
      }
      const labelMarket = document.getElementById('label-exec-target-market');
      if (labelMarket) {
        labelMarket.textContent = camp.title || '[GR20260618-1-001-02] 제5차 성인문해능력조사';
      }
      const labelSurveyor = document.getElementById('exec-surveyor-label');
      if (labelSurveyor) {
        labelSurveyor.textContent = `${camp.loginId || '01071447791'} (${camp.surveyorName || '노영미7791'})`;
      }
      const slotCountLabel = document.getElementById('exec-slot-count-label');
      if (slotCountLabel) {
        slotCountLabel.textContent = `진행중 대상자 ${(camp.quotaDatabase || []).length}명 장착 완료`;
      }
      const badgeBp = document.getElementById('badge-blueprint-status');
      if (badgeBp) {
        badgeBp.className = 'badge-status badge-blueprint ready';
        badgeBp.innerHTML = '<i class="fa-solid fa-layer-group text-success"></i> 나이대별(20대·50대·60대·70대+) Part A~C 가이드 활성';
      }

      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) {
        titleBatch.textContent = `제5차 성인문해능력조사 대상자(${(camp.quotaDatabase || []).length}명) Part A~C 자동 진행 & 구글 스프레드시트 기록`;
      }
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        descBatch.textContent = '조사 대상자의 나이대 그룹 가이드에 맞춰 Part A(선별) ~ Part B(기초) ~ Part C(심화 C1~C20 및 END_C 채점 저장)까지만 자동 완료하고 D1 진입 시 수기 진행을 위해 자동 정지하며, 제출 문항·답변을 구글 스프레드시트에 기록합니다.';
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = 'Part C 채점 저장(END_C) 완료 직후 D1에서 자동 정지 (Part D 이후 면접원 수기 진행 · 권장)';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = true;
      }

      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 미완료 대상자 1건 Part C까지 실행 (D1 수기대기)';
      }
    } else if (isHrcEnergy) {
      if (btnOpenBindSlots) btnOpenBindSlots.style.display = 'none';
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) {
        btnSyncKstat.style.display = 'inline-flex';
        btnSyncKstat.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i> 한국리서치 TAPI 상태 동기화';
        let btnSyncHrcSheetTop = document.getElementById('btn-sync-hrc-gsheet-top');
        if (!btnSyncHrcSheetTop && btnSyncKstat.parentElement) {
          btnSyncHrcSheetTop = document.createElement('button');
          btnSyncHrcSheetTop.type = 'button';
          btnSyncHrcSheetTop.id = 'btn-sync-hrc-gsheet-top';
          btnSyncHrcSheetTop.className = 'btn-pill btn-pill-secondary font-bold';
          btnSyncHrcSheetTop.addEventListener('click', () => syncHrcGoogleSheet());
          btnSyncKstat.parentElement.insertBefore(btnSyncHrcSheetTop, btnSyncKstat.nextSibling);
        }
        if (btnSyncHrcSheetTop) {
          btnSyncHrcSheetTop.style.display = 'inline-flex';
          btnSyncHrcSheetTop.innerHTML = '<i class="fa-solid fa-file-excel text-success-color"></i> 구글시트 ➔ DB·TAPI 반영';
          btnSyncHrcSheetTop.title = '구글 스프레드시트(에너지총조사_건물_업체선정리스트)에서 수정한 이름·연락처·가이드를 캠페인 DB 및 TAPI 서버에 즉시 반영하고 중복 연락처를 검사합니다';
        }
      }
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';
      const kstatPill = document.getElementById('badge-kstat-account-pill');
      if (kstatPill) {
        const selCount = (camp.quotaDatabase || []).filter(q => q.selectionType === '선정').length;
        const subCount = (camp.quotaDatabase || []).filter(q => q.selectionType === '대체').length;
        kstatPill.innerHTML = `<i class="fa-solid fa-bolt text-primary-color"></i> <span>조사원: <strong>${escapeHtml(camp.loginId || '700275')} (${escapeHtml(camp.surveyorName || '')})</strong> · 선정 <strong>${selCount}건</strong> / 대체 <strong>${subCount}건</strong> (기입력 100% 보존)</span>`;
      }

      const badgeExec = document.getElementById('badge-exec-engine');
      if (badgeExec) {
        badgeExec.className = 'badge-status ready font-bold';
        badgeExec.textContent = '한국리서치 TAPI (2026-89-0342C)';
      }
      const labelMarket = document.getElementById('label-exec-target-market');
      if (labelMarket) {
        labelMarket.textContent = camp.title || '2025년 기준 에너지총조사 [건물 부문]';
      }
      const labelSurveyor = document.getElementById('exec-surveyor-label');
      if (labelSurveyor) {
        labelSurveyor.textContent = `${camp.loginId || '700275'} (${camp.surveyorName || ''})`;
      }
      const slotCountLabel = document.getElementById('exec-slot-count-label');
      if (slotCountLabel) {
        const selCount = (camp.quotaDatabase || []).filter(q => q.selectionType === '선정').length;
        slotCountLabel.textContent = `선정 ${selCount}건 / 전체 ${(camp.quotaDatabase || []).length}건 장착`;
      }
      const badgeBp = document.getElementById('badge-blueprint-status');
      if (badgeBp) {
        badgeBp.className = 'badge-status badge-blueprint ready';
        badgeBp.innerHTML = '<i class="fa-solid fa-shield-halved text-success"></i> 기입력 항목 100% 보존 &amp; 대체쿼터 자동승계 활성';
      }

      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) {
        const selCount = (camp.quotaDatabase || []).filter(q => q.selectionType === '선정').length;
        titleBatch.textContent = `에너지총조사 [주 용도]별 선택 배치 자동화 (선정 ${selCount}건 · 100% 완료 + 답례품 서명)`;
      }
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        descBatch.textContent = '쿼터 목록에서 일일이 체크할 필요 없이 상단 [주 용도] 카드(또는 STEP 1 주 용도 필터)를 선택해 원하는 용도만 순차 자동화합니다. 기입력 항목은 100% 보존하며, 100% 완료 후 답례품 수령증(신세계 5,000원 · 한글 필체)까지 자동 저장합니다.';
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = '91% 마지막 문항(E1-5)에서 완료 직전 안전 대기 (해제 기본: 100% 조사완료 + 답례품 수령증 자동 서명)';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = false;
      }

      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = '<i class="fa-solid fa-bolt"></i> 미완료 선정 쿼터 1건 단건 실행 (100% 완료 + 자동 서명)';
      }
    } else if (isKona) {
      if (btnOpenBindSlots) btnOpenBindSlots.style.display = 'none';
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) btnSyncKstat.style.display = 'none';
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';
      const kstatPill = document.getElementById('badge-kstat-account-pill');
      if (kstatPill) {
        kstatPill.innerHTML = '<i class="fa-solid fa-camera text-primary-color"></i> <span>방식: <strong>단일 URL 재진입 &amp; 제출 직전 캡처</strong> (IDX 6001~6103)</span>';
      }

      const badgeExec = document.getElementById('badge-exec-engine');
      if (badgeExec) {
        badgeExec.className = 'badge-status ready font-bold';
        badgeExec.textContent = '코나체인 리서치 (Event 2085)';
      }
      const labelMarket = document.getElementById('label-exec-target-market');
      if (labelMarket) {
        labelMarket.textContent = camp.title || '화성특례시 만족도 청소년 설문조사';
      }
      const labelSurveyor = document.getElementById('exec-surveyor-label');
      if (labelSurveyor) {
        labelSurveyor.textContent = '동탄1~9동 청소년';
      }
      const slotCountLabel = document.getElementById('exec-slot-count-label');
      if (slotCountLabel) {
        slotCountLabel.textContent = `${(camp.quotaDatabase || []).length}명 명단 장착 완료`;
      }
      const badgeBp = document.getElementById('badge-blueprint-status');
      if (badgeBp) {
        badgeBp.className = 'badge-status badge-blueprint ready';
        badgeBp.innerHTML = '<i class="fa-solid fa-camera text-success"></i> 40문항 규칙 &amp; 제출 직전 캡처 연동 완료';
      }

      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) titleBatch.textContent = '화성특례시 청소년 설문 102명(6002~6103) 순차 배치 자동화';
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        descBatch.textContent = '매 회차 깨끗한 브라우저 세션으로 코나체인 설문에 진입하여 1~40번(하위 포함 53단계) 응답을 주입하고, 기본으로 제출 직전 안전 대기(스크린샷 촬영) 상태를 유지합니다.';
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = '제출 직전 안전 대기 (권장 · 해제 시 제출 직전 스크린샷 촬영 후 최종 제출)';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = true;
      }

      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 1번 미완료 항목 파일럿 검증 (제출 보류)';
      }
    } else if (isMetrixSeoul) {
      if (btnOpenBindSlots) btnOpenBindSlots.style.display = 'none';
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) {
        btnSyncKstat.style.display = 'inline-flex';
        btnSyncKstat.innerHTML = '<i class="fa-solid fa-cloud-arrow-up"></i> 구글 스프레드시트(시트2) 즉시 동기화';
        let btnExportAns = document.getElementById('btn-export-globalri-answers-top');
        const gsheetUrl = camp.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1-Zh2ERZGkeetwdg_oNlfPBfuVMOAGBL1-J8nYnjURTs/edit?gid=506086780#gid=506086780';
        if (!btnExportAns && btnSyncKstat.parentElement) {
          btnExportAns = document.createElement('a');
          btnExportAns.id = 'btn-export-globalri-answers-top';
          btnExportAns.className = 'btn-pill btn-pill-primary font-bold';
          btnExportAns.style.textDecoration = 'none';
          btnExportAns.target = '_blank';
          btnExportAns.rel = 'noopener noreferrer';
          btnSyncKstat.parentElement.insertBefore(btnExportAns, btnSyncKstat.nextSibling);
        }
        if (btnExportAns) {
          btnExportAns.href = gsheetUrl;
          btnExportAns.target = '_blank';
          btnExportAns.rel = 'noopener noreferrer';
          btnExportAns.innerHTML = '<i class="fa-solid fa-table"></i> 응답내역 구글 스프레드시트 열기 (시트2)';
          btnExportAns.title = '2026년 서울시 소상공인 사업체 패널조사(5차) 응답 내역이 실시간 기록되는 구글 스프레드시트(시트2, gid=506086780)를 엽니다';
          btnExportAns.style.display = 'inline-flex';
        }
      }
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';
      const kstatPill = document.getElementById('badge-kstat-account-pill');
      if (kstatPill) {
        const qList = camp.quotaDatabase || [];
        const wait99Cnt = qList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || String(q.status || '').includes('완료')).length;
        kstatPill.innerHTML = `<i class="fa-solid fa-id-card-clip text-primary-color"></i> <span>계정: <strong>2010 송준희 (74건) · 2016 정소영 (89건)</strong> · 총 <strong>${qList.length}건</strong> (99% 대기 ${wait99Cnt} · 완료 ${doneCnt})</span>`;
      }

      const badgeExec = document.getElementById('badge-exec-engine');
      if (badgeExec) {
        badgeExec.className = 'badge-status ready font-bold';
        badgeExec.textContent = '메트릭스 Surveybox (svyA001~115 · 99% 안전대기)';
      }
      const labelMarket = document.getElementById('label-exec-target-market');
      if (labelMarket) {
        labelMarket.textContent = camp.title || '2026년 서울시 소상공인 사업체 패널조사(5차)';
      }
      const labelSurveyor = document.getElementById('exec-surveyor-label');
      if (labelSurveyor) {
        labelSurveyor.textContent = '2010 송준희 · 2016 정소영';
      }
      const slotCountLabel = document.getElementById('exec-slot-count-label');
      if (slotCountLabel) {
        slotCountLabel.textContent = `${(camp.quotaDatabase || []).length}건 바인딩 완료 (74+89)`;
      }
      const badgeBp = document.getElementById('badge-blueprint-status');
      if (badgeBp) {
        badgeBp.className = 'badge-status badge-blueprint ready';
        badgeBp.innerHTML = '<i class="fa-solid fa-shield-halved text-success"></i> svyA115.asp(99%) 안전 대기 &amp; 구글 스프레드시트(시트2) 자동 기록 활성';
      }

      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) titleBatch.textContent = '서울시 소상공인 사업체 패널조사(5차) 체크 사업체 순차 배치 자동화 (svyA115 99% 안전 대기 & 구글시트 기록)';
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        descBatch.textContent = '4차년도 서버 기주입값을 100% 보존하고 C3(2026년 세부 비용 4항목) 및 5차 신규 문항(M·N·O)을 정합성 있게 입력한 뒤, 개인정보 동의서 화면(svyA115.asp, 99%)에서 절대 완료(Out.asp)하지 않고 정지하며 전체 응답 내역을 구글 스프레드시트(시트2)에 기록합니다.';
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = 'svyA115.asp (개인정보 및 패널 참여 동의서 99%) 도달 시 즉시 안전 대기 [절대 완료 처리 안 함 · 필수 고정]';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = true;
      }

      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 미완료 사업체 1건 svyA115(99%)까지 단건 안전 실행';
      }
    } else if (isMetrix) {
      if (btnOpenBindSlots) {
        btnOpenBindSlots.style.display = 'none';
        btnOpenBindSlots.classList.add('hidden');
      }
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';

      const qList = camp.quotaDatabase || [];
      const closedCnt = qList.filter(q => q.isClosedBiz || String(q.bizStatus || '').includes('폐업') || q.quotaStatus === 'excluded' || String(q.status || '').includes('인원초과') || String(q.quotaStatus || '').includes('인원초과')).length;
      const wait98Cnt = qList.filter(q => q.quotaStatus === 'pilot_done' || /98%|99%/.test(String(q.quotaStatus || '')) || /98%|99%/.test(String(q.status || ''))).length;
      const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || q.status === '완료').length;

      if (quotaBadge) {
        quotaBadge.className = 'badge-quota-type metrix';
        quotaBadge.textContent = `경기도 소상공인 3차 (총 ${qList.length}건 · 제외 ${closedCnt} · 98~99%대기 ${wait98Cnt} · 완료 ${doneCnt})`;
      }

      // STEP 3 스트립 갱신
      const badgeExec = document.getElementById('badge-exec-engine');
      if (badgeExec) {
        badgeExec.className = 'badge-status ready font-bold';
        badgeExec.textContent = '메트릭스 패널 (SNUM 622)';
      }
      const labelMarket = document.getElementById('label-exec-target-market');
      if (labelMarket) {
        labelMarket.textContent = camp.title || '2026 경기도 소상공인 사업체패널 3차조사';
      }
      const labelSurveyor = document.getElementById('exec-surveyor-label');
      if (labelSurveyor) {
        labelSurveyor.textContent = '강영미(5254) · 김정례(3995) · 노영미(7791) · 송춘희(0307) · 지연옥(8336)';
      }
      const slotCountLabel = document.getElementById('exec-slot-count-label');
      if (slotCountLabel) {
        const uniqAccCnt = new Set(qList.map(i => i.surveyorId || i.loginId).filter(Boolean)).size || 5;
        slotCountLabel.textContent = `${uniqAccCnt}계정 ${qList.length}건 (유효 ${qList.length - closedCnt}건)`;
      }
      const badgeBp = document.getElementById('badge-blueprint-status');
      if (badgeBp) {
        badgeBp.className = 'badge-status badge-blueprint ready';
        badgeBp.innerHTML = '<i class="fa-solid fa-shield-halved text-success"></i> 98~99% 안전 대기 · 자동 검증 적용';
      }

      // STEP 3 카드 설명 및 버튼 텍스트 최적화
      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) titleBatch.textContent = `선택 사업체 순차 자동화 실행 (98~99% 안전 대기)`;
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        descBatch.textContent = 'STEP 1 조사 쿼터 목록에서 체크박스로 선택한 사업체만 순차 자동설문을 진행하며(전체 미완료 선택 시 STEP 1 [미완료 전체] 클릭), 최종 제출 직전(98~99% 참여혜택 안내)에서 안전하게 대기합니다.';
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = '최종 제출 직전 98~99% 안전 대기 (필수 권장)';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = true;
      }

      // 1건 테스트 실행 버튼 표시
      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 미완료 1건 테스트 실행 (98~99% 대기)';
      }
    } else if (isKmacKbpi) {
      if (btnOpenBindSlots) {
        btnOpenBindSlots.style.display = 'none';
        btnOpenBindSlots.classList.add('hidden');
      }
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';

      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) {
        btnSyncKstat.style.display = 'inline-flex';
        btnSyncKstat.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i> 구글 시트 구입경험 설정 동기화';
        let btnExportAns = document.getElementById('btn-export-globalri-answers-top');
        const gsheetUrl = camp.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/16XEpH7ru9A3eBpEHQqYm3cd3sMUWNBxqD-1tXoCR8Hg/edit?gid=0#gid=0';
        if (!btnExportAns && btnSyncKstat.parentElement) {
          btnExportAns = document.createElement('a');
          btnExportAns.id = 'btn-export-globalri-answers-top';
          btnExportAns.className = 'btn-pill btn-pill-primary font-bold';
          btnExportAns.target = '_blank';
          btnExportAns.rel = 'noopener noreferrer';
          btnSyncKstat.parentElement.insertBefore(btnExportAns, btnSyncKstat.nextSibling);
        }
        if (btnExportAns) {
          btnExportAns.href = gsheetUrl;
          btnExportAns.innerHTML = '<i class="fa-solid fa-table"></i> K-BPI 가이드 · 쿼터 구글 스프레드시트 열기';
          btnExportAns.title = '2027년 K-BPI 조사 가이드(1번 시트) 및 150명 쿼터·구입경험 설정(2번 시트)을 새 탭에서 엽니다';
          btnExportAns.style.display = 'inline-flex';
        }
      }

      const kstatPill = document.getElementById('badge-kstat-account-pill');
      if (kstatPill) {
        const qList = camp.quotaDatabase || [];
        const seoulCnt = qList.filter(q => q.region === '서울').length;
        const incheonCnt = qList.filter(q => q.region === '인천').length;
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || q.status === '완료').length;
        const waitCnt = qList.filter(q => (q.quotaStatus === 'pilot_done' && !/문항4/.test(String(q.status || ''))) || /완료직전/.test(String(q.status || ''))).length;
        kstatPill.innerHTML = `<i class="fa-solid fa-location-dot text-primary-color"></i> <span>조사원 ID: <strong>${escapeHtml(camp.loginId || '5911000005645')}</strong> · 서울(${kbpiSeoulOfficeLabel}) <strong>${seoulCnt}명</strong> · 인천(시청) <strong>${incheonCnt}명</strong> · 완료 <strong>${doneCnt}</strong> · 완료직전 <strong>${waitCnt}</strong></span>`;
      }

      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) {
        titleBatch.textContent = '2027년 K-BPI 브랜드파워 [성별·연령대] 구분자별 안전 배치 자동화';
      }
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        descBatch.textContent = `전체 인원을 한 번에 구동하지 않고 상단 구분자 카드(성별·연령대별 등)로 나누어 안전하게 실행합니다. 우측 상단 [최종 완료 직전 안전 대기]를 체크하면 ZQ6(99%)에서 멈추며, 체크를 해제하면 100% 최종 [조사완료]까지 자동 제출됩니다.`;
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = '최종 완료 직전(ZQ6) 안전 대기 (체크 해제 시 100% 최종 [조사완료] 자동 제출)';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = true;
      }

      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 1번째 미완료 대상자 완료 직전(ZQ6)까지 단건 실행';
      }
    } else if (isRelimForestry) {
      if (btnOpenBindSlots) {
        btnOpenBindSlots.style.display = 'none';
        btnOpenBindSlots.classList.add('hidden');
      }
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';

      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) {
        btnSyncKstat.style.display = 'inline-flex';
        btnSyncKstat.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i> 실시간 현황 + 구글 시트(선정명단) 동기화';
        let btnExportAns = document.getElementById('btn-export-globalri-answers-top');
        const gsheetUrl = camp.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/12JbrVKTAEyAmEzPOp9W7HvdLa2ghN6cES3wFbikIa4g/edit?gid=2054505699#gid=2054505699';
        if (!btnExportAns && btnSyncKstat.parentElement) {
          btnExportAns = document.createElement('a');
          btnExportAns.id = 'btn-export-globalri-answers-top';
          btnExportAns.className = 'btn-pill btn-pill-primary font-bold';
          btnExportAns.style.textDecoration = 'none';
          btnExportAns.target = '_blank';
          btnExportAns.rel = 'noopener noreferrer';
          btnSyncKstat.parentElement.insertBefore(btnExportAns, btnSyncKstat.nextSibling);
        }
        if (btnExportAns) {
          btnExportAns.href = gsheetUrl;
          btnExportAns.innerHTML = '<i class="fa-solid fa-table"></i> 선정명단 구글 스프레드시트 열기';
          btnExportAns.title = '2025년 기준 산림·정원산업조사 선정명단(342건) 및 수집 기초데이터(J열~AN열)가 기록된 구글 스프레드시트를 엽니다';
          btnExportAns.style.display = 'inline-flex';
        }
      }

      const kstatPill = document.getElementById('badge-kstat-account-pill');
      if (kstatPill) {
        const qList = camp.quotaDatabase || [];
        const effCnt = qList.filter(q => q.effectiveRole === '선정(유효)' || q.effectiveRole === '예비(선정대체)').length || 197;
        const closedCnt = qList.filter(q => q.isClosedBiz).length;
        const wait99Cnt = qList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
        kstatPill.innerHTML = `<i class="fa-solid fa-tree text-primary-color"></i> <span>조사원: <strong>${escapeHtml(camp.accountKey || '2009')} ${escapeHtml(camp.surveyorName || '지연옥')}</strong> · 유효목표 <strong>${effCnt}건</strong> (휴폐업대체 완료 · 제외 ${closedCnt}건 · 99%대기 ${wait99Cnt}건)</span>`;
      }

      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) {
        titleBatch.textContent = '2025년 기준 산림·정원산업조사 [실행구분·KSIC] 구분자별 안전 배치 자동화 (DQ 99% 대기)';
      }
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        descBatch.textContent = '상단 [구분자 카드](예: 선정(유효) · 46101 원목 및 건축관련 목재 상품 중개업 등)로 나누어 안전하게 실행합니다. KSIC 46101·46104는 산림매출·종사자 비중 100%로 정합 구동되며, 미정의 주관식 출현 시 즉시 중단하고 svyI058.asp(DQ 99%) 완료 직전 상태에서 대기합니다.';
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = 'svyI058.asp (DQ 응답자 정보 입력 · 99% 완료직전) 안전 대기 [최종 제출 안 함 · 필수 고정]';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = true;
      }

      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 미완료 사업체 1건 svyI058(DQ 99%)까지 단건 안전 실행';
      }
    } else if (isEnergyTransportPrivate) {
      if (btnOpenBindSlots) {
        btnOpenBindSlots.style.display = 'none';
        btnOpenBindSlots.classList.add('hidden');
      }
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';

      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) {
        btnSyncKstat.style.display = 'inline-flex';
        btnSyncKstat.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i> Contact 포털(SNUM=6470) 실시간 동기화';
        let btnExportAns = document.getElementById('btn-export-globalri-answers-top');
        const xlsxUrl = `/api/campaigns/${encodeURIComponent(camp.id)}/export-answers-xlsx`;
        if (!btnExportAns && btnSyncKstat.parentElement) {
          btnExportAns = document.createElement('a');
          btnExportAns.id = 'btn-export-globalri-answers-top';
          btnExportAns.className = 'btn-pill btn-pill-primary font-bold';
          btnExportAns.style.textDecoration = 'none';
          btnSyncKstat.parentElement.insertBefore(btnExportAns, btnSyncKstat.nextSibling);
        }
        if (btnExportAns) {
          btnExportAns.href = xlsxUrl;
          btnExportAns.removeAttribute('target');
          btnExportAns.innerHTML = '<i class="fa-solid fa-file-excel"></i> 46건 배정·현황 Excel 다운로드';
          btnExportAns.title = '2026년 에너지총조사 수송부문(자가용 46건) 배정표 및 진행 현황을 Excel로 다운로드합니다';
          btnExportAns.style.display = 'inline-flex';
        }
      }

      const kstatPill = document.getElementById('badge-kstat-account-pill');
      if (kstatPill) {
        const qList = camp.quotaDatabase || [];
        const wait99Cnt = qList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || String(q.status || '').includes('완료(100%)')).length;
        kstatPill.innerHTML = `<i class="fa-solid fa-truck-front text-primary-color"></i> <span>면접원: <strong>${escapeHtml(camp.loginId || 'A105')} ${escapeHtml(camp.surveyorName || '김정례')}</strong> · 목표 <strong>${qList.length || 46}건</strong> (서울 12 · 인천 18 · 경기 16 · 99%대기 ${wait99Cnt} · 완료 ${doneCnt})</span>`;
      }

      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) {
        titleBatch.textContent = '2026년 에너지총조사 수송부문(자가용·관용차) [지역·차종] 구분자별 안전 배치 자동화 (AGREE 99% 대기)';
      }
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        descBatch.textContent = '46건을 한 번에 구동하지 않고 상단 [구분자 카드](예: 서울 · 승합(19) / 서울 · 화물(27) / 인천 · 승합 등) 단위로 나누어 안전하게 실행합니다. I04까지 전 문항 응답이 서버에 저장된 직후 AGREE/GIFT01 화면에서 99% 안전 대기합니다.';
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = 'AGREE / GIFT01 (최종 제출 직전 · 99% 안전 대기) [최종 완료 제출 안 함 · 필수 고정]';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = true;
      }

      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 미완료 차량 1건 AGREE(99%)까지 단건 안전 실행';
      }
    } else if (isEnergyTransportCommercial) {
      if (btnOpenBindSlots) {
        btnOpenBindSlots.style.display = 'none';
        btnOpenBindSlots.classList.add('hidden');
      }
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';

      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) {
        btnSyncKstat.style.display = 'inline-flex';
        btnSyncKstat.innerHTML = '<i class="fa-solid fa-link"></i> 🔗 GIFT CAPI 설문 URL 바인딩';
        let btnExportAns = document.getElementById('btn-export-globalri-answers-top');
        const xlsxUrl = `/api/campaigns/${encodeURIComponent(camp.id)}/export-answers-xlsx`;
        if (!btnExportAns && btnSyncKstat.parentElement) {
          btnExportAns = document.createElement('a');
          btnExportAns.id = 'btn-export-globalri-answers-top';
          btnExportAns.className = 'btn-pill btn-pill-primary font-bold';
          btnExportAns.style.textDecoration = 'none';
          btnSyncKstat.parentElement.insertBefore(btnExportAns, btnSyncKstat.nextSibling);
        }
        if (btnExportAns) {
          btnExportAns.href = xlsxUrl;
          btnExportAns.removeAttribute('target');
          btnExportAns.innerHTML = '<i class="fa-solid fa-file-excel"></i> 23건 배정·현황 Excel 다운로드';
          btnExportAns.title = '2026년 에너지총조사 수송부문(영업용 개인택시·화물 23건) 배정표 및 진행 현황을 Excel로 다운로드합니다';
          btnExportAns.style.display = 'inline-flex';
        }
      }

      const kstatPill = document.getElementById('badge-kstat-account-pill');
      if (kstatPill) {
        const qList = camp.quotaDatabase || [];
        const boundCnt = qList.filter(q => Boolean(q.capiResid || q.slotUrl || q.surveyUrl)).length;
        const wait99Cnt = qList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
        const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || String(q.status || '').includes('완료(100%)')).length;
        kstatPill.innerHTML = `<i class="fa-solid fa-taxi text-primary-color"></i> <span>면접원: <strong>${escapeHtml(camp.loginId || 'A105')} ${escapeHtml(camp.surveyorName || '김정례')}</strong> · 목표 <strong>${qList.length || 23}건</strong> (바인딩 ${boundCnt} · 99%대기 ${wait99Cnt} · 완료 ${doneCnt})</span>`;
      }

      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) {
        titleBatch.textContent = '2026년 에너지총조사 수송부문(영업용 택시·화물) [지역·업종] 구분자별 안전 배치 자동화 (Out.asp 직전 99% 대기)';
      }
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        descBatch.textContent = 'GIFT 포털([면접원] 로그인 ➔ pt-project ➔ [조사 새로 시작] ➔ [조사시작])에서 발급된 svybx.kr CAPI_... 설문 URL을 바인딩한 뒤, 상단 [구분자 카드](예: 서울 · 개인택시운송업 등)로 선택해 안전하게 실행합니다. Out.asp 직전 마지막 문항(택시 E7 / 화물 E5)까지 입력 후 99% 안전 대기합니다.';
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = 'Out.asp 진입 직전 마지막 문항(택시 svyF017 / 화물 svyF015) 저장 후 99% 안전 대기 [최종 완료 제출 안 함 · 필수 고정]';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = true;
      }

      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 바인딩된 미완료 1건 Out.asp 직전(99%)까지 단건 안전 실행';
      }
    } else if (isNuacPeaceInterview) {
      if (btnOpenBindSlots) {
        btnOpenBindSlots.style.display = 'none';
        btnOpenBindSlots.classList.add('hidden');
      }
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';

      const qList = camp.quotaDatabase || [];
      const doneCnt = qList.filter(q => q.surveyCompleted || q.quotaStatus === 'completed' || /100%/.test(String(q.status || ''))).length;
      const gsheetUrl = String(camp.googleSheetUrl || '').trim();

      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) {
        let btnExportAns = document.getElementById('btn-export-globalri-answers-top');
        if (gsheetUrl) {
          btnSyncKstat.style.display = 'inline-flex';
          btnSyncKstat.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i> 구글 시트 원문 실시간 동기화';
          if (!btnExportAns && btnSyncKstat.parentElement) {
            btnExportAns = document.createElement('a');
            btnExportAns.id = 'btn-export-globalri-answers-top';
            btnExportAns.className = 'btn-pill btn-pill-primary font-bold';
            btnExportAns.style.textDecoration = 'none';
            btnSyncKstat.parentElement.insertBefore(btnExportAns, btnSyncKstat.nextSibling);
          }
          if (btnExportAns) {
            btnExportAns.href = gsheetUrl;
            btnExportAns.target = '_blank';
            btnExportAns.rel = 'noopener noreferrer';
            btnExportAns.innerHTML = `<i class="fa-solid fa-table"></i> ${qList.length}건 원문 구글 시트 열기`;
            btnExportAns.title = '원문 구글 시트(예상답변 탭)를 엽니다';
            btnExportAns.style.display = 'inline-flex';
          }
        } else {
          btnSyncKstat.style.display = 'none';
          if (btnExportAns) btnExportAns.style.display = 'none';
        }
      }

      const kstatPill = document.getElementById('badge-kstat-account-pill');
      if (kstatPill) {
        kstatPill.innerHTML = `<i class="fa-brands fa-google text-primary-color"></i> <span>자문위원: <strong>서울 강북구 · 변현주</strong> · 전체 <strong>${qList.length}건</strong> (제출완료 ${doneCnt} · 잔여 ${Math.max(0, qList.length - doneCnt)})</span>`;
      }

      const pol = camp.nuacPeacePolicy || camp.surveyBlueprintPolicy || camp.masterBaseline?.policy || {};
      const gapMin = Math.max(0, Number(pol.interSurveyDelayMinSec ?? 1));
      const gapMax = Math.max(gapMin, Number(pol.interSurveyDelayMaxSec ?? 2));
      const isDryRun = Boolean(pol.stopBeforeComplete);
      const consentVal = pol.privacyConsent || '예';

      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) {
        titleBatch.textContent = '평화통일 100만 국민인터뷰 (Google Forms) [구분자별] 자동 제출 배치';
      }
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        descBatch.textContent = `상단 구분자(연령대×성별 · 20건/10건 단위 분할 · 연령대별 · 성별)로 나누어 설문 원문 ${qList.length}건을 Google Forms에 순차 자동 입력합니다. 개인정보 동의 "${consentVal}", 건당 대기시간 ${gapMin}~${gapMax}초, 자문위원(${pol.advisorRegion || '서울'} ${pol.advisorCouncil || '강북구'} ${pol.advisorName || '변현주'}) 자동 기입을 지원합니다.`;
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = '제출 직전 검증 대기 (Dry-Run · 체크 시 "제출" 미클릭 / 해제 시 100% 실제 제출)';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = isDryRun;
      }

      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = isDryRun
          ? '<i class="fa-solid fa-flask"></i> 미완료 1건 제출 직전(Dry-Run) 단건 검증'
          : '<i class="fa-solid fa-bolt"></i> 미완료 1건 단건 자동 입력 (100% 제출)';
      }
    } else if (isDigitalLiteracy6699) {
      if (btnOpenBindSlots) {
        btnOpenBindSlots.style.display = 'none';
        btnOpenBindSlots.classList.add('hidden');
      }
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';

      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) {
        btnSyncKstat.style.display = 'inline-flex';
        btnSyncKstat.innerHTML = '<i class="fa-solid fa-arrows-rotate"></i> 0201·0501 포털 실시간 현황 동기화';
        let btnExportAns = document.getElementById('btn-export-globalri-answers-top');
        const gsheetUrl = camp.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1ksmxxuIlNGmBh90i5_agX5N1xOWOzFR40dEidWiuthM/edit';
        if (!btnExportAns && btnSyncKstat.parentElement) {
          btnExportAns = document.createElement('a');
          btnExportAns.id = 'btn-export-globalri-answers-top';
          btnExportAns.className = 'btn-pill btn-pill-primary font-bold';
          btnExportAns.style.textDecoration = 'none';
          btnSyncKstat.parentElement.insertBefore(btnExportAns, btnSyncKstat.nextSibling);
        }
        if (btnExportAns) {
          btnExportAns.href = gsheetUrl;
          btnExportAns.target = '_blank';
          btnExportAns.rel = 'noopener noreferrer';
          btnExportAns.innerHTML = '<i class="fa-solid fa-table"></i> 40명 응답설계 구글 시트 열기';
          btnExportAns.title = '제2차 성인디지털문해능력조사(SNUM=6699) 40명 응답설계표 구글 시트를 엽니다';
          btnExportAns.style.display = 'inline-flex';
        }
      }

      const qList = camp.quotaDatabase || [];
      const waitCnt = qList.filter(q => q.quotaStatus === 'pilot_done' || /완료직전|QQ/.test(String(q.status || ''))).length;
      const doneCnt = qList.filter(q => q.surveyCompleted || q.quotaStatus === 'completed' || /완료\(100%\)|완료\(포털\)/.test(String(q.status || ''))).length;
      const kstatPill = document.getElementById('badge-kstat-account-pill');
      if (kstatPill) {
        kstatPill.innerHTML = `<i class="fa-solid fa-tablet-screen-button text-primary-color"></i> <span>집계구: <strong>0201 작전1동(20명) · 0501 구월1동(20명)</strong> · 전체 <strong>${qList.length}명</strong> (QQ대기 ${waitCnt} · 완료 ${doneCnt})</span>`;
      }

      const pol = camp.digitalLiteracyPolicy || camp.masterBaseline?.policy || {};
      const durMinM = Math.max(1, Math.round(Number(pol.targetDurationMinSec ?? 420) / 60));
      const durMaxM = Math.max(durMinM, Math.round(Number(pol.targetDurationMaxSec ?? 600) / 60));
      const gapMin = Math.max(0, Number(pol.interSurveyDelayMinSec ?? 12));
      const gapMax = Math.max(gapMin, Number(pol.interSurveyDelayMaxSec ?? 25));
      const isSafeWait = pol.stopBeforeComplete !== false;

      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) {
        titleBatch.textContent = '2026년 제2차 성인디지털문해능력 예비조사(SNUM=6699) [구분자별] Playwright 자동 배치';
      }
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        descBatch.textContent = `상단 구분자(집계구별 · 연령대별 · 실습수행별 · 가구별)로 선택해 Playwright 백그라운드 자동화를 실행합니다. 1명당 약 ${durMinM}~${durMaxM}분 인간형 자연 페이싱, 연령대별 오답률(B1~B35) 및 앱 실습 선택 수행/스킵(B36~B40), 다음 설문 전 ${gapMin}~${gapMax}초 랜덤 대기, QQ(99%) 완료 직전 안전 대기(또는 100% 제출)를 지원합니다.`;
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = 'QQ(ZOOM 인지면접 의향) 화면에서 완료 직전 99% 안전 대기 [체크 해제 시 100% 최종 제출 완료]';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = isSafeWait;
      }

      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = `<i class="fa-solid fa-flask"></i> 미완료 1명 ${isSafeWait ? 'QQ(99% 완료직전)' : '100% 제출'}까지 단건 실행`;
      }
    } else if (isMetrixDisability) {
      if (btnOpenBindSlots) {
        btnOpenBindSlots.style.display = 'none';
        btnOpenBindSlots.classList.add('hidden');
      }
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';

      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) {
        btnSyncKstat.style.display = 'none';
        let btnExportAns = document.getElementById('btn-export-globalri-answers-top');
        const gsheetUrl = camp.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Yn6o4EDXNiPTGvBDJ9nh5X6t7Qm3U9F36vza-sgaRPI/edit';
        if (!btnExportAns && btnSyncKstat.parentElement) {
          btnExportAns = document.createElement('a');
          btnExportAns.id = 'btn-export-globalri-answers-top';
          btnExportAns.className = 'btn-pill btn-pill-primary font-bold';
          btnExportAns.style.textDecoration = 'none';
          btnSyncKstat.parentElement.insertBefore(btnExportAns, btnSyncKstat.nextSibling);
        }
        if (btnExportAns) {
          btnExportAns.href = gsheetUrl;
          btnExportAns.target = '_blank';
          btnExportAns.rel = 'noopener noreferrer';
          btnExportAns.innerHTML = '<i class="fa-solid fa-table"></i> 장애인 재난안전 44부 구글 시트 열기';
          btnExportAns.title = '2026년 장애인 재난안전 실태조사(강영미 22부·김정례 22부) 분석 및 쿼터 구글 시트를 엽니다';
          btnExportAns.style.display = 'inline-flex';
        }
      }

      const qList = camp.quotaDatabase || [];
      const waitCnt = qList.filter(q => q.quotaStatus === 'pilot_done' || /완료직전|DDQ/.test(String(q.status || ''))).length;
      const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || /완료\(100%\)/.test(String(q.status || ''))).length;
      const kstatPill = document.getElementById('badge-kstat-account-pill');
      if (kstatPill) {
        kstatPill.innerHTML = `<i class="fa-solid fa-wheelchair text-primary-color"></i> <span>면접원: <strong>강영미 22 · 김정례 22 (센터 4)</strong> · 전체 <strong>${qList.length}부</strong> (DDQ대기 ${waitCnt} · 완료 ${doneCnt})</span>`;
      }

      const pol = camp.disabilityPolicy || camp.masterBaseline?.policy || {};
      const durMin = Math.max(60, Number(pol.targetDurationMinSec) || 135);
      const durMax = Math.max(durMin, Number(pol.targetDurationMaxSec) || 175);
      const gapMin = Math.max(0, Number(pol.interSurveyDelayMinSec ?? 15));
      const gapMax = Math.max(gapMin, Number(pol.interSurveyDelayMaxSec ?? 35));
      const isSafeWait = pol.stopBeforeComplete !== false;

      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) {
        titleBatch.textContent = '2026년 장애인 재난안전 실태조사(SNUM=666) [구분자별] Playwright 자동 배치';
      }
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        descBatch.textContent = `상단 구분자(조사원별 · 장애대분류 · 출처유형 · 중증도/대리여부)로 선택해 Playwright 백그라운드 자동화를 실행합니다. 건당 ${durMin}~${durMax}초 자연 페이싱, 다음 설문 전 ${gapMin}~${gapMax}초 랜덤 대기, DDQ 완료 직전 안전 대기(또는 100% 제출)를 지원합니다.`;
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = 'DDQ(면접원 최종확인) 화면에서 완료 직전 안전 대기 [체크 해제 시 100% 최종 제출 완료]';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = isSafeWait;
      }

      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = `<i class="fa-solid fa-flask"></i> 미완료 1건 ${isSafeWait ? 'DDQ(완료직전)' : '100% 제출'}까지 단건 실행`;
      }
    } else if (isPublicLangVulnerable) {
      if (btnOpenBindSlots) {
        btnOpenBindSlots.style.display = 'none';
        btnOpenBindSlots.classList.add('hidden');
      }
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'none';
      if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.style.display = 'none';
      if (btnEnrichCampaign) btnEnrichCampaign.style.display = 'none';

      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) {
        btnSyncKstat.style.display = 'inline-flex';
        btnSyncKstat.innerHTML = `<i class="fa-solid fa-arrows-rotate"></i> 포털(${escapeHtml(camp.loginId || '6211')}) 실시간 현황 동기화`;
        let btnExportAns = document.getElementById('btn-export-globalri-answers-top');
        const gsheetUrl = camp.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Y8e1eg1gRUEPNWOW8LT-riLexS-lpLs21kaZ8jZxp9g/edit';
        if (!btnExportAns && btnSyncKstat.parentElement) {
          btnExportAns = document.createElement('a');
          btnExportAns.id = 'btn-export-globalri-answers-top';
          btnExportAns.className = 'btn-pill btn-pill-primary font-bold';
          btnExportAns.style.textDecoration = 'none';
          btnSyncKstat.parentElement.insertBefore(btnExportAns, btnSyncKstat.nextSibling);
        }
        if (btnExportAns) {
          btnExportAns.href = gsheetUrl;
          btnExportAns.target = '_blank';
          btnExportAns.rel = 'noopener noreferrer';
          btnExportAns.innerHTML = '<i class="fa-solid fa-table"></i> 6211·5131 쿼터 구글 시트 열기';
          btnExportAns.title = '취약계층 공공언어 이해도 조사(6211·5131 62부) 분석 및 쿼터 구글 시트를 엽니다';
          btnExportAns.style.display = 'inline-flex';
        }
      }

      const qList = camp.quotaDatabase || [];
      const waitCnt = qList.filter(q => q.quotaStatus === 'pilot_done' || /완료직전|025/.test(String(q.status || ''))).length;
      const doneCnt = qList.filter(q => q.quotaStatus === 'completed' || /완료\(c\)|완료\(100%\)/.test(String(q.status || ''))).length;
      const kstatPill = document.getElementById('badge-kstat-account-pill');
      if (kstatPill) {
        kstatPill.innerHTML = `<i class="fa-solid fa-language text-primary-color"></i> <span>면접원: <strong>${escapeHtml(camp.loginId || '6211')} (${escapeHtml(camp.surveyorName || '')})</strong> · 전체 <strong>${qList.length}건</strong> (완료직전대기 ${waitCnt} · 완료 ${doneCnt})</span>`;
      }

      const pol = camp.publicLangPolicy || camp.masterBaseline?.policy || {};
      const durMin = Math.max(1, Math.round((Number(pol.targetDurationMinSec) || 110) / 60));
      const durMax = Math.max(durMin, Math.round((Number(pol.targetDurationMaxSec) || 135) / 60));
      const gapMin = Math.max(0, Number(pol.interSurveyDelayMinSec ?? 0));
      const gapMax = Math.max(gapMin, Number(pol.interSurveyDelayMaxSec ?? 0));
      const isSafeWait = pol.stopBeforeComplete === true;

      const titleBatch = document.getElementById('title-batch-automation');
      if (titleBatch) {
        titleBatch.textContent = isSafeWait
          ? '취약계층 공공언어 이해도 조사 [인천 서구 SQ1=2] 안전 배치 자동화 (svyG025.asp 완료 직전 대기)'
          : '취약계층 공공언어 이해도 조사 [인천 서구 SQ1=2] 즉시 완료 배치 자동화 (2분/건 · 간격 0초 · 바로 완료)';
      }
      const descBatch = document.getElementById('desc-batch-automation');
      if (descBatch) {
        const gapDesc = gapMax > 0 ? `${gapMin}~${gapMax}초 랜덤 대기 후` : '대기 텀 없이 즉시';
        descBatch.textContent = `상단 구분자(고령층 · 등록장애인 · 이주민) 단위로 선택해 배치 실행합니다. 건당 약 ${durMin === durMax ? `${durMin}` : `${durMin}~${durMax}`}분(${Number(pol.targetDurationMinSec) || 110}~${Number(pol.targetDurationMaxSec) || 135}초) 페이싱, 연령×학력×취약계층 이해도 및 Q5 50단어 5티어 어휘 난이도 배분을 적용하며, 다음 설문은 ${gapDesc} 이어서 진행합니다.`;
      }
      const safetyGuardToggle = document.querySelector('.safety-guard-toggle span');
      if (safetyGuardToggle) {
        safetyGuardToggle.textContent = 'svyG025.asp (100%) 완료 직전 안전 대기 (해제 시 바로 최종 제출 100% 완료)';
      }
      if (checkSafetyGuard) {
        checkSafetyGuard.checked = isSafeWait;
      }

      if (btnPilot) {
        btnPilot.classList.remove('d-none');
        btnPilot.className = 'btn-action-secondary font-bold';
        btnPilot.style.display = 'inline-flex';
        btnPilot.innerHTML = isSafeWait
          ? '<i class="fa-solid fa-flask"></i> 미완료 1건 svyG025(완료직전)까지 단건 안전 실행'
          : '<i class="fa-solid fa-bolt"></i> 미완료 1건 단건 실행 (2분 · 바로 100% 완료)';
      }
    } else {
      if (btnOpenBindSlots) {
        btnOpenBindSlots.classList.remove('hidden');
        btnOpenBindSlots.style.display = 'inline-flex';
      }
      if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.style.display = 'inline-flex';
      if (btnOpenCampaignAddMerchant) {
        btnOpenCampaignAddMerchant.style.display = isAssoc ? 'none' : 'inline-flex';
      }
      const btnSyncKstat = document.getElementById('btn-sync-kstat-status');
      if (btnSyncKstat) btnSyncKstat.style.display = 'inline-flex';
      if (btnEnrichCampaign) {
        btnEnrichCampaign.style.display = isAssoc ? 'none' : 'inline-flex';
      }
    }

    // 쿼터 DB 테이블 렌더링
    renderQuotaTable(camp.quotaDatabase || []);

    // 설문 URL 및 기본 정보 바인딩
    if (camp.guidelineConfig) {
      const firstSlotUrl = camp.quotaDatabase?.[0]?.slotUrl;
      if (inputSurveyUrl) inputSurveyUrl.value = camp.guidelineConfig.surveyUrl || firstSlotUrl || '';
      if (inputSurveyTopic) inputSurveyTopic.value = camp.guidelineConfig.topic || '';
      if (selectSurveyEngine) selectSurveyEngine.value = isAssoc ? 'kstat_assoc' : (camp.guidelineConfig.engine || 'kstat_tapi');
    }

    // 버튼 상태 머신 갱신 (1번 검증 완료 및 배치 완료 제어)
    updateButtonStates();
    if (!isNuacPeaceInterview && !isDigitalLiteracy6699 && !isMetrixDisability && !isPublicLangVulnerable && !isEnergyTransportCommercial && !isEnergyTransportPrivate && !isGallupAgriwork && !isRelimForestry && !isKmacKbpi && !isAssoc && !isHrcEnergy && !isGlobalriLiteracy && !isGallupReturnFarm && !isMetrixSeoul && !isMetrix) updateGroupStatsUI();
  }

  let checkedAgriworkSeqs = new Set();
  let agriworkSelectionInitialized = false;
  let checkedGallupSeqs = new Set();
  let gallupSelectionInitialized = false;
  let checkedGlobalriSeqs = new Set();
  let globalriSelectionInitialized = false;
  let checkedHrcSeqs = new Set();
  let selectedHrcMainUses = new Set();
  let hrcSelectionInitialized = false;
  let checkedSeoulSeqs = new Set();
  let seoulSelectionInitialized = false;
  let checkedMetrixSeqs = new Set();
  let metrixSelectionInitialized = false;
  let checkedKbpiSeqs = new Set();
  let checkedRelimSeqs = new Set();
  let checkedEtpSeqs = new Set();
  let checkedEtcSeqs = new Set();
  let checkedDaanalSeqs = new Set();
  let checkedPublicLangSeqs = new Set();
  let checkedDisabilitySeqs = new Set();
  let checkedLit6699Seqs = new Set();
  let checkedNuacSeqs = new Set();
  let checkedUniversalSeqs = new Set();
  let selectedUniversalSegments = new Set();
  let activeSegmentAxisId = '';
  let kbpiPolicyState = {};
  let relimPolicyState = {};
  let etpPolicyState = {};
  let etcPolicyState = {};
  let daanalPolicyState = {};
  let publicLangPolicyState = {};
  let disabilityPolicyState = {};
  let digitalLiteracyPolicyState = {};
  let nuacPeacePolicyState = {};

  function getActiveCheckedSeqSet(surveyType = '') {
    if (surveyType === 'nuac_peace_interview') return checkedNuacSeqs;
    if (surveyType === 'digital_literacy_6699') return checkedLit6699Seqs;
    if (surveyType === 'metrix_disability') return checkedDisabilitySeqs;
    if (surveyType === 'public_lang_vulnerable') return checkedPublicLangSeqs;
    if (surveyType === 'daanal_unfair_trade') return checkedDaanalSeqs;
    if (surveyType === 'energy_transport_commercial') return checkedEtcSeqs;
    if (surveyType === 'energy_transport_private') return checkedEtpSeqs;
    if (surveyType === 'gallup_agriwork') return checkedAgriworkSeqs;
    if (surveyType === 'relim_forestry') return checkedRelimSeqs;
    if (surveyType === 'kmac_kbpi') return checkedKbpiSeqs;
    if (surveyType === 'metrix_panel') return checkedMetrixSeqs;
    if (surveyType === 'metrix_seoul_panel') return checkedSeoulSeqs;
    if (surveyType === 'gallup_return_farm') return checkedGallupSeqs;
    if (surveyType === 'globalri_literacy') return checkedGlobalriSeqs;
    if (surveyType === 'hrc_energy') return checkedHrcSeqs;
    return checkedUniversalSeqs;
  }

  async function runSingleNuacPeaceQuota(targetSeq) {
    if (!targetSeq || !currentCampaign) return;
    const targetItem = (currentCampaign.quotaDatabase || []).find(b => Number(b.index || b.seq) === Number(targetSeq));
    if (!targetItem) return;
    try {
      setRunningState(true);
      openMonitorDrawer();
      resetTimelineChips();
      const sg = nuacPeacePolicyState?.stopBeforeComplete !== undefined
        ? Boolean(nuacPeacePolicyState.stopBeforeComplete)
        : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : false);
      appendLog('info', `🎯 [평화통일 국민인터뷰 단건 실행] #${targetSeq} (${targetItem.region || '서울'}·${targetItem.ageGroup || ''}·${targetItem.gender || ''}) Google Forms 자동 입력을 ${sg ? 'Dry-Run 제출직전 대기' : '100% 최종 제출'} 모드로 시작합니다...`);
      await saveBaseline(false);
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/pilot-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quotaIndex: targetSeq,
          safetyGuard: sg,
          policy: { ...(currentCampaign?.nuacPeacePolicy || {}), ...(nuacPeacePolicyState || {}), stopBeforeComplete: sg }
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '단건 실행 시작 실패');
      appendLog('success', data.message);
    } catch (err) {
      appendLog('error', `평화통일 국민인터뷰 단건 실행 실패: ${err.message}`);
      setRunningState(false);
      alert(`평화통일 국민인터뷰 단건 실행 실패:\n${err.message}`);
    }
  }

  async function syncNuacPeaceSheetFromUi(btnEl = null) {
    if (!currentCampaign?.id) return;
    const prevHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 구글 시트 동기화 중...';
    }
    try {
      appendLog('info', '🔄 [평화통일 국민인터뷰 시트 동기화] 구글 시트 원문 최신 데이터를 조회합니다...');
      const res = await fetch(`/api/campaigns/${encodeURIComponent(currentCampaign.id)}/sync-nuac-peace`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || '시트 동기화 실패');
      const msg = `구글 시트 동기화 완료: 총 ${data.totalCount}건 (제출완료 ${data.completedCount}건 보존 · 자문위원 ${data.advisorMeta?.region || '서울'} ${data.advisorMeta?.council || '강북구'} ${data.advisorMeta?.name || '변현주'})`;
      appendLog('success', `✅ ${msg}`);
      showToast(msg, 'success');
      await loadCampaign();
      await loadBlueprint();
    } catch (err) {
      appendLog('error', `구글 시트 동기화 오류: ${err.message}`);
      showToast('구글 시트 동기화 오류: ' + err.message, 'error');
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.innerHTML = prevHtml || '<i class="fa-solid fa-rotate"></i> 시트 원문 동기화';
      }
    }
  }

  async function syncGallupAgriworkPortal() {
    if (!currentCampaign?.id) return;
    try {
      appendLog('info', '🔄 [농업고용인력 포털 실시간 동기화] 안재은(40878) · 김미경(47837) · 이설이(2283) · 손순천(47736) · 한상희(25621) 포털(agriwork.gallup.co.kr/survey/main.asp) 완료 현황을 조회합니다...');
      const res = await fetch(`/api/campaigns/${encodeURIComponent(currentCampaign.id)}/sync-gallup-agriwork`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || '포털 동기화 실패');
      appendLog('success', `✅ [농업고용인력 포털 동기화] ${data.message}`);
      showToast(data.message, 'success');
      await loadCampaign();
      await loadBlueprint();
    } catch (err) {
      appendLog('error', `농업고용인력 포털 동기화 오류: ${err.message}`);
      showToast('포털 동기화 오류: ' + err.message, 'error');
    }
  }

  async function syncRelimForestrySheet() {
    if (!currentCampaign?.id) return;
    try {
      appendLog('info', '🔄 [산림·정원산업조사 동기화] 컨택시스템(mlist.asp) 실시간 현황 조회 및 구글 시트("선정명단") J~AN열 동기화 중...');
      const res = await fetch(`/api/campaigns/${encodeURIComponent(currentCampaign.id)}/sync-relim-forestry`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ checkLive: true, syncSheet: true })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || '동기화 실패');
      appendLog('success', `✅ ${data.message}`);
      showToast(data.message, 'success');
      await loadCampaign();
    } catch (err) {
      appendLog('error', `산림산업조사 동기화 오류: ${err.message}`);
      showToast('동기화 오류: ' + err.message, 'error');
    }
  }

  async function syncEnergyTransportPortal() {
    if (!currentCampaign?.id) return;
    try {
      appendLog('info', `🔄 [에너지총조사 수송(자가용) 동기화] Contact 포털(g-smartdata.co.kr/?SNUM=6470 · 면접원 ${currentCampaign.loginId || 'A105'}) 실시간 슬롯 현황 조회 중...`);
      const res = await fetch(`/api/campaigns/${encodeURIComponent(currentCampaign.id)}/sync-energy-transport-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          loginId: currentCampaign.loginId || 'A105',
          loginPw: currentCampaign.loginPw || 'A105'
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Contact 포털 동기화 실패');
      appendLog('success', `✅ ${data.message}`);
      showToast(data.message, 'success');
      await loadCampaign();
      await loadBlueprint();
    } catch (err) {
      appendLog('error', `에너지총조사 수송 동기화 오류: ${err.message}`);
      showToast('Contact 포털 동기화 오류: ' + err.message, 'error');
    }
  }

  async function runSingleEnergyTransportQuota(targetSeq) {
    if (!targetSeq || !currentCampaign) return;
    const targetItem = (currentCampaign.quotaDatabase || []).find(b => Number(b.index || b.seq) === Number(targetSeq));
    if (!targetItem) return;
    try {
      setRunningState(true);
      openMonitorDrawer();
      resetTimelineChips();
      appendLog('info', `🎯 [에너지총조사 수송(자가용) 단건 99% 실행] #${targetSeq} "[${targetItem.region}] ${targetItem.cellLabel}" (${targetItem.vehicleBrand} ${targetItem.vehicleModel} · 응답자 ${targetItem.respondentName}) RE_1~I04 서버 저장 및 AGREE(99%) 안전 대기를 시작합니다...`);
      await saveBaseline(false);
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/pilot-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quotaIndex: targetSeq,
          safetyGuard: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '단건 검증 시작 실패');
      appendLog('success', data.message);
    } catch (err) {
      appendLog('error', `에너지총조사 수송 단건 실행 실패: ${err.message}`);
      setRunningState(false);
      alert(`에너지총조사 수송 단건 실행 실패:\n${err.message}`);
    }
  }

  async function syncDaanalStatus() {
    if (!currentCampaign?.id) return;
    try {
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/sync-daanal-status`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || '동기화 실패');
      appendLog('info', `📊 [Daanal 현황] ${data.message}`);
      showToast(data.message, 'success');
    } catch (err) {
      appendLog('error', `Daanal 실시간 현황 조회 실패: ${err.message}`);
      showToast('Daanal 조회 오류: ' + err.message, 'error');
    }
  }

  async function runSingleDaanalQuota(targetSeq) {
    if (!targetSeq || !currentCampaign) return;
    const targetItem = (currentCampaign.quotaDatabase || []).find(b => Number(b.index || b.seq) === Number(targetSeq));
    if (!targetItem) return;
    try {
      setRunningState(true);
      openMonitorDrawer();
      resetTimelineChips();
      const sg = checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : false;
      appendLog('info', `🎯 [불공정거래 단건 실행] #${targetSeq} "${targetItem.companyName}" (${targetItem.daanalList1Label} · ${targetItem.emdLocation}) 실행 시작...`);
      await saveBaseline(false);
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/pilot-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quotaIndex: targetSeq,
          safetyGuard: sg
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '단건 실행 시작 실패');
      appendLog('success', data.message);
    } catch (err) {
      appendLog('error', `불공정거래 단건 실행 실패: ${err.message}`);
      setRunningState(false);
      alert(`불공정거래 단건 실행 실패:\n${err.message}`);
    }
  }

  async function runSinglePublicLangQuota(targetSeq) {
    if (!targetSeq || !currentCampaign) return;
    const targetItem = (currentCampaign.quotaDatabase || []).find(b => Number(b.index || b.seq) === Number(targetSeq));
    if (!targetItem) return;
    try {
      setRunningState(true);
      openMonitorDrawer();
      resetTimelineChips();
      const sg = publicLangPolicyState?.stopBeforeComplete !== undefined
        ? Boolean(publicLangPolicyState.stopBeforeComplete)
        : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true);
      appendLog('info', `🎯 [공공언어 단건 실행] #${targetSeq} "${targetItem.respondentName}" (${targetItem.segmentGroup} · ${targetItem.sigungu} · ${targetItem.phone}) 실행 시작...`);
      await saveBaseline(false);
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/pilot-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quotaIndex: targetSeq,
          safetyGuard: sg
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '단건 실행 시작 실패');
      appendLog('success', data.message);
    } catch (err) {
      appendLog('error', `공공언어 단건 실행 실패: ${err.message}`);
      setRunningState(false);
      alert(`공공언어 단건 실행 실패:\n${err.message}`);
    }
  }

  async function runSingleDisabilityQuota(targetSeq) {
    if (!targetSeq || !currentCampaign) return;
    const targetItem = (currentCampaign.quotaDatabase || []).find(b => Number(b.index || b.seq) === Number(targetSeq));
    if (!targetItem) return;
    try {
      setRunningState(true);
      openMonitorDrawer();
      resetTimelineChips();
      const sg = disabilityPolicyState?.stopBeforeComplete !== undefined
        ? Boolean(disabilityPolicyState.stopBeforeComplete)
        : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true);
      appendLog('info', `🎯 [장애인 재난안전 단건 실행] [${targetItem.code || `#${targetSeq}`}] "${targetItem.name || targetItem.respondentName}" (UID=${targetItem.uid} · ${targetItem.disabilityGroup}/${targetItem.severity} · ${targetItem.phone}) ${sg ? 'DDQ 완료직전 안전대기' : '100% 완료제출'} 시작...`);
      await saveBaseline(false);
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/pilot-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quotaIndex: targetSeq,
          safetyGuard: sg
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '단건 실행 시작 실패');
      appendLog('success', data.message);
    } catch (err) {
      appendLog('error', `장애인 재난안전 단건 실행 실패: ${err.message}`);
      setRunningState(false);
      alert(`장애인 재난안전 단건 실행 실패:\n${err.message}`);
    }
  }

  async function runSingleDigitalLiteracy6699Quota(targetSeq) {
    if (!targetSeq || !currentCampaign) return;
    const targetItem = (currentCampaign.quotaDatabase || []).find(b => Number(b.index || b.seq) === Number(targetSeq));
    if (!targetItem) return;
    try {
      setRunningState(true);
      openMonitorDrawer();
      resetTimelineChips();
      const sg = digitalLiteracyPolicyState?.stopBeforeComplete !== undefined
        ? Boolean(digitalLiteracyPolicyState.stopBeforeComplete)
        : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true);
      appendLog('info', `🎯 [성인디지털문해능력 SNUM=6699 단건 실행] #${targetSeq} "${targetItem.name || '응답자'}" (${targetItem.hhid || ''} #${targetItem.memberNo || ''} · ${targetItem.ageGroup || ''} · 오답 ${targetItem.wrongRate ?? 0}%) ${sg ? 'QQ 99% 완료직전 안전대기' : '100% 최종제출'} 시작...`);
      await saveBaseline(false);
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/pilot-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quotaIndex: targetSeq,
          safetyGuard: sg,
          policy: { ...(currentCampaign?.digitalLiteracyPolicy || {}), ...(digitalLiteracyPolicyState || {}), stopBeforeComplete: sg }
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '단건 실행 시작 실패');
      appendLog('success', data.message);
    } catch (err) {
      appendLog('error', `성인디지털문해능력 단건 실행 실패: ${err.message}`);
      setRunningState(false);
      alert(`성인디지털문해능력 단건 실행 실패:\n${err.message}`);
    }
  }

  async function syncDigitalLiteracy6699PortalFromUi(btnEl = null) {
    if (!currentCampaign?.id) return;
    const prevHtml = btnEl ? btnEl.innerHTML : '';
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 0201·0501 포털 동기화 중...';
    }
    try {
      appendLog('info', '🔄 [SNUM=6699 포털 실시간 동기화] g-smartdata(0201 작전1동 · 0501 구월1동) 가구원 완료·진행상태를 조회합니다...');
      const res = await fetch(`/api/campaigns/${encodeURIComponent(currentCampaign.id)}/sync-digital-literacy-6699`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' }
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || '포털 동기화 실패');
      appendLog('success', `✅ [SNUM=6699 포털 동기화] ${data.message}`);
      showToast(data.message, 'success');
      await loadCampaign();
      await loadBlueprint();
    } catch (err) {
      appendLog('error', `성인디지털문해능력 포털 동기화 오류: ${err.message}`);
      showToast('포털 동기화 오류: ' + err.message, 'error');
    } finally {
      if (btnEl) {
        btnEl.disabled = false;
        btnEl.innerHTML = prevHtml;
      }
    }
  }

  async function openBindCommercialCapiModal(targetSeq = null) {
    if (!currentCampaign?.id) return;
    const qDb = currentCampaign.quotaDatabase || [];
    const targetRow = targetSeq ? qDb.find(b => Number(b.index || b.seq) === Number(targetSeq)) : null;
    const modalTitle = targetRow
      ? `슬롯 #${targetSeq} [${targetRow.region} · ${targetRow.sectorLabel}] GIFT CAPI URL 바인딩`
      : 'GIFT CAPI 설문 URL 일괄 / 개별 바인딩';
    const modalMsg = targetRow
      ? `대상: #${targetSeq} ${targetRow.companyName} (${targetRow.respondentName} · ${targetRow.phone})\nGIFT 포털([조사 새로 시작] ➔ [조사시작])에서 열린 svybx.kr URL 또는 CAPI_... 코드를 붙여넣으세요:`
      : `1) GIFT 포털(gift.globalri.it/outsourcing-login · [면접원] 선택) 로그인 ➔ pt-project 이동\n2) [조사 새로 시작] ➔ 하단 그리드 [조사시작] 클릭 시 열리는 설문 URL(또는 CAPI_... 코드)을 한 줄에 하나씩 붙여넣으세요.\n3) 미바인딩 슬롯에 순서대로 자동 매칭되며, 특정 번호 지정 시 "#3 https://svybx.kr/..." 형태로 입력할 수 있습니다.`;
    const rawVal = await showPromptModal({
      title: modalTitle,
      message: modalMsg,
      placeholder: 'https://svybx.kr/sp7/S21756wrhm32/?pid=S21756wrhm32&grpid=list&resid=CAPI_e6PpaHmudGnuw&rtype=1',
      defaultValue: targetRow?.surveyUrl || targetRow?.slotUrl || '',
      confirmText: '바인딩 저장',
      cancelText: '취소',
      multiline: !targetRow
    });
    if (rawVal === null) return;
    const trimmed = String(rawVal || '').trim();
    if (!trimmed) {
      showToast('바인딩할 설문 URL 또는 CAPI_ 코드를 입력해 주세요.', 'warn');
      return;
    }

    const formattedInput = (targetRow && !/^#?\d{1,2}\s*[:=\-\s]/.test(trimmed))
      ? `#${targetSeq} ${trimmed}`
      : trimmed;

    try {
      const res = await fetch(`/api/campaigns/${encodeURIComponent(currentCampaign.id)}/bind-commercial-capi-urls`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rawInput: formattedInput,
          overwriteExisting: Boolean(targetRow)
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'CAPI URL 바인딩 실패');
      appendLog('success', `🔗 [GIFT CAPI 바인딩] ${data.message}`);
      showToast(data.message, 'success');
      await loadCampaign();
      await loadBlueprint();
    } catch (err) {
      appendLog('error', `GIFT CAPI 바인딩 오류: ${err.message}`);
      showToast('바인딩 실패: ' + err.message, 'error');
    }
  }

  async function runSingleEnergyTransportCommercialQuota(targetSeq) {
    if (!targetSeq || !currentCampaign) return;
    const targetItem = (currentCampaign.quotaDatabase || []).find(b => Number(b.index || b.seq) === Number(targetSeq));
    if (!targetItem) return;
    const targetUrl = targetItem.surveyUrl || targetItem.slotUrl || '';
    if (!targetUrl && !targetItem.capiResid) {
      await openBindCommercialCapiModal(targetSeq);
      return;
    }
    try {
      setRunningState(true);
      openMonitorDrawer();
      resetTimelineChips();
      appendLog('info', `🎯 [에너지총조사 수송(영업용) 단건 99% 실행] #${targetSeq} "[${targetItem.region}] ${targetItem.companyName}" (${targetItem.vehicleModelDesc} · ${targetItem.respondentName} · ${targetItem.capiResid || ''}) svyF001~마지막 문항 저장 및 Out.asp 직전(99%) 안전 대기를 시작합니다...`);
      await saveBaseline(false);
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/pilot-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surveyUrl: targetUrl,
          quotaIndex: targetSeq,
          safetyGuard: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '단건 검증 시작 실패');
      appendLog('success', data.message);
    } catch (err) {
      appendLog('error', `에너지총조사 수송(영업용) 단건 실행 실패: ${err.message}`);
      setRunningState(false);
      alert(`에너지총조사 수송(영업용) 단건 실행 실패:\n${err.message}`);
    }
  }

  async function syncHrcGoogleSheet() {
    if (!currentCampaign?.id) return;
    const isCawiDirect = !/^\d{6}$/.test(String(currentCampaign.loginId || '').trim()) ||
      (Array.isArray(currentCampaign.quotaDatabase) && currentCampaign.quotaDatabase.length > 0 && currentCampaign.quotaDatabase.every(q => Boolean(q?.participationCode)));

    let mode = 'db_only';
    if (!isCawiDirect) {
      mode = await showSelectModal({
        title: '구글 스프레드시트 ➔ DB 동기화 (에너지총조사)',
        message: '구글 시트(에너지총조사_건물_업체선정리스트)에서 수정한 이름·전화번호·가이드 및 신규 번호 확보 건을 불러옵니다.\n반영 범위를 선택해 주세요:',
        options: [
          {
            value: 'db_and_tapi',
            label: '(권장) 캠페인 DB 업데이트 + 변경된 이름·연락처를 TAPI(기본정보·완료건 응답자)에도 동시 반영'
          },
          {
            value: 'db_only',
            label: '캠페인 DB 및 쿼터 파일만 빠르게 업데이트 (한국리서치 TAPI 서버 미접속)'
          }
        ],
        confirmText: '동기화 실행',
        cancelText: '취소'
      });
      if (!mode) return;
    }

    const pushToTapi = mode === 'db_and_tapi';
    const topBtn = document.getElementById('btn-sync-hrc-gsheet-top');
    const barBtn = document.getElementById('btn-hrc-sync-gsheet');
    const prevTopHtml = topBtn ? topBtn.innerHTML : '';
    const prevBarHtml = barBtn ? barBtn.innerHTML : '';

    if (topBtn) {
      topBtn.disabled = true;
      topBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> ${pushToTapi ? '구글시트 ➔ DB·TAPI 반영 중...' : '구글시트 ➔ DB 반영 중...'}`;
    }
    if (barBtn) {
      barBtn.disabled = true;
      barBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 반영 중...';
    }

    try {
      appendLog('info', `🔄 [에너지총조사 구글시트➔DB 동기화] 조사원 ${currentCampaign.loginId || ''} 시트 최신 데이터 조회 중... (TAPI 서버 동시 반영: ${pushToTapi ? 'ON' : 'OFF'})`);
      const res = await fetch(`/api/campaigns/${encodeURIComponent(currentCampaign.id)}/sync-hrc-sheet`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pushToTapi })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || '구글 시트 동기화 실패');

      if (Array.isArray(data.changeDetails) && data.changeDetails.length > 0) {
        appendLog('success', `📝 [변경 내역] ${data.changeDetails.join(' / ')}`);
      }
      if (Array.isArray(data.duplicateWarnings) && data.duplicateWarnings.length > 0) {
        appendLog('warn', `⚠️ [중복 연락처 감지: ${data.duplicateWarnings.length}건] ${data.duplicateWarnings.map(d => `${d.phone} ➔ ${d.items.map(i => `${i.loginId}(${i.sectorLabel}) [${i.uid}] ${i.name}`).join(' ↔ ')}`).join(' | ')}`);
        showToast(data.message, 'warning');
      } else {
        appendLog('success', `✅ ${data.message}`);
        showToast(data.message, 'success');
      }
      hrcSelectionInitialized = false;
      checkedHrcSeqs.clear();
      await loadCampaign();
      await loadBlueprint();
    } catch (err) {
      appendLog('error', `[구글시트 동기화 오류] ${err.message}`);
      showToast('구글 시트 동기화 실패: ' + err.message, 'error');
    } finally {
      if (topBtn) {
        topBtn.disabled = false;
        topBtn.innerHTML = prevTopHtml || '<i class="fa-solid fa-file-excel text-success-color"></i> 구글시트 ➔ DB·TAPI 반영';
      }
      if (barBtn) {
        barBtn.disabled = false;
        barBtn.innerHTML = prevBarHtml || '<i class="fa-solid fa-arrows-rotate text-primary-color"></i> 시트➔DB 반영';
      }
    }
  }

  async function runSingleRelimQuota(targetSeq) {
    if (!targetSeq || !currentCampaign) return;
    const targetItem = (currentCampaign.quotaDatabase || []).find(b => Number(b.index || b.seq) === Number(targetSeq));
    if (!targetItem) return;
    try {
      setRunningState(true);
      openMonitorDrawer();
      resetTimelineChips();
      appendLog('info', `🎯 [산림·정원산업조사 단건 99% 실행] #${targetSeq} "${targetItem.companyName}" (resid=${targetItem.resid}, KSIC=${targetItem.ksicCode}, 산림비중=${targetItem.forestryRatioPct}%) svyI001~svyI058(DQ 99%) 안전 완주를 시작합니다...`);
      await saveBaseline(false);
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/pilot-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quotaIndex: targetSeq,
          safetyGuard: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '단건 검증 시작 실패');
      appendLog('success', data.message);
    } catch (err) {
      appendLog('error', `산림산업조사 단건 실행 실패: ${err.message}`);
      setRunningState(false);
      alert(`산림산업조사 단건 실행 실패:\n${err.message}`);
    }
  }

  function refreshUniversalStep3Panel(forceRunning = null) {
    const panelEl = document.getElementById('universal-step3-segment-panel');
    if (!panelEl) return;
    const db = currentCampaign?.quotaDatabase || [];
    const st = currentCampaign?.surveyType || '';
    if (!currentCampaign || db.length === 0 || st === 'hrc_energy') {
      panelEl.classList.add('d-none');
      panelEl.innerHTML = '';
      return;
    }
    const axes = resolveSurveySegmentAxes(st, db);
    if (axes.length > 0 && (!activeSegmentAxisId || !axes.some(a => a.id === activeSegmentAxisId))) {
      activeSegmentAxisId = axes[0].id;
    }
    const runningNow = (forceRunning !== null)
      ? Boolean(forceRunning)
      : Boolean(currentCampaign.status === 'running' || statusIndicator?.classList.contains('running'));
    const activeSet = getActiveCheckedSeqSet(st);

    renderUniversalStep3SegmentPanel({
      panelEl,
      db,
      surveyType: st,
      activeAxisId: activeSegmentAxisId,
      selectedSegments: selectedUniversalSegments,
      checkedSeqs: activeSet,
      isRunning: runningNow,
      onAxisChange: (nextAxisId) => {
        activeSegmentAxisId = nextAxisId;
        activeSet.clear();
        renderQuotaTable(currentCampaign?.quotaDatabase || []);
        updateButtonStates();
      },
      onSegmentsChange: () => {
        renderQuotaTable(currentCampaign?.quotaDatabase || []);
        updateButtonStates();
      },
      onDirectRunSegment: () => {
        renderQuotaTable(currentCampaign?.quotaDatabase || []);
        updateButtonStates();
        triggerBatchRun('selected');
      }
    });
  }

  function refreshKbpiGuideIfMounted() {
    if (currentCampaign?.surveyType !== 'kmac_kbpi') return;
    refreshKbpiBrandScanGuidePanel({
      quotaDatabase: currentCampaign.quotaDatabase || [],
      checkedKbpiSeqs,
      onScanBrands: (opts) => triggerKbpiBrandScan(opts),
      onBulkCategoryExp: (payload) => applyKbpiBulkCategoryExp(payload),
      onSyncFromSheet: (dir = 'pull') => syncKbpiSheet(dir),
      onPushToSheet: () => syncKbpiSheet('push')
    });
  }

  async function syncKbpiSheet(direction = 'pull') {
    if (!currentCampaign?.id) return;
    try {
      const actionLabel = direction === 'push'
        ? '진행상태·출제브랜드 및 [비중설정] 탭 내보내기'
        : (direction === 'apply_rate_sheet'
          ? '시트 [비중설정] 탭의 있다/없다 비중(%) 읽어 150명 시트·대시보드 일괄 반영'
          : '최신 배경변인 및 구입경험(구입브랜드명/없음) 설정 불러오기');
      appendLog('info', `🔄 [K-BPI 구글 시트 연동] ${actionLabel} 실행 중...`);
      const res = await fetch(`/api/campaigns/${encodeURIComponent(currentCampaign.id)}/sync-kbpi-sheet`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ direction })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || '구글 시트 동기화 실패');
      appendLog('success', `✅ ${data.message}`);
      showToast(data.message, 'success');
      await loadCampaign();
    } catch (err) {
      appendLog('error', `구글 시트 동기화 오류: ${err.message}`);
      showToast('구글 시트 동기화 오류: ' + err.message, 'error');
    }
  }

  async function toggleKbpiCategoryExp(seq, slot) {
    if (!currentCampaign?.id) return;
    try {
      const syncCb = document.getElementById('chk-kbpi-guide-sync-sheet');
      const syncSheet = syncCb ? Boolean(syncCb.checked) : false;
      const res = await fetch(`/api/campaigns/${encodeURIComponent(currentCampaign.id)}/kbpi-toggle-exp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ seq, slot, syncSheet })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || '구입경험 변경 실패');
      if (Array.isArray(data.quotaDatabase)) {
        currentCampaign.quotaDatabase = data.quotaDatabase;
        renderQuotaTable(currentCampaign.quotaDatabase);
        refreshKbpiGuideIfMounted();
      }
      showToast(`#${seq} ${data.categoryName || `품목${slot}`} ➔ '${data.purchaseExp}' 변경 완료`, 'info');
    } catch (err) {
      showToast('구입경험 전환 실패: ' + err.message, 'error');
    }
  }

  async function applyKbpiBulkCategoryExp(payload = {}) {
    if (!currentCampaign?.id) return;
    try {
      const res = await fetch(`/api/campaigns/${encodeURIComponent(currentCampaign.id)}/kbpi-bulk-category-exp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || '일괄 설정 변경 실패');
      if (Array.isArray(data.quotaDatabase)) {
        currentCampaign.quotaDatabase = data.quotaDatabase;
        renderQuotaTable(currentCampaign.quotaDatabase);
        refreshKbpiGuideIfMounted();
      }
      appendLog('info', `🏷️ [K-BPI 구입경험 가이드] ${data.message}`);
      showToast(data.message, 'success');
    } catch (err) {
      showToast('일괄 구입경험 변경 실패: ' + err.message, 'error');
    }
  }

  async function triggerKbpiBrandScan({ onlySelected = false } = {}) {
    if (!currentCampaign?.id) return;
    const targetIndices = (onlySelected && checkedKbpiSeqs.size > 0)
      ? Array.from(checkedKbpiSeqs)
      : null;
    try {
      setRunningState(true);
      openMonitorDrawer();
      resetTimelineChips();
      appendLog(
        'info',
        `🚀 [K-BPI 신상명세 등록 & 출제 브랜드 스캔] ${targetIndices ? `선택 ${targetIndices.length}명` : '전체 150명'} 슬롯에 진입하여 신상명세·조사구(노원구/남동구) 등록 및 출제 브랜드 전수 스캔을 시작합니다...`
      );
      await saveBaseline(false);
      const latestPol = collectKmacKbpiPolicyFromDom(kbpiPolicyState || {});
      const res = await fetch(`/api/campaigns/${encodeURIComponent(currentCampaign.id)}/kbpi-scan-brands`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetIndices,
          forceRescanAll: false,
          autoSyncSheet: true,
          policy: latestPol
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || '신상명세 등록 & 브랜드 스캔 시작 실패');
      appendLog('success', `✅ ${data.message}`);
      showToast(data.message, 'info');
    } catch (err) {
      setRunningState(false);
      appendLog('error', `K-BPI 브랜드 스캔 오류: ${err.message}`);
      showToast('브랜드 스캔 시작 오류: ' + err.message, 'error');
    }
  }

  async function runSingleKbpiQuota(targetSeq) {
    if (!targetSeq || !currentCampaign) return;
    const targetItem = (currentCampaign.quotaDatabase || []).find(b => Number(b.index || b.seq) === Number(targetSeq));
    if (!targetItem) return;
    try {
      setRunningState(true);
      openMonitorDrawer();
      resetTimelineChips();
      const kbpiCurPol = collectKmacKbpiPolicyFromDom(currentCampaign?.policy || currentCampaign?.guidelineConfig?.kbpiPolicy || {});
      const kbpiStopDesc = kbpiCurPol.pilotStopAtStep === 'Q4'
        ? '1번째 품목 [문항 4] 도달 시 일시 정지합니다...'
        : '전 품목 응답 후 완료 직전(ZQ6)에서 안전 대기합니다...';
      appendLog('info', `🎯 [K-BPI 단건 검증 실행] #${targetSeq} "${targetItem.name || targetItem.companyName}" (${targetItem.uid}, ${targetItem.region}/${targetItem.gender}/${targetItem.ageGroup}) GP1(${targetItem.gpsLabel || targetItem.region}) 주입 ➔ 신상정보 ➔ SQ1 모두 없다 ➔ ${kbpiStopDesc}`);
      await saveBaseline(false);
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/pilot-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quotaIndex: targetSeq,
          safetyGuard: true
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '단건 검증 시작 실패');
      appendLog('success', data.message);
    } catch (err) {
      appendLog('error', `K-BPI 단건 검증 실패: ${err.message}`);
      setRunningState(false);
      alert(`K-BPI 단건 검증 실패:\n${err.message}`);
    }
  }

  async function runKbpiHtmlInspection() {
    if (!currentCampaign?.id) return;
    try {
      setRunningState(true);
      openMonitorDrawer();
      resetTimelineChips();
      appendLog('info', '🔬 [K-BPI 전 문항 HTML·구조 정밀 추출] 현재 설정을 저장하고 슬롯 진입부터 완료 직전(96% 미제출 안전 정지)까지 전 문항 DOM·스크립트·스키마를 정밀 캡처합니다...');
      await saveBaseline(false);
      const latestPol = collectKmacKbpiPolicyFromDom(kbpiPolicyState || {});
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/inspect-kbpi-html`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          quotaIndex: 1,
          policy: latestPol
        })
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        throw new Error(data.error || 'HTML 구조 정밀 추출 시작 실패');
      }
      appendLog('success', `🔬 ${data.message}`);
      showToast('K-BPI 전 문항 HTML·스키마 추출이 시작되었습니다.', 'info');
    } catch (err) {
      setRunningState(false);
      appendLog('error', `K-BPI HTML 구조 추출 시작 실패: ${err.message}`);
      showToast('HTML 구조 추출 오류: ' + err.message, 'error');
    }
  }


  const globalriCtrl = createGlobalriBlueprintController({
    campId,
    getCurrentCampaign: () => currentCampaign,
    checkedGlobalriSeqs,
    blueprintStageGrid,
    badgeMasterStatus,
    btnSaveBaseline,
    renderQuotaTable: (db) => renderQuotaTable(db),
    markUnsaved: () => markUnsaved(),
    appendLog: (level, msg) => appendLog(level, msg),
    triggerBatchRun: () => triggerBatchRun()
  });

  // -------------------------------------------------------------
  // 실시간 배치 프로그레스 바 제어
  // -------------------------------------------------------------
  function updateBatchProgressBar(completedCount, totalCount, activeStoreName = '') {
    if (!totalCount) totalCount = currentCampaign?.quotaDatabase?.length || 24;
    const pct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;
    if (progressSummaryLabel) progressSummaryLabel.textContent = `배치 진행률 (${completedCount} / ${totalCount} 완료)`;
    if (progressPercentLabel) progressPercentLabel.textContent = `${pct}%`;
    if (launcherMiniProgress) launcherMiniProgress.textContent = `${pct}%`;
    if (monitorProgressFill) monitorProgressFill.style.width = `${pct}%`;
    if (activeStoreName && currentActiveStoreLabel) {
      currentActiveStoreLabel.textContent = `현재 대상: ${activeStoreName}`;
    }
  }

  // -------------------------------------------------------------
  // 버튼 생명주기 및 상태 머신 (Button State Machine)
  // -------------------------------------------------------------
  function updateButtonStates() {
    if (!currentCampaign) return;
    const quotaDb = currentCampaign.quotaDatabase || [];
    const isHrcEnergy = (currentCampaign.surveyType === 'hrc_energy');
    const isGlobalriLiteracy = (currentCampaign.surveyType === 'globalri_literacy');
    const isGallupReturnFarm = (currentCampaign.surveyType === 'gallup_return_farm');
    const isGallupAgriwork = (currentCampaign.surveyType === 'gallup_agriwork');
    const isMetrixSeoul = (currentCampaign.surveyType === 'metrix_seoul_panel');
    const isKmacKbpi = (currentCampaign.surveyType === 'kmac_kbpi');
    const isRelimForestry = (currentCampaign.surveyType === 'relim_forestry');
    const isEnergyTransportPrivate = (currentCampaign.surveyType === 'energy_transport_private');
    const isEnergyTransportCommercial = (currentCampaign.surveyType === 'energy_transport_commercial');
    const isDaanalUnfairTrade = (currentCampaign.surveyType === 'daanal_unfair_trade');
    const isPublicLangVulnerable = (currentCampaign.surveyType === 'public_lang_vulnerable');
    const isMetrixDisability = (currentCampaign.surveyType === 'metrix_disability');
    const isDigitalLiteracy6699 = (currentCampaign.surveyType === 'digital_literacy_6699');
    const isNuacPeaceInterview = (currentCampaign.surveyType === 'nuac_peace_interview');
    const firstQuota = quotaDb.find(b => b.index === 1) || quotaDb[0];
    const firstDone = firstQuota && (firstQuota.quotaStatus === 'pilot_done' || firstQuota.quotaStatus === 'completed');

    // 2번 이상의 잔여 쿼터들
    const remainingQuotas = quotaDb.filter(b => b.index >= 2);
    const allRemainingDone = remainingQuotas.length > 0 && remainingQuotas.every(b => b.quotaStatus === 'completed' || b.quotaStatus === 'pilot_done');
    const isRunning = currentCampaign.status === 'running' || statusIndicator.classList.contains('running');

    // 프로그레스 바 동기화
    if (isNuacPeaceInterview) {
      const nuacDone = quotaDb.filter(b => b.surveyCompleted || b.quotaStatus === 'completed' || String(b.status || '').includes('100%')).length;
      updateBatchProgressBar(nuacDone, quotaDb.length);
    } else if (isRelimForestry) {
      const effQuotas = quotaDb.filter(b => b.effectiveRole === '선정(유효)' || b.effectiveRole === '예비(선정대체)');
      const effDone = quotaDb.filter(b => b.quotaStatus === 'completed' || b.quotaStatus === 'pilot_done' || String(b.status || '').includes('99%')).length;
      updateBatchProgressBar(effDone, effQuotas.length || quotaDb.length);
    } else if (isHrcEnergy) {
      const selQuotas = quotaDb.filter(b => b.selectionType === '선정');
      const selDone = selQuotas.filter(b => b.quotaStatus === 'completed' || b.status === '완료').length;
      updateBatchProgressBar(selDone, selQuotas.length || quotaDb.length);
    } else {
      const completedOrPilotCount = quotaDb.filter(b => b.surveyCompleted || b.quotaStatus === 'completed' || b.quotaStatus === 'pilot_done' || b.status === '완료' || b.status === '조사완료' || String(b.status || '').includes('99%') || String(b.status || '').includes('QQ')).length;
      updateBatchProgressBar(completedOrPilotCount, quotaDb.length);
    }

    refreshUniversalStep3Panel(isRunning);
    syncQuickActionBatchButtons(isRunning);
    if (isRunning) {
      if (btnPilot) btnPilot.disabled = true;
      btnBatch.disabled = true;
      btnBatch.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 배치 진행 중...';
      btnStop.disabled = false;
      btnStop.innerHTML = '<i class="fa-solid fa-stop"></i> 배치 중지';
      if (step2ConfigCard) step2ConfigCard.classList.add('section-locked');
      if (checkSafetyGuard) checkSafetyGuard.disabled = true;
      if (currentStorePulse) currentStorePulse.classList.remove('d-none');

      // 마스터 기준점 런타임 락 (보호 모드)
      if (sectionMasterBlueprint) sectionMasterBlueprint.classList.add('section-locked');
      if (blueprintLockBanner) blueprintLockBanner.classList.remove('hidden');
      if (btnSaveBaseline) btnSaveBaseline.disabled = true;
      if (btnPresetStandard) btnPresetStandard.disabled = true;
      if (btnPresetGrowth) btnPresetGrowth.disabled = true;
      if (btnPresetTraditional) btnPresetTraditional.disabled = true;
      if (btnPresetRotation) btnPresetRotation.disabled = true;
    } else {
      btnStop.disabled = true;
      btnStop.innerHTML = '<i class="fa-solid fa-stop"></i> 배치 중지';
      if (step2ConfigCard) step2ConfigCard.classList.remove('section-locked');
      if (checkSafetyGuard) checkSafetyGuard.disabled = false;
      if (currentStorePulse) currentStorePulse.classList.add('d-none');

      // 마스터 기준점 런타임 락 해제
      if (sectionMasterBlueprint) sectionMasterBlueprint.classList.remove('section-locked');
      if (blueprintLockBanner) blueprintLockBanner.classList.add('hidden');
      if (btnSaveBaseline) btnSaveBaseline.disabled = false;
      if (btnPresetStandard) btnPresetStandard.disabled = false;
      if (btnPresetGrowth) btnPresetGrowth.disabled = false;
      if (btnPresetTraditional) btnPresetTraditional.disabled = false;
      if (btnPresetRotation) btnPresetRotation.disabled = false;

      // 1) 블루프린트 상태 동기화
      if (badgeBlueprintStatus) {
        if (isNuacPeaceInterview) {
          badgeBlueprintStatus.className = 'badge-status badge-blueprint ready';
          badgeBlueprintStatus.innerHTML = `<i class="fa-brands fa-google text-success"></i> 설문 원문 ${quotaDb.length}건 · 동의 "예" · 건당 1~2초 · 서울 강북구 변현주 활성`;
        } else if (isDigitalLiteracy6699) {
          badgeBlueprintStatus.className = 'badge-status badge-blueprint ready';
          badgeBlueprintStatus.innerHTML = '<i class="fa-solid fa-tablet-screen-button text-success"></i> 작전1동(0201)·구월1동(0501) 40명 · 연령대별 오답률·실습 선택 · QQ(99%) 안전대기 활성';
        } else if (isEnergyTransportCommercial) {
          badgeBlueprintStatus.className = 'badge-status badge-blueprint ready';
          badgeBlueprintStatus.innerHTML = '<i class="fa-solid fa-taxi text-success"></i> 서울8·인천8·경기7 (택시12·화물11) · 실측DB 무중복 · Out.asp 직전(99%) 안전대기 활성';
        } else if (isEnergyTransportPrivate) {
          badgeBlueprintStatus.className = 'badge-status badge-blueprint ready';
          badgeBlueprintStatus.innerHTML = '<i class="fa-solid fa-truck-front text-success"></i> 서울12·인천18·경기16 (46건) · 공인차종LID 매핑 · AGREE/GIFT01(99%) 안전대기 활성';
        } else if (isGallupAgriwork) {
          const isSafeWait = Boolean(checkSafetyGuard?.checked);
          badgeBlueprintStatus.className = 'badge-status badge-blueprint ready';
          badgeBlueprintStatus.innerHTML = `<i class="fa-solid fa-tractor text-success"></i> 시트 정합 시나리오 · 기존서명 보존 · ${isSafeWait ? 'Page LAST 완료직전 대기' : '최종 [조사완료] 100% 제출'}`;
        } else if (isRelimForestry) {
          badgeBlueprintStatus.className = 'badge-status badge-blueprint ready';
          badgeBlueprintStatus.innerHTML = '<i class="fa-solid fa-shield-halved text-success"></i> KSIC 46101·46104 100% 정합 · 주관식 누락 즉시중단 · svyI058(DQ 99%) 안전대기 활성';
        } else if (isKmacKbpi) {
          badgeBlueprintStatus.className = 'badge-status badge-blueprint ready';
          badgeBlueprintStatus.innerHTML = '<i class="fa-solid fa-location-crosshairs text-success"></i> 노원구청·인천시청 GPS 미세분산 · 완료직전(ZQ6) 안전 대기 · 중복 브랜드 원천 차단';
        } else if (isMetrixSeoul) {
          badgeBlueprintStatus.className = 'badge-status badge-blueprint ready';
          badgeBlueprintStatus.innerHTML = '<i class="fa-solid fa-shield-halved text-success"></i> svyA115.asp(99%) 안전 대기 &amp; 구글 스프레드시트(시트2) 자동 기록 활성';
        } else if (isGallupReturnFarm) {
          badgeBlueprintStatus.className = 'badge-status badge-blueprint ready';
          badgeBlueprintStatus.innerHTML = '<i class="fa-solid fa-location-crosshairs text-success"></i> 홍천군 GPS 주입 · 8종 전자서명 · Page 118 완료직전 정지 활성';
        } else if (isGlobalriLiteracy) {
          badgeBlueprintStatus.className = 'badge-status badge-blueprint ready';
          badgeBlueprintStatus.innerHTML = '<i class="fa-solid fa-layer-group text-success"></i> 나이대별(20대~70대+) 6개 그룹 가이드 활성';
        } else if (isHrcEnergy) {
          badgeBlueprintStatus.className = 'badge-status badge-blueprint ready';
          badgeBlueprintStatus.innerHTML = '<i class="fa-solid fa-shield-halved text-success"></i> 기입력 항목 100% 보존 &amp; 대체쿼터 자동승계 활성';
        } else if (currentCampaign.masterBaseline) {
          badgeBlueprintStatus.className = 'badge-status badge-blueprint ready';
          badgeBlueprintStatus.innerHTML = '<i class="fa-solid fa-check-circle"></i> 마스터 기준점 설정 완료';
        } else {
          badgeBlueprintStatus.className = 'badge-status badge-blueprint';
          badgeBlueprintStatus.innerHTML = '<i class="fa-solid fa-clock"></i> 블루프린트 기준점 대기';
        }
      }

      // 2) 1번 단일 검증 버튼 (호환용)
      const isMetrix = (currentCampaign.surveyType === 'metrix_panel');
      const isKona = (currentCampaign.surveyType === 'kona_youth');
      if (btnPilot) {
        if (isNuacPeaceInterview) {
          const pendingCnt = quotaDb.filter(b => !isQuotaItemDone(b, 'nuac_peace_interview')).length;
          const sg = nuacPeacePolicyState?.stopBeforeComplete !== undefined ? Boolean(nuacPeacePolicyState.stopBeforeComplete) : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : false);
          btnPilot.disabled = pendingCnt === 0;
          btnPilot.innerHTML = pendingCnt === 0
            ? `<i class="fa-solid fa-circle-check"></i> 전체 ${quotaDb.length}건 제출 완료`
            : (sg
              ? '<i class="fa-solid fa-flask"></i> 미완료 1건 제출 직전(Dry-Run) 단건 검증'
              : '<i class="fa-solid fa-bolt"></i> 미완료 1건 단건 자동 입력 (100% 제출)');
        } else if (isDigitalLiteracy6699) {
          const pendingCnt = quotaDb.filter(b => !isQuotaItemDone(b, 'digital_literacy_6699')).length;
          const sg = digitalLiteracyPolicyState?.stopBeforeComplete !== undefined ? Boolean(digitalLiteracyPolicyState.stopBeforeComplete) : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true);
          btnPilot.disabled = pendingCnt === 0;
          btnPilot.innerHTML = pendingCnt === 0
            ? '<i class="fa-solid fa-circle-check"></i> 전체 40명 처리 완료'
            : (sg
              ? '<i class="fa-solid fa-flask"></i> 미완료 1명 QQ(99% 완료직전)까지 단건 안전 실행'
              : '<i class="fa-solid fa-bolt"></i> 미완료 1명 단건 실행 (100% 최종 제출)');
        } else if (isMetrixDisability) {
          const pendingCnt = quotaDb.filter(b => !isQuotaItemDone(b, 'metrix_disability')).length;
          const sg = disabilityPolicyState?.stopBeforeComplete !== undefined ? Boolean(disabilityPolicyState.stopBeforeComplete) : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true);
          btnPilot.disabled = pendingCnt === 0;
          btnPilot.innerHTML = pendingCnt === 0
            ? '<i class="fa-solid fa-circle-check"></i> 전체 44부 처리 완료'
            : (sg
              ? '<i class="fa-solid fa-flask"></i> 미완료 1건 DDQ(완료직전)까지 단건 안전 실행'
              : '<i class="fa-solid fa-bolt"></i> 미완료 1건 단건 실행 (100% 최종 제출)');
        } else if (isPublicLangVulnerable) {
          const pendingCnt = quotaDb.filter(b => !isQuotaItemDone(b, 'public_lang_vulnerable')).length;
          btnPilot.disabled = pendingCnt === 0;
          btnPilot.innerHTML = pendingCnt === 0
            ? '<i class="fa-solid fa-circle-check"></i> 전체 미완료 0건'
            : '<i class="fa-solid fa-flask"></i> 미완료 1건 svyG025(완료직전)까지 단건 안전 실행';
        } else if (isEnergyTransportCommercial) {
          btnPilot.disabled = false;
          btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 바인딩된 미완료 1건 Out.asp 직전(99%)까지 단건 안전 실행';
        } else if (isEnergyTransportPrivate) {
          btnPilot.disabled = false;
          btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 미완료 차량 1건 AGREE(99%)까지 단건 안전 실행';
        } else if (isGallupAgriwork) {
          const isSafeWait = Boolean(checkSafetyGuard?.checked);
          btnPilot.disabled = false;
          btnPilot.innerHTML = isSafeWait
            ? '<i class="fa-solid fa-flask"></i> 미완료 대상 1건 완료 직전(Page LAST)까지 검증 실행'
            : '<i class="fa-solid fa-bolt"></i> 미완료 대상 1건 단건 실행 (100% 조사완료)';
        } else if (isRelimForestry) {
          btnPilot.disabled = false;
          btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 미완료 사업체 1건 svyI058(DQ 99%)까지 단건 안전 실행';
        } else if (isKmacKbpi) {
          btnPilot.disabled = false;
          btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 1번째 미완료 대상자 완료 직전(ZQ6)까지 단건 실행';
        } else if (isMetrixSeoul) {
          btnPilot.disabled = false;
          btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 미완료 사업체 1건 svyA115(99%)까지 단건 안전 실행';
        } else if (isGallupReturnFarm) {
          btnPilot.disabled = false;
          btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 미완료 대상자 1건 완료 직전(Page 118)까지 단건 실행';
        } else if (isGlobalriLiteracy) {
          btnPilot.disabled = false;
          btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 1번 미완료 대상자 Part C까지 실행 (D1 수기대기)';
        } else if (isHrcEnergy) {
          const isSafeWait = checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : false;
          const useTag = selectedHrcMainUses.size > 0 ? `[${Array.from(selectedHrcMainUses)[0]}${selectedHrcMainUses.size > 1 ? ` 외 ${selectedHrcMainUses.size - 1}` : ''}] ` : '';
          btnPilot.disabled = false;
          btnPilot.innerHTML = isSafeWait
            ? `<i class="fa-solid fa-flask"></i> ${useTag}미완료 쿼터 1건 검증 실행 (91% 안전 대기)`
            : `<i class="fa-solid fa-bolt"></i> ${useTag}미완료 쿼터 1건 단건 실행 (100% 완료 + 자동 서명)`;
        } else if (isKona) {
          btnPilot.disabled = false;
          btnPilot.innerHTML = '<i class="fa-solid fa-flask"></i> 1번 미완료 항목 파일럿 검증 (제출 보류)';
        } else if (isMetrix) {
          const firstDoneMetrix = firstQuota && (firstQuota.quotaStatus === '진행중(98%)' || firstQuota.status === '진행중(98%)' || firstQuota.quotaStatus === 'completed' || firstQuota.status === '완료');
          btnPilot.disabled = firstDoneMetrix;
          btnPilot.innerHTML = firstDoneMetrix 
            ? '<i class="fa-solid fa-check text-warning"></i> 1번 파일럿 완료 (98%)' 
            : '<i class="fa-solid fa-flask"></i> 1번 단일 파일럿 검증 (98%)';
        } else {
          btnPilot.disabled = firstDone;
          btnPilot.textContent = firstDone ? '1번 쿼터 검증 완료' : '1번 단일 검증';
        }
      }

      // 3) 단일 통합 배치 자동화 버튼 상태
      const hrcStep3PanelEl = document.getElementById('hrc-step3-mainuse-panel');
      if (hrcStep3PanelEl && (!isHrcEnergy || quotaDb.length === 0)) {
        hrcStep3PanelEl.classList.add('d-none');
      }

      if (isNuacPeaceInterview) {
        const pendingRows = quotaDb.filter(b => !isQuotaItemDone(b, 'nuac_peace_interview'));
        const selectedRows = quotaDb.filter((b, idx) => !isQuotaItemDone(b, 'nuac_peace_interview') && checkedNuacSeqs.has(Number(b.index || b.seq || (idx + 1))));
        const segLabel = selectedUniversalSegments.size > 0
          ? Array.from(selectedUniversalSegments).join(', ')
          : '전체/구분자 선택 가능';
        const sg = nuacPeacePolicyState?.stopBeforeComplete !== undefined ? Boolean(nuacPeacePolicyState.stopBeforeComplete) : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : false);
        const modeTag = sg ? 'Dry-Run 검증대기' : '100% 실제 제출';
        const labelSummary = document.getElementById('label-batch-slot-summary');
        if (labelSummary) {
          labelSummary.textContent = `구분 [${segLabel}] · 선택 ${selectedRows.length}건 / 잔여 ${pendingRows.length}건 (${modeTag})`;
        }
        if (pendingRows.length === 0 && quotaDb.length > 0) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = `<i class="fa-solid fa-circle-check"></i> 전체 ${quotaDb.length}건 제출 완료!`;
        } else if (selectedRows.length > 0) {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 선택한 구분 ${selectedRows.length}건 자동 입력 가동 (${modeTag})`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-bolt"></i> 미완료 전체 ${pendingRows.length}건 연속 자동 입력 가동 (${modeTag})`;
        }
      } else if (isDigitalLiteracy6699) {
        const pendingRows = quotaDb.filter(b => !isQuotaItemDone(b, 'digital_literacy_6699'));
        const selectedRows = quotaDb.filter((b, idx) => !isQuotaItemDone(b, 'digital_literacy_6699') && checkedLit6699Seqs.has(Number(b.index || b.seq || (idx + 1))));
        const segLabel = selectedUniversalSegments.size > 0
          ? Array.from(selectedUniversalSegments).join(', ')
          : '전체/구분자 선택 가능';
        const sg = digitalLiteracyPolicyState?.stopBeforeComplete !== undefined ? Boolean(digitalLiteracyPolicyState.stopBeforeComplete) : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true);
        const modeTag = sg ? 'QQ 99% 안전대기' : '100% 최종제출';
        const labelSummary = document.getElementById('label-batch-slot-summary');
        if (labelSummary) {
          labelSummary.textContent = `구분 [${segLabel}] · 선택 ${selectedRows.length}명 / 잔여 ${pendingRows.length}명 (${modeTag})`;
        }
        if (pendingRows.length === 0 && quotaDb.length > 0) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = `<i class="fa-solid fa-circle-check"></i> 전체 ${quotaDb.length}명 처리 완료!`;
        } else if (selectedRows.length > 0) {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 선택한 구분 ${selectedRows.length}명 자동 배치 가동 (${modeTag})`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-bolt"></i> 미완료 전체 ${pendingRows.length}명 연속 자동 배치 가동 (${modeTag})`;
        }
      } else if (isMetrixDisability) {
        const pendingRows = quotaDb.filter(b => !isQuotaItemDone(b, 'metrix_disability'));
        const selectedRows = quotaDb.filter((b, idx) => !isQuotaItemDone(b, 'metrix_disability') && checkedDisabilitySeqs.has(Number(b.index || b.seq || (idx + 1))));
        const segLabel = selectedUniversalSegments.size > 0
          ? Array.from(selectedUniversalSegments).join(', ')
          : '전체/구분자 선택 가능';
        const sg = disabilityPolicyState?.stopBeforeComplete !== undefined ? Boolean(disabilityPolicyState.stopBeforeComplete) : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true);
        const modeTag = sg ? 'DDQ 안전대기' : '100% 최종제출';
        const labelSummary = document.getElementById('label-batch-slot-summary');
        if (labelSummary) {
          labelSummary.textContent = `구분 [${segLabel}] · 선택 ${selectedRows.length}건 / 잔여 ${pendingRows.length}건 (${modeTag})`;
        }
        if (pendingRows.length === 0 && quotaDb.length > 0) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = `<i class="fa-solid fa-circle-check"></i> 전체 ${quotaDb.length}부 처리 완료!`;
        } else if (selectedRows.length > 0) {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 선택한 구분 ${selectedRows.length}건 자동 배치 가동 (${modeTag})`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-bolt"></i> 미완료 전체 ${pendingRows.length}건 연속 자동 배치 가동 (${modeTag})`;
        }
      } else if (isPublicLangVulnerable) {
        const pendingRows = quotaDb.filter(b => !isQuotaItemDone(b, 'public_lang_vulnerable'));
        const selectedRows = quotaDb.filter((b, idx) => !isQuotaItemDone(b, 'public_lang_vulnerable') && checkedPublicLangSeqs.has(Number(b.index || b.seq || (idx + 1))));
        const segLabel = selectedUniversalSegments.size > 0
          ? Array.from(selectedUniversalSegments).join(', ')
          : '전체/구분자 선택 가능';
        const plPol = currentCampaign?.publicLangPolicy || {};
        const plGapMax = Number(plPol.interSurveyDelayMaxSec ?? 0);
        const plModeTxt = plPol.stopBeforeComplete === true ? '안전대기' : '바로완료';
        const plSpeedTxt = `건당 약 2분 · 간격 ${plGapMax > 0 ? `${plPol.interSurveyDelayMinSec ?? 0}~${plGapMax}초` : '0초'} · ${plModeTxt}`;
        const labelSummary = document.getElementById('label-batch-slot-summary');
        if (labelSummary) {
          labelSummary.textContent = `구분 [${segLabel}] · 선택 ${selectedRows.length}건 / 잔여 ${pendingRows.length}건 (${plSpeedTxt})`;
        }
        if (pendingRows.length === 0 && quotaDb.length > 0) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = `<i class="fa-solid fa-circle-check"></i> 전체 ${quotaDb.length}건 처리 완료!`;
        } else if (selectedRows.length > 0) {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 선택한 구분 ${selectedRows.length}건 배치 가동 (${plSpeedTxt})`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-bolt"></i> 미완료 전체 ${pendingRows.length}건 연속 배치 가동 (${plSpeedTxt})`;
        }
      } else if (isDaanalUnfairTrade) {
        const pendingRows = quotaDb.filter(b => !isQuotaItemDone(b, 'daanal_unfair_trade'));
        const selectedRows = quotaDb.filter((b, idx) => !isQuotaItemDone(b, 'daanal_unfair_trade') && checkedDaanalSeqs.has(Number(b.index || b.seq || (idx + 1))));
        const segLabel = selectedUniversalSegments.size > 0
          ? Array.from(selectedUniversalSegments).join(', ')
          : '전체/구분자 선택 가능';
        const labelSummary = document.getElementById('label-batch-slot-summary');
        if (labelSummary) {
          labelSummary.textContent = `구분 [${segLabel}] · 선택 ${selectedRows.length}건 / 미완료 ${pendingRows.length}건`;
        }
        if (pendingRows.length === 0 && quotaDb.length > 0) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = `<i class="fa-solid fa-circle-check"></i> 전체 ${quotaDb.length}건 완료!`;
        } else if (selectedRows.length > 0) {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 선택한 구분 ${selectedRows.length}건 배치 가동 (~5분/건 · 100% 완료)`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-bolt"></i> 미완료 전체 ${pendingRows.length}건 연속 배치 가동 (~5분/건 · 100% 완료)`;
        }
      } else if (isEnergyTransportCommercial) {
        const pendingRows = quotaDb.filter(b => !isQuotaItemDone(b, 'energy_transport_commercial'));
        const selectedRows = quotaDb.filter((b, idx) => !isQuotaItemDone(b, 'energy_transport_commercial') && checkedEtcSeqs.has(Number(b.index || b.seq || (idx + 1))));
        const boundSelectedRows = selectedRows.filter(b => Boolean(b.capiResid || b.slotUrl || b.surveyUrl));
        const segLabel = selectedUniversalSegments.size > 0
          ? Array.from(selectedUniversalSegments).join(', ')
          : '구분자 미선택';
        const labelSummary = document.getElementById('label-batch-slot-summary');
        if (labelSummary) {
          labelSummary.textContent = `구분 [${segLabel}] · 선택 ${selectedRows.length}건 (CAPI바인딩 ${boundSelectedRows.length}건) / 미완료 ${pendingRows.length}건`;
        }
        if (pendingRows.length === 0 && quotaDb.length > 0 && selectedRows.length === 0) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = `<i class="fa-solid fa-circle-check"></i> 전체 ${quotaDb.length}건 Out.asp 직전(99% 안전 대기) 달성!`;
        } else if (selectedRows.length > 0) {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 선택한 구분 ${selectedRows.length}건 순차 배치 자동화 가동 (Out.asp 직전 99% 안전 대기)`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-secondary flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-layer-group"></i> 위 [구분자 카드] 또는 STEP 1 구분자 칩을 먼저 선택하세요 (현재 0건)`;
        }
      } else if (isEnergyTransportPrivate) {
        const pendingRows = quotaDb.filter(b => !isQuotaItemDone(b, 'energy_transport_private'));
        const selectedRows = quotaDb.filter((b, idx) => !isQuotaItemDone(b, 'energy_transport_private') && checkedEtpSeqs.has(Number(b.index || b.seq || (idx + 1))));
        const segLabel = selectedUniversalSegments.size > 0
          ? Array.from(selectedUniversalSegments).join(', ')
          : '구분자 미선택';
        const labelSummary = document.getElementById('label-batch-slot-summary');
        if (labelSummary) {
          labelSummary.textContent = `구분 [${segLabel}] · 선택 ${selectedRows.length}건 / 미완료 ${pendingRows.length}건`;
        }
        if (pendingRows.length === 0 && quotaDb.length > 0 && selectedRows.length === 0) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = `<i class="fa-solid fa-circle-check"></i> 전체 ${quotaDb.length}건 AGREE(99% 완료직전 대기) 달성!`;
        } else if (selectedRows.length > 0) {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 선택한 구분 ${selectedRows.length}건 순차 배치 자동화 가동 (AGREE 99% 안전 대기)`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-secondary flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-layer-group"></i> 위 [구분자 카드] 또는 STEP 1 구분자 칩을 먼저 선택하세요 (현재 0건)`;
        }
      } else if (isGallupAgriwork) {
        const pendingRows = quotaDb.filter(b => !isQuotaItemDone(b, 'gallup_agriwork'));
        const selectedRows = pendingRows.filter((b, idx) => checkedAgriworkSeqs.has(Number(b.index || b.seq || (idx + 1))));
        const isSafeWait = Boolean(checkSafetyGuard?.checked);
        const modeLabel = isSafeWait ? 'Page LAST 완료직전 대기' : '100% 최종완료 제출';
        const segLabel = selectedUniversalSegments.size > 0
          ? Array.from(selectedUniversalSegments).join(', ')
          : (selectedRows.length > 0 ? '직접 체크됨' : '구분자 미선택');
        const labelSummary = document.getElementById('label-batch-slot-summary');
        if (labelSummary) {
          labelSummary.textContent = `구분 [${segLabel}] · 선택 ${selectedRows.length}건 / 미완료 ${pendingRows.length}건`;
        }
        const step2BatchBtn = document.getElementById('btn-agriwork-step2-batch');
        if (step2BatchBtn) {
          step2BatchBtn.innerHTML = `<i class="fa-solid fa-rocket"></i> 🚀 체크한 대상 (${selectedRows.length}건) ${isSafeWait ? '완료직전 대기' : '100% 조사완료'} 일괄 실행`;
        }
        if (pendingRows.length === 0 && quotaDb.length > 0) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = `<i class="fa-solid fa-circle-check"></i> 전체 ${quotaDb.length}건 농업고용인력 조사 완료 (100%)`;
        } else if (selectedRows.length > 0) {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 선택한 대상 ${selectedRows.length}건 순차 배치 자동화 가동 (${modeLabel})`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-secondary flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-layer-group"></i> 위 [구분자 카드] 또는 STEP 1 빠른 구분 버튼을 먼저 선택하세요 (현재 0건)`;
        }
      } else if (isRelimForestry) {
        const pendingRows = quotaDb.filter(b => !isQuotaItemDone(b, 'relim_forestry'));
        const selectedRows = quotaDb.filter((b, idx) => !b.isClosedBiz && b.quotaStatus !== 'completed' && checkedRelimSeqs.has(Number(b.index || b.seq || (idx + 1))));
        const segLabel = selectedUniversalSegments.size > 0
          ? Array.from(selectedUniversalSegments).join(', ')
          : '구분자 미선택';
        const labelSummary = document.getElementById('label-batch-slot-summary');
        if (labelSummary) {
          labelSummary.textContent = `구분 [${segLabel}] · 선택 ${selectedRows.length}건 / 유효 미완료 ${pendingRows.length}건`;
        }
        if (pendingRows.length === 0 && quotaDb.length > 0 && selectedRows.length === 0) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = `<i class="fa-solid fa-circle-check"></i> 유효목표 전체 svyI058(DQ 99%) 완료직전 대기 달성!`;
        } else if (selectedRows.length > 0) {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 선택한 구분 ${selectedRows.length}개 사업체 순차 배치 자동화 가동 (svyI058 DQ 99% 안전 대기)`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-secondary flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-layer-group"></i> 위 [구분자 카드] 또는 STEP 1 구분자 칩을 먼저 선택하세요 (현재 0건)`;
        }
      } else if (isKmacKbpi) {
        const pendingRows = quotaDb.filter(b => !isQuotaItemDone(b, 'kmac_kbpi'));
        const selectedRows = pendingRows.filter((b, idx) => checkedKbpiSeqs.has(Number(b.index || b.seq || (idx + 1))));
        const segLabel = selectedUniversalSegments.size > 0
          ? Array.from(selectedUniversalSegments).join(', ')
          : '구분자 미선택';
        const labelSummary = document.getElementById('label-batch-slot-summary');
        if (labelSummary) {
          labelSummary.textContent = `구분 [${segLabel}] · 선택 ${selectedRows.length}명 / 미완료 ${pendingRows.length}명`;
        }
        if (pendingRows.length === 0 && quotaDb.length > 0) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = `<i class="fa-solid fa-circle-check"></i> 전체 ${quotaDb.length}명 K-BPI 조사 완료 (100%)`;
        } else if (selectedRows.length > 0) {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 선택한 구분 ${selectedRows.length}명 순차 배치 자동화 가동 (${checkSafetyGuard?.checked ? '완료직전 안전 대기' : '최종 제출'})`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-secondary flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-layer-group"></i> 위 [구분자 카드] 또는 STEP 1 구분자 칩을 먼저 선택하세요 (현재 0명)`;
        }
      } else if (isMetrixSeoul) {
        const doneOr99Count = quotaDb.filter(b => b.quotaStatus === 'completed' || b.quotaStatus === 'pilot_done' || String(b.status || '').includes('99%') || String(b.status || '').includes('완료')).length;
        const allCompleted = quotaDb.length > 0 && quotaDb.every(b => b.quotaStatus === 'completed' || String(b.status || '').includes('완료(100%)'));
        if (allCompleted) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = `<i class="fa-solid fa-circle-check"></i> 전체 ${quotaDb.length}건 마감 완료 (100%)`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 체크한 사업체 순차 배치 자동화 가동 (svyA115 99% 안전 대기 · ${doneOr99Count}/${quotaDb.length} 진행)`;
        }
      } else if (isGallupReturnFarm) {
        const doneCount = quotaDb.filter(b => b.quotaStatus === 'completed' || b.status === '조사완료' || b.quotaStatus === 'pilot_done').length;
        const allCompleted = quotaDb.length > 0 && quotaDb.every(b => b.quotaStatus === 'completed' || b.status === '조사완료');
        if (allCompleted) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = `<i class="fa-solid fa-circle-check"></i> 선정명단 ${quotaDb.length}명 전체 조사 마감 완료 (100%)`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 체크한 대상자 일괄 배치 자동화 가동 (완료 직전 Page 118까지 · ${doneCount}/${quotaDb.length} 진행)`;
        }
      } else if (isGlobalriLiteracy) {
        const doneCount = quotaDb.filter(b => b.quotaStatus === 'completed' || b.status === '완료' || b.quotaStatus === 'pilot_done').length;
        const allCompleted = quotaDb.length > 0 && quotaDb.every(b => b.quotaStatus === 'completed' || b.status === '완료');
        if (allCompleted) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = `<i class="fa-solid fa-circle-check"></i> 진행중 대상자 ${quotaDb.length}명 전체 배치 마감 완료 (100%)`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 성인문해능력조사 나이대별 배치 자동화 가동 (${doneCount}/${quotaDb.length} 진행)`;
        }
      } else if (isHrcEnergy) {
        const selQuotas = quotaDb.filter(b => b.selectionType === '선정');
        const targetList = selQuotas.length > 0 ? selQuotas : quotaDb;
        const doneCount = targetList.filter(b => isHrcItemDone(b)).length;
        const allCompleted = targetList.length > 0 && doneCount >= targetList.length;
        const actionableChecked = quotaDb.filter((b, idx) =>
          !isHrcItemDone(b) && checkedHrcSeqs.has(Number(b.index || b.seq || (idx + 1)))
        );
        const isSafeWait = checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : false;
        const modeLabel = isSafeWait ? '91% 안전 대기' : '100% 완료+서명';
        const useLabel = selectedHrcMainUses.size > 0
          ? Array.from(selectedHrcMainUses).join(', ')
          : '전체 용도';

        const labelSummary = document.getElementById('label-batch-slot-summary');
        if (labelSummary) {
          labelSummary.textContent = `주용도 [${useLabel}] · 실행선택 ${actionableChecked.length}건 (선정완료 ${doneCount}/${targetList.length})`;
        }

        if (allCompleted && actionableChecked.length === 0) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = `<i class="fa-solid fa-circle-check"></i> 선정 쿼터 ${targetList.length}건 전체 배치 자동화 마감 완료 (100%)`;
        } else if (actionableChecked.length > 0) {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> ${selectedHrcMainUses.size > 0 ? `선택 주용도 [${escapeHtml(useLabel)}]` : '체크한 선정 쿼터'} 순차 배치 자동화 가동 (${actionableChecked.length}건 · ${modeLabel})`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-secondary flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-layer-group"></i> 상단 [주 용도] 카드 또는 실행할 건물 쿼터를 선택하세요 (현재 0건)`;
        }
      } else if (isKona) {
        const allCompleted = quotaDb.length > 0 && quotaDb.every(b => b.quotaStatus === 'completed' || b.status === '완료');
        const segSelectedCnt = quotaDb.filter((b, idx) => b.quotaStatus !== 'completed' && b.status !== '완료' && checkedUniversalSeqs.has(Number(b.index || b.seq || (idx + 1)))).length;
        if (allCompleted) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = '<i class="fa-solid fa-circle-check"></i> 전체 103명 배치 자동화 최종 마감 완료 (100%)';
        } else if (segSelectedCnt > 0) {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 선택한 구분 구간 ${segSelectedCnt}명 순차 배치 가동`;
        } else {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          const doneCount = quotaDb.filter(b => b.quotaStatus === 'completed' || b.status === '완료').length;
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 미완료 청소년 명단 순차 배치 가동 (${doneCount}/${quotaDb.length} 완료)`;
        }
      } else if (isMetrix) {
        const isValidMetrixRow = (b) =>
          !b.isClosedBiz &&
          !String(b.bizStatus || '').includes('폐업') &&
          b.quotaStatus !== 'excluded' &&
          !String(b.status || '').includes('인원초과') &&
          !String(b.quotaStatus || '').includes('인원초과') &&
          b.quotaStatus !== 'completed' &&
          b.status !== '완료';
        const validActiveRows = quotaDb.filter(isValidMetrixRow);
        const selectedValidCount = validActiveRows.filter((b, idx) =>
          checkedMetrixSeqs.has(Number(b.index || b.seq || (idx + 1)))
        ).length;
        const labelSummary = document.getElementById('label-batch-slot-summary');
        if (labelSummary) {
          labelSummary.textContent = `선택됨 ${selectedValidCount}건 / 실행가능 ${validActiveRows.length}건`;
        }
        btnBatch.disabled = false;
        if (selectedValidCount > 0) {
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 선택한 업체 ${selectedValidCount}건만 순차 자동화 실행 (98~99% 안전 대기)`;
        } else {
          btnBatch.className = 'btn-action-secondary flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-square-check"></i> 선택 업체만 실행 (STEP 1 목록 또는 상단 구분자 카드에서 먼저 선택 · 현재 0건)`;
        }
      } else {
        const allCompleted = quotaDb.length > 0 && quotaDb.every(b => b.quotaStatus === 'completed');
        const segSelectedCnt = quotaDb.filter((b, idx) => b.quotaStatus !== 'completed' && checkedUniversalSeqs.has(Number(b.index || b.seq || (idx + 1)))).length;
        if (allCompleted) {
          btnBatch.disabled = true;
          btnBatch.innerHTML = '<i class="fa-solid fa-circle-check"></i> 전체 배치 자동화 최종 마감 완료 (100%)';
        } else if (segSelectedCnt > 0) {
          btnBatch.disabled = false;
          btnBatch.className = 'btn-action-success flex-1 font-bold';
          btnBatch.innerHTML = `<i class="fa-solid fa-play"></i> 선택한 구분 ${segSelectedCnt}건 순차 배치 자동화 가동`;
        } else {
          btnBatch.disabled = false;
          if (firstDone) {
            btnBatch.innerHTML = '<i class="fa-solid fa-play"></i> 미완료 슬롯 순차 배치 자동화 계속 가동';
          } else {
            btnBatch.innerHTML = '<i class="fa-solid fa-play"></i> 전체 배치 자동화 시작';
          }
        }
      }
    }
  }

  // ------------------------------------------------------------------------
  // 2. 쿼터 테이블 렌더링 & 항목별 진행 트래커 (와이드 뷰 + 실시간 검색·페이지 크기 제어)
  // ------------------------------------------------------------------------
  const quotaTableSearchBar = document.getElementById('quota-table-search-bar');
  const inputDetailQuotaSearch = document.getElementById('input-detail-quota-search');
  const btnClearDetailQuotaSearch = document.getElementById('btn-clear-detail-quota-search');
  const selectDetailPageSize = document.getElementById('select-detail-page-size');
  const labelDetailQuotaFilterCount = document.getElementById('label-detail-quota-filter-count');

  let detailQuotaSearchQuery = '';
  let detailQuotaPageSize = 'all';
  let detailSearchDebounceTimer = null;

  function matchesDetailQuotaRow(item, qLower) {
    if (!qLower) return true;
    const fields = [
      item?.index,
      item?.seq,
      item?.uid,
      item?.memberUid,
      item?.finalId,
      item?.listId,
      item?.ranId,
      item?.capiResid,
      item?.companyName,
      item?.buildingName,
      item?.sq12BuildingName,
      item?.marketName,
      item?.ceoName,
      item?.contactName,
      item?.respondentName,
      item?.name,
      item?.phone,
      item?.excelPhone,
      item?.storePhone,
      item?.bizNumber,
      item?.industry,
      item?.ksicCode,
      item?.ksicName,
      item?.mainUse,
      item?.sectorLabel,
      item?.vehicleCategory,
      item?.vehicleModelDesc,
      item?.region,
      item?.sido,
      item?.sigungu,
      item?.address,
      item?.roadAddress,
      item?.surveyorId,
      item?.surveyorName,
      item?.accountKey,
      item?.quotaStatus,
      item?.status,
      item?.effectiveRole,
      item?.selectionType
    ];
    return fields.some(val => val !== null && val !== undefined && String(val).toLowerCase().includes(qLower));
  }

  function buildFilteredQuotaView(fullDb) {
    const qTrim = String(detailQuotaSearchQuery || '').trim();
    const qLower = qTrim.toLowerCase();
    const matched = qLower ? fullDb.filter(row => matchesDetailQuotaRow(row, qLower)) : fullDb;
    const limitNum = detailQuotaPageSize === 'all' ? 0 : parseInt(detailQuotaPageSize, 10);
    const sliced = (limitNum > 0 && matched.length > limitNum) ? matched.slice(0, limitNum) : matched;

    if (btnClearDetailQuotaSearch) {
      btnClearDetailQuotaSearch.classList.toggle('hidden', !qTrim);
    }
    if (labelDetailQuotaFilterCount) {
      if (qTrim && limitNum > 0 && matched.length > sliced.length) {
        labelDetailQuotaFilterCount.textContent = `검색 ${matched.length}건 중 상위 ${sliced.length}건 (전체 ${fullDb.length}건)`;
      } else if (qTrim) {
        labelDetailQuotaFilterCount.textContent = `검색 결과 ${matched.length}건 / 전체 ${fullDb.length}건`;
      } else if (limitNum > 0 && fullDb.length > sliced.length) {
        labelDetailQuotaFilterCount.textContent = `상위 ${sliced.length}건 표시 / 전체 ${fullDb.length}건`;
      } else {
        labelDetailQuotaFilterCount.textContent = `전체 ${fullDb.length}건`;
      }
    }
    return { viewDb: sliced, matchedCount: matched.length, hasSearchFilter: Boolean(qTrim) };
  }

  if (inputDetailQuotaSearch) {
    inputDetailQuotaSearch.addEventListener('input', (ev) => {
      detailQuotaSearchQuery = ev.target.value || '';
      if (detailSearchDebounceTimer) clearTimeout(detailSearchDebounceTimer);
      detailSearchDebounceTimer = setTimeout(() => {
        renderQuotaTable(currentCampaign?.quotaDatabase || []);
      }, 120);
    });
  }

  if (btnClearDetailQuotaSearch) {
    btnClearDetailQuotaSearch.addEventListener('click', () => {
      detailQuotaSearchQuery = '';
      if (inputDetailQuotaSearch) inputDetailQuotaSearch.value = '';
      renderQuotaTable(currentCampaign?.quotaDatabase || []);
    });
  }

  if (selectDetailPageSize) {
    selectDetailPageSize.addEventListener('change', (ev) => {
      detailQuotaPageSize = ev.target.value || 'all';
      renderQuotaTable(currentCampaign?.quotaDatabase || []);
    });
  }

  function renderQuotaTable(db) {
    const fullDb = Array.isArray(db) ? db : [];
    const reRenderFull = () => renderQuotaTable(currentCampaign?.quotaDatabase || fullDb);

    // KPI 카운트 집계 (항상 전체 원본 쿼터 기준 유지)
    const total = fullDb.length;
    const isHrcEnergy = (currentCampaign?.surveyType === 'hrc_energy');
    const isGlobalriLiteracy = (currentCampaign?.surveyType === 'globalri_literacy');
    const isGallupReturnFarm = (currentCampaign?.surveyType === 'gallup_return_farm');
    const isGallupAgriwork = (currentCampaign?.surveyType === 'gallup_agriwork');
    const isMetrixSeoul = (currentCampaign?.surveyType === 'metrix_seoul_panel');
    const isKmacKbpi = (currentCampaign?.surveyType === 'kmac_kbpi');
    const isRelimForestry = (currentCampaign?.surveyType === 'relim_forestry');
    const isEnergyTransportPrivate = (currentCampaign?.surveyType === 'energy_transport_private');
    const isEnergyTransportCommercial = (currentCampaign?.surveyType === 'energy_transport_commercial');
    const isDaanalUnfairTrade = (currentCampaign?.surveyType === 'daanal_unfair_trade');
    const isPublicLangVulnerable = (currentCampaign?.surveyType === 'public_lang_vulnerable');
    const isMetrixDisability = (currentCampaign?.surveyType === 'metrix_disability');
    const isDigitalLiteracy6699 = (currentCampaign?.surveyType === 'digital_literacy_6699');
    const isNuacPeaceInterview = (currentCampaign?.surveyType === 'nuac_peace_interview');
    let ready = 0;
    let pilot = 0;
    let completed = 0;
    let mappedSlots = 0;

    fullDb.forEach(item => {
      const st = item.quotaStatus || item.status || 'ready';
      if (st === 'pilot_done' || st === '진행중(98%)' || String(st).includes('98%') || String(st).includes('99%') || String(item.status || '').includes('99%') || String(st).includes('F05_2') || String(st).includes('완료직전') || String(item.status || '').includes('DDQ') || String(item.status || '').includes('QQ')) pilot++;
      else if (item.surveyCompleted || st === 'completed' || st === '완료' || st === '완료(c)' || st === '조사완료' || String(item.status || '').includes('완료(100%)') || String(item.status || '').includes('완료(포털)')) completed++;
      else ready++;

      if (item.capiResid || item.slotUrl || item.surveyUrl || item.householdUrl || isNuacPeaceInterview || isDigitalLiteracy6699 || isMetrixDisability || isPublicLangVulnerable || isDaanalUnfairTrade || isKmacKbpi || isGallupAgriwork || isRelimForestry || isEnergyTransportPrivate) mappedSlots++;
    });

    if (isRelimForestry) {
      const effItems = fullDb.filter(i => i.effectiveRole === '선정(유효)' || i.effectiveRole === '예비(선정대체)');
      const effTotal = effItems.length || total;
      const effReady = Math.max(0, effTotal - pilot - completed);
      kpiTotal.textContent = `${effTotal} (전체 ${total})`;
      kpiReady.textContent = effReady;
      kpiPilot.textContent = pilot;
      kpiCompleted.textContent = completed;
      const rate = effTotal > 0 ? Math.round(((pilot + completed) / effTotal) * 100) : 0;
      kpiRate.textContent = `${rate}%`;
    } else if (isHrcEnergy) {
      const selItems = fullDb.filter(i => i.selectionType === '선정');
      const selTotal = selItems.length || total;
      const selDone = selItems.filter(i => i.quotaStatus === 'completed' || i.status === '완료').length;
      const selReady = Math.max(0, selTotal - selDone);
      kpiTotal.textContent = `${selTotal} (전체 ${total})`;
      kpiReady.textContent = selReady;
      kpiPilot.textContent = pilot;
      kpiCompleted.textContent = completed;
      const rate = selTotal > 0 ? Math.round((completed / selTotal) * 100) : 0;
      kpiRate.textContent = `${rate}%`;
    } else {
      kpiTotal.textContent = total;
      kpiReady.textContent = ready;
      kpiPilot.textContent = pilot;
      kpiCompleted.textContent = completed;
      const rate = total > 0 ? Math.round(((pilot + completed) / total) * 100) : 0;
      kpiRate.textContent = `${rate}%`;
    }

    const kpiSlotCount = document.getElementById('kpi-slot-count');
    if (kpiSlotCount) {
      kpiSlotCount.textContent = `${mappedSlots}/${total}`;
      if (total > 0 && mappedSlots === total) {
        kpiSlotCount.className = 'kpi-val text-success font-bold';
      } else {
        kpiSlotCount.className = 'kpi-val text-warning font-bold';
      }
    }

    const isAssoc = (currentCampaign?.surveyType === 'kstat_assoc');

    // [점진적 워크플로우 공개 (Progressive Disclosure — AGENTS.md Rule 6)]
    const sectionMasterBlueprint = document.getElementById('section-master-blueprint');
    const sectionExecution = document.getElementById('section-execution');
    const jumpPills = document.querySelectorAll('.quick-jump-pill');
    const hrcStep3PanelTop = document.getElementById('hrc-step3-mainuse-panel');
    const hrcStep1BarTop = document.getElementById('hrc-step1-guide-bar');
    const kbpiStep1BarTop = document.getElementById('kbpi-step1-segment-bar');
    const agriworkStep1BarTop = document.getElementById('agriwork-step1-check-bar');
    const relimStep1BarTop = document.getElementById('relim-step1-segment-bar');
    const etpStep1BarTop = document.getElementById('etp-segment-filter-bar');
    const etcStep1BarTop = document.getElementById('etc-segment-filter-bar');
    const universalStep3PanelTop = document.getElementById('universal-step3-segment-panel');
    if (!isHrcEnergy || total === 0) {
      if (hrcStep3PanelTop) hrcStep3PanelTop.classList.add('d-none');
      if (hrcStep1BarTop) hrcStep1BarTop.style.display = 'none';
    }
    if (!isKmacKbpi || total === 0) {
      if (kbpiStep1BarTop) kbpiStep1BarTop.classList.add('d-none');
    }
    if ((!isGallupAgriwork || total === 0) && agriworkStep1BarTop) {
      agriworkStep1BarTop.style.display = 'none';
    }
    if (!isRelimForestry || total === 0) {
      if (relimStep1BarTop) relimStep1BarTop.classList.add('d-none');
    }
    if (!isEnergyTransportPrivate || total === 0) {
      if (etpStep1BarTop) etpStep1BarTop.classList.add('d-none');
    }
    if (!isEnergyTransportCommercial || total === 0) {
      if (etcStep1BarTop) etcStep1BarTop.classList.add('d-none');
    }
    if (total === 0 && universalStep3PanelTop) {
      universalStep3PanelTop.classList.add('d-none');
    }
    if (quotaTableSearchBar) {
      quotaTableSearchBar.classList.toggle('hidden', total === 0);
    }

    if (total === 0) {
      if (sectionMasterBlueprint) {
        sectionMasterBlueprint.classList.add('hidden');
        sectionMasterBlueprint.style.display = '';
      }
      if (sectionExecution) sectionExecution.classList.add('hidden');
      if (jumpPills && jumpPills.length >= 3) {
        jumpPills[1].style.opacity = '0.35';
        jumpPills[1].style.pointerEvents = 'none';
        jumpPills[2].style.opacity = '0.35';
        jumpPills[2].style.pointerEvents = 'none';
      }
    } else {
      if (sectionMasterBlueprint) {
        sectionMasterBlueprint.classList.remove('hidden');
        sectionMasterBlueprint.style.display = 'block';
      }
      if (sectionExecution) sectionExecution.classList.remove('hidden');
      if (jumpPills && jumpPills.length >= 3) {
        jumpPills[1].style.opacity = '1';
        jumpPills[1].style.pointerEvents = 'auto';
        jumpPills[2].style.opacity = '1';
        jumpPills[2].style.pointerEvents = 'auto';
      }
    }

    // 쿼터 장착 여부에 따른 동적 툴바 전환
    const quotaUnmountedGroup = document.getElementById('quota-unmounted-group');
    const quotaMountedGroup = document.getElementById('quota-mounted-group');
    const assocBanner = document.getElementById('assoc-quota-init-banner');
    const detailsMarketbz = document.getElementById('details-marketbz-direct') || document.querySelector('.marketbz-direct-details');
    const btnEnrichCampaign = document.getElementById('btn-enrich-campaign-quota');
    const btnToggleQuotaReplace = document.getElementById('btn-toggle-quota-replace');
    const btnMountedExcelUpload = document.getElementById('btn-mounted-excel-upload');
    const assocSurveyorBadgeName = document.getElementById('assoc-surveyor-badge-name');
    const assocBtnSurveyorName = document.getElementById('assoc-btn-surveyor-name');
    const kstatAccountNameBadge = document.getElementById('kstat-account-name-badge');
    const execSlotCountLabel = document.getElementById('exec-slot-count-label');
    const execSurveyorLabel = document.getElementById('exec-surveyor-label');

    const isMetrix = (currentCampaign?.surveyType === 'metrix_panel');
    const isKona = (currentCampaign?.surveyType === 'kona_youth');

    const currentSurveyor = isNuacPeaceInterview
      ? `${currentCampaign?.nuacPeacePolicy?.advisorRegion || '서울'} ${currentCampaign?.nuacPeacePolicy?.advisorCouncil || '강북구'} · ${currentCampaign?.nuacPeacePolicy?.advisorName || '변현주'} 자문위원`
      : isDigitalLiteracy6699
      ? '0201 작전1동(10가구 20명) · 0501 구월1동(10가구 20명)'
      : ((isEnergyTransportPrivate || isEnergyTransportCommercial)
      ? `${currentCampaign?.loginId || 'A105'} (${currentCampaign?.surveyorName || (currentCampaign?.loginId === 'A101' ? '강영미' : '김정례')})`
      : (isGallupAgriwork
        ? '40878 안재은(양주) · 47837 김미경(동두천) · 2283 이설이(서울·과천·광주) · 47736 손순천(서울) · 25621 한상희(수원·성남·오산)'
        : (isRelimForestry
          ? `${currentCampaign?.accountKey || '2009'} (${currentCampaign?.surveyorName || '지연옥'})`
          : (isKmacKbpi
            ? `${currentCampaign?.loginId || '5911000005645'} (KMA Research)`
            : (isMetrixSeoul
              ? `${currentCampaign?.loginId || '2010 / 2016'} (${currentCampaign?.surveyorName || '송준희 · 정소영'})`
              : (isMetrix
                ? '강영미(5254) · 김정례(3995) · 노영미(7791) · 송춘희(0307) · 지연옥(8336)'
                : (isGallupReturnFarm
                  ? `${currentCampaign?.loginId || '076_000009'} (${currentCampaign?.surveyorName || '백영자'})`
                  : (isGlobalriLiteracy
                    ? `${currentCampaign?.loginId || '01071447791'} (${currentCampaign?.surveyorName || '노영미7791'})`
                    : (isHrcEnergy
                      ? `${currentCampaign?.loginId || '700275'} (${currentCampaign?.surveyorName || ''})`
                      : (currentCampaign?.kstatLoginId || (isAssoc ? '가온이강윤' : '가온김영옥')))))))))));
    if (assocSurveyorBadgeName) assocSurveyorBadgeName.textContent = currentSurveyor;
    if (assocBtnSurveyorName) assocBtnSurveyorName.textContent = currentSurveyor;
    if (kstatAccountNameBadge) kstatAccountNameBadge.textContent = currentSurveyor;
    if (execSurveyorLabel) execSurveyorLabel.textContent = currentSurveyor;
    if (execSlotCountLabel) {
      if (isNuacPeaceInterview) {
        const maleCnt = fullDb.filter(i => i.gender === '남성' || i.genderRaw === '남').length;
        const femaleCnt = fullDb.filter(i => i.gender === '여성' || i.genderRaw === '여').length;
        execSlotCountLabel.textContent = `서울 ${total}건 · 남성 ${maleCnt}건 · 여성 ${femaleCnt}건 (Google Forms 원문 장착)`;
      } else if (isDigitalLiteracy6699) {
        const jakjeonCnt = fullDb.filter(i => String(i.loginCode || '') === '0201').length;
        const guwolCnt = fullDb.filter(i => String(i.loginCode || '') === '0501').length;
        execSlotCountLabel.textContent = `작전1동(0201) ${jakjeonCnt}명 · 구월1동(0501) ${guwolCnt}명 (총 ${total}명 장착)`;
      } else if (isEnergyTransportCommercial) {
        const taxiCnt = fullDb.filter(i => i.sectorCode === 'TAXI' || String(i.sectorLabel || '').includes('택시')).length;
        const frtCnt = fullDb.filter(i => i.sectorCode === 'FREIGHT' || String(i.sectorLabel || '').includes('화물')).length;
        execSlotCountLabel.textContent = `개인택시 ${taxiCnt}건 · 개인화물 ${frtCnt}건 (CAPI 바인딩 ${mappedSlots}/${total}건)`;
      } else if (isEnergyTransportPrivate) {
        const vanCnt = fullDb.filter(i => i.vehicleCategory === '승합').length;
        const truckCnt = fullDb.filter(i => i.vehicleCategory === '화물').length;
        execSlotCountLabel.textContent = `승합 ${vanCnt}건 · 화물 ${truckCnt}건 (서울12·인천18·경기16 총 ${total}건)`;
      } else if (isGallupAgriwork) {
        const ownerCnt = fullDb.filter(i => i.surveySubType === 'owner').length;
        const workerCnt = fullDb.filter(i => i.surveySubType === 'worker').length;
        execSlotCountLabel.textContent = `경영체 ${ownerCnt}건 · 근로자 ${workerCnt}건 (총 ${total}건 장착)`;
      } else if (isRelimForestry) {
        const effCnt = fullDb.filter(i => i.effectiveRole === '선정(유효)' || i.effectiveRole === '예비(선정대체)').length || 197;
        execSlotCountLabel.textContent = `유효목표 ${effCnt}건 / 전체 ${total}건 장착`;
      } else if (isKmacKbpi) {
        const seoulCnt = fullDb.filter(i => i.region === '서울').length;
        const incheonCnt = fullDb.filter(i => i.region === '인천').length;
        execSlotCountLabel.textContent = `서울 ${seoulCnt}명 · 인천 ${incheonCnt}명 (총 ${total}명 장착)`;
      } else if (isMetrixSeoul) {
        execSlotCountLabel.textContent = `2개 계정(2010·2016) ${total}개 사업체 장착`;
      } else if (isMetrix) {
        const closedCnt = fullDb.filter(i => i.isClosedBiz || String(i.bizStatus || '').includes('폐업') || i.quotaStatus === 'excluded').length;
        const uniqAccCnt = new Set(fullDb.map(i => i.surveyorId || i.loginId).filter(Boolean)).size || 4;
        execSlotCountLabel.textContent = `${uniqAccCnt}계정 ${total}건 (유효 ${total - closedCnt}건)`;
      } else if (isGallupReturnFarm) {
        execSlotCountLabel.textContent = `선정명단 ${total}명 장착`;
      } else if (isGlobalriLiteracy) {
        execSlotCountLabel.textContent = `진행중 대상자 ${total}명 장착`;
      } else if (isHrcEnergy) {
        const selCnt = fullDb.filter(i => i.selectionType === '선정').length;
        execSlotCountLabel.textContent = `선정 ${selCnt}건 / 전체 ${total}건`;
      } else {
        const slotPct = total > 0 ? Math.round((mappedSlots / total) * 100) : 0;
        execSlotCountLabel.textContent = `${mappedSlots}건 / ${total}건 (${slotPct}%)`;
      }
    }

    const quotaToolbarRow = document.querySelector('.quota-toolbar-row');
    if (quotaToolbarRow) {
      quotaToolbarRow.style.display = (isMetrix && total > 0) ? 'none' : '';
    }

    if (isAssoc) {
      if (detailsMarketbz) detailsMarketbz.classList.add('hidden');
      if (btnEnrichCampaign) btnEnrichCampaign.classList.add('hidden');
      if (btnToggleQuotaReplace) btnToggleQuotaReplace.classList.add('hidden');
      if (btnMountedExcelUpload) btnMountedExcelUpload.classList.add('hidden');

      if (total === 0) {
        if (assocBanner) assocBanner.classList.remove('hidden');
        if (quotaUnmountedGroup) quotaUnmountedGroup.classList.add('hidden');
        if (quotaMountedGroup) quotaMountedGroup.classList.add('hidden');
      } else {
        if (assocBanner) assocBanner.classList.add('hidden');
        if (quotaUnmountedGroup) quotaUnmountedGroup.classList.add('hidden');
        if (quotaMountedGroup) quotaMountedGroup.classList.remove('hidden');
      }
    } else if (isMetrix && total > 0) {
      if (assocBanner) assocBanner.classList.add('hidden');
      if (quotaUnmountedGroup) quotaUnmountedGroup.classList.add('hidden');
      if (quotaMountedGroup) quotaMountedGroup.classList.add('hidden');
      if (detailsMarketbz) detailsMarketbz.style.display = 'none';
    } else {
      if (assocBanner) assocBanner.classList.add('hidden');
      if (total > 0) {
        if (quotaUnmountedGroup) quotaUnmountedGroup.classList.toggle('hidden', !isQuotaReplaceOpen);
        if (quotaMountedGroup) quotaMountedGroup.classList.remove('hidden');
        if (detailsMarketbz) detailsMarketbz.style.display = 'none';
        if (btnEnrichCampaign) {
          if (isNuacPeaceInterview || isDigitalLiteracy6699 || isHrcEnergy || isGlobalriLiteracy || isGallupReturnFarm || isGallupAgriwork || isMetrixSeoul || isKmacKbpi || isRelimForestry || isEnergyTransportPrivate || isEnergyTransportCommercial) btnEnrichCampaign.classList.add('hidden');
          else btnEnrichCampaign.classList.remove('hidden');
        }
        if (btnMountedExcelUpload) {
          if (isNuacPeaceInterview || isDigitalLiteracy6699 || isHrcEnergy || isGlobalriLiteracy || isGallupReturnFarm || isGallupAgriwork || isMetrixSeoul || isMetrix || isKona || isKmacKbpi || isRelimForestry || isEnergyTransportPrivate || isEnergyTransportCommercial) {
            btnMountedExcelUpload.classList.add('hidden');
          } else {
            btnMountedExcelUpload.classList.remove('hidden');
          }
        }
        if (btnToggleQuotaReplace) btnToggleQuotaReplace.classList.remove('hidden');
      } else {
        isQuotaReplaceOpen = false;
        if (quotaUnmountedGroup) quotaUnmountedGroup.classList.remove('hidden');
        if (quotaMountedGroup) quotaMountedGroup.classList.add('hidden');
        if (detailsMarketbz) detailsMarketbz.style.display = 'block';
      }
    }

    // 테이블 헤더 동적 교체
    const quotaTableHead = document.getElementById('quota-table-head');
    renderQuotaTableHead({
      quotaTableHead,
      isNuacPeaceInterview,
      isDigitalLiteracy6699,
      isMetrixDisability,
      isPublicLangVulnerable,
      isDaanalUnfairTrade,
      isEnergyTransportCommercial,
      isEnergyTransportPrivate,
      isGallupAgriwork,
      isRelimForestry,
      isGallupReturnFarm,
      isGlobalriLiteracy,
      isHrcEnergy,
      isKona,
      isMetrix,
      isMetrixSeoul,
      isAssoc,
      isKmacKbpi
    });

    if (total === 0) {
      renderEmptyQuotaTableRow({
        quotaTableBody,
        isNuacPeaceInterview,
        isDigitalLiteracy6699,
        isMetrixDisability,
        isPublicLangVulnerable,
        isDaanalUnfairTrade,
        isEnergyTransportCommercial,
        isEnergyTransportPrivate,
        isGallupAgriwork,
        isRelimForestry,
        isGallupReturnFarm,
        isGlobalriLiteracy,
        isHrcEnergy,
        isKona,
        isMetrix,
        isMetrixSeoul,
        isAssoc,
        isKmacKbpi
      });
      return;
    }

    const { viewDb, matchedCount, hasSearchFilter } = buildFilteredQuotaView(fullDb);
    if (hasSearchFilter && matchedCount === 0) {
      if (isHrcEnergy) {
        renderHrcStep3MainUsePanel({
          db: fullDb,
          panelEl: document.getElementById('hrc-step3-mainuse-panel'),
          selectedHrcMainUses,
          checkedHrcSeqs,
          onSyncAll: () => {
            reRenderFull();
            updateButtonStates();
          },
          onTriggerBatchRun: (mode) => triggerBatchRun(mode)
        });
      }
      quotaTableBody.innerHTML = `
        <tr>
          <td colspan="20" class="empty-table-msg">
            <i class="fa-solid fa-magnifying-glass text-dim"></i> 검색어 "<strong>${escapeHtml(detailQuotaSearchQuery)}</strong>"와 일치하는 쿼터 행이 없습니다.
          </td>
        </tr>
      `;
      return;
    }

    // [민주평통 평화통일 100만 국민인터뷰 (Google Forms) 50건 테이블 + 구분자 분할 툴바 + 시트 동기화]
    if (isNuacPeaceInterview) {
      const axes = resolveSurveySegmentAxes('nuac_peace_interview', fullDb);
      if (axes.length > 0 && (!activeSegmentAxisId || !axes.some(a => a.id === activeSegmentAxisId))) {
        activeSegmentAxisId = axes[0].id;
      }
      renderNuacPeaceInterviewTable(viewDb, {
        quotaTableBody,
        checkedNuacSeqs,
        activeAxisId: activeSegmentAxisId,
        selectedSegments: selectedUniversalSegments,
        onAxisChange: (nextAxis) => {
          activeSegmentAxisId = nextAxis;
          reRenderFull();
          updateButtonStates();
        },
        onReRender: reRenderFull,
        onSelectionChange: () => {
          updateButtonStates();
        },
        onTriggerBatchRun: (mode) => triggerBatchRun(mode || 'selected'),
        onRunSingle: (seq) => runSingleNuacPeaceQuota(seq),
        onSyncSheet: String(currentCampaign?.googleSheetUrl || '').trim() ? (btnEl) => syncNuacPeaceSheetFromUi(btnEl) : null
      });
      updateButtonStates();
      return;
    }

    // [2026년 제2차 성인디지털문해능력 예비조사 - SNUM=6699 40명 테이블 + 구분자별 분할 툴바 + 포털 동기화]
    if (isDigitalLiteracy6699) {
      const axes = resolveSurveySegmentAxes('digital_literacy_6699', fullDb);
      if (axes.length > 0 && (!activeSegmentAxisId || !axes.some(a => a.id === activeSegmentAxisId))) {
        activeSegmentAxisId = axes[0].id;
      }
      renderDigitalLiteracy6699QuotaTable({
        db: viewDb,
        quotaTableBody,
        checkedLit6699Seqs,
        activeAxisId: activeSegmentAxisId,
        selectedSegments: selectedUniversalSegments,
        onAxisChange: (nextAxis) => {
          activeSegmentAxisId = nextAxis;
          reRenderFull();
          updateButtonStates();
        },
        onReRender: reRenderFull,
        onSelectionChange: () => {
          updateButtonStates();
        },
        onTriggerBatchRun: (mode) => triggerBatchRun(mode || 'selected'),
        onRunSingle: (seq) => runSingleDigitalLiteracy6699Quota(seq),
        onSyncPortal: (btnEl) => syncDigitalLiteracy6699PortalFromUi(btnEl)
      });
      updateButtonStates();
      return;
    }

    // [2026년 장애인 재난안전 실태조사 - 메트릭스 SNUM=666 44부 테이블 + 구분자별 분할 툴바]
    if (isMetrixDisability) {
      const axes = resolveSurveySegmentAxes('metrix_disability', fullDb);
      if (axes.length > 0 && (!activeSegmentAxisId || !axes.some(a => a.id === activeSegmentAxisId))) {
        activeSegmentAxisId = axes[0].id;
      }
      renderDisabilityQuotaTable({
        db: viewDb,
        quotaTableBody,
        checkedDisabilitySeqs,
        activeAxisId: activeSegmentAxisId,
        selectedSegments: selectedUniversalSegments,
        onAxisChange: (nextAxis) => {
          activeSegmentAxisId = nextAxis;
          reRenderFull();
          updateButtonStates();
        },
        onReRender: reRenderFull,
        onSelectionChange: () => {
          updateButtonStates();
        },
        onTriggerBatchRun: (mode) => triggerBatchRun(mode || 'selected'),
        onRunSingle: (seq) => runSingleDisabilityQuota(seq)
      });
      updateButtonStates();
      return;
    }

    // [2026 취약계층 공공언어 이해도 및 소통 환경 실태조사 - 6211/5131 테이블 + 구분자별 분할 툴바]
    if (isPublicLangVulnerable) {
      const axes = resolveSurveySegmentAxes('public_lang_vulnerable', fullDb);
      if (axes.length > 0 && (!activeSegmentAxisId || !axes.some(a => a.id === activeSegmentAxisId))) {
        activeSegmentAxisId = axes[0].id;
      }
      renderPublicLangQuotaTable({
        db: viewDb,
        quotaTableBody,
        checkedPublicLangSeqs,
        activeAxisId: activeSegmentAxisId,
        selectedSegments: selectedUniversalSegments,
        onAxisChange: (nextAxis) => {
          activeSegmentAxisId = nextAxis;
          reRenderFull();
          updateButtonStates();
        },
        onReRender: reRenderFull,
        onSelectionChange: () => {
          updateButtonStates();
        },
        onTriggerBatchRun: (mode) => triggerBatchRun(mode || 'selected'),
        onRunSingle: (seq) => runSinglePublicLangQuota(seq)
      });
      updateButtonStates();
      return;
    }

    // [2026년 소상공인 불공정거래 실태조사 - Daanal 88건/85건 테이블 + 구분자별 분할 툴바]
    if (isDaanalUnfairTrade) {
      const axes = resolveSurveySegmentAxes('daanal_unfair_trade', fullDb);
      if (axes.length > 0 && (!activeSegmentAxisId || !axes.some(a => a.id === activeSegmentAxisId))) {
        activeSegmentAxisId = axes[0].id;
      }
      renderDaanalUnfairQuotaTable({
        db: viewDb,
        quotaTableBody,
        checkedDaanalSeqs,
        activeAxisId: activeSegmentAxisId,
        selectedSegments: selectedUniversalSegments,
        onAxisChange: (nextAxis) => {
          activeSegmentAxisId = nextAxis;
          reRenderFull();
          updateButtonStates();
        },
        onReRender: reRenderFull,
        onSelectionChange: () => {
          updateButtonStates();
        },
        onTriggerBatchRun: (mode) => triggerBatchRun(mode || 'selected'),
        onRunSingle: (seq) => runSingleDaanalQuota(seq)
      });
      updateButtonStates();
      return;
    }

    // [2026년 에너지총조사 수송부문 실태조사 - 영업용 개인택시·화물 23건 테이블 + GIFT CAPI 바인딩 툴바]
    if (isEnergyTransportCommercial) {
      const axes = resolveSurveySegmentAxes('energy_transport_commercial', fullDb);
      if (axes.length > 0 && (!activeSegmentAxisId || !axes.some(a => a.id === activeSegmentAxisId))) {
        activeSegmentAxisId = axes[0].id;
      }
      renderEnergyTransportCommercialQuotaTable({
        db: viewDb,
        quotaTableBody,
        checkedEtcSeqs,
        activeAxisId: activeSegmentAxisId,
        selectedSegments: selectedUniversalSegments,
        onAxisChange: (nextAxis) => {
          activeSegmentAxisId = nextAxis;
          reRenderFull();
          updateButtonStates();
        },
        onReRender: reRenderFull,
        onSelectionChange: () => {
          updateButtonStates();
        },
        onTriggerBatchRun: (mode) => triggerBatchRun(mode || 'selected'),
        onRunSingle: (seq) => runSingleEnergyTransportCommercialQuota(seq),
        onBindCapiUrls: (seq) => openBindCommercialCapiModal(seq)
      });
      updateButtonStates();
      return;
    }

    // [2026년 에너지총조사 수송부문 실태조사 - 자가용·관용차 46건 테이블 + 구분자별 분할 툴바]
    if (isEnergyTransportPrivate) {
      const axes = resolveSurveySegmentAxes('energy_transport_private', fullDb);
      if (axes.length > 0 && (!activeSegmentAxisId || !axes.some(a => a.id === activeSegmentAxisId))) {
        activeSegmentAxisId = axes[0].id;
      }
      renderEnergyTransportQuotaTable({
        db: viewDb,
        quotaTableBody,
        checkedEtpSeqs,
        activeAxisId: activeSegmentAxisId,
        selectedSegments: selectedUniversalSegments,
        onAxisChange: (nextAxis) => {
          activeSegmentAxisId = nextAxis;
          reRenderFull();
          updateButtonStates();
        },
        onReRender: reRenderFull,
        onSelectionChange: () => {
          updateButtonStates();
        },
        onTriggerBatchRun: (mode) => triggerBatchRun(mode || 'selected'),
        onRunSingle: (seq) => runSingleEnergyTransportQuota(seq),
        onSyncPortal: () => syncEnergyTransportPortal()
      });
      updateButtonStates();
      return;
    }

    // [한국갤럽 2025년 기준 농업고용인력 실태조사 (경영체 88 + 내국인근로자 39 = 127건) 테이블 + 구분자 선택 툴바]
    if (isGallupAgriwork) {
      if (!agriworkSelectionInitialized && fullDb.length > 0) {
        agriworkSelectionInitialized = true;
        // Rule 11: 대량 일괄 구동 방지를 위해 초기 0건 선택 상태로 시작 (빠른 구분 버튼 또는 STEP 3 구분자 카드 선택)
      }
      renderGallupAgriworkQuotaTable({
        db: viewDb,
        quotaTableBody,
        checkedAgriworkSeqs,
        completed,
        onReRender: reRenderFull,
        onSelectionChange: () => updateButtonStates(),
        onTriggerBatchRun: (mode) => triggerBatchRun(mode || 'selected'),
        onSyncPortal: () => syncGallupAgriworkPortal()
      });
      updateButtonStates();
      return;
    }

    // [2025년 기준 산림·정원산업조사 선정·예비 표본 테이블 + 구분자별 분할 툴바]
    if (isRelimForestry) {
      const axes = resolveSurveySegmentAxes('relim_forestry', fullDb);
      if (axes.length > 0 && (!activeSegmentAxisId || !axes.some(a => a.id === activeSegmentAxisId))) {
        activeSegmentAxisId = axes[0].id;
      }
      renderRelimForestryQuotaTable({
        db: viewDb,
        quotaTableBody,
        checkedRelimSeqs,
        activeAxisId: activeSegmentAxisId,
        selectedSegments: selectedUniversalSegments,
        onAxisChange: (nextAxis) => {
          activeSegmentAxisId = nextAxis;
          reRenderFull();
          updateButtonStates();
        },
        onReRender: reRenderFull,
        onSelectionChange: () => {
          updateButtonStates();
        },
        onTriggerBatchRun: (mode) => triggerBatchRun(mode || 'selected'),
        onRunSingle: (seq) => runSingleRelimQuota(seq),
        onSyncSheet: () => syncRelimForestrySheet()
      });
      updateButtonStates();
      return;
    }

    // [KMAC 2027년 한국산업의브랜드파워(K-BPI) 150명 표본 테이블 + 구분자별 분할 툴바]
    if (isKmacKbpi) {
      const axes = resolveSurveySegmentAxes('kmac_kbpi', fullDb);
      if (axes.length > 0 && (!activeSegmentAxisId || !axes.some(a => a.id === activeSegmentAxisId))) {
        activeSegmentAxisId = axes[0].id;
      }
      renderKmacKbpiQuotaTable({
        db: viewDb,
        quotaTableBody,
        checkedKbpiSeqs,
        activeAxisId: activeSegmentAxisId,
        selectedSegments: selectedUniversalSegments,
        onAxisChange: (nextAxis) => {
          activeSegmentAxisId = nextAxis;
          reRenderFull();
          updateButtonStates();
          refreshKbpiGuideIfMounted();
        },
        onReRender: reRenderFull,
        onSelectionChange: () => {
          updateButtonStates();
          refreshKbpiGuideIfMounted();
        },
        onTriggerBatchRun: (mode) => triggerBatchRun(mode || 'selected'),
        onFinalizePilotWait: (pilotSeqs) => {
          if (!Array.isArray(pilotSeqs) || pilotSeqs.length === 0) return;
          checkedKbpiSeqs.clear();
          pilotSeqs.forEach(s => checkedKbpiSeqs.add(Number(s)));
          if (checkSafetyGuard) checkSafetyGuard.checked = false;
          reRenderFull();
          updateButtonStates();
          triggerBatchRun('selected');
        },
        onScanBrands: (opts) => triggerKbpiBrandScan(opts),
        onRunSingle: (seq) => runSingleKbpiQuota(seq),
        onToggleCategoryExp: (seq, slot) => toggleKbpiCategoryExp(seq, slot),
        onSyncFromSheet: () => syncKbpiSheet('pull')
      });
      updateButtonStates();
      return;
    }

    const existingSeoulBar = document.getElementById('seoul-panel-step1-check-bar');
    if (!isMetrixSeoul && existingSeoulBar) {
      existingSeoulBar.style.display = 'none';
    }

    // [서울시 소상공인 사업체 패널조사(5차) 2개 계정(2010·2016) 테이블 + 구글 시트 연동 툴바]
    if (isMetrixSeoul) {
      if (!seoulSelectionInitialized && fullDb.length > 0) {
        seoulSelectionInitialized = true;
        fullDb.forEach((item, idx) => {
          const seq = Number(item.index || item.seq || (idx + 1));
          const isDone = (item.quotaStatus === 'completed' || String(item.status || '').includes('완료(100%)') || item.status === '완료');
          const isWait99 = (item.quotaStatus === 'pilot_done' || String(item.status || '').includes('99%') || String(item.quotaStatus || '').includes('99%'));
          if (!isDone && !isWait99) {
            checkedSeoulSeqs.add(seq);
          }
        });
      }

      renderMetrixSeoulQuotaTable({
        db: viewDb,
        quotaTableBody,
        campId,
        googleSheetUrl: currentCampaign?.googleSheetUrl,
        checkedSeoulSeqs,
        onReRender: reRenderFull,
        onTriggerBatchRun: () => triggerBatchRun(),
        onSyncGoogleSheet: async () => {
          const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/sync-seoul-panel-sheet`, { method: 'POST' });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(data.error || '구글 스프레드시트 동기화 실패');
          appendLog('success', `✅ [구글 스프레드시트 동기화] ${data.message}`);
          showToast(data.message, 'success');
        }
      });
      return;
    }

    const existingGallupBar = document.getElementById('gallup-step1-check-bar');
    if (!isGallupReturnFarm && existingGallupBar) {
      existingGallupBar.style.display = 'none';
    }

    // [한국갤럽 2026년 귀농귀촌 실태조사(귀농) 15개 컬럼 테이블 렌더링 + 체크박스 선택 바]
    if (isGallupReturnFarm) {
      if (!gallupSelectionInitialized && fullDb.length > 0) {
        gallupSelectionInitialized = true;
        fullDb.forEach((item, idx) => {
          const seq = Number(item.index || item.seq || (idx + 1));
          const isDone = (item.quotaStatus === 'completed' || item.status === '조사완료');
          const isPilotWait = (item.quotaStatus === 'pilot_done' || String(item.status || '').includes('완료직전'));
          if (!isDone && !isPilotWait) {
            checkedGallupSeqs.add(seq);
          }
        });
      }

      renderGallupQuotaTable({
        db: viewDb,
        quotaTableBody,
        checkedGallupSeqs,
        completed,
        onReRender: reRenderFull,
        onTriggerBatchRun: () => triggerBatchRun()
      });
      return;
    }

    // [글로벌리서치 제5차 성인문해능력조사 15개 컬럼 테이블 렌더링 + 체크박스 선택 바]
    const existingCheckBar = document.getElementById('globalri-step1-check-bar');
    if (!isGlobalriLiteracy && existingCheckBar) {
      existingCheckBar.style.display = 'none';
    }

    if (isGlobalriLiteracy) {
      if (!globalriSelectionInitialized && fullDb.length > 0) {
        globalriSelectionInitialized = true;
        const guidedUncompleted = fullDb.filter(item => item.guideApplied && item.quotaStatus !== 'completed' && item.status !== '완료');
        if (guidedUncompleted.length > 0) {
          guidedUncompleted.forEach((item, idx) => checkedGlobalriSeqs.add(Number(item.index || item.seq || (idx + 1))));
        } else {
          fullDb.forEach((item, idx) => {
            const seq = Number(item.index || item.seq || (idx + 1));
            const isDone = (item.quotaStatus === 'completed' || item.status === '완료');
            if (!isDone && resolveGlobalriAgeGroupKey(item) === 'age20') {
              checkedGlobalriSeqs.add(seq);
            }
          });
        }
      }

      renderGlobalriQuotaTable({
        db: viewDb,
        quotaTableBody,
        checkedGlobalriSeqs,
        globalriAgePolicies: globalriCtrl.getPolicies(),
        blueprintStageGrid,
        onReRender: reRenderFull,
        onRenderGlobalriAgeGroupCards: () => globalriCtrl.renderGlobalriAgeGroupCards(),
        onApplyGlobalriQuickCheck: (mode, list) => globalriCtrl.applyGlobalriQuickCheck(mode, list),
        onRebuildGlobalriAgeGroupStats: (list) => globalriCtrl.rebuildGlobalriAgeGroupStats(list),
        onTriggerBatchRun: () => triggerBatchRun()
      });
      return;
    }

    const existingHrcBar = document.getElementById('hrc-step1-guide-bar');
    if (!isHrcEnergy && existingHrcBar) {
      existingHrcBar.style.display = 'none';
    }

    // [한국리서치 TAPI 2025년 기준 에너지총조사 건물 부문 테이블 렌더링 + [주 용도] 구분 선택]
    if (isHrcEnergy) {
      if (!hrcSelectionInitialized && fullDb.length > 0) {
        hrcSelectionInitialized = true;
        const hasMixedPhones = fullDb.some(it => it?.selectionType === '선정' && !hasHrcPhone(it));
        fullDb.forEach((item, idx) => {
          const seq = Number(item.index || item.seq || (idx + 1));
          if (!isHrcItemDone(item) && !isHrcItemExcluded(item) && item.selectionType === '선정' && (!hasMixedPhones || hasHrcPhone(item))) {
            checkedHrcSeqs.add(seq);
          }
        });
      }

      renderHrcEnergyQuotaTable({
        db: viewDb,
        quotaTableBody,
        campId,
        googleSheetUrl: currentCampaign?.googleSheetUrl || '',
        checkedHrcSeqs,
        selectedHrcMainUses,
        onReRender: reRenderFull,
        onSelectionChange: () => {
          updateButtonStates();
        },
        onTriggerBatchRun: (mode) => triggerBatchRun(mode),
        onSyncFromSheet: () => syncHrcGoogleSheet(),
        onSaveGuide: async ({ targetSeqs, t41Codes, b11Codes, ehpUnitKw }) => {
          try {
            const res = await fetch(`/api/campaigns/${campId}/hrc-quota-guide`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ targetSeqs, t41Codes, b11Codes, ehpUnitKw })
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || '가이드 저장 실패');
            if (currentCampaign && Array.isArray(data.quotaDatabase)) {
              currentCampaign.quotaDatabase = data.quotaDatabase;
              renderQuotaTable(currentCampaign.quotaDatabase);
            }
            appendLog('success', `✅ [쿼터별 가이드 저장 완료] ${data.message}`);
            showToast(data.message, 'success');
          } catch (err) {
            appendLog('error', `❌ [쿼터별 가이드 저장 오류] ${err.message}`);
            showToast('가이드 저장 오류: ' + err.message, 'error');
          }
        }
      });

      renderHrcStep3MainUsePanel({
        db: fullDb,
        panelEl: document.getElementById('hrc-step3-mainuse-panel'),
        selectedHrcMainUses,
        checkedHrcSeqs,
        onSyncAll: () => {
          reRenderFull();
          updateButtonStates();
        },
        onTriggerBatchRun: (mode) => triggerBatchRun(mode)
      });

      const isCurrentlyRunning = currentCampaign?.status === 'running' || statusIndicator?.classList.contains('running');
      syncQuickActionBatchButtons(Boolean(isCurrentlyRunning));
      return;
    }

    // [코나체인 화성특례시 청소년 설문 전용 9개 컬럼 테이블 렌더링]
    if (isKona) {
      renderKonaQuotaTable({ db: viewDb, quotaTableBody });
      return;
    }

    const existingMetrixBar = document.getElementById('metrix-622-step1-check-bar');
    if (!isMetrix && existingMetrixBar) {
      existingMetrixBar.style.display = 'none';
    }

    // [메트릭스 경기도 소상공인 패널 5계정 통합 테이블 렌더링]
    if (isMetrix) {
      if (!metrixSelectionInitialized && fullDb.length > 0) {
        metrixSelectionInitialized = true;
        // 최초 진입 시 전체 미완료 항목 자동 체크를 수행하지 않고 0건 선택 상태에서 시작 (선택된 업체만 실행 보장)
      }

      renderMetrixQuotaTable({
        db: viewDb,
        quotaTableBody,
        campId,
        googleSheetUrl: currentCampaign?.googleSheetUrl,
        metrixPolicy: metrixPolicyState || currentCampaign?.masterBaseline?.policy || {},
        checkedMetrixSeqs,
        onReRender: reRenderFull,
        onSelectionChange: () => updateButtonStates(),
        onTriggerBatchRun: (mode) => triggerBatchRun(mode || 'selected'),
        onSyncMetrix622: async () => {
          const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/sync-metrix-622`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ checkClosedBiz: true })
          });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(data.error || '전계정·구글시트·폐업조회 동기화 실패');
          appendLog('success', `✅ [경기도 소상공인 통합 동기화] ${data.message}`);
          await loadCampaign();
          await loadBlueprint();
          showToast(data.message, 'success');
        },
        onToggleClosedBiz: async (seqOrPayload, isClosedBizArg, excelPhoneArg) => {
          try {
            const payload = (seqOrPayload && typeof seqOrPayload === 'object')
              ? { ...seqOrPayload }
              : { index: seqOrPayload, seq: seqOrPayload };
            if (payload.index === undefined && payload.seq !== undefined) payload.index = payload.seq;
            if (isClosedBizArg !== null && isClosedBizArg !== undefined) payload.isClosedBiz = isClosedBizArg;
            if (excelPhoneArg !== undefined) payload.excelPhone = excelPhoneArg;
            const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/toggle-closed-biz`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(payload)
            });
            const data = await res.json();
            if (!res.ok || !data.success) throw new Error(data.error || '업데이트 실패');
            if (currentCampaign && Array.isArray(data.quotaDatabase)) {
              currentCampaign.quotaDatabase = data.quotaDatabase;
              if (payload.isClosedBiz === true) checkedMetrixSeqs.delete(Number(payload.index || payload.seq));
              renderCampaignDetails(currentCampaign);
            }
            appendLog('info', `✓ ${data.message}`);
          } catch (err) {
            appendLog('error', `업데이트 실패: ${err.message}`);
            showToast('업데이트 실패: ' + err.message, 'error');
          }
        }
      });
      updateButtonStates();
      return;
    }

    // [상인회 전용 10개 컬럼 테이블 렌더링]
    if (isAssoc) {
      renderAssocQuotaTable({
        db: viewDb,
        quotaTableBody,
        currentCampaign,
        currentSurveyor,
        campId,
        onCampaignUpdated: (updatedCampaign) => {
          currentCampaign = updatedCampaign;
          renderCampaignDetails(currentCampaign);
        }
      });
      return;
    }

    quotaTableBody.innerHTML = viewDb.map((item, idx) => {
      const seq = item.index || item.seq || (idx + 1);
      const st = item.quotaStatus || 'ready';
      let statusHtml = '<span class="badge-status ready">대기</span>';

      if (st === 'pilot_done') {
        statusHtml = '<span class="badge-status pilot">검증완료</span>';
      } else if (st === 'completed') {
        statusHtml = '<span class="badge-status success">조사표 완료</span>';
      } else if (st === 'running') {
        statusHtml = '<span class="badge-status running">실행 중</span>';
      } else if (st === 'error') {
        statusHtml = '<span class="badge-status error">오류</span>';
      }

      // 조사원 평가 상태 배지
      if (item.evalStatus === 'completed' || item.evalCompleted) {
        statusHtml += `<div class="eval-status-badge badge-eval-done"><i class="fa-solid fa-clipboard-check"></i> 평가 완료</div>`;
      } else if (st === 'completed' || st === 'pilot_done') {
        statusHtml += `<div class="eval-status-badge badge-eval-wait"><i class="fa-solid fa-clock"></i> 평가 대기</div>`;
      }

      const indLabel = getIndustryBadgeText(item.industry || item.handledItems);
      const hasCeo = item.ceoName && String(item.ceoName).trim() !== '' && item.ceoName !== 'null';
      const hasPhone = item.phone && String(item.phone).trim() !== '' && item.phone !== 'null';
      const hasMainProducts = item.mainProducts && String(item.mainProducts).trim() !== '' && item.mainProducts !== 'null';
      const addrVal = item.address ? (item.address.length > 28 ? item.address.slice(0, 28) + '...' : item.address) : '-';

      let slotTag = '';
      if (item.slotUrl) {
        const slotLabel = item.slotIndex ? `슬롯 #${item.slotIndex} ${escapeHtml(item.slotExtra || '')}` : '슬롯 매핑됨';
        const kidSuffix = item.ranId ? ` (${escapeHtml(item.ranId)})` : '';
        slotTag = `<div class="quota-slot-badge font-mono" data-slot-seq="${seq}" title="클릭하여 이 점포의 슬롯 URL 확인/수정: ${escapeHtml(item.slotUrl)}"><i class="fa-solid fa-link"></i> ${slotLabel}${kidSuffix}</div>`;
      } else {
        slotTag = `<div class="quota-slot-badge unmapped font-mono" data-slot-seq="${seq}" title="클릭하여 이 점포의 슬롯 URL 직접 입력/매핑"><i class="fa-solid fa-triangle-exclamation"></i> 슬롯 미매핑 (클릭하여 입력)</div>`;
      }

      return `
        <tr data-row-idx="${seq}">
          <td class="text-center font-mono font-bold">${seq}</td>
          <td class="editable-quota-cell" data-idx="${seq}" data-field="companyName" title="클릭하여 상호 수정">
            <strong>${escapeHtml(item.companyName || '-')}</strong>
            ${slotTag}
          </td>
          <td class="editable-quota-cell" data-idx="${seq}" data-field="industry" title="클릭하여 업종 수정">
            <span class="quota-ind-badge">${escapeHtml(indLabel)}</span>
          </td>
          <td class="editable-quota-cell font-mono" data-idx="${seq}" data-field="bizNumber" title="클릭하여 사업자번호 수정">
            <code>${escapeHtml(item.bizNumber || '-')}</code>
          </td>
          <td class="editable-quota-cell" data-idx="${seq}" data-field="ceoName" title="클릭하여 대표자이름 수정">
            ${hasCeo ? `<span class="ceo-name-text">${escapeHtml(item.ceoName)}</span>${item.isCeoEnriched ? ' <span class="badge-enriched">보강</span>' : ''}` : '<span class="cell-placeholder"><i class="fa-solid fa-pen"></i> 입력</span>'}
          </td>
          <td class="text-center col-gender editable-quota-cell" data-idx="${seq}" data-field="ceoGender" title="클릭하여 성별 수정">
            ${item.ceoGender ? `<span class="badge-gender ${item.ceoGender === '남' ? 'male' : 'female'}">${escapeHtml(item.ceoGender)}</span>` : '<span class="cell-placeholder"><i class="fa-solid fa-pen"></i> 입력</span>'}
          </td>
          <td class="text-center col-age editable-quota-cell" data-idx="${seq}" data-field="ceoAge" title="클릭하여 나이 수정">
            ${item.ceoAge ? `<span class="badge-age font-mono">${escapeHtml(String(item.ceoAge).replace(/세$/, ''))}세</span>` : '<span class="cell-placeholder"><i class="fa-solid fa-pen"></i> 입력</span>'}
          </td>
          <td class="editable-quota-cell font-mono" data-idx="${seq}" data-field="phone" title="클릭하여 연락처 수정">
            ${hasPhone ? `${escapeHtml(item.phone)}${item.isPhoneEnriched ? ' <span class="badge-enriched">보강</span>' : ''}` : '<span class="cell-placeholder"><i class="fa-solid fa-pen"></i> 입력</span>'}
          </td>
          <td class="editable-quota-cell font-mono" data-idx="${seq}" data-field="openDate" title="클릭하여 개업연월 수정">
            ${escapeHtml(item.openDate || '-')}
          </td>
          <td class="editable-quota-cell" data-idx="${seq}" data-field="address" title="${escapeHtml(item.address || '클릭하여 주소 수정')}">
            ${escapeHtml(addrVal)}
          </td>
          <td class="editable-quota-cell" data-idx="${seq}" data-field="handledItems" title="클릭하여 취급품목 수정">
            <span class="badge-quota-type b2b">${escapeHtml(item.handledItems || '-')}</span>
          </td>
          <td class="editable-quota-cell" data-idx="${seq}" data-field="mainProducts" title="클릭하여 주요품목 입력/수정">
            ${hasMainProducts ? `<span class="badge-main-product">${escapeHtml(item.mainProducts)}</span>` : '<span class="cell-placeholder"><i class="fa-solid fa-pen"></i> 입력</span>'}
          </td>
          <td class="text-center">${statusHtml}</td>
        </tr>
      `;
    }).join('');
  }

  function extractStandardIndustry(raw) {
    if (!raw) return '기타소매';
    const s = String(raw);
    if (s.includes('농산물')) return '농산물';
    if (s.includes('축산물')) return '축산물';
    if (s.includes('수산물')) return '수산물';
    if (s.includes('가공식품')) return '가공식품';
    if (s.includes('의류')) return '의류신발';
    if (s.includes('가정용품')) return '가정용품';
    if (s.includes('음식점')) return '음식점업';
    if (s.includes('기타소매')) return '기타소매';
    if (s.includes('근린상권')) return '근린상권';
    return s.split(' ')[0] || '기타소매';
  }

  function getIndustryBadgeText(raw) {
    if (!raw) return '기타';
    const s = String(raw);
    if (s.includes('농산물')) return '🌾 농산물';
    if (s.includes('축산물')) return '🥩 축산물';
    if (s.includes('수산물')) return '🐟 수산물';
    if (s.includes('가공식품')) return '🍱 가공식품';
    if (s.includes('의류')) return '👗 의류신발';
    if (s.includes('가정용품')) return '🏠 가정용품';
    if (s.includes('음식점')) return '🍽️ 음식점업';
    if (s.includes('기타소매')) return '🛒 기타소매';
    if (s.includes('근린상권')) return '💈 근린상권';
    return '🏷️ ' + s.split(' ')[0];
  }

  // ------------------------------------------------------------------------
  // 3-1. 쿼터 테이블 인라인 편집 (대표자이름, 성별, 나이, 주요품목 등 전체 지원) 및 실시간 동기화
  // ------------------------------------------------------------------------
  quotaTableBody.addEventListener('click', async (e) => {
    const metrixPilotBtn = e.target.closest('.btn-row-pilot-metrix');
    if (metrixPilotBtn) {
      e.stopPropagation();
      const targetSeq = parseInt(metrixPilotBtn.getAttribute('data-seq'), 10);
      if (!targetSeq || !currentCampaign || !Array.isArray(currentCampaign.quotaDatabase)) return;
      const targetItem = currentCampaign.quotaDatabase.find(b => Number(b.index || b.seq) === Number(targetSeq));
      if (!targetItem) return;
      if (targetItem.isClosedBiz || String(targetItem.bizStatus || '').includes('폐업') || targetItem.quotaStatus === 'excluded') {
        alert(`⚠️ #${targetSeq} "${targetItem.companyName}" 사업체는 폐업 제외 대상이므로 설문을 실행할 수 없습니다.`);
        return;
      }

      const surveyUrl = targetItem.surveyUrl || targetItem.slotUrl || currentCampaign?.guidelineConfig?.surveyUrl || 'https://survey.metrix.co.kr/Contact/?SNUM=622';
      if (inputSurveyUrl) inputSurveyUrl.value = surveyUrl;

      try {
        setRunningState(true);
        openMonitorDrawer();
        resetTimelineChips();
        appendLog('info', `🎯 [경기도 소상공인 패널 단건 실행] #${targetSeq} "${targetItem.companyName}" (UID=${targetItem.uid}, 조사원=${targetItem.surveyorId || '강영미'}) [컨택] 클릭 ➔ 휴대폰(${targetItem.excelPhone || targetItem.phone || ''}) 저장 ➔ [설문참여] ➔ Step 119(98% 안전 대기)를 시작합니다...`);
        await saveBaseline(false);

        const res = await fetch(`/api/campaigns/${campId}/pilot-run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            surveyUrl,
            quotaIndex: targetSeq
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '단건 실행 실패');
        appendLog('success', data.message);
      } catch (err) {
        appendLog('error', `단건 실행 실패: ${err.message}`);
        setRunningState(false);
      }
      return;
    }

    const seoulPilotBtn = e.target.closest('.btn-row-pilot-seoul');
    if (seoulPilotBtn) {
      e.stopPropagation();
      const targetSeq = parseInt(seoulPilotBtn.getAttribute('data-seq'), 10);
      if (!targetSeq || !currentCampaign || !Array.isArray(currentCampaign.quotaDatabase)) return;
      const targetItem = currentCampaign.quotaDatabase.find(b => Number(b.index || b.seq) === Number(targetSeq));
      if (!targetItem) return;

      const surveyUrl = targetItem.surveyUrl || targetItem.slotUrl || currentCampaign?.guidelineConfig?.surveyUrl || 'https://metrix.svybx.kr/sp7/S21401by41s3/mlist.asp';
      if (inputSurveyUrl) inputSurveyUrl.value = surveyUrl;

      try {
        setRunningState(true);
        openMonitorDrawer();
        resetTimelineChips();
        appendLog('info', `🎯 [서울시 소상공인 패널조사 단건 99% 실행] #${targetSeq} "${targetItem.companyName}" (resid=${targetItem.resid || targetItem.uid}, 계정=${targetItem.accountKey || '2010'}) svyA115.asp(99% 동의서)까지 안전 진행 및 구글 스프레드시트 자동 기록을 시작합니다...`);
        await saveBaseline(false);

        const res = await fetch(`/api/campaigns/${campId}/pilot-run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            surveyUrl,
            quotaIndex: targetSeq
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '단건 실행 실패');
        appendLog('success', data.message);
      } catch (err) {
        appendLog('error', `단건 실행 실패: ${err.message}`);
        setRunningState(false);
      }
      return;
    }


    const agriworkPilotBtn = e.target.closest('.btn-row-pilot-agriwork');
    if (agriworkPilotBtn) {
      e.stopPropagation();
      const targetSeq = parseInt(agriworkPilotBtn.getAttribute('data-seq'), 10);
      if (!targetSeq || !currentCampaign || !Array.isArray(currentCampaign.quotaDatabase)) return;
      const targetItem = currentCampaign.quotaDatabase.find(b => Number(b.index || b.seq) === Number(targetSeq));
      if (!targetItem) return;

      const surveyUrl = targetItem.surveyUrl || targetItem.slotUrl || currentCampaign?.guidelineConfig?.surveyUrl || 'https://agriwork.gallup.co.kr/survey/login.asp';
      if (inputSurveyUrl) inputSurveyUrl.value = surveyUrl;
      const isSafeWait = Boolean(checkSafetyGuard?.checked);
      if (!isSafeWait) {
        const subTypeText = targetItem.surveySubType === 'worker' ? '내국인 근로자 설문' : '경영체 설문';
        if (!confirm(`[2025년 농업고용인력 실태조사 - 단건 100% 조사완료]\n#${targetSeq} [${subTypeText}] "${targetItem.name}" (리스트ID: ${targetItem.listId} · ${targetItem.surveyorName || ''})\n\n시트 정합 시나리오 입력 · 기존 서명 보존 + 자동 서명 · GPS 주입 후 최종 [조사완료] 버튼까지 클릭하여 100% 제출 완료합니다. 실행하시겠습니까?`)) {
          return;
        }
      }

      try {
        setRunningState(true);
        openMonitorDrawer();
        resetTimelineChips();
        appendLog('info', `🎯 [농업고용인력 단건 실행] #${targetSeq} "${targetItem.name}" (${targetItem.surveySubTypeLabel || '경영체'} · ID: ${targetItem.uid || targetItem.listId} · 면접원: ${targetItem.surveyorName || ''}) 시트 기초값 정합 응답 · 서명 · GPS 주입 후 ${isSafeWait ? 'Page LAST 완료직전 대기' : '최종 [조사완료] 100% 제출'}를 진행합니다...`);
        await saveBaseline(false);

        const res = await fetch(`/api/campaigns/${campId}/pilot-run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            surveyUrl,
            quotaIndex: targetSeq,
            safetyGuard: isSafeWait
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '단건 실행 실패');
        appendLog('success', data.message);
      } catch (err) {
        appendLog('error', `단건 실행 실패: ${err.message}`);
        setRunningState(false);
      }
      return;
    }

    const gallupPilotBtn = e.target.closest('.btn-row-pilot-gallup');
    if (gallupPilotBtn) {
      e.stopPropagation();
      const targetSeq = parseInt(gallupPilotBtn.getAttribute('data-seq'), 10);
      if (!targetSeq || !currentCampaign || !Array.isArray(currentCampaign.quotaDatabase)) return;
      const targetItem = currentCampaign.quotaDatabase.find(b => Number(b.index || b.seq) === Number(targetSeq));
      if (!targetItem) return;

      const surveyUrl = targetItem.surveyUrl || targetItem.slotUrl || currentCampaign?.guidelineConfig?.surveyUrl || 'https://rs.gallup.co.kr/webApp/response/ResponseIdStart_20263603.asp?p_vr_no=317729C6AC&p_intrvw_id=076_000009&p_intrvw_nm=%EB%B0%B1%EC%98%81%EC%9E%90&p_rspns_mthd=P&p_mode=W';
      if (inputSurveyUrl) inputSurveyUrl.value = surveyUrl;

      try {
        setRunningState(true);
        openMonitorDrawer();
        resetTimelineChips();
        appendLog('info', `🎯 [한국갤럽 귀농실태조사 단건 실행] #${targetSeq} "${targetItem.name || targetItem.ceoName}" (가구 ID: ${targetItem.id} · ${targetItem.eupMyeon || ''}) 홍천군 GPS 주입 · 방문기록 검증 · 전자서명 다변화 · Page 118 완료 직전까지 자동 진행합니다...`);
        await saveBaseline(false);

        const res = await fetch(`/api/campaigns/${campId}/pilot-run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            surveyUrl,
            quotaIndex: targetSeq
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '단건 실행 실패');
        appendLog('success', data.message);
      } catch (err) {
        appendLog('error', `단건 실행 실패: ${err.message}`);
        setRunningState(false);
      }
      return;
    }

    const rowPilotBtn = e.target.closest('.btn-row-pilot-globalri');
    if (rowPilotBtn) {
      e.stopPropagation();
      const targetSeq = parseInt(rowPilotBtn.getAttribute('data-seq'), 10);
      if (!targetSeq || !currentCampaign || !Array.isArray(currentCampaign.quotaDatabase)) return;
      const targetItem = currentCampaign.quotaDatabase.find(b => Number(b.index || b.seq) === Number(targetSeq));
      if (!targetItem) return;

      const surveyUrl = targetItem.householdUrl || targetItem.slotUrl || targetItem.surveyUrl || 'https://gift.globalri.it/login';
      if (inputSurveyUrl) inputSurveyUrl.value = surveyUrl;

      try {
        setRunningState(true);
        openMonitorDrawer();
        resetTimelineChips();
        appendLog('info', `🎯 [성인문해능력조사 Part C 자동 실행 시작] #${targetSeq} "${targetItem.memberName || targetItem.ceoName}" (LID ${targetItem.lid} · ${targetItem.ageGroupLabel || ''}) Part A ~ Part C 채점 저장 후 D1에서 수기 진행을 위해 자동 정지합니다...`);
        await saveBaseline(false);

        const res = await fetch(`/api/campaigns/${campId}/pilot-run`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            surveyUrl,
            quotaIndex: targetSeq
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '파일럿 실행 실패');
        appendLog('success', data.message);
      } catch (err) {
        appendLog('error', `파일럿 실행 실패: ${err.message}`);
        setRunningState(false);
      }
      return;
    }

    handleEditableQuotaCellClick(e, {
      getCurrentCampaign: () => currentCampaign,
      extractStandardIndustry,
      renderQuotaTable,
      autoSaveCampaignQuotas
    });
  });

  const autoSaveCampaignQuotas = createAutoSaveCampaignQuotas({
    campId,
    getCurrentCampaign: () => currentCampaign,
    quotaSyncStatusMsg
  });

  if (btnSaveQuotaChanges) {
    btnSaveQuotaChanges.addEventListener('click', autoSaveCampaignQuotas);
  }

  // ------------------------------------------------------------------------
  // 4. 보관된 쿼터 불러오기 (Import) & 결측치 보강
  // ------------------------------------------------------------------------
  async function loadSavedQuotas() {
    try {
      const res = await fetch('/api/quota/list');
      const list = await res.json();
      if (!Array.isArray(list) || list.length === 0) {
        selectSavedQuota.innerHTML = '<option value="">보관된 쿼터가 없습니다.</option>';
        return;
      }
      const defaultOption = '<option value="">-- 보관된 쿼터를 선택하세요 --</option>';
      const options = list.map(q => {
        const dateStr = q.createdAt ? new Date(q.createdAt).toLocaleDateString() : '';
        return `<option value="${escapeHtml(q.fileName)}">[온누리] ${escapeHtml(q.title)} (${q.count}건) - ${dateStr}</option>`;
      }).join('');
      selectSavedQuota.innerHTML = defaultOption + options;
    } catch (err) {
      selectSavedQuota.innerHTML = '<option value="">쿼터 목록을 불러오지 못했습니다.</option>';
    }
  }

  if (btnImportQuota) {
    btnImportQuota.addEventListener('click', async () => {
      const quotaFileName = selectSavedQuota.value;
      if (!quotaFileName) {
        alert('장착할 쿼터를 선택해 주세요.');
        return;
      }

      try {
        btnImportQuota.disabled = true;
        btnImportQuota.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 쿼터 장착 중...';

        const res = await fetch(`/api/campaigns/${campId}/import-quota`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ quotaFileName })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '쿼터 장착 실패');

        appendLog('success', data.message);
        isQuotaReplaceOpen = false;
        currentCampaign = data.campaign;
        renderCampaignDetails(currentCampaign);
        await loadBlueprint();
        alert(data.message);
      } catch (err) {
        alert('쿼터 장착 오류: ' + err.message);
        appendLog('error', `쿼터 장착 오류: ${err.message}`);
      } finally {
        btnImportQuota.disabled = false;
        btnImportQuota.textContent = '쿼터 장착';
      }
    });
  }

  const btnDirectExcelUpload = document.getElementById('btn-direct-excel-upload');
  const btnMountedExcelUpload = document.getElementById('btn-mounted-excel-upload');
  const inputDirectExcelUpload = document.getElementById('input-direct-excel-upload');
  if (inputDirectExcelUpload) {
    if (btnDirectExcelUpload) {
      btnDirectExcelUpload.addEventListener('click', () => inputDirectExcelUpload.click());
    }
    if (btnMountedExcelUpload) {
      btnMountedExcelUpload.addEventListener('click', () => inputDirectExcelUpload.click());
    }
    inputDirectExcelUpload.addEventListener('change', async (e) => {
      const fileObj = e.target.files && e.target.files[0];
      if (!fileObj) return;
      try {
        if (btnDirectExcelUpload) {
          btnDirectExcelUpload.disabled = true;
          btnDirectExcelUpload.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Excel 업로드 중...';
        }
        if (btnMountedExcelUpload) {
          btnMountedExcelUpload.disabled = true;
          btnMountedExcelUpload.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Excel 업로드 중...';
        }
        const fileBase64 = await new Promise((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result);
          reader.onerror = () => reject(new Error('파일 읽기에 실패했습니다.'));
          reader.readAsDataURL(fileObj);
        });
        const cleanedFileName = fileObj.name
          .replace(/\.[^/.]+$/, '')
          .replace(/^AutoSurvey_조사쿼터_표준양식_업로드[_\-\s]*/i, '')
          .trim();
        const marketName = cleanedFileName || currentCampaign?.quotaConfig?.marketName || '';
        const res = await fetch('/api/quota/upload-excel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            title: '',
            marketName,
            fileName: fileObj.name,
            fileBase64,
            autoEnrich: true,
            campaignId: campId
          })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Excel 업로드 실패');
        appendLog('success', data.message);
        isQuotaReplaceOpen = false;
        await loadSavedQuotas();
        if (data.campaign) {
          currentCampaign = data.campaign;
          renderCampaignDetails(currentCampaign);
        } else {
          await loadCampaign();
        }
        await loadBlueprint();
        alert(data.message);
      } catch (err) {
        alert('Excel 쿼터 업로드 오류: ' + err.message);
        appendLog('error', `Excel 쿼터 업로드 오류: ${err.message}`);
      } finally {
        if (btnDirectExcelUpload) {
          btnDirectExcelUpload.disabled = false;
          btnDirectExcelUpload.innerHTML = '<i class="fa-solid fa-file-excel text-success-color"></i> Excel 쿼터 업로드';
        }
        if (btnMountedExcelUpload) {
          btnMountedExcelUpload.disabled = false;
          btnMountedExcelUpload.innerHTML = '<i class="fa-solid fa-file-excel text-success-color"></i> Excel 쿼터 업로드';
        }
        inputDirectExcelUpload.value = '';
      }
    });
  }

  if (btnEnrichCampaign) {
    btnEnrichCampaign.addEventListener('click', async () => {
      if (!currentCampaign || !currentCampaign.quotaDatabase || currentCampaign.quotaDatabase.length === 0) {
        alert('보강할 사업자 DB가 없습니다. 먼저 쿼터를 등록해 주세요.');
        return;
      }

      try {
        btnEnrichCampaign.disabled = true;
        btnEnrichCampaign.textContent = '외부 공인 탐색 중...';
        appendLog('info', `[결측치 보강] 사업자 공인 데이터 탐색 중...`);

        const res = await fetch(`/api/campaigns/${campId}/enrich-quota`, { method: 'POST' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '보강 실패');

        currentCampaign.quotaDatabase = data.quotaDatabase;
        renderQuotaTable(data.quotaDatabase);
        appendLog('success', data.message);
        alert(`결측치 외부 보강 완료!\n총 ${data.enrichedCount}건의 사업자 정보가 성공적으로 보강되었습니다.`);
      } catch (err) {
        appendLog('error', `결측치 보강 오류: ${err.message}`);
      } finally {
        btnEnrichCampaign.disabled = false;
        btnEnrichCampaign.textContent = '결측치 외부 보강';
      }
    });
  }

  // ------------------------------------------------------------------------
  // 5. STEP 3: 15단계 마스터 설문 블루프린트 & 기준점 에디터 (3개 업종 그룹별 분리 지원)
  // ------------------------------------------------------------------------
  let blueprintData = null;
  let activeGroup = 'group1';
  let groupBaselines = {};
  let groupStats = null;

  const GROUP_METAS = {
    group1: {
      name: '1번 그룹 [식품군]',
      badgeClass: 'group1-badge',
      desc: '농산물, 축산물, 수산물, 가공식품 점포에 특화된 기준점 (원산지 100%, 온누리상품권 우대, 대면 판매 중심)'
    },
    group2: {
      name: '2번 그룹 [공산·생활·서비스군]',
      badgeClass: 'group2-badge',
      desc: '의류신발, 가정용품, 기타소매, 근린상권 점포에 특화된 기준점 (원산지 비대상, 배달 미실시(0%), 소매/생활/미용)'
    },
    group3: {
      name: '3번 그룹 [외식·음식점업군]',
      badgeClass: 'group3-badge',
      desc: '일반음식점, 휴게음식점, 분식, 주점 점포에 특화된 기준점 (배달앱 85%, 배달매출 35%, 식재료비/원산지 필수)'
    }
  };

  let currentBaseline = {
    storePyeong: 14,
    storeSqm: 46,
    storeSqmMin: 20,
    storeSqmMax: 65,
    employeeFamily: 0,
    employeeFamilyMin: 0,
    employeeFamilyMax: 0,
    employeeRegular: 0,
    employeeRegularMin: 0,
    employeeRegularMax: 0,
    employeeTemp: 0,
    employeeTempMin: 0,
    employeeTempMax: 0,
    dailySales: 65,
    dailySalesMin: 30,
    dailySalesMax: 80,
    annualSales: 180,
    operatingMonths: 12,
    quarterPattern: 'even',
    profitMarginRate: 25,
    salesChange: 'similar',
    dailyCustomers: 45,
    nonLocalUnknownRate: 90,
    dailyBusinessHours: 11,
    monthlyBusinessDays: 26,
    creditCardRatio: 65,
    onnuriRatio: 10,
    localPayMember: 'rotation',
    zeropayMember: 'rotation',
    localRatio: 5,
    zeropayRatio: 10,
    cashRatio: 10,
    onnuriPaperRatio: 35,
    onnuriDigitalRatio: 65,
    cashReceiptRatio: 40,
    cashReceiptRatioMin: 40,
    cashReceiptRatioMax: 80,
    costTaxRatio: 10,
    costLaborRatio: 25,
    costRentRatio: 20,
    costRawRatio: 45,
    onnuriPaperMember: 'yes',
    onnuriMobileMember: 'no',
    onnuriCustomerAvg: 5,
    onnuriCustomersMin: 3,
    onnuriCustomersMax: 12,
    onnuriSatisfaction: 'good',
    deliveryFoodAdoption: 75,
    deliverySalesRatio: 25,
    posAdoptionRate: 65,
    posCount: 1,
    smartOrderAdoption: 20,
    originLabelTarget: 'yes',
    priceTagCompliance: 80,
    rentAdoptionRate: 80,
    depositAmount: 2000,
    depositMin: 1000,
    depositMax: 3000,
    monthlyRentAmount: 110,
    monthlyRentMin: 60,
    monthlyRentMax: 180,
    rentTrend: 'freeze',
    debtAdoptionRate: 45,
    debtAvgAmount: 2500,
    debtAmountMin: 1000,
    debtAmountMax: 5000,
    fireInsurance: 'yes',
    liabilityInsurance: 'yes',
    issuePriority: 'standard',
    policyPriority: 'standard',
    futurePlan: 'maintain',
    successionPlan: 'none',
    plannedYears: 8,
    plannedYearsMin: 3,
    plannedYearsMax: 12,
    rotationMode: false,
    empSalesLink: 'auto',
    respondentRole: 'owner',
    defaultCeoGender: 'auto',
    defaultCeoAge: 52,
    defaultCeoAgeMin: 45,
    defaultCeoAgeMax: 65,
    bizRegType: 'individual',
    taxType: 'general',
    creditCardMember: 'yes',
    costEtcText: '세금',
    onnuriJoinYearMode: 'auto',
    privacyAgree: 'yes',
    // 조사원 평가 마스터 기준점 기본값
    evalH1_1: 4,
    evalH1_1_Min: 3,
    evalH1_1_Max: 5,
    evalH1_2: 4,
    evalH1_2_Min: 3,
    evalH1_2_Max: 5,
    evalH1_3: 4,
    evalH1_3_Min: 3,
    evalH1_3_Max: 5,
    evalH1_4: 4,
    evalH1_4_Min: 3,
    evalH1_4_Max: 5,
    evalH1_5: 4,
    evalH1_5_Min: 3,
    evalH1_5_Max: 5,
    evalH2_1: 'yes',
    evalH2_2: 'no',
    evalH2_3: 'auto',
    evalH2_4: 3,
    evalH3_1: 'random_345',
    evalH3_2: 'random_345',
    evalH3_3: 'random_345',
    evalH3_4: 'random_345'
  };

  function updateGroupStatsUI() {
    if (groupStats) {
      const c1 = document.getElementById('badge-count-group1');
      const c2 = document.getElementById('badge-count-group2');
      const c3 = document.getElementById('badge-count-group3');
      if (c1 && groupStats.group1) c1.textContent = `${groupStats.group1.count}개 점포`;
      if (c2 && groupStats.group2) c2.textContent = `${groupStats.group2.count}개 점포`;
      if (c3 && groupStats.group3) c3.textContent = `${groupStats.group3.count}개 점포`;
    }

    const labelEl = document.getElementById('label-active-group-name');
    const storesEl = document.getElementById('list-active-group-stores');

    const meta = GROUP_METAS[activeGroup] || GROUP_METAS.group1;
    if (labelEl) {
      labelEl.textContent = meta.name;
    }

    if (groupStats && groupStats[activeGroup]) {
      const st = groupStats[activeGroup];
      if (storesEl) {
        const storesText = (st.stores && st.stores.length > 0)
          ? (st.stores.slice(0, 6).join(', ') + (st.stores.length > 6 ? ` 외 ${st.stores.length - 6}개소` : ''))
          : '해당 업종 점포 없음';
        storesEl.textContent = storesText;
      }
    }
  }

  function switchGroupTab(targetGroup) {
    if (activeGroup === targetGroup) return;

    // 1. 현재 편집 중인 기준점을 활성 그룹 캐시에 저장
    groupBaselines[activeGroup] = { ...currentBaseline };

    // 2. 활성 그룹 변경
    activeGroup = targetGroup;

    // 3. 탭 버튼 스타일 갱신
    document.querySelectorAll('.blueprint-group-tabs .group-tab-btn').forEach(btn => {
      if (btn.getAttribute('data-group') === targetGroup) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // 4. 대상 그룹의 기준점을 currentBaseline에 로드
    if (!groupBaselines[activeGroup]) {
      groupBaselines[activeGroup] = { ...currentBaseline };
    }
    currentBaseline = { ...groupBaselines[activeGroup] };

    // 5. 배너 및 15단계 문항 그리드 재렌더링
    updateGroupStatsUI();
    renderStages();
  }

  function copyActiveGroupToAll() {
    groupBaselines[activeGroup] = { ...currentBaseline };
    const sourceMeta = GROUP_METAS[activeGroup] || { name: activeGroup };

    groupBaselines.group1 = JSON.parse(JSON.stringify(currentBaseline));
    groupBaselines.group2 = JSON.parse(JSON.stringify(currentBaseline));
    groupBaselines.group3 = JSON.parse(JSON.stringify(currentBaseline));

    markUnsaved();
    showToast(`[${sourceMeta.name}] 설정이 1·2·3그룹 전체에 복사되었습니다. [기준점 저장]을 눌러 반영하세요.`, 'success');
  }

  let assocPolicyState = null;
  let metrixPolicyState = {};

  function enforceZeroQuotaProgressiveDisclosure() {
    const quotaCount = currentCampaign?.quotaDatabase?.length || 0;
    if (currentCampaign && quotaCount === 0) {
      const bpSec = document.getElementById('section-master-blueprint');
      const execSec = document.getElementById('section-execution');
      if (bpSec) {
        bpSec.classList.add('hidden');
        bpSec.style.display = '';
      }
      if (execSec) execSec.classList.add('hidden');
    }
  }

  async function loadBlueprint() {
    try {
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/blueprint`);
      if (!res.ok) throw new Error('블루프린트를 불러올 수 없습니다.');
      const data = await res.json();
      blueprintData = data.blueprint;
      const hasCampaignContext = Boolean(currentCampaign);
      const quotaCount = currentCampaign?.quotaDatabase?.length || 0;

      // 민주평통 평화통일 100만 국민인터뷰 (Google Forms) 전용 블루프린트 분기
      const isNuacPeaceInterviewCampaign = (data.surveyType === 'nuac_peace_interview' || currentCampaign?.surveyType === 'nuac_peace_interview');
      if (isNuacPeaceInterviewCampaign) {
        nuacPeacePolicyState = renderNuacPeaceBlueprint(data, {
          quotaDatabase: currentCampaign?.quotaDatabase || [],
          blueprintStageGrid,
          badgeMasterStatus,
          btnSaveBaseline,
          onToggleSafetyGuard: (nextGuard) => {
            if (checkSafetyGuard) checkSafetyGuard.checked = Boolean(nextGuard);
            updateButtonStates();
          }
        });
        if (checkSafetyGuard && nuacPeacePolicyState.stopBeforeComplete !== undefined) {
          checkSafetyGuard.checked = Boolean(nuacPeacePolicyState.stopBeforeComplete);
        }
        return;
      }

      // 2026년 제2차 성인디지털문해능력 예비조사(SNUM=6699) 전용 블루프린트 분기
      const isDigitalLiteracy6699Campaign = (data.surveyType === 'digital_literacy_6699' || currentCampaign?.surveyType === 'digital_literacy_6699');
      if (isDigitalLiteracy6699Campaign) {
        digitalLiteracyPolicyState = renderDigitalLiteracyBlueprint(data, {
          quotaDatabase: currentCampaign?.quotaDatabase || [],
          blueprintStageGrid,
          badgeMasterStatus,
          btnSaveBaseline,
          onToggleSafetyGuard: (nextGuard) => {
            if (checkSafetyGuard) checkSafetyGuard.checked = Boolean(nextGuard);
            updateButtonStates();
          }
        });
        if (checkSafetyGuard && digitalLiteracyPolicyState.stopBeforeComplete !== undefined) {
          checkSafetyGuard.checked = Boolean(digitalLiteracyPolicyState.stopBeforeComplete);
        }
        return;
      }

      // 2026년 장애인 재난안전 실태조사(메트릭스 SNUM=666) 전용 블루프린트 분기
      const isMetrixDisabilityCampaign = (data.surveyType === 'metrix_disability' || currentCampaign?.surveyType === 'metrix_disability');
      if (isMetrixDisabilityCampaign) {
        disabilityPolicyState = renderDisabilityBlueprint(data, {
          quotaDatabase: currentCampaign?.quotaDatabase || [],
          blueprintStageGrid,
          badgeMasterStatus,
          btnSaveBaseline,
          onToggleSafetyGuard: (nextGuard) => {
            if (checkSafetyGuard) checkSafetyGuard.checked = Boolean(nextGuard);
            updateButtonStates();
          }
        });
        if (checkSafetyGuard && disabilityPolicyState.stopBeforeComplete !== undefined) {
          checkSafetyGuard.checked = Boolean(disabilityPolicyState.stopBeforeComplete);
        }
        return;
      }

      // 2026 취약계층 공공언어 이해도 및 소통 환경 실태조사 전용 블루프린트 분기
      const isPublicLangVulnerableCampaign = (data.surveyType === 'public_lang_vulnerable' || currentCampaign?.surveyType === 'public_lang_vulnerable');
      if (isPublicLangVulnerableCampaign) {
        publicLangPolicyState = renderPublicLangBlueprint(data, {
          quotaDatabase: currentCampaign?.quotaDatabase || [],
          blueprintStageGrid,
          badgeMasterStatus,
          btnSaveBaseline,
          onToggleSafetyGuard: (nextGuard) => {
            if (checkSafetyGuard) checkSafetyGuard.checked = Boolean(nextGuard);
            updateButtonStates();
          }
        });
        if (checkSafetyGuard && publicLangPolicyState.stopBeforeComplete !== undefined) {
          checkSafetyGuard.checked = Boolean(publicLangPolicyState.stopBeforeComplete);
        }
        return;
      }

      // 2026년 소상공인 불공정거래 실태조사(Daanal AdvanceOn) 전용 블루프린트 분기
      const isDaanalUnfairTradeCampaign = (data.surveyType === 'daanal_unfair_trade' || currentCampaign?.surveyType === 'daanal_unfair_trade');
      if (isDaanalUnfairTradeCampaign) {
        daanalPolicyState = renderDaanalUnfairBlueprint(data, {
          campId,
          quotaDatabase: currentCampaign?.quotaDatabase || [],
          blueprintStageGrid,
          badgeMasterStatus,
          btnSaveBaseline,
          onSyncDaanalStatus: () => syncDaanalStatus(),
          onToggleSafetyGuard: (nextGuard) => {
            if (checkSafetyGuard) checkSafetyGuard.checked = Boolean(nextGuard);
            updateButtonStates();
          }
        });
        return;
      }

      // 2026년 에너지총조사 수송부문 실태조사(영업용 개인택시·화물 / S21756wrhm32) 전용 블루프린트 분기
      const isEnergyTransportCommercialCampaign = (data.surveyType === 'energy_transport_commercial' || currentCampaign?.surveyType === 'energy_transport_commercial');
      if (isEnergyTransportCommercialCampaign) {
        etcPolicyState = renderEnergyTransportCommercialBlueprint(data, {
          campId,
          quotaDatabase: currentCampaign?.quotaDatabase || [],
          blueprintStageGrid,
          badgeMasterStatus,
          btnSaveBaseline,
          onOpenBindCapiModal: () => openBindCommercialCapiModal(null),
          onToggleSafetyGuard: (nextGuard) => {
            if (checkSafetyGuard) checkSafetyGuard.checked = Boolean(nextGuard);
            updateButtonStates();
          }
        });
        return;
      }

      // 2026년 에너지총조사 수송부문 실태조사(자가용·관용차 / SNUM=6470) 전용 블루프린트 분기
      const isEnergyTransportPrivateCampaign = (data.surveyType === 'energy_transport_private' || currentCampaign?.surveyType === 'energy_transport_private');
      if (isEnergyTransportPrivateCampaign) {
        etpPolicyState = renderEnergyTransportBlueprint(data, {
          campId,
          quotaDatabase: currentCampaign?.quotaDatabase || [],
          blueprintStageGrid,
          badgeMasterStatus,
          btnSaveBaseline,
          onSyncPortal: () => syncEnergyTransportPortal()
        });
        return;
      }

      // 2025년 기준 산림·정원산업조사(relim_forestry / S21629axjxr5) 전용 블루프린트 분기
      const isRelimForestryCampaign = (data.surveyType === 'relim_forestry' || currentCampaign?.surveyType === 'relim_forestry');
      if (isRelimForestryCampaign) {
        relimPolicyState = renderRelimForestryBlueprint(data, {
          quotaDatabase: currentCampaign?.quotaDatabase || [],
          blueprintStageGrid,
          badgeMasterStatus,
          btnSaveBaseline,
          onSyncSheet: () => syncRelimForestrySheet()
        });
        return;
      }

      // KMAC 2027년 한국산업의브랜드파워(K-BPI) 조사 전용 블루프린트 분기
      const isKmacKbpiCampaign = (data.surveyType === 'kmac_kbpi' || currentCampaign?.surveyType === 'kmac_kbpi');
      if (isKmacKbpiCampaign) {
        kbpiPolicyState = renderKmacKbpiBlueprint(data, {
          campId,
          quotaDatabase: currentCampaign?.quotaDatabase || [],
          checkedKbpiSeqs,
          blueprintStageGrid,
          badgeMasterStatus,
          btnSaveBaseline,
          onScanBrands: (opts) => triggerKbpiBrandScan(opts),
          onBulkCategoryExp: (payload) => applyKbpiBulkCategoryExp(payload),
          onSyncFromSheet: () => syncKbpiSheet('pull'),
          onPushToSheet: () => syncKbpiSheet('push'),
          onInspectHtml: () => runKbpiHtmlInspection()
        });
        return;
      }

      // 한국갤럽 2025년 기준 농업고용인력 실태조사 전용 블루프린트 분기
      const isGallupAgriworkCampaign = (data.surveyType === 'gallup_agriwork' || currentCampaign?.surveyType === 'gallup_agriwork');
      if (isGallupAgriworkCampaign) {
        renderGallupAgriworkBlueprint(data, {
          getCurrentCampaign: () => currentCampaign,
          checkedAgriworkSeqs,
          badgeMasterStatus,
          btnSaveBaseline,
          blueprintStageGrid,
          triggerBatchRun: () => triggerBatchRun(),
          onSyncPortal: () => syncGallupAgriworkPortal(),
          onToggleSafetyGuard: (nextGuard) => {
            if (checkSafetyGuard) checkSafetyGuard.checked = Boolean(nextGuard);
            updateButtonStates();
          },
          hasCampaignContext,
          quotaCount
        });
        return;
      }

      // 한국갤럽 2026년 귀농귀촌 실태조사(귀농) 전용 블루프린트 분기
      const isGallupReturnFarmCampaign = (data.surveyType === 'gallup_return_farm' || currentCampaign?.surveyType === 'gallup_return_farm');
      if (isGallupReturnFarmCampaign) {
        renderGallupReturnFarmBlueprint(data, {
          getCurrentCampaign: () => currentCampaign,
          checkedGallupSeqs,
          badgeMasterStatus,
          btnSaveBaseline,
          blueprintStageGrid,
          triggerBatchRun: () => triggerBatchRun(),
          hasCampaignContext,
          quotaCount
        });
        return;
      }

      // 글로벌리서치 제5차 성인문해능력조사 전용 블루프린트 분기 (나이대별 그룹 가이드)
      const isGlobalriLiteracyCampaign = (data.surveyType === 'globalri_literacy' || currentCampaign?.surveyType === 'globalri_literacy');
      if (isGlobalriLiteracyCampaign) {
        globalriCtrl.renderGlobalriLiteracyBlueprint(data);
        return;
      }

      // 한국리서치 에너지총조사 [건물 / 상업·공공 사업체 부문] 전용 블루프린트 분기 (완전 격리)
      const isHrcEnergyCampaign = (data.surveyType === 'hrc_energy' || currentCampaign?.surveyType === 'hrc_energy');
      if (isHrcEnergyCampaign) {
        renderHrcEnergyBlueprint(data, {
          blueprintStageGrid,
          badgeMasterStatus,
          btnSaveBaseline,
          hasCampaignContext,
          quotaCount,
          energySector: currentCampaign?.energySector || data.energySector || 'building'
        });
        return;
      }

      // 코나체인 화성특례시 청소년 설문 전용 블루프린트 분기 (완전 격리)
      const isKonaCampaign = (data.surveyType === 'kona_youth' || currentCampaign?.surveyType === 'kona_youth');
      if (isKonaCampaign) {
        renderKonaBlueprint(data, {
          blueprintStageGrid,
          badgeMasterStatus,
          btnSaveBaseline,
          hasCampaignContext,
          quotaCount
        });
        return;
      }

      // 상인회 전용 블루프린트 분기 (완전 격리)
      const isAssocCampaign = (data.surveyType === 'kstat_assoc' || currentCampaign?.surveyType === 'kstat_assoc');
      if (isAssocCampaign) {
        assocPolicyState = renderAssocBlueprint(data, {
          blueprintStageGrid,
          badgeMasterStatus,
          btnSaveBaseline,
          markUnsaved,
          appendLog,
          hasCampaignContext,
          quotaCount
        });
        return;
      }

      // 메트릭스 패널 전용 블루프린트 분기 (완전 격리: 경기도 패널 + 서울시 5차 패널)
      const isMetrixCampaign = (
        data.surveyType === 'metrix_panel' ||
        data.surveyType === 'metrix_seoul_panel' ||
        currentCampaign?.surveyType === 'metrix_panel' ||
        currentCampaign?.surveyType === 'metrix_seoul_panel'
      );
      if (isMetrixCampaign) {
        metrixPolicyState = renderMetrixBlueprint(data, {
          blueprintStageGrid,
          badgeMasterStatus,
          btnSaveBaseline,
          appendLog,
          hasCampaignContext,
          quotaCount,
          onSelectIndustryQuotas: (indKey) => {
            if (!currentCampaign || !Array.isArray(currentCampaign.quotaDatabase)) return;
            checkedMetrixSeqs.clear();
            currentCampaign.quotaDatabase.forEach((item, idx) => {
              const seq = Number(item.index || item.seq || (idx + 1));
              const isClosed = Boolean(item.isClosedBiz || String(item.bizStatus || '').includes('폐업') || item.quotaStatus === 'excluded');
              const isDone = (item.quotaStatus === 'completed' || item.status === '완료');
              const itemInd = item.industryKey || `ind_${String(item.industry || '').match(/^(\d)/)?.[1] || '3'}`;
              if (!isClosed && !isDone && itemInd === indKey) {
                checkedMetrixSeqs.add(seq);
              }
            });
            renderQuotaTable(currentCampaign.quotaDatabase);
            const indName = metrixPolicyState?.industryPolicies?.[indKey]?.name || indKey;
            appendLog('info', `✓ STEP 1 쿼터 목록에서 [${indName}] 미완료·정상 사업체 ${checkedMetrixSeqs.size}건만 선택(체크)되었습니다.`);
            showToast(`STEP 1 쿼터 목록에서 [${indName}] 미완료·정상 사업체 ${checkedMetrixSeqs.size}건이 체크되었습니다.`, 'info');
          },
          onApplyIndustryGuideToChecked: async (indKey, indPolicy) => {
            try {
              await saveBaseline(false);
              const targetSeqs = Array.from(checkedMetrixSeqs);
              if (targetSeqs.length === 0) {
                showToast('STEP 1에서 가이드를 적용할 사업체를 먼저 체크해 주세요.', 'warn');
                return;
              }
              const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/apply-selected-guide`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  selectedSeqs: targetSeqs,
                  groupKey: indKey,
                  policy: indPolicy || {}
                })
              });
              const result = await res.json();
              if (!res.ok) throw new Error(result.error || '업종 가이드 적용 실패');
              if (currentCampaign && Array.isArray(result.quotaDatabase)) {
                currentCampaign.quotaDatabase = result.quotaDatabase;
                renderQuotaTable(currentCampaign.quotaDatabase);
              }
              appendLog('success', `✅ [업종별 가이드 배정 완료] ${result.message}`);
              showToast(result.message, 'success');
            } catch (err) {
              appendLog('error', `업종별 가이드 적용 실패: ${err.message}`);
              showToast('업종별 가이드 적용 실패: ' + err.message, 'error');
            }
          }
        });
        if (currentCampaign && currentCampaign.surveyType === 'metrix_panel') {
          renderQuotaTable(currentCampaign.quotaDatabase || []);
        }
        return;
      }

      configureStep2Header({
        showKstatGroups: true,
        showPresets: true,
        showTemplatePicker: true,
        showLegend: true,
        stepTitle: '마스터 설문조사 & 조사원 평가 기준점 검토 (17단계 전수)',
        stepSubtitle: '케이스탯 본 설문 1~16단계 및 조사원 평가 17단계 구조가 전수 복제되었습니다. 각 업종 그룹별로 기준점을 확인·조정하세요.'
      });

      if (data.groupBaselines) {
        groupBaselines = data.groupBaselines;
      } else {
        groupBaselines = {
          group1: { ...currentBaseline, ...(data.baseline?.groups?.group1 || data.baseline || {}) },
          group2: { ...currentBaseline, ...(data.baseline?.groups?.group2 || data.baseline || {}) },
          group3: { ...currentBaseline, ...(data.baseline?.groups?.group3 || data.baseline || {}) }
        };
      }

      // [A10_1] 가족 종사자 수: 1번(식품군), 2번(공산생활서비스군), 3번(외식음식점업군) 전 그룹 0명 기본 및 설정 보장
      ['group1', 'group2', 'group3'].forEach(g => {
        if (groupBaselines[g]) {
          if (groupBaselines[g].employeeFamilyMin === 1 && groupBaselines[g].employeeFamilyMax === 1) {
            groupBaselines[g].employeeFamily = 0;
            groupBaselines[g].employeeFamilyMin = 0;
            groupBaselines[g].employeeFamilyMax = 0;
          }
        }
      });

      groupStats = data.groupStats || null;

      if (groupBaselines[activeGroup]) {
        currentBaseline = { ...groupBaselines[activeGroup] };
      } else if (data.baseline) {
        currentBaseline = { ...currentBaseline, ...data.baseline };
      }

      if (currentBaseline.employeeFamilyMin === 1 && currentBaseline.employeeFamilyMax === 1) {
        currentBaseline.employeeFamily = 0;
        currentBaseline.employeeFamilyMin = 0;
        currentBaseline.employeeFamilyMax = 0;
      }

      updateGroupStatsUI();

      if (badgeMasterStatus) {
        if (data.hasCustomBaseline) {
          badgeMasterStatus.innerHTML = '<i class="fa-solid fa-check-double"></i> 3개 업종 그룹별 마스터 기준점 활성';
          badgeMasterStatus.className = 'badge-status badge-blueprint ready';
        } else {
          badgeMasterStatus.innerHTML = '<i class="fa-solid fa-circle-check"></i> 15단계 업종별 표준 기준점 적용 중';
        }
      }

      renderStages();
    } catch (err) {
      console.error(err);
      if (blueprintStageGrid) {
        blueprintStageGrid.innerHTML = `
          <div class="empty-table-msg">
            <i class="fa-solid fa-triangle-exclamation text-error"></i> 블루프린트를 불러오지 못했습니다: ${escapeHtml(err.message)}
          </div>
        `;
      }
    } finally {
      enforceZeroQuotaProgressiveDisclosure();
    }
  }

  function renderStages() {
    renderKstatStoreStages({
      blueprintStageGrid,
      getBlueprintData: () => blueprintData,
      getCurrentBaseline: () => currentBaseline,
      getGroupBaselines: () => groupBaselines,
      getActiveGroup: () => activeGroup,
      markUnsaved: () => markUnsaved()
    });
  }

  function markUnsaved() {
    if (badgeMasterStatus) {
      badgeMasterStatus.innerHTML = '<i class="fa-solid fa-pen-to-square"></i> 기준점 변경됨 (저장 필요)';
      badgeMasterStatus.className = 'badge-status badge-blueprint warning';
    }
    if (btnSaveBaseline) {
      btnSaveBaseline.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> 변경된 마스터 기준점 저장 *';
    }
  }

  function applyPreset(presetObj, activeBtn) {
    currentBaseline = {
      ...currentBaseline,
      ...presetObj
    };
    groupBaselines[activeGroup] = { ...currentBaseline };

    [btnPresetStandard, btnPresetGrowth, btnPresetTraditional, btnPresetRotation].forEach(b => {
      if (b) b.classList.remove('active');
    });
    if (activeBtn) activeBtn.classList.add('active');

    renderStages();
    markUnsaved();
  }

  if (btnPresetStandard) {
    btnPresetStandard.addEventListener('click', () => applyPreset(PRESET_STANDARD, btnPresetStandard));
  }
  if (btnPresetGrowth) {
    btnPresetGrowth.addEventListener('click', () => applyPreset(PRESET_GROWTH, btnPresetGrowth));
  }
  if (btnPresetTraditional) {
    btnPresetTraditional.addEventListener('click', () => applyPreset(PRESET_TRADITIONAL, btnPresetTraditional));
  }
  if (btnPresetRotation) {
    btnPresetRotation.addEventListener('click', () => applyPreset(PRESET_ROTATION, btnPresetRotation));
  }

  async function saveBaseline(showNotification = true) {
    try {
      if (btnSaveBaseline) {
        btnSaveBaseline.disabled = true;
        btnSaveBaseline.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 저장 중...';
      }

      const isAssoc = (currentCampaign?.surveyType === 'kstat_assoc');
      const isMetrix = (currentCampaign?.surveyType === 'metrix_panel');
      const isMetrixSeoul = (currentCampaign?.surveyType === 'metrix_seoul_panel');
      const isKona = (currentCampaign?.surveyType === 'kona_youth');
      const isHrcEnergy = (currentCampaign?.surveyType === 'hrc_energy');
      const isGlobalriLiteracy = (currentCampaign?.surveyType === 'globalri_literacy');
      const isGallupReturnFarm = (currentCampaign?.surveyType === 'gallup_return_farm');
      const isGallupAgriwork = (currentCampaign?.surveyType === 'gallup_agriwork');
      const isKmacKbpi = (currentCampaign?.surveyType === 'kmac_kbpi');
      const isRelimForestry = (currentCampaign?.surveyType === 'relim_forestry');
      const isEnergyTransportPrivate = (currentCampaign?.surveyType === 'energy_transport_private');
      const isEnergyTransportCommercial = (currentCampaign?.surveyType === 'energy_transport_commercial');
      const isDaanalUnfairTrade = (currentCampaign?.surveyType === 'daanal_unfair_trade');
      const isPublicLangVulnerable = (currentCampaign?.surveyType === 'public_lang_vulnerable');
      const isMetrixDisability = (currentCampaign?.surveyType === 'metrix_disability');
      const isDigitalLiteracy6699 = (currentCampaign?.surveyType === 'digital_literacy_6699');
      const isNuacPeaceInterview = (currentCampaign?.surveyType === 'nuac_peace_interview');

      let payload;
      if (isNuacPeaceInterview) {
        if (currentCampaign) {
          currentCampaign.nuacPeacePolicy = nuacPeacePolicyState;
          currentCampaign.surveyBlueprintPolicy = nuacPeacePolicyState;
        }
        payload = {
          surveyType: 'nuac_peace_interview',
          policy: nuacPeacePolicyState,
          nuacPeacePolicy: nuacPeacePolicyState
        };
      } else if (isDigitalLiteracy6699) {
        if (currentCampaign) {
          currentCampaign.digitalLiteracyPolicy = digitalLiteracyPolicyState;
          currentCampaign.surveyBlueprintPolicy = digitalLiteracyPolicyState;
        }
        payload = {
          surveyType: 'digital_literacy_6699',
          policy: digitalLiteracyPolicyState,
          digitalLiteracyPolicy: digitalLiteracyPolicyState
        };
      } else if (isMetrixDisability) {
        if (currentCampaign) {
          currentCampaign.disabilityPolicy = disabilityPolicyState;
          currentCampaign.surveyBlueprintPolicy = disabilityPolicyState;
        }
        payload = {
          surveyType: 'metrix_disability',
          policy: disabilityPolicyState,
          disabilityPolicy: disabilityPolicyState
        };
      } else if (isPublicLangVulnerable) {
        if (currentCampaign) {
          currentCampaign.publicLangPolicy = publicLangPolicyState;
          currentCampaign.surveyBlueprintPolicy = publicLangPolicyState;
        }
        payload = {
          surveyType: 'public_lang_vulnerable',
          policy: publicLangPolicyState,
          publicLangPolicy: publicLangPolicyState
        };
      } else if (isDaanalUnfairTrade) {
        if (currentCampaign) {
          currentCampaign.daanalUnfairPolicy = daanalPolicyState;
          if (daanalPolicyState.loginId) currentCampaign.loginId = daanalPolicyState.loginId;
          if (daanalPolicyState.loginPw) currentCampaign.loginPw = daanalPolicyState.loginPw;
        }
        payload = {
          surveyType: 'daanal_unfair_trade',
          policy: daanalPolicyState
        };
      } else if (isEnergyTransportCommercial) {
        etcPolicyState = collectEnergyTransportCommercialPolicyFromDom(etcPolicyState || currentCampaign?.energyTransportCommercialPolicy || {});
        if (currentCampaign) {
          currentCampaign.energyTransportCommercialPolicy = etcPolicyState;
          if (etcPolicyState.loginId) currentCampaign.loginId = etcPolicyState.loginId;
          if (etcPolicyState.loginPw) currentCampaign.loginPw = etcPolicyState.loginPw;
        }
        payload = {
          surveyType: 'energy_transport_commercial',
          policy: etcPolicyState
        };
      } else if (isEnergyTransportPrivate) {
        etpPolicyState = collectEnergyTransportPolicyFromDom(etpPolicyState || currentCampaign?.energyTransportPolicy || {});
        if (currentCampaign) {
          currentCampaign.energyTransportPolicy = etpPolicyState;
          if (etpPolicyState.loginId) currentCampaign.loginId = etpPolicyState.loginId;
          if (etpPolicyState.loginPw) currentCampaign.loginPw = etpPolicyState.loginPw;
        }
        payload = {
          surveyType: 'energy_transport_private',
          policy: etpPolicyState
        };
      } else if (isGallupAgriwork) {
        const submitModeEl = document.getElementById('sel-agriwork-submit-mode');
        const preserveModeEl = document.getElementById('sel-agriwork-preserve-mode');
        const blankWorkerEl = document.getElementById('sel-agriwork-blank-worker');
        const shortageModeEl = document.getElementById('sel-agriwork-shortage-mode');
        const tabletNoEl = document.getElementById('inp-agriwork-tablet-no');
        const curPol = currentCampaign?.gallupAgriworkPolicy || currentCampaign?.masterBaseline?.policy || {};
        const safetyGuardVal = submitModeEl
          ? (submitModeEl.value === 'stop_before_submit')
          : Boolean(checkSafetyGuard ? checkSafetyGuard.checked : (curPol.safetyGuard ?? false));
        if (checkSafetyGuard) checkSafetyGuard.checked = safetyGuardVal;
        const preserveVal = preserveModeEl ? (preserveModeEl.value !== 'overwrite_inputs') : (curPol.preserveExistingInputs !== false);
        const agriPolicy = {
          ...curPol,
          submitComplete: !safetyGuardVal,
          safetyGuard: safetyGuardVal,
          preserveExistingSignatures: true,
          preserveExistingInputs: preserveVal,
          autoGenerateMissingSignatures: true,
          defaultBlankWorkerType: blankWorkerEl ? blankWorkerEl.value : (curPol.defaultBlankWorkerType || '3'),
          shortageMode: shortageModeEl ? shortageModeEl.value : (curPol.shortageMode || 'none'),
          tabletNo: tabletNoEl ? tabletNoEl.value.trim() : (curPol.tabletNo || ''),
          gpsSpoofing: true
        };
        if (currentCampaign) currentCampaign.gallupAgriworkPolicy = agriPolicy;
        payload = {
          surveyType: 'gallup_agriwork',
          policy: agriPolicy
        };
      } else if (isRelimForestry) {
        relimPolicyState = collectRelimForestryPolicyFromDom(relimPolicyState || currentCampaign?.relimPolicy || {});
        payload = {
          surveyType: 'relim_forestry',
          googleSheetUrl: relimPolicyState.googleSheetUrl || currentCampaign?.googleSheetUrl,
          policy: relimPolicyState
        };
      } else if (isKmacKbpi) {
        kbpiPolicyState = collectKmacKbpiPolicyFromDom(kbpiPolicyState || currentCampaign?.kbpiPolicy || {});
        payload = {
          surveyType: 'kmac_kbpi',
          policy: kbpiPolicyState
        };
      } else if (isGallupReturnFarm) {
        const gpsMode = document.getElementById('sel-gallup-gps-mode')?.value || 'eup_myeon_jitter';
        const visitHourRange = document.getElementById('sel-gallup-visit-hours')?.value || '10_17';
        const signatureStyleMode = document.getElementById('sel-gallup-sig-mode')?.value || 'auto_rotate';
        const stopBeforeSubmit = (document.getElementById('sel-gallup-stop-mode')?.value !== 'full_submit');
        payload = {
          surveyType: 'gallup_return_farm',
          policy: {
            gpsSpoofing: true,
            gpsMode,
            visitLogValidation: true,
            visitHourRange,
            variedSignature: true,
            signatureStyleMode,
            stopBeforeSubmit
          }
        };
      } else if (isGlobalriLiteracy) {
        if (showNotification && checkedGlobalriSeqs.size > 0) {
          const ok = await globalriCtrl.applyGuideToCheckedGlobalriQuotas(true);
          if (btnSaveBaseline) {
            btnSaveBaseline.disabled = false;
            btnSaveBaseline.innerHTML = '<i class="fa-solid fa-check-double"></i> 체크한 쿼터에 가이드 적용·저장 완료!';
            btnSaveBaseline.className = 'btn-pill btn-pill-success';
            setTimeout(() => {
              if (btnSaveBaseline) {
                btnSaveBaseline.innerHTML = '<i class="fa-solid fa-check-double"></i> 체크한 쿼터에 가이드 적용·저장';
                btnSaveBaseline.className = 'btn-pill btn-pill-primary';
              }
            }, 2500);
          }
          return ok;
        }
        globalriCtrl.syncGlobalriActiveCardToState();
        const stopModeEl = document.getElementById('sel-globalri-stop-mode');
        const stopAfterPartC = stopModeEl ? (stopModeEl.value !== 'full_f05_2') : (currentCampaign?.masterBaseline?.policy?.stopAfterPartC !== false);
        payload = {
          surveyType: 'globalri_literacy',
          ageGroups: globalriCtrl.getPolicies() || {},
          policy: {
            preserveExistingInputs: true,
            stopAfterPartC,
            safetyStopAtF05_2: true
          }
        };
      } else if (isHrcEnergy) {
        const nextHrcPolicy = collectHrcEnergyPolicyFromDom(
          currentCampaign?.hrcEnergyPolicy || currentCampaign?.masterBaseline?.policy || {}
        );
        if (currentCampaign) {
          currentCampaign.hrcEnergyPolicy = nextHrcPolicy;
        }
        payload = {
          surveyType: 'hrc_energy',
          policy: nextHrcPolicy
        };
      } else if (isKona) {
        payload = {
          surveyType: 'kona_youth',
          policy: currentCampaign?.masterBaseline?.policy || {}
        };
      } else if (isMetrix || isMetrixSeoul) {
        syncMetrixInputsToState(metrixPolicyState);
        payload = {
          surveyType: isMetrixSeoul ? 'metrix_seoul_panel' : 'metrix_panel',
          policy: metrixPolicyState || {}
        };
      } else if (isAssoc) {
        payload = {
          surveyType: 'kstat_assoc',
          policy: assocPolicyState || {}
        };
      } else {
        // 현재 편집 중인 기준점을 활성 그룹에 동기화
        groupBaselines[activeGroup] = { ...currentBaseline };
        payload = {
          ...currentBaseline,
          groups: groupBaselines
        };
      }

      const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/baseline`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });

      const result = await res.json();
      if (!res.ok) throw new Error(result.error || '저장 실패');

      if (btnSaveBaseline) {
        btnSaveBaseline.disabled = false;
        btnSaveBaseline.innerHTML = `<i class="fa-solid fa-circle-check"></i> ${isEnergyTransportCommercial ? '수송(영업용) 정합성 가이드 저장 완료!' : (isEnergyTransportPrivate ? '수송(자가용) 정합성 정책 저장 완료!' : (isGallupAgriwork ? '농업고용인력 자동화 정책 저장 완료!' : (isRelimForestry ? '산림·정원산업조사 가이드 저장 완료!' : (isKmacKbpi ? 'K-BPI 응답 가이드 저장 완료!' : (isGlobalriLiteracy ? '나이대별 응답 가이드 저장 완료!' : (isHrcEnergy ? '에너지총조사 응답·페이싱 규칙 저장 완료!' : (isKona ? '청소년 설문 기준 가이드 저장 완료!' : (isAssoc ? '상인회 정책 가이드라인 저장 완료!' : (isMetrix ? '설문 가이드 저장 완료!' : '마스터 기준점 &amp; 평가 가이드 저장 완료!')))))))))}`;
        btnSaveBaseline.className = 'btn-pill btn-pill-success';
      }

      if (badgeMasterStatus) {
        badgeMasterStatus.innerHTML = isEnergyTransportCommercial
          ? '<i class="fa-solid fa-taxi"></i> 수송(영업용 23건) 가이드 저장 완료 (실측DB 무중복 · KEEI 수지정합 · Out.asp 직전 99% 대기)'
          : (isEnergyTransportPrivate
            ? '<i class="fa-solid fa-truck-front"></i> 수송(자가용 46건) 가이드 저장 완료 (공인LID·제원정합·AGREE 99% 안전대기)'
            : (isGallupAgriwork
              ? `<i class="fa-solid fa-tractor"></i> 시트 정합 시나리오 · 기존서명 보존 · ${checkSafetyGuard?.checked ? 'Page LAST 완료직전 대기' : '최종 [조사완료] 100% 제출'} 활성`
              : (isRelimForestry
                ? '<i class="fa-solid fa-shield-halved"></i> 산림·정원산업조사 가이드 저장 완료 (KSIC 100%·주관식 즉시중단·DQ 99% 대기)'
                : (isKmacKbpi
                  ? '<i class="fa-solid fa-circle-check"></i> K-BPI 응답 가이드 저장 완료 (구입경험·채널·정지규칙 반영)'
                  : (isGlobalriLiteracy
                    ? '<i class="fa-solid fa-layer-group"></i> 나이대별(20대~70대+) 6개 그룹 가이드 저장 완료'
                    : (isHrcEnergy
                      ? `<i class="fa-solid fa-shield-halved"></i> 구글시트 연동 · ${currentCampaign?.hrcEnergyPolicy?.pacingMode === 'fast' ? '고속 입력(0분)' : (currentCampaign?.energySector !== 'commercial' && currentCampaign?.hrcEnergyPolicy?.buildingMinLoiMinutes && currentCampaign?.hrcEnergyPolicy?.buildingMaxLoiMinutes ? `건별 ${currentCampaign.hrcEnergyPolicy.buildingMinLoiMinutes}~${currentCampaign.hrcEnergyPolicy.buildingMaxLoiMinutes}분 차등 분산 페이싱` : `분산 페이싱 약 ${currentCampaign?.energySector === 'commercial' ? (currentCampaign?.hrcEnergyPolicy?.commercialTargetLoiMinutes ?? 3.5) : (currentCampaign?.hrcEnergyPolicy?.buildingTargetLoiMinutes ?? 5.5)}분`)} · 8종 서명 활성`
                      : (isKona
                        ? '<i class="fa-solid fa-camera"></i> 40문항 규칙 &amp; 제출 직전 캡처 활성'
                        : (isAssoc 
                          ? '<i class="fa-solid fa-check-double"></i> 상인회 24단계 블루프린트 설정 완료'
                          : (isMetrixSeoul
                            ? '<i class="fa-solid fa-shield-halved"></i> 서울시 소상공인 패널(5차) svyA115(99%) 안전 대기 &amp; 구글 시트 기록 활성'
                            : (isMetrix
                              ? '<i class="fa-solid fa-check-double"></i> 설문 응답 가이드 저장 완료 (98% 안전 대기)'
                              : '<i class="fa-solid fa-check-double"></i> 3개 업종 그룹별 마스터 기준점 &amp; 평가 가이드 활성'))))))))));
        badgeMasterStatus.className = 'badge-status badge-blueprint ready';
      }

      if (showNotification) {
        const saveMsg = isEnergyTransportCommercial
          ? '✓ 2026년 에너지총조사 수송부문(영업용 개인택시·화물 23건) 오토서베이 가이드 및 면접원 설정이 저장되었습니다.'
          : (isEnergyTransportPrivate
            ? '✓ 2026년 에너지총조사 수송부문(자가용·관용차 46건) 정합성 가이드 및 면접원 설정이 저장되었습니다.'
            : (isGallupAgriwork
              ? '✓ 2025년 기준 농업고용인력 실태조사 자동화 정책(완료모드·서명보존·고용유형·품목시나리오)이 저장되었습니다.'
              : (isRelimForestry
                ? '✓ 2025년 기준 산림·정원산업조사 응답 정합성 가이드 및 구글 시트 연동 설정이 저장되었습니다.'
                : (isKmacKbpi
                  ? '✓ 2027년 K-BPI 브랜드파워 조사 응답 가이드라인(구입경험 연동·채널·정지지점)이 저장되었습니다.'
                  : (isGlobalriLiteracy
                    ? '✓ 제5차 성인문해능력조사 나이대별(20대·30대·40대·50대·60대·70대+) 응답 가이드라인이 저장되었습니다.'
                    : (isHrcEnergy
                      ? '✓ 2025년 기준 에너지총조사 [건물] 정책 가이드라인(기존 입력값 보존 규칙)이 저장되었습니다.'
                      : (isKona
                        ? '✓ 화성특례시 청소년 설문조사 기준 가이드라인이 성공적으로 저장되었습니다.'
                        : ((isMetrix || isMetrixSeoul)
                          ? '✓ 소상공인 사업체 패널조사 설문 응답 가이드가 저장되었습니다.'
                          : (isAssoc 
                            ? '✓ 상인회 24단계 정책 가이드라인(F5~G4)이 성공적으로 저장되었습니다.'
                            : '✓ 3개 업종 그룹별 마스터 기준점 및 조사원 평가 가이드(H1~H3)가 성공적으로 저장되었습니다.')))))))));
        appendLog('success', saveMsg);
        showToast(saveMsg.replace(/^✓\s*/, ''), 'success');
      }

      setTimeout(() => {
        if (btnSaveBaseline) {
          btnSaveBaseline.innerHTML = `<i class="fa-solid fa-floppy-disk"></i> ${isEnergyTransportCommercial ? '수송(영업용) 정합성 가이드 저장' : (isEnergyTransportPrivate ? '수송(자가용) 정합성 정책 저장' : (isGallupAgriwork ? '농업고용인력 자동화 정책 저장' : (isRelimForestry ? '산림·정원산업조사 응답 가이드 저장' : (isKmacKbpi ? 'K-BPI 응답 가이드 저장' : (isGlobalriLiteracy ? '나이대별 응답 가이드 저장' : (isHrcEnergy ? '에너지총조사 [건물] 기준 가이드 저장' : (isKona ? '청소년 설문 기준 가이드 저장' : (isAssoc ? '상인회 정책 가이드 저장' : (isMetrix ? '설문 가이드 저장' : '마스터 기준점 &amp; 조사원 평가 가이드 저장')))))))))}`;
          btnSaveBaseline.className = 'btn-pill btn-pill-primary';
        }
      }, 2500);
      updateButtonStates();

      return true;
    } catch (err) {
      if (btnSaveBaseline) btnSaveBaseline.disabled = false;
      if (showNotification) showToast('기준점 저장 실패: ' + err.message, 'error');
      appendLog('error', `기준점 저장 실패: ${err.message}`);
      return false;
    }
  }

  if (btnSaveBaseline) {
    btnSaveBaseline.addEventListener('click', () => saveBaseline(true));
  }

  // 3개 업종 그룹 네비게이션 탭 및 일괄 복사 버튼 바인딩
  const tabGroup1 = document.getElementById('tab-group1');
  const tabGroup2 = document.getElementById('tab-group2');
  const tabGroup3 = document.getElementById('tab-group3');
  const btnCopyToAll = document.getElementById('btn-copy-to-all-groups');
  const btnImportCampBaseline = document.getElementById('btn-import-campaign-baseline');

  if (tabGroup1) tabGroup1.addEventListener('click', () => switchGroupTab('group1'));
  if (tabGroup2) tabGroup2.addEventListener('click', () => switchGroupTab('group2'));
  if (tabGroup3) tabGroup3.addEventListener('click', () => switchGroupTab('group3'));
  if (btnCopyToAll) btnCopyToAll.addEventListener('click', copyActiveGroupToAll);

  if (btnImportCampBaseline) {
    btnImportCampBaseline.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/campaigns');
        if (!res.ok) throw new Error('캠페인 목록을 불러올 수 없습니다.');
        const camps = await res.json();
        const otherCamps = (camps || []).filter(c => c.id !== campId && (c.hasMasterBaseline || c.masterBaseline || c.hasMasterBlueprint));
        if (otherCamps.length === 0) {
          showToast('가져올 수 있는 기준점이 설정된 다른 캠페인이 없습니다.', 'warn');
          return;
        }

        const selectedId = await showSelectModal({
          title: '다른 캠페인 기준점 불러오기',
          message: '1/2/3그룹 마스터 기준점을 복제해 올 원본 캠페인을 선택하세요.',
          options: otherCamps.map(c => ({
            value: c.id,
            label: c.title,
            sublabel: `점포 ${c.quotaSummary?.totalCount ?? c.quotaDatabase?.length ?? 0}개`
          })),
          confirmText: '선택한 기준점 복제'
        });
        if (!selectedId) return;

        const sourceCamp = otherCamps.find(c => c.id === selectedId);
        if (!sourceCamp) return;

        const confirmed = await showConfirmModal({
          title: '마스터 기준점 복제 확인',
          message: `"${sourceCamp.title}"의 1/2/3그룹 마스터 기준점을 이 캠페인에 복제 적용하시겠습니까?`,
          confirmText: '복제 적용'
        });
        if (!confirmed) return;

        btnImportCampBaseline.disabled = true;
        btnImportCampBaseline.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 복제 중...';

        const importRes = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/import-baseline`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sourceCampaignId: sourceCamp.id })
        });
        const importData = await importRes.json();
        if (!importRes.ok) throw new Error(importData.error || '복제 실패');

        showToast(`"${sourceCamp.title}"의 1/2/3그룹 마스터 기준점이 적용되었습니다.`, 'success');
        await loadBlueprint();

        btnImportCampBaseline.disabled = false;
        btnImportCampBaseline.innerHTML = '<i class="fa-solid fa-file-import text-primary-color"></i> 다른 캠페인 기준점 불러오기';
      } catch (err) {
        showToast('기준점 불러오기 실패: ' + err.message, 'error');
        if (btnImportCampBaseline) {
          btnImportCampBaseline.disabled = false;
          btnImportCampBaseline.innerHTML = '<i class="fa-solid fa-file-import text-primary-color"></i> 다른 캠페인 기준점 불러오기';
        }
      }
    });
  }

  // ------------------------------------------------------------------------
  // 6. 실행 제어 파이프라인 (단일 검증 & 전체 배치 연속 가동)
  // ------------------------------------------------------------------------
  // [버튼 1] 1번 쿼터 파일럿 검증 (Agree 직전 안전 대기 / 에너지총조사 단건 완료)
  btnPilot.addEventListener('click', async () => {
    const quotaDb = currentCampaign?.quotaDatabase || [];
    if (quotaDb.length === 0) {
      alert('캠페인에 등록된 쿼터가 없습니다. 먼저 쿼터를 불러와 주세요.');
      return;
    }

    const isMetrix = (currentCampaign?.surveyType === 'metrix_panel');
    const isMetrixSeoul = (currentCampaign?.surveyType === 'metrix_seoul_panel');
    const isKona = (currentCampaign?.surveyType === 'kona_youth');
    const isHrcEnergy = (currentCampaign?.surveyType === 'hrc_energy');
    const isGlobalriLiteracy = (currentCampaign?.surveyType === 'globalri_literacy');
    const isGallupReturnFarm = (currentCampaign?.surveyType === 'gallup_return_farm');
    const isGallupAgriwork = (currentCampaign?.surveyType === 'gallup_agriwork');
    const isKmacKbpi = (currentCampaign?.surveyType === 'kmac_kbpi');
    const isRelimForestry = (currentCampaign?.surveyType === 'relim_forestry');
    const isEnergyTransportPrivate = (currentCampaign?.surveyType === 'energy_transport_private');
    const isEnergyTransportCommercial = (currentCampaign?.surveyType === 'energy_transport_commercial');
    const isPublicLangVulnerable = (currentCampaign?.surveyType === 'public_lang_vulnerable');
    const isMetrixDisability = (currentCampaign?.surveyType === 'metrix_disability');
    const isDigitalLiteracy6699 = (currentCampaign?.surveyType === 'digital_literacy_6699');
    const isNuacPeaceInterview = (currentCampaign?.surveyType === 'nuac_peace_interview');
    const isNotClosed = (b) => !b.isClosedBiz && !String(b.bizStatus || '').includes('폐업') && b.quotaStatus !== 'excluded' && !String(b.status || '').includes('인원초과') && !String(b.quotaStatus || '').includes('인원초과');
    const firstBiz = isNuacPeaceInterview
      ? (quotaDb.find((b, idx) => checkedNuacSeqs.has(Number(b.index || b.seq || (idx + 1))) && !isQuotaItemDone(b, 'nuac_peace_interview'))
        || quotaDb.find(b => !isQuotaItemDone(b, 'nuac_peace_interview'))
        || quotaDb[0])
      : isDigitalLiteracy6699
      ? (quotaDb.find((b, idx) => checkedLit6699Seqs.has(Number(b.index || b.seq || (idx + 1))) && !isQuotaItemDone(b, 'digital_literacy_6699'))
        || quotaDb.find(b => !isQuotaItemDone(b, 'digital_literacy_6699'))
        || quotaDb[0])
      : (isMetrixDisability
      ? (quotaDb.find((b, idx) => checkedDisabilitySeqs.has(Number(b.index || b.seq || (idx + 1))) && !isQuotaItemDone(b, 'metrix_disability'))
        || quotaDb.find(b => !isQuotaItemDone(b, 'metrix_disability'))
        || quotaDb[0])
      : (isPublicLangVulnerable
      ? (quotaDb.find((b, idx) => checkedPublicLangSeqs.has(Number(b.index || b.seq || (idx + 1))) && !isQuotaItemDone(b, 'public_lang_vulnerable'))
        || quotaDb.find(b => !isQuotaItemDone(b, 'public_lang_vulnerable'))
        || quotaDb[0])
      : (isEnergyTransportCommercial
      ? (quotaDb.find((b, idx) => checkedEtcSeqs.has(Number(b.index || b.seq || (idx + 1))) && !isQuotaItemDone(b, 'energy_transport_commercial') && (b.capiResid || b.slotUrl || b.surveyUrl))
        || quotaDb.find(b => !isQuotaItemDone(b, 'energy_transport_commercial') && (b.capiResid || b.slotUrl || b.surveyUrl))
        || quotaDb.find((b, idx) => checkedEtcSeqs.has(Number(b.index || b.seq || (idx + 1))) && !isQuotaItemDone(b, 'energy_transport_commercial'))
        || quotaDb.find(b => !isQuotaItemDone(b, 'energy_transport_commercial'))
        || quotaDb[0])
      : (isEnergyTransportPrivate
        ? (quotaDb.find((b, idx) => checkedEtpSeqs.has(Number(b.index || b.seq || (idx + 1))) && !isQuotaItemDone(b, 'energy_transport_private'))
          || quotaDb.find(b => !isQuotaItemDone(b, 'energy_transport_private'))
          || quotaDb[0])
        : (isGallupAgriwork
          ? (quotaDb.find((b, idx) => checkedAgriworkSeqs.has(Number(b.index || b.seq || (idx + 1))) && !isQuotaItemDone(b, 'gallup_agriwork'))
            || quotaDb.find(b => !isQuotaItemDone(b, 'gallup_agriwork') && b.quotaStatus !== 'pilot_done')
            || quotaDb.find(b => !isQuotaItemDone(b, 'gallup_agriwork'))
            || quotaDb[0])
          : (isRelimForestry
            ? (quotaDb.find((b, idx) => !b.isClosedBiz && checkedRelimSeqs.has(Number(b.index || b.seq || (idx + 1))) && b.quotaStatus !== 'completed')
              || quotaDb.find(b => !isQuotaItemDone(b, 'relim_forestry'))
              || quotaDb.find(b => !b.isClosedBiz && b.quotaStatus !== 'completed')
              || quotaDb[0])
            : (isKmacKbpi
              ? (quotaDb.find((b, idx) => checkedKbpiSeqs.has(Number(b.index || b.seq || (idx + 1))) && !isQuotaItemDone(b, 'kmac_kbpi'))
                || quotaDb.find(b => !isQuotaItemDone(b, 'kmac_kbpi') && b.quotaStatus !== 'pilot_done')
                || quotaDb.find(b => !isQuotaItemDone(b, 'kmac_kbpi'))
                || quotaDb[0])
              : (isMetrix
                ? (quotaDb.find(b => isNotClosed(b) && checkedMetrixSeqs.has(Number(b.index || b.seq)) && b.quotaStatus !== 'completed' && b.status !== '완료')
                  || quotaDb.find(b => isNotClosed(b) && b.quotaStatus !== 'completed' && b.status !== '완료' && b.quotaStatus !== 'pilot_done' && !/98%|99%/.test(String(b.quotaStatus || '')) && !/98%|99%/.test(String(b.status || '')))
                  || quotaDb.find(b => isNotClosed(b) && b.quotaStatus !== 'completed' && b.status !== '완료')
                  || quotaDb.find(b => isNotClosed(b)))
                : (isMetrixSeoul
                  ? (quotaDb.find(b => checkedSeoulSeqs.has(Number(b.index || b.seq)) && b.quotaStatus !== 'completed' && !String(b.status || '').includes('완료(100%)'))
                    || quotaDb.find(b => b.quotaStatus !== 'completed' && !String(b.status || '').includes('완료(100%)') && b.quotaStatus !== 'pilot_done')
                    || quotaDb.find(b => b.quotaStatus !== 'completed' && !String(b.status || '').includes('완료(100%)'))
                    || quotaDb[0])
                  : (isGallupReturnFarm
                    ? (quotaDb.find(b => checkedGallupSeqs.has(Number(b.index || b.seq)) && b.quotaStatus !== 'completed' && b.status !== '조사완료')
                      || quotaDb.find(b => b.quotaStatus !== 'completed' && b.status !== '조사완료' && b.quotaStatus !== 'pilot_done')
                      || quotaDb.find(b => b.quotaStatus !== 'completed' && b.status !== '조사완료')
                      || quotaDb[0])
                    : (isHrcEnergy
                      ? (quotaDb.find((b, idx) => checkedHrcSeqs.has(Number(b.index || b.seq || (idx + 1))) && !isHrcItemDone(b) && !isHrcItemExcluded(b))
                        || quotaDb.find(b => b.selectionType === '선정' && !isHrcItemDone(b) && !isHrcItemExcluded(b))
                        || quotaDb.find(b => !isHrcItemDone(b) && !isHrcItemExcluded(b))
                        || quotaDb[0])
                      : ((isKona || isGlobalriLiteracy)
                        ? (quotaDb.find(b => b.quotaStatus !== 'completed' && b.status !== '완료') || quotaDb[0])
                        : quotaDb[0]))))))))))));
    const firstSlot = firstBiz?.surveyUrl || firstBiz?.slotUrl || firstBiz?.householdUrl || (isNuacPeaceInterview ? 'https://docs.google.com/forms/d/e/1FAIpQLSfnbqrZJtyrEwcgCBctj095nYaZ3mD7AdhvF7eIDVdMVJpExw/viewform' : (isDigitalLiteracy6699 ? 'https://g-smartdata.co.kr/Custom/6699/household/admin.html' : (isMetrixDisability ? `https://survey.metrix.co.kr/?ACCESS_KEY=9bd8c5d7fb6341259b9f&grpid=&UID=${encodeURIComponent(String(firstBiz?.uid || '1181'))}` : (isPublicLangVulnerable ? 'https://svybx.kr/sp7/S21617bz2928/in.asp' : (isEnergyTransportCommercial ? (firstBiz?.capiResid ? `https://svybx.kr/sp7/S21756wrhm32/?pid=S21756wrhm32&grpid=list&resid=${encodeURIComponent(firstBiz.capiResid)}&rtype=1` : '') : (isEnergyTransportPrivate ? 'https://g-smartdata.co.kr/Contact/Login/?SNUM=6470' : (isGallupAgriwork ? 'https://agriwork.gallup.co.kr/survey/login.asp' : (isRelimForestry ? `https://relim.svybx.kr/?pid=S21629axjxr5&grpid=list&resid=${firstBiz?.resid || ''}&fwid=S21629axjxr5${firstBiz?.accountKey || '2009'}` : (isKmacKbpi ? 'https://isurvey.kmaresearch.co.kr/sy/login' : (isMetrix ? 'https://survey.metrix.co.kr/Contact/?SNUM=622' : (isMetrixSeoul ? 'https://metrix.svybx.kr/sp7/S21401by41s3/mlist.asp' : (isGallupReturnFarm ? 'https://rs.gallup.co.kr/webApp/response/ResponseIdStart_20263603.asp?p_vr_no=317729C6AC&p_intrvw_id=076_000009&p_intrvw_nm=%EB%B0%B1%EC%98%81%EC%9E%90&p_rspns_mthd=P&p_mode=W' : (isHrcEnergy ? `https://tapi.hrcglobal.com/q260342/AnswerInfo4?pid=${firstBiz?.uid || ''}&page=1` : (isKona ? 'https://voting.konachain.co.kr/s-a/IADHBGDHCEFBJQCL' : ''))))))))))))));
    const targetPilotIdx = firstBiz?.index || firstBiz?.seq || 1;

    // 1번 쿼터 슬롯 매핑 검증
    if (!firstSlot) {
      if (isEnergyTransportCommercial) {
        await openBindCommercialCapiModal(targetPilotIdx);
        return;
      }
      if (isMetrix || isMetrixSeoul || isRelimForestry || isEnergyTransportPrivate) {
        alert(`⚠️ 1번 쿼터 [${firstBiz?.companyName || '1번 대상'}]에 설문 URL(slotUrl)이 존재하지 않습니다.`);
      } else {
        alert(`⚠️ 1번 쿼터 [${firstBiz?.companyName || '1번 점포'}]에 케이스탯 전용 설문 슬롯 URL이 매핑되지 않았습니다.\n\n중복 설문 방지를 위해 모든 쿼터에 고유 슬롯이 매핑되어야 합니다.\n상단의 [🔗 케이스탯 슬롯 1:1 매핑] 버튼을 눌러 슬롯을 매칭한 후 파일럿 검증을 진행해 주세요.`);
        if (typeof window.openSlotModal === 'function') window.openSlotModal();
      }
      return;
    }

    let surveyUrl = firstSlot;
    if (inputSurveyUrl) inputSurveyUrl.value = firstSlot;

    try {
      setRunningState(true);
      openMonitorDrawer();
      resetTimelineChips();
      if (isNuacPeaceInterview) {
        const isSafeWait = checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : false;
        appendLog('info', `🎯 [평화통일 국민인터뷰 단건 실행] #${targetPilotIdx} (${firstBiz.region || '서울'}·${firstBiz.ageGroup || ''}·${firstBiz.gender || ''}) Google Forms 자동 입력을 ${isSafeWait ? 'Dry-Run 제출직전 대기' : '100% 최종 제출'} 모드로 진행합니다...`);
      } else if (isDigitalLiteracy6699) {
        const isSafeWait = checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true;
        appendLog('info', `🎯 [성인디지털문해능력 SNUM=6699 단건 실행] #${targetPilotIdx} "${firstBiz.name || '응답자'}" (${firstBiz.hhid || ''} #${firstBiz.memberNo || ''} · ${firstBiz.ageGroup || ''} · 오답 ${firstBiz.wrongRate ?? 0}%) Playwright 자동화를 ${isSafeWait ? 'QQ 99% 완료 직전 안전 대기' : '100% 최종 제출'} 모드로 진행합니다...`);
      } else if (isMetrixDisability) {
        const isSafeWait = checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true;
        appendLog('info', `🎯 [장애인 재난안전 SNUM=666 단건 실행] #${targetPilotIdx} "${firstBiz.respondentName || '응답자'}" (UID=${firstBiz.uid} · ${firstBiz.code} · ${firstBiz.disabilityType || ''} · ${firstBiz.severity || ''}) 전 237노드 Playwright 자동화를 ${isSafeWait ? 'DDQ 완료 직전 안전 대기' : '100% 최종 제출'} 모드로 진행합니다...`);
      } else if (isPublicLangVulnerable) {
        appendLog('info', `🎯 [취약계층 공공언어 이해도 조사 단건 실행] #${targetPilotIdx} "${firstBiz.name || firstBiz.respondentName || '대상자'}" (${firstBiz.vulnerableGroup || ''} · ${firstBiz.gender || ''} · ${firstBiz.age || ''}세 · ${firstBiz.education || ''}) 연령×학력 이해도 + Q5 50단어 5티어 + 5~7분 자연 페이싱으로 svyG025.asp 완료 직전까지 진행합니다...`);
      } else if (isEnergyTransportCommercial) {
        appendLog('info', `🎯 [에너지총조사 수송(영업용) 단건 99% 실행] #${targetPilotIdx} "[${firstBiz.region}] ${firstBiz.companyName}" (${firstBiz.vehicleModelDesc} · 응답자 ${firstBiz.respondentName} · ${firstBiz.capiResid || ''}) svyF001~마지막 문항 저장 및 Out.asp 직전(99%) 안전 대기를 시작합니다...`);
      } else if (isEnergyTransportPrivate) {
        appendLog('info', `🎯 [에너지총조사 수송(자가용) 단건 99% 실행] #${targetPilotIdx} "[${firstBiz.region}] ${firstBiz.cellLabel}" (${firstBiz.vehicleBrand} ${firstBiz.vehicleModel} · 응답자 ${firstBiz.respondentName}) RE_1~I04 서버 저장 및 AGREE(99%) 안전 대기를 시작합니다...`);
      } else if (isGallupAgriwork) {
        const isSafeWait = Boolean(checkSafetyGuard?.checked);
        appendLog('info', `🎯 [2025년 농업고용인력 단건 실행] #${targetPilotIdx} "${firstBiz.name}" (${firstBiz.surveySubTypeLabel || '경영체'} · 리스트ID: ${firstBiz.listId} · 면접원: ${firstBiz.surveyorName || ''}) 시트 정합 시나리오 · 서명 보존/생성 · GPS 주입 후 ${isSafeWait ? 'Page LAST 완료직전 대기' : '최종 [조사완료] 100% 제출'}를 진행합니다...`);
      } else if (isRelimForestry) {
        appendLog('info', `🎯 [산림·정원산업조사 단건 99% 실행] #${targetPilotIdx} "${firstBiz.companyName}" (resid=${firstBiz.resid}, KSIC=${firstBiz.ksicCode}, 산림비중=${firstBiz.forestryRatioPct}%) svyI001~svyI058(DQ 99%) 안전 완주를 시작합니다...`);
      } else if (isKmacKbpi) {
        const kbpiCurPol = collectKmacKbpiPolicyFromDom(currentCampaign?.policy || currentCampaign?.guidelineConfig?.kbpiPolicy || {});
        const kbpiStopDesc = kbpiCurPol.pilotStopAtStep === 'Q4'
          ? '1번째 품목 [문항 4] 도달 시 일시 정지합니다...'
          : '전 품목 응답 후 완료 직전(ZQ6)에서 안전 대기합니다...';
        appendLog('info', `🎯 [2027년 K-BPI 단건 실행] #${targetPilotIdx} "${firstBiz.name || firstBiz.companyName}" (${firstBiz.uid}, ${firstBiz.region}/${firstBiz.gender}/${firstBiz.ageGroup}) GP1(${firstBiz.gpsLabel || firstBiz.region}) 미세분산 주입 ➔ 신상정보 ➔ SQ1 모두 없다 ➔ ${kbpiStopDesc}`);
      } else if (isMetrixSeoul) {
        appendLog('info', `🎯 [서울시 소상공인 패널조사 단건 99% 실행] "${firstBiz.companyName}" (resid=${firstBiz.resid || firstBiz.uid}, 계정=${firstBiz.accountKey || '2010'}) svyA115.asp(99% 동의서)까지 안전 진행 및 구글 스프레드시트 자동 기록을 시작합니다...`);
      } else if (isGallupReturnFarm) {
        appendLog('info', `🎯 [한국갤럽 귀농실태조사 단건 실행] "${firstBiz.name || firstBiz.ceoName}" (가구 ID: ${firstBiz.id} · ${firstBiz.eupMyeon || ''}) 홍천군 GPS 주입 · 방문기록 검증 · 8종 전자서명 · Page 118 완료 직전까지 자동 진행합니다...`);
      } else if (isGlobalriLiteracy) {
        appendLog('info', `🎯 [성인문해능력조사 Part A~C 실행] "${firstBiz.memberName || firstBiz.ceoName}" (LID ${firstBiz.lid} · ${firstBiz.ageGroupLabel || ''}) 나이대별 가이드 적용 및 Part C 채점 저장 후 D1 수기 대기를 진행합니다...`);
      } else if (isHrcEnergy) {
        appendLog('info', `🎯 [에너지총조사 단건 실행] "${firstBiz.buildingName || firstBiz.companyName}" (UID: ${firstBiz.uid}) 기존 입력 항목을 100% 보존하며 설문을 진행합니다...`);
      } else if (isKona) {
        appendLog('info', `🎯 [코나 청소년 파일럿 시작] "${firstBiz.companyName}" (IDX: ${firstBiz.idx}) 1~40번 입력 및 제출 직전 캡처 검증을 진행합니다...`);
      } else if (isMetrix) {
        appendLog('info', `🎯 [경기도 소상공인 패널 단건 실행] #${targetPilotIdx} "${firstBiz.companyName}" (UID: ${firstBiz.uid}, 조사원: ${firstBiz.surveyorId || '강영미'}) [컨택] 휴대폰 저장 ➔ [설문참여] ➔ 98~99% 안전 대기 완주를 진행합니다...`);
      } else {
        appendLog('info', `🎯 [1번 단일 검증 시작] "${firstBiz.companyName}" 점포로 Q1부터 Agree.asp까지 안전 완주를 진행합니다... (슬롯: #${firstBiz.slotIndex || 1})`);
      }

      // 기준점 자동 저장
      await saveBaseline(false);

      const pilotBody = {
        surveyUrl,
        quotaIndex: targetPilotIdx
      };
      if (isNuacPeaceInterview) {
        pilotBody.safetyGuard = checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : false;
        pilotBody.policy = { ...(currentCampaign?.nuacPeacePolicy || {}), ...(nuacPeacePolicyState || {}), stopBeforeComplete: pilotBody.safetyGuard };
      } else if (isDigitalLiteracy6699) {
        pilotBody.safetyGuard = checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true;
        pilotBody.policy = { ...(currentCampaign?.digitalLiteracyPolicy || {}), ...(digitalLiteracyPolicyState || {}), stopBeforeComplete: pilotBody.safetyGuard };
      } else if (isMetrixDisability) {
        pilotBody.safetyGuard = checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true;
        pilotBody.policy = { ...(currentCampaign?.disabilityPolicy || {}), ...(disabilityPolicyState || {}), stopBeforeComplete: pilotBody.safetyGuard };
      } else if (isPublicLangVulnerable) {
        pilotBody.safetyGuard = checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true;
        pilotBody.policy = { ...(currentCampaign?.publicLangPolicy || {}), ...(publicLangPolicyState || {}), stopBeforeComplete: pilotBody.safetyGuard };
      } else if (isHrcEnergy || isGallupAgriwork || isEnergyTransportPrivate || isEnergyTransportCommercial) {
        pilotBody.safetyGuard = (isEnergyTransportPrivate || isEnergyTransportCommercial) ? true : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : false);
      }

      const res = await fetch(`/api/campaigns/${campId}/pilot-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(pilotBody)
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '파일럿 실행 실패');
      appendLog('success', data.message);
    } catch (err) {
      appendLog('error', `파일럿 실행 실패: ${err.message}`);
      setRunningState(false);
      alert(`단건/파일럿 실행 실패:\n${err.message}`);
    }
  });

  // [버튼 2] 선택/전체 쿼터 배치 연속 가동
  const triggerBatchRun = async (modeOrEvent) => {
    const runMode = (typeof modeOrEvent === 'string') ? modeOrEvent : 'selected';
    const quotaDb = currentCampaign?.quotaDatabase || [];
    if (quotaDb.length === 0) {
      alert('캠페인에 등록된 쿼터가 없습니다. 먼저 쿼터를 불러와 주세요.');
      return;
    }

    const isMetrix = (currentCampaign?.surveyType === 'metrix_panel');
    const isMetrixSeoul = (currentCampaign?.surveyType === 'metrix_seoul_panel');
    const isKona = (currentCampaign?.surveyType === 'kona_youth');
    const isHrcEnergy = (currentCampaign?.surveyType === 'hrc_energy');
    const isGlobalriLiteracy = (currentCampaign?.surveyType === 'globalri_literacy');
    const isGallupReturnFarm = (currentCampaign?.surveyType === 'gallup_return_farm');
    const isGallupAgriwork = (currentCampaign?.surveyType === 'gallup_agriwork');
    const isKmacKbpi = (currentCampaign?.surveyType === 'kmac_kbpi');
    const isRelimForestry = (currentCampaign?.surveyType === 'relim_forestry');
    const isEnergyTransportPrivate = (currentCampaign?.surveyType === 'energy_transport_private');
    const isEnergyTransportCommercial = (currentCampaign?.surveyType === 'energy_transport_commercial');
    const isDaanalUnfairTrade = (currentCampaign?.surveyType === 'daanal_unfair_trade');
    const isPublicLangVulnerable = (currentCampaign?.surveyType === 'public_lang_vulnerable');
    const isMetrixDisability = (currentCampaign?.surveyType === 'metrix_disability');
    const isDigitalLiteracy6699 = (currentCampaign?.surveyType === 'digital_literacy_6699');
    const isNuacPeaceInterview = (currentCampaign?.surveyType === 'nuac_peace_interview');
    const firstQuota = quotaDb.find(b => b.index === 1) || quotaDb[0];
    const firstDone = firstQuota && (firstQuota.quotaStatus === 'pilot_done' || firstQuota.quotaStatus === 'completed' || firstQuota.status === '완료' || /98%|99%/.test(String(firstQuota.quotaStatus || '')) || /98%|99%/.test(String(firstQuota.status || '')));
    const startIdx = (isNuacPeaceInterview || isDigitalLiteracy6699 || isMetrixDisability || isPublicLangVulnerable || isDaanalUnfairTrade || isEnergyTransportCommercial || isEnergyTransportPrivate || isGallupAgriwork || isRelimForestry || isKmacKbpi || isKona || isHrcEnergy || isGlobalriLiteracy || isGallupReturnFarm || isMetrixSeoul || isMetrix) ? 1 : (firstDone ? 2 : 1);

    // 1:1 슬롯 매핑 전수 검증 및 선택 항목 필터링
    let selectedTargetIndices = null;
    let targets = [];
    if (isNuacPeaceInterview) {
      const indexedActive = quotaDb
        .map((b, idx) => ({ item: b, seq: Number(b.index || b.seq || (idx + 1)) }))
        .filter(r => !isQuotaItemDone(r.item, 'nuac_peace_interview'));
      if (indexedActive.length === 0) {
        alert('실행할 미완료 평화통일 100만 국민인터뷰 응답이 없습니다.');
        return;
      }
      const checkedRows = indexedActive.filter(r => checkedNuacSeqs.has(r.seq));
      if (checkedRows.length > 0 && runMode !== 'all') {
        targets = checkedRows.map(r => r.item);
        selectedTargetIndices = checkedRows.map(r => r.seq);
      } else {
        targets = indexedActive.map(r => r.item);
        selectedTargetIndices = indexedActive.map(r => r.seq);
      }
    } else if (isDigitalLiteracy6699) {
      const indexedActive = quotaDb
        .map((b, idx) => ({ item: b, seq: Number(b.index || b.seq || (idx + 1)) }))
        .filter(r => !isQuotaItemDone(r.item, 'digital_literacy_6699'));
      if (indexedActive.length === 0) {
        alert('실행할 미완료 성인디지털문해능력(SNUM=6699) 대상자가 없습니다.');
        return;
      }
      const checkedRows = indexedActive.filter(r => checkedLit6699Seqs.has(r.seq));
      if (checkedRows.length > 0 && runMode !== 'all') {
        targets = checkedRows.map(r => r.item);
        selectedTargetIndices = checkedRows.map(r => r.seq);
      } else {
        targets = indexedActive.map(r => r.item);
        selectedTargetIndices = indexedActive.map(r => r.seq);
      }
    } else if (isMetrixDisability) {
      const indexedActive = quotaDb
        .map((b, idx) => ({ item: b, seq: Number(b.index || b.seq || (idx + 1)) }))
        .filter(r => !isQuotaItemDone(r.item, 'metrix_disability'));
      if (indexedActive.length === 0) {
        alert('실행할 미완료 장애인 재난안전 실태조사 쿼터가 없습니다.');
        return;
      }
      const checkedRows = indexedActive.filter(r => checkedDisabilitySeqs.has(r.seq));
      if (checkedRows.length > 0 && runMode !== 'all') {
        targets = checkedRows.map(r => r.item);
        selectedTargetIndices = checkedRows.map(r => r.seq);
      } else {
        targets = indexedActive.map(r => r.item);
        selectedTargetIndices = indexedActive.map(r => r.seq);
      }
    } else if (isPublicLangVulnerable) {
      const indexedActive = quotaDb
        .map((b, idx) => ({ item: b, seq: Number(b.index || b.seq || (idx + 1)) }))
        .filter(r => !isQuotaItemDone(r.item, 'public_lang_vulnerable'));
      if (indexedActive.length === 0) {
        alert('실행할 미완료 공공언어 실태조사 쿼터가 없습니다.');
        return;
      }
      const checkedRows = indexedActive.filter(r => checkedPublicLangSeqs.has(r.seq));
      if (checkedRows.length > 0 && runMode !== 'all') {
        targets = checkedRows.map(r => r.item);
        selectedTargetIndices = checkedRows.map(r => r.seq);
      } else {
        targets = indexedActive.map(r => r.item);
        selectedTargetIndices = indexedActive.map(r => r.seq);
      }
    } else if (isDaanalUnfairTrade) {
      const indexedActive = quotaDb
        .map((b, idx) => ({ item: b, seq: Number(b.index || b.seq || (idx + 1)) }))
        .filter(r => !isQuotaItemDone(r.item, 'daanal_unfair_trade'));
      if (indexedActive.length === 0) {
        alert('실행할 미완료 소상공인 불공정거래 실태조사 쿼터가 없습니다.');
        return;
      }
      const checkedRows = indexedActive.filter(r => checkedDaanalSeqs.has(r.seq));
      if (checkedRows.length > 0 && runMode !== 'all') {
        targets = checkedRows.map(r => r.item);
        selectedTargetIndices = checkedRows.map(r => r.seq);
      } else {
        targets = indexedActive.map(r => r.item);
        selectedTargetIndices = indexedActive.map(r => r.seq);
      }
    } else if (isEnergyTransportCommercial) {
      const indexedActive = quotaDb
        .map((b, idx) => ({ item: b, seq: Number(b.index || b.seq || (idx + 1)) }))
        .filter(r => !isQuotaItemDone(r.item, 'energy_transport_commercial'));
      if (indexedActive.length === 0) {
        alert('실행할 미완료 수송(영업용) 쿼터가 없습니다. (23건 모두 완료직전 대기/완료 상태입니다)');
        return;
      }
      const checkedRows = indexedActive.filter(r => checkedEtcSeqs.has(r.seq));
      if (checkedRows.length === 0) {
        alert('한 번에 23건을 일괄 구동하지 않도록 [구분자별 분할 실행]이 적용되어 있습니다.\n\nSTEP 3의 [구분자 카드](예: 서울 · 개인택시운송업 / 인천 · 개인화물운송업) 또는 STEP 1 상단 구분자 필터를 먼저 클릭해 실행할 그룹을 선택해 주세요.');
        const segPanel = document.getElementById('universal-step3-segment-panel') || document.getElementById('etc-segment-filter-bar');
        if (segPanel) segPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      const boundCheckedRows = checkedRows.filter(r => Boolean(r.item.capiResid || r.item.slotUrl || r.item.surveyUrl));
      if (boundCheckedRows.length === 0) {
        alert(`선택한 ${checkedRows.length}건에 아직 GIFT CAPI 설문 URL이 바인딩되지 않았습니다.\n\n먼저 GIFT 포털([면접원] 로그인 ➔ pt-project ➔ [조사 새로 시작] ➔ [조사시작])에서 열린 svybx.kr URL을 붙여넣어 바인딩해 주세요.`);
        await openBindCommercialCapiModal(null);
        return;
      }
      targets = boundCheckedRows.map(r => r.item);
      selectedTargetIndices = boundCheckedRows.map(r => r.seq);
    } else if (isEnergyTransportPrivate) {
      const indexedActive = quotaDb
        .map((b, idx) => ({ item: b, seq: Number(b.index || b.seq || (idx + 1)) }))
        .filter(r => !isQuotaItemDone(r.item, 'energy_transport_private'));
      if (indexedActive.length === 0) {
        alert('실행할 미완료 수송(자가용) 쿼터가 없습니다. (46건 모두 완료직전 대기/완료 상태입니다)');
        return;
      }
      const checkedRows = indexedActive.filter(r => checkedEtpSeqs.has(r.seq));
      if (checkedRows.length === 0) {
        alert('한 번에 46건을 일괄 구동하지 않도록 [구분자별 분할 실행]이 적용되어 있습니다.\n\nSTEP 3의 [구분자 카드](예: 서울 · 승합 / 인천 · 화물) 또는 STEP 1 상단 구분자 필터를 먼저 클릭해 실행할 그룹을 선택해 주세요.');
        const segPanel = document.getElementById('universal-step3-segment-panel') || document.getElementById('etp-segment-filter-bar');
        if (segPanel) segPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      targets = checkedRows.map(r => r.item);
      selectedTargetIndices = checkedRows.map(r => r.seq);
    } else if (isGallupAgriwork) {
      const indexedActive = quotaDb
        .map((b, idx) => ({ item: b, seq: Number(b.index || b.seq || (idx + 1)) }))
        .filter(r => !isQuotaItemDone(r.item, 'gallup_agriwork'));
      if (indexedActive.length === 0) {
        alert('실행할 미완료 농업고용인력 쿼터가 없습니다. (전체 127건이 완료되었습니다)');
        return;
      }
      const checkedRows = indexedActive.filter(r => checkedAgriworkSeqs.has(r.seq));
      if (checkedRows.length > 0) {
        targets = checkedRows.map(r => r.item);
        selectedTargetIndices = checkedRows.map(r => r.seq);
      } else if (runMode === 'all') {
        targets = indexedActive.map(r => r.item);
        selectedTargetIndices = indexedActive.map(r => r.seq);
      } else {
        alert('구분자별 안전 실행을 위해 실행할 대상을 먼저 선택해 주세요.\n\nSTEP 1 상단 [빠른 구분 선택] 버튼(예: 경영체 미완료 · 내국인근로자 미완료 · 양주·안재은 미완료) 또는 STEP 3의 [구분자 카드]를 클릭한 뒤 실행해 주세요.');
        const segPanel = document.getElementById('universal-step3-segment-panel') || document.getElementById('agriwork-step1-check-bar');
        if (segPanel) segPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
    } else if (isRelimForestry) {
      const indexedActive = quotaDb
        .map((b, idx) => ({ item: b, seq: Number(b.index || b.seq || (idx + 1)) }))
        .filter(r => !r.item.isClosedBiz && r.item.quotaStatus !== 'completed');
      const checkedRows = indexedActive.filter(r => checkedRelimSeqs.has(r.seq));
      if (checkedRows.length === 0) {
        alert('한 번에 전체 쿼터를 일괄 구동하지 않도록 [구분자별 분할 실행]이 적용되어 있습니다.\n\nSTEP 3의 [구분자 카드](예: 선정(유효) · 46101 등) 또는 STEP 1 상단 구분자 필터를 먼저 클릭해 실행할 그룹을 선택해 주세요.');
        const segPanel = document.getElementById('universal-step3-segment-panel') || document.getElementById('relim-step1-segment-bar');
        if (segPanel) segPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      targets = checkedRows.map(r => r.item);
      selectedTargetIndices = checkedRows.map(r => r.seq);
    } else if (isKmacKbpi) {
      const indexedActive = quotaDb
        .map((b, idx) => ({ item: b, seq: Number(b.index || b.seq || (idx + 1)) }))
        .filter(r => !isQuotaItemDone(r.item, 'kmac_kbpi'));
      if (indexedActive.length === 0) {
        alert('실행할 미완료 K-BPI 쿼터가 없습니다. (150명 모두 완료되었습니다)');
        return;
      }
      const checkedRows = indexedActive.filter(r => checkedKbpiSeqs.has(r.seq));
      if (checkedRows.length === 0) {
        alert('한 번에 150명을 일괄 구동하지 않도록 [구분자별 분할 실행]이 적용되어 있습니다.\n\nSTEP 3의 [구분자 카드](예: 남 · 20대) 또는 STEP 1 상단 구분자 필터를 먼저 클릭해 실행할 그룹을 선택해 주세요.');
        const segPanel = document.getElementById('universal-step3-segment-panel') || document.getElementById('kbpi-step1-segment-bar');
        if (segPanel) segPanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      targets = checkedRows.map(r => r.item);
      selectedTargetIndices = checkedRows.map(r => r.seq);
    } else if (isMetrix) {
      const validAll = quotaDb.filter(b =>
        !b.isClosedBiz &&
        !String(b.bizStatus || '').includes('폐업') &&
        b.quotaStatus !== 'excluded' &&
        !String(b.status || '').includes('인원초과') &&
        !String(b.quotaStatus || '').includes('인원초과') &&
        b.quotaStatus !== 'completed' &&
        b.status !== '완료'
      );
      const checkedValid = validAll.filter((b, idx) => checkedMetrixSeqs.has(Number(b.index || b.seq || (idx + 1))));
      const readyOnly = validAll.filter(b => b.quotaStatus !== 'pilot_done' && !/98%|99%/.test(String(b.quotaStatus || '')) && !/98%|99%/.test(String(b.status || '')));
      if (checkedValid.length > 0) {
        targets = checkedValid;
        selectedTargetIndices = checkedValid.map((b, idx) => Number(b.index || b.seq || (idx + 1)));
      } else if (runMode === 'all') {
        targets = readyOnly.length > 0 ? readyOnly : validAll;
        selectedTargetIndices = targets.map((b, idx) => Number(b.index || b.seq || (idx + 1)));
      } else {
        alert('실행할 업체가 선택되지 않았습니다.\n\nSTEP 1 조사 쿼터 목록 좌측 체크박스 또는 STEP 3 구분자 카드에서 진행할 업체를 선택한 뒤 실행 버튼을 눌러주세요.');
        const checkBar = document.getElementById('metrix-622-step1-check-bar') || document.getElementById('section-quota');
        if (checkBar) checkBar.scrollIntoView({ behavior: 'smooth', block: 'start' });
        return;
      }
      if (targets.length === 0) {
        alert('실행할 미완료(정상 영업) 사업체가 없습니다. (폐업 및 인원초과 대상은 자동 제외됩니다)');
        return;
      }
    } else if (isMetrixSeoul) {
      const uncompletedAll = quotaDb.filter(b => b.quotaStatus !== 'completed' && !String(b.status || '').includes('완료(100%)') && b.status !== '완료');
      const checkedUncompleted = uncompletedAll.filter((b, idx) => checkedSeoulSeqs.has(Number(b.index || b.seq || (idx + 1))));
      const readyOnly = uncompletedAll.filter(b => b.quotaStatus !== 'pilot_done' && !String(b.status || '').includes('99%'));
      if (checkedUncompleted.length > 0) {
        targets = checkedUncompleted;
        selectedTargetIndices = checkedUncompleted.map((b, idx) => Number(b.index || b.seq || (idx + 1)));
      } else if (readyOnly.length > 0) {
        targets = readyOnly;
        selectedTargetIndices = readyOnly.map((b, idx) => Number(b.index || b.seq || (idx + 1)));
      } else {
        targets = uncompletedAll;
        selectedTargetIndices = uncompletedAll.map((b, idx) => Number(b.index || b.seq || (idx + 1)));
      }
      if (targets.length === 0) {
        alert('실행할 미완료 사업체가 없습니다.');
        return;
      }
    } else if (isGallupReturnFarm) {
      const uncompletedAll = quotaDb.filter(b => b.quotaStatus !== 'completed' && b.status !== '조사완료');
      const checkedUncompleted = uncompletedAll.filter((b, idx) => checkedGallupSeqs.has(Number(b.index || b.seq || (idx + 1))));
      const readyOnly = uncompletedAll.filter(b => b.quotaStatus !== 'pilot_done' && !String(b.status || '').includes('완료직전'));
      if (checkedUncompleted.length > 0) {
        targets = checkedUncompleted;
        selectedTargetIndices = checkedUncompleted.map((b, idx) => Number(b.index || b.seq || (idx + 1)));
      } else if (readyOnly.length > 0) {
        targets = readyOnly;
        selectedTargetIndices = readyOnly.map((b, idx) => Number(b.index || b.seq || (idx + 1)));
      } else {
        targets = uncompletedAll;
        selectedTargetIndices = uncompletedAll.map((b, idx) => Number(b.index || b.seq || (idx + 1)));
      }
      if (targets.length === 0) {
        alert('실행할 미완료 대상자가 없습니다.');
        return;
      }
    } else if (isGlobalriLiteracy) {
      const uncompletedAll = quotaDb.filter(b => b.quotaStatus !== 'completed' && b.status !== '완료');
      const checkedUncompleted = uncompletedAll.filter((b, idx) => checkedGlobalriSeqs.has(Number(b.index || b.seq || (idx + 1))));
      const guidedUncompleted = uncompletedAll.filter(b => b.guideApplied);
      if (checkedUncompleted.length > 0) {
        targets = checkedUncompleted;
        selectedTargetIndices = checkedUncompleted.map((b, idx) => Number(b.index || b.seq || (idx + 1)));
      } else if (guidedUncompleted.length > 0) {
        targets = guidedUncompleted;
        selectedTargetIndices = guidedUncompleted.map((b, idx) => Number(b.index || b.seq || (idx + 1)));
      } else {
        targets = uncompletedAll;
        selectedTargetIndices = uncompletedAll.map((b, idx) => Number(b.index || b.seq || (idx + 1)));
      }
      if (targets.length === 0) {
        alert('실행할 미완료 쿼터 항목이 없습니다.');
        return;
      }
    } else if (isHrcEnergy) {
      const indexedActive = quotaDb
        .map((b, idx) => ({ item: b, seq: Number(b.index || b.seq || (idx + 1)) }))
        .filter(r => !isHrcItemDone(r.item) && !isHrcItemExcluded(r.item));
      if (indexedActive.length === 0) {
        alert('실행 가능한 미완료 건물 쿼터가 없습니다. (완료되었거나 번호중복 제외 상태입니다)');
        return;
      }
      const checkedRows = indexedActive.filter(r => checkedHrcSeqs.has(r.seq));
      if (checkedRows.length === 0) {
        alert('실행할 미완료 건물 쿼터가 선택되지 않았습니다.\n\n상단 [주 용도] 구분 버튼 또는 STEP 3의 [주 용도] 카드를 클릭해 실행할 용도를 먼저 선택해 주세요.');
        const usePanel = document.getElementById('hrc-step3-mainuse-panel') || document.getElementById('hrc-step1-guide-bar');
        if (usePanel) usePanel.scrollIntoView({ behavior: 'smooth', block: 'center' });
        return;
      }
      targets = checkedRows.map(r => r.item);
      selectedTargetIndices = checkedRows.map(r => r.seq);
    } else {
      const segCheckedRows = quotaDb
        .map((b, idx) => ({ item: b, seq: Number(b.index || b.seq || (idx + 1)) }))
        .filter(r => r.item.quotaStatus !== 'completed' && r.item.status !== '완료' && checkedUniversalSeqs.has(r.seq));
      if (segCheckedRows.length > 0) {
        targets = segCheckedRows.map(r => r.item);
        selectedTargetIndices = segCheckedRows.map(r => r.seq);
      } else {
        targets = (isKona || isEnergyTransportCommercial)
          ? quotaDb.filter(b => (b.index || b.seq) >= startIdx && b.quotaStatus !== 'completed' && !String(b.status || '').includes('완료(100%)') && b.status !== '완료')
          : quotaDb.filter(b => (b.index || b.seq) >= startIdx);
      }
    }
    const unmappedTargets = (isNuacPeaceInterview || isDigitalLiteracy6699 || isMetrixDisability || isPublicLangVulnerable || isDaanalUnfairTrade || isEnergyTransportCommercial || isEnergyTransportPrivate || isRelimForestry || isGallupAgriwork || isKmacKbpi || isKona || isHrcEnergy || isGlobalriLiteracy || isGallupReturnFarm || isMetrixSeoul) ? [] : targets.filter(b => !b.slotUrl && !b.surveyUrl);
    if (unmappedTargets.length > 0) {
      if (isMetrix) {
        alert(`⚠️ 실행 대상 패널 ${targets.length}건 중 ${unmappedTargets.length}건에 설문 참여 URL(surveyUrl)이 누락되었습니다.`);
      } else {
        alert(`⚠️ 쿼터와 케이스탯 슬롯이 1:1로 매핑되지 않았습니다!\n(실행 대상 ${targets.length}개 점포 중 ${unmappedTargets.length}개 슬롯 누락)\n\n슬롯이 매핑되지 않은 상태로 실행하면 동일한 설문지에 중복 제출되는 치명적인 오류가 발생합니다.\n상단의 [🔗 케이스탯 슬롯 1:1 매핑] 버튼을 눌러 모든 쿼터에 1:1 슬롯을 매칭한 후 배치를 가동해 주세요.`);
        if (typeof window.openSlotModal === 'function') window.openSlotModal();
      }
      return;
    }

    let surveyUrl = targets[0]?.slotUrl || targets[0]?.surveyUrl || targets[0]?.householdUrl || (inputSurveyUrl?.value || '').trim() || (isNuacPeaceInterview ? 'https://docs.google.com/forms/d/e/1FAIpQLSfnbqrZJtyrEwcgCBctj095nYaZ3mD7AdhvF7eIDVdMVJpExw/viewform' : (isDigitalLiteracy6699 ? 'https://g-smartdata.co.kr/Custom/6699/household/admin.html' : (isMetrixDisability ? `https://survey.metrix.co.kr/?ACCESS_KEY=9bd8c5d7fb6341259b9f&grpid=&UID=${encodeURIComponent(String(targets[0]?.uid || '1181'))}` : (isPublicLangVulnerable ? 'https://svybx.kr/sp7/S21617bz2928/in.asp' : (isDaanalUnfairTrade ? 'https://www.daanal.com/login/login.aspx' : (isEnergyTransportCommercial ? 'https://gift.globalri.it/project/pt-project' : (isEnergyTransportPrivate ? 'https://g-smartdata.co.kr/Contact/Login/?SNUM=6470' : (isGallupAgriwork ? 'https://agriwork.gallup.co.kr/survey/login.asp' : (isKmacKbpi ? 'https://isurvey.kmaresearch.co.kr/sy/login' : (isMetrixSeoul ? 'https://metrix.svybx.kr/sp7/S21401by41s3/mlist.asp' : (isGallupReturnFarm ? 'https://rs.gallup.co.kr/webApp/response/ResponseIdStart_20263603.asp?p_vr_no=317729C6AC&p_intrvw_id=076_000009&p_intrvw_nm=%EB%B0%B1%EC%98%81%EC%9E%90&p_rspns_mthd=P&p_mode=W' : (isGlobalriLiteracy ? 'https://gift.globalri.it/login' : (isHrcEnergy ? 'https://tapi.hrcglobal.com/Home/Login' : 'https://voting.konachain.co.kr/s-a/IADHBGDHCEFBJQCL')))))))))))));
    if (isEnergyTransportCommercial) {
      etcPolicyState = collectEnergyTransportCommercialPolicyFromDom(etcPolicyState || currentCampaign?.energyTransportCommercialPolicy || {});
    }
    const safetyGuard = isNuacPeaceInterview
      ? (nuacPeacePolicyState?.stopBeforeComplete !== undefined ? Boolean(nuacPeacePolicyState.stopBeforeComplete) : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : false))
      : isDigitalLiteracy6699
      ? (digitalLiteracyPolicyState?.stopBeforeComplete !== undefined ? Boolean(digitalLiteracyPolicyState.stopBeforeComplete) : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true))
      : isMetrixDisability
      ? (disabilityPolicyState?.stopBeforeComplete !== undefined ? Boolean(disabilityPolicyState.stopBeforeComplete) : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true))
      : isPublicLangVulnerable
      ? (publicLangPolicyState?.stopBeforeComplete !== undefined ? Boolean(publicLangPolicyState.stopBeforeComplete) : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : true))
      : isDaanalUnfairTrade
      ? (daanalPolicyState?.stopBeforeComplete !== undefined ? Boolean(daanalPolicyState.stopBeforeComplete) : (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : false))
      : isEnergyTransportCommercial
      ? (checkSafetyGuard ? Boolean(checkSafetyGuard.checked) : (etcPolicyState?.stopBeforeComplete !== undefined ? Boolean(etcPolicyState.stopBeforeComplete) : true))
      : ((isMetrixSeoul || isEnergyTransportPrivate) ? true : (checkSafetyGuard ? checkSafetyGuard.checked : true));
    
    let confirmMsg;
    let hrcUseBreakdownText = '';
    if (isNuacPeaceInterview) {
      const targetNameList = targets.slice(0, 8).map(b => `#${b.index || b.seq}(${b.ageGroup || ''}·${b.genderRaw || b.gender || ''})`).join(', ') + (targets.length > 8 ? ` 외 ${targets.length - 8}건` : '');
      const dlyMin = Number(nuacPeacePolicyState?.interSurveyDelayMinSec ?? currentCampaign?.nuacPeacePolicy?.interSurveyDelayMinSec ?? 1);
      const dlyMax = Number(nuacPeacePolicyState?.interSurveyDelayMaxSec ?? currentCampaign?.nuacPeacePolicy?.interSurveyDelayMaxSec ?? 2);
      const consentVal = nuacPeacePolicyState?.privacyConsent ?? currentCampaign?.nuacPeacePolicy?.privacyConsent ?? '예';
      const advRegion = nuacPeacePolicyState?.advisorRegion ?? currentCampaign?.nuacPeacePolicy?.advisorRegion ?? '서울';
      const advCouncil = nuacPeacePolicyState?.advisorCouncil ?? currentCampaign?.nuacPeacePolicy?.advisorCouncil ?? '강북구';
      const advName = nuacPeacePolicyState?.advisorName ?? currentCampaign?.nuacPeacePolicy?.advisorName ?? '변현주';
      confirmMsg = `[평화통일 100만 국민인터뷰 (Google Forms) - 자동 입력 배치]\n📌 대상 ${targets.length}건(${targetNameList})을 Google Forms에 순차 입력합니다.\n\n🛡️ 핵심 적용 규칙:\n1. 거주지역·성별·연령대 및 종이설문 주관식 3문항 원문 100% 그대로 입력\n2. 3. 개인정보 수집·이용 동의: "${consentVal}"\n3. 4. 권유 자문위원: ${advRegion} / ${advCouncil} / ${advName}\n4. 건당 대기시간 ${dlyMin}~${dlyMax}초\n5. ${safetyGuard ? '🛡️ Dry-Run 모드 (최종 "제출" 버튼 미클릭 · 검증만 수행)' : '✅ 100% 실제 Google Forms 최종 제출 완료까지 진행'}\n\n계속하시겠습니까?`;
    } else if (isDigitalLiteracy6699) {
      const targetNameList = targets.slice(0, 8).map(b => `#${b.index || b.seq} ${b.name || '응답자'}(${b.hhid || ''}·${b.ageGroup || ''}·오답${b.wrongRate ?? 0}%)`).join(', ') + (targets.length > 8 ? ` 외 ${targets.length - 8}명` : '');
      const durMinM = Math.max(1, Math.round(Number(digitalLiteracyPolicyState?.targetDurationMinSec ?? currentCampaign?.digitalLiteracyPolicy?.targetDurationMinSec ?? 420) / 60));
      const durMaxM = Math.max(durMinM, Math.round(Number(digitalLiteracyPolicyState?.targetDurationMaxSec ?? currentCampaign?.digitalLiteracyPolicy?.targetDurationMaxSec ?? 600) / 60));
      const dlyMin = Number(digitalLiteracyPolicyState?.interSurveyDelayMinSec ?? currentCampaign?.digitalLiteracyPolicy?.interSurveyDelayMinSec ?? 12);
      const dlyMax = Number(digitalLiteracyPolicyState?.interSurveyDelayMaxSec ?? currentCampaign?.digitalLiteracyPolicy?.interSurveyDelayMaxSec ?? 25);
      confirmMsg = `[2026년 제2차 성인디지털문해능력 예비조사 (SNUM=6699) - Playwright 자동 배치]\n📌 대상 ${targets.length}명(${targetNameList})에 대해 순차 자동화를 시작합니다.\n\n🛡️ 핵심 적용 규칙:\n1. 가구원 포털(0201 작전1동 · 0501 구월1동) 로그인 ➔ 대상자 고유 진입 URL 자동 발급\n2. 연령대별 설계표 기준 B1~B35 오답률 차등 적용 + B36~B40 앱 실습 선택 수행/스킵\n3. 1명당 약 ${durMinM}~${durMaxM}분 인간형 자연 페이싱 + 다음 설문 시작 전 ${dlyMin}~${dlyMax}초 랜덤 대기\n4. ${safetyGuard ? '🛡️ QQ(ZOOM 인지면접 의향) 화면에서 완료 직전 99% 안전 대기 (최종 제출 안 함)' : '✅ QQ 이후 최종 완료(100%) 제출까지 진행'}\n\n계속하시겠습니까?`;
    } else if (isMetrixDisability) {
      const targetNameList = targets.slice(0, 8).map(b => `#${b.index || b.seq} ${b.respondentName || '응답자'}(UID=${b.uid}·${b.disabilityType || ''})`).join(', ') + (targets.length > 8 ? ` 외 ${targets.length - 8}건` : '');
      const durMin = Number(disabilityPolicyState?.targetDurationMinSec || currentCampaign?.disabilityPolicy?.targetDurationMinSec || 135);
      const durMax = Number(disabilityPolicyState?.targetDurationMaxSec || currentCampaign?.disabilityPolicy?.targetDurationMaxSec || 175);
      const dlyMin = Number(disabilityPolicyState?.interSurveyDelayMinSec ?? currentCampaign?.disabilityPolicy?.interSurveyDelayMinSec ?? 15);
      const dlyMax = Number(disabilityPolicyState?.interSurveyDelayMaxSec ?? currentCampaign?.disabilityPolicy?.interSurveyDelayMaxSec ?? 35);
      confirmMsg = `[2026년 장애인 재난안전 실태조사 (SNUM=666) - Playwright 자동 배치]\n📌 대상 ${targets.length}부(${targetNameList})에 대해 순차 자동화를 시작합니다.\n\n🛡️ 핵심 적용 규칙:\n1. 대상자별 고유 UID 링크 진입 ➔ QQ1(행정동 3단 드롭다운) ~ DQ2(010 실번호) ~ DDQ(면접원 최종확인) 전 237노드 자동 입력\n2. 센터 4부(상이군경·북부장애인복지관·노원IL센터), 대리응답 14부, 활동지원 23부, C3 비해당 혼합, E3/E4 모른다 위주, G19 1줄/없음 정합 반영\n3. 건당 약 ${durMin}~${durMax}초 자연 페이싱 + 다음 설문 시작 전 ${dlyMin}~${dlyMax}초 랜덤 대기\n4. ${safetyGuard ? '🛡️ DDQ(면접원 최종확인) 화면에서 완료 직전 안전 대기 (최종 제출 안 함)' : '✅ DDQ 최종 [완료] 제출까지 100% 완료 처리'}\n\n계속하시겠습니까?`;
    } else if (isPublicLangVulnerable) {
      const targetNameList = targets.slice(0, 8).map(b => `#${b.index || b.seq} ${b.respondentName}(${b.segmentGroup})`).join(', ') + (targets.length > 8 ? ` 외 ${targets.length - 8}건` : '');
      const durMin = Number(publicLangPolicyState?.targetDurationMinSec || currentCampaign?.publicLangPolicy?.targetDurationMinSec || 310);
      const durMax = Number(publicLangPolicyState?.targetDurationMaxSec || currentCampaign?.publicLangPolicy?.targetDurationMaxSec || 410);
      const dlyMin = Number(publicLangPolicyState?.interSurveyDelayMinSec ?? currentCampaign?.publicLangPolicy?.interSurveyDelayMinSec ?? 60);
      const dlyMax = Number(publicLangPolicyState?.interSurveyDelayMaxSec ?? currentCampaign?.publicLangPolicy?.interSurveyDelayMaxSec ?? 120);
      const dlyLabel = dlyMax > 0 ? `${dlyMin}~${dlyMax}초 랜덤 대기` : '텀 없이 즉시 진행(0초)';
      const isGuro = String(currentCampaign?.loginId || '') === '01023256668';
      const regionTitle = isGuro ? '서울 구로구 SQ1=1' : '인천 서구 SQ1=2';
      confirmMsg = `[2026 취약계층 공공언어 이해도 및 소통 환경 실태조사 - ${regionTitle}]\n📌 대상 ${targets.length}건(${targetNameList})에 대해 순차 배치 자동화를 시작합니다.\n\n🛡️ 핵심 적용 규칙:\n1. 면접원 [${currentCampaign?.loginId || '6211'}] 로그인 ➔ 신규 resid 발급 ➔ ${regionTitle}\n2. 연령×학력×취약계층 이해도 지수 & Q5 50단어 5티어 어휘 난이도 배분 (일직선 차단 회피)\n3. 건당 약 ${Math.round(durMin / 60)}~${Math.round(durMax / 60)}분(${durMin}~${durMax}초) 페이싱 + 다음 설문 ${dlyLabel}\n4. ${safetyGuard ? 'svyG025.asp(100%) DQ5 중복체크 통과 후 완료 직전 안전 대기' : '✅ DQ5 중복체크 통과 후 바로 최종 완료 제출(100%)'}\n\n계속하시겠습니까?`;
    } else if (isDaanalUnfairTrade) {
      const targetNameList = targets.slice(0, 8).map(b => `#${b.index || b.seq} ${b.companyName}(${b.daanalList1Label})`).join(', ') + (targets.length > 8 ? ` 외 ${targets.length - 8}건` : '');
      const durSec = Number(daanalPolicyState?.targetDurationSec || currentCampaign?.daanalUnfairPolicy?.targetDurationSec || 300);
      confirmMsg = `[2026년 소상공인 불공정거래 실태조사 - Daanal 자동 배치]\n📌 대상 ${targets.length}건(${targetNameList})에 대해 순차 배치 자동화를 시작합니다.\n\n🛡️ 핵심 적용 규칙:\n1. 계정 [${currentCampaign?.loginId || '강영미'}] 독립 세션 로그인 및 신규 list_no 발번\n2. 경기도 구리·의정부·남양주 GPS 연동 및 시트2 010 연락처·15자 이내 주관식 정합 응답\n3. 건당 약 ${Math.round(durSec / 60)}분(${durSec}초 내외 자연 편차) 페이싱 적용\n4. ${safetyGuard ? 'End 화면 완료 직전 안전 대기' : '✅ 100% 최종 완료 제출(list_state=15) 및 실시간 쿼터 반영'}\n\n계속하시겠습니까?`;
    } else if (isEnergyTransportCommercial) {
      const targetNameList = targets.slice(0, 8).map(b => `#${b.index || b.seq} [${b.region}] ${b.respondentName}(${b.fuelLabel})`).join(', ') + (targets.length > 8 ? ` 외 ${targets.length - 8}건` : '');
      const durSec = Number(etcPolicyState?.targetDurationSec || currentCampaign?.energyTransportCommercialPolicy?.targetDurationSec || 175);
      confirmMsg = `[2026년 에너지총조사 수송부문(영업용 개인택시·화물 S21756wrhm32) - 자동 배치]\n📌 미완료 대상 ${targets.length}건(${targetNameList})에 대해 순차 배치 자동화를 시작합니다. (기완료 건 자동 제외)\n\n🛡️ 핵심 적용 규칙:\n1. 바인딩된 고유 CAPI_... URL 접속 ➔ A3 라디오(#objA3_4/#objA3_10) 및 SQ1 성명·전화번호 정합 입력\n2. [+ 데이터 추가](D3 택시 / D1 화물) 연료·주행·연비 저장 및 서버 DB 저장 완료 이중 검증\n3. 슬롯별 다변화 객관식(E1~E7, 연속 중복 0건) 원본 그대로 적용 + 건당 약 ${durSec}초(~3분) 안전 페이싱\n4. ${safetyGuard ? '🛑 Out.asp 직전 마지막 문항(화물 E4 / 택시 E7)에서 99% 안전 대기' : '✅ 100% 최종 완료(Out.asp) 제출까지 자동 진행'}\n\n계속하시겠습니까?`;
    } else if (isEnergyTransportPrivate) {
      const targetNameList = targets.slice(0, 8).map(b => `#${b.index || b.seq} [${b.region}] ${b.cellLabel}(${b.respondentName})`).join(', ') + (targets.length > 8 ? ` 외 ${targets.length - 8}건` : '');
      confirmMsg = `[2026년 에너지총조사 수송부문(자가용·관용차 SNUM=6470) - 구분자별 99% 안전 배치]\n📌 선택된 차량 표본 ${targets.length}건(${targetNameList})에 대해 순차 배치 자동화를 시작합니다.\n\n🛡️ 핵심 안전 규칙:\n1. ${currentCampaign?.loginId || 'A105'}(${currentCampaign?.surveyorName || '김정례'}) 오픈링크 참여로 고유 UID 발번 및 Contact 리스트 자동 등록\n2. TABLES[12] 공인 차종 LID(A03_2 2단 DEPTH) 및 차량제원·주행거리·연비 상관 제약식 100% 검증\n3. I04까지 전 문항 서버 저장 직후 AGREE/GIFT01 화면에서 99% 안전 대기 (최종 제출 안 함)\n\n계속하시겠습니까?`;
    } else if (isGallupAgriwork) {
      const ownerTargetCnt = targets.filter(b => b.surveySubType === 'owner').length;
      const workerTargetCnt = targets.filter(b => b.surveySubType === 'worker').length;
      const outFarmCnt = targets.filter(b => b.isSameDistrictFarm === false).length;
      const targetNameList = targets.slice(0, 8).map(b => `#${b.index || b.seq} ${b.name}(${b.surveySubType === 'worker' ? '근로자' : '경영체'}·${b.listId})`).join(', ') + (targets.length > 8 ? ` 외 ${targets.length - 8}건` : '');
      confirmMsg = `[2025년 기준 농업고용인력 실태조사 - 구분자별 자동 배치]\n📌 선택 대상 ${targets.length}건 (경영체 ${ownerTargetCnt}건 · 내국인근로자 ${workerTargetCnt}건 / 관외 타지역 농장 ${outFarmCnt}건)\n대상: ${targetNameList}\n\n🛡️ 핵심 적용 규칙:\n1. 포털(agriwork.gallup.co.kr) 방문일시·상태 등록 및 포털 기완료건 자동 스킵\n2. 문1(거주지 시도·시군구) ➔ 거주지 vs 농장 주소 비교로 관내(문1-2A=있다·1-2B=없다) / 관외(문1-2A=없다·1-2B=있다 1개 ➔ 타지역 소재지 Section B) 자동 분기\n3. 현장에서 수집된 기존 서명(Z1/P2) 100% 보존 + 미서명 캔버스 8종 한글 필체 업로드\n4. 양주·동두천·서울·과천·광주 읍면동별 GPS 주입 및 연락처 중복 검증(ajax/phoneChk.asp)\n5. ${safetyGuard ? 'Page LAST(연락처 중복검증 완료)에서 최종 제출 직전 안전 대기' : '✅ 최종 [조사완료] 버튼 클릭까지 진행하여 100% 제출 완료 처리'}\n\n계속하시겠습니까?`;
    } else if (isKmacKbpi) {
      const KBPI_SEOUL_OFFICE_CONFIRM_MAP = {
        '6802000011999': '구로구청',
        '6801000002586': '송파구청',
        '6703000004357': '구로·강서·양천구청',
        '6509000006982': '광진구청',
        '5904000000069': '은평구청',
        '6211000006994': '서대문구청',
        '6701000000235': 'CAPI 저장 위치 보존',
        '6810000003425': 'CAPI 저장 위치 보존',
        '6202000002855': '노원역'
      };
      const kbpiSeoulOffice = KBPI_SEOUL_OFFICE_CONFIRM_MAP[currentCampaign?.loginId] || '노원구청';
      const KBPI_INCHEON_OFFICE_CONFIRM_MAP = {
        '6703000004357': '부평구청·인천광역시청',
        '6509000006982': '인천 서구청',
        '6211000006994': '인천 연수구청'
      };
      const kbpiIncheonOffice = KBPI_INCHEON_OFFICE_CONFIRM_MAP[currentCampaign?.loginId] || '인천광역시청';
      const targetNameList = targets.slice(0, 8).map(b => `#${b.index || b.seq} ${b.name || b.companyName}(${b.region}·${b.gender}·${b.ageGroup})`).join(', ') + (targets.length > 8 ? ` 외 ${targets.length - 8}명` : '');
      confirmMsg = `[2027년 한국산업의브랜드파워(K-BPI) 조사 - 구분자별 안전 배치]\n📌 선택된 대상자 ${targets.length}명(${targetNameList})에 대해 순차 배치 자동화를 시작합니다.\n\n🛡️ 핵심 적용 규칙:\n1. GP1 위치 주입: 서울=${kbpiSeoulOffice} / 인천=${kbpiIncheonOffice} (대상자별 50~80m 미세 분산)\n2. 신상정보 등록(010 휴대폰 / 02·032 일반전화 자동 분기) 및 SQ1 전 항목 '모두 없다'\n3. 시트 구입경험('있음' 브랜드 / '없음') 정합 반영 및 품목별 맞춤 추천이유 기재\n4. 1인당 목표 시간(약 ${Number(currentCampaign?.kbpiPolicy?.targetLoiMinutes ?? 7)}분 · 문항 난이도 가중 랜덤 분산) 적용\n5. ${safetyGuard ? '🛡️ 최종 제출 직전(ZQ6) 화면에서 안전 대기' : '✅ 최종 제출 클릭까지 진행하여 100% [조사완료] 처리 (완료직전 대기자 포함)'}\n\n계속하시겠습니까?`;
    } else if (isMetrixSeoul) {
      const targetNameList = targets.slice(0, 8).map(b => `#${b.index || b.seq} ${b.companyName}(${b.accountKey || '2010'})`).join(', ') + (targets.length > 8 ? ` 외 ${targets.length - 8}건` : '');
      confirmMsg = `[2026년 서울시 소상공인 사업체 패널조사(5차) - svyA115.asp(99%) 안전 대기 배치]\n선택된 사업체 ${targets.length}건(${targetNameList})에 대해 순차 배치 자동화를 시작합니다.\n\n🛡️ 핵심 안전 규칙:\n1. 2개 계정(2010 송준희 / 2016 정소영) 사업체별 전용 URL로 독립 진입\n2. 2025년 기입력 수치(C3 매출·영업비용 등) 자동 역산 및 전 문항 정합성 보장\n3. svyA115.asp(99%, 개인정보 동의서 화면) 도달 시 100% 즉시 정지 (절대 완료 처리 안 함)\n4. 매 사업체 응답 완료 즉시 구글 스프레드시트(gid=506086780, 시트2) 및 엑셀(.xlsx) 자동 기록\n\n계속하시겠습니까?`;
    } else if (isGallupReturnFarm) {
      const targetNameList = targets.slice(0, 8).map(b => `#${b.index || b.seq} ${b.name || b.ceoName}(${b.id})`).join(', ') + (targets.length > 8 ? ` 외 ${targets.length - 8}명` : '');
      confirmMsg = `[2026년 귀농귀촌 실태조사(귀농) - 선택 대상자 일괄 자동 배치]\n선택된 대상자 ${targets.length}명(${targetNameList})에 대해 순차 배치 자동화를 시작합니다.\n\n🛡️ 핵심 적용 규칙:\n1. 대상 지역(홍천군 10개 읍·면) 브라우저 GPS 위치정보 강제 주입\n2. 방문 기록 검증 규칙(07~22시 시간대 · 순차 오름차순 · 최종 '컨택성공') 준수\n3. 답례품 인수증 전자서명 패드(Page 7) 8종 한글 필체 변주 서명 업로드\n4. 최종 제출하지 않고 마지막 Page 118(NAME·PHONE·ADDR) 저장 후 완료 직전 상태에서 정지\n\n계속하시겠습니까?`;
    } else if (isGlobalriLiteracy) {
      const targetNameList = targets.map(b => `#${b.index || b.seq} ${b.memberName || b.ceoName}(${b.ageGroupLabel || ''})`).join(', ');
      confirmMsg = `[제5차 성인문해능력조사 - 선택 쿼터 일괄 자동 배치]\n선택된 대상자 ${targets.length}명(${targetNameList})에 대해 순차 배치 자동화를 시작합니다.\n\n🛡️ 핵심 적용 규칙:\n1. 각 대상자에게 부여된 맞춤 응답 가이드(또는 연령 프리셋) 적용\n2. CONSENT~GP1 및 기존 입력 문항 100% 보존\n3. 설정된 진행 범위(Part C 채점 저장 후 D1 수기 대기 또는 F05_2까지 진행) 준수 (Part D D5 4~5 / 3~4 교차체크 보장)\n4. 제출 문항·답변 내역 엑셀(.xlsx) 자동 저장\n\n계속하시겠습니까?`;
    } else if (isHrcEnergy) {
      const isCommercialCamp = (currentCampaign?.energySector === 'commercial' || targets.some(b => b.energySector === 'commercial' || String(b.uid || '').startsWith('3')));
      const liveHrcPol = collectHrcEnergyPolicyFromDom(
        currentCampaign?.hrcEnergyPolicy || currentCampaign?.masterBaseline?.policy || {}
      );
      const isFastPacing = String(liveHrcPol.pacingMode || 'human').toLowerCase() === 'fast';
      const targetMin = isCommercialCamp
        ? Number(liveHrcPol.commercialTargetLoiMinutes ?? 3.5)
        : Number(liveHrcPol.buildingTargetLoiMinutes ?? 5.5);
      const dMin = Number(liveHrcPol.interSurveyDelayMinSec ?? 8);
      const dMax = Number(liveHrcPol.interSurveyDelayMaxSec ?? 18);
      const pacingLine = (isFastPacing || targetMin <= 0)
        ? '고속 입력 모드 (추가 체류 대기 없음 · 즉시 진행)'
        : `건당 약 ${targetMin}분(±14% 자연 편차 · 문항 난이도 가중 랜덤 분산)${targets.length > 1 && dMax > 0 ? ` + 다음 슬롯 시작 전 ${dMin}~${dMax}초 랜덤 쿨다운` : ''}`;
      const guardLabel = isCommercialCamp ? '94% 마지막 문항(G)' : '91% 마지막 문항(E1-5)';
      const useCountMap = new Map();
      targets.forEach(b => {
        const u = getHrcItemMainUse(b);
        useCountMap.set(u, (useCountMap.get(u) || 0) + 1);
      });
      hrcUseBreakdownText = Array.from(useCountMap.entries()).map(([u, cnt]) => `${u} ${cnt}건`).join(', ');
      confirmMsg = `[2025년 기준 에너지총조사 - ${isCommercialCamp ? '상업·공공 사업체 부문' : '건물 부문'} (선택 배치)]\n📌 실행 대상: ${hrcUseBreakdownText} (총 ${targets.length}건)\n\n🛡️ 핵심 적용 규칙:\n1. 선택하지 않은 쿼터는 실행하지 않음 (기입력 항목 100% 보존)\n2. 구글 시트 가이드(SQ12·공조·설비·한전 실계약전력·도시가스) 및 엔지니어링 부하 산출 적용\n3. SMS/이메일 발송 버튼 절대 클릭 금지 · 진행 불가 시 동일 표본층(Cell) [대체] 자동 승계\n4. ⏱️ 분산 페이싱: ${pacingLine}\n5. ${safetyGuard ? `${guardLabel}에서 완료 직전 안전 대기` : '100% 조사완료 처리 후 답례품 수령증(신세계 5,000원 · 8종 한글 필체) 자동 서명'}\n\n계속하시겠습니까?`;
    } else if (isKona) {
      confirmMsg = safetyGuard
        ? `[화성특례시 청소년 설문조사]\n미완료 ${targets.length}명(IDX ${targets[0]?.idx}~${targets[targets.length - 1]?.idx})에 대해 제출 직전 안전 대기(캡처만 수행) 모드로 배치를 시작하시겠습니까?`
        : `[화성특례시 청소년 설문조사]\n미완료 ${targets.length}명(IDX ${targets[0]?.idx}~${targets[targets.length - 1]?.idx})에 대해 배치 자동화를 시작합니다.\n\n📸 매 회차 제출 직전 스크린샷을 자동 촬영·보관한 후 실제 제출(제출하기 클릭)을 완료합니다. 계속하시겠습니까?`;
    } else if (isMetrix) {
      const targetNameList = targets.slice(0, 8).map(b => `#${b.index || b.seq} ${b.companyName}(${b.surveyorId || '강영미'})`).join(', ') + (targets.length > 8 ? ` 외 ${targets.length - 8}건` : '');
      confirmMsg = safetyGuard
        ? `[2026년 경기도 소상공인 사업체패널 3차조사 (SNUM 622) - 선택 사업체 전용 배치]\n체크한 사업체 ${targets.length}건(${targetNameList})에 대해서만 순차 자동설문을 시작합니다.\n\n🛡️ 핵심 적용 규칙:\n1. 선택하지 않은 나머지 쿼터는 절대 실행하지 않음 (폐업·인원초과 자동 제외)\n2. 설문목록 [컨택] 클릭 ➔ '휴대폰' 항목을 엑셀(구글 시트) 번호로 변경 후 하단 [저장] 클릭\n3. 컨택 팝업에서 [설문참여] 클릭 ➔ 1차·3차년도 문항 및 업종별 가이드 반영\n4. 최종 제출 직전 Step 119(98~99% 참여혜택 안내)에서 안전 대기\n\n계속 진행하시겠습니까?`
        : `⚠️ 경고: 최종 제출 안전가드가 해제되어 있습니다!\n선택된 ${targets.length}개 사업체가 실제로 최종 제출(100% 완료) 마감 처리됩니다. 계속하시겠습니까?`;
    } else {
      confirmMsg = safetyGuard
        ? `${targets.length}개 대상 슬롯에 대해 배치 자동화를 시작합니다. (각 점포/상인회별 1:1 슬롯, 최종 동의 단계 안전 대기)`
        : `⚠️ 주의: 최종 제출 안전가드가 해제되어 있습니다!\n${targets.length}건의 설문이 각 점포별 1:1 슬롯으로 실제 최종 제출 마감됩니다. 계속하시겠습니까?`;
    }


    const batchConfirmed = await showConfirmModal({
      title: safetyGuard ? '설문 배치 자동화 가동 확인' : '⚠️ 최종 제출(안전가드 해제) 배치 확인',
      message: confirmMsg,
      confirmText: safetyGuard ? '배치 시작' : '최종 제출 모드로 시작',
      danger: !safetyGuard
    });
    if (!batchConfirmed) return;

    try {
      setRunningState(true);
      openMonitorDrawer();
      if (isNuacPeaceInterview) {
        appendLog('info', `🚀 [평화통일 100만 국민인터뷰 자동 배치 시작] 선택 대상 ${targets.length}건 순차 Google Forms 입력을 시작합니다... (${safetyGuard ? 'Dry-Run 제출직전 대기' : '100% 실제 최종 제출'})`);
      } else if (isDigitalLiteracy6699) {
        appendLog('info', `🚀 [성인디지털문해능력 SNUM=6699 자동 배치 시작] 선택 대상 ${targets.length}명 순차 Playwright 자동화를 시작합니다... (${safetyGuard ? 'QQ 99% 완료 직전 안전 대기' : '100% 최종 제출 완료'})`);
      } else if (isMetrixDisability) {
        appendLog('info', `🚀 [장애인 재난안전 SNUM=666 자동 배치 시작] 선택 대상 ${targets.length}부 순차 Playwright 자동화를 시작합니다... (${safetyGuard ? 'DDQ 완료 직전 안전 대기' : '100% 최종 제출 완료'})`);
      } else if (isGallupAgriwork) {
        appendLog('info', `🚀 [2025년 농업고용인력 구분자별 배치 가동 시작] 선택 대상 ${targets.length}건 순차 자동화를 시작합니다... (${safetyGuard ? 'Page LAST 완료직전 대기' : '최종 [조사완료] 100% 제출'})`);
      } else if (isKmacKbpi) {
        appendLog('info', `🚀 [2027년 K-BPI 구분자별 배치 가동 시작] 선택 대상자 ${targets.length}명 순차 자동화 실행 및 구글 시트 자동 기입을 시작합니다... (${safetyGuard ? '완료직전 안전 대기' : '최종 제출'})`);
      } else if (isMetrixSeoul) {
        appendLog('info', `🚀 [서울시 소상공인 패널조사 배치 가동 시작] 선택 사업체 ${targets.length}건 svyA115.asp(99%) 안전 대기 및 구글 스프레드시트 실시간 동기화를 시작합니다...`);
      } else if (isGallupReturnFarm) {
        appendLog('info', `🚀 [한국갤럽 귀농실태조사 배치 가동 시작] 선택 대상자 ${targets.length}명 완료 직전(Page 118)까지 순차 자동화 실행을 시작합니다...`);
      } else if (isGlobalriLiteracy) {
        if (checkedGlobalriSeqs.size > 0) {
          await globalriCtrl.applyGuideToCheckedGlobalriQuotas(false);
        }
        appendLog('info', `🚀 [성인문해능력조사 선택 배치 가동 시작] 선택 대상자 ${targets.length}명 순차 자동화 실행을 시작합니다...`);
      } else if (isHrcEnergy) {
        const isCommercialCamp = (currentCampaign?.energySector === 'commercial');
        appendLog('info', `🚀 [에너지총조사 ${isCommercialCamp ? '사업체' : '건물'} 선택 배치 시작] [${hrcUseBreakdownText}] 총 ${targets.length}건 분산 페이싱 자동화 실행을 시작합니다... (${safetyGuard ? `${isCommercialCamp ? '94%' : '91%'} 안전 대기` : '100% 완료 + 답례품 자동 서명'})`);
      } else if (isKona) {
        appendLog('info', `🚀 [코나 청소년 배치 가동 시작] 미완료 ${targets.length}건 순차 자동화 실행을 시작합니다... (제출 직전 캡처 + ${safetyGuard ? '제출 보류' : '실제 최종 제출'})`);
      } else if (isMetrix) {
        appendLog('info', `🚀 [메트릭스 선택 배치 가동 시작] 체크한 사업체 ${targets.length}건만 순차 자동화 실행을 시작합니다... (98~99% 안전 대기: ${safetyGuard ? 'ON' : 'OFF'})`);
      } else {
        appendLog('info', `🚀 [배치 가동 시작] ${targets.length}건 1:1 슬롯 고속 자동화 연속 실행을 시작합니다...`);
      }

      // 1. 기준점 저장 보장
      await saveBaseline(false);

      const res = await fetch(`/api/campaigns/${campId}/batch-run`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          surveyUrl,
          startIndex: startIdx,
          safetyGuard,
          onlySelected: true,
          autoFallbackToSub: true,
          targetIndices: selectedTargetIndices,
          ...(isEnergyTransportCommercial && etcPolicyState?.targetDurationSec ? { targetDurationSec: Number(etcPolicyState.targetDurationSec) } : {})
        })
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '배치 실행 실패');
      appendLog('success', data.message);
    } catch (err) {
      appendLog('error', `배치 실행 실패: ${err.message}`);
      setRunningState(false);
      showToast(`배치 실행 실패: ${err.message}`, 'error');
    }
  };

  btnBatch.addEventListener('click', triggerBatchRun);

  // 중지 버튼 (현재 캠페인만 개별 중지하여 동시 실행 중인 다른 캠페인에 영향을 주지 않음)
  const handleStopSurvey = async () => {
    try {
      await fetch('/api/survey/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaignId: campId })
      });
      setRunningState(false);
      appendLog('warn', '현재 캠페인의 작업 중지 요청이 전송되었습니다.');
    } catch (err) {
      appendLog('error', `중지 요청 실패: ${err.message}`);
    }
  };
  btnStop.addEventListener('click', handleStopSurvey);

  // ------------------------------------------------------------------------
  // 6-1. 케이스탯 슬롯 1:1 매칭 모달 & 점포 수동 추가 모달 (모듈 위임)
  // ------------------------------------------------------------------------
  initKstatSlotAndMerchantModals({
    campId,
    getCurrentCampaign: () => currentCampaign,
    getIndustryBadgeText,
    extractStandardIndustry,
    loadCampaign,
    renderQuotaTable,
    updateButtonStates,
    updateGroupStatsUI,
    autoSaveCampaignQuotas
  });

  // ------------------------------------------------------------------------
  // 6. 실시간 타임라인 칩 제어
  // ------------------------------------------------------------------------
  function getTimelineConfig(surveyTypeOrAssoc, isGallupFlag = false) {
    const st = typeof surveyTypeOrAssoc === 'string'
      ? surveyTypeOrAssoc
      : (isGallupFlag ? 'gallup_return_farm' : (surveyTypeOrAssoc ? 'kstat_assoc' : (currentCampaign?.surveyType || 'kstat_store')));

    if (st === 'nuac_peace_interview') {
      return {
        title: '평화통일 100만 국민인터뷰 타임라인 (Google Forms 7단계 · 건당 1~2초 간격)',
        steps: [
          'INTRO', 'BASIC', 'STORY', 'PRIVACY', 'REGION', 'COUNCIL', 'SUBMIT'
        ],
        finalStep: 'SUBMIT'
      };
    }
    if (st === 'digital_literacy_6699') {
      return {
        title: '2026년 제2차 성인디지털문해능력 예비조사 타임라인 (SNUM=6699 · 건당 7~10분 인간형 페이싱 · QQ 99% 안전대기)',
        steps: [
          'SQ/A스크리닝', 'B1~B35객관식', 'B36~B40실습', 'C활용·교육', 'DQ인구통계', 'QQ(99%대기)'
        ],
        finalStep: 'QQ(99%대기)'
      };
    }
    if (st === 'metrix_disability') {
      return {
        title: '2026년 장애인 재난안전 실태조사 타임라인 (SNUM=666 · 2분15초~2분55초 페이싱 · DDQ 완료직전 안전대기)',
        steps: [
          '접속/QQ', 'SQ/A장애', 'B~D취약·교육', 'E~F대비·복구', 'G욕구/DQ2', 'DDQ(대기)'
        ],
        finalStep: 'DDQ(대기)'
      };
    }
    if (st === 'public_lang_vulnerable') {
      return {
        title: '2026 취약계층 공공언어 이해도 실태조사 타임라인 (5~7분 페이싱 · 다음 설문 1~2분 대기 · svyG025 안전대기)',
        steps: [
          'LOGIN/발급', 'SQ1~SQ4', 'SQ5~7(이주민)', 'SQ8~Q4(이해도)', 'Q5(50단어)', 'Q6~DQ3', 'DQ4/DQ5(대기)'
        ],
        finalStep: 'DQ4/DQ5(대기)'
      };
    }
    if (st === 'daanal_unfair_trade') {
      return {
        title: '2026년 소상공인 불공정거래 실태조사 타임라인 (Daanal CAPI · 건당 ~5분 페이싱 완료)',
        steps: [
          'LOGIN/발번', 'list1·list2(쿼터)', 'A-1.일반현황', 'B.가맹설문', 'C.수위탁·하도급', 'D.상가임대차', 'E.공통·최신피해', '조사완료'
        ],
        finalStep: '조사완료'
      };
    }
    if (st === 'gallup_agriwork') {
      return {
        title: '2025년 농업고용인력 실태조사 타임라인 (포털 준비 ~ G-CAPI ~ 조사완료)',
        steps: [
          '포털준비', '동의·배경', '품목·농작업', '고용·근로자', '인력·인식', '답례품서명', '조사일시', '조사완료'
        ],
        finalStep: '조사완료'
      };
    }
    if (st === 'energy_transport_commercial') {
      return {
        title: '2026년 에너지총조사 수송부문(영업용 S21756wrhm32) 타임라인 (svyF001 ~ Out.asp 직전 99% 안전 대기)',
        steps: ['CAPI진입', 'SQ1작성자', 'A1~A3사업체', 'D1/D3차량행', 'E1~E3친환경/정책', 'E4~E7(99%안전대기)'],
        finalStep: 'E4~E7(99%안전대기)'
      };
    }
    if (st === 'energy_transport_private') {
      return {
        title: '2026년 에너지총조사 수송부문(자가용 SNUM=6470) 타임라인 (RE_1 ~ AGREE 99% 안전 대기)',
        steps: ['컨택/발번', 'RE·SQ스크리닝', '차종LID·등록지', 'A.차량제원', 'B.주행/연비', 'H~I.인적/교통', 'AGREE(99%대기)'],
        finalStep: 'AGREE(99%대기)'
      };
    }
    if (st === 'relim_forestry') {
      return {
        title: '2025년 기준 산림·정원산업조사 타임라인 (svyI001 ~ svyI058 DQ 99% 안전 대기)',
        steps: ['사업체진입', 'Q1~Q13(기본)', 'Q14~Q17(매출/산림비중)', 'Q18~Q21(종사자/자격증)', 'Q23~Q33(연구/거래)', 'Q34~Q43(전망/애로)', 'svyI058(DQ 99%대기)'],
        finalStep: 'svyI058(DQ 99%대기)'
      };
    }
    if (st === 'kmac_kbpi') {
      return {
        title: '2027년 K-BPI 브랜드파워 조사 타임라인 (GP1 ~ 품목별 문항1~8)',
        steps: ['로그인/230진입', 'GP1(위치주입)', '신상정보', 'SQ1(모두없다)', 'Q1(비보조)', 'Q2(보조)', 'Q3(평가/태도)', 'Q4~Q5(구입경험)', 'Q6~Q8', '안전대기'],
        finalStep: '안전대기'
      };
    }
    if (st === 'gallup_return_farm') {
      return {
        title: '한국갤럽 귀농실태조사 타임라인 (Page 1 ~ 118 완료직전)',
        steps: [
          '검색/방문기록', 'SQ1~SQ7', 'T3서명(P7)', '귀농동향(P10)', '준비/정착(P20)',
          '주거/농지(P50)', '영농활동(P65)', '지역융화(P83)', '경제/소득(P92)', '삶의질(P112)', 'P118(완료직전)'
        ],
        finalStep: 'P118(완료직전)'
      };
    }
    if (st === 'metrix_seoul_panel') {
      return {
        title: '서울시 소상공인 패널 5차 타임라인 (svyA001 ~ svyA115 99% 대기)',
        steps: ['목록진입', 'A.기본현황', 'B.창업/고용', 'C.매출/비용', 'D~L.경영전반', 'M~O.5차신규', 'svyA115(99%대기)'],
        finalStep: 'svyA115(99%대기)'
      };
    }
    if (st === 'metrix_panel') {
      return {
        title: '경기도 소상공인 패널 3차 타임라인 (문1 ~ 98% 안전 대기)',
        steps: ['컨택/진입', '문1~문9', '문10~문25', '문26~문45', '문46~문69', '전자서명', '98%안전대기'],
        finalStep: '98%안전대기'
      };
    }
    if (st === 'globalri_literacy') {
      return {
        title: '제5차 성인문해능력조사 타임라인 (Part A ~ Part C / D1 대기)',
        steps: ['가구목록', 'CONSENT/GP1', 'Part A(선별)', 'Part B(기초)', 'Part C(심화)', 'END_C(채점)', 'D1(수기대기)'],
        finalStep: 'D1(수기대기)'
      };
    }
    if (st === 'hrc_energy') {
      return {
        title: '에너지총조사 [건물 부문] 타임라인 (기본정보 ~ E1-5 91% 안전 대기)',
        steps: ['표본진입', '기본정보(T)', 'A.건물개요', 'B.설비현황', 'C.에너지사용', 'D.행태', 'E1-5(안전대기)'],
        finalStep: 'E1-5(안전대기)'
      };
    }
    if (st === 'kona_youth') {
      return {
        title: '화성특례시 청소년 설문 타임라인 (1~40번 · 53단계)',
        steps: ['설문진입', '문1~문10', '문11~문20', '문21~문30', '문31~문40', '제출직전캡처'],
        finalStep: '제출직전캡처'
      };
    }
    if (st === 'kstat_assoc') {
      return {
        title: '상인회 실태조사 타임라인 (24단계)',
        steps: [
          'Q1',
          'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10',
          'P11', 'P12', 'P13', 'P14', 'P15', 'P16', 'P17', 'P18', 'P19', 'P20',
          'P21', 'P22',
          'Agree'
        ],
        finalStep: 'Agree'
      };
    }
    return {
      title: '점포경영 실태조사 타임라인 (15단계)',
      steps: [
        'Q1',
        'P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10',
        'P11', 'P12', 'P13',
        'Agree'
      ],
      finalStep: 'Agree'
    };
  }

  function renderTimelineChips(surveyTypeOrAssoc, isGallupReturnFarm = false) {
    const strip = document.getElementById('timeline-chips-strip');
    if (!strip) return;

    const cfg = getTimelineConfig(surveyTypeOrAssoc, isGallupReturnFarm);
    if (timelineStepperTitle) {
      timelineStepperTitle.textContent = cfg.title;
    }

    strip.innerHTML = cfg.steps.map(step => {
      const isFinal = (step === cfg.finalStep);
      return `<span class="step-chip${isFinal ? ' step-chip-final' : ''}" data-step="${escapeHtml(step)}">${escapeHtml(step)}</span>`;
    }).join('');

    timelineChips = strip.querySelectorAll('.step-chip');
  }

  function setTimelineStep(stepName) {
    if (!stepName) return;
    const cleanStep = String(stepName).trim();
    if (currentStepLabel) currentStepLabel.textContent = cleanStep;
    let found = false;

    const chips = document.querySelectorAll('#timeline-chips-strip .step-chip');
    chips.forEach(chip => {
      const s = chip.dataset.step;
      if (s && s.toLowerCase() === cleanStep.toLowerCase()) {
        chip.className = 'step-chip active';
        found = true;
        try {
          chip.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
        } catch (_) {}
      } else if (!found) {
        chip.className = 'step-chip done';
      } else {
        chip.className = 'step-chip';
      }
    });
  }

  function resetTimelineChips() {
    const chips = document.querySelectorAll('#timeline-chips-strip .step-chip');
    chips.forEach(chip => chip.className = 'step-chip');
    if (currentStepLabel) currentStepLabel.textContent = '시작 대기';
  }

  const kstFormatter = new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false
  });

  function getKstTime() {
    try {
      return kstFormatter.format(new Date());
    } catch (_) {
      return new Date().toLocaleTimeString('ko-KR', { timeZone: 'Asia/Seoul' });
    }
  }

  // ------------------------------------------------------------------------
  // 8. SSE 실시간 스트림 구독 · 순단 복구 · 10초 폴백 상태 감시 & 500줄 링버퍼 콘솔
  // ------------------------------------------------------------------------
  let sseMonitorHandle = null;

  function hasActiveInlineQuotaEditor() {
    if (!quotaTableBody || typeof quotaTableBody.querySelector !== 'function') return false;
    const activeEl = quotaTableBody.querySelector('.inline-cell-input, .inline-cell-input-md, .inline-cell-select, .inline-cell-select-md');
    return Boolean(activeEl && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'SELECT'));
  }

  function initEventSource() {
    if (sseMonitorHandle) {
      sseMonitorHandle.destroy();
    }
    sseMonitorHandle = createResilientSseMonitor({
      campaignId: campId || '',
      isUiRunning: () => Boolean(statusIndicator && statusIndicator.classList.contains('running')),
      onReconnectResync: async () => {
        appendLog('info', '🔄 [실시간 스트림 복구] 네트워크 재연결 감지 — 최신 캠페인·실행 상태를 동기화합니다.');
        await loadCampaign();
        await syncServerRunningState();
      },
      onServerStoppedUnexpectedly: async () => {
        setRunningState(false);
        await loadCampaign();
        appendLog('info', '📡 [상태 동기화] 원격 배치 작업이 종료되어 화면 잠금을 자동 해제했습니다.');
      },
      onEventData: async (raw) => {
        try {
          const data = (typeof raw.type === 'object' && raw.type !== null)
            ? { ...raw, ...raw.type, type: raw.type.type || raw.type }
            : (raw.data && typeof raw.data === 'object')
              ? { ...raw, ...raw.data }
              : raw;

          // 일반 로그
          if (data.type === 'log') {
            if (data.campaignId && data.campaignId !== campId) return;
            if (data.channel === 'quota') return;
            const msg = String(data.message || '');
            if (
              msg.includes('[온누리 쿼터') ||
              msg.includes('[MarketBz]') ||
              msg.includes('[Hybrid Quota]') ||
              msg.includes('[Step 1/2]') ||
              msg.includes('[Step 2/2]')
            ) {
              return;
            }
            appendLog(data.level, data.message, data.timestamp);
          }

          // 파일럿 진행
          else if (data.type === 'PILOT_PROGRESS') {
            if (data.campaignId && data.campaignId !== campId) return;
            setTimelineStep(data.step);
          }

          // 파일럿 완료
          else if (data.type === 'PILOT_COMPLETED') {
            if (data.campaignId && data.campaignId !== campId) return;
            setTimelineStep(getTimelineConfig(currentCampaign?.surveyType).finalStep);
            setRunningState(false);
            await loadCampaign();
            if (currentCampaign?.surveyType === 'energy_transport_commercial') {
              appendLog('success', `🎉 수송부문(영업용) 표본 "${data.bizName || ''}" svyF001~마지막 문항 저장 및 Out.asp 직전(99% 완료직전 안전 대기) 달성!`);
            } else if (currentCampaign?.surveyType === 'energy_transport_private') {
              appendLog('success', `🎉 수송부문(자가용) 표본 "${data.bizName || ''}" RE_1~I04 전 문항 서버 저장 및 AGREE/GIFT01(99% 완료직전 안전 대기) 달성!`);
            } else if (currentCampaign?.surveyType === 'gallup_agriwork') {
              appendLog('success', `🎉 농업고용인력 대상 "${data.bizName || ''}" ${checkSafetyGuard?.checked ? 'Page LAST 완료직전 대기' : '최종 [조사완료] 100% 제출'} 완료!`);
            } else if (currentCampaign?.surveyType === 'relim_forestry') {
              appendLog('success', `🎉 산림·정원산업조사 사업체 "${data.bizName || ''}" svyI058.asp(DQ 99% 완료직전 대기) 달성 및 구글 시트 자동 기록 완료!`);
            } else if (currentCampaign?.surveyType === 'kmac_kbpi') {
              appendLog('success', `🎉 K-BPI 대상자 "${data.bizName || ''}" ${data.status || '완료직전 대기(ZQ6)'} 완료! (구글 시트 상태 동기화됨)`);
            } else if (currentCampaign?.surveyType === 'metrix_seoul_panel') {
              appendLog('success', `🎉 사업체 "${data.bizName || ''}" svyA115.asp(99% 개인정보 동의서 화면) 안전 정지 및 구글 스프레드시트(시트2) 기록 완료!`);
            } else if (currentCampaign?.surveyType === 'metrix_panel') {
              appendLog('success', `🎉 사업체 "${data.bizName || ''}" 전 문항 응답 및 전자서명 완료! (최종 제출 직전 98~99% 검토 대기 상태로 안전 정지됨)`);
            } else if (currentCampaign?.surveyType === 'gallup_return_farm') {
              appendLog('success', `🎉 대상자 "${data.bizName || ''}" Page 118(NAME·PHONE·ADDR) 저장 완료! ([조사완료] 클릭 직전 상태에서 안전 대기 중)`);
            } else if (currentCampaign?.surveyType === 'globalri_literacy') {
              appendLog('success', `🎉 대상자 "${data.bizName || ''}" Part A ~ Part C 채점 저장 완료! (D1에서 수기 진행 대기 중 · 엑셀 내역 갱신됨)`);
            } else {
              appendLog('success', `🎉 1번 쿼터 "${data.bizName || ''}" 파일럿 검증 완료! Agree.asp 안전 대기 중.`);
            }
          }

          // 파일럿 오류
          else if (data.type === 'PILOT_ERROR') {
            if (data.campaignId && data.campaignId !== campId) return;
            setRunningState(false);
            await loadCampaign();
            appendLog('error', `[파일럿 실패] ${data.error || '파일럿 실행 중 오류가 발생했습니다.'}`);
          }

          // K-BPI 전 문항 HTML·구조 정밀 추출 완료 및 자동 다운로드
          else if (data.type === 'KBPI_HTML_REPORT_READY') {
            if (data.campaignId && data.campaignId !== campId) return;
            setRunningState(false);
            await loadCampaign();
            if (data.hasDump && data.downloadUrl) {
              appendLog(
                data.success ? 'success' : 'warn',
                data.success
                  ? `📥 [K-BPI HTML 분석 리포트 준비 완료] "${data.bizName || ''}" 완료 직전까지 캡처 완료! JSON 파일을 자동 다운로드합니다.`
                  : `📥 [K-BPI HTML 분석 리포트 캡처 완료] 중간 정지 화면까지 JSON 파일에 저장되었습니다 (${data.error || ''}). 자동 다운로드합니다.`
              );
              showToast('K-BPI HTML 분석 JSON 파일 다운로드를 시작합니다.', 'success');
              const dlAnchor = document.createElement('a');
              dlAnchor.href = `${data.downloadUrl}?t=${Date.now()}`;
              dlAnchor.download = 'kbpi_230_html_analysis.json';
              document.body.appendChild(dlAnchor);
              if (typeof dlAnchor.click === 'function') dlAnchor.click();
              if (typeof dlAnchor.remove === 'function') dlAnchor.remove();
            } else {
              appendLog('error', `[K-BPI HTML 분석 실패] ${data.error || '리포트 파일이 생성되지 않았습니다.'}`);
            }
          }

          // 배치 진행
          else if (data.type === 'BATCH_PROGRESS') {
            if (data.campaignId && data.campaignId !== campId) return;
            setTimelineStep(data.step);
            if (data.bizName && currentActiveStoreLabel) {
              currentActiveStoreLabel.textContent = `[#${data.quotaIndex}] ${data.bizName}`;
            }
            if (data.quotaIndex && currentCampaign) {
              const total = currentCampaign.quotaDatabase?.length || 24;
              const completed = currentCampaign.quotaDatabase?.filter(b =>
                b.quotaStatus === 'completed' ||
                b.quotaStatus === 'pilot_done' ||
                b.quotaStatus === 'scanned' ||
                b.status === '완료' ||
                /98%|99%/.test(String(b.quotaStatus || '')) ||
                /98%|99%/.test(String(b.status || ''))
              ).length || 0;
              updateBatchProgressBar(completed, total, data.bizName);
            }
            if (data.message) {
              appendLog('info', `[#${data.quotaIndex}] ${data.message}`);
            }
          }

          // 배치 일시중단 / 사용자 중지
          else if (data.type === 'BATCH_HALTED') {
            if (data.campaignId && data.campaignId !== campId) return;
            setRunningState(false);
            await loadCampaign();
            appendLog('warn', data.stoppedByUser
              ? '⏹️ 배치가 사용자 요청으로 안전하게 중지되었습니다.'
              : '🛑 문항 검증 막힘이 감지되어 다음 쿼터로 넘어가지 않고 배치가 일시 중단되었습니다.');
          }

          // 배치 완료
          else if (data.type === 'BATCH_COMPLETED') {
            if (data.campaignId && data.campaignId !== campId) return;
            setTimelineStep(getTimelineConfig(currentCampaign?.surveyType).finalStep);
            setRunningState(false);
            await loadCampaign();
            appendLog('success', '🎉 선택한 쿼터의 배치 자동화가 성공적으로 완료되었습니다!');
          }

          // 단일 쿼터 행 원자적 델타 업데이트 (타 행 인라인 편집 중 덮어쓰기 원천 차단)
          else if (data.type === 'QUOTA_ITEM_UPDATED') {
            if (data.campaignId && data.campaignId !== campId) return;
            if (currentCampaign && Array.isArray(currentCampaign.quotaDatabase) && data.item) {
              const targetIdxNum = Number(data.quotaIndex ?? data.item.index ?? data.item.seq);
              const foundPos = currentCampaign.quotaDatabase.findIndex((row, i) => {
                const seqNum = Number(row?.index ?? row?.seq ?? (i + 1));
                return seqNum === targetIdxNum;
              });
              if (foundPos >= 0) {
                currentCampaign.quotaDatabase[foundPos] = {
                  ...currentCampaign.quotaDatabase[foundPos],
                  ...data.item
                };
                if (!hasActiveInlineQuotaEditor()) {
                  renderQuotaTable(currentCampaign.quotaDatabase);
                }
                updateButtonStates();
                refreshKbpiGuideIfMounted();
              }
            }
          }

          // 전체 쿼터 업데이트 (타 캠페인 필터링 + 인라인 편집 중 입력창 보호)
          else if (data.type === 'QUOTA_UPDATED') {
            if (data.campaignId && data.campaignId !== campId) return;
            if (!data.campaignId && currentCampaign && Array.isArray(currentCampaign.quotaDatabase) && Array.isArray(data.quotaDatabase)) {
              const curFirst = currentCampaign.quotaDatabase[0];
              const incFirst = data.quotaDatabase[0];
              if (curFirst && incFirst) {
                const curKey = String(curFirst.memberUid || curFirst.uid || curFirst.id || curFirst.ranId || curFirst.bizNumber || curFirst.companyName || '');
                const incKey = String(incFirst.memberUid || incFirst.uid || incFirst.id || incFirst.ranId || incFirst.bizNumber || incFirst.companyName || '');
                if (curKey && incKey && curKey !== incKey) return;
              }
            }
            if (currentCampaign && Array.isArray(data.quotaDatabase)) {
              currentCampaign.quotaDatabase = data.quotaDatabase;
              if (!hasActiveInlineQuotaEditor()) {
                renderQuotaTable(data.quotaDatabase);
              }
              updateButtonStates();
              refreshKbpiGuideIfMounted();
            }
          }
        } catch (_) {}
      }
    });
    sseMonitorHandle.connect();
  }

  // 유틸 함수들 (500줄 링버퍼 적용)
  function appendLog(level, msg, time = null) {
    appendBoundedTerminalLog(terminalLogs, level, msg, time || getKstTime());
  }

  const QUICK_BATCH_BUTTON_IDS = [
    'btn-agriwork-top-batch-run',
    'btn-agriwork-step2-batch',
    'btn-gallup-top-batch-run',
    'btn-gallup-step2-batch',
    'btn-globalri-top-batch-run',
    'btn-globalri-batch-top',
    'btn-globalri-run-selected-batch',
    'btn-metrix-622-top-batch-run',
    'btn-seoul-top-batch-run',
    'btn-kbpi-step1-scan-brands',
    'btn-kbpi-scan-all',
    'btn-kbpi-scan-selected'
  ];

  function syncQuickActionBatchButtons(running) {
    QUICK_BATCH_BUTTON_IDS.forEach(id => {
      const el = document.getElementById(id);
      if (el) el.disabled = running;
    });
    const hrcTopBtn = document.getElementById('btn-hrc-top-batch-run');
    if (hrcTopBtn) {
      hrcTopBtn.disabled = running ? true : (hrcTopBtn.dataset.hasTargets !== '1');
    }
    const kbpiTopBtn = document.getElementById('btn-kbpi-top-batch-run');
    if (kbpiTopBtn) {
      kbpiTopBtn.disabled = running ? true : (kbpiTopBtn.dataset.hasTargets !== '1');
    }
    const relimTopBtn = document.getElementById('btn-relim-top-batch-run');
    if (relimTopBtn) {
      relimTopBtn.disabled = running ? true : (relimTopBtn.dataset.hasTargets !== '1');
    }
    const etpTopBtn = document.getElementById('btn-etp-top-batch-run');
    if (etpTopBtn) {
      etpTopBtn.disabled = running ? true : (etpTopBtn.dataset.hasTargets !== '1');
    }
    const etcTopBtn = document.getElementById('btn-etc-top-batch-run');
    if (etcTopBtn) {
      etcTopBtn.disabled = running ? true : (etcTopBtn.dataset.hasTargets !== '1');
    }
    document.querySelectorAll('.btn-hrc-card-run').forEach(btn => {
      btn.disabled = running ? true : (btn.dataset.hasTargets !== '1');
    });
  }

  function setRunningState(running) {
    syncQuickActionBatchButtons(running);
    if (running) {
      statusIndicator.classList.add('running');
      statusText.textContent = '자동화 실행 중 (로봇 작동)';
      if (btnPilot) btnPilot.disabled = true;
      btnBatch.disabled = true;
      btnBatch.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 배치 진행 중...';
      btnStop.disabled = false;
      btnStop.innerHTML = '<i class="fa-solid fa-stop"></i> 배치 중지';
      if (step2ConfigCard) step2ConfigCard.classList.add('section-locked');
      if (checkSafetyGuard) checkSafetyGuard.disabled = true;
      if (currentStorePulse) currentStorePulse.classList.remove('d-none');

      // 마스터 기준점 런타임 락 (보호 모드)
      if (sectionMasterBlueprint) sectionMasterBlueprint.classList.add('section-locked');
      if (blueprintLockBanner) blueprintLockBanner.classList.remove('hidden');
      if (btnSaveBaseline) btnSaveBaseline.disabled = true;
      if (btnPresetStandard) btnPresetStandard.disabled = true;
      if (btnPresetGrowth) btnPresetGrowth.disabled = true;
      if (btnPresetTraditional) btnPresetTraditional.disabled = true;
      if (btnPresetRotation) btnPresetRotation.disabled = true;
    } else {
      statusIndicator.classList.remove('running');
      statusText.textContent = '준비 완료 (대기 중)';
      btnStop.disabled = true;
      btnStop.innerHTML = '<i class="fa-solid fa-stop"></i> 배치 중지';
      if (step2ConfigCard) step2ConfigCard.classList.remove('section-locked');
      if (checkSafetyGuard) checkSafetyGuard.disabled = false;
      if (currentStorePulse) currentStorePulse.classList.add('d-none');

      // 마스터 기준점 런타임 락 해제
      if (sectionMasterBlueprint) sectionMasterBlueprint.classList.remove('section-locked');
      if (blueprintLockBanner) blueprintLockBanner.classList.add('hidden');
      if (btnSaveBaseline) btnSaveBaseline.disabled = false;
      if (btnPresetStandard) btnPresetStandard.disabled = false;
      if (btnPresetGrowth) btnPresetGrowth.disabled = false;
      if (btnPresetTraditional) btnPresetTraditional.disabled = false;
      if (btnPresetRotation) btnPresetRotation.disabled = false;

      updateButtonStates();
    }
  }

  // ------------------------------------------------------------------------
  // 3대 핵심 영역 부드러운 스크롤 퀵 점프 바인딩 (1페이지 통합 모드)
  // ------------------------------------------------------------------------
  quickJumpPills.forEach(pill => {
    pill.addEventListener('click', (e) => {
      e.preventDefault();
      const targetSelector = pill.getAttribute('href');
      const targetEl = document.querySelector(targetSelector);
      if (targetEl) {
        targetEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    });
  });

  // ------------------------------------------------------------------------
  // 서버 실행 상태 동기화 (새로고침/재진입 시 자동 복원 및 모니터 드로어 자동 오픈)
  // ------------------------------------------------------------------------
  async function syncServerRunningState() {
    try {
      const res = await fetch(`/api/survey/status?campaignId=${encodeURIComponent(campId || '')}`);
      if (!res.ok) return;
      const data = await res.json();
      const isThisCampaignRunning = Array.isArray(data.runningCampaignIds)
        ? data.runningCampaignIds.includes(campId)
        : Boolean(data.isRunning && data.campaignId === campId);
      if (isThisCampaignRunning) {
        setRunningState(true);
        openMonitorDrawer();
        const slotInfo = (data.activeCount && data.maxConcurrency)
          ? ` (동시 가동 슬롯: ${data.activeCount}/${data.maxConcurrency})`
          : '';
        appendLog('info', `📡 [상태 복원] 현재 원격 설문 배치가 가동 중입니다.${slotInfo} (실시간 모니터링 연동)`);
      } else {
        setRunningState(false);
        if (currentCampaign && Array.isArray(currentCampaign.quotaDatabase)) {
          let hadStaleRunning = false;
          currentCampaign.quotaDatabase.forEach(item => {
            if (item && item.quotaStatus === 'running') {
              item.quotaStatus = 'ready';
              hadStaleRunning = true;
            }
          });
          if (hadStaleRunning) {
            renderQuotaTable(currentCampaign.quotaDatabase);
            updateButtonStates();
          }
        }
      }
    } catch (err) {
      console.warn('서버 상태 조회 실패:', err);
    }
  }

  if (checkSafetyGuard) {
    checkSafetyGuard.addEventListener('change', () => {
      if (currentCampaign?.surveyType === 'nuac_peace_interview') {
        const nextGuard = Boolean(checkSafetyGuard.checked);
        if (!nuacPeacePolicyState) nuacPeacePolicyState = {};
        nuacPeacePolicyState.stopBeforeComplete = nextGuard;
        const step2Cb = document.getElementById('nuac-stop-before-complete');
        if (step2Cb) step2Cb.checked = nextGuard;
      } else if (currentCampaign?.surveyType === 'digital_literacy_6699') {
        const nextGuard = Boolean(checkSafetyGuard.checked);
        if (!digitalLiteracyPolicyState) digitalLiteracyPolicyState = {};
        digitalLiteracyPolicyState.stopBeforeComplete = nextGuard;
        const step2Cb = document.getElementById('lit6699-stop-before-complete');
        if (step2Cb) step2Cb.checked = nextGuard;
      } else if (currentCampaign?.surveyType === 'metrix_disability') {
        const nextGuard = Boolean(checkSafetyGuard.checked);
        if (!disabilityPolicyState) disabilityPolicyState = {};
        disabilityPolicyState.stopBeforeComplete = nextGuard;
        const step2Cb = document.getElementById('dis-stop-before-complete');
        if (step2Cb) step2Cb.checked = nextGuard;
      } else if (currentCampaign?.surveyType === 'energy_transport_commercial') {
        const nextGuard = Boolean(checkSafetyGuard.checked);
        if (!etcPolicyState) etcPolicyState = {};
        etcPolicyState.stopBeforeComplete = nextGuard;
        const selMode = document.getElementById('sel-etc-submit-mode');
        if (selMode) selMode.value = nextGuard ? 'safe_wait' : 'complete_100';
      }
      updateButtonStates();
    });
  }

  btnClearLogs.addEventListener('click', () => {
    terminalLogs.innerHTML = '';
    appendLog('info', '콘솔 로그가 비워졌습니다.');
  });

  // 초기 실행 (개별 try-catch로 상호 영향 차단)
  // Kstat 조사원 계정 설정 저장 제어
  const btnSaveKstatAccount = document.getElementById('btn-save-kstat-account');
  const inputKstatAccountId = document.getElementById('input-kstat-account-id');
  const inputKstatAccountPw = document.getElementById('input-kstat-account-pw');
  const badgeCurrentKstatAccount = document.getElementById('badge-current-kstat-account');

  if (btnSaveKstatAccount) {
    btnSaveKstatAccount.addEventListener('click', async () => {
      const loginId = (inputKstatAccountId?.value || '').trim();
      const loginPw = (inputKstatAccountPw?.value || '').trim();
      if (!loginId) {
        showToast('Kstat 조사원 성명(ID)을 입력해주세요.', 'warn');
        return;
      }
      btnSaveKstatAccount.disabled = true;
      try {
        const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ kstatLoginId: loginId, kstatLoginPw: loginPw })
        });
        if (!res.ok) throw new Error('계정 저장 실패');
        if (currentCampaign) {
          currentCampaign.kstatLoginId = loginId;
          currentCampaign.kstatLoginPw = loginPw;
          if (Array.isArray(currentCampaign.quotaDatabase)) {
            currentCampaign.quotaDatabase.forEach(q => {
              q.surveyorAccount = loginId;
            });
          }
        }
        if (badgeCurrentKstatAccount) {
          badgeCurrentKstatAccount.innerHTML = `<i class="fa-solid fa-user-check"></i> 연동 계정: <strong>${escapeHtml(loginId)}</strong>`;
        }
        appendLog('success', `✓ Kstat 조사원 계정(${loginId})이 저장되었습니다.`);
        showToast(`Kstat 조사원 계정(${loginId})이 저장되었습니다.`, 'success');
        await loadCampaign();
      } catch (err) {
        showToast('계정 저장 오류: ' + err.message, 'error');
      } finally {
        btnSaveKstatAccount.disabled = false;
      }
    });
  }

  // Kstat list.php / 한국리서치 TAPI / 글로벌리서치 GIFT / 서울시 패널 구글시트 / 경기도 622 / KMAC K-BPI / 산림·정원산업조사 실시간 동기화 버튼
  const btnSyncKstatStatus = document.getElementById('btn-sync-kstat-status');
  if (btnSyncKstatStatus) {
    btnSyncKstatStatus.addEventListener('click', async () => {
      if (!currentCampaign?.id) return;
      if (currentCampaign.surveyType === 'nuac_peace_interview') {
        await syncNuacPeaceSheetFromUi(btnSyncKstatStatus);
        return;
      }
      if (currentCampaign.surveyType === 'digital_literacy_6699') {
        await syncDigitalLiteracy6699PortalFromUi(btnSyncKstatStatus);
        return;
      }
      if (currentCampaign.surveyType === 'daanal_unfair_trade') {
        btnSyncKstatStatus.disabled = true;
        const prevHtml = btnSyncKstatStatus.innerHTML;
        btnSyncKstatStatus.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Daanal 실시간 잔량 조회 중...';
        try {
          await syncDaanalStatus();
        } finally {
          btnSyncKstatStatus.disabled = false;
          btnSyncKstatStatus.innerHTML = prevHtml;
        }
        return;
      }
      if (currentCampaign.surveyType === 'gallup_agriwork') {
        btnSyncKstatStatus.disabled = true;
        const prevHtml = btnSyncKstatStatus.innerHTML;
        btnSyncKstatStatus.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 포털(안재은·김미경) 동기화 중...';
        try {
          await syncGallupAgriworkPortal();
        } finally {
          btnSyncKstatStatus.disabled = false;
          btnSyncKstatStatus.innerHTML = prevHtml;
        }
        return;
      }
      if (currentCampaign.surveyType === 'energy_transport_commercial') {
        await openBindCommercialCapiModal(null);
        return;
      }
      if (currentCampaign.surveyType === 'energy_transport_private') {
        btnSyncKstatStatus.disabled = true;
        const prevHtml = btnSyncKstatStatus.innerHTML;
        btnSyncKstatStatus.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Contact 포털(SNUM=6470) 동기화 중...';
        try {
          await syncEnergyTransportPortal();
        } finally {
          btnSyncKstatStatus.disabled = false;
          btnSyncKstatStatus.innerHTML = prevHtml;
        }
        return;
      }
      if (currentCampaign.surveyType === 'public_lang_vulnerable') {
        btnSyncKstatStatus.disabled = true;
        const prevHtml = btnSyncKstatStatus.innerHTML;
        btnSyncKstatStatus.innerHTML = `<i class="fa-solid fa-spinner fa-spin"></i> 포털(${escapeHtml(currentCampaign.loginId || '6211')}) 실시간 동기화 중...`;
        try {
          const res = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/sync-public-lang`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ accountId: currentCampaign.loginId || '6211' })
          });
          const data = await res.json();
          if (!res.ok || !data.success) throw new Error(data.error || '포털 동기화 실패');
          if (Array.isArray(data.quotaDatabase)) {
            currentCampaign.quotaDatabase = data.quotaDatabase;
            renderCampaignDetails(currentCampaign);
          } else {
            await loadCampaign();
          }
          appendLog('success', data.message);
          showToast(data.message, 'success');
        } catch (err) {
          appendLog('error', `[공공언어 포털 동기화 실패] ${err.message}`);
          alert(`포털 실시간 동기화 실패:\n${err.message}`);
        } finally {
          btnSyncKstatStatus.disabled = false;
          btnSyncKstatStatus.innerHTML = prevHtml;
        }
        return;
      }
      if (currentCampaign.surveyType === 'relim_forestry') {
        await syncRelimForestrySheet();
        return;
      }
      if (currentCampaign.surveyType === 'kmac_kbpi') {
        await syncKbpiSheet('pull');
        return;
      }
      const isMetrix = (currentCampaign.surveyType === 'metrix_panel');
      const isHrcEnergy = (currentCampaign.surveyType === 'hrc_energy');
      const isGlobalriLiteracy = (currentCampaign.surveyType === 'globalri_literacy');
      const isGallupReturnFarm = (currentCampaign.surveyType === 'gallup_return_farm');
      const isMetrixSeoul = (currentCampaign.surveyType === 'metrix_seoul_panel');
      let lidFilterInput = '';
      if (isGlobalriLiteracy) {
        const promptVal = await showPromptModal({
          title: '글로벌리서치 GIFT 실시간 동기화',
          message: '• 비워두고 [동기화 시작] 클릭 시: [결과값1=완료 & 결과값2=완료] 가구 전체의 "진행 중" 가구원을 자동으로 불러옵니다.\n• 특정 가구(LID)만 지정하려면 쉼표로 구분해 입력해 주세요:',
          placeholder: '예: 029426, 006425 (전체 조회 시 비워둠)',
          defaultValue: '',
          confirmText: '동기화 시작'
        });
        if (promptVal === null) return;
        lidFilterInput = promptVal.trim();
      }
      const originalText = btnSyncKstatStatus.innerHTML;
      btnSyncKstatStatus.disabled = true;
      btnSyncKstatStatus.innerHTML = isMetrix
        ? '<i class="fa-solid fa-spinner fa-spin"></i> 5계정·구글시트·폐업조회 동기화 중...'
        : (isMetrixSeoul
          ? '<i class="fa-solid fa-spinner fa-spin"></i> 구글 스프레드시트(시트2) 동기화 중...'
          : (isGallupReturnFarm
            ? '<i class="fa-solid fa-spinner fa-spin"></i> 한국갤럽(20263603) 동기화 중...'
            : (isGlobalriLiteracy
              ? '<i class="fa-solid fa-spinner fa-spin"></i> 글로벌리서치 GIFT 동기화 중...'
              : (isHrcEnergy
                ? '<i class="fa-solid fa-spinner fa-spin"></i> 한국리서치 TAPI 동기화 중...'
                : '<i class="fa-solid fa-spinner fa-spin"></i> Kstat 동기화 중...'))));
      try {
        const endpoint = isMetrix
          ? `/api/campaigns/${currentCampaign.id}/sync-metrix-622`
          : (isMetrixSeoul
            ? `/api/campaigns/${currentCampaign.id}/sync-seoul-panel-sheet`
            : (isGallupReturnFarm
              ? `/api/campaigns/${currentCampaign.id}/sync-gallup-status`
              : (isGlobalriLiteracy
                ? `/api/campaigns/${currentCampaign.id}/sync-globalri-literacy`
                : (isHrcEnergy
                  ? `/api/campaigns/${currentCampaign.id}/sync-hrc-energy`
                  : `/api/campaigns/${currentCampaign.id}/sync-kstat-status`))));
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: isGlobalriLiteracy
            ? JSON.stringify({ lidFilter: lidFilterInput })
            : (isMetrix ? JSON.stringify({ checkClosedBiz: true }) : undefined)
        });
        const data = await res.json();
        if (data.success) {
          showToast(data.message, 'success');
          appendLog('success', `[${isMetrix ? '경기도 622 5계정·구글시트·폐업 동기화' : (isMetrixSeoul ? '서울시 패널 구글시트 동기화' : (isGallupReturnFarm ? '한국갤럽 상태 동기화' : (isGlobalriLiteracy ? '글로벌리서치 GIFT 동기화' : (isHrcEnergy ? '한국리서치 TAPI 동기화' : 'Kstat 상태 동기화'))))}] ${data.message}`);
          if (isMetrix || isHrcEnergy || isGlobalriLiteracy || isGallupReturnFarm || isMetrixSeoul) {
            await loadCampaign();
            await loadBlueprint();
          }
        } else {
          alert(`동기화 실패: ${data.error || '알 수 없는 오류'}`);
          appendLog('error', `[상태 동기화 오류] ${data.error}`);
        }
      } catch (err) {
        alert(`동기화 요청 오류: ${err.message}`);
        appendLog('error', `[상태 동기화 통신 오류] ${err.message}`);
      } finally {
        btnSyncKstatStatus.disabled = false;
        btnSyncKstatStatus.innerHTML = originalText;
      }
    });
  }

  // Kstat 슬롯 바인딩 모달 제어
  const btnOpenBindSlots = document.getElementById('btn-open-bind-slots');
  const modalBindSlots = document.getElementById('modal-bind-slots');
  const btnCloseBindModal = document.getElementById('btn-close-bind-modal');
  const btnCancelBindModal = document.getElementById('btn-cancel-bind-modal');
  const btnSubmitBindSlots = document.getElementById('btn-submit-bind-slots');
  const inputKstatLoginId = document.getElementById('input-kstat-login-id');
  const inputKstatLoginPw = document.getElementById('input-kstat-login-pw');
  const inputKstatListUrl = document.getElementById('input-kstat-list-url');
  const inputKstatMarketFilter = document.getElementById('input-kstat-market-filter');

  const openBindSlotsModal = () => {
    if (!modalBindSlots) return;
    const isAssoc = (currentCampaign?.surveyType === 'kstat_assoc');
    modalBindSlots.classList.remove('hidden');

    const defaultSurveyor = currentCampaign?.kstatLoginId || (isAssoc ? '가온이강윤' : '가온김영옥');
    const defaultListUrl = isAssoc 
      ? 'https://survey.kstat.co.kr/kstat_survey/survey/2026070801/list.php?pridSel=2026070801&josa=tapi'
      : 'https://survey.kstat.co.kr/kstat_survey/survey/2026070802/list.php?pridSel=2026070802&josa=tapi';
    const defaultMarket = isAssoc
      ? ''
      : (currentCampaign?.quotaConfig?.marketName || currentCampaign?.quotaDatabase?.[0]?.marketName || '');

    // 모달 타이틀 및 설명문 동적 최적화
    const modalTitleEl = modalBindSlots.querySelector('.bind-slots-title');
    const modalDescEl = modalBindSlots.querySelector('.bind-slots-desc');
    if (modalTitleEl) {
      modalTitleEl.innerHTML = isAssoc 
        ? '<i class="fa-solid fa-sitemap"></i> Kstat 상인회 실태조사 슬롯 자동 바인딩' 
        : '<i class="fa-solid fa-link"></i> Kstat 관리자 슬롯 자동 바인딩';
    }
    if (modalDescEl) {
      modalDescEl.innerHTML = isAssoc
        ? '케이스탯 상인회 관리자(<code>2026070801</code>)에 접속하여 배정된 상인회 슬롯 목록을 1초 만에 전수 스크랩하여 <strong>조사 쿼터 DB로 자동 구축 및 1:1 바인딩</strong>합니다.'
        : '케이스탯 관리자 리스트(<code>list.php</code>)에서 기존 완료 슬롯은 자동 제외하고 <strong>빈 슬롯(미시작)</strong>만 전수 스크랩하여 <strong>[본 설문 URL]</strong>과 <strong>[조사원 평가 URL]</strong>을 1:1로 자동 장착합니다.';
    }

    if (inputKstatLoginId) {
      inputKstatLoginId.value = currentCampaign?.kstatLoginId || inputKstatAccountId?.value || defaultSurveyor;
    }
    if (inputKstatLoginPw) {
      inputKstatLoginPw.value = currentCampaign?.kstatLoginPw || inputKstatAccountPw?.value || '1234';
    }
    if (inputKstatListUrl) {
      inputKstatListUrl.value = currentCampaign?.kstatListUrl || defaultListUrl;
    }
    if (inputKstatMarketFilter) {
      inputKstatMarketFilter.value = isAssoc ? '' : defaultMarket;
      inputKstatMarketFilter.placeholder = isAssoc ? '비워둘 경우 전체 시장 슬롯 스크랩' : '예: 안양1번가지하쇼핑몰 (비워둘 경우 전체 스크랩)';
    }
  };

  if (btnOpenBindSlots) {
    btnOpenBindSlots.addEventListener('click', openBindSlotsModal);
  }

  const btnAssocBindSlotsHero = document.getElementById('btn-assoc-bind-slots-hero');
  if (btnAssocBindSlotsHero) {
    btnAssocBindSlotsHero.addEventListener('click', openBindSlotsModal);
  }

  const btnToggleAssocAccount = document.getElementById('btn-toggle-assoc-account');
  if (btnToggleAssocAccount) {
    btnToggleAssocAccount.addEventListener('click', () => {
      const authPanel = document.getElementById('kstat-auth-panel');
      if (authPanel) {
        authPanel.classList.toggle('hidden');
        if (!authPanel.classList.contains('hidden')) {
          const idInput = document.getElementById('input-kstat-account-id');
          if (idInput) idInput.focus();
        }
      }
    });
  }

    const closeModal = () => modalBindSlots.classList.add('hidden');
    if (btnCloseBindModal) btnCloseBindModal.addEventListener('click', closeModal);
    if (btnCancelBindModal) btnCancelBindModal.addEventListener('click', closeModal);

    if (btnSubmitBindSlots) {
      btnSubmitBindSlots.addEventListener('click', async () => {
        const isAssoc = (currentCampaign?.surveyType === 'kstat_assoc');
        const defaultSurveyor = currentCampaign?.kstatLoginId || (isAssoc ? '가온이강윤' : '가온김영옥');
        const loginId = (inputKstatLoginId?.value || '').trim() || defaultSurveyor;
        const loginPw = (inputKstatLoginPw?.value || '').trim() || '1234';
        const listUrl = (inputKstatListUrl?.value || '').trim();
        const marketName = (inputKstatMarketFilter?.value || '').trim();
        if (!listUrl) {
          alert('케이스탯 list.php URL을 입력해 주세요.');
          return;
        }

        btnSubmitBindSlots.disabled = true;
        btnSubmitBindSlots.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 슬롯 스크랩 및 바인딩 중...';

        try {
          appendLog('info', `[${isAssoc ? '상인회 슬롯' : 'Kstat 슬롯'}] ${listUrl} (조사원: ${loginId}, 대상: ${marketName || '전체'}) 스크랩 및 바인딩 시작...`);
          
          const bindEndpoint = isAssoc 
            ? `/api/campaigns/${encodeURIComponent(campId)}/bind-assoc-slots` 
            : `/api/campaigns/${encodeURIComponent(campId)}/bind-kstat-slots`;

          const res = await fetch(bindEndpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ listUrl, marketName, loginId, loginPw })
          });

          const data = await res.json();
          if (!res.ok) throw new Error(data.error || '슬롯 바인딩 실패');

          if (inputKstatAccountId) inputKstatAccountId.value = loginId;
          if (inputKstatAccountPw) inputKstatAccountPw.value = loginPw;
          if (badgeCurrentKstatAccount) {
            badgeCurrentKstatAccount.innerHTML = `<i class="fa-solid fa-user-check"></i> 연동 계정: <strong>${escapeHtml(loginId)}</strong>`;
          }

          appendLog('success', `✓ ${data.message}`);
          alert(`✓ ${data.message}`);
          closeModal();
          await loadCampaign();
        } catch (err) {
          appendLog('error', `슬롯 바인딩 실패: ${err.message}`);
          alert('슬롯 바인딩 오류: ' + err.message);
        } finally {
          btnSubmitBindSlots.disabled = false;
          btnSubmitBindSlots.innerHTML = '<i class="fa-solid fa-bolt"></i> 슬롯 자동 스크랩 및 바인딩';
        }
      });
    }

  // 플로팅 모니터링 드로어 제어 함수 및 이벤트 리스너
  function openMonitorDrawer() {
    if (floatingMonitorDrawer) floatingMonitorDrawer.classList.add('is-open');
    if (floatingMonitorLauncher) floatingMonitorLauncher.classList.add('hidden-by-drawer');
    document.body.classList.add('monitor-drawer-open');
  }
  function closeMonitorDrawer() {
    if (floatingMonitorDrawer) floatingMonitorDrawer.classList.remove('is-open');
    if (floatingMonitorLauncher) floatingMonitorLauncher.classList.remove('hidden-by-drawer');
    document.body.classList.remove('monitor-drawer-open');
  }
  function toggleMonitorDrawer() {
    if (floatingMonitorDrawer && floatingMonitorDrawer.classList.contains('is-open')) {
      closeMonitorDrawer();
    } else {
      openMonitorDrawer();
    }
  }

  if (btnToggleMonitor) btnToggleMonitor.addEventListener('click', toggleMonitorDrawer);
  if (btnMinimizeMonitor) btnMinimizeMonitor.addEventListener('click', closeMonitorDrawer);
  if (btnQuickOpenMonitor) btnQuickOpenMonitor.addEventListener('click', openMonitorDrawer);

  // 쿼터 교체 토글 및 조사원 계정 설정 패널 토글
  const btnToggleQuotaReplace = document.getElementById('btn-toggle-quota-replace');
  const btnToggleAccountPanel = document.getElementById('btn-toggle-account-panel');
  const kstatAuthPanel = document.getElementById('kstat-auth-panel');

  if (btnToggleQuotaReplace) {
    btnToggleQuotaReplace.addEventListener('click', () => {
      const quotaUnmounted = document.getElementById('quota-unmounted-group');
      if (quotaUnmounted) {
        isQuotaReplaceOpen = quotaUnmounted.classList.contains('hidden');
        quotaUnmounted.classList.toggle('hidden', !isQuotaReplaceOpen);
      }
    });
  }

  if (btnToggleAccountPanel && kstatAuthPanel) {
    btnToggleAccountPanel.addEventListener('click', () => {
      kstatAuthPanel.classList.toggle('hidden');
      if (!kstatAuthPanel.classList.contains('hidden')) {
        const idInput = document.getElementById('input-kstat-account-id');
        if (idInput) idInput.focus();
      }
    });
  }

  try {
    await loadSavedQuotas();
  } catch (err) {
    console.error('초기 쿼터 목록 로드 실패:', err);
  }

  try {
    await loadCampaign();
  } catch (err) {
    console.error('초기 캠페인 로드 실패:', err);
  }

  try {
    await loadBlueprint();
  } catch (err) {
    console.error('초기 마스터 블루프린트 로드 실패:', err);
  }

  try {
    await syncServerRunningState();
  } catch (err) {
    console.error('초기 실행 상태 동기화 실패:', err);
  }

  try {
    initEventSource();
  } catch (err) {
    console.error('초기 SSE 구독 실패:', err);
  }

  // URL 파라미터에 autobatch=1이 전달된 경우 (블루프린트에서 가동 시 자동 시작)
  if (urlParams.get('autobatch') === '1') {
    setTimeout(() => {
      if (btnBatch && !btnBatch.disabled) {
        appendLog('info', '🎯 [마스터 기준점 연계] 블루프린트에서 요청된 1~24번 전체 배치를 자동 시작합니다.');
        btnBatch.click();
      }
    }, 600);
  }
}

// DOM 준비 상태에 따른 안전한 초기화 실행
if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initSurveyDetailPage);
} else {
  initSurveyDetailPage();
}
