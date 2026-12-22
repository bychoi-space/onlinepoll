import { escapeHtml, getBadgeClass, getBadgeLabel } from './blueprint-utils.js';

export function renderKonaBlueprint(data, { badgeMasterStatus, btnSaveBaseline, blueprintStageGrid, hasCampaignContext = false, quotaCount = 0 } = {}) {
  const bpSection = document.getElementById('section-master-blueprint');
  if (bpSection && (!hasCampaignContext || quotaCount > 0)) {
    bpSection.classList.remove('hidden');
    bpSection.style.display = 'block';
  }

  const groupNav = document.querySelector('.blueprint-group-nav-container');
  if (groupNav) groupNav.style.display = 'none';

  const presetGroup = document.querySelector('.blueprint-preset-group');
  if (presetGroup) presetGroup.style.display = 'none';

  const tplPicker = document.querySelector('.blueprint-template-picker');
  if (tplPicker) tplPicker.style.display = 'none';

  const legendWrap = document.querySelector('.blueprint-legend-inline');
  if (legendWrap) legendWrap.style.display = 'none';

  const titleEl = document.querySelector('#section-master-blueprint .step-card-title');
  if (titleEl) titleEl.textContent = '화성특례시 만족도 청소년 설문조사 기준점 및 응답 규칙 (40문항 / 하위 포함 53단계)';

  const subtitleEl = document.querySelector('#section-master-blueprint .blueprint-header-subtitle');
  if (subtitleEl) subtitleEl.textContent = '코나체인 리서치 청소년 설문(Event 2085)의 문항별 확률 분포, 조건부 분기 및 제출 직전 스크린샷 캡처 규칙이 탑재되어 있습니다.';

  if (badgeMasterStatus) {
    badgeMasterStatus.innerHTML = '<i class="fa-solid fa-camera"></i> 40문항 규칙 &amp; 제출 직전 캡처 활성';
    badgeMasterStatus.className = 'badge-status badge-blueprint ready';
  }

  if (btnSaveBaseline) {
    btnSaveBaseline.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> 청소년 설문 기준 가이드 저장';
  }

  if (!blueprintStageGrid) return;
  const stages = data.blueprint?.stages || [];
  blueprintStageGrid.innerHTML = stages.map(st => `
    <section class="blueprint-card">
      <div class="blueprint-card-header">
        <div class="blueprint-card-title-group">
          <span class="blueprint-step-pill">${escapeHtml(st.step)}</span>
          <h3 class="blueprint-stage-title">${escapeHtml(st.title)}</h3>
        </div>
        <div class="blueprint-card-badge-group">
          <span class="blueprint-asp-tag font-mono">${escapeHtml(st.aspFile || '')}</span>
          <span class="${getBadgeClass(st.badge)}">${getBadgeLabel(st.badge)}</span>
        </div>
      </div>
      <div class="blueprint-stage-desc">${escapeHtml(st.description || '')}</div>
      <div class="blueprint-field-list">
        ${(st.fields || []).map(f => `
          <div class="blueprint-field-item">
            <div class="blueprint-field-top">
              <span class="blueprint-field-code font-mono">${escapeHtml(f.id)}</span>
              <span class="blueprint-field-label font-bold">${escapeHtml(f.label)}</span>
            </div>
            <div class="blueprint-field-rule text-dim font-caption mt-4">${escapeHtml(f.rule || '')}</div>
          </div>
        `).join('')}
      </div>
    </section>
  `).join('');
}

export function renderHrcEnergyBlueprint(data, {
  badgeMasterStatus,
  btnSaveBaseline,
  blueprintStageGrid,
  hasCampaignContext = false,
  quotaCount = 0,
  energySector = ''
} = {}) {
  const bpSection = document.getElementById('section-master-blueprint');
  if (bpSection && (!hasCampaignContext || quotaCount > 0)) {
    bpSection.classList.remove('hidden');
    bpSection.style.display = 'block';
  }

  const groupNav = document.querySelector('.blueprint-group-nav-container');
  if (groupNav) groupNav.style.display = 'none';

  const presetGroup = document.querySelector('.blueprint-preset-group');
  if (presetGroup) presetGroup.style.display = 'none';

  const tplPicker = document.querySelector('.blueprint-template-picker');
  if (tplPicker) tplPicker.style.display = 'none';

  const legendWrap = document.querySelector('.blueprint-legend-inline');
  if (legendWrap) legendWrap.style.display = 'none';

  const isCommercial = (energySector === 'commercial' || data?.energySector === 'commercial');
  const pol = data?.policy || {};
  const pacingMode = String(pol.pacingMode || 'human').toLowerCase() === 'fast' ? 'fast' : 'human';
  const buildingLoi = Number.isFinite(Number(pol.buildingTargetLoiMinutes)) ? Number(pol.buildingTargetLoiMinutes) : 5.5;
  const commercialLoi = Number.isFinite(Number(pol.commercialTargetLoiMinutes)) ? Number(pol.commercialTargetLoiMinutes) : 3.5;
  const bldgMinRange = Number(pol.buildingMinLoiMinutes);
  const bldgMaxRange = Number(pol.buildingMaxLoiMinutes);
  const hasBldgCustomRange =
    !isCommercial &&
    Number.isFinite(bldgMinRange) &&
    Number.isFinite(bldgMaxRange) &&
    bldgMaxRange > bldgMinRange &&
    Math.abs(buildingLoi - ((bldgMinRange + bldgMaxRange) / 2)) <= 0.4;
  const delayMinSec = Number.isFinite(Number(pol.interSurveyDelayMinSec)) ? Number(pol.interSurveyDelayMinSec) : 8;
  const delayMaxSec = Number.isFinite(Number(pol.interSurveyDelayMaxSec)) ? Number(pol.interSurveyDelayMaxSec) : 18;
  const activeLoiLabel = pacingMode === 'fast'
    ? '고속 입력(0분)'
    : (hasBldgCustomRange
      ? `건별 ${bldgMinRange}~${bldgMaxRange}분 차등 분산 페이싱`
      : `분산 페이싱 약 ${isCommercial ? commercialLoi : buildingLoi}분`);

  const titleEl = document.querySelector('#section-master-blueprint .step-card-title');
  if (titleEl) {
    titleEl.textContent = isCommercial
      ? '2025년 기준 에너지총조사 [상업·공공 사업체 부문] 구글시트 연동 엔지니어링 응답 가이드 & 분산 페이싱'
      : '2025년 기준 에너지총조사 [건물 부문] 구글시트 연동 엔지니어링 응답 가이드 & 분산 페이싱';
  }

  const subtitleEl = document.querySelector('#section-master-blueprint .blueprint-header-subtitle');
  if (subtitleEl) subtitleEl.textContent = '한국리서치 TAPI(2026-89-0342C) 구글시트 가이드 연동, 연면적·업종·용도별 엔지니어링 부하 산출 및 문항 난이도 가중 랜덤 분산 페이싱 규칙입니다.';

  if (badgeMasterStatus) {
    badgeMasterStatus.innerHTML = `<i class="fa-solid fa-shield-halved"></i> 구글시트 연동 · ${escapeHtml(activeLoiLabel)} · 신세계 5천원 8종 서명 활성`;
    badgeMasterStatus.className = 'badge-status badge-blueprint ready';
  }

  if (btnSaveBaseline) {
    btnSaveBaseline.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> 에너지총조사 응답 규칙 저장';
  }

  if (!blueprintStageGrid) return;
  const stages = data.blueprint?.stages || [];
  const gsheetUrl = data.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1YW66qD-j8OHC7NyNWItVhmFDWBmt5jsOwSTOEr7wtm0/edit?gid=1994985141#gid=1994985141';
  const policyBannerHtml = `
    <section class="blueprint-card full-width-card" style="grid-column: 1 / -1; width: 100%; border: 1px solid rgba(16, 185, 129, 0.45); background: rgba(16, 185, 129, 0.06);">
      <div class="blueprint-card-header">
        <div class="blueprint-card-title-group">
          <span class="blueprint-step-pill" style="background: rgba(16, 185, 129, 0.2); color: #34d399;"><i class="fa-solid fa-shield-halved"></i> 핵심 보호 · 시트 연동 · 분산 페이싱 규칙</span>
          <h3 class="blueprint-stage-title">에너지총조사 [${isCommercial ? '상업·공공 사업체' : '건물'} 부문] 4대 절대 준수 &amp; 문항 난이도 가중 분산 페이싱 설정</h3>
        </div>
        <div style="display: flex; align-items: center; gap: 8px;">
          <a href="${escapeHtml(gsheetUrl)}" target="_blank" rel="noopener noreferrer" class="btn-pill btn-pill-secondary btn-pill-small font-bold" style="text-decoration: none;">
            <i class="fa-solid fa-table text-success"></i> 구글 스프레드시트 열기
          </a>
          <span class="badge-status success"><i class="fa-solid fa-stopwatch"></i> ${escapeHtml(activeLoiLabel)}</span>
        </div>
      </div>
      <div class="p-14" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; border-bottom: 1px dashed rgba(148, 163, 184, 0.28);">
        <div class="form-group mb-0">
          <label class="figma-label font-bold" for="sel-hrc-pacing-mode">설문 입력 속도(분산 페이싱) 모드</label>
          <select id="sel-hrc-pacing-mode" class="figma-select w-full">
            <option value="human" ${pacingMode !== 'fast' ? 'selected' : ''}>문항 난이도 가중 · 슬롯별 차등 랜덤 분산 페이싱 (권장)</option>
            <option value="fast" ${pacingMode === 'fast' ? 'selected' : ''}>고속 입력 모드 (추가 대기 없음 · 0분)</option>
          </select>
        </div>
        <div class="form-group mb-0">
          <label class="figma-label font-bold" for="num-hrc-building-loi">건물 부문(Survey4) 건당 목표 시간(분)</label>
          <input type="number" id="num-hrc-building-loi" class="figma-input w-full" min="0" max="25" step="0.5" value="${buildingLoi}" />
          <div class="font-caption text-dim mt-4">${hasBldgCustomRange ? `설문마다 서로 다르게 약 ${bldgMinRange}분~${bldgMaxRange}분 범위 차등 분산 (평균 ${buildingLoi}분)` : '기본 5.5분 (건별 약 4분 45초~6분 15초 자연 분산)'}</div>
        </div>
        <div class="form-group mb-0">
          <label class="figma-label font-bold" for="num-hrc-commercial-loi">상업·공공 사업체(Survey2) 건당 목표 시간(분)</label>
          <input type="number" id="num-hrc-commercial-loi" class="figma-input w-full" min="0" max="25" step="0.5" value="${commercialLoi}" />
          <div class="font-caption text-dim mt-4">기본 3.5분 (건별 약 3분 00초~4분 00초 자연 분산)</div>
        </div>
        <div class="form-group mb-0">
          <label class="figma-label font-bold">연속 배치 시 슬롯 간 랜덤 쿨다운(초)</label>
          <div style="display: flex; align-items: center; gap: 6px;">
            <input type="number" id="num-hrc-delay-min" class="figma-input w-full" min="0" max="120" step="1" value="${delayMinSec}" aria-label="최소 대기 초" />
            <span class="text-dim">~</span>
            <input type="number" id="num-hrc-delay-max" class="figma-input w-full" min="0" max="180" step="1" value="${delayMaxSec}" aria-label="최대 대기 초" />
          </div>
          <div class="font-caption text-dim mt-4">12개월 고지서·설비 표에 더 길게, 단순 문항에 짧게 가중 분배</div>
        </div>
      </div>
      <div class="p-14" style="display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 12px;">
        <div class="assoc-rule-box mb-0">
          <strong class="text-success"><i class="fa-solid fa-table-columns"></i> 1. 구글시트 M~U열 엔지니어링 가이드 100% 연동</strong>
          <div class="font-caption text-dim mt-4">SQ12(건물명/없음), A5-1~3(공조·민간/공공 온도), T41(입점), B1-1(설비·표준단위·연료·용량보정·모름), T71(신재생+비상발전기), C5-2(효율사업), D1(한전 실계약전력·기타 2~6%), D2(도시가스), D3(지역난방 Gcal)를 시트 기준으로 주입합니다.</div>
        </div>
        <div class="assoc-rule-box mb-0">
          <strong class="text-warning"><i class="fa-solid fa-ban"></i> 2. 기입력 보존 &amp; SMS/메일 발송 버튼 클릭 금지</strong>
          <div class="font-caption text-dim mt-4">[기본정보]의 문자/이메일 발송 버튼은 절대 클릭하지 않으며, 이미 현장에서 입력된 일반 문항 값은 안전하게 보존합니다. (91%/94% 대기 건 재개 시 중복 대기 자동 생략)</div>
        </div>
        <div class="assoc-rule-box mb-0">
          <strong class="text-primary-color"><i class="fa-solid fa-shuffle"></i> 3. 용도별 천장고·부하 다양성 &amp; 문항 난이도별 페이싱</strong>
          <div class="font-caption text-dim mt-4">12개월 전력·가스 고지서 표 및 열원설비 문항(가중치 2.45x), 계약전력·용도구성비(1.30x), 단순 객관식(0.42x)별로 체류시간을 비대칭 랜덤 배분하여 기계적 동일 시간 패턴을 원천 방지합니다.</div>
        </div>
        <div class="assoc-rule-box mb-0">
          <strong style="color: #8b5cf6;"><i class="fa-solid fa-signature"></i> 4. [답례품 지급] 신세계 5,000원 &amp; 50~70대 남성 8종 필체 서명</strong>
          <div class="font-caption text-dim mt-4">조사완료(100%) 시에만 [서명하기]에 진입해 <strong>신세계상품권 5,000원</strong>과 응답자 성명·연락처 기반 <strong>8종 필체(정자체·흘려쓰기·결재 싸인·단순 약식체)</strong> 서명을 저장합니다.</div>
        </div>
      </div>
    </section>
  `;

  blueprintStageGrid.innerHTML = policyBannerHtml + stages.map(st => `
    <section class="blueprint-card">
      <div class="blueprint-card-header">
        <div class="blueprint-card-title-group">
          <span class="blueprint-step-pill">${escapeHtml(st.step)}</span>
          <h3 class="blueprint-stage-title">${escapeHtml(st.title)}</h3>
        </div>
        <div class="blueprint-card-badge-group">
          <span class="blueprint-asp-tag font-mono">${escapeHtml(st.aspFile || '')}</span>
          <span class="${getBadgeClass(st.badge)}">${getBadgeLabel(st.badge)}</span>
        </div>
      </div>
      <div class="blueprint-stage-desc">${escapeHtml(st.description || '')}</div>
      <div class="blueprint-field-list">
        ${(st.fields || []).map(f => `
          <div class="blueprint-field-item">
            <div class="blueprint-field-top">
              <span class="blueprint-field-code font-mono">${escapeHtml(f.id)}</span>
              <span class="blueprint-field-label font-bold">${escapeHtml(f.label)}</span>
            </div>
            <div class="blueprint-field-rule text-dim font-caption mt-4">${escapeHtml(f.rule || f.value || '')}</div>
          </div>
        `).join('')}
      </div>
    </section>
  `).join('');
}

export function collectHrcEnergyPolicyFromDom(fallback = {}) {
  const modeEl = document.getElementById('sel-hrc-pacing-mode');
  const bldgLoiEl = document.getElementById('num-hrc-building-loi');
  const commLoiEl = document.getElementById('num-hrc-commercial-loi');
  const dlyMinEl = document.getElementById('num-hrc-delay-min');
  const dlyMaxEl = document.getElementById('num-hrc-delay-max');

  const bldgMin = bldgLoiEl && bldgLoiEl.value !== ''
    ? Math.max(0, Math.min(25, Number(bldgLoiEl.value)))
    : Number(fallback.buildingTargetLoiMinutes ?? 5.5);
  const commMin = commLoiEl && commLoiEl.value !== ''
    ? Math.max(0, Math.min(25, Number(commLoiEl.value)))
    : Number(fallback.commercialTargetLoiMinutes ?? 3.5);
  const minSec = dlyMinEl && dlyMinEl.value !== ''
    ? Math.max(0, Math.min(180, Number(dlyMinEl.value)))
    : Number(fallback.interSurveyDelayMinSec ?? 8);
  const maxSec = dlyMaxEl && dlyMaxEl.value !== ''
    ? Math.max(minSec, Math.min(300, Number(dlyMaxEl.value)))
    : Math.max(minSec, Number(fallback.interSurveyDelayMaxSec ?? 18));

  const nextPol = {
    preserveExistingInputs: true,
    prioritizeSelectedOverReplacement: true,
    ...fallback,
    pacingMode: modeEl ? modeEl.value : (fallback.pacingMode || 'human'),
    buildingTargetLoiMinutes: Number.isFinite(bldgMin) ? bldgMin : 5.5,
    commercialTargetLoiMinutes: Number.isFinite(commMin) ? commMin : 3.5,
    interSurveyDelayMinSec: Number.isFinite(minSec) ? minSec : 8,
    interSurveyDelayMaxSec: Number.isFinite(maxSec) ? maxSec : 18
  };
  if (
    Number.isFinite(Number(nextPol.buildingMinLoiMinutes)) &&
    Number.isFinite(Number(nextPol.buildingMaxLoiMinutes)) &&
    Math.abs(nextPol.buildingTargetLoiMinutes - ((Number(nextPol.buildingMinLoiMinutes) + Number(nextPol.buildingMaxLoiMinutes)) / 2)) > 0.4
  ) {
    delete nextPol.buildingMinLoiMinutes;
    delete nextPol.buildingMaxLoiMinutes;
  }
  return nextPol;
}

export function renderGallupReturnFarmBlueprint(data, {
  getCurrentCampaign,
  checkedGallupSeqs,
  badgeMasterStatus,
  btnSaveBaseline,
  blueprintStageGrid,
  triggerBatchRun,
  hasCampaignContext: explicitHasContext,
  quotaCount: explicitQuotaCount
}) {
  const currentCampaign = typeof getCurrentCampaign === 'function' ? getCurrentCampaign() : null;
  const hasCampaignContext = explicitHasContext !== undefined ? explicitHasContext : Boolean(currentCampaign);
  const quotaCount = explicitQuotaCount !== undefined ? explicitQuotaCount : (currentCampaign?.quotaDatabase?.length || 0);
  const bpSection = document.getElementById('section-master-blueprint');
  if (bpSection && (!hasCampaignContext || quotaCount > 0)) {
    bpSection.classList.remove('hidden');
    bpSection.style.display = 'block';
  }

  const groupNav = document.querySelector('.blueprint-group-nav-container');
  if (groupNav) groupNav.style.display = 'none';
  const presetGroup = document.querySelector('.blueprint-preset-group');
  if (presetGroup) presetGroup.style.display = 'none';
  const tplPicker = document.querySelector('.blueprint-template-picker');
  if (tplPicker) tplPicker.style.display = 'none';
  const legendWrap = document.querySelector('.blueprint-legend-inline');
  if (legendWrap) legendWrap.style.display = 'none';

  const titleEl = document.querySelector('#section-master-blueprint .step-card-title');
  if (titleEl) titleEl.textContent = '2026년 귀농귀촌 실태조사(귀농) · 4대 핵심 자동화 규칙 및 전자서명 필체 다변화 정책';

  const subtitleEl = document.querySelector('#section-master-blueprint .blueprint-header-subtitle');
  if (subtitleEl) subtitleEl.textContent = '1) 대상 지역(홍천군 10개 읍·면) 브라우저 GPS 강제 주입, 2) 방문기록 입력 검증 규칙 준수, 3) 답례품 인수증 전자서명 8종 필체 다변화, 4) 최종 제출 직전(Page 118) 안전 대기 정책입니다.';

  if (badgeMasterStatus) {
    badgeMasterStatus.innerHTML = '<i class="fa-solid fa-location-crosshairs"></i> 홍천군 GPS 주입 · 방문기록 검증 · 8종 전자서명 · Page 118 완료직전 정지 활성';
    badgeMasterStatus.className = 'badge-status badge-blueprint ready';
  }

  if (btnSaveBaseline) {
    btnSaveBaseline.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> 귀농실태조사 자동화 정책 저장';
  }

  if (!blueprintStageGrid) return;
  const qDb = currentCampaign?.quotaDatabase || [];
  const checkedCount = checkedGallupSeqs.size;
  const pol = data.policy || currentCampaign?.masterBaseline?.policy || {};
  const gsheetUrl = currentCampaign?.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Hoai6ggQWxNVTW5SyxEsvpNtMOlBO1z_ThmM6cZ6gRg/edit?gid=1470110969#gid=1470110969';

  blueprintStageGrid.innerHTML = `
    <section class="blueprint-card full-width-card globalri-step2-target-banner">
      <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px;">
        <div>
          <span class="blueprint-step-pill" style="background: #dbeafe; color: #1d4ed8; font-weight: 800;">
            <i class="fa-solid fa-shield-halved"></i> 한국갤럽 G-CAII (20263603) 4대 필수 자동화 검증 시스템
          </span>
          <strong style="font-size: 16px; color: #0f172a; margin-left: 8px;">
            강원특별자치도 홍천군 선정명단 (${qDb.length}명) · 현재 체크된 실행 대상: <span style="color: #2563eb;">${checkedCount}명</span>
          </strong>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button type="button" id="btn-gallup-step2-batch" class="btn-pill btn-pill-success font-bold" style="padding: 9px 18px; font-size: 13.5px;">
            <i class="fa-solid fa-rocket"></i> 🚀 체크한 대상자 (${checkedCount}명) 완료 직전(Page 118)까지 일괄 실행
          </button>
          <a href="${escapeHtml(gsheetUrl)}" target="_blank" rel="noopener noreferrer" class="btn-pill btn-pill-secondary font-bold" style="padding: 9px 16px; font-size: 13px; text-decoration: none;">
            <i class="fa-solid fa-table text-success"></i> 선정명단 구글 스프레드시트 열기
          </a>
        </div>
      </div>
    </section>

    <section class="blueprint-card">
      <div class="blueprint-card-header">
        <div class="blueprint-card-title-group">
          <span class="blueprint-step-pill">규칙 1 · GPS 스푸핑</span>
          <h3 class="blueprint-stage-title">1. 대상 지역(홍천군 10개 읍·면) 브라우저 GPS 강제 주입</h3>
        </div>
        <span class="badge-status success"><i class="fa-solid fa-location-crosshairs"></i> 상시 강제 주입</span>
      </div>
      <div class="blueprint-stage-desc">
        G-CAII 설문지의 <code>navigator.geolocation.getCurrentPosition</code> 호출 시, 대상자의 실제 주소지(강원특별자치도 홍천군 홍천읍·화촌면·두촌면·내촌면·서석면·영귀미면·남면·서면·북방면·내면) 중심 좌표에 응답자 고유 지터(±250m)를 더해 <code>#p_gps_lat</code> / <code>#p_gps_lng</code>에 주입합니다.
      </div>
      <div class="p-14">
        <label class="figma-label font-bold">GPS 좌표 주입 방식</label>
        <select id="sel-gallup-gps-mode" class="figma-select w-full">
          <option value="eup_myeon_jitter" ${pol.gpsMode !== 'fixed' ? 'selected' : ''}>홍천군 10개 읍·면별 실측 중심좌표 + 응답자별 고유 미세 지터 (±250m · 권장)</option>
          <option value="fixed" ${pol.gpsMode === 'fixed' ? 'selected' : ''}>홍천군청 기준 대표 좌표 고정</option>
        </select>
      </div>
    </section>

    <section class="blueprint-card">
      <div class="blueprint-card-header">
        <div class="blueprint-card-title-group">
          <span class="blueprint-step-pill">규칙 2 · 방문 기록 검증</span>
          <h3 class="blueprint-stage-title">2. 방문 기록 입력(1~5차) 유효성 검증 규칙 완벽 준수</h3>
        </div>
        <span class="badge-status success"><i class="fa-solid fa-calendar-check"></i> 검증 규칙 통과</span>
      </div>
      <div class="blueprint-stage-desc">
        <code>ResponseIdStart_20263603.asp</code>의 방문기록 검증 트랩(① <code>07시~22시</code> 외 입력 차단, ② 차수 순차 입력 필수, ③ 이전 차수보다 빠른 일시 차단, ④ 최종 차수 <code>'컨택성공(1)'</code> 필수, ⑤ 기존 방문기록이 있으면 보존 후 마지막 차수를 컨택성공으로 설정)을 100% 준수합니다.
      </div>
      <div class="p-14">
        <label class="figma-label font-bold">방문 시간대 생성 범위 (07~22시 제약 내)</label>
        <select id="sel-gallup-visit-hours" class="figma-select w-full">
          <option value="10_17" ${pol.visitHourRange !== '09_19' ? 'selected' : ''}>주간 방문 표준 시간대 (10:00 ~ 17:50 · 권장)</option>
          <option value="09_19" ${pol.visitHourRange === '09_19' ? 'selected' : ''}>넓은 주간 시간대 (09:00 ~ 19:50)</option>
        </select>
      </div>
    </section>

    <section class="blueprint-card">
      <div class="blueprint-card-header">
        <div class="blueprint-card-title-group">
          <span class="blueprint-step-pill">규칙 3 · 전자서명 필체 다변화</span>
          <h3 class="blueprint-stage-title">3. 답례품 인수증 전자서명 패드(Page 7) 8종 한글 필체 변주</h3>
        </div>
        <span class="badge-tag-tunable"><i class="fa-solid fa-signature"></i> 8종 필체 변주</span>
      </div>
      <div class="blueprint-stage-desc">
        Page 7(<code>T3 답례품 인수증 서명</code>)의 <code>#signature_pad_Q3_1 canvas</code>에 대상자 성명 한글 자모를 베지어 곡선·필압·기울기·자간·획 굵기가 서로 다른 <strong>8가지 필체 스타일(중장년 정자체·행서 흘려쓰기·결재 싸인체·굵은 붓펜 흘려쓰기·단순 약식체·어르신 정자체·초간단 일필 약식체·초성 강조 싸인체)</strong>과 응답자 고유 난수 시드로 그려 다른 사람이 직접 서명한 것처럼 업로드합니다.
      </div>
      <div class="p-14">
        <label class="figma-label font-bold">전자서명 필체 적용 방식</label>
        <select id="sel-gallup-sig-mode" class="figma-select w-full">
          <option value="auto_rotate" ${pol.signatureStyleMode !== 'random' ? 'selected' : ''}>응답자 ID 기반 8종 한글 자모 필체 자동 분배 + 미세 획 변주 (권장)</option>
          <option value="random" ${pol.signatureStyleMode === 'random' ? 'selected' : ''}>매 실행 시 8종 필체 완전 무작위 선택</option>
        </select>
      </div>
    </section>

    <section class="blueprint-card">
      <div class="blueprint-card-header">
        <div class="blueprint-card-title-group">
          <span class="blueprint-step-pill">규칙 4 · 완료 직전 정지</span>
          <h3 class="blueprint-stage-title">4. 최종 제출 직전 상태(Page 118)까지 진행 후 안전 대기</h3>
        </div>
        <span class="badge-status pilot"><i class="fa-solid fa-flag-checkered"></i> Page 118 정지</span>
      </div>
      <div class="blueprint-stage-desc">
        SQ1~SQ7 ➔ Page 7(서명 업로드) ➔ 본설문(귀농동향·준비·정착·주거·농지·영농활동·지역융화·경제활동·삶의질) ➔ <strong>마지막 Page 118(응답자 성명·연락처·주소)</strong>까지 모든 문항을 입력·임시저장(<code>rschRspnsWrite</code>)하되, <strong>[조사완료] 버튼은 클릭하지 않고 진행중(99%) 상태에서 안전 정지</strong>합니다.
      </div>
      <div class="p-14">
        <label class="figma-label font-bold">정지 지점 설정</label>
        <select id="sel-gallup-stop-mode" class="figma-select w-full">
          <option value="stop_before_submit" ${pol.stopBeforeSubmit !== false ? 'selected' : ''}>Page 118 (NAME·PHONE·ADDR) DB 저장 후 [조사완료] 클릭 직전 정지 (필수 권장)</option>
          <option value="full_submit" ${pol.stopBeforeSubmit === false ? 'selected' : ''}>[조사완료] 버튼까지 클릭하여 최종 제출 마감</option>
        </select>
      </div>
    </section>
  `;

  const btnStep2Batch = document.getElementById('btn-gallup-step2-batch');
  if (btnStep2Batch) {
    btnStep2Batch.addEventListener('click', () => triggerBatchRun());
  }
}

export function renderGallupAgriworkBlueprint(data, {
  getCurrentCampaign,
  checkedAgriworkSeqs,
  badgeMasterStatus,
  btnSaveBaseline,
  blueprintStageGrid,
  triggerBatchRun,
  onSyncPortal,
  onToggleSafetyGuard,
  hasCampaignContext: explicitHasContext,
  quotaCount: explicitQuotaCount
}) {
  const currentCampaign = typeof getCurrentCampaign === 'function' ? getCurrentCampaign() : null;
  const hasCampaignContext = explicitHasContext !== undefined ? explicitHasContext : Boolean(currentCampaign);
  const quotaCount = explicitQuotaCount !== undefined ? explicitQuotaCount : (currentCampaign?.quotaDatabase?.length || 0);
  const bpSection = document.getElementById('section-master-blueprint');
  if (bpSection && (!hasCampaignContext || quotaCount > 0)) {
    bpSection.classList.remove('hidden');
    bpSection.style.display = 'block';
  }

  const groupNav = document.querySelector('.blueprint-group-nav-container');
  if (groupNav) groupNav.style.display = 'none';
  const presetGroup = document.querySelector('.blueprint-preset-group');
  if (presetGroup) presetGroup.style.display = 'none';
  const tplPicker = document.querySelector('.blueprint-template-picker');
  if (tplPicker) tplPicker.style.display = 'none';
  const legendWrap = document.querySelector('.blueprint-legend-inline');
  if (legendWrap) legendWrap.style.display = 'none';

  const titleEl = document.querySelector('#section-master-blueprint .step-card-title');
  if (titleEl) titleEl.textContent = '2025년 기준 농업고용인력 실태조사 (경영체 + 내국인 근로자) · 시트 정합 시나리오 & 자동완주 정책';

  const subtitleEl = document.querySelector('#section-master-blueprint .blueprint-header-subtitle');
  if (subtitleEl) subtitleEl.textContent = '마스터 구글시트 기초값(방문일시·성명·생년·경력·평수·수입·품목·고용유형) 100% 정합 시나리오, 현장 기존서명 보존 + 8종 전자서명 자동생성, 포털 5계정(안재은·김미경·이설이·손순천·한상희) 연동 정책입니다.';

  const pol = data.policy || currentCampaign?.gallupAgriworkPolicy || currentCampaign?.masterBaseline?.policy || {};
  const isFullSubmit = pol.safetyGuard !== true && pol.submitComplete !== false;

  if (badgeMasterStatus) {
    badgeMasterStatus.innerHTML = isFullSubmit
      ? '<i class="fa-solid fa-check-double"></i> 시트 정합 시나리오 · 기존서명 보존 · 최종 [조사완료] 100% 제출 활성'
      : '<i class="fa-solid fa-flag-checkered"></i> 시트 정합 시나리오 · 기존서명 보존 · Page LAST 완료직전 대기 활성';
    badgeMasterStatus.className = 'badge-status badge-blueprint ready';
  }

  if (btnSaveBaseline) {
    btnSaveBaseline.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> 농업고용인력 자동화 정책 저장';
  }

  if (!blueprintStageGrid) return;
  const qDb = currentCampaign?.quotaDatabase || [];
  const ownerTotal = qDb.filter(q => q.surveySubType === 'owner').length;
  const ownerDone = qDb.filter(q => q.surveySubType === 'owner' && (q.quotaStatus === 'completed' || q.status === '완료')).length;
  const workerTotal = qDb.filter(q => q.surveySubType === 'worker').length;
  const workerDone = qDb.filter(q => q.surveySubType === 'worker' && (q.quotaStatus === 'completed' || q.status === '완료')).length;
  const checkedCount = checkedAgriworkSeqs ? checkedAgriworkSeqs.size : 0;
  const gsheetUrl = data.googleSheetUrl || currentCampaign?.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1ONQZjGIa2xIopaMbYS-27B_DMHBH8MlOK7tdDTC6Gz0/edit?gid=481207785#gid=481207785';

  blueprintStageGrid.innerHTML = `
    <section class="blueprint-card full-width-card globalri-step2-target-banner">
      <div style="display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px;">
        <div>
          <span class="blueprint-step-pill" style="background: #dcfce7; color: #15803d; font-weight: 800;">
            <i class="fa-solid fa-tractor"></i> 한국갤럽 G-CAPI V3 (경영체 20260168 · 내국인근로자 20260193)
          </span>
          <strong style="font-size: 15px; color: #0f172a; margin-left: 8px;">
            경영체 ${ownerTotal}건(완료 ${ownerDone}/미완료 ${ownerTotal - ownerDone}) + 내국인 근로자 ${workerTotal}건(완료 ${workerDone}/미완료 ${workerTotal - workerDone}) · 체크됨: <span style="color: #2563eb;">${checkedCount}건</span>
          </strong>
        </div>
        <div style="display: flex; gap: 8px; flex-wrap: wrap;">
          <button type="button" id="btn-agriwork-step2-sync" class="btn-pill btn-pill-primary font-bold" style="padding: 9px 15px; font-size: 13px;">
            <i class="fa-solid fa-arrows-rotate"></i> 포털(안재은·김미경·이설이·손순천·한상희) 실시간 현황 동기화
          </button>
          <button type="button" id="btn-agriwork-step2-batch" class="btn-pill btn-pill-success font-bold" style="padding: 9px 18px; font-size: 13.5px;">
            <i class="fa-solid fa-rocket"></i> 🚀 체크한 대상 (${checkedCount}건) ${isFullSubmit ? '100% 조사완료' : '완료직전 대기'} 일괄 실행
          </button>
          <a href="${escapeHtml(gsheetUrl)}" target="_blank" rel="noopener noreferrer" class="btn-pill btn-pill-secondary font-bold" style="padding: 9px 15px; font-size: 13px; text-decoration: none;">
            <i class="fa-solid fa-table text-success"></i> 마스터 구글 시트 열기
          </a>
        </div>
      </div>
    </section>

    <section class="blueprint-card">
      <div class="blueprint-card-header">
        <div class="blueprint-card-title-group">
          <span class="blueprint-step-pill">규칙 1 · 완료 제출 모드</span>
          <h3 class="blueprint-stage-title">1. 최종 [조사완료] 100% 제출 vs 완료 직전(Page LAST) 대기</h3>
        </div>
        <span class="badge-status ${isFullSubmit ? 'success' : 'pilot'}">
          <i class="fa-solid ${isFullSubmit ? 'fa-check-double' : 'fa-pause'}"></i> ${isFullSubmit ? '100% 최종완료' : 'Page LAST 대기'}
        </span>
      </div>
      <div class="blueprint-stage-desc">
        <code>Page LAST</code>에서 성명·연락처·주소 입력 및 <code>ajax/phoneChk.asp</code> 중복 검증 통과 후, <code>moveLast()</code> ➔ <code>moveEnd()</code>(GPS 주입)까지 실행하고 포털(<code>main.asp</code>) 완료 반영을 실측 검증합니다.
      </div>
      <div class="p-14">
        <label class="figma-label font-bold">완료 처리 방식</label>
        <select id="sel-agriwork-submit-mode" class="figma-select w-full">
          <option value="submit_complete" ${isFullSubmit ? 'selected' : ''}>최종 [조사완료] 버튼까지 클릭하여 100% 제출 완료 처리 (승인됨)</option>
          <option value="stop_before_submit" ${!isFullSubmit ? 'selected' : ''}>Page LAST (연락처 검증 완료) 상태에서 제출 직전 안전 대기 (99%)</option>
        </select>
      </div>
    </section>

    <section class="blueprint-card">
      <div class="blueprint-card-header">
        <div class="blueprint-card-title-group">
          <span class="blueprint-step-pill">규칙 2 · 서명·거주지/농장주소 분기</span>
          <h3 class="blueprint-stage-title">2. 기수집 서명 보존 &amp; 거주지 vs 농장 주소(문1~1-2B) 자동 분기</h3>
        </div>
        <span class="badge-tag-tunable"><i class="fa-solid fa-route"></i> 관내·관외 자동분기</span>
      </div>
      <div class="blueprint-stage-desc">
        <code>문1·문1-1</code>은 거주지 시·도/시·군·구를 선택하고, 거주지와 농장(재배지) 시·군·구가 같으면 <code>문1-2A=있다·문1-2B=없다</code>(관내), 다르면 <code>문1-2A=없다·문1-2B=있다(1개)</code> 선택 후 <strong>타 지역 농장 소재지(Section B)</strong>를 완주합니다. 현장 기수집 서명은 100% 보존합니다.
      </div>
      <div class="p-14">
        <label class="figma-label font-bold">기입력 문항 및 서명 보존 정책</label>
        <select id="sel-agriwork-preserve-mode" class="figma-select w-full">
          <option value="preserve_all" ${pol.preserveExistingSignatures !== false ? 'selected' : ''}>현장 기수집 서명·응답 100% 보존 + 미서명 캔버스만 자동 생성 (필수 권장)</option>
          <option value="overwrite_inputs" ${pol.preserveExistingInputs === false ? 'selected' : ''}>기존 서명만 보존하고 일반 문항은 시트 시나리오로 재보정</option>
        </select>
      </div>
    </section>

    <section class="blueprint-card">
      <div class="blueprint-card-header">
        <div class="blueprint-card-title-group">
          <span class="blueprint-step-pill">규칙 3 · 고용·근로자 시나리오</span>
          <h3 class="blueprint-stage-title">3. 시트 근로자유형 미기재 '고용 있음' 농가의 기본 근로자 유형</h3>
        </div>
        <span class="badge-status success"><i class="fa-solid fa-users-gear"></i> 정합 시나리오</span>
      </div>
      <div class="blueprint-stage-desc">
        구글시트 고용인력이 <code>있음</code>이고 근로자 유형(상근/임시/일용)이 명시된 39건은 경영체 설문 + 내국인 근로자 부수 설문(통합 페르소나 DB 1,138명 비중복 배정)을 모두 수행하며, 근로자 유형 열이 비어 있는 '고용 있음' 농가는 아래 기본 유형으로 경영체 고용 문항(문A6~A9)을 완주합니다.
      </div>
      <div class="p-14">
        <label class="figma-label font-bold">근로자유형 공란 '고용 있음' 경영체의 기본 근로자 유형</label>
        <select id="sel-agriwork-blank-worker" class="figma-select w-full">
          <option value="3" ${String(pol.defaultBlankWorkerType || '3') === '3' ? 'selected' : ''}>일용근로자 (내국인 · AA6_1_5, 권장)</option>
          <option value="2" ${String(pol.defaultBlankWorkerType || '3') === '2' ? 'selected' : ''}>임시근로자 (내국인 · AA6_1_3)</option>
          <option value="1" ${String(pol.defaultBlankWorkerType || '3') === '1' ? 'selected' : ''}>상용근로자 (내국인 · AA6_1_1)</option>
        </select>
      </div>
    </section>

    <section class="blueprint-card">
      <div class="blueprint-card-header">
        <div class="blueprint-card-title-group">
          <span class="blueprint-step-pill">규칙 4 · 품목코드·농작업·인력부족</span>
          <h3 class="blueprint-stage-title">4. 75종 작물·축산 공식코드 매핑 및 인력수급 차질(문A10)</h3>
        </div>
        <span class="badge-status ready"><i class="fa-solid fa-seedling"></i> 47개 품목 검증완료</span>
      </div>
      <div class="blueprint-stage-desc">
        논벼·식량·노지/시설채소·과수(<code>ZQ7</code> 적과 활성화)·특용/버섯·화훼·축산(단위 자동매칭)을 갤럽 공식 코드로 매핑하여 문A2~A4를 채우고, 문A10(월별 인력수급 차질) 및 태블릿 번호를 설정합니다.
      </div>
      <div class="p-14" style="display: grid; grid-template-columns: 2fr 1fr; gap: 10px;">
        <div>
          <label class="figma-label font-bold">문A10 월별 인력수급 차질 시나리오</label>
          <select id="sel-agriwork-shortage-mode" class="figma-select w-full">
            <option value="none" ${pol.shortageMode !== '6to9' ? 'selected' : ''}>1~12월 전체 차질 없음 (간결·무결점 경로, 권장)</option>
            <option value="6to9" ${pol.shortageMode === '6to9' ? 'selected' : ''}>성수기(6~9월) 차질 있음(일용 2명 부족) · 나머지 없음</option>
          </select>
        </div>
        <div>
          <label class="figma-label font-bold">태블릿 번호 (선택)</label>
          <input type="text" id="inp-agriwork-tablet-no" class="figma-input w-full" placeholder="비워두기 가능" value="${escapeHtml(pol.tabletNo || '')}" />
        </div>
      </div>
    </section>
  `;

  const submitSel = document.getElementById('sel-agriwork-submit-mode');
  if (submitSel) {
    submitSel.addEventListener('change', () => {
      const nextGuard = submitSel.value === 'stop_before_submit';
      if (typeof onToggleSafetyGuard === 'function') onToggleSafetyGuard(nextGuard);
    });
  }

  const btnSync = document.getElementById('btn-agriwork-step2-sync');
  if (btnSync && typeof onSyncPortal === 'function') {
    btnSync.addEventListener('click', () => onSyncPortal());
  }

  const btnStep2Batch = document.getElementById('btn-agriwork-step2-batch');
  if (btnStep2Batch && typeof triggerBatchRun === 'function') {
    btnStep2Batch.addEventListener('click', () => triggerBatchRun());
  }
}


