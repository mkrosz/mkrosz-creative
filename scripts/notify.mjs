// =====================================================================
//  Manda uma notificação para o painel (sino no canto do admin).
//  Usado pelas GitHub Actions:
//    node scripts/notify.mjs alerta "Backup falhou" "texto" "https://link"
//    node scripts/notify.mjs sistema "Versão v1.8.0 publicada" "texto"
//  Precisa de SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY. Sem eles, só avisa no
//  log e sai sem erro (a notificação nunca derruba uma Action).
// =====================================================================
import { supabaseOrigin } from './supabase-env.mjs';

export async function notify({ level = 'sistema', title, body = '', link = '', source = 'github' }) {
  const base = supabaseOrigin();
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!base || !key) {
    console.log(`(sem SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY: notificação não enviada) ${title}`);
    return false;
  }
  const res = await fetch(`${base}/rest/v1/notifications`, {
    method: 'POST',
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'return=minimal' },
    body: JSON.stringify({ level, title: String(title).slice(0, 200), body: String(body || '').slice(0, 4000) || null, link: link || null, source }),
  }).catch((err) => ({ ok: false, status: 0, text: async () => err.message }));
  if (!res.ok) {
    console.log(`::warning::Notificação não enviada (${res.status}): ${await res.text()}`);
    return false;
  }
  console.log(`Notificação enviada: [${level}] ${title}`);
  return true;
}

// Linha de comando
if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('notify.mjs')) {
  const [level, title, body, link] = process.argv.slice(2);
  if (!title) {
    console.error('Uso: node scripts/notify.mjs <sistema|alerta> "título" ["texto"] ["link"]');
    process.exit(1);
  }
  await notify({ level, title, body, link, source: process.env.NOTIFY_SOURCE || 'github' });
}
