import { json, readSession, ensureKV, issueTicket, ticketState } from '../_lib.js';

// POST /api/auth/gate — 뉴스픽 파트너스 기사를 읽고 '입장'을 눌렀을 때 부르는 API.
// 로그인 세션이 있어야 하며, 성공하면 1시간 이용권(자정 상한)을 발급/재발급합니다.
export async function onRequestPost({ request, env }) {
  const kvErr = ensureKV(env); if (kvErr) return kvErr;
  const found = await readSession(request, env);
  if (!found) {
    return json({ ok: false, error: 'login_required', message: '로그인 후 뉴스픽 기사를 읽고 입장해 주세요.' }, 401);
  }
  const ticket = await issueTicket(env, found);
  return json({ ok: true, gatePassed: true, ticket }, 200);
}

// 같은 주소로 GET 이 오면 지금 상태만 알려 줍니다(부작용 없음).
export async function onRequestGet({ request, env }) {
  const kvErr = ensureKV(env); if (kvErr) return kvErr;
  const found = await readSession(request, env);
  if (!found) return json({ ok: false, gatePassed: false, ticket: ticketState(null) }, 401);
  const ticket = ticketState(found.session);
  return json({ ok: true, gatePassed: ticket.active, ticket }, 200);
}
