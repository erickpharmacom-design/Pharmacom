# Pendências de WhatsApp (disparos pela Hyperflow)

Tudo o que depende de disparo de WhatsApp nas features novas do financeiro fica para o final.
O código já está pronto onde indicado; falta a configuração na Hyperflow e no Fly.

Como funciona hoje: o backend chama `POST {HYPERFLOW_BROADCAST_URL}/{motivo}` com os headers
`client_id`/`client_secret` e o corpo em JSON (`backend/src/broadcasts/broadcasts.ts`).
Cada motivo precisa de uma rota/modelo de mensagem aprovado na Hyperflow.

---

## 1. Lembrete de fiado no dia do vencimento (issue #20, RN-36)

**Situação:** código pronto e em produção (PR #44), **desligado** até a configuração abaixo.
Enquanto isso, o aviso aparece só no sino de pontos de atenção (vence hoje e vencidos).

**Regra:** no dia do vencimento, avisar **somente o proprietário** (o cliente não recebe nada),
com cliente, valor, data da venda e telefone para ligar. Um aviso por fiado. Sem fiado vencendo,
nada é enviado.

**Rotina:** todos os dias às 9h (horário de Brasília), job `reminders.fiado_due`
(`backend/src/reminders/fiado-reminder.job.ts`). Só é agendada quando os dois itens abaixo existem.

**Falta fazer:**

- [ ] Criar na Hyperflow o modelo/rota de disparo **`lembrete_fiado`** (mensagem para o proprietário).
      Campos enviados no corpo:

      | Campo | Exemplo | O que é |
      |---|---|---|
      | `phone` | `5511999999999` | telefone do proprietário (destino) |
      | `cliente` | `Ana Souza` | nome do cliente do fiado |
      | `telefone_cliente` | `+55 11 98888-7777` | para ligar |
      | `valor` | `R$ 350,00` | valor em aberto |
      | `data_venda` | `20/10/2026` | data da venda |
      | `vencimento` | `08/11/2026` | data do vencimento |
      | `pedido` | `730` | número da venda |

      Sugestão de texto: "Fiado vence hoje: {cliente}, {valor} (venda {pedido} de {data_venda}).
      Ligar: {telefone_cliente}."
- [ ] Definir o(s) telefone(s) do proprietário e configurar no Fly:
      `fly secrets set FIADO_REMINDER_PHONES=5511999999999` (vários separados por vírgula).
- [ ] Conferir que `HYPERFLOW_BROADCAST_URL`, `HYPERFLOW_CLIENT_ID` e `HYPERFLOW_CLIENT_SECRET`
      continuam configurados no Fly (já usados pelos outros disparos).
- [ ] Testar: lançar um fiado com vencimento hoje, rodar a rotina e confirmar que a mensagem
      chega só ao proprietário.

---

## 2. Fiado em venda com entrega (Melhor Envio)

**Situação:** bloqueado de propósito. Hoje o fiado só pode ser escolhido em venda **sem entrega**.

**Motivo:** a venda com entrega agenda a etiqueta, e a tarefa da etiqueta manda ao cliente a
mensagem **`pagamento_aprovado`** (ou `pagamento_aprovado_sem_rastreio`). No fiado o cliente
ainda não pagou, então essa mensagem estaria errada.

**Falta decidir/fazer:**

- [ ] Definir qual mensagem o cliente recebe numa venda fiado com entrega (só o rastreio, sem
      "pagamento aprovado"?) e criar o modelo na Hyperflow.
- [ ] Liberar o fiado com entrega no backend (`termsProblem` em `backend/src/finance/sales.ts` e
      `draftProblem` em `frontend/src/pages/finance/salePayment.ts`) e fazer a tarefa da etiqueta
      usar a mensagem nova quando o pedido for fiado.

---

## 3. Aviso de contestação/estorno (opcional)

**Situação:** o motivo **`pagamento_contestado`** já existe na lista de disparos, mas nada o usa.
Estorno e contestação hoje só geram a saída no caixa (gatilho `trg_sale_refund_outflow`).

- [ ] Decidir se o proprietário deve ser avisado no WhatsApp quando houver estorno ou contestação.
      Se sim, criar o modelo na Hyperflow e ligar o disparo.
