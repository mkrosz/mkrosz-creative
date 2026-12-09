// =====================================================================
//  Divulgação (seção do painel): posts do LinkedIn e do Instagram.
//  - Ao publicar um projeto, o painel gera os posts (texto pela IA no padrão
//    de cada rede + carrossel 1080×1350) e eles ficam aqui "para aprovar".
//  - Os posts aparecem por projeto; clicar abre um painel lateral para revisar
//    cada rede: formato (carrossel, imagem única ou vídeo), quais imagens e em
//    que ordem, e o texto. O painel remonta as imagens sozinho.
//  - As contas ficam num painel lateral próprio (botão "Contas" no topo).
//  - Nada vai para as redes sem o clique em "Aprovar e publicar".
//  - Publicado, o link do post entra sozinho no projeto (botão no site).
//
//  Cada item de social_posts.images guarda, além da imagem pronta (url, alt),
//  de onde ela veio: kind ('capa' | 'foto' | 'final'), src e caption. É isso
//  que permite reabrir e editar a sequência. No formato vídeo o item é
//  { type: 'video', url, poster, alt }. Nada disso muda o banco.
// =====================================================================
import { platformIcon } from '../shared/platforms.js';

const NETS = {
  linkedin: { label: 'LinkedIn', limit: 3000, color: '#0a66c2' },
  instagram: { label: 'Instagram', limit: 2200, color: '#e1306c' },
};
const STATUS = { pendente: 'Para aprovar', publicando: 'Publicando…', publicado: 'Publicado', erro: 'Deu erro' };
const FORMATS = { carrossel: 'Carrossel', unico: 'Imagem única', video: 'Vídeo' };
const MAX_SLIDES = 10; // limite do carrossel do Instagram (o LinkedIn aceita 20)
const esc = (v = '') => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dateBr = (v) => (v ? new Date(v).toLocaleString('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');
const clean = (u) => String(u || '').split('#')[0];
const projectUrl = (p) => `${location.origin}/p/${encodeURIComponent(p.slug || p.id)}/`;

async function invokeSocial(sb, body) {
  const { data, error } = await sb.functions.invoke('social', { body });
  if (!error) return data;
  const msg = await error.context?.json?.().then((j) => j?.error).catch(() => '');
  if (msg) throw new Error(msg);
  if (error.context?.status === 404) throw new Error('A função "social" ainda não foi publicada no Supabase (o workflow publica no próximo push).');
  throw new Error('Não foi possível falar com a função "social". Tente de novo.');
}

// ---------------------------------------------------------------------
//  Imagens do post: de onde vêm e como são montadas
// ---------------------------------------------------------------------
// O que o projeto tem para usar: imagens da galeria (vídeo entra pela capa dele)
// e, à parte, os vídeos (arquivos; YouTube não dá para postar).
function sourcesOf(p) {
  const photos = [], seen = new Set();
  const add = (src, caption = '', alt = '') => {
    src = clean(src);
    if (!src || seen.has(src)) return;
    seen.add(src);
    photos.push({ kind: 'foto', src, caption: caption || '', alt: alt || caption || '' });
  };
  if (p.cover_url) add(p.cover_url, '', p.cover_alt || p.title);
  (p.media || []).forEach((m) => {
    if (m.type === 'embed' || /youtu\.?be/.test(m.url || '')) return;
    if (m.type === 'video') add(m.poster, m.caption, m.alt);
    else add(m.url, m.caption, m.alt);
  });
  const videos = (p.media || [])
    .filter((m) => m.type === 'video' && m.url && !/youtu\.?be/.test(m.url))
    .map((m) => ({ url: clean(m.url), poster: clean(m.poster), alt: m.alt || m.caption || p.title }));
  return { photos, videos };
}
// padrão ao criar: capa com o título → até 8 imagens da galeria → slide final
// (a capa do projeto já aparece no slide de capa, então não se repete)
function defaultPlan(p) {
  const { photos } = sourcesOf(p);
  const gallery = photos.filter((x) => x.src !== clean(p.cover_url));
  return [{ kind: 'capa' }, ...(gallery.length ? gallery : photos).slice(0, 8), { kind: 'final' }];
}
const planKey = (plan) => JSON.stringify(plan.map((x) => [x.kind, x.src || '']));
// o que está salvo no post, no formato do editor
function savedState(post, p) {
  const imgs = Array.isArray(post.images) ? post.images : [];
  if (imgs[0]?.type === 'video') return { format: 'video', video: imgs[0].url, plan: defaultPlan(p), known: true };
  if (imgs.length && imgs.every((x) => x.kind)) {
    const plan = imgs.map((x) => (x.kind === 'foto' ? { kind: 'foto', src: x.src, caption: x.caption || '', alt: x.alt || '' } : { kind: x.kind }));
    return { format: plan.length === 1 ? 'unico' : 'carrossel', plan, known: true };
  }
  // posts antigos (antes da edição de imagens): começa do padrão do projeto
  return { format: imgs.length === 1 ? 'unico' : 'carrossel', plan: defaultPlan(p), known: false };
}

// monta as imagens (1080×1350) da sequência escolhida e envia para o storage
async function buildImages(p, plan, { data, upload }) {
  const url = projectUrl(p);
  const { postSlides } = await import('./media-tools.js');
  const files = await postSlides({
    title: p.title, site: data.settings.site_name, url, color: p.accent_color,
    cover: clean(p.cover_url || sourcesOf(p).photos[0]?.src),
    slides: plan,
  });
  const images = [];
  for (const f of files) {
    const it = f.slide || { kind: 'foto' };
    const alt = it.kind === 'capa' ? p.cover_alt || p.title : it.kind === 'final' ? `Veja o projeto completo: ${url}` : it.alt || p.title;
    images.push({
      url: await upload(f, 'posts', 'image/*', { keep: true }), alt, kind: it.kind,
      ...(it.kind === 'foto' ? { src: it.src, caption: it.caption || '' } : {}),
    });
  }
  return images;
}

// ---------------------------------------------------------------------
//  Gerar os posts de um projeto (chamado ao publicar e pelo botão daqui)
// ---------------------------------------------------------------------
export async function generatePosts(p, ctx) {
  const { sb, data, assistant, notes, force = false } = ctx;
  const { data: have, error } = await sb.from('social_posts').select('network,status').eq('project_id', p.id).neq('status', 'descartado');
  if (error) throw error;
  const nets = Object.keys(NETS).filter((n) => force || !have.some((h) => h.network === n));
  if (!nets.length) return 0;
  const url = projectUrl(p);
  const tags = (p.tag_ids || []).map((id) => data.tags.find((t) => t.id === id)?.name).filter(Boolean);
  // pede só as redes que faltam (uma rede só = um pedido menor e mais rápido)
  const texts = await assistant({ action: 'post', title: p.title, description: p.short_description || '', tags, url, ...(nets.length === 1 ? { only: nets[0] } : {}) });
  const images = await buildImages(p, defaultPlan(p), ctx);
  const rows = nets.map((n) => ({ project_id: p.id, network: n, status: 'pendente', caption: texts[n] || '', images }));
  const { error: insErr } = await sb.from('social_posts').insert(rows);
  if (insErr) throw insErr;
  notes?.notify('sistema', `Posts prontos para aprovar: ${p.title}`, `${nets.map((n) => NETS[n].label).join(' e ')}. Revise e aprove em Divulgação.`, '#divulgacao');
  return rows.length;
}

// ---------------------------------------------------------------------
//  Painel lateral próprio da Divulgação (mesmo visual da gaveta do painel)
// ---------------------------------------------------------------------
function openPanel({ title, wide = false, onClose }) {
  const opener = document.activeElement;
  const root = document.createElement('div');
  root.className = `drawer soc-panel${wide ? ' soc-panel--wide' : ''}`;
  root.innerHTML = `
    <div class="drawer__backdrop" data-panel-close></div>
    <div class="drawer__panel" role="dialog" aria-modal="true" aria-labelledby="soc-panel-title">
      <header class="drawer__head">
        <div class="drawer__heading"><h2 id="soc-panel-title">${esc(title)}</h2></div>
        <button class="icon-btn" type="button" data-panel-close aria-label="Fechar"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      </header>
      <div class="drawer__body" data-panel-body></div>
      <footer class="drawer__foot" data-panel-foot hidden></footer>
    </div>`;
  document.body.append(root);
  document.body.style.overflow = 'hidden';
  const close = () => {
    if (!root.isConnected) return;
    root.remove();
    document.body.style.overflow = '';
    removeEventListener('keydown', onKey, true);
    onClose?.();
    opener?.focus?.();
  };
  const onKey = (e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } };
  addEventListener('keydown', onKey, true);
  root.addEventListener('click', (e) => { if (e.target.closest('[data-panel-close]')) close(); });
  setTimeout(() => root.querySelector('[data-panel-close].icon-btn')?.focus(), 0);
  return { root, body: root.querySelector('[data-panel-body]'), foot: root.querySelector('[data-panel-foot]'), close };
}

// ---------------------------------------------------------------------
//  A seção
// ---------------------------------------------------------------------
export function renderSocial(el, ctx) {
  const { sb, demo, data, toast, confirmDialog, errorMessage } = ctx;
  if (demo) {
    el.innerHTML = `<div class="empty-state"><h3>Divulgação precisa do Supabase</h3><p>No modo demonstração não dá para gerar nem publicar posts. Com o Supabase configurado, ao publicar um projeto a IA escreve os posts do LinkedIn e do Instagram e monta o carrossel; você revisa aqui e aprova.</p></div>`;
    return;
  }

  // voltou do login da rede (?social=ok&rede=linkedin&msg=…)
  const qs = new URLSearchParams(location.search);
  if (qs.get('social')) {
    const net = NETS[qs.get('rede')]?.label || 'rede';
    if (qs.get('social') === 'ok') toast(`${net} conectado${qs.get('msg') ? `: ${qs.get('msg')}` : ''}`);
    else toast(`Não conectou o ${net}: ${qs.get('msg') || 'tente de novo'}`, 'error');
    history.replaceState(null, '', `${location.pathname}#divulgacao`);
  }

  // botão "Contas" no topo da página (ao lado do título)
  const actions = document.querySelector('#section-actions');
  if (actions) {
    actions.innerHTML = `<button class="btn btn--ghost soc-accbtn" type="button" id="soc-accounts-btn" aria-haspopup="dialog">
      ${Object.keys(NETS).map((n) => `<span class="soc-accbtn__net" data-acc-dot="${n}" title="${NETS[n].label}">${platformIcon(n, 16)}</span>`).join('')}
      Contas</button>`;
    actions.querySelector('#soc-accounts-btn').addEventListener('click', openAccounts);
  }

  const published = data.projects.filter((p) => p.published !== false);
  el.innerHTML = `
    <div class="social">
      <div class="card-box social__new">
        <h3>Criar posts de um projeto</h3>
        <p class="muted small">Ao publicar um projeto novo, os posts são criados sozinhos. Para um projeto que já estava no ar, escolha aqui.</p>
        <div class="social__new-row">
          <select class="input" id="soc-project">${published.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join('') || '<option value="">Nenhum projeto publicado</option>'}</select>
          <button class="btn btn--primary" type="button" id="soc-generate" ${published.length ? '' : 'disabled'}>Gerar posts</button>
        </div>
        <p class="muted small" id="soc-gen-status" aria-live="polite"></p>
      </div>
      <section><h3 class="social__title">Para aprovar</h3><div id="soc-pending" class="soc-grid"><p class="muted small">Carregando…</p></div></section>
      <section><h3 class="social__title">Publicados</h3><div id="soc-done" class="social__list"></div></section>
    </div>`;

  let posts = [];
  const accounts = {};
  let review = null; // painel de revisão aberto: { projectId, panel, active, state }

  const projectOf = (id, post) => data.projects.find((x) => x.id === id) || { id, title: post?.projects?.title || 'Projeto', slug: post?.projects?.slug, media: [] };
  const connected = (n) => accounts[n] && !(accounts[n].expires_at && Date.parse(accounts[n].expires_at) < Date.now());

  // ---------- contas ----------
  async function loadAccounts() {
    const { data: rows, error } = await sb.rpc('social_status');
    if (error) throw error;
    Object.keys(accounts).forEach((k) => delete accounts[k]);
    (rows || []).forEach((r) => { accounts[r.network] = r; });
    document.querySelectorAll('[data-acc-dot]').forEach((d) => d.classList.toggle('is-on', !!connected(d.dataset.accDot)));
  }
  function accountsHtml() {
    return `<p class="muted small">Conecte as contas onde os posts vão ser publicados. Nada é publicado sem a sua aprovação.</p>
      ${Object.entries(NETS).map(([n, info]) => {
        const a = accounts[n];
        const days = a?.expires_at ? Math.ceil((Date.parse(a.expires_at) - Date.now()) / 86400000) : null;
        const expired = days !== null && days <= 0;
        const status = !a ? 'Não conectado' : expired ? 'Conexão vencida: conecte de novo' : `${esc(a.name || info.label)}${days !== null ? ` · válida por ${days} dia${days === 1 ? '' : 's'}${n === 'instagram' ? ' (renova sozinha)' : ''}` : ''}`;
        return `<div class="card-box social__acc ${a && !expired ? 'is-on' : ''}">
          <span class="social__acc-icon" style="color:${info.color}">${platformIcon(n, 26)}</span>
          <div><strong>${info.label}</strong><span class="muted small">${status}</span></div>
          <div class="social__acc-actions">
            <button class="btn btn--sm ${a && !expired ? 'btn--ghost' : 'btn--primary'}" type="button" data-connect="${n}">${a ? 'Reconectar' : 'Conectar'}</button>
            ${a ? `<button class="btn btn--sm btn--ghost" type="button" data-disconnect="${n}">Desconectar</button>` : ''}
          </div>
        </div>`;
      }).join('')}`;
  }
  function openAccounts() {
    const panel = openPanel({ title: 'Contas conectadas' });
    panel.body.innerHTML = accountsHtml();
    panel.body.addEventListener('click', async (e) => {
      const con = e.target.closest('[data-connect]');
      if (con) {
        con.disabled = true;
        try {
          const { url } = await invokeSocial(sb, { action: 'conectar', network: con.dataset.connect, return_to: `${location.origin}${location.pathname}` });
          location.href = url;
        } catch (err) { toast(err.message, 'error'); con.disabled = false; }
        return;
      }
      const dis = e.target.closest('[data-disconnect]');
      if (dis) {
        const label = NETS[dis.dataset.disconnect].label;
        if (!(await confirmDialog(`Desconectar o ${label}?`, 'Os posts que já foram publicados continuam nas redes e no projeto. Para publicar de novo, é só conectar.', 'Desconectar'))) return;
        try {
          await invokeSocial(sb, { action: 'desconectar', network: dis.dataset.disconnect });
          toast(`${label} desconectado`);
          await loadAccounts();
          panel.body.innerHTML = accountsHtml();
        } catch (err) { toast(err.message, 'error'); }
      }
    });
  }

  // ---------- lista ----------
  async function loadPosts() {
    const { data: rows, error } = await sb.from('social_posts').select('*, projects(title, slug)').neq('status', 'descartado').order('created_at', { ascending: false }).limit(60);
    if (error) throw error;
    posts = rows;
    drawPosts();
  }

  const byProject = (list) => {
    const map = new Map();
    list.forEach((p) => { if (!map.has(p.project_id)) map.set(p.project_id, []); map.get(p.project_id).push(p); });
    return [...map.entries()];
  };
  // imagem do card: a capa do projeto ou, sem ela, a 1ª imagem de um dos posts
  const thumbOf = (proj, list) => {
    if (proj.cover_url) return clean(proj.cover_url);
    const im = list.map((x) => (Array.isArray(x.images) ? x.images[0] : null)).find(Boolean);
    return im ? (im.type === 'video' ? im.poster || '' : im.url) : '';
  };

  function drawPosts() {
    const pending = byProject(posts.filter((p) => p.status !== 'publicado'));
    const done = byProject(posts.filter((p) => p.status === 'publicado'));
    el.querySelector('#soc-pending').innerHTML = pending.length ? pending.map(([pid, list]) => {
      const proj = projectOf(pid, list[0]);
      const img = thumbOf(proj, list);
      return `<button class="card-box soc-proj" type="button" data-review="${esc(pid)}">
        <span class="soc-proj__img">${img ? `<img src="${esc(img)}" alt="" loading="lazy">` : ''}</span>
        <span class="soc-proj__body">
          <strong>${esc(proj.title)}</strong>
          <span class="soc-proj__nets">${list.map((p) => `<span class="soc-pill ${p.status === 'erro' ? 'is-error' : ''}"><span style="color:${NETS[p.network].color}">${platformIcon(p.network, 14)}</span>${STATUS[p.status] || p.status}</span>`).join('')}</span>
          <span class="muted small">Criado ${dateBr(list[list.length - 1].created_at)}</span>
        </span>
        <span class="soc-proj__go" aria-hidden="true">Revisar<svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></span>
      </button>`;
    }).join('') : '<p class="muted small">Nenhum post esperando aprovação.</p>';
    el.querySelector('#soc-done').innerHTML = done.length ? done.map(([pid, list]) => `
      <div class="card-box social__done">
        <span><strong>${esc(projectOf(pid, list[0]).title)}</strong> <span class="muted small">· ${dateBr(list[0].published_at)}</span></span>
        <span class="social__done-links">${list.map((p) => (p.permalink ? `<a class="btn btn--ghost btn--sm" href="${esc(p.permalink)}" target="_blank" rel="noopener"><span style="color:${NETS[p.network].color}">${platformIcon(p.network, 14)}</span>Ver no ${NETS[p.network].label}</a>` : '')).join('')}</span>
      </div>`).join('') : '<p class="muted small">Nada publicado ainda.</p>';
  }

  el.addEventListener('click', (e) => {
    const card = e.target.closest('[data-review]');
    if (card) openReview(card.dataset.review);
  });

  // ---------- revisão (painel lateral) ----------
  function openReview(projectId) {
    const list = posts.filter((p) => p.project_id === projectId && p.status !== 'publicado');
    if (!list.length) return;
    const proj = projectOf(projectId, list[0]);
    const panel = openPanel({ title: proj.title, wide: true, onClose: () => { review = null; } });
    // estado de edição de cada post (formato, sequência de imagens, vídeo)
    const state = Object.fromEntries(list.map((p) => {
      const s = savedState(p, proj);
      return [p.id, { ...s, saved: s, carousel: s.format === 'carrossel' ? s.plan : defaultPlan(proj) }];
    }));
    review = { projectId, panel, proj, active: list[0].id, state };
    drawReview();
    wireReview();
  }

  const isDirty = (p, s) => {
    if (s.format === 'video') return !(s.saved.format === 'video' && s.saved.video === s.video);
    return s.saved.format === 'video' || !s.saved.known || planKey(s.plan) !== planKey(s.saved.plan);
  };

  function tile(it, proj, i, total) {
    const label = it.kind === 'capa' ? 'Capa com o título' : it.kind === 'final' ? 'Slide final com o link' : it.caption || 'Imagem do projeto';
    const src = it.kind === 'capa' ? clean(proj.cover_url || sourcesOf(proj).photos[0]?.src) : it.src;
    const inner = it.kind === 'final'
      ? `<span class="rv-tile__final">Veja o projeto completo</span>`
      : `${src ? `<img src="${esc(src)}" alt="" loading="lazy">` : ''}${it.kind === 'capa' ? `<span class="rv-tile__capa">${esc(proj.title)}</span>` : ''}`;
    return `<li class="rv-tile" draggable="true" data-i="${i}">
      <span class="rv-tile__img">${inner}<b class="rv-tile__n">${i + 1}</b></span>
      <span class="rv-tile__label" title="${esc(label)}">${esc(label)}</span>
      <span class="rv-tile__ctrl">
        <button type="button" class="icon-btn" data-move="-1" aria-label="Mover para antes" ${i === 0 ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="m15 18-6-6 6-6"/></svg></button>
        <button type="button" class="icon-btn" data-move="1" aria-label="Mover para depois" ${i === total - 1 ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="m9 18 6-6-6-6"/></svg></button>
        <button type="button" class="icon-btn" data-remove aria-label="Tirar do post" ${total === 1 ? 'disabled' : ''}><svg viewBox="0 0 24 24"><path d="M6 6l12 12M18 6 6 18"/></svg></button>
      </span>
    </li>`;
  }

  function paneHtml(p) {
    const { proj, state } = review;
    const s = state[p.id];
    const net = NETS[p.network];
    const { photos, videos } = sourcesOf(proj);
    const dirty = isDirty(p, s);
    const used = new Set(s.plan.map((x) => `${x.kind}|${x.src || ''}`));
    const pool = [{ kind: 'capa' }, ...photos, { kind: 'final' }].filter((x) => !used.has(`${x.kind}|${x.src || ''}`));
    const saved = Array.isArray(p.images) ? p.images : [];

    const formatBar = `<div class="rv-row"><span class="rv-label">Formato</span>
      <div class="seg" role="group" aria-label="Formato do post">${Object.entries(FORMATS).map(([k, l]) => `<button type="button" data-format="${k}" aria-pressed="${s.format === k}" ${k === 'video' && !videos.length ? 'disabled title="O projeto não tem vídeo (arquivo) na galeria"' : ''}>${l}</button>`).join('')}</div></div>`;

    let media;
    if (s.format === 'video') {
      media = `<div class="rv-block"><span class="rv-label">Vídeo do projeto</span>
        <div class="rv-videos">${videos.map((v) => `<button type="button" class="rv-video" data-video="${esc(v.url)}" aria-pressed="${s.video === v.url}">
          ${v.poster ? `<img src="${esc(v.poster)}" alt="" loading="lazy">` : '<span class="rv-video__none">Vídeo</span>'}<span class="rv-video__play" aria-hidden="true"><svg viewBox="0 0 24 24"><path d="M8 5v14l11-7z"/></svg></span>
        </button>`).join('')}</div>
        <p class="muted small">${p.network === 'instagram' ? 'No Instagram o vídeo vira um Reels (aparece também no feed).' : 'No LinkedIn o vídeo é publicado direto no post.'}</p></div>`;
    } else {
      const max = s.format === 'unico' ? 1 : MAX_SLIDES;
      media = `<div class="rv-block">
          <span class="rv-label">${s.format === 'unico' ? 'Imagem do post' : `Imagens do post, em ordem <span class="muted small">(${s.plan.length} de ${MAX_SLIDES}) · arraste ou use as setas</span>`}</span>
          <ol class="rv-plan" data-plan>${s.plan.map((it, i) => tile(it, proj, i, s.plan.length)).join('')}</ol>
        </div>
        <div class="rv-block"><span class="rv-label">${s.format === 'unico' ? 'Trocar por' : 'Adicionar do projeto'}</span>
          ${pool.length ? `<ul class="rv-pool">${pool.map((it) => {
            const src = it.kind === 'capa' ? clean(proj.cover_url || photos[0]?.src) : it.src;
            const label = it.kind === 'capa' ? 'Capa com o título' : it.kind === 'final' ? 'Slide final' : it.caption || 'Imagem';
            return `<li><button type="button" class="rv-add" data-add='${esc(JSON.stringify(it))}' ${s.format !== 'unico' && s.plan.length >= max ? 'disabled' : ''} title="${esc(label)}">
              ${it.kind === 'final' ? '<span class="rv-tile__final">Final</span>' : src ? `<img src="${esc(src)}" alt="" loading="lazy">` : ''}
              <span class="rv-add__plus" aria-hidden="true">+</span><span class="visually-hidden">Adicionar ${esc(label)}</span>
            </button></li>`;
          }).join('')}</ul>` : '<p class="muted small">Todas as imagens do projeto já estão no post.</p>'}
        </div>
        <div class="rv-build ${dirty ? 'is-dirty' : ''}">
          ${dirty
            ? `<p>${s.saved.known ? 'As imagens mudaram.' : 'Este post foi criado antes da edição de imagens.'} Monte de novo para ver como fica (a aprovação também monta sozinha).</p>
               <button class="btn btn--primary btn--sm" type="button" data-build>Montar imagens</button>`
            : `<span class="rv-label">Como vai ficar</span>
               <div class="post-card__slides">${saved.map((im, i) => `<a href="${esc(im.url)}" target="_blank" rel="noopener" title="Imagem ${i + 1}"><img src="${esc(im.url)}" alt="${esc(im.alt || '')}" loading="lazy"></a>`).join('')}</div>`}
        </div>`;
    }

    return `<div class="rv" data-pane="${esc(p.id)}">
      ${p.status === 'erro' && p.error ? `<p class="form-error">Não publicou: ${esc(p.error)}</p>` : ''}
      ${formatBar}
      ${media}
      <label class="field full"><span>Texto do post</span>
        <textarea class="input" rows="9" data-caption maxlength="${net.limit}">${esc(p.caption)}</textarea>
        <span class="len-meter" data-len>${p.caption.length} / ${net.limit} caracteres</span>
      </label>
      <div class="post-card__actions">
        <button class="btn btn--ghost btn--sm" type="button" data-regen>Gerar texto de novo</button>
        <button class="btn btn--ghost btn--sm" type="button" data-copy>Copiar texto</button>
      </div>
    </div>`;
  }

  function drawReview(focusSel) {
    if (!review) return;
    const { panel, projectId } = review;
    const list = posts.filter((p) => p.project_id === projectId && p.status !== 'publicado');
    if (!list.length) { panel.close(); return; }
    if (!list.some((p) => p.id === review.active)) review.active = list[0].id;
    const p = list.find((x) => x.id === review.active);
    const net = NETS[p.network];
    panel.body.innerHTML = `
      ${list.length > 1 ? `<div class="tabs" role="tablist" aria-label="Rede">${list.map((x) => `<button type="button" role="tab" data-net-tab="${esc(x.id)}" aria-selected="${x.id === p.id}"><span style="color:${x.id === p.id ? 'inherit' : NETS[x.network].color}">${platformIcon(x.network, 16)}</span>${NETS[x.network].label}${x.status === 'erro' ? ' <span class="badge badge--alert">!</span>' : ''}</button>`).join('')}</div>` : ''}
      ${paneHtml(p)}`;
    panel.foot.hidden = false;
    panel.foot.innerHTML = `
      <button class="btn btn--ghost btn--danger" type="button" data-discard>Descartar</button>
      <span class="spacer"></span>
      <button class="btn btn--primary" type="button" data-approve ${p.status === 'publicando' ? 'disabled' : ''}>${connected(p.network) ? `Publicar no ${net.label}` : `Conectar o ${net.label}`}</button>`;
    if (focusSel) panel.root.querySelector(focusSel)?.focus();
  }

  // salva o texto do post ativo se mudou
  async function saveCaption(p) {
    const ta = review?.panel.body.querySelector('[data-caption]');
    if (!ta) return;
    const caption = ta.value;
    if (caption === p.caption) return;
    const { error } = await sb.from('social_posts').update({ caption }).eq('id', p.id);
    if (error) throw error;
    p.caption = caption;
  }
  // grava as imagens (monta de novo quando a sequência mudou)
  async function saveImages(p, s, status) {
    let images;
    if (s.format === 'video') {
      const v = sourcesOf(review.proj).videos.find((x) => x.url === s.video);
      if (!v) throw new Error('Escolha um vídeo do projeto.');
      images = [{ type: 'video', url: v.url, poster: v.poster, alt: v.alt }];
    } else {
      if (status) status.textContent = 'Montando as imagens…';
      images = await buildImages(review.proj, s.plan, ctx);
      if (!images.length) throw new Error('Nenhuma imagem pôde ser montada. Escolha outras.');
    }
    const { error } = await sb.from('social_posts').update({ images }).eq('id', p.id);
    if (error) throw error;
    p.images = images;
    const fresh = savedState(p, review.proj);
    s.saved = fresh;
    if (s.format !== 'video') s.plan = fresh.plan;
  }

  function wireReview() {
    const { panel } = review;
    const cur = () => posts.find((x) => x.id === review.active);
    const st = () => review.state[review.active];
    const changed = (focusSel) => drawReview(focusSel);

    panel.body.addEventListener('input', (e) => {
      if (!e.target.matches('[data-caption]')) return;
      panel.body.querySelector('[data-len]').textContent = `${e.target.value.length} / ${NETS[cur().network].limit} caracteres`;
    });
    panel.body.addEventListener('focusout', (e) => {
      if (e.target.matches('[data-caption]')) saveCaption(cur()).catch((err) => toast(errorMessage(err), 'error'));
    });

    panel.body.addEventListener('click', async (e) => {
      const p = cur(), s = st();
      const tab = e.target.closest('[data-net-tab]');
      if (tab) {
        try { await saveCaption(p); } catch (err) { toast(errorMessage(err), 'error'); }
        review.active = tab.dataset.netTab;
        return changed(`[data-net-tab="${CSS.escape(review.active)}"]`);
      }
      const fmt = e.target.closest('[data-format]');
      if (fmt && !fmt.disabled) {
        const f = fmt.dataset.format;
        if (f === s.format) return;
        if (s.format === 'carrossel') s.carousel = s.plan;
        if (f === 'carrossel') s.plan = s.carousel?.length > 1 ? s.carousel : defaultPlan(review.proj);
        if (f === 'unico') s.plan = [s.plan.find((x) => x.kind === 'foto') || s.plan[0] || { kind: 'capa' }];
        if (f === 'video') s.video = s.video || sourcesOf(review.proj).videos[0]?.url;
        s.format = f;
        return changed(`[data-format="${f}"]`);
      }
      const vid = e.target.closest('[data-video]');
      if (vid) { s.video = vid.dataset.video; return changed(`[data-video="${CSS.escape(s.video)}"]`); }
      const add = e.target.closest('[data-add]');
      if (add && !add.disabled) {
        const it = JSON.parse(add.dataset.add);
        s.plan = s.format === 'unico' ? [it] : [...s.plan, it].slice(0, MAX_SLIDES);
        return changed();
      }
      const t = e.target.closest('.rv-tile');
      if (t) {
        const i = +t.dataset.i;
        const mv = e.target.closest('[data-move]');
        if (mv && !mv.disabled) {
          const j = i + +mv.dataset.move;
          const plan = [...s.plan];
          [plan[i], plan[j]] = [plan[j], plan[i]];
          s.plan = plan;
          return changed(`.rv-tile[data-i="${j}"] [data-move="${mv.dataset.move}"]`);
        }
        if (e.target.closest('[data-remove]') && s.plan.length > 1) {
          s.plan = s.plan.filter((_, k) => k !== i);
          return changed();
        }
        return;
      }
      if (e.target.closest('[data-build]')) {
        const btn = e.target.closest('[data-build]');
        btn.disabled = true;
        try { await saveImages(p, s, btn.previousElementSibling); toast('Imagens montadas'); } catch (err) { toast(errorMessage(err), 'error'); }
        return changed();
      }
      if (e.target.closest('[data-copy]')) {
        try { await navigator.clipboard.writeText(panel.body.querySelector('[data-caption]').value); toast('Texto copiado'); } catch { toast('Não deu para copiar: selecione o texto e copie.', 'error'); }
        return;
      }
      if (e.target.closest('[data-regen]')) {
        const btn = e.target.closest('[data-regen]');
        btn.disabled = true; btn.textContent = 'Escrevendo…';
        try {
          const proj = review.proj;
          const tags = (proj.tag_ids || []).map((id) => data.tags.find((x) => x.id === id)?.name).filter(Boolean);
          const texts = await ctx.assistant({ action: 'post', title: proj.title, description: proj.short_description || '', tags, url: projectUrl(proj), only: p.network });
          panel.body.querySelector('[data-caption]').value = texts[p.network] || '';
          await saveCaption(p);
          changed();
        } catch (err) { toast(errorMessage(err), 'error'); btn.disabled = false; btn.textContent = 'Gerar texto de novo'; }
      }
    });

    // arrastar para reordenar (mouse); pelo teclado ficam as setas de cada imagem
    let dragFrom = -1;
    panel.body.addEventListener('dragstart', (e) => { const t = e.target.closest('.rv-tile'); if (!t) return; dragFrom = +t.dataset.i; e.dataTransfer.effectAllowed = 'move'; t.classList.add('is-drag'); });
    panel.body.addEventListener('dragend', (e) => { e.target.closest?.('.rv-tile')?.classList.remove('is-drag'); dragFrom = -1; });
    panel.body.addEventListener('dragover', (e) => { if (dragFrom >= 0 && e.target.closest('.rv-tile')) e.preventDefault(); });
    panel.body.addEventListener('drop', (e) => {
      const t = e.target.closest('.rv-tile');
      if (!t || dragFrom < 0) return;
      e.preventDefault();
      const to = +t.dataset.i, s = st();
      const plan = [...s.plan];
      const [it] = plan.splice(dragFrom, 1);
      plan.splice(to, 0, it);
      s.plan = plan;
      dragFrom = -1;
      changed();
    });

    panel.foot.addEventListener('click', async (e) => {
      const p = cur(), s = st(), net = NETS[p.network];
      if (e.target.closest('[data-discard]')) {
        if (!(await confirmDialog('Descartar este post?', `O post do ${net.label} sai da lista e não é publicado.`, 'Descartar'))) return;
        const { error } = await sb.from('social_posts').update({ status: 'descartado' }).eq('id', p.id);
        if (error) return toast(errorMessage(error), 'error');
        posts = posts.filter((x) => x !== p);
        drawPosts();
        return drawReview();
      }
      const approve = e.target.closest('[data-approve]');
      if (!approve) return;
      if (!connected(p.network)) { openAccounts(); return; }
      try { await saveCaption(p); } catch (err) { toast(errorMessage(err), 'error'); return; }
      const what = s.format === 'video' ? 'o vídeo' : `${s.plan.length} imagem${s.plan.length === 1 ? '' : 'ns'}`;
      if (!(await confirmDialog(`Publicar no ${net.label} agora?`, `O post vai para o seu perfil público com ${what}. Depois de publicado, só dá para apagar pelo próprio ${net.label}.`, 'Aprovar e publicar'))) return;
      approve.disabled = true;
      try {
        if (isDirty(p, s)) { approve.textContent = s.format === 'video' ? 'Preparando…' : 'Montando as imagens…'; await saveImages(p, s); }
        approve.textContent = 'Publicando…';
        const { permalink } = await invokeSocial(sb, { action: 'publicar', id: p.id });
        toast(`Publicado no ${net.label}. O link já está no projeto.`);
        p.status = 'publicado'; p.permalink = permalink; p.published_at = new Date().toISOString();
        await ctx.reload?.();
      } catch (err) {
        toast(err.message || errorMessage(err), 'error');
        p.status = 'erro'; p.error = err.message;
      }
      drawPosts();
      drawReview();
    });
  }

  el.querySelector('#soc-generate').addEventListener('click', async (e) => {
    const p = data.projects.find((x) => x.id === el.querySelector('#soc-project').value);
    if (!p) return;
    const st = el.querySelector('#soc-gen-status');
    e.target.disabled = true;
    st.textContent = 'A IA está escrevendo os textos e montando o carrossel…';
    try {
      const n = await generatePosts(p, { ...ctx, force: false });
      if (!n && !(await confirmDialog('Esse projeto já tem posts', 'Gerar mais um post do LinkedIn e do Instagram para ele?', 'Gerar de novo'))) { st.textContent = ''; return; }
      if (!n) await generatePosts(p, { ...ctx, force: true });
      st.textContent = 'Posts criados: clique no projeto em "Para aprovar" para revisar.';
      await loadPosts();
    } catch (err) {
      st.textContent = `Não deu para criar: ${errorMessage(err)}`;
    } finally {
      e.target.disabled = false;
    }
  });

  (async () => {
    try { await loadAccounts(); } catch (err) { toast(`Não deu para ver as contas: ${errorMessage(err)}`, 'error'); }
    try { await loadPosts(); } catch (err) {
      el.querySelector('#soc-pending').innerHTML = `<p class="form-error">Não deu para carregar os posts: ${esc(errorMessage(err))}</p>`;
    }
  })();
}
