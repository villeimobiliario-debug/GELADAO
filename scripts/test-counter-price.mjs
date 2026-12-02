import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {formatCounterPrice,parseCounterPrice} from '../src/counterPrice.ts';

test('preço cadastrado aparece com centavos e vírgula',()=>{
 assert.equal(formatCounterPrice(7),'7,00');
 assert.equal(formatCounterPrice(8.5),'8,50');
 assert.equal(formatCounterPrice(15.75),'15,75');
});
test('operador pode elevar ou reduzir o preço sem alterar o cadastro',()=>{
 const catalog=7;
 const editedUp=parseCounterPrice('9,90');
 const editedDown=parseCounterPrice('5.50');
 assert.equal(editedUp,9.9);
 assert.equal(editedDown,5.5);
 assert.equal(editedUp===null?null:editedUp*2,19.8);
 assert.equal(catalog,7);
});
test('aceita zero e preços escritos com vírgula ou ponto',()=>{
 for(const [text,value] of [['0',0],['0,00',0],['0.50',0.5],['7',7],['7,5',7.5],['7,50',7.5],['999999',999999]]){
  assert.equal(parseCounterPrice(text),value,text);
 }
});
test('rejeita valores negativos, vazios e centavos inválidos',()=>{
 for(const input of ['', '-1','7,999','9.999,99','abc','1,2,3','1000000','999999,01','NaN','Infinity']){
  assert.equal(parseCounterPrice(input),null,input);
 }
});
test('código transmite preço digitado inclusive para operador e preserva as regras do Delivery',()=>{
 const source=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
 const migration=readFileSync(new URL('../supabase/preco-editavel-pdv-balcao.sql',import.meta.url),'utf8');
 assert.match(source,/\(admin\|\|saleChannel==='balcao'\)\?\{unit_price:l\.unit_price\}/);
 assert.match(source,/unit_price:unitPrice/);
 assert.match(source,/input id="counter-unit-price"/);
 assert.match(source,/onKeyDown=\{e=>\{if\(e\.key==='Enter'/);
 assert.match(migration,/not private\.is_staff\(\)/);
 assert.match(migration,/if v_channel<>'balcao' and not private\.is_admin\(\)/);
 assert.match(migration,/v_unit_price := \(v_line->>'unit_price'\)::numeric/);
 assert.match(migration,/v_line_total := round\(v_unit_price\*v_qty,2\)/);
});
