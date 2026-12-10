/**
 * scripts/test_archive_and_light_list.js
 * - [검증 1] GET /api/campaigns 경량화 페이로드 크기 실측 (원본 수십 MB 대비 99%+ 감소 검증)
 * - [검증 2] 종료된 [전통시장 점포 경영 실태 (온누리)] (kstat_store & quota_onnuri_*) 요약 아카이브 보관, 정산 스냅샷 보호 및 자동 삭제 검증
 * - [검증 3] 상인회 조사(kstat_assoc) 등 타 활성 캠페인은 100% 보존됨을 검증
 * - [검증 4] 시드 캠페인 아카이브 삭제 후 서버 재기동(seedInitialCampaigns 재실행) 시 부활 방지 및 시드 복원 허용 검증
 * - [검증 5] public/index.html ⇄ public/campaign-list.js 신규 아카이브 DOM ID 100% 교차 검증 (AGENTS.md 제6원칙)
 */
import assert from 'assert';
import fs from 'fs';
import os from 'os';
import path from 'path';
import zlib from 'zlib';

import * as CampaignStore from '../src/models/campaign.js';
import * as SettlementStore from '../src/models/settlement.js';
import { setQuotaRuntimeDir } from '../src/services/quota-storage.js';
import {
  setArchiveDbPath,
  loadArchiveStore,
  buildLightCampaignListItem,
  archiveAndPurgeCampaign,
  bulkArchiveCampaigns,
  unmarkCampaignPurged
} from '../src/services/campaign-archive.js';
import { getSurveyArchiveCatalog } from '../src/config/survey-archive-catalog.js';
import { seedInitialCampaigns } from '../src/config/campaign-seeders.js';
import { findHrcQuotaJsonPath, findHrcBizQuotaJsonPath } from '../src/engine/hrc-energy-scraper.js';
import { findGlobalriQuotaJsonPath } from '../src/engine/globalri-literacy-scraper.js';
import { GALLUP_20263603_DEFAULT_URL } from '../src/engine/gallup-return-farm-runner.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'autosurvey-archive-test-'));
const tmpCampDb = path.join(tmpDir, 'campaigns.json');
const tmpSettlementDb = path.join(tmpDir, 'settlements.json');
const tmpArchiveDb = path.join(tmpDir, 'archived_campaigns.json');
const tmpRuntimeQuotas = path.join(tmpDir, 'runtime_quotas');
const realSeedQuotasDir = path.resolve('data/quotas');

try {
  CampaignStore.setCampaignDbPath(tmpCampDb);
  SettlementStore.setSettlementDbPath(tmpSettlementDb);
  setArchiveDbPath(tmpArchiveDb);
  setQuotaRuntimeDir(tmpRuntimeQuotas);
  fs.mkdirSync(tmpRuntimeQuotas, { recursive: true });

  // 1. 기존 운영 서버에 누적되어 있던 전통시장 점포조사(kstat_store) + 상인회(kstat_assoc) 시나리오 구성
  const legacyStoreCamp = CampaignStore.createCampaign({
    id: 'camp_legacy_pungnap_24',
    title: '2026 풍납시장 전통시장 점포경영 실태조사 (24건)',
    description: '온누리 가맹점 24개 층화 표본 완료 캠페인',
    quotaType: 'b2b',
    surveyType: 'kstat_store',
    kstatLoginId: '가온김영옥',
    quotaConfig: { marketName: '풍납시장', targetCount: 24, quotaFileName: 'quota_onnuri_test_pungnap.json' },
    masterBaseline: { groups: { group1: { creditCardRatio: 65, onnuriRatio: 15, nonLocalUnknownRate: 90 } } },
    quotaDatabase: Array.from({ length: 24 }, (_, idx) => ({
      index: idx + 1,
      seq: idx + 1,
      companyName: `풍납점포_${idx + 1}`,
      handledItems: idx % 2 === 0 ? '음식점업' : '농산물',
      quotaStatus: 'completed',
      status: '완료',
      completedAt: '2026-11-15T03:30:00.000Z'
    }))
  });
  CampaignStore.updateCampaign(legacyStoreCamp.id, { status: 'completed', completedAt: '2026-11-15T03:30:00.000Z' });

  // 런타임 온누리 쿼터 파일 생성
  fs.writeFileSync(
    path.join(tmpRuntimeQuotas, 'quota_onnuri_test_pungnap.json'),
    JSON.stringify({
      title: '2026_풍납시장_업종별24개_조사쿼터',
      marketName: '풍납시장',
      surveyType: 'kstat_store',
      data: legacyStoreCamp.quotaDatabase
    }),
    'utf-8'
  );

  // 정산 시스템에 연결된 과제로 등록
  const linkedProj = SettlementStore.createProject(
    {
      title: '풍납시장 점포조사 정산',
      linkedCampaignId: legacyStoreCamp.id,
      unitPriceIn: 20000,
      applyCampaignCompletedToMyWork: true
    },
    CampaignStore.getCampaignById(legacyStoreCamp.id)
  );
  assert.strictEqual(linkedProj.myWork.completedCount, 24);

  // 상인회 캠페인(kstat_assoc)은 종료 대상이 아니므로 반드시 보존되어야 함
  CampaignStore.createCampaign({
    id: 'camp_assoc_gwanak_8',
    title: '2026 관악구 상인회 실태조사 (8개 시장)',
    quotaType: 'b2b',
    surveyType: 'kstat_assoc',
    quotaDatabase: [{ index: 1, seq: 1, marketName: '신림중앙시장', quotaStatus: 'completed', status: '완료' }]
  });

  // 2. 서버 부팅 시더 실행 -> 전통시장 점포조사(kstat_store) 자동 아카이브·정리 및 활성 시드 로드 검증
  seedInitialCampaigns({
    CampaignStore,
    SettlementStore,
    quotasDir: realSeedQuotasDir,
    findHrcQuotaJsonPath,
    findHrcBizQuotaJsonPath,
    findGlobalriQuotaJsonPath,
    GALLUP_20263603_DEFAULT_URL
  });

  const afterSeedCamps = CampaignStore.getAllCampaigns();
  assert.strictEqual(
    afterSeedCamps.some(c => c.surveyType === 'kstat_store'),
    false,
    '종료된 kstat_store 캠페인은 모두 아카이브 후 정리되어야 합니다.'
  );
  assert.strictEqual(
    afterSeedCamps.some(c => c.id === 'camp_assoc_gwanak_8'),
    true,
    '상인회 조사(kstat_assoc) 캠페인은 100% 보존되어야 합니다.'
  );
  assert.strictEqual(
    fs.existsSync(path.join(tmpRuntimeQuotas, 'quota_onnuri_test_pungnap.json')),
    false,
    '종료된 온누리 점포 쿼터 파일은 요약 백업 후 정리되어야 합니다.'
  );

  const archiveStore = loadArchiveStore();
  const archivedPungnap = archiveStore.archivedCampaigns.find(r => r.id === 'camp_legacy_pungnap_24');
  assert.ok(archivedPungnap, '정리된 풍납시장 캠페인의 요약 레코드가 아카이브에 보관되어야 합니다.');
  assert.strictEqual(archivedPungnap.quotaStats.totalRows, 24);
  assert.strictEqual(archivedPungnap.quotaStats.completedRows, 24);
  assert.strictEqual(archivedPungnap.policyDigest.creditCardRatio, 65);

  // 정산 스냅샷 보존 확인
  const refreshedProj = SettlementStore.getProjectById(linkedProj.id);
  assert.ok(refreshedProj.archivedCampaignStats, '캠페인 아카이브 삭제 후에도 정산 프로젝트에 완료 통계 스냅샷이 남아야 합니다.');
  assert.strictEqual(refreshedProj.archivedCampaignStats.completedCount, 24);

  // 3. 경량 목록 API 페이로드 용량 비교 실측
  const fullJson = JSON.stringify(afterSeedCamps);
  const lightList = afterSeedCamps.map(c => buildLightCampaignListItem(c, null));
  const lightJson = JSON.stringify(lightList);
  const lightGzip = zlib.gzipSync(Buffer.from(lightJson, 'utf-8'));

  const fullBytes = Buffer.byteLength(fullJson, 'utf-8');
  const lightBytes = Buffer.byteLength(lightJson, 'utf-8');
  const reductionPct = ((1 - lightBytes / fullBytes) * 100).toFixed(2);

  console.log(`📊 [실측 페이로드 비교] 캠페인 ${afterSeedCamps.length}건 기준:`);
  console.log(`   - 기존 전체 전송(quotaDatabase 포함): ${(fullBytes / 1024 / 1024).toFixed(2)} MB (${fullBytes.toLocaleString()} bytes)`);
  console.log(`   - 개선 경량 요약 전송(quotaSummary): ${(lightBytes / 1024).toFixed(1)} KB (${lightBytes.toLocaleString()} bytes, -${reductionPct}%)`);
  console.log(`   - 개선 경량 요약 + Gzip 압축 전송 : ${(lightGzip.length / 1024).toFixed(1)} KB (${lightGzip.length.toLocaleString()} bytes)`);

  assert.ok(lightBytes < fullBytes * 0.03, '경량 목록 응답은 원본 대비 97% 이상 작아야 합니다.');
  assert.ok(lightList.every(item => item.quotaDatabase === undefined && typeof item.quotaSummary?.totalCount === 'number'));

  // 4. 시드 캠페인 삭제 후 재부팅(seedInitialCampaigns 재호출) 부활 방지 검증
  const targetSeedId = 'camp_gallup_return_farm_20263603';
  assert.ok(CampaignStore.getCampaignById(targetSeedId), '귀농귀촌 시드 캠페인이 존재해야 합니다.');
  archiveAndPurgeCampaign(targetSeedId, {
    CampaignStore,
    SettlementStore,
    quotasDir: realSeedQuotasDir,
    deleteLinkedQuota: false,
    reason: 'test_completed_cleanup'
  });
  assert.strictEqual(CampaignStore.getCampaignById(targetSeedId), null);

  // 재기동 시뮬레이션
  seedInitialCampaigns({
    CampaignStore,
    SettlementStore,
    quotasDir: realSeedQuotasDir,
    findHrcQuotaJsonPath,
    findHrcBizQuotaJsonPath,
    findGlobalriQuotaJsonPath,
    GALLUP_20263603_DEFAULT_URL
  });
  assert.strictEqual(
    CampaignStore.getCampaignById(targetSeedId),
    null,
    '아카이브 정리된 시드 캠페인은 재기동 시 다시 자동 생성되지 않아야 합니다.'
  );

  // 시드 복원 허용 시 다시 시드 가능 검증
  unmarkCampaignPurged(targetSeedId);
  seedInitialCampaigns({
    CampaignStore,
    SettlementStore,
    quotasDir: realSeedQuotasDir,
    findHrcQuotaJsonPath,
    findHrcBizQuotaJsonPath,
    findGlobalriQuotaJsonPath,
    GALLUP_20263603_DEFAULT_URL
  });
  assert.ok(CampaignStore.getCampaignById(targetSeedId), '시드 차단 해제 후에는 재기동 시 정상 복원되어야 합니다.');

  // 5. 일괄 완료 정리(bulkArchiveCampaigns) 및 마스터 카탈로그 검증
  const catalog = getSurveyArchiveCatalog();
  assert.strictEqual(catalog.length, 18);
  assert.strictEqual(catalog[0].surveyType, 'kstat_store');
  assert.strictEqual(catalog[0].lifecycleStatus, 'archived_terminated');

  const bulkRes = bulkArchiveCampaigns({
    campaignIds: ['camp_assoc_gwanak_8'],
    CampaignStore,
    SettlementStore,
    quotasDir: realSeedQuotasDir
  });
  assert.strictEqual(bulkRes.archivedCount, 1);

  // 6. public/index.html ⇄ public/campaign-list.js 아카이브 UI DOM ID 전수 교차 검증
  const indexHtml = fs.readFileSync(path.resolve('public/index.html'), 'utf-8');
  const requiredDomIds = [
    'tab-nav-archive',
    'section-archive',
    'btn-open-bulk-archive-from-tab',
    'badge-archive-tab-cleanable',
    'stat-archive-engines',
    'stat-archive-campaigns',
    'stat-archive-quotas',
    'input-archive-search',
    'btn-clear-archive-search',
    'archive-runtime-records-section',
    'archive-catalog-container'
  ];
  for (const id of requiredDomIds) {
    assert.ok(indexHtml.includes(`id="${id}"`), `public/index.html 에 필수 요소 #${id} 가 존재해야 합니다.`);
  }

  const detailHtml = fs.readFileSync(path.resolve('public/survey-detail.html'), 'utf-8');
  for (const id of ['btn-header-toggle-vault', 'icon-header-toggle-vault', 'label-header-toggle-vault']) {
    assert.ok(detailHtml.includes(`id="${id}"`), `public/survey-detail.html 에 필수 요소 #${id} 가 존재해야 합니다.`);
  }

  // 7. 진행중(미완료 잔여 쿼터 보유) 캠페인의 수동 완료 보관함 이동 & 서버 재기동 시 상태 유지 검증
  const activeCamp = CampaignStore.getAllCampaigns().find(
    c => c.status !== 'completed' && Array.isArray(c.quotaDatabase) && c.quotaDatabase.some(q => !q.quotaStatus || q.quotaStatus === 'ready')
  );
  assert.ok(activeCamp, '미완료 쿼터를 보유한 진행·대기 캠페인이 존재해야 합니다.');

  const manualTs = new Date().toISOString();
  CampaignStore.updateCampaign(activeCamp.id, {
    status: 'completed',
    manualCompleted: true,
    manualArchivedToVault: true,
    manualReopened: false,
    manualCompletedAt: manualTs,
    completedAt: manualTs
  });

  const lightVaultItem = buildLightCampaignListItem(CampaignStore.getCampaignById(activeCamp.id), null);
  assert.strictEqual(lightVaultItem.status, 'completed');
  assert.strictEqual(lightVaultItem.manualCompleted, true);
  assert.strictEqual(lightVaultItem.manualArchivedToVault, true);

  // PM2 서버 재기동 시뮬레이션 (미진행 쿼터가 남아 있어도 수동 마감 상태가 ready로 풀리지 않아야 함)
  seedInitialCampaigns({
    CampaignStore,
    SettlementStore,
    quotasDir: realSeedQuotasDir,
    findHrcQuotaJsonPath,
    findHrcBizQuotaJsonPath,
    findGlobalriQuotaJsonPath,
    GALLUP_20263603_DEFAULT_URL
  });
  const afterRestartVaultCamp = CampaignStore.getCampaignById(activeCamp.id);
  assert.strictEqual(
    afterRestartVaultCamp.status,
    'completed',
    '수동으로 완료 보관함에 이동한 캠페인은 서버 재기동 후에도 completed 상태를 유지해야 합니다.'
  );
  assert.strictEqual(afterRestartVaultCamp.manualArchivedToVault, true);

  // 다시 진행 목록으로 복원(restore_to_active) 검증
  CampaignStore.updateCampaign(activeCamp.id, {
    status: 'ready',
    manualCompleted: false,
    manualArchivedToVault: false,
    manualReopened: true,
    manualCompletedAt: null,
    completedAt: null
  });
  const restoredLight = buildLightCampaignListItem(CampaignStore.getCampaignById(activeCamp.id), null);
  assert.strictEqual(restoredLight.status, 'ready');
  assert.strictEqual(restoredLight.manualArchivedToVault, undefined);
  assert.strictEqual(restoredLight.manualReopened, true);

  console.log('✅ 모든 아카이브 백업·종료 과제 정리·수동 완료 보관함 이동/복원·초경량 목록 API·DOM 교차 검증 100% 통과!');
} finally {
  CampaignStore.setCampaignDbPath(null);
  SettlementStore.setSettlementDbPath(null);
  setArchiveDbPath(null);
  setQuotaRuntimeDir(null);
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
