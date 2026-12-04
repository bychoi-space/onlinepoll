/**
 * 한국갤럽 2025년 기준 농업고용인력 실태조사 (G-CAPI V3) 전용 자동화 엔진
 * - 경영체 설문: rsid=3154322641 (surveyId=20260168, /survey/survey_V3_20260168.asp)
 * - 내국인 근로자 설문: rsid=3111898935 (surveyId=20260193, /survey/survey_V3.asp)
 * - 조사원 계정: 안재은(40878 / 양주시) · 김미경(47837 / 동두천시) · 이설이(2283 / 서울·과천·광주) · 손순천(47736 / 서울 성동·송파·동대문) · 한상희(25621 / 수원·성남·오산)
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { launchChromium } from '../utils/chromium-launcher.js';
import {
  selectKoreanSignatureStyle,
  buildKoreanSignatureStrokes
} from '../utils/korean-signature.js';
import { hashRespondentSeed } from '../utils/respondent-pool.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');

export const AGRIWORK_DEFAULT_PORTAL_URL = 'https://agriwork.gallup.co.kr/survey/login.asp';
export const AGRIWORK_GOOGLE_SHEET_ID = '1ONQZjGIa2xIopaMbYS-27B_DMHBH8MlOK7tdDTC6Gz0';
export const AGRIWORK_GOOGLE_SHEET_URL = `https://docs.google.com/spreadsheets/d/${AGRIWORK_GOOGLE_SHEET_ID}/edit?gid=481207785#gid=481207785`;

export const AGRIWORK_ACCOUNTS = {
  '40878': { surveyorId: '40878', surveyorPw: '840902', surveyorName: '안재은', sigungu: '양주시', gid: '481207785' },
  '47837': { surveyorId: '47837', surveyorPw: '660709', surveyorName: '김미경', sigungu: '동두천시', gid: '2101238121' },
  '2283':  { surveyorId: '2283',  surveyorPw: '840203', surveyorName: '이설이', sigungu: '서울·과천·광주', gid: '1153888643' },
  '47736': { surveyorId: '47736', surveyorPw: '621017', surveyorName: '손순천', sigungu: '서울(성동·송파·동대문)', gid: '525787399' },
  '25621': { surveyorId: '25621', surveyorPw: '711210', surveyorName: '한상희', sigungu: '수원·성남·오산', gid: '1774174837' }
};

export const AGRIWORK_EUP_MYEON_DONG_GPS = {
  // 양주시
  '백석읍': { lat: 37.7885, lng: 126.9860 },
  '광적면': { lat: 37.8264, lng: 126.9822 },
  '장흥면': { lat: 37.7225, lng: 126.9455 },
  '남면':   { lat: 37.8938, lng: 126.9736 },
  '은현면': { lat: 37.8785, lng: 127.0324 },
  '덕정동': { lat: 37.8432, lng: 127.0645 },
  '옥정동': { lat: 37.8215, lng: 127.0928 },
  '남방동': { lat: 37.7770, lng: 127.0398 },
  '삼숭동': { lat: 37.7988, lng: 127.0935 },
  '덕계동': { lat: 37.8186, lng: 127.0492 },
  '회암동': { lat: 37.8428, lng: 127.0912 },
  // 동두천시
  '생연동': { lat: 37.9082, lng: 127.0568 },
  '지행동': { lat: 37.8920, lng: 127.0545 },
  '탑동동': { lat: 37.8825, lng: 127.1062 },
  '하봉암동': { lat: 37.9495, lng: 127.0672 },
  '광암동': { lat: 37.9045, lng: 127.0886 },
  // 서울특별시 (서초구·동작구·성동구·송파구·동대문구 등)
  '방배동': { lat: 37.4813, lng: 126.9976 },
  '서초동': { lat: 37.4919, lng: 127.0076 },
  '양재동': { lat: 37.4705, lng: 127.0413 },
  '반포동': { lat: 37.5048, lng: 127.0006 },
  '원지동': { lat: 37.4526, lng: 127.0561 },
  '신대방동': { lat: 37.4875, lng: 126.9082 },
  '사당동': { lat: 37.4765, lng: 126.9816 },
  '옥수동': { lat: 37.5436, lng: 127.0152 },
  '성수동1가': { lat: 37.5446, lng: 127.0442 },
  '성수동2가': { lat: 37.5418, lng: 127.0565 },
  '금호동1가': { lat: 37.5542, lng: 127.0225 },
  '금호동3가': { lat: 37.5502, lng: 127.0205 },
  '행당동': { lat: 37.5582, lng: 127.0358 },
  '하왕십리동': { lat: 37.5645, lng: 127.0302 },
  '오금동': { lat: 37.5032, lng: 127.1285 },
  '잠실동': { lat: 37.5112, lng: 127.0865 },
  '거여동': { lat: 37.4932, lng: 127.1438 },
  '문정동': { lat: 37.4858, lng: 127.1225 },
  '가락동': { lat: 37.4962, lng: 127.1185 },
  '풍납동': { lat: 37.5325, lng: 127.1145 },
  '석촌동': { lat: 37.5035, lng: 127.1052 },
  '신천동': { lat: 37.5182, lng: 127.1025 },
  '마천동': { lat: 37.4968, lng: 127.1512 },
  '휘경동': { lat: 37.5892, lng: 127.0642 },
  '제기동': { lat: 37.5835, lng: 127.0385 },
  '용두동': { lat: 37.5758, lng: 127.0345 },
  '답십리동': { lat: 37.5685, lng: 127.0548 },
  '이문동': { lat: 37.5985, lng: 127.0632 },
  '전농동': { lat: 37.5782, lng: 127.0562 },
  '장안동': { lat: 37.5715, lng: 127.0715 },
  // 과천시
  '과천동': { lat: 37.4475, lng: 127.0052 },
  '별양동': { lat: 37.4265, lng: 126.9936 },
  '중앙동': { lat: 37.4292, lng: 126.9875 },
  '원문동': { lat: 37.4222, lng: 126.9918 },
  '주암동': { lat: 37.4562, lng: 127.0228 },
  '문원동': { lat: 37.4228, lng: 127.0032 },
  '갈현동': { lat: 37.4095, lng: 126.9856 },
  '부림동': { lat: 37.4342, lng: 126.9985 },
  // 광주시
  '곤지암읍': { lat: 37.3533, lng: 127.3422 },
  '초월읍': { lat: 37.3768, lng: 127.2995 },
  '퇴촌면': { lat: 37.4722, lng: 127.3135 },
  '태전동': { lat: 37.3912, lng: 127.2295 },
  '도척면': { lat: 37.3185, lng: 127.3265 },
  '남종면': { lat: 37.4842, lng: 127.3595 },
  '남한산성면': { lat: 37.4585, lng: 127.2345 },
  '경안동': { lat: 37.4112, lng: 127.2572 },
  '송정동': { lat: 37.4205, lng: 127.2692 },
  '광남동': { lat: 37.3865, lng: 127.2185 },
  '신현동': { lat: 37.3675, lng: 127.1575 },
  '능평동': { lat: 37.3485, lng: 127.1695 },
  // 수원시
  '이의동': { lat: 37.2975, lng: 127.0485 },
  '정자동': { lat: 37.2965, lng: 126.9965 },
  '권선동': { lat: 37.2512, lng: 127.0285 },
  '화서동': { lat: 37.2815, lng: 126.9925 },
  '영통동': { lat: 37.2542, lng: 127.0725 },
  '원천동': { lat: 37.2695, lng: 127.0565 },
  '서둔동': { lat: 37.2682, lng: 126.9825 },
  '인계동': { lat: 37.2645, lng: 127.0325 },
  '우만동': { lat: 37.2835, lng: 127.0365 },
  '하광교동': { lat: 37.3155, lng: 127.0245 },
  // 성남시
  '도촌동': { lat: 37.4165, lng: 127.1515 },
  '백현동': { lat: 37.3885, lng: 127.1115 },
  '야탑동': { lat: 37.4115, lng: 127.1285 },
  '이매동': { lat: 37.3965, lng: 127.1285 },
  '판교동': { lat: 37.3895, lng: 127.0945 },
  '복정동': { lat: 37.4635, lng: 127.1285 },
  '고등동': { lat: 37.4265, lng: 127.0965 },
  '시흥동': { lat: 37.4145, lng: 127.0965 },
  '태평동': { lat: 37.4455, lng: 127.1365 },
  '상대원동': { lat: 37.4365, lng: 127.1715 },
  '금토동': { lat: 37.4165, lng: 127.0815 },
  '사송동': { lat: 37.4195, lng: 127.1125 },
  // 오산시
  '원동':   { lat: 37.1435, lng: 127.0735 },
  '세교동': { lat: 37.1825, lng: 127.0435 },
  '부산동': { lat: 37.1525, lng: 127.0915 },
  '서랑동': { lat: 37.1765, lng: 127.0185 },
  '두곡동': { lat: 37.1415, lng: 127.0565 },
  '지곶동': { lat: 37.1735, lng: 127.0325 },
  // 관외 재배지 주요 시·군 대표 좌표 폴백
  '이천시': { lat: 37.2720, lng: 127.4350 },
  '여주시': { lat: 37.2983, lng: 127.6374 },
  '포천시': { lat: 37.8949, lng: 127.2003 },
  '고양시': { lat: 37.6584, lng: 126.8320 },
  '화성시': { lat: 37.1995, lng: 126.8312 },
  '시흥시': { lat: 37.3800, lng: 126.8029 },
  '용인시': { lat: 37.2411, lng: 127.1776 },
  '안성시': { lat: 37.0080, lng: 127.2797 },
  '평택시': { lat: 36.9921, lng: 127.1129 },
  '안산시': { lat: 37.3219, lng: 126.8309 },
  '의왕시': { lat: 37.3448, lng: 126.9683 },
  '김포시': { lat: 37.6152, lng: 126.7156 },
  '파주시': { lat: 37.7600, lng: 126.7798 },
  '남양주시': { lat: 37.6360, lng: 127.2165 },
  '가평군': { lat: 37.8315, lng: 127.5095 },
  '연천군': { lat: 38.0965, lng: 127.0748 },
  '양평군': { lat: 37.4912, lng: 127.4875 },
  '강화군': { lat: 37.7465, lng: 126.4881 },
  '강릉시': { lat: 37.7519, lng: 128.8761 },
  '춘천시': { lat: 37.8813, lng: 127.7298 },
  '원주시': { lat: 37.3422, lng: 127.9202 },
  '삼척시': { lat: 37.4499, lng: 129.1652 },
  '영월군': { lat: 37.1836, lng: 128.4618 },
  '평창군': { lat: 37.3708, lng: 128.3906 },
  '인제군': { lat: 38.0697, lng: 128.1703 },
  '홍천군': { lat: 37.6970, lng: 127.8887 },
  '충주시': { lat: 36.9910, lng: 127.9259 },
  '제천시': { lat: 37.1326, lng: 128.1910 },
  '음성군': { lat: 36.9403, lng: 127.6905 },
  '괴산군': { lat: 36.8153, lng: 127.7867 },
  '단양군': { lat: 36.9845, lng: 128.3655 },
  '천안시': { lat: 36.8151, lng: 127.1139 },
  '당진시': { lat: 36.8898, lng: 126.6459 },
  '보령시': { lat: 36.3334, lng: 126.6129 },
  '논산시': { lat: 36.1872, lng: 127.0989 },
  '예산군': { lat: 36.6826, lng: 126.8483 },
  '태안군': { lat: 36.7456, lng: 126.2980 },
  '청양군': { lat: 36.4592, lng: 126.8022 },
  '부여군': { lat: 36.2758, lng: 126.9098 },
  '군산시': { lat: 35.9677, lng: 126.7366 },
  '완주군': { lat: 35.9048, lng: 127.1620 },
  '무주군': { lat: 36.0068, lng: 127.6608 },
  '고창군': { lat: 35.4358, lng: 126.7020 },
  '남원시': { lat: 35.4164, lng: 127.3904 },
  '나주시': { lat: 35.0158, lng: 126.7108 },
  '고흥군': { lat: 34.6112, lng: 127.2850 },
  '포항시': { lat: 36.0190, lng: 129.3435 },
  '김천시': { lat: 36.1398, lng: 128.1136 },
  '상주시': { lat: 36.4109, lng: 128.1591 },
  '의성군': { lat: 36.3527, lng: 128.6970 },
  '예천군': { lat: 36.6577, lng: 128.4528 },
  '창원시': { lat: 35.2280, lng: 128.6811 },
  '기장군': { lat: 35.2446, lng: 129.2223 }
};

export function computeAgriworkGps(sigungu = '', eupMyeon = '', seedStr = '') {
  const sg = String(sigungu || '');
  const directCityKey = Object.keys(AGRIWORK_EUP_MYEON_DONG_GPS).find(k => sg.includes(k));
  let fallbackKey = directCityKey || '백석읍';
  if (!directCityKey) {
    if (sg.includes('동두천')) fallbackKey = '생연동';
    else if (sg.includes('과천')) fallbackKey = '중앙동';
    else if (sg.includes('광주')) fallbackKey = '곤지암읍';
    else if (sg.includes('수원')) fallbackKey = '권선동';
    else if (sg.includes('성남')) fallbackKey = '백현동';
    else if (sg.includes('오산')) fallbackKey = '원동';
    else if (sg.includes('성동')) fallbackKey = '옥수동';
    else if (sg.includes('동대문')) fallbackKey = '휘경동';
    else if (sg.includes('송파')) fallbackKey = '오금동';
    else if (sg.includes('동작')) fallbackKey = '사당동';
    else if (/서울|서초|강남/.test(sg)) fallbackKey = '서초동';
  }
  const key = Object.keys(AGRIWORK_EUP_MYEON_DONG_GPS).find(k => String(eupMyeon || '').includes(k)) || fallbackKey;
  const base = AGRIWORK_EUP_MYEON_DONG_GPS[key];
  const h = hashRespondentSeed(seedStr || key);
  const dLat = (((h % 200) - 100) * 0.000016);
  const dLng = (((Math.floor(h / 211) % 200) - 100) * 0.000016);
  return {
    eupMyeon: String(eupMyeon || '').trim() || key,
    latitude: Number((base.lat + dLat).toFixed(6)),
    longitude: Number((base.lng + dLng).toFixed(6))
  };
}

export function cleanAgriworkAddress(rawAddr = '', sigungu = '양주시', eupMyeon = '', sido = '경기도') {
  let s = String(rawAddr || '').trim();
  for (let pass = 0; pass < 4; pass++) {
    s = s.replace(/\s*\([^()]*(?:\d{2,4}[-.:\s]\d{3,4}|01[016789]|아버지|어머니|아들|딸|남편|배우자|부인|처|자녀|모친|부친|연락처|핸드폰|휴대폰)[^()]*\)/g, '');
    s = s.replace(/\((?:자|모|부|처|형|제)\)/g, '');
  }
  s = s.replace(/\s*\(\s*\)/g, '').replace(/\s+/g, ' ').trim();
  if (!s) return `${sido} ${sigungu} ${eupMyeon}`.trim();
  return s;
}

export function parseKoreanAddressRegion(rawAddr = '', fallbackSido = '경기도', fallbackSigungu = '양주시') {
  const s = String(rawAddr || '').replace(/^\(\d{5}\)\s*/, '').replace(/\s+/g, ' ').trim();
  if (!s) {
    return {
      sido: fallbackSido,
      sigungu: fallbackSigungu,
      sigunguFull: String(fallbackSigungu || '').replace(/\s+/g, '')
    };
  }
  const tokens = s.split(' ');
  const t0 = tokens[0] || '';
  let sido = fallbackSido;
  if (/^서울/.test(t0)) sido = '서울특별시';
  else if (/^경기/.test(t0)) sido = '경기도';
  else if (/^인천/.test(t0)) sido = '인천광역시';
  else if (/^강원/.test(t0)) sido = '강원도';
  else if (/^충북|^충청북/.test(t0)) sido = '충청북도';
  else if (/^충남|^충청남/.test(t0)) sido = '충청남도';
  else if (/^전북|^전라북/.test(t0)) sido = '전북특별자치도';
  else if (/^전남|^전라남/.test(t0)) sido = '전라남도';
  else if (/^경북|^경상북/.test(t0)) sido = '경상북도';
  else if (/^경남|^경상남/.test(t0)) sido = '경상남도';
  else if (/^부산/.test(t0)) sido = '부산광역시';
  else if (/^대구/.test(t0)) sido = '대구광역시';
  else if (/^광주광역/.test(t0)) sido = '광주광역시';
  else if (/^대전/.test(t0)) sido = '대전광역시';
  else if (/^울산/.test(t0)) sido = '울산광역시';
  else if (/^세종/.test(t0)) sido = '세종특별자치시';
  else if (/^제주/.test(t0)) sido = '제주특별자치도';

  const t1 = (tokens[1] || '').replace(/[,()]/g, '');
  const t2 = (tokens[2] || '').replace(/[,()]/g, '');
  if (sido === '세종특별자치시') {
    return { sido, sigungu: '세종특별자치시', sigunguFull: '세종특별자치시' };
  }
  const sigungu = /[시군구]$/.test(t1) ? t1 : fallbackSigungu;
  const sigunguFull = (/[시]$/.test(t1) && /[구]$/.test(t2))
    ? `${t1}${t2}`
    : sigungu;
  return { sido, sigungu, sigunguFull };
}

export function resolveGallupAgriItemSpec(strataRaw = '', cropRaw = '') {
  const s = String(strataRaw || '').replace(/\s+/g, '');
  const c = String(cropRaw || '').trim();
  const cClean = c.replace(/\s+/g, '');
  const isFacility = /시설/.test(s) || /시설/.test(cClean);

  if (/돼지감자/.test(cClean)) {
    return { isLivestock: false, fullLabel: '식량작물-기타 식량 작물(108)', code: '108', etcText: '돼지감자', isFacility: false };
  }

  if (/한우/.test(cClean)) return { isLivestock: true, fullLabel: '축산-한우(901)', code: '901', etcText: '' };
  if (/젖소|젓소/.test(cClean)) return { isLivestock: true, fullLabel: '축산-젓소 암컷(903)', code: '903', etcText: '' };
  if (/돼지/.test(cClean)) return { isLivestock: true, fullLabel: '축산-돼지(904)', code: '904', etcText: '' };
  if (/사슴/.test(cClean)) return { isLivestock: true, fullLabel: '축산-사슴(910)', code: '910', etcText: '' };
  if (/벌류|꿀벌/.test(cClean)) return { isLivestock: true, fullLabel: '축산-꿀벌(통)(912)', code: '912', etcText: '' };
  if (/개류/.test(cClean)) return { isLivestock: true, fullLabel: '축산-기타 가축, 곤충(913)', code: '913', etcText: '개' };

  if (cClean === '벼' || cClean === '논벼') return { isLivestock: false, fullLabel: '논벼-논벼(100)', code: '100', etcText: '', isFacility: false };
  if (/옥수수사료|사료작물|수단그라스/.test(cClean)) {
    const feedEtc = /수단그라스/.test(cClean) ? '수단그라스' : (cClean.includes('옥수수') ? '사료용옥수수' : '사료작물');
    return { isLivestock: false, fullLabel: '기타작물-기타 사료작물(801)', code: '801', etcText: feedEtc, isFacility: false };
  }
  if (/옥수수/.test(cClean)) return { isLivestock: false, fullLabel: '식량작물-(식용) 옥수수(103)', code: '103', etcText: '', isFacility: false };
  if (/수수/.test(cClean)) return { isLivestock: false, fullLabel: '식량작물-기타 식량 작물(108)', code: '108', etcText: '수수', isFacility: false };
  if (cClean === '콩') return { isLivestock: false, fullLabel: '식량작물-콩(104)', code: '104', etcText: '', isFacility: false };
  if (cClean === '팥') return { isLivestock: false, fullLabel: '식량작물-팥(105)', code: '105', etcText: '', isFacility: false };
  if (cClean === '감자') return { isLivestock: false, fullLabel: '식량작물-감자(106)', code: '106', etcText: '', isFacility: false };
  if (cClean === '고구마') return { isLivestock: false, fullLabel: '식량작물-고구마(107)', code: '107', etcText: '', isFacility: false };

  if (/표고버섯/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '특용작물/버섯-(시설) 표고 원목(본수)(410)', code: '410', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '특용작물/버섯-(노지) 표고버섯(원목 본수)(405)', code: '405', etcText: '', isFacility: false };
  }
  if (/인삼/.test(cClean)) return { isLivestock: false, fullLabel: '약용작물-인삼(602)', code: '602', etcText: '인삼', isFacility: false };
  if (/깻잎/.test(cClean) && isFacility) {
    return { isLivestock: false, fullLabel: '채소/산나물(시설)-깻잎(308)', code: '308', etcText: '', isFacility: true };
  }
  if (/들깨|깻잎/.test(cClean)) return { isLivestock: false, fullLabel: '특용작물/버섯-들깨(403)', code: '403', etcText: '', isFacility: false };

  if (/과일과채류|과채류|조미채소류/.test(cClean)) {
    const vEtc = /조미채소/.test(cClean) ? '조미채소' : '과채류';
    return isFacility
      ? { isLivestock: false, fullLabel: '기타작물-기타 시설 작물(809)', code: '809', etcText: vEtc, isFacility: true }
      : { isLivestock: false, fullLabel: '기타작물-기타 노지채소(806)', code: '806', etcText: vEtc, isFacility: false };
  }
  if (/당근/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '기타작물-기타 시설 작물(809)', code: '809', etcText: '당근', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-당근(220)', code: '220', etcText: '', isFacility: false };
  }
  if (/대파/.test(cClean)) return { isLivestock: false, fullLabel: '채소/산나물(노지)-대파(210)', code: '210', etcText: '', isFacility: false };
  if (/양파/.test(cClean)) return { isLivestock: false, fullLabel: '채소/산나물(노지)-양파(208)', code: '208', etcText: '', isFacility: false };
  if (/마늘/.test(cClean)) return { isLivestock: false, fullLabel: '채소/산나물(노지)-마늘(209)', code: '209', etcText: '', isFacility: false };
  if (/방울토마토/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-방울토마토(316)', code: '316', etcText: '방울토마토', isFacility: true }
      : { isLivestock: false, fullLabel: '기타작물-기타 노지채소(806)', code: '806', etcText: '방울토마토', isFacility: false };
  }
  if (/토마토/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-토마토(315)', code: '315', etcText: '토마토', isFacility: true }
      : { isLivestock: false, fullLabel: '기타작물-기타 노지채소(806)', code: '806', etcText: '토마토', isFacility: false };
  }
  if (/호박/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-호박(312)', code: '312', etcText: '호박', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-호박(215)', code: '215', etcText: '호박', isFacility: false };
  }
  if (/여름무|가을무|무우|^무$/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-무(302)', code: '302', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-무(203)', code: '203', etcText: '', isFacility: false };
  }
  if (/양배추/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-서양채소(321)', code: '321', etcText: '양배추', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-양배추(216)', code: '216', etcText: '', isFacility: false };
  }
  if (/배추/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-배추(301)', code: '301', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-배추(201)', code: '201', etcText: '', isFacility: false };
  }
  if (/갓/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-기타 시설 산나물(322)', code: '322', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-기타 노지 산나물(226)', code: '226', etcText: '갓', isFacility: false };
  }
  if (/엽경채류/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '기타작물-기타 시설 작물(809)', code: '809', etcText: '엽경채류', isFacility: true }
      : { isLivestock: false, fullLabel: '기타작물-기타 노지채소(806)', code: '806', etcText: '엽경채류', isFacility: false };
  }
  if (/채소종자/.test(cClean)) return { isLivestock: false, fullLabel: '기타작물-육묘 작물(모)(808)', code: '808', etcText: '', isFacility: false };
  if (/건고추/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-건고추(303)', code: '303', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-건고추(205)', code: '205', etcText: '', isFacility: false };
  }
  if (/홍고추/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-홍고추(304)', code: '304', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-홍고추(206)', code: '206', etcText: '', isFacility: false };
  }
  if (/풋고추/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-풋고추(305)', code: '305', etcText: '풋고추', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-풋고추(207)', code: '207', etcText: '풋고추', isFacility: false };
  }
  if (/오이/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-오이(313)', code: '313', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-오이(217)', code: '217', etcText: '', isFacility: false };
  }
  if (/상추/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-상추(311)', code: '311', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-상추(214)', code: '214', etcText: '', isFacility: false };
  }
  if (/수박/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '채소/산나물(시설)-수박(314)', code: '314', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '채소/산나물(노지)-수박(219)', code: '219', etcText: '', isFacility: false };
  }
  if (/사과/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-사과(501)', code: '501', etcText: '', isFacility: false };
  if (cClean === '배' || /배나무/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-배(502)', code: '502', etcText: '', isFacility: false };
  if (/복숭아/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-복숭아(503)', code: '503', etcText: '', isFacility: false };
  if (/단감/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-단감(504)', code: '504', etcText: '', isFacility: false };
  if (/떫은감|^감$/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-떫은감(506)', code: '506', etcText: '떫은감', isFacility: false };
  if (/자두/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-자두(507)', code: '507', etcText: '', isFacility: false };
  if (/매실/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-매실(508)', code: '508', etcText: '', isFacility: false };
  if (/밤/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-밤(511)', code: '511', etcText: '', isFacility: false };
  if (/대추/.test(cClean)) return { isLivestock: false, fullLabel: '과수(노지)-대추(513)', code: '513', etcText: '', isFacility: false };
  if (/오디|아로니아|유자|과실류/.test(cClean)) {
    const fEtc = /아로니아/.test(cClean) ? '아로니아' : (/유자/.test(cClean) ? '유자' : (/오디/.test(cClean) ? '오디' : '과실류'));
    return { isLivestock: false, fullLabel: '과수(노지)-기타 노지 과수(519)', code: '519', etcText: fEtc, isFacility: false };
  }
  if (/포도/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '과수(시설)-포도(520)', code: '520', etcText: '', isFacility: true }
      : { isLivestock: false, fullLabel: '과수(노지)-포도(505)', code: '505', etcText: '', isFacility: false };
  }
  if (/블루베리/.test(cClean)) {
    return isFacility
      ? { isLivestock: false, fullLabel: '과수(시설)-기타 시설과수(522)', code: '522', etcText: '블루베리', isFacility: true }
      : { isLivestock: false, fullLabel: '과수(노지)-블루베리(510)', code: '510', etcText: '', isFacility: false };
  }
  if (/오미자/.test(cClean)) return { isLivestock: false, fullLabel: '약용작물-오미자(601)', code: '601', etcText: '', isFacility: false };
  if (/엄나무|작약|오가피|황정|약용작물/.test(cClean)) {
    const mEtc = /엄나무/.test(cClean) ? '엄나무' : (/작약/.test(cClean) ? '작약' : (/오가피/.test(cClean) ? '오가피' : (/황정/.test(cClean) ? '황정' : '약용작물')));
    return { isLivestock: false, fullLabel: '약용작물-기타 약용 작물(609)', code: '609', etcText: mEtc, isFacility: false };
  }
  if (/장미/.test(cClean)) return { isLivestock: false, fullLabel: '화초/관상-장미(704)', code: '704', etcText: '', isFacility: true };
  if (/향나무|단풍나무|산딸나무|소나무|편백나무|조경수|관상수/.test(cClean)) {
    const tEtc = c.replace(/기타$/g, '').trim() || '조경수';
    return { isLivestock: false, fullLabel: '화초/관상-조경수(707)', code: '707', etcText: tEtc, isFacility: false };
  }
  if (/화훼/.test(cClean)) return { isLivestock: false, fullLabel: '화초/관상-기타 관상작물(711)', code: '711', etcText: '초화류', isFacility: true };

  return { isLivestock: false, fullLabel: '식량작물-콩(104)', code: '104', etcText: '', isFacility: false };
}

/**
 * 문A3 농작업 시기 75종 작물 캘린더 (줄 번호: 1경운 2파종 3피복 4정식 5제초/방제 6전정/유인 7수분/적화/적과 8알솎기 9봉지씌우기 10수확 11시비)
 */
const VEG_CALENDAR = [
  '배추|노지|3/4/7/8|4/9|4/9|-|5/10|5/6/10|6/11', '배추|시설|1/8|3/9|2/8|-|3/10|3/4/10|5/12',
  '무|노지|3~4/7~8|-|-|-|5/6/9|5/6/9|5~12', '무|시설|2/9|-|-|-|-|-|5/11',
  '건고추|노지|2|5|-|-|6~7|6~8|8~10', '건고추|시설|1|4|-|-|5~7|5~7|7~9',
  '홍고추|노지|2|5|4~5|6~8|6~8|6~9|7~10', '홍고추|시설|1|4|3~4|5~7|5~8|5~9|6~11',
  '풋고추|노지|2|5|-|-|-|-|6~9', '풋고추|시설|1|4|-|-|-|-|5~11',
  '양파|노지|9~10|10~11|11|-|3~4|4~5|4~5', '대파|노지|4|6|5|-|7~8|6~8|9~10',
  '마늘|노지|10|-|11|-|4~5|4~5|6~7',
  '시금치|노지|3/9~10|-|-|-|4/10|4/10|5/11', '시금치|시설|10~11|-|-|-|-|-|1~3',
  '상추|노지|3~6|4~6|-|-|5~6|5~6|5~10', '상추|시설|9~12/1~3|10~12/1~4|9~12/1~3|-|10~12/1~4|11~12/1~4|11~12/1~6',
  '호박|노지|4|5|4~5|5~6|5~6|6~7|7~10', '호박|시설|8~9|9~10|-|-|-|-|11~12/1~4',
  '양배추|노지|4|5|-|-|6~7|6~7|8~9', '양배추|시설|2|3|-|-|4~5|4~5|6~7',
  '오이|노지|3~4|5|-|-|5~7|5~7|7~9', '오이|시설|10~11/1~2|12/2~3|12/1~3|2~5|3~6|3~6|1~4',
  '가지|노지|4|5~6|-|-|-|-|6~10',
  '수박|노지|4|5|4~5|6|6|6~7|7~9', '수박|시설|1~2|3|-|4|4~5|4~5|5~6',
  '당근|노지|4/7~8|-|-|-|5~6/9|5~6/9|8/11'
];

const FRUIT_CALENDAR = [
  '사과|2~3|4|5~6|6|4~6|4~8|9~10|-', '배|2~3|4|5~6|6|4~6|4~8|9~10|-',
  '복숭아|2~3|4|5|6|4~5|4~7|7~8|-', '단감|2~3|4|5|6|5~6|5~7|10|-',
  '포도|1~2|5|5~6|6|4~5|4~7|8~9|5~6', '감귤|3|4~5|5|-|4~6|5~8|11~12|-',
  '자두|2~3|4|5|-|4~5|4~6|6~7|-', '매실|2~3|3~4|-|-|4~5|4~5|6|-',
  '블루베리|2|4|-|-|5~6|5~6|6~7|-', '대추|3|5|-|-|5~6|6~8|9~10|-',
  '오디|2~3|-|-|-|4~5|4~5|6|-'
];

const CODE_CALENDAR_OVERRIDES = {
  '100': { 1: [3, 4, 5], 2: [4], 4: [5, 6], 5: [6, 7, 8], 11: [5, 6, 7], 10: [9, 10] }, // 논벼
  '103': { 1: [4], 2: [4, 5], 3: [4], 5: [5, 6, 7], 11: [4, 5, 6], 10: [7, 8] }, // 식용 옥수수
  '104': { 1: [5, 6], 2: [6], 5: [6, 7, 8], 11: [6], 10: [10] }, // 콩
  '105': { 1: [6], 2: [6, 7], 5: [7, 8], 11: [6], 10: [9, 10] }, // 팥
  '106': { 1: [3], 2: [3], 3: [3], 5: [4, 5, 6], 11: [3], 10: [6] }, // 감자
  '107': { 2: [3, 4], 1: [5], 3: [5], 4: [5, 6], 5: [6, 7, 8], 11: [5], 10: [9, 10] }, // 고구마
  '108': { 1: [4, 5], 2: [4, 5], 5: [6, 7, 8], 11: [5], 10: [9, 10] }, // 수수 / 돼지감자
  '226': { 1: [4, 8], 2: [4, 8], 5: [5, 9], 11: [4, 8], 10: [6, 10, 11] }, // 노지 갓
  '308': { 2: [8, 9], 4: [10], 5: [10, 11], 11: [9, 10], 10: [1, 2, 3, 12] }, // 시설 깻잎
  '315': { 2: [1, 2, 8], 4: [2, 3, 9], 6: [3, 4, 5, 10], 5: [3, 4, 5, 10], 11: [2, 3, 9], 10: [4, 5, 6, 11, 12] }, // 시설 토마토
  '316': { 2: [1, 2, 8], 4: [2, 3, 9], 6: [3, 4, 5, 10], 5: [3, 4, 5, 10], 11: [2, 3, 9], 10: [4, 5, 6, 11, 12] }, // 시설 방울토마토
  '321': { 1: [2], 2: [2], 4: [3], 5: [4, 5], 11: [3, 4], 10: [6, 7] }, // 시설 양배추
  '322': { 1: [2, 9], 2: [2, 9], 5: [3, 10], 11: [2, 9], 10: [4, 5, 11] }, // 시설 갓
  '403': { 1: [6, 7], 2: [6], 4: [7], 5: [7, 8], 11: [6, 7], 10: [10] }, // 들깨
  '405': { 2: [3, 4], 5: [6, 7, 8], 10: [4, 5, 9, 10] }, // 노지 표고버섯(원목)
  '410': { 2: [3, 4], 5: [6, 7, 8], 10: [4, 5, 9, 10, 11] }, // 시설 표고버섯(원목)
  '504': { 6: [2, 3], 7: [5], 8: [6], 5: [5, 6, 7], 11: [3, 6], 10: [10] }, // 단감
  '506': { 6: [2, 3], 7: [5], 8: [6], 5: [5, 6, 7], 11: [3, 6], 10: [10, 11] }, // 떫은감
  '511': { 6: [2, 3], 5: [6, 7, 8], 11: [3], 10: [9, 10] }, // 밤
  '519': { 6: [2, 3], 5: [5, 6, 7], 11: [3, 4], 10: [8, 9, 10] }, // 기타 노지 과수(오디/아로니아/유자)
  '520': { 6: [1, 2], 7: [4, 5], 8: [5], 9: [5, 6], 5: [4, 5, 6], 11: [3, 4], 10: [7, 8] }, // 시설 포도
  '522': { 6: [1, 2], 7: [3, 4], 5: [4, 5], 11: [3], 10: [5, 6] }, // 시설 블루베리
  '601': { 6: [3, 4], 5: [5, 6, 7], 11: [3], 10: [9] }, // 오미자
  '602': { 1: [10], 2: [10, 11], 3: [11], 5: [5, 6, 7, 8], 11: [4], 10: [9, 10] }, // 인삼
  '609': { 1: [3, 4], 4: [4], 6: [3], 5: [5, 6, 7], 11: [4], 10: [9, 10] }, // 기타 약용작물(엄나무/작약/오가피/황정)
  '704': { 4: [3], 6: [2, 3, 9], 5: [4, 5, 6, 9, 10], 11: [3, 5, 9], 10: [5, 6, 9, 10, 11] }, // 장미
  '707': { 4: [3, 4], 6: [3, 4, 8], 5: [5, 6, 7, 8], 11: [3, 4], 10: [3, 4, 10, 11] }, // 조경수(향나무/단풍나무/소나무/편백나무)
  '711': { 2: [2, 3, 8], 4: [3, 4, 9], 5: [4, 5, 9, 10], 11: [3, 9], 10: [4, 5, 10, 11] }, // 초화류(화훼)
  '801': { 1: [4, 5], 2: [5], 5: [6, 7], 11: [5, 6], 10: [8, 9] }, // 사료작물(옥수수사료용/수단그라스)
  '806': { 1: [4], 2: [4], 3: [4, 5], 4: [5], 5: [5, 6, 7], 11: [4, 5], 10: [7, 8, 9] }, // 기타 노지채소(과채류/엽경채류 기타)
  '808': { 2: [3, 4, 8], 4: [4, 5], 5: [4, 5, 6, 8, 9], 11: [4, 8], 10: [5, 6, 9, 10] }, // 육묘/채소종자
  '809': { 1: [2, 8], 2: [3, 9], 4: [3, 9], 5: [4, 5, 10], 11: [3, 9], 10: [4, 5, 6, 10, 11] } // 기타 시설작물(엽경채류/과채류)
};

function parseMonthRangeSpec(spec) {
  const out = new Set();
  if (!spec || spec === '-') return [];
  for (const part of String(spec).split('/')) {
    const m = part.trim().match(/^(\d+)(?:~(\d+))?$/);
    if (!m) continue;
    let a = Number(m[1]);
    const b = m[2] ? Number(m[2]) : a;
    for (let k = 0; k < 12; k++) {
      out.add(a);
      if (a === b) break;
      a = (a % 12) + 1;
    }
  }
  return [...out].sort((x, y) => x - y);
}

export function buildCropA3Schedule(code = '', fullLabel = '', isFacility = false) {
  if (CODE_CALENDAR_OVERRIDES[code]) {
    return CODE_CALENDAR_OVERRIDES[code];
  }
  const m = String(fullLabel || '').match(/^(.+?)-(.+)\(\d+\)$/);
  const cat = m ? m[1] : '';
  const name = m ? m[2].trim() : '';
  const plan = {};
  const add = (row, spec) => {
    const months = parseMonthRangeSpec(spec);
    if (!months.length) return;
    plan[row] = [...new Set([...(plan[row] || []), ...months])].sort((a, b) => a - b);
  };

  if (/^채소/.test(cat)) {
    const how = (isFacility || /시설/.test(cat)) ? '시설' : '노지';
    const line = VEG_CALENDAR.find(l => {
      const c = l.split('|');
      return c[0] === name && c[1] === how;
    }) || VEG_CALENDAR.find(l => l.split('|')[0] === name);
    if (line) {
      const c = line.split('|');
      add(2, c[2]); add(4, c[3]); add(3, c[4]); add(6, c[5]); add(5, c[6]); add(5, c[7]); add(10, c[8]);
      return plan;
    }
  }

  if (/^과수/.test(cat)) {
    const line = FRUIT_CALENDAR.find(l => l.split('|')[0] === name);
    if (line) {
      const c = line.split('|');
      add(6, c[1]); add(7, c[2]); add(7, c[3]); add(9, c[4]); add(5, c[5]); add(5, c[6]); add(10, c[7]); add(8, c[8]);
      return plan;
    }
  }

  return { 1: [4, 5], 2: [5], 5: [6, 7, 8], 11: [5, 6], 10: [9, 10] };
}

function formatKoreanPickerDateTime(dateStr = '2026-11-02', timeStr = '10:30', addMinutes = 0) {
  const [rawH, rawM] = String(timeStr || '10:30').split(':').map(v => parseInt(v, 10) || 0);
  let totalMin = rawH * 60 + rawM + addMinutes;
  totalMin = Math.max(9 * 60, Math.min(23 * 60 + 20, totalMin));
  const h24 = Math.floor(totalMin / 60);
  const m10 = Math.floor((totalMin % 60) / 10) * 10;
  const ampm = h24 >= 12 ? '오후' : '오전';
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${dateStr} ${ampm} ${String(h12).padStart(2, '0')}:${String(m10).padStart(2, '0')}`;
}

async function waitForStablePage(page, maxPolls = 65) {
  let lastKey = '';
  let stable = 0;
  for (let i = 0; i < maxPolls; i++) {
    try {
      const cur = await page.evaluate(() => {
        if (document.readyState !== 'complete') return '';
        const pid = document.querySelector('input[name="p_pageid"]')?.value || '';
        const urlPart = location.pathname;
        const hasEndBtn = Boolean(document.querySelector('[onclick*="moveEnd"]'));
        return `${urlPart}|${pid}|${hasEndBtn ? 'END_BTN' : ''}`;
      });
      if (cur && cur === lastKey) {
        stable++;
        if (stable >= 2) return cur;
      } else {
        lastKey = cur;
        stable = cur ? 1 : 0;
      }
    } catch (err) {
      stable = 0;
    }
    await page.waitForTimeout(130);
  }
  return lastKey;
}

async function drawCanvasSignatureIfNeeded(page, nameStr, seedNum, preserveExisting = true) {
  const sigInfo = await page.evaluate(() => {
    const canvases = Array.from(document.querySelectorAll('canvas[id^="newSignature"]'));
    if (canvases.length === 0) return null;
    const c = canvases[0];
    const qId = c.id.replace(/^newSignature/, '');
    const hiddenVal = document.getElementById(`QST$${qId}$_${qId}`)?.value?.trim() || '';
    return { canvasId: c.id, qId, hiddenVal };
  });
  if (!sigInfo) return null;
  if (preserveExisting && sigInfo.hiddenVal) {
    return { kept: true, qId: sigInfo.qId, file: sigInfo.hiddenVal };
  }

  const style = selectKoreanSignatureStyle(seedNum);
  const strokes = buildKoreanSignatureStrokes({
    targetName: nameStr || '응답자',
    seed: seedNum,
    styleCfg: style,
    canvasWidth: 600,
    canvasHeight: 400
  });

  return await page.evaluate(async ({ canvasId, qId, strokes, styleCfg }) => {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return { ok: false, qId, err: 'no canvas' };
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = styleCfg.ink || '#1f2937';
    ctx.lineWidth = Math.max(2.4, ((styleCfg.minW || 1.2) + (styleCfg.maxW || 3.0)) * 0.9);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const s of strokes) {
      if (!s || s.length < 2) continue;
      ctx.beginPath();
      ctx.moveTo(s[0][0], s[0][1]);
      for (let i = 1; i < s.length; i++) ctx.lineTo(s[i][0], s[i][1]);
      ctx.stroke();
    }
    const flagEl = document.getElementById(qId);
    if (flagEl) flagEl.value = 'true';
    const saveFn = window[`imgSave${qId}`];
    if (typeof saveFn === 'function') saveFn();
    for (let w = 0; w < 45; w++) {
      await new Promise(r => setTimeout(r, 150));
      const v = document.getElementById(`QST$${qId}$_${qId}`)?.value?.trim() || '';
      if (v) return { ok: true, qId, file: v, style: styleCfg.label };
    }
    return { ok: false, qId, err: 'signature upload timeout' };
  }, { canvasId: sigInfo.canvasId, qId: sigInfo.qId, strokes, styleCfg: style });
}

/**
 * 포털(agriwork.gallup.co.kr) 로그인 및 방문기록/사전문항/내국인근로자 체크 상태 준비 + 완료 여부 실측 확인
 */
async function loginAndPreparePortalSlot(page, {
  surveyorId,
  surveyorPw,
  listId,
  isWorkerSurvey,
  visitDate,
  visitTime,
  hasEmployed,
  needWorkerCheck
}) {
  const tryPortalLogin = async (candidateId) => {
    await page.goto(AGRIWORK_DEFAULT_PORTAL_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.evaluate(() => { window.__alerts = []; });
    await page.fill('input[name="login_id"]', String(candidateId));
    await page.fill('input[name="password"]', String(surveyorPw));
    await Promise.all([
      page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }),
      page.evaluate(() => window.fnSubmit())
    ]);
    // login_proc.asp는 성공 시 <script>location.href='/survey/main.asp';</script>를 반환함
    for (let w = 0; w < 12; w++) {
      if (page.url().toLowerCase().includes('main.asp')) break;
      await page.waitForTimeout(200);
    }
    const loginAlerts = await page.evaluate(() => {
      const a = [...(window.__alerts || [])];
      window.__alerts = [];
      return a;
    });
    if (!page.url().toLowerCase().includes('main.asp') && loginAlerts.length === 0) {
      await page.goto('https://agriwork.gallup.co.kr/survey/main.asp', { waitUntil: 'domcontentloaded', timeout: 30000 });
    }
    const isLoggedIn = await page.evaluate(() => {
      const html = document.body?.innerHTML || '';
      return html.includes('fnLogout') || html.includes('로그아웃') || document.querySelectorAll('tr[onclick*="fnSubmit2"]').length > 0;
    });
    return { isLoggedIn, loginAlerts };
  };

  let authRes = await tryPortalLogin(surveyorId);
  if (!authRes.isLoggedIn && String(surveyorId).length === 4) {
    const paddedRes = await tryPortalLogin(String(surveyorId).padStart(5, '0'));
    if (paddedRes.isLoggedIn) authRes = paddedRes;
  }
  if (!authRes.isLoggedIn) {
    throw new Error(`[포털 로그인 실패 · ID:${surveyorId}] ${authRes.loginAlerts.join(' | ') || 'main.asp 세션 확인 불가 (아이디/비밀번호 또는 포털 계정 등록 상태를 확인해 주세요)'}`);
  }

  return await page.evaluate(async ({ listId, isWorkerSurvey, visitDate, visitTime, hasEmployed, needWorkerCheck }) => {
    const parseHtml = (h) => new DOMParser().parseFromString(h, 'text/html');
    const fetchDoc = async (url, bodyObj = null) => {
      const opt = bodyObj
        ? { method: 'POST', body: new URLSearchParams(bodyObj), credentials: 'include' }
        : { credentials: 'include' };
      const res = await fetch(url, opt);
      if (!res.ok) throw new Error(`${url} HTTP ${res.status}`);
      return parseHtml(await res.text());
    };
    const extractFormFields = (form) => {
      const out = [];
      if (!form) return out;
      for (const e of form.querySelectorAll('input[name],select[name],textarea[name]')) {
        if ((e.type === 'radio' || e.type === 'checkbox') && !e.hasAttribute('checked')) continue;
        if (e.tagName === 'SELECT') {
          const o = e.querySelector('option[selected]') || e.querySelector('option');
          out.push([e.name, o ? (o.getAttribute('value') || '') : '']);
        } else if (e.tagName === 'TEXTAREA') {
          out.push([e.name, e.textContent || '']);
        } else {
          out.push([e.name, e.getAttribute('value') || (e.type === 'checkbox' ? 'Y' : '')]);
        }
      }
      return out;
    };
    const setField = (arr, k, v) => {
      const idx = arr.findIndex(([n]) => n === k);
      if (idx >= 0) arr[idx][1] = v;
      else arr.push([k, v]);
    };

    // 1) 현재 main.asp 목록에서 해당 listId의 경영주/내국인근로자 완료여부 확인
    let ownerState = '';
    let workerState = '';
    const rows = Array.from(document.querySelectorAll('tr[onclick*="fnSubmit2"]'));
    const hitRow = rows.find(tr => (tr.querySelector('td')?.innerText || '').trim() === listId);
    if (hitRow) {
      const tds = Array.from(hitRow.querySelectorAll('td')).map(td => td.innerText.replace(/\s+/g, ' ').trim());
      ownerState = tds[13] || '';
      workerState = tds[14] || '';
    }

    if (!isWorkerSurvey && ownerState === '완료') {
      return { alreadyCompleted: true, ownerState, workerState };
    }
    if (isWorkerSurvey && workerState === '완료') {
      return { alreadyCompleted: true, ownerState, workerState };
    }

    // 2) 방문기록(visitForm.asp): '조사 시작(RESU010001)'이 1차/2차 중 하나라도 저장되어 있어야 survey01.asp가 HTTP 500 없이 열림!
    let vDoc = await fetchDoc(`visitForm.asp?listId=${encodeURIComponent(listId)}`);
    const hasStartResult = (doc) => {
      const selOpts = Array.from(doc.querySelectorAll('select[name^="p_visitResult"] option[selected]'));
      return selOpts.some(o => o.getAttribute('value') === 'RESU010001')
        || Boolean(doc.body?.innerHTML?.includes('fnSurveyPre'));
    };

    if (!hasStartResult(vDoc)) {
      const curDate1 = vDoc.querySelector('input[name="p_visitDate1"]')?.getAttribute('value') || '';
      const curRes1 = vDoc.querySelector('select[name="p_visitResult1"] option[selected]')?.getAttribute('value') || '';
      const vf = extractFormFields(vDoc.forms.frm);
      setField(vf, 'p_listId', listId);
      const safeDate = visitDate || '2026-11-02';
      const safeTime = visitTime || '10:30';

      if (!curDate1 || !curRes1) {
        setField(vf, 'p_visitDate1', safeDate);
        setField(vf, 'p_visitTime1', safeTime);
        setField(vf, 'p_visitResult1', 'RESU010001');
      } else if (vDoc.querySelector('input[name="p_visitDate2"]')) {
        const nextDate = safeDate >= curDate1 ? safeDate : curDate1;
        setField(vf, 'p_visitDate2', nextDate);
        setField(vf, 'p_visitTime2', '17:30');
        setField(vf, 'p_visitResult2', 'RESU010001');
      } else {
        setField(vf, 'p_visitDate1', curDate1 || safeDate);
        setField(vf, 'p_visitTime1', safeTime);
        setField(vf, 'p_visitResult1', 'RESU010001');
      }
      await fetchDoc(vDoc.forms.frm?.getAttribute('action') || 'visitForm_proc.asp', vf);
      vDoc = await fetchDoc(`visitForm.asp?listId=${encodeURIComponent(listId)}`);
    }

    const visitFields = extractFormFields(vDoc.forms.frm);
    setField(visitFields, 'p_listId', listId);

    // 3) 사전 확인사항(survey01.asp) 고용여부 SQ2 미입력 또는 시트 고용여부(1/2)와 불일치 시 강제 동기화!
    const empCode = hasEmployed ? '1' : '2';
    const sDoc = await fetchDoc('survey01.asp', visitFields);
    const curSq2Val = sDoc.querySelector('input[name="SQ2"][checked]')?.getAttribute('value') || '';
    if (curSq2Val !== empCode) {
      const sf = extractFormFields(sDoc.forms.frm).filter(([n]) => n !== 'SQ2');
      setField(sf, 'p_listId', listId);
      sf.push(['SQ2', empCode]);
      await fetchDoc(sDoc.forms.frm?.getAttribute('action') || 'survey01_proc.asp', sf);
    }

    // 4) 내국인 근로자 설문 대상인 경우 chk_employedYN 체크 보장
    if (isWorkerSurvey || needWorkerCheck) {
      const dDoc = await fetchDoc('main.asp', { p_searchYN: 'Y', p_listId: listId });
      const cb = dDoc.querySelector('input[name="chk_employedYN"]');
      if (cb && !cb.hasAttribute('checked')) {
        const df = extractFormFields(dDoc.forms.frm);
        setField(df, 'p_update_listId', listId);
        setField(df, 'chk_employedYN', cb.getAttribute('value') || 'Y');
        await fetchDoc('main_proc.asp', df);
      }
    }

    return { alreadyCompleted: false, ownerState, workerState };
  }, { listId, isWorkerSurvey, visitDate, visitTime, hasEmployed, needWorkerCheck });
}

function parseSimpleCsv(text = '') {
  const rows = [];
  let row = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { cur += '"'; i++; }
        else inQuotes = false;
      } else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') { row.push(cur); cur = ''; }
    else if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (ch !== '\r') cur += ch;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

export function normalizeKoreanMobilePhone(rawPhone = '') {
  const digits = String(rawPhone || '').replace(/\D/g, '');
  if (digits.length === 11 && /^01[016789]/.test(digits)) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7, 11)}`;
  }
  if (digits.length === 10 && /^01[16789]/.test(digits)) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6, 10)}`;
  }
  if (digits.length === 8) {
    return `010-${digits.slice(0, 4)}-${digits.slice(4, 8)}`;
  }
  return '';
}

export async function fetchLiveSheetWorkerOverride(surveyorId = '', listId = '') {
  const sv = String(surveyorId || '');
  const acc = AGRIWORK_ACCOUNTS[sv];
  if (!acc || !acc.gid || !listId) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const csvUrl = `https://docs.google.com/spreadsheets/d/${AGRIWORK_GOOGLE_SHEET_ID}/export?format=csv&gid=${acc.gid}`;
    const res = await fetch(csvUrl, { signal: controller.signal });
    if (!res.ok) return null;
    const rows = parseSimpleCsv(await res.text());
    const idCol = sv === '2283' ? 3 : 2;
    const hit = rows.slice(1).find(r => String(r[idCol] || '').trim() === listId);
    if (!hit) return null;

    const baseCol = sv === '2283' ? 22 : (sv === '25621' ? 21 : (sv === '47736' ? 20 : 18));
    const rawWType = String(hit[baseCol] || '').trim();
    const rawWName = String(hit[baseCol + 1] || '').trim();
    const rawWSex = String(hit[baseCol + 2] || '').trim();
    const rawWAgeOrBirth = String(hit[baseCol + 3] || '').trim();
    const rawWPhone = String(hit[baseCol + 4] || '').trim();

    let workerTypeCode = '';
    let workerTypeLabel = '';
    if (/상근|상용/.test(rawWType)) { workerTypeCode = '1'; workerTypeLabel = '상용근로자'; }
    else if (/임시/.test(rawWType)) { workerTypeCode = '2'; workerTypeLabel = '임시근로자'; }
    else if (/일용/.test(rawWType)) { workerTypeCode = '3'; workerTypeLabel = '일용근로자'; }

    let age = 0;
    let birthYear = 0;
    const numVal = parseInt(rawWAgeOrBirth.replace(/\D/g, ''), 10);
    if (numVal >= 1930 && numVal <= 2008) {
      birthYear = numVal;
      age = 2026 - numVal;
    } else if (numVal >= 18 && numVal <= 95) {
      age = numVal;
      birthYear = 2026 - numVal;
    }

    const cleanPhone = normalizeKoreanMobilePhone(rawWPhone);
    return {
      name: rawWName,
      gender: rawWSex ? (rawWSex.startsWith('여') ? '여' : '남') : '',
      age,
      birthYear,
      workerTypeCode,
      workerTypeLabel,
      phone: cleanPhone,
      hasSheetPhone: Boolean(cleanPhone)
    };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function fetchLiveSheetOwnerOverride(surveyorId = '', listId = '') {
  const sv = String(surveyorId || '');
  const acc = AGRIWORK_ACCOUNTS[sv];
  if (!acc || !acc.gid || !listId) return null;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const csvUrl = `https://docs.google.com/spreadsheets/d/${AGRIWORK_GOOGLE_SHEET_ID}/export?format=csv&gid=${acc.gid}`;
    const res = await fetch(csvUrl, { signal: controller.signal });
    if (!res.ok) return null;
    const rows = parseSimpleCsv(await res.text());
    const idCol = sv === '2283' ? 3 : 2;
    const hit = rows.slice(1).find(r => String(r[idCol] || '').trim() === listId);
    if (!hit) return null;

    let empCol = 16;
    let baseOff = 6;
    let workerCol = 18;
    let rawPhone = '';
    if (sv === '2283') {
      empCol = 13; baseOff = 16; workerCol = 22;
      rawPhone = String(hit[10] || hit[11] || '').trim();
    } else if (sv === '47736') {
      empCol = 11; baseOff = 15; workerCol = 20;
      rawPhone = String(hit[10] || hit[14] || '').trim();
    } else if (sv === '25621') {
      empCol = 11; baseOff = 16; workerCol = 21;
      rawPhone = String(hit[10] || hit[15] || '').trim();
    } else {
      rawPhone = String(hit[14] || '').trim();
    }

    const rawEmp = String(hit[empCol] || '').trim();
    const rawSex = String(hit[baseOff] || '').trim();
    const rawBirth = parseInt(String(hit[baseOff + 1] || '').trim(), 10) || 0;
    const rawCareer = parseInt(String(hit[baseOff + 2] || '').trim(), 10) || 0;
    const rawArea = String(hit[baseOff + 3] || '').replace(/,/g, '').trim();
    const rawIncome = String(hit[baseOff + 4] || '').replace(/,/g, '').trim();
    const rawWType = String(hit[workerCol] || '').trim();
    const rawWSex = String(hit[workerCol + 2] || '').trim();

    let workerTypeCode = '';
    if (/상근|상용/.test(rawWType)) workerTypeCode = '1';
    else if (/임시/.test(rawWType)) workerTypeCode = '2';
    else if (/일용/.test(rawWType)) workerTypeCode = '3';

    return {
      hasExplicitEmployed: rawEmp === '있음' || rawEmp === '없음',
      hasEmployed: rawEmp === '있음',
      gender: rawSex ? (rawSex.startsWith('여') ? '여' : '남') : '',
      birthYear: rawBirth >= 1925 && rawBirth <= 2008 ? rawBirth : 0,
      careerYears: rawCareer > 0 ? rawCareer : 0,
      areaPyeong: rawArea,
      incomeManwon: rawIncome,
      workerTypeCode,
      assignedWorkerGender: rawWSex ? (rawWSex.startsWith('여') ? '여' : '남') : '',
      phone: normalizeKoreanMobilePhone(rawPhone)
    };
  } catch (_) {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 단일 슬롯(경영체 또는 내국인 근로자) E2E 실행
 */
export async function runGallupAgriworkSurvey({
  campaign = {},
  slotData = {},
  policy = {},
  quotaIndex = 1,
  pilotMode = false,
  safetyGuard = false,
  reportDir = '',
  onProgress = () => {}
}) {
  const listId = String(slotData.listId || String(slotData.uid || slotData.id || '').replace(/_W$/, '')).trim();
  const isWorkerSurvey = slotData.surveySubType === 'worker' || String(slotData.rsid) === '3111898935' || String(slotData.uid || '').endsWith('_W');
  const rsid = isWorkerSurvey ? '3111898935' : '3154322641';
  const surveyId = isWorkerSurvey ? '20260193' : '20260168';

  const accountCfg = AGRIWORK_ACCOUNTS[String(slotData.surveyorId || '')]
    || (/성동|송파|동대문/.test(String(slotData.sigungu || ''))
      ? AGRIWORK_ACCOUNTS['47736']
      : (/수원|성남|오산/.test(String(slotData.sigungu || ''))
        ? AGRIWORK_ACCOUNTS['25621']
        : (/과천|광주|서초|동작|서울/.test(`${slotData.sido || ''} ${slotData.sigungu || ''}`)
          ? AGRIWORK_ACCOUNTS['2283']
          : (String(slotData.sigungu || '').includes('동두천') ? AGRIWORK_ACCOUNTS['47837'] : AGRIWORK_ACCOUNTS['40878']))));
  const surveyorId = String(slotData.surveyorId || accountCfg.surveyorId);
  const surveyorPw = String(slotData.surveyorPw || accountCfg.surveyorPw);
  const sigungu = String(slotData.sigungu || accountCfg.sigungu || '양주시');
  const sido = String(slotData.sido || (/서초|동작|강남|송파|성동|동대문|서울/.test(sigungu) ? '서울특별시' : '경기도'));
  const eupMyeon = String(slotData.eupMyeon || '');

  // 실행 직전 구글시트 최신 응답자/근로자 설정 실시간 재조회 (사용자가 시트에 막 기입한 고용유무·기초값·전화번호 즉시 반영!)
  const liveWorker = isWorkerSurvey ? await fetchLiveSheetWorkerOverride(surveyorId, listId) : null;
  const liveOwner = !isWorkerSurvey ? await fetchLiveSheetOwnerOverride(surveyorId, listId) : null;

  const baseRespName = (liveWorker?.name || slotData.respondentName || slotData.name || slotData.companyName || '');
  const respName = String(baseRespName).replace(/\s*\(.*\)$/, '').trim() || '응답자';
  const entityType = slotData.entityType || (listId.startsWith('B') ? '농업법인' : '농가');
  const resolvedGender = liveWorker?.gender || liveOwner?.gender || String(slotData.gender || '남');
  const genderCode = resolvedGender.startsWith('여') ? '2' : '1';
  const birthYear = String(liveWorker?.birthYear || liveOwner?.birthYear || slotData.birthYear || 1968);
  const careerYears = String(liveOwner?.careerYears || slotData.careerYears || 35);
  const areaPyeong = String(liveOwner?.areaPyeong || slotData.areaPyeong || '600').replace(/,/g, '').trim();
  const incomeManwon = String(liveOwner?.incomeManwon || slotData.incomeManwon || '2500').replace(/,/g, '').trim();
  const visitDate = String(slotData.visitDate || '2026-11-02').trim();
  const visitTime = String(slotData.visitTime || '10:30').trim();
  const cleanAddr = cleanAgriworkAddress(slotData.address || slotData.roadAddress || '', sigungu, eupMyeon, sido);
  const cleanFarmAddr = cleanAgriworkAddress(slotData.farmAddress || slotData.address || slotData.roadAddress || '', sigungu, eupMyeon, sido);
  const resLoc = parseKoreanAddressRegion(cleanAddr, sido, sigungu);
  const resSigunguFull = String(slotData.resSigunguFull || resLoc.sigunguFull || sigungu.replace(/\s+/g, ''));
  const farmLoc = parseKoreanAddressRegion(cleanFarmAddr, sido, sigungu);
  const farmSido = String(slotData.farmSido || farmLoc.sido || sido);
  const farmSigungu = String(slotData.farmSigungu || farmLoc.sigungu || sigungu);
  const farmSigunguFull = String(slotData.farmSigunguFull || farmLoc.sigunguFull || farmSigungu.replace(/\s+/g, ''));
  const isDistrictSplitCity = /^(수원|성남|고양|용인|안산|안양|천안|청주|전주|포항|창원)시$/.test(sigungu);
  const isSameDistrictFarm = typeof slotData.isSameDistrictFarm === 'boolean'
    ? slotData.isSameDistrictFarm
    : (isDistrictSplitCity ? (farmSido === sido && farmSigunguFull === resSigunguFull) : (farmSido === sido && farmSigungu === sigungu));
  const respPhone = String(liveWorker?.phone || liveOwner?.phone || slotData.phone || '010-5842-7391').trim();
  const assignedWorkerGender = String(liveOwner?.assignedWorkerGender || slotData.assignedWorkerGender || liveWorker?.gender || '남');

  const hasEmployed = isWorkerSurvey
    ? true
    : (liveOwner?.hasExplicitEmployed ? liveOwner.hasEmployed : Boolean(slotData.hasEmployed || slotData.employedLabel === '고용있음'));
  const defaultBlankWorkerCode = String(policy.defaultBlankWorkerType || '3');
  const workerTypeCode = !hasEmployed
    ? '0'
    : String(liveWorker?.workerTypeCode || liveOwner?.workerTypeCode || slotData.workerTypeCode || defaultBlankWorkerCode);

  const itemSpec = slotData.gallupItemCode
    ? {
        isLivestock: Boolean(slotData.isLivestock),
        fullLabel: slotData.gallupItemLabel,
        code: String(slotData.gallupItemCode),
        etcText: String(slotData.gallupItemEtcText || ''),
        isFacility: Boolean(slotData.isFacility)
      }
    : resolveGallupAgriItemSpec(slotData.strata, slotData.cropName);

  const a3Schedule = itemSpec.isLivestock
    ? {}
    : buildCropA3Schedule(itemSpec.code, itemSpec.fullLabel, itemSpec.isFacility);

  const gps = (slotData.gpsLat && slotData.gpsLng)
    ? { eupMyeon: eupMyeon || sigungu, latitude: Number(slotData.gpsLat), longitude: Number(slotData.gpsLng) }
    : computeAgriworkGps(isWorkerSurvey && !isSameDistrictFarm ? farmSigungu : sigungu, isWorkerSurvey && !isSameDistrictFarm ? '' : eupMyeon, `${listId}_${isWorkerSurvey ? 'W' : 'O'}`);

  const seedNum = hashRespondentSeed(`${listId}_${isWorkerSurvey ? 'W' : 'O'}_${respName}`);
  const preserveExistingInputs = policy.preserveExistingInputs !== false;
  const preserveExistingSignatures = policy.preserveExistingSignatures !== false;
  const shortageMode = String(policy.shortageMode || 'none');
  const tabletNo = String(policy.tabletNo || '').trim();

  if (reportDir) {
    fs.mkdirSync(reportDir, { recursive: true });
  }

  const capturedSteps = [];
  const submittedAnswers = [];
  const unexpectedAlerts = [];

  const browser = await launchChromium({ headless: true });
  try {
    const context = await browser.newContext({
      deviceMode: 'survey',
      surveyType: 'gallup_agriwork',
      surveyDeviceSeed: String(slotData?.uid || slotData?.listId || slotData?.respondentName || quotaIndex || 1),
      regionHint: String(slotData?.address || slotData?.sigungu || slotData?.sido || ''),
      viewport: { width: 1280, height: 960 },
      locale: 'ko-KR',
      permissions: ['geolocation'],
      geolocation: { latitude: gps.latitude, longitude: gps.longitude, accuracy: 12 }
    });
    await context.grantPermissions(['geolocation'], { origin: 'https://agriwork.gallup.co.kr' });
    await context.grantPermissions(['geolocation'], { origin: 'https://gcapi.gallup.co.kr' });

    await context.addInitScript(({ lat, lng }) => {
      window.__alerts = [];
      window.alert = (m) => { window.__alerts.push(String(m)); };
      window.confirm = () => true;
      window.close = () => {};
      if (!window.opener) {
        try {
          Object.defineProperty(window, 'opener', {
            value: { window: { location: { reload: () => {} } }, location: { reload: () => {} } },
            configurable: true
          });
        } catch (e) {
          // ignore
        }
      }
      const pos = {
        coords: { latitude: lat, longitude: lng, accuracy: 12, altitude: null, altitudeAccuracy: null, heading: null, speed: null },
        timestamp: Date.now()
      };
      if (navigator.geolocation) {
        navigator.geolocation.getCurrentPosition = (ok) => setTimeout(() => ok(pos), 10);
        navigator.geolocation.watchPosition = (ok) => { setTimeout(() => ok(pos), 10); return 1; };
      }
    }, { lat: gps.latitude, lng: gps.longitude });

    const page = await context.newPage();

    onProgress({
      step: 'PORTAL_LOGIN',
      progress: 5,
      message: `[${isWorkerSurvey ? '내국인근로자' : '경영체'} · ${listId}] 포털(${surveyorId}) 로그인 및 방문기록·사전문항 점검 중...`
    });

    const prepRes = await loginAndPreparePortalSlot(page, {
      surveyorId,
      surveyorPw,
      listId,
      isWorkerSurvey,
      visitDate,
      visitTime,
      hasEmployed,
      needWorkerCheck: Boolean(slotData.hasMarkedWorkerQuota || isWorkerSurvey)
    });

    if (prepRes.alreadyCompleted && policy.skipCompletedSlots !== false) {
      onProgress({
        step: 'ALREADY_COMPLETED',
        progress: 100,
        message: `✅ [${listId} ${respName}] 포털에서 이미 '완료' 상태가 확인되어 안전 스킵합니다.`
      });
      return {
        success: true,
        status: 'completed',
        alreadyCompleted: true,
        respondentId: slotData.uid || listId,
        listId,
        respondentName: respName,
        phone: respPhone,
        gps,
        capturedSteps,
        submittedAnswers
      };
    }

    const introUrl = `https://gcapi.gallup.co.kr/survey/surveyini_V1.asp?rsid=${rsid}&uid=${encodeURIComponent(listId)}`;
    await page.goto(introUrl, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.evaluate(() => {
      if (typeof window.getStarted === 'function') window.getStarted();
    });
    await waitForStablePage(page);

    // 만약 진입 직후 이미 Page LAST에 머물러 있는 슬롯이라면 2단계 되감아 방문일시(TIME/Q133) 및 주소(Q48)를 시트 정합값으로 재보정
    // 또한 관외 농장(!isSameDistrictFarm)·2283 계정 또는 페이지 내 HBS(고용여부 BASE)가 시트와 불일치하여 중간(Page 5~95, 예: Page 53 문B3)에 멈춰 있는 경우,
    // Page 3(Z1 동의서명)은 100% 보존한 채 직후 단계인 Page 4(BASE 고용유무 응답베이스)까지 되감아 BASE 및 문1~문1-2B 응답을 정합 재보정!
    const initCheck = await page.evaluate(({ entityType, hasEmployed }) => {
      const pid = document.querySelector('input[name="p_pageid"]')?.value || '';
      const targetBaseVal = entityType === '농업법인' ? (hasEmployed ? '3' : '4') : (hasEmployed ? '1' : '2');
      const hbsChecked = document.querySelector('input[type="radio"][name$="HBS"]:checked');
      const hbsMismatch = Boolean(hbsChecked && hbsChecked.value !== targetBaseVal);
      return { pid, hbsMismatch };
    }, { entityType, hasEmployed });
    const initialPid = initCheck.pid;
    if (initialPid === 'LAST') {
      const rewindSteps = isWorkerSurvey ? 1 : 2;
      for (let rw = 0; rw < rewindSteps; rw++) {
        await page.evaluate(() => {
          if (typeof window.movePrev === 'function') window.movePrev();
        });
        await page.waitForTimeout(300);
        await waitForStablePage(page);
      }
    } else if (!isWorkerSurvey && (!isSameDistrictFarm || ['2283', '47736', '25621'].includes(surveyorId) || initCheck.hbsMismatch)) {
      const initNum = parseInt(initialPid, 10);
      if (!isNaN(initNum) && initNum > 4 && initNum <= 95) {
        for (let rw = 0; rw < 28; rw++) {
          const curP = await page.evaluate(() => document.querySelector('input[name="p_pageid"]')?.value || '');
          const curNum = parseInt(curP, 10);
          if (curP === '4' || (!isNaN(curNum) && curNum <= 4)) break;
          await page.evaluate(() => {
            if (typeof window.movePrev === 'function') window.movePrev();
          });
          await page.waitForTimeout(240);
          await waitForStablePage(page);
        }
      }
    }

    const [vHourNum, vMinNum] = visitTime.split(':').map(v => parseInt(v, 10) || 0);
    const startHStr = String(Math.max(8, Math.min(21, vHourNum || 10)));
    const startMStr = String(Math.floor((vMinNum || 0) / 10) * 10);
    const endTotalMin = Math.min(22 * 60 + 50, (Number(startHStr) * 60 + Number(startMStr)) + (isWorkerSurvey ? 20 : 30));
    const endHStr = String(Math.floor(endTotalMin / 60));
    const endMStr = String(Math.floor((endTotalMin % 60) / 10) * 10);
    const workerStartDt = formatKoreanPickerDateTime(visitDate, visitTime, 0);
    const workerEndDt = formatKoreanPickerDateTime(visitDate, visitTime, 20);

    for (let step = 0; step < 185; step++) {
      await waitForStablePage(page);
      const meta = await page.evaluate(() => {
        const pid = document.querySelector('input[name="p_pageid"]')?.value || '';
        const perText = document.querySelector('.per')?.innerText?.trim() || '';
        const perNum = parseInt(perText.replace(/\D/g, ''), 10) || 0;
        const qIds = Array.from(document.querySelectorAll('.question[id^="Question_"]')).map(e => e.id.replace(/^Question_/, ''));
        const titles = Array.from(document.querySelectorAll('.question .title'))
          .filter(e => e.offsetParent !== null)
          .map(e => e.innerText.replace(/\s+/g, ' ').trim().slice(0, 90));
        const hasPhone = Boolean(document.querySelector('input[name="phone_1"]'));
        const hasLastBtn = Boolean(document.getElementById('LastBtn') || document.getElementById('LastBtnLi'));
        const hasEndBtn = Boolean(document.querySelector('[onclick*="moveEnd"]'));
        const loadAlerts = [...(window.__alerts || [])];
        window.__alerts = [];
        return { pid, perText, perNum, qIds, title: titles[0] || '', hasPhone, hasLastBtn, hasEndBtn, loadAlerts };
      });

      const pct = Math.min(98, Math.max(10, meta.perNum || Math.round((step / (isWorkerSurvey ? 55 : 95)) * 90) + 10));
      onProgress({
        step: `PAGE_${meta.pid || step}`,
        progress: pct,
        message: `[${isWorkerSurvey ? '근로자' : '경영체'} ${listId} · Page ${meta.pid}] ${meta.title || meta.qIds.join(', ') || '진행 중'}`
      });

      // === 최종 관문 (Page LAST 또는 END 화면) 도달 시 ===
      if (meta.hasPhone || meta.hasLastBtn || meta.pid === 'LAST' || meta.hasEndBtn) {
        const targetLastAddr = isWorkerSurvey ? cleanFarmAddr : cleanAddr;
        const lastGateRes = await page.evaluate(async ({
          respName,
          respPhone,
          cleanAddr,
          tabletNo,
          surveyId,
          seedNum
        }) => {
          const fire = (el) => ['input', 'change', 'keyup', 'blur'].forEach(t => el.dispatchEvent(new Event(t, { bubbles: true })));
          const nameEl = document.getElementById('QST$ADD_name$_ADD_name');
          if (nameEl) {
            nameEl.value = respName;
            fire(nameEl);
          }
          const addrEl = document.getElementById('QST$ADD_address$_ADD_address');
          if (addrEl) {
            addrEl.value = String(cleanAddr || '').slice(0, 30);
            fire(addrEl);
          }
          const tabEl = document.getElementById('QST$ADD_tabNo$_ADD_tabNo');
          if (tabEl && tabletNo) {
            tabEl.value = tabletNo;
            fire(tabEl);
          }

          const gradeId = document.querySelector('input[name="p_gradeid"]')?.value || '';
          const setPhoneFields = (phStr) => {
            const nums = String(phStr || '').match(/\d+/g) || ['010', '5842', '7391'];
            const p1 = nums[0] || '010';
            const p2 = (nums[1] || '5842').padStart(4, '0').slice(0, 4);
            const p3 = (nums[2] || '7391').padStart(4, '0').slice(0, 4);
            const full = `${p1}-${p2}-${p3}`;
            const e1 = document.getElementById('phone_1');
            const e2 = document.getElementById('phone_2');
            const e3 = document.getElementById('phone_3');
            const eh = document.getElementById('QST$ADD_phone$_ADD_phone');
            if (e1) { e1.value = p1; fire(e1); }
            if (e2) { e2.value = p2; fire(e2); }
            if (e3) { e3.value = p3; fire(e3); }
            if (eh) { eh.value = full; }
            return full;
          };

          const checkPhoneOnServer = async (fullPhone) => {
            if (!document.getElementById('phone_1')) return 'OK';
            try {
              const params = new URLSearchParams({ phone: fullPhone, surveyId, gradeId });
              const r = await fetch(`ajax/phoneChk.asp?${params.toString()}`, { credentials: 'include' });
              return (await r.text()).trim();
            } catch (e) {
              return 'OK';
            }
          };

          let finalPhone = setPhoneFields(respPhone);
          let chkResult = await checkPhoneOnServer(finalPhone);
          let tries = 0;
          while ((chkResult === 'TRUE' || chkResult === 'NONE') && tries < 12) {
            tries++;
            let mid = String(2200 + ((seedNum + tries * 173) % 7500)).padStart(4, '0');
            let last = String(1200 + ((Math.floor(seedNum / 37) + tries * 293) % 8500)).padStart(4, '0');
            if (/^(\d)\1{3}$/.test(mid)) mid = '3842';
            if (/^(\d)\1{3}$/.test(last)) last = '5194';
            finalPhone = setPhoneFields(`010-${mid}-${last}`);
            chkResult = await checkPhoneOnServer(finalPhone);
          }

          return {
            finalPhone,
            phoneCheckResult: chkResult,
            replacedPhone: finalPhone !== respPhone
          };
        }, {
          respName,
          respPhone,
          cleanAddr: targetLastAddr,
          tabletNo,
          surveyId,
          seedNum
        });

        submittedAnswers.push({
          page: 'LAST',
          question: '최종 응답자 확인 (성명·연락처·주소)',
          answer: `${respName} / ${lastGateRes.finalPhone} / ${targetLastAddr.slice(0, 30)}`
        });

        if (safetyGuard) {
          if (reportDir) {
            const shotPath = path.join(reportDir, 'page_last_before_submit.png');
            await page.screenshot({ path: shotPath, fullPage: true });
            capturedSteps.push({
              step: 'PAGE_LAST_READY',
              title: `Page LAST 완료 직전 안전 대기 (${respName} · ${lastGateRes.finalPhone})`,
              screenshot: `/reports/${path.relative(path.join(rootDir, 'reports'), shotPath).replace(/\\/g, '/')}`
            });
          }

          onProgress({
            step: 'STOPPED_BEFORE_SUBMIT',
            progress: 99,
            message: `⏸️ [${listId} ${respName}] Page LAST 완료 직전 안전 대기! (연락처: ${lastGateRes.finalPhone})`
          });

          return {
            success: true,
            status: 'stopped_before_submit',
            lastPage: 'LAST',
            respondentId: slotData.uid || listId,
            listId,
            respondentName: respName,
            phone: lastGateRes.finalPhone,
            gps,
            unexpectedAlerts,
            capturedSteps,
            submittedAnswers
          };
        }

        // === [100% 최종 완료 제출 모드 (safetyGuard === false)] ===
        // 1단계: Page LAST에 있는 경우 moveLast() 호출 (p_direction = "last")
        const hasMoveLastOnPage = await page.evaluate(() => Boolean(document.getElementById('LastBtn') || document.getElementById('phone_1')));
        if (hasMoveLastOnPage) {
          await page.evaluate(() => {
            window.__alerts = [];
            if (typeof window.moveLast === 'function') window.moveLast();
          });
          await page.waitForTimeout(600);
          await waitForStablePage(page);
        }

        // 2단계: 이어지는 [조사완료] 화면에서 moveEnd() (p_direction = "end", GPS 포함) 또는 end_form 호출
        for (let endAttempt = 0; endAttempt < 3; endAttempt++) {
          const postLastInfo = await page.evaluate(() => {
            const url = location.href;
            const bodyTxt = (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 300);
            const hasMoveEndFn = typeof window.moveEnd === 'function';
            const endBtn = document.querySelector('[onclick*="moveEnd"], img[alt*="완료"], #EndBtn, #endBtn');
            const hasPgForm = Boolean(document.pg_form);
            const hasEndForm = Boolean(document.end_form);
            const alerts = [...(window.__alerts || [])];
            window.__alerts = [];
            return { url, bodyTxt, hasMoveEndFn, hasEndBtn: Boolean(endBtn), hasPgForm, hasEndForm, alerts };
          });

          if (postLastInfo.url.toLowerCase().includes('survey_end.asp') || /조사가\s*완료|응답해\s*주셔서\s*감사|정상적으로\s*저장/.test(postLastInfo.bodyTxt) && !postLastInfo.hasEndBtn) {
            break;
          }

          if (postLastInfo.hasEndBtn || postLastInfo.hasMoveEndFn) {
            await page.evaluate(({ lat, lng }) => {
              const btn = document.querySelector('[onclick*="moveEnd"]');
              if (btn) {
                btn.click();
              } else if (typeof window.moveEnd === 'function') {
                window.moveEnd();
              } else if (document.pg_form) {
                if (document.pg_form.p_gpsLa) document.pg_form.p_gpsLa.value = String(lat);
                if (document.pg_form.p_gpsLo) document.pg_form.p_gpsLo.value = String(lng);
                document.pg_form.p_direction.value = 'end';
                document.pg_form.submit();
              }
            }, { lat: gps.latitude, lng: gps.longitude });
            await page.waitForTimeout(900);
            await waitForStablePage(page);
          } else {
            break;
          }
        }

        if (reportDir) {
          const doneShot = path.join(reportDir, 'survey_completed_100.png');
          try {
            await page.screenshot({ path: doneShot, fullPage: true });
            capturedSteps.push({
              step: 'SURVEY_COMPLETED',
              title: `100% 조사완료 (${respName} · ${lastGateRes.finalPhone})`,
              screenshot: `/reports/${path.relative(path.join(rootDir, 'reports'), doneShot).replace(/\\/g, '/')}`
            });
          } catch (shotErr) {
            // 창 닫힘/리다이렉트 시 무시
          }
        }

        // 3단계: 포털(agriwork.gallup.co.kr/survey/main.asp)에서 실제 '완료' 반영 여부 교차 검증
        let portalVerifiedDone = false;
        try {
          await page.goto('https://agriwork.gallup.co.kr/survey/main.asp', { waitUntil: 'domcontentloaded', timeout: 25000 });
          portalVerifiedDone = await page.evaluate(({ listId, isWorkerSurvey }) => {
            const rows = Array.from(document.querySelectorAll('tr[onclick*="fnSubmit2"]'));
            const hit = rows.find(tr => (tr.querySelector('td')?.innerText || '').trim() === listId);
            if (!hit) return false;
            const tds = Array.from(hit.querySelectorAll('td')).map(td => td.innerText.replace(/\s+/g, ' ').trim());
            return isWorkerSurvey ? tds[14] === '완료' : tds[13] === '완료';
          }, { listId, isWorkerSurvey });
        } catch (verErr) {
          portalVerifiedDone = false;
        }

        if (!portalVerifiedDone) {
          throw new Error(`[${listId}] 최종 제출(moveLast/moveEnd) 수행 후 포털 완료 상태가 확인되지 않았습니다.`);
        }

        onProgress({
          step: 'COMPLETED',
          progress: 100,
          message: `🎉 [${isWorkerSurvey ? '내국인근로자' : '경영체'} · ${listId}] "${respName}" (${lastGateRes.finalPhone}) 포털 100% [완료] 검증 성공!`
        });

        return {
          success: true,
          status: 'completed',
          portalVerifiedDone: true,
          lastPage: 'END',
          respondentId: slotData.uid || listId,
          listId,
          respondentName: respName,
          phone: lastGateRes.finalPhone,
          replacedPhone: lastGateRes.replacedPhone,
          gps,
          unexpectedAlerts,
          capturedSteps,
          submittedAnswers
        };
      }

      // === 서명 캔버스 자동 처리 (기수집 서명 보존 + 미서명 8종 필체 생성) ===
      const sigRes = await drawCanvasSignatureIfNeeded(page, respName, seedNum + step, preserveExistingSignatures);
      if (sigRes) {
        submittedAnswers.push({
          page: meta.pid,
          question: `${sigRes.qId} 전자서명`,
          answer: sigRes.kept ? `기존 서명 보존 (${sigRes.file})` : `자동 서명 생성 (${sigRes.style || '필체'} · ${sigRes.file || ''})`
        });
      }

      // === 페이지별 정합성 응답 주입 ===
      await page.evaluate(async ({
        metaPid,
        rsid,
        isWorkerSurvey,
        respName,
        sido,
        sigungu,
        resSigunguFull,
        rawCropName,
        farmSido,
        farmSigungu,
        farmSigunguFull,
        isSameDistrictFarm,
        entityType,
        genderCode,
        assignedWorkerGender,
        birthYear,
        careerYears,
        areaPyeong,
        incomeManwon,
        cleanAddr,
        visitDate,
        startHStr,
        startMStr,
        endHStr,
        endMStr,
        workerStartDt,
        workerEndDt,
        hasEmployed,
        workerTypeCode,
        itemSpec,
        a3Schedule,
        shortageMode,
        preserveExistingInputs,
        seedNum
      }) => {
        window.__alerts = [];
        const fire = (el) => ['input', 'change', 'keyup', 'blur'].forEach(t => el.dispatchEvent(new Event(t, { bubbles: true })));
        const sleep = (ms) => new Promise(r => setTimeout(r, ms));
        const unlockGallupCtrl = (el) => {
          if (!el) return;
          el.disabled = false;
          if (el.getAttribute('onclick') === 'return(false);') el.removeAttribute('onclick');
          if (el.parentElement && el.parentElement.getAttribute('onclick') === 'return(false);') {
            el.parentElement.removeAttribute('onclick');
          }
          if (el.parentElement && el.parentElement.style?.pointerEvents === 'none') {
            el.parentElement.style.pointerEvents = '';
          }
        };
        const checkGallupBox = (cb) => {
          if (!cb || cb.disabled) return;
          const td = cb.closest('td');
          if (td && td.getAttribute('onclick') && td.getAttribute('onclick') !== 'return(false);') {
            if (!cb.checked) td.click();
          } else {
            cb.click();
          }
          if (!cb.checked) {
            cb.checked = true;
            const oc = cb.getAttribute('onclick') || '';
            const mReset = oc.match(/resetExclusive_[A-Za-z0-9_]+/);
            if (mReset && typeof window[mReset[0]] === 'function') window[mReset[0]]();
          }
          fire(cb);
        };

        // 17개 광역시·도 정확 매칭 (충북/충남, 경북/경남, 경기 광주시/광주광역시, 강원특별자치도/강원도 혼동 원천 차단)
        const getOptionLabel = (el) => {
          if (!el) return '';
          if (el.tagName === 'OPTION') return String(el.text || '').replace(/\s+/g, '');
          return String(el.closest('label,li,td')?.innerText || '').replace(/\s+/g, '');
        };
        const matchKoreanSidoOption = (items, targetSido) => {
          const t = String(targetSido || '경기도').replace(/\s+/g, '');
          let rx = /경기/;
          if (/^서울/.test(t)) rx = /^서울/;
          else if (/^경기/.test(t)) rx = /^경기/;
          else if (/^인천/.test(t)) rx = /^인천/;
          else if (/^강원/.test(t)) rx = /^강원/;
          else if (/^충북|^충청북/.test(t)) rx = /^충북|^충청북/;
          else if (/^충남|^충청남/.test(t)) rx = /^충남|^충청남/;
          else if (/^전북|^전라북/.test(t)) rx = /^전북|^전라북/;
          else if (/^전남|^전라남/.test(t)) rx = /^전남|^전라남/;
          else if (/^경북|^경상북/.test(t)) rx = /^경북|^경상북/;
          else if (/^경남|^경상남/.test(t)) rx = /^경남|^경상남/;
          else if (/^부산/.test(t)) rx = /^부산/;
          else if (/^대구/.test(t)) rx = /^대구/;
          else if (/^광주광역|^광주$/.test(t)) rx = /^광주광역|^광주$/;
          else if (/^대전/.test(t)) rx = /^대전/;
          else if (/^울산/.test(t)) rx = /^울산/;
          else if (/^세종/.test(t)) rx = /^세종/;
          else if (/^제주/.test(t)) rx = /^제주/;
          return items.find(el => rx.test(getOptionLabel(el))) || items[0] || null;
        };
        // 시·군·구 정밀 매칭 (고양시덕양구 등 행정구 통합 표기 1순위 -> 화성시/광주시/서초구 기본 시군구 2순위 -> 어간 폴백)
        const matchKoreanSigunguOption = (items, targetFull, targetBase) => {
          const fullClean = String(targetFull || targetBase || '').replace(/\s+/g, '');
          const baseClean = String(targetBase || targetFull || '').replace(/\s+/g, '');
          const coreToken = baseClean.replace(/특별시|광역시|특별자치시|특별자치도/g, '').replace(/(시|군|구)$/, '');
          return (fullClean && items.find(el => getOptionLabel(el) === fullClean))
            || (baseClean && items.find(el => getOptionLabel(el) === baseClean))
            || (fullClean && items.find(el => getOptionLabel(el).includes(fullClean)))
            || (baseClean && items.find(el => getOptionLabel(el).includes(baseClean)))
            || (coreToken && items.find(el => getOptionLabel(el).includes(coreToken)))
            || items[0]
            || null;
        };

        const bodyText = document.body.innerText || '';

        // [A] 내국인 근로자 전용 특수 문항 (농장주 설문 입력값 및 근무 농장 소재지 farmSido / farmSigungu 100% 정합 매칭!)
        if (isWorkerSurvey || rsid === '3111898935') {
          // Q14: 월평균 근로일수 / 1일 평균 근로시간 / 휴게시간 (농장주 문A7~A9의 8시간/일 기준 일치, 비정상 기입력값 자동 보정)
          if (document.getElementById('QST$Q122$_Q122_1_1')) {
            const c1 = document.getElementById('QST$Q122$_Q122_1_1');
            const c2 = document.getElementById('QST$Q122$_Q122_1_2');
            const c3 = document.getElementById('QST$Q122$_Q122_1_3');
            const defaultDays = workerTypeCode === '1' ? '22' : (workerTypeCode === '2' ? '18' : '10');
            const curD = Number(c1?.value?.trim() || 0);
            const minDays = workerTypeCode === '1' ? 18 : (workerTypeCode === '2' ? 12 : 4);
            if (c1 && (!preserveExistingInputs || !c1.value.trim() || curD < minDays || curD > 28)) { c1.value = defaultDays; fire(c1); }
            const curH = Number(c2?.value?.trim() || 0);
            if (c2 && (!preserveExistingInputs || !c2.value.trim() || curH < 4 || curH > 12)) { c2.value = '8'; fire(c2); }
            const curBrk = Number(c3?.value?.trim() || 0);
            if (c3 && (!preserveExistingInputs || !c3.value.trim() || curBrk < 0.5 || curBrk > 3)) { c3.value = '1'; fire(c3); }
            return;
          }
          // Q14-1: 농번기 / 농한기 하루 평균 근로시간 (Q57_1_1 농번기 8~9시간, Q57_2_1 농한기 6~7시간)
          if (document.getElementById('QST$Q57$_Q57_1_1') && document.getElementById('QST$Q57$_Q57_2_1')) {
            const b1 = document.getElementById('QST$Q57$_Q57_1_1');
            const b2 = document.getElementById('QST$Q57$_Q57_2_1');
            const ex1 = Boolean(document.getElementById('QST$Q57$_Q57_1_9998')?.checked || document.getElementById('QST$Q57$_Q57_1_9999')?.checked);
            const ex2 = Boolean(document.getElementById('QST$Q57$_Q57_2_9998')?.checked || document.getElementById('QST$Q57$_Q57_2_9999')?.checked);
            if (b1 && !ex1 && (!preserveExistingInputs || !b1.value.trim())) {
              if (typeof window.resetExclusive_Q57_1 === 'function') window.resetExclusive_Q57_1();
              b1.value = workerTypeCode === '1' ? '9' : '8';
              fire(b1);
            }
            if (b2 && !ex2 && (!preserveExistingInputs || !b2.value.trim())) {
              if (typeof window.resetExclusive_Q57_2 === 'function') window.resetExclusive_Q57_2();
              b2.value = workerTypeCode === '1' ? '7' : '6';
              fire(b2);
            }
            return;
          }
          // 조사후기록 (Q133_1 시작일시, Q133_2 종료일시)
          if (document.getElementById('QST$Q133$_Q133_1')) {
            const s1 = document.getElementById('QST$Q133$_Q133_1');
            const s2 = document.getElementById('QST$Q133$_Q133_2');
            if (s1) { s1.readOnly = false; s1.value = workerStartDt; fire(s1); }
            if (s2) { s2.readOnly = false; s2.value = workerEndDt; fire(s2); }
            return;
          }
          // Q1: 현재 고용형태 (내부 문항명 Q9! 1:상용근로자, 2:임시근로자, 3:일용근로자 — 농장주 문A6/문B6와 100% 일치!)
          if (/고용형태는\s*무엇입니까/.test(bodyText) && (document.querySelector('input[name="Q9"]') || document.querySelector('input[name="Q1"]'))) {
            const targetQ1 = ['1', '2', '3'].includes(String(workerTypeCode)) ? String(workerTypeCode) : '3';
            const qName = document.querySelector('input[name="Q9"]') ? 'Q9' : 'Q1';
            const r = document.querySelector(`input[name="${qName}"][value="${targetQ1}"]:not(:disabled)`)
              || document.querySelector(`input[name="${qName}"]:not(:disabled)`);
            if (r) { r.click(); r.checked = true; fire(r); }
            return;
          }
          // Q2: 근무 농장/축사 시도 (농장 소재지 farmSido 매칭)
          if (/어느\s*지역\s*에\s*있습니까/.test(bodyText)) {
            const radios = Array.from(document.querySelectorAll('input[type="radio"]:not(:disabled)'));
            const r = matchKoreanSidoOption(radios, farmSido);
            if (r) { r.click(); r.checked = true; fire(r); return; }
          }
          // Q3: 근무 농장/축사 시군구 (농장 소재지 farmSigunguFull -> farmSigungu 매칭)
          if (/시군\s*은\s*어디입니까|시·군·구는\s*어디/.test(bodyText)) {
            const radios = Array.from(document.querySelectorAll('input[type="radio"]:not(:disabled)'));
            if (radios.length > 0) {
              const r = matchKoreanSigunguOption(radios, farmSigunguFull, farmSigungu);
              if (r) { r.click(); r.checked = true; fire(r); return; }
            }
            const sel = document.querySelector('select:not(:disabled)');
            if (sel) {
              const validOpts = Array.from(sel.options).filter(o => o.value);
              const opt = matchKoreanSigunguOption(validOpts, farmSigunguFull, farmSigungu);
              if (opt) { sel.value = opt.value; fire(sel); return; }
            }
          }
          // Q4: 성별 (내부 문항명 Q3: 1 남자, 2 여자 — 시트 근로자성별 정합)
          if (/귀하의\s*성별\s*은\s*무엇입니까/.test(bodyText)) {
            const r = document.querySelector(`input[type="radio"][value="${genderCode}"]:not(:disabled)`);
            if (r) { r.click(); r.checked = true; fire(r); return; }
          }
          // Q5: 연령대 (내부 문항명 Q4: 4=50~59세, 5=60~69세, 6=70세 이상 — 시트 근로자나이 정합)
          if (/귀하의\s*연령대\s*는\s*어떻게/.test(bodyText)) {
            const age = Math.max(20, 2026 - (Number(birthYear) || 1970));
            const decPrefix = age >= 70 ? '70' : (age >= 60 ? '60' : (age >= 50 ? '50' : (age >= 40 ? '40' : (age >= 30 ? '30' : '20'))));
            const rList = Array.from(document.querySelectorAll('input[type="radio"]:not(:disabled)'));
            const r = rList.find(x => (x.closest('td,li,label')?.innerText || '').includes(decPrefix)) || rList[Math.min(3, rList.length - 1)];
            if (r) { r.click(); r.checked = true; fire(r); return; }
          }
          // Q7: 고용주 유형 (내부 문항명 Q6: 1=개인 농가, 2=농업법인 — 경영체 유형과 100% 정합!)
          if (/누구에게\s*고용\s*되어\s*일하고/.test(bodyText) && document.querySelector('input[name="Q6"]')) {
            const targetEmpOwner = entityType === '농업법인' ? '2' : '1';
            const r = document.querySelector(`input[name="Q6"][value="${targetEmpOwner}"]:not(:disabled)`);
            if (r) { r.click(); r.checked = true; fire(r); return; }
          }
          // Q8: 한국 농업 분야 종사 기간 (Q10_1 년, Q10_2 개월)
          if (document.getElementById('QST$Q10$_Q10_1') && document.getElementById('QST$Q10$_Q10_2')) {
            const yEl = document.getElementById('QST$Q10$_Q10_1');
            const mEl = document.getElementById('QST$Q10$_Q10_2');
            if (yEl && (!preserveExistingInputs || !yEl.value.trim())) {
              yEl.value = String(3 + (seedNum % 9));
              fire(yEl);
            }
            if (mEl && (!preserveExistingInputs || !mEl.value.trim())) {
              mEl.value = String((seedNum % 6) * 2);
              fire(mEl);
            }
            return;
          }
          // Q10: 임금 지급 형태 (상용=1 월급제, 임시/일용=2 일급제)
          if (/임금\s*지급\s*형태\s*는\s*무엇입니까/.test(bodyText)) {
            const wageKeyword = workerTypeCode === '1' ? '월급' : '일급';
            const rList = Array.from(document.querySelectorAll('input[type="radio"]:not(:disabled)'));
            const r = rList.find(x => (x.closest('td,li,label')?.innerText || '').includes(wageKeyword)) || rList[0];
            if (r) { r.click(); r.checked = true; fire(r); return; }
          }
          // Q11: 실제 받는 평균 임금 (Q47_2, 원 단위: 상용 월급제=240만원 내외 / 임시·일용 일급제=13만원 내외 — 농장주 임금과 정합!)
          if (document.getElementById('QST$Q47$_Q47_2')) {
            const wEl = document.getElementById('QST$Q47$_Q47_2');
            const pageScripts = Array.from(document.scripts).map(s => s.textContent || '').join('\n');
            const rngMatch = pageScripts.match(/(\d+)에서\s*(\d+)\s*사이/);
            const lo = rngMatch ? Number(rngMatch[1]) : 0;
            const hi = rngMatch ? Number(rngMatch[2]) : 99999999;
            let targetWage = workerTypeCode === '1' ? 2400000 : 130000;
            if (lo >= 1000000 && targetWage < lo) targetWage = 2400000;
            if (hi <= 500000 && targetWage > hi) targetWage = 130000;
            targetWage = Math.min(hi, Math.max(lo || 10000, targetWage));
            if (wEl && (!preserveExistingInputs || !wEl.value.trim() || Number(wEl.value.replace(/,/g, '')) < lo || Number(wEl.value.replace(/,/g, '')) > hi)) {
              wEl.value = String(targetWage);
              fire(wEl);
            }
            return;
          }
          // Q23(건강문제 경험 Q29) & Q32(폭언·폭력·임금체불 등 부당대우 경험 Q76): 배타적 '없음(_9999)' 선택으로 농장 오신고 방지!
          for (const exclId of ['Q29_9999', 'Q76_9999']) {
            const exclRadio = document.getElementById(exclId);
            if (exclRadio && !exclRadio.disabled) {
              const qPrefix = exclId.split('_')[0];
              const anyChecked = Array.from(document.querySelectorAll(`input[id^="${qPrefix}_"]`)).some(el => el.checked);
              if (!preserveExistingInputs || !anyChecked) {
                exclRadio.click();
                exclRadio.checked = true;
                if (typeof window[`excludeCheckBox_${qPrefix}`] === 'function') {
                  window[`excludeCheckBox_${qPrefix}`](exclRadio);
                }
                fire(exclRadio);
              }
              return;
            }
          }
          // Q34: 현재 일하는 농장에서 주로 담당하는 품목 (내부 문항명 Q14: 1벼 2식량 3채소 4과수 5화훼 6특용 7축산 — 농장주 품목과 100% 일치!)
          if (/주로\s*담당\s*하는\s*품목/.test(bodyText) && document.querySelector('input[name="Q14"]')) {
            const cNum = parseInt(itemSpec.code, 10) || 104;
            let targetCropGroup = '2';
            if (itemSpec.isLivestock || cNum >= 900) targetCropGroup = '7';
            else if (cNum === 100) targetCropGroup = '1';
            else if ((cNum >= 101 && cNum <= 199) || cNum === 801) targetCropGroup = '2';
            else if ((cNum >= 200 && cNum <= 399) || [806, 808, 809].includes(cNum)) targetCropGroup = '3';
            else if (cNum >= 500 && cNum <= 599) targetCropGroup = '4';
            else if (cNum >= 700 && cNum <= 799) targetCropGroup = '5';
            else if ((cNum >= 400 && cNum <= 499) || (cNum >= 600 && cNum <= 699)) targetCropGroup = '6';
            const r = document.querySelector(`input[name="Q14"][value="${targetCropGroup}"]:not(:disabled)`);
            if (r) { r.click(); r.checked = true; fire(r); return; }
          }
          // Q34-1: 주로 담당하는 품목의 생산 환경 (내부 문항명 Q52: 1 노지 재배, 2 시설 재배 — 농장주 노지/시설과 100% 일치!)
          if (/어떤\s*환경\s*에서\s*생산되고/.test(bodyText) && document.querySelector('input[name="Q52"]')) {
            const targetEnv = itemSpec.isFacility ? '2' : '1';
            const r = document.querySelector(`input[name="Q52"][value="${targetEnv}"]:not(:disabled)`);
            if (r) { r.click(); r.checked = true; fire(r); return; }
          }
          // Q38(농업 외 다른 일 Q94=1 없음) & Q39/Q40(앞으로도 농업·현재 사업장 계속 근무 의향 Q96=1, Q91=1 예)
          for (const posName of ['Q94', 'Q96', 'Q91']) {
            if (document.querySelector(`input[name="${posName}"]`)) {
              const r = document.querySelector(`input[name="${posName}"][value="1"]:not(:disabled)`);
              if (r && (!preserveExistingInputs || !document.querySelector(`input[name="${posName}"]:checked`))) {
                r.click(); r.checked = true; fire(r);
              }
              return;
            }
          }
        }

        // [A-2] 경영체 문1(거주지 ARA 시도) · 문1-1(거주지 gugun 시군구): 오기입 시에도 시트 거주지 주소 기준으로 100% 정합 보정
        if (!isWorkerSurvey && document.querySelector('input[name="ARA"]')) {
          const araList = Array.from(document.querySelectorAll('input[name="ARA"]:not(:disabled)'));
          const rAra = matchKoreanSidoOption(araList, sido);
          if (rAra && !rAra.checked) {
            rAra.click(); rAra.checked = true; fire(rAra);
          }
          return;
        }
        if (!isWorkerSurvey && document.querySelector('input[name="gugun"]')) {
          const gugunList = Array.from(document.querySelectorAll('input[name="gugun"]:not(:disabled)'));
          const rGu = matchKoreanSigunguOption(gugunList, resSigunguFull, sigungu);
          if (rGu) {
            if (!rGu.checked) {
              rGu.click(); rGu.checked = true; fire(rGu);
            }
            try {
              window.sessionStorage.setItem('__agri_selected_gugun', getOptionLabel(rGu));
            } catch (_) {}
          }
          return;
        }

        // [A-3] Section B 타 지역 농장 소재지 (시·도 및 시·군·구 질문 자동 감지 -> farmSido / farmSigunguFull / farmSigungu 선택!)
        if (!isWorkerSurvey && metaPid !== '5' && metaPid !== '6') {
          let handledSecBLoc = false;
          const activeRadios = Array.from(document.querySelectorAll('input[type="radio"]:not(:disabled)'))
            .filter(r => (r.offsetParent !== null || r.closest('td,li')?.offsetParent !== null) && !/_999[6789]$/.test(r.name || ''));
          if (activeRadios.length >= 10) {
            const joinedLabels = activeRadios.map(getOptionLabel).join('|');
            if (/강원/.test(joinedLabels) && /경기/.test(joinedLabels) && /충청|충북|충남/.test(joinedLabels) && /경상|경북|경남/.test(joinedLabels)) {
              const rFarmSido = matchKoreanSidoOption(activeRadios, farmSido);
              if (rFarmSido && !rFarmSido.checked) {
                rFarmSido.click(); rFarmSido.checked = true; fire(rFarmSido);
                await sleep(50);
              }
              handledSecBLoc = true;
            }
          }
          if (!handledSecBLoc && activeRadios.length >= 2 && /소재지|시\(군·구\)|시·군·구|타\s*지역|위치한|시군은/.test(bodyText)) {
            const guCount = activeRadios.filter(r => /[시군구]$/.test(getOptionLabel(r))).length;
            if (guCount >= Math.max(2, Math.floor(activeRadios.length * 0.6))) {
              const rFarmGu = matchKoreanSigunguOption(activeRadios, farmSigunguFull, farmSigungu);
              if (rFarmGu && !rFarmGu.checked) {
                rFarmGu.click(); rFarmGu.checked = true; fire(rFarmGu);
              }
              return;
            }
          }
          const activeSelects = Array.from(document.querySelectorAll('select:not(:disabled)'))
            .filter(s => s.offsetParent !== null && !s.name?.startsWith('surveyorMemo'));
          for (const activeSelect of activeSelects) {
            if (activeSelect.options.length >= 4 && /소재지|시\(군·구\)|시·군·구|타\s*지역|위치한/.test(bodyText)) {
              const validOpts = Array.from(activeSelect.options).filter(o => o.value);
              const joinedOpts = validOpts.map(getOptionLabel).join('|');
              if (/강원/.test(joinedOpts) && /경기/.test(joinedOpts) && /충청|충북|충남/.test(joinedOpts)) {
                const optSido = matchKoreanSidoOption(validOpts, farmSido);
                if (optSido) { activeSelect.value = optSido.value; fire(activeSelect); await sleep(50); handledSecBLoc = true; continue; }
              }
              const guOpts = validOpts.filter(o => /[시군구]$/.test(getOptionLabel(o)));
              if (guOpts.length >= Math.max(2, Math.floor(validOpts.length * 0.6))) {
                const optGu = matchKoreanSigunguOption(validOpts, farmSigunguFull, farmSigungu);
                if (optGu) { activeSelect.value = optGu.value; handledSecBLoc = true; fire(activeSelect); }
              }
            }
          }
          if (handledSecBLoc) return;
        }

        // [B] 경영체 Page 4 숨김 BASE 폴백 · 동의(Z0=1) · 거주지 vs 농장 주소 기반 문1-2A(Q109)·문1-2B(Q112) 정합 응답
        //  - 관내 농장(거주지 시군구 === 농장 시군구): 문1-2A = 1(있다), 문1-2B = 2(없다)
        //  - 관외 농장(거주지 시군구 !== 농장 시군구): 문1-2A = 2(없다), 문1-2B = 1(있다, 1개) -> Section B 진입!
        if (!isWorkerSurvey) {
          let effectiveSameDistrict = isSameDistrictFarm;
          try {
            const selGu = window.sessionStorage.getItem('__agri_selected_gugun') || '';
            if (selGu) {
              effectiveSameDistrict = (farmSido === sido && (farmSigunguFull === selGu || farmSigungu.replace(/\s+/g, '') === selGu));
            }
          } catch (_) {}

          if (document.querySelector('input[name="BASE"]')) {
            const targetBaseVal = entityType === '농업법인'
              ? (hasEmployed ? '3' : '4')
              : (hasEmployed ? '1' : '2');
            const baseHidden = document.getElementById('QST$BASE$_BASE');
            const allBaseRadios = Array.from(document.querySelectorAll('input[name="BASE"]'));
            const rBase = document.querySelector(`input[name="BASE"][value="${targetBaseVal}"]`);
            if (rBase && (!rBase.checked || (baseHidden && baseHidden.value !== targetBaseVal))) {
              allBaseRadios.forEach(rb => { rb.checked = (rb === rBase); });
              if (baseHidden) baseHidden.value = targetBaseVal;
              fire(rBase);
            }
          }
          const z0 = document.querySelector('input[name="Z0"][value="1"]');
          if (z0 && !z0.disabled) {
            if (!document.querySelector('input[name="Z0"]:checked')) {
              z0.click(); z0.checked = true; fire(z0);
            }
            return;
          }
          if (document.querySelector('input[name="Q109"]')) {
            const targetQ109 = effectiveSameDistrict ? '1' : '2';
            const r109 = document.querySelector(`input[name="Q109"][value="${targetQ109}"]:not(:disabled)`);
            if (r109 && !r109.checked) {
              r109.click(); r109.checked = true; fire(r109);
            }
            return;
          }
          if (document.querySelector('input[name="Q112"]')) {
            const targetQ112 = effectiveSameDistrict ? '2' : '1';
            const r112 = document.querySelector(`input[name="Q112"][value="${targetQ112}"]:not(:disabled)`);
            const txt112 = document.getElementById('QST$Q112$_Q112_1_TXT') || document.querySelector('input[name$="Q112_1_TXT"]');
            if (r112 && !r112.checked) {
              r112.click(); r112.checked = true; fire(r112);
            }
            if (txt112) {
              if (targetQ112 === '1') {
                txt112.disabled = false;
                txt112.readOnly = false;
                if (!txt112.value.trim() || Number(txt112.value) < 1) {
                  txt112.value = '1';
                }
                fire(txt112);
              } else if (txt112.value.trim() !== '') {
                txt112.value = '';
                fire(txt112);
              }
            }
            return;
          }
        }

        // [C] 문1-3 경영체 유형 (Q3 단독 페이지)
        if (document.querySelector('input[name="Q3"]') && !document.querySelector('input[name="Q4"]')) {
          if (!document.querySelector('input[name="Q3"]:checked')) {
            const targetQ3 = entityType === '농업법인' ? '2' : '1';
            const r3 = document.querySelector(`input[name="Q3"][value="${targetQ3}"]`) || document.querySelector('input[name="Q3"]:not(:disabled)');
            if (r3) { r3.click(); r3.checked = true; fire(r3); }
          }
          return;
        }

        // [D] Page 10: 농가(성별·출생연도·영농경력·귀농여부) vs 농업법인(법인유형·설립연도·상근출자자수)
        if (!isWorkerSurvey && (document.querySelector('[name="QST$Q4B$_Q4B_1"]') || document.querySelector('input[name="Q4"]'))) {
          const isCorpPage = bodyText.includes('법인 유형') || bodyText.includes('설립 연도');
          if (isCorpPage) {
            const corpCode = /영농조합/.test(respName) ? '1' : '2';
            if (!preserveExistingInputs || !document.querySelector('input[name="Q4"]:checked')) {
              const r4 = document.querySelector(`input[name="Q4"][value="${corpCode}"]`) || document.querySelector('input[name="Q4"]:not(:disabled)');
              if (r4) { r4.click(); r4.checked = true; fire(r4); }
            }
            const b = document.querySelector('[name="QST$Q4B$_Q4B_1"]');
            if (b && !b.disabled && (!preserveExistingInputs || !b.value.trim() || Number(b.value) < 1960)) {
              const estYear = String(Math.max(1995, Math.min(2023, 2026 - Math.min(25, Number(careerYears) || 10))));
              b.value = estYear; fire(b);
            }
            const c = document.querySelector('[name="QST$Q51$_Q51_1"]');
            if (c && !c.disabled && (!preserveExistingInputs || !c.value.trim())) {
              c.value = '2'; fire(c);
            }
          } else {
            if (!preserveExistingInputs || !document.querySelector('input[name="Q4"]:checked')) {
              const r4 = document.querySelector(`input[name="Q4"][value="${genderCode}"]`) || document.querySelector('input[name="Q4"]:not(:disabled)');
              if (r4) { r4.click(); r4.checked = true; fire(r4); }
            }
            const b = document.querySelector('[name="QST$Q4B$_Q4B_1"]');
            if (b && !b.disabled && (!preserveExistingInputs || !b.value.trim())) {
              b.value = birthYear; fire(b);
            }
            const c = document.querySelector('[name="QST$Q51$_Q51_1"]');
            if (c && !c.disabled && (!preserveExistingInputs || !c.value.trim())) {
              const maxCareer = Math.max(1, (2026 - Number(birthYear || 1960)) - 18);
              c.value = String(Math.min(maxCareer, Math.max(1, Number(careerYears) || 25)));
              fire(c);
            }
            if (!preserveExistingInputs || !document.querySelector('input[name="Q141"]:checked')) {
              const gw = document.querySelector('input[name="Q141"][value="2"]');
              if (gw && !gw.disabled) { gw.click(); gw.checked = true; fire(gw); }
            }
          }
          return;
        }

        // [E] 문A2 / 문B2 농축산물 생산현황 (Section A Q6A 및 Section B 타 지역 농장 생산현황 공통 구조 매칭)
        const isProdStatusPage = Boolean(
          document.getElementById('QST$Q6A$_Q6A_1_1')
          || document.querySelector('textarea[placeholder*="코드 입력 후 검색된 보기"]')
          || (/생산한\s*농축산물\s*생산현황/.test(bodyText) && document.querySelector('tr[id^="MatrixTr_"][id$="_6"]'))
        );
        if (isProdStatusPage) {
          const triggerRowUpdateHelpers = (rIdx, fullLabel) => {
            if (rIdx >= 6 && typeof window.setSelectOptions === 'function') {
              try { window.setSelectOptions(rIdx); } catch (e) { console.warn('setSelectOptions warn:', e); }
            }
            if (typeof window.updateEtcFieldState === 'function') {
              try { window.updateEtcFieldState(String(rIdx), fullLabel); } catch (e) { console.warn('updateEtcFieldState warn:', e); }
            }
            if (typeof window.updateQ6C_Q6D_Row === 'function') {
              try { window.updateQ6C_Q6D_Row(rIdx); } catch (e) { console.warn('updateQ6C_Q6D_Row warn:', e); }
            }
            for (const fnKey of Object.keys(window)) {
              if (/^update[A-Za-z0-9_]*Row$/.test(fnKey) && fnKey !== 'updateQ6C_Q6D_Row' && typeof window[fnKey] === 'function') {
                try { window[fnKey](rIdx); } catch (e) { console.warn(fnKey, e); }
              }
            }
          };

          if (itemSpec.isLivestock) {
            const row6 = document.querySelector('tr[id^="MatrixTr_"][id$="_6"]');
            const tAreas6 = row6 ? Array.from(row6.querySelectorAll('textarea')) : [];
            const a6 = document.getElementById('QST$Q6A$_Q6A_6_1') || tAreas6[0];
            const a6Etc = document.getElementById('QST$Q6A$_Q6A_6_2') || tAreas6[1];
            const code6 = document.getElementById('QST$CODE$_CODE_6') || document.querySelector('input[id*="CODE"][id$="_6"]');
            const telInps6 = row6 ? Array.from(row6.querySelectorAll('input[type="tel"]')) : [];
            const b6 = document.getElementById('QST$Q6B$_Q6B_6_1') || telInps6[0];
            const hiddenUnit6 = document.getElementById('QST$Q6B$_Q6B_6_2') || telInps6[1];
            const e6 = document.getElementById('QST$Q6E$_Q6E_6_1') || telInps6[telInps6.length - 1];
            const curCode6 = code6?.value?.trim() || '';

            if (!curCode6 && a6) {
              const jq = window.jQ || window.jQuery;
              let selectedOk = false;
              if (jq && typeof jq(a6).autocomplete === 'function') {
                try {
                  const inst = jq(a6).autocomplete('instance');
                  if (inst && inst.options && typeof inst.options.select === 'function') {
                    a6.value = itemSpec.fullLabel;
                    inst.options.select.call(a6, jq.Event('autocompleteselect'), {
                      item: { label: itemSpec.fullLabel, value: itemSpec.fullLabel }
                    });
                    jq(a6).trigger('change').trigger('blur');
                    fire(a6);
                    await sleep(120);
                    selectedOk = Boolean(code6?.value?.trim());
                  }
                } catch (_) {
                  selectedOk = false;
                }
              }
              if (!selectedOk) {
                a6.value = itemSpec.fullLabel;
                fire(a6);
                if (code6) { code6.value = itemSpec.code; fire(code6); }
                triggerRowUpdateHelpers(6, itemSpec.fullLabel);
                await sleep(120);
              }
            }
            if (itemSpec.etcText && a6Etc) {
              a6Etc.disabled = false;
              a6Etc.readOnly = false;
              if (!a6Etc.value.trim()) { a6Etc.value = itemSpec.etcText; fire(a6Etc); }
            }
            if (b6 && !b6.value.trim()) {
              const rawScale = parseInt(areaPyeong, 10) || 45;
              const scaleVal = ['901', '903', '910'].includes(itemSpec.code) && rawScale > 300
                ? String(Math.max(15, Math.round(rawScale / 15)))
                : (itemSpec.code === '912' && rawScale > 250 ? String(Math.max(40, Math.round(rawScale / 5))) : String(rawScale));
              b6.value = scaleVal;
              fire(b6);
            }
            const unitSel = document.getElementById('MatrixTd_Select_Q6B_6_2') || row6?.querySelector('select');
            if (unitSel) {
              if (typeof window.setSelectOptions === 'function' && unitSel.options.length <= 1) {
                try { window.setSelectOptions(6); } catch (e) { console.warn('setSelectOptions(6) warn:', e); }
              }
              if (unitSel.options.length <= 1) {
                const fallbackUnit = ['901', '902', '903', '904', '908', '910'].includes(itemSpec.code)
                  ? ['1', '두']
                  : (itemSpec.code === '912' ? ['5', '통'] : (itemSpec.code === '913' ? ['4', '마리'] : ['2', '수']));
                unitSel.insertAdjacentHTML('beforeend', `<option value="${fallbackUnit[0]}">${fallbackUnit[1]}</option>`);
              }
              if (!unitSel.value && unitSel.options.length > 1) {
                unitSel.value = unitSel.options[1].value;
                if (hiddenUnit6) hiddenUnit6.value = unitSel.value;
                if (window.jQ) window.jQ(unitSel).trigger('change');
                fire(unitSel);
              }
            }
            const visRadios6 = row6
              ? Array.from(row6.querySelectorAll('input[type="radio"]')).filter(r => r.style.display !== 'none')
              : Array.from(document.querySelectorAll('input[name="Q6D_6"]'));
            if (visRadios6.length > 0 && !visRadios6.some(r => r.checked)) {
              const d6 = visRadios6.find(r => r.value === '2') || visRadios6[0];
              if (d6) { unlockGallupCtrl(d6); d6.click(); d6.checked = true; fire(d6); }
            }
            if (e6 && !e6.value.trim()) {
              e6.value = incomeManwon || '3000';
              fire(e6);
            }
            const tableMajorCbs = Array.from((row6?.closest('table') || document).querySelectorAll('input[type="checkbox"]'));
            if (!tableMajorCbs.some(x => x.checked)) {
              const g6 = document.getElementById('Q6G_6_1') || row6?.querySelector('input[type="checkbox"]');
              if (g6) { unlockGallupCtrl(g6); checkGallupBox(g6); }
            }
            return;
          }

          // 일반 농작물 (Row 1)
          const row1 = document.querySelector('tr[id^="MatrixTr_"][id$="_1"]');
          const tAreas1 = row1 ? Array.from(row1.querySelectorAll('textarea')) : [];
          const a1 = document.getElementById('QST$Q6A$_Q6A_1_1') || tAreas1[0];
          const a1Etc = document.getElementById('QST$Q6A$_Q6A_1_2') || tAreas1[1];
          const code1 = document.getElementById('QST$CODE$_CODE_1') || document.querySelector('input[id*="CODE"][id$="_1"]');
          const visTels1 = row1
            ? Array.from(row1.querySelectorAll('input[type="tel"]')).filter(el => el.style.display !== 'none')
            : [];
          const b1 = document.getElementById('QST$Q6B$_Q6B_1_1') || visTels1[0];
          const e1 = document.getElementById('QST$Q6E$_Q6E_1_1') || visTels1[visTels1.length - 1];
          const curCode1 = code1?.value?.trim() || '';
          let effectiveFullLabel = itemSpec.fullLabel;
          let effectiveCode = itemSpec.code;
          let effectiveEtc = itemSpec.etcText;

          if (!curCode1 && a1) {
            const jq = window.jQ || window.jQuery;
            let selectedOk = false;
            if (jq && typeof jq(a1).autocomplete === 'function') {
              try {
                const inst = jq(a1).autocomplete('instance');
                if (inst && inst.options) {
                  if (Array.isArray(inst.options.source) && inst.options.source.length > 0) {
                    const srcLabels = inst.options.source.map(x => (typeof x === 'string' ? x : String(x?.value || x?.label || ''))).filter(Boolean);
                    if (!srcLabels.includes(effectiveFullLabel)) {
                      const cleanCrop = String(rawCropName || '').replace(/\(.*\)|기타|\s+/g, '').trim();
                      const envHint = itemSpec.isFacility ? '시설' : '노지';
                      const byExactCrop = cleanCrop && srcLabels.find(l => l.includes(envHint) && l.includes(`-${cleanCrop}(`))
                        || (cleanCrop && srcLabels.find(l => l.includes(`-${cleanCrop}(`)))
                        || srcLabels.find(l => l.endsWith(`(${effectiveCode})`));
                      if (byExactCrop) {
                        effectiveFullLabel = byExactCrop;
                        const cm = byExactCrop.match(/\((\d+)\)$/);
                        if (cm) effectiveCode = cm[1];
                      } else {
                        const catPrefix = effectiveFullLabel.split('-')[0] || '';
                        const etcCand = (catPrefix && srcLabels.find(l => l.startsWith(catPrefix) && l.includes('기타')))
                          || (itemSpec.isFacility ? srcLabels.find(l => l.includes('기타 시설')) : srcLabels.find(l => l.includes('기타 노지')));
                        if (etcCand) {
                          effectiveFullLabel = etcCand;
                          const cm = etcCand.match(/\((\d+)\)$/);
                          if (cm) effectiveCode = cm[1];
                          if (!effectiveEtc) effectiveEtc = cleanCrop || '기타작물';
                        }
                      }
                    }
                  }
                  if (typeof inst.options.select === 'function') {
                    a1.value = effectiveFullLabel;
                    inst.options.select.call(a1, jq.Event('autocompleteselect'), {
                      item: { label: effectiveFullLabel, value: effectiveFullLabel }
                    });
                    jq(a1).trigger('change').trigger('blur');
                    fire(a1);
                    await sleep(120);
                    selectedOk = Boolean(code1?.value?.trim());
                  }
                }
              } catch (_) {
                selectedOk = false;
              }
            }
            if (!selectedOk) {
              a1.value = effectiveFullLabel;
              fire(a1);
              if (code1) { code1.value = effectiveCode; fire(code1); }
              triggerRowUpdateHelpers(1, effectiveFullLabel);
              await sleep(120);
            }
          }

          if ((effectiveEtc || /기타/.test(effectiveFullLabel)) && a1Etc && !a1Etc.disabled) {
            a1Etc.readOnly = false;
            if (!a1Etc.value.trim()) {
              a1Etc.value = effectiveEtc || String(rawCropName || '').replace(/기타/g, '').trim() || '기타';
              fire(a1Etc);
            }
          }
          if (b1 && !b1.disabled && !b1.value.trim()) {
            b1.value = areaPyeong || '600';
            fire(b1);
          }
          if (e1 && !e1.disabled && !e1.value.trim()) {
            e1.value = incomeManwon || '2500';
            fire(e1);
          }

          // Row 1 라디오 3개 그룹 순서: [0] 재배방법(시설1/노지2), [1] 스마트농업(미적용2), [2] 포전매매(없음2)
          const row1RadioGroups = [];
          const seenRNames = new Set();
          for (const r of (row1 ? Array.from(row1.querySelectorAll('input[type="radio"]')) : [])) {
            if (r.style.display === 'none' || !r.name) continue;
            if (!seenRNames.has(r.name)) {
              seenRNames.add(r.name);
              row1RadioGroups.push(Array.from(row1.querySelectorAll(`input[type="radio"][name="${r.name}"]`)));
            }
          }
          const cVal = itemSpec.isFacility ? '1' : '2';
          const targetRowVals = [cVal, '2', '2'];
          row1RadioGroups.forEach((grp, idx) => {
            if (grp.some(r => r.checked)) return;
            const wanted = targetRowVals[idx] || '2';
            const rPick = grp.find(r => r.value === wanted) || grp[0];
            if (rPick && rPick.getAttribute('data-auto-checked') !== 'true') {
              unlockGallupCtrl(rPick);
              rPick.click();
              rPick.checked = true;
              fire(rPick);
            }
          });

          const tableMajorCbs = Array.from((row1?.closest('table') || document).querySelectorAll('input[type="checkbox"]'));
          if (!tableMajorCbs.some(x => x.checked)) {
            const g1 = document.getElementById('Q6G_1_1') || row1?.querySelector('input[type="checkbox"]');
            if (g1) { unlockGallupCtrl(g1); checkGallupBox(g1); }
          }
          return;
        }

        // [F] 문A3 / 문B3 농작업 수행·대행·기계화·고용·월별 시기 (1~11행, Section A & Section B 공통)
        const isWorkCalendarPage = Boolean(
          (document.querySelector('input[name="Q7_1"]') && document.querySelector('input[name="Q7C_1_1"]'))
          || (/농작업별\s*수행.*대행\s*여부/.test(bodyText) && document.querySelector('tr[id^="MatrixTr_"][id$="_10"]'))
        );
        if (isWorkCalendarPage) {
          // 숨김 HBS(근로자 고용여부 체크 BASE: 1=고용있는농가, 2=고용없는농가, 3=고용있는법인, 4=고용없는법인) 시트 정합 동기화
          const targetHbsVal = entityType === '농업법인'
            ? (hasEmployed ? '3' : '4')
            : (hasEmployed ? '1' : '2');
          const hbsRadios = Array.from(document.querySelectorAll('input[type="radio"][name$="HBS"]'));
          if (hbsRadios.length >= 4) {
            const targetHbs = hbsRadios.find(r => r.value === targetHbsVal);
            if (targetHbs && !targetHbs.checked) {
              hbsRadios.forEach(r => { r.checked = (r === targetHbs); });
              const hbsHidden = document.querySelector('input[type="hidden"][id*="HBS"]');
              if (hbsHidden) hbsHidden.value = targetHbsVal;
              targetHbs.click();
              targetHbs.checked = true;
              fire(targetHbs);
              if (typeof window.checkQ7 === 'function') { try { window.checkQ7(); } catch (_) {} }
            }
          }

          const activeRows = Object.keys(a3Schedule || {}).map(Number);
          let preferredHireRows = [10, 5, 4, 7, 6, 2, 1].filter(r => activeRows.includes(r)).slice(0, 2);
          if (hasEmployed && preferredHireRows.length === 0 && activeRows.length > 0) {
            preferredHireRows = [activeRows[activeRows.length - 1]];
          }

          for (let row = 1; row <= 11; row++) {
            const rowTr = document.getElementById(`MatrixTr_Q7_${row}`)
              || Array.from(document.querySelectorAll('tr[id^="MatrixTr_"]')).find(tr => new RegExp(`_${row}$`).test(tr.id));
            if (!rowTr || rowTr.style.display === 'none') continue;

            const nonExclRadios = Array.from(rowTr.querySelectorAll('input[type="radio"]'))
              .filter(r => r.name && !/_999[6789]$/.test(r.name));
            const rGroupNames = [];
            for (const r of nonExclRadios) {
              if (!rGroupNames.includes(r.name)) rGroupNames.push(r.name);
            }
            const gPerform = rGroupNames[0] ? Array.from(rowTr.querySelectorAll(`input[name="${rGroupNames[0]}"]`)) : [];
            const gAgency = rGroupNames[1] ? Array.from(rowTr.querySelectorAll(`input[name="${rGroupNames[1]}"]`)) : [];
            const gMachine = rGroupNames[2] ? Array.from(rowTr.querySelectorAll(`input[name="${rGroupNames[2]}"]`)) : [];

            const yRadio = gPerform.find(r => r.value === '1');
            const nRadio = gPerform.find(r => r.value === '2');
            const months = a3Schedule[row] || a3Schedule[String(row)];
            const isTargetHireRow = Boolean(hasEmployed && preferredHireRows.includes(row));

            if (months && months.length > 0 && yRadio && !yRadio.disabled) {
              if (!yRadio.checked) {
                if (yRadio.parentElement) yRadio.parentElement.click();
                yRadio.click();
                yRadio.checked = true;
                fire(yRadio);
                if (typeof window.setQuestionEnable === 'function') window.setQuestionEnable(row, true);
                await sleep(45);
              }
              const b1 = gAgency.find(r => r.value === '1');
              const b2 = gAgency.find(r => r.value === '2');
              // 고용 행이거나 아직 대행 여부가 미선택인 경우 반드시 '미대행(2)' 선택 (부모 td 클릭으로 checkQ7B 잠금 해제 보장!)
              if (b2 && !b2.disabled && (!gAgency.some(r => r.checked) || (isTargetHireRow && b1?.checked))) {
                if (b2.parentElement) b2.parentElement.click();
                b2.click();
                b2.checked = true;
                fire(b2);
                if (typeof window.checkQ7B === 'function') { try { window.checkQ7B(row); } catch (_) {} }
                await sleep(30);
              }
              const m1 = gMachine.find(r => r.value === '1');
              if (m1 && !m1.disabled && !gMachine.some(r => r.checked)) {
                m1.click(); m1.checked = true; fire(m1);
              }

              const rowCbs = Array.from(rowTr.querySelectorAll('input[type="checkbox"]'));
              const monthCbs = rowCbs.slice(-12);
              const hireCbs = rowCbs.slice(0, Math.max(0, rowCbs.length - 12));
              // 주의: <input type="hidden" id="QST$..._9998">가 앞에 있으므로 반드시 type="radio"만 선택해야 함!
              const rNone = rowTr.querySelector('input[type="radio"][name$="_9998"], input[type="radio"][id$="_9998"]');

              if (hasEmployed) {
                if (isTargetHireRow && hireCbs[0]) {
                  // 시트 '고용있음' 농가의 핵심 고용 작업(수확·제초 등): 기존에 '미고용(_9998)'이 잘못 선택되어 있어도 해제 후 '내국인 근로자 고용' 강제 체크!
                  unlockGallupCtrl(hireCbs[0]);
                  if (rNone && rNone.checked) {
                    rNone.checked = false;
                  }
                  if (!hireCbs[0].checked) {
                    checkGallupBox(hireCbs[0]);
                  }
                  if (rNone && rNone.checked) {
                    rNone.checked = false;
                  }
                } else if (!hireCbs.some(c => c.checked) && rNone) {
                  // 그 외 직접 수행 농작업(경운·파종·시비 등)은 '미고용(_9998)' 라디오 정확히 체크
                  unlockGallupCtrl(rNone);
                  if (!rNone.checked) {
                    if (rNone.parentElement && rNone.parentElement.getAttribute('onclick') !== 'return(false);') {
                      rNone.parentElement.click();
                    }
                    rNone.click();
                    rNone.checked = true;
                    const exclMatch = (rNone.getAttribute('onclick') || '').match(/excludeCheckBox_[A-Za-z0-9_]+/);
                    if (exclMatch && typeof window[exclMatch[0]] === 'function') {
                      try { window[exclMatch[0]](rNone); } catch (_) {}
                    }
                    fire(rNone);
                  }
                }
              } else {
                // 시트 '고용없음' 농가: 혹시 체크된 고용 체크박스가 있으면 모두 해제하고 활성화된 경우에만 미고용 선택
                hireCbs.forEach(cb => {
                  if (cb.checked) { cb.checked = false; fire(cb); }
                });
                if (rNone && !rNone.disabled && !rNone.checked) {
                  rNone.click();
                  rNone.checked = true;
                  fire(rNone);
                }
              }

              const anyMonthChecked = monthCbs.some(c => c.checked);
              if (!anyMonthChecked && monthCbs.length === 12) {
                for (const mo of months) {
                  const cm = monthCbs[mo - 1];
                  if (cm && !cm.disabled) checkGallupBox(cm);
                }
              }
            } else if (nRadio && !nRadio.disabled && nRadio.offsetParent !== null) {
              if (!gPerform.some(r => r.checked)) {
                if (nRadio.parentElement) nRadio.parentElement.click();
                nRadio.click();
                nRadio.checked = true;
                fire(nRadio);
              }
            }
          }
          return;
        }

        // [G] 문A4 / 문B4 자가노동력 (Section A Q9 및 Section B 접두사 자동 추출)
        const selfLaborAnchor = document.querySelector('[name="QST$Q9$_Q9_2_1"]')
          || document.querySelector('[name="QST$Q9$_Q9_3_1"]')
          || (/자가노동력의\s*월별\s*투입\s*인원/.test(bodyText)
            ? document.querySelector('input[name^="QST$"][name$="_2_1"], input[name^="QST$"][name$="_3_1"]')
            : null);
        if (selfLaborAnchor) {
          const pfxMatch = selfLaborAnchor.name.match(/^QST\$([^$]+)\$/);
          const qPfx = pfxMatch ? pfxMatch[1] : 'Q9';
          const corpRadio = document.getElementById('HQ9_2') || document.querySelector('input[type="radio"][id*="HQ9_2"], input[type="radio"][id$="_2"][name*="HQ"]');
          const isCorp = corpRadio ? Boolean(corpRadio.checked) : (entityType === '농업법인');
          const refMonthCb1 = Array.from(document.querySelectorAll('input[type="checkbox"][id$="_1_1"]'))
            .find(cb => document.getElementById(cb.id.replace(/_1_1$/, '_1_12')));
          const refMonthBase = refMonthCb1 ? refMonthCb1.id.replace(/_1_1$/, '') : '';

          for (let m = 1; m <= 12; m++) {
            const active = refMonthBase ? Boolean(document.getElementById(`${refMonthBase}_1_${m}`)?.checked) : true;
            if (isCorp) {
              const n3 = document.querySelector(`[name="QST$${qPfx}$_${qPfx}_3_${m}"]`);
              const d4 = document.querySelector(`[name="QST$${qPfx}$_${qPfx}_4_${m}"]`);
              if (n3 && !n3.readOnly && (!preserveExistingInputs || !n3.value.trim())) { n3.value = active ? '2' : '0'; fire(n3); }
              if (d4 && !d4.readOnly && (!preserveExistingInputs || !d4.value.trim())) { d4.value = active ? '22' : '0'; fire(d4); }
            } else {
              const d2 = document.querySelector(`[name="QST$${qPfx}$_${qPfx}_2_${m}"]`);
              const n5 = document.querySelector(`[name="QST$${qPfx}$_${qPfx}_5_${m}"]`);
              const d6 = document.querySelector(`[name="QST$${qPfx}$_${qPfx}_6_${m}"]`);
              if (d2 && !d2.readOnly && (!preserveExistingInputs || !d2.value.trim())) { d2.value = active ? '25' : '0'; fire(d2); }
              if (n5 && !n5.readOnly && (!preserveExistingInputs || !n5.value.trim())) { n5.value = active ? '1' : '0'; fire(n5); }
              if (d6 && !d6.readOnly && (!preserveExistingInputs || !d6.value.trim())) { d6.value = active ? '20' : '0'; fire(d6); }
            }
          }
          return;
        }

        // [H] 문A6 / 문B6 고용 근로자 유형 (상용 col 1 / 임시 col 3 / 일용 col 5)
        const isWorkerTypeMatrix = Boolean(
          (document.getElementById('AA6_1_1') && document.getElementById('AA6_1_5'))
          || (/고용한\s*근로자\s*유형을\s*응답/.test(bodyText) && document.querySelector('tr[id^="MatrixTr_"][id$="_1"]'))
        );
        if (isWorkerTypeMatrix) {
          const row1Tr = document.getElementById('MatrixTr_AA6_1') || document.querySelector('tr[id^="MatrixTr_"][id$="_1"]');
          const row1Cbs = row1Tr ? Array.from(row1Tr.querySelectorAll('input[type="checkbox"]')) : [];
          if (row1Cbs.length >= 6) {
            const anyChecked = row1Cbs.some(c => c.checked);
            if (!preserveExistingInputs || !anyChecked) {
              const targetIdx = workerTypeCode === '1' ? 0 : (workerTypeCode === '2' ? 2 : 4);
              row1Cbs.forEach((cb, idx) => {
                if (!cb || cb.disabled) return;
                if (idx === targetIdx && !cb.checked) checkGallupBox(cb);
                else if (idx !== targetIdx && cb.checked) {
                  cb.click();
                  if (cb.checked) cb.checked = false;
                  fire(cb);
                }
              });
            }
            return;
          }
        }

        // [I] 성별 근로시간·임금 매트릭스 (문A7-6~A9-6 / 문B7-6~B9-6: Section A & Section B 공통, 숨김 1행 _1_1 제외 후 성별 체크박스 정밀 선택!)
        if (
          typeof window.updateControlState === 'function'
          || typeof window.setEnable === 'function'
          || document.getElementById('Q150_2_1')
          || document.getElementById('Q148_2_1')
          || document.getElementById('Q149_2_1')
        ) {
          const isFemaleWorker = String(assignedWorkerGender || '남').startsWith('여');
          // 숨김 문항(Question_KW, Question_FW, Question_HQ7_6 등 display:none) 및 radioHide 처리된 1행(평균 근로시간 _1_1, style.display === 'none')을 원천 제외!
          const genderOnlyCbs = Array.from(document.querySelectorAll('input[type="checkbox"]:not(:disabled)'))
            .filter(cb => {
              if (!cb || cb.style.display === 'none' || cb.offsetParent === null) return false;
              const qWrap = cb.closest('.question');
              if (qWrap && (qWrap.style.display === 'none' || qWrap.offsetParent === null)) return false;
              if (/^(KW|FW|BKW|BFW|Q159|BQ159|HQ)_/i.test(cb.id || '')) return false;
              return /_[1-5]_1$/.test(cb.id || '');
            });

          // 일용근로자(문A9-6 Q150 / 문B9-6 Section B): 1행(_1_1 평균근로시간)이 radioHide로 숨겨져 있고 2행(_2_1)=내국인 남성, 3행(_3_1)=내국인 여성임!
          // 상용(문A7-6 Q11_1)·임시(문A8-6 Q145): 1행(_1_1)=내국인 남성, 2행(_2_1)=내국인 여성임!
          const isDaily5RowMatrix = Boolean(
            document.getElementById('Q150_2_1')
            || typeof window.updateControlState === 'function'
            || Array.from(document.querySelectorAll('input[type="checkbox"][id$="_1_1"]')).some(cb => cb.style.display === 'none' && document.getElementById(cb.id.replace(/_1_1$/, '_5_1')))
          );
          const wantedSuffix = isDaily5RowMatrix
            ? (isFemaleWorker ? /_3_1$/ : /_2_1$/)
            : (isFemaleWorker ? /_2_1$/ : /_1_1$/);

          if (genderOnlyCbs.length > 0 && !genderOnlyCbs.some(cb => cb.checked)) {
            const pickGenderCb = genderOnlyCbs.find(cb => wantedSuffix.test(cb.id)) || genderOnlyCbs[0];
            if (pickGenderCb) {
              checkGallupBox(pickGenderCb);
            }
          }
          if (typeof window.updateControlState === 'function') window.updateControlState();
          if (typeof window.setEnable === 'function') window.setEnable();
          await sleep(70);
          const editInps = Array.from(document.querySelectorAll('input[type="tel"]:not(:disabled):not([readonly]), input[type="text"]:not(:disabled):not([readonly]), input[type="number"]:not(:disabled):not([readonly])'))
            .filter(e => e.offsetParent !== null && !e.name.startsWith('surveyorMemo'));
          for (const inp of editInps) {
            if (preserveExistingInputs && inp.value.trim()) continue;
            const cellTxt = (inp.closest('td')?.innerText || '').replace(/\s+/g, ' ');
            if (/시간\s*\/\s*일|시간/.test(cellTxt)) inp.value = '8';
            else if (/만원\s*\/\s*일/.test(cellTxt)) inp.value = '13';
            else if (/만원\s*\/\s*월|만원/.test(cellTxt)) inp.value = '250';
            else inp.value = '13';
            fire(inp);
          }
          return;
        }

        // [J] 채용경로 등 100% 비율 합계 테이블 (문A7-1~A9-1 / 문B7-1~B9-1)
        if (/채용경로별\s*비율|비율을\s*응답|합계가\s*100/.test(bodyText)) {
          const editable = Array.from(document.querySelectorAll('input[type="tel"]:not(:disabled):not([readonly]), input[type="text"]:not(:disabled):not([readonly]), input[type="number"]:not(:disabled):not([readonly])'))
            .filter(e => e.offsetParent !== null && !e.name.startsWith('surveyorMemo') && !e.name.endsWith('_TXT'));
          if (editable.length >= 2) {
            const byCol = {};
            for (const inp of editable) {
              const m = inp.name.match(/_(\d+)_(\d+)$/);
              const colKey = m ? m[2] : '1';
              (byCol[colKey] = byCol[colKey] || []).push(inp);
            }
            for (const [, colList] of Object.entries(byCol)) {
              const curSum = colList.reduce((acc, el) => acc + (parseFloat(el.value) || 0), 0);
              if (preserveExistingInputs && curSum === 100) continue;
              colList.forEach((inp, idx) => {
                inp.value = idx === 0 ? '100' : '0';
                fire(inp);
                if (typeof inp.onkeyup === 'function') { try { inp.onkeyup(); } catch (_) {} }
              });
            }
            return;
          }
        }

        // [K] 월별 고용근로자 투입 인원·연인원 매트릭스 (Section A Q155~Q157 및 Section B 참조 체크박스 범용 추출)
        if (/월별\s*투입\s*인원|월별\s*연인원/.test(bodyText) || ['Q155', 'Q156', 'Q157'].some(q => document.getElementById(`${q}_1_1`))) {
          const refCb1 = Array.from(document.querySelectorAll('input[type="checkbox"][id$="_1_1"]'))
            .find(cb => document.getElementById(cb.id.replace(/_1_1$/, '_1_12')));
          const refPrefix = refCb1 ? refCb1.id.replace(/_1_1$/, '') : '';
          const activeMonths = [];
          if (refPrefix) {
            for (let m = 1; m <= 12; m++) {
              if (document.getElementById(`${refPrefix}_1_${m}`)?.checked) activeMonths.push(m);
            }
          }
          const targetMonths = activeMonths.length > 0
            ? activeMonths.slice(-2)
            : (workerTypeCode === '1' ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12] : [5, 6, 9, 10]);
          const textInps = Array.from(document.querySelectorAll('input[type="text"]:not(:disabled):not([readonly]), input[type="tel"]:not(:disabled):not([readonly]), input[type="number"]:not(:disabled):not([readonly])'))
            .filter(e => e.offsetParent !== null && !e.name.startsWith('surveyorMemo'));
          for (const inp of textInps) {
            if (preserveExistingInputs && inp.value.trim()) continue;
            const mMatch = inp.name.match(/_(\d+)_(\d+)$/);
            if (mMatch) {
              const rowIdx = Number(mMatch[1]);
              const moIdx = Number(mMatch[2]);
              const isHeadcountRow = (rowIdx % 2 === 1);
              if (rowIdx <= 2) {
                inp.value = targetMonths.includes(moIdx)
                  ? (isHeadcountRow ? '2' : (workerTypeCode === '3' ? '6' : '20'))
                  : '0';
              } else {
                inp.value = '0';
              }
              fire(inp);
            }
          }
          return;
        }

        // [L] 문A10 / 문B10 인력수급 차질 현황 (AA2_1~12 및 Section B 월별 부족 인원·차질 유무 공통)
        const isShortagePage = Boolean(
          document.querySelector('input[name="AA2_1"]')
          || (/부족\s*인원.*인력\s*수급\s*차질|인력수급\s*차질/.test(bodyText) && document.querySelector('tr[id^="MatrixTr_"][id$="_12"]'))
        );
        if (isShortagePage) {
          const shortMonths = shortageMode === '6to9' ? [6, 7, 8, 9] : [];
          const monthRows = Array.from(document.querySelectorAll('tr[id^="MatrixTr_"]'))
            .filter(tr => tr.querySelector('input[type="radio"][value="1"]') && tr.querySelector('input[type="radio"][value="2"]'));
          for (let m = 1; m <= 12; m++) {
            const mRow = monthRows.find(tr => new RegExp(`_${m}$`).test(tr.id));
            const r1 = document.querySelector(`input[name="AA2_${m}"][value="1"]`) || mRow?.querySelector('input[type="radio"][value="1"]');
            const r2 = document.querySelector(`input[name="AA2_${m}"][value="2"]`) || mRow?.querySelector('input[type="radio"][value="2"]');
            if (shortMonths.includes(m)) {
              if (r1 && !r1.disabled) { r1.click(); r1.checked = true; fire(r1); }
              const rowCells = mRow
                ? Array.from(mRow.querySelectorAll('input[type="tel"], input[type="text"], input[type="number"]'))
                : [1, 2, 3].map(k => document.querySelector(`[name="QST$AA1$_AA1_${m}_${k}"]`)).filter(Boolean);
              rowCells.forEach((cell, idx) => {
                if (cell && !cell.disabled && !cell.value.trim()) {
                  cell.value = idx === 2 ? '2' : '0';
                  fire(cell);
                }
              });
            } else if (r2 && !r2.disabled) {
              const rGroupChecked = r2.name ? Boolean(document.querySelector(`input[name="${r2.name}"]:checked`)) : r2.checked;
              if (!preserveExistingInputs || !rGroupChecked) {
                r2.click(); r2.checked = true; fire(r2);
              }
            }
          }
          return;
        }

        // [M] Page 155: 조사 후 기록 (TIME_1~5: 시트 방문일자·방문시각 정확 일치)
        if (document.querySelector('[name="QST$TIME$_TIME_1"]')) {
          const t1 = document.querySelector('[name="QST$TIME$_TIME_1"]');
          if (t1) { t1.readOnly = false; t1.value = visitDate; fire(t1); }
          const sets = [
            ['QST$TIME$_TIME_2', startHStr],
            ['QST$TIME$_TIME_3', startMStr],
            ['QST$TIME$_TIME_4', endHStr],
            ['QST$TIME$_TIME_5', endMStr]
          ];
          for (const [n, v] of sets) {
            const s = document.querySelector(`select[name="${n}"]`);
            if (s) {
              const opt = Array.from(s.options).find(o => o.value === v || o.text.trim() === v || Number(o.value) === Number(v)) || s.options[1];
              if (opt) { s.value = opt.value; fire(s); }
            }
          }
          return;
        }

        // [N] 답례품 성명(NAME_1) 및 응답자 성명·주소(Q46_1 / Q48_1)
        for (const nm of ['QST$NAME$_NAME_1', 'QST$Q46$_Q46_1']) {
          const el = document.querySelector(`[name="${nm}"]`);
          if (el && !el.disabled && !el.value.trim()) {
            el.value = respName;
            fire(el);
          }
        }
        const q48 = document.querySelector('[name="QST$Q48$_Q48_1"]');
        if (q48 && !q48.disabled) {
          q48.value = cleanAddr;
          fire(q48);
        }

        // [O] 갤럽 순위형(ranking_2 / setOrder_) 자동 클릭
        const rankInputs = Array.from(document.querySelectorAll('input.ranking_2, input[onclick*="setOrder_"]'))
          .filter(e => !e.disabled && e.offsetParent !== null);
        if (rankInputs.length > 0) {
          const byQ = {};
          rankInputs.forEach(inp => {
            const k = (inp.name.match(/^QST\$([^$]+)\$/) || [])[1] || 'default';
            (byQ[k] = byQ[k] || []).push(inp);
          });
          for (const [, list] of Object.entries(byQ)) {
            if (list.some(x => x.value.trim() !== '')) continue;
            const nonEtc = list.filter(x => !/999[789]/.test(x.name) && !/기타|없음|모름/.test(x.closest('label,li,td')?.innerText || ''));
            const pool = nonEtc.length >= 2 ? nonEtc : list;
            const firstIdx = seedNum % Math.min(3, pool.length);
            pool[firstIdx]?.click();
            if (pool.length > 1 && (pool[0]?.getAttribute('onclick') || '').includes(', 2)')) {
              const secondIdx = (firstIdx + 1) % pool.length;
              pool[secondIdx]?.click();
            }
          }
        }

        // [P] 범용 라디오 그룹 (비어 있는 그룹만 정합 선택 — 복수선택 배타보기 _999[6789] 제외!)
        const radios = Array.from(document.querySelectorAll('input[type="radio"]:not(:disabled)'))
          .filter(r => (r.offsetParent !== null || r.closest('td,li')?.offsetParent !== null) && !/_999[6789]$/.test(r.name || ''));
        const rGroups = {};
        radios.forEach(r => { (rGroups[r.name] = rGroups[r.name] || []).push(r); });
        let gIdx = 0;
        for (const [name, list] of Object.entries(rGroups)) {
          gIdx++;
          if (list.some(r => r.checked)) continue;
          const nonEtc = list.filter(r => !/^999[6789]$/.test(r.value) && !document.querySelector(`[name$="_${r.value}_TXT"]`) && !/기타/.test(r.closest('label,td,li')?.innerText || ''));
          const pool = nonEtc.length > 0 ? nonEtc : list;
          let pick = pool[0];
          if (name === 'P1') {
            pick = pool.find(r => r.value === '1') || pool[0];
          } else if (!isWorkerSurvey && ['Q101', 'Q14', 'Q139'].includes(name)) {
            pick = pool.find(r => r.value === '2') || pool[0];
          } else if (name === 'Q15' && (isWorkerSurvey || rsid === '3111898935')) {
            const wageCode = workerTypeCode === '1' ? '1' : '2';
            pick = pool.find(r => r.value === wageCode) || pool[0];
          } else if (pool.length === 2) {
            const labels = pool.map(r => (r.closest('label,td,li')?.innerText || '').trim());
            if (labels.some(l => /없다|없음|아니오|필요하지|미가입|미실시|미적용|구두|미제공|미지급|받지/.test(l))) {
              pick = pool.find((_, i) => /없다|없음|아니오|필요하지|미가입|미실시|미적용|구두|미제공|미지급|받지/.test(labels[i])) || pool[1];
            } else {
              pick = pool[(seedNum + gIdx) % pool.length];
            }
          } else if (pool.length === 3 && (isWorkerSurvey || rsid === '3111898935')) {
            const noOpt = pool.find(r => /없음|없다/.test(r.closest('label,td,li')?.innerText || ''));
            pick = noOpt || pool[1] || pool[0];
          } else if (pool.length >= 4) {
            const midPool = pool.slice(Math.max(0, Math.floor(pool.length / 2) - 1), Math.min(pool.length, Math.floor(pool.length / 2) + 2));
            pick = midPool[(seedNum + gIdx) % midPool.length] || pool[gIdx % pool.length];
          }
          pick.click();
          if (!pick.checked) { pick.checked = true; fire(pick); }
        }

        // [Q] 범용 체크박스 그룹 (배타 라디오 _999[6789]가 잘못 체크된 경우 해제 후 일반 보기 선택)
        for (const qDiv of document.querySelectorAll('.question[id^="Question_"]')) {
          if (qDiv.offsetParent === null || qDiv.style.display === 'none') continue;
          const cbs = Array.from(qDiv.querySelectorAll('input[type="checkbox"]:not(:disabled)'))
            .filter(c => c.offsetParent !== null || c.closest('td,li')?.offsetParent !== null);
          const exclRadios = Array.from(qDiv.querySelectorAll('input[type="radio"][name$="_9998"], input[type="radio"][name$="_9999"]'));
          if (cbs.length > 0 && exclRadios.filter(r => r.checked).length > 1) {
            exclRadios.forEach(r => { r.checked = false; });
          }
          if (cbs.length > 0 && !cbs.some(c => c.checked) && !exclRadios.some(r => r.checked)) {
            const safeCands = cbs.filter(c => !/^999[6789]$/.test(c.value) && !/기타|없음|모르겠음|해당사항/.test(c.closest('label,td,li')?.innerText || ''));
            const chosen = safeCands.length > 0 ? safeCands[seedNum % Math.min(3, safeCands.length)] : cbs[0];
            checkGallupBox(chosen);
          }
        }
        await sleep(50);

        // [R] 범용 드롭다운(Select)
        for (const sel of document.querySelectorAll('select:not(:disabled)')) {
          if (sel.offsetParent === null || sel.name?.startsWith('surveyorMemo')) continue;
          if (!sel.value || sel.selectedIndex <= 0) {
            if (sel.options.length > 1) { sel.value = sel.options[1].value; fire(sel); }
          }
        }

        // [S] 열 헤더 & 스크립트 범위 인식형 수치/텍스트 입력
        const pageScripts = Array.from(document.scripts).map(s => s.textContent || '').join('\n');
        const scriptRanges = [...pageScripts.matchAll(/(\d+)에서\s*(\d+)\s*사이/g)].map(m => [Number(m[1]), Number(m[2])]);
        const visInps = Array.from(document.querySelectorAll('input[type="text"]:not(:disabled):not([readonly]), input[type="tel"]:not(:disabled):not([readonly]), input[type="number"]:not(:disabled):not([readonly])'))
          .filter(inp => inp.offsetParent !== null && inp.name && !inp.name.startsWith('surveyorMemo') && !inp.name.endsWith('_TXT') && !inp.classList.contains('ranking_2'));
        for (let inpIdx = 0; inpIdx < visInps.length; inpIdx++) {
          const inp = visInps[inpIdx];
          const curVal = inp.value.trim();
          const td = inp.closest('td');
          const tbl = inp.closest('table');
          const thTxt = (td && tbl) ? (tbl.querySelectorAll('thead tr:first-child th')[td.cellIndex]?.innerText || '') : '';
          const cellTxt = ((td?.innerText || inp.closest('li,div')?.innerText || '') + ' ' + thTxt).replace(/\s+/g, ' ');
          const boundPair = scriptRanges[inpIdx] || (visInps.length === 1 ? scriptRanges[0] : null);
          const curNum = Number(curVal);
          const isOutOfScriptRange = boundPair && (curVal === '' || isNaN(curNum) || curNum < boundPair[0] || curNum > boundPair[1]);

          if (curVal !== '' && !isOutOfScriptRange && !(curNum > 1000 && /만원/.test(cellTxt))) continue;
          let val = '1';
          if (/휴게/.test(cellTxt)) val = '1';
          else if (/만원\s*\/\s*일/.test(cellTxt)) val = '13';
          else if (/만원\s*\/\s*월|만원/.test(cellTxt)) val = '230';
          else if (/시급|원\s*\/\s*시간/.test(cellTxt)) val = '12000';
          else if (/일급|일당|원\s*\/\s*일/.test(cellTxt)) val = '130000';
          else if (/월급|원\s*\/\s*월/.test(cellTxt)) val = '2600000';
          else if (/연봉/.test(cellTxt)) val = '31000000';
          else if (/원/.test(cellTxt)) val = '130000';
          else if (/종사\(근로\)\s*기간|개월/.test(cellTxt + ' ' + bodyText.slice(0, 140))) val = /개월|_2$/.test(inp.name + cellTxt) ? '0' : '5';
          else if (/근로시간|시간\s*\/\s*일|시간/.test(cellTxt)) val = '8';
          else if (/일수|근로일|일\s*\/\s*월/.test(cellTxt)) val = '15';
          else if (/연령|나이/.test(cellTxt)) val = '58';
          else if (/출생/.test(cellTxt)) val = '1968';
          else if (/비율|%/.test(cellTxt)) val = '100';
          else if (/명|인원/.test(cellTxt)) val = '2';

          if (boundPair) {
            const [lo, hi] = boundPair;
            const vNum = Number(val);
            if (isNaN(vNum) || vNum < lo || vNum > hi) {
              if (lo >= 1000000) val = String(Math.min(hi, Math.max(lo, 2600000)));
              else if (lo >= 10000) val = String(Math.min(hi, Math.max(lo, 130000)));
              else if (lo >= 5000) val = String(Math.min(hi, Math.max(lo, 12000)));
              else if (lo >= 1900) val = String(Math.min(hi, Math.max(lo, Number(birthYear) || 1968)));
              else val = String(Math.min(hi, Math.max(lo, 5)));
            }
          }
          inp.value = val;
          fire(inp);
        }
      }, {
        metaPid: meta.pid,
        rsid,
        isWorkerSurvey,
        respName,
        sido,
        sigungu,
        resSigunguFull,
        rawCropName: String(slotData.cropName || ''),
        farmSido,
        farmSigungu,
        farmSigunguFull,
        isSameDistrictFarm,
        entityType,
        genderCode,
        assignedWorkerGender,
        birthYear,
        careerYears,
        areaPyeong,
        incomeManwon,
        cleanAddr,
        visitDate,
        startHStr,
        startMStr,
        endHStr,
        endMStr,
        workerStartDt,
        workerEndDt,
        hasEmployed,
        workerTypeCode,
        itemSpec,
        a3Schedule,
        shortageMode,
        preserveExistingInputs,
        seedNum
      });

      // 다음 페이지 이동
      await page.evaluate(() => {
        const btn = document.getElementById('nextBtnLi') || document.getElementById('nextBtn');
        if (btn) btn.click();
        else if (typeof window.moveNext === 'function') window.moveNext();
      });
      await page.waitForTimeout(340);

      const afterKey = await waitForStablePage(page);
      const afterPid = (afterKey.split('|')[1] || '');
      if (afterPid && afterPid === meta.pid) {
        const clickAlerts = await page.evaluate(() => {
          const a = [...(window.__alerts || [])];
          window.__alerts = [];
          return a;
        });
        if (clickAlerts.some(a => /동일하게|유사하게|다시 한 번 확인/.test(a))) {
          await page.evaluate(() => {
            const btn = document.getElementById('nextBtnLi') || document.getElementById('nextBtn');
            if (btn) btn.click();
          });
          await page.waitForTimeout(360);
        }
        const retryKey = await waitForStablePage(page);
        const retryPid = (retryKey.split('|')[1] || '');
        if (retryPid === meta.pid) {
          if (clickAlerts.length) unexpectedAlerts.push(...clickAlerts);
          throw new Error(`[${listId}] Page ${meta.pid} (${meta.title}) 진행 막힘: ${clickAlerts.join(' | ') || '원인 미상'}`);
        }
      }
    }

    throw new Error(`[${listId}] 최대 페이지 탐색 한도(185단계)를 초과했습니다.`);
  } finally {
    await browser.close();
  }
}

/**
 * 5개 조사원 계정(안재은 40878 / 김미경 47837 / 이설이 2283 / 손순천 47736 / 한상희 25621)의 포털(agriwork.gallup.co.kr/survey/main.asp) 실시간 완료/진행 상태 전수 동기화
 */
export async function syncGallupAgriworkStatuses({ quotaDatabase = [] } = {}) {
  const browser = await launchChromium({ headless: true });
  const portalMap = new Map(); // listId -> { visitResult, ownerState, workerState }

  try {
    for (const acc of Object.values(AGRIWORK_ACCOUNTS)) {
      const syncLat = acc.surveyorId === '47736'
        ? 37.5436
        : (acc.surveyorId === '25621'
          ? 37.2636
          : (acc.surveyorId === '2283' ? 37.4813 : (acc.surveyorId === '47837' ? 37.9082 : 37.8264)));
      const syncLng = acc.surveyorId === '47736'
        ? 127.0442
        : (acc.surveyorId === '25621'
          ? 127.0286
          : (acc.surveyorId === '2283' ? 126.9976 : (acc.surveyorId === '47837' ? 127.0568 : 126.9822)));
      const context = await browser.newContext({
        locale: 'ko-KR',
        permissions: ['geolocation'],
        geolocation: { latitude: syncLat, longitude: syncLng, accuracy: 15 }
      });
      await context.grantPermissions(['geolocation'], { origin: 'https://agriwork.gallup.co.kr' });
      await context.addInitScript(() => {
        window.alert = () => {};
        window.confirm = () => true;
      });
      const page = await context.newPage();
      try {
        const tryLogin = async (candId) => {
          await page.goto(AGRIWORK_DEFAULT_PORTAL_URL, { waitUntil: 'domcontentloaded', timeout: 30000 });
          await page.fill('input[name="login_id"]', String(candId));
          await page.fill('input[name="password"]', String(acc.surveyorPw));
          await Promise.all([
            page.waitForNavigation({ waitUntil: 'domcontentloaded', timeout: 30000 }),
            page.evaluate(() => window.fnSubmit())
          ]);
          if (!page.url().toLowerCase().includes('main.asp')) {
            await page.goto('https://agriwork.gallup.co.kr/survey/main.asp', { waitUntil: 'domcontentloaded', timeout: 30000 });
          }
          return await page.evaluate(() => document.querySelectorAll('tr[onclick*="fnSubmit2"]').length > 0 || (document.body?.innerHTML || '').includes('fnLogout'));
        };
        let ok = await tryLogin(acc.surveyorId);
        if (!ok && String(acc.surveyorId).length === 4) {
          await tryLogin(String(acc.surveyorId).padStart(5, '0'));
        }
        const rows = await page.evaluate(() => {
          return Array.from(document.querySelectorAll('tr[onclick*="fnSubmit2"]')).map(tr => {
            const tds = Array.from(tr.querySelectorAll('td')).map(td => td.innerText.replace(/\s+/g, ' ').trim());
            return {
              listId: tds[0] || '',
              visitResult: tds[12] || '',
              ownerState: tds[13] || '',
              workerState: tds[14] || ''
            };
          }).filter(r => r.listId);
        });
        for (const r of rows) {
          portalMap.set(r.listId, r);
        }
      } catch (accErr) {
        console.warn(`[Agriwork Portal Sync] 계정 ${acc.surveyorId}(${acc.surveyorName}) 조회 경고: ${accErr.message}`);
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }

  let updatedCount = 0;
  let ownerCompletedCount = 0;
  let workerCompletedCount = 0;

  for (const item of quotaDatabase) {
    const listId = String(item.listId || String(item.uid || item.id || '').replace(/_W$/, '')).trim();
    const isWorker = item.surveySubType === 'worker' || String(item.rsid) === '3111898935' || String(item.uid || '').endsWith('_W');
    const p = portalMap.get(listId);
    if (!p) continue;

    const liveState = isWorker ? p.workerState : p.ownerState;
    if (liveState === '완료') {
      if (isWorker) workerCompletedCount++;
      else ownerCompletedCount++;
      if (item.quotaStatus !== 'completed' || item.status !== '완료') {
        item.quotaStatus = 'completed';
        item.status = '완료';
        item.progress = '100%';
        item.surveyCompleted = '완료';
        updatedCount++;
      }
    } else if (liveState === '진행중') {
      if (item.quotaStatus === 'completed') {
        item.quotaStatus = 'ready';
        item.status = '진행중';
        item.progress = item.progress === '100%' ? '진행중' : (item.progress || '진행중');
        updatedCount++;
      } else if (item.quotaStatus !== 'pilot_done' && item.status !== '진행중') {
        item.status = '대기(진행중)';
        updatedCount++;
      }
    }
  }

  return {
    success: true,
    portalRowCount: portalMap.size,
    updatedCount,
    ownerCompletedCount,
    workerCompletedCount,
    quotaDatabase
  };
}
