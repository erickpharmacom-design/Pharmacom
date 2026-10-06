const LINK_REASON_MESSAGES: Record<string, string> = {
  sale_not_paid: 'Esta venda ainda não está paga e não pode ser vinculada.',
  client_without_phone: 'O cliente não possui telefone válido para identificar o vínculo com parceiros.',
  client_already_acquired: 'Este cliente já possui uma aquisição atribuída a outro pedido.',
  no_eligible_partner_for_sale: 'Nenhum parceiro elegível foi encontrado para esta venda.',
  sale_not_found: 'Venda não encontrada.',
  sale_already_linked: 'Esta venda já está vinculada a um parceiro.',
  not_first_paid_sale_after_lead_link:
    'Somente a primeira compra paga após o vínculo do lead pode ser atribuída a um parceiro.',
  lead_not_linked_to_partner_at_sale_time: 'O cliente não estava vinculado a um parceiro no momento desta venda.',
  paid_sale_not_found: 'Não foi encontrada uma venda paga correspondente.',
  partner_not_found_or_inactive: 'O parceiro selecionado não foi encontrado ou está inativo.',
  attribution_conflict: 'Já existe uma atribuição conflitante para esta venda.',
};

const DEFAULT_LINK_REASON_MESSAGE = 'Não foi possível processar o vínculo com o parceiro agora.';

interface LinkReasonExtra {
  previousAcquisitionSaleOrderId?: string | null;
  firstSaleOrderId?: string | null;
}

export const getLinkReasonMessage = (reason: string | null | undefined, extra?: LinkReasonExtra): string => {
  if (!reason) return DEFAULT_LINK_REASON_MESSAGE;

  const base = LINK_REASON_MESSAGES[reason];
  if (!base) {
    console.debug('[partner-link] motivo desconhecido retornado pelo backend:', reason);
    return DEFAULT_LINK_REASON_MESSAGE;
  }

  if (reason === 'client_already_acquired' && extra?.previousAcquisitionSaleOrderId) {
    return `${base} Aquisição já registrada no pedido #${extra.previousAcquisitionSaleOrderId}.`;
  }

  if (reason === 'not_first_paid_sale_after_lead_link' && extra?.firstSaleOrderId) {
    return `${base} O pedido correto é o #${extra.firstSaleOrderId}.`;
  }

  return base;
};
