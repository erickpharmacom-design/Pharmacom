// Exportação das abas do Início para Excel. Cada painel registra as tabelas que mostra
// (useExportSheets) e o botão do cabeçalho junta tudo da aba aberta numa planilha.
// A biblioteca só carrega quando alguém exporta.

import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { FileSpreadsheet } from 'lucide-react';
import { toast } from 'sonner';

export type ExportKind = 'text' | 'money' | 'int' | 'number' | 'pct' | 'date';
export type ExportCell = string | number | null | undefined;

export interface ExportColumn {
  label: string;
  /** money: R$ · pct: número em pontos percentuais (12.5 = 12,5%) · date: "AAAA-MM-DD". */
  kind?: ExportKind;
  width?: number;
}

export interface ExportSheet {
  name: string;
  columns: ExportColumn[];
  rows: ExportCell[][];
}

/** Planilhas prontas ou carregadas na hora (dados que a tela não tem em memória). */
export type ExportSource = ExportSheet[] | (() => Promise<ExportSheet[]>);

interface Registry {
  register: (id: string, source: ExportSource) => () => void;
}

const ExportContext = createContext<Registry | null>(null);
const registryRef = createContext<{ current: Map<string, ExportSource> } | null>(null);

export const DashboardExportProvider = ({ children }: { children: ReactNode }) => {
  const sources = useRef(new Map<string, ExportSource>());
  const register = useCallback((id: string, source: ExportSource) => {
    sources.current.set(id, source);
    return () => {
      if (sources.current.get(id) === source) sources.current.delete(id);
    };
  }, []);
  const [registry] = useState<Registry>(() => ({ register }));
  return (
    <registryRef.Provider value={sources}>
      <ExportContext.Provider value={registry}>{children}</ExportContext.Provider>
    </registryRef.Provider>
  );
};

/** Registra as tabelas de um painel na exportação da aba. `null` = ainda sem dados. */
export const useExportSheets = (id: string, source: ExportSource | null) => {
  const registry = useContext(ExportContext);
  useEffect(() => {
    if (!registry || !source) return;
    return registry.register(id, source);
  }, [registry, id, source]);
};

/** Linha de indicador: o valor vai na coluna do tipo dele (R$, % ou número). */
export interface KpiRow {
  label: string;
  money?: number | null;
  pct?: number | null;
  count?: number | null;
  detail?: string;
}

/** Cartões de indicadores numa planilha: Indicador · Valor (R$) · Percentual · Número · Detalhe. */
export const kpiSheet = (name: string, items: KpiRow[]): ExportSheet => ({
  name,
  columns: [
    { label: 'Indicador', width: 30 },
    { label: 'Valor (R$)', kind: 'money' },
    { label: 'Percentual', kind: 'pct', width: 12 },
    { label: 'Número', kind: 'number', width: 12 },
    { label: 'Detalhe', width: 50 }
  ],
  rows: items.map((item) => [item.label, item.money, item.pct, item.count, item.detail])
});

/** "2026-10" → "Out/2026". */
export const monthCell = (yyyyMm: string) => {
  const months = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
  const match = /^(\d{4})-(\d{2})/.exec(yyyyMm);
  return match ? `${months[Number(match[2]) - 1] ?? match[2]}/${match[1]}` : yyyyMm;
};

// ─── Planilha ─────────────────────────────────────────────────────────────────

const FORMAT: Partial<Record<ExportKind, string>> = {
  money: '"R$" #,##0.00',
  int: '#,##0',
  number: '#,##0.##',
  pct: '0.0%',
  date: 'dd/mm/yyyy'
};

const cell = (value: ExportCell, kind: ExportKind = 'text') => {
  if (value === null || value === undefined || value === '') return null;
  if (kind === 'text' || typeof value === 'string') {
    if (kind === 'date' && typeof value === 'string' && /^\d{4}-\d{2}-\d{2}/.test(value)) {
      const [y, m, d] = value.slice(0, 10).split('-').map(Number);
      return { value: new Date(Date.UTC(y, m - 1, d)), type: Date, format: FORMAT.date };
    }
    return { value: String(value), type: String };
  }
  if (!Number.isFinite(value)) return null;
  // '#,##0.##' deixa a vírgula sobrando em inteiros no Excel ("4,"): inteiro usa o formato sem casas.
  const format = kind === 'number' && Number.isInteger(value) ? FORMAT.int : FORMAT[kind];
  return { value: kind === 'pct' ? value / 100 : value, type: Number, format };
};

/** Nome de aba válido no Excel: até 31 caracteres, sem : \ / ? * [ ] e sem repetir. */
const sheetName = (name: string, used: Set<string>) => {
  const base = name.replace(/[:\\/?*[\]]/g, '-').slice(0, 31) || 'Planilha';
  let candidate = base;
  for (let index = 2; used.has(candidate.toLowerCase()); index += 1) candidate = `${base.slice(0, 27)} (${index})`;
  used.add(candidate.toLowerCase());
  return candidate;
};

export async function downloadSheets(fileName: string, sheets: ExportSheet[]) {
  const used = new Set<string>();
  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  await writeXlsxFile(
    sheets.map((sheet) => ({
      sheet: sheetName(sheet.name, used),
      stickyRowsCount: 1,
      columns: sheet.columns.map((column) => ({ width: column.width ?? (column.kind && column.kind !== 'text' ? 15 : 24) })),
      data: [
        sheet.columns.map((column) => ({ value: column.label, fontWeight: 'bold' as const, backgroundColor: '#E8EEF7' })),
        ...sheet.rows.map((row) => sheet.columns.map((column, index) => cell(row[index], column.kind)))
      ]
    })) as never
  ).toFile(fileName);
}

// ─── Botão ────────────────────────────────────────────────────────────────────

const slug = (value: string) =>
  value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

/** Exporta tudo o que a aba aberta registrou. */
export const ExportExcelButton = ({ tabLabel, suffix }: { tabLabel: string; suffix: string }) => {
  const sources = useContext(registryRef);
  const [busy, setBusy] = useState(false);

  const run = async () => {
    if (!sources) return;
    setBusy(true);
    try {
      const sheets = (await Promise.all([...sources.current.values()].map((source) => (typeof source === 'function' ? source() : source)))).flat();
      if (sheets.length === 0) {
        toast.info('Nada para exportar', { description: 'Espere os dados da aba carregarem e tente de novo.' });
        return;
      }
      await downloadSheets(`inicio-${slug(tabLabel)}-${slug(suffix)}.xlsx`, sheets);
    } catch {
      toast.error('Não foi possível gerar a planilha', { description: 'Tente novamente em alguns instantes.' });
    } finally {
      setBusy(false);
    }
  };

  return (
    <button
      type="button"
      onClick={() => void run()}
      disabled={busy}
      title={`Baixar ${tabLabel} em Excel`}
      className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg px-2.5 text-[13px] text-text-secondary transition-colors hover:bg-white/[0.06] hover:text-text-primary disabled:cursor-wait disabled:opacity-60"
    >
      <FileSpreadsheet className="h-4 w-4" aria-hidden="true" />
      {busy ? 'Gerando…' : 'Excel'}
    </button>
  );
};
