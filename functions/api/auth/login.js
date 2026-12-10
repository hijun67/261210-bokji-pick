import { json, bodyJson, validEmail, userKey, hashPassword, timingSafeEqual, makeSession, cookie, rateLimit, ensureKV, publicUser } from '../_lib.js';

export async function onRequestPost({ request, env }) {
  try {
  const kvErr = ensureKV(env); if (kvErr) return kvErr;
  if (!(await rateLimit(env, request, 'login', 20))) return json({ ok: false, message: '로그인 시도가 너무 많습니다. 잠시 후 다시 시도해 주세요.' }, 429);
  const body = await bodyJson(request);
  if (!body) return json({ ok: false, message: '잘못된 요청입니다.' }, 400);
  const email = String(body.email || '').trim().toLowerCase();
  const password = String(body.password || '');
  if (!validEmail(email) || password.length < 1) return json({ ok: false, message: '이메일과 비밀번호를 입력해 주세요.' }, 400);

  const raw = await env.BOKJI_KV.get(userKey(email));
  if (!raw) return json({ ok: false, message: '이메일 또는 비밀번호가 일치하지 않습니다.' }, 401);
  const rec = JSON.parse(raw);
  const hash = await hashPassword(password, rec.salt, rec.iterations);
  if (!timingSafeEqual(hash, rec.hash)) return json({ ok: false, message: '이메일 또는 비밀번호가 일치하지 않습니다.' }, 401);

  const { token } = await makeSession(rec.id, env);
  return json({ ok: true, user: publicUser(rec) }, 200, { 'Set-Cookie': cookie('bp_session', token) });
  } catch (e) {
    console.error('login failed', e && e.message);
    return json({ ok: false, message: '로그인 처리 중 오류가 발생했습니다.' }, 500);
  }
}
