// Cloudflare Pages Function — GET /api/partner/news
// 메인 목록에 들어가는 '추천 이슈'(뉴스픽 파트너스 pn=661) 네이티브 카드와
// 입장 게이트가 읽을 기사 목록.
// - m.newspic.kr 핫기사 HTML 을 읽어 제목·링크·이미지만 뽑습니다.
// - 링크에는 항상 본인 파트너 코드(pn=661)·추적 파라미터가 병합됩니다(_lib.js).
// - KV 마지막 성공본을 10분간 캐시로 쓰고, 수집이 실패하면 마지막 성공본을 그대로 돌려줍니다.
//   둘 다 없으면 빈 목록 → 화면에는 카드가 나오지 않을 뿐 사이트 기능은 그대로입니다.
import { NEWSPIC_PARTNER, parseNewspicHtml, toPartnerArticles } from './_lib.js';

const UA = 'BokjiPickBot/1.0 (+partner native cards; https://bokji-pick.pages.dev/about)';
const KV_KEY = 'partner:news:v1';
const FRESH_MS = 10 * 60 * 1000;

const json = (data, status = 200, maxAge = 300) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': `public, max-age=${maxAge}, s-maxage=${maxAge}`,
      'x-content-type-options': 'nosniff',
    },
  });

async function fetchHot(limit) {
  const res = await fetch('https://m.newspic.kr/', {
    headers: { 'User-Agent': UA, Accept: 'text/html', 'Accept-Language': 'ko-KR,ko;q=0.9' },
    cf: { cacheTtl: 300, cacheEverything: true },
  });
  if (!res.ok) throw new Error(`newspic ${res.status}`);
  const html = await res.text();
  if (!html || html.length < 500) throw new Error('newspic empty html');
  return parseNewspicHtml(html, { limit: Math.max(limit * 2, 12) });
}

async function remember(env, payload) {
  try {
    if (env && env.BOKJI_KV) await env.BOKJI_KV.put(KV_KEY, JSON.stringify(payload), { expirationTtl: 3600 });
  } catch { /* KV 쓰기 실패는 카드 노출에 영향이 없습니다. */ }
}

async function recall(env) {
  try {
    if (!env || !env.BOKJI_KV) return null;
    const raw = await env.BOKJI_KV.get(KV_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && Array.isArray(parsed.articles) && parsed.articles.length ? parsed : null;
  } catch {
    return null;
  }
}

export async function onRequestGet({ request, env }) {
  const url = new URL(request.url);
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 10, 1), 15);

  const cached = await recall(env);
  const fresh = cached && Date.now() - Number(cached.fetchedAtMs || 0) < FRESH_MS;
  if (fresh && cached.articles.length >= limit) {
    return json({ ok: true, articles: cached.articles.slice(0, limit), fetchedAt: cached.fetchedAt, source: 'cache', partner: NEWSPIC_PARTNER.pn }, 200, 300);
  }

  try {
    const list = await fetchHot(limit);
    const articles = toPartnerArticles(list, { limit });
    if (!articles.length) throw new Error('no articles parsed');
    const payload = { articles, fetchedAt: new Date().toISOString(), fetchedAtMs: Date.now() };
    await remember(env, payload);
    return json({ ok: true, articles, fetchedAt: payload.fetchedAt, source: 'live', partner: NEWSPIC_PARTNER.pn }, 200, 300);
  } catch (err) {
    const fallback = cached && cached.articles.length ? cached : null;
    if (fallback) {
      return json({
        ok: true,
        articles: fallback.articles.slice(0, limit),
        fetchedAt: fallback.fetchedAt,
        source: 'stale',
        partner: NEWSPIC_PARTNER.pn,
        warning: String(err?.message || err).slice(0, 120),
      }, 200, 60);
    }
    return json({
      ok: false,
      articles: [],
      source: 'error',
      partner: NEWSPIC_PARTNER.pn,
      warning: String(err?.message || err).slice(0, 120),
    }, 200, 30);
  }
}
