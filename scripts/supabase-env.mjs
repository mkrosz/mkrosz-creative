// O segredo SUPABASE_URL às vezes é salvo com um caminho a mais
// (https://xxxx.supabase.co/rest/v1/). Aqui fica só o começo: https://xxxx.supabase.co
export function supabaseOrigin(raw = process.env.SUPABASE_URL || '') {
  const text = raw.trim();
  if (!text) return '';
  try { return new URL(text).origin; } catch { return text.replace(/\/+$/, ''); }
}
