/**
 * [2026년 에너지총조사 수송부문 실태조사 - 자가용·관용차 (g-smartdata.co.kr / SNUM=6470)]
 * STEP 2 오토서베이 응답 가이드 설정 및 5중 물리·에너지 수지 요약 렌더러
 */
import { escapeHtml } from './blueprint-utils.js';

export function collectEnergyTransportPolicyFromDom(prevPolicy = {}) {
  const loginIdEl = document.getElementById('inp-etp-login-id');
  const loginPwEl = document.getElementById('inp-etp-login-pw');
  const ownershipEl = document.getElementById('sel-etp-ownership-strategy');
  const energyGuardEl = document.getElementById('sel-etp-energy-guard');
  const feltEffEl = document.getElementById('inp-etp-felt-eff-pct');
  const tripKnowEl = document.getElementById('inp-etp-trip-know-pct');

  const rawFelt = (feltEffEl && String(feltEffEl.value).trim() !== '')
    ? Number(feltEffEl.value)
    : Number(prevPolicy.feltEffRatioPct ?? 88);
  const rawTrip = (tripKnowEl && String(tripKnowEl.value).trim() !== '')
    ? Number(tripKnowEl.value)
    : Number(prevPolicy.tripKnowRatePct ?? 30);

  return {
    ...prevPolicy,
    stopBeforeComplete: true,
    loginId: loginIdEl ? String(loginIdEl.value || 'A105').trim() : (prevPolicy.loginId || 'A105'),
    loginPw: loginPwEl ? String(loginPwEl.value || 'A105').trim() : (prevPolicy.loginPw || 'A105'),
    ownershipStrategy: ownershipEl ? String(ownershipEl.value || 'auto_realistic') : (prevPolicy.ownershipStrategy || 'auto_realistic'),
    energyBalanceGuard: energyGuardEl ? String(energyGuardEl.value || 'strict_5way') : (prevPolicy.energyBalanceGuard || 'strict_5way'),
    feltEffRatioPct: Math.min(95, Math.max(78, Number.isFinite(rawFelt) ? rawFelt : 88)),
    tripKnowRatePct: Math.min(100, Math.max(0, Number.isFinite(rawTrip) ? rawTrip : 30))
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
    ownershipStrategy: 'auto_realistic',
    energyBalanceGuard: 'strict_5way',
    feltEffRatioPct: 88,
    tripKnowRatePct: 30,
    ...(data.policy || {})
  };

  const stages = Array.isArray(data.blueprint?.stages) ? data.blueprint.stages : [];
  const totalCnt = quotaDatabase.length;
  const seoulCnt = quotaDatabase.filter(q => q.region === '서울').length;
  const incheonCnt = quotaDatabase.filter(q => q.region === '인천').length;
  const gyeonggiCnt = quotaDatabase.filter(q => q.region === '경기').length;
  const vanCnt = quotaDatabase.filter(q => q.vehicleCategory === '승합').length;
  const truckCnt = quotaDatabase.filter(q => q.vehicleCategory === '화물').length;
  const officialCnt = quotaDatabase.filter(q => q.sq03Code === '03').length;
  const leaseCnt = quotaDatabase.filter(q => q.sq03Code === '02').length;
  const personalCnt = quotaDatabase.filter(q => !q.sq03Code || q.sq03Code === '01').length;
  const knowB07Cnt = quotaDatabase.filter(q => q.knowExactEffB07 === '01').length;
  const wait99Cnt = quotaDatabase.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
  const doneCnt = quotaDatabase.filter(q => q.quotaStatus === 'completed' || String(q.status || '').includes('완료(100%)')).length;

  if (badgeMasterStatus) {
    badgeMasterStatus.className = 'badge-status badge-blueprint ready';
    badgeMasterStatus.innerHTML = '<i class="fa-solid fa-shield-halved text-success"></i> KEEI 5중 에너지수지 정합 · 차종별 관용/개인 배분 · AGREE(99%) 안전대기 활성';
  }
  if (btnSaveBaseline) {
    btnSaveBaseline.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> 에너지총조사(수송·자가용) 오토서베이 가이드 저장';
  }

  blueprintStageGrid.innerHTML = `
    <div class="stage-card" style="grid-column: 1 / -1; border-left: 4px solid #2563eb;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; margin-bottom:14px;">
        <div>
          <h4 style="margin:0 0 6px 0; font-size:1.05rem;">🚛 2026년 에너지총조사 (수송부문 - 자가용·관용차) 오토서베이 응답 가이드 &amp; Contact 연동</h4>
          <p class="font-caption text-dim" style="margin:0; line-height:1.5;">
            김정례 조사원(<code>${escapeHtml(policy.loginId)}</code>) 단일 계정 총 <strong>${totalCnt}건</strong>
            (서울 <strong>${seoulCnt}건</strong> · 인천 <strong>${incheonCnt}건</strong> · 경기 <strong>${gyeonggiCnt}건</strong> / 승합 <strong>${vanCnt}건</strong> + 화물 <strong>${truckCnt}건</strong>) |
            보유형태: 개인보유 <strong>${personalCnt}건</strong> · 개인렌트/리스 <strong>${leaseCnt}건</strong> · 관용차전담 <strong>${officialCnt}건</strong> |
            트립연비 인지(B08): <strong>${knowB07Cnt}건</strong> |
            99% 안전대기 <strong>${wait99Cnt}건</strong> · 완료 <strong>${doneCnt}건</strong>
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
            <i class="fa-solid fa-file-excel text-success-color"></i> 46건 에너지수지·배정표 Excel 다운로드
          </a>
        </div>
      </div>

      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(215px, 1fr)); gap:12px; padding-top:12px; border-top:1px solid rgba(148,163,184,0.2);">
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">면접원 ID (RE_1=1 · RE_2=105 자동매핑)</label>
          <input type="text" id="inp-etp-login-id" class="figma-input" style="width:100%;" value="${escapeHtml(policy.loginId)}" />
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">면접원 비밀번호</label>
          <input type="text" id="inp-etp-login-pw" class="figma-input" style="width:100%;" value="${escapeHtml(policy.loginPw)}" />
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">차량 보유·운용 형태 가이드 (SQ03)</label>
          <select id="sel-etp-ownership-strategy" class="figma-input" style="width:100%;">
            <option value="auto_realistic" ${policy.ownershipStrategy === 'auto_realistic' ? 'selected' : ''}>[권장] 차종별 현실 배분 (소형=개인·렌트 / 중대형=관용차 전담)</option>
            <option value="prefer_official" ${policy.ownershipStrategy === 'prefer_official' ? 'selected' : ''}>15인승+ 승합·2.5톤+ 화물 관용차(03) 확대</option>
            <option value="all_personal" ${policy.ownershipStrategy === 'all_personal' ? 'selected' : ''}>전원 개인 차량 보유(01) 통일</option>
          </select>
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">에너지 수지 5중 검증 가드 (B01~B09)</label>
          <select id="sel-etp-energy-guard" class="figma-input" style="width:100%;">
            <option value="strict_5way" ${policy.energyBalanceGuard !== 'quota_raw' ? 'selected' : ''}>[권장] KEEI 5중 물리수지 자동정합 ON (오차 ±11% 이내)</option>
            <option value="quota_raw" ${policy.energyBalanceGuard === 'quota_raw' ? 'selected' : ''}>사전 계산된 쿼터 시트 값 고정 사용</option>
          </select>
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">체감연비 현실화율 (공인 대비 %, 78~95)</label>
          <input type="number" id="inp-etp-felt-eff-pct" class="figma-input" min="78" max="95" step="1" style="width:100%;" value="${escapeHtml(String(policy.feltEffRatioPct ?? 88))}" />
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">트립 실연비 인지 비중 (B07=01 %, 0~100)</label>
          <input type="number" id="inp-etp-trip-know-pct" class="figma-input" min="0" max="100" step="5" style="width:100%;" value="${escapeHtml(String(policy.tripKnowRatePct ?? 30))}" />
        </div>
      </div>

      <div style="margin-top:14px; padding:12px 14px; border-radius:10px; background:rgba(37,99,235,0.06); border:1px solid rgba(37,99,235,0.18);">
        <div class="font-caption font-bold" style="margin-bottom:8px; color:#1e40af;">
          📐 차종군별 사전 설정된 KEEI 에너지 수지 &amp; 응답 가이드 요약 (46건 전수 적용 완료)
        </div>
        <div style="overflow-x:auto;">
          <table style="width:100%; border-collapse:collapse; font-size:0.8rem; line-height:1.45;">
            <thead>
              <tr style="border-bottom:1px solid rgba(148,163,184,0.3); text-align:left;">
                <th style="padding:5px 8px;">차종군 (배정건수)</th>
                <th style="padding:5px 8px;">보유형태(SQ03) · 번호판(SQ04)</th>
                <th style="padding:5px 8px;">대표 모델(내장 LID) · 제원</th>
                <th style="padding:5px 8px;">2025 연간주행(B01) · 운행일(B03)</th>
                <th style="padding:5px 8px;">1회주유(B05) × 체감연비(B06) ≈ 주행(B09)</th>
              </tr>
            </thead>
            <tbody>
              <tr style="border-bottom:1px solid rgba(148,163,184,0.14);">
                <td style="padding:5px 8px;"><strong>소형 승합 15인 이하</strong> (17건)</td>
                <td style="padding:5px 8px;">개인보유(01)·장기렌트(02)·관용(03) · 흰색(02)</td>
                <td style="padding:5px 8px;">스타리아·스타렉스·카니발·쏠라티 (11~15인)</td>
                <td style="padding:5px 8px;">13,000 ~ 25,000km (주 4~6일)</td>
                <td style="padding:5px 8px;">48~58L × 6.1~10.1Km/L ≈ 320~560km (월 3~5회)</td>
              </tr>
              <tr style="border-bottom:1px solid rgba(148,163,184,0.14);">
                <td style="padding:5px 8px;"><strong>중대형 승합 25·46인</strong> (2건)</td>
                <td style="padding:5px 8px;">관용차량 전담운용(03) · 흰색(02)</td>
                <td style="padding:5px 8px;">카운티(25인)·유니버스(46인) · 대형면허</td>
                <td style="padding:5px 8px;">20,000 ~ 30,000km (주 5일)</td>
                <td style="padding:5px 8px;">72~185L × 4.2~6.0Km/L ≈ 430~780km (월 3~4회)</td>
              </tr>
              <tr style="border-bottom:1px solid rgba(148,163,184,0.14);">
                <td style="padding:5px 8px;"><strong>1톤 이하 픽업·카고·덤프</strong> (8건)</td>
                <td style="padding:5px 8px;">개인보유(01) / 덤프=관용(03) · 흰색(02)</td>
                <td style="padding:5px 8px;">포터·봉고(1,000kg) / 무쏘·콜로라도(400kg)</td>
                <td style="padding:5px 8px;">12,500 ~ 27,500km (주 4~6일)</td>
                <td style="padding:5px 8px;">46~55L × 5.7~9.8Km/L ≈ 290~510km (월 3~6회)</td>
              </tr>
              <tr style="border-bottom:1px solid rgba(148,163,184,0.14);">
                <td style="padding:5px 8px;"><strong>1~8톤 이상 밴·카고·덤프</strong> (14건)</td>
                <td style="padding:5px 8px;">1~3.5톤=개인·렌트 / 4.5~8.5톤·덤프=관용(03)</td>
                <td style="padding:5px 8px;">마스터밴·마이티·메가/프리마급 (1.2~8.5톤)</td>
                <td style="padding:5px 8px;">19,000 ~ 43,500km (주 5~6일)</td>
                <td style="padding:5px 8px;">56~205L × 3.9~9.5Km/L ≈ 420~810km (월 4~6회)</td>
              </tr>
              <tr>
                <td style="padding:5px 8px;"><strong>화물 전기트럭</strong> (5건)</td>
                <td style="padding:5px 8px;">개인보유(01)·개인리스(02) · 파란색(03)</td>
                <td style="padding:5px 8px;">포터 EV(428)·봉고 1T EV(765) · 1,000kg</td>
                <td style="padding:5px 8px;">15,000 ~ 22,500km (주 5~6일)</td>
                <td style="padding:5px 8px;">42~48kWh × 2.7~2.8Km/kWh ≈ 120~130km (월 10~14회)</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="font-caption text-dim" style="margin-top:8px;">
          🔒 <strong>고정 안전 원칙:</strong> ① <code>SQ03=04(법인차)</code>·<code>SQ04=04(노란색 영업용)</code>·<code>2025~2026년식</code> 스크리닝 탈락 원천 차단 · ② <code>I04</code> 저장 직후 <code>AGREE/GIFT01</code>에서 <strong>99% 완료직전 안전 대기</strong>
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
