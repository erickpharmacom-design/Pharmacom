export type DashboardTab = 'executive' | 'commercial' | 'partners' | 'clients' | 'finance' | 'operation';

export const DASHBOARD_TABS: { id: DashboardTab; label: string; usesPeriod: boolean }[] = [
  { id: 'executive', label: 'Visão executiva', usesPeriod: false },
  { id: 'commercial', label: 'Comercial', usesPeriod: true },
  { id: 'partners', label: 'Parceiros', usesPeriod: true },
  { id: 'clients', label: 'Clientes', usesPeriod: true },
  { id: 'finance', label: 'Financeiro', usesPeriod: true },
  { id: 'operation', label: 'Operação', usesPeriod: true }
];

export const isDashboardTab = (value: string | null): value is DashboardTab =>
  DASHBOARD_TABS.some((tab) => tab.id === value);
