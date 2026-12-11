#!/usr/bin/env node
// 로컬 확인용 서버: public/ 정적 파일 + Pages Functions(API) 실행. KV는 메모리.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve('public');
const PORT = Number(process.env.PORT || 8788);

const kvMap = new Map();
const env = {
  SESSION_SECRET: 'local-dev-secret',
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || '',
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || '',
  KAKAO_CLIENT_ID: process.env.KAKAO_CLIENT_ID || '',
  KAKAO_CLIENT_SECRET: process.env.KAKAO_CLIENT_SECRET || '',
  BOKJI_KV: {
    async get(k) { return kvMap.has(k) ? kvMap.get(k) : null; },
    async put(k, v) { kvMap.set(k, v); },
    async delete(k) { kvMap.delete(k); },
    async list({ prefix = '' } = {}) {
      return { keys: [...kvMap.keys()].filter((x) => x.startsWith(prefix)).map((name) => ({ name })) };
    },
  },
};

const routes = {
  'api/auth/signup': () => import('../functions/api/auth/signup.js'),
  'api/auth/login': () => import('../functions/api/auth/login.js'),
  'api/auth/logout': () => import('../functions/api/auth/logout.js'),
  'api/auth/me': () => import('../functions/api/auth/me.js'),
  'api/auth/providers': () => import('../functions/api/auth/providers.js'),
  'api/auth/gate': () => import('../functions/api/auth/gate.js'),
  'api/auth/google': () => import('../functions/api/auth/google.js'),
  'api/auth/google/callback': () => import('../functions/api/auth/google/callback.js'),
  'api/auth/kakao': () => import('../functions/api/auth/kakao.js'),
  'api/auth/kakao/callback': () => import('../functions/api/auth/kakao/callback.js'),
  'api/partner/news': () => import('../functions/api/partner/news.js'),
  'api/me/state': () => import('../functions/api/me/state.js'),
};

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8', '.xml': 'application/xml; charset=utf-8', '.ico': 'image/x-icon',
};

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const p = url.pathname.replace(/^\//, '');

  if (p.startsWith('api/')) {
    const key = p.replace(/\/$/, '');
    const loader = routes[key];
    if (!loader) { res.writeHead(404, { 'Content-Type': 'application/json' }); return res.end('{"ok":false}'); }
    const mod = await loader();
    const method = req.method;
    const fn = mod[`onRequest${method[0]}${method.slice(1).toLowerCase()}`] || mod.onRequest;
    if (!fn) { res.writeHead(405); return res.end(); }
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const request = new Request(`http://localhost:${PORT}/${p}`, {
      method,
      headers: Object.entries(req.headers).map(([k, v]) => [k, Array.isArray(v) ? v.join(',') : v]),
      body: ['GET', 'HEAD'].includes(method) ? undefined : Buffer.concat(chunks),
    });
    const out = await fn({ request, env, params: {} });
    const headers = {};
    for (const [k, v] of out.headers.entries()) {
      headers[k] = headers[k] ? `${headers[k]}, ${v}` : v;
    }
    res.writeHead(out.status, headers);
    return res.end(Buffer.from(await out.arrayBuffer()));
  }

  let file = path.join(ROOT, p || 'index.html');
  if (fs.existsSync(file) && fs.statSync(file).isDirectory()) file = path.join(file, 'index.html');
  if (!fs.existsSync(file)) file = path.join(ROOT, '404.html');
  const ext = path.extname(file);
  res.writeHead(fs.existsSync(file) ? (file.endsWith('404.html') ? 404 : 200) : 404, { 'Content-Type': MIME[ext] || 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

server.listen(PORT, () => console.log(`bokji-pick local: http://localhost:${PORT}`));
