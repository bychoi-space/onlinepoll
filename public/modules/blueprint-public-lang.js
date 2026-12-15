/**
 * [2026 취약계층 공공언어 이해도 및 소통 환경 실태조사 (svybx.kr / S21617bz2928)] STEP 2 전용 블루프린트 렌더러
 */
import { escapeHtml } from './blueprint-utils.js';

export function renderPublicLangBlueprint(data, {
  quotaDatabase = [],
  blueprintStageGrid,
  badgeMasterStatus,
  btnSaveBaseline,
  onToggleSafetyGuard = null
} = {}) {
  const policyState = {
    stopBeforeComplete: true,
    pacingMode: 'human',
    targetDurationMinSec: 310,
    targetDurationMaxSec: 410,
    interSurveyDelayMinSec: 60,
    interSurveyDelayMaxSec: 120,
    dq5Skip: false,
    ...(data?.blueprint?.defaultPolicy || {}),
    ...(data?.policy || {})
  };

  const loginIdText = String(data?.loginId || policyState.loginId || '6211').trim();
  const isGuroAccount = loginIdText === '01023256668';
  const regionBadgeText = isGuroAccount ? '서울 구로구(SQ1=1)' : '인천 서구(SQ1=2)';

  if (badgeMasterStatus) {
    const modeTag = policyState.stopBeforeComplete === true ? '완료직전 안전대기' : '바로 완료(100%)';
    badgeMasterStatus.textContent = `공공언어 실태조사 · ${regionBadgeText} · ${Math.round((policyState.targetDurationMinSec || 310) / 60)}~${Math.round((policyState.targetDurationMaxSec || 410) / 60)}분 · ${modeTag}`;
    badgeMasterStatus.className = 'badge-status pilot';
  }
  if (btnSaveBaseline) {
    btnSaveBaseline.disabled = false;
  }

  const readyCnt = quotaDatabase.filter(r => !r.isPriorCompleted && r.quotaStatus !== 'completed' && r.quotaStatus !== 'pilot_done').length;
  const doneCnt = quotaDatabase.filter(r => r.isPriorCompleted || r.quotaStatus === 'completed' || r.quotaStatus === 'pilot_done').length;
  const stages = Array.isArray(data?.blueprint?.stages) ? data.blueprint.stages : [];
  const sheetUrl = data?.googleSheetUrl || data?.blueprint?.googleSheetUrl || '';

  if (blueprintStageGrid) {
    blueprintStageGrid.innerHTML = `
      <div style="grid-column: 1 / -1; background:#ffffff; border:1px solid #cbd5e1; border-radius:12px; padding:16px 18px; display:flex; flex-direction:column; gap:14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
          <div>
            <div style="font-size:15px; font-weight:800; color:#0f172a;">
              <i class="fa-solid fa-language" style="color:#2563eb;"></i>
              취약계층 공공언어 이해도 및 소통 환경 실태조사 실행 기준점 (S21617bz2928 · ${escapeHtml(regionBadgeText)})
            </div>
            <div style="font-size:12.5px; color:#475569; margin-top:3px;">
              면접원 <strong>${escapeHtml(loginIdText)}</strong> · 전체 ${quotaDatabase.length}건 (완료 ${doneCnt}건 · 잔여 ${readyCnt}건)
            </div>
          </div>
          ${sheetUrl ? `<a href="${escapeHtml(sheetUrl)}" target="_blank" rel="noopener" class="btn-pill btn-pill-outline" style="font-size:12px; text-decoration:none;"><i class="fa-solid fa-table"></i> 연동 구글 시트 열기</a>` : ''}
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:14px;">
          <div>
            <label style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:4px;">1건당 설문 소요시간 (초 · 기본 5~7분)</label>
            <div style="display:flex; align-items:center; gap:6px;">
              <input type="number" id="pl-dur-min" class="form-input" style="width:82px; padding:5px 8px; font-size:13px;" min="60" max="900" value="${Number(policyState.targetDurationMinSec || 310)}" />
              <span style="color:#64748b;">~</span>
              <input type="number" id="pl-dur-max" class="form-input" style="width:82px; padding:5px 8px; font-size:13px;" min="60" max="900" value="${Number(policyState.targetDurationMaxSec || 410)}" />
              <span style="font-size:12px; color:#64748b;">초</span>
            </div>
          </div>

          <div>
            <label style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:4px;">다음 설문 시작 전 대기시간 (초 · 기본 1~2분)</label>
            <div style="display:flex; align-items:center; gap:6px;">
              <input type="number" id="pl-delay-min" class="form-input" style="width:82px; padding:5px 8px; font-size:13px;" min="0" max="600" value="${Number(policyState.interSurveyDelayMinSec ?? 60)}" />
              <span style="color:#64748b;">~</span>
              <input type="number" id="pl-delay-max" class="form-input" style="width:82px; padding:5px 8px; font-size:13px;" min="0" max="600" value="${Number(policyState.interSurveyDelayMaxSec ?? 120)}" />
              <span style="font-size:12px; color:#64748b;">초</span>
            </div>
          </div>

          <div>
            <label style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:4px;">페이싱 모드</label>
            <select id="pl-pacing-mode" class="form-input" style="width:100%; padding:5px 8px; font-size:13px;">
              <option value="human" ${policyState.pacingMode !== 'fast' ? 'selected' : ''}>인간형 페이싱 (설정 시간 맞춤 · 권장)</option>
              <option value="fast" ${policyState.pacingMode === 'fast' ? 'selected' : ''}>초고속 검증 모드 (테스트용)</option>
            </select>
          </div>

          <div style="display:flex; align-items:center; gap:8px; padding-top:16px;">
            <label style="display:flex; align-items:center; gap:6px; font-size:12.5px; font-weight:700; color:#0f172a; cursor:pointer;">
              <input type="checkbox" id="pl-stop-before-complete" ${policyState.stopBeforeComplete === true ? 'checked' : ''} />
              svyG025(100%) 완료 직전 안전 대기
            </label>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:10px;">
          ${stages.map(st => `
            <div style="border:1px solid #e2e8f0; border-radius:8px; padding:10px 12px; background:#fff;">
              <div style="font-size:12px; font-weight:700; color:#1d4ed8;">STEP ${escapeHtml(String(st.stage || ''))} · ${escapeHtml(st.pages || '')}</div>
              <div style="font-size:13px; font-weight:700; color:#0f172a; margin:3px 0 6px;">${escapeHtml(st.title || '')}</div>
              <ul style="margin:0; padding-left:16px; font-size:12px; color:#475569; line-height:1.5;">
                ${(st.rules || []).map(r => `<li>${escapeHtml(r)}</li>`).join('')}
              </ul>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    const bindNum = (id, key, fallback) => {
      const el = blueprintStageGrid.querySelector(`#${id}`);
      if (!el) return;
      el.addEventListener('change', () => {
        const v = Number(el.value);
        policyState[key] = Number.isFinite(v) ? v : fallback;
      });
    };
    bindNum('pl-dur-min', 'targetDurationMinSec', 310);
    bindNum('pl-dur-max', 'targetDurationMaxSec', 410);
    bindNum('pl-delay-min', 'interSurveyDelayMinSec', 60);
    bindNum('pl-delay-max', 'interSurveyDelayMaxSec', 120);

    const pacingSel = blueprintStageGrid.querySelector('#pl-pacing-mode');
    if (pacingSel) {
      pacingSel.addEventListener('change', () => {
        policyState.pacingMode = pacingSel.value || 'human';
      });
    }
    const guardCb = blueprintStageGrid.querySelector('#pl-stop-before-complete');
    if (guardCb) {
      guardCb.addEventListener('change', () => {
        policyState.stopBeforeComplete = Boolean(guardCb.checked);
        if (typeof onToggleSafetyGuard === 'function') onToggleSafetyGuard(policyState.stopBeforeComplete);
      });
    }
  }

  return policyState;
}
