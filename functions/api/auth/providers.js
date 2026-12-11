import { json } from '../_lib.js';
import { providerStatus } from './_oauth.js';

// GET /api/auth/providers — 화면이 소셜 로그인 버튼 상태를 정할 때 쓰는 공개 정보 (키 유무만)
export async function onRequestGet({ env }) {
  return json({ ok: true, providers: providerStatus(env) });
}
