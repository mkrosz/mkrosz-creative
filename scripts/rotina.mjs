// =====================================================================
//  Rotina diária (Action "Rotina diária", todo dia às 7h de Brasília):
//   - lembra dos rascunhos esquecidos (a cada 14 dias sem mexer)
//   - lembra dos posts esperando aprovação (com 3 e 7 dias)
//   - apaga estatísticas com mais de 12 meses
//   - segunda-feira: resumo da semana (visitas e projeto mais visto)
//   - renova a chave do Instagram e avisa quando o LinkedIn precisa reconectar
//  Tudo chega no sino do painel.
// =====================================================================
import { supabaseOrigin } from './supabase-env.mjs';
import { notify } from './notify.mjs';

const BASE = supabaseOrigin();
const KEY = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
if (!BASE || !KEY) {
  console.log('Sem SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY: nada a fazer.');
  process.exit(0);
}
const headers = { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' };
const rest = async (path, init = {}) => {
  const res = await fetch(`${BASE}/rest/v1/${path}`, { ...init, headers: { ...headers, ...init.headers } });
  if (!res.ok) throw new Error(`${path.split('?')[0]}: ${res.status} ${await res.text()}`);
  const t = await res.text();
  return t ? JSON.parse(t) : null;
};
const DAY = 86400000;
// "hoje" em Brasília (AAAA-MM-DD)
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' }).format(new Date());
const daysAgo = (iso) => Math.floor((Date.parse(`${today}T12:00:00Z`) - Date.parse(iso)) / DAY);
const shift = (n) => { const d = new Date(`${today}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
const weekday = new Date(`${today}T12:00:00Z`).getUTCDay(); // 1 = segunda
const step = async (name, fn) => {
  try { await fn(); } catch (err) { console.log(`::warning::${name}: ${err.message}`); }
};

await step('Rascunhos esquecidos', async () => {
  const drafts = await rest('projects?published=eq.false&offline=eq.false&select=id,title,updated_at,created_at');
  const stale = drafts.map((p) => ({ ...p, days: daysAgo(p.updated_at || p.created_at) })).filter((p) => p.days >= 14 && p.days % 14 === 0);
  console.log(`${drafts.length} rascunhos; ${stale.length} completam ${stale.map((p) => p.days).join(', ') || '—'} dias hoje.`);
  if (stale.length) {
    await notify({
      level: 'sistema',
      title: stale.length === 1 ? `Rascunho parado há ${stale[0].days} dias: ${stale[0].title}` : `${stale.length} rascunhos parados há semanas`,
      body: `${stale.map((p) => `• ${p.title} (${p.days} dias sem mexer)`).join('\n')}\nPublique, termine ou apague em Projetos → Rascunhos.`,
      link: '#projetos',
      source: 'rotina',
    });
  }
});

await step('Posts esperando aprovação', async () => {
  const posts = await rest('social_posts?status=eq.pendente&select=id,network,created_at,projects(title)');
  const late = posts.filter((p) => [3, 7].includes(daysAgo(p.created_at)));
  if (late.length) {
    await notify({
      level: 'sistema',
      title: `${late.length} post${late.length > 1 ? 's' : ''} esperando a sua aprovação`,
      body: late.map((p) => `• ${p.projects?.title || 'Projeto'} (${p.network === 'linkedin' ? 'LinkedIn' : 'Instagram'}, há ${daysAgo(p.created_at)} dias)`).join('\n'),
      link: '#divulgacao',
      source: 'rotina',
    });
  }
});

await step('Estatísticas com mais de 12 meses', async () => {
  const d = new Date(`${today}T12:00:00Z`);
  d.setUTCFullYear(d.getUTCFullYear() - 1);
  await rest(`stats_daily?day=lt.${d.toISOString().slice(0, 10)}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  await rest(`oauth_states?created_at=lt.${new Date(Date.now() - DAY).toISOString()}`, { method: 'DELETE', headers: { Prefer: 'return=minimal' } });
  console.log('Limpeza feita.');
});

if (weekday === 1) {
  await step('Resumo da semana', async () => {
    const rows = await rest(`stats_daily?day=gte.${shift(-14)}&day=lt.${today}&select=day,kind,ref,count`);
    const week = rows.filter((r) => r.day >= shift(-7));
    const before = rows.filter((r) => r.day < shift(-7));
    const sum = (list, kind) => list.filter((r) => r.kind === kind).reduce((a, r) => a + r.count, 0);
    const v = sum(week, 'visita'), vb = sum(before, 'visita');
    const views = new Map();
    week.filter((r) => r.kind === 'projeto').forEach((r) => views.set(r.ref, (views.get(r.ref) || 0) + r.count));
    const [topId, topN] = [...views].sort((a, b) => b[1] - a[1])[0] || [];
    let topName = '';
    if (topId) topName = (await rest(`projects?id=eq.${topId}&select=title`))[0]?.title || '';
    const diff = vb ? Math.round(((v - vb) / vb) * 100) : null;
    await notify({
      level: 'sistema',
      title: `Resumo da semana: ${v} visita${v === 1 ? '' : 's'}${diff !== null ? ` (${diff >= 0 ? '+' : ''}${diff}%)` : ''}`,
      body: [
        `Projetos abertos: ${sum(week, 'projeto')} · cliques nos links: ${sum(week, 'link')} · compartilhamentos: ${sum(week, 'compartilhar')}.`,
        topName ? `Mais visto: ${topName} (${topN} vez${topN === 1 ? '' : 'es'}).` : '',
      ].filter(Boolean).join('\n'),
      link: '#estatisticas',
      source: 'rotina',
    });
  });
}

await step('Contas das redes', async () => {
  const accounts = await rest('social_accounts?select=network,name,expires_at');
  for (const a of accounts) {
    const left = a.expires_at ? Math.ceil((Date.parse(a.expires_at) - Date.now()) / DAY) : null;
    if (a.network === 'instagram' && left !== null && left <= 20) {
      const res = await fetch(`${BASE}/functions/v1/social`, { method: 'POST', headers, body: JSON.stringify({ action: 'renovar' }) });
      const j = await res.json().catch(() => ({}));
      if (res.ok) console.log('Chave do Instagram renovada.');
      else if ([7, 3, 1].includes(left)) await notify({ level: 'alerta', title: 'Reconecte o Instagram', body: `A conexão vence em ${left} dia${left > 1 ? 's' : ''} e não deu para renovar sozinha (${j.error || res.status}). Vá em Divulgação → Reconectar.`, link: '#divulgacao', source: 'rotina' });
    }
    if (a.network === 'linkedin' && left !== null && [7, 3, 1, 0].includes(left)) {
      await notify({ level: 'alerta', title: left > 0 ? `Reconecte o LinkedIn em ${left} dia${left > 1 ? 's' : ''}` : 'A conexão com o LinkedIn venceu', body: 'O LinkedIn pede para conectar de novo a cada 60 dias. Vá em Divulgação → Reconectar (leva 10 segundos).', link: '#divulgacao', source: 'rotina' });
    }
  }
});
console.log('Rotina concluída.');
