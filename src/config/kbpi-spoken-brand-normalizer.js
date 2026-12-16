/**
 * [2027년 K-BPI 조사] 문항 1 (1-1 최초상기 ~ 1-4 비보조 인지도) 주관식 텍스트 입력용
 * 실제 한국 소비자 구어체·일상 브랜드명 변환기
 *
 * 설계 원칙:
 * 1. 공식 코드북(KBPI_230_CODEBOOK) 라벨에 포함된 법인명·영문병기·구(舊) 사명 괄호 표기
 *    (예: "넷플릭스(넷플릭스서비시스코리아)", "에스트라(AESTURA)", "위고비 (노보 노디스크)", "iM뱅크(구.대구은행)")를
 *    주관식 텍스트칸에 그대로 입력하지 않고 실제 응답자가 적는 일상 브랜드명("넷플릭스", "에스트라", "위고비", "대구은행")으로 변환한다.
 * 2. 은행·카드 등 금융권 지주사 영문 접두어("BNK부산은행" -> "부산은행", "DGB대구은행" -> "대구은행", "KB국민은행" -> "국민은행")와
 *    품목명 중복 접미어("비비고 김치" -> "비비고", "스타벅스 텀블러" -> "스타벅스")를 응답자 시드 기반으로 자연스럽게 축약·분산한다.
 * 3. 내부 코드북 매칭(Q2 보조인지 체크박스, Q3 평가항목 드롭다운, Q4 최근구입, Q5 향후선호 akey 매칭)은
 *    원본 공식 코드북 라벨/akey를 그대로 유지하여 정합성 손실을 0%로 보장한다.
 */

const COMPANY_OR_OWNER_PAREN_RE = /(?:주식회사|\(주\)|㈜|코리아|서비시스|엔터테인먼트|홀딩스|그룹|제약|약품|생명과학|바이오|헬스케어|건강|웰케어|웰빙|생활건강|푸드|식품|유업|제과|음료|주류|물산|건설|이앤씨|전자|전선|통신|텔레콤|텔링크|브로드밴드|미디어로그|헬로비전|네트웍스|모빌리티|모터스|카드|은행|증권|생명|화재|손해보험|금융|캐피탈|저축은행|공단|공사|재단|협회|출판|교육|신사고|비상교육|일라이\s*릴리|노보\s*노디스크|스탠다드차타드|콘텐츠웨이브|유니컴즈|아이즈비전|에버그린|에넥스|위너스텔|금성이엔씨|경민워터컴|켐스틸|케미칼|파인켐|포뮬러|휴럼)$/i;

const SHORT_UNIVERSAL_ACRONYMS = new Set([
  'KT', 'SK', 'SKT', 'LG', 'CJ', 'GS', 'GS25', 'CU', 'KFC', 'BYC', 'H&M',
  'BMW', 'KGM', 'KCC', 'KDB', 'IBK', 'NH', 'KB', 'SC', 'DB', 'HD',
  'K3', 'K5', 'K7', 'K8', 'K9', 'EV3', 'EV6', 'EV9', 'QM6', 'SM6',
  'G70', 'G80', 'G90', 'GV70', 'GV80', '29CM', 'SSG'
]);

/**
 * 정규화 키 (공백/특수문자 제거 소문자)
 */
function compactNorm(str = '') {
  return String(str || '')
    .replace(/[\s()[\]{}·•,./'"`’‘“”_-]+/g, '')
    .toLowerCase()
    .trim();
}

/**
 * 고빈도·특수 표기 브랜드의 실제 소비자 일상 응답 사전 (배열인 경우 응답자 시드로 자연 분산)
 */
const DIRECT_COLLOQUIAL_BRAND_MAP = new Map([
  // 1) OTT · 미디어 · 플랫폼 · AI
  ['넷플릭스넷플릭스서비시스코리아', ['넷플릭스']],
  ['넷플릭스코리아', ['넷플릭스']],
  ['유튜브구글', ['유튜브']],
  ['티빙cjem', ['티빙']],
  ['티빙cjenm', ['티빙']],
  ['쿠팡플레이쿠팡', ['쿠팡플레이']],
  ['디즈니+디즈니', ['디즈니플러스', '디즈니+', '디즈니플러스']],
  ['디즈니디즈니', ['디즈니플러스', '디즈니+']],
  ['wavve콘텐츠웨이브', ['웨이브', '웨이브', 'wavve']],
  ['왓챠왓챠', ['왓챠']],
  ['spotvnow스포티비', ['스포티비', '스포티비 나우']],
  ['네이버tv구네이버tv캐스트', ['네이버TV', '네이버티비']],
  ['모바일btvsk브로드밴드', ['B tv', '비티비']],
  ['u+모바일tvlg유플러스', ['유플러스 모바일tv', 'U+모바일tv']],
  ['u모바일tvlg유플러스', ['유플러스 모바일tv', 'U+모바일tv']],
  ['애플tv+애플', ['애플티비', '애플TV']],
  ['애플tv애플', ['애플티비', '애플TV']],
  ['카카오tv카카오', ['카카오TV', '카카오티비']],
  ['당근구당근마켓', ['당근마켓', '당근', '당근마켓']],
  ['네이버플러스스토어구네이버쇼핑', ['네이버쇼핑', '네이버쇼핑', '네이버스토어']],
  ['고용24구워크넷', ['워크넷', '고용24', '워크넷']],
  ['nol구nol인터파크', ['인터파크', '인터파크투어']],
  ['바이즐북스구인터파크도서', ['인터파크도서', '인터파크']],
  ['리디ridi구리디북스', ['리디북스', '리디']],
  ['트레이더스홀세일클럽구이마트트레이더스', ['이마트 트레이더스', '트레이더스']],
  ['트리니티항공구티웨이항공', ['티웨이항공', '티웨이', '티웨이항공']],
  ['chatgpt', ['챗GPT', '챗지피티', 'ChatGPT']],
  ['perplexity', ['퍼플렉시티', 'Perplexity']],
  ['claude', ['클로드', 'Claude']],
  ['copilot', ['코파일럿', 'Copilot']],
  ['gemini', ['제미나이', '구글 제미나이']],
  ['clovax', ['클로바', '네이버 클로바']],
  ['midjourney', ['미드저니']],
  ['adobefirefly', ['어도비 파이어플라이', '파이어플라이']],
  ['duolingo', ['듀오링고']],
  ['elsaspeak', ['엘사스픽']],

  // 2) 은행 · 지방은행 · 인터넷은행 · 카드 · 금융플랫폼
  ['bnk부산은행', ['부산은행', '부산은행', '부산은행', 'BNK부산은행']],
  ['dgb대구은행', ['대구은행', '대구은행', '대구은행', 'iM뱅크']],
  ['im뱅크구대구은행', ['대구은행', '대구은행', '대구은행', '아이엠뱅크', 'iM뱅크']],
  ['im뱅크모바일뱅킹im뱅크구대구은행', ['대구은행', '아이엠뱅크']],
  ['im뱅크체크카드구대구은행체크카드', ['대구은행 체크카드', '대구은행']],
  ['bnk경남은행', ['경남은행', '경남은행', '경남은행', 'BNK경남은행']],
  ['jb전북은행', ['전북은행']],
  ['kb국민은행', ['국민은행', '국민은행', '국민은행', 'KB국민은행']],
  ['nh농협은행', ['농협은행', '농협', '농협은행', 'NH농협은행']],
  ['ibk기업은행', ['기업은행', '기업은행', '기업은행', 'IBK기업은행']],
  ['sc제일은행스탠다드차타드', ['제일은행', 'SC제일은행']],
  ['sh수협은행', ['수협은행', '수협']],
  ['한국씨티은행', ['씨티은행', '한국씨티은행']],
  ['k뱅크케이뱅크', ['케이뱅크']],
  ['kbank케이뱅크', ['케이뱅크']],
  ['kakaobank카카오', ['카카오뱅크']],
  ['kb국민체크카드', ['국민카드', '국민체크카드', 'KB국민카드']],
  ['kb국민카드', ['국민카드', '국민카드', 'KB국민카드']],
  ['nh농협체크카드', ['농협카드', '농협체크카드']],
  ['nh농협카드', ['농협카드', '농협카드', 'NH농협카드']],
  ['ibk체크카드', ['기업은행 체크카드', '기업은행 카드']],
  ['신한슈퍼sol', ['신한 쏠', '신한은행', '신한SOL']],
  ['우리won뱅킹', ['우리원뱅킹', '우리은행']],
  ['kb스타뱅킹', ['KB스타뱅킹', '국민은행']],
  ['nh올원뱅크', ['올원뱅크', '농협 올원뱅크']],
  ['모니모monimo삼성', ['모니모']],
  ['네이버페이npay', ['네이버페이']],

  // 3) 김치 · 식품 · 우유 · 음료 · 의약품
  ['비비고김치', ['비비고', '비비고', '비비고 김치']],
  ['대상종가집', ['종가집', '종가']],
  ['동원양반김치', ['양반김치', '동원 양반김치']],
  ['풀무원김치', ['풀무원', '풀무원 김치']],
  ['하선정김치', ['하선정', '하선정 김치']],
  ['아워홈김치', ['아워홈', '아워홈 김치']],
  ['대복김치', ['대복김치', '대복']],
  ['홍진경더김치thekimchi', ['홍진경 더김치', '홍진경 김치', '더김치']],
  ['농협아름찬김치', ['아름찬김치', '농협김치']],
  ['농협국민김치', ['농협김치', '국민김치']],
  ['서울우유나100%저지방우유', ['서울우유']],
  ['서울우유목장의신선함이살아있는우유', ['서울우유']],
  ['남양맛있는우유gt', ['맛있는우유', '남양우유']],
  ['매일상하목장우유', ['상하목장', '매일우유']],
  ['hy구한국야쿠르트내추럴플랜우유', ['한국야쿠르트', '내추럴플랜']],
  ['hy구한국야쿠르트우유', ['한국야쿠르트', '야쿠르트']],
  ['동원fb소와나무우유', ['소와나무', '동원우유']],
  ['동원f&b소와나무우유', ['소와나무', '동원우유']],
  ['파스퇴르바른목장우유', ['파스퇴르']],
  ['건국닥터유haccp전용순한착한목장우유', ['건국우유']],
  ['빙그레굿모닝우유', ['빙그레', '굿모닝우유']],
  ['monsterenergy', ['몬스터', '몬스터에너지']],
  ['redbull', ['레드불']],
  ['celsius', ['셀시우스']],
  ['xsenergy', ['XS에너지']],
  ['오리온초코파이정情', ['초코파이', '오리온 초코파이']],
  ['부채표후시딘', ['후시딘']],
  ['오떼르말아벤느avene', ['아벤느']],
  ['라로슈포제larocheposay', ['라로슈포제']],
  ['차앤박cnp', ['차앤박', 'CNP']],

  // 4) 가전 · 보일러 · 자동차 · 통신 · 구호단체 · 건설
  ['lgtromm트롬', ['트롬', 'LG 트롬']],
  ['lgtromm트롬워시콤보올인원세탁건조기', ['LG 트롬', '트롬 워시콤보']],
  ['lgdios디오스', ['디오스', 'LG 디오스']],
  ['lgdios디오스광파오븐', ['디오스', 'LG 디오스']],
  ['lgobjet오브제', ['오브제', 'LG 오브제']],
  ['lgwhisen휘센', ['휘센', 'LG 휘센']],
  ['lgsignature시그니처', ['LG 시그니처', '시그니처']],
  ['삼성bespoke비스포크', ['비스포크', '삼성 비스포크']],
  ['삼성전자bespoke비스포크세탁기', ['비스포크', '삼성 비스포크']],
  ['삼성비스포크ai콤보올인원세탁건조기', ['삼성 비스포크', '비스포크']],
  ['위니아딤채', ['딤채', '위니아 딤채']],
  ['귀뚜라미거꾸로보일러', ['귀뚜라미', '귀뚜라미보일러']],
  ['귀뚜라미콘덴싱가스보일러', ['귀뚜라미', '귀뚜라미보일러']],
  ['경동나비엔콘덴싱보일러', ['경동나비엔', '경동보일러']],
  ['린나이콘덴싱가스보일러', ['린나이', '린나이보일러']],
  ['린나이가스보일러', ['린나이', '린나이보일러']],
  ['린나이스마트보일러', ['린나이']],
  ['대성쎌틱콘덴싱보일러', ['대성쎌틱', '대성보일러']],
  ['대성sline에스라인콘덴싱', ['대성보일러', '대성쎌틱']],
  ['대성sclass에스클래스콘덴싱', ['대성보일러', '대성쎌틱']],
  ['초록우산어린이재단', ['초록우산', '초록우산 어린이재단']],
  ['한국국제기아대책기구', ['기아대책']],
  ['한국컴패션', ['컴패션', '한국컴패션']],
  ['유엔난민기구unhcr', ['유엔난민기구']],
  ['dl이앤씨구대림e편한세상', ['e편한세상', '이편한세상']],
  ['dl이앤씨구대림건설아크로acro', ['아크로']],
  ['메르세데스벤츠', ['벤츠']],
  ['bmwx시리즈대형x5x6x7xm', ['BMW X5', 'BMW']],
  ['bmwx시리즈준중형중형x1x2x3', ['BMW X3', 'BMW']],
  ['BMW12시리즈'.toLowerCase(), ['BMW']],
  ['bmw34시리즈', ['BMW 3시리즈', 'BMW']],
  ['bmw5시리즈', ['BMW 5시리즈', '5시리즈']],
  ['벤츠clac클래스', ['벤츠 C클래스', '벤츠']],
  ['벤츠e클래스', ['벤츠 E클래스', 'E클래스']],
  ['벤츠glbglc', ['벤츠 GLC', '벤츠']],
  ['벤츠glegls', ['벤츠 GLE', '벤츠']],
  ['제네시스g시리즈g70g80', ['제네시스 G80', '제네시스']],
  ['제네시스gv시리즈gv70gv80', ['제네시스 GV80', 'GV70']],
  ['아우디a시리즈a3a5a6', ['아우디 A6', '아우디']],
  ['아우디q시리즈q3q5q7q8', ['아우디 Q5', '아우디']],
  ['볼보xc시리즈xc40xc60xc90', ['볼보 XC60', '볼보']],
  ['르노코리아suv아르카나qm6필랑트', ['QM6', '르노 QM6']],
  ['토요타세단해치백캠리프리우스', ['캠리', '토요타 캠리']],
  ['토요타suv미니밴라브4알파드시어나', ['토요타 라브4', '라브4']],
  ['토요타suv미니밴라브4알파드시에나', ['토요타 라브4', '라브4']],
  ['혼다suv미니밴crv파일럿오딧세이', ['혼다 CR-V', '혼다']],
  ['랜드로버디펜더디스커버리레인지로버', ['레인지로버', '랜드로버']],
  ['렉서스suv미니밴uxnxrxlxlm', ['렉서스 NX', '렉서스']],
  ['지프랭글러그랜드체로키', ['지프', '랭글러']],
  ['포드브롱코익스플로러', ['포드 익스플로러', '포드']],
  ['쉐보레트랙스트레일블레이저', ['쉐보레 트랙스', '트랙스']],
  ['kgm액티언토레스', ['토레스', '액티언']],
  ['kt기가인터넷', ['KT', 'KT 인터넷']],
  ['sk브로드밴드기가인터넷', ['SK브로드밴드', 'SK 인터넷']],
  ['lgu+기가인터넷', ['LG유플러스', '유플러스 인터넷']],
  ['lgu기가인터넷', ['LG유플러스', '유플러스 인터넷']],
  ['lg헬로비전기가인터넷', ['헬로비전', 'LG헬로비전']],
  ['kt스카이라이프기가인터넷', ['스카이라이프', 'KT스카이라이프']]
]);

/**
 * 품목명 중복 접미어를 유지해야 자연스러운 시설·기관형 품목 판별
 * (예: '경희대 한방병원', '울산대학교병원', '안성휴게소' 등은 접미어를 떼면 안 됨)
 */
const KEEP_CATEGORY_SUFFIX_RE = /(병원|의원|클리닉|검진센터|대학교|대학|대학원|휴게소|미술관|박물관|공항|리조트|호텔|백화점|아울렛|면세점|마트|편의점|약국|서점|극장|영화관|은행|증권|보험|금거래소|렌터카|렌트카|고속)$/;

/**
 * 공식 코드북 브랜드명을 문항 1 (1-1~1-4 비보조 인지도) 텍스트박스 입력용 일상 구어체로 변환
 *
 * @param {string} rawBrand 공식 코드북 브랜드명 (예: "넷플릭스(넷플릭스서비시스코리아)")
 * @param {string} [categoryName=''] 산업군명 (예: "OTT플랫폼", "김치", "지방은행")
 * @param {number} [seed=0] 응답자·슬롯 결정론적 시드
 * @returns {string} 실제 소비자가 주관식 칸에 입력하는 자연스러운 브랜드명
 */
export function formatKbpiSpokenUnaidedBrand(rawBrand = '', categoryName = '', seed = 0) {
  const raw = String(rawBrand || '').replace(/\s+/g, ' ').trim();
  if (!raw || raw === '없음' || /^없음\s*\(/i.test(raw)) return raw;

  const numSeed = Math.abs(Number(seed) || 0);
  const cKey = compactNorm(raw);

  // 1) 고빈도·특수 표기 사전 우선 매칭
  if (DIRECT_COLLOQUIAL_BRAND_MAP.has(cKey)) {
    const variants = DIRECT_COLLOQUIAL_BRAND_MAP.get(cKey);
    return variants[numSeed % variants.length];
  }

  let working = raw;

  // 2) 대괄호 부연 설명 제거 (예: "엠프로 프로바이오틱[hy(구. 한국야쿠르트)]" -> "엠프로 프로바이오틱")
  working = working.replace(/\[[^\]]*\]/g, ' ').replace(/\s+/g, ' ').trim();

  // 3) 영문 외곽 + 한글 발음 괄호 패턴 처리
  //    예: "UNIQLO(유니클로)" -> "유니클로", "8seconds(에잇세컨즈)" -> "에잇세컨즈",
  //        "LG Objet(오브제) 청소기" -> "LG 오브제" / "오브제"
  const leadAsciiParenMatch = working.match(/^([A-Za-z0-9\s.&+\-_/]+?)\s*\(([^)]*[가-힣][^)]*)\)(.*)$/);
  if (leadAsciiParenMatch) {
    const leadAscii = leadAsciiParenMatch[1].trim();
    const insideHangul = leadAsciiParenMatch[2].trim();
    const tailRest = leadAsciiParenMatch[3].replace(/\([^)]*\)/g, ' ').replace(/\s+/g, ' ').trim();
    const upperLead = leadAscii.replace(/\s+/g, '').toUpperCase();

    const isOldNameParen = /^구\.?\s*/.test(insideHangul);
    const isOwnerCompany = COMPANY_OR_OWNER_PAREN_RE.test(insideHangul) && !insideHangul.includes('웨이브');

    if (isOldNameParen) {
      // 예: "NOL (구.NOL인터파크)" -> 옛이름이 더 친숙하면 옛이름 또는 신규명 정리
      const cleanOld = insideHangul.replace(/^구\.?\s*/, '').trim();
      working = (cleanOld && numSeed % 2 === 0) ? cleanOld : leadAscii;
    } else if (!isOwnerCompany && !SHORT_UNIVERSAL_ACRONYMS.has(upperLead)) {
      // "LG Objet(오브제)" 처럼 앞에 대기업 영문 약어(LG/SK/KT/GS/CJ) + 영문 서브브랜드가 결합된 경우
      const makerPrefixMatch = leadAscii.match(/^(LG|SK|KT|GS|CJ|KB|NH|DB|HD)\s+[A-Za-z0-9\-_]+$/i);
      if (makerPrefixMatch) {
        const maker = makerPrefixMatch[1].toUpperCase();
        working = (numSeed % 2 === 0) ? insideHangul : `${maker} ${insideHangul}`;
      } else {
        working = tailRest && !/[가-힣]/.test(tailRest) ? insideHangul : (insideHangul || leadAscii);
      }
    } else {
      working = `${leadAscii} ${tailRest}`.trim();
    }
  }

  // 4) "(구. 옛이름)" 일반 처리: 괄호 문구 제거 (단, iM뱅크 등 리브랜딩 직후 품목은 구 사명도 자연 허용)
  working = working.replace(/\(\s*구\.?\s*[^)]*\)/g, ' ');

  // 5) 모든 잔여 괄호 "(영문명)", "(법인명)", "(중첩괄호(KCT))" 완전 제거
  while (/\([^()]*\)/.test(working)) {
    working = working.replace(/\([^()]*\)/g, ' ');
  }
  working = working.replace(/[()[\]]+/g, ' ').replace(/\s+/g, ' ').trim();

  // 6) 금융지주 영문 접두어 자연 생략 (예: BNK부산은행 -> 부산은행, JB전북은행 -> 전북은행, KB국민카드 -> 국민카드)
  const finPrefixMatch = working.match(/^(BNK|DGB|JB|KB|NH|IBK|Sh|SC|KDB)\s*([가-힣]{2,}(?:은행|카드|체크카드|증권|캐피탈|생명|손해보험|화재|저축은행))$/i);
  if (finPrefixMatch) {
    const coreFinName = finPrefixMatch[2].trim();
    // 실제 응답자 약 75%는 지주 영문 약어 없이 "부산은행", "국민은행", "농협카드" 등으로 응답
    if (numSeed % 4 !== 3) {
      working = coreFinName;
    }
  }

  // 7) 국산 완성차(현대/기아/KGM) 제조사+차종 표기 시 차종 단독 응답 자연 혼용 (예: "현대 그랜저" -> "그랜저" / "현대 그랜저")
  if (/승용차|SUV|자동차|전기차/.test(String(categoryName || ''))) {
    const carMatch = working.match(/^(현대|기아|KGM|르노코리아|쉐보레)\s+([가-힣A-Za-z0-9]{2,}(?:\s+[가-힣A-Za-z0-9]+)?)$/);
    if (carMatch && carMatch[2].length >= 2 && !/^SUV$/i.test(carMatch[2])) {
      if (numSeed % 3 !== 2) {
        working = carMatch[2].trim();
      }
    }
  }

  // 8) 품목명 중복 접미어 자연 축약 (예: [김치] "비비고 김치" -> "비비고", [텀블러] "스타벅스 텀블러" -> "스타벅스", [다이어트 유산균] "락토핏 다이어트" -> "락토핏")
  const cleanCat = String(categoryName || '').replace(/\([^)]*\)/g, '').trim();
  if (cleanCat && !KEEP_CATEGORY_SUFFIX_RE.test(cleanCat)) {
    const suffixCandidates = [cleanCat];
    if (cleanCat.includes(' ')) {
      const parts = cleanCat.split(/\s+/).filter(p => p.length >= 2);
      suffixCandidates.push(...parts);
    }
    if (cleanCat === '참치캔') suffixCandidates.push('참치');
    if (cleanCat.endsWith('보일러')) suffixCandidates.push('콘덴싱보일러', '콘덴싱 가스보일러', '가스보일러', '보일러');
    if (cleanCat.endsWith('세탁기')) suffixCandidates.push('드럼세탁기', '세탁기');
    if (cleanCat.endsWith('에어컨')) suffixCandidates.push('에어컨');

    for (const sfx of suffixCandidates) {
      if (!sfx || KEEP_CATEGORY_SUFFIX_RE.test(sfx)) continue;
      if (working.endsWith(` ${sfx}`)) {
        const stem = working.slice(0, working.length - sfx.length - 1).trim();
        // 어간이 2글자 이상이고 일반 수식어가 아닌 고유 브랜드명일 때 약 75% 비중으로 축약
        if (stem.length >= 2 && !/^(기타|국내|수입|일반|프리미엄)$/.test(stem)) {
          if (numSeed % 4 !== 3) {
            working = stem;
          }
          break;
        }
      }
    }
  }

  // 9) 최종 공백·기호 정리 (빈 문자열 폴백 방지)
  working = working.replace(/\s+/g, ' ').trim();
  return working || raw;
}

/**
 * 공식 코드북 브랜드명과 문항 1 구어체 입력 브랜드명이 동일 브랜드인지 동치 판별
 * (리포트 검수 및 Q2~Q5 역추적 호환용)
 */
export function areKbpiBrandsColloquiallyEquivalent(officialBrand = '', spokenBrand = '', categoryName = '') {
  const a = compactNorm(officialBrand);
  const b = compactNorm(spokenBrand);
  if (!a || !b) return false;
  if (a === b || a.includes(b) || b.includes(a)) return true;

  for (let s = 0; s < 6; s++) {
    const cand = compactNorm(formatKbpiSpokenUnaidedBrand(officialBrand, categoryName, s));
    if (cand && (cand === b || cand.includes(b) || b.includes(cand))) {
      return true;
    }
  }
  return false;
}
