/**
 * [2025년 기준 에너지총조사 - 시트2 (1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w) 쿼터 DB(JSON/XLSX) 빌더 & 라이브 동기화 파서]
 *
 * 생성 대상 9개 캠페인 쿼터:
 *   [건물 부문 Survey4 — 4개 캠페인 · 129건]
 *   1. camp_hrc_energy_700550_s2  : 최미자700550 (서울 추가 선정 6건) -> quota_hrc_energy_s2_2025_700550_최미자_전체6개_선정6개.{json,xlsx}
 *   2. camp_hrc_energy_701492_s2  : 우순경 문선영 701492 (경기 추가 선정 32건) -> quota_hrc_energy_s2_2025_701492_문선영_전체32개_선정32개.{json,xlsx}
 *   3. camp_hrc_energy_700193_s2  : 강영미-700193  (서울 노원구 추가 선정 31건) -> quota_hrc_energy_s2_2025_700193_강영미_전체31개_선정31개.{json,xlsx}
 *   4. camp_hrc_energy_700832     : 노영미 700832 (인천 남동·미추홀 등 선정 60건) -> quota_hrc_energy_2025_700832_노영미_전체60개_선정60개.{json,xlsx}
 *
 *   [상업·공공 사업체 부문 Survey2 — 5개 캠페인 · 158건]
 *   5. camp_hrc_energy_biz_701502 : 김윤아 701502 (환경 정화·복원업 3건) -> quota_hrc_energy_biz_2025_701502_김윤아_전체3개.{json,xlsx}
 *   6. camp_hrc_energy_biz_701498 : 이신애 701498 (골프장 운영업 6건) -> quota_hrc_energy_biz_2025_701498_이신애_전체6개.{json,xlsx}
 *   7. camp_hrc_energy_biz_701500 : 지달순 701500 (수도·시설관리·스포츠·수리업 117건) -> quota_hrc_energy_biz_2025_701500_지달순_전체117개.{json,xlsx}
 *   8. camp_hrc_energy_biz_700193_s2 : 강영미-700193  (서울 노원구 추가 29건) -> quota_hrc_energy_biz_s2_2025_700193_강영미_전체29개.{json,xlsx}
 *   9. camp_hrc_energy_biz_700832 : 노영미 700832 (인천 3건) -> quota_hrc_energy_biz_2025_700832_노영미_전체3개.{json,xlsx}
 */
import fs from 'fs';
import https from 'https';
import path from 'path';
import { fileURLToPath } from 'url';
import * as XLSX from 'xlsx';
import {
  computeRealisticContractPowerKw,
  hashUidUnit,
  snapToRealisticLowVoltageKw
} from '../src/utils/hrc-contract-power.js';
import { resolveHrcBuildingCeilingHeightM } from '../src/engine/hrc-energy-runner.js';
import { buildCommercialSurveyPlan } from '../src/engine/hrc-energy-biz-runner.js';
import { EXPECTED_TYPE_PRESETS } from './import_hrc_energy_quotas.js';
import { writeBufferAtomicSync, writeJsonAtomicSync } from '../src/utils/atomic-file.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '..');
const defaultQuotasDir = path.join(rootDir, 'data', 'quotas');

export const HRC_SHEET2_ID = '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w';
export const HRC_SHEET2_URL = `https://docs.google.com/spreadsheets/d/${HRC_SHEET2_ID}/edit`;
export const HRC_SHEET2_EXPORT_URL = `https://docs.google.com/spreadsheets/d/${HRC_SHEET2_ID}/export?format=xlsx`;
const CACHE_PATH = path.join('/tmp', 'hrc_sheet2_tapi_cache.json');

export const SHEET2_CAMPAIGN_SPECS = [
  {
    campaignId: 'camp_hrc_energy_700550_s2_22',
    sheetName: '최미자 700550',
    gid: '1769594871',
    accountId: '700550',
    surveyorName: '최미자',
    sector: 'building',
    mode: 'building_detail_14',
    defaultSido: '서울',
    regionDesc: '서울 (용산·동대문·종로·중구 건물 22건 · 주용도별 정렬 · 구글시트2 연동)',
    filePrefix: 'quota_hrc_energy_s2b_2025_700550_최미자',
    requirePhone: true
  },
  {
    campaignId: 'camp_hrc_energy_701495_s2',
    sheetName: '김재순 701495',
    gid: '588300218',
    accountId: '701495',
    surveyorName: '김재순',
    sector: 'building',
    mode: 'building_detail_13',
    defaultSido: '경기',
    regionDesc: '경기 북부 (의정부·남양주·구리 건물 24건 · 주용도별 정렬 · 구글시트2 연동)',
    filePrefix: 'quota_hrc_energy_s2_2025_701495_김재순',
    requirePhone: true
  },
  {
    campaignId: 'camp_hrc_energy_700550_s2',
    sheetName: '최미자700550-유희정',
    fallbackSheetName: '최미자700550',
    gid: '1518131174',
    accountId: '700550',
    surveyorName: '최미자',
    sector: 'building',
    mode: 'building_compact_11',
    defaultSido: '서울',
    regionDesc: '서울 (종로·중구·용산·동대문 최미자-유희정 추가 선정 6건)',
    filePrefix: 'quota_hrc_energy_s2_2025_700550_최미자',
    requirePhone: true
  },
  {
    campaignId: 'camp_hrc_energy_701492_s2',
    sheetName: '우순경 문선영 701492',
    gid: '142748559',
    accountId: '701492',
    surveyorName: '문선영',
    sector: 'building',
    mode: 'building_compact_13',
    defaultSido: '경기',
    regionDesc: '경기 (성남·안양·평택·고양·화성 등 2차 추가 선정 32건)',
    filePrefix: 'quota_hrc_energy_s2_2025_701492_문선영',
    requirePhone: true
  },
  {
    campaignId: 'camp_hrc_energy_700193_s2',
    sheetName: '강영미-700193 ',
    gid: '0',
    accountId: '700193',
    surveyorName: '강영미',
    sector: 'building',
    mode: 'dual_tables',
    defaultSido: '서울',
    regionDesc: '서울 노원구 (시트2 건물 2차 추가 선정 31건)',
    filePrefix: 'quota_hrc_energy_s2_2025_700193_강영미',
    requirePhone: true
  },
  {
    campaignId: 'camp_hrc_energy_700832',
    sheetName: '노영미 700832',
    gid: '1088705694',
    accountId: '700832',
    surveyorName: '노영미',
    sector: 'building',
    mode: 'dual_tables',
    defaultSido: '인천',
    regionDesc: '인천 (남동·미추홀·연수·서구 등 건물 선정 60건 · 연락처 확보분 우선 실행)',
    filePrefix: 'quota_hrc_energy_2025_700832_노영미',
    requirePhone: false
  },
  {
    campaignId: 'camp_hrc_energy_700610',
    sheetName: '700610-지연옥',
    fallbackSheetName: '700610',
    gid: '356407413',
    accountId: '700610',
    surveyorName: '지연옥',
    sector: 'building',
    mode: 'dual_tables',
    defaultSido: '서울',
    regionDesc: '서울 송파구 (건물 선정 35건 · 주용도별 정렬 · 구글시트2 연동)',
    filePrefix: 'quota_hrc_energy_2025_700610_송파',
    requirePhone: true
  },
  {
    campaignId: 'camp_hrc_energy_700199',
    sheetName: '700199',
    gid: '1159243944',
    accountId: '700199',
    surveyorName: '700199',
    sector: 'building',
    mode: 'building_detail_13',
    defaultSido: '인천',
    regionDesc: '인천 서해구 (제1종·제2종근린생활시설 선정 26건 · 연락처 확보 21건 우선 실행 · 구글시트2 연동)',
    filePrefix: 'quota_hrc_energy_2025_700199_인천서해',
    requirePhone: false
  },
  {
    campaignId: 'camp_hrc_energy_701341',
    sheetName: '701341',
    gid: '863622044',
    accountId: '701341',
    surveyorName: '박순애',
    sector: 'building',
    mode: 'building_cawi_15',
    defaultSido: '대구',
    regionDesc: '대구 달성군 22건 · 경북 고령·성주군 4건 (지정 건물 본표본 26건 · 에너지총조사.com 참여번호 직결 · 설문별 7~10분 차등 분산 페이싱)',
    filePrefix: 'quota_hrc_energy_2025_701341_박순애',
    requirePhone: true,
    minLoiSec: 425,
    maxLoiSec: 595
  },
  {
    campaignId: 'camp_hrc_energy_sheet8_bldg',
    sheetName: '시트8',
    gid: '2013420843',
    accountId: '701495',
    surveyorName: '송춘희·김재순',
    sector: 'building',
    mode: 'building_cawi_16',
    defaultSido: '서울',
    regionDesc: '서울·경기 (선정 9건[의료4·업무5] + 예비 19건[문화및집회10·방송통신9] + 추가 10건[업무10] = 총 38건 · 에너지총조사.com 참여번호 직결 · 설문별 7~10분 차등 분산 페이싱)',
    filePrefix: 'quota_hrc_energy_2025_sheet8_송춘희_김재순',
    requirePhone: false,
    minLoiSec: 425,
    maxLoiSec: 595
  },
  {
    campaignId: 'camp_hrc_energy_kangyoungmi_15',
    sheetName: '강영미 건물추가(15부)',
    gid: '2050883013',
    accountId: 'kangyoungmi_15',
    surveyorName: '강영미',
    sector: 'building',
    mode: 'building_cawi_15',
    defaultSido: '서울',
    regionDesc: '서울 8건(강서·강동·관악) · 경기 고양시 덕양구 7건 (일반 상업건물 선정 15건 · 에너지총조사.com 참여번호 직결 · 설문별 7~10분 차등 분산 페이싱)',
    filePrefix: 'quota_hrc_energy_2025_kangyoungmi_15_건물추가15부',
    requirePhone: false,
    minLoiSec: 425,
    maxLoiSec: 595
  },
  {
    campaignId: 'camp_hrc_energy_biz_701502',
    sheetName: '김윤아 701502',
    gid: '1885598085',
    accountId: '701502',
    surveyorName: '김윤아',
    sector: 'commercial',
    mode: 'commercial_only',
    defaultSido: '경기',
    regionDesc: '서울·경기 (환경 정화 및 복원업 선정 3건)',
    filePrefix: 'quota_hrc_energy_biz_2025_701502_김윤아',
    requirePhone: true
  },
  {
    campaignId: 'camp_hrc_energy_biz_701498',
    sheetName: '이신애 701498',
    gid: '2139011426',
    accountId: '701498',
    surveyorName: '이신애',
    sector: 'commercial',
    mode: 'commercial_only',
    defaultSido: '경기',
    regionDesc: '경기·인천 (골프장 운영업 선정 6건)',
    filePrefix: 'quota_hrc_energy_biz_2025_701498_이신애',
    requirePhone: true
  },
  {
    campaignId: 'camp_hrc_energy_biz_701500',
    sheetName: '지달순 701500',
    gid: '591476949',
    accountId: '701500',
    surveyorName: '지달순',
    sector: 'commercial',
    mode: 'commercial_only',
    defaultSido: '서울',
    regionDesc: '서울·경기·인천 (수도사업·사업시설관리·사업지원·스포츠오락·수리업 선정 117건)',
    filePrefix: 'quota_hrc_energy_biz_2025_701500_지달순',
    requirePhone: true
  },
  {
    campaignId: 'camp_hrc_energy_biz_700193_s2',
    sheetName: '강영미-700193 ',
    gid: '0',
    accountId: '700193',
    surveyorName: '강영미',
    sector: 'commercial',
    mode: 'dual_tables',
    defaultSido: '서울',
    regionDesc: '서울 노원구 (시트2 상업·공공 사업체 2차 추가 선정 29건)',
    filePrefix: 'quota_hrc_energy_biz_s2_2025_700193_강영미',
    requirePhone: true
  },
  {
    campaignId: 'camp_hrc_energy_biz_700832',
    sheetName: '노영미 700832',
    gid: '1088705694',
    accountId: '700832',
    surveyorName: '노영미',
    sector: 'commercial',
    mode: 'dual_tables',
    defaultSido: '인천',
    regionDesc: '인천 (상업·공공 사업체 선정 3건 · 시트2 연락처 기입 시 즉시 동기화)',
    filePrefix: 'quota_hrc_energy_biz_2025_700832_노영미',
    requirePhone: false
  },
  {
    campaignId: 'camp_hrc_energy_biz_700610',
    sheetName: '700610-지연옥',
    fallbackSheetName: '700610',
    gid: '356407413',
    accountId: '700610',
    surveyorName: '지연옥',
    sector: 'commercial',
    mode: 'dual_tables',
    defaultSido: '서울',
    regionDesc: '서울 송파구 (상업·공공 사업체 본표본 선정 15건 · 업종별 정렬 · 구글시트2 연동)',
    filePrefix: 'quota_hrc_energy_biz_2025_700610_송파',
    requirePhone: true
  },
  {
    campaignId: 'camp_hrc_energy_biz_701501_lodging',
    sheetName: '701501 숙박',
    gid: '1159243942',
    accountId: '701501',
    surveyorName: '이미숙',
    sector: 'commercial',
    mode: 'commercial_lodging',
    defaultSido: '인천',
    regionDesc: '인천 (상업·공공 숙박업 선정 7건 · 종사자규모별 구분 · 구글시트2 연동)',
    filePrefix: 'quota_hrc_energy_lodging_2025_701501_이미숙',
    requirePhone: true
  },
  {
    campaignId: 'camp_hrc_energy_biz_701500_lodging',
    sheetName: '701500 숙박',
    gid: '1159243943',
    accountId: '701500',
    surveyorName: '지달순',
    sector: 'commercial',
    mode: 'commercial_lodging',
    defaultSido: '경기',
    regionDesc: '서울·경기 (상업·공공 숙박업 선정 27건 · 종사자규모별 구분 · 구글시트2 연동)',
    filePrefix: 'quota_hrc_energy_lodging_2025_701500_지달순',
    requirePhone: true
  },
  {
    campaignId: 'camp_hrc_energy_biz_700199',
    sheetName: '700199 상업공공',
    gid: '218151667',
    accountId: '700199',
    surveyorName: '최정자',
    sector: 'commercial',
    mode: 'commercial_cawi_16',
    defaultSido: '인천',
    regionDesc: '인천 서해구 (상업·공공 선정 20건 · 본표본 10 + 예비표본 10 · 에너지총조사.com 참여번호 연동)',
    filePrefix: 'quota_hrc_energy_biz_2025_700199_인천서해',
    requirePhone: false
  },
  {
    campaignId: 'camp_hrc_energy_biz_sheet8',
    sheetName: '시트8',
    gid: '2013420843',
    accountId: 'sheet8',
    surveyorName: '시트8(추가4부)',
    sector: 'commercial',
    mode: 'commercial_cawi_16',
    defaultSido: '서울',
    regionDesc: '서울·경기·인천 (수도사업 1 · 환경 정화 및 복원업 2 · 사업시설 관리 및 조경 1 = 추가 선정 4건 · 에너지총조사.com 참여번호 직결 · 설문별 7~10분 차등 분산 페이싱)',
    filePrefix: 'quota_hrc_energy_biz_2025_sheet8_상업공공',
    requirePhone: true,
    minLoiSec: 425,
    maxLoiSec: 595
  },
  {
    campaignId: 'camp_hrc_energy_biz_songchunhee_1',
    sheetName: '송춘희 상업1(73부)',
    gid: '2002635009',
    accountId: 'songchunhee_1',
    surveyorName: '송춘희(상업1·73부)',
    sector: 'commercial',
    mode: 'commercial_cawi_16',
    defaultSido: '서울',
    regionDesc: '서울·경기 (병렬배치 1 — 출판업 30 · 영상·오디오 20 · 금융업 20 · 환경정화 3 = 선정 73건 · 에너지총조사.com 참여번호 직결 · 설문별 7~10분 차등 분산 페이싱)',
    filePrefix: 'quota_hrc_energy_biz_2025_songchunhee_1_상업73부',
    requirePhone: true,
    minLoiSec: 425,
    maxLoiSec: 595
  },
  {
    campaignId: 'camp_hrc_energy_biz_songchunhee_2',
    sheetName: '송춘희 상업2(80부)',
    gid: '1547066249',
    accountId: 'songchunhee_2',
    surveyorName: '송춘희(상업2·80부)',
    sector: 'commercial',
    mode: 'commercial_cawi_16',
    defaultSido: '서울',
    regionDesc: '서울·경기 (병렬배치 2 — 컴퓨터프로그래밍·SI 30 · 정보서비스업 30 · 금융·보험서비스업 20 = 선정 80건 · 에너지총조사.com 참여번호 직결 · 설문별 7~10분 차등 분산 페이싱)',
    filePrefix: 'quota_hrc_energy_biz_2025_songchunhee_2_상업80부',
    requirePhone: true,
    minLoiSec: 425,
    maxLoiSec: 595
  }
];

const MAIN_USE_CODE_MAP = {
  '제1종근린생활시설': '1001',
  '제2종근린생활시설': '1002',
  '문화및집회시설': '1003',
  '판매시설': '1004',
  '의료시설': '1005',
  '교육연구시설': '1006',
  '업무시설': '1007',
  '숙박시설': '1008',
  '방송통신시설': '1009'
};

const AREA_SCALE_CODE_MAP = {
  '3,000-5,000㎡': '1001',
  '5,000-10,000㎡': '1002',
  '10,000-30,000㎡': '1003',
  '30,000-50,000㎡': '1004',
  '50,000㎡ 초과': '1005'
};

const AREA_SCALE_MID_M2 = {
  '3,000-5,000㎡': 4000,
  '5,000-10,000㎡': 7500,
  '10,000-30,000㎡': 16000,
  '30,000-50,000㎡': 38000,
  '50,000㎡ 초과': 60000
};

async function httpRequest(urlStr, { method = 'GET', headers = {}, body = null, timeoutMs = 8000 } = {}) {
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(urlStr, {
        method,
        headers: {
          'User-Agent': 'Mozilla/5.0',
          ...headers
        },
        body: body || undefined,
        redirect: 'manual',
        signal: AbortSignal.timeout(Math.min(timeoutMs, 8000))
      });
      const setCookies = typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
      const plainHeaders = Object.fromEntries(res.headers.entries());
      if (setCookies.length > 0) plainHeaders['set-cookie'] = setCookies;
      const buf = Buffer.from(await res.arrayBuffer());
      return {
        status: res.status,
        headers: plainHeaders,
        buffer: buf
      };
    } catch (err) {
      if (attempt === 2) throw err;
      await new Promise((r) => setTimeout(r, 400));
    }
  }
}

export async function downloadHrcSheet2Xlsx(destPath = '/tmp/hrc_sheet2_latest.xlsx') {
  const res = await fetch(HRC_SHEET2_EXPORT_URL, {
    redirect: 'follow',
    headers: { 'User-Agent': 'Mozilla/5.0' },
    signal: AbortSignal.timeout(20000)
  });
  if (!res.ok) {
    throw new Error(`시트2 다운로드 실패: HTTP ${res.status}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length < 2000) {
    throw new Error(`시트2 다운로드 크기 비정상: ${buf.length} bytes`);
  }
  fs.writeFileSync(destPath, buf);
  return destPath;
}

async function loginTapiAccount(accountId) {
  const cookies = new Map();
  const absorb = (headers) => {
    const sc = headers['set-cookie'] || [];
    for (const raw of (Array.isArray(sc) ? sc : [sc])) {
      const kv = String(raw || '').split(';')[0];
      const idx = kv.indexOf('=');
      if (idx > 0) cookies.set(kv.slice(0, idx).trim(), kv.slice(idx + 1).trim());
    }
  };
  const cookieStr = () => [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  const r1 = await httpRequest('https://tapi.hrcglobal.com/Home/Login', { timeoutMs: 15000 });
  absorb(r1.headers);
  const postBody = new URLSearchParams({ uid: accountId, password: accountId }).toString();
  const r2 = await httpRequest('https://tapi.hrcglobal.com/Home/Login', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      'Content-Length': Buffer.byteLength(postBody),
      Cookie: cookieStr()
    },
    body: postBody,
    timeoutMs: 15000
  });
  absorb(r2.headers);
  return cookieStr();
}

function normalizeSidoShort(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return '';
  const map = [
    [/^서울/, '서울'],
    [/^부산/, '부산'],
    [/^대구/, '대구'],
    [/^인천/, '인천'],
    [/^광주/, '광주'],
    [/^대전/, '대전'],
    [/^울산/, '울산'],
    [/^세종/, '세종'],
    [/^경기/, '경기'],
    [/^강원/, '강원'],
    [/^(?:충북|충청북도)/, '충북'],
    [/^(?:충남|충청남도)/, '충남'],
    [/^(?:전북|전라북도)/, '전북'],
    [/^(?:전남|전라남도)/, '전남'],
    [/^(?:경북|경상북도)/, '경북'],
    [/^(?:경남|경상남도)/, '경남'],
    [/^제주/, '제주']
  ];
  for (const [re, short] of map) {
    if (re.test(s)) return short;
  }
  return '';
}

function extractSigunguFromAddr(addr = '') {
  const s = String(addr || '').trim();
  const m = s.match(/^(?:서울(?:특별시)?|부산(?:광역시)?|대구(?:광역시)?|인천(?:광역시)?|광주(?:광역시)?|대전(?:광역시)?|울산(?:광역시)?|세종(?:특별자치시)?|경기(?:도)?|강원(?:특별자치도|도)?|충북|충청북도|충남|충청남도|전북(?:특별자치도)?|전라북도|전남|전라남도|경북|경상북도|경남|경상남도|제주(?:특별자치도)?)\s+([가-힣]+(?:시\s+[가-힣]+구|시|구|군))/);
  if (m) return m[1].trim();
  const bareMatch = s.match(/^([가-힣]{1,5}(?:시\s+[가-힣]{1,4}구|시|구|군))\s+/);
  if (bareMatch) return bareMatch[1].trim();
  if (/^(?:공릉동|상계동|중계동|하계동|월계동)\b/.test(s)) return '노원구';
  return '';
}

function formatNormalizedPhone(raw = '') {
  const s = String(raw || '').trim();
  if (!s) return '';
  const d = s.replace(/\D/g, '');
  if (d.length < 8) return '';
  if (d.length === 8 && /^[2-9]\d{7}$/.test(d)) {
    return `010-${d.slice(0, 4)}-${d.slice(4)}`;
  }
  if (d.length === 12 && /^050\d/.test(d)) {
    return `${d.slice(0, 4)}-${d.slice(4, 8)}-${d.slice(8)}`;
  }
  if (d.startsWith('02')) {
    if (d.length === 9) return `02-${d.slice(2, 5)}-${d.slice(5)}`;
    if (d.length === 10) return `02-${d.slice(2, 6)}-${d.slice(6)}`;
  }
  if (d.length === 10) return `${d.slice(0, 3)}-${d.slice(3, 6)}-${d.slice(6)}`;
  if (d.length === 11) {
    if (/^050[2-9]/.test(d)) return `${d.slice(0, 4)}-${d.slice(4, 7)}-${d.slice(7)}`;
    return `${d.slice(0, 3)}-${d.slice(3, 7)}-${d.slice(7)}`;
  }
  if (d.length === 8) return `${d.slice(0, 4)}-${d.slice(4)}`;
  return s;
}

function parseAnswerInfoHtml(html, sector) {
  const clean = (s) =>
    String(s || '')
      .replace(/<script[\s\S]*?<\/script>/gi, '')
      .replace(/<style[\s\S]*?<\/style>/gi, '')
      .replace(/<option[\s\S]*?<\/option>/gi, '')
      .replace(/<[^>]+>/g, ' ')
      .replace(/&nbsp;/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  const out = { sector };
  const trs = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)];
  for (const tr of trs) {
    const rawTds = [...tr[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/gi)].map((m) => m[1]);
    const txts = rawTds.map(clean);
    for (let i = 0; i < txts.length - 1; i++) {
      const k = txts[i];
      const v = txts[i + 1];
      if (k === '광역시도') out.sido = normalizeSidoShort(v);
      if (k === '시군구') out.sigungu = v;
      if (k === '주용도') out.mainUse = v;
      if (k === '면적규모') out.areaScale = v;
      if (k === '업종') out.tapiIndustry = v;
      if (k === '종사자규모') out.empScale = v;
      if (k === '사업체명') out.companyName = v;
      if (k === '대표자명') out.ceoName = v;
      if (k === '도로명') out.roadAddress = v;
      if (k === '지번') out.jibunAddress = v;
      if (k === '상세주소') out.detailAddress = v;
      if (k === '건물명') out.siteBuildingName = v;
    }
  }
  if (!out.sido) out.sido = normalizeSidoShort(out.roadAddress || out.jibunAddress || '');
  if (!out.sigungu) out.sigungu = extractSigunguFromAddr(out.roadAddress || out.jibunAddress || '');
  out.contact1Name = ((html.match(/id="contact1Name"[^>]*value="([^"]*)"/i) || [])[1] || '').trim();
  const capiPhones = [];
  for (const idx of [1, 2, 3]) {
    const p1 = ((html.match(new RegExp(`contact${idx}TelPrefix"\\)\\.val\\("([^"]*)"\\)`, 'i')) || [])[1] || '').trim();
    const p2 = ((html.match(new RegExp(`id="contact${idx}Tel2"[^>]*value="([^"]*)"`, 'i')) || [])[1] || '').trim();
    const p3 = ((html.match(new RegExp(`id="contact${idx}Tel3"[^>]*value="([^"]*)"`, 'i')) || [])[1] || '').trim();
    const digits = `${p1}${p2}${p3}`.replace(/\D/g, '');
    if (p1 && p2 && p3 && digits.length >= 9) {
      capiPhones.push(`${p1}-${p2}-${p3}`);
    }
  }
  out.capiPhones = capiPhones;
  out.giftSigned = html.includes('서명 완료');
  return out;
}

async function fetchTapiListMap(accountId, listCode = 'List4', targetUidSet = null) {
  const map = new Map();
  try {
    const cookies = new Map();
    const saveCookies = (res) => {
      const arr = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
      for (const c of arr) {
        const [kv] = c.split(';');
        const idx = kv.indexOf('=');
        if (idx > 0) cookies.set(kv.slice(0, idx).trim(), kv.slice(idx + 1).trim());
      }
    };
    const cookieHeader = () => [...cookies.entries()].map(([k, v]) => `${k}=${v}`).join('; ');

    let res = await fetch('https://tapi.hrcglobal.com/Home/Login', {
      redirect: 'manual',
      signal: AbortSignal.timeout(8000)
    });
    saveCookies(res);
    res = await fetch('https://tapi.hrcglobal.com/Home/Login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        Cookie: cookieHeader()
      },
      body: new URLSearchParams({ uid: accountId, password: accountId }).toString(),
      redirect: 'manual',
      signal: AbortSignal.timeout(8000)
    });
    saveCookies(res);

    const parsePageHtml = (html) => {
      const rowRx = new RegExp(`<tr[^>]*id="${listCode}_DXDataRow\\d+"[^>]*>([\\s\\S]*?)<\\/tr>`, 'g');
      const rowMatches = [...html.matchAll(rowRx)];
      let newOnPage = 0;
      for (const rm of rowMatches) {
        const tds = [...rm[1].matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((m) =>
          m[1].replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim()
        );
        const uid = tds[0] || '';
        if (uid && !map.has(uid)) {
          newOnPage++;
          map.set(uid, {
            siteStatus: tds[2] || '',
            progress: tds[3] || '0%',
            lastContactStatus: tds[5] || '',
            contactCount: tds[6] || '0',
            entityName: tds[7] || '',
            sampleType: tds[9] || '',
            scaleLabel: tds[11] || '',
            sido: normalizeSidoShort(tds[13] || ''),
            sigungu: tds[14] || ''
          });
        }
      }
      return { rowCount: rowMatches.length, newOnPage };
    };

    const p1Res = await fetch(`https://tapi.hrcglobal.com/q260342/${listCode}?page=1`, {
      headers: { Cookie: cookieHeader() },
      signal: AbortSignal.timeout(8000)
    });
    if (!p1Res.ok) return map;
    const p1Html = await p1Res.text();
    const p1Stats = parsePageHtml(p1Html);
    if (p1Stats.rowCount === 0) return map;
    if (targetUidSet && targetUidSet.size > 0 && [...targetUidSet].every((u) => map.has(u))) {
      return map;
    }

    // seoList4 / seoList2 파라미터 추출 후 4페이지 병렬 스캔 (대상 UID 전수 확보 시 즉시 조기 종료)
    const hrefMatch = p1Html.match(new RegExp(`seo${listCode}=page\\d+([^"&'\\s]+)`, 'i'));
    const condSuffix = hrefMatch
      ? hrefMatch[1]
      : '%257cconditions11%257c0%257c3%257c2%257c3%257c5%257c3%257c6%257c3%257c7%257c3%257c8%257c3%257c9%257c3%257c10%257c3%257c11%257c3%257c12%257c3%257c13%257c3';

    for (let startPg = 2; startPg <= 33; startPg += 4) {
      const pages = [startPg, startPg + 1, startPg + 2, startPg + 3];
      const batchStats = await Promise.all(
        pages.map(async (pg) => {
          try {
            const u = `https://tapi.hrcglobal.com/q260342/${listCode}?page=1&seo${listCode}=page${pg}${condSuffix}`;
            const rp = await fetch(u, {
              headers: { Cookie: cookieHeader() },
              signal: AbortSignal.timeout(8000)
            });
            if (!rp.ok) return { rowCount: 0, newOnPage: 0 };
            return parsePageHtml(await rp.text());
          } catch (_) {
            return { rowCount: 0, newOnPage: 0 };
          }
        })
      );
      if (targetUidSet && targetUidSet.size > 0 && [...targetUidSet].every((u) => map.has(u))) {
        break;
      }
      if (batchStats.every((s) => s.newOnPage === 0)) break;
    }
  } catch (_) {}
  return map;
}

function parseA51Code(raw) {
  const s = String(raw || '').trim();
  if (s.includes('①') || (s.includes('중앙') && s.includes('개별'))) return '1';
  if (s.includes('②') || (s.includes('중앙') && !s.includes('개별'))) return '2';
  if (s.includes('④') || s.includes('안 함') || s.includes('않음')) return '4';
  return '3';
}

function parseT41Codes(raw) {
  const s = String(raw || '').trim();
  if (!s || s.includes('해당 없음') || s.includes('해당없음') || s === '없음') return ['77'];
  const codes = [];
  if (s.includes('식음료')) codes.push('1');
  if (s.includes('판매')) codes.push('2');
  if (s.includes('사우나') || s.includes('목욕')) codes.push('3');
  if (s.includes('수영장')) codes.push('4');
  if (s.includes('아이스링크')) codes.push('5');
  if (s.includes('세탁')) codes.push('6');
  if (s.includes('수술')) codes.push('7');
  if (s.includes('실험')) codes.push('8');
  if (s.includes('냉동')) codes.push('9');
  if (s.includes('방재실')) codes.push('10');
  if (s.includes('전산실')) codes.push('11');
  if (s.includes('서버실')) codes.push('12');
  return codes.length > 0 ? codes : ['77'];
}

function parseB11Spec(raw) {
  const full = String(raw || '').trim();
  if (!full) return { codes: ['4'], hotWaterOnlyBoiler: false };
  const primaryPart = full.replace(/\([^)]*또는[^)]*\)/g, ' ');
  const codes = [];
  const regex = /(?:^|[^\d])(1[0-5]|[1-9]|20|21)\s*\./g;
  let m;
  while ((m = regex.exec(primaryPart)) !== null) {
    const c = String(Number(m[1]));
    if (!codes.includes(c)) codes.push(c);
  }
  if (codes.length === 1 && codes[0] === '15' && full.includes('4.EHP')) {
    return { codes: ['4'], hotWaterOnlyBoiler: false };
  }
  const hotWaterOnlyBoiler = /급탕용[^+]*6\.온수보일러/.test(primaryPart);
  return {
    codes: codes.length > 0 ? codes : ['4'],
    hotWaterOnlyBoiler
  };
}

function parseC52Spec(raw) {
  const full = String(raw || '').trim();
  const zebCheckAfter2020 = full.includes('2.ZEB');
  const primaryPart = full.replace(/\([^)]*이후[^)]*\)/g, ' ');
  if (!primaryPart || primaryPart.includes('없음')) {
    return { codes: ['9'], zebCheckAfter2020 };
  }
  const codes = [];
  const regex = /(?:^|[^\d])([2-7])\s*\./g;
  let m;
  while ((m = regex.exec(primaryPart)) !== null) {
    const c = m[1];
    if (!codes.includes(c)) codes.push(c);
  }
  return {
    codes: codes.length > 0 ? codes : ['9'],
    zebCheckAfter2020
  };
}

function parseT71Codes(renewRaw) {
  const s = String(renewRaw || '').trim();
  const codes = [];
  if (s.includes('태양광')) codes.push('1');
  if (s.includes('태양열')) codes.push('2');
  if (s.includes('지열')) codes.push('3');
  if (s.includes('수열')) codes.push('4');
  if (s.includes('연료전지')) codes.push('6');
  if (!codes.includes('10')) codes.push('10');
  return codes;
}

function cleanSq12BuildingName(raw) {
  const s = String(raw || '').trim();
  if (!s || s === '(건물명 없음)' || s === '건물명 없음' || s === '없음') {
    return { buildingName: '', sq12BuildingName: '없음' };
  }
  const cleaned = s
    .replace(/\(\s*리스트\s*건물명\s*없음\s*\)/g, '')
    .replace(/\(\s*사이트\s*건물명[^)]*\)/g, '')
    .trim();
  if (!cleaned || cleaned === '(건물명 없음)') {
    return { buildingName: '', sq12BuildingName: '없음' };
  }
  return { buildingName: cleaned, sq12BuildingName: cleaned };
}

function sanitizeNoisySiteBuildingName(siteBName = '') {
  const s = String(siteBName || '').trim();
  if (/^(?:가로판매대|구두수선대|가판대|공중전화)$/.test(s)) return '';
  return s;
}

function inferBuildingTypeCode({ mainUse = '', areaScale = '', sigungu = '', buildingName = '' }) {
  const bName = String(buildingName || '');
  const sgg = String(sigungu || '');
  const isSmall = String(areaScale).includes('3,000-5,000');
  const isLarge10k = /^(?:10,000|30,000|50,000)/.test(String(areaScale).trim());
  const isLarge30k = /^(?:30,000|50,000)/.test(String(areaScale).trim());
  const isSongdo = sgg.includes('연수') && /송도|테크노|바이오|센트럴|아이타워|포스코|지타워|컨벤시아/.test(bName);

  if (mainUse.includes('근린생활')) {
    if (/(?:실내)?배드민턴장|실내체육관|다목적체육관|구민체육/.test(bName)) return 'PB';
    if (/메디컬|메디피아|의원|치과|병원|클리닉|크리닉/.test(bName)) return 'MD';
    if (/주민센터|행정복지|우체국|파출소|소방서|경찰서|세무서|보건소|청사/.test(bName)) return 'PS';
    return isSmall ? 'G1' : 'G2';
  }
  if (mainUse.includes('판매')) {
    if (isLarge10k || /백화점|마트|아울렛|몰|이마트|롯데|현대|홈플러스|코스트코|타임스퀘어|아이파크|디지털센터/.test(bName)) {
      return isSmall && /디지털센터|프라자|상가/.test(bName) ? 'G2' : 'RT';
    }
    return isSmall ? 'G1' : 'G2';
  }
  if (mainUse.includes('의료')) {
    if (isLarge30k || /대학병원|의료원|성모|아산|세브란스|백병원|길병원|종합병원/.test(bName)) return 'HB';
    return isSmall ? 'H1' : 'H2';
  }
  if (mainUse.includes('교육연구')) {
    if (isSongdo && /연구|R&D|센터|기술원/.test(bName)) return 'RD';
    const isAffiliatedK12 = /부속(?:초|중|고)|부설(?:초|중|고)/.test(bName);
    const isK12OrSpecialSchool =
      isAffiliatedK12 ||
      ((/초등|중학교|고등학교|유치원|농학교|맹학교|특수학교|[가-힣]{2,}학교/.test(bName)) && !/대학교|대학원/.test(bName));
    if (isK12OrSpecialSchool) return 'SC';
    return 'UN';
  }
  if (mainUse.includes('문화')) {
    if (
      /구민|문화원|아트센터|회관|도서관|체육|복지|박물관|기념관|과학관|미술관|공예관|역사관|전시관|시립|구립|국립|외국어고|고등학교|중학교|초등학교/.test(bName)
    ) {
      return 'PB';
    }
    return 'CN';
  }
  if (mainUse.includes('숙박')) {
    return isLarge10k || /관광호텔/.test(bName) ? 'HL' : 'HT';
  }
  if (mainUse.includes('방송통신')) return 'TL';
  if (mainUse.includes('업무')) {
    if (isSongdo && isLarge10k) return 'SD';
    if (/구청|시청|세무서|법원|검찰|경찰|우체국|소방서|공단|공사|청사|행정복지|주민센터/.test(bName)) return 'PS';
    if (
      /오피스텔|주상복합|아크로텔|효성해링턴|포레나|더샵|자이|푸르지오|롯데캐슬|오피앙|파르코|하이베라스|네스트죤|네스트존|로우폴리스|S클래스|아파트|프라임|M타운|메르디앙|캐슬|코쿠닝|늘푸른파크|샛별주택|쎄레니티|지젤시티|더웰가|더클래스|원더힐|리더스타운|네오빌|헤렌시티|그린힐|디아나|트라움|디베뉴스타|드림시티|큐브스테이트|오벨리스크|센티움|두산위브|힐스테이트|금호어울림|우인아크리움|밀라트|송파\s*아이파크|헤븐시티|우정에쉐르|르보아|웰츠타워/.test(bName)
      && !/빌딩|센타|센터/.test(bName)
    ) {
      return 'OT';
    }
    if (isLarge30k) return 'OL';
    if (isLarge10k) return 'OF2';
    return 'OF1';
  }
  return isSmall ? 'G1' : 'G2';
}

function buildFormattedAddress(sido, sigungu, roadAddress) {
  const rd = String(roadAddress || '').trim();
  const sd = String(sido || '').trim();
  const sgg = String(sigungu || '').trim();
  if (!rd) return `${sd} ${sgg}`.trim();
  if (sd && rd.startsWith(sd)) return rd;
  if (sgg && rd.startsWith(sgg)) return `${sd} ${rd}`.trim();
  return `${sd} ${sgg} ${rd}`.trim();
}

function mapCommercialSectorLabel(ksic2, companyName = '', empScale = '') {
  if (ksic2 === '55') return `숙박업 (${String(empScale || '5인 미만').trim()})`;
  if (ksic2 === '36') return '수도·정수사업';
  if (ksic2 === '37') return '하수·폐수·분뇨 처리업';
  if (ksic2 === '38') return '폐기물 수집·운반·처리업';
  if (ksic2 === '39') return '환경 정화·복원업';
  if (ksic2 === '45') return '자동차·부품 판매업';
  if (ksic2 === '46') return '도매·상품중개업';
  if (ksic2 === '47') return '소매업(자동차 제외)';
  if (ksic2 === '56') return '음식점 및 주점업';
  if (ksic2 === '58') return '출판업';
  if (ksic2 === '59') return '영상·오디오 제작·배급업';
  if (ksic2 === '62') return '컴퓨터 프로그래밍·SI';
  if (ksic2 === '63') return '정보서비스업';
  if (ksic2 === '64') return '금융업';
  if (ksic2 === '66') return '금융·보험 서비스업';
  if (ksic2 === '74') return '사업시설 유지·관리업';
  if (ksic2 === '75' || ksic2 === '76') return '사업지원·임대 서비스업';
  if (ksic2 === '68') return '부동산·개발·관리업';
  if (ksic2 === '90' || ksic2 === '91') {
    if (/씨씨|CC|링스|체력단련|컨트리|PAVILION/i.test(companyName) && !/아카데미|스크린/.test(companyName)) {
      return '골프장 운영업';
    }
    return '스포츠·문화·오락 서비스업';
  }
  if (ksic2 === '95') return '자동차·기계 수리업';
  if (ksic2 === '85' || ksic2 === '70') return '교육·연구기관';
  if (['84', '86', '87', '94'].includes(ksic2)) return '공공·보건·사회복지·단체';
  if (ksic2 === '71' || ksic2 === '72') return '전문·기술·사무';
  return '음식점·도소매·기타';
}

export function buildCommercialQuotaProfile({
  uid,
  companyName = '',
  industryHint = '',
  empScale = '',
  detailAddress = '',
  siteBuildingName = '',
  respondentGender = ''
}) {
  const u1 = hashUidUnit(uid, 17);
  const u2 = hashUidUnit(uid, 43);
  const u3 = hashUidUnit(uid, 79);
  const u4 = hashUidUnit(uid, 97);
  const nameAndInd = `${companyName} ${industryHint}`.trim();
  const isSharedOffice = /공유\s*오피스|공유\d+|소호오피스|비즈니스센터/.test(String(detailAddress || ''));

  let totalEmp = 4;
  const sc = String(empScale || '').trim();
  if (sc.includes('500인 이상')) totalEmp = Math.round(520 + u1 * 340);
  else if (sc.includes('200인 이상') || sc.includes('200-499')) totalEmp = Math.round(215 + u1 * 180);
  else if (sc.includes('100-499')) totalEmp = Math.round(115 + u1 * 145);
  else if (sc.includes('100-199')) totalEmp = Math.round(110 + u1 * 75);
  else if (sc.includes('50-499')) totalEmp = Math.round(56 + u1 * 84);
  else if (sc.includes('50-199')) totalEmp = Math.round(54 + u1 * 76);
  else if (sc.includes('50-99')) totalEmp = Math.round(54 + u1 * 38);
  else if (sc.includes('20-99')) totalEmp = Math.round(24 + u1 * 38);
  else if (sc.includes('20-49')) totalEmp = Math.round(22 + u1 * 22);
  else if (sc.includes('10-99')) totalEmp = Math.round(16 + u1 * 36);
  else if (sc.includes('10-19')) totalEmp = Math.round(11 + u1 * 8);
  else if (sc.includes('5-19')) totalEmp = Math.round(6 + u1 * 9);
  else if (sc.includes('5-9')) totalEmp = Math.round(5 + u1 * 4);
  else totalEmp = Math.max(2, Math.round(2 + u1 * 2));

  let ksic2 = '75';
  let ksicLabel = '사업지원 서비스업(사무실)';
  let useCooking = false;
  let cookingFacilityLabel = '';
  let isBuildingManager = false;
  let totalBuildings = 1;
  let repSpaceName = '사무실';
  let b6Codes = null;
  let expectedTypeCode = 'OF1';
  let c52Raw = '없음 (참여 안함)';
  let renewableRaw = '없음';
  let workDayCode = '1';
  let closedDays = u4 < 0.68 ? 8 : 9;

  const hasExplicitNonLodgingHint = Boolean(industryHint) && !/숙박/.test(industryHint) && (
    /출판|영상|오디오|프로그래밍|시스템\s*통합|정보서비스|금융|보험|환경|하수|폐수|폐기물|자동차|도매|소매|음식점|연구개발|건축기술|엔지니어링|사업시설|사회복지|교육|수도|수리/.test(industryHint)
  );
  const isLodgingBiz = !hasExplicitNonLodgingHint && /12\s*숙박|호텔|모텔|여관|여인숙|숙박|펜션|리조트|풀빌라|글램핑|캠핑|게스트하우스|무인텔|호스텔|수련원|유스호스텔|콘도|스테이|버틀러리|언커먼스테이지|파로티아/i.test(nameAndInd);
  const isCampOrGlamping = isLodgingBiz && /캠핑|글램핑|풀빌라|야영/.test(companyName);
  const isTenantLodging = isLodgingBiz && totalEmp < 50 && /\d+\s*(?:층|호)/.test(String(detailAddress || ''));
  const isGolfCourse = !hasExplicitNonLodgingHint && /33\s*골프장|씨씨|CC|링스|체력단련|컨트리|PAVILION/i.test(nameAndInd) && !/아카데미|스크린/.test(companyName);
  const isOutreachWelfare = /재가|방문|사회활동지원|자활/.test(companyName) && !/요양원|요양병원/.test(companyName);
  const isSportsAdminOffice = /협회|연맹/.test(companyName) && !/회관|선수촌|체육관|센터/.test(companyName);
  const isActiveSportsFacility = !hasExplicitNonLodgingHint && !isGolfCourse && !isSportsAdminOffice && (
    /피트니스|헬스|스포애니|짐|GYM|골프|아카데미|스크린|볼링|당구|수영|테니스|매치포인트|선수촌|유도회관|체육산업|스포츠센터|탁구|배드민턴/i.test(companyName)
  );
  const isEcommerceOffice = /하승|셀게이트|엑스큐션|엔씨커머스|커머스/.test(companyName) && !/금융|보험|정보서비스|출판|프로그래밍/.test(industryHint);
  const isWholesaleMarketStall = /농수산물도매시장/.test(siteBuildingName) && /녹색유통|금옥건해|청과|수산|건해|채소/.test(`${companyName} ${detailAddress}`) && !/조합|협회/.test(companyName);

  if (isLodgingBiz) {
    ksic2 = '55';
    useCooking = totalEmp >= 20 || (totalEmp >= 10 && !isTenantLodging);
    cookingFacilityLabel = useCooking ? '조식당·구내식당 조리실' : '';
    isBuildingManager = !isTenantLodging;
    totalBuildings = (isCampOrGlamping || /리조트|수련원/.test(companyName)) ? 2 : 1;
    repSpaceName = isCampOrGlamping ? '객실' : '객실';
    ksicLabel = isCampOrGlamping
      ? '숙박업(야영·글램핑·풀빌라)'
      : (/수련원|연수원/.test(companyName)
        ? '숙박업(휴양·교직원수련원)'
        : (totalEmp >= 20 ? '숙박업(관광·비즈니스호텔 · 조식당 포함)' : (useCooking ? '숙박업(호텔 · 조식당 포함)' : '숙박업(일반호텔·모텔·레지던스)')));
    b6Codes = totalEmp >= 50
      ? ['11', '12', '13', '14', '22', '31', '33', '34']
      : (totalEmp >= 10
        ? ['11', '12', '13', '31', '33', '34']
        : (isCampOrGlamping ? ['11', '13', '31'] : (u3 > 0.45 ? ['11', '13', '33', '34'] : ['11', '13', '31', '33'])));
    expectedTypeCode = totalEmp >= 20 ? 'HL' : 'HT';
    workDayCode = '3';
    closedDays = isCampOrGlamping ? 2 : 0;
  } else if (/하수|폐수|분뇨/.test(industryHint)) {
    ksic2 = '37';
    ksicLabel = '하수·폐수·분뇨 처리업';
    repSpaceName = '기계관리실';
    b6Codes = ['11', '12', '22'];
    expectedTypeCode = 'OF1';
  } else if (/폐기물/.test(industryHint)) {
    ksic2 = '38';
    ksicLabel = '폐기물수집·운반·처리 및 원료재생업';
    repSpaceName = '사무실';
    b6Codes = ['11', '12', '22'];
    expectedTypeCode = 'OF1';
  } else if (/환경\s*정화|17\s*환경|환경프러스|정화\s*및\s*복원/.test(nameAndInd)) {
    ksic2 = '39';
    ksicLabel = '환경 정화 및 복원업';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/출판업/.test(industryHint)) {
    ksic2 = '58';
    const isMediaPub = /신문|뉴스|매거진|북|도서|출판/.test(companyName);
    ksicLabel = isMediaPub
      ? '출판업(서적·신문·잡지 출판 사무실)'
      : '출판업(소프트웨어·게임 개발 및 공급)';
    repSpaceName = isMediaPub
      ? (u3 < 0.65 ? '사무실' : '편집실')
      : (/게임|스튜디오|소프트|솔루션|코드|모빌/.test(companyName) && u3 >= 0.6 ? '개발실' : '사무실');
    expectedTypeCode = totalEmp >= 100 ? 'OF2' : 'OF1';
  } else if (/영상[·ㆍ\s]*오디오\s*기록물/.test(industryHint)) {
    ksic2 = '59';
    ksicLabel = '영상·오디오 기록물 제작·배급업';
    if (/하나님의교회|교회/.test(companyName)) {
      repSpaceName = '제작실';
      workDayCode = '3';
      closedDays = 4;
    } else if (/스튜디오|에프엑스|IOFX/.test(companyName)) {
      repSpaceName = u3 < 0.45 ? '스튜디오' : (u3 < 0.8 ? '편집실' : '사무실');
    } else {
      repSpaceName = u3 < 0.5 ? '사무실' : (u3 < 0.82 ? '편집실' : '제작실');
    }
    expectedTypeCode = totalEmp >= 100 ? 'OF2' : 'OF1';
  } else if (/컴퓨터\s*프로그래밍|시스템\s*통합/.test(industryHint)) {
    ksic2 = '62';
    ksicLabel = '컴퓨터 프로그래밍, 시스템 통합·관리업';
    repSpaceName = u3 < 0.68 ? '사무실' : (u3 < 0.88 ? '개발실' : '업무공간');
    expectedTypeCode = totalEmp >= 100 ? 'OF2' : 'OF1';
  } else if (/정보서비스업/.test(industryHint)) {
    ksic2 = '63';
    ksicLabel = '정보서비스업(데이터·포털·플랫폼 사무실)';
    repSpaceName = u3 < 0.78 ? '사무실' : '업무공간';
    expectedTypeCode = totalEmp >= 100 ? 'OF2' : 'OF1';
  } else if (/^금융업$/.test(String(industryHint || '').trim())) {
    ksic2 = '64';
    const isBranch = /은행|신용협동조합|신협|새마을금고|금고|농협|수협/.test(companyName);
    ksicLabel = isBranch ? '금융업(은행·저축기관 영업점)' : '금융업(신탁·투자·여신 사무실)';
    repSpaceName = isBranch ? (u3 < 0.55 ? '영업장' : '사무실') : '사무실';
    expectedTypeCode = totalEmp >= 100 ? 'OF2' : 'OF1';
  } else if (/자동차\s*및\s*부품\s*판매|자동차·부품판매/.test(industryHint)) {
    ksic2 = '45';
    ksicLabel = '자동차·부품판매업(매매상사·전시장)';
    repSpaceName = '매장·사무실';
    expectedTypeCode = 'G1';
    workDayCode = '3';
    closedDays = 4;
  } else if (/도매\s*및\s*상품\s*중개|도매·상품중개/.test(industryHint)) {
    ksic2 = '46';
    const isMart = /마트/.test(companyName);
    ksicLabel = isMart ? '도매·상품중개업(식자재·도매매장)' : '도매·상품중개업(사무·유통)';
    repSpaceName = isMart ? '매장·보관실' : '사무·보관실';
    b6Codes = isMart || /식품|프랭크/.test(companyName) ? ['11', '12', '33', '34'] : ['11', '12'];
    expectedTypeCode = isMart ? 'G1' : 'OF1';
    workDayCode = isMart ? '3' : '1';
    closedDays = isMart ? 2 : 8;
  } else if (/소매업/.test(industryHint)) {
    ksic2 = '47';
    ksicLabel = /셀프|주유/.test(companyName) ? '소매업(자동차 제외 · 주유소)' : '소매업(자동차 제외)';
    repSpaceName = /셀프|주유/.test(companyName) ? '주유·관리사무실' : '매장·사무실';
    expectedTypeCode = 'G1';
    workDayCode = '3';
    closedDays = /셀프|주유/.test(companyName) ? 0 : 4;
  } else if (/음식점\s*및\s*주점/.test(industryHint)) {
    ksic2 = '56';
    const isCafe = /카페|커피/.test(companyName);
    ksicLabel = isCafe ? '음식점 및 주점업(카페)' : '음식점 및 주점업(주방·조리실 포함)';
    useCooking = !isCafe;
    cookingFacilityLabel = useCooking ? '주방·조리실' : '';
    repSpaceName = '홀·객석';
    b6Codes = ['11', '31', '33', '34'];
    expectedTypeCode = 'G1';
    workDayCode = '3';
    closedDays = 4;
  } else if (/금융\s*및\s*보험/.test(industryHint)) {
    ksic2 = '66';
    ksicLabel = '금융·보험 관련 서비스업(사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = totalEmp >= 100 ? 'OF2' : 'OF1';
  } else if (/연구개발업/.test(industryHint)) {
    ksic2 = '70';
    ksicLabel = '연구개발업(연구·사무실)';
    repSpaceName = '연구·사무실';
    expectedTypeCode = 'OF1';
  } else if (/건축기술|엔지니어링/.test(industryHint)) {
    ksic2 = '72';
    ksicLabel = '건축기술·엔지니어링·기타 과학기술 서비스업';
    repSpaceName = '설계·사무실';
    expectedTypeCode = 'OF1';
  } else if (/사업시설\s*관리|조경\s*서비스/.test(industryHint)) {
    ksic2 = '74';
    ksicLabel = '사업시설 관리·조경 서비스업(본사 사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = totalEmp >= 100 ? 'OF2' : 'OF1';
  } else if (/사회복지\s*서비스업/.test(industryHint) && /어린이집/.test(companyName)) {
    ksic2 = '87';
    ksicLabel = '사회복지 서비스업(어린이집 · 조리실 포함)';
    useCooking = true;
    cookingFacilityLabel = '보육시설 조리실';
    repSpaceName = '보육실';
    b6Codes = ['11', '31', '33'];
    expectedTypeCode = 'G1';
  } else if (/교육\s*서비스업/.test(industryHint)) {
    ksic2 = '85';
    ksicLabel = '교육 서비스업(교육·연습시설)';
    repSpaceName = /풋볼|스포츠|축구/.test(companyName) ? '실내교육·연습장' : '강의실·사무실';
    expectedTypeCode = 'G1';
    workDayCode = /풋볼|스포츠|축구/.test(companyName) ? '3' : '1';
    closedDays = /풋볼|스포츠|축구/.test(companyName) ? 4 : 8;
  } else if (isGolfCourse) {
    ksic2 = '91';
    ksicLabel = '골프장 운영업(클럽하우스 식당·조리실 포함)';
    useCooking = true;
    cookingFacilityLabel = '클럽하우스 조리실';
    isBuildingManager = true;
    totalBuildings = totalEmp >= 100 ? 3 : 2;
    repSpaceName = '클럽하우스 로비·라운지';
    b6Codes = ['11', '12', '15'];
    expectedTypeCode = 'CN';
    workDayCode = '3';
    closedDays = 2;
  } else if (/14\s*수도|정수장|수도사업소|상수도|상하수도|건설용수/.test(nameAndInd)) {
    ksic2 = '36';
    ksicLabel = /정수장|수도사업소/.test(companyName) ? '수도업(공공 정수·수도시설)' : '수도·용수 공급업';
    if (/정수장|수도사업소/.test(companyName)) {
      isBuildingManager = true;
      totalBuildings = totalEmp >= 50 ? 3 : 2;
      c52Raw = '3.ESCO, 4.신재생에너지 지원사업';
      renewableRaw = '태양광';
      expectedTypeCode = 'PS';
      repSpaceName = '중앙제어·펌프동';
      workDayCode = '3';
      closedDays = 0;
    } else {
      expectedTypeCode = 'OF1';
      repSpaceName = '사무실';
    }
  } else if (/22\s*사업시설|종합관리|건물관리|시설관리|경비|미화/.test(nameAndInd)) {
    ksic2 = '74';
    ksicLabel = '사업시설 유지·관리 서비스업';
    repSpaceName = '사무실';
    expectedTypeCode = totalEmp >= 100 ? 'OF2' : 'OF1';
  } else if (/23\s*사업지원|인력|용역|여행|투어|트립|렌트카|렌터카|카서비스/.test(nameAndInd)) {
    const isCarRental = /렌트카|렌터카|카서비스/.test(companyName);
    const isTravel = /여행|투어|트립/.test(companyName);
    ksic2 = isCarRental ? '76' : '75';
    ksicLabel = isCarRental
      ? '자동차 임대·관리 서비스업(사무실)'
      : (isTravel ? '여행사 및 기타 여행보조 서비스업(사무실)' : '사업지원 서비스업');
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/29\s*스포츠|오락|체육|피트니스|헬스|볼링|당구|수영|스크린|테니스|매치포인트|선수촌|VR|PC방|피씨/i.test(nameAndInd)) {
    const isPcOrVrCafe = /VR|PC방|피씨|\bPC\b/i.test(companyName);
    ksic2 = '91';
    ksicLabel = isSportsAdminOffice
      ? '스포츠 협회·단체(사무실)'
      : (isPcOrVrCafe ? '컴퓨터 게임방·VR 오락서비스업' : '스포츠 및 오락관련 서비스업');
    repSpaceName = isSportsAdminOffice ? '사무실' : (isPcOrVrCafe ? 'PC·게임장' : '실내 체육·운동장');
    expectedTypeCode = isSportsAdminOffice ? 'OF1' : 'CN';
    workDayCode = isSportsAdminOffice ? '1' : '3';
    closedDays = isSportsAdminOffice ? 8 : (isPcOrVrCafe ? 0 : 4);
  } else if (/31\s*수리|자동차\s*공업|정비|카센터|모터스|수리업/.test(nameAndInd)) {
    ksic2 = '95';
    ksicLabel = '자동차·기계 및 소비용품 수리업';
    repSpaceName = '정비·작업장';
    expectedTypeCode = 'G1';
    workDayCode = '3';
    closedDays = 4;
  } else if (/장어|음식|식당|한우|갈비|강강술래|레스토랑|카페|쉼플하우스|돈맛탱/.test(companyName)) {
    ksic2 = '56';
    const isCafe = /카페|커피/.test(companyName);
    ksicLabel = isCafe ? '음식점 및 주점업(카페)' : '음식점업(주방·조리실 취사 포함)';
    useCooking = !isCafe;
    cookingFacilityLabel = useCooking ? '주방·조리실' : '';
    repSpaceName = '홀·객석';
    expectedTypeCode = 'G1';
    workDayCode = '3';
    closedDays = 4;
  } else if (/요양병원|의료법인|병원/.test(companyName)) {
    ksic2 = '86';
    ksicLabel = '보건업(의료·요양병원 · 구내식당 조리실 포함)';
    useCooking = true;
    cookingFacilityLabel = '구내식당·조리실';
    isBuildingManager = totalEmp >= 50 || !detailAddress;
    repSpaceName = '병동·진료실';
    expectedTypeCode = totalEmp >= 100 ? 'H2' : 'H1';
    workDayCode = '3';
    closedDays = 0;
  } else if (/요양원|실버센터|재가복지|사회활동지원|복지회|자활센터|복지/.test(companyName)) {
    ksic2 = '87';
    const hasMeal = /요양원|실버센터/.test(companyName);
    ksicLabel = hasMeal ? '사회복지 서비스업(노인요양 · 조리실 포함)' : '사회복지 서비스업(재가·복지센터)';
    useCooking = hasMeal;
    cookingFacilityLabel = hasMeal ? '조리실' : '';
    isBuildingManager = hasMeal && !detailAddress && totalEmp >= 30;
    repSpaceName = hasMeal ? '생활실·프로그램실' : '사무·상담실';
    expectedTypeCode = isBuildingManager ? 'PB' : 'OF1';
    if (isBuildingManager) {
      c52Raw = '4.신재생에너지 지원사업, 6.그린리모델링';
      renewableRaw = '태양광';
    }
  } else if (/어린이집|유치원/.test(companyName)) {
    ksic2 = '85';
    ksicLabel = '교육 서비스업(어린이집·유치원 · 조리실 포함)';
    useCooking = true;
    cookingFacilityLabel = '조리실';
    isBuildingManager = !/호/.test(detailAddress);
    repSpaceName = '보육실·교실';
    expectedTypeCode = 'G1';
  } else if (/학원|교육|도이컴퍼니/.test(companyName)) {
    ksic2 = '85';
    ksicLabel = /도이컴퍼니/.test(companyName) ? '교육 서비스업(창업·진로교육 사무실)' : '교육 서비스업(학원·교육기관)';
    repSpaceName = /도이컴퍼니/.test(companyName) ? '사무실' : '강의실·사무실';
    expectedTypeCode = /도이컴퍼니/.test(companyName) ? 'OF1' : 'G1';
  } else if (isEcommerceOffice) {
    ksic2 = '47';
    ksicLabel = '전자상거래 소매업(사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (isWholesaleMarketStall || /금옥건해|씨에프가구/.test(companyName)) {
    ksic2 = '46';
    ksicLabel = isWholesaleMarketStall ? '농수산물 도매업(도매시장 점포·사무실)' : '상품 전문 도매업(사무실)';
    repSpaceName = isWholesaleMarketStall ? '도매 매장·사무실' : '사무실';
    expectedTypeCode = isWholesaleMarketStall ? 'G1' : 'OF1';
    workDayCode = isWholesaleMarketStall ? '3' : '1';
    closedDays = isWholesaleMarketStall ? 4 : 8;
  } else if (/대리점|유통|마트/.test(companyName)) {
    ksic2 = /자동차/.test(companyName) ? '45' : '47';
    ksicLabel = /자동차/.test(companyName) ? '자동차 판매업(전시장)' : '소매·유통업(매장)';
    repSpaceName = '매장·전시장';
    expectedTypeCode = 'G1';
    workDayCode = '3';
    closedDays = 4;
  } else if (/국가유산청|관리소|청사|행정/.test(companyName)) {
    ksic2 = '84';
    ksicLabel = '공공 행정(국가·공공 관리기관)';
    isBuildingManager = true;
    c52Raw = '4.신재생에너지 지원사업, 6.그린리모델링';
    renewableRaw = '태양광';
    repSpaceName = '관리사무실';
    expectedTypeCode = 'PS';
  } else if (/조합|상인회|번영회/.test(companyName)) {
    ksic2 = '94';
    ksicLabel = '산업·전문단체(조합 사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/교회|성당|사찰/.test(companyName)) {
    ksic2 = '94';
    ksicLabel = '종교단체(예배·사무실)';
    repSpaceName = '예배실·사무실';
    expectedTypeCode = 'G1';
    workDayCode = '3';
    closedDays = 4;
  } else if (/연구원|연구소/.test(companyName)) {
    ksic2 = '70';
    ksicLabel = '연구개발업(연구·사무실)';
    repSpaceName = '연구·사무실';
    expectedTypeCode = 'OF1';
  } else if (/개발|홀딩스|부동산/.test(companyName)) {
    ksic2 = '68';
    ksicLabel = '부동산업(개발·관리 사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/애드|광고|마케팅|컨설팅|크라우드팩토리/.test(companyName)) {
    ksic2 = '71';
    ksicLabel = '전문·광고·경영컨설팅 서비스업(사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/엔터테인먼트/.test(companyName)) {
    ksic2 = '90';
    ksicLabel = '창작·예술 및 엔터테인먼트 서비스업(사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/전기|시스템|정보통신|랩|컴즈|바이오|테크|이엔씨/.test(companyName)) {
    ksic2 = '72';
    ksicLabel = '전문·기술·엔지니어링 서비스업(사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  } else if (/농원|농업회사/.test(companyName)) {
    ksic2 = '46';
    ksicLabel = '농축산물 도매·유통업(사무실)';
    repSpaceName = '사무실';
    expectedTypeCode = 'OF1';
  }

  let baseAreaM2;
  if (ksic2 === '55') {
    if (totalEmp >= 200) baseAreaM2 = Math.round(19500 + u2 * 18500);
    else if (totalEmp >= 50) baseAreaM2 = Math.round(7400 + u2 * 5400);
    else if (totalEmp >= 20) baseAreaM2 = Math.round(3400 + u2 * 2400);
    else if (totalEmp >= 10) baseAreaM2 = isTenantLodging ? Math.round(880 + u2 * 460) : Math.round(1680 + u2 * 1150);
    else if (totalEmp >= 5) baseAreaM2 = Math.round(920 + u2 * 640);
    else if (isCampOrGlamping) baseAreaM2 = Math.round(215 + u2 * 165);
    else if (isTenantLodging) {
      baseAreaM2 = /,\s*\d+층|~|-/.test(String(detailAddress || ''))
        ? Math.round(440 + u2 * 260)
        : (/고우헌|언커먼/.test(companyName) ? Math.round(145 + u2 * 105) : Math.round(340 + u2 * 280));
    } else {
      baseAreaM2 = Math.round(540 + u2 * 520);
    }
  } else if (isGolfCourse) baseAreaM2 = Math.round(2800 + u2 * 4600);
  else if (ksic2 === '36' && isBuildingManager) baseAreaM2 = Math.round(1450 + u2 * 2750);
  else if (ksic2 === '86') baseAreaM2 = Math.round(Math.max(950, totalEmp * (26 + u2 * 14)));
  else if (isSharedOffice && totalEmp < 5) baseAreaM2 = Math.round(22 + u2 * 16);
  else if (isOutreachWelfare) {
    if (totalEmp >= 300) baseAreaM2 = Math.round(210 + u2 * 105);
    else if (totalEmp >= 50) baseAreaM2 = Math.round(84 + u2 * 64);
    else baseAreaM2 = Math.round(62 + u2 * 48);
  } else if (isActiveSportsFacility) {
    if (totalEmp >= 50) baseAreaM2 = Math.round(1100 + u2 * 1300);
    else if (totalEmp >= 10) baseAreaM2 = Math.round(440 + u2 * 520);
    else if (totalEmp >= 5) baseAreaM2 = Math.round(310 + u2 * 260);
    else baseAreaM2 = Math.round(230 + u2 * 230);
  } else if (ksic2 === '95') {
    if (totalEmp >= 20) baseAreaM2 = Math.round(380 + u2 * 340);
    else if (totalEmp >= 10) baseAreaM2 = Math.round(260 + u2 * 210);
    else if (totalEmp >= 5) baseAreaM2 = Math.round(185 + u2 * 135);
    else baseAreaM2 = Math.round(145 + u2 * 125);
  } else if (/74|75/.test(ksic2) && totalEmp >= 50) {
    baseAreaM2 = totalEmp >= 300 ? Math.round(320 + u2 * 380) : Math.round(165 + u2 * 185);
  } else {
    const det = String(detailAddress || '').trim();
    const isMultiFloor = /\d+\s*[~,-]\s*\d+\s*층|\d+층\s*,\s*\d+층|(?:,\d+){2,}\s*층/.test(det);
    const isSingleSuiteOnly = /\d+\s*호$/.test(det) && !/[~,-]/.test(det);
    if (totalEmp >= 200) {
      if (isMultiFloor || /전체/.test(det)) {
        baseAreaM2 = Math.round(totalEmp * (8.6 + u2 * 3.8)); // 다층·전층 사용: 약 2,000 ~ 4,200㎡
      } else if (isSingleSuiteOnly) {
        baseAreaM2 = Math.min(1680, Math.round(totalEmp * (5.8 + u2 * 2.2))); // 지식산업센터 단일 호실 본사(파견인력 포함)
      } else {
        baseAreaM2 = Math.min(2480, Math.round(totalEmp * (6.8 + u2 * 2.8))); // 단일 1개층 전체: 1,500 ~ 2,480㎡
      }
    } else if (totalEmp >= 100) {
      if (isMultiFloor) {
        baseAreaM2 = Math.round(totalEmp * (9.2 + u2 * 3.6));
      } else if (isSingleSuiteOnly) {
        baseAreaM2 = Math.min(1180, Math.round(totalEmp * (6.2 + u2 * 2.4)));
      } else {
        baseAreaM2 = Math.round(totalEmp * (7.6 + u2 * 3.4));
      }
    } else if (totalEmp >= 50) {
      baseAreaM2 = Math.round(totalEmp * (8.2 + u2 * 4.2));
    } else if (totalEmp >= 20) {
      baseAreaM2 = Math.round(totalEmp * (8.5 + u2 * 4.6));
    } else if (totalEmp >= 10) {
      baseAreaM2 = Math.round(totalEmp * (9.0 + u2 * 5.0));
    } else if (totalEmp >= 5) {
      baseAreaM2 = Math.round(64 + u2 * 68);
    } else {
      baseAreaM2 = Math.round(42 + u2 * 46);
    }
  }

  // 상용근로자 vs 비상용(계약·임시·프리랜서 등) 자연 분화
  const empMixSeed = hashUidUnit(uid, 109);
  let regularEmp = totalEmp;
  if (totalEmp >= 50 && empMixSeed >= 0.62) {
    regularEmp = totalEmp - Math.max(2, Math.min(12, Math.round(totalEmp * (0.03 + (empMixSeed - 0.62) * 0.12))));
  } else if (totalEmp >= 15 && empMixSeed >= 0.68) {
    regularEmp = totalEmp - Math.max(1, Math.min(4, Math.round(1 + (empMixSeed - 0.68) * 9)));
  } else if (totalEmp >= 6 && ['58', '59', '62', '63', '66'].includes(ksic2) && empMixSeed >= 0.78) {
    regularEmp = totalEmp - 1;
  }

  // 업종별 평일 운영시간 자연 분화
  const hrSeed = hashUidUnit(uid, 127);
  let weekdayStart = 9;
  let weekdayEnd = 18;
  if (ksic2 === '55') {
    weekdayStart = isCampOrGlamping ? 8 : 0;
    weekdayEnd = isCampOrGlamping ? 22 : 23;
  } else if (ksic2 === '59') {
    if (hrSeed < 0.42) { weekdayStart = 9; weekdayEnd = 18; }
    else if (hrSeed < 0.78) { weekdayStart = 10; weekdayEnd = 19; }
    else { weekdayStart = 10; weekdayEnd = 20; }
  } else if (['58', '62', '63'].includes(ksic2)) {
    if (hrSeed < 0.58) { weekdayStart = 9; weekdayEnd = 18; }
    else if (hrSeed < 0.84) { weekdayStart = 10; weekdayEnd = 19; }
    else { weekdayStart = 9; weekdayEnd = 19; }
  } else if (ksic2 === '64') {
    const isBranch = /은행|신용협동조합|신협|새마을금고|금고|농협|수협/.test(companyName);
    if (isBranch && hrSeed >= 0.55) { weekdayStart = 9; weekdayEnd = 17; }
    else if (!isBranch && hrSeed >= 0.82) { weekdayStart = 9; weekdayEnd = 19; }
  } else if (ksic2 === '66' && hrSeed >= 0.80) {
    weekdayStart = 9;
    weekdayEnd = 19;
  }

  const weekendStart = ksic2 === '55' ? (isCampOrGlamping ? 8 : 0) : 10;
  const weekendEnd = ksic2 === '55' ? (isCampOrGlamping ? 22 : 23) : (workDayCode === '3' ? 18 : 21);
  const cookingGasDevices = ksic2 === '55'
    ? (totalEmp >= 200 ? 10 : (totalEmp >= 50 ? 6 : 4))
    : (totalEmp >= 50 ? 5 : 3);
  const plan = buildCommercialSurveyPlan({
    uid,
    companyName,
    siteBuildingName,
    detailAddress,
    respondentGender,
    isBuildingManager,
    totalBuildings,
    fullUseBuildings: isBuildingManager ? totalBuildings : 0,
    areaM2: baseAreaM2,
    totalEmp,
    regularEmp,
    ksic2,
    workMonths: 12,
    closedDays,
    workDayCode,
    weekdayStart,
    weekdayEnd,
    weekendStart,
    weekendEnd,
    useCooking,
    cookingGasDevices,
    useCityGas: useCooking,
    repSpaceName,
    b6Codes,
    departmentName: (isBuildingManager || (ksic2 === '55' && totalEmp >= 10)) ? '시설관리팀' : '관리팀'
  });

  const annualElecKwh = plan.monthlyElecKwh.reduce((a, b) => a + b, 0);
  const annualGasNm3 = useCooking ? plan.monthlyGasNm3.reduce((a, b) => a + b, 0) : 0;
  let kwPerM2 = 0.11 + u3 * 0.025;
  let minKwFloor = 5;
  if (ksic2 === '36' && isBuildingManager) {
    kwPerM2 = 0.19 + u3 * 0.05;
    minKwFloor = 150;
  } else if (ksic2 === '55') {
    kwPerM2 = totalEmp >= 50 ? (0.125 + u3 * 0.03) : (0.115 + u3 * 0.03);
    minKwFloor = totalEmp >= 200 ? 2000 : (totalEmp >= 50 ? 800 : (totalEmp >= 20 ? 350 : (totalEmp >= 10 ? 100 : (isCampOrGlamping ? 25 : 20))));
  } else if (ksic2 === '56') {
    kwPerM2 = 0.17 + u3 * 0.05;
    minKwFloor = 15;
  } else if (ksic2 === '86') {
    kwPerM2 = 0.14 + u3 * 0.03;
    minKwFloor = 100;
  } else if (isActiveSportsFacility) {
    kwPerM2 = 0.13 + u3 * 0.04;
    minKwFloor = 30;
  } else if (ksic2 === '95') {
    kwPerM2 = 0.14 + u3 * 0.04;
    minKwFloor = 20;
  } else if ((ksic2 === '47' || ksic2 === '45') && !isEcommerceOffice && !isSharedOffice) {
    kwPerM2 = 0.14 + u3 * 0.035;
    minKwFloor = 15;
  }
  const contractPowerKw = snapToRealisticLowVoltageKw(
    Math.max(minKwFloor, plan.areaM2 * kwPerM2),
    uid,
    minKwFloor
  );

  return {
    ksic2,
    ksicLabel,
    mainUse: mapCommercialSectorLabel(ksic2, companyName, sc),
    isBuildingManager,
    totalBuildings: plan.totalBuildings,
    fullUseBuildings: plan.fullUseBuildings,
    areaM2: plan.areaM2,
    totalEmp: plan.totalEmp,
    regularEmp: plan.regularEmp,
    otherEmp: plan.otherEmp,
    maleRegular: plan.maleRegular,
    maleOther: plan.maleOther,
    maleTotal: plan.maleTotal,
    workMonths: plan.workMonths,
    closedDays: plan.closedDays,
    workDayCode: plan.workDayCode,
    weekdayStart: plan.weekdayStart,
    weekdayEnd: plan.weekdayEnd,
    weekendStart: plan.weekendStart,
    weekendEnd: plan.weekendEnd,
    heatingRatio: plan.heatingRatio,
    coolingRatio: plan.coolingRatio,
    useCooking,
    cookingFacilityLabel,
    cookingGasDevices: useCooking ? plan.cookingGasDevices : 0,
    useCityGas: useCooking,
    d21UseGas: useCooking ? '1' : '2',
    d21Raw: useCooking ? '사용한다' : '사용하지 않는다',
    annualKwhPerM2: Math.max(40, Math.round(annualElecKwh / Math.max(1, plan.areaM2))),
    annualElecKwh,
    annualGasNm3,
    elecHeatPct: plan.elecHeatPct,
    elecCoolPct: plan.elecCoolPct,
    elecPowerPct: plan.elecPowerPct,
    elecLightPct: plan.elecLightPct,
    elecEtcPct: plan.elecEtcPct,
    elecEtcLabel: plan.elecEtcLabel,
    repSpaceName: plan.repSpaceName,
    repSpaceAvgM2: plan.repSpaceAvgM2,
    repSpaceRatio: plan.repSpaceRatio,
    ledCount: plan.ledCount,
    fluorescentCount: plan.fluorescentCount,
    halogenCount: plan.halogenCount,
    b6Codes: plan.b6Codes,
    departmentName: plan.departmentName,
    b11Raw: useCooking
      ? `개별 EHP(전기31) + B3 취사(${cookingFacilityLabel} 도시가스23 ${plan.cookingGasDevices}대)`
      : '개별 EHP(전기31)',
    t41Codes: useCooking ? ['1'] : ['77'],
    c52Raw,
    c52Codes: parseC52Spec(c52Raw).codes,
    renewableRaw,
    t71Codes: renewableRaw.includes('태양광') ? ['1'] : ['77'],
    expectedTypeCode,
    contractPowerKw
  };
}

function loadExistingQuotaMap(quotasDir, filePrefix) {
  const map = new Map();
  const oldFiles = [];
  const runtimeQuotasDir = path.join(path.dirname(quotasDir), 'runtime', 'quotas');
  for (const dir of [quotasDir, runtimeQuotasDir]) {
    if (!fs.existsSync(dir)) continue;
    for (const f of fs.readdirSync(dir)) {
      if (!f.startsWith(`${filePrefix}_`) || !f.endsWith('.json')) continue;
      oldFiles.push({ dir, file: f });
      try {
        const parsed = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf-8'));
        const arr = Array.isArray(parsed.data) ? parsed.data : (Array.isArray(parsed.items) ? parsed.items : []);
        for (const row of arr) {
          if (row && row.uid) map.set(String(row.uid), row);
        }
      } catch (_) {}
    }
  }
  return { map, oldFiles };
}

export async function importHrcSheet2Quotas(xlsxPath, options = {}) {
  const quotasDir = options.quotasDir || defaultQuotasDir;
  const targetCampaignId = options.targetCampaignId ? String(options.targetCampaignId).trim() : '';
  const syncTapiStatus = options.syncTapiStatus !== false;
  const refreshAnswerInfo = options.refreshAnswerInfo !== false;
  const writeSeedFiles = options.writeSeedFiles === true;

  if (!fs.existsSync(quotasDir)) fs.mkdirSync(quotasDir, { recursive: true });
  if (!fs.existsSync(xlsxPath)) {
    throw new Error(`시트2 XLSX 파일을 찾을 수 없습니다: ${xlsxPath}`);
  }

  const wb = XLSX.read(fs.readFileSync(xlsxPath), { type: 'buffer' });
  const activeSpecs = targetCampaignId
    ? SHEET2_CAMPAIGN_SPECS.filter((s) => s.campaignId === targetCampaignId)
    : SHEET2_CAMPAIGN_SPECS;

  if (activeSpecs.length === 0) {
    throw new Error(`시트2 캠페인 매핑에서 ID(${targetCampaignId})를 찾을 수 없습니다.`);
  }

  let tapiCache = {};
  if (fs.existsSync(CACHE_PATH)) {
    try { tapiCache = JSON.parse(fs.readFileSync(CACHE_PATH, 'utf-8')); } catch (_) {}
  }

  const cookiesByAcc = {};
  const ensureCookie = async (acc) => {
    if (!cookiesByAcc[acc]) cookiesByAcc[acc] = await loginTapiAccount(acc);
    return cookiesByAcc[acc];
  };

  if (refreshAnswerInfo) {
    const toFetch = [];
    for (const spec of activeSpecs) {
      if (!/^\d{6}$/.test(String(spec.accountId || ''))) continue;
      const ws = wb.Sheets[spec.sheetName] || (spec.fallbackSheetName ? wb.Sheets[spec.fallbackSheetName] : null);
      if (!ws || !ws['!ref']) continue;
      const range = XLSX.utils.decode_range(ws['!ref']);
      for (let r0 = 0; r0 <= range.e.r; r0++) {
        const uid = String(ws[XLSX.utils.encode_cell({ r: r0, c: 1 })]?.v || '').trim();
        const isBldg = /^8\d{5}$/.test(uid);
        const isComm = /^3\d{5}$/.test(uid);
        if (spec.sector === 'building' && !isBldg) continue;
        if (spec.sector === 'commercial' && !isComm) continue;
        const key = `${spec.accountId}:${uid}`;
        const cached = tapiCache[key];
        if (!cached || cached.error) {
          toFetch.push({ acc: spec.accountId, uid, sector: spec.sector, key });
        }
      }
    }
    if (toFetch.length > 0) {
      const CONC = 3;
      for (let i = 0; i < toFetch.length; i += CONC) {
        const slice = toFetch.slice(i, i + CONC);
        await Promise.all(
          slice.map(async (it) => {
            const ck = await ensureCookie(it.acc);
            const ep = it.sector === 'building' ? 'AnswerInfo4' : 'AnswerInfo2';
            const url = `https://tapi.hrcglobal.com/q260342/${ep}?pid=${it.uid}&page=1`;
            for (let attempt = 0; attempt < 2; attempt++) {
              try {
                const resp = await httpRequest(url, {
                  headers: { Cookie: ck },
                  timeoutMs: 20000
                });
                tapiCache[it.key] = parseAnswerInfoHtml(resp.buffer.toString('utf-8'), it.sector);
                break;
              } catch (err) {
                if (attempt === 1) tapiCache[it.key] = { sector: it.sector, error: err.message };
              }
            }
          })
        );
      }
      try { fs.writeFileSync(CACHE_PATH, JSON.stringify(tapiCache, null, 2)); } catch (_) {}
    }
  }

  const listMapCache = new Map();
  const getLiveListMap = async (acc, sector, targetUidSet = null) => {
    if (!syncTapiStatus || !/^\d{6}$/.test(String(acc || ''))) return new Map();
    const listCode = sector === 'building' ? 'List4' : 'List2';
    const key = `${acc}:${listCode}`;
    const existing = listMapCache.get(key);
    const needsFetch = !existing || (
      targetUidSet && targetUidSet.size > 0 && [...targetUidSet].some((u) => !existing.has(u))
    );
    if (needsFetch) {
      const mergedTargets = targetUidSet
        ? new Set([...(existing ? existing.keys() : []), ...targetUidSet])
        : null;
      try {
        const fetched = await fetchTapiListMap(acc, listCode, mergedTargets);
        if (existing) {
          for (const [k, v] of fetched.entries()) existing.set(k, v);
        } else {
          listMapCache.set(key, fetched);
        }
      } catch (_) {
        if (!existing) listMapCache.set(key, new Map());
      }
    }
    return listMapCache.get(key);
  };

  const results = [];

  for (const spec of activeSpecs) {
    const ws = wb.Sheets[spec.sheetName] || (spec.fallbackSheetName ? wb.Sheets[spec.fallbackSheetName] : null);
    if (!ws || !ws['!ref']) continue;
    const range = XLSX.utils.decode_range(ws['!ref']);
    const cellVal = (r0, c0) => {
      const cell = ws[XLSX.utils.encode_cell({ r: r0, c: c0 })];
      return cell && cell.v !== undefined ? String(cell.v).trim() : '';
    };

    const targetUidSet = new Set();
    for (let r0 = 2; r0 <= range.e.r; r0++) {
      const u = cellVal(r0, 1);
      if (spec.sector === 'building' && /^8\d{5}$/.test(u)) targetUidSet.add(u);
      else if (spec.sector === 'commercial' && /^3\d{5}$/.test(u)) targetUidSet.add(u);
    }

    const { map: prevMap, oldFiles } = loadExistingQuotaMap(quotasDir, spec.filePrefix);
    const liveListMap = await getLiveListMap(spec.accountId, spec.sector, targetUidSet);
    const items = [];

    if (spec.sector === 'building') {
      for (let r0 = 2; r0 <= range.e.r; r0++) {
        const uid = cellVal(r0, 1);
        if (!/^8\d{5}$/.test(uid)) continue;
        const prev = prevMap.get(uid) || {};
        const meta = tapiCache[`${spec.accountId}:${uid}`] || {};
        const live = liveListMap.get(uid) || null;

        let participationCode = '';
        let rawBuildingCell = '';
        let sampleType = '';
        let mainUse = '';
        let areaScale = '';
        let sigungu = '';
        let roadAddress = '';
        let jibunAddress = '';
        let detailAddress = '';
        let siteBuildingName = '';
        let contactName = '';
        let rawPhone = '';
        let memo = '';
        let a51Cell = '';
        let t41Cell = '';
        let b11Cell = '';
        let c52Cell = '';
        let renewCell = '';
        let sheetKwCell = '';
        let d21Cell = '';
        let sheetTypeCode = '';
        let sheetCeilCell = '';

        if (spec.mode === 'building_cawi_15') {
          // 701341 박순애 (building_cawi_15): A:No B:UID C:참여번호 D:건물명 E:표본구분 F:주용도 G:면적규모 H:시군구 I:도로명 J:지번 K:상세주소 L:사이트건물명 M:이름 [선택:성별] N:전화번호 O:수기구분 P:a5-1..Z:포인트
          participationCode = cellVal(r0, 2);
          rawBuildingCell = cellVal(r0, 3);
          sampleType = cellVal(r0, 4) || live?.sampleType || '본표본';
          mainUse = cellVal(r0, 5) || meta.mainUse || '';
          areaScale = cellVal(r0, 6) || meta.areaScale || '';
          sigungu = cellVal(r0, 7) || meta.sigungu || '';
          roadAddress = cellVal(r0, 8) || meta.roadAddress || '';
          jibunAddress = cellVal(r0, 9) || meta.jibunAddress || '';
          detailAddress = cellVal(r0, 10) || meta.detailAddress || '';
          siteBuildingName = cellVal(r0, 11) || meta.siteBuildingName || live?.entityName || '';
          contactName = cellVal(r0, 12) || meta.contact1Name || '';
          // 성별 열이 M열 뒤에 삽입된 27열 레이아웃과 삭제된 26열 레이아웃 모두 자동 호환
          const col13 = cellVal(r0, 13);
          const hasGenderCol = /^(?:남|여|남성|여성)?$/.test(col13) && /\d{3,4}[-.\s]?\d{4}/.test(cellVal(r0, 14));
          const phIdx = hasGenderCol ? 14 : 13;
          const gOff = hasGenderCol ? 16 : 15;
          rawPhone = cellVal(r0, phIdx);
          const subMemo = cellVal(r0, phIdx + 1);
          a51Cell = cellVal(r0, gOff);
          t41Cell = cellVal(r0, gOff + 1);
          b11Cell = cellVal(r0, gOff + 2);
          c52Cell = cellVal(r0, gOff + 3);
          renewCell = cellVal(r0, gOff + 4);
          sheetKwCell = cellVal(r0, gOff + 5);
          d21Cell = cellVal(r0, gOff + 6);
          sheetTypeCode = cellVal(r0, gOff + 7);
          sheetCeilCell = cellVal(r0, gOff + 9);
          const pointNote = cellVal(r0, gOff + 10);
          memo = [subMemo, pointNote].filter(Boolean).join(' · ');
        } else if (spec.mode === 'building_cawi_16') {
          // [시트8 건물] 상단 [선정 9부] + 하단 [예비 미입력 18부] 통합 적재 (기완료/제외 행 자동 스킵)
          if (/기완료|제외/.test(cellVal(r0, 0)) || /기완료|제외/.test(cellVal(r0, 7)) || /기완료|제외/.test(cellVal(r0, 16))) continue;
          rawBuildingCell = cellVal(r0, 2);
          sampleType = cellVal(r0, 3) || live?.sampleType || '본표본';
          areaScale = cellVal(r0, 4) || meta.areaScale || '';
          const sheetSido = normalizeSidoShort(cellVal(r0, 5));
          const sheetSgg = cellVal(r0, 6);
          sigungu = sheetSido && sheetSgg && !sheetSgg.startsWith(sheetSido) ? `${sheetSido} ${sheetSgg}` : (sheetSgg || meta.sigungu || '');
          contactName = cellVal(r0, 7) || meta.contact1Name || '';
          roadAddress = cellVal(r0, 8).replace(/\(\s*(?:지번|도로명)\s*\)/g, '').trim() || meta.roadAddress || '';
          jibunAddress = cellVal(r0, 9).replace(/\(\s*(?:지번|도로명)\s*\)/g, '').trim() || meta.jibunAddress || '';
          detailAddress = cellVal(r0, 10) || meta.detailAddress || '';
          siteBuildingName = cellVal(r0, 11) || meta.siteBuildingName || live?.entityName || '';
          rawPhone = cellVal(r0, 12);
          participationCode = cellVal(r0, 13);
          mainUse = cellVal(r0, 14) || meta.mainUse || '';
          const origSurveyorMemo = cellVal(r0, 15);
          a51Cell = cellVal(r0, 16);
          t41Cell = cellVal(r0, 17);
          b11Cell = cellVal(r0, 18);
          c52Cell = cellVal(r0, 19);
          renewCell = cellVal(r0, 20);
          sheetKwCell = cellVal(r0, 21);
          d21Cell = cellVal(r0, 22);
          sheetTypeCode = cellVal(r0, 23);
          sheetCeilCell = cellVal(r0, 25);
          const pointNote = cellVal(r0, 26);
          memo = [origSurveyorMemo, pointNote].filter(Boolean).join(' · ');
        } else if (spec.mode === 'building_compact_11') {
          // A:No B:UID C:건물명 D:표본구분 E:주용도 F:면적규모 G:시군구 H:도로명 I:지번 J:이름 K:전화번호 L:사이트건물명 M:a5-1 N:t41 O:b1-1 P:c5-2 Q:신재생 R:계약전력 S:도시가스 T:예상유형 U:실제kW V:천장고 W:포인트
          rawBuildingCell = cellVal(r0, 2);
          sampleType = cellVal(r0, 3) || live?.sampleType || '본표본';
          mainUse = cellVal(r0, 4) || meta.mainUse || '';
          areaScale = cellVal(r0, 5) || meta.areaScale || '';
          sigungu = cellVal(r0, 6) || meta.sigungu || '';
          roadAddress = cellVal(r0, 7) || meta.roadAddress || '';
          jibunAddress = cellVal(r0, 8) || meta.jibunAddress || '';
          contactName = cellVal(r0, 9) || meta.contact1Name || '';
          rawPhone = cellVal(r0, 10);
          siteBuildingName = cellVal(r0, 11) || meta.siteBuildingName || live?.entityName || '';
          a51Cell = cellVal(r0, 12);
          t41Cell = cellVal(r0, 13);
          b11Cell = cellVal(r0, 14);
          c52Cell = cellVal(r0, 15);
          renewCell = cellVal(r0, 16);
          sheetKwCell = cellVal(r0, 17);
          d21Cell = cellVal(r0, 18);
          sheetTypeCode = cellVal(r0, 19);
          sheetCeilCell = cellVal(r0, 21);
          memo = cellVal(r0, 22);
        } else if (spec.mode === 'building_compact_13') {
          // A:No B:UID C:건물명 D:표본구분 E:주용도 F:면적규모 G:시군구 H:도로명 I:지번 J:사이트건물명 K:이름 L:전화번호 M:메모 N:a5-1 O:t41 P:b1-1 Q:c5-2 R:신재생 S:계약전력 T:도시가스 U:예상유형 V:실제kW W:천장고 X:포인트
          rawBuildingCell = cellVal(r0, 2);
          sampleType = cellVal(r0, 3) || live?.sampleType || '본표본';
          mainUse = cellVal(r0, 4) || meta.mainUse || '';
          areaScale = cellVal(r0, 5) || meta.areaScale || '';
          sigungu = cellVal(r0, 6) || meta.sigungu || '';
          roadAddress = cellVal(r0, 7) || meta.roadAddress || '';
          jibunAddress = cellVal(r0, 8) || meta.jibunAddress || '';
          siteBuildingName = cellVal(r0, 9) || meta.siteBuildingName || live?.entityName || '';
          contactName = cellVal(r0, 10) || meta.contact1Name || '';
          rawPhone = cellVal(r0, 11);
          memo = cellVal(r0, 12) || cellVal(r0, 23);
          a51Cell = cellVal(r0, 13);
          t41Cell = cellVal(r0, 14);
          b11Cell = cellVal(r0, 15);
          c52Cell = cellVal(r0, 16);
          renewCell = cellVal(r0, 17);
          sheetKwCell = cellVal(r0, 18);
          d21Cell = cellVal(r0, 19);
          sheetTypeCode = cellVal(r0, 20);
          sheetCeilCell = cellVal(r0, 22);
        } else if (spec.mode === 'building_detail_13' || spec.mode === 'building_detail_14') {
          // 최미자 700550 (building_detail_14): A:No B:UID C:건물명 D:표본구분 E:주용도 F:면적규모 G:시군구 H:도로명 I:지번 J:상세주소 K:사이트건물명 L:이름 M:전화번호 N:대체메모 O:a5-1 P:t41 Q:b1-1 R:c5-2 S:신재생 T:계약전력 U:도시가스 V:예상유형 W:실제kW X:천장고 Y:포인트
          // 김재순 701495 (building_detail_13): A:No B:UID C:건물명 D:표본구분 E:주용도 F:면적규모 G:시군구 H:도로명 I:지번 J:상세주소 K:사이트건물명 L:이름 M:전화번호 N:a5-1 O:t41 P:b1-1 Q:c5-2 R:신재생 S:계약전력 T:도시가스 U:예상유형 V:실제kW W:천장고 X:포인트
          const gOff = spec.mode === 'building_detail_14' ? 14 : 13;
          rawBuildingCell = cellVal(r0, 2);
          sampleType = cellVal(r0, 3) || live?.sampleType || '본표본';
          mainUse = cellVal(r0, 4) || meta.mainUse || '';
          areaScale = cellVal(r0, 5) || meta.areaScale || '';
          sigungu = cellVal(r0, 6) || meta.sigungu || '';
          roadAddress = cellVal(r0, 7) || meta.roadAddress || '';
          jibunAddress = cellVal(r0, 8) || meta.jibunAddress || '';
          detailAddress = cellVal(r0, 9) || meta.detailAddress || '';
          siteBuildingName = cellVal(r0, 10) || meta.siteBuildingName || live?.entityName || '';
          contactName = cellVal(r0, 11) || meta.contact1Name || '';
          rawPhone = cellVal(r0, 12);
          const subMemo = spec.mode === 'building_detail_14' ? cellVal(r0, 13) : '';
          a51Cell = cellVal(r0, gOff);
          t41Cell = cellVal(r0, gOff + 1);
          b11Cell = cellVal(r0, gOff + 2);
          c52Cell = cellVal(r0, gOff + 3);
          renewCell = cellVal(r0, gOff + 4);
          sheetKwCell = cellVal(r0, gOff + 5);
          d21Cell = cellVal(r0, gOff + 6);
          sheetTypeCode = cellVal(r0, gOff + 7);
          sheetCeilCell = cellVal(r0, gOff + 9);
          const pointNote = cellVal(r0, gOff + 10);
          memo = [subMemo, pointNote].filter(Boolean).join(' · ');
        } else {
          // dual_tables 상단 건물 표: A:No B:UID C:건물명 D:표본구분 E:주용도 F:면적규모 G:도로명 H:지번 I:사이트건물명 J:이름 K:전화번호 L:메모 M:a5-1 N:t41 O:b1-1 P:c5-2 Q:신재생 R:계약전력 S:도시가스 T:예상유형 U:실제kW V:포인트
          rawBuildingCell = cellVal(r0, 2);
          sampleType = cellVal(r0, 3) || live?.sampleType || '본표본';
          mainUse = cellVal(r0, 4) || meta.mainUse || '';
          areaScale = cellVal(r0, 5) || meta.areaScale || '';
          roadAddress = cellVal(r0, 6) || meta.roadAddress || '';
          jibunAddress = cellVal(r0, 7) || meta.jibunAddress || '';
          siteBuildingName = cellVal(r0, 8) || meta.siteBuildingName || live?.entityName || '';
          contactName = cellVal(r0, 9) || meta.contact1Name || '';
          rawPhone = cellVal(r0, 10);
          memo = cellVal(r0, 11) || cellVal(r0, 21);
          a51Cell = cellVal(r0, 12);
          t41Cell = cellVal(r0, 13);
          b11Cell = cellVal(r0, 14);
          c52Cell = cellVal(r0, 15);
          renewCell = cellVal(r0, 16);
          sheetKwCell = cellVal(r0, 17);
          d21Cell = cellVal(r0, 18);
          sheetTypeCode = cellVal(r0, 19);
          sigungu = meta.sigungu || live?.sigungu || extractSigunguFromAddr(roadAddress) || extractSigunguFromAddr(jibunAddress);
        }

        const isReserveRow = /^예/.test(cellVal(r0, 0));
        const phone = formatNormalizedPhone(rawPhone || prev.phone || '');
        if ((spec.requirePhone || isReserveRow) && !phone) continue;

        if (/^[-─—없음]+$/.test(roadAddress)) roadAddress = '';
        if (/^[-─—없음]+$/.test(jibunAddress)) jibunAddress = '';
        if (/^[-─—없음]+$/.test(detailAddress)) detailAddress = '';

        const sido = meta.sido || live?.sido || normalizeSidoShort(roadAddress) || normalizeSidoShort(jibunAddress) || normalizeSidoShort(sigungu) || spec.defaultSido || '서울';
        if (sigungu) {
          sigungu = sigungu.replace(/^(?:서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충북|충남|전북|전남|경북|경남|제주)\s+/, '').trim();
        }
        if (!sigungu) {
          sigungu = extractSigunguFromAddr(roadAddress) || extractSigunguFromAddr(jibunAddress) || (spec.accountId === '700193' ? '노원구' : '');
        }
        const { buildingName, sq12BuildingName } = cleanSq12BuildingName(rawBuildingCell);
        const cleanSiteBName = sanitizeNoisySiteBuildingName(siteBuildingName);
        const effBldgName = buildingName ? `${buildingName} ${cleanSiteBName}`.trim() : cleanSiteBName;

        const quotaCode1 = MAIN_USE_CODE_MAP[mainUse] || '1001';
        const quotaCode2 = AREA_SCALE_CODE_MAP[areaScale] || '1001';
        const cellKey = `${sido}_${quotaCode1}_${quotaCode2}`;

        const expectedTypeCode = EXPECTED_TYPE_PRESETS[sheetTypeCode]
          ? sheetTypeCode
          : inferBuildingTypeCode({ mainUse, areaScale, sigungu, buildingName: effBldgName });
        const preset = EXPECTED_TYPE_PRESETS[expectedTypeCode] || EXPECTED_TYPE_PRESETS.G1;

        const a51Raw = a51Cell || preset.a51;
        const t41Raw = t41Cell || preset.t41;
        const b11Raw = b11Cell || preset.b11;
        const c52Raw = c52Cell || preset.c52;
        const renewableRaw = renewCell || preset.renew;
        const d21RawIn = d21Cell || preset.gas;
        const midM2 = AREA_SCALE_MID_M2[areaScale] || 4000;

        const a51Code = parseA51Code(a51Raw);
        const t41Codes = parseT41Codes(t41Raw);
        const { codes: b11Codes, hotWaterOnlyBoiler } = parseB11Spec(b11Raw);
        const { codes: c52Codes, zebCheckAfter2020 } = parseC52Spec(c52Raw);
        const t71Codes = parseT71Codes(renewableRaw);
        const hasGasEquip = b11Codes.some((c) => ['1', '2', '3', '5', '6'].includes(c));
        const d21UseGas = (d21RawIn.includes('사용한다') || hasGasEquip) ? '1' : '2';

        const actualGrossAreaM2 = Number(prev.actualGrossAreaM2) > 0 ? Number(prev.actualGrossAreaM2) : undefined;
        const parsedSheetKw = parseInt(String(sheetKwCell || '').replace(/[^0-9]/g, ''), 10);
        const contractPowerKw = (!actualGrossAreaM2 && Number.isFinite(parsedSheetKw) && parsedSheetKw >= 50)
          ? parsedSheetKw
          : computeRealisticContractPowerKw({
              uid,
              actualGrossAreaM2,
              estimatedGrossAreaM2: actualGrossAreaM2 || midM2,
              areaScale,
              expectedTypeCode,
              mainUse,
              b11Codes,
              d21UseGas
            });

        const isPublicOrSchool = ['SC', 'UN', 'PB', 'PS'].includes(expectedTypeCode)
          || /학교|대학|공공|청사|주민센터|행정복지|도서관|문화원|보건소/.test(`${mainUse} ${effBldgName}`);

        const parsedSheetCeil = parseFloat(String(sheetCeilCell || '').replace(/[^0-9.]/g, ''));
        const ceilPlan = await resolveHrcBuildingCeilingHeightM({
          slotData: {
            uid,
            mainUse,
            quotaCode1,
            buildingName,
            siteBuildingName: cleanSiteBName,
            sq12BuildingName,
            sido,
            sigungu,
            estimatedGrossAreaM2: midM2,
            ...(Number.isFinite(parsedSheetCeil) && parsedSheetCeil >= 2.5
              ? { ceilingHeightM: parsedSheetCeil.toFixed(1) }
              : {})
          },
          grossAreaM2: midM2
        });
        const ceilingHeightM = (Number.isFinite(parsedSheetCeil) && parsedSheetCeil >= 2.5)
          ? parsedSheetCeil.toFixed(1)
          : (ceilPlan?.value || prev.ceilingHeightM || '2.8');

        const livePct = live ? (parseInt(String(live.progress || '').replace(/\D/g, ''), 10) || 0) : 0;
        const isTapiDone = Boolean(live && (live.siteStatus === '완료' || livePct >= 100));
        const isDone = Boolean(
          isTapiDone ||
          meta.giftSigned ||
          prev.quotaStatus === 'completed' ||
          prev.status === '완료' ||
          prev.progress === '100%'
        );
        const resolvedProgress = isDone
          ? '100%'
          : ((live && live.progress && live.progress !== '0%') ? live.progress : (prev.progress || '0%'));
        const prevNonExcludedStatus = (prev.status && !/번호중복/.test(String(prev.status))) ? prev.status : '대기';
        const resolvedStatus = isDone
          ? '완료'
          : (livePct > 0 ? `진행중(${livePct}%)` : prevNonExcludedStatus);
        const resolvedQuotaStatus = isDone
          ? 'completed'
          : ((resolvedProgress !== '0%' && prev.quotaStatus === 'in_progress') ? 'in_progress' : 'ready');

        const seq = items.length + 1;
        const resolvedContact = contactName || prev.contactName || '';
        const finalParticipationCode = String(participationCode || prev.participationCode || '').trim();
        const hasPartCode = /^[A-Z]{3}-\d{3}-\d{3}$/i.test(finalParticipationCode);
        const cleanPrev = { ...prev };
        delete cleanPrev.phoneDuplicateWarning;

        items.push({
          ...cleanPrev,
          index: seq,
          seq,
          uid,
          ...(hasPartCode ? { participationCode: finalParticipationCode.toUpperCase() } : {}),
          selectionType: '선정',
          cellPriority: 1,
          cellKey,
          companyName: buildingName || siteBuildingName || `(${sigungu || sido} ${mainUse} #${uid})`,
          buildingName: buildingName || siteBuildingName || '',
          sq12BuildingName,
          siteBuildingName: siteBuildingName || buildingName || '',
          ceoName: resolvedContact || prev.giftSignerName || prev.ceoName || '관리소장',
          contactName: resolvedContact,
          phone,
          sampleType,
          industry: mainUse,
          mainUse,
          areaScale,
          estimatedGrossAreaM2: midM2,
          ceilingHeightM,
          sido,
          sigungu,
          roadAddress,
          jibunAddress,
          ...(detailAddress ? { detailAddress } : {}),
          address: buildFormattedAddress(sido, sigungu, roadAddress || jibunAddress),
          handledItems: mainUse,
          mainProducts: areaScale,
          lastContactStatus: live?.lastContactStatus || prev.lastContactStatus || '',
          contactCount: (live?.contactCount && live.contactCount !== '0') ? live.contactCount : (prev.contactCount || '0'),
          quotaCode1,
          quotaCode2,
          memo,
          expectedTypeCode,
          expectedTypeDesc: preset.desc,
          isPublicOrSchool,
          a51Raw,
          a51Code,
          t41Raw,
          t41Codes,
          b11Raw,
          b11Codes,
          hotWaterOnlyBoiler,
          c52Raw,
          c52Codes,
          zebCheckAfter2020,
          renewableRaw,
          t71Codes,
          contractPowerKw,
          d21Raw: d21UseGas === '1' ? '사용한다' : '사용하지 않는다',
          d21UseGas,
          guideFromSheet: true,
          surveyorId: spec.accountId,
          surveyorAccount: spec.accountId,
          surveyorName: spec.surveyorName,
          slotUrl: hasPartCode ? 'https://rpssurvey.hrcglobal.com/?qn=q260344L' : `https://tapi.hrcglobal.com/q260342/AnswerInfo4?pid=${uid}&page=1`,
          surveyUrl: hasPartCode ? 'https://rpssurvey.hrcglobal.com/?qn=q260344L' : `https://tapi.hrcglobal.com/q260342/Survey4?pid=${uid}&page=1`,
          siteStatus: isDone ? '완료' : (live?.siteStatus || prev.siteStatus || ''),
          ...(isDone ? { surveyCompleted: '완료' } : {}),
          ...(meta.giftSigned || prev.giftSigned ? { giftSigned: true } : {}),
          status: resolvedStatus,
          quotaStatus: resolvedQuotaStatus,
          progress: resolvedProgress
        });
      }

      // [Zero-Duplicate Phone Gate — AGENTS.md 대전제 #13] 동일 시트 내 중복 및 타 계정/시트 교차 중복 전화번호 사전 격리
      if (quotasDir && fs.existsSync(quotasDir) && items.length > 0) {
        const crossPhoneOwners = new Map();
        const currentUidSet = new Set(items.map(it => String(it.uid || '').trim()));
        const runtimeQuotasDir = path.join(path.dirname(quotasDir), 'runtime', 'quotas');
        const seenQuotaFiles = new Set();
        for (const qDir of [runtimeQuotasDir, quotasDir]) {
          if (!fs.existsSync(qDir)) continue;
          for (const qf of fs.readdirSync(qDir)) {
            if (!qf.startsWith('quota_hrc_energy') || !qf.endsWith('.json')) continue;
            if (spec.filePrefix && qf.startsWith(spec.filePrefix)) continue;
            if (seenQuotaFiles.has(qf)) continue;
            seenQuotaFiles.add(qf);
            try {
              const qRaw = JSON.parse(fs.readFileSync(path.join(qDir, qf), 'utf-8'));
              const qList = qRaw.data || qRaw.items || [];
              for (const row of qList) {
                const rUid = String(row?.uid || '').trim();
                if (!rUid || currentUidSet.has(rUid)) continue;
                const digits = String(row?.phone || '').replace(/\D/g, '');
                if (digits.length < 8) continue;
                const isRowActive =
                  row.quotaStatus !== 'excluded' && (
                    row.selectionType === '선정' ||
                    row.quotaStatus === 'completed' ||
                    row.status === '완료' ||
                    (row.progress && row.progress !== '0%')
                  );
                if (!isRowActive) continue;
                if (!crossPhoneOwners.has(digits)) {
                  const ownerAcc = qRaw.loginId || row.surveyorId || '';
                  const ownerName = qRaw.surveyorName || row.surveyorName || '';
                  const entName = row.buildingName || row.companyName || rUid;
                  crossPhoneOwners.set(digits, `${ownerAcc}${ownerName ? `(${ownerName})` : ''} [${rUid}] ${entName}`);
                }
              }
            } catch (_) {}
          }
        }

        const internalWinnerByPhone = new Map();
        for (const it of items) {
          const digits = String(it.phone || '').replace(/\D/g, '');
          if (digits.length < 8) continue;
          const isCompleted = it.quotaStatus === 'completed' || it.status === '완료';
          const cur = internalWinnerByPhone.get(digits);
          if (!cur || (!cur.isCompleted && isCompleted)) {
            internalWinnerByPhone.set(digits, { seq: it.seq, uid: it.uid, name: it.buildingName || it.companyName, isCompleted });
          }
        }

        for (const it of items) {
          const isCompleted = it.quotaStatus === 'completed' || it.status === '완료';
          if (isCompleted) continue;
          const digits = String(it.phone || '').replace(/\D/g, '');
          if (digits.length < 8) continue;
          const crossOwner = crossPhoneOwners.get(digits);
          const intWinner = internalWinnerByPhone.get(digits);
          const isIntDup = intWinner && intWinner.seq !== it.seq;
          if (crossOwner || isIntDup) {
            it.quotaStatus = 'excluded';
            it.status = '번호중복 제외(확인필요)';
            it.phoneDuplicateWarning = crossOwner
              ? `기존 조사 중복: ${crossOwner}`
              : `동일 탭 #${intWinner.seq}(${intWinner.name}) 중복`;
          }
        }
      }

      // 설문별 차등 목표 소요시간(예: 7분 05초 ~ 9분 55초) 층화·복잡도 배정 (전 슬롯 서로 다른 초 배정)
      if (Number.isFinite(spec.minLoiSec) && Number.isFinite(spec.maxLoiSec) && items.length > 0) {
        const minS = spec.minLoiSec;
        const maxS = spec.maxLoiSec;
        const span = Math.max(10, maxS - minS);
        const scored = items.map((it, idx) => {
          const complexity =
            (/10,000|30,000/.test(String(it.areaScale || '')) ? 0.35 : (/5,000/.test(String(it.areaScale || '')) ? 0.16 : 0)) +
            (it.d21UseGas === '1' ? 0.15 : 0) +
            (Array.isArray(it.t71Codes) && !it.t71Codes.includes('77') ? 0.10 : 0) +
            hashUidUnit(it.uid, 37) * 0.65;
          return { idx, uid: it.uid, complexity };
        }).sort((a, b) => a.complexity - b.complexity);

        const usedSecs = new Set();
        scored.forEach((entry, rankIdx) => {
          const it = items[entry.idx];
          const baseFrac = items.length === 1 ? 0.5 : (rankIdx + 0.18 + hashUidUnit(it.uid, 71) * 0.64) / items.length;
          let sec = Math.round(minS + Math.max(0, Math.min(1, baseFrac)) * span);
          while (usedSecs.has(sec) && sec < maxS) sec++;
          while (usedSecs.has(sec) && sec > minS) sec--;
          usedSecs.add(sec);
          it.targetLoiSec = sec;
          it.targetLoiMinutes = Number((sec / 60).toFixed(2));
          it.targetLoiLabel = `${Math.floor(sec / 60)}분 ${String(sec % 60).padStart(2, '0')}초`;
        });
      }

      const cellMap = new Map();
      for (const it of items) {
        const g = cellMap.get(it.cellKey) || {
          cellKey: it.cellKey,
          sido: it.sido,
          quotaCode1: it.quotaCode1,
          mainUse: it.mainUse,
          quotaCode2: it.quotaCode2,
          areaScale: it.areaScale,
          targetQuota: 0,
          selectedCount: 0,
          sampleCount: 0,
          diff: 0
        };
        g.sampleCount += 1;
        g.selectedCount += 1;
        g.targetQuota += 1;
        cellMap.set(it.cellKey, g);
      }

      const baseFileName = `${spec.filePrefix}_전체${items.length}개_선정${items.length}개`;
      const jsonPath = path.join(quotasDir, `${baseFileName}.json`);
      const xlsxOutPath = path.join(quotasDir, `${baseFileName}.xlsx`);

      for (const oldEntry of oldFiles) {
        if (oldEntry.file !== `${baseFileName}.json`) {
          try { fs.unlinkSync(path.join(oldEntry.dir, oldEntry.file)); } catch (_) {}
          const oldXlsx = oldEntry.file.replace(/\.json$/i, '.xlsx');
          try { if (fs.existsSync(path.join(oldEntry.dir, oldXlsx))) fs.unlinkSync(path.join(oldEntry.dir, oldXlsx)); } catch (_) {}
        }
      }

      const payload = {
        title: `2025년 기준 에너지총조사 [건물] - ${spec.accountId} (${spec.surveyorName} · 시트2 선정 ${items.length}건)`,
        type: 'HRC_ENERGY_BUILDING',
        surveyType: 'hrc_energy',
        googleSheetId: HRC_SHEET2_ID,
        googleSheetUrl: `${HRC_SHEET2_URL}#gid=${spec.gid}`,
        projectCode: '2026-89-0342C',
        projectName: '2025년 기준 에너지총조사 (건물)',
        surveyorId: spec.accountId,
        accountId: spec.accountId,
        surveyorName: spec.surveyorName,
        marketName: `에너지총조사_건물_시트2_${spec.accountId}_${spec.surveyorName}`,
        regionDesc: spec.regionDesc,
        count: items.length,
        totalCount: items.length,
        selectedCount: items.length,
        subCount: 0,
        backupCount: 0,
        updatedAt: new Date().toISOString(),
        cellQuotas: [...cellMap.values()],
        data: items,
        items
      };

      const excelRows = items.map((it) => ({
        '번호': it.seq,
        '선정구분': it.selectionType,
        'UID': it.uid,
        '건물명(SQ12)': it.sq12BuildingName,
        '이름': it.contactName,
        '전화번호': it.phone,
        '표본구분': it.sampleType,
        '주용도': it.mainUse,
        '면적규모': it.areaScale,
        '시도': it.sido,
        '시군구': it.sigungu,
        '도로명주소': it.roadAddress || '',
        '천장고(m)': it.ceilingHeightM || '',
        'A5-1(공조방식)': it.a51Raw,
        'T41(입점시설)': it.t41Raw,
        'B1-1(설비현황)': it.b11Raw,
        'C5-2(효율개선)': it.c52Raw,
        '신재생에너지': it.renewableRaw,
        '계약전력(kW)': it.contractPowerKw,
        'D2-1(도시가스)': it.d21Raw,
        '예상유형': it.expectedTypeCode,
        '조사원ID': it.surveyorAccount,
        '진행률': it.progress,
        '설문상태': it.quotaStatus
      }));
      const outWb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(outWb, XLSX.utils.json_to_sheet(excelRows), '건물쿼터');
      const xlsxBuf = XLSX.write(outWb, { type: 'buffer', bookType: 'xlsx' });

      if (writeSeedFiles) {
        fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2), 'utf-8');
        fs.writeFileSync(xlsxOutPath, xlsxBuf);
      } else {
        writeJsonAtomicSync(jsonPath, payload);
        writeBufferAtomicSync(xlsxOutPath, xlsxBuf);
      }

      results.push({
        campaignId: spec.campaignId,
        accountId: spec.accountId,
        sector: 'building',
        count: items.length,
        phoneCount: items.filter((x) => Boolean(x.phone)).length,
        completedCount: items.filter((x) => x.quotaStatus === 'completed').length,
        jsonFile: `${baseFileName}.json`
      });
    } else {
      // commercial (Survey2)
      for (let r0 = 3; r0 <= range.e.r; r0++) {
        const uid = cellVal(r0, 1);
        if (!/^3\d{5}$/.test(uid)) continue;
        const prev = prevMap.get(uid) || {};
        const meta = tapiCache[`${spec.accountId}:${uid}`] || {};
        const live = liveListMap.get(uid) || null;

        let companyName = '';
        let sampleType = '';
        let industryHint = '';
        let empScale = '';
        let tapiCeoName = '';
        let contactName = '';
        let rawPhone = '';
        let sido = '';
        let sigungu = '';
        let roadAddress = '';
        let jibunAddress = '';
        let detailAddress = '';
        let siteBuildingName = '';
        let participationCode = '';
        let sheetDept = '';

        if (spec.mode === 'commercial_cawi_16') {
          // [700199 상업공공] A:No B:UID C:사업체명 D:표본구분 E:종사자규모 F:시도 G:시군구 H:대표자 I:도로명주소 J:지번 K:상세주소 L:건물명 M:전화번호 N:참여번호 O:업종(쿼터1) P:이름(응답자) ... AA(26):응답부서(G)
          if (/^예/.test(cellVal(r0, 0))) continue; // 선정된 상단 20개만 대시보드에 적재 ([대체명단] 제외)
          companyName = cellVal(r0, 2) || meta.companyName || live?.entityName || '';
          sampleType = cellVal(r0, 3) || live?.sampleType || '본표본';
          empScale = cellVal(r0, 4) || meta.empScale || live?.scaleLabel || '5인 미만';
          sido = normalizeSidoShort(cellVal(r0, 5)) || meta.sido || live?.sido || spec.defaultSido || '인천';
          sigungu = cellVal(r0, 6) || meta.sigungu || live?.sigungu || '서해구';
          tapiCeoName = cellVal(r0, 7) || meta.ceoName || '';
          roadAddress = cellVal(r0, 8) || meta.roadAddress || '';
          jibunAddress = cellVal(r0, 9) || meta.jibunAddress || '';
          detailAddress = cellVal(r0, 10) || meta.detailAddress || '';
          siteBuildingName = cellVal(r0, 11) || meta.siteBuildingName || '';
          rawPhone = cellVal(r0, 12);
          participationCode = cellVal(r0, 13);
          industryHint = cellVal(r0, 14) || meta.tapiIndustry || '';
          contactName = cellVal(r0, 15) || meta.contact1Name || '';
          sheetDept = cellVal(r0, 26);
        } else if (spec.mode === 'commercial_only') {
          const isLee701498 = spec.accountId === '701498';
          companyName = cellVal(r0, 2) || meta.companyName || live?.entityName || '';
          sampleType = cellVal(r0, 3) || live?.sampleType || '본표본';
          industryHint = cellVal(r0, 4) || meta.tapiIndustry || '';
          empScale = cellVal(r0, 5) || meta.empScale || live?.scaleLabel || '5인 미만';
          sido = normalizeSidoShort(cellVal(r0, 6)) || meta.sido || live?.sido || spec.defaultSido || '서울';
          sigungu = cellVal(r0, 7) || meta.sigungu || live?.sigungu || '';
          contactName = cellVal(r0, 8) || meta.contact1Name || '';
          rawPhone = cellVal(r0, isLee701498 ? 10 : 9);

          if (spec.accountId === '701502') {
            tapiCeoName = cellVal(r0, 11) || meta.ceoName || '';
            roadAddress = cellVal(r0, 12) || meta.roadAddress || '';
            jibunAddress = cellVal(r0, 13) || meta.jibunAddress || '';
            detailAddress = cellVal(r0, 14) || meta.detailAddress || '';
            siteBuildingName = cellVal(r0, 15) || meta.siteBuildingName || '';
          } else if (spec.accountId === '701500') {
            tapiCeoName = cellVal(r0, 12) || meta.ceoName || '';
            roadAddress = cellVal(r0, 13) || meta.roadAddress || '';
            jibunAddress = meta.jibunAddress || '';
            detailAddress = cellVal(r0, 14) || meta.detailAddress || '';
            siteBuildingName = meta.siteBuildingName || '';
          } else {
            tapiCeoName = meta.ceoName || '';
            roadAddress = meta.roadAddress || '';
            jibunAddress = meta.jibunAddress || '';
            detailAddress = meta.detailAddress || '';
            siteBuildingName = meta.siteBuildingName || '';
          }
        } else if (spec.mode === 'commercial_lodging') {
          // [701501 숙박] A:No B:UID C:사업체명 D:표본구분 E:종사자규모 F:시도 G:시군구 H:대표자 I:도로명주소 J:지번 K:상세주소 L:건물명 M:전화번호 N:최종접촉 O:메모 P:이름(응답자)
          // [701500 숙박] A:No B:UID C:사업체명 D:표본구분 E:종사자규모 F:시도 G:시군구 H:대표자 I:도로명주소 J:지번 K:상세주소 L:건물명 M:전화번호 N:메모 O:이름(응답자)
          const contactColIdx = spec.accountId === '701501' ? 15 : 14;
          companyName = cellVal(r0, 2) || meta.companyName || live?.entityName || '';
          sampleType = cellVal(r0, 3) || live?.sampleType || '본표본';
          empScale = cellVal(r0, 4) || meta.empScale || live?.scaleLabel || '5인 미만';
          sido = normalizeSidoShort(cellVal(r0, 5)) || meta.sido || live?.sido || spec.defaultSido || '서울';
          sigungu = cellVal(r0, 6) || meta.sigungu || live?.sigungu || '';
          tapiCeoName = cellVal(r0, 7) || meta.ceoName || '';
          roadAddress = cellVal(r0, 8) || meta.roadAddress || '';
          jibunAddress = cellVal(r0, 9) || meta.jibunAddress || '';
          detailAddress = cellVal(r0, 10) || meta.detailAddress || '';
          siteBuildingName = cellVal(r0, 11) || meta.siteBuildingName || '';
          rawPhone = cellVal(r0, 12);
          contactName = cellVal(r0, contactColIdx) || meta.contact1Name || '';
          industryHint = '12 숙박업';
        } else {
          // dual_tables 하단 사업체 표: A:No B:UID C:사업체명 D:표본구분 E:종사자규모 F:대표자 G:도로명 H:지번 I:상세주소 J:사이트건물명 K:이름 L:전화번호
          companyName = cellVal(r0, 2) || meta.companyName || live?.entityName || '';
          sampleType = cellVal(r0, 3) || live?.sampleType || '본표본';
          empScale = cellVal(r0, 4) || meta.empScale || live?.scaleLabel || '5인 미만';
          tapiCeoName = cellVal(r0, 5) || meta.ceoName || '';
          roadAddress = cellVal(r0, 6) || meta.roadAddress || '';
          jibunAddress = cellVal(r0, 7) || meta.jibunAddress || '';
          detailAddress = cellVal(r0, 8) || meta.detailAddress || '';
          siteBuildingName = cellVal(r0, 9) || meta.siteBuildingName || '';
          contactName = cellVal(r0, 10) || meta.contact1Name || '';
          rawPhone = cellVal(r0, 11);
          industryHint = meta.tapiIndustry || '';
          sido = normalizeSidoShort(cellVal(r0, 15)) || meta.sido || live?.sido || spec.defaultSido || '서울';
          sigungu = cellVal(r0, 16) || meta.sigungu || live?.sigungu || extractSigunguFromAddr(roadAddress || jibunAddress);
        }

        const isReserveRow = /^예/.test(cellVal(r0, 0));
        const phone = formatNormalizedPhone(rawPhone || prev.phone || '');
        if ((spec.requirePhone || isReserveRow) && !phone) continue;
        if (!sigungu) sigungu = extractSigunguFromAddr(roadAddress || jibunAddress);

        const resolvedContact = contactName || prev.contactName || tapiCeoName || '';
        const isCeoRespondent = Boolean(
          sheetDept === '대표자' ||
          (tapiCeoName && resolvedContact && (
            tapiCeoName.trim() === resolvedContact.trim() ||
            tapiCeoName.split(',')[0].trim() === resolvedContact.trim()
          ))
        );
        const inferredGender = resolvedContact
          ? (/[희숙자영미선정연진아경혜란애옥분순림]$/.test(resolvedContact.trim()) ? '여' : '남')
          : '';

        const prof = buildCommercialQuotaProfile({
          uid,
          companyName,
          industryHint,
          empScale,
          detailAddress,
          siteBuildingName,
          respondentGender: prev.respondentGender || inferredGender
        });

        const livePct = live ? (parseInt(String(live.progress || '').replace(/\D/g, ''), 10) || 0) : 0;
        const isTapiDone = Boolean(live && (live.siteStatus === '완료' || livePct >= 100));
        const isDone = Boolean(
          isTapiDone ||
          meta.giftSigned ||
          prev.quotaStatus === 'completed' ||
          prev.status === '완료' ||
          prev.progress === '100%'
        );
        const resolvedProgress = isDone
          ? '100%'
          : ((live && live.progress && live.progress !== '0%') ? live.progress : (prev.progress || '0%'));
        const resolvedStatus = isDone
          ? '완료'
          : (livePct > 0 ? `진행중(${livePct}%)` : (prev.status || '대기'));
        const resolvedQuotaStatus = isDone ? 'completed' : 'ready';

        const seq = items.length + 1;
        const resolvedDepartmentName = isCeoRespondent
          ? '대표자'
          : ((sheetDept && sheetDept !== '대표자') ? sheetDept : prof.departmentName);

        items.push({
          ...prev,
          index: seq,
          seq,
          energySector: 'commercial',
          selectionType: '선정',
          cellPriority: 1,
          cellKey: `${sampleType} · ${empScale}`,
          uid,
          companyName,
          buildingName: companyName,
          sq12BuildingName: `A7:${prof.ksic2}(${prof.ksicLabel})`,
          tapiCeoName: tapiCeoName || resolvedContact,
          ceoName: resolvedContact,
          contactName: resolvedContact,
          respondentGender: prev.respondentGender || inferredGender,
          isCeoRespondent,
          respondentRole: isCeoRespondent ? '대표자' : '직원',
          phone,
          sampleType,
          empScale,
          areaScale: `${prof.areaM2.toLocaleString()}㎡ (${empScale})`,
          sido,
          sigungu,
          roadAddress,
          jibunAddress,
          detailAddress,
          siteBuildingName,
          mainUse: prof.mainUse,
          industry: prof.ksicLabel,
          ksic2: prof.ksic2,
          ksicLabel: prof.ksicLabel,
          isBuildingManager: prof.isBuildingManager,
          totalBuildings: prof.totalBuildings,
          fullUseBuildings: prof.fullUseBuildings,
          areaM2: prof.areaM2,
          estimatedGrossAreaM2: prof.areaM2,
          totalEmp: prof.totalEmp,
          regularEmp: prof.regularEmp,
          otherEmp: prof.otherEmp,
          maleRegular: prof.maleRegular,
          maleOther: prof.maleOther,
          maleTotal: prof.maleTotal,
          workMonths: prof.workMonths,
          closedDays: prof.closedDays,
          workDayCode: prof.workDayCode,
          weekdayStart: prof.weekdayStart,
          weekdayEnd: prof.weekdayEnd,
          weekendStart: prof.weekendStart,
          weekendEnd: prof.weekendEnd,
          heatingRatio: prof.heatingRatio,
          coolingRatio: prof.coolingRatio,
          useCooking: prof.useCooking,
          cookingFacilityLabel: prof.cookingFacilityLabel,
          cookingGasDevices: prof.cookingGasDevices,
          useCityGas: prof.useCityGas,
          d21UseGas: prof.d21UseGas,
          d21Raw: prof.d21Raw,
          annualKwhPerM2: prof.annualKwhPerM2,
          annualElecKwh: prof.annualElecKwh,
          annualGasNm3: prof.annualGasNm3,
          elecHeatPct: prof.elecHeatPct,
          elecCoolPct: prof.elecCoolPct,
          elecPowerPct: prof.elecPowerPct,
          elecLightPct: prof.elecLightPct,
          elecEtcPct: prof.elecEtcPct,
          elecEtcLabel: prof.elecEtcLabel,
          repSpaceName: prof.repSpaceName,
          repSpaceAvgM2: prof.repSpaceAvgM2,
          repSpaceRatio: prof.repSpaceRatio,
          ledCount: prof.ledCount,
          fluorescentCount: prof.fluorescentCount,
          halogenCount: prof.halogenCount,
          b6Codes: prof.b6Codes,
          departmentName: resolvedDepartmentName,
          a51Code: '3',
          b11Codes: ['4'],
          b11Raw: prof.b11Raw,
          t41Codes: prof.t41Codes,
          c52Raw: prof.c52Raw,
          c52Codes: prof.c52Codes,
          renewableRaw: prof.renewableRaw,
          t71Codes: prof.t71Codes,
          expectedTypeCode: prof.expectedTypeCode,
          contractPowerKw: prof.contractPowerKw,
          surveyorId: spec.accountId,
          surveyorAccount: spec.accountId,
          surveyorName: spec.surveyorName,
          ...(participationCode || prev.participationCode ? { participationCode: participationCode || prev.participationCode } : {}),
          slotUrl: (participationCode || prev.participationCode)
            ? 'https://rpssurvey.hrcglobal.com/?qn=q260344L'
            : `https://tapi.hrcglobal.com/q260342/AnswerInfo2?pid=${uid}&page=1`,
          surveyUrl: (participationCode || prev.participationCode)
            ? 'https://rpssurvey.hrcglobal.com/?qn=q260344L'
            : `https://tapi.hrcglobal.com/q260342/Survey2?pid=${uid}&page=1`,
          siteStatus: isDone ? '완료' : (live?.siteStatus || prev.siteStatus || '진행전'),
          progress: resolvedProgress,
          lastContactStatus: live?.lastContactStatus || prev.lastContactStatus || '',
          contactCount: (live?.contactCount && live.contactCount !== '0') ? live.contactCount : (prev.contactCount || '0'),
          ...(isDone ? { surveyCompleted: '완료' } : {}),
          ...(meta.giftSigned || prev.giftSigned ? { giftSigned: true } : {}),
          status: resolvedStatus,
          quotaStatus: resolvedQuotaStatus
        });
      }

      if (Number.isFinite(spec.minLoiSec) && Number.isFinite(spec.maxLoiSec) && items.length > 0) {
        const minS = spec.minLoiSec;
        const maxS = spec.maxLoiSec;
        const span = Math.max(10, maxS - minS);
        const scored = items.map((it, idx) => {
          const complexity =
            (Number(it.totalEmp) >= 100 ? 0.28 : (Number(it.totalEmp) >= 50 ? 0.16 : 0)) +
            (it.useCityGas ? 0.18 : 0) +
            hashUidUnit(it.uid, 37) * 0.65;
          return { idx, uid: it.uid, complexity };
        }).sort((a, b) => a.complexity - b.complexity);

        const usedSecs = new Set();
        scored.forEach((entry, rankIdx) => {
          const it = items[entry.idx];
          const baseFrac = items.length === 1 ? 0.5 : (rankIdx + 0.18 + hashUidUnit(it.uid, 71) * 0.64) / items.length;
          let sec = Math.round(minS + Math.max(0, Math.min(1, baseFrac)) * span);
          while (usedSecs.has(sec) && sec < maxS) sec++;
          while (usedSecs.has(sec) && sec > minS) sec--;
          usedSecs.add(sec);
          it.targetLoiSec = sec;
          it.targetLoiMinutes = Number((sec / 60).toFixed(2));
          it.targetLoiLabel = `${Math.floor(sec / 60)}분 ${String(sec % 60).padStart(2, '0')}초`;
        });
      }

      const baseFileName = `${spec.filePrefix}_전체${items.length}개`;
      const jsonPath = path.join(quotasDir, `${baseFileName}.json`);
      const xlsxOutPath = path.join(quotasDir, `${baseFileName}.xlsx`);

      for (const oldEntry of oldFiles) {
        if (oldEntry.file !== `${baseFileName}.json`) {
          try { fs.unlinkSync(path.join(oldEntry.dir, oldEntry.file)); } catch (_) {}
          const oldXlsx = oldEntry.file.replace(/\.json$/i, '.xlsx');
          try { if (fs.existsSync(path.join(oldEntry.dir, oldXlsx))) fs.unlinkSync(path.join(oldEntry.dir, oldXlsx)); } catch (_) {}
        }
      }

      const payload = {
        type: 'HRC_ENERGY_COMMERCIAL',
        surveyType: 'hrc_energy',
        energySector: 'commercial',
        googleSheetId: HRC_SHEET2_ID,
        googleSheetUrl: `${HRC_SHEET2_URL}#gid=${spec.gid}`,
        loginId: spec.accountId,
        surveyorName: spec.surveyorName,
        regionDesc: spec.regionDesc,
        totalCount: items.length,
        selectedCount: items.length,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
        data: items,
        items
      };

      const excelRows = items.map((it) => ({
        '번호': it.seq,
        'UID': it.uid,
        '사업체명': it.companyName,
        '대표자(TAPI)': it.tapiCeoName || '',
        '이름(응답자)': it.contactName || '',
        '전화번호': it.phone || '',
        '표본구분': it.sampleType || '',
        '종사자규모': it.empScale || '',
        '업종구분': it.mainUse || '',
        '표준산업분류(A7)': `${it.ksic2} (${it.ksicLabel})`,
        '관리주체': it.isBuildingManager ? '1.건물관리주체' : '2.호실입주업체',
        '이용면적(㎡)': it.areaM2,
        '총종사자(명)': it.totalEmp,
        '취사여부(B3)': it.useCooking ? `취사함(${it.cookingFacilityLabel || '조리실'})` : '취사안함',
        '예상계약전력(kW)': it.contractPowerKw,
        '시도': it.sido || '',
        '시군구': it.sigungu || '',
        '도로명주소': it.roadAddress || '',
        '상세주소': it.detailAddress || '',
        '진행률': it.progress || '0%',
        '설문상태': it.quotaStatus || 'ready'
      }));
      const outWb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(outWb, XLSX.utils.json_to_sheet(excelRows), '상업공공사업체쿼터');
      const xlsxBuf = XLSX.write(outWb, { type: 'buffer', bookType: 'xlsx' });

      if (writeSeedFiles) {
        fs.writeFileSync(jsonPath, JSON.stringify(payload, null, 2), 'utf-8');
        fs.writeFileSync(xlsxOutPath, xlsxBuf);
      } else {
        writeJsonAtomicSync(jsonPath, payload);
        writeBufferAtomicSync(xlsxOutPath, xlsxBuf);
      }

      results.push({
        campaignId: spec.campaignId,
        accountId: spec.accountId,
        sector: 'commercial',
        count: items.length,
        phoneCount: items.filter((x) => Boolean(x.phone)).length,
        completedCount: items.filter((x) => x.quotaStatus === 'completed').length,
        jsonFile: `${baseFileName}.json`
      });
    }
  }

  return results;
}

const isDirectCli = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isDirectCli) {
  (async () => {
    const skipListSync = process.argv.includes('--no-list-sync');
    console.log(`📥 구글 시트2(${HRC_SHEET2_ID}) 최신 데이터 다운로드 및 시드 파일 생성 중...`);
    const xlsxPath = await downloadHrcSheet2Xlsx();
    const res = await importHrcSheet2Quotas(xlsxPath, {
      syncTapiStatus: !skipListSync,
      refreshAnswerInfo: true,
      writeSeedFiles: true
    });
    console.log('\n✅ [시트2 9개 캠페인 쿼터 JSON + XLSX 시드 생성 완료]');
    console.table(res);
  })().catch((err) => {
    console.error('❌ 시트2 쿼터 빌드 오류:', err);
    process.exit(1);
  });
}
