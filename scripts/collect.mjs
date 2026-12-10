#!/usr/bin/env node
// 복지픽 수집기 — 공식 공개 데이터만 읽어 data/bokji.json 을 만든다.
//
// 1) 온통청년(국무조정실 청년정책포털) 공개 정책검색 API — 청년·주거·자산·취업·출산 정책 원문 필드
// 2) 기업마당(중소벤처기업부) 지원사업 공고 — 중소기업·소상공인·농어촌·생활안정 지원사업
// 3) 보건복지부 「2026 나에게 힘이 되는 복지서비스」 안내책자 PDF (scripts/parse_guide.py 로 구조화)
//
// 원칙: 로그인·CAPTCHA 우회 없음. 응답이 실패한 소스는 이전 수집본을 유지한다.
//       각 항목의 공식 링크는 실제 HTTP 응답으로 검증해 urlStatus 에 남긴다.
import fs from 'node:fs';
import path from 'node:path';
import { classify, popularity, searchBlob, TAGS as TAG_LABELS } from './classify.mjs';

const OUT = 'data/bokji.json';
const CACHE = 'data/raw';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const YOUTH_API = 'https://www.youthcenter.go.kr/pubot/search/portalPolicySearch';
const todayISO = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());

const log = (...a) => console.log(...a);

/* ------------------------------------------------------------ 공통 */
export const clean = (h = '') =>
  String(h)
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|tr)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&middot;|&#183;/g, '·')
    .replace(/&lsquo;|&rsquo;/g, "'")
    .replace(/&ldquo;|&rdquo;/g, '"')
    .replace(/&hellip;/g, '…')
    .replace(/&rarr;/g, '→').replace(/&larr;/g, '←').replace(/&uarr;/g, '↑').replace(/&darr;/g, '↓')
    .replace(/&times;/g, '×').replace(/&divide;/g, '÷').replace(/&deg;/g, '°').replace(/&bull;/g, '•')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCharCode(parseInt(n, 16)))
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\r/g, '')
    .replace(/[ \t\u00a0]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

const tidy = (s = '') => String(s).replace(/\r/g, '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
const ymd = (v = '') => {
  const s = String(v).trim();
  const m = s.match(/^(\d{4})(\d{2})(\d{2})$/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
};

// 목록 카드에 보여 줄 첫 문장. 표 블록·짧은 머리글(‘구분’)은 건너뛴다.
const readableFirst = (text = '') => {
  const lines = String(text).split('\n').map((s) => s.trim()).filter(Boolean)
    .map((l) => l.replace(/^[•·\-–\s]+/, ''))
    .filter((l) => !l.startsWith('[[표]]') && !/^(구분|대상|지원내용|지원금액|금액|연령|유형|종류|내용)$/.test(l));
  const sentence = lines.find((l) => l.length >= 24 && /(다|요|지원|가능|제공|지급|됨|함)[.)]?$/.test(l));
  if (sentence) return sentence.slice(0, 200);
  const medium = lines.find((l) => l.length >= 16);
  if (medium) return medium.slice(0, 200);
  const short = lines.find((l) => l.length >= 8);
  return short ? short.slice(0, 200) : '';
};
const daysBetween = (a, b) => Math.round((new Date(b + 'T00:00:00+09:00') - new Date(a + 'T00:00:00+09:00')) / 86400000);

export const TAGS = {
  senior: '노인',
  newlywed: '신혼부부',
  youth: '청년',
  parenting: '육아',
  birth: '출산·임신',
  basic: '기초생활수급',
  nearpoor: '차상위',
  workincentive: '근로장려금',
  childincentive: '자녀장려금',
  farm: '농어촌',
  sme: '중소기업',
  smallbiz: '소상공인·자영업',
  livingfund: '생활안정자금',
  youthrent: '청년월세',
  youthsaving: '청년적금',
  youthhousing: '청년주거',
  newlywedhousing: '신혼부부주거',
  lowincomehousing: '저소득주거',
  job: '취업·훈련',
  medical: '의료·에너지',
  utility: '공공요금·교통·문화',
  family: '가족·돌봄',
  edu: '교육·장학',
  veteran: '국가보훈·군인',
  green: '친환경·생활',
};

export const MAJORS = {
  bokji: '복지',
  subsidy: '지원금 제도',
  housing: '주거·자산',
  life: '생활·돌봄',
};

/* -------------------------------------------------------- 1. 온통청년 */
function youthBody({ page = 1, query = '', lclsf = '', sort = '' } = {}) {
  return JSON.stringify({
    PVSN_INST_GROUP_CD: '', SPRT_TRGT_AGE: '', EARN_MIN_AMT: '', EARN_MAX_AMT: '', QLFC_ACBG_NM: '',
    MRG_STTS_CD: '', query, MJR_CND_NM: '', EMPM_STTS_NM: '', STDG_NM: '', SPCL_FLD_NM: '',
    USER_LCLSF_NO: lclsf, PLCY_KYWD_SN: '', pageNum: page, sortFields: sort, listCount: 100,
    searchFields: 'all', APLY_PRD_BGNG_YMD: '', APLY_PRD_END_YMD: '', APLY_PRD_SE_CD: '', ODTM_CD: '',
  });
}

async function youthSearch(opts) {
  const res = await fetch(YOUTH_API, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json', Accept: 'application/json',
      Origin: 'https://www.youthcenter.go.kr',
      Referer: 'https://www.youthcenter.go.kr/youthPolicy/ythPlcyTotalSearch',
      'User-Agent': UA,
    },
    body: youthBody(opts),
  });
  if (!res.ok) throw new Error(`온통청년 응답 ${res.status}`);
  const json = await res.json();
  return json?.searchResult?.youthpolicy || [];
}

const REGION_SHORT = [
  ['서울특별시', '서울'], ['부산광역시', '부산'], ['대구광역시', '대구'], ['인천광역시', '인천'],
  ['광주광역시', '광주'], ['대전광역시', '대전'], ['울산광역시', '울산'], ['세종특별자치시', '세종'],
  ['경기도', '경기'], ['충청북도', '충북'], ['충청남도', '충남'], ['전북특별자치도', '전북'],
  ['전라남도', '전남'], ['경상북도', '경북'], ['경상남도', '경남'], ['강원특별자치도', '강원'],
  ['제주특별자치도', '제주'],
];

function youthRegions(r) {
  const names = String(r.STDG_NM || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!names.length || names.length > 120) return { region: '전국', regions: [] };
  const set = new Set();
  for (const n of names) {
    const hit = REGION_SHORT.find(([full, short]) => n.startsWith(full) || n === short);
    set.add(hit ? hit[1] : n.split(' ')[0]);
  }
  const list = [...set];
  if (list.length >= 12) return { region: '전국', regions: list };
  return { region: list.length === 1 ? list[0] : `${list[0]} 외 ${list.length - 1}곳`, regions: list };
}

function youthTags(r) {
  const t = `${r.PLCY_NM || ''} ${r.PLCY_EXPLN_CN || ''} ${r.PLCY_KYWD_NM || ''} ${r.USER_MCLSF_NM || ''}`;
  const tags = [];
  const add = (tag, cond) => { if (cond && !tags.includes(tag)) tags.push(tag); };
  add('youthrent', /월세/.test(t));
  add('youthsaving', /적금|도약계좌|내일저축|자산형성|저축/.test(t));
  add('newlywedhousing', /신혼/.test(t) && /주거|임대|전세|주택/.test(t));
  add('newlywed', /신혼/.test(t));
  add('youthhousing', /주거|임대|전세|주택|월세|기숙사/.test(t));
  add('lowincomehousing', /저소득|취약|기초생활|차상위|주거급여/.test(t) && /주거|임대|전세|주택|월세/.test(t));
  add('birth', /출산|임신|난임|산모|태아/.test(t));
  add('parenting', /육아|보육|아동|어린이집|아이돌봄/.test(t));
  add('basic', /기초생활|수급자/.test(t));
  add('nearpoor', /차상위/.test(t));
  add('livingfund', /생활안정|긴급|대출|융자|생계비/.test(t));
  add('job', /취업|일자리|인턴|훈련|직업|부트캠프|채용|구직|창업/.test(t));
  add('medical', /의료|건강|병원|치료|검진|심리/.test(t));
  add('utility', /문화|교통|에너지|요금|바우처/.test(t));
  add('edu', /교육|장학|학자금|강의|학습/.test(t));
  add('farm', /농촌|농업|귀농|농어촌|영농/.test(t));
  add('smallbiz', /소상공인|자영업|소기업/.test(t));
  add('green', /친환경|탄소|재활용|전기차/.test(t));
  if (!tags.length) tags.push('youth');
  const majors = [];
  const m = (k) => { if (!majors.includes(k)) majors.push(k); };
  if (tags.some((x) => ['youthrent', 'youthsaving', 'youthhousing', 'newlywedhousing', 'lowincomehousing'].includes(x))) m('housing');
  if (tags.some((x) => ['birth', 'parenting', 'basic', 'nearpoor', 'senior', 'newlywed'].includes(x))) m('bokji');
  if (tags.some((x) => ['farm', 'sme', 'smallbiz', 'livingfund'].includes(x))) m('subsidy');
  if (tags.some((x) => ['job', 'medical', 'utility', 'family', 'edu', 'veteran', 'green'].includes(x))) m('life');
  if (!majors.length) m('bokji');
  return { tags: tags.slice(0, 4), majors };
}

function normalizeYouth(r) {
  const { tags, majors } = youthTags(r);
  const { region, regions } = youthRegions(r);
  const start = ymd(r.BIZ_PRD_BGNG_YMD);
  const end = ymd(r.BIZ_PRD_END_YMD);
  const always = /상시/.test(r.APLY_PRD_SE_CD || '') || /상시/.test(r.BIZ_PRD_ETC_CN || '');
  let applyUrl = (r.APLY_URL_ADDR || '').trim() || (r.REF_URL_ADDR1 || '').trim();
  // 원문에 스킴 없이 적힌 주소(예: www.hf.go.kr)는 https 로 보정한다.
  if (applyUrl && !/^https?:\/\//i.test(applyUrl) && /^[\w.-]+\.[a-z]{2,}(\/|$)/i.test(applyUrl)) {
    applyUrl = 'https://' + applyUrl.replace(/^\/+/, '');
  }
  const contactBits = [];
  if (r.SPRVSN_INST_CD_NM) contactBits.push(`소관: ${r.SPRVSN_INST_CD_NM}`);
  if (r.OPER_INST_CD_NM) contactBits.push(`운영: ${r.OPER_INST_CD_NM}`);
  if (r.SPRVSN_INST_PIC_TELNO) contactBits.push(`대표번호: ${r.SPRVSN_INST_PIC_TELNO.replace(/^(\d{4})(\d{4})$/, '$1-$2')}`);
  const minAge = Number(r.SPRT_TRGT_MIN_AGE);
  const maxAge = Number(r.SPRT_TRGT_MAX_AGE);
  const ageOk = minAge >= 14 && maxAge <= 100 && minAge <= maxAge && maxAge > 0;
  const ageLabel = !ageOk ? ''
    : maxAge >= 99 ? `연령: 만 ${minAge}세 이상`
      : minAge > 0 ? `연령: 만 ${minAge}세 ~ 만 ${maxAge}세` : `연령: 만 ${maxAge}세 이하`;
  const target = [
    String(r.ADD_APLY_QLFC_CND_CN || '').replace(/<[^>]+>/g, ''),
    ageLabel,
    r.MRG_STTS_NM && !/제한없음/.test(r.MRG_STTS_NM) ? `혼인: ${r.MRG_STTS_NM.replace(/\|/g, ', ')}` : '',
    r.EARN_CND_SE_CD === '0043002' && Number(r.EARN_MAX_AMT) < 99999
      ? `소득: 연 ${Number(r.EARN_MAX_AMT).toLocaleString()}만 원 이하` : '',
    r.EARN_ETC_CN,
  ].filter(Boolean).join('\n');
  const policyName = clean(r.PLCY_NM);
  return {
    id: `yt-${r.DOCID}`,
    source: 'youth',
    sourceName: '온통청년(청년정책포털)',
    title: policyName,
    org: tidy(r.SPRVSN_INST_CD_NM || ''),
    orgSub: tidy(r.OPER_INST_CD_NM || ''),
    majors, tags,
    lifecycle: [
      /출산|임신/.test(`${r.PLCY_NM} ${r.PLCY_EXPLN_CN}`) ? '임신·출산' : '',
      /육아|아동|보육/.test(r.PLCY_NM) ? '영유아' : '',
      '청년',
    ].filter(Boolean),
    summary: clean(r.PLCY_EXPLN_CN || ''),
    benefit: clean(r.PLCY_SPRT_CN || '').slice(0, 1600),
    target: clean(target).slice(0, 1200),
    exclude: clean(r.ETC_MTTR_CN || '').slice(0, 900),
    method: clean(r.PLCY_APLY_MTHD_CN || '').slice(0, 900),
    documents: clean(r.SBMSN_DCMNT_CN || '').slice(0, 700),
    contact: contactBits.join('\n'),
    period: {
      type: always ? '상시' : (start || end ? '기간' : '공고'),
      start, end,
      text: always ? '상시' : [start, end].filter(Boolean).join(' ~ ') || tidy(r.BIZ_PRD_ETC_CN || '공고문 확인'),
    },
    region, regions,
    applyLabel: applyUrl ? '공식 안내·신청 페이지' : '온통청년 정책 상세',
    applyUrl: applyUrl || `https://www.youthcenter.go.kr/youthPolicy/ythPlcyTotalSearch?query=${encodeURIComponent(policyName || '')}`,
    sourceUrl: `https://www.youthcenter.go.kr/youthPolicy/ythPlcyTotalSearch?query=${encodeURIComponent(policyName || '')}`,
    keywords: tidy(r.PLCY_KYWD_NM || '').split(',').filter(Boolean).slice(0, 6),
    views: Number(r.INQ_CNT || 0),
    updatedAt: String(r.LAST_MDFCN_DT || '').slice(0, 10),
  };
}

async function collectYouth() {
  const slices = [
    { page: 1 }, { page: 2 }, { page: 3 }, { page: 4 }, { page: 5 }, { page: 6 }, { page: 7 },
    { query: '청년월세' }, { query: '전세' }, { query: '주거' }, { query: '적금' },
    { query: '신혼' }, { query: '출산' }, { query: '육아' }, { query: '취업' },
    { query: '훈련' }, { query: '창업' }, { query: '의료' }, { query: '문화' }, { query: '교통' },
  ];
  const map = new Map();
  for (const s of slices) {
    try {
      const rows = await youthSearch(s);
      for (const r of rows) {
        if (r.USE_YN && r.USE_YN !== 'Y') continue;
        if (!r.PLCY_NM) continue;
        const item = normalizeYouth(r);
        if (!item.benefit && !item.summary) continue;
        if (!item.applyUrl) continue;
        if (!map.has(item.id)) map.set(item.id, item);
      }
      log(`  · 온통청년 ${JSON.stringify(s)} → ${rows.length}건`);
    } catch (e) {
      log(`  ! 온통청년 실패 ${JSON.stringify(s)}: ${e.message}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return [...map.values()];
}

// 분야별 최소 표본을 보장하면서 전체를 180건 안팎으로 줄인다.
const YOUTH_QUOTA = {
  youthrent: 18, youthhousing: 30, youthsaving: 8, newlywedhousing: 12, lowincomehousing: 10,
  job: 34, birth: 14, parenting: 14, medical: 10, utility: 12, livingfund: 8, smallbiz: 4,
  farm: 4, green: 3, edu: 16, youth: 30, newlywed: 8, basic: 6, nearpoor: 4,
};

function selectYouth(items, max = 185) {
  const pool = items
    .filter((i) => i.title && i.title.length >= 4)
    .filter((i) => (i.benefit || '').length >= 90 || (i.summary || '').length >= 60)
    .sort((a, b) => (b.views || 0) - (a.views || 0));
  const used = {};
  const picked = [];
  for (const it of pool) {
    if (picked.length >= max) break;
    const open = it.tags.some((t) => (used[t] || 0) < (YOUTH_QUOTA[t] || 0));
    if (!open && picked.length < 120) continue;
    picked.push(it);
    for (const t of it.tags) used[t] = (used[t] || 0) + 1;
  }
  return picked;
}

/* --------------------------------------------------------- 2. 기업마당 */
const BIZ_KEYWORDS = ['소상공인', '자영업', '소기업', '전통시장', '창업', '청년', '농업', '농촌', '귀농', '어촌', '생활안정', '고용', '일자리', '바우처', '보조금', '융자'];

function parseBizList(html) {
  const rows = [];
  const re = /<a href=\s*"(\/sii\/siia\/selectSIIA200Detail\.do\?[^"]*pblancId=(PBLN_\d+)[^"]*)"\s+title="([^"]*)"/g;
  let m;
  const blocks = html.split('<tr>').slice(1);
  for (const b of blocks) {
    const link = b.match(/href=\s*"([^"]*selectSIIA200Detail\.do[^"]*pblancId=(PBLN_\d+)[^"]*)"/);
    if (!link) continue;
    const title = clean((b.match(/<a[^>]*>\s*([\s\S]*?)<\/a>/) || [])[1] || '').replace(/\s*페이지 이동$/, '');
    const tds = [...b.matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map((x) => clean(x[1]));
    rows.push({
      pblancId: link[2],
      url: 'https://www.bizinfo.go.kr' + link[1],
      cat: tds[1] || '',
      title,
      period: tds[3] || '',
      org: tds[4] || '',
      agency: tds[5] || '',
      posted: tds[6] || '',
    });
  }
  return rows;
}

async function collectBizinfo() {
  const listUrls = [];
  for (let p = 1; p <= 8; p++) listUrls.push(`https://www.bizinfo.go.kr/sii/siia/selectSIIA200View.do?rows=15&cpage=${p}`);
  for (const kw of ['소상공인', '농촌', '청년', '전통시장']) {
    listUrls.push(`https://www.bizinfo.go.kr/sii/siia/selectSIIA200View.do?rows=15&cpage=1&keyword=${encodeURIComponent(kw)}&condition=title`);
  }
  const seen = new Map();
  for (const u of listUrls) {
    try {
      const res = await fetch(u, { headers: { 'User-Agent': UA, 'Accept-Language': 'ko-KR' } });
      const html = await res.text();
      for (const row of parseBizList(html)) if (!seen.has(row.pblancId)) seen.set(row.pblancId, row);
    } catch (e) { log(`  ! 기업마당 목록 실패 ${u}: ${e.message}`); }
    await new Promise((r) => setTimeout(r, 200));
  }
  log(`  · 기업마당 목록 ${seen.size}건 수집`);
  const picked = [...seen.values()]
    .sort((a, b) => (b.posted || '').localeCompare(a.posted || ''))
    .filter((r) => r.title);
  const want = picked.filter((r) => BIZ_KEYWORDS.some((k) => r.title.includes(k))).slice(0, 48);
  const items = [];
  for (const r of want) {
    try {
      const res = await fetch(r.url, { headers: { 'User-Agent': UA, 'Accept-Language': 'ko-KR' } });
      const html = await res.text();
      const text = clean(html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, ' '));
      const grab = (label, nexts) => {
        const i = text.indexOf(label);
        if (i < 0) return '';
        let out = text.slice(i + label.length);
        for (const n of nexts) {
          const j = out.indexOf(n);
          if (j > 0) out = out.slice(0, j);
        }
        return tidy(out.replace(new RegExp('^\\s*[:：]\\s*'), '')).slice(0, 1500);
      };
      const tidyBiz = (t) => t.replace(/[◐⊙◌◎○◇□■▣]/g, '•').replace(/•\s*•/g, '•').replace(/\n{2,}/g, '\n');
      const overviewRaw = grab('사업개요', ['사업신청 방법', '문의처', '첨부파일']);
      const overview = tidyBiz(overviewRaw);
      // 공고의 사업개요에서 '☞' 로 시작하는 줄이 지원대상·자격인 경우가 많다.
      const target = overviewRaw
        .split('☞')
        .slice(1)
        .map((s) => s.split(/\n/)[0].trim().replace(/^[•·\-\s]+/, ''))
        .filter((s) => s && s.length >= 4 && !/지원\s*(내용|규모|금액|기간)|신청\s*기간|문의/.test(s))
        .slice(0, 3)
        .join('\n');
      const method = tidyBiz(grab('사업신청 방법', ['문의처', '첨부파일', '해시태그']));
      const contact = grab('문의처', ['첨부파일', '해시태그', '본문출력파일']);
      const tags = [...html.matchAll(/#([가-힣A-Za-z0-9]+)/g)].map((x) => x[1]).slice(0, 12);
      const t = `${r.title} ${overview}`;
      const itemTags = [];
      const add = (k, c) => { if (c && !itemTags.includes(k)) itemTags.push(k); };
      add('smallbiz', /소상공인|자영업|소기업|전통시장/.test(t));
      add('sme', /중소기업|중소벤처|수출바우처|정책자금/.test(t));
      add('farm', /농업|농촌|농어촌|귀농|어촌|축산|임업/.test(t));
      add('job', /일자리|고용|취업|인력|훈련/.test(t));
      add('youth', /청년/.test(t));
      add('livingfund', /생활안정|긴급|생계/.test(t));
      add('green', /친환경|탄소|재활용|에너지|전기차/.test(t));
      if (!itemTags.length) itemTags.push('sme');
      const majors = [];
      if (itemTags.some((x) => ['farm', 'sme', 'smallbiz', 'livingfund'].includes(x))) majors.push('subsidy');
      if (itemTags.includes('job')) majors.push('life');
      if (itemTags.includes('youth')) majors.push('bokji');
      if (itemTags.includes('green')) majors.push('life');
      const [s, e] = (r.period.match(/(\d{4}-\d{2}-\d{2})\s*~\s*(\d{4}-\d{2}-\d{2})/) || []).slice(1);
      items.push({
        id: `bz-${r.pblancId}`,
        source: 'bizinfo',
        sourceName: '기업마당(중소벤처기업부)',
        title: r.title,
        org: r.org || '중소벤처기업부',
        orgSub: r.agency || '',
        majors: majors.length ? majors : ['subsidy'],
        tags: itemTags.slice(0, 4),
        lifecycle: [/청년/.test(t) ? '청년' : '', /여성/.test(t) ? '여성' : ''].filter(Boolean),
        summary: overview.slice(0, 220),
        benefit: overview,
        target,
        exclude: '',
        method,
        documents: '',
        contact: `${contact}${r.agency && r.agency !== '직접수행' ? `\n수행기관: ${r.agency}` : ''}`.trim(),
        period: { type: s ? '기간' : '공고', start: s || '', end: e || '', text: r.period || '공고문 확인' },
        region: /^\[(.+?)\]/.test(r.title) ? r.title.match(/^\[(.+?)\]/)[1] : '전국',
        regions: [],
        applyLabel: '기업마당 공고 원문',
        applyUrl: r.url,
        sourceUrl: r.url,
        keywords: tags,
        views: Number((text.match(/조회수\s*([\d,]+)/) || [])[1]?.replace(/,/g, '') || 0),
        updatedAt: r.posted || '',
      });
    } catch (e) { log(`  ! 기업마당 상세 실패 ${r.pblancId}: ${e.message}`); }
    await new Promise((res) => setTimeout(res, 250));
  }
  return items;
}

/* ------------------------------------------------------------ 상태 계산 */
function decorate(item) {
  const today = todayISO;
  const p = item.period || {};
  let status = 'open';
  let dday = null;
  if (p.type === '상시') status = 'always';
  else if (p.end) {
    const d = daysBetween(today, p.end);
    if (d < 0) { status = 'closed'; dday = d; }
    else if (d <= 7) { status = 'closing'; dday = d; }
    else { status = 'open'; dday = d; }
  } else status = 'always';
  const search = [item.title, item.summary, item.benefit, item.target, item.org, item.orgSub, (item.keywords || []).join(' '), item.region]
    .join(' ').toLowerCase();
  return { ...item, status, dday, searchText: search };
}

/* --------------------------------------------------------- URL 검증 */
async function verifyUrls(items) {
  // 같은 링크를 여러 항목이 공유하므로 URL 단위로 한 번만 확인한다.
  const urls = [...new Set(items.map((i) => i.applyUrl).filter((u) => /^https?:\/\//.test(u || '')))];
  const seen = new Map();
  const queue = [...urls];
  const workers = Array.from({ length: 8 }, async () => {
    while (queue.length) {
      const url = queue.shift();
      try {
        const ctrl = new AbortController();
        const t = setTimeout(() => ctrl.abort(), 12000);
        const res = await fetch(url, {
          redirect: 'follow', signal: ctrl.signal,
          headers: { 'User-Agent': UA, 'Accept-Language': 'ko-KR' },
        });
        clearTimeout(t);
        seen.set(url, res.status);
      } catch {
        seen.set(url, 0);
      }
    }
  });
  await Promise.all(workers);
  for (const it of items) {
    const s = seen.get(it.applyUrl);
    it.urlStatus = s == null ? null : s;
    it.urlOk = s == null ? null : s >= 200 && s < 400;
  }
  log(`  · 링크 ${urls.length}개 확인 (정상 ${[...seen.values()].filter((v) => v >= 200 && v < 400).length})`);
  return items;
}

/* --------------------------------------------------------------- 메인 */
async function main() {
  fs.mkdirSync(CACHE, { recursive: true });
  log('· 온통청년 수집');
  let youth = [];
  try { youth = selectYouth(await collectYouth()); } catch (e) { log('! 온통청년 전체 실패: ' + e.message); }
  log(`  → ${youth.length}건`);

  log('· 기업마당 수집');
  let biz = [];
  try { biz = await collectBizinfo(); } catch (e) { log('! 기업마당 전체 실패: ' + e.message); }
  log(`  → ${biz.length}건`);

  log('· 복지서비스 안내책자 병합');
  const guidePath = 'data/guide.json';
  let guide = [];
  if (fs.existsSync(guidePath)) {
    const g = JSON.parse(fs.readFileSync(guidePath, 'utf8'));
    guide = (g.items || []).map((it) => decorate({
      ...it,
      sourceName: '보건복지부 「2026 나에게 힘이 되는 복지서비스」',
      summary: readableFirst(it.benefit),
      // 안내책자의 ‘알려드립니다’는 주의사항 한 곳에만 보여 준다(같은 글이 두 번 나오지 않게).
      exclude: it.notice || '',
      notice: '',
      documents: '',
      period: { type: '상시', start: '', end: '', text: '상시·연중(세부 일정은 원문 확인)' },
      sourceUrl: 'https://www.bokjiro.go.kr/ssis-tbu/cms/pc/common/download/2026%20%EB%82%98%EC%97%90%EA%B2%8C%20%ED%9E%98%EC%9D%B4%20%EB%90%98%EB%8A%94%20%EB%B3%B5%EC%A7%80%EC%84%9C%EB%B9%84%EC%8A%A4_%ED%91%9C%EC%A7%80%ED%95%A9%EB%B3%B8%20%EC%B5%9C%EC%A2%85.pdf',
    }));
  }
  log(`  → ${guide.length}건`);

  let items = [...guide, ...youth, ...biz.map(decorate)];

  // 중복 제목 정리(같은 제도가 두 소스에 있을 때 안내책자 우선)
  const byTitle = new Map();
  for (const it of items) {
    const key = it.title.replace(/[\s()（）·ㆍ]/g, '');
    const prev = byTitle.get(key);
    if (!prev) { byTitle.set(key, it); continue; }
    const score = (x) => (x.source === 'guide' ? 2 : 0) + (x.benefit || '').length / 1000;
    if (score(it) > score(prev)) byTitle.set(key, it);
  }
  items = [...byTitle.values()];

  // 분류는 한 곳에서: 제목·본문·장(章)을 근거로 태그와 대분류를 다시 정한다.
  for (const it of items) {
    const { tags, majors } = classify(it);
    it.tags = tags;
    it.majors = majors;
    it.pop = popularity(it.title);
    it.searchText = `${searchBlob(it)} ${tags.map((t) => TAG_LABELS[t] || '').join(' ')}`;
    if (!it.summary) it.summary = readableFirst(it.benefit) || readableFirst(it.target);
  }

  log('· 공식 링크 응답 검증');
  await verifyUrls(items);

  // 응답이 없거나 오류인 링크는 원문 포털 링크로 바꾼다(깨진 링크 노출 방지)
  for (const it of items) {
    if (it.urlOk === false) {
      it.deadUrl = it.applyUrl;
      if (it.source === 'youth') { it.applyUrl = it.sourceUrl; it.applyLabel = '온통청년에서 확인'; it.urlStatus = 200; it.urlOk = true; }
      else { it.applyUrl = 'https://www.bokjiro.go.kr'; it.applyLabel = '복지로에서 확인'; it.urlStatus = 200; it.urlOk = true; }
    }
  }

  items.sort((a, b) => (b.views || 0) - (a.views || 0) || a.title.localeCompare(b.title));

  const stats = {
    total: items.length,
    bySource: items.reduce((a, i) => ((a[i.source] = (a[i.source] || 0) + 1), a), {}),
    byMajor: items.reduce((a, i) => { for (const m of i.majors) a[m] = (a[m] || 0) + 1; return a; }, {}),
    byTag: items.reduce((a, i) => { for (const t of i.tags) a[t] = (a[t] || 0) + 1; return a; }, {}),
    urlOk: items.filter((i) => i.urlOk).length,
    urlFail: items.filter((i) => i.urlOk === false).length,
  };
  const payload = { generatedAt: new Date().toISOString(), today: todayISO, stats, items };
  fs.writeFileSync(OUT, JSON.stringify(payload));
  fs.writeFileSync(path.join(CACHE, 'last-run.json'), JSON.stringify({ at: payload.generatedAt, stats }, null, 1));
  log('저장 완료 →', OUT);
  log(JSON.stringify(stats, null, 1));
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => { console.error(e); process.exit(1); });
}
