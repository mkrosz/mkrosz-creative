// =====================================================================
//  Função "assistente" (Supabase Edge Function) — só para o painel.
//  Só administradores usam (confere com public.is_admin()).
//
//  POST { action: 'link', url }
//    Lê a página (Behance, Dribbble, site…) e devolve título, descrição e a
//    imagem de capa (og:image) em base64. O navegador não consegue ler outros
//    sites direto (CORS); por isso passa por aqui.
//
//  POST { action: 'descrever', title, notes, readme, tags, examples }
//    Escreve a descrição curta do projeto com IA, no tom das descrições que
//    você já tem (examples).
//
//  POST { action: 'imagens', title, description, items: [{ id, image, caption }] }
//    Olha as imagens (image = data:image/jpeg;base64,… já reduzida pelo painel)
//    e devolve [{ id, alt, legenda }]: o texto alternativo (leitores de tela e
//    Google) e uma legenda curta.
//
//  POST { action: 'tags', title, description, available, image? }
//    Escolhe entre as tags que já existem (available) as que combinam com o
//    projeto e sugere até 3 novas: { tags: [...], novas: [...] }.
//
//  IA: qualquer serviço no formato de chat da OpenAI. Padrão: Google Gemini
//  (plano gratuito). Para trocar (ex.: um pago), mude só os segredos:
//    AI_KEY    chave da API                         (obrigatório)
//    AI_URL    endereço de chat/completions         (padrão: Gemini)
//    AI_MODEL  modelo                               (padrão: gemini-flash-latest)
// =====================================================================

const AI_URL = Deno.env.get('AI_URL') || 'https://generativelanguage.googleapis.com/v1beta/openai/chat/completions';
const AI_MODEL = Deno.env.get('AI_MODEL') || 'gemini-flash-latest';
const AI_KEY = Deno.env.get('AI_KEY') || '';
const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') || '';

const MAX_PAGE = 3 * 1024 * 1024;   // HTML lido no máximo
const MAX_IMAGE = 15 * 1024 * 1024; // imagem de capa no máximo

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
class Friendly extends Error {}

// Quem chamou é admin? (o PostgREST valida o token da sessão)
async function isAdmin(auth: string | null) {
  if (!auth || !SUPABASE_URL || !ANON) return false;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/rpc/is_admin`, {
    method: 'POST',
    headers: { apikey: ANON, Authorization: auth, 'Content-Type': 'application/json' },
    body: '{}',
  });
  return res.ok && (await res.json()) === true;
}

// ---------------------------------------------------------------------
//  Ler um link
// ---------------------------------------------------------------------
// Só endereços públicos: nada de localhost / rede interna
function publicUrl(raw: string) {
  let u: URL;
  try { u = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`); } catch { throw new Friendly('Esse link não é válido.'); }
  if (!/^https?:$/.test(u.protocol)) throw new Friendly('Use um link que comece com http:// ou https://.');
  const h = u.hostname.toLowerCase();
  if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^(127\.|10\.|192\.168\.|169\.254\.|0\.|172\.(1[6-9]|2\d|3[01])\.)/.test(h) || h.includes(':')) {
    throw new Friendly('Esse endereço não é público.');
  }
  return u;
}

async function readLimited(res: Response, max: number) {
  const reader = res.body?.getReader();
  if (!reader) return new Uint8Array();
  const parts: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) { await reader.cancel(); break; }
    parts.push(value);
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

const decodeEntities = (s = '') => s
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
  .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&')
  .replace(/\s+/g, ' ').trim();

function meta(html: string, keys: string[]) {
  for (const key of keys) {
    for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
      const name = tag.match(/\b(?:property|name|itemprop)\s*=\s*["']([^"']+)["']/i)?.[1];
      if (name?.toLowerCase() !== key) continue;
      const content = tag.match(/\bcontent\s*=\s*"([^"]*)"/i)?.[1] ?? tag.match(/\bcontent\s*=\s*'([^']*)'/i)?.[1];
      if (content?.trim()) return decodeEntities(content);
    }
  }
  return '';
}

async function readLink(raw: string) {
  const url = publicUrl(String(raw || '').trim());
  const signal = AbortSignal.timeout(12000);
  const headers = { 'User-Agent': 'Mozilla/5.0 (compatible; PortfolioPreview/1.0)', Accept: 'text/html,application/xhtml+xml', 'Accept-Language': 'pt-BR,pt;q=0.9,en;q=0.8' };
  let res: Response;
  try { res = await fetch(url, { headers, redirect: 'follow', signal }); } catch { throw new Friendly('Não deu para abrir esse link (o site não respondeu).'); }
  if (res.status === 401 || res.status === 403 || res.status === 429) {
    throw new Friendly(`Esse site não deixa a página ser lida automaticamente (bloqueio do próprio site, erro ${res.status}). Preencha os campos à mão.`);
  }
  if (!res.ok) throw new Friendly(`O site respondeu com erro ${res.status}.`);
  publicUrl(res.url); // o redirecionamento também precisa ser público
  if (!/html/i.test(res.headers.get('content-type') || '')) throw new Friendly('Esse link não é uma página (é um arquivo).');
  const html = new TextDecoder().decode(await readLimited(res, MAX_PAGE));

  const title = meta(html, ['og:title', 'twitter:title']) || decodeEntities(html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] || '');
  const description = meta(html, ['og:description', 'twitter:description', 'description']);
  const site = meta(html, ['og:site_name', 'application-name']);
  const imgRaw = meta(html, ['og:image:secure_url', 'og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']);

  let image = null;
  if (imgRaw) {
    try {
      const imgUrl = publicUrl(new URL(imgRaw, res.url).toString());
      const r = await fetch(imgUrl, { headers: { 'User-Agent': headers['User-Agent'] }, signal: AbortSignal.timeout(15000) });
      const type = (r.headers.get('content-type') || '').split(';')[0].trim();
      if (r.ok && /^image\/(jpeg|png|webp|avif|gif)$/.test(type)) {
        const bytes = await readLimited(r, MAX_IMAGE);
        if (bytes.length && bytes.length < MAX_IMAGE) {
          let bin = '';
          for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
          image = { type, data: btoa(bin), name: new URL(imgUrl).pathname.split('/').pop() || 'capa' };
        }
      }
    } catch { /* sem imagem: segue com o texto */ }
  }
  return { url: res.url, title, description, site, image };
}

// ---------------------------------------------------------------------
//  Descrição com IA
// ---------------------------------------------------------------------
// Quanto tempo esperar a IA antes de desistir (as funções do Supabase vão até 150 s)
const AI_TIMEOUT = 120_000;

async function describe(input: Record<string, unknown>) {
  if (!AI_KEY) throw new Friendly('Falta a chave da IA (segredo AI_KEY no Supabase). Veja o README, em "Atualização automática (GitHub Actions)".');
  const clip = (v: unknown, n: number) => String(v || '').slice(0, n);
  const examples = (Array.isArray(input.examples) ? input.examples : []).map((e) => clip(e, 400)).filter(Boolean).slice(0, 5);
  const tags = (Array.isArray(input.tags) ? input.tags : []).map((t) => clip(t, 40)).slice(0, 12);
  const system = [
    'Você escreve a descrição curta de projetos para o portfólio de um designer UX/UI e gráfico brasileiro.',
    'Escreva em português do Brasil, em 1 a 3 frases, com no máximo 280 caracteres.',
    'Diga o que é o projeto, para quem é e o principal resultado ou diferencial. Sem exageros, sem emojis, sem hashtags, sem aspas.',
    'Use só as informações recebidas; não invente números, clientes ou prêmios.',
    examples.length ? 'Siga o tom e o tamanho destas descrições que a pessoa já escreveu:\n- ' + examples.join('\n- ') : '',
    'Responda só com o texto da descrição.',
  ].filter(Boolean).join('\n');
  const user = [
    `Nome do projeto: ${clip(input.title, 200) || '(sem nome)'}`,
    tags.length ? `Tags: ${tags.join(', ')}` : '',
    input.notes ? `Anotações / descrição atual:\n${clip(input.notes, 2000)}` : '',
    input.readme ? `README do repositório:\n${clip(input.readme, 12000)}` : '',
  ].filter(Boolean).join('\n\n');

  const text = (await chat([{ role: 'system', content: system }, { role: 'user', content: user }])).replace(/^["“\s]+|["”\s]+$/g, '').trim();
  if (!text) throw new Friendly('A IA não devolveu texto. Tente de novo.');
  return { text };
}

// Conversa com a IA (formato de chat da OpenAI) e devolve o texto da resposta
async function chat(messages: unknown[], { maxTokens = 1024, temperature = 0.6 } = {}) {
  if (!AI_KEY) throw new Friendly('Falta a chave da IA (segredo AI_KEY no Supabase). Veja o README, em "Atualização automática (GitHub Actions)".');
  const body: Record<string, unknown> = { model: AI_MODEL, messages, temperature, max_tokens: maxTokens };
  // Gemini Flash: pensa pouco (mais rápido e gasta menos da cota grátis)
  if (AI_URL.includes('generativelanguage.googleapis.com')) body.reasoning_effort = 'low';

  let res: Response;
  try {
    res = await fetch(AI_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${AI_KEY}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(AI_TIMEOUT),
    });
  } catch (err) {
    if ((err as Error)?.name === 'TimeoutError') throw new Friendly(`A IA não respondeu em ${AI_TIMEOUT / 1000} segundos. Tente de novo.`);
    throw new Friendly('Não deu para falar com a IA (falha de conexão). Tente de novo.');
  }
  if (res.status === 429) throw new Friendly('A cota grátis da IA acabou por agora. Tente de novo daqui a pouco.');
  if (res.status === 401 || res.status === 403) throw new Friendly('A chave da IA foi recusada. Confira o segredo AI_KEY no Supabase.');
  if (!res.ok) throw new Friendly(`A IA respondeu com erro ${res.status}.`);
  const data = await res.json();
  return String(data?.choices?.[0]?.message?.content || '');
}

// A IA às vezes cerca o JSON com ```json … ```: pega só o objeto/lista
function parseJson(text: string) {
  const m = text.match(/[\[{][\s\S]*[\]}]/);
  try { return JSON.parse(m ? m[0] : text); } catch { throw new Friendly('A IA respondeu num formato inesperado. Tente de novo.'); }
}

const MAX_AI_IMAGE = 1_500_000; // cada imagem já chega reduzida (~768 px)
function imagePart(dataUrl: unknown) {
  const url = String(dataUrl || '');
  if (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(url) || url.length > MAX_AI_IMAGE) throw new Friendly('Imagem inválida para a IA.');
  return { type: 'image_url', image_url: { url } };
}
const clipText = (v: unknown, n: number) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, n);

// ---------------------------------------------------------------------
//  Imagens: texto alternativo e legenda
// ---------------------------------------------------------------------
async function describeImages(input: Record<string, unknown>) {
  const items = (Array.isArray(input.items) ? input.items : []).slice(0, 6) as Record<string, unknown>[];
  if (!items.length) return { items: [] };
  const system = [
    'Você descreve imagens de projetos do portfólio de um designer UX/UI e gráfico brasileiro.',
    'Para cada imagem, escreva em português do Brasil:',
    '- "alt": texto alternativo para leitores de tela, objetivo, de 8 a 25 palavras, dizendo o que aparece (tela, peça, contexto). Sem começar com "imagem de" ou "foto de".',
    '- "legenda": legenda curta para a galeria, de 2 a 7 palavras, como um título (ex.: "Tela inicial do app", "Cartaz da campanha").',
    'Se a imagem já tiver uma legenda dada pela pessoa, use-a como contexto e mantenha o sentido.',
    'Responda só com JSON: [{"id": "...", "alt": "...", "legenda": "..."}], na mesma ordem e com os mesmos ids.',
  ].join('\n');
  const content: unknown[] = [{
    type: 'text',
    text: `Projeto: ${clipText(input.title, 200) || '(sem nome)'}${input.description ? `\nDescrição: ${clipText(input.description, 600)}` : ''}`,
  }];
  for (const it of items) {
    content.push({ type: 'text', text: `Imagem id=${clipText(it.id, 60)}${it.caption ? ` (legenda atual: ${clipText(it.caption, 120)})` : ''}:` });
    content.push(imagePart(it.image));
  }
  const out = parseJson(await chat([{ role: 'system', content: system }, { role: 'user', content }], { maxTokens: 2048, temperature: 0.3 }));
  const list = (Array.isArray(out) ? out : out?.items || []) as Record<string, unknown>[];
  return {
    items: list.map((r) => ({ id: clipText(r.id, 60), alt: clipText(r.alt, 300), legenda: clipText(r.legenda, 80) })).filter((r) => r.id && (r.alt || r.legenda)),
  };
}

// ---------------------------------------------------------------------
//  Tags sugeridas
// ---------------------------------------------------------------------
async function suggestTags(input: Record<string, unknown>) {
  const available = (Array.isArray(input.available) ? input.available : []).map((t) => clipText(t, 40)).filter(Boolean).slice(0, 80);
  const system = [
    'Você organiza as tags de projetos do portfólio de um designer UX/UI e gráfico brasileiro.',
    'Escolha, entre as tags disponíveis, de 1 a 5 que descrevem bem o projeto (área, tipo de entrega, plataforma).',
    'Depois sugira até 3 tags novas, curtas (1 a 2 palavras), só se fizerem muita falta e não forem sinônimo de uma disponível.',
    'Use só o que as informações e a imagem mostram. Responda só com JSON: {"tags": ["..."], "novas": ["..."]}.',
  ].join('\n');
  const text = [
    `Projeto: ${clipText(input.title, 200) || '(sem nome)'}`,
    input.description ? `Descrição: ${clipText(input.description, 800)}` : '',
    input.readme ? `Trecho do README: ${clipText(input.readme, 3000)}` : '',
    `Tags disponíveis: ${available.length ? available.join(', ') : '(nenhuma ainda)'}`,
  ].filter(Boolean).join('\n');
  const content: unknown[] = [{ type: 'text', text }];
  if (input.image) content.push(imagePart(input.image));
  const out = parseJson(await chat([{ role: 'system', content: system }, { role: 'user', content }], { maxTokens: 512, temperature: 0.2 })) as Record<string, unknown>;
  const norm = (v: string) => v.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  const byNorm = new Map(available.map((t) => [norm(t), t]));
  const tags = [...new Set((Array.isArray(out?.tags) ? out.tags : []).map((t) => byNorm.get(norm(String(t)))).filter(Boolean))].slice(0, 5);
  const novas = [...new Set((Array.isArray(out?.novas) ? out.novas : []).map((t) => clipText(t, 30)).filter((t) => t && !byNorm.has(norm(t))))].slice(0, 3);
  return { tags, novas };
}

// ---------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  try {
    if (!(await isAdmin(req.headers.get('Authorization')))) return reply({ error: 'Só o administrador do painel pode usar.' }, 403);
    const input = await req.json().catch(() => ({}));
    if (input.action === 'link') return reply(await readLink(input.url));
    if (input.action === 'descrever') return reply(await describe(input));
    if (input.action === 'imagens') return reply(await describeImages(input));
    if (input.action === 'tags') return reply(await suggestTags(input));
    return reply({ error: 'Ação desconhecida.' }, 400);
  } catch (err) {
    if (err instanceof Friendly) return reply({ error: err.message }, 400);
    console.error(err);
    return reply({ error: 'Erro inesperado na função.' }, 500);
  }
});
