import test from 'node:test';
import assert from 'node:assert/strict';

// ── 메모리 KV (Cloudflare KV 흉내, expirationTtl 은 무시) ──
function makeKV() {
  const map = new Map();
  return {
    map,
    async get(k) { return map.has(k) ? map.get(k) : null; },
    async put(k, v) { map.set(k, v); },
    async delete(k) { map.delete(k); },
    async list({ prefix = '' } = {}) { return { keys: [...map.keys()].filter((k) => k.startsWith(prefix)).map((name) => ({ name })) }; },
  };
}

const baseEnv = (extra = {}) => ({ BOKJI_KV: makeKV(), SESSION_SECRET: 'test-secret', ...extra });
const ctx = (request, env) => ({ request, env });
const post = (path, body, headers = {}) => new Request('https://bokji-pick.pages.dev' + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});
const cookieOf = (res) => (res.headers.get('Set-Cookie') || '').split(';')[0];

const lib = await import('../functions/api/_lib.js');
const { onRequestPost: signup } = await import('../functions/api/auth/signup.js');
const { onRequestPost: login } = await import('../functions/api/auth/login.js');
const { onRequestGet: me } = await import('../functions/api/auth/me.js');
const { onRequestPost: gatePost, onRequestGet: gateGet } = await import('../functions/api/auth/gate.js');
const { onRequestGet: providers } = await import('../functions/api/auth/providers.js');
const { onRequestGet: googleStart } = await import('../functions/api/auth/google.js');
const { onRequestGet: googleCallback } = await import('../functions/api/auth/google/callback.js');
const partner = await import('../functions/api/partner/_lib.js');

/* ────────────────── 자정(KST) · 1시간 계산 ────────────────── */

test('nextMidnightKst 는 한국 시간 24:00 을 정확히 가리킨다', () => {
  // 2026-12-12 23:59 KST = 14:59Z → 다음 자정은 2026-12-13 00:00 KST = 15:00Z
  assert.equal(new Date(lib.nextMidnightKst(Date.parse('2026-12-12T14:59:00Z'))).toISOString(), '2026-12-12T15:00:00.000Z');
  // 2026-12-12 00:00 KST = 2026-12-11 15:00Z → 다음 자정은 2026-12-12 15:00Z
  assert.equal(new Date(lib.nextMidnightKst(Date.parse('2026-12-11T15:00:00Z'))).toISOString(), '2026-12-12T15:00:00.000Z');
  // 2026-12-12 12:00 KST = 03:00Z → 다음 자정은 같은 날 15:00Z
  assert.equal(new Date(lib.nextMidnightKst(Date.parse('2026-12-12T03:00:00Z'))).toISOString(), '2026-12-12T15:00:00.000Z');
  assert.equal(lib.kstDate(Date.parse('2026-12-12T14:59:00Z')), '2026-12-12');
  assert.equal(lib.kstDate(Date.parse('2026-12-12T15:01:00Z')), '2026-12-13');
});

test('세션·이용권은 min(1시간, 다음 자정)에서 끝난다', () => {
  // 낮 12시(KST) 로그인 → 1시간
  const noon = Date.parse('2026-12-12T03:00:00Z');
  assert.equal(lib.sessionExpiry(noon) - noon, 60 * 60 * 1000);
  // 밤 23:30(KST) 로그인 → 남은 30분(자정까지)
  const late = Date.parse('2026-12-12T14:30:00Z');
  assert.equal(lib.sessionExpiry(late) - late, 30 * 60 * 1000);
  // 이용권도 같은 상한을 쓴다
  assert.equal(lib.ticketExpiry(late, lib.sessionExpiry(late)) - late, 30 * 60 * 1000);
  // 세션이 더 일찍 끝나면 그쪽이 상한
  assert.equal(lib.ticketExpiry(noon, noon + 5 * 60 * 1000) - noon, 5 * 60 * 1000);
});

test('자정이 지나면 이전 세션은 서버에서 즉시 무효가 된다', async () => {
  const env = baseEnv();
  const beforeMidnight = Date.parse('2026-12-12T14:40:00Z'); // 23:40 KST
  const { token, session } = await lib.createSession(env, 'u-test', { provider: 'local' }, beforeMidnight);
  const req = new Request('https://x/api/auth/me', { headers: { Cookie: `bp_session=${token}` } });
  const inside = await lib.readSession(req, env, beforeMidnight + 19 * 60 * 1000); // 23:59
  assert.ok(inside, '자정 전에는 유효');
  assert.equal(session.expiresAt, Date.parse('2026-12-12T15:00:00Z'));
  const after = await lib.readSession(req, env, Date.parse('2026-12-12T15:00:01Z')); // 00:00:01
  assert.equal(after, null, '자정이 지나면 만료');
});

test('이용권 상태는 남은 시간과 다음 리셋 시각을 준다', () => {
  const now = Date.parse('2026-12-12T03:10:00Z');
  const session = { expiresAt: now + 3600000, ticketIssuedAt: now, ticketExpiresAt: now + 1200000 };
  const t = lib.ticketState(session, now);
  assert.equal(t.active, true);
  assert.equal(t.remainingMs, 1200000);
  assert.equal(t.resetAt, '2026-12-12T15:00:00.000Z');
  assert.equal(lib.ticketState(session, now + 1200001).active, false);
  assert.equal(lib.ticketState(null, now).active, false);
});

/* ────────────────── 로그인 → 게이트 → 이용권 (API) ────────────────── */

test('로그인하면 게이트 미통과 상태이고, 게이트를 통과하면 1시간 이용권이 발급된다', async () => {
  const env = baseEnv();
  const s = await signup(ctx(post('/api/auth/signup', { email: 'ticket@example.com', password: 'abcd1234', name: '이용권' }), env));
  assert.equal(s.status, 200);
  const cookie = cookieOf(s);
  assert.match(cookie, /^bp_session=/);
  const setCookie = s.headers.get('Set-Cookie');
  assert.match(setCookie, /Max-Age=\d+/);
  assert.match(setCookie, /HttpOnly/);

  const before = await me(ctx(new Request('https://x/api/auth/me', { headers: { Cookie: cookie } }), env));
  const b = await before.json();
  assert.equal(b.user.name, '이용권');
  assert.equal(b.gatePassed, false);
  assert.equal(b.ticket.active, false);
  assert.ok(new Date(b.ticket.resetAt).getTime() > Date.now());

  const gate = await gatePost({ request: new Request('https://x/api/auth/gate', { method: 'POST', headers: { Cookie: cookie } }), env });
  assert.equal(gate.status, 200);
  const g = await gate.json();
  assert.equal(g.gatePassed, true);
  assert.equal(g.ticket.active, true);
  const remaining = new Date(g.ticket.expiresAt).getTime() - Date.now();
  assert.ok(remaining > 0 && remaining <= 3600 * 1000, `남은 ${remaining}ms`);

  const after = await me(ctx(new Request('https://x/api/auth/me', { headers: { Cookie: cookie } }), env));
  const a = await after.json();
  assert.equal(a.gatePassed, true);
  assert.equal(a.ticket.active, true);

  // 게이트를 다시 통과하면 이용권이 다시 1시간으로 늘어난다(재발급)
  const again = await gatePost({ request: new Request('https://x/api/auth/gate', { method: 'POST', headers: { Cookie: cookie } }), env });
  assert.equal(again.status, 200);
});

test('로그인하지 않으면 게이트는 401, GET 은 상태만 알려 준다', async () => {
  const env = baseEnv();
  const res = await gatePost({ request: new Request('https://x/api/auth/gate', { method: 'POST' }), env });
  assert.equal(res.status, 401);
  const g = await gateGet({ request: new Request('https://x/api/auth/gate'), env });
  assert.equal(g.status, 401);
  const body = await g.json();
  assert.equal(body.gatePassed, false);
});

test('가짜 세션 쿠키로는 게이트를 통과할 수 있다고 말하지 않는다', async () => {
  const env = baseEnv();
  const res = await gatePost({ request: new Request('https://x/api/auth/gate', { method: 'POST', headers: { Cookie: 'bp_session=forged' } }), env });
  assert.equal(res.status, 401);
});

test('로그아웃하면 세션 레코드가 지워져 같은 쿠키를 다시 쓸 수 없다', async () => {
  const { onRequestPost: logout } = await import('../functions/api/auth/logout.js');
  const env = baseEnv();
  const s = await signup(ctx(post('/api/auth/signup', { email: 'bye@example.com', password: 'abcd1234', name: 'b' }), env));
  const cookie = cookieOf(s);
  await logout({ request: new Request('https://x/api/auth/logout', { method: 'POST', headers: { Cookie: cookie } }), env });
  const res = await me(ctx(new Request('https://x/api/auth/me', { headers: { Cookie: cookie } }), env));
  assert.equal((await res.json()).user, null);
});

/* ────────────────── OAuth (구글·카카오) ────────────────── */

test('providers 는 구글·카카오 키 유무를 알려 주고 네이버는 없다', async () => {
  const none = await (await providers({ env: baseEnv() })).json();
  assert.deepEqual(none.providers, { google: false, kakao: false, naver: false });
  const on = await (await providers({
    env: baseEnv({ GOOGLE_CLIENT_ID: 'g-id', GOOGLE_CLIENT_SECRET: 'g-secret', KAKAO_CLIENT_ID: 'k-id' }),
  })).json();
  assert.deepEqual(on.providers, { google: true, kakao: true, naver: false });
});

test('키가 없으면 소셜 로그인은 대기 안내로 돌려보낸다', async () => {
  const env = baseEnv();
  const res = await googleStart({ request: new Request('https://bokji-pick.pages.dev/api/auth/google'), env });
  assert.equal(res.status, 302);
  assert.match(res.headers.get('location'), /login=oauth_pending/);
  const jsonRes = await googleStart({ request: new Request('https://bokji-pick.pages.dev/api/auth/google?format=json'), env });
  assert.equal(jsonRes.status, 503);
});

test('키가 있으면 제공자 화면으로 state 와 콜백 주소를 붙여 보낸다', async () => {
  const env = baseEnv({ GOOGLE_CLIENT_ID: 'g-id', GOOGLE_CLIENT_SECRET: 'g-secret' });
  const res = await googleStart({ request: new Request('https://bokji-pick.pages.dev/api/auth/google'), env });
  assert.equal(res.status, 302);
  const url = new URL(res.headers.get('location'));
  assert.equal(url.origin + url.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  assert.equal(url.searchParams.get('client_id'), 'g-id');
  assert.equal(url.searchParams.get('redirect_uri'), 'https://bokji-pick.pages.dev/api/auth/google/callback');
  assert.ok(url.searchParams.get('state'));
  assert.match(res.headers.get('Set-Cookie'), /bp_oauth_state=/);
});

test('콜백 state 가 다르면 로그인시키지 않는다', async () => {
  const env = baseEnv({ GOOGLE_CLIENT_ID: 'g-id', GOOGLE_CLIENT_SECRET: 'g-secret' });
  const res = await googleCallback({
    request: new Request('https://bokji-pick.pages.dev/api/auth/google/callback?code=abc&state=wrong', {
      headers: { Cookie: 'bp_oauth_state=right.google' },
    }),
    env,
  });
  assert.equal(res.status, 302);
  assert.match(res.headers.get('location'), /login=bad_state/);
});

test('구글 콜백: 토큰·프로필을 받아 회원을 만들고 세션을 준다', async () => {
  const env = baseEnv({ GOOGLE_CLIENT_ID: 'g-id', GOOGLE_CLIENT_SECRET: 'g-secret' });
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes('oauth2.googleapis.com')) {
      return new Response(JSON.stringify({ access_token: 'at' }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    if (String(url).includes('userinfo')) {
      return new Response(JSON.stringify({ sub: 'google-sub-1', name: '한일 전', email: 'social@example.com', picture: 'https://x/p.png' }), {
        status: 200, headers: { 'content-type': 'application/json' },
      });
    }
    throw new Error(`unexpected fetch ${url}`);
  };
  try {
    const res = await googleCallback({
      request: new Request('https://bokji-pick.pages.dev/api/auth/google/callback?code=abc&state=st1', {
        headers: { Cookie: 'bp_oauth_state=st1.google' },
      }),
      env,
    });
    assert.equal(res.status, 302);
    assert.match(res.headers.get('location'), /login=joined/);
    assert.match(res.headers.get('location'), /provider=google/);
    const cookie = (res.headers.get('Set-Cookie') || '').split(';')[0];
    assert.match(cookie, /^bp_session=/);

    const meRes = await me(ctx(new Request('https://x/api/auth/me', { headers: { Cookie: cookie } }), env));
    const body = await meRes.json();
    assert.equal(body.user.name, '한일 전');
    assert.equal(body.user.provider, 'google');
    assert.equal(body.gatePassed, false);

    // 같은 구글 계정으로 다시 로그인하면 같은 회원(중복 가입 없음)
    const again = await googleCallback({
      request: new Request('https://bokji-pick.pages.dev/api/auth/google/callback?code=abc&state=st2', {
        headers: { Cookie: 'bp_oauth_state=st2.google' },
      }),
      env,
    });
    assert.match(again.headers.get('location'), /login=ok/);
    const socialKey = [...env.BOKJI_KV.map.keys()].filter((k) => k.startsWith('social:google:'));
    assert.equal(socialKey.length, 1);
  } finally {
    globalThis.fetch = realFetch;
  }
});

/* ────────────────── 뉴스픽 파트너스(pn=661) ────────────────── */

test('파트너 링크는 원문 pn 을 661 로 덮어쓴다', () => {
  const url = partner.mergePartnerUrl('https://m.newspic.kr/view.html?nid=123&pn=999');
  const u = new URL(url);
  assert.equal(u.searchParams.get('pn'), '661');
  assert.equal(u.searchParams.get('lcp'), partner.NEWSPIC_PARTNER.lcp);
  assert.equal(u.searchParams.get('cp'), partner.NEWSPIC_PARTNER.cp);
  assert.equal(u.searchParams.get('nid'), '123');
  // 뉴스픽이 아니면 그대로 둔다
  assert.equal(partner.mergePartnerUrl('https://example.com/a?pn=1'), 'https://example.com/a?pn=1');
});

test('파트너 기사 목록은 뉴스픽 링크만 남기고 중복을 제거한다', () => {
  const list = partner.toPartnerArticles([
    { title: '경제 기사 제목 하나입니다', link: 'https://m.newspic.kr/view.html?nid=1&pn=77' },
    { title: '같은 기사 중복 제목입니다', link: 'https://m.newspic.kr/view.html?nid=1&pn=77' },
    { title: '짧음', link: 'https://m.newspic.kr/view.html?nid=2' },
    { title: '다른 사이트 기사 제목입니다', link: 'https://example.com/view.html?nid=3' },
  ], { limit: 5 });
  assert.equal(list.length, 1);
  assert.equal(list[0].nid, '1');
  assert.match(list[0].url, /pn=661/);
  assert.equal(list[0].source, '뉴스픽');
});
