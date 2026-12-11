import { json, readSession, ensureKV, publicUser, ticketState, userOfSession } from '../_lib.js';

// 지금 이용권 상태: active / 만료 시각 / 남은 시간 / 다음 자정 리셋 시각
export async function onRequestGet({ request, env }) {
  const kvErr = ensureKV(env); if (kvErr) return kvErr;
  const found = await readSession(request, env);
  if (!found) {
    return json({
      user: null,
      gatePassed: false,
      ticket: ticketState(null),
    }, 200);
  }
  const rec = await userOfSession(env, found.session);
  if (!rec) return json({ user: null, gatePassed: false, ticket: ticketState(null) }, 200);
  const ticket = ticketState(found.session);
  return json({
    user: publicUser(rec),
    gatePassed: ticket.active,
    ticket,
    sessionExpiresAt: new Date(found.session.expiresAt).toISOString(),
  }, 200);
}
