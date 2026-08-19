import { FormEvent, useCallback, useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Tags, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import FilterBar from '@/components/ui/FilterBar';
import DataTable from '@/components/ui/DataTable';
import ModalShell from '@/components/ui/ModalShell';
import ListPageSkeleton from '@/components/ui/ListPageSkeleton';
import ButtonSpinner from '@/components/ui/ButtonSpinner';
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

const labelClassName =
  'text-[11px] font-semibold uppercase tracking-[0.08em] text-[#d0d9e8]';
const inputClassName =
  'w-full min-w-0 rounded-lg border border-white/12 bg-surface/70 px-4 py-3 text-sm text-[#eef3f9] placeholder:text-[#8fa0b8] transition focus:border-primary/80 focus:outline-none focus:ring-4 focus:ring-primary/25 hover:border-white/25';
const textAreaClassName = `${inputClassName} min-h-[112px] resize-y`;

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
    <button
      type="button"
      onClick={openCreateEditor}
      className="inline-flex items-center justify-center gap-2 rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark"
    >
      <Plus className="h-4 w-4" />
      Nova marca
    </button>
  );

  if (loading) {
    return (
      <div className="space-y-6">
        <PageHeader
          title="Marcas"
          description="Visualize, cadastre e mantenha o catálogo de marcas ativo."
          action={pageAction}
        />
        <SectionCard>
          <ListPageSkeleton loadingLabel="Carregando marcas..." />
        </SectionCard>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Marcas"
        description="Visualize, cadastre e mantenha o catálogo de marcas ativo."
        action={pageAction}
      />

      {refreshing ? (
        <div className="text-xs text-text-secondary">Atualizando marcas...</div>
      ) : null}
      {listError ? (
        <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
          {listError}
        </div>
      ) : null}
      {feedback ? (
        <div
          className={`rounded-xl px-4 py-3 text-sm ${
            feedback.tone === 'success'
              ? 'border border-emerald-400/40 bg-emerald-500/10 text-emerald-100'
              : 'border border-rose-400/40 bg-rose-500/10 text-rose-100'
          }`}
        >
          {feedback.message}
        </div>
      ) : null}

      <SectionCard padded={false}>
        <div className="border-b border-white/5 p-4">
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
        </div>

        <div className="p-4">
          {refreshing || filteredBrands.length ? (
            <DataTable
              data={filteredBrands}
              loading={refreshing}
              stickyHeader
              fixedLayout
              maxBodyHeight="min(70dvh, 44rem)"
              minTableWidth="1080px"
              scrollRegionLabel="Tabela de marcas"
              columns={[
                {
                  key: 'name',
                  header: 'Marca',
                  width: '15rem',
                  render: (row) => (
                    <div className="space-y-1">
                      <span className="block text-[1rem] font-semibold text-[#f2f7ff]">
                        {row.name}
                      </span>
                      <span className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-medium text-emerald-100">
                        <Tags className="h-3.5 w-3.5" />
                        Ativa
                      </span>
                    </div>
                  )
                },
                {
                  key: 'description',
                  header: 'Descrição',
                  width: '34rem',
                  render: (row) => (
                    <p
                      className="text-[0.96rem] leading-7 text-[#cad7e8]"
                      title={row.description || undefined}
                    >
                      {getDescriptionPreview(row.description)}
                    </p>
                  )
                },
                {
                  key: 'logoUrl',
                  header: 'Logo',
                  width: '16rem',
                  render: (row) =>
                    row.logoUrl ? (
                      <a
                        href={row.logoUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="text-sm font-medium text-[#8fc8f8] transition hover:text-[#b5dcff]"
                      >
                        Abrir logo
                      </a>
                    ) : (
                      <span className="text-[#8fa0b8]">Sem logo</span>
                    )
                },
                {
                  key: 'updatedAt',
                  header: 'Atualizado em',
                  width: '11rem',
                  render: (row) => (
                    <span className="text-[0.95rem] text-[#dbe7f7]">
                      {formatDateTime(row.updatedAt || row.createdAt)}
                    </span>
                  )
                },
                {
                  key: 'actions',
                  header: '',
                  width: '110px',
                  align: 'center',
                  stickyRight: true,
                  render: (row) => (
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditEditor(row)}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#d5e2f2] transition-all duration-200 hover:-translate-y-0.5 hover:border-primary/45 hover:bg-primary/10 hover:text-primary"
                        aria-label={`Editar ${row.name}`}
                        title="Editar marca"
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setDeleteError(null);
                          setBrandToDelete(row);
                        }}
                        disabled={row.id <= 0}
                        className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-white/20 bg-white/[0.03] text-[#f0c9cf] transition-all duration-200 hover:-translate-y-0.5 hover:border-rose-400/45 hover:bg-rose-500/10 hover:text-rose-100 disabled:cursor-not-allowed disabled:opacity-60"
                        aria-label={`Remover ${row.name}`}
                        title="Remover marca"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  )
                }
              ]}
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/10 bg-white/[0.02] px-6 py-12 text-center">
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary/12 text-primary">
                <Tags className="h-6 w-6" />
              </div>
              <div className="space-y-1">
                <p className="text-base font-semibold text-[#eef5ff]">
                  Nenhuma marca encontrada
                </p>
                <p className="text-sm text-[#8fa0b8]">
                  Ajuste a busca ou cadastre uma nova marca para começar.
                </p>
              </div>
            </div>
          )}
        </div>
      </SectionCard>

      <ModalShell
        open={isEditorOpen}
        onClose={closeEditor}
        title={editingBrand ? 'Editar marca' : 'Nova marca'}
        panelClassName="w-[min(760px,96vw)] border-[#223347] bg-[rgba(8,14,24,0.97)]"
      >
        <form onSubmit={handleFormSubmit} className="space-y-6">
          {formError ? (
            <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
              {formError}
            </div>
          ) : null}

          <div className="grid gap-4">
            <label className="space-y-2">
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

            <label className="space-y-2">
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

            <label className="space-y-2">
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
            <div className="rounded-xl border border-white/10 bg-white/[0.03] px-4 py-3 text-sm text-[#9fb2ca]">
              <p>Criada em: {formatDateTime(editingBrand?.createdAt)}</p>
              <p>Atualizada em: {formatDateTime(editingBrand?.updatedAt)}</p>
            </div>
          ) : null}

          <div className="flex justify-end gap-3 border-t border-white/10 pt-3">
            <button
              type="button"
              onClick={closeEditor}
              className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white"
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={savingBrand}
              className="inline-flex min-w-[160px] items-center justify-center gap-2 rounded-lg bg-primary px-5 py-2.5 text-sm font-semibold text-background shadow-[0_8px_20px_rgba(63,169,245,0.35)] transition hover:bg-primary-dark disabled:cursor-not-allowed disabled:opacity-60"
            >
              {savingBrand ? (
                <>
                  <ButtonSpinner className="text-background" />
                  {editingBrand ? 'Salvando...' : 'Criando...'}
                </>
              ) : editingBrand ? (
                'Salvar alterações'
              ) : (
                'Criar marca'
              )}
            </button>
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
        panelClassName="w-[min(520px,94vw)] border-[#223347] bg-[rgba(8,14,24,0.97)]"
      >
        <div className="space-y-5">
          {deleteError ? (
            <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 px-4 py-3 text-sm text-rose-100">
              {deleteError}
            </div>
          ) : null}

          <div className="space-y-2 text-sm text-[#d8e5f4]">
            <p>
              Tem certeza que deseja remover a marca{' '}
              <span className="font-semibold text-white">{brandToDelete?.name}</span>?
            </p>
            <p className="text-[#9fb2ca]">
              A marca será inativada no banco de dados e deixará de aparecer na lista ativa.
            </p>
          </div>

          <div className="flex justify-end gap-3">
            <button
              type="button"
              onClick={() => {
                setBrandToDelete(null);
                setDeleteError(null);
              }}
              disabled={deletingBrand}
              className="rounded-lg border border-white/20 px-4 py-2 text-sm font-medium text-[#cdd9e7] transition hover:border-white/40 hover:bg-white/5 hover:text-white disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancelar
            </button>
            <button
              type="button"
              onClick={() => {
                void handleDeleteBrand();
              }}
              disabled={deletingBrand}
              className="inline-flex min-w-[170px] items-center justify-center gap-2 rounded-lg bg-rose-500 px-5 py-2.5 text-sm font-semibold text-white shadow-[0_8px_20px_rgba(244,63,94,0.28)] transition hover:bg-rose-400 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {deletingBrand ? (
                <>
                  <ButtonSpinner className="text-white" />
                  Removendo...
                </>
              ) : (
                'Remover marca'
              )}
            </button>
          </div>
        </div>
      </ModalShell>
    </div>
  );
};

export default BrandsPage;
