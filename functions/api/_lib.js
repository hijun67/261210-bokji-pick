// 복지픽 API 공통 모듈 (Pages Functions 내부용 — 라우팅되지 않음)
//
// 세션 정책 (2026-12-12)
//  - 로그인하면 세션은 `min(로그인 + 1시간, 다음 자정 24:00 KST)`까지만 유효합니다.
//  - 뉴스픽 기사 입장 게이트를 통과하면 '1시간 이용권'이 발급되고, 이용권도
//    `min(발급 + 1시간, 다음 자정 24:00 KST)`(그리고 세션 만료)까지입니다.
//  - KST 날짜가 바뀌면(자정) 이전 세션·이용권은 서버에서 자동으로 끊깁니다.
const enc = new TextEncoder();
const DAY_MS = 86400000;
const KST_OFFSET_MS = 9 * 3600 * 1000;

export const SESSION_COOKIE = 'bp_session';
export const TICKET_TTL_MS = 60 * 60 * 1000; // 1시간 이용권
export const KV_MIN_TTL = 60; // Cloudflare KV expirationTtl 최소값(초)

export function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
      ...extra,
    },
  });
}

export const b64u = {
  enc(bytes) {
    let s = '';
    const b = new Uint8Array(bytes);
    for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  },
  dec(str) {
    const s = atob(str.replace(/-/g, '+').replace(/_/g, '/'));
    const out = new Uint8Array(s.length);
    for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
    return out;
  },
};

export async function sha256Hex(text) {
  const d = await crypto.subtle.digest('SHA-256', enc.encode(text));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function randomBytes(n = 16) {
  const b = new Uint8Array(n);
  crypto.getRandomValues(b);
  return b;
}

/** PBKDF2-SHA256. salt 는 base64url 문자열. */
/** Workers Free 플랜의 CPU 한도(10ms) 안에서 동작하도록 반복 횟수를 낮춰 잡았다. */
export const PBKDF2_ITERATIONS = 12000;

export async function hashPassword(password, saltB64, iterations = PBKDF2_ITERATIONS) {
  const salt = b64u.dec(saltB64);
  const key = await crypto.subtle.importKey('raw', enc.encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256);
  return b64u.enc(new Uint8Array(bits));
}

export function timingSafeEqual(a, b) {
  const x = enc.encode(String(a || ''));
  const y = enc.encode(String(b || ''));
  if (x.length !== y.length) return false;
  let out = 0;
  for (let i = 0; i < x.length; i++) out |= x[i] ^ y[i];
  return out === 0;
}

/* ─────────────────────────── 한국 시간 · 자정 리셋 ─────────────────────────── */

/** 주어진 시각의 KST 날짜 키(YYYY-MM-DD) */
export function kstDate(now = Date.now()) {
  return new Date(now + KST_OFFSET_MS).toISOString().slice(0, 10);
}

/** 다음 자정(24:00 KST)의 epoch ms — 이 시각이 지나면 세션·이용권이 리셋됩니다. */
export function nextMidnightKst(now = Date.now()) {
  const shifted = now + KST_OFFSET_MS;
  const dayStart = Math.floor(shifted / DAY_MS) * DAY_MS;
  return dayStart + DAY_MS - KST_OFFSET_MS;
}

/** 로그인 세션 만료: min(지금 + 1시간, 다음 자정 KST) */
export function sessionExpiry(now = Date.now()) {
  return Math.min(now + TICKET_TTL_MS, nextMidnightKst(now));
}

/** 이용권 만료: min(지금 + 1시간, 다음 자정, 세션 만료) */
export function ticketExpiry(now, sessionExpiresAt) {
  const cap = Number(sessionExpiresAt) || 0;
  const base = Math.min(now + TICKET_TTL_MS, nextMidnightKst(now));
  return cap ? Math.min(base, cap) : base;
}

/**
 * 화면이 그대로 표시할 수 있는 이용권 상태.
 * active=false 면 '이용권 없음/만료'로 보고 게이트(또는 로그인)로 보냅니다.
 */
export function ticketState(session, now = Date.now()) {
  const resetAt = nextMidnightKst(now);
  const expiresAt = Number(session && session.ticketExpiresAt) || 0;
  const sessionExpiresAt = Number(session && session.expiresAt) || 0;
  const active = Boolean(expiresAt && now < expiresAt && (!sessionExpiresAt || now < sessionExpiresAt));
  return {
    active,
    issuedAt: session && session.ticketIssuedAt ? new Date(session.ticketIssuedAt).toISOString() : null,
    expiresAt: expiresAt ? new Date(expiresAt).toISOString() : null,
    remainingMs: active ? Math.max(0, expiresAt - now) : 0,
    resetAt: new Date(resetAt).toISOString(),
    resetDate: kstDate(resetAt),
    sessionExpiresAt: sessionExpiresAt ? new Date(sessionExpiresAt).toISOString() : null,
    kstDate: kstDate(now),
  };
}

/* ─────────────────────────── 세션 (KV 저장) ─────────────────────────── */

function sessionKey(token) {
  return sha256Hex(`sess:${token}`).then((h) => `sess:${h}`);
}

export async function createSession(env, uid, extra = {}, now = Date.now()) {
  const token = b64u.enc(randomBytes(32));
  const expiresAt = sessionExpiry(now);
  const rec = {
    uid,
    provider: extra.provider || 'local',
    createdAt: now,
    expiresAt,
    gateAt: null,
    ticketIssuedAt: null,
    ticketExpiresAt: null,
  };
  const ttl = Math.max(KV_MIN_TTL, Math.ceil((expiresAt - now) / 1000));
  await env.BOKJI_KV.put(await sessionKey(token), JSON.stringify(rec), { expirationTtl: ttl });
  return { token, session: rec };
}

/** 쿠키의 세션 토큰을 KV 레코드로 읽습니다. 만료됐으면 그 자리에서 지우고 null. */
export async function readSession(request, env, now = Date.now()) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return null;
  const key = await sessionKey(token);
  const raw = await env.BOKJI_KV.get(key);
  if (!raw) return null;
  let rec;
  try { rec = JSON.parse(raw); } catch { return null; }
  const expiresAt = Number(rec.expiresAt) || 0;
  if (!rec.uid || !expiresAt || now >= expiresAt) {
    try { await env.BOKJI_KV.delete(key); } catch { /* 만료 세션 정리 실패는 무시 */ }
    return null;
  }
  return { token, key, session: rec };
}

export async function saveSession(env, found, patch, now = Date.now()) {
  const next = { ...found.session, ...patch };
  const ttl = Math.max(KV_MIN_TTL, Math.ceil((Number(next.expiresAt) - now) / 1000));
  await env.BOKJI_KV.put(found.key, JSON.stringify(next), { expirationTtl: ttl });
  return next;
}

/** 뉴스픽 기사 읽고 입장 — 이용권 발급(재발급). 세션이 살아 있을 때만 됩니다. */
export async function issueTicket(env, found, now = Date.now()) {
  const expiresAt = ticketExpiry(now, found.session.expiresAt);
  const next = await saveSession(env, found, {
    gateAt: new Date(now).toISOString(),
    ticketIssuedAt: now,
    ticketExpiresAt: expiresAt,
  }, now);
  return ticketState(next, now);
}

export async function destroySession(env, request, now = Date.now()) {
  const token = readCookie(request, SESSION_COOKIE);
  if (!token) return;
  try { await env.BOKJI_KV.delete(await sessionKey(token)); } catch { /* 무시 */ }
}

export function sessionCookie(token, maxAge) {
  return `${SESSION_COOKIE}=${token}; Path=/; Max-Age=${Math.max(1, Math.floor(maxAge))}; HttpOnly; Secure; SameSite=Lax`;
}

/** 로그인 때 쿠키 수명 = 세션 만료까지 남은 초 */
export function sessionCookieFor(token, session, now = Date.now()) {
  return sessionCookie(token, Math.ceil((Number(session.expiresAt) - now) / 1000));
}

export function clearSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;
}

/* ─────────────────────────── 쿠키 · 요청 ─────────────────────────── */

export function cookie(name, value, { maxAge = 2592000, path = '/' } = {}) {
  return `${name}=${value}; Path=${path}; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
}

export function readCookie(request, name) {
  const header = request.headers.get('Cookie') || '';
  for (const part of header.split(';')) {
    const [k, ...rest] = part.trim().split('=');
    if (k === name) return rest.join('=');
  }
  return '';
}

export async function bodyJson(request) {
  try { return await request.json(); } catch { return null; }
}

export function validEmail(email) {
  return typeof email === 'string' && /^[^@\s]+@[^@\s]+\.[a-zA-Z]{2,}$/.test(email) && email.length <= 254;
}

export function userKey(email) {
  return `user:${email.trim().toLowerCase()}`;
}

/** 가입 이메일이 없는 소셜 계정의 저장 키 (화면에는 노출하지 않음) */
export function syntheticLoginEmail(provider, sub) {
  return `sns-${provider}-${sub}`.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 60) + '@bokji-pick.local';
}

export function publicUser(rec) {
  if (!rec) return null;
  const email = String(rec.email || '');
  return {
    id: rec.id,
    email: email.endsWith('@bokji-pick.local') ? '' : email,
    name: rec.name || (email ? email.split('@')[0] : '회원'),
    provider: rec.provider || 'local',
    picture: /^https:\/\//.test(String(rec.picture || '')) ? rec.picture : '',
    createdAt: rec.createdAt,
  };
}

/** 세션의 회원 레코드를 읽습니다. */
export async function userOfSession(env, session) {
  if (!session || !session.uid) return null;
  const loginEmail = await env.BOKJI_KV.get(`uid:${session.uid}`);
  if (!loginEmail) return null;
  const raw = await env.BOKJI_KV.get(`user:${loginEmail}`);
  if (!raw) return null;
  try { return JSON.parse(raw); } catch { return null; }
}

/** 간단한 요청 제한: 같은 IP·동작을 시간당 N회로 제한 */
export async function rateLimit(env, request, action, limit = 12) {
  if (!env.BOKJI_KV) return true;
  const ip = request.headers.get('CF-Connecting-IP') || 'local';
  const bucket = Math.floor(Date.now() / 3600000);
  const key = `rl:${action}:${ip}:${bucket}`;
  const cur = Number((await env.BOKJI_KV.get(key)) || 0);
  if (cur >= limit) return false;
  await env.BOKJI_KV.put(key, String(cur + 1), { expirationTtl: 3700 });
  return true;
}

export function ensureKV(env) {
  return env.BOKJI_KV ? null : json({ ok: false, message: '서버 저장소(KV)가 연결되지 않았습니다.' }, 503);
}
