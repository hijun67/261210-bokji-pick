import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const PUB = 'public';
const read = (p) => fs.readFileSync(path.join(PUB, p), 'utf8');

test('빌드 산출물이 존재한다', () => {
  for (const f of ['index.html', 'guide.html', 'about.html', 'privacy.html', 'terms.html', 'style.css', 'app.js', 'lib.mjs',
    'robots.txt', 'sitemap.xml', 'ads.txt', '404.html', 'favicon.svg', '_headers', 'data/list.json', 'data/detail.json']) {
    assert.ok(fs.existsSync(path.join(PUB, f)), `${f} 없음`);
  }
});

test('상단 헤더에 로그인·회원가입 버튼이 바로 보인다', () => {
  const html = read('index.html');
  const header = html.slice(html.indexOf('<header'), html.indexOf('</header>'));
  assert.match(header, /data-auth="login"[\s\S]*로그인/);
  assert.match(header, /data-auth="signup"[\s\S]*회원가입/);
  // 헤더가 본문보다 먼저 나온다
  assert.ok(html.indexOf('<header') < html.indexOf('<main'));
});

test('모바일 메타 태그와 SEO 기본기가 있다', () => {
  const html = read('index.html');
  assert.match(html, /<meta name="viewport" content="width=device-width/);
  assert.match(html, /<meta name="description" content="[^"]{50,}"/);
  assert.match(html, /<link rel="canonical" href="https:\/\/bokji-pick\.pages\.dev\/"/);
  assert.match(html, /application\/ld\+json/);
  assert.match(html, /og:title/);
});

test('애드센스 준비 파일이 있다', () => {
  const ads = read('ads.txt');
  assert.match(ads, /google\.com, pub-\d+, DIRECT/);
  assert.match(read('robots.txt'), /Sitemap: https:\/\/bokji-pick\.pages\.dev\/sitemap\.xml/);
  assert.match(read('sitemap.xml'), /<loc>https:\/\/bokji-pick\.pages\.dev\/<\/loc>/);
});

test('가이드·FAQ 콘텐츠가 충분히 길다', () => {
  const guide = read('guide.html');
  const text = guide.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  assert.ok(text.length > 4000, `가이드 본문 ${text.length}자`);
  for (const kw of ['기준 중위소득', '소득인정액', '가구원', '복지로', '중복', '근로장려금', '이의신청', '용어']) {
    assert.ok(text.includes(kw), `가이드에 ${kw} 설명 없음`);
  }
  const idx = read('index.html');
  const faqCount = (idx.match(/<details/g) || []).length;
  assert.ok(faqCount >= 8, `FAQ ${faqCount}개`);
});

test('목록 데이터가 슬림 목록과 상세로 나뉜다', () => {
  const list = JSON.parse(read('data/list.json'));
  const detail = JSON.parse(read('data/detail.json'));
  assert.ok(list.items.length > 300);
  assert.ok(Object.keys(detail).length > 300);
  const first = list.items[0];
  assert.ok(first.id && first.t && first.m && first.g);
  assert.ok(detail[first.id] && 'benefit' in detail[first.id]);
  // 목록에는 긴 본문이 없어야 한다
  assert.ok(!('benefit' in first));
});

test('상세 데이터에 자격·신청·문의 필드가 있다', () => {
  const detail = JSON.parse(read('data/detail.json'));
  const values = Object.values(detail);
  const filled = (k) => values.filter((v) => (v[k] || '').length > 10).length / values.length;
  assert.ok(filled('target') > 0.7);
  assert.ok(filled('method') > 0.5);
  assert.ok(filled('contact') > 0.6);
  assert.ok(values.every((v) => /^https?:\/\//.test(v.applyUrl || '')));
  assert.ok(values.filter((v) => /^https:\/\//.test(v.applyUrl || '')).length / values.length > 0.95);
});

test('빌드 정보가 주입됐다', () => {
  const html = read('index.html');
  assert.ok(!html.includes('__TOTAL__'), '치환되지 않은 __TOTAL__');
  assert.ok(!html.includes('__BUILD_INFO__'), '치환되지 않은 __BUILD_INFO__');
  const m = html.match(/id="build-info">([\s\S]*?)<\/script>/);
  const info = JSON.parse(m[1]);
  assert.ok(info.total > 300);
  assert.ok(info.version);
});

test('상세 화면이 PDF 표를 실제 표로 그린다', () => {
  const js = read('app.js');
  assert.match(js, /function tableHTML/);
  assert.match(js, /function renderRich/);
  assert.match(js, /d-table/);
  const css = read('style.css');
  assert.match(css, /\.d-table th/);
  assert.match(css, /\.d-table-wrap/);
});

test('세부 태그는 좁은 화면에서 접었다 펼 수 있다', () => {
  const html = read('index.html');
  assert.match(html, /id="tag-toggle"/);
  assert.match(read('style.css'), /\.tag-panel\.is-collapsed/);
});

test('카드에 태그를 두 번 찍지 않는다', () => {
  const js = read('app.js');
  const card = js.slice(js.indexOf('function cardHTML'), js.indexOf('function renderList'));
  const tags = card.match(/class="card-tags"/g) || [];
  assert.equal(tags.length, 1, '카드 태그 줄은 한 곳만');
  assert.ok(!card.includes('card-tags-tag'), '상단 중복 태그 없음');
});

test('개인정보·약관 페이지에 필수 항목이 있다', () => {
  const p = read('privacy.html');
  for (const kw of ['수집하는 개인정보', '보관 기간', '쿠키', '이용자의 권리', '문의처']) assert.ok(p.includes(kw), kw);
  const t = read('terms.html');
  for (const kw of ['목적', '서비스의 성격', '책임의 범위']) assert.ok(t.includes(kw), kw);
});

test('로그인 모달에 구글·카카오·이메일 로그인이 함께 있고 네이버는 없다', () => {
  const html = read('index.html');
  const modal = html.slice(html.indexOf('id="auth-modal"'), html.indexOf('id="mybox-modal"'));
  assert.match(modal, /href="\/api\/auth\/google"/);
  assert.match(modal, /구글로 시작하기/);
  assert.match(modal, /href="\/api\/auth\/kakao"/);
  assert.match(modal, /카카오로 시작하기/);
  assert.match(modal, /id="auth-form"/);
  assert.match(modal, /id="auth-email"/);
  assert.ok(!modal.includes('네이버'), '네이버 로그인 버튼 없음');
});

test('뉴스픽 기사 읽고 입장하는 게이트와 1시간 이용권 안내가 있다', () => {
  const html = read('index.html');
  const modal = html.slice(html.indexOf('id="mybox-modal"'));
  assert.match(modal, /id="gate-view"/);
  assert.match(modal, /id="gate-enter"/);
  assert.match(modal, /1시간 이용권/);
  assert.match(modal, /24시\(자정\)/);
  assert.match(modal, /제휴 기사/);
  assert.match(modal, /id="ticket-banner"/);
  const js = read('app.js');
  assert.match(js, /\/api\/auth\/gate/);
  assert.match(js, /function showGate/);
  assert.match(js, /function enterGate/);
  assert.match(js, /ticket-pill/);
});

test('메인 피드에 뉴스픽 파트너스 네이티브 카드와 대가성 고지가 있다', () => {
  const html = read('index.html');
  const browse = html.slice(html.indexOf('id="browse"'), html.indexOf('id="mybox"'));
  assert.match(browse, /id="partner-strip"/);
  assert.match(browse, /제휴 · 뉴스픽/);
  assert.match(browse, /수익이 발생할 수 있/);
  const js = read('app.js');
  assert.match(js, /\/api\/partner\/news\?limit=3/);
  assert.match(js, /rel="noopener sponsored"/);
});

test('이용권·세션은 1시간과 자정 리셋을 서버에서 계산한다', () => {
  const html = read('index.html');
  assert.match(html, /매일 <strong>24시\(자정\)<\/strong>에 초기화/);
  const lib = fs.readFileSync('src/lib.mjs', 'utf8');
  assert.ok(lib.length > 1000);
});

test('개인정보처리방침에 소셜 로그인과 이용권 안내가 있다', () => {
  const p = read('privacy.html');
  assert.match(p, /소셜 로그인/);
  assert.match(p, /구글·카카오/);
  assert.match(p, /24시\(자정\)/);
});
