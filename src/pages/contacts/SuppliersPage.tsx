import { ReactNode, useEffect, useState } from 'react';
import { Pencil, Plus, X } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import DataTable from '@/components/ui/DataTable';
import { getSuppliersMini } from '@/services/contacts.service';
import { Supplier } from '@/types/domain';
import { formatPhoneBR, isValidPhoneBR } from '@/utils/format';

interface SupplierFormState {
  name: string;
  contact: string;
  phone: string;
  city: string;
  state: string;
}

interface ModalShellProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

const emptyFormState: SupplierFormState = {
  name: '',
  contact: '',
  phone: '',
  city: '',
  state: ''
};

const createSupplierId = () => `sup-${Date.now().toString(36)}`;
const modalLabelClassName =
  'text-[11px] font-semibold tracking-[0.08em] text-[#b8c3d2] uppercase';
const modalInputClassName =
  'w-full bg-[#0f1824] border border-[#2a3a4f] rounded-lg py-3 px-4 text-sm text-[#eef3f9] placeholder:text-[#8190a5] focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary/70';

const ModalShell = ({ open, title, onClose, children }: ModalShellProps) => {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/75 backdrop-blur-md flex items-center justify-center p-4"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
      role="presentation"
    >
      <div
        className="w-full max-w-xl bg-[#111b2a] border border-[#223347] rounded-2xl p-6 shadow-[0_28px_70px_rgba(0,0,0,0.55)]"
        role="dialog"
        aria-modal="true"
      >
        <div className="flex items-center justify-between gap-4 mb-5">
          <h3 className="text-xl font-semibold text-[#e7eef8]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            className="h-9 w-9 rounded-full border border-[#2d4259] text-[#b8c3d2] hover:text-white hover:border-[#57779a] transition-colors flex items-center justify-center"
            aria-label="Fechar janela"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
};

const SuppliersPage = () => {
  const [supplierList, setSupplierList] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingSupplierId, setEditingSupplierId] = useState<string | null>(null);
  const [formState, setFormState] = useState<SupplierFormState>(emptyFormState);
  const [formError, setFormError] = useState<string | null>(null);

  const [supplierToDelete, setSupplierToDelete] = useState<Supplier | null>(null);

  useEffect(() => {
    let active = true;

    getSuppliersMini()
      .then((suppliersData) => {
        if (!active) return;
        setSupplierList(suppliersData.map((supplier) => ({ ...supplier })));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const updateFormField = <K extends keyof SupplierFormState>(
    key: K,
    value: SupplierFormState[K]
  ) => {
    setFormState((current) => ({ ...current, [key]: value }));
  };

  const closeEditorModal = () => {
    setIsEditorOpen(false);
    setEditingSupplierId(null);
    setFormError(null);
  };

  const openCreateModal = () => {
    setEditingSupplierId(null);
    setFormError(null);
    setFormState(emptyFormState);
    setIsEditorOpen(true);
  };

  const openEditModal = (supplier: Supplier) => {
    setEditingSupplierId(supplier.id);
    setFormError(null);
    setFormState({
      name: supplier.name,
      contact: supplier.contact,
      phone: formatPhoneBR(supplier.phone),
      city: supplier.city,
      state: supplier.state
    });
    setIsEditorOpen(true);
  };

  const handleSaveSupplier = () => {
    const normalized: SupplierFormState = {
      name: formState.name.trim(),
      contact: formState.contact.trim(),
      phone: formatPhoneBR(formState.phone),
      city: formState.city.trim(),
      state: formState.state.trim().toUpperCase()
    };

    if (!normalized.name || !normalized.contact || !normalized.phone || !normalized.city || !normalized.state) {
      setFormError('Preencha todos os campos para salvar.');
      return;
    }

    if (!isValidPhoneBR(normalized.phone)) {
      setFormError('Telefone invalido. Use padrao com DDD, ex: (11) 99999-9999.');
      return;
    }

    if (editingSupplierId) {
      setSupplierList((current) =>
        current.map((supplier) =>
          supplier.id === editingSupplierId
            ? {
                ...supplier,
                ...normalized
              }
            : supplier
        )
      );
    } else {
      setSupplierList((current) => [
        {
          id: createSupplierId(),
          ...normalized
        },
        ...current
      ]);
    }

    closeEditorModal();
  };

  const handleDeleteSupplier = () => {
    if (!supplierToDelete) return;

    setSupplierList((current) =>
      current.filter((supplier) => supplier.id !== supplierToDelete.id)
    );
    setSupplierToDelete(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Fornecedores"
        description="Parceiros de abastecimento"
        action={
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 rounded-xl bg-primary text-background font-semibold hover:bg-primary-dark transition inline-flex items-center gap-2"
          >
            <Plus className="h-4 w-4" />
            Adicionar fornecedor
          </button>
        }
      />

      <SectionCard>
        {loading ? (
          <p className="text-sm text-text-secondary">Carregando fornecedores...</p>
        ) : (
          <>
            <DataTable
              data={supplierList}
              columns={[
                { key: 'name', header: 'Fornecedor' },
                { key: 'contact', header: 'Contato' },
                {
                  key: 'phone',
                  header: 'Telefone',
                  render: (row) => formatPhoneBR(row.phone)
                },
                {
                  key: 'city',
                  header: 'Cidade',
                  render: (row) => `${row.city}/${row.state}`
                },
                {
                  key: 'actions',
                  header: 'Acoes',
                  width: '120px',
                  align: 'center',
                  render: (row) => (
                    <div className="flex items-center justify-center gap-2">
                      <button
                        type="button"
                        onClick={() => openEditModal(row)}
                        className="h-8 w-8 rounded-lg border border-white/10 hover:border-primary/60 text-text-secondary hover:text-primary transition-colors flex items-center justify-center"
                        aria-label={`Editar ${row.name}`}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setSupplierToDelete(row)}
                        className="h-8 w-8 rounded-lg border border-white/10 hover:border-rose-400/60 text-text-secondary hover:text-rose-300 transition-colors flex items-center justify-center"
                        aria-label={`Excluir ${row.name}`}
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  )
                }
              ]}
            />

            {!supplierList.length && (
              <p className="text-sm text-text-secondary mt-4">
                Nenhum fornecedor cadastrado.
              </p>
            )}
          </>
        )}
      </SectionCard>

      <ModalShell
        open={isEditorOpen}
        onClose={closeEditorModal}
        title={editingSupplierId ? 'Editar fornecedor' : 'Adicionar fornecedor'}
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            handleSaveSupplier();
          }}
        >
          <div className="space-y-2">
            <label className={modalLabelClassName}>Fornecedor</label>
            <input
              type="text"
              value={formState.name}
              onChange={(event) => updateFormField('name', event.target.value)}
              className={modalInputClassName}
              placeholder="Nome da empresa"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className={modalLabelClassName}>Contato</label>
              <input
                type="text"
                value={formState.contact}
                onChange={(event) => updateFormField('contact', event.target.value)}
                className={modalInputClassName}
                placeholder="Nome da pessoa"
              />
            </div>
            <div className="space-y-2">
              <label className={modalLabelClassName}>Telefone</label>
              <input
                type="text"
                value={formState.phone}
                onChange={(event) => updateFormField('phone', formatPhoneBR(event.target.value))}
                inputMode="numeric"
                autoComplete="tel"
                maxLength={19}
                className={modalInputClassName}
                placeholder="(11) 99999-9999"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className={modalLabelClassName}>Cidade</label>
              <input
                type="text"
                value={formState.city}
                onChange={(event) => updateFormField('city', event.target.value)}
                className={modalInputClassName}
                placeholder="Cidade"
              />
            </div>
            <div className="space-y-2">
              <label className={modalLabelClassName}>UF</label>
              <input
                type="text"
                value={formState.state}
                onChange={(event) => updateFormField('state', event.target.value.toUpperCase())}
                maxLength={2}
                className={modalInputClassName}
                placeholder="SP"
              />
            </div>
          </div>

          {formError && (
            <p className="text-sm text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
              {formError}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={closeEditorModal}
              className="px-4 py-2 rounded-lg border border-[#47637f] text-[#d8e2ee] hover:bg-white/5 hover:border-[#6f93b7] transition-colors"
            >
              Cancelar
            </button>
            <button
              type="submit"
              className="px-4 py-2 rounded-lg bg-primary text-background font-semibold hover:bg-primary-dark transition-colors"
            >
              Salvar
            </button>
          </div>
        </form>
      </ModalShell>

      <ModalShell
        open={Boolean(supplierToDelete)}
        onClose={() => setSupplierToDelete(null)}
        title="Confirmar exclusao"
      >
        <p className="text-sm text-text-secondary">
          Tem certeza que deseja excluir o fornecedor{' '}
          <span className="text-white font-medium">{supplierToDelete?.name}</span>?
          Essa acao nao pode ser desfeita.
        </p>

        <div className="flex items-center justify-end gap-3 mt-6">
          <button
            type="button"
            onClick={() => setSupplierToDelete(null)}
            className="px-4 py-2 rounded-lg border border-white/15 text-text-secondary hover:text-white hover:border-white/30 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleDeleteSupplier}
            className="px-4 py-2 rounded-lg bg-rose-500/90 text-white font-semibold hover:bg-rose-500 transition-colors"
          >
            Excluir fornecedor
          </button>
        </div>
      </ModalShell>
    </div>
  );
};

export default SuppliersPage;
