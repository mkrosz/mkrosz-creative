// =====================================================================
//  CHANGELOG.md montado a partir do histórico do git (Action "Versão").
//  Commit cujo título começa com "vX.Y.Z:" marca uma versão; os commits
//  entre uma versão e outra entram como itens dela.
//
//    node scripts/changelog.mjs                → reescreve CHANGELOG.md
//    node scripts/changelog.mjs --notes v1.8.0 → só o texto dessa versão
//                                                (vira a nota da Release)
// =====================================================================
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const VERSION = /^v(\d+\.\d+\.\d+)\s*[:—-]\s*(.*)$/;
const IGNORE = /^(changelog:|Merge (branch|pull request))/i;

export function sections() {
  const log = execFileSync('git', ['log', '--reverse', '--date=short', '--format=%H%x1f%ad%x1f%s'], { encoding: 'utf8' });
  const out = [];
  let pending = [];
  for (const line of log.split('\n').filter(Boolean)) {
    const [hash, date, subject] = line.split('\x1f');
    if (IGNORE.test(subject)) continue;
    const m = subject.match(VERSION);
    if (m) {
      out.push({ version: `v${m[1]}`, date, title: m[2].trim(), items: pending, hash });
      pending = [];
    } else {
      pending.push(subject.replace(/\s*\[skip ci\]\s*/i, '').trim());
    }
  }
  return { released: out.reverse(), unreleased: pending.reverse() };
}

const bullet = (s) => `- ${s}`;
const sectionText = (s) => [s.title ? `**${s.title}**` : '', ...s.items.slice().reverse().map(bullet)].filter(Boolean).join('\n');

export function notesFor(version) {
  const s = sections().released.find((x) => x.version === version);
  return s ? sectionText(s) : '';
}

export function changelog() {
  const { released, unreleased } = sections();
  const parts = ['# Histórico de versões', '', 'Gerado sozinho pela Action "Versão" a cada commit com título `vX.Y.Z: …`. Não precisa editar à mão.', ''];
  if (unreleased.length) parts.push('## Ainda sem versão', '', ...unreleased.map(bullet), '');
  for (const s of released) parts.push(`## ${s.version} — ${s.date}`, '', sectionText(s), '');
  return parts.join('\n');
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('scripts/changelog.mjs')) {
  const i = process.argv.indexOf('--notes');
  if (i > -1) process.stdout.write(notesFor(process.argv[i + 1]) || '');
  else { writeFileSync('CHANGELOG.md', changelog()); console.log('CHANGELOG.md atualizado.'); }
}
