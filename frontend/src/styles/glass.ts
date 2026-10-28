// Padrão "vidro" das telas (Enviar catálogo, venda manual, parceiros): linha translúcida suave,
// fundo levemente transparente e desfoque. Usa a cor de contraste do tema (white = tinta escura
// no modo claro), então vale nos dois temas.

/** Bloco/cartão: listas, grupos de opções, resumos. */
export const GLASS_CARD = 'rounded-xl border border-white/[0.06] bg-white/[0.025] backdrop-blur-md';
/** Cartão marcado (item selecionado). */
export const GLASS_CARD_SELECTED = 'rounded-xl border border-primary/30 bg-primary/[0.06] backdrop-blur-md';
/** Cartão clicável (realce ao passar o mouse). */
export const GLASS_CARD_INTERACTIVE = `${GLASS_CARD} transition-colors hover:border-white/[0.12] hover:bg-white/[0.04]`;
/** Campo que envolve um input (label com ícone + input sem borda). */
export const GLASS_FIELD =
  'rounded-xl border border-white/[0.06] bg-white/[0.025] backdrop-blur-md transition-colors hover:border-white/[0.12] focus-within:border-primary/40';
/** Input/select direto (sem wrapper). */
export const GLASS_INPUT =
  'rounded-xl border border-white/[0.06] bg-white/[0.025] transition-colors hover:border-white/[0.12] focus:border-primary/40 focus:outline-none';
/** Cor das divisórias (border-b, border-t, border-l...). */
export const GLASS_DIVIDER = 'border-white/[0.06]';
/** Fundo dos modais: o mesmo escuro da página, sem o tom azulado do surface. */
export const MODAL_BG = 'bg-background';
/**
 * Menus e listas suspensas: vidro opaco (95% + desfoque forte). Dá a sensação de vidro sem
 * deixar o que está atrás atrapalhar a leitura.
 */
export const GLASS_POPOVER = 'bg-surface-raised/95 backdrop-blur-xl shadow-elevated ring-1 ring-white/[0.08]';
