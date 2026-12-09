// =====================================================================
//  Usado pelas funções da Vercel (api/*.js): lê o portfólio no Supabase com
//  a chave pública (as mesmas regras do site: só o que está no ar).
//  Arquivos que começam com "_" não viram endereço na Vercel.
// =====================================================================
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../shared/config.js';

export async function getPortfolio() {
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) return null;
  const res = await fetch(`${SUPABASE_URL.replace(/\/$/, '')}/rest/v1/rpc/get_portfolio`, {
    method: 'POST',
    headers: { apikey: SUPABASE_ANON_KEY, Authorization: `Bearer ${SUPABASE_ANON_KEY}`, 'Content-Type': 'application/json' },
    body: '{}',
  });
  if (!res.ok) throw new Error(`Supabase respondeu ${res.status}`);
  return res.json();
}

// Endereço do site a partir do pedido (funciona no domínio próprio e no .vercel.app)
export function siteOrigin(req) {
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
  const proto = String(req.headers['x-forwarded-proto'] || (host.startsWith('localhost') ? 'http' : 'https')).split(',')[0].trim();
  return `${proto}://${host}`;
}

export const esc = (v = '') => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
// imagens editadas no painel guardam os ajustes depois do "#": fora disso, o endereço puro
export const cleanUrl = (u = '') => (/^https:\/\//i.test(u) ? u.split('#')[0] : '');
export const projectSlug = (p) => p.slug || p.id;
