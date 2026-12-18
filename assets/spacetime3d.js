// =====================================================================
//  Fundo do contato — o "tecido do espaço-tempo" — em 3D com Three.js.
//  A mesma cena do spacetime.js (que continua como reserva, sem WebGL), mas
//  desenhada pela placa de vídeo: uma malha de verdade em perspectiva afunda
//  no poço gravitacional (a parte invisível do buraco negro); a malha flui
//  para o poço e pequenas estrelas descem em espiral até sumir no fundo.
//  O poço segue o mouse. No tema claro é o buraco branco: núcleo de luz no
//  fundo e as estrelas sobem dele, para fora.
//  A profundidade do poço é calculada no vertex shader: a malha inteira vai
//  para a placa de vídeo uma vez só e cada quadro manda só meia dúzia de
//  números. Pausa sozinho quando sai da tela ou a aba fica oculta.
// =====================================================================
import {
  WebGLRenderer, Scene, PerspectiveCamera, BufferGeometry, BufferAttribute,
  LineSegments, Points, Mesh, PlaneGeometry, ShaderMaterial, Color, NormalBlending,
} from './vendor/three.js';

const TAU = Math.PI * 2;
// mesmas medidas do spacetime.js (unidades do "mundo")
const SIZE = 12, DEPTH = 14, NEAR = 1.5;
const CAM = 5, FOCAL = 1.1, PITCH = 0.66;
const CP = Math.cos(PITCH), SP = Math.sin(PITCH);
const WELL = `
  uniform vec2 uWell;
  float well(vec2 p) { vec2 d = p - uWell; return max(-4.2, -2.3 / sqrt(dot(d, d) + 0.06)); }
`;

export function createSpacetime(canvas, { reduced = false } = {}) {
  const small = innerWidth < 700;
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setClearColor(0x000000, 0);
  const scene = new Scene();
  // lente equivalente à do 2D: meia altura da tela = 0.5 / FOCAL
  const camera = new PerspectiveCamera((2 * Math.atan(0.5 / FOCAL) * 180) / Math.PI, 1, 0.05, 60);
  camera.position.set(0, CAM, 0);
  camera.rotation.x = -PITCH; // olhando para baixo, para o fundo (-z)

  let w = 0, h = 0;
  let wx = 3, wz = 8.5, twx = 3, twz = 8.5; // centro do poço (suavizado)
  let flow = 0, wk = -1;
  let running = false, visible = false, raf = 0, last = 0;
  const well = (x, z) => Math.max(-4.2, -2.3 / Math.sqrt((x - wx) ** 2 + (z - wz) ** 2 + 0.06));

  const uniforms = {
    uWell: { value: [wx, wz] },
    uFlow: { value: 0 },
    uLine: { value: new Color('#e6efff') },
    uAccent: { value: new Color('#2f7bff') },
    uAccent2: { value: new Color('#00c2ff') },
    uBase: { value: 0.16 },
    uWk: { value: 0 },
    uDpr: { value: 1 },
  };

  // ---- malha ----
  // Cada vértice leva (x, z, linha transversal?, índice da linha). As linhas
  // transversais andam em direção à câmera (em loop); as longitudinais ficam.
  const COLS = small ? 30 : 40, ROWS = 22;
  const TSEG = small ? 80 : 140, LSEG = small ? 60 : 100;
  const zstep = DEPTH / (ROWS - 1);
  const verts = [];
  const push = (x, z, tr, j) => verts.push(x, z, tr, j);
  for (let j = 0; j < ROWS; j++) {
    for (let i = 0; i < TSEG; i++) {
      push(-SIZE + (i / TSEG) * SIZE * 2, 0, 1, j);
      push(-SIZE + ((i + 1) / TSEG) * SIZE * 2, 0, 1, j);
    }
  }
  for (let i = 0; i < COLS; i++) {
    const x = -SIZE + (i * SIZE * 2) / (COLS - 1);
    for (let k = 0; k < LSEG; k++) {
      push(x, NEAR + (k / LSEG) * DEPTH, 0, 0);
      push(x, NEAR + ((k + 1) / LSEG) * DEPTH, 0, 0);
    }
  }
  const gridGeo = new BufferGeometry();
  const gridData = new Float32Array(verts);
  gridGeo.setAttribute('position', new BufferAttribute(new Float32Array(gridData.length / 4 * 3), 3));
  gridGeo.setAttribute('aGrid', new BufferAttribute(gridData, 4));
  const grid = new LineSegments(gridGeo, new ShaderMaterial({
    uniforms, transparent: true, depthTest: false, depthWrite: false, blending: NormalBlending,
    vertexShader: `${WELL}
      uniform float uFlow;
      attribute vec4 aGrid;
      varying float vK; varying float vFade;
      void main() {
        float z = aGrid.z > 0.5 ? ${NEAR.toFixed(2)} + mod(aGrid.w + uFlow, ${ROWS.toFixed(1)}) * ${zstep.toFixed(5)} : aGrid.y;
        float d = well(vec2(aGrid.x, z));
        vK = min(1.0, -d / 3.0);                                     // profundidade (0..1)
        vFade = clamp((${(DEPTH + NEAR).toFixed(2)} - z) / 5.0, 0.0, 1.0); // some ao longe
        gl_Position = projectionMatrix * modelViewMatrix * vec4(aGrid.x, d, -z, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uLine; uniform vec3 uAccent2; uniform float uBase;
      varying float vK; varying float vFade;
      void main() {
        // as paredes do poço brilham em azul; o resto fica discreto
        float a = min(1.0, uBase * vFade * (1.0 + vK * 4.0));
        gl_FragColor = vec4(mix(uLine, uAccent2, smoothstep(0.15, 0.3, vK)), a);
      }`,
  }));
  grid.frustumCulled = false;
  scene.add(grid);

  // ---- o horizonte de eventos no fundo do poço ----
  // Um quadrado virado para a câmera (achatado pela metade, como visto de
  // cima), desenhado no shader: brilho em volta e o horizonte no meio.
  const hole = new Mesh(new PlaneGeometry(2, 2), new ShaderMaterial({
    uniforms, transparent: true, depthTest: false, depthWrite: false,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = position.xy;
        vec4 mv = modelViewMatrix * vec4(0.0, 0.0, 0.0, 1.0);
        // fica no fundo de verdade (mais longe que no 2D): um pouco maior para
        // ter o mesmo tamanho na tela
        mv.xy += position.xy * vec2(1.75, 0.87);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform vec3 uAccent; uniform vec3 uAccent2; uniform float uWk; uniform float uBase;
      varying vec2 vUv;
      void main() {
        float r = length(vUv);                 // 0 no centro, 1 na borda do brilho
        if (r > 1.0) discard;
        // brilho: ciano no meio, azul, depois some (no claro é mais forte: a luz sai do poço)
        vec3 glowC = mix(uAccent2, uAccent, smoothstep(0.14, 0.4, r));
        float glowA = (1.0 - clamp((r - 0.14) / 0.86, 0.0, 1.0)) * ((uBase > 0.15 ? 0.32 : 0.2) + uWk * 0.25);
        // horizonte: preto no escuro; núcleo branco com coroa ciano no claro
        float core = 1.0 - smoothstep(0.17, 0.2, r);
        float ring = smoothstep(0.15, 0.18, r) * (1.0 - smoothstep(0.2, 0.23, r)) * uWk;
        vec3 c = mix(glowC, vec3(uWk), core);
        c = mix(c, uAccent2, ring);
        gl_FragColor = vec4(c, max(glowA, max(core, ring)));
      }`,
  }));
  hole.frustumCulled = false;
  scene.add(hole);

  // ---- estrelas descendo em espiral ----
  // Posições calculadas aqui (como no 2D); cada uma tem um rastro curto de
  // segmentos que vai sumindo e um ponto mais forte na cabeça.
  const MOTES = small ? 40 : 80, TRAIL = 8;
  const motes = Array.from({ length: MOTES }, () => spawn({}, true));
  const trailPos = new Float32Array(MOTES * (TRAIL - 1) * 2 * 3);
  const trailAux = new Float32Array(MOTES * (TRAIL - 1) * 2 * 2); // (alpha, near)
  const trailGeo = new BufferGeometry();
  trailGeo.setAttribute('position', new BufferAttribute(trailPos, 3));
  trailGeo.setAttribute('aAux', new BufferAttribute(trailAux, 2));
  const moteMat = (points) => new ShaderMaterial({
    uniforms, transparent: true, depthTest: false, depthWrite: false,
    vertexShader: `
      uniform float uDpr;
      attribute vec2 aAux;
      varying vec2 vAux;
      void main() {
        vAux = aAux;
        ${points ? 'gl_PointSize = (2.0 + aAux.y * 3.2) * uDpr;' : ''}
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    fragmentShader: `
      uniform vec3 uAccent; uniform vec3 uAccent2;
      varying vec2 vAux;
      void main() {
        ${points ? 'if (length(gl_PointCoord - 0.5) > 0.5) discard;' : ''}
        gl_FragColor = vec4(vAux.y > 0.55 ? uAccent2 : uAccent, vAux.x);
      }`,
  });
  const trails = new LineSegments(trailGeo, moteMat(false));
  trails.frustumCulled = false;
  scene.add(trails);
  const headPos = new Float32Array(MOTES * 3);
  const headAux = new Float32Array(MOTES * 2);
  const headGeo = new BufferGeometry();
  headGeo.setAttribute('position', new BufferAttribute(headPos, 3));
  headGeo.setAttribute('aAux', new BufferAttribute(headAux, 2));
  const heads = new Points(headGeo, moteMat(true));
  heads.frustumCulled = false;
  scene.add(heads);

  function spawn(m, anywhere) {
    m.r = anywhere ? 0.4 + Math.random() * 4.6 : wk > 0.5 ? 0.15 + Math.random() * 0.3 : 4 + Math.random() * 1.5;
    m.a = Math.random() * TAU;
    m.s = 0.6 + Math.random() * 0.8;
    m.trail = [];
    return m;
  }

  let dark = true;
  function readColors() {
    const cs = getComputedStyle(document.documentElement);
    const set = (c, v, fb) => { try { c.setStyle(v || fb); } catch { c.setStyle(fb); } };
    set(uniforms.uLine.value, cs.getPropertyValue('--fg').trim(), '#e6efff');
    set(uniforms.uAccent.value, cs.getPropertyValue('--accent').trim(), '#2f7bff');
    set(uniforms.uAccent2.value, cs.getPropertyValue('--accent-2').trim(), '#00c2ff');
    dark = document.documentElement.dataset.theme !== 'light';
    uniforms.uBase.value = dark ? 0.16 : 0.13;
  }

  function resize() {
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    if (!w || !h) return;
    const dpr = Math.min(devicePixelRatio || 1, small ? 1.5 : 2);
    renderer.setPixelRatio(dpr);
    renderer.setSize(w, h, false);
    uniforms.uDpr.value = dpr;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    // Celular: o poço fica no centro; telas largas: à direita do texto
    twx = wx = w < 760 ? 0 : 3;
    readColors();
    if (!running) draw(0);
  }

  function draw(dt) {
    if (!w || !h) return;
    const target = dark ? 0 : 1;
    wk = wk < 0 || !dt ? target : wk + (target - wk) * Math.min(1, dt * 0.003);
    flow = (flow + dt * 0.00018) % 1;
    wx += (twx - wx) * Math.min(1, dt * 0.006);
    wz += (twz - wz) * Math.min(1, dt * 0.006);
    uniforms.uWell.value[0] = wx;
    uniforms.uWell.value[1] = wz;
    uniforms.uFlow.value = flow;
    uniforms.uWk.value = wk;
    hole.position.set(wx, well(wx, wz), -wz);

    let t = 0, a = 0;
    motes.forEach((m, n) => {
      // órbita mais rápida perto do centro (Kepler) e queda lenta
      m.a += dt * 0.0011 * m.s / Math.pow(Math.max(m.r, 0.15), 1.5);
      m.r -= dt * 0.00012 * m.s * (1 + 0.6 / m.r) * (1 - wk * 2);
      if (m.r < 0.12 || m.r > 5.2) spawn(m);
      const x = wx + Math.cos(m.a) * m.r;
      const z = wz + Math.sin(m.a) * m.r * 1.05;
      const near = Math.max(0, 1 - m.r / 4.4); // mais perto = mais quente
      const alpha = 0.25 + near * 0.6;
      if (z < NEAR) m.trail.length = 0;
      else {
        m.trail.push(x, well(x, z) + 0.02, -z);
        if (m.trail.length > TRAIL * 3) m.trail.splice(0, 3);
      }
      // rastro: segmentos entre pontos seguidos, mais fracos na cauda
      const pts = m.trail.length / 3;
      for (let k = 0; k < TRAIL - 1; k++) {
        const ok = k + 1 < pts;
        for (let e = 0; e < 2; e++) {
          const q = ok ? (k + e) * 3 : 0;
          trailPos[t * 3] = ok ? m.trail[q] : 0;
          trailPos[t * 3 + 1] = ok ? m.trail[q + 1] : 0;
          trailPos[t * 3 + 2] = ok ? m.trail[q + 2] : 0;
          trailAux[t * 2] = ok ? alpha * (0.4 + 0.6 * (k + e) / (pts - 1 || 1)) : 0;
          trailAux[t * 2 + 1] = near;
          t++;
        }
      }
      const hq = (pts - 1) * 3;
      headPos[n * 3] = pts ? m.trail[hq] : 0;
      headPos[n * 3 + 1] = pts ? m.trail[hq + 1] : 0;
      headPos[n * 3 + 2] = pts ? m.trail[hq + 2] : 0;
      headAux[a++] = pts ? alpha : 0;
      headAux[a++] = near;
    });
    trailGeo.attributes.position.needsUpdate = true;
    trailGeo.attributes.aAux.needsUpdate = true;
    headGeo.attributes.position.needsUpdate = true;
    headGeo.attributes.aAux.needsUpdate = true;
    renderer.render(scene, camera);
  }

  function loop(time) {
    if (!running) return;
    const dt = Math.min(48, time - (last || time));
    last = time;
    draw(dt);
    raf = requestAnimationFrame(loop);
  }
  function setRunning(on) {
    if (on === running) return;
    running = on;
    if (on) { last = 0; raf = requestAnimationFrame(loop); }
    else cancelAnimationFrame(raf);
  }

  new IntersectionObserver(([en]) => {
    visible = en.isIntersecting;
    setRunning(visible && !reduced && !document.hidden);
  }).observe(canvas);
  document.addEventListener('visibilitychange', () => setRunning(visible && !reduced && !document.hidden));
  document.addEventListener('themechange', () => { readColors(); if (!running) draw(0); });
  new ResizeObserver(resize).observe(canvas);

  return {
    // (sx, sy) em px do canvas; null = volta ao lugar. O poço "olha" para o
    // cursor: anda só um pouco na direção dele, sem sair da área à direita.
    setPointer(sx, sy) {
      const rx = w < 760 ? 0 : 3, rz = 8.5;
      if (sx == null || w < 760) { twx = rx; twz = rz; return; }
      const H = CAM - well(wx, wz);
      const v = (h * 0.5 - sy) / (FOCAL * h);
      const den = SP - v * CP;
      const z = den > 0.02 ? (H * (CP + v * SP)) / den : NEAR + DEPTH;
      const x = ((sx - w * 0.5) * (z * CP + H * SP)) / (FOCAL * h);
      const LIMIT = 0.9;
      const clamp = (d) => Math.max(-LIMIT, Math.min(LIMIT, d * 0.25));
      twx = rx + clamp(x - rx);
      twz = rz + clamp(z - rz);
    },
  };
}
