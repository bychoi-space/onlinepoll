/**
 * [2026년 제2차 성인디지털문해능력 예비조사 (SNUM=6699)] STEP 2 전용 블루프린트/기준점 렌더러
 */
import { escapeHtml } from './blueprint-utils.js';

export function renderDigitalLiteracyBlueprint(data, {
  quotaDatabase = [],
  blueprintStageGrid,
  badgeMasterStatus,
  btnSaveBaseline,
  onToggleSafetyGuard = null
} = {}) {
  const policyState = {
    stopBeforeComplete: true,
    pacingMode: 'human',
    targetDurationMinSec: 420,
    targetDurationMaxSec: 600,
    interSurveyDelayMinSec: 12,
    interSurveyDelayMaxSec: 25,
    qqChoice: 2,
    allowScenarioSkip: true,
    ...(data?.blueprint?.defaultPolicy || {}),
    ...(data?.policy || {})
  };

  if (badgeMasterStatus) {
    badgeMasterStatus.textContent = '성인디지털문해능력 SNUM=6699 · 건당 7~10분 인간형 페이싱 · QQ(99%) 안전대기';
    badgeMasterStatus.className = 'badge-status pilot';
  }
  if (btnSaveBaseline) {
    btnSaveBaseline.disabled = false;
  }

  const doneCnt = quotaDatabase.filter(r => r.quotaStatus === 'completed' || r.quotaStatus === 'pilot_done' || r.surveyCompleted).length;
  const readyCnt = Math.max(0, quotaDatabase.length - doneCnt);
  const ageRules = Array.isArray(data?.blueprint?.ageGroupRules) ? data.blueprint.ageGroupRules : [];
  const sheetUrl = data?.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1ksmxxuIlNGmBh90i5_agX5N1xOWOzFR40dEidWiuthM/edit';
  const portalUrl = data?.portalUrl || 'https://g-smartdata.co.kr/Custom/6699/household/admin.html';
  const durMinDisplay = Math.max(1, Math.round((Number(policyState.targetDurationMinSec ?? 420)) / 60));
  const durMaxDisplay = Math.max(durMinDisplay, Math.round((Number(policyState.targetDurationMaxSec ?? 600)) / 60));

  if (blueprintStageGrid) {
    blueprintStageGrid.innerHTML = `
      <div style="grid-column: 1 / -1; background:#ffffff; border:1px solid #cbd5e1; border-radius:12px; padding:16px 18px; display:flex; flex-direction:column; gap:14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
          <div>
            <div style="font-size:15px; font-weight:800; color:#0f172a;">
              <i class="fa-solid fa-tablet-screen-button" style="color:#0284c7;"></i>
              2026년 제2차 성인디지털문해능력 예비조사 실행 기준점 (g-smartdata / seolmoon SNUM=6699)
            </div>
            <div style="font-size:12.5px; color:#475569; margin-top:3px;">
              작전1동(0201 · 아파트 10가구 20명) · 구월1동(0501 · 일반 10가구 20명) · 전체 ${quotaDatabase.length}명 (완료/안전대기 ${doneCnt}명 · 잔여 ${readyCnt}명)
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <a href="${escapeHtml(portalUrl)}" target="_blank" rel="noopener" class="btn-pill btn-pill-outline" style="font-size:12px; text-decoration:none;"><i class="fa-solid fa-up-right-from-square"></i> 가구원 포털 열기</a>
            ${sheetUrl ? `<a href="${escapeHtml(sheetUrl)}" target="_blank" rel="noopener" class="btn-pill btn-pill-outline" style="font-size:12px; text-decoration:none;"><i class="fa-solid fa-table"></i> 40명 응답설계 구글 시트</a>` : ''}
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(210px, 1fr)); gap:12px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:14px;">
          <div>
            <label style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:4px;">1명당 인간형 목표 소요시간 (분 · 기본 7~10분)</label>
            <div style="display:flex; align-items:center; gap:6px;">
              <input type="number" id="lit6699-dur-min" class="form-input" style="width:72px; padding:5px 8px; font-size:13px;" min="1" max="40" value="${durMinDisplay}" />
              <span style="color:#64748b;">~</span>
              <input type="number" id="lit6699-dur-max" class="form-input" style="width:72px; padding:5px 8px; font-size:13px;" min="1" max="40" value="${durMaxDisplay}" />
              <span style="font-size:12px; color:#64748b;">분</span>
            </div>
          </div>

          <div>
            <label style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:4px;">다음 설문 시작 전 대기시간 (초 · 기본 12~25초)</label>
            <div style="display:flex; align-items:center; gap:6px;">
              <input type="number" id="lit6699-delay-min" class="form-input" style="width:76px; padding:5px 8px; font-size:13px;" min="0" max="600" value="${Number(policyState.interSurveyDelayMinSec ?? 12)}" />
              <span style="color:#64748b;">~</span>
              <input type="number" id="lit6699-delay-max" class="form-input" style="width:76px; padding:5px 8px; font-size:13px;" min="0" max="600" value="${Number(policyState.interSurveyDelayMaxSec ?? 25)}" />
              <span style="font-size:12px; color:#64748b;">초</span>
            </div>
          </div>

          <div>
            <label style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:4px;">페이싱 모드</label>
            <select id="lit6699-pacing-mode" class="form-input" style="width:100%; padding:5px 8px; font-size:13px;">
              <option value="human" ${policyState.pacingMode !== 'fast' ? 'selected' : ''}>인간형 페이싱 (7~10분 자연 응답 · 권장)</option>
              <option value="fast" ${policyState.pacingMode === 'fast' ? 'selected' : ''}>고속 검증 모드 (테스트용 ~1.5분)</option>
            </select>
          </div>

          <div>
            <label style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:4px;">QQ(ZOOM 인지면접 8만원) 응답</label>
            <select id="lit6699-qq-choice" class="form-input" style="width:100%; padding:5px 8px; font-size:13px;">
              <option value="2" ${Number(policyState.qqChoice ?? 2) === 2 ? 'selected' : ''}>2번: 아니오 (권장)</option>
              <option value="1" ${Number(policyState.qqChoice ?? 2) === 1 ? 'selected' : ''}>1번: 예 (QQ1 연락처 입력)</option>
            </select>
          </div>

          <div style="display:flex; align-items:center; gap:8px; padding-top:14px;">
            <label style="display:flex; align-items:center; gap:6px; font-size:12.5px; font-weight:700; color:#0f172a; cursor:pointer;">
              <input type="checkbox" id="lit6699-stop-before-complete" ${policyState.stopBeforeComplete !== false ? 'checked' : ''} />
              QQ 완료 직전 99% 안전 대기 (체크 해제 시 100% 제출)
            </label>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:10px;">
          ${ageRules.map(rule => `
            <div style="border:1px solid #e2e8f0; border-radius:8px; padding:10px 12px; background:#fff;">
              <div style="font-size:13px; font-weight:800; color:#0369a1;">${escapeHtml(rule.ageGroup || '')}</div>
              <div style="font-size:12px; color:#334155; margin-top:4px;"><b>객관식 오답률:</b> ${escapeHtml(rule.wrongRange || '')}</div>
              <div style="font-size:12px; color:#475569; margin-top:2px;"><b>실습(B36~B40):</b> ${escapeHtml(rule.scenarios || '')}</div>
            </div>
          `).join('')}
        </div>
      </div>
    `;

    const bindNum = (id, key, fallback, multiplier = 1) => {
      const el = blueprintStageGrid.querySelector(`#${id}`);
      if (!el) return;
      el.addEventListener('change', () => {
        const v = Number(el.value);
        policyState[key] = Number.isFinite(v) ? Math.round(v * multiplier) : fallback;
      });
    };
    bindNum('lit6699-dur-min', 'targetDurationMinSec', 420, 60);
    bindNum('lit6699-dur-max', 'targetDurationMaxSec', 600, 60);
    bindNum('lit6699-delay-min', 'interSurveyDelayMinSec', 12);
    bindNum('lit6699-delay-max', 'interSurveyDelayMaxSec', 25);

    const pacingSel = blueprintStageGrid.querySelector('#lit6699-pacing-mode');
    if (pacingSel) {
      pacingSel.addEventListener('change', () => {
        policyState.pacingMode = pacingSel.value || 'human';
      });
    }
    const qqSel = blueprintStageGrid.querySelector('#lit6699-qq-choice');
    if (qqSel) {
      qqSel.addEventListener('change', () => {
        policyState.qqChoice = Number(qqSel.value || 2);
      });
    }
    const guardCb = blueprintStageGrid.querySelector('#lit6699-stop-before-complete');
    if (guardCb) {
      guardCb.addEventListener('change', () => {
        policyState.stopBeforeComplete = Boolean(guardCb.checked);
        if (typeof onToggleSafetyGuard === 'function') onToggleSafetyGuard(policyState.stopBeforeComplete);
      });
    }
  }

  return policyState;
}
