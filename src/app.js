/* 복지픽 BokjiPick — 프런트엔드 */
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];

import {
  MAJORS, TAGS, TAG_GROUPS, STATUS_LABEL, AGE_RANGE, esc, NORM,
  matchInfo as matchCore, itemMatches as itemMatchesCore, sortItems as sortItemsCore,
  splitLines, ageFromTarget, buildChecks as buildChecksCore, buildDocs as buildDocsCore, icsFor,
} from './lib.mjs';

const LS = 'bokjipick.v1';
const PAGE_SIZE = 24;

const store = {
  saved: new Set(),
  applied: new Set(),
  docs: {},
  profile: {},
  user: null,
  ticket: null,
  gatePassed: false,
};

const state = {
  items: [],
  detailMap: null,
  detailLoading: null,
  filters: { major: 'all', tags: new Set(), life: '', region: '', status: '', sort: 'reco', q: '' },
  matchOnly: false,
  shown: PAGE_SIZE,
  meta: null,
  partner: [],
  gateArticle: null,
  gateLoading: null,
};

/* ───────────────────────────── 저장소 */
function loadLocal() {
  try {
    const raw = JSON.parse(localStorage.getItem(LS) || '{}');
    store.saved = new Set(raw.saved || []);
    store.applied = new Set(raw.applied || []);
    store.docs = raw.docs || {};
    store.profile = raw.profile || {};
  } catch { /* 무시 */ }
}
function saveLocal() {
  try {
    localStorage.setItem(LS, JSON.stringify({
      saved: [...store.saved], applied: [...store.applied], docs: store.docs, profile: store.profile,
    }));
  } catch { /* 무시 */ }
}
function localPayload() {
  return { saved: [...store.saved], applied: [...store.applied], docs: store.docs, profile: store.profile };
}

let syncTimer = null;
function scheduleSync() {
  if (!store.user) return;
  clearTimeout(syncTimer);
  syncTimer = setTimeout(() => {
    fetch('/api/me/state', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(localPayload()),
    }).catch(() => {});
  }, 700);
}
function persist() { saveLocal(); scheduleSync(); updateCounts(); }

/* ───────────────────────────── 토스트 */
let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.hidden = true; }, 2200);
}

/* ───────────────────────────── 데이터 로드 */
async function loadData() {
  const res = await fetch('/data/list.json', { cache: 'no-cache' });
  if (!res.ok) throw new Error('목록을 불러오지 못했습니다');
  const json = await res.json();
  state.items = json.items || [];
  state.meta = json;
  $('#stat-total').innerHTML = `${state.items.length.toLocaleString()}<span>건</span>`;
  if (json.today) {
    $('#stat-date').textContent = json.today;
    $('#ftr-date').textContent = json.today;
  }
}

function loadDetails() {
  if (state.detailMap) return Promise.resolve(state.detailMap);
  if (state.detailLoading) return state.detailLoading;
  state.detailLoading = fetch('/data/detail.json', { cache: 'force-cache' })
    .then((r) => r.json())
    .then((j) => { state.detailMap = j; return j; })
    .catch(() => ({}));
  return state.detailLoading;
}

/* ───────────────────────────── 필터 */

function itemMatches(it) {
  return itemMatchesCore(it, state.filters, state.matchOnly, store.profile);
}

/* 내 조건 대조 — 참고용 점수 */
function matchInfo(it) {
  return matchCore(store.profile || {}, it);
}

function sortItems(list) {
  return sortItemsCore(list, state.filters, store.profile || {});
}

/* ───────────────────────────── 렌더: 탭·태그 */
function renderTabs() {
  const counts = state.items.reduce((a, i) => { i.m.forEach((m) => (a[m] = (a[m] || 0) + 1)); return a; }, {});
  const tabs = [['all', '전체', state.items.length], ...Object.entries(MAJORS).map(([k, v]) => [k, v, counts[k] || 0])];
  $('#major-tabs').innerHTML = tabs
    .map(([k, label, n]) => `<button type="button" role="tab" data-major="${k}" aria-selected="${state.filters.major === k}">${esc(label)}<span class="n">${n}</span></button>`)
    .join('');

  const tagCounts = state.items.reduce((a, i) => { i.g.forEach((g) => (a[g] = (a[g] || 0) + 1)); return a; }, {});
  $('#tag-groups').innerHTML = TAG_GROUPS.map((grp) => `
    <div class="tag-group">
      <span class="tag-group-name">${esc(grp.name)}</span>
      <div class="tag-list">
        ${grp.tags.map((t) => `<button type="button" data-tag="${t}" aria-pressed="${state.filters.tags.has(t)}">${esc(TAGS[t] || t)}<span class="n"> ${tagCounts[t] || 0}</span></button>`).join('')}
      </div>
    </div>`).join('');
}

/* ───────────────────────────── 렌더: 카드 */
function statusChip(it) {
  const label = STATUS_LABEL[it.s] || '신청 가능';
  const d = it.d != null && it.s !== 'always' ? ` · D-${Math.max(it.d, 0)}` : '';
  return `<span class="card-status ${it.s}">${label}${d}</span>`;
}

function cardHTML(it) {
  const major = it.m[0];
  const mi = matchInfo(it);
  const saved = store.saved.has(it.id);
  return `
  <article class="card" data-id="${esc(it.id)}" tabindex="0" role="button" aria-label="${esc(it.t)} 상세 보기">
    ${mi.ok ? `<span class="match-flag" title="${esc((mi.hits || []).join(' · '))}">내 조건 부합 가능</span>` : ''}
    <div class="card-top">
      <div class="card-badges">
        <span class="badge-major ${major}">${esc(MAJORS[major] || '')}</span>
      </div>
      ${statusChip(it)}
    </div>
    <h3>${esc(it.t)}</h3>
    <p class="card-org">${esc(it.o || '')}${it.r && it.r !== '전국' ? ` · ${esc(it.r)}` : ''}</p>
    <p class="card-summary">${esc(it.y || '지원 내용은 상세에서 확인하세요.')}</p>
    <div class="card-tags">${it.g.slice(0, 3).map((g) => `<span>#${esc(TAGS[g] || g)}</span>`).join('')}</div>
    <div class="card-foot">
      <span class="card-period">${esc((it.p || '').slice(0, 26))}</span>
      <button type="button" class="card-save ${saved ? 'on' : ''}" data-save="${esc(it.id)}" aria-label="${saved ? '찜 해제' : '찜하기'}">${saved ? '♥' : '♡'}</button>
    </div>
  </article>`;
}

function renderList() {
  const filtered = sortItems(state.items.filter(itemMatches));
  const slice = filtered.slice(0, state.shown);
  $('#cards').innerHTML = slice.map(cardHTML).join('');
  const rc = $('#result-count');
  if (rc) rc.innerHTML = `<strong>${filtered.length.toLocaleString()}</strong>건`;
  $('#empty').hidden = filtered.length > 0;
  $('#cards').hidden = filtered.length === 0;
  $('#load-more').hidden = filtered.length <= state.shown;
  renderActiveFilters();
  const mr = $('#match-result');
  if (state.matchOnly) mr.hidden = true;
}

function renderActiveFilters() {
  const f = state.filters;
  const chips = [];
  if (f.q) chips.push(['q', `검색: ${f.q}`]);
  if (f.major !== 'all') chips.push(['major', MAJORS[f.major]]);
  f.tags.forEach((t) => chips.push(['tag:' + t, TAGS[t] || t]));
  if (f.life) chips.push(['life', f.life]);
  if (f.region) chips.push(['region', f.region]);
  if (f.status) chips.push(['status', STATUS_LABEL[f.status] || f.status]);
  if (state.matchOnly) chips.push(['match', '내 조건 부합만']);
  const box = $('#active-filters');
  if (!chips.length) { box.hidden = true; box.innerHTML = ''; return; }
  box.hidden = false;
  box.innerHTML = chips.map(([k, label]) => `<span class="chip">${esc(label)}<button type="button" data-remove="${esc(k)}" aria-label="${esc(label)} 필터 해제">✕</button></span>`).join('')
    + `<span class="chip" style="background:#fff;border-style:dashed"><button type="button" data-remove="all" style="font-weight:700">전체 해제</button></span>`;
}

/* ───────────────────────────── 상세 */
const CHECK_VERDICT = { ok: '해당', no: '미해당', unknown: '확인 필요' };

function buildChecks(it, d) { return buildChecksCore(store.profile || {}, it, d); }
function buildDocs(it, d) { return buildDocsCore(d, it); }

/* PDF 표는 [[표]]{…}[[/표]] 블록으로 들어 있다. 실제 <table>로 그려 읽기 좋게 만든다. */
function tableHTML(data) {
  const rows = Array.isArray(data.rows) ? data.rows : [];
  const head = Number(data.head) || 0;
  const body = rows.map((row, ri) => {
    const cells = (row || []).map((c) => {
      if (!c || !c.t) return '';
      const tag = ri < head ? 'th' : 'td';
      const span = `${c.cs > 1 ? ` colspan="${c.cs}"` : ''}${c.rs > 1 ? ` rowspan="${c.rs}"` : ''}`;
      return `<${tag}${span}>${esc(c.t)}</${tag}>`;
    }).join('');
    return cells ? `<tr>${cells}</tr>` : '';
  }).join('');
  return `<div class="d-table-wrap"><table class="d-table">${body}</table></div>`;
}

function renderRich(text = '') {
  const parts = String(text || '').split(/(\[\[표\]\][\s\S]*?\[\[\/표\]\])/);
  return parts.map((part) => {
    if (part.startsWith('[[표]]')) {
      try {
        return tableHTML(JSON.parse(part.slice(5, -6)));
      } catch {
        return '';
      }
    }
    return esc(part);
  }).join('');
}

function buildSteps(d) {
  const lines = splitLines(d.method);
  return lines.slice(0, 8);
}

function downloadICS(it, d) {
  const body = icsFor(it, d);
  if (!body) { toast('마감일이 있는 제도만 캘린더에 저장할 수 있습니다.'); return; }
  const blob = new Blob([body], { type: 'text/calendar;charset=utf-8' });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = `bokji-pick-${it.id}.ics`;
  a.click();
  URL.revokeObjectURL(a.href);
  toast('캘린더 파일(.ics)을 내려받았습니다.');
}

async function openDetail(id) {
  const it = state.items.find((x) => x.id === id);
  if (!it) return;
  const modal = $('#detail-modal');
  $('#detail-body').innerHTML = '<div style="padding:60px 28px;text-align:center;color:#5d6b82">불러오는 중…</div>';
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  const map = await loadDetails();
  const d = map[id] || {};
  const checks = buildChecks(it, d);
  const docs = buildDocs(it, d);
  const steps = buildSteps(d);
  const saved = store.saved.has(id);
  const applied = store.applied.has(id);
  const docState = store.docs[id] || [];
  const periodText = d.periodText || it.p || '';
  const ddayText = it.d != null && it.s !== 'always' ? `D-${Math.max(it.d, 0)}` : '';
  const hasICS = /(\d{4}-\d{2}-\d{2})\s*$/.test(periodText) || /마감|까지/.test(periodText);
  const isBiz = it.src === 'bizinfo';

  $('#detail-body').innerHTML = `
    <div class="detail-head">
      <div class="detail-badges">
        ${it.m.map((m) => `<span class="chip-major badge-major ${m}">${esc(MAJORS[m] || m)}</span>`).join('')}
        ${statusChip(it)}
      </div>
      <h2 id="d-title">${esc(it.t)}</h2>
      <p class="detail-org">${esc(it.o || '')}${d.orgSub ? ` · 운영 ${esc(d.orgSub)}` : ''}</p>
      <div class="detail-meta">
        <span class="pill">📍 ${esc(it.r || '전국')}</span>
        <span class="pill">🗓 ${esc(periodText.slice(0, 40) || '상시')}${ddayText ? ` (${ddayText})` : ''}</span>
        <span class="pill">🏷 ${it.g.map((g) => '#' + (TAGS[g] || g)).join(' ')}</span>
      </div>
    </div>
    <div class="detail-body">
      ${it.y && !String(d.benefit || '').slice(0, 40).startsWith(String(it.y).slice(0, 40)) ? `<div class="d-sec"><h3><span class="ico">要</span>한눈에 요약</h3><div class="d-summary-box d-text">${esc(it.y)}</div></div>` : ''}

      <div class="d-sec" id="sec-benefit">
        <h3><span class="ico">💰</span>지원 내용</h3>
        <div class="d-text">${d.benefit ? renderRich(d.benefit) : '지원 내용은 원문 안내를 확인하세요.'}</div>
      </div>

      <div class="d-sec" id="sec-target">
        <h3><span class="ico">✓</span>자격 요건 <span class="muted small" style="font-weight:500">— 내 조건과 대조(참고용)</span></h3>
        ${d.target ? `<div class="d-text" style="margin-bottom:10px">${renderRich(d.target)}</div>` : ''}
        <div class="d-chk">
          ${checks.map((c, i) => `
            <label>
              <input type="checkbox" data-check="${i}" ${store.docs[`chk-${id}-${i}`] ? 'checked' : ''} />
              <span>${esc(c.label)}</span>
              <span class="verdict ${c.verdict}">${CHECK_VERDICT[c.verdict]}</span>
            </label>`).join('') || '<p class="muted small">자격 요건 상세는 원문 안내를 확인하세요.</p>'}
        </div>
      </div>

      ${d.exclude ? `<div class="d-sec"><h3><span class="ico">!</span>제외 대상·주의사항</h3><div class="d-callout">${renderRich(d.exclude)}</div></div>` : ''}

      <div class="d-sec">
        <h3><span class="ico">📝</span>신청 기간·방법</h3>
        <div class="d-text" style="margin-bottom:8px"><strong>신청 기간</strong> · ${esc(periodText || '상시')}</div>
        ${steps.length
          ? `<ol class="d-steps">${steps.map((s) => `<li>${esc(s)}</li>`).join('')}</ol>`
          : `<div class="d-text">${renderRich(d.method || '신청 방법은 원문 안내를 확인하세요.')}</div>`}
      </div>

      <div class="d-sec">
        <h3><span class="ico">📎</span>필요 서류 <span class="muted small" style="font-weight:500">${docs.common ? (isBiz ? '— 공고문 확인' : `— ${esc(docs.label || '복지급여 신청 공통 서류')}`) : `— ${esc(docs.label || '체크하며 준비하세요')}`}</span></h3>
        ${docs.common && isBiz
          ? `<div class="d-note d-text">이 공고의 제출 서류·서식은 원문 공고문과 첨부파일(신청서식)에 있습니다. 아래 ‘공고 원문 바로가기’에서 확인하세요.</div>`
          : `<div class="d-chk">
          ${docs.items.map((doc, i) => `
            <label>
              <input type="checkbox" data-doc="${i}" ${docState.includes(i) ? 'checked' : ''} />
              <span>${esc(doc)}</span>
            </label>`).join('')}
        </div>`}
        ${docs.common && !isBiz ? '<p class="muted small" style="margin-top:8px">제도별로 추가 서류(임대차계약서·재학증명서·진단서 등)를 요구할 수 있습니다. 신청 전 담당 기관에 확인하세요.</p>' : ''}
      </div>

      <div class="d-sec">
        <h3><span class="ico">☎</span>문의처</h3>
        <div class="d-text">${renderRich(d.contact || `${it.o} 대표 안내`)}</div>
      </div>

      ${d.notice ? `<div class="d-sec"><h3><span class="ico">＋</span>알아두면 좋은 점</h3><div class="d-note d-text">${renderRich(d.notice)}</div></div>` : ''}
      ${d.faq ? `<div class="d-sec"><h3><span class="ico">?</span>자주 묻는 질문</h3><div class="d-text">${renderRich(d.faq)}</div></div>` : ''}

      <div class="d-sec">
        <h3><span class="ico">↗</span>출처·원문</h3>
        <div class="d-source">
          <span>자료: ${esc(d.sourceName || '공식 자료')}</span>
          ${d.updatedAt ? `<span>원문 최종수정: ${esc(d.updatedAt)}</span>` : ''}
          <span>링크 확인: ${d.urlStatus ? `HTTP ${esc(String(d.urlStatus))}` : '수집 시 자동 확인'}${d.deadUrl ? ` · 안내 링크 변경(${esc(d.deadUrl)})` : ''}</span>
          <span>복지픽은 정부기관이 공개한 자료를 정리해 안내하며, 신청·심사는 해당 기관이 진행합니다.</span>
        </div>
      </div>
    </div>
    <div class="detail-actions">
      <button type="button" class="btn btn-primary primary-apply" data-apply-url="${esc(d.applyUrl || it.id)}">${esc(d.applyLabel || '공식 안내 페이지')} 바로가기</button>
      <button type="button" class="btn btn-ghost save-btn ${saved ? 'on' : ''}" data-save="${esc(id)}">${saved ? '♥ 찜 완료' : '♡ 찜하기'}</button>
      <button type="button" class="btn btn-ghost applied-btn ${applied ? 'on' : ''}" data-applied="${esc(id)}">${applied ? '✓ 신청 완료' : '신청 완료 표시'}</button>
      ${hasICS ? `<button type="button" class="btn btn-ghost" data-ics="${esc(id)}">🗓 마감일 저장</button>` : ''}
    </div>`;

  // 문서 체크 상태 저장
  $$('#detail-body input[data-doc]').forEach((el) => {
    el.addEventListener('change', () => {
      const idx = Number(el.dataset.doc);
      const cur = new Set(store.docs[id] || []);
      el.checked ? cur.add(idx) : cur.delete(idx);
      store.docs[id] = [...cur];
      persist();
    });
  });
  $$('#detail-body input[data-check]').forEach((el) => {
    el.addEventListener('change', () => {
      const key = `chk-${id}-${el.dataset.check}`;
      if (el.checked) store.docs[key] = true; else delete store.docs[key];
      persist();
    });
  });

  const applyBtn = $('#detail-body [data-apply-url]');
  if (applyBtn) {
    applyBtn.addEventListener('click', () => {
      const url = applyBtn.dataset.applyUrl;
      if (/^https?:/.test(url)) window.open(url, '_blank', 'noopener');
      else toast('원문 링크가 없습니다.');
    });
  }
  const icsBtn = $('#detail-body [data-ics]');
  if (icsBtn) icsBtn.addEventListener('click', () => downloadICS(it, d));
}

/* ───────────────────────────── 찜/신청완료 */
function toggleSave(id) {
  if (store.saved.has(id)) { store.saved.delete(id); toast('찜을 해제했습니다.'); }
  else { store.saved.add(id); toast('내 혜택함에 담았습니다.'); }
  persist();
  refreshSaveButtons();
}
function toggleApplied(id) {
  if (store.applied.has(id)) { store.applied.delete(id); toast('신청 완료 표시를 해제했습니다.'); }
  else { store.applied.add(id); toast('신청 완료로 표시했습니다.'); }
  persist();
  const btn = $(`#detail-body [data-applied="${id}"]`);
  if (btn) {
    btn.classList.toggle('on', store.applied.has(id));
    btn.textContent = store.applied.has(id) ? '✓ 신청 완료' : '신청 완료 표시';
  }
}
function refreshSaveButtons() {
  $$('[data-save]').forEach((btn) => {
    const id = btn.dataset.save;
    const on = store.saved.has(id);
    btn.classList.toggle('on', on);
    if (btn.classList.contains('card-save')) {
      btn.textContent = on ? '♥' : '♡';
      btn.setAttribute('aria-label', on ? '찜 해제' : '찜하기');
    } else {
      btn.textContent = on ? '♥ 찜 완료' : '♡ 찜하기';
    }
  });
}
function updateCounts() {
  const n = store.saved.size;
  const el = $('#mybox-count');
  if (el) { el.textContent = n; el.hidden = n === 0; }
  const cs = $('#cnt-saved'); if (cs) cs.textContent = n;
  const ca = $('#cnt-applied'); if (ca) ca.textContent = store.applied.size;
}

/* ───────────────────────────── 내 혜택함 · 입장 게이트 · 이용권 */
function openMybox(tab = 'saved') {
  $('#mybox-modal').hidden = false;
  document.body.style.overflow = 'hidden';
  // 회원인데 이용권이 없으면(로그인 직후·만료) 뉴스픽 기사 입장 게이트를 먼저 보여 줍니다.
  if (store.user && !(store.ticket && store.ticket.active && ticketRemainingMs() > 0)) {
    showGate();
    return;
  }
  showBox(tab);
}

function showBox(tab = 'saved') {
  $('#gate-view').hidden = true;
  $('#mybox-tabs').hidden = false;
  $('#mybox-body').hidden = false;
  renderMybox(tab);
  renderTicketBanner();
  $$('.mybox-tabs button').forEach((b) => b.classList.toggle('active', b.dataset.box === tab));
}

function ticketRemainingMs() {
  const t = store.ticket;
  if (!t || !t.active || !t.expiresAt) return 0;
  const ms = Date.parse(t.expiresAt) - Date.now();
  return Number.isFinite(ms) ? Math.max(0, ms) : 0;
}

function fmtRemain(ms) {
  const s = Math.max(0, Math.ceil(ms / 1000));
  const m = Math.floor(s / 60);
  return m > 0 ? `${m}분 ${String(s % 60).padStart(2, '0')}초` : `${s}초`;
}

function resetLabel() {
  const iso = store.ticket && store.ticket.resetAt;
  const d = iso ? new Date(iso) : null;
  if (!d || Number.isNaN(d.getTime())) return '24:00';
  const label = d.toLocaleTimeString('ko-KR', { hour: '2-digit', minute: '2-digit', hour12: false });
  // 자정은 00:00 대신 '24:00'으로 표시합니다(매일 24시 리셋).
  return label === '00:00' ? '24:00' : label;
}

let ticketTimer = null;
function startTicketClock() {
  clearInterval(ticketTimer);
  if (!store.user) return;
  ticketTimer = setInterval(() => {
    if (!store.ticket || !store.ticket.active) return;
    const ms = ticketRemainingMs();
    if (ms <= 0) {
      // 1시간(또는 자정)이 지나면 이용권이 끝납니다. 세션도 함께 끝났는지 서버에 확인합니다.
      store.ticket = { ...store.ticket, active: false, remainingMs: 0 };
      store.gatePassed = false;
      renderAuthSlot();
      renderTicketBanner();
      toast('이용권이 만료되었습니다. 뉴스픽 기사를 읽고 다시 발급받아 주세요.');
      checkAuth();
      return;
    }
    const pill = $('#ticket-pill');
    if (pill) pill.textContent = `⏱ ${fmtRemain(ms)} · ${resetLabel()} 리셋`;
    const banner = $('#ticket-banner-remain');
    if (banner) banner.textContent = fmtRemain(ms);
  }, 1000);
}

function renderTicketBanner() {
  const el = $('#ticket-banner');
  if (!el) return;
  if (!store.user || !(store.ticket && store.ticket.active)) { el.hidden = true; el.innerHTML = ''; return; }
  el.hidden = false;
  el.innerHTML = `⏱ <strong>1시간 이용권</strong> 사용 중 — 남은 시간 <strong id="ticket-banner-remain">${fmtRemain(ticketRemainingMs())}</strong> · 매일 <strong>${resetLabel()}(자정)</strong>에 초기화됩니다.`;
}

function gateCardHTML(a) {
  const thumb = a.image
    ? `<span class="gate-thumb" style="background-image:url('${esc(a.image)}')" aria-hidden="true"></span>`
    : '<span class="gate-thumb gate-thumb-empty" aria-hidden="true">뉴스</span>';
  return `<a class="gate-article" href="${esc(a.url)}" target="_blank" rel="noopener sponsored">
    ${thumb}
    <span class="gate-body">
      <span class="partner-kicker">제휴 · 뉴스픽</span>
      <span class="gate-title">${esc(a.title)}</span>
      <span class="gate-src">${esc(a.source || '뉴스픽')} · 새 탭에서 열림</span>
    </span>
  </a>`;
}

async function loadGateArticle() {
  if (state.gateArticle) return state.gateArticle;
  if (!state.gateLoading) {
    state.gateLoading = fetch('/api/partner/news?limit=1')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        const list = (json && json.articles) || [];
        state.gateArticle = list[0] || null;
        return state.gateArticle;
      })
      .catch(() => null);
  }
  return state.gateLoading;
}

async function showGate() {
  const gate = $('#gate-view');
  if (!gate) return;
  gate.hidden = false;
  $('#mybox-tabs').hidden = true;
  $('#mybox-body').hidden = true;
  $('#ticket-banner').hidden = true;
  const card = $('#gate-card');
  const btn = $('#gate-enter');
  btn.disabled = true;
  card.innerHTML = '<div class="gate-empty">뉴스픽 기사를 불러오는 중…</div>';
  const article = await loadGateArticle();
  if (article) {
    card.innerHTML = gateCardHTML(article);
    btn.textContent = '기사 읽고 1시간 이용권 받기';
  } else {
    card.innerHTML = '<div class="gate-empty">기사를 불러오지 못했습니다. 그래도 입장하고 1시간 이용권을 받을 수 있습니다.</div>';
    btn.textContent = '바로 입장하고 1시간 이용권 받기';
  }
  btn.disabled = false;
}

async function enterGate() {
  const btn = $('#gate-enter');
  if (!btn) return;
  const article = state.gateArticle;
  // 기사는 새 탭으로 한 번 열어 주고(팝업 차단 방지를 위해 먼저), 이용권을 발급합니다.
  if (article && article.url) window.open(article.url, '_blank', 'noopener');
  btn.disabled = true;
  btn.textContent = '이용권 발급 중…';
  try {
    const res = await fetch('/api/auth/gate', { method: 'POST', credentials: 'same-origin' });
    const json = await res.json().catch(() => ({}));
    if (!res.ok || !json.ok) {
      if (res.status === 401) {
        toast('로그인이 만료되었습니다. 다시 로그인한 뒤 이용권을 받아 주세요.');
        openAuth('login');
      } else {
        toast(json.message || '이용권을 발급하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
      }
      return;
    }
    store.ticket = json.ticket;
    store.gatePassed = true;
    renderAuthSlot();
    startTicketClock();
    showBox('saved');
    toast('1시간 이용권이 발급되었습니다. 매일 24시(자정)에 초기화됩니다.');
  } catch {
    toast('네트워크 오류로 이용권을 발급하지 못했습니다.');
  } finally {
    btn.disabled = false;
    btn.textContent = article ? '기사 읽고 1시간 이용권 받기' : '바로 입장하고 1시간 이용권 받기';
  }
}

function renderMybox(tab = 'saved') {
  const body = $('#mybox-body');
  updateCounts();
  if (tab === 'profile') {
    const p = store.profile || {};
    body.innerHTML = `
      <p class="muted small">저장한 조건은 목록 정렬과 대조에 쓰입니다.${store.user ? ' 회원 계정에도 보관됩니다.' : ' 로그인하지 않으면 이 브라우저에만 저장됩니다.'}</p>
      <div class="profile-grid">
        <div><label for="p-age">나이대</label>
          <select id="p-age">
            <option value="">선택 안 함</option>
            <option value="teen" ${p.age === 'teen' ? 'selected' : ''}>만 19세 미만</option>
            <option value="youth" ${p.age === 'youth' ? 'selected' : ''}>만 19~34세</option>
            <option value="mid" ${p.age === 'mid' ? 'selected' : ''}>만 35~49세</option>
            <option value="senior50" ${p.age === 'senior50' ? 'selected' : ''}>만 50~64세</option>
            <option value="senior" ${p.age === 'senior' ? 'selected' : ''}>만 65세 이상</option>
          </select>
        </div>
        <div><label for="p-region">거주 지역</label>
          <input id="p-region" value="${esc(p.region || '')}" placeholder="예) 서울" />
        </div>
        <div><label for="p-income">소득 상황</label>
          <select id="p-income">
            <option value="">선택 안 함</option>
            <option value="basic" ${p.income === 'basic' ? 'selected' : ''}>기초생활 수급</option>
            <option value="nearpoor" ${p.income === 'nearpoor' ? 'selected' : ''}>차상위</option>
            <option value="low" ${p.income === 'low' ? 'selected' : ''}>중위 100% 이하</option>
            <option value="general" ${p.income === 'general' ? 'selected' : ''}>일반 가구</option>
          </select>
        </div>
        <div><label for="p-house">가구 형태(쉼표로 구분)</label>
          <input id="p-house" value="${esc((p.house || []).join(','))}" placeholder="single,newlywed,child,pregnant,student,worker,smallbiz,disabled,veteran" />
        </div>
      </div>
      <div style="margin-top:16px;display:flex;gap:8px">
        <button type="button" class="btn btn-primary btn-sm" id="save-profile">조건 저장</button>
        <button type="button" class="btn btn-ghost btn-sm" id="clear-profile">조건 지우기</button>
      </div>`;
    $('#save-profile').addEventListener('click', () => {
      store.profile = {
        age: $('#p-age').value, region: $('#p-region').value.trim(), income: $('#p-income').value,
        house: $('#p-house').value.split(',').map((s) => s.trim()).filter(Boolean),
      };
      persist(); renderList(); toast('내 조건을 저장했습니다.');
    });
    $('#clear-profile').addEventListener('click', () => {
      store.profile = {}; persist(); renderMybox('profile'); renderList(); toast('조건을 지웠습니다.');
    });
    return;
  }

  const ids = [...(tab === 'saved' ? store.saved : store.applied)];
  const items = ids.map((id) => state.items.find((x) => x.id === id)).filter(Boolean);
  if (!items.length) {
    body.innerHTML = `<div class="mybox-empty">아직 ${tab === 'saved' ? '찜한' : '신청 완료 표시한'} 혜택이 없습니다.<br />목록에서 ♡를 눌러 담아 보세요.</div>`;
    return;
  }
  body.innerHTML = items.map((it) => `
    <div class="mybox-item">
      <div style="flex:1;min-width:0">
        <h4><a href="#" data-open-item="${esc(it.id)}">${esc(it.t)}</a></h4>
        <p>${esc(it.o || '')} · ${esc(it.r || '전국')} · ${STATUS_LABEL[it.s] || ''}${it.d != null && it.s !== 'always' ? ` (D-${Math.max(it.d, 0)})` : ''}</p>
      </div>
      <div class="acts">
        <button type="button" data-open-item="${esc(it.id)}">상세</button>
        <button type="button" data-remove-box="${esc(it.id)}" data-from="${tab}">삭제</button>
      </div>
    </div>`).join('');
}

/* ───────────────────────────── 인증 */
async function checkAuth() {
  try {
    const res = await fetch('/api/auth/me', { credentials: 'same-origin' });
    if (res.ok) {
      const json = await res.json();
      store.user = json.user || null;
      store.ticket = json.ticket || null;
      store.gatePassed = Boolean(json.gatePassed);
      if (store.user) await mergeServerState();
    }
  } catch { /* 비회원 */ }
  renderAuthSlot();
  startTicketClock();
}

async function mergeServerState() {
  try {
    const res = await fetch('/api/me/state', { credentials: 'same-origin' });
    if (!res.ok) return;
    const remote = await res.json();
    const saved = new Set([...(remote.saved || []), ...store.saved]);
    const applied = new Set([...(remote.applied || []), ...store.applied]);
    const docs = { ...(remote.docs || {}), ...store.docs };
    const profile = Object.keys(store.profile || {}).length ? store.profile : (remote.profile || {});
    store.saved = saved; store.applied = applied; store.docs = docs; store.profile = profile;
    saveLocal();
    await fetch('/api/me/state', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(localPayload()),
    });
  } catch { /* 무시 */ }
}

function renderAuthSlot() {
  const slot = $('#auth-slot');
  if (!slot) return;
  if (store.user) {
    const initial = (store.user.name || store.user.email || '?').slice(0, 1).toUpperCase();
    const active = Boolean(store.ticket && store.ticket.active && ticketRemainingMs() > 0);
    const pill = active
      ? `<button type="button" class="ticket-pill is-on" id="ticket-pill" data-ticket="open" title="이용권은 매일 24시(자정)에 초기화됩니다.">⏱ ${fmtRemain(ticketRemainingMs())} · ${resetLabel()} 리셋</button>`
      : `<button type="button" class="ticket-pill is-off" id="ticket-pill" data-ticket="issue" title="뉴스픽 기사를 읽고 1시간 이용권을 받으세요. 매일 24시에 초기화됩니다.">🎫 이용권 받기</button>`;
    slot.innerHTML = `
      <div class="auth-member">
        <span class="avatar" aria-hidden="true">${esc(initial)}</span>
        <span class="member-name">${esc(store.user.name || (store.user.email || '').split('@')[0] || '회원')}</span>
        ${pill}
        <button type="button" class="btn btn-ghost btn-sm" id="logout">로그아웃</button>
      </div>`;
    $('#logout').addEventListener('click', logout);
    const cta = $('#cta-signup'); if (cta) cta.hidden = true;
  } else {
    slot.innerHTML = `
      <button type="button" class="btn btn-ghost" data-auth="login">로그인</button>
      <button type="button" class="btn btn-primary" data-auth="signup">회원가입</button>`;
    const cta = $('#cta-signup'); if (cta) cta.hidden = false;
  }
}

function openAuth(tab = 'login') {
  const modal = $('#auth-modal');
  modal.hidden = false;
  document.body.style.overflow = 'hidden';
  setAuthTab(tab);
  $('#auth-error').hidden = true;
  setTimeout(() => $('#auth-email').focus(), 60);
}
function setAuthTab(tab) {
  $$('.auth-tab').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  const isSignup = tab === 'signup';
  $('#field-name').hidden = !isSignup;
  $('#field-pw2').hidden = !isSignup;
  $('#pw-hint').hidden = !isSignup;
  const submitBtn = $('#auth-submit');
  submitBtn.textContent = isSignup ? '회원가입' : '로그인';
  submitBtn.disabled = false;
  $('#auth-password').setAttribute('autocomplete', isSignup ? 'new-password' : 'current-password');
  $('#auth-modal').dataset.tab = tab;
  $('#auth-error').hidden = true;
}

async function submitAuth(e) {
  e.preventDefault();
  const tab = $('#auth-modal').dataset.tab || 'login';
  const email = $('#auth-email').value.trim();
  const password = $('#auth-password').value;
  const name = $('#auth-name').value.trim();
  const err = $('#auth-error');
  const fail = (m) => { err.textContent = m; err.hidden = false; };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return fail('이메일 주소를 확인해 주세요.');
  if (password.length < 8) return fail('비밀번호는 8자 이상이어야 합니다.');
  if (tab === 'signup') {
    if ($('#auth-password2').value !== password) return fail('비밀번호가 서로 다릅니다.');
    if (name.length < 1) return fail('이름(닉네임)을 입력해 주세요.');
  }
  const btn = $('#auth-submit');
  btn.disabled = true; btn.textContent = '처리 중…';
  try {
    const res = await fetch(tab === 'signup' ? '/api/auth/signup' : '/api/auth/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email, password, name }),
    });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      fail(json.message || '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.');
      btn.disabled = false; btn.textContent = tab === 'signup' ? '회원가입' : '로그인';
      return;
    }
    store.user = json.user;
    await fetch('/api/me/state', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(localPayload()),
    }).catch(() => {});
    // 로그인하면 세션은 1시간(자정 상한)이고, 이용권은 뉴스픽 기사를 읽고 입장해야 발급됩니다.
    store.ticket = null;
    store.gatePassed = false;
    btn.disabled = false;
    btn.textContent = tab === 'signup' ? '회원가입' : '로그인';
    $('#auth-modal').hidden = true;
    document.body.style.overflow = '';
    renderAuthSlot();
    startTicketClock();
    updateCounts();
    renderList();
    toast(tab === 'signup' ? `${store.user.name || '회원'}님, 환영합니다! 뉴스픽 기사를 읽고 1시간 이용권을 받아 주세요.` : '로그인했습니다. 뉴스픽 기사를 읽고 1시간 이용권을 받아 주세요.');
    openMybox('saved');
  } catch {
    fail('네트워크 오류로 처리하지 못했습니다.');
    btn.disabled = false; btn.textContent = tab === 'signup' ? '회원가입' : '로그인';
  }
}

async function logout() {
  await fetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
  store.user = null;
  store.ticket = null;
  store.gatePassed = false;
  clearInterval(ticketTimer);
  renderAuthSlot();
  toast('로그아웃했습니다. 저장 내용은 이 브라우저에 남아 있습니다.');
}

/* ───────────────────────────── 내 조건 매칭 UI */
function reflectMatchUI() {
  const p = store.profile || {};
  $$('#match-form [data-age]').forEach((b) => b.setAttribute('aria-pressed', String(p.age === b.dataset.age)));
  $$('#match-form [data-income]').forEach((b) => b.setAttribute('aria-pressed', String(p.income === b.dataset.income)));
  $$('#match-form [data-house]').forEach((c) => { c.checked = (p.house || []).includes(c.dataset.house); });
  const r = $('#m-region'); if (r) r.value = p.region || '';
  const count = state.items.filter((i) => matchInfo(i).ok).length;
  const box = $('#match-result');
  if (p.age || p.region || (p.house || []).length || p.income) {
    box.hidden = false;
    $('#match-count').textContent = count.toLocaleString();
  } else box.hidden = true;
}

function bindMatch() {
  $$('#match-form [data-age]').forEach((b) => b.addEventListener('click', () => {
    store.profile.age = store.profile.age === b.dataset.age ? '' : b.dataset.age;
    persist(); reflectMatchUI(); renderList();
  }));
  $$('#match-form [data-income]').forEach((b) => b.addEventListener('click', () => {
    store.profile.income = store.profile.income === b.dataset.income ? '' : b.dataset.income;
    persist(); reflectMatchUI(); renderList();
  }));
  $$('#match-form [data-house]').forEach((c) => c.addEventListener('change', () => {
    const set = new Set(store.profile.house || []);
    c.checked ? set.add(c.dataset.house) : set.delete(c.dataset.house);
    store.profile.house = [...set];
    persist(); reflectMatchUI(); renderList();
  }));
  $('#m-region').addEventListener('change', (e) => {
    store.profile.region = e.target.value;
    persist(); reflectMatchUI(); renderList();
  });
  $('#match-reset').addEventListener('click', () => {
    store.profile = {}; persist(); reflectMatchUI(); renderList(); toast('내 조건을 지웠습니다.');
  });
  $('#match-apply').addEventListener('click', () => {
    state.matchOnly = true;
    state.shown = PAGE_SIZE;
    renderList();
    $('#browse').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
}

/* ───────────────────────────── 이벤트 */
function setTagPanelCollapsed(collapsed) {
  const panel = $('#tag-panel');
  if (!panel) return;
  panel.classList.toggle('is-collapsed', collapsed);
  const btn = $('#tag-toggle');
  if (btn) {
    btn.setAttribute('aria-expanded', String(!collapsed));
    btn.textContent = collapsed ? '세부 태그 25개 전체 보기' : '세부 태그 접기';
  }
}

function bindGlobal() {
  // 탭·태그
  $('#major-tabs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-major]');
    if (!b) return;
    state.filters.major = b.dataset.major;
    state.shown = PAGE_SIZE;
    renderTabs(); renderList();
  });
  $('#tag-groups').addEventListener('click', (e) => {
    const b = e.target.closest('[data-tag]');
    if (!b) return;
    const t = b.dataset.tag;
    state.filters.tags.has(t) ? state.filters.tags.delete(t) : state.filters.tags.add(t);
    state.shown = PAGE_SIZE;
    b.setAttribute('aria-pressed', String(state.filters.tags.has(t)));
    renderList();
  });
  $('#tag-toggle').addEventListener('click', () => {
    setTagPanelCollapsed(!$('#tag-panel').classList.contains('is-collapsed'));
  });
  // 필터
  $('#f-life').addEventListener('change', (e) => { state.filters.life = e.target.value; state.shown = PAGE_SIZE; renderList(); });
  $('#f-region').addEventListener('change', (e) => { state.filters.region = e.target.value; state.shown = PAGE_SIZE; renderList(); });
  $('#f-status').addEventListener('change', (e) => { state.filters.status = e.target.value; state.shown = PAGE_SIZE; renderList(); });
  $('#f-sort').addEventListener('change', (e) => { state.filters.sort = e.target.value; renderList(); });
  $('#reset-all').addEventListener('click', resetAll);
  $('#load-more').addEventListener('click', () => { state.shown += PAGE_SIZE; renderList(); });

  $('#active-filters').addEventListener('click', (e) => {
    const b = e.target.closest('[data-remove]');
    if (!b) return;
    const k = b.dataset.remove;
    if (k === 'all') return resetAll();
    if (k === 'q') { state.filters.q = ''; $('#q').value = ''; }
    else if (k === 'major') state.filters.major = 'all';
    else if (k === 'life') { state.filters.life = ''; $('#f-life').value = ''; }
    else if (k === 'region') { state.filters.region = ''; $('#f-region').value = ''; }
    else if (k === 'status') { state.filters.status = ''; $('#f-status').value = ''; }
    else if (k === 'match') state.matchOnly = false;
    else if (k.startsWith('tag:')) { state.filters.tags.delete(k.slice(4)); renderTabs(); }
    state.shown = PAGE_SIZE;
    renderList();
  });

  // 검색
  $('#search-form').addEventListener('submit', (e) => {
    e.preventDefault();
    state.filters.q = $('#q').value.trim();
    state.shown = PAGE_SIZE;
    renderList();
    $('#browse').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });
  $('#quick-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-q]');
    if (!b) return;
    $('#q').value = b.dataset.q;
    state.filters.q = b.dataset.q;
    state.shown = PAGE_SIZE;
    renderList();
    $('#browse').scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // 카드 클릭
  $('#cards').addEventListener('click', (e) => {
    const save = e.target.closest('[data-save]');
    if (save) { e.stopPropagation(); toggleSave(save.dataset.save); return; }
    const card = e.target.closest('.card');
    if (card) openDetail(card.dataset.id);
  });
  $('#cards').addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      const card = e.target.closest('.card');
      if (card) { e.preventDefault(); openDetail(card.dataset.id); }
    }
  });

  // 모달 공통
  document.addEventListener('click', (e) => {
    const closer = e.target.closest('[data-close]');
    if (closer) {
      const modal = closer.closest('.modal');
      if (modal) { modal.hidden = true; document.body.style.overflow = ''; }
    }
    const authBtn = e.target.closest('[data-auth]');
    if (authBtn) openAuth(authBtn.dataset.auth);
    const saveBtn = e.target.closest('[data-save]');
    if (saveBtn && !saveBtn.classList.contains('card-save')) toggleSave(saveBtn.dataset.save);
    const appliedBtn = e.target.closest('[data-applied]');
    if (appliedBtn) toggleApplied(appliedBtn.dataset.applied);
    const openItem = e.target.closest('[data-open-item]');
    if (openItem) {
      e.preventDefault();
      $('#mybox-modal').hidden = true;
      openDetail(openItem.dataset.openItem);
      return;
    }
    const rm = e.target.closest('[data-remove-box]');
    if (rm) {
      const id = rm.dataset.removeBox;
      (rm.dataset.from === 'applied' ? store.applied : store.saved).delete(id);
      persist(); renderMybox(rm.dataset.from); renderList();
    }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      $$('.modal').forEach((m) => { m.hidden = true; });
      document.body.style.overflow = '';
    }
  });

  // 내 혜택함
  $('#open-mybox').addEventListener('click', () => openMybox('saved'));
  $$('.mybox-tabs button').forEach((b) => b.addEventListener('click', () => renderMybox(b.dataset.box)));
  $('#cta-signup').addEventListener('click', () => openAuth('signup'));

  // 뉴스픽 기사 입장 게이트
  const gateBtn = $('#gate-enter');
  if (gateBtn) gateBtn.addEventListener('click', enterGate);
  // 헤더 이용권 표시(남은 시간 / 이용권 받기)
  $('#auth-slot').addEventListener('click', (e) => {
    const pill = e.target.closest('[data-ticket]');
    if (pill) { openMybox('saved'); }
  });

  // 인증 모달
  $$('.auth-tab').forEach((b) => b.addEventListener('click', () => setAuthTab(b.dataset.tab)));
  $('#auth-form').addEventListener('submit', submitAuth);

  // 모바일 메뉴
  $('#menu-btn').addEventListener('click', () => {
    const open = $('.gnb').classList.toggle('open');
    $('#menu-btn').setAttribute('aria-expanded', String(open));
  });
  $$('.gnb a').forEach((a) => a.addEventListener('click', () => {
    if (a.classList.contains('gnb-mybox')) { openMybox('saved'); }
  }));
}

function resetAll() {
  state.filters = { major: 'all', tags: new Set(), life: '', region: '', status: '', sort: 'reco', q: '' };
  state.matchOnly = false;
  state.shown = PAGE_SIZE;
  $('#q').value = ''; $('#f-life').value = ''; $('#f-region').value = ''; $('#f-status').value = ''; $('#f-sort').value = 'reco';
  renderTabs(); renderList();
}

/* ───────────────────────────── 뉴스픽 파트너스 카드 (pn=661) */
function partnerCardHTML(a) {
  const thumb = a.image
    ? `<span class="partner-thumb" style="background-image:url('${esc(a.image)}')" aria-hidden="true"></span>`
    : '<span class="partner-thumb partner-thumb-empty" aria-hidden="true">뉴스</span>';
  return `<a class="partner-card" href="${esc(a.url)}" target="_blank" rel="noopener sponsored">
    ${thumb}
    <span class="partner-body">
      <span class="partner-kicker">제휴 · 뉴스픽</span>
      <span class="partner-title">${esc(a.title)}</span>
      <span class="partner-src">${esc(a.source || '뉴스픽')}</span>
    </span>
  </a>`;
}

async function loadPartner() {
  try {
    const res = await fetch('/api/partner/news?limit=3');
    if (!res.ok) return;
    const json = await res.json();
    const list = (json.articles || []).slice(0, 3);
    if (!list.length) return;
    state.partner = list;
    state.gateArticle = state.gateArticle || list[0];
    $('#partner-cards').innerHTML = list.map(partnerCardHTML).join('');
    $('#partner-strip').hidden = false;
  } catch { /* 카드 없이 그대로 */ }
}

/* ───────────────────────────── 로그인 결과 안내 */
const LOGIN_MESSAGES = {
  ok: '로그인했습니다. 뉴스픽 기사를 읽고 1시간 이용권을 받아 주세요.',
  joined: '회원가입이 끝났습니다. 뉴스픽 기사를 읽고 1시간 이용권을 받아 주세요.',
  oauth_pending: '이 로그인은 준비 중입니다. 아이디·비밀번호로 로그인해 주세요.',
  cancelled: '로그인을 취소했습니다.',
  missing_code: '로그인 응답이 올바르지 않습니다. 다시 시도해 주세요.',
  bad_state: '로그인 요청이 만료되었습니다. 다시 시도해 주세요.',
  token_failed: '로그인 토큰을 받지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
  userinfo_failed: '계정 정보를 받지 못했습니다. 다시 시도해 주세요.',
  signup_failed: '회원 정보를 저장하지 못했습니다. 잠시 뒤 다시 시도해 주세요.',
};

/* ───────────────────────────── 시작 */
async function boot() {
  loadLocal();
  bindGlobal();
  bindMatch();
  try {
    await loadData();
  } catch (e) {
    $('#cards').innerHTML = `<div class="empty" style="grid-column:1/-1"><p class="empty-emoji">⚠️</p><p>자료를 불러오지 못했습니다.</p><p class="muted small">잠시 후 새로고침해 주세요.</p></div>`;
    return;
  }
  // URL 파라미터
  const params = new URLSearchParams(location.search);
  if (params.get('q')) { state.filters.q = params.get('q'); $('#q').value = params.get('q'); }
  if (params.get('tag')) { state.filters.tags.add(params.get('tag')); }
  if (params.get('major')) state.filters.major = params.get('major');

  renderTabs();
  renderList();
  loadPartner();
  // 좁은 화면에서는 25개 태그를 접어 두고, 필요할 때 펼친다.
  setTagPanelCollapsed(window.matchMedia('(max-width: 720px)').matches);
  reflectMatchUI();
  updateCounts();
  await checkAuth();
  updateCounts();
  renderList();

  // 로그인·이용권 안내 (?login=ok·joined·cancelled, SNS 콜백에서 돌아온 경우)
  const login = params.get('login');
  if (login) {
    const msg = LOGIN_MESSAGES[login] || '';
    if (msg) toast(msg);
    if ((login === 'ok' || login === 'joined') && store.user) openMybox('saved');
    params.delete('login'); params.delete('provider');
    const qs = params.toString();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}${location.hash || ''}`);
  }
  // 다른 페이지의 '로그인'·'회원가입' 링크(/?auth=login)로 들어온 경우
  if (params.get('auth') === 'login' || params.get('auth') === 'signup') {
    openAuth(params.get('auth'));
    params.delete('auth');
    const qs = params.toString();
    history.replaceState(null, '', `${location.pathname}${qs ? `?${qs}` : ''}`);
  }
}

boot();
