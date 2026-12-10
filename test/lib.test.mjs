import test from 'node:test';
import assert from 'node:assert/strict';
import {
  esc, matchInfo, itemMatches, sortItems, buildChecks, buildDocs, icsFor, ageFromTarget, splitLines, TAGS, MAJORS,
} from '../src/lib.mjs';

const item = (over = {}) => ({
  id: 'yt-1', t: '청년월세 지원', o: '국토교통부', m: ['housing', 'bokji'], g: ['youthrent', 'youthhousing', 'youth'],
  l: ['청년'], r: '전국', s: 'open', d: 12, p: '2026-03-01 ~ 2026-05-31', y: '월 최대 20만 원', v: 100, src: 'youth',
  ...over,
});

test('esc 는 HTML 특수문자를 막는다', () => {
  assert.equal(esc('<b>"x" & \'y\'</b>'), '&lt;b&gt;&quot;x&quot; &amp; &#39;y&#39;&lt;/b&gt;');
});

test('matchInfo: 조건이 없으면 아무것도 부합 처리하지 않는다', () => {
  const r = matchInfo({}, item());
  assert.equal(r.ok, false);
  assert.equal(r.hasProfile, false);
});

test('matchInfo: 청년 + 전국 항목은 부합 가능으로 계산된다', () => {
  const r = matchInfo({ age: 'youth' }, item());
  assert.ok(r.score >= 1);
  assert.equal(r.hasProfile, true);
});

test('matchInfo: 기초생활 수급자는 수급 태그 항목에서 점수가 높다', () => {
  const basic = matchInfo({ income: 'basic' }, item({ g: ['basic'] }));
  const none = matchInfo({ income: 'general' }, item({ g: ['basic'] }));
  assert.ok(basic.score > none.score);
  assert.ok(basic.ok);
});

test('matchInfo: 소상공인 조건이 소상공인 제도와 연결된다', () => {
  const r = matchInfo({ house: ['smallbiz'] }, item({ g: ['smallbiz'] }));
  assert.ok(r.ok);
  assert.ok(r.hits.includes('소상공인'));
});

test('matchInfo: 지역이 다르면 지역 항목에서 점수를 주지 않는다', () => {
  const r = matchInfo({ region: '부산' }, item({ r: '서울', g: ['senior'] }));
  assert.ok(!r.hits.includes('지역'));
});

test('itemMatches: 대분류·태그·상태·검색어가 모두 걸린다', () => {
  const it = item();
  assert.ok(itemMatches(it, { major: 'housing', tags: new Set(['youthrent']) }));
  assert.ok(!itemMatches(it, { major: 'subsidy' }));
  assert.ok(!itemMatches(it, { tags: new Set(['senior']) }));
  assert.ok(itemMatches(it, { status: 'open' }));
  assert.ok(!itemMatches(it, { status: 'always' }));
  assert.ok(itemMatches(it, { q: '청년월세' }));
  assert.ok(!itemMatches(it, { q: '기초연금' }));
});

test('itemMatches: 지역 필터는 전국 항목을 항상 포함한다', () => {
  assert.ok(itemMatches(item(), { region: '서울' }));
  assert.ok(!itemMatches(item({ r: '부산' }), { region: '서울' }));
  assert.ok(itemMatches(item({ r: '부산' }), { region: '부산' }));
});

test('itemMatches: 내 조건 부합만 보기', () => {
  assert.ok(!itemMatches(item(), {}, true, {}));
  assert.ok(itemMatches(item(), {}, true, { age: 'youth', region: '서울' }));
});

test('sortItems: 마감임박순은 D-day 오름차순', () => {
  const list = [item({ id: 'a', d: 30 }), item({ id: 'b', d: 3 }), item({ id: 'c', d: null, s: 'always' })];
  const out = sortItems(list, { sort: 'closing' });
  assert.deepEqual(out.map((x) => x.id), ['b', 'a', 'c']);
});

test('sortItems: 이름순은 한국어 정렬', () => {
  const list = [item({ id: 'a', t: '다' }), item({ id: 'b', t: '가' })];
  assert.deepEqual(sortItems(list, { sort: 'name' }).map((x) => x.id), ['b', 'a']);
});

test('ageFromTarget 은 연령 표기를 읽는다', () => {
  assert.deepEqual(ageFromTarget('만 19세 ~ 만 34세 청년'), [19, 34]);
  assert.deepEqual(ageFromTarget('만 65세 이상'), [65, 120]);
  assert.deepEqual(ageFromTarget('만 6세 이하'), [0, 6]);
  assert.equal(ageFromTarget('연령 제한 없음'), null);
  assert.deepEqual(ageFromTarget('65세 이상 어르신'), [65, 120]);
  assert.deepEqual(ageFromTarget('19~34세 청년'), [19, 34]);
});

test('buildChecks 는 연령·지역을 내 조건과 대조한다', () => {
  const it = item({ r: '서울' });
  const rows = buildChecks({ age: 'youth', region: '서울' }, it, { target: '만 19세 ~ 만 34세\n서울 거주 무주택자' });
  const age = rows.find((r) => r.label.includes('만 19세'));
  const region = rows.find((r) => r.label.startsWith('지역'));
  assert.equal(age.verdict, 'ok');
  assert.equal(region.verdict, 'ok');
});

test('buildChecks 는 나이가 다르면 미해당으로 표시한다', () => {
  const rows = buildChecks({ age: 'senior' }, item(), { target: '만 19세 ~ 만 34세' });
  assert.equal(rows.find((r) => r.label.startsWith('연령')).verdict, 'no');
});

test('buildChecks 는 소득 기준 문장을 해석한다', () => {
  const rows = buildChecks({ income: 'nearpoor' }, item(), { target: '기준 중위소득 50% 이하 가구\n주민등록상 거주지 확인' });
  assert.equal(rows.find((r) => r.label.includes('중위소득')).verdict, 'ok');
});

test('buildDocs 는 원문 서류가 없으면 공통 서류로 안내한다', () => {
  const d = buildDocs({ method: '읍면동 주민센터에 신청' });
  assert.equal(d.common, true);
  assert.ok(d.items.length >= 4);
});

test('buildDocs 는 원문 서류 목록을 그대로 쓴다', () => {
  const d = buildDocs({ documents: '신분증\n임대차계약서' });
  assert.equal(d.common, false);
  assert.deepEqual(d.items, ['신분증', '임대차계약서']);
});

test('icsFor 는 마감일이 있을 때만 캘린더를 만든다', () => {
  const ics = icsFor(item(), { periodText: '2026-03-01 ~ 2026-05-31' });
  assert.ok(ics.includes('DTSTART;VALUE=DATE:20260531'));
  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.equal(icsFor(item(), { periodText: '상시' }), null);
});

test('splitLines 는 불릿을 정리한다', () => {
  assert.deepEqual(splitLines('• 하나\n- 둘\n\n· 셋'), ['하나', '둘', '셋']);
});

test('splitLines 는 표 블록을 체크 항목으로 만들지 않는다', () => {
  const rows = splitLines('• 신분증\n[[표]]{"rows":[]}[[/표]]\n통장 사본');
  assert.deepEqual(rows, ['신분증', '통장 사본']);
});

test('matchInfo 는 원문 연령 범위와 내 나이대를 직접 대조한다', () => {
  const youthItem = item({ ag: [19, 34] });
  assert.ok(matchInfo({ age: 'youth' }, youthItem).hits.includes('연령'));
  assert.ok(!matchInfo({ age: 'senior' }, youthItem).hits.includes('연령'));
  const seniorItem = item({ g: ['senior'], ag: [65, 120] });
  assert.ok(matchInfo({ age: 'senior' }, seniorItem).ok);
  assert.ok(!matchInfo({ age: 'youth' }, seniorItem).ok, '청년이 노인 제도에 부합하면 안 된다');
});

test('buildChecks 는 한 줄 자격 요건을 체크 항목으로 중복하지 않는다', () => {
  const rows = buildChecks({ age: 'senior' }, item(), { target: '65세 이상이며 소득인정액이 선정기준액 이하인 어르신' });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].label, '연령 요건: 만 65세 이상');
  assert.equal(rows[0].verdict, 'ok');
});

test('buildDocs 는 장려금에 복지급여 공통 서류를 붙이지 않는다', () => {
  const d = buildDocs({ method: '홈택스에서 신청' }, { g: ['workincentive'] });
  assert.equal(d.common, true);
  assert.match(d.label, /장려금/);
  assert.ok(!d.items.some((x) => x.includes('사회보장급여')));
});

test('buildDocs 는 주거 제도에 임대차계약서를 보강한다', () => {
  const d = buildDocs({}, { g: ['youthrent'] });
  assert.ok(d.items.some((x) => x.includes('임대차계약서')));
});

test('검색은 가운데점 표기 차이를 넘어 찾는다', () => {
  const a = item({ id: 'a', t: '6･25자녀수당' });
  const b = item({ id: 'b', t: '6·25자녀수당' });
  const filters = { q: '6·25자녀수당' };
  assert.ok(itemMatches(a, filters));
  assert.ok(itemMatches(b, filters));
});

test('검색 결과는 제목에 들어 있는 항목을 앞에 놓는다', () => {
  const byBody = item({ id: 'body', t: '국민내일배움카드제', pop: 90, x: '소상공인도 신청 가능' });
  const byTitle = item({ id: 'title', t: '소상공인 정책자금', pop: 10, x: '소상공인 정책자금' });
  const out = sortItems([byBody, byTitle], { q: '소상공인' }, {});
  assert.deepEqual(out.map((x) => x.id), ['title', 'body']);
});

test('태그 이름표가 25개다', () => {
  assert.equal(Object.keys(TAGS).length, 25);
  assert.equal(Object.keys(MAJORS).length, 4);
});
