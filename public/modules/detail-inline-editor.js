/**
 * 상세 작업실 쿼터 셀 인라인 편집기 & 자동 저장 헬퍼 모듈 (public/modules/detail-inline-editor.js)
 *
 * - survey-detail.js 모듈 분리 및 인라인 편집기/오류 메시지 DOM XSS 취약점(escapeHtml) 차단
 */
import { escapeHtml } from './blueprint-utils.js?v=20261204_sys_v5';

export function handleEditableQuotaCellClick(e, {
  getCurrentCampaign,
  extractStandardIndustry,
  renderQuotaTable,
  autoSaveCampaignQuotas
}) {
  const slotBadge = e.target.closest('.quota-slot-badge');
  if (slotBadge) {
    e.stopPropagation();
    const targetSeq = parseInt(slotBadge.getAttribute('data-slot-seq'), 10) || null;
    if (typeof window !== 'undefined' && typeof window.openSlotModal === 'function') {
      window.openSlotModal(targetSeq);
    }
    return true;
  }

  const cell = e.target.closest('.editable-quota-cell');
  if (!cell || cell.querySelector('input, select')) return false;

  const rowIdx = parseInt(cell.dataset.idx, 10);
  const field = cell.dataset.field;
  const currentCampaign = getCurrentCampaign();
  if (!currentCampaign || !Array.isArray(currentCampaign.quotaDatabase)) return false;

  const item = currentCampaign.quotaDatabase.find(b => (b.index || b.seq) === rowIdx);
  if (!item) return false;

  if (field === 'ceoGender') {
    const currentVal = item.ceoGender || '';
    cell.innerHTML = `
      <select class="inline-cell-select">
        <option value="남" ${currentVal === '남' ? 'selected' : ''}>남</option>
        <option value="여" ${currentVal === '여' ? 'selected' : ''}>여</option>
        <option value="" ${!currentVal ? 'selected' : ''}>-</option>
      </select>
    `;
    const select = cell.querySelector('select');
    select.focus();

    let finished = false;
    const finishEdit = async () => {
      if (finished) return;
      finished = true;
      const newVal = select.value.trim() || null;
      if (item.ceoGender !== newVal) {
        item.ceoGender = newVal;
        renderQuotaTable(currentCampaign.quotaDatabase);
        await autoSaveCampaignQuotas();
      } else {
        renderQuotaTable(currentCampaign.quotaDatabase);
      }
    };

    select.addEventListener('change', finishEdit);
    select.addEventListener('blur', finishEdit);
    return true;
  }

  if (field === 'industry') {
    const currentVal = extractStandardIndustry(item.industry || item.handledItems);
    const indOptions = ['농산물', '축산물', '수산물', '가공식품', '의류신발', '가정용품', '음식점업', '기타소매', '근린상권'];
    cell.innerHTML = `
      <select class="inline-cell-select-md">
        ${indOptions.map(opt => `<option value="${escapeHtml(opt)}" ${currentVal === opt ? 'selected' : ''}>${escapeHtml(opt)}</option>`).join('')}
      </select>
    `;
    const select = cell.querySelector('select');
    select.focus();

    let finished = false;
    const finishEdit = async () => {
      if (finished) return;
      finished = true;
      const newVal = select.value.trim() || null;
      if (item.industry !== newVal) {
        item.industry = newVal;
        renderQuotaTable(currentCampaign.quotaDatabase);
        await autoSaveCampaignQuotas();
      } else {
        renderQuotaTable(currentCampaign.quotaDatabase);
      }
    };

    select.addEventListener('change', finishEdit);
    select.addEventListener('blur', finishEdit);
    return true;
  }

  if (field === 'ceoAge') {
    const currentVal = item.ceoAge || '';
    cell.innerHTML = `
      <input type="number" min="20" max="95" class="inline-cell-input" value="${escapeHtml(currentVal)}" placeholder="나이" />
    `;
    const input = cell.querySelector('input');
    input.focus();
    input.select();

    let finished = false;
    const finishEdit = async () => {
      if (finished) return;
      finished = true;
      const rawVal = input.value.trim();
      const newVal = rawVal ? parseInt(rawVal, 10) : null;
      if (item.ceoAge !== newVal) {
        item.ceoAge = newVal;
        renderQuotaTable(currentCampaign.quotaDatabase);
        await autoSaveCampaignQuotas();
      } else {
        renderQuotaTable(currentCampaign.quotaDatabase);
      }
    };

    input.addEventListener('keydown', (ke) => {
      if (ke.key === 'Enter') finishEdit();
      else if (ke.key === 'Escape') { finished = true; renderQuotaTable(currentCampaign.quotaDatabase); }
    });
    input.addEventListener('blur', finishEdit);
    return true;
  }

  const currentVal = (item[field] && item[field] !== 'null') ? String(item[field]) : '';
  const placeholders = {
    ceoName: '대표자이름',
    mainProducts: '주요품목 입력',
    handledItems: '취급품목 입력',
    phone: '연락처 입력',
    openDate: 'YYYY.MM.DD',
    address: '주소 입력',
    companyName: '상호 입력',
    bizNumber: '사업자번호'
  };
  cell.innerHTML = `
    <input type="text" class="inline-cell-input-md" value="${escapeHtml(currentVal)}" placeholder="${placeholders[field] || '입력'}" />
  `;
  const input = cell.querySelector('input');
  input.focus();
  input.select();

  let finished = false;
  const finishEdit = async () => {
    if (finished) return;
    finished = true;
    const newVal = input.value.trim() || null;
    if (item[field] !== newVal) {
      item[field] = newVal;
      renderQuotaTable(currentCampaign.quotaDatabase);
      await autoSaveCampaignQuotas();
    } else {
      renderQuotaTable(currentCampaign.quotaDatabase);
    }
  };

  input.addEventListener('keydown', (ke) => {
    if (ke.key === 'Enter') finishEdit();
    else if (ke.key === 'Escape') { finished = true; renderQuotaTable(currentCampaign.quotaDatabase); }
  });
  input.addEventListener('blur', finishEdit);
  return true;
}

export function createAutoSaveCampaignQuotas({
  campId,
  getCurrentCampaign,
  quotaSyncStatusMsg
}) {
  return async function autoSaveCampaignQuotas() {
    const currentCampaign = getCurrentCampaign();
    if (!currentCampaign) return;
    try {
      if (quotaSyncStatusMsg) {
        quotaSyncStatusMsg.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 저장 및 엑셀 동기화 중...';
      }
      const res = await fetch(`/api/campaigns/${campId}/quota`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ quotaDatabase: currentCampaign.quotaDatabase })
      });
      if (res.ok) {
        if (quotaSyncStatusMsg) {
          quotaSyncStatusMsg.innerHTML = '<span class="text-success font-bold">✓ 저장 및 Excel 동기화 완료!</span>';
          setTimeout(() => {
            if (quotaSyncStatusMsg) quotaSyncStatusMsg.innerHTML = '';
          }, 3000);
        }
      }
    } catch (err) {
      if (quotaSyncStatusMsg) {
        quotaSyncStatusMsg.innerHTML = '<span class="text-error">저장 실패: ' + escapeHtml(err?.message || String(err)) + '</span>';
      }
    }
  };
}
