/**
 * 상세 작업실 Kstat 1:1 슬롯 매핑 모달 & 점포 수동 추가 모달 제어 모듈
 * (public/modules/detail-kstat-slots.js)
 *
 * - survey-detail.js 단일 거대 클로저 분해를 위해 추출
 * - 네이티브 블로킹 alert() / confirm()을 ui-feedback.js (showToast / showConfirmModal)로 전환
 */
import { escapeHtml } from './blueprint-utils.js?v=20261204_sys_v5';
import { showToast, showConfirmModal } from '../ui-feedback.js?v=20261204_sys_v5';

export function initKstatSlotAndMerchantModals({
  campId,
  getCurrentCampaign,
  getIndustryBadgeText,
  extractStandardIndustry,
  loadCampaign,
  renderQuotaTable,
  updateButtonStates,
  updateGroupStatsUI,
  autoSaveCampaignQuotas
}) {
  const modalSlotMapping = document.getElementById('modal-slot-mapping');
  const btnOpenSlotModal = document.getElementById('btn-open-slot-modal');
  const kpiSlotChip = document.getElementById('kpi-slot-chip');
  const btnCloseSlotModal = document.getElementById('btn-close-slot-modal');
  const btnCancelSlotModal = document.getElementById('btn-cancel-slot-modal');
  const textareaBulkSlots = document.getElementById('textarea-bulk-slots');
  const btnParseSlots = document.getElementById('btn-parse-slots');
  const btnParseSlotsUnmapped = document.getElementById('btn-parse-slots-unmapped');
  const btnClearSlots = document.getElementById('btn-clear-slots');
  const slotParseStatusMsg = document.getElementById('slot-parse-status-msg');
  const slotMatchSummaryBadge = document.getElementById('slot-match-summary-badge');
  const slotPreviewTbody = document.getElementById('slot-preview-tbody');
  const checkResetQuotaStatus = document.getElementById('check-reset-quota-status');
  const btnSubmitSlotMapping = document.getElementById('btn-submit-slot-mapping');

  let parsedSlotsState = [];

  function normalizeSingleSlotInput(rawVal, idx = 0) {
    const trimmed = String(rawVal || '').trim();
    if (!trimmed) {
      return { slotUrl: '', ranId: null, slotIndex: idx + 1, slotExtra: '' };
    }
    const currentCampaign = getCurrentCampaign();
    const isAssoc = (currentCampaign?.surveyType === 'kstat_assoc');
    const urlMatch = trimmed.match(/(https?:\/\/[^\s"'<>]+index\.asp\?[^\s"'<>]+)/i);
    let finalUrl = urlMatch ? urlMatch[1] : trimmed;

    if (!/^https?:\/\//i.test(finalUrl) && /^[A-Za-z0-9_-]{6,20}$/.test(finalUrl)) {
      finalUrl = isAssoc
        ? `https://kstat.surveys.kr/2026/P26042401A/index.asp?KID=${finalUrl}&type=tapi&prid=2026070801&mnid=900001364&srt=1`
        : `https://kstat.surveys.kr/2026/P26042401B/index.asp?KID=${finalUrl}&type=tapi&prid=2026070802&mnid=900001346&srt=1`;
    }

    const kidMatch = finalUrl.match(/[?&]KID=([A-Za-z0-9_-]+)/i);
    const extraMatch = trimmed.match(/\(([0-9]+)\)추가/i);
    return {
      slotUrl: finalUrl,
      ranId: kidMatch ? kidMatch[1] : null,
      slotIndex: idx + 1,
      slotExtra: extraMatch ? extraMatch[0] : `(${idx})추가`
    };
  }

  function parseBulkSlotInput(rawText) {
    if (!rawText || !rawText.trim()) return [];

    const lines = rawText.split('\n').map(l => l.trim()).filter(Boolean);
    const slots = [];

    const urlRegex = /(https?:\/\/[^\s"'<>]+index\.asp\?[^\s"'<>]+)/gi;
    const kidRegex = /[?&]KID=([A-Za-z0-9_-]+)/i;
    const extraRegex = /\(([0-9]+)\)추가/i;

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      const matches = line.match(urlRegex);
      if (matches) {
        matches.forEach(url => {
          const kidMatch = url.match(kidRegex);
          const extraMatch = line.match(extraRegex);
          slots.push({
            slotUrl: url,
            ranId: kidMatch ? kidMatch[1] : null,
            slotExtra: extraMatch ? extraMatch[0] : `(${slots.length})추가`,
            slotIndex: slots.length + 1
          });
        });
      }
    }

    if (slots.length === 0) {
      lines.forEach((line, idx) => {
        if (line.startsWith('http://') || line.startsWith('https://') || /^[A-Za-z0-9_-]{6,20}$/.test(line)) {
          const norm = normalizeSingleSlotInput(line, idx);
          if (norm.slotUrl) {
            slots.push(norm);
          }
        }
      });
    }

    return slots;
  }

  function updateSlotSummaryUI() {
    const currentCampaign = getCurrentCampaign();
    const quotaDb = currentCampaign?.quotaDatabase || [];
    const total = quotaDb.length;
    const matchedCount = parsedSlotsState.filter(s => s && s.slotUrl && String(s.slotUrl).trim() !== '').length;

    if (slotMatchSummaryBadge) {
      slotMatchSummaryBadge.textContent = `매칭 완료: ${matchedCount} / ${total} 점포`;
      if (matchedCount === total && total > 0) {
        slotMatchSummaryBadge.className = 'slot-summary-badge success';
        if (slotParseStatusMsg) {
          slotParseStatusMsg.className = 'slot-parse-msg success';
          slotParseStatusMsg.innerHTML = `<i class="fa-solid fa-circle-check"></i> 전체 <strong>${total}개 점포</strong>에 슬롯 URL이 1:1로 매칭되었습니다. 하단의 [1:1 슬롯 매핑 적용 및 저장]을 눌러주세요.`;
        }
      } else {
        slotMatchSummaryBadge.className = 'slot-summary-badge warning';
        if (slotParseStatusMsg) {
          slotParseStatusMsg.className = 'slot-parse-msg warning';
          slotParseStatusMsg.innerHTML = `<i class="fa-solid fa-triangle-exclamation"></i> 전체 <strong>${total}개 점포</strong> 중 <strong>${matchedCount}개</strong> 매칭됨 (미매핑 <strong>${Math.max(0, total - matchedCount)}개</strong> — 표의 입력칸에 직접 붙여넣거나 상단에서 파싱하세요)`;
        }
      }
    }
  }

  function renderSlotPreviewTable(focusSeq = null) {
    const currentCampaign = getCurrentCampaign();
    const quotaDb = currentCampaign?.quotaDatabase || [];
    const total = quotaDb.length;

    if (total === 0) {
      if (slotPreviewTbody) slotPreviewTbody.innerHTML = '<tr><td colspan="6" class="empty-table-msg">쿼터 점포가 없습니다.</td></tr>';
      if (slotMatchSummaryBadge) slotMatchSummaryBadge.textContent = '매칭: 0 / 0 점포';
      return;
    }

    if (slotPreviewTbody) {
      slotPreviewTbody.innerHTML = quotaDb.map((item, idx) => {
        const seq = item.index || item.seq || (idx + 1);
        const parsedSlot = parsedSlotsState[idx] || {};
        const url = parsedSlot.slotUrl !== undefined ? parsedSlot.slotUrl : (item.slotUrl || '');
        const ranId = parsedSlot.ranId || item.ranId || (url.match(/[?&]KID=([A-Za-z0-9_-]+)/i)?.[1] || '');
        const slotExtra = parsedSlot.slotExtra || item.slotExtra || (url ? `(${idx})추가` : '-');
        const isMatched = Boolean(url && String(url).trim());
        const isFocused = (focusSeq && Number(focusSeq) === Number(seq));

        return `
          <tr class="slot-preview-row ${isMatched ? 'row-matched' : 'row-unmatched'}${isFocused ? ' row-focused' : ''}" data-row-idx="${idx}" data-seq="${seq}">
            <td class="text-center font-mono font-bold col-seq">${seq}</td>
            <td class="col-company"><strong class="company-name-highlight">${escapeHtml(item.companyName || item.marketName || '-')}</strong></td>
            <td class="text-center col-ind"><span class="quota-ind-badge">${escapeHtml(getIndustryBadgeText(item.industry || item.handledItems || item.marketType))}</span></td>
            <td class="col-ceo"><span class="ceo-name-highlight">${escapeHtml(item.ceoName || item.leaderName || '-')}</span></td>
            <td class="text-center font-mono col-slot-label" id="slot-label-cell-${idx}">
              ${isMatched
                ? `<span class="badge-slot-matched font-mono font-bold">슬롯 #${idx + 1} ${escapeHtml(ranId ? `(${ranId})` : slotExtra)}</span>`
                : '<span class="badge-slot-unmapped"><i class="fa-solid fa-triangle-exclamation"></i> 미매핑</span>'}
            </td>
            <td class="font-mono col-slot-url">
              <div class="slot-url-input-wrap">
                <input
                  type="text"
                  class="slot-row-url-input ${isMatched ? '' : 'is-empty'}"
                  data-row-idx="${idx}"
                  data-seq="${seq}"
                  value="${escapeHtml(url)}"
                  placeholder="https://kstat.surveys.kr/...index.asp?KID=... 또는 KID 코드 직접 입력"
                />
                <button type="button" class="btn-clear-row-slot" data-row-idx="${idx}" title="이 점포의 슬롯 URL 지우기">&times;</button>
              </div>
            </td>
          </tr>
        `;
      }).join('');

      slotPreviewTbody.querySelectorAll('.slot-row-url-input').forEach(input => {
        const handleRowInput = () => {
          const rIdx = parseInt(input.getAttribute('data-row-idx'), 10);
          const norm = normalizeSingleSlotInput(input.value, rIdx);
          if (parsedSlotsState[rIdx]) {
            parsedSlotsState[rIdx].slotUrl = norm.slotUrl;
            parsedSlotsState[rIdx].ranId = norm.ranId;
            parsedSlotsState[rIdx].slotIndex = norm.slotIndex;
            parsedSlotsState[rIdx].slotExtra = norm.slotExtra;
          }
          const isMatched = Boolean(norm.slotUrl);
          input.classList.toggle('is-empty', !isMatched);
          const tr = input.closest('.slot-preview-row');
          if (tr) {
            tr.classList.toggle('row-matched', isMatched);
            tr.classList.toggle('row-unmatched', !isMatched);
          }
          const labelCell = document.getElementById(`slot-label-cell-${rIdx}`);
          if (labelCell) {
            labelCell.innerHTML = isMatched
              ? `<span class="badge-slot-matched font-mono font-bold">슬롯 #${rIdx + 1} ${escapeHtml(norm.ranId ? `(${norm.ranId})` : norm.slotExtra)}</span>`
              : '<span class="badge-slot-unmapped"><i class="fa-solid fa-triangle-exclamation"></i> 미매핑</span>';
          }
          updateSlotSummaryUI();
        };

        input.addEventListener('input', handleRowInput);
        input.addEventListener('change', () => {
          const rIdx = parseInt(input.getAttribute('data-row-idx'), 10);
          const norm = normalizeSingleSlotInput(input.value, rIdx);
          if (norm.slotUrl && input.value.trim() !== norm.slotUrl) {
            input.value = norm.slotUrl;
          }
          handleRowInput();
        });
      });

      slotPreviewTbody.querySelectorAll('.btn-clear-row-slot').forEach(btn => {
        btn.addEventListener('click', () => {
          const rIdx = parseInt(btn.getAttribute('data-row-idx'), 10);
          const rowInput = slotPreviewTbody.querySelector(`.slot-row-url-input[data-row-idx="${rIdx}"]`);
          if (rowInput) {
            rowInput.value = '';
            rowInput.dispatchEvent(new Event('input'));
            rowInput.focus();
          }
        });
      });

      if (focusSeq) {
        setTimeout(() => {
          const targetInput = slotPreviewTbody.querySelector(`.slot-row-url-input[data-seq="${focusSeq}"]`);
          if (targetInput) {
            try {
              targetInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
            } catch (_) {}
            targetInput.focus();
            targetInput.select();
          }
        }, 80);
      }
    }

    updateSlotSummaryUI();
  }

  function openSlotModal(focusSeq = null) {
    const currentCampaign = getCurrentCampaign();
    if (!currentCampaign) return;
    const quotaDb = currentCampaign.quotaDatabase || [];
    if (quotaDb.length === 0) {
      showToast('캠페인에 등록된 쿼터가 없습니다. 먼저 쿼터를 불러와 주세요.', 'warn');
      return;
    }

    const targetSeq = (typeof focusSeq === 'number' || typeof focusSeq === 'string') ? parseInt(focusSeq, 10) : null;

    parsedSlotsState = quotaDb.map((item, idx) => ({
      index: item.index || item.seq || (idx + 1),
      seq: item.seq || item.index || (idx + 1),
      companyName: item.companyName,
      industry: item.industry || item.handledItems,
      ceoName: item.ceoName,
      slotUrl: item.slotUrl || '',
      slotIndex: item.slotIndex || (idx + 1),
      slotExtra: item.slotExtra || '',
      ranId: item.ranId || ''
    }));

    const existingUrls = parsedSlotsState.filter(s => s.slotUrl).map(s => s.slotUrl);
    if (existingUrls.length > 0 && textareaBulkSlots) {
      textareaBulkSlots.value = existingUrls.join('\n');
    }

    if (checkResetQuotaStatus) {
      checkResetQuotaStatus.checked = false;
    }

    renderSlotPreviewTable(targetSeq);
    if (modalSlotMapping) modalSlotMapping.classList.add('is-open');
  }

  if (typeof window !== 'undefined') {
    window.openSlotModal = openSlotModal;
  }

  function closeSlotModal() {
    if (modalSlotMapping) modalSlotMapping.classList.remove('is-open');
  }

  if (btnOpenSlotModal) btnOpenSlotModal.addEventListener('click', () => openSlotModal());
  const btnOpenSlotModalToolbar = document.getElementById('btn-open-slot-modal-toolbar');
  if (btnOpenSlotModalToolbar) btnOpenSlotModalToolbar.addEventListener('click', () => openSlotModal());
  if (kpiSlotChip) kpiSlotChip.addEventListener('click', () => openSlotModal());
  if (btnCloseSlotModal) btnCloseSlotModal.addEventListener('click', closeSlotModal);
  if (btnCancelSlotModal) btnCancelSlotModal.addEventListener('click', closeSlotModal);

  if (btnParseSlots) {
    btnParseSlots.addEventListener('click', () => {
      const text = textareaBulkSlots ? textareaBulkSlots.value.trim() : '';
      if (!text) {
        showToast('상단 대량 입력창에 슬롯 URL(또는 KID 코드)을 입력해 주세요.', 'warn');
        if (textareaBulkSlots) textareaBulkSlots.focus();
        return;
      }

      const extracted = parseBulkSlotInput(text);
      if (extracted.length === 0) {
        showToast('입력된 텍스트에서 케이스탯 설문 URL(또는 KID 코드)을 찾을 수 없습니다.', 'error');
        return;
      }

      const quotaDb = getCurrentCampaign()?.quotaDatabase || [];
      parsedSlotsState = quotaDb.map((item, idx) => {
        const slot = extracted[idx];
        return {
          index: item.index || item.seq || (idx + 1),
          seq: item.seq || item.index || (idx + 1),
          companyName: item.companyName,
          industry: item.industry || item.handledItems,
          ceoName: item.ceoName,
          slotUrl: slot ? slot.slotUrl : '',
          slotIndex: slot ? slot.slotIndex : (idx + 1),
          slotExtra: slot ? slot.slotExtra : `(${idx})추가`,
          ranId: slot ? slot.ranId : null
        };
      });

      renderSlotPreviewTable();
    });
  }

  if (btnParseSlotsUnmapped) {
    btnParseSlotsUnmapped.addEventListener('click', () => {
      const text = textareaBulkSlots ? textareaBulkSlots.value.trim() : '';
      if (!text) {
        showToast('미매핑 점포에 채워 넣을 케이스탯 슬롯 URL을 상단 입력창에 붙여넣어 주세요.', 'warn');
        if (textareaBulkSlots) textareaBulkSlots.focus();
        return;
      }

      const extracted = parseBulkSlotInput(text);
      if (extracted.length === 0) {
        showToast('입력된 텍스트에서 케이스탯 설문 URL을 찾을 수 없습니다.', 'error');
        return;
      }

      const existingUrls = new Set(parsedSlotsState.filter(s => s.slotUrl && s.slotUrl.trim()).map(s => s.slotUrl.trim()));
      const existingRanIds = new Set(parsedSlotsState.filter(s => s.ranId).map(s => s.ranId));

      const availableNewSlots = extracted.filter(s => {
        if (existingUrls.has(s.slotUrl)) return false;
        if (s.ranId && existingRanIds.has(s.ranId)) return false;
        return true;
      });

      if (availableNewSlots.length === 0) {
        showToast('입력된 URL 중 아직 매핑되지 않은 신규 슬롯이 없습니다.', 'info');
        return;
      }

      let fillCursor = 0;
      let filledCount = 0;
      parsedSlotsState.forEach((slotItem, idx) => {
        if ((!slotItem.slotUrl || !slotItem.slotUrl.trim()) && fillCursor < availableNewSlots.length) {
          const nextSlot = availableNewSlots[fillCursor++];
          slotItem.slotUrl = nextSlot.slotUrl;
          slotItem.ranId = nextSlot.ranId;
          slotItem.slotIndex = idx + 1;
          slotItem.slotExtra = nextSlot.slotExtra || `(${idx})추가`;
          filledCount++;
        }
      });

      renderSlotPreviewTable();
      showToast(`미매핑 점포 ${filledCount}곳에 신규 슬롯 URL을 채웠습니다. [적용 및 저장]을 눌러 확정하세요.`, 'success');
    });
  }

  if (btnClearSlots) {
    btnClearSlots.addEventListener('click', () => {
      if (textareaBulkSlots) textareaBulkSlots.value = '';
      const quotaDb = getCurrentCampaign()?.quotaDatabase || [];
      parsedSlotsState = quotaDb.map((item, idx) => ({
        index: item.index || item.seq || (idx + 1),
        seq: item.seq || item.index || (idx + 1),
        companyName: item.companyName,
        industry: item.industry || item.handledItems,
        ceoName: item.ceoName,
        slotUrl: '',
        slotIndex: idx + 1,
        slotExtra: '',
        ranId: null
      }));
      renderSlotPreviewTable();
    });
  }

  if (btnSubmitSlotMapping) {
    btnSubmitSlotMapping.addEventListener('click', async () => {
      const quotaDb = getCurrentCampaign()?.quotaDatabase || [];
      const total = quotaDb.length;
      const validSlots = parsedSlotsState.filter(s => s.slotUrl && s.slotUrl.trim() !== '');

      if (validSlots.length === 0) {
        showToast('매핑할 슬롯 URL이 없습니다. 각 행에 URL을 입력하거나 상단에서 파싱해 주세요.', 'warn');
        return;
      }

      if (validSlots.length < total) {
        const proceed = await showConfirmModal({
          title: '일부 슬롯 미매핑 확인',
          message: `전체 ${total}개 점포 중 ${validSlots.length}개 점포에만 슬롯이 지정되었습니다 (미매핑 ${total - validSlots.length}개).\n이대로 슬롯 매핑을 저장하시겠습니까?`,
          confirmText: '이대로 저장',
          cancelText: '취소'
        });
        if (!proceed) return;
      }

      const resetStatus = checkResetQuotaStatus ? checkResetQuotaStatus.checked : false;

      try {
        btnSubmitSlotMapping.disabled = true;
        btnSubmitSlotMapping.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> 저장 중...';

        const res = await fetch(`/api/campaigns/${campId}/bind-slots`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            slots: parsedSlotsState,
            resetStatus
          })
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || '슬롯 매핑 저장 실패');

        showToast(data.message || '케이스탯 슬롯 1:1 매핑이 성공적으로 저장되었습니다!', 'success');
        closeSlotModal();
        await loadCampaign();
      } catch (err) {
        showToast('슬롯 매핑 저장 실패: ' + err.message, 'error');
      } finally {
        btnSubmitSlotMapping.disabled = false;
        btnSubmitSlotMapping.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> 1:1 슬롯 매핑 적용 및 저장';
      }
    });
  }

  // 점포 수동 추가 모달
  const modalCampaignAddMerchant = document.getElementById('modal-campaign-add-merchant');
  const btnOpenCampaignAddMerchant = document.getElementById('btn-open-campaign-add-merchant');
  const btnCloseCampaignAddModal = document.getElementById('btn-close-campaign-add-modal');
  const btnCancelCampaignAddModal = document.getElementById('btn-cancel-campaign-add-modal');
  const formCampaignAddMerchant = document.getElementById('form-campaign-add-merchant');

  const openCampaignAddMerchantModal = () => {
    if (!modalCampaignAddMerchant) return;
    modalCampaignAddMerchant.classList.add('is-open');
    const nameInput = document.getElementById('camp-add-company-name');
    if (nameInput) nameInput.focus();
  };
  const closeCampaignAddMerchantModal = () => {
    if (modalCampaignAddMerchant) modalCampaignAddMerchant.classList.remove('is-open');
  };

  if (btnOpenCampaignAddMerchant) btnOpenCampaignAddMerchant.addEventListener('click', openCampaignAddMerchantModal);
  if (btnCloseCampaignAddModal) btnCloseCampaignAddModal.addEventListener('click', closeCampaignAddMerchantModal);
  if (btnCancelCampaignAddModal) btnCancelCampaignAddModal.addEventListener('click', closeCampaignAddMerchantModal);

  if (formCampaignAddMerchant) {
    formCampaignAddMerchant.addEventListener('submit', async (e) => {
      e.preventDefault();
      const currentCampaign = getCurrentCampaign();
      if (!currentCampaign) return;
      if (!Array.isArray(currentCampaign.quotaDatabase)) {
        currentCampaign.quotaDatabase = [];
      }

      const companyName = document.getElementById('camp-add-company-name')?.value.trim() || '';
      const industry = document.getElementById('camp-add-industry')?.value.trim() || '기타소매';
      const bizNumber = document.getElementById('camp-add-biz-number')?.value.trim() || '';
      const ceoName = document.getElementById('camp-add-ceo-name')?.value.trim() || null;
      const ceoGender = document.getElementById('camp-add-ceo-gender')?.value.trim() || null;
      const ceoAgeRaw = document.getElementById('camp-add-ceo-age')?.value.trim() || '';
      const ceoAge = ceoAgeRaw ? parseInt(ceoAgeRaw, 10) : null;
      const phone = document.getElementById('camp-add-phone')?.value.trim() || null;
      const openDate = document.getElementById('camp-add-open-date')?.value.trim() || null;
      const address = document.getElementById('camp-add-address')?.value.trim() || null;
      const handledItems = document.getElementById('camp-add-handled-items')?.value.trim() || industry;
      const mainProducts = document.getElementById('camp-add-main-products')?.value.trim() || null;
      const rawSlotUrl = document.getElementById('camp-add-slot-url')?.value.trim() || '';

      const nextIdx = currentCampaign.quotaDatabase.length + 1;
      const slotMeta = rawSlotUrl ? normalizeSingleSlotInput(rawSlotUrl, nextIdx - 1) : null;
      const marketName = currentCampaign.quotaConfig?.marketName || currentCampaign.quotaDatabase[0]?.marketName || '전통시장';

      const newMerchant = {
        index: nextIdx,
        seq: nextIdx,
        source: 'MANUAL_USER_ADDED',
        marketName,
        companyName,
        industry: industry || extractStandardIndustry(handledItems),
        bizNumber,
        ceoName,
        ceoGender,
        ceoAge,
        phone,
        openDate,
        address,
        handledItems,
        mainProducts,
        status: '정상가맹',
        paperAccepted: 'Y',
        digitalAccepted: 'Y',
        quotaStatus: 'ready',
        usedAt: null,
        ...(slotMeta && slotMeta.slotUrl ? {
          slotUrl: slotMeta.slotUrl,
          surveyUrl: slotMeta.slotUrl,
          evalUrl: slotMeta.ranId ? `https://kstat.surveys.kr/2026/P26042401BA/index.asp?KID=${slotMeta.ranId}&type=tapi&prid=2026070802&mnid=900001346&srt=2` : null,
          ranId: slotMeta.ranId,
          slotIndex: slotMeta.slotIndex,
          slotExtra: slotMeta.slotExtra
        } : {})
      };

      currentCampaign.quotaDatabase.push(newMerchant);
      closeCampaignAddMerchantModal();
      formCampaignAddMerchant.reset();

      renderQuotaTable(currentCampaign.quotaDatabase);
      updateButtonStates();
      updateGroupStatsUI();
      await autoSaveCampaignQuotas();

      showToast(`새 점포 "${companyName}" (#${nextIdx})가 캠페인 및 쿼터에 추가되었습니다!`, 'success');
    });
  }

  return {
    openSlotModal,
    closeSlotModal,
    normalizeSingleSlotInput
  };
}
