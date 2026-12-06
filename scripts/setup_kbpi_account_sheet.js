/**
 * [KMAC 2027년 K-BPI] 신규 조사원 계정 탭(예: 6802000011999) 표준 시트 구성 및 배경변인(학력·직업·가구소득·결혼·가족·자녀·조사구·조사동) 자동 채움 CLI
 *
 * 사용법:
 *   node scripts/setup_kbpi_account_sheet.js 6802000011999
 */
import path from 'path';
import { fileURLToPath } from 'url';
import {
  KBPI_DEFAULT_SHEET_ID,
  KBPI_DEFAULT_SHEET_URL,
  formatAndSyncKbpiAccountTab
} from '../src/utils/kmac-kbpi-sheet-sync.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const quotasDir = path.resolve(__dirname, '..', 'data', 'quotas');

async function main() {
  const fs = await import('fs');
  const accountId = String(process.argv[2] || '6802000011999').trim();
  const scrapedJsonPath = process.argv[3] ? path.resolve(process.argv[3]) : null;
  let scrapedCapiRows = null;
  if (scrapedJsonPath && fs.existsSync(scrapedJsonPath)) {
    const parsed = JSON.parse(fs.readFileSync(scrapedJsonPath, 'utf-8'));
    scrapedCapiRows = Array.isArray(parsed) ? parsed : (parsed.rows || parsed.data || []);
    console.log(`📥 CAPI 스크랩 슬롯 ${scrapedCapiRows.length}건 로드 완료 (${scrapedJsonPath})`);
  }
  console.log(`🔄 K-BPI 구글시트 [${accountId}] 탭을 표준 58열 포맷(학력·직업·가구소득·결혼·가족·자녀·조사구·조사동 + 브랜드1~20)으로 구성 중...`);
  const res = await formatAndSyncKbpiAccountTab({
    sheetId: KBPI_DEFAULT_SHEET_ID,
    sheetUrl: KBPI_DEFAULT_SHEET_URL,
    accountId,
    scrapedCapiRows,
    maxSlots: 20,
    quotasDir,
    syncToGoogleSheet: true
  });
  const runtimeJsonPath = path.resolve(__dirname, '..', 'data', 'runtime', 'quotas', `quota_kmac_kbpi_${accountId}.json`);
  const seedJsonPath = path.join(quotasDir, `quota_kmac_kbpi_${accountId}.json`);
  if (fs.existsSync(runtimeJsonPath)) {
    fs.copyFileSync(runtimeJsonPath, seedJsonPath);
  }
  console.log('✅ 시트 구성 및 저장 완료:', {
    accountId: res.accountId,
    assignedCount: res.assignedCount,
    spareCount: res.spareCount,
    seedJsonPath,
    googleSyncResult: res.googleSyncResult
  });
}

main().catch(err => {
  console.error('❌ 실행 오류:', err);
  process.exit(1);
});
