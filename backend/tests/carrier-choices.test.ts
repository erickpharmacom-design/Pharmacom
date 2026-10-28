import assert from 'node:assert/strict';
import test from 'node:test';
import { choicePhoneKey } from '../src/shipping/carrier-choices.js';

test('telefone do envio e do cadastro viram a mesma chave', () => {
  assert.equal(choicePhoneKey('5538991886083'), '38991886083');
  assert.equal(choicePhoneKey('+55 (38) 99188-6083'), '38991886083');
  assert.equal(choicePhoneKey('(38) 99188-6083'), '38991886083');
  assert.equal(choicePhoneKey('553832211234'), '3832211234');
});

test('telefone curto demais não vira chave', () => {
  assert.equal(choicePhoneKey('99188'), null);
  assert.equal(choicePhoneKey(null), null);
});
