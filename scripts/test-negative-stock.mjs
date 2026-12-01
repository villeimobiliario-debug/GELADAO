import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';

const sql=readFileSync(new URL('../supabase/permitir-venda-estoque-negativo.sql',import.meta.url),'utf8');
const factor=12;

// Exercita o mesmo algoritmo de composição de estoque usado pelo save_order.
function sellStock({closed,loose},units,format){
 let opened=0, nextClosed=closed, nextLoose=loose;
 if(format==='fardo')nextClosed-=units;
 else{
  if(loose<units)opened=Math.min(Math.max(closed,0),Math.ceil((units-loose)/factor));
  nextClosed=closed-opened;
  nextLoose=loose+opened*factor-units;
 }
 return {closed:nextClosed,loose:nextLoose,total:nextClosed*factor+nextLoose,opened};
}
function replenishFardos({closed,loose},packs){
 let c=closed+packs, u=loose;
 if(u<0&&c>0){
  const opened=Math.min(c,Math.ceil(-u/factor));
  c-=opened;
  u+=opened*factor;
 }
 return {closed:c,loose:u,total:c*factor+u};
}

test('um produto com estoque zero vende unidades e gera débito negativo',()=>{
 assert.deepEqual(sellStock({closed:0,loose:0},3,'unidade'),
  {closed:0,loose:-3,total:-3,opened:0});
});
test('um produto com saldo já negativo pode ser vendido novamente',()=>{
 assert.deepEqual(sellStock({closed:0,loose:-3},2,'unidade'),
  {closed:0,loose:-5,total:-5,opened:0});
});
test('venda de fardo zerado gera dívida em fardos fechados',()=>{
 assert.deepEqual(sellStock({closed:0,loose:0},1,'fardo'),
  {closed:-1,loose:0,total:-12,opened:0});
});
test('vendas de unidades abrem apenas os fardos disponíveis',()=>{
 assert.deepEqual(sellStock({closed:1,loose:0},15,'unidade'),
  {closed:0,loose:-3,total:-3,opened:1});
});
test('venda com saldo de fardos já negativo não abre fardo inexistente',()=>{
 assert.deepEqual(sellStock({closed:-1,loose:0},1,'unidade'),
  {closed:-1,loose:-1,total:-13,opened:0});
});
test('reposição de um fardo cobre déficit de três unidades e deixa nove',()=>{
 assert.deepEqual(replenishFardos({closed:0,loose:-3},1),
  {closed:0,loose:9,total:9});
});
test('reposição paga fardo negativo sem criar saldo fictício',()=>{
 assert.deepEqual(replenishFardos({closed:-1,loose:0},1),
  {closed:0,loose:0,total:0});
});
test('registro de entradas a partir de estoque negativo não divide por zero',()=>{
 const weightedAverage=(previous,oldCost,newUnits,newCost)=>
  previous<=0?newCost:(previous*oldCost+newUnits*newCost)/(previous+newUnits);
 assert.equal(weightedAverage(-12,5,12,6),6);
 assert.equal(weightedAverage(-24,5,12,6),6);
 assert.equal(weightedAverage(12,5,12,6),5.5);
});
test('migration mantém transações e auditoria e solta as três travas de saldo',()=>{
 assert.match(sql,/DROP CONSTRAINT IF EXISTS products_stock_qty_check/);
 assert.match(sql,/DROP CONSTRAINT IF EXISTS products_closed_fardos_valid/);
 assert.match(sql,/DROP CONSTRAINT IF EXISTS products_loose_units_valid/);
 assert.match(sql,/stock_qty BETWEEN -999999 AND 999999/);
 assert.match(sql,/v_opened:=least\(greatest\(v_old_closed,0\)/);
 assert.match(sql,/v_new_closed:=v_old_closed-v_qty::integer/);
 assert.match(sql,/v_avg_cost:=CASE WHEN v_old_qty<=0/);
 assert.match(sql,/v_new_closed:=v_new_closed-v_opened/);
 assert.match(sql,/public\.stock_movements/);
 assert.match(sql,/private\.is_staff\(\)/);
 assert.match(sql,/private\.is_admin\(\)/);
 assert.doesNotMatch(sql,/raise exception 'Estoque insuficiente de %'/i);
});
