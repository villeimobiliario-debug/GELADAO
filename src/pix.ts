/**
 * Pix BR Code estatico (EMV), gerado localmente, sem integracao bancaria.
 * O operador deve conferir o dinheiro recebido no aplicativo bancario.
 *
 * Telefone Pix exige formato internacional E.164. Apenas 11 digitos,
 * mesmo com DDD, sao ambíguos e podem ser interpretados como CPF.
 */
export type PixKeyType='auto'|'phone'|'cpf'|'cnpj'|'email'|'random';
export type PixData={pix_key:string;pix_receiver:string;pix_city:string;pix_key_type?:PixKeyType};

function field(id:string,value:string):string{
 if(!/^\d{2}$/.test(id)||value.length>99)throw new Error('Dados Pix excedem o limite do QR Code.');
 return id+String(value.length).padStart(2,'0')+value;
}

const brMobile=/^[1-9]\d9\d{8}$/;
function normalizePhone(raw:string):string{
 const clean=raw.replace(/[\s().-]/g,'');
 if(brMobile.test(clean))return '+55'+clean;
 if(clean.startsWith('55')&&brMobile.test(clean.slice(2)))return '+'+clean;
 if(clean.startsWith('+55')&&brMobile.test(clean.slice(3)))return clean;
 // Preserva outras chaves telefonicas internacionais ja em E.164.
 if(!clean.startsWith('+55')&&/^\+[1-9]\d{7,14}$/.test(clean))return clean;
 throw new Error('Telefone Pix inválido. Informe DDD + celular (11 dígitos), ou +55 + DDD + celular.');
}

export function normalizePixKey(raw:string,type:PixKeyType='auto'):string{
 const input=raw.trim();
 if(!input)throw new Error('Cadastre a chave Pix em Configurações.');
 if(input.length>77)throw new Error('A chave Pix deve ter até 77 caracteres.');
 const digits=input.replace(/[.\-/\s]/g,'');
 const phoneClean=input.replace(/[\s().-]/g,'');
 const looksLikePhone=brMobile.test(phoneClean)||
  (phoneClean.startsWith('55')&&brMobile.test(phoneClean.slice(2)))||
  (phoneClean.startsWith('+55')&&brMobile.test(phoneClean.slice(3)))||
  /^\+[1-9]\d{7,14}$/.test(phoneClean);

 if(type==='phone'||(type==='auto'&&looksLikePhone))return normalizePhone(input);
 if(type==='cpf'||type==='cnpj'||type==='auto'){
  if(/^\d{11}$/.test(digits)&&/^[\d.\-/\s]+$/.test(input)){
   if(type==='cnpj')throw new Error('Chave CNPJ deve conter 14 dígitos.');
   return digits;
  }
  if(/^\d{14}$/.test(digits)&&/^[\d.\-/\s]+$/.test(input)){
   if(type==='cpf')throw new Error('Chave CPF deve conter 11 dígitos.');
   return digits;
  }
  if(type==='cpf'||type==='cnpj')throw new Error('CPF deve ter 11 dígitos; CNPJ deve ter 14 dígitos.');
 }
 if(type==='email'||type==='auto'){
  if(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input)&&/^[\x21-\x7E]+$/.test(input))return input;
  if(type==='email')throw new Error('Informe uma chave Pix de e-mail válida.');
 }
 if(type==='random'||type==='auto'){
  if(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(input))return input.toLowerCase();
  if(type==='random')throw new Error('Chave aleatória Pix deve ser um identificador UUID válido.');
 }
 throw new Error('Chave Pix inválida. Se for celular, selecione Celular e informe DDD + número.');
}

function normalizeLabel(raw:string,limit:number,label:string):string{
 const value=raw.trim().normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  .replace(/[^A-Za-z0-9 .\-]/g,' ').replace(/\s+/g,' ').trim().toUpperCase();
 if(!value)throw new Error('Informe '+label+' do recebedor em Configurações.');
 if(value.length>limit)throw new Error(label+' do recebedor deve ter no máximo '+limit+' caracteres.');
 return value;
}

function crc16(payload:string):string{
 let crc=0xffff;
 for(let i=0;i<payload.length;i++){
  crc^=payload.charCodeAt(i)<<8;
  for(let bit=0;bit<8;bit++)crc=(crc&0x8000)?((crc<<1)^0x1021)&0xffff:(crc<<1)&0xffff;
 }
 return crc.toString(16).toUpperCase().padStart(4,'0');
}

/** amountCents is an integer amount, e.g. R$ 47,90 -> 4790. */
export function buildPixPayload(settings:PixData,amountCents:number,txid='***'):string{
 if(txid!=='***'&&!/^[A-Za-z0-9]{1,25}$/.test(txid))throw new Error('Identificador Pix inválido.');
 if(!Number.isSafeInteger(amountCents)||amountCents<1||amountCents>99999999)throw new Error('Valor Pix inválido.');
 const key=normalizePixKey(settings.pix_key||'',settings.pix_key_type||'auto');
 const receiver=normalizeLabel(settings.pix_receiver||'',25,'O nome');
 const city=normalizeLabel(settings.pix_city||'',15,'A cidade');
 const merchant=field('00','br.gov.bcb.pix')+field('01',key);
 const raw=field('00','01')+
  field('26',merchant)+field('52','0000')+field('53','986')+
  field('54',(amountCents/100).toFixed(2))+field('58','BR')+
  field('59',receiver)+field('60',city)+
  field('62',field('05',txid))+'6304';
 return raw+crc16(raw);
}
