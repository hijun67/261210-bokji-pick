import test from 'node:test';
import assert from 'node:assert/strict';

// 메모리 KV (Cloudflare KV 흉내)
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

const env = () => ({ BOKJI_KV: makeKV(), SESSION_SECRET: 'test-secret' });

const { onRequestPost: signup } = await import('../functions/api/auth/signup.js');
const { onRequestPost: login } = await import('../functions/api/auth/login.js');
const { onRequestGet: me } = await import('../functions/api/auth/me.js');
const { onRequestGet: getState, onRequestPut: putState } = await import('../functions/api/me/state.js');

const post = (path, body, headers = {}) => new Request('https://x' + path, {
  method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body),
});

function ctx(request, e) { return { request, env: e }; }
function cookieOf(res) {
  const c = res.headers.get('Set-Cookie') || '';
  return c.split(';')[0];
}

test('회원가입 → 로그인 → 세션 확인 → 상태 저장이 이어진다', async () => {
  const e = env();
  const res = await signup(ctx(post('/api/auth/signup', { email: 'test@example.com', password: 'abcd1234', name: '테스터' }), e));
  assert.equal(res.status, 200);
  const body = await res.json();
  assert.equal(body.ok, true);
  assert.equal(body.user.email, 'test@example.com');
  assert.equal(body.user.name, '테스터');
  assert.ok(!('hash' in body.user), '해시는 응답에 포함하지 않는다');

  const cookie = cookieOf(res);
  assert.match(cookie, /^bp_session=/);

  // 저장된 레코드는 비밀번호 원문을 담지 않는다
  const rec = JSON.parse(e.BOKJI_KV.map.get('user:test@example.com'));
  assert.ok(rec.hash && rec.salt);
  assert.notEqual(rec.hash, 'abcd1234');

  const meRes = await me(ctx(new Request('https://x/api/auth/me', { headers: { Cookie: cookie } }), e));
  const meBody = await meRes.json();
  assert.equal(meBody.user.name, '테스터');

  // 상태 저장/조회
  const putRes = await putState({
    request: new Request('https://x/api/me/state', {
      method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ saved: ['gd-001'], applied: ['yt-1'], profile: { age: 'youth', region: '서울', house: ['student'], income: 'basic' }, docs: { 'gd-001': [0, 1] } }),
    }), env: e,
  });
  assert.equal(putRes.status, 200);

  const getRes = await getState(ctx(new Request('https://x/api/me/state', { headers: { Cookie: cookie } }), e));
  const state = await getRes.json();
  assert.deepEqual(state.saved, ['gd-001']);
  assert.deepEqual(state.applied, ['yt-1']);
  assert.deepEqual(state.profile, { age: 'youth', region: '서울', income: 'basic', house: ['student'] });
  assert.deepEqual(state.docs['gd-001'], [0, 1]);
});

test('같은 이메일로 다시 가입하면 409', async () => {
  const e = env();
  await signup(ctx(post('/api/auth/signup', { email: 'dup@example.com', password: 'abcd1234', name: 'a' }), e));
  const res = await signup(ctx(post('/api/auth/signup', { email: 'dup@example.com', password: 'abcd1234', name: 'b' }), e));
  assert.equal(res.status, 409);
});

test('잘못된 이메일·짧은 비밀번호는 400', async () => {
  const e = env();
  const bad = await signup(ctx(post('/api/auth/signup', { email: 'not-an-email', password: 'abcd1234' }), e));
  assert.equal(bad.status, 400);
  const short = await signup(ctx(post('/api/auth/signup', { email: 'a@b.co', password: '123' }), e));
  assert.equal(short.status, 400);
});

test('로그인 실패는 401, 성공하면 세션 쿠키를 준다', async () => {
  const e = env();
  await signup(ctx(post('/api/auth/signup', { email: 'login@example.com', password: 'abcd1234', name: '로그인' }), e));
  const wrong = await login(ctx(post('/api/auth/login', { email: 'login@example.com', password: 'wrongpass' }), e));
  assert.equal(wrong.status, 401);
  const ok = await login(ctx(post('/api/auth/login', { email: 'login@example.com', password: 'abcd1234' }), e));
  assert.equal(ok.status, 200);
  assert.match(cookieOf(ok), /^bp_session=/);
});

test('세션이 없으면 내 상태 API는 401', async () => {
  const e = env();
  const res = await getState(ctx(new Request('https://x/api/me/state'), e));
  assert.equal(res.status, 401);
  const put = await putState({ request: new Request('https://x/api/me/state', { method: 'PUT', body: '{}' }), env: e });
  assert.equal(put.status, 401);
});

test('위조된 세션 쿠키는 거부된다', async () => {
  const e = env();
  const res = await me(ctx(new Request('https://x/api/auth/me', { headers: { Cookie: 'bp_session=forged.value' } }), e));
  const body = await res.json();
  assert.equal(body.user, null);
});

test('상태 저장은 허용된 형태로만 정규화된다', async () => {
  const e = env();
  const s = await signup(ctx(post('/api/auth/signup', { email: 'norm@example.com', password: 'abcd1234', name: 'n' }), e));
  const cookie = cookieOf(s);
  const res = await putState({
    request: new Request('https://x/api/me/state', {
      method: 'PUT', headers: { Cookie: cookie, 'Content-Type': 'application/json' },
      body: JSON.stringify({ saved: ['a', 123, null], applied: 'not-array', docs: { k: [1, 'x', 2] }, profile: { age: 7, region: 'x'.repeat(50), house: ['ok', 5] } }),
    }), env: e,
  });
  const st = (await res.json()).state;
  assert.deepEqual(st.saved, ['a']);
  assert.deepEqual(st.applied, []);
  assert.deepEqual(st.docs.k, [1, 2]);
  assert.equal(st.profile.age, '');
  assert.equal(st.profile.region.length, 20);
  assert.deepEqual(st.profile.house, ['ok']);
});

test('KV 바인딩이 없으면 503', async () => {
  const res = await me(ctx(new Request('https://x/api/auth/me'), { SESSION_SECRET: 'x' }));
  assert.equal(res.status, 503);
});
