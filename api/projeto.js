// =====================================================================
//  /p/<slug> — link de compartilhamento de um projeto.
//  WhatsApp, LinkedIn, X e o Google leem aqui o título, a descrição e a
//  imagem do projeto; quem abre no navegador vai direto para o projeto no
//  site (/#projeto/<slug>).
// =====================================================================
import { getPortfolio, siteOrigin, esc, cleanUrl, projectSlug } from './_portfolio.js';

export default async function handler(req, res) {
  const origin = siteOrigin(req);
  const slug = String(req.query?.slug || '').replace(/\/+$/, '');
  let data = null;
  try { data = await getPortfolio(); } catch { /* sem banco: manda para o site */ }
  const p = data?.projects?.find((x) => projectSlug(x) === slug || x.id === slug);
  if (!p) {
    res.statusCode = 302;
    res.setHeader('Location', `${origin}/#projetos`);
    return res.end();
  }

  const s = data.settings || {};
  const site = s.site_name || 'Portfólio';
  const url = `${origin}/p/${encodeURIComponent(projectSlug(p))}/`;
  const go = `${origin}/#projeto/${encodeURIComponent(projectSlug(p))}`;
  const title = `${p.title} — ${site}`;
  const description = p.short_description || s.hero_subtitle || '';
  const image = cleanUrl(p.og_image_url) || cleanUrl(p.cover_url) || cleanUrl(p.media?.find((m) => m.type !== 'embed')?.url);
  const isOgCard = !!cleanUrl(p.og_image_url);

  const html = `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <link rel="canonical" href="${esc(url)}">
  <meta property="og:type" content="article">
  <meta property="og:site_name" content="${esc(site)}">
  <meta property="og:locale" content="pt_BR">
  <meta property="og:title" content="${esc(p.title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${esc(url)}">
  ${image ? `<meta property="og:image" content="${esc(image)}">
  ${isOgCard ? '<meta property="og:image:width" content="1200">\n  <meta property="og:image:height" content="630">' : ''}
  <meta property="og:image:alt" content="${esc(p.cover_alt || p.title)}">` : ''}
  <meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}">
  <meta name="twitter:title" content="${esc(p.title)}">
  <meta name="twitter:description" content="${esc(description)}">
  ${image ? `<meta name="twitter:image" content="${esc(image)}">` : ''}
  <script type="application/ld+json">${JSON.stringify({
    '@context': 'https://schema.org',
    '@type': 'CreativeWork',
    name: p.title,
    description,
    url,
    image: image || undefined,
    dateCreated: p.project_date || undefined,
    author: { '@type': 'Person', name: site },
  }).replace(/</g, '\\u003c')}</script>
  <meta http-equiv="refresh" content="0; url=${esc(go)}">
  <script>location.replace(${JSON.stringify(go)});</script>
</head>
<body>
  <p><a href="${esc(go)}">${esc(p.title)}</a></p>
</body>
</html>`;

  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  // a Vercel guarda por 5 min; depois busca de novo (projeto editado aparece logo)
  res.setHeader('Cache-Control', 'public, s-maxage=300, stale-while-revalidate=86400');
  res.end(html);
}
