import assert from 'node:assert/strict';
import test from 'node:test';
import { addMonths, buildGoalSuggestions } from '../src/dashboard/monthly-goals.js';
import { AUTH_HEADERS, makeApp, makeDashboardRepo, makeRepo } from './helpers.js';

const REVENUE = [
  { month: '2025-11', revenue: 30_000 },
  { month: '2026-07', revenue: 38_000 },
  { month: '2026-08', revenue: 52_300 },
  { month: '2026-09', revenue: 40_000 },
  { month: '2026-10', revenue: 45_200 },
  // Mês corrente (ainda aberto): não entra nas sugestões.
  { month: '2026-11', revenue: 90_000 },
];

test('addMonths atravessa a virada do ano', () => {
  assert.equal(addMonths('2026-11', 2), '2027-01');
  assert.equal(addMonths('2026-01', -1), '2025-12');
  assert.equal(addMonths('2026-11', -13), '2025-10');
});

test('sugestões do mês atual: só meses fechados, arredondadas para cima em R$ 1.000', () => {
  const suggestions = buildGoalSuggestions('2026-11', '2026-11', REVENUE);
  assert.deepEqual(
    suggestions.map(({ kind, value, base_month }) => [kind, value, base_month]),
    // A média de ago–out (45.833) arredonda para 46.000, igual a "mês passado": aparece uma vez só.
    [
      ['last_month', 46_000, '2026-10'],
      ['last_month_growth', 50_000, '2026-10'],
      ['same_month_last_year', 30_000, '2025-11'],
      ['best_month', 53_000, '2026-08'],
    ],
  );
  assert.equal(suggestions[0].label, 'Igual a out/26');
  assert.equal(suggestions[0].base, 45_200);
});

test('sugestões de mês futuro usam o último mês fechado, não o mês aberto', () => {
  const suggestions = buildGoalSuggestions('2027-01', '2026-11', REVENUE);
  assert.equal(suggestions.find((s) => s.kind === 'last_month')?.base_month, '2026-10');
  assert.equal(suggestions.some((s) => s.base === 90_000), false);
});

test('sugestões de mês passado usam só os meses antes dele', () => {
  const suggestions = buildGoalSuggestions('2026-09', '2026-11', REVENUE);
  assert.equal(suggestions.find((s) => s.kind === 'last_month')?.base, 52_300);
  assert.equal(suggestions.some((s) => s.base === 45_200), false);
});

test('sem histórico de vendas, nenhuma sugestão', () => {
  assert.deepEqual(buildGoalSuggestions('2026-11', '2026-11', []), []);
});

test('get_monthly_goals devolve metas, histórico e sugestões do mês pedido', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  const res = await app.inject({ method: 'POST', url: '/website/dashboard/get_monthly_goals', headers: AUTH_HEADERS, payload: { month: '2026-11' } });
  assert.equal(res.statusCode, 200);
  const body = res.json();
  assert.deepEqual(body.goals, [{ month: '2026-11', revenue_goal: 50_000 }]);
  assert.deepEqual(body.changes, []);
  assert.ok(Array.isArray(body.suggestions));
  assert.deepEqual(
    dashboard.calls.map(([name]) => name).sort(),
    ['goalChanges', 'monthlyGoals', 'revenueByMonth'],
  );
  await app.close();
});

test('save_monthly_goal grava com o usuário da sessão; null apaga a meta', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  for (const revenue_goal of [48_500.456, null]) {
    const res = await app.inject({
      method: 'POST',
      url: '/website/dashboard/save_monthly_goal',
      headers: AUTH_HEADERS,
      payload: { month: '2026-11', revenue_goal },
    });
    assert.equal(res.statusCode, 200);
    assert.equal(res.json().success, true);
  }
  const saves = dashboard.calls.filter(([name]) => name === 'saveMonthlyGoal').map(([, args]) => args);
  assert.deepEqual(saves, [
    ['2026-11', 48_500.46, 'user-1'],
    ['2026-11', null, 'user-1'],
  ]);
  await app.close();
});

test('save_monthly_goal recusa mês inválido e valor negativo', async () => {
  const dashboard = makeDashboardRepo();
  const app = await makeApp(makeRepo(), undefined, dashboard.repo);
  for (const payload of [{ month: '2026-13', revenue_goal: 1 }, { month: '2026-11', revenue_goal: -1 }, { month: '2026-11' }]) {
    const res = await app.inject({ method: 'POST', url: '/website/dashboard/save_monthly_goal', headers: AUTH_HEADERS, payload });
    assert.equal(res.statusCode, 400);
  }
  assert.equal(dashboard.calls.length, 0);
  await app.close();
});
