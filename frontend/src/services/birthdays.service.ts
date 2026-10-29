import { backendClientId, fetchWithAuth, getAccessToken, getErrorMessage, websiteBackendHost } from '@/lib/api';

export interface BirthdayClient {
  clientId: string;
  name: string;
  phone: string | null;
  day: number;
  /** Idade que completa neste ano. */
  age: number | null;
}

/** Aniversariantes do mês (1–12; sem mês, o atual). */
export const getBirthdays = async (month?: number): Promise<{ month: number; clients: BirthdayClient[] }> => {
  const accessToken = getAccessToken();
  if (!websiteBackendHost || !backendClientId) throw new Error('Configuração indisponível.');
  if (!accessToken) throw new Error('Sessão expirada. Faça login novamente.');

  const response = await fetchWithAuth(`${websiteBackendHost}/clients/get_birthdays`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      client_id: backendClientId,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(month ? { month } : {})
  });
  const data = (await response.json().catch(() => null)) as Record<string, unknown> | null;
  if (!response.ok) throw new Error(getErrorMessage(data) || 'Falha ao carregar os aniversariantes.');
  const clients = (Array.isArray(data?.clients) ? data.clients : []) as Record<string, unknown>[];
  return {
    month: Number(data?.month) || month || new Date().getMonth() + 1,
    clients: clients.map((row) => ({
      clientId: String(row.client_id),
      name: String(row.full_name ?? ''),
      phone: typeof row.phone === 'string' ? row.phone : null,
      day: Number(row.day),
      age: typeof row.age === 'number' ? row.age : null
    }))
  };
};
