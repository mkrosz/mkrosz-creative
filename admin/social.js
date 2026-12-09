// =====================================================================
//  Divulgação (seção do painel): posts do LinkedIn e do Instagram.
//  - Ao publicar um projeto, o painel gera os posts (texto pela IA no padrão
//    de cada rede + carrossel 1080×1350) e eles ficam aqui "para aprovar".
//  - Nada vai para as redes sem o clique em "Aprovar e publicar".
//  - Publicado, o link do post entra sozinho no projeto (botão no site).
// =====================================================================
import { platformIcon } from '../shared/platforms.js';

const NETS = {
  linkedin: { label: 'LinkedIn', limit: 3000, color: '#0a66c2' },
  instagram: { label: 'Instagram', limit: 2200, color: '#e1306c' },
};
const STATUS = { pendente: 'Para aprovar', publicando: 'Publicando…', publicado: 'Publicado', erro: 'Deu erro' };
const esc = (v = '') => String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const dateBr = (v) => (v ? new Date(v).toLocaleString('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '');

async function invokeSocial(sb, body) {
  const { data, error } = await sb.functions.invoke('social', { body });
  if (!error) return data;
  const msg = await error.context?.json?.().then((j) => j?.error).catch(() => '');
  if (msg) throw new Error(msg);
  if (error.context?.status === 404) throw new Error('A função "social" ainda não foi publicada no Supabase (o workflow publica no próximo push).');
  throw new Error('Não foi possível falar com a função "social". Tente de novo.');
}

// ---------------------------------------------------------------------
//  Gerar os posts de um projeto (chamado ao publicar e pelo botão daqui)
// ---------------------------------------------------------------------
export async function generatePosts(p, { sb, data, assistant, upload, notes, force = false }) {
  const { data: have, error } = await sb.from('social_posts').select('network,status').eq('project_id', p.id).neq('status', 'descartado');
  if (error) throw error;
  const nets = Object.keys(NETS).filter((n) => force || !have.some((h) => h.network === n));
  if (!nets.length) return 0;
  const slug = p.slug || p.id;
  const url = `${location.origin}/p/${encodeURIComponent(slug)}/`;
  const tags = (p.tag_ids || []).map((id) => data.tags.find((t) => t.id === id)?.name).filter(Boolean);
  const texts = await assistant({ action: 'post', title: p.title, description: p.short_description || '', tags, url });

  // carrossel: capa + imagens da galeria (vídeo entra pela capa dele) + final
  const media = (p.media || []).filter((m) => m.type !== 'embed').map((m) => ({ src: (m.type === 'video' ? m.poster : m.url) || '', caption: m.caption || '', alt: m.alt || m.caption || '' })).filter((m) => m.src);
  const { postSlides } = await import('./media-tools.js');
  const files = await postSlides({
    title: p.title, site: data.settings.site_name, url, color: p.accent_color,
    cover: (p.cover_url || media[0]?.src || '').split('#')[0],
    images: media.map((m) => ({ src: m.src.split('#')[0], caption: m.caption })),
  });
  const alts = [p.cover_alt || p.title, ...media.slice(0, 8).map((m) => m.alt || p.title), `Veja o projeto completo: ${url}`];
  const images = [];
  for (const [i, f] of files.entries()) images.push({ url: await upload(f, 'posts', 'image/*', { keep: true }), alt: alts[i] || p.title });

  const rows = nets.map((n) => ({ project_id: p.id, network: n, status: 'pendente', caption: texts[n] || '', images }));
  const { error: insErr } = await sb.from('social_posts').insert(rows);
  if (insErr) throw insErr;
  notes?.notify('sistema', `Posts prontos para aprovar: ${p.title}`, `${nets.map((n) => NETS[n].label).join(' e ')}. Revise o texto e aprove em Divulgação.`, '#divulgacao');
  return rows.length;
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

  const published = data.projects.filter((p) => p.published !== false);
  el.innerHTML = `
    <div class="social">
      <div class="social__accounts" id="soc-accounts"><p class="muted">Carregando contas…</p></div>
      <div class="card-box social__new">
        <h3>Criar posts de um projeto</h3>
        <p class="muted small">Ao publicar um projeto novo, os posts são criados sozinhos. Para um projeto que já estava no ar, escolha aqui.</p>
        <div class="social__new-row">
          <select class="input" id="soc-project">${published.map((p) => `<option value="${esc(p.id)}">${esc(p.title)}</option>`).join('') || '<option value="">Nenhum projeto publicado</option>'}</select>
          <button class="btn btn--primary" type="button" id="soc-generate" ${published.length ? '' : 'disabled'}>Gerar posts</button>
        </div>
        <p class="muted small" id="soc-gen-status" aria-live="polite"></p>
      </div>
      <section><h3 class="social__title">Para aprovar</h3><div id="soc-pending" class="social__list"></div></section>
      <section><h3 class="social__title">Publicados</h3><div id="soc-done" class="social__list"></div></section>
    </div>`;

  let posts = [];
  const accounts = {};

  async function loadAccounts() {
    const box = el.querySelector('#soc-accounts');
    const { data: rows, error } = await sb.rpc('social_status');
    if (error) { box.innerHTML = `<p class="form-error">${esc(errorMessage(error))}</p>`; return; }
    Object.keys(accounts).forEach((k) => delete accounts[k]);
    (rows || []).forEach((r) => { accounts[r.network] = r; });
    box.innerHTML = Object.entries(NETS).map(([n, info]) => {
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
    }).join('');
  }

  async function loadPosts() {
    const { data: rows, error } = await sb.from('social_posts').select('*, projects(title, slug)').neq('status', 'descartado').order('created_at', { ascending: false }).limit(60);
    if (error) throw error;
    posts = rows;
    drawPosts();
  }

  function drawPosts() {
    const pending = posts.filter((p) => p.status !== 'publicado');
    const done = posts.filter((p) => p.status === 'publicado');
    el.querySelector('#soc-pending').innerHTML = pending.length ? pending.map(card).join('') : '<p class="muted small">Nenhum post esperando aprovação.</p>';
    el.querySelector('#soc-done').innerHTML = done.length ? done.map((p) => `
      <div class="card-box social__done">
        <span class="social__acc-icon" style="color:${NETS[p.network].color}">${platformIcon(p.network, 20)}</span>
        <span><strong>${esc(p.projects?.title || 'Projeto')}</strong> <span class="muted small">· ${NETS[p.network].label} · ${dateBr(p.published_at)}</span></span>
        ${p.permalink ? `<a class="btn btn--ghost btn--sm" href="${esc(p.permalink)}" target="_blank" rel="noopener">Abrir post</a>` : ''}
      </div>`).join('') : '<p class="muted small">Nada publicado ainda.</p>';
    el.querySelectorAll('.post-card').forEach(meter);
  }

  function card(p) {
    const net = NETS[p.network];
    const connected = accounts[p.network] && !(accounts[p.network].expires_at && Date.parse(accounts[p.network].expires_at) < Date.now());
    const imgs = Array.isArray(p.images) ? p.images : [];
    const shown = p.network === 'instagram' ? imgs.slice(0, 10) : imgs;
    return `<article class="card-box post-card" data-post="${esc(p.id)}">
      <header class="post-card__head">
        <span class="social__acc-icon" style="color:${net.color}">${platformIcon(p.network, 20)}</span>
        <strong>${net.label}</strong>
        <span class="muted small">· ${esc(p.projects?.title || 'Projeto')} · criado ${dateBr(p.created_at)}</span>
        <span class="badge ${p.status === 'erro' ? 'badge--off' : 'badge--draft'}">${STATUS[p.status] || p.status}</span>
      </header>
      ${shown.length ? `<div class="post-card__slides">${shown.map((im, i) => `<a href="${esc(im.url)}" target="_blank" rel="noopener" title="Imagem ${i + 1}"><img src="${esc(im.url)}" alt="${esc(im.alt || '')}" loading="lazy"></a>`).join('')}</div>` : ''}
      <label class="field full"><span>Texto do post</span>
        <textarea class="input" rows="9" data-caption maxlength="${net.limit}">${esc(p.caption)}</textarea>
        <span class="len-meter" data-len></span>
      </label>
      ${p.status === 'erro' && p.error ? `<p class="form-error">${esc(p.error)}</p>` : ''}
      <div class="post-card__actions">
        <button class="btn btn--primary" type="button" data-approve ${p.status === 'publicando' ? 'disabled' : ''}>${connected ? 'Aprovar e publicar' : `Conecte o ${net.label} para publicar`}</button>
        <button class="btn btn--ghost btn--sm" type="button" data-regen>Gerar texto de novo</button>
        <button class="btn btn--ghost btn--sm" type="button" data-copy>Copiar texto</button>
        <button class="btn btn--ghost btn--sm btn--danger" type="button" data-discard>Descartar</button>
      </div>
    </article>`;
  }

  const meter = (art) => {
    const ta = art.querySelector('[data-caption]');
    const p = posts.find((x) => x.id === art.dataset.post);
    art.querySelector('[data-len]').textContent = `${ta.value.length} / ${NETS[p.network].limit} caracteres`;
  };
  const saveCaption = async (art) => {
    const p = posts.find((x) => x.id === art.dataset.post);
    const caption = art.querySelector('[data-caption]').value;
    if (caption === p.caption) return;
    const { error } = await sb.from('social_posts').update({ caption }).eq('id', p.id);
    if (error) throw error;
    p.caption = caption;
  };

  el.addEventListener('input', (e) => { const art = e.target.closest('.post-card'); if (art && e.target.matches('[data-caption]')) meter(art); });
  el.addEventListener('focusout', (e) => {
    const art = e.target.closest('.post-card');
    if (art && e.target.matches('[data-caption]')) saveCaption(art).catch((err) => toast(errorMessage(err), 'error'));
  });

  el.addEventListener('click', async (e) => {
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
      try { await invokeSocial(sb, { action: 'desconectar', network: dis.dataset.disconnect }); toast(`${label} desconectado`); await loadAccounts(); drawPosts(); } catch (err) { toast(err.message, 'error'); }
      return;
    }
    const art = e.target.closest('.post-card');
    if (!art) return;
    const p = posts.find((x) => x.id === art.dataset.post);
    const net = NETS[p.network];

    if (e.target.closest('[data-copy]')) {
      try { await navigator.clipboard.writeText(art.querySelector('[data-caption]').value); toast('Texto copiado'); } catch { toast('Não deu para copiar: selecione o texto e copie.', 'error'); }
      return;
    }
    if (e.target.closest('[data-discard]')) {
      if (!(await confirmDialog('Descartar este post?', `O post do ${net.label} sai da lista e não é publicado.`, 'Descartar'))) return;
      const { error } = await sb.from('social_posts').update({ status: 'descartado' }).eq('id', p.id);
      if (error) return toast(errorMessage(error), 'error');
      posts = posts.filter((x) => x !== p);
      drawPosts();
      return;
    }
    if (e.target.closest('[data-regen]')) {
      const btn = e.target.closest('[data-regen]');
      btn.disabled = true; btn.textContent = 'Escrevendo…';
      try {
        const proj = data.projects.find((x) => x.id === p.project_id) || { title: p.projects?.title };
        const tags = (proj.tag_ids || []).map((id) => data.tags.find((t) => t.id === id)?.name).filter(Boolean);
        const texts = await ctx.assistant({ action: 'post', title: proj.title, description: proj.short_description || '', tags, url: `${location.origin}/p/${encodeURIComponent(proj.slug || p.project_id)}/` });
        art.querySelector('[data-caption]').value = texts[p.network] || '';
        meter(art);
        await saveCaption(art);
      } catch (err) { toast(errorMessage(err), 'error'); }
      btn.disabled = false; btn.textContent = 'Gerar texto de novo';
      return;
    }
    const approve = e.target.closest('[data-approve]');
    if (approve) {
      if (!accounts[p.network]) { el.querySelector(`[data-connect="${p.network}"]`)?.focus(); toast(`Conecte o ${net.label} no topo desta página primeiro.`, 'error'); return; }
      try { await saveCaption(art); } catch (err) { toast(errorMessage(err), 'error'); return; }
      if (!(await confirmDialog(`Publicar no ${net.label} agora?`, `O post vai para o seu perfil público com ${Array.isArray(p.images) ? p.images.length : 0} imagem(ns). Depois de publicado, só dá para apagar pelo próprio ${net.label}.`, 'Aprovar e publicar'))) return;
      approve.disabled = true; approve.textContent = 'Publicando…';
      try {
        const { permalink } = await invokeSocial(sb, { action: 'publicar', id: p.id });
        toast(`Publicado no ${net.label}. O link já está no projeto.`);
        p.status = 'publicado'; p.permalink = permalink; p.published_at = new Date().toISOString();
        await ctx.reload?.();
      } catch (err) {
        toast(err.message, 'error');
        p.status = 'erro'; p.error = err.message;
      }
      drawPosts();
    }
  });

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
      st.textContent = 'Posts criados: revise abaixo e aprove.';
      await loadPosts();
    } catch (err) {
      st.textContent = `Não deu para criar: ${errorMessage(err)}`;
    } finally {
      e.target.disabled = false;
    }
  });

  (async () => {
    try {
      await loadAccounts();
      await loadPosts();
    } catch (err) {
      el.querySelector('#soc-pending').innerHTML = `<p class="form-error">Não deu para carregar os posts: ${esc(errorMessage(err))}</p>`;
    }
  })();
}
