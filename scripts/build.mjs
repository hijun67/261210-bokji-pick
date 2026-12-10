#!/usr/bin/env node
// data/bokji.json → public/data/list.json (목록용 슬림) + public/data/detail.json (상세)
// src/ 의 정적 파일을 public/ 으로 복사하고 빌드 정보를 주입한다.
import fs from 'node:fs';
import path from 'node:path';
import { ageFromTarget } from '../src/lib.mjs';

const SRC = 'src';
const OUT = 'public';
const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));

const data = JSON.parse(fs.readFileSync('data/bokji.json', 'utf8'));

const list = [];
const detail = {};
for (const it of data.items) {
  list.push({
    id: it.id,
    t: it.title,
    o: it.org || '',
    m: it.majors,
    g: it.tags,
    l: it.lifecycle || [],
    r: it.region,
    s: it.status,
    d: it.dday,
    p: it.period?.text || '',
    y: (it.summary || '').slice(0, 190),
    v: it.views || 0,
    src: it.source,
    ag: ageFromTarget(it.target || '') || null,
    pop: it.pop || 0,
    x: (it.searchText || '').slice(0, 600),
  });
  detail[it.id] = {
    benefit: it.benefit || '',
    target: it.target || '',
    exclude: it.exclude || '',
    method: it.method || '',
    documents: it.documents || '',
    contact: it.contact || '',
    notice: it.notice || '',
    faq: it.faq || '',
    applyLabel: it.applyLabel || '',
    applyUrl: it.applyUrl || '',
    sourceUrl: it.sourceUrl || '',
    sourceName: it.sourceName || '',
    keywords: it.keywords || [],
    updatedAt: it.updatedAt || '',
    orgSub: it.orgSub || '',
    urlStatus: it.urlStatus ?? null,
    deadUrl: it.deadUrl || '',
    regions: it.regions || [],
    periodText: it.period?.text || '',
  };
}

fs.mkdirSync(path.join(OUT, 'data'), { recursive: true });
fs.writeFileSync(path.join(OUT, 'data/list.json'), JSON.stringify({ generatedAt: data.generatedAt, today: data.today, stats: data.stats, items: list }));
fs.writeFileSync(path.join(OUT, 'data/detail.json'), JSON.stringify(detail));

// 정적 파일 복사
function copyDir(from, to) {
  fs.mkdirSync(to, { recursive: true });
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    const a = path.join(from, e.name);
    const b = path.join(to, e.name);
    if (e.isDirectory()) copyDir(a, b);
    else fs.copyFileSync(a, b);
  }
}
copyDir(SRC, OUT);

// 빌드 정보 주입
const buildInfo = {
  version: pkg.version,
  builtAt: new Date().toISOString(),
  dataGeneratedAt: data.generatedAt,
  total: list.length,
  tags: data.stats.byTag,
};
const idxPath = path.join(OUT, 'index.html');
let html = fs.readFileSync(idxPath, 'utf8');
html = html.replace(/__BUILD_INFO__/g, JSON.stringify(buildInfo));
html = html.replace(/__TOTAL__/g, String(list.length));
html = html.replace(/__DATA_DATE__/g, data.today || '');
fs.writeFileSync(idxPath, html);

const sz = (f) => (fs.statSync(f).size / 1024).toFixed(0) + 'KB';
console.log(`build: ${list.length} items → public/ (list ${sz(path.join(OUT, 'data/list.json'))}, detail ${sz(path.join(OUT, 'data/detail.json'))})`);
