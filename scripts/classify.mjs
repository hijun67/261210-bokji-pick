// 복지픽 분류기 — 제목·본문·장(章) 근거로 25개 세부 태그와 4개 대분류를 정한다.
//
// 원칙
//  * 제목에서 먼저 찾는다(정확도가 높다). 본문은 제목에서 못 찾은 경우에만,
//    아주 분명한 표현(예: "기초생활보장 수급자")으로만 보강한다.
//  * 태그와 대분류는 한 곳(MAJOR_OF)에서만 연결한다. 그래서 "복지 태그인데 지원금 대분류" 같은
//    모순이 생기지 않는다.
//  * 오분류가 잦은 표현은 EXCEPTIONS 에서 먼저 걷어낸다(예: '중소기업' 안의 '소기업',
//    '결혼이민자'의 '결혼').

export const TAG_MAJOR = {
  senior: 'bokji', newlywed: 'bokji', youth: 'bokji', parenting: 'bokji', birth: 'bokji',
  basic: 'bokji', nearpoor: 'bokji', workincentive: 'bokji', childincentive: 'bokji',
  farm: 'subsidy', sme: 'subsidy', smallbiz: 'subsidy', livingfund: 'subsidy',
  youthrent: 'housing', youthsaving: 'housing', youthhousing: 'housing',
  newlywedhousing: 'housing', lowincomehousing: 'housing',
  job: 'life', medical: 'life', utility: 'life', family: 'life', edu: 'life',
  veteran: 'life', green: 'life',
};

// 위에서부터 먼저 걸리는 태그를 쓴다(구체적인 것 → 넓은 것).
const RULES = [
  // ── 주거·자산 ─────────────────────────────────────────────
  { tag: 'youthrent', title: /청년\s*월세/ },
  { tag: 'youthsaving', title: /청년\s*미래적금|청년도약계좌|청년내일저축|내일저축|디딤씨앗|희망키움|희망저축|자산형성|목돈\s*마련|청년\s*적금/ },
  { tag: 'newlywedhousing', title: /신혼.{0,12}(주택|임대|전세|주거|월세|보증금|자금|대출)|(주택|전세|주거|임대|보증금).{0,8}신혼/ },
  { tag: 'youthhousing', title: /청년.{0,12}(임대|주거|전세|주택|월세|기숙사|보증금)|행복주택|청년주택/ },
  { tag: 'lowincomehousing', title: /주거급여|영구임대|국민임대|매입임대|전세임대|주거취약|긴급\s*주거|주거안정|월세\s*대출|전세자금|디딤돌|보금자리론|주택임대/ },

  // ── 복지 · 장려금 ─────────────────────────────────────────
  { tag: 'workincentive', title: /근로\s*[･·,]?\s*자녀\s*장려금|근로장려금/ },
  { tag: 'childincentive', title: /자녀\s*장려금/ },

  // ── 복지 · 소득별 ─────────────────────────────────────────
  { tag: 'basic', title: /기초생활\s*보장|기초생활\s*수급|생계급여|의료급여|교육급여|수급자/ },
  { tag: 'nearpoor', title: /차상위/ },

  // ── 복지 · 세대별 ─────────────────────────────────────────
  { tag: 'senior', title: /기초연금|노인|어르신|노후|장기요양|치매|독거노인|경로당|노령|고령|65\s*세\s*이상/ },
  { tag: 'birth', title: /출산|임신|난임|산모|태아|첫만남|부모급여|신생아|산후|난자|정자/ },
  { tag: 'parenting', title: /육아|보육|아동수당|아이돌봄|어린이집|유치원|방과후|양육|아동|영유아/ },
  { tag: 'newlywed', title: /신혼|결혼|예비부부/ },
  { tag: 'youth', title: /청년|대학생|청소년/ },

  // ── 지원금 · 업종 ─────────────────────────────────────────
  { tag: 'farm', title: /농어가|농어업인|농어촌|농업|농촌|농식품|어업|어선|어촌|귀농|영농|창업농|청년농|축산|임업/ },
  { tag: 'sme', title: /중소기업|중소벤처|수출바우처|정책자금/ },
  { tag: 'smallbiz', title: /소상공인|자영업|(?<!중)소기업|전통시장|상권/ },
  { tag: 'livingfund', title: /생활안정자금|긴급복지|긴급생계|소액대부|햇살론|미소금융|채무조정|긴급지원|생계비|융자|소액대출|신용회복|새도약|금융교육|금융피해|서민금융|개인회생|파산|저리대출|특례보증|이차보전|보증부/ },

  // ── 생활·돌봄 ─────────────────────────────────────────────
  { tag: 'veteran', title: /보훈|국가유공자|제대군인|참전|독립유공|전몰|군인|6[･·]?25|고엽제|위안부/ },
  { tag: 'job', title: /국민취업지원|내일배움카드|실업급여|실업크레딧|조기재취업|고용장려금|고용안정장려금|고용개선장려금|일자리|직업훈련|직업능력|취업|창업|일경험|인턴|구직|자격|응시료/ },
  { tag: 'medical', title: /의료비|재난적의료|본인부담|건강검진|건강보험|산정특례|의료급여|투석|희귀질환|암환자|응급|치료비|질환|예방접종|검진|진료|보건의료|난청|틀니|임플란트|심리|정신건강|상병수당/ },
  { tag: 'utility', title: /에너지바우처|전기요금|전기료|통신요금|통신비|감면|K-패스|문화누리|평생교육바우처|교통비|요금|난방|연료비|에너지캐시백|생활비용/ },
  { tag: 'family', title: /한부모|다자녀|장애|가족|돌봄|간병|가사|보호종료|위기가족|조손|성폭력|가정폭력|성매매|아동학대|쉼터|보호시설|입양|가정위탁|다문화|결혼이민|북한이탈|북향민|출소자|자립/ },
  { tag: 'edu', title: /국가장학금|학자금|장학|교육비|교육급여|등록금|학습|유아학비|학비|급식/ },
  { tag: 'green', title: /전기차|무공해차|친환경|탄소중립|재활용|태양광|신재생|에너지효율|기후/ },
];

// 제목에서 아직 태그를 못 찾았거나 하나뿐일 때만 본문(자격요건)에서 보강한다.
const BODY_RULES = [
  { tag: 'basic', re: /기초생활\s*보장|생계급여|수급자|수급\s*세대|급여\s*수급/ },
  { tag: 'nearpoor', re: /차상위/ },
  { tag: 'senior', re: /만\s*65세\s*이상|기초연금|노인/ },
  { tag: 'youth', re: /만\s*19\s*[~～-]\s*만?\s*34\s*세|청년\s*본인/ },
  { tag: 'birth', re: /임신\s*중|출산(한|예정)|임산부|임신부/ },
  { tag: 'parenting', re: /미성년\s*자녀|아동을\s*양육|영유아/ },
  { tag: 'farm', re: /농어업인|농업인|어업인/ },
  { tag: 'veteran', re: /국가유공자|보훈대상자/ },
  { tag: 'job', re: /구직자|취업\s*지원|직업훈련/ },
  { tag: 'medical', re: /의료비|본인부담금/ },
  { tag: 'smallbiz', re: /소상공인|자영업자/ },
];

// 장(章)은 태그가 하나도 안 잡힐 때만 쓴다.
const CHAPTER_TAG = {
  '보훈대상자 지원': 'veteran',
  '노령층 지원': 'senior',
  '장애인 지원': 'family',
  '청소년･청년 지원': 'youth',
  '청소년·청년 지원': 'youth',
  '임신･보육 지원': 'parenting',
  '임신·보육 지원': 'parenting',
  '취업 지원': 'job',
  '보건의료 지원': 'medical',
  '생계 지원': 'basic',
  '법률･금융 복지 지원': 'livingfund',
  '법률·금융 복지 지원': 'livingfund',
  '기타 위기별･상황별 지원': 'family',
  '기타 위기별·상황별 지원': 'family',
};

// 제목만 보고는 잘못 붙는 표현을 먼저 지운다.
const EXCEPTIONS = [
  [/결혼이민|다문화|이주여성/, 'newlywed'],        // 결혼이민자는 신혼부부가 아니다
  [/중소기업|중소벤처/, 'smallbiz'],               // '중소기업' 안의 '소기업'
  [/고용보험|고용센터|고용노동/, 'sme'],            // 기관명의 '중소' 오인
  [/6[･·]?25|고엽제|국가유공자|보훈/, 'birth'],     // '6·25'를 출산 기호로 오인하지 않게
];

const TAG_PRIORITY = RULES.map((r) => r.tag);

function scrub(text, tag) {
  let t = text;
  for (const [re, blocked] of EXCEPTIONS) {
    if (blocked === tag && re.test(t)) {
      // 예외 표현이 들어 있으면 해당 태그 판정에서 그 구간을 지운다.
      t = t.replace(new RegExp(re.source, 'g'), ' ');
    }
  }
  return t;
}

/** 항목 하나의 태그·대분류를 정한다. */
export function classify(item = {}) {
  const title = scrub(String(item.title || ''), '');
  const body = String(item.target || item.summary || '');
  const chapter = String(item.chapter || '');
  const found = [];

  const tryTag = (tag) => {
    if (!found.includes(tag)) found.push(tag);
  };

  // 1) 제목 규칙 — 구체적인 태그부터
  for (const rule of RULES) {
    const t = scrub(title, rule.tag);
    if (rule.title.test(t)) tryTag(rule.tag);
  }

  // 2) 본문 보강 — 자격요건(target)의 분명한 표현만, 태그가 3개 미만일 때
  if (found.length < 3) {
    for (const rule of BODY_RULES) {
      if (found.length >= 3) break;
      if (!found.includes(rule.tag) && rule.re.test(body)) tryTag(rule.tag);
    }
  }

  // 2-1) 주거 관련 제도인데 주거 태그가 없으면 가장 넓은 주거 태그를 붙인다.
  const hasHousing = found.some((t) => TAG_MAJOR[t] === 'housing');
  if (!hasHousing && /주거|임대|전세|월세|주택|보증금/.test(title) && !/에너지|캐시백/.test(title)) {
    tryTag('lowincomehousing');
  }

  // 3) 장(章) 보강 — 그래도 비면
  if (!found.length && CHAPTER_TAG[chapter]) tryTag(CHAPTER_TAG[chapter]);

  // 4) 출처별 최소 태그
  if (!found.length) {
    if (item.source === 'youth') tryTag('youth');
    else if (item.source === 'bizinfo') tryTag('sme');
    else tryTag('family');
  }

  // 우선순위(구체적 → 넓은) 순으로 정리하고 최대 4개
  const tags = found
    .filter((t) => TAG_MAJOR[t])
    .sort((a, b) => TAG_PRIORITY.indexOf(a) - TAG_PRIORITY.indexOf(b))
    .slice(0, 4);

  // 태그가 대분류를 결정한다(모순 없음). 주거 태그가 없는데 제목이 주거·전세면 주거로 보정.
  const majors = [];
  for (const t of tags) {
    const m = TAG_MAJOR[t];
    if (!majors.includes(m)) majors.push(m);
  }
  if (!majors.length) majors.push(item.source === 'bizinfo' ? 'subsidy' : 'life');
  return { tags, majors };
}

/* ── 대표 제도 가중치(추천순 정렬용) ─────────────────────── */
const POPULAR = [
  ['기초연금', 100], ['청년월세', 98], ['근로장려금', 96], ['자녀장려금', 94],
  ['에너지바우처', 92], ['문화누리', 90], ['국민취업지원', 88], ['국민내일배움카드', 86],
  ['청년도약', 84], ['청년미래적금', 84], ['신혼부부', 82], ['주거급여', 80],
  ['긴급복지', 78], ['한부모', 76], ['아동수당', 74], ['부모급여', 72],
  ['실업급여', 70], ['국가장학금', 68], ['차상위', 66], ['기초생활', 64],
  ['장애인연금', 62], ['노인일자리', 60], ['소상공인', 58], ['햇살론', 56],
  ['국민연금', 54], ['건강보험', 52], ['틀니', 50], ['난임', 48],
  ['입양', 46], ['보훈', 44], ['에너지', 42], ['주거', 40], ['청년', 38],
];

export function popularity(title = '') {
  let best = 0;
  for (const [word, weight] of POPULAR) {
    if (String(title).includes(word) && weight > best) best = weight;
  }
  return best;
}

/* ── 검색용 축약 색인 ─────────────────────────────────── */
export function searchBlob(item = {}) {
  return [
    item.title, item.org, item.orgSub, item.summary, item.chapter,
    (item.keywords || []).join(' '),
    String(item.target || '').slice(0, 220),
  ].join(' ').toLowerCase();
}

export const TAGS = {
  senior: '노인', newlywed: '신혼부부', youth: '청년', parenting: '육아', birth: '출산·임신',
  basic: '기초생활수급', nearpoor: '차상위', workincentive: '근로장려금', childincentive: '자녀장려금',
  farm: '농어촌', sme: '중소기업', smallbiz: '소상공인·자영업', livingfund: '생활안정자금',
  youthrent: '청년월세', youthsaving: '청년적금', youthhousing: '청년주거', newlywedhousing: '신혼부부주거',
  lowincomehousing: '저소득주거', job: '취업·훈련', medical: '의료·에너지', utility: '공공요금·교통·문화',
  family: '가족·돌봄', edu: '교육·장학', veteran: '국가보훈·군인', green: '친환경·생활',
};
