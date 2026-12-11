// 복지픽 구글·카카오 로그인 (OAuth 2.0 Authorization Code) — Pages Functions 내부 공용 모듈
//
// 흐름
//  1) /api/auth/google · /api/auth/kakao → CSRF 방지 state 를 HttpOnly 쿠키(bp_oauth_state, 10분)에 담고
//     제공자 로그인 화면으로 302.
//  2) /api/auth/google/callback · /api/auth/kakao/callback → state 검증 → code→토큰→프로필 →
//     복지픽 회원으로 저장(처음이면 회원가입) → 1시간(자정 상한) 세션 쿠키 발급 → `/?login=ok#mybox`.
//  3) 키가 없는 제공자는 화면으로 돌려보내 '로그인 키 등록 대기 중' 안내만 합니다(사이트는 그대로 동작).
import {
  b64u, cookie, createSession, json, randomBytes, readCookie, sessionCookieFor, syntheticLoginEmail, validEmail,
} from '../_lib.js';

export const STATE_COOKIE = 'bp_oauth_state';
const STATE_TTL = 60 * 10;
const PROVIDERS = ['google', 'kakao'];

export const CONFIG = {
  google: {
    label: '구글',
    idEnv: 'GOOGLE_CLIENT_ID',
    secretEnv: 'GOOGLE_CLIENT_SECRET',
    redirectEnv: 'GOOGLE_REDIRECT_URI',
    authEndpoint: 'https://accounts.google.com/o/oauth2/v2/auth',
    tokenEndpoint: 'https://oauth2.googleapis.com/token',
    userInfoEndpoint: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid email profile',
    secretRequired: true,
  },
  kakao: {
    label: '카카오',
    idEnv: 'KAKAO_CLIENT_ID',
    secretEnv: 'KAKAO_CLIENT_SECRET',
    redirectEnv: 'KAKAO_REDIRECT_URI',
    authEndpoint: 'https://kauth.kakao.com/oauth/authorize',
    tokenEndpoint: 'https://kauth.kakao.com/oauth/token',
    userInfoEndpoint: 'https://kapi.kakao.com/v2/user/me',
    scope: '',
    secretRequired: false,
  },
};

export function isProvider(provider) {
  return PROVIDERS.includes(String(provider || '').toLowerCase());
}

export function providerConfig(provider, env) {
  const conf = CONFIG[String(provider || '').toLowerCase()];
  if (!conf) return null;
  const clientId = String((env && env[conf.idEnv]) || '').trim();
  const clientSecret = String((env && env[conf.secretEnv]) || '').trim();
  return {
    ...conf,
    clientId,
    clientSecret,
    configured: Boolean(clientId && (clientSecret || !conf.secretRequired)),
  };
}

/** 화면이 로그인 버튼 상태를 정할 때 쓰는 공개 정보 — 비밀값은 담지 않습니다. */
export function providerStatus(env) {
  return {
    google: providerConfig('google', env).configured,
    kakao: providerConfig('kakao', env).configured,
    naver: false,
  };
}

export function callbackUri(request, provider, env) {
  const conf = providerConfig(provider, env);
  const fixed = conf && env && env[conf.redirectEnv];
  if (fixed) return String(fixed);
  return `${new URL(request.url).origin}/api/auth/${provider}/callback`;
}

function redirect(location, cookies) {
  const headers = new Headers({ location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  for (const c of cookies || []) headers.append('set-cookie', c);
  return new Response(null, { status: 302, headers });
}

function stateCookie(value, maxAge = STATE_TTL) {
  return cookie(STATE_COOKIE, encodeURIComponent(value), { maxAge });
}

function randomState() {
  return b64u.enc(randomBytes(16)).replace(/[^A-Za-z0-9_-]/g, '');
}

function wantsJson(request) {
  const url = new URL(request.url);
  return url.searchParams.get('format') === 'json' || /application\/json/i.test(request.headers.get('accept') || '');
}

function back(request, provider, reason) {
  const url = new URL('/', new URL(request.url).origin);
  url.searchParams.set('login', reason);
  url.searchParams.set('provider', provider);
  return redirect(url.toString(), [stateCookie('', 0)]);
}

/* ---------- 로그인 시작 ---------- */

export async function startOAuth({ request, env }, provider) {
  const p = String(provider || '').toLowerCase();
  if (!isProvider(p)) return json({ ok: false, message: '지원하지 않는 로그인 방식입니다.' }, 404);
  const conf = providerConfig(p, env);
  if (!conf.configured) {
    if (wantsJson(request)) {
      return json({
        ok: false,
        error: 'oauth_pending',
        provider: p,
        message: `${conf.label} 로그인 키가 아직 등록되지 않았습니다. 아이디·비밀번호로 로그인해 주세요.`,
      }, 503);
    }
    return redirect(`/?login=oauth_pending&provider=${p}`, []);
  }
  const state = randomState();
  const auth = new URL(conf.authEndpoint);
  auth.searchParams.set('response_type', 'code');
  auth.searchParams.set('client_id', conf.clientId);
  auth.searchParams.set('redirect_uri', callbackUri(request, p, env));
  auth.searchParams.set('state', state);
  if (conf.scope) auth.searchParams.set('scope', conf.scope);
  if (p === 'google') {
    auth.searchParams.set('access_type', 'online');
    auth.searchParams.set('prompt', 'select_account');
  }
  return redirect(auth.toString(), [stateCookie(`${state}.${p}`)]);
}

/* ---------- 콜백 ---------- */

async function exchangeToken(conf, provider, request, env, code) {
  const body = new URLSearchParams({
    grant_type: 'authorization_code',
    client_id: conf.clientId,
    redirect_uri: callbackUri(request, provider, env),
    code,
  });
  if (conf.clientSecret) body.set('client_secret', conf.clientSecret);
  const res = await fetch(conf.tokenEndpoint, {
    method: 'POST',
    headers: {
      'content-type': 'application/x-www-form-urlencoded;charset=utf-8',
      accept: 'application/json',
    },
    body: body.toString(),
  });
  if (!res.ok) {
    try {
      const detail = await res.json();
      if (detail && detail.access_token) return detail;
    } catch { /* JSON 이 아니면 실패로 처리 */ }
    return null;
  }
  const token = await res.json().catch(() => null);
  if (!token || !token.access_token) return null;
  return token;
}

function pickGoogleUser(info) {
  if (!info || !info.sub) return null;
  return { sub: String(info.sub), name: info.name || info.email || '', email: info.email || '', picture: info.picture || '' };
}

function pickKakaoUser(info) {
  if (!info || !info.id) return null;
  const account = info.kakao_account || {};
  const profile = account.profile || {};
  const properties = info.properties || {};
  return {
    sub: String(info.id),
    name: String(profile.nickname || properties.nickname || '').trim(),
    email: account.email || '',
    picture: profile.profile_image_url || properties.profile_image || '',
  };
}

const PICK = { google: pickGoogleUser, kakao: pickKakaoUser };

/**
 * 소셜 프로필 → 회원 레코드 저장.
 * - `social:<provider>:<sub>` 에 회원 id 를 남겨 다시 로그인해도 같은 회원입니다.
 * - 이메일이 같은 기존 회원이 있으면 그 회원에 소셜 로그인을 연결합니다.
 * - 이메일을 주지 않는 제공자(카카오 동의항목 미설정)는 내부용 키로 저장하고 화면에는 노출하지 않습니다.
 */
export async function upsertSocialUser(env, provider, profile, now = Date.now()) {
  const p = provider;
  const kv = env.BOKJI_KV;
  const existingUid = await kv.get(`social:${p}:${profile.sub}`);
  let loginEmail = '';
  let rec = null;

  if (existingUid) {
    loginEmail = (await kv.get(`uid:${existingUid}`)) || '';
    if (loginEmail) rec = JSON.parse((await kv.get(`user:${loginEmail}`)) || 'null');
  }
  const cleanEmail = String(profile.email || '').trim().toLowerCase();
  if (!rec && cleanEmail && validEmail(cleanEmail)) {
    const byEmail = JSON.parse((await kv.get(`user:${cleanEmail}`)) || 'null');
    if (byEmail) { rec = byEmail; loginEmail = cleanEmail; }
  }
  const name = String(profile.name || '').trim().slice(0, 20);
  const picture = /^https?:\/\//.test(String(profile.picture || '')) ? String(profile.picture).slice(0, 500) : '';

  if (rec) {
    rec = {
      ...rec,
      name: rec.name || name || (cleanEmail ? cleanEmail.split('@')[0] : `${p} 회원`),
      email: rec.email || cleanEmail,
      provider: rec.provider && rec.provider !== 'local' ? rec.provider : p,
      socialSub: profile.sub,
      picture: picture || rec.picture || '',
      updatedAt: new Date(now).toISOString(),
    };
  } else {
    loginEmail = cleanEmail && validEmail(cleanEmail) ? cleanEmail : syntheticLoginEmail(p, profile.sub);
    rec = {
      id: `u-${b64u.enc(randomBytes(9))}`,
      email: cleanEmail,
      name: name || (cleanEmail ? cleanEmail.split('@')[0] : `${p} 회원`),
      provider: p,
      socialSub: profile.sub,
      picture,
      createdAt: new Date(now).toISOString(),
    };
  }
  await kvPut(kv, `user:${loginEmail}`, rec);
  await kv.put(`uid:${rec.id}`, loginEmail);
  await kv.put(`social:${p}:${profile.sub}`, rec.id);
  return { rec, loginEmail, created: !existingUid };
}

async function kvPut(kv, key, value) {
  await kv.put(key, JSON.stringify(value));
}

export async function oauthCallback({ request, env }, provider) {
  const p = String(provider || '').toLowerCase();
  if (!isProvider(p)) return json({ ok: false, message: '지원하지 않는 로그인 방식입니다.' }, 404);
  const url = new URL(request.url);
  const conf = providerConfig(p, env);
  if (!conf.configured) return back(request, p, 'oauth_pending');
  if (url.searchParams.get('error')) return back(request, p, 'cancelled');

  const saved = decodeURIComponent(readCookie(request, STATE_COOKIE) || '');
  const dot = saved.lastIndexOf('.');
  const savedState = dot > 0 ? saved.slice(0, dot) : saved;
  const savedProvider = dot > 0 ? saved.slice(dot + 1) : '';
  const state = url.searchParams.get('state') || '';
  const code = url.searchParams.get('code') || '';
  if (!code) return back(request, p, 'missing_code');
  if (!state || !savedState || state !== savedState || (savedProvider && savedProvider !== p)) {
    return back(request, p, 'bad_state');
  }

  const token = await exchangeToken(conf, p, request, env, code).catch(() => null);
  if (!token) return back(request, p, 'token_failed');

  const info = await fetch(conf.userInfoEndpoint, {
    headers: { authorization: `Bearer ${token.access_token}`, accept: 'application/json' },
  }).then((res) => (res.ok ? res.json() : null)).catch(() => null);
  const profile = PICK[p](info);
  if (!profile) return back(request, p, 'userinfo_failed');

  let saved2;
  try {
    saved2 = await upsertSocialUser(env, p, profile);
  } catch {
    return back(request, p, 'signup_failed');
  }

  const { token: sessionToken, session } = await createSession(env, saved2.rec.id, { provider: p });
  const target = new URL('/', url.origin);
  target.searchParams.set('login', saved2.created ? 'joined' : 'ok');
  target.searchParams.set('provider', p);
  target.hash = 'mybox';
  return redirect(target.toString(), [
    sessionCookieFor(sessionToken, session),
    stateCookie('', 0),
  ]);
}

export function oauthLoginMessage(query) {
  const reason = String((query && query.login) || '');
  const provider = String((query && query.provider) || '');
  const label = (CONFIG[provider] && CONFIG[provider].label) || '소셜';
  const messages = {
    ok: `${label} 로그인으로 들어왔습니다. 뉴스픽 기사를 읽고 1시간 이용권을 받아 주세요.`,
    joined: `${label} 계정으로 회원가입이 끝났습니다. 뉴스픽 기사를 읽고 1시간 이용권을 받아 주세요.`,
    oauth_pending: `${label} 로그인 키가 아직 서버에 등록되지 않았습니다. 아이디·비밀번호로 로그인해 주세요.`,
    cancelled: `${label} 로그인을 취소했습니다.`,
    missing_code: `${label} 로그인 응답에 인증 코드가 없습니다.`,
    bad_state: '로그인 요청이 만료되었거나 다른 브라우저에서 시작되었습니다. 다시 시도해 주세요.',
    token_failed: `${label} 로그인 토큰을 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.`,
    userinfo_failed: `${label} 계정 정보를 받지 못했습니다.`,
    signup_failed: '회원 정보를 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
  };
  return messages[reason] || '';
}
