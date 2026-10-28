# Design system — Pharmacom HUB

Referência visual: a tela de Produtos (`frontend/src/pages/products/ProductsPage.tsx` + `ProductList.tsx`).
Objetivo: limpo, minimalista, **quanto menos caixa melhor**, 100% responsivo (celular 360px+ e desktop).

## Paleta (do logo da Pharmacom) — classes Tailwind

| Papel | Classe | Valor |
|---|---|---|
| Fundo da página | `bg-background` | `#070B11` |
| Superfície (só painéis abertos: modal, drawer, menu, campo) | `bg-surface` / `bg-surface-raised` | `#0E1520` / `#131C29` |
| Linha fina (divisores) | `border-line` / `bg-line` | `#1A2330` |
| Texto principal | `text-text-primary` | `#E6ECF2` |
| Texto secundário | `text-text-secondary` | `#8A97A8` |
| Texto apagado (códigos, dicas) | `text-text-muted` | `#5D6878` |
| Acento único (ação principal, ativo, foco) | `text-primary` / `bg-primary` | `#1FA8FF` |
| Status | `text-ok` / `text-warn` / `text-danger` (e `bg-*/10` para fundos) | verde / âmbar / vermelho |

Cor só comunica: ação principal, item ativo, status. Nada de gradientes, brilhos (`shadow-[...glow]`, `glow-*`), cores hex soltas (`text-[#9fb2ca]`, `bg-[#101827]`...) — troque pelos tokens acima.

## Tipografia

- Fonte única: IBM Plex Sans (já global). Números de preço/quantidade: `tabular-nums`.
- Título da página: use `<PageHeader>` (já estilizado).
- Título de seção: `text-[15px] font-semibold text-text-primary`; subtítulo `text-[13px] text-text-secondary`.
- Rótulos e cabeçalhos de coluna: **frase normal**, `text-[12.5px]` ou `text-[13px] text-text-secondary`.
  **Proibido** `uppercase` + `tracking-[...]` em rótulos (era o padrão antigo — remover).
- Valor de destaque (KPI): `text-2xl font-semibold tabular-nums text-text-primary` com rótulo pequeno acima/abaixo em `text-text-secondary`.

## Sem caixas — regras

1. Página e seções **não** têm borda nem fundo. Separe por espaço (`space-y-6`/`gap-6`) e, quando preciso, por **uma** linha fina (`border-t border-line` ou `border-b border-line`).
2. Listas: linhas separadas por `border-b border-line` (sem cantos arredondados na linha), sem card por item. Nada de zebra.
3. KPIs/indicadores: números em linha (grid sem borda), separados por espaço ou por `border-l border-line` entre colunas no desktop — **não** um card com borda por número.
4. Nunca caixa dentro de caixa. Se um bloco já está dentro de um painel (modal/drawer), ele não ganha outra borda.
5. Superfície com fundo (`bg-surface`, `bg-white/[0.045]`) só para: campos de formulário, modais/drawers/menus, chips/segmentos ativos, alertas.
6. Alertas/erros: texto colorido simples (`text-sm text-danger`) ou, se precisar de destaque, `rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger` — sem borda.
7. Bordas arredondadas: `rounded-lg` (campos, botões, chips), `rounded-xl` (modais/menus). Não usar `rounded-2xl`/`rounded-3xl` em blocos de conteúdo.
8. Sombras: só em camadas flutuantes (`shadow-elevated` em menu/modal). Nada de `shadow-card`/sombra em conteúdo. Sem `hover:-translate-y-*`.

## Componentes compartilhados (use em vez de classes soltas)

- `Button` (`@/components/ui/Button`): `variant="primary" | "secondary" | "ghost" | "danger"`, `size="sm" | "md"`, `iconOnly` (+ `aria-label`). **Um** botão primary por tela/painel (a ação principal).
- `PageHeader` (título, descrição, `action`), `SectionCard` (agora é seção aberta, sem caixa), `FilterBar` (busca + atualizar + filtros), `SearchInput`, `RefreshButton`.
- `DataTable`: já sem caixa; no celular vira lista (1ª coluna = título). Ponha a coluna mais importante (nome) **primeiro**.
- Menu de ações por linha: `@radix-ui/react-dropdown-menu` como em `ProductList.tsx` (`RowMenu`).
- Campo de formulário: `h-10 w-full rounded-lg bg-white/[0.045] px-3 text-sm text-text-primary placeholder:text-text-muted transition-colors hover:bg-white/[0.07] focus:outline-none focus:ring-1 focus:ring-primary/60`.
  Rótulo do campo: `text-[13px] text-text-secondary` (frase normal, sem caixa alta).
- Segmentado/abas: botões `h-8 rounded-md px-3 text-[13px]`, ativo `bg-white/[0.08] font-medium text-text-primary`, inativo `text-text-secondary hover:text-text-primary`, dentro de `role="radiogroup"`/`tablist`.
- Status (badge): texto colorido com ponto, ex. `inline-flex items-center gap-1.5 text-[13px] text-ok` + `<span className="h-1.5 w-1.5 rounded-full bg-ok" />` — sem borda, sem fundo.

## Responsivo

- Celular primeiro: 1 coluna, ação principal com largura total (`w-full sm:w-auto`), alvos de toque ≥ 40px.
- Desktop: o conteúdo já fica em `max-w-[1400px]` alinhado à esquerda (AppLayout). Grids de 2–4 colunas a partir de `md`/`lg`.
- Sem rolagem horizontal da página. Tabelas largas: lista no celular (DataTable já faz) ou colunas secundárias escondidas (`hidden md:block`).
- Respeitar `prefers-reduced-motion` (global). Movimento só em resposta à ação do usuário.

## Texto

Português, frase normal, voz ativa. O botão diz o que faz ("Salvar produto", não "Enviar"). Erro diz o que houve e como resolver. Estado vazio convida a agir.

## Temas (claro e escuro)

- Cada token de cor é uma variável CSS por tema (`:root` = escuro, `:root[data-theme='light']` = claro) em `frontend/src/styles/global.css`; o Tailwind lê com `rgb(var(--c-*) / alpha)`. **Use sempre os tokens** — nunca hex nem `text-white` para texto.
- `bg-white/[x]` é a sobreposição de contraste do tema: branco no escuro, tinta escura no claro. Branco literal (ex.: bolinha de interruptor): `bg-[#fff]`.
- Texto sobre o botão principal: `text-on-primary`; hover: `bg-primary-hover`.
- No claro, o azul de texto/ação é `#0077CC` (4,7:1 em branco), como o azul do sistema da Apple; o logo usa `currentColor` (`BrandLogo`).
- Cores de série de gráfico: `rgb(var(--chart-1…7))`, aplicadas via `style` (atributos SVG não resolvem `var()`); traços/áreas via `fill-*`/`stroke-*`.
- Cores Tailwind fora da paleta (ex.: `text-sky-300`) precisam da variante clara: `text-sky-700 dark:text-sky-300`.
- Tema salvo em `localStorage` (`pharmacom_theme`); sem escolha ainda, começa pelo tema do sistema. `index.html` aplica antes da primeira pintura. Botão `ThemeToggle` (sol no claro, lua no escuro; clicar alterna) no menu lateral e na folha "Mais".

## Menu lateral (desktop)

- Fechado por padrão: faixa de ícones de 72px. Abre (240px) ao passar o mouse ou navegar pelo teclado, por cima do conteúdo, sem empurrar a página.

## Celular (padrões do iOS)

- Título grande da página (`PageHeader`, 34px negrito) que vira título pequeno na barra do topo ao rolar (`AppTopbar` observa `data-large-title`).
- Barra de abas inferior com material translúcido, 4 destinos + "Mais"; "Mais" abre uma folha com listas agrupadas (como Ajustes), que fecha arrastando para baixo.
- Modais são folhas com alça no celular; ação de fechar visível ("OK"/X).
- Alvos de toque ≥ 44px; campos com 16px no celular (Safari não dá zoom); feedback ao pressionar (sem hover em telas de toque).
- Áreas seguras: `env(safe-area-inset-*)` no topo, na barra de abas e no fim das folhas (`viewport-fit=cover`).
- Instalável na tela de início (manifest + ícones em `public/`).
