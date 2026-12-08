// =====================================================================
//  Importar projeto do GitHub (só repositórios públicos).
//  Lê o repositório pela API pública e a pasta docs/imagens-portfolio:
//    - CAPA.jpg/png/webp…   → capa do projeto
//    - 1.png, 2.mp4, 3.jpg… → galeria, na ordem dos números (10 vem depois do 9)
//      (pode ter texto depois do número: "2-tela-inicial.png")
//  Cada arquivo é baixado e enviado para o storage do portfólio, e o editor
//  de projeto abre já preenchido para revisar. Nada é publicado sozinho.
//  Carregado só quando o botão "Importar do GitHub" é usado.
// =====================================================================
import { normalizeText } from '../shared/api.js';
import { guessPlatform } from '../shared/platforms.js';

const API = 'https://api.github.com';
const FOLDER = ['docs', 'imagens-portfolio'];
const MAX_MB = 50; // mesmo limite do bucket
const TYPES = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', avif: 'image/avif', gif: 'image/gif',
  mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime',
};

const $ = (sel) => document.querySelector(sel);
const friendly = (msg) => Object.assign(new Error(msg), { friendly: true });

// "https://github.com/user/repo", "github.com/user/repo/tree/main/x", "user/repo", "…/repo.git"
export function parseRepo(text = '') {
  const t = text.trim().replace(/^git@github\.com:/i, '').replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '');
  const m = t.match(/^([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/);
  return m ? { owner: m[1], repo: m[2] } : null;
}

// Separa os arquivos da pasta: capa, galeria em ordem e o que foi ignorado (com o motivo)
export function classifyFiles(files) {
  let cover = null;
  const media = [];
  const skipped = [];
  for (const f of files) {
    if (f.type !== 'file') { skipped.push(`${f.name} (pasta)`); continue; }
    const m = f.name.match(/^(.+)\.([a-z0-9]+)$/i);
    const ext = m?.[2].toLowerCase();
    const mime = TYPES[ext];
    if (!mime) { skipped.push(`${f.name} (formato não aceito)`); continue; }
    if (f.size > MAX_MB * 1024 * 1024) { skipped.push(`${f.name} (passa de ${MAX_MB} MB)`); continue; }
    const base = m[1].trim();
    if (/^capa$/i.test(base)) {
      if (mime.startsWith('video')) skipped.push(`${f.name} (a capa precisa ser uma imagem)`);
      else if (cover) skipped.push(`${f.name} (já existe outra CAPA)`);
      else cover = { ...f, mime };
      continue;
    }
    const num = base.match(/^(\d+)(?:$|[\s._-])/);
    if (!num) { skipped.push(`${f.name} (o nome não é CAPA nem um número)`); continue; }
    media.push({ ...f, mime, n: Number(num[1]) });
  }
  media.sort((a, b) => a.n - b.n || a.name.localeCompare(b.name));
  return { cover, media, skipped };
}

// "meu-app_legal" → "Meu App Legal"
const prettyName = (name) => name.replace(/[-_.]+/g, ' ').trim().replace(/\b\p{L}/gu, (c) => c.toUpperCase());

async function gh(path, signal) {
  const res = await fetch(`${API}${path}`, { signal, headers: { Accept: 'application/vnd.github+json' } });
  if (res.ok) return res.json();
  if (res.status === 404) return null;
  if ((res.status === 403 || res.status === 429) && res.headers.get('x-ratelimit-remaining') === '0') {
    const reset = Number(res.headers.get('x-ratelimit-reset')) * 1000;
    const min = reset ? Math.max(1, Math.ceil((reset - Date.now()) / 60000)) : 60;
    throw friendly(`O GitHub limita as consultas sem login (60 por hora). Tente de novo em ${min} min.`);
  }
  throw friendly(`O GitHub respondeu com erro ${res.status}. Tente de novo daqui a pouco.`);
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

// deps: { projects, tags, upload(file) → url, discardUploads(), confirm(title, text, ok), toast(msg, type), open(project) }
export function importFromGitHub(deps) {
  const dlg = $('#gh-import');
  const form = $('#gh-import-form');
  const input = $('#gh-import-repo');
  const status = $('#gh-import-status');
  const error = $('#gh-import-error');
  const ok = $('#gh-import-ok');
  let ctrl = null; // importação em andamento (Cancelar interrompe)

  const say = (msg) => { status.hidden = !msg; status.textContent = msg || ''; };
  const fail = (msg) => { error.hidden = !msg; error.textContent = msg || ''; };
  const busy = (on) => { dlg.classList.toggle('is-busy', on); ok.disabled = on; input.disabled = on; };
  const close = () => { ctrl?.abort(); dlg.close(); };

  say(''); fail(''); busy(false);
  input.value = '';
  $('#gh-import-cancel').onclick = close;
  dlg.oncancel = (e) => { e.preventDefault(); close(); }; // Esc
  input.oninput = () => fail('');

  form.onsubmit = async (e) => {
    e.preventDefault();
    const ref = parseRepo(input.value);
    if (!ref) { fail('Cole o link do repositório, por exemplo https://github.com/usuario/repositorio.'); input.focus(); return; }
    fail('');
    busy(true);
    ctrl = new AbortController();
    const { signal } = ctrl;
    try {
      say('Lendo o repositório…');
      const repo = await gh(`/repos/${ref.owner}/${ref.repo}`, signal);
      if (!repo) throw friendly('Repositório não encontrado. Confira o link e se ele é público.');

      // já importado antes? (algum projeto tem o link desse repositório)
      const repoUrl = repo.html_url.toLowerCase();
      const dup = deps.projects.find((p) => p.links?.some((l) => l.url?.toLowerCase().replace(/\/+$/, '') === repoUrl));
      if (dup && !(await deps.confirm(`“${dup.title}” já veio desse repositório`, 'Importar de novo cria outro projeto. O que já existe não muda.', 'Importar de novo'))) {
        busy(false); say('');
        return;
      }

      // a pasta é procurada sem diferenciar maiúsculas (Docs/Imagens-Portfolio também vale)
      say('Procurando a pasta docs/imagens-portfolio…');
      let files = null;
      let path = '';
      for (const part of FOLDER) {
        const list = await gh(`/repos/${repo.full_name}/contents/${encodeURI(path)}`, signal);
        const dir = Array.isArray(list) && list.find((x) => x.type === 'dir' && x.name.toLowerCase() === part);
        if (!dir) { files = null; break; }
        path = dir.path;
        files = part === FOLDER.at(-1) ? await gh(`/repos/${repo.full_name}/contents/${encodeURI(path)}`, signal) : null;
      }
      const found = Array.isArray(files);
      const { cover, media, skipped } = classifyFiles(found ? files : []);
      const notes = [];
      if (!found) notes.push('O repositório não tem a pasta docs/imagens-portfolio: vieram só as informações.');
      else if (!cover && !media.length) notes.push('A pasta docs/imagens-portfolio não tem CAPA nem arquivos numerados.');

      // baixa do GitHub e envia para o storage, um por vez, na ordem
      const queue = [...(cover ? [cover] : []), ...media];
      const urls = new Map();
      for (const [k, f] of queue.entries()) {
        say(`Enviando ${k + 1} de ${queue.length}: ${f.name}`);
        try {
          urls.set(f, await deps.upload(await download(f, signal)));
        } catch (err) {
          if (signal.aborted) throw err;
          skipped.push(err?.friendly ? err.message : `${f.name} (${err?.message || 'erro ao enviar'})`);
        }
        if (signal.aborted) throw new DOMException('cancelado', 'AbortError');
      }

      const links = [{ platform: 'github', url: repo.html_url, label: '' }];
      const homepage = repo.homepage?.trim();
      if (homepage && !/github\.com\//i.test(homepage)) {
        const home = /^https?:\/\//i.test(homepage) ? homepage : `https://${homepage}`;
        links.push({ platform: guessPlatform(home), url: home, label: '' });
      }
      const topics = (repo.topics || []).map(normalizeText);
      const tag_ids = deps.tags.filter((t) => topics.includes(normalizeText(t.name)) || topics.includes(normalizeText(t.slug || ''))).map((t) => t.id);

      dlg.close();
      deps.open({
        title: prettyName(repo.name),
        short_description: repo.description || '',
        project_date: (repo.created_at || '').slice(0, 10),
        cover_url: urls.get(cover) || '',
        published: false,
        tag_ids,
        media: media.filter((f) => urls.has(f)).map((f) => ({ type: f.mime.startsWith('video') ? 'video' : 'image', url: urls.get(f), caption: '' })),
        links,
      });
      const got = urls.size;
      deps.toast(`Importado: ${got ? `${got} arquivo${got > 1 ? 's' : ''}` : 'sem arquivos'}. Revise e publique.`);
      if (skipped.length) notes.push(`Ficaram de fora: ${skipped.join('; ')}.`);
      notes.forEach((n) => deps.toast(n, 'error'));
    } catch (err) {
      deps.discardUploads(); // o que já foi enviado não fica sobrando no storage
      if (err?.name === 'AbortError') return;
      if (!err?.friendly) console.error(err);
      fail(err?.friendly ? err.message : /Failed to fetch|NetworkError/i.test(err?.message) ? 'Sem conexão com o GitHub. Verifique a internet e tente de novo.' : `Não foi possível importar: ${err?.message || err}`);
      say('');
    } finally {
      ctrl = null;
      busy(false);
    }
  };

  dlg.showModal();
  input.focus();
}
