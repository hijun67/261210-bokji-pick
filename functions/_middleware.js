// 보안 헤더와 기본 라우팅 처리
export async function onRequest({ request, next }) {
  const url = new URL(request.url);
  // 알 수 없는 API 경로는 JSON 404
  if (url.pathname.startsWith('/api/')) {
    const res = await next();
    if (res.status === 404) {
      return new Response(JSON.stringify({ ok: false, message: '없는 API 경로입니다.' }), {
        status: 404, headers: { 'Content-Type': 'application/json; charset=utf-8' },
      });
    }
    return res;
  }
  const res = await next();
  const headers = new Headers(res.headers);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('X-Frame-Options', 'SAMEORIGIN');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('Permissions-Policy', 'geolocation=(), microphone=(), camera=()');
  if (url.pathname.startsWith('/data/')) {
    headers.set('Cache-Control', 'public, max-age=600');
  }
  return new Response(res.body, { status: res.status, headers });
}
