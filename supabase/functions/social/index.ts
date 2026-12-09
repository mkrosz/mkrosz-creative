// =====================================================================
//  Função "social" (Supabase Edge Function): conecta o LinkedIn e o
//  Instagram e publica os posts que o admin APROVOU no painel (Divulgação).
//  Nada é publicado sem a aprovação: o painel só chama "publicar" com o
//  clique em "Aprovar e publicar".
//
//  POST (admin)  { action: 'conectar', network, return_to } → { url } (login na rede)
//  POST (admin)  { action: 'desconectar', network }
//  POST (admin)  { action: 'publicar', id }  → publica o post e anexa o link no projeto
//  POST (rotina) { action: 'renovar' }       → renova a chave do Instagram (60 dias)
//  GET  /social/callback/<rede>?code&state   → volta do login da rede (OAuth)
//
//  As chaves das contas ficam em public.social_accounts, que só esta função
//  lê (service_role). Segredos (GitHub → Supabase, pelo workflow):
//    LINKEDIN_CLIENT_ID, LINKEDIN_CLIENT_SECRET, INSTAGRAM_APP_ID, INSTAGRAM_APP_SECRET
//  Publicada com --no-verify-jwt (o retorno do login vem sem sessão); cada
//  ação confere sozinha se quem chamou é o admin.
// =====================================================================

const SUPABASE_URL = Deno.env.get('SUPABASE_URL') || '';
const ANON = Deno.env.get('SUPABASE_ANON_KEY') || '';
const SERVICE = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
const LI_ID = Deno.env.get('LINKEDIN_CLIENT_ID') || '';
const LI_SECRET = Deno.env.get('LINKEDIN_CLIENT_SECRET') || '';
const IG_ID = Deno.env.get('INSTAGRAM_APP_ID') || '';
const IG_SECRET = Deno.env.get('INSTAGRAM_APP_SECRET') || '';
const CALLBACK = (network: string) => `${SUPABASE_URL}/functions/v1/social/callback/${network}`;
const NAMES: Record<string, string> = { linkedin: 'LinkedIn', instagram: 'Instagram' };

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
class Friendly extends Error {}

// ---------------------------------------------------------------------
//  Banco (com a service_role: esta função é a única que lê as chaves)
// ---------------------------------------------------------------------
async function db(path: string, init: RequestInit = {}) {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/${path}`, {
    ...init,
    headers: { apikey: SERVICE, Authorization: `Bearer ${SERVICE}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  if (!res.ok) throw new Error(`Banco: ${res.status} ${await res.text()}`);
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}
const patchPost = (id: string, body: Record<string, unknown>) =>
  db(`social_posts?id=eq.${encodeURIComponent(id)}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(body) });
const notify = (level: string, title: string, body = '', link = '') =>
  db('notifications', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ level, title, body: body || null, link: link || null, source: 'divulgacao' }) }).catch(() => {});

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
//  Conectar (OAuth)
// ---------------------------------------------------------------------
function checkKeys(network: string) {
  if (network === 'linkedin' && (!LI_ID || !LI_SECRET)) throw new Friendly('Faltam os segredos LINKEDIN_CLIENT_ID e LINKEDIN_CLIENT_SECRET. Veja o README, em "Divulgação".');
  if (network === 'instagram' && (!IG_ID || !IG_SECRET)) throw new Friendly('Faltam os segredos INSTAGRAM_APP_ID e INSTAGRAM_APP_SECRET. Veja o README, em "Divulgação".');
  if (!NAMES[network]) throw new Friendly('Rede desconhecida.');
}

async function connect(network: string, returnTo: string) {
  checkKeys(network);
  let back: URL;
  try { back = new URL(returnTo); } catch { throw new Friendly('Endereço de volta inválido.'); }
  const local = /^(localhost|127\.0\.0\.1)$/.test(back.hostname);
  if (!(back.protocol === 'https:' || local) || !back.pathname.includes('/admin')) throw new Friendly('Endereço de volta inválido.');
  const state = crypto.randomUUID().replace(/-/g, '') + crypto.randomUUID().replace(/-/g, '');
  await db('oauth_states?created_at=lt.' + new Date(Date.now() - 3600_000).toISOString(), { method: 'DELETE' });
  await db('oauth_states', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ state, network, return_to: `${back.origin}${back.pathname}` }) });
  const q = (o: Record<string, string>) => new URLSearchParams(o).toString();
  const url = network === 'linkedin'
    ? `https://www.linkedin.com/oauth/v2/authorization?${q({ response_type: 'code', client_id: LI_ID, redirect_uri: CALLBACK('linkedin'), state, scope: 'openid profile w_member_social' })}`
    : `https://www.instagram.com/oauth/authorize?${q({ client_id: IG_ID, redirect_uri: CALLBACK('instagram'), response_type: 'code', scope: 'instagram_business_basic,instagram_business_content_publish', state })}`;
  return { url };
}

async function saveAccount(row: Record<string, unknown>) {
  await db('social_accounts?on_conflict=network', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ ...row, updated_at: new Date().toISOString() }),
  });
}

async function callback(network: string, url: URL) {
  const state = url.searchParams.get('state') || '';
  const rows = state ? await db(`oauth_states?state=eq.${encodeURIComponent(state)}&select=*`) : [];
  const st = rows?.[0];
  if (!st || st.network !== network || Date.now() - Date.parse(st.created_at) > 15 * 60_000) {
    return new Response('Link de conexão vencido. Volte ao painel e clique em Conectar de novo.', { status: 400, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
  await db(`oauth_states?state=eq.${encodeURIComponent(state)}`, { method: 'DELETE' });
  const back = (ok: boolean, msg: string) => Response.redirect(`${st.return_to}?social=${ok ? 'ok' : 'erro'}&rede=${network}&msg=${encodeURIComponent(msg)}#divulgacao`, 302);
  if (url.searchParams.get('error')) return back(false, url.searchParams.get('error_description') || 'Conexão cancelada.');
  const code = (url.searchParams.get('code') || '').replace(/#_$/, '');
  try {
    checkKeys(network);
    if (network === 'linkedin') {
      const tok = await fetch('https://www.linkedin.com/oauth/v2/accessToken', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ grant_type: 'authorization_code', code, redirect_uri: CALLBACK('linkedin'), client_id: LI_ID, client_secret: LI_SECRET }),
      }).then((r) => r.json());
      if (!tok.access_token) throw new Error(tok.error_description || 'o LinkedIn não devolveu a chave');
      const me = await fetch('https://api.linkedin.com/v2/userinfo', { headers: { Authorization: `Bearer ${tok.access_token}` } }).then((r) => r.json());
      if (!me.sub) throw new Error('não deu para ler o seu perfil do LinkedIn');
      await saveAccount({
        network, account_id: me.sub, name: me.name || 'LinkedIn', access_token: tok.access_token,
        refresh_token: tok.refresh_token || null, expires_at: new Date(Date.now() + (tok.expires_in || 5184000) * 1000).toISOString(),
      });
      return back(true, me.name || '');
    }
    // Instagram: chave curta (1 h) → chave longa (60 dias, renovada pela rotina diária)
    const short = await fetch('https://api.instagram.com/oauth/access_token', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: IG_ID, client_secret: IG_SECRET, grant_type: 'authorization_code', redirect_uri: CALLBACK('instagram'), code }),
    }).then((r) => r.json());
    const shortToken = short.access_token || short.data?.[0]?.access_token;
    if (!shortToken) throw new Error(short.error_message || short.error?.message || 'o Instagram não devolveu a chave');
    const long = await fetch(`https://graph.instagram.com/access_token?${new URLSearchParams({ grant_type: 'ig_exchange_token', client_secret: IG_SECRET, access_token: shortToken })}`).then((r) => r.json());
    if (!long.access_token) throw new Error(long.error?.message || 'não deu para gerar a chave longa');
    const me = await fetch(`https://graph.instagram.com/me?${new URLSearchParams({ fields: 'user_id,username', access_token: long.access_token })}`).then((r) => r.json());
    if (!me.user_id) throw new Error(me.error?.message || 'não deu para ler a conta (ela precisa ser profissional)');
    await saveAccount({
      network, account_id: String(me.user_id), name: me.username ? `@${me.username}` : 'Instagram', access_token: long.access_token,
      refresh_token: null, expires_at: new Date(Date.now() + (long.expires_in || 5184000) * 1000).toISOString(),
    });
    return back(true, me.username ? `@${me.username}` : '');
  } catch (err) {
    console.error(err);
    return back(false, (err as Error).message);
  }
}

// ---------------------------------------------------------------------
//  Publicar
// ---------------------------------------------------------------------
// Cada item do post: uma imagem já montada (JPEG) ou, no formato vídeo, o vídeo
// do projeto (type: 'video'). kind/src/caption são só para o painel refazer a montagem.
type Img = { url: string; alt?: string; type?: string; poster?: string };
const isVideo = (list: Img[]) => list[0]?.type === 'video';

// LinkedIn usa a versão da API por mês (AAAAMM); 2 meses atrás é sempre válida
function liVersion() {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() - 2);
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}
// O texto do LinkedIn tem símbolos reservados: escapa e transforma #tag em hashtag
function liText(text: string) {
  const tags: string[] = [];
  const marked = text.replace(/#([\p{L}\p{N}]+)/gu, (_, t) => { tags.push(t); return `\u0000${tags.length - 1}\u0000`; });
  const escaped = marked.replace(/[\\|{}@\[\]()<>#*_~]/g, (c) => `\\${c}`);
  return escaped.replace(/\u0000(\d+)\u0000/g, (_, i) => `{hashtag|\\#|${tags[Number(i)]}}`);
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function postLinkedIn(acc: Record<string, string>, caption: string, images: Img[]) {
  const author = `urn:li:person:${acc.account_id}`;
  const headers = { Authorization: `Bearer ${acc.access_token}`, 'LinkedIn-Version': liVersion(), 'X-Restli-Protocol-Version': '2.0.0', 'Content-Type': 'application/json' };
  const fail = async (res: Response, what: string) => {
    const t = await res.text();
    if (res.status === 401) throw new Friendly('A conexão com o LinkedIn venceu: conecte de novo na Divulgação.');
    throw new Friendly(`LinkedIn recusou ${what} (${res.status}): ${t.slice(0, 200)}`);
  };
  // vídeo: sobe em partes (LinkedIn) e o post leva o vídeo no lugar das imagens
  if (isVideo(images)) {
    const bytes = new Uint8Array(await (await fetch(images[0].url)).arrayBuffer());
    const init = await fetch('https://api.linkedin.com/rest/videos?action=initializeUpload', {
      method: 'POST', headers,
      body: JSON.stringify({ initializeUploadRequest: { owner: author, fileSizeBytes: bytes.length, uploadCaptions: false, uploadThumbnail: false } }),
    });
    if (!init.ok) await fail(init, 'o vídeo');
    const { value } = await init.json();
    const parts: string[] = [];
    for (const ins of value.uploadInstructions || []) {
      const up = await fetch(ins.uploadUrl, { method: 'PUT', headers: { Authorization: `Bearer ${acc.access_token}`, 'Content-Type': 'application/octet-stream' }, body: bytes.slice(ins.firstByte, ins.lastByte + 1) });
      if (!up.ok) await fail(up, 'o envio do vídeo');
      parts.push(up.headers.get('etag') || '');
    }
    const fin = await fetch('https://api.linkedin.com/rest/videos?action=finalizeUpload', {
      method: 'POST', headers,
      body: JSON.stringify({ finalizeUploadRequest: { video: value.video, uploadToken: value.uploadToken || '', uploadedPartIds: parts } }),
    });
    if (!fin.ok) await fail(fin, 'o vídeo');
    for (let i = 0; i < 30; i++) {
      const r = await fetch(`https://api.linkedin.com/rest/videos/${encodeURIComponent(value.video)}`, { headers });
      const st = r.ok ? (await r.json()).status : '';
      if (st === 'AVAILABLE') break;
      if (st === 'PROCESSING_FAILED') throw new Friendly('O LinkedIn não conseguiu processar o vídeo.');
      await wait(3000);
    }
    return await liPost({ media: { id: value.video, title: (images[0].alt || '').slice(0, 200) } });
  }

  const ids: { id: string; altText: string }[] = [];
  for (const img of images.slice(0, 20)) {
    const init = await fetch('https://api.linkedin.com/rest/images?action=initializeUpload', { method: 'POST', headers, body: JSON.stringify({ initializeUploadRequest: { owner: author } }) });
    if (!init.ok) await fail(init, 'a imagem');
    const { value } = await init.json();
    const bytes = await (await fetch(img.url)).arrayBuffer();
    const up = await fetch(value.uploadUrl, { method: 'PUT', headers: { Authorization: `Bearer ${acc.access_token}`, 'Content-Type': 'application/octet-stream' }, body: bytes });
    if (!up.ok) await fail(up, 'o envio da imagem');
    ids.push({ id: value.image, altText: (img.alt || '').slice(0, 300) });
  }
  // espera as imagens ficarem prontas (normalmente na hora)
  for (const { id } of ids) {
    for (let i = 0; i < 10; i++) {
      const r = await fetch(`https://api.linkedin.com/rest/images/${encodeURIComponent(id)}`, { headers });
      if (r.ok && (await r.json()).status === 'AVAILABLE') break;
      await wait(2000);
    }
  }
  const content = ids.length > 1 ? { multiImage: { images: ids } } : ids.length ? { media: { id: ids[0].id, altText: ids[0].altText } } : undefined;
  return await liPost(content);

  async function liPost(content?: Record<string, unknown>) {
    const res = await fetch('https://api.linkedin.com/rest/posts', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        author,
        commentary: liText(caption),
        visibility: 'PUBLIC',
        distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
        ...(content ? { content } : {}),
        lifecycleState: 'PUBLISHED',
        isReshareDisabledByAuthor: false,
      }),
    });
    if (!res.ok) await fail(res, 'o post');
    const urn = res.headers.get('x-restli-id') || '';
    return urn ? `https://www.linkedin.com/feed/update/${urn}/` : 'https://www.linkedin.com/in/me/recent-activity/all/';
  }
}

async function postInstagram(acc: Record<string, string>, caption: string, images: Img[]) {
  const base = 'https://graph.instagram.com';
  const call = async (path: string, params: Record<string, string>, method = 'POST') => {
    const qs = new URLSearchParams({ ...params, access_token: acc.access_token });
    const res = await fetch(method === 'GET' ? `${base}/${path}?${qs}` : `${base}/${path}`, method === 'GET' ? {} : { method, body: qs });
    const j = await res.json();
    if (!res.ok || j.error) {
      if (j.error?.code === 190) throw new Friendly('A conexão com o Instagram venceu: conecte de novo na Divulgação.');
      throw new Friendly(`Instagram recusou: ${j.error?.message || res.status}`);
    }
    return j;
  };
  const list = images.slice(0, 10);
  if (!list.length) throw new Friendly('O Instagram precisa de pelo menos uma imagem.');
  let container: string;
  // vídeo vira Reels (também aparece no feed); o processamento é mais demorado
  const video = isVideo(list);
  if (video) {
    container = (await call(`${acc.account_id}/media`, { media_type: 'REELS', video_url: list[0].url, caption, share_to_feed: 'true', ...(list[0].poster ? { cover_url: list[0].poster } : {}) })).id;
  } else if (list.length === 1) {
    container = (await call(`${acc.account_id}/media`, { image_url: list[0].url, caption, alt_text: list[0].alt || '' })).id;
  } else {
    const children: string[] = [];
    for (const img of list) children.push((await call(`${acc.account_id}/media`, { image_url: img.url, is_carousel_item: 'true', alt_text: img.alt || '' })).id);
    container = (await call(`${acc.account_id}/media`, { media_type: 'CAROUSEL', children: children.join(','), caption })).id;
  }
  for (let i = 0; i < (video ? 40 : 30); i++) {
    const { status_code } = await call(container, { fields: 'status_code' }, 'GET');
    if (status_code === 'FINISHED') break;
    if (status_code === 'ERROR' || status_code === 'EXPIRED') throw new Friendly(`O Instagram não conseguiu processar ${video ? 'o vídeo' : 'as imagens'}.`);
    await wait(video ? 3000 : 2000);
  }
  const { id } = await call(`${acc.account_id}/media_publish`, { creation_id: container });
  const { permalink } = await call(id, { fields: 'permalink' }, 'GET');
  return permalink || `https://www.instagram.com/${String(acc.name || '').replace(/^@/, '')}/`;
}

async function publish(id: string) {
  const [post] = await db(`social_posts?id=eq.${encodeURIComponent(id)}&select=*,projects(title)`);
  if (!post) throw new Friendly('Post não encontrado.');
  if (post.status === 'publicado') return { permalink: post.permalink };
  if (post.status === 'publicando') throw new Friendly('Esse post já está sendo publicado.');
  const [acc] = await db(`social_accounts?network=eq.${post.network}&select=*`);
  const name = NAMES[post.network];
  if (!acc) throw new Friendly(`Conecte o ${name} na Divulgação antes de aprovar.`);
  if (acc.expires_at && Date.parse(acc.expires_at) < Date.now()) throw new Friendly(`A conexão com o ${name} venceu: conecte de novo.`);
  await patchPost(id, { status: 'publicando', error: null });
  const title = post.projects?.title || 'Projeto';
  try {
    const images = (Array.isArray(post.images) ? post.images : []) as Img[];
    const permalink = post.network === 'linkedin' ? await postLinkedIn(acc, post.caption, images) : await postInstagram(acc, post.caption, images);
    await patchPost(id, { status: 'publicado', permalink, published_at: new Date().toISOString() });
    // o link do post entra no projeto (vira um botão no site)
    const have = await db(`project_links?project_id=eq.${post.project_id}&url=eq.${encodeURIComponent(permalink)}&select=id`);
    if (!have.length) {
      await db('project_links', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ project_id: post.project_id, platform: post.network, label: `Ver no ${name}`, url: permalink, sort_order: 900 }),
      });
    }
    await notify('sistema', `Publicado no ${name}: ${title}`, 'O link do post já foi adicionado ao projeto.', permalink);
    return { permalink };
  } catch (err) {
    const msg = err instanceof Friendly ? err.message : 'Erro inesperado ao publicar.';
    console.error(err);
    await patchPost(id, { status: 'erro', error: msg });
    await notify('alerta', `Não publicou no ${name}: ${title}`, msg, '#divulgacao');
    throw err instanceof Friendly ? err : new Friendly(msg);
  }
}

// Renova a chave do Instagram (vale 60 dias; renovar antes de vencer)
async function renew() {
  const rows = await db('social_accounts?network=eq.instagram&select=*');
  const acc = rows?.[0];
  if (!acc) return { renovado: false };
  const j = await fetch(`https://graph.instagram.com/refresh_access_token?${new URLSearchParams({ grant_type: 'ig_refresh_token', access_token: acc.access_token })}`).then((r) => r.json());
  if (!j.access_token) throw new Friendly(j.error?.message || 'O Instagram não renovou a chave.');
  await saveAccount({ network: 'instagram', account_id: acc.account_id, name: acc.name, access_token: j.access_token, refresh_token: null, expires_at: new Date(Date.now() + (j.expires_in || 5184000) * 1000).toISOString() });
  return { renovado: true };
}

// ---------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const url = new URL(req.url);
  try {
    const cb = url.pathname.match(/\/callback\/(linkedin|instagram)\/?$/);
    if (req.method === 'GET' && cb) return await callback(cb[1], url);
    if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
    const auth = req.headers.get('Authorization');
    const trusted = !!SERVICE && auth === `Bearer ${SERVICE}`; // rotina diária (GitHub)
    if (!trusted && !(await isAdmin(auth))) return reply({ error: 'Só o administrador do painel pode usar.' }, 403);
    const input = await req.json().catch(() => ({}));
    if (input.action === 'renovar') return reply(await renew());
    if (!trusted && input.action === 'conectar') return reply(await connect(String(input.network), String(input.return_to || '')));
    if (!trusted && input.action === 'desconectar') {
      await db(`social_accounts?network=eq.${encodeURIComponent(String(input.network))}`, { method: 'DELETE' });
      return reply({ ok: true });
    }
    if (!trusted && input.action === 'publicar') return reply(await publish(String(input.id)));
    return reply({ error: 'Ação desconhecida.' }, 400);
  } catch (err) {
    if (err instanceof Friendly) return reply({ error: err.message }, 400);
    console.error(err);
    return reply({ error: 'Erro inesperado na função.' }, 500);
  }
});
