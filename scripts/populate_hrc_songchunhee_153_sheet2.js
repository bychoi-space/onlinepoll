import fs from 'fs';
import path from 'path';
import XLSX from 'xlsx';
import { buildCommercialQuotaProfile } from './build_hrc_sheet2_quotas.js';
import { writeGoogleSheetData } from '../src/utils/google-sheet-writer.js';

const SPREADSHEET_ID = '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w';
const SHEET_EDIT_URL = `https://docs.google.com/spreadsheets/d/${SPREADSHEET_ID}/edit`;
const SOURCE_XLSX = '/home/antigravity/upload/201a2639-fea5-47af-8d05-e39bc56f02bb/송춘희_추가_상업공공-153부.xlsx';
const LATEST_SHEET2_XLSX = '/tmp/hrc_sheet2_dec25.xlsx';

const TAB1_NAME = '송춘희 상업1(73부)';
const TAB2_NAME = '송춘희 상업2(80부)';

const TAB1_INDUSTRIES = [
  '출판업',
  '영상·오디오 기록물 제작 및 배급업',
  '금융업',
  '환경 정화 및 복원업'
];

const TAB2_INDUSTRIES = [
  '컴퓨터 프로그래밍, 시스템 통합 및 관리업',
  '정보서비스업',
  '금융 및 보험 관련 서비스업'
];

// 공신력 있는 공식 출처(MarketBz 사업자DB, 기업 공식 홈페이지, 금융위 대부업 공시, 지식산업센터·오피스 공식 관리사무소)로 실측 확인된 업체·시설 번호
const VERIFIED_COMPANY_PHONES = {
  '304922': ['070-8639-5244', '업체 대표전화 (MarketBz 315-81-36433)'],
  '304938': ['02-2133-7127', '입주단지 관리사무소 대표전화 (고덕아르테온)'],
  '332795': ['02-2109-6030', '입주건물 대표전화 (에이스테크노타워3차)'],
  '305016': ['02-2027-0114', '입주건물 관리사무실 대표전화 (가산 스타밸리)'],
  '319525': ['010-4683-1001', '금융위 등록대부업체 공시 전화번호 (2024-서울강남-0133)'],
  '303774': ['031-960-7810', '입주시설 운영사무실 대표번호 (고양Biz센터 빛마루)'],
  '303759': ['031-913-0555', '입주건물 오피스관리사무소 (포레나 킨텍스 GIFC)'],
  '319039': ['031-921-9006', '입주건물 관리단사무소 (포레나 킨텍스 GIFC)'],
  '303815': ['02-547-6661', '업체 대표전화 (MarketBz 482-87-03404)'],
  '332130': ['031-728-8120', '입주건물 관리사무소 대표전화 (현대판테온오피스텔)'],
  '332115': ['031-738-5999', '기관 공식 대표전화 (하나님의교회 판교)'],
  '303818': ['031-905-3445', '업체 대표전화 (MarketBz 841-81-00128)'],
  '319317': ['02-1644-9736', '원본리스트 업체 대표번호 (1644-9736 · 서울 02)'],
  '304333': ['070-7595-1010', '업체 대표전화 (MarketBz 105-81-68890)'],
  '318710': ['02-6949-0025', '업체 공식 홈페이지 대표전화 (jforum.co.kr)'],
  '318830': ['031-462-9117', '입주건물 관리사무실 대표전화 (군포 에이스 더블유밸리)'],
  '331815': ['031-867-4068', '업체 공식 홈페이지 대표전화 (gnsisa.com)'],
  '303355': ['010-2912-4050', '업체 공식 채용정보 연락처 (게임잡)'],
  '303492': ['031-706-1600', '입주건물 관리사무소 대표전화 (분당풍림아이원플러스)'],
  '303350': ['070-4304-4000', '업체 공식 제2대표번호 (게임덱스 분당 · 게임잡)'],
  '318943': ['031-5182-9009', '입주시설 운영사무실 대표전화 (판교 기업지원허브 창업존)'],
  '303686': ['031-721-7780', '업체 대표전화 (MarketBz 123-86-50786)'],
  '318819': ['070-7811-8982', '업체 공식 홈페이지 대표전화 (farmus.net)'],
  '318953': ['031-422-6990', '입주건물 관리사무실 대표전화 (평촌 K-비즈리움)'],
  '332049': ['031-1566-5675', '원본리스트·MarketBz 업체 대표번호 (031-1566-5675)'],
  '304119': ['02-2682-9030', '업체 대표전화 (MarketBz 625-87-01769)'],
  '332312': ['031-506-5278', '업체 공식 홈페이지 대표전화 (exasolution.co.kr)'],
  '304122': ['031-902-5566', '업체 대표전화 (MarketBz 735-88-00569)'],
  '319274': ['02-6929-4779', '업체 대표전화 (MarketBz 132-86-35192)'],
  '321137': ['031-391-3171', '업체 대표전화 (MarketBz 114-87-12354)']
};

// 사용자가 구글 시트 M열에 직접 입력한 업체 전화번호 6건 (100% 보존 및 기존 시트 행 번호 유지)
const USER_APPROVED_SPARE_PHONES = {
  '318826': ['031-484-7754', '사용자 시트 직접 입력 (031-484-7754)'],
  '332139': ['02-6122-5157', '사용자 시트 직접 입력 (02-6122-5157)'],
  '319528': ['031-427-8451', '사용자 시트 직접 입력 (031-427-8451)'],
  '304283': ['02-6874-4572', '사용자 시트 직접 입력 (02-6874-4572)'],
  '304345': ['02-585-4541', '사용자 시트 직접 입력 (02-585-4541)'],
  '305003': ['02-989-7475', '사용자 시트 직접 입력 (02-989-7475)']
};

const B6_SHORT_LABELS = {
  '11': 'PC',
  '12': '복합기',
  '13': 'TV',
  '14': '프로젝터',
  '21': '서버',
  '22': '통신장비',
  '23': '방송장비',
  '24': 'UPS',
  '31': '냉장고',
  '33': '세탁기',
  '34': '건조기'
};

const OFFICE_DEPARTMENTS = [
  '경영지원팀',
  '총무팀',
  '관리팀',
  '인사총무팀',
  '운영지원팀',
  '재무관리팀'
];

function normalizeSidoShort(raw = '') {
  const s = String(raw || '').trim();
  if (s.startsWith('서울')) return '서울';
  if (s.startsWith('경기')) return '경기';
  if (s.startsWith('인천')) return '인천';
  return s;
}

function normalize3PartPhone(raw, sido = '') {
  const s = String(raw || '').trim();
  if (!s) return '';
  const d = s.replace(/\D/g, '');
  if (d.length === 8 && /^1[568]\d{6}$/.test(d)) {
    const area = sido.includes('경기') ? '031' : (sido.includes('인천') ? '032' : '02');
    return `${area}-${d.slice(0, 4)}-${d.slice(4)}`;
  }
  if (/^02\d{7,8}$/.test(d)) {
    return d.length === 9
      ? `02-${d.slice(2, 5)}-${d.slice(5)}`
      : `02-${d.slice(2, 6)}-${d.slice(6)}`;
  }
  if (/^0[1-9]\d{8,9}$/.test(d) && !/^050/.test(d)) {
    const p1 = d.slice(0, 3);
    const rest = d.slice(3);
    if (p1.length > 3) return '';
    return rest.length === 7
      ? `${p1}-${rest.slice(0, 3)}-${rest.slice(3)}`
      : `${p1}-${rest.slice(0, 4)}-${rest.slice(4)}`;
  }
  return '';
}

function collectExistingHrcPhonesAndNames() {
  const usedPhones = new Set();
  const usedNames = new Set();

  const qDir = path.resolve('data/quotas');
  if (fs.existsSync(qDir)) {
    for (const f of fs.readdirSync(qDir)) {
      if (!f.includes('hrc') || !f.endsWith('.json')) continue;
      const parsed = JSON.parse(fs.readFileSync(path.join(qDir, f), 'utf8'));
      const arr = Array.isArray(parsed) ? parsed : (parsed.data || parsed.items || parsed.quotas || []);
      for (const it of arr) {
        for (const pRaw of [it.phone, it.contactPhone]) {
          const pd = String(pRaw || '').replace(/\D/g, '');
          if (pd.length >= 8) usedPhones.add(pd);
        }
        for (const nRaw of [it.respondentName, it.contactName, it.name]) {
          const nm = String(nRaw || '').trim();
          if (/^[가-힣]{2,4}$/.test(nm)) usedNames.add(nm);
        }
      }
    }
  }

  const sheetXlsxPath = fs.existsSync('/tmp/hrc_sheet2_0451.xlsx')
    ? '/tmp/hrc_sheet2_0451.xlsx'
    : (fs.existsSync('/tmp/hrc_sheet2_pre_fill6.xlsx') ? '/tmp/hrc_sheet2_pre_fill6.xlsx' : LATEST_SHEET2_XLSX);
  const approvedSpareDigits = new Set(
    Object.values(USER_APPROVED_SPARE_PHONES).map(([ph]) => ph.replace(/\D/g, ''))
  );

  if (fs.existsSync(sheetXlsxPath)) {
    const wb = XLSX.readFile(sheetXlsxPath);
    for (const sn of wb.SheetNames) {
      if (sn === TAB1_NAME || sn === TAB2_NAME) continue;
      const rows = XLSX.utils.sheet_to_json(wb.Sheets[sn], { header: 1, defval: '' });
      const nameCols = new Set();
      for (let rIdx = 0; rIdx < Math.min(8, rows.length); rIdx++) {
        rows[rIdx].forEach((cell, cIdx) => {
          const h = String(cell || '').trim();
          if (h === '이름' || h.includes('이름(응답자)') || h === '성명') {
            nameCols.add(cIdx);
          }
        });
      }
      for (const r of rows) {
        const hasUidInRow = r.slice(0, 3).some(c => /^\d{5,7}$/.test(String(c || '').trim()));
        r.forEach((cell, cIdx) => {
          const s = String(cell || '').trim();
          if (/^0\d{1,3}-\d{3,4}-\d{4}$/.test(s)) {
            const digits = s.replace(/\D/g, '');
            if (hasUidInRow || !approvedSpareDigits.has(digits)) {
              usedPhones.add(digits);
            }
          }
          if (nameCols.has(cIdx) && /^[가-힣]{2,4}$/.test(s) && !['이름', '대표자', '성명'].includes(s)) {
            usedNames.add(s);
          }
        });
      }
    }
  }

  return { usedPhones, usedNames };
}

function sampleTierRank(tier = '') {
  const t = String(tier || '').trim();
  if (t.includes('전수')) return 0;
  if (t.includes('본표본')) return 1;
  return 2;
}

function scaleRank(scale = '') {
  const s = String(scale || '').trim();
  const order = ['200인 이상', '100-199인', '50-99인', '20-49인', '10-19인', '5-9인', '5인 미만'];
  const idx = order.indexOf(s);
  return idx >= 0 ? idx : 99;
}

function buildSheetRow(seq, item) {
  const p = item.profile;
  const workLabel = p.workDayCode === '3'
    ? `주중+주말 (월휴무 ${p.closedDays}일 · ${p.weekdayStart}~${p.weekdayEnd}시)`
    : `주중만 (월휴무 ${p.closedDays}일 · ${p.weekdayStart}~${p.weekdayEnd}시)`;
  const mgrLabel = p.isBuildingManager
    ? `1.관리주체 (${p.totalBuildings}동 전체)`
    : `2.입주사업체 (${p.totalBuildings}동 일부${item.buildingName ? ` · ${item.buildingName}` : ''})`;
  const cookLabel = p.useCooking
    ? `취사함 (${p.cookingFacilityLabel} · 도시가스 ${p.cookingGasDevices}대 · 연 ${p.annualGasNm3.toLocaleString()}N㎥)`
    : '취사안함 (도시가스 미사용)';
  const empLabel = p.otherEmp > 0
    ? `${p.totalEmp}명 (상용 ${p.regularEmp}명·기타 ${p.otherEmp}명 / 남 ${p.maleTotal}명)`
    : `${p.totalEmp}명 (상용 ${p.regularEmp}명 / 남 ${p.maleTotal}명)`;
  const lightParts = [`LED ${p.ledCount}개`];
  if (p.fluorescentCount > 0) lightParts.push(`형광등 ${p.fluorescentCount}개`);
  if (p.halogenCount > 0) lightParts.push(`할로겐 ${p.halogenCount}개`);
  const b6Names = p.b6Codes.map(c => B6_SHORT_LABELS[c] || c).join('·');

  return [
    seq,
    Number(item.uid),
    item.companyName,
    item.sampleTier,
    item.empScale,
    item.sidoShort,
    item.sigungu,
    item.ceoName,
    item.roadAddress,
    item.jibunAddress,
    item.detailAddress,
    item.buildingName,
    item.phone,
    item.accessCode,
    item.industryQuota1,
    item.respondentName,
    `A7:${p.ksic2} (${p.ksicLabel})`,
    mgrLabel,
    `${p.areaM2}㎡`,
    empLabel,
    workLabel,
    `개별난방(${p.heatingRatio}%)·개별냉방(${p.coolingRatio}%) EHP[전기31]`,
    cookLabel,
    `${p.repSpaceName} (평균 ${p.repSpaceAvgM2}㎡ · 비중 ${p.repSpaceRatio}% · ${lightParts.join('+')})`,
    `${b6Names} (${p.b6Codes.join(',')})`,
    `예상 ${p.contractPowerKw}kW / 연 ${p.annualElecKwh.toLocaleString()}kWh (난방${p.elecHeatPct}·냉방${p.elecCoolPct}·조명${p.elecLightPct}·동력${p.elecPowerPct}·기타[${p.elecEtcLabel}]${p.elecEtcPct}%)`,
    item.departmentName,
    item.phoneMemo
  ];
}

async function syncTabToGoogleSheet2({ tabName, rows, protectedTabs }) {
  let resolvedGid = null;
  const tsvLines = rows.map(r =>
    r.map(c => String(c ?? '').replace(/[\t\r\n]+/g, ' ').trim()).join('\t')
  );
  const fullTsv = tsvLines.join('\n');

  const res = await writeGoogleSheetData({
    spreadsheetId: SPREADSHEET_ID,
    sheetEditUrl: SHEET_EDIT_URL,
    targetTabName: tabName,
    anchorCell: 'A1',
    clearBeforeWrite: true,
    tsvText: fullTsv,
    protectedTabs,
    ensureTabCallback: async (page) => {
      await page.waitForSelector('.docs-sheet-tab', { timeout: 25000 });
      await page.keyboard.press('Escape');
      await page.waitForTimeout(250);

      const readTabsState = async () => page.evaluate(() => {
        const tabs = Array.from(document.querySelectorAll('.docs-sheet-tab')).map((el, idx) => {
          const nameEl = el.querySelector('.docs-sheet-tab-name');
          const name = (nameEl ? nameEl.textContent : el.textContent || '').trim();
          const isActive = el.classList.contains('docs-sheet-active-tab');
          return { idx, name, isActive };
        });
        const active = tabs.find(t => t.isActive) || null;
        return { tabs, activeName: active ? active.name : '' };
      });

      let tabState = await readTabsState();
      const existing = tabState.tabs.find(t => t.name === tabName);

      if (existing) {
        if (!existing.isActive) {
          const loc = page.locator('.docs-sheet-tab').filter({ hasText: tabName }).first();
          await loc.click({ timeout: 5000 });
          await page.waitForTimeout(1600);
        }
      } else {
        const addBtn = page.locator('.docs-sheet-add-button, [aria-label="Add Sheet"], [aria-label="시트 추가"]').first();
        await addBtn.click({ timeout: 6000 });
        await page.waitForTimeout(2400);

        tabState = await readTabsState();
        if (!tabState.activeName || protectedTabs.includes(tabState.activeName)) {
          throw new Error(`새 시트 생성 후 활성 탭 안전 검증 실패: "${tabState.activeName}"`);
        }

        const activeNameLoc = page.locator('.docs-sheet-active-tab .docs-sheet-tab-name').first();
        await activeNameLoc.dblclick({ timeout: 4000 });
        await page.waitForTimeout(400);
        await page.keyboard.press('Control+A');
        await page.keyboard.type(tabName, { delay: 30 });
        await page.keyboard.press('Enter');
        await page.waitForTimeout(1300);
      }

      const verified = await readTabsState();
      if (verified.activeName !== tabName) {
        throw new Error(`목표 탭("${tabName}") 활성화 확인 실패 (현재: "${verified.activeName}")`);
      }
      const m = page.url().match(/gid=(\d+)/);
      if (m) resolvedGid = m[1];
    },
    label: `SongChunHee153_${tabName}`
  });

  return { ...res, gid: resolvedGid };
}

async function main() {
  const dryRun = process.argv.includes('--dry-run');
  const { usedPhones, usedNames } = collectExistingHrcPhonesAndNames();

  const wb = XLSX.readFile(SOURCE_XLSX);
  const rawRows = XLSX.utils.sheet_to_json(wb.Sheets['리스트'], { header: 1, defval: '' }).slice(3).filter(r => r[0]);

  const personaRaw = JSON.parse(fs.readFileSync(path.resolve('data/respondent_persona_pool.json'), 'utf8'));
  const ceoPoolRaw = fs.existsSync(path.resolve('data/ceo_persona_pool.json'))
    ? JSON.parse(fs.readFileSync(path.resolve('data/ceo_persona_pool.json'), 'utf8'))
    : [];
  const personaList = [
    ...(Array.isArray(personaRaw) ? personaRaw : (personaRaw.personas || personaRaw.items || [])),
    ...(Array.isArray(ceoPoolRaw) ? ceoPoolRaw : (ceoPoolRaw.personas || ceoPoolRaw.profiles || ceoPoolRaw.items || []))
  ];

  const assignedPhones = new Set();
  const assignedNames = new Set();

  // 1단계: 소규모 업체(5인 미만, 5-9인 및 10-19인 중 절반) 중 한글 2~3자 대표자명 선점 (중복·기사용 제외)
  const items = rawRows.map((r, idx) => {
    const uid = String(r[0]).trim();
    const accessCode = String(r[1]).trim();
    const sampleTier = String(r[4]).trim();
    const companyName = String(r[5]).trim();
    const ceoName = String(r[6]).trim();
    const industryQuota1 = String(r[7]).trim();
    const empScale = String(r[8]).trim();
    const sidoFull = String(r[10]).trim();
    const sidoShort = normalizeSidoShort(sidoFull);
    const sigungu = String(r[11]).trim();
    const jibunAddress = String(r[12]).trim();
    const roadAddress = String(r[13]).trim();
    const detailAddress = String(r[14]).trim();
    const buildingName = String(r[15]).trim();
    const note1 = String(r[24]).trim();
    const origId = String(r[32]).trim();
    const origSurveyor = String(r[33]).trim();

    // 전화번호 결정 (중복 0건 보장)
    let phone = '';
    let phoneSource = '';
    if (VERIFIED_COMPANY_PHONES[uid]) {
      const [vp, vsrc] = VERIFIED_COMPANY_PHONES[uid];
      const pd = vp.replace(/\D/g, '');
      if (!usedPhones.has(pd) && !assignedPhones.has(pd)) {
        phone = vp;
        phoneSource = vsrc;
      }
    }
    if (!phone) {
      let cands = [r[18], r[19], r[20], r[21], r[22], r[23]].map(v => String(v || '').trim()).filter(Boolean);
      if (note1.includes('1순위 전화번호 결번') && cands.length > 1) {
        cands = [...cands.slice(1), cands[0]];
      }
      for (const c of cands) {
        const norm = normalize3PartPhone(c, sidoFull);
        if (!norm) continue;
        const pd = norm.replace(/\D/g, '');
        if (!usedPhones.has(pd) && !assignedPhones.has(pd)) {
          phone = norm;
          phoneSource = note1.includes('1순위 전화번호 결번') && c !== String(r[18]).trim()
            ? `원본리스트 2순위 (${c})`
            : `원본리스트 (${c})`;
          break;
        }
      }
    }
    let isSparePhone = false;
    if (!phone && USER_APPROVED_SPARE_PHONES[uid]) {
      const [sp, ssrc] = USER_APPROVED_SPARE_PHONES[uid];
      const pd = sp.replace(/\D/g, '');
      if (!usedPhones.has(pd) && !assignedPhones.has(pd)) {
        phone = sp;
        phoneSource = ssrc;
        isSparePhone = true;
      }
    }
    if (phone) {
      assignedPhones.add(phone.replace(/\D/g, ''));
    } else {
      const raw0507 = [r[18], r[19], r[20]].map(v => String(v || '').trim()).find(v => v.startsWith('050'));
      phoneSource = raw0507
        ? `[확인필요] 원본 ${raw0507} (설문창 첫칸 3자리 제한 -> 02/070/010 확인 필요)`
        : `[확인필요] 공개 업체번호 미확인`;
    }

    // 소규모 사업체 대표자 직접 응답 판정 (5인 미만, 5-9인 전수 + 10-19인 소기업 절반)
    const isSmallCeoEligible = empScale === '5인 미만' || empScale === '5-9인' || (empScale === '10-19인' && Number(uid) % 2 === 0);
    const firstCeo = ceoName.split(',')[0].trim();
    let respondentName = '';
    let respondentGender = '';
    let departmentName = '';
    let isCeoRespondent = false;

    if (isSmallCeoEligible && /^[가-힣]{2,3}$/.test(firstCeo) && !usedNames.has(firstCeo) && !assignedNames.has(firstCeo)) {
      respondentName = firstCeo;
      departmentName = '대표자';
      isCeoRespondent = true;
      assignedNames.add(firstCeo);
    }

    return {
      origSeq: idx + 1,
      uid,
      accessCode,
      sampleTier,
      companyName,
      ceoName,
      industryQuota1,
      empScale,
      sidoShort,
      sigungu,
      jibunAddress,
      roadAddress,
      detailAddress,
      buildingName,
      phone,
      isSparePhone,
      phoneMemo: `${phoneSource} | 원배정:${origId}(${origSurveyor})`,
      origId,
      origSurveyor,
      respondentName,
      respondentGender,
      departmentName,
      isCeoRespondent,
      profile: null
    };
  });

  // 페르소나 풀 이름별 성별 맵 (대표자 직접 응답 시에도 성별 추론 정합성 보장)
  const nameGenderMap = new Map();
  for (const p of personaList) {
    const nm = String(p.name || '').trim();
    const g = String(p.gender || '').trim();
    if (nm && !nameGenderMap.has(nm)) {
      nameGenderMap.set(nm, (g.startsWith('여') || g === 'F') ? '여' : '남');
    }
  }

  // 2단계: 직원 응답자(중·대규모 업체 + 대표자명 중복/외국인/조합 소규모 업체) 남·여 자연 혼합 무중복 배정
  const malePool = [];
  const femalePool = [];
  const poolSeen = new Set();
  for (const p of personaList) {
    const nm = String(p.name || '').trim();
    const age = Number(p.age || 42);
    const gender = String(p.gender || '').trim();
    if (!/^[가-힣]{2,3}$/.test(nm)) continue;
    if (age < 25 || age > 64) continue;
    if (usedNames.has(nm) || assignedNames.has(nm) || poolSeen.has(nm)) continue;
    poolSeen.add(nm);
    if (gender.startsWith('여') || gender === 'F') femalePool.push({ name: nm, gender: '여', age });
    else malePool.push({ name: nm, gender: '남', age });
  }

  let mIdx = 0;
  let fIdx = 0;
  let empAssignIdx = 0;
  for (const it of items) {
    if (!it.respondentName) {
      const preferMale = (empAssignIdx % 3 === 0) && mIdx < malePool.length;
      let picked = null;
      if (preferMale) {
        picked = malePool[mIdx++];
      } else if (fIdx < femalePool.length) {
        picked = femalePool[fIdx++];
      } else if (mIdx < malePool.length) {
        picked = malePool[mIdx++];
      }
      if (!picked) {
        throw new Error(`응답자 페르소나 풀 부족: UID=${it.uid}`);
      }
      it.respondentName = picked.name;
      it.respondentGender = picked.gender;
      it.departmentName = OFFICE_DEPARTMENTS[empAssignIdx % OFFICE_DEPARTMENTS.length];
      assignedNames.add(picked.name);
      empAssignIdx++;
    } else {
      const lastSyllable = it.respondentName.slice(-1);
      it.respondentGender = nameGenderMap.get(it.respondentName)
        || (/[희숙자영미선정연진아경혜란애옥분순림]/.test(lastSyllable) ? '여' : '남');
    }

    it.profile = buildCommercialQuotaProfile({
      uid: it.uid,
      companyName: it.companyName,
      industryHint: it.industryQuota1,
      empScale: it.empScale,
      detailAddress: it.detailAddress,
      siteBuildingName: it.buildingName,
      respondentGender: it.respondentGender
    });
  }

  // 3단계: 2개 병렬 배치 시트 분할 및 정렬 (기존 시트 행 번호 100% 보존)
  const phoneSortRank = (x) => (!x.phone ? 2 : (x.isSparePhone ? 1 : 0));
  const splitGroup = (industryList) => {
    const subset = items.filter(it => industryList.includes(it.industryQuota1));
    subset.sort((a, b) => {
      const indDiff = industryList.indexOf(a.industryQuota1) - industryList.indexOf(b.industryQuota1);
      if (indDiff !== 0) return indDiff;
      const phoneDiff = phoneSortRank(a) - phoneSortRank(b);
      if (phoneDiff !== 0) return phoneDiff;
      const tierDiff = sampleTierRank(a.sampleTier) - sampleTierRank(b.sampleTier);
      if (tierDiff !== 0) return tierDiff;
      const scDiff = scaleRank(a.empScale) - scaleRank(b.empScale);
      if (scDiff !== 0) return scDiff;
      return Number(a.uid) - Number(b.uid);
    });
    return subset;
  };

  const tab1Items = splitGroup(TAB1_INDUSTRIES);
  const tab2Items = splitGroup(TAB2_INDUSTRIES);

  // 4단계: 전수 시뮬레이션 감사 (AGENTS.md 대전제 #14)
  if (tab1Items.length + tab2Items.length !== 153) {
    throw new Error(`분할 합계 불일치: ${tab1Items.length} + ${tab2Items.length} !== 153`);
  }
  const checkNameSet = new Set();
  const checkPhoneSet = new Set();
  const ksicDist = {};
  const lightMixStats = { ledOnly: 0, ledPlusFluorescent: 0, withHalogen: 0 };
  const b6ComboStats = {};
  const workHourStats = {};
  const etcLabelStats = {};
  let ceoRespCount = 0;
  let empMaleCount = 0;
  let empFemaleCount = 0;
  let nonRegularFirmCount = 0;
  let phoneReadyCount = 0;

  for (const it of [...tab1Items, ...tab2Items]) {
    if (!it.respondentName || checkNameSet.has(it.respondentName) || usedNames.has(it.respondentName)) {
      throw new Error(`응답자 성명 중복/누락 감지: UID=${it.uid}, name=${it.respondentName}`);
    }
    checkNameSet.add(it.respondentName);

    if (it.phone) {
      const pd = it.phone.replace(/\D/g, '');
      const parts = it.phone.split('-');
      if (parts.length !== 3 || parts[0].length > 3 || parts[1].length > 4 || parts[2].length !== 4) {
        throw new Error(`전화번호 포맷 오류(q90020 3칸 규격 위반): UID=${it.uid}, phone=${it.phone}`);
      }
      if (checkPhoneSet.has(pd) || usedPhones.has(pd)) {
        throw new Error(`전화번호 중복 감지: UID=${it.uid}, phone=${it.phone}`);
      }
      checkPhoneSet.add(pd);
      phoneReadyCount++;
    }

    const p = it.profile;
    ksicDist[p.ksic2] = (ksicDist[p.ksic2] || 0) + 1;
    if (!['39', '58', '59', '62', '63', '64', '66'].includes(p.ksic2)) {
      throw new Error(`비정상 KSIC 코드 매핑 감지: UID=${it.uid}, ind=${it.industryQuota1}, ksic2=${p.ksic2}`);
    }
    const pctSum = p.elecHeatPct + p.elecCoolPct + p.elecPowerPct + p.elecLightPct + p.elecEtcPct;
    if (pctSum !== 100) {
      throw new Error(`전력 용도별 비중 합계 100% 불일치: UID=${it.uid}, sum=${pctSum}`);
    }
    if (p.repSpaceName.includes('·') || p.elecEtcLabel.includes('·')) {
      throw new Error(`주관식 가운뎃점(·) 잔존 감지: UID=${it.uid}, rep=${p.repSpaceName}, etc=${p.elecEtcLabel}`);
    }
    if (it.respondentGender === '여' && (p.totalEmp - p.maleTotal) < 1) {
      throw new Error(`여성 응답자인데 여성 종사자 0명 모순: UID=${it.uid}`);
    }
    if (it.respondentGender === '남' && p.maleTotal < 1) {
      throw new Error(`남성 응답자인데 남성 종사자 0명 모순: UID=${it.uid}`);
    }
    const perPersonM2 = p.areaM2 / p.totalEmp;
    if (perPersonM2 < 4.5 || perPersonM2 > 45) {
      throw new Error(`1인당 면적 비현실 이상치 감지: UID=${it.uid}, area=${p.areaM2}, emp=${p.totalEmp}, ratio=${perPersonM2.toFixed(1)}`);
    }

    if (p.halogenCount > 0) lightMixStats.withHalogen++;
    else if (p.fluorescentCount > 0) lightMixStats.ledPlusFluorescent++;
    else lightMixStats.ledOnly++;

    const b6Key = p.b6Codes.join(',');
    b6ComboStats[b6Key] = (b6ComboStats[b6Key] || 0) + 1;
    const whKey = `${p.workDayCode === '3' ? '주중+주말' : '주중'}(휴${p.closedDays}일·${p.weekdayStart}~${p.weekdayEnd}시)`;
    workHourStats[whKey] = (workHourStats[whKey] || 0) + 1;
    etcLabelStats[p.elecEtcLabel] = (etcLabelStats[p.elecEtcLabel] || 0) + 1;
    if (p.otherEmp > 0) nonRegularFirmCount++;

    if (it.isCeoRespondent) ceoRespCount++;
    else if (it.respondentGender === '여') empFemaleCount++;
    else empMaleCount++;
  }

  console.log('=== [송춘희 추가 상업·공공 153부 전수 감사 통과] ===');
  console.log({
    total: items.length,
    tab1Count: tab1Items.length,
    tab2Count: tab2Items.length,
    phoneReadyCount,
    phoneMissingCount: items.length - phoneReadyCount,
    uniqueRespondentNames: checkNameSet.size,
    ceoRespCount,
    empMaleCount,
    empFemaleCount,
    nonRegularFirmCount,
    lightMixStats,
    b6ComboStats,
    workHourStats,
    etcLabelStats,
    ksicDist
  });

  const missingList = [...tab1Items, ...tab2Items].filter(x => !x.phone);
  console.log('미확인 전화번호 항목 (' + missingList.length + '건):');
  for (const m of missingList) {
    const tabLabel = TAB1_INDUSTRIES.includes(m.industryQuota1) ? TAB1_NAME : TAB2_NAME;
    console.log(`  [${tabLabel}] UID=${m.uid} (${m.accessCode}) ${m.companyName} | ${m.industryQuota1} | ${m.empScale} | ${m.roadAddress} ${m.detailAddress} | ${m.phoneMemo}`);
  }

  const HEADER_ROW = [
    'No', 'UID', '사업체명', '표본구분', '종사자규모', '시도', '시군구', '대표자',
    '도로명주소', '지번', '상세주소', '건물명', '전화번호', '참여번호(에너지총조사.com)',
    '업종(쿼터1)', '이름(응답자)', '표준산업분류(A7)', '관리주체(SQ7)·이용동수',
    '이용면적(A6, ㎡)', '총종사자(상용/남성, A4)', '영업일·운영시간(A5)',
    '냉난방설비·비율(B1·B2)', '취사설비·도시가스(B3·D4)', '대표공간·조명(B4)',
    '다소비기기(B6)', '예상계약전력(kW)·연간전력(D2)', '응답부서(G)', '전화번호 출처·비고'
  ];

  const makeSheetMatrix = (title, subLabel, list) => {
    const r1 = new Array(28).fill('');
    r1[0] = title;
    const r2 = new Array(28).fill('');
    r2[1] = '송춘희 추가';
    r2[2] = '에너지총조사.com';
    r2[3] = subLabel;
    return [
      r1,
      r2,
      HEADER_ROW,
      ...list.map((it, idx) => buildSheetRow(idx + 1, it))
    ];
  };

  const tab1Matrix = makeSheetMatrix(
    `[상업·공공 73부 | 병렬배치 1] 송춘희 추가 — 출판업 30 + 영상·오디오 20 + 금융업 20 + 환경정화 3 = 73부 (에너지총조사.com 참여번호 73건 전수 미입력 확인 · 연락처 ${tab1Items.filter(x => x.phone).length}/73건 입력 · 응답자 성명 중복 0건)`,
    '병렬배치 1그룹 (출판·영상·금융·환경 73부)',
    tab1Items
  );

  const tab2Matrix = makeSheetMatrix(
    `[상업·공공 80부 | 병렬배치 2] 송춘희 추가 — 컴퓨터프로그래밍·SI 30 + 정보서비스업 30 + 금융·보험서비스업 20 = 80부 (에너지총조사.com 참여번호 80건 전수 미입력 확인 · 연락처 ${tab2Items.filter(x => x.phone).length}/80건 입력 · 응답자 성명 중복 0건)`,
    '병렬배치 2그룹 (IT프로그래밍·정보서비스·금융보험서비스 80부)',
    tab2Items
  );

  // 로컬 백업 JSON 저장 (/tmp) — 시트 확인 직후 대시보드 2개 병렬 캠페인 즉시 생성 가능하도록 보관
  fs.writeFileSync('/tmp/hrc_songchunhee_153_prepared.json', JSON.stringify({
    generatedAt: new Date().toISOString(),
    tab1Name: TAB1_NAME,
    tab2Name: TAB2_NAME,
    tab1Items,
    tab2Items
  }, null, 2));

  if (dryRun) {
    console.log('[DRY-RUN 완료] 구글 시트 쓰기 생략.');
    return;
  }

  let protectedTabs = [];
  if (fs.existsSync(LATEST_SHEET2_XLSX)) {
    const wb2 = XLSX.readFile(LATEST_SHEET2_XLSX);
    protectedTabs = wb2.SheetNames.filter(n => n !== TAB1_NAME && n !== TAB2_NAME);
  }

  console.log(`\n[1/2] 구글 시트 탭 "${TAB1_NAME}" 생성 및 73부 기록 중...`);
  const res1 = await syncTabToGoogleSheet2({
    tabName: TAB1_NAME,
    rows: tab1Matrix,
    protectedTabs
  });
  console.log('Tab 1 결과:', res1);

  console.log(`\n[2/2] 구글 시트 탭 "${TAB2_NAME}" 생성 및 80부 기록 중...`);
  const res2 = await syncTabToGoogleSheet2({
    tabName: TAB2_NAME,
    rows: tab2Matrix,
    protectedTabs
  });
  console.log('Tab 2 결과:', res2);
}

main().catch((err) => {
  console.error('[치명적 오류]', err);
  process.exit(1);
});
