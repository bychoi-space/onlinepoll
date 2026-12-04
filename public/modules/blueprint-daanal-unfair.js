/**
 * [2026년 소상공인 불공정거래 실태조사] (Daanal AdvanceOn) STEP 2 블루프린트·정책 렌더러
 */
import { escapeHtml } from './blueprint-utils.js';

export function renderDaanalUnfairBlueprint(data = {}, {
  campId = '',
  quotaDatabase = [],
  blueprintStageGrid,
  badgeMasterStatus,
  btnSaveBaseline,
  onSyncDaanalStatus = null,
  onToggleSafetyGuard = null
} = {}) {
  const bp = data.blueprint || {};
  const policyState = {
    stopBeforeComplete: false,
    targetDurationSec: 300,
    subjectiveMaxChars: 15,
    autoExcludeQuotaOverflow: true,
    loginId: data.policy?.loginId || '강영미',
    loginPw: data.policy?.loginPw || '5254',
    ...(data.policy || {})
  };

  if (badgeMasterStatus) {
    badgeMasterStatus.innerHTML = policyState.stopBeforeComplete
      ? '<i class="fa-solid fa-shield-halved"></i> End 화면 완료 직전 안전 대기 활성'
      : `<i class="fa-solid fa-bolt"></i> 건당 약 ${Math.round(Number(policyState.targetDurationSec || 300) / 60)}분(${policyState.targetDurationSec || 300}초) 페이싱 · 100% 최종 완료 활성`;
    badgeMasterStatus.className = 'badge-status badge-blueprint ready';
  }

  if (btnSaveBaseline) {
    btnSaveBaseline.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> 불공정거래 자동화 정책 저장';
    btnSaveBaseline.className = 'btn-pill btn-pill-primary';
  }

  if (typeof onToggleSafetyGuard === 'function') {
    onToggleSafetyGuard(Boolean(policyState.stopBeforeComplete));
  }

  if (!blueprintStageGrid) return policyState;

  const doneCnt = quotaDatabase.filter(r => r.quotaStatus === 'completed' || String(r.status || '').includes('완료(100%)')).length;
  const stages = Array.isArray(bp.stages) ? bp.stages : [];

  blueprintStageGrid.innerHTML = `
    <div class="stage-card" style="grid-column: 1 / -1; border-left: 4px solid #2563eb;">
      <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px; margin-bottom:12px;">
        <div>
          <h4 style="margin:0; font-size:15px; font-weight:700;">
            <i class="fa-solid fa-scale-balanced" style="color:#2563eb;"></i>
            2026년 소상공인 불공정거래 실태조사 (Daanal AdvanceOn · ${escapeHtml(policyState.loginId)})
          </h4>
          <p style="margin:4px 0 0; font-size:12.5px; color:#64748b;">
            배정 표본 <strong>${quotaDatabase.length}건</strong> (완료 ${doneCnt}건) · 시트2 010 연락처 전수 반영 · 주관식 15자 이내 일상체 · 9.경기 업종 쿼터 자동 대응
          </p>
        </div>
        <div style="display:flex; gap:8px; align-items:center;">
          <button type="button" id="btn-daanal-bp-sync" class="btn-pill btn-pill-outline" style="font-size:12.5px;">
            <i class="fa-solid fa-arrows-rotate"></i> Daanal 경기 실시간 잔량 조회
          </button>
          ${data.googleSheetUrl ? `<a href="${escapeHtml(data.googleSheetUrl)}" target="_blank" rel="noopener" class="btn-pill btn-pill-outline" style="font-size:12.5px; text-decoration:none;"><i class="fa-solid fa-table"></i> 통합 구글시트 열기</a>` : ''}
        </div>
      </div>

      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap:12px; margin-top:8px;">
        <label style="display:flex; flex-direction:column; gap:5px; font-size:12.5px; font-weight:600;">
          <span>건당 목표 입력시간 (초 · 기본 300초 = 5분)</span>
          <input type="number" id="inp-daanal-duration-sec" min="30" max="900" step="10" value="${Number(policyState.targetDurationSec || 300)}" class="form-input" />
        </label>
        <label style="display:flex; flex-direction:column; gap:5px; font-size:12.5px; font-weight:600;">
          <span>조사원 로그인 ID</span>
          <input type="text" id="inp-daanal-login-id" value="${escapeHtml(policyState.loginId)}" class="form-input" />
        </label>
        <label style="display:flex; flex-direction:column; gap:5px; font-size:12.5px; font-weight:600;">
          <span>조사원 비밀번호</span>
          <input type="text" id="inp-daanal-login-pw" value="${escapeHtml(policyState.loginPw)}" class="form-input" />
        </label>
        <label style="display:flex; flex-direction:column; gap:5px; font-size:12.5px; font-weight:600;">
          <span>종료 처리 모드</span>
          <select id="sel-daanal-complete-mode" class="form-input">
            <option value="complete_100" ${!policyState.stopBeforeComplete ? 'selected' : ''}>100% 최종 완료 제출 (list_state=15)</option>
            <option value="safe_wait" ${policyState.stopBeforeComplete ? 'selected' : ''}>완료 직전(End) 화면 안전 대기</option>
          </select>
        </label>
      </div>
    </div>
    ${stages.map(st => `
      <div class="stage-card">
        <div style="font-weight:700; font-size:13.5px; margin-bottom:6px; color:#1e293b;">${escapeHtml(st.title || st.id)}</div>
        <div style="font-size:12.5px; color:#475569; line-height:1.5;">${escapeHtml(st.summary || '')}</div>
      </div>
    `).join('')}
  `;

  const inpDur = blueprintStageGrid.querySelector('#inp-daanal-duration-sec');
  const inpId = blueprintStageGrid.querySelector('#inp-daanal-login-id');
  const inpPw = blueprintStageGrid.querySelector('#inp-daanal-login-pw');
  const selMode = blueprintStageGrid.querySelector('#sel-daanal-complete-mode');
  const btnSync = blueprintStageGrid.querySelector('#btn-daanal-bp-sync');

  if (inpDur) {
    inpDur.addEventListener('input', () => {
      policyState.targetDurationSec = Math.max(30, parseInt(inpDur.value || '300', 10) || 300);
    });
  }
  if (inpId) {
    inpId.addEventListener('input', () => {
      policyState.loginId = inpId.value.trim();
    });
  }
  if (inpPw) {
    inpPw.addEventListener('input', () => {
      policyState.loginPw = inpPw.value.trim();
    });
  }
  if (selMode) {
    selMode.addEventListener('change', () => {
      policyState.stopBeforeComplete = (selMode.value === 'safe_wait');
      if (typeof onToggleSafetyGuard === 'function') {
        onToggleSafetyGuard(Boolean(policyState.stopBeforeComplete));
      }
    });
  }
  if (btnSync && typeof onSyncDaanalStatus === 'function') {
    btnSync.addEventListener('click', () => onSyncDaanalStatus());
  }

  return policyState;
}
