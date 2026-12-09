// =====================================================================
//  /sitemap.xml — lista para o Google: a página inicial e um endereço por
//  projeto no ar (/p/<slug>). Montada na hora, então projeto publicado ou
//  tirado do ar entra e sai sozinho.
// =====================================================================
import { getPortfolio, siteOrigin, esc, projectSlug } from './_portfolio.js';

const day = (v) => (v ? new Date(v).toISOString().slice(0, 10) : '');

export default async function handler(req, res) {
  const origin = siteOrigin(req);
  let data = null;
  try { data = await getPortfolio(); } catch { /* sem banco: só a página inicial */ }
  const projects = data?.projects || [];
  const newest = projects.map((p) => p.updated_at || p.created_at).filter(Boolean).sort().at(-1);
  const urls = [
    { loc: `${origin}/`, lastmod: day(newest || data?.settings?.updated_at), priority: '1.0' },
    ...projects.map((p) => ({ loc: `${origin}/p/${encodeURIComponent(projectSlug(p))}/`, lastmod: day(p.updated_at || p.created_at), priority: '0.8' })),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map((u) => `  <url><loc>${esc(u.loc)}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}<priority>${u.priority}</priority></url>`).join('\n')}
</urlset>
`;
  res.statusCode = 200;
  res.setHeader('Content-Type', 'application/xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  res.end(xml);
}
