// =====================================================================
//  Padrões de texto do portfólio: cada tipo tem um tamanho (em caracteres)
//  e uma estrutura. Os mesmos números ficam na função "assistente"
//  (supabase/functions/assistente/index.ts, PADROES): se mudar aqui, mude lá.
// =====================================================================
export const PADROES = {
  projeto: { min: 220, max: 280, label: 'Descrição do projeto', how: '2 frases: o que é e para quem → o que foi feito e o resultado.' },
  trabalho: { min: 200, max: 260, label: 'Trabalho', how: '2 frases: responsabilidades no cargo → conhecimentos e ferramentas do dia a dia.' },
  curso: { min: 180, max: 240, label: 'Curso', how: '2 frases: o que o curso ensinou → como aplico nos projetos ou no trabalho.' },
  formacao: { min: 200, max: 260, label: 'Formação', how: '2 frases: foco da formação → como aparece nos projetos ou no trabalho.' },
};

// Medidor embaixo do campo: "245 caracteres · padrão 220–280" (verde dentro,
// amarelo fora). kind() diz o tipo atual (na Trajetória ele muda).
export function attachMeter(field, kind) {
  let el = field.parentElement.querySelector('.len-meter');
  if (!el) {
    el = document.createElement('span');
    el.className = 'len-meter';
    el.setAttribute('aria-live', 'polite');
    field.insertAdjacentElement('afterend', el);
  }
  const paint = () => {
    const p = PADROES[kind()] || PADROES.projeto;
    const n = field.value.trim().length;
    const ok = n >= p.min && n <= p.max;
    el.textContent = n ? `${n} caracteres · padrão ${p.min}–${p.max}${ok ? ' ✓' : n < p.min ? ' (curto)' : ' (longo)'}` : `Padrão: ${p.min}–${p.max} caracteres. ${p.how}`;
    el.classList.toggle('is-ok', ok);
    el.classList.toggle('is-off', !!n && !ok);
  };
  field.addEventListener('input', paint);
  paint();
  return paint;
}
