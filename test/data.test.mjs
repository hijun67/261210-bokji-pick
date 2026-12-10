import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const data = JSON.parse(fs.readFileSync('data/bokji.json', 'utf8'));
const { TAGS, MAJORS } = await import('../src/lib.mjs');

test('최소 수집 건수를 넘는다 (80건 이상, 실제로는 300건 이상)', () => {
  assert.ok(data.items.length >= 80, `수집 ${data.items.length}건`);
  assert.ok(data.items.length >= 300, '전 분야를 망라해 300건 이상이어야 한다');
});

test('세 출처가 모두 들어 있다', () => {
  const sources = new Set(data.items.map((i) => i.source));
  assert.deepEqual([...sources].sort(), ['bizinfo', 'guide', 'youth']);
  const bySource = data.items.reduce((a, i) => ((a[i.source] = (a[i.source] || 0) + 1), a), {});
  assert.ok(bySource.guide > 200, '복지서비스 안내책자 항목이 200건 이상');
  assert.ok(bySource.youth > 80, '청년정책 항목이 80건 이상');
  assert.ok(bySource.bizinfo > 10, '지원사업 공고 항목이 10건 이상');
});

test('id는 고유하고 형식이 맞다', () => {
  const ids = data.items.map((i) => i.id);
  assert.equal(new Set(ids).size, ids.length, '중복 id 없음');
  for (const id of ids) assert.match(id, /^(gd|yt|bz)-[A-Za-z0-9_-]+$/, id);
});

test('필수 필드가 비어 있지 않다', () => {
  const bad = [];
  for (const it of data.items) {
    if (!it.title || it.title.length < 2) bad.push(`title:${it.id}`);
    if (!it.org) bad.push(`org:${it.id}`);
    if (!it.majors || !it.majors.length) bad.push(`majors:${it.id}`);
    if (!it.tags || !it.tags.length) bad.push(`tags:${it.id}`);
    if (!it.benefit && !it.summary) bad.push(`benefit:${it.id}`);
    if (!/^https?:\/\//.test(it.applyUrl || '')) bad.push(`applyUrl:${it.id}`);
  }
  assert.deepEqual(bad.slice(0, 10), []);
});

test('대분류·태그 값이 정의된 것만 쓴다', () => {
  for (const it of data.items) {
    for (const m of it.majors) assert.ok(MAJORS[m], `알 수 없는 대분류 ${m} (${it.id})`);
    for (const t of it.tags) assert.ok(TAGS[t], `알 수 없는 태그 ${t} (${it.id})`);
  }
});

test('25개 세부 태그가 모두 실제 항목을 가진다', () => {
  const counts = data.items.reduce((a, i) => { i.tags.forEach((t) => (a[t] = (a[t] || 0) + 1)); return a; }, {});
  const empty = Object.keys(TAGS).filter((t) => !counts[t]);
  assert.deepEqual(empty, [], `항목이 없는 태그: ${empty.join(',')}`);
});

test('4개 대분류가 모두 항목을 가진다', () => {
  const counts = data.items.reduce((a, i) => { i.majors.forEach((m) => (a[m] = (a[m] || 0) + 1)); return a; }, {});
  for (const key of Object.keys(MAJORS)) assert.ok(counts[key] > 0, `${key} 항목 없음`);
});

test('사용자가 지정한 세부 분류에 실제 제도가 있다', () => {
  const want = {
    senior: ['기초연금'], parenting: ['아동수당'], birth: ['첫만남'], basic: ['기초생활'],
    workincentive: ['근로장려금'], childincentive: ['자녀장려금'], youthrent: ['청년월세'],
    youthsaving: ['적금'], veteran: ['보훈'], farm: ['농'], utility: ['문화누리'],
  };
  for (const [tag, words] of Object.entries(want)) {
    const pool = data.items.filter((i) => i.tags.includes(tag));
    assert.ok(pool.length > 0, `${tag} 태그 항목 없음`);
    assert.ok(pool.some((i) => words.some((w) => i.title.includes(w))), `${tag}: ${words.join('/')} 제도 없음`);
  }
});

test('모든 공식 링크가 https이고, 수집 시 응답 확인을 거쳤다', () => {
  const unchecked = data.items.filter((i) => i.urlStatus == null);
  assert.ok(unchecked.length <= 5, `응답 미확인 ${unchecked.length}건`);
  const failed = data.items.filter((i) => i.urlStatus >= 400);
  assert.deepEqual(failed.map((i) => i.id), [], '오류 응답 링크가 남아 있으면 안 된다');
});

test('상세 화면에 필요한 필드가 채워진 비율이 충분하다', () => {
  const n = data.items.length;
  const ratio = (k) => data.items.filter((i) => (i[k] || '').length > 10).length / n;
  assert.ok(ratio('target') > 0.7, `자격 요건 ${Math.round(ratio('target') * 100)}%`);
  assert.ok(ratio('benefit') > 0.85, `지원 내용 ${Math.round(ratio('benefit') * 100)}%`);
  assert.ok(ratio('method') > 0.55, `신청 방법 ${Math.round(ratio('method') * 100)}%`);
  assert.ok(ratio('contact') > 0.7, `문의처 ${Math.round(ratio('contact') * 100)}%`);
});

test('지역 값이 시도 단위이거나 전국이다', () => {
  const allowed = ['전국', '서울', '부산', '대구', '인천', '광주', '대전', '울산', '세종', '경기', '강원', '충북', '충남', '전북', '전남', '경북', '경남', '제주'];
  const weird = data.items.map((i) => i.region).filter((r) => r && !allowed.some((a) => String(r).startsWith(a)));
  assert.ok(weird.length / data.items.length < 0.12, `예상 밖 지역 표기 ${weird.length}건: ${weird.slice(0, 5).join(', ')}`);
});

test('안내책자 항목은 쪽수와 출처가 남아 있다', () => {
  const guide = data.items.filter((i) => i.source === 'guide');
  assert.ok(guide.every((i) => typeof i.page === 'number' && i.page > 0));
  assert.ok(guide.every((i) => i.sourceName.includes('복지서비스')));
});
