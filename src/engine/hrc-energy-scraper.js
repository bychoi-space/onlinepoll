import { launchChromium } from '../utils/chromium-launcher.js';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as XLSX from 'xlsx';
import { logger } from '../utils/logger.js';
import { writeJsonAtomicSync, writeBufferAtomicSync } from '../utils/atomic-file.js';
import { listMergedQuotaFiles } from '../services/quota-storage.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const quotasDir = path.join(rootDir, 'data', 'quotas');

export const HRC_ACCOUNTS = {
  '700275': { loginId: '700275', loginPw: '700275', surveyorName: '강영미', filePrefix: 'quota_hrc_energy_2025_700275_강영미' },
  '700277': { loginId: '700277', loginPw: '700277', surveyorName: '강경옥', filePrefix: 'quota_hrc_energy_2025_700277_강경옥' },
  '701493': { loginId: '701493', loginPw: '701493', surveyorName: '김정례', filePrefix: 'quota_hrc_energy_2025_701493_김정례' },
  '701494': { loginId: '701494', loginPw: '701494', surveyorName: '유희정', filePrefix: 'quota_hrc_energy_2025_701494_유희정' },
  '700193': { loginId: '700193', loginPw: '700193', surveyorName: '강영미', filePrefix: 'quota_hrc_energy_2025_700193_강영미' },
  '700189': { loginId: '700189', loginPw: '700189', surveyorName: '김정례', filePrefix: 'quota_hrc_energy_2025_700189_김정례' },
  '701492': { loginId: '701492', loginPw: '701492', surveyorName: '문선영', filePrefix: 'quota_hrc_energy_2025_701492_문선영' },
  '700550': { loginId: '700550', loginPw: '700550', surveyorName: '최미자', filePrefix: 'quota_hrc_energy_2025_700550_최미자' },
  '701495': { loginId: '701495', loginPw: '701495', surveyorName: '김재순', filePrefix: 'quota_hrc_energy_2025_701495_김재순' },
  '701497': { loginId: '701497', loginPw: '701497', surveyorName: '정소영', filePrefix: 'quota_hrc_energy_2025_701497_정소영' },
  '700832': { loginId: '700832', loginPw: '700832', surveyorName: '노영미', filePrefix: 'quota_hrc_energy_2025_700832_노영미' },
  '700610': { loginId: '700610', loginPw: '700610', surveyorName: '지연옥', filePrefix: 'quota_hrc_energy_2025_700610_송파' },
  '700199': { loginId: '700199', loginPw: '700199', surveyorName: '700199', filePrefix: 'quota_hrc_energy_2025_700199_인천서해' },
  '701341': { loginId: '701341', loginPw: '701341', surveyorName: '박순애', filePrefix: 'quota_hrc_energy_2025_701341_박순애' },
  '701502': { loginId: '701502', loginPw: '701502', surveyorName: '김윤아', filePrefix: 'quota_hrc_energy_biz_2025_701502_김윤아' },
  '701498': { loginId: '701498', loginPw: '701498', surveyorName: '이신애', filePrefix: 'quota_hrc_energy_biz_2025_701498_이신애' },
  '701500': { loginId: '701500', loginPw: '701500', surveyorName: '지달순', filePrefix: 'quota_hrc_energy_biz_2025_701500_지달순' },
  '701501': { loginId: '701501', loginPw: '701501', surveyorName: '이미숙', filePrefix: 'quota_hrc_energy_lodging_2025_701501_이미숙' }
};

/**
 * 로컬 data/runtime/quotas (우선) 및 data/quotas/ 폴더에서 특정 조사원 계정의 에너지총조사 쿼터 JSON 파일 경로를 반환
 */
export function findHrcQuotaJsonPath(loginId, filePrefixOrSource = '') {
  const allEntries = listMergedQuotaFiles(quotasDir, '.json');
  const hint = String(filePrefixOrSource || '').trim();
  if (hint && hint.endsWith('.json')) {
    const exact = allEntries.find(e => e.fileName === hint);
    if (exact) return exact.filePath;
  }
  const targetPrefix = hint
    ? (hint.endsWith('_') ? hint : `${hint.replace(/\.json$/i, '')}_`)
    : `quota_hrc_energy_2025_${loginId}_`;
  const entries = allEntries.filter(e => e.fileName.startsWith(targetPrefix));
  if (entries.length === 0) return null;
  entries.sort((a, b) => {
    const cntA = parseInt((a.fileName.match(/전체(\d+)개/) || [])[1] || '0', 10);
    const cntB = parseInt((b.fileName.match(/전체(\d+)개/) || [])[1] || '0', 10);
    if (cntB !== cntA) return cntB - cntA;
    if (b.mtimeMs !== a.mtimeMs) return b.mtimeMs - a.mtimeMs;
    return b.fileName.localeCompare(a.fileName);
  });
  return entries[0].filePath;
}

/**
 * 한국리서치 TAPI (https://tapi.hrcglobal.com) 에너지총조사 [건물] 탭(List4) 전 페이지 슬롯 상태 스크래핑 및 동기화
 *
 * @param {object} options
 * @param {string} options.loginId - 조사원 ID ('700275' | '700277' | '701493' | '701494' | '700193' | '700189' | '701492' | '700550' | '701495' | '701497')
 * @param {string} options.loginPw - 비밀번호 (기본값: loginId와 동일)
 * @returns {Promise<object>}
 */
export async function scrapeHrcEnergySlots(options = {}) {
  const loginId = String(options.loginId || '700275').trim();
  const loginPw = String(options.loginPw || loginId).trim();
  const accountMeta = HRC_ACCOUNTS[loginId] || { loginId, loginPw, surveyorName: loginId };

  logger.info(`[HRC 에너지총조사 스크래퍼] 시작: 계정=${loginId} (${accountMeta.surveyorName})`);

  let browser = null;

  try {
    browser = await launchChromium({ headless: true });
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 1400, height: 900 }
    });
    const page = await context.newPage();

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await page.goto('https://tapi.hrcglobal.com/Home/Login', { waitUntil: 'domcontentloaded', timeout: 40000 });
        break;
      } catch (navErr) {
        if (attempt === 2) throw navErr;
        await page.waitForTimeout(1000);
      }
    }
    await page.fill('input[type="text"]', loginId);
    await page.fill('input[type="password"]', loginPw);
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 35000 }),
      page.click('button[type="submit"], input[type="submit"]')
    ]);

    await page.waitForSelector('a[onclick*="2026-89-0342C"]', { timeout: 15000 });
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 20000 }),
      page.click('a[onclick*="2026-89-0342C"]')
    ]);

    await page.waitForSelector('#goBuilding', { timeout: 20000 });
    await Promise.all([
      page.waitForURL(u => u.toString().includes('/q260342/List4'), { waitUntil: 'domcontentloaded', timeout: 25000 }),
      page.click('#goBuilding')
    ]);
    await page.waitForSelector('tr[id^="List4_DXDataRow"]', { timeout: 15000 });

    const scrapedMap = new Map();
    const visitedPages = new Set();
    let currentPageNum = 1;

    while (true) {
      visitedPages.add(currentPageNum);
      const pageData = await page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll('tr[id^="List4_DXDataRow"]')).map(tr => {
          const tds = Array.from(tr.querySelectorAll('td')).map(td => td.innerText.trim());
          return {
            uid: tds[0] || '',
            siteStatus: tds[2] || '',
            progress: tds[3] || '0%',
            lastContactStatus: tds[5] || '',
            contactCount: tds[6] || '0',
            buildingName: tds[7] || '',
            stratumCode: tds[8] || '',
            mainUse: tds[9] || '',
            areaScale: tds[10] || '',
            regionGroup: tds[11] || '',
            sido: tds[12] || '',
            sigungu: tds[13] || ''
          };
        });

        const pageLinks = Array.from(document.querySelectorAll('a.dxp-num'))
          .map(a => ({
            num: parseInt(a.innerText.trim().replace(/[\[\]]/g, ''), 10),
            href: a.getAttribute('href') || ''
          }))
          .filter(x => !isNaN(x.num) && x.href);

        return { rows, pageLinks };
      });

      for (const r of pageData.rows) {
        if (r.uid) scrapedMap.set(String(r.uid), r);
      }

      const nextLink = pageData.pageLinks.find(p => !visitedPages.has(p.num) && p.num > currentPageNum);
      if (!nextLink) break;

      currentPageNum = nextLink.num;
      if (nextLink.href.startsWith('javascript:')) {
        await page.evaluate((targetPg) => {
          const link = Array.from(document.querySelectorAll('a.dxp-num')).find(
            a => parseInt(a.innerText.trim().replace(/[\[\]]/g, ''), 10) === targetPg
          );
          if (link) link.click();
        }, currentPageNum);
        await page.waitForTimeout(1000);
      } else {
        const targetUrl = nextLink.href.startsWith('http')
          ? nextLink.href
          : `https://tapi.hrcglobal.com${nextLink.href}`;
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
      }
      await page.waitForSelector('tr[id^="List4_DXDataRow"]', { timeout: 15000 }).catch(err => logger.warn(`[HRC List4 행 대기 경고] ${err.message}`));
    }

    logger.info(`[HRC 에너지총조사 스크래퍼] 계정=${loginId} 총 ${scrapedMap.size}개 건물 슬롯 실시간 상태 수집 완료`);

    // 기존 쿼터 JSON 파일과 병합
    const jsonPath = findHrcQuotaJsonPath(loginId, options.quotaSourceFile || options.filePrefix || '');
    let updatedQuota = null;
    if (jsonPath && fs.existsSync(jsonPath)) {
      const content = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
      const dataList = content.data || [];

      dataList.forEach(item => {
        const live = scrapedMap.get(String(item.uid));
        if (live) {
          item.siteStatus = live.siteStatus;
          item.progress = live.progress;
          item.lastContactStatus = live.lastContactStatus;
          item.contactCount = live.contactCount;
          if (live.buildingName) {
            item.siteBuildingName = live.buildingName;
          }
          const pctNum = parseInt(String(live.progress).replace(/[^0-9]/g, ''), 10) || 0;
          if (live.siteStatus === '완료' || pctNum >= 100) {
            item.status = '완료';
            item.quotaStatus = 'completed';
            item.surveyCompleted = '완료';
          } else if (pctNum > 0 || live.siteStatus === '진행') {
            item.status = `진행중(${pctNum}%)`;
            if (item.quotaStatus !== 'completed') {
              item.quotaStatus = 'ready';
            }
          }
        }
      });

      content.items = dataList;
      content.updatedAt = new Date().toISOString();
      writeJsonAtomicSync(jsonPath, content);

      // Excel 동기화
      const xlsxPath = jsonPath.replace(/\.json$/i, '.xlsx');
      const excelRows = dataList.map(it => ({
        '번호': it.seq,
        '선정구분': it.selectionType,
        '셀내우선순위': it.cellPriority,
        'UID': it.uid,
        '건물명(SQ12)': it.sq12BuildingName || it.buildingName || '없음',
        '이름': it.contactName,
        '전화번호': it.phone,
        '표본구분': it.sampleType,
        '주용도': it.mainUse,
        '면적규모': it.areaScale,
        '시도': it.sido,
        '시군구': it.sigungu,
        'A5-1(공조방식)': it.a51Raw || '',
        'T41(입점시설)': it.t41Raw || '',
        'B1-1(설비현황)': it.b11Raw || '',
        'C5-2(효율개선)': it.c52Raw || '',
        '신재생에너지': it.renewableRaw || '',
        '계약전력(kW)': it.contractPowerKw || '',
        'D2-1(도시가스)': it.d21Raw || '',
        '예상유형': it.expectedTypeCode || '',
        '조사원ID': it.surveyorAccount,
        '진행률': it.progress || '0%',
        '설문상태': it.quotaStatus
      }));
      const newWb = XLSX.utils.book_new();
      const newWs = XLSX.utils.json_to_sheet(excelRows);
      XLSX.utils.book_append_sheet(newWb, newWs, '건물쿼터');
      writeBufferAtomicSync(xlsxPath, XLSX.write(newWb, { type: 'buffer', bookType: 'xlsx' }));
      updatedQuota = content;
    }

    return {
      success: true,
      loginId,
      surveyorName: accountMeta.surveyorName,
      totalScraped: scrapedMap.size,
      scrapedSlots: Array.from(scrapedMap.values()),
      mergedData: updatedQuota?.data || [],
      quota: updatedQuota,
      jsonPath
    };
  } finally {
    if (browser) {
      await browser.close().catch(e => console.warn('[Browser close 경고]', e.message));
    }
  }
}

/**
 * 로컬 data/runtime/quotas (우선) 및 data/quotas/ 폴더에서 특정 조사원 계정의 에너지총조사 [상업·공공 사업체] 쿼터 JSON 경로 반환
 */
export function findHrcBizQuotaJsonPath(loginId, filePrefixOrSource = '') {
  const allEntries = listMergedQuotaFiles(quotasDir, '.json');
  const hint = String(filePrefixOrSource || '').trim();
  if (hint && hint.endsWith('.json')) {
    const exact = allEntries.find(e => e.fileName === hint);
    if (exact) return exact.filePath;
  }
  const targetPrefix = hint
    ? (hint.endsWith('_') ? hint : `${hint.replace(/\.json$/i, '')}_`)
    : `quota_hrc_energy_biz_2025_${loginId}_`;
  const entries = allEntries.filter(e => e.fileName.startsWith(targetPrefix));
  if (entries.length === 0) return null;
  entries.sort((a, b) => {
    const cntA = parseInt((a.fileName.match(/전체(\d+)개/) || [])[1] || '0', 10);
    const cntB = parseInt((b.fileName.match(/전체(\d+)개/) || [])[1] || '0', 10);
    if (cntB !== cntA) return cntB - cntA;
    if (b.mtimeMs !== a.mtimeMs) return b.mtimeMs - a.mtimeMs;
    return b.fileName.localeCompare(a.fileName);
  });
  return entries[0].filePath;
}

/**
 * 한국리서치 TAPI 에너지총조사 [상업·공공 사업체] 탭(List2) 실시간 상태 스크래핑 및 동기화
 */
export async function scrapeHrcEnergyBizSlots(options = {}) {
  const loginId = String(options.loginId || '700189').trim();
  const loginPw = String(options.loginPw || loginId).trim();
  const accountMeta = HRC_ACCOUNTS[loginId] || { loginId, loginPw, surveyorName: loginId };

  logger.info(`[HRC 사업체 스크래퍼] 시작: 계정=${loginId} (${accountMeta.surveyorName})`);

  let browser = null;
  try {
    browser = await launchChromium({ headless: true });
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 1400, height: 900 }
    });
    const page = await context.newPage();

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        await page.goto('https://tapi.hrcglobal.com/Home/Login', { waitUntil: 'domcontentloaded', timeout: 40000 });
        break;
      } catch (navErr) {
        if (attempt === 2) throw navErr;
        await page.waitForTimeout(1000);
      }
    }
    await page.fill('input[type="text"]', loginId);
    await page.fill('input[type="password"]', loginPw);
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 35000 }),
      page.click('button[type="submit"], input[type="submit"]')
    ]);

    await page.waitForSelector('a[onclick*="2026-89-0342C"]', { timeout: 15000 });
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 20000 }),
      page.click('a[onclick*="2026-89-0342C"]')
    ]);

    await page.waitForSelector('#goBusiness', { timeout: 20000 });
    await Promise.all([
      page.waitForURL(u => u.toString().includes('/q260342/List2'), { waitUntil: 'domcontentloaded', timeout: 25000 }),
      page.click('#goBusiness')
    ]);
    await page.waitForSelector('tr[id^="List2_DXDataRow"]', { timeout: 15000 });

    const scrapedMap = new Map();
    const visitedPages = new Set();
    let currentPageNum = 1;

    while (true) {
      visitedPages.add(currentPageNum);
      const pageData = await page.evaluate(() => {
        const rows = Array.from(document.querySelectorAll('tr[id^="List2_DXDataRow"]')).map(tr => {
          const tds = Array.from(tr.querySelectorAll('td')).map(td => td.innerText.trim());
          return {
            uid: tds[0] || '',
            siteStatus: tds[2] || '',
            progress: tds[3] || '0%',
            lastContactStatus: tds[5] || '',
            contactCount: tds[6] || '0',
            companyName: tds[7] || '',
            sampleType: tds[9] || '',
            empScale: tds[11] || '',
            sido: tds[13] || '',
            sigungu: tds[14] || ''
          };
        });

        const pageLinks = Array.from(document.querySelectorAll('a.dxp-num'))
          .map(a => ({
            num: parseInt(a.innerText.trim().replace(/[\[\]]/g, ''), 10),
            href: a.getAttribute('href') || ''
          }))
          .filter(x => !isNaN(x.num) && x.href);

        return { rows, pageLinks };
      });

      for (const r of pageData.rows) {
        if (r.uid) scrapedMap.set(String(r.uid), r);
      }

      const nextLink = pageData.pageLinks.find(p => !visitedPages.has(p.num) && p.num > currentPageNum);
      if (!nextLink) break;

      currentPageNum = nextLink.num;
      if (nextLink.href.startsWith('javascript:')) {
        await page.evaluate((targetPg) => {
          const link = Array.from(document.querySelectorAll('a.dxp-num')).find(
            a => parseInt(a.innerText.trim().replace(/[\[\]]/g, ''), 10) === targetPg
          );
          if (link) link.click();
        }, currentPageNum);
        await page.waitForTimeout(1000);
      } else {
        const targetUrl = nextLink.href.startsWith('http')
          ? nextLink.href
          : `https://tapi.hrcglobal.com${nextLink.href}`;
        await page.goto(targetUrl, { waitUntil: 'domcontentloaded', timeout: 20000 });
      }
      await page.waitForSelector('tr[id^="List2_DXDataRow"]', { timeout: 15000 }).catch(err => logger.warn(`[HRC List2 행 대기 경고] ${err.message}`));
    }

    const jsonPath = findHrcBizQuotaJsonPath(loginId, options.quotaSourceFile || options.filePrefix || '');
    let updatedQuota = null;
    if (jsonPath && fs.existsSync(jsonPath)) {
      const content = JSON.parse(fs.readFileSync(jsonPath, 'utf-8'));
      const dataList = content.data || [];

      dataList.forEach(item => {
        const live = scrapedMap.get(String(item.uid));
        if (live) {
          item.siteStatus = live.siteStatus;
          item.progress = live.progress || item.progress || '0%';
          item.lastContactStatus = live.lastContactStatus;
          item.contactCount = live.contactCount;
          const pctNum = parseInt(String(live.progress).replace(/\D/g, ''), 10) || 0;
          if (live.siteStatus === '완료' || pctNum >= 100) {
            item.status = '완료';
            item.quotaStatus = 'completed';
            item.surveyCompleted = '완료';
            item.progress = '100%';
          } else if (pctNum > 0 || live.siteStatus.includes('진행')) {
            item.status = `진행중(${pctNum}%)`;
            if (item.quotaStatus !== 'completed') item.quotaStatus = 'ready';
          }
        }
      });

      content.data = dataList;
      content.items = dataList;
      content.updatedAt = new Date().toISOString();
      writeJsonAtomicSync(jsonPath, content);
      updatedQuota = content;
    }

    return {
      success: true,
      loginId,
      surveyorName: accountMeta.surveyorName,
      totalScraped: scrapedMap.size,
      scrapedSlots: Array.from(scrapedMap.values()),
      mergedData: updatedQuota?.data || [],
      quota: updatedQuota,
      jsonPath
    };
  } finally {
    if (browser) {
      await browser.close().catch(e => logger.warn(`[Browser close 경고] ${e.message}`));
    }
  }
}

