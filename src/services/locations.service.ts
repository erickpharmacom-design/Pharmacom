export interface BrazilState {
  code: string;
  name: string;
  region: 'Norte' | 'Nordeste' | 'Centro-Oeste' | 'Sudeste' | 'Sul';
}

export interface BrazilMunicipality {
  id: number;
  name: string;
}

interface IbgeMunicipalityRecord {
  id?: unknown;
  nome?: unknown;
}

export const BRAZIL_STATES: BrazilState[] = [
  { code: 'AC', name: 'Acre', region: 'Norte' },
  { code: 'AP', name: 'Amapá', region: 'Norte' },
  { code: 'AM', name: 'Amazonas', region: 'Norte' },
  { code: 'PA', name: 'Pará', region: 'Norte' },
  { code: 'RO', name: 'Rondônia', region: 'Norte' },
  { code: 'RR', name: 'Roraima', region: 'Norte' },
  { code: 'TO', name: 'Tocantins', region: 'Norte' },
  { code: 'AL', name: 'Alagoas', region: 'Nordeste' },
  { code: 'BA', name: 'Bahia', region: 'Nordeste' },
  { code: 'CE', name: 'Ceará', region: 'Nordeste' },
  { code: 'MA', name: 'Maranhão', region: 'Nordeste' },
  { code: 'PB', name: 'Paraíba', region: 'Nordeste' },
  { code: 'PE', name: 'Pernambuco', region: 'Nordeste' },
  { code: 'PI', name: 'Piauí', region: 'Nordeste' },
  { code: 'RN', name: 'Rio Grande do Norte', region: 'Nordeste' },
  { code: 'SE', name: 'Sergipe', region: 'Nordeste' },
  { code: 'DF', name: 'Distrito Federal', region: 'Centro-Oeste' },
  { code: 'GO', name: 'Goiás', region: 'Centro-Oeste' },
  { code: 'MT', name: 'Mato Grosso', region: 'Centro-Oeste' },
  { code: 'MS', name: 'Mato Grosso do Sul', region: 'Centro-Oeste' },
  { code: 'ES', name: 'Espírito Santo', region: 'Sudeste' },
  { code: 'MG', name: 'Minas Gerais', region: 'Sudeste' },
  { code: 'RJ', name: 'Rio de Janeiro', region: 'Sudeste' },
  { code: 'SP', name: 'São Paulo', region: 'Sudeste' },
  { code: 'PR', name: 'Paraná', region: 'Sul' },
  { code: 'RS', name: 'Rio Grande do Sul', region: 'Sul' },
  { code: 'SC', name: 'Santa Catarina', region: 'Sul' },
];

const IBGE_LOCATIONS_API = 'https://servicodados.ibge.gov.br/api/v1/localidades';
const stateCodes = new Set(BRAZIL_STATES.map((state) => state.code));
const municipalityCache = new Map<string, BrazilMunicipality[]>();

export const getMunicipalitiesByState = async (
  stateCode: string,
  signal?: AbortSignal
): Promise<BrazilMunicipality[]> => {
  const normalizedStateCode = stateCode.trim().toUpperCase();
  if (!stateCodes.has(normalizedStateCode)) {
    throw new Error('Selecione um estado válido.');
  }

  const cached = municipalityCache.get(normalizedStateCode);
  if (cached) return cached.map((municipality) => ({ ...municipality }));

  const response = await fetch(
    `${IBGE_LOCATIONS_API}/estados/${encodeURIComponent(normalizedStateCode)}/municipios?orderBy=nome`,
    {
      method: 'GET',
      headers: { Accept: 'application/json' },
      signal,
    }
  );

  if (!response.ok) {
    throw new Error('Não foi possível carregar as cidades. Tente novamente.');
  }

  const data = (await response.json().catch(() => null)) as unknown;
  if (!Array.isArray(data)) {
    throw new Error('A lista de cidades recebida é inválida.');
  }

  const municipalities = (data as IbgeMunicipalityRecord[])
    .filter(
      (record): record is { id: number; nome: string } =>
        typeof record?.id === 'number' && typeof record?.nome === 'string' && record.nome.trim().length > 0
    )
    .map((record) => ({ id: record.id, name: record.nome.trim() }))
    .sort((first, second) => first.name.localeCompare(second.name, 'pt-BR'));

  if (municipalities.length === 0) {
    throw new Error('Nenhuma cidade foi encontrada para este estado.');
  }

  municipalityCache.set(normalizedStateCode, municipalities);
  return municipalities.map((municipality) => ({ ...municipality }));
};
