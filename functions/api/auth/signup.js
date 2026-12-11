import { json, bodyJson, validEmail, userKey, hashPassword, randomBytes, b64u, createSession, sessionCookieFor, rateLimit, ensureKV, publicUser, PBKDF2_ITERATIONS } from '../_lib.js';

export async function onRequestPost({ request, env }) {
  try {
    const kvErr = ensureKV(env); if (kvErr) return kvErr;
    if (!(await rateLimit(env, request, 'signup', 8))) return json({ ok: false, message: '요청이 너무 많습니다. 잠시 후 다시 시도해 주세요.' }, 429);
    const body = await bodyJson(request);
    if (!body) return json({ ok: false, message: '잘못된 요청입니다.' }, 400);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const name = String(body.name || '').trim().slice(0, 20) || email.split('@')[0];
    if (!validEmail(email)) return json({ ok: false, message: '이메일 주소를 확인해 주세요.' }, 400);
    if (password.length < 8) return json({ ok: false, message: '비밀번호는 8자 이상이어야 합니다.' }, 400);

    const key = userKey(email);
    if (await env.BOKJI_KV.get(key)) return json({ ok: false, message: '이미 가입된 이메일입니다. 로그인해 주세요.' }, 409);

    const salt = b64u.enc(randomBytes(16));
    const hash = await hashPassword(password, salt);
    const rec = {
      id: `u-${b64u.enc(randomBytes(9))}`,
      email, name, salt, hash, iterations: PBKDF2_ITERATIONS,
      provider: 'local',
      createdAt: new Date().toISOString(),
    };
    await env.BOKJI_KV.put(key, JSON.stringify(rec));
    await env.BOKJI_KV.put(`uid:${rec.id}`, email);
    const { token, session } = await createSession(env, rec.id, { provider: 'local' });
    return json({ ok: true, user: publicUser(rec) }, 200, { 'Set-Cookie': sessionCookieFor(token, session) });
  } catch (e) {
    console.error('signup failed', e && e.message);
    return json({ ok: false, message: '가입 처리 중 오류가 발생했습니다.' }, 500);
  }
}
