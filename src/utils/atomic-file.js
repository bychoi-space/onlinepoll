/**
 * 원자적(Atomic) 파일 저장 유틸리티
 * - 동시 배치 가동(MAX_CONCURRENT_TASKS=2) 또는 API 동시 호출 시
 *   JSON / 바이너리 파일 부분 쓰기(Partial Write) 및 파싱 손상을 원천 방지합니다.
 * - Git 추적 시드 디렉터리(`data/quotas/`)에 대한 런타임 쓰기 요청을
 *   Git 비추적 런타임 오버레이(`data/runtime/quotas/`)로 자동 격리하여 배포 충돌을 방지합니다.
 */
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const rootDir = path.resolve(__dirname, '../..');
const seedQuotasDir = path.resolve(rootDir, 'data', 'quotas');
const defaultRuntimeQuotasDir = path.resolve(rootDir, 'data', 'runtime', 'quotas');

let atomicSeq = 0;

/**
 * Git 추적 시드 폴더(`data/quotas/`)를 향한 런타임 쓰기를 `data/runtime/quotas/`로 리다이렉트
 * (명시적 시드 빌드 스크립트 실행 시에는 `ALLOW_SEED_QUOTA_WRITE=1`로 직접 기록 가능)
 */
export function resolveSafeWriteTargetPath(targetPath) {
  const absTarget = path.resolve(targetPath);
  if (process.env.ALLOW_SEED_QUOTA_WRITE === '1') {
    return absTarget;
  }
  const relToSeed = path.relative(seedQuotasDir, absTarget);
  if (relToSeed && !relToSeed.startsWith('..') && !path.isAbsolute(relToSeed)) {
    const runtimeBase = process.env.QUOTA_RUNTIME_DIR
      ? path.resolve(process.env.QUOTA_RUNTIME_DIR)
      : defaultRuntimeQuotasDir;
    return path.join(runtimeBase, relToSeed);
  }
  return absTarget;
}

/**
 * 객체를 임시 파일(.tmp)에 기록한 뒤 대상 경로로 원자적 교체(renameSync)합니다.
 * @param {string} targetPath
 * @param {unknown} data
 * @param {number} [indent=2]
 */
export function writeJsonAtomicSync(targetPath, data, indent = 2) {
  const effectiveTarget = resolveSafeWriteTargetPath(targetPath);
  const dir = path.dirname(effectiveTarget);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const serialized = indent > 0 ? JSON.stringify(data, null, indent) : JSON.stringify(data);
  const tmpPath = `${effectiveTarget}.${process.pid}.${Date.now()}_${++atomicSeq}.tmp`;
  try {
    fs.writeFileSync(tmpPath, serialized, 'utf-8');
    fs.renameSync(tmpPath, effectiveTarget);
    return effectiveTarget;
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch (_) {
      // 임시파일 정리 실패는 무시하고 원본 에러 재전파
    }
    throw err;
  }
}

/**
 * 바이너리 버퍼(예: Excel .xlsx)를 임시 파일에 기록한 뒤 원자적 교체합니다.
 * @param {string} targetPath
 * @param {Buffer|Uint8Array} buffer
 */
export function writeBufferAtomicSync(targetPath, buffer) {
  const effectiveTarget = resolveSafeWriteTargetPath(targetPath);
  const dir = path.dirname(effectiveTarget);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  const tmpPath = `${effectiveTarget}.${process.pid}.${Date.now()}_${++atomicSeq}.tmp`;
  try {
    fs.writeFileSync(tmpPath, buffer);
    fs.renameSync(tmpPath, effectiveTarget);
    return effectiveTarget;
  } catch (err) {
    try {
      if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    } catch (_) {
      // ignore
    }
    throw err;
  }
}
