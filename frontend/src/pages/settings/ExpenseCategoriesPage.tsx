import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { ChevronLeft, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import Button from '@/components/ui/Button';
import EmptyState from '@/components/ui/EmptyState';
import ModalShell from '@/components/ui/ModalShell';
import StatusBadge from '@/components/ui/StatusBadge';
import { GLASS_DIVIDER, MODAL_BG } from '@/styles/glass';
import { useAccess } from '@/hooks/useAccess';
import { deleteExpenseCategory, getExpenseCategories, saveExpenseCategory } from '@/services/expenses.service';
import { Field, Footer, inputCls, useSubmit } from '@/pages/finance/AccountDialogs';
import { CATEGORIES, type CustomCategory, type ExpenseCategory } from '@/pages/finance/expenses';
import Select from '@/components/ui/Select';

const QUERY_KEY = ['finance', 'expense-categories'] as const;

const CategoryDialog = ({
  open,
  category,
  defaultGroup,
  onClose,
  onSaved
}: {
  open: boolean;
  category: CustomCategory | null;
  defaultGroup: ExpenseCategory;
  onClose: () => void;
  onSaved: () => void;
}) => {
  const [name, setName] = useState('');
  const [group, setGroup] = useState<ExpenseCategory>(defaultGroup);

  useEffect(() => {
    if (!open) return;
    setName(category?.name ?? '');
    setGroup(category?.group ?? defaultGroup);
  }, [open, category, defaultGroup]);

  const { busy, submit } = useSubmit(
    async () => {
      if (!name.trim()) throw new Error('Informe o nome da categoria.');
      await saveExpenseCategory({ id: category?.id, name: name.trim(), group, isActive: category?.isActive ?? true });
    },
    category ? 'Categoria atualizada.' : 'Categoria criada.',
    onSaved
  );

  // Com despesas lançadas o grupo fica travado: mudar de grupo reescreveria a DRE de meses passados.
  const groupLocked = Boolean(category && category.usageCount > 0);
  const groupHint = CATEGORIES.find((item) => item.value === group)?.hint;

  return (
    <ModalShell open={open} title={category ? 'Editar categoria' : 'Nova categoria'} onClose={onClose} panelClassName={clsx(MODAL_BG, 'w-[min(480px,94vw)]')}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Nome">
          <input
            required
            autoFocus
            maxLength={60}
            value={name}
            onChange={(event) => setName(event.target.value)}
            className={inputCls}
            placeholder="Ex.: Combustível, Contador, Embalagens"
          />
        </Field>
        <Field
          label="Grupo na DRE"
          hint={
            groupLocked
              ? 'Esta categoria já tem despesas lançadas, então o grupo não muda (isso alteraria a DRE). Para trocar, desative-a e crie outra.'
              : `Define onde as despesas entram na DRE e no orçamento. ${groupHint ?? ''}`
          }
        >
          <Select value={group} disabled={groupLocked} onChange={(event) => setGroup(event.target.value as ExpenseCategory)} className={inputCls}>
            {CATEGORIES.map((item) => (
              <option key={item.value} value={item.value}>
                {item.label}
              </option>
            ))}
          </Select>
        </Field>
        <Footer onCancel={onClose} busy={busy} submitLabel={category ? 'Salvar' : 'Criar categoria'} />
      </form>
    </ModalShell>
  );
};

const ExpenseCategoriesPage = () => {
  const queryClient = useQueryClient();
  const { can } = useAccess();
  const query = useQuery({ queryKey: QUERY_KEY, queryFn: getExpenseCategories });
  const [dialog, setDialog] = useState<null | { category: CustomCategory | null; group: ExpenseCategory }>(null);
  const [confirmDelete, setConfirmDelete] = useState<number | null>(null);
  const list = query.data ?? [];
  const canCreate = can('expense_categories', 'create');
  const canEdit = can('expense_categories', 'edit');
  const canDelete = can('expense_categories', 'delete');
  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['finance'] });

  const run = async (action: () => Promise<void>, success: string) => {
    try {
      await action();
      toast.success(success);
      refresh();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Não foi possível concluir.');
    } finally {
      setConfirmDelete(null);
    }
  };

  const toggleActive = (item: CustomCategory) =>
    run(
      () => saveExpenseCategory({ id: item.id, name: item.name, group: item.group, isActive: !item.isActive }),
      item.isActive ? 'Categoria desativada. Ela some do seletor, e as despesas antigas continuam com ela.' : 'Categoria reativada.'
    );

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={
          <Link to="/settings" className="inline-flex w-fit items-center gap-0.5 text-[13px] text-text-secondary hover:text-text-primary">
            <ChevronLeft className="h-3.5 w-3.5" /> Configurações
          </Link>
        }
        title="Categorias de despesa"
        description="Parâmetros › Despesas. Crie as categorias que você usa ao lançar despesas e recorrências"
        action={
          canCreate ? (
            <Button variant="primary" onClick={() => setDialog({ category: null, group: 'administrative' })}>
              <Plus className="h-4 w-4" /> Nova categoria
            </Button>
          ) : undefined
        }
      />

      <p className="max-w-2xl text-[13px] text-text-secondary">
        Cada categoria pertence a um dos 8 grupos abaixo. O grupo é o que a DRE, o orçamento e o CMV usam, então os relatórios continuam iguais; a categoria só
        detalha o lançamento.
      </p>

      {query.isLoading ? (
        <p className="text-[14px] text-text-secondary">Carregando…</p>
      ) : query.isError ? (
        <EmptyState title="Não foi possível carregar as categorias" description="Tente de novo em instantes." />
      ) : (
        <div className="space-y-7">
          {CATEGORIES.map((group) => {
            const items = list.filter((item) => item.group === group.value);
            return (
              <SectionCard
                key={group.value}
                title={group.label}
                subtitle={group.hint}
                action={
                  canCreate ? (
                    <Button variant="ghost" size="sm" onClick={() => setDialog({ category: null, group: group.value })}>
                      <Plus className="h-3.5 w-3.5" /> Adicionar em {group.label}
                    </Button>
                  ) : undefined
                }
              >
                {items.length === 0 ? (
                  <p className={clsx('border-t py-3 text-[13px] text-text-muted', GLASS_DIVIDER)}>Nenhuma categoria cadastrada neste grupo.</p>
                ) : (
                  <ul className={clsx('border-t', GLASS_DIVIDER)}>
                    {items.map((item) => (
                      <li key={item.id} className={clsx('flex flex-wrap items-center justify-between gap-3 border-b py-3 last:border-b-0', GLASS_DIVIDER)}>
                        <div className="min-w-0">
                          <p className={clsx('truncate text-[15px] font-medium', item.isActive ? 'text-text-primary' : 'text-text-muted line-through')}>{item.name}</p>
                          <p className="mt-0.5 flex items-center gap-2 text-[12px] text-text-muted">
                            {item.usageCount
                              ? `${item.usageCount} lançamento${item.usageCount !== 1 ? 's' : ''}`
                              : 'Sem lançamentos'}
                            {!item.isActive && <StatusBadge label="Desativada" tone="warning" subtle />}
                          </p>
                        </div>
                        <span className="flex shrink-0 items-center gap-1">
                          {canEdit && (
                            <>
                              <Button variant="ghost" size="sm" onClick={() => setDialog({ category: item, group: item.group })}>
                                Editar
                              </Button>
                              <Button variant="ghost" size="sm" onClick={() => void toggleActive(item)}>
                                {item.isActive ? 'Desativar' : 'Reativar'}
                              </Button>
                            </>
                          )}
                          {canDelete &&
                            item.usageCount === 0 &&
                            (confirmDelete === item.id ? (
                              <>
                                <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(null)}>
                                  Não
                                </Button>
                                <Button variant="danger" size="sm" onClick={() => void run(() => deleteExpenseCategory(item.id), 'Categoria excluída.')}>
                                  Excluir
                                </Button>
                              </>
                            ) : (
                              <Button variant="ghost" size="sm" onClick={() => setConfirmDelete(item.id)}>
                                Excluir
                              </Button>
                            ))}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </SectionCard>
            );
          })}
        </div>
      )}

      <CategoryDialog
        open={dialog !== null}
        category={dialog?.category ?? null}
        defaultGroup={dialog?.group ?? 'administrative'}
        onClose={() => setDialog(null)}
        onSaved={() => {
          setDialog(null);
          refresh();
        }}
      />
    </div>
  );
};

export default ExpenseCategoriesPage;
