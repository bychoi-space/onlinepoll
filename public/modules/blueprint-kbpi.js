/**
 * [KMAC 2027년 한국산업의브랜드파워(K-BPI) 조사]
 * STEP 2 마스터 응답 가이드라인 블루프린트 & 출제 브랜드 스캔('있음'/'없음') 선택 가이드 렌더러
 */
import { escapeHtml } from './blueprint-utils.js';

export const DEFAULT_KBPI_UI_POLICY = {
  pilotStopAtStep: 'FINAL_GATE',
  stopBeforeFinalSubmit: true,
  purchaseYesRate: 90,
  unaided4thBrandRate: 35,
  aidedProportionalMode: true,
  aidedExtraMin: 4,
  aidedExtraMax: 16,
  q6NoRate: 80,
  targetLoiMinutes: 7,
  teenAutoNoneUnfitCategories: true,
  autoSyncGoogleSheet: true,
  customFoodLivingChannels: '편의점, 동네슈퍼, 이마트, 쿠팡, 홈플러스, 롯데마트, GS25, CU, 컬리, 네이버쇼핑',
  proxyServer: ''
};

const guideUiState = {
  searchQuery: '',
  expFilter: 'all', // 'all' | 'has_none' | 'all_yes'
  scopeMode: 'all', // 'all' | 'checked'
  autoSyncOnToggle: true
};

function aggregateScannedCategories(quotaDatabase = [], scopeSeqSet = null) {
  const map = new Map();
  let scannedRespondentCount = 0;
  let totalAssignedSlots = 0;
  let yesSlotCount = 0;
  let noneSlotCount = 0;

  (Array.isArray(quotaDatabase) ? quotaDatabase : []).forEach((q, idx) => {
    const seq = Number(q.seq || q.index || (idx + 1));
    const cfgs = Array.isArray(q.categoryConfigs) ? q.categoryConfigs : [];
    const validCfgs = cfgs.filter(c => c && String(c.categoryName || '').trim());
    if (validCfgs.length > 0) {
      scannedRespondentCount++;
    }
    if (scopeSeqSet && !scopeSeqSet.has(seq)) {
      return;
    }

    validCfgs.forEach((cfg) => {
      const cleanName = String(cfg.categoryName || '').replace(/브랜드$/g, '').trim();
      if (!cleanName) return;
      totalAssignedSlots++;
      const exp = cfg.purchaseExp === '없음' ? '없음' : '있음';
      if (exp === '없음') noneSlotCount++;
      else yesSlotCount++;

      let entry = map.get(cleanName);
      if (!entry) {
        entry = {
          name: cleanName,
          total: 0,
          yesCount: 0,
          noneCount: 0,
          sampleRespondents: []
        };
        map.set(cleanName, entry);
      }
      entry.total++;
      if (exp === '없음') entry.noneCount++;
      else entry.yesCount++;
      if (entry.sampleRespondents.length < 5) {
        entry.sampleRespondents.push(`#${seq} ${q.name || ''} (${q.gender || ''}/${q.ageGroup || ''})`);
      }
    });
  });

  const categories = Array.from(map.values()).sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    return a.name.localeCompare(b.name, 'ko');
  });

  return {
    totalRespondents: Array.isArray(quotaDatabase) ? quotaDatabase.length : 0,
    scannedRespondentCount,
    totalAssignedSlots,
    yesSlotCount,
    noneSlotCount,
    categories
  };
}

export function refreshKbpiBrandScanGuidePanel({
  quotaDatabase = [],
  checkedKbpiSeqs = new Set(),
  onScanBrands = null,
  onBulkCategoryExp = null,
  onSyncFromSheet = null,
  onPushToSheet = null
} = {}) {
  const container = document.getElementById('kbpi-brand-scan-guide-panel');
  if (!container) return;

  const checkedCount = checkedKbpiSeqs instanceof Set ? checkedKbpiSeqs.size : 0;
  if (guideUiState.scopeMode === 'checked' && checkedCount === 0) {
    guideUiState.scopeMode = 'all';
  }
  const activeScopeSet = (guideUiState.scopeMode === 'checked' && checkedCount > 0)
    ? checkedKbpiSeqs
    : null;

  const stats = aggregateScannedCategories(quotaDatabase, activeScopeSet);
  const allStats = activeScopeSet ? aggregateScannedCategories(quotaDatabase, null) : stats;

  const hasNoneCatCount = stats.categories.filter(c => c.noneCount > 0).length;
  const allYesCatCount = stats.categories.filter(c => c.noneCount === 0).length;

  const query = guideUiState.searchQuery.trim().toLowerCase();
  const filteredCats = stats.categories.filter((c) => {
    if (query && !c.name.toLowerCase().includes(query)) return false;
    if (guideUiState.expFilter === 'has_none' && c.noneCount === 0) return false;
    if (guideUiState.expFilter === 'all_yes' && c.noneCount > 0) return false;
    return true;
  });

  const seoulCount = quotaDatabase.filter(q => String(q.region || '').includes('서울')).length;
  const incheonCount = quotaDatabase.filter(q => String(q.region || '').includes('인천')).length;

  const yesOverallPct = stats.totalAssignedSlots > 0 ? ((stats.yesSlotCount / stats.totalAssignedSlots) * 100).toFixed(1) : '0.0';
  const noneOverallPct = stats.totalAssignedSlots > 0 ? ((stats.noneSlotCount / stats.totalAssignedSlots) * 100).toFixed(1) : '0.0';

  container.innerHTML = `
    <div class="kbpi-card-head kbpi-card-head-between">
      <div class="flex-center-gap-8">
        <span class="kbpi-step-pill step-scan">STAGE 0 · 브랜드 스캔 가이드</span>
        <h3 class="kbpi-card-title">${allStats.totalRespondents}명 신상명세 등록 &amp; 출제 브랜드 구입경험(있음 / 없음) 선택 가이드</h3>
      </div>
      <div class="kbpi-scan-action-bar">
        <button type="button" id="btn-kbpi-scan-all" class="btn-pill btn-pill-primary btn-pill-small font-bold">
          <i class="fa-solid fa-barcode"></i> ${allStats.totalRespondents}명 신상명세 등록 &amp; 브랜드 전수 스캔
        </button>
        ${checkedCount > 0 ? `
          <button type="button" id="btn-kbpi-scan-selected" class="btn-pill btn-pill-secondary btn-pill-small font-bold">
            <i class="fa-solid fa-bullseye text-primary-color"></i> 체크 대상(${checkedCount}명)만 스캔
          </button>
        ` : ''}
        <button type="button" id="btn-kbpi-guide-apply-rate-sheet" class="btn-pill btn-pill-primary btn-pill-small font-bold" title="구글 시트의 [비중설정] 탭에서 수정한 있다/없다 비중(%)을 읽어 현재 계정 시트와 대시보드에 일괄 반영합니다">
          <i class="fa-solid fa-table-cells-large"></i> 시트 [비중설정] 탭 반영
        </button>
        <button type="button" id="btn-kbpi-guide-pull-sheet" class="btn-pill btn-pill-secondary btn-pill-small">
          <i class="fa-solid fa-cloud-arrow-down text-primary-color"></i> 시트 설정 불러오기
        </button>
        <button type="button" id="btn-kbpi-guide-push-sheet" class="btn-pill btn-pill-secondary btn-pill-small">
          <i class="fa-solid fa-cloud-arrow-up text-success-color"></i> 구글 시트로 내보내기
        </button>
        <a href="kbpi-report.html" target="_blank" rel="noopener" class="btn-pill btn-pill-secondary btn-pill-small font-bold">
          <i class="fa-solid fa-clipboard-check text-primary-color"></i> 응답 내용 리포트 보기
        </a>
      </div>
    </div>

    <div class="kbpi-scan-kpi-strip">
      <div class="kbpi-kpi-box">
        <span class="kbpi-kpi-label">신상명세 표본 (서울 노원구 / 인천 남동구)</span>
        <strong class="kbpi-kpi-val">${allStats.totalRespondents}명 <span class="kbpi-kpi-sub">(${seoulCount}명 / ${incheonCount}명)</span></strong>
      </div>
      <div class="kbpi-kpi-box">
        <span class="kbpi-kpi-label">출제 브랜드 스캔 완료 인원</span>
        <strong class="kbpi-kpi-val text-primary-color">${allStats.scannedRespondentCount} / ${allStats.totalRespondents}명</strong>
      </div>
      <div class="kbpi-kpi-box">
        <span class="kbpi-kpi-label">추출된 고유 산업군 (총 슬롯)</span>
        <strong class="kbpi-kpi-val">${stats.categories.length}종 <span class="kbpi-kpi-sub">(총 ${stats.totalAssignedSlots}건)</span></strong>
      </div>
      <div class="kbpi-kpi-box">
        <span class="kbpi-kpi-label">구입경험 '있음' vs '없음' 설정 현황</span>
        <strong class="kbpi-kpi-val">
          <span class="kbpi-stat-yes">있음 ${stats.yesSlotCount}건(${yesOverallPct}%)</span> · <span class="kbpi-stat-none">없음 ${stats.noneSlotCount}건(${noneOverallPct}%)</span>
        </strong>
      </div>
    </div>

    ${stats.categories.length === 0 ? `
      <div class="kbpi-scan-empty-box">
        <i class="fa-solid fa-magnifying-glass-chart kbpi-scan-empty-icon"></i>
        <div class="kbpi-scan-empty-title">아직 출제 브랜드가 스캔되지 않았습니다.</div>
        <div class="kbpi-scan-empty-desc">
          상단의 <strong>[${allStats.totalRespondents}명 신상명세 등록 &amp; 브랜드 전수 스캔]</strong> 버튼을 클릭하면 KMA CAPI에 응답자 신상명세와 조사구(서울 노원구 / 인천 남동구)를 등록하고, 배정된 약 18~20개 브랜드 목록을 추출하여 이곳과 구글 스프레드시트에 자동 기록합니다.
        </div>
      </div>
    ` : `
      <div class="kbpi-scan-toolbar">
        <div class="kbpi-scan-toolbar-left">
          <select id="sel-kbpi-guide-scope" class="figma-select kbpi-scope-select">
            <option value="all" ${guideUiState.scopeMode === 'all' ? 'selected' : ''}>적용 범위: 전체 응답자 (${allStats.totalRespondents}명)</option>
            <option value="checked" ${guideUiState.scopeMode === 'checked' ? 'selected' : ''} ${checkedCount === 0 ? 'disabled' : ''}>
              적용 범위: STEP 1 체크 대상자만 (${checkedCount}명)
            </option>
          </select>
          <input
            type="text"
            id="inp-kbpi-cat-search"
            class="figma-input kbpi-cat-search-input"
            placeholder="품목명 검색 (예: 우유, 병원, 카드, 세제...)"
            value="${escapeHtml(guideUiState.searchQuery)}"
          />
          <div class="kbpi-filter-pills">
            <button type="button" class="kbpi-filter-pill ${guideUiState.expFilter === 'all' ? 'is-active' : ''}" data-exp-filter="all">
              전체 (${stats.categories.length})
            </button>
            <button type="button" class="kbpi-filter-pill ${guideUiState.expFilter === 'has_none' ? 'is-active' : ''}" data-exp-filter="has_none">
              '없음' 포함 (${hasNoneCatCount})
            </button>
            <button type="button" class="kbpi-filter-pill ${guideUiState.expFilter === 'all_yes' ? 'is-active' : ''}" data-exp-filter="all_yes">
              전원 '있음' (${allYesCatCount})
            </button>
          </div>
        </div>
        <div class="kbpi-scan-toolbar-right">
          <label class="custom-cb-label kbpi-inline-cb" title="체크 시 품목의 있음/없음을 클릭할 때마다 구글 스프레드시트에도 즉시 반영합니다">
            <input type="checkbox" id="chk-kbpi-guide-sync-sheet" ${guideUiState.autoSyncOnToggle ? 'checked' : ''} />
            <span>변경 시 시트 자동반영</span>
          </label>
          <button type="button" id="btn-kbpi-bulk-all-yes" class="btn-pill btn-pill-secondary btn-pill-small" title="현재 적용 범위의 모든 스캔 품목을 '있음'으로 설정합니다">
            전체 '있음'
          </button>
          <button type="button" id="btn-kbpi-bulk-all-none" class="btn-pill btn-pill-secondary btn-pill-small" title="현재 적용 범위의 모든 스캔 품목을 '없음'으로 설정합니다">
            전체 '없음'
          </button>
          <button type="button" id="btn-kbpi-bulk-auto-rec" class="btn-pill btn-pill-primary btn-pill-small font-bold" title="전 산업군 일상 생활사용 빈도(스마트폰 100%, 친환경페인트/은퇴설계/리셀/비즈니스호텔/스마트학습 20%, 학원 10%, 펫보험/구호개발단체/홈플랫폼/프리미엄아파트 5% 등) 및 연령·성별에 맞춰 자동 배분합니다">
            <i class="fa-solid fa-wand-magic-sparkles"></i> 생활빈도 맞춤 자동배분
          </button>
        </div>
      </div>

      <div id="kbpi-scanned-cat-grid" class="kbpi-scanned-cat-grid">
        ${filteredCats.length === 0 ? `
          <div class="kbpi-cat-filter-empty">검색/필터 조건에 일치하는 출제 브랜드 품목이 없습니다.</div>
        ` : filteredCats.map(cat => {
          const isAllYes = cat.yesCount > 0 && cat.noneCount === 0;
          const isAllNone = cat.noneCount > 0 && cat.yesCount === 0;
          const isMixed = cat.yesCount > 0 && cat.noneCount > 0;
          const yesPct = cat.total > 0 ? Math.round((cat.yesCount / cat.total) * 100) : 0;
          const noPct = cat.total > 0 ? (100 - yesPct) : 0;
          const cardStateCls = isAllNone ? 'state-none' : (isMixed ? 'state-mixed' : 'state-yes');
          const tooltip = `배정 ${cat.total}명 (있음 ${cat.yesCount}명[${yesPct}%] / 없음 ${cat.noneCount}명[${noPct}%]) — 예: ${cat.sampleRespondents.join(', ')}`;
          return `
            <div class="kbpi-cat-card ${cardStateCls}" title="${escapeHtml(tooltip)}">
              <div class="kbpi-cat-card-info">
                <div class="kbpi-cat-card-name">${escapeHtml(cat.name)}</div>
                <div class="kbpi-cat-card-meta">
                  <span>출제 ${cat.total}명</span>
                  <span class="kbpi-mixed-tag">있음 ${cat.yesCount}(${yesPct}%) · 없음 ${cat.noneCount}(${noPct}%)</span>
                </div>
              </div>
              <div class="kbpi-cat-toggle-group">
                <select class="figma-select kbpi-cat-rate-sel" data-cat-rate-name="${escapeHtml(cat.name)}" title="해당 품목의 '있음(있다)' 비중을 즉시 재설정합니다">
                  <option value="">비중(${yesPct}%)</option>
                  <option value="100">100% 있다 (0% 없다)</option>
                  <option value="90">90% 있다 (10% 없다)</option>
                  <option value="75">75% 있다 (25% 없다)</option>
                  <option value="50">50% 있다 (50% 없다)</option>
                  <option value="20">20% 있다 (80% 없다)</option>
                  <option value="10">10% 있다 (90% 없다)</option>
                  <option value="5">5% 있다 (95% 없다)</option>
                  <option value="0">0% 있다 (100% 없다)</option>
                </select>
                <button
                  type="button"
                  class="kbpi-exp-btn ${isAllYes ? 'is-active-yes' : ''}"
                  data-cat-name="${escapeHtml(cat.name)}"
                  data-exp-val="있음"
                >전원있음</button>
                <button
                  type="button"
                  class="kbpi-exp-btn ${isAllNone ? 'is-active-none' : ''}"
                  data-cat-name="${escapeHtml(cat.name)}"
                  data-exp-val="없음"
                >전원없음</button>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `}
  `;

  const getTargetSeqArray = () => {
    if (guideUiState.scopeMode === 'checked' && checkedCount > 0) {
      return Array.from(checkedKbpiSeqs);
    }
    return null;
  };

  const btnScanAll = container.querySelector('#btn-kbpi-scan-all');
  if (btnScanAll && typeof onScanBrands === 'function') {
    btnScanAll.addEventListener('click', () => onScanBrands({ onlySelected: false }));
  }
  const btnScanSel = container.querySelector('#btn-kbpi-scan-selected');
  if (btnScanSel && typeof onScanBrands === 'function') {
    btnScanSel.addEventListener('click', () => onScanBrands({ onlySelected: true }));
  }
  const btnApplyRateSheet = container.querySelector('#btn-kbpi-guide-apply-rate-sheet');
  if (btnApplyRateSheet && typeof onSyncFromSheet === 'function') {
    btnApplyRateSheet.addEventListener('click', () => onSyncFromSheet('apply_rate_sheet'));
  }
  const btnPull = container.querySelector('#btn-kbpi-guide-pull-sheet');
  if (btnPull && typeof onSyncFromSheet === 'function') {
    btnPull.addEventListener('click', () => onSyncFromSheet('pull'));
  }
  const btnPush = container.querySelector('#btn-kbpi-guide-push-sheet');
  if (btnPush && typeof onPushToSheet === 'function') {
    btnPush.addEventListener('click', () => onPushToSheet());
  }

  const scopeSel = container.querySelector('#sel-kbpi-guide-scope');
  if (scopeSel) {
    scopeSel.addEventListener('change', () => {
      guideUiState.scopeMode = scopeSel.value === 'checked' ? 'checked' : 'all';
      refreshKbpiBrandScanGuidePanel({
        quotaDatabase,
        checkedKbpiSeqs,
        onScanBrands,
        onBulkCategoryExp,
        onSyncFromSheet,
        onPushToSheet
      });
    });
  }

  const searchInp = container.querySelector('#inp-kbpi-cat-search');
  if (searchInp) {
    searchInp.addEventListener('input', () => {
      const cursor = searchInp.selectionStart;
      guideUiState.searchQuery = searchInp.value;
      refreshKbpiBrandScanGuidePanel({
        quotaDatabase,
        checkedKbpiSeqs,
        onScanBrands,
        onBulkCategoryExp,
        onSyncFromSheet,
        onPushToSheet
      });
      const nextInp = document.getElementById('inp-kbpi-cat-search');
      if (nextInp) {
        nextInp.focus();
        if (typeof cursor === 'number') nextInp.setSelectionRange(cursor, cursor);
      }
    });
  }

  const syncCb = container.querySelector('#chk-kbpi-guide-sync-sheet');
  if (syncCb) {
    syncCb.addEventListener('change', () => {
      guideUiState.autoSyncOnToggle = Boolean(syncCb.checked);
    });
  }

  container.querySelectorAll('[data-exp-filter]').forEach(pill => {
    pill.addEventListener('click', () => {
      guideUiState.expFilter = pill.getAttribute('data-exp-filter') || 'all';
      refreshKbpiBrandScanGuidePanel({
        quotaDatabase,
        checkedKbpiSeqs,
        onScanBrands,
        onBulkCategoryExp,
        onSyncFromSheet,
        onPushToSheet
      });
    });
  });

  const btnAllYes = container.querySelector('#btn-kbpi-bulk-all-yes');
  if (btnAllYes && typeof onBulkCategoryExp === 'function') {
    btnAllYes.addEventListener('click', () => {
      onBulkCategoryExp({
        mode: 'all',
        purchaseExp: '있음',
        targetSeqs: getTargetSeqArray(),
        syncSheet: guideUiState.autoSyncOnToggle
      });
    });
  }

  const btnAllNone = container.querySelector('#btn-kbpi-bulk-all-none');
  if (btnAllNone && typeof onBulkCategoryExp === 'function') {
    btnAllNone.addEventListener('click', () => {
      onBulkCategoryExp({
        mode: 'all',
        purchaseExp: '없음',
        targetSeqs: getTargetSeqArray(),
        syncSheet: guideUiState.autoSyncOnToggle
      });
    });
  }

  const btnAutoRec = container.querySelector('#btn-kbpi-bulk-auto-rec');
  if (btnAutoRec && typeof onBulkCategoryExp === 'function') {
    btnAutoRec.addEventListener('click', () => {
      onBulkCategoryExp({
        mode: 'auto_recommend',
        targetSeqs: getTargetSeqArray(),
        syncSheet: guideUiState.autoSyncOnToggle
      });
    });
  }

  container.querySelectorAll('.kbpi-exp-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const catName = btn.getAttribute('data-cat-name') || '';
      const expVal = btn.getAttribute('data-exp-val') || '있음';
      if (catName && typeof onBulkCategoryExp === 'function') {
        onBulkCategoryExp({
          mode: 'category',
          categoryName: catName,
          purchaseExp: expVal,
          targetSeqs: getTargetSeqArray(),
          syncSheet: guideUiState.autoSyncOnToggle
        });
      }
    });
  });

  container.querySelectorAll('.kbpi-cat-rate-sel').forEach(sel => {
    sel.addEventListener('change', () => {
      const catName = sel.getAttribute('data-cat-rate-name') || '';
      const val = sel.value;
      if (catName && val !== '' && typeof onBulkCategoryExp === 'function') {
        onBulkCategoryExp({
          mode: 'category_rate',
          categoryName: catName,
          yesRate: Number(val),
          targetSeqs: getTargetSeqArray(),
          syncSheet: guideUiState.autoSyncOnToggle
        });
      }
    });
  });
}

export function renderKmacKbpiBlueprint(data = {}, {
  campId = '',
  quotaDatabase = [],
  checkedKbpiSeqs = new Set(),
  blueprintStageGrid,
  badgeMasterStatus,
  btnSaveBaseline,
  onScanBrands = null,
  onBulkCategoryExp = null,
  onSyncFromSheet = null,
  onPushToSheet = null,
  onInspectHtml = null
} = {}) {
  const policy = {
    ...DEFAULT_KBPI_UI_POLICY,
    ...(data.policy || {})
  };
  const sheetUrl = data.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/16XEpH7ru9A3eBpEHQqYm3cd3sMUWNBxqD-1tXoCR8Hg/edit';
  const htmlReportUrl = campId ? `/api/campaigns/${encodeURIComponent(campId)}/kbpi-html-report` : '#';
  const totalRespCnt = Array.isArray(quotaDatabase) ? quotaDatabase.length : 150;
  const accountLabel = data.loginId || (quotaDatabase[0]?.loginId) || '5911000005645';
  const activeRateCatCnt = policy.categoryRateOverrides ? Object.keys(policy.categoryRateOverrides).length : 237;

  const groupNav = document.querySelector('.blueprint-group-nav-container');
  const presetGroup = document.querySelector('.blueprint-preset-group');
  const templatePicker = document.querySelector('.blueprint-template-picker');
  const step2JumpLabel = document.getElementById('quick-jump-step2-label');
  const step2TitleEl = document.querySelector('#section-master-blueprint .step-card-title');
  const step2SubEl = document.querySelector('.blueprint-header-subtitle');

  if (groupNav) groupNav.classList.add('hidden');
  if (presetGroup) presetGroup.classList.add('hidden');
  if (templatePicker) templatePicker.classList.add('hidden');
  if (step2JumpLabel) {
    step2JumpLabel.innerHTML = '<i class="fa-solid fa-sliders"></i> 브랜드 스캔 &amp; K-BPI 응답 가이드';
  }
  if (step2TitleEl) {
    step2TitleEl.textContent = '2027년 K-BPI 출제 브랜드 스캔(있음/없음) & 전 문항 응답 가이드라인';
  }
  if (step2SubEl) {
    step2SubEl.textContent = `${totalRespCnt}명 신상명세·조사구 등록 · 시트 [비중설정] 탭 품목별 구입경험 연동 · DQ1(생성형AI·신문잡지 제외 랜덤 2개) · ZQ1~ZQ5 시트 연동 · ZQ6(없다) 안전 대기를 통합 관리합니다.`;
  }
  if (badgeMasterStatus) {
    badgeMasterStatus.className = 'badge-status badge-blueprint ready';
    badgeMasterStatus.innerHTML = `<i class="fa-solid fa-circle-check"></i> K-BPI v3.5 실측 엔진 활성 (${totalRespCnt}명 · [비중설정] ${activeRateCatCnt}종 연동 · 1인당 ~${Number(policy.targetLoiMinutes ?? 7)}분 자연 페이싱)`;
  }
  if (btnSaveBaseline) {
    btnSaveBaseline.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> K-BPI 응답 가이드 저장';
  }

  if (!blueprintStageGrid) return policy;
  blueprintStageGrid.className = 'kbpi-blueprint-wrap';

  const KBPI_OFFICE_META_MAP = {
    '6802000011999': { dist: '구로구', office: '구로구청', dongCnt: 16, incheonDist: '남동구', incheonOffice: '인천광역시청' },
    '6801000002586': { dist: '송파구', office: '송파구청', dongCnt: 27, incheonDist: '남동구', incheonOffice: '인천광역시청' },
    '6703000004357': { dist: '구로·강서·양천구', office: '구로·강서·양천구청', dongCnt: 54, incheonDist: '부평·남동구', incheonOffice: '부평구청·인천광역시청' },
    '6509000006982': { dist: '광진구(4개동)', office: '광진구청', dongCnt: 4, incheonDist: '서구(4개동)', incheonOffice: '인천 서구청' },
    '5904000000069': { dist: '은평구(4개동)', office: '은평구청', dongCnt: 4, incheonDist: '해당없음', incheonOffice: '해당없음' },
    '6211000006994': { dist: '서대문구(4개동)', office: '서대문구청', dongCnt: 4, incheonDist: '연수구(2개동)', incheonOffice: '인천 연수구청' },
    '6701000000235': { dist: '서울(CAPI 위치확인 보존)', office: 'CAPI 저장 위치 보존', dongCnt: 4, incheonDist: '해당없음', incheonOffice: '해당없음' },
    '6810000003425': { dist: '서울(CAPI 위치확인 보존)', office: 'CAPI 저장 위치 보존', dongCnt: 4, incheonDist: '해당없음', incheonOffice: '해당없음' },
    '6202000002855': { dist: '노원구(4개동)', office: '노원역', dongCnt: 4, incheonDist: '해당없음', incheonOffice: '해당없음' }
  };
  const seoulOfficeMeta = KBPI_OFFICE_META_MAP[accountLabel]
    || { dist: '노원구', office: '노원구청', dongCnt: 19, incheonDist: '남동구', incheonOffice: '인천광역시청' };

  blueprintStageGrid.innerHTML = `
    <div class="kbpi-guide-grid">
      <!-- 카드 0: 출제 브랜드 스캔 & 구입경험(있음/없음) 선택 가이드 -->
      <div id="kbpi-brand-scan-guide-panel" class="kbpi-guide-card kbpi-guide-card-wide kbpi-scan-guide-card"></div>

      <!-- 카드 1: 진입 · 신상명세 · 조사구 · 후반부 DQ1/ZQ1~ZQ6 규칙 -->
      <div class="kbpi-guide-card">
        <div class="kbpi-card-head">
          <span class="kbpi-step-pill">STAGE 1</span>
          <h3 class="kbpi-card-title">신상명세 ${totalRespCnt}건 · 조사구(${seoulOfficeMeta.dist}/${seoulOfficeMeta.incheonDist}) · 후반부 DQ1 &amp; ZQ1~ZQ6</h3>
        </div>
        <ul class="kbpi-rule-list">
          <li><strong>신상명세 ${totalRespCnt}명 &amp; 조사지역(M_CHECK · GP1):</strong> <code>${escapeHtml(accountLabel)}</code> 시트 ${totalRespCnt}명 자동 등록(<code>[응답자 확인]</code> 통과) · <code>서울=${seoulOfficeMeta.dist}</code>(${seoulOfficeMeta.office} GPS) / <code>인천=${seoulOfficeMeta.incheonDist}</code>(${seoulOfficeMeta.incheonOffice} GPS) · <code>SQ1</code> 전원 <strong>"없다"</strong></li>
          <li><strong>3.1 정보 습득 경로 (DQ1, 2개 복수선택):</strong> <strong><code>생성형 AI</code> · <code>신문/잡지/카탈로그</code> · <code>기타</code>를 제외</strong>한 나머지 7개 보기 중 <strong>랜덤 2개 자동 선택</strong></li>
          <li><strong>3.2 배경변인 (ZQ1~ZQ5_2):</strong> 구글 스프레드시트의 <strong><code>학력 · 직업 · 가구소득 · 결혼여부 · 가족수 · 자녀수</code></strong> 컬럼 값과 1:1 매칭하여 자동 선택 (1인가구 시 자녀수 <code>해당사항 없음</code> 자동 보정)</li>
          <li><strong>3.3 패널 가입 의향 (ZQ6) &amp; ~${Number(policy.targetLoiMinutes ?? 7)}분 자연 페이싱:</strong> 문항 난이도별 랜덤 대기 간격으로 <strong>1인당 평균 약 ${Number(policy.targetLoiMinutes ?? 7)}분(±40초)</strong> 소요 (STEP 3 안전대기 체크 시 <code>ZQ6</code> 직전 정지 / 해제 시 <strong>100% 최종 완료 자동 제출</strong>)</li>
        </ul>
      </div>

      <!-- 카드 2: 문항 1~8 브랜드 인지도 및 확장 매트릭스 정합성 -->
      <div class="kbpi-guide-card">
        <div class="kbpi-card-head">
          <span class="kbpi-step-pill">STAGE 2</span>
          <h3 class="kbpi-card-title">문항 1 ~ 8 대중 인지도 순 브랜드 상기 · 100+ 다중어투 형용사 · 최초상기 고정 규칙</h3>
        </div>
        <ul class="kbpi-rule-list">
          <li><strong>문항 1·2 (250개 전 산업군 대중 인지도 순 상기 &amp; 단종·영세 배제):</strong> 보편적 대중 인지도 순위(예: 베이커리 <code>파리바게뜨 ➔ 뚜레쥬르 ➔ 성심당</code>, 배달앱 <code>배달의민족 ➔ 쿠팡이츠 ➔ 요기요</code>)로 <code>1-1(최초상기)~1-4</code> 및 보조인지도를 자연스럽게 선택</li>
          <li><strong>문항 3-12 &amp; 6-1 (전 산업군 맞춤형 형용사 &amp; 39개 업종별 추천이유):</strong> 업종별 연상어와 제품 특성에 맞는 추천사유(식품=맛/풍미, 공산품·서비스=성능/내구성/편의성 완전 분리)를 8종 다중 어투로 자동 변주</li>
          <li><strong>문항 4(최근구입) · 문항 5(향후선호) = 무조건 '최초상기 브랜드' 고정:</strong> 구입경험 <code>있음</code> 시 문항 3에서 최초상기 브랜드 열의 이용경험('예')·호감 태도를 보장하고, <strong>문항 4와 문항 5 모두 문항 1-1 최초상기 브랜드를 100% 무조건 선택</strong></li>
          <li><strong>구입경험 '없음' 절대 규칙:</strong> 가이드/시트에서 <code>없음</code> 지정 시 <code>11번 태도</code> <code>1·2·3번</code>만 선택(<code>4·5번</code> 금지) + <code>6-2</code> 직접추천 배제 + <code>13번</code> '아니오' + <code>문항 4·5</code> '없음'</li>
        </ul>
      </div>

      <!-- 카드 3: 세부 비율 · 정지 지점 · 채널 설정 컨트롤 -->
      <div class="kbpi-guide-card kbpi-guide-card-wide">
        <div class="kbpi-card-head kbpi-card-head-between">
          <div class="flex-center-gap-8">
            <span class="kbpi-step-pill step-tunable">STAGE 3</span>
            <h3 class="kbpi-card-title">세부 확률 · 단건검증 정지 지점 · 1인당 소요시간(LOI) · 구입 채널 설정</h3>
          </div>
          <div class="flex-center-gap-8">
            <button type="button" id="btn-kbpi-inspect-html" class="btn-pill btn-pill-secondary btn-pill-small">
              <i class="fa-solid fa-microscope text-primary-color"></i> 전 문항 HTML·구조 정밀 추출
            </button>
            <a id="link-kbpi-download-html" href="${escapeHtml(htmlReportUrl)}" class="btn-pill btn-pill-secondary btn-pill-small">
              <i class="fa-solid fa-file-arrow-down text-primary-color"></i> HTML 분석 JSON 다운로드
            </a>
            <a href="${escapeHtml(sheetUrl)}" target="_blank" rel="noopener noreferrer" class="btn-pill btn-pill-secondary btn-pill-small">
              <i class="fa-solid fa-table text-success-color"></i> 구글 시트 열기
            </a>
            <button type="button" id="btn-kbpi-pull-sheet" class="btn-pill btn-pill-secondary btn-pill-small">
              <i class="fa-solid fa-cloud-arrow-down text-primary-color"></i> 시트 설정 불러오기
            </button>
            <button type="button" id="btn-kbpi-push-sheet" class="btn-pill btn-pill-secondary btn-pill-small">
              <i class="fa-solid fa-cloud-arrow-up"></i> 시트로 내보내기
            </button>
          </div>
        </div>

        <div class="kbpi-controls-grid">
          <div class="form-group">
            <label class="figma-label font-bold" for="sel-kbpi-pilot-stop">파일럿(단건 검증) 정지 지점</label>
            <select id="sel-kbpi-pilot-stop" class="figma-select">
              <option value="FINAL_GATE" ${(!policy.pilotStopAtStep || policy.pilotStopAtStep === 'FINAL_GATE') ? 'selected' : ''}>전 품목 + DQ1 + ZQ1~ZQ6('없다') 응답 후 완료 직전(99%) 정지 (권장)</option>
              <option value="Q4" ${policy.pilotStopAtStep === 'Q4' ? 'selected' : ''}>품목 [문항 4] 도달 시 일시 정지</option>
              <option value="SCAN_BRANDS" ${policy.pilotStopAtStep === 'SCAN_BRANDS' ? 'selected' : ''}>신상명세 등록 + 출제 브랜드 스캔 직후 정지</option>
            </select>
          </div>

          <div class="form-group">
            <label class="figma-label font-bold" for="num-kbpi-target-loi">1인당 목표 설문 소요시간 (분) — 문항별 랜덤 분산 (기본: 7분)</label>
            <input type="number" id="num-kbpi-target-loi" class="figma-input" min="0" max="30" step="0.5" value="${Number(policy.targetLoiMinutes ?? 7)}" />
          </div>

          <div class="form-group">
            <label class="figma-label font-bold" for="num-kbpi-purchase-rate">[비중설정] 시트 미등록 품목 기본 '있음' 폴백 비율 (%)</label>
            <input type="number" id="num-kbpi-purchase-rate" class="figma-input" min="0" max="100" step="5" value="${Number(policy.purchaseYesRate ?? 90)}" />
          </div>

          <div class="form-group">
            <label class="figma-label font-bold" for="num-kbpi-q6-no-rate">문항 6 &amp; 6-3 '아니오' 응답 비율 (%) (가이드: 80%)</label>
            <input type="number" id="num-kbpi-q6-no-rate" class="figma-input" min="0" max="100" step="5" value="${Number(policy.q6NoRate ?? 80)}" />
          </div>

          <div class="form-group">
            <label class="figma-label font-bold" for="num-kbpi-q1-4-rate">문항 1-4 추가 브랜드 기재 비율 (%) (나머지 '없음' 체크)</label>
            <input type="number" id="num-kbpi-q1-4-rate" class="figma-input" min="0" max="100" step="5" value="${Number(policy.unaided4thBrandRate ?? 35)}" />
          </div>

          <div class="form-group kbpi-span-2">
            <label class="figma-label font-bold" for="inp-kbpi-food-channels">문항 4-1 식음료 · 생활소비재 구입 채널 풀 (쉼표 구분 — 서비스·병원·금융 등은 업종별 전용 채널 자동 적용)</label>
            <input type="text" id="inp-kbpi-food-channels" class="figma-input" value="${escapeHtml(policy.customFoodLivingChannels || DEFAULT_KBPI_UI_POLICY.customFoodLivingChannels)}" />
          </div>

          <div class="form-group">
            <label class="custom-cb-label mt-6">
              <input type="checkbox" id="chk-kbpi-teen-guard" ${policy.teenAutoNoneUnfitCategories !== false ? 'checked' : ''} />
              <span>연령·성별 비적합 품목(10대 사이버대학·신용카드·렌터카·주류·대형가전 등) 시트 미지정 시 자동 '없음' 보정</span>
            </label>
          </div>

          <div class="form-group">
            <label class="custom-cb-label mt-6">
              <input type="checkbox" id="chk-kbpi-auto-sheet" ${policy.autoSyncGoogleSheet !== false ? 'checked' : ''} />
              <span>실행 직후 구글 시트(진행상태 · 배경변인 · 조사구/동 · 출제 전 품목 브랜드N · 구입경험N) 실시간 자동 기입</span>
            </label>
          </div>

          <div class="form-group kbpi-span-2">
            <label class="figma-label font-bold" for="inp-kbpi-proxy-server">국내(서울 리전) 프록시 경유 주소 (선택 — 서울 리전 VM에서 직접 구동 시 비워둠)</label>
            <input type="text" id="inp-kbpi-proxy-server" class="figma-input font-mono" placeholder="예: http://10.178.0.3:8888 (서울 VM 직접 구동 시 공란)" value="${escapeHtml(policy.proxyServer || '')}" />
          </div>
        </div>
      </div>
    </div>
  `;

  refreshKbpiBrandScanGuidePanel({
    quotaDatabase,
    checkedKbpiSeqs,
    onScanBrands,
    onBulkCategoryExp,
    onSyncFromSheet,
    onPushToSheet
  });

  const btnInspect = document.getElementById('btn-kbpi-inspect-html');
  if (btnInspect && typeof onInspectHtml === 'function') {
    btnInspect.addEventListener('click', () => onInspectHtml());
  }
  const btnPull = document.getElementById('btn-kbpi-pull-sheet');
  if (btnPull && typeof onSyncFromSheet === 'function') {
    btnPull.addEventListener('click', () => onSyncFromSheet());
  }
  const btnPush = document.getElementById('btn-kbpi-push-sheet');
  if (btnPush && typeof onPushToSheet === 'function') {
    btnPush.addEventListener('click', () => onPushToSheet());
  }

  return policy;
}

export function collectKmacKbpiPolicyFromDom(fallback = {}) {
  const pilotStopEl = document.getElementById('sel-kbpi-pilot-stop');
  const targetLoiEl = document.getElementById('num-kbpi-target-loi');
  const purchaseRateEl = document.getElementById('num-kbpi-purchase-rate');
  const q6NoRateEl = document.getElementById('num-kbpi-q6-no-rate');
  const q14RateEl = document.getElementById('num-kbpi-q1-4-rate');
  const foodChEl = document.getElementById('inp-kbpi-food-channels');
  const teenGuardEl = document.getElementById('chk-kbpi-teen-guard');
  const autoSheetEl = document.getElementById('chk-kbpi-auto-sheet');
  const proxyEl = document.getElementById('inp-kbpi-proxy-server');

  return {
    ...DEFAULT_KBPI_UI_POLICY,
    ...fallback,
    pilotStopAtStep: pilotStopEl ? pilotStopEl.value : (fallback.pilotStopAtStep || 'FINAL_GATE'),
    targetLoiMinutes: targetLoiEl && targetLoiEl.value !== '' ? Number(targetLoiEl.value) : Number(fallback.targetLoiMinutes ?? 7),
    purchaseYesRate: purchaseRateEl ? Number(purchaseRateEl.value) : Number(fallback.purchaseYesRate ?? 90),
    q6NoRate: q6NoRateEl ? Number(q6NoRateEl.value) : Number(fallback.q6NoRate ?? 80),
    unaided4thBrandRate: q14RateEl ? Number(q14RateEl.value) : Number(fallback.unaided4thBrandRate ?? 35),
    customFoodLivingChannels: foodChEl ? foodChEl.value.trim() : (fallback.customFoodLivingChannels || DEFAULT_KBPI_UI_POLICY.customFoodLivingChannels),
    teenAutoNoneUnfitCategories: teenGuardEl ? Boolean(teenGuardEl.checked) : (fallback.teenAutoNoneUnfitCategories !== false),
    autoSyncGoogleSheet: autoSheetEl ? Boolean(autoSheetEl.checked) : (fallback.autoSyncGoogleSheet !== false),
    proxyServer: proxyEl ? proxyEl.value.trim() : (fallback.proxyServer || '')
  };
}
