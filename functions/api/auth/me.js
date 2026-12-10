import { json, readSession, ensureKV, publicUser } from '../_lib.js';

export async function onRequestGet({ request, env }) {
  const kvErr = ensureKV(env); if (kvErr) return kvErr;
  const sess = await readSession(request, env);
  if (!sess) return json({ user: null }, 200);
  const email = await env.BOKJI_KV.get(`uid:${sess.uid}`);
  if (!email) return json({ user: null }, 200);
  const rec = JSON.parse((await env.BOKJI_KV.get(`user:${email}`)) || 'null');
  return json({ user: rec ? publicUser(rec) : null }, 200);
}
