/**
 * 시드 쿼터(data/quotas/*, Git 추적 읽기전용 기준)와
 * 런타임 쿼터(data/runtime/quotas/*, Git 비추적 실시간 응답/상태 저장소) 분리 관리 서비스
 *
 * - 읽기(Read): 런타임 오버레이(`data/runtime/quotas/<fileName>`)가 존재하면 최우선 반환하고,
 *   없으면 시드 디렉터리(`data/quotas/<fileName>`)로 자동 폴백합니다 (기존 운영 데이터 100% 호환).
 * - 쓰기(Write): 실행 결과·셀 편집·상태 변경 등 모든 런타임 저장은 `data/runtime/quotas/`에만 원자적으로 기록하여,
 *   Git 추적 파일(`data/quotas/*`)이 더러워져 `git pull` 충돌이나 시드 덮어쓰기 사고가 발생하는 것을 원천 차단합니다.
 */
import fs from 'fs';
import path from 'path';
import { ROOT_DIR } from '../config/env.js';
import { writeJsonAtomicSync, writeBufferAtomicSync } from '../utils/atomic-file.js';

const defaultSeedQuotasDir = path.join(ROOT_DIR, 'data', 'quotas');
const defaultRuntimeQuotasDir = path.join(ROOT_DIR, 'data', 'runtime', 'quotas');

let customRuntimeQuotasDir = process.env.QUOTA_RUNTIME_DIR || null;

export function setQuotaRuntimeDir(dirPath = null) {
  customRuntimeQuotasDir = dirPath || null;
  if (dirPath) {
    process.env.QUOTA_RUNTIME_DIR = dirPath;
  } else {
    delete process.env.QUOTA_RUNTIME_DIR;
  }
}

export function getRuntimeQuotasDir(seedQuotasDir = defaultSeedQuotasDir) {
  if (customRuntimeQuotasDir) return customRuntimeQuotasDir;
  if (seedQuotasDir && path.resolve(seedQuotasDir) !== path.resolve(defaultSeedQuotasDir)) {
    return path.join(path.dirname(path.resolve(seedQuotasDir)), 'runtime', 'quotas');
  }
  return defaultRuntimeQuotasDir;
}

export function ensureRuntimeQuotasDir(seedQuotasDir = defaultSeedQuotasDir) {
  const dir = getRuntimeQuotasDir(seedQuotasDir);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

function sanitizeBaseName(fileName) {
  return path.basename(String(fileName || '').trim());
}

/**
 * 파일 읽기 경로 해석 (런타임 우선 -> 시드 폴백)
 */
export function resolveQuotaReadPath(fileNameOrAbsPath, seedQuotasDir = defaultSeedQuotasDir) {
  if (!fileNameOrAbsPath) return null;
  const raw = String(fileNameOrAbsPath).trim();
  const baseName = sanitizeBaseName(raw);
  if (!baseName) return null;

  const runtimeCandidate = path.join(getRuntimeQuotasDir(seedQuotasDir), baseName);
  if (fs.existsSync(runtimeCandidate)) {
    return runtimeCandidate;
  }

  if (path.isAbsolute(raw) && fs.existsSync(raw)) {
    return raw;
  }

  const seedCandidate = path.join(seedQuotasDir || defaultSeedQuotasDir, baseName);
  if (fs.existsSync(seedCandidate)) {
    return seedCandidate;
  }

  return seedCandidate;
}

/**
 * 파일 쓰기 경로 해석 (항상 Git 비추적 런타임 디렉터리 반환)
 */
export function resolveQuotaWritePath(fileNameOrAbsPath, seedQuotasDir = defaultSeedQuotasDir) {
  const baseName = sanitizeBaseName(fileNameOrAbsPath);
  if (!baseName) {
    throw new Error('유효하지 않은 쿼터 파일명입니다.');
  }
  const runtimeDir = ensureRuntimeQuotasDir(seedQuotasDir);
  return path.join(runtimeDir, baseName);
}

/**
 * 쿼터 파일 존재 여부 확인 (런타임 또는 시드)
 */
export function quotaFileExists(fileNameOrAbsPath, seedQuotasDir = defaultSeedQuotasDir) {
  const resolved = resolveQuotaReadPath(fileNameOrAbsPath, seedQuotasDir);
  return Boolean(resolved && fs.existsSync(resolved));
}

/**
 * 쿼터 JSON 파일 안전 읽기
 */
export function readQuotaJson(fileNameOrAbsPath, seedQuotasDir = defaultSeedQuotasDir) {
  const readPath = resolveQuotaReadPath(fileNameOrAbsPath, seedQuotasDir);
  if (!readPath || !fs.existsSync(readPath)) return null;
  const content = fs.readFileSync(readPath, 'utf-8');
  return JSON.parse(content);
}

/**
 * 쿼터 JSON 파일 런타임 원자적 저장 (Git 추적 시드 파일 오염 방지)
 */
export function writeQuotaJsonRuntime(fileNameOrAbsPath, payload, seedQuotasDir = defaultSeedQuotasDir) {
  const writePath = resolveQuotaWritePath(fileNameOrAbsPath, seedQuotasDir);
  writeJsonAtomicSync(writePath, payload);
  return writePath;
}

/**
 * 쿼터 Excel(.xlsx) 버퍼 런타임 원자적 저장
 */
export function writeQuotaExcelRuntime(fileNameOrAbsPath, buffer, seedQuotasDir = defaultSeedQuotasDir) {
  const writePath = resolveQuotaWritePath(fileNameOrAbsPath, seedQuotasDir);
  writeBufferAtomicSync(writePath, buffer);
  return writePath;
}

/**
 * 런타임 + 시드 디렉터리의 통합 파일 목록 반환 (동일 파일명은 런타임 오버레이 우선)
 */
export function listMergedQuotaFiles(seedQuotasDir = defaultSeedQuotasDir, extFilter = null) {
  const runtimeDir = getRuntimeQuotasDir(seedQuotasDir);
  const fileMap = new Map(); // baseName -> { fileName, fullPath, source: 'runtime' | 'seed', stat }

  const scanDir = (dir, source) => {
    if (!dir || !fs.existsSync(dir)) return;
    let names = [];
    try {
      names = fs.readdirSync(dir);
    } catch (_) {
      return;
    }
    for (const name of names) {
      if (name.includes('.tmp.')) continue;
      if (extFilter && !name.toLowerCase().endsWith(extFilter.toLowerCase())) continue;
      const fullPath = path.join(dir, name);
      try {
        const stat = fs.statSync(fullPath);
        if (!stat.isFile()) continue;
        fileMap.set(name, { fileName: name, fullPath, filePath: fullPath, source, stat, mtimeMs: stat.mtimeMs });
      } catch (_) {
        // ignore transient stat error
      }
    }
  };

  // 1) 시드 스캔 후 2) 런타임 오버레이로 덮어쓰기
  scanDir(seedQuotasDir, 'seed');
  scanDir(runtimeDir, 'runtime');

  return Array.from(fileMap.values());
}

/**
 * 런타임 쿼터 파일 삭제 (시드 원본도 삭제 요청 시 런타임 삭제 표시 마커 또는 삭제 처리)
 */
export function deleteQuotaFiles(baseJsonFileName, seedQuotasDir = defaultSeedQuotasDir) {
  const safeJson = sanitizeBaseName(baseJsonFileName);
  const safeXlsx = safeJson.replace(/\.json$/i, '.xlsx');
  const runtimeDir = getRuntimeQuotasDir(seedQuotasDir);

  let removed = false;
  for (const dir of [runtimeDir, seedQuotasDir]) {
    if (!dir) continue;
    for (const target of [safeJson, safeXlsx]) {
      const p = path.join(dir, target);
      if (fs.existsSync(p)) {
        fs.unlinkSync(p);
        removed = true;
      }
    }
  }
  return removed;
}
