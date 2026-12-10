/**
 * [민주평통 평화통일 100만 국민인터뷰 (Google Forms)] STEP 2 전용 블루프린트/기준점 렌더러
 */
import { escapeHtml } from './blueprint-utils.js';

export function renderNuacPeaceBlueprint(data, {
  quotaDatabase = [],
  blueprintStageGrid,
  badgeMasterStatus,
  btnSaveBaseline,
  onToggleSafetyGuard = null
} = {}) {
  const policyState = {
    stopBeforeComplete: false,
    privacyConsent: '예',
    interSurveyDelayMinSec: 1,
    interSurveyDelayMaxSec: 2,
    advisorRegion: '서울',
    advisorCouncil: '강북구',
    advisorName: '변현주',
    ...(data?.blueprint?.defaultPolicy || {}),
    ...(data?.policy || {})
  };

  if (badgeMasterStatus) {
    badgeMasterStatus.textContent = policyState.stopBeforeComplete
      ? 'Google Forms · Dry-Run 검증 모드 (제출 직전 대기)'
      : `Google Forms · 동의 "${policyState.privacyConsent}" · 건당 ${policyState.interSurveyDelayMinSec}~${policyState.interSurveyDelayMaxSec}초 자동 제출`;
    badgeMasterStatus.className = policyState.stopBeforeComplete ? 'badge-status pilot' : 'badge-status completed';
  }
  if (btnSaveBaseline) {
    btnSaveBaseline.disabled = false;
  }

  const doneCnt = quotaDatabase.filter(r => r.quotaStatus === 'completed' || r.surveyCompleted).length;
  const dryCnt = quotaDatabase.filter(r => !r.surveyCompleted && r.quotaStatus === 'pilot_done').length;
  const readyCnt = Math.max(0, quotaDatabase.length - doneCnt);
  const stages = Array.isArray(data?.blueprint?.stages) ? data.blueprint.stages : [];
  const sheetUrl = data?.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1lzdEV1vurjaOq25simHguvJ8wDKyB0VZQak1F32uCx8/edit?gid=977682730#gid=977682730';
  const formUrl = data?.formUrl || 'https://docs.google.com/forms/d/e/1FAIpQLSfnbqrZJtyrEwcgCBctj095nYaZ3mD7AdhvF7eIDVdMVJpExw/viewform';

  if (blueprintStageGrid) {
    blueprintStageGrid.innerHTML = `
      <div style="grid-column: 1 / -1; background:#ffffff; border:1px solid #cbd5e1; border-radius:12px; padding:16px 18px; display:flex; flex-direction:column; gap:14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
          <div>
            <div style="font-size:15px; font-weight:800; color:#0f172a;">
              <i class="fa-brands fa-google" style="color:#2563eb;"></i>
              평화통일 100만 국민인터뷰 실행 기준점 (민주평통 · Google Forms)
            </div>
            <div style="font-size:12.5px; color:#475569; margin-top:3px;">
              종이설문지 정리 원문 <b>${quotaDatabase.length}건</b> (제출완료 ${doneCnt}건${dryCnt > 0 ? ` · Dry-Run ${dryCnt}건` : ''} · 잔여 ${readyCnt}건) · 자문위원: <b>${escapeHtml(policyState.advisorRegion)} ${escapeHtml(policyState.advisorCouncil)} ${escapeHtml(policyState.advisorName)}</b>
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <a href="${escapeHtml(formUrl)}" target="_blank" rel="noopener" class="btn-pill btn-pill-outline" style="font-size:12px; text-decoration:none;"><i class="fa-solid fa-up-right-from-square"></i> 구글 폼 열기</a>
            <a href="${escapeHtml(sheetUrl)}" target="_blank" rel="noopener" class="btn-pill btn-pill-outline" style="font-size:12px; text-decoration:none;"><i class="fa-solid fa-table"></i> 원문 구글 시트 열기</a>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:12px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:14px;">
          <div>
            <label style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:4px;">3. 개인정보 수집·이용 동의</label>
            <select id="nuac-privacy-consent" class="form-input" style="width:100%; padding:5px 8px; font-size:13px;">
              <option value="예" ${policyState.privacyConsent === '예' ? 'selected' : ''}>예 (권장 · 50건 전체 동의)</option>
              <option value="미선택" ${policyState.privacyConsent === '미선택' ? 'selected' : ''}>미선택 (비필수 건너뛰기)</option>
              <option value="아니오" ${policyState.privacyConsent === '아니오' ? 'selected' : ''}>아니오</option>
            </select>
          </div>

          <div>
            <label style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:4px;">다음 제출 전 대기시간 (초 · 기본 1~2초)</label>
            <div style="display:flex; align-items:center; gap:6px;">
              <input type="number" id="nuac-delay-min" class="form-input" style="width:72px; padding:5px 8px; font-size:13px;" min="0" max="120" value="${Number(policyState.interSurveyDelayMinSec ?? 1)}" />
              <span style="color:#64748b;">~</span>
              <input type="number" id="nuac-delay-max" class="form-input" style="width:72px; padding:5px 8px; font-size:13px;" min="0" max="120" value="${Number(policyState.interSurveyDelayMaxSec ?? 2)}" />
              <span style="font-size:12px; color:#64748b;">초</span>
            </div>
          </div>

          <div>
            <label style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:4px;">권유 자문위원 정보 (지역회의 / 협의회 / 성명)</label>
            <div style="display:flex; gap:6px;">
              <input type="text" id="nuac-advisor-region" class="form-input" style="width:74px; padding:5px 8px; font-size:12.5px;" value="${escapeHtml(policyState.advisorRegion || '서울')}" placeholder="서울" />
              <input type="text" id="nuac-advisor-council" class="form-input" style="width:88px; padding:5px 8px; font-size:12.5px;" value="${escapeHtml(policyState.advisorCouncil || '강북구')}" placeholder="강북구" />
              <input type="text" id="nuac-advisor-name" class="form-input" style="flex:1; min-width:74px; padding:5px 8px; font-size:12.5px;" value="${escapeHtml(policyState.advisorName || '변현주')}" placeholder="변현주" />
            </div>
          </div>

          <div style="display:flex; align-items:center; gap:8px; padding-top:14px;">
            <label style="display:flex; align-items:center; gap:6px; font-size:12.5px; font-weight:700; color:#0f172a; cursor:pointer;">
              <input type="checkbox" id="nuac-stop-before-complete" ${policyState.stopBeforeComplete === true ? 'checked' : ''} />
              제출 직전 검증 대기 (Dry-Run · 체크 해제 시 100% 실제 제출)
            </label>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(175px, 1fr)); gap:8px;">
          ${stages.map(st => `
            <div style="border:1px solid #e2e8f0; border-radius:8px; padding:9px 11px; background:#fff;">
              <div style="font-size:11.5px; font-weight:800; color:#1d4ed8;">STEP ${escapeHtml(String(st.step || ''))} · ${escapeHtml(st.title || '')}</div>
              <div style="font-size:11.5px; color:#475569; margin-top:3px; line-height:1.4;">${escapeHtml(st.desc || '')}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    const consentSel = blueprintStageGrid.querySelector('#nuac-privacy-consent');
    if (consentSel) {
      consentSel.addEventListener('change', () => {
        policyState.privacyConsent = consentSel.value || '예';
      });
    }

    const bindNum = (id, key, fallback) => {
      const el = blueprintStageGrid.querySelector(`#${id}`);
      if (!el) return;
      el.addEventListener('change', () => {
        const v = Number(el.value);
        policyState[key] = Number.isFinite(v) && v >= 0 ? Math.round(v) : fallback;
      });
    };
    bindNum('nuac-delay-min', 'interSurveyDelayMinSec', 1);
    bindNum('nuac-delay-max', 'interSurveyDelayMaxSec', 2);

    const bindText = (id, key, fallback) => {
      const el = blueprintStageGrid.querySelector(`#${id}`);
      if (!el) return;
      el.addEventListener('change', () => {
        policyState[key] = String(el.value || '').trim() || fallback;
      });
    };
    bindText('nuac-advisor-region', 'advisorRegion', '서울');
    bindText('nuac-advisor-council', 'advisorCouncil', '강북구');
    bindText('nuac-advisor-name', 'advisorName', '변현주');

    const guardCb = blueprintStageGrid.querySelector('#nuac-stop-before-complete');
    if (guardCb) {
      guardCb.addEventListener('change', () => {
        policyState.stopBeforeComplete = Boolean(guardCb.checked);
        if (typeof onToggleSafetyGuard === 'function') onToggleSafetyGuard(policyState.stopBeforeComplete);
      });
    }
  }

  return policyState;
}
