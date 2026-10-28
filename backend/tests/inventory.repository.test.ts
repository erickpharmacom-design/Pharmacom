import assert from 'node:assert/strict';
import test from 'node:test';
import { createPgInventoryRepository } from '../src/inventory/inventory.repository.js';
import { fakeDb } from './fake-db.js';

test('getMovements chama get_inventory_movements com o período', async () => {
  const db = fakeDb(() => [{ result: { movements: [] } }]);
  const result = await createPgInventoryRepository(db as never).getMovements('2026-10-01', '2026-10-08');
  assert.equal(
    db.calls[0].sql,
    'select inventory.get_inventory_movements(p_start_date => $1::date, p_end_date => $2::date) as result',
  );
  assert.deepEqual(db.calls[0].params, ['2026-10-01', '2026-10-08']);
  assert.deepEqual(result, { movements: [] });
});

test('createMovement chama create_stock_movement com parâmetros nomeados', async () => {
  const db = fakeDb(() => [{ result: { id: 10 } }]);
  const row = await createPgInventoryRepository(db as never).createMovement({
    productId: '5',
    movementTypeId: 4,
    quantity: 3,
    unitCost: 12.5,
    referenceType: 'manual_adjustment_in',
    referenceId: null,
    notes: null,
    movedAt: '2026-10-08T12:00:00.000Z',
    userId: 'user-1',
  });
  assert.equal(
    db.calls[0].sql,
    'select to_jsonb(t) as result from inventory.create_stock_movement(p_product_id => $1::bigint, p_movement_type_id => $2::bigint, p_quantity => $3::numeric, p_unit_cost => $4::numeric, p_reference_type => $5, p_reference_id => $6::bigint, p_notes => $7, p_moved_at => $8::timestamptz, p_user_id => $9::uuid) t',
  );
  assert.deepEqual(db.calls[0].params, ['5', 4, 3, 12.5, 'manual_adjustment_in', null, null, '2026-10-08T12:00:00.000Z', 'user-1']);
  assert.deepEqual(row, { id: 10 });
});
