/**
 * 2026 장애인 재난안전 실태조사 (강영미·김정례 44부) 반자동 웹 대시보드 컨트롤러
 * - 서버 영속 API(/api/disability-semi-auto/state, /done) + localStorage 캐시 이중 보관
 * - 설문 탭 완료 시 window.opener.postMessage & Tampermonkey GM 브릿지 실시간 자동 완료 반영
 */

const DONE_KEY = 'DIS2026_DONE_UIDS_V1';
const DONE_META_KEY = 'DIS2026_DONE_META_V1';
const PROXY_REL_MAP = { 1: '배우자', 2: '부모', 3: '자녀', 4: '형제자매', 5: '친척', 6: '활동지원사', 7: '기타' };

let RECORDS = [];
let BASE_URL = '';
let RESERVE_KANG = [];
let RESERVE_KIM = [];
let SCRIPT_VERSION = '1.5.1';
let doneMap = {};
let doneMetaMap = {};

const state = { seg: 'ALL', q: '', selUid: '' };
let toastTimer = null;

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatMinSec(sec) {
  const s = Math.max(0, Math.floor(Number(sec) || 0));
  const m = Math.floor(s / 60);
  const r = s % 60;
  return `${m < 10 ? '0' : ''}${m}:${r < 10 ? '0' : ''}${r}`;
}

function saveLocalCache() {
  try { localStorage.setItem(DONE_KEY, JSON.stringify(doneMap)); } catch (_) {}
  try { localStorage.setItem(DONE_META_KEY, JSON.stringify(doneMetaMap)); } catch (_) {}
}

function loadLocalCache() {
  let d = {};
  let m = {};
  try { d = JSON.parse(localStorage.getItem(DONE_KEY) || '{}'); } catch (_) {}
  try { m = JSON.parse(localStorage.getItem(DONE_META_KEY) || '{}'); } catch (_) {}
  return { done: d && typeof d === 'object' ? d : {}, meta: m && typeof m === 'object' ? m : {} };
}

function showToast(msg, isSuccess = false) {
  const t = document.getElementById('toast');
  if (!t) return;
  t.textContent = msg;
  t.classList.toggle('success', Boolean(isSuccess));
  t.classList.add('visible');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    t.classList.remove('visible');
  }, 3600);
}

function copyText(txt, msg) {
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt).then(() => showToast(msg, true)).catch(() => fallbackCopy(txt, msg));
  } else {
    fallbackCopy(txt, msg);
  }
}

function fallbackCopy(txt, msg) {
  const ta = document.createElement('textarea');
  ta.value = txt;
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  document.body.removeChild(ta);
  showToast(msg, true);
}

function downloadFile(name, content, mime) {
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

async function persistDoneToServer(payload) {
  try {
    const res = await fetch('/api/disability-semi-auto/done', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (res.ok) {
      const json = await res.json();
      if (json && json.done && typeof json.done === 'object') {
        doneMap = json.done;
        doneMetaMap = json.meta || {};
        saveLocalCache();
      }
      const badge = document.getElementById('dis-sync-badge');
      if (badge) badge.textContent = '서버 저장 완료';
    }
  } catch (err) {
    console.warn('[DisabilitySemiAuto] 서버 저장 실패(로컬 유지):', err?.message || err);
  }
}

async function toggleDone(uid) {
  const uidStr = String(uid);
  const nextVal = !doneMap[uidStr];
  if (nextVal) {
    doneMap[uidStr] = true;
    doneMetaMap[uidStr] = doneMetaMap[uidStr] || { completedAt: Date.now() };
  } else {
    delete doneMap[uidStr];
    delete doneMetaMap[uidStr];
  }
  saveLocalCache();
  renderStats();
  renderTable();
  renderDetail();

  try {
    window.postMessage({
      type: 'DIS2026_DASH_SET_DONE',
      uid: uidStr,
      done: nextVal,
      meta: nextVal ? doneMetaMap[uidStr] : null
    }, '*');
  } catch (_) {}

  await persistDoneToServer({
    uid: uidStr,
    done: nextVal,
    elapsedSec: nextVal ? doneMetaMap[uidStr]?.elapsedSec : null,
    completedAt: nextVal ? doneMetaMap[uidStr]?.completedAt : null
  });
}

async function markDoneExternal(uid, meta, showNotice) {
  const uidStr = String(uid);
  const wasDone = Boolean(doneMap[uidStr]);
  doneMap[uidStr] = true;
  const prev = doneMetaMap[uidStr] || {};
  doneMetaMap[uidStr] = {
    elapsedSec: meta && meta.elapsedSec != null ? Number(meta.elapsedSec) : prev.elapsedSec,
    completedAt: (meta && meta.completedAt) || prev.completedAt || Date.now()
  };
  saveLocalCache();
  renderStats();
  renderTable();
  renderDetail();

  if (showNotice && !wasDone) {
    const rec = RECORDS.find(r => String(r.uid) === uidStr);
    const label = rec ? `[${rec.id} · ${uidStr}] ${rec.name}` : `UID ${uidStr}`;
    const timePart = doneMetaMap[uidStr].elapsedSec != null ? ` (소요 ${formatMinSec(doneMetaMap[uidStr].elapsedSec)})` : '';
    showToast(`🎉 ${label} 설문 완료 자동 반영!${timePart}`, true);
  }

  await persistDoneToServer({
    uid: uidStr,
    done: true,
    elapsedSec: doneMetaMap[uidStr].elapsedSec,
    completedAt: doneMetaMap[uidStr].completedAt
  });
}

function renderStats() {
  const el = document.getElementById('stats-bar');
  if (!el) return;
  const doneAll = RECORDS.filter(r => doneMap[r.uid]).length;
  const doneKang = RECORDS.filter(r => r.ino === 4 && doneMap[r.uid]).length;
  const doneKim = RECORDS.filter(r => r.ino === 5 && doneMap[r.uid]).length;
  const doneCenter = RECORDS.filter(r => r.ddq === 1 && doneMap[r.uid]).length;
  el.innerHTML = `
    <div class="dis-stat"><div class="dis-stat-label">전체 완료 현황</div><div class="dis-stat-val dis-val-green">${doneAll} / ${RECORDS.length}부</div></div>
    <div class="dis-stat"><div class="dis-stat-label">4번 강영미 (1181~1202)</div><div class="dis-stat-val dis-val-sky">${doneKang} / 22부</div></div>
    <div class="dis-stat"><div class="dis-stat-label">5번 김정례 (1211~1232)</div><div class="dis-stat-val dis-val-purple">${doneKim} / 22부</div></div>
    <div class="dis-stat"><div class="dis-stat-label">센터 기관리스트</div><div class="dis-stat-val dis-val-amber">${doneCenter} / 4부</div></div>
    <div class="dis-stat"><div class="dis-stat-label">예비 링크 대기</div><div class="dis-stat-val">${RESERVE_KANG.length + RESERVE_KIM.length}개</div></div>
  `;
}

function getFiltered() {
  const q = state.q.trim().toLowerCase();
  return RECORDS.filter(r => {
    if (state.seg === 'KANG' && r.ino !== 4) return false;
    if (state.seg === 'KIM' && r.ino !== 5) return false;
    if (state.seg === 'CENTER' && r.ddq !== 1) return false;
    if (state.seg === 'TODO' && doneMap[r.uid]) return false;
    if (state.seg === 'G1' && r.a1_r !== 1) return false;
    if (state.seg === 'G2' && r.a1_r !== 2) return false;
    if (state.seg === 'G3' && r.a1_r !== 3) return false;
    if (state.seg === 'G4' && r.a1_r !== 4) return false;
    if (state.seg === 'G5' && r.a1_r !== 5) return false;
    if (q) {
      const hay = [r.id, r.uid, r.iname, r.name, r.phone, r.a1_rl, r.a1_l, r.sgg, r.emd, r.src, r.org_info, r.ddq_org].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function renderTable() {
  const tb = document.getElementById('tbody');
  if (!tb) return;
  const rows = getFiltered();
  tb.innerHTML = rows.map(r => {
    const isDone = Boolean(doneMap[r.uid]);
    const m = doneMetaMap[r.uid];
    const durBadge = (isDone && m && m.elapsedSec != null)
      ? `<div class="dis-dur-chip">✅ ${formatMinSec(m.elapsedSec)}</div>`
      : '';
    return `
      <tr class="dis-row ${r.uid === state.selUid ? 'sel' : ''} ${isDone ? 'done' : ''}" data-uid="${escapeHtml(r.uid)}">
        <td><input type="checkbox" class="chk-done" data-uid="${escapeHtml(r.uid)}" ${isDone ? 'checked' : ''} />${durBadge}</td>
        <td><strong>${escapeHtml(r.id)}</strong></td>
        <td><code>${escapeHtml(r.uid)}</code></td>
        <td>${escapeHtml(r.iname)}</td>
        <td><span class="dis-badge ${r.ddq === 1 ? 'dis-b-center' : 'dis-b-self'}" title="${escapeHtml(r.org_info || '')}">${r.ddq === 1 ? '센터 #' + escapeHtml(r.org_no) : '자체'}</span></td>
        <td>${escapeHtml(r.a1_rl)}<br/><span class="dis-muted-sm">${escapeHtml(r.a1_l)}</span></td>
        <td><span class="dis-badge ${r.a3 === 1 ? 'dis-b-sev' : 'dis-b-mild'}">${r.a3 === 1 ? '중증' : '경증'}</span></td>
        <td><strong>${escapeHtml(r.name)}</strong> (${escapeHtml(r.sex)},${escapeHtml(r.age)})<br/><span class="dis-muted-sm">${escapeHtml(r.phone || '')}</span></td>
        <td>${escapeHtml(String(r.sgg || '').replace('고양시 ', '고양 '))} ${escapeHtml(r.emd)}</td>
        <td><a class="dis-btn dis-btn-green dis-btn-sm" href="${escapeHtml(r.url)}" target="_blank" rel="opener">🚀 열기</a></td>
      </tr>
    `;
  }).join('');

  tb.querySelectorAll('tr.dis-row').forEach(tr => {
    tr.addEventListener('click', (e) => {
      if (e.target.closest('a') || e.target.classList.contains('chk-done')) return;
      state.selUid = tr.dataset.uid;
      renderTable();
      renderDetail();
    });
  });
  tb.querySelectorAll('.chk-done').forEach(chk => {
    chk.addEventListener('change', (e) => {
      e.stopPropagation();
      toggleDone(chk.dataset.uid);
    });
  });
}

function renderDetail() {
  const box = document.getElementById('detail');
  if (!box || !RECORDS.length) return;
  const r = RECORDS.find(x => x.uid === state.selUid) || RECORDS[0];
  const isDone = Boolean(doneMap[r.uid]);
  const meta = doneMetaMap[r.uid];
  const doneChip = isDone
    ? ` <span class="dis-badge dis-b-center">✅ 완료${(meta && meta.elapsedSec != null) ? ' · ' + formatMinSec(meta.elapsedSec) : ''}</span>`
    : '';
  const proxyHtml = r.proxy && r.proxy.qq15 === 1
    ? `<span class="dis-txt-amber">예 (당사자 현장동의 · ${escapeHtml(PROXY_REL_MAP[r.proxy.qq18] || '부모')})</span>`
    : '아니오 (본인응답)';

  box.innerHTML = `
    <h2 class="dis-detail-head">
      <span>[${escapeHtml(r.id)}] ${escapeHtml(r.name)} (${escapeHtml(r.sex)}, 만${escapeHtml(r.age)}세)${doneChip}</span>
      <span class="dis-badge ${r.ddq === 1 ? 'dis-b-center' : 'dis-b-self'}">${r.ddq === 1 ? '센터 · ' + escapeHtml(r.ddq_org) : escapeHtml(r.src)}</span>
    </h2>
    <div class="dis-detail-actions">
      <a class="dis-btn dis-btn-green" href="${escapeHtml(r.url)}" target="_blank" rel="opener">🚀 1:1 설문 열기 (UID=${escapeHtml(r.uid)})</a>
      <button type="button" class="dis-btn" id="btn-toggle-done">${isDone ? '↩️ 미완료로 변경' : '✅ 완료 체크'}</button>
      <button type="button" class="dis-btn" id="btn-copy-one">📋 요약 복사</button>
    </div>

    <div class="dis-sec">
      <div class="dis-sec-t">기본·일반현황 (QQ1 ~ QQ23)</div>
      <div class="dis-kv">
        <div class="dis-kv-k">면접원 / UID</div><div>${escapeHtml(r.ino)}번 ${escapeHtml(r.iname)} (${escapeHtml(r.iphone)}) / UID=${escapeHtml(r.uid)}</div>
        <div class="dis-kv-k">출생 / 거주지</div><div>${escapeHtml(r.by)}년 ${escapeHtml(r.bm)}월 / ${escapeHtml(r.sido)} ${escapeHtml(r.sgg)} ${escapeHtml(r.emd)} (키:${escapeHtml(r.qq1k)})</div>
        <div class="dis-kv-k">주거 / 승강기</div><div>주택코드 ${escapeHtml(r.qq6)} · 층수 ${escapeHtml(r.qq7)} · 승강기 ${r.qq8 === 1 ? '있음' : '없음'}</div>
        <div class="dis-kv-k">수급 / 활동지원</div><div>수급코드 ${escapeHtml(r.qq11)} · 활동지원 ${r.qq12 === 2 ? '<strong>이용(월 ' + escapeHtml(r.qq13) + '시간)</strong>' : '미이용'} · 월소득 ${escapeHtml(r.qq14)}만원</div>
        <div class="dis-kv-k">대리응답</div><div>${proxyHtml}</div>
        <div class="dis-kv-k">가구원(SQ/SQQ)</div><div>${r.sq.sq === 1 ? '1인가구' : '다인가구(' + escapeHtml(r.sq.cnt) + '명): ' + escapeHtml(r.summary_sqq)}</div>
      </div>
    </div>

    <div class="dis-sec">
      <div class="dis-sec-t">장애특성 (A1 ~ A11)</div>
      <div class="dis-kv">
        <div class="dis-kv-k">장애유형/정도</div><div><strong>${escapeHtml(r.a1_rl)}</strong> · ${escapeHtml(r.a1_l)} · <strong>${escapeHtml(r.a3_l)}</strong></div>
        <div class="dis-kv-k">발생 / 중복</div><div>${r.a2 === 1 ? '선천적' : '후천적'} / 중복장애 ${r.a4 === 1 ? '있음' : '없음'}</div>
        <div class="dis-kv-k">보조기기 / 소통</div><div>보조기기 ${r.a5 === 1 ? '사용(' + escapeHtml((r.a5_1 || []).join(',')) + ')' : '미사용'} / 의사소통 코드 ${escapeHtml(r.a6)}</div>
        <div class="dis-kv-k">건강 / 질환</div><div>건강 ${escapeHtml(r.a7)}점 / 만성질환 ${escapeHtml((r.a8 || []).join(','))} / 약물 ${escapeHtml((r.a8_1 || []).join(','))}</div>
      </div>
    </div>

    <div class="dis-sec">
      <div class="dis-sec-t">재난취약·예방·교육·대비·복구·욕구 (B ~ G)</div>
      <div class="dis-kv">
        <div class="dis-kv-k">취약성(B1/B2)</div><div>${escapeHtml(r.summary_b1)} (최대우려 코드 ${escapeHtml(r.b2)})</div>
        <div class="dis-kv-k">교육/대비(D/E)</div><div>${escapeHtml(r.summary_d1)} / 119안심콜 ${r.e7_1 === 1 ? '등록' : '미등록'} / 비상연락: ${escapeHtml(r.summary_e9)}</div>
        <div class="dis-kv-k">10년 피해(F1)</div><div>${r.f1 === 1 ? '없음 (G1 직행)' : escapeHtml(r.f1 - 1) + '회 (최대피해 코드 ' + escapeHtml(r.f2_1_1) + ')'}</div>
        <div class="dis-kv-k">우선정책(G1)</div><div>1순위: ${escapeHtml(r.g1[0])}번 / 2순위: ${escapeHtml(r.g1[1])}번</div>
        <div class="dis-kv-k">주관식(G19)</div><div>${r.g19 ? escapeHtml(r.g19) : '<span class="dis-muted-sm">(없음 · 공란 통과)</span>'}</div>
      </div>
    </div>

    <div class="dis-sec">
      <div class="dis-sec-t">완료 직전 현장 확인 항목 (DQ2 · DDQ)</div>
      <div class="dis-kv">
        <div class="dis-kv-k">답례품(DQ2)</div><div class="dis-txt-green">성명(${escapeHtml(r.name)}) · 휴대폰(${escapeHtml(r.phone)}) 자동입력 완료</div>
        <div class="dis-kv-k">출처(DDQ)</div><div class="dis-txt-green">${r.ddq === 1 ? '1:기관리스트 → [' + escapeHtml(r.ddq_org) + '] 자동입력 후 확인·제출' : '2:자체리스트 (확인 후 직접 최종 제출)'}</div>
      </div>
    </div>
  `;

  box.querySelector('#btn-toggle-done')?.addEventListener('click', () => toggleDone(r.uid));
  box.querySelector('#btn-copy-one')?.addEventListener('click', () => {
    const txt = `[${r.id}] ${r.name}(${r.sex}, ${r.by}년/만${r.age}세) | ${r.phone} | UID=${r.uid} | ${r.iname}\n${r.a1_rl} / ${r.a1_l} / ${r.a3_l} | ${r.ddq === 1 ? r.org_info : r.src}\n거주지: ${r.sido} ${r.sgg} ${r.emd}\n링크: ${r.url}\nG19: ${r.g19 || '(없음)'}`;
    copyText(txt, `[${r.id}] ${r.name} 요약 복사 완료`);
  });
}

function renderReserves() {
  const rk = document.getElementById('res-kang');
  const rm = document.getElementById('res-kim');
  if (rk) {
    rk.innerHTML = RESERVE_KANG.map((u, i) =>
      `<a class="dis-btn dis-btn-sm" href="${escapeHtml(BASE_URL + u)}" target="_blank" rel="opener">강 예비${i + 1} (UID=${escapeHtml(u)})</a>`
    ).join('');
  }
  if (rm) {
    rm.innerHTML = RESERVE_KIM.map((u, i) =>
      `<a class="dis-btn dis-btn-sm" href="${escapeHtml(BASE_URL + u)}" target="_blank" rel="opener">김 예비${i + 1} (UID=${escapeHtml(u)})</a>`
    ).join('');
  }
}

function bindEvents() {
  document.querySelectorAll('.dis-pill').forEach(btn => {
    btn.addEventListener('click', () => {
      document.querySelectorAll('.dis-pill').forEach(b => b.classList.remove('active'));
      btn.classList.add('active');
      state.seg = btn.dataset.seg || 'ALL';
      renderTable();
    });
  });

  const inpQ = document.getElementById('inp-q');
  if (inpQ) {
    inpQ.addEventListener('input', (e) => {
      state.q = e.target.value;
      renderTable();
    });
  }

  document.getElementById('btn-copy-tm')?.addEventListener('click', async () => {
    try {
      const res = await fetch('/api/disability-semi-auto/userscript.user.js', { cache: 'no-store' });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      const scriptText = await res.text();
      copyText(scriptText, `✅ 템퍼몽키 스크립트(v${SCRIPT_VERSION}) 복사 완료! Tampermonkey 새 스크립트에 붙여넣으세요.`);
    } catch (err) {
      showToast('❌ 스크립트 복사 실패: ' + (err?.message || err));
    }
  });

  document.getElementById('btn-dl-csv')?.addEventListener('click', () => {
    const cols = ['id', 'uid', 'iname', 'src', 'org_info', 'a1_rl', 'a1_l', 'a3_l', 'name', 'phone', 'sex', 'by', 'age', 'sgg', 'emd', 'url', 'g19'];
    const esc = v => '"' + String(v ?? '').replace(/"/g, '""') + '"';
    const csv = '\uFEFF' + ['done', 'elapsedSec', ...cols].join(',') + '\n' +
      RECORDS.map(r => [
        doneMap[r.uid] ? '완료' : '미완료',
        doneMetaMap[r.uid]?.elapsedSec ?? '',
        ...cols.map(c => r[c])
      ].map(esc).join(',')).join('\n');
    downloadFile('2026_장애인재난안전_44명_진행현황.csv', csv, 'text/csv;charset=utf-8');
    showToast('⬇️ CSV 파일 다운로드', true);
  });

  // 설문 탭(postMessage) 및 Tampermonkey GM 브릿지(DIS2026_SYNC_MAP) 실시간 완료 수신
  window.addEventListener('message', async (ev) => {
    const d = ev && ev.data;
    if (!d || typeof d !== 'object') return;
    if (d.type === 'DIS2026_SURVEY_DONE' && d.uid) {
      await markDoneExternal(String(d.uid), { elapsedSec: d.elapsedSec, completedAt: d.completedAt }, true);
    } else if (d.type === 'DIS2026_SYNC_MAP' && d.map && typeof d.map === 'object') {
      const newlyDone = [];
      const syncPayload = {};
      Object.keys(d.map).forEach((uidStr) => {
        const entry = d.map[uidStr];
        if (!entry) return;
        if (!doneMap[uidStr]) newlyDone.push(uidStr);
        doneMap[uidStr] = true;
        doneMetaMap[uidStr] = Object.assign({}, doneMetaMap[uidStr] || {}, entry);
        syncPayload[uidStr] = doneMetaMap[uidStr];
      });
      if (newlyDone.length) {
        saveLocalCache();
        renderStats();
        renderTable();
        renderDetail();
        const firstUid = newlyDone[0];
        const rec = RECORDS.find(r => String(r.uid) === firstUid);
        const label = rec ? `[${rec.id} · ${firstUid}] ${rec.name}` : `UID ${firstUid}`;
        const extra = newlyDone.length > 1 ? ` 외 ${newlyDone.length - 1}건` : '';
        showToast(`🎉 ${label}${extra} 설문 완료 동기화 완료!`, true);
        await persistDoneToServer({ syncMap: syncPayload });
      }
    }
  });
}

async function init() {
  bindEvents();
  try {
    const res = await fetch('/api/disability-semi-auto/state', { cache: 'no-store' });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const data = await res.json();
    RECORDS = Array.isArray(data.records) ? data.records : [];
    BASE_URL = data.baseUrl || '';
    RESERVE_KANG = Array.isArray(data.reserveKang) ? data.reserveKang : [];
    RESERVE_KIM = Array.isArray(data.reserveKim) ? data.reserveKim : [];
    SCRIPT_VERSION = data.version || '1.5.1';

    const vBadge = document.getElementById('dis-version-badge');
    if (vBadge) vBadge.textContent = `v${SCRIPT_VERSION}`;
    const sheetBtn = document.getElementById('btn-open-sheet');
    if (sheetBtn && data.googleSheetUrl) sheetBtn.href = data.googleSheetUrl;

    // 서버 상태와 브라우저 로컬 상태 병합 (서버 우선 + 미반영 로컬 완료건 서버 업로드)
    const serverDone = (data.done && typeof data.done === 'object') ? data.done : {};
    const serverMeta = (data.meta && typeof data.meta === 'object') ? data.meta : {};
    const localCache = loadLocalCache();
    doneMap = Object.assign({}, serverDone);
    doneMetaMap = Object.assign({}, serverMeta);

    const unsynced = {};
    Object.keys(localCache.done).forEach((uidStr) => {
      if (localCache.done[uidStr] && !doneMap[uidStr]) {
        doneMap[uidStr] = true;
        doneMetaMap[uidStr] = localCache.meta[uidStr] || { completedAt: Date.now() };
        unsynced[uidStr] = doneMetaMap[uidStr];
      }
    });
    saveLocalCache();

    if (RECORDS.length) {
      state.selUid = RECORDS[0].uid;
    }
    renderStats();
    renderTable();
    renderDetail();
    renderReserves();

    if (Object.keys(unsynced).length > 0) {
      await persistDoneToServer({ syncMap: unsynced });
    }
  } catch (err) {
    const box = document.getElementById('detail');
    if (box) box.innerHTML = `<p class="dis-loading">데이터 로드 오류: ${escapeHtml(err?.message || err)}</p>`;
  }
}

init();
