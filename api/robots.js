// /robots.txt — libera o site para buscadores, esconde o painel e aponta o sitemap
import { siteOrigin } from './_portfolio.js';

export default function handler(req, res) {
  res.statusCode = 200;
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.setHeader('Cache-Control', 'public, s-maxage=86400');
  res.end(`User-agent: *\nAllow: /\nDisallow: /admin/\nDisallow: /idv/\n\nSitemap: ${siteOrigin(req)}/sitemap.xml\n`);
}
