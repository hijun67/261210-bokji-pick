import { oauthCallback } from '../_oauth.js';

// GET /api/auth/kakao/callback — 카카오 로그인 콜백
export const onRequestGet = (context) => oauthCallback(context, 'kakao');
