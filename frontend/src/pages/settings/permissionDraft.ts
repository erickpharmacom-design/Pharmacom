// Edição das permissões de um usuário na tela do proprietário.
// Lógica pura (sem imports de runtime), testada em tests/permissionDraft.test.mjs.

export type Action = 'view' | 'create' | 'edit' | 'delete' | 'admin';
export type AreaPermissions = Record<Action, boolean>;
export type Permissions = Record<string, AreaPermissions>;

const ACTIONS: Action[] = ['view', 'create', 'edit', 'delete', 'admin'];

/**
 * Liga/desliga uma ação. Qualquer ação liga o "ver" (não dá para lançar sem enxergar);
 * desligar o "ver" desliga tudo na área.
 */
export const toggleAction = (current: AreaPermissions, action: Action): AreaPermissions => {
  const next = { ...current, [action]: !current[action] };
  if (action === 'view' && !next.view) return Object.fromEntries(ACTIONS.map((item) => [item, false])) as AreaPermissions;
  if (action !== 'view' && next[action]) next.view = true;
  return next;
};

export const setArea = (all: boolean): AreaPermissions =>
  Object.fromEntries(ACTIONS.map((item) => [item, item === 'admin' ? false : all])) as AreaPermissions;

/** Áreas que mudaram em relação ao que está salvo (só elas vão para o servidor). */
export const changedAreas = (saved: Permissions, draft: Permissions): Permissions =>
  Object.fromEntries(
    Object.entries(draft).filter(([area, value]) => ACTIONS.some((action) => value[action] !== saved[area]?.[action]))
  );
