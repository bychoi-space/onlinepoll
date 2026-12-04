/**
 * 2026년 소상공인 불공정거래 실태조사 (Daanal / 소상공인시장진흥공단)
 * 노원구 인접 경기도(의정부시·구리시·남양주시) 실존 소상공인 173개 마켓비즈(marketbz.com) 정밀 수집기 (v2 - 엄격 업종검증 & 브랜드 중복방지)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');
const CHECKPOINT_PATH = path.join(ROOT_DIR, 'data', 'quotas', 'raw_mbz_daanal_173_checkpoint.json');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36';
const MBZ_USER = process.env.MARKETBZ_USER || 'thedreamtowel@naver.com';
const MBZ_PASS = process.env.MARKETBZ_PASSWORD || 'qw@@951753';

const TARGET_QUOTAS = {
  mfg: 34,
  retail: 78,
  food: 35,
  edu: 9,
  personal: 17
};

const ALLOWED_CITIES = ['경기도 의정부시', '경기도 구리시', '경기도 남양주시'];

const EXCLUDE_NAME_RE = /(?:새마을금고|신협|조합|농협|수협|축협|복지관|어린이집|유치원|초등학교|중학교|고등학교|대학교|대학원|교회|성당|사찰|선원|암자|노조|입주자대표|관리단|번영회|상인회|향우회|동창회|종친회|연합회|협의회|위원회|재단|사단법인|공단|공사|시청|구청|주민센터|보건소|우체국|경찰서|소방서|세무서|병원|의원|치과|한의원|약국|요양원|주간보호|장례식장|법무법인|세무법인|회계법인|노무법인|특허법인|감정평가|공인중개사|부동산중개|모텔|호텔|여관|펜션|리조트|경량전철|홀딩스|투자회사|제\d+차|지사$)/i;

const sleep = (ms) => new Promise(r => setTimeout(r, ms));

class MarketBzClient {
  constructor() {
    this.cookieMap = new Map();
    this.csrf = '';
  }

  updateCookies(res) {
    const setCookies = res.headers.getSetCookie ? res.headers.getSetCookie() : [];
    for (const sc of setCookies) {
      const kv = sc.split(';')[0];
      const eq = kv.indexOf('=');
      if (eq > 0) this.cookieMap.set(kv.slice(0, eq).trim(), kv.slice(eq + 1).trim());
    }
  }

  get cookieHeader() {
    return [...this.cookieMap.entries()].map(([k, v]) => `${k}=${v}`).join('; ');
  }

  async login() {
    const r1 = await fetch('https://marketbz.com/loginPage?redirectUrl=%2Findex', { headers: { 'User-Agent': UA } });
    this.updateCookies(r1);
    const h1 = await r1.text();
    this.csrf = h1.match(/X-CSRF-TOKEN['"]\s*,\s*['"]([^'"]+)['"]/)?.[1] || '';

    const r2 = await fetch('https://marketbz.com/login', {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
        'X-CSRF-TOKEN': this.csrf,
        'X-Requested-With': 'XMLHttpRequest',
        'Cookie': this.cookieHeader
      },
      body: new URLSearchParams({ username: MBZ_USER, password: MBZ_PASS }).toString()
    });
    this.updateCookies(r2);
    await r2.text();
    console.log(`[MBZ] 로그인 완료 (status=${r2.status})`);
  }

  async searchKeyword(query) {
    await sleep(180);
    const url = `https://marketbz.com/${encodeURIComponent('업체명으로기업조회')}/${encodeURIComponent(query)}`;
    const res = await fetch(url, { headers: { 'User-Agent': UA, 'Cookie': this.cookieHeader } });
    this.updateCookies(res);
    const html = await res.text();
    if (html.includes('일부 검색어로 조회한 결과입니다')) {
      return []; // 부분일치 폴백 노이즈 결과 즉시 스킵!
    }
    const csrfM = html.match(/name="_csrf"\s+value="([^"]+)"/);
    if (csrfM) this.csrf = csrfM[1];
    return this.parseCards(html);
  }

  async searchJusoPage({ siNm, sggNm, emdNm, page = 2 }) {
    const searchInput = `${siNm} ${sggNm} ${emdNm}`.trim();
    if (page === 1) {
      await sleep(180);
      const url = `https://marketbz.com/${encodeURIComponent('업체명으로기업조회')}/${encodeURIComponent(searchInput)}`;
      const res = await fetch(url, { headers: { 'User-Agent': UA, 'Cookie': this.cookieHeader } });
      this.updateCookies(res);
      const html = await res.text();
      const csrfM = html.match(/name="_csrf"\s+value="([^"]+)"/);
      if (csrfM) this.csrf = csrfM[1];
      return this.parseCards(html);
    }
    await sleep(200);
    const res = await fetch('https://marketbz.com/getSearchCompanyListFrag', {
      method: 'POST',
      headers: {
        'User-Agent': UA,
        'Content-Type': 'application/json;charset=utf-8',
        'X-CSRF-TOKEN': this.csrf,
        'X-Requested-With': 'XMLHttpRequest',
        'Cookie': this.cookieHeader
      },
      body: JSON.stringify({
        searchInput,
        companyNameFallbackOrdinal: 0,
        companyNameRelevanceRequested: false,
        page,
        badgeParameter: '',
        orderToggle: 'desc',
        orderToggle01: '',
        orderToggle02: '',
        orderToggle03: '',
        companyAddr2Parameter: '',
        cateLrdv1NmParameter: '',
        svcGb: 'company',
        typeGb: '',
        isJusoSearch: true,
        siNm,
        sggNm,
        rn: '',
        emdNm,
        liNm: '',
        buldMnnm: '',
        buldSlno: '',
        lnbrMnnm: '',
        lnbrSlno: ''
      })
    });
    this.updateCookies(res);
    const html = await res.text();
    return this.parseCards(html);
  }

  parseCards(html) {
    const blocks = html.split(/<!-- 2\) 업체명 \+ 미니차트 \+ 배지상태 -->/).slice(1);
    const cards = [];
    for (const b of blocks) {
      const mLink = b.match(/href="\/companyDetail\/(\d{10})"[^>]*>([^<]+)<\/a>/);
      if (!mLink) continue;
      const biz10 = mLink[1];
      const companyName = mLink[2].replace(/&amp;/g, '&').trim();
      const status = b.match(/bstt[^>]*>([^<]+)</)?.[1]?.trim() || '';
      const badges = [...b.matchAll(/data-id="(bdge_[^"]+)"[^>]*>\s*<img[^>]*alt="([^"]+)"/g)].map(m => ({
        id: m[1],
        label: m[2].trim()
      }));
      const rpp = b.match(/rppnnm[^>]*>([^<]+)</)?.[1]?.trim() || '';
      const addr = b.match(/<div class="search-list-group srmmAddr[^>]*>([^<]+)<\/div>/)?.[1]?.trim() || '';
      cards.push({ biz10, companyName, status, badges, rpp, addr });
    }
    return cards;
  }

  async fetchDetail(biz10) {
    await sleep(190);
    let res; for (let r=0; r<3; r++) { try { res = await fetch(`https://marketbz.com/companyDetail/${biz10}`, {
      headers: { 'User-Agent': UA, 'Cookie': this.cookieHeader }
    }); break; } catch (e) { if (r===2) throw e; await sleep(600); } }
    this.updateCookies(res);
    let html = await res.text();
    if (html.includes('로그인·무료가입 후 보기') || res.url.includes('loginPage')) {
      await this.login();
      await sleep(250);
      res = await fetch(`https://marketbz.com/companyDetail/${biz10}`, {
        headers: { 'User-Agent': UA, 'Cookie': this.cookieHeader }
      });
      this.updateCookies(res);
      html = await res.text();
    }
    const kv = {};
    for (const m of html.matchAll(/<(?:dt|th)[^>]*>([\s\S]*?)<\/(?:dt|th)>\s*<(?:dd|td)[^>]*>([\s\S]*?)<\/(?:dd|td)>/g)) {
      const k = m[1].replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      const v = m[2].replace(/<script[\s\S]*?<\/script>/g, '').replace(/<style[\s\S]*?<\/style>/g, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
      if (k && k.length < 35 && !(k in kv)) kv[k] = v;
    }
    return kv;
  }
}

function extractEmdLocation(roadAddr = '', jibunAddr = '', fallbackCity = '') {
  const mJibun = jibunAddr.match(/^(경기도\s+(?:의정부시|구리시|남양주시)\s+[가-힣0-9]+(?:읍|면|동|가))\b/);
  if (mJibun) return mJibun[1].replace(/\s+/g, ' ').trim();

  const mEupMyeon = roadAddr.match(/^(경기도\s+(?:의정부시|구리시|남양주시)\s+[가-힣]+(?:읍|면))\b/);
  if (mEupMyeon) return mEupMyeon[1].replace(/\s+/g, ' ').trim();

  const mCity = (roadAddr || jibunAddr || fallbackCity).match(/^(경기도\s+(?:의정부시|구리시|남양주시))/);
  const mParenDong = roadAddr.match(/\(([가-힣0-9]+(?:동|가))(?:[\s,)]|$)/);
  if (mCity && mParenDong) return `${mCity[1]} ${mParenDong[1]}`;
  return null;
}

function strictClassifyRecord(companyName, badgesList = [], subIndustry = '', bizType = '', hintBucket = null) {
  if (EXCLUDE_NAME_RE.test(companyName)) return null;
  const ind = `${subIndustry} ${bizType}`.trim();

  // 도배·건축·실내장식·건설·부동산·인력·소프트웨어·종교·숙박 배제
  if (/도배|실내장식|건설|공사|토목|미장|방수|배관|부동산|분양|임대업|인력공급|고용알선|경영컨설팅|소프트웨어|시스템|종교|정당|시민운동|입주자|모텔|호텔|여관|숙박업|어린이집|노인|요양|의원|병원|약국|의약품\s*도매|보험|유흥|노래|레이더|농업/.test(ind)) {
    return null;
  }
  if (/건축|건설|개발|인테리어|세움건축|에코세라믹/.test(companyName) && !/제조/.test(ind)) {
    return null;
  }

  const badgeStr = badgesList.join(' ');

  // 1. 교육서비스업 (edu)
  if (/교육업/.test(badgeStr) || /학원|교습|교육기관|교육서비스|태권도|무술교육|음악교육|미술교육|어학|독서실/.test(ind)) {
    return 'edu';
  }

  // 2. 개인서비스업 (personal)
  if (/두발|미용|이용|피부|네일|세탁|세차|자동차.*정비|자동차.*수리|수선|수리업|개인\s*서비스|사진\s*촬영|촬영업|반려동물|애견|안마|체형관리/.test(ind) ||
      (/협회단체/.test(badgeStr) && /미용|헤어|살롱|바버|네일|에스테틱|스킨|세탁|크리닝|클리닝|수선|카센터|정비|모터스|세차|사진|스튜디오|펫|애견/.test(companyName)) ||
      (!ind && hintBucket === 'personal' && /미용|헤어|살롱|바버|네일|에스테틱|세탁|크리닝|클리닝|수선|카센터|정비|모터스|세차|사진|스튜디오/.test(companyName))) {
    return 'personal';
  }

  // 3. 숙박 및 음식점업 -> 외식업 (food)
  if ((/숙박음식업/.test(badgeStr) || /음식점|한식|중식|일식|서양식|분식|치킨|피자|제과점|커피|비알코올|주점|출장연회|도시락|김밥/.test(ind) ||
       (!ind && hintBucket === 'food' && /식당|갈비|삼겹|국밥|해장국|칼국수|냉면|분식|김밥|떡볶이|치킨|피자|카페|커피|베이커리|초밥|스시|족발|보쌈|부대찌개|구이|반점|본죽/.test(companyName))) &&
      !/(?:수산|청과|유통|상회)$/.test(companyName)) {
    return 'food';
  }

  // 4. 제조업 (mfg) — 도매업/소매업 제외!
  if ((/제조업/.test(badgeStr) || /제조업|인쇄업|제책|도축업|육류\s*가공|떡류|가구\s*제조|목재|플라스틱|금속|기계|금형|섬유|봉제|간판\s*및\s*광고물\s*제조/.test(ind)) &&
      !/(?:도매업|소매업)/.test(ind)) {
    return 'mfg';
  }

  // 5. 도소매업 (retail)
  if (/도소매업/.test(badgeStr) || /도매|소매|슈퍼마켓|편의점|체인화|전자상거래|중개업|신선|채소류|과실류/.test(ind) ||
      (!ind && hintBucket === 'retail' && /마트|슈퍼|청과|정육|수산|유통|상회|상사|스토어|문구|꽃|플라워|안경|철물|화장품|의류/.test(companyName))) {
    return 'retail';
  }

  return null;
}

function getBrandPrefix(name) {
  const brands = ['크린토피아', '월드크리닝', '이디야', '메가엠지씨', '컴포즈', '빽다방', '교촌치킨', '비비큐', '굽네치킨', '본죽', '김가네', '세븐일레븐', '지에스25', '씨유', '알파문구', '다비치안경'];
  for (const b of brands) {
    if (name.includes(b)) return b;
  }
  return null;
}

async function main() {
  const collected = { mfg: [], retail: [], food: [], edu: [], personal: [] };
  const seenBiz = new Set();
  const seenNames = new Set();
  const brandCounts = {};

  // 기존 체크포인트 정밀 세탁 로드
  if (fs.existsSync(CHECKPOINT_PATH)) {
    const raw = JSON.parse(fs.readFileSync(CHECKPOINT_PATH, 'utf8'));
    for (const k of Object.keys(TARGET_QUOTAS)) {
      for (const item of (raw[k] || [])) {
        if (!item || seenBiz.has(item.biz10) || seenNames.has(item.companyName)) continue;
        const trueBucket = strictClassifyRecord(item.companyName, item.mbzBadges || [], item.subIndustry, item.bizType, k);
        if (!trueBucket || collected[trueBucket].length >= TARGET_QUOTAS[trueBucket]) continue;
        const bp = getBrandPrefix(item.companyName);
        if (bp && (brandCounts[bp] || 0) >= 2) continue;
        if (bp) brandCounts[bp] = (brandCounts[bp] || 0) + 1;

        item.bucket = trueBucket;
        collected[trueBucket].push(item);
        seenBiz.add(item.biz10);
        seenNames.add(item.companyName);
      }
    }
  }

  console.log('[정제 후 체크포인트 현황]', Object.fromEntries(Object.entries(collected).map(([k, v]) => [k, `${v.length}/${TARGET_QUOTAS[k]}`])));

  const isAllDone = () => Object.keys(TARGET_QUOTAS).every(k => collected[k].length >= TARGET_QUOTAS[k]);
  const saveCheckpoint = () => {
    fs.writeFileSync(CHECKPOINT_PATH, JSON.stringify({
      updatedAt: new Date().toISOString(),
      counts: Object.fromEntries(Object.entries(collected).map(([k, v]) => [k, v.length])),
      ...collected
    }, null, 2), 'utf8');
  };

  if (isAllDone()) {
    saveCheckpoint();
    console.log('[완료] 이미 173개 모두 확보되었습니다!');
    return;
  }

  const client = new MarketBzClient();
  await client.login();

  async function tryCard(card, hintBucket) {
    if (isAllDone()) return;
    if (seenBiz.has(card.biz10) || seenNames.has(card.companyName)) return;
    if (!card.status.startsWith('영업중')) return;
    if (!ALLOWED_CITIES.some(c => card.addr.startsWith(c))) return;
    if (EXCLUDE_NAME_RE.test(card.companyName)) return;

    const bp = getBrandPrefix(card.companyName);
    if (bp && (brandCounts[bp] || 0) >= 2) return;

    const badgeIds = new Set(card.badges.map(b => b.id));
    if (badgeIds.has('bdge_scal1') || badgeIds.has('bdge_scal2') || badgeIds.has('bdge_corp_cls_e') ||
        badgeIds.has('bdge_corp_cls_y') || badgeIds.has('bdge_corp_cls_k') ||
        badgeIds.has('bdge_empe_50') || badgeIds.has('bdge_empe_100') || badgeIds.has('bdge_empe_200')) {
      return;
    }

    let prob = null;
    if (badgeIds.has('bdge_sic_p')) prob = 'edu';
    else if (badgeIds.has('bdge_sic_i')) prob = 'food';
    else if (badgeIds.has('bdge_sic_c')) prob = 'mfg';
    else if (badgeIds.has('bdge_sic_g')) prob = 'retail';
    else if (badgeIds.has('bdge_sic_s')) prob = 'personal';

    if (prob && collected[prob].length >= TARGET_QUOTAS[prob]) return;
    if (prob && prob !== 'mfg' && badgeIds.has('bdge_empe_10')) return;

    seenBiz.add(card.biz10);
    const kv = await client.fetchDetail(card.biz10);
    if (/폐업|휴업|말소/.test(kv['운영상태'] || '')) return;

    const empMatch = (kv['종업원 수'] || '').match(/(\d+)\s*명/);
    const empNum = empMatch ? parseInt(empMatch[1], 10) : null;

    const bucket = strictClassifyRecord(
      card.companyName,
      card.badges.map(b => b.label),
      kv['등록 산업분류'] || '',
      kv['업태명'] || '',
      hintBucket
    );
    if (!bucket || collected[bucket].length >= TARGET_QUOTAS[bucket]) return;
    if (empNum !== null && ((bucket === 'mfg' && empNum >= 10) || (bucket !== 'mfg' && empNum >= 5))) return;

    const yrMatch = (kv['설립일'] || '').match(/(19\d{2}|20\d{2})/);
    if (!yrMatch) return;
    const openYear = parseInt(yrMatch[1], 10);
    if (openYear < 1985 || openYear > 2024) return;

    const dateMatch = (kv['설립일'] || '').match(/(\d{4})[년.\-/\s]+(\d{1,2})[월.\-/\s]+(\d{1,2})/);
    const openDate = dateMatch
      ? `${dateMatch[1]}-${String(dateMatch[2]).padStart(2, '0')}-${String(dateMatch[3]).padStart(2, '0')}`
      : `${openYear}-06-01`;

    const roadAddress = (kv['주소(도로명)'] || '').replace(/주소정보\s*갱신/g, '').trim();
    const jibunAddress = (kv['주소(구주소)'] || '').replace(/주소정보\s*갱신/g, '').trim();
    const emdLocation = extractEmdLocation(roadAddress, jibunAddress, card.addr);
    if (!emdLocation) return;

    const cardRppName = (card.rpp.split('/')[0] || '').trim();
    const rawCeo = kv['대표자'] || cardRppName || '';
    const bizFormatted = kv['사업자번호'] || card.biz10.replace(/(\d{3})(\d{2})(\d{5})/, '$1-$2-$3');

    if (bp) brandCounts[bp] = (brandCounts[bp] || 0) + 1;

    const record = {
      bucket,
      biz10: card.biz10,
      bizNumber: bizFormatted,
      companyName: card.companyName,
      rawCeoName: rawCeo,
      rawPhone: kv['대표전화번호'] || '',
      openYear,
      openDate,
      emdLocation,
      roadAddress: roadAddress || jibunAddress || emdLocation,
      jibunAddress,
      subIndustry: kv['등록 산업분류'] || '',
      bizType: kv['업태명'] || '',
      scaleLabel: kv['기업규모'] || '',
      entityType: kv['통합기업구분'] || '',
      empNum,
      mbzBadges: card.badges.map(b => b.label)
    };

    collected[bucket].push(record);
    seenNames.add(card.companyName);
    const totalNow = Object.values(collected).reduce((s, a) => s + a.length, 0);
    console.log(`[확보 ${totalNow}/173 | ${bucket}:${collected[bucket].length}/${TARGET_QUOTAS[bucket]}] ${record.companyName} | ${record.emdLocation} | 설립:${openYear} | 업종:${record.subIndustry || record.bizType} | 대표:${rawCeo}`);
    saveCheckpoint();
  }

  // 정확히 붙어있는 단일키워드(부분폴백 없는 고속 매칭!)
  const targetedQueries = [
    { bucket: 'personal', queries: [
      '헤어살롱', '미용실', '바버샵', '네일아트', '스킨케어', '에스테틱', '세탁소', '명품수선', '자동차정비', '카센타', '카센터', '손세차', '스팀세차', '사진관',
      '크린토피아구리', '크린토피아의정부', '크린토피아남양주', '월드크리닝', '블루클럽', '리안헤어', '토리헤어', '준오헤어', '이가자헤어',
      '구리헤어', '별내헤어', '다산헤어', '의정부헤어', '구리세탁', '의정부세탁', '남양주세탁', '구리모터스', '의정부모터스', '남양주모터스', '별내모터스', '구리광택', '별내세차', '다산세차'
    ]},
    { bucket: 'food', queries: [
      '의정부부대찌개', '구리곱창', '별내갈비', '다산갈비', '구리갈비', '의정부갈비', '남양주갈비',
      '구리식당', '의정부식당', '남양주식당', '별내식당', '다산식당', '갈매식당', '수택식당', '인창식당', '민락식당', '호원식당', '진접식당', '호평식당',
      '구리김밥', '의정부김밥', '남양주김밥', '별내김밥', '다산김밥',
      '구리칼국수', '의정부칼국수', '남양주칼국수', '별내칼국수',
      '구리국밥', '의정부국밥', '남양주국밥', '구리족발', '의정부족발', '남양주족발',
      '이디야구리', '이디야의정부', '이디야남양주', '컴포즈구리', '컴포즈의정부', '컴포즈남양주',
      '빽다방구리', '빽다방의정부', '빽다방남양주', '교촌치킨구리', '교촌치킨의정부', '교촌치킨남양주',
      '굽네치킨구리', '굽네치킨의정부', '굽네치킨남양주', '본죽구리', '본죽의정부', '본죽남양주', '한솥구리', '한솥의정부', '한솥남양주',
      '김가네구리', '김가네의정부', '처갓집양념치킨'
    ]},
    { bucket: 'mfg', queries: [
      '남양주제조', '구리제조', '의정부제조', '진접가구', '진접기계', '진접금속', '진접정밀', '용현정밀', '남양주목공', '남양주패키지'
    ]},
    { bucket: 'retail', queries: [
      '구리마트', '의정부마트', '남양주마트', '별내마트', '다산마트', '진접마트', '호평마트', '퇴계원마트',
      '구리슈퍼', '의정부슈퍼', '남양주슈퍼', '구리정육', '의정부정육', '남양주정육',
      '구리안경', '의정부안경', '남양주안경', '구리문구', '의정부문구', '남양주문구',
      '세븐일레븐구리', '세븐일레븐의정부', '알파문구', '다비치안경'
    ]}
  ];

  for (const grp of targetedQueries) {
    if (collected[grp.bucket].length >= TARGET_QUOTAS[grp.bucket]) continue;
    console.log(`\n=== [Targeted] ${grp.bucket} 스윕 (${collected[grp.bucket].length}/${TARGET_QUOTAS[grp.bucket]}) ===`);
    for (const q of grp.queries) {
      if (collected[grp.bucket].length >= TARGET_QUOTAS[grp.bucket]) break;
      const cards = await client.searchKeyword(q);
      for (const card of cards) {
        if (collected[grp.bucket].length >= TARGET_QUOTAS[grp.bucket]) break;
        await tryCard(card, grp.bucket);
      }
    }
    saveCheckpoint();
  }

  // 잔여 미달 시 개인사업자가 밀집해 있는 인접 행정동 Juso 중·후반 페이지(page 8~22) 스윕!
  if (!isAllDone()) {
    const deepJuso = [
      { siNm: '경기도', sggNm: '남양주시', emdNm: '별내동', pages: [9, 11, 13, 15] },
      { siNm: '경기도', sggNm: '남양주시', emdNm: '별내동', pages: [8, 10, 12, 14, 16, 18, 20] },
      { siNm: '경기도', sggNm: '의정부시', emdNm: '의정부동', pages: [8, 10, 12, 14, 16, 18, 20] },
      { siNm: '경기도', sggNm: '의정부시', emdNm: '민락동', pages: [8, 10, 12, 14, 16, 18] },
      { siNm: '경기도', sggNm: '구리시', emdNm: '갈매동', pages: [7, 8, 9, 10, 11, 12] },
      { siNm: '경기도', sggNm: '남양주시', emdNm: '다산동', pages: [8, 10, 12, 14, 16, 18] },
      { siNm: '경기도', sggNm: '의정부시', emdNm: '호원동', pages: [8, 10, 12, 14, 16] }
    ];
    console.log('\n=== [Deep Juso] 개인사업자 페이지(8~20p) 스윕 ===');
    for (const juso of deepJuso) {
      if (isAllDone()) break;
      await client.searchJusoPage({ ...juso, page: 1 });
      for (const pg of juso.pages) {
        if (isAllDone()) break;
        const cards = await client.searchJusoPage({ ...juso, page: pg });
        if (cards.length === 0) break;
        for (const card of cards) {
          if (isAllDone()) break;
          await tryCard(card, null);
        }
      }
      saveCheckpoint();
    }
  }

  saveCheckpoint();
  console.log('\n=== 최종 수집 완료 현황 ===');
  for (const [k, target] of Object.entries(TARGET_QUOTAS)) {
    console.log(`  - ${k}: ${collected[k].length} / ${target}`);
  }
}

main().catch(err => {
  console.error('[오류]', err);
  process.exit(1);
});
