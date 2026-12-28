/**
 * [KMAC 2027년 한국산업의브랜드파워(K-BPI) 조사]
 * KMA Research 통합시스템(isurvey.kmaresearch.co.kr ➔ CAPI ID:230) 로그인 및 슬롯 현황 스크래퍼
 */
import { launchChromium } from '../utils/chromium-launcher.js';
import { KBPI_DEFAULT_LOGIN_ID } from '../utils/kmac-kbpi-sheet-sync.js';

export const KMAC_ISURVEY_LOGIN_URL = 'https://isurvey.kmaresearch.co.kr/sy/login';

/**
 * KMA Research 통합시스템에 로그인한 뒤 CAPI 대시보드 -> '2027년 한국산업의브랜드파워(K-BPI) 조사' 슬롯 목록 화면으로 이동
 */
export async function loginAndEnterKbpiCapiList({
  context,
  page,
  loginId = KBPI_DEFAULT_LOGIN_ID,
  loginPw = KBPI_DEFAULT_LOGIN_ID,
  emitLog = () => {},
  _isRetry = false
}) {
  emitLog(`[KMA 로그인] ${KMAC_ISURVEY_LOGIN_URL} 접속 중 (ID: ${loginId})...`);
  const gotoResp = await page.goto(KMAC_ISURVEY_LOGIN_URL, { waitUntil: 'load', timeout: 35000 }).catch(async (navErr) => {
    emitLog(`[KMA 로그인 로드 경고] ${navErr.message}`, 'warn');
    return null;
  });
  const httpStatus = gotoResp ? gotoResp.status() : 0;
  await page.waitForTimeout(1500);

  const fillLoginForm = async (targetPg) => {
    const alreadyLoggedIn = await targetPg.evaluate(() => {
      const txt = (document.body?.innerText || '');
      return /CAPI로\s*이동/.test(txt) || /이용\s*가능한\s*시스템/.test(txt);
    }).catch(() => false);
    if (alreadyLoggedIn) {
      emitLog(`[KMA 로그인] 기존 통합시스템 로그인 세션 유지 확인 (${targetPg.url()}) ➔ CAPI 이동 진행`);
      return;
    }

    const idSelector = 'input[type="text"], input[type="tel"], input[name*="id" i], input[placeholder*="아이디"], input:not([type="password"]):not([type="hidden"]):not([type="checkbox"]):not([type="radio"]):not([type="submit"]):not([type="button"])';
    const idInput = targetPg.locator(idSelector).first();
    const pwInput = targetPg.locator('input[type="password"]').first();
    try {
      await idInput.waitFor({ state: 'visible', timeout: 18000 });
    } catch (waitErr) {
      const diag = await targetPg.evaluate(() => ({
        url: location.href,
        title: document.title || '',
        text: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 300),
        html: (document.body?.innerHTML || '').replace(/\s+/g, ' ').trim().slice(0, 300)
      })).catch(e => ({ err: e.message }));
      if (/CAPI로\s*이동|이용\s*가능한\s*시스템/.test(String(diag?.text || ''))) {
        emitLog(`[KMA 로그인] 통합시스템 대시보드 전환 확인 (${diag.url}) ➔ CAPI 이동 진행`);
        return;
      }
      throw new Error(`로그인 입력창 미노출 (HTTP ${httpStatus}) | 진단=${JSON.stringify(diag)} | 원인=${waitErr.message.split('\n')[0]}`);
    }
    await idInput.click();
    await idInput.fill(String(loginId));
    await pwInput.click();
    await pwInput.fill(String(loginPw || loginId));
    await targetPg.waitForTimeout(300);

    const loginBtn = targetPg.locator('button:has-text("로그인"), input[type="submit"], a:has-text("로그인"), button[type="submit"]').first();
    await loginBtn.click();
  };

  await fillLoginForm(page);

  // 1) 로그인 완료 후 대시보드('CAPI로 이동' 카드) 또는 CAPI 화면이 나타날 때까지 최대 15초 대기
  let activePage = page;
  for (let waitIdx = 0; waitIdx < 30; waitIdx++) {
    await activePage.waitForTimeout(500);
    const state = await activePage.evaluate(() => {
      const txt = (document.body?.innerText || '');
      return {
        url: location.href,
        hasCapiMove: /CAPI로\s*이동/.test(txt) || /현장\s*조사[\s\S]{0,40}CAPI/.test(txt),
        hasProjectList: /진행\s*중인\s*조사/.test(txt) || /브랜드파워/.test(txt)
      };
    }).catch(err => ({ url: '', hasCapiMove: false, hasProjectList: false, err: err.message }));
    if (state.hasCapiMove || state.hasProjectList) break;
  }

  // 2) [CAPI로 이동] 버튼 클릭 (새 탭 또는 현재 탭 이동 모두 감지)
  const capiMoveLoc = activePage.locator(
    'button:has-text("CAPI로 이동"), a:has-text("CAPI로 이동"), :text("CAPI로 이동")'
  ).first();
  const capiFallbackLoc = activePage.locator('button:has-text("CAPI"), a:has-text("CAPI")').first();
  const capiTarget = (await capiMoveLoc.count()) > 0 ? capiMoveLoc : capiFallbackLoc;

  if ((await capiTarget.count()) > 0) {
    emitLog(`[KMA CAPI] "CAPI로 이동" 클릭 (현재 URL: ${activePage.url()})...`);
    const popupPromise = context.waitForEvent('page', { timeout: 7000 }).catch(err => {
      emitLog(`CAPI 동일 탭 전환 대기 (${err.message.split('\n')[0]})`, 'info');
      return null;
    });
    await capiTarget.click();
    const newPage = await popupPromise;
    if (newPage) {
      await newPage.waitForLoadState('domcontentloaded').catch(err => emitLog(`새 탭 로드 경고: ${err.message}`, 'warn'));
      activePage = newPage;
    }
  }

  // 3) CAPI 진입 후 SSO('신규 통합로그인') 중간 관문 또는 '조사시작'(ID: 230) 화면 대기
  for (let waitIdx = 0; waitIdx < 30; waitIdx++) {
    await activePage.waitForTimeout(600);
    const pages = context.pages();
    if (pages.length > 0 && pages[pages.length - 1] !== activePage) {
      const latestPg = pages[pages.length - 1];
      if (latestPg.url() && latestPg.url() !== 'about:blank') {
        activePage = latestPg;
      }
    }

    const capiState = await activePage.evaluate(() => {
      const bodyTxt = (document.body?.innerText || '');
      const ssoBtn = Array.from(document.querySelectorAll('button, a, input[type="button"], span, div'))
        .find(el => {
          const t = (el.innerText || el.value || '').trim();
          return el.offsetParent !== null && /^(신규\s*통합\s*로그인|신규\s*통합로그인|통합\s*로그인|통합로그인)$/.test(t);
        });
      if (ssoBtn) ssoBtn.setAttribute('data-kbpi-sso-btn', '1');
      return {
        url: location.href,
        hasSsoBtn: Boolean(ssoBtn),
        hasLoginInputs: document.querySelectorAll('input[type="password"]').length > 0 && /리서치\s*통합시스템/.test(bodyTxt),
        hasProjectRow: /브랜드파워|조사시작/.test(bodyTxt),
        hasSlotList: /최종\s*id/i.test(bodyTxt) || (/조사지역/.test(bodyTxt) && /실사코드/.test(bodyTxt))
      };
    }).catch(err => ({ url: '', err: err.message }));

    if (capiState.hasSlotList || capiState.hasProjectRow) {
      break;
    }
    if (capiState.hasSsoBtn) {
      emitLog(`[KMA CAPI] CAPI 초기 화면 "신규 통합로그인" 버튼 감지 ➔ 클릭 (${capiState.url})`);
      const ssoLoc = activePage.locator('[data-kbpi-sso-btn="1"]').first();
      const ssoPopupPromise = context.waitForEvent('page', { timeout: 5000 }).catch(() => null);
      await ssoLoc.click().catch(err => emitLog(`SSO 클릭 경고: ${err.message}`, 'warn'));
      const ssoPopup = await ssoPopupPromise;
      if (ssoPopup) activePage = ssoPopup;
      await activePage.waitForTimeout(1500);
      continue;
    }
    if (capiState.hasLoginInputs) {
      emitLog('[KMA CAPI] 통합시스템 재로그인 폼 감지 ➔ 자격증명 자동 재입력...');
      await fillLoginForm(activePage).catch(err => emitLog(`재로그인 경고: ${err.message}`, 'warn'));
      await activePage.waitForTimeout(1500);
    }
  }

  // 4) 진행 중인 조사 목록에서 '2027년 한국산업의브랜드파워(K-BPI) 조사' (ID: 230) 행의 [조사시작] 클릭
  const clickedProjectStart = await activePage.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('tr, .row, li, div'));
    const targetRow = rows.find(r => {
      const t = (r.innerText || '').trim();
      return (/브랜드파워/.test(t) || /\b230\b/.test(t)) && /조사\s*시작/.test(t) && t.length < 400;
    });
    const scope = targetRow || document;
    const candidates = Array.from(scope.querySelectorAll('button, a, input[type="button"], span, div'))
      .filter(el => el.offsetParent !== null && /^조사\s*시작$/.test((el.innerText || el.value || '').trim()));
    // 가장 안쪽(leaf에 가까운) 요소 선택
    const best = candidates.sort((a, b) => a.innerHTML.length - b.innerHTML.length)[0];
    if (best) {
      best.setAttribute('data-kbpi-proj-start', '1');
      return { found: true, url: location.href };
    }
    return { found: false, url: location.href };
  }).catch(err => ({ found: false, err: err.message }));

  if (clickedProjectStart.found) {
    emitLog(`[KMA CAPI] 프로젝트(ID: 230) [조사시작] 클릭 (URL: ${clickedProjectStart.url})...`);
    const projBtn = activePage.locator('[data-kbpi-proj-start="1"]').first();
    const popupPromise2 = context.waitForEvent('page', { timeout: 6000 }).catch(() => null);
    await projBtn.click();
    const newPage2 = await popupPromise2;
    if (newPage2) {
      await newPage2.waitForLoadState('domcontentloaded').catch(err => emitLog(`리스트 탭 로드 경고: ${err.message}`, 'warn'));
      activePage = newPage2;
    }
  }

  // 5) 응답자 슬롯 테이블(최종id / 조사지역 / 시작 버튼) 렌더링 완료까지 최대 18초 대기
  let slotListLoaded = false;
  for (let waitIdx = 0; waitIdx < 30; waitIdx++) {
    await activePage.waitForTimeout(600);
    const ready = await activePage.evaluate(() => {
      const txt = (document.body?.innerText || '');
      const hasHeaders = /최종\s*id/i.test(txt) || /실사코드/.test(txt) || /고유번호/.test(txt);
      const rowCnt = document.querySelectorAll('table tbody tr, [role="row"], .ag-row, .tui-grid-row').length;
      return { url: location.href, hasHeaders, rowCnt };
    }).catch(() => ({ url: '', hasHeaders: false, rowCnt: 0 }));
    if (ready.hasHeaders && ready.rowCnt > 0) {
      slotListLoaded = true;
      emitLog(`[KMA CAPI] 슬롯 리스트 로드 완료 (URL: ${ready.url}, 감지 행 수: ${ready.rowCnt})`);
      break;
    }
  }

  // SSO 중간 URL(/Company/kmaCati/Sso/) 등에 멈춰 슬롯 리스트 진입에 실패한 경우 새 탭으로 1회 자동 재로그인 복구
  if (!slotListLoaded && !_isRetry) {
    emitLog(`[KMA CAPI] SSO 리다이렉트 지연 감지 (현재 URL: ${activePage.url()}) ➔ 새 탭에서 CAPI 로그인 자동 재시도...`, 'warn');
    const retryPage = await context.newPage();
    if (activePage && activePage !== page && activePage !== retryPage) {
      await activePage.close().catch(e => emitLog(`SSO 지연 탭 정리 경고: ${e.message}`, 'warn'));
    }
    return loginAndEnterKbpiCapiList({
      context,
      page: retryPage,
      loginId,
      loginPw,
      emitLog,
      _isRetry: true
    });
  }

  return activePage;
}

/**
 * CAPI 슬롯 목록 화면에서 전체 슬롯(고유번호/최종id/상태/진행율) 현황을 스크랩
 */
export async function scrapeKmacKbpiSlots({
  loginId = KBPI_DEFAULT_LOGIN_ID,
  loginPw = KBPI_DEFAULT_LOGIN_ID,
  proxyServer = '',
  emitLog = () => {}
} = {}) {
  const effectiveProxy = proxyServer || process.env.KBPI_PROXY_SERVER || '';
  const browser = await launchChromium({
    headless: true,
    args: ['--ignore-certificate-errors'],
    ...(effectiveProxy ? { proxy: { server: effectiveProxy } } : {})
  });

  try {
    const context = await browser.newContext({
      viewport: { width: 1440, height: 920 },
      ignoreHTTPSErrors: true
    });
    const page = await context.newPage();
    const listPage = await loginAndEnterKbpiCapiList({
      context,
      page,
      loginId,
      loginPw,
      emitLog
    });

    // 1) 페이지당 표시 개수 셀렉터(50개씩 -> 200/100개씩)가 존재하면 최대치로 확장
    const expanded = await listPage.evaluate(() => {
      const selects = Array.from(document.querySelectorAll('select'));
      for (const sel of selects) {
        const opts = Array.from(sel.options || []).map(o => ({ val: o.value, txt: (o.textContent || '').trim() }));
        const has50 = opts.some(o => /^50(개|건|\b)/.test(o.txt) || o.val === '50');
        if (!has50 && !sel.matches('.ROW_PER_PAGE, [name*="per" i], [name*="size" i]')) continue;
        const bestOpt = ['500', '300', '200', '100']
          .map(target => opts.find(o => o.val === target || new RegExp(`^${target}(개|건|\\b)`).test(o.txt)))
          .find(Boolean);
        if (bestOpt && sel.value !== bestOpt.val) {
          sel.value = bestOpt.val;
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          return bestOpt.txt || bestOpt.val;
        }
      }
      return null;
    }).catch(err => {
      emitLog(`페이지 크기 확장 경고: ${err.message}`, 'warn');
      return null;
    });
    if (expanded) {
      emitLog(`[KMA CAPI] 페이지당 표시 개수 "${expanded}" 확장 대기...`);
      await listPage.waitForTimeout(2000);
    }

    const allRows = [];
    const seenKeys = new Set();
    const visitedPages = new Set([1]);
    let tableHeaders = [];

    for (let pageAttempt = 0; pageAttempt < 20; pageAttempt++) {
      // 슬롯 테이블이 스크롤 하단에 페이지네이션을 두는 경우를 위해 하단 스크롤
      await listPage.evaluate(() => window.scrollTo(0, document.body.scrollHeight)).catch(() => {});
      await listPage.waitForTimeout(300);

      const pageSnap = await listPage.evaluate(() => {
        // 슬롯 테이블(고유번호 / 최종id 헤더를 가진 테이블) 우선 특정
        const tables = Array.from(document.querySelectorAll('table'));
        const slotTable = tables.find(tb => /고유번호|최종\s*id/i.test(tb.innerText || '')) || tables[tables.length - 1] || null;
        const headers = slotTable
          ? Array.from(slotTable.querySelectorAll('thead th')).map(th => (th.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean)
          : Array.from(document.querySelectorAll('table thead th')).map(th => (th.innerText || '').replace(/\s+/g, ' ').trim()).filter(Boolean);

        const colIdx = (rx, startFrom = 0) => headers.findIndex((h, idx) => idx >= startFrom && rx.test(h));
        const noIdx = colIdx(/^No$/i);
        const genIdx = colIdx(/^성별$/);
        const ageGrpIdx = colIdx(/^연령$/);
        const regIdx = colIdx(/^조사지역$/);
        const fidIdx = colIdx(/^최종\s*id$/i);
        const nameIdx = colIdx(/^응답자명$/);
        const tel1Idx = colIdx(/^연락처1$/);
        const tel2Idx = colIdx(/^연락처2$/);
        const inputGenIdx = genIdx >= 0 ? colIdx(/^성별$/, genIdx + 1) : -1;
        const inputAgeIdx = ageGrpIdx >= 0 ? colIdx(/^연령$/, ageGrpIdx + 1) : -1;
        const uidIdx = colIdx(/^고유번호$/);
        const statusIdx = colIdx(/^상태$/);
        const curStepIdx = colIdx(/최종\s*응답|응답\s*문항/);

        const rawRows = slotTable
          ? Array.from(slotTable.querySelectorAll('tbody tr'))
          : Array.from(document.querySelectorAll('table tbody tr')).filter(tr => !tr.closest('thead'));

        const extracted = [];
        for (const tr of rawRows) {
          let rowObj = {};
          const rawAttr = tr.getAttribute('data-object');
          if (rawAttr) {
            try { rowObj = JSON.parse(rawAttr); } catch (_) { rowObj = {}; }
          }
          const tds = Array.from(tr.querySelectorAll('td')).map(td => (td.innerText || '').replace(/\s+/g, ' ').trim());
          const rowText = (tr.innerText || '').replace(/\s+/g, ' ').trim();
          const uidMatch = rowText.match(/Q\d{8,}/);
          const uid = String(
            tr.getAttribute('data-uid') ||
            rowObj._id ||
            rowObj.UID ||
            rowObj['고유번호'] ||
            (uidIdx >= 0 ? tds[uidIdx] : '') ||
            (uidMatch ? uidMatch[0] : '')
          ).trim();
          const seqNo = noIdx >= 0 ? tds[noIdx] : (tds[0] || '');
          const finalId = String(
            rowObj['최종id'] ?? rowObj['최종ID'] ?? rowObj.FINAL_ID ?? (fidIdx >= 0 ? tds[fidIdx] : '') ?? ''
          ).trim();
          const region = String(rowObj['조사지역'] || rowObj['지역'] || (regIdx >= 0 ? tds[regIdx] : '') || '').trim();
          const quotaGender = String(rowObj['성별'] || (genIdx >= 0 ? tds[genIdx] : '') || '').trim();
          const quotaAgeGroup = String(rowObj['연령'] || rowObj['연령대'] || (ageGrpIdx >= 0 ? tds[ageGrpIdx] : '') || '').trim();
          const rawInputGender = String(inputGenIdx >= 0 ? (tds[inputGenIdx] || '') : '').trim();
          const enteredGender = (rawInputGender && rawInputGender !== '-') ? rawInputGender : '';
          const name = String(rowObj['이름'] || rowObj['응답자명'] || (nameIdx >= 0 ? tds[nameIdx] : '') || '').trim();
          const rawAge = String(rowObj['나이'] || (inputAgeIdx >= 0 ? tds[inputAgeIdx] : '') || '').trim();
          const age = rawAge === '-' ? '' : rawAge;
          const ageNum = Number(age);
          const gender = enteredGender || quotaGender;
          const ageGroup = (Number.isFinite(ageNum) && ageNum >= 10)
            ? `${Math.min(50, Math.floor(ageNum / 10) * 10)}대`
            : quotaAgeGroup;
          const t1 = tel1Idx >= 0 ? String(tds[tel1Idx] || '').trim() : '';
          const t2 = tel2Idx >= 0 ? String(tds[tel2Idx] || '').trim() : '';
          const phone = String(
            rowObj['전화번호'] || rowObj['연락처'] ||
            ((t1 && t1 !== '010' && t1 !== '-') ? t1 : (t2 && t2 !== '-' ? t2 : '')) || ''
          ).trim();
          const capiStatus = String(rowObj.COMPLETE || (statusIdx >= 0 ? tds[statusIdx] : '') || '').trim();
          const currentStep = String(curStepIdx >= 0 ? (tds[curStepIdx] || '') : '').trim();
          const startBtn = tr.querySelector('button, a');

          if (uid || finalId || Object.keys(rowObj).length > 0 || tds.length >= 6) {
            extracted.push({
              seqNo: Number(seqNo) || 0,
              uid,
              finalId,
              region,
              gender,
              ageGroup,
              quotaGender,
              quotaAgeGroup,
              enteredGender,
              name: name === '-' ? '' : name,
              age,
              phone: (phone === '-' || phone === '010') ? '' : phone,
              capiStatus,
              currentStep,
              rawObj: rowObj,
              cells: tds,
              actionText: startBtn ? (startBtn.innerText || '').trim() : '',
              actionHref: startBtn && startBtn.getAttribute ? (startBtn.getAttribute('href') || startBtn.getAttribute('onclick') || '') : ''
            });
          }
        }
        return {
          url: location.href,
          title: document.title,
          headers,
          extracted
        };
      });

      if (pageSnap.headers.length > 0) {
        tableHeaders = pageSnap.headers;
      }

      let addedOnPage = 0;
      for (const item of pageSnap.extracted) {
        if (!item.uid && !item.finalId && item.cells.length < 6) continue;
        const dedupKey = item.uid || (item.finalId ? `FID_${item.finalId}` : item.cells.join('|'));
        if (!dedupKey || seenKeys.has(dedupKey)) continue;
        seenKeys.add(dedupKey);
        allRows.push(item);
        addedOnPage++;
      }
      emitLog(`[KMA CAPI 스크랩] 페이지 #${pageAttempt + 1}: 신규 ${addedOnPage}건 수집 (누적 ${allRows.length}건)`);

      const currentPgNum = pageAttempt + 1;
      const targetNextPgNum = currentPgNum + 1;

      const nextPageAction = await listPage.evaluate(({ seenPages, nextPgTarget }) => {
        document.querySelectorAll('[data-kbpi-scrape-next]').forEach(el => el.removeAttribute('data-kbpi-scrape-next'));

        // 1) data-page 속성 기반 페이지 링크
        const dataPageLinks = Array.from(
          document.querySelectorAll('[data-page]')
        )
          .map(el => ({ el, pg: Number(el.getAttribute('data-page')) }))
          .filter(x => Number.isFinite(x.pg) && x.pg > 1 && !seenPages.includes(x.pg))
          .sort((a, b) => a.pg - b.pg);

        if (dataPageLinks[0]) {
          dataPageLinks[0].el.setAttribute('data-kbpi-scrape-next', '1');
          return { hasNext: true, nextPgNum: dataPageLinks[0].pg, method: 'data-page' };
        }

        // 2) SPA 페이지네이션 내 정확한 다음 숫자 버튼("2", "3", "4"...) 탐색
        //    테이블(tbody/thead) 바깥의 클릭 가능한 버튼/링크 중 텍스트가 정확히 nextPgTarget 인 요소 우선 선택!
        const allClickables = Array.from(
          document.querySelectorAll('nav button, nav a, ul li button, ul li a, .pagination button, .pagination a, .paging button, .paging a, button, a, li[role="listitem"], span[role="button"]')
        ).filter(el => {
          if (el.closest('table')) return false;
          if (el.offsetParent === null || el.disabled) return false;
          if (el.classList.contains('disabled') || el.closest('.disabled') || el.getAttribute('aria-disabled') === 'true') return false;
          return true;
        });

        const exactNumBtn = allClickables.find(el => (el.innerText || '').trim() === String(nextPgTarget));
        if (exactNumBtn) {
          exactNumBtn.setAttribute('data-kbpi-scrape-next', '1');
          return { hasNext: true, nextPgNum: nextPgTarget, method: `num-${nextPgTarget}` };
        }

        // 3) 일반 다음(>, ›, 다음, Next) 버튼 탐색 (테이블 바깥)
        const nextArrowBtn = allClickables.find(el => {
          const t = (el.innerText || el.getAttribute('aria-label') || '').trim();
          return /^(다음|다음\s*페이지|next|>|›|»)$/i.test(t);
        });
        if (nextArrowBtn) {
          nextArrowBtn.setAttribute('data-kbpi-scrape-next', '1');
          return { hasNext: true, nextPgNum: nextPgTarget, method: 'arrow-next' };
        }

        return { hasNext: false };
      }, { seenPages: Array.from(visitedPages), nextPgTarget: targetNextPgNum });

      if (nextPageAction.hasNext && addedOnPage > 0) {
        visitedPages.add(nextPageAction.nextPgNum);
        emitLog(`[KMA CAPI 스크랩] 다음 페이지(#${nextPageAction.nextPgNum}, ${nextPageAction.method}) 이동...`);
        await listPage.evaluate(() => {
          const el = document.querySelector('[data-kbpi-scrape-next="1"]');
          if (el) {
            el.scrollIntoView({ block: 'center', inline: 'center' });
            el.click();
          }
        });
        await listPage.waitForTimeout(1800);
      } else {
        break;
      }
    }

    allRows.sort((a, b) => (a.seqNo || 0) - (b.seqNo || 0));

    return {
      success: true,
      url: listPage.url(),
      loginId,
      totalCount: allRows.length,
      headers: tableHeaders,
      rows: allRows
    };
  } finally {
    await browser.close().catch(err => console.warn('[K-BPI Scraper close 경고]', err.message));
  }
}
