/**
 * 메인 목차 대시보드 - 캠페인 목록 및 조사 쿼터 보관함 통합 제어 스크립트
 * - 카테고리 정밀 분류 (전통시장 / 상인회 / 소상공인 / 특수·국가조사)
 * - 완료 항목 분리 + 당일(오늘) 완료 건 상단 메인 노출 유지 + 이전 완료 건 하단 접이식 보관함(Archive)
 * - 카드형(Grid) ⇄ 리스트형(Compact Table) 뷰 전환, 정렬, 페이지네이션(더보기)
 */

import {
  SURVEY_UI_REGISTRY,
  SURVEY_AGENCY_OPTIONS,
  resolveCampaignAgencyKey
} from './modules/survey-ui-registry.js?v=20261210_nuac_v1';
import { showToast, showConfirmModal } from './ui-feedback.js?v=20261204_sys_v5';

const runDashboardWhenReady = (fn) => {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', fn);
  } else {
    fn();
  }
};

runDashboardWhenReady(() => {
  // ------------------------------------------------------------------------
  // 0. 공통 날짜(KST 당일 판별) 및 포맷 헬퍼
  // ------------------------------------------------------------------------
  function getKstDateString(dateInput) {
    if (!dateInput) return '';
    try {
      const d = (dateInput instanceof Date) ? dateInput : new Date(dateInput);
      if (isNaN(d.getTime())) return '';
      return new Intl.DateTimeFormat('sv-SE', {
        timeZone: 'Asia/Seoul',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(d);
    } catch (_) {
      return '';
    }
  }

  function isCompletedOnToday(dateInput) {
    if (!dateInput) return false;
    const targetDay = getKstDateString(dateInput);
    if (!targetDay) return false;
    const todayDay = getKstDateString(new Date());
    return targetDay === todayDay;
  }

  function formatShortDate(dateInput) {
    if (!dateInput) return '-';
    try {
      const d = new Date(dateInput);
      if (isNaN(d.getTime())) return '-';
      return d.toLocaleDateString('ko-KR');
    } catch (_) {
      return '-';
    }
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function highlightQuery(text, query) {
    if (!query || !query.trim()) return text;
    const safeQ = query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const regex = new RegExp(`(${safeQ})`, 'gi');
    return text.replace(regex, '<mark class="search-match-highlight">$1</mark>');
  }

  // ------------------------------------------------------------------------
  // 1. 탭 네비게이션 & 뷰 전환 (캠페인 목록 vs 조사 쿼터 보관함 vs 설문 아카이브)
  // ------------------------------------------------------------------------
  const tabNavCampaigns = document.getElementById('tab-nav-campaigns');
  const tabNavQuotas = document.getElementById('tab-nav-quotas');
  const tabNavArchive = document.getElementById('tab-nav-archive');
  const sectionCampaigns = document.getElementById('section-campaigns');
  const sectionQuotas = document.getElementById('section-quotas');
  const sectionArchive = document.getElementById('section-archive');

  function switchTab(tabKey) {
    tabNavCampaigns?.classList.toggle('active', tabKey === 'campaigns' || (tabKey !== 'quotas' && tabKey !== 'archive'));
    tabNavQuotas?.classList.toggle('active', tabKey === 'quotas');
    tabNavArchive?.classList.toggle('active', tabKey === 'archive');

    sectionCampaigns?.classList.toggle('hidden', tabKey === 'quotas' || tabKey === 'archive');
    sectionQuotas?.classList.toggle('hidden', tabKey !== 'quotas');
    sectionArchive?.classList.toggle('hidden', tabKey !== 'archive');

    if (tabKey === 'quotas') {
      loadQuotas();
    } else if (tabKey === 'archive') {
      loadArchiveOverview();
    } else {
      loadCampaigns();
    }
  }

  if (tabNavCampaigns) {
    tabNavCampaigns.addEventListener('click', (e) => {
      e.preventDefault();
      window.location.hash = 'campaigns';
      switchTab('campaigns');
    });
  }

  if (tabNavQuotas) {
    tabNavQuotas.addEventListener('click', (e) => {
      e.preventDefault();
      window.location.hash = 'quotas';
      switchTab('quotas');
    });
  }

  if (tabNavArchive) {
    tabNavArchive.addEventListener('click', (e) => {
      e.preventDefault();
      window.location.hash = 'archive';
      switchTab('archive');
    });
  }

  window.addEventListener('hashchange', () => {
    const hash = window.location.hash.replace('#', '');
    if (hash === 'quotas') switchTab('quotas');
    else if (hash === 'archive') switchTab('archive');
    else switchTab('campaigns');
  });

  // ------------------------------------------------------------------------
  // 2. 설문 캠페인 관리 (카테고리 필터 / 당일완료 유지 & 보관함 / 뷰전환 / 정렬)
  // ------------------------------------------------------------------------
  const campaignContainer = document.getElementById('campaign-list-container');
  const campaignArchiveSection = document.getElementById('campaign-archive-section');
  const btnOpenModal = document.getElementById('btn-open-new-modal');
  const btnCloseModal = document.getElementById('btn-close-modal');
  const btnCancelModal = document.getElementById('btn-cancel-modal');
  const modal = document.getElementById('modal-new-campaign');
  const formNew = document.getElementById('form-new-campaign');

  const statTotal = document.getElementById('stat-total-campaigns');
  const statB2b = document.getElementById('stat-b2b-campaigns');
  const statB2c = document.getElementById('stat-b2c-campaigns');
  const statCompleted = document.getElementById('stat-completed-campaigns');

  // 카테고리 필터 탭 & 뱃지
  const filterCatPills = document.querySelectorAll('.filter-tab-pill:not(.quota-filter-tab-pill):not(.archive-filter-pill)');
  const badgeFilterAll = document.getElementById('badge-filter-all');
  const badgeFilterTraditional = document.getElementById('badge-filter-traditional');
  const badgeFilterAssoc = document.getElementById('badge-filter-assoc');
  const badgeFilterSmallbiz = document.getElementById('badge-filter-smallbiz');
  const badgeFilterSpecial = document.getElementById('badge-filter-special');

  // 상태 필터, 정렬, 뷰 전환, 검색 요소 & 실시간 배치 가동 배너
  const statusChips = document.querySelectorAll('.status-chip:not(.quota-mode-chip):not(.quota-status-chip)');
  const chipStatusRunning = document.getElementById('chip-status-running');
  const badgeStatusRunning = document.getElementById('badge-status-running');
  const liveRunningBanner = document.getElementById('live-running-banner');
  const selectCampaignAgency = document.getElementById('select-campaign-agency');
  const selectCampaignSort = document.getElementById('select-campaign-sort');
  const viewToggleBtns = document.querySelectorAll('#campaign-view-toggle .view-toggle-btn');
  const inputSearch = document.getElementById('input-campaign-search');
  const btnClearSearch = document.getElementById('btn-clear-campaign-search');
  const autocompleteDropdown = document.getElementById('campaign-autocomplete-dropdown');
  const filterStatusInfoBar = document.getElementById('filter-status-info-bar');
  const filterInfoLabel = document.getElementById('filter-info-label');
  const btnResetFilters = document.getElementById('btn-reset-filters');

  const PAGE_SIZE = 24;
  const PIN_STORAGE_KEY = 'autosurvey_pinned_campaigns';
  const DASHBOARD_STATE_KEY = 'autosurvey_dashboard_state';

  let allCampaigns = [];
  let liveRunningState = {
    activeCount: 0,
    maxConcurrency: 2,
    runningCampaignIds: [],
    runningTasks: []
  };
  let currentCategory = 'all';     // 'all' | 'traditional' | 'assoc' | 'smallbiz' | 'special'
  let currentAgency = 'all';       // 'all' | 'kstat' | 'metrix' | 'hrc' | 'globalri' | 'gallup' | 'kmac' | 'relim'
  let currentStatus = 'all';       // 'all' (진행+오늘완료 상단 / 이전완료 보관함) | 'running' | 'active' | 'completed'
  let currentSort = 'priority';    // 'priority' | 'newest' | 'name' | 'count'
  let currentViewMode = 'grid';    // 'grid' | 'list'
  let currentSearchQuery = '';
  let selectedAutocompleteIdx = -1;

  let mainVisibleLimit = PAGE_SIZE;
  let archiveExpanded = false;
  let archiveVisibleLimit = PAGE_SIZE;

  function loadPinnedSet() {
    try {
      const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PIN_STORAGE_KEY) : null;
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr.map(String) : []);
    } catch (_) {
      return new Set();
    }
  }

  let pinnedCampaignSet = loadPinnedSet();

  function isCampaignPinned(id) {
    return Boolean(id && pinnedCampaignSet.has(String(id)));
  }

  function toggleCampaignPin(id) {
    if (!id) return false;
    const key = String(id);
    let nowPinned = false;
    if (pinnedCampaignSet.has(key)) {
      pinnedCampaignSet.delete(key);
    } else {
      pinnedCampaignSet.add(key);
      nowPinned = true;
    }
    try {
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem(PIN_STORAGE_KEY, JSON.stringify(Array.from(pinnedCampaignSet)));
      }
    } catch (_) {}
    return nowPinned;
  }

  function saveDashboardViewState() {
    try {
      if (typeof sessionStorage === 'undefined') return;
      sessionStorage.setItem(DASHBOARD_STATE_KEY, JSON.stringify({
        category: currentCategory,
        agency: currentAgency,
        status: currentStatus,
        sort: currentSort,
        viewMode: currentViewMode,
        search: currentSearchQuery
      }));
    } catch (_) {}
  }

  function restoreDashboardViewState() {
    try {
      if (typeof sessionStorage === 'undefined') return;
      const raw = sessionStorage.getItem(DASHBOARD_STATE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw);
      if (!saved || typeof saved !== 'object') return;

      if (saved.category) currentCategory = saved.category;
      if (saved.agency) currentAgency = saved.agency;
      if (saved.status) currentStatus = saved.status;
      if (saved.sort) currentSort = saved.sort;
      if (saved.viewMode === 'list' || saved.viewMode === 'grid') currentViewMode = saved.viewMode;
      if (typeof saved.search === 'string') currentSearchQuery = saved.search;

      filterCatPills.forEach(p => {
        p.classList.toggle('active', (p.getAttribute('data-category') || 'all') === currentCategory);
      });
      statusChips.forEach(c => {
        c.classList.toggle('active', (c.getAttribute('data-status') || 'all') === currentStatus);
      });
      viewToggleBtns.forEach(b => {
        b.classList.toggle('active', (b.getAttribute('data-view') || 'grid') === currentViewMode);
      });
      if (selectCampaignAgency) selectCampaignAgency.value = currentAgency;
      if (selectCampaignSort) selectCampaignSort.value = currentSort;
      if (inputSearch) inputSearch.value = currentSearchQuery;
      if (btnClearSearch) btnClearSearch.classList.toggle('d-none', !currentSearchQuery);
    } catch (_) {}
  }

  function getLiveTaskForCampaign(campaignId) {
    if (!campaignId) return null;
    const tasks = Array.isArray(liveRunningState.runningTasks) ? liveRunningState.runningTasks : [];
    const idx = tasks.findIndex(t => t && t.campaignId === campaignId && t.isRunning !== false);
    if (idx >= 0) {
      return {
        ...tasks[idx],
        slotNumber: idx + 1,
        maxConcurrency: liveRunningState.maxConcurrency || 2
      };
    }
    const camp = allCampaigns.find(c => c.id === campaignId);
    if (camp && camp.liveTask && camp.liveTask.isRunning !== false) {
      return camp.liveTask;
    }
    return null;
  }

  function isCampaignLiveRunning(c) {
    if (!c) return false;
    if (Array.isArray(liveRunningState.runningCampaignIds) && liveRunningState.runningCampaignIds.length > 0) {
      return liveRunningState.runningCampaignIds.includes(c.id);
    }
    return Boolean(getLiveTaskForCampaign(c.id) || c.status === 'running');
  }

  // 캠페인 카테고리 판별 (surveyType 1순위 매칭으로 '소상공인' 문구 오분류 원천 차단)
  function getCampaignCategory(c) {
    const type = String(c.surveyType || '').toLowerCase().trim();
    const title = String(c.title || '').toLowerCase();
    const desc = String(c.description || '').toLowerCase();

    // 1순위: surveyType 명시적 판별
    if (['hrc_energy', 'globalri_literacy', 'gallup_return_farm', 'gallup_agriwork', 'kona_youth', 'kmac_kbpi', 'relim_forestry', 'energy_transport_private', 'energy_transport_commercial', 'public_lang_vulnerable', 'metrix_disability', 'metrix_disability_semi_auto', 'digital_literacy_6699'].includes(type)) {
      return 'special';
    }
    if (type === 'metrix_panel' || type === 'metrix_seoul_panel') return 'smallbiz';
    if (type === 'kstat_assoc') return 'assoc';
    if (type === 'kstat_store') return 'traditional';

    // 2순위: surveyType이 비어있는 레거시 캠페인은 제목 중심으로 판별
    if (
      title.includes('공공언어') ||
      title.includes('취약계층') ||
      title.includes('장애인 재난안전') ||
      title.includes('에너지총조사') ||
      title.includes('수송부문') ||
      title.includes('개인택시') ||
      title.includes('개인화물') ||
      title.includes('문해능력') ||
      title.includes('문해력') ||
      title.includes('귀농') ||
      title.includes('농업고용') ||
      title.includes('청소년') ||
      title.includes('브랜드파워') ||
      title.includes('k-bpi') ||
      title.includes('산림') ||
      title.includes('정원산업')
    ) {
      return 'special';
    }
    if (title.includes('상인회') || desc.includes('상인회 전용')) {
      return 'assoc';
    }
    if (title.includes('메트릭스') || title.includes('소상공인 사업체패널') || title.includes('소상공인 사업체 패널') || desc.includes('메트릭스')) {
      return 'smallbiz';
    }
    return 'traditional';
  }

  function getCategoryMeta(catKey, surveyType = '') {
    const sType = String(surveyType || '').toLowerCase();
    if (sType === 'digital_literacy_6699') {
      return { label: '성인디지털문해 (SNUM=6699)', icon: 'fa-tablet-screen-button', class: 'special' };
    }
    if (sType === 'public_lang_vulnerable') {
      return { label: '공공언어 [취약계층]', icon: 'fa-language', class: 'special' };
    }
    if (sType === 'metrix_disability') {
      return { label: '장애인 재난안전 (SNUM=666)', icon: 'fa-wheelchair', class: 'special' };
    }
    if (sType === 'metrix_disability_semi_auto') {
      return { label: '장애인 재난안전 (반자동)', icon: 'fa-wheelchair', class: 'special' };
    }
    if (sType === 'energy_transport_commercial') {
      return { label: '에너지총조사 [수송·영업용]', icon: 'fa-taxi', class: 'special' };
    }
    if (sType === 'energy_transport_private') {
      return { label: '에너지총조사 [수송·자가용]', icon: 'fa-truck-front', class: 'special' };
    }
    if (sType === 'relim_forestry') {
      return { label: '산림·정원산업조사', icon: 'fa-tree', class: 'special' };
    }
    if (sType === 'kmac_kbpi') {
      return { label: '2027 K-BPI 브랜드파워', icon: 'fa-award', class: 'special' };
    }
    if (sType === 'gallup_agriwork') {
      return { label: '농업고용인력 실태조사', icon: 'fa-tractor', class: 'special' };
    }
    if (sType === 'metrix_seoul_panel') {
      return { label: '서울시 소상공인 패널 (5차)', icon: 'fa-building-user', class: 'smallbiz' };
    }
    if (sType === 'globalri_literacy') {
      return { label: '제5차 성인문해능력조사', icon: 'fa-book-open-reader', class: 'special' };
    }
    if (sType === 'hrc_energy') {
      return { label: '에너지총조사 [건물]', icon: 'fa-bolt', class: 'special' };
    }
    if (sType === 'gallup_return_farm') {
      return { label: '귀농귀촌 실태조사', icon: 'fa-seedling', class: 'special' };
    }
    if (sType === 'kona_youth') {
      return { label: '화성 청소년 서베이', icon: 'fa-user-graduate', class: 'special' };
    }
    switch (catKey) {
      case 'special':
        return { label: '특수·국가조사', icon: 'fa-landmark-flag', class: 'special' };
      case 'smallbiz':
        return { label: '소상공인 패널', icon: 'fa-building-user', class: 'smallbiz' };
      case 'assoc':
        return { label: '상인회 실태', icon: 'fa-sitemap', class: 'assoc' };
      case 'traditional':
      default:
        return { label: '전통시장 점포', icon: 'fa-store', class: 'traditional' };
    }
  }

  // 캠페인 완료 시각 추출 및 당일 완료 여부 판별 (경량 quotaSummary 1순위 참조)
  function getCampaignCompletionTimestamp(c) {
    if (c.status !== 'completed') return null;
    if (c.manualCompletedAt) return c.manualCompletedAt;
    if (c.completedAt) return c.completedAt;
    if (c.quotaSummary?.latestCompletedAt) return c.quotaSummary.latestCompletedAt;
    if (Array.isArray(c.quotaDatabase) && c.quotaDatabase.length > 0) {
      let latestMs = 0;
      let latestIso = null;
      c.quotaDatabase.forEach(item => {
        const ts = item.completedAt || item.usedAt || item.updatedAt;
        if (ts) {
          const ms = new Date(ts).getTime();
          if (!isNaN(ms) && ms > latestMs) {
            latestMs = ms;
            latestIso = ts;
          }
        }
      });
      if (latestIso) return latestIso;
    }
    return c.updatedAt || c.createdAt || null;
  }

  function isCampaignCompletedToday(c) {
    if (c.status !== 'completed') return false;
    if (c.manualArchivedToVault) return false;
    return isCompletedOnToday(getCampaignCompletionTimestamp(c));
  }

  function getCampaignTotalQuotaCount(c) {
    if (c?.quotaSummary && typeof c.quotaSummary.totalCount === 'number') {
      return c.quotaSummary.totalCount;
    }
    return Array.isArray(c?.quotaDatabase) ? c.quotaDatabase.length : 0;
  }

  // 정렬 헬퍼 (상단 고정 ⭐ 최우선 -> 선택 정렬 기준)
  function sortCampaignList(list) {
    const arr = [...list];
    arr.sort((a, b) => {
      const pinA = isCampaignPinned(a.id) ? 1 : 0;
      const pinB = isCampaignPinned(b.id) ? 1 : 0;
      if (pinA !== pinB) return pinB - pinA;

      if (currentSort === 'name') {
        return String(a.title || '').localeCompare(String(b.title || ''), 'ko');
      }
      if (currentSort === 'count') {
        const cntA = getCampaignTotalQuotaCount(a);
        const cntB = getCampaignTotalQuotaCount(b);
        if (cntB !== cntA) return cntB - cntA;
      }
      if (currentSort === 'priority') {
        // 1순위: running -> 2순위: building -> 3순위: ready(미완료) -> 4순위: 오늘완료 -> 5순위: 이전완료
        const rank = (c) => {
          if (isCampaignLiveRunning(c)) return 1;
          if (c.status === 'building') return 2;
          if (c.status !== 'completed') return 3;
          if (isCampaignCompletedToday(c)) return 4;
          return 5;
        };
        const rA = rank(a);
        const rB = rank(b);
        if (rA !== rB) return rA - rB;
      }
      const dateA = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const dateB = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return dateB - dateA;
    });
    return arr;
  }

  // 카테고리 + 수행기관 + 검색어 기준 1차 필터링 (상태 분리는 이후 단계에서 처리)
  function getBaseFilteredCampaigns() {
    return allCampaigns.filter(c => {
      const cat = getCampaignCategory(c);
      if (currentCategory !== 'all' && cat !== currentCategory) {
        return false;
      }
      if (currentAgency !== 'all' && resolveCampaignAgencyKey(c) !== currentAgency) {
        return false;
      }
      if (currentSearchQuery) {
        const q = currentSearchQuery.toLowerCase();
        const title = String(c.title || '').toLowerCase();
        const desc = String(c.description || '').toLowerCase();
        const id = String(c.id || '').toLowerCase();
        const catMeta = getCategoryMeta(cat, c.surveyType);
        const catName = catMeta.label.toLowerCase();
        if (!title.includes(q) && !desc.includes(q) && !id.includes(q) && !catName.includes(q)) {
          return false;
        }
      }
      return true;
    });
  }

  function updateCategoryCounts() {
    let countTraditional = 0;
    let countAssoc = 0;
    let countSmallbiz = 0;
    let countSpecial = 0;

    allCampaigns.forEach(c => {
      const cat = getCampaignCategory(c);
      if (cat === 'traditional') countTraditional++;
      else if (cat === 'assoc') countAssoc++;
      else if (cat === 'smallbiz') countSmallbiz++;
      else if (cat === 'special') countSpecial++;
    });

    if (badgeFilterAll) badgeFilterAll.textContent = allCampaigns.length;
    if (badgeFilterTraditional) badgeFilterTraditional.textContent = countTraditional;
    if (badgeFilterAssoc) badgeFilterAssoc.textContent = countAssoc;
    if (badgeFilterSmallbiz) badgeFilterSmallbiz.textContent = countSmallbiz;
    if (badgeFilterSpecial) badgeFilterSpecial.textContent = countSpecial;
  }

  // 캠페인 카드 메타 정보 계산 헬퍼 (경량 quotaSummary O(1) 소비 + 레거시 quotaDatabase 폴백)
  function buildCampaignDisplayInfo(c) {
    const cat = getCampaignCategory(c);
    const sType = String(c.surveyType || '').toLowerCase();
    const isKona = (sType === 'kona_youth');
    const isHrcEnergy = (sType === 'hrc_energy');
    const isGlobalriLiteracy = (sType === 'globalri_literacy');
    const isGallupReturnFarm = (sType === 'gallup_return_farm');
    const isGallupAgriwork = (sType === 'gallup_agriwork');
    const isKmacKbpi = (sType === 'kmac_kbpi');
    const isRelimForestry = (sType === 'relim_forestry');
    const isEnergyTransportPrivate = (sType === 'energy_transport_private');
    const isEnergyTransportCommercial = (sType === 'energy_transport_commercial');
    const isMetrixDisability = (sType === 'metrix_disability');
    const isDisabilitySemiAuto = (sType === 'metrix_disability_semi_auto');
    const isDigitalLiteracy6699 = (sType === 'digital_literacy_6699');
    const isPublicLangVulnerable = (sType === 'public_lang_vulnerable');
    const isAssoc = (cat === 'assoc');
    const isSmallBiz = (cat === 'smallbiz');
    const isCompleted = (c.status === 'completed');
    const isTodayDone = isCampaignCompletedToday(c);
    const catMeta = getCategoryMeta(cat, sType);

    const qs = c.quotaSummary || null;
    const rawList = Array.isArray(c.quotaDatabase) ? c.quotaDatabase : [];
    const dbCount = qs ? Number(qs.totalCount || 0) : rawList.length;
    const selCount = isHrcEnergy
      ? (qs ? Number(qs.selCount || 0) : rawList.filter(q => q.selectionType === '선정').length)
      : 0;
    const doneSelCount = isHrcEnergy
      ? (qs ? Number(qs.doneSelCount || 0) : rawList.filter(q => q.selectionType === '선정' && (q.quotaStatus === 'completed' || q.status === '완료')).length)
      : 0;
    const doneItemCount = qs
      ? Number(qs.doneItemCount || 0)
      : rawList.filter(q =>
          q.isPriorCompleted === true || q.quotaStatus === 'completed' || q.quotaStatus === 'used' || q.status === '완료' || q.status === '완료(c)' || String(q.status || '').includes('완료(100%)') || String(q.status || '').includes('완료(포털)') || q.surveyCompleted === true || q.serverStatus === '99'
        ).length;

    const isMetrixSeoul = (sType === 'metrix_seoul_panel');
    let quotaLabel = '점포 경영실태 (15단계)';
    if (isDigitalLiteracy6699) {
      const waitQqCount = qs ? Number(qs.waitQqCount || 0) : rawList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('완료직전') || String(q.status || '').includes('QQ')).length;
      quotaLabel = `작전1동 20 · 구월1동 20 (QQ대기 ${waitQqCount} · 완료 ${doneItemCount}/${dbCount || 40}명)`;
    } else if (isMetrixDisability) {
      const waitDisCount = qs ? Number(qs.waitDisCount || 0) : rawList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('완료직전') || String(q.status || '').includes('DDQ')).length;
      quotaLabel = `강영미 22 · 김정례 22 · 센터 4 (DDQ대기 ${waitDisCount} · 완료 ${doneItemCount}/${dbCount || 44}부)`;
    } else if (isDisabilitySemiAuto) {
      quotaLabel = `강영미 22 · 김정례 22 · 센터 4 (완료 ${doneItemCount}/${dbCount || 44}부 · 반자동)`;
    } else if (isPublicLangVulnerable) {
      const wait025Count = qs ? Number(qs.wait025Count || 0) : rawList.filter(q => q.quotaStatus === 'pilot_done' || /완료직전|025/.test(String(q.status || ''))).length;
      quotaLabel = `취약계층 공공언어 (면접원 ${c.loginId || '-'} · 완료 ${doneItemCount}건 · 직전대기 ${wait025Count}건 / 총 ${dbCount}건)`;
    } else if (isEnergyTransportCommercial) {
      const wait99Count = qs ? Number(qs.wait99Count || 0) : rawList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
      const boundCount = qs ? Number(qs.boundCount || 0) : rawList.filter(q => Boolean(q.capiResid || q.slotUrl || q.surveyUrl)).length;
      quotaLabel = `서울 8 · 인천 8 · 경기 7 [택시12·화물11] (총 ${dbCount || 23}건 · 바인딩 ${boundCount} · 99%대기 ${wait99Count} · 완료 ${doneItemCount})`;
    } else if (isEnergyTransportPrivate) {
      const wait99Count = qs ? Number(qs.wait99Count || 0) : rawList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
      quotaLabel = `서울 12 · 인천 18 · 경기 16 (총 ${dbCount || 46}건 · 99%대기 ${wait99Count}건 / 완료 ${doneItemCount}건)`;
    } else if (isGallupAgriwork) {
      const owCnt = qs ? Number(qs.owCnt || 0) : rawList.filter(q => q.surveySubType === 'owner').length;
      const wkCnt = qs ? Number(qs.wkCnt || 0) : rawList.filter(q => q.surveySubType === 'worker').length;
      quotaLabel = `경영체 ${owCnt} · 내국인근로자 ${wkCnt} (완료 ${doneItemCount}/${dbCount}건)`;
    } else if (isRelimForestry) {
      const wait99Count = qs ? Number(qs.wait99Count || 0) : rawList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
      const effCount = (qs ? Number(qs.effCount || 0) : rawList.filter(q => q.effectiveRole === '선정(유효)' || q.effectiveRole === '예비(선정대체)').length) || 197;
      quotaLabel = `산림·정원산업조사 (유효목표 ${effCount}건 · 99%대기 ${wait99Count}건 / 완료 ${doneItemCount}건)`;
    } else if (isKmacKbpi) {
      quotaLabel = `서울 100 · 인천 50 (총 ${dbCount}명 · 구분자별 분할 배치)`;
    } else if (isGlobalriLiteracy) {
      quotaLabel = `대상자 ${dbCount}명 (완료 ${doneItemCount}명) · 연령대 가이드`;
    } else if (isHrcEnergy) {
      quotaLabel = `선정 ${selCount}건 (완료 ${doneSelCount}건) · 기입력 보존`;
    } else if (isGallupReturnFarm) {
      quotaLabel = `선정 ${dbCount}가구 (완료 ${doneItemCount}건) · GPS/전자서명`;
    } else if (isKona) {
      quotaLabel = '청소년 만족도 (40문항/53단계)';
    } else if (isAssoc) {
      quotaLabel = '상인회 실태조사 (24단계)';
    } else if (isMetrixSeoul) {
      const wait99Count = qs ? Number(qs.wait99Count || 0) : rawList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
      quotaLabel = `서울시 소상공인 패널 5차 (115단계 99% 대기 · ${wait99Count}건 대기 / 완료 ${doneItemCount}건)`;
    } else if (isSmallBiz) {
      quotaLabel = '소상공인 패널 (120단계)';
    } else if (c.quotaType === 'b2c') {
      quotaLabel = '개인 대상 (B2C)';
    }

    const quotaBadgeClass = (isMetrixDisability || isPublicLangVulnerable || isEnergyTransportPrivate || isKmacKbpi || isKona || isGlobalriLiteracy || isGallupReturnFarm)
      ? 'b2c'
      : (isAssoc ? 'assoc' : 'b2b');
    const quotaIcon = isMetrixDisability
      ? 'fa-wheelchair'
      : (isPublicLangVulnerable
      ? 'fa-language'
      : (isEnergyTransportPrivate
      ? 'fa-truck-front'
      : (isGallupAgriwork
        ? 'fa-tractor'
        : (isRelimForestry
          ? 'fa-tree'
          : (isKmacKbpi
            ? 'fa-award'
            : (isGlobalriLiteracy
              ? 'fa-book-open-reader'
              : (isHrcEnergy
                ? 'fa-building-circle-check'
                : (isGallupReturnFarm
                  ? 'fa-tractor'
                  : (isKona
                    ? 'fa-user-graduate'
                    : (isAssoc
                      ? 'fa-sitemap'
                      : (isSmallBiz ? 'fa-building-user' : 'fa-store')))))))))));

    const liveTask = getLiveTaskForCampaign(c.id) || c.liveTask || null;
    const isRunning = isCampaignLiveRunning(c);
    const isManualCompleted = Boolean(c.manualCompleted);
    const isInVault = Boolean(isCompleted && (!isTodayDone || c.manualArchivedToVault));

    const targetCount = isHrcEnergy
      ? (selCount || c.quotaConfig?.targetCount || dbCount)
      : (c.quotaConfig?.targetCount || (isMetrixDisability ? 44 : (isKmacKbpi ? 150 : (isKona ? 103 : (isAssoc ? 8 : (isMetrixSeoul ? 163 : (isSmallBiz ? 54 : Math.max(dbCount, 1))))))));
    const effectiveDoneForTarget = isHrcEnergy ? doneSelCount : doneItemCount;
    const isAllTargetDone = targetCount > 0 && effectiveDoneForTarget >= targetCount;

    let statusText = '대기 중';
    let statusClass = 'ready';
    if (isRunning) {
      const slotNum = liveTask?.slotNumber || 1;
      const maxSlot = liveTask?.maxConcurrency || liveRunningState.maxConcurrency || 2;
      statusText = `배치 가동중 (${slotNum}/${maxSlot} 슬롯)`;
      statusClass = 'running';
    } else if (c.status === 'building') {
      statusText = '쿼터 DB 구축 중';
      statusClass = 'building';
    } else if (isCompleted) {
      statusText = (isManualCompleted && !isAllTargetDone)
        ? '수동 마감 (보관함)'
        : (isTodayDone ? '오늘 마감 완료' : '조사 마감 완료');
      statusClass = 'completed';
    }

    let quotaSummaryText = `${dbCount}개 점포 보유 / 목표 ${targetCount}개`;
    if (isMetrixDisability) {
      const disWaitCnt = qs ? Number(qs.waitDisCount || 0) : rawList.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('완료직전') || String(q.status || '').includes('DDQ')).length;
      const disRemainCnt = Math.max(0, dbCount - doneItemCount - disWaitCnt);
      quotaSummaryText = `완료 ${doneItemCount}부 · DDQ대기 ${disWaitCnt}부 · 잔여 ${disRemainCnt}부 / 총 ${dbCount || 44}부`;
    } else if (isPublicLangVulnerable) {
      const plWaitCnt = qs ? Number(qs.wait025Count || 0) : rawList.filter(q => q.quotaStatus === 'pilot_done' || /완료직전|025/.test(String(q.status || ''))).length;
      const plRemainCnt = Math.max(0, dbCount - doneItemCount - plWaitCnt);
      quotaSummaryText = `완료 ${doneItemCount}명 · 남음 ${plRemainCnt}명${plWaitCnt > 0 ? ` (직전대기 ${plWaitCnt}명)` : ''} / 전체 ${dbCount}명`;
    } else if (isKmacKbpi) {
      const kbpiValidCnt = qs ? Number(qs.kbpiValidCount || 0) : rawList.filter(q => q.quotaStatus !== 'excluded').length;
      const kbpiDoneCnt = qs ? Number(qs.kbpiDoneCnt || 0) : rawList.filter(q => q.quotaStatus !== 'excluded' && (q.quotaStatus === 'completed' || q.status === '완료')).length;
      const kbpiWaitCnt = qs ? Number(qs.kbpiWaitCnt || 0) : rawList.filter(q => q.quotaStatus !== 'excluded' && ((q.quotaStatus === 'pilot_done' && !/문항4/.test(String(q.status || ''))) || /완료직전/.test(String(q.status || '')))).length;
      const kbpiRemainCnt = Math.max(0, kbpiValidCnt - kbpiDoneCnt - kbpiWaitCnt);
      quotaSummaryText = `완료 ${kbpiDoneCnt}명 · 남음 ${kbpiRemainCnt}명${kbpiWaitCnt > 0 ? ` (완료직전 ${kbpiWaitCnt}명)` : ''} / 유효 ${kbpiValidCnt}명`;
    } else if (isHrcEnergy) {
      quotaSummaryText = `선정 ${selCount}건 (완료 ${doneSelCount}건) / 전체 ${dbCount}건`;
    } else if (isGlobalriLiteracy) {
      quotaSummaryText = `완료 ${doneItemCount}명 / 전체 ${dbCount}명`;
    } else if (isGallupReturnFarm) {
      quotaSummaryText = `완료 ${doneItemCount}가구 / 선정 ${dbCount}가구`;
    } else if (isKona) {
      quotaSummaryText = `${dbCount}명 명단 확보 / 전수 ${targetCount}명`;
    } else if (isAssoc) {
      quotaSummaryText = `${dbCount}개 시장 확보 / 완료 ${doneItemCount}개`;
    } else if (isMetrixSeoul) {
      quotaSummaryText = `2010 송준희 74건 + 2016 정소영 89건 (총 ${dbCount}건)`;
    } else if (isSmallBiz) {
      quotaSummaryText = `${dbCount}개 패널 확보 / 전수 ${targetCount}개`;
    }

    const compTs = getCampaignCompletionTimestamp(c);
    const dateStr = formatShortDate(isCompleted ? (compTs || c.createdAt) : c.createdAt);
    const dateLabel = isCompleted ? '완료/갱신일' : '등록일';

    const defaultDesc = isMetrixDisability
      ? '2026년 장애인 재난안전 실태조사 (메트릭스 SNUM=666) · 강영미 22부·김정례 22부(센터 4부) Playwright 자동화'
      : (isHrcEnergy
      ? '한국리서치 TAPI(2026-89-0342C) 건물 부문 에너지총조사 · 기존 입력 항목 100% 보존'
      : (isGlobalriLiteracy
        ? '글로벌리서치 통합조사시스템(GIFT) 제5차 성인문해능력조사 · 연령대별 맞춤 가이드'
        : (isGallupReturnFarm
          ? '한국갤럽 G-CAII 2026년 귀농귀촌 실태조사 · 홍천군 GPS 및 8종 전자서명 자동화'
          : (isKona
            ? '화성특례시 만족도 청소년 설문조사 (코나체인 리서치 40문항)'
            : (isAssoc
              ? '전통시장 상인회 24단계 전년도 일치 미러링 및 2026 정책 가이드 설문'
              : (isSmallBiz
                ? '메트릭스 경기도 소상공인 54개 패널조사 자동화'
                : '전통시장 및 상점가 점포경영 실태조사 캠페인'))))));

    return {
      cat,
      catMeta,
      isAssoc,
      isSmallBiz,
      isCompleted,
      isTodayDone,
      isManualCompleted,
      isInVault,
      isAllTargetDone,
      isRunning,
      liveTask,
      dbCount,
      doneItemCount,
      quotaLabel,
      quotaBadgeClass,
      quotaIcon,
      statusText,
      statusClass,
      quotaSummaryText,
      dateStr,
      dateLabel,
      descText: c.description || defaultDesc
    };
  }

  // 캠페인 카드(Grid) HTML 생성
  function renderCampaignCardsHtml(campaigns) {
    return campaigns.map(c => {
      const info = buildCampaignDisplayInfo(c);
      const isPinned = isCampaignPinned(c.id);
      const sTypeLower = String(c.surveyType || '').toLowerCase();
      const isKbpi = sTypeLower === 'kmac_kbpi';
      const isMetrixDisability = sTypeLower === 'metrix_disability';
      const isDisabilitySemiAuto = sTypeLower === 'metrix_disability_semi_auto';
      const entryHref = isDisabilitySemiAuto
        ? 'disability-semi-auto.html'
        : `survey-detail.html?id=${encodeURIComponent(c.id)}`;
      const cardClass = `campaign-card ${info.isAssoc ? 'assoc-card' : ''} ${info.isRunning ? 'running-card' : ''} ${info.isCompleted ? 'completed-card' : ''} ${info.isTodayDone ? 'completed-today-card' : ''} ${isPinned ? 'pinned-card' : ''}`;
      const progCur = Number(info.liveTask?.progress?.current || 0);
      const progTot = Number(info.liveTask?.progress?.total || 0);
      const progPct = progTot > 0
        ? Math.min(100, Math.round((progCur / progTot) * 100))
        : Number(info.liveTask?.progress?.percent || 0);
      const slotNum = info.liveTask?.slotNumber || 1;
      const maxSlot = info.liveTask?.maxConcurrency || liveRunningState.maxConcurrency || 2;
      const showRestoreBtn = !info.isRunning && info.isCompleted && (info.isInVault || currentStatus === 'completed');
      const showMoveToVaultBtn = !info.isRunning && !showRestoreBtn;

      return `
        <div class="${cardClass}" data-id="${escapeHtml(c.id)}">
          <div>
            <div class="campaign-card-header">
              <div class="flex-center-gap-6 flex-wrap">
                <button type="button" class="btn-pin-campaign ${isPinned ? 'is-pinned' : ''}" data-id="${escapeHtml(c.id)}" title="${isPinned ? '상단 고정 해제' : '이 캠페인을 상단에 고정'}">
                  <i class="fa-${isPinned ? 'solid' : 'regular'} fa-star"></i>
                </button>
                <span class="badge-category ${info.catMeta.class}"><i class="fa-solid ${info.catMeta.icon}"></i> ${info.catMeta.label}</span>
                <span class="badge-quota-type ${info.quotaBadgeClass}"><i class="fa-solid ${info.quotaIcon}"></i> ${info.quotaLabel}</span>
              </div>
              <div class="flex-center-gap-6">
                ${info.isRunning
                  ? `<span class="badge-status running"><span class="status-dot-sm running-pulse"></span> ${escapeHtml(info.statusText)}</span>`
                  : `${info.isTodayDone ? '<span class="badge-completed-today"><i class="fa-solid fa-wand-magic-sparkles"></i> 오늘 완료</span>' : (info.isCompleted ? ((info.isManualCompleted && !info.isAllTargetDone) ? '<span class="completed-stamp-badge manual-archived-badge"><i class="fa-solid fa-box-archive"></i> 수동 보관</span>' : '<span class="completed-stamp-badge"><i class="fa-solid fa-check-double"></i> 100% 완료</span>') : '')}
                     <span class="badge-status ${info.statusClass}">${info.isCompleted ? '<i class="fa-solid fa-circle-check"></i> ' : ''}${info.statusText}</span>`}
              </div>
            </div>
            <h3 class="campaign-title">
              ${info.isRunning ? '<i class="fa-solid fa-rotate fa-spin text-running-sm"></i> ' : (info.isCompleted ? '<i class="fa-solid fa-circle-check text-success-sm"></i>' : '')}
              ${highlightQuery(escapeHtml(c.title || '무제 캠페인'), currentSearchQuery)}
            </h3>
            <p class="campaign-desc">
              ${highlightQuery(escapeHtml(info.descText), currentSearchQuery)}
            </p>
          </div>

          <div>
            ${info.isRunning ? `
              <div class="campaign-live-progress-box">
                <div class="live-progress-top">
                  <span class="live-progress-label"><i class="fa-solid fa-bolt"></i> 실시간 자동 배치 가동 중 (슬롯 ${slotNum}/${maxSlot})</span>
                  <strong class="live-progress-value">${progTot > 0 ? `${progCur}/${progTot}건 (${progPct}%)` : '초기화 및 진행 중...'}</strong>
                </div>
                <div class="live-progress-track">
                  <div class="live-progress-fill" style="width: ${Math.max(6, progPct)}%;"></div>
                </div>
              </div>
            ` : ''}

            <div class="campaign-meta-box">
              <div class="meta-item">
                <span>조사 쿼터 DB</span>
                <strong class="${info.isCompleted ? 'completed-stat' : ''}">
                  ${info.isCompleted ? '<i class="fa-solid fa-check text-success"></i> ' : ''}
                  ${escapeHtml(info.quotaSummaryText)}
                </strong>
              </div>
              <div class="meta-item">
                <span>${info.dateLabel}</span>
                <strong>${info.dateStr}</strong>
              </div>
            </div>

            <div class="campaign-card-footer">
              ${info.isRunning
                ? `<div class="running-card-actions">
                     <a href="${entryHref}" class="btn-pill btn-pill-running"><i class="fa-solid fa-satellite-dish"></i> 실시간 모니터링 입장 <i class="fa-solid fa-arrow-right"></i></a>
                     <button type="button" class="btn-stop-inline btn-stop-campaign" data-id="${escapeHtml(c.id)}" data-title="${escapeHtml(c.title || '')}" title="이 캠페인의 자동 배치만 즉시 중지합니다"><i class="fa-solid fa-stop"></i> 중지</button>
                   </div>`
                : (info.isCompleted
                  ? `<a href="${entryHref}" class="btn-pill btn-pill-completed"><i class="fa-solid fa-clipboard-check"></i> ${isDisabilitySemiAuto ? '반자동 대시보드 열람' : '결과 및 작업실 열람'} <i class="fa-solid fa-arrow-right"></i></a>`
                  : `<a href="${entryHref}" class="btn-pill btn-pill-primary btn-enter-room">${isDisabilitySemiAuto ? '반자동 대시보드 입장' : '설문 작업실 입장'} <i class="fa-solid fa-arrow-right"></i></a>`)}
              <div class="flex-center-gap-6">
                ${isKbpi ? `<a href="kbpi-report.html" class="btn-compact-open" title="K-BPI 제출 응답 요약 리포트 확인"><i class="fa-solid fa-clipboard-check"></i> 응답확인</a>` : ''}
                ${isMetrixDisability ? `<a href="disability-semi-auto.html" class="btn-compact-open" title="브라우저 수동/반자동(Tampermonkey) 보조 화면 열기"><i class="fa-solid fa-hand-pointer"></i> 반자동</a>` : ''}
                ${showMoveToVaultBtn ? `
                  <button type="button" class="btn-compact-open btn-move-to-vault" data-id="${escapeHtml(c.id)}" data-title="${escapeHtml(c.title || '')}" data-done="${info.doneItemCount}" data-total="${info.dbCount}" data-already-completed="${info.isCompleted ? '1' : '0'}" title="이 설문을 완료 처리하고 하단 [완료된 설문 보관함]으로 즉시 이동합니다">
                    <i class="fa-solid fa-box-archive"></i> 보관함 이동
                  </button>
                ` : ''}
                ${showRestoreBtn ? `
                  <button type="button" class="btn-compact-open btn-restore-from-vault" data-id="${escapeHtml(c.id)}" data-title="${escapeHtml(c.title || '')}" title="완료 보관함에서 다시 진행·대기 설문 목록으로 꺼냅니다">
                    <i class="fa-solid fa-rotate-left"></i> 진행 복원
                  </button>
                ` : ''}
                <button type="button" class="btn-icon-circle btn-delete" data-id="${escapeHtml(c.id)}" data-title="${escapeHtml(c.title || '')}" data-count="${info.dbCount}" title="캠페인 삭제">
                  <i class="fa-solid fa-trash-can"></i>
                </button>
              </div>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  // 캠페인 컴팩트 리스트(Table) HTML 생성
  function renderCampaignTableHtml(campaigns) {
    return `
      <div class="compact-list-table-wrap">
        <table class="compact-list-table">
          <thead>
            <tr>
              <th class="col-cat">카테고리</th>
              <th class="col-title">설문 캠페인명</th>
              <th class="col-quota">조사 쿼터 현황</th>
              <th class="col-status">진행 상태</th>
              <th class="col-date">일자</th>
              <th class="col-actions">관리</th>
            </tr>
          </thead>
          <tbody>
            ${campaigns.map(c => {
              const info = buildCampaignDisplayInfo(c);
              const isPinned = isCampaignPinned(c.id);
              const sTypeLower = String(c.surveyType || '').toLowerCase();
              const isKbpi = sTypeLower === 'kmac_kbpi';
              const isMetrixDisability = sTypeLower === 'metrix_disability';
              const isDisabilitySemiAuto = sTypeLower === 'metrix_disability_semi_auto';
              const entryHref = isDisabilitySemiAuto
                ? 'disability-semi-auto.html'
                : `survey-detail.html?id=${encodeURIComponent(c.id)}`;
              const progCur = Number(info.liveTask?.progress?.current || 0);
              const progTot = Number(info.liveTask?.progress?.total || 0);
              const progPct = progTot > 0
                ? Math.min(100, Math.round((progCur / progTot) * 100))
                : Number(info.liveTask?.progress?.percent || 0);
              const showRestoreBtn = !info.isRunning && info.isCompleted && (info.isInVault || currentStatus === 'completed');
              const showMoveToVaultBtn = !info.isRunning && !showRestoreBtn;
              return `
                <tr class="${info.isRunning ? 'row-running' : ''} ${info.isCompleted ? 'row-completed' : ''} ${info.isTodayDone ? 'row-completed-today' : ''} ${isPinned ? 'row-pinned' : ''}" data-id="${escapeHtml(c.id)}">
                  <td class="col-cat">
                    <div class="flex-center-gap-6">
                      <button type="button" class="btn-pin-campaign ${isPinned ? 'is-pinned' : ''}" data-id="${escapeHtml(c.id)}" title="${isPinned ? '상단 고정 해제' : '이 캠페인을 상단에 고정'}">
                        <i class="fa-${isPinned ? 'solid' : 'regular'} fa-star"></i>
                      </button>
                      <span class="badge-category ${info.catMeta.class}"><i class="fa-solid ${info.catMeta.icon}"></i> ${info.catMeta.label}</span>
                    </div>
                  </td>
                  <td class="col-title">
                    <div class="compact-title-wrap">
                      <a href="${entryHref}" class="compact-main-title">
                        ${info.isRunning ? '<i class="fa-solid fa-rotate fa-spin text-running-sm"></i> ' : (info.isCompleted ? '<i class="fa-solid fa-circle-check text-success-sm"></i> ' : '')}
                        ${highlightQuery(escapeHtml(c.title || '무제 캠페인'), currentSearchQuery)}
                      </a>
                      <span class="compact-sub-desc">${highlightQuery(escapeHtml(info.descText), currentSearchQuery)}</span>
                    </div>
                  </td>
                  <td class="col-quota">
                    <span class="compact-quota-text">${escapeHtml(info.quotaSummaryText)}</span>
                    ${info.isRunning && progTot > 0 ? `<div class="compact-live-prog-text">실시간 진행: ${progCur}/${progTot}건 (${progPct}%)</div>` : ''}
                  </td>
                  <td class="col-status">
                    <div class="flex-center-gap-6">
                      ${info.isRunning
                        ? `<span class="badge-status running"><span class="status-dot-sm running-pulse"></span> ${escapeHtml(info.statusText)}</span>`
                        : `${info.isTodayDone ? '<span class="badge-completed-today"><i class="fa-solid fa-wand-magic-sparkles"></i> 오늘 완료</span>' : ''}
                           <span class="badge-status ${info.statusClass}">${info.isCompleted ? '<i class="fa-solid fa-circle-check"></i> ' : ''}${info.statusText}</span>`}
                    </div>
                  </td>
                  <td class="col-date font-mono">${info.dateStr}</td>
                  <td class="col-actions">
                    <div class="compact-action-group">
                      <a href="${entryHref}" class="btn-compact-open ${info.isRunning ? 'is-running' : (info.isCompleted ? 'is-completed' : '')}">
                        ${info.isRunning ? '<i class="fa-solid fa-satellite-dish"></i> 모니터링' : (info.isCompleted ? '<i class="fa-solid fa-clipboard-check"></i> 열람' : (isDisabilitySemiAuto ? '<i class="fa-solid fa-arrow-right"></i> 반자동' : '<i class="fa-solid fa-arrow-right"></i> 작업실'))}
                      </a>
                      ${isKbpi ? `<a href="kbpi-report.html" class="btn-compact-open" title="K-BPI 제출 응답 요약 리포트"><i class="fa-solid fa-chart-column"></i> 응답확인</a>` : ''}
                      ${isMetrixDisability ? `<a href="disability-semi-auto.html" class="btn-compact-open" title="브라우저 수동/반자동(Tampermonkey) 보조 화면"><i class="fa-solid fa-hand-pointer"></i> 반자동</a>` : ''}
                      ${showMoveToVaultBtn ? `
                        <button type="button" class="btn-compact-open btn-move-to-vault" data-id="${escapeHtml(c.id)}" data-title="${escapeHtml(c.title || '')}" data-done="${info.doneItemCount}" data-total="${info.dbCount}" data-already-completed="${info.isCompleted ? '1' : '0'}" title="이 설문을 완료 처리하고 하단 [완료된 설문 보관함]으로 즉시 이동합니다">
                          <i class="fa-solid fa-box-archive"></i> 보관함 이동
                        </button>
                      ` : ''}
                      ${showRestoreBtn ? `
                        <button type="button" class="btn-compact-open btn-restore-from-vault" data-id="${escapeHtml(c.id)}" data-title="${escapeHtml(c.title || '')}" title="완료 보관함에서 다시 진행·대기 설문 목록으로 꺼냅니다">
                          <i class="fa-solid fa-rotate-left"></i> 진행 복원
                        </button>
                      ` : ''}
                      ${info.isRunning ? `
                        <button type="button" class="btn-stop-inline btn-stop-campaign" data-id="${escapeHtml(c.id)}" data-title="${escapeHtml(c.title || '')}" title="이 캠페인 배치 중지">
                          <i class="fa-solid fa-stop"></i> 중지
                        </button>
                      ` : ''}
                      <button type="button" class="btn-icon-circle btn-delete" data-id="${escapeHtml(c.id)}" data-title="${escapeHtml(c.title || '')}" data-count="${info.dbCount}" title="캠페인 삭제">
                        <i class="fa-solid fa-trash-can"></i>
                      </button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  async function stopCampaignById(campaignId, campaignTitle = '') {
    if (!campaignId) return;
    const label = campaignTitle ? `"${campaignTitle}"` : `ID: ${campaignId}`;
    const ok = await showConfirmModal({
      title: '설문 자동 배치 중지 확인',
      message: `${label} 캠페인의 자동 배치를 중지하시겠습니까?\n(동시 가동 중인 다른 캠페인 배치는 중단 없이 계속 진행됩니다.)`,
      confirmText: '배치 중지',
      danger: true
    });
    if (!ok) return;

    try {
      await fetch('/api/survey/stop', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campaignId })
      });
      showToast(`${label} 배치 중지 요청이 전송되었습니다.`, 'info');
      await loadCampaigns();
    } catch (err) {
      showToast('배치 중지 요청 실패: ' + err.message, 'error');
    }
  }

  async function toggleCampaignCompletionVault(campaignId, {
    moveToArchive = true,
    title = '',
    doneCount = 0,
    totalCount = 0,
    alreadyCompleted = false
  } = {}) {
    if (!campaignId) return;
    const label = title ? `"${title}"` : `ID: ${campaignId}`;

    if (moveToArchive) {
      const ok = await showConfirmModal({
        title: alreadyCompleted ? '📦 완료된 설문 보관함으로 즉시 이동' : '📦 완료된 설문 보관함으로 이동 (수동 마감)',
        message: alreadyCompleted
          ? `${label} 캠페인을 상단 당일 완료 목록에서 하단 [완료된 설문 보관함]으로 즉시 이동하시겠습니까?\n(언제든 [진행 복원] 버튼으로 다시 꺼낼 수 있습니다.)`
          : `${label} 캠페인${totalCount > 0 ? ` (현재 완료 ${doneCount}/${totalCount}건)` : ''}을 마감 처리하여 하단 [완료된 설문 보관함]으로 이동하시겠습니까?\n\n• 잔여 미진행 쿼터가 있어도 서버 재기동 시 다시 진행 목록으로 올라오지 않습니다.\n• 기존 설문 응답 데이터는 100% 보존되며, 언제든 [진행 복원] 버튼으로 다시 꺼낼 수 있습니다.`,
        confirmText: '완료 보관함으로 이동',
        cancelText: '취소',
        danger: false
      });
      if (!ok) return;
    } else {
      const ok = await showConfirmModal({
        title: '🔄 진행·대기 설문 목록으로 복원',
        message: `${label} 캠페인을 [완료된 설문 보관함]에서 상단 진행중인 설문 목록으로 다시 꺼내시겠습니까?`,
        confirmText: '진행 목록으로 복원',
        cancelText: '취소',
        danger: false
      });
      if (!ok) return;
    }

    try {
      const res = await fetch(`/api/campaigns/${encodeURIComponent(campaignId)}/completion-archive`, {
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
          ? `${label} 캠페인을 하단 [완료된 설문 보관함]으로 이동했습니다.`
          : `${label} 캠페인을 상단 진행·대기 설문 목록으로 복원했습니다.`,
        'success'
      );
      await loadCampaigns();
    } catch (err) {
      showToast('보관함 이동 처리 실패: ' + err.message, 'error');
    }
  }

  function bindCampaignDeleteButtons(rootEl) {
    if (!rootEl) return;
    rootEl.querySelectorAll('.btn-pin-campaign').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const id = btn.getAttribute('data-id');
        const pinned = toggleCampaignPin(id);
        showToast(pinned ? '⭐ 캠페인을 목록 상단에 고정했습니다.' : '상단 고정을 해제했습니다.', 'info');
        applyFiltersAndRender();
      });
    });
    rootEl.querySelectorAll('.btn-move-to-vault').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const id = btn.getAttribute('data-id');
        const title = btn.getAttribute('data-title') || id;
        const doneCount = Number(btn.getAttribute('data-done') || 0);
        const totalCount = Number(btn.getAttribute('data-total') || 0);
        const alreadyCompleted = btn.getAttribute('data-already-completed') === '1';
        await toggleCampaignCompletionVault(id, {
          moveToArchive: true,
          title,
          doneCount,
          totalCount,
          alreadyCompleted
        });
      });
    });
    rootEl.querySelectorAll('.btn-restore-from-vault').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.preventDefault();
        e.stopPropagation();
        const id = btn.getAttribute('data-id');
        const title = btn.getAttribute('data-title') || id;
        await toggleCampaignCompletionVault(id, {
          moveToArchive: false,
          title
        });
      });
    });
    rootEl.querySelectorAll('.btn-delete').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-id');
        const title = btn.getAttribute('data-title') || id;
        const count = Number(btn.getAttribute('data-count') || 0);
        const ok = await showConfirmModal({
          title: '⚠️ 설문 캠페인 아카이브 보관 및 삭제',
          message: `"${title}" 캠페인${count > 0 ? ` (장착 쿼터 ${count}건)` : ''}을 정리하시겠습니까?\n진행 요약과 기준점 가이드는 [설문 아카이브]에 자동 보관되며, 시드 캠페인도 서버 재기동 시 다시 생성되지 않습니다.`,
          confirmText: '요약 보관 후 삭제',
          cancelText: '취소',
          danger: true
        });
        if (!ok) return;
        const res = await fetch(`/api/campaigns/${encodeURIComponent(id)}`, { method: 'DELETE' });
        if (!res.ok) {
          const errData = await res.json().catch(() => ({}));
          showToast(errData.error || '캠페인 삭제에 실패했습니다.', 'error');
          return;
        }
        showToast(`"${title}" 요약이 아카이브에 보관된 후 삭제되었습니다.`, 'success');
        loadCampaigns();
      });
    });
    rootEl.querySelectorAll('.btn-stop-campaign').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const id = btn.getAttribute('data-id');
        const title = btn.getAttribute('data-title') || '';
        await stopCampaignById(id, title);
      });
    });
  }

  // 상단 실시간 자동 배치 가동 현황 배너 및 '배치 가동중' 칩 카운트 동기화
  function renderLiveRunningBannerAndChip() {
    const runningCampaigns = allCampaigns.filter(c => isCampaignLiveRunning(c));
    const activeCount = runningCampaigns.length;
    const maxSlots = liveRunningState.maxConcurrency || 2;

    if (badgeStatusRunning) {
      badgeStatusRunning.textContent = String(activeCount);
      badgeStatusRunning.classList.toggle('is-active', activeCount > 0);
    }
    if (chipStatusRunning) {
      chipStatusRunning.classList.toggle('has-running', activeCount > 0);
    }

    if (!liveRunningBanner) return;
    if (activeCount === 0) {
      liveRunningBanner.classList.add('d-none');
      liveRunningBanner.innerHTML = '';
      return;
    }

    liveRunningBanner.classList.remove('d-none');
    const isFilteringRunning = (currentStatus === 'running');
    liveRunningBanner.innerHTML = `
      <div class="live-running-banner-header">
        <div class="live-running-banner-title-group">
          <span class="live-running-pill">
            <span class="status-dot-sm running-pulse"></span>
            LIVE 자동 배치 가동 중 (${activeCount}/${maxSlots} 슬롯)
          </span>
          <span class="live-running-subtext">
            현재 서버에서 자동 설문 배치가 실시간 실행 중입니다. 최대 ${maxSlots}개 캠페인을 동시에 병렬 가동할 수 있습니다.
          </span>
        </div>
        <div class="live-running-banner-actions">
          <button type="button" class="btn-banner-filter-running ${isFilteringRunning ? 'is-active' : ''}" id="btn-banner-toggle-running">
            <i class="fa-solid ${isFilteringRunning ? 'fa-rotate-left' : 'fa-filter'}"></i>
            <span>${isFilteringRunning ? '전체 캠페인 보기' : `가동중 캠페인만 모아보기 (${activeCount}건)`}</span>
          </button>
        </div>
      </div>
      <div class="live-running-slots-grid">
        ${runningCampaigns.map((c, idx) => {
          const info = buildCampaignDisplayInfo(c);
          const progCur = Number(info.liveTask?.progress?.current || 0);
          const progTot = Number(info.liveTask?.progress?.total || 0);
          const progPct = progTot > 0
            ? Math.min(100, Math.round((progCur / progTot) * 100))
            : Number(info.liveTask?.progress?.percent || 0);
          const slotNum = info.liveTask?.slotNumber || (idx + 1);
          return `
            <div class="live-running-slot-card">
              <div class="live-slot-card-top">
                <div class="live-slot-meta">
                  <span class="live-slot-badge">슬롯 ${slotNum}/${maxSlots}</span>
                  <span class="badge-category ${info.catMeta.class}"><i class="fa-solid ${info.catMeta.icon}"></i> ${info.catMeta.label}</span>
                </div>
                <div class="live-slot-btns">
                  <a href="survey-detail.html?id=${encodeURIComponent(c.id)}" class="btn-slot-open">
                    <i class="fa-solid fa-satellite-dish"></i> 작업실 이동
                  </a>
                  <button type="button" class="btn-slot-stop btn-stop-campaign" data-id="${escapeHtml(c.id)}" data-title="${escapeHtml(c.title || '')}">
                    <i class="fa-solid fa-stop"></i> 중지
                  </button>
                </div>
              </div>
              <a href="survey-detail.html?id=${encodeURIComponent(c.id)}" class="live-slot-title">${escapeHtml(c.title || c.id)}</a>
              <div class="live-slot-progress-row">
                <div class="live-progress-track">
                  <div class="live-progress-fill" style="width: ${Math.max(6, progPct)}%;"></div>
                </div>
                <span class="live-slot-progress-text">${progTot > 0 ? `${progCur}/${progTot}건 (${progPct}%)` : '실행 중'}</span>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    document.getElementById('btn-banner-toggle-running')?.addEventListener('click', () => {
      const nextStatus = (currentStatus === 'running') ? 'all' : 'running';
      currentStatus = nextStatus;
      statusChips.forEach(c => {
        c.classList.toggle('active', c.getAttribute('data-status') === nextStatus);
      });
      mainVisibleLimit = PAGE_SIZE;
      applyFiltersAndRender();
    });

    bindCampaignDeleteButtons(liveRunningBanner);
  }

  // 필터 적용 및 상단(진행+오늘완료) / 하단(이전완료 보관함) 분리 렌더링
  function applyFiltersAndRender() {
    saveDashboardViewState();
    renderLiveRunningBannerAndChip();

    const baseFiltered = sortCampaignList(getBaseFilteredCampaigns());

    let mainItems = [];
    let archiveItems = [];

    if (currentStatus === 'running') {
      mainItems = baseFiltered.filter(c => isCampaignLiveRunning(c));
      archiveItems = [];
    } else if (currentStatus === 'active') {
      mainItems = baseFiltered.filter(c => c.status !== 'completed');
      archiveItems = [];
    } else if (currentStatus === 'completed') {
      mainItems = baseFiltered.filter(c => c.status === 'completed');
      archiveItems = [];
    } else {
      mainItems = baseFiltered.filter(c => c.status !== 'completed' || isCampaignCompletedToday(c));
      archiveItems = baseFiltered.filter(c => c.status === 'completed' && !isCampaignCompletedToday(c));
    }

    const effectiveMatchedCount = (currentStatus === 'running')
      ? mainItems.length
      : baseFiltered.length;
    renderCampaignMainAndArchive(mainItems, archiveItems, effectiveMatchedCount);

    // 필터 활성화 상태 안내 스트립 동기화 (XSS escape 보장)
    const isFiltered = (currentCategory !== 'all' || currentAgency !== 'all' || currentStatus !== 'all' || !!currentSearchQuery);
    if (filterStatusInfoBar) {
      if (isFiltered) {
        filterStatusInfoBar.classList.remove('d-none');
        const filterDesc = [];
        if (currentCategory !== 'all') {
          const catMeta = getCategoryMeta(currentCategory);
          filterDesc.push(`카테고리: ${escapeHtml(catMeta.label)}`);
        }
        if (currentAgency !== 'all') {
          const agencyLabel = SURVEY_AGENCY_OPTIONS.find(a => a.value === currentAgency)?.label || currentAgency;
          filterDesc.push(`수행기관: ${escapeHtml(agencyLabel)}`);
        }
        if (currentStatus === 'running') filterDesc.push('상태: 배치 가동중만');
        else if (currentStatus === 'completed') filterDesc.push('상태: 완료만');
        else if (currentStatus === 'active') filterDesc.push('상태: 진행·대기만');
        if (currentSearchQuery) filterDesc.push(`검색어: "${escapeHtml(currentSearchQuery)}"`);

        const totalShown = mainItems.length + archiveItems.length;
        if (filterInfoLabel) {
          filterInfoLabel.innerHTML = `필터 적용 결과: <strong>${totalShown}건</strong> (상단 ${mainItems.length}건${archiveItems.length > 0 ? ` + 보관함 ${archiveItems.length}건` : ''}) &nbsp;•&nbsp; <span class="text-dim">[${filterDesc.join(', ')}]</span>`;
        }
      } else {
        filterStatusInfoBar.classList.add('d-none');
      }
    }
  }

  function renderCampaignMainAndArchive(mainItems, archiveItems, totalMatchedCount) {
    if (!campaignContainer) return;

    if (allCampaigns.length === 0) {
      campaignContainer.className = 'campaign-grid';
      campaignContainer.innerHTML = `
        <div class="empty-state empty-state-card">
          <i class="fa-solid fa-folder-open empty-state-icon"></i>
          <p class="empty-state-text">등록된 설문조사 캠페인이 없습니다.</p>
          <button class="btn-pill btn-pill-primary mt-14" onclick="document.getElementById('btn-open-new-modal').click()">
            <i class="fa-solid fa-plus"></i> 첫 번째 설문 캠페인 만들기
          </button>
        </div>
      `;
      if (campaignArchiveSection) campaignArchiveSection.classList.add('d-none');
      return;
    }

    if (totalMatchedCount === 0) {
      campaignContainer.className = 'campaign-grid';
      const emptyMsg = (currentStatus === 'running')
        ? '현재 실시간으로 자동 배치가 가동 중인 설문 캠페인이 없습니다. (최대 2개 캠페인 동시 배치 지원)'
        : '선택하신 조건(카테고리/상태/검색어)에 일치하는 캠페인이 없습니다.';
      campaignContainer.innerHTML = `
        <div class="empty-state empty-state-card">
          <i class="fa-solid ${currentStatus === 'running' ? 'fa-satellite-dish' : 'fa-filter-circle-xmark'} empty-state-icon"></i>
          <p class="empty-state-text">${emptyMsg}</p>
          <button class="btn-pill btn-pill-secondary mt-14" id="btn-empty-reset-filters">
            <i class="fa-solid fa-rotate-left"></i> 전체 목록으로 돌아가기
          </button>
        </div>
      `;
      const btnEmptyReset = document.getElementById('btn-empty-reset-filters');
      if (btnEmptyReset) btnEmptyReset.addEventListener('click', resetAllFilters);
      if (campaignArchiveSection) campaignArchiveSection.classList.add('d-none');
      return;
    }

    // 1. 상단 메인 목록 렌더링
    if (mainItems.length === 0 && archiveItems.length > 0) {
      campaignContainer.className = 'campaign-grid';
      campaignContainer.innerHTML = `
        <div class="empty-state empty-state-card empty-state-compact">
          <i class="fa-solid fa-circle-check text-success empty-state-icon-sm"></i>
          <p class="empty-state-text">현재 진행·대기 중이거나 오늘 완료된 캠페인이 없습니다. (이전 완료 <strong>${archiveItems.length}건</strong>은 아래 보관함에 정리되어 있습니다)</p>
        </div>
      `;
    } else {
      const slicedMain = mainItems.slice(0, mainVisibleLimit);
      const remainingMain = mainItems.length - slicedMain.length;

      if (currentViewMode === 'list') {
        campaignContainer.className = 'campaign-list-mode-container';
        campaignContainer.innerHTML = renderCampaignTableHtml(slicedMain);
      } else {
        campaignContainer.className = 'campaign-grid';
        campaignContainer.innerHTML = renderCampaignCardsHtml(slicedMain);
      }

      if (remainingMain > 0) {
        const loadMoreWrap = document.createElement('div');
        loadMoreWrap.className = 'load-more-bar';
        loadMoreWrap.innerHTML = `
          <button type="button" class="btn-load-more" id="btn-main-load-more">
            <i class="fa-solid fa-angles-down"></i> 캠페인 더보기 (+${Math.min(PAGE_SIZE, remainingMain)}건 / 남은 ${remainingMain}건)
          </button>
          <button type="button" class="btn-load-all" id="btn-main-load-all">
            전체 펼치기 (${mainItems.length}건)
          </button>
        `;
        campaignContainer.appendChild(loadMoreWrap);
        document.getElementById('btn-main-load-more')?.addEventListener('click', () => {
          mainVisibleLimit += PAGE_SIZE;
          applyFiltersAndRender();
        });
        document.getElementById('btn-main-load-all')?.addEventListener('click', () => {
          mainVisibleLimit = mainItems.length + 100;
          applyFiltersAndRender();
        });
      }

      bindCampaignDeleteButtons(campaignContainer);
    }

    // 2. 하단 완료 보관함 (당일 이전 완료 건) 아코디언 렌더링
    if (!campaignArchiveSection) return;
    if (archiveItems.length === 0) {
      campaignArchiveSection.classList.add('d-none');
      campaignArchiveSection.innerHTML = '';
      return;
    }

    campaignArchiveSection.classList.remove('d-none');
    const slicedArchive = archiveItems.slice(0, archiveVisibleLimit);
    const remainingArchive = archiveItems.length - slicedArchive.length;

    campaignArchiveSection.innerHTML = `
      <div class="completed-archive-card ${archiveExpanded ? 'is-expanded' : ''}">
        <button type="button" class="completed-archive-header" id="btn-toggle-campaign-archive">
          <div class="archive-header-left">
            <span class="archive-folder-icon"><i class="fa-solid ${archiveExpanded ? 'fa-folder-open' : 'fa-box-archive'}"></i></span>
            <div class="archive-title-group">
              <strong class="archive-title">완료된 설문 보관함 <span class="archive-count-pill">${archiveItems.length}건</span></strong>
              <span class="archive-subtitle">수동으로 [보관함 이동]한 캠페인과 어제 이전에 마감된 설문 캠페인이 이곳에 정리됩니다. (언제든 [진행 복원] 가능)</span>
            </div>
          </div>
          <span class="archive-toggle-action">
            <span>${archiveExpanded ? '보관함 접기' : '목록 펼쳐보기'}</span>
            <i class="fa-solid fa-chevron-${archiveExpanded ? 'up' : 'down'}"></i>
          </span>
        </button>
        ${archiveExpanded ? `
          <div class="completed-archive-body">
            <div class="completed-archive-toolbar">
              <div class="completed-archive-toolbar-desc">
                <i class="fa-solid fa-book-bookmark text-primary-color"></i>
                오래된 완료 캠페인 <strong>${archiveItems.length}건</strong>의 진행 통계·구분자·기준점 가이드를 <strong>[설문 아카이브]</strong>에 요약 보관하고 무거운 원본 데이터를 일괄 정리할 수 있습니다.
              </div>
              <button type="button" class="btn-pill btn-pill-secondary" id="btn-bulk-archive-completed">
                <i class="fa-solid fa-broom"></i> 보관함 완료 캠페인 일괄 아카이브 정리 (${archiveItems.length}건)
              </button>
            </div>
            <div class="${currentViewMode === 'list' ? 'campaign-list-mode-container' : 'campaign-grid'}" id="campaign-archive-list-inner">
              ${currentViewMode === 'list' ? renderCampaignTableHtml(slicedArchive) : renderCampaignCardsHtml(slicedArchive)}
            </div>
            ${remainingArchive > 0 ? `
              <div class="load-more-bar mt-20">
                <button type="button" class="btn-load-more" id="btn-archive-load-more">
                  <i class="fa-solid fa-angles-down"></i> 이전 완료 캠페인 더보기 (+${Math.min(PAGE_SIZE, remainingArchive)}건 / 남은 ${remainingArchive}건)
                </button>
                <button type="button" class="btn-load-all" id="btn-archive-load-all">
                  보관함 전체 펼치기 (${archiveItems.length}건)
                </button>
              </div>
            ` : ''}
          </div>
        ` : ''}
      </div>
    `;

    document.getElementById('btn-toggle-campaign-archive')?.addEventListener('click', () => {
      archiveExpanded = !archiveExpanded;
      applyFiltersAndRender();
    });
    document.getElementById('btn-bulk-archive-completed')?.addEventListener('click', () => {
      promptBulkArchiveCompleted(archiveItems);
    });
    document.getElementById('btn-archive-load-more')?.addEventListener('click', () => {
      archiveVisibleLimit += PAGE_SIZE;
      applyFiltersAndRender();
    });
    document.getElementById('btn-archive-load-all')?.addEventListener('click', () => {
      archiveVisibleLimit = archiveItems.length + 100;
      applyFiltersAndRender();
    });

    const archiveInner = document.getElementById('campaign-archive-list-inner');
    if (archiveInner) bindCampaignDeleteButtons(archiveInner);
  }

  // 모달 탭 스위칭 (B2B/B2C)
  const modalTabB2b = document.getElementById('modal-tab-b2b');
  const modalTabB2c = document.getElementById('modal-tab-b2c');
  const modalQuotaRadios = document.querySelectorAll('input[name="new-quota-type"]');

  modalQuotaRadios.forEach(radio => {
    radio.addEventListener('change', (e) => {
      if (e.target.value === 'b2b') {
        modalTabB2b?.classList.add('active');
        modalTabB2c?.classList.remove('active');
      } else {
        modalTabB2c?.classList.add('active');
        modalTabB2b?.classList.remove('active');
      }
    });
  });

  const modalTabSurveyStore = document.getElementById('modal-tab-survey-store');
  const modalTabSurveyAssoc = document.getElementById('modal-tab-survey-assoc');
  const modalSurveyRadios = document.querySelectorAll('input[name="new-survey-type"]');

  if (modalSurveyRadios) {
    modalSurveyRadios.forEach(radio => {
      radio.addEventListener('change', (e) => {
        if (e.target.value === 'kstat_assoc') {
          modalTabSurveyAssoc?.classList.add('active');
          modalTabSurveyStore?.classList.remove('active');
        } else {
          modalTabSurveyStore?.classList.add('active');
          modalTabSurveyAssoc?.classList.remove('active');
        }
      });
    });
  }

  btnOpenModal?.addEventListener('click', () => { modal.classList.add('is-open'); });
  btnCloseModal?.addEventListener('click', () => { modal.classList.remove('is-open'); });
  btnCancelModal?.addEventListener('click', () => { modal.classList.remove('is-open'); });

  function applyServerRunningStatus(statusData) {
    if (!statusData || typeof statusData !== 'object') return;
    const runningTasks = Array.isArray(statusData.runningTasks) ? statusData.runningTasks : [];
    const runningIds = Array.isArray(statusData.runningCampaignIds)
      ? statusData.runningCampaignIds
      : runningTasks.map(t => t.campaignId).filter(Boolean);
    const maxConcurrency = Number(statusData.maxConcurrency || 2);

    liveRunningState = {
      activeCount: runningIds.length,
      maxConcurrency,
      runningCampaignIds: runningIds,
      runningTasks
    };

    allCampaigns.forEach(c => {
      const idx = runningTasks.findIndex(t => t && t.campaignId === c.id);
      if (idx >= 0) {
        c.status = 'running';
        c.liveTask = {
          ...runningTasks[idx],
          slotNumber: idx + 1,
          maxConcurrency
        };
      } else {
        c.liveTask = null;
        if (c.status === 'running') {
          c.status = 'ready';
        }
      }
    });
  }

  async function loadCampaigns() {
    try {
      const [res, statusRes] = await Promise.all([
        fetch('/api/campaigns'),
        fetch('/api/survey/status').catch(() => null)
      ]);
      const campaigns = await res.json();
      allCampaigns = Array.isArray(campaigns) ? campaigns : [];
      if (statusRes && statusRes.ok) {
        const statusData = await statusRes.json().catch(() => null);
        if (statusData) applyServerRunningStatus(statusData);
      }
      updateCampaignStats(allCampaigns);
      updateCategoryCounts();
      applyFiltersAndRender();
    } catch (err) {
      if (campaignContainer) {
        campaignContainer.innerHTML = `<div class="empty-state"><p>캠페인 목록을 불러오지 못했습니다: ${escapeHtml(err.message)}</p></div>`;
      }
    }
  }

  async function syncRunningStatusOnly() {
    if (document.hidden) return;
    if (sectionCampaigns && sectionCampaigns.classList.contains('hidden')) return;
    try {
      const res = await fetch('/api/survey/status');
      if (!res.ok) return;
      const statusData = await res.json();
      const prevKey = JSON.stringify({
        ids: liveRunningState.runningCampaignIds,
        progs: (liveRunningState.runningTasks || []).map(t => `${t.campaignId}:${t.progress?.current}/${t.progress?.total}`)
      });
      applyServerRunningStatus(statusData);
      const nextKey = JSON.stringify({
        ids: liveRunningState.runningCampaignIds,
        progs: (liveRunningState.runningTasks || []).map(t => `${t.campaignId}:${t.progress?.current}/${t.progress?.total}`)
      });
      if (prevKey !== nextKey) {
        applyFiltersAndRender();
      }
    } catch (_) {
      // ignore transient network error
    }
  }

  // 실시간 SSE 이벤트(/api/logs) 및 5초 주기 상태 동기화로 목록 화면에서도 진행률 즉시 반영
  function initCampaignListLiveSync() {
    try {
      const es = new EventSource('/api/logs');
      es.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (!payload) return;
          if (payload.type === 'BATCH_PROGRESS' && payload.campaignId) {
            const c = allCampaigns.find(item => item.id === payload.campaignId);
            const cur = Number(payload.current || 0);
            const tot = Number(payload.total || 0);
            const pct = tot > 0 ? Math.min(100, Math.round((cur / tot) * 100)) : 0;
            if (!liveRunningState.runningCampaignIds.includes(payload.campaignId)) {
              liveRunningState.runningCampaignIds.push(payload.campaignId);
              liveRunningState.runningTasks.push({
                campaignId: payload.campaignId,
                title: c?.title || payload.campaignId,
                isRunning: true,
                progress: { current: cur, total: tot, percent: pct }
              });
              liveRunningState.activeCount = liveRunningState.runningCampaignIds.length;
            } else {
              const t = liveRunningState.runningTasks.find(x => x.campaignId === payload.campaignId);
              if (t) {
                t.progress = { current: cur, total: tot, percent: pct };
              }
            }
            if (c) {
              c.status = 'running';
              const idx = liveRunningState.runningTasks.findIndex(x => x.campaignId === c.id);
              c.liveTask = {
                ...(c.liveTask || {}),
                campaignId: c.id,
                isRunning: true,
                slotNumber: idx >= 0 ? idx + 1 : 1,
                maxConcurrency: liveRunningState.maxConcurrency || 2,
                progress: { current: cur, total: tot, percent: pct }
              };
            }
            applyFiltersAndRender();
          } else if (payload.type === 'BATCH_COMPLETED') {
            loadCampaigns();
          } else if (payload.type === 'QUOTA_UPDATED' && payload.campaignId) {
            const c = allCampaigns.find(item => item.id === payload.campaignId);
            if (c) {
              if (payload.quotaSummary) {
                c.quotaSummary = payload.quotaSummary;
              } else if (Array.isArray(payload.quotaDatabase)) {
                c.quotaDatabase = payload.quotaDatabase;
              }
              applyFiltersAndRender();
            }
          }
        } catch (_) {}
      };
    } catch (_) {}

    setInterval(syncRunningStatusOnly, 5000);
  }
  initCampaignListLiveSync();

  function updateCampaignStats(campaigns) {
    if (statTotal) statTotal.textContent = `${campaigns.length}건`;
    if (statB2b) statB2b.textContent = `${campaigns.filter(c => c.quotaType === 'b2b').length}건`;
    if (statB2c) statB2c.textContent = `${campaigns.filter(c => c.quotaType === 'b2c').length}건`;
    const completedAll = campaigns.filter(c => c.status === 'completed');
    const completedTodayCnt = completedAll.filter(c => isCampaignCompletedToday(c)).length;
    if (statCompleted) {
      statCompleted.textContent = completedTodayCnt > 0
        ? `${completedAll.length}건 (오늘 ${completedTodayCnt})`
        : `${completedAll.length}건`;
    }
  }

  // 통계 카드 클릭 시 빠른 필터링 연동
  if (statCompleted && typeof statCompleted.closest === 'function') {
    const card = statCompleted.closest('.metric-card');
    if (card) {
      card.style.cursor = 'pointer';
      card.title = '클릭하여 완료된 설문만 모아보기';
      card.addEventListener('click', () => {
        statusChips.forEach(c => {
          c.classList.toggle('active', c.getAttribute('data-status') === 'completed');
        });
        currentStatus = 'completed';
        mainVisibleLimit = PAGE_SIZE;
        applyFiltersAndRender();
      });
    }
  }
  if (statTotal && typeof statTotal.closest === 'function') {
    const card = statTotal.closest('.metric-card');
    if (card) {
      card.style.cursor = 'pointer';
      card.title = '클릭하여 기본 보기(진행+오늘완료)로 초기화';
      card.addEventListener('click', () => {
        resetAllFilters();
      });
    }
  }

  // 필터 탭, 상태 칩, 정렬, 뷰 토글 이벤트 바인딩
  filterCatPills.forEach(pill => {
    pill.addEventListener('click', () => {
      filterCatPills.forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      currentCategory = pill.getAttribute('data-category') || 'all';
      mainVisibleLimit = PAGE_SIZE;
      archiveVisibleLimit = PAGE_SIZE;
      applyFiltersAndRender();
    });
  });

  statusChips.forEach(chip => {
    chip.addEventListener('click', () => {
      statusChips.forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      currentStatus = chip.getAttribute('data-status') || 'all';
      mainVisibleLimit = PAGE_SIZE;
      applyFiltersAndRender();
    });
  });

  if (selectCampaignAgency) {
    selectCampaignAgency.addEventListener('change', () => {
      currentAgency = selectCampaignAgency.value || 'all';
      mainVisibleLimit = PAGE_SIZE;
      archiveVisibleLimit = PAGE_SIZE;
      applyFiltersAndRender();
    });
  }

  if (selectCampaignSort) {
    selectCampaignSort.addEventListener('change', () => {
      currentSort = selectCampaignSort.value || 'priority';
      applyFiltersAndRender();
    });
  }

  viewToggleBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      viewToggleBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentViewMode = btn.getAttribute('data-view') || 'grid';
      applyFiltersAndRender();
    });
  });

  function resetAllFilters() {
    currentCategory = 'all';
    currentAgency = 'all';
    currentStatus = 'all';
    currentSort = 'priority';
    currentSearchQuery = '';
    mainVisibleLimit = PAGE_SIZE;
    archiveVisibleLimit = PAGE_SIZE;
    if (inputSearch) inputSearch.value = '';
    if (selectCampaignAgency) selectCampaignAgency.value = 'all';
    if (selectCampaignSort) selectCampaignSort.value = 'priority';
    if (btnClearSearch) btnClearSearch.classList.add('d-none');
    if (autocompleteDropdown) autocompleteDropdown.classList.add('hidden');

    filterCatPills.forEach(p => {
      p.classList.toggle('active', p.getAttribute('data-category') === 'all');
    });
    statusChips.forEach(c => {
      c.classList.toggle('active', c.getAttribute('data-status') === 'all');
    });

    applyFiltersAndRender();
  }

  if (btnResetFilters) {
    btnResetFilters.addEventListener('click', resetAllFilters);
  }

  // 스마트 검색 & 자동완성 드롭다운
  function renderAutocomplete(query) {
    if (!autocompleteDropdown) return;
    if (!query || !query.trim()) {
      autocompleteDropdown.classList.add('hidden');
      autocompleteDropdown.innerHTML = '';
      return;
    }

    const q = query.trim().toLowerCase();
    const matches = allCampaigns.filter(c => {
      const cat = getCampaignCategory(c);
      const catMeta = getCategoryMeta(cat, c.surveyType);
      const title = String(c.title || '').toLowerCase();
      const desc = String(c.description || '').toLowerCase();
      return title.includes(q) || desc.includes(q) || catMeta.label.toLowerCase().includes(q);
    }).slice(0, 8);

    if (matches.length === 0) {
      autocompleteDropdown.innerHTML = `
        <div class="autocomplete-empty">
          <i class="fa-solid fa-magnifying-glass mb-8"></i>
          <div>"<strong>${escapeHtml(query)}</strong>" 에 일치하는 캠페인이 없습니다.</div>
        </div>
      `;
      autocompleteDropdown.classList.remove('hidden');
      return;
    }

    selectedAutocompleteIdx = -1;
    autocompleteDropdown.innerHTML = `
      <div class="autocomplete-list">
        ${matches.map((c, idx) => {
          const cat = getCampaignCategory(c);
          const catMeta = getCategoryMeta(cat, c.surveyType);
          const isComp = (c.status === 'completed');
          const dbCount = getCampaignTotalQuotaCount(c);
          return `
            <div class="autocomplete-item" data-id="${escapeHtml(c.id)}" data-idx="${idx}">
              <div class="autocomplete-item-left">
                <span class="badge-category ${catMeta.class}"><i class="fa-solid ${catMeta.icon}"></i> ${catMeta.label}</span>
                <span class="autocomplete-item-title" title="${escapeHtml(c.title)}">${highlightQuery(escapeHtml(c.title), query)}</span>
              </div>
              <div class="autocomplete-item-right">
                <span class="font-caption text-dim font-mono">${dbCount}개</span>
                <span class="badge-status ${isComp ? 'completed' : (c.status === 'running' ? 'running' : 'ready')}">${isComp ? '완료' : (c.status === 'running' ? '진행' : '대기')}</span>
                <a href="survey-detail.html?id=${encodeURIComponent(c.id)}" class="text-primary-color font-bold font-caption ml-4" title="바로 열기"><i class="fa-solid fa-arrow-up-right-from-square"></i></a>
              </div>
            </div>
          `;
        }).join('')}
      </div>
      <div class="autocomplete-footer">
        <span><i class="fa-solid fa-bolt text-warning"></i> 상위 ${matches.length}건 표시 (클릭 시 선택)</span>
        <span><kbd>ESC</kbd> 닫기</span>
      </div>
    `;
    autocompleteDropdown.classList.remove('hidden');

    autocompleteDropdown.querySelectorAll('.autocomplete-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        const campId = item.getAttribute('data-id');
        const selectedCamp = allCampaigns.find(c => c.id === campId);
        if (selectedCamp) {
          inputSearch.value = selectedCamp.title;
          currentSearchQuery = selectedCamp.title;
          if (btnClearSearch) btnClearSearch.classList.remove('d-none');
          autocompleteDropdown.classList.add('hidden');
          applyFiltersAndRender();
        }
      });
    });
  }

  if (inputSearch) {
    inputSearch.addEventListener('input', () => {
      currentSearchQuery = inputSearch.value.trim();
      mainVisibleLimit = PAGE_SIZE;
      if (btnClearSearch) {
        btnClearSearch.classList.toggle('d-none', !currentSearchQuery);
      }
      applyFiltersAndRender();
      renderAutocomplete(currentSearchQuery);
    });

    inputSearch.addEventListener('keydown', (e) => {
      const items = autocompleteDropdown?.querySelectorAll('.autocomplete-item') || [];
      if (items.length > 0 && !autocompleteDropdown.classList.contains('hidden')) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          selectedAutocompleteIdx = Math.min(items.length - 1, selectedAutocompleteIdx + 1);
          items.forEach((it, i) => it.classList.toggle('is-selected', i === selectedAutocompleteIdx));
          items[selectedAutocompleteIdx]?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          selectedAutocompleteIdx = Math.max(0, selectedAutocompleteIdx - 1);
          items.forEach((it, i) => it.classList.toggle('is-selected', i === selectedAutocompleteIdx));
          items[selectedAutocompleteIdx]?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter') {
          if (selectedAutocompleteIdx >= 0 && items[selectedAutocompleteIdx]) {
            e.preventDefault();
            items[selectedAutocompleteIdx].click();
          }
        } else if (e.key === 'Escape') {
          autocompleteDropdown.classList.add('hidden');
        }
      }
    });

    inputSearch.addEventListener('focus', () => {
      if (inputSearch.value.trim()) {
        renderAutocomplete(inputSearch.value.trim());
      }
    });
  }

  if (btnClearSearch) {
    btnClearSearch.addEventListener('click', () => {
      inputSearch.value = '';
      currentSearchQuery = '';
      btnClearSearch.classList.add('d-none');
      if (autocompleteDropdown) autocompleteDropdown.classList.add('hidden');
      inputSearch.focus();
      applyFiltersAndRender();
    });
  }

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.campaign-search-box')) {
      if (autocompleteDropdown) autocompleteDropdown.classList.add('hidden');
      const qDropdown = document.getElementById('quota-autocomplete-dropdown');
      if (qDropdown) qDropdown.classList.add('hidden');
    }
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
      e.preventDefault();
      const isQuotaTabActive = sectionQuotas && !sectionQuotas.classList.contains('hidden');
      const isArchiveTabActive = sectionArchive && !sectionArchive.classList.contains('hidden');
      const targetInput = isArchiveTabActive
        ? document.getElementById('input-archive-search')
        : (isQuotaTabActive ? document.getElementById('input-quota-search') : inputSearch);
      if (targetInput && document.activeElement !== targetInput) {
        targetInput.focus();
        targetInput.select();
      }
    }
  });

  const quotaTypeRadios = document.querySelectorAll('input[name="new-quota-type"]');
  const surveyTypeGroup = document.getElementById('new-survey-type-group');
  const selectNewSurveyType = document.getElementById('select-new-survey-type');

  const syncSurveyTypeOptions = () => {
    const selectedQuotaType = document.querySelector('input[name="new-quota-type"]:checked')?.value || 'b2b';
    if (surveyTypeGroup) {
      surveyTypeGroup.style.display = '';
    }
    if (selectNewSurveyType) {
      const matchingEngines = Object.values(SURVEY_UI_REGISTRY).filter(
        spec => spec.quotaType === selectedQuotaType && !spec.archived
      );
      selectNewSurveyType.innerHTML = matchingEngines
        .map(spec => `<option value="${escapeHtml(spec.surveyType)}">${escapeHtml(spec.modalLabel)} [${escapeHtml(spec.agencyLabel)}]</option>`)
        .join('');
    }
  };
  quotaTypeRadios.forEach(r => r.addEventListener('change', syncSurveyTypeOptions));
  syncSurveyTypeOptions();

  formNew?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const title = document.getElementById('new-title').value.trim();
    const description = document.getElementById('new-desc').value.trim();
    const quotaType = document.querySelector('input[name="new-quota-type"]:checked')?.value || 'b2b';
    const surveyType = selectNewSurveyType?.value
      || document.querySelector('input[name="new-survey-type"]:checked')?.value
      || (quotaType === 'b2c' ? 'generic_b2c' : 'kstat_assoc');

    try {
      const res = await fetch('/api/campaigns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title, description, quotaType, surveyType })
      });
      const newCamp = await res.json();
      if (!res.ok) throw new Error(newCamp.error || '캠페인 생성 실패');
      window.location.href = `survey-detail.html?id=${encodeURIComponent(newCamp.id)}`;
    } catch (err) {
      showToast('캠페인 생성에 실패했습니다: ' + err.message, 'error');
    }
  });

  // ------------------------------------------------------------------------
  // 3. 조사 쿼터 보관함 (Quota Library) 통합 제어 (카테고리 / 당일완료 유지 & 보관함 / 뷰전환 / 정렬)
  // ------------------------------------------------------------------------
  const quotaContainer = document.getElementById('quota-list-container');
  const quotaArchiveSection = document.getElementById('quota-archive-section');
  const statTotalQuotas = document.getElementById('stat-total-quotas');
  const statTotalMerchants = document.getElementById('stat-total-quota-merchants');
  const statStratifiedQuotas = document.getElementById('stat-stratified-quotas');
  const statExcelSync = document.getElementById('stat-excel-sync-rate');

  const quotaFilterCatPills = document.querySelectorAll('.quota-filter-tab-pill');
  const badgeQuotaFilterAll = document.getElementById('badge-quota-filter-all');
  const badgeQuotaFilterTraditional = document.getElementById('badge-quota-filter-traditional');
  const badgeQuotaFilterAssoc = document.getElementById('badge-quota-filter-assoc');
  const badgeQuotaFilterSmallbiz = document.getElementById('badge-quota-filter-smallbiz');
  const badgeQuotaFilterSpecial = document.getElementById('badge-quota-filter-special');

  const quotaStatusChips = document.querySelectorAll('.quota-status-chip');
  const quotaModeChips = document.querySelectorAll('.quota-mode-chip');
  const selectQuotaSort = document.getElementById('select-quota-sort');
  const quotaViewToggleBtns = document.querySelectorAll('.quota-view-toggle-btn');
  const inputQuotaSearch = document.getElementById('input-quota-search');
  const btnClearQuotaSearch = document.getElementById('btn-clear-quota-search');
  const quotaAutocompleteDropdown = document.getElementById('quota-autocomplete-dropdown');
  const quotaFilterStatusInfoBar = document.getElementById('quota-filter-status-info-bar');
  const quotaFilterInfoLabel = document.getElementById('quota-filter-info-label');
  const btnResetQuotaFilters = document.getElementById('btn-reset-quota-filters');

  let allQuotas = [];
  let currentQuotaCategory = 'all';   // 'all' | 'traditional' | 'assoc' | 'smallbiz' | 'special'
  let currentQuotaStatus = 'all';     // 'all' (작업대상+오늘완료 상단 / 이전완료 보관함) | 'active' | 'completed'
  let currentQuotaMode = 'all';       // 'all' | 'stratified' | 'simple'
  let currentQuotaSort = 'priority';  // 'priority' | 'newest' | 'name' | 'count'
  let currentQuotaViewMode = 'grid';  // 'grid' | 'list'
  let currentQuotaSearchQuery = '';
  let selectedQuotaAutocompleteIdx = -1;

  let quotaMainVisibleLimit = PAGE_SIZE;
  let quotaArchiveExpanded = false;
  let quotaArchiveVisibleLimit = PAGE_SIZE;

  function getQuotaCategory(q) {
    const sType = String(q.surveyType || '').toLowerCase().trim();
    const qType = String(q.type || '').toUpperCase().trim();
    const title = String(q.title || '').toLowerCase();
    const fileName = String(q.fileName || '').toLowerCase();
    const market = String(q.marketName || '').toLowerCase();

    if (
      ['hrc_energy', 'globalri_literacy', 'gallup_return_farm', 'gallup_agriwork', 'kona_youth', 'kmac_kbpi', 'relim_forestry', 'energy_transport_private', 'energy_transport_commercial', 'public_lang_vulnerable', 'metrix_disability', 'metrix_disability_semi_auto', 'digital_literacy_6699'].includes(sType) ||
      ['HRC_ENERGY_BUILDING', 'GLOBALRI_ADULT_LITERACY', 'GALLUP_RETURN_FARM', 'GALLUP_AGRIWORK_2025', 'KONA_YOUTH', 'KMAC_KBPI_2027', 'RELIM_FORESTRY_2025', 'ENERGY_TRANSPORT_PRIVATE_2026', 'ENERGY_TRANSPORT_COMMERCIAL_2026', 'PUBLIC_LANG_2026', 'METRIX_DISABILITY_2026', 'DIGITAL_LITERACY_6699'].includes(qType) ||
      fileName.includes('digital_literacy_6699') ||
      fileName.includes('public_lang') ||
      fileName.includes('disability') ||
      fileName.includes('hrc_energy') ||
      fileName.includes('globalri') ||
      fileName.includes('agriwork') ||
      fileName.includes('gallup') ||
      fileName.includes('kona') ||
      fileName.includes('kmac_kbpi') ||
      fileName.includes('relim_forestry') ||
      fileName.includes('energy_transport')
    ) {
      return 'special';
    }
    if (sType === 'metrix_panel' || sType === 'metrix_seoul_panel' || qType === 'METRIX_PANEL' || qType === 'METRIX_SEOUL_PANEL' || title.includes('메트릭스') || title.includes('서울시 소상공인') || fileName.includes('metrix')) {
      return 'smallbiz';
    }
    if (sType === 'kstat_assoc' || qType === 'KSTAT_ASSOC' || title.includes('상인회') || fileName.includes('assoc') || market.includes('상인회')) {
      return 'assoc';
    }
    return 'traditional';
  }

  function isQuotaStratified(q) {
    return Boolean(q.industryDistribution && Object.keys(q.industryDistribution).length >= 5);
  }

  // 쿼터 연동 캠페인 완료 여부 및 당일 완료 판별
  function getQuotaCompletionInfo(q) {
    let status = q.campaignStatus || null;
    let completedAt = q.campaignCompletedAt || null;
    let linkedId = q.linkedCampaignId || null;
    let manualArchived = Boolean(q.campaignManualArchived);

    if ((!status || !linkedId) && allCampaigns.length > 0) {
      const matchedCamps = allCampaigns.filter(c =>
        (q.linkedCampaignId && c.id === q.linkedCampaignId) ||
        c.quotaSourceFile === q.fileName ||
        c.quotaConfig?.quotaFileName === q.fileName
      );
      const matched =
        matchedCamps.find(c => c.status === 'running') ||
        matchedCamps.find(c => c.status === 'ready' || c.status === 'building') ||
        matchedCamps.find(c => c.status === 'completed') ||
        matchedCamps[0] ||
        null;
      if (matched) {
        linkedId = matched.id;
        status = matched.status;
        manualArchived = manualArchived || Boolean(matched.manualArchivedToVault);
        if (matched.status === 'completed') {
          completedAt = getCampaignCompletionTimestamp(matched);
        }
      }
    } else if (linkedId && allCampaigns.length > 0) {
      const liveMatch = allCampaigns.find(c => c.id === linkedId);
      if (liveMatch) {
        status = liveMatch.status;
        manualArchived = Boolean(liveMatch.manualArchivedToVault);
        if (liveMatch.status === 'completed') {
          completedAt = getCampaignCompletionTimestamp(liveMatch);
        }
      }
    }

    const isCompleted = (status === 'completed');
    const isTodayDone = isCompleted && !manualArchived && isCompletedOnToday(completedAt || q.updatedAt || q.createdAt);
    return { linkedId, status, isCompleted, isTodayDone, completedAt };
  }

  function sortQuotaList(list) {
    const arr = [...list];
    arr.sort((a, b) => {
      if (currentQuotaSort === 'name') {
        return String(a.title || '').localeCompare(String(b.title || ''), 'ko');
      }
      if (currentQuotaSort === 'count') {
        const cntA = Number(a.count || 0);
        const cntB = Number(b.count || 0);
        if (cntB !== cntA) return cntB - cntA;
      }
      if (currentQuotaSort === 'priority') {
        const infoA = getQuotaCompletionInfo(a);
        const infoB = getQuotaCompletionInfo(b);
        const rank = (info) => {
          if (info.status === 'running') return 1;
          if (!info.isCompleted) return 2;
          if (info.isTodayDone) return 3;
          return 4;
        };
        const rA = rank(infoA);
        const rB = rank(infoB);
        if (rA !== rB) return rA - rB;
      }
      const dateA = new Date(a.updatedAt || a.createdAt || 0).getTime();
      const dateB = new Date(b.updatedAt || b.createdAt || 0).getTime();
      return dateB - dateA;
    });
    return arr;
  }

  function getBaseFilteredQuotas() {
    return allQuotas.filter(q => {
      const cat = getQuotaCategory(q);
      if (currentQuotaCategory !== 'all' && cat !== currentQuotaCategory) {
        return false;
      }

      const stratified = isQuotaStratified(q);
      if (currentQuotaMode === 'stratified' && !stratified) return false;
      if (currentQuotaMode === 'simple' && stratified) return false;

      if (currentQuotaSearchQuery) {
        const kw = currentQuotaSearchQuery.toLowerCase();
        const title = String(q.title || '').toLowerCase();
        const marketName = String(q.marketName || '').toLowerCase();
        const fileName = String(q.fileName || '').toLowerCase();
        const keyword = String(q.keyword || '').toLowerCase();
        const countStr = `${q.count || 0}건 ${q.count || 0}개`;
        const catMeta = getCategoryMeta(cat, q.surveyType);
        const catName = catMeta.label.toLowerCase();
        const industries = Object.keys(q.industryDistribution || {}).join(' ').toLowerCase();

        const isMatch =
          title.includes(kw) ||
          marketName.includes(kw) ||
          fileName.includes(kw) ||
          keyword.includes(kw) ||
          countStr.includes(kw) ||
          catName.includes(kw) ||
          industries.includes(kw);

        if (!isMatch) return false;
      }

      return true;
    });
  }

  function updateQuotaCategoryCounts() {
    let countTraditional = 0;
    let countAssoc = 0;
    let countSmallbiz = 0;
    let countSpecial = 0;

    allQuotas.forEach(q => {
      const cat = getQuotaCategory(q);
      if (cat === 'traditional') countTraditional++;
      else if (cat === 'assoc') countAssoc++;
      else if (cat === 'smallbiz') countSmallbiz++;
      else if (cat === 'special') countSpecial++;
    });

    if (badgeQuotaFilterAll) badgeQuotaFilterAll.textContent = allQuotas.length;
    if (badgeQuotaFilterTraditional) badgeQuotaFilterTraditional.textContent = countTraditional;
    if (badgeQuotaFilterAssoc) badgeQuotaFilterAssoc.textContent = countAssoc;
    if (badgeQuotaFilterSmallbiz) badgeQuotaFilterSmallbiz.textContent = countSmallbiz;
    if (badgeQuotaFilterSpecial) badgeQuotaFilterSpecial.textContent = countSpecial;
  }

  function buildQuotaDisplayInfo(q) {
    const cat = getQuotaCategory(q);
    const sType = String(q.surveyType || '').toLowerCase();
    const isAssoc = (cat === 'assoc' || q.type === 'KSTAT_ASSOC' || sType === 'kstat_assoc' || String(q.fileName || '').startsWith('quota_assoc_'));
    const isHrcEnergy = (q.type === 'HRC_ENERGY_BUILDING' || sType === 'hrc_energy' || String(q.fileName || '').includes('hrc_energy'));
    const isGlobalri = (q.type === 'GLOBALRI_ADULT_LITERACY' || sType === 'globalri_literacy' || String(q.fileName || '').includes('globalri'));
    const isGallupAgriwork = (q.type === 'GALLUP_AGRIWORK_2025' || sType === 'gallup_agriwork' || String(q.fileName || '').includes('agriwork'));
    const isGallup = !isGallupAgriwork && (q.type === 'GALLUP_RETURN_FARM' || sType === 'gallup_return_farm' || String(q.fileName || '').includes('gallup'));
    const isKmacKbpi = (q.type === 'KMAC_KBPI_2027' || sType === 'kmac_kbpi' || String(q.fileName || '').includes('kmac_kbpi'));
    const isRelimForestry = (q.type === 'RELIM_FORESTRY_2025' || sType === 'relim_forestry' || String(q.fileName || '').includes('relim_forestry'));
    const isEnergyTransportCommercial = (q.type === 'ENERGY_TRANSPORT_COMMERCIAL_2026' || sType === 'energy_transport_commercial' || String(q.fileName || '').includes('energy_transport_commercial'));
    const isEnergyTransportPrivate = !isEnergyTransportCommercial && (q.type === 'ENERGY_TRANSPORT_PRIVATE_2026' || sType === 'energy_transport_private' || String(q.fileName || '').includes('energy_transport_private'));

    const catMeta = getCategoryMeta(cat, sType);
    const compInfo = getQuotaCompletionInfo(q);
    const dateStr = formatShortDate(compInfo.isCompleted ? (compInfo.completedAt || q.createdAt) : q.createdAt);
    const marketName = q.marketName || (isEnergyTransportCommercial ? '글로벌리서치 GIFT · 영업용 수송(택시·화물 23건)' : (isEnergyTransportPrivate ? '에너지총조사 수송(자가용 46건)' : (isGallupAgriwork ? '한국갤럽 농업고용인력 (양주·동두천)' : (isRelimForestry ? '산림·정원산업조사 선정·예비 표본' : (isKmacKbpi ? 'KMA Research CAPI 표본' : (isHrcEnergy ? '한국리서치 TAPI 건물표본' : (isGlobalri ? '글로벌리서치 성인문해 표본' : (isGallup ? '한국갤럽 귀농귀촌 표본' : (cat === 'smallbiz' ? '경기도 소상공인 패널' : (cat === 'assoc' ? '전통시장 상인회' : '일반 사업자'))))))))));
    const isStratified = isQuotaStratified(q);
    const isExcelUpload = (q.requestParams?.samplingMode === 'excel_upload' || String(q.title || '').includes('엑셀업로드'));

    const modeBadgeText = isAssoc
      ? 'Kstat 상인회 슬롯'
      : (isEnergyTransportCommercial
        ? 'GIFT S21756 택시12·화물11'
        : (isEnergyTransportPrivate
          ? 'SNUM 6470 서울·인천·경기 46건'
          : (isGallupAgriwork
            ? '갤럽 경영체+근로자 표본'
            : (isRelimForestry
              ? 'SP7 선정 197 + 예비 145'
            : (isKmacKbpi
              ? 'K-BPI 150명 표본'
              : (isHrcEnergy
                ? 'TAPI 건물 표본'
                : (isGlobalri
                  ? 'GIFT 가구원 표본'
                  : (isGallup
                    ? 'G-CAII 귀농 표본'
                    : (isStratified ? '9대 업종 층화' : (isExcelUpload ? '엑셀 업로드' : '단순 수집'))))))))));

    const iconMap = {
      '★선정(우선)': '⭐', '대체(예비)': '🔄', '조사완료': '✅', '조사완료(99)': '✅', '대기(진행대상)': '⏳', '대기(미진행)': '⏳',
      '전통시장': '🏪', '골목형상점가': '🏬', '상점가': '🏬', '상인회': '🏛️',
      '농산물': '🌾', '축산물': '🥩', '수산물': '🐟',
      '가공식품': '🍱', '의류신발': '👗', '가정용품': '🏠',
      '음식점업': '🍽️', '기타소매': '🛒', '근린상권': '💈', '기타': '📦'
    };

    let industryChipsHtml = '';
    let industryCompactSummary = '';
    if (q.industryDistribution) {
      const entries = Object.entries(q.industryDistribution);
      industryChipsHtml = `
        <div class="quota-industry-chips">
          ${entries.map(([ind, cnt]) => `
            <span class="quota-ind-badge">${iconMap[ind] || '🏢'} ${highlightQuery(escapeHtml(ind), currentQuotaSearchQuery)} ${cnt}</span>
          `).join('')}
        </div>
      `;
      industryCompactSummary = entries.slice(0, 4).map(([ind, cnt]) => `${ind} ${cnt}`).join(' · ') + (entries.length > 4 ? ` 외 ${entries.length - 4}종` : '');
    } else {
      industryChipsHtml = `
        <div class="quota-industry-chips">
          <span class="quota-ind-badge">단일 업종 / 키워드: ${highlightQuery(escapeHtml(q.keyword || '전체'), currentQuotaSearchQuery)}</span>
        </div>
      `;
      industryCompactSummary = `키워드: ${q.keyword || '전체'}`;
    }

    const countText = isHrcEnergy && q.selectedCount
      ? `선정 ${q.selectedCount}건 / 전체 ${q.count}건`
      : `${q.count || 0}건`;

    return {
      cat,
      catMeta,
      isAssoc,
      isHrcEnergy,
      compInfo,
      dateStr,
      marketName,
      isStratified,
      modeBadgeText,
      industryChipsHtml,
      industryCompactSummary,
      countText
    };
  }

  function renderQuotaCardsHtml(quotas) {
    return quotas.map(q => {
      const info = buildQuotaDisplayInfo(q);
      const cardClass = `campaign-card quota-card ${info.compInfo.isCompleted ? 'completed-card' : ''} ${info.compInfo.isTodayDone ? 'completed-today-card' : ''}`;

      return `
        <div class="${cardClass}" data-filename="${escapeHtml(q.fileName)}">
          <div>
            <div class="campaign-card-header">
              <div class="flex-center-gap-6 flex-wrap">
                <span class="badge-category ${info.catMeta.class}"><i class="fa-solid ${info.catMeta.icon}"></i> ${info.catMeta.label}</span>
                <span class="badge-quota-type b2b"><i class="fa-solid ${info.isHrcEnergy ? 'fa-building-circle-check' : (info.isAssoc ? 'fa-people-roof' : 'fa-shop')}"></i> ${highlightQuery(escapeHtml(info.marketName), currentQuotaSearchQuery)}</span>
              </div>
              <div class="flex-center-gap-6">
                ${info.compInfo.isTodayDone
                  ? '<span class="badge-completed-today"><i class="fa-solid fa-wand-magic-sparkles"></i> 오늘 완료</span>'
                  : (info.compInfo.isCompleted
                    ? '<span class="completed-stamp-badge"><i class="fa-solid fa-check-double"></i> 설문 완료</span>'
                    : '')}
                <span class="badge-status ${info.compInfo.isCompleted ? 'completed' : (info.isStratified || info.isHrcEnergy || info.isAssoc ? 'success' : 'ready')}">
                  ${info.modeBadgeText}
                </span>
              </div>
            </div>
            <h3 class="campaign-title">
              ${info.compInfo.isCompleted ? '<i class="fa-solid fa-circle-check text-success-sm"></i>' : ''}
              ${highlightQuery(escapeHtml(q.title), currentQuotaSearchQuery)}
            </h3>
            <div class="quota-chips-container mt-8 mb-12">
              ${info.industryChipsHtml}
            </div>
          </div>

          <div>
            <div class="campaign-meta-box">
              <div class="meta-item">
                <span>확보 표본수</span>
                <strong class="${info.compInfo.isCompleted ? 'completed-stat' : 'text-primary-color'}">${escapeHtml(info.countText)}</strong>
              </div>
              <div class="meta-item">
                <span>${info.compInfo.isCompleted ? '완료/생성일' : '생성 일자'}</span>
                <strong>${info.dateStr}</strong>
              </div>
            </div>

            <div class="campaign-card-footer quota-card-actions">
              <a href="quota-detail.html?file=${encodeURIComponent(q.fileName)}" class="btn-pill btn-pill-primary">
                <i class="fa-solid fa-pen-to-square"></i> ${info.isAssoc ? '항목 편집' : '상세·수정'}
              </a>
              ${q.excelFileName ? `
                <a href="/api/quota/download/${encodeURIComponent(q.excelFileName)}" class="btn-pill btn-pill-secondary btn-download-excel" title="Excel 파일 다운로드">
                  <i class="fa-solid fa-file-excel icon-excel-green"></i> 엑셀
                </a>
              ` : ''}
              ${info.compInfo.linkedId ? `
                <a href="survey-detail.html?id=${encodeURIComponent(info.compInfo.linkedId)}" class="btn-pill ${info.compInfo.isCompleted ? 'btn-pill-completed' : 'btn-pill-success'}" title="연동된 설문 작업실로 이동">
                  <i class="fa-solid ${info.compInfo.isCompleted ? 'fa-clipboard-check' : 'fa-play'}"></i> ${info.compInfo.isCompleted ? '작업실 열람' : '조사 실행'}
                </a>
              ` : `
                <button type="button" class="btn-pill btn-pill-success btn-create-camp-from-quota" data-filename="${escapeHtml(q.fileName)}" data-title="${escapeHtml(q.title)}" title="이 쿼터로 새 캠페인 생성">
                  <i class="fa-solid fa-play"></i> 캠페인 시작
                </button>
              `}
              <button type="button" class="btn-icon-circle btn-delete-quota" data-filename="${escapeHtml(q.fileName)}" title="쿼터 삭제">
                <i class="fa-solid fa-trash-can"></i>
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('');
  }

  function renderQuotaTableHtml(quotas) {
    return `
      <div class="compact-list-table-wrap">
        <table class="compact-list-table">
          <thead>
            <tr>
              <th class="col-cat">카테고리</th>
              <th class="col-title">조사 쿼터 제목 / 대상 시장</th>
              <th class="col-quota">표본 구성 요약</th>
              <th class="col-status">표본수 / 설문상태</th>
              <th class="col-date">일자</th>
              <th class="col-actions">관리</th>
            </tr>
          </thead>
          <tbody>
            ${quotas.map(q => {
              const info = buildQuotaDisplayInfo(q);
              return `
                <tr class="${info.compInfo.isCompleted ? 'row-completed' : ''} ${info.compInfo.isTodayDone ? 'row-completed-today' : ''}" data-filename="${escapeHtml(q.fileName)}">
                  <td class="col-cat">
                    <span class="badge-category ${info.catMeta.class}"><i class="fa-solid ${info.catMeta.icon}"></i> ${info.catMeta.label}</span>
                  </td>
                  <td class="col-title">
                    <div class="compact-title-wrap">
                      <a href="quota-detail.html?file=${encodeURIComponent(q.fileName)}" class="compact-main-title">
                        ${info.compInfo.isCompleted ? '<i class="fa-solid fa-circle-check text-success-sm"></i> ' : ''}
                        ${highlightQuery(escapeHtml(q.title), currentQuotaSearchQuery)}
                      </a>
                      <span class="compact-sub-desc">${highlightQuery(escapeHtml(info.marketName), currentQuotaSearchQuery)} · ${escapeHtml(info.modeBadgeText)}</span>
                    </div>
                  </td>
                  <td class="col-quota">
                    <span class="compact-quota-text">${escapeHtml(info.industryCompactSummary)}</span>
                  </td>
                  <td class="col-status">
                    <div class="flex-center-gap-6">
                      <strong>${escapeHtml(info.countText)}</strong>
                      ${info.compInfo.isTodayDone
                        ? '<span class="badge-completed-today">오늘 완료</span>'
                        : (info.compInfo.isCompleted
                          ? '<span class="badge-status completed">설문완료</span>'
                          : '<span class="badge-status ready">작업대상</span>')}
                    </div>
                  </td>
                  <td class="col-date font-mono">${info.dateStr}</td>
                  <td class="col-actions">
                    <div class="compact-action-group">
                      <a href="quota-detail.html?file=${encodeURIComponent(q.fileName)}" class="btn-compact-open">상세</a>
                      ${q.excelFileName ? `
                        <a href="/api/quota/download/${encodeURIComponent(q.excelFileName)}" class="btn-compact-open" title="Excel 다운로드"><i class="fa-solid fa-file-excel icon-excel-green"></i></a>
                      ` : ''}
                      ${info.compInfo.linkedId ? `
                        <a href="survey-detail.html?id=${encodeURIComponent(info.compInfo.linkedId)}" class="btn-compact-open ${info.compInfo.isCompleted ? 'is-completed' : ''}">
                          ${info.compInfo.isCompleted ? '열람' : '실행'}
                        </a>
                      ` : `
                        <button type="button" class="btn-compact-open btn-create-camp-from-quota" data-filename="${escapeHtml(q.fileName)}" data-title="${escapeHtml(q.title)}">시작</button>
                      `}
                      <button type="button" class="btn-icon-circle btn-delete-quota" data-filename="${escapeHtml(q.fileName)}" title="쿼터 삭제">
                        <i class="fa-solid fa-trash-can"></i>
                      </button>
                    </div>
                  </td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    `;
  }

  function bindQuotaActionButtons(rootEl) {
    if (!rootEl) return;

    rootEl.querySelectorAll('.btn-create-camp-from-quota').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const quotaFileName = btn.getAttribute('data-filename');
        const defaultTitle = btn.getAttribute('data-title') || '새로운 설문조사 캠페인';
        const campTitle = window.AutoSurveyUI?.showPromptModal
          ? await window.AutoSurveyUI.showPromptModal({
              title: '쿼터 기반 새 캠페인 생성',
              message: '생성할 새 설문조사 캠페인의 제목을 입력해 주세요.',
              defaultValue: defaultTitle,
              confirmText: '캠페인 생성 및 이동'
            })
          : prompt('새 캠페인의 제목을 입력해 주세요:', defaultTitle);
        if (!campTitle || !campTitle.trim()) return;

        try {
          btn.disabled = true;
          btn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
          const res = await fetch('/api/campaigns/create-from-quota', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              quotaFileName,
              title: campTitle.trim()
            })
          });
          const data = await res.json();
          if (!res.ok) throw new Error(data.error || '캠페인 생성 실패');
          window.location.href = `survey-detail.html?id=${data.campaign.id}`;
        } catch (err) {
          if (window.AutoSurveyUI?.showToast) {
            window.AutoSurveyUI.showToast('캠페인 생성 오류: ' + err.message, 'error');
          } else {
            alert('캠페인 생성 오류: ' + err.message);
          }
          btn.disabled = false;
          btn.innerHTML = '<i class="fa-solid fa-play"></i> 캠페인 시작';
        }
      });
    });

    rootEl.querySelectorAll('.btn-delete-quota').forEach(btn => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const fileName = btn.getAttribute('data-filename');
        const confirmed = window.AutoSurveyUI?.showConfirmModal
          ? await window.AutoSurveyUI.showConfirmModal({
              title: '조사 쿼터 영구 삭제',
              message: `정말로 이 쿼터("${fileName}")를 삭제하시겠습니까?\n보관된 JSON 및 Excel 파일이 영구 삭제됩니다.`,
              confirmText: '영구 삭제',
              danger: true
            })
          : confirm(`정말로 이 쿼터("${fileName}")를 삭제하시겠습니까?\n보관된 JSON 및 Excel 파일이 영구 삭제됩니다.`);
        if (confirmed) {
          try {
            const res = await fetch(`/api/quota/${encodeURIComponent(fileName)}`, { method: 'DELETE' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || '삭제 실패');
            if (window.AutoSurveyUI?.showToast) {
              window.AutoSurveyUI.showToast(data.message || '쿼터가 삭제되었습니다.', 'success');
            } else {
              alert(data.message || '쿼터가 성공적으로 삭제되었습니다.');
            }
            loadQuotas();
          } catch (err) {
            if (window.AutoSurveyUI?.showToast) {
              window.AutoSurveyUI.showToast('삭제 오류: ' + err.message, 'error');
            } else {
              alert('삭제 오류: ' + err.message);
            }
          }
        }
      });
    });
  }

  function applyQuotaFiltersAndRender() {
    const baseFiltered = sortQuotaList(getBaseFilteredQuotas());

    let mainQuotas = [];
    let archiveQuotas = [];

    if (currentQuotaStatus === 'active') {
      mainQuotas = baseFiltered.filter(q => !getQuotaCompletionInfo(q).isCompleted);
      archiveQuotas = [];
    } else if (currentQuotaStatus === 'completed') {
      mainQuotas = baseFiltered.filter(q => getQuotaCompletionInfo(q).isCompleted);
      archiveQuotas = [];
    } else {
      // 기본 '전체 (진행+오늘완료)': 미완료 또는 오늘 완료된 쿼터는 상단 노출, 어제 이전 완료 쿼터는 하단 보관함으로 분리
      mainQuotas = baseFiltered.filter(q => {
        const info = getQuotaCompletionInfo(q);
        return !info.isCompleted || info.isTodayDone;
      });
      archiveQuotas = baseFiltered.filter(q => {
        const info = getQuotaCompletionInfo(q);
        return info.isCompleted && !info.isTodayDone;
      });
    }

    renderQuotaMainAndArchive(mainQuotas, archiveQuotas, baseFiltered.length);

    const isFiltered = (currentQuotaCategory !== 'all' || currentQuotaStatus !== 'all' || currentQuotaMode !== 'all' || !!currentQuotaSearchQuery);
    if (quotaFilterStatusInfoBar) {
      if (isFiltered) {
        quotaFilterStatusInfoBar.classList.remove('d-none');
        const filterDesc = [];
        if (currentQuotaCategory !== 'all') {
          const catMeta = getCategoryMeta(currentQuotaCategory);
          filterDesc.push(`카테고리: ${escapeHtml(catMeta.label)}`);
        }
        if (currentQuotaStatus === 'active') filterDesc.push('상태: 작업대상만');
        else if (currentQuotaStatus === 'completed') filterDesc.push('상태: 설문완료만');
        if (currentQuotaMode === 'stratified') filterDesc.push('방식: 층화 표본');
        else if (currentQuotaMode === 'simple') filterDesc.push('방식: 단순·엑셀');
        if (currentQuotaSearchQuery) filterDesc.push(`검색어: "${escapeHtml(currentQuotaSearchQuery)}"`);

        const totalShown = mainQuotas.length + archiveQuotas.length;
        if (quotaFilterInfoLabel) {
          quotaFilterInfoLabel.innerHTML = `필터 적용 결과: <strong>${totalShown}개</strong> (상단 ${mainQuotas.length}개${archiveQuotas.length > 0 ? ` + 보관함 ${archiveQuotas.length}개` : ''}) &nbsp;•&nbsp; <span class="text-dim">[${filterDesc.join(', ')}]</span>`;
        }
      } else {
        quotaFilterStatusInfoBar.classList.add('d-none');
      }
    }
  }

  function renderQuotaMainAndArchive(mainQuotas, archiveQuotas, totalMatchedCount) {
    if (!quotaContainer) return;

    if (allQuotas.length === 0) {
      quotaContainer.className = 'campaign-grid';
      quotaContainer.innerHTML = `
        <div class="empty-state empty-state-card">
          <i class="fa-solid fa-database empty-state-icon"></i>
          <p class="empty-state-text">보관된 조사 쿼터가 아직 없습니다.</p>
          <a href="quota-builder.html" class="btn-pill btn-pill-primary mt-14">
            <i class="fa-solid fa-plus"></i> 새 쿼터 생성기 바로가기
          </a>
        </div>
      `;
      if (quotaArchiveSection) quotaArchiveSection.classList.add('d-none');
      return;
    }

    if (totalMatchedCount === 0) {
      quotaContainer.className = 'campaign-grid';
      quotaContainer.innerHTML = `
        <div class="empty-state empty-state-card">
          <i class="fa-solid fa-filter-circle-xmark empty-state-icon"></i>
          <p class="empty-state-text">선택하신 조건(카테고리/상태/수집방식/검색어)에 일치하는 조사 쿼터가 없습니다.</p>
          <button class="btn-pill btn-pill-secondary mt-14" id="btn-empty-reset-quota-filters">
            <i class="fa-solid fa-rotate-left"></i> 필터 및 검색어 초기화
          </button>
        </div>
      `;
      document.getElementById('btn-empty-reset-quota-filters')?.addEventListener('click', resetAllQuotaFilters);
      if (quotaArchiveSection) quotaArchiveSection.classList.add('d-none');
      return;
    }

    // 1. 상단 메인 쿼터 목록 렌더링
    if (mainQuotas.length === 0 && archiveQuotas.length > 0) {
      quotaContainer.className = 'campaign-grid';
      quotaContainer.innerHTML = `
        <div class="empty-state empty-state-card empty-state-compact">
          <i class="fa-solid fa-circle-check text-success empty-state-icon-sm"></i>
          <p class="empty-state-text">현재 미완료 작업대상 또는 오늘 완료된 쿼터가 없습니다. (이전 설문 완료 쿼터 <strong>${archiveQuotas.length}개</strong>는 아래 보관함에 정리되어 있습니다)</p>
        </div>
      `;
    } else {
      const slicedMain = mainQuotas.slice(0, quotaMainVisibleLimit);
      const remainingMain = mainQuotas.length - slicedMain.length;

      if (currentQuotaViewMode === 'list') {
        quotaContainer.className = 'campaign-list-mode-container';
        quotaContainer.innerHTML = renderQuotaTableHtml(slicedMain);
      } else {
        quotaContainer.className = 'campaign-grid';
        quotaContainer.innerHTML = renderQuotaCardsHtml(slicedMain);
      }

      if (remainingMain > 0) {
        const loadMoreWrap = document.createElement('div');
        loadMoreWrap.className = 'load-more-bar';
        loadMoreWrap.innerHTML = `
          <button type="button" class="btn-load-more" id="btn-quota-main-load-more">
            <i class="fa-solid fa-angles-down"></i> 쿼터 더보기 (+${Math.min(PAGE_SIZE, remainingMain)}개 / 남은 ${remainingMain}개)
          </button>
          <button type="button" class="btn-load-all" id="btn-quota-main-load-all">
            전체 펼치기 (${mainQuotas.length}개)
          </button>
        `;
        quotaContainer.appendChild(loadMoreWrap);
        document.getElementById('btn-quota-main-load-more')?.addEventListener('click', () => {
          quotaMainVisibleLimit += PAGE_SIZE;
          applyQuotaFiltersAndRender();
        });
        document.getElementById('btn-quota-main-load-all')?.addEventListener('click', () => {
          quotaMainVisibleLimit = mainQuotas.length + 100;
          applyQuotaFiltersAndRender();
        });
      }

      bindQuotaActionButtons(quotaContainer);
    }

    // 2. 하단 완료 쿼터 보관함 아코디언 렌더링
    if (!quotaArchiveSection) return;
    if (archiveQuotas.length === 0) {
      quotaArchiveSection.classList.add('d-none');
      quotaArchiveSection.innerHTML = '';
      return;
    }

    quotaArchiveSection.classList.remove('d-none');
    const slicedArchive = archiveQuotas.slice(0, quotaArchiveVisibleLimit);
    const remainingArchive = archiveQuotas.length - slicedArchive.length;

    quotaArchiveSection.innerHTML = `
      <div class="completed-archive-card ${quotaArchiveExpanded ? 'is-expanded' : ''}">
        <button type="button" class="completed-archive-header" id="btn-toggle-quota-archive">
          <div class="archive-header-left">
            <span class="archive-folder-icon"><i class="fa-solid ${quotaArchiveExpanded ? 'fa-folder-open' : 'fa-box-archive'}"></i></span>
            <div class="archive-title-group">
              <strong class="archive-title">설문 완료된 쿼터 보관함 <span class="archive-count-pill">${archiveQuotas.length}개</span></strong>
              <span class="archive-subtitle">당일 완료된 쿼터는 상단 목록에 유지되며, 어제 이전에 설문이 100% 완료된 쿼터들이 이곳에 자동 정리됩니다.</span>
            </div>
          </div>
          <span class="archive-toggle-action">
            <span>${quotaArchiveExpanded ? '보관함 접기' : '목록 펼쳐보기'}</span>
            <i class="fa-solid fa-chevron-${quotaArchiveExpanded ? 'up' : 'down'}"></i>
          </span>
        </button>
        ${quotaArchiveExpanded ? `
          <div class="completed-archive-body">
            <div class="${currentQuotaViewMode === 'list' ? 'campaign-list-mode-container' : 'campaign-grid'}" id="quota-archive-list-inner">
              ${currentQuotaViewMode === 'list' ? renderQuotaTableHtml(slicedArchive) : renderQuotaCardsHtml(slicedArchive)}
            </div>
            ${remainingArchive > 0 ? `
              <div class="load-more-bar mt-20">
                <button type="button" class="btn-load-more" id="btn-quota-archive-load-more">
                  <i class="fa-solid fa-angles-down"></i> 완료 쿼터 더보기 (+${Math.min(PAGE_SIZE, remainingArchive)}개 / 남은 ${remainingArchive}개)
                </button>
                <button type="button" class="btn-load-all" id="btn-quota-archive-load-all">
                  보관함 전체 펼치기 (${archiveQuotas.length}개)
                </button>
              </div>
            ` : ''}
          </div>
        ` : ''}
      </div>
    `;

    document.getElementById('btn-toggle-quota-archive')?.addEventListener('click', () => {
      quotaArchiveExpanded = !quotaArchiveExpanded;
      applyQuotaFiltersAndRender();
    });
    document.getElementById('btn-quota-archive-load-more')?.addEventListener('click', () => {
      quotaArchiveVisibleLimit += PAGE_SIZE;
      applyQuotaFiltersAndRender();
    });
    document.getElementById('btn-quota-archive-load-all')?.addEventListener('click', () => {
      quotaArchiveVisibleLimit = archiveQuotas.length + 100;
      applyQuotaFiltersAndRender();
    });

    const archiveInner = document.getElementById('quota-archive-list-inner');
    if (archiveInner) bindQuotaActionButtons(archiveInner);
  }

  function resetAllQuotaFilters() {
    currentQuotaCategory = 'all';
    currentQuotaStatus = 'all';
    currentQuotaMode = 'all';
    currentQuotaSort = 'priority';
    currentQuotaSearchQuery = '';
    quotaMainVisibleLimit = PAGE_SIZE;
    quotaArchiveVisibleLimit = PAGE_SIZE;
    if (inputQuotaSearch) inputQuotaSearch.value = '';
    if (selectQuotaSort) selectQuotaSort.value = 'priority';
    if (btnClearQuotaSearch) btnClearQuotaSearch.classList.add('d-none');
    if (quotaAutocompleteDropdown) quotaAutocompleteDropdown.classList.add('hidden');

    quotaFilterCatPills.forEach(p => {
      p.classList.toggle('active', p.getAttribute('data-quota-category') === 'all');
    });
    quotaStatusChips.forEach(c => {
      c.classList.toggle('active', c.getAttribute('data-quota-status') === 'all');
    });
    quotaModeChips.forEach(c => {
      c.classList.toggle('active', c.getAttribute('data-quota-mode') === 'all');
    });

    applyQuotaFiltersAndRender();
  }

  quotaFilterCatPills.forEach(pill => {
    pill.addEventListener('click', () => {
      quotaFilterCatPills.forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      currentQuotaCategory = pill.getAttribute('data-quota-category') || 'all';
      quotaMainVisibleLimit = PAGE_SIZE;
      quotaArchiveVisibleLimit = PAGE_SIZE;
      applyQuotaFiltersAndRender();
    });
  });

  quotaStatusChips.forEach(chip => {
    chip.addEventListener('click', () => {
      quotaStatusChips.forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      currentQuotaStatus = chip.getAttribute('data-quota-status') || 'all';
      quotaMainVisibleLimit = PAGE_SIZE;
      applyQuotaFiltersAndRender();
    });
  });

  quotaModeChips.forEach(chip => {
    chip.addEventListener('click', () => {
      quotaModeChips.forEach(c => c.classList.remove('active'));
      chip.classList.add('active');
      currentQuotaMode = chip.getAttribute('data-quota-mode') || 'all';
      quotaMainVisibleLimit = PAGE_SIZE;
      applyQuotaFiltersAndRender();
    });
  });

  if (selectQuotaSort) {
    selectQuotaSort.addEventListener('change', () => {
      currentQuotaSort = selectQuotaSort.value || 'priority';
      applyQuotaFiltersAndRender();
    });
  }

  quotaViewToggleBtns.forEach(btn => {
    btn.addEventListener('click', () => {
      quotaViewToggleBtns.forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      currentQuotaViewMode = btn.getAttribute('data-quota-view') || 'grid';
      applyQuotaFiltersAndRender();
    });
  });

  if (btnResetQuotaFilters) {
    btnResetQuotaFilters.addEventListener('click', resetAllQuotaFilters);
  }

  if (statStratifiedQuotas && typeof statStratifiedQuotas.closest === 'function') {
    const card = statStratifiedQuotas.closest('.metric-card');
    if (card) {
      card.style.cursor = 'pointer';
      card.title = '클릭하여 층화 표본 쿼터만 필터링';
      card.addEventListener('click', () => {
        quotaModeChips.forEach(c => {
          c.classList.toggle('active', c.getAttribute('data-quota-mode') === 'stratified');
        });
        currentQuotaMode = 'stratified';
        quotaMainVisibleLimit = PAGE_SIZE;
        applyQuotaFiltersAndRender();
      });
    }
  }
  if (statTotalQuotas && typeof statTotalQuotas.closest === 'function') {
    const card = statTotalQuotas.closest('.metric-card');
    if (card) {
      card.style.cursor = 'pointer';
      card.title = '클릭하여 전체 쿼터 목록 초기화';
      card.addEventListener('click', () => {
        resetAllQuotaFilters();
      });
    }
  }

  function renderQuotaAutocomplete(query) {
    if (!quotaAutocompleteDropdown) return;
    if (!query || !query.trim()) {
      quotaAutocompleteDropdown.classList.add('hidden');
      quotaAutocompleteDropdown.innerHTML = '';
      return;
    }

    const kw = query.trim().toLowerCase();
    const matches = allQuotas.filter(q => {
      const cat = getQuotaCategory(q);
      const catMeta = getCategoryMeta(cat, q.surveyType);
      const title = String(q.title || '').toLowerCase();
      const marketName = String(q.marketName || '').toLowerCase();
      const industries = Object.keys(q.industryDistribution || {}).join(' ').toLowerCase();
      return title.includes(kw) || marketName.includes(kw) || catMeta.label.toLowerCase().includes(kw) || industries.includes(kw);
    }).slice(0, 8);

    if (matches.length === 0) {
      quotaAutocompleteDropdown.innerHTML = `
        <div class="autocomplete-empty">
          <i class="fa-solid fa-magnifying-glass mb-8"></i>
          <div>"<strong>${escapeHtml(query)}</strong>" 에 일치하는 조사 쿼터가 없습니다.</div>
        </div>
      `;
      quotaAutocompleteDropdown.classList.remove('hidden');
      return;
    }

    selectedQuotaAutocompleteIdx = -1;
    quotaAutocompleteDropdown.innerHTML = `
      <div class="autocomplete-list">
        ${matches.map((q, idx) => {
          const cat = getQuotaCategory(q);
          const catMeta = getCategoryMeta(cat, q.surveyType);
          const isStrat = isQuotaStratified(q);
          return `
            <div class="autocomplete-item" data-filename="${escapeHtml(q.fileName)}" data-idx="${idx}">
              <div class="autocomplete-item-left">
                <span class="badge-category ${catMeta.class}"><i class="fa-solid ${catMeta.icon}"></i> ${catMeta.label}</span>
                <span class="autocomplete-item-title" title="${escapeHtml(q.title)}">${highlightQuery(escapeHtml(q.title), query)}</span>
              </div>
              <div class="autocomplete-item-right">
                <span class="font-caption text-dim font-mono">${q.count || 0}건</span>
                <span class="badge-status ${isStrat ? 'completed' : 'ready'}">${isStrat ? '층화' : '단순·엑셀'}</span>
                <a href="quota-detail.html?file=${encodeURIComponent(q.fileName)}" class="text-primary-color font-bold font-caption ml-4" title="쿼터 상세 바로 열기"><i class="fa-solid fa-arrow-up-right-from-square"></i></a>
              </div>
            </div>
          `;
        }).join('')}
      </div>
      <div class="autocomplete-footer">
        <span><i class="fa-solid fa-bolt text-warning"></i> 상위 ${matches.length}건 표시 (클릭 시 선택)</span>
        <span><kbd>ESC</kbd> 닫기</span>
      </div>
    `;
    quotaAutocompleteDropdown.classList.remove('hidden');

    quotaAutocompleteDropdown.querySelectorAll('.autocomplete-item').forEach(item => {
      item.addEventListener('click', (e) => {
        if (e.target.closest('a')) return;
        const fname = item.getAttribute('data-filename');
        const selectedQuota = allQuotas.find(q => q.fileName === fname);
        if (selectedQuota && inputQuotaSearch) {
          inputQuotaSearch.value = selectedQuota.title;
          currentQuotaSearchQuery = selectedQuota.title;
          if (btnClearQuotaSearch) btnClearQuotaSearch.classList.remove('d-none');
          quotaAutocompleteDropdown.classList.add('hidden');
          applyQuotaFiltersAndRender();
        }
      });
    });
  }

  if (inputQuotaSearch) {
    inputQuotaSearch.addEventListener('input', () => {
      currentQuotaSearchQuery = inputQuotaSearch.value.trim();
      quotaMainVisibleLimit = PAGE_SIZE;
      if (btnClearQuotaSearch) {
        btnClearQuotaSearch.classList.toggle('d-none', !currentQuotaSearchQuery);
      }
      applyQuotaFiltersAndRender();
      renderQuotaAutocomplete(currentQuotaSearchQuery);
    });

    inputQuotaSearch.addEventListener('keydown', (e) => {
      if (!quotaAutocompleteDropdown) return;
      const items = quotaAutocompleteDropdown.querySelectorAll('.autocomplete-item');
      if (items.length > 0 && !quotaAutocompleteDropdown.classList.contains('hidden')) {
        if (e.key === 'ArrowDown') {
          e.preventDefault();
          selectedQuotaAutocompleteIdx = Math.min(items.length - 1, selectedQuotaAutocompleteIdx + 1);
          items.forEach((it, i) => it.classList.toggle('is-selected', i === selectedQuotaAutocompleteIdx));
          items[selectedQuotaAutocompleteIdx]?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          selectedQuotaAutocompleteIdx = Math.max(0, selectedQuotaAutocompleteIdx - 1);
          items.forEach((it, i) => it.classList.toggle('is-selected', i === selectedQuotaAutocompleteIdx));
          items[selectedQuotaAutocompleteIdx]?.scrollIntoView({ block: 'nearest' });
        } else if (e.key === 'Enter') {
          if (selectedQuotaAutocompleteIdx >= 0 && items[selectedQuotaAutocompleteIdx]) {
            e.preventDefault();
            items[selectedQuotaAutocompleteIdx].click();
          }
        } else if (e.key === 'Escape') {
          quotaAutocompleteDropdown.classList.add('hidden');
        }
      }
    });

    inputQuotaSearch.addEventListener('focus', () => {
      if (inputQuotaSearch.value.trim()) {
        renderQuotaAutocomplete(inputQuotaSearch.value.trim());
      }
    });
  }

  if (btnClearQuotaSearch) {
    btnClearQuotaSearch.addEventListener('click', () => {
      if (inputQuotaSearch) inputQuotaSearch.value = '';
      currentQuotaSearchQuery = '';
      btnClearQuotaSearch.classList.add('d-none');
      if (quotaAutocompleteDropdown) quotaAutocompleteDropdown.classList.add('hidden');
      if (inputQuotaSearch) inputQuotaSearch.focus();
      applyQuotaFiltersAndRender();
    });
  }

  async function loadQuotas() {
    try {
      if (quotaContainer) {
        quotaContainer.innerHTML = `
          <div class="empty-state empty-state-card">
            <i class="fa-solid fa-spinner fa-spin empty-state-icon"></i>
            <p class="empty-state-text">보관된 조사 쿼터 목록을 불러오는 중입니다...</p>
          </div>
        `;
      }
      // 캠페인 목록이 아직 로드되지 않았다면 함께 가져와서 완료 상태 매칭 정확도 보장
      const [quotaRes, campRes] = await Promise.all([
        fetch('/api/quota/list'),
        allCampaigns.length === 0 ? fetch('/api/campaigns').catch(() => null) : Promise.resolve(null)
      ]);
      if (campRes && campRes.ok) {
        const camps = await campRes.json();
        if (Array.isArray(camps)) allCampaigns = camps;
      }
      if (!quotaRes.ok) throw new Error('쿼터 목록을 가져오지 못했습니다.');
      const quotas = await quotaRes.json();
      allQuotas = Array.isArray(quotas) ? quotas : [];
      updateQuotaStats(allQuotas);
      updateQuotaCategoryCounts();
      applyQuotaFiltersAndRender();
    } catch (err) {
      if (quotaContainer) {
        quotaContainer.innerHTML = `<div class="empty-state"><p>쿼터 목록 로드 실패: ${escapeHtml(err.message)}</p></div>`;
      }
    }
  }

  function updateQuotaStats(quotas) {
    if (statTotalQuotas) statTotalQuotas.textContent = `${quotas.length}개`;
    const totalCount = quotas.reduce((sum, q) => sum + (q.count || 0), 0);
    if (statTotalMerchants) statTotalMerchants.textContent = `${totalCount}건`;
    const stratifiedCount = quotas.filter(q => isQuotaStratified(q)).length;
    if (statStratifiedQuotas) statStratifiedQuotas.textContent = `${stratifiedCount}개`;
    const withExcel = quotas.filter(q => q.excelFileName).length;
    const rate = quotas.length > 0 ? Math.round((withExcel / quotas.length) * 100) : 100;
    if (statExcelSync) statExcelSync.textContent = `${rate}%`;
  }

  // ------------------------------------------------------------------------
  // 4. 설문 히스토리 & 응답 가이드 아카이브 뷰 (#section-archive) 및 완료 캠페인 일괄 아카이브 정리
  // ------------------------------------------------------------------------
  const archiveCatalogContainer = document.getElementById('archive-catalog-container');
  const archiveRuntimeRecordsSection = document.getElementById('archive-runtime-records-section');
  const statArchiveEngines = document.getElementById('stat-archive-engines');
  const statArchiveCampaigns = document.getElementById('stat-archive-campaigns');
  const statArchiveQuotas = document.getElementById('stat-archive-quotas');
  const btnOpenBulkArchiveFromTab = document.getElementById('btn-open-bulk-archive-from-tab');
  const badgeArchiveTabCleanable = document.getElementById('badge-archive-tab-cleanable');
  const archiveFilterPills = document.querySelectorAll('.archive-filter-pill');
  const inputArchiveSearch = document.getElementById('input-archive-search');
  const btnClearArchiveSearch = document.getElementById('btn-clear-archive-search');

  let archiveOverviewData = {
    catalog: [],
    archivedCampaigns: [],
    archivedQuotas: [],
    purgedCampaignIds: []
  };
  let currentArchiveFilter = 'all'; // 'all' | 'terminated' | 'active'
  let currentArchiveSearch = '';
  const expandedArchiveTypes = new Set(['kstat_store']); // 종료된 전통시장 점포조사(온누리)는 기본 펼침

  async function promptBulkArchiveCompleted(candidateList = null) {
    const targets = Array.isArray(candidateList)
      ? candidateList
      : allCampaigns.filter(c => c.status === 'completed' && !isCampaignLiveRunning(c));

    if (targets.length === 0) {
      showToast('현재 아카이브로 정리할 완료 캠페인이 없습니다.', 'info');
      return;
    }

    const previewNames = targets
      .slice(0, 4)
      .map(c => `• ${c.title}`)
      .join('\n');
    const extraLine = targets.length > 4 ? `\n...외 ${targets.length - 4}건` : '';

    const ok = await showConfirmModal({
      title: `📦 완료 캠페인 ${targets.length}건 아카이브 요약 보관 및 정리`,
      message: `다음 완료된 캠페인(${targets.length}건)의 진행 통계·구분자 분포·기준점 가이드를 [설문 아카이브]에 영구 요약 보관하고, 무거운 원본 캠페인 데이터를 삭제하시겠습니까?\n\n${previewNames}${extraLine}\n\n(정산 시스템 연결 건수도 자동 스냅샷 보호되며, 재기동 시 자동 재시드되지 않습니다.)`,
      confirmText: `${targets.length}건 요약 보관 후 정리`,
      cancelText: '취소',
      danger: true
    });
    if (!ok) return;

    try {
      const res = await fetch('/api/archive/campaigns/bulk-purge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          campaignIds: targets.map(c => c.id),
          deleteLinkedQuota: false
        })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || '아카이브 정리 실패');
      showToast(`완료 캠페인 ${data.archivedCount}건이 아카이브에 요약 보관된 후 정리되었습니다.`, 'success');
      await loadCampaigns();
      if (sectionArchive && !sectionArchive.classList.contains('hidden')) {
        await loadArchiveOverview();
      }
    } catch (err) {
      showToast('완료 캠페인 정리 실패: ' + err.message, 'error');
    }
  }

  btnOpenBulkArchiveFromTab?.addEventListener('click', () => {
    const oldCompleted = allCampaigns.filter(c => c.status === 'completed' && !isCampaignLiveRunning(c));
    promptBulkArchiveCompleted(oldCompleted);
  });

  archiveFilterPills.forEach(pill => {
    pill.addEventListener('click', () => {
      archiveFilterPills.forEach(p => p.classList.remove('active'));
      pill.classList.add('active');
      currentArchiveFilter = pill.getAttribute('data-archive-filter') || 'all';
      renderArchiveOverview();
    });
  });

  if (inputArchiveSearch) {
    inputArchiveSearch.addEventListener('input', () => {
      currentArchiveSearch = inputArchiveSearch.value.trim();
      btnClearArchiveSearch?.classList.toggle('d-none', !currentArchiveSearch);
      renderArchiveOverview();
    });
  }

  if (btnClearArchiveSearch) {
    btnClearArchiveSearch.addEventListener('click', () => {
      if (inputArchiveSearch) inputArchiveSearch.value = '';
      currentArchiveSearch = '';
      btnClearArchiveSearch.classList.add('d-none');
      inputArchiveSearch?.focus();
      renderArchiveOverview();
    });
  }

  async function loadArchiveOverview() {
    try {
      const [archRes, campRes] = await Promise.all([
        fetch('/api/archive/overview'),
        allCampaigns.length === 0 ? fetch('/api/campaigns').catch(() => null) : Promise.resolve(null)
      ]);
      if (campRes && campRes.ok) {
        const camps = await campRes.json().catch(() => null);
        if (Array.isArray(camps)) allCampaigns = camps;
      }
      if (!archRes.ok) throw new Error('아카이브 데이터를 불러오지 못했습니다.');
      const data = await archRes.json();
      archiveOverviewData = {
        catalog: Array.isArray(data.catalog) ? data.catalog : [],
        archivedCampaigns: Array.isArray(data.archivedCampaigns) ? data.archivedCampaigns : [],
        archivedQuotas: Array.isArray(data.archivedQuotas) ? data.archivedQuotas : [],
        purgedCampaignIds: Array.isArray(data.purgedCampaignIds) ? data.purgedCampaignIds : []
      };
      renderArchiveOverview();
    } catch (err) {
      if (archiveCatalogContainer) {
        archiveCatalogContainer.innerHTML = `<div class="empty-state empty-state-card"><p class="empty-state-text">설문 아카이브 로드 실패: ${escapeHtml(err.message)}</p></div>`;
      }
    }
  }

  function renderArchiveOverview() {
    const catalog = archiveOverviewData.catalog || [];
    const archivedCamps = archiveOverviewData.archivedCampaigns || [];
    const archivedQuotas = archiveOverviewData.archivedQuotas || [];
    const purgedIds = new Set(archiveOverviewData.purgedCampaignIds || []);

    if (statArchiveEngines) statArchiveEngines.textContent = `${catalog.length}종`;
    if (statArchiveCampaigns) statArchiveCampaigns.textContent = `${archivedCamps.length}건`;
    if (statArchiveQuotas) statArchiveQuotas.textContent = `${archivedQuotas.length}건`;

    const cleanableCompleted = allCampaigns.filter(c => c.status === 'completed' && !isCampaignLiveRunning(c));
    if (btnOpenBulkArchiveFromTab) {
      btnOpenBulkArchiveFromTab.classList.toggle('d-none', cleanableCompleted.length === 0);
      if (badgeArchiveTabCleanable) badgeArchiveTabCleanable.textContent = String(cleanableCompleted.length);
    }

    const q = currentArchiveSearch.toLowerCase();

    // 섹션 A: 정리된 캠페인 & 쿼터 스냅샷 기록 (Progressive Disclosure)
    if (archiveRuntimeRecordsSection) {
      const matchedCampRecords = archivedCamps.filter(r => {
        if (!q) return true;
        return (
          String(r.title || '').toLowerCase().includes(q) ||
          String(r.surveyTypeLabel || '').toLowerCase().includes(q) ||
          String(r.marketName || '').toLowerCase().includes(q) ||
          String(r.surveyorAccounts || '').toLowerCase().includes(q)
        );
      });

      if (matchedCampRecords.length === 0 && archivedQuotas.length === 0) {
        archiveRuntimeRecordsSection.classList.add('d-none');
        archiveRuntimeRecordsSection.innerHTML = '';
      } else {
        archiveRuntimeRecordsSection.classList.remove('d-none');
        archiveRuntimeRecordsSection.innerHTML = `
          <div class="archive-records-card">
            <div class="archive-records-header">
              <div>
                <h3 class="font-card-title m-0"><i class="fa-solid fa-box-archive text-primary-color"></i> 요약 보관·정리된 캠페인 이력 (${matchedCampRecords.length}건)</h3>
                <p class="font-caption text-dim m-0 mt-4">삭제·정리된 캠페인의 표본 통계, 구분자 분포, 적용 기준점 요약입니다. 무거운 원본 쿼터 행은 제거되어 로딩 속도에 영향을 주지 않습니다.</p>
              </div>
            </div>
            ${matchedCampRecords.length > 0 ? `
              <div class="compact-list-table-wrap">
                <table class="compact-list-table">
                  <thead>
                    <tr>
                      <th>설문 유형</th>
                      <th>보관된 캠페인명 / 조사원</th>
                      <th>표본·완료 통계 / 구분자 분포</th>
                      <th>적용 기준점 요약</th>
                      <th>보관일</th>
                      <th>관리</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${matchedCampRecords.map(r => {
                      const segText = Object.entries(r.segmentBreakdown || {})
                        .slice(0, 4)
                        .map(([k, v]) => `${k} ${v}`)
                        .join(' · ');
                      const polChips = Object.entries(r.policyDigest || {})
                        .filter(([k]) => k !== 'surveyUrl' && k !== 'listUrl')
                        .slice(0, 5)
                        .map(([k, v]) => `<span class="archive-policy-chip">${escapeHtml(k)}=${escapeHtml(Array.isArray(v) ? v.join(',') : String(v))}</span>`)
                        .join('');
                      const isPurgedSeed = purgedIds.has(String(r.id)) && String(r.id || '').startsWith('camp_') && !/^camp_\d+$/.test(String(r.id || ''));
                      return `
                        <tr>
                          <td><span class="badge-category special">${escapeHtml(r.surveyTypeLabel || r.surveyType)}</span></td>
                          <td>
                            <div class="compact-title-wrap">
                              <strong class="text-strong">${highlightQuery(escapeHtml(r.title), currentArchiveSearch)}</strong>
                              <span class="compact-sub-desc">${escapeHtml(r.agencyLabel || '')} · 조사원: ${escapeHtml(r.surveyorAccounts || '-')}${r.marketName ? ` · 시장: ${escapeHtml(r.marketName)}` : ''}</span>
                            </div>
                          </td>
                          <td>
                            <span class="compact-quota-text">완료 ${Number(r.quotaStats?.completedRows || 0)} / 총 ${Number(r.quotaStats?.totalRows || 0)}건</span>
                            ${segText ? `<div class="compact-sub-desc">${escapeHtml(segText)}</div>` : ''}
                          </td>
                          <td>${polChips || '<span class="text-dim font-caption">기본 정책</span>'}</td>
                          <td class="font-mono font-caption">${formatShortDate(r.archivedAt || r.completedAt)}</td>
                          <td>
                            <div class="compact-action-group">
                              ${r.googleSheetUrl ? `<a href="${escapeHtml(r.googleSheetUrl)}" target="_blank" rel="noopener" class="btn-compact-open" title="연결 구글 시트 열기"><i class="fa-solid fa-table"></i> 시트</a>` : ''}
                              ${isPurgedSeed && r.surveyType !== 'kstat_store' ? `<button type="button" class="btn-compact-open btn-restore-seed-allow" data-id="${escapeHtml(r.id)}" title="다음 서버 재기동 시 시드 복원 허용">시드허용</button>` : ''}
                              <button type="button" class="btn-icon-circle btn-delete-archive-record" data-id="${escapeHtml(r.id)}" data-title="${escapeHtml(r.title)}" title="요약 기록 삭제">
                                <i class="fa-solid fa-trash-can"></i>
                              </button>
                            </div>
                          </td>
                        </tr>
                      `;
                    }).join('')}
                  </tbody>
                </table>
              </div>
            ` : `<p class="font-caption text-dim m-0">검색어에 일치하는 캠페인 보관 이력이 없습니다. (보관된 쿼터 스냅샷: ${archivedQuotas.length}건)</p>`}
          </div>
        `;

        archiveRuntimeRecordsSection.querySelectorAll('.btn-restore-seed-allow').forEach(btn => {
          btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-id');
            const res = await fetch(`/api/archive/restore-seed/${encodeURIComponent(id)}`, { method: 'POST' });
            const data = await res.json().catch(() => ({}));
            if (res.ok) {
              showToast(data.message || '재시드 차단이 해제되었습니다.', 'success');
              loadArchiveOverview();
            }
          });
        });

        archiveRuntimeRecordsSection.querySelectorAll('.btn-delete-archive-record').forEach(btn => {
          btn.addEventListener('click', async () => {
            const id = btn.getAttribute('data-id');
            const title = btn.getAttribute('data-title') || id;
            const ok = await showConfirmModal({
              title: '아카이브 요약 기록 삭제',
              message: `"${title}" 요약 기록을 아카이브 목록에서 삭제하시겠습니까?`,
              confirmText: '기록 삭제',
              danger: true
            });
            if (!ok) return;
            const res = await fetch(`/api/archive/records/${encodeURIComponent(id)}`, { method: 'DELETE' });
            if (res.ok) {
              showToast('아카이브 요약 기록이 삭제되었습니다.', 'info');
              loadArchiveOverview();
            }
          });
        });
      }
    }

    // 섹션 B: 18종 설문 엔진별 진행 방식·히스토리·특징·응답 가이드 마스터 백서
    if (!archiveCatalogContainer) return;
    const filteredCatalog = catalog.filter(item => {
      const isTerminatedOrArchived = item.lifecycleStatus === 'archived_terminated' || item.lifecycleStatus === 'archived_completed';
      if (currentArchiveFilter === 'terminated' && !isTerminatedOrArchived) return false;
      if (currentArchiveFilter === 'active' && isTerminatedOrArchived) return false;

      if (q) {
        const hay = [
          item.title,
          item.shortLabel,
          item.surveyType,
          item.agency,
          item.clientOrg,
          item.segmentAxes,
          ...(item.historyAndScope || []),
          ...(item.executionMethod || []),
          ...(item.responseGuidelines || []),
          ...(item.keyTrapsSolved || [])
        ].join(' ').toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });

    if (filteredCatalog.length === 0) {
      archiveCatalogContainer.innerHTML = `
        <div class="empty-state empty-state-card">
          <i class="fa-solid fa-filter-circle-xmark empty-state-icon"></i>
          <p class="empty-state-text">조건에 일치하는 설문 아카이브 백서가 없습니다.</p>
        </div>
      `;
      return;
    }

    archiveCatalogContainer.innerHTML = filteredCatalog.map(item => {
      const isTerminated = item.lifecycleStatus === 'archived_terminated' || item.lifecycleStatus === 'archived_completed';
      const isOpen = expandedArchiveTypes.has(item.surveyType) || Boolean(q);
      const catMeta = getCategoryMeta(item.category, item.surveyType);

      return `
        <article class="archive-engine-card ${isTerminated ? 'is-terminated' : ''}" data-survey-type="${escapeHtml(item.surveyType)}">
          <button type="button" class="archive-engine-header" data-toggle-type="${escapeHtml(item.surveyType)}">
            <div class="archive-engine-title-wrap">
              <div class="archive-badge-row">
                <span class="${isTerminated ? 'badge-archive-terminated' : 'badge-archive-active'}">
                  <i class="fa-solid ${isTerminated ? 'fa-box-archive' : 'fa-circle-check'}"></i>
                  ${escapeHtml(item.lifecycleBadge)}
                </span>
                <span class="badge-category ${catMeta.class}"><i class="fa-solid ${catMeta.icon}"></i> ${escapeHtml(item.agency)}</span>
                <span class="badge-quota-type ${item.quotaType === 'b2c' ? 'b2c' : 'b2b'}">${escapeHtml(item.quotaType.toUpperCase())} · ${escapeHtml(item.clientOrg || '')}</span>
              </div>
              <h3 class="archive-engine-title">${highlightQuery(escapeHtml(item.title), currentArchiveSearch)}</h3>
              <span class="archive-engine-sub">${escapeHtml(item.periodSummary)} &nbsp;|&nbsp; 구분자 축: ${highlightQuery(escapeHtml(item.segmentAxes || '-'), currentArchiveSearch)}</span>
            </div>
            <span class="archive-engine-toggle">
              <span>${isOpen ? '가이드 접기' : '진행방식·가이드 열람'}</span>
              <i class="fa-solid fa-chevron-${isOpen ? 'up' : 'down'}"></i>
            </span>
          </button>
          ${isOpen ? `
            <div class="archive-engine-body">
              <div class="archive-platform-strip">
                <span><strong>식별자:</strong> <code>${escapeHtml(item.surveyType)}</code></span>
                ${item.platformInfo?.adminPortal ? `<span><strong>포털/목록:</strong> <code>${escapeHtml(item.platformInfo.adminPortal)}</code></span>` : ''}
                ${item.platformInfo?.surveyEngine ? `<span><strong>본설문 엔진:</strong> ${escapeHtml(item.platformInfo.surveyEngine)}</span>` : ''}
                ${item.platformInfo?.evalEngine ? `<span><strong>평가 엔진:</strong> ${escapeHtml(item.platformInfo.evalEngine)}</span>` : ''}
              </div>
              <div class="archive-detail-2col">
                <div class="archive-guide-box">
                  <h4 class="archive-guide-box-title"><i class="fa-solid fa-clock-rotate-left text-primary-color"></i> 진행 히스토리 및 표본 범위</h4>
                  <ul class="archive-bullet-list">
                    ${(item.historyAndScope || []).map(line => `<li>${highlightQuery(escapeHtml(line), currentArchiveSearch)}</li>`).join('')}
                  </ul>
                </div>
                <div class="archive-guide-box">
                  <h4 class="archive-guide-box-title"><i class="fa-solid fa-gears text-primary-color"></i> 설문 진행 및 슬롯 바인딩 방식</h4>
                  <ul class="archive-bullet-list">
                    ${(item.executionMethod || []).map(line => `<li>${highlightQuery(escapeHtml(line), currentArchiveSearch)}</li>`).join('')}
                  </ul>
                </div>
                <div class="archive-guide-box is-wide">
                  <h4 class="archive-guide-box-title"><i class="fa-solid fa-clipboard-list text-success"></i> 핵심 응답 가이드라인 및 정합성 규칙</h4>
                  <ul class="archive-bullet-list">
                    ${(item.responseGuidelines || []).map(line => `<li>${highlightQuery(escapeHtml(line), currentArchiveSearch)}</li>`).join('')}
                  </ul>
                </div>
                <div class="archive-guide-box is-wide">
                  <h4 class="archive-guide-box-title"><i class="fa-solid fa-shield-halved text-amber"></i> 주요 DOM · 유효성 검증 트랩 및 해결책</h4>
                  <ul class="archive-bullet-list">
                    ${(item.keyTrapsSolved || []).map(line => `<li>${highlightQuery(escapeHtml(line), currentArchiveSearch)}</li>`).join('')}
                  </ul>
                </div>
              </div>
            </div>
          ` : ''}
        </article>
      `;
    }).join('');

    archiveCatalogContainer.querySelectorAll('[data-toggle-type]').forEach(btn => {
      btn.addEventListener('click', () => {
        const sType = btn.getAttribute('data-toggle-type');
        if (!sType) return;
        if (expandedArchiveTypes.has(sType)) expandedArchiveTypes.delete(sType);
        else expandedArchiveTypes.add(sType);
        renderArchiveOverview();
      });
    });
  }

  // 초기 로딩 분기 (이전 필터/뷰 상태 복원 포함)
  restoreDashboardViewState();
  const initialHash = window.location.hash.replace('#', '');
  if (initialHash === 'quotas') {
    switchTab('quotas');
  } else if (initialHash === 'archive') {
    switchTab('archive');
  } else {
    switchTab('campaigns');
  }
});
