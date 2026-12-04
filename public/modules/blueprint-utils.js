// 블루프린트/쿼터 공통 유틸리티 모듈

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getBadgeClass(type) {
  switch (type) {
    case 'bind': return 'badge-tag-bind';
    case 'tunable': return 'badge-tag-tunable';
    case 'fixed': return 'badge-tag-fixed';
    case 'jitter': return 'badge-tag-jitter';
    default: return 'badge-tag-tunable';
  }
}

export function getBadgeLabel(type) {
  switch (type) {
    case 'bind': return '<i class="fa-solid fa-link"></i> 쿼터 자동바인딩';
    case 'tunable': return '<i class="fa-solid fa-sliders"></i> 설정 변경가능';
    case 'fixed': return '<i class="fa-solid fa-lock"></i> 필수 고정값';
    case 'jitter': return '<i class="fa-solid fa-shuffle"></i> 점포별 자동분산';
    default: return '설정 가능';
  }
}

/**
 * STEP 2 마스터 블루프린트 상단 헤더 및 Kstat 전용 컨트롤(식품/공산/음식점 3대 그룹 탭, 프리셋, 템플릿 선택기)
 * 노출/숨김 상태를 모든 설문 유형에서 일관되게 제어합니다.
 * - 산림·정원산업조사, 에너지 수송 조사 등 비-Kstat 설문에서 전통시장 탭이 노출되는 셀렉터 누수 버그 원천 차단
 */
export function configureStep2Header({
  showKstatGroups = false,
  showPresets = false,
  showTemplatePicker = false,
  showLegend = false,
  stepTitle = '',
  stepSubtitle = ''
} = {}) {
  if (typeof document === 'undefined') return;

  const toggleEl = (selector, visible, displayWhenShown = '') => {
    const el = document.querySelector(selector);
    if (!el) return;
    if (visible) {
      el.classList.remove('hidden', 'd-none');
      el.style.display = displayWhenShown;
    } else {
      el.classList.add('hidden');
      el.style.display = 'none';
    }
  };

  toggleEl('.blueprint-group-nav-container', showKstatGroups, '');
  toggleEl('.blueprint-preset-group', showPresets, '');
  toggleEl('.blueprint-template-picker', showTemplatePicker, '');
  toggleEl('.blueprint-legend-inline', showLegend, '');

  const presetBtns = document.querySelectorAll(
    '#btn-preset-standard, #btn-preset-growth, #btn-preset-traditional, #btn-preset-rotation, #btn-import-campaign-baseline, #btn-copy-to-all-groups'
  );
  presetBtns.forEach((btn) => {
    if (!btn) return;
    btn.style.display = showPresets ? '' : 'none';
  });

  if (stepTitle) {
    const titleEl = document.querySelector('#section-master-blueprint .step-card-title');
    if (titleEl) titleEl.textContent = stepTitle;
  }

  if (stepSubtitle) {
    const subEl = document.querySelector('.blueprint-header-subtitle');
    if (subEl) subEl.textContent = stepSubtitle;
  }
}
