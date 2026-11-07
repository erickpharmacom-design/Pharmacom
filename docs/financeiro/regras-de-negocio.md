# Financeiro no HUB — regras de negócio

Data: 2026-11-07 · Status: escopo fechado com o cliente · Origem: planilha `PHC_Painel_Financeiro.xlsx`

Este documento reúne as regras do módulo financeiro do HUB. A planilha PHC (28 abas, dados
demonstrativos) serviu de referência para os indicadores e campos; as decisões abaixo foram
confirmadas com o cliente. Cada regra tem um código (`RN-xx`) usado nas issues de desenvolvimento.

## Sumário

1. [Glossário](#1-glossário)
2. [Permissões](#2-permissões)
3. [Contas financeiras e caixa](#3-contas-financeiras-e-caixa)
4. [Vendas: forma de pagamento, conta e taxa](#4-vendas-forma-de-pagamento-conta-e-taxa)
5. [Fiado (venda a prazo)](#5-fiado-venda-a-prazo)
6. [Despesas](#6-despesas)
7. [Compras, dólar e freteiro](#7-compras-dólar-e-freteiro)
8. [Custo das mercadorias (PEPS)](#8-custo-das-mercadorias-peps)
9. [DRE completa](#9-dre-completa)
10. [Caixa e projeções](#10-caixa-e-projeções)
11. [Orçamento](#11-orçamento)
12. [Análises automáticas](#12-análises-automáticas)
13. [Estoque e reposição](#13-estoque-e-reposição)
14. [Metas e alertas](#14-metas-e-alertas)
15. [Exportação para o contador](#15-exportação-para-o-contador)
16. [Fora do escopo](#16-fora-do-escopo)
17. [Pendências](#17-pendências)
18. [O que já existe hoje no HUB](#18-o-que-já-existe-hoje-no-hub)

---

## 1. Glossário

| Termo | Significado |
|---|---|
| **Competência** | Mês a que um valor pertence no resultado (DRE), independente de quando o dinheiro entrou ou saiu. |
| **Caixa** | Dinheiro efetivamente disponível nas contas, pela data em que entrou ou saiu. |
| **Lançamento** | Registro de uma entrada ou saída de dinheiro (ou da obrigação de pagar/receber). |
| **Baixa** | Registro de que um lançamento foi pago ou recebido: data, conta e valor. |
| **Recorrência** | Modelo de despesa que se repete e gera os lançamentos dos próximos meses. |
| **CMV** | Custo das mercadorias vendidas. |
| **OPEX** | Despesas operacionais (marketing, comercial, operacional, administrativo). |
| **EBITDA** | Lucro bruto − OPEX. |
| **Runway** | Quantos meses o caixa dura no ritmo atual de saída líquida. |
| **PEPS** | "Primeiro que entra, primeiro que sai": a venda consome primeiro o estoque da compra mais antiga. |
| **Freteiro** | Responsável pelo transporte das compras do exterior; cobra um % sobre o valor total da compra. |
| **Proprietário** | Usuário dono do HUB, que define as permissões dos demais. |

---

## 2. Permissões

Hoje o HUB não tem perfis: todo usuário logado vê e faz tudo. O financeiro exige controle por usuário.

- **RN-01** — Cada usuário tem permissões por **área** do HUB. As áreas do financeiro são, no mínimo:
  Caixa, Contas e transferências, Despesas, Contas a receber (fiado), Compras, DRE, Orçamento,
  Metas e configurações financeiras, Exportação contábil.
- **RN-02** — Para cada área, o proprietário escolhe o que o usuário pode fazer: **ver**, **adicionar**,
  **editar**, **remover** e **ver como admin**. "Ver como admin" libera também o que é restrito dentro
  da área (ex.: valores de todos os usuários, histórico completo de alterações).
- **RN-03** — Só o **proprietário** altera permissões. Não há permissão fixa por cargo: o proprietário
  define tudo usuário a usuário.
- **RN-04** — A regra vale no **backend** (a rota recusa sem permissão) e no front (a tela esconde o que
  o usuário não pode ver ou fazer). Esconder no front sem bloquear no backend não basta.
- **RN-05** — Configuração inicial: o proprietário com tudo liberado. Usuários existentes mantêm acesso
  às telas que já usam hoje (vendas, estoque, parceiros, painel), para nada parar de funcionar;
  as áreas novas do financeiro começam fechadas para eles.
- **RN-06** — Decisão do cliente: **somente o proprietário vê o caixa** no início. A Gabriela (CFO)
  lança as despesas todos os dias; o que ela enxerga é definido pelo proprietário nas permissões.
- **RN-07** — Toda criação, edição e remoção no financeiro registra **quem** fez e **quando**.

---

## 3. Contas financeiras e caixa

O HUB já tem as tabelas `finance.accounts` (contas com saldo de abertura) e `finance.transactions`
(entradas e saídas), usadas hoje no pagamento em dinheiro a parceiros. O caixa é construído sobre elas.

- **RN-10** — Contas da empresa: **Mercado Pago** (caixa central), **InfinitePay** e **PicPay**
  (contas de recebimento). Não existe caixa físico (dinheiro em espécie).
- **RN-11** — Cada conta tem **saldo inicial** e **data de abertura**, preenchidos na tela.
  Informado pelo cliente: Mercado Pago com R$ 40.683,02 em 07/11/2026. Saldos das outras contas
  são preenchidos na tela.
- **RN-12** — Saldo da conta = saldo inicial + entradas − saídas, a partir da data de abertura.
  O saldo pode ser consultado em qualquer data.
- **RN-13** — **Transferência entre contas** é um lançamento próprio: sai de uma conta e entra na
  outra no mesmo valor e data. Não é receita nem despesa e não aparece na DRE.
  O cliente transfere quase todos os dias das contas de recebimento para o Mercado Pago (proteção
  contra bloqueio por contestação).
- **RN-14** — Movimentações podem ser **lançadas à mão** ou **importadas do extrato** (CSV/OFX).
  A importação depende dos arquivos de exemplo de cada conta (ver [Pendências](#17-pendências));
  até lá, tudo é manual.
- **RN-15** — Na importação, uma linha do extrato que corresponde a um lançamento existente (mesma
  conta, valor e data próxima) é **conciliada** com ele, sem duplicar. As demais viram lançamentos
  novos para classificar.

---

## 4. Vendas: forma de pagamento, conta e taxa

Hoje toda venda manual é gravada como **"Dinheiro", já paga**, sem informar como o cliente pagou.

- **RN-20** — A venda manual passa a exigir:
  - **forma de pagamento**: Pix, cartão de crédito ou fiado;
  - **conta que recebeu**: Mercado Pago ou InfinitePay (PicPay também disponível);
  - **parcelas**, quando for cartão.
- **RN-21** — A **taxa da forma de pagamento é paga pelo cliente**. O HUB soma a taxa ao valor que o
  cliente paga; o **faturamento registra o valor do pedido, sem a taxa**. A taxa não é receita nem
  despesa da Pharmacom.
  Validado no banco em 2026-11-07, vendas no cartão pela InfinitePay desde 28/07:

  | Parcelas | Cliente pagou a mais |
  |---|---|
  | 1x | 4,38% |
  | 3x | 7,54% |
  | 6x | 10,71% |
  | 12x | 19,99% |

  Pix: sem taxa para o cliente.
- **RN-22** — As taxas ficam numa **tabela configurável** por conta × forma de pagamento × número de
  parcelas (%). A venda manual calcula a taxa por essa tabela. Quando a importação de extrato
  existir, o valor real do extrato prevalece (modelo híbrido).
- **RN-23** — Venda paga (Pix ou cartão) gera automaticamente a **entrada no caixa** da conta
  escolhida, na data do pagamento, pelo valor do pedido.
- **RN-24** — Vendas pelo **link de pagamento** (checkout InfinitePay) também geram a entrada no
  caixa da conta InfinitePay automaticamente, quando o pagamento é confirmado.
- **RN-25** — Estorno ou contestação (chargeback) de uma venda paga gera a **saída correspondente**
  no caixa e a devolução na DRE.

---

## 5. Fiado (venda a prazo)

- **RN-30** — Fiado é uma venda manual com forma de pagamento **fiado** e **data de vencimento**.
  Vencimento único combinado; **sem parcelas, sem juros e sem multa**.
- **RN-31** — O fiado **só entra no faturamento quando for recebido**: competência = data do
  recebimento. Placar, meta do mês, DRE, ranking de vendedores e resultado de parceiros só contam
  o fiado depois de recebido.
- **RN-32** — O **estoque sai na data da venda** (o produto foi entregue). O **CMV** do fiado entra
  na DRE junto com a receita, no mês do recebimento.
- **RN-33** — Enquanto não recebido, o fiado aparece em **Contas a receber**, com situação:
  a vencer, vence hoje, vencido (com dias de atraso).
- **RN-34** — **Receber** um fiado: informar data, conta e valor. Pode haver recebimento parcial;
  o restante continua em aberto até quitar.
- **RN-35** — Uma venda manual já registrada pode ser **marcada como fiado** (com vencimento) para
  corrigir as vendas que foram gravadas como pagas e ainda estão em aberto. Fica registrado
  quem marcou e quando.
- **RN-36** — **Lembrete**: no **dia do vencimento**, o HUB avisa **somente o proprietário** (o
  cliente não recebe mensagem). Canais: WhatsApp (pelo disparo da Hyperflow) e o sino de pontos
  de atenção do HUB, com cliente, valor, data da venda e telefone para ligar.
  Motivo: o proprietário prefere ligar e, muitas vezes, aproveita para fazer uma nova venda.

---

## 6. Despesas

- **RN-40** — **Categorias** (as da planilha):

  | Categoria | Exemplos | Na DRE |
  |---|---|---|
  | Marketing | anúncios, agência, brindes, permutas | OPEX |
  | Comercial | comissões, ferramentas de venda | OPEX |
  | Operacional | embalagens, fretes pagos pela empresa, armazenagem | OPEX |
  | Administrativo | aluguel, salários, pró-labore, contador, sistemas | OPEX |
  | Impostos | DAS e outras guias | Impostos sobre vendas |
  | Financeiro | tarifas bancárias, juros pagos | Despesas financeiras |
  | Compra de estoque | pagamento a fornecedores e freteiro | Não é despesa: vira CMV quando o produto é vendido |
  | Retirada de sócios | distribuição de lucro | Fora do resultado (só caixa) |

- **RN-41** — Campos do lançamento: descrição, categoria, valor, **competência** (mês da DRE),
  **vencimento**, fornecedor/contraparte (opcional), conta de pagamento, situação
  (a pagar / pago), **anexo** (nota ou comprovante, um ou mais arquivos), observação.
- **RN-42** — Cada despesa é marcada como **fixa** ou **variável** (base da margem de contribuição e
  do ponto de equilíbrio) e, quando for de marketing, se é **custo de aquisição de clientes**
  (base do CAC e do MER).
- **RN-43** — **Pagar** uma despesa = baixa com data, conta e valor. Gera a saída no caixa.
  Pagamento parcial é permitido; o restante continua a pagar.
- **RN-44** — **Impostos (DAS)**: lança-se o **valor real** pago todo mês, na categoria Impostos.
  Mês sem DAS lançado continua usando a alíquota cadastrada na DRE como estimativa (regra que já
  existe hoje no HUB).
- **RN-45** — **Recorrências**: cadastradas uma a uma, a qualquer momento, e geram os lançamentos
  futuros automaticamente. Formatos:
  - **fixa mensal** (ex.: aluguel) — valor e dia de vencimento;
  - **valor variável** (ex.: energia) — valor estimado, ajustado quando a conta chega;
  - **periódica** (anual ou a cada X meses, ex.: licença, seguro);
  - **parcelada com fim** (ex.: equipamento em 12x) — número de parcelas e data final.
- **RN-46** — Editar uma recorrência altera só os lançamentos **futuros ainda não pagos**; os já
  pagos ficam como estão.
- **RN-47** — Pagamentos em dinheiro a parceiros (que já existem no HUB) entram na categoria
  **Marketing** como custo de aquisição.
- **RN-48** — Comissão de vendedores e embalagens **não têm valor fixo**: são lançadas como despesa
  (Comercial e Operacional) quando acontecem.

---

## 7. Compras, dólar e freteiro

- **RN-50** — Todas as compras são pagas **à vista**. O pagamento gera a saída no caixa
  (categoria Compra de estoque) na data e conta informadas.
- **RN-51** — Cada compra tem **moeda**: **dólar (USD)** ou **real (BRL)**. Há fornecedores no
  exterior e no Brasil.
- **RN-52** — Compras em dólar usam a **cotação do dólar comercial do dia da compra**, buscada
  automaticamente. A cotação usada fica **gravada na compra** e pode ser ajustada à mão.
- **RN-53** — **Freteiro**: cadastro próprio (tipo de fornecedor). Na compra, informa-se o freteiro e
  o **% sobre o valor total da compra** (ex.: 30%) ou um valor fechado. O pagamento ao freteiro
  é uma saída separada no caixa (categoria Compra de estoque).
- **RN-54** — O frete é **rateado entre os produtos pelo valor**: cada item recebe a parte do frete
  proporcional à sua participação no valor total da compra.
  Ex.: compra de US$ 10.000 com freteiro a 30% → US$ 3.000 de frete; item que vale 20% da
  compra absorve US$ 600.
- **RN-55** — **Custo unitário final** de cada item, em reais:
  `(preço unitário na moeda × cotação) + (rateio do frete ÷ quantidade)`.
- **RN-56** — Cada fornecedor tem **prazo de entrega** (dias), preenchido no cadastro
  (hoje: de 7 a 30 dias, conforme o fornecedor). A compra mostra a entrega prevista.
- **RN-57** — **Recebimento da compra**: confirmar a chegada e a quantidade recebida dá entrada no
  estoque. Compra paga e não recebida aparece como **em trânsito**.

---

## 8. Custo das mercadorias (PEPS)

Hoje o CMV usa o custo atual do cadastro do produto (`catalog.products.cost_price`) no momento da
consulta: mudar o custo do produto muda o CMV de vendas antigas.

- **RN-60** — Decisão do cliente: o estoque comprado com um valor **mantém o custo daquela compra**.
  Não se faz custo médio.
- **RN-61** — Cada compra recebida cria uma **camada de custo** (produto, quantidade, custo unitário
  final da RN-55, data). A venda **consome primeiro a camada mais antiga** (PEPS).
- **RN-62** — O **custo é gravado em cada item vendido** no momento da venda (soma das camadas
  consumidas). O CMV da DRE passa a usar esse custo gravado, e ele não muda depois.
- **RN-63** — O estoque que já existe quando a regra entra em vigor vira uma **camada de abertura**,
  com o custo atual do cadastro de cada produto.
- **RN-64** — Devolução volta a quantidade para a camada de onde saiu. Ajustes de estoque
  (perda, avaria) consomem camadas como uma venda e entram na DRE como **CMV extra / perdas**.
- **RN-65** — Venda sem camada disponível (estoque negativo) usa o custo do cadastro do produto e
  fica sinalizada para conferência.
- **RN-66** — O custo do cadastro do produto passa a mostrar o **custo da camada mais antiga em
  estoque** (o próximo a ser vendido), como referência para preço.

---

## 9. DRE completa

A DRE de hoje vai da receita bruta até o resultado operacional (etiquetas e pagamentos a parceiros).
Com as despesas, ela passa a ter:

- **RN-70** — Estrutura por competência:
  ```
  Receita bruta (pedidos pagos + fiado recebido, sem a taxa paga pelo cliente)
  (−) Devoluções
  (−) Descontos
  (−) Impostos (DAS lançado; sem lançamento, estimativa pela alíquota)
  = Receita líquida
  (−) CMV (custo gravado nos itens, RN-62)
  (−) CMV extra / perdas de estoque
  = Lucro bruto                         → margem bruta
  (−) Marketing (inclui permutas e pagamentos a parceiros)
  (−) Comercial
  (−) Operacional (inclui etiquetas)
  (−) Administrativo
  = EBITDA gerencial                    → margem EBITDA
  (−) Despesas financeiras
  = Resultado gerencial                 → margem de resultado
  ```
- **RN-71** — **Compra de estoque** e **retirada de sócios** não entram na DRE (só no caixa).
- **RN-72** — Indicadores do mês:
  - **Margem de contribuição** = (receita líquida − CMV − despesas variáveis) ÷ receita bruta;
  - **Ponto de equilíbrio** = despesas fixas ÷ margem de contribuição;
  - **MER** = receita bruta ÷ marketing;
  - **CAC** = custo de aquisição (RN-42) ÷ clientes novos no mês;
  - **Ticket médio** e **pedidos** (já existem).
- **RN-73** — Indicador que não pode ser calculado (ex.: divisão por zero) mostra "—", nunca 0.

---

## 10. Caixa e projeções

Toda esta seção é restrita pela permissão da área **Caixa** (RN-06).

- **RN-80** — **Caixa do mês**: saldo inicial, entradas (recebimentos de vendas, fiado recebido,
  outras entradas), saídas (compras, despesas, impostos, financeiro, retiradas), variação e
  saldo final — por conta e consolidado.
- **RN-81** — **Saldo após compromissos** = saldo + a receber (fiado em aberto) − a pagar.
- **RN-82** — **Caixa dia a dia** dos próximos 91 dias: saldo previsto com os lançamentos
  cadastrados, recorrências e fiados a receber. Mostra o **menor saldo** do período e quanto
  falta para o **saldo mínimo** (meta, RN-111).
- **RN-83** — **Runway** = caixa disponível ÷ saída líquida média dos últimos 3 meses.
  Sem saída líquida, mostra "não se aplica".
- **RN-84** — **Projeção de 6 meses** com 3 cenários: **pessimista, base e otimista**, cada um com
  um % de crescimento mensal da receita configurável. Projeta receita, CMV (pela margem atual),
  despesas (recorrências + lançamentos futuros), resultado e caixa final de cada mês.

---

## 11. Orçamento

- **RN-90** — Orçamento **mensal por categoria** de despesa (RN-40), preenchido na tela.
- **RN-91** — Para cada mês e categoria: **orçado**, **realizado** (lançado na competência),
  **comprometido** (lançamentos futuros já cadastrados), **saldo** e **% de execução**.
- **RN-92** — Categoria com execução acima de 100% vira ponto de atenção no painel.

---

## 12. Análises automáticas

Usam apenas dados que o HUB já registra; não exigem lançamento.

- **RN-100** — **Rentabilidade por produto e por marca**: receita, devoluções, CMV, impostos
  estimados → contribuição e margem.
- **RN-101** — **Rentabilidade por pedido e por forma de pagamento** (Pix, cartão, fiado, link).
- **RN-102** — **Resultado por parceiro** (atleta, influenciador, ADS, site, afiliado): receita
  atribuída − CMV − custo do parceiro (permuta + pagamentos) = resultado e retorno.
  **CAC do parceiro** = custo ÷ clientes novos atribuídos.
  Atribuição mostra quem vendeu, não prova que a venda não aconteceria sem o parceiro.
- **RN-103** — **Clientes (RFM)**: cada cliente recebe nota de recência, frequência e valor e é
  classificado (ex.: fiel, promissor, em risco, perdido, novo). Mostra também dias desde a última
  compra e o lucro acumulado do cliente.

---

## 13. Estoque e reposição

- **RN-105** — **Curva ABC**: produtos A (até 80% da receita acumulada), B (até 95%) e C (resto),
  pela receita dos últimos 90 dias.
- **RN-106** — **Em trânsito**: quantidade de compras pagas e ainda não recebidas (RN-57).
- **RN-107** — **Compra sugerida**: com o prazo de entrega do fornecedor (RN-56) e, por produto,
  estoque de segurança, cobertura alvo (dias), pedido mínimo e múltiplo de compra (preenchidos
  na tela):
  - consumo diário = vendido nos últimos 30 dias ÷ 30;
  - ponto de reposição = consumo diário × prazo de entrega + estoque de segurança;
  - se disponível + em trânsito ≤ ponto de reposição, sugerir comprar o necessário para a
    cobertura alvo, arredondado ao múltiplo e respeitando o pedido mínimo.
- **RN-108** — **Valor do estoque** a custo, pelas camadas (RN-61).

---

## 14. Metas e alertas

- **RN-110** — Metas **começam em branco** e são preenchidas por um botão de configuração.
  Meta em branco não gera alerta.
- **RN-111** — Metas: margem bruta mínima, margem EBITDA mínima, saldo mínimo de caixa,
  runway mínimo (meses), CAC máximo, MER mínimo. A meta de receita do mês já existe (com
  histórico de alterações).
- **RN-112** — Alertas no sino de pontos de atenção: margem abaixo da meta, CAC acima do limite,
  saldo previsto abaixo do mínimo, caixa negativo, despesas vencidas, fiado vencido, orçamento
  estourado (RN-92). Alertas de caixa só aparecem para quem tem permissão de ver o caixa.

---

## 15. Exportação para o contador

- **RN-120** — Exportação **mensal**, em **Excel e PDF**, com: receitas (pedidos recebidos),
  despesas lançadas (com categoria, competência, vencimento, pagamento e conta), DRE do mês e
  os **comprovantes anexados** (arquivo compactado).
- **RN-121** — A exportação é uma área de permissão própria (RN-01).

---

## 16. Fora do escopo

| Item da planilha | Motivo |
|---|---|
| Lotes e validade | Produtos de longa validade (decisão do cliente). O custo por camada (RN-61) não depende disso. |
| Aprovação de pagamentos | Só registro, sem aprovação (decisão do cliente). Quem lançou fica registrado (RN-07). |
| Integração HUB e Conferência | Existiam para conferir a planilha contra o HUB; no HUB os dados já são os originais. |
| Juros e multa no fiado | Fiado sem juros (decisão do cliente). |
| Comissão e embalagem por pedido | Valores variam; entram como despesa (RN-48). |

---

## 17. Pendências

| Pendência | Bloqueia | Responsável |
|---|---|---|
| Extrato de exemplo de cada conta (Mercado Pago, InfinitePay, PicPay) | Importação de extrato (RN-14, RN-15) | Cliente |
| Correção dos 30 pedidos no cartão da AbacatePay (27/05 a 21/07/2026) que gravaram a taxa dentro do valor do pedido (R$ 2.802,40 a mais no faturamento) | Números históricos de maio a julho | Decidir com o cliente |
| Fonte da cotação do dólar comercial (API pública) | RN-52 | Desenvolvimento |

---

## 18. O que já existe hoje no HUB

| Recurso | Onde |
|---|---|
| DRE até o resultado operacional, com alíquota de impostos por mês | Painel → Financeiro |
| Meta de faturamento do mês com sugestões e histórico de alterações | Painel → Visão executiva |
| Contas financeiras e saídas de caixa no pagamento a parceiros | `finance.accounts`, `finance.transactions` |
| Pedidos de compra e entrada de estoque por compra | Compras, `orders.purchase_orders` |
| Mais vendidos × estoque com cobertura em dias | Painel → Visão executiva |
| Tipos de parceiro (atleta, influenciador, ADS, site, afiliado) | Parceiros |
| Sino de pontos de atenção com histórico | Painel |
| Disparo de WhatsApp pela Hyperflow | Backend (`broadcasts`) |
