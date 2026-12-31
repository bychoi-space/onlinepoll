/**
 * [KMAC 2027년 한국산업의브랜드파워(K-BPI) 조사 - 5911000005645]
 * 로컬 JSON/Excel(.xlsx) 영속화, 신상·배경변인(학력·직업·가구소득·결혼·가족·자녀·조사구·조사동) 정합 보강
 * 및 구글 스프레드시트(2번 탭: 5911000005645) 양방향 자동 동기화 모듈
 */
import * as XLSX from 'xlsx';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { writeGoogleSheetData } from './google-sheet-writer.js';
import { writeJsonAtomicSync } from './atomic-file.js';
import { resolveAgeGroupLabel } from './respondent-pool.js';
import { KBPI_230_CODEBOOK } from '../config/kbpi-230-codebook.js';
import {
  getCuratedAwarenessList,
  isValidKbpiPurchasedBrandLabel,
  resolveDefaultKbpiPurchasedBrand
} from '../config/kbpi-brand-popularity.js';
import {
  getKbpiCategoryTargetYesRate,
  describeKbpiUsageRateTier,
  describeKbpiCategoryDemographicRule,
  applyRealisticUsageRatesAcrossQuotaDb
} from '../config/kbpi-category-usage-rates.js';

const __kbpiSyncDir = path.dirname(fileURLToPath(import.meta.url));
const KBPI_ROUND1_PHONES_PATH = path.resolve(__kbpiSyncDir, '..', 'config', 'kbpi-round1-completed-phones.json');
export const KBPI_ROUND1_COMPLETED_PHONES = fs.existsSync(KBPI_ROUND1_PHONES_PATH)
  ? JSON.parse(fs.readFileSync(KBPI_ROUND1_PHONES_PATH, 'utf-8'))
  : {};

export const KBPI_DEFAULT_SHEET_ID = '16XEpH7ru9A3eBpEHQqYm3cd3sMUWNBxqD-1tXoCR8Hg';
export const KBPI_DEFAULT_SHEET_URL =
  `https://docs.google.com/spreadsheets/d/${KBPI_DEFAULT_SHEET_ID}/edit`;
export const KBPI_BOOSTER_SHEET_ID = '1d7VMUQmDi0a0bTjJE0r4h0laWgJsfaFztcpx5drJ_TQ';
export const KBPI_BOOSTER_SHEET_URL =
  `https://docs.google.com/spreadsheets/d/${KBPI_BOOSTER_SHEET_ID}/edit`;

export function resolveKbpiCampaignSheetId(campaign = null) {
  const direct = String(campaign?.googleSheetId || '').trim();
  if (direct) return direct;
  const urlMatch = String(campaign?.googleSheetUrl || '').match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (urlMatch && urlMatch[1]) return urlMatch[1];
  return KBPI_DEFAULT_SHEET_ID;
}

export const KBPI_DEFAULT_TAB_NAME = '5911000005645';
export const KBPI_USAGE_RATE_TAB_NAME = '비중설정';
export const KBPI_DEFAULT_LOGIN_ID = '5911000005645';
export const KBPI_KNOWN_ACCOUNT_TABS = [
  KBPI_DEFAULT_TAB_NAME,
  '6802000011999',
  '6801000002586',
  '6703000004357',
  '6509000006982',
  '5904000000069',
  '6211000006994',
  '6701000000235',
  '6810000003425',
  '6202000002855'
];
export const KBPI_QUOTA_JSON_FILENAME = 'quota_kmac_kbpi_5911000005645.json';
export const KBPI_QUOTA_XLSX_FILENAME = 'quota_kmac_kbpi_5911000005645.xlsx';

export const KBPI_GPS_BASES = {
  seoul: { lat: 37.654192, lng: 127.056794, label: '서울 노원구청' },
  seoulGuro: { lat: 37.495403, lng: 126.887369, label: '서울 구로구청' },
  seoulSongpa: { lat: 37.514544, lng: 127.105918, label: '서울 송파구청' },
  seoulGangseo: { lat: 37.550966, lng: 126.849532, label: '서울 강서구청' },
  seoulYangcheon: { lat: 37.516987, lng: 126.866543, label: '서울 양천구청' },
  seoulGwangjin: { lat: 37.538484, lng: 127.082293, label: '서울 광진구청' },
  seoulEunpyeong: { lat: 37.602700, lng: 126.929117, label: '서울 은평구청' },
  seoulSeodaemun: { lat: 37.579217, lng: 126.936666, label: '서울 서대문구청' },
  seoulGangdong: { lat: 37.530125, lng: 127.123762, label: '서울 강동구청' },
  seoulGangnam: { lat: 37.517236, lng: 127.047325, label: '서울 강남구청' },
  seoulGwanak: { lat: 37.478406, lng: 126.951613, label: '서울 관악구청' },
  seoulSeocho: { lat: 37.483712, lng: 127.032411, label: '서울 서초구청' },
  seoulSeongdong: { lat: 37.563341, lng: 127.037102, label: '서울 성동구청' },
  seoulDongjak: { lat: 37.512402, lng: 126.939252, label: '서울 동작구청' },
  seoulMapo: { lat: 37.566324, lng: 126.901491, label: '서울 마포구청' },
  seoulYeongdeungpo: { lat: 37.526371, lng: 126.896228, label: '서울 영등포구청' },
  seoulDongdaemun: { lat: 37.574368, lng: 127.039590, label: '서울 동대문구청' },
  seoulSeongbuk: { lat: 37.589400, lng: 127.016749, label: '서울 성북구청' },
  seoulJungnang: { lat: 37.606560, lng: 127.092724, label: '서울 중랑구청' },
  seoulGangbuk: { lat: 37.639610, lng: 127.025657, label: '서울 강북구청' },
  seoulDobong: { lat: 37.668773, lng: 127.047071, label: '서울 도봉구청' },
  seoulJongno: { lat: 37.573025, lng: 126.978988, label: '서울 종로구청' },
  seoulJung: { lat: 37.564098, lng: 126.997940, label: '서울 중구청' },
  seoulYongsan: { lat: 37.532600, lng: 126.990500, label: '서울 용산구청' },
  seoulGeumcheon: { lat: 37.456872, lng: 126.895412, label: '서울 금천구청' },
  incheon: { lat: 37.456256, lng: 126.705206, label: '인천광역시청' },
  incheonBupyeong: { lat: 37.507052, lng: 126.721852, label: '인천 부평구청' },
  incheonSeogu: { lat: 37.545472, lng: 126.675972, label: '인천 서구청' },
  incheonYeonsu: { lat: 37.409444, lng: 126.678333, label: '인천 연수구청' }
};

// Survey 230 M_CHECK 공식 행정동 목록
export const KBPI_SEOUL_NOWON_DONGS = [
  '월계1동', '월계2동', '월계3동', '공릉1동', '공릉2동',
  '하계1동', '하계2동', '중계본동', '중계1동', '중계4동',
  '중계2·3동', '상계1동', '상계2동', '상계3·4동', '상계5동',
  '상계6·7동', '상계8동', '상계9동', '상계10동'
];

export const KBPI_SEOUL_GURO_DONGS = [
  '신도림동', '구로1동', '구로2동', '구로3동', '구로4동', '구로5동',
  '가리봉동', '고척1동', '고척2동', '개봉1동', '개봉2동', '개봉3동',
  '오류1동', '오류2동', '수궁동', '항동'
];

export const KBPI_SEOUL_SONGPA_DONGS = [
  '풍납1동', '풍납2동', '거여1동', '거여2동', '마천1동', '마천2동',
  '방이1동', '방이2동', '오륜동', '오금동', '송파1동', '송파2동',
  '석촌동', '삼전동', '가락본동', '가락1동', '가락2동',
  '문정1동', '문정2동', '장지동', '위례동',
  '잠실본동', '잠실2동', '잠실3동', '잠실4동', '잠실6동', '잠실7동'
];

export const KBPI_SEOUL_GANGSEO_DONGS = [
  '염창동', '등촌1동', '등촌2동', '등촌3동',
  '화곡1동', '화곡2동', '화곡3동', '화곡4동', '화곡본동', '화곡6동', '화곡8동',
  '가양1동', '가양2동', '가양3동', '발산1동', '우장산동', '공항동',
  '방화1동', '방화2동', '방화3동'
];

export const KBPI_SEOUL_YANGCHEON_DONGS = [
  '목1동', '목2동', '목3동', '목4동', '목5동',
  '신월1동', '신월2동', '신월3동', '신월4동', '신월5동', '신월6동', '신월7동',
  '신정1동', '신정2동', '신정3동', '신정4동', '신정6동', '신정7동'
];

export const KBPI_SEOUL_GWANGJIN_DONGS = [
  '화양동', '군자동', '중곡1동', '중곡2동', '중곡3동', '중곡4동',
  '능동', '광장동', '자양1동', '자양2동', '자양3동', '자양4동',
  '구의1동', '구의2동', '구의3동'
];

export const KBPI_SEOUL_GWANGJIN_4DONGS = ['자양1동', '구의1동', '중곡1동', '화양동'];

export const KBPI_SEOUL_EUNPYEONG_DONGS = [
  '녹번동', '불광1동', '불광2동', '갈현1동', '갈현2동',
  '구산동', '대조동', '응암1동', '응암2동', '응암3동',
  '역촌동', '신사1동', '신사2동', '증산동', '수색동', '진관동'
];

export const KBPI_SEOUL_EUNPYEONG_4DONGS = ['녹번동', '응암1동', '불광1동', '역촌동'];

export const KBPI_SEOUL_SEODAEMUN_DONGS = [
  '충현동', '천연동', '북아현동', '신촌동', '연희동',
  '홍제1동', '홍제2동', '홍제3동', '홍은1동', '홍은2동',
  '남가좌1동', '남가좌2동', '북가좌1동', '북가좌2동'
];

export const KBPI_SEOUL_SEODAEMUN_4DONGS = ['연희동', '홍제1동', '홍은1동', '북가좌1동'];

export const KBPI_SEOUL_GANGDONG_DONGS = [
  '강일동', '상일1동', '상일2동', '명일1동', '명일2동',
  '고덕1동', '고덕2동', '암사1동', '암사2동', '암사3동',
  '천호1동', '천호2동', '천호3동', '성내1동', '성내2동', '성내3동',
  '길동', '둔촌1동', '둔촌2동'
];

export const KBPI_INCHEON_NAMDONG_DONGS = [
  '구월1동', '구월2동', '구월3동', '구월4동',
  '간석1동', '간석2동', '간석3동', '간석4동',
  '만수1동', '만수2동', '만수3동', '만수4동', '만수5동', '만수6동',
  '장수서창동', '서창2동', '남촌도림동', '논현1동', '논현2동', '논현고잔동'
];

export const KBPI_INCHEON_NAMDONG_4DONGS = ['구월1동', '간석1동', '만수1동', '논현1동'];

export const KBPI_INCHEON_BUPYEONG_DONGS = [
  '부평1동', '부평2동', '부평3동', '부평4동', '부평5동', '부평6동',
  '산곡1동', '산곡2동', '산곡3동', '산곡4동', '청천1동', '청천2동',
  '갈산1동', '갈산2동', '삼산1동', '삼산2동',
  '부개1동', '부개2동', '부개3동', '일신동', '십정1동', '십정2동'
];

export const KBPI_INCHEON_SEOGU_DONGS = [
  '검암경서동', '연희동', '청라1동', '청라2동', '청라3동',
  '가정1동', '가정2동', '가정3동', '석남1동', '석남2동', '석남3동',
  '신현원창동', '가좌1동', '가좌2동', '가좌3동', '가좌4동',
  '검단동', '불로대곡동', '원당동', '당하동', '오류왕길동', '마전동', '아라동'
];

export const KBPI_INCHEON_SEOGU_4DONGS = ['청라1동', '가정1동', '석남1동', '가좌1동'];

export const KBPI_INCHEON_YEONSU_DONGS = [
  '옥련1동', '옥련2동', '선학동', '연수1동', '연수2동', '연수3동',
  '청학동', '동춘1동', '동춘2동', '동춘3동',
  '송도1동', '송도2동', '송도3동', '송도4동', '송도5동'
];

export const KBPI_INCHEON_YEONSU_2DONGS = ['송도1동', '연수1동'];

export const KBPI_DISTRICT_PROFILES = {
  '노원구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoul, dongs: KBPI_SEOUL_NOWON_DONGS },
  '구로구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulGuro, dongs: KBPI_SEOUL_GURO_DONGS },
  '송파구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulSongpa, dongs: KBPI_SEOUL_SONGPA_DONGS },
  '강서구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulGangseo, dongs: KBPI_SEOUL_GANGSEO_DONGS },
  '양천구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulYangcheon, dongs: KBPI_SEOUL_YANGCHEON_DONGS },
  '광진구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulGwangjin, dongs: KBPI_SEOUL_GWANGJIN_DONGS },
  '은평구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulEunpyeong, dongs: KBPI_SEOUL_EUNPYEONG_DONGS },
  '서대문구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulSeodaemun, dongs: KBPI_SEOUL_SEODAEMUN_DONGS },
  '강동구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulGangdong, dongs: KBPI_SEOUL_GANGDONG_DONGS },
  '강남구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulGangnam, dongs: ['역삼1동', '삼성1동', '대치1동', '논현1동'] },
  '관악구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulGwanak, dongs: ['봉천동', '신림동', '낙성대동', '청룡동'] },
  '서초구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulSeocho, dongs: ['서초1동', '반포1동', '방배1동', '양재1동'] },
  '성동구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulSeongdong, dongs: ['왕십리도선동', '행당1동', '성수1가1동', '금호1가동'] },
  '동작구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulDongjak, dongs: ['노량진1동', '상도1동', '흑석동', '사당1동'] },
  '마포구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulMapo, dongs: ['공덕동', '서교동', '망원1동', '성산1동'] },
  '영등포구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulYeongdeungpo, dongs: ['영등포본동', '여의동', '당산1동', '문래동'] },
  '동대문구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulDongdaemun, dongs: ['용신동', '제기동', '전농1동', '장안1동'] },
  '성북구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulSeongbuk, dongs: ['성북동', '돈암1동', '안암동', '길음1동'] },
  '중랑구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulJungnang, dongs: ['면목본동', '상봉1동', '중화1동', '묵1동'] },
  '강북구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulGangbuk, dongs: ['미아동', '번1동', '수유1동', '우이동'] },
  '도봉구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulDobong, dongs: ['쌍문1동', '방학1동', '창1동', '도봉1동'] },
  '종로구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulJongno, dongs: ['청운효자동', '종로1·2·3·4가동', '혜화동', '창신1동'] },
  '중구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulJung, dongs: ['소공동', '명동', '필동', '신당동'] },
  '용산구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulYongsan, dongs: ['후암동', '청파동', '원효로1동', '한남동'] },
  '금천구': { city: '서울', gpsBase: KBPI_GPS_BASES.seoulGeumcheon, dongs: ['가산동', '독산1동', '시흥1동', '독산2동'] },
  '남동구': { city: '인천', gpsBase: KBPI_GPS_BASES.incheon, dongs: KBPI_INCHEON_NAMDONG_DONGS },
  '부평구': { city: '인천', gpsBase: KBPI_GPS_BASES.incheonBupyeong, dongs: KBPI_INCHEON_BUPYEONG_DONGS },
  '서구': { city: '인천', gpsBase: KBPI_GPS_BASES.incheonSeogu, dongs: KBPI_INCHEON_SEOGU_DONGS },
  '연수구': { city: '인천', gpsBase: KBPI_GPS_BASES.incheonYeonsu, dongs: KBPI_INCHEON_YEONSU_DONGS }
};

export const KBPI_SHORTHAND_DONG_MAP = {
  '구로동': ['구로1동', '구로2동', '구로3동', '구로4동', '구로5동'],
  '화곡동': ['화곡1동', '화곡2동', '화곡3동', '화곡4동', '화곡본동', '화곡6동', '화곡8동'],
  '목동': ['목1동', '목2동', '목3동', '목4동', '목5동'],
  '자양동': ['자양1동', '자양2동', '자양3동', '자양4동'],
  '구의동': ['구의1동', '구의2동', '구의3동'],
  '중곡동': ['중곡1동', '중곡2동', '중곡3동', '중곡4동'],
  '응암동': ['응암1동', '응암2동', '응암3동'],
  '불광동': ['불광1동', '불광2동'],
  '갈현동': ['갈현1동', '갈현2동'],
  '홍제동': ['홍제1동', '홍제2동', '홍제3동'],
  '홍은동': ['홍은1동', '홍은2동'],
  '남가좌동': ['남가좌1동', '남가좌2동'],
  '북가좌동': ['북가좌1동', '북가좌2동'],
  '청라동': ['청라1동', '청라2동', '청라3동'],
  '가정동': ['가정1동', '가정2동', '가정3동'],
  '석남동': ['석남1동', '석남2동', '석남3동'],
  '가좌동': ['가좌1동', '가좌2동', '가좌3동', '가좌4동'],
  '송도동': ['송도1동', '송도2동', '송도3동', '송도4동', '송도5동'],
  '연수동': ['연수1동', '연수2동', '연수3동'],
  '옥련동': ['옥련1동', '옥련2동'],
  '동춘동': ['동춘1동', '동춘2동', '동춘3동'],
  '부평동': ['부평1동', '부평2동', '부평3동', '부평4동', '부평5동', '부평6동'],
  '부개동': ['부개1동', '부개2동', '부개3동'],
  '간석동': ['간석1동', '간석2동', '간석3동', '간석4동']
};

export const KBPI_SEOUL_ACCOUNT_PROFILES = {
  '5911000005645': {
    district: '노원구',
    incheonDistrict: '남동구',
    allowedSeoulDistricts: ['노원구'],
    allowedIncheonDistricts: ['남동구'],
    shortOffice: '노원구청',
    gpsLabel: '서울 노원구청',
    sheetGpsNote: 'gps 서울 노원구청',
    incheonGpsNote: 'gps 인천 인천구청',
    lat: 37.654192,
    lng: 127.056794,
    dongs: KBPI_SEOUL_NOWON_DONGS
  },
  '6802000011999': {
    district: '구로구',
    incheonDistrict: '남동구',
    allowedSeoulDistricts: ['구로구'],
    allowedIncheonDistricts: ['남동구'],
    shortOffice: '구로구청',
    gpsLabel: '서울 구로구청',
    sheetGpsNote: 'gps 서울 구로구청',
    incheonGpsNote: 'gps 인천 인천구청',
    lat: 37.495403,
    lng: 126.887369,
    dongs: KBPI_SEOUL_GURO_DONGS
  },
  '6801000002586': {
    district: '송파구',
    incheonDistrict: '남동구',
    allowedSeoulDistricts: ['송파구'],
    allowedIncheonDistricts: ['남동구'],
    shortOffice: '송파구청',
    gpsLabel: '서울 송파구청',
    sheetGpsNote: 'gps 서울 송파구청',
    incheonGpsNote: 'gps 인천 인천구청',
    lat: 37.514544,
    lng: 127.105918,
    dongs: KBPI_SEOUL_SONGPA_DONGS
  },
  '6703000004357': {
    surveyorLabel: '권정애',
    district: '구로구',
    incheonDistrict: '남동구',
    allowedSeoulDistricts: ['구로구', '강서구', '양천구'],
    allowedIncheonDistricts: ['부평구', '남동구'],
    shortOffice: '구로·강서·양천구청',
    gpsLabel: '서울 구로구청',
    sheetGpsNote: 'gps 서울 구로·강서·양천구청',
    incheonGpsNote: 'gps 인천 부평구청·인천시청',
    lat: 37.495403,
    lng: 126.887369,
    dongs: KBPI_SEOUL_GURO_DONGS
  },
  '6509000006982': {
    surveyorLabel: '이계숙',
    district: '광진구',
    incheonDistrict: '서구',
    allowedSeoulDistricts: ['광진구'],
    allowedIncheonDistricts: ['서구'],
    preferredSeoulDongs: KBPI_SEOUL_GWANGJIN_4DONGS,
    preferredIncheonDongs: KBPI_INCHEON_SEOGU_4DONGS,
    shortOffice: '광진구청',
    gpsLabel: '서울 광진구청',
    sheetGpsNote: 'gps 서울 광진구청',
    incheonGpsNote: 'gps 인천 서구청',
    lat: 37.538484,
    lng: 127.082293,
    dongs: KBPI_SEOUL_GWANGJIN_4DONGS
  },
  '5904000000069': {
    surveyorLabel: '김영옥',
    district: '은평구',
    incheonDistrict: '남동구',
    allowedSeoulDistricts: ['은평구'],
    allowedIncheonDistricts: ['남동구'],
    preferredSeoulDongs: KBPI_SEOUL_EUNPYEONG_4DONGS,
    preferredIncheonDongs: KBPI_INCHEON_NAMDONG_4DONGS,
    shortOffice: '은평구청',
    gpsLabel: '서울 은평구청',
    sheetGpsNote: 'gps 서울 은평구청',
    incheonGpsNote: '',
    lat: 37.602700,
    lng: 126.929117,
    dongs: KBPI_SEOUL_EUNPYEONG_4DONGS
  },
  '6211000006994': {
    surveyorLabel: '편혜정',
    district: '서대문구',
    incheonDistrict: '연수구',
    allowedSeoulDistricts: ['서대문구', '은평구'],
    allowedIncheonDistricts: ['연수구'],
    preferredSeoulDongs: KBPI_SEOUL_SEODAEMUN_4DONGS,
    preferredDongsByDistrict: {
      서대문구: KBPI_SEOUL_SEODAEMUN_4DONGS,
      은평구: KBPI_SEOUL_EUNPYEONG_4DONGS,
      연수구: KBPI_INCHEON_YEONSU_2DONGS
    },
    preferredIncheonDongs: KBPI_INCHEON_YEONSU_2DONGS,
    shortOffice: '서대문·은평구청',
    gpsLabel: '서울 서대문구청',
    sheetGpsNote: 'gps 서울 서대문구청·은평구청',
    incheonGpsNote: 'gps 인천 연수구청',
    lat: 37.579217,
    lng: 126.936666,
    dongs: KBPI_SEOUL_SEODAEMUN_4DONGS
  },
  '6701000000235': {
    surveyorLabel: '정원미',
    district: '관악구',
    incheonDistrict: '남동구',
    allowAnyCityDistrict: true,
    shortOffice: '서울 조사구(CAPI 기준)',
    gpsLabel: '서울 관악구청',
    sheetGpsNote: 'gps 서울(CAPI 위치확인 통과)',
    incheonGpsNote: '',
    lat: 37.478406,
    lng: 126.951613,
    dongs: ['봉천동', '신림동', '낙성대동', '청룡동'],
    capiExternalPhoneOwners: {
      '01088510216': '6701000000235#1 김명훈(완료)',
      '01079205721': '6701000000235#2 한상준(완료)',
      '01057636314': '6701000000235#3 이건상(완료)',
      '01041160562': '6701000000235#4 성준규(완료)',
      '01082538192': '6701000000235#5 장동준(완료)',
      '01053596517': '6701000000235#6 이인섭(완료)',
      '01084869236': '6701000000235#7 강희중(완료)',
      '01058913259': '6701000000235#8 김호영(완료)',
      '01068052561': '6701000000235#9 윤석태(완료)',
      '01030183823': '6701000000235#10 조석남(완료)',
      '028730986': '6701000000235#11 손미아(완료)',
      '01067507246': '6701000000235#12 박주희(완료)',
      '01095094610': '6701000000235#13 이아영(완료)',
      '0245909420': '6701000000235#14 박미소(완료)',
      '028718064': '6701000000235#15 이화영(완료)',
      '024510211': '6701000000235#16 한은진(완료)',
      '01030253080': '6701000000235#17 조세정(완료)',
      '01041091532': '6701000000235#18 배지현(완료)',
      '01081582612': '6701000000235#19 서정희(완료)',
      '0245919950': '6701000000235#20 권수희(완료)',
      '0326575484': '6701000000235#51 김정훈(완료)',
      '01080675418': '6701000000235#52 강병운(완료)',
      '01031087946': '6701000000235#53 김동훈(완료)',
      '01090533123': '6701000000235#54 이환길(완료)',
      '01081296289': '6701000000235#55 원종훈(완료)',
      '01051022836': '6701000000235#56 최창호(완료)',
      '01068036923': '6701000000235#57 윤병수(완료)',
      '01039548417': '6701000000235#58 이경규(완료)',
      '01058144783': '6701000000235#59 박선용(완료)',
      '01084535924': '6701000000235#60 한태현(완료)',
      '01043585984': '6701000000235#61 유연택(진행중)',
      '01080616145': '6701000000235#62 노한열(진행중)',
      '01031207961': '6701000000235#63 문용현(진행중)',
      '01040766514': '6701000000235#64 김종수(진행중)',
      '01083485140': '6701000000235#65 함형택(진행중)',
      '03187663519': '6701000000235#66 신지혜(완료)',
      '01079054393': '6701000000235#67 김지영(완료)',
      '01024497437': '6701000000235#68 유나경(완료)',
      '01089534134': '6701000000235#69 임혜담(완료)',
      '01079806420': '6701000000235#70 서희라(완료)',
      '01031204704': '6701000000235#71 김보영(완료)',
      '01082936326': '6701000000235#72 최나현(완료)',
      '01081456812': '6701000000235#73 정현주(완료)',
      '01042607406': '6701000000235#74 정선아(완료)',
      '01054851404': '6701000000235#75 고은하(완료)',
      '01084987406': '6701000000235#76 이현영(진행중)',
      '01086898714': '6701000000235#77 이선애(진행중)',
      '01057294972': '6701000000235#78 안상희(진행중)',
      '01032691291': '6701000000235#79 박선주(진행중)',
      '01074337892': '6701000000235#80 김영미(진행중)'
    }
  },
  '6810000003425': {
    surveyorLabel: '6810000003425',
    district: '동작구',
    incheonDistrict: '남동구',
    allowAnyCityDistrict: true,
    shortOffice: '서울 조사구(CAPI 기준)',
    gpsLabel: '서울 동작구청',
    sheetGpsNote: 'gps 서울(CAPI 위치확인 통과)',
    incheonGpsNote: '',
    lat: 37.512402,
    lng: 126.939252,
    dongs: ['노량진1동', '상도1동', '흑석동', '사당1동'],
    capiExternalPhoneOwners: {
      '0253709332': '6810000003425#1 이경훈(완료)',
      '01058185351': '6810000003425#2 김기홍(완료)',
      '01075488153': '6810000003425#3 유인택(완료)',
      '0281105982': '6810000003425#4 황민준(완료)',
      '01082239413': '6810000003425#5 류강인(완료)',
      '01039020187': '6810000003425#6 김찬규(완료)',
      '01057411898': '6810000003425#7 박종석(완료)',
      '01065813292': '6810000003425#8 김동진(완료)',
      '01024292647': '6810000003425#9 박수혁(완료)',
      '01084301398': '6810000003425#10 박정호(완료)',
      '01080135444': '6810000003425#11 김기윤(완료)',
      '01077432977': '6810000003425#12 김현호(완료)',
      '01083761674': '6810000003425#13 김건우(완료)',
      '01056144697': '6810000003425#14 박지완(완료)',
      '01082594965': '6810000003425#15 김승환(완료)',
      '01087413372': '6810000003425#16 최효정(완료)',
      '0281115971': '6810000003425#17 이소민(완료)',
      '01039429315': '6810000003425#18 박선미(완료)',
      '0281115975': '6810000003425#19 김채희(완료)',
      '01020186927': '6810000003425#20 양혜원(완료)',
      '0281115972': '6810000003425#21 이수경(완료)',
      '01080220347': '6810000003425#22 이유라(완료)',
      '01032209753': '6810000003425#23 이혜진(완료)',
      '0281115973': '6810000003425#24 반지현(완료)',
      '01072483809': '6810000003425#25 고미경(완료)',
      '0281290145': '6810000003425#26 김규리(완료)',
      '0281504248': '6810000003425#27 최영혜(완료)',
      '01087656374': '6810000003425#28 임진희(완료)',
      '0281401712': '6810000003425#30 김정애(완료)',
      '0281604484': '6810000003425#31 박효성(완료)',
      '01074529035': '6810000003425#32 김동민(완료)',
      '01024914754': '6810000003425#33 서민우(완료)',
      '01065913892': '6810000003425#34 이재익(완료)',
      '01081979463': '6810000003425#35 이상철(완료)',
      '01043076330': '6810000003425#36 손민규(완료)',
      '01029823835': '6810000003425#37 김재호(완료)',
      '01086765657': '6810000003425#38 홍정욱(완료)',
      '01034195075': '6810000003425#39 강동석(완료)',
      '01077854047': '6810000003425#40 조진호(완료)',
      '01057176931': '6810000003425#41 이현성(완료)',
      '01075938651': '6810000003425#42 김경민(완료)',
      '01084346364': '6810000003425#43 박재환(완료)',
      '0282613632': '6810000003425#44 이동진(완료)',
      '01084343276': '6810000003425#45 강종혁(완료)',
      '01056238920': '6810000003425#46 김영진(완료)',
      '0281706874': '6810000003425#47 박정민(완료)',
      '01042812838': '6810000003425#48 박형준(완료)',
      '0281232055': '6810000003425#49 김기준(완료)',
      '01083866722': '6810000003425#50 유성문(완료)',
      '0259502054': '6810000003425#51 김윤아(완료)',
      '01057813930': '6810000003425#52 한유경(완료)',
      '0281108262': '6810000003425#53 이혜주(완료)',
      '01046683051': '6810000003425#54 이시은(완료)',
      '0281177132': '6810000003425#55 유혜나(완료)',
      '01024196750': '6810000003425#56 유희정(완료)',
      '0281704263': '6810000003425#57 최나연(완료)',
      '0281107261': '6810000003425#58 조민서(완료)',
      '01048958524': '6810000003425#59 유경아(완료)',
      '01039648904': '6810000003425#60 김경아(완료)',
      '01056410739': '6810000003425#62 여잔주(완료)',
      '01057180291': '6810000003425#63 김소정(완료)',
      '01057645039': '6810000003425#64 박경미(완료)',
      '01065913982': '6810000003425#65 김윤미(완료)',
      '01086972769': '6810000003425#66 임은혜(완료)',
      '0281307261': '6810000003425#67 김영은(완료)',
      '0312020976': '6810000003425#68 이선희(완료)',
      '0312142386': '6810000003425#69 이소정(완료)',
      '0281401719': '6810000003425#70 조성미(완료)',
      '01042269238': '6810000003425#71 박부일(완료)'
    }
  },
  '6202000002855': {
    surveyorLabel: '김정례',
    district: '노원구',
    incheonDistrict: '남동구',
    allowedSeoulDistricts: ['노원구'],
    allowedIncheonDistricts: ['남동구'],
    preferredSeoulDongs: ['상계2동', '상계6·7동', '중계본동', '하계1동'],
    customPrimaryGps: { lat: 37.655128, lng: 127.061368, label: '서울 노원역' },
    shortOffice: '노원역',
    gpsLabel: '서울 노원역',
    sheetGpsNote: 'gps -노원역',
    incheonGpsNote: '',
    lat: 37.655128,
    lng: 127.061368,
    dongs: ['상계2동', '상계6·7동', '중계본동', '하계1동']
  }
};

export function resolveKbpiSeoulProfile(loginId = '') {
  const key = String(loginId || '').trim();
  return KBPI_SEOUL_ACCOUNT_PROFILES[key] || KBPI_SEOUL_ACCOUNT_PROFILES['5911000005645'];
}

export function resolveKbpiExpectedGpsLabel(region = '서울', loginId = '', surveyDistrict = '') {
  const distKey = String(surveyDistrict || '').trim();
  const distProf = KBPI_DISTRICT_PROFILES[distKey];
  const isIncheon = String(region || '').includes('인천');
  const accProf = resolveKbpiSeoulProfile(loginId);
  if (!isIncheon && accProf.customPrimaryGps && (!distKey || distKey === accProf.district)) {
    return accProf.customPrimaryGps.label;
  }
  if (distProf && ((isIncheon && distProf.city === '인천') || (!isIncheon && distProf.city === '서울'))) {
    return distProf.gpsBase.label;
  }
  if (isIncheon && accProf.incheonDistrict && KBPI_DISTRICT_PROFILES[accProf.incheonDistrict]) {
    return KBPI_DISTRICT_PROFILES[accProf.incheonDistrict].gpsBase.label;
  }
  return isIncheon ? KBPI_GPS_BASES.incheon.label : accProf.gpsLabel;
}

export function normalizeKbpiAdminDong(surveyDistrict = '', rawDong = '', seed = 1) {
  const cleanDong = String(rawDong || '').trim();
  const distProf = KBPI_DISTRICT_PROFILES[String(surveyDistrict || '').trim()];
  if (cleanDong && distProf && Array.isArray(distProf.dongs) && distProf.dongs.includes(cleanDong)) {
    return cleanDong;
  }
  if (cleanDong && KBPI_SHORTHAND_DONG_MAP[cleanDong]) {
    const arr = KBPI_SHORTHAND_DONG_MAP[cleanDong];
    return arr[Math.abs(Number(seed) || 1) % arr.length];
  }
  if (cleanDong && distProf && Array.isArray(distProf.dongs) && distProf.dongs.length > 0) {
    const stem = cleanDong.replace(/동$/, '');
    if (stem.length >= 1) {
      const matchedDongs = distProf.dongs.filter(
        d => d.startsWith(stem) && /^(\d+|본|[0-9·.]+)동$/.test(d.slice(stem.length))
      );
      if (matchedDongs.length > 0) {
        return matchedDongs[Math.abs(Number(seed) || 1) % matchedDongs.length];
      }
    }
  }
  if (cleanDong) return cleanDong;
  if (distProf && Array.isArray(distProf.dongs) && distProf.dongs.length > 0) {
    return distProf.dongs[Math.abs(Number(seed) || 1) % distProf.dongs.length];
  }
  return '';
}

/**
 * 지역('서울' | '인천'), 조사원 계정 및 응답자 고유 시드 기반 조사구·조사동 결정
 * - 서울 = 계정별 지정 구청(5911=노원구 / 6802=구로구 / 6801=송파구 / 6703=구로·강서·양천구 / 6509=광진구 4개동 / 5904=은평구 4개동) 관내 행정동 분산
 * - 인천 = 남동구·부평구·서구(6509=서구 4개동) 관내 행정동 분산
 */
export function computeKbpiDistrictDong(region = '서울', finalId = '1', seq = 1, loginId = '', preferredDistrict = '') {
  const isIncheon = String(region || '').includes('인천');
  const fidNum = parseInt(String(finalId).replace(/\D/g, ''), 10) || 1;
  const seqNum = Number(seq) || 1;
  const seed = Math.abs(fidNum * 53 + seqNum * 19);
  const pickDong = (dongs) => {
    if (dongs.length === 2) return dongs[Math.abs(seqNum - 1) % 2];
    const idx = dongs.length === 4
      ? (Math.abs(fidNum * 31 + seqNum * 14) % 4)
      : (seed % dongs.length);
    return dongs[idx];
  };
  const pref = String(preferredDistrict || '').trim();
  const prefProf = KBPI_DISTRICT_PROFILES[pref];
  const seoulProf = resolveKbpiSeoulProfile(loginId);
  if (isIncheon) {
    const defIncheonDist = seoulProf.incheonDistrict || '남동구';
    const dist = (prefProf && prefProf.city === '인천') ? pref : defIncheonDist;
    const dongs = (dist === defIncheonDist && Array.isArray(seoulProf.preferredIncheonDongs) && seoulProf.preferredIncheonDongs.length > 0)
      ? seoulProf.preferredIncheonDongs
      : KBPI_DISTRICT_PROFILES[dist].dongs;
    return {
      cityCode: '2',
      surveyDistrict: dist,
      surveyDong: pickDong(dongs)
    };
  }
  const dist = (prefProf && prefProf.city === '서울') ? pref : seoulProf.district;
  const dongs = (seoulProf.preferredDongsByDistrict && Array.isArray(seoulProf.preferredDongsByDistrict[dist]) && seoulProf.preferredDongsByDistrict[dist].length > 0)
    ? seoulProf.preferredDongsByDistrict[dist]
    : ((dist === seoulProf.district && Array.isArray(seoulProf.preferredSeoulDongs) && seoulProf.preferredSeoulDongs.length > 0)
        ? seoulProf.preferredSeoulDongs
        : (KBPI_DISTRICT_PROFILES[dist]?.dongs || seoulProf.dongs));
  return {
    cityCode: '1',
    surveyDistrict: dist,
    surveyDong: pickDong(dongs)
  };
}

/**
 * 지역('서울' | '인천'), 조사원 계정·조사구 및 응답자 고유 시드 기반 반경 약 50~80m 미세 분산 GPS 산출
 */
export function computeKbpiGps(region = '서울', finalId = '1', seq = 1, loginId = '', surveyDistrict = '') {
  const isIncheon = String(region || '').includes('인천');
  const distKey = String(surveyDistrict || '').trim();
  const distProf = KBPI_DISTRICT_PROFILES[distKey];
  const seoulProf = resolveKbpiSeoulProfile(loginId);
  let base;
  if (!isIncheon && seoulProf.customPrimaryGps && (!distKey || distKey === seoulProf.district)) {
    base = seoulProf.customPrimaryGps;
  } else if (distProf && ((isIncheon && distProf.city === '인천') || (!isIncheon && distProf.city === '서울'))) {
    base = distProf.gpsBase;
  } else {
    base = isIncheon
      ? KBPI_GPS_BASES.incheon
      : { lat: seoulProf.lat, lng: seoulProf.lng, label: seoulProf.gpsLabel };
  }
  const seed = (parseInt(String(finalId).replace(/\D/g, ''), 10) || 1) * 97 + (Number(seq) || 1) * 31;
  const dLat = (((seed * 73) % 201) - 100) * 0.0000058;
  const dLng = (((seed * 137) % 201) - 200 + 100) * 0.0000068;
  return {
    baseLabel: base.label,
    latitude: Number((base.lat + dLat).toFixed(6)),
    longitude: Number((base.lng + dLng).toFixed(6))
  };
}

function cleanSheetNumberLabel(val = '', suffix = '명', fivePlusLabel = '5명 이상') {
  const s = String(val ?? '').trim();
  if (!s) return '';
  if (/해당\s*사항\s*없음|해당없음|^없음$/.test(s)) return '해당사항 없음';
  const numMatch = s.match(/^(\d+)(?:\.0+)?\s*(명)?$/);
  if (numMatch) {
    const n = Number(numMatch[1]);
    if (n >= 5 && fivePlusLabel === '5명 이상') return '5명 이상';
    if (n >= 4 && fivePlusLabel === '4명 이상') return '4명 이상';
    return `${n}${suffix}`;
  }
  return s;
}

export function normalizeKoreanPhone(raw = '') {
  const trimmed = String(raw || '').replace(/\s+/g, '').trim();
  if (!trimmed) return '';
  let d = trimmed.replace(/\D/g, '');
  if (!d) return '';
  if (d.length === 8 && /^[2-9]\d{7}$/.test(d)) d = `010${d}`;
  if (d.length === 10 && d.startsWith('10')) d = `0${d}`;
  if (/^02\d{7,8}$/.test(d)) {
    return `02-${d.slice(2, d.length - 4)}-${d.slice(-4)}`;
  }
  if (/^(01[016789]|0[3-7]\d)\d{7,8}$/.test(d)) {
    return `${d.slice(0, 3)}-${d.slice(3, d.length - 4)}-${d.slice(-4)}`;
  }
  return trimmed;
}

function mixKbpiDemoSeed(baseNum, seq, effAge, salt) {
  let h = (
    Math.imul(Number(baseNum) || 1, 0x9e3779b1) ^
    Math.imul(Number(seq) || 1, 0x85ebca6b) ^
    Math.imul(Number(effAge) || 1, 0xc2b2ae35) ^
    (Number(salt) || 0)
  ) >>> 0;
  h ^= h >>> 16;
  h = Math.imul(h, 0x85ebca6b) >>> 0;
  h ^= h >>> 13;
  h = Math.imul(h, 0xc2b2ae35) >>> 0;
  h ^= h >>> 16;
  return h >>> 0;
}

/**
 * 시트의 배경변인(학력·직업·가구소득·결혼여부·가족수·자녀수) 및 조사구·조사동을 연령·성별에 100% 정합되게 생성·검증·보정
 * - 이미 설문 완료(completed/완료) 또는 완료직전 대기(pilot_done)인 행은 실제 제출된 값 100% 보존
 * - 미진행 행에서 연령·성별·혼인상태와 모순되는 기존 값(예: 26세+ 대학생, 20~24세 남 대졸, 27세 이하 전문직, 전문직 저소득, 50대 대졸 과밀 등)은 현실적인 값으로 자동 정합 보정
 */
export function enrichKbpiRespondentDemographics(rawItem = {}) {
  const seq = Number(rawItem.seq || rawItem.index || 1);
  const finalId = String(rawItem.finalId || seq);
  const region = String(rawItem.region || '서울').trim();
  const loginId = String(rawItem.loginId || '').trim();
  const gender = String(rawItem.gender || rawItem.ceoGender || '남').trim();
  const isFemale = gender.startsWith('여');
  const parsedAge = Number(rawItem.age || rawItem.ceoAge || 0);
  const rawAgeGroup = String(rawItem.ageGroup || '').trim();
  const decadeMatch = rawAgeGroup.match(/(10|20|30|40|50|60|70)/);

  const baseNum = parseInt(finalId.replace(/\D/g, ''), 10) || seq;
  const seedBase = mixKbpiDemoSeed(baseNum, seq, 37, 0x101);
  const effAge = parsedAge > 0
    ? parsedAge
    : (decadeMatch
      ? (Number(decadeMatch[1]) === 10 ? 17 + (seedBase % 3) : Number(decadeMatch[1]) + (seedBase % 10))
      : 35);

  // 항목 간 모듈로 주기 쏠림(연속 동일 프로필) 원천 차단을 위한 독립 비트믹싱 해시 시드
  const seedMar = mixKbpiDemoSeed(baseNum, seq, effAge, 0x21f1);
  const seedFam = mixKbpiDemoSeed(baseNum, seq, effAge, 0x33a7);
  const seedJob = mixKbpiDemoSeed(baseNum, seq, effAge, 0x45d9);
  const seedEdu = mixKbpiDemoSeed(baseNum, seq, effAge, 0x57b3);
  const seedInc = mixKbpiDemoSeed(baseNum, seq, effAge, 0x69e5);

  const qs = String(rawItem.quotaStatus || '').trim();
  const st = String(rawItem.status || '').trim();
  const isCompletedLocked =
    qs === 'completed' ||
    st === '완료' ||
    ((qs === 'pilot_done' && !/문항4/.test(st)) || /완료직전/.test(st)) ||
    String(rawItem.uid || '').trim() === 'Q2620100101769';

  // 조사구 / 조사동 (계정별 허용 구청 자동 정합 보정 + 법정동 약칭 -> 공식 행정동 자동 변환, 완료/완료직전 행은 실제 제출된 구·동 보존)
  const seoulProf = resolveKbpiSeoulProfile(loginId);
  const allowedSeoulDists = seoulProf.allowedSeoulDistricts || [seoulProf.district];
  const allowedIncheonDists = seoulProf.allowedIncheonDistricts || ['남동구'];
  const defDist = computeKbpiDistrictDong(region, finalId, seq, loginId);
  const rawDist = String(rawItem.surveyDistrict || '').trim();
  const rawDong = String(rawItem.surveyDong || '').trim();
  const isIncheonRegion = region.includes('인천');
  const rawDistCity = KBPI_DISTRICT_PROFILES[rawDist]?.city || '';
  const isSeoulMismatch = Boolean(
    !isCompletedLocked && loginId && !isIncheonRegion && rawDist &&
    (seoulProf.allowAnyCityDistrict ? rawDistCity === '인천' : !allowedSeoulDists.includes(rawDist))
  );
  const isIncheonMismatch = Boolean(
    !isCompletedLocked && isIncheonRegion && rawDist &&
    (seoulProf.allowAnyCityDistrict ? rawDistCity === '서울' : !allowedIncheonDists.includes(rawDist))
  );
  const surveyDistrict = (!rawDist || isSeoulMismatch || isIncheonMismatch) ? defDist.surveyDistrict : rawDist;
  const distSpecificDef = (surveyDistrict !== defDist.surveyDistrict)
    ? computeKbpiDistrictDong(region, finalId, seq, loginId, surveyDistrict)
    : defDist;
  const preferredDongPool = (seoulProf.preferredDongsByDistrict && Array.isArray(seoulProf.preferredDongsByDistrict[surveyDistrict]))
    ? seoulProf.preferredDongsByDistrict[surveyDistrict]
    : (isIncheonRegion
        ? (surveyDistrict === seoulProf.incheonDistrict ? seoulProf.preferredIncheonDongs : null)
        : (surveyDistrict === seoulProf.district ? seoulProf.preferredSeoulDongs : null));
  let normalizedRawDong = normalizeKbpiAdminDong(surveyDistrict, rawDong, seedBase);
  if (rawDong && Array.isArray(preferredDongPool) && preferredDongPool.length > 0 && !preferredDongPool.includes(normalizedRawDong)) {
    const stem = rawDong.replace(/[0-9·.본]+동$|동$/, '');
    if (stem.length >= 1) {
      const poolMatches = preferredDongPool.filter(
        d => d.startsWith(stem) && /^(\d+|본|[0-9·.]+)?동$/.test(d.slice(stem.length))
      );
      if (poolMatches.length > 0) {
        normalizedRawDong = poolMatches[Math.abs(Number(seedBase) || 1) % poolMatches.length];
      }
    }
  }
  const isOutsidePreferred4Dongs = Boolean(
    !isCompletedLocked &&
    Array.isArray(preferredDongPool) &&
    preferredDongPool.length > 0 &&
    (!normalizedRawDong || !preferredDongPool.includes(normalizedRawDong))
  );
  const surveyDong = isCompletedLocked
    ? (rawDong || distSpecificDef.surveyDong)
    : ((isSeoulMismatch || isIncheonMismatch || isOutsidePreferred4Dongs)
        ? distSpecificDef.surveyDong
        : normalizedRawDong);

  if (isCompletedLocked) {
    const lockedFam = cleanSheetNumberLabel(rawItem.familySize, '명', '5명 이상') || '4명';
    const lockedFamNum = Number((lockedFam.match(/(\d+)/) || [])[1] || 4);
    const lockedCh = lockedFamNum <= 1
      ? '해당사항 없음'
      : (cleanSheetNumberLabel(rawItem.childrenCount, '명', '4명 이상') || '해당사항 없음');
    return {
      education: String(rawItem.education || '').trim() || (effAge <= 19 ? '고등학생' : '대졸'),
      job: String(rawItem.job || '').trim() || (effAge <= 19 ? '고등학생' : '사무직'),
      householdIncome: String(rawItem.householdIncome || '').trim() || '400~599만원',
      maritalStatus: String(rawItem.maritalStatus || '').trim() || (effAge <= 29 ? '미혼' : '기혼'),
      familySize: lockedFam,
      childrenCount: lockedCh,
      surveyDistrict,
      surveyDong
    };
  }

  const forceRebalanceDemographics = Boolean(rawItem.forceRebalanceDemographics);

  // 1) 결혼여부 (연령대별 현실 분포 + 50대 미혼 과밀 방지)
  let maritalStatus = forceRebalanceDemographics ? '' : String(rawItem.maritalStatus || '').trim();
  if (effAge <= 27 && maritalStatus === '기혼') {
    maritalStatus = ''; // 만 27세 이하 기혼 자동 보정
  } else if (effAge >= 50 && maritalStatus === '미혼' && (seedMar % 13 !== 0)) {
    maritalStatus = ''; // 50대 미혼 과밀(연속 미혼 1인가구) 현실 보정
  }
  if (!maritalStatus) {
    if (effAge <= 27) {
      maritalStatus = '미혼';
    } else if (effAge <= 29) {
      maritalStatus = (seedMar % 8 === 0) ? '기혼' : '미혼';
    } else if (effAge <= 34) {
      maritalStatus = ['미혼', '기혼', '미혼', '기혼', '미혼'][seedMar % 5];
    } else if (effAge <= 39) {
      maritalStatus = ['기혼', '기혼', '기혼', '미혼', '기혼'][seedMar % 5];
    } else if (effAge <= 49) {
      maritalStatus = (seedMar % 8 === 0) ? '미혼' : '기혼';
    } else {
      maritalStatus = (seedMar % 13 === 0) ? '미혼' : '기혼';
    }
  }

  // 2) 가족수 (연령·혼인상태 정합 검증 및 배정)
  let familySize = forceRebalanceDemographics ? '' : cleanSheetNumberLabel(rawItem.familySize, '명', '5명 이상');
  const initFamNum = Number((familySize.match(/(\d+)/) || [])[1] || 0);
  if (familySize) {
    if (effAge <= 19 && initFamNum <= 2) familySize = ''; // 10대 1~2인 단독가구 보정
    else if (maritalStatus === '기혼' && initFamNum <= 1) familySize = ''; // 기혼 1인가구 모순 보정
    else if (maritalStatus === '기혼' && effAge <= 29 && initFamNum >= 4) familySize = ''; // 20대 후반 신혼 4인+ 보정
    else if (maritalStatus === '기혼' && effAge <= 33 && initFamNum >= 4) familySize = ''; // 30~33세 기혼 4인+(자녀2+) 보정
    else if (maritalStatus === '기혼' && effAge <= 39 && initFamNum >= 5) familySize = ''; // 30대 기혼 5인+ 보정
    else if (maritalStatus === '미혼' && effAge >= 40 && initFamNum >= 4) familySize = ''; // 40대+ 미혼 4인+ 대가족 보정
    else if (maritalStatus === '비혼' && initFamNum >= 3) familySize = '';
  }
  if (!familySize) {
    if (maritalStatus === '비혼') {
      familySize = '1명';
    } else if (effAge <= 19) {
      const teenFamPool = ['4명', '4명', '3명', '4명', '5명 이상'];
      familySize = teenFamPool[seedFam % teenFamPool.length];
    } else if (maritalStatus === '미혼') {
      if (effAge <= 25) {
        const youngSinglePool = ['3명', '4명', '3명', '4명', '1명'];
        familySize = youngSinglePool[seedFam % youngSinglePool.length];
      } else if (effAge <= 39) {
        const adultSinglePool = ['1명', '3명', '1명', '4명', '3명', '1명'];
        familySize = adultSinglePool[seedFam % adultSinglePool.length];
      } else {
        const seniorSinglePool = ['1명', '2명', '1명', '3명'];
        familySize = seniorSinglePool[seedFam % seniorSinglePool.length];
      }
    } else if (effAge <= 29) {
      const newlywed20Pool = ['2명', '2명', '3명'];
      familySize = newlywed20Pool[seedFam % newlywed20Pool.length];
    } else if (effAge <= 33) {
      const early30MarriedPool = ['2명', '3명', '3명', '2명'];
      familySize = early30MarriedPool[seedFam % early30MarriedPool.length];
    } else if (effAge <= 39) {
      const late30MarriedPool = ['3명', '4명', '3명', '2명', '4명'];
      familySize = late30MarriedPool[seedFam % late30MarriedPool.length];
    } else {
      const marriedFamPool = ['4명', '3명', '4명', '3명', '2명', '4명', '3명', '5명 이상'];
      familySize = marriedFamPool[seedFam % marriedFamPool.length];
    }
  }
  const famNum = Number((familySize.match(/(\d+)/) || [])[1] || 4);

  // 3) 자녀수 (혼인상태·가족수·연령 완전 정합 보장)
  let childrenCount = forceRebalanceDemographics ? '' : cleanSheetNumberLabel(rawItem.childrenCount, '명', '4명 이상');
  const initChNum = /해당사항/.test(childrenCount) ? 0 : Number((childrenCount.match(/(\d+)/) || [])[1] || 0);
  if (maritalStatus === '미혼' || maritalStatus === '비혼' || famNum <= 1) {
    childrenCount = '해당사항 없음';
  } else if (maritalStatus === '기혼') {
    if (famNum === 2) {
      childrenCount = '해당사항 없음';
    } else if (famNum === 3) {
      childrenCount = '1명';
    } else if (famNum === 4) {
      if (!childrenCount || /해당사항/.test(childrenCount) || initChNum > 2) {
        childrenCount = '2명';
      }
    } else {
      if (!childrenCount || /해당사항/.test(childrenCount) || initChNum < 2 || initChNum > 3) {
        childrenCount = (seedFam % 2 === 0) ? '2명' : '3명';
      }
    }
  } else if (!childrenCount) {
    childrenCount = famNum >= 3 ? '1명' : '해당사항 없음';
  }

  // 4) 직업 & 학력 (20대 대학생 vs 대졸 연령별 세밀 분기 · 전문직 과밀 차단 · 50대 고졸이하 현실 비율 보장)
  let job = forceRebalanceDemographics ? '' : String(rawItem.job || '').trim();
  let education = forceRebalanceDemographics ? '' : String(rawItem.education || '').trim();

  if (effAge <= 19) {
    education = '고등학생';
    job = '고등학생';
  } else {
    // 성인(20세+)에서 고등학생 배제
    if (/고등|중학/.test(job)) job = '';
    if (/고등|중학/.test(education)) education = '';

    // 만 26세 이상은 대학생 100% 배제 (직장인/사회인 전환)
    if (effAge >= 26) {
      if (/대학생/.test(job)) job = '';
      if (/대학생/.test(education)) education = '';
    }
    // 만 20~22세 전원 및 만 23~24세 남성(군복무·복학 연령)에 4년제 대졸/대학원 100% 배제
    if ((effAge <= 22 || (effAge <= 24 && !isFemale)) && /대졸|대학원/.test(education)) {
      education = '';
      if (/사무직|전문직|관리직|기술직/.test(job)) job = '';
    }
    // 만 29세 이하 20대에서 대학원 재학/졸업 과밀 배제
    if (effAge <= 29 && /대학원/.test(education)) {
      education = '';
    }
    // 전문직은 만 28세 이상만 허용 + 강제 리밸런싱 시에만 과밀 제한
    if (/전문직/.test(job) && (effAge < 28 || (forceRebalanceDemographics && (seedJob % 9 !== 0)))) {
      job = '';
      if (/대학원/.test(education)) education = '';
    }
    // 관리직은 만 38세 이상만 허용
    if (effAge < 38 && /관리/.test(job)) {
      job = '';
    }
    // 전업주부는 기혼 여성(2인 이상 가구, 만 28세 이상)만 허용 (시트에서 주부로 직접 지정한 28세+ 여성은 기혼으로 정합 보정)
    if (/주부/.test(job)) {
      if (isFemale && effAge >= 28 && famNum >= 2 && maritalStatus === '미혼' && !forceRebalanceDemographics) {
        maritalStatus = '기혼';
      }
      if (!isFemale || maritalStatus !== '기혼' || famNum < 2 || effAge < 28) {
        job = '';
      }
    }
    // 25세 이상 전 연령대에서 강제 리밸런싱(forceRebalanceDemographics) 시에만 과밀 사무직·기술직 분산 (사용자 직접 수정값 보존)
    if (forceRebalanceDemographics) {
      if (effAge >= 25 && /사무직/.test(job) && (seedJob % 5 >= 2)) {
        job = '';
        education = '';
      } else if (effAge >= 25 && /기술직/.test(job) && (seedJob % 3 === 0)) {
        job = '';
        education = '';
      }
    }

    // 학력을 대학생으로 지정한 만 20~25세는 직업도 대학생으로 일치
    if (effAge <= 25 && /대학생/.test(education) && !/대학생/.test(job)) {
      job = '대학생';
    }

    // 만 23~25세에서 강제 리밸런싱 시 대학생 현실 재학률 보정
    if (forceRebalanceDemographics && !/대학생/.test(job)) {
      if ((effAge === 24 && !isFemale && (seedJob % 6 !== 0)) ||
          (effAge === 23 && isFemale && (seedJob % 4 < 3)) ||
          (effAge === 24 && isFemale && (seedJob % 2 === 0)) ||
          (effAge === 25 && !isFemale && (seedJob % 5 < 3))) {
        job = '대학생';
        education = '대학생';
      }
    }

    if (!job) {
      if (/대학생/.test(education)) {
        job = '대학생';
      } else if (effAge <= 22 || (effAge === 23 && !isFemale)) {
        const early20JobPool = ['대학생', '대학생', '대학생', '대학생', '대학생', '판매/서비스직'];
        job = early20JobPool[seedJob % early20JobPool.length];
      } else if (effAge === 24 && !isFemale) {
        const m24JobPool = ['대학생', '대학생', '대학생', '대학생', '대학생', '판매/서비스직'];
        job = m24JobPool[seedJob % m24JobPool.length];
      } else if (effAge === 23 && isFemale) {
        const f23JobPool = ['대학생', '대학생', '대학생', '판매/서비스직', '사무직'];
        job = f23JobPool[seedJob % f23JobPool.length];
      } else if (effAge === 24 && isFemale) {
        const f24JobPool = ['대학생', '대학생', '대학생', '판매/서비스직', '사무직', '판매/서비스직'];
        job = f24JobPool[seedJob % f24JobPool.length];
      } else if (effAge === 25) {
        const age25Pool = isFemale
          ? ['대학생', '사무직', '판매/서비스직', '사무직', '판매/서비스직']
          : ['대학생', '대학생', '대학생', '판매/서비스직', '기술직', '생산직'];
        job = age25Pool[seedJob % age25Pool.length];
      } else if (effAge <= 27) {
        const age2627Pool = isFemale
          ? ['사무직', '판매/서비스직', '판매/서비스직', '사무직', '기술직', '판매/서비스직']
          : ['사무직', '기술직', '판매/서비스직', '생산직', '기술직', '판매/서비스직'];
        job = age2627Pool[seedJob % age2627Pool.length];
      } else if (effAge <= 29) {
        const age2829Pool = isFemale
          ? ['사무직', '판매/서비스직', '사무직', '판매/서비스직', '자영업', '기술직', '판매/서비스직', '사무직', '전문직']
          : ['사무직', '기술직', '판매/서비스직', '생산직', '기술직', '자영업', '판매/서비스직', '사무직', '전문직'];
        job = age2829Pool[seedJob % age2829Pool.length];
      } else if (effAge <= 39) {
        if (isFemale && maritalStatus === '기혼' && famNum >= 2) {
          const f30MarriedPool = ['주부', '사무직', '판매/서비스직', '주부', '자영업', '판매/서비스직', '사무직', '주부', '전문직'];
          job = f30MarriedPool[seedJob % f30MarriedPool.length];
        } else if (isFemale) {
          const f30SinglePool = ['사무직', '판매/서비스직', '자영업', '판매/서비스직', '사무직', '기술직', '판매/서비스직', '자영업', '전문직'];
          job = f30SinglePool[seedJob % f30SinglePool.length];
        } else {
          const m30Pool = ['사무직', '기술직', '자영업', '판매/서비스직', '생산직', '기술직', '자영업', '사무직', '전문직'];
          job = m30Pool[seedJob % m30Pool.length];
        }
      } else if (effAge <= 49) {
        if (isFemale) {
          if (maritalStatus === '기혼' && famNum >= 2) {
            const f40MarriedPool = ['주부', '주부', '판매/서비스직', '자영업', '주부', '사무직', '판매/서비스직', '자영업', '생산직', '사무직', '전문직'];
            job = f40MarriedPool[seedJob % f40MarriedPool.length];
          } else {
            const f40SinglePool = ['판매/서비스직', '자영업', '사무직', '판매/서비스직', '자영업', '생산직', '관리직', '판매/서비스직', '사무직', '전문직'];
            job = f40SinglePool[seedJob % f40SinglePool.length];
          }
        } else {
          const m40Pool = ['자영업', '기술직', '사무직', '생산직', '자영업', '판매/서비스직', '관리직', '기술직', '자영업', '사무직', '전문직'];
          job = m40Pool[seedJob % m40Pool.length];
        }
      } else {
        // 만 50세 이상 (50대 현실 직종 분포)
        if (isFemale) {
          if (maritalStatus === '기혼' && famNum >= 2) {
            const f50MarriedPool = ['주부', '주부', '판매/서비스직', '주부', '자영업', '생산직', '판매/서비스직', '주부', '자영업', '생산직', '사무직', '전문직'];
            job = f50MarriedPool[seedJob % f50MarriedPool.length];
          } else {
            const f50SinglePool = ['판매/서비스직', '자영업', '생산직', '판매/서비스직', '자영업', '생산직', '판매/서비스직', '사무직', '전문직'];
            job = f50SinglePool[seedJob % f50SinglePool.length];
          }
        } else {
          const m50Pool = ['자영업', '기술직', '생산직', '자영업', '생산직', '판매/서비스직', '관리직', '기술직', '자영업', '생산직', '사무직', '전문직'];
          job = m50Pool[seedJob % m50Pool.length];
        }
      }
    }

    // 직업-학력 상호 정합 및 전 연령대(25~59세) 기존 시트 '대졸' 일괄 과밀 자동 리밸런싱
    if (/대학생/.test(job)) {
      education = '대학생';
    } else if (/대학생/.test(education)) {
      education = '';
    }
    if (/전문직|관리직/.test(job) && /고졸|중졸/.test(education)) {
      education = '';
    }
    if (/생산직/.test(job) && /대졸|대학원/.test(education)) {
      education = '고졸 이하';
    }
    // 강제 리밸런싱(forceRebalanceDemographics) 시에만 일괄 기재된 '대졸'을 직종·연령별 현실 학력 분포로 재산출 (사용자 직접 수정값 보존)
    if (forceRebalanceDemographics && effAge >= 25 && education === '대졸' && !/전문직|관리직/.test(job)) {
      education = '';
    }

    if (!education) {
      if (effAge <= 22 || (effAge <= 24 && !isFemale)) {
        education = '고졸 이하';
      } else if (/전문직/.test(job)) {
        education = (effAge >= 32 && seedEdu % 5 === 0) ? '대학원 재학/졸업' : '대졸';
      } else if (/관리직/.test(job)) {
        education = (seedEdu % 7 === 0) ? '대학원 재학/졸업' : '대졸';
      } else if (/생산직/.test(job)) {
        education = '고졸 이하';
      } else if (effAge >= 50) {
        // 50대: 고졸 이하 약 60~65%, 대졸 약 35~40%
        if (/사무직/.test(job)) {
          education = (seedEdu % 3 < 2) ? '대졸' : '고졸 이하';
        } else if (/판매|서비스/.test(job)) {
          education = (seedEdu % 4 === 0) ? '대졸' : '고졸 이하';
        } else if (/주부/.test(job)) {
          education = (seedEdu % 3 === 0) ? '대졸' : '고졸 이하';
        } else {
          // 자영업 · 기술직
          education = (seedEdu % 5 < 2) ? '대졸' : '고졸 이하';
        }
      } else if (effAge >= 40) {
        // 40대: 대졸 약 52~56%, 고졸 이하 약 42~46%
        if (/사무직/.test(job)) {
          education = (seedEdu % 5 < 4) ? '대졸' : '고졸 이하';
        } else if (/판매|서비스/.test(job)) {
          education = (seedEdu % 3 === 0) ? '대졸' : '고졸 이하';
        } else if (/주부|자영업|기술직/.test(job)) {
          education = (seedEdu % 2 === 0) ? '대졸' : '고졸 이하';
        } else {
          education = (seedEdu % 2 === 0) ? '대졸' : '고졸 이하';
        }
      } else {
        // 20대 중후반(25~29세) & 30대(30~39세): 대졸 약 60~65%, 고졸 이하 약 33~38%
        if (/사무직/.test(job)) {
          education = (seedEdu % 6 === 0) ? '고졸 이하' : '대졸';
        } else if (/기술직/.test(job)) {
          education = (seedEdu % 5 < 3) ? '대졸' : '고졸 이하';
        } else if (/판매|서비스/.test(job)) {
          education = (seedEdu % 3 === 0) ? '대졸' : '고졸 이하';
        } else {
          // 자영업 · 주부 등
          education = (seedEdu % 5 < 3) ? '대졸' : '고졸 이하';
        }
      }
    }
  }

  // 5) 가구소득 (전문직·관리직 현실 고소득 보장 + 일반 1인가구 고소득 차단 + 다인가구 현실 분포)
  const forceRebalanceIncome = Boolean(rawItem.forceRebalanceIncome || forceRebalanceDemographics);
  let householdIncome = forceRebalanceIncome ? '' : String(rawItem.householdIncome || '').trim();
  const isProOrMgr = /전문직|관리직/.test(job);
  const isEligibleFor800Plus =
    (isProOrMgr && famNum >= 2 && (maritalStatus === '기혼' || effAge >= 32)) ||
    (maritalStatus === '기혼' && famNum >= 4 && effAge >= 40 && /사무직|기술직|자영업/.test(job) && (seedInc % 11 === 0));

  if (householdIncome) {
    if (famNum <= 1) {
      if (isProOrMgr) {
        // 전문직·관리직 1인가구: 200만원대 이하 저소득 및 800만원 이상 배제 -> 400~599만원 / 600~799만원만 허용
        if (/200|800/.test(householdIncome)) {
          householdIncome = '';
        }
      } else if (/^(대학생|무직)$/.test(job) && !/200만원\s*미만/.test(householdIncome)) {
        householdIncome = ''; // 1인 대학생·무직 고소득 보정
      } else if (!/^(대학생|무직|판매\/서비스직|생산직)$/.test(job) && effAge >= 30 && /200만원\s*미만/.test(householdIncome)) {
        householdIncome = ''; // 30대+ 정규 직장인 1인가구 200만원 미만 보정
      } else if (/600|800/.test(householdIncome)) {
        householdIncome = ''; // 일반 비전문직 1인가구 600만원 이상 전면 배제
      } else if (/400~599/.test(householdIncome) && (effAge <= 29 || /판매|서비스|생산/.test(job))) {
        householdIncome = ''; // 20대 사회초년생 및 판매/서비스직 1인가구 400~599만원 하향 보정
      } else if (/400~599/.test(householdIncome) && (seedInc % 4 !== 0)) {
        householdIncome = ''; // 일반 1인가구 400~599만원 과밀 방지
      }
    } else if (isProOrMgr) {
      // 전문직·관리직 다인가구(2인+): 200만원대 이하 저소득 원천 차단, 기혼 가구 및 35세+ 다인가구는 전원 600만원 이상 보장
      if (/200/.test(householdIncome)) {
        householdIncome = '';
      } else if (/400~599/.test(householdIncome) && (maritalStatus === '기혼' || effAge >= 35)) {
        householdIncome = '';
      } else if (/400~599/.test(householdIncome) && (seedInc % 4 !== 0)) {
        householdIncome = '';
      }
    } else {
      if (/800/.test(householdIncome) && !isEligibleFor800Plus) {
        householdIncome = ''; // 비전문직 부적격 800만원 이상 하향 보정
      } else if (/600~799/.test(householdIncome) && (famNum === 2 && (seedInc % 6 !== 0))) {
        householdIncome = ''; // 일반 2인가구 600~799만원 과밀 보정
      } else if (/600~799/.test(householdIncome) && (/고등학생|대학생|판매|서비스|생산|무직|주부/.test(job) && (seedInc % 5 !== 0))) {
        householdIncome = ''; // 학생가구·판매서비스직·외벌이주부 600~799만원 과밀 보정
      }
    }
  }

  if (!householdIncome) {
    if (famNum <= 1) {
      if (isProOrMgr) {
        const inc1Pro = effAge >= 35
          ? ['400~599만원', '600~799만원', '400~599만원', '600~799만원', '400~599만원']
          : ['400~599만원', '400~599만원', '400~599만원', '600~799만원', '400~599만원'];
        householdIncome = inc1Pro[seedInc % inc1Pro.length];
      } else if (/^(대학생|무직)$/.test(job)) {
        householdIncome = '200만원 미만';
      } else if (effAge <= 29 || /판매|서비스|생산/.test(job)) {
        const inc1Young = ['200~399만원', '200~399만원', '200~399만원', '200~399만원', '200만원 미만'];
        householdIncome = inc1Young[seedInc % inc1Young.length];
      } else {
        const inc1Adult = ['200~399만원', '200~399만원', '200~399만원', '400~599만원'];
        householdIncome = inc1Adult[seedInc % inc1Adult.length];
      }
    } else if (isProOrMgr) {
      if (maritalStatus === '기혼' || effAge >= 35) {
        const incProSenior = ['600~799만원', '800만원 이상', '600~799만원', '800만원 이상', '600~799만원'];
        householdIncome = incProSenior[seedInc % incProSenior.length];
      } else {
        const incProJunior = ['600~799만원', '600~799만원', '800만원 이상', '600~799만원', '400~599만원'];
        householdIncome = incProJunior[seedInc % incProJunior.length];
      }
    } else if (famNum === 2) {
      const inc2 = ['200~399만원', '400~599만원', '200~399만원', '400~599만원', '400~599만원', '200~399만원', '600~799만원'];
      householdIncome = inc2[seedInc % inc2.length];
    } else if (isEligibleFor800Plus) {
      householdIncome = '800만원 이상';
    } else {
      const incFam = [
        '400~599만원', '200~399만원', '400~599만원', '200~399만원',
        '600~799만원', '400~599만원', '200~399만원', '400~599만원',
        '400~599만원'
      ];
      householdIncome = incFam[seedInc % incFam.length];
    }
  }

  return {
    education,
    job,
    householdIncome,
    maritalStatus,
    familySize,
    childrenCount,
    surveyDistrict,
    surveyDong
  };
}

export function formatKbpiPurchaseExpSheetValue(cfg = {}, respondent = {}, slotNum = 1, sameCatUsedNorms = null) {
  const catName = String(cfg?.categoryName || cfg?.brandCategory || '').trim();
  const exp = String(cfg?.purchaseExp || '').trim();
  if (!catName) {
    if (exp === '없음') return '없음';
    return '';
  }
  if (exp === '없음') {
    return '없음';
  }
  if (isValidKbpiPurchasedBrandLabel(cfg?.topBrand)) {
    return String(cfg.topBrand).trim();
  }
  if (isValidKbpiPurchasedBrandLabel(exp)) {
    return exp;
  }
  const resolved = resolveDefaultKbpiPurchasedBrand({
    categoryName: catName,
    industryKey: cfg?.industryKey || '',
    region: respondent?.region || '서울',
    gender: respondent?.gender || respondent?.ceoGender || '',
    seq: Number(respondent?.seq || respondent?.index || 1),
    uid: respondent?.uid || '',
    slot: Number(cfg?.slot || slotNum || 1),
    priorSameCategoryNorms: sameCatUsedNorms
  });
  return resolved || '있음';
}

export function normalizeCategoryConfigs(rawConfigs = [], maxSlots = 20, respondentMeta = null) {
  const normalized = [];
  const count = Math.max(maxSlots, Array.isArray(rawConfigs) ? rawConfigs.length : 0);
  const sameCatUsedMap = new Map();

  for (let i = 0; i < count; i++) {
    const src = (Array.isArray(rawConfigs) && rawConfigs[i]) ? rawConfigs[i] : {};
    const catName = String(src.categoryName || src.brandCategory || '').trim();
    const expRaw = String(src.purchaseExp || '').trim();
    let purchaseExp = '';
    let topBrand = String(src.topBrand || '').trim();

    if (expRaw === '없음' || expRaw.toLowerCase() === 'none' || expRaw === 'X' || expRaw === '아니오') {
      purchaseExp = '없음';
      topBrand = '없음';
    } else if (expRaw === '있음' || expRaw.toLowerCase() === 'yes' || expRaw === 'O' || expRaw === '예') {
      purchaseExp = '있음';
    } else if (isValidKbpiPurchasedBrandLabel(expRaw)) {
      purchaseExp = '있음';
      topBrand = expRaw;
    }

    if (purchaseExp === '없음') {
      topBrand = '없음';
    } else if (catName && (purchaseExp === '있음' || isValidKbpiPurchasedBrandLabel(topBrand))) {
      if (!purchaseExp) purchaseExp = '있음';
      if (!isValidKbpiPurchasedBrandLabel(topBrand)) {
        const sameSet = sameCatUsedMap.get(catName) || null;
        topBrand = resolveDefaultKbpiPurchasedBrand({
          categoryName: catName,
          industryKey: src.industryKey || '',
          region: respondentMeta?.region || '서울',
          gender: respondentMeta?.gender || respondentMeta?.ceoGender || '',
          seq: Number(respondentMeta?.seq || respondentMeta?.index || 1),
          uid: respondentMeta?.uid || '',
          slot: i + 1,
          priorSameCategoryNorms: sameSet
        });
      }
      if (topBrand) {
        if (!sameCatUsedMap.has(catName)) sameCatUsedMap.set(catName, new Set());
        sameCatUsedMap.get(catName).add(
          topBrand.replace(/[\s()[\]{}·•,./'"`’‘“”_-]+/g, '').toLowerCase()
        );
      }
    }

    const entry = {
      slot: i + 1,
      industryKey: String(src.industryKey || '').trim(),
      categoryName: catName,
      purchaseExp,
      topBrand,
      channel: String(src.channel || '').trim()
    };
    if (Array.isArray(src.q1Brands) && src.q1Brands.length > 0) {
      entry.q1Brands = src.q1Brands.map(s => String(s || '').trim()).filter(Boolean);
    }
    if (Array.isArray(src.q3Adjectives) && src.q3Adjectives.length > 0) {
      entry.q3Adjectives = src.q3Adjectives.map(s => String(s || '').trim()).filter(Boolean);
    }
    if (Array.isArray(src.q3Reasons) && src.q3Reasons.length > 0) {
      entry.q3Reasons = src.q3Reasons.map(s => String(s || '').trim()).filter(Boolean);
    }
    if (Array.isArray(src.q3Cols) && src.q3Cols.length > 0) {
      entry.q3Cols = src.q3Cols;
    }
    if (src.q3Summary) {
      entry.q3Summary = String(src.q3Summary).trim();
    }
    normalized.push(entry);
  }
  return normalized;
}

function parseSheetPctNumber(val, formattedStr = '') {
  if (val === '' || val === null || val === undefined) return null;
  const fmt = String(formattedStr || '').trim();
  if (fmt.endsWith('%')) {
    const numFmt = parseFloat(fmt.replace(/[^0-9.-]/g, ''));
    if (!isNaN(numFmt)) return Math.max(0, Math.min(100, Math.round(numFmt)));
  }
  if (typeof val === 'string') {
    const s = val.trim();
    if (!s || s.startsWith('=')) return null;
    const hasPct = s.includes('%');
    const num = parseFloat(s.replace(/[^0-9.-]/g, ''));
    if (isNaN(num)) return null;
    if (!hasPct && num > 0 && num < 1) return Math.max(0, Math.min(100, Math.round(num * 100)));
    return Math.max(0, Math.min(100, Math.round(num)));
  }
  if (typeof val === 'number' && !isNaN(val)) {
    if (val > 0 && val < 1) return Math.max(0, Math.min(100, Math.round(val * 100)));
    return Math.max(0, Math.min(100, Math.round(val)));
  }
  return null;
}

function parseSheetIntNumber(val) {
  if (val === '' || val === null || val === undefined) return null;
  if (typeof val === 'number' && Number.isFinite(val)) {
    return Math.max(0, Math.round(val));
  }
  if (typeof val === 'string') {
    const s = val.trim();
    if (!s || s.startsWith('=')) return null;
    const num = parseFloat(s.replace(/[^0-9.-]/g, ''));
    if (Number.isFinite(num)) return Math.max(0, Math.round(num));
  }
  return null;
}

function computeKbpiTargetYesFromRate(totalCount, yesRate) {
  const tot = Math.max(0, Math.round(Number(totalCount || 0)));
  const rate = Math.max(0, Math.min(100, Number(yesRate ?? 75)));
  let targetYesCount = Math.round((tot * rate) / 100);
  if (rate > 0 && tot >= 8 && targetYesCount === 0) targetYesCount = 1;
  if (rate >= 100) targetYesCount = tot;
  if (rate <= 0) targetYesCount = 0;
  return targetYesCount;
}

/**
 * [비중설정] 시트(구글시트 3번 탭 및 로컬 XLSX 2번 탭) 2차원 행렬 생성
 * - 사용자가 C열(있다 비중 %)·D열(없다 비중 %) 또는 G열(목표 있음)·H열(목표 없음) 숫자를 변경하면 전 계정 시트 및 대시보드에 그대로 동기화됨
 */
export function buildKbpiUsageRateSheetMatrix({
  quotaDatabase = [],
  rateOverrides = null,
  targetCountOverrides = null,
  useFormulas = false
} = {}) {
  const catStatsMap = new Map();
  let totalSlots = 0;
  let totalYesSlots = 0;
  let totalNoSlots = 0;
  let lockedRespondentCount = 0;

  for (const row of (quotaDatabase || [])) {
    const qs = String(row?.quotaStatus || '').trim();
    const st = String(row?.status || '').trim();
    if (qs === 'completed' || st === '완료' || ((qs === 'pilot_done' && !/문항4/.test(st)) || /완료직전/.test(st))) {
      lockedRespondentCount++;
    }
    const cfgs = Array.isArray(row?.categoryConfigs) ? row.categoryConfigs : [];
    for (const cfg of cfgs) {
      const cName = String(cfg?.categoryName || '').trim();
      if (!cName) continue;
      if (!catStatsMap.has(cName)) {
        catStatsMap.set(cName, { total: 0, yes: 0, no: 0 });
      }
      const stat = catStatsMap.get(cName);
      stat.total++;
      totalSlots++;
      if (cfg?.purchaseExp === '없음') {
        stat.no++;
        totalNoSlots++;
      } else {
        stat.yes++;
        totalYesSlots++;
      }
    }
  }

  // 스캔된 출제 품목이 있으면 출제 인원 0명인 미출제/약칭 중복 품목은 제외하고 실제 출제 품목만 깔끔하게 표시
  if (catStatsMap.size === 0) {
    for (const entry of Object.values(KBPI_230_CODEBOOK)) {
      const codeName = String(entry?.name || '').trim();
      if (codeName && !catStatsMap.has(codeName)) {
        catStatsMap.set(codeName, { total: 0, yes: 0, no: 0 });
      }
    }
  }

  const items = Array.from(catStatsMap.entries()).map(([catName, stat]) => {
    let yesRate = getKbpiCategoryTargetYesRate(catName, 75, rateOverrides);
    const exactSpec = targetCountOverrides ? targetCountOverrides[catName] : null;
    const hasExactTarget = exactSpec != null && (
      typeof exactSpec === 'number' ||
      (typeof exactSpec === 'object' && (!exactSpec.refTotal || Number(exactSpec.refTotal) === stat.total))
    );
    let targetYesCount;
    if (hasExactTarget) {
      const rawCnt = typeof exactSpec === 'number' ? exactSpec : Number(exactSpec.targetYes);
      targetYesCount = Math.max(0, Math.min(stat.total, Math.round(rawCnt)));
      if (stat.total > 0) {
        yesRate = Math.max(0, Math.min(100, Math.round((targetYesCount / stat.total) * 100)));
      }
    } else {
      targetYesCount = computeKbpiTargetYesFromRate(stat.total, yesRate);
    }
    const noRate = 100 - yesRate;
    const targetNoCount = Math.max(0, stat.total - targetYesCount);
    const topBrands = getCuratedAwarenessList(catName).slice(0, 3).join(', ');
    return {
      catName,
      yesRate,
      noRate,
      tierLabel: describeKbpiUsageRateTier(yesRate),
      total: stat.total,
      targetYesCount,
      targetNoCount,
      actualYes: stat.yes,
      actualNo: stat.no,
      topBrands: topBrands || '-',
      demoRule: describeKbpiCategoryDemographicRule(catName)
    };
  });

  // 정렬: 출제 품목 우선 -> 없다 비중(%) 높은 순(95% 없다 -> 90% 없다 -> 80% 없다 -> ... -> 0% 없다) -> 출제수 많은 순 -> 가나다순
  items.sort((a, b) => {
    const aHas = a.total > 0 ? 1 : 0;
    const bHas = b.total > 0 ? 1 : 0;
    if (aHas !== bHas) return bHas - aHas;
    if (b.noRate !== a.noRate) return b.noRate - a.noRate;
    if (b.total !== a.total) return b.total - a.total;
    return a.catName.localeCompare(b.catName, 'ko');
  });

  const overallYesPct = totalSlots > 0 ? ((totalYesSlots / totalSlots) * 100).toFixed(1) : '0.0';
  const overallNoPct = totalSlots > 0 ? ((totalNoSlots / totalSlots) * 100).toFixed(1) : '0.0';

  const matrix = [
    [
      '★ 2027년 K-BPI 품목별 구입경험 비중 설정표',
      `C열[있다 비중(%)]·D열[없다 비중(%)] 또는 G열[목표 있음(명)]·H열[목표 없음(명)] 숫자를 수정하신 뒤 반영하시면 K-BPI 전 계정 시트(${KBPI_KNOWN_ACCOUNT_TABS.join(' · ')}) 구입경험란(구입브랜드명/없음)과 대시보드에 그대로 동기화됩니다.`,
      '', '', '', '', '', '', '', '', '', ''
    ],
    [
      '전체 요약',
      `실제 출제 총 ${items.length}개 산업군`,
      `현재 있음: ${totalYesSlots}칸 (${overallYesPct}%)`,
      `현재 없음: ${totalNoSlots}칸 (${overallNoPct}%)`,
      `완료/완료직전 보존: ${lockedRespondentCount}명`,
      `총 ${totalSlots}슬롯`,
      '', '', '', '', '', ''
    ],
    [
      '순번',
      '조사산업군',
      '있다 비중(%)',
      '없다 비중(%)',
      '생활빈도 등급',
      '출제 인원(명)',
      '목표 있음(명)',
      '목표 없음(명)',
      '현재 시트 있음(명)',
      '현재 시트 없음(명)',
      '대표 구입브랜드(인지도 1~3위)',
      '연령·성별 정합 기준'
    ]
  ];

  items.forEach((it, idx) => {
    const sheetRowNum = idx + 4; // 1-indexed row in Google Sheets
    matrix.push([
      idx + 1,
      it.catName,
      it.yesRate,
      useFormulas ? `=100-C${sheetRowNum}` : it.noRate,
      it.tierLabel,
      it.total,
      it.targetYesCount,
      it.targetNoCount,
      it.actualYes,
      it.actualNo,
      it.topBrands,
      it.demoRule
    ]);
  });

  return matrix;
}

/**
 * 워크북(XLSX)에서 [비중설정] 탭을 파싱하여 품목별 목표 '있다 비중(%)' 및 직접 지정 목표 인원(G/H열) 추출
 * - 사용자가 C열(있다 비중 %), D열(없다 비중 %), G열(목표 있음 명수), H열(목표 없음 명수) 중 어느 열을 수정했든 모두 정밀 감지!
 */
export function parseKbpiUsageRateSheet(
  wb,
  {
    tabName = KBPI_USAGE_RATE_TAB_NAME,
    baseOverrides = null
  } = {}
) {
  const ws = wb?.Sheets?.[tabName];
  if (!ws) {
    return {
      exists: false,
      rateOverrides: {},
      targetCountOverrides: {},
      customizedCategories: [],
      rowCount: 0
    };
  }

  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  let headerRowIdx = -1;
  for (let r = 0; r < Math.min(12, aoa.length); r++) {
    const joined = (aoa[r] || []).map(c => String(c || '').trim()).join('|');
    if (joined.includes('조사산업군') && (joined.includes('있다') || joined.includes('없다') || joined.includes('비중'))) {
      headerRowIdx = r;
      break;
    }
  }
  if (headerRowIdx < 0) {
    return {
      exists: true,
      rateOverrides: {},
      targetCountOverrides: {},
      customizedCategories: [],
      rowCount: 0
    };
  }

  const hdr = (aoa[headerRowIdx] || []).map(c => String(c || '').trim());
  const catCol = hdr.findIndex(h => /조사\s*산업군|품목|카테고리|브랜드\s*품목/.test(h));
  const yesCol = hdr.findIndex(h => /있다|있음/.test(h) && /비중|%|율/.test(h));
  const noCol = hdr.findIndex(h => /없다|없음/.test(h) && /비중|%|율/.test(h));
  const totalCol = hdr.findIndex(h => /출제\s*인원|총\s*인원|배정\s*인원/.test(h));
  const targetYesCol = hdr.findIndex(h => /목표/.test(h) && /있다|있음/.test(h));
  const targetNoCol = hdr.findIndex(h => /목표/.test(h) && /없다|없음/.test(h));

  if (catCol < 0 || (yesCol < 0 && noCol < 0)) {
    return {
      exists: true,
      rateOverrides: {},
      targetCountOverrides: {},
      customizedCategories: [],
      rowCount: 0
    };
  }

  const rateOverrides = {};
  const targetCountOverrides = {};
  const customizedCategories = [];
  let rowCount = 0;

  for (let r = headerRowIdx + 1; r < aoa.length; r++) {
    const row = aoa[r] || [];
    const catName = String(row[catCol] || '').trim();
    if (!catName) continue;

    const yesCellObj = yesCol >= 0 ? ws[XLSX.utils.encode_cell({ r, c: yesCol })] : null;
    const noCellObj = noCol >= 0 ? ws[XLSX.utils.encode_cell({ r, c: noCol })] : null;
    const yesVal = yesCol >= 0 ? parseSheetPctNumber(row[yesCol], yesCellObj?.w) : null;
    const noVal = noCol >= 0 ? parseSheetPctNumber(row[noCol], noCellObj?.w) : null;
    const totalVal = totalCol >= 0 ? parseSheetIntNumber(row[totalCol]) : null;
    const targetYesVal = targetYesCol >= 0 ? parseSheetIntNumber(row[targetYesCol]) : null;
    const targetNoVal = targetNoCol >= 0 ? parseSheetIntNumber(row[targetNoCol]) : null;
    if (yesVal === null && noVal === null && targetYesVal === null && targetNoVal === null) continue;

    const baseYes = getKbpiCategoryTargetYesRate(catName, 75, baseOverrides);
    const baseNo = 100 - baseYes;
    const noCellHasFormula = Boolean(noCellObj && typeof noCellObj.f === 'string' && noCellObj.f.trim() !== '');

    let resolvedYes = baseYes;
    let ratioDirectlyEdited = false;

    if (yesVal !== null && noVal !== null) {
      if (yesVal + noVal !== 100) {
        // C+D 합이 100이 아닐 때: G열(기존 목표 인원) 또는 baseYes와 비교해 사용자가 수정한 열 판별
        const gMatchesNo = (totalVal && targetYesVal !== null)
          ? (computeKbpiTargetYesFromRate(totalVal, 100 - noVal) === targetYesVal)
          : false;
        const gMatchesYes = (totalVal && targetYesVal !== null)
          ? (computeKbpiTargetYesFromRate(totalVal, yesVal) === targetYesVal)
          : false;

        if (!noCellHasFormula && ((noVal !== baseNo && yesVal === baseYes) || (gMatchesYes && !gMatchesNo))) {
          resolvedYes = 100 - noVal;
        } else {
          resolvedYes = yesVal;
        }
        ratioDirectlyEdited = true;
      } else {
        resolvedYes = yesVal;
        if (yesVal !== baseYes) ratioDirectlyEdited = true;
      }
    } else if (yesVal !== null) {
      resolvedYes = yesVal;
      if (yesVal !== baseYes) ratioDirectlyEdited = true;
    } else if (noVal !== null) {
      resolvedYes = 100 - noVal;
      if ((100 - noVal) !== baseYes) ratioDirectlyEdited = true;
    }

    // C/D 비율 열은 그대로인데 사용자가 G열[목표 있음(명)] 또는 H열[목표 없음(명)] 숫자를 직접 수정한 경우!
    if (!ratioDirectlyEdited && totalVal && totalVal > 0 && (targetYesVal !== null || targetNoVal !== null)) {
      const expYesFromSheetRate = computeKbpiTargetYesFromRate(totalVal, resolvedYes);
      const expNoFromSheetRate = Math.max(0, totalVal - expYesFromSheetRate);
      let chosenTargetYes = null;

      if (targetYesVal !== null && targetNoVal !== null) {
        if (targetYesVal !== expYesFromSheetRate && targetNoVal === expNoFromSheetRate) {
          chosenTargetYes = Math.max(0, Math.min(totalVal, targetYesVal));
        } else if (targetNoVal !== expNoFromSheetRate && targetYesVal === expYesFromSheetRate) {
          chosenTargetYes = Math.max(0, Math.min(totalVal, totalVal - targetNoVal));
        } else if (targetYesVal !== expYesFromSheetRate) {
          chosenTargetYes = Math.max(0, Math.min(totalVal, targetYesVal));
        }
      } else if (targetYesVal !== null && targetYesVal !== expYesFromSheetRate) {
        chosenTargetYes = Math.max(0, Math.min(totalVal, targetYesVal));
      } else if (targetNoVal !== null && targetNoVal !== expNoFromSheetRate) {
        chosenTargetYes = Math.max(0, Math.min(totalVal, totalVal - targetNoVal));
      }

      if (chosenTargetYes !== null) {
        resolvedYes = Math.max(0, Math.min(100, Math.round((chosenTargetYes / totalVal) * 100)));
        targetCountOverrides[catName] = {
          targetYes: chosenTargetYes,
          refTotal: totalVal
        };
      }
    }

    resolvedYes = Math.max(0, Math.min(100, Math.round(resolvedYes)));
    rateOverrides[catName] = resolvedYes;
    rowCount++;

    const defaultCodeYes = getKbpiCategoryTargetYesRate(catName, 75, null);
    if (resolvedYes !== defaultCodeYes || targetCountOverrides[catName] != null) {
      customizedCategories.push({
        categoryName: catName,
        yesRate: resolvedYes,
        noRate: 100 - resolvedYes,
        defaultYesRate: defaultCodeYes,
        ...(targetCountOverrides[catName] ? { targetYesCount: targetCountOverrides[catName].targetYes, refTotal: totalVal } : {})
      });
    }
  }

  return {
    exists: true,
    rateOverrides,
    targetCountOverrides,
    customizedCategories,
    rowCount
  };
}

export function resolveKbpiQuotaFilename(loginId = KBPI_DEFAULT_LOGIN_ID, ext = 'json', isBooster = false) {
  const cleanId = String(loginId || KBPI_DEFAULT_LOGIN_ID).trim() || KBPI_DEFAULT_LOGIN_ID;
  return isBooster
    ? `quota_kmac_kbpi_booster_${cleanId}.${ext}`
    : `quota_kmac_kbpi_${cleanId}.${ext}`;
}

export function persistKbpiQuotaDatabase({
  quotaDatabase = [],
  quotasDir = null,
  jsonPath = null,
  loginId = KBPI_DEFAULT_LOGIN_ID,
  tabName = null,
  rateOverrides = null,
  isBooster = null
} = {}) {
  const list = Array.isArray(quotaDatabase) ? quotaDatabase : [];
  if (list.length === 0) return null;

  const effLoginId = String(loginId || KBPI_DEFAULT_LOGIN_ID).trim();
  const effTabName = String(tabName || effLoginId || KBPI_DEFAULT_TAB_NAME).trim();
  const isBoosterOnly = isBooster !== null
    ? Boolean(isBooster)
    : (list.length > 0 && list.every(it => Number(it?.finalId || 0) >= 20000 || /^Q262010012/.test(String(it?.uid || ''))));
  const fileName = resolveKbpiQuotaFilename(effLoginId, 'json', isBoosterOnly);

  const resolvedJsonPath = jsonPath || (quotasDir ? path.join(quotasDir, fileName) : null);
  if (!resolvedJsonPath) return null;
  const resolvedXlsxPath = resolvedJsonPath.replace(/\.json$/i, '.xlsx');

  let prevCategoryRateOverrides = null;
  if (!rateOverrides && fs.existsSync(resolvedJsonPath)) {
    try {
      const prevJson = JSON.parse(fs.readFileSync(resolvedJsonPath, 'utf-8'));
      if (prevJson?.categoryRateOverrides && typeof prevJson.categoryRateOverrides === 'object') {
        prevCategoryRateOverrides = prevJson.categoryRateOverrides;
      }
    } catch (_) {
      // ignore
    }
  }
  const effectiveRateOverrides = rateOverrides || prevCategoryRateOverrides || null;

  let maxSlotCount = 20;
  for (const item of list) {
    if (Array.isArray(item.categoryConfigs) && item.categoryConfigs.length > maxSlotCount) {
      maxSlotCount = item.categoryConfigs.length;
    }
  }

  const enrichedList = list.map((it, idx) => {
    const seqNum = Number(it.seq || it.index || idx + 1);
    const regStr = String(it.region || '서울').trim();
    const demo = enrichKbpiRespondentDemographics({ ...it, loginId: effLoginId, seq: seqNum });
    const isCompletedLocked = it.quotaStatus === 'completed' || it.status === '완료' || String(it.uid || '').trim() === 'Q2620100101769';
    const expectedGpsLabel = resolveKbpiExpectedGpsLabel(regStr, effLoginId, demo.surveyDistrict);
    const needGpsFix = !isCompletedLocked && (!it.latitude || !it.longitude || it.gpsLabel !== expectedGpsLabel);
    const gpsPatch = needGpsFix
      ? computeKbpiGps(regStr, String(it.finalId || seqNum), seqNum, effLoginId, demo.surveyDistrict)
      : null;
    const mergedItem = {
      ...it,
      loginId: effLoginId,
      ...(gpsPatch ? { gpsLabel: gpsPatch.baseLabel, latitude: gpsPatch.latitude, longitude: gpsPatch.longitude } : {}),
      ...demo,
      seq: seqNum
    };
    return {
      ...mergedItem,
      categoryConfigs: normalizeCategoryConfigs(it.categoryConfigs, maxSlotCount, mergedItem)
    };
  });

  const payload = {
    surveyType: 'kmac_kbpi',
    projectId: '230',
    title: isBoosterOnly
      ? `[KMAC 부스터] 2027년 한국산업의브랜드파워(K-BPI) 조사 - ${effLoginId} (${enrichedList.length}명)`
      : `2027년 한국산업의브랜드파워(K-BPI) 조사 - ${effLoginId} (${enrichedList.length}명)`,
    loginId: effLoginId,
    googleSheetId: isBoosterOnly ? KBPI_BOOSTER_SHEET_ID : KBPI_DEFAULT_SHEET_ID,
    sheetTabName: effTabName,
    usageRateTabName: KBPI_USAGE_RATE_TAB_NAME,
    ...(effectiveRateOverrides ? { categoryRateOverrides: effectiveRateOverrides } : {}),
    totalCount: enrichedList.length,
    updatedAt: new Date().toISOString(),
    data: enrichedList,
    items: enrichedList
  };

  writeJsonAtomicSync(resolvedJsonPath, payload);

  const hasAnySymbol = enrichedList.some(x => String(x?.symbol || '').trim() !== '');
  const excelRows = enrichedList.map((it, idx) => {
    const configs = normalizeCategoryConfigs(it.categoryConfigs, maxSlotCount, it);
    const parsedAge = Number(it.age || it.ceoAge || 0);
    const cleanName = it.name || (/^미배정/.test(String(it.ceoName || '')) ? '' : (it.ceoName || ''));
    const row = {
      순번: Number(it.seq || it.index || idx + 1),
      지역: it.region || '',
      성별: it.gender || it.ceoGender || '',
      연령대: it.ageGroup || '',
      이름: cleanName,
      나이: parsedAge > 0 ? parsedAge : '',
      ...(hasAnySymbol ? { 기호: it.symbol || '' } : {}),
      전화번호: it.phone || '',
      진행상태: it.status || '대기',
      최종id: Number(it.finalId || 0),
      고유번호: it.uid || '',
      학력: it.education || '',
      직업: it.job || '',
      가구소득: it.householdIncome || '',
      결혼여부: it.maritalStatus || '',
      가족수: it.familySize || '',
      자녀수: it.childrenCount || '',
      조사구: it.surveyDistrict || '',
      조사동: it.surveyDong || ''
    };
    for (let s = 0; s < maxSlotCount; s++) {
      row[`브랜드${s + 1}`] = configs[s]?.categoryName || '';
      row[`구입경험${s + 1}`] = formatKbpiPurchaseExpSheetValue(configs[s], it, s + 1);
    }
    row.GPS기준 = it.gpsLabel || '';
    row.위도 = it.latitude || '';
    row.경도 = it.longitude || '';
    return row;
  });

  const rateMatrix = buildKbpiUsageRateSheetMatrix({
    quotaDatabase: enrichedList,
    rateOverrides: effectiveRateOverrides,
    useFormulas: false
  });

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet(excelRows);
  const wsRates = XLSX.utils.aoa_to_sheet(rateMatrix);
  XLSX.utils.book_append_sheet(wb, ws, effTabName);
  XLSX.utils.book_append_sheet(wb, wsRates, KBPI_USAGE_RATE_TAB_NAME);
  const dir = path.dirname(resolvedXlsxPath);
  if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(resolvedXlsxPath, XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }));

  return { jsonPath: resolvedJsonPath, xlsxPath: resolvedXlsxPath, data: enrichedList };
}

/**
 * 워크북(XLSX 객체)에서 K-BPI 2번 탭(5911000005645)을 파싱하여 기존 쿼터 DB와 안전 병합
 */
export function parseKbpiWorkbookAndMerge({
  wb,
  quotaDatabase = [],
  tabName = KBPI_DEFAULT_TAB_NAME
} = {}) {
  const ws = wb.Sheets[tabName] || (tabName === KBPI_DEFAULT_TAB_NAME ? (wb.Sheets[wb.SheetNames[1]] || wb.Sheets[wb.SheetNames[0]]) : null);
  if (!ws) {
    throw new Error(`스프레드시트에서 '${tabName}' 탭을 찾을 수 없습니다.`);
  }

  const rawRows = XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' });
  let headerRowIdx = 3;
  for (let r = 0; r < Math.min(10, rawRows.length); r++) {
    const rowArr = rawRows[r] || [];
    const rowStr = rowArr.join('|');
    if (
      (rowStr.includes('순번') || /^bpi$/i.test(String(rowArr[0] || '').trim()) || rowStr.includes('지역')) &&
      rowStr.includes('고유번호')
    ) {
      headerRowIdx = r;
      break;
    }
  }

  const headerCells = (rawRows[headerRowIdx] || []).map(h => String(h || '').trim());
  const findBaseColIdx = (regex, fallbackIdx) => {
    const found = headerCells.findIndex((h, idx) => idx <= 15 && regex.test(h));
    return found >= 0 ? found : fallbackIdx;
  };
  const regionCol = findBaseColIdx(/^지역$/, 1);
  const genderCol = findBaseColIdx(/^성별$/, 2);
  const ageGroupCol = findBaseColIdx(/^연령대$/, 3);
  const nameCol = findBaseColIdx(/^이름$/, 4);
  const ageCol = findBaseColIdx(/^나이$/, 5);
  const symbolCol = headerCells.findIndex((h, idx) => idx <= 12 && /^기호$/.test(h));
  const colShift = symbolCol >= 0 ? 1 : 0;
  const phoneCol = findBaseColIdx(/^전화번호$/, 6 + colShift);
  const statusCol = findBaseColIdx(/^진행\s*상태$/, 7 + colShift);
  const finalIdCol = findBaseColIdx(/^최종\s*id$/i, 8 + colShift);
  const uidCol = findBaseColIdx(/^고유\s*번호$/, 9 + colShift);

  const metaStartIdx = Math.max(10, uidCol + 1);
  const findColIdx = (regex) => headerCells.findIndex((h, idx) => idx >= metaStartIdx && regex.test(h));

  const eduCol = findColIdx(/^학력$/);
  const jobCol = findColIdx(/^직업$/);
  const incomeCol = findColIdx(/^(가구\s*소득|월평균\s*가구소득|소득)$/);
  const maritalCol = findColIdx(/^결혼\s*여부$/);
  const familyCol = findColIdx(/^가족\s*수$/);
  const childCol = findColIdx(/^자녀\s*수$/);
  const distCol = findColIdx(/^조사구$/);
  const dongCol = findColIdx(/^조사동$/);

  const slotCols = [];
  for (let c = metaStartIdx; c < headerCells.length; c++) {
    const h = headerCells[c];
    const bMatch = h.match(/^브랜드\s*(\d+)$/);
    if (bMatch) {
      const slotNum = Number(bMatch[1]);
      const nextHeader = headerCells[c + 1] || '';
      const hasExpCol = nextHeader.startsWith('구입경험');
      slotCols.push({
        slot: slotNum,
        brandCol: c,
        expCol: hasExpCol ? c + 1 : -1
      });
    }
  }

  const existingByUid = new Map(
    (quotaDatabase || []).filter(q => String(q.uid || '').trim()).map(q => [String(q.uid || '').trim(), q])
  );
  const existingBySeq = new Map(
    (quotaDatabase || []).map(q => [Number(q.seq || q.index), q])
  );

  const rankStatus = (qsVal = '', stLabel = '') => {
    if (qsVal === 'completed' || stLabel === '완료') return 5;
    if ((qsVal === 'pilot_done' && !/문항4/.test(stLabel)) || /완료직전/.test(stLabel)) return 4;
    if (qsVal === 'q4_wait' || /문항4/.test(stLabel)) return 3;
    if (qsVal === 'scanned' || /신상등록|스캔완료/.test(stLabel)) return 2;
    return 1;
  };

  let updatedCount = 0;
  const mergedList = [];

  // 타 조사원 계정 탭 전체 전화번호 + 동일 계정 내 비대상(기완료·타페이지) CAPI 등록 번호 + (부스터 시트일 때) 본조사 1,150건 기완료 번호 전수 수집
  const crossAccountPhoneOwner = new Map();
  const hasBoosterRowsInTab = rawRows.slice(headerRowIdx + 1).some(r => Number(r?.[finalIdCol] || 0) >= 20000);
  if (hasBoosterRowsInTab) {
    for (const [r1Ph, r1Desc] of Object.entries(KBPI_ROUND1_COMPLETED_PHONES || {})) {
      if (r1Ph && r1Ph.length >= 9) {
        crossAccountPhoneOwner.set(r1Ph, r1Desc);
      }
    }
  }
  const extOwners = resolveKbpiSeoulProfile(tabName)?.capiExternalPhoneOwners || {};
  for (const [extPh, extDesc] of Object.entries(extOwners)) {
    if (extPh && extPh.length >= 9) {
      crossAccountPhoneOwner.set(extPh, extDesc);
    }
  }
  for (const otherTab of (wb.SheetNames || [])) {
    if (otherTab === tabName || !/^\d{8,}$/.test(String(otherTab).trim())) continue;
    const otherWs = wb.Sheets[otherTab];
    if (!otherWs) continue;
    const otherRows = XLSX.utils.sheet_to_json(otherWs, { header: 1, defval: '' });
    const oHdrIdx = otherRows.findIndex(
      arr => Array.isArray(arr) && (arr.join('|').includes('순번') || /^bpi\|/i.test(arr.join('|'))) && arr.join('|').includes('전화번호')
    );
    if (oHdrIdx < 0) continue;
    const oHdr = (otherRows[oHdrIdx] || []).map(h => String(h || '').trim());
    const oSymIdx = oHdr.findIndex((h, idx) => idx <= 12 && /^기호$/.test(h));
    const oPhIdx = (() => {
      const idx = oHdr.findIndex((h, i) => i <= 14 && /^전화번호$/.test(h));
      return idx >= 0 ? idx : (6 + (oSymIdx >= 0 ? 1 : 0));
    })();
    for (let r = oHdrIdx + 1; r < otherRows.length; r++) {
      const oRow = otherRows[r];
      if (!oRow || oRow[0] === '' || oRow[0] === null || oRow[0] === undefined || isNaN(Number(oRow[0]))) continue;
      const oPh = normalizeKoreanPhone(oRow[oPhIdx] || '').replace(/\D/g, '');
      if (oPh.length >= 9 && !crossAccountPhoneOwner.has(oPh)) {
        crossAccountPhoneOwner.set(oPh, `${otherTab}#${oRow[0]}`);
      }
    }
  }

  // 동일 계정 탭 내 중복 전화번호 우선순위 판별:
  // 완료(rank 5)·완료직전(rank 4)·문항4대기(rank 3) 행이 최우선 소유권을 가지며,
  // 미실행(대기/신상등록·스캔완료, rank <= 2) 행이 동일 전화번호를 공유하면 행 순서와 무관하게 '번호중복 제외(확인필요)'로 격리
  const primaryWinnerSeqByPhone = new Map();
  for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    if (!row || row[0] === '' || row[0] === null || row[0] === undefined) continue;
    const seq = Number(row[0]);
    if (!seq || isNaN(seq)) continue;
    const rawUid = String(row[uidCol] || '').trim();
    const prev = (rawUid && existingByUid.get(rawUid)) || existingBySeq.get(seq) || {};
    const ph = normalizeKoreanPhone(row[phoneCol] || '').replace(/\D/g, '');
    if (ph.length < 9) continue;
    const stRaw = String(row[statusCol] || '').trim();
    let sQs = 'ready';
    if (stRaw === '완료') sQs = 'completed';
    else if (/완료직전/.test(stRaw)) sQs = 'pilot_done';
    else if (/문항4/.test(stRaw)) sQs = 'q4_wait';
    else if (/신상등록|스캔완료/.test(stRaw)) sQs = 'scanned';
    const effRank = Math.max(rankStatus(prev.quotaStatus, String(prev.status || '')), rankStatus(sQs, stRaw));
    const curWin = primaryWinnerSeqByPhone.get(ph);
    if (!curWin || effRank > curWin.rank) {
      primaryWinnerSeqByPhone.set(ph, { seq, rank: effRank });
    }
  }

  for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
    const row = rawRows[r];
    if (!row || row[0] === '' || row[0] === null || row[0] === undefined) continue;
    const seq = Number(row[0]);
    if (!seq || isNaN(seq)) continue;

    const rawUid = String(row[uidCol] || '').trim();
    const prev = (rawUid && existingByUid.get(rawUid)) || existingBySeq.get(seq) || {};
    const uid = rawUid || String(prev.uid || '').trim();
    const region = String(row[regionCol] || prev.region || '').trim();
    const gender = String(row[genderCol] || prev.gender || prev.ceoGender || '').trim();
    const name = String(row[nameCol] || '').trim();
    const ageRaw = String(row[ageCol] ?? '').trim();
    const ageNum = ageRaw !== '' && !isNaN(Number(ageRaw)) ? Number(ageRaw) : 0;
    const age = ageNum > 0 ? ageNum : '';
    const rawAgeGroup = String(row[ageGroupCol] || prev.ageGroup || '').trim();
    const ageGroup = ageNum >= 20 ? resolveAgeGroupLabel(ageNum) : (rawAgeGroup || (ageNum > 0 ? '10대' : ''));
    const symbol = symbolCol >= 0 ? String(row[symbolCol] ?? '').trim() : String(prev.symbol || '').trim();
    const phone = normalizeKoreanPhone(row[phoneCol] || '');
    const phoneDigits = phone.replace(/\D/g, '');
    const rawSheetStatus = String(row[statusCol] || '').trim();
    const rawFinalIdNum = Math.trunc(Number(row[finalIdCol] || 0));
    const finalId = String(rawFinalIdNum > 0 ? rawFinalIdNum : (prev?.finalId || '0'));

    const prevRank = rankStatus(prev.quotaStatus, String(prev.status || ''));
    const sheetPrelimRank = rawSheetStatus === '완료'
      ? 5
      : (/완료직전/.test(rawSheetStatus) ? 4 : (/문항4/.test(rawSheetStatus) ? 3 : (/신상등록|스캔완료/.test(rawSheetStatus) ? 2 : 1)));
    const effRowRank = Math.max(prevRank, sheetPrelimRank);
    const phoneWinner = phoneDigits.length >= 9 ? primaryWinnerSeqByPhone.get(phoneDigits) : null;
    const crossOwner = phoneDigits.length >= 9 ? crossAccountPhoneOwner.get(phoneDigits) : null;
    // 미실행(rank <= 2: 대기 또는 신상등록·스캔완료) 행이 동일 탭 또는 타 계정 탭의 행과 번호가 겹치면 번호중복 제외 처리
    const isDuplicateUnexecutedPhone = Boolean(
      effRowRank <= 2 &&
      ((phoneWinner && phoneWinner.seq !== seq) || crossOwner)
    );

    const isValidPhoneDigits = Boolean(
      phoneDigits &&
      (/^02\d{7,8}$/.test(phoneDigits) || /^(01[016789]|0[3-7]\d)\d{7,8}$/.test(phoneDigits))
    );
    const isInvalidPhoneFormat = Boolean(phone && !isValidPhoneDigits && effRowRank <= 2);

    const isMissingPerson = (!name || !phone || !ageNum || isDuplicateUnexecutedPhone || isInvalidPhoneFormat);
    const isPhoneChangedOnUnexecuted = Boolean(
      prevRank <= 2 &&
      phone &&
      prev.phone &&
      normalizeKoreanPhone(prev.phone) !== phone
    );
    const minPrevScannedThreshold = (Number(finalId) >= 20000 || /^Q262010012/.test(uid)) ? 8 : 15;
    const prevHasScannedCats = !isPhoneChangedOnUnexecuted &&
      Array.isArray(prev.categoryConfigs) &&
      prev.categoryConfigs.filter(c => c && c.categoryName).length >= minPrevScannedThreshold;
    const sheetStatus = isDuplicateUnexecutedPhone
      ? '번호중복 제외(확인필요)'
      : (isInvalidPhoneFormat
          ? '번호오류 제외(자리수 확인필요)'
          : ((!isMissingPerson && /빈칸|미할당|확인필요|번호미입력|번호오류/.test(rawSheetStatus))
              ? (prevHasScannedCats ? '신상등록·스캔완료' : '대기')
              : rawSheetStatus));

    let sheetQuotaStatus = 'ready';
    if (isDuplicateUnexecutedPhone || isInvalidPhoneFormat) sheetQuotaStatus = 'excluded';
    else if (sheetStatus === '완료') sheetQuotaStatus = 'completed';
    else if (/완료직전/.test(sheetStatus)) sheetQuotaStatus = 'pilot_done';
    else if (/문항4/.test(sheetStatus)) sheetQuotaStatus = 'q4_wait';
    else if (/신상등록|스캔완료/.test(sheetStatus)) sheetQuotaStatus = 'scanned';
    else if (isMissingPerson) sheetQuotaStatus = 'excluded';

    const sheetRank = rankStatus(sheetQuotaStatus, sheetStatus);
    const isSheetRowUnscanned = !isDuplicateUnexecutedPhone && !isInvalidPhoneFormat && (!sheetStatus || /^(미할당|할당|대기)$/.test(sheetStatus) || /빈칸|확인필요|번호미입력|번호오류/.test(rawSheetStatus));
    const ignoreStaleSheetMetaAndBrands = (isSheetRowUnscanned && prevRank < 2) || (prevRank >= 5 && prevHasScannedCats);
    const prevWasBlankPlaceholder = prevRank < 2 && /빈칸/.test(String(prev.status || ''));

    const isJungJaeJung = uid === 'Q2620100101769';
    const isLockedDoneRow = prevRank >= 4 || sheetRank >= 4;
    const lockCompletedMeta = isLockedDoneRow && prevHasScannedCats;
    const ignoreSheetDemographics = (isSheetRowUnscanned && prevRank < 2 && prevWasBlankPlaceholder) || lockCompletedMeta;
    const sheetEdu = (!ignoreSheetDemographics && eduCol >= 0) ? String(row[eduCol] ?? '').trim() : '';
    const sheetJob = (!ignoreSheetDemographics && jobCol >= 0) ? String(row[jobCol] ?? '').trim() : '';
    const sheetIncome = (!ignoreSheetDemographics && incomeCol >= 0) ? String(row[incomeCol] ?? '').trim() : '';
    const sheetMarital = (!ignoreSheetDemographics && maritalCol >= 0) ? String(row[maritalCol] ?? '').trim() : '';
    const sheetFamily = (!ignoreSheetDemographics && familyCol >= 0) ? String(row[familyCol] ?? '').trim() : '';
    const sheetChild = (!ignoreSheetDemographics && childCol >= 0) ? String(row[childCol] ?? '').trim() : '';
    const sheetDist = (!lockCompletedMeta && distCol >= 0) ? String(row[distCol] ?? '').trim() : '';
    const sheetDong = (!lockCompletedMeta && dongCol >= 0) ? String(row[dongCol] ?? '').trim() : '';

    const lockedQs = (prevRank >= 5 || sheetRank >= 5)
      ? 'completed'
      : (isLockedDoneRow ? 'pilot_done' : prev.quotaStatus);
    const lockedSt = (prevRank >= 5 || sheetRank >= 5)
      ? '완료'
      : (isLockedDoneRow ? '완료직전' : prev.status);

    const demo = enrichKbpiRespondentDemographics({
      seq,
      finalId,
      region,
      loginId: tabName,
      uid,
      quotaStatus: lockedQs,
      status: lockedSt,
      gender,
      age: ageNum,
      ageGroup,
      education: sheetEdu || (prevWasBlankOrAgeChanged ? '' : (prev.education || '')),
      job: sheetJob || (prevWasBlankOrAgeChanged ? '' : (prev.job || '')),
      householdIncome: sheetIncome || (prevWasBlankOrAgeChanged ? '' : (prev.householdIncome || '')),
      maritalStatus: sheetMarital || (prevWasBlankOrAgeChanged ? '' : (prev.maritalStatus || '')),
      familySize: sheetFamily || (prevWasBlankOrAgeChanged ? '' : (prev.familySize || '')),
      childrenCount: sheetChild || (prevWasBlankOrAgeChanged ? '' : (prev.childrenCount || '')),
      surveyDistrict: isJungJaeJung ? '노원구' : (sheetDist || prev.surveyDistrict || ''),
      surveyDong: isJungJaeJung ? '상계1동' : (sheetDong || prev.surveyDong || '')
    });

    const expectedLabel = isJungJaeJung
      ? '서울 노원구청'
      : resolveKbpiExpectedGpsLabel(region, tabName, demo.surveyDistrict);
    const gps = isJungJaeJung
      ? { baseLabel: '서울 노원구청', latitude: Number(prev.gpsLabel === '서울 노원구청' && prev.latitude ? prev.latitude : 37.654328), longitude: Number(prev.gpsLabel === '서울 노원구청' && prev.longitude ? prev.longitude : 127.056912) }
      : ((prev.latitude && prev.longitude && prev.gpsLabel === expectedLabel)
          ? { baseLabel: prev.gpsLabel, latitude: Number(prev.latitude), longitude: Number(prev.longitude) }
          : computeKbpiGps(region, finalId, seq, tabName, demo.surveyDistrict));

    for (const k of ['education', 'job', 'householdIncome', 'maritalStatus', 'familySize', 'childrenCount', 'surveyDistrict', 'surveyDong']) {
      if (demo[k] !== prev[k]) updatedCount++;
    }

    const maxSlot = Math.max(20, slotCols.length, Array.isArray(prev.categoryConfigs) ? prev.categoryConfigs.length : 0);
    const respMeta = { seq, uid, region, gender };
    const prevConfigs = normalizeCategoryConfigs(
      ((isSheetRowUnscanned && prevRank < 2) || isPhoneChangedOnUnexecuted) ? [] : (prev.categoryConfigs || []),
      maxSlot,
      respMeta
    );
    const sameCatUsedMap = new Map();

    if (!ignoreStaleSheetMetaAndBrands && !isPhoneChangedOnUnexecuted) {
      for (const sc of slotCols) {
        const idx = sc.slot - 1;
        const sheetBrand = String(row[sc.brandCol] || '').trim();
        const sheetExpRaw = sc.expCol >= 0 ? String(row[sc.expCol] || '').trim() : '';
        let normExp = '';
        let sheetPurchasedBrand = '';

        if (sheetExpRaw === '없음' || sheetExpRaw === '아니오' || sheetExpRaw.toUpperCase() === 'X' || sheetExpRaw.toLowerCase() === 'none') {
          normExp = '없음';
          sheetPurchasedBrand = '없음';
        } else if (sheetExpRaw === '있음' || sheetExpRaw === '예' || sheetExpRaw.toUpperCase() === 'O' || sheetExpRaw.toLowerCase() === 'yes') {
          normExp = '있음';
        } else if (isValidKbpiPurchasedBrandLabel(sheetExpRaw)) {
          normExp = '있음';
          sheetPurchasedBrand = sheetExpRaw;
        }

        if (sheetBrand && prevConfigs[idx].categoryName !== sheetBrand) {
          prevConfigs[idx].categoryName = sheetBrand;
          updatedCount++;
        }
        if (normExp && normExp !== prevConfigs[idx].purchaseExp) {
          prevConfigs[idx].purchaseExp = normExp;
          updatedCount++;
        }

        const effCat = prevConfigs[idx].categoryName;
        if (prevConfigs[idx].purchaseExp === '없음') {
          prevConfigs[idx].topBrand = '없음';
        } else if (sheetPurchasedBrand && prevConfigs[idx].topBrand !== sheetPurchasedBrand) {
          prevConfigs[idx].topBrand = sheetPurchasedBrand;
          updatedCount++;
        } else if (effCat && prevConfigs[idx].purchaseExp === '있음' && !isValidKbpiPurchasedBrandLabel(prevConfigs[idx].topBrand)) {
          const sameSet = sameCatUsedMap.get(effCat) || null;
          prevConfigs[idx].topBrand = resolveDefaultKbpiPurchasedBrand({
            categoryName: effCat,
            industryKey: prevConfigs[idx].industryKey || '',
            region,
            gender,
            seq,
            uid,
            slot: sc.slot,
            priorSameCategoryNorms: sameSet
          });
          updatedCount++;
        }

        if (effCat && isValidKbpiPurchasedBrandLabel(prevConfigs[idx].topBrand)) {
          if (!sameCatUsedMap.has(effCat)) sameCatUsedMap.set(effCat, new Set());
          sameCatUsedMap.get(effCat).add(
            prevConfigs[idx].topBrand.replace(/[\s()[\]{}·•,./'"`’‘“”_-]+/g, '').toLowerCase()
          );
        }
      }
    }

    let resolvedQuotaStatus;
    let nextStatus;
    if (isDuplicateUnexecutedPhone) {
      resolvedQuotaStatus = 'excluded';
      nextStatus = '번호중복 제외(확인필요)';
    } else if (isInvalidPhoneFormat) {
      resolvedQuotaStatus = 'excluded';
      nextStatus = '번호오류 제외(자리수 확인필요)';
    } else if (isMissingPerson && sheetRank === 1 && prevRank === 1) {
      resolvedQuotaStatus = 'excluded';
      nextStatus = (sheetStatus && !/^(대기|할당|미할당)$/.test(sheetStatus))
        ? sheetStatus
        : ((name && ageNum && !phone) ? '대기(번호미입력)' : '빈칸(해당 연령 없음)');
    } else if (!isMissingPerson && (prev.quotaStatus === 'excluded' || isPhoneChangedOnUnexecuted) && sheetRank <= 2) {
      resolvedQuotaStatus = prevHasScannedCats ? 'scanned' : 'ready';
      nextStatus = prevHasScannedCats
        ? '신상등록·스캔완료'
        : ((sheetStatus && !/빈칸|미할당|확인필요|번호미입력|번호오류/.test(sheetStatus)) ? sheetStatus : '대기');
    } else if (sheetRank > prevRank) {
      resolvedQuotaStatus = sheetQuotaStatus;
      nextStatus = sheetStatus;
    } else if (prevRank > sheetRank && prevRank >= 2) {
      resolvedQuotaStatus = prev.quotaStatus;
      nextStatus = prev.status || sheetStatus || '대기';
    } else {
      resolvedQuotaStatus = sheetQuotaStatus !== 'ready' ? sheetQuotaStatus : (prev.quotaStatus || 'ready');
      nextStatus = (sheetStatus && !/^미할당$/.test(sheetStatus)) ? sheetStatus : (prev.status || '대기');
    }
    if (/완료직전/.test(String(nextStatus || ''))) {
      resolvedQuotaStatus = 'pilot_done';
    } else if (String(nextStatus || '').trim() === '완료') {
      resolvedQuotaStatus = 'completed';
    }

    mergedList.push({
      ...prev,
      index: seq,
      seq,
      loginId: tabName,
      region,
      gender,
      ageGroup,
      name,
      ceoName: name || `미배정_${seq}`,
      companyName: `${name || '미배정'} (${region}·${gender}·${ageGroup})`,
      age,
      ceoAge: age,
      ceoGender: gender,
      ...(symbol ? { symbol } : {}),
      phone,
      phoneType: /^01[016789]/.test(phone) ? 'mobile' : 'landline',
      finalId,
      uid,
      gpsLabel: isJungJaeJung ? '서울 노원구청' : ((resolvedQuotaStatus === 'completed' && prev.gpsLabel) ? prev.gpsLabel : gps.baseLabel),
      latitude: isJungJaeJung ? gps.latitude : ((resolvedQuotaStatus === 'completed' && prev.latitude) ? prev.latitude : gps.latitude),
      longitude: isJungJaeJung ? gps.longitude : ((resolvedQuotaStatus === 'completed' && prev.longitude) ? prev.longitude : gps.longitude),
      ...demo,
      categoryConfigs: prevConfigs,
      status: nextStatus,
      quotaStatus: resolvedQuotaStatus,
      progress: resolvedQuotaStatus === 'completed' ? '100%' : ((isSheetRowUnscanned && prevRank < 2) ? '0%' : (prev.progress || '0%'))
    });
  }

  mergedList.sort((a, b) => Number(a.seq || a.index || 0) - Number(b.seq || b.index || 0));
  mergedList.forEach((it, idx) => {
    if (!it.index) it.index = it.seq || (idx + 1);
  });

  return { mergedList, updatedCount };
}

/**
 * 구글 스프레드시트 공개 XLSX 익스포트를 통해 최신 신상·배경변인 및 [브랜드N | 구입경험N] 설정을 실시간으로 읽어와 병합
 */
export async function pullKbpiSheetOverrides({
  quotaDatabase = [],
  sheetId = KBPI_DEFAULT_SHEET_ID,
  tabName = KBPI_DEFAULT_TAB_NAME,
  rateTabName = KBPI_USAGE_RATE_TAB_NAME,
  baseOverrides = null,
  applyRateSheet = false,
  quotasDir = null
} = {}) {
  const exportUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/export?format=xlsx&ts=${Date.now()}`;
  const res = await fetch(exportUrl, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`구글 스프레드시트 다운로드 실패 (HTTP ${res.status})`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const wb = XLSX.read(buf, { type: 'buffer' });
  const { mergedList, updatedCount } = parseKbpiWorkbookAndMerge({
    wb,
    quotaDatabase,
    tabName
  });

  const parsedRates = parseKbpiUsageRateSheet(wb, {
    tabName: rateTabName,
    baseOverrides
  });

  let rateAppliedStats = { updatedRespondents: 0, updatedSlots: 0 };
  if (applyRateSheet && parsedRates.exists && Object.keys(parsedRates.rateOverrides).length > 0) {
    rateAppliedStats = applyRealisticUsageRatesAcrossQuotaDb(mergedList, {
      preserveCompletedAndZq6: true,
      rateOverrides: parsedRates.rateOverrides,
      targetCountOverrides: parsedRates.targetCountOverrides
    });
    mergedList.forEach(item => {
      item.categoryConfigs = normalizeCategoryConfigs(item.categoryConfigs || [], 20, item);
    });
  }

  if (quotasDir && mergedList.length > 0) {
    persistKbpiQuotaDatabase({
      quotaDatabase: mergedList,
      quotasDir,
      loginId: tabName,
      tabName,
      rateOverrides: parsedRates.exists ? parsedRates.rateOverrides : baseOverrides
    });
  }

  return {
    success: true,
    totalCount: mergedList.length,
    updatedCount: updatedCount + rateAppliedStats.updatedSlots,
    rateSheetExists: parsedRates.exists,
    rateOverrides: parsedRates.rateOverrides,
    targetCountOverrides: parsedRates.targetCountOverrides,
    customizedCategories: parsedRates.customizedCategories,
    rateAppliedStats,
    quotaDatabase: mergedList
  };
}

let kbpiSheetWriteQueue = Promise.resolve();

/**
 * 실행 결과(H열 진행상태, K4:R154 배경변인·조사구·조사동, S4~ 브랜드N·구입경험N)를 구글 스프레드시트 탭에 직렬 안전 기입
 */
export function syncKbpiProgressToGoogleSheet(options = {}) {
  const runTask = async () => _syncKbpiProgressToGoogleSheetImpl(options);
  const nextPromise = kbpiSheetWriteQueue.then(runTask, runTask);
  kbpiSheetWriteQueue = nextPromise.catch(err => {
    console.warn(`[K-BPI 구글시트 동기화 큐 경고] ${err.message}`);
  });
  return nextPromise;
}

/**
 * 구글 스프레드시트 [비중설정] 전용 탭 생성·업데이트
 * - 원본 보호: '가이드' 탭 및 조사원 계정 응답자 탭('5911000005645', '6802000011999')은 protectedTabs로 완전 격리 보호
 */
export function syncKbpiUsageRateTabToGoogleSheet(options = {}) {
  const runTask = async () => _syncKbpiUsageRateTabToGoogleSheetImpl(options);
  const nextPromise = kbpiSheetWriteQueue.then(runTask, runTask);
  kbpiSheetWriteQueue = nextPromise.catch(err => {
    console.warn(`[K-BPI 비중설정 시트 동기화 경고] ${err.message}`);
  });
  return nextPromise;
}

async function _syncKbpiUsageRateTabToGoogleSheetImpl({
  quotaDatabase = [],
  rateOverrides = null,
  targetCountOverrides = null,
  sheetUrl = KBPI_DEFAULT_SHEET_URL,
  rateTabName = KBPI_USAGE_RATE_TAB_NAME
} = {}) {
  const matrix = buildKbpiUsageRateSheetMatrix({
    quotaDatabase,
    rateOverrides,
    targetCountOverrides,
    useFormulas: false
  });
  const sanitizeCell = (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const fullTsv = matrix.map(row => row.map(sanitizeCell).join('\t')).join('\n');

  const targetUrl = sheetUrl || KBPI_DEFAULT_SHEET_URL;
  const idMatch = String(targetUrl).match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  const spreadsheetId = idMatch ? idMatch[1] : KBPI_DEFAULT_SHEET_ID;
  const protectedTabs = ['가이드', ...KBPI_KNOWN_ACCOUNT_TABS];
  let resolvedRateGid = null;

  try {
    const res = await writeGoogleSheetData({
      spreadsheetId,
      sheetEditUrl: targetUrl,
      targetTabName: rateTabName,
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
        const existingTarget = tabState.tabs.find(t => t.name === rateTabName);

        if (existingTarget) {
          if (!existingTarget.isActive) {
            const exactLoc = page.locator('.docs-sheet-tab-name').filter({ hasText: new RegExp(`^\\s*${rateTabName}\\s*$`) }).first();
            await exactLoc.click({ timeout: 10000 });
            await page.waitForTimeout(1800);
          }
        } else {
          const addBtn = page.locator('.docs-sheet-add-button:not([aria-hidden="true"])').first();
          await addBtn.waitFor({ state: 'visible', timeout: 25000 });
          await addBtn.click({ timeout: 10000 });
          await page.waitForTimeout(2500);

          tabState = await readTabsState();
          if (!tabState.activeName || protectedTabs.includes(tabState.activeName)) {
            throw new Error(`새 시트 탭 추가 후 활성 탭 검증 실패 (활성 탭: "${tabState.activeName}")`);
          }

          const activeNameLoc = page.locator('.docs-sheet-active-tab .docs-sheet-tab-name').first();
          await activeNameLoc.dblclick({ timeout: 6000 }).catch(err => {
            console.warn(`[K-BPI 비중설정 탭 이름변경 더블클릭 경고]: ${err.message}`);
          });
          await page.waitForTimeout(500);
          await page.keyboard.press('Control+a');
          await page.keyboard.type(rateTabName, { delay: 40 });
          await page.keyboard.press('Enter');
          await page.waitForTimeout(1400);

          const checkAfterDbl = await readTabsState();
          if (checkAfterDbl.activeName !== rateTabName && !protectedTabs.includes(checkAfterDbl.activeName)) {
            const menuBtn = page.locator('.docs-sheet-active-tab .docs-sheet-tab-dropdown, .docs-sheet-active-tab').first();
            await menuBtn.click({ button: 'right', timeout: 5000 });
            await page.waitForTimeout(500);
            const renameItem = page.locator('.goog-menuitem-content', { hasText: /이름 바꾸기|Rename/i }).first();
            if ((await renameItem.count()) > 0) {
              await renameItem.click({ timeout: 5000 });
              await page.waitForTimeout(400);
              await page.keyboard.press('Control+a');
              await page.keyboard.type(rateTabName, { delay: 40 });
              await page.keyboard.press('Enter');
              await page.waitForTimeout(1400);
            }
          }
        }

        const verified = await readTabsState();
        if (!verified.activeName || protectedTabs.includes(verified.activeName) || verified.activeName !== rateTabName) {
          throw new Error(`목표 탭("${rateTabName}") 활성화 검증 실패 (현재 활성 탭: "${verified.activeName}")`);
        }

        const gidMatch = page.url().match(/gid=(\d+)/);
        if (gidMatch) resolvedRateGid = gidMatch[1];
      },
      label: 'KbpiUsageRateTabSync'
    });

    if (!res.synced) {
      return { success: false, error: res.error || '비중설정 시트 기입 실패' };
    }
    return {
      success: true,
      mode: res.mode,
      tabName: rateTabName,
      gid: resolvedRateGid,
      rowCount: matrix.length - 3
    };
  } catch (err) {
    return {
      success: false,
      error: err.message
    };
  }
}

/**
 * 구글시트 [비중설정] 탭의 있다/없다 비중 및 목표 인원(G/H열)을 읽어
 * 단일 계정 또는 다중 K-BPI 계정 통합 풀 전체에 일괄 반영 후 계정 시트 + [비중설정] 시트 동시 갱신
 */
export async function applyKbpiUsageRateSheetAcrossCampaigns({
  campaigns = [],
  primaryCampaignId = null,
  sheetId = KBPI_DEFAULT_SHEET_ID,
  sheetUrl = KBPI_DEFAULT_SHEET_URL,
  rateTabName = KBPI_USAGE_RATE_TAB_NAME,
  baseOverrides = null,
  quotasDir = null,
  syncBackToGoogleSheet = true,
  refreshUnexecutedTopBrands = false
} = {}) {
  const exportUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/export?format=xlsx&ts=${Date.now()}`;
  const res = await fetch(exportUrl, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`구글 스프레드시트 다운로드 실패 (HTTP ${res.status})`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const wb = XLSX.read(buf, { type: 'buffer' });

  const parsedRates = parseKbpiUsageRateSheet(wb, {
    tabName: rateTabName,
    baseOverrides
  });

  const mergedByCampId = new Map();
  const combinedPool = [];

  for (const camp of campaigns) {
    const accountTab = String(camp?.loginId || KBPI_DEFAULT_TAB_NAME).trim();
    let campQuota = Array.isArray(camp?.quotaDatabase) ? [...camp.quotaDatabase] : [];
    if (wb.Sheets[accountTab]) {
      try {
        const merged = parseKbpiWorkbookAndMerge({
          wb,
          quotaDatabase: campQuota,
          tabName: accountTab
        });
        if (merged?.mergedList?.length > 0) {
          campQuota = merged.mergedList;
        }
      } catch (mergeErr) {
        console.warn(`[K-BPI 다중계정 시트 병합 경고 - ${accountTab}] ${mergeErr.message}`);
      }
    }
    mergedByCampId.set(camp.id, { camp, accountTab, quotaDatabase: campQuota });
    combinedPool.push(...campQuota);
  }

  let rateAppliedStats = { updatedRespondents: 0, updatedSlots: 0 };
  if (parsedRates.exists && Object.keys(parsedRates.rateOverrides).length > 0 && combinedPool.length > 0) {
    rateAppliedStats = applyRealisticUsageRatesAcrossQuotaDb(combinedPool, {
      preserveCompletedAndZq6: true,
      rateOverrides: parsedRates.rateOverrides,
      targetCountOverrides: parsedRates.targetCountOverrides
    });
  }

  const syncedTabs = [];
  for (const [, entry] of mergedByCampId.entries()) {
    entry.quotaDatabase.forEach(item => {
      const isLockedExecuted =
        item.quotaStatus === 'completed' ||
        item.quotaStatus === 'pilot_done' ||
        item.status === '완료' ||
        /완료직전/.test(String(item.status || '')) ||
        (Array.isArray(item.categoryConfigs) && item.categoryConfigs.some(c => Array.isArray(c?.q1Brands) && c.q1Brands.length > 0));
      if (refreshUnexecutedTopBrands && !isLockedExecuted && Array.isArray(item.categoryConfigs)) {
        item.categoryConfigs.forEach(cfg => {
          if (cfg && cfg.categoryName) {
            if (cfg.purchaseExp === '있음') {
              cfg.topBrand = '';
            }
            cfg.channel = '';
          }
        });
      }
      item.categoryConfigs = normalizeCategoryConfigs(item.categoryConfigs || [], 20, item);
    });
    if (quotasDir && entry.quotaDatabase.length > 0) {
      persistKbpiQuotaDatabase({
        quotaDatabase: entry.quotaDatabase,
        quotasDir,
        loginId: entry.accountTab,
        tabName: entry.accountTab,
        rateOverrides: parsedRates.exists ? parsedRates.rateOverrides : baseOverrides
      });
    }
    const hasAnyScannedCats = entry.quotaDatabase.some(r =>
      Array.isArray(r.categoryConfigs) && r.categoryConfigs.some(c => c && c.categoryName)
    );
    if (syncBackToGoogleSheet && hasAnyScannedCats && wb.Sheets[entry.accountTab]) {
      const tabSync = await syncKbpiProgressToGoogleSheet({
        quotaDatabase: entry.quotaDatabase,
        sheetUrl: entry.camp?.googleSheetUrl || sheetUrl,
        tabName: entry.accountTab,
        rateOverrides: parsedRates.rateOverrides,
        quotasDir
      });
      syncedTabs.push({ accountTab: entry.accountTab, ...tabSync });
    }
  }

  let rateTabSyncRes = null;
  if (syncBackToGoogleSheet && combinedPool.length > 0) {
    rateTabSyncRes = await syncKbpiUsageRateTabToGoogleSheet({
      quotaDatabase: combinedPool,
      rateOverrides: parsedRates.rateOverrides,
      targetCountOverrides: parsedRates.targetCountOverrides,
      sheetUrl,
      rateTabName
    });
  }

  const primaryEntry = primaryCampaignId ? mergedByCampId.get(primaryCampaignId) : Array.from(mergedByCampId.values())[0];

  return {
    success: true,
    rateSheetExists: parsedRates.exists,
    rateOverrides: parsedRates.rateOverrides,
    targetCountOverrides: parsedRates.targetCountOverrides,
    customizedCategories: parsedRates.customizedCategories,
    rateAppliedStats,
    quotaDatabase: primaryEntry ? primaryEntry.quotaDatabase : [],
    updatedCampaigns: Array.from(mergedByCampId.entries()).map(([id, e]) => ({
      campaignId: id,
      accountTab: e.accountTab,
      quotaDatabase: e.quotaDatabase
    })),
    syncedTabs,
    rateTabSyncRes
  };
}

export async function applyKbpiUsageRateSheetAndSync({
  quotaDatabase = [],
  otherAccountQuotas = [],
  sheetId = KBPI_DEFAULT_SHEET_ID,
  sheetUrl = KBPI_DEFAULT_SHEET_URL,
  tabName = KBPI_DEFAULT_TAB_NAME,
  rateTabName = KBPI_USAGE_RATE_TAB_NAME,
  baseOverrides = null,
  quotasDir = null,
  syncBackToGoogleSheet = true
} = {}) {
  const pulled = await pullKbpiSheetOverrides({
    quotaDatabase,
    sheetId,
    tabName,
    rateTabName,
    baseOverrides,
    applyRateSheet: true,
    quotasDir
  });

  let respondentSyncRes = null;
  let rateTabSyncRes = null;

  if (syncBackToGoogleSheet) {
    respondentSyncRes = await syncKbpiProgressToGoogleSheet({
      quotaDatabase: pulled.quotaDatabase,
      sheetUrl,
      tabName,
      rateOverrides: pulled.rateOverrides,
      quotasDir
    });
    const combinedForRateTab = Array.isArray(otherAccountQuotas) && otherAccountQuotas.length > 0
      ? [...otherAccountQuotas, ...pulled.quotaDatabase]
      : pulled.quotaDatabase;
    rateTabSyncRes = await syncKbpiUsageRateTabToGoogleSheet({
      quotaDatabase: combinedForRateTab,
      rateOverrides: pulled.rateOverrides,
      targetCountOverrides: pulled.targetCountOverrides,
      sheetUrl,
      rateTabName
    });
  }

  return {
    success: true,
    rateSheetExists: pulled.rateSheetExists,
    rateOverrides: pulled.rateOverrides,
    targetCountOverrides: pulled.targetCountOverrides,
    customizedCategories: pulled.customizedCategories,
    rateAppliedStats: pulled.rateAppliedStats,
    quotaDatabase: pulled.quotaDatabase,
    respondentSyncRes,
    rateTabSyncRes
  };
}

async function _syncKbpiProgressToGoogleSheetImpl({
  quotaDatabase = [],
  sheetUrl = KBPI_DEFAULT_SHEET_URL,
  tabName = KBPI_DEFAULT_TAB_NAME,
  rateOverrides = null,
  quotasDir = null,
  forceRebalanceIncome = false
} = {}) {
  if (!Array.isArray(quotaDatabase) || quotaDatabase.length === 0) {
    return { success: false, error: '동기화할 쿼터 데이터가 없습니다.' };
  }

  const sorted = [...quotaDatabase]
    .sort((a, b) => Number(a.seq || a.index || 0) - Number(b.seq || b.index || 0))
    .map((it, idx) => ({
      ...it,
      ...enrichKbpiRespondentDemographics({
        ...it,
        loginId: tabName,
        seq: it.seq || it.index || idx + 1,
        ...(forceRebalanceIncome ? { forceRebalanceIncome: true } : {})
      })
    }));

  if (quotasDir) {
    persistKbpiQuotaDatabase({ quotaDatabase: sorted, quotasDir, loginId: tabName, tabName, rateOverrides });
  }

  const targetUrl = sheetUrl || KBPI_DEFAULT_SHEET_URL;
  const idMatch = String(targetUrl).match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  const spreadsheetId = idMatch ? idMatch[1] : KBPI_DEFAULT_SHEET_ID;

  // 사용자가 시트를 조사구·연령대 등으로 정렬했거나 '기호' 열을 추가한 경우 실제 시트 행/열 구조에 1:1 매칭
  let writeOrdered = sorted;
  let statusColIdx = 7;
  let uidColIdx = 9;
  let eduColIdx = 10;
  let hasSymbolCol = false;

  try {
    const preExportUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(spreadsheetId)}/export?format=xlsx&ts=${Date.now()}`;
    const preRes = await fetch(preExportUrl, { redirect: 'follow' });
    if (preRes.ok) {
      const preWb = XLSX.read(Buffer.from(await preRes.arrayBuffer()), { type: 'buffer' });
      const preWs = preWb.Sheets[tabName];
      if (preWs) {
        const preRows = XLSX.utils.sheet_to_json(preWs, { header: 1, defval: '' });
        let hdrRowIdx = 3;
        for (let r = 0; r < Math.min(10, preRows.length); r++) {
          const rs = (preRows[r] || []).join('|');
          if ((rs.includes('순번') || /^bpi\|/i.test(rs) || rs.includes('지역')) && rs.includes('고유번호')) {
            hdrRowIdx = r;
            break;
          }
        }
        const preHdr = (preRows[hdrRowIdx] || []).map(h => String(h || '').trim());
        const symIdx = preHdr.findIndex((h, i) => i <= 12 && /^기호$/.test(h));
        hasSymbolCol = symIdx >= 0;
        const stIdx = preHdr.findIndex((h, i) => i <= 15 && /^진행\s*상태$/.test(h));
        const uIdx = preHdr.findIndex((h, i) => i <= 15 && /^고유\s*번호$/.test(h));
        const eIdx = preHdr.findIndex((h, i) => i >= 9 && /^학력$/.test(h));
        if (stIdx >= 0) statusColIdx = stIdx;
        else if (hasSymbolCol) statusColIdx = 8;
        if (uIdx >= 0) uidColIdx = uIdx;
        else if (hasSymbolCol) uidColIdx = 10;
        if (eIdx >= 0) eduColIdx = eIdx;
        else if (hasSymbolCol) eduColIdx = 11;

        const byUid = new Map(sorted.filter(x => x.uid).map(x => [String(x.uid).trim(), x]));
        const bySeq = new Map(sorted.map(x => [Number(x.seq || x.index), x]));
        const candidateOrder = [];
        const usedSeqs = new Set();
        const dataStartRow = hdrRowIdx + 1;
        for (let r = dataStartRow; r < dataStartRow + sorted.length && r < preRows.length; r++) {
          const pr = preRows[r] || [];
          const rowUid = String(pr[uidColIdx] || '').trim();
          const rowSeq = Number(pr[0]);
          const matched = (rowUid && byUid.get(rowUid)) || (!isNaN(rowSeq) && rowSeq > 0 ? bySeq.get(rowSeq) : null);
          const mSeq = matched ? Number(matched.seq || matched.index) : 0;
          if (!matched || usedSeqs.has(mSeq)) break;
          usedSeqs.add(mSeq);
          candidateOrder.push(matched);
        }
        if (candidateOrder.length === sorted.length) {
          writeOrdered = candidateOrder;
        }
      }
    }
  } catch (preOrderWarn) {
    console.warn(`[K-BPI 시트 현재 정렬순서/열구조 확인 경고 - ${tabName}] ${preOrderWarn.message}`);
  }

  let maxSlots = 20;
  for (const item of writeOrdered) {
    if (Array.isArray(item.categoryConfigs) && item.categoryConfigs.length > maxSlots) {
      maxSlots = item.categoryConfigs.length;
    }
  }

  const sanitizeCell = (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();

  // 1) 진행상태 | 최종id | 고유번호 열 업데이트 (복사·붙여넣기로 빈칸이 된 최종id·고유번호도 자동 복구)
  const isContiguousStatusFidUid = (uidColIdx - statusColIdx) === 2;
  const statusTsv = writeOrdered
    .map(it => {
      const st = sanitizeCell(it.status || '대기');
      const fidNum = Number(it.finalId || 0);
      const fidCell = (!isNaN(fidNum) && fidNum > 0) ? String(Math.trunc(fidNum)) : '';
      const uidCell = sanitizeCell(it.uid || '');
      if (isContiguousStatusFidUid && uidCell) {
        return `${st}\t${fidCell}\t${uidCell}`;
      }
      return fidCell ? `${st}\t${fidCell}` : st;
    })
    .join('\n');

  // 2) 학력(K4 또는 L4):... (학력 | 직업 | 가구소득 | 결혼여부 | 가족수 | 자녀수 | 조사구 | 조사동 + 브랜드1..N / 구입경험1..N)
  const metaHeaders = ['학력', '직업', '가구소득', '결혼여부', '가족수', '자녀수', '조사구', '조사동'];
  const pairHeaders = [];
  for (let s = 1; s <= maxSlots; s++) {
    pairHeaders.push(`브랜드${s}`, `구입경험${s}`);
  }
  const trailingBlankCols = Array(12).fill('');
  const k4Lines = [[...metaHeaders, ...pairHeaders, ...trailingBlankCols].join('\t')];
  for (const it of writeOrdered) {
    const cfgs = normalizeCategoryConfigs(it.categoryConfigs, maxSlots, it);
    const sameCatUsedMap = new Map();
    const cells = [
      sanitizeCell(it.education),
      sanitizeCell(it.job),
      sanitizeCell(it.householdIncome),
      sanitizeCell(it.maritalStatus),
      sanitizeCell(it.familySize),
      sanitizeCell(it.childrenCount),
      sanitizeCell(it.surveyDistrict),
      sanitizeCell(it.surveyDong)
    ];
    for (let s = 0; s < maxSlots; s++) {
      const cName = cfgs[s]?.categoryName || '';
      const sameSet = cName ? (sameCatUsedMap.get(cName) || null) : null;
      const expOrBrand = formatKbpiPurchaseExpSheetValue(cfgs[s], it, s + 1, sameSet);
      if (cName && isValidKbpiPurchasedBrandLabel(expOrBrand)) {
        if (!sameCatUsedMap.has(cName)) sameCatUsedMap.set(cName, new Set());
        sameCatUsedMap.get(cName).add(
          expOrBrand.replace(/[\s()[\]{}·•,./'"`’‘“”_-]+/g, '').toLowerCase()
        );
      }
      cells.push(
        sanitizeCell(cName),
        sanitizeCell(expOrBrand)
      );
    }
    cells.push(...trailingBlankCols);
    k4Lines.push(cells.join('\t'));
  }
  const k4Tsv = k4Lines.join('\n');

  const otherProtectedTabs = ['가이드', KBPI_USAGE_RATE_TAB_NAME, ...KBPI_KNOWN_ACCOUNT_TABS]
    .filter(t => t !== tabName);
  const seoulNote = resolveKbpiSeoulProfile(tabName).sheetGpsNote;
  const lastDataRowNum = 4 + writeOrdered.length;

  const hasCompleteRegionGenderAge = writeOrdered.every(
    it => String(it.region || '').trim() && String(it.gender || it.ceoGender || '').trim() && String(it.ageGroup || '').trim()
  );
  const bcdTsv = hasCompleteRegionGenderAge
    ? writeOrdered
        .map(it => `${sanitizeCell(it.region)}\t${sanitizeCell(it.gender || it.ceoGender)}\t${sanitizeCell(it.ageGroup)}`)
        .join('\n')
    : '';

  const gpsNoteAnchor = `${XLSX.utils.encode_col(hasSymbolCol ? 7 : 6)}2`;
  const statusAnchor = `${XLSX.utils.encode_col(statusColIdx)}5`;
  const metaAnchor = `${XLSX.utils.encode_col(eduColIdx)}4`;
  const excessStartCol = XLSX.utils.encode_col(eduColIdx + 8 + maxSlots * 2);
  const excessEndCol = XLSX.utils.encode_col(eduColIdx + 8 + maxSlots * 2 + 11);
  const excessRange = `${excessStartCol}4:${excessEndCol}${lastDataRowNum}`;

  try {
    const res = await writeGoogleSheetData({
      spreadsheetId,
      sheetEditUrl: targetUrl,
      targetTabName: tabName,
      clearBeforeWrite: false,
      blocks: [
        { anchorCell: gpsNoteAnchor, tsvText: seoulNote },
        ...(bcdTsv ? [{ anchorCell: 'B5', tsvText: bcdTsv }] : []),
        { anchorCell: statusAnchor, tsvText: statusTsv },
        { anchorCell: metaAnchor, tsvText: k4Tsv }
      ],
      protectedTabs: otherProtectedTabs,
      ensureTabCallback: async (page) => {
        await page.locator('.docs-sheet-add-button:not([aria-hidden="true"])').first().waitFor({ state: 'visible', timeout: 25000 }).catch(err => {
          console.warn(`[K-BPI 시트 편집모드 대기 경고]: ${err.message}`);
        });
        const exactTabLoc = page.locator('.docs-sheet-tab-name').filter({ hasText: new RegExp(`^\\s*${tabName}\\s*$`) }).first();
        if ((await exactTabLoc.count()) > 0) {
          await exactTabLoc.click({ timeout: 10000 });
          await page.waitForTimeout(1800);
        }
        const activeTabName = await page.evaluate(() => {
          const el = document.querySelector('.docs-sheet-active-tab .docs-sheet-tab-name');
          return el ? (el.textContent || '').trim() : '';
        });
        if (activeTabName !== tabName) {
          throw new Error(`목표 탭("${tabName}") 선택 검증 실패 (현재 활성 탭: "${activeTabName}")`);
        }
        // 우측 잉여 중복 열만 정밀 정리 (하단 예비명단 및 '기호' 열 절대 미접촉)
        const nameBox = page.locator('#t-name-box');
        if ((await nameBox.count()) > 0 && lastDataRowNum >= 5) {
          await page.keyboard.press('Escape');
          await page.waitForTimeout(120);
          await nameBox.click({ timeout: 5000 });
          await page.waitForTimeout(150);
          await page.keyboard.press('Control+a');
          await page.keyboard.press('Backspace');
          await page.keyboard.type(excessRange, { delay: 20 });
          await page.keyboard.press('Enter');
          await page.waitForTimeout(350);
          const curRange = await page.evaluate(() => {
            const el = document.querySelector('#t-name-box');
            return el ? String(el.value || '').trim().toUpperCase() : '';
          }).catch(e => {
            console.warn('[K-BPI 잉여열 범위 확인 경고]', e.message);
            return '';
          });
          if (curRange === excessRange) {
            await page.keyboard.press('Delete');
            await page.waitForTimeout(300);
          }
        }
        await page.keyboard.press('Escape');
        await page.waitForTimeout(200);
      },
      label: 'KbpiSheetSync'
    });

    if (!res.synced) {
      return { success: false, error: res.error || '구글 시트 반영 실패' };
    }

    return {
      success: true,
      mode: res.mode,
      syncedRows: sorted.length,
      maxSlots
    };
  } catch (err) {
    return {
      success: false,
      error: err.message
    };
  }
}

/**
 * 신규 조사원 계정 탭(예: '6802000011999')의 원시 신상명세 시트를 읽어
 * K-BPI 표준 58열 포맷(상단 3행 메타 + 4행 헤더 + 학력·직업·가구소득·결혼·가족·자녀·조사구·조사동 + 브랜드1~20/구입경험1~20)으로 구성 후 구글시트 및 로컬 DB에 저장
 */
export async function formatAndSyncKbpiAccountTab({
  sheetId = KBPI_DEFAULT_SHEET_ID,
  sheetUrl = KBPI_DEFAULT_SHEET_URL,
  accountId = '6802000011999',
  scrapedCapiRows = null,
  initialSpareRows = null,
  maxSlots = 20,
  quotasDir = null,
  syncToGoogleSheet = true
} = {}) {
  const tabName = String(accountId).trim();
  const exportUrl = `https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/export?format=xlsx&ts=${Date.now()}`;
  const res = await fetch(exportUrl, { redirect: 'follow' });
  if (!res.ok) {
    throw new Error(`구글 스프레드시트 다운로드 실패 (HTTP ${res.status})`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  const wb = XLSX.read(buf, { type: 'buffer' });
  const ws = wb.Sheets[tabName];
  if (!ws && (!Array.isArray(scrapedCapiRows) || scrapedCapiRows.length === 0)) {
    throw new Error(`구글 스프레드시트에서 '${tabName}' 탭을 찾을 수 없습니다.`);
  }

  const rawRows = ws ? XLSX.utils.sheet_to_json(ws, { header: 1, defval: '' }) : [];
  let headerRowIdx = -1;
  for (let r = 0; r < Math.min(10, rawRows.length); r++) {
    const rowArr = rawRows[r] || [];
    const rowStr = rowArr.join('|');
    if (
      (rowStr.includes('순번') || /^bpi$/i.test(String(rowArr[0] || '').trim()) || rowStr.includes('지역')) &&
      (rowStr.includes('고유번호') || rowStr.includes('전화번호'))
    ) {
      headerRowIdx = r;
      break;
    }
  }
  if (headerRowIdx < 0 && (!Array.isArray(scrapedCapiRows) || scrapedCapiRows.length === 0)) {
    throw new Error(`'${tabName}' 탭에서 헤더 행(순번/전화번호/고유번호)을 찾을 수 없습니다.`);
  }

  const headerCells = headerRowIdx >= 0 ? (rawRows[headerRowIdx] || []).map(h => String(h || '').trim()) : [];
  const colOf = (rx) => headerCells.findIndex(h => rx.test(h));
  const eduCol = colOf(/^학력$/);
  const jobCol = colOf(/^직업$/);
  const incCol = colOf(/^(가구\s*소득|월평균\s*가구소득|소득)$/);
  const marCol = colOf(/^결혼\s*여부$/);
  const famCol = colOf(/^가족\s*수$/);
  const chCol = colOf(/^자녀\s*수$/);
  const distCol = colOf(/^조사구$/);
  const dongCol = colOf(/^조사동$/);

  const slotCols = [];
  for (let c = 10; c < headerCells.length; c++) {
    const m = headerCells[c].match(/^브랜드\s*(\d+)$/);
    if (m) {
      slotCols.push({
        slot: Number(m[1]),
        brandCol: c,
        expCol: (headerCells[c + 1] || '').startsWith('구입경험') ? c + 1 : -1
      });
    }
  }

  const assignedItems = [];
  const spareRows = [];
  const cleanPhone = (raw) => normalizeKoreanPhone(raw);

  if (headerRowIdx >= 0) {
    for (let r = headerRowIdx + 1; r < rawRows.length; r++) {
      const row = rawRows[r] || [];
      if (!row.some(c => String(c || '').trim() !== '')) continue;

      const seqRaw = String(row[0] ?? '').trim();
      const seqNum = seqRaw !== '' && !isNaN(Number(seqRaw)) ? Number(seqRaw) : 0;
      const region = String(row[1] || '').trim();
      const gender = String(row[2] || '').trim();
      const ageGroup = String(row[3] || '').trim();
      const name = String(row[4] || '').trim();
      const ageRaw = String(row[5] ?? '').trim();
      const ageNum = ageRaw !== '' && !isNaN(Number(ageRaw)) ? Number(ageRaw) : 0;
      const phone = cleanPhone(row[6]);
      const rawStatus = String(row[7] || '').trim();
      const finalIdRaw = String(row[8] ?? '').trim();
      const finalId = finalIdRaw !== '' && !isNaN(Number(finalIdRaw)) ? String(Math.trunc(Number(finalIdRaw))) : '';
      const uid = String(row[9] || '').trim();

      const existingDemo = {
        education: eduCol >= 0 ? String(row[eduCol] || '').trim() : '',
        job: jobCol >= 0 ? String(row[jobCol] || '').trim() : '',
        householdIncome: incCol >= 0 ? String(row[incCol] || '').trim() : '',
        maritalStatus: marCol >= 0 ? String(row[marCol] || '').trim() : '',
        familySize: famCol >= 0 ? String(row[famCol] || '').trim() : '',
        childrenCount: chCol >= 0 ? String(row[chCol] || '').trim() : '',
        surveyDistrict: distCol >= 0 ? String(row[distCol] || '').trim() : '',
        surveyDong: dongCol >= 0 ? String(row[dongCol] || '').trim() : ''
      };

      if (seqNum > 0 || uid) {
        const effSeq = seqNum || (assignedItems.length + 1);
        const demo = enrichKbpiRespondentDemographics({
          seq: effSeq,
          finalId: finalId || String(effSeq),
          region,
          loginId: tabName,
          gender,
          age: ageNum,
          ageGroup,
          ...existingDemo
        });
        const gps = computeKbpiGps(region, finalId || String(effSeq), effSeq, tabName, demo.surveyDistrict);
        const rawCfgs = [];
        for (const sc of slotCols) {
          rawCfgs[sc.slot - 1] = {
            slot: sc.slot,
            categoryName: String(row[sc.brandCol] || '').trim(),
            purchaseExp: sc.expCol >= 0 ? String(row[sc.expCol] || '').trim() : ''
          };
        }
        const isMissingPerson = !name || !phone || !ageNum || (/빈칸/.test(rawStatus) && (!name || !phone || !ageNum));
        const resolvedStatus = (!isMissingPerson && /빈칸/.test(rawStatus))
          ? '대기'
          : (rawStatus || (isMissingPerson ? '빈칸(해당 연령 없음)' : '대기'));
        let resolvedQuotaStatus = 'ready';
        if (resolvedStatus === '완료') resolvedQuotaStatus = 'completed';
        else if (/완료직전/.test(resolvedStatus)) resolvedQuotaStatus = 'pilot_done';
        else if (/신상등록|스캔완료/.test(resolvedStatus)) resolvedQuotaStatus = 'scanned';
        else if (isMissingPerson) resolvedQuotaStatus = 'excluded';

        const respMeta = { seq: effSeq, uid, region, gender };
        assignedItems.push({
          index: effSeq,
          seq: effSeq,
          loginId: tabName,
          region,
          gender,
          ageGroup,
          name,
          ceoName: name || `미배정_${effSeq}`,
          companyName: `${name || '미배정'} (${region}·${gender}·${ageGroup})`,
          age: ageNum > 0 ? ageNum : '',
          ceoAge: ageNum > 0 ? ageNum : '',
          ceoGender: gender,
          phone,
          phoneType: phone.startsWith('010') ? 'mobile' : 'landline',
          finalId,
          uid,
          gpsLabel: gps.baseLabel,
          latitude: gps.latitude,
          longitude: gps.longitude,
          ...demo,
          categoryConfigs: normalizeCategoryConfigs(rawCfgs, maxSlots, respMeta),
          status: resolvedStatus,
          quotaStatus: resolvedQuotaStatus,
          progress: resolvedQuotaStatus === 'completed' ? '100%' : '0%'
        });
      } else if (name || phone) {
        const spareSeedSeq = 200 + spareRows.length + 1;
        const demo = enrichKbpiRespondentDemographics({
          seq: spareSeedSeq,
          finalId: String(9000 + spareRows.length + 1),
          region,
          loginId: tabName,
          gender,
          age: ageNum,
          ageGroup,
          ...existingDemo
        });
        spareRows.push({
          region,
          gender,
          ageGroup,
          name,
          age: ageNum > 0 ? ageNum : '',
          phone,
          status: rawStatus || '미할당',
          ...demo
        });
      }
    }
  }

  // CAPI 포털에서 직접 스크랩한 슬롯 목록(예: 160부/180부)이 전달된 경우 시트 기존 행과 병합·생성
  if (Array.isArray(scrapedCapiRows) && scrapedCapiRows.length > 0) {
    const existingByUid = new Map(assignedItems.map(it => [String(it.uid || '').trim(), it]));
    const existingBySeq = new Map(assignedItems.map(it => [Number(it.seq), it]));
    const rebuilt = [];
    const extPhoneOwners = resolveKbpiSeoulProfile(tabName)?.capiExternalPhoneOwners || {};
    const setupCrossPhones = new Map();
    for (const [ep, ed] of Object.entries(extPhoneOwners)) {
      if (ep && ep.length >= 9) setupCrossPhones.set(ep, ed);
    }
    for (const otherTab of (wb.SheetNames || [])) {
      if (otherTab === tabName || !/^\d{8,}$/.test(String(otherTab).trim())) continue;
      const otherWs = wb.Sheets[otherTab];
      if (!otherWs) continue;
      const otherRows = XLSX.utils.sheet_to_json(otherWs, { header: 1, defval: '' });
      const oHdrIdx = otherRows.findIndex(
        arr => Array.isArray(arr) && (arr.join('|').includes('순번') || /^bpi\|/i.test(arr.join('|'))) && arr.join('|').includes('전화번호')
      );
      if (oHdrIdx < 0) continue;
      const oHdr = (otherRows[oHdrIdx] || []).map(h => String(h || '').trim());
      const oSymIdx = oHdr.findIndex((h, i) => i <= 12 && /^기호$/.test(h));
      const oPhIdx = (() => {
        const i = oHdr.findIndex((h, col) => col <= 14 && /^전화번호$/.test(h));
        return i >= 0 ? i : (6 + (oSymIdx >= 0 ? 1 : 0));
      })();
      for (let r = oHdrIdx + 1; r < otherRows.length; r++) {
        const oRow = otherRows[r];
        if (!oRow || oRow[0] === '' || isNaN(Number(oRow[0]))) continue;
        const oPh = cleanPhone(oRow[oPhIdx] || '').replace(/\D/g, '');
        if (oPh.length >= 9 && !setupCrossPhones.has(oPh)) {
          setupCrossPhones.set(oPh, `${otherTab}#${oRow[0]}`);
        }
      }
    }
    const seenSetupPhones = new Set();

    scrapedCapiRows.forEach((s, idx) => {
      const effSeq = Number(s.seqNo) || (idx + 1);
      const uid = String(s.uid || '').trim();
      const prev = (uid && existingByUid.get(uid)) || existingBySeq.get(effSeq) || {};
      const region = String(s.region || prev.region || '').trim();
      const gender = String(s.gender || prev.gender || '').trim();
      const ageGroup = String(s.ageGroup || prev.ageGroup || '').trim();
      const finalId = String(s.finalId || prev.finalId || '').trim();
      const name = String(s.name || prev.name || '').trim();
      const ageNum = Number(s.age || prev.age || 0);
      const phone = cleanPhone(s.phone || prev.phone || '');
      const phDigits = phone.replace(/\D/g, '');
      const capiDone = String(s.capiStatus || '').trim() === '완료';
      const isDupPhone = !capiDone && phDigits.length >= 9 && (setupCrossPhones.has(phDigits) || seenSetupPhones.has(phDigits));
      if (phDigits.length >= 9 && !isDupPhone) seenSetupPhones.add(phDigits);
      const isMissingPerson = !name || !phone || !ageNum || isDupPhone;
      const prevWasBlank = !String(prev.name || '').trim() || /빈칸/.test(String(prev.status || '')) || (ageNum > 0 && Number(prev.age || 0) !== ageNum);
      const demo = enrichKbpiRespondentDemographics({
        seq: effSeq,
        finalId: finalId || String(effSeq),
        region,
        loginId: tabName,
        gender,
        age: ageNum,
        ageGroup,
        education: s.education || (prevWasBlank ? '' : (prev.education || '')),
        job: s.job || (prevWasBlank ? '' : (prev.job || '')),
        householdIncome: s.householdIncome || (prevWasBlank ? '' : (prev.householdIncome || '')),
        maritalStatus: s.maritalStatus || (prevWasBlank ? '' : (prev.maritalStatus || '')),
        familySize: s.familySize || (prevWasBlank ? '' : (prev.familySize || '')),
        childrenCount: s.childrenCount || (prevWasBlank ? '' : (prev.childrenCount || '')),
        surveyDistrict: s.surveyDistrict || prev.surveyDistrict || '',
        surveyDong: s.surveyDong || prev.surveyDong || ''
      });
      const gps = computeKbpiGps(region, finalId || String(effSeq), effSeq, tabName, demo.surveyDistrict);
      const prevStatusClean = (!isMissingPerson && /빈칸/.test(String(prev.status || ''))) ? '' : prev.status;
      const resolvedStatus = capiDone
        ? '완료'
        : (isDupPhone
            ? '번호중복 제외(확인필요)'
            : (s.status || prevStatusClean || (isMissingPerson ? '빈칸(해당 연령 없음)' : '대기')));
      let resolvedQuotaStatus = 'ready';
      if (resolvedStatus === '완료') resolvedQuotaStatus = 'completed';
      else if (/완료직전/.test(resolvedStatus)) resolvedQuotaStatus = 'pilot_done';
      else if (/신상등록|스캔완료/.test(resolvedStatus)) resolvedQuotaStatus = 'scanned';
      else if (isMissingPerson) resolvedQuotaStatus = 'excluded';

      const respMeta = { seq: effSeq, uid, region, gender };
      rebuilt.push({
        index: effSeq,
        seq: effSeq,
        loginId: tabName,
        region,
        gender,
        ageGroup,
        name,
        ceoName: name || `미배정_${effSeq}`,
        companyName: `${name || '미배정'} (${region}·${gender}·${ageGroup})`,
        age: ageNum > 0 ? ageNum : '',
        ceoAge: ageNum > 0 ? ageNum : '',
        ceoGender: gender,
        phone,
        phoneType: phone.startsWith('010') ? 'mobile' : 'landline',
        finalId,
        uid,
        gpsLabel: gps.baseLabel,
        latitude: gps.latitude,
        longitude: gps.longitude,
        ...demo,
        categoryConfigs: normalizeCategoryConfigs(prev.categoryConfigs || [], maxSlots, respMeta),
        status: resolvedStatus,
        quotaStatus: resolvedQuotaStatus,
        progress: resolvedQuotaStatus === 'completed' ? '100%' : '0%'
      });
    });

    assignedItems.splice(0, assignedItems.length, ...rebuilt);
  }

  if (Array.isArray(initialSpareRows) && initialSpareRows.length > 0 && spareRows.length === 0) {
    initialSpareRows.forEach((spRaw, idx) => {
      const spareSeedSeq = 200 + idx + 1;
      const ageNum = Number(spRaw.age || 0);
      const demo = spRaw.skipDemographics
        ? {
            education: '',
            job: '',
            householdIncome: '',
            maritalStatus: '',
            familySize: '',
            childrenCount: '',
            surveyDistrict: '',
            surveyDong: ''
          }
        : enrichKbpiRespondentDemographics({
            seq: spareSeedSeq,
            finalId: String(9000 + idx + 1),
            region: spRaw.region || '서울',
            loginId: tabName,
            gender: spRaw.gender || '여',
            age: ageNum,
            ageGroup: spRaw.ageGroup || '30대',
            education: spRaw.education || '',
            job: spRaw.job || '',
            householdIncome: spRaw.householdIncome || '',
            maritalStatus: spRaw.maritalStatus || '',
            familySize: spRaw.familySize || '',
            childrenCount: spRaw.childrenCount || '',
            surveyDistrict: spRaw.surveyDistrict || '',
            surveyDong: spRaw.surveyDong || ''
          });
      spareRows.push({
        region: String(spRaw.region || '').trim(),
        gender: String(spRaw.gender || '').trim(),
        ageGroup: String(spRaw.ageGroup || '').trim(),
        name: String(spRaw.name || '').trim(),
        age: ageNum > 0 ? ageNum : (String(spRaw.age || '').trim() || ''),
        phone: cleanPhone(spRaw.phone || ''),
        status: String(spRaw.status || '미할당(예비)').trim(),
        ...demo
      });
    });
  }

  const totalCols = 18 + maxSlots * 2;
  const padRow = (arr) => {
    const copy = [...arr];
    while (copy.length < totalCols) copy.push('');
    return copy;
  };

  const pairHeaders = [];
  for (let s = 1; s <= maxSlots; s++) {
    pairHeaders.push(`브랜드${s}`, `구입경험${s}`);
  }

  const seoulProfForHeader = resolveKbpiSeoulProfile(tabName);
  const seoulHeaderNote = seoulProfForHeader.sheetGpsNote;
  const hasIncheonRows = assignedItems.some(it => String(it.region || '').includes('인천'));
  const incheonHeaderNote = hasIncheonRows ? (seoulProfForHeader.incheonGpsNote || 'gps 인천 인천구청') : '';
  const sheetMatrix = [
    padRow(['', '', 'https://isurvey.kmaresearch.co.kr/sy/login', '', '', '', '', seoulProfForHeader.surveyorLabel || '']),
    padRow(['아이디', tabName, '', '', '', '', seoulHeaderNote]),
    padRow(['', '', '', '', '', '', incheonHeaderNote]),
    [
      '순번', '지역', '성별', '연령대', '이름', '나이', '전화번호', '진행상태', '최종id', '고유번호',
      '학력', '직업', '가구소득', '결혼여부', '가족수', '자녀수', '조사구', '조사동',
      ...pairHeaders
    ]
  ];

  for (const it of assignedItems) {
    const cfgs = normalizeCategoryConfigs(it.categoryConfigs, maxSlots, it);
    const sameCatUsedMap = new Map();
    const rowCells = [
      it.seq,
      it.region,
      it.gender,
      it.ageGroup,
      it.name,
      it.age,
      it.phone,
      it.status,
      it.finalId ? Number(it.finalId) : '',
      it.uid,
      it.education,
      it.job,
      it.householdIncome,
      it.maritalStatus,
      it.familySize,
      it.childrenCount,
      it.surveyDistrict,
      it.surveyDong
    ];
    for (let s = 0; s < maxSlots; s++) {
      const cName = cfgs[s]?.categoryName || '';
      const sameSet = cName ? (sameCatUsedMap.get(cName) || null) : null;
      const expOrBrand = formatKbpiPurchaseExpSheetValue(cfgs[s], it, s + 1, sameSet);
      if (cName && isValidKbpiPurchasedBrandLabel(expOrBrand)) {
        if (!sameCatUsedMap.has(cName)) sameCatUsedMap.set(cName, new Set());
        sameCatUsedMap.get(cName).add(
          expOrBrand.replace(/[\s()[\]{}·•,./'"`’‘“”_-]+/g, '').toLowerCase()
        );
      }
      rowCells.push(cName, expOrBrand);
    }
    sheetMatrix.push(rowCells);
  }

  if (spareRows.length > 0) {
    sheetMatrix.push(padRow([])); // 빈 구분 행 1줄
    for (const sp of spareRows) {
      sheetMatrix.push(padRow([
        '',
        sp.region,
        sp.gender,
        sp.ageGroup,
        sp.name,
        sp.age,
        sp.phone,
        sp.status,
        '',
        '',
        sp.education,
        sp.job,
        sp.householdIncome,
        sp.maritalStatus,
        sp.familySize,
        sp.childrenCount,
        sp.surveyDistrict,
        sp.surveyDong
      ]));
    }
  }

  if (quotasDir && assignedItems.length > 0) {
    persistKbpiQuotaDatabase({
      quotaDatabase: assignedItems,
      quotasDir,
      loginId: tabName,
      tabName
    });
  }

  let googleSyncResult = null;
  if (syncToGoogleSheet) {
    const sanitizeCell = (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
    const fullTsv = sheetMatrix.map(r => r.map(sanitizeCell).join('\t')).join('\n');
    const otherProtected = ['가이드', KBPI_USAGE_RATE_TAB_NAME, ...KBPI_KNOWN_ACCOUNT_TABS]
      .filter(t => t !== tabName);
    let resolvedTabGid = null;

    const writeRes = await writeGoogleSheetData({
      spreadsheetId: sheetId,
      sheetEditUrl: sheetUrl,
      targetTabName: tabName,
      anchorCell: 'A1',
      clearBeforeWrite: true,
      tsvText: fullTsv,
      protectedTabs: otherProtected,
      ensureTabCallback: async (page) => {
        await page.waitForSelector('.docs-sheet-tab-name', { timeout: 25000 });
        await page.waitForTimeout(2000);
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
        const existingTarget = tabState.tabs.find(t => t.name === tabName);

        if (existingTarget) {
          if (!existingTarget.isActive) {
            const exactTabLoc = page.locator('.docs-sheet-tab-name').filter({ hasText: new RegExp(`^\\s*${tabName}\\s*$`) }).first();
            await exactTabLoc.click({ timeout: 10000 });
            await page.waitForTimeout(1800);
          }
        } else {
          const addBtn = page.locator('.docs-sheet-add-button:not([aria-hidden="true"])').first();
          await addBtn.waitFor({ state: 'visible', timeout: 25000 });
          await addBtn.click({ timeout: 10000 });
          await page.waitForTimeout(2500);

          tabState = await readTabsState();
          if (!tabState.activeName || otherProtected.includes(tabState.activeName)) {
            throw new Error(`새 시트 탭 추가 후 활성 탭 검증 실패 (활성 탭: "${tabState.activeName}")`);
          }

          const activeNameLoc = page.locator('.docs-sheet-active-tab .docs-sheet-tab-name').first();
          await activeNameLoc.dblclick({ timeout: 6000 }).catch(err => {
            console.warn(`[K-BPI 계정 탭(${tabName}) 이름변경 더블클릭 경고]: ${err.message}`);
          });
          await page.waitForTimeout(500);
          await page.keyboard.press('Control+a');
          await page.keyboard.type(tabName, { delay: 40 });
          await page.keyboard.press('Enter');
          await page.waitForTimeout(1400);

          const checkAfterDbl = await readTabsState();
          if (checkAfterDbl.activeName !== tabName && !otherProtected.includes(checkAfterDbl.activeName)) {
            const menuBtn = page.locator('.docs-sheet-active-tab .docs-sheet-tab-dropdown, .docs-sheet-active-tab').first();
            await menuBtn.click({ button: 'right', timeout: 5000 });
            await page.waitForTimeout(500);
            const renameItem = page.locator('.goog-menuitem-content', { hasText: /이름 바꾸기|Rename/i }).first();
            if ((await renameItem.count()) > 0) {
              await renameItem.click({ timeout: 5000 });
              await page.waitForTimeout(400);
              await page.keyboard.press('Control+a');
              await page.keyboard.type(tabName, { delay: 40 });
              await page.keyboard.press('Enter');
              await page.waitForTimeout(1400);
            }
          }
        }

        const activeTabName = await page.evaluate(() => {
          const el = document.querySelector('.docs-sheet-active-tab .docs-sheet-tab-name');
          return el ? (el.textContent || '').trim() : '';
        });
        if (activeTabName !== tabName || otherProtected.includes(activeTabName)) {
          throw new Error(`목표 탭("${tabName}") 활성화 확인 실패 (현재 활성 탭: "${activeTabName}")`);
        }
        const gidMatch = page.url().match(/gid=(\d+)/);
        if (gidMatch) resolvedTabGid = gidMatch[1];
      },
      label: `KbpiAccountSetup_${tabName}`
    });
    googleSyncResult = { ...writeRes, gid: resolvedTabGid };
  }

  return {
    success: true,
    accountId: tabName,
    assignedCount: assignedItems.length,
    spareCount: spareRows.length,
    assignedItems,
    spareRows,
    googleSyncResult
  };
}
