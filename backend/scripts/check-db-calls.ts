// Confere se cada função do banco que o backend chama existe no schema de produção
// (carregado no Postgres do Docker) com os nomes de parâmetro usados no código.
// Uso: npm run db:up && npm run check:db-calls
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';
import { PRODUCT_UPDATE_FIELDS } from '../src/catalog/catalog.repository.js';
import { CLIENT_FIELDS, SUPPLIER_FIELDS } from '../src/contacts/contacts.repository.js';
import { PARTNER_FUNCTIONS } from '../src/partners/partners.repository.js';

const SCHEMAS = 'sessions_hub|orders|contacts|catalog|inventory|finance|reports';
const calls = new Map<string, Set<string>>();
const add = (fn: string, args: string[]) => {
  const set = calls.get(fn) ?? new Set<string>();
  args.filter(Boolean).forEach((arg) => set.add(arg));
  calls.set(fn, set);
};

const files = (dir: string): string[] =>
  readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? files(path) : path.endsWith('.ts') ? [path] : [];
  });

for (const file of files(new URL('../src', import.meta.url).pathname)) {
  const source = readFileSync(file, 'utf8');
  // rpc('schema.fn', { p_a: ..., p_b: ... })
  for (const match of source.matchAll(/rpc\(\s*'([a-z_]+\.[a-z0-9_]+)'\s*(?:,\s*\{([\s\S]*?)\}\s*\))?/g)) {
    // Só as chaves de primeiro nível: objetos aninhados (ex.: o jsonb de payload) não são parâmetros.
    let top = match[2] ?? '';
    while (/\{[^{}]*\}/.test(top)) top = top.replace(/\{[^{}]*\}/g, '');
    const args = [...top.matchAll(/\b([a-z_][a-z0-9_]*)\s*:/g)].map((m) => m[1]);
    add(match[1], args.filter((arg) => !['value', 'cast', 'null', 'true', 'false'].includes(arg)));
  }
  // SQL direto: schema.fn(p_a => $1, ...)
  const sql = new RegExp(`\\b(${SCHEMAS})\\."?([a-z0-9_]+)"?\\(([^()]*(?:\\([^()]*\\)[^()]*)*)\\)`, 'g');
  for (const match of source.matchAll(sql)) {
    add(`${match[1]}.${match[2]}`, [...match[3].matchAll(/([a-z_][a-z0-9_]*)\s*=>/g)].map((m) => m[1]));
  }
}
for (const spec of Object.values(PARTNER_FUNCTIONS)) add(spec.fn, Object.keys(spec.params));
const prefixed = (fields: Array<[string, unknown]>) => fields.map(([name]) => `p_${name}`);
add('contacts.create_client', [...prefixed(CLIENT_FIELDS), 'p_is_active']);
add('contacts.create_or_update_client', prefixed(CLIENT_FIELDS));
add('contacts.create_supplier', [...prefixed(SUPPLIER_FIELDS), 'p_is_active']);
add('contacts.create_or_update_supplier', prefixed(SUPPLIER_FIELDS));
add('catalog.update_product1', PRODUCT_UPDATE_FIELDS.map(([name]) => name));

const url = process.env.TEST_DATABASE_URL ?? 'postgresql://hub:hub@127.0.0.1:54329/hub_test';
if (!/127\.0\.0\.1|localhost/.test(url)) throw new Error('Use só o banco local do Docker');
const pool = new pg.Pool({ connectionString: url });

let problems = 0;
for (const [fn, args] of [...calls].sort(([a], [b]) => a.localeCompare(b))) {
  const [schema, name] = fn.split('.');
  const { rows } = await pool.query(
    `select coalesce(p.proargnames, '{}') as names, p.proargmodes::text[] as modes
       from pg_proc p join pg_namespace n on n.oid = p.pronamespace
      where n.nspname = $1 and p.proname = $2`,
    [schema, name],
  );
  if (rows.length === 0) {
    console.log(`FALTA    ${fn}`);
    problems++;
    continue;
  }
  // Basta uma sobrecarga aceitar todos os nomes usados.
  const accepts = rows.some((row) => {
    const inputs = (row.names as string[]).filter((_, i) => !row.modes || ['i', 'b', 'v'].includes(row.modes[i]));
    return [...args].every((arg) => inputs.includes(arg));
  });
  if (accepts) {
    console.log(`ok       ${fn}`);
  } else {
    console.log(`PARÂMETRO ${fn}\n   usados: ${[...args].join(', ')}\n   banco:  ${rows.map((row) => row.names.join(', ')).join(' | ')}`);
    problems++;
  }
}
console.log(`\n${calls.size} funções conferidas, ${problems} problema(s).`);
await pool.end();
process.exitCode = problems > 0 ? 1 : 0;
