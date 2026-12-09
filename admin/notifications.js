// =====================================================================
//  Notificações do painel: o sino no menu lateral abre um painel ao lado
//  com duas abas.
//    Sistema: o que aconteceu (projeto criado, importado, IA falhou…)
//    Alertas: o que precisa de atenção (link quebrado, backup falhou,
//             site mais lento…), quase sempre vindos das GitHub Actions.
//  Com o Supabase: tabela public.notifications (só o admin lê e escreve;
//  as Actions escrevem com a service_role key). Modo demonstração: fica
//  no localStorage deste navegador.
// =====================================================================
const DEMO_KEY = 'pf-notifications';
const KEEP_DAYS = 60;          // lidas há mais que isso somem sozinhas
const REFRESH_MS = 2 * 60e3;   // confere se chegou algo novo

const LEVELS = {
  sistema: { label: 'Sistema', empty: 'Nada por aqui ainda. Projetos criados, importações e avisos da IA aparecem nesta aba.' },
  alerta: { label: 'Alertas', empty: 'Nenhum alerta. Links quebrados, backups que falharam e quedas de desempenho do site aparecem aqui.' },
};

const ICONS = {
  sistema: '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.6v.2"/></svg>',
  alerta: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3 2.5 20h19z"/><path d="M12 10v4M12 17v.2"/></svg>',
};

const esc = (s = '') => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const safeLink = (url) => (typeof url === 'string' && (/^https:\/\//i.test(url) || url.startsWith('#')) ? url : '');

function ago(iso) {
  const s = (Date.now() - Date.parse(iso)) / 1000;
  if (s < 60) return 'agora';
  if (s < 3600) return `há ${Math.floor(s / 60)} min`;
  if (s < 86400) return `há ${Math.floor(s / 3600)} h`;
  if (s < 172800) return 'ontem';
  return new Date(iso).toLocaleString('pt-BR', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function setupNotifications({ client, demo }) {
  let items = [];
  let tab = 'sistema';
  let timer = null;
  let started = false;
  const fresh = new Set(); // não lidas quando o painel abriu (continuam marcadas até fechar)

  const root = document.getElementById('notif');
  const list = document.getElementById('notif-list');
  const bell = document.getElementById('notif-open');
  const count = document.getElementById('notif-count');

  // ---------------- dados ----------------
  const demoRead = () => { try { return JSON.parse(localStorage.getItem(DEMO_KEY)) || []; } catch { return []; } };
  const demoWrite = () => { try { localStorage.setItem(DEMO_KEY, JSON.stringify(items.slice(0, 200))); } catch { /* sem espaço */ } };

  async function load() {
    if (demo) { items = demoRead(); return; }
    const sb = client();
    if (!sb) return;
    const { data, error } = await sb.from('notifications').select('*').order('created_at', { ascending: false }).limit(200);
    if (error) throw error;
    items = data;
  }

  async function prune() {
    const limit = new Date(Date.now() - KEEP_DAYS * 864e5).toISOString();
    if (demo) { items = items.filter((n) => !n.read_at || n.read_at > limit); demoWrite(); return; }
    await client()?.from('notifications').delete().lt('created_at', limit).not('read_at', 'is', null);
  }

  async function markRead(ids) {
    if (!ids.length) return;
    const now = new Date().toISOString();
    items.forEach((n) => { if (ids.includes(n.id)) n.read_at = now; });
    if (demo) demoWrite();
    else await client()?.from('notifications').update({ read_at: now }).in('id', ids);
    paintCount();
  }

  async function clearTab(level) {
    const ids = items.filter((n) => n.level === level).map((n) => n.id);
    items = items.filter((n) => n.level !== level);
    if (demo) demoWrite();
    else if (ids.length) await client()?.from('notifications').delete().in('id', ids);
    paint();
  }

  // Registra uma notificação. Nunca lança erro: avisar não pode quebrar o painel.
  async function notify(level, title, body = '', link = '') {
    const row = { level: level === 'alerta' ? 'alerta' : 'sistema', title: String(title).slice(0, 200), body: body ? String(body).slice(0, 4000) : null, link: link || null, source: 'painel' };
    try {
      if (demo) {
        items.unshift({ ...row, id: crypto.randomUUID?.() || String(Date.now()), created_at: new Date().toISOString(), read_at: null });
        demoWrite();
      } else {
        const { data, error } = await client().from('notifications').insert(row).select().single();
        if (error) throw error;
        items.unshift(data);
      }
      if (!root.hidden && row.level === tab) fresh.add(items[0].id);
      paint();
    } catch (err) {
      console.warn('Notificação não registrada:', err);
    }
  }

  // ---------------- tela ----------------
  const unread = (level) => items.filter((n) => n.level === level && !n.read_at).length;

  function paintCount() {
    const alerts = unread('alerta');
    const total = alerts + unread('sistema');
    count.hidden = !total;
    count.textContent = total > 99 ? '99+' : String(total);
    count.classList.toggle('is-alert', alerts > 0);
    bell.setAttribute('aria-label', total ? `Notificações: ${total} não lida${total > 1 ? 's' : ''}${alerts ? `, ${alerts} alerta${alerts > 1 ? 's' : ''}` : ''}` : 'Notificações');
    root.querySelectorAll('[data-count]').forEach((b) => {
      const n = unread(b.dataset.count);
      b.textContent = n ? String(n) : '';
    });
  }

  function paint() {
    paintCount();
    root.querySelectorAll('[data-notif-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.notifTab === tab)));
    const rows = items.filter((n) => n.level === tab);
    list.innerHTML = rows.length ? rows.map((n) => {
      const link = safeLink(n.link);
      const isNew = !n.read_at || fresh.has(n.id);
      return `<article class="notif-item notif-item--${n.level}${isNew ? ' is-new' : ''}">
        <span class="notif-item__icon">${ICONS[n.level]}</span>
        <div class="notif-item__text">
          <strong>${esc(n.title)}</strong>
          ${n.body ? `<p>${esc(n.body)}</p>` : ''}
          <span class="notif-item__meta">${isNew ? '<b>Nova</b> · ' : ''}${esc(ago(n.created_at))}${n.source && n.source !== 'painel' ? ` · ${esc(n.source)}` : ''}${link ? ` · <a href="${esc(link)}" ${link.startsWith('#') ? '' : 'target="_blank" rel="noopener"'}>Abrir</a>` : ''}</span>
        </div>
      </article>`;
    }).join('') : `<p class="muted notif__empty">${LEVELS[tab].empty}</p>`;
    root.querySelector('[data-notif-clear]').disabled = !rows.length;
    root.querySelector('[data-notif-read]').disabled = !rows.some((n) => !n.read_at);
  }

  function showTab(level) {
    tab = level;
    const ids = items.filter((n) => n.level === level && !n.read_at).map((n) => n.id);
    ids.forEach((id) => fresh.add(id));
    paint();
    markRead(ids); // abriu a aba = viu: o número some do sino, a marca "Nova" fica até fechar
  }

  async function open() {
    root.hidden = false;
    document.body.classList.add('notif-open');
    fresh.clear();
    await refresh().catch(() => {});
    showTab(unread('alerta') ? 'alerta' : unread('sistema') ? 'sistema' : tab);
    root.querySelector('.notif__panel').focus();
  }

  function close() {
    root.hidden = true;
    document.body.classList.remove('notif-open');
    fresh.clear();
    bell.focus();
  }

  async function refresh() {
    await load();
    paint();
  }

  bell.addEventListener('click', () => (root.hidden ? open() : close()));
  root.addEventListener('click', (e) => {
    if (e.target.closest('[data-notif-close]')) close();
    const t = e.target.closest('[data-notif-tab]');
    if (t) showTab(t.dataset.notifTab);
    if (e.target.closest('[data-notif-read]')) markRead(items.filter((n) => n.level === tab && !n.read_at).map((n) => n.id)).then(paint);
    if (e.target.closest('[data-notif-clear]')) clearTab(tab);
    if (e.target.closest('a[href^="#"]')) close();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !root.hidden) close(); });

  // Começa depois do login: carrega, limpa as antigas e confere de tempos em tempos
  async function start() {
    if (started) return;
    started = true;
    try { await load(); await prune(); } catch (err) { console.warn('Notificações indisponíveis:', err); }
    paint();
    const tick = () => { if (document.visibilityState === 'visible') refresh().catch(() => {}); };
    timer = setInterval(tick, REFRESH_MS);
    document.addEventListener('visibilitychange', tick);
  }

  function stop() {
    clearInterval(timer);
    started = false;
    items = [];
    paintCount();
  }

  return { notify, start, stop, refresh };
}
