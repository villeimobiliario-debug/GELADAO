import assert from 'node:assert/strict';
import test from 'node:test';
import {checkoutErrorMessage,readableError} from '../src/checkoutErrors.ts';

test('erro do Supabase mostra a mensagem em vez de [object Object]',()=>{
 const input={code:'P0001',message:'Estoque insuficiente de SPATEN LN',details:null,hint:null};
 assert.equal(readableError(input),'Estoque insuficiente de SPATEN LN');
 const output=checkoutErrorMessage(input);
 assert.match(output,/Estoque insuficiente de SPATEN LN/);
 assert.match(output,/A venda não foi registrada/);
 assert.match(output,/aba Estoque/);
 assert.doesNotMatch(output,/\[object Object\]/);
});

test('erro de fardos orienta correção de estoque sem aprovação automática',()=>{
 const output=checkoutErrorMessage({message:'Fardos fechados insuficientes de Cerveja'});
 assert.match(output,/Fardos fechados insuficientes/);
 assert.match(output,/não foi registrada/);
});

test('erros normais do aplicativo preservam a mensagem',()=>{
 assert.equal(readableError(new Error('Produto não encontrado')),'Produto não encontrado');
 assert.equal(readableError({error_description:'Falha na sessão'}),'Falha na sessão');
 assert.equal(readableError({message:''}),'Não foi possível completar a operação. Confira a conexão e tente novamente.');
});

test('falhas de conexão sugerem conferir histórico antes de repetir',()=>{
 const output=checkoutErrorMessage({message:'Failed to fetch'});
 assert.match(output,/Histórico de vendas/);
 assert.match(output,/evitar duplicidade/);
});
