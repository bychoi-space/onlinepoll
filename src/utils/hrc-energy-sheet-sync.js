/**
 * 한국리서치 2025년 기준 에너지총조사 (건물 부문 + 상업·공공 사업체 부문)
 * 마스터 구글 스프레드시트(1YW66qD-j8OHC7NyNWItVhmFDWBmt5jsOwSTOEr7wtm0) ➔ 캠페인 DB · 쿼터 파일 · TAPI 실시간 반영 유틸리티
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import * as XLSX from 'xlsx';
import { launchChromium } from './chromium-launcher.js';
import { writeJsonAtomicSync, writeBufferAtomicSync } from './atomic-file.js';
import { resolveQuotaReadPath } from '../services/quota-storage.js';
import { parsePhoneParts } from '../engine/hrc-energy-runner.js';
import { importHrcEnergyQuotas, ACCOUNT_SHEETS } from '../../scripts/import_hrc_energy_quotas.js';
import {
  HRC_SHEET2_ID,
  SHEET2_CAMPAIGN_SPECS,
  downloadHrcSheet2Xlsx,
  importHrcSheet2Quotas
} from '../../scripts/build_hrc_sheet2_quotas.js';
import { logger } from './logger.js';

export const HRC_ENERGY_MASTER_SHEET_ID = '1YW66qD-j8OHC7NyNWItVhmFDWBmt5jsOwSTOEr7wtm0';
export const HRC_ENERGY_MASTER_SHEET_EXPORT_URL =
  `https://docs.google.com/spreadsheets/d/${HRC_ENERGY_MASTER_SHEET_ID}/export?format=xlsx`;
export const HRC_ENERGY_MASTER_SHEET_EDIT_URL =
  `https://docs.google.com/spreadsheets/d/${HRC_ENERGY_MASTER_SHEET_ID}/edit`;

const HRC_BASE_URL = 'https://tapi.hrcglobal.com';

function normalizePhoneDigits(raw) {
  return String(raw || '').replace(/\D/g, '');
}

function formatNormalizedPhone(raw) {
  const digits = normalizePhoneDigits(raw);
  if (digits.length < 8) return String(raw || '').trim();
  const [p1, p2, p3] = parsePhoneParts(raw);
  if (p1 && p2 && p3) return `${p1}-${p2}-${p3}`;
  return String(raw || '').trim();
}

async function waitForRpsReady(page) {
  await page.waitForFunction(() => {
    const jqActive = (typeof window.$ !== 'undefined' && typeof window.$.active === 'number') ? window.$.active : 0;
    if (jqActive > 0) return false;
    const qv = document.querySelector('#QuestionView');
    const txt = (qv?.innerText || document.body?.innerText || '');
    if (txt.includes('조사완료') && txt.includes('정상적으로 완료')) return true;
    const cv = document.querySelector('#CurrentVariable')?.value || '';
    const err = document.querySelector('#ErrorMessage')?.value || '';
    const alertMsg = document.querySelector('#AlertMessage')?.value || '';
    return Boolean(qv && qv.innerHTML.trim().length > 80 && cv !== '' && (
      (typeof window.isRun !== 'undefined' && window.isRun === false) ||
      err !== '' ||
      alertMsg !== ''
    ));
  }, { timeout: 20000 }).catch(err => {
    logger.warn(`[HRC 시트동기화 RPS 대기 경고] ${err.message}`);
  });
  await page.waitForTimeout(250);
}

/**
 * 마스터 구글 스프레드시트(.xlsx export)를 임시 파일로 다운로드합니다.
 */
export async function downloadHrcMasterGoogleSheetXlsx() {
  const tmpFile = path.join(os.tmpdir(), `hrc_energy_sheet_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.xlsx`);
  const res = await fetch(HRC_ENERGY_MASTER_SHEET_EXPORT_URL, {
    redirect: 'follow',
    signal: AbortSignal.timeout(30000)
  });
  if (!res.ok) {
    throw new Error(`구글 스프레드시트 다운로드 실패 (HTTP ${res.status})`);
  }
  const arrayBuf = await res.arrayBuffer();
  const buf = Buffer.from(arrayBuf);
  if (buf.length < 1024) {
    throw new Error('구글 스프레드시트 응답 데이터가 비정상적으로 작습니다.');
  }
  fs.writeFileSync(tmpFile, buf);
  return tmpFile;
}

/**
 * 상업·공공 사업체 부문(3xxxxx) 시트 행 파싱 및 기존 쿼터 병합
 */
function mergeCommercialSheetRows({ wb, loginId, existingQuotaDb, quotasDir }) {
  const matchedSheetName = wb.SheetNames.find(n => n.includes(String(loginId)));
  if (!matchedSheetName) {
    throw new Error(`구글 시트에서 조사원 ID(${loginId}) 탭을 찾을 수 없습니다.`);
  }
  const ws = wb.Sheets[matchedSheetName];
  const rows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });

  // 상업공공 사업체 테이블의 UID 컬럼 동적 탐색
  let uidCol = 3;
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r) continue;
    const foundIdx = r.findIndex(cell => String(cell || '').trim() === 'UID');
    if (foundIdx >= 0) {
      // 다음 행들에 3xxxxx UID가 존재하는지 확인
      const hasBizUid = rows.slice(i + 1, i + 25).some(nr => /^3\d{5}$/.test(String(nr?.[foundIdx] || '').trim()));
      if (hasBizUid) {
        uidCol = foundIdx;
        break;
      }
    }
  }

  const sheetBizRows = [];
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    if (!r) continue;
    const uid = String(r[uidCol] || '').trim();
    if (!/^3\d{5}$/.test(uid)) continue;
    const rawCompany = String(r[uidCol + 1] || '').trim();
    const rawContact = String(r[uidCol + 2] || '').trim();
    const rawPhone = String(r[uidCol + 3] || '').trim();
    const empScale = String(r[uidCol + 4] || '').trim();
    const industryNote = String(r[uidCol + 5] || '').trim();
    const areaNote = String(r[uidCol + 6] || '').trim();
    const sido = String(r[uidCol + 7] || '').trim();
    const sigungu = String(r[uidCol + 8] || '').trim();
    const b11Note = String(r[uidCol + 11] || '').trim();
    const d21Note = String(r[uidCol + 15] || '').trim();

    sheetBizRows.push({
      uid,
      companyName: rawCompany,
      contactName: rawContact,
      phone: rawPhone ? formatNormalizedPhone(rawPhone) : '',
      empScale,
      industryNote,
      areaNote,
      sido,
      sigungu,
      b11Note,
      d21Note
    });
  }

  const prevMap = new Map((existingQuotaDb || []).map(q => [String(q.uid || '').trim(), q]));
  const merged = [];

  for (const sRow of sheetBizRows) {
    const prev = prevMap.get(sRow.uid);
    const hasValidPhone = normalizePhoneDigits(sRow.phone || prev?.phone || '').length >= 8;
    if (!prev && !hasValidPhone) continue;

    const nextContact = sRow.contactName || prev?.contactName || prev?.ceoName || '';
    const nextPhone = sRow.phone || prev?.phone || '';
    const nextCompany = sRow.companyName || prev?.companyName || prev?.buildingName || `사업체_${sRow.uid}`;
    const contactChanged = Boolean(prev && nextContact && prev.contactName && nextContact !== prev.contactName);

    const item = {
      ...(prev || {
        energySector: 'commercial',
        selectionType: '선정',
        sampleType: '본표본',
        surveyorId: loginId,
        surveyorAccount: loginId,
        slotUrl: `${HRC_BASE_URL}/q260342/AnswerInfo2?pid=${sRow.uid}&page=1`,
        surveyUrl: `${HRC_BASE_URL}/q260342/Survey2?pid=${sRow.uid}&page=1`,
        status: '대기',
        quotaStatus: 'ready',
        progress: '0%'
      }),
      index: merged.length + 1,
      seq: merged.length + 1,
      uid: sRow.uid,
      energySector: 'commercial',
      companyName: nextCompany,
      buildingName: nextCompany,
      contactName: nextContact,
      ceoName: nextContact || prev?.ceoName || '',
      tapiCeoName: prev?.tapiCeoName || nextContact,
      phone: nextPhone
    };

    if (item.giftSigned) {
      if (contactChanged || !item.giftSignerName) item.giftSignerName = nextContact;
      if (nextPhone) item.giftSignerPhone = nextPhone;
    }

    merged.push(item);
  }

  // 기존 DB에만 있던 항목(만약 시트 외 추가분이 있다면) 보존
  const mergedUids = new Set(merged.map(m => String(m.uid)));
  for (const oldItem of (existingQuotaDb || [])) {
    const u = String(oldItem?.uid || '').trim();
    if (u && !mergedUids.has(u)) {
      merged.push({ ...oldItem, index: merged.length + 1, seq: merged.length + 1 });
    }
  }

  // data/quotas/quota_hrc_energy_biz_2025_${loginId}_*.json 및 .xlsx 저장
  let savedJsonFile = null;
  if (quotasDir && fs.existsSync(quotasDir)) {
    const matchedFiles = fs.readdirSync(quotasDir)
      .filter(f => f.startsWith(`quota_hrc_energy_biz_2025_${loginId}_`) && f.endsWith('.json'));
    const targetJsonName = matchedFiles[0] || `quota_hrc_energy_biz_2025_${loginId}_전체${merged.length}개.json`;
    savedJsonFile = targetJsonName;
    const jsonPath = path.join(quotasDir, targetJsonName);
    const readJsonPath = resolveQuotaReadPath(targetJsonName, quotasDir) || jsonPath;
    let prevJsonMeta = {};
    if (fs.existsSync(readJsonPath)) {
      try { prevJsonMeta = JSON.parse(fs.readFileSync(readJsonPath, 'utf-8')); } catch (_) {}
    }
    const nextPayload = {
      ...prevJsonMeta,
      type: 'HRC_ENERGY_COMMERCIAL',
      surveyType: 'hrc_energy',
      energySector: 'commercial',
      loginId: String(loginId),
      totalCount: merged.length,
      selectedCount: merged.filter(x => x.selectionType === '선정').length,
      updatedAt: new Date().toISOString(),
      data: merged
    };
    writeJsonAtomicSync(jsonPath, nextPayload);

    const xlsxPath = jsonPath.replace(/\.json$/, '.xlsx');
    const excelRows = merged.map((r, idx) => ({
      '번호': r.index || idx + 1,
      '선정구분': r.selectionType || '선정',
      '표본층': r.sampleType || '본표본',
      'UID': r.uid,
      '사업체명': r.companyName || r.buildingName,
      '대표자명(리스트)': r.tapiCeoName || r.ceoName,
      '응답자명': r.contactName || r.ceoName,
      '전화번호': r.phone,
      '응답부서': r.departmentName || '관리팀',
      '업종구분': r.mainUse || '',
      '표준산업분류(A7)': r.ksic2 ? `${r.ksic2} (${r.ksicLabel || r.industry || ''})` : (r.industry || ''),
      '종사자규모(리스트)': r.empScale || '',
      '총종사자(상용)': r.totalEmp ? `${r.totalEmp}명 (${r.regularEmp || 0}명)` : '',
      '관리주체(SQ7)': r.isBuildingManager ? '1.관리주체' : '2.입주사업체',
      '이용동수': `${r.totalBuildings || 1}동(전체${r.fullUseBuildings ?? 0}동)`,
      '이용면적(㎡)': r.areaM2 || '',
      '취사/도시가스': r.useCooking
        ? `취사함(${r.cookingFacilityLabel || '조리실'} · 도시가스 ${r.cookingGasDevices || 3}대)`
        : '취사안함(전기전용)',
      '대표공간(B4)': r.repSpaceName ? `${r.repSpaceName} (${r.repSpaceAvgM2 || ''}㎡ / LED ${r.ledCount || ''}개)` : '',
      '도로명주소': r.roadAddress || '',
      '상세주소': r.detailAddress || '',
      '조사원ID': r.surveyorId || loginId,
      '진행률': r.progress || '0%',
      '설문상태': r.quotaStatus || 'ready',
      '답례품서명': r.giftSigned
        ? `완료(${r.giftSignerName || r.contactName} / 신세계 5,000원)`
        : '미서명'
    }));
    const outWb = XLSX.utils.book_new();
    const outWs = XLSX.utils.json_to_sheet(excelRows);
    XLSX.utils.book_append_sheet(outWb, outWs, '상업공공사업체쿼터');
    writeBufferAtomicSync(xlsxPath, XLSX.write(outWb, { type: 'buffer', bookType: 'xlsx' }));
  }

  return { merged, sheetName: matchedSheetName, savedJsonFile };
}

/**
 * 변경된 이름·연락처 항목을 한국리서치 TAPI(AnswerInfo + 완료건 본설문 q90020_r1)에 직접 반영합니다.
 * - 미완료 건은 절대 본설문 제출(완료)을 수행하지 않고 AnswerInfo 연락처1만 안전하게 갱신합니다 (AGENTS.md 대전제 10 준수).
 */
export async function pushChangedContactsToTapi({
  loginId,
  loginPw,
  isCommercial = false,
  targets = [],
  onProgress = () => {}
}) {
  if (!Array.isArray(targets) || targets.length === 0) {
    return { syncedCount: 0, results: [] };
  }

  const infoEndpoint = isCommercial ? 'AnswerInfo2' : 'AnswerInfo4';
  const saveEndpoint = isCommercial ? './SaveInfo2' : './SaveInfo4';
  const surveyEndpoint = isCommercial ? 'Survey2' : 'Survey4';

  let browser = null;
  const results = [];

  try {
    browser = await launchChromium({ headless: true });
    const context = await browser.newContext({
      ignoreHTTPSErrors: true,
      viewport: { width: 1280, height: 900 },
      locale: 'ko-KR'
    });
    const page = await context.newPage();
    page.on('dialog', async (d) => {
      try {
        await d.accept();
      } catch (err) {
        logger.warn(`[HRC TAPI Dialog 경고] ${err.message}`);
      }
    });

    await page.goto(`${HRC_BASE_URL}/Home/Login`, { waitUntil: 'domcontentloaded', timeout: 35000 });
    await page.fill('input[type="text"]', String(loginId));
    await page.fill('input[type="password"]', String(loginPw || loginId));
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }),
      page.click('button[type="submit"], input[type="submit"]')
    ]);
    const hasProj = await page.$('a[onclick*="2026-89-0342C"]');
    if (hasProj) {
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 25000 }),
        page.click('a[onclick*="2026-89-0342C"]')
      ]);
    }

    for (const item of targets) {
      const uid = String(item.uid || '').trim();
      const targetName = String(item.contactName || item.ceoName || '').trim();
      const [p1, p2, p3] = parsePhoneParts(item.phone || '');
      if (!uid || !targetName || !p2 || !p3) continue;

      onProgress(`[TAPI 반영] UID ${uid} (${item.buildingName || item.companyName}) ➔ ${targetName} (${p1}-${p2}-${p3})`);

      // 1) AnswerInfo4 / AnswerInfo2 기본정보 연락처1 저장
      const infoUrl = `${HRC_BASE_URL}/q260342/${infoEndpoint}?pid=${uid}&page=1`;
      await page.goto(infoUrl, { waitUntil: 'domcontentloaded', timeout: 25000 });
      await page.waitForSelector('#contact1Name', { timeout: 15000 });

      const saveRes = await page.evaluate(async ({ sName, tel1, tel2, tel3, postUrl }) => {
        const nameEl = document.querySelector('#contact1Name');
        const preEl = document.querySelector('#contact1TelPrefix');
        const midEl = document.querySelector('#contact1Tel2');
        const lastEl = document.querySelector('#contact1Tel3');
        if (nameEl) {
          nameEl.value = sName;
          nameEl.dispatchEvent(new Event('input', { bubbles: true }));
          nameEl.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (preEl) {
          preEl.value = tel1;
          if (typeof window.updateTelLayout === 'function') window.updateTelLayout(1);
          preEl.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (midEl) {
          midEl.value = tel2;
          midEl.dispatchEvent(new Event('input', { bubbles: true }));
          midEl.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (lastEl) {
          lastEl.value = tel3;
          lastEl.dispatchEvent(new Event('input', { bubbles: true }));
          lastEl.dispatchEvent(new Event('change', { bubbles: true }));
        }
        if (typeof window.buildSaveData === 'function' && typeof window.$ !== 'undefined') {
          const payload = window.buildSaveData();
          return await new Promise(resolve => {
            window.$.post(postUrl, payload, (res) => resolve(String(res))).fail((xhr, st, err) => resolve(`FAIL:${st}:${err}`));
          });
        }
        return 'NO_JQUERY';
      }, { sName: targetName, tel1: p1, tel2: p2, tel3: p3, postUrl: saveEndpoint });

      // 2) 이미 100% 완료된 슬롯에 한해 본설문 마지막 응답자 페이지(q90020_r1) 성명·전화번호도 동기화
      let rpsSynced = false;
      const isAlreadyCompleted = item.quotaStatus === 'completed' || item.status === '완료' || item.progress === '100%';
      if (isAlreadyCompleted) {
        try {
          const eqUrl = `${HRC_BASE_URL}/q260342/${surveyEndpoint}?pid=${uid}&page=1&eq=q90020_r1`;
          await page.goto(eqUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
          await page.waitForURL(u => u.toString().includes('rpssurvey.hrcglobal.com'), { timeout: 25000 });
          await waitForRpsReady(page);

          for (let step = 0; step < 6; step++) {
            const state = await page.evaluate(() => {
              const qv = document.querySelector('#QuestionView');
              const cv = document.querySelector('#CurrentVariable')?.value || '';
              const txt = (qv?.innerText || document.body?.innerText || '').replace(/\s+/g, ' ').trim();
              const isDone = txt.includes('조사완료') && txt.includes('정상적으로 완료');
              return { cv, isDone };
            });
            if (state.isDone) {
              rpsSynced = true;
              break;
            }
            if (String(state.cv).startsWith('q90020_r')) {
              await page.evaluate(({ cv, sName, tel1, tel2, tel3 }) => {
                const setVal = (el, val) => {
                  if (!el) return;
                  el.removeAttribute('readonly');
                  el.disabled = false;
                  el.value = val;
                  el.dispatchEvent(new Event('input', { bubbles: true }));
                  el.dispatchEvent(new Event('change', { bubbles: true }));
                  el.dispatchEvent(new Event('blur', { bubbles: true }));
                };
                setVal(document.querySelector(`#OpenList_${cv}_op3_, input[variable="${cv}_op3"]`), sName);
                setVal(document.querySelector(`#${cv}_op4, select[variable="${cv}_op4"], input[variable="${cv}_op4"]`), tel1);
                setVal(document.querySelector(`#${cv}_op5, input[variable="${cv}_op5"]`), tel2);
                setVal(document.querySelector(`#${cv}_op6, input[variable="${cv}_op6"]`), tel3);
              }, { cv: state.cv, sName: targetName, tel1: p1, tel2: p2, tel3: p3 });
              rpsSynced = true;
            }
            await page.evaluate(() => window.GoNext(false, false));
            await page.waitForTimeout(350);
            await waitForRpsReady(page);
            const alertMsg = await page.evaluate(() => document.querySelector('#AlertMessage')?.value || '').catch(err => {
              logger.warn(`[HRC RPS Alert 조회 경고] ${err.message}`);
              return '';
            });
            if (alertMsg) {
              await page.evaluate(() => window.GoNext(false, true));
              await page.waitForTimeout(350);
              await waitForRpsReady(page);
            }
          }
        } catch (rpsErr) {
          logger.warn(`[HRC 시트동기화 RPS q90020_r1 반영 경고] UID=${uid}: ${rpsErr.message}`);
        }
      }

      results.push({
        uid,
        name: targetName,
        phone: `${p1}-${p2}-${p3}`,
        answerInfoSaved: saveRes === '저장',
        rpsSynced
      });
    }

    return { syncedCount: results.length, results };
  } finally {
    if (browser) {
      await browser.close().catch(err => logger.warn(`[HRC TAPI 브라우저 종료 경고] ${err.message}`));
    }
  }
}

/**
 * 전체 에너지총조사 캠페인(건물 + 사업체) 대상 전화번호 중복 현황을 검사합니다.
 */
export function findHrcCrossCampaignDuplicatePhones({ targetCampaignId, allCampaigns = [] }) {
  const hrcCamps = allCampaigns.filter(c => c && c.surveyType === 'hrc_energy');
  const phoneBuckets = new Map();

  for (const camp of hrcCamps) {
    const isComm = camp.energySector === 'commercial' || String(camp.id || '').includes('_biz_');
    const sectorLabel = isComm ? '사업체' : '건물';
    for (const row of (camp.quotaDatabase || [])) {
      const digits = normalizePhoneDigits(row?.phone);
      if (digits.length < 8) continue;
      // 미완료 대체후보끼리의 단순 보유분은 제외하고, 선정 표본이거나 이미 완료/진행된 건 중심으로 중복 탐지
      const isActiveRow =
        row.selectionType === '선정' ||
        row.quotaStatus === 'completed' ||
        row.status === '완료' ||
        (row.progress && row.progress !== '0%');
      if (!isActiveRow) continue;

      if (!phoneBuckets.has(digits)) phoneBuckets.set(digits, []);
      phoneBuckets.get(digits).push({
        campaignId: camp.id,
        loginId: camp.loginId || row.surveyorId || '',
        surveyorName: camp.surveyorName || row.surveyorName || '',
        sectorLabel,
        uid: String(row.uid || ''),
        name: row.buildingName || row.companyName || '',
        contactName: row.contactName || row.ceoName || '',
        phone: row.phone || '',
        status: row.quotaStatus === 'completed' || row.status === '완료' ? '완료' : '대기'
      });
    }
  }

  const duplicates = [];
  for (const [digits, list] of phoneBuckets.entries()) {
    if (list.length <= 1) continue;
    // 서로 다른 UID 간 중복이면서 현재 캠페인이 포함된 건만 추출
    const uniqueUids = new Set(list.map(x => x.uid));
    if (uniqueUids.size <= 1) continue;
    if (targetCampaignId && !list.some(x => x.campaignId === targetCampaignId)) continue;
    duplicates.push({
      phone: list[0].phone || digits,
      items: list
    });
  }
  return duplicates;
}

/**
 * 구글 스프레드시트의 최신 데이터를 읽어 해당 캠페인의 DB·쿼터파일·TAPI를 원클릭 동기화합니다.
 */
export async function syncHrcEnergyCampaignFromGoogleSheet({
  campaign,
  allCampaigns = [],
  quotasDir,
  pushToTapi = true,
  onProgress = () => {}
}) {
  if (!campaign) throw new Error('대상 캠페인 정보가 없습니다.');
  const loginId = String(campaign.loginId || '700275').trim();
  const loginPw = String(campaign.loginPw || loginId).trim();
  const isCommercial =
    campaign.energySector === 'commercial' ||
    String(campaign.id || '').includes('_biz_') ||
    (Array.isArray(campaign.quotaDatabase) && campaign.quotaDatabase.length > 0 &&
      campaign.quotaDatabase.every(q => q.energySector === 'commercial' || /^3\d{5}$/.test(String(q.uid || ''))));

  // 변경 전 스냅샷 (UID별 이름·연락처·건물명)
  const beforeMap = new Map();
  for (const row of (campaign.quotaDatabase || [])) {
    const uid = String(row?.uid || '').trim();
    if (!uid) continue;
    beforeMap.set(uid, {
      contactName: String(row.contactName || row.ceoName || '').trim(),
      phoneDigits: normalizePhoneDigits(row.phone),
      phone: String(row.phone || '').trim(),
      buildingName: String(row.buildingName || row.companyName || '').trim(),
      quotaStatus: row.quotaStatus,
      status: row.status,
      progress: row.progress
    });
  }

  let tmpXlsxPath = null;
  try {
    const isSheet2Campaign = Boolean(
      campaign.googleSheetId === HRC_SHEET2_ID ||
      String(campaign.googleSheetUrl || '').includes(HRC_SHEET2_ID) ||
      SHEET2_CAMPAIGN_SPECS.some(s => s.campaignId === campaign.id)
    );

    let nextQuotaDb = [];
    let nextQuotaSourceFile = campaign.quotaSourceFile || '';

    if (isSheet2Campaign) {
      onProgress(`[구글시트2 동기화] 시트2(${HRC_SHEET2_ID}) 최신 데이터 다운로드 중... (캠페인: ${campaign.id})`);
      tmpXlsxPath = path.join(os.tmpdir(), `hrc_energy_sheet2_${Date.now()}_${Math.random().toString(36).slice(2, 7)}.xlsx`);
      await downloadHrcSheet2Xlsx(tmpXlsxPath);

      const summaryList = await importHrcSheet2Quotas(tmpXlsxPath, {
        quotasDir,
        targetCampaignId: campaign.id,
        syncTapiStatus: true,
        refreshAnswerInfo: false
      });
      const summary = summaryList[0];
      if (!summary || !summary.jsonFile) {
        throw new Error(`시트2에서 캠페인(${campaign.id}) 데이터를 파싱하지 못했습니다.`);
      }
      nextQuotaSourceFile = summary.jsonFile;
      const resolvedSheet2JsonPath = resolveQuotaReadPath(summary.jsonFile, quotasDir) || path.join(quotasDir, summary.jsonFile);
      const importedJson = JSON.parse(fs.readFileSync(resolvedSheet2JsonPath, 'utf-8'));
      const importedItems = importedJson.data || importedJson.items || [];
      const runtimeMap = new Map((campaign.quotaDatabase || []).map(q => [String(q.uid || '').trim(), q]));
      nextQuotaDb = importedItems.map((it, idx) => {
        const rt = { ...(runtimeMap.get(String(it.uid || '').trim()) || {}) };
        delete rt.phoneDuplicateWarning;
        const isDone =
          it.quotaStatus === 'completed' ||
          rt.quotaStatus === 'completed' ||
          it.status === '완료' ||
          rt.status === '완료';
        const formattedPhone = it.phone ? formatNormalizedPhone(it.phone) : (rt.phone || '');
        return {
          ...rt,
          ...it,
          index: idx + 1,
          seq: it.seq || idx + 1,
          phone: formattedPhone,
          status: isDone ? '완료' : (it.status || '대기'),
          quotaStatus: isDone ? 'completed' : (it.quotaStatus || 'ready'),
          progress: isDone ? '100%' : (it.progress || rt.progress || '0%'),
          capturedSteps: Array.isArray(rt.capturedSteps) && rt.capturedSteps.length > 0 ? rt.capturedSteps : (it.capturedSteps || []),
          giftSigned: Boolean(it.giftSigned || rt.giftSigned),
          giftSignerPhone: (it.giftSigned || rt.giftSigned) && formattedPhone ? formattedPhone : (it.giftSignerPhone || rt.giftSignerPhone || ''),
          giftStyleLabel: it.giftStyleLabel || rt.giftStyleLabel || ''
        };
      });
    } else {
      onProgress(`[구글시트 동기화] 마스터 시트 최신 데이터 다운로드 중... (조사원: ${loginId})`);
      tmpXlsxPath = await downloadHrcMasterGoogleSheetXlsx();

      if (isCommercial) {
        const wb = XLSX.read(fs.readFileSync(tmpXlsxPath), { type: 'buffer' });
        const bizMerged = mergeCommercialSheetRows({
          wb,
          loginId,
          existingQuotaDb: campaign.quotaDatabase || [],
          quotasDir
        });
        nextQuotaDb = bizMerged.merged;
        if (bizMerged.savedJsonFile) nextQuotaSourceFile = bizMerged.savedJsonFile;
      } else {
        const metaExists = ACCOUNT_SHEETS.some(m => m.accountId === loginId);
        if (!metaExists) {
          throw new Error(`구글 시트 매핑 테이블에 조사원 계정(${loginId})이 등록되어 있지 않습니다.`);
        }
        const summaryList = await importHrcEnergyQuotas(tmpXlsxPath, {
          targetAccountIds: loginId,
          syncTapiStatus: true
        });
        const summary = summaryList[0];
        if (!summary || !summary.jsonFile) {
          throw new Error(`조사원 ${loginId} 시트 데이터를 파싱하지 못했습니다.`);
        }
        nextQuotaSourceFile = summary.jsonFile;
        const resolvedMasterJsonPath = resolveQuotaReadPath(summary.jsonFile, quotasDir) || path.join(quotasDir, summary.jsonFile);
        const importedJson = JSON.parse(fs.readFileSync(resolvedMasterJsonPath, 'utf-8'));
        const importedItems = importedJson.data || importedJson.items || [];

        // 캠페인 메모리에 있던 런타임 완료/스크린샷/서명 상세 필드 보존 병합 및 전화번호 하이픈 정규화
        const runtimeMap = new Map((campaign.quotaDatabase || []).map(q => [String(q.uid || '').trim(), q]));
        nextQuotaDb = importedItems.map((it, idx) => {
          const rt = runtimeMap.get(String(it.uid || '').trim()) || {};
          const isDone =
            it.quotaStatus === 'completed' ||
            rt.quotaStatus === 'completed' ||
            it.status === '완료' ||
            rt.status === '완료';
          const formattedPhone = it.phone ? formatNormalizedPhone(it.phone) : (rt.phone || '');
          return {
            ...rt,
            ...it,
            index: idx + 1,
            seq: it.seq || idx + 1,
            phone: formattedPhone,
            status: isDone ? '완료' : (it.status || rt.status || '대기'),
            quotaStatus: isDone ? 'completed' : (it.quotaStatus || rt.quotaStatus || 'ready'),
            progress: isDone ? '100%' : (it.progress || rt.progress || '0%'),
            capturedSteps: Array.isArray(rt.capturedSteps) && rt.capturedSteps.length > 0 ? rt.capturedSteps : (it.capturedSteps || []),
            giftSigned: Boolean(it.giftSigned || rt.giftSigned),
            giftSignerPhone: (it.giftSigned || rt.giftSigned) && formattedPhone ? formattedPhone : (it.giftSignerPhone || rt.giftSignerPhone || ''),
            giftStyleLabel: it.giftStyleLabel || rt.giftStyleLabel || ''
          };
        });
      }
    }

    // [Zero-Duplicate Phone Gate] 실시간 런타임 타 캠페인(allCampaigns) 및 동일 캠페인 내 중복 전화번호 미실행 행 전수 격리
    if (Array.isArray(nextQuotaDb) && nextQuotaDb.length > 0) {
      const runtimeCrossOwners = new Map();
      const ownUidSet = new Set(nextQuotaDb.map(it => String(it?.uid || '').trim()));
      for (const otherCamp of (allCampaigns || [])) {
        if (!otherCamp || otherCamp.surveyType !== 'hrc_energy' || otherCamp.id === campaign.id) continue;
        for (const row of (otherCamp.quotaDatabase || [])) {
          const rUid = String(row?.uid || '').trim();
          if (!rUid || ownUidSet.has(rUid)) continue;
          const digits = normalizePhoneDigits(row?.phone);
          if (digits.length < 8) continue;
          const isRowActive =
            row.quotaStatus !== 'excluded' && (
              row.selectionType === '선정' ||
              row.quotaStatus === 'completed' ||
              row.status === '완료' ||
              (row.progress && row.progress !== '0%')
            );
          if (!isRowActive) continue;
          if (!runtimeCrossOwners.has(digits)) {
            const oAcc = otherCamp.loginId || row.surveyorId || '';
            const oName = otherCamp.surveyorName || row.surveyorName || '';
            const eName = row.buildingName || row.companyName || rUid;
            runtimeCrossOwners.set(digits, `${oAcc}${oName ? `(${oName})` : ''} [${rUid}] ${eName}`);
          }
        }
      }

      const internalWinner = new Map();
      for (const it of nextQuotaDb) {
        const digits = normalizePhoneDigits(it.phone);
        if (digits.length < 8) continue;
        const isDone = it.quotaStatus === 'completed' || it.status === '완료';
        const cur = internalWinner.get(digits);
        if (!cur || (!cur.isDone && isDone)) {
          internalWinner.set(digits, { seq: it.seq, name: it.buildingName || it.companyName, isDone });
        }
      }

      for (const it of nextQuotaDb) {
        const isDone = it.quotaStatus === 'completed' || it.status === '완료';
        if (isDone) continue;
        const digits = normalizePhoneDigits(it.phone);
        if (digits.length < 8) continue;
        const crossOwner = runtimeCrossOwners.get(digits);
        const intWin = internalWinner.get(digits);
        const isIntDup = intWin && intWin.seq !== it.seq;
        if (crossOwner || isIntDup) {
          it.quotaStatus = 'excluded';
          it.status = '번호중복 제외(확인필요)';
          it.phoneDuplicateWarning = it.phoneDuplicateWarning || (
            crossOwner
              ? `기존 조사 중복: ${crossOwner}`
              : `동일 탭 #${intWin.seq}(${intWin.name}) 중복`
          );
        }
      }
    }

    // 변경 감지 (이름/전화번호 변경 건 및 신규 추가 건)
    const changedContactItems = [];
    const changeDetails = [];
    let addedCount = 0;
    let buildingRenamedCount = 0;

    for (const item of nextQuotaDb) {
      const uid = String(item.uid || '').trim();
      const prev = beforeMap.get(uid);
      if (!prev) {
        addedCount++;
        changedContactItems.push(item);
        changeDetails.push(`신규추가 [${uid}] ${item.buildingName || item.companyName} (${item.contactName} / ${item.phone})`);
        continue;
      }
      const curName = String(item.contactName || item.ceoName || '').trim();
      const curDigits = normalizePhoneDigits(item.phone);
      const nameChanged = Boolean(curName && curName !== prev.contactName);
      const phoneChanged = Boolean(curDigits && curDigits !== prev.phoneDigits);
      const bldgChanged = Boolean(item.buildingName && item.buildingName !== prev.buildingName);

      if (bldgChanged && !nameChanged && !phoneChanged) {
        buildingRenamedCount++;
        changeDetails.push(`건물명변경 [${uid}] ${prev.buildingName || '(공란)'}→${item.buildingName}`);
      }
      if ((bldgChanged || nameChanged || phoneChanged) && (item.quotaStatus === 'error' || item.status === '오류' || item.error)) {
        item.quotaStatus = 'ready';
        item.status = (item.progress && item.progress !== '0%') ? '진행중' : '대기';
        delete item.error;
        delete item.substitutedByUid;
      }
      if (nameChanged || phoneChanged) {
        changedContactItems.push(item);
        const diffParts = [];
        if (nameChanged) diffParts.push(`이름: ${prev.contactName || '(공란)'}→${curName}`);
        if (phoneChanged) diffParts.push(`연락처: ${prev.phone || '(공란)'}→${item.phone}`);
        changeDetails.push(`[${uid}] ${item.buildingName || item.companyName} (${diffParts.join(', ')})`);
      }
    }

    // 변경된 연락처·이름이 있으면 TAPI에도 반영 (에너지총조사.com 참여번호 직결 캠페인 또는 비숫자 loginId는 TAPI 호출 생략)
    let tapiSyncResult = { syncedCount: 0, results: [] };
    const isTapiEligible = /^\d{6}$/.test(loginId) && changedContactItems.some(it => !it.participationCode);
    if (pushToTapi && changedContactItems.length > 0 && isTapiEligible) {
      try {
        tapiSyncResult = await pushChangedContactsToTapi({
          loginId,
          loginPw,
          isCommercial,
          targets: changedContactItems.filter(it => !it.participationCode),
          onProgress
        });
      } catch (tapiErr) {
        logger.warn(`[HRC 구글시트 동기화] TAPI 서버 미응답(에너지총조사.com 참여번호 모드 전환)으로 TAPI 직접 반영은 건너뛰고 DB 동기화를 완료합니다: ${tapiErr.message}`);
      }
    }

    return {
      loginId,
      isCommercial,
      quotaDatabase: nextQuotaDb,
      quotaSourceFile: nextQuotaSourceFile,
      totalCount: nextQuotaDb.length,
      updatedContactCount: changedContactItems.length - addedCount,
      addedCount,
      buildingRenamedCount,
      tapiSyncedCount: tapiSyncResult.syncedCount,
      tapiResults: tapiSyncResult.results,
      changeDetails
    };
  } finally {
    if (tmpXlsxPath && fs.existsSync(tmpXlsxPath)) {
      try { fs.unlinkSync(tmpXlsxPath); } catch (_) {}
    }
  }
}
