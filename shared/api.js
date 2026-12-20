// Camada de dados LEVE do site público: nada de SDK, só fetch.
// Uma única chamada à função SQL get_portfolio() traz tudo (settings, redes,
// tags, projetos com mídias/links e trajetória) em um JSON.
import { SUPABASE_URL, SUPABASE_ANON_KEY } from './config.js';

export const isConfigured = Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);

const CACHE_KEY = 'pf-data-v1';

export function readCache() {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY));
  } catch {
    return null;
  }
}

function writeCache(data) {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(data));
  } catch {
    /* modo privado / quota: segue sem cache */
  }
}

export async function fetchPortfolio() {
  if (!isConfigured) {
    const { DEMO } = await import('./demo-data.js');
    return DEMO;
  }
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/get_portfolio`, {
    method: 'POST',
    headers: {
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      'Content-Type': 'application/json',
    },
    body: '{}',
  });
  if (!res.ok) throw new Error(`Supabase respondeu ${res.status}`);
  const data = normalize(await res.json());
  writeCache(data);
  return data;
}

// Deixa o formato igual ao dos dados de demonstração.
export function normalize(raw) {
  const tags = raw.tags || [];
  const tagMap = new Map(tags.map((t) => [t.id, t]));
  return {
    settings: raw.settings || {},
    socials: raw.socials || [],
    tags,
    education: raw.education || [],
    projects: (raw.projects || []).map((p) => ({
      ...p,
      tags: (p.tag_ids || []).map((id) => tagMap.get(id)).filter(Boolean),
      media: p.media || [],
      links: p.links || [],
    })),
  };
}

// --- Helpers compartilhados com o painel --------------------------------

export function mediaKind(item) {
  if (item.type === 'embed') return 'embed';
  if (toEmbedUrl(item.url)) return 'embed';
  if (item.type === 'video' || /\.(mp4|webm|mov|m4v)(\?|$)/i.test(item.url)) return 'video';
  return 'image';
}

// Converte links do YouTube/Vimeo em URL de embed.
// id do vídeo num link do YouTube (watch, shorts, embed ou youtu.be)
export const youtubeId = (url = '') => url.match(/(?:youtube\.com\/(?:watch\?v=|shorts\/|embed\/)|youtu\.be\/)([\w-]{6,})/)?.[1];

// texto sem acento e minúsculo, para pesquisas
// Páginas ("abas") do mosaico de projetos: até 6 projetos cada. Nenhuma fica com 1
// projeto só (ele ficaria sozinho e enorme numa linha): sobrando 1, as duas últimas
// se dividem em 4 + 3. 7 → 4 + 3 · 13 → 6 + 4 + 3 · 20 → 6 + 6 + 6 + 2.
// `sizes` (opcional, settings.project_pages): quantos projetos cada página tem,
// escolhido no painel. Ex.: [2, 5, 3] → 2 na 1ª, 5 na 2ª, 3 na 3ª; o que passar
// da soma segue a regra padrão acima. Cada página vai de 1 a PER_TAB.
// O site monta as abas com isto e o painel mostra onde cada página começa.
export const PER_TAB = 6;
export function projectTabs(n, sizes = []) {
  const out = [];
  let left = n;
  for (const raw of Array.isArray(sizes) ? sizes : []) {
    if (left <= 0) break;
    const k = Math.min(left, Math.max(1, Math.min(PER_TAB, Math.round(Number(raw)) || PER_TAB)));
    out.push(k);
    left -= k;
  }
  const rest = [];
  for (; left > 0; left -= PER_TAB) rest.push(Math.min(PER_TAB, left));
  if (rest.length > 1 && rest.at(-1) === 1) rest.splice(-2, 2, 4, 3);
  out.push(...rest);
  if (!out.length) out.push(0);
  let at = 0;
  return out.map((k) => [at, (at += k)]);
}

export const normalizeText = (v = '') => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

export function toEmbedUrl(url = '') {
  const yt = youtubeId(url);
  if (yt) return `https://www.youtube-nocookie.com/embed/${yt}?rel=0`;
  const vm = url.match(/vimeo\.com\/(?:video\/)?(\d+)/);
  if (vm) return `https://player.vimeo.com/video/${vm[1]}`;
  return null;
}

export function formatDate(value, opts = { month: 'long', year: 'numeric' }) {
  if (!value) return '';
  const d = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(d.getTime())) return value;
  const s = d.toLocaleDateString('pt-BR', opts);
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function escapeHtml(value = '') {
  return String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Só aceita http(s), mailto e data:image — evita javascript: vindo do banco.
export function safeUrl(url = '') {
  const u = String(url || '').trim();
  // blob: são arquivos criados pelo próprio navegador (prévias no painel)
  return /^(https?:|mailto:|data:image\/|blob:|\.{0,2}\/)/i.test(u) ? u : '#';
}

// ---------------------------------------------------------------------
//  Estatísticas: só contadores por dia (sem cookies, sem dados pessoais).
//  Não conta robôs, nem você (o painel marca este navegador ao entrar),
//  nem o site rodando no computador (localhost).
// ---------------------------------------------------------------------
const NO_TRACK = 'pf-no-track';
function shouldTrack() {
  if (!isConfigured || navigator.webdriver) return false;
  if (/bot|crawl|spider|lighthouse|headless|preview/i.test(navigator.userAgent)) return false;
  if (/^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) return false;
  try { return localStorage.getItem(NO_TRACK) !== '1'; } catch { return true; }
}
export function track(kind, ref = '') {
  if (!shouldTrack()) return;
  fetch(`${SUPABASE_URL}/rest/v1/rpc/track`, {
    method: 'POST',
    keepalive: true, // clique num link que sai do site: a contagem não se perde
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_kind: kind, p_ref: String(ref || '') }),
  }).catch(() => {});
}
// uma vez por chave: por dia (visita) ou por aba aberta (projeto, certificado)
export function trackOnce(kind, ref = '', scope = 'session') {
  const key = `pf-t:${kind}:${ref}`;
  const store = scope === 'day' ? localStorage : sessionStorage;
  const today = new Date().toISOString().slice(0, 10);
  try {
    if (store.getItem(key) === (scope === 'day' ? today : '1')) return;
    store.setItem(key, scope === 'day' ? today : '1');
  } catch { /* modo privado: conta assim mesmo */ }
  track(kind, ref);
}
// De onde veio a visita: nome curto do site (google, linkedin…) ou "direto"
export function visitOrigin() {
  let host = '';
  try { host = document.referrer ? new URL(document.referrer).hostname.replace(/^(www|m|l|lm)\./, '') : ''; } catch { /* */ }
  if (!host || host === location.hostname) return 'direto';
  const known = [['google', 'google'], ['bing', 'bing'], ['linkedin', 'linkedin'], ['lnkd.in', 'linkedin'], ['instagram', 'instagram'], ['facebook', 'facebook'],
    ['whatsapp', 'whatsapp'], ['wa.me', 'whatsapp'], ['t.co', 'x'], ['twitter', 'x'], ['x.com', 'x'], ['github', 'github'], ['behance', 'behance'], ['dribbble', 'dribbble'],
    ['duckduckgo', 'duckduckgo'], ['yahoo', 'yahoo']];
  const hit = known.find(([k]) => host.includes(k));
  return (hit ? hit[1] : host).toLowerCase().slice(0, 64);
}
export const NO_TRACK_KEY = NO_TRACK;
