// Áreas do HUB e o que cada rota exige (RN-01 a RN-05 de docs/financeiro/regras-de-negocio.md).
// Lógica pura: o banco guarda só o que o proprietário mudou; o resto vem do padrão da área.

export const ACTIONS = ['view', 'create', 'edit', 'delete', 'admin'] as const;
export type Action = (typeof ACTIONS)[number];

export type AreaPermissions = Record<Action, boolean>;

export interface AreaDefinition {
  key: string;
  label: string;
  group: 'Operação' | 'Financeiro';
  /** O que um usuário sem configuração pode fazer na área. */
  defaults: AreaPermissions;
}

const all = (admin = false): AreaPermissions => ({ view: true, create: true, edit: true, delete: true, admin });
const none = (): AreaPermissions => ({ view: false, create: false, edit: false, delete: false, admin: false });

// Telas que já existiam ficam abertas como hoje (RN-05); as áreas novas do financeiro, fechadas.
// DRE e metas já estavam no painel: continuam abertas para não tirar acesso de ninguém.
export const AREAS: AreaDefinition[] = [
  { key: 'dashboard', label: 'Painel (Início)', group: 'Operação', defaults: all() },
  { key: 'orders', label: 'Pedidos e vendas', group: 'Operação', defaults: all() },
  { key: 'products', label: 'Produtos e marcas', group: 'Operação', defaults: all() },
  { key: 'inventory', label: 'Estoque', group: 'Operação', defaults: all() },
  { key: 'suppliers', label: 'Fornecedores', group: 'Operação', defaults: all() },
  { key: 'shipping', label: 'Envios e fretes', group: 'Operação', defaults: all() },
  { key: 'clients', label: 'Clientes', group: 'Operação', defaults: all() },
  { key: 'partners', label: 'Parceiros', group: 'Operação', defaults: all() },
  { key: 'catalog_send', label: 'Enviar catálogo', group: 'Operação', defaults: all() },
  // Lista com telefone, exportação e campanhas (LGPD): fechada; o proprietário libera em Permissões.
  // Ver = painel e lista · Criar = exportar e montar campanha · Editar = consentimento, recálculo e
  // cancelar campanha · Administrar = aprovar e enviar campanha.
  { key: 'crm', label: 'CRM: segmentação e campanhas', group: 'Operação', defaults: none() },
  { key: 'dre', label: 'DRE e impostos', group: 'Financeiro', defaults: all() },
  { key: 'goals', label: 'Metas e configurações financeiras', group: 'Financeiro', defaults: all() },
  { key: 'cash', label: 'Caixa', group: 'Financeiro', defaults: none() },
  { key: 'accounts', label: 'Contas e transferências', group: 'Financeiro', defaults: none() },
  { key: 'expenses', label: 'Despesas', group: 'Financeiro', defaults: none() },
  { key: 'receivables', label: 'Contas a receber (fiado)', group: 'Financeiro', defaults: none() },
  { key: 'purchases', label: 'Compras', group: 'Financeiro', defaults: none() },
  { key: 'budget', label: 'Orçamento', group: 'Financeiro', defaults: none() },
  { key: 'accounting_export', label: 'Exportação para o contador', group: 'Financeiro', defaults: none() },
  // Parâmetros: aberto a todos os usuários por padrão (o proprietário pode fechar em Permissões).
  { key: 'expense_categories', label: 'Categorias de despesa (Parâmetros)', group: 'Financeiro', defaults: all() },
];

export type AreaKey = string;
export const AREA_KEYS = new Set(AREAS.map((area) => area.key));

export interface PermissionRow {
  area: string;
  can_view: boolean;
  can_create: boolean;
  can_edit: boolean;
  can_delete: boolean;
  can_admin: boolean;
}

export type EffectivePermissions = Record<AreaKey, AreaPermissions>;

export const rowToPermissions = (row: PermissionRow): AreaPermissions => ({
  view: row.can_view,
  create: row.can_create,
  edit: row.can_edit,
  delete: row.can_delete,
  admin: row.can_admin,
});

/** Agir na área pressupõe enxergá-la: qualquer ação marcada liga o "ver". */
export const normalizePermissions = (permissions: AreaPermissions): AreaPermissions => {
  const any = ACTIONS.some((action) => permissions[action]);
  return { ...permissions, view: permissions.view || any };
};

/** O que o usuário pode em cada área: proprietário tudo; demais, a linha salva ou o padrão da área. */
export function effectivePermissions(isOwner: boolean, rows: PermissionRow[]): EffectivePermissions {
  const saved = new Map(rows.map((row) => [row.area, rowToPermissions(row)]));
  return Object.fromEntries(
    AREAS.map((area) => [area.key, isOwner ? all(true) : normalizePermissions(saved.get(area.key) ?? area.defaults)]),
  );
}

// ── O que cada rota exige ─────────────────────────────────────────────────────

/** Basta uma das alternativas. 'session' = qualquer usuário logado; 'owner' = só o proprietário. */
export type RouteRequirement = 'session' | 'owner' | Array<[AreaKey, Action]>;

const any = (action: Action, ...areas: AreaKey[]): Array<[AreaKey, Action]> => areas.map((area) => [area, action]);

// Caminhos sem o prefixo /website. Várias telas usam a mesma rota (ex.: lista de produtos no
// estoque e nos pedidos), por isso as alternativas. Teste garante que toda rota está aqui.
export const ROUTE_REQUIREMENTS: Record<string, RouteRequirement> = {
  // Painel
  '/orders/get_scoreboard': any('view', 'dashboard'),
  '/dashboard/get_crm_indicators': any('view', 'dashboard'),
  '/dashboard/get_top_products_stock': any('view', 'dashboard'),
  '/dashboard/get_partner_results': any('view', 'dashboard'),
  '/dashboard/get_customer_segments': any('view', 'dashboard'),
  '/dashboard/get_abc_curve': any('view', 'dashboard'),
  '/reports/vendedores': any('view', 'dashboard'),
  // CRM (Ouro/Prata/Bronze): o painel só tem números agregados, a lista tem dados pessoais.
  '/crm/get_overview': any('view', 'crm', 'dashboard'),
  '/crm/get_history': any('view', 'crm', 'dashboard'),
  '/crm/get_transitions': any('view', 'crm', 'dashboard'),
  '/crm/list_runs': any('view', 'crm'),
  '/crm/recompute_segments': any('edit', 'crm'),
  '/crm/list_clients': any('view', 'crm'),
  '/crm/export_clients': any('create', 'crm'),
  '/crm/get_client_timeline': any('view', 'crm'),
  '/crm/save_client_consent': any('edit', 'crm'),
  '/crm/get_settings': any('view', 'crm'),
  '/crm/preview_audience': any('create', 'crm'),
  '/crm/create_campaign': any('create', 'crm'),
  '/crm/list_campaigns': any('view', 'crm'),
  '/crm/get_campaign': any('view', 'crm'),
  '/crm/approve_campaign': any('admin', 'crm'),
  '/crm/launch_campaign': any('admin', 'crm'),
  '/crm/cancel_campaign': any('edit', 'crm'),
  '/melhor_envio/get_balance': any('view', 'dashboard', 'shipping'),
  // DRE e metas
  '/dashboard/get_income_statement': any('view', 'dre'),
  '/dashboard/get_tax_rates': any('view', 'dre'),
  '/dashboard/save_tax_rate': any('edit', 'dre'),
  '/dashboard/get_monthly_goals': any('view', 'goals'),
  '/dashboard/save_monthly_goal': any('edit', 'goals'),
  // Pedidos
  '/orders/get_sales': any('view', 'orders', 'dashboard'),
  '/orders/get_orders_with_sellers': any('view', 'orders', 'dashboard'),
  '/orders/get_label': any('view', 'orders'),
  '/orders/toggle_label_printed': any('edit', 'orders'),
  '/orders/register_manual_sale': any('create', 'orders'),
  '/orders/vendamanual_frete': any('create', 'orders'),
  '/orders/retry_label': any('edit', 'orders'),
  '/contacts/get_client_sale_orders': any('view', 'clients', 'orders', 'dashboard'),
  '/contacts/get_sale_partner_link_context': any('view', 'orders', 'partners'),
  '/contacts/link_sale_to_partner_manual': any('edit', 'orders', 'partners'),
  '/sellers/get_sellers': any('view', 'orders', 'dashboard', 'clients'),
  // Clientes
  '/clients/get_clients': any('view', 'clients', 'orders', 'dashboard'),
  '/clients/get-all-clients': any('view', 'clients', 'orders', 'catalog_send'),
  '/clients/get_birthdays': any('view', 'clients', 'dashboard'),
  '/clients/get-address-by-cep': any('view', 'clients', 'orders', 'suppliers'),
  '/clients/create_client': [...any('create', 'clients', 'orders')],
  '/clients/create_or_update_client': [...any('create', 'clients', 'orders'), ['clients', 'edit']],
  '/clients/deactivate_client': any('delete', 'clients'),
  // Fornecedores
  '/suppliers/get_suppliers': any('view', 'suppliers', 'products', 'purchases'),
  '/suppliers/create_supplier': any('create', 'suppliers'),
  '/suppliers/create_or_update_supplier': [...any('create', 'suppliers'), ['suppliers', 'edit']],
  '/suppliers/deactivate_supplier': any('delete', 'suppliers'),
  // Produtos e marcas
  '/catalog/list_products': any('view', 'products', 'inventory', 'orders', 'catalog_send', 'partners'),
  '/catalog/search_products': any('view', 'products', 'inventory', 'orders', 'catalog_send', 'partners', 'purchases'),
  '/catalog/get-meta-products': any('view', 'products', 'catalog_send'),
  '/catalog/list_active_brands': any('view', 'products', 'inventory', 'orders', 'partners', 'catalog_send'),
  '/catalog/get_product_groups': any('view', 'products', 'inventory'),
  '/catalog/update_product': any('edit', 'products'),
  '/catalog/delete_product': any('delete', 'products'),
  '/catalog/update_minimum_stock_service_role': any('edit', 'products', 'inventory'),
  '/catalog/create_brand': any('create', 'products'),
  '/catalog/deactivate_brand_service_role': any('delete', 'products'),
  '/catalog/create-product': any('create', 'products'),
  '/catalog/create_product_group': any('create', 'products'),
  // Estoque
  '/inventory/get_stock_movements': any('view', 'inventory'),
  '/inventory/create_stock_movement': any('create', 'inventory'),
  // Parceiros
  '/contacts/get_athletes_performance': any('view', 'partners', 'dashboard'),
  '/contacts/get_athlete_acquisition_sales': any('view', 'partners', 'dashboard'),
  '/contacts/get_active_athletes': any('view', 'partners', 'dashboard', 'orders'),
  '/contacts/get_athlete_leads': any('view', 'partners', 'dashboard'),
  '/contacts/get_partner_financial_summary': any('view', 'partners'),
  '/contacts/get_partner_cycles': any('view', 'partners'),
  '/contacts/get_partner_cycles_by_period': any('view', 'partners'),
  '/contacts/get_partner_history': any('view', 'partners'),
  '/contacts/get_partner_payment_accounts': any('view', 'partners'),
  '/contacts/get_partner_payment_history': any('view', 'partners'),
  '/contacts/get_partner_payment_products': any('view', 'partners'),
  '/contacts/create_athlete': any('create', 'partners'),
  '/contacts/update_athlete': any('edit', 'partners'),
  '/contacts/delete_athlete': any('delete', 'partners'),
  '/contacts/create_partner_with_products': any('create', 'partners'),
  '/contacts/update_partner_with_products': any('edit', 'partners'),
  '/contacts/create_athlete_lead': any('create', 'partners'),
  '/contacts/update_athlete_lead': any('edit', 'partners'),
  '/contacts/delete_athlete_lead': any('delete', 'partners'),
  '/contacts/create_partner_cash_payment': any('create', 'partners'),
  '/contacts/create_partner_product_payment': any('create', 'partners'),
  // Enviar catálogo
  '/catalog/send_client_product': any('create', 'catalog_send'),
  '/catalog/send_manual_catalog': any('create', 'catalog_send'),
  // Envios e fretes
  '/shipping/get_state_carriers': any('view', 'shipping'),
  '/shipping/get_shipping_rates': any('view', 'shipping'),
  '/shipping/get_city_rates': any('view', 'shipping'),
  '/shipping/get_rate': any('view', 'shipping', 'orders', 'catalog_send'),
  '/shipping/save_state_carriers': any('edit', 'shipping'),
  '/shipping/save_state_rate': any('edit', 'shipping'),
  '/shipping/save_city_rate': any('edit', 'shipping'),
  // Contas e transferências
  '/finance/list_accounts': any('view', 'accounts'),
  '/finance/get_statement': any('view', 'accounts'),
  '/finance/create_account': any('create', 'accounts'),
  '/finance/update_account': any('edit', 'accounts'),
  '/finance/create_movement': any('create', 'accounts'),
  '/finance/create_transfer': any('create', 'accounts'),
  '/finance/delete_transaction': any('delete', 'accounts'),
  '/finance/import_statement': any('create', 'accounts'),
  '/finance/get_reconciliation': any('view', 'accounts'),
  '/finance/get_statement_line_options': any('view', 'accounts'),
  '/finance/apply_statement_lines': any('create', 'accounts'),
  '/finance/undo_statement_line': any('delete', 'accounts'),
  // Despesas e recorrências (pagar = lançar a baixa: quem adiciona ou edita despesas)
  '/finance/list_expenses': any('view', 'expenses'),
  '/finance/get_expense': any('view', 'expenses'),
  '/finance/get_expense_alerts': any('view', 'expenses'),
  '/finance/create_expense': any('create', 'expenses'),
  '/finance/update_expense': any('edit', 'expenses'),
  '/finance/delete_expense': any('delete', 'expenses'),
  '/finance/pay_expense': any('create', 'expenses').concat(any('edit', 'expenses')),
  '/finance/undo_expense_payment': any('delete', 'expenses'),
  '/finance/upload_expense_attachment': any('create', 'expenses').concat(any('edit', 'expenses')),
  '/finance/download_expense_attachment': any('view', 'expenses'),
  '/finance/delete_expense_attachment': any('delete', 'expenses'),
  // A lista alimenta o seletor da despesa: quem lança despesa também lê.
  '/finance/list_expense_categories': any('view', 'expenses', 'expense_categories'),
  '/finance/create_expense_category': any('create', 'expense_categories'),
  '/finance/update_expense_category': any('edit', 'expense_categories'),
  '/finance/delete_expense_category': any('delete', 'expense_categories'),
  '/finance/list_recurrences': any('view', 'expenses'),
  '/finance/create_recurrence': any('create', 'expenses'),
  '/finance/update_recurrence': any('edit', 'expenses'),
  '/finance/end_recurrence': any('delete', 'expenses'),
  // Contas a receber (fiado)
  '/finance/list_receivables': any('view', 'receivables'),
  '/finance/get_receivable_receipts': any('view', 'receivables'),
  '/finance/get_receivable_alerts': any('view', 'receivables'),
  '/finance/find_manual_sale': any('view', 'receivables'),
  '/finance/search_manual_sales': any('view', 'receivables'),
  '/finance/receive_receivable': any('create', 'receivables').concat(any('edit', 'receivables')),
  '/finance/undo_receivable_receipt': any('delete', 'receivables'),
  '/finance/mark_sale_fiado': any('edit', 'receivables'),
  // Taxas: a venda manual lê; quem mexe em configurações financeiras edita.
  '/finance/get_sale_payment_options': [...any('create', 'orders'), ...any('view', 'goals', 'accounts', 'receivables')],
  '/finance/save_payment_fees': any('edit', 'goals'),
  // Orçamento
  // Caixa e projeção (RN-80 a RN-84): só quem tem a área Caixa.
  '/finance/get_cash_overview': any('view', 'cash'),
  '/finance/get_projection': any('view', 'cash'),
  '/finance/save_projection_settings': any('edit', 'cash'),
  '/finance/get_cash_alerts': any('view', 'cash'),
  // Metas (RN-110 a RN-112): quem vê as metas, a DRE ou o caixa lê; configurações financeiras editam.
  '/finance/get_finance_goals': any('view', 'goals', 'dre', 'cash'),
  '/finance/save_finance_goals': any('edit', 'goals'),
  '/finance/get_result_alerts': any('view', 'dre'),
  '/finance/get_profitability': any('view', 'dre'),
  // Exportação para o contador (RN-120, RN-121).
  '/finance/get_accounting_export': any('view', 'accounting_export'),
  '/finance/download_accounting_attachments': any('view', 'accounting_export'),

  // Compras (RN-50 a RN-57) e cadastro de freteiro/prazo no fornecedor.
  '/purchases/list_purchases': any('view', 'purchases'),
  '/purchases/get_purchase': any('view', 'purchases'),
  '/purchases/get_exchange_rate': any('view', 'purchases'),
  '/purchases/create_purchase': any('create', 'purchases'),
  '/purchases/update_purchase': any('edit', 'purchases'),
  '/purchases/delete_purchase': any('delete', 'purchases'),
  '/purchases/pay_purchase': any('edit', 'purchases'),
  '/purchases/undo_purchase_payment': any('delete', 'purchases'),
  '/purchases/receive_purchase': any('edit', 'purchases'),
  '/suppliers/save_supplier_terms': any('edit', 'suppliers', 'purchases'),
  // Reposição e custo por camadas (RN-106 a RN-108, RN-66).
  '/inventory/get_replenishment': any('view', 'inventory'),
  '/inventory/save_stock_params': any('edit', 'inventory'),
  '/inventory/get_cost_layers': any('view', 'inventory', 'products'),

  '/finance/get_budget': any('view', 'budget'),
  '/finance/save_budget': any('edit', 'budget'),
  // Sino de pontos de atenção: cada usuário marca as próprias leituras.
  '/alerts/get_reads': 'session',
  '/alerts/mark_read': 'session',
  // Permissões
  '/access/me': 'session',
  '/access/list_users': 'owner',
  '/access/save_user_permissions': 'owner',
  '/access/create_user': 'owner',
  '/access/remove_user': 'owner',
  '/access/change_password': 'session',
};

export function isAllowed(requirement: RouteRequirement, isOwner: boolean, permissions: EffectivePermissions): boolean {
  if (requirement === 'session') return true;
  if (isOwner) return true;
  if (requirement === 'owner') return false;
  return requirement.some(([area, action]) => permissions[area]?.[action] === true);
}
