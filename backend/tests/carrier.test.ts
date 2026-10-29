import assert from 'node:assert/strict';
import test from 'node:test';
import {
  carrierLabel,
  defaultCarrier,
  extractTracking,
  NoCarrierError,
  normalizeState,
  selectQuote,
  type Quote,
} from '../src/shipping/carrier.js';

const q = (id: number, company: string, name: string, price: number, extra: Partial<Quote> = {}): Quote => ({
  id,
  name,
  price: String(price),
  company: { name: company },
  ...extra,
});

const QUOTES = [
  q(1, 'Correios', 'PAC', 20),
  q(2, 'Correios', 'SEDEX', 35),
  q(3, 'Jadlog', '.Package', 30),
  q(4, 'Jadlog', '.Com', 25),
  q(5, 'Loggi', 'Loggi Express', 40),
  q(6, 'Correios', 'Mini Envios', 15),
];

test('normaliza estados por sigla e por nome', () => {
  assert.equal(normalizeState('mg'), 'MG');
  assert.equal(normalizeState('Minas Gerais'), 'MG');
  assert.equal(normalizeState('São Paulo'), 'SP');
  assert.equal(normalizeState(' R.J. '), 'RJ');
});

test('estado da lista Jadlog usa a Jadlog mais barata', () => {
  const { quote, rule } = selectQuote(QUOTES, 'Minas Gerais');
  assert.equal(rule, 'jadlog');
  assert.equal(quote.id, 4);
});

test('estado da lista Jadlog sem Jadlog é erro (sem fallback)', () => {
  assert.throws(() => selectQuote([q(2, 'Correios', 'SEDEX', 35)], 'RJ'), NoCarrierError);
});

test('demais estados: Loggi Express primeiro', () => {
  assert.equal(selectQuote(QUOTES, 'SP').rule, 'loggi_express');
});

test('sem Loggi Express: SEDEX, depois outro serviço dos Correios, depois PAC', () => {
  const noLoggi = QUOTES.filter((quote) => quote.id !== 5);
  assert.equal(selectQuote(noLoggi, 'SP').quote.id, 2);
  assert.equal(selectQuote(noLoggi.filter((quote) => quote.id !== 2), 'SP').quote.id, 6);
  assert.deepEqual(
    selectQuote([q(1, 'Correios', 'PAC', 20)], 'SP'),
    { quote: q(1, 'Correios', 'PAC', 20), rule: 'correios_pac_fallback' },
  );
});

test('ignora cotações com erro, sem id ou sem preço', () => {
  const quotes = [
    q(5, 'Loggi', 'Loggi Express', 40, { error: 'indisponível' }),
    { name: 'Loggi Express', price: '10', company: { name: 'Loggi' } },
    q(7, 'Loggi', 'Loggi Express', 0),
    q(2, 'Correios', 'SEDEX', 35),
  ];
  assert.equal(selectQuote(quotes, 'SP').quote.id, 2);
});

test('nenhuma opção válida é erro', () => {
  assert.throws(() => selectQuote([], 'SP'), NoCarrierError);
});

test('rótulo da transportadora para a mensagem', () => {
  assert.equal(carrierLabel(q(3, 'Jadlog', '.PACKAGE', 30)), 'Jadlog - .package');
  assert.equal(carrierLabel(q(2, 'Correios', 'SEDEX', 35)), 'Correios - Sedex');
});

test('rastreio: transportadora primeiro, depois o do Melhor Envio', () => {
  assert.deepEqual(extractTracking({ tracking: 'AD1BR', self_tracking: 'ME1BR' }, null, 'o1'), {
    code: 'AD1BR',
    source: 'transportadora',
  });
  assert.deepEqual(extractTracking({}, { o1: { melhorenvio_tracking: 'ME2BR' } }, 'o1'), {
    code: 'ME2BR',
    source: 'melhor_envio',
  });
  assert.deepEqual(extractTracking({}, {}, 'o1'), { code: null, source: null });
});

test('transportadora padrão segue o estado: Jadlog na lista, Loggi nos demais', () => {
  assert.equal(defaultCarrier('MG'), 'jadlog');
  assert.equal(defaultCarrier('Rio de Janeiro'), 'jadlog');
  assert.equal(defaultCarrier('SP'), 'loggi');
  assert.equal(defaultCarrier(''), 'loggi');
});

test('escolha Correios num estado Jadlog usa SEDEX', () => {
  const { quote, rule } = selectQuote(QUOTES, 'MG', 'correios');
  assert.equal(rule, 'correios_sedex_fallback');
  assert.equal(quote.id, 2);
});

test('escolha Jadlog fora da lista usa a Jadlog mais barata', () => {
  const { quote, rule } = selectQuote(QUOTES, 'SP', 'jadlog');
  assert.equal(rule, 'jadlog');
  assert.equal(quote.id, 4);
});

test('escolha Loggi num estado Jadlog usa a Loggi Express', () => {
  const { quote, rule } = selectQuote(QUOTES, 'MG', 'loggi');
  assert.equal(rule, 'loggi_express');
  assert.equal(quote.id, 5);
});

test('escolha Loggi sem cotação da Loggi cai para os Correios', () => {
  const { rule } = selectQuote(QUOTES.filter((quote) => quote.id !== 5), 'MG', 'loggi');
  assert.equal(rule, 'correios_sedex_fallback');
});

test('escolha Jadlog sem cotação da Jadlog é erro (sem trocar de transportadora)', () => {
  assert.throws(() => selectQuote(QUOTES.filter((quote) => quote.id !== 3 && quote.id !== 4), 'SP', 'jadlog'), NoCarrierError);
});

test('J&T Express escolhida: usa a J&T ("JeT" no Melhor Envio) e, sem ela, cai nos Correios', () => {
  const withJt = [...QUOTES, q(7, 'JeT', 'Standard', 9.4)];
  assert.deepEqual(
    (({ quote, rule }) => ({ id: quote.id, rule }))(selectQuote(withJt, 'SP', 'jt')),
    { id: 7, rule: 'jt_standard' },
  );
  const { quote, rule } = selectQuote(QUOTES, 'SP', 'jt');
  assert.equal(rule, 'correios_sedex_fallback');
  assert.equal(quote.id, 2);
  assert.throws(() => selectQuote([q(3, 'Jadlog', '.Package', 30)], 'SP', 'jt'), /J&T Express nem dos Correios/);
});

test('J&T não é confundida com outras transportadoras', () => {
  const { quote } = selectQuote([q(1, 'Jadlog', '.Package', 5), q(2, 'JeT', 'Standard', 9)], 'SP', 'jt');
  assert.equal(quote.id, 2);
});
