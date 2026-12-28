/**
 * [KMAC 2027년 한국산업의브랜드파워(K-BPI) 조사]
 * 실시간 응답 내역 요약 빌더 및 CAPI 서버 저장 응답(PREV_DATA) 읽기 전용 복원 유틸리티
 */
import { KBPI_230_CODEBOOK } from '../config/kbpi-230-codebook.js';
import { areKbpiBrandsColloquiallyEquivalent } from '../config/kbpi-spoken-brand-normalizer.js';
import { extractKbpiAdjectiveStem } from '../config/kbpi-industry-adjectives.js';
import {
  resolveKbpiZqAnswers,
  Q3_RECOMMEND_REASON_POOLS,
  KBPI_DIAG_OPEN_TEXT_POOL
} from '../engine/kmac-kbpi-runner.js';
import { loginAndEnterKbpiCapiList } from '../engine/kmac-kbpi-scraper.js';
import { KBPI_DEFAULT_LOGIN_ID, normalizeCategoryConfigs } from './kmac-kbpi-sheet-sync.js';
import { launchChromium } from './chromium-launcher.js';

export const ZQ_OPTION_LABELS = {
  ZQ1: { '1': '10대', '2': '20대', '3': '30대', '4': '40대', '5': '50대' },
  ZQ2: { '1': '중졸 이하', '2': '고졸 이하', '3': '중/고등학생', '4': '대학생', '5': '대졸', '6': '대학원 재학/졸업' },
  ZQ3: {
    '1': '농업/어업/임업', '2': '자영업', '3': '사무직', '4': '판매/서비스직', '5': '관리직',
    '6': '생산직', '7': '전문직', '8': '기술직', '9': '중/고등학생', '10': '대학생',
    '11': '주부', '12': '무직', '13': '기타'
  },
  ZQ4: { '1': '200만원 미만', '2': '200~399만원', '3': '400~599만원', '4': '600~799만원', '5': '800만원 이상' },
  ZQ5: { '1': '미혼', '2': '기혼', '3': '기타(이혼/사별/별거)', '4': '비혼' },
  ZQ5_1: { '1': '1명(본인)', '2': '2명', '3': '3명', '4': '4명', '5': '5명 이상' },
  ZQ5_2: { '1': '1명', '2': '2명', '3': '3명', '4': '4명 이상', '5': '해당사항 없음' },
  ZQ6: { '1': '있다', '2': '없다' }
};

export const Q3_ATTITUDE_LABELS = {
  '1': '전혀 모름',
  '2': '이름만 앎',
  '3': '가치 있는',
  '4': '흔히 구입/이용',
  '5': '가장 선호'
};

export const Q41_FACTOR_LABELS = {
  '1': '브랜드 충성 (애착·자부심)',
  '2': '품질/성능 우수',
  '3': '합리적 가격 (가성비)',
  '4': '디자인/스타일',
  '5': '광고/프로모션',
  '6': '주변 추천/평판',
  '7': '기타',
  '8': '이용/접근 편리성',
  '9': '기업 신뢰/이미지'
};

export const DQ1_CHANNEL_LABELS = {
  '1': 'TV/라디오',
  '2': '온라인 커뮤니티(카페, 블로그 등)',
  '3': '소셜미디어(X, 인스타그램, 유튜브 등)',
  '4': '포털사이트 검색',
  '5': '주변 지인(가족, 친구, 동료 등)',
  '6': '신문/잡지/카탈로그',
  '7': '매장 방문/옥외광고',
  '8': '온라인 쇼핑몰/앱 리뷰',
  '9': '생성형 AI',
  '10': '기타'
};

const KNOWN_Q3_REASON_SET = new Set([
  ...(Q3_RECOMMEND_REASON_POOLS?.positive || []),
  ...(Q3_RECOMMEND_REASON_POOLS?.neutral || []),
  ...(KBPI_DIAG_OPEN_TEXT_POOL || [])
].map(s => String(s || '').trim()).filter(Boolean));

function normBrandCmp(s = '') {
  return String(s || '')
    .replace(/브랜드$/g, '')
    .replace(/[\s()[\]{}·•,./'"`’‘“”_-]+/g, '')
    .toLowerCase()
    .trim();
}

function unwrapSavedScalar(v) {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
    return String(v).trim();
  }
  if (typeof v === 'object') {
    return String(v.TEXT_1 ?? v.RESPONSE ?? v.VALUE ?? v['1'] ?? v.RADIO ?? '').trim();
  }
  return '';
}

export function resolveOfficialBrandLabel(industryKey = '', rawBrand = '', unaidedFirstOrList = '') {
  const tb = String(rawBrand ?? '').trim();
  if (!tb) return { brandName: '', brandCode: '' };
  if (tb === '없음' || tb === '99' || tb === '999') {
    return { brandName: '없음', brandCode: tb === '없음' ? '' : tb };
  }
  if (/^ETC(\d+)$/i.test(tb)) {
    const idxNum = Math.max(1, parseInt(tb.replace(/\D/g, ''), 10) || 1);
    const unaidedArr = Array.isArray(unaidedFirstOrList)
      ? unaidedFirstOrList
      : (unaidedFirstOrList ? [String(unaidedFirstOrList)] : []);
    const matchedUnaided = unaidedArr[idxNum - 1] || unaidedArr[0] || '';
    return {
      brandName: matchedUnaided ? `${matchedUnaided} (문항1 상기 #${idxNum})` : `문항1 최초상기 입력 브랜드 (${tb})`,
      brandCode: tb
    };
  }
  const ik = String(industryKey || '').trim();
  const entry = KBPI_230_CODEBOOK[ik];
  if (/^\d+$/.test(tb) && entry?.brands?.[tb]) {
    return {
      brandName: entry.brands[tb],
      brandCode: tb
    };
  }
  return { brandName: tb, brandCode: '' };
}

/**
 * CAPI PREV_DATA 내 KBPI_Q3--{ik} 저장 객체에서 평가 열(1열~6열)별
 * - 문항 3-12 떠오르는 이미지(형용사)
 * - 평가 브랜드명, 10번 만족도, 11번 평소 태도, 6-1 추천사유, 13번 구입경험을 정밀 복원
 */
export function parseKbpiQ3SavedObject({
  q3Obj = {},
  qoQ3Meta = null,
  industryKey = '',
  q1Brands = [],
  q2Obj = {}
} = {}) {
  const rawKeys = (q3Obj && typeof q3Obj === 'object') ? Object.keys(q3Obj) : [];
  if (rawKeys.length === 0) {
    return {
      q3HasSavedData: false,
      q3Cols: [],
      q3Adjectives: [],
      q3Summary: '',
      col1ExpCode: ''
    };
  }

  const ik = String(industryKey || '').trim();
  const codebookBrands = KBPI_230_CODEBOOK[ik]?.brands || {};
  const officialBrandNorms = new Set(
    Object.values(codebookBrands).map(normBrandCmp).filter(Boolean)
  );
  q1Brands.forEach((b) => {
    const nb = normBrandCmp(b);
    if (nb) officialBrandNorms.add(nb);
  });

  const q2CheckedBrands = Object.keys(q2Obj || {})
    .filter(k => /^\d+$/.test(k) && k !== '99' && k !== '999' && q2Obj[k])
    .sort((a, b) => Number(a) - Number(b))
    .map(k => codebookBrands[k] || '')
    .filter(Boolean);

  const candidateColBrands = [];
  const seenCandNorms = new Set();
  for (const b of [...(q1Brands || []), ...q2CheckedBrands]) {
    const nb = normBrandCmp(b);
    if (!nb || seenCandNorms.has(nb)) continue;
    seenCandNorms.add(nb);
    candidateColBrands.push(b);
  }

  // Q3_<a>_<b> 키에서 colFirst(열_행 vs 행_열) 방향 자동 판별 (기본: Q3_<열>_<행>)
  let colFirstVotes = 0;
  let rowFirstVotes = 0;
  for (const k of rawKeys) {
    const m = k.match(/^(?:KBPI_)?Q3_(\d+)_(\d+)$/i) || k.match(/^(\d+)_(\d+)$/);
    if (!m) continue;
    const a = Number(m[1]);
    const b = Number(m[2]);
    if (a <= 6 && b >= 7) colFirstVotes++;
    else if (a >= 7 && b <= 6) rowFirstVotes++;
  }
  const isColFirst = colFirstVotes >= rowFirstVotes;

  const byCol = new Map();
  const headerByCol = new Map();
  const explicitAdjByCol = new Map();
  const explicitReasonByCol = new Map();

  const ensureCol = (c) => {
    if (!byCol.has(c)) byCol.set(c, []);
    return byCol.get(c);
  };

  for (const k of rawKeys) {
    const val = unwrapSavedScalar(q3Obj[k]);
    if (!val) continue;

    const hdrMatch = k.match(/^(?:KBPI_)?(?:Q3_)?(?:BRAND|HEADER|H|COL|SELECT)_?(\d+)$/i);
    if (hdrMatch) {
      const c = Number(hdrMatch[1]);
      if (c >= 1 && c <= 6) {
        headerByCol.set(c, val);
        ensureCol(c);
      }
      continue;
    }

    const adjKeyMatch =
      k.match(/^(?:KBPI_)?(?:Q3_)?(?:IMG|IMAGE|ADJ|WORD)_?(\d+)$/i) ||
      k.match(/^(?:KBPI_)?Q3_(\d+)_(?:IMG|IMAGE|ADJ|WORD)$/i);
    if (adjKeyMatch) {
      const c = Number(adjKeyMatch[1]);
      if (c >= 1 && c <= 6) {
        explicitAdjByCol.set(c, val);
        ensureCol(c);
      }
      continue;
    }

    const rsnKeyMatch =
      k.match(/^(?:KBPI_)?(?:Q3_)?REASON_?(\d+)$/i) ||
      k.match(/^(?:KBPI_)?Q3_(\d+)_REASON$/i);
    if (rsnKeyMatch) {
      const c = Number(rsnKeyMatch[1]);
      if (c >= 1 && c <= 6) {
        explicitReasonByCol.set(c, val);
        ensureCol(c);
      }
      continue;
    }

    const pairMatch = k.match(/^(?:KBPI_)?Q3_(\d+)_(\d+)$/i) || k.match(/^(\d+)_(\d+)$/);
    if (pairMatch) {
      const n1 = Number(pairMatch[1]);
      const n2 = Number(pairMatch[2]);
      const col = isColFirst ? n1 : n2;
      const row = isColFirst ? n2 : n1;
      if (col >= 1 && col <= 6) {
        if (row === 0) {
          headerByCol.set(col, val);
          ensureCol(col);
        } else {
          ensureCol(col).push({ row, key: k, val });
        }
      }
    }
  }

  // QO HTML 메타데이터가 존재하는 경우 우선 반영
  if (qoQ3Meta && typeof qoQ3Meta === 'object') {
    (qoQ3Meta.adjKeys || []).forEach((ak, idx) => {
      const v = unwrapSavedScalar(q3Obj[ak]);
      if (v) {
        explicitAdjByCol.set(idx + 1, v);
        ensureCol(idx + 1);
      }
    });
    (qoQ3Meta.reasonKeys || []).forEach((rk, idx) => {
      const v = unwrapSavedScalar(q3Obj[rk]);
      if (v) {
        explicitReasonByCol.set(idx + 1, v);
        ensureCol(idx + 1);
      }
    });
    (qoQ3Meta.headerKeys || []).forEach((hk, idx) => {
      const v = unwrapSavedScalar(q3Obj[hk]);
      if (v) {
        headerByCol.set(idx + 1, v);
        ensureCol(idx + 1);
      }
    });
  }

  const isReasonPhrase = (txt = '', rowNum = 0) => {
    const s = String(txt || '').trim();
    if (!s) return false;
    if (KNOWN_Q3_REASON_SET.has(s)) return true;
    // 12번(또는 확장 15·16번) 행은 떠오르는 이미지(형용사) 행이므로 '~해서.' 어투라도 사유로 오분류하지 않음
    if (rowNum >= 11) return false;
    if (rowNum >= 6 && rowNum <= 9 && s.length >= 4) return true;
    return s.length >= 6 && /\s/.test(s) && /(해서|아서|어서|가서|라서|여서|있어서|없어서|봐서|줘서|많아서|좋아서|편해서|느껴서|기\s*때문|때문에|함|음|임|다|요)\s*[.!]?$/.test(s);
  };

  const sortedCols = Array.from(byCol.keys()).sort((a, b) => a - b);
  const q3Cols = [];

  for (const col of sortedCols) {
    const entries = (byCol.get(col) || []).sort((a, b) => a.row - b.row);
    const byRow = new Map(entries.map(e => [e.row, e.val]));
    const maxRow = entries.length > 0 ? entries[entries.length - 1].row : 0;

    // 1) 열 브랜드명 복원
    let resolvedBrand = '';
    const rawHdr = headerByCol.get(col) || '';
    if (rawHdr && !/^(없음|해당\s*없음|더\s*이상\s*없음|99|999)$/.test(rawHdr)) {
      const { brandName } = resolveOfficialBrandLabel(ik, rawHdr, q1Brands);
      resolvedBrand = String(brandName || '').replace(/\s*\(문항1 상기 #\d+\)$/, '').trim();
    } else if (entries[0] && entries[0].row === 1 && entries.length >= 13 && (/^ETC\d+$/i.test(entries[0].val) || officialBrandNorms.has(normBrandCmp(entries[0].val)))) {
      const { brandName } = resolveOfficialBrandLabel(ik, entries[0].val, q1Brands);
      resolvedBrand = String(brandName || '').replace(/\s*\(문항1 상기 #\d+\)$/, '').trim();
    }
    if (!resolvedBrand && candidateColBrands[col - 1]) {
      resolvedBrand = candidateColBrands[col - 1];
    }

    // 2) 문항 3-12 떠오르는 이미지(형용사) 및 6-1 추천사유 분리 추출 (행 번호 우선 + 다중 어투 호환)
    let adjective = explicitAdjByCol.get(col) || '';
    let reason = explicitReasonByCol.get(col) || '';

    const textEntries = entries.filter((e) => {
      const v = e.val;
      if (!v || /^\d+$/.test(v) || /^ETC\d+$/i.test(v)) return false;
      if (/^(없음|해당\s*없음|더\s*이상\s*없음)$/.test(v)) return false;
      if (e.row <= 1 && officialBrandNorms.has(normBrandCmp(v))) return false;
      return true;
    });

    if (!adjective || !reason) {
      if (textEntries.length >= 2) {
        // 6-1 추천사유(앞쪽 행)와 12 연상 형용사(뒤쪽 행)가 모두 존재하는 확장 템플릿
        const knownRsnIdx = textEntries.findIndex(te => KNOWN_Q3_REASON_SET.has(te.val));
        if (knownRsnIdx >= 0) {
          if (!reason) reason = textEntries[knownRsnIdx].val;
          const rest = textEntries.filter((_, i) => i !== knownRsnIdx);
          if (!adjective && rest.length > 0) adjective = rest[rest.length - 1].val;
        } else {
          if (!reason) reason = textEntries[0].val;
          if (!adjective) adjective = textEntries[textEntries.length - 1].val;
        }
      } else if (textEntries.length === 1) {
        const only = textEntries[0];
        if (only.row >= 10 || (maxRow <= 14 && !KNOWN_Q3_REASON_SET.has(only.val)) || !isReasonPhrase(only.val, only.row)) {
          if (!adjective) adjective = only.val;
        } else if (!reason) {
          reason = only.val;
        }
      }
    }

    // 3) 만족도(10번) · 평소 태도(11번) · 이용경험(13번) 복원
    const qoSatKey = qoQ3Meta?.satKeys?.[col - 1];
    const qoAttKey = qoQ3Meta?.attKeys?.[col - 1];
    const qoExpKey = qoQ3Meta?.expKeys?.[col - 1];

    const expCode = (qoExpKey ? unwrapSavedScalar(q3Obj[qoExpKey]) : '') ||
      (maxRow >= 13 ? (byRow.get(maxRow) || '') : '');
    const sat = (qoSatKey ? unwrapSavedScalar(q3Obj[qoSatKey]) : '') ||
      (maxRow >= 16 ? (byRow.get(14) || byRow.get(10) || '') : (byRow.get(10) || ''));
    const rawAtt = (qoAttKey ? unwrapSavedScalar(q3Obj[qoAttKey]) : '') ||
      (maxRow >= 16
        ? ((/^[1-5]$/.test(byRow.get(15) || '') ? byRow.get(15) : byRow.get(11)) || '')
        : (byRow.get(11) || ''));
    const attitudeCode = /^[1-5]$/.test(rawAtt) ? rawAtt : '';
    const attitudeLabel = attitudeCode ? (Q3_ATTITUDE_LABELS[attitudeCode] || attitudeCode) : '';

    // 빈 미평가 열(예: 4~6열 미활성)은 제외
    if (!adjective && !sat && !attitudeCode && !expCode && entries.length === 0) continue;

    q3Cols.push({
      col,
      brand: resolvedBrand,
      adjective,
      attitudeCode,
      attitudeLabel,
      sat: /^[1-5]$/.test(sat) ? sat : '',
      reason,
      expCode: (expCode === '1' || expCode === '2') ? expCode : ''
    });
  }

  const q3Adjectives = q3Cols.map(c => c.adjective).filter(Boolean);
  const col1 = q3Cols[0] || {};
  const summaryParts = [];
  if (col1.sat) summaryParts.push(`만족도 ${col1.sat}점`);
  if (col1.attitudeLabel) summaryParts.push(`태도: ${col1.attitudeLabel}`);
  if (col1.reason) summaryParts.push(`추천사유: "${col1.reason}"`);

  return {
    q3HasSavedData: true,
    q3Cols,
    q3Adjectives,
    q3Summary: summaryParts.join(' · '),
    col1ExpCode: col1.expCode || String(q3Obj.Q3_1_17 || q3Obj.Q3_1_13 || '').trim()
  };
}

export function evaluateKbpiSlotReviewNotes({
  respondent = {},
  categoryName = '',
  purchaseExp = '',
  brandName = '',
  q5BrandName = '',
  q1Brands = [],
  channel = '',
  q3Adjectives = [],
  q3HasSavedData = false
}) {
  const notes = [];
  const cat = String(categoryName || '').trim();
  const br = String(brandName || '').replace(/\s*\(문항1 상기 #\d+\)$/, '').trim();
  const q5Br = String(q5BrandName || '').replace(/\s*\(문항1 상기 #\d+\)$/, '').trim();
  const firstUnaided = Array.isArray(q1Brands) && q1Brands.length > 0 ? String(q1Brands[0] || '').trim() : '';
  const ch = String(channel || '').trim();
  const gender = String(respondent.gender || respondent.ceoGender || '').trim();
  const region = String(respondent.region || '').trim();
  const adjs = Array.isArray(q3Adjectives) ? q3Adjectives.map(a => String(a || '').trim()).filter(Boolean) : [];

  // 1) 문항 3-12 형용사(떠오르는 이미지) 정합성 검수 (구입경험 있음/없음 전 품목 공통 적용)
  if (q3HasSavedData && adjs.length === 0) {
    notes.push('문12 형용사 미감지 (확인 필요)');
  } else if (adjs.length > 0) {
    if (adjs.some(a => /^\d+$/.test(a))) {
      notes.push('문12 형용사에 숫자값 입력 주의');
    }
    const normAdjs = adjs.map(a => a.replace(/[.!?\s]+/g, ''));
    if (normAdjs.length >= 2 && new Set(normAdjs).size < normAdjs.length) {
      notes.push(`문12 형용사 열간 중복 (${adjs.join(', ')})`);
    } else {
      const stems = adjs.map(extractKbpiAdjectiveStem).filter(Boolean);
      if (stems.length >= 2 && new Set(stems).size < stems.length) {
        notes.push(`문12 유사 어근 중복 (${adjs.join(', ')})`);
      }
    }
  }

  if (purchaseExp !== '있음') return notes;

  if (!br && !ch) {
    notes.push('로컬 DB 미기록 (상단 [CAPI 서버 응답 동기화] 실행 시 복원 가능)');
    return notes;
  }

  // 2) 문항 4·5 최근구입/향후선호 브랜드 == 문항 1-1 최초상기 브랜드 일치 여부 검수
  if (br && firstUnaided && br !== '없음') {
    const brNorm = normBrandCmp(br);
    const firstNorm = normBrandCmp(firstUnaided);
    const isMatched = br === firstUnaided ||
      (brNorm && firstNorm && (brNorm === firstNorm || brNorm.includes(firstNorm) || firstNorm.includes(brNorm))) ||
      areKbpiBrandsColloquiallyEquivalent(br, firstUnaided, cat);
    if (!isMatched) {
      notes.push(`문4·5(${br}) ≠ 최초상기(${firstUnaided})`);
    }
  }
  if (br && q5Br && q5Br !== '없음' && normBrandCmp(br) !== normBrandCmp(q5Br)) {
    notes.push(`문4(${br}) ≠ 문5(${q5Br})`);
  }

  const foodRetailSet = new Set(['동네슈퍼', '컬리', '홈플러스', '편의점', 'GS25', 'CU', '이마트', '롯데마트']);
  if ((/항공|생성형\s*AI|프라이빗뱅킹|승용차|세단/.test(cat)) && foodRetailSet.has(ch)) {
    notes.push(`채널 부조화 주의 (${ch})`);
  } else if ((/전기레인지|인덕션|보일러/.test(cat)) && (foodRetailSet.has(ch) || ch === '쿠팡')) {
    notes.push(`설치가전 구입채널 확인 (${ch})`);
  } else if ((/변비약|소염진통제|진통제|위장약/.test(cat)) && (foodRetailSet.has(ch) || ch === '쿠팡' || ch === '네이버쇼핑')) {
    notes.push(`의약품 약국 외 채널 기재 (${ch})`);
  } else if (/축산물/.test(cat) && /한우/.test(br) && (ch === 'CU' || ch === 'GS25' || ch === '편의점')) {
    notes.push(`한우 브랜드 편의점 채널 확인 (${ch})`);
  } else if (/비대면진료\s*플랫폼/.test(cat) && ch === '병원 직접 방문') {
    notes.push('앱 플랫폼이나 병원 직접 방문 기재');
  } else if (/뷰티플랫폼/.test(cat) && ch === '백화점 매장') {
    notes.push('온라인 플랫폼이나 백화점 매장 기재');
  }

  if (region.includes('서울') && (/지역거점\s*종합병원/.test(cat) || (/종합병원/.test(cat) && /영남대|동아대|부산대|울산대|전남대|충남대|경북대/.test(br)))) {
    notes.push('서울 거주자 비수도권 병원 선택');
  }
  if (gender.startsWith('남') && /스튜디오톰보이|여성/.test(br)) {
    notes.push('남성 응답자 여성복 중심 브랜드 선택');
  }
  return notes;
}

function buildFormattedZq(item = {}) {
  const plan = resolveKbpiZqAnswers(item);
  const capiZq = item.capiSavedAnswers?.zq || {};

  const fmt = (qKey, fallbackKey, etcText = '') => {
    const k = String(capiZq[qKey] || fallbackKey || '').trim();
    const map = ZQ_OPTION_LABELS[qKey] || {};
    const lb = map[k] || k;
    if (qKey === 'ZQ3' && k === '13' && etcText) {
      return `${k}. 기타(${etcText})`;
    }
    return k ? `${k}. ${lb}` : '-';
  };

  return {
    ZQ1: fmt('ZQ1', plan.zq1Key),
    ZQ2: fmt('ZQ2', plan.zq2Key),
    ZQ3: fmt('ZQ3', plan.zq3Key, plan.zq3EtcText),
    ZQ4: fmt('ZQ4', plan.zq4Key),
    ZQ5: fmt('ZQ5', plan.zq5Key),
    ZQ5_1: fmt('ZQ5_1', plan.zq5_1Key),
    ZQ5_2: fmt('ZQ5_2', plan.zq5_2Key),
    ZQ6: fmt('ZQ6', '2')
  };
}

export function buildKbpiResponseSummary(campaign = {}) {
  const quotaDb = Array.isArray(campaign.quotaDatabase) ? campaign.quotaDatabase : [];
  const sorted = [...quotaDb].sort((a, b) => Number(a.seq || a.index || 0) - Number(b.seq || b.index || 0));

  let completedCount = 0;
  let pilotDoneCount = 0;
  let scannedCount = 0;
  let readyCount = 0;
  let totalWarnSlots = 0;

  const answeredRespondents = [];
  const allRespondents = [];

  for (const item of sorted) {
    const seq = Number(item.seq || item.index || 0);
    const qs = String(item.quotaStatus || 'ready');
    const statusText = String(item.status || '대기');
    const isAnswered = qs === 'pilot_done' || qs === 'completed' || /완료직전|^완료$/.test(statusText);

    if (qs === 'completed' || statusText === '완료') completedCount++;
    else if (isAnswered) pilotDoneCount++;
    else if (qs === 'scanned' || /스캔완료|신상등록/.test(statusText)) scannedCount++;
    else readyCount++;

    const rawConfigs = Array.isArray(item.categoryConfigs) ? item.categoryConfigs : [];
    const validConfigs = rawConfigs.filter(c => c && String(c.categoryName || '').trim());
    const capiCats = item.capiSavedAnswers?.categories || {};

    const slots = validConfigs.map((cfg, idx) => {
      const slotNum = Number(cfg.slot || (idx + 1));
      const ik = String(cfg.industryKey || '').trim();
      const cn = String(cfg.categoryName || KBPI_230_CODEBOOK[ik]?.name || '').trim();
      const capiCat = (ik && capiCats[ik]) ? capiCats[ik] : null;

      let exp = cfg.purchaseExp === '없음' ? '없음' : '있음';
      if (capiCat?.purchaseExp) {
        exp = capiCat.purchaseExp;
      }

      const unaidedList = Array.isArray(capiCat?.q1Brands) && capiCat.q1Brands.length > 0
        ? capiCat.q1Brands
        : (Array.isArray(cfg.q1Brands) ? cfg.q1Brands : []);
      const rawBrand = capiCat?.q4Code || cfg.topBrand || '';
      const { brandName, brandCode } = resolveOfficialBrandLabel(ik, rawBrand, unaidedList);
      const { brandName: q5BrandName } = capiCat?.q5Code
        ? resolveOfficialBrandLabel(ik, capiCat.q5Code, unaidedList)
        : { brandName: '' };
      const channel = String(capiCat?.channel ?? cfg.channel ?? '').trim();

      const q3Cols = Array.isArray(capiCat?.q3Cols) && capiCat.q3Cols.length > 0
        ? capiCat.q3Cols
        : (Array.isArray(cfg.q3Cols) ? cfg.q3Cols : []);
      const q3Adjectives = Array.isArray(capiCat?.q3Adjectives) && capiCat.q3Adjectives.length > 0
        ? capiCat.q3Adjectives
        : (Array.isArray(cfg.q3Adjectives) && cfg.q3Adjectives.length > 0
            ? cfg.q3Adjectives
            : q3Cols.map(c => c.adjective).filter(Boolean));
      const q3HasSavedData = Boolean(capiCat?.q3HasSavedData);

      const reviewNotes = isAnswered
        ? evaluateKbpiSlotReviewNotes({
            respondent: item,
            categoryName: cn,
            purchaseExp: exp,
            brandName,
            q5BrandName,
            q1Brands: unaidedList,
            channel,
            q3Adjectives,
            q3HasSavedData
          })
        : [];

      if (reviewNotes.length > 0) {
        totalWarnSlots++;
      }

      return {
        slot: slotNum,
        industryKey: ik,
        categoryName: cn,
        purchaseExp: exp,
        brandName: exp === '없음' ? '없음' : brandName,
        brandCode: exp === '없음' ? '' : brandCode,
        channel: exp === '없음' ? '' : channel,
        q1Brands: unaidedList,
        q2Count: capiCat?.q2Count ?? null,
        q3Adjectives,
        q3Cols,
        q3HasSavedData,
        q3Summary: capiCat?.q3Summary || cfg.q3Summary || '',
        q41Factor: capiCat?.q41Factor || '',
        q6AiSearch: capiCat?.q6AiSearch || '',
        reviewNotes
      };
    });

    const baseInfo = {
      seq,
      region: item.region || '',
      gender: item.gender || item.ceoGender || '',
      ageGroup: item.ageGroup || '',
      age: Number(item.age || item.ceoAge || 0),
      name: item.name || item.ceoName || '',
      phone: item.phone || '',
      status: statusText,
      quotaStatus: qs,
      progress: item.progress || (qs === 'completed' ? '100%' : '3%'),
      finalId: String(item.finalId || ''),
      uid: item.uid || '',
      education: item.education || '',
      job: item.job || '',
      householdIncome: item.householdIncome || '',
      maritalStatus: item.maritalStatus || '',
      familySize: item.familySize || '',
      childrenCount: item.childrenCount || '',
      surveyDistrict: item.surveyDistrict || '',
      surveyDong: item.surveyDong || '',
      gpsLabel: item.gpsLabel || '',
      latitude: item.latitude || null,
      longitude: item.longitude || null,
      completedAt: item.completedAt || '',
      capiSyncedAt: item.capiSavedAnswers?.syncedAt || ''
    };

    allRespondents.push({
      ...baseInfo,
      isAnswered,
      yesCount: slots.filter(s => s.purchaseExp === '있음').length,
      noCount: slots.filter(s => s.purchaseExp === '없음').length,
      slots: slots.map(s => ({
        slot: s.slot,
        industryKey: s.industryKey,
        categoryName: s.categoryName,
        purchaseExp: s.purchaseExp
      }))
    });

    if (isAnswered) {
      answeredRespondents.push({
        ...baseInfo,
        zq: buildFormattedZq(item),
        dq1Labels: item.capiSavedAnswers?.dq1Labels || [],
        warnCount: slots.filter(s => s.reviewNotes.length > 0).length,
        adjSlotCount: slots.filter(s => Array.isArray(s.q3Adjectives) && s.q3Adjectives.length > 0).length,
        yesCount: slots.filter(s => s.purchaseExp === '있음').length,
        noCount: slots.filter(s => s.purchaseExp === '없음').length,
        slots
      });
    }
  }

  const ageGroups = ['10대', '20대', '30대', '40대', '50대'];
  const segmentCombos = [
    { region: '서울', gender: '남' },
    { region: '서울', gender: '여' },
    { region: '인천', gender: '남' },
    { region: '인천', gender: '여' }
  ];

  const segmentMatrix = segmentCombos.map(({ region, gender }) => {
    let rowAnswered = 0;
    let rowTotal = 0;
    const cells = ageGroups.map((ag) => {
      const sub = allRespondents.filter(r => r.region === region && r.gender === gender && r.ageGroup === ag);
      const ans = sub.filter(r => r.isAnswered).length;
      rowAnswered += ans;
      rowTotal += sub.length;
      return { ageGroup: ag, answered: ans, total: sub.length };
    });
    return { region, gender, cells, rowAnswered, rowTotal };
  });

  return {
    success: true,
    campaignId: campaign.id,
    title: campaign.title,
    loginId: campaign.loginId || KBPI_DEFAULT_LOGIN_ID,
    googleSheetUrl: campaign.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/16XEpH7ru9A3eBpEHQqYm3cd3sMUWNBxqD-1tXoCR8Hg/edit',
    updatedAt: campaign.updatedAt || new Date().toISOString(),
    kpis: {
      totalCount: allRespondents.length,
      seoulCount: allRespondents.filter(r => r.region.includes('서울')).length,
      incheonCount: allRespondents.filter(r => r.region.includes('인천')).length,
      answeredCount: answeredRespondents.length,
      pilotDoneCount,
      completedCount,
      scannedCount,
      readyCount,
      totalWarnSlots
    },
    segmentMatrix,
    answeredRespondents,
    allRespondents
  };
}

/**
 * [읽기 전용 CAPI 응답 복원기]
 * 설문 제출/다음 버튼 클릭을 일절 수행하지 않고, CAPI 슬롯 진입 직후 메모리의 window.A.PREV_DATA / window.AO만 읽어
 * 실제 서버에 저장된 Q1~Q8, DQ1, ZQ1~ZQ6 응답값을 안전하게 추출합니다.
 */
export async function fetchReadOnlyKbpiCapiAnswers({
  campaign = {},
  targetItems = [],
  onProgress = () => {}
} = {}) {
  const policy = campaign?.kbpiPolicy || campaign?.masterBaseline?.policy || {};
  const loginId = String(campaign?.loginId || KBPI_DEFAULT_LOGIN_ID).trim();
  const loginPw = String(campaign?.loginPw || loginId).trim();
  const effectiveProxy = policy.proxyServer || process.env.KBPI_PROXY_SERVER || '';

  const browser = await launchChromium({
    headless: true,
    args: ['--ignore-certificate-errors'],
    ...(effectiveProxy ? { proxy: { server: effectiveProxy } } : {})
  });

  const syncedResults = [];

  try {
    const context = await browser.newContext({
      viewport: { width: 1400, height: 920 },
      locale: 'ko-KR',
      timezoneId: 'Asia/Seoul',
      ignoreHTTPSErrors: true
    });
    const rootPage = await context.newPage();
    rootPage.on('dialog', async (d) => {
      await d.accept().catch(err => console.warn('[K-BPI ReadOnly Dialog 경고]', err.message));
    });
    context.on('page', (pg) => {
      pg.on('dialog', async (d) => {
        await d.accept().catch(err => console.warn('[K-BPI ReadOnly Tab Dialog 경고]', err.message));
      });
    });

    const listPage = await loginAndEnterKbpiCapiList({
      context,
      page: rootPage,
      loginId,
      loginPw,
      emitLog: (msg) => onProgress({ message: msg })
    });

    // 표시 개수를 100개로 확장
    await listPage.evaluate(() => {
      const sel = document.querySelector('select.ROW_PER_PAGE, select.capi-page-size');
      if (sel && sel.value !== '100') {
        sel.value = '100';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
    }).catch(err => console.warn('[K-BPI ReadOnly 페이지 크기 확장 경고]', err.message));
    await listPage.waitForTimeout(1200);

    for (const item of targetItems) {
      const uid = String(item.uid || '').trim();
      const finalId = String(item.finalId || '').trim();
      onProgress({ message: `#${item.seq} ${item.name} (${uid}) CAPI 저장 데이터 읽기 전용 조회 중...` });

      let openedTab = null;
      try {
        // 페이지 순회하며 해당 UID 버튼 클릭해 새 창 오픈 (제출/다음 클릭 절대 없음!)
        let foundBtn = false;
        for (let pgTry = 0; pgTry < 6; pgTry++) {
          const matchRes = await listPage.evaluate(({ targetUid, targetFinalId }) => {
            document.querySelectorAll('[data-kbpi-ro-btn]').forEach(el => el.removeAttribute('data-kbpi-ro-btn'));
            const rows = Array.from(document.querySelectorAll('table tbody tr, [role="row"]'));
            for (const r of rows) {
              const txt = (r.innerText || '').trim();
              const attrUid = r.getAttribute('data-uid') || '';
              if ((targetUid && (attrUid === targetUid || txt.includes(targetUid))) ||
                  (targetFinalId && txt.split(/\s+/).includes(targetFinalId))) {
                const btn = r.querySelector('button.capi-join, button.join, button, a');
                if (btn && !btn.disabled) {
                  btn.setAttribute('data-kbpi-ro-btn', '1');
                  return { found: true };
                }
              }
            }
            return { found: false };
          }, { targetUid: uid, targetFinalId: finalId });

          if (matchRes.found) {
            const popPromise = context.waitForEvent('page', { timeout: 9000 }).catch(() => null);
            await listPage.evaluate(() => {
              const b = document.querySelector('[data-kbpi-ro-btn="1"]');
              if (b) b.click();
            });
            openedTab = await popPromise;
            foundBtn = Boolean(openedTab);
            break;
          }

          const movedNext = await listPage.evaluate(({ nextPg }) => {
            const link = document.querySelector(`[data-page="${nextPg}"]`) || document.querySelector('button.capi-next:not(:disabled)');
            if (link) {
              link.click();
              return true;
            }
            return false;
          }, { nextPg: pgTry + 2 });
          if (!movedNext) break;
          await listPage.waitForTimeout(1200);
        }

        if (!foundBtn || !openedTab) {
          syncedResults.push({ seq: item.seq, uid, ok: false, error: '슬롯 버튼을 찾지 못했거나 이미 마감 잠금 상태입니다.' });
          continue;
        }

        // GetData의 window.A.PREV_DATA / window.AO 로드 완료까지만 대기 (아무 버튼도 클릭하지 않음!)
        await openedTab.waitForFunction(
          () => Boolean((window.A && window.A.PREV_DATA) || (window.AO && Object.keys(window.AO).length > 0)),
          { timeout: 15000 }
        ).catch(err => console.warn('[K-BPI ReadOnly PREV_DATA 대기 경고]', err.message));
        await openedTab.waitForTimeout(800);

        const { rawDump, qoQ3MetaByInd } = await openedTab.evaluate(() => {
          const merged = Object.assign({}, window.A?.PREV_DATA || {}, window.AO || {});
          const qoMetaMap = {};
          try {
            const qoRoot = window.QO || {};
            const parseHtmlRowKeys = (htmlStr) => {
              if (!htmlStr || typeof htmlStr !== 'string' || !/<table|<tr/i.test(htmlStr)) return null;
              const doc = new DOMParser().parseFromString(htmlStr, 'text/html');
              const adjKeys = [];
              const reasonKeys = [];
              const attKeys = [];
              const satKeys = [];
              const expKeys = [];
              const headerKeys = [];
              const getSaveName = (el) => (
                el.getAttribute('custom-save-name') ||
                el.getAttribute('data-column') ||
                el.getAttribute('name') ||
                ''
              ).trim();

              doc.querySelectorAll('tr').forEach((tr) => {
                const txt = (tr.textContent || '').replace(/\s+/g, ' ').trim();
                const ctrls = Array.from(tr.querySelectorAll('input:not([type="hidden"]), select, textarea'));
                if (ctrls.length === 0) return;

                if (tr.closest('thead') || (!/^\d{1,2}(?:-\d+)?\s*[).]/.test(txt) && /평가항목/.test(txt))) {
                  ctrls.filter(el => el.tagName === 'SELECT' || el.type === 'text').forEach((el) => {
                    const sn = getSaveName(el);
                    if (sn && !headerKeys.includes(sn)) headerKeys.push(sn);
                  });
                  return;
                }
                if (/(^|\s)12\s*\)|(^|\s)6\s*\)\s*떠오르는|떠오르는\s*이미지|형용사|단어|연상|생각나는\s*이미지/.test(txt)) {
                  ctrls.forEach((el) => {
                    const sn = getSaveName(el);
                    if (sn && !adjKeys.includes(sn)) adjKeys.push(sn);
                  });
                } else if (/\b6-1\s*\)|점수를\s*주신\s*이유|이유는\s*무엇/.test(txt)) {
                  ctrls.forEach((el) => {
                    const sn = getSaveName(el);
                    if (sn && !reasonKeys.includes(sn)) reasonKeys.push(sn);
                  });
                } else if (/(^|\s)11\s*\)|평소.*생각|선호\s*태도|편익.*동의/.test(txt)) {
                  ctrls.forEach((el) => {
                    const sn = getSaveName(el);
                    if (sn && !attKeys.includes(sn)) attKeys.push(sn);
                  });
                } else if (/전반적으로\s*만족|전반적\s*만족/.test(txt)) {
                  ctrls.forEach((el) => {
                    const sn = getSaveName(el);
                    if (sn && !satKeys.includes(sn)) satKeys.push(sn);
                  });
                } else if (/(^|\s)13\s*\)|이용\/구입해\s*보신|구입해\s*보신|이용해\s*보신|방문해\s*보신|후원을?\s*하신|후원\/이용해\s*본|진료/.test(txt)) {
                  ctrls.forEach((el) => {
                    const sn = getSaveName(el);
                    if (sn && !expKeys.includes(sn)) expKeys.push(sn);
                  });
                }
              });

              if (!adjKeys.length && !reasonKeys.length && !headerKeys.length) return null;
              return { adjKeys, reasonKeys, attKeys, satKeys, expKeys, headerKeys };
            };

            Object.keys(qoRoot).forEach((qKey) => {
              const m = qKey.match(/^KBPI_Q3--(\d+)$/i);
              if (!m) return;
              const qEntry = qoRoot[qKey];
              if (!qEntry || typeof qEntry !== 'object') return;
              const htmlSource = [qEntry.HTML, qEntry.BODY, qEntry.DESC, qEntry.TITLE, qEntry.CUSTOM_HTML]
                .filter(x => typeof x === 'string')
                .join('\n');
              const parsed = parseHtmlRowKeys(htmlSource);
              if (parsed) qoMetaMap[m[1]] = parsed;
            });
          } catch (qoErr) {
            // QO 파싱 실패 시에도 PREV_DATA 직접 파서가 안전하게 동작함
          }
          return { rawDump: merged, qoQ3MetaByInd: qoMetaMap };
        });

        await openedTab.close().catch(err => console.warn('[K-BPI ReadOnly 탭 닫기 경고]', err.message));
        openedTab = null;

        // 1페이지로 복귀
        await listPage.evaluate(() => {
          const p1 = document.querySelector('[data-page="1"]');
          if (p1) p1.click();
        }).catch(err => console.warn('[K-BPI ReadOnly 1페이지 복귀 경고]', err.message));
        await listPage.waitForTimeout(500);

        // 추출된 PREV_DATA 파싱
        const pickRadioVal = (obj) => {
          if (!obj || typeof obj !== 'object') return '';
          return String(obj.RESPONSE ?? obj.VALUE ?? obj['1'] ?? obj.RADIO ?? '').trim();
        };
        const pickTextVal = (obj) => {
          if (!obj || typeof obj !== 'object') return '';
          return String(obj.TEXT_1 ?? obj.RESPONSE ?? obj.VALUE ?? obj['1'] ?? '').trim();
        };

        const orderStr = pickTextVal(rawDump.INDUSTRY_ORDER);
        const indKeys = orderStr
          ? orderStr.split(',').map(s => s.trim()).filter(Boolean)
          : (item.categoryConfigs || []).map(c => String(c?.industryKey || '').trim()).filter(Boolean);

        const categories = {};
        for (const ik of indKeys) {
          const q1Brands = [];
          for (let n = 1; n <= 4; n++) {
            const v = pickTextVal(rawDump[`KBPI_Q1_${n}--${ik}`]);
            if (v && v !== '없음') q1Brands.push(v);
          }

          const q2Obj = rawDump[`KBPI_Q2--${ik}`] || {};
          const q2Count = Object.keys(q2Obj).filter(k => /^\d+$/.test(k) && k !== '99' && q2Obj[k]).length;

          const q3Obj = rawDump[`KBPI_Q3--${ik}`] || {};
          const q3Parsed = parseKbpiQ3SavedObject({
            q3Obj,
            qoQ3Meta: qoQ3MetaByInd?.[ik] || null,
            industryKey: ik,
            q1Brands,
            q2Obj
          });

          const q4Code = pickRadioVal(rawDump[`KBPI_Q4--${ik}`]);
          const q5Code = pickRadioVal(rawDump[`KBPI_Q5--${ik}`]);
          const q41Code = pickRadioVal(rawDump[`KBPI_Q41--${ik}`]);
          const channel = pickTextVal(rawDump[`KBPI_Q41_CHANNEL--${ik}`]);
          const q6Code = pickRadioVal(rawDump[`KBPI_Q6--${ik}`]);

          const q3ExpCode = q3Parsed.col1ExpCode;
          const isNone = q4Code === '99' || q4Code === '999' || q3ExpCode === '2';
          categories[ik] = {
            q1Brands,
            q2Count,
            q3HasSavedData: q3Parsed.q3HasSavedData,
            q3Adjectives: q3Parsed.q3Adjectives,
            q3Cols: q3Parsed.q3Cols,
            q3Summary: q3Parsed.q3Summary,
            purchaseExp: q4Code ? (isNone ? '없음' : '있음') : (q3ExpCode === '1' ? '있음' : (q3ExpCode === '2' ? '없음' : '')),
            q4Code,
            q5Code,
            q41Factor: Q41_FACTOR_LABELS[q41Code] || q41Code,
            channel,
            q6AiSearch: q6Code === '1' ? '예' : (q6Code === '2' ? '아니오' : '')
          };
        }

        const dq1Obj = rawDump.DQ1 || {};
        const dq1Labels = Object.keys(dq1Obj)
          .filter(k => /^\d+$/.test(k) && dq1Obj[k])
          .map(k => DQ1_CHANNEL_LABELS[k] || k);

        const zq = {};
        for (const zk of ['ZQ1', 'ZQ2', 'ZQ3', 'ZQ4', 'ZQ5', 'ZQ5_1', 'ZQ5_2', 'ZQ6']) {
          const zv = pickRadioVal(rawDump[zk]);
          if (zv) zq[zk] = zv;
        }

        const mCheckRaw = rawDump.M_CHECK || null;
        const gp1Raw = rawDump.GP1 || null;
        const workerDupRaw = rawDump.WOKERD_DUP || null;
        if (mCheckRaw && typeof mCheckRaw === 'object') {
          const mcDist = String(mCheckRaw.ZQ2 || mCheckRaw.CUSTOM_ZQ2 || '').trim();
          const mcDong = String(mCheckRaw.ZQ3 || mCheckRaw.CUSTOM_ZQ3 || '').trim();
          if (mcDist && /[가-힣]+구$/.test(mcDist)) item.surveyDistrict = mcDist;
          if (mcDong && /[가-힣0-9·.]+동$/.test(mcDong)) item.surveyDong = mcDong;
        }

        // 로컬 categoryConfigs 결측 필드(예: #2 이휘진 슬롯 2~20) 및 문12 형용사 안전 보강
          const updatedConfigs = normalizeCategoryConfigs(item.categoryConfigs || [], 20, item);
          updatedConfigs.forEach((cfg) => {
            const ik = String(cfg.industryKey || '').trim();
            const cData = categories[ik];
            if (!cData) return;
            if (cData.purchaseExp) cfg.purchaseExp = cData.purchaseExp;
            if (cData.q4Code) {
              const { brandName } = resolveOfficialBrandLabel(ik, cData.q4Code, cData.q1Brands);
              if (cData.purchaseExp === '없음') {
                cfg.topBrand = '없음';
              } else if (brandName) {
                cfg.topBrand = brandName;
              } else if (Array.isArray(cData.q1Brands) && cData.q1Brands[0]) {
                cfg.topBrand = cData.q1Brands[0];
              }
            }
          if (cData.channel) {
            cfg.channel = cData.channel;
          }
          if (Array.isArray(cData.q1Brands) && cData.q1Brands.length > 0) {
            cfg.q1Brands = cData.q1Brands;
          }
          if (Array.isArray(cData.q3Adjectives) && cData.q3Adjectives.length > 0) {
            cfg.q3Adjectives = cData.q3Adjectives;
          }
          if (Array.isArray(cData.q3Cols) && cData.q3Cols.length > 0) {
            cfg.q3Cols = cData.q3Cols;
          }
          if (cData.q3Summary) {
            cfg.q3Summary = cData.q3Summary;
          }
        });
        item.categoryConfigs = updatedConfigs;
        item.capiSavedAnswers = {
          syncedAt: new Date().toISOString(),
          mCheck: mCheckRaw,
          gp1: gp1Raw,
          workerDup: workerDupRaw,
          industryOrder: orderStr,
          categories,
          dq1Labels,
          zq
        };

        syncedResults.push({
          seq: item.seq,
          uid,
          ok: true,
          categoryCount: Object.keys(categories).length,
          mCheck: mCheckRaw,
          gp1: gp1Raw,
          workerDup: workerDupRaw,
          industryOrder: orderStr
        });
      } catch (slotErr) {
        if (openedTab) {
          await openedTab.close().catch(e => console.warn('[K-BPI ReadOnly 예외 탭 닫기 경고]', e.message));
        }
        syncedResults.push({ seq: item.seq, uid, ok: false, error: slotErr.message });
      }
    }

    await context.close().catch(err => console.warn('[K-BPI ReadOnly Context 종료 경고]', err.message));
    return { success: true, syncedResults };
  } finally {
    await browser.close().catch(err => console.warn('[K-BPI ReadOnly Browser 종료 경고]', err.message));
  }
}
