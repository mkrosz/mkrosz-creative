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
