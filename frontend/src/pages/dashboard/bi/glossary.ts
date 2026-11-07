// Explicações dos indicadores (ícone "i"). Um termo, um texto: a mesma métrica explica
// igual em todas as abas. Parágrafos separados por linha em branco.

const CMV_TODAY = 'Usa o custo cadastrado hoje em cada produto, não o custo da época da venda: se o custo mudar, os meses anteriores mudam junto.';

export const INFO = {
  // ─── Dinheiro ───────────────────────────────────────────────────────────────
  revenue:
    'Tudo o que os clientes pagaram nos pedidos pagos: produtos (já com desconto) + frete + seguro.\n\nÉ o valor que entra no caixa. Ainda não tira o custo dos produtos, etiquetas, taxas da maquininha nem impostos.',
  netRevenue:
    'Quanto entrou só pelos produtos: preço dos produtos − descontos.\n\nFrete e seguro ficam de fora, porque só repassam um custo. Impostos e taxas ainda não foram descontados.',
  discounts:
    'Soma dos descontos dados nos pedidos pagos.\n\nO percentual mostra quanto do valor cheio dos produtos deixou de ser cobrado.',
  cmv: `CMV é o custo da mercadoria vendida: quantidade vendida × custo de cada produto. É quanto custaram os produtos que saíram.\n\n${CMV_TODAY}`,
  grossProfit:
    'O que sobra das vendas depois de pagar os produtos: receita líquida − CMV.\n\nAinda não tira etiquetas do Melhor Envio, taxas da maquininha, comissões, impostos nem despesas fixas. O lucro de verdade é menor que este número.',
  grossMargin: `Quanto de cada R$ 100 de receita líquida sobra depois do custo dos produtos: lucro bruto ÷ receita líquida.\n\nEx.: 55% = a cada R$ 100 vendidos em produtos, R$ 55 sobram e R$ 45 pagaram os próprios produtos. ${CMV_TODAY}`,
  avgTicket: 'Valor médio de um pedido pago: faturamento ÷ pedidos pagos.\n\nSobe quando cada cliente leva mais (ou produtos mais caros) por pedido.',
  shippingInsurance:
    'Frete e seguro cobrados dos clientes nos pedidos pagos. Já estão somados no faturamento.\n\nNão é o que a empresa pagou nas etiquetas do Melhor Envio.',
  // ─── Demonstrativo de resultado (DRE) ───────────────────────────────────────
  dre:
    'Demonstrativo de resultado gerencial do período, por competência: da receita bruta até o resultado.\n\nDespesas lançadas em Despesas entram no mês da competência. Compra de estoque e retirada de sócios não entram: a compra vira CMV quando o produto é vendido.',
  dreGrossRevenue:
    'Tudo o que foi vendido no período antes dos descontos: produtos + frete + seguro, dos pedidos pagos e dos que depois foram estornados.\n\nPor isso é maior que o "Faturamento bruto" do topo, que já vem com desconto e sem estornos.',
  dreTaxes:
    'Mês com DAS lançado em Despesas (categoria Impostos): usa o valor lançado.\n\nSem lançamento: (receita bruta − devoluções − descontos) × a alíquota informada para o mês, como estimativa.',
  dreRefunds: 'Pedidos pagos e depois estornados no AbacatePay, no mês em que foram vendidos.\n\nDevoluções acertadas fora do AbacatePay não aparecem aqui.',
  dreNetRevenue:
    'Receita bruta − impostos − devoluções − descontos.\n\nInclui frete e seguro cobrados. Por isso é diferente da "Receita líquida" do topo, que conta só os produtos e não tira impostos.',
  dreGrossProfit: 'Receita líquida − CMV − perdas de estoque.',
  dreCmv: 'Custo gravado em cada item vendido, pelo custo da compra de onde a mercadoria saiu (a mais antiga primeiro). Mudar o custo do produto não muda vendas passadas.',
  dreCmvExtra: 'Perdas, avarias e ajustes de saída do estoque, pelo custo das compras de onde saíram.',
  dreEbitda: 'Lucro bruto − despesas operacionais. A margem EBITDA é o EBITDA ÷ receita líquida.',
  dreFinancial: 'Tarifas bancárias e juros pagos, lançados em Despesas na categoria Financeiro.',
  dreContribution: '(Receita líquida − CMV − despesas variáveis) ÷ receita bruta. Despesas variáveis: as lançadas como variáveis, etiquetas e pagamentos a parceiros.',
  dreBreakEven: 'Receita bruta que cobre as despesas fixas do mês: despesas fixas ÷ margem de contribuição.',
  dreMer: 'Receita bruta ÷ marketing (inclui pagamentos a parceiros). Quanto entra de receita para cada R$ 1 em marketing.',
  dreCac: 'Custo de aquisição ÷ clientes novos no período. Custo de aquisição: marketing marcado como aquisição + pagamentos a parceiros.',
  dreOperatingExpenses:
    'Despesas operacionais (OPEX) da competência: marketing (com pagamentos a parceiros), comercial, operacional (com etiquetas do Melhor Envio) e administrativo.',
  dreOperatingResult:
    'EBITDA − despesas financeiras (tarifas e juros).\n\nNegativo (em vermelho) quando as despesas passam do lucro bruto.',
  dreTaxRate:
    'Alíquota efetiva de impostos de cada mês, a mesma do DAS. O painel aplica no mês escolhido.\n\nMês sem alíquota usa a do último mês informado (aparece como estimada, em amarelo).',
  paidOrders: 'Pedidos com pagamento confirmado.\n\nPedidos aguardando pagamento, cancelados ou estornados não entram.',

  // ─── Visão executiva ────────────────────────────────────────────────────────
  revenueMonth: (day: number, month: string) =>
    `Tudo o que os clientes pagaram nos pedidos pagos de 1 a ${day} de ${month}: produtos (já com desconto) + frete + seguro.\n\nA comparação usa os mesmos dias do mês anterior (1 a ${day}), para não comparar mês incompleto com mês fechado.`,
  goal: 'Quanto do faturamento do mês já cobre a meta mensal cadastrada.\n\nAbaixo aparece quanto ainda falta para bater a meta.',
  projection:
    'Estimativa de como o mês fecha se o ritmo de vendas por dia continuar igual até o último dia.\n\nÉ só uma previsão: não é dinheiro que já entrou.',
  newClients: 'Clientes que fizeram a primeira compra paga neste mês.\n\nQuem já tinha comprado antes, em qualquer mês, conta como recorrente.',
  partnersMonth:
    'Vendas pagas atribuídas a parceiros (atletas, influenciadores, anúncios, site e afiliados) neste mês.\n\nConversão = aquisições ÷ leads do mês. Passa de 100% quando há vendas de leads cadastrados em meses anteriores ou vinculadas à mão.',

  // ─── Comercial ──────────────────────────────────────────────────────────────
  leader: 'Vendedor com maior faturamento pago no período.\n\nAbaixo, quanto ele vendeu e que parte do total da equipe isso representa.',
  teamVsPrevious: (previous: string) =>
    `Faturamento da equipe comparado com ${previous}, que tem o mesmo número de dias.\n\nVerde = a equipe vendeu mais; vermelho = vendeu menos.`,
  avgPerSeller: 'Faturamento ÷ vendedores que fizeram ao menos uma venda no período.\n\nVendedores sem venda não puxam a média para baixo.',
  activeSellers: 'Vendedores com ao menos uma venda paga no período, de todos os que aparecem no relatório.',
  sellersList:
    'Ranking por faturamento pago no período. Em cada linha: participação no total da equipe, número de vendas, ticket médio e variação contra o período anterior.\n\nO desconto médio por vendedor ainda não vem no relatório.',
  sellerShare: 'Parte do faturamento da equipe que veio deste vendedor no período.',
  sellerSales: 'Pedidos pagos deste vendedor no período.',

  // ─── Parceiros ──────────────────────────────────────────────────────────────
  partnerRevenue:
    'Vendas pagas atribuídas a parceiros (atletas, influenciadores, anúncios, site e afiliados), pela data da venda.\n\nUma venda é atribuída quando o cliente chegou por um parceiro (lead dele) ou foi vinculado à mão.',
  partnerLeads: 'Leads ativos cadastrados no período, contando cada telefone uma vez por parceiro.\n\nLeads desativados não entram.',
  acquisitions: 'Vendas pagas atribuídas a parceiros no período.',
  conversion:
    'Aquisições ÷ leads do período: de cada 100 leads, quantos viraram venda.\n\nPassa de 100% quando há vendas de leads cadastrados em períodos anteriores ou vinculadas à mão.',
  revenuePerLead: 'Receita atribuída ÷ leads recebidos: quanto, em média, cada lead trouxe de venda.',
  partnerResult:
    'Resultado = receita atribuída − CMV dessas vendas − custo do parceiro.\n\nCusto do parceiro: pagamentos concluídos no período, em dinheiro e em produtos (permuta), lançados no cadastro do parceiro.\n\nRetorno = resultado ÷ custo. Ex.: +200% = cada R$ 1 pago ao parceiro voltou R$ 2 de resultado. Sem custo no período, o retorno fica "—".\n\nCAC = custo ÷ clientes novos (clientes cuja primeira compra foi a venda atribuída ao parceiro).\n\nO CMV usa o custo cadastrado hoje em cada produto.',

  // ─── Clientes ───────────────────────────────────────────────────────────────
  buyers: 'Clientes diferentes que fizeram ao menos uma compra paga no período.\n\nQuem comprou várias vezes conta uma vez só.',
  recurringRevenue:
    'Parte do faturamento que veio de clientes que já tinham comprado antes.\n\nQuanto maior, mais as vendas dependem de quem já é cliente.',
  repurchaseRate: 'Clientes com 2 ou mais compras ÷ clientes que compraram.\n\nEx.: 30% = de cada 10 clientes, 3 voltaram a comprar.',
  ltv: 'LTV (valor do cliente no tempo): quanto, em média, cada cliente já gastou somando todas as compras pagas, desde a primeira.',
  frequency: 'Pedidos por cliente: quantas compras pagas, em média, cada cliente fez.',
  rfm:
    'Cada cliente que já comprou recebe um segmento pelo tempo sem comprar e pelo número de pedidos pagos:\n\nFiel: comprou nos últimos 60 dias e tem 3+ pedidos.\nPromissor: últimos 60 dias, 2 pedidos.\nNovo: últimos 60 dias, 1 pedido.\nEm risco: última compra entre 61 e 180 dias.\nPerdido: mais de 180 dias sem comprar.\n\nLucro = receita − CMV de todas as compras (custo cadastrado hoje).',
  abcCurve:
    'Produtos ordenados pela receita dos últimos 90 dias (vendas pagas).\n\nA: os que somam até 80% da receita (os que mais importam).\nB: os seguintes, até 95%.\nC: o resto.\n\nSempre os últimos 90 dias, não muda com o período da tela.',
  purchaseInterval: 'Quantos dias, em média, um cliente leva entre uma compra e a seguinte.\n\nAjuda a saber quando chamar o cliente para recomprar.',
  revenuePerClient: 'Faturamento ÷ clientes que compraram no período.\n\nDiferente do ticket médio: soma todos os pedidos do mesmo cliente.',
  newVsRecurring:
    'Novo: primeira compra paga naquele mês. Recorrente: já tinha comprado antes.\n\nO mês atual ainda está em andamento.',
  topClients:
    'Clientes que mais gastaram no mês atual.\n\nO ranking por período escolhido ainda não vem da API, por isso este fica sempre no mês atual.',

  // ─── Operação ───────────────────────────────────────────────────────────────
  deliveryTime: 'Dias, em média, entre o envio e a entrega, nos pedidos entregues no período.\n\nPedidos ainda em trânsito não entram.',
  shippingPerOrder: 'Frete cobrado dos clientes ÷ pedidos pagos do período.\n\nÉ o que o cliente pagou, não o custo da etiqueta.',
  chargebacks:
    'Disputas e estornos pedidos pelo cliente no cartão ÷ transações do período.\n\nTaxas altas podem levar a bloqueios na maquininha.',
  stockRisk:
    'Produtos que podem faltar.\n\nDemanda = unidades vendidas nos últimos 30 dias. Cobertura = estoque ÷ média de vendas por dia, ou seja, para quantos dias o estoque dá.',

  // ─── Financeiro (gráficos) ──────────────────────────────────────────────────
  marginChart: `Margem bruta de cada mês, calculada com a receita e o custo das mesmas vendas. Uma margem menor não vem do mês estar incompleto.\n\n${CMV_TODAY}`,
  profitChart: `Cada barra é a receita líquida do mês, dividida em custo dos produtos (CMV) e o que sobrou (lucro bruto). Os descontos já estão abatidos.\n\n${CMV_TODAY}`
} as const;
