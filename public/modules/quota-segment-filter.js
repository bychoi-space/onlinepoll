/**
 * [공통 쿼터 구분자(Segment) 자동 도출 및 구분자별 분할 배치 모듈]
 * - 모든 설문조사(신규 K-BPI 포함)의 쿼터 구조를 분석해 최적 구분자 축을 자동 선택하고,
 *   대량 일괄 실행 대신 구분자 단위로 나누어 안전하게 선택·배치 실행할 수 있는 UI/상태를 제공합니다.
 */
import { escapeHtml } from './blueprint-utils.js';

export function isQuotaItemExcluded(item = {}) {
  return Boolean(
    item.isClosedBiz ||
    item.hasNoPhone ||
    String(item.effectiveRole || '').startsWith('제외') ||
    String(item.bizStatus || '').includes('폐업') ||
    String(item.bizStatus || '').includes('휴업') ||
    String(item.bizStatus || '').includes('결번') ||
    item.quotaStatus === 'excluded' ||
    String(item.status || '').includes('인원초과') ||
    String(item.status || '').includes('쿼터마감') ||
    String(item.quotaStatus || '').includes('인원초과') ||
    item.substitutedByUid ||
    item.substitutedByResid
  );
}

export function isQuotaItemDone(item = {}, surveyType = '') {
  if (isQuotaItemExcluded(item)) return true;
  if (surveyType === 'relim_forestry' && item.effectiveRole === '예비(대기)') return true;
  const qs = String(item.quotaStatus || '');
  const st = String(item.status || '');
  if (qs === 'completed' || st === '완료' || st === '조사완료' || st === '완료(c)' || st.includes('완료(100%)')) {
    return true;
  }
  if (surveyType === 'metrix_seoul_panel' || surveyType === 'gallup_return_farm' || surveyType === 'relim_forestry' || surveyType === 'energy_transport_private' || surveyType === 'energy_transport_commercial' || surveyType === 'public_lang_vulnerable' || surveyType === 'metrix_disability' || surveyType === 'digital_literacy_6699') {
    if (qs === 'pilot_done' || st.includes('99%') || st.includes('완료직전')) return true;
  }
  if (surveyType === 'metrix_panel') {
    if (/98%|99%/.test(qs) || /98%|99%/.test(st)) return true;
  }
  return false;
}

const AGE_SORT_ORDER = ['10대', '20대', '30대', '40대', '50대', '60대', '70대', '70대+', '80대'];
const GENDER_SORT_ORDER = ['남', '남성', '여', '여성'];

function compareSegmentKeys(a, b) {
  const strA = String(a || '');
  const strB = String(b || '');
  const ageIdxA = AGE_SORT_ORDER.findIndex(ag => strA.includes(ag));
  const ageIdxB = AGE_SORT_ORDER.findIndex(ag => strB.includes(ag));
  if (ageIdxA !== -1 && ageIdxB !== -1 && ageIdxA !== ageIdxB) {
    return ageIdxA - ageIdxB;
  }
  const genIdxA = GENDER_SORT_ORDER.findIndex(g => strA.startsWith(g));
  const genIdxB = GENDER_SORT_ORDER.findIndex(g => strB.startsWith(g));
  if (genIdxA !== -1 && genIdxB !== -1 && genIdxA !== genIdxB) {
    return genIdxA - genIdxB;
  }
  return strA.localeCompare(strB, 'ko');
}

/**
 * 설문 유형 및 실제 쿼터 데이터를 기반으로 사용 가능한 구분자 축(Axis) 목록을 반환 (첫 번째가 기본 추천 축)
 */
export function resolveSurveySegmentAxes(surveyType = '', db = []) {
  if (!Array.isArray(db) || db.length === 0) return [];

  if (surveyType === 'nuac_peace_interview') {
    const totalCnt = db.length;
    return [
      {
        id: 'age_gender',
        label: `연령대 × 성별 (권장 · 전체 ${totalCnt}건 분할)`,
        shortLabel: '연령×성별',
        extractor: (it) => `${it.ageGroup || '미지정'} · ${it.gender || it.genderRaw || '미지정'}`
      },
      {
        id: 'batch_20',
        label: `20건 단위 순번 분할 (01~20번 · 21~40번 … · 총 ${totalCnt}건)`,
        shortLabel: '20건분할',
        extractor: (it, idx) => {
          const seq = Number(it.seq || it.index || (idx + 1));
          const grp = Math.floor((seq - 1) / 20);
          const start = grp * 20 + 1;
          const end = Math.min(totalCnt, start + 19);
          return `${String(start).padStart(2, '0')}~${String(end).padStart(2, '0')}번`;
        }
      },
      {
        id: 'batch_10',
        label: `10건 단위 순번 분할 (01~10번 · 11~20번 … · 총 ${totalCnt}건)`,
        shortLabel: '10건분할',
        extractor: (it, idx) => {
          const seq = Number(it.seq || it.index || (idx + 1));
          const grp = Math.floor((seq - 1) / 10);
          const start = grp * 10 + 1;
          const end = Math.min(totalCnt, start + 9);
          return `${String(start).padStart(2, '0')}~${String(end).padStart(2, '0')}번`;
        }
      },
      {
        id: 'age_group',
        label: `연령대별 (20대~70대이상 · 총 ${totalCnt}건)`,
        shortLabel: '연령대별',
        extractor: (it) => String(it.ageGroup || '미지정')
      },
      {
        id: 'gender',
        label: `성별 (남성 / 여성 · 총 ${totalCnt}건)`,
        shortLabel: '성별',
        extractor: (it) => String(it.gender || it.genderRaw || '미지정')
      }
    ];
  }

  if (surveyType === 'digital_literacy_6699') {
    return [
      {
        id: 'zone',
        label: '집계구·계정별 (권장 · 작전1동 0201 20명 / 구월1동 0501 20명)',
        shortLabel: '집계구별',
        extractor: (it) => `${it.loginCode || ''} · ${it.zone || '미지정'}`.trim()
      },
      {
        id: 'age_group',
        label: '연령대별 (20대~80대 · 오답률/실습 난이도 그룹)',
        shortLabel: '연령대별',
        extractor: (it) => String(it.ageGroup || '기타')
      },
      {
        id: 'scenario_load',
        label: '실습과제 수행 수별 (0개 스킵 ~ 5개 전체)',
        shortLabel: '실습수행별',
        extractor: (it) => {
          const cnt = Number(it.scenarioRunCount ?? 0);
          return cnt === 0 ? '0개 (전체 스킵)' : `${cnt}개 수행`;
        }
      },
      {
        id: 'household',
        label: '가구번호별 (02-01-01 ~ 05-01-10)',
        shortLabel: '가구별',
        extractor: (it) => String(it.hhid || '미지정')
      }
    ];
  }

  if (surveyType === 'metrix_disability') {
    return [
      {
        id: 'interviewer',
        label: '면접원별 (권장 · 4번 강영미 22부 / 5번 김정례 22부)',
        shortLabel: '면접원별',
        extractor: (it) => `${it.interviewerNo || ''}번 ${it.surveyorName || '미지정'}`.trim()
      },
      {
        id: 'disability_group',
        label: '장애유형 5대군별 (신체외부16 · 감각6 · 내부8 · 발달10 · 정신4)',
        shortLabel: '장애군별',
        extractor: (it) => String(it.disabilityGroup || '기타')
      },
      {
        id: 'source_type',
        label: '출처별 (센터 기관리스트 4부 / 자체리스트 40부)',
        shortLabel: '출처별',
        extractor: (it) => Number(it.ddq) === 1 || String(it.sourceType || '').includes('센터') ? '1. 센터 기관리스트 (4부)' : '2. 자체리스트 (40부)'
      },
      {
        id: 'severity_proxy',
        label: '장애정도 × 응답방식 (중증·본인 / 중증·대리 / 경증·본인)',
        shortLabel: '정도×응답',
        extractor: (it) => {
          const sev = String(it.severity || '').includes('심한') || Number(it.severityCode) === 1 ? '중증' : '경증';
          const prx = String(it.proxyResponse || '').includes('대리') ? '대리응답' : '본인응답';
          return `${sev} · ${prx}`;
        }
      }
    ];
  }

  if (surveyType === 'public_lang_vulnerable') {
    return [
      {
        id: 'vulnerable_group',
        label: '구분자별 (권장 · 외국인이주민 추가 / 고령층 / 등록장애인 / 기존이주민)',
        shortLabel: '구분자별',
        extractor: (it) => {
          const seg = String(it.segmentGroup || '').trim();
          if (seg === '기존완료') return '0. 기존완료(포털)';
          if (seg.includes('외국인이주민') || it.isAddedMigrantBatch2) return `4. ${seg || '외국인이주민(추가)'}`;
          if (seg === '고령층' || String(it.sq3) === '1') return '1. 고령층 (SQ3=1)';
          if (seg === '등록장애인' || String(it.sq3) === '5') return '2. 등록장애인 (SQ3=5)';
          return '3. 이주민 (1차)';
        }
      },
      {
        id: 'phone_ready',
        label: '전화번호 준비상태별 (번호 입력완료 / 번호 미입력)',
        shortLabel: '번호준비별',
        extractor: (it) => {
          const p = String(it.phone || '').trim();
          return /^010-\d{4}-\d{4}$/.test(p) ? '1. 전화번호 입력완료 (실행가능)' : '2. 전화번호 미입력 (입력대기)';
        }
      },
      {
        id: 'country',
        label: '국적별 (베트남 / 태국 / 필리핀 / 우즈벡 / 중국 / 일본 / 몽골 등)',
        shortLabel: '국적별',
        extractor: (it) => {
          if (it.sq5Label && it.sq5Label !== '-') return String(it.sq5Label);
          return '내국인 (고령층·장애인)';
        }
      },
      {
        id: 'group_gender',
        label: '구분자 × 성별 (외국인이주민 여/남 · 고령층 · 장애인)',
        shortLabel: '구분×성별',
        extractor: (it) => {
          const seg = String(it.segmentGroup || '고령층').trim();
          if (seg === '기존완료') return '0. 기존완료';
          return `${seg} · ${it.genderLabel || it.gender || '-'}`;
        }
      },
      {
        id: 'age_band',
        label: '연령대별 (20대 / 30대 / 40대 / 50대 / 65세 이상)',
        shortLabel: '연령대별',
        extractor: (it) => {
          if (it.isPriorCompleted || it.segmentGroup === '기존완료') return '0. 기존완료';
          const age = Number(it.age || 0);
          if (age >= 65) return '5. 65세 이상';
          if (age >= 50) return '4. 50대';
          if (age >= 40) return '3. 40대';
          if (age >= 30) return '2. 30대';
          return '1. 20대';
        }
      }
    ];
  }

  if (surveyType === 'daanal_unfair_trade') {
    return [
      {
        id: 'industry_quota',
        label: '업종별 쿼터 (권장 · 1.제조 / 2.도소매 / 3.숙박음식 / 4.교육 / 5.개인서비스)',
        shortLabel: '업종쿼터',
        extractor: (it) => String(it.daanalList1Label || it.quotaIndustryLabel || '2. 도매 및 소매업').trim()
      },
      {
        id: 'city_area',
        label: '노원구 인접 시·군별 (경기도 구리시 / 의정부시 / 남양주시)',
        shortLabel: '시·군별',
        extractor: (it) => String(it.cityName || (it.emdLocation || '').split(' ').slice(0, 2).join(' ') || '경기도 구리시').trim()
      },
      {
        id: 'trade_type',
        label: '거래·피해 특성별 (불공정피해 / 가맹점 / 수위탁·하도급 / 일반소상공인)',
        shortLabel: '거래·피해특성',
        extractor: (it) => {
          if (String(it.summaryTags || '').includes('★불공정피해')) return '1. ★불공정피해 경험';
          if (Number(it.b1Code) === 1) return '2. 가맹점(프랜차이즈)';
          if (Number(it.c1Code) === 1) return '3. 수위탁·하도급';
          return '4. 일반 소상공인';
        }
      }
    ];
  }

  if (surveyType === 'energy_transport_commercial') {
    return [
      {
        id: 'region_sector',
        label: '조사지역 · 업종별 (권장 · 서울/인천/경기 × 개인택시·개인화물)',
        shortLabel: '지역·업종',
        extractor: (it) => `${it.region || '서울'} · ${it.sectorLabel || '개인택시운송업'}`
      },
      {
        id: 'sector_only',
        label: '업종별 (개인택시 12건 / 개인화물 11건)',
        shortLabel: '업종(택시·화물)',
        extractor: (it) => String(it.sectorLabel || '개인택시운송업').trim()
      },
      {
        id: 'region_only',
        label: '조사지역별 (서울 8건 / 인천 8건 / 경기 7건)',
        shortLabel: '조사지역',
        extractor: (it) => `${it.region || '서울'} (${it.sido || ''})`.trim()
      },
      {
        id: 'binding_status',
        label: 'GIFT CAPI URL 바인딩 상태별 (바인딩완료 / 미바인딩)',
        shortLabel: 'CAPI바인딩',
        extractor: (it) => (it.capiResid || it.slotUrl || it.surveyUrl) ? 'CAPI 바인딩 완료' : 'URL 미바인딩'
      }
    ];
  }

  if (surveyType === 'energy_transport_private') {
    return [
      {
        id: 'region_vehicle_group',
        label: '조사지역 · 차종군별 (권장 · 서울/인천/경기 × 승합·화물톤급)',
        shortLabel: '지역·차종군',
        extractor: (it) => `${it.region || '서울'} · ${it.vehicleGroupLabel || it.cellLabel || '자가용'}`
      },
      {
        id: 'region_only',
        label: '조사지역별 (서울 12건 / 인천 18건 / 경기 16건)',
        shortLabel: '조사지역',
        extractor: (it) => `${it.region || '서울'} (${it.sido || ''})`.trim()
      },
      {
        id: 'vehicle_cell',
        label: '배정표 차종·톤급·형태별 (13개 세부셀)',
        shortLabel: '차종·톤급·형태',
        extractor: (it) => String(it.cellLabel || it.vehicleGroupLabel || '기타차종').trim()
      },
      {
        id: 'region_cell',
        label: '조사지역 × 세부셀별 (28개 배정표 전체 셀)',
        shortLabel: '지역×세부셀',
        extractor: (it) => `${it.region || '서울'} · ${it.cellLabel || '기타'}`
      }
    ];
  }

  if (surveyType === 'relim_forestry') {
    return [
      {
        id: 'role_ksic',
        label: '실행구분 · KSIC 업종별 (권장 · 할당셀 정합)',
        shortLabel: '실행구분·KSIC',
        extractor: (it) => `${it.effectiveRole || it.selectionType || '선정'} · ${it.ksicCode || ''} ${it.ksicName || ''}`.trim()
      },
      {
        id: 'ksic_region',
        label: 'KSIC × 지역별 (25개 쿼터검증 셀)',
        shortLabel: 'KSIC×지역',
        extractor: (it) => `${it.ksicCode || ''} ${it.ksicName || ''} · ${it.region || '지역'}`.trim()
      },
      {
        id: 'effective_role',
        label: '선정 / 예비대체 / 대기 구분별',
        shortLabel: '실행구분',
        extractor: (it) => String(it.effectiveRole || it.selectionType || '기타').trim()
      },
      {
        id: 'stratum_only',
        label: '종사자 규모층별 (1~5층)',
        shortLabel: '규모층',
        extractor: (it) => `규모층 ${it.stratum || 1}층`
      }
    ];
  }

  if (surveyType === 'kmac_kbpi') {
    return [
      {
        id: 'gender_age',
        label: '성별 · 연령대별 (권장 · 출제품목 동일군)',
        shortLabel: '성별·연령대',
        extractor: (it) => `${it.gender || it.ceoGender || '미상'} · ${it.ageGroup || '연령미상'}`
      },
      {
        id: 'region_age',
        label: '지역 · 연령대별 (서울/인천 × 연령대)',
        shortLabel: '지역·연령대',
        extractor: (it) => `${it.region || '지역'} · ${it.ageGroup || '연령미상'}`
      },
      {
        id: 'age_only',
        label: '연령대별 (10대 ~ 50대)',
        shortLabel: '연령대',
        extractor: (it) => String(it.ageGroup || '기타연령').trim()
      },
      {
        id: 'region_only',
        label: (() => {
          const sItem = db.find(x => String(x.region || '').includes('서울'));
          const sOffice = sItem?.gpsLabel ? String(sItem.gpsLabel).replace(/^서울\s*/, '') : '노원구청';
          return `지역별 (서울 ${sOffice} / 인천시청)`;
        })(),
        shortLabel: '지역',
        extractor: (it) => String(it.region || '기타지역').trim()
      }
    ];
  }

  if (surveyType === 'gallup_agriwork') {
    const resolveAgriSurveyor = (it) => {
      if (it.surveyorId === '47837') return '김미경(동두천)';
      if (it.surveyorId === '2283') return '이설이(서울·과천·광주)';
      if (it.surveyorId === '47736') return '손순천(서울 성동·송파·동대문)';
      if (it.surveyorId === '25621') return '한상희(수원·성남·오산)';
      return '안재은(양주)';
    };
    return [
      {
        id: 'surveyor_subtype_worker',
        label: '조사원 · 설문구분 · 근로자유형별 (권장)',
        shortLabel: '조사원·구분·고용',
        extractor: (it) => {
          const sv = resolveAgriSurveyor(it);
          const sub = it.surveySubType === 'worker' ? '내국인근로자' : '경영체';
          const wt = it.workerTypeLabel || it.employedLabel || '고용없음';
          return `${sv} · ${sub} · ${wt}`;
        }
      },
      {
        id: 'subtype_surveyor',
        label: '설문구분 · 담당 조사원별 (안재은 / 김미경 / 이설이 / 손순천 / 한상희)',
        shortLabel: '설문구분·조사원',
        extractor: (it) => {
          const sv = resolveAgriSurveyor(it);
          const sub = it.surveySubType === 'worker' ? '내국인 근로자 설문' : '경영체 설문';
          return `${sub} - ${sv}`;
        }
      },
      {
        id: 'worker_phone_status',
        label: '근로자 시트 전화번호 기입여부 · 조사원별',
        shortLabel: '근로자전화·조사원',
        extractor: (it) => {
          const sv = resolveAgriSurveyor(it);
          if (it.surveySubType !== 'worker') return `경영체 설문 · ${sv}`;
          return it.hasSheetPhone ? `내국인근로자(전화기입 완료) · ${sv}` : `내국인근로자(전화 미기입) · ${sv}`;
        }
      },
      {
        id: 'surveyor_city',
        label: '조사원 · 지역(서울/수원·성남·오산/과천·광주/양주/동두천)별',
        shortLabel: '조사원·지역',
        extractor: (it) => {
          const svName = it.surveyorName || (
            it.surveyorId === '47736' ? '손순천'
              : (it.surveyorId === '25621' ? '한상희'
                : (it.surveyorId === '2283' ? '이설이'
                  : (it.surveyorId === '47837' ? '김미경' : '안재은')))
          );
          const regLabel = it.sido === '서울특별시' ? `서울 ${it.sigungu || ''}`.trim() : (it.sigungu || '양주시');
          return `${svName}(${it.surveyorId || ''}) · ${regLabel}`;
        }
      },
      {
        id: 'farm_location_mode',
        label: '조사원 · 관내/관외 농장구분별 (문1-2A vs 문1-2B)',
        shortLabel: '조사원·관내/관외',
        extractor: (it) => {
          const sv = resolveAgriSurveyor(it);
          const locType = it.isSameDistrictFarm === false ? '관외 타지역 농장(문1-2B)' : '관내 동일지역 농장(문1-2A)';
          return `${sv} · ${locType}`;
        }
      },
      {
        id: 'strata_group',
        label: '층화(재배품목군 · 축산)별',
        shortLabel: '층화·품목군',
        extractor: (it) => String(it.strata || '기타품목').trim()
      },
      {
        id: 'sigungu_eup',
        label: '시군구 · 읍면동별',
        shortLabel: '지역(읍면동)',
        extractor: (it) => `${it.sigungu || '양주시'} · ${it.eupMyeon || '기타'}`
      }
    ];
  }

  if (surveyType === 'gallup_return_farm') {
    return [
      {
        id: 'eup_myeon',
        label: '읍·면별 (홍천군 10개 읍·면)',
        shortLabel: '읍·면',
        extractor: (it) => String(it.eupMyeon || '홍천읍').trim()
      },
      {
        id: 'move_year',
        label: '귀농 이주년도별',
        shortLabel: '이주년도',
        extractor: (it) => `${it.moveYear || it.openDate || '기타'}년`
      }
    ];
  }

  if (surveyType === 'globalri_literacy') {
    return [
      {
        id: 'age_group',
        label: '나이대 그룹별 (20대 ~ 70대+)',
        shortLabel: '나이대 그룹',
        extractor: (it) => String(it.ageGroupLabel || it.ageGroup || '기타 연령').trim()
      }
    ];
  }

  if (surveyType === 'hrc_energy' || surveyType === 'hrc_energy_biz') {
    const isCommercial = Array.isArray(db) && db.some(it => it?.energySector === 'commercial' || /^3\d{5}$/.test(String(it?.uid || '')));
    if (isCommercial) {
      return [
        {
          id: 'biz_sector',
          label: '업종 구분별 (교육·연구 / 공공·보건·복지 / 전문·사무·IT / 음식점·소매·여가)',
          shortLabel: '업종 구분',
          extractor: (it) => String(it.mainUse || it.ksicLabel || '기타업종').trim()
        },
        {
          id: 'emp_scale',
          label: '종사자 규모별',
          shortLabel: '종사자규모',
          extractor: (it) => String(it.empScale || '기타규모').trim()
        },
        {
          id: 'manager_cooking',
          label: '관리주체 · 취사여부별',
          shortLabel: '관리주체·취사',
          extractor: (it) => `${it.isBuildingManager ? '건물관리주체' : '호실입주업체'} · ${it.useCooking ? '취사(가스)' : '전기전용'}`
        },
        {
          id: 'region_sido',
          label: '시·도 / 시군구 지역별',
          shortLabel: '지역(시·군·구)',
          extractor: (it) => `${it.sido || '지역'} ${it.sigungu || ''}`.trim()
        }
      ];
    }
    return [
      {
        id: 'main_use',
        label: '주 용도별 (건물 주용도 구분)',
        shortLabel: '주 용도',
        extractor: (it) => String(it.mainUse || it.mainUsage || '기타용도').trim()
      },
      {
        id: 'phone_ready',
        label: '연락처 확보 여부별 (연락처 확보 / 미기입)',
        shortLabel: '연락처 확보',
        extractor: (it) => (String(it?.phone || '').replace(/\D/g, '').length >= 8 ? '연락처 확보' : '연락처 미기입')
      }
    ];
  }

  if (surveyType === 'metrix_seoul_panel') {
    return [
      {
        id: 'account_key',
        label: '조사원 계정별 (2010 송준희 / 2016 정소영)',
        shortLabel: '조사원 계정',
        extractor: (it) => {
          const ak = String(it.accountKey || it.akey || '2010').trim();
          return ak === '2016' ? '2016 (정소영)' : `2010 (송준희)`;
        }
      },
      {
        id: 'seoul_ind',
        label: '사업체 업종별',
        shortLabel: '업종',
        extractor: (it) => String(it.industry || it.industryDetail || '기타업종').trim().slice(0, 18)
      }
    ];
  }

  if (surveyType === 'metrix_panel') {
    return [
      {
        id: 'surveyor_acc',
        label: '담당 조사원 계정별 (5계정 분할)',
        shortLabel: '조사원 계정',
        extractor: (it) => String(it.surveyorId || it.loginId || '기본계정').trim()
      },
      {
        id: 'metrix_ind',
        label: '표준 업종 분류별',
        shortLabel: '업종 분류',
        extractor: (it) => String(it.industry || '기타업종').trim()
      }
    ];
  }

  if (surveyType === 'kstat_assoc') {
    return [
      {
        id: 'assoc_type',
        label: '상점가·시장 유형별',
        shortLabel: '시장유형',
        extractor: (it) => String(it.marketType || it.sido || '전통시장·상점가').trim()
      }
    ];
  }

  if (surveyType === 'kona_youth') {
    return [
      {
        id: 'kona_chunk',
        label: '20명 단위 안전 분할 구간별',
        shortLabel: '20명 구간',
        extractor: (it, idx) => {
          const n = Number(it.index || it.seq || idx + 1);
          const start = Math.floor((n - 1) / 20) * 20 + 1;
          return `${start}~${start + 19}번 구간`;
        }
      }
    ];
  }

  // 범용 / 전통시장 점포조사(kstat_store) 및 향후 신규 설문 자동 분석
  const candidates = [
    {
      id: 'auto_segment',
      label: '지정 구분자별',
      shortLabel: '구분',
      extractor: (it) => String(it.segment || it.groupName || '').trim()
    },
    {
      id: 'auto_industry',
      label: '표준 업종별 분할',
      shortLabel: '업종',
      extractor: (it) => String(it.handledItems || it.industry || it.mainUse || '').trim()
    },
    {
      id: 'auto_region_age',
      label: '지역 · 연령대별 분할',
      shortLabel: '지역·연령대',
      extractor: (it) => (it.region && it.ageGroup) ? `${it.region} · ${it.ageGroup}` : ''
    },
    {
      id: 'auto_region',
      label: '지역(시군구)별 분할',
      shortLabel: '지역',
      extractor: (it) => String(it.sigungu || it.eupMyeon || it.region || it.sido || '').trim()
    },
    {
      id: 'auto_age_gender',
      label: '성별 · 연령대별 분할',
      shortLabel: '성별·연령대',
      extractor: (it) => {
        const g = it.gender || it.ceoGender || '';
        const a = it.ageGroup || (it.ceoAge ? `${Math.floor(Number(it.ceoAge) / 10) * 10}대` : '');
        return (g && a) ? `${g} · ${a}` : '';
      }
    }
  ];

  const validAxes = [];
  for (const cand of candidates) {
    const vals = db.map((it, idx) => cand.extractor(it, idx)).filter(Boolean);
    if (vals.length >= Math.ceil(db.length * 0.6)) {
      const uniq = new Set(vals).size;
      if (uniq >= 2 && uniq <= 18) {
        validAxes.push({
          ...cand,
          extractor: (it, idx) => cand.extractor(it, idx) || '기타'
        });
      }
    }
  }

  // 항상 15건 단위 안전 분할 축을 보조 옵션(또는 유일 폴백)으로 제공
  validAxes.push({
    id: 'chunk_15',
    label: '15건 단위 순차 구간 분할',
    shortLabel: '15건 구간',
    extractor: (it, idx) => {
      const n = Number(it.index || it.seq || idx + 1);
      const start = Math.floor((n - 1) / 15) * 15 + 1;
      return `${start}~${Math.min(db.length, start + 14)}번 구간`;
    }
  });

  return validAxes;
}

export function computeSegmentStats({ db = [], surveyType = '', axis }) {
  if (!axis || !Array.isArray(db) || db.length === 0) return [];
  const map = new Map();

  db.forEach((item, idx) => {
    const seq = Number(item.index || item.seq || (idx + 1));
    const segName = String(axis.extractor(item, idx) || '기타').trim() || '기타';
    if (!map.has(segName)) {
      map.set(segName, {
        segName,
        total: 0,
        done: 0,
        pilotWait: 0,
        excluded: 0,
        pending: 0,
        pendingSeqs: [],
        allSeqs: []
      });
    }
    const st = map.get(segName);
    st.total++;
    st.allSeqs.push(seq);
    if (isQuotaItemExcluded(item)) {
      st.excluded++;
    } else if (isQuotaItemDone(item, surveyType)) {
      st.done++;
    } else {
      st.pending++;
      st.pendingSeqs.push(seq);
      if (item.quotaStatus === 'pilot_done' || /완료직전/.test(String(item.status || ''))) {
        st.pilotWait++;
      }
    }
  });

  const list = Array.from(map.values());
  if (axis.id && axis.id.startsWith('chunk_')) {
    return list;
  }
  return list.sort((a, b) => compareSegmentKeys(a.segName, b.segName));
}

/**
 * STEP 3 [구분자별 분할 선택 및 원클릭 배치 실행] 공통 패널 렌더링
 */
export function renderUniversalStep3SegmentPanel({
  panelEl = null,
  db = [],
  surveyType = '',
  activeAxisId = '',
  selectedSegments = new Set(),
  checkedSeqs = new Set(),
  isRunning = false,
  onAxisChange = null,
  onSegmentsChange = null,
  onDirectRunSegment = null
}) {
  if (!panelEl) return;
  if (!Array.isArray(db) || db.length === 0 || surveyType === 'hrc_energy') {
    panelEl.classList.add('d-none');
    panelEl.innerHTML = '';
    return;
  }

  const axes = resolveSurveySegmentAxes(surveyType, db);
  if (axes.length === 0) {
    panelEl.classList.add('d-none');
    panelEl.innerHTML = '';
    return;
  }

  const currentAxis = axes.find(a => a.id === activeAxisId) || axes[0];
  const stats = computeSegmentStats({ db, surveyType, axis: currentAxis });
  const validNames = new Set(stats.map(s => s.segName));
  Array.from(selectedSegments).forEach(s => {
    if (!validNames.has(s)) selectedSegments.delete(s);
  });

  const actionableCheckedCount = db.filter((it, idx) => {
    const seq = Number(it.index || it.seq || (idx + 1));
    return !isQuotaItemDone(it, surveyType) && checkedSeqs.has(seq);
  }).length;

  panelEl.classList.remove('d-none');
  panelEl.innerHTML = `
    <div class="hrc-step3-use-panel seg-partition-panel">
      <div class="hrc-step3-use-header">
        <div>
          <div class="hrc-step3-use-title">
            <i class="fa-solid fa-layer-group text-primary-color"></i>
            <span>쿼터 구분자별 분할 선택 &amp; 원클릭 안전 배치</span>
            <span class="seg-axis-badge">${escapeHtml(currentAxis.shortLabel)} 기준 (${stats.length}개 그룹)</span>
          </div>
          <div class="hrc-step3-use-sub">
            전체를 한 번에 대량 구동하지 않고 <strong>[${escapeHtml(currentAxis.shortLabel)}]</strong> 구분 단위로 나누어 안전하게 진행합니다. 카드의 <strong>[이 구분만 바로 배치]</strong>를 누르면 해당 그룹 미완료 건만 즉시 실행됩니다.
          </div>
        </div>
        <div class="seg-header-controls">
          ${axes.length > 1 ? `
            <select id="sel-universal-seg-axis" class="figma-select seg-axis-select" ${isRunning ? 'disabled' : ''}>
              ${axes.map(ax => `<option value="${escapeHtml(ax.id)}" ${ax.id === currentAxis.id ? 'selected' : ''}>구분 기준: ${escapeHtml(ax.label)}</option>`).join('')}
            </select>
          ` : ''}
          <button type="button" class="globalri-quick-check-btn" id="btn-seg-select-all-pending" ${isRunning ? 'disabled' : ''}>
            전체 미완료 선택
          </button>
          <button type="button" class="globalri-quick-check-btn" id="btn-seg-clear-all" ${isRunning ? 'disabled' : ''}>
            선택 초기화
          </button>
          <span class="badge-status ready font-bold seg-target-count-pill">
            선택된 실행 대상: <strong>${actionableCheckedCount}건</strong>
          </span>
        </div>
      </div>

      <div class="hrc-step3-use-grid">
        ${stats.map(st => {
          const isSelected = selectedSegments.has(st.segName);
          const validTotal = Math.max(0, st.total - st.excluded);
          const isDoneAll = (validTotal > 0 && st.pending === 0);
          const pureRemain = Math.max(0, st.pending - (st.pilotWait || 0));
          return `
            <div class="hrc-step3-use-card ${isSelected ? 'is-selected' : ''} ${isDoneAll ? 'is-done' : ''}" data-seg-card="${escapeHtml(st.segName)}">
              <div class="hrc-step3-use-card-top">
                <span class="hrc-step3-use-name">
                  <input
                    type="checkbox"
                    class="cb-universal-seg-card seg-card-checkbox"
                    data-seg-name="${escapeHtml(st.segName)}"
                    ${isSelected ? 'checked' : ''}
                    ${isRunning ? 'disabled' : ''}
                  />
                  <span>${escapeHtml(st.segName)}</span>
                </span>
                <span class="badge-status ${isDoneAll ? 'completed' : 'ready'}">
                  ${isDoneAll ? '<i class="fa-solid fa-circle-check"></i> 완료' : `남음 ${st.pending}건`}
                </span>
              </div>
              <div class="hrc-step3-use-meta">
                <span>완료 <strong>${st.done}</strong> / 유효 ${validTotal}건</span>
                <span>남음 <strong>${pureRemain}건</strong>${st.pilotWait > 0 ? ` (완료직전 ${st.pilotWait})` : ''}</span>
              </div>
              <button
                type="button"
                class="btn-hrc-card-run btn-universal-seg-run"
                data-seg-run="${escapeHtml(st.segName)}"
                data-has-targets="${st.pending > 0 ? '1' : '0'}"
                ${(st.pending === 0 || isRunning) ? 'disabled' : ''}
              >
                <i class="fa-solid ${isDoneAll ? 'fa-check' : 'fa-play'}"></i>
                <span>${isDoneAll ? '이 구분 완료됨' : `이 구분만 바로 배치 (${st.pending}건)`}</span>
              </button>
            </div>
          `;
        }).join('')}
      </div>
    </div>
  `;

  const applySelectionToCheckedSeqs = () => {
    checkedSeqs.clear();
    for (const st of stats) {
      if (selectedSegments.has(st.segName)) {
        st.pendingSeqs.forEach(s => checkedSeqs.add(s));
      }
    }
  };

  const axisSel = panelEl.querySelector('#sel-universal-seg-axis');
  if (axisSel) {
    axisSel.addEventListener('change', () => {
      selectedSegments.clear();
      if (typeof onAxisChange === 'function') onAxisChange(axisSel.value);
    });
  }

  const btnAll = panelEl.querySelector('#btn-seg-select-all-pending');
  if (btnAll) {
    btnAll.addEventListener('click', () => {
      selectedSegments.clear();
      stats.forEach(st => {
        if (st.pending > 0) selectedSegments.add(st.segName);
      });
      applySelectionToCheckedSeqs();
      if (typeof onSegmentsChange === 'function') onSegmentsChange();
    });
  }

  const btnClear = panelEl.querySelector('#btn-seg-clear-all');
  if (btnClear) {
    btnClear.addEventListener('click', () => {
      selectedSegments.clear();
      checkedSeqs.clear();
      if (typeof onSegmentsChange === 'function') onSegmentsChange();
    });
  }

  panelEl.querySelectorAll('.hrc-step3-use-card').forEach(card => {
    card.addEventListener('click', (e) => {
      if (isRunning) return;
      if (e.target.closest('.btn-universal-seg-run') || e.target.closest('.cb-universal-seg-card')) return;
      const segName = card.getAttribute('data-seg-card');
      if (!segName) return;
      if (selectedSegments.has(segName)) selectedSegments.delete(segName);
      else selectedSegments.add(segName);
      applySelectionToCheckedSeqs();
      if (typeof onSegmentsChange === 'function') onSegmentsChange();
    });
  });

  panelEl.querySelectorAll('.cb-universal-seg-card').forEach(cb => {
    cb.addEventListener('change', () => {
      const segName = cb.getAttribute('data-seg-name');
      if (!segName) return;
      if (cb.checked) selectedSegments.add(segName);
      else selectedSegments.delete(segName);
      applySelectionToCheckedSeqs();
      if (typeof onSegmentsChange === 'function') onSegmentsChange();
    });
  });

  panelEl.querySelectorAll('.btn-universal-seg-run').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const segName = btn.getAttribute('data-seg-run');
      const targetStat = stats.find(s => s.segName === segName);
      if (!targetStat || targetStat.pendingSeqs.length === 0) return;
      selectedSegments.clear();
      selectedSegments.add(segName);
      checkedSeqs.clear();
      targetStat.pendingSeqs.forEach(s => checkedSeqs.add(s));
      if (typeof onSegmentsChange === 'function') onSegmentsChange();
      if (typeof onDirectRunSegment === 'function') {
        onDirectRunSegment(segName, targetStat.pendingSeqs);
      }
    });
  });
}
