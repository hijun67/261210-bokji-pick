/* 복지픽 공용 로직 — 화면(app.js)과 테스트가 함께 쓰는 순수 함수들 */
export const MAJORS = { bokji: '복지', subsidy: '지원금 제도', housing: '주거·자산', life: '생활·돌봄' };

export const TAGS = {
  senior: '노인', newlywed: '신혼부부', youth: '청년', parenting: '육아', birth: '출산·임신',
  basic: '기초생활수급', nearpoor: '차상위', workincentive: '근로장려금', childincentive: '자녀장려금',
  farm: '농어촌', sme: '중소기업', smallbiz: '소상공인·자영업', livingfund: '생활안정자금',
  youthrent: '청년월세', youthsaving: '청년적금', youthhousing: '청년주거', newlywedhousing: '신혼부부주거',
  lowincomehousing: '저소득주거', job: '취업·훈련', medical: '의료·에너지', utility: '공공요금·교통·문화',
  family: '가족·돌봄', edu: '교육·장학', veteran: '국가보훈·군인', green: '친환경·생활',
};

export const TAG_GROUPS = [
  { name: '복지 · 세대별', tags: ['senior', 'newlywed', 'youth', 'parenting', 'birth'] },
  { name: '복지 · 소득별', tags: ['basic', 'nearpoor'] },
  { name: '복지 · 장려금', tags: ['workincentive', 'childincentive'] },
  { name: '지원금 · 업종', tags: ['farm', 'sme', 'smallbiz', 'livingfund'] },
  { name: '주거 · 자산', tags: ['youthrent', 'youthsaving', 'youthhousing', 'newlywedhousing', 'lowincomehousing'] },
  { name: '생활 · 돌봄', tags: ['job', 'medical', 'utility', 'family', 'edu', 'veteran', 'green'] },
];

export const STATUS_LABEL = { always: '상시', open: '신청 가능', closing: '마감 임박', closed: '마감' };

export const AGE_RANGE = { teen: [0, 18], youth: [19, 34], mid: [35, 49], senior50: [50, 64], senior: [65, 120] };

export const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const NORM = (s = '') => String(s).normalize('NFKC').toLowerCase()
  .replace(/[·･ㆍ・]/g, '·')
  .replace(/\s+/g, '');

/** 내 조건(profile)과 항목(item)을 대조해 참고 점수를 낸다. */
export function matchInfo(profile = {}, it) {
  let score = 0;
  const hits = [];
  const p = profile || {};
  const hasProfile = !!(p.age || p.region || (p.house && p.house.length) || p.income);
  if (!hasProfile) return { ok: false, score: 0, hits, hasProfile: false };

  const g = it.g || [];
  if (p.age) {
    const [plo, phi] = AGE_RANGE[p.age] || [0, 120];
    const ag = Array.isArray(it.ag) ? it.ag : null;
    const tagHit =
      (p.age === 'senior' && (g.includes('senior') || g.includes('basic') || g.includes('medical'))) ||
      (p.age === 'youth' && (g.includes('youth') || g.includes('youthhousing') || g.includes('youthrent') || g.includes('youthsaving'))) ||
      (p.age === 'mid' && (g.includes('job') || g.includes('livingfund'))) ||
      (p.age === 'teen' && g.includes('edu'));
    if (ag) {
      // 원문 자격의 연령 범위와 내 나이대가 겹치는지 직접 본다.
      const overlap = !(phi < ag[0] || plo > ag[1]);
      if (overlap) { score += 2; hits.push('연령'); }
    } else if (tagHit) {
      score += p.age === 'senior' || p.age === 'youth' ? 2 : 1;
      hits.push(p.age === 'senior' ? '연령(노인)' : '연령');
    }
    if (plo <= 34 && phi >= 19 && g.includes('newlywed')) { score += 1; hits.push('신혼부부'); }
  }
  if (p.region && (it.r === '전국' || String(it.r || '').includes(p.region))) { score += 1; hits.push('지역'); }
  if (p.income === 'basic' && g.includes('basic')) { score += 2; hits.push('기초생활'); }
  if (p.income === 'nearpoor' && (g.includes('nearpoor') || g.includes('basic'))) { score += 2; hits.push('차상위'); }
  const house = p.house || [];
  if (house.includes('single') && g.includes('lowincomehousing')) { score += 1; hits.push('1인가구'); }
  if (house.includes('newlywed') && g.includes('newlywed')) { score += 2; hits.push('신혼부부'); }
  if (house.includes('pregnant') && g.includes('birth')) { score += 2; hits.push('출산·임신'); }
  if (house.includes('child') && g.includes('parenting')) { score += 2; hits.push('육아'); }
  if (house.includes('student') && (g.includes('edu') || g.includes('youth'))) { score += 1; hits.push('학생'); }
  if (house.includes('smallbiz') && (g.includes('smallbiz') || g.includes('sme'))) { score += 2; hits.push('소상공인'); }
  if (house.includes('disabled') && (g.includes('family') || g.includes('medical'))) { score += 1; hits.push('돌봄'); }
  if (house.includes('veteran') && g.includes('veteran')) { score += 2; hits.push('보훈'); }
  if (house.includes('worker') && g.includes('workincentive')) { score += 2; hits.push('근로장려금'); }
  return { ok: score >= 2, score, hits, hasProfile: true };
}

/** 목록 필터. filters: {major, tags:Set, life, region, status, q} */
export function itemMatches(it, filters = {}, matchOnly = false, profile = {}) {
  const f = filters;
  if (f.major && f.major !== 'all' && !(it.m || []).includes(f.major)) return false;
  const tags = f.tags instanceof Set ? f.tags : new Set(f.tags || []);
  if (tags.size && ![...tags].every((t) => (it.g || []).includes(t))) return false;
  if (f.life && !(it.l || []).includes(f.life)) return false;
  if (f.region) {
    if (f.region === '전국') { if (it.r !== '전국') return false; }
    else if (!(it.r === '전국' || String(it.r || '').includes(f.region))) return false;
  }
  if (f.status) {
    if (f.status === 'open' && !(it.s === 'open' || it.s === 'closing')) return false;
    if (f.status !== 'open' && it.s !== f.status) return false;
  }
  if (f.q) {
    const hay = NORM(it.x || `${it.t} ${it.o} ${it.y} ${(it.g || []).map((g) => TAGS[g] || '').join(' ')}`);
    const words = NORM(f.q).split(/\s+/).filter(Boolean);
    if (!words.every((w) => hay.includes(w))) return false;
  }
  if (matchOnly && !matchInfo(profile, it).ok) return false;
  return true;
}

export function sortItems(list, filters = {}, profile = {}) {
  const arr = [...list];
  const q = NORM(filters.q || '');
  const titleHit = (it) => {
    if (!q) return 0;
    const t = NORM(it.t);
    if (t.includes(q)) return 2;
    return q.split(/\s+/).filter(Boolean).every((w) => t.includes(w)) ? 1 : 0;
  };
  if (filters.sort === 'closing') {
    arr.sort((a, b) => {
      const da = a.d == null ? 9999 : a.d;
      const db = b.d == null ? 9999 : b.d;
      return da - db || (b.v || 0) - (a.v || 0);
    });
  } else if (filters.sort === 'recent') {
    arr.sort((a, b) => (b.src === 'bizinfo' ? 1 : 0) - (a.src === 'bizinfo' ? 1 : 0) || (b.v || 0) - (a.v || 0));
  } else if (filters.sort === 'name') {
    arr.sort((a, b) => String(a.t).localeCompare(String(b.t), 'ko'));
  } else {
    // 추천순: 내 조건 점수 → 대표 제도 가중치 → 자료 성격(복지 안내책자·청년정책 우선)
    // → 신청 상태 → 조회수(로그) → 이름. 예전에는 가나다순으로 떨어져 첫 화면이
    // '3~5세 누리과정'처럼 낯선 제도로 시작했다.
    const SOURCE_WEIGHT = { guide: 3, youth: 2, bizinfo: 1 };
    const rank = (x) => (x.s === 'closing' ? 3 : x.s === 'open' ? 2 : x.s === 'always' ? 1 : 0);
    arr.sort((a, b) => {
      // 검색어가 있으면 제목에 들어 있는 항목을 먼저 보여 준다(본문만 언급한 항목보다 앞).
      const th = titleHit(b) - titleHit(a);
      if (th) return th;
      const ms = matchInfo(profile, b).score - matchInfo(profile, a).score;
      if (ms) return ms;
      const pop = (b.pop || 0) - (a.pop || 0);
      if (pop) return pop;
      const sw = (SOURCE_WEIGHT[b.src] || 0) - (SOURCE_WEIGHT[a.src] || 0);
      if (sw) return sw;
      const st = rank(b) - rank(a);
      if (st) return st;
      const v = Math.log1p(b.v || 0) - Math.log1p(a.v || 0);
      if (v) return v;
      return String(a.t).localeCompare(String(b.t), 'ko');
    });
  }
  return arr;
}

export function splitLines(text) {
  return String(text || '')
    .split(/\n+/)
    .filter((s) => !s.includes('[[표]]'))
    .map((s) => s.replace(/^[•·\-–\s]+/, '').trim())
    .filter((s) => s.length > 0 && !/^[-–—·•]$/.test(s));
}

export function ageFromTarget(t) {
  const range = String(t).match(/(?:만\s*)?(\d{1,2})\s*세?\s*[~～-]\s*(?:만\s*)?(\d{1,2})\s*세/);
  if (range) return [Number(range[1]), Number(range[2])];
  const under = String(t).match(/(?:만\s*)?(\d{1,2})\s*세\s*이하/);
  if (under) return [0, Number(under[1])];
  const over = String(t).match(/(?:만\s*)?(\d{1,2})\s*세\s*이상/);
  if (over) return [Number(over[1]), 120];
  return null;
}

/** 자격 요건 체크리스트: 연령·지역·소득을 구조로, 나머지는 원문 문장으로. */
export function buildChecks(profile = {}, it, d = {}) {
  const p = profile || {};
  const rows = [];
  const age = ageFromTarget(d.target);
  const targetLines = splitLines(d.target).slice(0, 7);
  const targetWhole = String(d.target || '').replace(/\s+/g, '').trim();
  const ageLabel = age
    ? (age[1] >= 120 ? `만 ${age[0]}세 이상` : age[0] <= 0 ? `만 ${age[1]}세 이하` : `만 ${age[0]}세 ~ 만 ${age[1]}세`)
    : '';
  const ageInText = !!(age && targetLines.length > 1 && targetLines.some((l) => l.includes(`${age[0]}세`) && (age[1] >= 120 || l.includes(`${age[1]}세`))));
  if (age && !ageInText) {
    let verdict = 'unknown';
    if (p.age) {
      const [lo, hi] = AGE_RANGE[p.age] || [0, 120];
      verdict = !(hi < age[0] || lo > age[1]) ? 'ok' : 'no';
    }
    rows.push({ label: `연령 요건: ${ageLabel}`, verdict });
  }
  if (it.r && it.r !== '전국') {
    const ok = p.region ? String(it.r).includes(p.region) : false;
    rows.push({ label: `지역 요건: ${it.r}`, verdict: p.region ? (ok ? 'ok' : 'no') : 'unknown' });
  }
  for (const line of targetLines) {
    if (/^연령|^지역/.test(line)) continue;
    // 자격 요건 전문이 한 줄뿐이면 위에 이미 보여 줬으므로 체크 항목으로 또 넣지 않는다.
    if (targetWhole && line.replace(/\s+/g, '') === targetWhole) continue;
    let verdict = 'unknown';
    if (/기초생활|수급/.test(line) && p.income) verdict = p.income === 'basic' ? 'ok' : 'no';
    if (/차상위/.test(line) && p.income) verdict = (p.income === 'nearpoor' || p.income === 'basic') ? 'ok' : 'no';
    const pct = line.match(/중위소득\s*(\d{2})\s*%/);
    if (pct && p.income) {
      const n = Number(pct[1]);
      verdict = p.income === 'basic' && n >= 32 ? 'ok' : p.income === 'nearpoor' && n >= 50 ? 'ok' : 'unknown';
    }
    if (ageInText && age && p.age) {
      const [lo, hi] = AGE_RANGE[p.age] || [0, 120];
      if (new RegExp(`만\\s*${age[0]}\\s*세`).test(line) && !(hi < age[0] || lo > age[1])) verdict = 'ok';
    }
    rows.push({ label: line, verdict });
  }
  // 같은 문장이 두 번 들어가지 않게 한다.
  const seen = new Set();
  return rows.filter((r) => {
    const key = r.label.replace(/\s+/g, ' ').trim();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function buildDocs(d = {}, it = {}) {
  const own = splitLines(d.documents);
  if (own.length) return { items: own.slice(0, 10), common: false, label: '원문 제출서류' };
  const fromMethod = splitLines(d.method).filter((l) => /서류|신청서|동의서|증명|등본/.test(l));
  if (fromMethod.length) return { items: fromMethod.slice(0, 8), common: false, label: '신청 시 서류' };
  const tags = it.g || [];
  // 장려금은 국세청 신청이라 사회보장급여 공통 서류가 맞지 않는다.
  if (tags.includes('workincentive') || tags.includes('childincentive')) {
    return {
      common: true,
      label: '장려금 신청 기본 서류',
      items: ['신분증', '신청인 명의 예금통장 사본', '소득·재산 확인서류(국세청 안내에 따라)'],
    };
  }
  const extra = [];
  if (tags.some((t) => ['lowincomehousing', 'youthrent', 'youthhousing', 'newlywedhousing'].includes(t))) extra.push('임대차계약서 사본(주거 지원)');
  if (tags.includes('edu')) extra.push('재학증명서·학자금 지원구간 통지서(교육·장학)');
  if (tags.includes('medical')) extra.push('진단서·진료비 영수증(의료 지원)');
  if (tags.some((t) => ['smallbiz', 'sme', 'farm'].includes(t))) extra.push('사업자등록증·매출 증빙(사업 지원)');
  return {
    common: true,
    label: '복지급여 신청 공통 서류',
    items: [
      '신분증(주민등록증·운전면허증 등)',
      '사회보장급여 제공(변경) 신청서',
      '소득·재산 신고서',
      '금융정보 등 제공 동의서',
      '지급받을 계좌 통장 사본',
      ...extra,
    ],
  };
}

/** 마감일이 기간 문자열 안에 있을 때만 .ics 본문을 만든다. */
export function icsFor(it, d = {}) {
  const text = String(d.periodText || it.p || '');
  const all = [...text.matchAll(/(\d{4}-\d{2}-\d{2})/g)];
  if (!all.length) return null;
  const date = all[all.length - 1][1].replace(/-/g, '');
  const stamp = new Date().toISOString().replace(/[-:.]/g, '').slice(0, 15) + 'Z';
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//BokjiPick//KO', 'BEGIN:VEVENT',
    `UID:${it.id}@bokji-pick`, `DTSTAMP:${stamp}`, `DTSTART;VALUE=DATE:${date}`,
    `SUMMARY:[복지픽] ${it.t} 신청 마감`, `DESCRIPTION:${(d.applyUrl || '').replace(/[,;]/g, ' ')}`,
    'BEGIN:VALARM', 'TRIGGER:-P3D', 'ACTION:DISPLAY', 'DESCRIPTION:신청 마감 3일 전', 'END:VALARM',
    'END:VEVENT', 'END:VCALENDAR',
  ].join('\r\n');
}
