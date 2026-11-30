import assert from 'node:assert/strict';
import test from 'node:test';
import {PASSWORD_RECOVERY_REDIRECT,recoveryLinkError} from '../src/authRecovery.ts';

test('link de recuperação sempre volta ao GELADÃO publicado',()=>{
 assert.equal(PASSWORD_RECOVERY_REDIRECT,
  'https://geladao.villeimobiliario.workers.dev/?recover=1');
 assert.ok(!PASSWORD_RECOVERY_REDIRECT.includes('localhost'));
});
test('link expirado ou utilizado apresenta instrução para solicitar outro',()=>{
 const message=recoveryLinkError('?recover=1',
  '#error=access_denied&error_code=otp_expired&error_description=Email+link+is+invalid');
 assert.match(message,/expirou ou já foi utilizado/);
});
test('erro de verificação sem código conhecido não expõe detalhes brutos',()=>{
 const message=recoveryLinkError('?recover=1&error=access_denied','#error_description=segredo');
 assert.match(message,/Não foi possível validar/);
 assert.ok(!message.includes('segredo'));
});
test('link válido não gera alerta nem interfere na sessão',()=>{
 assert.equal(recoveryLinkError('?recover=1','#access_token=token&type=recovery'), '');
 assert.equal(recoveryLinkError('',''),'');
});
