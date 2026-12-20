import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import type {KeyboardEvent as ReactKey,FormEvent} from 'react';
import type {User} from '@supabase/supabase-js';
import {supabase as sb} from './supabase';
import StockPage from './StockPage';
import Dashboard from './Dashboard';
import ProductSalesReport from './ProductSalesReport';
import {readAppearance,saveAppearance} from './appearance';
import MobileDelivery from './MobileDelivery';
import CatalogAdmin from './CatalogAdmin';
import PwaInstall from './PwaInstall';
import {QRCodeSVG} from 'qrcode.react';
import {buildPixPayload} from './pix';
import {PASSWORD_RECOVERY_REDIRECT,recoveryLinkError} from './authRecovery';
import {checkoutErrorMessage,readableError} from './checkoutErrors';
import {formatCounterPrice,parseCounterPrice} from './counterPrice';

type Page='dashboard'|'balcao'|'delivery'|'estoque'|'fiados'|'produtos'|'clientes'|'relatorios'|'produtos-vendidos'|'catalogo'|'config';
type Staff={user_id:string;role:'admin'|'operador';active:boolean;display_name:string};
export type Cat={id:number;name:string;icon:string|null;active:boolean};
export type Product={id:string;category_id:number|null;name:string;sku:string|null;barcode:string|null;unit:string;purchase_price:number;sale_price:number;track_stock:boolean;stock_qty:number;min_stock:number;active:boolean;fardo_enabled:boolean;units_per_fardo:number;fardo_sale_price:number;fardo_barcode:string|null;closed_fardos:number;loose_units:number};
export type Customer={id:string;name:string|null;phone:string|null;street:string|null;neighborhood:string|null;house_number:string|null;complement:string|null;active:boolean};
type Order={id:string;order_number:number;channel:'delivery'|'balcao';stage:'pedidos'|'entregues'|'aguardando_pagamento';status:string;version:number;customer_id:string|null;customer_name:string|null;customer_phone:string|null;street:string|null;neighborhood:string|null;house_number:string|null;complement:string|null;note:string|null;subtotal:number;delivery_fee:number;discount:number;total:number;cost_total:number;payment_method:string;payment_status:'paid'|'pending';collect_on_delivery:boolean;delivery_collection_amount:number|null;sold_at:string;created_at:string;delivered_at:string|null};
type CreditBalance={id:string;order_id:string;customer_id:string;credit_amount:number;paid_amount:number;balance:number;created_at:string;created_by:string;order_number:number;total:number;sold_at:string;order_note:string|null;order_status:string};
type CreditReceipt={id:string;customer_id:string;amount:number;method:'dinheiro'|'pix'|'cartao';note:string|null;request_id:string;received_at:string;created_by:string};
type CreditAllocation={receipt_id:string;credit_sale_id:string;amount:number};
type CreditOrderItem={id:string;product_name:string;quantity:number;unit_price:number;line_total:number};
export type SaleFormat='unidade'|'fardo';
export type Line={product:Product;quantity:number;unit_price:number;sale_format:SaleFormat;units_per_fardo:number};
const saleKey=(l:Line)=>l.product.id+':'+l.sale_format;
const priceFor=(p:Product,format:SaleFormat)=>Number(format==='fardo'?p.fardo_sale_price:p.sale_price);
const searchText=(value:string)=>value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLocaleLowerCase('pt-BR').trim();
const productCategorySymbol=(name:string)=>{
 const n=searchText(name);
 if(n.includes('cerveja'))return '🍺';
 if(n.includes('refrigerante')||n.includes('suco'))return '🥤';
 if(n.includes('agua'))return '💧';
 if(n.includes('energetic'))return '⚡';
 if(n.includes('gelo'))return '🧊';
 if(n.includes('carvao'))return '🔥';
 return '📦';
};
const CATEGORY_ICON_OPTIONS=['🍺','🥤','💧','⚡','🧊','🔥','📦','🍹','🍷','🍾','🥃','🥛','🍫','🍿','🛒','🏷️'] as const;
const categorySymbol=(category:Cat)=>category.icon?.trim()||productCategorySymbol(category.name);
const productMatches=(product:Product,query:string)=>[product.name,product.barcode,product.fardo_barcode,product.sku]
 .some(value=>searchText(String(value||'')).includes(query));
const productRank=(product:Product,query:string)=>{
 const name=searchText(product.name);
 const exactCode=[product.barcode,product.fardo_barcode,product.sku].some(value=>value&&searchText(value)===query);
 return exactCode||name===query?0:name.startsWith(query)?1:2;
};
const sortedMatchingProducts=(products:Product[],query:string,max:number)=>products
 .filter(p=>p.active&&productMatches(p,query))
 .sort((a,b)=>productRank(a,query)-productRank(b,query)||
   searchText(a.name).localeCompare(searchText(b.name),'pt-BR'))
 .slice(0,max);

export type Form={customer_id:string;customer_name:string;customer_phone:string;street:string;neighborhood:string;house_number:string;complement:string;note:string;delivery_fee:string;discount:string;payment_method:string;paid:boolean;collect_on_delivery:boolean;delivery_collection_amount:string};
type DeliveryPrintClaim={status:'claimed';orderId:string;token:string}|{status:'manual'|'busy'};
type DeliveryPrintStatus={pending:number;review:number;printing:number};
type Settings={store_name:string;store_subtitle:string;store_phone:string|null;store_address:string|null;receipt_footer:string|null;auto_print:boolean;pix_key:string;pix_receiver:string;pix_city:string;pix_key_type:'auto'|'phone'|'cpf'|'cnpj'|'email'|'random'};
type SaleDraft={
 requestId:ReturnType<Crypto['randomUUID']>;
 deliveryPendingProductId:string|null;deliveryQty:string;deliverySaleFormat:SaleFormat;
 deliveryChoosingFormat:boolean;deliveryChoiceIndex:number;
 form:Form;cart:Line[];editing:Order|null;
 productSearch:string;customerSearch:string;customerChoiceIndex:number;
 counterQty:string;counterUnitPrice:string;counterChoiceIndex:number;counterLastProductId:string|null;
 counterPendingProductId:string|null;counterSaleFormat:SaleFormat;
 counterChoosingFormat:boolean;customerDetailsOpen:boolean;
};
const tabs:[Page,string,string][]=[['dashboard','Dashboard','▦'],['balcao','PDV Balcão','▤'],['delivery','PDV Delivery','▥'],['estoque','Estoque','◫'],['fiados','Fiados','▧'],['produtos','Produtos','◫'],['clientes','Clientes','♙'],['relatorios','Relatórios','▧'],['produtos-vendidos','Produtos vendidos','▥'],['catalogo','Meu Catálogo','▣'],['config','Configurações','⚙']];
const initialForm:Form={customer_id:'',customer_name:'',customer_phone:'',street:'',neighborhood:'',house_number:'',complement:'',note:'',delivery_fee:'0',discount:'0',payment_method:'nao_informado',paid:false,collect_on_delivery:false,delivery_collection_amount:''};
const paymentLabels:{[key:string]:string}={nao_informado:'Não informado',dinheiro:'Dinheiro',pix:'Pix',cartao:'Cartão',misto:'Misto',conta:'Conta / Fiado'};
const cash=(n:number)=>Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
function saleGrossProfit(o:Order):number|null{
 if(o.subtotal==null||o.discount==null||o.cost_total==null)return null;
 const values=[o.subtotal,o.discount,o.cost_total].map(Number);
 if(!values.every(Number.isFinite))return null;
 const [subtotal,discount,cost]=values;
 return (Math.round(subtotal*100)-Math.round(discount*100)-Math.round(cost*100))/100;
}
function SaleProfit({order}:{order:Order}){
 const profit=saleGrossProfit(order);
 const margin=saleGrossMargin(order,profit);
 const marginLabel=margin===null?'—':margin.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
 return <span className={'history-sale-profit '+(profit===null?'neutral':profit>0?'positive':profit<0?'negative':'neutral')} title="Lucro bruto dos produtos: subtotal menos descontos e custo histórico, sem taxa de entrega, tarifas ou despesas. Margem: lucro dividido pela receita dos produtos após descontos." aria-label={'Lucro bruto: '+(profit===null?'Indisponível':cash(profit))+'; margem: '+(margin===null?'Indisponível':marginLabel)}><small>Lucro</small><span className="history-profit-values"><strong>{profit===null?'—':cash(profit)}</strong><span className="history-profit-margin">{marginLabel}</span></span></span>;
}
function saleGrossMargin(o:Order,profit:number|null):number|null{
 if(profit===null||!Number.isFinite(profit)||o.subtotal==null||o.discount==null)return null;
 const netCents=Math.round(Number(o.subtotal)*100)-Math.round(Number(o.discount)*100);
 if(!Number.isFinite(netCents)||netCents<=0)return null;
 return profit*10000/netCents;
}
const fmt=(iso:string)=>new Date(iso).toLocaleString('pt-BR',{timeZone:'America/Fortaleza',dateStyle:'short',timeStyle:'short'});

function historySalesSummary(rows:Order[]){
 let totalCents=0,profitCents=0,netCents=0;
 let totalComplete=true,profitComplete=true;
 for(const o of rows){
  if(o.total==null||!Number.isFinite(Number(o.total)))totalComplete=false;
  else totalCents+=Math.round(Number(o.total)*100);
  const profit=saleGrossProfit(o);
  if(profit===null){profitComplete=false;continue}
  profitCents+=Math.round(profit*100);
  netCents+=Math.round(Number(o.subtotal)*100)-Math.round(Number(o.discount)*100);
 }
 return {total:totalComplete?totalCents/100:null,profit:profitComplete?profitCents/100:null,margin:profitComplete&&netCents>0?profitCents/netCents*100:null};
}
function HistorySalesSummary({rows,day,today,searching=false}:{rows:Order[];day:string;today:string;searching?:boolean}){
 const {total,profit,margin}=historySalesSummary(rows);
 const tone=profit===null?'neutral':profit>0?'positive':profit<0?'negative':'neutral';
 const dateLabel=day===today?'Resumo do dia':'Resumo de '+day.split('-').reverse().join('/');
 return <section className="history-sales-summary" aria-label={dateLabel}>
  <div className="history-summary-heading"><span>{dateLabel}</span><small>{rows.length} {rows.length===1?'venda':'vendas'}{searching?' · todas da data':''}</small></div>
  <div className="history-summary-metrics">
   <div className="history-summary-metric"><small>Total vendido</small><strong>{total===null?'—':cash(total)}</strong></div>
   <div className={'history-summary-metric '+tone}><small>Lucro total</small><strong>{profit===null?'—':cash(profit)}</strong></div>
   <div className={'history-summary-metric '+tone}><small>Margem</small><strong>{margin===null?'—':margin.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+'%'}</strong></div>
  </div>
  {profit===null&&<small className="history-summary-note">Lucro e margem indisponíveis: há vendas sem custo histórico válido.</small>}
 </section>;
}

function historyToday(now=new Date()):string{
 const parts=new Intl.DateTimeFormat('en-US',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
 const get=(type:string)=>parts.find(p=>p.type===type)?.value||'';
 return get('year')+'-'+get('month')+'-'+get('day');
}
function historyDayBounds(day:string){
 const next=new Date(day+'T00:00:00Z');
 next.setUTCDate(next.getUTCDate()+1);
 return {start:day+'T00:00:00-03:00',end:next.toISOString().slice(0,10)+'T00:00:00-03:00'};
}
function HistoryDateFilter({mode,day,today,onMode,onDay}:{mode:'today'|'custom';day:string;today:string;onMode:(mode:'today'|'custom')=>void;onDay:(day:string)=>void}){
 return <div className="history-date-filter" aria-label="Filtrar histórico por data">
  <div className="history-date-tabs"><button type="button" className={mode==='today'?'active':''} aria-pressed={mode==='today'} onClick={()=>onMode('today')}>Hoje</button><button type="button" className={mode==='custom'?'active':''} aria-pressed={mode==='custom'} onClick={()=>onMode('custom')}>Personalizado</button></div>
  {mode==='custom'&&<label className="history-date-input"><span>Data</span><input type="date" aria-label="Data do histórico" max={today} value={day} onChange={e=>{if(e.target.value&&e.target.value<=today)onDay(e.target.value)}}/></label>}
 </div>;
}


const number=(s:string)=>Number(String(s||0).trim().replace(',','.'));
const escapeHtml=(x:unknown)=>String(x??'').replace(/[&<>"']/g,a=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[a]||a));
function newForm(c?:Customer):Form{return {...initialForm,customer_id:c?.id||'',customer_name:c?.name||'',customer_phone:c?.phone||'',street:c?.street||'',neighborhood:c?.neighborhood||'',house_number:c?.house_number||'',complement:c?.complement||''}}

type CounterMethod='dinheiro'|'pix'|'cartao'|'conta';
type CounterPayment={method:CounterMethod;amount:number;tendered_amount:number|null};
type PixMatch={id:string;amountCents:number;approvedAt:string};
type PixAssociation={paymentId:string;startedAt:number;amountCents:number;requestId:string;automatic?:boolean};
async function pixApi<T>(path:string,body:unknown,signal?:AbortSignal):Promise<T>{
 const {data,error}=await sb.auth.getSession();
 if(error||!data.session)throw Error('Sessão expirada. Faça login novamente.');
 const response=await fetch('/api/pix/'+path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify(body),signal,cache:'no-store'});
 const result=await response.json().catch(()=>({error:'Consulta bancária indisponível.'}));
 if(!response.ok)throw Error(result.error||'Consulta bancária indisponível.');
 return result as T;
}
type CounterPayStage='choose'|'cash'|'confirm'|'split'|'account'|'pix';
function paymentCents(input:string):number|null{
 const v=input.trim().replace(',','.');
 if(!/^(?:0|[1-9][0-9]{0,5})(?:\.[0-9]{1,2})?$/.test(v))return null;
 const result=Math.round(Number(v)*100);
 return Number.isSafeInteger(result)&&result>=0&&result<=99999999?result:null;
}

function CreditCustomerPicker({customers,selectedId,onSelect,balances,onCreate,busy,onCreateAndFinish}:{
 customers:Customer[];selectedId:string|null;onSelect:(id:string|null)=>void;balances:Record<string,number>;
 onCreate:(name:string)=>Promise<Customer>;busy:boolean;
 onCreateAndFinish?:(name:string)=>Promise<void>;
}){
 const [search,setSearch]=useState('');
 const [highlight,setHighlight]=useState(0);
 const [createError,setCreateError]=useState('');
 const creatingRef=useRef(false);
 const ref=useRef<HTMLInputElement>(null);
 useEffect(()=>{if(!selectedId&&!busy)ref.current?.focus()},[selectedId,busy]);
 const selected=customers.find(c=>c.id===selectedId);
 const term=searchText(search);
 const digits=search.replace(/\D/g,'');
 const matches=term?customers.filter(c=>c.active&&(
  searchText(c.name||'').includes(term)||
  (digits.length>=2&&!/\p{L}/u.test(search)&&String(c.phone||'').replace(/\D/g,'').includes(digits))
 )).slice(0,8):[];
 const newName=search.trim().replace(/\s+/g,' ');
 const canCreate=Boolean(term&&!matches.length&&/\p{L}/u.test(newName));
 const choose=(c:Customer)=>{onSelect(c.id);setSearch('');setHighlight(0);setCreateError('')};
 const create=async()=>{
  if(busy||creatingRef.current||!canCreate)return;
  creatingRef.current=true;setCreateError('');
  try{if(onCreateAndFinish)await onCreateAndFinish(newName);else choose(await onCreate(newName))}
  catch(err){setCreateError(readableError(err))}
  finally{creatingRef.current=false}
 };
 return <div className="counter-credit-picker">
  {selected?<div className="counter-credit-selected">
   <div><small>CLIENTE CADASTRADO</small><strong>{selected.name||'Sem nome'} · {selected.phone||'Sem telefone'}</strong>
    <span>Saldo anterior: {cash(balances[selected.id]||0)}</span></div>
   <button type="button" disabled={busy} onClick={()=>onSelect(null)}>Trocar cliente</button>
  </div>:<>
   <label htmlFor="counter-credit-search">Buscar ou cadastrar cliente · nome ou telefone</label>
   <input ref={ref} id="counter-credit-search" type="search" autoComplete="off" disabled={busy}
    placeholder="Digite nome ou telefone, setas e Enter"
    value={search} onChange={e=>{setSearch(e.target.value);setHighlight(0);setCreateError('')}}
    onKeyDown={e=>{
     if(e.key==='ArrowDown'&&matches.length){e.preventDefault();e.stopPropagation();setHighlight(i=>Math.min(i+1,matches.length-1));return}
     if(e.key==='ArrowUp'&&matches.length){e.preventDefault();e.stopPropagation();setHighlight(i=>Math.max(i-1,0));return}
     if(e.key==='Enter'){
      e.preventDefault();e.stopPropagation();
      if(busy||creatingRef.current)return;
      if(matches[highlight])choose(matches[highlight]);
      else if(canCreate)void create();
     }
    }}/>
   {term&&<div className="counter-credit-matches" role="listbox" aria-label="Clientes encontrados">
    {matches.map((c,i)=><button key={c.id} type="button" role="option"
     aria-selected={i===highlight} className={i===highlight?'selected':''}
     disabled={busy} onClick={()=>choose(c)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();if(!busy)choose(c)}}}>
     <span><strong>{c.name||'Sem nome'}</strong><small>{c.phone||'Sem telefone'}</small></span>
     <span>{cash(balances[c.id]||0)} em aberto</span>
    </button>)}
    {!matches.length&&(canCreate?<button type="button" role="option" aria-selected="true" className="selected" disabled={busy}
     onClick={()=>void create()} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();void create()}}}>
     <span><strong>{busy?'Cadastrando...':'Cadastrar '+newName}</strong><small>{onCreateAndFinish?'Novo cliente · Enter cadastra e finaliza a venda':'Novo cliente · Enter para cadastrar e selecionar'}</small></span><span>+ Novo</span>
    </button>:<p>Nenhum cliente encontrado. Digite o nome para cadastrar.</p>)}
   </div>}
   {createError&&<p role="alert" className="counter-pay-error">{createError}</p>}
  </>}
 </div>;
}

function CounterRemoveDialog({lines,onClose,onRemove}:{lines:Line[];onClose:()=>void;onRemove:(line:Line)=>void}){
 const [selected,setSelected]=useState(0);
 const dialogRef=useRef<HTMLDivElement>(null);
 const itemRefs=useRef<(HTMLButtonElement|null)[]>([]);
 useEffect(()=>{dialogRef.current?.focus()},[]);
 useEffect(()=>{itemRefs.current[selected]?.scrollIntoView({block:'nearest'})},[selected]);
 const choose=(line:Line)=>onRemove(line);
 return <div className="counter-remove-overlay">
  <div className="counter-remove-dialog" role="dialog" aria-modal="true" aria-label="Escolher produto para excluir"
   tabIndex={-1} ref={dialogRef} onKeyDown={e=>{
    if(e.key==='Escape'){e.preventDefault();e.stopPropagation();onClose();return}
    if(e.key==='ArrowDown'){e.preventDefault();e.stopPropagation();setSelected(i=>Math.min(i+1,lines.length-1));return}
    if(e.key==='ArrowUp'){e.preventDefault();e.stopPropagation();setSelected(i=>Math.max(0,i-1));return}
    if(e.key==='Enter'&&lines[selected]&&
       (e.target===dialogRef.current||(e.target as HTMLElement).classList.contains('counter-remove-choice'))){
      e.preventDefault();e.stopPropagation();choose(lines[selected])
    }
   }}>
   <header className="counter-remove-header">
    <div><small>GELADÃO · PDV BALCÃO</small><h2>Excluir produto da venda</h2></div>
    <button type="button" aria-label="Fechar seleção" onClick={onClose}>×</button>
   </header>
   <p className="counter-remove-hint">Selecione exatamente o produto que deseja remover. Os demais itens permanecerão na venda.</p>
   <div className="counter-remove-items" role="list" aria-label="Produtos adicionados ao resumo">
    {lines.map((line,i)=><button type="button" key={saleKey(line)} role="listitem"
     ref={el=>{itemRefs.current[i]=el}}
     className={'counter-remove-choice'+(selected===i?' selected':'')}
     onMouseEnter={()=>setSelected(i)} onClick={()=>choose(line)}>
     <span className="counter-remove-item-index">{i+1}</span>
     <span className="counter-remove-item-info"><strong>{line.product.name}</strong>
      <small>{line.quantity} × {line.sale_format==='fardo'?'Fardo ('+line.units_per_fardo+' unidades)':'Unidade'} · {cash(line.unit_price)}</small></span>
     <b>{cash(line.quantity*line.unit_price)}</b>
     <span className="counter-remove-item-action">Excluir</span>
    </button>)}
   </div>
   <footer className="counter-remove-footer">
    <span>↑ ↓ escolher · Enter excluir · Esc cancelar</span>
    <button type="button" onClick={onClose}>Voltar sem excluir</button>
   </footer>
  </div>
 </div>;
}

function PixCodePanel({payload,error,amount,verified,onVerifiedChange,busy,confirmWithEnter=false}:{
 payload:string;error:string;amount:number;verified:boolean;
 onVerifiedChange:(value:boolean)=>void;busy:boolean;confirmWithEnter?:boolean;
}){
 const [copyMessage,setCopyMessage]=useState('');
 useEffect(()=>setCopyMessage(''),[payload]);
 const copyCode=async()=>{
  if(!payload)return;
  try{await navigator.clipboard.writeText(payload);setCopyMessage('Código Pix copiado.')}
  catch{setCopyMessage('Selecione o código abaixo e copie manualmente.')}
 };
 if(confirmWithEnter){
  return <div className="counter-pix-panel counter-pix-panel-simple">
   {payload?<div className="counter-pix-qr" aria-label={'QR Code Pix para '+cash(amount)}>
    <QRCodeSVG value={payload} size={280} level="M" marginSize={2}/>
   </div>:<p className="counter-pix-setup" role="alert">
    {error||'QR Code Pix indisponível.'} Confira os dados Pix nas configurações.
   </p>}
   
  </div>;
 }
 return <div className="counter-pix-panel">
  <div className="counter-pix-value"><span>Valor do QR Code</span><strong>{cash(amount)}</strong></div>
  {payload?<div className="counter-pix-content">
   <div className="counter-pix-qr" aria-label={'QR Code Pix para '+cash(amount)}>
    <QRCodeSVG value={payload} size={208} level="M" marginSize={2}/>
   </div>
   <div className="counter-pix-copy">
    <label htmlFor="pix-copy-code">Pix Copia e Cola</label>
    <input id="pix-copy-code" readOnly value={payload} onFocus={e=>e.target.select()}/>
    <button type="button" onClick={()=>void copyCode()}>Copiar código Pix</button>
    {copyMessage&&<small role="status">{copyMessage}</small>}
   </div>
  </div>:<p className="counter-pix-setup" role="alert">
   {error||'QR Code Pix indisponível.'} Um administrador deve cadastrar a chave, o nome e a cidade em Configurações.
  </p>}
  <p className="counter-pix-warning">O QR Code não confirma o pagamento. Confira no aplicativo do banco se o dinheiro realmente entrou antes de registrar a venda.</p>
  {confirmWithEnter
   ? <p className="counter-pix-enter-hint">Após conferir o Pix no banco, pressione <kbd>Enter</kbd> para confirmar o recebimento e finalizar a venda.</p>
   : <label className="counter-pix-check">
      <input type="checkbox" checked={verified} disabled={!payload||busy} onChange={e=>onVerifiedChange(e.target.checked)}/>
      <span>Conferi no banco: o Pix de <strong>{cash(amount)}</strong> foi recebido.</span>
     </label>}
 </div>;
}

function CounterCheckoutDialog({total,discount,onDiscountChange,onClose,onConfirm,busy,externalError,customers,balances,defaultCustomerId,pixSettings,onCreateCustomer,saleRequestId,allowBankPix,editingOrder}:{
 total:number;discount:string;onDiscountChange:(value:string)=>void;onClose:()=>void;
 onConfirm:(lines:CounterPayment[],customerId?:string,newCustomerName?:string,pixAssociation?:PixAssociation)=>Promise<void>;busy:boolean;externalError:string;
 customers:Customer[];balances:Record<string,number>;defaultCustomerId:string;pixSettings:Settings;saleRequestId:string;allowBankPix:boolean;editingOrder:Order|null;
 onCreateCustomer:(name:string)=>Promise<Customer>;
}){
 const [stage,setStage]=useState<CounterPayStage>('choose');
 const [selected,setSelected]=useState<CounterMethod|null>(null);
 const [cashReceived,setCashReceived]=useState('');
 const [creditCustomerId,setCreditCustomerId]=useState<string|null>(defaultCustomerId&&customers.some(c=>c.id===defaultCustomerId&&c.active)?defaultCustomerId:null);
 const [splitLines,setSplitLines]=useState<CounterPayment[]>([]);
 const [splitMethod,setSplitMethod]=useState<CounterMethod|null>(null);
 const [splitAmount,setSplitAmount]=useState('');
 const [splitTendered,setSplitTendered]=useState('');
 const [error,setError]=useState('');
 const [pixVerified,setPixVerified]=useState(false);
 const [pixMatches,setPixMatches]=useState<PixMatch[]>([]),[pixSelected,setPixSelected]=useState(''),[pixBankError,setPixBankError]=useState(''),[pixStartedAt,setPixStartedAt]=useState(0);
 const pixSeen=useRef(new Set<string>());
 const pixAuto=useRef({id:'',count:0,blocked:false,attempted:false,startedAt:0});
 const [pixNeedsReview,setPixNeedsReview]=useState(false);
 const pixAudioRef=useRef<AudioContext|null>(null);
 useEffect(()=>()=>{void pixAudioRef.current?.close().catch(()=>{})},[]);
 const dialogRef=useRef<HTMLDivElement>(null),cashRef=useRef<HTMLInputElement>(null),splitRef=useRef<HTMLInputElement>(null);
 const totalCents=Math.round(total*100);
 const previousPaidCents=editingOrder?.payment_status==='paid'?Math.round(Number(editingOrder.total)*100):0;
 const differenceCents=totalCents-previousPaidCents;
 const remaining=totalCents-splitLines.reduce((sum,p)=>sum+Math.round(p.amount*100),0);
 const cashCents=cashReceived.trim()?paymentCents(cashReceived):totalCents;
 const cashChange=cashCents===null?null:cashCents-totalCents;
 const payNames:Record<CounterMethod,string>={dinheiro:'Dinheiro',pix:'Pix',cartao:'Cartão',conta:'Conta / Fiado'};
 const fullPixTxid='G'+saleRequestId.replace(/-/g,'').slice(0,16).toUpperCase()+String(totalCents).padStart(8,'0');
 const pixFor=(cents:number,txid='***')=>{
  try{return {payload:buildPixPayload(pixSettings,cents,txid),error:''}}
  catch(err){return {payload:'',error:err instanceof Error?err.message:'Falha ao gerar o Pix.'}}
 };
 const fullPix=useMemo(()=>pixFor(totalCents,fullPixTxid),[pixSettings.pix_key,pixSettings.pix_key_type,pixSettings.pix_receiver,pixSettings.pix_city,totalCents,fullPixTxid]);
 useEffect(()=>{
  if(stage!=='pix'||!fullPix.payload||!allowBankPix)return;
  let stopped=false;let timer:number|undefined;const controller=new AbortController();
  const startedAt=Date.now();pixAuto.current={id:'',count:0,blocked:false,attempted:false,startedAt};setPixNeedsReview(false);setPixStartedAt(startedAt);setPixMatches([]);setPixSelected('');setPixBankError('');pixSeen.current.clear();
  const poll=async()=>{
   try{
    const result=await pixApi<{matches:PixMatch[]}>('search',{amountCents:totalCents,startedAt,requestId:saleRequestId},controller.signal);
    if(stopped)return;
    const matches=result.matches;
     const auto=pixAuto.current;
     if(matches.length>1||(auto.id&&matches.length===1&&auto.id!==matches[0].id)){auto.blocked=true;setPixNeedsReview(true)}
     if(matches.length===1){auto.count=auto.id===matches[0].id?auto.count+1:1;auto.id=matches[0].id}else auto.count=0;
     setPixMatches(matches);setPixBankError('');
    setPixSelected(prev=>matches.some(p=>p.id===prev)?prev:matches.length===1?matches[0].id:'');
    if(matches.some(p=>!pixSeen.current.has(p.id))){
     matches.forEach(p=>pixSeen.current.add(p.id));
     try{
      const ctx=pixAudioRef.current;
      if(ctx&&ctx.state==='running'){
       const oscillator=ctx.createOscillator(),gain=ctx.createGain();
       oscillator.type='sine';oscillator.frequency.value=880;gain.gain.setValueAtTime(.09,ctx.currentTime);
       gain.gain.exponentialRampToValueAtTime(.001,ctx.currentTime+.35);
       oscillator.connect(gain);gain.connect(ctx.destination);oscillator.start();oscillator.stop(ctx.currentTime+.35);
      }
     }catch{}
    }
   }catch(err){if(!stopped){pixAuto.current.count=0;setPixBankError(readableError(err));setPixMatches([]);setPixSelected('')}}
   finally{if(!stopped)timer=window.setTimeout(poll,3000)}
  };
  void poll();
  return()=>{stopped=true;controller.abort();if(timer!==undefined)window.clearTimeout(timer)};
 },[stage,fullPix.payload,totalCents,saleRequestId,allowBankPix]);
 const splitPixCents=splitAmount.trim()?paymentCents(splitAmount):remaining;
 const splitPix=useMemo(()=>pixFor(splitPixCents??0),[pixSettings.pix_key,pixSettings.pix_key_type,pixSettings.pix_receiver,pixSettings.pix_city,splitPixCents]);
 useEffect(()=>{setStage('choose');setSelected(null);setSplitLines([]);setSplitMethod(null);setSplitAmount('');setPixVerified(false);setError('')},[total]);
 useEffect(()=>{
  // O campo de busca recebe foco ao abrir Conta / Fiado.
  // Após escolher cliente com Enter, o foco vai para Finalizar;
  // o próximo Enter confirma sem precisar do mouse.
  if(stage==='account'){
   if(creditCustomerId)
    dialogRef.current?.querySelector<HTMLButtonElement>('.counter-pay-account .counter-pay-finish')?.focus();
   else
    dialogRef.current?.querySelector<HTMLInputElement>('#counter-credit-search')?.focus();
  }else if(stage==='cash'){
   cashRef.current?.focus();
  }else if(stage==='split'&&splitMethod==='conta'&&!creditCustomerId){
   // Também facilita selecionar o cliente nas parcelas fiadas.
   dialogRef.current?.querySelector<HTMLInputElement>('#counter-credit-search')?.focus();
  }else if(stage==='split'&&splitMethod){
   splitRef.current?.focus();
  }else{
   dialogRef.current?.focus();
  }
 },[stage,splitMethod,creditCustomerId]);
 const chooseMethod=(method:CounterMethod)=>{
  if(busy)return;
  if(editingOrder&&method==='conta'){setError('Vendas já registradas não podem ser convertidas em fiado aqui.');return}
  setSelected(method);setError('');setPixVerified(false);
  // On an edit, record the reconciled total manually; never show a QR for the full amount again.
  if(editingOrder){setStage('confirm');return}
  if(method==='pix'){
    try{pixAudioRef.current??=new AudioContext();void pixAudioRef.current.resume().catch(()=>{})}catch{}
    setStage('pix');
   }
  else if(method==='dinheiro'){setCashReceived('');setStage('cash')}
  else if(method==='conta')setStage('account');
  else setStage('confirm');
 };
 const startSplit=()=>{
  if(busy)return;
  setSelected(null);setSplitLines([]);setSplitMethod(null);setSplitAmount('');setSplitTendered('');setPixVerified(false);setError('');setStage('split');
 };
 const addSplit=()=>{
  if(busy||!splitMethod)return;
  if(editingOrder&&splitMethod==='conta'){setError('Não é possível converter uma venda existente em fiado.');return}
  if(splitMethod==='conta'&&!creditCustomerId){setError('Selecione um cliente cadastrado para a parcela fiada.');return}
  if(splitMethod==='pix'&&!editingOrder&&(!splitPix.payload||!pixVerified)){setError('Confira no banco o recebimento do Pix e marque a confirmação antes de adicionar a parcela.');return}
  if(splitLines.length>=8){setError('Limite de oito parcelas por venda.');return}
  const amount=splitAmount.trim()?paymentCents(splitAmount):remaining;
  if(amount===null||amount<=0||amount>remaining){setError('Valor inválido: informe até o restante da venda.');return}
  let tendered:number|null=null;
  if(splitMethod==='dinheiro'&&splitTendered.trim()){
   tendered=paymentCents(splitTendered);
   if(tendered===null||tendered<amount){setError('O dinheiro entregue deve cobrir a parcela.');return}
  }
  setSplitLines(prev=>[...prev,{method:splitMethod,amount:amount/100,tendered_amount:tendered===null?null:tendered/100}]);
  setSplitMethod(null);setSplitAmount('');setSplitTendered('');setPixVerified(false);setError('');
 };
 const confirm=()=>{
  if(busy)return;
  if(!Number.isFinite(total)||totalCents<=0||totalCents>99999999){setError('O total precisa ser maior que zero e inferior a R$ 1 milhão.');return}
  if(stage==='pix'){
   if(!fullPix.payload){setError('Não foi possível gerar o código Pix. Confira a chave nas configurações.');return}
   if(!allowBankPix){if(window.confirm('Confirme somente após conferir o recebimento na sua conta.'))void onConfirm([{method:'pix',amount:totalCents/100,tendered_amount:null}]);return}
    if(!pixSelected||!pixMatches.some(p=>p.id===pixSelected)||!pixStartedAt){setError('Aguarde um Pix compatível ou use a confirmação manual após consultar o banco.');return}
    pixAuto.current.attempted=true;setError('');void onConfirm([{method:'pix',amount:totalCents/100,tendered_amount:null}],undefined,undefined,{paymentId:pixSelected,startedAt:pixStartedAt,amountCents:totalCents,requestId:saleRequestId});return;
  }
  if(stage==='confirm'&&selected){
   if(editingOrder&&selected==='conta')return;
   onConfirm([{method:selected,amount:totalCents/100,tendered_amount:null}]);return
  }
  if(stage==='account'){
   if(!creditCustomerId){setError('Selecione um cliente cadastrado para anotar na Conta.');return}
   onConfirm([{method:'conta',amount:totalCents/100,tendered_amount:null}],creditCustomerId);return;
  }
  if(stage==='cash'){
   if(cashCents===null||cashCents<totalCents){setError('Informe um valor recebido suficiente.');return}
   onConfirm([{method:'dinheiro',amount:totalCents/100,tendered_amount:cashReceived.trim()?cashCents/100:null}]);return;
  }
  if(stage==='split'){
   if(splitMethod){addSplit();return}
   if(remaining!==0||splitLines.length<2||new Set(splitLines.map(p=>p.method)).size<2){
    setError('Distribua todo o total entre pelo menos duas formas diferentes.');return;
   }
   if(splitLines.some(p=>p.method==='conta')&&!creditCustomerId){setError('Selecione o cliente da Conta.');return}
   onConfirm(splitLines,creditCustomerId||undefined);
  }
 };
 // A janela Pix precisa receber Enter mesmo se o foco escapar para o caixa.
 // Captura antes dos atalhos do PDV e ignora repetição de tecla pressionada.
 // Wait for two successful polls with the same sole candidate. Never auto-retry
 // after a save attempt, or auto-associate a receipt after ambiguity was observed.
 useEffect(()=>{
  const auto=pixAuto.current;
  if(stage!=='pix'||!allowBankPix||busy||externalError||pixBankError||!fullPix.payload||!pixStartedAt||auto.startedAt!==pixStartedAt||auto.blocked||auto.attempted||auto.count<2||pixMatches.length!==1||auto.id!==pixMatches[0].id)return;
  auto.attempted=true;setError('');
  void onConfirm([{method:'pix',amount:totalCents/100,tendered_amount:null}],undefined,undefined,{paymentId:auto.id,startedAt:pixStartedAt,amountCents:totalCents,requestId:saleRequestId,automatic:true});
 },[stage,allowBankPix,busy,externalError,pixBankError,fullPix.payload,pixStartedAt,pixMatches,totalCents,saleRequestId,onConfirm]);
 const pixConfirmRef=useRef(confirm);
 useEffect(()=>{pixConfirmRef.current=confirm});
 useEffect(()=>{
  if(stage!=='pix')return;
  const handlePixEnter=(e:KeyboardEvent)=>{
   if(e.key!=='Enter'||e.isComposing)return;
   e.preventDefault();e.stopImmediatePropagation();
   if(!busy&&!e.repeat)pixConfirmRef.current();
  };
  window.addEventListener('keydown',handlePixEnter,true);
  const frame=window.requestAnimationFrame(()=>{if(!busy)dialogRef.current?.focus()});
  return()=>{window.cancelAnimationFrame(frame);window.removeEventListener('keydown',handlePixEnter,true)};
 },[stage,busy,fullPix.payload]);
 const keys=(e:ReactKey<HTMLDivElement>)=>{
  if(e.key==='Escape'){e.preventDefault();e.stopPropagation();if(!busy)onClose();return}
  if(e.key==='Tab'){
   const focusable=[...dialogRef.current?.querySelectorAll<HTMLElement>('button:not(:disabled),input:not(:disabled)')||[]];
   if(focusable.length){
    const first=focusable[0],last=focusable[focusable.length-1];
    if(e.shiftKey&&(document.activeElement===first||document.activeElement===dialogRef.current)){e.preventDefault();last.focus();return}
    if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();return}
   }
  }
  if(busy)return;
  if(e.ctrlKey&&e.key==='Enter'){e.preventDefault();e.stopPropagation();confirm();return}
  const input=(e.target as HTMLElement).tagName==='INPUT';
  if(stage==='choose'&&!input&&['1','2','3','4','5'].includes(e.key)){
   e.preventDefault();e.stopPropagation();
   if(e.key==='4')startSplit();
   else chooseMethod(({1:'dinheiro',2:'pix',3:'cartao',5:'conta'} as Record<string,CounterMethod>)[e.key]);
   return;
  }
  if(stage==='split'&&!splitMethod&&!input&&['1','2','3','4'].includes(e.key)){
   e.preventDefault();e.stopPropagation();
   if(editingOrder&&e.key==='4')return;
   setSplitMethod(({1:'dinheiro',2:'pix',3:'cartao',4:'conta'} as Record<string,CounterMethod>)[e.key]);setPixVerified(false);setError('');
   return;
  }
  if(stage==='split'&&!splitMethod&&!input&&e.key==='Backspace'&&splitLines.length){
   e.preventDefault();e.stopPropagation();setSplitLines(prev=>prev.slice(0,-1));setError('');return;
  }
  if(e.key==='Enter'&&!e.shiftKey){e.preventDefault();e.stopPropagation();if(!e.repeat)confirm()}
 };
 return <div className="counter-pay-overlay">
  <div className={stage==='pix'?'counter-pay-dialog counter-pay-dialog-pix':'counter-pay-dialog'} role="dialog" aria-modal="true" aria-label={editingOrder?'Salvar alterações da venda':'Finalizar venda'}
   tabIndex={-1} ref={dialogRef} onKeyDown={keys}>
   <header className="counter-pay-header"><div><small>GELADÃO · FRENTE DE CAIXA</small><h2>{editingOrder?'Editar venda #'+editingOrder.order_number:'Finalizar venda'}</h2></div>
    <button type="button" aria-label="Voltar à venda" onClick={onClose} disabled={busy}>×</button></header>
   <div className="counter-pay-total"><span>{editingOrder?'NOVO TOTAL DA VENDA':'TOTAL A PAGAR'}</span><strong>{cash(total)}</strong></div>
   {editingOrder&&<section className="counter-pay-edit-summary" aria-label="Acerto da venda">
    <div><span>Valor anterior ({paymentLabels[editingOrder.payment_method]||editingOrder.payment_method})</span><strong>{cash(Number(editingOrder.total))}</strong></div>
    <div><span>Já recebido</span><strong>{cash(previousPaidCents/100)}</strong></div>
    <div><span>{differenceCents<0?'Diferença a devolver':differenceCents>0?'Diferença a receber':'Diferença'}</span><strong>{cash(Math.abs(differenceCents)/100)}</strong></div>
    <p className="counter-pay-hint">Confirme o acerto apenas da diferença e registre a composição do total atualizado. Não cobre novamente o valor já recebido.</p>
   </section>}
   {stage!=='pix'&&<div className="counter-pay-discount"><label htmlFor="counter-discount">Desconto (R$)</label>
    <input id="counter-discount" type="number" min="0" step=".01" disabled={busy} value={discount}
     onChange={e=>onDiscountChange(e.target.value)}/></div>}
   {stage==='choose'&&<section className="counter-pay-body"><h3>{editingOrder?'Forma de pagamento do total atualizado':'Forma de pagamento'}</h3>
    <div className="counter-pay-options">
     <button type="button" onClick={()=>chooseMethod('dinheiro')}><kbd>1</kbd><span>▤</span><strong>Dinheiro</strong></button>
     <button type="button" onClick={()=>chooseMethod('pix')}><kbd>2</kbd><span>▦</span><strong>Pix</strong></button>
     <button type="button" onClick={()=>chooseMethod('cartao')}><kbd>3</kbd><span>▣</span><strong>Cartão</strong></button>
     <button type="button" onClick={startSplit}><kbd>4</kbd><span>⇄</span><strong>Dividir pagamento</strong></button>
     {!editingOrder&&<button type="button" onClick={()=>chooseMethod('conta')} className="counter-pay-account-option"><kbd>5</kbd><span>▧</span><strong>Conta — Fiado</strong><small>Buscar ou cadastrar cliente na hora</small></button>}
    </div>
    <p className="counter-pay-hint">{editingOrder?'Selecione a forma que corresponde ao total da venda, incluindo o valor anterior. Use pagamento dividido se houve mais de uma modalidade.':'Digite 1, 2, 3, 4 ou 5. Cadastre novos clientes na própria tela. Fiados não entram como recebidos.'}</p>
   </section>}
   {stage==='pix'&&<section className="counter-pay-body counter-pay-pix">
     <PixCodePanel payload={fullPix.payload} error={fullPix.error} amount={total}
      verified={pixVerified} onVerifiedChange={value=>{setPixVerified(value);setError('')}} busy={busy} confirmWithEnter/>
     {allowBankPix&&fullPix.payload&&<div className={'pix-live-status'+(pixMatches.length&&!pixBankError?' pix-live-found':'')} role="status" aria-live="polite">
      <strong>{busy?'✓ Pix recebido · Finalizando...':pixBankError?'Consulta indisponível':pixNeedsReview||pixMatches.length>1?'Confira o recebimento':pixMatches.length?'✓ Pix localizado':'Aguardando pagamento...'}</strong>
      {pixBankError?<small>{pixBankError}</small>:pixNeedsReview||pixMatches.length>1?<small>Selecione o Pix correto e pressione Enter.</small>:!busy&&pixMatches.length===1?<small>Validando recebimento.</small>:null}
      {(pixNeedsReview||pixMatches.length>1||externalError)&&pixMatches.map(p=><label key={p.id} className="checkbox"><input type="radio" name="bank-pix" checked={pixSelected===p.id} disabled={busy} onChange={()=>{setPixSelected(p.id);setError('')}}/>{cash(p.amountCents/100)} · {new Date(p.approvedAt).toLocaleTimeString('pt-BR',{hour:'2-digit',minute:'2-digit',second:'2-digit',timeZone:'America/Fortaleza'})} · ID {p.id.slice(-6)}</label>)}
     </div>}
     {(!allowBankPix||pixNeedsReview||pixMatches.length>1||externalError)&&<button type="button" className="counter-pay-finish" onClick={confirm} disabled={busy||!fullPix.payload||(allowBankPix&&!pixSelected)}>{busy?'Registrando...':'Confirmar · Enter'}</button>}
     {allowBankPix&&<button type="button" className="counter-pay-back pix-manual-link" disabled={busy||!fullPix.payload} onClick={()=>{pixAuto.current.blocked=true;setPixNeedsReview(true);if(window.confirm('Use somente se confirmou o crédito na própria conta. Esta opção não vincula um recebimento bancário à venda. Finalizar manualmente?'))void onConfirm([{method:'pix',amount:totalCents/100,tendered_amount:null}])}}>Confirmação manual</button>}
    </section>}
    {stage==='confirm'&&<section className="counter-pay-body counter-pay-ready">
    <h3>{selected?payNames[selected]:''}</h3><p>{editingOrder?'Total atualizado:':'Pagamento integral de'} <strong>{cash(total)}</strong></p>
    <p className="counter-pay-hint">{editingOrder?'Confirme somente após acertar a diferença com o cliente. Será atualizado o mesmo pedido, sem gerar uma nova cobrança.':'Confirme o recebimento antes de registrar a venda.'}</p>
    <button type="button" className="counter-pay-finish" onClick={confirm} disabled={busy}>{busy?'Salvando...':editingOrder?'Salvar alterações · Enter':'Confirmar pagamento · Enter'}</button>
    <button type="button" className="counter-pay-back" onClick={()=>setStage('choose')} disabled={busy}>Alterar forma</button>
   </section>}
   {stage==='account'&&<section className="counter-pay-body counter-pay-account">
    <h3>Conta · Anotar fiado</h3>
    <p className="counter-pay-hint">Digite o nome ou telefone e pressione Enter para selecionar. Se o nome não existir, um único Enter cadastra o cliente e finaliza a venda fiada. Para clientes existentes, selecione e confirme normalmente.</p>
    <CreditCustomerPicker customers={customers} selectedId={creditCustomerId} onSelect={setCreditCustomerId} balances={balances} onCreate={onCreateCustomer} busy={busy} onCreateAndFinish={async name=>{
      if(!Number.isFinite(total)||totalCents<=0||totalCents>99999999){setError('Confira o total da venda.');return}
      setError('');await onConfirm([{method:'conta',amount:totalCents/100,tendered_amount:null}],undefined,name);
     }}/>
    {creditCustomerId&&<div className="counter-credit-preview"><span>Novo saldo devedor</span>
      <strong>{cash((balances[creditCustomerId]||0)+total)}</strong>
      <small>Compra atual: {cash(total)} · não recebida</small></div>}
    <button type="button" className="counter-pay-finish" onClick={confirm} disabled={busy||!creditCustomerId}>{busy?'Salvando...':'Anotar na Conta · Enter'}</button>
    <button type="button" className="counter-pay-back" onClick={()=>setStage('choose')} disabled={busy}>Alterar forma de pagamento</button>
   </section>}
   {stage==='cash'&&<section className="counter-pay-body counter-pay-cash"><h3>Pagamento em dinheiro</h3>
    <label htmlFor="counter-cash-received">Valor entregue pelo cliente (R$)</label>
    <input id="counter-cash-received" ref={cashRef} autoComplete="off" inputMode="decimal" disabled={busy}
     placeholder={cash(total)} value={cashReceived} onChange={e=>{setCashReceived(e.target.value);setError('')}}/>
    <div className="counter-pay-change"><span>Troco</span><strong>{cash(cashChange===null||cashChange<0?0:cashChange/100)}</strong></div>
    <p className="counter-pay-hint">Valor vazio = pagamento exato. Digite o recebido e pressione Enter.</p>
    <button type="button" className="counter-pay-finish" onClick={confirm} disabled={busy}>{busy?'Salvando...':'Confirmar dinheiro · Enter'}</button>
    <button type="button" className="counter-pay-back" onClick={()=>setStage('choose')} disabled={busy}>Alterar forma</button>
   </section>}
   {stage==='split'&&<section className="counter-pay-body counter-pay-split"><h3>Dividir pagamento</h3>
    <div className="counter-pay-remaining"><span>{editingOrder?'Restante a distribuir':'Restante a pagar'}</span><strong>{cash(Math.max(0,remaining)/100)}</strong></div>
    {splitLines.length>0&&<div className="counter-pay-lines">{splitLines.map((line,i)=><div key={i}>
     <span>{i+1}. {payNames[line.method]}</span><strong>{cash(line.amount)}</strong>
     <button type="button" aria-label={'Remover parcela '+(i+1)}
      onClick={()=>{setSplitLines(v=>v.filter((_,j)=>j!==i));setError('')}}>×</button>
    </div>)}</div>}
    {remaining>0&&<div className="counter-pay-pick"><p>{editingOrder?'Próxima forma · teclas 1, 2 ou 3':'Próxima forma · teclas 1, 2, 3 ou 4 (Conta)'}</p>
     <div>{(['dinheiro','pix','cartao','conta'] as CounterMethod[]).filter(v=>!editingOrder||v!=='conta').map((v,i)=><button key={v} type="button"
       className={v===splitMethod?'selected':''} onClick={()=>{setSplitMethod(v);setPixVerified(false);setError('')}}><kbd>{i+1}</kbd> {payNames[v]}</button>)}</div>
    </div>}
    {splitMethod&&remaining>0&&<div className="counter-pay-entry">
      <label htmlFor="counter-split-amount">Valor em {payNames[splitMethod]} (R$)</label>
      <input id="counter-split-amount" ref={splitRef} inputMode="decimal" autoComplete="off" disabled={busy}
       placeholder={cash(remaining/100)} value={splitAmount} onChange={e=>{setSplitAmount(e.target.value);setPixVerified(false);setError('')}}/>
      {splitMethod==='dinheiro'&&!editingOrder&&<><label htmlFor="counter-split-received">Dinheiro entregue (opcional)</label>
       <input id="counter-split-received" inputMode="decimal" autoComplete="off" disabled={busy}
        placeholder="Em branco = valor exato" value={splitTendered} onChange={e=>setSplitTendered(e.target.value)}/></>}
      {splitMethod==='conta'&&<CreditCustomerPicker customers={customers} selectedId={creditCustomerId} onSelect={setCreditCustomerId} balances={balances} onCreate={onCreateCustomer} busy={busy}/>}
      {splitMethod==='pix'&&!editingOrder&&<PixCodePanel payload={splitPix.payload} error={splitPix.error} amount={(splitPixCents||0)/100}
       verified={pixVerified} onVerifiedChange={value=>{setPixVerified(value);setError('')}} busy={busy}/>}
      <button type="button" className="counter-pay-add" onClick={addSplit}
       disabled={busy||(splitMethod==='pix'&&!editingOrder&&(!pixVerified||!splitPix.payload))}>
       {splitMethod==='pix'&&!editingOrder?'Recebi o Pix · Adicionar parcela':'Adicionar parcela · Enter'}
      </button>
    </div>}
    {remaining===0&&<div className="counter-pay-complete"><strong>{editingOrder?'Total distribuído!':'Pagamento completo!'}</strong><p>{editingOrder?'Enter salva as alterações.':'Enter confirma a venda.'}</p></div>}
    <div className="counter-pay-split-actions"><button type="button" className="counter-pay-back" disabled={busy} onClick={()=>setStage('choose')}>Voltar</button>
     {remaining===0&&<button type="button" className="counter-pay-finish" onClick={confirm} disabled={busy}>{busy?'Salvando...':editingOrder?'Salvar alterações · Enter':'Finalizar · Enter'}</button>}</div>
    <p className="counter-pay-hint">Digite a forma, o valor e Enter. Valor vazio usa o saldo restante. Backspace desfaz a última parcela.</p>
   </section>}
   {(error||externalError)&&<div className="counter-pay-error" role="alert">
    <strong>{externalError?(editingOrder?'Alterações não salvas':'Venda não registrada'):'Confira o pagamento'}</strong>
    <span>{error||externalError}</span>
    {externalError&&<>
     {selected==='cartao'&&<small>Se você já cobrou na maquininha, não cobre novamente. Corrija o estoque e registre a venda.</small>}
     <button type="button" onClick={onClose} disabled={busy}
      onKeyDown={e=>{if(e.key==='Enter'||e.key===' ')e.stopPropagation()}}>Voltar ao Balcão e corrigir</button>
    </>}
   </div>}
   {stage!=='pix'&&<footer className="counter-pay-footer"><span>Esc · Voltar</span><span>Enter · Avançar / Confirmar</span></footer>}
  </div>
 </div>;
}

function SaleDateEditor({order,day,setDay,busy,error,onClose,onSave,onEdit}:{order:Order;day:string;setDay:(day:string)=>void;busy:boolean;error:string;onClose:()=>void;onSave:()=>void;onEdit:()=>void}){
 const ref=useRef<HTMLDialogElement>(null);
 useEffect(()=>{
  const dialog=ref.current;
  const active=document.activeElement instanceof HTMLElement?document.activeElement:null;
  if(dialog&&!dialog.open)dialog.showModal();
  return()=>{if(dialog?.open)dialog.close();active?.focus({preventScroll:true})};
 },[]);
 return <dialog ref={ref} className="sale-date-editor" aria-labelledby="sale-date-title" onCancel={e=>{e.preventDefault();if(!busy)onClose()}} onKeyDown={e=>{if(e.key!=='Escape')e.stopPropagation()}} onClick={e=>{if(e.target===e.currentTarget&&!busy)onClose()}}>
  <form onSubmit={e=>{e.preventDefault();onSave()}}>
   <div className="sale-date-heading"><div><h2 id="sale-date-title">Editar venda #{order.order_number}</h2><small>{order.channel==='balcao'?'Balcão':'Delivery'} · {cash(Number(order.total))}</small></div><button type="button" className="outline" disabled={busy} onClick={onClose} aria-label="Fechar edição">×</button></div>
   <label>Data da venda<input type="date" required max={historyToday()} value={day} disabled={busy} onChange={e=>setDay(e.target.value)}/></label>
   <small className="sale-date-hint">Altera apenas a data da venda. O horário original, os produtos, os custos e os pagamentos permanecem iguais.</small>
   {error&&<p role="alert" className="sale-date-error">{error}</p>}
   <button className="primary" type="submit" disabled={busy||!day||day>historyToday()||day===historyToday(new Date(order.sold_at))}>{busy?'Salvando…':'Salvar data'}</button>
   <button className="outline" type="button" disabled={busy} onClick={onEdit}>Editar produtos e pagamento</button>
  </form>
 </dialog>;
}

function App(){
 const [appearance,setAppearance]=useState(readAppearance);
 useEffect(()=>saveAppearance(appearance),[appearance]);
 const [user,setUser]=useState<User|null>(null),[authReady,setAuthReady]=useState(false);
 const [mobileDelivery,setMobileDelivery]=useState(()=>window.matchMedia('(max-width: 720px), (pointer: coarse) and (max-width: 1000px)').matches);
 useEffect(()=>{
  const media=window.matchMedia('(max-width: 720px), (pointer: coarse) and (max-width: 1000px)');
  const update=()=>setMobileDelivery(media.matches);
  media.addEventListener('change',update);update();
  return()=>media.removeEventListener('change',update);
 },[]);
 const [deliveryPrintTerminal,setDeliveryPrintTerminal]=useState(()=>{try{return localStorage.getItem('geladao.delivery-print-terminal')==='1'}catch{return false}});
 const [deliveryPrintStatus,setDeliveryPrintStatus]=useState<DeliveryPrintStatus|null>(null);
 const [deliveryPrintOnline,setDeliveryPrintOnline]=useState(false);
 const [deliveryPrintConfigured,setDeliveryPrintConfigured]=useState(()=>{try{return localStorage.getItem('geladao.delivery-print-terminal')!==null}catch{return false}});
 const wakeDeliveryPrint=useRef<()=>void>(()=>{});
 const [deliveryPrintMessage,setDeliveryPrintMessage]=useState('');
 const printLock=useRef(false);
 const remoteReceipt=useRef<(o:Order)=>Promise<boolean>>(async()=>false);
 const printerRuntime=useRef({enabled:false,ready:false,active:false});
 const [staff,setStaff]=useState<Staff|null>(null),[email,setEmail]=useState(''),[password,setPassword]=useState(''),[busy,setBusy]=useState(false);
 const [invalidRecoveryLink]=useState(()=>recoveryLinkError(window.location.search,window.location.hash));
 const [authMode,setAuthMode]=useState<'login'|'forgot'|'recovery'>(()=>invalidRecoveryLink?'forgot':new URLSearchParams(window.location.search).get('recover')==='1'?'recovery':'login');
 const [newPassword,setNewPassword]=useState(''),[confirmPassword,setConfirmPassword]=useState('');
 const [page,setPage]=useState<Page>('dashboard'),[menu,setMenu]=useState(false),[mobile,setMobile]=useState(false),[notice,setNotice]=useState(''),[loading,setLoading]=useState(false);
 const [deliveryHistoryQuery,setDeliveryHistoryQuery]=useState('');
 const [deliveryHistoryLimit,setDeliveryHistoryLimit]=useState(30);
 const [counterHistoryLimit,setCounterHistoryLimit]=useState(30);
 const [historyMode,setHistoryMode]=useState<'today'|'custom'>('today');
 const [historyTodayDate,setHistoryTodayDate]=useState(historyToday);
 const [historyCustomDate,setHistoryCustomDate]=useState(historyToday);
 const [historyEdit,setHistoryEdit]=useState<Order|null>(null);
 const [historyEditDay,setHistoryEditDay]=useState(''),[historyEditError,setHistoryEditError]=useState('');
 const dateSaveLock=useRef(false);
 const [historyResult,setHistoryResult]=useState<{key:string;rows:Order[];error:string}>({key:'',rows:[],error:''});
 const [staffMembers,setStaffMembers]=useState<Staff[]>([]),[memberEmail,setMemberEmail]=useState(''),[memberRole,setMemberRole]=useState('operador'),[memberActive,setMemberActive]=useState(true);
 const [cats,setCats]=useState<Cat[]>([]),[products,setProducts]=useState<Product[]>([]),[customers,setCustomers]=useState<Customer[]>([]),[orders,setOrders]=useState<Order[]>([]);
 const [creditBalances,setCreditBalances]=useState<CreditBalance[]>([]),[creditReceipts,setCreditReceipts]=useState<CreditReceipt[]>([]),[creditAllocations,setCreditAllocations]=useState<CreditAllocation[]>([]);
 const [creditSearch,setCreditSearch]=useState(''),[creditSelectedCustomer,setCreditSelectedCustomer]=useState<string|null>(null);
 const [creditPaymentAmount,setCreditPaymentAmount]=useState(''),[creditPaymentMethod,setCreditPaymentMethod]=useState<'dinheiro'|'pix'|'cartao'>('pix'),[creditPaymentNote,setCreditPaymentNote]=useState(''),[creditPaymentBusy,setCreditPaymentBusy]=useState(false),[creditPaymentError,setCreditPaymentError]=useState('');
 const [creditOrderItems,setCreditOrderItems]=useState<CreditOrderItem[]>([]),[creditOrderId,setCreditOrderId]=useState<string|null>(null),[creditItemsLoading,setCreditItemsLoading]=useState(false);
 const creditPaymentRequestId=useRef(crypto.randomUUID());
 const [settings,setSettings]=useState<Settings>({store_name:'GELADÃO',store_subtitle:'Distribuidora de Bebidas',store_phone:'(85) 99176-0621',store_address:'',receipt_footer:'Obrigado pela preferência!',auto_print:false,pix_key:'',pix_receiver:'',pix_city:'',pix_key_type:'auto'});
 const [dashboardRevision,setDashboardRevision]=useState(0);
 const [query,setQuery]=useState(''),[customerQuery,setCustomerQuery]=useState(''),[orderQuery,setOrderQuery]=useState('');
 const [showArchivedProducts,setShowArchivedProducts]=useState(false);
 const [selectedProductCategory,setSelectedProductCategory]=useState<number|'uncategorized'|null>(null);
 const [showCategoryForm,setShowCategoryForm]=useState(false);
 const [savingCategory,setSavingCategory]=useState(false);
 const [editingCategory,setEditingCategory]=useState<Cat|null>(null);
 const [changingProductId,setChangingProductId]=useState<string|null>(null);
 const [showExcludedOrders,setShowExcludedOrders]=useState(false);
 const [selectedOrderIds,setSelectedOrderIds]=useState<string[]>([]);
 const [excludingOrders,setExcludingOrders]=useState(false);
 const [saleOpen,setSaleOpen]=useState(false),[saleChannel,setSaleChannel]=useState<'balcao'|'delivery'>('delivery'),[editing,setEditing]=useState<Order|null>(null);
 const [deliveryPendingProductId,setDeliveryPendingProductId]=useState<string|null>(null);
 const [deliveryQty,setDeliveryQty]=useState('1');
 const [deliverySaleFormat,setDeliverySaleFormat]=useState<SaleFormat>('unidade');
 const [deliveryChoosingFormat,setDeliveryChoosingFormat]=useState(false);
 const [deliveryChoiceIndex,setDeliveryChoiceIndex]=useState(-1);
 const [deliveryError,setDeliveryError]=useState('');
 const [counterSaleFormat,setCounterSaleFormat]=useState<SaleFormat>('unidade'),[counterChoosingFormat,setCounterChoosingFormat]=useState(false);
 const [counterRemoveOpen,setCounterRemoveOpen]=useState(false);
 const [counterQty,setCounterQty]=useState('1'),[counterUnitPrice,setCounterUnitPrice]=useState(''),[counterPaymentError,setCounterPaymentError]=useState(''),[counterError,setCounterError]=useState(''),[counterChoiceIndex,setCounterChoiceIndex]=useState(-1),[counterLastProductId,setCounterLastProductId]=useState<string|null>(null),[counterPendingProductId,setCounterPendingProductId]=useState<string|null>(null),[counterPaymentOpen,setCounterPaymentOpen]=useState(false),[counterClock,setCounterClock]=useState(()=>new Date());
 const [form,setForm]=useState<Form>(initialForm),[cart,setCart]=useState<Line[]>([]),[productSearch,setProductSearch]=useState(''),[customerSearch,setCustomerSearch]=useState(''),[customerChoiceIndex,setCustomerChoiceIndex]=useState(-1);
 const [newProduct,setNewProduct]=useState(false),[editProduct,setEditProduct]=useState<Product|null>(null);
 const [productForm,setProductForm]=useState({name:'',category_id:'',barcode:'',sku:'',unit:'UN',purchase_price:'0',sale_price:'0',track_stock:false,stock_qty:'0',min_stock:'0',active:true,fardo_enabled:false,units_per_fardo:'12',fardo_sale_price:'0',fardo_barcode:''});
 // Indicador visual calculado em tempo real, sem gravar ou alterar preços.
 // Margem bruta = (venda - compra) / venda, e não markup sobre o custo.
 const productGrossMargin=useMemo(()=>{
  const cost=number(productForm.purchase_price);
  const sale=number(productForm.sale_price);
  return Number.isFinite(cost)&&Number.isFinite(sale)&&cost>=0&&sale>0
   ?(sale-cost)/sale*100:null;
 },[productForm.purchase_price,productForm.sale_price]);
 const [newCustomer,setNewCustomer]=useState(false),[editCustomer,setEditCustomer]=useState<Customer|null>(null);
 const [custForm,setCustForm]=useState({name:'',phone:'',street:'',neighborhood:'',house_number:'',complement:''});
 const [catName,setCatName]=useState(''),[catIcon,setCatIcon]=useState('📦');
 const searchRef=useRef<HTMLInputElement>(null);
 const deliveryCustomerRef=useRef<HTMLInputElement>(null);
 const deliveryQtyRef=useRef<HTMLInputElement>(null);
 const deliveryFormatRef=useRef<HTMLDivElement>(null);
 const deliveryPaymentRef=useRef<HTMLSelectElement>(null);
 const deliveryDetailsRef=useRef<HTMLDetailsElement>(null);
 const deliveryFinishRef=useRef<HTMLButtonElement>(null);
 const counterSearchRef=useRef<HTMLInputElement>(null),counterQtyRef=useRef<HTMLInputElement>(null),counterPriceRef=useRef<HTMLInputElement>(null),counterFormatRef=useRef<HTMLDivElement>(null),counterCustomerRef=useRef<HTMLInputElement>(null),counterCustomerDetailsRef=useRef<HTMLDetailsElement>(null);
 const pausedSalesRef=useRef<Partial<Record<'balcao'|'delivery',SaleDraft>>>({});
 const nextCounterFocus=useRef(false);
 const nextDeliveryFocus=useRef(false);
 // Restore focus after checkout closes and saving/printing completes.
 useEffect(()=>{
  if(!nextCounterFocus.current||busy||!saleOpen||saleChannel!=='balcao'||counterPaymentOpen||counterRemoveOpen||newProduct||newCustomer)return;
  const frame=window.requestAnimationFrame(()=>{
   const input=counterSearchRef.current;
   if(input&&input.isConnected){input.focus({preventScroll:true});nextCounterFocus.current=false}
  });
  return()=>window.cancelAnimationFrame(frame);
 },[busy,saleOpen,saleChannel,counterPaymentOpen,counterRemoveOpen,newProduct,newCustomer]);
 // Restore the initial customer field only after saving and printing have finished.
 useEffect(()=>{
  if(!nextDeliveryFocus.current||busy||!saleOpen||saleChannel!=='delivery'||newProduct||newCustomer)return;
  if(mobileDelivery){nextDeliveryFocus.current=false;return}
  const frame=window.requestAnimationFrame(()=>{
   const input=deliveryCustomerRef.current;
   if(input&&input.isConnected){
    input.focus();
    nextDeliveryFocus.current=false;
   }
  });
  return()=>window.cancelAnimationFrame(frame);
 },[busy,saleOpen,saleChannel,newProduct,newCustomer,mobileDelivery]);
 useEffect(()=>{pausedSalesRef.current={};nextDeliveryFocus.current=false;setSaleOpen(false);setCart([]);setForm({...initialForm});setEditing(null);setHistoryEdit(null)},[user?.id]);
 const admin=staff?.role==='admin';
 const selectedCategory=typeof selectedProductCategory==='number'
  ?cats.find(category=>category.id===selectedProductCategory):undefined;
 const categoryProducts=products.filter(product=>{
  const match=selectedProductCategory==='uncategorized'
   ?product.category_id===null||!cats.some(category=>category.id===product.category_id)
   :product.category_id===selectedProductCategory;
  return match&&(showArchivedProducts||product.active)&&productMatches(product,searchText(query));
 });
 const uncategorizedProducts=products.filter(product=>
  product.active&&(product.category_id===null||!cats.some(category=>category.id===product.category_id)));
 const categoryMargins=useMemo(()=>{
  const known=new Set(cats.map(c=>c.id));
  const totals=new Map<number|'uncategorized',{sum:number;count:number}>();
  for(const p of products){
   if(!p.active)continue;
   const cost=Number(p.purchase_price),sale=Number(p.sale_price);
   if(!Number.isFinite(cost)||!Number.isFinite(sale)||cost<=0||sale<=0)continue;
   const key=p.category_id!==null&&known.has(p.category_id)?p.category_id:'uncategorized';
   const entry=totals.get(key)||{sum:0,count:0};
   entry.sum+=(sale-cost)/sale*100;entry.count++;
   totals.set(key,entry);
  }
  return totals;
 },[products,cats]);
 const categoryMarginBadge=(key:number|'uncategorized')=>{
  const entry=categoryMargins.get(key);
  const margin=entry?entry.sum/entry.count:null;
  const label=margin===null?'—':margin.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+'%';
  const description=entry?'Margem bruta média: '+label+' · '+entry.count+' produtos com custo e venda válidos. Média simples por produto, antes de taxas e despesas.':'Margem média indisponível: cadastre os preços de compra e venda.';
  return <span className={'product-category-margin'+(margin===null?' is-unknown':margin<0?' is-negative':margin===0?' is-zero':'')} title={description} aria-label={description}>{label}</span>;
 };
 const showError=(error:unknown)=>setNotice(readableError(error));
 const updateForm=(key:keyof Form,value:string|boolean)=>setForm(f=>({...f,[key]:value}));
 const loadStaff=useCallback(async(id:string)=>{const{data,error}=await sb.from('staff_profiles').select('user_id,role,active,display_name').eq('user_id',id).maybeSingle();if(error)showError(error.message);setStaff((data||null) as Staff|null)},[]);
 const refresh=useCallback(async()=>{setLoading(true);try{
  const [a,b,c,d,e,f,g,h,i]=await Promise.all([
    sb.from('categories').select('*').order('name'),
    sb.from('products').select('*').order('name'),
    sb.from('customers').select('*').order('name'),
    sb.from('orders').select('*').order('sold_at',{ascending:false}).limit(5000),
    sb.from('app_settings').select('*').eq('id',1).single(),
    sb.from('staff_profiles').select('*').order('created_at'),
    sb.from('credit_sale_balances').select('*').order('sold_at',{ascending:false}).limit(5000),
    sb.from('credit_receipts').select('*').order('received_at',{ascending:false}).limit(5000),
    sb.from('credit_receipt_allocations').select('*').limit(5000)
  ]);
  const err=a.error||b.error||c.error||d.error||e.error||f.error||g.error||h.error||i.error;if(err)throw err;
  setCats((a.data||[]) as Cat[]);setProducts((b.data||[]) as Product[]);setCustomers((c.data||[]) as Customer[]);setOrders((d.data||[]) as Order[]);setStaffMembers((f.data||[]) as Staff[]);
  setCreditBalances((g.data||[]) as CreditBalance[]);setCreditReceipts((h.data||[]) as CreditReceipt[]);setCreditAllocations((i.data||[]) as CreditAllocation[]);
  if(e.data)setSettings(e.data as Settings);
  setDashboardRevision(v=>v+1);
  if((d.data||[]).length>=5000)setNotice('Relatórios limitados aos últimos 5.000 pedidos. Consulte um administrador para exportação completa.');
 }catch(err){showError(err)}finally{setLoading(false)}},[]);
 useEffect(()=>{
  if(!invalidRecoveryLink)return;
  setNotice(invalidRecoveryLink);
  window.history.replaceState(null,'',window.location.pathname);
 },[invalidRecoveryLink]);
 useEffect(()=>{void sb.auth.getUser().then(({data})=>{setUser(data.user);setAuthReady(true)}).catch(err=>{showError(err);setAuthReady(true)});
 const {data:{subscription}}=sb.auth.onAuthStateChange((event,session)=>{
  setUser(session?.user||null);
  if(event==='PASSWORD_RECOVERY'){setAuthMode('recovery');setNotice('Defina uma nova senha para continuar.')}
 });return()=>subscription.unsubscribe()},[]);
 useEffect(()=>{if(user){void loadStaff(user.id)}else setStaff(null)},[user?.id,loadStaff]);
 useEffect(()=>{if(staff?.active)void refresh()},[staff?.active,refresh]);
 useEffect(()=>{if(!staff?.active)return;
 const key=(e:KeyboardEvent)=>{
  // F2 (e F9 legado) alterna diretamente do Balcão para o Delivery,
  // mantendo a venda incompleta de Balcão pausada.
  if((e.key==='F2'||e.key==='F9')&&saleOpen&&saleChannel==='balcao'&&!newProduct&&!newCustomer&&!counterPaymentOpen&&!counterRemoveOpen){
   e.preventDefault();e.stopPropagation();
   switchCounterToDelivery();
   return;
  }
  if(saleOpen&&saleChannel==='balcao'&&counterRemoveOpen){
   if(e.key==='Escape'||e.key==='F5'){
    e.preventDefault();setCounterRemoveOpen(false);
    window.requestAnimationFrame(()=>counterSearchRef.current?.focus());
   }else if(e.key.startsWith('F')||(e.ctrlKey&&e.key==='Enter')){
    e.preventDefault();
   }
   return;
  }
  if(e.key==='F1'&&!newProduct&&!newCustomer){
   e.preventDefault();
   if(busy)return;
   if(saleOpen&&saleChannel==='balcao'){
    setCounterPaymentOpen(false);
    counterSearchRef.current?.focus();
    return;
   }
   navigatePage('balcao');
   return;
  }
  if(e.key==='F2'&&!newProduct&&!newCustomer&&!counterPaymentOpen){
   e.preventDefault();
   if(!saleOpen)openSale('delivery');
   return;
  }
  if(!saleOpen)return;
  if(e.key==='Escape'){e.preventDefault();if(saleChannel==='balcao'&&counterPaymentOpen){setCounterPaymentOpen(false);counterSearchRef.current?.focus()}else closeSale();return}
  if(saleChannel==='balcao'&&counterPaymentOpen)return;
  if(saleChannel==='balcao'){
   if(e.key==='F3'||e.key==='F4'){e.preventDefault();counterSearchRef.current?.focus();return}
   if(e.key==='F5'){e.preventDefault();openCounterRemoval();return}
   if(e.key==='F6'){e.preventDefault();if(!cart.length){setNotice('Adicione um produto antes de informar o pagamento.');return}setCounterPaymentError('');setCounterPaymentOpen(true);window.requestAnimationFrame(()=>document.getElementById('counter-discount')?.focus());return}
   if(e.key==='F7'){e.preventDefault();const last=orders.find(o=>o.channel==='balcao'&&o.status==='active');if(last)print(last);return}
   if(e.key==='End'||e.key==='F8'){e.preventDefault();if(!cart.length){setNotice('Adicione ao menos um produto antes de pagar.');return}setCounterPaymentError('');setCounterPaymentOpen(true);return}
  }else{
   if(e.key==='F4'){
    e.preventDefault();setDeliveryPendingProductId(null);setDeliveryChoosingFormat(false);
    setProductSearch('');searchRef.current?.focus();return;
   }
   if(e.key==='F5'){
    e.preventDefault();
    if(!cart.length){setDeliveryError('Não há produtos para remover.');return}
    setCart(lines=>lines.slice(0,-1));setDeliveryError('Último item removido do resumo.');
    searchRef.current?.focus();return;
   }
   if(e.key==='F6'){
    e.preventDefault();
    if(deliveryDetailsRef.current)deliveryDetailsRef.current.open=true;
    window.requestAnimationFrame(()=>document.getElementById('delivery-street')?.focus());
    return;
   }
   if(e.key==='F8'){e.preventDefault();deliveryPaymentRef.current?.focus();return}
  }
  if(e.ctrlKey&&e.key==='Enter'){e.preventDefault();void saveSale()}
 };
 window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key)
 },[saleOpen,saleChannel,page,form,cart,editing,staff?.active,busy,newProduct,newCustomer,counterPaymentOpen,counterRemoveOpen,orders,
     productSearch,customerSearch,customerChoiceIndex,counterQty,counterUnitPrice,counterChoiceIndex,counterLastProductId,counterPendingProductId,counterSaleFormat,counterChoosingFormat,
     deliveryPendingProductId,deliveryQty,deliverySaleFormat,deliveryChoosingFormat,deliveryChoiceIndex]);
 useEffect(()=>{if(!saleOpen)return;const previous=document.body.style.overflow;document.body.style.overflow='hidden';return()=>{document.body.style.overflow=previous}},[saleOpen]);
 useEffect(()=>{if(!saleOpen||saleChannel!=='balcao')return;setCounterClock(new Date());const timer=window.setInterval(()=>setCounterClock(new Date()),1000);return()=>window.clearInterval(timer)},[saleOpen,saleChannel]);
 useEffect(()=>{
  if(!saleOpen||saleChannel!=='balcao'||!editing)return;
  if(counterCustomerDetailsRef.current)counterCustomerDetailsRef.current.open=Boolean(editing.customer_name||editing.customer_phone||editing.note);
 },[saleOpen,saleChannel,editing?.id]);
 async function login(e:FormEvent){e.preventDefault();setBusy(true);setNotice('');const{error}=await sb.auth.signInWithPassword({email:email.trim(),password});if(error)showError(error.message);setBusy(false)}
 async function requestPasswordReset(e:FormEvent){
  e.preventDefault();
  if(busy)return;
  const address=email.trim();
  if(!address){setNotice('Informe o e-mail cadastrado.');return}
  setBusy(true);setNotice('');
  try{
   const {error}=await sb.auth.resetPasswordForEmail(address,{redirectTo:PASSWORD_RECOVERY_REDIRECT});
   if(error)throw error;
   setNotice('Se este e-mail estiver cadastrado, você receberá um link de recuperação. Abra apenas o mais recente; confira também o spam.');
  }catch(error){showError(error)}finally{setBusy(false)}
 }
 async function saveRecoveredPassword(e:FormEvent){
  e.preventDefault();if(busy)return;
  if(newPassword.length<8){setNotice('Crie uma senha de pelo menos 8 caracteres.');return}
  if(newPassword!==confirmPassword){setNotice('As senhas não são iguais.');return}
  setBusy(true);setNotice('');
  try{
   const {data:{user:recoveryUser},error:sessionError}=await sb.auth.getUser();
   if(sessionError||!recoveryUser)throw Error('O link expirou ou não foi validado. Solicite outro e-mail de recuperação.');
   const {error}=await sb.auth.updateUser({password:newPassword});
   if(error)throw error;
   await sb.auth.signOut();
   setNewPassword('');setConfirmPassword('');setPassword('');setAuthMode('login');
   window.history.replaceState(null,'',window.location.pathname);
   setNotice('Senha alterada com sucesso. Entre com sua nova senha.');
  }catch(error){showError(error)}finally{setBusy(false)}
 }
 async function requestAccess(){if(!email.trim()||password.length<8){setNotice('Informe e-mail e senha com pelo menos 8 caracteres.');return}setBusy(true);const {error}=await sb.auth.signUp({email:email.trim(),password});setNotice(error?error.message:'Solicitação criada. Confirme o e-mail, se solicitado; um administrador precisará autorizar o perfil.');setBusy(false)}
 async function logout(){await sb.auth.signOut();setStaff(null);setUser(null);setPage('dashboard')}
 function resetSale(channel:'balcao'|'delivery'){requestId.current=crypto.randomUUID();setCounterRemoveOpen(false);setSaleChannel(channel);setEditing(null);setForm({...initialForm});setCart([]);setProductSearch('');setCustomerSearch('');setCustomerChoiceIndex(-1);setDeliveryPendingProductId(null);setDeliveryQty('1');setDeliverySaleFormat('unidade');setDeliveryChoosingFormat(false);setDeliveryChoiceIndex(-1);setDeliveryError('');setCounterQty('1');setCounterUnitPrice('');setCounterPaymentError('');setCounterError('');setCounterChoiceIndex(-1);setCounterLastProductId(null);setCounterPendingProductId(null);setCounterSaleFormat('unidade');setCounterChoosingFormat(false);setCounterPaymentOpen(false);setNotice('');setSaleOpen(true)}
 function hasSaleDraft(){
  return Boolean(editing||cart.length||productSearch.trim()||customerSearch.trim()||
   counterPendingProductId||deliveryPendingProductId||
   Object.keys(initialForm).some(key=>form[key as keyof Form]!==initialForm[key as keyof Form]));
 }
 function pauseSale(){
  if(!saleOpen)return;
  nextDeliveryFocus.current=false;
  if(hasSaleDraft()){
   pausedSalesRef.current[saleChannel]={
    requestId:requestId.current,form:{...form},cart:[...cart],editing,
    productSearch,customerSearch,customerChoiceIndex,
    counterQty,counterUnitPrice,counterChoiceIndex,counterLastProductId,
    counterPendingProductId,counterSaleFormat,counterChoosingFormat,
    deliveryPendingProductId,deliveryQty,deliverySaleFormat,deliveryChoosingFormat,deliveryChoiceIndex,
    customerDetailsOpen:Boolean((saleChannel==='balcao'?counterCustomerDetailsRef.current:deliveryDetailsRef.current)?.open)
   };
  }
  setCounterRemoveOpen(false);setCounterPaymentOpen(false);setSaleOpen(false);
 }
 function openSale(channel:'balcao'|'delivery'){
  if(busy)return;
  if(saleOpen&&saleChannel===channel)return;
  if(saleOpen)pauseSale();
  const draft=pausedSalesRef.current[channel];
  setPage(channel);resetSale(channel);
  if(!draft){
   window.requestAnimationFrame(()=>{if(channel==='balcao')counterSearchRef.current?.focus();else deliveryCustomerRef.current?.focus()});
   return;
  }
  delete pausedSalesRef.current[channel];
  requestId.current=draft.requestId;
  setForm(draft.form);setCart(draft.cart);setEditing(draft.editing);
  setProductSearch(draft.productSearch);setCustomerSearch(draft.customerSearch);setCustomerChoiceIndex(draft.customerChoiceIndex);
  setCounterQty(draft.counterQty);setCounterUnitPrice(draft.counterUnitPrice);setCounterChoiceIndex(draft.counterChoiceIndex);
  setCounterLastProductId(draft.counterLastProductId);setCounterPendingProductId(draft.counterPendingProductId);
  setCounterSaleFormat(draft.counterSaleFormat);setCounterChoosingFormat(draft.counterChoosingFormat);
  setDeliveryPendingProductId(draft.deliveryPendingProductId);setDeliveryQty(draft.deliveryQty);
  setDeliverySaleFormat(draft.deliverySaleFormat);setDeliveryChoosingFormat(draft.deliveryChoosingFormat);setDeliveryChoiceIndex(draft.deliveryChoiceIndex);
  setNotice('Venda retomada. Continue de onde parou.');
  window.requestAnimationFrame(()=>{
   if(channel==='balcao'){
    if(counterCustomerDetailsRef.current)counterCustomerDetailsRef.current.open=draft.customerDetailsOpen;
    if(draft.counterChoosingFormat)counterFormatRef.current?.focus();
    else if(draft.counterPendingProductId){
     if(draft.counterUnitPrice)counterPriceRef.current?.focus();else counterQtyRef.current?.focus();
    }else counterSearchRef.current?.focus();
   }else{
    if(deliveryDetailsRef.current)deliveryDetailsRef.current.open=draft.customerDetailsOpen;
    if(draft.deliveryChoosingFormat)deliveryFormatRef.current?.focus();
    else if(draft.deliveryPendingProductId)deliveryQtyRef.current?.focus();
    else if(draft.customerSearch)deliveryCustomerRef.current?.focus();
    else searchRef.current?.focus();
   }
  });
 }
 function navigatePage(id:Page){
  if(busy||(id==='catalogo'&&!admin))return;
  setMobile(false);setNotice('');
  if(id==='balcao'||(id==='delivery'&&(pausedSalesRef.current.delivery||(saleOpen&&saleChannel==='delivery')))){
   openSale(id);return;
  }
  if(saleOpen)pauseSale();
  setPage(id);
  if(id==='produtos'){setSelectedProductCategory(null);closeCategoryEditor();setShowArchivedProducts(false);setQuery('')}
 }
 function switchCounterToDelivery(){
  if(busy||!saleOpen||saleChannel!=='balcao')return;
  openSale('delivery');
 }
 function startFreshCounter(){
  if(busy)return;
  if(hasSaleDraft()&&!window.confirm('Descartar a venda atual e iniciar outra venda de balcão?'))return;
  delete pausedSalesRef.current.balcao;
  resetSale('balcao');
 }
 function closeSale(){
  if(busy)return;
  const hasDraft=hasSaleDraft();
  pauseSale();
  if(hasDraft)setNotice('Venda pausada. Retorne ao PDV para continuar.');
 }
 function discardSale(){
  if(busy||!window.confirm('Descartar definitivamente esta venda em andamento?'))return;
  delete pausedSalesRef.current[saleChannel];
  resetSale(saleChannel);setSaleOpen(false);setNotice('Venda em andamento descartada.');
 }

 async function receiveCredit(e:FormEvent){
  e.preventDefault();if(creditPaymentBusy||!creditSelectedCustomer)return;
  const amount=paymentCents(creditPaymentAmount);
  const balance=creditBalances.filter(v=>v.customer_id===creditSelectedCustomer).reduce((sum,v)=>sum+Math.round(Number(v.balance)*100),0);
  if(amount===null||amount<=0||amount>balance){
   setCreditPaymentError('Informe um valor positivo até o saldo em aberto.');return;
  }
  if(!window.confirm('Confirmar recebimento de '+cash(amount/100)+'? O valor será abatido da conta do cliente.'))return;
  setCreditPaymentBusy(true);setCreditPaymentError('');
  try{
   const {error}=await sb.rpc('receive_credit_payment',{
    p_customer_id:creditSelectedCustomer,p_amount:amount/100,
    p_method:creditPaymentMethod,p_request_id:creditPaymentRequestId.current,
    p_note:creditPaymentNote.trim()||null
   });
   if(error)throw error;
   creditPaymentRequestId.current=crypto.randomUUID();
   setCreditPaymentAmount('');setCreditPaymentNote('');
   setNotice('Recebimento registrado e saldo devedor atualizado.');
   await refresh();
  }catch(err){setCreditPaymentError(err instanceof Error?err.message:String(err))}
  finally{setCreditPaymentBusy(false)}
 }
 async function loadCreditItems(id:string){
  setCreditOrderId(id);setCreditOrderItems([]);setCreditItemsLoading(true);
  try{
   const {data,error}=await sb.from('order_items').select('id,product_name,quantity,unit_price,line_total').eq('order_id',id).order('item_position',{ascending:true,nullsFirst:false}).order('id',{ascending:true});
   if(error)throw error;
   setCreditOrderItems((data||[]) as CreditOrderItem[]);
  }catch(err){showError(err)}
  finally{setCreditItemsLoading(false)}
 }
function openHistoryEdit(o:Order){
 if(busy||saleOpen)return;
 if(o.payment_method==='conta'||creditBalances.some(c=>c.order_id===o.id)){void editSale(o);return}
 setHistoryEditError('');setHistoryEditDay(historyToday(new Date(o.sold_at)));setHistoryEdit(o);
}
async function saveHistoryDate(){
 if(!historyEdit||busy||dateSaveLock.current)return;
 const order=historyEdit,day=historyEditDay;
 if(!day||day>historyToday()){setHistoryEditError('Selecione uma data válida, até hoje.');return}
 if(day===historyToday(new Date(order.sold_at)))return;
 dateSaveLock.current=true;setBusy(true);setHistoryEditError('');
 try{
  const {error}=await sb.rpc('change_order_sale_date',{p_order_id:order.id,p_expected_version:order.version,p_sale_date:day});
  if(error)throw error;
  setHistoryEdit(null);
  setHistoryTodayDate(historyToday());setHistoryCustomDate(day);setHistoryMode(day===historyToday()?'today':'custom');
  setCounterHistoryLimit(30);setDeliveryHistoryLimit(30);
  setDashboardRevision(v=>v+1);
  await refresh();
  setNotice('Data da venda #'+order.order_number+' atualizada para '+day.split('-').reverse().join('/')+'.');
 }catch(err){setHistoryEditError(readableError(err))}finally{dateSaveLock.current=false;setBusy(false)}
}
async function editSale(o:Order){if(busy)return;if(saleOpen){setNotice('Pause a venda atual antes de editar outro pedido.');return}if(pausedSalesRef.current[o.channel]){setNotice('Existe uma venda em andamento neste PDV. Retome e finalize ou descarte antes de editar outra.');return}if(o.payment_method==='conta'||creditBalances.some(x=>x.order_id===o.id)){setNotice('Venda fiada protegida: confira as compras e recebimentos na aba Fiados.');setPage('fiados');setCreditSelectedCustomer(o.customer_id);return}setLoading(true);try{const {data,error}=await sb.from('order_items').select('*').eq('order_id',o.id).order('item_position',{ascending:true,nullsFirst:false}).order('id',{ascending:true});if(error)throw error;
  const lines:Line[]=[];for(const item of data||[]){const p=products.find(v=>v.id===item.product_id);if(p)lines.push({product:p,quantity:Number(item.quantity),unit_price:Number(item.unit_price),sale_format:item.sale_format==='fardo'?'fardo':'unidade',units_per_fardo:Number(item.units_per_fardo||1)})}
  if(lines.length!==(data||[]).length)throw Error('Produto de algum item não está disponível no cadastro.');
  requestId.current=crypto.randomUUID();setSaleChannel(o.channel);setEditing(o);setForm({customer_id:o.customer_id||'',customer_name:o.customer_name||'',customer_phone:o.customer_phone||'',street:o.street||'',neighborhood:o.neighborhood||'',house_number:o.house_number||'',complement:o.complement||'',note:o.note||'',delivery_fee:String(o.delivery_fee),discount:String(o.discount),payment_method:o.payment_method,paid:o.payment_status==='paid',collect_on_delivery:o.collect_on_delivery||false,delivery_collection_amount:o.delivery_collection_amount==null?'':String(o.delivery_collection_amount)});setCart(lines);setProductSearch('');setCustomerSearch('');setDeliveryPendingProductId(null);setDeliveryQty('1');setDeliverySaleFormat('unidade');setDeliveryChoosingFormat(false);setDeliveryChoiceIndex(-1);setDeliveryError('');setCounterQty('1');setCounterUnitPrice('');setCounterPaymentError('');setCounterError('');setCounterChoiceIndex(-1);setCounterLastProductId(lines.length?lines[lines.length-1].product.id:null);setCounterPendingProductId(null);setCounterSaleFormat('unidade');setCounterChoosingFormat(false);setCounterPaymentOpen(false);setSaleOpen(true)
 }catch(err){showError(err)}finally{setLoading(false)}}
 function addProduct(p:Product,format:SaleFormat='unidade',quantity=1,overridePrice?:number){
  const customPrice=admin&&overridePrice!==undefined&&Number.isFinite(overridePrice)&&overridePrice>=0&&overridePrice<=999999?Math.round(overridePrice*100)/100:undefined;
  if(format==='fardo'&&!p.fardo_enabled){setDeliveryError('Este produto não está cadastrado para venda em fardos.');return}
  if(!Number.isSafeInteger(quantity)||quantity<1||quantity>100000){setDeliveryError('Informe uma quantidade inteira entre 1 e 100.000.');return}
  setCart(lines=>{
   const existing=lines.find(x=>x.product.id===p.id&&x.sale_format===format);
   return existing?lines.map(x=>x.product.id===p.id&&x.sale_format===format?{...x,quantity:x.quantity+quantity,...(customPrice!==undefined?{unit_price:customPrice}:{})}:x):
    [...lines,{product:p,quantity,unit_price:customPrice??priceFor(p,format),sale_format:format,units_per_fardo:format==='fardo'?p.units_per_fardo:1}]
  });
  setProductSearch('');setDeliveryPendingProductId(null);setDeliveryQty('1');
  setDeliveryChoosingFormat(false);setDeliveryChoiceIndex(-1);setDeliveryError('');
  window.requestAnimationFrame(()=>searchRef.current?.focus());
 }
 function prepareDeliveryProduct(p:Product,format?:SaleFormat){
  setDeliveryPendingProductId(p.id);setDeliveryQty('1');setDeliveryChoiceIndex(-1);
  setDeliverySaleFormat(format||'unidade');
  setDeliveryChoosingFormat(Boolean(p.fardo_enabled&&!format));
  setDeliveryError('');setNotice('');
  window.requestAnimationFrame(()=>p.fardo_enabled&&!format?deliveryFormatRef.current?.focus():deliveryQtyRef.current?.focus());
 }
 function chooseDeliveryFormat(format:SaleFormat){
  setDeliverySaleFormat(format);setDeliveryChoosingFormat(false);setDeliveryError('');
  window.requestAnimationFrame(()=>deliveryQtyRef.current?.focus());
 }
 function confirmDeliveryQuantity(){
  const product=products.find(p=>p.id===deliveryPendingProductId&&p.active);
  if(!product){setDeliveryError('Selecione um produto para continuar.');searchRef.current?.focus();return}
  const qty=Number(deliveryQty);
  if(!/^\d{1,6}$/.test(deliveryQty.trim())||!Number.isSafeInteger(qty)||qty<1||qty>100000){
   setDeliveryError('Quantidade inválida. Digite um número inteiro de 1 a 100.000.');
   deliveryQtyRef.current?.focus();return;
  }
  addProduct(product,deliverySaleFormat,qty);
 }
 function nextDeliveryPayment(){
  if(!cart.length){setDeliveryError('Adicione pelo menos um produto antes de finalizar.');searchRef.current?.focus();return}
  setDeliveryError('');window.requestAnimationFrame(()=>document.getElementById('delivery-fee')?.focus());
 }
 function changeQty(id:string,qty:number,format:SaleFormat='unidade'){
  setCart(lines=>lines.map(x=>x.product.id===id&&x.sale_format===format?{...x,quantity:qty}:x).filter(x=>x.quantity>0))
 }
 function removeCounterLine(line:Line){
  setCart(lines=>lines.filter(x=>saleKey(x)!==saleKey(line)));
  setCounterRemoveOpen(false);
  setCounterLastProductId(id=>id===line.product.id?null:id);
  setCounterError('');
  window.requestAnimationFrame(()=>counterSearchRef.current?.focus());
 }
 function openCounterRemoval(){
  if(!cart.length){setNotice('Adicione um produto antes de remover um item.');return}
  setCounterRemoveOpen(true);
 }
 function prepareCounterQuantity(p:Product){
  const code=productSearch.trim();
  const scannedFardo=Boolean(p.fardo_enabled&&p.fardo_barcode&&code===p.fardo_barcode);
  const scannedUnit=Boolean(code&&((p.barcode&&code===p.barcode)||(p.sku&&code===p.sku)));
  const choosing=Boolean(p.fardo_enabled&&!scannedFardo&&!scannedUnit);
  setCounterPendingProductId(p.id);
  setCounterLastProductId(p.id);
  setCounterSaleFormat(scannedFardo?'fardo':'unidade');
  setCounterChoosingFormat(choosing);
  setCounterQty('');
  setCounterUnitPrice(formatCounterPrice(priceFor(p,scannedFardo?'fardo':'unidade')));
  setCounterChoiceIndex(-1);
  setCounterError('');
  window.requestAnimationFrame(()=>choosing?counterFormatRef.current?.focus():counterQtyRef.current?.focus());
 }
 function chooseCounterFormat(format:SaleFormat){
  const p=products.find(product=>product.id===counterPendingProductId);
  if(p)setCounterUnitPrice(formatCounterPrice(priceFor(p,format)));
  setCounterSaleFormat(format);setCounterChoosingFormat(false);setCounterError('');
  window.requestAnimationFrame(()=>counterQtyRef.current?.focus());
 }
 function addCounterProduct(p:Product){
  if(counterChoosingFormat){setCounterError('Escolha 1 — Unidade ou 2 — Fardo.');return}
  const qty=counterQty.trim()===''?1:Number(counterQty);
  if(!Number.isSafeInteger(qty)||qty<1||qty>100000){
   setCounterError('Informe uma quantidade inteira entre 1 e 100.000.');
   window.requestAnimationFrame(()=>counterQtyRef.current?.focus());
   return;
  }
  const format:SaleFormat=p.fardo_enabled?counterSaleFormat:'unidade';
  const unitPrice=parseCounterPrice(counterUnitPrice);
  if(unitPrice===null){
   setCounterError('Informe um preço válido em reais, com até duas casas decimais.');
   window.requestAnimationFrame(()=>counterPriceRef.current?.focus());
   return;
  }
  setCart(lines=>{
   const existing=lines.find(x=>x.product.id===p.id&&x.sale_format===format);
   return existing?lines.map(x=>x.product.id===p.id&&x.sale_format===format?
    {...x,quantity:x.quantity+qty,unit_price:unitPrice}:x):
    [...lines,{product:p,quantity:qty,unit_price:unitPrice,sale_format:format,units_per_fardo:format==='fardo'?p.units_per_fardo:1}]
  });
  setCounterLastProductId(p.id);setCounterPendingProductId(null);
  setCounterChoosingFormat(false);
  setProductSearch('');setCounterQty('1');setCounterUnitPrice('');setCounterChoiceIndex(-1);setCounterError('');
  window.requestAnimationFrame(()=>counterSearchRef.current?.focus());
 }
 const subtotal=cart.reduce((s,x)=>s+x.quantity*x.unit_price,0),total=Math.max(0,subtotal+number(form.delivery_fee)-number(form.discount));
 const quickCustomerLock=useRef(false);
 async function createCreditCustomer(rawName:string):Promise<Customer>{
  const name=rawName.trim().replace(/\s+/g,' ');
  if(!name||!/\p{L}/u.test(name))throw Error('Informe o nome do cliente.');
  if(busy||quickCustomerLock.current)throw Error('Aguarde o cadastro em andamento.');
  quickCustomerLock.current=true;setBusy(true);setCounterPaymentError('');
  try{
   const sameName=customers.filter(c=>searchText(c.name||'')===searchText(name));
   if(sameName.length===1&&sameName[0].active)return sameName[0];
   if(sameName.length)throw Error('Já existe cadastro com esse nome. Confira os clientes cadastrados ou inativos.');
   const {data,error}=await sb.from('customers').insert({name,active:true}).select('*').single();
   if(error)throw error;
   const customer=data as Customer;
   setCustomers(prev=>[...prev.filter(c=>c.id!==customer.id),customer]);
   return customer;
  }finally{quickCustomerLock.current=false;setBusy(false)}
 }
 const saveSaleLock=useRef(false);
 async function saveSale(payments?:CounterPayment[],creditCustomerId?:string,newCustomerName?:string,pixAssociation?:PixAssociation){if(busy||quickCustomerLock.current||saveSaleLock.current)return;
  const creditAmount=payments?.filter(p=>p.method==='conta').reduce((sum,p)=>sum+p.amount,0)||0;
  const creditCustomer=creditAmount>0?customers.find(c=>c.id===creditCustomerId&&c.active):undefined;
  const quickName=creditAmount>0&&!creditCustomer?(newCustomerName||'').trim().replace(/\s+/g,' '):'';
  if(creditAmount>0&&((!creditCustomer&&!/\p{L}/u.test(quickName))||saleChannel!=='balcao'||editing)){
   setCounterPaymentError('Fiado exige cliente cadastrado ativo e uma nova venda de balcão.');return;
  }
  if(saleChannel==='balcao'&&!payments){
   if(!cart.length){setNotice('Adicione ao menos um produto.');return}
   setCounterPaymentError('');setCounterPaymentOpen(true);return;
  }
  const effectiveForm=payments?{...form,
    customer_id:quickName?'':creditCustomer?.id||form.customer_id,
    customer_name:quickName||(creditCustomer?(creditCustomer.name||''):form.customer_name),
    customer_phone:quickName?'':creditCustomer?(creditCustomer.phone||''):form.customer_phone,
    ...(quickName?{street:'',neighborhood:'',house_number:'',complement:''}:{}),
    payment_method:creditAmount>0?(payments.length===1?'conta':'misto'):(payments.length>1?'misto':payments[0]?.method||'nao_informado'),
    paid:creditAmount===0}:form;
  if(payments){
   const sum=Math.round(payments.reduce((n,p)=>n+p.amount,0)*100);
   if(!payments.length||sum!==Math.round(total*100)||payments.some(p=>!Number.isFinite(p.amount)||p.amount<=0||
     (p.tendered_amount!==null&&(p.method!=='dinheiro'||p.tendered_amount<p.amount)))||
     (payments.length>1&&new Set(payments.map(p=>p.method)).size<2)){
    setCounterPaymentError('Os pagamentos devem somar exatamente o total e usar modalidades diferentes no modo dividido.');return;
   }
  }
  if(!cart.length){setNotice('Adicione ao menos um produto.');if(payments)setCounterPaymentError('Adicione ao menos um produto.');return}
  if(!cart.every(l=>l.quantity>0&&Number.isFinite(l.quantity))||![number(effectiveForm.delivery_fee),number(effectiveForm.discount),total].every(Number.isFinite)||number(effectiveForm.discount)<0||number(effectiveForm.discount)>subtotal+(saleChannel==='delivery'?number(effectiveForm.delivery_fee):0)){setNotice('Confira quantidades, descontos e valores.');if(payments)setCounterPaymentError('Desconto inválido ou superior ao valor dos produtos.');return}
  if(saleChannel==='delivery'&&effectiveForm.payment_method==='conta'){
   if(!effectiveForm.customer_id&&!effectiveForm.customer_name.trim()&&!effectiveForm.customer_phone.trim()){setNotice('Selecione ou informe o nome do cliente para registrar a venda fiada.');return}
   if(total<=0||total>999999.99){setNotice('Informe um valor válido para a venda fiada.');return}
   effectiveForm.paid=false;effectiveForm.collect_on_delivery=false;effectiveForm.delivery_collection_amount='';
  }
  if(effectiveForm.paid&&effectiveForm.payment_method==='nao_informado'){setNotice('Escolha a forma de pagamento.');if(payments)setCounterPaymentError('Selecione a forma de pagamento.');else setCounterError('Selecione a forma de pagamento antes de confirmar.');return}
  if(effectiveForm.paid&&effectiveForm.collect_on_delivery&&saleChannel==='delivery'){setNotice('Escolha entre pagamento recebido e receber na entrega.');return}
  if(saleChannel==='delivery'&&effectiveForm.collect_on_delivery&&effectiveForm.delivery_collection_amount.trim()&&(!Number.isFinite(number(effectiveForm.delivery_collection_amount))||number(effectiveForm.delivery_collection_amount)<=0||number(effectiveForm.delivery_collection_amount)>999999.99)){setNotice('Informe um valor válido para receber na entrega, ou deixe o campo vazio para cobrar o total.');return}
  saveSaleLock.current=true;setBusy(true);try{
   let customerId=effectiveForm.customer_id||null;
   if(quickName){
    const sameName=customers.filter(c=>searchText(c.name||'')===searchText(quickName));
    if(sameName.length===1&&sameName[0].active){customerId=sameName[0].id;effectiveForm.customer_name=sameName[0].name||quickName;effectiveForm.customer_phone=sameName[0].phone||''}
    else if(sameName.length)throw Error('Já existe cadastro com esse nome. Confira os clientes cadastrados ou inativos.');
    else{
     const {data,error}=await sb.from('customers').insert({name:quickName,active:true}).select('*').single();
     if(error)throw error;
     const customer=data as Customer;customerId=customer.id;
     setCustomers(prev=>[...prev.filter(c=>c.id!==customer.id),customer]);
    }
   }
   if(!customerId&&(effectiveForm.customer_name.trim()||effectiveForm.customer_phone.trim())){
    const{data,error}=await sb.from('customers').insert({name:effectiveForm.customer_name.trim()||null,phone:effectiveForm.customer_phone.trim()||null,street:effectiveForm.street||null,neighborhood:effectiveForm.neighborhood||null,house_number:effectiveForm.house_number||null,complement:effectiveForm.complement||null}).select('id').single();
    if(error)throw error;customerId=data.id;
   }
   const payload={channel:saleChannel,customer_id:customerId,customer_name:effectiveForm.customer_name,customer_phone:effectiveForm.customer_phone,street:effectiveForm.street,neighborhood:effectiveForm.neighborhood,house_number:effectiveForm.house_number,complement:effectiveForm.complement,note:effectiveForm.note,delivery_fee:saleChannel==='balcao'?0:number(effectiveForm.delivery_fee),discount:number(effectiveForm.discount),payment_method:effectiveForm.payment_method,paid:effectiveForm.paid,collect_on_delivery:saleChannel==='delivery'&&effectiveForm.collect_on_delivery,delivery_collection_amount:saleChannel==='delivery'&&effectiveForm.collect_on_delivery&&effectiveForm.delivery_collection_amount.trim()?number(effectiveForm.delivery_collection_amount):null,request_id:editing?undefined:requestId.current,items:cart.map(l=>({product_id:l.product.id,quantity:l.quantity,sale_format:l.sale_format,...((admin||saleChannel==='balcao')?{unit_price:l.unit_price}:{})}))};
   const args={p_data:payload,p_order_id:editing?.id||null,p_expected_version:editing?.version||null};
   const payPayload=payments?.filter(p=>p.method!=='conta').map(p=>({
     method:p.method,amount:p.amount.toFixed(2),
     tendered_amount:p.tendered_amount===null?null:p.tendered_amount.toFixed(2)
   }))||[];
   const {data:savedId,error}=pixAssociation
      ?{data:(await pixApi<{orderId:string}>('confirm',{...pixAssociation,sale:payload})).orderId,error:null}
      :creditAmount>0
     ?await sb.rpc('save_balcao_credit',{p_data:payload,p_payments:payPayload,p_credit_amount:Number(creditAmount.toFixed(2))})
     :payments&&saleChannel==='balcao'
      ?await sb.rpc('save_balcao_checkout',{...args,p_payments:payPayload})
      :await sb.rpc('save_order',args);
   if(error)throw error;
   delete pausedSalesRef.current[saleChannel];
   requestId.current=crypto.randomUUID();
   if(saleChannel==='balcao'){
    // Mantém o operador na tela de frente de caixa e prepara imediatamente a próxima venda.
    // Só reinicia depois que o banco confirma a gravação; erros preservam o carrinho.
    setPage('balcao');
     nextCounterFocus.current=!editing;
     resetSale('balcao');
     if(counterCustomerDetailsRef.current)counterCustomerDetailsRef.current.open=false;
     if(editing){
      setSaleOpen(false);
      setNotice('Alterações da venda #'+editing.order_number+' salvas com sucesso.');
     }else setNotice('Venda concluída. Pronto para a próxima venda.');
   }else{
     setDeliveryHistoryQuery('');setDeliveryHistoryLimit(30);
     if(editing){
      // Editing an existing order returns to its history; do not print a duplicate.
      setSaleOpen(false);setEditing(null);setNotice('Alterações do pedido salvas.');
     }else{
      // A new delivery order starts a fresh sale only after successful persistence.
      // Printing continues to use savedId, never the now-empty cart.
      setPage('delivery');
      nextDeliveryFocus.current=true;
      resetSale('delivery');
      if(deliveryDetailsRef.current)deliveryDetailsRef.current.open=false;
      setNotice(!mobileDelivery&&settings.auto_print?'Pedido finalizado. Preparando impressão local.':'Pedido finalizado. Cupom na fila da central de impressão.');
     }
    }
   // Desktop Delivery prints immediately on the local printer; mobile orders stay in the shared queue.
   if(settings.auto_print&&savedId&&!editing&&(saleChannel==='balcao'||(saleChannel==='delivery'&&!mobileDelivery))){
    const {data:orderForReceipt,error:receiptError}=await sb.from('orders').select('*').eq('id',savedId).single();
    if(receiptError||!orderForReceipt){
     setNotice('Venda salva, mas não foi possível preparar o cupom automático. Use Reimprimir.');
    }else{
     await print(orderForReceipt as Order,true);
    }
   }
   await refresh();
   }catch(err){if(payments){setCounterPaymentError(checkoutErrorMessage(err))}else showError(err)}finally{saveSaleLock.current=false;setBusy(false)}}
 const requestId=useRef(crypto.randomUUID());
 async function excludeOrders(chosen:Order[]){
  if(!admin||excludingOrders||!chosen.length)return;
  if(chosen.length>100){setNotice('Selecione no máximo 100 vendas por operação.');return}
  if(chosen.some(o=>o.status!=='active')){setNotice('Selecione somente vendas ativas.');return}
  // A selecao de vendas e o clique em Excluir constituem a acao do operador.
  // Nao exigir janela extra nem texto de confirmacao.
  setExcludingOrders(true);
  try{
   const {data,error}=await sb.rpc('exclude_test_orders',{
    p_orders:chosen.map(o=>({id:o.id,version:o.version}))
   });
   if(error)throw error;
   const excludedIds=new Set(chosen.map(o=>o.id));
   setSelectedOrderIds(ids=>ids.filter(id=>!excludedIds.has(id)));
   await refresh();
   setNotice((typeof data==='number'?data:chosen.length)+' venda(s) excluída(s) do histórico e dos indicadores. O registro de auditoria foi preservado.');
  }catch(err){
   showError(err);
  }finally{setExcludingOrders(false)}
 }
 function configureDeliveryPrinter(enabled:boolean){
  if(enabled&&mobileDelivery){setDeliveryPrintMessage('Ative a central apenas no computador ligado à impressora.');return}
  setDeliveryPrintConfigured(true);
  try{localStorage.setItem('geladao.delivery-print-terminal',enabled?'1':'0')}catch{}
  printerRuntime.current.enabled=enabled;
  setDeliveryPrintTerminal(enabled);
  setDeliveryPrintMessage('');
 }
 async function completeDeliveryPrint(claim:Extract<DeliveryPrintClaim,{status:'claimed'}>,submitted:boolean){
  const {data,error}=await sb.rpc('finish_delivery_print',{p_order_id:claim.orderId,p_token:claim.token,p_submitted:submitted});
  if(error||data!==true)throw Error('Não foi possível atualizar o estado da impressão. Confira a fila antes de reimprimir.');
 }
 async function print(o:Order,automatic=false){
  if(automatic){while(printLock.current)await new Promise<void>(resolve=>window.setTimeout(resolve,150))}
  else if(printLock.current){setNotice('Uma impressão está em andamento. Tente novamente.');return}
  printLock.current=true;
  let claim:Extract<DeliveryPrintClaim,{status:'claimed'}>|null=null;
  let submitted=false;
  try{
   if(o.channel==='delivery'){
    const {data,error}=await sb.rpc('claim_delivery_print',{p_order_id:o.id});if(error)throw error;
    const job=data as DeliveryPrintClaim|null;
    if(job?.status==='busy'){setNotice('Este pedido está sendo impresso em outro terminal. Confira o cupom antes de reimprimir.');return}
    if(job?.status==='claimed')claim=job;
    else if(automatic){setNotice('Cupom já processado pela central de impressão. Confira o papel; se necessário, use Imprimir no histórico.');return}
   }
   submitted=await printReceipt(o);
   if(claim)await completeDeliveryPrint(claim,submitted);
  }catch(err){setNotice(readableError(err));if(claim&&!submitted)await completeDeliveryPrint(claim,false).catch(()=>{})}
  finally{printLock.current=false}
 }
 async function printReceipt(o:Order,remote=false):Promise<boolean>{
  let submitted=false;
  if(!remote)setNotice('Preparando cupom #'+o.order_number+' para a impressora de 80 mm...');try{
   const [{data,error},{data:paymentParts,error:payError},{data:creditSummary,error:creditError}]=await Promise.all([
    sb.from('order_items').select('*').eq('order_id',o.id).order('item_position',{ascending:true,nullsFirst:false}).order('id',{ascending:true}),
    sb.from('order_payments').select('method,amount,tendered_amount,change_amount').eq('order_id',o.id).order('sequence'),
    sb.from('credit_sale_balances').select('credit_amount,paid_amount,balance').eq('order_id',o.id).maybeSingle()
   ]);
   if(error)throw error;if(payError)throw payError;if(creditError)throw creditError;
   const address=[o.street,o.house_number,o.neighborhood,o.complement].filter(Boolean).join(' · ');
   const rows=(data||[]).map(i=>'<tr><td colspan="2"><b>'+escapeHtml(i.product_name)+'</b> · '+(i.sale_format==='fardo'?'FARDO ('+escapeHtml(i.units_per_fardo)+' un.)':'UNIDADE')+'</td></tr><tr><td>'+escapeHtml(i.quantity)+' × '+cash(Number(i.unit_price))+'</td><td align="right">'+cash(Number(i.line_total))+'</td></tr>').join('');
   const paymentDetails=(paymentParts||[]).map(p=>
    '<div>'+escapeHtml(paymentLabels[p.method]||p.method)+': <b>'+cash(Number(p.amount))+'</b>'+
    (Number(p.change_amount)>0?' · Troco: '+cash(Number(p.change_amount)):'')+'</div>'
   ).join('');
   const creditDetails=creditSummary?'<div>Conta do cliente: <b>'+cash(Number(creditSummary.credit_amount))+'</b></div>'+
    '<div>Saldo fiado: <b>'+cash(Number(creditSummary.balance))+'</b></div>':'';
   const paymentSituation=creditSummary?(Number(creditSummary.balance)<=0?'QUITADO':'A RECEBER'):(o.payment_status==='paid'?'RECEBIDO':o.collect_on_delivery?'RECEBER NA ENTREGA':'A RECEBER');
   const html='<!doctype html><html lang="pt-br"><head><meta charset="utf-8"><title>Cupom '+o.order_number+'</title><style>@page{size:80mm auto;margin:3mm}body{font:12px monospace;color:black;width:72mm;margin:0 auto}h1,h2,p{text-align:center;margin:5px}h1{font-size:20px}hr{border:0;border-top:1px dashed #555;margin:10px 0}table{width:100%;border-collapse:collapse}td{padding:3px 0}strong.total{font-size:19px}small{font-size:10px}button{margin:12px auto;display:block;padding:9px}@media print{button{display:none}}</style></head><body><h1>'+escapeHtml(settings.store_name)+'</h1><p>'+escapeHtml(settings.store_subtitle)+'</p><p>'+escapeHtml(settings.store_phone||'')+'</p><p>'+escapeHtml(settings.store_address||'')+'</p><p><b>CUPOM NÃO FISCAL</b></p><hr><b>PEDIDO #'+o.order_number+' — '+(o.channel==='delivery'?'DELIVERY':'BALCÃO')+'</b><p>'+fmt(o.sold_at)+'</p><hr><div>Cliente: '+escapeHtml(o.customer_name||'Não identificado')+'</div><div>Telefone: '+escapeHtml(o.customer_phone||'-')+'</div>'+ (o.channel==='delivery'&&address?'<div>Endereço: '+escapeHtml(address)+'</div>':'')+'<hr><table>'+rows+'</table><hr><table><tr><td>Subtotal</td><td align="right">'+cash(Number(o.subtotal))+'</td></tr><tr><td>Entrega</td><td align="right">'+cash(Number(o.delivery_fee))+'</td></tr><tr><td>Desconto</td><td align="right">'+cash(Number(o.discount))+'</td></tr><tr><td><strong class="total">TOTAL</strong></td><td align="right"><strong class="total">'+cash(Number(o.total))+'</strong></td></tr></table><hr><div>Pagamento: '+escapeHtml(paymentLabels[o.payment_method]||o.payment_method)+'</div>'+paymentDetails+creditDetails+'<div>Situação: <b>'+paymentSituation+'</b></div>'+(o.channel==='delivery'&&(o.collect_on_delivery||o.delivery_collection_amount!=null)?'<div>Valor informado na entrega: <b>'+cash(o.delivery_collection_amount==null?Number(o.total):Number(o.delivery_collection_amount))+'</b></div>':'')+(o.note?'<div>Observações: '+escapeHtml(o.note)+'</div>':'')+'<hr><p>'+escapeHtml(settings.receipt_footer||'Obrigado!')+'</p><p><small>ESTE DOCUMENTO NÃO É NOTA FISCAL</small></p></body></html>';
   const frame=document.createElement('iframe');
   frame.title='Cupom térmico #'+o.order_number;
   frame.setAttribute('aria-hidden','true');
   frame.style.cssText='position:fixed;left:-9999px;top:0;width:80mm;height:180mm;border:0;opacity:0;pointer-events:none';
   const cleanup=()=>{if(frame.isConnected)frame.remove()};
    await new Promise<void>(resolve=>{
    let finished=false;
    const finish=()=>{if(finished)return;finished=true;window.clearTimeout(loadTimeout);resolve()};
    const loadTimeout=window.setTimeout(()=>{cleanup();if(!remote)setNotice('Não foi possível preparar o cupom. Use Reimprimir.');finish()},10000);
    frame.onload=()=>{
     if(finished)return;
     window.clearTimeout(loadTimeout);
    window.setTimeout(()=>{
     const printWindow=frame.contentWindow;
      if(remote&&(document.visibilityState!=='visible'||!printerRuntime.current.enabled)){cleanup();finish();return}
      const previousFocus=document.activeElement instanceof HTMLElement?document.activeElement:null;
     if(!printWindow){cleanup();if(!remote)setNotice('Não foi possível preparar o cupom. Use Reimprimir.');finish();return}
     try{
      let lifecycleObserved=false;
      const observe=()=>{lifecycleObserved=true};
      if(remote){printWindow.addEventListener('beforeprint',observe,{once:true});}
      printWindow.addEventListener('afterprint',()=>{
        lifecycleObserved=true;
        if(document.activeElement===frame){
          if(remote&&previousFocus?.isConnected)previousFocus.focus({preventScroll:true});
           else if(o.channel==='delivery'&&deliveryCustomerRef.current?.isConnected&&!document.querySelector('.counter-pay-overlay,.counter-remove-overlay'))deliveryCustomerRef.current.focus();
          else if(counterSearchRef.current?.isConnected&&!document.querySelector('.counter-pay-overlay,.counter-remove-overlay,.sale-overlay'))counterSearchRef.current.focus({preventScroll:true});
         }
        window.setTimeout(cleanup,2000);
       },{once:true});
       printWindow.focus();
      printWindow.print();
       submitted=!remote||lifecycleObserved;
       if(remote&&document.activeElement===frame&&previousFocus?.isConnected)previousFocus.focus({preventScroll:true});
       if(!remote)setNotice('Impressão do pedido #'+o.order_number+' solicitada ao navegador. Se não sair papel, confira a impressora e use Reimprimir.');
     }catch(error){
      cleanup();
      if(!remote)setNotice('Impressão bloqueada pelo navegador. Verifique a configuração e use Reimprimir.');
      }finally{finish()}
     },180);
   };
   frame.onerror=()=>{cleanup();if(!remote)setNotice('Não foi possível abrir o cupom. Use Reimprimir.');finish()};
   frame.srcdoc=html;
   document.body.appendChild(frame);
   window.setTimeout(cleanup,120000);
    });
   }catch(err){if(!remote){showError(err);setNotice('Falha ao preparar o cupom. A venda foi preservada; use Reimprimir.')}}
  return submitted;
 }
 remoteReceipt.current=(o:Order)=>printReceipt(o,true);
 // The enabled browser polls independently of the selected page.
 // First use on the dedicated desktop checkout enables the central when auto-print is on.
 useEffect(()=>{
  if(!deliveryPrintConfigured&&!mobileDelivery&&staff?.active&&settings.auto_print&&page==='balcao'&&saleOpen&&saleChannel==='balcao')configureDeliveryPrinter(true);
 },[deliveryPrintConfigured,mobileDelivery,staff?.active,settings.auto_print,page,saleOpen,saleChannel]);
 printerRuntime.current={enabled:deliveryPrintTerminal&&!mobileDelivery,ready:Boolean(user&&staff?.active&&authReady&&authMode==='login'&&dashboardRevision>0),active:!busy&&!counterPaymentOpen&&!counterRemoveOpen&&!newCustomer&&!newProduct&&!saveSaleLock.current};
 useEffect(()=>{
  if(!deliveryPrintTerminal||mobileDelivery||!user||!staff?.active||!authReady||authMode!=='login'||dashboardRevision===0){setDeliveryPrintOnline(false);setDeliveryPrintStatus(null);return}
  let stopped=false;let running=false;let timer:number|undefined;
  const poll=async()=>{
   if(stopped||running)return;
   running=true;
   if(timer!==undefined){window.clearTimeout(timer);timer=undefined}
   try{
    const runtime=printerRuntime.current;
    if(!runtime.enabled||!runtime.ready||!navigator.onLine){setDeliveryPrintOnline(false);return}
    if(document.visibilityState!=='visible'){setDeliveryPrintOnline(false);setDeliveryPrintMessage('Mantenha a aba do GELADÃO visível para imprimir os pedidos.');return}
    const {data:status,error:statusError}=await sb.rpc('delivery_print_status');
    if(statusError)throw statusError;
    if(stopped)return;
    setDeliveryPrintStatus(status as DeliveryPrintStatus);setDeliveryPrintOnline(true);
    if(!status?.pending||!printerRuntime.current.active||printLock.current||saveSaleLock.current||!printerRuntime.current.enabled||document.visibilityState!=='visible')return;
    printLock.current=true;
    let claim:Extract<DeliveryPrintClaim,{status:'claimed'}>|null=null;
    let submitted=false;
    try{
     const {data,error}=await sb.rpc('claim_delivery_print');if(error)throw error;
     if(!data||data.status!=='claimed')return;
     claim=data as Extract<DeliveryPrintClaim,{status:'claimed'}>;
     const {data:order,error:orderError}=await sb.from('orders').select('*').eq('id',claim.orderId).eq('status','active').single();
     if(orderError||!order)throw Error('Pedido não está disponível para impressão.');
     if(!printerRuntime.current.enabled||!printerRuntime.current.ready||document.visibilityState!=='visible')throw Error('Central indisponível durante o preparo. Confira o pedido antes de reimprimir.');
     submitted=await remoteReceipt.current(order as Order);
     await completeDeliveryPrint(claim,submitted);
     if(!stopped)setDeliveryPrintMessage(submitted?'Cupom #'+order.order_number+' enviado ao navegador.':'Envio não confirmado: pedido #'+order.order_number+'. Confira o papel e use Imprimir no histórico se necessário.');
    }catch(err){
     if(claim&&!submitted)await completeDeliveryPrint(claim,false).catch(()=>{});
     if(!stopped)setDeliveryPrintMessage(readableError(err));
    }finally{printLock.current=false}
   }catch(err){if(!stopped){setDeliveryPrintOnline(false);setDeliveryPrintMessage(readableError(err))}}
   finally{running=false;if(!stopped)timer=window.setTimeout(poll,2500)}
  };
  const wake=()=>{if(!running&&!stopped)void poll()};
  wakeDeliveryPrint.current=wake;
  window.addEventListener('online',wake);window.addEventListener('focus',wake);document.addEventListener('visibilitychange',wake);
  void poll();
  return()=>{stopped=true;if(timer!==undefined)window.clearTimeout(timer);window.removeEventListener('online',wake);window.removeEventListener('focus',wake);document.removeEventListener('visibilitychange',wake);if(wakeDeliveryPrint.current===wake)wakeDeliveryPrint.current=()=>{}};
 },[deliveryPrintTerminal,mobileDelivery,user?.id,staff?.active,authReady,authMode,dashboardRevision>0]);

 async function saveProduct(e:FormEvent){e.preventDefault();if(!admin)return;setBusy(true);try{
 const record={name:productForm.name.trim(),category_id:productForm.category_id?Number(productForm.category_id):null,
 barcode:productForm.barcode||null,sku:productForm.sku||null,unit:productForm.unit,
 purchase_price:number(productForm.purchase_price),sale_price:number(productForm.sale_price),
 track_stock:productForm.track_stock,stock_qty:number(productForm.stock_qty),min_stock:number(productForm.min_stock),active:productForm.active,
 fardo_enabled:productForm.fardo_enabled,units_per_fardo:Number(productForm.units_per_fardo),
 fardo_sale_price:number(productForm.fardo_sale_price),fardo_barcode:productForm.fardo_barcode.trim()||null};
 if(![record.purchase_price,record.sale_price,record.stock_qty,record.min_stock,record.fardo_sale_price].every(Number.isFinite))throw Error('Confira os valores numéricos do produto.');
 if(record.fardo_enabled&&(!Number.isSafeInteger(record.units_per_fardo)||record.units_per_fardo<2||record.units_per_fardo>120||record.fardo_sale_price<=0))throw Error('Configure de 2 a 120 unidades por fardo e informe um preço de venda de fardo maior que zero.');
 const {error}=await sb.rpc('save_product',{p_data:record,p_product_id:editProduct?.id||null});if(error)throw error;
 setNewProduct(false);setEditProduct(null);await refresh()
 }catch(err){showError(err)}finally{setBusy(false)}}
 async function setProductAvailability(p:Product,active:boolean){
  if(!admin||changingProductId||busy||p.active===active)return;
  setChangingProductId(p.id);
  try{
   const {error}=await sb.rpc('set_product_active',{p_product_id:p.id,p_active:active});
   if(error)throw error;
   setProducts(items=>items.map(item=>item.id===p.id?{...item,active}:item));
   if(!active){
    setCart(items=>items.filter(item=>item.product.id!==p.id));
    if(counterPendingProductId===p.id)setCounterPendingProductId(null);
   }
   setNotice(active?'Produto restaurado e disponível para venda.':'Produto excluído do cadastro operacional. O histórico de vendas foi preservado.');
   await refresh();
  }catch(err){showError(err)}
  finally{setChangingProductId(null)}
 }
 function openProduct(p?:Product,categoryId?:number|'uncategorized'|null){
  setEditProduct(p||null);
  const initialCategory=p?.category_id??(typeof categoryId==='number'?categoryId:null);
  setProductForm({name:p?.name||'',category_id:initialCategory===null?'':String(initialCategory),barcode:p?.barcode||'',sku:p?.sku||'',unit:p?.unit||'UN',purchase_price:String(p?.purchase_price||0),sale_price:String(p?.sale_price||0),track_stock:p?.track_stock||false,stock_qty:String(p?.stock_qty||0),min_stock:String(p?.min_stock||0),active:p?.active??true,
   fardo_enabled:p?.fardo_enabled||false,units_per_fardo:String(p?.units_per_fardo||12),fardo_sale_price:String(p?.fardo_sale_price||0),fardo_barcode:p?.fardo_barcode||''});
  setNewProduct(true);
 }
 async function saveCustomer(e:FormEvent){e.preventDefault();if(!custForm.name.trim()&&!custForm.phone.trim()){setNotice('Informe nome ou telefone.');return}setBusy(true);try{const record={name:custForm.name||null,phone:custForm.phone||null,street:custForm.street||null,neighborhood:custForm.neighborhood||null,house_number:custForm.house_number||null,complement:custForm.complement||null};const r=editCustomer?await sb.from('customers').update(record).eq('id',editCustomer.id):await sb.from('customers').insert(record);if(r.error)throw r.error;setNewCustomer(false);setEditCustomer(null);await refresh()}catch(err){showError(err)}finally{setBusy(false)}}
 function openCustomer(c?:Customer){setEditCustomer(c||null);setCustForm({name:c?.name||'',phone:c?.phone||'',street:c?.street||'',neighborhood:c?.neighborhood||'',house_number:c?.house_number||'',complement:c?.complement||''});setNewCustomer(true)}
 function openCategoryEditor(category?:Cat){
  if(!admin)return;
  setEditingCategory(category||null);
  setCatName(category?.name||'');
  setCatIcon(category?categorySymbol(category):'📦');
  setShowCategoryForm(true);
 }
 function closeCategoryEditor(){
  setShowCategoryForm(false);
  setEditingCategory(null);
  setCatName('');
  setCatIcon('📦');
 }
 async function saveCategory(){
  const name=catName.trim(),icon=catIcon.trim();
  if(!admin||savingCategory)return;
  if(name.length<2||name.length>80){setNotice('O nome deve ter entre 2 e 80 caracteres.');return}
  if(!icon||Array.from(icon).length>24){setNotice('Escolha uma figurinha com até 24 caracteres.');return}
  if(cats.some(category=>category.id!==editingCategory?.id&&searchText(category.name)===searchText(name))){
   setNotice('Já existe uma categoria com esse nome.');return;
  }
  setSavingCategory(true);
  try{
   if(editingCategory){
    const {error}=await sb.from('categories').update({name,icon})
     .eq('id',editingCategory.id).select('id').single();
    if(error)throw error;
    closeCategoryEditor();
    await refresh();
    setNotice('Categoria "'+name+'" atualizada. Os produtos continuam vinculados a ela.');
   }else{
    const {data,error}=await sb.from('categories').insert({name,icon}).select('id').single();
    if(error)throw error;
    closeCategoryEditor();
    setSelectedProductCategory(Number(data.id));
    setQuery('');
    setShowArchivedProducts(false);
    await refresh();
    setNotice('Categoria "'+name+'" criada. Agora você pode adicionar produtos nela.');
   }
  }catch(err){showError(err)}
  finally{setSavingCategory(false)}
 }
 async function manageStaff(e:FormEvent){e.preventDefault();if(!admin||!memberEmail.trim())return;setBusy(true);try{const{error}=await sb.rpc('manage_staff_by_email',{p_email:memberEmail.trim(),p_role:memberRole,p_active:memberActive});if(error)throw error;setMemberEmail('');setNotice('Permissão de usuário atualizada.');await refresh()}catch(err){showError(err)}finally{setBusy(false)}}
 async function saveSettings(e:FormEvent){
  e.preventDefault();if(!admin)return;
  const pix={pix_key:settings.pix_key.trim(),pix_receiver:settings.pix_receiver.trim(),pix_city:settings.pix_city.trim(),pix_key_type:settings.pix_key_type||'auto'};
  if([pix.pix_key,pix.pix_receiver,pix.pix_city].some(Boolean)){
   try{buildPixPayload(pix,100)}
   catch(err){setNotice(err instanceof Error?err.message:'Confira os dados Pix.');return}
  }
  const r=await sb.from('app_settings').update({...settings,...pix,updated_at:new Date().toISOString()}).eq('id',1);
  if(r.error)showError(r.error);else{setSettings(v=>({...v,...pix}));setNotice('Configurações atualizadas.');}
 }
 const creditByCustomer=customers.map(customer=>{
  const sales=creditBalances.filter(x=>x.customer_id===customer.id);
  const amount=sales.reduce((sum,x)=>sum+Number(x.credit_amount),0);
  const balance=sales.reduce((sum,x)=>sum+Number(x.balance),0);
  const paid=amount-balance;
  return {customer,amount,balance,paid,count:sales.length};
 }).filter(row=>row.count>0).sort((a,b)=>b.balance-a.balance||a.customer.name?.localeCompare(b.customer.name||'')||0);
 const creditTotalDue=creditByCustomer.reduce((sum,row)=>sum+row.balance,0);
 const creditCustomerCount=creditByCustomer.filter(row=>row.balance>0.001).length;
 const creditCustomerRows=creditByCustomer.filter(row=>{
  const term=creditSearch.trim().toLowerCase(),digits=creditSearch.replace(/\D/g,'');
  return !term||(row.customer.name||'').toLowerCase().includes(term)||
    (row.customer.phone||'').toLowerCase().includes(term)||
    (digits.length>=2&&String(row.customer.phone||'').replace(/\D/g,'').includes(digits));
 });
 const chosenCredit=creditByCustomer.find(row=>row.customer.id===creditSelectedCustomer);
 const chosenCreditSales=creditBalances.filter(row=>row.customer_id===creditSelectedCustomer);
 const chosenCreditReceipts=creditReceipts.filter(row=>row.customer_id===creditSelectedCustomer);

 // Historical lookups query the selected date directly, independent of the recent-orders cache.
 const historyVisible=Boolean(user&&staff?.active&&authMode==='login'&&!saleOpen&&(page==='balcao'||page==='delivery'));
 const historyDate=historyMode==='today'?historyTodayDate:historyCustomDate;
 const historyKey=historyVisible?[user?.id,page,historyDate,dashboardRevision].join('|'):'';
 useEffect(()=>{
  const update=()=>setHistoryTodayDate(historyToday());
  update();
  const timer=window.setInterval(update,30000);
  window.addEventListener('focus',update);
  return()=>{window.clearInterval(timer);window.removeEventListener('focus',update)};
 },[]);
 useEffect(()=>{
  // Every return to the history starts at Today, including after a sale.
  setHistoryMode('today');setHistoryCustomDate(historyToday());setHistoryTodayDate(historyToday());
  setDeliveryHistoryLimit(30);setCounterHistoryLimit(30);
 },[page,saleOpen,user?.id]);
 useEffect(()=>{
  if(!historyKey){setHistoryResult({key:'',rows:[],error:''});return}
  const abort=new AbortController();
  let alive=true;
  void (async()=>{
   try{
    const bounds=historyDayBounds(historyDate);
    const rows:Order[]=[];
    for(let offset=0;alive;offset+=500){
     const {data,error}=await sb.from('orders').select('*').eq('status','active').eq('channel',page).gte('sold_at',bounds.start).lt('sold_at',bounds.end).order('sold_at',{ascending:false}).order('id',{ascending:false}).range(offset,offset+499).abortSignal(abort.signal);
     if(error)throw error;
     const batch=(data||[]) as Order[];
     rows.push(...batch);
     if(batch.length<500)break;
    }
    if(alive)setHistoryResult({key:historyKey,rows,error:''});
   }catch(err){if(alive)setHistoryResult({key:historyKey,rows:[],error:readableError(err)})}
  })();
  return()=>{alive=false;abort.abort()};
 },[historyKey,historyDate,page]);
 const historyLoading=historyVisible&&historyResult.key!==historyKey;
 const historyError=historyResult.key===historyKey?historyResult.error:'';
 const datedHistory=historyResult.key===historyKey?historyResult.rows:[];
 const chooseHistoryMode=(mode:'today'|'custom')=>{setHistoryMode(mode);setDeliveryHistoryLimit(30);setCounterHistoryLimit(30)};
 const chooseHistoryDate=(day:string)=>{setHistoryCustomDate(day);setDeliveryHistoryLimit(30);setCounterHistoryLimit(30)};
 const historyFilter=<HistoryDateFilter mode={historyMode} day={historyCustomDate} today={historyTodayDate} onMode={chooseHistoryMode} onDay={chooseHistoryDate}/>;
 const counterHistory=datedHistory.filter(o=>o.channel==='balcao');
 const activeOrders=orders.filter(o=>o.status==='active');
 const deliveryHistory=datedHistory.filter(o=>o.channel==='delivery'&&searchText(String(o.order_number)+' '+(o.customer_name||'')+' '+(o.customer_phone||'')).includes(searchText(deliveryHistoryQuery.trim()))).sort((a,b)=>Date.parse(b.sold_at)-Date.parse(a.sold_at)||b.order_number-a.order_number);
 const visibleHistory=orders.filter(o=>(showExcludedOrders||o.status==='active')&&
  (String(o.order_number)+' '+(o.customer_name||'')+' '+(o.customer_phone||'')).toLowerCase().includes(orderQuery.toLowerCase()));
 const selectedActiveOrders=activeOrders.filter(o=>selectedOrderIds.includes(o.id));
 const historyActive=visibleHistory.filter(o=>o.status==='active');
 const allVisibleSelected=historyActive.length>0&&historyActive.every(o=>selectedOrderIds.includes(o.id));





 const normalizedQuery=searchText(productSearch);
 const matched=normalizedQuery?sortedMatchingProducts(products,normalizedQuery,9):products.filter(p=>p.active).slice(0,9);
 const deliveryPendingProduct=deliveryPendingProductId?products.find(p=>p.id===deliveryPendingProductId&&p.active):undefined;
 const counterQuery=normalizedQuery;
 const counterMatches=counterQuery?sortedMatchingProducts(products,counterQuery,8):[];
 const counterSelected=counterChoiceIndex>=0?counterMatches[counterChoiceIndex]:counterMatches.find(p=>p.barcode===productSearch.trim()||p.fardo_barcode===productSearch.trim()||p.sku===productSearch.trim())||counterMatches[0];
 const counterPendingProduct=counterPendingProductId?products.find(p=>p.id===counterPendingProductId&&p.active):undefined;
 const counterPreview=counterPendingProduct||counterSelected||products.find(p=>p.id===counterLastProductId);
 const counterPreviewQty=Math.max(1,Number(counterQty)||1);
 const counterPreviewPrice=counterPendingProduct?parseCounterPrice(counterUnitPrice)
  :counterPreview?priceFor(counterPreview,counterPreview.fardo_enabled?counterSaleFormat:'unidade'):0;
 const counterLastOrder=activeOrders.find(o=>o.channel==='balcao');
 const customerSearchTerm=customerSearch.trim().toLowerCase();
 const customerSearchDigits=customerSearchTerm.replace(/\D/g,'');
 const customerMatches=customerSearchTerm?customers.filter(c=>{
  const phone=String(c.phone||'').replace(/\D/g,'');
  if(/^\d{2}$/.test(customerSearchTerm))return phone.endsWith(customerSearchTerm);
  return String(c.name||'').toLowerCase().includes(customerSearchTerm)||
   String(c.phone||'').toLowerCase().includes(customerSearchTerm)||
   (customerSearchDigits.length>=3&&phone.includes(customerSearchDigits));
 }).slice(0,12):[];
 const selectSaleCustomer=(c:Customer)=>{
  setForm(prev=>({...newForm(c),delivery_fee:prev.delivery_fee,discount:prev.discount,payment_method:prev.payment_method,paid:prev.paid,note:prev.note}));
  setCustomerSearch('');setCustomerChoiceIndex(-1);setDeliveryError('');
  window.requestAnimationFrame(()=>searchRef.current?.focus());
 };
 const enterDeliveryCustomer=()=>{
  const choice=customerMatches[customerChoiceIndex>=0?customerChoiceIndex:0];
  if(choice){selectSaleCustomer(choice);return}
  const value=customerSearch.trim();
  if(value){
   const digits=value.replace(/\D/g,'');
   if(/^\d{2}$/.test(value)){
    setDeliveryError('Nenhum cliente com esse final de telefone. Informe o nome ou o telefone completo.');
    return;
   }
   if(digits.length>=8&&digits.length<=15&&digits.length===value.replace(/[\s()+-]/g,'').length){
    updateForm('customer_phone',value);
   }else{
    updateForm('customer_name',value);
   }
   setCustomerSearch('');
  }
  setDeliveryError('');
  window.requestAnimationFrame(()=>searchRef.current?.focus());
 };
 const advanceField=(e:ReactKey<HTMLFormElement>)=>{
  if(e.key!=='Enter'||e.ctrlKey)return;
  const target=e.target as HTMLElement;
  if(target.tagName==='TEXTAREA'||target.tagName==='BUTTON'||target.tagName==='SUMMARY')return;
  if(target instanceof HTMLInputElement&&target.type==='checkbox')return;
  if(target.closest('#delivery-order-summary')){e.preventDefault();searchRef.current?.focus();return}
  if(['delivery-customer-search','product-search','delivery-qty'].includes(target.id))return;
  e.preventDefault();
  const visible=[...e.currentTarget.querySelectorAll<HTMLElement>('[data-nav]')]
   .filter(el=>!el.hasAttribute('disabled')&&!el.closest('details:not([open])')&&el.getClientRects().length>0);
  const index=visible.indexOf(target);
  const next=visible[index+(e.shiftKey?-1:1)];
  if(next)next.focus();
  else deliveryFinishRef.current?.focus();
 };
 if(!authReady)return <div className="auth-shell">Carregando GELADÃO...</div>;
 if(authMode==='recovery')return <main className="auth-shell"><form className="card login" onSubmit={saveRecoveredPassword}>
  <div className="login-logo">G</div><h1>Criar nova senha</h1><p>Escolha uma nova senha para sua conta do GELADÃO.</p>
  <label>Nova senha<input type="password" autoComplete="new-password" minLength={8} required value={newPassword} onChange={e=>setNewPassword(e.target.value)}/></label>
  <label>Confirmar nova senha<input type="password" autoComplete="new-password" minLength={8} required value={confirmPassword} onChange={e=>setConfirmPassword(e.target.value)}/></label>
  <button className="primary" disabled={busy}>{busy?'Salvando...':'Salvar nova senha'}</button>
  <button className="outline" type="button" onClick={()=>{void sb.auth.signOut().then(()=>{setAuthMode('login');setNewPassword('');setConfirmPassword('');setNotice('');window.history.replaceState(null,'',window.location.pathname)}).catch(showError)}}>Voltar para o login</button>
  {notice&&<p className="notice" role="status">{notice}</p>}
  <small>Não compartilhe sua senha nem o link recebido por e-mail.</small>
 </form></main>;
 if(!user)return <main className="auth-shell"><form className="card login" onSubmit={authMode==='forgot'?requestPasswordReset:login}>
  <div className="login-logo">G</div><h1>GELADÃO</h1><p>{authMode==='forgot'?'Recuperação de senha':'Distribuidora de Bebidas · Sistema PDV'}</p>
  <label>E-mail<input type="email" autoComplete="username" value={email} onChange={e=>setEmail(e.target.value)} required/></label>
  {authMode==='login'&&<label>Senha<input type="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} required/></label>}
  <button className="primary" disabled={busy}>{busy?'Aguarde...':authMode==='forgot'?'Enviar link de recuperação':'Entrar no sistema'}</button>
  {authMode==='login'?<><button type="button" className="auth-forgot-link" disabled={busy} onClick={()=>{setAuthMode('forgot');setNotice('')}}>Esqueci minha senha</button><button type="button" className="outline" disabled={busy} onClick={()=>void requestAccess()}>Solicitar acesso</button></>:<button type="button" className="outline" disabled={busy} onClick={()=>{setAuthMode('login');setNotice('')}}>Voltar para o login</button>}
  {notice&&<p className="notice" role="status">{notice}</p>}<small>Acesso exclusivo a usuários autorizados. Não há cadastro público.</small>
 </form></main>;
 if(!staff?.active)return <main className="auth-shell"><section className="card login"><div className="login-logo">G</div><h2>Cadastro aguardando autorização</h2><p>Seu login existe, mas seu perfil ainda não foi habilitado como operador ou administrador do GELADÃO.</p><p>Peça ao administrador que vincule seu usuário no painel seguro do Supabase.</p><div className="actions"><button className="primary" onClick={()=>void loadStaff(user.id)}>Verificar autorização</button><button className="outline" onClick={()=>void logout()}>Sair</button></div></section></main>;
 return <div data-theme={appearance} className={'app'+((saleOpen||newProduct||newCustomer)?' mobile-overlay-open':'')}><aside className={'sidebar '+(menu?'wide':'')+(mobile?' mobileopen':'')} onMouseEnter={()=>setMenu(true)} onMouseLeave={()=>setMenu(false)}><div className="brand"><b>G</b>{(menu||mobile)&&<strong>GELADÃO</strong>}</div><nav>{tabs.filter(([id])=>id!=='catalogo'||admin).map(([id,title,icon])=><button key={id} title={title} className={page===id?'selected':''} onClick={()=>navigatePage(id)}><span>{icon}</span>{(menu||mobile)&&<label>{title}</label>}</button>)}</nav><div className="sidebottom"><button title="Sair" onClick={()=>void logout()}><span>⇥</span>{(menu||mobile)&&<label>Sair</label>}</button></div></aside>
 {mobile&&<button type="button" className="mobile-drawer-backdrop" aria-label="Fechar menu" onClick={()=>setMobile(false)}/>}
 <main className="main"><header><div className="headtitle"><button type="button" className="mobiletoggle" aria-label={mobile?'Fechar menu':'Abrir menu'} aria-expanded={mobile} onClick={()=>setMobile(x=>!x)}>☰</button><div><small>GELADÃO / SISTEMA PDV</small><h1>{tabs.find(t=>t[0]===page)?.[1]}</h1></div></div><div className="headright"><button type="button" className="outline appearance-toggle" aria-label={appearance==='light'?'Ativar modo escuro no Dashboard e Produtos vendidos':'Ativar modo claro'} title={appearance==='light'?'Ativar modo escuro nos painéis de análise':'Ativar modo claro'} onClick={()=>setAppearance(v=>v==='light'?'dark':'light')}>
 <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">{appearance==='light'?<><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M2 12h2m16 0h2M4.9 4.9l1.4 1.4m11.4 11.4 1.4 1.4M19.1 4.9l-1.4 1.4M6.3 17.7l-1.4 1.4"/></>:<path d="M20.8 14.2A9 9 0 0 1 9.8 3.2a9 9 0 1 0 11 11Z"/>}</svg><span>{appearance==='light'?'Modo claro':'Modo escuro'}</span></button><PwaInstall/><span className="userchip">{staff.display_name||user.email} · {staff.role}</span><button className="outline" onClick={()=>void refresh()} disabled={loading}>↻ Atualizar</button></div></header>
 {notice&&<div className="notice" role="alert">{notice}<button onClick={()=>setNotice('')}>×</button></div>}
 {page==='dashboard'&&<Dashboard revision={dashboardRevision}/>}
 {page==='produtos-vendidos'&&<ProductSalesReport revision={dashboardRevision}/>}
  {page==='delivery'&&<section className="delivery-history-page">
  <div className="delivery-history-heading">
   <div><h2>Últimos pedidos</h2><p>Histórico de vendas do Delivery</p></div>
   <button type="button" className="primary delivery-history-new" onClick={()=>openSale('delivery')}>{pausedSalesRef.current.delivery?'Retomar venda · F2':'+ Nova venda · F2'}</button>
  </div>
  <section className="card delivery-history-card">
   <div className="delivery-history-tools history-filter-tools">
    {historyFilter}
    <label className="delivery-history-search"><span aria-hidden="true">⌕</span><input type="search" aria-label="Buscar pedidos do Delivery" placeholder="Buscar cliente, telefone ou nº do pedido" value={deliveryHistoryQuery} onChange={e=>{setDeliveryHistoryQuery(e.target.value);setDeliveryHistoryLimit(30)}}/></label>
    <span className="delivery-history-count">{deliveryHistory.length} {deliveryHistory.length===1?'pedido':'pedidos'}</span>
   </div>
   {!historyLoading&&!historyError&&<HistorySalesSummary rows={datedHistory} day={historyDate} today={historyTodayDate} searching={Boolean(deliveryHistoryQuery.trim())}/>}
   {historyLoading?<div className="delivery-history-empty" role="status">Carregando pedidos da data...</div>:historyError?<div className="delivery-history-empty" role="alert">Não foi possível consultar a data: {historyError} <button className="outline" type="button" onClick={()=>void refresh()}>Tentar novamente</button></div>:deliveryHistory.length>0?<div className="delivery-history-list" role="list" aria-label="Pedidos mais recentes">
    <div className="delivery-history-row delivery-history-labels" aria-hidden="true"><span>Pedido / Data</span><span>Cliente</span><span>Pagamento</span><span>Total / Lucro</span><span>Ações</span></div>
    {deliveryHistory.slice(0,deliveryHistoryLimit).map(o=>{
     const credit=creditBalances.find(c=>c.order_id===o.id);
     const paid=credit?Number(credit.balance)<=0:o.payment_status==='paid';
     const collect=!paid&&o.collect_on_delivery;
     return <article className="delivery-history-row" role="listitem" key={o.id}>
      <div className="delivery-history-order"><strong>#{o.order_number}</strong><small>{fmt(o.sold_at)}</small></div>
      <div className="delivery-history-customer"><strong>{o.customer_name||'Cliente não identificado'}</strong>{o.neighborhood&&<small>{o.neighborhood}</small>}</div>
      <div className="delivery-history-payment"><span>{paymentLabels[o.payment_method]||o.payment_method}</span>{collect&&<small>Receber na entrega: {cash(o.delivery_collection_amount==null?Number(o.total):Number(o.delivery_collection_amount))}</small>}{credit?<small>{paid?'Fiado quitado':'Na conta do cliente'}</small>:paid?<small>Recebido</small>:null}</div>
      <div className="history-sale-amounts delivery-history-total"><span className="history-sale-total"><small>Total</small><strong>{cash(Number(o.total))}</strong></span><SaleProfit order={o}/></div>
      <div className="delivery-history-actions"><button type="button" className="outline" onClick={()=>void print(o)} title={'Reimprimir pedido '+o.order_number}>⎙ Imprimir</button><button type="button" className="outline" onClick={()=>openHistoryEdit(o)}>{credit?'Ver fiado':'Editar'}</button>{admin&&<button type="button" className="danger delivery-history-delete" disabled={excludingOrders||busy||Boolean(credit&&Number(credit.paid_amount)>0)} title={credit&&Number(credit.paid_amount)>0?'Venda com recebimento fiado vinculado: exige conciliação':'Apagar pedido '+o.order_number} aria-label={'Apagar pedido '+o.order_number} onClick={()=>void excludeOrders([o])}>Apagar</button>}</div>
     </article>
    })}
   </div>:<div className="delivery-history-empty"><strong>{deliveryHistoryQuery.trim()?'Nenhum pedido encontrado':'Nenhuma venda nesta data'}</strong><p>{deliveryHistoryQuery.trim()?'Tente outro nome ou número.':'Escolha outra data ou inicie uma nova venda.'}</p></div>}
   {deliveryHistory.length>deliveryHistoryLimit&&<div className="delivery-history-more"><button type="button" className="outline" onClick={()=>setDeliveryHistoryLimit(n=>n+30)}>Mostrar mais pedidos</button></div>}
  </section>
 </section>}
 {page==='balcao'&&<><div className="toolbar"><div><h2>Vendas de balcão</h2><p>Venda rápida e reimpressão de comprovantes</p></div><button className="primary" onClick={()=>openSale('balcao')}>{pausedSalesRef.current.balcao?'Retomar venda de balcão':'+ Nova venda de balcão'}</button></div><section className="card counter-history-card"><h3>Últimas vendas</h3><div className="counter-history-tools">{historyFilter}<span className="delivery-history-count">{counterHistory.length} {counterHistory.length===1?'venda':'vendas'}</span></div>{!historyLoading&&!historyError&&<HistorySalesSummary rows={counterHistory} day={historyDate} today={historyTodayDate}/>} {historyLoading?<p role="status">Carregando vendas da data...</p>:historyError?<p role="alert">Não foi possível consultar a data: {historyError} <button className="outline" type="button" onClick={()=>void refresh()}>Tentar novamente</button></p>:counterHistory.slice(0,counterHistoryLimit).map(o=><div className="line-row counter-history-row" key={o.id}><div><b>#{o.order_number}</b><small>{fmt(o.sold_at)}</small></div><div className="history-sale-amounts"><span className="history-sale-total"><small>Total</small><strong>{cash(Number(o.total))}</strong></span><SaleProfit order={o}/></div><div className="actions"><button type="button" onClick={()=>openHistoryEdit(o)}>Editar</button><button type="button" onClick={()=>print(o)}>Imprimir</button>{admin&&<button type="button" className="danger" disabled={excludingOrders||busy||creditBalances.some(c=>c.order_id===o.id&&Number(c.paid_amount)>0)} title={creditBalances.some(c=>c.order_id===o.id&&Number(c.paid_amount)>0)?'Venda com recebimento fiado vinculado: exige conciliação':'Excluir venda '+o.order_number} aria-label={'Excluir venda '+o.order_number} onClick={()=>void excludeOrders([o])}>Excluir</button>}</div></div>)}{!historyLoading&&!historyError&&!counterHistory.length&&<p>Nenhuma venda nesta data.</p>}{counterHistory.length>counterHistoryLimit&&<div className="delivery-history-more"><button type="button" className="outline" onClick={()=>setCounterHistoryLimit(n=>n+30)}>Mostrar mais vendas</button></div>}</section></>}
 
 {page==='fiados'&&<div className="credit-page">
  <div className="credit-heading"><div><h2>Fiados · Contas de clientes</h2><p>Acompanhe compras, saldos devedores e recebimentos registrados.</p></div>
   <button type="button" className="outline" onClick={()=>void refresh()} disabled={loading}>↻ Atualizar saldos</button></div>
  <div className="credit-metrics">
   <article className="card credit-metric"><span>Saldo total em aberto</span><strong>{cash(creditTotalDue)}</strong><small>Valor a receber de compras fiadas</small></article>
   <article className="card credit-metric"><span>Clientes devendo</span><strong>{creditCustomerCount}</strong><small>{creditByCustomer.length} clientes com histórico de conta</small></article>
   <article className="card credit-metric"><span>Total já recebido em fiados</span><strong>{cash(creditReceipts.reduce((sum,x)=>sum+Number(x.amount),0))}</strong><small>Recebimentos registrados posteriormente</small></article>
  </div>
  <div className="credit-layout">
   <aside className="card credit-directory">
    <div className="credit-section-title"><h3>Clientes</h3><span>{creditCustomerRows.length}</span></div>
    <input type="search" placeholder="Buscar por nome ou telefone" aria-label="Buscar cliente com fiado"
     value={creditSearch} onChange={e=>setCreditSearch(e.target.value)}/>
    <div className="credit-customer-list">
     {creditCustomerRows.map(row=><button type="button" key={row.customer.id}
      className={creditSelectedCustomer===row.customer.id?'selected':''}
      onClick={()=>{setCreditSelectedCustomer(row.customer.id);setCreditPaymentAmount('');setCreditPaymentNote('');setCreditPaymentError('');setCreditOrderId(null);setCreditOrderItems([])}}>
      <span><strong>{row.customer.name||'Cliente sem nome'}</strong><small>{row.customer.phone||'Sem telefone'} · {row.count} compra(s)</small></span>
      <b className={row.balance>0?'credit-owing':'credit-clear'}>{cash(row.balance)}</b>
     </button>)}
     {!creditCustomerRows.length&&<div className="credit-empty"><strong>Nenhum cliente encontrado</strong><p>Ao finalizar uma venda em F8 → 5 — Conta, ela aparecerá aqui.</p></div>}
    </div>
   </aside>
   <section className="card credit-details">
    {chosenCredit?<div className="credit-detail-inner">
     <div className="credit-detail-heading"><div><small>CONTA DO CLIENTE</small><h3>{chosenCredit.customer.name||'Cliente sem nome'}</h3>
      <span>{chosenCredit.customer.phone||'Telefone não informado'}</span></div>
      <span className={chosenCredit.balance>0?'credit-status-due':'credit-status-clear'}>{chosenCredit.balance>0?'Em aberto':'Quitado'}</span>
     </div>
     <div className="credit-client-metrics">
      <div><span>Total fiado</span><strong>{cash(chosenCredit.amount)}</strong></div>
      <div><span>Abatido do fiado</span><strong>{cash(chosenCredit.paid)}</strong></div>
      <div><span>Saldo atual</span><strong>{cash(chosenCredit.balance)}</strong></div>
     </div>
     {chosenCredit.balance>0&&<form className="credit-receive" onSubmit={e=>void receiveCredit(e)}>
      <h4>Receber pagamento</h4>
      <div className="credit-receive-fields">
       <label>Valor recebido (R$)
        <input autoComplete="off" inputMode="decimal" placeholder={chosenCredit.balance.toFixed(2).replace('.',',')}
         value={creditPaymentAmount} onChange={e=>{setCreditPaymentAmount(e.target.value);setCreditPaymentError('')}} required disabled={creditPaymentBusy}/></label>
       <label>Forma de recebimento
        <select value={creditPaymentMethod} onChange={e=>setCreditPaymentMethod(e.target.value as 'dinheiro'|'pix'|'cartao')} disabled={creditPaymentBusy}>
         <option value="pix">Pix</option><option value="dinheiro">Dinheiro</option><option value="cartao">Cartão</option>
        </select></label>
       <label>Observação (opcional)
        <input value={creditPaymentNote} onChange={e=>setCreditPaymentNote(e.target.value)} placeholder="Ex.: Acerto parcial" disabled={creditPaymentBusy}/></label>
       <button type="submit" className="primary" disabled={creditPaymentBusy}>{creditPaymentBusy?'Registrando...':'Registrar recebimento'}</button>
      </div>
      <p>Pagamentos parciais abatem as compras mais antigas. O estoque não é alterado.</p>
      {creditPaymentError&&<p role="alert" className="credit-error">{creditPaymentError}</p>}
     </form>}
     <div className="credit-history-section"><h4>Compras fiadas <span>{chosenCreditSales.length}</span></h4>
      <div className="credit-table-scroll"><table><thead><tr><th>Venda</th><th>Data</th><th>Total da compra</th><th>Fiado</th><th>Abatido</th><th>Em aberto</th><th>Detalhes</th></tr></thead>
       <tbody>{chosenCreditSales.map(sale=><tr key={sale.id}>
        <td><b>#{sale.order_number}</b></td><td>{fmt(sale.sold_at)}</td>
        <td>{cash(Number(sale.total))}</td><td>{cash(Number(sale.credit_amount))}</td><td>{cash(Number(sale.paid_amount))}</td>
        <td><b className={Number(sale.balance)>0?'credit-owing':'credit-clear'}>{cash(Number(sale.balance))}</b></td>
        <td><button type="button" className="outline" onClick={()=>void loadCreditItems(sale.order_id)}>
         {creditOrderId===sale.order_id?'Atualizar itens':'Ver itens'}</button></td>
       </tr>)}</tbody></table></div>
      {creditOrderId&&<div className="credit-sale-items">
       <div className="credit-item-header"><h4>Itens da venda #{chosenCreditSales.find(v=>v.order_id===creditOrderId)?.order_number||'—'}</h4>
        <button type="button" className="outline" onClick={()=>{setCreditOrderId(null);setCreditOrderItems([])}}>Fechar ×</button></div>
       {creditItemsLoading?<p>Consultando itens...</p>:<table><thead><tr><th>Produto</th><th>Qtd.</th><th>Unitário</th><th>Total</th></tr></thead>
        <tbody>{creditOrderItems.map(item=><tr key={item.id}>
         <td>{item.product_name}</td><td>{Number(item.quantity)}</td><td>{cash(Number(item.unit_price))}</td><td>{cash(Number(item.line_total))}</td>
        </tr>)}</tbody></table>}
      </div>}
     </div>
     <div className="credit-history-section"><h4>Histórico de recebimentos <span>{chosenCreditReceipts.length}</span></h4>
      {chosenCreditReceipts.length?<div className="credit-table-scroll"><table><thead><tr><th>Data</th><th>Forma</th><th>Valor</th><th>Compras quitadas / abatidas</th></tr></thead>
       <tbody>{chosenCreditReceipts.map(receipt=><tr key={receipt.id}>
        <td>{fmt(receipt.received_at)}</td>
        <td>{paymentLabels[receipt.method]}</td>
        <td><strong className="credit-clear">{cash(Number(receipt.amount))}</strong>{receipt.note&&<small className="credit-note">{receipt.note}</small>}</td>
        <td>{creditAllocations.filter(a=>a.receipt_id===receipt.id).map(a=>{
         const related=chosenCreditSales.find(sale=>sale.id===a.credit_sale_id);
         return <span className="credit-allocation" key={a.credit_sale_id}>#{related?.order_number||'—'} · {cash(Number(a.amount))}</span>
        })}</td>
       </tr>)}</tbody></table></div>:<p className="credit-no-history">Nenhum recebimento ainda registrado nesta conta.</p>}
     </div>
    </div>:<div className="credit-instructions"><span aria-hidden="true">▧</span><h3>Escolha um cliente</h3><p>Selecione uma conta na lista para consultar todas as compras fiadas, pagamentos e saldo restante.</p></div>}
   </section>
  </div>
 </div>}
 {page==='estoque'&&<StockPage products={products} categories={cats} operators={staffMembers} admin={Boolean(admin)} onReload={refresh}/>}
 {page==='produtos'&&<section className="products-category-page">
  {selectedProductCategory===null?<>
   <div className="toolbar product-categories-header">
    <div><h2>Categorias de produtos</h2><p>Selecione uma categoria para visualizar e cadastrar produtos.</p></div>
    {admin&&<button className="outline product-add-category" type="button" aria-expanded={showCategoryForm}
     onClick={()=>openCategoryEditor()}>+ Nova categoria</button>}
   </div>
   {admin&&showCategoryForm&&<form className="product-category-create card"
    onSubmit={e=>{e.preventDefault();void saveCategory()}}>
    <div className="product-category-editor-heading">
     <h3>{editingCategory?'Editar categoria':'Nova categoria'}</h3>
     <p>Personalize o nome e a figurinha que aparecem no catálogo.</p>
    </div>
    <div className="product-category-editor-fields">
     <label htmlFor="product-category-name">Nome da categoria
      <input id="product-category-name" autoFocus required minLength={2} maxLength={80}
       placeholder="Ex.: Cervejas, Refrigerantes, Gelo" value={catName} disabled={savingCategory}
       onChange={e=>setCatName(e.target.value)}/>
     </label>
     <div className="product-category-icon-editor">
      <span className="product-category-editor-label">Figurinha da categoria</span>
      <div className="product-category-icon-preview">
       <span className="product-category-icon" aria-hidden="true">{catIcon||'📦'}</span>
       <span>Escolha abaixo ou cole seu próprio emoji.</span>
      </div>
      <div className="product-category-icon-options" role="group" aria-label="Figurinhas disponíveis">
       {CATEGORY_ICON_OPTIONS.map(icon=><button key={icon} type="button"
        aria-label={'Escolher figurinha '+icon} aria-pressed={catIcon===icon}
        className={catIcon===icon?'selected':''} disabled={savingCategory}
        onClick={()=>setCatIcon(icon)}>{icon}</button>)}
      </div>
      <label htmlFor="product-category-icon-custom">Outro emoji (opcional)
       <input id="product-category-icon-custom" autoComplete="off" maxLength={24}
        placeholder="Cole sua figurinha aqui" value={catIcon} disabled={savingCategory}
        onChange={e=>setCatIcon(e.target.value)}/>
      </label>
     </div>
    </div>
    <div className="actions product-category-editor-actions">
     <button className="primary" type="submit" disabled={savingCategory||catName.trim().length<2||!catIcon.trim()}>
      {savingCategory?'Salvando...':editingCategory?'Salvar alterações':'Criar categoria'}
     </button>
     <button className="outline" type="button" disabled={savingCategory} onClick={closeCategoryEditor}>Cancelar</button>
    </div>
   </form>}
   <div className="product-category-grid">
    {cats.map(category=><div key={category.id} className={'product-category-tile'+(admin?' has-edit':'')}>
     <button type="button" className="product-category-card"
      onClick={()=>{setSelectedProductCategory(category.id);setQuery('');setShowArchivedProducts(false)}}>
      <span className="product-category-icon" aria-hidden="true">{categorySymbol(category)}</span>
      <span className="product-category-info">
       <span className="product-category-name-line"><strong>{category.name}</strong>{categoryMarginBadge(category.id)}</span>
       <small>{products.filter(product=>product.category_id===category.id&&product.active).length} produtos{!category.active?' · Categoria inativa':''}</small>
      </span>
      <span className="product-category-chevron" aria-hidden="true">›</span>
     </button>
     {admin&&<button type="button" className="product-category-edit-button"
      aria-label={'Editar nome e figurinha da categoria '+category.name}
      onClick={()=>openCategoryEditor(category)}>✎ Editar nome e figurinha</button>}
    </div>)}
    <button type="button" className="product-category-card" onClick={()=>{
     setSelectedProductCategory('uncategorized');setQuery('');setShowArchivedProducts(false);
    }}>
     <span className="product-category-icon" aria-hidden="true">📦</span>
     <span className="product-category-info"><span className="product-category-name-line"><strong>Sem categoria</strong>{categoryMarginBadge('uncategorized')}</span>
      <small>{uncategorizedProducts.length} produtos</small>
     </span>
     <span className="product-category-chevron" aria-hidden="true">›</span>
    </button>
   </div>
  </>:<>
   <button className="product-categories-back" type="button" onClick={()=>{
    setSelectedProductCategory(null);setQuery('');setShowArchivedProducts(false);
   }}>‹ Todas as categorias</button>
   <div className="toolbar product-category-detail-header">
    <div className="product-category-heading">
     <span className="product-category-heading-icon" aria-hidden="true">
      {selectedCategory?categorySymbol(selectedCategory):'📦'}
     </span>
     <div><h2>{selectedCategory?.name||'Sem categoria'}</h2>
      <p>{categoryProducts.length} produtos na lista</p>
     </div>
    </div>
    {admin&&<div className="product-category-detail-actions">
     {selectedCategory&&<button className="outline" type="button"
      onClick={()=>{setSelectedProductCategory(null);openCategoryEditor(selectedCategory)}}>
      ✎ Editar categoria
     </button>}
     {(!selectedCategory||selectedCategory.active)&&<button className="primary" type="button"
      onClick={()=>openProduct(undefined,selectedProductCategory)}>
      + Adicionar produto
     </button>}
    </div>}
   </div>
   <div className="product-search-tools">
    <input className="fullsearch" type="search" placeholder="Buscar produto nesta categoria, código de barras ou SKU"
     value={query} onChange={e=>setQuery(e.target.value)}/>
    {admin&&<label className="product-archived-toggle">
     <input type="checkbox" checked={showArchivedProducts}
      onChange={e=>setShowArchivedProducts(e.target.checked)}/> Mostrar excluídos
    </label>}
   </div>
   {categoryProducts.length?<section className="card mobile-card-table mobile-products-table product-category-list">
    <div className="tablewrap"><table>
     <thead><tr><th>Produto</th><th>Custo</th><th>Venda</th><th>Estoque</th><th>Ações</th></tr></thead>
     <tbody>{categoryProducts.map(product=><tr key={product.id} className={!product.active?'product-archived-row':''}>
      <td><b>{product.name}</b><small>{product.unit} · {product.active?'Ativo':'Excluído'}</small></td>
      <td>{cash(Number(product.purchase_price))}</td>
      <td><strong>{cash(Number(product.sale_price))}</strong>
       {product.fardo_enabled&&<small>Fardo: {cash(Number(product.fardo_sale_price))}</small>}
      </td>
      <td>{product.track_stock?String(product.stock_qty):'Não controlado'}</td>
      <td>{admin&&<div className="actions">
       <button className="outline" type="button" onClick={()=>openProduct(product)} disabled={Boolean(changingProductId)}>Editar</button>
       <button className={product.active?'danger':'outline'} type="button" disabled={Boolean(changingProductId)||busy}
        onClick={()=>void setProductAvailability(product,!product.active)}>
        {changingProductId===product.id?'Salvando...':product.active?'Excluir':'Restaurar'}
       </button>
      </div>}</td>
     </tr>)}</tbody>
    </table></div>
   </section>:<div className="card product-category-empty">
    <span aria-hidden="true">📦</span>
    <strong>{query?'Nenhum produto encontrado':'Nenhum produto nesta categoria'}</strong>
    <p>{query?'Tente outro nome ou código de barras.':'Adicione o primeiro produto ou retorne às categorias.'}</p>
    {!query&&admin&&(!selectedCategory||selectedCategory.active)&&<button className="primary" type="button"
     onClick={()=>openProduct(undefined,selectedProductCategory)}>+ Adicionar produto</button>}
   </div>}
  </>}
 </section>}
 {page==='clientes'&&<><div className="toolbar"><h2>Clientes</h2><button className="primary" onClick={()=>openCustomer()}>+ Novo cliente</button></div><input className="fullsearch" placeholder="Buscar por nome ou telefone" value={customerQuery} onChange={e=>setCustomerQuery(e.target.value)}/><section className="card mobile-card-table mobile-customers-table"><div className="tablewrap"><table><thead><tr><th>Nome</th><th>Telefone</th><th>Endereço</th><th>Pedidos</th><th></th></tr></thead><tbody>{customers.filter(c=>(c.name+' '+c.phone).toLowerCase().includes(customerQuery.toLowerCase())).map(c=><tr key={c.id}><td>{c.name||'—'}</td><td>{c.phone||'—'}</td><td>{[c.street,c.house_number,c.neighborhood].filter(Boolean).join(', ')||'—'}</td><td>{orders.filter(o=>o.customer_id===c.id&&o.status==='active').length}</td><td><button className="outline" onClick={()=>openCustomer(c)}>Editar</button></td></tr>)}</tbody></table></div></section></>}
 {page==='relatorios'&&<><div className="toolbar"><h2>Histórico de vendas</h2>
  <div className="actions"><input placeholder="Número, nome ou telefone" value={orderQuery} onChange={e=>setOrderQuery(e.target.value)}/>
   {admin&&<label className="history-excluded-toggle"><input type="checkbox" checked={showExcludedOrders}
    onChange={e=>setShowExcludedOrders(e.target.checked)}/> Ver canceladas</label>}
   <button className="outline" onClick={()=>{
    const rows=[['Pedido','Data','Canal','Total','Pagamento'],...activeOrders.map(o=>[String(o.order_number),fmt(o.sold_at),o.channel,String(o.total),o.payment_status])];
    const csv=rows.map(r=>r.map(v=>'"'+v.replace(/"/g,'""')+'"').join(';')).join('\n');
    const a=document.createElement('a');a.href=URL.createObjectURL(new Blob(['\uFEFF'+csv],{type:'text/csv'}));
    a.download='geladao-vendas.csv';a.click();URL.revokeObjectURL(a.href);
   }}>Exportar CSV</button>
  </div></div>
  {admin&&<div className="history-batch-toolbar">
   <span>Selecione vendas finalizadas para excluir. A exclusão devolve estoque e retira dos relatórios.</span>
   <button className="danger" type="button" disabled={!selectedActiveOrders.length||excludingOrders}
    onClick={()=>void excludeOrders(selectedActiveOrders)}>
    {excludingOrders?'Excluindo...':'Excluir selecionadas ('+selectedActiveOrders.length+')'}
   </button>
  </div>}
  {admin&&<label className="mobile-history-select-all"><input type="checkbox" checked={allVisibleSelected}
   onChange={e=>{const ids=new Set(historyActive.map(o=>o.id));
    setSelectedOrderIds(prev=>e.target.checked?[...new Set([...prev,...ids])]:prev.filter(id=>!ids.has(id)));
   }}/> Selecionar todas as vendas visíveis</label>}
  <section className="card mobile-history-table"><div className="tablewrap"><table>
   <thead><tr>
    {admin&&<th><input type="checkbox" aria-label="Selecionar todas as vendas ativas nesta lista"
     checked={allVisibleSelected}
     onChange={e=>{const ids=new Set(historyActive.map(o=>o.id));
      setSelectedOrderIds(prev=>e.target.checked?[...new Set([...prev,...ids])]:prev.filter(id=>!ids.has(id)));
     }}/></th>}
    <th>Pedido</th><th>Data</th><th>Canal</th><th>Total</th><th>Pagamento</th><th>Ações</th>
   </tr></thead>
   <tbody>{visibleHistory.map(o=><tr key={o.id} className={o.status==='cancelled'?'history-excluded-row':''}>
    {admin&&<td data-label="Selecionar">{o.status==='active'&&<input type="checkbox"
     aria-label={'Selecionar venda '+o.order_number} checked={selectedOrderIds.includes(o.id)}
     onChange={e=>setSelectedOrderIds(prev=>e.target.checked?[...new Set([...prev,o.id])]:prev.filter(id=>id!==o.id))}/>}</td>}
    <td data-label="Pedido">#{o.order_number}{o.status==='cancelled'?' · Cancelada':''}</td>
    <td data-label="Data">{fmt(o.sold_at)}</td><td data-label="Canal">{o.channel}</td><td data-label="Total">{cash(Number(o.total))}</td>
    <td data-label="Pagamento">{creditBalances.some(c=>c.order_id===o.id)?
     (Number(creditBalances.find(c=>c.order_id===o.id)?.balance||0)===0?'Conta quitada':'Fiado: '+cash(Number(creditBalances.find(c=>c.order_id===o.id)?.balance||0)))
     :(o.payment_status==='paid'?'Recebido':'Pendente')}</td>
    <td data-label="Ações"><div className="actions">
     <button className="outline" onClick={()=>print(o)}>Imprimir</button>
     {o.status==='active'&&<>
      <button className="outline" onClick={()=>void editSale(o)}>Editar</button>
      {admin&&<button className="danger" type="button" disabled={excludingOrders}
       onClick={()=>void excludeOrders([o])}>Excluir</button>}
     </>}
    </div></td>
   </tr>)}</tbody></table>
   {!visibleHistory.length&&<p className="history-empty">Nenhuma venda encontrada nesta lista.</p>}
  </div></section></>}
 {page==='catalogo'&&admin&&<CatalogAdmin products={products} categories={cats}/>}
 {page==='config'&&<section className="card settings"><h2>Configurações da distribuidora</h2><form onSubmit={saveSettings}><label>Nome<input disabled={!admin} value={settings.store_name} onChange={e=>setSettings(s=>({...s,store_name:e.target.value}))}/></label><label>Subtítulo<input disabled={!admin} value={settings.store_subtitle} onChange={e=>setSettings(s=>({...s,store_subtitle:e.target.value}))}/></label><label>Telefone<input disabled={!admin} value={settings.store_phone||''} onChange={e=>setSettings(s=>({...s,store_phone:e.target.value}))}/></label><label>Endereço no cupom<input disabled={!admin} value={settings.store_address||''} onChange={e=>setSettings(s=>({...s,store_address:e.target.value}))}/></label><label>Rodapé do cupom<input disabled={!admin} value={settings.receipt_footer||''} onChange={e=>setSettings(s=>({...s,receipt_footer:e.target.value}))}/></label><fieldset className="settings-pix">
  <legend>Pix no caixa · QR Code</legend>
  <p>Cadastre a chave Pix que recebe o dinheiro. Ao selecionar Pix no Balcão, o QR Code será calculado com o valor exato da venda. Não há confirmação automática do banco.</p>
  <label>Tipo da chave Pix
   <select disabled={!admin} value={settings.pix_key_type||'auto'}
    onChange={e=>setSettings(v=>({...v,pix_key_type:e.target.value as Settings['pix_key_type']}))}>
    <option value="auto">Identificar automaticamente</option>
    <option value="phone">Celular (DDD + número)</option>
    <option value="cpf">CPF</option>
    <option value="cnpj">CNPJ</option>
    <option value="email">E-mail</option>
    <option value="random">Chave aleatória</option>
   </select>
  </label>
  <label>Chave Pix do estabelecimento<input disabled={!admin} value={settings.pix_key||''} maxLength={77}
   placeholder={settings.pix_key_type==='phone'?'Ex.: 85912345678 (sem precisar digitar +55)':'CPF, CNPJ, celular, e-mail ou chave aleatória'}
   onChange={e=>setSettings(v=>({...v,pix_key:e.target.value}))}/></label>
  <small>Para chave de celular brasileira, use DDD + número de 9 dígitos. O GELADÃO adiciona o +55 no QR Code automaticamente. Se usar CPF com 11 dígitos, escolha CPF no campo acima.</small>
  <div className="settings-pix-grid">
   <label>Nome do recebedor<input disabled={!admin} maxLength={25} value={settings.pix_receiver||''}
    placeholder="Como aparece na conta Pix" onChange={e=>setSettings(v=>({...v,pix_receiver:e.target.value}))}/></label>
   <label>Cidade do recebedor<input disabled={!admin} maxLength={15} value={settings.pix_city||''}
    placeholder="Cidade da conta" onChange={e=>setSettings(v=>({...v,pix_city:e.target.value}))}/></label>
  </div>
  <small>Verifique se a chave pertence à conta correta antes de usar o QR Code em vendas reais.</small>
 </fieldset><label className="settings-print-option"><input type="checkbox" checked={Boolean(settings.auto_print)}
 disabled={!admin} onChange={e=>setSettings(v=>({...v,auto_print:e.target.checked}))}/>
 Solicitar impressão automática do cupom de Balcão e Delivery neste computador após salvar uma venda</label>
  <fieldset className="settings-delivery-printer"><legend>Impressão remota do Delivery</legend><label className="settings-print-option"><input type="checkbox" checked={deliveryPrintTerminal&&!mobileDelivery} disabled={mobileDelivery} onChange={e=>configureDeliveryPrinter(e.target.checked)}/> Usar este navegador como central de impressão do Delivery</label><p>Ative somente no computador ligado à impressora térmica. A opção é salva neste navegador, sem afetar o celular. Mantenha o sistema aberto e conectado à internet.</p>{deliveryPrintTerminal&&<p role="status"><b>{deliveryPrintOnline?'Central conectada':'Central aguardando conexão'}</b>{deliveryPrintStatus?' · '+deliveryPrintStatus.pending+' na fila · '+deliveryPrintStatus.review+' para conferir':''}</p>}{deliveryPrintMessage&&<small role="status">{deliveryPrintMessage}</small>}</fieldset>
 <p>A impressão utiliza cupom de 80 mm e não abre outra aba. No Chrome convencional ainda pode aparecer a prévia: impressão sem diálogo exige configuração local de modo quiosque ou política gerenciada, além da impressora térmica definida como padrão. O navegador não confirma se o papel saiu; se houver problema, use Reimprimir.</p>{admin&&<button className="primary">Salvar configurações</button>}</form>{admin&&<div className="staff-panel"><h3>Usuários e permissões</h3><p>O usuário deve solicitar acesso primeiro. Apenas administradores podem liberar ou bloquear a conta.</p><form className="staff-form" onSubmit={manageStaff}><label>E-mail cadastrado<input type="email" required value={memberEmail} onChange={e=>setMemberEmail(e.target.value)} placeholder="usuario@exemplo.com"/></label><label>Perfil<select value={memberRole} onChange={e=>setMemberRole(e.target.value)}><option value="operador">Operador</option><option value="admin">Administrador</option></select></label><label>Status<select value={memberActive?'ativo':'inativo'} onChange={e=>setMemberActive(e.target.value==='ativo')}><option value="ativo">Ativo</option><option value="inativo">Bloqueado</option></select></label><button className="primary" disabled={busy}>Salvar permissão</button></form><div className="staff-list">{staffMembers.map(m=><div className="line-row" key={m.user_id}><strong>{m.display_name||m.user_id.slice(0,8)}</strong><span>{m.role==='admin'?'Administrador':'Operador'} · {m.active?'Ativo':'Bloqueado'}</span></div>)}</div></div>}</section>}
 <footer className="main-footer">GELADÃO · Uma unidade · {loading?'Atualizando dados...':'Dados protegidos por autenticação e RLS'}</footer></main>
 <nav className="mobile-bottom-nav" aria-label="Navegação principal no celular">
  {([['dashboard','Início','▦'],['balcao','Balcão','▤'],['delivery','Delivery','▥'],['fiados','Fiados','▧']] as [Page,string,string][]).map(([id,label,symbol])=>
   <button type="button" key={id} className={page===id?'current':''} aria-current={page===id?'page':undefined}
    onClick={()=>navigatePage(id)}>
    <span aria-hidden="true">{symbol}</span><small>{label}</small>
   </button>)}
  <button type="button" className={mobile||!(['dashboard','balcao','delivery','fiados'] as Page[]).includes(page)?'current':''}
   aria-expanded={mobile} aria-label="Mais módulos" onClick={()=>setMobile(v=>!v)}>
   <span aria-hidden="true">☰</span><small>Mais</small>
  </button>
 </nav>

 {historyEdit&&<SaleDateEditor order={historyEdit} day={historyEditDay} setDay={setHistoryEditDay} busy={busy} error={historyEditError} onClose={()=>setHistoryEdit(null)} onSave={()=>void saveHistoryDate()} onEdit={()=>{const order=historyEdit;setHistoryEdit(null);void editSale(order)}}/>}
 {saleOpen&&saleChannel==='balcao'&&<div className="counter-overlay">
  <section className="counter-workspace" role="dialog" aria-modal="true" aria-label={editing?'Editar venda de balcão':'Nova venda de balcão'}>
   <form className="counter-sale-form" onSubmit={e=>{e.preventDefault();void saveSale()}}
    onKeyDown={e=>{if(e.key==='Enter'&&!e.ctrlKey){const el=e.target as HTMLElement;if(el.tagName==='INPUT'&&el.id!=='counter-search'&&el.id!=='counter-qty')e.preventDefault()}}}>
    
    <div className="counter-windowbar">
     <span aria-hidden="true">▣</span><b>GELADÃO</b><span>– PDV (Frente de Caixa)</span>
     <button type="button" onClick={closeSale} title="Pausar venda (Esc)" aria-label="Pausar venda e voltar ao sistema">×</button>
    </div>
    <header className="counter-topbar">
     <div className="counter-brand"><strong>GELADÃO</strong><i aria-hidden="true"/></div>
     <div className="counter-attendant"><span aria-hidden="true">♙</span> Atendente: <b>{staff.display_name||user.email||'Operador'}</b></div>
     <div className="counter-top-meta">{!mobileDelivery&&<button type="button" className={'counter-print-indicator counter-print-toggle '+(deliveryPrintTerminal&&deliveryPrintOnline?'online':'')} title={deliveryPrintMessage||'Central de impressão do Delivery — clique para ativar ou atualizar'} onClick={()=>{if(!deliveryPrintTerminal)configureDeliveryPrinter(true);else wakeDeliveryPrint.current()}}>{deliveryPrintTerminal?(deliveryPrintOnline?'● Delivery: impressão ativa':'● Delivery: aguardando conexão'):'○ Ativar impressão Delivery'}{deliveryPrintStatus?.pending?' · '+deliveryPrintStatus.pending+' pendente(s)':''}{deliveryPrintStatus?.review?' · '+deliveryPrintStatus.review+' conferir':''}</button>}<span>▦ {counterClock.toLocaleDateString('pt-BR')}</span><span>◷ {counterClock.toLocaleTimeString('pt-BR')}</span></div>
    </header>
    <div className="counter-product-banner">
     <span aria-hidden="true" className="counter-product-tag">◇</span>
     <h2>{counterPreview?.name||(editing?'EDITANDO VENDA #'+editing.order_number:'PRONTO PARA NOVA VENDA')}</h2>
    </div>
    <div className="counter-main">
     <section className="counter-terminal">
      <button className="counter-mobile-delivery" type="button" onClick={switchCounterToDelivery}>▥ Abrir PDV Delivery <span>F2</span></button>
      <label className="counter-search-label" htmlFor="counter-search">Buscar produto</label>
      <div className="counter-search-wrap">
       
       <input id="counter-search" autoFocus ref={counterSearchRef} autoComplete="off" placeholder="Código ou nome do produto"
        value={productSearch}
        onChange={e=>{setProductSearch(e.target.value);setCounterPendingProductId(null);setCounterUnitPrice('');setCounterChoiceIndex(-1);setCounterError('')}}
        onKeyDown={e=>{
         if(e.key==='ArrowDown'&&counterMatches.length){e.preventDefault();setCounterChoiceIndex(i=>Math.min(i+1,counterMatches.length-1));return}
         if(e.key==='ArrowUp'&&counterMatches.length){e.preventDefault();setCounterChoiceIndex(i=>Math.max(0,i-1));return}
         if(e.key==='Enter'){
           e.preventDefault();e.stopPropagation();
           if(busy||e.repeat)return;
           if(!productSearch.trim()){
           if(!cart.length){setCounterError('Adicione pelo menos um produto antes de ir ao pagamento.');return}
           setCounterError('');setCounterPaymentError('');setCounterPaymentOpen(true);return;
          }
          if(counterSelected)prepareCounterQuantity(counterSelected);
          else setCounterError('Produto não encontrado. Confira o código ou a descrição.');
         }
        }}/>
       <span aria-hidden="true" className="counter-barcode-icon">▥</span>
      </div>
      {cart.length>0&&!productSearch.trim()&&!counterPendingProduct&&<p className="counter-search-payment-hint">Busca vazia? Pressione <kbd>Enter</kbd> para abrir o pagamento.</p>}
      {counterPendingProduct&&<p className="counter-qty-prompt" role="status">Produto: <b>{counterPendingProduct.name}</b>. {counterChoosingFormat?'Escolha a apresentação 1 ou 2.':('Informe a quantidade de '+(counterSaleFormat==='fardo'?'fardos':'unidades')+' e pressione Enter.')}</p>}
      {counterPendingProduct?.fardo_enabled&&counterChoosingFormat&&<div className="counter-format-choice"
       ref={counterFormatRef} tabIndex={0} aria-label="Escolha a apresentação"
       onKeyDown={e=>{if(e.key==='1'||e.key==='2'){e.preventDefault();e.stopPropagation();chooseCounterFormat(e.key==='2'?'fardo':'unidade')}else if(e.key==='Enter'){e.preventDefault();e.stopPropagation();chooseCounterFormat('unidade')}}}>
       <button type="button" onClick={()=>chooseCounterFormat('unidade')}><kbd>1</kbd> Unidade <strong>{cash(Number(counterPendingProduct.sale_price))}</strong></button>
       <button type="button" onClick={()=>chooseCounterFormat('fardo')}><kbd>2</kbd> Fardo ({counterPendingProduct.units_per_fardo} un.) <strong>{cash(Number(counterPendingProduct.fardo_sale_price))}</strong></button>
      </div>}
      {counterPendingProduct?.fardo_enabled&&!counterChoosingFormat&&<div className="counter-format-selected"><b>{counterSaleFormat==='fardo'?'FARDO · '+counterPendingProduct.units_per_fardo+' unidades':'UNIDADE'}</b>
       <button type="button" onClick={()=>{setCounterChoosingFormat(true);window.requestAnimationFrame(()=>counterFormatRef.current?.focus())}}>Alterar apresentação</button></div>}
      {productSearch&&!counterPendingProduct&&<div className="counter-suggestions" role="listbox" aria-label="Produtos encontrados">
       {counterMatches.map((p,i)=><button type="button" key={p.id} className={p.id===counterSelected?.id?'selected':''}
        onClick={()=>prepareCounterQuantity(p)} role="option" aria-selected={p.id===counterSelected?.id}>
        <span><b>{p.name}</b>
         <small>{p.fardo_enabled?'UNIDADE + FARDO DE '+p.units_per_fardo+' · '+Number(p.closed_fardos)+' fardos fechados':'SOMENTE UNIDADE'}</small>
        </span>
        <span className="counter-suggestion-prices">
         <strong>{cash(Number(p.sale_price))} / un.</strong>
         {p.fardo_enabled&&<b>Fardo: {cash(Number(p.fardo_sale_price))}</b>}
        </span>
       </button>)}
       {!counterMatches.length&&<p>Nenhum produto encontrado.</p>}
      </div>}
      <div className="counter-entry-grid">
       <label htmlFor="counter-qty">Quantidade
        <input id="counter-qty" ref={counterQtyRef} type="number" min="1" max="100000" step="1" placeholder="1" value={counterQty} disabled={counterChoosingFormat} onChange={e=>setCounterQty(e.target.value)}
         onKeyDown={e=>{if(e.key==='Enter'&&!e.ctrlKey){e.preventDefault();e.stopPropagation();if(counterPendingProduct)addCounterProduct(counterPendingProduct);else if(counterSelected)prepareCounterQuantity(counterSelected);else counterSearchRef.current?.focus()}}}/>
       </label>
       <label>Preço {counterSaleFormat==='fardo'?'por fardo':'unitário'}
        <input id="counter-unit-price" ref={counterPriceRef} type="text" inputMode="decimal" autoComplete="off"
         className="counter-editable-price" aria-label="Preço de venda deste item"
         readOnly={!counterPendingProduct||counterChoosingFormat}
         tabIndex={counterPendingProduct&&!counterChoosingFormat?0:-1}
         value={counterPendingProduct?counterUnitPrice:counterPreview?cash(priceFor(counterPreview,counterPreview.fardo_enabled?counterSaleFormat:'unidade')):cash(0)}
         onChange={e=>{if(counterPendingProduct){setCounterUnitPrice(e.target.value);setCounterError('')}}}
         onFocus={e=>{if(counterPendingProduct)e.currentTarget.select()}}
         onBlur={()=>{const price=parseCounterPrice(counterUnitPrice);if(price!==null&&counterPendingProduct)setCounterUnitPrice(formatCounterPrice(price))}}
         onKeyDown={e=>{if(e.key==='Enter'&&!e.ctrlKey){e.preventDefault();e.stopPropagation();if(counterPendingProduct)addCounterProduct(counterPendingProduct)}}}/>
       </label>
       <label>Total do item<input readOnly value={counterPreviewPrice===null?'—':cash(counterPreviewPrice*counterPreviewQty)} tabIndex={-1}/></label>
      </div>
      <button type="button" className="counter-add" disabled={!counterPendingProduct&&!counterSelected} onClick={()=>{if(counterPendingProduct)addCounterProduct(counterPendingProduct);else if(counterSelected)prepareCounterQuantity(counterSelected)}}>{counterPendingProduct?'+ Adicionar ao resumo':'Selecionar produto'} <span>Enter</span></button>
      <details className="counter-more" ref={counterCustomerDetailsRef}>
       <summary>Cliente e observações <span>opcional</span></summary>
       <div className="counter-more-body">
        <label>Localizar cliente<input ref={counterCustomerRef} autoComplete="off" placeholder="Nome, telefone ou dois últimos dígitos" value={customerSearch} onChange={e=>setCustomerSearch(e.target.value)}
         onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();e.stopPropagation();if(customerMatches.length===1)selectSaleCustomer(customerMatches[0])}}}/></label>
        {customerSearch&&<div className="counter-customer-matches">{customerMatches.map(c=><button type="button" key={c.id} onClick={()=>selectSaleCustomer(c)}>{c.name||'Cliente'} · {c.phone||'Sem telefone'}</button>)}{!customerMatches.length&&<small>Nenhum cliente encontrado. Preencha os campos abaixo.</small>}</div>}
        <div className="counter-client-fields"><label>Nome<input value={form.customer_name} onChange={e=>updateForm('customer_name',e.target.value)}/></label><label>Telefone<input value={form.customer_phone} onChange={e=>updateForm('customer_phone',e.target.value)}/></label></div>
        <label>Observações<input value={form.note} onChange={e=>updateForm('note',e.target.value)}/></label>
       </div>
      </details>
      {(counterError||notice)&&<p className={counterError||!notice.startsWith('Venda concluída.')?'counter-error':'counter-error counter-success'} role={counterError||!notice.startsWith('Venda concluída.')?'alert':'status'}>{counterError||notice}</p>}
     </section>
     <section className="counter-ticket">
      <div className="counter-ticket-scroll">
       <table className="counter-ticket-table counter-summary-table">
        <colgroup><col className="counter-col-qty"/><col className="counter-col-product"/><col className="counter-col-unit"/><col className="counter-col-total"/></colgroup>
        <thead><tr><th scope="col">Quantidade</th><th scope="col">Produto</th><th scope="col">Valor unitário</th><th scope="col">Valor total</th></tr></thead>
        <tbody>{cart.map(line=><tr key={saleKey(line)}>
         <td className="counter-summary-quantity"><strong>{line.quantity}×</strong></td>
         <td className="counter-summary-product">
          <div><span title={line.product.name}>{line.product.name} <small className="counter-line-format">{line.sale_format==='fardo'?'· FARDO ('+line.units_per_fardo+' un.)':'· UNIDADE'}</small></span>
           <button type="button" className="counter-summary-remove"
             title={'Excluir '+line.product.name+' — '+(line.sale_format==='fardo'?'Fardo':'Unidade')}
             aria-label={'Excluir '+line.product.name+' — '+(line.sale_format==='fardo'?'Fardo':'Unidade')+' do resumo'}
             onClick={()=>removeCounterLine(line)}>×</button>
          </div>
         </td>
         <td className="counter-summary-unit">{cash(Number(line.unit_price))}</td>
         <td className="counter-summary-total">{cash(line.quantity*line.unit_price)}</td>
        </tr>)}</tbody>
       </table>
       {!cart.length&&<div className="counter-empty"><span>▤</span><h3>Nenhum item lançado</h3><p>Pesquise um produto ou use o leitor de código de barras para começar.</p></div>}
      </div>
      
     </section>
    </div>
    
    {counterRemoveOpen&&cart.length>0&&<CounterRemoveDialog lines={cart}
      onClose={()=>{setCounterRemoveOpen(false);window.requestAnimationFrame(()=>counterSearchRef.current?.focus())}}
      onRemove={removeCounterLine}/>}
    {counterPaymentOpen&&<CounterCheckoutDialog
      total={total} discount={form.discount}
      onDiscountChange={value=>{updateForm('discount',value);setCounterPaymentError('')}}
      onClose={()=>{if(!busy){setCounterPaymentOpen(false);counterSearchRef.current?.focus()}}}
      onConfirm={(payments,customerId,newCustomerName,pixAssociation)=>saveSale(payments,customerId,newCustomerName,pixAssociation)} busy={busy}
      customers={customers} balances={Object.fromEntries(customers.map(c=>[c.id,creditBalances.filter(x=>x.customer_id===c.id).reduce((sum,x)=>sum+Number(x.balance),0)]))}
      defaultCustomerId={form.customer_id} pixSettings={settings} onCreateCustomer={createCreditCustomer} saleRequestId={requestId.current} allowBankPix={!editing} editingOrder={editing}
      externalError={counterPaymentError}/>}
    <div className="counter-bottom-summary">
     <div className="counter-total-panel"><span>Total da venda</span><strong>{cash(total)}</strong>
      <button type="submit" disabled={busy||!cart.length}>{busy?'Salvando...':editing?'Salvar alterações':'Ir para pagamento'} <small>End</small></button>
     </div>
    </div>
    <footer className="counter-shortcuts">
     <button type="button" onClick={()=>{setCounterPaymentOpen(false);counterSearchRef.current?.focus()}}><kbd>F1</kbd> Adicionar produto</button>
     <button type="button" onClick={startFreshCounter}>Nova venda</button>
     <button type="button" onClick={switchCounterToDelivery} title="Abrir nova venda Delivery e pausar a venda de balcão"><kbd>F2</kbd> Abrir Delivery</button>
     <button type="button" onClick={()=>counterSearchRef.current?.focus()}><kbd>F3</kbd> Consultar produto</button>
     <button type="button" onClick={()=>counterSearchRef.current?.focus()}><kbd>F4</kbd> Código</button>
     <button type="button" onClick={()=>{if(!cart.length){setNotice('Adicione um produto primeiro.');return}setCounterPaymentError('');setCounterPaymentOpen(true)}}><kbd>End</kbd> Pagamento</button>
     <button type="button" disabled={!cart.length} onClick={openCounterRemoval}><kbd>F5</kbd> Escolher item para excluir</button>
     <button type="button" onClick={()=>{if(!cart.length){setNotice('Adicione um produto primeiro.');return}setCounterPaymentError('');setCounterPaymentOpen(true);window.requestAnimationFrame(()=>document.getElementById('counter-discount')?.focus())}}><kbd>F6</kbd> Desconto</button>
     <button type="button" disabled={!counterLastOrder} onClick={()=>{if(counterLastOrder)print(counterLastOrder)}}><kbd>F7</kbd> Reimprimir</button>
     <button type="button" onClick={closeSale}><kbd>Esc</kbd> Pausar</button>
    </footer>
   </form>
  </section>
 </div>}

 {saleOpen&&saleChannel==='delivery'&&mobileDelivery&&<MobileDelivery key={requestId.current} categories={cats} products={products} customers={customers} form={form} setForm={setForm} cart={cart} setCart={setCart} addProduct={addProduct} search={productSearch} setSearch={setProductSearch} customerSearch={customerSearch} setCustomerSearch={setCustomerSearch} total={total} subtotal={subtotal} busy={busy} admin={admin} editing={Boolean(editing)} notice={notice} onPause={closeSale} onDiscard={discardSale} onSave={()=>saveSale()}/>}
 {saleOpen&&saleChannel==='delivery'&&!mobileDelivery&&<div className="overlay sale-overlay delivery-overlay">
 <div className="dialog card sale-workspace delivery-workspace" role="dialog" aria-modal="true" aria-label={editing?'Editar pedido Delivery':'Nova venda Delivery'}>
  <div className="dialoghead delivery-dialoghead">
   <div>
    <small className="delivery-operator-name">GELADÃO · FRENTE DE DELIVERY</small>
    <h2>{editing?'Editar pedido #'+editing.order_number:'Nova venda Delivery'}</h2>
    <p>Enter avança · F4 produtos · F5 remove último · F6 endereço · F8 pagamento · Ctrl+Enter salva · Esc pausa</p>
   </div>
   <div className="actions"><button type="button" className="outline" onClick={discardSale} disabled={busy}>Descartar</button><button type="button" className="outline" onClick={closeSale} title="Pausar venda (Esc)">Pausar <span aria-hidden="true">×</span></button></div>
  </div>
  <div className="mobile-delivery-quick-total">
   <span>Total da venda <strong>{cash(total)}</strong></span>
   <button type="button" onClick={()=>document.getElementById('delivery-order-summary')?.scrollIntoView({behavior:'smooth',block:'start'})}>Ver resumo e finalizar</button>
  </div>
  <form className="delivery-sale-form" onKeyDown={advanceField} onSubmit={e=>{e.preventDefault();void saveSale()}}>
   <div className="salegrid delivery-salegrid">
    <div className="formleft delivery-formleft">
     <section className="delivery-step delivery-customer-step">
      <h3><span className="delivery-step-number">1</span> Cliente <small>opcional · Enter para continuar</small></h3>
      <label htmlFor="delivery-customer-search" className="delivery-input-caption">Localizar cliente ou digitar nome/telefone</label>
      <input id="delivery-customer-search" ref={deliveryCustomerRef} autoFocus
       value={customerSearch} placeholder="Nome, telefone ou últimos 2 dígitos"
       autoComplete="off"
       onKeyDown={e=>{
        if(e.key==='ArrowDown'&&customerMatches.length){e.preventDefault();e.stopPropagation();setCustomerChoiceIndex(i=>Math.min(i+1,customerMatches.length-1));return}
        if(e.key==='ArrowUp'&&customerMatches.length){e.preventDefault();e.stopPropagation();setCustomerChoiceIndex(i=>Math.max(i-1,0));return}
        if(e.key==='Enter'&&!e.ctrlKey){e.preventDefault();e.stopPropagation();enterDeliveryCustomer()}
       }}
       onChange={e=>{setCustomerSearch(e.target.value);setCustomerChoiceIndex(-1);setDeliveryError('')}}/>
      {customerSearch&&<div className="suggestions sale-customer-results delivery-customer-results" role="listbox" aria-label="Clientes encontrados">
       {customerMatches.map((c,i)=><button type="button" key={c.id} role="option"
        aria-selected={(customerChoiceIndex<0?0:customerChoiceIndex)===i}
        className={(customerChoiceIndex<0?0:customerChoiceIndex)===i?'sale-customer-active':''}
        onClick={()=>selectSaleCustomer(c)}>{c.name||'Cliente sem nome'} · {c.phone||'Sem telefone'}</button>)}
       {!customerMatches.length&&<small className="sale-search-hint">Cliente novo? Digite nome ou telefone completo e pressione Enter.</small>}
      </div>}
      {(form.customer_name||form.customer_phone)&&<div className="delivery-selected-customer" aria-live="polite">
       <span aria-hidden="true">✓</span>
       <div><b>{form.customer_name||'Cliente sem nome'}</b><small>{form.customer_phone||'Telefone não informado'}</small></div>
      </div>}
      <details className="delivery-details" ref={deliveryDetailsRef}>
       <summary>Cliente, endereço e observações <small>Preenchimento opcional · F6 para endereço</small></summary>
       <div className="delivery-details-body">
        <div className="fieldgrid">
         <label>Nome<input data-nav value={form.customer_name} onChange={e=>updateForm('customer_name',e.target.value)}/></label>
         <label>Telefone<input data-nav inputMode="tel" value={form.customer_phone} onChange={e=>updateForm('customer_phone',e.target.value)}/></label>
        </div>
        <h4>Endereço de entrega</h4>
        <div className="fieldgrid">
         {([['street','Rua'],['neighborhood','Bairro'],['house_number','Número'],['complement','Complemento']] as const).map(([k,label])=>
          <label key={k}>{label}<input data-nav id={k==='street'?'delivery-street':undefined}
           value={form[k]} onChange={e=>updateForm(k,e.target.value)}/></label>)}
        </div>
        <label>Observações
         <textarea value={form.note} placeholder="Referência, entrega ou observação do pedido"
          onChange={e=>updateForm('note',e.target.value)}/>
        </label>
       </div>
      </details>
     </section>
     <section className="delivery-step delivery-products-step">
      <h3><span className="delivery-step-number">2</span> Produtos <small>busque e confirme com Enter</small></h3>
      <label className="delivery-input-caption" htmlFor="product-search">Nome ou código do produto</label>
      <div className="delivery-product-search-wrap">
       <input ref={searchRef} id="product-search" data-nav type="search" autoComplete="off"
        placeholder="Buscar produto · Enter seleciona" value={productSearch}
        onChange={e=>{setProductSearch(e.target.value);setDeliveryChoiceIndex(-1);setDeliveryPendingProductId(null);setDeliveryChoosingFormat(false);setDeliveryError('')}}
        onKeyDown={e=>{
         if(e.key==='ArrowDown'&&matched.length&&productSearch.trim()){e.preventDefault();e.stopPropagation();setDeliveryChoiceIndex(i=>Math.min(i+1,matched.length-1));return}
         if(e.key==='ArrowUp'&&matched.length&&productSearch.trim()){e.preventDefault();e.stopPropagation();setDeliveryChoiceIndex(i=>Math.max(0,i-1));return}
         if(e.key==='Enter'&&!e.ctrlKey){
          e.preventDefault();e.stopPropagation();
          if(!productSearch.trim()){nextDeliveryPayment();return}
          const p=matched[deliveryChoiceIndex>=0?deliveryChoiceIndex:0];
          if(!p){setDeliveryError('Produto não encontrado. Confira o nome ou código.');return}
          const code=productSearch.trim();
          const format=p.fardo_enabled&&p.fardo_barcode&&p.fardo_barcode===code?'fardo':undefined;
          prepareDeliveryProduct(p,format);
         }
        }}/>
       <span aria-hidden="true">⌕</span>
      </div>
      {productSearch&&!deliveryPendingProduct&&<div className="suggestions delivery-product-results" role="listbox" aria-label="Produtos encontrados">
       {matched.map((p,i)=><button type="button" key={p.id} role="option"
        aria-selected={(deliveryChoiceIndex<0?0:deliveryChoiceIndex)===i}
        className={(deliveryChoiceIndex<0?0:deliveryChoiceIndex)===i?'selected':''}
        onClick={()=>prepareDeliveryProduct(p)}>
        <span><b>{p.name}</b><small>{p.fardo_enabled?'Unidade e fardo':'Unidade'}</small></span>
        <strong>{cash(Number(p.sale_price))}</strong>
       </button>)}
       {!matched.length&&<p className="delivery-empty-hint">Nenhum produto encontrado.</p>}
      </div>}
      {deliveryPendingProduct&&<div className="delivery-product-pending">
       <strong>{deliveryPendingProduct.name}</strong>
       {deliveryChoosingFormat&&deliveryPendingProduct.fardo_enabled&&<div className="delivery-format-choices"
        ref={deliveryFormatRef} tabIndex={0} role="group" aria-label="Escolha unidade ou fardo"
        onKeyDown={e=>{
         // Quando o foco está em um botão filho, seu Enter usa onClick normalmente.
         if(e.target!==e.currentTarget)return;
         if(e.key==='1'||e.key==='2'||(e.key==='Enter'&&!e.ctrlKey)){
          e.preventDefault();e.stopPropagation();
          chooseDeliveryFormat(e.key==='2'?'fardo':'unidade');
         }
        }}>
        <button type="button" onClick={()=>chooseDeliveryFormat('unidade')}><kbd>1</kbd> Unidade <b>{cash(Number(deliveryPendingProduct.sale_price))}</b></button>
        <button type="button" onClick={()=>chooseDeliveryFormat('fardo')}><kbd>2</kbd> Fardo ({deliveryPendingProduct.units_per_fardo} un.) <b>{cash(Number(deliveryPendingProduct.fardo_sale_price))}</b></button>
       </div>}
       {!deliveryChoosingFormat&&<>
        <div className="delivery-pending-row">
         <label htmlFor="delivery-qty">Quantidade ({deliverySaleFormat==='fardo'?'fardos':'unidades'})
          <input id="delivery-qty" ref={deliveryQtyRef} type="text" inputMode="numeric" pattern="[0-9]*"
           value={deliveryQty} onChange={e=>setDeliveryQty(e.target.value)}
           onFocus={e=>e.currentTarget.select()}
           onKeyDown={e=>{
            if(e.key==='ArrowUp'||e.key==='ArrowDown'){
             e.preventDefault();e.stopPropagation();
             setDeliveryQty(v=>String(Math.max(1,Math.min(100000,(Number(v)||1)+(e.key==='ArrowUp'?1:-1)))));
            }else if(e.key==='Enter'&&!e.ctrlKey){
             e.preventDefault();e.stopPropagation();confirmDeliveryQuantity();
            }
           }}/>
         </label>
         <div className="delivery-pending-price"><small>Valor unitário</small>
          <strong>{cash(priceFor(deliveryPendingProduct,deliverySaleFormat))}</strong>
         </div>
         <div className="delivery-pending-price"><small>Total</small>
          <strong>{cash(Math.max(0,Number(deliveryQty)||0)*priceFor(deliveryPendingProduct,deliverySaleFormat))}</strong>
         </div>
        </div>
        <small>Enter adiciona ao pedido e volta à busca.</small>
       </>}
      </div>}
      {deliveryError&&<p className="delivery-form-error" role="alert">{deliveryError}</p>}
      {cart.length>0&&!productSearch.trim()&&!deliveryPendingProduct&&<p className="delivery-search-next">Para concluir os produtos, pressione <kbd>Enter</kbd> com a busca vazia.</p>}
     </section>
     <section className="payment-panel delivery-step delivery-payment-step" id="delivery-payment-step">
  <h3><span className="delivery-step-number">3</span> Pagamento <small>Enter avança</small></h3>
  <p className="payment-panel-help">Informe a taxa, escolha o pagamento e finalize. Os valores aparecem no resumo.</p>
  <div className="payment-fields">{saleChannel==='delivery'&&<label>Taxa de entrega (R$)<input id="delivery-fee" data-nav inputMode="decimal" value={form.delivery_fee} onChange={e=>updateForm('delivery_fee',e.target.value)}/></label>}<label>Desconto (R$)<input data-nav inputMode="decimal" value={form.discount} onChange={e=>updateForm('discount',e.target.value)}/></label><label>Forma de pagamento<select data-nav ref={deliveryPaymentRef} id="payment-method" value={form.payment_method} onChange={e=>{const method=e.target.value;setForm(prev=>({...prev,payment_method:method,...(method==='conta'?{paid:false,collect_on_delivery:false,delivery_collection_amount:''}:{})}))}}>{Object.keys(paymentLabels).map(k=><option key={k} value={k}>{paymentLabels[k]}</option>)}</select></label>{saleChannel==='delivery'&&<><label className="checkbox collect-delivery-option"><input type="checkbox" disabled={form.payment_method==='conta'} checked={form.collect_on_delivery} onChange={e=>setForm(prev=>({...prev,collect_on_delivery:e.target.checked,paid:e.target.checked?false:prev.paid,delivery_collection_amount:e.target.checked?prev.delivery_collection_amount:''}))}/><span><b>Receber valor na entrega</b><small>Cobrar do cliente na entrega. Não marca o pedido como pago.</small></span></label>{form.collect_on_delivery&&<div className="delivery-collection-field"><label htmlFor="delivery-collection-amount">Valor para receber (R$) <small>Opcional, quando diferente do total</small><input id="delivery-collection-amount" data-nav type="number" min="0.01" max="999999.99" step="0.01" inputMode="decimal" placeholder={total.toFixed(2)} value={form.delivery_collection_amount} onChange={e=>updateForm('delivery_collection_amount',e.target.value)}/></label><small>{form.delivery_collection_amount.trim()?'Valor informado: '+cash(number(form.delivery_collection_amount))+' · Total da venda: '+cash(total):'Em branco: receber o total de '+cash(total)}. Não altera o faturamento nem registra pagamento parcial.</small>{form.delivery_collection_amount.trim()&&Number.isFinite(number(form.delivery_collection_amount))&&number(form.delivery_collection_amount)>total&&<small>Troco previsto (se for em dinheiro): {cash(number(form.delivery_collection_amount)-total)}</small>}{form.delivery_collection_amount.trim()&&Number.isFinite(number(form.delivery_collection_amount))&&number(form.delivery_collection_amount)<total&&<small className="delivery-collection-warning">Valor menor que o total: confira a diferença de {cash(total-number(form.delivery_collection_amount))} antes de confirmar o pagamento integral.</small>}</div>}</>}<label className="checkbox"><input type="checkbox" disabled={form.payment_method==='conta'} checked={form.paid} onChange={e=>setForm(prev=>({...prev,paid:e.target.checked,collect_on_delivery:e.target.checked?false:prev.collect_on_delivery,delivery_collection_amount:e.target.checked?'':prev.delivery_collection_amount}))}/>Pagamento recebido</label>{form.payment_method==='conta'&&<p className="payment-panel-help">Fiado: o total será lançado na conta do cliente. Os recebimentos devem ser registrados na aba Fiados.</p>}</div>
 </section>
     {notice&&<p className="delivery-form-error" role="alert">{notice}</p>}
    </div>
    <aside id="delivery-order-summary" className="summary order-summary delivery-order-summary" aria-label="Resumo do pedido">
     <div className="order-summary-heading">
      <div><h3>Resumo da venda</h3><small>Produtos, quantidades e valores em tempo real</small></div>
      <span className="order-summary-count">{cart.reduce((sum,line)=>sum+line.quantity,0)} itens</span>
     </div>
     <div className="order-summary-items delivery-summary-items">
      {cart.map(line=><div className="delivery-summary-line" key={saleKey(line)}>
       <div className="delivery-summary-line-name">
        <b>{line.product.name}</b>
        <small>{line.sale_format==='fardo'?'Fardo · '+line.units_per_fardo+' unidades':'Unidade'} · {cash(line.unit_price)} / {line.sale_format==='fardo'?'fardo':'unidade'}</small>
       </div>
       <div className="delivery-summary-line-bottom">
        <label className="delivery-summary-qty">Qtd.
         <input type="number" min="1" max="100000" step="1" value={line.quantity}
          aria-label={'Quantidade de '+line.product.name}
          onChange={e=>changeQty(line.product.id,Number(e.target.value),line.sale_format)}
          onKeyDown={e=>{if(e.key==='Enter'&&!e.ctrlKey){e.preventDefault();e.stopPropagation();searchRef.current?.focus()}}}/>
        </label>
        <strong>{cash(line.quantity*line.unit_price)}</strong>
        <button type="button" className="delivery-remove-line" aria-label={'Remover '+line.product.name}
         onClick={()=>setCart(lines=>lines.filter(x=>saleKey(x)!==saleKey(line)))}>×</button>
       </div>
       {admin&&<label className="delivery-summary-admin-price">Preço de venda (R$)
        <input type="number" step=".01" min="0" max="999999" value={line.unit_price}
         onChange={e=>setCart(lines=>lines.map(x=>saleKey(x)===saleKey(line)?{...x,unit_price:Number(e.target.value)}:x))}/>
       </label>}
      </div>)}
      {!cart.length&&<p className="delivery-summary-empty">Busque um produto e pressione Enter para começar.</p>}
     </div>
     <div className="order-summary-breakdown">
      <div className="sumline"><span>Produtos</span><b>{cash(subtotal)}</b></div>
      <div className="sumline"><span>Taxa de entrega</span><b>{cash(number(form.delivery_fee))}</b></div>
      {number(form.discount)>0&&<div className="sumline"><span>Desconto</span><b>− {cash(number(form.discount))}</b></div>}
      <div className="sumline total"><span>Total da venda</span><strong>{cash(total)}</strong></div>
      {form.collect_on_delivery&&<div className="sumline delivery-collection-summary">
       <span>Receber na entrega</span><b>{cash(form.delivery_collection_amount.trim()?number(form.delivery_collection_amount):total)}</b>
      </div>}
      <button ref={deliveryFinishRef} data-nav type="submit" className="primary"
       disabled={busy||!cart.length}>{busy?'Salvando...':editing?'Salvar alterações':'Finalizar pedido · Enter'}</button>
      <small>Gravação confirmada pelo sistema antes de concluir o pedido.</small>
     </div>
    </aside>
   </div>
  </form>
 </div>
</div>}

  {newProduct&&<div className="overlay"><section className="dialog card compact"><div className="dialoghead"><h2>{editProduct?'Editar produto':'Cadastrar produto'}</h2><button className="outline" onClick={()=>setNewProduct(false)}>×</button></div><form onSubmit={saveProduct} className="fieldgrid"><label className="span2">Nome<input required value={productForm.name} onChange={e=>setProductForm(s=>({...s,name:e.target.value}))}/></label><label className="span2">Unidade<input value={productForm.unit} onChange={e=>setProductForm(s=>({...s,unit:e.target.value}))}/></label><label>{editProduct?.track_stock?'Custo médio do estoque':'Preço de compra'}<input required disabled={Boolean(editProduct?.track_stock)} value={productForm.purchase_price} onChange={e=>setProductForm(s=>({...s,purchase_price:e.target.value}))}/></label><label>Preço de venda<input required value={productForm.sale_price} onChange={e=>setProductForm(s=>({...s,sale_price:e.target.value}))}/></label>
 <div className={'product-margin-preview span2'+(productGrossMargin!==null&&productGrossMargin<0?' negative':productGrossMargin===0?' zero':'')} aria-live="polite">
  <div><span>Margem bruta estimada</span>
   <strong>{productGrossMargin===null?'—':productGrossMargin.toLocaleString('pt-BR',{minimumFractionDigits:1,maximumFractionDigits:1})+'%'}</strong>
  </div>
  <small>{productGrossMargin===null?'Informe o preço de venda para calcular.':'Calculada sobre o preço de venda, antes de taxas e despesas.'}</small>
 </div>
 <label className="span2 checkbox"><input type="checkbox" checked={productForm.fardo_enabled} onChange={e=>setProductForm(v=>({...v,fardo_enabled:e.target.checked,track_stock:e.target.checked?true:v.track_stock}))}/> Vender também em fardos</label>
 {productForm.fardo_enabled&&<>
  <label>Unidades em cada fardo<input type="number" min="2" max="120" step="1" required value={productForm.units_per_fardo} onChange={e=>setProductForm(v=>({...v,units_per_fardo:e.target.value}))}/></label>
  <label>Preço de venda do fardo<input type="number" min=".01" step=".01" required value={productForm.fardo_sale_price} onChange={e=>setProductForm(v=>({...v,fardo_sale_price:e.target.value}))}/></label>
  <div className="stock-product-hint span2"><strong>1 fardo = {productForm.units_per_fardo||'?'} unidades</strong><small>Fardo e unidade terão preços independentes; o estoque registra quantos fardos estão fechados e quantas unidades estão avulsas. Se já existe estoque, consulte os saldos antes de ativar a nova apresentação.</small></div>
 </>}
 <label className="checkbox span2"><input type="checkbox" checked={productForm.track_stock} onChange={e=>setProductForm(s=>({...s,track_stock:e.target.checked}))}/>Controlar estoque</label>{productForm.track_stock&&<><div className="stock-product-hint span2"><strong>Estoque atual: {Number(productForm.stock_qty).toLocaleString('pt-BR',{maximumFractionDigits:3})} {productForm.unit}</strong><small>Entradas, saídas e contagens físicas são registradas na aba Estoque. O custo médio é atualizado automaticamente pelo preço informado em cada entrada; o preço de venda não muda.</small></div><label className="span2">Estoque mínimo<input type="number" min="0" step=".001" value={productForm.min_stock} onChange={e=>setProductForm(s=>({...s,min_stock:e.target.value}))}/></label></>}<label className="checkbox span2"><input type="checkbox" checked={productForm.active} onChange={e=>setProductForm(s=>({...s,active:e.target.checked}))}/>Produto ativo</label><button className="primary span2" disabled={busy}>Salvar produto</button></form></section></div>}
 {newCustomer&&<div className="overlay"><section className="dialog card compact"><div className="dialoghead"><h2>{editCustomer?'Editar cliente':'Novo cliente'}</h2><button className="outline" onClick={()=>setNewCustomer(false)}>×</button></div><form onSubmit={saveCustomer} className="fieldgrid">{([['name','Nome'],['phone','Telefone'],['street','Rua'],['neighborhood','Bairro'],['house_number','Número'],['complement','Complemento']] as const).map(([k,label])=><label key={k}>{label}<input value={custForm[k]} onChange={e=>setCustForm(s=>({...s,[k]:e.target.value}))}/></label>)}<p className="span2">Todos os campos são opcionais individualmente; informe pelo menos nome ou telefone.</p><button className="primary span2" disabled={busy}>Salvar cliente</button></form></section></div>}
 </div>
}
export default App;
