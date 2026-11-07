import { useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Crown, Dices, RotateCcw, ShieldCheck, UserPlus, UserX } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import { GLASS_CARD, GLASS_CARD_SELECTED, GLASS_DIVIDER, GLASS_INPUT } from '@/styles/glass';
import { accessKeys } from '@/hooks/useAccess';
import {
  ACTION_LABELS,
  ACTIONS,
  listAccessUsers,
  saveUserPermissions,
  createUser,
  removeUser,
  type AccessArea,
  type AccessUser,
  type Permissions
} from '@/services/access.service';
import { changedAreas, setArea, toggleAction } from './permissionDraft';

const lastLogin = (iso: string | null) =>
  iso ? `Último acesso ${new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit' })}` : 'Nunca entrou';

const Check = ({ checked, onChange, label }: { checked: boolean; onChange: () => void; label: string }) => (
  <input
    type="checkbox"
    checked={checked}
    onChange={onChange}
    aria-label={label}
    className="h-[18px] w-[18px] cursor-pointer rounded accent-primary"
  />
);

const UserCard = ({ user, selected, onSelect }: { user: AccessUser; selected: boolean; onSelect: () => void }) => (
  <button
    type="button"
    onClick={onSelect}
    aria-pressed={selected}
    className={clsx(
      'w-full px-3.5 py-3 text-left',
      selected ? GLASS_CARD_SELECTED : `${GLASS_CARD} hover:border-white/[0.12]`
    )}
  >
    <span className="flex items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-text-primary">{user.email}</span>
      {user.isOwner && <Crown className="h-4 w-4 shrink-0 text-warn" aria-label="Proprietário" />}
    </span>
    <span className="mt-0.5 block text-[12.5px] text-text-secondary">
      {user.isOwner ? 'Proprietário · acesso total' : lastLogin(user.lastLoginAt)}
    </span>
  </button>
);

/** Remover nunca apaga: bloqueia o login, encerra as sessões e tira da lista. Pede confirmação. */
const RemoveUser = ({ user, onRemoved }: { user: AccessUser; onRemoved: () => void }) => {
  const queryClient = useQueryClient();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => setConfirming(false), [user.userId]);

  const apply = async () => {
    setBusy(true);
    try {
      await removeUser(user.userId);
      onRemoved();
      await queryClient.invalidateQueries({ queryKey: accessKeys.users() });
      toast.success(`${user.email} removido. Não consegue mais entrar.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao remover o usuário.');
    } finally {
      setBusy(false);
      setConfirming(false);
    }
  };

  return confirming ? (
    <span className="inline-flex items-center gap-1">
      <Button variant="ghost" size="sm" onClick={() => setConfirming(false)} disabled={busy}>
        Cancelar
      </Button>
      <Button variant="danger" size="sm" onClick={() => void apply()} disabled={busy}>
        {busy ? 'Removendo…' : 'Confirmar remoção'}
      </Button>
    </span>
  ) : (
    <Button variant="danger" size="sm" onClick={() => setConfirming(true)}>
      <UserX className="h-4 w-4" /> Remover usuário
    </Button>
  );
};

/** Senha provisória legível (sem 0/O, 1/l): o proprietário passa para o usuário. */
const randomPassword = () => {
  const chars = 'abcdefghjkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  const bytes = crypto.getRandomValues(new Uint32Array(10));
  return Array.from(bytes, (value) => chars[value % chars.length]).join('');
};

/** Adiciona usuário com senha provisória; ele troca no primeiro login. */
const AddUser = ({ onCreated }: { onCreated: (userId: string) => void }) => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (password.length < 8) return toast.error('A senha provisória precisa ter pelo menos 8 caracteres.');
    setBusy(true);
    try {
      const result = await createUser(email.trim(), password);
      await queryClient.invalidateQueries({ queryKey: accessKeys.users() });
      toast.success(
        result.status === 'reactivated'
          ? `${email.trim()} voltou a ficar ativo com a nova senha provisória.`
          : `${email.trim()} adicionado.`,
        { description: 'No primeiro login, ele troca a senha obrigatoriamente.' }
      );
      onCreated(result.userId);
      setOpen(false);
      setEmail('');
      setPassword('');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao adicionar o usuário.');
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <Button variant="primary" size="sm" className="w-full justify-center" onClick={() => setOpen(true)}>
        <UserPlus className="h-4 w-4" /> Adicionar usuário
      </Button>
    );
  }
  return (
    <form
      className={clsx('space-y-2.5 p-3.5', GLASS_CARD)}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <p className="text-[14px] font-medium text-text-primary">Novo usuário</p>
      <input
        type="email"
        required
        autoFocus
        placeholder="E-mail"
        value={email}
        onChange={(event) => setEmail(event.target.value)}
        className={clsx('h-10 w-full px-3 text-[14px] text-text-primary placeholder:text-text-muted', GLASS_INPUT)}
      />
      <div className="flex gap-1.5">
        <input
          type="text"
          required
          minLength={8}
          placeholder="Senha provisória (8+)"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          className={clsx('h-10 min-w-0 flex-1 px-3 text-[14px] text-text-primary placeholder:text-text-muted', GLASS_INPUT)}
        />
        <Button variant="secondary" size="sm" iconOnly aria-label="Gerar senha" title="Gerar senha" onClick={() => setPassword(randomPassword())}>
          <Dices className="h-4 w-4" />
        </Button>
      </div>
      <p className="text-[12px] text-text-muted">
        Passe a senha para o usuário. No primeiro login ele cria uma senha própria. Se o e-mail já foi removido antes, ele volta a ficar ativo.
      </p>
      <div className="flex justify-end gap-1.5">
        <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={busy}>
          Cancelar
        </Button>
        <Button variant="primary" size="sm" type="submit" disabled={busy}>
          {busy ? 'Adicionando…' : 'Adicionar'}
        </Button>
      </div>
    </form>
  );
};

/** Matriz áreas × ações de um usuário (RN-01 a RN-03). Só o proprietário chega aqui. */
const UserPermissions = ({ user, areas, onRemoved }: { user: AccessUser; areas: AccessArea[]; onRemoved: () => void }) => {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<Permissions>(user.permissions);
  const [saving, setSaving] = useState(false);
  useEffect(() => setDraft(user.permissions), [user]);

  const changes = useMemo(() => changedAreas(user.permissions, draft), [user.permissions, draft]);
  const dirty = Object.keys(changes).length > 0;
  const groups = useMemo(() => [...new Set(areas.map((area) => area.group))], [areas]);

  const save = async () => {
    setSaving(true);
    try {
      await saveUserPermissions(user.userId, changes);
      await queryClient.invalidateQueries({ queryKey: accessKeys.users() });
      toast.success(`Permissões de ${user.email} salvas.`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Falha ao salvar as permissões.');
    } finally {
      setSaving(false);
    }
  };

  if (user.isOwner) {
    return (
      <div className={clsx('p-5', GLASS_CARD)}>
        <EmptyState title="Proprietário" description="Tem acesso a todas as áreas e é o único que altera permissões." />
      </div>
    );
  }

  return (
    <div className={clsx('min-w-0 p-4 sm:p-5', GLASS_CARD)}>
      <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="truncate text-[16px] font-semibold text-text-primary">{user.email}</h2>
          <p className="mt-0.5 text-[13px] text-text-secondary">
            Marcar qualquer ação libera também o "Ver". "Ver como admin" mostra o que é restrito dentro da área.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <RemoveUser user={user} onRemoved={onRemoved} />
          {dirty && (
            <Button variant="ghost" size="sm" onClick={() => setDraft(user.permissions)} disabled={saving}>
              <RotateCcw className="h-4 w-4" /> Desfazer
            </Button>
          )}
          <Button variant="primary" size="sm" onClick={() => void save()} disabled={!dirty || saving}>
            {saving ? 'Salvando…' : dirty ? `Salvar (${Object.keys(changes).length})` : 'Salvo'}
          </Button>
        </div>
      </div>

      {groups.map((group) => (
        <section key={group} className="mb-5 last:mb-0">
          <h3 className="mb-2 text-[12.5px] font-medium uppercase tracking-wide text-text-muted">{group}</h3>

          {/* Computador: tabela. */}
          <div className="hidden overflow-x-auto md:block">
            <table className="w-full table-fixed text-left text-[13px]">
              {/* Larguras fixas: as tabelas de Operação e Financeiro ficam alinhadas. */}
              <colgroup>
                <col />
                {ACTIONS.map((action) => (
                  <col key={action} className={action === 'admin' ? 'w-[124px]' : 'w-[96px]'} />
                ))}
                <col className="w-[104px]" />
              </colgroup>
              <thead>
                <tr className={clsx('border-b text-[12px] text-text-muted', GLASS_DIVIDER)}>
                  <th className="px-3 py-2 font-medium">Área</th>
                  {ACTIONS.map((action) => (
                    <th key={action} className="px-3 py-2 text-center font-medium">
                      {ACTION_LABELS[action]}
                    </th>
                  ))}
                  <th className="px-3 py-2" />
                </tr>
              </thead>
              <tbody>
                {areas
                  .filter((area) => area.group === group)
                  .map((area) => {
                    const value = draft[area.key] ?? area.defaults;
                    return (
                      <tr key={area.key} className={clsx('border-b last:border-b-0', GLASS_DIVIDER, changes[area.key] && 'bg-primary/[0.05]')}>
                        <td className="px-3 py-2.5 text-text-primary">
                          {area.label}
                          {!user.customized.includes(area.key) && !changes[area.key] && (
                            <span className="ml-2 text-[11.5px] text-text-muted">padrão</span>
                          )}
                        </td>
                        {ACTIONS.map((action) => (
                          <td key={action} className="px-3 py-2.5 text-center">
                            <Check
                              checked={value[action]}
                              label={`${ACTION_LABELS[action]} em ${area.label}`}
                              onChange={() => setDraft((current) => ({ ...current, [area.key]: toggleAction(value, action) }))}
                            />
                          </td>
                        ))}
                        <td className="whitespace-nowrap px-3 py-2.5 text-right text-[12px]">
                          <button
                            type="button"
                            className="text-primary hover:underline"
                            onClick={() => setDraft((current) => ({ ...current, [area.key]: setArea(!value.view) }))}
                          >
                            {value.view ? 'Tirar tudo' : 'Liberar tudo'}
                          </button>
                        </td>
                      </tr>
                    );
                  })}
              </tbody>
            </table>
          </div>

          {/* Celular: um cartão por área, ações como botões. */}
          <ul className="space-y-2 md:hidden">
            {areas
              .filter((area) => area.group === group)
              .map((area) => {
                const value = draft[area.key] ?? area.defaults;
                return (
                  <li key={area.key} className={clsx('rounded-xl border px-3.5 py-3', changes[area.key] ? 'border-primary/40' : 'border-white/[0.06]')}>
                    <p className="mb-2 text-[14px] font-medium text-text-primary">{area.label}</p>
                    <div className="flex flex-wrap gap-1.5">
                      {ACTIONS.map((action) => (
                        <button
                          key={action}
                          type="button"
                          aria-pressed={value[action]}
                          onClick={() => setDraft((current) => ({ ...current, [area.key]: toggleAction(value, action) }))}
                          className={clsx(
                            'rounded-full px-3 py-1.5 text-[13px] font-medium',
                            value[action] ? 'bg-primary text-on-primary' : 'bg-white/[0.06] text-text-secondary'
                          )}
                        >
                          {ACTION_LABELS[action]}
                        </button>
                      ))}
                    </div>
                  </li>
                );
              })}
          </ul>
        </section>
      ))}
    </div>
  );
};

const PermissionsPage = () => {
  const { data, error, isPending, refetch } = useQuery({ queryKey: accessKeys.users(), queryFn: listAccessUsers });
  const [selected, setSelected] = useState<string | null>(null);
  const users = data?.users ?? [];
  const current = users.find((user) => user.userId === selected) ?? users.find((user) => !user.isOwner) ?? users[0] ?? null;

  return (
    <div className="space-y-6">
      <PageHeader title="Permissões" description="Escolha o que cada usuário pode ver e fazer em cada área do HUB" />
      {isPending ? (
        <div className={clsx('h-64 animate-pulse', GLASS_CARD)} />
      ) : error ? (
        <EmptyState
          title="Não foi possível carregar os usuários"
          description={error instanceof Error ? error.message : undefined}
          action={<Button onClick={() => void refetch()}>Tentar de novo</Button>}
        />
      ) : !current ? (
        <EmptyState title="Nenhum usuário cadastrado" />
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-[280px_minmax(0,1fr)]">
          <div className="space-y-2">
            <AddUser onCreated={setSelected} />
            <p className="flex items-center gap-1.5 px-1 pt-2 text-[13px] text-text-secondary">
              <ShieldCheck className="h-4 w-4" /> {users.length} usuários ativos
            </p>
            {users.map((user) => (
              <UserCard key={user.userId} user={user} selected={user.userId === current.userId} onSelect={() => setSelected(user.userId)} />
            ))}
          </div>
          <UserPermissions key={current.userId} user={current} areas={data.areas} onRemoved={() => setSelected(null)} />
        </div>
      )}
    </div>
  );
};

export default PermissionsPage;
