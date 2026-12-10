import { json, cookie } from '../_lib.js';

export async function onRequestPost() {
  return json({ ok: true }, 200, { 'Set-Cookie': cookie('bp_session', '', { maxAge: 0 }) });
}
