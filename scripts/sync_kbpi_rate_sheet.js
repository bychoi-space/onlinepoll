/**
 * [KMAC 2027년 K-BPI] 구글 스프레드시트 [비중설정] 탭 초기화·업로드 및 150명 시트(5911000005645) 일괄 반영 CLI
 *
 * 사용법:
 * - node scripts/sync_kbpi_rate_sheet.js --push-rate-tab   # 현재 DB/기본 비중으로 구글시트 [비중설정] 탭 생성·갱신
 * - node scripts/sync_kbpi_rate_sheet.js --apply           # 구글시트 [비중설정] 탭의 있다/없다 비중을 읽어 5911000005645 탭 및 로컬 DB에 일괄 반영
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  KBPI_DEFAULT_SHEET_ID,
  KBPI_DEFAULT_SHEET_URL,
  KBPI_QUOTA_JSON_FILENAME,
  persistKbpiQuotaDatabase,
  pullKbpiSheetOverrides,
  syncKbpiUsageRateTabToGoogleSheet,
  applyKbpiUsageRateSheetAndSync
} from '../src/utils/kmac-kbpi-sheet-sync.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const seedQuotasDir = path.join(rootDir, 'data', 'quotas');
const runtimeQuotasDir = path.join(rootDir, 'data', 'runtime', 'quotas');

async function main() {
  const args = new Set(process.argv.slice(2));
  const seedJsonPath = path.join(seedQuotasDir, KBPI_QUOTA_JSON_FILENAME);
  const existingJson = fs.existsSync(seedJsonPath)
    ? JSON.parse(fs.readFileSync(seedJsonPath, 'utf-8'))
    : { data: [] };
  const initialDb = existingJson.data || [];
  const baseOverrides = existingJson.categoryRateOverrides || null;

  if (args.has('--apply')) {
    console.log('🔄 구글시트 [비중설정] 탭을 읽어 150명 시트(5911000005645) 및 로컬 쿼터 DB에 일괄 반영 중...');
    const res = await applyKbpiUsageRateSheetAndSync({
      quotaDatabase: initialDb,
      sheetId: KBPI_DEFAULT_SHEET_ID,
      sheetUrl: KBPI_DEFAULT_SHEET_URL,
      baseOverrides,
      quotasDir: seedQuotasDir,
      syncBackToGoogleSheet: true
    });
    if (fs.existsSync(runtimeQuotasDir)) {
      persistKbpiQuotaDatabase({
        quotaDatabase: res.quotaDatabase,
        quotasDir: runtimeQuotasDir,
        rateOverrides: res.rateOverrides
      });
    }
    console.log('✅ 반영 완료:', {
      rateSheetExists: res.rateSheetExists,
      customizedCategoriesCount: res.customizedCategories.length,
      customizedCategories: res.customizedCategories.slice(0, 15),
      rateAppliedStats: res.rateAppliedStats,
      respondentSyncRes: res.respondentSyncRes,
      rateTabSyncRes: res.rateTabSyncRes
    });
    return;
  }

  // 기본 (--push-rate-tab): 최신 5911000005645 시트 상태를 읽은 뒤 [비중설정] 탭 생성·갱신 및 로컬 XLSX 2번 시트 저장
  console.log('🔄 구글시트 최신 150명 상태를 확인하고 [비중설정] 탭을 생성·기록합니다...');
  const pulled = await pullKbpiSheetOverrides({
    quotaDatabase: initialDb,
    sheetId: KBPI_DEFAULT_SHEET_ID,
    baseOverrides,
    applyRateSheet: false,
    quotasDir: seedQuotasDir
  });
  const effectiveOverrides = (pulled.rateSheetExists && Object.keys(pulled.rateOverrides || {}).length > 0)
    ? pulled.rateOverrides
    : baseOverrides;

  persistKbpiQuotaDatabase({
    quotaDatabase: pulled.quotaDatabase,
    quotasDir: seedQuotasDir,
    rateOverrides: effectiveOverrides
  });
  if (fs.existsSync(runtimeQuotasDir)) {
    persistKbpiQuotaDatabase({
      quotaDatabase: pulled.quotaDatabase,
      quotasDir: runtimeQuotasDir,
      rateOverrides: effectiveOverrides
    });
  }

  const rateTabRes = await syncKbpiUsageRateTabToGoogleSheet({
    quotaDatabase: pulled.quotaDatabase,
    rateOverrides: effectiveOverrides,
    sheetUrl: KBPI_DEFAULT_SHEET_URL
  });
  console.log('✅ [비중설정] 시트 생성·기록 결과:', rateTabRes);
}

main().catch(err => {
  console.error('❌ 실행 오류:', err);
  process.exit(1);
});
