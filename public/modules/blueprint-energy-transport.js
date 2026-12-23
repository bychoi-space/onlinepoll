/**
 * [2026년 에너지총조사 수송부문 실태조사 - 자가용·관용차 (g-smartdata.co.kr / SNUM=6470)]
 * STEP 2 오토서베이 응답 가이드 설정 및 5중 물리·에너지 수지 요약 렌더러
 */
import { escapeHtml, configureStep2Header } from './blueprint-utils.js?v=20261204_sys_v5';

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

  configureStep2Header({
    showKstatGroups: false,
    showPresets: false,
    showTemplatePicker: false,
    showLegend: false,
    stepTitle: '2026년 에너지총조사 수송부문(자가용·관용차) KEEI 5중 에너지수지 기준점',
    stepSubtitle: '연간 주행거리 · 공인/체감연비 · 월간 유류비 · 트립 로그 간 5중 물리 정합성과 AGREE(99%) 안전대기를 관리합니다.'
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

  const surveyorIdUpper = String(policy.loginId || 'A105').trim().toUpperCase();
  const surveyorName = surveyorIdUpper === 'A101' ? '강영미' : (surveyorIdUpper === 'A119' ? '지연옥' : (surveyorIdUpper === 'A117' ? '홍려원' : '김정례'));
  const re2Code = surveyorIdUpper.replace(/^A/i, '') || '105';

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
            ${escapeHtml(surveyorName)} 조사원(<code>${escapeHtml(policy.loginId)}</code> · RE_2=<code>${escapeHtml(re2Code)}</code>) 단일 계정 총 <strong>${totalCnt}건</strong>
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
            <i class="fa-solid fa-file-excel text-success-color"></i> ${totalCnt || 46}건 에너지수지·배정표 Excel 다운로드
          </a>
        </div>
      </div>

      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(215px, 1fr)); gap:12px; padding-top:12px; border-top:1px solid rgba(148,163,184,0.2);">
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">면접원 ID (RE_1=1 · RE_2=${escapeHtml(re2Code)} 자동매핑)</label>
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
          📐 차종군별 사전 설정된 KEEI 에너지 수지 &amp; 응답 가이드 요약 (${totalCnt || 46}건 전수 적용 완료)
        </div>
        <div style="overflow-x:auto;">
          <table style="width:100%; border-collapse:collapse; font-size:0.8rem; line-height:1.45;">
            <thead>
              <tr style="border-bottom:1px solid rgba(148,163,184,0.3); text-align:left;">
                <th style="padding:5px 8px;">차종군 (배정)</th>
                <th style="padding:5px 8px;">보유형태(SQ03) · 번호판(SQ04)</th>
                <th style="padding:5px 8px;">대표 모델(내장 LID) · 제원</th>
                <th style="padding:5px 8px;">2025 연간주행(B01) · 운행일(B03)</th>
                <th style="padding:5px 8px;">1회주유(B05) × 체감연비(B06) ≈ 주행(B09)</th>
              </tr>
            </thead>
            <tbody>
              <tr style="border-bottom:1px solid rgba(148,163,184,0.14);">
                <td style="padding:5px 8px;"><strong>소형 승합 15인 이하</strong></td>
                <td style="padding:5px 8px;">개인보유(01)·장기렌트(02)·관용(03) · 흰색(02)</td>
                <td style="padding:5px 8px;">스타리아·스타렉스·카니발·쏠라티 (11~15인)</td>
                <td style="padding:5px 8px;">13,000 ~ 25,000km (주 4~6일)</td>
                <td style="padding:5px 8px;">48~58L × 6.1~10.1Km/L ≈ 320~560km (월 3~5회)</td>
              </tr>
              <tr style="border-bottom:1px solid rgba(148,163,184,0.14);">
                <td style="padding:5px 8px;"><strong>중대형 승합 25·46인</strong></td>
                <td style="padding:5px 8px;">관용차량 전담운용(03) · 흰색(02)</td>
                <td style="padding:5px 8px;">카운티(25인)·유니버스(46인) · 대형면허</td>
                <td style="padding:5px 8px;">20,000 ~ 30,000km (주 5일)</td>
                <td style="padding:5px 8px;">72~185L × 4.2~6.0Km/L ≈ 430~780km (월 3~4회)</td>
              </tr>
              <tr style="border-bottom:1px solid rgba(148,163,184,0.14);">
                <td style="padding:5px 8px;"><strong>1톤 이하 픽업·카고·덤프</strong></td>
                <td style="padding:5px 8px;">개인보유(01) / 덤프=관용(03) · 흰색(02)</td>
                <td style="padding:5px 8px;">포터·봉고(1,000kg) / 무쏘·콜로라도(400kg)</td>
                <td style="padding:5px 8px;">12,500 ~ 27,500km (주 4~6일)</td>
                <td style="padding:5px 8px;">46~55L × 5.7~9.8Km/L ≈ 290~510km (월 3~6회)</td>
              </tr>
              <tr style="border-bottom:1px solid rgba(148,163,184,0.14);">
                <td style="padding:5px 8px;"><strong>1~8톤 이상 밴·카고·덤프</strong></td>
                <td style="padding:5px 8px;">1~3.5톤=개인·렌트 / 4.5~8.5톤·덤프=관용(03)</td>
                <td style="padding:5px 8px;">마스터밴·마이티·메가/프리마급 (1.2~8.5톤)</td>
                <td style="padding:5px 8px;">19,000 ~ 43,500km (주 5~6일)</td>
                <td style="padding:5px 8px;">56~205L × 3.9~9.5Km/L ≈ 420~810km (월 4~6회)</td>
              </tr>
              <tr>
                <td style="padding:5px 8px;"><strong>화물 전기트럭</strong></td>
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

/**
 * [2026년 에너지총조사 수송부문 실태조사 - 영업용 개인택시·개인화물 (gift.globalri.it ➔ svybx.kr/sp7/S21756wrhm32)]
 * STEP 2 오토서베이 응답 가이드 설정 수집기 및 렌더러
 */
export function collectEnergyTransportCommercialPolicyFromDom(prevPolicy = {}) {
  const loginIdEl = document.getElementById('inp-etc-login-id');
  const loginPwEl = document.getElementById('inp-etc-login-pw');
  const submitModeEl = document.getElementById('sel-etc-submit-mode');
  const durationEl = document.getElementById('inp-etc-target-duration-sec');
  const taxiEvEl = document.getElementById('inp-etc-taxi-ev-pct');
  const kmScaleEl = document.getElementById('inp-etc-km-scale-pct');
  const effScaleEl = document.getElementById('inp-etc-eff-scale-pct');
  const e1El = document.getElementById('sel-etc-e1-policy');
  const e3El = document.getElementById('sel-etc-e3-pair');
  const e4El = document.getElementById('sel-etc-e4-freight');
  const e5El = document.getElementById('sel-etc-e5-hydrogen');
  const e6El = document.getElementById('sel-etc-e6-taxi-tech');
  const e7El = document.getElementById('sel-etc-e7-tire');

  const rawEv = (taxiEvEl && String(taxiEvEl.value).trim() !== '')
    ? Number(taxiEvEl.value)
    : Number(prevPolicy.taxiEvSharePct ?? 25);
  const rawKm = (kmScaleEl && String(kmScaleEl.value).trim() !== '')
    ? Number(kmScaleEl.value)
    : Number(prevPolicy.kmScalePct ?? 100);
  const rawEff = (effScaleEl && String(effScaleEl.value).trim() !== '')
    ? Number(effScaleEl.value)
    : Number(prevPolicy.effScalePct ?? 100);
  const rawDur = (durationEl && String(durationEl.value).trim() !== '')
    ? Number(durationEl.value)
    : Number(prevPolicy.targetDurationSec ?? 175);
  const stopBeforeComplete = (submitModeEl && (submitModeEl.value === 'safe_wait' || submitModeEl.value === 'complete_100'))
    ? submitModeEl.value === 'safe_wait'
    : (prevPolicy.stopBeforeComplete !== undefined ? Boolean(prevPolicy.stopBeforeComplete) : true);

  return {
    ...prevPolicy,
    stopBeforeComplete,
    targetDurationSec: Math.min(420, Math.max(60, Number.isFinite(rawDur) ? rawDur : 175)),
    loginId: loginIdEl ? String(loginIdEl.value || prevPolicy.loginId || 'A105').trim() : (prevPolicy.loginId || 'A105'),
    loginPw: loginPwEl ? String(loginPwEl.value || prevPolicy.loginPw || 'A105').trim() : (prevPolicy.loginPw || 'A105'),
    taxiEvSharePct: Math.min(60, Math.max(0, Number.isFinite(rawEv) ? rawEv : 25)),
    kmScalePct: Math.min(130, Math.max(75, Number.isFinite(rawKm) ? rawKm : 100)),
    effScalePct: Math.min(120, Math.max(80, Number.isFinite(rawEff) ? rawEff : 100)),
    e1DefaultPolicy: e1El ? String(e1El.value || 'AUTO') : (prevPolicy.e1DefaultPolicy || 'AUTO'),
    e3PrimaryPair: e3El ? String(e3El.value || '5,6') : (prevPolicy.e3PrimaryPair || '5,6'),
    e4FreightPolicy: e4El ? String(e4El.value || '1') : (prevPolicy.e4FreightPolicy || '1'),
    e5HydrogenPolicy: e5El ? String(e5El.value || '1') : (prevPolicy.e5HydrogenPolicy || '1'),
    e6TaxiTechPolicy: e6El ? String(e6El.value || '2') : (prevPolicy.e6TaxiTechPolicy || '2'),
    e7TireGradePolicy: e7El ? String(e7El.value || '3') : (prevPolicy.e7TireGradePolicy || '3')
  };
}

export function renderEnergyTransportCommercialBlueprint(data = {}, {
  campId = 'camp_energy_transport_commercial_a105',
  quotaDatabase = [],
  blueprintStageGrid,
  badgeMasterStatus,
  btnSaveBaseline,
  onOpenBindCapiModal = null,
  onToggleSafetyGuard = null
} = {}) {
  if (!blueprintStageGrid) return data.policy || {};

  configureStep2Header({
    showKstatGroups: false,
    showPresets: false,
    showTemplatePicker: false,
    showLegend: false,
    stepTitle: '2026년 에너지총조사 수송부문(영업용 개인택시·화물) KEEI 기준점',
    stepSubtitle: 'GIFT CAPI 슬롯 연동 · A3 라디오 · D1/D3 차량·연료 DB 검증 · 다변화 객관식(E1~E7) · 약 3분 페이싱을 관리합니다.'
  });

  const policy = {
    stopBeforeComplete: true,
    targetDurationSec: 175,
    loginId: 'A105',
    loginPw: 'A105',
    taxiEvSharePct: 25,
    kmScalePct: 100,
    effScalePct: 100,
    e1DefaultPolicy: 'AUTO',
    e3PrimaryPair: '5,6',
    e4FreightPolicy: '1',
    e5HydrogenPolicy: '1',
    e6TaxiTechPolicy: '2',
    e7TireGradePolicy: '3',
    ...(data.policy || {})
  };

  if (typeof onToggleSafetyGuard === 'function') {
    onToggleSafetyGuard(Boolean(policy.stopBeforeComplete));
  }

  const surveyorIdUpper = String(policy.loginId || 'A105').trim().toUpperCase();
  const surveyorName = surveyorIdUpper === 'A101' ? '강영미' : (surveyorIdUpper === 'A119' ? '지연옥' : (surveyorIdUpper === 'A117' ? '홍려원' : '김정례'));
  const stages = Array.isArray(data.blueprint?.stages) ? data.blueprint.stages : [];

  const totalCnt = quotaDatabase.length;
  const seoulCnt = quotaDatabase.filter(q => q.region === '서울').length;
  const incheonCnt = quotaDatabase.filter(q => q.region === '인천').length;
  const gyeonggiCnt = quotaDatabase.filter(q => q.region === '경기').length;
  const taxiCnt = quotaDatabase.filter(q => q.sectorCode === 'TAXI' || String(q.sectorLabel || '').includes('택시')).length;
  const freightCnt = quotaDatabase.filter(q => q.sectorCode === 'FREIGHT' || String(q.sectorLabel || '').includes('화물')).length;
  const boundCnt = quotaDatabase.filter(q => Boolean(q.capiResid || q.slotUrl || q.surveyUrl)).length;
  const wait99Cnt = quotaDatabase.filter(q => q.quotaStatus === 'pilot_done' || String(q.status || '').includes('99%')).length;
  const doneCnt = quotaDatabase.filter(q => q.quotaStatus === 'completed' || String(q.status || '').includes('완료(100%)')).length;

  const updateMasterBadge = () => {
    if (!badgeMasterStatus) return;
    badgeMasterStatus.className = policy.stopBeforeComplete
      ? 'badge-status badge-blueprint pilot'
      : 'badge-status badge-blueprint completed';
    badgeMasterStatus.innerHTML = policy.stopBeforeComplete
      ? '<i class="fa-solid fa-taxi text-warning"></i> A3 라디오 · D1/D3 연료DB 검증 · 객관식 무중복 분산 · Out.asp 직전(99%) 안전대기'
      : '<i class="fa-solid fa-taxi text-success"></i> A3 라디오 · D1/D3 연료DB 검증 · 객관식 무중복 분산 · 100% 최종 완료(Out.asp) 제출 활성';
  };
  updateMasterBadge();
  if (btnSaveBaseline) {
    btnSaveBaseline.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> 에너지총조사(수송·영업용) 오토서베이 가이드 저장';
  }

  blueprintStageGrid.innerHTML = `
    <div class="stage-card" style="grid-column: 1 / -1; border-left: 4px solid #059669;">
      <div style="display:flex; justify-content:space-between; align-items:flex-start; gap:12px; flex-wrap:wrap; margin-bottom:14px;">
        <div>
          <h4 style="margin:0 0 6px 0; font-size:1.05rem;">🚕 2026년 에너지총조사 (수송부문 - 영업용 개인택시·개인화물) 오토서베이 응답 가이드 &amp; GIFT CAPI 연동</h4>
          <p class="font-caption text-dim" style="margin:0; line-height:1.5;">
            ${escapeHtml(surveyorName)} 조사원(<code>${escapeHtml(policy.loginId)}</code>, 사용자유형: <strong>[면접원]</strong>) 총 <strong>${totalCnt || 23}건</strong>
            (서울 <strong>${seoulCnt}건</strong> · 인천 <strong>${incheonCnt}건</strong> · 경기 <strong>${gyeonggiCnt}건</strong> / 개인택시 <strong>${taxiCnt}건</strong> + 개인화물 <strong>${freightCnt}건</strong>) |
            GIFT CAPI 바인딩: <strong>${boundCnt}/${totalCnt || 23}건</strong> |
            99% 안전대기 <strong>${wait99Cnt}건</strong> · 완료 <strong>${doneCnt}건</strong>
          </p>
        </div>
        <div style="display:flex; gap:8px; flex-wrap:wrap;">
          <a href="https://gift.globalri.it/outsourcing-login" target="_blank" rel="noopener noreferrer" class="btn-pill btn-pill-secondary btn-pill-small font-bold" style="text-decoration:none;" title="로그인 시 반드시 사용자유형 [면접원] 탭을 선택하세요">
            <i class="fa-solid fa-right-to-bracket text-primary-color"></i> GIFT 포털 로그인 열기 ([면접원])
          </a>
          <a href="https://gift.globalri.it/project/pt-project" target="_blank" rel="noopener noreferrer" class="btn-pill btn-pill-secondary btn-pill-small font-bold" style="text-decoration:none;" title="[조사 새로 시작] ➔ 하단 그리드 [조사시작] 클릭 후 svybx.kr URL을 복사하세요">
            <i class="fa-solid fa-up-right-from-square text-primary-color"></i> GIFT 조사화면(pt-project) 열기
          </a>
          <button type="button" id="btn-etc-bp-auto-bind-capi" class="btn-pill btn-pill-primary btn-pill-small font-bold" title="GIFT 포털(pt-project)에 자동 로그인하여 생성해 둔 CAPI URL을 일괄 수집·바인딩합니다">
            <i class="fa-solid fa-wand-magic-sparkles"></i> ⚡ GIFT 생성 URL 일괄 자동바인딩
          </button>
          <button type="button" id="btn-etc-bp-bind-capi" class="btn-pill btn-pill-secondary btn-pill-small font-bold">
            <i class="fa-solid fa-link"></i> 🔗 URL 직접 붙여넣기
          </button>
          <a href="/api/campaigns/${escapeHtml(campId)}/export-answers-xlsx" class="btn-pill btn-pill-secondary btn-pill-small font-bold" style="text-decoration:none;">
            <i class="fa-solid fa-file-excel text-success-color"></i> ${totalCnt || 23}건 에너지수지·배정표 Excel 다운로드
          </a>
        </div>
      </div>

      <div style="display:grid; grid-template-columns: repeat(auto-fit, minmax(210px, 1fr)); gap:12px; padding-top:12px; border-top:1px solid rgba(148,163,184,0.2);">
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">GIFT 면접원 ID ([면접원] 탭)</label>
          <input type="text" id="inp-etc-login-id" class="figma-input" style="width:100%;" value="${escapeHtml(policy.loginId)}" />
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">면접원 비밀번호</label>
          <input type="text" id="inp-etc-login-pw" class="figma-input" style="width:100%;" value="${escapeHtml(policy.loginPw)}" />
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">배치 완료 모드 (제출 vs 안전대기)</label>
          <select id="sel-etc-submit-mode" class="figma-input" style="width:100%;">
            <option value="complete_100" ${!policy.stopBeforeComplete ? 'selected' : ''}>✅ 100% 최종 완료 제출 (Out.asp 완료)</option>
            <option value="safe_wait" ${policy.stopBeforeComplete ? 'selected' : ''}>🛑 99% 완료 직전(E4/E7) 안전 대기</option>
          </select>
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">건당 목표 체류시간 (초, 권장 175초 ≈ 3분)</label>
          <input type="number" id="inp-etc-target-duration-sec" class="figma-input" min="60" max="420" step="5" style="width:100%;" value="${escapeHtml(String(policy.targetDurationSec ?? 175))}" />
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">개인택시 전기차 비중 (%, 0~60)</label>
          <input type="number" id="inp-etc-taxi-ev-pct" class="figma-input" min="0" max="60" step="5" style="width:100%;" value="${escapeHtml(String(policy.taxiEvSharePct ?? 25))}" />
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">연간 주행거리 배율 (%, 기본 100)</label>
          <input type="number" id="inp-etc-km-scale-pct" class="figma-input" min="75" max="130" step="5" style="width:100%;" value="${escapeHtml(String(policy.kmScalePct ?? 100))}" />
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">평균 연비 보정 배율 (%, 기본 100)</label>
          <input type="number" id="inp-etc-eff-scale-pct" class="figma-input" min="80" max="120" step="5" style="width:100%;" value="${escapeHtml(String(policy.effScalePct ?? 100))}" />
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">친환경차 도입계획 모드 (E1)</label>
          <select id="sel-etc-e1-policy" class="figma-input" style="width:100%;">
            <option value="AUTO" ${policy.e1DefaultPolicy === 'AUTO' ? 'selected' : ''}>[권장] 차종·연료별 현실 자동 분산 (전기=1 / LPG·경유=3·4·5)</option>
            <option value="4" ${policy.e1DefaultPolicy === '4' ? 'selected' : ''}>내연기관 전체: 도입 검토 중(4) 우선</option>
            <option value="5" ${policy.e1DefaultPolicy === '5' ? 'selected' : ''}>내연기관 전체: 도입계획 없음(5 + E2 사유)</option>
          </select>
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">온실가스 감축 1·2순위 정책 (E3)</label>
          <select id="sel-etc-e3-pair" class="figma-input" style="width:100%;">
            <option value="5,6" ${policy.e3PrimaryPair === '5,6' ? 'selected' : ''}>[권장] 슬롯별 다변화 기본 (친환경차 보급 5 · 고연비 지원 6 중심)</option>
            <option value="4,5" ${policy.e3PrimaryPair === '4,5' ? 'selected' : ''}>경제운전 지원(4) + 친환경차 보급 확대(5)</option>
            <option value="5,3" ${policy.e3PrimaryPair === '5,3' ? 'selected' : ''}>친환경차 보급 확대(5) + 연비제도 강화(3)</option>
          </select>
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">화물차 친환경 교체 지원 (E4)</label>
          <select id="sel-etc-e4-freight" class="figma-input" style="width:100%;">
            <option value="1" ${policy.e4FreightPolicy === '1' ? 'selected' : ''}>[권장] 개체비용 지원 확대 (1)</option>
            <option value="2" ${policy.e4FreightPolicy === '2' ? 'selected' : ''}>충전 인프라 확충 (2)</option>
            <option value="3" ${policy.e4FreightPolicy === '3' ? 'selected' : ''}>친환경 화물차 운송장려금 (3)</option>
          </select>
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">수소버스 보급 지원정책 (E5)</label>
          <select id="sel-etc-e5-hydrogen" class="figma-input" style="width:100%;">
            <option value="1" ${policy.e5HydrogenPolicy === '1' ? 'selected' : ''}>[권장] 차량 구매보조금 확대 (1)</option>
            <option value="2" ${policy.e5HydrogenPolicy === '2' ? 'selected' : ''}>수소 연료보조금 확대 (2)</option>
            <option value="3" ${policy.e5HydrogenPolicy === '3' ? 'selected' : ''}>수소충전소 인프라 확충 (3)</option>
          </select>
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">개인택시 선호 신기술차 (E6)</label>
          <select id="sel-etc-e6-taxi-tech" class="figma-input" style="width:100%;">
            <option value="2" ${policy.e6TaxiTechPolicy === '2' ? 'selected' : ''}>[권장] 전기택시(2) · 하이브리드(1) 현실 배분</option>
            <option value="1" ${policy.e6TaxiTechPolicy === '1' ? 'selected' : ''}>하이브리드 택시(1) 우선</option>
            <option value="3" ${policy.e6TaxiTechPolicy === '3' ? 'selected' : ''}>수소전기 택시(3) 우선</option>
          </select>
        </div>
        <div>
          <label class="font-caption font-bold" style="display:block; margin-bottom:4px;">택시 타이어 효율등급 기본값 (E7_2·3)</label>
          <select id="sel-etc-e7-tire" class="figma-input" style="width:100%;">
            <option value="3" ${policy.e7TireGradePolicy === '3' ? 'selected' : ''}>[권장] 2~3등급 현실 배분 (전기=2등급 / LPG=3등급)</option>
            <option value="2" ${policy.e7TireGradePolicy === '2' ? 'selected' : ''}>고효율 2등급 우선</option>
            <option value="9" ${policy.e7TireGradePolicy === '9' ? 'selected' : ''}>모름(9) 허용</option>
          </select>
        </div>
      </div>

      <div style="margin-top:14px; padding:12px 14px; border-radius:10px; background:rgba(5,150,105,0.06); border:1px solid rgba(5,150,105,0.2);">
        <div class="font-caption font-bold" style="margin-bottom:8px; color:#065f46;">
          📐 영업용 업종·차종별 KEEI 에너지 수지 &amp; 응답 가이드 요약 (${totalCnt || 23}건 전수 실측DB 배정 완료)
        </div>
        <div style="overflow-x:auto;">
          <table style="width:100%; border-collapse:collapse; font-size:0.8rem; line-height:1.45;">
            <thead>
              <tr style="border-bottom:1px solid rgba(148,163,184,0.3); text-align:left;">
                <th style="padding:5px 8px;">업종 · 사업형태(A3)</th>
                <th style="padding:5px 8px;">지역 배분 (23건)</th>
                <th style="padding:5px 8px;">차종 · 형태 · 연료</th>
                <th style="padding:5px 8px;">2025 연간주행 ÷ 연비 = 연간소비량</th>
                <th style="padding:5px 8px;">연간 수송실적 · 안전대기 지점</th>
              </tr>
            </thead>
            <tbody>
              <tr style="border-bottom:1px solid rgba(148,163,184,0.14);">
                <td style="padding:5px 8px;"><strong>개인택시 LPG</strong> (A3=4)</td>
                <td style="padding:5px 8px;">서울 5 · 인천 4 · 경기 3 (총 12건 중 9건)</td>
                <td style="padding:5px 8px;">중형·대형(쏘나타·K5·그랜저 LPi) · 개인(2)</td>
                <td style="padding:5px 8px;">46,500~63,500km ÷ 7.1~8.2km/ℓ = 5,886~8,581ℓ</td>
                <td style="padding:5px 8px;">4,350 ~ 6,450인 · <code>svyF017(E7)</code> 99% 대기</td>
              </tr>
              <tr style="border-bottom:1px solid rgba(148,163,184,0.14);">
                <td style="padding:5px 8px;"><strong>개인택시 전기</strong> (A3=4)</td>
                <td style="padding:5px 8px;">권역별 1건씩 배분 (총 3건, 25%)</td>
                <td style="padding:5px 8px;">대형(아이오닉5·EV6 택시) · 개인(2) · 전기(4)</td>
                <td style="padding:5px 8px;">54,000~61,500km ÷ 5.1~5.4km/kWh = 10,385~11,604kWh</td>
                <td style="padding:5px 8px;">5,200 ~ 6,550인 · <code>svyF017(E7)</code> 99% 대기</td>
              </tr>
              <tr style="border-bottom:1px solid rgba(148,163,184,0.14);">
                <td style="padding:5px 8px;"><strong>용달화물 1톤 이하</strong> (A3=11)</td>
                <td style="padding:5px 8px;">서울 3 · 인천 4 · 경기 4 중 소형 배분</td>
                <td style="padding:5px 8px;">포터II·봉고III 1톤(경유·LPG·전기탑차) · 직영(1)</td>
                <td style="padding:5px 8px;">34,500~48,500km ÷ 연비 = 경유·LPG(ℓ) / 전기(kWh)</td>
                <td style="padding:5px 8px;">210 ~ 390톤 · <code>svyF015(E5)</code> 99% 대기</td>
              </tr>
              <tr>
                <td style="padding:5px 8px;"><strong>개별화물 1~5톤</strong> (A3=10)</td>
                <td style="padding:5px 8px;">서울·인천·경기 중형 카고·윙바디 배분</td>
                <td style="padding:5px 8px;">마이티 2.5~3.5톤·파비스 4.5톤(경유) · 직영(1)</td>
                <td style="padding:5px 8px;">49,000~62,000km ÷ 5.3~6.8km/ℓ = 7,538~11,481ℓ</td>
                <td style="padding:5px 8px;">620 ~ 1,260톤 · <code>svyF015(E5)</code> 99% 대기</td>
              </tr>
            </tbody>
          </table>
        </div>
        <div class="font-caption text-dim" style="margin-top:8px;">
          🔒 <strong>고정 안전 원칙:</strong> ① GIFT <code>[조사 새로 시작] ➔ [조사시작]</code>에서 발급된 <code>CAPI_...</code> URL 바인딩 후 실행 · ② 신규 CAPI 슬롯의 <code>A3</code> hidden 공백 버그 자동 보정 및 <code>D3_5none=1</code>/<code>SQ1_5none=1</code> 정합 처리 · ③ <code>Out.asp</code> 진입 직전 마지막 문항(<code>svyF017</code>/<code>svyF015</code>) 입력 후 <strong>99% 완료직전 안전 대기</strong>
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

  const selSubmitMode = document.getElementById('sel-etc-submit-mode');
  if (selSubmitMode) {
    selSubmitMode.addEventListener('change', () => {
      policy.stopBeforeComplete = selSubmitMode.value === 'safe_wait';
      updateMasterBadge();
      if (typeof onToggleSafetyGuard === 'function') {
        onToggleSafetyGuard(Boolean(policy.stopBeforeComplete));
      }
    });
  }

  const bindBtn = document.getElementById('btn-etc-bp-bind-capi');
  if (bindBtn && typeof onOpenBindCapiModal === 'function') {
    bindBtn.addEventListener('click', () => onOpenBindCapiModal());
  }

  const autoBindBtn = document.getElementById('btn-etc-bp-auto-bind-capi');
  if (autoBindBtn && campId) {
    autoBindBtn.addEventListener('click', async () => {
      const loginIdVal = (document.getElementById('inp-etc-login-id')?.value || policy.loginId || '').trim();
      const loginPwVal = (document.getElementById('inp-etc-login-pw')?.value || policy.loginPw || loginIdVal).trim();
      const origHtml = autoBindBtn.innerHTML;
      autoBindBtn.disabled = true;
      autoBindBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> GIFT 포털 URL 수집 중...';
      try {
        const resp = await fetch(`/api/campaigns/${encodeURIComponent(campId)}/auto-bind-gift-capi`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ loginId: loginIdVal, loginPw: loginPwVal })
        });
        const data = await resp.json();
        if (!resp.ok || !data.success) {
          throw new Error(data.error || 'GIFT URL 자동 바인딩에 실패했습니다.');
        }
        alert(data.message || `GIFT URL ${data.boundCount}건 바인딩 완료!`);
        window.location.reload();
      } catch (err) {
        alert(`GIFT 자동 바인딩 실패: ${err.message}`);
      } finally {
        autoBindBtn.disabled = false;
        autoBindBtn.innerHTML = origHtml;
      }
    });
  }

  return policy;
}
