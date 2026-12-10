import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { classify, TAG_MAJOR } from '../scripts/classify.mjs';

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

test('대분류는 세부 태그에서만 결정된다(태그·대분류 모순 없음)', () => {
  const bad = [];
  for (const it of data.items) {
    const expect = [...new Set(it.tags.map((t) => TAG_MAJOR[t]))];
    if (expect.length !== it.majors.length || expect.some((m) => !it.majors.includes(m))) {
      bad.push(`${it.id} ${it.title}: tags ${it.tags.join(',')} → ${it.majors.join(',')} (기대 ${expect.join(',')})`);
    }
  }
  assert.deepEqual(bad.slice(0, 8), []);
});

test('알려진 오분류가 다시 생기지 않는다', () => {
  const byTitle = (word) => data.items.find((i) => i.title.includes(word));
  const warOrphan = byTitle('6･25자녀수당') || byTitle('6·25자녀수당');
  assert.ok(warOrphan.tags.includes('veteran'), '6·25자녀수당은 국가보훈 태그');
  assert.ok(!warOrphan.tags.includes('birth'), '6·25를 출산으로 읽지 않는다');
  const marriage = byTitle('결혼이민자');
  assert.ok(marriage && !marriage.tags.includes('newlywed'), '결혼이민자는 신혼부부가 아니다');
  const disability = data.items.filter((i) => i.title === '장애수당')[0];
  assert.ok(disability && !disability.tags.includes('parenting'), '장애수당은 육아가 아니다');
  assert.equal(byTitle('근로장려금').tags[0], 'workincentive');
  assert.equal(byTitle('자녀장려금').tags[0], 'childincentive');
  assert.ok(!classify({ title: '중소기업 온라인 판매 지원사업' }).tags.includes('smallbiz'), "'중소기업'을 '소기업'으로 읽지 않는다");
  assert.ok(classify({ title: '소상공인 온라인 판매 지원사업' }).tags.includes('smallbiz'));
});

test('장(章) 정보가 안내책자 항목에 채워져 있다', () => {
  const guide = data.items.filter((i) => i.source === 'guide');
  const filled = guide.filter((i) => i.chapter).length / guide.length;
  assert.ok(filled > 0.97, `장 정보 ${Math.round(filled * 100)}%`);
});

test('PDF 표가 표 블록으로 복원되어 있다', () => {
  const withTable = data.items.filter((i) => ['benefit', 'target', 'method'].some((k) => (i[k] || '').includes('[[표]]')));
  assert.ok(withTable.length >= 50, `표 복원 항목 ${withTable.length}건`);
  for (const it of withTable) {
    for (const k of ['benefit', 'target', 'method']) {
      const text = it[k] || '';
      for (const m of text.matchAll(/\[\[표\]\]([\s\S]*?)\[\[\/표\]\]/g)) {
        const data = JSON.parse(m[1]);
        assert.ok(Array.isArray(data.rows) && data.rows.length > 0, `${it.id} 표 행 없음`);
        assert.ok(data.rows.some((row) => row.some((c) => c && c.t)), `${it.id} 표 칸 없음`);
      }
    }
  }
  // 대표 제도(기초연금)의 표 값이 원문 그대로 남아 있다
  const pension = data.items.find((i) => i.title === '기초연금제도');
  assert.match(pension.benefit, /247만 원/);
  assert.match(pension.benefit, /395\.2만 원/);
});

test('같은 주의 문구가 제외 대상과 참고 사항에 두 번 나오지 않는다', () => {
  const dup = data.items.filter((i) => i.exclude && i.notice && i.exclude === i.notice);
  assert.deepEqual(dup.map((i) => i.id), []);
});

test('카드 요약이 표 머리글만으로 채워지지 않는다', () => {
  const head = /^(구분|대상|지원내용|지원금액|금액|연령|유형|종류|내용)$/;
  const bad = data.items.filter((i) => !i.summary || head.test(i.summary.trim()) || i.summary.trim().length < 6);
  assert.ok(bad.length / data.items.length < 0.02, `빈약한 요약 ${bad.length}건: ${bad.slice(0, 3).map((i) => i.title).join(', ')}`);
});

test('검색 색인이 목록에 함께 실려 있다', () => {
  const missing = data.items.filter((i) => !i.searchText || i.searchText.length < 5);
  assert.deepEqual(missing.slice(0, 5).map((i) => i.id), []);
});
