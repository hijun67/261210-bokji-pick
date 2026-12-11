import { oauthCallback } from '../_oauth.js';

// GET /api/auth/google/callback — 구글 로그인 콜백
export const onRequestGet = (context) => oauthCallback(context, 'google');
