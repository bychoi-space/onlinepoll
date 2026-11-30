/**
 * [2026년 에너지총조사 수송부문 실태조사 - 자가용·관용차 (g-smartdata.co.kr / SNUM=6470)]
 * STEP 2 마스터 정합성 가이드 및 배정표(서울 12 · 인천 18 · 경기 16 = 46건) 현황 렌더러
 */
import { escapeHtml } from './blueprint-utils.js';

export function collectEnergyTransportPolicyFromDom(prevPolicy = {}) {
  const loginIdEl = document.getElementById('inp-etp-login-id');
  const loginPwEl = document.getElementById('inp-etp-login-pw');
  return {
    ...prevPolicy,
    stopBeforeComplete: true,
    loginId: loginIdEl ? String(loginIdEl.value || 'A105').trim() : (prevPolicy.loginId || 'A105'),
    loginPw: loginPwEl ? String(loginPwEl.value || 'A105').trim() : (prevPolicy.loginPw || 'A105')
  };
}

export function renderEnergyTransportBlueprint(data = {}, {
  campId = 'camp_energy_transport_private_a105',
  quotaDatabase = [],
  blueprintStageGrid,
  badgeMasterStatus,
  btnSaveBaseline,
  onSyncPortal = null
} = {}) {
  if (!blueprintStageGrid) return data.policy || {};

  const groupNavCard = document.querySelector('.group-nav-card, #group-tabs-bar');
  if (groupNavCard) groupNavCard.style.display = 'none';
  const presetBtns = document.querySelectorAll('#btn-preset-standard, #btn-preset-growth, #btn-preset-traditional, #btn-preset-rotation, #btn-import-campaign-baseline');
  presetBtns.forEach(b => {
    if (b) b.style.display = 'none';
  });

  const policy = {
    stopBeforeComplete: true,
    loginId: 'A105',
    loginPw: 'A105',
    ...(data.policy || {})
  };

  const stages = Array.isArray(data.blueprint?.stages) ? data.blueprint.stages : [];
  const totalCnt = quotaDatabase.length;
  const seoulCnt = quotaDatabase.filter(q => q.region === '서울').length;
  const incheonCnt = quotaDatabase.filter(q => q.region === '인천').length;
  const gyeonggiCnt = quotaDatabase.filter(q => q.region === '경기').length;
  const vanCnt = quotaDatabase.filter(q => q.vehicleCategory === '승합').length;
  const truckCnt = quotaDatabase.filter(q => q.vehicleCategory === '화물').length;
  const wait99Cnt = quotaDatabase.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
  const doneCnt = quotaDatabase.filter(q => q.quotaStatus === 'completed' || String(q.status || '').includes('완료(100%)')).length;

  if (badgeMasterStatus) {
    badgeMasterStatus.className = 'badge-status badge-blueprint ready';
    badgeMasterStatus.innerHTML = '<i class="fa-solid fa-shield-halved text-success"></i> 차종 LID 코드북 정합 · 2024년 이전 연식보장 · AGREE(99%) 안전대기 활성';
  }
  if (btnSaveBaseline) {
    btnSaveBaseline.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> 에너지총조사(수송·자가용) 기준점 저장';
  }

  blueprintStageGrid.innerHTML = `
    <div class="stage-card" style="grid-column: 1 / -1; border-left: 4px solid #2563eb;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; margin-bottom:14px;">
        <div>
          <h4 style="margin:0 0 6px 0; font-size:1.05rem;">🚛 2026년 에너지총조사 (수송부문 - 자가용·관용차) 배정표 &amp; Contact 연동 설정</h4>
          <p class="font-caption text-dim" style="margin:0;">
            김정례 조사원(<code>${escapeHtml(policy.loginId)}</code>) 단일 계정 기준 총 <strong>${totalCnt}건</strong>
            (서울 <strong>${seoulCnt}건</strong> · 인천 <strong>${incheonCnt}건</strong> · 경기 <strong>${gyeonggiCnt}건</strong> / 승합 <strong>${vanCnt}건</strong> + 화물 <strong>${truckCnt}건</strong>) |
            현재 99% 안전대기 <strong>${wait99Cnt}건</strong> · 완료 <strong>${doneCnt}건</strong>
          </p>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <a href="https://g-smartdata.co.kr/Contact/Login/?SNUM=6470" target="_blank" rel="noopener noreferrer" class="btn-pill btn-pill-secondary btn-pill-small font-bold" style="text-decoration:none;">
            <i class="fa-solid fa-up-right-from-square text-primary-color"></i> Contact 포털(SNUM=6470) 열기
          </a>
          <button type="button" id="btn-etp-bp-sync" class="btn-pill btn-pill-primary btn-pill-small font-bold">
            <i class="fa-solid fa-arrows-rotate"></i> Contact 실시간 현황 동기화
          </button>
          <a href="/api/campaigns/${escapeHtml(campId)}/export-answers-xlsx" class="btn-pill btn-pill-secondary btn-pill-small font-bold" style="text-decoration:none;">
            <i class="fa-solid fa-file-excel text-success-color"></i> 46건 배정·진행현황 Excel 다운로드
          </a>
        </div>
      </div>

      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:12px; padding-top:10px; border-top:1px solid rgba(148,163,184,0.2);">
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">면접원 ID (외주사 1 · 면접원 105 자동매핑)</label>
          <input type="text" id="inp-etp-login-id" class="figma-input" style="width:100%;" value="${escapeHtml(policy.loginId)}" />
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">면접원 비밀번호</label>
          <input type="text" id="inp-etp-login-pw" class="figma-input" style="width:100%;" value="${escapeHtml(policy.loginPw)}" />
        </div>
        <div style="display:flex; flex-direction:column; justify-content:center; gap:6px;">
          <div class="font-caption text-dim">
            🔒 <strong>고정 안전 원칙:</strong> ① <code>I04</code>까지 서버 저장 직후 <code>AGREE/GIFT01</code> 화면에서 99% 안전 대기 · ② 1,138인 통합 페르소나 DB 중복방지 배정
          </div>
        </div>
      </div>
    </div>

    ${stages.map(st => `
      <div class="stage-card">
        <div style="display:flex; justify-content:space-between; align-items:center; margin-bottom:8px;">
          <span class="badge-status ready font-mono">STAGE ${escapeHtml(String(st.stage || ''))}</span>
          <span class="font-caption font-mono text-dim">${escapeHtml(st.pages || '')}</span>
        </div>
        <h4 style="margin:0 0 8px 0; font-size:0.98rem;">${escapeHtml(st.title || '')}</h4>
        <ul style="margin:0; padding-left:18px; font-size:0.86rem; line-height:1.55;">
          ${(st.rules || []).map(r => `<li>${escapeHtml(r)}</li>`).join('')}
        </ul>
      </div>
    `).join('')}
  `;

  const syncBtn = document.getElementById('btn-etp-bp-sync');
  if (syncBtn && typeof onSyncPortal === 'function') {
    syncBtn.addEventListener('click', () => onSyncPortal());
  }

  return policy;
}
