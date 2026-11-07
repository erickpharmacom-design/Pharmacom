// Cotação do dólar comercial (RN-52): PTAX de venda do Banco Central, sem chave de API.
// Sem cotação no dia (fim de semana, feriado ou antes da publicação, ~13h), usa a do último dia útil.

export interface ExchangeRate {
  /** Reais por dólar. */
  rate: number;
  /** Dia da cotação usada ("2026-11-06"). */
  quoted_on: string;
}

export interface ExchangeRateClient {
  usdBrl(date: string): Promise<ExchangeRate | null>;
}

const PTAX_URL = 'https://olinda.bcb.gov.br/olinda/servico/PTAX/versao/v1/odata';
const mdy = (iso: string) => {
  const [year, month, day] = iso.split('-');
  return `${month}-${day}-${year}`;
};
const minusDays = (iso: string, days: number) => {
  const date = new Date(`${iso}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() - days);
  return date.toISOString().slice(0, 10);
};

export function createPtaxClient(fetchImpl: typeof fetch = fetch): ExchangeRateClient {
  return {
    async usdBrl(date) {
      const url =
        `${PTAX_URL}/CotacaoDolarPeriodo(dataInicial=@dataInicial,dataFinalCotacao=@dataFinalCotacao)` +
        `?@dataInicial='${mdy(minusDays(date, 10))}'&@dataFinalCotacao='${mdy(date)}'&$format=json&$orderby=dataHoraCotacao%20desc&$top=1`;
      const response = await fetchImpl(url, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error(`PTAX respondeu ${response.status}`);
      const body = (await response.json()) as { value?: Array<{ cotacaoVenda: number; dataHoraCotacao: string }> };
      const quote = body.value?.[0];
      if (!quote || !(quote.cotacaoVenda > 0)) return null;
      return { rate: quote.cotacaoVenda, quoted_on: quote.dataHoraCotacao.slice(0, 10) };
    },
  };
}
