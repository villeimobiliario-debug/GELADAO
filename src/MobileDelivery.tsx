import {useEffect,useMemo,useRef,useState} from 'react';
import {supabase} from './supabase';
import type {Cat,Product,Customer,Form,Line,SaleFormat} from './App';
import type {Dispatch,SetStateAction} from 'react';

type Props={
 categories:Cat[];products:Product[];customers:Customer[];form:Form;setForm:Dispatch<SetStateAction<Form>>;
 cart:Line[];setCart:Dispatch<SetStateAction<Line[]>>;addProduct:(p:Product,f:SaleFormat,q:number,overridePrice?:number)=>void;
 search:string;setSearch:(s:string)=>void;customerSearch:string;setCustomerSearch:(s:string)=>void;
 total:number;subtotal:number;busy:boolean;admin:boolean;editing:boolean;notice:string;
 onPause:()=>void;onDiscard:()=>void;onSave:()=>Promise<void>;
};
const cash=(n:number)=>Number(n||0).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const norm=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
const price=(p:Product,f:SaleFormat)=>Number(f==='fardo'?p.fardo_sale_price:p.sale_price);
const methods=[['dinheiro','Dinheiro','▤'],['pix','Pix','◇'],['cartao','Cartão','▣'],['conta','Fiado','▧'],['nao_informado','Não informado','—'],['misto','Misto','◫']];
const clamp=(q:number)=>Math.max(1,Math.min(100000,Math.floor(q||1)));
export default function MobileDelivery(p:Props){
 const [step,setStep]=useState<'products'|'cart'|'payment'>('products');
 const [category,setCategory]=useState<number|'all'|'none'>('all');
 const [limit,setLimit]=useState(30);
 const [selected,setSelected]=useState<Product|null>(null);
 const [format,setFormat]=useState<SaleFormat>('unidade');
 const [qty,setQty]=useState('1');
 const [unitPrice,setUnitPrice]=useState('');
 const [popularity,setPopularity]=useState<Record<string,number>>({});
 const [rankingStatus,setRankingStatus]=useState<'loading'|'ready'|'unavailable'>('loading');
 useEffect(()=>{
  let live=true;
  void (async()=>{try{const {data,error}=await supabase.rpc('delivery_popular_products');if(error)throw error;if(live){setPopularity(Object.fromEntries((data||[]).map((r:{product_id:string;quantity:number})=>[r.product_id,Number(r.quantity)])));setRankingStatus('ready')}}catch{if(live)setRankingStatus('unavailable')}})();
  return()=>{live=false};
 },[]);
 const [error,setError]=useState('');
 const scroll=useRef<HTMLDivElement>(null);
 const saving=useRef(false);
 const count=p.cart.reduce((n,l)=>n+l.quantity,0);
 const findProducts=useMemo(()=>{
  const q=norm(p.search);
  return p.products.filter(x=>x.active&&(category==='all'||(category==='none'?x.category_id===null||!p.categories.some(c=>c.id===x.category_id):x.category_id===category))&&[x.name,x.barcode,x.fardo_barcode,x.sku].some(v=>norm(String(v||'')).includes(q))).sort((a,b)=>{
   if(category==='all'&&!q){const diff=(popularity[b.id]||0)-(popularity[a.id]||0);if(diff)return diff}
   if(q){const exact=(x:Product)=>[x.name,x.barcode,x.fardo_barcode,x.sku].some(v=>norm(String(v||''))===q)?0:norm(x.name).startsWith(q)?1:2;const diff=exact(a)-exact(b);if(diff)return diff}
   return a.name.localeCompare(b.name,'pt-BR');
  });
 },[p.products,p.categories,p.search,category,popularity]);
 const customerMatches=useMemo(()=>{
  const q=norm(p.customerSearch),digits=q.replace(/\D/g,'');
  if(!q)return [];
  return p.customers.filter(c=>c.active&&(/^\d{2}$/.test(q)?String(c.phone||'').replace(/\D/g,'').endsWith(q):norm(c.name||'').includes(q)||String(c.phone||'').includes(q)||(digits.length>=3&&String(c.phone||'').replace(/\D/g,'').includes(digits)))).slice(0,8);
 },[p.customers,p.customerSearch]);
 const field=(key:keyof Form,value:string|boolean)=>p.setForm(f=>({...f,[key]:value}));
 function chooseCustomer(c:Customer){
  p.setForm(f=>({...f,customer_id:c.id,customer_name:c.name||'',customer_phone:c.phone||'',street:c.street||'',neighborhood:c.neighborhood||'',house_number:c.house_number||'',complement:c.complement||''}));
  p.setCustomerSearch('');setError('');
 }
 function newCustomer(){
  const value=p.customerSearch.trim();
  if(!value)return;
  if(/^\d{2}$/.test(value)){setError('Informe o telefone completo ou o nome do cliente.');return}
  const phone=/^[\d\s()+-]+$/.test(value)&&value.replace(/\D/g,'').length>=8;
  p.setForm(f=>({...f,customer_id:'',customer_name:phone?'':value,customer_phone:phone?value:'',street:'',neighborhood:'',house_number:'',complement:''}));
  p.setCustomerSearch('');setError('');
 }
 function move(to:typeof step){
  if(p.busy||saving.current||selected)return;
  if(to!=='products'&&!p.cart.length){setError('Adicione pelo menos um produto.');return}
  setError('');setStep(to);scroll.current?.scrollTo(0,0);
 }
 function defaultPrice(x:Product,f:SaleFormat){return p.cart.find(l=>l.product.id===x.id&&l.sale_format===f)?.unit_price??price(x,f)}
 function openProduct(x:Product){
  if(p.busy)return;
  const f=x.fardo_enabled&&x.fardo_barcode&&x.fardo_barcode===p.search.trim()?'fardo':'unidade';
  setSelected(x);setFormat(f);setUnitPrice(defaultPrice(x,f).toFixed(2).replace('.',','));setQty('1');setError('');
 }
 function chooseFormat(f:SaleFormat){
  if(!selected)return;
  setFormat(f);setUnitPrice(defaultPrice(selected,f).toFixed(2).replace('.',','));setError('');
 }
 const enteredPrice=Number(unitPrice.trim().replace(',','.'));
 function add(){
  if(!selected||p.busy)return;
  const n=Number(qty);
  const existing=p.cart.find(l=>l.product.id===selected.id&&l.sale_format===format);
  if(!/^\d{1,6}$/.test(qty.trim())||!Number.isSafeInteger(n)||n<1||n+(existing?.quantity||0)>100000){setError('Informe uma quantidade inteira válida.');return}
  if(format==='fardo'&&!selected.fardo_enabled){setError('Este produto não é vendido em fardo.');return}
  if(p.admin&&(!unitPrice.trim()||!/^\d{1,6}([,.]\d{1,2})?$/.test(unitPrice.trim())||!Number.isFinite(enteredPrice)||enteredPrice<0||enteredPrice>999999)){setError('Informe um preço válido com até duas casas decimais.');return}
  p.addProduct(selected,format,n,p.admin?enteredPrice:undefined);
  setSelected(null);setError('');
 }
 function adjust(l:Line,delta:number){
  p.setCart(old=>old.map(x=>x.product.id===l.product.id&&x.sale_format===l.sale_format?{...x,quantity:clamp(x.quantity+delta)}:x));
 }
 function remove(l:Line){p.setCart(old=>old.filter(x=>x.product.id!==l.product.id||x.sale_format!==l.sale_format))}
 function method(m:string){p.setForm(f=>({...f,payment_method:m,...(m==='conta'?{paid:false,collect_on_delivery:false,delivery_collection_amount:''}:{})}));setError('')}
 async function save(){
  if(p.busy||saving.current)return;
  if(p.customerSearch.trim()){setError('Confirme o cliente digitado antes de finalizar.');setStep('products');scroll.current?.scrollTo(0,0);return}
  if(p.form.payment_method==='conta'&&!p.form.customer_id&&!p.form.customer_name.trim()&&!p.form.customer_phone.trim()){setError('Informe o cliente para registrar a venda fiada.');setStep('products');scroll.current?.scrollTo(0,0);return}
  if(!p.cart.length){setError('Adicione pelo menos um produto.');return}
  saving.current=true;setError('');
  try{await p.onSave()}finally{saving.current=false}
 }
 return <div className="mdv-overlay" role="dialog" aria-modal="true" aria-label="PDV Delivery mobile">
  <header className="mdv-header"><div><small>GELADÃO · DELIVERY</small><h2>{p.editing?'Editar pedido':'Nova venda'}</h2></div><button type="button" disabled={p.busy} onClick={p.onPause}>Pausar ×</button></header>
  <nav className="mdv-steps" aria-label="Etapas da venda">{([['products','1. Produtos'],['cart','2. Carrinho'],['payment','3. Pagamento']] as const).map(([key,label])=><button key={key} type="button" aria-current={step===key?'step':undefined} className={step===key?'current':''} disabled={p.busy||(key!=='products'&&!p.cart.length)} onClick={()=>move(key)}>{label}</button>)}</nav>
  <div className="mdv-scroll" ref={scroll}>
   {step==='products'&&<>
    <section className="mdv-card"><h3>Cliente <small>Opcional</small></h3>
     <input type="search" aria-label="Buscar cliente" placeholder="Nome, telefone ou últimos 2 dígitos" autoComplete="off" value={p.customerSearch} disabled={p.busy} onChange={e=>{p.setCustomerSearch(e.target.value);setError('')}}/>
     {p.customerSearch.trim()&&<div className="mdv-customer-list">{customerMatches.map(c=><button type="button" key={c.id} onClick={()=>chooseCustomer(c)} disabled={p.busy}><b>{c.name||'Sem nome'}</b><small>{c.phone||'Sem telefone'}</small></button>)}<button type="button" className="mdv-new-customer" disabled={p.busy} onClick={newCustomer}>+ Usar “{p.customerSearch.trim()}” como novo cliente</button></div>}
     {(p.form.customer_name||p.form.customer_phone)&&<div className="mdv-selected"><div><b>✓ {p.form.customer_name||'Cliente'}</b><small>{p.form.customer_phone}</small></div><button type="button" onClick={()=>p.setForm(f=>({...f,customer_id:'',customer_name:'',customer_phone:'',street:'',neighborhood:'',house_number:'',complement:''}))} disabled={p.busy}>Trocar</button></div>}
     <details><summary>Endereço e dados do cliente</summary><div className="mdv-fields">{([['customer_name','Nome'],['customer_phone','Telefone'],['street','Rua'],['neighborhood','Bairro'],['house_number','Número'],['complement','Complemento']] as const).map(([key,label])=><label key={key}>{label}<input disabled={p.busy} inputMode={key==='customer_phone'?'tel':'text'} value={p.form[key]} onChange={e=>{p.setForm(f=>({...f,[key]:e.target.value,...(key==='customer_name'||key==='customer_phone'?{customer_id:''}:{})}))}}/></label>)}</div></details>
    </section>
    <section className="mdv-card"><h3>Adicionar produtos</h3><input type="search" aria-label="Buscar produto" placeholder="Buscar produto ou código" autoComplete="off" disabled={p.busy} value={p.search} onChange={e=>{p.setSearch(e.target.value);setLimit(30)}}/>
     <div className="mdv-categories"><button type="button" className={category==='all'?'active':''} onClick={()=>{setCategory('all');setLimit(30)}}>Todos</button>{p.categories.filter(c=>c.active).map(c=><button type="button" key={c.id} className={category===c.id?'active':''} onClick={()=>{setCategory(c.id);setLimit(30)}}>{c.icon||'📦'} {c.name}</button>)}<button type="button" className={category==='none'?'active':''} onClick={()=>{setCategory('none');setLimit(30)}}>Sem categoria</button></div>
     {category==='all'&&!p.search.trim()&&<p className="mdv-popular-label">{rankingStatus==='ready'?'Mais vendidos no Delivery · últimos 30 dias':rankingStatus==='loading'?'Carregando mais vendidos…':'Produtos em ordem alfabética'}</p>}
     <div className="mdv-products">{findProducts.slice(0,limit).map(x=><button className="mdv-product" type="button" key={x.id} disabled={p.busy} onClick={()=>openProduct(x)}><span className="mdv-product-icon">{p.categories.find(c=>c.id===x.category_id)?.icon||'📦'}</span><span className="mdv-product-info"><b>{x.name}</b><small>{cash(Number(x.sale_price))}{x.fardo_enabled?' · também em fardo':''}</small></span><span className="mdv-plus" aria-hidden="true">+</span></button>)}{!findProducts.length&&<p className="mdv-muted">Nenhum produto encontrado.</p>}{findProducts.length>limit&&<button className="mdv-secondary" type="button" onClick={()=>setLimit(n=>n+30)}>Mostrar mais produtos</button>}</div>
    </section>
   </>}
   {step==='cart'&&<section className="mdv-card"><h3>Resumo do pedido <small>{count} itens</small></h3>{p.cart.map(l=><div className="mdv-cart-line" key={l.product.id+':'+l.sale_format}><div className="mdv-cart-title"><div><b>{l.product.name}</b><small>{l.sale_format==='fardo'?'Fardo · '+l.units_per_fardo+' un.':'Unidade'} · {cash(l.unit_price)}</small></div><strong>{cash(l.quantity*l.unit_price)}</strong></div><div className="mdv-cart-controls"><button type="button" disabled={p.busy||l.quantity<=1} aria-label="Diminuir quantidade" onClick={()=>adjust(l,-1)}>−</button><b>{l.quantity}</b><button type="button" disabled={p.busy||l.quantity>=100000} aria-label="Aumentar quantidade" onClick={()=>adjust(l,1)}>+</button><button className="mdv-remove" type="button" disabled={p.busy} onClick={()=>remove(l)}>Excluir</button></div>{p.admin&&<label className="mdv-price-edit">Preço unitário (R$)<input type="number" inputMode="decimal" min="0" max="999999" step=".01" disabled={p.busy} value={l.unit_price} onChange={e=>{const value=Number(e.target.value);if(Number.isFinite(value)&&value>=0&&value<=999999)p.setCart(old=>old.map(x=>x.product.id===l.product.id&&x.sale_format===l.sale_format?{...x,unit_price:value}:x))}}/></label>}</div>)}{!p.cart.length&&<p className="mdv-muted">Carrinho vazio.</p>}<button type="button" className="mdv-secondary" onClick={()=>move('products')} disabled={p.busy}>+ Adicionar mais produtos</button></section>}
   {step==='payment'&&<><section className="mdv-card"><h3>Forma de pagamento</h3><div className="mdv-methods">{methods.map(([key,label,icon])=><button type="button" disabled={p.busy} key={key} aria-pressed={p.form.payment_method===key} className={p.form.payment_method===key?'active':''} onClick={()=>method(key)}><span>{icon}</span>{label}</button>)}</div><div className="mdv-fields"><label>Taxa de entrega (R$)<input inputMode="decimal" disabled={p.busy} value={p.form.delivery_fee} onChange={e=>field('delivery_fee',e.target.value)}/></label><label>Desconto (R$)<input inputMode="decimal" disabled={p.busy} value={p.form.discount} onChange={e=>field('discount',e.target.value)}/></label></div>
    <label className="mdv-check"><input type="checkbox" disabled={p.busy||p.form.payment_method==='conta'} checked={p.form.paid} onChange={e=>p.setForm(f=>({...f,paid:e.target.checked,collect_on_delivery:e.target.checked?false:f.collect_on_delivery,delivery_collection_amount:e.target.checked?'':f.delivery_collection_amount}))}/> Pagamento recebido</label>
    <label className="mdv-check"><input type="checkbox" disabled={p.busy||p.form.payment_method==='conta'} checked={p.form.collect_on_delivery} onChange={e=>p.setForm(f=>({...f,collect_on_delivery:e.target.checked,paid:e.target.checked?false:f.paid,delivery_collection_amount:e.target.checked?f.delivery_collection_amount:''}))}/> Receber na entrega</label>
    {p.form.collect_on_delivery&&<label>Valor para receber (opcional)<input inputMode="decimal" disabled={p.busy} placeholder={p.total.toFixed(2)} value={p.form.delivery_collection_amount} onChange={e=>field('delivery_collection_amount',e.target.value)}/><small>Em branco, recebe o total da venda.</small></label>}
    {p.form.payment_method==='conta'&&<p className="mdv-muted">O total será lançado na conta do cliente.</p>}
    <label>Observações<textarea rows={2} disabled={p.busy} value={p.form.note} onChange={e=>field('note',e.target.value)} placeholder="Informações para o entregador"/></label></section>
    <section className="mdv-card mdv-totals"><h3>Conferir pedido</h3><div><span>Produtos</span><b>{cash(p.subtotal)}</b></div><div><span>Entrega</span><b>{cash(Number(p.form.delivery_fee.replace(',','.')))}</b></div><div><span>Desconto</span><b>{cash(Number(p.form.discount.replace(',','.')))}</b></div><div><strong>Total</strong><strong>{cash(p.total)}</strong></div>{p.form.collect_on_delivery&&<div><span>Receber na entrega</span><b>{cash(p.form.delivery_collection_amount.trim()?Number(p.form.delivery_collection_amount.replace(',','.')):p.total)}</b></div>}</section></>}
   {error&& !selected&&<p className="mdv-error" role="alert">{error}</p>}
   {p.notice&&<p className="mdv-notice" role="status">{p.notice}</p>}
   <button className="mdv-discard" type="button" disabled={p.busy} onClick={p.onDiscard}>Descartar venda</button>
  </div>
  <footer className="mdv-footer"><div><small>{count} itens · Total</small><strong>{cash(p.total)}</strong></div><button type="button" disabled={p.busy||!p.cart.length} onClick={()=>step==='products'?move('cart'):step==='cart'?move('payment'):void save()}>{p.busy?'Salvando...':step==='products'?'Ver carrinho →':step==='cart'?'Pagamento →':p.editing?'Salvar alterações':'Finalizar venda'}</button></footer>
  {selected&&<div className="mdv-sheet-backdrop" onClick={()=>{if(!p.busy)setSelected(null)}}><section role="dialog" aria-modal="true" aria-label="Adicionar produto" className="mdv-sheet" onClick={e=>e.stopPropagation()}><div className="mdv-sheet-head"><h3>{selected.name}</h3><button type="button" onClick={()=>setSelected(null)} aria-label="Fechar">×</button></div>{selected.fardo_enabled&&<div className="mdv-methods">{(['unidade','fardo'] as const).map(f=><button key={f} type="button" className={format===f?'active':''} aria-pressed={format===f} onClick={()=>chooseFormat(f)}>{f==='unidade'?'Unidade':'Fardo · '+selected.units_per_fardo+' un.'}<b>{cash(price(selected,f))}</b></button>)}</div>}<label>Quantidade</label><div className="mdv-qty"><button type="button" onClick={()=>setQty(String(clamp(Number(qty)-1)))} aria-label="Diminuir">−</button><input aria-label="Quantidade" inputMode="numeric" value={qty} onChange={e=>setQty(e.target.value)}/><button type="button" onClick={()=>setQty(String(clamp(Number(qty)+1)))} aria-label="Aumentar">+</button></div>{p.admin?<label className="mdv-unit-price">Preço por {format==='fardo'?'fardo':'unidade'} (R$)<input inputMode="decimal" value={unitPrice} onFocus={e=>e.target.select()} onChange={e=>setUnitPrice(e.target.value)}/><small>Altera somente o preço deste item na venda.{p.cart.some(l=>l.product.id===selected.id&&l.sale_format===format)?' O novo preço será aplicado a toda a quantidade deste item no carrinho.':''}</small></label>:<div className="mdv-muted">Preço por {format==='fardo'?'fardo':'unidade'}: {cash(price(selected,format))}</div>}{error&&<p className="mdv-error" role="alert">{error}</p>}<button className="mdv-add" type="button" disabled={p.busy} onClick={add}>Adicionar · {cash((p.admin&&Number.isFinite(enteredPrice)?enteredPrice:price(selected,format))*(Number(qty)||0))}</button></section></div>}
 </div>;
}
