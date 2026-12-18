// Gera as bibliotecas do site em assets/vendor/ (um arquivo minificado cada),
// a partir do node_modules. O site carrega daqui, sem depender de outro site.
// Uso: npm run vendor  (depois de npm install)
import { build } from 'esbuild';

const banner = (name, license) => ({ js: `/* ${name} — ${license}. Gerado por scripts/vendor.mjs; não edite. */` });

await build({
  entryPoints: ['scripts/vendor/gsap.entry.js'],
  outfile: 'assets/vendor/gsap.js',
  bundle: true, format: 'esm', minify: true, target: 'es2020', legalComments: 'none',
  banner: banner('GSAP 3 (gsap, ScrollTrigger, Flip, SplitText)', 'Standard no-charge license, https://gsap.com/standard-license'),
});
console.log('assets/vendor/gsap.js pronto');
