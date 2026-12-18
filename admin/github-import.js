// =====================================================================
//  Projetos a partir do GitHub (só repositórios públicos).
//  Carregado só quando "Importar do GitHub" ou "Atualizar do GitHub" é usado.
//
//  Pasta docs/imagens-portfolio do repositório:
//    - CAPA.jpg/png/webp…   → capa do projeto (4:3)
//    - CAPA-1x1, CAPA-16x9, CAPA-2x1 → a capa nos outros formatos (opcionais):
//      o mosaico do site usa a que combina com o formato de cada card
//    - 1.png, 2.mp4, 3.jpg… → galeria, na ordem dos números (10 vem depois do 9).
//      Texto depois do número vira a legenda: "2-tela-inicial.png" → "Tela inicial".
//  Imagens viram WebP; vídeos são comprimidos (1080p) e ganham uma capa.
//  Cada arquivo vai para o storage com "gh-<sha>" no nome: é assim que o
//  "Atualizar do GitHub" sabe o que já veio e o que mudou no repositório.
// =====================================================================
import { normalizeText, escapeHtml as esc, formatDate } from '../shared/api.js';
import { guessPlatform } from '../shared/platforms.js';

const API = 'https://api.github.com';
const FOLDER = 'docs/imagens-portfolio';
const MAX_MB = 50; // mesmo limite do bucket
const PAGE = 10;   // repositórios por vez na lista
const TYPES = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
};
export const SORTS = [
  ['updated-desc', 'Mais recentes'],
  ['updated-asc', 'Mais antigos'],
  ['name-asc', 'A → Z'],
  ['name-desc', 'Z → A'],
  ['created-desc', 'Publicação: mais recentes'],
  ['created-asc', 'Publicação: mais antigos'],
];

const friendly = (msg) => Object.assign(new Error(msg), { friendly: true });
const aborted = () => new DOMException('cancelado', 'AbortError');
const shortDate = (v) => formatDate(v, { day: 'numeric', month: 'short', year: 'numeric' });
let rateLeft = null; // consultas restantes no GitHub (cabeçalho da última resposta)

// ---------------------------------------------------------------------
//  Regras puras (testáveis sem rede)
// ---------------------------------------------------------------------
// "https://github.com/user/repo", "github.com/user/repo/tree/main/x", "user/repo", "…/repo.git"
export function parseRepo(text = '') {
  const t = text.trim().replace(/^git@github\.com:/i, '').replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '');
  const m = t.match(/^([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/);
  return m ? { owner: m[1], repo: m[2] } : null;
}
const repoKey = (url = '') => {
  if (!/github\.com\//i.test(url)) return '';
  const r = parseRepo(url);
  return r ? `${r.owner}/${r.repo}`.toLowerCase() : '';
};

// usuário do GitHub num link de rede social (github.com/usuario)
export function githubUser(url = '') {
  const m = url.match(/github\.com\/([\w-]+)\/?(?:[?#].*)?$/i);
  return m && !['orgs', 'settings', 'topics'].includes(m[1].toLowerCase()) ? m[1] : '';
}

// "2-tela-inicial.png" → "Tela inicial"
export function captionFromName(name = '') {
  const m = name.replace(/\.[^.]+$/, '').match(/^\d+\s*[-_.\s]+\s*(.+)$/);
  const text = m?.[1].replace(/[-_]+/g, ' ').replace(/\s+/g, ' ').trim();
  return text ? text[0].toUpperCase() + text.slice(1) : '';
}

// "meu-app_legal" → "Meu App Legal"
export const prettyName = (name) => name.replace(/[-_.]+/g, ' ').trim().replace(/\b\p{L}/gu, (c) => c.toUpperCase());

// Formatos extras da capa: "CAPA-16x9.png", "capa_2x1.jpg", "Capa 1x1.webp"…
// (21x9 é o formato antigo do 2:1: ainda é aceito, para repositórios antigos)
export const COVER_KEYS = ['1x1', '16x9', '2x1', '21x9'];
const coverKeyOf = (base) => {
  const m = base.match(/^capa[\s._-]*(\d+)\s*[x×._-]\s*(\d+)$/i);
  return m ? `${m[1]}x${m[2]}` : null;
};

// Separa os arquivos da pasta: capa (e seus outros formatos), galeria em ordem
// e o que foi ignorado (com o motivo)
export function classifyFiles(files) {
  let cover = null;
  const covers = {};
  const media = [];
  const skipped = [];
  for (const f of files) {
    if (f.type !== 'file') { skipped.push(`${f.name} (pasta)`); continue; }
    const m = f.name.match(/^(.+)\.([a-z0-9]+)$/i);
    const mime = TYPES[m?.[2].toLowerCase()];
    if (!mime) { skipped.push(`${f.name} (formato não aceito)`); continue; }
    if (f.size > MAX_MB * 1024 * 1024) { skipped.push(`${f.name} (passa de ${MAX_MB} MB)`); continue; }
    const base = m[1].trim();
    if (/^capa$/i.test(base)) {
      if (mime.startsWith('video')) skipped.push(`${f.name} (a capa precisa ser uma imagem)`);
      else if (cover) skipped.push(`${f.name} (já existe outra CAPA)`);
      else cover = { ...f, mime };
      continue;
    }
    const key = coverKeyOf(base);
    if (key) {
      if (!COVER_KEYS.includes(key)) skipped.push(`${f.name} (formatos de capa aceitos: 1x1, 16x9 e 2x1)`);
      else if (mime.startsWith('video')) skipped.push(`${f.name} (a capa precisa ser uma imagem)`);
      else if (covers[key]) skipped.push(`${f.name} (já existe outra CAPA-${key})`);
      else covers[key] = { ...f, mime };
      continue;
    }
    const num = base.match(/^(\d+)(?:$|[\s._-])/);
    if (!num) { skipped.push(`${f.name} (o nome não é CAPA nem um número)`); continue; }
    media.push({ ...f, mime, n: Number(num[1]) });
  }
  media.sort((a, b) => a.n - b.n || a.name.localeCompare(b.name));
  return { cover, covers, media, skipped };
}

// Ordena repositórios. Nos dois sentidos alfabéticos, nomes que começam com
// número ou símbolo vêm sempre primeiro (entre eles, em ordem crescente).
export function sortRepos(list, order = 'updated-desc') {
  const [key, dir] = order.split('-');
  const sign = dir === 'asc' ? 1 : -1;
  const letter = (r) => /^\p{L}/u.test(normalizeText(r.name));
  const byName = (a, b) => a.name.localeCompare(b.name, 'pt-BR', { numeric: true, sensitivity: 'base' });
  return [...list].sort((a, b) => {
    if (key === 'name') {
      const la = letter(a), lb = letter(b);
      if (la !== lb) return la ? 1 : -1;
      return la ? sign * byName(a, b) : byName(a, b);
    }
    const field = key === 'created' ? 'created_at' : 'pushed_at';
    return sign * (Date.parse(a[field]) - Date.parse(b[field])) || byName(a, b);
  });
}

// marca no nome do arquivo no storage: gh-<12 primeiros do sha do arquivo no Git>
const shaOf = (f) => f.sha.slice(0, 12);
const tagOf = (url = '') => url.match(/\/gh-([0-9a-f]{12})-/)?.[1] || '';

// ---------------------------------------------------------------------
//  GitHub
// ---------------------------------------------------------------------
async function gh(path, signal) {
  const res = await fetch(`${API}${path}`, { signal, headers: { Accept: 'application/vnd.github+json' } });
  const left = res.headers.get('x-ratelimit-remaining');
  if (left !== null) rateLeft = Number(left);
  if (res.ok) return res.json();
  if (res.status === 404) return null;
  if ((res.status === 403 || res.status === 429) && left === '0') {
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
    const min = reset ? Math.max(1, Math.ceil((reset - Date.now()) / 60000)) : 60;
    throw friendly(`O GitHub limita as consultas sem login (60 por hora). Tente de novo em ${min} min.`);
  }
  throw friendly(`O GitHub respondeu com erro ${res.status}. Tente de novo daqui a pouco.`);
}

// Arquivos da pasta. Tenta o caminho exato (1 consulta) e, se não achar,
// procura sem diferenciar maiúsculas (Docs/Imagens-Portfolio também vale).
async function folderFiles(fullName, signal) {
  const exact = await gh(`/repos/${fullName}/contents/${FOLDER}`, signal);
  if (Array.isArray(exact)) return exact;
  let path = '';
  for (const part of FOLDER.split('/')) {
    const list = await gh(`/repos/${fullName}/contents/${encodeURI(path)}`, signal);
    const dir = Array.isArray(list) && list.find((x) => x.type === 'dir' && x.name.toLowerCase() === part);
    if (!dir) return null;
    path = dir.path;
  }
  const files = await gh(`/repos/${fullName}/contents/${encodeURI(path)}`, signal);
  return Array.isArray(files) ? files : null;
}

async function download(f, signal) {
  const res = await fetch(f.download_url, { signal });
  if (!res.ok) throw friendly(`${f.name}: não foi possível baixar (erro ${res.status}).`);
  const blob = await res.blob();
  // arquivo guardado no Git LFS: o link normal traz só um "ponteiro" de texto
  if (blob.size < 1024 && (await blob.text()).startsWith('version https://git-lfs')) {
    throw friendly(`${f.name}: está no Git LFS e não pode ser importado por aqui.`);
  }
  return new File([blob], f.name, { type: f.mime });
}

// Baixa um arquivo da pasta e envia para o storage. Vídeo: comprime e gera a capa.
async function bring(f, deps, { say, signal }) {
  const file = await download(f, signal);
  const tag = `gh-${shaOf(f)}`;
  if (!f.mime.startsWith('video')) {
    return { type: 'image', url: await deps.upload(file, { tag }), caption: captionFromName(f.name) };
  }
  const tools = await import('./media-tools.js');
  const poster = await tools.posterFrom(file);
  const out = await tools.compressVideo(file, {
    size: 1080, signal,
    onProgress: (p) => say(`comprimindo ${f.name}… ${Math.round(p * 100)}%`, p * 0.8),
  });
  if (signal.aborted) throw aborted();
  say(`enviando ${f.name}…`, 0.85);
  const item = { type: 'video', url: await deps.upload(out.file, { tag }), caption: captionFromName(f.name) };
  if (poster) item.poster = await deps.upload(poster, { tag: 'capa' }).catch(() => '');
  return item;
}

// ---------------------------------------------------------------------
//  Importar um repositório → projeto pronto para revisar
// ---------------------------------------------------------------------
// deps: { tags, upload(file, { tag }) → url }
// Devolve { project, suggest (nomes de tags que ainda não existem), notes, uploaded }
export async function importRepo(fullName, deps, { say = () => {}, signal }) {
  say('Lendo o repositório…', 0.02);
  const repo = await gh(`/repos/${fullName}`, signal);
  if (!repo) throw friendly('Repositório não encontrado. Confira o link e se ele é público.');
  say('Procurando a pasta docs/imagens-portfolio…', 0.06);
  const [files, langs] = await Promise.all([
    folderFiles(repo.full_name, signal),
    gh(`/repos/${repo.full_name}/languages`, signal).catch(() => null),
  ]);
  const { cover, covers, media, skipped } = classifyFiles(files || []);
  const notes = [];
  if (!files) notes.push('O repositório não tem a pasta docs/imagens-portfolio: vieram só as informações.');
  else if (!cover && !media.length) notes.push('A pasta docs/imagens-portfolio não tem CAPA nem arquivos numerados.');

  const queue = [...(cover ? [cover] : []), ...Object.values(covers), ...media];
  const done = new Map();
  for (const [k, f] of queue.entries()) {
    const step = `Arquivo ${k + 1} de ${queue.length}`;
    const at = (part = 0) => 0.1 + 0.88 * ((k + Math.min(part, 1)) / queue.length);
    say(`${step}: ${f.name}`, at());
    try {
      done.set(f, await bring(f, deps, { say: (m, part) => say(`${step}: ${m}`, at(part)), signal }));
    } catch (err) {
      if (signal.aborted) throw aborted();
      skipped.push(err?.friendly ? err.message : `${f.name} (${err?.message || 'erro ao enviar'})`);
    }
  }
  if (skipped.length) notes.push(`Ficaram de fora: ${skipped.join('; ')}.`);

  const links = [{ platform: 'github', url: repo.html_url, label: '' }];
  const homepage = repo.homepage?.trim();
  if (homepage && !/github\.com\//i.test(homepage)) {
    const home = /^https?:\/\//i.test(homepage) ? homepage : `https://${homepage}`;
    links.push({ platform: guessPlatform(home), url: home, label: '' });
  }

  // tags: tópicos e linguagens do repositório. As que já existem entram marcadas;
  // as outras viram sugestões (um clique cria a tag).
  const norm = (v = '') => normalizeText(v).replace(/[\s_]+/g, '-');
  const tag_ids = [];
  const suggest = [];
  for (const name of [...(repo.topics || []), ...Object.keys(langs || {})]) {
    const hit = deps.tags.find((t) => norm(t.name) === norm(name) || norm(t.slug) === norm(name));
    if (hit) { if (!tag_ids.includes(hit.id)) tag_ids.push(hit.id); } else if (!suggest.some((s) => norm(s) === norm(name))) suggest.push(name);
  }

  return {
    notes,
    suggest,
    uploaded: done.size,
    project: {
      title: prettyName(repo.name),
      short_description: repo.description || '',
      project_date: (repo.created_at || '').slice(0, 10),
      cover_url: done.get(cover)?.url || '',
      cover_variants: Object.fromEntries(Object.entries(covers).filter(([, f]) => done.has(f)).map(([k, f]) => [k, done.get(f).url])),
      published: false,
      tag_ids,
      media: media.filter((f) => done.has(f)).map((f) => done.get(f)),
      links,
    },
  };
}

// ---------------------------------------------------------------------
//  Atualizar um projeto que veio do GitHub
// ---------------------------------------------------------------------
// state: { links, media, cover_url, cover_variants } atuais (no editor). Mantém o que não mudou
// (inclusive legendas editadas), traz o que é novo ou foi trocado no repositório,
// tira o que saiu de lá e deixa no fim as mídias enviadas à mão.
// deps: { upload, confirm(title, text, ok) }
// Devolve { unchanged } | { media, cover_url, cover_variants, summary, skipped } | null (desistiu).
export async function syncFromGitHub(state, deps, { say = () => {}, signal }) {
  const full = state.links.map((l) => repoKey(l.url)).find(Boolean);
  if (!full) throw friendly('Este projeto não tem um link do GitHub. Adicione o link do repositório na aba Links.');
  say('Lendo a pasta docs/imagens-portfolio…');
  const files = await folderFiles(full, signal);
  if (!files) throw friendly('O repositório não tem a pasta docs/imagens-portfolio (ou não é público).');
  const { cover, covers, media, skipped } = classifyFiles(files);
  const variants = { ...(state.cover_variants || {}) };
  const newVariants = Object.entries(covers).filter(([k, f]) => tagOf(variants[k]) !== shaOf(f));

  const fromGh = state.media.filter((m) => tagOf(m.url));
  const have = new Map(fromGh.map((m) => [tagOf(m.url), m]));
  const wanted = new Set(media.map(shaOf));
  const fresh = media.filter((f) => !have.has(shaOf(f)));
  const gone = fromGh.filter((m) => !wanted.has(tagOf(m.url))).length;
  const newCover = cover && tagOf(state.cover_url) !== shaOf(cover) ? cover : null;
  const reordered = fromGh.map((m) => tagOf(m.url)).filter((t) => wanted.has(t)).join() !== media.map(shaOf).filter((t) => have.has(t)).join();

  if (!fresh.length && !gone && !newCover && !newVariants.length && !reordered) return { unchanged: true, skipped };
  const plural = (n, one, many) => (n === 1 ? one : many);
  const parts = [
    fresh.length && `${fresh.length} ${plural(fresh.length, 'mídia nova ou trocada', 'mídias novas ou trocadas')}`,
    gone && `${gone} ${plural(gone, 'saiu', 'saíram')} do repositório`,
    newCover && 'capa nova',
    newVariants.length && `capa em ${plural(newVariants.length, 'outro formato', 'outros formatos')} (${newVariants.map(([k]) => k).join(', ')})`,
    reordered && 'ordem diferente',
  ].filter(Boolean);
  if (!(await deps.confirm('Atualizar do GitHub?', `Mudou: ${parts.join(', ')}. As alterações entram no editor; nada vai para o site até você salvar o projeto.`, 'Atualizar'))) return null;

  const queue = [...(newCover ? [newCover] : []), ...newVariants.map(([, f]) => f), ...fresh];
  const brought = new Map();
  for (const [k, f] of queue.entries()) {
    const step = `Trazendo ${k + 1} de ${queue.length}`;
    say(`${step}: ${f.name}`);
    try {
      brought.set(f, await bring(f, deps, { say: (m) => say(`${step}: ${m}`), signal }));
    } catch (err) {
      if (signal.aborted) throw aborted();
      skipped.push(err?.friendly ? err.message : `${f.name} (${err?.message || 'erro ao enviar'})`);
    }
  }
  return {
    cover_url: newCover ? brought.get(newCover)?.url || state.cover_url : state.cover_url,
    cover_variants: { ...variants, ...Object.fromEntries(newVariants.filter(([, f]) => brought.has(f)).map(([k, f]) => [k, brought.get(f).url])) },
    media: [...media.map((f) => have.get(shaOf(f)) || brought.get(f)).filter(Boolean), ...state.media.filter((m) => !tagOf(m.url))],
    summary: parts.join(', '),
    skipped,
  };
}

// ---------------------------------------------------------------------
//  Gaveta "Importar do GitHub": lista dos seus repositórios
// ---------------------------------------------------------------------
const READY_KEY = 'gh-ready'; // { "user/repo@pushed_at": true | false }
const USER_KEY = 'gh-user';
const readyCache = () => { try { return JSON.parse(localStorage.getItem(READY_KEY)) || {}; } catch { return {}; } };
const READY = '<span class="badge badge--live">Pronto</span>';
const NO_FOLDER = '<span class="badge badge--off" title="Sem a pasta docs/imagens-portfolio: vêm só as informações">Sem a pasta</span>';

// deps: { socials, projects, tags, upload, discardUploads, confirm, onImported(result) }
// Devolve { body, mount(root), run() → true se importou, stop() }.
export function repoBrowser(deps) {
  const fromSocial = deps.socials.map((s) => githubUser(s.url || '')).find(Boolean) || '';
  let user = localStorage.getItem(USER_KEY) || fromSocial;
  let repos = [];
  let shown = PAGE;
  let order = 'updated-desc';
  let query = '';
  let selected = '';
  let ctrl = null;
  let root;
  const importedKeys = new Set(deps.projects.flatMap((p) => (p.links || []).map((l) => repoKey(l.url)).filter(Boolean)));
  const q = (sel) => root.querySelector(sel);

  const body = `
    <div class="gh-browser">
      <div class="gh-progress" data-gh-progress role="status" aria-live="polite" hidden>
        <span class="spinner" aria-hidden="true"></span>
        <div class="gh-progress__text">
          <strong data-gh-title>Importando…</strong>
          <span class="gh-status" data-gh-status></span>
          <span class="gh-progress__bar"><i data-gh-bar></i></span>
          <span class="muted small">Pode levar alguns minutos (vídeos são comprimidos aqui no navegador). Não feche esta gaveta.</span>
        </div>
      </div>
      <div class="gh-user" data-gh-user></div>
      <div class="gh-tools" data-gh-tools hidden>
        <label class="search"><svg class="i" viewBox="0 0 24 24" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
          <span class="visually-hidden">Pesquisar repositórios</span>
          <input type="search" data-gh-search data-no-dirty placeholder="Pesquisar repositório" autocomplete="off"></label>
        <label class="gh-sort"><span class="visually-hidden">Ordenar</span>
          <select class="input" data-gh-order data-no-dirty>${SORTS.map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></label>
      </div>
      <div class="gh-list" data-gh-list role="radiogroup" aria-label="Repositórios"></div>
      <button class="btn btn--ghost btn--sm gh-more" type="button" data-gh-more data-no-dirty hidden>Mostrar mais</button>
      <label class="field gh-other"><span>Ou cole o link de outro repositório público</span>
        <input class="input" type="text" data-gh-url data-no-dirty placeholder="https://github.com/usuario/repositorio" autocomplete="off" spellcheck="false"></label>
      <p class="muted small gh-rules">Imagens e vídeos vêm da pasta <code>docs/imagens-portfolio</code>: <strong>CAPA</strong> vira a capa (4:3), <strong>CAPA-1x1</strong>, <strong>CAPA-16x9</strong> e <strong>CAPA-2x1</strong> (opcionais) viram a capa nos outros formatos do mosaico e <strong>1, 2, 3…</strong> entram na galeria nessa ordem.</p>
      <p class="form-error" data-gh-error hidden></p>
    </div>`;

  // Progresso no topo da gaveta: o que está fazendo agora e quanto falta
  const say = (msg, frac) => {
    q('[data-gh-status]').textContent = msg || '';
    if (typeof frac === 'number') q('[data-gh-bar]').style.width = `${Math.round(Math.max(0.02, Math.min(frac, 1)) * 100)}%`;
  };
  const progress = (on, title = '') => {
    const el = q('[data-gh-progress]');
    el.hidden = !on;
    if (!on) return;
    q('[data-gh-title]').textContent = title;
    say('', 0);
    root.closest('.drawer__body, #drawer-body')?.scrollTo({ top: 0, behavior: 'smooth' });
    el.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  };
  const fail = (msg) => { const el = q('[data-gh-error]'); el.hidden = !msg; el.textContent = msg || ''; };

  const drawUser = () => {
    q('[data-gh-user]').innerHTML = user
      ? `<span>Repositórios de <strong>${esc(user)}</strong></span><button class="btn btn--ghost btn--sm" type="button" data-gh-change data-no-dirty>Trocar</button>`
      : `<label class="field gh-user__ask"><span>Seu usuário do GitHub${fromSocial ? '' : ' (dica: cadastre o GitHub em Redes sociais e ele aparece sozinho)'}</span>
          <span class="gh-user__row"><input class="input" type="text" data-gh-login data-no-dirty placeholder="usuario" autocomplete="off" spellcheck="false">
          <button class="btn btn--primary btn--sm" type="button" data-gh-load data-no-dirty>Ver repositórios</button></span></label>`;
  };

  const visible = () => {
    const terms = normalizeText(query.trim()).split(/\s+/).filter(Boolean);
    return sortRepos(repos, order).filter((r) => terms.every((t) => normalizeText(`${r.name} ${r.description || ''} ${(r.topics || []).join(' ')}`).includes(t)));
  };

  const drawList = () => {
    const list = visible();
    const page = list.slice(0, shown);
    const cache = readyCache();
    q('[data-gh-list]').innerHTML = page.length ? page.map((r) => {
      const ready = cache[`${r.full_name}@${r.pushed_at}`];
      const badges = [
        importedKeys.has(r.full_name.toLowerCase()) && '<span class="badge badge--draft">Já importado</span>',
        ready === true && READY,
        ready === false && NO_FOLDER,
      ].filter(Boolean).join('');
      return `<label class="gh-repo${selected === r.full_name ? ' is-on' : ''}">
        <input type="radio" name="gh-repo" value="${esc(r.full_name)}" data-no-dirty ${selected === r.full_name ? 'checked' : ''}>
        <span class="gh-repo__main">
          <span class="gh-repo__name">${esc(r.name)}</span>
          ${r.description ? `<span class="gh-repo__desc">${esc(r.description)}</span>` : ''}
          <span class="gh-repo__meta">${esc([r.language, `Atualizado em ${shortDate(r.pushed_at)}`, `Criado em ${shortDate(r.created_at)}`].filter(Boolean).join(' · '))}</span>
        </span>
        <span class="gh-repo__badges">${badges}</span>
      </label>`;
    }).join('') : `<p class="muted">${repos.length ? 'Nenhum repositório com esse nome.' : 'Nenhum repositório público encontrado.'}</p>`;
    q('[data-gh-more]').hidden = list.length <= shown;
    checkReady(page);
  };

  // "Pronto": a pasta existe? Uma consulta por repositório que aparece na tela,
  // guardada até o repositório mudar (a chave leva a data da última alteração).
  let checking = false;
  const checkReady = async (page) => {
    if (checking) return;
    checking = true;
    try {
      for (const r of page) {
        const key = `${r.full_name}@${r.pushed_at}`;
        if (key in readyCache()) continue;
        if (ctrl || (rateLeft !== null && rateLeft < 10)) break; // guarda consultas para importar
        const files = await gh(`/repos/${r.full_name}/contents/${FOLDER}`).catch(() => undefined);
        if (files === undefined) break;
        const c = Array.isArray(files) ? classifyFiles(files) : null;
        const cache = readyCache();
        cache[key] = !!c && (c.media.length > 0 || !!c.cover);
        localStorage.setItem(READY_KEY, JSON.stringify(cache));
        if (!root.isConnected) return;
        const input = [...root.querySelectorAll('[name="gh-repo"]')].find((x) => x.value === r.full_name);
        input?.closest('.gh-repo').querySelector('.gh-repo__badges').insertAdjacentHTML('beforeend', cache[key] ? READY : NO_FOLDER);
      }
    } finally {
      checking = false;
    }
  };

  const load = async () => {
    drawUser();
    q('[data-gh-tools]').hidden = !user;
    if (!user) { q('[data-gh-list]').innerHTML = ''; return; }
    fail('');
    q('[data-gh-list]').innerHTML = '<p class="muted">Carregando repositórios…</p>';
    try {
      const all = [];
      for (let page = 1; page <= 3; page++) { // até 300 repositórios
        const part = await gh(`/users/${encodeURIComponent(user)}/repos?per_page=100&sort=pushed&type=owner&page=${page}`);
        if (!part) throw friendly(`Não existe usuário "${user}" no GitHub.`);
        all.push(...part);
        if (part.length < 100) break;
      }
      repos = all.filter((r) => !r.fork && !r.private);
      localStorage.setItem(USER_KEY, user);
      shown = PAGE;
      drawList();
    } catch (err) {
      q('[data-gh-list]').innerHTML = '';
      fail(err?.friendly ? err.message : 'Sem conexão com o GitHub. Verifique a internet e tente de novo.');
    }
  };

  const mount = (el) => {
    root = el;
    q('[data-gh-order]').value = order;
    root.addEventListener('click', (e) => {
      if (e.target.closest('[data-gh-change]')) {
        user = ''; repos = []; selected = '';
        localStorage.removeItem(USER_KEY);
        load();
        q('[data-gh-login]')?.focus();
      }
      if (e.target.closest('[data-gh-load]')) {
        user = q('[data-gh-login]').value.trim().replace(/^@/, '').replace(/^.*github\.com\//i, '').split('/')[0];
        if (user) load();
      }
      if (e.target.closest('[data-gh-more]')) { shown += PAGE; drawList(); }
    });
    root.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter') return;
      if (e.target.matches('[data-gh-login]')) { e.preventDefault(); q('[data-gh-load]').click(); }
      if (e.target.matches('[data-gh-search]')) e.preventDefault();
    });
    root.addEventListener('input', (e) => {
      if (e.target.matches('[data-gh-search]')) { query = e.target.value; shown = PAGE; drawList(); }
      if (e.target.matches('[data-gh-url]') && e.target.value.trim()) {
        fail('');
        selected = '';
        root.querySelectorAll('[name="gh-repo"]').forEach((x) => { x.checked = false; x.closest('.gh-repo').classList.remove('is-on'); });
      }
    });
    root.addEventListener('change', (e) => {
      if (e.target.matches('[data-gh-order]')) { order = e.target.value; shown = PAGE; drawList(); }
      if (e.target.name === 'gh-repo') {
        selected = e.target.value;
        q('[data-gh-url]').value = '';
        root.querySelectorAll('.gh-repo').forEach((x) => x.classList.toggle('is-on', x.contains(e.target)));
        fail('');
      }
    });
    load();
  };

  // Importa o repositório escolhido (ou o do link). Devolve true se deu certo.
  const run = async () => {
    if (ctrl) return false;
    const typed = q('[data-gh-url]').value.trim();
    const ref = parseRepo(typed || selected);
    if (!ref) { fail(typed ? 'Esse link não parece ser de um repositório do GitHub.' : 'Escolha um repositório da lista ou cole um link.'); return false; }
    const full = `${ref.owner}/${ref.repo}`;
    const dup = deps.projects.find((p) => p.links?.some((l) => repoKey(l.url) === full.toLowerCase()));
    if (dup && !(await deps.confirm(`“${dup.title}” já veio desse repositório`, 'Importar de novo cria outro projeto. O que já existe não muda.', 'Importar de novo'))) return false;
    fail('');
    ctrl = new AbortController();
    root.classList.add('is-busy');
    progress(true, `Importando ${ref.repo}…`);
    try {
      deps.onImported(await importRepo(full, deps, { say, signal: ctrl.signal }));
      return true;
    } catch (err) {
      deps.discardUploads(); // o que já foi enviado não fica sobrando no storage
      if (err?.name !== 'AbortError') {
        if (!err?.friendly) console.error(err);
        fail(err?.friendly ? err.message : /Failed to fetch|NetworkError/i.test(err?.message) ? 'Sem conexão com o GitHub. Verifique a internet e tente de novo.' : `Não foi possível importar: ${err?.message || err}`);
      }
      return false;
    } finally {
      ctrl = null;
      if (root.isConnected) { root.classList.remove('is-busy'); progress(false); }
    }
  };

  return { body, mount, run, stop: () => ctrl?.abort(), busy: () => !!ctrl };
}
