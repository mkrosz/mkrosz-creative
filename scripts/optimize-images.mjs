// =====================================================================
//  Converte para WebP as imagens antigas e pesadas do portfólio (as que
//  foram enviadas antes de o painel fazer isso sozinho): capas, galerias,
//  capas de vídeo, logos, foto do "Sobre" e logos da Trajetória.
//
//  - Só mexe em PNG/JPG do storage com mais de 200 KB.
//  - A versão nova vai para o storage com "-otimizada.webp" no nome e o
//    banco passa a apontar para ela. O ORIGINAL FICA no storage (dá para
//    voltar) e o "#ed=…" das fotos editadas é mantido, então o editor do
//    painel continua reabrindo a foto original.
//  - Só troca se o WebP sair pelo menos 20% menor.
//
//  Action "Otimizar imagens" (rodar à mão). Sem "aplicar", só lista.
//    SUPABASE_URL=… SUPABASE_SERVICE_ROLE_KEY=… APLICAR=1 node scripts/optimize-images.mjs
// =====================================================================
import sharp from 'sharp';
import { supabaseOrigin } from './supabase-env.mjs';
import { notify } from './notify.mjs';

const BASE = supabaseOrigin();
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
const BUCKET = 'media';
const APPLY = process.env.APLICAR === '1' || process.env.APLICAR === 'true';
const MIN_BYTES = 200 * 1024;
if (!BASE || !KEY) {
  console.error('Faltam SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY.');
  process.exit(1);
}
const headers = { apikey: KEY, Authorization: `Bearer ${KEY}` };
const PUBLIC = `${BASE}/storage/v1/object/public/${BUCKET}/`;

// onde as imagens moram no banco: tabela, coluna e tamanho máximo do maior lado
const PLACES = [
  { table: 'projects', col: 'cover_url', max: 2560 },
  { table: 'project_media', col: 'url', max: 2560, filter: 'type=eq.image' },
  { table: 'project_media', col: 'poster', max: 1920, optional: true },
  { table: 'settings', col: 'logo_url', max: 1024 },
  { table: 'settings', col: 'logo_dark_url', max: 1024, optional: true },
  { table: 'settings', col: 'about_image_url', max: 2000, optional: true },
  { table: 'education', col: 'logo_url', max: 512 },
];

const rest = async (path, init = {}) => {
  const res = await fetch(`${BASE}/rest/v1/${path}`, { ...init, headers: { ...headers, 'Content-Type': 'application/json', ...init.headers } });
  if (!res.ok) throw new Error(`${init.method || 'GET'} ${path.split('?')[0]}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
};
const kb = (n) => `${Math.round(n / 1024)} KB`;

async function main() {
  // junta tudo: o mesmo arquivo usado em dois lugares é convertido uma vez
  const jobs = new Map(); // endereço puro -> { max, refs: [{ table, col, id, value }] }
  for (const pl of PLACES) {
    let rows;
    try {
      rows = await rest(`${pl.table}?select=id,${pl.col}${pl.filter ? `&${pl.filter}` : ''}`);
    } catch (err) {
      if (pl.optional) { console.log(`(pulando ${pl.table}.${pl.col}: ${err.message.slice(0, 80)})`); continue; }
      throw err;
    }
    for (const row of rows) {
      const value = row[pl.col];
      if (typeof value !== 'string' || !value.startsWith(PUBLIC)) continue;
      const pure = value.split('#')[0];
      if (!/\.(png|jpe?g)$/i.test(pure)) continue;
      const job = jobs.get(pure) || { max: pl.max, refs: [] };
      job.max = Math.max(job.max, pl.max);
      job.refs.push({ table: pl.table, col: pl.col, id: row.id, value });
      jobs.set(pure, job);
    }
  }
  console.log(`${jobs.size} imagens PNG/JPG no banco. Conferindo o tamanho…\n`);

  let converted = 0, saved = 0;
  for (const [url, job] of jobs) {
    const res = await fetch(url);
    if (!res.ok) { console.log(`?  ${res.status} ${url}`); continue; }
    const input = Buffer.from(await res.arrayBuffer());
    if (input.length < MIN_BYTES) continue;
    const out = await sharp(input, { failOn: 'none' })
      .rotate()
      .resize({ width: job.max, height: job.max, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 82, effort: 5 })
      .toBuffer();
    const name = url.slice(PUBLIC.length);
    if (out.length > input.length * 0.8) { console.log(`=  ${kb(input.length)} (WebP não ficou bem menor) ${name}`); continue; }
    console.log(`${APPLY ? '✓' : '→'}  ${kb(input.length)} → ${kb(out.length)}  ${name}  (${job.refs.map((r) => `${r.table}.${r.col}`).join(', ')})`);
    converted++;
    saved += input.length - out.length;
    if (!APPLY) continue;

    const path = name.replace(/\.(png|jpe?g)$/i, '-otimizada.webp');
    const up = await fetch(`${BASE}/storage/v1/object/${BUCKET}/${path}`, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'image/webp', 'x-upsert': 'true', 'Cache-Control': 'max-age=31536000' },
      body: out,
    });
    if (!up.ok) throw new Error(`Envio de ${path} falhou: ${up.status} ${await up.text()}`);
    const fresh = `${PUBLIC}${path}`;
    for (const ref of job.refs) {
      const hash = ref.value.includes('#') ? ref.value.slice(ref.value.indexOf('#')) : '';
      await rest(`${ref.table}?id=eq.${ref.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ [ref.col]: fresh + hash }) });
    }
  }

  const summary = `${converted} ${converted === 1 ? 'imagem' : 'imagens'}, ${(saved / 1048576).toFixed(1).replace('.', ',')} MB a menos`;
  console.log(`\n${APPLY ? 'Feito' : 'Simulação (nada mudou)'}: ${summary}.`);
  if (APPLY && converted) {
    await notify({ level: 'sistema', title: 'Imagens antigas convertidas para WebP', body: `${summary}. Os originais continuam no storage.`, link: process.env.GITHUB_RUN_URL || '', source: 'imagens' });
  }
}

main().catch(async (err) => {
  console.error(err);
  await notify({ level: 'alerta', title: 'A otimização das imagens falhou', body: err.message, link: process.env.GITHUB_RUN_URL || '', source: 'imagens' });
  process.exit(1);
});
