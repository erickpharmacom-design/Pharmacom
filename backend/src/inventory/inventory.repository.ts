import type { Pool } from 'pg';

export interface StockMovementInput {
  productId: string;
  movementTypeId: number;
  quantity: number;
  unitCost: number | null;
  referenceType: string | null;
  referenceId: string | null;
  notes: string | null;
  movedAt: string | null;
  userId: string;
}

export interface InventoryRepository {
  getMovements(startDate: string, endDate: string): Promise<unknown>;
  createMovement(input: StockMovementInput): Promise<unknown>;
}

// Só chama funções existentes do schema inventory (as mesmas que a Hyperflow usava).
export function createPgInventoryRepository(db: Pick<Pool, 'query'>): InventoryRepository {
  const result = async (sql: string, params: unknown[]) => {
    const { rows } = await db.query(sql, params);
    return rows[0]?.result ?? null;
  };

  return {
    // Devolve { period, summary, filters, movements }.
    getMovements: (startDate, endDate) =>
      result('select inventory.get_inventory_movements(p_start_date => $1::date, p_end_date => $2::date) as result', [
        startDate,
        endDate,
      ]),

    // A função valida o tipo, ajusta o sinal da quantidade e recusa saída sem saldo.
    createMovement: (input) =>
      result(
        'select to_jsonb(t) as result from inventory.create_stock_movement(p_product_id => $1::bigint, p_movement_type_id => $2::bigint, p_quantity => $3::numeric, p_unit_cost => $4::numeric, p_reference_type => $5, p_reference_id => $6::bigint, p_notes => $7, p_moved_at => $8::timestamptz, p_user_id => $9::uuid) t',
        [
          input.productId,
          input.movementTypeId,
          input.quantity,
          input.unitCost,
          input.referenceType,
          input.referenceId,
          input.notes,
          input.movedAt,
          input.userId,
        ],
      ),
  };
}
