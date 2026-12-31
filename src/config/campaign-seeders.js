/**
 * 서버 기동 시 비정상 중단된 running 상태 초기화 및 기본 캠페인 자동 시드 모듈
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import * as XLSX from 'xlsx';
import { writeJsonAtomicSync, writeBufferAtomicSync } from '../utils/atomic-file.js';
import { resolveQuotaReadPath, writeQuotaJsonRuntime, listMergedQuotaFiles } from '../services/quota-storage.js';
import {
  isCampaignPurged,
  runTerminatedTraditionalStoreCleanup
} from '../services/campaign-archive.js';

const __seederDir = path.dirname(fileURLToPath(import.meta.url));

export function seedInitialCampaigns({
  CampaignStore: rawCampaignStore,
  SettlementStore = null,
  quotasDir,
  findHrcQuotaJsonPath,
  findHrcBizQuotaJsonPath,
  findGlobalriQuotaJsonPath,
  GALLUP_20263603_DEFAULT_URL
}) {
  // 사용자가 삭제·아카이브 처리한 시드 캠페인이 서버 재기동 시 다시 자동 생성되지 않도록 공통 차단
  const CampaignStore = {
    ...rawCampaignStore,
    createCampaign(data = {}) {
      if (data?.id && isCampaignPurged(data.id)) {
        return null;
      }
      return rawCampaignStore.createCampaign(data);
    }
  };

  const runSeed = () => {
  try {
    // 종료된 [전통시장 점포 경영 실태 (온누리)] (kstat_store & quota_onnuri_*) 캠페인·쿼터 요약 아카이브 백업 후 정리
    runTerminatedTraditionalStoreCleanup({
      CampaignStore: rawCampaignStore,
      SettlementStore,
      quotasDir
    });

    const allBootCamps = CampaignStore.getAllCampaigns();
    allBootCamps.forEach(camp => {
      let needSave = false;
      if (camp.status === 'running') {
        camp.status = 'ready';
        needSave = true;
      }
      if (Array.isArray(camp.quotaDatabase)) {
        camp.quotaDatabase.forEach(q => {
          if (q.quotaStatus === 'running') {
            q.quotaStatus = 'ready';
            needSave = true;
          }
        });
        if (!camp.manualCompleted && camp.status === 'completed' && (camp.surveyType === 'globalri_literacy' || camp.surveyType === 'gallup_return_farm' || camp.surveyType === 'gallup_agriwork' || camp.surveyType === 'kmac_kbpi' || camp.surveyType === 'hrc_energy' || camp.surveyType === 'energy_transport_private' || camp.surveyType === 'energy_transport_commercial' || camp.surveyType === 'daanal_unfair_trade' || camp.surveyType === 'public_lang_vulnerable' || camp.surveyType === 'metrix_disability')) {
          const hasUnrunReady = camp.surveyType === 'hrc_energy'
            ? camp.quotaDatabase.some(q => q.selectionType === '선정' && (!q.quotaStatus || q.quotaStatus === 'ready'))
            : camp.quotaDatabase.some(q => !q.quotaStatus || q.quotaStatus === 'ready');
          if (hasUnrunReady) {
            camp.status = 'ready';
            needSave = true;
          }
        }
      }
      if (needSave) {
        CampaignStore.updateCampaign(camp.id, { status: camp.status, quotaDatabase: camp.quotaDatabase });
      }
    });

    // 2025년 기준 에너지총조사 [건물] 10개 조사원 캠페인 자동 시드
    const hrcSeedSpecs = [
      {
        id: 'camp_hrc_energy_700275',
        loginId: '700275',
        surveyorName: '강영미',
        title: '2025년 기준 에너지총조사 [건물] - 700275 (강영미 / 선정 70건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 서울 노원구 및 그외 (선정 70건 / 대체 149건 · 기입력 보존)'
      },
      {
        id: 'camp_hrc_energy_700277',
        loginId: '700277',
        surveyorName: '강경옥',
        title: '2025년 기준 에너지총조사 [건물] - 700277 (강경옥 / 선정 58건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 인천 부평구 및 그외 (선정 58건 / 대체 128건 · 기입력 보존)'
      },
      {
        id: 'camp_hrc_energy_701493',
        loginId: '701493',
        surveyorName: '김정례',
        title: '2025년 기준 에너지총조사 [건물] - 701493 (김정례 / 선정 117건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 서울 노원구/그외 + 인천 연수·남동·미추홀 (선정 117건 / 대체 292건 · 기입력 보존)'
      },
      {
        id: 'camp_hrc_energy_701494',
        loginId: '701494',
        surveyorName: '유희정',
        requirePhone: true,
        title: '2025년 기준 에너지총조사 [건물] - 701494 (유희정 / 전화번호 확보 선정 53건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 서울 구로구·송파구·용산구 (전화번호 확보 선정 53건 · 구글시트 가이드 연동)'
      },
      {
        id: 'camp_hrc_energy_700193',
        loginId: '700193',
        surveyorName: '강영미',
        requirePhone: true,
        title: '2025년 기준 에너지총조사 [건물] - 700193 (강영미 / 선정 5건 · 전화번호 확보 15건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 서울 노원구 (선정 5건 / 대체 10건 · 전화번호 확보분 · 구글시트 가이드 연동)'
      },
      {
        id: 'camp_hrc_energy_700189',
        loginId: '700189',
        surveyorName: '김정례',
        requirePhone: true,
        title: '2025년 기준 에너지총조사 [건물] - 700189 (김정례 / 선정 15건 · 전화번호 확보 25건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 경기 남양주시 (선정 15건 / 대체 10건 · 전화번호 확보분 · 구글시트 가이드 연동)'
      },
      {
        id: 'camp_hrc_energy_701492',
        loginId: '701492',
        surveyorName: '문선영',
        requirePhone: true,
        title: '2025년 기준 에너지총조사 [건물] - 701492 (문선영 / 전화번호 확보 선정 76건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 경기 수원·안양·안산·화성·용인 등 (전화번호 확보 선정 76건 · 구글시트 가이드 연동)'
      },
      {
        id: 'camp_hrc_energy_700550',
        loginId: '700550',
        surveyorName: '최미자',
        requirePhone: true,
        title: '2025년 기준 에너지총조사 [건물] - 700550 (최미자 / 전화번호 확보 선정 72건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 서울 동대문·종로·중구·용산·금천 외 (전화번호 확보 선정 72건 · 구글시트 가이드 연동)'
      },
      {
        id: 'camp_hrc_energy_701495',
        loginId: '701495',
        surveyorName: '김재순',
        requirePhone: true,
        title: '2025년 기준 에너지총조사 [건물] - 701495 (김재순 / 전화번호 확보 선정 69건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 경기 남양주·구리·의정부·화성 외 (전화번호 확보 선정 69건 · 구글시트 가이드 연동)'
      },
      {
        id: 'camp_hrc_energy_701497',
        loginId: '701497',
        surveyorName: '정소영',
        requirePhone: true,
        title: '2025년 기준 에너지총조사 [건물] - 701497 (정소영 / 전화번호 확보 선정 73건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 서울 강남·서초·영등포·송파 외 서초/성북 열 (전화번호 확보 선정 73건 · 구글시트 가이드 연동)'
      },
      // 시트2 (1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w) 추가 건물 조사 6개 캠페인
      {
        id: 'camp_hrc_energy_700550_s2_22',
        loginId: '700550',
        surveyorName: '최미자',
        filePrefix: 'quota_hrc_energy_s2b_2025_700550_최미자',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=1769594871#gid=1769594871',
        requirePhone: true,
        title: '2025년 기준 에너지총조사 [건물 · 시트2] - 700550 (최미자 / 추가 선정 22건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 시트2 서울 용산·동대문·종로·중구 (추가 선정 22건 + 대체명단 7건 · 주용도별 정렬 및 구글시트2 실시간 연동)'
      },
      {
        id: 'camp_hrc_energy_701495_s2',
        loginId: '701495',
        surveyorName: '김재순',
        filePrefix: 'quota_hrc_energy_s2_2025_701495_김재순',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=588300218#gid=588300218',
        requirePhone: true,
        title: '2025년 기준 에너지총조사 [건물 · 시트2] - 701495 (김재순 / 추가 선정 24건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 시트2 경기 북부 의정부·남양주·구리 (추가 선정 24건 + 대체명단 9건 · 주용도별 정렬 및 구글시트2 실시간 연동)'
      },
      {
        id: 'camp_hrc_energy_700550_s2',
        loginId: '700550',
        surveyorName: '최미자',
        filePrefix: 'quota_hrc_energy_s2_2025_700550_최미자',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=1518131174#gid=1518131174',
        requirePhone: true,
        title: '2025년 기준 에너지총조사 [건물 · 시트2] - 700550 (최미자-유희정 / 2차 추가 선정 6건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 시트2 서울 종로·중구·용산·동대문 최미자700550-유희정 탭 (선정 6건 · 구글시트2 가이드 연동)'
      },
      {
        id: 'camp_hrc_energy_701492_s2',
        loginId: '701492',
        surveyorName: '문선영',
        filePrefix: 'quota_hrc_energy_s2_2025_701492_문선영',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=142748559#gid=142748559',
        requirePhone: true,
        title: '2025년 기준 에너지총조사 [건물 · 시트2] - 701492 (우순경·문선영 / 2차 추가 선정 32건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 시트2 경기 성남·안양·평택·고양·화성 외 (2차 추가 선정 32건 · 구글시트2 가이드 연동)'
      },
      {
        id: 'camp_hrc_energy_700193_s2',
        loginId: '700193',
        surveyorName: '강영미',
        filePrefix: 'quota_hrc_energy_s2_2025_700193_강영미',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=0#gid=0',
        requirePhone: true,
        title: '2025년 기준 에너지총조사 [건물 · 시트2] - 700193 (강영미 / 2차 추가 선정 31건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 시트2 서울 노원구 (2차 추가 선정 31건 · 구글시트2 가이드 연동)'
      },
      {
        id: 'camp_hrc_energy_700832',
        loginId: '700832',
        surveyorName: '노영미',
        filePrefix: 'quota_hrc_energy_2025_700832_노영미',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=1088705694#gid=1088705694',
        requirePhone: false,
        title: '2025년 기준 에너지총조사 [건물 · 시트2] - 700832 (노영미 / 선정 60건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 시트2 인천 남동·미추홀·연수·서구 외 (선정 60건 · 연락처 확보분 우선 자동체크 및 시트2 실시간 동기화 지원)'
      },
      {
        id: 'camp_hrc_energy_700610',
        loginId: '700610',
        surveyorName: '지연옥',
        filePrefix: 'quota_hrc_energy_2025_700610_송파',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=356407413#gid=356407413',
        requirePhone: true,
        title: '2025년 기준 에너지총조사 [건물 · 시트2] - 700610 (지연옥 · 서울 송파구 / 선정 35건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 시트2 서울 송파구 (전수층 14 + 본표본 20 + 예비 1 = 선정 35건 · 주용도별 정렬 · 연락처 35건 완비 · 구글시트2 실시간 동기화 지원)'
      },
      {
        id: 'camp_hrc_energy_700199',
        loginId: '700199',
        surveyorName: '700199',
        filePrefix: 'quota_hrc_energy_2025_700199_인천서해',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=1159243944#gid=1159243944',
        requirePhone: false,
        title: '2025년 기준 에너지총조사 [건물 · 시트2] - 700199 (인천 서해구 / 선정 26건 · 연락처 확보 21건)',
        description: '한국리서치 TAPI(2026-89-0342C) 건물 부문 조사 · 시트2 인천 서해구 제1종·제2종근린생활시설 (본표본 12 + 예비표본 14 = 선정 26건 · 연락처 확보 21건 우선 자동체크 및 시트2 실시간 동기화 지원)'
      },
      {
        id: 'camp_hrc_energy_701341',
        loginId: '701341',
        surveyorName: '박순애',
        filePrefix: 'quota_hrc_energy_2025_701341_박순애',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=863622044#gid=863622044',
        requirePhone: true,
        hrcEnergyPolicy: {
          preserveExistingInputs: true,
          prioritizeSelectedOverReplacement: true,
          pacingMode: 'human',
          buildingTargetLoiMinutes: 8.5,
          buildingMinLoiMinutes: 7.0,
          buildingMaxLoiMinutes: 10.0,
          commercialTargetLoiMinutes: 3.5,
          interSurveyDelayMinSec: 10,
          interSurveyDelayMaxSec: 24
        },
        title: '2025년 기준 에너지총조사 [건물 · 시트2] - 701341 (박순애 · 대구 달성/경북 고령·성주 / 선정 26건 · 7~10분 차등 페이싱)',
        description: '에너지총조사.com 참여번호(HXX-8XX-XXX) 직결 건물 부문 조사 · 시트2 대구 달성군 22건 + 경북 고령·성주군 4건 (본표본 26건 · 연락처 26건 완비 · 설문별 7분~10분 차등 분산 페이싱 적용)'
      },
      {
        id: 'camp_hrc_energy_sheet8_bldg',
        loginId: '701495',
        surveyorName: '송춘희·김재순',
        filePrefix: 'quota_hrc_energy_2025_sheet8_송춘희_김재순',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=2013420843#gid=2013420843',
        requirePhone: false,
        hrcEnergyPolicy: {
          preserveExistingInputs: true,
          prioritizeSelectedOverReplacement: true,
          pacingMode: 'human',
          buildingTargetLoiMinutes: 8.5,
          buildingMinLoiMinutes: 7.0,
          buildingMaxLoiMinutes: 10.0,
          commercialTargetLoiMinutes: 8.5,
          interSurveyDelayMinSec: 10,
          interSurveyDelayMaxSec: 24
        },
        title: '2025년 기준 에너지총조사 [건물 · 시트8] - 송춘희·김재순 외 통합 38건 (의료 4 · 업무 15 · 문화및집회 10 · 방송통신 9 · 7~10분 차등 페이싱)',
        description: '에너지총조사.com 참여번호(HXX-8XX-XXX) 직결 건물 부문 조사 · 시트2 [시트8] 선정 9건(의료4·업무5) + 예비 19건(문화및집회10·방송통신9) + 추가 10건(업무10) = 총 38건 (본표본 27 + 예비표본 11 · 설문별 7분~10분 차등 분산 페이싱 · [시트➔DB 반영] 원클릭 동기화)'
      },
      {
        id: 'camp_hrc_energy_kangyoungmi_15',
        loginId: 'kangyoungmi_15',
        surveyorName: '강영미',
        filePrefix: 'quota_hrc_energy_2025_kangyoungmi_15_건물추가15부',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=2050883013#gid=2050883013',
        requirePhone: false,
        hrcEnergyPolicy: {
          preserveExistingInputs: true,
          prioritizeSelectedOverReplacement: true,
          pacingMode: 'human',
          buildingTargetLoiMinutes: 8.5,
          buildingMinLoiMinutes: 7.0,
          buildingMaxLoiMinutes: 10.0,
          commercialTargetLoiMinutes: 8.5,
          interSurveyDelayMinSec: 10,
          interSurveyDelayMaxSec: 24
        },
        title: '2025년 기준 에너지총조사 [건물 · 시트2] - 강영미 추가 15건 (서울 8 · 경기 고양 7 · 일반 상업건물 · 7~10분 차등 페이싱)',
        description: '에너지총조사.com 참여번호(HXX-8XX-XXX) 직결 건물 부문 조사 · 시트2 [강영미 건물추가(15부)] 서울 8건(강서2·강동4·관악2) + 경기 고양시 덕양구 7건 = 일반 상업건물 선정 15건 (7~10분 차등 분산 페이싱 · 번호중복 사전 격리 및 [시트➔DB 반영] 원클릭 동기화 지원)'
      }
    ];

    const GUIDE_SYNC_KEYS = [
      'sq12BuildingName', 'expectedTypeCode', 'expectedTypeDesc', 'isPublicOrSchool',
      'a51Raw', 'a51Code', 't41Raw', 't41Codes', 'b11Raw', 'b11Codes', 'hotWaterOnlyBoiler',
      'c52Raw', 'c52Codes', 'zebCheckAfter2020', 'renewableRaw', 't71Codes',
      'contractPowerKw', 'd21Raw', 'd21UseGas', 'estimatedGrossAreaM2', 'actualGrossAreaM2', 'guideFromSheet',
      'selectionType', 'cellPriority', 'cellKey', 'quotaCode1', 'quotaCode2',
      'giftSigned', 'giftBrand', 'giftValue', 'giftSignerName', 'giftSignerPhone', 'giftStyleLabel',
      'ceilingHeightM', 'phoneDuplicateWarning',
      'participationCode', 'targetLoiSec', 'targetLoiMinutes', 'targetLoiLabel'
    ];

    let sheetGuideOverlay = {};
    try {
      const overlayPath = path.join(__seederDir, 'hrc-energy-sheet-guides.json');
      if (fs.existsSync(overlayPath)) {
        sheetGuideOverlay = JSON.parse(fs.readFileSync(overlayPath, 'utf-8'));
      }
    } catch (overlayErr) {
      console.warn('[CampaignSeeder] HRC 가이드 오버레이 로드 경고:', overlayErr.message);
    }

    const currentCamps = CampaignStore.getAllCampaigns();
    for (const spec of hrcSeedSpecs) {
      const existingCamp = currentCamps.find(c => c.id === spec.id);
      if (!existingCamp && isCampaignPurged(spec.id)) continue;
      const qPath = findHrcQuotaJsonPath(spec.loginId, spec.filePrefix || '');
      let quotaDb = [];
      let quotaSourceFile = '';
      if (qPath && fs.existsSync(qPath)) {
        try {
          const qContent = JSON.parse(fs.readFileSync(qPath, 'utf-8'));
          quotaSourceFile = path.basename(qPath);
          const rawList = qContent.data || qContent.items || [];
          let diskQuotaModified = false;
          quotaDb = rawList.map((item, idx) => {
            const uidStr = String(item.uid || '').trim();
            const guideEntry = sheetGuideOverlay[uidStr];
            if (guideEntry) {
              for (const gk of GUIDE_SYNC_KEYS) {
                if (guideEntry[gk] !== undefined && JSON.stringify(item[gk]) !== JSON.stringify(guideEntry[gk])) {
                  item[gk] = guideEntry[gk];
                  diskQuotaModified = true;
                }
              }
              for (const nonEmptyKey of ['contactName', 'phone', 'mainUse', 'areaScale', 'sido', 'sigungu', 'sampleType', 'memo']) {
                if (guideEntry[nonEmptyKey] && item[nonEmptyKey] !== guideEntry[nonEmptyKey]) {
                  item[nonEmptyKey] = guideEntry[nonEmptyKey];
                  if (nonEmptyKey === 'mainUse') item.industry = guideEntry.mainUse;
                  if (nonEmptyKey === 'contactName') {
                    item.ceoName = guideEntry.contactName;
                    if (item.giftSignerName) item.giftSignerName = guideEntry.contactName;
                  }
                  if (nonEmptyKey === 'phone' && item.giftSignerPhone) {
                    item.giftSignerPhone = guideEntry.phone;
                  }
                  diskQuotaModified = true;
                }
              }
              if (guideEntry.buildingName && item.buildingName !== guideEntry.buildingName) {
                item.buildingName = guideEntry.buildingName;
                diskQuotaModified = true;
              }
              if (guideEntry.roadAddress && !item.roadAddress) {
                item.roadAddress = guideEntry.roadAddress;
                diskQuotaModified = true;
              }
              if (guideEntry.jibunAddress && !item.jibunAddress) {
                item.jibunAddress = guideEntry.jibunAddress;
                diskQuotaModified = true;
              }
              if (guideEntry.quotaStatus === 'completed' && item.quotaStatus !== 'completed') {
                item.status = '완료';
                item.siteStatus = '완료';
                item.quotaStatus = 'completed';
                item.progress = '100%';
                item.surveyCompleted = '완료';
                diskQuotaModified = true;
              }
            }
            const isDone = (['800715', '800164', '800173'].includes(uidStr) || item.status === '완료' || item.quotaStatus === 'completed');
            const hasPartCode = Boolean(item.participationCode);
            return {
              ...item,
              index: item.index || idx + 1,
              seq: item.seq || idx + 1,
              companyName: item.buildingName || item.companyName || `건물_${uidStr}`,
              ceoName: item.contactName || item.giftSignerName || item.ceoName || '관리소장',
              slotUrl: hasPartCode ? 'https://rpssurvey.hrcglobal.com/?qn=q260344L' : `https://tapi.hrcglobal.com/q260342/AnswerInfo4?pid=${uidStr}&page=1`,
              surveyUrl: hasPartCode ? 'https://rpssurvey.hrcglobal.com/?qn=q260344L' : `https://tapi.hrcglobal.com/q260342/Survey4?pid=${uidStr}&page=1`,
              status: isDone ? '완료' : (item.status || '대기'),
              quotaStatus: isDone ? 'completed' : (item.quotaStatus || 'ready'),
              progress: isDone ? '100%' : (item.progress || '0%')
            };
          });
          if (diskQuotaModified) {
            qContent.data = rawList;
            qContent.items = rawList;
            qContent.updatedAt = new Date().toISOString();
            writeJsonAtomicSync(qPath, qContent);
            try {
              const xlsxPath = qPath.replace(/\.json$/i, '.xlsx');
              const excelRows = rawList.map(it => ({
                '번호': it.seq,
                '선정구분': it.selectionType,
                '셀내우선순위': it.cellPriority,
                'UID': it.uid,
                '건물명(SQ12)': it.sq12BuildingName || it.buildingName || '없음',
                '이름': it.contactName || '',
                '전화번호': it.phone || '',
                '표본구분': it.sampleType || '',
                '주용도': it.mainUse || '',
                '면적규모': it.areaScale || '',
                '시도': it.sido || '',
                '시군구': it.sigungu || '',
                'A5-1(공조방식)': it.a51Raw || '',
                'T41(입점시설)': it.t41Raw || '',
                'B1-1(설비현황)': it.b11Raw || '',
                'C5-2(효율개선)': it.c52Raw || '',
                '신재생에너지': it.renewableRaw || '',
                '계약전력(kW)': it.contractPowerKw || '',
                'D2-1(도시가스)': it.d21Raw || '',
                '예상유형': it.expectedTypeCode || '',
                '조사원ID': it.surveyorAccount || spec.loginId,
                '진행률': it.progress || '0%',
                '설문상태': it.quotaStatus || 'ready'
              }));
              const newWb = XLSX.utils.book_new();
              const newWs = XLSX.utils.json_to_sheet(excelRows);
              XLSX.utils.book_append_sheet(newWb, newWs, '건물쿼터');
              writeBufferAtomicSync(xlsxPath, XLSX.write(newWb, { type: 'buffer', bookType: 'xlsx' }));
            } catch (xlsxErr) {
              console.warn(`[CampaignSeeder] HRC 엑셀 동기화 경고(${spec.loginId}):`, xlsxErr.message);
            }
          }
        } catch (err) {
          console.warn(`[CampaignSeeder] HRC 에너지총조사(${spec.loginId}) 쿼터 시드 로드 경고:`, err.message);
        }
      }

      if (!existingCamp) {
        CampaignStore.createCampaign({
          id: spec.id,
          title: spec.title,
          description: spec.description,
          quotaType: 'b2b',
          surveyType: 'hrc_energy',
          loginId: spec.loginId,
          loginPw: spec.loginId,
          surveyorName: spec.surveyorName,
          ...(spec.filePrefix ? { quotaFilePrefix: spec.filePrefix } : {}),
          ...(spec.googleSheetId ? { googleSheetId: spec.googleSheetId } : {}),
          ...(spec.googleSheetUrl ? { googleSheetUrl: spec.googleSheetUrl } : {}),
          ...(spec.hrcEnergyPolicy ? { hrcEnergyPolicy: spec.hrcEnergyPolicy } : {}),
          quotaSourceFile,
          quotaDatabase: quotaDb
        });
      } else {
        let needUpdate = false;
        if (!Array.isArray(existingCamp.quotaDatabase) || existingCamp.quotaDatabase.length === 0) {
          existingCamp.quotaDatabase = quotaDb;
          existingCamp.quotaSourceFile = quotaSourceFile;
          needUpdate = true;
        } else if (quotaDb.length > 0) {
          const seedUidSet = new Set(quotaDb.map(q => String(q.uid || '').trim()).filter(Boolean));
          if (spec.requirePhone) {
            const phoneDigitsRe = /\d{8,11}/;
            const filteredExisting = existingCamp.quotaDatabase.filter(row => {
              const u = String(row?.uid || '').trim();
              if (seedUidSet.has(u)) return true;
              const isDoneOrActive =
                row.quotaStatus === 'completed' ||
                row.status === '완료' ||
                Boolean(row.giftSigned) ||
                (row.progress && row.progress !== '0%');
              const hasPhone = phoneDigitsRe.test(String(row?.phone || '').replace(/\D/g, ''));
              return isDoneOrActive || hasPhone;
            });
            if (filteredExisting.length !== existingCamp.quotaDatabase.length) {
              existingCamp.quotaDatabase = filteredExisting;
              needUpdate = true;
            }
          }
          const existingByUid = new Map(
            existingCamp.quotaDatabase.map(q => [String(q.uid || '').trim(), q])
          );
          for (const qItem of quotaDb) {
            const uidStr = String(qItem.uid || '').trim();
            const target = existingByUid.get(uidStr);
            if (!target) {
              existingCamp.quotaDatabase.push(qItem);
              needUpdate = true;
              continue;
            }
            let rowDataCorrected = false;
            for (const gk of GUIDE_SYNC_KEYS) {
              if (qItem[gk] !== undefined && JSON.stringify(target[gk]) !== JSON.stringify(qItem[gk])) {
                if (gk === 'sq12BuildingName') rowDataCorrected = true;
                target[gk] = qItem[gk];
                needUpdate = true;
              }
            }
            if (qItem.slotUrl && target.slotUrl !== qItem.slotUrl) {
              target.slotUrl = qItem.slotUrl;
              target.surveyUrl = qItem.surveyUrl || qItem.slotUrl;
              needUpdate = true;
            }
            for (const nonEmptyKey of ['contactName', 'phone', 'mainUse', 'areaScale', 'sido', 'sigungu', 'sampleType', 'memo']) {
              if (qItem[nonEmptyKey] && target[nonEmptyKey] !== qItem[nonEmptyKey]) {
                if (nonEmptyKey === 'contactName' || nonEmptyKey === 'phone') rowDataCorrected = true;
                target[nonEmptyKey] = qItem[nonEmptyKey];
                if (nonEmptyKey === 'mainUse') target.industry = qItem.mainUse;
                if (nonEmptyKey === 'contactName') {
                  target.ceoName = qItem.contactName;
                  if (target.giftSignerName) target.giftSignerName = qItem.contactName;
                }
                if (nonEmptyKey === 'phone' && target.giftSignerPhone) {
                  target.giftSignerPhone = qItem.phone;
                }
                needUpdate = true;
              }
            }
            if (qItem.contactName && target.ceoName !== qItem.contactName) {
              target.ceoName = qItem.contactName;
              needUpdate = true;
            }
            if (qItem.buildingName && target.buildingName !== qItem.buildingName) {
              target.buildingName = qItem.buildingName;
              target.companyName = qItem.buildingName;
              rowDataCorrected = true;
              needUpdate = true;
            }
            const existingErrMsg = String(target.lastError || target.error || '');
            const isFixedRunnerBugError = /문항\s*q(?:1260|1300|1500)\s*검증\s*오류|3칸\s*연락처\(""\)/.test(existingErrMsg);
            if (
              (rowDataCorrected || isFixedRunnerBugError) &&
              target.quotaStatus !== 'completed' &&
              (target.quotaStatus === 'error' || target.status === '오류' || target.error || target.lastError)
            ) {
              target.quotaStatus = 'ready';
              target.status = (target.progress && target.progress !== '0%') ? '진행중' : '대기';
              delete target.error;
              delete target.lastError;
              delete target.substitutedByUid;
              needUpdate = true;
            }
            if (qItem.roadAddress && !target.roadAddress) {
              target.roadAddress = qItem.roadAddress;
              needUpdate = true;
            }
            if (qItem.jibunAddress && !target.jibunAddress) {
              target.jibunAddress = qItem.jibunAddress;
              needUpdate = true;
            }
            if (qItem.quotaStatus === 'completed' && target.quotaStatus !== 'completed') {
              target.status = '완료';
              target.quotaStatus = 'completed';
              target.progress = '100%';
              target.surveyCompleted = '완료';
              needUpdate = true;
            } else if (target.quotaStatus !== 'completed' && target.status !== '완료') {
              if (qItem.quotaStatus === 'excluded' && (target.quotaStatus !== 'excluded' || target.status !== qItem.status)) {
                target.quotaStatus = 'excluded';
                target.status = qItem.status || '번호중복 제외(확인필요)';
                target.phoneDuplicateWarning = qItem.phoneDuplicateWarning || '';
                needUpdate = true;
              } else if (qItem.quotaStatus === 'ready' && target.quotaStatus === 'excluded') {
                target.quotaStatus = 'ready';
                target.status = '대기';
                delete target.phoneDuplicateWarning;
                needUpdate = true;
              }
            }
          }
          if (needUpdate) {
            existingCamp.quotaDatabase.forEach((row, idx) => {
              row.index = idx + 1;
              if (spec.requirePhone || !row.seq) row.seq = idx + 1;
            });
          }
        }
        const hasNewReadySelected = existingCamp.quotaDatabase.some(
          q => q.selectionType === '선정' && (!q.quotaStatus || q.quotaStatus === 'ready')
        );
        const nextStatus = (!existingCamp.manualCompleted && existingCamp.status === 'completed' && hasNewReadySelected)
          ? 'ready'
          : existingCamp.status;
        const policyMissingRange = Boolean(
          spec.hrcEnergyPolicy?.buildingMinLoiMinutes &&
          existingCamp.hrcEnergyPolicy?.buildingMinLoiMinutes === undefined
        );
        const metaChanged =
          existingCamp.title !== spec.title ||
          existingCamp.description !== spec.description ||
          nextStatus !== existingCamp.status ||
          policyMissingRange ||
          (spec.googleSheetId && existingCamp.googleSheetId !== spec.googleSheetId) ||
          (spec.googleSheetUrl && existingCamp.googleSheetUrl !== spec.googleSheetUrl) ||
          (spec.filePrefix && existingCamp.quotaFilePrefix !== spec.filePrefix);
        if (needUpdate || metaChanged || existingCamp.quotaSourceFile !== quotaSourceFile) {
          CampaignStore.updateCampaign(existingCamp.id, {
            title: spec.title,
            description: spec.description,
            status: nextStatus,
            ...(spec.filePrefix ? { quotaFilePrefix: spec.filePrefix } : {}),
            ...(spec.googleSheetId ? { googleSheetId: spec.googleSheetId } : {}),
            ...(spec.googleSheetUrl ? { googleSheetUrl: spec.googleSheetUrl } : {}),
            ...(policyMissingRange ? { hrcEnergyPolicy: { ...(existingCamp.hrcEnergyPolicy || {}), ...spec.hrcEnergyPolicy } } : {}),
            quotaDatabase: existingCamp.quotaDatabase,
            quotaSourceFile: quotaSourceFile || existingCamp.quotaSourceFile
          });
        }
      }
    }

    // 2025년 기준 에너지총조사 [상업·공공 사업체] 캠페인 자동 시드 (시트1 2개 + 시트2 5개)
    const resolveBizQuotaPath = typeof findHrcBizQuotaJsonPath === 'function'
      ? findHrcBizQuotaJsonPath
      : (lid, prefixHint = '') => {
          const targetPfx = prefixHint ? `${prefixHint}_` : `quota_hrc_energy_biz_2025_${lid}_`;
          const entries = listMergedQuotaFiles(quotasDir, '.json')
            .filter(e => e.fileName.startsWith(targetPfx));
          return entries.length > 0 ? entries[0].filePath : null;
        };

    const hrcBizSeedSpecs = [
      {
        id: 'camp_hrc_energy_biz_700193',
        loginId: '700193',
        surveyorName: '강영미',
        title: '2025년 기준 에너지총조사 [상업·공공 사업체] - 700193 (강영미 / 선정 15건)',
        description: '한국리서치 TAPI(2026-89-0342C · List2/Survey2) 상업·공공 사업체 부문 조사 · 서울 노원구 (전수층 대학 3곳 + 본표본 12곳 = 선정 15건)'
      },
      {
        id: 'camp_hrc_energy_biz_700189',
        loginId: '700189',
        surveyorName: '김정례',
        title: '2025년 기준 에너지총조사 [상업·공공 사업체] - 700189 (김정례 / 선정 15건)',
        description: '한국리서치 TAPI(2026-89-0342C · List2/Survey2) 상업·공공 사업체 부문 조사 · 경기 남양주시 (본표본 선정 15건)'
      },
      // 시트2 (1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w) 추가 상업·공공 사업체 5개 캠페인
      {
        id: 'camp_hrc_energy_biz_701502',
        loginId: '701502',
        surveyorName: '김윤아',
        filePrefix: 'quota_hrc_energy_biz_2025_701502_김윤아',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=1885598085#gid=1885598085',
        title: '2025년 기준 에너지총조사 [상업·공공 사업체 · 시트2] - 701502 (김윤아 / 선정 3건)',
        description: '한국리서치 TAPI(2026-89-0342C · List2/Survey2) 상업·공공 사업체 부문 조사 · 시트2 환경 정화 및 복원업 (선정 3건 · 구글시트2 연동)'
      },
      {
        id: 'camp_hrc_energy_biz_701498',
        loginId: '701498',
        surveyorName: '이신애',
        filePrefix: 'quota_hrc_energy_biz_2025_701498_이신애',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=2139011426#gid=2139011426',
        title: '2025년 기준 에너지총조사 [상업·공공 사업체 · 시트2] - 701498 (이신애 / 선정 6건)',
        description: '한국리서치 TAPI(2026-89-0342C · List2/Survey2) 상업·공공 사업체 부문 조사 · 시트2 골프장 운영업 (선정 6건 · 구글시트2 연동)'
      },
      {
        id: 'camp_hrc_energy_biz_701500',
        loginId: '701500',
        surveyorName: '지달순',
        filePrefix: 'quota_hrc_energy_biz_2025_701500_지달순',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=591476949#gid=591476949',
        title: '2025년 기준 에너지총조사 [상업·공공 사업체 · 시트2] - 701500 (지달순 / 선정 117건)',
        description: '한국리서치 TAPI(2026-89-0342C · List2/Survey2) 상업·공공 사업체 부문 조사 · 시트2 수도·사업시설관리·사업지원·스포츠오락·수리업 (선정 117건 · 업종 구분자별 분할 배치)'
      },
      {
        id: 'camp_hrc_energy_biz_700193_s2',
        loginId: '700193',
        surveyorName: '강영미',
        filePrefix: 'quota_hrc_energy_biz_s2_2025_700193_강영미',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=0#gid=0',
        title: '2025년 기준 에너지총조사 [상업·공공 사업체 · 시트2] - 700193 (강영미 / 2차 추가 선정 29건)',
        description: '한국리서치 TAPI(2026-89-0342C · List2/Survey2) 상업·공공 사업체 부문 조사 · 시트2 서울 노원구 2차 추가분 (선정 29건 · 구글시트2 연동)'
      },
      {
        id: 'camp_hrc_energy_biz_700832',
        loginId: '700832',
        surveyorName: '노영미',
        filePrefix: 'quota_hrc_energy_biz_2025_700832_노영미',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=1088705694#gid=1088705694',
        title: '2025년 기준 에너지총조사 [상업·공공 사업체 · 시트2] - 700832 (노영미 / 선정 3건)',
        description: '한국리서치 TAPI(2026-89-0342C · List2/Survey2) 상업·공공 사업체 부문 조사 · 시트2 인천 (선정 3건 · 구글시트2 연동)'
      },
      {
        id: 'camp_hrc_energy_biz_700610',
        loginId: '700610',
        surveyorName: '지연옥',
        filePrefix: 'quota_hrc_energy_biz_2025_700610_송파',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=356407413#gid=356407413',
        title: '2025년 기준 에너지총조사 [상업·공공 사업체 · 시트2] - 700610 (지연옥 · 서울 송파구 / 선정 15건)',
        description: '한국리서치 TAPI(2026-89-0342C · List2/Survey2) 상업·공공 사업체 부문 조사 · 시트2 서울 송파구 본표본 전수 (선정 15건 · 업종별 정렬 · 구글시트2 연동)'
      },
      {
        id: 'camp_hrc_energy_biz_701501_lodging',
        loginId: '701501',
        surveyorName: '이미숙',
        filePrefix: 'quota_hrc_energy_lodging_2025_701501_이미숙',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=1159243942#gid=1159243942',
        title: '2025년 기준 에너지총조사 [상업·공공 숙박업 · 시트2] - 701501 (이미숙 / 인천 선정 7건)',
        description: '한국리서치 TAPI(2026-89-0342C · List2/Survey2) 상업·공공 숙박업(KSIC 55) 조사 · 시트2 인천 (200인 이상 1 · 50-199인 1 · 10-19인 2 · 5인 미만 3 = 선정 7건 · 종사자규모 구분자 분할 배치)'
      },
      {
        id: 'camp_hrc_energy_biz_701500_lodging',
        loginId: '701500',
        surveyorName: '지달순',
        filePrefix: 'quota_hrc_energy_lodging_2025_701500_지달순',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=1159243943#gid=1159243943',
        title: '2025년 기준 에너지총조사 [상업·공공 숙박업 · 시트2] - 701500 (지달순 / 서울·경기 선정 27건)',
        description: '한국리서치 TAPI(2026-89-0342C · List2/Survey2) 상업·공공 숙박업(KSIC 55) 조사 · 시트2 서울·경기 (200인 이상 2 · 50-199인 1 · 20-49인 2 · 10-19인 2 · 5-9인 3 · 5인 미만 17 = 선정 27건 · 종사자규모 구분자 분할 배치)'
      },
      {
        id: 'camp_hrc_energy_biz_700199',
        loginId: '700199',
        surveyorName: '최정자',
        filePrefix: 'quota_hrc_energy_biz_2025_700199_인천서해',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=218151667#gid=218151667',
        title: '2025년 기준 에너지총조사 [상업·공공 사업체 · 시트2] - 700199 (최정자 · 인천 서해구 / 선정 20건 · 에너지총조사.com)',
        description: '에너지총조사.com 참여번호(XXX-000-000) 직결 상업·공공 사업체 부문 조사 · 시트2 인천 서해구 (본표본 10 + 예비표본 10 = 선정 20건 · 업종별 정렬 · 시트 M열 연락처 입력 후 구글시트➔DB 동기화 즉시 실행)'
      },
      {
        id: 'camp_hrc_energy_biz_sheet8',
        loginId: 'sheet8',
        surveyorName: '시트8(추가4부)',
        filePrefix: 'quota_hrc_energy_biz_2025_sheet8_상업공공',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=2013420843#gid=2013420843',
        hrcEnergyPolicy: {
          preserveExistingInputs: true,
          prioritizeSelectedOverReplacement: true,
          pacingMode: 'human',
          buildingTargetLoiMinutes: 8.5,
          commercialTargetLoiMinutes: 8.5,
          commercialMinLoiMinutes: 7.0,
          commercialMaxLoiMinutes: 10.0,
          interSurveyDelayMinSec: 10,
          interSurveyDelayMaxSec: 24
        },
        title: '2025년 기준 에너지총조사 [상업·공공 사업체 · 시트8] - 추가 4건 (수도1 · 환경정화2 · 시설관리1 · 7~10분 차등 페이싱)',
        description: '에너지총조사.com 참여번호(GXX-30X-XXX) 직결 상업·공공 사업체 부문 조사 · 시트2 [시트8] (고양시상수도사업본부 · 인광이에스 · 대일이앤씨 · 삼우안전관리 총 4건 · 설문별 7분~10분 차등 분산 페이싱 적용)'
      },
      {
        id: 'camp_hrc_energy_biz_songchunhee_1',
        loginId: 'songchunhee_1',
        surveyorName: '송춘희(상업1·73부)',
        filePrefix: 'quota_hrc_energy_biz_2025_songchunhee_1_상업73부',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=2002635009#gid=2002635009',
        hrcEnergyPolicy: {
          preserveExistingInputs: true,
          prioritizeSelectedOverReplacement: true,
          pacingMode: 'human',
          buildingTargetLoiMinutes: 8.5,
          commercialTargetLoiMinutes: 8.5,
          commercialMinLoiMinutes: 7.0,
          commercialMaxLoiMinutes: 10.0,
          interSurveyDelayMinSec: 10,
          interSurveyDelayMaxSec: 24
        },
        title: '2025년 기준 에너지총조사 [상업·공공 사업체 · 병렬1] - 송춘희 추가 73건 (출판 30 · 영상 20 · 금융 20 · 환경 3 · 7~10분 차등 페이싱)',
        description: '에너지총조사.com 참여번호(GXX-3XX-XXX) 직결 상업·공공 사업체 부문 조사 · 시트2 [송춘희 상업1(73부)] (출판업 30 · 영상·오디오 20 · 금융업 20 · 환경정화 3 = 선정 73건 · 병렬배치 1그룹 · 7~10분 차등 분산 페이싱)'
      },
      {
        id: 'camp_hrc_energy_biz_songchunhee_2',
        loginId: 'songchunhee_2',
        surveyorName: '송춘희(상업2·80부)',
        filePrefix: 'quota_hrc_energy_biz_2025_songchunhee_2_상업80부',
        googleSheetId: '1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w',
        googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1JCOl7-J0lcUqkYDNPjzEajvjVXpyP2q1Cyuzq-8PY0w/edit?gid=1547066249#gid=1547066249',
        hrcEnergyPolicy: {
          preserveExistingInputs: true,
          prioritizeSelectedOverReplacement: true,
          pacingMode: 'human',
          buildingTargetLoiMinutes: 8.5,
          commercialTargetLoiMinutes: 8.5,
          commercialMinLoiMinutes: 7.0,
          commercialMaxLoiMinutes: 10.0,
          interSurveyDelayMinSec: 10,
          interSurveyDelayMaxSec: 24
        },
        title: '2025년 기준 에너지총조사 [상업·공공 사업체 · 병렬2] - 송춘희 추가 80건 (컴퓨터SI 30 · 정보서비스 30 · 금융보험서비스 20 · 7~10분 차등 페이싱)',
        description: '에너지총조사.com 참여번호(GXX-3XX-XXX) 직결 상업·공공 사업체 부문 조사 · 시트2 [송춘희 상업2(80부)] (컴퓨터프로그래밍·SI 30 · 정보서비스업 30 · 금융·보험서비스업 20 = 선정 80건 · 병렬배치 2그룹 · 7~10분 차등 분산 페이싱)'
      }
    ];

    const latestCampsForBiz = CampaignStore.getAllCampaigns();
    for (const bSpec of hrcBizSeedSpecs) {
      const bPath = resolveBizQuotaPath(bSpec.loginId, bSpec.filePrefix || '');
      if (!bPath || !fs.existsSync(bPath)) continue;
      try {
        const bContent = JSON.parse(fs.readFileSync(bPath, 'utf-8'));
        const bFile = path.basename(bPath);
        const bList = (bContent.data || bContent.items || []).map((item, idx) => {
          const uidStr = String(item.uid || '').trim();
          const isDone = item.quotaStatus === 'completed' || item.status === '완료';
          const hasPartCode = Boolean(item.participationCode);
          return {
            ...item,
            index: item.index || idx + 1,
            seq: item.seq || idx + 1,
            energySector: 'commercial',
            companyName: item.companyName || item.buildingName || `사업체_${uidStr}`,
            buildingName: item.companyName || item.buildingName || `사업체_${uidStr}`,
            ceoName: item.contactName || item.ceoName || '',
            slotUrl: hasPartCode ? 'https://rpssurvey.hrcglobal.com/?qn=q260344L' : `https://tapi.hrcglobal.com/q260342/AnswerInfo2?pid=${uidStr}&page=1`,
            surveyUrl: hasPartCode ? 'https://rpssurvey.hrcglobal.com/?qn=q260344L' : `https://tapi.hrcglobal.com/q260342/Survey2?pid=${uidStr}&page=1`,
            status: isDone ? '완료' : (item.status || '대기'),
            quotaStatus: isDone ? 'completed' : (item.quotaStatus || 'ready'),
            progress: isDone ? '100%' : (item.progress || '0%')
          };
        });

        const allDone = bList.length > 0 && bList.every(x => x.quotaStatus === 'completed');
        const existingBizCamp = latestCampsForBiz.find(c => c.id === bSpec.id);
        if (!existingBizCamp) {
          const created = CampaignStore.createCampaign({
            id: bSpec.id,
            title: bSpec.title,
            description: bSpec.description,
            quotaType: 'b2b',
            surveyType: 'hrc_energy',
            energySector: 'commercial',
            loginId: bSpec.loginId,
            loginPw: bSpec.loginId,
            surveyorName: bSpec.surveyorName,
            ...(bSpec.filePrefix ? { quotaFilePrefix: bSpec.filePrefix } : {}),
            ...(bSpec.googleSheetId ? { googleSheetId: bSpec.googleSheetId } : {}),
            ...(bSpec.googleSheetUrl ? { googleSheetUrl: bSpec.googleSheetUrl } : {}),
            ...(bSpec.hrcEnergyPolicy ? { hrcEnergyPolicy: bSpec.hrcEnergyPolicy } : {}),
            quotaSourceFile: bFile,
            quotaDatabase: bList
          });
          if (allDone && created) {
            CampaignStore.updateCampaign(bSpec.id, { status: 'completed' });
          }
        } else {
          const existingMap = new Map((existingBizCamp.quotaDatabase || []).map(q => [String(q.uid || ''), q]));
          let changed = false;
          const mergedList = bList.map((seedRow, idx) => {
            const prev = existingMap.get(String(seedRow.uid));
            if (!prev) {
              changed = true;
              return { ...seedRow, index: idx + 1, seq: idx + 1 };
            }
            const nextDone = prev.quotaStatus === 'completed' || seedRow.quotaStatus === 'completed';
            const nextSigned = Boolean(prev.giftSigned || seedRow.giftSigned);
            const rowDataCorrected = (
              prev.companyName !== seedRow.companyName ||
              prev.buildingName !== seedRow.buildingName ||
              prev.contactName !== seedRow.contactName ||
              prev.phone !== seedRow.phone
            );
            const prevBizErrMsg = String(prev.lastError || prev.error || '');
            const isFixedBizRunnerBugError = /문항\s*q(?:1240|1300|1400)\s*검증\s*오류|3칸\s*연락처\(""\)/.test(prevBizErrMsg);
            const clearCorrectedError = !nextDone && (rowDataCorrected || isFixedBizRunnerBugError) && (
              prev.quotaStatus === 'error' || prev.status === '오류' || Boolean(prev.error || prev.lastError)
            );
            if (
              rowDataCorrected ||
              clearCorrectedError ||
              prev.quotaStatus !== (nextDone ? 'completed' : prev.quotaStatus) ||
              Boolean(prev.giftSigned) !== nextSigned ||
              prev.energySector !== 'commercial' ||
              !String(prev.slotUrl || '').includes('AnswerInfo2') ||
              prev.sq12BuildingName !== seedRow.sq12BuildingName ||
              prev.b11Raw !== seedRow.b11Raw ||
              prev.cookingFacilityLabel !== seedRow.cookingFacilityLabel ||
              (nextDone && Boolean(prev.error || prev.lastError))
            ) {
              changed = true;
            }
            const mergedItem = {
              ...prev,
              ...seedRow,
              index: idx + 1,
              seq: idx + 1,
              status: nextDone ? '완료' : (clearCorrectedError ? '대기' : (prev.status || seedRow.status || '대기')),
              quotaStatus: nextDone ? 'completed' : (clearCorrectedError ? 'ready' : (prev.quotaStatus || seedRow.quotaStatus || 'ready')),
              progress: nextDone ? '100%' : (prev.progress || seedRow.progress || '0%'),
              giftSigned: nextSigned,
              giftSignerName: seedRow.giftSignerName || prev.giftSignerName || seedRow.contactName,
              giftSignerPhone: seedRow.giftSignerPhone || prev.giftSignerPhone || seedRow.phone,
              giftStyleLabel: seedRow.giftStyleLabel || prev.giftStyleLabel || ''
            };
            if (nextDone || clearCorrectedError) {
              delete mergedItem.error;
              delete mergedItem.lastError;
            }
            return mergedItem;
          });
          const mergedAllDone = mergedList.length > 0 && mergedList.every(x => x.quotaStatus === 'completed');
          const nextCampStatus = existingBizCamp.manualCompleted
            ? 'completed'
            : (existingBizCamp.manualReopened ? 'ready' : (mergedAllDone ? 'completed' : 'ready'));
          if (
            changed ||
            existingBizCamp.title !== bSpec.title ||
            existingBizCamp.status !== nextCampStatus ||
            existingBizCamp.energySector !== 'commercial' ||
            (bSpec.googleSheetId && existingBizCamp.googleSheetId !== bSpec.googleSheetId) ||
            (bSpec.googleSheetUrl && existingBizCamp.googleSheetUrl !== bSpec.googleSheetUrl) ||
            (bSpec.filePrefix && existingBizCamp.quotaFilePrefix !== bSpec.filePrefix)
          ) {
            CampaignStore.updateCampaign(existingBizCamp.id, {
              title: bSpec.title,
              description: bSpec.description,
              energySector: 'commercial',
              status: nextCampStatus,
              ...(bSpec.filePrefix ? { quotaFilePrefix: bSpec.filePrefix } : {}),
              ...(bSpec.googleSheetId ? { googleSheetId: bSpec.googleSheetId } : {}),
              ...(bSpec.googleSheetUrl ? { googleSheetUrl: bSpec.googleSheetUrl } : {}),
              quotaSourceFile: bFile,
              quotaDatabase: mergedList
            });
          }
        }
      } catch (bizSeedErr) {
        console.warn(`[CampaignSeeder] HRC 사업체(${bSpec.loginId}) 시드 경고:`, bizSeedErr.message);
      }
    }

    // [GR20260618-1-001-02] 제5차 성인문해능력조사 (노영미7791) 자동 시드 및 전수 동기화
    const globalriCampId = 'camp_globalri_literacy_7791';
    const existingGlobalriCamp = CampaignStore.getAllCampaigns().find(c => c.id === globalriCampId);
    const globalriQuotaPath = findGlobalriQuotaJsonPath('7791');
    if (globalriQuotaPath && fs.existsSync(globalriQuotaPath)) {
      try {
        const gqContent = JSON.parse(fs.readFileSync(globalriQuotaPath, 'utf-8'));
        const gqFile = path.basename(globalriQuotaPath);
        const gqList = (gqContent.data || []).map((item, idx) => ({
          ...item,
          index: item.index || idx + 1,
          seq: item.seq || idx + 1,
          quotaStatus: item.quotaStatus || 'ready'
        }));
        if (!existingGlobalriCamp) {
          CampaignStore.createCampaign({
            id: globalriCampId,
            title: `[GR20260618-1-001-02] 제5차 성인문해능력조사 - 노영미7791 (총 ${gqList.length}명)`,
            description: '글로벌리서치 통합조사시스템(GIFT) · [결과값1=완료 & 결과값2=완료] 가구 내 진행 중 가구원 조사 · 나이대별(20대/30대/40대/50대/60대/70대+) 그룹 가이드 적용',
            quotaType: 'b2c',
            surveyType: 'globalri_literacy',
            loginId: '01071447791',
            loginPw: '2038020',
            surveyorName: '노영미7791',
            quotaSourceFile: gqFile,
            quotaDatabase: gqList
          });
        }

        // 모든 성인문해능력조사 캠페인(기본 캠페인 및 사용자 생성 캠페인 포함)에 최신 답안·상태 동기화
        const allGlobalriCamps = CampaignStore.getAllCampaigns().filter(c =>
          c.id === globalriCampId ||
          c.surveyType === 'globalri_literacy' ||
          c.quotaSourceFile === gqFile ||
          c.quotaConfig?.quotaFileName === gqFile ||
          (Array.isArray(c.quotaDatabase) && c.quotaDatabase.some(q => q.memberUid && String(q.surveyUrl || '').includes('G20260713001')))
        );

        for (const targetCamp of allGlobalriCamps) {
          if (!Array.isArray(targetCamp.quotaDatabase) || targetCamp.quotaDatabase.length === 0) {
            CampaignStore.updateCampaign(targetCamp.id, {
              surveyType: 'globalri_literacy',
              quotaType: 'b2c',
              loginId: targetCamp.loginId || '01071447791',
              loginPw: targetCamp.loginPw || '2038020',
              surveyorName: targetCamp.surveyorName || '노영미7791',
              quotaDatabase: JSON.parse(JSON.stringify(gqList)),
              quotaSourceFile: gqFile
            });
            continue;
          }

          let needGqUpdate = (targetCamp.surveyType !== 'globalri_literacy');
          for (const gqItem of gqList) {
            const match = targetCamp.quotaDatabase.find(
              q => String(q.memberUid || q.uid) === String(gqItem.memberUid || gqItem.uid)
            );
            if (!match) {
              const nextSeq = targetCamp.quotaDatabase.length + 1;
              targetCamp.quotaDatabase.push({
                ...gqItem,
                index: nextSeq,
                seq: nextSeq
              });
              needGqUpdate = true;
            } else {
              const gqAnsLen = Array.isArray(gqItem.submittedAnswers) ? gqItem.submittedAnswers.length : 0;
              const matchAnsLen = Array.isArray(match.submittedAnswers) ? match.submittedAnswers.length : 0;
              if (gqAnsLen > matchAnsLen) {
                match.submittedAnswers = gqItem.submittedAnswers;
                match.gradeSummary = gqItem.gradeSummary || match.gradeSummary;
                needGqUpdate = true;
              }
              if (gqItem.quotaStatus && gqItem.quotaStatus !== 'ready' && (match.quotaStatus === 'ready' || !match.quotaStatus || match.status !== gqItem.status)) {
                match.quotaStatus = gqItem.quotaStatus;
                match.status = gqItem.status || match.status;
                match.memberStatus = gqItem.memberStatus || gqItem.status || match.memberStatus;
                match.progress = gqItem.progress || match.progress;
                match.surveyCompleted = gqItem.surveyCompleted || match.surveyCompleted;
                needGqUpdate = true;
              }
            }
          }
          if (needGqUpdate) {
            CampaignStore.updateCampaign(targetCamp.id, {
              surveyType: 'globalri_literacy',
              quotaType: 'b2c',
              loginId: targetCamp.loginId || '01071447791',
              loginPw: targetCamp.loginPw || '2038020',
              surveyorName: targetCamp.surveyorName || '노영미7791',
              ...(targetCamp.id === globalriCampId ? {
                title: `[GR20260618-1-001-02] 제5차 성인문해능력조사 - 노영미7791 (총 ${targetCamp.quotaDatabase.length}명)`
              } : {}),
              quotaDatabase: targetCamp.quotaDatabase,
              quotaSourceFile: targetCamp.quotaSourceFile || gqFile
            });
          }
        }
      } catch (err) {
        console.warn('[CampaignSeeder] 성인문해능력조사 쿼터 시드 로드 경고:', err.message);
      }
    }

    // [20263603] 2026년 귀농귀촌 실태조사(귀농) - 홍천군 백영자 (선정 70명) 자동 시드
    const gallupCampId = 'camp_gallup_return_farm_20263603';
    const existingGallupCamp = CampaignStore.getAllCampaigns().find(c => c.id === gallupCampId);
    const gallupQuotaPath = resolveQuotaReadPath('quota_gallup_20263603_hongcheon.json', quotasDir);
    if (fs.existsSync(gallupQuotaPath)) {
      try {
        const galContent = JSON.parse(fs.readFileSync(gallupQuotaPath, 'utf-8'));
        const galFile = path.basename(gallupQuotaPath);
        const galList = (galContent.data || []).map((item, idx) => ({
          ...item,
          index: item.index || idx + 1,
          seq: item.seq || idx + 1,
          quotaStatus: item.quotaStatus || (item.status === '완료' ? 'completed' : 'ready')
        }));
        if (!existingGallupCamp) {
          CampaignStore.createCampaign({
            id: gallupCampId,
            title: galContent.title || `[20263603] 2026년 귀농귀촌 실태조사(귀농) - 강원 홍천군 백영자 (선정 ${galList.length}명)`,
            description: '한국갤럽 G-CAII(20263603) · 강원특별자치도 홍천군 10개 읍·면 브라우저 GPS 자동 주입 · 방문기록(07~22시/차수순차/컨택성공) 규칙 준수 · 답례품 인수증 8종 필체 전자서명 다변화 · 완료 직전(Page 118) 안전 정지',
            quotaType: 'b2c',
            surveyType: 'gallup_return_farm',
            loginId: galContent.surveyorId || '076_000009',
            surveyorName: galContent.surveyorName || '백영자',
            googleSheetUrl: galContent.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Hoai6ggQWxNVTW5SyxEsvpNtMOlBO1z_ThmM6cZ6gRg/edit?gid=1470110969#gid=1470110969',
            quotaSourceFile: galFile,
            guidelineConfig: {
              surveyUrl: galContent.surveyUrl || GALLUP_20263603_DEFAULT_URL,
              topic: '2026년 귀농귀촌 실태조사(귀농)',
              engine: 'gallup_return_farm'
            },
            quotaDatabase: galList
          });
        } else {
          let needGalUpdate = false;
          if (!Array.isArray(existingGallupCamp.quotaDatabase) || existingGallupCamp.quotaDatabase.length === 0) {
            existingGallupCamp.quotaDatabase = galList;
            existingGallupCamp.quotaSourceFile = galFile;
            needGalUpdate = true;
          } else {
            for (const gItem of galList) {
              const match = existingGallupCamp.quotaDatabase.find(
                q => Number(q.seq || q.index) === Number(gItem.seq || gItem.index) || String(q.id || q.uid) === String(gItem.id || gItem.uid)
              );
              if (
                match &&
                (String(match.id) !== String(gItem.id) ||
                  (gItem.quotaStatus && gItem.quotaStatus !== 'ready' && (match.quotaStatus === 'ready' || match.status !== gItem.status)))
              ) {
                Object.assign(match, gItem);
                needGalUpdate = true;
              }
            }
          }
          if (needGalUpdate) {
            CampaignStore.updateCampaign(gallupCampId, {
              quotaDatabase: existingGallupCamp.quotaDatabase,
              quotaSourceFile: existingGallupCamp.quotaSourceFile || galFile
            });
          }
        }
      } catch (err) {
        console.warn('[CampaignSeeder] 귀농귀촌 실태조사 쿼터 시드 로드 경고:', err.message);
      }
    }

    // [메트릭스] (신규/유지) 2026년 서울시 소상공인 사업체 패널조사(5차) (계정 2010 송준희 74건 + 2016 정소영 89건 = 총 163건) 자동 시드
    const seoulPanelCampId = 'camp_metrix_seoul_panel_2026';
    const existingSeoulCamp = CampaignStore.getAllCampaigns().find(c => c.id === seoulPanelCampId);
    const seoulQuotaPath = resolveQuotaReadPath('quota_metrix_seoul_panel_163.json', quotasDir);
    if (fs.existsSync(seoulQuotaPath)) {
      try {
        const spContent = JSON.parse(fs.readFileSync(seoulQuotaPath, 'utf-8'));
        const spFile = path.basename(seoulQuotaPath);
        const rawList = Array.isArray(spContent.results)
          ? spContent.results
          : (Array.isArray(spContent.data) ? spContent.data : []);
        const spList = rawList.map((item, idx) => ({
          ...item,
          index: item.index || idx + 1,
          seq: item.seq || idx + 1,
          quotaStatus: item.quotaStatus || (String(item.status || '').includes('완료') ? 'completed' : 'ready')
        }));

        if (!existingSeoulCamp) {
          CampaignStore.createCampaign({
            id: seoulPanelCampId,
            title: spContent.name || `[메트릭스] (신규/유지) 2026년 서울시 소상공인 사업체 패널조사(5차) - 통합 163건 (2010 송준희·2016 정소영)`,
            description: '메트릭스 Surveybox(S21401by41s3) · 조사원 계정 2종(2010 송준희 74건 + 2016 정소영 89건) 통합 · 4차 프리필 보존 + 2026년 매출·영업비용 정합 계산 + 5차 신규 문항(M·N·O) 자동 응답 · 동의서(svyA115.asp, 99%) 도달 시 완료 전 안전 대기 및 구글 시트 자동 기록',
            quotaType: 'b2b',
            surveyType: 'metrix_seoul_panel',
            accountKeys: ['2010', '2016'],
            googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1-Zh2ERZGkeetwdg_oNlfPBfuVMOAGBL1-J8nYnjURTs/edit?gid=506086780#gid=506086780',
            quotaSourceFile: spFile,
            guidelineConfig: {
              surveyUrl: 'https://metrix.svybx.kr/sp7/S21401by41s3/mlist.asp',
              topic: '(신규/유지) 2026년 서울시 소상공인 사업체 패널조사(5차)',
              engine: 'metrix_seoul_panel',
              headless: true
            },
            quotaDatabase: spList
          });
        } else {
          let needSpUpdate = false;
          if (!Array.isArray(existingSeoulCamp.quotaDatabase) || existingSeoulCamp.quotaDatabase.length === 0) {
            existingSeoulCamp.quotaDatabase = spList;
            existingSeoulCamp.quotaSourceFile = spFile;
            needSpUpdate = true;
          } else {
            for (const spItem of spList) {
              const match = existingSeoulCamp.quotaDatabase.find(
                q => String(q.resid) === String(spItem.resid) && String(q.accountKey || q.akey) === String(spItem.accountKey || spItem.akey)
              );
              if (!match) {
                existingSeoulCamp.quotaDatabase.push(spItem);
                needSpUpdate = true;
              } else {
                const spAnsKeys = spItem.submittedAnswers && typeof spItem.submittedAnswers === 'object' ? Object.keys(spItem.submittedAnswers).length : 0;
                const matchAnsKeys = match.submittedAnswers && typeof match.submittedAnswers === 'object' ? Object.keys(match.submittedAnswers).length : 0;
                if (spAnsKeys > matchAnsKeys) {
                  match.submittedAnswers = spItem.submittedAnswers;
                  needSpUpdate = true;
                }
                if (spItem.quotaStatus && spItem.quotaStatus !== 'ready' && (match.quotaStatus === 'ready' || match.status !== spItem.status)) {
                  match.quotaStatus = spItem.quotaStatus;
                  match.status = spItem.status || match.status;
                  match.progressText = spItem.progressText || match.progressText;
                  match.progressPct = spItem.progressPct ?? match.progressPct;
                  needSpUpdate = true;
                }
              }
            }
          }
          if (needSpUpdate) {
            CampaignStore.updateCampaign(seoulPanelCampId, {
              quotaDatabase: existingSeoulCamp.quotaDatabase,
              quotaSourceFile: existingSeoulCamp.quotaSourceFile || spFile,
              googleSheetUrl: existingSeoulCamp.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1-Zh2ERZGkeetwdg_oNlfPBfuVMOAGBL1-J8nYnjURTs/edit?gid=506086780#gid=506086780'
            });
          }
        }
      } catch (err) {
        console.warn('[CampaignSeeder] 서울시 소상공인 패널 쿼터 시드 로드 경고:', err.message);
      }
    }

    // [메트릭스] 2026년 경기도 소상공인 사업체패널 3차조사 (SNUM 622) - 5계정 통합 319건 (강영미 54건 + 김정례 55건 + 노영미 62건 + 송춘희 73건 + 지연옥 75건) 자동 시드
    const gyeonggi622CampId = 'camp_metrix_gyeonggi_622_2026';
    const gyeonggiQuotaPath = resolveQuotaReadPath('quota_metrix_gyeonggi_622_all.json', quotasDir);
    if (fs.existsSync(gyeonggiQuotaPath)) {
      try {
        const ggContent = JSON.parse(fs.readFileSync(gyeonggiQuotaPath, 'utf-8'));
        const ggFile = path.basename(gyeonggiQuotaPath);
        const rawList = Array.isArray(ggContent.data)
          ? ggContent.data
          : (Array.isArray(ggContent.rows) ? ggContent.rows : []);
        const ggList = rawList.map((item, idx) => ({
          ...item,
          index: item.index || idx + 1,
          seq: item.seq || idx + 1,
          slotIndex: item.slotIndex || idx + 1,
          quotaStatus: item.isClosedBiz
            ? 'excluded'
            : (item.quotaStatus || (String(item.status || '').includes('완료') ? 'completed' : (String(item.status || '').includes('98%') ? '진행중(98%)' : 'ready')))
        }));

        let defaultMetrixPolicy = null;
        const metrixBpPath = path.join(path.dirname(quotasDir), 'metrix_survey_blueprint.json');
        if (fs.existsSync(metrixBpPath)) {
          try {
            defaultMetrixPolicy = JSON.parse(fs.readFileSync(metrixBpPath, 'utf-8'))?.defaultPolicy || null;
          } catch (err) {
            console.warn('[CampaignSeeder] 메트릭스 블루프린트 시드 로드 경고:', err.message);
          }
        }

        const defaultAccounts = ggContent.accounts || [
          { loginId: '강영미', loginPw: '5254', sheetName: '깅영미5254' },
          { loginId: '김정례', loginPw: '3995', sheetName: '김정례-3995' },
          { loginId: '노영미', loginPw: '7791', sheetName: '노영미-7791' },
          { loginId: '송춘희', loginPw: '0307', sheetName: '송춘희0307' },
          { loginId: '지연옥', loginPw: '8336', sheetName: '지연옥-8336' }
        ];

        const existingGyeonggiCamps = CampaignStore.getAllCampaigns().filter(
          c =>
            c.id === gyeonggi622CampId ||
            c.id === 'camp_1793069358602' ||
            c.id === 'camp_1794792483912' ||
            c.surveyType === 'metrix_panel'
        );

        const formatGgAccSummary = (list) => {
          const cntMap = new Map();
          (list || []).forEach(it => {
            const k = it?.surveyorId || '기타';
            cntMap.set(k, (cntMap.get(k) || 0) + 1);
          });
          return Array.from(cntMap.entries()).map(([k, v]) => `${k} ${v}건`).join(' + ') || '5계정';
        };

        if (existingGyeonggiCamps.length === 0) {
          CampaignStore.createCampaign({
            id: gyeonggi622CampId,
            title: `[메트릭스] 2026년 경기도 소상공인 사업체패널 3차조사 (SNUM 622) - ${defaultAccounts.length}계정 통합 ${ggList.length}건 (강영미·김정례·노영미·송춘희·지연옥)`,
            description: `메트릭스 GetData(SNUM=622) · ${defaultAccounts.length}개 조사원 계정(${formatGgAccSummary(ggList)}) 통합 · 사업자번호 기반 폐업 리스트 자동 제외 · 컨택 팝업 휴대폰 번호 엑셀(구글시트) 변경 저장 후 [설문참여] · 8대 업종별 맞춤 가이드 체크 및 98%(Step 119) 안전 대기`,
            quotaType: 'b2b',
            surveyType: 'metrix_panel',
            snum: '622',
            accounts: defaultAccounts,
            sparePhones: ggContent.sparePhones || [],
            googleSheetUrl: ggContent.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1rp3yBon3PEHrSc71v_j_rs9zdQP2Vv_WS4chL5AUrUM/edit?gid=1453131911#gid=1453131911',
            quotaSourceFile: ggFile,
            hasMasterBlueprint: true,
            metrixPolicy: defaultMetrixPolicy || {},
            masterBaseline: { policy: defaultMetrixPolicy || {} },
            guidelineConfig: {
              surveyUrl: 'https://survey.metrix.co.kr/Contact/?SNUM=622',
              topic: '2026년 경기도 소상공인 사업체패널 3차조사 (SNUM 622)',
              engine: 'metrix_panel'
            },
            quotaDatabase: ggList
          });
        } else {
          for (const existingGyeonggiCamp of existingGyeonggiCamps) {
            let needGgUpdate = false;
            const existingDb = Array.isArray(existingGyeonggiCamp.quotaDatabase) ? existingGyeonggiCamp.quotaDatabase : [];
            const existingKeys = new Set(existingDb.map(q => `${q?.surveyorId || ''}::${q?.uid || ''}`));
            const hasMissingSeedItems = ggList.some(g => !existingKeys.has(`${g.surveyorId || ''}::${g.uid || ''}`));

            if (!Array.isArray(existingGyeonggiCamp.quotaDatabase) || existingDb.length < ggList.length || hasMissingSeedItems) {
              const prevByKey = new Map();
              existingDb.forEach(q => {
                if (q && q.uid) {
                  prevByKey.set(`${q.surveyorId || ''}::${q.uid}`, q);
                  if (!q.surveyorId && !prevByKey.has(`::${q.uid}`)) prevByKey.set(`::${q.uid}`, q);
                }
              });

              const ggKeySet = new Set();
              const mergedList = ggList.map(ggItem => {
                const k = `${ggItem.surveyorId || ''}::${ggItem.uid}`;
                ggKeySet.add(k);
                const prev = prevByKey.get(k) || prevByKey.get(`::${ggItem.uid}`);
                if (!prev) return ggItem;
                const prevAnsLen = Array.isArray(prev.submittedAnswers) ? prev.submittedAnswers.length : 0;
                const ggAnsLen = Array.isArray(ggItem.submittedAnswers) ? ggItem.submittedAnswers.length : 0;
                const resolvedClosed = prev.manualClosedOverride ? prev.isClosedBiz : ggItem.isClosedBiz;
                const resolvedBizStatus = prev.manualClosedOverride ? prev.bizStatus : ggItem.bizStatus;
                const isEitherDone = String(prev.status || '').includes('완료') || String(ggItem.status || '').includes('완료');
                const isPrevWait98 = /98%|99%/.test(String(prev.status || '')) || /98%|99%/.test(String(prev.quotaStatus || ''));
                const isGgWait98 = /98%|99%/.test(String(ggItem.status || '')) || /98%|99%/.test(String(ggItem.quotaStatus || ''));
                const resolvedStatus = isEitherDone
                  ? (String(ggItem.status || '').includes('완료') ? ggItem.status : prev.status)
                  : (isPrevWait98 && !isGgWait98
                    ? (prev.status || '진행중(98%)')
                    : (ggItem.status || prev.status || ''));
                const isOverQuota = String(resolvedStatus).includes('인원초과') || String(ggItem.rawMeta?.COMPLETE || '').toUpperCase() === 'OVER';
                const isSafeWait98 = isPrevWait98 || isGgWait98;
                const resolvedQuotaStatus = (resolvedClosed || isOverQuota)
                  ? 'excluded'
                  : ((prev.quotaStatus === 'completed' || ggItem.quotaStatus === 'completed' || isEitherDone)
                    ? 'completed'
                    : (isSafeWait98
                      ? '진행중(98%)'
                      : (prev.quotaStatus && prev.quotaStatus !== 'ready' ? prev.quotaStatus : (ggItem.quotaStatus || 'ready'))));

                return {
                  ...prev,
                  ...ggItem,
                  phone: (prev.phoneNeedsSync === false && prev.phone) ? prev.phone : ggItem.phone,
                  serverPhone: (prev.phoneNeedsSync === false && prev.serverPhone) ? prev.serverPhone : ggItem.serverPhone,
                  phoneNeedsSync: prev.phoneNeedsSync === false ? false : ggItem.phoneNeedsSync,
                  customGuide: prev.customGuide || ggItem.customGuide,
                  manualClosedOverride: prev.manualClosedOverride || false,
                  isClosedBiz: resolvedClosed,
                  bizStatus: resolvedBizStatus,
                  quotaStatus: resolvedQuotaStatus,
                  status: resolvedStatus,
                  completedAt: prev.completedAt || ggItem.completedAt || '',
                  pilotAt: ggItem.pilotAt || prev.pilotAt || '',
                  capturedSteps: (Array.isArray(ggItem.capturedSteps) && ggItem.capturedSteps.length > 0)
                    ? ggItem.capturedSteps
                    : (prev.capturedSteps || []),
                  submittedAnswers: ggAnsLen > prevAnsLen ? (ggItem.submittedAnswers || []) : (prev.submittedAnswers || [])
                };
              });

              // 기존 DB에만 존재하는 사용자 커스텀 항목이 있을 경우 유실 없이 뒤에 보존
              existingDb.forEach(q => {
                if (!q || !q.uid) return;
                const k = `${q.surveyorId || ''}::${q.uid}`;
                if (!ggKeySet.has(k)) {
                  const nextIdx = mergedList.length + 1;
                  mergedList.push({ ...q, index: nextIdx, seq: nextIdx, slotIndex: nextIdx });
                }
              });

              existingGyeonggiCamp.quotaDatabase = mergedList;
              existingGyeonggiCamp.quotaSourceFile = ggFile;
              needGgUpdate = true;
            } else {
              for (const ggItem of ggList) {
                const match = existingGyeonggiCamp.quotaDatabase.find(
                  q => String(q.uid) === String(ggItem.uid) && (!q.surveyorId || !ggItem.surveyorId || q.surveyorId === ggItem.surveyorId)
                );
                if (!match) continue;

                if (!match.surveyorId && ggItem.surveyorId) {
                  match.surveyorId = ggItem.surveyorId;
                  match.surveyorPw = ggItem.surveyorPw;
                  match.sheetName = ggItem.sheetName;
                  needGgUpdate = true;
                }
                if (!match.companyName && ggItem.companyName) {
                  match.companyName = ggItem.companyName;
                  needGgUpdate = true;
                }
                if (!match.bizNumber && ggItem.bizNumber) {
                  match.bizNumber = ggItem.bizNumber;
                  needGgUpdate = true;
                }
                if (!match.ceoName && ggItem.ceoName) {
                  match.ceoName = ggItem.ceoName;
                  needGgUpdate = true;
                }
                if (!match.ceoGender && ggItem.ceoGender) {
                  match.ceoGender = ggItem.ceoGender;
                  needGgUpdate = true;
                }
                if (!match.storePhone && ggItem.storePhone) {
                  match.storePhone = ggItem.storePhone;
                  needGgUpdate = true;
                }
                if (!match.excelPhone && ggItem.excelPhone) {
                  match.excelPhone = ggItem.excelPhone;
                  if (!match.phone) match.phone = ggItem.phone || ggItem.excelPhone;
                  needGgUpdate = true;
                }
                if (!match.road && ggItem.road) {
                  match.district = ggItem.district || match.district;
                  match.road = ggItem.road;
                  match.detailAddress = ggItem.detailAddress || match.detailAddress;
                  match.fullAddress = ggItem.fullAddress || match.fullAddress;
                  needGgUpdate = true;
                }
                if (ggItem.guaranteeSupport && match.guaranteeSupport !== ggItem.guaranteeSupport) {
                  match.guaranteeSupport = ggItem.guaranteeSupport;
                  needGgUpdate = true;
                }
                if (ggItem.excelDeposit !== undefined && ggItem.excelDeposit !== null && match.excelDeposit !== ggItem.excelDeposit) {
                  match.excelDeposit = ggItem.excelDeposit;
                  needGgUpdate = true;
                }
                if (ggItem.excelMonthlyRent !== undefined && ggItem.excelMonthlyRent !== null && match.excelMonthlyRent !== ggItem.excelMonthlyRent) {
                  match.excelMonthlyRent = ggItem.excelMonthlyRent;
                  needGgUpdate = true;
                }
                if (ggItem.industryKey && !match.industryKey) {
                  match.industryKey = ggItem.industryKey;
                  needGgUpdate = true;
                }
                if (!match.manualClosedOverride) {
                  if (ggItem.taxType && match.taxType !== ggItem.taxType) {
                    match.taxType = ggItem.taxType;
                    match.bizVerifiedAt = ggItem.bizVerifiedAt || match.bizVerifiedAt;
                    needGgUpdate = true;
                  }
                  if (match.isClosedBiz !== ggItem.isClosedBiz || (ggItem.bizStatus && match.bizStatus !== ggItem.bizStatus)) {
                    match.isClosedBiz = ggItem.isClosedBiz;
                    match.bizStatus = ggItem.bizStatus;
                    if (!match.isClosedBiz && match.quotaStatus === 'excluded') {
                      match.quotaStatus = 'ready';
                    } else if (match.isClosedBiz) {
                      match.quotaStatus = 'excluded';
                    }
                    needGgUpdate = true;
                  }
                }
                const ggAnsLen = Array.isArray(ggItem.submittedAnswers) ? ggItem.submittedAnswers.length : 0;
                const matchAnsLen = Array.isArray(match.submittedAnswers) ? match.submittedAnswers.length : 0;
                if (ggAnsLen > matchAnsLen) {
                  match.submittedAnswers = ggItem.submittedAnswers;
                  match.pilotAt = ggItem.pilotAt || match.pilotAt;
                  match.capturedSteps = ggItem.capturedSteps || match.capturedSteps;
                  needGgUpdate = true;
                }
                const isGgDone = ggItem.quotaStatus === 'completed' || (!/직전|대기/.test(String(ggItem.status || '')) && String(ggItem.status || '').includes('완료'));
                if (isGgDone && (match.quotaStatus !== 'completed' || !String(match.status || '').includes('완료'))) {
                  match.quotaStatus = 'completed';
                  match.status = ggItem.status && String(ggItem.status).includes('완료') ? ggItem.status : '완료';
                  needGgUpdate = true;
                } else if (ggItem.quotaStatus && ggItem.quotaStatus !== 'ready' && (match.quotaStatus === 'ready' || !match.quotaStatus)) {
                  match.quotaStatus = ggItem.quotaStatus;
                  match.status = ggItem.status || match.status;
                  needGgUpdate = true;
                }
                if (ggItem.phoneNeedsSync === false && ggItem.serverPhone && match.phoneNeedsSync !== false) {
                  match.phone = ggItem.phone || match.phone;
                  match.serverPhone = ggItem.serverPhone;
                  match.phoneNeedsSync = false;
                  needGgUpdate = true;
                }
              }
            }

            // 사용자의 업종별 맞춤 가이드(metrixPolicy / industryPolicies)를 절대 덮어쓰지 않고 신규 문항 가이드 기본 키만 보충
            const curPol = existingGyeonggiCamp.metrixPolicy || existingGyeonggiCamp.masterBaseline?.policy || {};
            if (!curPol.industryPolicies && defaultMetrixPolicy?.industryPolicies) {
              existingGyeonggiCamp.metrixPolicy = {
                ...defaultMetrixPolicy,
                ...curPol,
                industryPolicies: {
                  ...defaultMetrixPolicy.industryPolicies,
                  ...(curPol.industryPolicies || {})
                }
              };
              needGgUpdate = true;
            } else {
              if (!existingGyeonggiCamp.metrixPolicy) {
                existingGyeonggiCamp.metrixPolicy = { ...curPol };
                needGgUpdate = true;
              }
              const newPolicyDefaults = {
                funding_guaranteeRule: 'excel_sync',
                funding_whenGuaranteeX: '1',
                q10_fundMgmtMode: 'random',
                q12_1_evalReasonMode: 'random',
                q13_incomeRangeMode: 'range',
                owner_incomeMin: 250,
                owner_incomeMax: 400,
                owner_incomeStep: 5,
                q16_1_leaseSource: 'excel_first',
                q17_goodwillRangeMode: 'range',
                goodwill_min: 1000,
                goodwill_max: 5000,
                goodwill_step: 500,
                q21_femaleDiffMode: 'random',
                q22_hardshipMode: 'random',
                q23_climateImpact: '2',
                q24_competitivenessMode: 'random',
                q25_otherIncome: '2',
                q26_onlineRule: 'food_only_yes',
                q26_1_foodChannel: '3',
                q34_wageRangeMode: 'range',
                labor_wageMin: 240,
                labor_wageMax: 320,
                labor_wageStep: 5,
                q35_empChange: '2',
                q43_4_continueReasonMode: 'random',
                q44_investPlanMode: 'random',
                q60_awarenessRule: 'guarantee_sync',
                q66_1_otherOrgRouteMode: 'random',
                q67_desiredSupportMode: 'random',
                desired_support_rank3: '9',
                q68_policyIssueMode: 'random',
                policy_issue_rank1: '6',
                policy_issue_rank2: '8',
                policy_issue_rank3: '5',
                q69_mfgAddRule: 'all_no',
                check1_photoUploadMode: 'skip_upload'
              };
              for (const [pk, pv] of Object.entries(newPolicyDefaults)) {
                if (existingGyeonggiCamp.metrixPolicy[pk] === undefined) {
                  existingGyeonggiCamp.metrixPolicy[pk] = pv;
                  needGgUpdate = true;
                }
              }
              if (existingGyeonggiCamp.metrixPolicy.industryPolicies && typeof existingGyeonggiCamp.metrixPolicy.industryPolicies === 'object') {
                for (const indObj of Object.values(existingGyeonggiCamp.metrixPolicy.industryPolicies)) {
                  if (indObj && typeof indObj === 'object') {
                    if (indObj.funding_guaranteeRule === undefined) {
                      indObj.funding_guaranteeRule = 'excel_sync';
                      needGgUpdate = true;
                    }
                    if (indObj.funding_whenGuaranteeX === undefined) {
                      indObj.funding_whenGuaranteeX = '1';
                      needGgUpdate = true;
                    }
                  }
                }
              }
            }

            if (!Array.isArray(existingGyeonggiCamp.accounts) || existingGyeonggiCamp.accounts.length < defaultAccounts.length) {
              needGgUpdate = true;
            }

            if (needGgUpdate) {
              const activeDb = Array.isArray(existingGyeonggiCamp.quotaDatabase) ? existingGyeonggiCamp.quotaDatabase : ggList;
              const totalCnt = activeDb.length;
              const prevTitle = String(existingGyeonggiCamp.title || '');
              const updatedTitle = existingGyeonggiCamp.id === gyeonggi622CampId
                ? `[메트릭스] 2026년 경기도 소상공인 사업체패널 3차조사 (SNUM 622) - ${defaultAccounts.length}계정 통합 ${totalCnt}건 (강영미·김정례·노영미·송춘희·지연옥)`
                : (/\d+계정 통합 \d+건/.test(prevTitle)
                  ? prevTitle
                      .replace(/\d+계정 통합 \d+건/, `${defaultAccounts.length}계정 통합 ${totalCnt}건`)
                      .replace('강영미·김정례·노영미·송춘희)', '강영미·김정례·노영미·송춘희·지연옥)')
                      .replace('강영미·김정례·노영미)', '강영미·김정례·노영미·송춘희·지연옥)')
                  : prevTitle);

              CampaignStore.updateCampaign(existingGyeonggiCamp.id, {
                title: updatedTitle,
                description: `메트릭스 GetData(SNUM=622) · ${defaultAccounts.length}개 조사원 계정(${formatGgAccSummary(activeDb)}) 통합 · 사업자번호 기반 폐업 리스트 자동 제외 · 컨택 팝업 휴대폰 번호 엑셀(구글시트) 변경 저장 후 [설문참여] · 8대 업종별 맞춤 가이드 체크 및 98%(Step 119) 안전 대기`,
                accounts: defaultAccounts,
                sparePhones: ggContent.sparePhones || existingGyeonggiCamp.sparePhones || [],
                googleSheetUrl: existingGyeonggiCamp.googleSheetUrl || ggContent.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1rp3yBon3PEHrSc71v_j_rs9zdQP2Vv_WS4chL5AUrUM/edit?gid=1453131911#gid=1453131911',
                quotaDatabase: existingGyeonggiCamp.quotaDatabase,
                quotaSourceFile: existingGyeonggiCamp.quotaSourceFile || ggFile,
                metrixPolicy: existingGyeonggiCamp.metrixPolicy,
                hasMasterBlueprint: true
              });
            }
          }
        }
      } catch (err) {
        console.warn('[CampaignSeeder] 경기도 소상공인 패널 쿼터 시드 로드 경고:', err.message);
      }
    }

    // [KMAC] 2027년 한국산업의브랜드파워(K-BPI) 조사 (5911000005645 · 서울 100명 / 인천 50명 총 150명) 자동 시드
    try {
      const kbpiCampId = 'camp_kmac_kbpi_5911000005645';
      const kbpiFile = 'quota_kmac_kbpi_5911000005645.json';
      const seedKbpiDirectPath = path.join(quotasDir, kbpiFile);
      const kbpiPath = resolveQuotaReadPath(kbpiFile, quotasDir);
      if (fs.existsSync(kbpiPath)) {
        const kbpiJson = JSON.parse(fs.readFileSync(kbpiPath, 'utf-8'));
        const seedKbpiJson = fs.existsSync(seedKbpiDirectPath)
          ? JSON.parse(fs.readFileSync(seedKbpiDirectPath, 'utf-8'))
          : kbpiJson;
        const kbpiList = kbpiJson.data || kbpiJson.items || [];
        const seedKbpiList = seedKbpiJson.data || seedKbpiJson.items || kbpiList;
        if (kbpiList.length > 0) {
          const allNow = CampaignStore.getAllCampaigns();
          const existingKbpi = allNow.find(c => c.id === kbpiCampId);
          const defaultKbpiPolicy = {
            pilotStopAtStep: 'FINAL_GATE',
            pilotStopMigratedV31: true,
            usageRateCalibratedV35: true,
            loi7mMigratedV1: true,
            ...(seedKbpiJson.categoryRateOverrides ? { categoryRateOverrides: seedKbpiJson.categoryRateOverrides } : {}),
            stopBeforeFinalSubmit: true,
            targetLoiMinutes: 7,
            purchaseYesRate: 90,
            unaided4thBrandRate: 35,
            aidedExtraMin: 2,
            aidedExtraMax: 4,
            q6NoRate: 80,
            teenAutoNoneUnfitCategories: true,
            autoSyncGoogleSheet: true,
            customFoodLivingChannels: '편의점, 동네슈퍼, 이마트, 쿠팡, 홈플러스, 롯데마트, GS25, CU, 컬리, 네이버쇼핑',
            proxyServer: ''
          };
          if (!existingKbpi) {
            CampaignStore.createCampaign({
              id: kbpiCampId,
              title: '[KMAC] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 5911000005645 (서울 100 · 인천 50 / 총 150명)',
              description: 'KMA Research CAPI(ID:230) · 서울 노원구청 / 인천시청 미세분산 GPS · 품목별 구입경험 연동 · 성별·연령대 구분자 분할 배치',
              quotaType: 'b2c',
              surveyType: 'kmac_kbpi',
              loginId: '5911000005645',
              loginPw: '5911000005645',
              surveyorName: '5911000005645',
              googleSheetUrl: 'https://docs.google.com/spreadsheets/d/16XEpH7ru9A3eBpEHQqYm3cd3sMUWNBxqD-1tXoCR8Hg/edit',
              quotaSourceFile: kbpiFile,
              kbpiPolicy: defaultKbpiPolicy,
              hasMasterBlueprint: true,
              guidelineConfig: {
                surveyUrl: 'https://isurvey.kmaresearch.co.kr/sy/login',
                engine: 'kmac_kbpi',
                headless: true
              },
              quotaDatabase: kbpiList
            });
          } else if (!Array.isArray(existingKbpi.quotaDatabase) || existingKbpi.quotaDatabase.length === 0) {
            CampaignStore.updateCampaign(kbpiCampId, {
              quotaDatabase: kbpiList,
              quotaSourceFile: kbpiFile,
              kbpiPolicy: existingKbpi.kbpiPolicy || defaultKbpiPolicy,
              hasMasterBlueprint: true
            });
          } else {
            let kbpiNeedUpdate = false;
            let nextKbpiPolicy = existingKbpi.kbpiPolicy ? { ...existingKbpi.kbpiPolicy } : { ...defaultKbpiPolicy };
            if (!nextKbpiPolicy.pilotStopMigratedV31) {
              if (!nextKbpiPolicy.pilotStopAtStep || nextKbpiPolicy.pilotStopAtStep === 'Q4') {
                nextKbpiPolicy.pilotStopAtStep = 'FINAL_GATE';
              }
              nextKbpiPolicy.pilotStopMigratedV31 = true;
              kbpiNeedUpdate = true;
            }
            if (!nextKbpiPolicy.loi7mMigratedV1) {
              nextKbpiPolicy.targetLoiMinutes = 7;
              nextKbpiPolicy.loi7mMigratedV1 = true;
              kbpiNeedUpdate = true;
            }
            const applyUsageCalibration = !nextKbpiPolicy.usageRateCalibratedV37;
            if (applyUsageCalibration) {
              nextKbpiPolicy.usageRateCalibratedV35 = true;
              nextKbpiPolicy.usageRateCalibratedV36 = true;
              nextKbpiPolicy.usageRateCalibratedV37 = true;
              if (seedKbpiJson.categoryRateOverrides) {
                nextKbpiPolicy.categoryRateOverrides = seedKbpiJson.categoryRateOverrides;
              }
              kbpiNeedUpdate = true;
            }
            const seedByUid = new Map(seedKbpiList.map(x => [String(x.uid || '').trim(), x]));
            for (const row of existingKbpi.quotaDatabase) {
              const seedRow = seedByUid.get(String(row.uid || '').trim());
              if (!seedRow) continue;
              const isRowLocked = row.quotaStatus === 'completed' || row.status === '완료' ||
                ((row.quotaStatus === 'pilot_done' && !/문항4/.test(String(row.status || ''))) || /완료직전/.test(String(row.status || '')));
              for (const fk of ['education', 'job', 'householdIncome', 'maritalStatus', 'familySize', 'childrenCount', 'surveyDistrict', 'surveyDong']) {
                if (!row[fk] && seedRow[fk]) {
                  row[fk] = seedRow[fk];
                  kbpiNeedUpdate = true;
                }
              }
              if (Array.isArray(seedRow.categoryConfigs) && seedRow.categoryConfigs.length > 0) {
                if (!Array.isArray(row.categoryConfigs) || (applyUsageCalibration && !isRowLocked)) {
                  row.categoryConfigs = seedRow.categoryConfigs.map(sCfg => ({ ...sCfg }));
                  kbpiNeedUpdate = true;
                } else {
                  seedRow.categoryConfigs.forEach((sCfg, sIdx) => {
                    if (!sCfg) return;
                    if (!row.categoryConfigs[sIdx]) {
                      row.categoryConfigs[sIdx] = { ...sCfg };
                      kbpiNeedUpdate = true;
                      return;
                    }
                    const rCfg = row.categoryConfigs[sIdx];
                    if (!rCfg.categoryName && sCfg.categoryName) {
                      rCfg.categoryName = sCfg.categoryName;
                      kbpiNeedUpdate = true;
                    }
                    if (!rCfg.purchaseExp && sCfg.purchaseExp) {
                      rCfg.purchaseExp = sCfg.purchaseExp;
                      kbpiNeedUpdate = true;
                    }
                    const curTop = String(rCfg.topBrand || '').trim();
                    if ((!curTop || curTop === '있음' || /^\d+$/.test(curTop)) && sCfg.topBrand) {
                      rCfg.topBrand = rCfg.purchaseExp === '없음' ? '없음' : sCfg.topBrand;
                      kbpiNeedUpdate = true;
                    }
                  });
                }
              }
              if (row.quotaStatus === 'pilot_done' && /문항4/.test(String(row.status || ''))) {
                row.quotaStatus = 'q4_wait';
                kbpiNeedUpdate = true;
              }
            }
            if (kbpiNeedUpdate) {
              CampaignStore.updateCampaign(kbpiCampId, {
                quotaDatabase: existingKbpi.quotaDatabase,
                quotaSourceFile: existingKbpi.quotaSourceFile || kbpiFile,
                kbpiPolicy: nextKbpiPolicy,
                hasMasterBlueprint: true
              });
              if (applyUsageCalibration && path.resolve(kbpiPath) !== path.resolve(seedKbpiDirectPath)) {
                writeQuotaJsonRuntime(
                  kbpiFile,
                  {
                    ...kbpiJson,
                    updatedAt: new Date().toISOString(),
                    totalCount: existingKbpi.quotaDatabase.length,
                    data: existingKbpi.quotaDatabase
                  },
                  quotasDir
                );
              }
            }
          }
        }
      }
    } catch (kbpiErr) {
      console.warn('[CampaignSeeder] K-BPI 캠페인 시드 경고:', kbpiErr.message);
    }

    // [KMAC] 2027년 한국산업의브랜드파워(K-BPI) 조사 (6802000011999 · 서울 1명 / 인천 40명 총 41명) 자동 시드
    try {
      const kbpi2CampId = 'camp_kmac_kbpi_6802000011999';
      const kbpi2File = 'quota_kmac_kbpi_6802000011999.json';
      const seedKbpi2DirectPath = path.join(quotasDir, kbpi2File);
      const kbpi2Path = resolveQuotaReadPath(kbpi2File, quotasDir);
      if (fs.existsSync(kbpi2Path)) {
        const kbpi2Json = JSON.parse(fs.readFileSync(kbpi2Path, 'utf-8'));
        const seedKbpi2Json = fs.existsSync(seedKbpi2DirectPath)
          ? JSON.parse(fs.readFileSync(seedKbpi2DirectPath, 'utf-8'))
          : kbpi2Json;
        const kbpi2List = kbpi2Json.data || kbpi2Json.items || [];
        const seedKbpi2List = seedKbpi2Json.data || seedKbpi2Json.items || kbpi2List;
        if (kbpi2List.length > 0) {
          const allNow2 = CampaignStore.getAllCampaigns();
          const existingKbpi2 = allNow2.find(c => c.id === kbpi2CampId);
          const baseKbpiCamp = allNow2.find(c => c.id === 'camp_kmac_kbpi_5911000005645');
          const inheritedProxy = baseKbpiCamp?.kbpiPolicy?.proxyServer || process.env.KBPI_PROXY_SERVER || '';
          const defaultKbpi2Policy = {
            pilotStopAtStep: 'FINAL_GATE',
            pilotStopMigratedV31: true,
            usageRateCalibratedV35: true,
            loi7mMigratedV1: true,
            seoulOfficeCalibratedV1: true,
            ...(seedKbpi2Json.categoryRateOverrides ? { categoryRateOverrides: seedKbpi2Json.categoryRateOverrides } : {}),
            stopBeforeFinalSubmit: true,
            targetLoiMinutes: 7,
            purchaseYesRate: 90,
            unaided4thBrandRate: 35,
            aidedExtraMin: 2,
            aidedExtraMax: 4,
            q6NoRate: 80,
            teenAutoNoneUnfitCategories: true,
            autoSyncGoogleSheet: true,
            customFoodLivingChannels: '편의점, 동네슈퍼, 이마트, 쿠팡, 홈플러스, 롯데마트, GS25, CU, 컬리, 네이버쇼핑',
            proxyServer: inheritedProxy
          };
          const kbpi2Title = '[KMAC] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 6802000011999 (서울 100 · 인천 50 / 총 150명)';
          const kbpi2Desc = 'KMA Research CAPI(ID:230) · 서울 구로구청 / 인천시청 미세분산 GPS · 품목별 구입경험 연동 · 성별·연령대 구분자 분할 배치';
          if (!existingKbpi2) {
            CampaignStore.createCampaign({
              id: kbpi2CampId,
              title: kbpi2Title,
              description: kbpi2Desc,
              quotaType: 'b2c',
              surveyType: 'kmac_kbpi',
              loginId: '6802000011999',
              loginPw: '6802000011999',
              surveyorName: '6802000011999',
              googleSheetUrl: 'https://docs.google.com/spreadsheets/d/16XEpH7ru9A3eBpEHQqYm3cd3sMUWNBxqD-1tXoCR8Hg/edit?gid=1413850752#gid=1413850752',
              quotaSourceFile: kbpi2File,
              kbpiPolicy: defaultKbpi2Policy,
              hasMasterBlueprint: true,
              guidelineConfig: {
                surveyUrl: 'https://isurvey.kmaresearch.co.kr/sy/login',
                engine: 'kmac_kbpi',
                headless: true
              },
              quotaDatabase: kbpi2List
            });
          } else if (!Array.isArray(existingKbpi2.quotaDatabase) || existingKbpi2.quotaDatabase.length === 0) {
            CampaignStore.updateCampaign(kbpi2CampId, {
              title: kbpi2Title,
              description: kbpi2Desc,
              quotaDatabase: kbpi2List,
              quotaSourceFile: kbpi2File,
              kbpiPolicy: existingKbpi2.kbpiPolicy || defaultKbpi2Policy,
              hasMasterBlueprint: true
            });
          } else {
            let kbpi2NeedUpdate = existingKbpi2.description !== kbpi2Desc || (existingKbpi2.quotaDatabase.length >= 150 && existingKbpi2.title !== kbpi2Title);
            let nextKbpi2Policy = existingKbpi2.kbpiPolicy ? { ...existingKbpi2.kbpiPolicy } : { ...defaultKbpi2Policy };
            if (!nextKbpi2Policy.loi7mMigratedV1) {
              nextKbpi2Policy.targetLoiMinutes = 7;
              nextKbpi2Policy.loi7mMigratedV1 = true;
              kbpi2NeedUpdate = true;
            }
            const applySeoulOffice2 = !nextKbpi2Policy.seoulOfficeCalibratedV1;
            if (applySeoulOffice2) {
              nextKbpi2Policy.seoulOfficeCalibratedV1 = true;
              kbpi2NeedUpdate = true;
            }
            const seed2ByUid = new Map(seedKbpi2List.map(x => [String(x.uid || '').trim(), x]));
            for (const row of existingKbpi2.quotaDatabase) {
              const rowUid = String(row.uid || '').trim();
              const seedRow = seed2ByUid.get(rowUid);
              if (!seedRow) continue;
              for (const fk of ['education', 'job', 'householdIncome', 'maritalStatus', 'familySize', 'childrenCount', 'surveyDistrict', 'surveyDong']) {
                if (!row[fk] && seedRow[fk]) {
                  row[fk] = seedRow[fk];
                  kbpi2NeedUpdate = true;
                }
              }
              const isLockedDone = row.quotaStatus === 'completed' || row.status === '완료' || rowUid === 'Q2620100101769';
              if (!isLockedDone && String(row.region || '').includes('서울') && (applySeoulOffice2 || row.surveyDistrict === '노원구' || row.gpsLabel === '서울 노원구청')) {
                for (const gk of ['surveyDistrict', 'surveyDong', 'gpsLabel', 'latitude', 'longitude']) {
                  if (seedRow[gk] && row[gk] !== seedRow[gk]) {
                    row[gk] = seedRow[gk];
                    kbpi2NeedUpdate = true;
                  }
                }
              }
            }
            if (kbpi2NeedUpdate) {
              CampaignStore.updateCampaign(kbpi2CampId, {
                ...(existingKbpi2.quotaDatabase.length >= 150 ? { title: kbpi2Title } : {}),
                description: kbpi2Desc,
                quotaDatabase: existingKbpi2.quotaDatabase,
                quotaSourceFile: existingKbpi2.quotaSourceFile || kbpi2File,
                kbpiPolicy: nextKbpi2Policy,
                hasMasterBlueprint: true
              });
              if (applySeoulOffice2 && path.resolve(kbpi2Path) !== path.resolve(seedKbpi2DirectPath)) {
                writeQuotaJsonRuntime(
                  kbpi2File,
                  {
                    ...kbpi2Json,
                    updatedAt: new Date().toISOString(),
                    totalCount: existingKbpi2.quotaDatabase.length,
                    data: existingKbpi2.quotaDatabase
                  },
                  quotasDir
                );
              }
            }
          }
        }
      }
    } catch (kbpi2Err) {
      console.warn('[CampaignSeeder] K-BPI 6802000011999 캠페인 시드 경고:', kbpi2Err.message);
    }

    // [KMAC] 2027년 한국산업의브랜드파워(K-BPI) 조사 (6801000002586 · 서울 120명 / 인천 60명 총 180명) 자동 시드
    try {
      const kbpi3CampId = 'camp_kmac_kbpi_6801000002586';
      const kbpi3File = 'quota_kmac_kbpi_6801000002586.json';
      const seedKbpi3DirectPath = path.join(quotasDir, kbpi3File);
      const kbpi3Path = resolveQuotaReadPath(kbpi3File, quotasDir);
      if (fs.existsSync(kbpi3Path)) {
        const kbpi3Json = JSON.parse(fs.readFileSync(kbpi3Path, 'utf-8'));
        const seedKbpi3Json = fs.existsSync(seedKbpi3DirectPath)
          ? JSON.parse(fs.readFileSync(seedKbpi3DirectPath, 'utf-8'))
          : kbpi3Json;
        const kbpi3List = kbpi3Json.data || kbpi3Json.items || [];
        const seedKbpi3List = seedKbpi3Json.data || seedKbpi3Json.items || kbpi3List;
        if (kbpi3List.length > 0) {
          const allNow3 = CampaignStore.getAllCampaigns();
          const existingKbpi3 = allNow3.find(c => c.id === kbpi3CampId);
          const baseKbpiCamp = allNow3.find(c => c.id === 'camp_kmac_kbpi_5911000005645');
          const inheritedProxy = baseKbpiCamp?.kbpiPolicy?.proxyServer || process.env.KBPI_PROXY_SERVER || '';
          const defaultKbpi3Policy = {
            pilotStopAtStep: 'FINAL_GATE',
            pilotStopMigratedV31: true,
            usageRateCalibratedV35: true,
            loi7mMigratedV1: true,
            seoulOfficeCalibratedV1: true,
            ...(seedKbpi3Json.categoryRateOverrides ? { categoryRateOverrides: seedKbpi3Json.categoryRateOverrides } : {}),
            stopBeforeFinalSubmit: true,
            targetLoiMinutes: 7,
            purchaseYesRate: 90,
            unaided4thBrandRate: 35,
            aidedExtraMin: 2,
            aidedExtraMax: 4,
            q6NoRate: 80,
            teenAutoNoneUnfitCategories: true,
            autoSyncGoogleSheet: true,
            customFoodLivingChannels: '편의점, 동네슈퍼, 이마트, 쿠팡, 홈플러스, 롯데마트, GS25, CU, 컬리, 네이버쇼핑',
            proxyServer: inheritedProxy
          };
          const kbpi3Desc = 'KMA Research CAPI(ID:230) · 서울 송파구청 / 인천시청 미세분산 GPS · 품목별 구입경험 연동 · 성별·연령대 구분자 분할 배치';
          if (!existingKbpi3) {
            CampaignStore.createCampaign({
              id: kbpi3CampId,
              title: '[KMAC] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 6801000002586 (서울 120 · 인천 60 / 총 180명)',
              description: kbpi3Desc,
              quotaType: 'b2c',
              surveyType: 'kmac_kbpi',
              loginId: '6801000002586',
              loginPw: '6801000002586',
              surveyorName: '6801000002586',
              googleSheetUrl: 'https://docs.google.com/spreadsheets/d/16XEpH7ru9A3eBpEHQqYm3cd3sMUWNBxqD-1tXoCR8Hg/edit?gid=480543248#gid=480543248',
              quotaSourceFile: kbpi3File,
              kbpiPolicy: defaultKbpi3Policy,
              hasMasterBlueprint: true,
              guidelineConfig: {
                surveyUrl: 'https://isurvey.kmaresearch.co.kr/sy/login',
                engine: 'kmac_kbpi',
                headless: true
              },
              quotaDatabase: kbpi3List
            });
          } else if (!Array.isArray(existingKbpi3.quotaDatabase) || existingKbpi3.quotaDatabase.length === 0) {
            CampaignStore.updateCampaign(kbpi3CampId, {
              description: kbpi3Desc,
              quotaDatabase: kbpi3List,
              quotaSourceFile: kbpi3File,
              kbpiPolicy: existingKbpi3.kbpiPolicy || defaultKbpi3Policy,
              hasMasterBlueprint: true
            });
          } else {
            let kbpi3NeedUpdate = existingKbpi3.description !== kbpi3Desc;
            let nextKbpi3Policy = existingKbpi3.kbpiPolicy ? { ...existingKbpi3.kbpiPolicy } : { ...defaultKbpi3Policy };
            if (!nextKbpi3Policy.loi7mMigratedV1) {
              nextKbpi3Policy.targetLoiMinutes = 7;
              nextKbpi3Policy.loi7mMigratedV1 = true;
              kbpi3NeedUpdate = true;
            }
            const applySeoulOffice3 = !nextKbpi3Policy.seoulOfficeCalibratedV1;
            if (applySeoulOffice3) {
              nextKbpi3Policy.seoulOfficeCalibratedV1 = true;
              kbpi3NeedUpdate = true;
            }
            const seed3ByUid = new Map(seedKbpi3List.map(x => [String(x.uid || '').trim(), x]));
            for (const row of existingKbpi3.quotaDatabase) {
              const seedRow = seed3ByUid.get(String(row.uid || '').trim());
              if (!seedRow) continue;
              for (const fk of ['education', 'job', 'householdIncome', 'maritalStatus', 'familySize', 'childrenCount', 'surveyDistrict', 'surveyDong']) {
                if (!row[fk] && seedRow[fk]) {
                  row[fk] = seedRow[fk];
                  kbpi3NeedUpdate = true;
                }
              }
              if (String(row.region || '').includes('서울') && (applySeoulOffice3 || row.surveyDistrict === '노원구' || row.gpsLabel === '서울 노원구청')) {
                for (const gk of ['surveyDistrict', 'surveyDong', 'gpsLabel', 'latitude', 'longitude']) {
                  if (seedRow[gk] && row[gk] !== seedRow[gk]) {
                    row[gk] = seedRow[gk];
                    kbpi3NeedUpdate = true;
                  }
                }
              }
            }
            if (kbpi3NeedUpdate) {
              CampaignStore.updateCampaign(kbpi3CampId, {
                description: kbpi3Desc,
                quotaDatabase: existingKbpi3.quotaDatabase,
                quotaSourceFile: existingKbpi3.quotaSourceFile || kbpi3File,
                kbpiPolicy: nextKbpi3Policy,
                hasMasterBlueprint: true
              });
              if (applySeoulOffice3 && path.resolve(kbpi3Path) !== path.resolve(seedKbpi3DirectPath)) {
                writeQuotaJsonRuntime(
                  kbpi3File,
                  {
                    ...kbpi3Json,
                    updatedAt: new Date().toISOString(),
                    totalCount: existingKbpi3.quotaDatabase.length,
                    data: existingKbpi3.quotaDatabase
                  },
                  quotasDir
                );
              }
            }
          }
        }
      }
    } catch (kbpi3Err) {
      console.warn('[CampaignSeeder] K-BPI 6801000002586 캠페인 시드 경고:', kbpi3Err.message);
    }

    // [KMAC] 2027년 한국산업의브랜드파워(K-BPI) 조사 (6703000004357 · 권정애 · 서울 60명 / 인천 100명 총 160명) 자동 시드
    try {
      const kbpi4CampId = 'camp_kmac_kbpi_6703000004357';
      const kbpi4File = 'quota_kmac_kbpi_6703000004357.json';
      const seedKbpi4DirectPath = path.join(quotasDir, kbpi4File);
      const kbpi4Path = resolveQuotaReadPath(kbpi4File, quotasDir);
      if (fs.existsSync(kbpi4Path)) {
        const kbpi4Json = JSON.parse(fs.readFileSync(kbpi4Path, 'utf-8'));
        const seedKbpi4Json = fs.existsSync(seedKbpi4DirectPath)
          ? JSON.parse(fs.readFileSync(seedKbpi4DirectPath, 'utf-8'))
          : kbpi4Json;
        const kbpi4List = kbpi4Json.data || kbpi4Json.items || [];
        const seedKbpi4List = seedKbpi4Json.data || seedKbpi4Json.items || kbpi4List;
        if (kbpi4List.length > 0) {
          const allNow4 = CampaignStore.getAllCampaigns();
          const existingKbpi4 = allNow4.find(c => c.id === kbpi4CampId);
          const baseKbpiCamp = allNow4.find(c => c.id === 'camp_kmac_kbpi_5911000005645');
          const inheritedProxy = baseKbpiCamp?.kbpiPolicy?.proxyServer || process.env.KBPI_PROXY_SERVER || '';
          const defaultKbpi4Policy = {
            pilotStopAtStep: 'FINAL_GATE',
            pilotStopMigratedV31: true,
            usageRateCalibratedV35: true,
            loi7mMigratedV1: true,
            seoulOfficeCalibratedV1: true,
            ...(seedKbpi4Json.categoryRateOverrides ? { categoryRateOverrides: seedKbpi4Json.categoryRateOverrides } : {}),
            stopBeforeFinalSubmit: true,
            targetLoiMinutes: 7,
            purchaseYesRate: 90,
            unaided4thBrandRate: 35,
            aidedExtraMin: 2,
            aidedExtraMax: 4,
            q6NoRate: 80,
            teenAutoNoneUnfitCategories: true,
            autoSyncGoogleSheet: true,
            customFoodLivingChannels: '편의점, 동네슈퍼, 이마트, 쿠팡, 홈플러스, 롯데마트, GS25, CU, 컬리, 네이버쇼핑',
            proxyServer: inheritedProxy
          };
          const kbpi4Desc = 'KMA Research CAPI(ID:230) · 면접원 권정애 · 서울 구로·강서·양천구청 / 인천 부평구청·인천시청 미세분산 GPS · 품목별 구입경험 연동 · 성별·연령대 구분자 분할 배치';
          if (!existingKbpi4) {
            CampaignStore.createCampaign({
              id: kbpi4CampId,
              title: '[KMAC] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 6703000004357 (권정애 · 서울 60 · 인천 100 / 총 160명)',
              description: kbpi4Desc,
              quotaType: 'b2c',
              surveyType: 'kmac_kbpi',
              loginId: '6703000004357',
              loginPw: '6703000004357',
              surveyorName: '6703000004357',
              googleSheetUrl: 'https://docs.google.com/spreadsheets/d/16XEpH7ru9A3eBpEHQqYm3cd3sMUWNBxqD-1tXoCR8Hg/edit?gid=1343468278#gid=1343468278',
              quotaSourceFile: kbpi4File,
              kbpiPolicy: defaultKbpi4Policy,
              hasMasterBlueprint: true,
              guidelineConfig: {
                surveyUrl: 'https://isurvey.kmaresearch.co.kr/sy/login',
                engine: 'kmac_kbpi',
                headless: true
              },
              quotaDatabase: kbpi4List
            });
          } else if (!Array.isArray(existingKbpi4.quotaDatabase) || existingKbpi4.quotaDatabase.length === 0) {
            CampaignStore.updateCampaign(kbpi4CampId, {
              description: kbpi4Desc,
              quotaDatabase: kbpi4List,
              quotaSourceFile: kbpi4File,
              kbpiPolicy: existingKbpi4.kbpiPolicy || defaultKbpi4Policy,
              hasMasterBlueprint: true
            });
          } else {
            let kbpi4NeedUpdate = existingKbpi4.description !== kbpi4Desc;
            let nextKbpi4Policy = existingKbpi4.kbpiPolicy ? { ...existingKbpi4.kbpiPolicy } : { ...defaultKbpi4Policy };
            const seed4ByUid = new Map(seedKbpi4List.map(x => [String(x.uid || '').trim(), x]));
            for (const row of existingKbpi4.quotaDatabase) {
              const seedRow = seed4ByUid.get(String(row.uid || '').trim());
              if (!seedRow) continue;
              for (const fk of ['education', 'job', 'householdIncome', 'maritalStatus', 'familySize', 'childrenCount', 'surveyDistrict', 'surveyDong']) {
                if (!row[fk] && seedRow[fk]) {
                  row[fk] = seedRow[fk];
                  kbpi4NeedUpdate = true;
                }
              }
            }
            if (kbpi4NeedUpdate) {
              CampaignStore.updateCampaign(kbpi4CampId, {
                description: kbpi4Desc,
                quotaDatabase: existingKbpi4.quotaDatabase,
                quotaSourceFile: existingKbpi4.quotaSourceFile || kbpi4File,
                kbpiPolicy: nextKbpi4Policy,
                hasMasterBlueprint: true
              });
            }
          }
        }
      }
    } catch (kbpi4Err) {
      console.warn('[CampaignSeeder] K-BPI 6703000004357 캠페인 시드 경고:', kbpi4Err.message);
    }

    // [KMAC] 2027년 한국산업의브랜드파워(K-BPI) 조사 (6509000006982 · 이계숙 / 5904000000069 · 김영옥 / 6211000006994 · 편혜정) 자동 시드
    for (const extraKbpi of [
      {
        campId: 'camp_kmac_kbpi_6509000006982',
        file: 'quota_kmac_kbpi_6509000006982.json',
        loginId: '6509000006982',
        gid: '1503992553',
        title: '[KMAC] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 6509000006982 (이계숙 · 서울 광진구 120 · 인천 서구 30 / 총 150명)',
        desc: 'KMA Research CAPI(ID:230) · 면접원 이계숙 · 서울 광진구청(4개동) / 인천 서구청(4개동) 미세분산 GPS · 품목별 구입경험 연동 · 성별·연령대 구분자 분할 배치'
      },
      {
        campId: 'camp_kmac_kbpi_5904000000069',
        file: 'quota_kmac_kbpi_5904000000069.json',
        loginId: '5904000000069',
        gid: '23432168',
        title: '[KMAC] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 5904000000069 (김영옥 · 서울 은평구 100명)',
        desc: 'KMA Research CAPI(ID:230) · 면접원 김영옥 · 서울 은평구청(4개동) 미세분산 GPS · 품목별 구입경험 연동 · 성별·연령대 구분자 분할 배치'
      },
      {
        campId: 'camp_kmac_kbpi_6211000006994',
        file: 'quota_kmac_kbpi_6211000006994.json',
        loginId: '6211000006994',
        gid: '505480509',
        title: '[KMAC] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 6211000006994 (편혜정 · 서울 서대문구 120 · 인천 연수구 30 / 총 150명)',
        desc: 'KMA Research CAPI(ID:230) · 면접원 편혜정 · 서울 서대문구청(4개동) / 인천 연수구청(2개동) 미세분산 GPS · 품목별 구입경험 연동 · 성별·연령대 구분자 분할 배치'
      },
      {
        campId: 'camp_kmac_kbpi_6701000000235',
        file: 'quota_kmac_kbpi_6701000000235.json',
        loginId: '6701000000235',
        gid: '877676757',
        title: '[KMAC] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 6701000000235 (정원미 · 서울 1페이지 21~50번 / 총 30명)',
        desc: 'KMA Research CAPI(ID:230) · 면접원 정원미 · 1페이지 21번(임민택)~50번(김영신) 전용 · 기존 CAPI 위치확인 보존 · 품목별 구입경험 연동 · 성별·연령대 구분자 분할 배치'
      },
      {
        campId: 'camp_kmac_kbpi_booster_5911000005645',
        file: 'quota_kmac_kbpi_booster_5911000005645.json',
        loginId: '5911000005645',
        sheetId: '1d7VMUQmDi0a0bTjJE0r4h0laWgJsfaFztcpx5drJ_TQ',
        gid: '291432089',
        title: '[KMAC 부스터] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 5911000005645 (강영미 · 서울 노원구 151~180번 / 총 30명)',
        desc: 'KMA Research CAPI(ID:230) 부스터 · 면접원 강영미 · 서울 노원구청 미세분산 GPS · 만 18~59세 · 1인당 10개 산업군 응답 · 부스터 전용 구글시트 양방향 연동'
      },
      {
        campId: 'camp_kmac_kbpi_booster_5904000000069',
        file: 'quota_kmac_kbpi_booster_5904000000069.json',
        loginId: '5904000000069',
        sheetId: '1d7VMUQmDi0a0bTjJE0r4h0laWgJsfaFztcpx5drJ_TQ',
        gid: '1705985778',
        title: '[KMAC 부스터] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 5904000000069 (김영옥 · 서울 은평구 101~130번 / 총 30명)',
        desc: 'KMA Research CAPI(ID:230) 부스터 · 면접원 김영옥 · 서울 은평구청(4개동) 미세분산 GPS · 만 18~59세 · 1인당 10개 산업군 응답 · 부스터 전용 구글시트 양방향 연동'
      },
      {
        campId: 'camp_kmac_kbpi_booster_6802000011999',
        file: 'quota_kmac_kbpi_booster_6802000011999.json',
        loginId: '6802000011999',
        sheetId: '1d7VMUQmDi0a0bTjJE0r4h0laWgJsfaFztcpx5drJ_TQ',
        gid: '1127667161',
        title: '[KMAC 부스터] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 6802000011999 (노영미 · 서울 구로구 151~165번 / 총 15명)',
        desc: 'KMA Research CAPI(ID:230) 부스터 · 면접원 노영미 · 서울 구로구청(4개동) 미세분산 GPS · 만 18~59세 · 1인당 10개 산업군 응답 · 부스터 전용 구글시트 양방향 연동'
      },
      {
        campId: 'camp_kmac_kbpi_booster_6801000002586',
        file: 'quota_kmac_kbpi_booster_6801000002586.json',
        loginId: '6801000002586',
        sheetId: '1d7VMUQmDi0a0bTjJE0r4h0laWgJsfaFztcpx5drJ_TQ',
        gid: '1808241770',
        title: '[KMAC 부스터] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 6801000002586 (지연옥 · 서울 송파구 181~210번 / 총 30명)',
        desc: 'KMA Research CAPI(ID:230) 부스터 · 면접원 지연옥 · 서울 송파구청 미세분산 GPS · 만 18~59세 · 1인당 10개 산업군 응답 · 부스터 전용 구글시트 양방향 연동'
      },
      {
        campId: 'camp_kmac_kbpi_booster_6509000006982',
        file: 'quota_kmac_kbpi_booster_6509000006982.json',
        loginId: '6509000006982',
        sheetId: '1d7VMUQmDi0a0bTjJE0r4h0laWgJsfaFztcpx5drJ_TQ',
        gid: '1071491979',
        title: '[KMAC 부스터] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 6509000006982 (이계숙 · 서울 광진구 151~165번 / 총 15명)',
        desc: 'KMA Research CAPI(ID:230) 부스터 · 면접원 이계숙 · 서울 광진구청(4개동) 미세분산 GPS · 만 18~59세 · 1인당 10개 산업군 응답 · 부스터 전용 구글시트 양방향 연동'
      },
      {
        campId: 'camp_kmac_kbpi_booster_6211000006994',
        file: 'quota_kmac_kbpi_booster_6211000006994.json',
        loginId: '6211000006994',
        sheetId: '1d7VMUQmDi0a0bTjJE0r4h0laWgJsfaFztcpx5drJ_TQ',
        gid: '949645901',
        title: '[KMAC 부스터] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 6211000006994 (편혜정 · 서울 서대문구 121~135번 / 총 15명)',
        desc: 'KMA Research CAPI(ID:230) 부스터 · 면접원 편혜정 · 서울 서대문구청(4개동) 미세분산 GPS · 만 18~59세 · 1인당 10개 산업군 응답 · 부스터 전용 구글시트 양방향 연동'
      },
      {
        campId: 'camp_kmac_kbpi_6810000003425',
        file: 'quota_kmac_kbpi_booster_6810000003425.json',
        loginId: '6810000003425',
        sheetId: '1d7VMUQmDi0a0bTjJE0r4h0laWgJsfaFztcpx5drJ_TQ',
        gid: '141019489',
        title: '[KMAC 부스터] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 6810000003425 (정영숙 · 서울 동작구 72~100번 / 총 29명)',
        desc: 'KMA Research CAPI(ID:230) 부스터 · 면접원 정영숙(6810000003425) · 부스터 72번(김동혁)~100번(조연준) 29명 전용 · 기존 CAPI 위치확인 보존 · 부스터 전용 구글시트 양방향 연동'
      },
      {
        campId: 'camp_kmac_kbpi_booster_6202000002855',
        file: 'quota_kmac_kbpi_booster_6202000002855.json',
        loginId: '6202000002855',
        sheetId: '1d7VMUQmDi0a0bTjJE0r4h0laWgJsfaFztcpx5drJ_TQ',
        gid: '459886717',
        title: '[KMAC 부스터] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 6202000002855 (김정례 · 서울 노원역 99~118번 / 총 20명)',
        desc: 'KMA Research CAPI(ID:230) 부스터 · 면접원 김정례 · 서울 노원역(노원구 4개동) 미세분산 GPS · 만 18~59세 · 1인당 10개 산업군 응답 · 부스터 전용 구글시트 양방향 연동'
      },
      {
        campId: 'camp_kmac_kbpi_booster_6703000004357',
        file: 'quota_kmac_kbpi_booster_6703000004357.json',
        loginId: '6703000004357',
        sheetId: '1d7VMUQmDi0a0bTjJE0r4h0laWgJsfaFztcpx5drJ_TQ',
        gid: '928293726',
        title: '[KMAC 부스터] 2027년 한국산업의브랜드파워(K-BPI) 조사 - 6703000004357 (권정애 · 서울 구로·강서·양천구 161~175번 / 총 15명)',
        desc: 'KMA Research CAPI(ID:230) 부스터 · 면접원 권정애 · 서울 구로·강서·양천구청 미세분산 GPS · 만 18~59세 · 1인당 10개 산업군 응답 · 부스터 전용 구글시트 양방향 연동'
      }
    ]) {
      try {
        const seedDirectPath = path.join(quotasDir, extraKbpi.file);
        const readPath = resolveQuotaReadPath(extraKbpi.file, quotasDir);
        if (fs.existsSync(readPath)) {
          const kbpiJson = JSON.parse(fs.readFileSync(readPath, 'utf-8'));
          const seedKbpiJson = fs.existsSync(seedDirectPath)
            ? JSON.parse(fs.readFileSync(seedDirectPath, 'utf-8'))
            : kbpiJson;
          const kbpiList = kbpiJson.data || kbpiJson.items || [];
          const seedKbpiList = seedKbpiJson.data || seedKbpiJson.items || kbpiList;
          if (kbpiList.length > 0) {
            const allNow = CampaignStore.getAllCampaigns();
            const existingCamp = allNow.find(c => c.id === extraKbpi.campId);
            const baseKbpiCamp = allNow.find(c => c.id === 'camp_kmac_kbpi_5911000005645');
            const inheritedProxy = baseKbpiCamp?.kbpiPolicy?.proxyServer || process.env.KBPI_PROXY_SERVER || '';
            const defaultPolicy = {
              pilotStopAtStep: 'FINAL_GATE',
              pilotStopMigratedV31: true,
              usageRateCalibratedV35: true,
              loi7mMigratedV1: true,
              seoulOfficeCalibratedV1: true,
              district4DongCalibratedV2: true,
              ...(seedKbpiJson.categoryRateOverrides ? { categoryRateOverrides: seedKbpiJson.categoryRateOverrides } : {}),
              stopBeforeFinalSubmit: true,
              targetLoiMinutes: 7,
              purchaseYesRate: 90,
              unaided4thBrandRate: 35,
              aidedExtraMin: 2,
              aidedExtraMax: 4,
              q6NoRate: 80,
              teenAutoNoneUnfitCategories: true,
              autoSyncGoogleSheet: true,
              customFoodLivingChannels: '편의점, 동네슈퍼, 이마트, 쿠팡, 홈플러스, 롯데마트, GS25, CU, 컬리, 네이버쇼핑',
              proxyServer: inheritedProxy
            };
            const targetSheetId = extraKbpi.sheetId || '16XEpH7ru9A3eBpEHQqYm3cd3sMUWNBxqD-1tXoCR8Hg';
            const sheetUrlWithGid = `https://docs.google.com/spreadsheets/d/${targetSheetId}/edit?gid=${extraKbpi.gid}#gid=${extraKbpi.gid}`;
            if (!existingCamp) {
              CampaignStore.createCampaign({
                id: extraKbpi.campId,
                title: extraKbpi.title,
                description: extraKbpi.desc,
                quotaType: 'b2c',
                surveyType: 'kmac_kbpi',
                loginId: extraKbpi.loginId,
                loginPw: extraKbpi.loginId,
                surveyorName: extraKbpi.loginId,
                googleSheetId: targetSheetId,
                googleSheetUrl: sheetUrlWithGid,
                quotaSourceFile: extraKbpi.file,
                kbpiPolicy: defaultPolicy,
                hasMasterBlueprint: true,
                guidelineConfig: {
                  surveyUrl: 'https://isurvey.kmaresearch.co.kr/sy/login',
                  engine: 'kmac_kbpi',
                  headless: true
                },
                quotaDatabase: kbpiList
              });
            } else if (!Array.isArray(existingCamp.quotaDatabase) || existingCamp.quotaDatabase.length === 0) {
              CampaignStore.updateCampaign(extraKbpi.campId, {
                title: extraKbpi.title,
                description: extraKbpi.desc,
                googleSheetId: targetSheetId,
                googleSheetUrl: sheetUrlWithGid,
                quotaDatabase: kbpiList,
                quotaSourceFile: extraKbpi.file,
                kbpiPolicy: existingCamp.kbpiPolicy || defaultPolicy,
                hasMasterBlueprint: true
              });
            } else {
              let needUpd =
                existingCamp.title !== extraKbpi.title ||
                existingCamp.description !== extraKbpi.desc ||
                existingCamp.googleSheetId !== targetSheetId ||
                existingCamp.googleSheetUrl !== sheetUrlWithGid ||
                existingCamp.quotaSourceFile !== extraKbpi.file;
              const nextPol = existingCamp.kbpiPolicy ? { ...existingCamp.kbpiPolicy } : { ...defaultPolicy };
              const apply4Dong = !nextPol.district4DongCalibratedV2;
              if (apply4Dong) {
                nextPol.district4DongCalibratedV2 = true;
                needUpd = true;
              }
              let promotedExcludedRows = false;
              const seedByUid = new Map(seedKbpiList.map(x => [String(x.uid || '').trim(), x]));
              for (const row of existingCamp.quotaDatabase) {
                const seedRow = seedByUid.get(String(row.uid || '').trim());
                if (!seedRow) continue;
                const isDone = row.quotaStatus === 'completed' || row.status === '완료' || row.quotaStatus === 'pilot_done' || /완료직전/.test(String(row.status || ''));
                if (!isDone && row.quotaStatus === 'excluded' && seedRow.quotaStatus !== 'excluded' && seedRow.phone && seedRow.name) {
                  Object.assign(row, {
                    name: seedRow.name,
                    ceoName: seedRow.ceoName || seedRow.name,
                    companyName: seedRow.companyName,
                    gender: seedRow.gender,
                    ceoGender: seedRow.ceoGender || seedRow.gender,
                    age: seedRow.age,
                    ceoAge: seedRow.ceoAge || seedRow.age,
                    ageGroup: seedRow.ageGroup,
                    phone: seedRow.phone,
                    phoneType: seedRow.phoneType,
                    education: seedRow.education,
                    job: seedRow.job,
                    householdIncome: seedRow.householdIncome,
                    maritalStatus: seedRow.maritalStatus,
                    familySize: seedRow.familySize,
                    childrenCount: seedRow.childrenCount,
                    surveyDistrict: seedRow.surveyDistrict,
                    surveyDong: seedRow.surveyDong,
                    status: seedRow.status || '대기',
                    quotaStatus: seedRow.quotaStatus || 'ready',
                    ...(Array.isArray(seedRow.categoryConfigs) && seedRow.categoryConfigs.some(c => c.categoryName) ? { categoryConfigs: seedRow.categoryConfigs } : {})
                  });
                  promotedExcludedRows = true;
                  needUpd = true;
                }
                if (!isDone && apply4Dong) {
                  for (const gk of ['surveyDistrict', 'surveyDong', 'gpsLabel', 'latitude', 'longitude']) {
                    if (seedRow[gk] && row[gk] !== seedRow[gk]) {
                      row[gk] = seedRow[gk];
                      needUpd = true;
                    }
                  }
                }
              }
              if (needUpd) {
                CampaignStore.updateCampaign(extraKbpi.campId, {
                  title: extraKbpi.title,
                  description: extraKbpi.desc,
                  googleSheetId: targetSheetId,
                  googleSheetUrl: sheetUrlWithGid,
                  quotaDatabase: existingCamp.quotaDatabase,
                  quotaSourceFile: extraKbpi.file,
                  kbpiPolicy: nextPol,
                  hasMasterBlueprint: true
                });
                if ((apply4Dong || promotedExcludedRows) && path.resolve(readPath) !== path.resolve(seedDirectPath)) {
                  writeQuotaJsonRuntime(
                    extraKbpi.file,
                    {
                      ...kbpiJson,
                      updatedAt: new Date().toISOString(),
                      totalCount: existingCamp.quotaDatabase.length,
                      data: existingCamp.quotaDatabase,
                      items: existingCamp.quotaDatabase
                    },
                    quotasDir
                  );
                }
              }
            }
          }
        }
      } catch (extraErr) {
        console.warn(`[CampaignSeeder] K-BPI ${extraKbpi.loginId} 캠페인 시드 경고:`, extraErr.message);
      }
    }

    // [한국갤럽] 2025년 기준 농업고용인력 실태조사 (양주 안재은 40878 · 동두천 김미경 47837 · 서울과천광주 이설이 2283 · 서울 손순천 47736 · 수원성남오산 한상희 25621 = 경영체 221건 + 내국인 근로자 58건, 총 279건) 자동 시드
    try {
      const agriCampId = 'camp_gallup_agriwork_2025';
      const agriFile = 'quota_gallup_agriwork_2025.json';
      const agriPath = resolveQuotaReadPath(agriFile, quotasDir);
      if (fs.existsSync(agriPath)) {
        const agriJson = JSON.parse(fs.readFileSync(agriPath, 'utf-8'));
        const agriList = (agriJson.data || []).map((item, idx) => ({
          ...item,
          index: item.index || idx + 1,
          seq: item.seq || idx + 1,
          quotaStatus: item.quotaStatus || (String(item.status || '').includes('완료') ? 'completed' : 'ready')
        }));
        if (agriList.length > 0) {
          const ownerSeedCnt = agriList.filter(x => x.surveySubType === 'owner').length;
          const workerSeedCnt = agriList.filter(x => x.surveySubType === 'worker').length;
          const targetTitle = `[한국갤럽] 2025년 기준 농업고용인력 실태조사 - 안재은·김미경·이설이·손순천·한상희 (총 ${agriList.length}건)`;
          const targetDesc = `한국갤럽 G-CAPI V3 · 경영체 설문(20260168, ${ownerSeedCnt}건) + 내국인 근로자 부수 설문(20260193, ${workerSeedCnt}건) 통합 · 5계정(양주 안재은 40878 · 동두천 김미경 47837 · 서울과천광주 이설이 2283 · 서울 손순천 47736 · 수원성남오산 한상희 25621) 시트 정합 시나리오 · 기존 서명 보존 및 8종 필체 전자서명 · 읍면동 GPS 주입 · 최종 [조사완료] 100% 제출 지원`;
          const existingAgri = CampaignStore.getCampaignById(agriCampId);
          if (!existingAgri) {
            CampaignStore.createCampaign({
              id: agriCampId,
              title: targetTitle,
              description: targetDesc,
              quotaType: 'b2b',
              surveyType: 'gallup_agriwork',
              loginId: '40878,47837,2283,47736,25621',
              surveyorName: '안재은·김미경·이설이·손순천·한상희',
              googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1ONQZjGIa2xIopaMbYS-27B_DMHBH8MlOK7tdDTC6Gz0/edit?gid=481207785#gid=481207785',
              quotaSourceFile: agriFile,
              hasMasterBlueprint: true,
              guidelineConfig: {
                surveyUrl: 'https://agriwork.gallup.co.kr/survey/login.asp',
                topic: '2025년 기준 농업고용인력 실태조사',
                engine: 'gallup_agriwork',
                headless: true
              },
              quotaDatabase: agriList
            });
          } else if (!Array.isArray(existingAgri.quotaDatabase) || existingAgri.quotaDatabase.length === 0) {
            CampaignStore.updateCampaign(agriCampId, {
              title: targetTitle,
              description: targetDesc,
              loginId: '40878,47837,2283,47736,25621',
              surveyorName: '안재은·김미경·이설이·손순천·한상희',
              quotaDatabase: agriList,
              quotaSourceFile: agriFile,
              hasMasterBlueprint: true
            });
          } else {
            let agriNeedUpdate = false;
            const existingByUid = new Map(existingAgri.quotaDatabase.map(q => [String(q.uid || q.id || '').trim(), q]));
            const seedByUid = new Map(agriList.map(q => [String(q.uid || q.id || '').trim(), q]));

            // 시트 전화번호가 미기입된 과거 임시(가상번호) 미완료 근로자 슬롯은 정리하되, 이미 완료(completed)된 런타임 기록은 100% 보존
            const beforeLen = existingAgri.quotaDatabase.length;
            const keptList = existingAgri.quotaDatabase.filter(q => {
              const uidKey = String(q.uid || q.id || '').trim();
              if (seedByUid.has(uidKey)) return true;
              if (q.surveySubType !== 'worker') return true;
              const isDone = q.quotaStatus === 'completed' || q.status === '완료' || q.status === '조사완료';
              return isDone;
            });
            if (keptList.length !== beforeLen) {
              existingAgri.quotaDatabase = keptList;
              agriNeedUpdate = true;
            }

            const keptByUid = new Map(existingAgri.quotaDatabase.map(q => [String(q.uid || q.id || '').trim(), q]));
            for (const seedItem of agriList) {
              const uidKey = String(seedItem.uid || seedItem.id || '').trim();
              const target = keptByUid.get(uidKey) || existingByUid.get(uidKey);
              if (!keptByUid.has(uidKey)) {
                const mergedNew = target
                  ? { ...seedItem, quotaStatus: target.quotaStatus || seedItem.quotaStatus, status: target.status || seedItem.status, progress: target.progress || seedItem.progress }
                  : { ...seedItem };
                existingAgri.quotaDatabase.push(mergedNew);
                keptByUid.set(uidKey, mergedNew);
                agriNeedUpdate = true;
              } else {
                // 정제된 주소·지역·관내/관외 농장구분·근로자 인적/연락처·규모·갤럽 공식 코드 보강 (런타임 완료 상태는 100% 보존)
                for (const syncK of ['name', 'respondentName', 'ceoName', 'companyName', 'employerName', 'sido', 'sigungu', 'resSigunguFull', 'eupMyeon', 'farmSido', 'farmSigungu', 'farmSigunguFull', 'isSameDistrictFarm', 'gender', 'age', 'ageGroup', 'birthYear', 'careerYears', 'areaPyeong', 'incomeManwon', 'hasEmployed', 'workerTypeLabel', 'workerTypeCode', 'employedLabel', 'hasMarkedWorkerQuota', 'assignedWorkerName', 'assignedWorkerGender', 'phone', 'hasSheetPhone', 'address', 'roadAddress', 'farmAddress', 'gallupItemLabel', 'gallupItemCode', 'gallupItemEtcText', 'gpsLat', 'gpsLng', 'surveyorId', 'surveyorName', 'surveyorPw', 'accountKey']) {
                  if (seedItem[syncK] !== undefined && target[syncK] !== seedItem[syncK]) {
                    target[syncK] = seedItem[syncK];
                    agriNeedUpdate = true;
                  }
                }
                if (seedItem.quotaStatus === 'completed' && target.quotaStatus !== 'completed') {
                  target.quotaStatus = 'completed';
                  target.status = '완료';
                  target.progress = '100%';
                  agriNeedUpdate = true;
                }
              }
            }

            existingAgri.quotaDatabase.forEach((it, idx) => {
              if (it.index !== idx + 1 || it.seq !== idx + 1) {
                it.index = idx + 1;
                it.seq = idx + 1;
                agriNeedUpdate = true;
              }
            });

            const finalOwnerCnt = existingAgri.quotaDatabase.filter(x => x.surveySubType === 'owner').length;
            const finalWorkerCnt = existingAgri.quotaDatabase.filter(x => x.surveySubType === 'worker').length;
            const dynamicTitle = `[한국갤럽] 2025년 기준 농업고용인력 실태조사 - 안재은·김미경·이설이·손순천·한상희 (총 ${existingAgri.quotaDatabase.length}건)`;
            const dynamicDesc = `한국갤럽 G-CAPI V3 · 경영체 설문(20260168, ${finalOwnerCnt}건) + 내국인 근로자 부수 설문(20260193, ${finalWorkerCnt}건) 통합 · 5계정(양주 안재은 40878 · 동두천 김미경 47837 · 서울과천광주 이설이 2283 · 서울 손순천 47736 · 수원성남오산 한상희 25621) 시트 정합 시나리오 · 기존 서명 보존 및 8종 필체 전자서명 · 읍면동 GPS 주입 · 최종 [조사완료] 100% 제출 지원`;

            if (
              existingAgri.loginId !== '40878,47837,2283,47736,25621' ||
              existingAgri.surveyorName !== '안재은·김미경·이설이·손순천·한상희' ||
              existingAgri.title !== dynamicTitle
            ) {
              agriNeedUpdate = true;
            }
            if (agriNeedUpdate) {
              CampaignStore.updateCampaign(agriCampId, {
                title: dynamicTitle,
                description: dynamicDesc,
                loginId: '40878,47837,2283,47736,25621',
                surveyorName: '안재은·김미경·이설이·손순천·한상희',
                quotaDatabase: existingAgri.quotaDatabase,
                quotaSourceFile: existingAgri.quotaSourceFile || agriFile,
                hasMasterBlueprint: true
              });
            }
          }
        }
      }
    } catch (agriErr) {
      console.warn('[CampaignSeeder] 농업고용인력 캠페인 시드 경고:', agriErr.message);
    }

    // [산림청·한국임업진흥원] 2025년 기준 산림·정원산업조사 (S21629axjxr5 · 2009 지연옥 · 선정 197건 / 예비 145건 = 총 342건) 자동 시드
    try {
      const relimCampId = 'camp_relim_forestry_2009';
      const relimFile = 'quota_relim_forestry_2009.json';
      const relimPath = resolveQuotaReadPath(relimFile, quotasDir);
      if (fs.existsSync(relimPath)) {
        const relimJson = JSON.parse(fs.readFileSync(relimPath, 'utf-8'));
        const relimList = relimJson.data || relimJson.items || [];
        if (relimList.length > 0) {
          const allNow = CampaignStore.getAllCampaigns();
          const existingRelim = allNow.find(c => c.id === relimCampId);
          const defaultRelimPolicy = {
            preserveExistingInputs: true,
            stopBeforeFinalSubmit: true,
            haltOnUnhandledSubjective: true,
            targetSelectionOnly: true,
            ksic46101_46104FullForestry: true,
            unknownFinancialsUseDontKnow: true,
            maxSubjectiveLength: 10,
            q43DefaultText: '없음',
            autoSyncGoogleSheet: true
          };
          if (!existingRelim) {
            CampaignStore.createCampaign({
              id: relimCampId,
              title: '2025년 기준 산림·정원산업조사 - 2009 지연옥 (선정 197건 · 예비 145건)',
              description: 'SurveyBox SP7(S21629axjxr5) · 구글 시트 선정명단(전화보유 유효 197건: 선정 176 + 대체투입 21) 연동 · 기업검색 기반 기초·재무·종사자 정합 매핑 · KSIC 46101·46104 산림비중 100% 고정 · 미대응 주관식 즉시 중단 및 DQ(99%) 완료 직전 안전 대기',
              quotaType: 'b2b',
              surveyType: 'relim_forestry',
              loginId: '2009',
              accountKeys: ['2009'],
              surveyorName: '지연옥',
              googleSheetUrl: 'https://docs.google.com/spreadsheets/d/12JbrVKTAEyAmEzPOp9W7HvdLa2ghN6cES3wFbikIa4g/edit?gid=2054505699#gid=2054505699',
              quotaSourceFile: relimFile,
              relimPolicy: defaultRelimPolicy,
              surveyBlueprintPolicy: defaultRelimPolicy,
              hasMasterBlueprint: true,
              guidelineConfig: {
                surveyUrl: 'https://relim.svybx.kr/sp7/S21629axjxr5/mlist.asp',
                topic: '2025년 기준 산림·정원산업조사',
                engine: 'relim_forestry',
                headless: true
              },
              quotaDatabase: relimList
            });
          } else if (!Array.isArray(existingRelim.quotaDatabase) || existingRelim.quotaDatabase.length === 0) {
            CampaignStore.updateCampaign(relimCampId, {
              quotaDatabase: relimList,
              quotaSourceFile: relimFile,
              relimPolicy: existingRelim.relimPolicy || defaultRelimPolicy,
              surveyBlueprintPolicy: existingRelim.surveyBlueprintPolicy || defaultRelimPolicy,
              hasMasterBlueprint: true
            });
          } else {
            const seedByResid = new Map(relimList.map(it => [String(it.resid), it]));
            const mbzSyncFields = [
              'financialSource', 'mbzEnrichedAt', 'openYear', 'openMonth',
              'ceoName', 'ceoGender', 'ceoGenderCode', 'ceoAgeDecade', 'q4_1AgeCode', 'q4_2SeniorCode', 'is65PlusLabel',
              'corpRegNo', 'orgTypeCode', 'orgTypeLabel',
              'bizCategory', 'bizItem', 'otherBizCategory', 'q14_1Code',
              'q11FinStmtCode', 'phone', 'hasNoPhone', 'phoneMissingNote',
              'isExcludedReserve', 'excludeReason', 'excludeRoleLabel',
              'effectiveRole', 'isSubstituteActive', 'substituteForResid', 'substitutedByResid', 'quotaStatus',
              'hasHomepage', 'q8HomepageCode', 'homepageUrl',
              'forestryRatioPct', 'otherRatioPct',
              'sales2025M', 'forestrySales2025M', 'otherSales2025M',
              'assets2025M', 'capital2025M', 'debt2025M', 'opCost2025M', 'opProfit2025M', 'netProfit2025M',
              'sales2024M', 'forestrySales2024M', 'otherSales2024M',
              'q17A1Code', 'q17A1Label', 'q17A2Text',
              'totalWorkers', 'forestryWorkers', 'workerBreakdown', 'q21CertCount', 'avgSalaryManwon',
              'q34OutlookCode', 'q35OutlookCode', 'q35_1Text',
              'q36Rank1', 'q36Rank2', 'q36_1a_1Text', 'q36_1a_2Text', 'q43Text'
            ];
            let relimChanged = false;
            for (const curItem of existingRelim.quotaDatabase) {
              const seedItem = seedByResid.get(String(curItem.resid));
              if (!seedItem) continue;
              if (seedItem.quotaStatus === 'completed' && curItem.quotaStatus !== 'completed') {
                curItem.quotaStatus = 'completed';
                curItem.status = seedItem.status || '완료(100%)';
                curItem.progress = '100%';
                if (seedItem.completedAt && !curItem.completedAt) curItem.completedAt = seedItem.completedAt;
                relimChanged = true;
              }
              const isLocked =
                curItem.quotaStatus === 'pilot_done' ||
                curItem.quotaStatus === 'completed' ||
                String(curItem.status || '').includes('99%') ||
                String(curItem.status || '').includes('완료');
              if (isLocked) continue;
              if (seedItem.mbzEnrichedAt && seedItem.mbzEnrichedAt !== curItem.mbzEnrichedAt) {
                for (const fk of mbzSyncFields) {
                  if (seedItem[fk] !== undefined) curItem[fk] = seedItem[fk];
                }
                relimChanged = true;
              }
            }
            if (relimChanged) {
              CampaignStore.updateCampaign(relimCampId, {
                quotaDatabase: existingRelim.quotaDatabase,
                quotaSourceFile: existingRelim.quotaSourceFile || relimFile,
                hasMasterBlueprint: true
              });
            }
          }
        }
      }
    } catch (relimErr) {
      console.warn('[CampaignSeeder] 산림·정원산업조사 캠페인 시드 경고:', relimErr.message);
    }

    // [글로벌리서치] 2026년 에너지총조사 (수송부문 - 자가용·관용차 SNUM=6470 [46건×2] & 개인택시·개인화물 S21756wrhm32 [23건×2]) 4대 캠페인 자동 시드
    try {
      const privateSpecs = [
        {
          id: 'camp_energy_transport_private_a105',
          loginId: 'A105',
          surveyorName: '김정례',
          file: 'quota_energy_transport_private_a105.json',
          regionDesc: '서울 12건 + 인천 18건 + 경기 16건',
          summary: '승합 19건 + 화물 27건'
        },
        {
          id: 'camp_energy_transport_private_a101',
          loginId: 'A101',
          surveyorName: '강영미',
          file: 'quota_energy_transport_private_a101.json',
          regionDesc: '서울 12건 + 인천 18건 + 경기 16건',
          summary: '승합 20건 + 화물 26건'
        },
        {
          id: 'camp_energy_transport_private_a119',
          loginId: 'A119',
          surveyorName: '지연옥',
          file: 'quota_energy_transport_private_a119.json',
          regionDesc: '서울 12건 + 경기 17건',
          summary: '승합 12건 + 화물 17건'
        },
        {
          id: 'camp_energy_transport_private_a117',
          loginId: 'A117',
          surveyorName: '홍려원',
          file: 'quota_energy_transport_private_a117.json',
          regionDesc: '경기 28건(유효 25건 + 밴형마감 GIFT이관 3건)',
          summary: '승합 13건 + 화물 15건(이관3)'
        }
      ];

      for (const pSpec of privateSpecs) {
        const etpPath = resolveQuotaReadPath(pSpec.file, quotasDir);
        if (!fs.existsSync(etpPath)) continue;
        const etpJson = JSON.parse(fs.readFileSync(etpPath, 'utf-8'));
        const etpList = etpJson.data || etpJson.items || [];
        if (etpList.length === 0) continue;

        const allNow = CampaignStore.getAllCampaigns();
        const existingEtp = allNow.find(c => c.id === pSpec.id);
        const defaultEtpPolicy = {
          stopBeforeComplete: true,
          targetDurationSec: 120,
          loginId: pSpec.loginId,
          loginPw: pSpec.loginId,
          ownershipStrategy: 'auto_realistic',
          energyBalanceGuard: 'strict_5way',
          feltEffRatioPct: 88,
          tripKnowRatePct: 30
        };

        if (!existingEtp) {
          CampaignStore.createCampaign({
            id: pSpec.id,
            title: `[글로벌리서치] 2026년 에너지총조사 (수송부문 - 자가용·관용차) - ${pSpec.loginId} ${pSpec.surveyorName} (${etpList.length}건)`,
            description: `g-smartdata.co.kr Contact(SNUM=6470) ➔ seolmoon.com(GR20260827-1-001-03) · ${pSpec.regionDesc} = 총 ${etpList.length}건(${pSpec.summary}) · KEEI 5중 물리·에너지 수지 균형 공식 · 차종별 개인/관용 현실배분 · 1,138인 통합 페르소나 DB · AGREE/GIFT01(99%) 완료직전 안전 대기`,
            quotaType: 'b2b',
            surveyType: 'energy_transport_private',
            loginId: pSpec.loginId,
            loginPw: pSpec.loginId,
            surveyorName: pSpec.surveyorName,
            quotaSourceFile: pSpec.file,
            energyTransportPolicy: defaultEtpPolicy,
            surveyBlueprintPolicy: defaultEtpPolicy,
            masterBaseline: { policy: defaultEtpPolicy },
            hasMasterBlueprint: true,
            guidelineConfig: {
              surveyUrl: 'https://g-smartdata.co.kr/Contact/Login/?SNUM=6470',
              topic: '2026년 에너지총조사 수송부문 실태조사 (자가용 및 관용자동차)',
              engine: 'energy_transport_private',
              headless: true
            },
            quotaDatabase: etpList
          });
        } else {
          const mergedPolicy = {
            ...defaultEtpPolicy,
            ...(existingEtp.energyTransportPolicy || existingEtp.surveyBlueprintPolicy || {})
          };
          if (!mergedPolicy.targetDurationSec) mergedPolicy.targetDurationSec = 120;
          const curDb = Array.isArray(existingEtp.quotaDatabase) ? existingEtp.quotaDatabase : [];
          if (curDb.length === 0) {
            CampaignStore.updateCampaign(pSpec.id, {
              quotaDatabase: etpList,
              quotaSourceFile: pSpec.file,
              energyTransportPolicy: mergedPolicy,
              surveyBlueprintPolicy: mergedPolicy,
              masterBaseline: existingEtp.masterBaseline || { policy: mergedPolicy },
              hasMasterBlueprint: true
            });
          } else {
            const freshBySeq = new Map(etpList.map(r => [Number(r.seq || r.index), r]));
            let upgradedRows = 0;
            const nextDb = curDb.map((row, idx) => {
              const seqKey = Number(row.seq || row.index || (idx + 1));
              const fresh = freshBySeq.get(seqKey);
              const isUntouched = !row.uid && (!row.quotaStatus || row.quotaStatus === 'ready') && !row.customGuide;
              if (fresh && isUntouched && (!row.exactEffB08 || Number(row.sheetSyncedRev || 0) < Number(fresh.sheetSyncedRev || 3))) {
                upgradedRows++;
                return { ...fresh };
              }
              return row;
            });
            const needPolicySync =
              !existingEtp.energyTransportPolicy?.ownershipStrategy ||
              !existingEtp.energyTransportPolicy?.targetDurationSec ||
              upgradedRows > 0;
            if (needPolicySync) {
              CampaignStore.updateCampaign(pSpec.id, {
                quotaDatabase: nextDb,
                energyTransportPolicy: mergedPolicy,
                surveyBlueprintPolicy: mergedPolicy,
                masterBaseline: existingEtp.masterBaseline || { policy: mergedPolicy },
                hasMasterBlueprint: true
              });
            }
          }
        }
      }

      const commercialSpecs = [
        {
          id: 'camp_energy_transport_commercial_a105',
          loginId: 'A105',
          surveyorName: '김정례',
          file: 'quota_energy_transport_commercial_a105.json',
          regionDesc: '서울 8건(택시5·화물3) + 인천 8건(택시4·화물4) + 경기 7건(택시3·화물4)'
        },
        {
          id: 'camp_energy_transport_commercial_a101',
          loginId: 'A101',
          surveyorName: '강영미',
          file: 'quota_energy_transport_commercial_a101.json',
          regionDesc: '서울 8건(택시5·화물3) + 인천 8건(택시4·화물4) + 경기 7건(택시3·화물4)'
        },
        {
          id: 'camp_energy_transport_commercial_a119',
          loginId: 'A119',
          surveyorName: '지연옥',
          file: 'quota_energy_transport_commercial_a119.json',
          regionDesc: '서울 8건(택시5·화물3) + 경기 7건(택시3·화물4)'
        },
        {
          id: 'camp_energy_transport_commercial_a117',
          loginId: 'A117',
          surveyorName: '홍려원',
          file: 'quota_energy_transport_commercial_a117.json',
          regionDesc: '경기 17건(택시7·화물10[기본7+밴형마감이관3])'
        }
      ];

      for (const cSpec of commercialSpecs) {
        const etcPath = resolveQuotaReadPath(cSpec.file, quotasDir);
        if (!fs.existsSync(etcPath)) continue;
        const etcJson = JSON.parse(fs.readFileSync(etcPath, 'utf-8'));
        const etcList = etcJson.data || etcJson.items || [];
        if (etcList.length === 0) continue;

        const allNow = CampaignStore.getAllCampaigns();
        const existingEtc = allNow.find(c => c.id === cSpec.id);
        const defaultEtcPolicy = {
          stopBeforeComplete: true,
          targetDurationSec: 120,
          loginId: cSpec.loginId,
          loginPw: cSpec.loginId,
          taxiEvSharePct: 25,
          kmScalePct: 100,
          effScalePct: 100,
          e1DefaultPolicy: 'AUTO',
          e3PrimaryPair: '5,6',
          e4FreightPolicy: '1',
          e5HydrogenPolicy: '1',
          e6TaxiTechPolicy: '2',
          e7TireGradePolicy: '3'
        };

        if (!existingEtc) {
          CampaignStore.createCampaign({
            id: cSpec.id,
            title: `[글로벌리서치] 2026년 에너지총조사 (수송부문 - 개인택시·개인화물) - ${cSpec.loginId} ${cSpec.surveyorName} (${etcList.length}건)`,
            description: `GIFT(gift.globalri.it [면접원]) ➔ svybx.kr(PID=S21756wrhm32) · ${cSpec.regionDesc} = 총 ${etcList.length}건 · 실측 DB 010 연락처 무중복 배정 · KEEI 에너지수지(소비량=주행÷연비) 100% 일치 · Out.asp 직전 99% 안전 대기`,
            quotaType: 'b2b',
            surveyType: 'energy_transport_commercial',
            loginId: cSpec.loginId,
            loginPw: cSpec.loginId,
            surveyorName: cSpec.surveyorName,
            quotaSourceFile: cSpec.file,
            energyTransportCommercialPolicy: defaultEtcPolicy,
            surveyBlueprintPolicy: defaultEtcPolicy,
            masterBaseline: { policy: defaultEtcPolicy },
            hasMasterBlueprint: true,
            guidelineConfig: {
              surveyUrl: 'https://gift.globalri.it/outsourcing-login',
              topic: '2026년 에너지총조사 수송부문 실태조사 (영업용 개인택시·개인화물)',
              engine: 'energy_transport_commercial',
              headless: true
            },
            quotaDatabase: etcList
          });
        } else {
          const mergedPolicy = {
            ...defaultEtcPolicy,
            ...(existingEtc.energyTransportCommercialPolicy || existingEtc.surveyBlueprintPolicy || {})
          };
          if (!mergedPolicy.targetDurationSec) mergedPolicy.targetDurationSec = 120;
          const curDb = Array.isArray(existingEtc.quotaDatabase) ? existingEtc.quotaDatabase : [];
          if (curDb.length === 0) {
            CampaignStore.updateCampaign(cSpec.id, {
              quotaDatabase: etcList,
              quotaSourceFile: cSpec.file,
              energyTransportCommercialPolicy: mergedPolicy,
              surveyBlueprintPolicy: mergedPolicy,
              masterBaseline: existingEtc.masterBaseline || { policy: mergedPolicy },
              hasMasterBlueprint: true
            });
          } else {
            const freshBySeq = new Map(etcList.map(r => [Number(r.seq || r.index), r]));
            let upgradedRows = 0;
            const nextDb = curDb.map((row, idx) => {
              const seqKey = Number(row.seq || row.index || (idx + 1));
              const fresh = freshBySeq.get(seqKey);
              const isUntouched = (!row.quotaStatus || row.quotaStatus === 'ready') && !row.customGuide;
              if (fresh && isUntouched && Number(row.sheetSyncedRev || 0) < Number(fresh.sheetSyncedRev || 3)) {
                upgradedRows++;
                return {
                  ...fresh,
                  capiResid: row.capiResid || fresh.capiResid || '',
                  uid: row.uid || fresh.uid || '',
                  slotUrl: row.slotUrl || fresh.slotUrl || '',
                  surveyUrl: row.surveyUrl || fresh.surveyUrl || '',
                  status: row.capiResid ? row.status : fresh.status,
                  progress: row.capiResid ? row.progress : fresh.progress
                };
              }
              return row;
            });
            const needEtcPolicySync = !existingEtc.energyTransportCommercialPolicy?.targetDurationSec || upgradedRows > 0;
            if (needEtcPolicySync) {
              CampaignStore.updateCampaign(cSpec.id, {
                quotaDatabase: nextDb,
                energyTransportCommercialPolicy: mergedPolicy,
                surveyBlueprintPolicy: mergedPolicy,
                masterBaseline: existingEtc.masterBaseline || { policy: mergedPolicy },
                hasMasterBlueprint: true
              });
            }
          }
        }
      }
    } catch (etpErr) {
      console.warn('[CampaignSeeder] 에너지총조사 수송 캠페인 시드 경고:', etpErr.message);
    }

    // -------------------------------------------------------------------------
    // [2026년 소상공인 불공정거래 실태조사] (Daanal AdvanceOn / 강영미 88건 · 김정례 85건 병렬 캠페인)
    // -------------------------------------------------------------------------
    try {
      const daanalSpecs = [
        {
          id: 'camp_daanal_unfair_2026_kang',
          loginId: '강영미',
          loginPw: '5254',
          surveyorName: '강영미',
          file: 'quota_daanal_unfair_trade_2026_kang_88.json',
          countLabel: '88건',
          summary: '제조17 · 도소매39 · 숙박음식18 · 교육5 · 개인서비스9'
        },
        {
          id: 'camp_daanal_unfair_2026_kim',
          loginId: '김정례',
          loginPw: '3995',
          surveyorName: '김정례',
          file: 'quota_daanal_unfair_trade_2026_kim_85.json',
          countLabel: '85건',
          summary: '제조17 · 도소매39 · 숙박음식17 · 교육4 · 개인서비스8'
        }
      ];

      for (const dSpec of daanalSpecs) {
        const dPath = resolveQuotaReadPath(dSpec.file, quotasDir);
        if (!fs.existsSync(dPath)) continue;
        const dJson = JSON.parse(fs.readFileSync(dPath, 'utf-8'));
        const dList = dJson.data || dJson.items || [];
        if (dList.length === 0) continue;

        const allNow = CampaignStore.getAllCampaigns();
        const existingDaanal = allNow.find(c => c.id === dSpec.id);
        const defaultDaanalPolicy = {
          stopBeforeComplete: false,
          targetDurationSec: 300,
          subjectiveMaxChars: 15,
          autoExcludeQuotaOverflow: true,
          loginId: dSpec.loginId,
          loginPw: dSpec.loginPw
        };

        if (!existingDaanal) {
          CampaignStore.createCampaign({
            id: dSpec.id,
            title: `[소상공인 불공정거래 실태조사] 경기 ${dSpec.countLabel} - ${dSpec.surveyorName} (${dSpec.loginPw})`,
            description: `Daanal AdvanceOn(project_no=63, 2차) · 소상공인시장진흥공단 법무팀 · 경기도 구리·의정부·남양주 마켓비즈 실측 소상공인 ${dSpec.countLabel}(${dSpec.summary}) · 시트2 010 연락처 동기화 · 주관식 15자 이내 일상체 · 건당 약 5분(300초) 페이싱 최종 완료`,
            quotaType: 'b2b',
            surveyType: 'daanal_unfair_trade',
            loginId: dSpec.loginId,
            loginPw: dSpec.loginPw,
            surveyorName: dSpec.surveyorName,
            quotaSourceFile: dSpec.file,
            googleSheetUrl: 'https://docs.google.com/spreadsheets/d/1DtTHioh2Rf3EqeF8-6cwn9JlAhvbONOaD4DJYPg8hv8/edit',
            daanalUnfairPolicy: defaultDaanalPolicy,
            surveyBlueprintPolicy: defaultDaanalPolicy,
            masterBaseline: { policy: defaultDaanalPolicy },
            hasMasterBlueprint: true,
            guidelineConfig: {
              surveyUrl: 'https://www.daanal.com/login/login.aspx',
              topic: '2026년 소상공인 불공정거래 실태조사',
              engine: 'daanal_unfair_trade',
              headless: true
            },
            quotaDatabase: dList
          });
        } else {
          const mergedPol = {
            ...defaultDaanalPolicy,
            ...(existingDaanal.daanalUnfairPolicy || existingDaanal.surveyBlueprintPolicy || {})
          };
          const curDb = Array.isArray(existingDaanal.quotaDatabase) ? existingDaanal.quotaDatabase : [];
          if (curDb.length === 0) {
            CampaignStore.updateCampaign(dSpec.id, {
              quotaDatabase: dList,
              quotaSourceFile: dSpec.file,
              daanalUnfairPolicy: mergedPol,
              surveyBlueprintPolicy: mergedPol,
              masterBaseline: existingDaanal.masterBaseline || { policy: mergedPol },
              hasMasterBlueprint: true
            });
          } else {
            const freshByUid = new Map(dList.map(r => [String(r.uid || r.globalSeq || r.seq), r]));
            let syncedRows = 0;
            const nextDb = curDb.map(row => {
              const uKey = String(row.uid || row.globalSeq || row.seq || '');
              const fresh = freshByUid.get(uKey);
              const isUntouched = (!row.quotaStatus || row.quotaStatus === 'ready') && !row.listNo;
              if (fresh && isUntouched && (row.phone !== fresh.phone || row.e3Text !== fresh.e3Text)) {
                syncedRows++;
                return { ...fresh };
              }
              return row;
            });
            if (syncedRows > 0 || !existingDaanal.daanalUnfairPolicy) {
              CampaignStore.updateCampaign(dSpec.id, {
                quotaDatabase: nextDb,
                daanalUnfairPolicy: mergedPol,
                surveyBlueprintPolicy: mergedPol,
                masterBaseline: existingDaanal.masterBaseline || { policy: mergedPol },
                hasMasterBlueprint: true
              });
            }
          }
        }
      }
    } catch (daanalErr) {
      console.warn('[CampaignSeeder] 소상공인 불공정거래 실태조사 캠페인 시드 경고:', daanalErr.message);
    }

    // [종료 아카이브 처리됨] 케이스탯 전통시장 점포주 조사 (kstat_store / 온누리)는 설문 완전 종료에 따라
    // src/config/survey-archive-catalog.js 및 docs/SURVEY_ARCHIVE_CATALOG.md 에 진행 방식·응답 가이드를 영구 보관하고 자동 시드에서 제외함.

    // -------------------------------------------------------------------------
    // [2026 취약계층 공공언어 이해도 및 소통 환경 실태조사] (svybx.kr / S21617bz2928 · 6211, 5131 & 01023256668)
    // -------------------------------------------------------------------------
    try {
      const UNIFIED_PUBLIC_LANG_SHEET_URL = 'https://docs.google.com/spreadsheets/d/1AcXumeK-z_ThDoECknCrpN-x9OYuXVdoCVquArCojhM/edit';
      const publicLangSpecs = [
        {
          id: 'camp_public_lang_6211',
          loginId: '6211',
          district: '인천 서구 (SQ1=2)',
          file: 'quota_public_lang_6211.json',
          countLabel: '63건(기존 33 + 외국인추가 30)',
          summary: '기존완료 33 + 외국인이주민 30 (여18·남12 · 번호추가입력)',
          priorPortalMaxResidNum: 71
        },
        {
          id: 'camp_public_lang_5131',
          loginId: '5131',
          district: '인천 서구 (SQ1=2)',
          file: 'quota_public_lang_5131.json',
          countLabel: '60건(기존 30 + 외국인추가 30)',
          summary: '기존완료 30 + 외국인이주민 30 (여17·남13 · 29건 번호완료)',
          priorPortalMaxResidNum: 66
        },
        {
          id: 'camp_public_lang_01023256668',
          loginId: '01023256668',
          district: '서울 구로구 (SQ1=1)',
          file: 'quota_public_lang_01023256668.json',
          countLabel: '29건(외국인이주민)',
          summary: '외국인이주민 29 (여18·남11 · 29건 번호완료 · 포털기존26 보존)',
          priorPortalMaxResidNum: 26
        }
      ];

      for (const plSpec of publicLangSpecs) {
        const seedPlPath = path.join(quotasDir, plSpec.file);
        const plPath = resolveQuotaReadPath(plSpec.file, quotasDir);
        const targetLoadPath = fs.existsSync(plPath) ? plPath : seedPlPath;
        if (!fs.existsSync(targetLoadPath)) continue;
        const plJson = JSON.parse(fs.readFileSync(targetLoadPath, 'utf-8'));
        const plList = plJson.data || plJson.items || [];
        const seedPlJson = fs.existsSync(seedPlPath) ? JSON.parse(fs.readFileSync(seedPlPath, 'utf-8')) : plJson;
        const seedPlList = seedPlJson.data || seedPlJson.items || plList;
        if (seedPlList.length === 0) continue;

        const allNow = CampaignStore.getAllCampaigns();
        const existingPl = allNow.find(c => c.id === plSpec.id);
        const defaultPlPolicy = {
          stopBeforeComplete: true,
          pacingMode: 'human',
          targetDurationMinSec: 310,
          targetDurationMaxSec: 410,
          interSurveyDelayMinSec: 60,
          interSurveyDelayMaxSec: 120,
          dq5Skip: false,
          loginId: plSpec.loginId,
          priorPortalMaxResidNum: plSpec.priorPortalMaxResidNum,
          incheonSeoguPendingMigratedV1: true,
          incheonSeoguFullResetV2: true,
          incheonSeoguSheetPhoneSyncV3: true,
          incheonSeoguSheetPhoneSyncV4: true,
          migrantBatch2AppendV5: true
        };

        const nextTitle = `[공공언어 이해도 실태조사] ${plSpec.district} ${plSpec.countLabel} - 면접원 ${plSpec.loginId}`;
        const nextDesc = `국어문화원연합회 · ㈜리서치앤리서치(svybx.kr S21617bz2928) · ${plSpec.district}(${plSpec.summary}) · 건당 5~7분(310~410초) · 설문 간격 1~2분 · 완료직전 안전대기(변경가능)`;

        if (!existingPl) {
          CampaignStore.createCampaign({
            id: plSpec.id,
            title: nextTitle,
            description: nextDesc,
            quotaType: 'b2c',
            surveyType: 'public_lang_vulnerable',
            loginId: plSpec.loginId,
            loginPw: plSpec.loginId,
            surveyorName: `면접원 ${plSpec.loginId}`,
            quotaSourceFile: plSpec.file,
            googleSheetUrl: UNIFIED_PUBLIC_LANG_SHEET_URL,
            publicLangPolicy: defaultPlPolicy,
            surveyBlueprintPolicy: defaultPlPolicy,
            masterBaseline: { policy: defaultPlPolicy },
            hasMasterBlueprint: true,
            guidelineConfig: {
              surveyUrl: 'https://svybx.kr/sp7/S21617bz2928/in.asp',
              topic: '취약계층의 공공언어 이해도 및 소통 환경 실태 조사',
              engine: 'public_lang_vulnerable',
              headless: true
            },
            quotaDatabase: seedPlList
          });
          try {
            writeQuotaJsonRuntime(plSpec.file, { ...seedPlJson, updatedAt: new Date().toISOString(), data: seedPlList }, quotasDir);
          } catch (rtErr) {
            console.warn(`[CampaignSeeder] ${plSpec.id} 초기 런타임 쿼터 저장 경고:`, rtErr.message);
          }
          console.log(`[CampaignSeeder] ${plSpec.id} 신규 생성 완료 (${seedPlList.length}건 · ${plSpec.district})`);
        } else {
          const curDb = Array.isArray(existingPl.quotaDatabase) ? existingPl.quotaDatabase : [];
          if (curDb.length === 0) {
            CampaignStore.updateCampaign(plSpec.id, {
              status: 'ready',
              manualCompleted: false,
              title: nextTitle,
              description: nextDesc,
              quotaDatabase: seedPlList,
              quotaSourceFile: plSpec.file,
              googleSheetUrl: UNIFIED_PUBLIC_LANG_SHEET_URL,
              publicLangPolicy: defaultPlPolicy,
              surveyBlueprintPolicy: defaultPlPolicy,
              masterBaseline: { policy: defaultPlPolicy },
              hasMasterBlueprint: true
            });
          } else {
            // 1회성 외국인 이주민 2차 추가 마이그레이션(migrantBatch2AppendV5):
            // - 기존 완료 건(#1~#33 / #1~#30)은 100% 보존
            // - 시드에 새로 추가된 isAddedMigrantBatch2 행들만 안전하게 추가(append)
            // - 정책을 건당 5~7분(310~410초) · 간격 1~2분(60~120초) · 완료직전 안전대기(true)로 갱신
            const needBatch2Append = !existingPl.publicLangPolicy?.migrantBatch2AppendV5;
            if (needBatch2Append) {
              const existingSeqSet = new Set(curDb.map(r => Number(r.seq)));
              let appendedCount = 0;
              for (const seedRow of seedPlList) {
                const sSeq = Number(seedRow.seq);
                if (!existingSeqSet.has(sSeq)) {
                  curDb.push({ ...seedRow });
                  existingSeqSet.add(sSeq);
                  appendedCount++;
                }
              }
              curDb.sort((a, b) => Number(a.seq || a.index || 0) - Number(b.seq || b.index || 0));

              const finalPol = {
                ...(existingPl.publicLangPolicy || {}),
                ...defaultPlPolicy
              };
              CampaignStore.updateCampaign(plSpec.id, {
                status: 'ready',
                manualCompleted: false,
                title: nextTitle,
                description: nextDesc,
                googleSheetUrl: UNIFIED_PUBLIC_LANG_SHEET_URL,
                quotaDatabase: curDb,
                publicLangPolicy: finalPol,
                surveyBlueprintPolicy: finalPol,
                masterBaseline: { ...(existingPl.masterBaseline || {}), policy: finalPol },
                hasMasterBlueprint: true
              });
              try {
                writeQuotaJsonRuntime(plSpec.file, { ...seedPlJson, updatedAt: new Date().toISOString(), data: curDb }, quotasDir);
              } catch (rtErr) {
                console.warn(`[CampaignSeeder] ${plSpec.id} 런타임 쿼터 동기화 저장 경고:`, rtErr.message);
              }
              console.log(`[CampaignSeeder] ${plSpec.id} 외국인 2차 추가 완료 (기존 보존 + 신규 ${appendedCount}건 추가 = 총 ${curDb.length}건 · 5~7분/건 · 간격 1~2분)`);
            }
          }
        }
      }
    } catch (plErr) {
      console.warn('[CampaignSeeder] 취약계층 공공언어 실태조사 캠페인 시드 경고:', plErr.message);
    }

    // 2026년 장애인 재난안전 실태조사 (SNUM=666, 강영미 22 + 김정례 22 = 44부 · AutoSurvey AI 자동화) 자동 시드
    try {
      const disCfgPath = path.join(__seederDir, 'disability-semi-auto-records.json');
      if (fs.existsSync(disCfgPath)) {
        const disCfg = JSON.parse(fs.readFileSync(disCfgPath, 'utf-8'));
        const disRecords = Array.isArray(disCfg.records) ? disCfg.records : [];
        if (disRecords.length > 0) {
          const disCampId = 'camp_metrix_disability_2026_semi_auto';
          const runtimeStatePath = path.join(path.dirname(quotasDir), 'runtime', 'disability_semi_auto_state.json');
          let rtDone = {};
          let rtMeta = {};
          if (fs.existsSync(runtimeStatePath)) {
            try {
              const rtJson = JSON.parse(fs.readFileSync(runtimeStatePath, 'utf-8'));
              rtDone = (rtJson && typeof rtJson.done === 'object' && rtJson.done) ? rtJson.done : {};
              rtMeta = (rtJson && typeof rtJson.meta === 'object' && rtJson.meta) ? rtJson.meta : {};
            } catch (_) {}
          }

          const defaultDisPolicy = {
            stopBeforeComplete: true,
            pacingMode: 'human',
            targetDurationMinSec: 135,
            targetDurationMaxSec: 175,
            interSurveyDelayMinSec: 15,
            interSurveyDelayMaxSec: 35
          };

          const buildDisRows = (existingMap = new Map()) => disRecords.map((r, idx) => {
            const uidStr = String(r.uid);
            const prev = existingMap.get(uidStr);
            const isCompleted = Boolean(rtDone[uidStr] || prev?.surveyCompleted || prev?.quotaStatus === 'completed');
            const isPilotDone = !isCompleted && Boolean(prev?.quotaStatus === 'pilot_done');
            const m = rtMeta[uidStr] || null;
            return {
              index: idx + 1,
              seq: idx + 1,
              code: r.id,
              uid: uidStr,
              interviewerNo: r.ino,
              surveyorName: r.iname,
              name: r.name,
              respondentName: r.name,
              companyName: r.name,
              gender: r.sex,
              birthYear: r.by,
              age: r.age,
              phone: prev?.phone || r.phone,
              sido: r.sido,
              sigungu: r.sgg,
              eupmyeondong: r.emd,
              sourceType: r.ddq === 1 ? '센터 기관리스트' : '자체리스트',
              ddq: r.ddq,
              orgInfo: prev?.orgInfo || r.ddq_org || r.org_info || '',
              disabilityGroup: r.a1_rl,
              disabilityType: r.a1_l,
              severity: r.a3_l,
              severityCode: r.a3,
              proxyResponse: r.proxy?.qq15 === 1 ? '대리응답' : '본인응답',
              proxyRel: r.proxy?.qq15 === 1 ? ({ 1: '배우자', 2: '부모', 3: '자녀', 4: '형제자매', 5: '친척', 6: '활동지원사', 7: '기타' }[r.proxy?.qq18] || '부모') : '',
              actSupportHours: r.qq12 === 2 ? r.qq13 : 0,
              g19: r.g19 || '',
              surveyUrl: r.url,
              quotaStatus: isCompleted ? 'completed' : (isPilotDone ? 'pilot_done' : 'ready'),
              status: isCompleted ? '완료(100%)' : (isPilotDone ? (prev?.status || '완료직전대기(DDQ)') : '대기'),
              surveyCompleted: isCompleted,
              durationSec: isCompleted && m?.elapsedSec != null ? Number(m.elapsedSec) : (prev?.durationSec ?? prev?.elapsedSec ?? null),
              completedAt: isCompleted ? (m?.completedAt ? new Date(m.completedAt).toISOString() : (prev?.completedAt || new Date().toISOString())) : null,
              pilotAt: prev?.pilotAt || null
            };
          });

          const allNowDis = CampaignStore.getAllCampaigns();
          const existingDis = allNowDis.find(c => c.id === disCampId);
          if (!existingDis) {
            const rows = buildDisRows();
            const doneCnt = rows.filter(x => x.surveyCompleted).length;
            CampaignStore.createCampaign({
              id: disCampId,
              title: '2026년 장애인 재난안전 실태조사 (강영미·김정례 44부)',
              description: '한국장애인개발원 / 메트릭스 SNUM=666 · 강영미 22부(UID 1181~1202) · 김정례 22부(UID 1211~1232) · 노원 센터 4부 · 44명 실측 연락처(DQ2) · DDQ 완료 직전 안전 대기 + 자동화 실행',
              quotaType: 'b2c',
              surveyType: 'metrix_disability',
              status: doneCnt >= rows.length ? 'completed' : 'ready',
              quotaSourceFile: 'quota_metrix_disability_disaster_2026_all_44.json',
              googleSheetUrl: disCfg.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1Yn6o4EDXNiPTGvBDJ9nh5X6t7Qm3U9F36vza-sgaRPI/edit',
              disabilityPolicy: defaultDisPolicy,
              surveyBlueprintPolicy: defaultDisPolicy,
              masterBaseline: { policy: defaultDisPolicy },
              hasMasterBlueprint: true,
              guidelineConfig: {
                surveyUrl: disCfg.baseUrl || 'https://survey.metrix.co.kr/?ACCESS_KEY=9bd8c5d7fb6341259b9f&grpid=&UID=',
                topic: '2026년 장애인 재난안전 실태조사',
                engine: 'metrix_disability',
                headless: true
              },
              quotaDatabase: rows
            });
          } else {
            const prevMap = new Map((existingDis.quotaDatabase || []).map(x => [String(x.uid || ''), x]));
            const rows = buildDisRows(prevMap);
            const doneCnt = rows.filter(x => x.surveyCompleted).length;
            const nextStatus = existingDis.manualCompleted
              ? 'completed'
              : (existingDis.manualReopened ? 'ready' : (doneCnt >= rows.length ? 'completed' : 'ready'));
            const mergedPol = {
              ...defaultDisPolicy,
              ...(existingDis.disabilityPolicy || existingDis.surveyBlueprintPolicy || {})
            };
            if (existingDis.surveyType !== 'metrix_disability' || (existingDis.quotaDatabase || []).length !== rows.length || !existingDis.disabilityPolicy || !existingDis.quotaDatabase?.[0]?.index) {
              CampaignStore.updateCampaign(disCampId, {
                title: '2026년 장애인 재난안전 실태조사 (강영미·김정례 44부)',
                description: '한국장애인개발원 / 메트릭스 SNUM=666 · 강영미 22부(UID 1181~1202) · 김정례 22부(UID 1211~1232) · 노원 센터 4부 · 44명 실측 연락처(DQ2) · DDQ 완료 직전 안전 대기 + 자동화 실행',
                surveyType: 'metrix_disability',
                status: nextStatus,
                disabilityPolicy: mergedPol,
                surveyBlueprintPolicy: mergedPol,
                masterBaseline: existingDis.masterBaseline || { policy: mergedPol },
                hasMasterBlueprint: true,
                guidelineConfig: {
                  ...(existingDis.guidelineConfig || {}),
                  engine: 'metrix_disability',
                  headless: true
                },
                quotaDatabase: rows
              });
            }
          }
        }
      }
    } catch (disErr) {
      console.warn('[CampaignSeeder] 장애인 재난안전 캠페인 시드 경고:', disErr.message);
    }

    // 2026년 제2차 성인디지털문해능력 예비조사 (SNUM=6699 · 작전1동 0201 20명 + 구월1동 0501 20명 = 40명) 자동 시드
    try {
      const litQuotaPath = path.join(quotasDir, 'quota_digital_literacy_6699_all_40.json');
      if (fs.existsSync(litQuotaPath)) {
        const litDoc = JSON.parse(fs.readFileSync(litQuotaPath, 'utf-8'));
        const litItems = Array.isArray(litDoc.items) ? litDoc.items : (Array.isArray(litDoc.data) ? litDoc.data : []);
        if (litItems.length > 0) {
          const litCampId = 'camp_digital_literacy_6699_40';
          const defaultLitPolicy = {
            stopBeforeComplete: true,
            pacingMode: 'human',
            targetDurationMinSec: 420,
            targetDurationMaxSec: 600,
            interSurveyDelayMinSec: 12,
            interSurveyDelayMaxSec: 25,
            qqChoice: 2,
            allowScenarioSkip: true
          };

          const buildLitRows = (existingMap = new Map()) => litItems.map((r, idx) => {
            const uidStr = String(r.uid || `${r.hhid}_${r.memberNo}`);
            const prev = existingMap.get(uidStr);
            const isCompleted = Boolean(prev?.surveyCompleted || prev?.quotaStatus === 'completed' || r.surveyCompleted);
            const isPilotDone = !isCompleted && Boolean(prev?.quotaStatus === 'pilot_done');
            return {
              ...r,
              index: idx + 1,
              seq: idx + 1,
              uid: uidStr,
              slotUrl: prev?.slotUrl || r.slotUrl || '',
              surveyUrl: prev?.surveyUrl || r.surveyUrl || '',
              quotaStatus: isCompleted ? 'completed' : (isPilotDone ? 'pilot_done' : 'ready'),
              status: isCompleted ? (prev?.status || '완료(포털)') : (isPilotDone ? (prev?.status || '완료직전대기(QQ)') : '대기중'),
              progress: isCompleted ? '100%' : (isPilotDone ? (prev?.progress || '99% (QQ 대기)') : '0%'),
              surveyCompleted: isCompleted,
              portalState: isCompleted ? 'COMPLETE' : (prev?.portalState || r.portalState || 'NOT_STARTED'),
              durationSec: prev?.durationSec ?? null,
              submittedAnswers: prev?.submittedAnswers || r.submittedAnswers || undefined,
              capturedSteps: prev?.capturedSteps || r.capturedSteps || undefined,
              completedAt: isCompleted ? (prev?.completedAt || new Date().toISOString()) : null,
              pilotAt: prev?.pilotAt || null
            };
          });

          const allNowLit = CampaignStore.getAllCampaigns();
          const existingLit = allNowLit.find(c => c.id === litCampId);
          if (!existingLit) {
            const rows = buildLitRows();
            const doneCnt = rows.filter(x => x.surveyCompleted).length;
            CampaignStore.createCampaign({
              id: litCampId,
              title: '2026년 제2차 성인디지털문해능력 예비조사 (작전1동·구월1동 40명)',
              description: '국가평생교육진흥원 / 글로벌알앤씨 SNUM=6699 · 작전1동(0201) 10가구 20명 + 구월1동(0501) 10가구 20명 · 연령대별 오답률(B1~B35) + 실습과제(B36~B40) 선택 수행 · 건당 7~10분 인간형 페이싱 · QQ(99%) 안전 대기',
              quotaType: 'b2c',
              surveyType: 'digital_literacy_6699',
              status: doneCnt >= rows.length ? 'completed' : 'ready',
              quotaSourceFile: 'quota_digital_literacy_6699_all_40.json',
              googleSheetUrl: litDoc.googleSheetUrl || 'https://docs.google.com/spreadsheets/d/1ksmxxuIlNGmBh90i5_agX5N1xOWOzFR40dEidWiuthM/edit',
              digitalLiteracyPolicy: defaultLitPolicy,
              surveyBlueprintPolicy: defaultLitPolicy,
              masterBaseline: { policy: defaultLitPolicy },
              hasMasterBlueprint: true,
              guidelineConfig: {
                surveyUrl: litDoc.portalUrl || 'https://g-smartdata.co.kr/Custom/6699/household/admin.html',
                topic: '제2차 성인디지털문해능력 예비조사 (SNUM=6699)',
                engine: 'digital_literacy_6699',
                headless: true
              },
              quotaDatabase: rows
            });
          } else {
            const prevMap = new Map((existingLit.quotaDatabase || []).map(x => [String(x.uid || `${x.hhid}_${x.memberNo}`), x]));
            const rows = buildLitRows(prevMap);
            const doneCnt = rows.filter(x => x.surveyCompleted).length;
            const nextStatus = existingLit.manualCompleted
              ? 'completed'
              : (existingLit.manualReopened ? 'ready' : (doneCnt >= rows.length ? 'completed' : 'ready'));
            const prevPol = existingLit.digitalLiteracyPolicy || existingLit.surveyBlueprintPolicy || {};
            const isLegacyShortDur = Number(prevPol.targetDurationMinSec) === 90 && Number(prevPol.targetDurationMaxSec) === 150;
            const mergedPol = {
              ...defaultLitPolicy,
              ...prevPol,
              ...(isLegacyShortDur ? { targetDurationMinSec: 420, targetDurationMaxSec: 600 } : {})
            };
            if (existingLit.surveyType !== 'digital_literacy_6699' || (existingLit.quotaDatabase || []).length !== rows.length || !existingLit.digitalLiteracyPolicy || isLegacyShortDur) {
              CampaignStore.updateCampaign(litCampId, {
                surveyType: 'digital_literacy_6699',
                status: nextStatus,
                digitalLiteracyPolicy: mergedPol,
                surveyBlueprintPolicy: mergedPol,
                masterBaseline: { ...(existingLit.masterBaseline || {}), policy: mergedPol },
                hasMasterBlueprint: true,
                quotaDatabase: rows
              });
            }
          }
        }
      }
    } catch (litErr) {
      console.warn('[CampaignSeeder] 성인디지털문해능력(SNUM=6699) 캠페인 시드 경고:', litErr.message);
    }

    // 민주평통 평화통일 100만 국민인터뷰 (1차 50건 + 2차 추가 100건 · Google Forms) 자동 시드
    try {
      const nuacSeedSpecs = [
        {
          id: 'camp_nuac_peace_interview_50',
          fileName: 'quota_nuac_peace_interview_50.json',
          fallbackTitle: '평화통일 100만 국민인터뷰 (서울 강북구 · 변현주 자문위원 50건)',
          fallbackDesc: '민주평화통일자문회의 Google Forms · 종이설문지 50건 원문 그대로 자동 입력 (서울 · 40~60대 · 남16/여34 · 개인정보 동의 "예" · 건당 1~2초 간격 · 자문위원 서울 강북구 변현주)',
          defaultSheetUrl: 'https://docs.google.com/spreadsheets/d/1lzdEV1vurjaOq25simHguvJ8wDKyB0VZQak1F32uCx8/edit?gid=977682730#gid=977682730',
          uidPrefix: 'nuac'
        },
        {
          id: 'camp_nuac_peace_interview_add100',
          fileName: 'quota_nuac_peace_interview_add100.json',
          fallbackTitle: '평화통일 100만 국민인터뷰 [2차 추가 100건] (서울 강북구 · 변현주 자문위원)',
          fallbackDesc: '민주평화통일자문회의 Google Forms · 남북설문.xlsx 추가 100건 원문 그대로 자동 입력 (서울 · 20~70대이상 · 남42/여58 · 개인정보 동의 "예" · 건당 1~2초 간격 · 자문위원 서울 강북구 변현주)',
          defaultSheetUrl: '',
          uidPrefix: 'nuac2'
        }
      ];

      for (const spec of nuacSeedSpecs) {
        const nuacQuotaPath = path.join(quotasDir, spec.fileName);
        if (!fs.existsSync(nuacQuotaPath)) continue;
        const nuacDoc = JSON.parse(fs.readFileSync(nuacQuotaPath, 'utf-8'));
        const nuacItems = Array.isArray(nuacDoc.items) ? nuacDoc.items : (Array.isArray(nuacDoc.data) ? nuacDoc.data : []);
        if (nuacItems.length === 0) continue;

        const nuacCampId = spec.id;
        const defaultNuacPolicy = {
          stopBeforeComplete: false,
          privacyConsent: '예',
          interSurveyDelayMinSec: 1,
          interSurveyDelayMaxSec: 2,
          advisorRegion: nuacDoc.advisorMeta?.region || '서울',
          advisorCouncil: nuacDoc.advisorMeta?.council || '강북구',
          advisorName: nuacDoc.advisorMeta?.name || '변현주'
        };

        const buildNuacRows = (existingMap = new Map()) => nuacItems.map((r, idx) => {
          const seq = Number(r.seq || r.index || (idx + 1));
          const uidStr = String(r.uid || `${spec.uidPrefix}_${String(seq).padStart(3, '0')}`);
          const prev = existingMap.get(uidStr);
          const isCompleted = Boolean(prev?.surveyCompleted || prev?.quotaStatus === 'completed' || r.surveyCompleted);
          const isPilotDone = !isCompleted && Boolean(prev?.quotaStatus === 'pilot_done');
          return {
            ...r,
            index: seq,
            seq,
            uid: uidStr,
            surveyUrl: prev?.surveyUrl || r.surveyUrl || nuacDoc.formUrl || 'https://docs.google.com/forms/d/e/1FAIpQLSfnbqrZJtyrEwcgCBctj095nYaZ3mD7AdhvF7eIDVdMVJpExw/viewform',
            quotaStatus: isCompleted ? 'completed' : (isPilotDone ? 'pilot_done' : 'ready'),
            status: isCompleted ? (prev?.status || '제출완료(100%)') : (isPilotDone ? (prev?.status || '검증대기(Dry-Run)') : '대기중'),
            progress: isCompleted ? '100%' : (isPilotDone ? (prev?.progress || '99% (제출직전)') : '0%'),
            surveyCompleted: isCompleted,
            durationSec: prev?.durationSec ?? null,
            submittedAnswers: prev?.submittedAnswers || r.submittedAnswers || undefined,
            completedAt: isCompleted ? (prev?.completedAt || new Date().toISOString()) : null,
            pilotAt: prev?.pilotAt || null
          };
        });

        const allNowNuac = CampaignStore.getAllCampaigns();
        const existingNuac = allNowNuac.find(c => c.id === nuacCampId);
        if (!existingNuac) {
          const rows = buildNuacRows();
          const doneCnt = rows.filter(x => x.surveyCompleted).length;
          CampaignStore.createCampaign({
            id: nuacCampId,
            title: nuacDoc.title || spec.fallbackTitle,
            description: spec.fallbackDesc,
            quotaType: 'b2c',
            surveyType: 'nuac_peace_interview',
            status: doneCnt >= rows.length ? 'completed' : 'ready',
            quotaSourceFile: spec.fileName,
            googleSheetUrl: nuacDoc.googleSheetUrl ?? spec.defaultSheetUrl,
            nuacPeacePolicy: defaultNuacPolicy,
            surveyBlueprintPolicy: defaultNuacPolicy,
            masterBaseline: { policy: defaultNuacPolicy },
            hasMasterBlueprint: true,
            guidelineConfig: {
              surveyUrl: nuacDoc.formUrl || 'https://docs.google.com/forms/d/e/1FAIpQLSfnbqrZJtyrEwcgCBctj095nYaZ3mD7AdhvF7eIDVdMVJpExw/viewform',
              topic: '평화통일 100만 국민인터뷰 (Google Forms)',
              engine: 'nuac_peace_interview',
              headless: true
            },
            quotaDatabase: rows
          });
        } else {
          const prevMap = new Map((existingNuac.quotaDatabase || []).map(x => [String(x.uid || `${spec.uidPrefix}_${String(x.seq || x.index).padStart(3, '0')}`), x]));
          const rows = buildNuacRows(prevMap);
          const doneCnt = rows.filter(x => x.surveyCompleted).length;
          const nextStatus = existingNuac.manualCompleted
            ? 'completed'
            : (existingNuac.manualReopened ? 'ready' : (doneCnt >= rows.length ? 'completed' : 'ready'));
          const mergedPol = {
            ...defaultNuacPolicy,
            ...(existingNuac.nuacPeacePolicy || existingNuac.surveyBlueprintPolicy || {})
          };
          if (existingNuac.surveyType !== 'nuac_peace_interview' || (existingNuac.quotaDatabase || []).length !== rows.length || !existingNuac.nuacPeacePolicy) {
            CampaignStore.updateCampaign(nuacCampId, {
              surveyType: 'nuac_peace_interview',
              status: nextStatus,
              nuacPeacePolicy: mergedPol,
              surveyBlueprintPolicy: mergedPol,
              masterBaseline: { ...(existingNuac.masterBaseline || {}), policy: mergedPol },
              hasMasterBlueprint: true,
              quotaDatabase: rows
            });
          }
        }
      }
    } catch (nuacErr) {
      console.warn('[CampaignSeeder] 평화통일 100만 국민인터뷰 캠페인 시드 경고:', nuacErr.message);
    }
  } catch (err) {
    console.warn('[CampaignSeeder] 초기 캠페인 시드 처리 경고:', err.message);
  }
  };

  if (typeof CampaignStore.withDeferredFlush === 'function') {
    CampaignStore.withDeferredFlush(runSeed);
  } else {
    runSeed();
  }
}



