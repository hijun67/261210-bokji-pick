import { json, clearSessionCookie, destroySession } from '../_lib.js';

export async function onRequestPost({ request, env }) {
  // 서버 세션 레코드도 지워, 쿠키가 남아 있어도 다시 쓸 수 없게 합니다.
  try { await destroySession(env, request); } catch { /* 무시 */ }
  return json({ ok: true }, 200, { 'Set-Cookie': clearSessionCookie() });
}
