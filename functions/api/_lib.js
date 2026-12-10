// 복지픽 API 공통 모듈 (Pages Functions 내부용 — 라우팅되지 않음)
const enc = new TextEncoder();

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
  const x = enc.encode(a);
  const y = enc.encode(b);
  if (x.length !== y.length) return false;
  let out = 0;
  for (let i = 0; i < x.length; i++) out |= x[i] ^ y[i];
  return out === 0;
}

/**
 * 세션 서명 키. 환경변수 SESSION_SECRET 이 있으면 그것을, 없으면 KV에 한 번 만들어 둔
 * 무작위 키를 쓴다(운영자가 비밀 값을 직접 다루지 않아도 되게 하기 위함).
 */
async function secretOf(env) {
  if (env.SESSION_SECRET) return env.SESSION_SECRET;
  if (!env.BOKJI_KV) return 'bokji-pick-local-development-secret-change-me';
  let key = await env.BOKJI_KV.get('sys:sesskey');
  if (!key) {
    key = b64u.enc(randomBytes(32));
    await env.BOKJI_KV.put('sys:sesskey', key);
  }
  return key;
}

export async function hmac(msg, env) {
  const key = await crypto.subtle.importKey('raw', enc.encode(await secretOf(env)), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(msg));
  return b64u.enc(new Uint8Array(sig));
}

export async function makeSession(uid, env, days = 30) {
  const exp = Date.now() + days * 86400000;
  const payload = `${uid}.${exp}`;
  const sig = await hmac(payload, env);
  return { token: `${b64u.enc(enc.encode(payload))}.${sig}`, exp };
}

export async function readSession(request, env) {
  const raw = readCookie(request, 'bp_session');
  if (!raw || !raw.includes('.')) return null;
  const [body, sig] = raw.split('.');
  let payload;
  try { payload = new TextDecoder().decode(b64u.dec(body)); } catch { return null; }
  const expect = await hmac(payload, env);
  if (!timingSafeEqual(sig, expect)) return null;
  const [uid, exp] = payload.split('.');
  if (!uid || Number(exp) < Date.now()) return null;
  return { uid, exp: Number(exp) };
}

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

export function publicUser(rec) {
  return { id: rec.id, email: rec.email, name: rec.name, createdAt: rec.createdAt };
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
