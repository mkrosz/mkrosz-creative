// =====================================================================
//  Confere os links do portfólio (Action "Links quebrados", toda semana):
//  links dos projetos, redes sociais, certificados e as imagens/vídeos do
//  storage. Link que sumiu (404/410) ou site que não existe mais vira um
//  aviso na aba "Alertas" do painel.
//
//  Sites que bloqueiam robôs (403, 429, 999 do LinkedIn…) não dá para
//  conferir daqui: entram só no log, sem alarme falso.
//
//    node scripts/check-links.mjs
// =====================================================================
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../shared/config.js';
import { notify } from './notify.mjs';

const TIMEOUT = 20000;
const PARALLEL = 6;
const UA = 'Mozilla/5.0 (compatible; portfolio-link-check/1.0; +https://github.com/)';

async function portfolio() {
  const res = await fetch(`${SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/get_portfolio`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!res.ok) throw new Error(`Supabase respondeu ${res.status}`);
  return res.json();
}

// lista de { url, onde }: o mesmo link em dois lugares é conferido uma vez só
function collect(data) {
  const map = new Map();
  const add = (url, where) => {
    if (typeof url !== 'string' || !/^https?:\/\//i.test(url)) return;
    const clean = url.split('#')[0];
    if (!map.has(clean)) map.set(clean, []);
    map.get(clean).push(where);
  };
  for (const p of data.projects || []) {
    const name = `Projeto "${p.title}"`;
    add(p.cover_url, `${name} · capa`);
    for (const l of p.links || []) add(l.url, `${name} · link ${l.label || l.platform || ''}`.trim());
    for (const m of p.media || []) {
      add(m.url, `${name} · mídia${m.caption ? ` "${m.caption}"` : ''}`);
      add(m.poster, `${name} · capa de vídeo`);
    }
  }
  for (const s of data.socials || []) add(s.url, `Rede social ${s.label || s.platform || ''}`.trim());
  for (const e of data.education || []) {
    add(e.credential_url, `Formação "${e.title}" · credencial`);
    add(e.certificate_url, `Formação "${e.title}" · certificado`);
    add(e.logo_url, `Formação "${e.title}" · logo`);
  }
  const st = data.settings || {};
  for (const k of ['logo_url', 'logo_dark_url', 'about_image_url']) add(st[k], `Configurações · ${k}`);
  return [...map].map(([url, where]) => ({ url, where }));
}

async function check(url) {
  const tryOnce = async (method) => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), TIMEOUT);
    try {
      const res = await fetch(url, { method, redirect: 'follow', signal: ctrl.signal, headers: { 'User-Agent': UA, Accept: '*/*' } });
      res.body?.cancel?.().catch?.(() => {});
      return { status: res.status };
    } catch (err) {
      const code = err.cause?.code || err.code || '';
      return { error: err.name === 'AbortError' ? 'TIMEOUT' : code || err.message };
    } finally {
      clearTimeout(t);
    }
  };
  let r = await tryOnce('HEAD');
  // muitos sites não aceitam HEAD: confirma com GET antes de acusar
  if (r.error || r.status >= 400) r = await tryOnce('GET');
  // erro passageiro: uma segunda chance
  if (r.error === 'TIMEOUT' || r.status >= 500) r = await tryOnce('GET');
  return r;
}

const DEAD_STATUS = new Set([404, 410]);
const DEAD_ERRORS = new Set(['ENOTFOUND', 'EAI_AGAIN', 'ECONNREFUSED', 'ERR_TLS_CERT_ALTNAME_INVALID', 'CERT_HAS_EXPIRED']);

async function main() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    console.log('shared/config.js sem Supabase (modo demonstração): nada para conferir.');
    return;
  }
  const links = collect(await portfolio());
  console.log(`Conferindo ${links.length} links…`);
  const results = [];
  let next = 0;
  await Promise.all(Array.from({ length: PARALLEL }, async () => {
    while (next < links.length) {
      const item = links[next++];
      const r = await check(item.url);
      results.push({ ...item, ...r });
    }
  }));

  const dead = results.filter((r) => DEAD_STATUS.has(r.status) || DEAD_ERRORS.has(r.error));
  const unsure = results.filter((r) => !dead.includes(r) && (r.error || r.status >= 400));
  for (const r of results) console.log(`${dead.includes(r) ? 'QUEBRADO' : unsure.includes(r) ? 'incerto ' : 'ok      '} ${r.status || r.error}  ${r.url}`);
  console.log(`\n${results.length - dead.length - unsure.length} ok · ${dead.length} quebrados · ${unsure.length} não deu para conferir (site bloqueia robôs ou fora do ar agora)`);

  if (dead.length) {
    const body = dead.slice(0, 20).map((r) => `• ${r.where[0]}${r.where.length > 1 ? ` (+${r.where.length - 1})` : ''}: ${r.status || r.error} — ${r.url}`).join('\n')
      + (dead.length > 20 ? `\n…e mais ${dead.length - 20}.` : '');
    const run = process.env.GITHUB_RUN_URL || '';
    await notify({ level: 'alerta', title: `${dead.length} link${dead.length > 1 ? 's' : ''} quebrado${dead.length > 1 ? 's' : ''} no portfólio`, body, link: run, source: 'links' });
    // a Action fica vermelha (aparece no GitHub também)
    process.exitCode = 1;
  }
}

main().catch(async (err) => {
  console.error(err);
  await notify({ level: 'alerta', title: 'A conferência de links não rodou', body: err.message, link: process.env.GITHUB_RUN_URL || '', source: 'links' });
  process.exitCode = 1;
});
