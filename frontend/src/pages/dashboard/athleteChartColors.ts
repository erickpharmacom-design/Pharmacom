// Paleta dos gráficos de parceiros: azul da marca primeiro, depois neutros e cores de status.
// Valores por tema em global.css (--chart-*). Aplicar via style ({ fill }, { stroke }, { backgroundColor }),
// porque atributos SVG (fill="...") não resolvem var().
export const ATHLETE_CHART_COLORS = [1, 2, 3, 4, 5, 6, 7].map((index) => `rgb(var(--chart-${index}))`);
export const ATHLETE_CHART_OTHERS_COLOR = 'rgb(var(--chart-other))';
