import { startOAuth } from './_oauth.js';

// GET /api/auth/google — 구글 로그인 시작
export const onRequestGet = (context) => startOAuth(context, 'google');
