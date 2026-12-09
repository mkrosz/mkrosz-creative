// =====================================================================
//  Mídias mais leves, tudo no navegador (carregado só no painel, sob demanda).
//
//  optimizeImage(file)   JPG/PNG/WebP → WebP com no máximo 2560 px no maior lado.
//                        Fica com o original se o WebP não sair menor.
//  compressVideo(file)   recodifica em MP4 (H.264) no tamanho escolhido, com ou
//                        sem som, usando o WebCodecs do navegador (Mediabunny,
//                        em admin/vendor/). Sem suporte, devolve o original.
//  posterFrom(file, t)   imagem WebP de um quadro do vídeo: a capa que o site
//                        mostra antes de o vídeo carregar.
//  videoDialog(file)     janela antes de enviar um vídeo: prévia, escolha da
//                        capa (o quadro na tela), tamanho e som.
// =====================================================================
const MAX_SIDE = 2560;
const IMG_QUALITY = 0.86;
export const VIDEO_SIZES = [['720', '720p (mais leve)'], ['1080', '1080p (recomendado)'], ['0', 'Tamanho original']];

const $ = (sel, root = document) => root.querySelector(sel);
const rename = (name, ext) => `${(name || 'arquivo').replace(/\.[^.]+$/, '')}.${ext}`;
const canvasBlob = (c, type, q) => new Promise((r) => c.toBlob(r, type, q));
export const formatBytes = (n) => (n >= 1048576 ? `${(n / 1048576).toFixed(1).replace('.', ',')} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);

// ---------------------------------------------------------------------
//  Imagens
// ---------------------------------------------------------------------
export async function optimizeImage(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return file; // GIF (animado), AVIF, PDF: como estão
  let bmp;
  try { bmp = await createImageBitmap(file); } catch { return file; }
  const s = Math.min(1, MAX_SIDE / Math.max(bmp.width, bmp.height));
  // WebP pequeno que não precisa reduzir: nada a ganhar
  if (file.type === 'image/webp' && s === 1) { bmp.close(); return file; }
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(bmp.width * s), height: Math.round(bmp.height * s) });
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(bmp, 0, 0, c.width, c.height);
  bmp.close();
  const blob = await canvasBlob(c, 'image/webp', IMG_QUALITY);
  // navegador sem WebP no canvas (devolve PNG) ou arquivo maior: fica o original
  if (!blob || blob.type !== 'image/webp' || (blob.size >= file.size && s === 1)) return file;
  const out = new File([blob], rename(file.name, 'webp'), { type: 'image/webp', lastModified: Date.now() });
  if (file.editState) out.editState = file.editState; // ajustes do editor de foto
  return out;
}

// ---------------------------------------------------------------------
//  Vídeos
// ---------------------------------------------------------------------
let mb = null;
const loadMediabunny = () => (mb ||= import('./vendor/mediabunny.min.mjs'));

export async function canCompressVideo() {
  if (typeof VideoEncoder === 'undefined') return false;
  try { return await (await loadMediabunny()).canEncodeVideo('avc'); } catch { return false; }
}

// size: lado menor do vídeo final (720 / 1080); 0 = mantém o tamanho.
// Devolve { file, changed, reason }: o original quando não dá ou não compensa.
export async function compressVideo(file, { size = 1080, audio = true, onProgress, signal } = {}) {
  if (!(await canCompressVideo())) return { file, changed: false, reason: 'Este navegador não comprime vídeo; ele vai como está.' };
  const { Input, Output, Conversion, BlobSource, BufferTarget, Mp4OutputFormat, ALL_FORMATS, QUALITY_MEDIUM } = await loadMediabunny();
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'in-memory' }), target: new BufferTarget() });
  const even = (n) => Math.max(2, Math.round(n / 2) * 2);
  let conversion;
  try {
    conversion = await Conversion.init({
      input,
      output,
      video: (track) => {
        const w = track.displayWidth, h = track.displayHeight;
        const s = size ? Math.min(1, size / Math.min(w, h)) : 1;
        return { codec: 'avc', quality: QUALITY_MEDIUM, forceTranscode: true, ...(s < 1 ? { width: even(w * s), height: even(h * s), fit: 'contain' } : {}) };
      },
      // sem codec fixo: o Mediabunny copia o som como está ou escolhe um que o navegador grave
      audio: audio ? {} : { discard: true },
    });
  } catch (err) {
    return { file, changed: false, reason: `Não deu para ler esse vídeo (${err.message}); ele vai como está.` };
  }
  if (!conversion.isValid) return { file, changed: false, reason: 'Esse vídeo não pode ser comprimido aqui; ele vai como está.' };
  // pediu com som e o navegador não conseguiu manter: melhor mandar o original
  if (audio && conversion.discardedTracks.some((d) => d.track.type === 'audio' && d.reason !== 'discarded_by_user')) {
    return { file, changed: false, reason: 'Este navegador não consegue manter o som desse vídeo; ele vai como está.' };
  }
  if (onProgress) conversion.onProgress = (p) => onProgress(Math.min(1, p));
  const stop = () => conversion.cancel();
  signal?.addEventListener('abort', stop, { once: true });
  try {
    await conversion.execute();
  } catch (err) {
    if (signal?.aborted) throw new DOMException('cancelado', 'AbortError');
    return { file, changed: false, reason: `A compressão falhou (${err.message}); o vídeo vai como está.` };
  } finally {
    signal?.removeEventListener('abort', stop);
  }
  const buf = output.target.buffer;
  // não compensou (já era leve): fica o original
  if (!buf || buf.byteLength >= file.size * 0.95) return { file, changed: false, reason: 'O vídeo já estava leve; foi como estava.' };
  return { file: new File([buf], rename(file.name, 'mp4'), { type: 'video/mp4', lastModified: Date.now() }), changed: true };
}

// Abre o vídeo num <video> escondido (precisa estar no documento para o Safari)
function loadVideo(src) {
  return new Promise((resolve, reject) => {
    const v = Object.assign(document.createElement('video'), { muted: true, playsInline: true, preload: 'auto', crossOrigin: 'anonymous', src });
    v.style.cssText = 'position:fixed;left:-9999px;width:2px;height:2px;opacity:0';
    document.body.append(v);
    v.onloadeddata = () => resolve(v);
    v.onerror = () => { v.remove(); reject(new Error('não abriu o vídeo')); };
  });
}
const seek = (v, t) => new Promise((r) => { v.onseeked = r; v.currentTime = t; });

// Capa: o quadro em `time` segundos (padrão: um pouco depois do início, que costuma ser preto)
export async function posterFrom(source, time = null) {
  const url = typeof source === 'string' ? source : URL.createObjectURL(source);
  let v;
  try {
    v = await loadVideo(url);
    await seek(v, time ?? Math.min(1, (v.duration || 2) * 0.1));
    return await frameToFile(v, source.name || 'video');
  } catch {
    return null;
  } finally {
    v?.remove();
    if (typeof source !== 'string') URL.revokeObjectURL(url);
  }
}
async function frameToFile(v, name) {
  const s = Math.min(1, 1920 / Math.max(v.videoWidth, v.videoHeight));
  const c = Object.assign(document.createElement('canvas'), { width: Math.round(v.videoWidth * s), height: Math.round(v.videoHeight * s) });
  c.getContext('2d').drawImage(v, 0, 0, c.width, c.height);
  let blob = await canvasBlob(c, 'image/webp', 0.82);
  if (!blob || blob.type !== 'image/webp') blob = await canvasBlob(c, 'image/jpeg', 0.85);
  if (!blob) return null;
  const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
  return new File([blob], rename(`${name.replace(/\.[^.]+$/, '')}-capa`, ext), { type: blob.type });
}

// ---------------------------------------------------------------------
//  Janela antes de enviar um vídeo
// ---------------------------------------------------------------------
let dlg = null;
function build() {
  dlg = document.createElement('dialog');
  dlg.className = 'photo-ed video-ed';
  dlg.setAttribute('aria-labelledby', 'video-ed-title');
  dlg.innerHTML = `
    <form method="dialog" class="photo-ed__box">
      <div class="photo-ed__head"><h2 id="video-ed-title">Preparar vídeo</h2><span class="muted photo-ed__count" data-count></span></div>
      <video class="video-ed__player" data-player controls playsinline muted preload="auto"></video>
      <p class="muted photo-ed__hint">Pause no quadro que você quer como <strong>capa</strong>: é a imagem que aparece no site até o vídeo carregar.</p>
      <div class="video-ed__opts">
        <div class="seg" role="group" aria-label="Tamanho do vídeo" data-sizes>
          ${VIDEO_SIZES.map(([v, l]) => `<button type="button" data-size="${v}" aria-pressed="false">${l}</button>`).join('')}
        </div>
        <label class="switch"><input type="checkbox" data-mute> Tirar o som</label>
      </div>
      <p class="muted video-ed__info" data-info aria-live="polite"></p>
      <div class="video-ed__progress" data-progress hidden><i></i></div>
      <div class="photo-ed__foot">
        <button class="btn btn--ghost" type="button" data-skip>Não enviar</button>
        <span class="spacer"></span>
        <button class="btn btn--ghost" type="button" data-raw>Enviar sem comprimir</button>
        <button class="btn btn--primary" type="button" data-go>Comprimir e enviar</button>
      </div>
    </form>`;
  document.body.append(dlg);
}

// Devolve { file, poster } (poster pode ser null) ou null se a pessoa não quis enviar.
export async function videoDialog(file, { count = '' } = {}) {
  if (!dlg) build();
  const player = $('[data-player]', dlg);
  const info = $('[data-info]', dlg);
  const bar = $('[data-progress]', dlg);
  const go = $('[data-go]', dlg), raw = $('[data-raw]', dlg), skip = $('[data-skip]', dlg);
  const url = URL.createObjectURL(file);
  let size = '1080';
  let ctrl = null;
  $('[data-count]', dlg).textContent = count;
  $('[data-mute]', dlg).checked = false;
  player.src = url;
  const canCompress = await canCompressVideo();
  go.hidden = !canCompress;
  const describe = () => {
    const res = player.videoWidth ? `${player.videoWidth}×${player.videoHeight}` : '';
    info.textContent = [`Original: ${formatBytes(file.size)}`, res, canCompress ? '' : 'Este navegador não comprime vídeo (use Chrome, Edge ou Safari atual).'].filter(Boolean).join(' · ');
  };
  player.onloadedmetadata = () => {
    describe();
    // abre já num quadro com imagem (o primeiro costuma ser preto)
    if (player.currentTime === 0) player.currentTime = Math.min(1, (player.duration || 2) * 0.1);
  };
  describe();
  const paintSizes = () => dlg.querySelectorAll('[data-size]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.size === size)));
  paintSizes();
  $('[data-sizes]', dlg).onclick = (e) => { const b = e.target.closest('[data-size]'); if (b && !ctrl) { size = b.dataset.size; paintSizes(); } };

  const busy = (on) => {
    [raw, skip, $('[data-mute]', dlg)].forEach((el) => { el.disabled = on; });
    dlg.querySelectorAll('[data-size]').forEach((b) => { b.disabled = on; });
    go.textContent = on ? 'Cancelar compressão' : 'Comprimir e enviar';
    bar.hidden = !on;
  };

  return new Promise((resolve) => {
    const finish = (result) => {
      player.pause();
      player.removeAttribute('src');
      player.load();
      URL.revokeObjectURL(url);
      dlg.oncancel = null;
      dlg.close();
      resolve(result);
    };
    const poster = async () => {
      player.pause();
      return frameToFile(player, file.name).catch(() => null);
    };
    dlg.oncancel = (e) => { e.preventDefault(); if (ctrl) ctrl.abort(); else finish(null); };
    skip.onclick = () => finish(null);
    raw.onclick = async () => finish({ file, poster: await poster() });
    go.onclick = async () => {
      if (ctrl) { ctrl.abort(); return; }
      const cover = await poster();
      ctrl = new AbortController();
      busy(true);
      $('i', bar).style.width = '0%';
      info.textContent = 'Comprimindo… pode levar um pouco em vídeos longos.';
      try {
        const out = await compressVideo(file, {
          size: Number(size), audio: !$('[data-mute]', dlg).checked, signal: ctrl.signal,
          onProgress: (p) => { $('i', bar).style.width = `${Math.round(p * 100)}%`; info.textContent = `Comprimindo… ${Math.round(p * 100)}%`; },
        });
        out.note = out.changed ? `Vídeo de ${formatBytes(file.size)} para ${formatBytes(out.file.size)}` : out.reason;
        finish({ file: out.file, poster: cover, note: out.note });
      } catch {
        // cancelou a compressão: volta para as opções
        ctrl = null;
        busy(false);
        describe();
        return;
      }
      ctrl = null;
      busy(false);
    };
    dlg.showModal();
  });
}

// ---------------------------------------------------------------------
//  Imagem para a IA e cor do projeto
// ---------------------------------------------------------------------
// Abre uma imagem (endereço do storage, blob: ou data:) pronta para o canvas
function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous'; // o storage do Supabase libera (CORS); sem isso o canvas fica "sujo"
    img.decoding = 'async';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Não deu para abrir a imagem.'));
    img.src = src.split('#')[0];
  });
}

// Versão pequena (até 768 px, JPEG) para mandar à IA: rápida e dentro do limite
export async function aiThumb(src, max = 768) {
  const img = await loadImage(src);
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(img.naturalWidth * k));
  c.height = Math.max(1, Math.round(img.naturalHeight * k));
  const g = c.getContext('2d');
  g.fillStyle = '#fff'; // PNG transparente vira fundo branco no JPEG
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(img, 0, 0, c.width, c.height);
  return c.toDataURL('image/jpeg', 0.82);
}

// Cor marcante da imagem (para o brilho do card): agrupa os pixels por matiz,
// dá mais peso aos vivos e devolve a média do grupo mais forte, num tom que
// aparece bem nos temas claro e escuro. null se a imagem for toda cinza.
export async function colorFrom(src) {
  const img = await loadImage(src);
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d', { willReadFrequently: true });
  g.drawImage(img, 0, 0, 64, 64);
  const px = g.getImageData(0, 0, 64, 64).data;
  const bins = Array.from({ length: 24 }, () => ({ w: 0, r: 0, g: 0, b: 0 }));
  for (let i = 0; i < px.length; i += 4) {
    if (px[i + 3] < 128) continue;
    const r = px[i] / 255, gr = px[i + 1] / 255, b = px[i + 2] / 255;
    const mx = Math.max(r, gr, b), mn = Math.min(r, gr, b), d = mx - mn;
    const s = mx ? d / mx : 0;
    if (s < 0.25 || mx < 0.2) continue; // cinzas, pretos e brancos não contam
    let h = 0;
    if (d) h = mx === r ? ((gr - b) / d) % 6 : mx === gr ? (b - r) / d + 2 : (r - gr) / d + 4;
    const bin = bins[Math.floor((((h * 60) + 360) % 360) / 15)];
    const w = s * s * mx; // vivo e claro pesa mais
    bin.w += w; bin.r += px[i] * w; bin.g += px[i + 1] * w; bin.b += px[i + 2] * w;
  }
  // soma com os vizinhos: um degradê não se divide em dois grupos fracos
  const score = bins.map((x, k) => x.w + 0.5 * (bins[(k + 23) % 24].w + bins[(k + 1) % 24].w));
  const best = score.indexOf(Math.max(...score));
  const top = bins[best];
  if (top.w < 2) return null;
  let [r, gr, b] = [top.r / top.w, top.g / top.w, top.b / top.w].map((v) => v / 255);
  // ajusta para um tom legível: saturação e brilho num meio-termo
  const mx = Math.max(r, gr, b), mn = Math.min(r, gr, b);
  const v = Math.min(0.96, Math.max(0.8, mx));
  const s = Math.min(0.85, Math.max(0.55, mx ? (mx - mn) / mx : 0));
  const scale = (x) => (mx === mn ? v : v * (1 - s * (mx - x) / (mx - mn)));
  [r, gr, b] = [r, gr, b].map(scale);
  return `#${[r, gr, b].map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255).toString(16).padStart(2, '0')).join('')}`;
}

// ---------------------------------------------------------------------
//  Imagem de compartilhamento (1200×630): aparece quando o link do projeto
//  é mandado no WhatsApp, LinkedIn, X… Capa à direita, nome do projeto em
//  destaque e a cor do projeto no brilho. Gerada aqui (o navegador abre WebP).
// ---------------------------------------------------------------------
export async function shareCard({ title, site = '', cover = '', color = '' }) {
  const W = 1200, H = 630;
  const c = document.createElement('canvas');
  c.width = W; c.height = H;
  const g = c.getContext('2d');
  const accent = /^#[0-9a-f]{6}$/i.test(color) ? color : '#2f7bff';
  g.fillStyle = '#01040c';
  g.fillRect(0, 0, W, H);

  // capa ocupando a direita, recortada para preencher
  if (cover) {
    try {
      const img = await loadImage(cover);
      const bx = 430, bw = W - bx;
      const k = Math.max(bw / img.naturalWidth, H / img.naturalHeight);
      const w = img.naturalWidth * k, h = img.naturalHeight * k;
      g.drawImage(img, bx + (bw - w) / 2, (H - h) / 2, w, h);
    } catch { /* sem capa: fica só o fundo */ }
  }
  // degradê do fundo sobre a capa (o texto fica legível) + brilho na cor do projeto
  const fade = g.createLinearGradient(380, 0, 900, 0);
  fade.addColorStop(0, '#01040c');
  fade.addColorStop(1, 'rgba(1,4,12,0)');
  g.fillStyle = fade;
  g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(140, H - 40, 10, 140, H - 40, 520);
  glow.addColorStop(0, `${accent}66`);
  glow.addColorStop(1, `${accent}00`);
  g.fillStyle = glow;
  g.fillRect(0, 0, W, H);

  const font = getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim() || 'system-ui, sans-serif';
  // nome do site (pequeno, na cor do projeto)
  g.fillStyle = accent;
  g.font = `600 26px ${font}`;
  g.textBaseline = 'top';
  g.fillText((site || 'Portfólio').toUpperCase(), 72, 72);
  // nome do projeto: até 3 linhas, diminui se for longo
  g.fillStyle = '#ffffff';
  let size = 76;
  let lines = [];
  const wrap = (text, max) => {
    const words = text.split(/\s+/);
    const out = [];
    let line = '';
    for (const w of words) {
      const t = line ? `${line} ${w}` : w;
      if (g.measureText(t).width > max && line) { out.push(line); line = w; } else line = t;
    }
    if (line) out.push(line);
    return out;
  };
  for (; ; size -= 6) {
    g.font = `700 ${size}px ${font}`;
    lines = wrap(title || 'Projeto', 600);
    if (lines.length <= 3 || size <= 40) break;
  }
  if (lines.length > 3) { lines = lines.slice(0, 3); lines[2] = `${lines[2].replace(/\s+\S*$/, '')}…`; }
  const lh = size * 1.12;
  const y0 = H - 90 - lines.length * lh;
  lines.forEach((l, i) => g.fillText(l, 72, y0 + i * lh));
  // traço na cor do projeto
  g.fillStyle = accent;
  g.fillRect(72, H - 70, 96, 6);

  const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.86));
  return new File([blob], 'compartilhar.jpg', { type: 'image/jpeg' });
}

// ---------------------------------------------------------------------
//  Certificado para a IA: a 1ª página de um PDF (ou a imagem) em JPEG
// ---------------------------------------------------------------------
const PDFJS = 'https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build';
export async function certificateImage(src) {
  const isPdf = /\.pdf(\?|#|$)/i.test(src) || src.startsWith('data:application/pdf');
  if (!isPdf) return aiThumb(src, 1400);
  const pdfjs = await import(`${PDFJS}/pdf.min.mjs`);
  pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS}/pdf.worker.min.mjs`;
  const doc = await pdfjs.getDocument({ url: src.split('#')[0] }).promise;
  try {
    const page = await doc.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: Math.min(3, 1400 / Math.max(base.width, base.height)) });
    const c = document.createElement('canvas');
    c.width = Math.round(viewport.width);
    c.height = Math.round(viewport.height);
    const g = c.getContext('2d');
    g.fillStyle = '#fff';
    g.fillRect(0, 0, c.width, c.height);
    await page.render({ canvasContext: g, viewport }).promise;
    return c.toDataURL('image/jpeg', 0.85);
  } finally {
    doc.destroy();
  }
}

// ---------------------------------------------------------------------
//  Carrossel para os posts (1080×1350, JPEG — o Instagram só aceita JPEG):
//  capa com o nome do projeto → imagens da galeria → "veja o projeto".
//  slides: a sequência escolhida na Divulgação, em ordem, com itens
//  { kind: 'capa' } | { kind: 'foto', src, caption } | { kind: 'final' }.
//  Sem slides: capa + até 8 imagens + final (o padrão ao criar os posts).
// ---------------------------------------------------------------------
export async function postSlides({ title, site = '', url = '', color = '', cover = '', images = [], slides = null }) {
  const plan = slides || [{ kind: 'capa' }, ...images.slice(0, 8).map((it) => ({ kind: 'foto', ...it })), { kind: 'final' }];
  const swipe = plan.length > 1; // "Arraste para ver" só faz sentido em carrossel
  const W = 1080, H = 1350;
  const accent = /^#[0-9a-f]{6}$/i.test(color) ? color : '#2f7bff';
  const font = getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim() || 'system-ui, sans-serif';
  const canvas = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return [c, c.getContext('2d')]; };
  const toFile = (c, i) => new Promise((r) => c.toBlob((b) => r(new File([b], `slide-${i}.jpg`, { type: 'image/jpeg' })), 'image/jpeg', 0.88));
  const coverFit = (g, img, x, y, w, h) => {
    const k = Math.max(w / img.naturalWidth, h / img.naturalHeight);
    g.drawImage(img, x + (w - img.naturalWidth * k) / 2, y + (h - img.naturalHeight * k) / 2, img.naturalWidth * k, img.naturalHeight * k);
  };
  const wrap = (g, text, max) => {
    const out = []; let line = '';
    for (const w of String(text).split(/\s+/)) {
      const t = line ? `${line} ${w}` : w;
      if (g.measureText(t).width > max && line) { out.push(line); line = w; } else line = t;
    }
    if (line) out.push(line);
    return out;
  };
  const files = [];

  // capa com o nome do projeto
  async function drawCapa() {
    const [c, g] = canvas();
    g.fillStyle = '#01040c'; g.fillRect(0, 0, W, H);
    // a capa vai até 74% da altura e o degradê termina exatamente ali (sem emenda)
    if (cover) { try { g.save(); g.beginPath(); g.rect(0, 0, W, H * 0.74); g.clip(); coverFit(g, await loadImage(cover), 0, 0, W, H * 0.74); g.restore(); } catch { /* sem capa */ } }
    const fade = g.createLinearGradient(0, H * 0.36, 0, H * 0.74);
    fade.addColorStop(0, 'rgba(1,4,12,0)'); fade.addColorStop(1, '#01040c');
    g.fillStyle = fade; g.fillRect(0, 0, W, H);
    const glow = g.createRadialGradient(W * 0.15, H, 10, W * 0.15, H, 760);
    glow.addColorStop(0, `${accent}66`); glow.addColorStop(1, `${accent}00`);
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    g.textBaseline = 'top';
    g.fillStyle = accent; g.font = `600 30px ${font}`;
    g.fillText((site || 'Portfólio').toUpperCase(), 80, H - 470);
    let size = 96, lines;
    for (; ; size -= 6) { g.font = `700 ${size}px ${font}`; lines = wrap(g, title || 'Projeto', W - 160); if (lines.length <= 3 || size <= 52) break; }
    lines = lines.slice(0, 3);
    g.fillStyle = '#fff';
    lines.forEach((l, i) => g.fillText(l, 80, H - 420 + i * size * 1.1));
    g.fillStyle = accent; g.fillRect(80, H - 110, 110, 7);
    if (swipe) {
      g.fillStyle = 'rgba(255,255,255,.7)'; g.font = `500 28px ${font}`;
      g.fillText('Arraste para ver →', W - 80 - g.measureText('Arraste para ver →').width, H - 122);
    }
    files.push(await toFile(c, files.length + 1));
  }

  // imagem do projeto: inteira sobre um fundo desfocado dela mesma
  async function drawFoto(it) {
    let img;
    try { img = await loadImage(it.src); } catch { return; }
    const [c, g] = canvas();
    g.fillStyle = '#01040c'; g.fillRect(0, 0, W, H);
    g.filter = 'blur(48px) brightness(.45) saturate(1.2)';
    coverFit(g, img, -80, -80, W + 160, H + 160);
    g.filter = 'none';
    const pad = 64, capH = it.caption ? 150 : 0;
    const k = Math.min((W - pad * 2) / img.naturalWidth, (H - pad * 2 - capH) / img.naturalHeight);
    const w = img.naturalWidth * k, h = img.naturalHeight * k;
    const x = (W - w) / 2, y = (H - capH - h) / 2;
    g.save();
    g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 40; g.shadowOffsetY = 16;
    g.beginPath(); g.roundRect(x, y, w, h, 18); g.fillStyle = '#000'; g.fill();
    g.restore();
    g.save(); g.beginPath(); g.roundRect(x, y, w, h, 18); g.clip(); g.drawImage(img, x, y, w, h); g.restore();
    if (it.caption) {
      g.fillStyle = '#fff'; g.font = `600 40px ${font}`; g.textBaseline = 'top';
      const l = wrap(g, it.caption, W - 160).slice(0, 2);
      l.forEach((t, i) => g.fillText(t, (W - g.measureText(t).width) / 2, H - capH - 10 + i * 50));
    }
    files.push(await toFile(c, files.length + 1));
  }

  // final: chamada para o projeto completo
  async function drawFinal() {
    const [c, g] = canvas();
    const bg = g.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#01040c'); bg.addColorStop(1, '#071430');
    g.fillStyle = bg; g.fillRect(0, 0, W, H);
    const glow = g.createRadialGradient(W / 2, H / 2, 10, W / 2, H / 2, 640);
    glow.addColorStop(0, `${accent}55`); glow.addColorStop(1, `${accent}00`);
    g.fillStyle = glow; g.fillRect(0, 0, W, H);
    g.textBaseline = 'top'; g.fillStyle = '#fff';
    g.font = `700 76px ${font}`;
    const head = wrap(g, 'Veja o projeto completo', W - 200);
    head.forEach((t, i) => g.fillText(t, (W - g.measureText(t).width) / 2, H / 2 - 150 + i * 86));
    const host = url.replace(/^https?:\/\//, '').replace(/\/$/, '');
    g.fillStyle = accent; g.font = `600 38px ${font}`;
    g.fillText(host, (W - g.measureText(host).width) / 2, H / 2 + 60);
    g.fillStyle = 'rgba(255,255,255,.7)'; g.font = `500 30px ${font}`;
    const s = site || '';
    g.fillText(s, (W - g.measureText(s).width) / 2, H - 140);
    files.push(await toFile(c, files.length + 1));
  }

  for (const it of plan.slice(0, 10)) {
    const n = files.length;
    if (it.kind === 'capa') await drawCapa();
    else if (it.kind === 'final') await drawFinal();
    else await drawFoto(it);
    if (files.length > n) files[n].slide = it; // de qual item veio (uma imagem que não abriu fica de fora)
  }
  return files;
}
