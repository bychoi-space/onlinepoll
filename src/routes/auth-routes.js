/**
 * 시스템 접근 제어 미들웨어, 서버 세션 기반 패스코드 인증 API(폐기·만료·스푸핑 방어 포함) 및 실시간 SSE(/api/events, /api/logs) 라우트
 */
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { ROOT_DIR } from '../config/env.js';
import { writeJsonAtomicSync } from '../utils/atomic-file.js';
import { logger } from '../utils/logger.js';

const IS_DEFAULT_PASSWORD = !process.env.SYSTEM_ACCESS_PASSWORD;
const MASTER_PASSWORD = String(process.env.SYSTEM_ACCESS_PASSWORD || '2265').trim();
const AUTH_COOKIE_NAME = 'autosurvey_auth';
const TOKEN_SALT = process.env.AUTH_TOKEN_SALT || 'autosurvey_secure_salt_2026';
const TRUST_PROXY_ENABLED = process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true';

if (IS_DEFAULT_PASSWORD && process.env.NODE_ENV === 'production') {
  console.warn('⚠️ [보안 경고] SYSTEM_ACCESS_PASSWORD 환경변수가 설정되지 않아 기본 패스코드가 사용 중입니다. .env 설정을 권장합니다.');
}

// 패스코드 브루트포스 방어 (IP당 5분 내 최대 10회 실패 허용 + 메모리 상한 5,000개 보호)
const LOGIN_WINDOW_MS = 5 * 60 * 1000;
const MAX_LOGIN_FAILURES = 10;
const MAX_TRACKED_LOGIN_IPS = 5000;
const loginAttempts = new Map(); // ip -> { count, resetAt }

// 서버 측 폐기 가능한 세션 저장소 (PM2 재기동 시에도 로그인 유지하되 로그아웃 시 즉시 서버 폐기)
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const MAX_ACTIVE_SESSIONS = 200;
const defaultSessionsPath = path.join(ROOT_DIR, 'data', 'runtime', 'sessions.json');
let customSessionsPath = process.env.AUTH_SESSIONS_PATH || null;
let activeSessions = null; // Map<sessionId, { expiresAt, createdAt }>

export function setAuthSessionsPath(filePath = null) {
  customSessionsPath = filePath || null;
  activeSessions = null;
}

function getSessionsFilePath() {
  return customSessionsPath || defaultSessionsPath;
}

function loadSessionsMap() {
  if (activeSessions) return activeSessions;
  activeSessions = new Map();
  const fp = getSessionsFilePath();
  if (fs.existsSync(fp)) {
    try {
      const raw = JSON.parse(fs.readFileSync(fp, 'utf-8'));
      const now = Date.now();
      for (const [sid, meta] of Object.entries(raw || {})) {
        if (meta && meta.expiresAt > now) {
          activeSessions.set(sid, meta);
        }
      }
    } catch (_) {
      // 손상 시 빈 세션 맵으로 복구
    }
  }
  return activeSessions;
}

function persistSessionsMap() {
  const map = loadSessionsMap();
  const now = Date.now();
  const obj = {};
  for (const [sid, meta] of map.entries()) {
    if (meta && meta.expiresAt > now) {
      obj[sid] = meta;
    } else {
      map.delete(sid);
    }
  }
  try {
    writeJsonAtomicSync(getSessionsFilePath(), obj);
  } catch (err) {
    console.warn('[Auth] 세션 저장 경고:', err.message);
  }
}

function signSessionId(sessionId) {
  return crypto.createHmac('sha256', TOKEN_SALT).update(`sess:${sessionId}:${MASTER_PASSWORD}`).digest('hex');
}

export function createServerSessionToken() {
  const map = loadSessionsMap();
  const now = Date.now();
  // 만료 정리 및 상한 초과 시 가장 오래된 세션 제거
  for (const [k, v] of map.entries()) {
    if (!v || v.expiresAt <= now) map.delete(k);
  }
  while (map.size >= MAX_ACTIVE_SESSIONS) {
    const oldestKey = map.keys().next().value;
    if (!oldestKey) break;
    map.delete(oldestKey);
  }

  const sessionId = crypto.randomBytes(24).toString('hex');
  map.set(sessionId, { createdAt: now, expiresAt: now + SESSION_TTL_MS });
  persistSessionsMap();
  const sig = signSessionId(sessionId);
  return `s1.${sessionId}.${sig}`;
}

export function revokeServerSessionToken(token) {
  if (typeof token !== 'string' || !token.startsWith('s1.')) return false;
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const sessionId = parts[1];
  const map = loadSessionsMap();
  const existed = map.delete(sessionId);
  if (existed) persistSessionsMap();
  return existed;
}

function getClientIp(req) {
  if (TRUST_PROXY_ENABLED || req.app?.get?.('trust proxy')) {
    const xff = req.headers['x-forwarded-for'];
    if (typeof xff === 'string' && xff.trim()) {
      return xff.split(',')[0].trim();
    }
  }
  return req.socket?.remoteAddress || req.ip || 'unknown';
}

function isLoopbackRequest(req) {
  const addr = String(req.socket?.remoteAddress || '');
  return addr === '127.0.0.1' || addr === '::1' || addr === '::ffff:127.0.0.1';
}

function checkLoginRateLimit(ip) {
  const now = Date.now();
  for (const [k, v] of loginAttempts.entries()) {
    if (now > v.resetAt) loginAttempts.delete(k);
  }
  const entry = loginAttempts.get(ip);
  if (!entry) return { blocked: false, retrySec: 0 };
  if (entry.count >= MAX_LOGIN_FAILURES && now < entry.resetAt) {
    return {
      blocked: true,
      retrySec: Math.max(1, Math.ceil((entry.resetAt - now) / 1000))
    };
  }
  return { blocked: false, retrySec: 0 };
}

function recordLoginFailure(ip) {
  const now = Date.now();
  const prev = loginAttempts.get(ip);
  if (!prev || now > prev.resetAt) {
    while (loginAttempts.size >= MAX_TRACKED_LOGIN_IPS) {
      const oldestIp = loginAttempts.keys().next().value;
      if (!oldestIp) break;
      loginAttempts.delete(oldestIp);
    }
    loginAttempts.set(ip, { count: 1, resetAt: now + LOGIN_WINDOW_MS });
  } else {
    prev.count += 1;
  }
}

function generateLegacyHmacToken(password) {
  return crypto.createHmac('sha256', TOKEN_SALT).update(String(password).trim()).digest('hex');
}

const VALID_LEGACY_HMAC_TOKEN = generateLegacyHmacToken(MASTER_PASSWORD);
const VALID_LEGACY_HMAC_BUF = Buffer.from(VALID_LEGACY_HMAC_TOKEN, 'utf8');

function safeTimingEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string' || !a || !b) return false;
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

export function isValidAuthToken(candidate, req = null) {
  if (typeof candidate !== 'string' || !candidate) return false;

  // 1) 신규 서버 관리형 세션 토큰(`s1.<sessionId>.<hmac>`) 검증
  if (candidate.startsWith('s1.')) {
    const parts = candidate.split('.');
    if (parts.length !== 3) return false;
    const [, sessionId, sig] = parts;
    const expectedSig = signSessionId(sessionId);
    if (!safeTimingEqualStr(sig, expectedSig)) return false;

    const map = loadSessionsMap();
    const meta = map.get(sessionId);
    if (!meta) return false;
    if (Date.now() > meta.expiresAt) {
      map.delete(sessionId);
      persistSessionsMap();
      return false;
    }
    return true;
  }

  // 2) 로컬 루프백 관리 스크립트(`scripts/safe-pm2-restart.js`) 호환용 내부 HMAC 토큰
  if (req && isLoopbackRequest(req)) {
    const candidateBuf = Buffer.from(candidate, 'utf8');
    if (candidateBuf.length === VALID_LEGACY_HMAC_BUF.length && crypto.timingSafeEqual(candidateBuf, VALID_LEGACY_HMAC_BUF)) {
      return true;
    }
  }

  return false;
}

export function parseCookies(req) {
  const list = {};
  const cookieHeader = req.headers.cookie;
  if (!cookieHeader) return list;
  cookieHeader.split(';').forEach(cookie => {
    const parts = cookie.split('=');
    const name = parts.shift().trim();
    const rawVal = parts.join('=');
    let value = rawVal;
    try {
      value = decodeURIComponent(rawVal);
    } catch (_) {
      value = rawVal;
    }
    if (name) list[name] = value;
  });
  return list;
}

/**
 * 안전한 내부 상대경로(`?next=...`) 검증 (오픈 리다이렉트 원천 차단)
 */
function sanitizeNextPath(rawUrl = '') {
  const str = String(rawUrl || '').trim();
  if (!str || !str.startsWith('/') || str.startsWith('//') || str.startsWith('/login')) {
    return '';
  }
  return str;
}

export function authGate(req, res, next) {
  const p = req.path;

  // 1. 화이트리스트 (로그인 화면, 로그인 스크립트, 인증 API, 공개 정적 스타일/폰트/파비콘만 허용 — /reports/ 스크린샷은 제외!)
  const isProtectedReport = p === '/reports' || p.startsWith('/reports/');
  const isWhitelist =
    !isProtectedReport && (
      p === '/login.html' ||
      p === '/login.js' ||
      p === '/api/auth/login' ||
      p === '/api/auth/logout' ||
      p === '/api/auth/check' ||
      p === '/favicon.ico' ||
      /\.(css|png|jpg|jpeg|svg|woff|woff2|ttf|ico)$/i.test(p)
    );

  if (isWhitelist) {
    return next();
  }

  // 2. 인증 쿠키 검증
  const cookies = parseCookies(req);
  const token = cookies[AUTH_COOKIE_NAME];

  if (isValidAuthToken(token, req)) {
    return next();
  }

  // 3. 미인증 처리
  if (p.startsWith('/api/') || isProtectedReport) {
    return res.status(401).json({ error: '인증이 필요합니다.', requireAuth: true });
  }

  // 브라우저 페이지 요청 시 원래 목적지(`?next=...`)를 보존하여 로그인 게이트로 리다이렉트
  const nextTarget = sanitizeNextPath(req.originalUrl || req.url || '');
  const redirectUrl = nextTarget && nextTarget !== '/' && nextTarget !== '/index.html'
    ? `/login.html?next=${encodeURIComponent(nextTarget)}`
    : '/login.html';
  return res.redirect(redirectUrl);
}

export function registerAuthAndSseRoutes(app) {
  const handleSse = (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    logger.addClient(res, req.query.campaignId || null);
  };

  app.get('/api/events', handleSse);
  app.get('/api/logs', handleSse);

  app.post('/api/auth/login', (req, res) => {
    const ip = getClientIp(req);
    const limit = checkLoginRateLimit(ip);
    if (limit.blocked) {
      return res.status(429).json({
        success: false,
        error: `인증 실패 횟수가 초과되었습니다. ${limit.retrySec}초 후 다시 시도해 주세요.`
      });
    }

    const password = req.body?.password || req.body?.passcode;
    if (!password) {
      return res.status(400).json({ success: false, error: '비밀번호를 입력해 주세요.' });
    }

    if (safeTimingEqualStr(generateLegacyHmacToken(password), VALID_LEGACY_HMAC_TOKEN)) {
      loginAttempts.delete(ip);
      const sessionToken = createServerSessionToken();
      const maxAgeSec = 7 * 24 * 60 * 60; // 7일
      const isHttps = req.secure || (TRUST_PROXY_ENABLED && req.headers['x-forwarded-proto'] === 'https');
      const secureAttr = isHttps ? '; Secure' : '';
      res.setHeader('Set-Cookie', `${AUTH_COOKIE_NAME}=${sessionToken}; Path=/; Max-Age=${maxAgeSec}; HttpOnly; SameSite=Lax${secureAttr}`);
      logger.info('🔑 시스템 관리자 패스코드 인증 성공');
      return res.json({ success: true, message: '인증 성공' });
    }

    recordLoginFailure(ip);
    logger.warn('⚠️ 시스템 접근 패스코드 불일치 시도 감지');
    return res.status(401).json({ success: false, error: '패스코드가 일치하지 않습니다.' });
  });

  app.post('/api/auth/logout', (req, res) => {
    const cookies = parseCookies(req);
    const currentToken = cookies[AUTH_COOKIE_NAME];
    if (currentToken) {
      revokeServerSessionToken(currentToken);
    }
    res.setHeader('Set-Cookie', `${AUTH_COOKIE_NAME}=; Path=/; Max-Age=0; HttpOnly; SameSite=Lax`);
    logger.info('🔒 시스템 관리자 로그아웃 및 서버 세션 폐기 완료');
    return res.json({ success: true, message: '로그아웃되었습니다.' });
  });

  app.get('/api/auth/check', (req, res) => {
    const cookies = parseCookies(req);
    const token = cookies[AUTH_COOKIE_NAME];
    const authenticated = isValidAuthToken(token, req);
    res.json({ authenticated });
  });
}
