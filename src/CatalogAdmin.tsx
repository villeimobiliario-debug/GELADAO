import {useEffect,useMemo,useRef,useState} from 'react';
import type {FormEvent} from 'react';
import type {Cat,Product} from './App';
import {supabase as sb} from './supabase';
import {CATALOG_BUCKET,catalogUrl,catalogPhoto,money,normalize,validWhatsapp,whatsappNumber} from './PublicCatalog';

type Settings={id:number;enabled:boolean;title:string;subtitle:string;whatsapp:string;show_prices:boolean};
type ProductConfig={product_id:string;visible:boolean;photo_path:string|null};
const initial:Settings={id:1,enabled:false,title:'GELADÃO',subtitle:'Distribuidora de Bebidas',whatsapp:'',show_prices:true};
const errorText=(e:unknown)=>e instanceof Error?e.message:typeof e==='object'&&e&&'message'in e?String(e.message):'Não foi possível concluir. Tente novamente.';

async function resizePhoto(file:File):Promise<Blob>{
 if(file.type&&!['image/jpeg','image/jpg','image/png','image/webp','image/gif'].includes(file.type))throw Error('Escolha uma imagem JPG, PNG, WEBP ou GIF.');
 if(!file.size)throw Error('A foto está vazia. Tente novamente.');
 if(file.size>20*1024*1024)throw Error('Escolha uma foto de até 20 MB.');
 const url=URL.createObjectURL(file);
 try{
  const img=new Image();
  await new Promise<void>((resolve,reject)=>{img.onload=()=>resolve();img.onerror=()=>reject(Error('Não foi possível abrir a foto.'));img.src=url});
  if(!img.naturalWidth||!img.naturalHeight)throw Error('Foto inválida.');
  const scale=Math.min(1,900/Math.max(img.naturalWidth,img.naturalHeight));
  const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(img.naturalWidth*scale));canvas.height=Math.max(1,Math.round(img.naturalHeight*scale));
  const ctx=canvas.getContext('2d');if(!ctx)throw Error('Não foi possível preparar a foto.');
  ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(img,0,0,canvas.width,canvas.height);
  for(const quality of [.82,.65,.45]){
   const blob=await new Promise<Blob|null>(resolve=>canvas.toBlob(resolve,'image/jpeg',quality));
   if(blob&&blob.size<=524288)return blob;
  }
  throw Error('A foto ficou grande demais. Escolha uma imagem menor.');
 }finally{URL.revokeObjectURL(url)}
}

function groupCatalogProducts(products:Product[],categories:Cat[]){
 const groups=new Map<string,{key:string;name:string;items:Product[]}>();
 for(const p of products){
  const cat=categories.find(c=>c.id===p.category_id);
  const key=cat?String(cat.id):'none';
  if(!groups.has(key))groups.set(key,{key,name:cat?.name||'Sem categoria',items:[]});
  groups.get(key)!.items.push(p);
 }
 return Array.from(groups.values()).sort((a,b)=>a.key==='none'?1:b.key==='none'?-1:a.name.localeCompare(b.name,'pt-BR')).map(g=>({...g,items:g.items.sort((a,b)=>a.name.localeCompare(b.name,'pt-BR'))}));
}
function AdminProductPhoto({path,name,busy,disabled,onClick}:{path?:string|null;name:string;busy:boolean;disabled:boolean;onClick:()=>void}){
 // Explicit image dimensions and eager loading avoid a blank lazy image inside a WebKit button/grid.
 const [image,setImage]=useState<{path:string;attempt:number;status:'loading'|'loaded'|'failed'}>({path:'',attempt:0,status:'loading'});
 const state=image.path===path?image:{path:path||'',attempt:0,status:'loading' as const};
 const update=(status:'loading'|'loaded'|'failed',attempt=state.attempt)=>setImage({path:path||'',attempt,status});
 useEffect(()=>{
  if(!path||state.status!=='failed'||state.attempt>=2)return;
  const timer=window.setTimeout(()=>setImage({path,attempt:state.attempt+1,status:'loading'}),800*(state.attempt+1));
  return()=>window.clearTimeout(timer);
 },[path,state.status,state.attempt]);
 const url=path?catalogPhoto(path)+(state.attempt?'?retry='+state.attempt:''):'';
 return <button type="button" className="catalog-admin-thumbnail" disabled={disabled} onClick={onClick} aria-label={(path?'Trocar foto de ':'Adicionar foto de ')+name} title={path&&state.status==='failed'?'Foto não carregou. Toque para gerenciar.':path?'Trocar foto':'Adicionar foto'}>
  {path&&state.status!=='failed'&&!busy&&<img key={url} src={url} alt="" width={46} height={46} loading="eager" decoding="async" className={state.status==='loaded'?'loaded':'loading'} onLoad={()=>update('loaded')} onError={()=>update('failed')}/>}
  {busy||path&&state.status==='loading'?<span className="catalog-photo-spinner" role="status" aria-label={busy?'Salvando':'Carregando foto'}/>:!path||state.status==='failed'?<svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 12h8"/></svg>:null}
 </button>;
}
export default function CatalogAdmin({products,categories}:{products:Product[];categories:Cat[]}){
 const [settings,setSettings]=useState<Settings>(initial),[published,setPublished]=useState(false),[configs,setConfigs]=useState<Record<string,ProductConfig>>({});
 const [loading,setLoading]=useState(true),[ready,setReady]=useState(false),[saving,setSaving]=useState(false),[working,setWorking]=useState(''),[notice,setNotice]=useState(''),[error,setError]=useState('');
 const [query,setQuery]=useState(''),[category,setCategory]=useState('all'),[visibility,setVisibility]=useState('all');
 const lock=useRef(false);
 const cameraAvailable=/Android|iPhone|iPad|iPod/i.test(navigator.userAgent)||window.matchMedia('(any-pointer: coarse)').matches;
 const [photoTarget,setPhotoTarget]=useState<Product|null>(null);
 const cameraInput=useRef<HTMLInputElement>(null),galleryInput=useRef<HTMLInputElement>(null);
 function selectPhoto(p:Product){if(lock.current||!ready)return;setPhotoTarget(p);}
 function takeSelectedPhoto(file?:File){if(!file||!photoTarget)return;const product=photoTarget;setPhotoTarget(null);void changePhoto(product,file);}
 async function load(){
  setLoading(true);setError('');setReady(false);
  try{
   const {data,error}=await sb.from('catalog_settings').select('id,enabled,title,subtitle,whatsapp,show_prices').eq('id',1).single();
   if(error)throw error;
   const rows:ProductConfig[]=[];
   for(let offset=0;;offset+=500){
    const r=await sb.from('catalog_products').select('product_id,visible,photo_path').order('product_id').range(offset,offset+499);
    if(r.error)throw r.error;const batch=(r.data||[]) as ProductConfig[];rows.push(...batch);if(batch.length<500)break;
   }
   setSettings(data as Settings);setPublished(data.enabled);setConfigs(Object.fromEntries(rows.map(r=>[r.product_id,r])));setReady(true);
  }catch(e){setError(errorText(e))}finally{setLoading(false)}
 }
 useEffect(()=>{void load()},[]);
 const isEligible=(p:Product)=>p.active&&(p.category_id==null||categories.find(c=>c.id===p.category_id)?.active!==false);
 const isVisible=(p:Product)=>isEligible(p)&&(configs[p.id]?.visible??true);
 const listed=useMemo(()=>products.filter(p=>normalize(p.name).includes(normalize(query))&&(category==='all'||(category==='none'?p.category_id==null:String(p.category_id)===category))&&(visibility==='all'||(visibility==='visible'?p.active&&(configs[p.id]?.visible??true)&&(p.category_id==null||categories.find(c=>c.id===p.category_id)?.active!==false):!p.active||!(configs[p.id]?.visible??true)||categories.find(c=>c.id===p.category_id)?.active===false))).sort((a,b)=>a.name.localeCompare(b.name,'pt-BR')),[products,categories,query,category,visibility,configs]);
 const grouped=useMemo(()=>groupCatalogProducts(listed,categories),[listed,categories]);
 const update=<K extends keyof Settings,>(key:K,value:Settings[K])=>setSettings(old=>({...old,[key]:value}));
 async function saveSettings(e:FormEvent){
  e.preventDefault();if(lock.current||!ready)return;
  const phone=whatsappNumber(settings.whatsapp);
  if((phone&&!validWhatsapp(phone))||(settings.enabled&&!validWhatsapp(phone))){setError('Informe um WhatsApp válido, com DDD, antes de publicar.');return}
  if(!settings.title.trim()){setError('Informe o nome do catálogo.');return}
  lock.current=true;setSaving(true);setError('');setNotice('');
  try{
   const payload={...settings,title:settings.title.trim(),subtitle:settings.subtitle.trim(),whatsapp:phone};
   const {data,error}=await sb.from('catalog_settings').update({enabled:payload.enabled,title:payload.title,subtitle:payload.subtitle,whatsapp:phone,show_prices:payload.show_prices}).eq('id',1).select('id,enabled,title,subtitle,whatsapp,show_prices').single();
   if(error)throw error;setSettings(data as Settings);setPublished(data.enabled);setNotice(data.enabled?'Catálogo publicado. O link já pode ser compartilhado.':'Configurações salvas. Catálogo não publicado.');
  }catch(e){setError(errorText(e))}finally{lock.current=false;setSaving(false)}
 }
 async function updateConfig(p:Product,change:Partial<ProductConfig>){
  const next={product_id:p.id,visible:configs[p.id]?.visible??true,photo_path:configs[p.id]?.photo_path??null,...change};
  const {data,error}=await sb.from('catalog_products').upsert(next,{onConflict:'product_id'}).select('product_id,visible,photo_path').single();
  if(error)throw error;
  setConfigs(old=>({...old,[p.id]:data as ProductConfig}));
 }
 async function changeVisible(p:Product,visible:boolean){
  if(lock.current||!ready||!isEligible(p))return;
  lock.current=true;setWorking(p.id);setError('');setNotice('');
  try{await updateConfig(p,{visible});setNotice(visible?'Produto exibido no catálogo.':'Produto ocultado do catálogo.')}catch(e){setError(errorText(e))}finally{lock.current=false;setWorking('')}
 }
 async function changePhoto(p:Product,file?:File){
  if(lock.current||!ready)return;
  lock.current=true;setWorking(p.id);setError('');setNotice('');
  const old=configs[p.id]?.photo_path;
  let uploaded:string|null=null,committed=false;
  try{
   if(file){
    const blob=await resizePhoto(file);
    uploaded=p.id+'/'+crypto.randomUUID()+'.jpg';
    const {error}=await sb.storage.from(CATALOG_BUCKET).upload(uploaded,blob,{contentType:'image/jpeg',cacheControl:'3600',upsert:false});
    if(error)throw error;
   }
   await updateConfig(p,{photo_path:uploaded});committed=true;
   if(old&&old!==uploaded){const {error}=await sb.storage.from(CATALOG_BUCKET).remove([old]);if(error){setNotice('Foto atualizada; a foto anterior não pôde ser removida do armazenamento.');return}}
   setNotice(file?'Foto salva no catálogo.':'Foto removida do catálogo.');
  }catch(e){if(uploaded&&!committed)await sb.storage.from(CATALOG_BUCKET).remove([uploaded]).catch(()=>{});setError(errorText(e))}finally{lock.current=false;setWorking('')}
 }
 async function copyLink(){
  try{await navigator.clipboard.writeText(catalogUrl());setNotice('Link do catálogo copiado.')}catch{setNotice('Copie o link mostrado abaixo.')}
 }
 const blocked=loading||!ready||saving||Boolean(working);
 return <div className="catalog-admin">
  <section className="card catalog-admin-settings"><div className="catalog-admin-head"><div><h2>Meu catálogo</h2><p>Configure sua vitrine digital e envie o link aos clientes.</p></div><span className={'catalog-status '+(published?'live':'')}>{published?'Publicado':'Não publicado'}</span></div>
   <div className="catalog-admin-link"><input readOnly value={catalogUrl()} aria-label="Link público do catálogo" onFocus={e=>e.target.select()}/><button className="outline" type="button" onClick={()=>void copyLink()}>Copiar link</button><a className="outline" href={catalogUrl()} target="_blank" rel="noopener noreferrer">Abrir catálogo</a></div>
   {loading?<p role="status">Carregando configurações…</p>:!ready?<button type="button" className="outline" onClick={()=>void load()}>Tentar novamente</button>:<form onSubmit={saveSettings} className="catalog-admin-form">
    <div className="catalog-admin-fields"><label>Nome do catálogo<input required maxLength={80} value={settings.title} onChange={e=>update('title',e.target.value)} disabled={blocked}/></label><label>Subtítulo<input maxLength={160} value={settings.subtitle} onChange={e=>update('subtitle',e.target.value)} disabled={blocked}/></label><label>WhatsApp de pedidos<input inputMode="tel" placeholder="DDD + número" value={settings.whatsapp} onChange={e=>update('whatsapp',e.target.value)} disabled={blocked}/></label></div>
    <div className="catalog-admin-options"><label className="checkbox"><input type="checkbox" checked={settings.show_prices} onChange={e=>update('show_prices',e.target.checked)} disabled={blocked}/> Mostrar preços no catálogo</label><label className="checkbox"><input type="checkbox" checked={settings.enabled} onChange={e=>update('enabled',e.target.checked)} disabled={blocked}/> Publicar catálogo para os clientes</label></div>
    <button type="submit" className="primary" disabled={blocked}>{saving?'Salvando…':'Salvar configurações'}</button>
    <small>Os preços vêm do PDV. Pedidos enviados pelo WhatsApp não geram vendas automaticamente.</small>
   </form>}
  </section>
  {error&&<div className="catalog-alert" role="alert">{error}</div>}
  {notice&&<div className="notice" role="status">{notice}<button type="button" onClick={()=>setNotice('')}>×</button></div>}
  {ready&&<section className="card catalog-admin-products"><div className="catalog-admin-head"><div><h2>Produtos no catálogo</h2><p>Toque na foto do produto para adicionar ou alterar.</p></div><span className="catalog-status live">{products.filter(isVisible).length} visíveis</span></div>
   <div className="catalog-admin-filters"><input type="search" placeholder="Buscar produto…" aria-label="Buscar produto do catálogo" value={query} onChange={e=>setQuery(e.target.value)}/><select aria-label="Categoria" value={category} onChange={e=>setCategory(e.target.value)}><option value="all">Todas as categorias</option>{categories.map(c=><option key={c.id} value={String(c.id)}>{c.name}</option>)}<option value="none">Sem categoria</option></select><select aria-label="Visibilidade" value={visibility} onChange={e=>setVisibility(e.target.value)}><option value="all">Todos os produtos</option><option value="visible">Visíveis</option><option value="hidden">Ocultos</option></select></div>
   <div className="catalog-admin-list compact">{grouped.map(group=><section className="catalog-admin-group" key={group.key} aria-label={group.name}>
    <h3 className="catalog-admin-group-heading">{group.name}<small>{group.items.length} {group.items.length===1?'produto':'produtos'}</small></h3>
    {group.items.map(p=>{const cfg=configs[p.id];return <article className="catalog-admin-row" key={p.id}>
     <AdminProductPhoto path={cfg?.photo_path} name={p.name} busy={working===p.id} disabled={blocked} onClick={()=>selectPhoto(p)}/>
     <div className="catalog-admin-product-name"><strong>{p.name}</strong><small>{money(Number(p.sale_price))}{p.fardo_enabled?' · Fardo '+money(Number(p.fardo_sale_price)):''}</small>{!isEligible(p)&&<small>Inativo no cadastro do PDV</small>}</div>
     <label className="catalog-visibility" title={isVisible(p)?'Visível no catálogo':'Oculto no catálogo'}><input type="checkbox" aria-label={'Exibir '+p.name+' no catálogo'} checked={isVisible(p)} disabled={blocked||!isEligible(p)} onChange={e=>void changeVisible(p,e.target.checked)}/></label>
    </article>})}
   </section>)}{!listed.length&&<p>Nenhum produto encontrado.</p>}</div>
  </section>}
  {photoTarget&&<div className="catalog-photo-backdrop" onClick={()=>setPhotoTarget(null)}><section className="catalog-photo-sheet" role="dialog" aria-modal="true" aria-label="Adicionar foto do produto" onClick={e=>e.stopPropagation()}>
   <div className="catalog-photo-head"><div><h2>{configs[photoTarget.id]?.photo_path?'Trocar foto':'Adicionar foto'}</h2><p>{photoTarget.name}</p></div><button type="button" className="outline" aria-label="Fechar" onClick={()=>setPhotoTarget(null)}>×</button></div>
   {cameraAvailable&&<button type="button" className="catalog-photo-choice camera" onClick={()=>cameraInput.current?.click()}><span aria-hidden="true">📷</span><div><b>Tirar foto</b><small>Abrir a câmera traseira</small></div></button>}
   <button type="button" className="catalog-photo-choice" onClick={()=>galleryInput.current?.click()}><span aria-hidden="true">▧</span><div><b>{cameraAvailable?'Escolher da galeria':'Escolher arquivo'}</b><small>Usar uma imagem existente</small></div></button>
   <input ref={cameraInput} type="file" accept="image/*" capture="environment" hidden onChange={e=>{const file=e.target.files?.[0];e.target.value='';takeSelectedPhoto(file)}}/>
   <input ref={galleryInput} type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={e=>{const file=e.target.files?.[0];e.target.value='';takeSelectedPhoto(file)}}/>
   {configs[photoTarget.id]?.photo_path&&<button type="button" className="catalog-photo-choice catalog-photo-remove" disabled={blocked} onClick={()=>{const product=photoTarget;setPhotoTarget(null);void changePhoto(product)}}><span aria-hidden="true">−</span><div><b>Remover foto</b><small>Deixar o produto sem imagem</small></div></button>}
   <button type="button" className="outline catalog-photo-cancel" onClick={()=>setPhotoTarget(null)}>Cancelar</button>
  </section></div>}
 </div>;
}
