const LINK_REASON_MESSAGES: Record<string, string> = {
  sale_not_paid: 'Esta venda ainda não está paga e não pode ser vinculada.',
  client_without_phone: 'O cliente não possui telefone válido para identificar o vínculo com parceiros.',
  no_eligible_partner_for_sale: 'Nenhum parceiro elegível foi encontrado para esta venda.',
  sale_not_found: 'Venda não encontrada.',
  sale_already_linked: 'Esta venda já está vinculada a um parceiro.',
  lead_not_linked_to_partner_at_sale_time: 'O cliente não estava vinculado a um parceiro no momento desta venda.',
  paid_sale_not_found: 'Não foi encontrada uma venda paga correspondente.',
  partner_not_found_or_inactive: 'O parceiro selecionado não foi encontrado ou está inativo.',
  attribution_conflict: 'Já existe uma atribuição conflitante para esta venda.',
};

const DEFAULT_LINK_REASON_MESSAGE = 'Não foi possível processar o vínculo com o parceiro agora.';

export const getLinkReasonMessage = (reason: string | null | undefined): string => {
  if (!reason) return DEFAULT_LINK_REASON_MESSAGE;

  const base = LINK_REASON_MESSAGES[reason];
  if (!base) {
    console.debug('[partner-link] motivo desconhecido retornado pelo backend:', reason);
    return DEFAULT_LINK_REASON_MESSAGE;
  }

  return base;
};
