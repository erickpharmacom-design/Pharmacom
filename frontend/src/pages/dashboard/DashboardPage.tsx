import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import clsx from "clsx";
import * as Tooltip from "@radix-ui/react-tooltip";
import { toast } from "sonner";
import PageHeader from "@/components/ui/PageHeader";
import RefreshButton from "@/components/ui/RefreshButton";
import { useRefreshDashboard } from "./dashboardQueries";
import { DASHBOARD_TABS, isDashboardTab, type DashboardTab } from "./bi/tabs";
import { periodLabel, rangeForPreset, type Period } from "./bi/period";
import { PeriodFilter } from "./bi/ui";
import ExecutiveTab from "./bi/ExecutiveTab";
import CommercialTab from "./bi/CommercialTab";
import PartnersTab from "./bi/PartnersTab";
import ClientsTab from "./bi/ClientsTab";
import FinanceTab from "./bi/FinanceTab";
import OperationTab from "./bi/OperationTab";
import { DashboardExportProvider, ExportExcelButton } from "./bi/excelExport";
import StockExportDialog from "./bi/StockExportDialog";
import { Boxes } from "lucide-react";

// Central de indicadores em abas. A Visão executiva olha sempre o mês atual; as abas com
// "usesPeriod" seguem o filtro de período (global para elas). Os pedidos ficam em /orders.
const DashboardPage = () => {
  const [params, setParams] = useSearchParams();
  const requestedTab = params.get("aba");
  const tab: DashboardTab = isDashboardTab(requestedTab)
    ? requestedTab
    : "executive";
  const tabMeta = DASHBOARD_TABS.find((item) => item.id === tab)!;

  const [period, setPeriod] = useState<Period>(() => ({
    preset: "month",
    ...rangeForPreset("month"),
  }));
  const [refreshing, setRefreshing] = useState(false);
  const [stockExportOpen, setStockExportOpen] = useState(false);
  const refreshDashboard = useRefreshDashboard();

  const goTo = (next: DashboardTab) => {
    setParams(next === "executive" ? {} : { aba: next });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  const refresh = async () => {
    setRefreshing(true);
    const updated = await refreshDashboard();
    setRefreshing(false);
    if (updated) {
      toast.success("Dados atualizados", {
        description: "Os indicadores foram atualizados.",
      });
    } else {
      toast.error("Não foi possível atualizar", {
        description: "Tente novamente em alguns instantes.",
      });
    }
  };

  const monthLabel = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
  }).format(new Date());

  return (
    <Tooltip.Provider delayDuration={250} skipDelayDuration={150}>
      <DashboardExportProvider key={tab}>
        <div className="space-y-6">
          <PageHeader
            title="Início"
            description={
              tabMeta.usesPeriod
                ? `${tabMeta.label} · ${periodLabel(period)}`
                : tab === "executive"
                  ? `Visão executiva · ${monthLabel.charAt(0).toUpperCase()}${monthLabel.slice(1)}`
                  : tabMeta.label
            }
            action={
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setStockExportOpen(true)}
                  title="Baixar o saldo atual dos produtos em Excel"
                  className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary"
                >
                  <Boxes className="h-4 w-4" aria-hidden="true" />
                  Saldo
                </button>
                <ExportExcelButton
                  tabLabel={tabMeta.label}
                  suffix={
                    tabMeta.usesPeriod
                      ? `${period.startDate}-a-${period.endDate}`
                      : new Date().toISOString().slice(0, 7)
                  }
                />
                <RefreshButton
                  onClick={() => void refresh()}
                  loading={refreshing}
                  label="Atualizar indicadores"
                />
              </div>
            }
            compact
          />

          <div className="space-y-3">
            <nav
              className="-mx-4 flex gap-1 overflow-x-auto border-b border-white/[0.06] px-4 [scrollbar-width:none] sm:mx-0 sm:px-0 [&::-webkit-scrollbar]:hidden"
              aria-label="Áreas do dashboard"
            >
              {DASHBOARD_TABS.map((item) => {
                const active = item.id === tab;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => goTo(item.id)}
                    aria-current={active ? "page" : undefined}
                    className={clsx(
                      "-mb-px shrink-0 whitespace-nowrap border-b-2 px-3 pb-2.5 pt-1 text-[14px] transition-colors",
                      active
                        ? "border-primary font-medium text-text-primary"
                        : "border-transparent text-text-secondary hover:text-text-primary",
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </nav>

            {tabMeta.usesPeriod && (
              <PeriodFilter period={period} onChange={setPeriod} />
            )}
          </div>

          {tab === "executive" && <ExecutiveTab onTab={goTo} />}
          {tab === "commercial" && <CommercialTab period={period} />}
          {tab === "partners" && <PartnersTab period={period} />}
          {tab === "clients" && <ClientsTab period={period} />}
          {tab === "finance" && <FinanceTab period={period} />}
          {tab === "operation" && <OperationTab period={period} />}
        </div>
        <StockExportDialog
          open={stockExportOpen}
          onClose={() => setStockExportOpen(false)}
        />
      </DashboardExportProvider>
    </Tooltip.Provider>
  );
};

export default DashboardPage;
