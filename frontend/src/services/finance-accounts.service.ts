import { backendClientId, fetchWithAuth, getAccessToken, getErrorMessage, websiteBackendHost } from '@/lib/api';

export type AccountType = 'wallet' | 'bank' | 'cash' | 'other';

export const ACCOUNT_TYPE_LABELS: Record<AccountType, string> = {
  wallet: 'Conta digital',
  bank: 'Banco',
  cash: 'Dinheiro',
  other: 'Outra'
};

export interface FinanceAccount {
  id: number;
  name: string;
  accountType: AccountType;
  isCentral: boolean;
  isActive: boolean;
  notes: string | null;
  openingBalance: number;
  /** "2026-11-07": saldo inicial vale no início deste dia. */
  openingDate: string;
  /** Saldo no fim do dia consultado; null se a conta ainda não estava aberta. */
  balance: number | null;
  lastMovement: string | null;
}

export interface AccountsOverview {
  date: string;
  today: string;
  accounts: FinanceAccount[];
  /** Soma das contas ativas. */
  total: number;
}

export interface FinanceTransaction {
  id: number;
  accountId: number;
  accountName: string;
  type: 'in' | 'out';
  amount: number;
  category: string;
  description: string | null;
  referenceType: string | null;
  transferId: string | null;
  counterpartAccount: string | null;
  userEmail: string | null;
  date: string;
}

export interface Statement {
  balanceBefore: number | null;
  transactions: FinanceTransaction[];
}

export interface AccountInput {
  id?: number;
  name: string;
  accountType: AccountType;
  isCentral: boolean;
  isActive: boolean;
  notes: string | null;
  openingBalance: number;
  openingDate: string;
}

export const financePost = async (path: string, body: unknown, fallbackError: string) => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}${path}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: backendClientId,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(body)
  });
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) throw new Error(getErrorMessage(data) || fallbackError);
  return data;
};

const post = financePost;

const n = (value: unknown) => Number(value ?? 0) || 0;
const rows = (value: unknown) => (Array.isArray(value) ? (value as Record<string, unknown>[]) : []);
const textOrNull = (value: unknown) => (value === null || value === undefined || value === '' ? null : String(value));

export const getAccounts = async (date?: string): Promise<AccountsOverview> => {
  const data = await post('/finance/list_accounts', date ? { date } : {}, 'Falha ao carregar as contas.');
  return {
    date: String(data?.date ?? ''),
    today: String(data?.today ?? ''),
    total: n(data?.total),
    accounts: rows(data?.accounts).map((row) => ({
      id: n(row.id),
      name: String(row.name ?? ''),
      accountType: (String(row.account_type ?? 'other') as AccountType),
      isCentral: row.is_central === true,
      isActive: row.is_active !== false,
      notes: textOrNull(row.notes),
      openingBalance: n(row.opening_balance),
      openingDate: String(row.opening_date ?? ''),
      balance: row.balance === null || row.balance === undefined ? null : n(row.balance),
      lastMovement: textOrNull(row.last_movement)
    }))
  };
};

export const getStatement = async (params: { accountId: number | null; startDate: string; endDate: string }): Promise<Statement> => {
  const data = await post(
    '/finance/get_statement',
    { account_id: params.accountId, start_date: params.startDate, end_date: params.endDate },
    'Falha ao carregar o extrato.'
  );
  return {
    balanceBefore: data?.balance_before === null || data?.balance_before === undefined ? null : n(data.balance_before),
    transactions: rows(data?.transactions).map((row) => ({
      id: n(row.id),
      accountId: n(row.account_id),
      accountName: String(row.account_name ?? ''),
      type: row.transaction_type === 'in' ? 'in' : 'out',
      amount: n(row.amount),
      category: String(row.category ?? ''),
      description: textOrNull(row.description),
      referenceType: textOrNull(row.reference_type),
      transferId: textOrNull(row.transfer_id),
      counterpartAccount: textOrNull(row.counterpart_account),
      userEmail: textOrNull(row.user_email),
      date: String(row.date ?? '')
    }))
  };
};

export const saveAccount = async (input: AccountInput) => {
  const body = {
    ...(input.id ? { id: input.id } : {}),
    name: input.name,
    account_type: input.accountType,
    is_central: input.isCentral,
    is_active: input.isActive,
    notes: input.notes,
    opening_balance: input.openingBalance,
    opening_date: input.openingDate
  };
  await post(input.id ? '/finance/update_account' : '/finance/create_account', body, 'Falha ao salvar a conta.');
};

export const createMovement = async (input: {
  accountId: number;
  type: 'in' | 'out';
  amount: number;
  date: string;
  category: string;
  description: string | null;
}) => {
  await post(
    '/finance/create_movement',
    {
      account_id: input.accountId,
      transaction_type: input.type,
      amount: input.amount,
      date: input.date,
      category: input.category,
      description: input.description
    },
    'Falha ao lançar a movimentação.'
  );
};

export const createTransfer = async (input: { fromAccountId: number; toAccountId: number; amount: number; date: string; description: string | null }) => {
  await post(
    '/finance/create_transfer',
    {
      from_account_id: input.fromAccountId,
      to_account_id: input.toAccountId,
      amount: input.amount,
      date: input.date,
      description: input.description
    },
    'Falha ao registrar a transferência.'
  );
};

export const deleteTransaction = async (id: number) => {
  await post('/finance/delete_transaction', { id }, 'Falha ao remover a movimentação.');
};
