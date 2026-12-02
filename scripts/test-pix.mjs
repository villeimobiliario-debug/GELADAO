import assert from 'node:assert/strict';
import test from 'node:test';
import {buildPixPayload,normalizePixKey} from '../src/pix.ts';

const settings={pix_key:'85912345678',pix_receiver:'COMERCIO EXEMPLO',pix_city:'BEBERIBE',pix_key_type:'phone'};

function parseTLV(code){
 const output=new Map();
 for(let offset=0;offset<code.length;){
  const id=code.slice(offset,offset+2);
  const length=Number(code.slice(offset+2,offset+4));
  assert.match(id,/^\d{2}$/);
  assert.ok(Number.isInteger(length)&&length>=0&&length<100,'TLV length');
  const end=offset+4+length;
  assert.ok(end<=code.length,'TLV truncated');
  output.set(id,code.slice(offset+4,end));
  offset=end;
 }
 return output;
}
function calculateCRC(data){
 let crc=0xffff;
 for(let i=0;i<data.length;i++){
  crc^=data.charCodeAt(i)<<8;
  for(let j=0;j<8;j++)crc=(crc&0x8000)?((crc<<1)^0x1021)&0xffff:(crc<<1)&0xffff;
 }
 return crc.toString(16).toUpperCase().padStart(4,'0');
}

test('celular com DDD e 11 dígitos vira +55 no QR Code',()=>{
 assert.equal(normalizePixKey('85912345678','phone'),'+5585912345678');
 assert.equal(normalizePixKey('85912345678','auto'),'+5585912345678');
 assert.equal(normalizePixKey('(85) 91234-5678','phone'),'+5585912345678');
 assert.equal(normalizePixKey('+55 85 91234-5678','phone'),'+5585912345678');
 assert.equal(normalizePixKey('5585912345678','phone'),'+5585912345678');
});
test('CPF de 11 dígitos permanece CPF quando o tipo é explícito',()=>{
 assert.equal(normalizePixKey('123.456.789-09','cpf'),'12345678909');
 assert.equal(normalizePixKey('12345678909','cpf'),'12345678909');
 assert.equal(normalizePixKey('12345678000195','cnpj'),'12345678000195');
 assert.throws(()=>normalizePixKey('12345678909','phone'),/Telefone Pix inválido/);
});
test('e-mail e chave aleatória preservam compatibilidade',()=>{
 assert.equal(normalizePixKey('teste@example.com','email'),'teste@example.com');
 assert.equal(normalizePixKey('123e4567-e89b-12d3-a456-426614174000','random'),'123e4567-e89b-12d3-a456-426614174000');
});
test('QR Code tem chave telefone +55, valor exato e CRC íntegro',()=>{
 const raw=buildPixPayload(settings,4790);
 const top=parseTLV(raw);
 const merchant=parseTLV(top.get('26'));
 assert.equal(merchant.get('00'),'br.gov.bcb.pix');
 assert.equal(merchant.get('01'),'+5585912345678');
 assert.equal(top.get('54'),'47.90');
 assert.equal(top.get('58'),'BR');
 assert.equal(top.get('53'),'986');
 assert.equal(top.get('63'),calculateCRC(raw.slice(0,-4)));
});
test('dados inválidos impedem gerar QR de pagamento',()=>{
 assert.throws(()=>buildPixPayload({...settings,pix_key:'8591234'},4790),/Telefone Pix inválido/);
 assert.throws(()=>buildPixPayload(settings,0),/Valor Pix inválido/);
 assert.throws(()=>buildPixPayload({...settings,pix_key:''},4790),/Cadastre a chave Pix/);
});


test('QR estático aceita TXID exclusivo e recalcula CRC',()=>{
 const txid='GABCDEF012345678900000200';
 const raw=buildPixPayload(settings,200,txid);
 const top=parseTLV(raw);
 assert.equal(parseTLV(top.get('62')).get('05'),txid);
 assert.equal(top.get('54'),'2.00');
 assert.equal(top.get('63'),calculateCRC(raw.slice(0,-4)));
 assert.equal(parseTLV(parseTLV(buildPixPayload(settings,200)).get('62')).get('05'),'***');
 assert.throws(()=>buildPixPayload(settings,200,'ABC-DEF'),/Identificador Pix inválido/);
 assert.throws(()=>buildPixPayload(settings,200,'A'.repeat(26)),/Identificador Pix inválido/);
});
