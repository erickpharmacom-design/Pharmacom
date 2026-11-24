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

---

## 4. Campanhas por segmento Ouro/Prata/Bronze (CRM)

**Situação:** a tela **CRM → Campanhas** já monta o público, mostra a prévia, registra a aprovação e
guarda o histórico por cliente. O botão **Enviar** fica bloqueado enquanto `CAMPAIGN_DISPATCH_ENABLED`
não estiver ligado. Exportar a lista nunca envia mensagem.

**Como envia:** um job `crm.campaign_send` por destinatário (chave `crm-campaign:<campanha>:<destinatário>`,
não duplica), só de segunda a sábado das 9h às 20h (fora disso, reagenda para o próximo horário).
Opt-out é conferido na criação, no envio da campanha e de novo antes de cada mensagem.

- [ ] **Template de Marketing** aprovado na Meta no canal **phc brazil** (ex.: `campanha_ouro`,
      com `{{1}}` = primeiro nome). Ideal: botão de resposta rápida “Não quero receber”.
- [x] Fluxos criados em rascunho na Hyperflow (24/11/2026):
      “[ Disparo ] - Campanha por segmento (rota)” → Activate user → “[ Disparo ] - Campanha por
      segmento (mensagem)” (Check protocol → abre atendimento → HSM → humano se responder; 24h sem
      resposta encerra) e “[ Opt-out ] - Descadastro de campanhas”.
- [ ] Configurar o HSM no fluxo “(mensagem)” com o template aprovado (nota no fluxo) e publicar:
      primeiro “(mensagem)”, depois “(rota)”, depois “[ Opt-out ]”.
- [ ] **Rota** POST `broadcasts/campanha_segmento` no API Gateway "prod" (fechada, mesmas credenciais
      das outras) apontando para “[ Disparo ] - Campanha por segmento (rota)”.
- [ ] Variável de ambiente secreta `HUB_INBOUND_SECRET` na Hyperflow (o mesmo valor de
      `HYPERFLOW_INBOUND_SECRET` no Fly), usada pelo fluxo de opt-out.
- [ ] Ligar o “SAIR”/“PARAR” do fluxo receptivo (e o botão do template) num salto para o fluxo de opt-out.

      | Campo | Exemplo | O que é |
      |---|---|---|
      | `phone` | `5511999105888` | WhatsApp do cliente (só dígitos) |
      | `nome` / `primeiro_nome` | `Claudia Teixeira` / `Claudia` | Nome do cadastro |
      | `segmento` | `Ouro` | Segmento na classificação usada |
      | `campanha_id` / `campanha` | `7` / `Reativação Prata` | Campanha no HUB |
      | `categoria` | `marketing` | `marketing` ou `utility` |
      | `template` / `idioma` | `campanha_ouro` / `pt_BR` | Template aprovado e idioma |
      | `variaveis` | `["Claudia"]` | Valores de `{{1}}`, `{{2}}`… na ordem |

- [ ] **Opt-out (“SAIR”)**: gatilho no chatbot para SAIR/PARAR/“Não quero receber” que chama
      `POST {API}/webhooks/hyperflow/opt_out` com o header `x-hub-secret: <HYPERFLOW_INBOUND_SECRET>`
      e o corpo `{"phone": "5511999105888", "message": "SAIR"}`. Grava opt-out em todos os clientes
      com esse telefone (compara DDD + número).
- [ ] **Fly:** `HYPERFLOW_INBOUND_SECRET=<segredo>` (o mesmo configurado na Hyperflow) e, por último,
      `CAMPAIGN_DISPATCH_ENABLED=true`.
- [ ] **Opt-in:** registrar o consentimento dos clientes (CRM → Clientes → cliente → “Registrar opt-in”)
      ou importar de onde ele já existir. Por padrão a campanha só envia para quem tem opt-in.
- [ ] **Teste:** campanha com filtro de um único cliente (o seu telefone), aprovar, enviar dentro da
      janela e conferir: mensagem recebida, destinatário “Enviada” no HUB; responder SAIR e ver o
      opt-out no histórico do cliente.

**Atenção (visto em 24/11/2026):** o fluxo “Broadcast” da Hyperflow, usado por 8 rotas de disparo, tem
um rascunho não publicado que só tem o nó de início e um nó JSON. Se alguém publicar esse rascunho,
essas rotas param de enviar.
