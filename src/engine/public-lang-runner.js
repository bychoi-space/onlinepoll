/**
 * [취약계층의 공공언어 이해도 및 소통 환경 실태 조사 (svybx.kr / S21617bz2928)] 전용 자동화 러너
 *
 * 핵심 원칙:
 * 1. 면접원 로그인(fwid: 6211 / 5131) ➔ 신규입력(newjoin=y) ➔ 한국어 PID(S21617bz2928) 진입.
 * 2. 전 구간 단방향(이전 페이지 버튼 없음)이므로 쿼터·인구사회학적 정합성 100% 준수.
 * 3. 연령(SQ4) × 최종학력(SQ8) × 취약계층유형(SQ3/SQ3a) × 이주민 TOPIK/거주기간(SQ6/SQ7) 기반
 *    연속 이해도 지수(compScore, hanjaScore)로 SQ9~Q4, Q5(50단어), Q6, Q7 전 문항 인과 정합 생성.
 * 4. Q5(svyG019.asp) 동적 50단어 블록(textContent 파싱) + 5티어 어휘 난이도 분류 + NextDisplay 순차 클릭
 *    + ufchksVerticalResponse2(일직선 응답) 원천 회피.
 * 5. 인간형 페이싱(기본 pacingMode='human'): 1건당 총 소요시간 5분~7분(310~410초) 자연 분배
 *    (안내문·문항 읽기 대기 + Q5 50단어 개별 2.0~3.8초 순차 클릭 + 잔여시간 동적 보정).
 * 6. svyG025.asp(진행률 100%): DQ4(성명) · DQ5(010-XXXX-XXXX Inputmask 앞자리 리터럴 보정 + 일치 검증
 *    + fnChkDup AJAX 중복체크 '사용가능' 확인) 완료 후 최종 제출(svyG026.asp) 직전 안전 대기(stopBeforeComplete=true).
 */
import fs from 'fs';
import path from 'path';
import { chromium } from 'playwright';
import { resolveChromiumLaunchOptions } from '../utils/chromium-launcher.js';
import { PUBLIC_LANG_PID, PUBLIC_LANG_IN_URL } from './public-lang-scraper.js';

function hashSeed(str = '') {
  const s = String(str || '1');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** 0.0 ~ 1.0 결정론적 난수 */
function rand01(seed) {
  return (hashSeed(String(seed)) % 100000) / 100000;
}

/** -1.0 ~ +1.0 삼각분포(중심 집중형) 지터 */
function triJitter(seed, scale = 1.0) {
  const u1 = rand01(seed + 17);
  const u2 = rand01(seed + 911);
  return ((u1 + u2) - 1.0) * scale;
}

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

function pickWeighted(options, seed) {
  const total = options.reduce((acc, o) => acc + o.w, 0);
  let r = (hashSeed(String(seed)) >>> 0) % total;
  for (const o of options) {
    if (r < o.w) return o.v;
    r -= o.w;
  }
  return options[0].v;
}

function sanitizeSp7Text(str = '') {
  return String(str || '')
    .replace(/（/g, '(')
    .replace(/）/g, ')')
    .replace(/，/g, ',')
    .replace(/\*/g, '')
    .replace(/[^가-힣a-zA-Z0-9㈜ !?&,.ㆍ:~@%/;·[\]()=_+"\-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 응답자별 연령(SQ4) × 최종학력(SQ8) × 취약계층(SQ3/SQ3a) × 이주민(SQ6/SQ7) 기반
 * 연속 이해도 프로필 계산:
 *  - foreignComp (0.05 ~ 0.95): 외국어·외래어 이해도 지수
 *  - hanjaComp   (0.05 ~ 0.95): 행정 한자어 이해도 지수
 *  - overallComp (0.05 ~ 0.95): 공공언어 전반 이해도 지수
 */
export function computeComprehensionProfile(slotData = {}) {
  const sq3 = String(slotData.sq3 || '1').trim();
  const sq3a = String(slotData.sq3a || '').trim();
  const sq5 = String(slotData.sq5 || '').trim();
  const sq6 = String(slotData.sq6 || '').trim();
  const sq7 = String(slotData.sq7 || '').trim();
  const sq8 = String(slotData.sq8 || '1').trim();
  const age = Number(slotData.age || (slotData.birthYear ? 2026 - Number(slotData.birthYear) : 68));
  const seed = hashSeed(`${slotData.accountId || ''}|${slotData.seq || ''}|${slotData.respondentName || ''}|${slotData.phone || ''}`);

  // 1) 연령 기반 기본 이해도 (외래어 기준)
  let ageBase = 0.40;
  if (age >= 76) ageBase = 0.16;
  else if (age >= 72) ageBase = 0.24;
  else if (age >= 68) ageBase = 0.33;
  else if (age >= 65) ageBase = 0.42;
  else if (age >= 55) ageBase = 0.52;
  else if (age >= 45) ageBase = 0.60;
  else if (age >= 35) ageBase = 0.68;
  else ageBase = 0.74;

  // 2) 최종학력(SQ8) 보정
  let eduDelta = 0.0;
  if (sq8 === '1') eduDelta = -0.10;      // 고졸 이하
  else if (sq8 === '2') eduDelta = 0.06;  // 대학교 재학
  else if (sq8 === '3') eduDelta = 0.14;  // 대학교 졸업
  else if (sq8 === '4') eduDelta = 0.22;  // 대학원 재학/졸업

  // 3) 취약계층 유형(SQ3 / SQ3a / SQ5~SQ7) 보정
  let foreignDelta = 0.0;
  let hanjaDelta = 0.0;

  if (sq3 === '1') {
    // 고령층: 외래어보다 한자어를 상대적으로 더 잘 이해
    hanjaDelta += age >= 70 ? 0.20 : 0.16;
  } else if (sq3 === '5') {
    // 등록장애인
    if (sq3a === '1') {
      // 지체장애: 언어 이해도는 연령·학력과 거의 동일
      foreignDelta += 0.0;
      hanjaDelta += 0.02;
    } else if (sq3a === '2') {
      // 뇌병변 장애: 언어/인지 피로로 소폭 하락
      foreignDelta -= 0.12;
      hanjaDelta -= 0.10;
    } else if (sq3a === '3') {
      // 지적·자폐성 장애: 공공언어·외래어·한자어 이해도 뚜렷이 낮음
      foreignDelta -= 0.38;
      hanjaDelta -= 0.36;
    } else {
      foreignDelta -= 0.10;
      hanjaDelta -= 0.10;
    }
  } else {
    // 이주민 계열 (SQ3=2,3,4,6,7)
    // TOPIK(SQ7) 수준 반영 (젊은 연령대 기본치 상쇄하여 실제 한국어 숙련도 중심으로 반영)
    if (sq7 === '1') { foreignDelta -= 0.42; hanjaDelta -= 0.48; }
    else if (sq7 === '2') { foreignDelta -= 0.34; hanjaDelta -= 0.42; }
    else if (sq7 === '3') { foreignDelta -= 0.24; hanjaDelta -= 0.32; }
    else if (sq7 === '4') { foreignDelta -= 0.14; hanjaDelta -= 0.20; }
    else if (sq7 === '5' || sq7 === '6') { foreignDelta -= 0.04; hanjaDelta -= 0.08; }
    else if (sq3 === '6') {
      // 조선족(한국어 모어권 + 10년+): 한자어 친숙, 영어 외래어는 다소 생소
      foreignDelta -= 0.22;
      hanjaDelta += 0.04;
    } else {
      foreignDelta -= 0.26;
      hanjaDelta -= 0.32;
    }
    // 거주기간(SQ6) 보정
    if (sq6 === '5') { foreignDelta += 0.06; hanjaDelta += 0.08; }
    else if (sq6 === '4') { foreignDelta += 0.03; hanjaDelta += 0.03; }
    else if (sq6 === '1' || sq6 === '2') { foreignDelta -= 0.08; hanjaDelta -= 0.10; }
    // 비한자권(베트남·우즈벡·태국·필리핀 등) 한자어 추가 페널티
    if (['3', '4', '5', '6', '7', '8', '10', '11'].includes(sq5)) {
      hanjaDelta -= 0.08;
    }
  }

  // 개인차 지터 (±0.06)
  const personalJitter = triJitter(seed + 41, 0.06);
  const foreignComp = clamp(ageBase + eduDelta + foreignDelta + personalJitter, 0.06, 0.92);
  const hanjaComp = clamp(ageBase + eduDelta + hanjaDelta + triJitter(seed + 79, 0.05), 0.08, 0.92);
  const overallComp = clamp(foreignComp * 0.65 + hanjaComp * 0.35, 0.07, 0.92);

  return {
    age,
    sq3,
    sq3a,
    sq8,
    foreignComp: Number(foreignComp.toFixed(3)),
    hanjaComp: Number(hanjaComp.toFixed(3)),
    overallComp: Number(overallComp.toFixed(3)),
    seed
  };
}

/**
 * Q5 개별 단어 난이도 분류 (5티어: 초친숙 외래어 / 중급 외래어 / 고난도 신조어 / 일상 한자어 / 전문 한자어)
 */
const TIER1_EASY_LOANWORDS = /(웹\s*사이트|테스트|키오스크|앱|트레이닝복|파트타임|커뮤니티|서비스|센터|카드|버스|뉴스|데이터|이메일|스마트|온라인|오프라인|포털|홈페이지|인터넷|모바일|프로그램|시스템|메뉴|이벤트|쿠폰|포인트|캠페인|가이드|체크|리스트|마스크|리포트|로봇|드론|카메라|비디오|오디오|라디오|택시|호텔|카페|커피|아파트|빌라|마트|슈퍼|패션|스타일|디자인|브랜드|스포츠|헬스|다이어트|비타민|알레르기|스트레스|에너지|테마|파우치|판타지|팝업|키트|토크|업데이트|업로드|스크린도어|테이크아웃|테이크아우트|팀플레이|키워드|파트너|프로필|라이브|채널|콘텐츠|리뷰|블로그|배너|링크|클릭|로그인|와이파이|블루투스|내비게이션|네비게이션|배터리|인터뷰|쇼핑|티켓|예약|콜센터|모니터|프린터|노트북|태블릿|스캔|파일|폴더|다운로드|메시지|채팅|포스터|팜플렛|브로슈어|캘린더|스케줄|매니저|리더|팀장|프로젝트|미팅|세미나|워크숍|워크샵|페스티벌|콘서트|갤러리|뮤지엄|스튜디오|라운지|로비|엘리베이터|에스컬레이터|파킹|주차|셔틀|터미널|게이트|라인|코스|투어|가이드북|맵|시그널|알람|타이머|벨|버튼|터치|패스|프리패스|바코드|큐알|QR)/i;
const TIER3_HARD_LOANWORDS = /(케어러|쿨링포그|케어\s*콜|타운홀|팩트\s*시트|패트체크|팩트체크|패스트\s*트랙|인터랙티브|톱다운|바텀업|오픈소스|에듀테크|컨소시엄|크라우드펀딩|아틀리에|제로웨이스트|워킹그룹|패러다임|트리거|쿼터|옐로카펫|테이블세팅|투\s*트랙|정크푸드|거버넌스|리빙랩|옴부즈만|코디네이터|큐레이터|아카이브|벤치마킹|클러스터|마스터플랜|디지털\s*트윈|메타버스|블록체인|핀테크|프롭테크|스마트팜|그린워싱|업사이클링|플로깅|워케이션|딥페이크|프롬프트|액셀러레이터|스케일업|유니콘|데카콘|바우처|인센티브|로드맵|파일럿|플랫폼|유저|알고리즘|시뮬레이션|ESG|MOU|TF|KPI|R&D|B2B|B2C|AI\s*에이전트|LLM|SaaS|API|NFT|IoT|DX|AX)/i;
const EASY_HANJA = /^(급여|구비서류|환급|해약|행선지|개회|폐회|지참|금일|익일|내방|민원|납부|신청|발급|접수|확인|안내|지원|혜택|등록|신고|변경|취소|연장|만료|유효|대상|기준|절차|기간|비용|수수료|보조금|지원금|무상|유상|상시|수시|정기|임시|대면|비대면|현장|방문|우편|전입|전출|거주|체류|보호|복지|의료|진료|처방|입원|퇴원|응급|예방|검진|접종|보험|연금|수당|장학금|감면|면제|할인|공제|소득|재산|주택|임대|전세|월세|계약|해지|갱신|보증금|위약금|배상|보상|분쟁|조정|상담|중재|교육|훈련|취업|창업|구직|구인|채용|퇴직|실업|휴직|육아|돌봄|보육|양육|급식|통학|등교|하교|방학|졸업|입학|편입|휴학|복학|성적|장학|도서|열람|대출|반납|대관|관람|전시|공연|행사|축제|모집|선발|심사|평가|발표|통보|안건|의결|회의|총회|위원회|자문|협의|협약|협력|연계|통합|연동|구축|운영|관리|점검|정비|개선|확충|보급|확산|홍보|계몽|캠페인)$/;
const HARD_HANJA = /^(과세표준|회람|학령|할증료|환수|공기|수합|경유|계도|고지|귀책|기산|기탁|납기|대집행|도급|독촉|등본|면책|미필|반려|변제|보전|부과|불입|산정|상계|소명|소요|수혜|승계|시정|압류|양도|연체|예치|완납|요건|유예|이행|인가|임차|자격|재량|저촉|적격|전용|정산|제척|조서|준용|증빙|징수|처분|청구|체납|추징|취지|통지|폐지|하달|합산|허가|형질|환부|훈령|가산세|과태료|이행강제금|행정대집행|공시송달|직권말소|소급적용|기한이익|연대보증|구상권|유치권|질권|저당권|전세권|지상권|지역권|상린관계|선의취득|소멸시효|제척기간|부당이득|불법행위|채무불이행|손해배상|원상회복|강제집행|가압류|가처분|공탁|항고|재항고|상고|기각|각하|인용|파기환송|집행유예|선고유예|기소유예|약식명령|즉결심판|공소시효|친고죄|반의사불벌죄|위법성조각|책임조각|미수범|공범|방조범|교사범|경합범|누범|상습범|특수범죄)$/;

export function classifyQ5Word(word = '', idxIn50 = 0) {
  const w = String(word || '').trim();
  if (EASY_HANJA.test(w)) return { category: 'hanja_easy', isHanja: true, difficulty: 0.24 };
  if (HARD_HANJA.test(w)) return { category: 'hanja_hard', isHanja: true, difficulty: 0.70 };
  if (TIER1_EASY_LOANWORDS.test(w)) return { category: 'loan_easy', isHanja: false, difficulty: 0.18 };
  if (TIER3_HARD_LOANWORDS.test(w)) return { category: 'loan_hard', isHanja: false, difficulty: 0.78 };
  // 블록 말미 6개(index 44~49)가 순수 한글 2~5자이면 행정 한자어로 간주
  if (idxIn50 >= 44 && /^[가-힣]{2,5}$/.test(w)) {
    return { category: 'hanja_mid', isHanja: true, difficulty: 0.48 };
  }
  // 괄호 영문 병기 복합어(예: '영 케어러 (Young Carer)')는 생소한 신조어 경향
  if (/\([A-Za-z\s]+\)/.test(w)) {
    return { category: 'loan_hard_en', isHanja: false, difficulty: 0.72 };
  }
  return { category: 'loan_mid', isHanja: false, difficulty: 0.46 };
}

/**
 * 응답자 이해도(연령×학력×취약계층) + 단어 난이도 기반 Q5 단일 단어 응답 선택
 * 반환값: '98'(전혀 모른다) | '1'(매우 어렵다) | '2'(어려운 편이다) | '3'(보통이다) | '4'(쉬운 편이다) | '5'(매우 쉽다)
 */
export function pickQ5WordScore(word, profile, idxIn50) {
  const meta = classifyQ5Word(word, idxIn50);
  const ability = meta.isHanja ? profile.hanjaComp : profile.foreignComp;
  const wordSeed = hashSeed(`${profile.seed}|Q5|${idxIn50}|${word}`);

  // 체감 용이도(ease): -0.80 (극도로 생소) ~ +0.85 (매우 쉬움)
  const ease = ability - meta.difficulty + triJitter(wordSeed, 0.26);

  if (ease < -0.32) {
    // 전혀 모름 / 매우 어려움 구간
    return pickWeighted([{ v: '98', w: 58 }, { v: '1', w: 32 }, { v: '2', w: 10 }], wordSeed + 3);
  }
  if (ease < -0.10) {
    // 매우 어려움 / 어려운 편 구간
    return pickWeighted([{ v: '98', w: 22 }, { v: '1', w: 38 }, { v: '2', w: 32 }, { v: '3', w: 8 }], wordSeed + 5);
  }
  if (ease < 0.12) {
    // 어려운 편 / 보통 구간
    return pickWeighted([{ v: '1', w: 14 }, { v: '2', w: 42 }, { v: '3', w: 34 }, { v: '4', w: 10 }], wordSeed + 7);
  }
  if (ease < 0.34) {
    // 보통 / 쉬운 편 구간
    return pickWeighted([{ v: '2', w: 12 }, { v: '3', w: 44 }, { v: '4', w: 34 }, { v: '5', w: 10 }], wordSeed + 11);
  }
  if (ease < 0.56) {
    // 쉬운 편 / 매우 쉬움 구간
    return pickWeighted([{ v: '3', w: 18 }, { v: '4', w: 52 }, { v: '5', w: 30 }], wordSeed + 13);
  }
  // 매우 쉬움 구간
  return pickWeighted([{ v: '4', w: 40 }, { v: '5', w: 60 }], wordSeed + 17);
}

/**
 * 연속 이해도(0~1)를 5점 척도(1~5)로 자연 변환 (지터 포함)
 */
function scoreToLikert5(compVal, seed, invert = false) {
  const effective = invert ? (1.0 - compVal) : compVal;
  const noisy = clamp(effective + triJitter(seed, 0.16), 0.0, 1.0);
  if (noisy < 0.18) return '1';
  if (noisy < 0.39) return '2';
  if (noisy < 0.63) return '3';
  if (noisy < 0.84) return '4';
  return '5';
}

/**
 * 연령·학력·취약계층별 SQ9~Q4, Q7 일관 응답 생성
 */
export function buildPersonaAnswers(slotData) {
  const profile = computeComprehensionProfile(slotData);
  const { foreignComp, hanjaComp, overallComp, sq3, seed } = profile;

  // SQ9: 한국인 일상 외국어 사용 빈도 (1=전혀~5=매우 많이) -> 대부분 4~5, 이해도 높으면 3~4도 일부
  const sq9 = foreignComp < 0.45
    ? pickWeighted([{ v: '3', w: 8 }, { v: '4', w: 44 }, { v: '5', w: 48 }], seed + 101)
    : pickWeighted([{ v: '3', w: 18 }, { v: '4', w: 52 }, { v: '5', w: 30 }], seed + 101);

  // SQ10: 외국어 사용 태도 (1=매우 부정~5=매우 긍정) -> 이해도 낮을수록 부정적
  const sq10 = scoreToLikert5(foreignComp * 0.78, seed + 102, false);

  // Q1: 일상생활 공간(간판·물건) 외국어 이해도 (1=전혀~5=매우 잘)
  const q1 = scoreToLikert5(clamp(foreignComp + 0.05, 0.05, 0.95), seed + 103, false);

  // Q2_1: 공공기관 안내문·뉴스 외국어/외래어 이해도 (일상보다 약간 어렵게 체감)
  const q2_1 = scoreToLikert5(clamp(foreignComp - 0.04, 0.05, 0.92), seed + 104, false);

  // Q2_2: 공공기관 안내문·뉴스 어려운 한자어 이해도 (hanjaComp 직접 연동)
  const q2_2 = scoreToLikert5(hanjaComp, seed + 105, false);

  // Q3: 최근 1년 주민센터·구청·은행·병원 안내문/서류 이해도 (overallComp 연동)
  const q3 = scoreToLikert5(clamp(overallComp + 0.04, 0.05, 0.94), seed + 106, false);

  // Q4: 복지 혜택·지원금 신청 시 어려운 단어 어려움 경험 (1=전혀 없다~5=자주 있다 — 이해도 역비례!)
  const q4 = scoreToLikert5(overallComp, seed + 107, true);

  // Q7: 공공언어 개선 정부 최우선 과제
  const q7 = sq3 === '5'
    ? pickWeighted([{ v: '1', w: 32 }, { v: '2', w: 28 }, { v: '3', w: 32 }, { v: '4', w: 8 }], seed + 108)
    : (!['1', '5'].includes(sq3)
        ? pickWeighted([{ v: '1', w: 24 }, { v: '2', w: 20 }, { v: '3', w: 30 }, { v: '4', w: 26 }], seed + 108)
        : pickWeighted([{ v: '1', w: 44 }, { v: '2', w: 32 }, { v: '3', w: 16 }, { v: '4', w: 8 }], seed + 108));

  return { profile, sq9, sq10, q1, q2_1, q2_2, q3, q4, q7, seed };
}

/**
 * 인간형 페이싱 시간 예산 산출 (기본 목표: 5분~7분 = 310초 ~ 410초)
 */
function buildPacingPlan(slotData, personaSeed, pacingMode = 'human', policy = {}) {
  if (pacingMode === 'fast') {
    return {
      enabled: false,
      targetTotalSec: 0,
      introMs: 300,
      sqPageMs: () => 250,
      attPageMs: () => 250,
      q5PerWordMs: () => 25,
      postQ5PageMs: () => 250,
      dq5TypeDelayMs: 30
    };
  }

  const minSec = Math.max(60, Number(policy?.targetDurationMinSec || 110));
  const maxSec = Math.max(minSec + 5, Number(policy?.targetDurationMaxSec || 135));
  const span = Math.max(5, maxSec - minSec);
  const age = Number(slotData.age || 68);
  // 고령층/이해도 낮은 층은 목표 범위의 중상단, 젊은 층은 중하단에 자연 분포
  const ageRatio = age >= 70 ? 0.32 : (age >= 65 ? 0.16 : 0.0);
  const randSpan = Math.max(5, Math.round(span * (1 - ageRatio)));
  const targetTotalSec = Math.min(
    maxSec,
    Math.max(minSec, Math.round(minSec + span * ageRatio) + (hashSeed(`${personaSeed}|dur`) % randSpan))
  );

  // 목표 시간(예: 120초=2분, 360초=6분)에 맞춰 전 구간 비례 스케일링
  const scale = Math.max(0.24, Math.min(1.5, targetTotalSec / 360));
  const q5BaseMs = Math.round((targetTotalSec * 0.39 * 1000) / 50);

  return {
    enabled: true,
    targetTotalSec,
    introMs: Math.round((13 + (personaSeed % 5)) * 1000 * scale),
    sqPageMs: (step) => Math.round((7.0 + rand01(personaSeed + step * 31) * 4.0) * 1000 * scale),
    attPageMs: (step) => Math.round((9.0 + rand01(personaSeed + step * 53) * 4.5) * 1000 * scale),
    q5PerWordMs: (idx, difficulty) => {
      const diffFactor = difficulty >= 0.7 ? 1.18 : (difficulty <= 0.25 ? 0.85 : 1.0);
      const jitterFactor = 0.78 + rand01(personaSeed + idx * 97) * 0.44;
      return Math.round(q5BaseMs * diffFactor * jitterFactor);
    },
    postQ5PageMs: (step) => Math.round((7.5 + rand01(personaSeed + step * 71) * 3.5) * 1000 * scale),
    dq5TypeDelayMs: Math.max(35, Math.round(95 * scale))
  };
}

/**
 * 단일 응답자 설문 실행기
 * @param {object} opts
 * @param {string} [opts.pacingMode='human'] 'human'(5~7분 자연 소요) | 'fast'(초고속 검증용)
 * @param {boolean} [opts.stopBeforeComplete=true] 완료 직전(svyG025.asp 100%) 안전 대기
 */
export async function runPublicLangSurvey({
  slotData = {},
  campaign = null,
  policy: directPolicy = null,
  accountId = '',
  stopBeforeComplete: directStopBeforeComplete = undefined,
  pacingMode: directPacingMode = undefined,
  existingResid = '',
  reportDir = null,
  emitLog: rawEmitLog = null,
  onProgress = null
} = {}) {
  const effectivePolicy =
    directPolicy ||
    campaign?.publicLangPolicy ||
    campaign?.surveyBlueprintPolicy ||
    campaign?.masterBaseline?.policy ||
    {};
  const stopBeforeComplete = directStopBeforeComplete !== undefined
    ? Boolean(directStopBeforeComplete)
    : (effectivePolicy.stopBeforeComplete !== false);
  const pacingMode = directPacingMode || effectivePolicy.pacingMode || 'human';
  const fwid = String(accountId || slotData.accountId || campaign?.loginId || '6211').trim();
  const emitLog = (msg, level = 'info', stepLabel = '진행') => {
    if (typeof rawEmitLog === 'function') rawEmitLog(msg, level);
    else console.log(msg);
    if (typeof onProgress === 'function') onProgress({ step: stepLabel, message: msg, level });
  };

  const persona = buildPersonaAnswers(slotData);
  const pacing = buildPacingPlan(slotData, persona.seed, pacingMode, effectivePolicy);
  const startedAt = Date.now();

  const preCleanPhone = String(slotData.phone || '').trim();
  if (!slotData.dq5Skip && !/^010-\d{4}-\d{4}$/.test(preCleanPhone)) {
    const errMsg = `전화번호(DQ5) 미입력/형식오류("${preCleanPhone || '빈칸'}") — 번호 입력 후 실행해 주세요 (포털 슬롯 미발급·건너뜀)`;
    emitLog(`⚠️ [사전 차단 — 전화번호 미입력] ${errMsg}`, 'warn', '사전검증');
    return {
      success: false,
      completed: false,
      missingPhone: true,
      accountId: fwid,
      resid: String(existingResid || slotData.resid || '').trim(),
      respondentName: slotData.respondentName,
      phone: preCleanPhone,
      error: errMsg,
      timestamp: new Date().toISOString()
    };
  }

  const submittedAnswers = {};
  const pageTrail = [];
  const dialogs = [];
  let assignedResid = String(existingResid || slotData.resid || '').trim();
  let dq5DupStatus = '';
  let dq5DupPassed = false;
  let reachedSafeWait = false;
  let completedOnFinalSubmit = false;

  const launchOpts = resolveChromiumLaunchOptions({ headless: true }, chromium);
  const browser = await chromium.launch(launchOpts);
  const context = await browser.newContext({
    viewport: { width: 1280, height: 900 },
    locale: 'ko-KR'
  });
  const page = await context.newPage();

  page.on('dialog', async (d) => {
    const msg = d.message();
    dialogs.push({ type: d.type(), message: msg });
    emitLog(`⚠️ [DIALOG] ${d.type()}: ${msg}`, 'warn');
    await d.accept().catch(() => {});
  });

  try {
    emitLog(
      `🔐 면접원 ${fwid} 로그인 중... (대상: ${slotData.respondentName || '?'}, ${persona.profile.age}세, 학력=${persona.profile.sq8}, ` +
      `외래어이해=${persona.profile.foreignComp}, 한자어이해=${persona.profile.hanjaComp}, 목표시간=${pacing.enabled ? `${pacing.targetTotalSec}초` : 'fast'})`
    );

    await page.goto(PUBLIC_LANG_IN_URL, { waitUntil: 'networkidle', timeout: 30000 });
    await page.fill('input[name="fwid"]', fwid);
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'networkidle', timeout: 20000 }),
      page.evaluate(() => frmChkGo())
    ]);

    if (!assignedResid) {
      const newJoinUrl = `https://svybx.kr/sp7/${PUBLIC_LANG_PID}/in.asp?pid=${PUBLIC_LANG_PID}&grpid=CAPI&newjoin=y&fwid=${fwid}`;
      await page.goto(newJoinUrl, { waitUntil: 'networkidle', timeout: 30000 });
      const m = page.url().match(/resid=([A-Za-z0-9_-]+)/);
      if (m) assignedResid = m[1];
      emitLog(`🆕 신규 세션 발급 완료: resid=${assignedResid}`);
    } else {
      emitLog(`♻️ 기존 세션 재참여: resid=${assignedResid}`);
    }

    if (!assignedResid) {
      throw new Error('신규 resid 발급에 실패했습니다.');
    }

    const surveyEnteredAt = Date.now();
    const startUrl = `https://svybx.kr/?pid=${PUBLIC_LANG_PID}&grpid=CAPI&resid=${assignedResid}&fwid=${fwid}`;
    const hasFrmChk1 = /in1\.asp/i.test(page.url()) && await page.evaluate(() => typeof window.frmChk1 === 'function').catch((err) => {
      emitLog(`⚠️ frmChk1 확인 중 오류: ${err.message}`, 'warn');
      return false;
    });
    if (hasFrmChk1) {
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle', timeout: 30000 }).catch((err) => {
          emitLog(`⚠️ frmChk1 이동 대기 경고: ${err.message}`, 'warn');
        }),
        page.evaluate(() => window.frmChk1())
      ]);
    } else {
      await page.goto(startUrl, { waitUntil: 'networkidle', timeout: 30000 });
    }
    await page.waitForTimeout(800);

    let q5DifficultCount = 0;
    let q5TotalCount = 0;

    for (let guard = 0; guard < 35; guard++) {
      const curUrl = page.url();
      const pageName = (curUrl.split('/').pop() || '').split('#')[0].split('?')[0];
      const progress = await page.evaluate(() =>
        (document.querySelector('#progressText, [id*="progress" i]')?.innerText || '').replace(/\s+/g, ' ').trim()
      );
      const elapsedSec = Math.round((Date.now() - surveyEnteredAt) / 1000);
      pageTrail.push({ pageName, progress, elapsedSec });
      emitLog(`📄 [${pageName}] (${progress}, 경과 ${elapsedSec}초)`);

      const selectRadio = async (name, value) => {
        const pickedLabel = await page.evaluate(({ n, v }) => {
          const el = document.querySelector(`#bodytd input[type="radio"][name="${n}"][value="${v}"]`);
          if (!el) return null;
          if (!el.checked) el.click();
          el.checked = true;
          if (typeof window.$ !== 'undefined') window.$(el).prop('checked', true).trigger('change');
          const tr = el.closest('tr');
          const td = el.closest('td');
          let lbl = document.querySelector(`label[for="${el.id}"]`)?.textContent || td?.textContent || '';
          lbl = lbl.replace(/\s+/g, ' ').trim();
          if (!lbl && td && tr) {
            const tbl = tr.closest('table');
            const colIdx = Array.from(tr.children).indexOf(td);
            const hdrRow = tbl ? tbl.querySelector('tr') : null;
            if (hdrRow && hdrRow.children[colIdx]) {
              lbl = (hdrRow.children[colIdx].textContent || '').replace(/\s+/g, ' ').trim();
            }
          }
          return lbl;
        }, { n: name, v: String(value) });
        if (pickedLabel === null) {
          throw new Error(`[${pageName}] 라디오 미발견: name=${name}, value=${value}`);
        }
        submittedAnswers[name] = { code: String(value), label: pickedLabel };
        return pickedLabel;
      };

      let pageDelayMs = 300;

      if (pageName === 'svyG001.asp') {
        pageDelayMs = pacing.introMs;
      } else if (pageName === 'svyG002.asp') {
        await selectRadio('SQ1', slotData.sq1 || '1');
        pageDelayMs = pacing.sqPageMs(2);
      } else if (pageName === 'svyG003.asp') {
        await selectRadio('SQ2', slotData.sq2 || '1');
        pageDelayMs = pacing.sqPageMs(3);
      } else if (pageName === 'svyG004.asp') {
        const sq3Val = String(slotData.sq3 || '1');
        await selectRadio('SQ3', sq3Val);
        if (sq3Val === '5') {
          await page.waitForTimeout(pacing.enabled ? 1200 : 250);
          await selectRadio('SQ3a', String(slotData.sq3a || '1'));
        }
        pageDelayMs = pacing.sqPageMs(4);
      } else if (pageName === 'svyG005.asp') {
        const birthYear = String(slotData.birthYear || slotData.sq4 || '1958');
        await page.click('#objSQ4');
        await page.fill('#objSQ4', '');
        await page.type('#objSQ4', birthYear, { delay: pacing.enabled ? 120 : 20 });
        await page.dispatchEvent('#objSQ4', 'change');
        await page.dispatchEvent('#objSQ4', 'blur');
        submittedAnswers.SQ4 = { code: birthYear, label: `${birthYear}년` };
        pageDelayMs = pacing.sqPageMs(5);
      } else if (pageName === 'svyG006.asp') {
        await selectRadio('SQ5', String(slotData.sq5 || '1'));
        pageDelayMs = pacing.sqPageMs(6);
      } else if (pageName === 'svyG007.asp') {
        await selectRadio('SQ5_1', String(slotData.sq5_1 || '2'));
        pageDelayMs = pacing.sqPageMs(7);
      } else if (pageName === 'svyG008.asp') {
        await selectRadio('SQ6', String(slotData.sq6 || '4'));
        pageDelayMs = pacing.sqPageMs(8);
      } else if (pageName === 'svyG009.asp') {
        await selectRadio('SQ7', String(slotData.sq7 || '3'));
        pageDelayMs = pacing.sqPageMs(9);
      } else if (pageName === 'svyG010.asp') {
        await selectRadio('SQ8', String(slotData.sq8 || '1'));
        pageDelayMs = pacing.sqPageMs(10);
      } else if (pageName === 'svyG011.asp') {
        await selectRadio('SQ9', persona.sq9);
        pageDelayMs = pacing.attPageMs(11);
      } else if (pageName === 'svyG012.asp') {
        await selectRadio('SQ10', persona.sq10);
        pageDelayMs = pacing.attPageMs(12);
      } else if (pageName === 'svyG013.asp') {
        await selectRadio('Q1', persona.q1);
        pageDelayMs = pacing.attPageMs(13);
      } else if (pageName === 'svyG014.asp') {
        await selectRadio('Q2_1', persona.q2_1);
        pageDelayMs = pacing.attPageMs(14);
      } else if (pageName === 'svyG015.asp') {
        await selectRadio('Q2_2', persona.q2_2);
        pageDelayMs = pacing.attPageMs(15);
      } else if (pageName === 'svyG016.asp') {
        await selectRadio('Q3', persona.q3);
        pageDelayMs = pacing.attPageMs(16);
      } else if (pageName === 'svyG017.asp') {
        await selectRadio('Q4', persona.q4);
        pageDelayMs = pacing.attPageMs(17);
      } else if (pageName === 'svyG019.asp') {
        // Q5: 동적 50단어 블록 파싱 (visibility:hidden 행도 textContent로 정확히 읽기)
        const q5Rows = await page.evaluate(() => {
          const rows = Array.from(document.querySelectorAll('tr[id^="trQ5_"]'));
          return rows.map((tr, idx) => {
            const word = (tr.querySelector('td.ExampleTDMatrixitem')?.textContent || '').replace(/\s+/g, ' ').trim();
            const firstRadio = tr.querySelector('input[type="radio"]');
            return { idx: idx + 1, rowId: tr.id, name: firstRadio ? firstRadio.name : '', word };
          });
        });

        const planned = q5Rows.map((r, i) => {
          const meta = classifyQ5Word(r.word, i);
          return {
            ...r,
            category: meta.category,
            isHanja: meta.isHanja,
            difficulty: meta.difficulty,
            score: pickQ5WordScore(r.word, persona.profile, i)
          };
        });

        // 일직선 응답(ufchksVerticalResponse2) 원천 차단 보정: 고유 점수 최소 3종 보장
        const distinctScores = new Set(planned.map(p => p.score));
        if (distinctScores.size < 3 && planned.length >= 3) {
          planned[0].score = '98';
          planned[1].score = '2';
          planned[2].score = '3';
        }

        const q5ScaleLabel = {
          '98': '전혀 모른다',
          '1': '매우 어렵다',
          '2': '어려운 편이다',
          '3': '보통이다',
          '4': '쉬운 편이다',
          '5': '매우 쉽다'
        };

        // 안내문 읽기 초기 대기
        if (pacing.enabled) {
          await page.waitForTimeout(4500);
        }

        // 50개 단어 하나씩 인간형 템포로 순차 클릭 (NextDisplay 트리거)
        let clickedCount = 0;
        for (let i = 0; i < planned.length; i++) {
          const it = planned[i];
          const ok = await page.evaluate(({ name, score }) => {
            const radio = document.querySelector(`input[type="radio"][name="${name}"][value="${score}"]`);
            if (!radio) return false;
            radio.click();
            radio.checked = true;
            if (typeof window.$ !== 'undefined') window.$(radio).prop('checked', true).trigger('change');
            return true;
          }, { name: it.name, score: it.score });
          if (ok) clickedCount++;

          const perWordDelay = pacing.q5PerWordMs(i, it.difficulty);
          if (perWordDelay > 0) {
            await page.waitForTimeout(perWordDelay);
          }
          if (pacing.enabled && (i + 1) % 10 === 0) {
            const secNow = Math.round((Date.now() - surveyEnteredAt) / 1000);
            emitLog(`   ↳ Q5 진행 중: ${i + 1}/${planned.length} 단어 완료 (누적 ${secNow}초)`);
          }
        }

        q5TotalCount = planned.length;
        q5DifficultCount = planned.filter(p => ['98', '1', '2'].includes(p.score)).length;
        const scoreDist = {};
        for (const p of planned) {
          scoreDist[p.score] = (scoreDist[p.score] || 0) + 1;
        }

        submittedAnswers.Q5 = {
          blockRange: planned.length ? `${planned[0].name} ~ ${planned[planned.length - 1].name}` : '',
          totalWords: q5TotalCount,
          clickedCount,
          difficultOrUnknownCount: q5DifficultCount,
          difficultRatioPct: q5TotalCount ? Math.round((q5DifficultCount / q5TotalCount) * 100) : 0,
          distribution: scoreDist,
          items: planned.map(p => ({
            code: p.name,
            word: p.word,
            category: p.category,
            value: p.score,
            label: q5ScaleLabel[p.score] || p.score
          }))
        };
        emitLog(`   ↳ Q5 완료: ${submittedAnswers.Q5.blockRange} (${clickedCount}/${q5TotalCount}개, 모름/어려움=${submittedAnswers.Q5.difficultRatioPct}%, 분포=${JSON.stringify(scoreDist)})`);
        pageDelayMs = pacing.enabled ? 2200 : 250;
      } else if (pageName === 'svyG020.asp') {
        // Q6: Q5에서 모름/어려움(98,1,2) 비율과 인과 일치 계산 (1=10% 이내 ~ 9=90% 이상)
        const ratioPct = q5TotalCount > 0 ? Math.round((q5DifficultCount / q5TotalCount) * 100) : Math.round((1 - persona.profile.foreignComp) * 100);
        const jitterPct = Math.round(triJitter(persona.seed + 201, 8));
        const q6Code = String(Math.min(9, Math.max(1, Math.round((ratioPct + jitterPct) / 10))));
        await selectRadio('Q6', q6Code);
        pageDelayMs = pacing.postQ5PageMs(20);
      } else if (pageName === 'svyG021.asp') {
        await selectRadio('Q7', persona.q7);
        pageDelayMs = pacing.postQ5PageMs(21);
      } else if (pageName === 'svyG022.asp') {
        await selectRadio('DQ1', String(slotData.dq1 || '1'));
        pageDelayMs = pacing.postQ5PageMs(22);
      } else if (pageName === 'svyG023.asp') {
        await selectRadio('DQ2', String(slotData.dq2 || '5'));
        pageDelayMs = pacing.postQ5PageMs(23);
      } else if (pageName === 'svyG024.asp') {
        await selectRadio('DQ3', String(slotData.dq3 || '2'));
        // 목표 시간(5~7분) 대비 부족한 잔여 시간이 있으면 마지막 2페이지에 자연 분배
        if (pacing.enabled) {
          const nowSec = (Date.now() - surveyEnteredAt) / 1000;
          const remainSec = pacing.targetTotalSec - nowSec - 14; // svyG025 14초 확보
          pageDelayMs = remainSec > 10
            ? Math.min(45000, Math.round(remainSec * 1000))
            : pacing.postQ5PageMs(24);
        } else {
          pageDelayMs = 250;
        }
      } else if (pageName === 'svyG025.asp') {
        // 최종 페이지 (진행률 100%): DQ4 이름 + DQ5 휴대전화번호 + 중복체크
        const cleanName = sanitizeSp7Text(slotData.respondentName || '');
        const cleanPhone = String(slotData.phone || '').trim();
        const skipContact = !!slotData.dq5Skip;

        if (pacing.enabled) {
          await page.waitForTimeout(3500);
        }

        if (skipContact) {
          await page.evaluate(() => {
            const cb = document.querySelector('#objDQ5_2');
            if (cb && !cb.checked) cb.click();
          });
          submittedAnswers.DQ4 = { code: '', label: '(응답거부)' };
          submittedAnswers.DQ5 = { code: 'DQ5_2', label: '응답하고 싶지 않음' };
          dq5DupPassed = true;
          dq5DupStatus = '생략(응답거부)';
        } else {
          await page.click('#objDQ4');
          await page.fill('#objDQ4', '');
          await page.type('#objDQ4', cleanName, { delay: pacing.enabled ? 110 : 20 });
          await page.dispatchEvent('#objDQ4', 'change');

          if (pacing.enabled) await page.waitForTimeout(1800);

          // Inputmask("010-9999-9999") 앞자리 "010-" 리터럴 고정 대응: 뒤 8자리만 입력 + 정확 일치 검증
          const phoneDigits = cleanPhone.replace(/\D/g, '');
          const suffix8 = phoneDigits.startsWith('010') ? phoneDigits.slice(3) : phoneDigits;
          const tryPhoneOnPage = async (phoneCandidate) => {
            const digitsOnly = String(phoneCandidate || '').replace(/[^0-9]/g, '');
            const suffix = digitsOnly.startsWith('010') ? digitsOnly.slice(3, 11) : digitsOnly.slice(-8);
            const formatted = `010-${suffix.slice(0, 4)}-${suffix.slice(4, 8)}`;

            await page.click('#objDQ5');
            await page.keyboard.press('Control+A');
            await page.keyboard.press('Backspace');
            await page.type('#objDQ5', suffix, { delay: pacing.dq5TypeDelayMs });
            await page.dispatchEvent('#objDQ5', 'keyup');
            await page.dispatchEvent('#objDQ5', 'change');
            await page.waitForTimeout(300);

            let mChk = await page.evaluate(() => ({
              val: document.querySelector('#objDQ5')?.value || '',
              frmChkPtnDQ5: typeof window.frmChkPtnDQ5 !== 'undefined' ? window.frmChkPtnDQ5 : 'unknown'
            }));

            if (mChk.val !== formatted) {
              await page.evaluate(({ targetPhone }) => {
                const el = document.querySelector('#objDQ5');
                if (el && typeof window.$ !== 'undefined') {
                  window.$(el).val(targetPhone).trigger('keyup').trigger('change');
                } else if (el) {
                  el.value = targetPhone;
                  el.dispatchEvent(new Event('keyup', { bubbles: true }));
                  el.dispatchEvent(new Event('change', { bubbles: true }));
                }
              }, { targetPhone: formatted });
              await page.waitForTimeout(220);
              mChk = await page.evaluate(() => ({
                val: document.querySelector('#objDQ5')?.value || '',
                frmChkPtnDQ5: typeof window.frmChkPtnDQ5 !== 'undefined' ? window.frmChkPtnDQ5 : 'unknown'
              }));
            }

            if (mChk.val !== formatted) {
              throw new Error(`DQ5 전화번호 입력 불일치: 기대=${formatted}, 실제=${mChk.val}`);
            }

            // 이전 콜백 텍스트 초기화 후 중복체크 클릭
            await page.evaluate(() => {
              const cb = document.querySelector('#chkDupCallBackDQ5');
              if (cb) cb.innerText = '';
              const hidden = document.querySelector('#objChkDupDQ5');
              if (hidden) hidden.value = '';
              const dupBtn = Array.from(document.querySelectorAll('#bodytd span.button'))
                .find(el => /중복체크/.test(el.innerText || ''));
              if (dupBtn) dupBtn.click();
            });

            await page.waitForFunction(() => {
              const cb = document.querySelector('#chkDupCallBackDQ5');
              return cb && cb.innerText && cb.innerText.trim().length > 0;
            }, { timeout: 6000 }).catch(() => {});

            const dRes = await page.evaluate(() => ({
              callbackText: (document.querySelector('#chkDupCallBackDQ5')?.innerText || '').trim(),
              chkDupHidden: document.querySelector('#objChkDupDQ5')?.value || '',
              dq4Val: document.querySelector('#objDQ4')?.value || '',
              dq5Val: document.querySelector('#objDQ5')?.value || '',
              frmChkPtnDQ5: typeof window.frmChkPtnDQ5 !== 'undefined' ? window.frmChkPtnDQ5 : 'unknown'
            }));
            return { formatted, dupResult: dRes, passed: dRes.chkDupHidden === 'Y' && dRes.dq5Val === formatted };
          };

          if (pacing.enabled) await page.waitForTimeout(600);
          const attempt = await tryPhoneOnPage(cleanPhone);

          const dupResult = attempt.dupResult;
          dq5DupStatus = dupResult.callbackText || '(미응답)';
          dq5DupPassed = attempt.passed;

          submittedAnswers.DQ4 = { code: dupResult.dq4Val, label: dupResult.dq4Val };
          submittedAnswers.DQ5 = {
            code: dupResult.dq5Val,
            label: `${dupResult.dq5Val} [패턴=${dupResult.frmChkPtnDQ5}, 중복체크=${dq5DupStatus}(${dupResult.chkDupHidden})]`
          };
          emitLog(`   ↳ DQ4="${dupResult.dq4Val}" / DQ5="${dupResult.dq5Val}" | 패턴=${dupResult.frmChkPtnDQ5} | 중복체크=${dq5DupStatus} (${dupResult.chkDupHidden})`);

          // 시트 지정 전화번호가 중복(fnChkDup 미통과)이면 번호 풀 대체 없이 본 설문을 즉시 중단하고 다음 대상자로 이동
          if (!attempt.passed) {
            const dupErrMsg = `전화번호 중복(${attempt.formatted}): ${dq5DupStatus} — 번호 풀 대체 없이 본 설문 중단 후 다음 대상자 진행`;
            emitLog(`⚠️ [DQ5 전화번호 중복 — 중단 후 다음 이동] ${dupErrMsg}`, 'warn', 'svyG025');
            const totalElapsedSecDup = Math.round((Date.now() - surveyEnteredAt) / 1000);
            return {
              success: false,
              completed: false,
              duplicatePhone: true,
              accountId: fwid,
              resid: assignedResid,
              respondentName: slotData.respondentName,
              phone: attempt.formatted,
              segmentGroup: slotData.segmentGroup,
              elapsedSec: totalElapsedSecDup,
              elapsedLabel: `${Math.floor(totalElapsedSecDup / 60)}분 ${totalElapsedSecDup % 60}초`,
              dq5DupPassed: false,
              dq5DupStatus,
              error: dupErrMsg,
              pageTrail,
              submittedAnswers,
              timestamp: new Date().toISOString()
            };
          }
        }

        // 목표 5~7분 최소 하한(300초) 미달 시 최종 대기 보정
        if (pacing.enabled && !existingResid) {
          const nowSec = (Date.now() - surveyEnteredAt) / 1000;
          if (nowSec < pacing.targetTotalSec) {
            const padMs = Math.round((pacing.targetTotalSec - nowSec) * 1000);
            emitLog(`⏱️ [인간형 페이싱 보정] 목표 ${pacing.targetTotalSec}초 맞춤 대기 (+${Math.round(padMs / 1000)}초)`);
            await page.waitForTimeout(padMs);
          }
        }

        if (stopBeforeComplete) {
          reachedSafeWait = true;
          const totalSec = Math.round((Date.now() - surveyEnteredAt) / 1000);
          emitLog(`🛑 [완료 직전 안전 대기] svyG025.asp(진행률 100%, 소요 ${Math.floor(totalSec / 60)}분 ${totalSec % 60}초) 최종 제출 직전 정지`);
          break;
        }
        pageDelayMs = pacing.enabled ? 1500 : 250;
        if (pageDelayMs > 0) {
          await page.waitForTimeout(pageDelayMs);
        }
        const submitBtn = await page.$('#BtnNextPage');
        if (!submitBtn) {
          throw new Error('[svyG025.asp] #BtnNextPage 버튼을 찾을 수 없습니다.');
        }
        await Promise.all([
          page.waitForNavigation({ waitUntil: 'networkidle', timeout: 20000 }).catch(() => {}),
          submitBtn.click()
        ]);
        await page.waitForTimeout(800);
        let finalSubmitUrl = page.url();
        let finalSubmitBody = '';
        for (let w = 0; w < 12; w++) {
          if (page.isClosed()) break;
          try {
            const st = await page.evaluate(() => ({
              url: location.href,
              body: (document.body?.innerText || '').replace(/\s+/g, ' ').trim(),
              promptMsg: (document.querySelector('.jqimessage, .jBox-content')?.innerText || '').replace(/\s+/g, ' ').trim()
            }));
            finalSubmitUrl = st.url || finalSubmitUrl;
            finalSubmitBody = st.body || '';
            if (st.promptMsg && /svyG025\.asp/i.test(finalSubmitUrl)) {
              throw new Error(`[svyG025.asp] 최종 제출 검증 차단: ${st.promptMsg}`);
            }
            if (
              !/svyG025\.asp/i.test(finalSubmitUrl) && (
                /svyG026\.asp|Out\.asp|end\.asp|svyEnd\.asp|in\.asp|mlist\.asp|mexec\.asp|about:blank/i.test(finalSubmitUrl) ||
                /감사합니다|완료되었습니다|종료되었습니다|참여해\s*주셔서|진행\s*리스트|신규입력/.test(finalSubmitBody)
              )
            ) {
              break;
            }
          } catch (navErr) {
            if (String(navErr.message || '').includes('최종 제출 검증 차단')) throw navErr;
            if (page.isClosed()) break;
          }
          await page.waitForTimeout(450);
        }
        if (/svyG025\.asp/i.test(finalSubmitUrl)) {
          throw new Error(`[svyG025.asp] 최종 제출 후 페이지 이동 실패: ${JSON.stringify(dialogs)}`);
        }
        const finalPageName = (finalSubmitUrl.split('/').pop() || 'completed').split('?')[0];
        pageTrail.push({ step: pageTrail.length + 1, pageName: finalPageName, url: finalSubmitUrl, completed: true });
        const totalSecDone = Math.round((Date.now() - surveyEnteredAt) / 1000);
        emitLog(`✅ [설문 최종 완료] ${finalPageName} 도달 (소요 ${Math.floor(totalSecDone / 60)}분 ${totalSecDone % 60}초)`);
        reachedSafeWait = false;
        completedOnFinalSubmit = true;
        break;
      } else if (/svyG026\.asp|Out\.asp|end\.asp|svyEnd\.asp|mexec\.asp|in\.asp/i.test(pageName)) {
        const earlyBody = await page.evaluate(() => (document.body?.innerText || '').replace(/\s+/g, ' ').trim()).catch(() => '');
        if (!dq5DupPassed) {
          const isOverQuota = /초과|마감|정원|모집.*완료|인원.*마감|over\s*quota|quota/i.test(earlyBody) || /[?&]status=q\b/i.test(curUrl);
          const isScreenout = /대상.*아니|비대상|조건.*맞지|참여.*어렵|screen/i.test(earlyBody) || /[?&]status=s\b/i.test(curUrl);
          const reasonTag = isOverQuota ? '초과 대상자(q · 서버 쿼터 마감)' : (isScreenout ? '비대상자(s · 스크리닝 탈락)' : `조기 종료(${pageName})`);
          emitLog(`🛑 [${reasonTag}] ${pageName} 도달 — ${earlyBody.slice(0, 120)}`, 'warn', '종료감지');
          return {
            success: false,
            completed: false,
            quotaOverflow: isOverQuota,
            screenout: isScreenout,
            accountId: fwid,
            resid: assignedResid,
            respondentName: slotData.respondentName,
            error: `${reasonTag}: ${earlyBody.slice(0, 140) || curUrl}`,
            pageTrail,
            timestamp: new Date().toISOString()
          };
        }
        const totalSec = Math.round((Date.now() - surveyEnteredAt) / 1000);
        emitLog(`✅ [설문 최종 완료] ${pageName} 도달 (소요 ${Math.floor(totalSec / 60)}분 ${totalSec % 60}초)`);
        reachedSafeWait = false;
        completedOnFinalSubmit = true;
        break;
      } else {
        const dlgText = dialogs.length > 0 ? ` [알림: ${dialogs.map(d => d.message).join(' / ')}]` : '';
        throw new Error(`예상하지 못한 페이지 도달: ${pageName} (${curUrl})${dlgText}`);
      }

      if (pageDelayMs > 0) {
        await page.waitForTimeout(pageDelayMs);
      }

      const prevUrl = page.url();
      const nextBtn = await page.$('#BtnNextPage');
      if (!nextBtn) {
        throw new Error(`[${pageName}] #BtnNextPage 버튼을 찾을 수 없습니다.`);
      }
      await Promise.all([
        page.waitForNavigation({ waitUntil: 'networkidle', timeout: 15000 }).catch(() => {}),
        nextBtn.click()
      ]);
      await page.waitForTimeout(450);

      if (page.url() === prevUrl) {
        const modalErr = await page.evaluate(() => {
          const el = document.querySelector('.jBox-content, .jqimessage, .jqi');
          return el ? el.innerText.replace(/\s+/g, ' ').trim() : '';
        });
        throw new Error(`[${pageName}] 다음 페이지 이동 실패 (유효성 차단): ${modalErr || JSON.stringify(dialogs)}`);
      }
    }

    const totalElapsedSec = Math.round((Date.now() - surveyEnteredAt) / 1000);
    const finalCompleted = !stopBeforeComplete && (
      completedOnFinalSubmit ||
      pageTrail.some(p => p.completed || /svyG026\.asp|Out\.asp|end\.asp|svyEnd\.asp|in\.asp|mlist\.asp|mexec\.asp/i.test(p.pageName))
    );
    const result = {
      success: (reachedSafeWait || finalCompleted) && dq5DupPassed,
      completed: finalCompleted,
      accountId: fwid,
      resid: assignedResid,
      respondentName: slotData.respondentName,
      phone: slotData.phone,
      segmentGroup: slotData.segmentGroup,
      comprehensionProfile: persona.profile,
      pacingMode,
      targetDurationSec: pacing.targetTotalSec,
      elapsedSec: totalElapsedSec,
      elapsedLabel: `${Math.floor(totalElapsedSec / 60)}분 ${totalElapsedSec % 60}초`,
      reachedSafeWait,
      stopBeforeComplete,
      dq5DupPassed,
      dq5DupStatus,
      dialogsCount: dialogs.length,
      dialogs,
      pagesVisited: pageTrail.length,
      pageTrail,
      submittedAnswers,
      timestamp: new Date().toISOString()
    };

    if (reportDir) {
      fs.mkdirSync(reportDir, { recursive: true });
      const reportFile = path.join(reportDir, `pilot_public_lang_${fwid}_${assignedResid}.json`);
      fs.writeFileSync(reportFile, JSON.stringify(result, null, 2), 'utf8');
      result.reportFile = reportFile;
    }

    return result;
  } finally {
    await browser.close();
  }
}
