import { json, readSession, ensureKV } from '../_lib.js';

const EMPTY = { saved: [], applied: [], docs: {}, profile: {}, updatedAt: null };

function normalize(input) {
  const out = { saved: [], applied: [], docs: {}, profile: {} };
  if (Array.isArray(input?.saved)) out.saved = input.saved.filter((x) => typeof x === 'string').slice(0, 800);
  if (Array.isArray(input?.applied)) out.applied = input.applied.filter((x) => typeof x === 'string').slice(0, 800);
  if (input?.docs && typeof input.docs === 'object') {
    const entries = Object.entries(input.docs).slice(0, 800);
    for (const [k, v] of entries) {
      if (typeof v === 'boolean') out.docs[k] = v;
      else if (Array.isArray(v)) out.docs[k] = v.filter((n) => Number.isInteger(n)).slice(0, 40);
    }
  }
  if (input?.profile && typeof input.profile === 'object') {
    const p = input.profile;
    out.profile = {
      age: typeof p.age === 'string' ? p.age.slice(0, 12) : '',
      region: typeof p.region === 'string' ? p.region.slice(0, 20) : '',
      income: typeof p.income === 'string' ? p.income.slice(0, 12) : '',
      house: Array.isArray(p.house) ? p.house.filter((x) => typeof x === 'string').slice(0, 12) : [],
    };
  }
  return out;
}

export async function onRequestGet({ request, env }) {
  const kvErr = ensureKV(env); if (kvErr) return kvErr;
  const sess = await readSession(request, env);
  if (!sess) return json({ ...EMPTY }, 401);
  const raw = await env.BOKJI_KV.get(`state:${sess.uid}`);
  return json(raw ? JSON.parse(raw) : { ...EMPTY }, 200);
}

export async function onRequestPut({ request, env }) {
  const kvErr = ensureKV(env); if (kvErr) return kvErr;
  const sess = await readSession(request, env);
  if (!sess) return json({ ok: false, message: '로그인이 필요합니다.' }, 401);
  let body;
  try { body = await request.json(); } catch { return json({ ok: false, message: '잘못된 요청입니다.' }, 400); }
  const state = normalize(body);
  state.updatedAt = new Date().toISOString();
  await env.BOKJI_KV.put(`state:${sess.uid}`, JSON.stringify(state));
  return json({ ok: true, state }, 200);
}
