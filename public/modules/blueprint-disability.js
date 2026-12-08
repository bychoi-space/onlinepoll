/**
 * [2026년 장애인 재난안전 실태조사 (메트릭스 SNUM=666)] STEP 2 전용 블루프린트/기준점 렌더러
 */
import { escapeHtml } from './blueprint-utils.js';

export function renderDisabilityBlueprint(data, {
  quotaDatabase = [],
  blueprintStageGrid,
  badgeMasterStatus,
  btnSaveBaseline,
  onToggleSafetyGuard = null
} = {}) {
  const policyState = {
    stopBeforeComplete: true,
    pacingMode: 'human',
    targetDurationMinSec: 135,
    targetDurationMaxSec: 175,
    interSurveyDelayMinSec: 15,
    interSurveyDelayMaxSec: 35,
    ...(data?.blueprint?.defaultPolicy || {}),
    ...(data?.policy || {})
  };

  if (badgeMasterStatus) {
    badgeMasterStatus.textContent = '장애인 재난안전 SNUM=666 · 2분15초~2분55초 페이싱 · DDQ 안전정지';
    badgeMasterStatus.className = 'badge-status pilot';
  }
  if (btnSaveBaseline) {
    btnSaveBaseline.disabled = false;
  }

  const doneCnt = quotaDatabase.filter(r => r.quotaStatus === 'completed' || r.quotaStatus === 'pilot_done' || r.surveyCompleted).length;
  const readyCnt = Math.max(0, quotaDatabase.length - doneCnt);
  const stages = Array.isArray(data?.blueprint?.stages) ? data.blueprint.stages : [];
  const sheetUrl = data?.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Yn6o4EDXNiPTGvBDJ9nh5X6t7Qm3U9F36vza-sgaRPI/edit';

  if (blueprintStageGrid) {
    blueprintStageGrid.innerHTML = `
      <div style="grid-column: 1 / -1; background:#ffffff; border:1px solid #cbd5e1; border-radius:12px; padding:16px 18px; display:flex; flex-direction:column; gap:14px;">
        <div style="display:flex; justify-content:space-between; align-items:center; flex-wrap:wrap; gap:10px;">
          <div>
            <div style="font-size:15px; font-weight:800; color:#0f172a;">
              <i class="fa-solid fa-wheelchair" style="color:#0284c7;"></i>
              2026년 장애인 재난안전 실태조사 자동화 실행 기준점 (메트릭스 SNUM=666 · 전 237노드)
            </div>
            <div style="font-size:12.5px; color:#475569; margin-top:3px;">
              강영미 22부(1181~1202) · 김정례 22부(1211~1232) · 센터 4부 · 전체 ${quotaDatabase.length}건 (완료/안전대기 ${doneCnt}건 · 잔여 ${readyCnt}건)
            </div>
          </div>
          <div style="display:flex; gap:8px; flex-wrap:wrap;">
            <a href="disability-semi-auto.html" target="_blank" rel="noopener" class="btn-pill btn-pill-outline" style="font-size:12px; text-decoration:none;"><i class="fa-solid fa-up-right-from-square"></i> 개별 수동/반자동 보기</a>
            ${sheetUrl ? `<a href="${escapeHtml(sheetUrl)}" target="_blank" rel="noopener" class="btn-pill btn-pill-outline" style="font-size:12px; text-decoration:none;"><i class="fa-solid fa-table"></i> 연동 구글 시트 열기</a>` : ''}
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:12px; background:#f8fafc; border:1px solid #e2e8f0; border-radius:10px; padding:14px;">
          <div>
            <label style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:4px;">1건당 설문 소요시간 (초 · 기본 2분15초~2분55초)</label>
            <div style="display:flex; align-items:center; gap:6px;">
              <input type="number" id="dis-dur-min" class="form-input" style="width:82px; padding:5px 8px; font-size:13px;" min="60" max="900" value="${Number(policyState.targetDurationMinSec || 135)}" />
              <span style="color:#64748b;">~</span>
              <input type="number" id="dis-dur-max" class="form-input" style="width:82px; padding:5px 8px; font-size:13px;" min="60" max="900" value="${Number(policyState.targetDurationMaxSec || 175)}" />
              <span style="font-size:12px; color:#64748b;">초</span>
            </div>
          </div>

          <div>
            <label style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:4px;">다음 설문 시작 전 대기시간 (초 · 기본 15~35초)</label>
            <div style="display:flex; align-items:center; gap:6px;">
              <input type="number" id="dis-delay-min" class="form-input" style="width:82px; padding:5px 8px; font-size:13px;" min="0" max="600" value="${Number(policyState.interSurveyDelayMinSec ?? 15)}" />
              <span style="color:#64748b;">~</span>
              <input type="number" id="dis-delay-max" class="form-input" style="width:82px; padding:5px 8px; font-size:13px;" min="0" max="600" value="${Number(policyState.interSurveyDelayMaxSec ?? 35)}" />
              <span style="font-size:12px; color:#64748b;">초</span>
            </div>
          </div>

          <div>
            <label style="display:block; font-size:12px; font-weight:700; color:#1e293b; margin-bottom:4px;">페이싱 모드</label>
            <select id="dis-pacing-mode" class="form-input" style="width:100%; padding:5px 8px; font-size:13px;">
              <option value="human" ${policyState.pacingMode !== 'fast' ? 'selected' : ''}>인간형 페이싱 (2분+ 자연 응답 · 권장)</option>
              <option value="fast" ${policyState.pacingMode === 'fast' ? 'selected' : ''}>고속 검증 모드 (테스트용)</option>
            </select>
          </div>

          <div style="display:flex; align-items:center; gap:8px; padding-top:16px;">
            <label style="display:flex; align-items:center; gap:6px; font-size:12.5px; font-weight:700; color:#0f172a; cursor:pointer;">
              <input type="checkbox" id="dis-stop-before-complete" ${policyState.stopBeforeComplete !== false ? 'checked' : ''} />
              DDQ 완료 직전 안전 대기 (체크 해제 시 100% 제출)
            </label>
          </div>
        </div>

        <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(260px, 1fr)); gap:10px;">
          ${stages.map(st => `
            <div style="border:1px solid #e2e8f0; border-radius:8px; padding:10px 12px; background:#fff;">
              <div style="font-size:12px; font-weight:700; color:#0369a1;">STEP ${escapeHtml(String(st.stage || ''))} · ${escapeHtml(st.pages || '')}</div>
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
    bindNum('dis-dur-min', 'targetDurationMinSec', 135);
    bindNum('dis-dur-max', 'targetDurationMaxSec', 175);
    bindNum('dis-delay-min', 'interSurveyDelayMinSec', 15);
    bindNum('dis-delay-max', 'interSurveyDelayMaxSec', 35);

    const pacingSel = blueprintStageGrid.querySelector('#dis-pacing-mode');
    if (pacingSel) {
      pacingSel.addEventListener('change', () => {
        policyState.pacingMode = pacingSel.value || 'human';
      });
    }
    const guardCb = blueprintStageGrid.querySelector('#dis-stop-before-complete');
    if (guardCb) {
      guardCb.addEventListener('change', () => {
        policyState.stopBeforeComplete = Boolean(guardCb.checked);
        if (typeof onToggleSafetyGuard === 'function') onToggleSafetyGuard(policyState.stopBeforeComplete);
      });
    }
  }

  return policyState;
}
