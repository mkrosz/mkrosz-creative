// =====================================================================
//  Compara as notas do Lighthouse (Action "Desempenho") com as da última
//  vez. Lê os relatórios .lighthouse/run-*.json (3 rodadas: usa a mediana,
//  porque a nota de desempenho varia um pouco de uma rodada para outra) e
//  guarda as notas em .lighthouse/last.json para a próxima comparação.
//
//  Avisa no painel: "Alertas" se alguma nota caiu 5 pontos ou mais ou ficou
//  abaixo de 80; "Sistema" se as notas mudaram, só para registro.
// =====================================================================
import { readFileSync, writeFileSync, readdirSync, existsSync, appendFileSync } from 'node:fs';
import { notify } from './notify.mjs';

const DIR = '.lighthouse';
const NAMES = { performance: 'Desempenho', accessibility: 'Acessibilidade', 'best-practices': 'Boas práticas', seo: 'SEO' };
const DROP = 5;
const LOW = 80;

const median = (xs) => { const s = [...xs].sort((a, b) => a - b); return s[Math.floor(s.length / 2)]; };

const runs = readdirSync(DIR).filter((f) => /^run-\d+\.json$/.test(f)).map((f) => JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')));
if (!runs.length) throw new Error('Nenhum relatório do Lighthouse encontrado.');
const now = {};
for (const key of Object.keys(NAMES)) {
  const xs = runs.map((r) => r.categories?.[key]?.score).filter((x) => typeof x === 'number').map((x) => Math.round(x * 100));
  if (xs.length) now[key] = median(xs);
}
const before = existsSync(`${DIR}/last.json`) ? JSON.parse(readFileSync(`${DIR}/last.json`, 'utf8')) : null;
writeFileSync(`${DIR}/last.json`, JSON.stringify(now));

const line = (k) => {
  const diff = before?.[k] != null ? now[k] - before[k] : null;
  return `${NAMES[k]}: ${now[k]}${diff ? ` (${diff > 0 ? '+' : ''}${diff})` : ''}`;
};
const text = Object.keys(now).map(line).join('\n');
console.log(text);
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `### Lighthouse (celular, mediana de ${runs.length})\n\n| Categoria | Nota | Antes |\n|---|---|---|\n${Object.keys(now).map((k) => `| ${NAMES[k]} | ${now[k]} | ${before?.[k] ?? '—'} |`).join('\n')}\n`);
}

const dropped = Object.keys(now).filter((k) => before?.[k] != null && before[k] - now[k] >= DROP);
const low = Object.keys(now).filter((k) => now[k] < LOW && !(before?.[k] != null && before[k] < LOW)); // só avisa ao cair abaixo, não toda vez
const changed = !before || Object.keys(now).some((k) => now[k] !== before[k]);
const link = process.env.GITHUB_RUN_URL || '';
const commit = process.env.COMMIT_TITLE ? `\nDepois de: ${process.env.COMMIT_TITLE}` : '';

if (dropped.length || low.length) {
  const what = [...new Set([...dropped, ...low])].map((k) => NAMES[k]).join(', ');
  const title = dropped.length ? `Lighthouse: ${what} piorou` : `Lighthouse: ${what} abaixo de ${LOW}`;
  await notify({ level: 'alerta', title, body: `${text}${commit}\nAbra o relatório da Action para ver o que pesou.`, link, source: 'lighthouse' });
} else if (changed) {
  await notify({ level: 'sistema', title: before ? 'Lighthouse: notas do site mudaram' : 'Lighthouse: primeiras notas do site', body: `${text}${commit}`, link, source: 'lighthouse' });
} else {
  console.log('Notas iguais às da última vez: sem notificação.');
}
