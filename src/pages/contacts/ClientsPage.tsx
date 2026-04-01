import { ComponentProps, ReactNode, useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, X } from 'lucide-react';
import PageHeader from '@/components/ui/PageHeader';
import SectionCard from '@/components/ui/SectionCard';
import DataTable from '@/components/ui/DataTable';
import StatusBadge from '@/components/ui/StatusBadge';
import { getClients, getSellers } from '@/services/contacts.service';
import { Client, Seller } from '@/types/domain';
import { formatPhoneBR, isValidPhoneBR } from '@/utils/format';

type ClientStatus = Client['status'];
type StatusTone = NonNullable<ComponentProps<typeof StatusBadge>['tone']>;

interface ClientFormState {
  name: string;
  phone: string;
  city: string;
  state: string;
  sellerId: string;
  status: ClientStatus;
}

interface ModalShellProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}

const statusTone: Record<ClientStatus, StatusTone> = {
  ativo: 'success',
  risky: 'warning',
  inativo: 'danger'
};

const statusLabel: Record<ClientStatus, string> = {
  ativo: 'Ativo',
  risky: 'Risco',
  inativo: 'Inativo'
};

const emptyFormState: ClientFormState = {
  name: '',
  phone: '',
  city: '',
  state: '',
  sellerId: '',
  status: 'ativo'
};

const createClientId = () => `cli-${Date.now().toString(36)}`;
const modalLabelClassName =
  'text-[11px] font-semibold tracking-[0.08em] text-[#b8c3d2] uppercase';
const modalInputClassName =
  'w-full bg-[#0f1824] border border-[#2a3a4f] rounded-lg py-3 px-4 text-sm text-[#eef3f9] placeholder:text-[#8190a5] focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary/70';

const parseCityState = (value: string) => {
  const normalized = value.trim();
  if (!normalized) return { city: '', state: '' };

  const slashParts = normalized.split('/').map((part) => part.trim()).filter(Boolean);
  if (slashParts.length >= 2) {
    return {
      city: slashParts.slice(0, -1).join(' / '),
      state: slashParts[slashParts.length - 1].toUpperCase()
    };
  }

  const dashMatch = normalized.match(/^(.*?)[-–]\s*([A-Za-z]{2})$/);
  if (dashMatch) {
    return {
      city: dashMatch[1].trim(),
      state: dashMatch[2].toUpperCase()
    };
  }

  return { city: normalized, state: '' };
};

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
        className="w-full max-w-xl bg-[rgba(17,27,42,0.88)] backdrop-blur-xl border border-[#223347] rounded-2xl p-6 shadow-[0_28px_70px_rgba(0,0,0,0.55)]"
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

const ClientsPage = () => {
  const [clientList, setClientList] = useState<Client[]>([]);
  const [sellerList, setSellerList] = useState<Seller[]>([]);
  const [loading, setLoading] = useState(true);

  const [isEditorOpen, setIsEditorOpen] = useState(false);
  const [editingClientId, setEditingClientId] = useState<string | null>(null);
  const [formState, setFormState] = useState<ClientFormState>(emptyFormState);
  const [formError, setFormError] = useState<string | null>(null);

  const [clientToDelete, setClientToDelete] = useState<Client | null>(null);

  useEffect(() => {
    let active = true;

    Promise.all([getClients(), getSellers()])
      .then(([clientsData, sellersData]) => {
        if (!active) return;
        setClientList(clientsData.map((client) => ({ ...client })));
        setSellerList(sellersData.map((seller) => ({ ...seller })));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, []);

  const sellerMap = useMemo(
    () => Object.fromEntries(sellerList.map((seller) => [seller.id, seller.name])),
    [sellerList]
  );

  const openCreateModal = () => {
    setEditingClientId(null);
    setFormError(null);
    setFormState({
      ...emptyFormState,
      sellerId: sellerList[0]?.id || ''
    });
    setIsEditorOpen(true);
  };

  const openEditModal = (client: Client) => {
    const parsed = parseCityState(client.city);
    setEditingClientId(client.id);
    setFormError(null);
    setFormState({
      name: client.name,
      phone: formatPhoneBR(client.phone),
      city: parsed.city,
      state: parsed.state,
      sellerId: client.sellerId,
      status: 'ativo'
    });
    setIsEditorOpen(true);
  };

  const closeEditorModal = () => {
    setIsEditorOpen(false);
    setEditingClientId(null);
    setFormError(null);
  };

  const updateFormField = <K extends keyof ClientFormState>(
    key: K,
    value: ClientFormState[K]
  ) => {
    setFormState((current) => ({ ...current, [key]: value }));
  };

  const handleSaveClient = () => {
    const normalized: ClientFormState = {
      name: formState.name.trim(),
      phone: formatPhoneBR(formState.phone),
      city: formState.city.trim(),
      state: formState.state.trim().toUpperCase(),
      sellerId: formState.sellerId,
      status: 'ativo'
    };

    if (!normalized.name || !normalized.phone || !normalized.city || !normalized.state || !normalized.sellerId) {
      setFormError('Preencha todos os campos para salvar.');
      return;
    }

    if (!isValidPhoneBR(normalized.phone)) {
      setFormError('Telefone invalido. Use padrao com DDD, ex: (11) 99999-9999.');
      return;
    }

    if (!/^[A-Z]{2}$/.test(normalized.state)) {
      setFormError('UF invalida. Use 2 letras, ex: SP.');
      return;
    }

    const persistedCity = `${normalized.city}/${normalized.state}`;

    if (editingClientId) {
      setClientList((current) =>
        current.map((client) =>
          client.id === editingClientId
            ? {
                ...client,
                name: normalized.name,
                phone: normalized.phone,
                city: persistedCity,
                sellerId: normalized.sellerId,
                status: normalized.status
              }
            : client
        )
      );
    } else {
      setClientList((current) => [
        {
          id: createClientId(),
          name: normalized.name,
          phone: normalized.phone,
          city: persistedCity,
          sellerId: normalized.sellerId,
          status: normalized.status
        },
        ...current
      ]);
    }

    closeEditorModal();
  };

  const handleDeleteClient = () => {
    if (!clientToDelete) return;

    setClientList((current) =>
      current.filter((client) => client.id !== clientToDelete.id)
    );
    setClientToDelete(null);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Clientes"
        description="Gestao de contatos comerciais"
        action={
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2 rounded-xl bg-primary text-background font-semibold hover:bg-primary-dark transition inline-flex items-center gap-2"
          >
            <Plus className="h-4 w-4" />
            Adicionar cliente
          </button>
        }
      />

      <SectionCard>
        {loading ? (
          <p className="text-sm text-text-secondary">Carregando clientes...</p>
        ) : (
          <>
            <DataTable
              data={clientList}
              columns={[
                { key: 'name', header: 'Cliente' },
                {
                  key: 'phone',
                  header: 'Telefone',
                  render: (row) => formatPhoneBR(row.phone)
                },
                {
                  key: 'city',
                  header: 'Cidade',
                  render: (row) => parseCityState(row.city).city || '-'
                },
                {
                  key: 'state',
                  header: 'UF',
                  align: 'center',
                  width: '90px',
                  render: (row) => parseCityState(row.city).state || '-'
                },
                {
                  key: 'sellerId',
                  header: 'Vendedor',
                  render: (row) => sellerMap[row.sellerId] || '-'
                },
                {
                  key: 'status',
                  header: 'Status',
                  render: (row) => (
                    <StatusBadge
                      label={statusLabel[row.status]}
                      tone={statusTone[row.status]}
                    />
                  )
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
                        onClick={() => setClientToDelete(row)}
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

            {!clientList.length && (
              <p className="text-sm text-text-secondary mt-4">
                Nenhum cliente cadastrado.
              </p>
            )}
          </>
        )}
      </SectionCard>

      <ModalShell
        open={isEditorOpen}
        onClose={closeEditorModal}
        title={editingClientId ? 'Editar cliente' : 'Adicionar cliente'}
      >
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault();
            handleSaveClient();
          }}
        >
          <div className="space-y-2">
            <label className={modalLabelClassName}>
              Nome
            </label>
            <input
              type="text"
              value={formState.name}
              onChange={(event) => updateFormField('name', event.target.value)}
              className={modalInputClassName}
              placeholder="Nome do cliente"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <div className="space-y-2">
              <label className={modalLabelClassName}>
                Telefone
              </label>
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

            <div className="space-y-2">
              <label className={modalLabelClassName}>
                Cidade
              </label>
              <input
                type="text"
                value={formState.city}
                onChange={(event) => updateFormField('city', event.target.value)}
                className={modalInputClassName}
                placeholder="Cidade"
              />
            </div>

            <div className="space-y-2">
              <label className={modalLabelClassName}>
                UF
              </label>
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

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="space-y-2">
              <label className={modalLabelClassName}>
                Vendedor
              </label>
              <select
                value={formState.sellerId}
                onChange={(event) => updateFormField('sellerId', event.target.value)}
                className={modalInputClassName}
              >
                <option value="">Selecione</option>
                {sellerList.map((seller) => (
                  <option key={seller.id} value={seller.id}>
                    {seller.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-2">
              <label className={modalLabelClassName}>
                Status
              </label>
              <input
                type="text"
                value="Ativo"
                readOnly
                className={`${modalInputClassName} opacity-85 cursor-default`}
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
        open={Boolean(clientToDelete)}
        onClose={() => setClientToDelete(null)}
        title="Confirmar exclusao"
      >
        <p className="text-sm text-text-secondary">
          Tem certeza que deseja excluir o cliente{' '}
          <span className="text-white font-medium">{clientToDelete?.name}</span>?
          Essa acao nao pode ser desfeita.
        </p>

        <div className="flex items-center justify-end gap-3 mt-6">
          <button
            type="button"
            onClick={() => setClientToDelete(null)}
            className="px-4 py-2 rounded-lg border border-white/15 text-text-secondary hover:text-white hover:border-white/30 transition-colors"
          >
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleDeleteClient}
            className="px-4 py-2 rounded-lg bg-rose-500/90 text-white font-semibold hover:bg-rose-500 transition-colors"
          >
            Excluir cliente
          </button>
        </div>
      </ModalShell>
    </div>
  );
};

export default ClientsPage;
