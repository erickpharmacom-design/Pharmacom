import { enqueueBroadcast } from '../broadcasts/broadcasts.js';
import type { FiadoAlert } from '../finance/receivables.repository.js';
import { todayInSaoPaulo } from '../finance/sales.js';
import type { JobHandler } from '../jobs/worker.js';

export const FIADO_REMINDER_JOB = 'reminders.fiado_due';
/** Todo dia às 9h (horário de São Paulo). */
export const FIADO_REMINDER_CRON = '0 9 * * *';

const br = (iso: string) => iso.split('-').reverse().join('/');
const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/**
 * RN-36: no dia do vencimento, um WhatsApp por fiado para o proprietário (nunca para o cliente),
 * com cliente, valor, data da venda e telefone para ligar. Sem fiado vencendo, nada sai.
 */
export function createFiadoReminderHandler({
  dueBy,
  ownerPhones,
  now = () => new Date(),
}: {
  dueBy: (date: string) => Promise<FiadoAlert[]>;
  ownerPhones: string[];
  now?: () => Date;
}): JobHandler {
  return async (_payload, { enqueue }) => {
    const day = todayInSaoPaulo(now());
    const dueToday = (await dueBy(day)).filter((row) => row.due_date === day);
    let queued = 0;
    for (const row of dueToday) {
      for (const phone of ownerPhones) {
        const created = await enqueueBroadcast(
          enqueue,
          'lembrete_fiado',
          {
            phone,
            cliente: row.client_name ?? 'Cliente',
            telefone_cliente: row.client_phone ?? '',
            valor: brl(row.open_amount),
            data_venda: br(row.sale_date),
            vencimento: br(row.due_date),
            pedido: String(row.sale_order_id),
          },
          // Um aviso por fiado, telefone e dia, mesmo que a rotina rode de novo.
          `${day}:${row.sale_order_id}:${phone}`,
        );
        if (created) queued++;
      }
    }
    return { due_today: dueToday.length, queued };
  };
}
