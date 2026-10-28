import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import clsx from 'clsx';
import * as DropdownMenu from '@radix-ui/react-dropdown-menu';
import { ExternalLink, MoreHorizontal, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/ui/PageHeader';
import FilterBar from '@/components/ui/FilterBar';
import Button from '@/components/ui/Button';
import ModalShell from '@/components/ui/ModalShell';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
import { GLASS_CARD, GLASS_CARD_INTERACTIVE, GLASS_DIVIDER, GLASS_INPUT, GLASS_POPOVER, MODAL_BG } from '@/styles/glass';
import {
  createBrand,
  deactivateBrand,
  getActiveBrandsCatalog,
  ProductBrandOption,
  updateBrand
} from '@/services/products.service';

type BrandFormState = {
  name: string;
  description: string;
  logoUrl: string;
};

const labelClassName = 'block text-[13px] text-text-secondary';
const inputClassName = `h-11 w-full min-w-0 px-3.5 text-sm text-text-primary placeholder:text-text-muted ${GLASS_INPUT}`;
const textAreaClassName = `${inputClassName} h-auto min-h-[112px] resize-y py-2.5`;

// Desktop: colunas alinhadas sob um cabeçalho discreto. Celular: nome e descrição, ações à direita.
const BRAND_GRID = 'md:grid md:grid-cols-[minmax(0,1fr)_9rem_9rem_2.25rem] md:items-start md:gap-6';

const menuItemCls =
  'flex h-9 cursor-pointer select-none items-center gap-2.5 rounded-md px-2.5 text-sm text-text-primary outline-none data-[highlighted]:bg-white/[0.07] data-[disabled]:pointer-events-none data-[disabled]:opacity-50';

const emptyBrandForm: BrandFormState = {
  name: '',
  description: '',
  logoUrl: ''
};

const normalizeSearchText = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .trim();

const formatDateTime = (value?: string) => {
  if (!value) return '-';

  const parsedDate = new Date(value);
  if (Number.isNaN(parsedDate.getTime())) return value;

  return new Intl.DateTimeFormat('pt-BR', {
    dateStyle: 'short',
    timeStyle: 'short'
  }).format(parsedDate);
};

const getDescriptionPreview = (value?: string) => {
  const normalized = (value ?? '').replace(/\s+/g, ' ').trim();
  if (!normalized) return '-';
  if (normalized.length <= 140) return normalized;
  return `${normalized.slice(0, 137).trimEnd()}...`;
};

const toBrandFormState = (brand?: ProductBrandOption | null): BrandFormState => ({
  name: brand?.name ?? '',
  description: brand?.description ?? '',
  logoUrl: brand?.logoUrl ?? ''
});

const BrandsPage = () => {
  const [brands, setBrands] = useState<ProductBrandOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [listError, setListError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: 'success' | 'error'; message: string } | null>(
    null
  );
  const [searchQuery, setSearchQuery] = useState('');

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingBrand, setEditingBrand] = useState<ProductBrandOption | null>(null);
  const [formState, setFormState] = useState<BrandFormState>(emptyBrandForm);
  const [formError, setFormError] = useState<string | null>(null);
  const [savingBrand, setSavingBrand] = useState(false);

  const [brandToDelete, setBrandToDelete] = useState<ProductBrandOption | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingBrand, setDeletingBrand] = useState(false);

  const loadBrands = useCallback(async ({ force = false }: { force?: boolean } = {}) => {
    setListError(null);
    setRefreshing(true);

    try {
      const response = await getActiveBrandsCatalog({ force });
      setBrands(response);
      return true;
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Não foi possível carregar as marcas agora.';
      setListError(message);
      return false;
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  const refreshBrands = useCallback(async () => {
    const updated = await loadBrands({ force: true });
    if (updated) {
      toast.success('Marcas atualizadas', {
        description: 'Os dados desta página foram atualizados com sucesso.'
      });
    } else {
      toast.error('Não foi possível atualizar', {
        description: 'Tente novamente em alguns instantes.'
      });
    }
  }, [loadBrands]);

  useEffect(() => {
    void loadBrands({ force: true });
  }, [loadBrands]);

  const filteredBrands = useMemo(() => {
    const term = normalizeSearchText(searchQuery);
    if (!term) return brands;

    return brands.filter((brand) => {
      const haystacks = [
        brand.name,
        brand.description ?? '',
        brand.logoUrl ?? ''
      ].map(normalizeSearchText);
      return haystacks.some((value) => value.includes(term));
    });
  }, [brands, searchQuery]);

  const resetEditor = () => {
    setEditingBrand(null);
    setFormState(emptyBrandForm);
    setFormError(null);
  };

  const openCreateEditor = () => {
    resetEditor();
    setFeedback(null);
    setIsEditorOpen(true);
  };

  const openEditEditor = (brand: ProductBrandOption) => {
    setEditingBrand(brand);
    setFormState(toBrandFormState(brand));
    setFormError(null);
    setFeedback(null);
    setIsEditorOpen(true);
  };

  const closeEditor = () => {
    if (savingBrand) return;
    setIsEditorOpen(false);
    resetEditor();
  };

  const handleFormSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (savingBrand) return;

    const trimmedName = formState.name.trim();
    if (!trimmedName) {
      setFormError('Informe o nome da marca.');
      return;
    }

    setSavingBrand(true);
    setFormError(null);

    try {
      if (editingBrand) {
        await updateBrand({
          id: editingBrand.id,
          name: trimmedName,
          description: formState.description.trim() || undefined,
          logo_url: formState.logoUrl.trim() || null,
          is_active: true
        });
      } else {
        await createBrand({
          name: trimmedName,
          description: formState.description.trim() || undefined,
          logo_url: formState.logoUrl.trim() || null,
          is_active: true
        });
      }

      await loadBrands({ force: true });
      setFeedback({
        tone: 'success',
        message: editingBrand
          ? `Marca ${trimmedName} atualizada com sucesso.`
          : `Marca ${trimmedName} criada com sucesso.`
      });
      setIsEditorOpen(false);
      resetEditor();
    } catch (error) {
      setFormError(
        error instanceof Error
          ? error.message
          : editingBrand
            ? 'Falha ao atualizar marca.'
            : 'Falha ao criar marca.'
      );
    } finally {
      setSavingBrand(false);
    }
  };

  const handleDeleteBrand = async () => {
    if (!brandToDelete || deletingBrand) return;

    setDeletingBrand(true);
    setDeleteError(null);

    try {
      await deactivateBrand(brandToDelete.id);
      await loadBrands({ force: true });
      setFeedback({
        tone: 'success',
        message: `Marca ${brandToDelete.name} removida da lista ativa.`
      });
      setBrandToDelete(null);
    } catch (error) {
      setDeleteError(error instanceof Error ? error.message : 'Falha ao remover marca.');
    } finally {
      setDeletingBrand(false);
    }
  };


  const pageAction = (
    <Button variant="primary" onClick={openCreateEditor} className="w-full sm:w-auto">
      <Plus className="h-4 w-4" />
      Nova marca
    </Button>
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Marcas"
          description="Visualize, cadastre e mantenha o catálogo de marcas ativo."
          action={pageAction}
        />
        <ListPageSkeleton loadingLabel="Carregando marcas…" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Marcas"
        description="Visualize, cadastre e mantenha o catálogo de marcas ativo."
        action={pageAction}
      />

      <div className="space-y-3">
        <FilterBar
          searchPlaceholder="Buscar por marca, descrição ou logo"
          searchValue={searchQuery}
          onSearchChange={setSearchQuery}
          refreshing={refreshing}
          onRefresh={() => {
            void refreshBrands();
          }}
          refreshLabel="Atualizar marcas"
        />

        <p className="text-[13px] text-text-secondary" aria-live="polite">
          {refreshing
            ? 'Atualizando marcas…'
            : `${filteredBrands.length} ${filteredBrands.length === 1 ? 'marca ativa' : 'marcas ativas'}`}
        </p>

        {listError ? (
          <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{listError}</p>
        ) : null}
        {feedback ? (
          <p
            className={clsx(
              'rounded-lg px-3 py-2 text-sm',
              feedback.tone === 'success' ? 'bg-ok/10 text-ok' : 'bg-danger/10 text-danger'
            )}
          >
            {feedback.message}
          </p>
        ) : null}
      </div>

      {refreshing && filteredBrands.length === 0 ? (
        <div className="space-y-2" aria-busy="true" aria-label="Carregando marcas">
          {Array.from({ length: 5 }, (_, index) => (
            <div key={index} className={`flex flex-col gap-2 px-4 py-4 ${GLASS_CARD}`}>
              <span className="h-3.5 w-1/3 animate-pulse rounded bg-white/[0.06]" />
              <span className="h-3 w-1/2 animate-pulse rounded bg-white/[0.04]" />
            </div>
          ))}
        </div>
      ) : filteredBrands.length ? (
        <div className={clsx('min-w-0 transition-opacity', refreshing && 'opacity-60')} aria-busy={refreshing}>
          <div
            className={clsx('hidden px-4 pb-2.5 text-[12.5px] text-text-secondary', BRAND_GRID)}
            role="presentation"
          >
            <span>Marca</span>
            <span>Logo</span>
            <span className="text-right">Atualizado em</span>
            <span />
          </div>

          <ul className="space-y-2">
            {filteredBrands.map((brand) => (
              <li
                key={brand.id || brand.name}
                onClick={() => openEditEditor(brand)}
                className={clsx(
                  'flex cursor-pointer items-start gap-3 px-4 py-3.5',
                  GLASS_CARD_INTERACTIVE,
                  BRAND_GRID
                )}
              >
                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={(event) => {
                      event.stopPropagation();
                      openEditEditor(brand);
                    }}
                    className="block max-w-full truncate text-left text-[15px] font-medium text-text-primary"
                  >
                    {brand.name}
                  </button>
                  {brand.description?.trim() ? (
                    <p
                      className="mt-0.5 line-clamp-2 text-[13px] text-text-secondary"
                      title={brand.description}
                    >
                      {getDescriptionPreview(brand.description)}
                    </p>
                  ) : null}
                  <p className="mt-1 text-[12.5px] tabular-nums text-text-muted md:hidden">
                    Atualizada em {formatDateTime(brand.updatedAt || brand.createdAt)}
                  </p>
                </div>

                <div className="hidden pt-0.5 md:block">
                  {brand.logoUrl ? (
                    <a
                      href={brand.logoUrl}
                      target="_blank"
                      rel="noreferrer"
                      onClick={(event) => event.stopPropagation()}
                      className="inline-flex items-center gap-1.5 text-[13px] text-primary transition-colors hover:text-text-primary"
                    >
                      Abrir logo
                      <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" />
                    </a>
                  ) : (
                    <span className="text-[13px] text-text-muted">Sem logo</span>
                  )}
                </div>

                <span className="hidden pt-0.5 text-right text-[13px] tabular-nums text-text-secondary md:block">
                  {formatDateTime(brand.updatedAt || brand.createdAt)}
                </span>

                <div className="flex justify-end">
                  <DropdownMenu.Root modal={false}>
                    <DropdownMenu.Trigger asChild>
                      <button
                        type="button"
                        onClick={(event) => event.stopPropagation()}
                        className="-mt-1.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary data-[state=open]:bg-white/[0.06] data-[state=open]:text-text-primary"
                        aria-label={`Ações de ${brand.name}`}
                      >
                        <MoreHorizontal className="h-[18px] w-[18px]" />
                      </button>
                    </DropdownMenu.Trigger>
                    <DropdownMenu.Portal>
                      <DropdownMenu.Content
                        align="end"
                        sideOffset={4}
                        onClick={(event) => event.stopPropagation()}
                        className={`z-50 min-w-[11rem] rounded-xl p-1 ${GLASS_POPOVER}`}
                      >
                        <DropdownMenu.Item className={menuItemCls} onSelect={() => openEditEditor(brand)}>
                          <Pencil className="h-4 w-4 text-text-secondary" /> Editar
                        </DropdownMenu.Item>
                        {brand.logoUrl ? (
                          <DropdownMenu.Item
                            className={clsx(menuItemCls, 'md:hidden')}
                            onSelect={() => window.open(brand.logoUrl ?? undefined, '_blank', 'noopener,noreferrer')}
                          >
                            <ExternalLink className="h-4 w-4 text-text-secondary" /> Abrir logo
                          </DropdownMenu.Item>
                        ) : null}
                        <DropdownMenu.Separator className="my-1 h-px bg-line" />
                        <DropdownMenu.Item
                          className={clsx(menuItemCls, 'text-danger data-[highlighted]:bg-danger/10')}
                          disabled={brand.id <= 0}
                          onSelect={() => {
                            setDeleteError(null);
                            setBrandToDelete(brand);
                          }}
                        >
                          <Trash2 className="h-4 w-4" /> Remover
                        </DropdownMenu.Item>
                      </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Root>
                </div>
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className={`py-12 text-center ${GLASS_CARD}`}>
          <p className="text-[15px] font-medium text-text-primary">Nenhuma marca encontrada</p>
          <p className="mt-1 text-sm text-text-secondary">
            Ajuste a busca ou cadastre uma nova marca para começar.
          </p>
        </div>
      )}

      <ModalShell
        open={isEditorOpen}
        onClose={closeEditor}
        title={editingBrand ? 'Editar marca' : 'Nova marca'}
        panelClassName={`w-[min(560px,94vw)] lg:w-[min(640px,94vw)] ${MODAL_BG}`}
      >
        <form onSubmit={handleFormSubmit} className="space-y-5">
          {formError ? (
            <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{formError}</p>
          ) : null}

          <div className="grid gap-4">
            <label className="block space-y-1.5">
              <span className={labelClassName}>Nome da marca *</span>
              <input
                className={inputClassName}
                value={formState.name}
                onChange={(event) =>
                  setFormState((current) => ({ ...current, name: event.target.value }))
                }
                placeholder="Ex.: Pharmacom"
              />
            </label>

            <label className="block space-y-1.5">
              <span className={labelClassName}>Descrição</span>
              <textarea
                className={textAreaClassName}
                value={formState.description}
                onChange={(event) =>
                  setFormState((current) => ({ ...current, description: event.target.value }))
                }
                placeholder="Resumo comercial da marca"
              />
            </label>

            <label className="block space-y-1.5">
              <span className={labelClassName}>URL do logo</span>
              <input
                className={inputClassName}
                value={formState.logoUrl}
                onChange={(event) =>
                  setFormState((current) => ({ ...current, logoUrl: event.target.value }))
                }
                placeholder="https://..."
              />
            </label>
          </div>

          {editingBrand?.createdAt || editingBrand?.updatedAt ? (
            <p className="text-[12.5px] tabular-nums text-text-muted">
              {[
                editingBrand?.createdAt ? `Criada em ${formatDateTime(editingBrand.createdAt)}` : null,
                editingBrand?.updatedAt ? `Atualizada em ${formatDateTime(editingBrand.updatedAt)}` : null
              ]
                .filter(Boolean)
                .join(' · ')}
            </p>
          ) : null}

          <div className={`flex flex-col-reverse gap-2 border-t ${GLASS_DIVIDER} pt-5 sm:flex-row sm:justify-end`}>
            <Button variant="ghost" onClick={closeEditor}>
              Cancelar
            </Button>
            <Button type="submit" variant="primary" disabled={savingBrand}>
              {savingBrand ? (
                <>
                  <ButtonSpinner />
                  {editingBrand ? 'Salvando…' : 'Criando…'}
                </>
              ) : editingBrand ? (
                'Salvar alterações'
              ) : (
                'Criar marca'
              )}
            </Button>
          </div>
        </form>
      </ModalShell>

      <ModalShell
        open={Boolean(brandToDelete)}
        onClose={() => {
          if (deletingBrand) return;
          setBrandToDelete(null);
          setDeleteError(null);
        }}
        title="Remover marca"
        panelClassName={`w-[min(520px,94vw)] ${MODAL_BG}`}
      >
        <div className="space-y-5">
          {deleteError ? (
            <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{deleteError}</p>
          ) : null}

          <div className="space-y-2 text-sm">
            <p className="text-text-primary">
              Tem certeza que deseja remover a marca{' '}
              <span className="font-semibold">{brandToDelete?.name}</span>?
            </p>
            <p className="text-text-secondary">
              A marca será inativada no banco de dados e deixará de aparecer na lista ativa.
            </p>
          </div>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button
              variant="ghost"
              onClick={() => {
                setBrandToDelete(null);
                setDeleteError(null);
              }}
              disabled={deletingBrand}
            >
              Cancelar
            </Button>
            <Button
              className="bg-danger/10"
              variant="danger"
              onClick={() => {
                void handleDeleteBrand();
              }}
              disabled={deletingBrand}
            >
              {deletingBrand ? (
                <>
                  <ButtonSpinner />
                  Removendo…
                </>
              ) : (
                'Remover marca'
              )}
            </Button>
          </div>
        </div>
      </ModalShell>
    </div>
  );
};

export default BrandsPage;
