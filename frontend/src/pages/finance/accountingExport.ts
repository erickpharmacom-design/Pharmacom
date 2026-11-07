// Exportação mensal para o contador (RN-120): planilha com receitas, despesas e DRE, e PDF da DRE.
// As bibliotecas só carregam quando alguém exporta.

import type { AccountingExport } from '@/services/finance-reports.service';
import { categoryLabel } from './expenses';

const MONEY_FORMAT = '"R$" #,##0.00';
const MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
export const monthTitle = (month: string) => `${MONTHS[Number(month.slice(5, 7)) - 1]} de ${month.slice(0, 4)}`;
const br = (iso: string | null) => (iso ? iso.split('-').reverse().join('/') : '');
const brl = (value: number) => value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });

/** Linhas da DRE do mês (sinal −1 = dedução). */
export const DRE_LINES: Array<{ label: string; key: string; sign: 1 | -1; strong?: boolean; indent?: boolean }> = [
  { label: 'Receita bruta', key: 'gross_revenue', sign: 1, strong: true },
  { label: 'Devoluções', key: 'refunds', sign: -1 },
  { label: 'Descontos', key: 'discounts', sign: -1 },
  { label: 'Impostos sobre vendas', key: 'taxes', sign: -1 },
  { label: 'Receita líquida', key: 'net_revenue', sign: 1, strong: true },
  { label: 'CMV', key: 'cmv', sign: -1 },
  { label: 'Perdas de estoque', key: 'cmv_extra', sign: -1 },
  { label: 'Lucro bruto', key: 'gross_profit', sign: 1, strong: true },
  { label: 'Marketing (com parceiros)', key: 'marketing', sign: -1, indent: true },
  { label: 'Comercial', key: 'commercial', sign: -1, indent: true },
  { label: 'Operacional (com etiquetas)', key: 'operational', sign: -1, indent: true },
  { label: 'Administrativo', key: 'administrative', sign: -1, indent: true },
  { label: 'EBITDA', key: 'ebitda', sign: 1, strong: true },
  { label: 'Despesas financeiras', key: 'financial', sign: -1 },
  { label: 'Resultado gerencial', key: 'result', sign: 1, strong: true }
];

const dreValue = (dre: Record<string, unknown> | null, key: string) => Number(dre?.[key] ?? 0) || 0;

const money = (value: number, bold = false) => ({ value, type: Number, format: MONEY_FORMAT, ...(bold ? { fontWeight: 'bold' as const } : {}) });
const text = (value: string | null, bold = false) => (value ? { value, type: String, ...(bold ? { fontWeight: 'bold' as const } : {}) } : null);
const header = (labels: string[]) => labels.map((label) => ({ value: label, fontWeight: 'bold' as const, backgroundColor: '#E8EEF7' }));

export async function downloadAccountingExcel(data: AccountingExport) {
  const revenues = data.revenues;
  const gross = revenues.reduce((sum, row) => sum + row.gross, 0);
  const revenueSheet = [
    header(['Pedido', 'Data do pagamento', 'Cliente', 'Forma de pagamento', 'Valor bruto', 'Desconto', 'Situação', 'Valor recebido']),
    ...revenues.map((row) => [
      { value: row.saleOrderId, type: Number },
      text(br(row.paidOn)),
      text(row.clientName),
      text(row.paymentLabel),
      money(row.gross),
      money(row.discount),
      text(row.refunded ? 'Estornado' : 'Pago'),
      money(row.refunded ? 0 : row.gross - row.discount)
    ]),
    [text('Total', true), null, null, null, money(gross, true), money(revenues.reduce((sum, row) => sum + row.discount, 0), true), null, money(revenues.reduce((sum, row) => sum + (row.refunded ? 0 : row.gross - row.discount), 0), true)]
  ];

  const expenses = data.expenses;
  const expenseSheet = [
    header(['Descrição', 'Categoria', 'Competência', 'Vencimento', 'Valor', 'Pago', 'Data do pagamento', 'Conta', 'Fornecedor/contraparte', 'Fixa/variável', 'Comprovantes']),
    ...expenses.map((row) => [
      text(row.description),
      text(categoryLabel(row.category as never)),
      text(`${row.competenceMonth.slice(5, 7)}/${row.competenceMonth.slice(0, 4)}`),
      text(br(row.dueDate)),
      money(row.amount),
      money(row.paidAmount),
      text(br(row.paidOn)),
      text(row.accountName),
      text(row.counterparty),
      text(row.costType === 'fixed' ? 'Fixa' : 'Variável'),
      { value: row.attachments, type: Number }
    ]),
    [text('Total', true), null, null, null, money(expenses.reduce((sum, row) => sum + row.amount, 0), true), money(expenses.reduce((sum, row) => sum + row.paidAmount, 0), true)]
  ];

  const dreSheet = [
    header([`DRE gerencial · ${monthTitle(data.month)}`, 'Valor']),
    ...DRE_LINES.map((line) => [text(`${line.indent ? '   ' : ''}${line.sign < 0 ? '(-) ' : ''}${line.label}`, line.strong), money(line.sign * dreValue(data.dre, line.key), line.strong)]),
    [null, null],
    [text('Impostos'), text(data.dre?.tax_source === 'das' ? 'DAS lançado' : 'Estimado pela alíquota')],
    [text('Compra de estoque e retirada de sócios não entram na DRE (só no caixa).'), null]
  ];

  const { default: writeXlsxFile } = await import('write-excel-file/browser');
  await writeXlsxFile([
    { data: revenueSheet, sheet: 'Receitas', stickyRowsCount: 1, columns: [{ width: 10 }, { width: 16 }, { width: 32 }, { width: 20 }, { width: 14 }, { width: 12 }, { width: 12 }, { width: 15 }] },
    { data: expenseSheet, sheet: 'Despesas', stickyRowsCount: 1, columns: [{ width: 38 }, { width: 18 }, { width: 12 }, { width: 12 }, { width: 14 }, { width: 14 }, { width: 16 }, { width: 18 }, { width: 26 }, { width: 12 }, { width: 13 }] },
    { data: dreSheet, sheet: 'DRE', columns: [{ width: 44 }, { width: 18 }] }
  ] as never).toFile(`contador-${data.month}.xlsx`);
}

/** PDF de uma página com a DRE do mês. Fonte padrão do PDF: sem caracteres fora do Latin-1. */
export async function buildDrePdf(data: AccountingExport, companyName = 'Pharmacom') {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const pdf = await PDFDocument.create();
  const page = pdf.addPage([595.28, 841.89]);
  const regular = await pdf.embedFont(StandardFonts.Helvetica);
  const bold = await pdf.embedFont(StandardFonts.HelveticaBold);
  const left = 56;
  const right = 539;
  let y = 780;
  page.drawText(companyName, { x: left, y, size: 11, font: regular, color: rgb(0.35, 0.35, 0.4) });
  y -= 24;
  page.drawText('Demonstrativo de resultado (DRE gerencial)', { x: left, y, size: 16, font: bold });
  y -= 20;
  page.drawText(`Competência: ${monthTitle(data.month)}`, { x: left, y, size: 11, font: regular });
  y -= 30;
  for (const line of DRE_LINES) {
    const value = line.sign * dreValue(data.dre, line.key);
    const label = `${line.sign < 0 ? '(-) ' : ''}${line.label}`;
    const font = line.strong ? bold : regular;
    if (line.strong) page.drawLine({ start: { x: left, y: y + 14 }, end: { x: right, y: y + 14 }, thickness: 0.5, color: rgb(0.85, 0.85, 0.88) });
    page.drawText(label, { x: left + (line.indent ? 14 : 0), y, size: 11, font });
    const amount = brl(value).replace(/−/g, '-').replace(/ /g, ' ');
    page.drawText(amount, { x: right - font.widthOfTextAtSize(amount, 11), y, size: 11, font });
    y -= line.strong ? 26 : 20;
  }
  y -= 10;
  const notes = [
    data.dre?.tax_source === 'das' ? 'Impostos: DAS lançado no mês.' : 'Impostos: estimados pela alíquota do mês (sem DAS lançado).',
    'CMV pelo custo gravado em cada item vendido (custo da compra, PEPS).',
    'Compra de estoque e retirada de sócios não entram na DRE.',
    `Gerado em ${new Date().toLocaleString('pt-BR')}.`
  ];
  for (const note of notes) {
    page.drawText(note, { x: left, y, size: 9, font: regular, color: rgb(0.4, 0.4, 0.45) });
    y -= 14;
  }
  const bytes = await pdf.save();
  return new Blob([bytes.slice().buffer as ArrayBuffer], { type: 'application/pdf' });
}
