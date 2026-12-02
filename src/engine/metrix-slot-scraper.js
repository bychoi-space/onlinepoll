import fs from 'fs';
import path from 'path';
import * as XLSX from 'xlsx';
import { logger } from '../utils/logger.js';
import { launchChromium } from '../utils/chromium-launcher.js';
import { writeJsonAtomicSync } from '../utils/atomic-file.js';

export const METRIX_622_GOOGLE_SHEET_ID = '1rp3yBon3PEHrSc71v_j_rs9zdQP2Vv_WS4chL5AUrUM';
export const METRIX_622_GOOGLE_SHEET_URL = `https://docs.google.com/spreadsheets/d/${METRIX_622_GOOGLE_SHEET_ID}/edit?gid=1453131911#gid=1453131911`;

export const METRIX_622_ACCOUNTS = [
  { loginId: '강영미', loginPw: '5254', sheetName: '깅영미5254', altSheetNames: ['광주시 리스트', '강영미5254', '강영미-5254', '강영미'] },
  { loginId: '김정례', loginPw: '3995', sheetName: '김정례-3995', altSheetNames: ['김정례', '김정례3995'] },
  { loginId: '노영미', loginPw: '7791', sheetName: '노영미-7791', altSheetNames: ['노영미', '노영미7791'] },
  { loginId: '송춘희', loginPw: '0307', sheetName: '송춘희0307', altSheetNames: ['송춘희-0307', '송춘희'] },
  { loginId: '지연옥', loginPw: '8336', sheetName: '지연옥-8336', altSheetNames: ['지연옥8336', '지연옥'] }
];

export const METRIX_622_INDUSTRIES = [
  { key: 'ind_1', code: '1.제조업', label: '1. 제조업' },
  { key: 'ind_2', code: '2.건설업', label: '2. 건설업' },
  { key: 'ind_3', code: '3.도매 및 소매업', label: '3. 도매 및 소매업' },
  { key: 'ind_5', code: '5.음식 및 주점업', label: '5. 음식 및 주점업' },
  { key: 'ind_6', code: '6.전문, 과학 및 기술 서비스업', label: '6. 전문·과학·기술 서비스업' },
  { key: 'ind_7', code: '7.교육 서비스업', label: '7. 교육 서비스업' },
  { key: 'ind_8', code: '8.예술, 스포츠 및 여가 관련 서비스업', label: '8. 예술·스포츠·여가 서비스업' },
  { key: 'ind_9', code: '9.수리 및 개인 서비스업', label: '9. 수리 및 개인 서비스업' }
];

export function getMetrixIndustryKey(industryStr = '') {
  const s = String(industryStr).trim();
  if (s.startsWith('1.') || s.includes('제조')) return 'ind_1';
  if (s.startsWith('2.') || s.includes('건설')) return 'ind_2';
  if (s.startsWith('3.') || s.includes('도매') || s.includes('소매')) return 'ind_3';
  if (s.startsWith('5.') || s.includes('음식') || s.includes('주점')) return 'ind_5';
  if (s.startsWith('6.') || s.includes('전문') || s.includes('과학') || s.includes('기술')) return 'ind_6';
  if (s.startsWith('7.') || s.includes('교육')) return 'ind_7';
  if (s.startsWith('8.') || s.includes('예술') || s.includes('스포츠') || s.includes('여가')) return 'ind_8';
  if (s.startsWith('9.') || s.includes('수리') || s.includes('개인')) return 'ind_9';
  return 'ind_3';
}

export function inferKoreanCeoGender(ceoName = '', existingGender = '') {
  const g = String(existingGender || '').trim();
  if (g.includes('여') || g === '2') return '여성';
  if (g.includes('남') || g === '1') return '남성';
  const cleanName = String(ceoName || '').replace(/\s+/g, '').trim();
  if (cleanName.length < 2) return '남성';
  const givenName = cleanName.slice(1);
  const femaleExact = new Set([
    '보민', '영주', '영미', '정례', '춘희', '연옥', '진주', '미자', '선영', '희정',
    '재순', '소영', '경옥', '영옥', '수진', '지혜', '은지', '미영', '현정', '성희',
    '은주', '선미', '정숙', '순자', '영숙', '미숙', '혜진', '지은', '수연', '유진'
  ]);
  if (femaleExact.has(givenName)) return '여성';
  if (/[희숙옥자순미연주란혜림영애경선]$/.test(givenName) && !/^[민태현동준성진병상정재한장]$/.test(givenName[0] || '')) {
    return '여성';
  }
  return '남성';
}

/**
 * 국세청 홈택스(teht.hometax.go.kr ATTABZAA001R08) 실시간 사업자등록상태(계속/휴업/폐업) 일괄 조회
 * @param {string[]} bizNumbers
 * @returns {Promise<Map<string, { bizNo: string, trtCntn: string, taxType: string, bizStatus: string, isClosed: boolean, isSuspended: boolean }>>}
 */
export async function verifyBizStatusViaHometax(bizNumbers = []) {
  const cleanNumbers = Array.from(new Set(
    bizNumbers.map(b => String(b || '').replace(/\D/g, '')).filter(b => b.length === 10)
  ));
  const resultMap = new Map();
  if (cleanNumbers.length === 0) return resultMap;

  const browser = await launchChromium({ headless: true });
  try {
    const chunkSize = 20;
    for (let i = 0; i < cleanNumbers.length; i += chunkSize) {
      const chunk = cleanNumbers.slice(i, i + chunkSize);
      const context = await browser.newContext({ ignoreHTTPSErrors: true });
      try {
        const page = await context.newPage();
        await page.route('**/*app.js*', route => route.abort());
        await page.goto(
          'https://teht.hometax.go.kr/websquare/websquare.html?w2xPath=/ui/ab/a/a/UTEABAAA13.xml',
          { waitUntil: 'domcontentloaded', timeout: 20000 }
        );
        await page.waitForTimeout(600);

        const batchRes = await page.evaluate(async ({ nums }) => {
          const out = [];
          for (const bNo of nums) {
            let parsed = null;
            let lastErr = '';
            for (let tryIdx = 0; tryIdx < 2; tryIdx++) {
              try {
                const payload = {
                  dongCode: bNo.substring(3, 5),
                  inqrTrgtClCd: '1',
                  mobYn: 'N',
                  psbSearch: 'Y',
                  pubcUserNo: '',
                  txprDscmNo: bNo,
                  userReqInfoVO: {}
                };
                const res = await fetch('/wqAction.do?actionId=ATTABZAA001R08&screenId=UTEABAAA13&popupYn=false&realScreenId=', {
                  method: 'POST',
                  headers: { 'Content-Type': 'application/json; charset=UTF-8' },
                  body: JSON.stringify(payload),
                  signal: AbortSignal.timeout(6000)
                });
                const rawTxt = (await res.text()).trim();
                if (rawTxt && rawTxt.startsWith('{')) {
                  parsed = JSON.parse(rawTxt);
                  break;
                }
                await new Promise(r => setTimeout(r, 400));
              } catch (e) {
                lastErr = e.message;
                await new Promise(r => setTimeout(r, 400));
              }
            }
            if (parsed) {
              out.push({
                bizNo: bNo,
                trtCntn: parsed.trtCntn || '',
                smpcBmanTrtCntn: parsed.smpcBmanTrtCntn || '',
                nrgtTxprYn: parsed.nrgtTxprYn || ''
              });
            } else {
              out.push({ bizNo: bNo, trtCntn: '', error: lastErr || 'EMPTY_RESPONSE' });
            }
          }
          return out;
        }, { nums: chunk });

        for (const item of batchRes) {
          const trt = String(item.trtCntn || '').trim();
          const smpc = String(item.smpcBmanTrtCntn || '').trim();
          if (!trt && !smpc && item.nrgtTxprYn !== 'Y') continue;
          const isClosed = trt.includes('폐업') || smpc.includes('폐업') || item.nrgtTxprYn === 'Y';
          const isSuspended = trt.includes('휴업') || smpc.includes('휴업');
          const bizStatus = isClosed ? '폐업자' : (isSuspended ? '휴업자' : '계속사업자');
          const taxType = trt ? trt.replace(/\s*입니다\.?\s*$/, '').trim() : '부가가치세 일반과세자';
          resultMap.set(item.bizNo, {
            bizNo: bNoFromItem(item),
            trtCntn: trt,
            taxType,
            bizStatus,
            isClosed,
            isSuspended
          });
        }
      } finally {
        await context.close().catch(e => logger.warn(`[홈택스 컨텍스트 종료 경고] ${e.message}`));
      }
    }
  } catch (err) {
    logger.warn(`[홈택스 사업자번호 휴폐업 조회 경고] ${err.message}`);
  } finally {
    await browser.close().catch(e => logger.warn(`[홈택스 브라우저 종료 경고] ${e.message}`));
  }
  return resultMap;
}

function bNoFromItem(item) {
  return String(item?.bizNo || '');
}

/**
 * 구글 스프레드시트(1rp3yBon3PEHrSc71v_j_rs9zdQP2Vv_WS4chL5AUrUM)에서 5개 조사원 시트 휴대폰·보증금·월세 로드
 */
export async function fetchMetrix622GoogleSheetData(sheetId = METRIX_622_GOOGLE_SHEET_ID) {
  const exportUrl = `https://docs.google.com/spreadsheets/d/${sheetId}/export?format=xlsx`;
  let buffer = null;

  try {
    const res = await fetch(exportUrl, { redirect: 'follow' });
    if (res.ok) {
      const ab = await res.arrayBuffer();
      buffer = Buffer.from(ab);
    }
  } catch (err) {
    logger.warn(`[경기도 소상공인 구글시트 다운로드 경고] ${err.message}`);
  }

  if (!buffer && fs.existsSync('/tmp/gyeonggi_622_sheet.xlsx')) {
    buffer = fs.readFileSync('/tmp/gyeonggi_622_sheet.xlsx');
  }
  if (!buffer && fs.existsSync('/tmp/gg_sheet.xlsx')) {
    buffer = fs.readFileSync('/tmp/gg_sheet.xlsx');
  }

  const sheetMapByAccount = {};
  const sparePhones = [];
  if (!buffer) {
    return { sheetMapByAccount, sparePhones };
  }

  const wb = XLSX.read(buffer, { type: 'buffer' });
  for (const acc of METRIX_622_ACCOUNTS) {
    const candidates = [acc.sheetName, ...(acc.altSheetNames || [])].filter(Boolean);
    const matchedTabName = candidates.find(t => wb.Sheets[t]) ||
      (wb.SheetNames || []).find(n => n !== '오토서베이_응답내역' && (n.includes(acc.loginId) || n.includes(acc.loginPw)));
    const ws = matchedTabName ? wb.Sheets[matchedTabName] : null;
    if (!ws) continue;
    const rows = XLSX.utils.sheet_to_json(ws, { defval: '' });
    const byUid = new Map();
    const byBizNo = new Map();
    for (const r of rows) {
      const uid = String(r['UID'] || '').trim();
      const bizNo = String(r['사업자 등록번호'] || '').replace(/\D/g, '');
      const phone = String(r['휴대폰'] || '').trim();
      const area = String(r['지역'] || '').trim();
      if (!uid && (area === '남는번호' || /^01\d-\d{3,4}-\d{4}$/.test(phone))) {
        if (phone && !sparePhones.includes(phone)) sparePhones.push(phone);
        continue;
      }
      if (uid) byUid.set(uid, r);
      if (bizNo) byBizNo.set(bizNo, r);
    }
    sheetMapByAccount[acc.loginId] = { byUid, byBizNo, rows, matchedTabName };
  }

  return { sheetMapByAccount, sparePhones };
}

/**
 * 경기도 소상공인 사업체패널 3차조사 (SNUM=622) 다중 조사원 계정(강영미/김정례/노영미/송춘희/지연옥) + 구글시트 휴대폰 + 사업자번호 폐업조회 통합 동기화
 */
export async function scrapeMetrix622AllAccounts(options = {}) {
  const {
    snum = '622',
    accounts = METRIX_622_ACCOUNTS,
    verifyBizStatus = true,
    existingQuotaList = [],
    skipSaveFiles = false
  } = options;

  logger.info(`[Metrix 622 ${accounts.length}계정 통합 동기화] 시작: 계정=${accounts.map(a => a.loginId).join(', ')}`);

  const { sheetMapByAccount, sparePhones } = await fetchMetrix622GoogleSheetData();

  const existingByKey = new Map();
  if (Array.isArray(existingQuotaList)) {
    for (const item of existingQuotaList) {
      const k = `${item.surveyorId || ''}_${item.uid || ''}`;
      existingByKey.set(k, item);
      if (item.uid) existingByKey.set(String(item.uid), item);
    }
  }

  const browser = await launchChromium({ headless: true });
  const allSlots = [];
  const sessionsByAccount = {};
  let globalIndex = 1;

  try {
    for (const acc of accounts) {
      const context = await browser.newContext({
        viewport: { width: 1400, height: 900 },
        ignoreHTTPSErrors: true,
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Safari/537.36'
      });
      const page = await context.newPage();
      const loginUrl = `https://survey.metrix.co.kr/Contact/?SNUM=${snum}`;
      for (let attempt = 1; attempt <= 2; attempt++) {
        try {
          await page.goto(loginUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
          await page.waitForSelector('#id', { timeout: 15000 });
          await page.fill('#id', acc.loginId);
          await page.fill('#password', acc.loginPw);

          await Promise.all([
            page.waitForURL(u => u.toString().includes('Listdata'), { waitUntil: 'domcontentloaded', timeout: 30000 }),
            page.click('button.login')
          ]);
          await page.waitForSelector('table.list-data', { timeout: 20000 });
          break;
        } catch (loginErr) {
          if (attempt >= 2) throw loginErr;
          logger.warn(`[Metrix 622 동기화] 계정 "${acc.loginId}" 로그인 재시도 (${attempt}/2): ${loginErr.message}`);
          await page.waitForTimeout(2000);
        }
      }
      await page.waitForSelector('select.ROW_PER_PAGE', { timeout: 10000 }).catch(e => {
        logger.warn(`[Metrix 622 동기화] ROW_PER_PAGE 대기 경고 (${acc.loginId}): ${e.message}`);
      });
      await page.waitForTimeout(1000);

      const sessionInfo = await page.evaluate(() => {
        const realAk = (window.ACCESS_KEYS || []).find(k => k.NAME === 'REAL')?._id || '3dd82dbba73344d1a7f4';
        return {
          cuLoginId: sessionStorage.CU_LOGIN_ID || '',
          cuId: sessionStorage.CU_ID || '',
          token: sessionStorage.TOKEN || '',
          realAccessKey: realAk,
          domain: window.DOMAIN || 'survey.metrix.co.kr'
        };
      });

      sessionsByAccount[acc.loginId] = {
        ...sessionInfo,
        loginId: acc.loginId,
        loginPw: acc.loginPw,
        sheetName: acc.sheetName
      };

      await page.evaluate(() => {
        const sel = document.querySelector('select.ROW_PER_PAGE');
        if (sel) {
          sel.value = '100';
          sel.dispatchEvent(new Event('change', { bubbles: true }));
          if (typeof $ !== 'undefined') $(sel).val('100').trigger('change');
        }
      });
      await page.waitForTimeout(2500);

      const extractCurrentPageRows = async () => page.evaluate(({ sessionInfo }) => {
        const thTexts = Array.from(document.querySelectorAll('table.list-data thead th')).map(th => th.innerText.replace(/\s+/g, '').trim());
        const findColIdx = (matcher, fallbackIdx) => {
          const found = thTexts.findIndex(t => matcher(t));
          return found >= 0 ? found : fallbackIdx;
        };
        const statusColIdx = findColIdx(t => t === '참여' || t.includes('참여상태') || t.includes('진행상태'), 14);
        const contactResColIdx = findColIdx(t => t.includes('컨택결과') && !t.includes('메모'), 15);
        const lastTimeColIdx = findColIdx(t => t.includes('최종컨택') || t.includes('컨택시각') || t.includes('컨택일시'), 17);

        const trs = Array.from(document.querySelectorAll('table.list-data tbody tr'));
        return trs.map((tr, idx) => {
          let obj = {};
          const rawObj = tr.getAttribute('data-object');
          if (rawObj) {
            try { obj = JSON.parse(rawObj); } catch (e) {}
          }
          const cells = Array.from(tr.querySelectorAll('td')).map(td => td.innerText.trim());
          const uid = String(obj._id || obj.UID || cells[0] || '').trim();
          const companyName = obj['사업체명'] || cells[6] || '';
          const ceoName = obj['대표자 성명'] || cells[10] || '';
          const ceoGender = obj['대표자 성별'] || '';
          const serverPhone = String(obj['휴대폰'] || cells[11] || '').trim();
          const bizNumber = String(obj['사업자 등록번호'] || cells[13] || '').replace(/\D/g, '');
          const industry = obj['업종'] || cells[5] || '';
          const area = obj['지역'] || cells[4] || '';
          const district = obj['구/시'] || cells[7] || '';
          const road = obj['대로/로/길'] || cells[8] || '';
          const detailAddress = obj['상세주소'] || cells[9] || '';
          const fullAddress = `${district} ${road} ${detailAddress}`.trim();
          const bizCategory = obj['분류명'] || '';
          const bizForm = obj['사업차형태'] || '';
          const corpNumber = obj['법인등록번호'] || '';
          let status = cells[statusColIdx] || '';
          if (!status) {
            const compCode = String(obj.COMPLETE || '').toUpperCase();
            const progNum = Number(obj._PROGRESS || 0);
            if (compCode === 'COMPLETE' || progNum >= 100) status = '완료';
            else if (compCode === 'OVER') status = '인원초과';
            else if (progNum > 0) status = `진행중(${progNum}%)`;
          }
          const contactResult = cells[contactResColIdx] || '';
          const lastContactTime = cells[lastTimeColIdx] || '';
          const surveyUrl = `https://${sessionInfo.domain}/?ACCESS_KEY=${sessionInfo.realAccessKey}&__CU_LOGIN_ID=${encodeURIComponent(sessionInfo.cuLoginId)}&UID=${uid}&__CU_ID=${sessionInfo.cuId}&__CU_LOGIN_ID=${encodeURIComponent(sessionInfo.cuLoginId)}`;
          return {
            accountRowIndex: idx + 1,
            uid,
            companyName,
            ceoName,
            ceoGender,
            serverPhone,
            bizNumber,
            corpNumber,
            industry,
            bizCategory,
            bizForm,
            area,
            district,
            road,
            detailAddress,
            fullAddress,
            status,
            contactResult,
            lastContactTime,
            surveyUrl,
            rawMeta: obj
          };
        });
      }, { sessionInfo });

      const rawRowsMap = new Map();
      const page1Rows = await extractCurrentPageRows();
      page1Rows.forEach(r => { if (r.uid) rawRowsMap.set(r.uid, r); });

      const extraPageNums = await page.evaluate(() => {
        return Array.from(new Set(
          Array.from(document.querySelectorAll('.pagination .page-link[data-page], .paging a[data-page]'))
            .map(a => Number(a.getAttribute('data-page')))
            .filter(n => Number.isFinite(n) && n > 1 && n <= 10)
        )).sort((a, b) => a - b);
      });

      for (const pgNum of extraPageNums) {
        const moved = await page.evaluate(({ pgNum }) => {
          const link = document.querySelector(`.pagination .page-link[data-page="${pgNum}"], .paging a[data-page="${pgNum}"]`);
          if (!link) return false;
          link.click();
          return true;
        }, { pgNum });
        if (!moved) continue;
        await page.waitForTimeout(1800);
        const pgRows = await extractCurrentPageRows();
        pgRows.forEach(r => {
          if (r.uid && !rawRowsMap.has(r.uid)) rawRowsMap.set(r.uid, r);
        });
      }

      const parseSheetManwon = (val) => {
        if (val === undefined || val === null || val === '') return null;
        const cleaned = String(val).replace(/,/g, '').trim();
        if (!cleaned || isNaN(Number(cleaned))) return null;
        return Math.max(0, Math.round(Number(cleaned)));
      };

      const accSheet = sheetMapByAccount[acc.loginId] || { byUid: new Map(), byBizNo: new Map() };
      const allAccountRows = Array.from(rawRowsMap.values());
      const existingAccUids = new Set(
        Array.isArray(existingQuotaList)
          ? existingQuotaList.filter(it => it && it.surveyorId === acc.loginId && it.uid).map(it => String(it.uid))
          : []
      );
      const rows = (accSheet.byUid.size > 0
        ? allAccountRows.filter(r => accSheet.byUid.has(r.uid))
        : (existingAccUids.size > 0
          ? allAccountRows.filter(r => existingAccUids.has(r.uid))
          : allAccountRows)
      ).map((r, idx) => ({ ...r, accountRowIndex: idx + 1 }));

      for (const r of rows) {
        const prev = existingByKey.get(`${acc.loginId}_${r.uid}`) || existingByKey.get(r.uid) || {};
        const sRow = accSheet.byUid.get(r.uid) || accSheet.byBizNo.get(r.bizNumber) || {};
        const sheetPhone = String(sRow['휴대폰'] || '').trim();
        const excelPhone = sheetPhone || prev.excelPhone || '';
        const effectivePhone = excelPhone || r.serverPhone || prev.phone || '';
        const phoneNeedsSync = Boolean(excelPhone && excelPhone !== r.serverPhone);
        const sheetDeposit = parseSheetManwon(sRow['보증금']);
        const sheetMonthlyRent = parseSheetManwon(sRow['월세']);
        const excelDeposit = sheetDeposit !== null ? sheetDeposit : (prev.excelDeposit ?? null);
        const excelMonthlyRent = sheetMonthlyRent !== null ? sheetMonthlyRent : (prev.excelMonthlyRent ?? null);
        const resolvedCompanyName = r.companyName || String(sRow['사업체명'] || prev.companyName || '').trim();
        const resolvedCeoName = r.ceoName || String(sRow['대표자 성명'] || prev.ceoName || '').trim();
        const resolvedCeoGender = inferKoreanCeoGender(resolvedCeoName, r.ceoGender || prev.ceoGender || '');
        const resolvedBizNumber = r.bizNumber || String(sRow['사업자 등록번호'] || prev.bizNumber || '').replace(/\D/g, '');
        const resolvedStorePhone = String(r.rawMeta?.['사업장'] || sRow['사업장'] || prev.storePhone || '').trim();
        const resolvedIndustry = r.industry || String(sRow['업종'] || prev.industry || '').trim();
        const industryKey = getMetrixIndustryKey(resolvedIndustry);
        const rawGuar = String(sRow['보증지원여부'] || r.rawMeta?.['보증지원여부'] || prev.guaranteeSupport || '').trim().toUpperCase();
        const guaranteeSupport = rawGuar === 'O' ? 'O' : (rawGuar === 'X' ? 'X' : rawGuar);

        const sheetGu = String(sRow['구/시'] || '').trim();
        const sheetRoad = String(sRow['대로/로/길'] || '').trim();
        const sheetDetail = String(sRow['상세주소'] ?? '').trim();
        const useSheetSplitAddr = (!r.road && Boolean(sheetRoad));
        const resolvedArea = r.area || String(sRow['지역'] || prev.area || '').trim();
        const resolvedDistrict = useSheetSplitAddr ? (sheetGu || resolvedArea || r.district) : (r.district || sheetGu || resolvedArea);
        const resolvedRoad = r.road || sheetRoad || prev.road || '';
        const resolvedDetailAddress = useSheetSplitAddr ? (sheetDetail || r.detailAddress) : (r.detailAddress || sheetDetail || prev.detailAddress || '');
        const resolvedFullAddress = `${resolvedDistrict} ${resolvedRoad} ${resolvedDetailAddress}`.replace(/\s+/g, ' ').trim();

        const normalizedStatus = (String(r.status).trim() === '98%' || (prev.status === '진행중(98%)' && String(r.status).includes('98%')))
          ? '진행중(98%)'
          : r.status;

        allSlots.push({
          ...prev,
          index: globalIndex,
          seq: globalIndex,
          slotIndex: globalIndex,
          accountRowIndex: r.accountRowIndex,
          surveyorId: acc.loginId,
          surveyorPw: acc.loginPw,
          surveyorName: acc.loginId,
          sheetName: acc.sheetName,
          cuId: sessionInfo.cuId,
          uid: r.uid,
          companyName: resolvedCompanyName,
          ceoName: resolvedCeoName,
          ceoGender: resolvedCeoGender,
          phone: effectivePhone,
          excelPhone,
          serverPhone: r.serverPhone,
          storePhone: resolvedStorePhone,
          phoneNeedsSync,
          excelDeposit,
          excelMonthlyRent,
          bizNumber: resolvedBizNumber,
          corpNumber: r.corpNumber,
          bizStatus: prev.bizStatus || '계속사업자',
          taxType: prev.taxType || '부가가치세 일반과세자',
          isClosedBiz: Boolean(prev.isClosedBiz),
          manualClosedOverride: Boolean(prev.manualClosedOverride),
          guaranteeSupport,
          industry: resolvedIndustry,
          industryKey,
          bizCategory: r.bizCategory,
          bizForm: r.bizForm,
          area: resolvedArea,
          district: resolvedDistrict,
          road: resolvedRoad,
          detailAddress: resolvedDetailAddress,
          fullAddress: resolvedFullAddress,
          status: normalizedStatus,
          contactResult: r.contactResult,
          lastContactTime: r.lastContactTime,
          contactPortalUrl: `https://survey.metrix.co.kr/Contact/?SNUM=${snum}`,
          surveyUrl: r.surveyUrl,
          slotUrl: r.surveyUrl,
          rawMeta: r.rawMeta
        });
        globalIndex++;
      }

      logger.info(`[Metrix 622 동기화] 계정 "${acc.loginId}" ${rows.length}건 수집 완료.`);
      await context.close();
    }
  } finally {
    await browser.close().catch(e => logger.warn(`[Metrix 622 브라우저 종료 경고] ${e.message}`));
  }

  // 홈택스 사업자번호 휴폐업 실시간 검증
  if (verifyBizStatus) {
    const bizMap = await verifyBizStatusViaHometax(allSlots.map(s => s.bizNumber));
    if (bizMap.size > 0) {
      for (const s of allSlots) {
        const info = bizMap.get(s.bizNumber);
        if (info) {
          s.taxType = info.taxType || s.taxType;
          if (!s.manualClosedOverride) {
            s.isClosedBiz = Boolean(info.isClosed);
            s.bizStatus = info.bizStatus || '계속사업자';
          }
          s.bizVerifiedAt = new Date().toISOString();
        }
      }
    }
  }

  for (const s of allSlots) {
    const st = String(s.status || '');
    const isOver = st.includes('인원초과') || String(s.rawMeta?.COMPLETE || '').toUpperCase() === 'OVER';
    const isSafeWait = st.includes('98%') || st.includes('99%') || (Number(s.rawMeta?._PROGRESS || 0) >= 98 && Number(s.rawMeta?._PROGRESS || 0) < 100);
    if (s.isClosedBiz || isOver) {
      s.quotaStatus = 'excluded';
    } else if (st.includes('완료')) {
      s.quotaStatus = 'completed';
    } else if (isSafeWait) {
      s.quotaStatus = '진행중(98%)';
    } else if (!s.quotaStatus || s.quotaStatus === 'excluded') {
      s.quotaStatus = 'ready';
    }
  }

  const quotaColumns = [
    { key: 'index', label: '순번' },
    { key: 'surveyorId', label: '조사원 계정' },
    { key: 'uid', label: 'UID' },
    { key: 'companyName', label: '사업체명' },
    { key: 'ceoName', label: '대표자 성명' },
    { key: 'excelPhone', label: '시트 휴대폰(변경값)' },
    { key: 'serverPhone', label: '서버 휴대폰(기존)' },
    { key: 'excelDeposit', label: '보증금(만원)' },
    { key: 'excelMonthlyRent', label: '월세(만원)' },
    { key: 'bizNumber', label: '사업자등록번호' },
    { key: 'bizStatus', label: '휴폐업조회' },
    { key: 'guaranteeSupport', label: '보증지원여부' },
    { key: 'industry', label: '업종' },
    { key: 'bizCategory', label: '분류명' },
    { key: 'area', label: '지역' },
    { key: 'fullAddress', label: '사업장 주소' },
    { key: 'status', label: '참여상태' },
    { key: 'contactResult', label: '컨택결과' },
    { key: 'surveyUrl', label: '설문URL' }
  ];

  const quotaDbData = {
    title: `2026_경기도_소상공인패널_3차조사_${accounts.length}계정통합_${allSlots.length}개`,
    type: 'METRIX_PANEL',
    surveyType: 'metrix_panel',
    snum: String(snum),
    surveyUrl: `https://survey.metrix.co.kr/Contact/?SNUM=${snum}`,
    googleSheetUrl: METRIX_622_GOOGLE_SHEET_URL,
    accounts,
    sparePhones,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    count: allSlots.length,
    targetTotal: allSlots.length,
    isComplete: true,
    sessionsByAccount,
    columns: quotaColumns,
    data: allSlots,
    rows: allSlots
  };

  const quotasDir = path.resolve('data/quotas');
  if (!fs.existsSync(quotasDir)) {
    fs.mkdirSync(quotasDir, { recursive: true });
  }

  const fileSuffix = accounts.length >= METRIX_622_ACCOUNTS.length ? 'all' : accounts.map(a => a.loginId).join('_');
  const jsonPath = path.join(quotasDir, `quota_metrix_gyeonggi_622_${fileSuffix}.json`);
  const xlsxPath = path.join(quotasDir, `quota_metrix_gyeonggi_622_${fileSuffix}.xlsx`);

  if (!skipSaveFiles) {
    writeJsonAtomicSync(jsonPath, quotaDbData);

    const xlsxRows = allSlots.map(s => ({
      '순번': s.index,
      '조사원': s.surveyorId,
      '시트명': s.sheetName,
      'UID': s.uid,
      '사업체명': s.companyName,
      '대표자 성명': s.ceoName,
      '대표자 성별': s.ceoGender,
      '구글시트 휴대폰': s.excelPhone,
      '서버 기존 휴대폰': s.serverPhone,
      '적용 휴대폰': s.phone,
      '보증금(만원)': s.excelDeposit ?? '',
      '월세(만원)': s.excelMonthlyRent ?? '',
      '사업자등록번호': s.bizNumber,
      '과세유형': s.taxType,
      '휴폐업상태': s.bizStatus,
      '폐업제외여부': s.isClosedBiz ? '제외(폐업)' : '정상대상',
      '보증지원여부': s.guaranteeSupport || '',
      '업종': s.industry,
      '분류명': s.bizCategory,
      '사업자형태': s.bizForm,
      '지역': s.area,
      '전체주소': s.fullAddress,
      '진행상태': s.status,
      '컨택결과': s.contactResult,
      '최종컨택시각': s.lastContactTime,
      '설문URL': s.surveyUrl
    }));
    const wsOut = XLSX.utils.json_to_sheet(xlsxRows);
    const wbOut = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wbOut, wsOut, `경기도소상공인_${allSlots.length}개`);
    fs.writeFileSync(xlsxPath, XLSX.write(wbOut, { type: 'buffer', bookType: 'xlsx' }));
  }

  return {
    success: true,
    totalCount: allSlots.length,
    sparePhones,
    sessionsByAccount,
    slots: allSlots,
    savedJsonPath: jsonPath,
    savedXlsxPath: xlsxPath,
    jsonFileName: path.basename(jsonPath),
    excelFileName: path.basename(xlsxPath),
    quotaDbData
  };
}

/**
 * 기존 단일/다중 계정 호환 스크래퍼
 */
export async function scrapeMetrixSlots(options = {}) {
  const {
    snum = '622',
    loginId = process.env.METRIX_LOGIN_ID || '강영미',
    loginPw = process.env.METRIX_LOGIN_PW || '5254',
    allAccounts = false
  } = options;

  if (allAccounts || loginId === 'ALL' || loginId === '전체') {
    return scrapeMetrix622AllAccounts(options);
  }

  const matchedAcc = METRIX_622_ACCOUNTS.find(a => a.loginId === loginId) || {
    loginId,
    loginPw,
    sheetName: '광주시 리스트'
  };

  return scrapeMetrix622AllAccounts({
    ...options,
    snum,
    accounts: [matchedAcc]
  });
}
