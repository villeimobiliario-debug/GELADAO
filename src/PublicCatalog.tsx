import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {supabase as sb} from './supabase';
import './catalog.css';

export const CATALOG_PATH='/catalogo/';
export const CATALOG_BUCKET='geladao-catalog';
export const catalogUrl=()=>window.location.origin+CATALOG_PATH;
export const catalogPhoto=(path:string|null|undefined)=>path?sb.storage.from(CATALOG_BUCKET).getPublicUrl(path).data.publicUrl:'';
export const money=(n:number)=>Number(n).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
export const normalize=(s:string)=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
export const whatsappNumber=(s:string)=>{const n=s.replace(/\D/g,'');return n.length===10||n.length===11?'55'+n:n};
export const validWhatsapp=(s:string)=>/^55[1-9][0-9][0-9]{8,9}$/.test(s);
export type CatalogProduct={id:string;name:string;category:string;category_id:number|null;icon:string;photo_path:string|null;sale_price:number|null;fardo_enabled:boolean;units_per_fardo:number;fardo_sale_price:number|null};
export type CatalogPayload={enabled:false}|{enabled:true;title:string;subtitle:string;whatsapp:string;show_prices:boolean;products:CatalogProduct[]};
type Format='unidade'|'fardo';
type CartEntry={id:string;format:Format;qty:number};
type ResolvedLine={p:CatalogProduct;format:Format;qty:number;price:number|null};
const priceFor=(p:CatalogProduct,f:Format)=>f==='fardo'?p.fardo_sale_price:p.sale_price;
function resolveCart(cart:CartEntry[],products:CatalogProduct[]):ResolvedLine[]{
 return cart.flatMap(l=>{const p=products.find(x=>x.id===l.id);return p&&(l.format==='unidade'||p.fardo_enabled)&&l.qty>0?[{p,format:l.format,qty:l.qty,price:priceFor(p,l.format)}]:[]});
}
const formatName=(p:CatalogProduct,f:Format)=>f==='fardo'?'fardo ('+p.units_per_fardo+' un.)':'unidade';
const subtotal=(lines:ResolvedLine[])=>lines.reduce((sum,l)=>sum+Math.round(Number(l.price??0)*100)*l.qty,0)/100;
export function whatsappMessage(title:string,lines:ResolvedLine[],showPrices:boolean){
 const items=lines.map(l=>l.qty+'× '+l.p.name+' — '+formatName(l.p,l.format)+(showPrices&&l.price!==null?' — '+money(Number(l.price)*l.qty):''));
 return ['Olá! Gostaria de fazer um pedido no '+title+'.','','*RESUMO DO PEDIDO*',...items,'',...(showPrices?['*Subtotal: '+money(subtotal(lines))+'*']:[]),'Por favor, confirme a disponibilidade, a taxa de entrega, o endereço e a forma de pagamento.'].join('\n');
}
export function CatalogImage({path,name,icon='📦',onExpand}:{path?:string|null;name:string;icon?:string;onExpand?:()=>void}){
 const [failed,setFailed]=useState(false);
 useEffect(()=>setFailed(false),[path]);
 const hasPhoto=Boolean(path&&!failed);
 const image=hasPhoto?<img src={catalogPhoto(path)} alt={name} loading="lazy" onError={()=>setFailed(true)}/>:<span aria-hidden="true">{icon}</span>;
 return hasPhoto&&onExpand?<button type="button" className="catalog-image catalog-image-trigger" aria-label={'Ampliar foto de '+name} onClick={onExpand}>{image}<span className="catalog-image-zoom" aria-hidden="true"><svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/></svg></span></button>:<div className="catalog-image">{image}</div>;
}
function CatalogPhotoViewer({photo,onClose}:{photo:{path:string;name:string};onClose:()=>void}){
 const dialogRef=useRef<HTMLDialogElement>(null);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  const dialog=dialogRef.current;
  const active=document.activeElement instanceof HTMLElement?document.activeElement:null;
  const overflow=document.body.style.overflow;
  document.body.style.overflow='hidden';
  if(dialog&&!dialog.open)dialog.showModal();
  return()=>{if(dialog?.open)dialog.close();document.body.style.overflow=overflow;active?.focus({preventScroll:true})};
 },[]);
 return <dialog ref={dialogRef} className="catalog-photo-viewer" aria-labelledby="catalog-viewer-title" onCancel={e=>{e.preventDefault();onClose()}} onClick={e=>{if(e.target===e.currentTarget)onClose()}}>
  <section className="catalog-viewer-panel">
   <div className="catalog-viewer-head"><h2 id="catalog-viewer-title">{photo.name}</h2><button type="button" autoFocus aria-label="Fechar foto" onClick={onClose}>×</button></div>
   <div className="catalog-viewer-media">{failed?<p role="alert">Não foi possível carregar a foto.</p>:<img src={catalogPhoto(photo.path)} alt={photo.name} onError={()=>setFailed(true)}/>}</div>
   <button type="button" className="catalog-viewer-back" onClick={onClose}>Voltar ao catálogo</button>
  </section>
 </dialog>;
}
async function fetchCatalog():Promise<CatalogPayload>{
 const {data,error}=await sb.rpc('get_public_catalog');
 if(error)throw Error(error.message);
 if(!data||!data.enabled)return {enabled:false};
 return data as CatalogPayload;
}
export default function PublicCatalog(){
 const [payload,setPayload]=useState<CatalogPayload|null>(null),[error,setError]=useState(''),[query,setQuery]=useState(''),[category,setCategory]=useState('all');
 const [cart,setCart]=useState<CartEntry[]>([]),[cartOpen,setCartOpen]=useState(false),[sending,setSending]=useState(false),[message,setMessage]=useState('');
 const [previewPhoto,setPreviewPhoto]=useState<{path:string;name:string}|null>(null);
 const refresh=useCallback(async()=>{try{setPayload(await fetchCatalog());setError('')}catch(e){setError(e instanceof Error?e.message:'Não foi possível carregar o catálogo.')}},[]);
 useEffect(()=>{document.title='GELADÃO | Catálogo de bebidas';void refresh();window.addEventListener('focus',refresh);const timer=window.setInterval(refresh,60000);return()=>{window.removeEventListener('focus',refresh);window.clearInterval(timer)}},[refresh]);
 const products=payload?.enabled?payload.products:[];
 const categories=useMemo(()=>Array.from(new Set(products.map(p=>p.category))),[products]);
 const lines=resolveCart(cart,products),count=lines.reduce((sum,l)=>sum+l.qty,0);
 const showPrices=Boolean(payload?.enabled&&payload.show_prices);
 const amount=subtotal(lines);
 const filtered=products.filter(p=>(category==='all'||p.category===category)&&normalize(p.name+' '+p.category).includes(normalize(query)));
 const qty=(id:string,f:Format)=>cart.find(l=>l.id===id&&l.format===f)?.qty||0;
 function change(id:string,format:Format,delta:number){
  setMessage('');
  setCart(old=>{const existing=old.find(l=>l.id===id&&l.format===format);const q=Math.min(999,Math.max(0,(existing?.qty||0)+delta));return [...old.filter(l=>!(l.id===id&&l.format===format)),...(q?[{id,format,qty:q}]:[])]});
 }
 async function send(){
  if(sending||!count||!payload?.enabled)return;
  setSending(true);setMessage('');
  try{
   const fresh=await fetchCatalog();setPayload(fresh);
   if(!fresh.enabled){setMessage('Catálogo temporariamente indisponível.');return}
   const latest=resolveCart(cart,fresh.products);
   if(!latest.length||latest.length!==lines.length||latest.some(l=>{const old=lines.find(x=>x.p.id===l.p.id&&x.format===l.format);return !old||old.price!==l.price||old.p.name!==l.p.name||old.p.units_per_fardo!==l.p.units_per_fardo})){setMessage('O catálogo foi atualizado. Confira os produtos e os preços antes de enviar.');return}
   if(!validWhatsapp(fresh.whatsapp)){setMessage('WhatsApp indisponível. Tente novamente mais tarde.');return}
   const msg=whatsappMessage(fresh.title,latest,fresh.show_prices);
   window.location.href='https://wa.me/'+fresh.whatsapp+'?text='+encodeURIComponent(msg);
  }catch{setMessage('Não foi possível atualizar o pedido. Confira sua conexão e tente novamente.')}finally{setSending(false)}
 }
 if(!payload)return <main className="catalog-public catalog-state"><h1>GELADÃO</h1><p>{error?'Não foi possível carregar o catálogo.':'Carregando catálogo...'}</p>{error&&<button type="button" onClick={()=>void refresh()}>Tentar novamente</button>}</main>;
 if(!payload.enabled)return <main className="catalog-public catalog-state"><h1>GELADÃO</h1><p>Catálogo indisponível no momento.</p><button type="button" onClick={()=>void refresh()}>Atualizar</button></main>;
 return <main className="catalog-public">
  <div className="catalog-hero"><div className="catalog-shell"><span className="catalog-kicker">CATÁLOGO DIGITAL</span><h1>{payload.title}</h1><p>{payload.subtitle}</p><small>Escolha suas bebidas e envie o pedido pelo WhatsApp.</small></div></div>
  <div className="catalog-shell catalog-content">
   <input className="catalog-search" type="search" placeholder="Buscar bebidas..." aria-label="Buscar produtos" value={query} onChange={e=>setQuery(e.target.value)}/>
   <nav className="catalog-categories" aria-label="Categorias"><button type="button" className={category==='all'?'active':''} onClick={()=>setCategory('all')}>Todos</button>{categories.map(c=><button type="button" key={c} className={category===c?'active':''} onClick={()=>setCategory(c)}>{c}</button>)}</nav>
   {error&&<p role="alert" className="catalog-alert">Conexão indisponível. Atualize antes de enviar seu pedido.</p>}
   {!filtered.length&&<p className="catalog-empty">Nenhum produto encontrado.</p>}
   {categories.filter(c=>filtered.some(p=>p.category===c)).map(c=><section key={c} className="catalog-category"><h2>{c}</h2><div className="catalog-grid">{filtered.filter(p=>p.category===c).map(p=><article className="catalog-product" key={p.id}>
    <CatalogImage path={p.photo_path} name={p.name} icon={p.icon} onExpand={()=>{if(p.photo_path)setPreviewPhoto({path:p.photo_path,name:p.name})}}/><h3>{p.name}</h3>
    {(['unidade',...(p.fardo_enabled?['fardo']:[])] as Format[]).map(f=><div className="catalog-format" key={f}><div><small>{formatName(p,f)}</small>{showPrices&&priceFor(p,f)!==null&&<strong>{money(Number(priceFor(p,f)))}</strong>}</div><div className="catalog-quantity"><button type="button" disabled={!qty(p.id,f)} aria-label={'Retirar '+p.name+' '+f} onClick={()=>change(p.id,f,-1)}>−</button><span>{qty(p.id,f)}</span><button type="button" disabled={qty(p.id,f)>=999} aria-label={'Adicionar '+p.name+' '+f} onClick={()=>change(p.id,f,1)}>+</button></div></div>)}
   </article>)}</div></section>)}
   <p className="catalog-disclaimer">Disponibilidade, entrega e pagamento serão confirmados pelo WhatsApp. Este catálogo não realiza cobranças nem confirma vendas automaticamente.</p>
  </div>
  <div className="catalog-bottom"><div><small>{count} {count===1?'item':'itens'} no carrinho</small><strong>{showPrices?money(amount):'Seu pedido'}</strong></div><button type="button" disabled={!count} onClick={()=>setCartOpen(true)}>Ver carrinho →</button></div>
  {previewPhoto&&<CatalogPhotoViewer photo={previewPhoto} onClose={()=>setPreviewPhoto(null)}/>}
  {cartOpen&&<div className="catalog-backdrop" onClick={()=>{if(!sending)setCartOpen(false)}}><section className="catalog-cart" role="dialog" aria-modal="true" aria-label="Resumo do pedido" onClick={e=>e.stopPropagation()}><div className="catalog-cart-header"><h2>Seu pedido</h2><button type="button" disabled={sending} onClick={()=>setCartOpen(false)} aria-label="Fechar carrinho">×</button></div>
   {lines.map(l=><div className="catalog-cart-row" key={l.p.id+':'+l.format}><div><b>{l.p.name}</b><small>{formatName(l.p,l.format)}{showPrices&&l.price!==null?' · '+money(Number(l.price)*l.qty):''}</small></div><div className="catalog-quantity"><button type="button" disabled={sending} onClick={()=>change(l.p.id,l.format,-1)}>−</button><span>{l.qty}</span><button type="button" disabled={sending||l.qty>=999} onClick={()=>change(l.p.id,l.format,1)}>+</button></div></div>)}
   {!lines.length&&<p>Seu carrinho está vazio.</p>}
   {showPrices&&<div className="catalog-subtotal"><span>Subtotal dos produtos</span><strong>{money(amount)}</strong></div>}
   <p className="catalog-disclaimer">Taxa de entrega, endereço e pagamento a combinar pelo WhatsApp.</p>{message&&<p role="alert" className="catalog-alert">{message}</p>}
   <button type="button" className="catalog-whatsapp" disabled={sending||!count} onClick={()=>void send()}>{sending?'Conferindo pedido…':'Enviar pedido pelo WhatsApp'}</button><button type="button" className="catalog-continue" disabled={sending} onClick={()=>setCartOpen(false)}>Continuar escolhendo</button>
  </section></div>}
 </main>;
}
