// =====================================================================
//  Estatísticas do site (seção do painel). Só contadores por dia, sem
//  cookies: visitas, de onde vieram, projetos abertos, cliques nos links,
//  compartilhamentos e certificados vistos. Guardadas por 12 meses (o mais
//  antigo é apagado sozinho); "Apagar estatísticas" zera tudo na hora.
// =====================================================================
const PERIODS = [['7', '7 dias'], ['30', '30 dias'], ['90', '3 meses'], ['365', '12 meses']];
const ORIGIN_LABEL = { direto: 'Direto / link salvo', google: 'Google', bing: 'Bing', linkedin: 'LinkedIn', instagram: 'Instagram', facebook: 'Facebook', whatsapp: 'WhatsApp', x: 'X (Twitter)', github: 'GitHub', behance: 'Behance', dribbble: 'Dribbble', duckduckgo: 'DuckDuckGo', yahoo: 'Yahoo' };
const NO_TRACK = 'pf-no-track';

const fmt = (n) => Number(n || 0).toLocaleString('pt-BR');
const isoDay = (d) => d.toISOString().slice(0, 10);
const brDay = (iso, opts = { day: 'numeric', month: 'short' }) => new Date(`${iso}T12:00:00`).toLocaleDateString('pt-BR', opts);

// dados de exemplo para o modo demonstração (nada é gravado)
function demoRows(projects) {
  const rows = [];
  const today = new Date();
  let seed = 7;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  for (let i = 0; i < 365; i++) {
    const d = new Date(today); d.setDate(d.getDate() - i);
    const day = isoDay(d);
    const v = Math.round(6 + rnd() * 14 + (d.getDay() % 6 === 0 ? -4 : 3) + (i < 30 ? 6 : 0));
    rows.push({ day, kind: 'visita', ref: '', count: v });
    ['google', 'direto', 'linkedin', 'instagram'].forEach((o, k) => rows.push({ day, kind: 'origem', ref: o, count: Math.round(v * [0.4, 0.3, 0.2, 0.1][k]) }));
    projects.slice(0, 6).forEach((p, k) => {
      rows.push({ day, kind: 'projeto', ref: p.id, count: Math.round(rnd() * (8 - k)) });
      rows.push({ day, kind: 'link', ref: p.id, count: Math.round(rnd() * (3 - k / 2)) });
    });
  }
  return rows;
}

export function renderStats(content, { sb, demo, data, toast, confirmDialog, errorMessage }) {
  const state = { period: localStorage.getItem('pf-stats-period') || '30', rows: null };
  const noTrack = () => { try { return localStorage.getItem(NO_TRACK) === '1'; } catch { return false; } };

  content.innerHTML = `
    <div class="stats">
      <div class="stats__bar">
        <div class="seg" role="group" aria-label="Período">${PERIODS.map(([v, l]) => `<button type="button" data-period="${v}" aria-pressed="${state.period === v}">${l}</button>`).join('')}</div>
        <span class="muted small" id="stats-note"></span>
      </div>
      <div id="stats-body"><p class="muted">Carregando…</p></div>
      <div class="card-box stats__foot">
        <h3>Privacidade e armazenamento</h3>
        <p class="muted small">Sem cookies e sem dados pessoais: o site guarda só quantas vezes algo aconteceu em cada dia. Robôs e o site aberto no seu computador (localhost) não contam. Os números ficam guardados por <strong>12 meses</strong>; o que passa disso é apagado sozinho, todo dia.</p>
        <label class="switch"><input type="checkbox" id="stats-self" ${noTrack() ? 'checked' : ''}> Não contar as minhas visitas neste navegador</label>
        <div><button class="btn btn--danger btn--sm" type="button" id="stats-clear">Apagar estatísticas agora</button></div>
      </div>
    </div>`;

  const body = content.querySelector('#stats-body');

  async function load() {
    if (demo) return demoRows(data.projects);
    const since = new Date(); since.setDate(since.getDate() - 365);
    const out = [];
    // a API devolve no máximo 1000 linhas por vez
    for (let from = 0; ; from += 1000) {
      const { data: rows, error } = await sb.from('stats_daily').select('day,kind,ref,count').gte('day', isoDay(since)).order('day').range(from, from + 999);
      if (error) throw error;
      out.push(...rows);
      if (rows.length < 1000) return out;
    }
  }

  function draw() {
    const days = Number(state.period);
    const end = new Date();
    const start = new Date(end); start.setDate(start.getDate() - (days - 1));
    const startIso = isoDay(start);
    const prevStart = new Date(start); prevStart.setDate(prevStart.getDate() - days);
    const prevIso = isoDay(prevStart);
    const rows = state.rows.filter((r) => r.day >= prevIso);
    const cur = rows.filter((r) => r.day >= startIso);
    const prev = rows.filter((r) => r.day < startIso);
    const sum = (list, kind) => list.filter((r) => r.kind === kind).reduce((a, r) => a + r.count, 0);
    const delta = (kind) => {
      const a = sum(cur, kind), b = sum(prev, kind);
      if (!b) return '';
      const pct = Math.round(((a - b) / b) * 100);
      return `<span class="stat__delta ${pct >= 0 ? 'is-up' : 'is-down'}">${pct >= 0 ? '▲' : '▼'} ${Math.abs(pct)}% <span class="muted">vs. período anterior</span></span>`;
    };
    const tile = (kind, label) => `<div class="stat"><span class="stat__label">${label}</span><strong class="stat__num">${fmt(sum(cur, kind))}</strong>${delta(kind)}</div>`;

    // visitas por dia (ou por semana no período de 12 meses)
    const weekly = days > 90;
    const buckets = [];
    const step = weekly ? 7 : 1;
    for (let d = new Date(start); d <= end; d.setDate(d.getDate() + step)) {
      const from = isoDay(d);
      const toD = new Date(d); toD.setDate(toD.getDate() + step - 1);
      const to = isoDay(toD);
      buckets.push({ from, to, n: cur.filter((r) => r.kind === 'visita' && r.day >= from && r.day <= to).reduce((a, r) => a + r.count, 0) });
    }
    // topo do eixo sempre par (2, 4, 6...): a linha do meio fica num número inteiro
    // e exato (antes, com 1 visita no máximo, o eixo mostrava "1, 1, 0")
    const peak = Math.max(1, ...buckets.map((b) => b.n));
    const max = peak + (peak % 2);
    const W = 720, H = 180, gap = 2;
    const bw = (W - gap * (buckets.length - 1)) / buckets.length;
    const ticks = [max, max / 2];
    const bars = buckets.map((b, i) => {
      const h = Math.max(b.n ? 3 : 0, (b.n / max) * (H - 8));
      const x = i * (bw + gap);
      const label = weekly ? `Semana de ${brDay(b.from)} a ${brDay(b.to)}` : brDay(b.from, { weekday: 'short', day: 'numeric', month: 'short' });
      // área de toque maior que a barra (a coluna inteira)
      return `<g class="vbar" data-label="${label}: ${fmt(b.n)} visita${b.n === 1 ? '' : 's'}">
        <rect class="vbar__hit" x="${x}" y="0" width="${bw + gap}" height="${H}"></rect>
        <path class="vbar__mark" d="${bar(x, H, bw, h)}"></path></g>`;
    }).join('');
    const firstLabel = brDay(buckets[0].from), lastLabel = weekly ? brDay(buckets.at(-1).from) : 'hoje';

    // ranking: projetos (vistos, cliques, compartilhados) e origens
    const byRef = (kind) => {
      const m = new Map();
      cur.filter((r) => r.kind === kind).forEach((r) => m.set(r.ref, (m.get(r.ref) || 0) + r.count));
      return m;
    };
    const views = byRef('projeto'), clicks = byRef('link'), shares = byRef('compartilhar');
    const projName = (id) => data.projects.find((p) => p.id === id)?.title || 'Projeto removido';
    const top = [...views].sort((a, b) => b[1] - a[1]).slice(0, 10);
    const topMax = Math.max(1, ...top.map(([, n]) => n));
    const origins = [...byRef('origem')].sort((a, b) => b[1] - a[1]).slice(0, 8);
    const oMax = Math.max(1, ...origins.map(([, n]) => n));
    const certs = byRef('certificado');
    const certTop = [...certs].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const eduName = (id) => data.education.find((e) => e.id === id)?.title || 'Item removido';

    body.innerHTML = `
      <div class="stats__tiles">
        ${tile('visita', 'Visitas')}
        ${tile('projeto', 'Projetos abertos')}
        ${tile('link', 'Cliques nos links')}
        ${tile('compartilhar', 'Compartilhamentos')}
      </div>
      <div class="card-box">
        <h3>Visitas por ${weekly ? 'semana' : 'dia'}</h3>
        <div class="vchart">
          <div class="vchart__axis" aria-hidden="true">${ticks.map((t) => `<span>${fmt(t)}</span>`).join('')}<span>0</span></div>
          <div class="vchart__plot">
            <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Visitas por ${weekly ? 'semana' : 'dia'}: ${fmt(sum(cur, 'visita'))} no total">
              <line class="vchart__grid" x1="0" x2="${W}" y1="${H - (H - 8)}" y2="${H - (H - 8)}"></line>
              <line class="vchart__grid" x1="0" x2="${W}" y1="${H - (H - 8) / 2}" y2="${H - (H - 8) / 2}"></line>
              ${bars}
              <line class="vchart__base" x1="0" x2="${W}" y1="${H}" y2="${H}"></line>
            </svg>
            <div class="vchart__x"><span>${firstLabel}</span><span>${lastLabel}</span></div>
            <div class="vchart__tip" hidden></div>
          </div>
        </div>
      </div>
      <div class="stats__cols">
        <div class="card-box">
          <h3>Projetos mais vistos</h3>
          ${top.length ? `<table class="hbars"><thead><tr><th>Projeto</th><th class="num">Vistas</th><th class="num">Cliques</th><th class="num">Compart.</th></tr></thead><tbody>${top.map(([id, n]) => `
            <tr><td><span class="hbars__name">${esc(projName(id))}</span><span class="hbars__track"><span class="hbars__fill" style="width:${(n / topMax) * 100}%"></span></span></td>
            <td class="num">${fmt(n)}</td><td class="num">${fmt(clicks.get(id))}</td><td class="num">${fmt(shares.get(id))}</td></tr>`).join('')}</tbody></table>`
            : '<p class="muted small">Nenhum projeto aberto neste período.</p>'}
        </div>
        <div class="card-box">
          <h3>De onde vieram</h3>
          ${origins.length ? `<table class="hbars"><tbody>${origins.map(([o, n]) => `
            <tr><td><span class="hbars__name">${esc(ORIGIN_LABEL[o] || o)}</span><span class="hbars__track"><span class="hbars__fill" style="width:${(n / oMax) * 100}%"></span></span></td><td class="num">${fmt(n)}</td></tr>`).join('')}</tbody></table>`
            : '<p class="muted small">Sem visitas neste período.</p>'}
          ${certTop.length ? `<h3 class="stats__sub">Certificados mais vistos</h3><table class="hbars"><tbody>${certTop.map(([id, n]) => `<tr><td><span class="hbars__name">${esc(eduName(id))}</span></td><td class="num">${fmt(n)}</td></tr>`).join('')}</tbody></table>` : ''}
        </div>
      </div>`;

    // dica ao passar o mouse (ou tocar) em cada barra
    const plot = body.querySelector('.vchart__plot');
    const tip = plot.querySelector('.vchart__tip');
    plot.addEventListener('pointermove', (e) => {
      const g = e.target.closest('.vbar');
      plot.querySelectorAll('.vbar.is-hover').forEach((x) => x !== g && x.classList.remove('is-hover'));
      if (!g) { tip.hidden = true; return; }
      g.classList.add('is-hover');
      tip.textContent = g.dataset.label;
      tip.hidden = false;
      const r = plot.getBoundingClientRect();
      const x = Math.min(Math.max(e.clientX - r.left, 70), r.width - 70);
      tip.style.left = `${x}px`;
    });
    plot.addEventListener('pointerleave', () => { tip.hidden = true; plot.querySelectorAll('.vbar.is-hover').forEach((x) => x.classList.remove('is-hover')); });
    const total = state.rows.filter((r) => r.kind === 'visita').reduce((a, r) => a + r.count, 0);
    const oldest = state.rows[0]?.day;
    content.querySelector('#stats-note').textContent = demo
      ? 'Modo demonstração: números de exemplo.'
      : oldest ? `${fmt(total)} visitas desde ${brDay(oldest, { day: 'numeric', month: 'long', year: 'numeric' })}.` : 'Ainda sem visitas registradas.';
  }

  async function refresh() {
    try {
      state.rows = await load();
      draw();
    } catch (err) {
      body.innerHTML = `<p class="form-error">Não deu para carregar as estatísticas: ${esc(errorMessage(err))}</p>`;
    }
  }

  content.querySelector('.seg').addEventListener('click', (e) => {
    const b = e.target.closest('[data-period]');
    if (!b || !state.rows) return;
    state.period = b.dataset.period;
    localStorage.setItem('pf-stats-period', state.period);
    content.querySelectorAll('[data-period]').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    draw();
  });
  content.querySelector('#stats-self').addEventListener('change', (e) => {
    try { e.target.checked ? localStorage.setItem(NO_TRACK, '1') : localStorage.removeItem(NO_TRACK); } catch { /* */ }
    toast(e.target.checked ? 'Suas visitas neste navegador não contam mais' : 'Suas visitas neste navegador voltam a contar');
  });
  content.querySelector('#stats-clear').addEventListener('click', async () => {
    if (!(await confirmDialog('Apagar todas as estatísticas?', 'Visitas, origens, projetos vistos e cliques de todos os períodos são apagados e a contagem recomeça do zero. Não dá para desfazer.', 'Apagar estatísticas'))) return;
    try {
      if (!demo) {
        const { error } = await sb.from('stats_daily').delete().gte('day', '1900-01-01');
        if (error) throw error;
      }
      state.rows = [];
      draw();
      toast('Estatísticas apagadas. A contagem recomeça agora.');
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  });
  refresh();
}

// barra com 4px de cantos arredondados só em cima (presa na base)
function bar(x, base, w, h) {
  if (h <= 0) return '';
  const r = Math.min(4, w / 2, h);
  const y = base - h;
  return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z`;
}
function esc(v = '') {
  return String(v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
