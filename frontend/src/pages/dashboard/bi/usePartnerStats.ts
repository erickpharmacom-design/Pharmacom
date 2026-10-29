import { useMemo } from 'react';
import type { AthleteAcquisitionSale, PartnerProfileType } from '@/services/athletes.service';
import { useAthleteAcquisitionSales, useAthleteLeads, useAthletesPerformance } from '../dashboardQueries';

export interface PartnerPeriodStats {
  id: string;
  name: string;
  profileType: PartnerProfileType;
  revenue: number;
  acquisitions: number;
  leads: number;
  /** Aquisições ÷ leads (%), null sem leads no período. */
  conversion: number | null;
  sales: AthleteAcquisitionSale[];
  /** Leads do período (data de cadastro + telefone), para quebrar por dia/semana/mês. */
  leadEntries: { date: string; phone: string }[];
}

const inRange = (iso: string | null | undefined, startDate: string, endDate: string) => {
  const day = (iso ?? '').slice(0, 10);
  return Boolean(day) && day >= startDate && day <= endDate;
};

/**
 * Números dos parceiros num período, a partir das vendas atribuídas (data da venda) e dos leads
 * ativos (data de cadastro, telefones distintos — mesma contagem do relatório geral).
 */
export const usePartnerStats = (startDate: string, endDate: string) => {
  const performance = useAthletesPerformance();
  const sales = useAthleteAcquisitionSales();
  const leads = useAthleteLeads();

  const partners = useMemo<PartnerPeriodStats[]>(() => {
    const base = performance.data ?? [];
    const salesByPartner = new Map<string, AthleteAcquisitionSale[]>();
    (sales.data ?? []).forEach((sale) => {
      if (!inRange(sale.saleDate ?? sale.soldAt, startDate, endDate)) return;
      const list = salesByPartner.get(sale.athleteId) ?? [];
      list.push(sale);
      salesByPartner.set(sale.athleteId, list);
    });
    const leadPhones = new Map<string, Set<string>>();
    const leadEntries = new Map<string, { date: string; phone: string }[]>();
    (leads.data ?? []).forEach((lead) => {
      if (!inRange(lead.createdAt, startDate, endDate)) return;
      const entries = leadEntries.get(lead.athleteId) ?? [];
      entries.push({ date: lead.createdAt ?? '', phone: lead.phone });
      leadEntries.set(lead.athleteId, entries);
      const phones = leadPhones.get(lead.athleteId) ?? new Set<string>();
      phones.add(lead.phone.replace(/\D/g, ''));
      leadPhones.set(lead.athleteId, phones);
    });
    return base
      .map((partner) => {
        const partnerSales = (salesByPartner.get(partner.athleteId) ?? []).sort((left, right) =>
          (right.soldAt ?? '').localeCompare(left.soldAt ?? '')
        );
        const leadsCount = leadPhones.get(partner.athleteId)?.size ?? 0;
        const revenue = partnerSales.reduce((sum, sale) => sum + sale.saleAmount, 0);
        return {
          id: partner.athleteId,
          name: partner.athleteName,
          profileType: partner.profileType,
          revenue,
          acquisitions: partnerSales.length,
          leads: leadsCount,
          conversion: leadsCount > 0 ? (partnerSales.length / leadsCount) * 100 : null,
          sales: partnerSales,
          leadEntries: leadEntries.get(partner.athleteId) ?? []
        };
      })
      .sort((left, right) => right.revenue - left.revenue || right.leads - left.leads);
  }, [performance.data, sales.data, leads.data, startDate, endDate]);

  const loading = performance.isPending || sales.isPending || leads.isPending;
  // Sem parceiros ou sem vendas não há o que mostrar; sem leads, a tela segue e avisa.
  const error = (!performance.data && performance.error) || (!sales.data && sales.error) || null;
  const leadsError = !leads.data && leads.error ? leads.error : null;
  const refetch = () => {
    void performance.refetch();
    void sales.refetch();
    void leads.refetch();
  };

  return { partners, loading, error, leadsError, refetch };
};

export const summarizePartners = (partners: PartnerPeriodStats[]) => {
  const revenue = partners.reduce((sum, item) => sum + item.revenue, 0);
  const leads = partners.reduce((sum, item) => sum + item.leads, 0);
  const acquisitions = partners.reduce((sum, item) => sum + item.acquisitions, 0);
  return {
    count: partners.length,
    active: partners.filter((item) => item.revenue > 0 || item.leads > 0).length,
    revenue,
    leads,
    acquisitions,
    conversion: leads > 0 ? (acquisitions / leads) * 100 : null
  };
};
