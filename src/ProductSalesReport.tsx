import {useEffect,useState} from 'react';
import {supabase} from './supabase';
import {catalogPhoto,money} from './PublicCatalog';
import './product-sales-report.css';

type Totals={products:number;quantity:number;revenue:number;profit:number};
type ProductRow={id:string;name:string;quantity:number;revenue:number;profit:number;photo_path:string|null};
type Report={start:string;end:string;totals:Totals;products:ProductRow[]};
const periods=[['hoje','Hoje'],['ontem','Ontem'],['7dias','Últimos 7 dias'],['mes','Este mês'],['custom','Personalizado']];
const today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dateLabel=(d:string)=>d.split('-').reverse().join('/');
const number=(n:number)=>Number(n).toLocaleString('pt-BR',{maximumFractionDigits:3});
const margin=(profit:number,revenue:number)=>revenue>0?profit/revenue*100:null;
const percentage=(n:number|null)=>n===null?'—':n.toLocaleString('pt-BR',{minimumFractionDigits:2,maximumFractionDigits:2})+'%';
const tone=(n:number|null)=>n===null||n===0?'neutral':n>0?'positive':'negative';

function ProductPhoto({path}:{path:string|null}){
 const url=catalogPhoto(path);
 const [failed,setFailed]=useState(false);
 return <span className="psr-photo">
  {url&&!failed?<img src={url} alt="" loading="lazy" decoding="async" onError={()=>setFailed(true)}/>:<svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="3"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-5-5L5 21"/></svg>}
 </span>;
}

export default function ProductSalesReport({revision}:{revision:number}){
 const [period,setPeriod]=useState('hoje'),[start,setStart]=useState(today),[end,setEnd]=useState(today);
 const [data,setData]=useState<Report|null>(null),[loading,setLoading]=useState(true),[error,setError]=useState(''),[reload,setReload]=useState(0);
 useEffect(()=>{
  const controller=new AbortController();let cancelled=false;
  setData(null);setError('');
  if(period==='custom'&&(!start||!end||start>end||end>today())){setLoading(false);setError('Informe um intervalo válido, sem datas futuras.');return;}
  setLoading(true);
  void(async()=>{
   try{
    const {data:result,error:failure}=await supabase.rpc('geladao_product_sales_report',{p_period:period,p_start:period==='custom'?start:null,p_end:period==='custom'?end:null}).abortSignal(controller.signal);
    if(failure)throw failure;
    if(!cancelled)setData(result as Report);
   }catch(e){
    if(!cancelled)setError(typeof e==='object'&&e!==null&&'message' in e?String(e.message):'Não foi possível carregar o relatório.');
   }finally{if(!cancelled)setLoading(false);}
  })();
  return()=>{cancelled=true;controller.abort();};
 },[period,start,end,revision,reload]);
 const totals=data?.totals;
 return <div className="dash-modern product-sales-report">
  <div className="dash-top"><div><h2>Produtos vendidos</h2><p>Vendas de Balcão e Delivery</p></div><button type="button" className="outline dash-refresh" disabled={loading} onClick={()=>setReload(v=>v+1)}>↻ Atualizar</button></div>
  <div className="dash-filters">
   <div className="dash-periods" role="group" aria-label="Período do relatório">
    {periods.map(([key,label])=><button key={key} type="button" aria-pressed={period===key} className={period===key?'active':''} onClick={()=>setPeriod(key)}>{label}</button>)}
   </div>
   {period==='custom'&&<div className="dash-custom"><label>De <input type="date" value={start} max={today()} onChange={e=>setStart(e.target.value)}/></label><label>Até <input type="date" value={end} min={start} max={today()} onChange={e=>setEnd(e.target.value)}/></label></div>}
  </div>
  {loading&&<div className="dash-panel dash-empty" role="status">Carregando vendas do período…</div>}
  {error&&<div className="dash-panel dash-error" role="alert">{error} <button type="button" className="outline" onClick={()=>setReload(v=>v+1)}>Tentar novamente</button></div>}
  {data&&totals&&<>
   <div className="psr-period">{dateLabel(data.start)} a {dateLabel(data.end)}</div>
   <div className="dash-kpis psr-kpis">
    {[
     {label:'Produtos vendidos',value:number(totals.products),style:''},
     {label:'Quantidade vendida',value:number(totals.quantity),style:''},
     {label:'Venda total',value:money(totals.revenue),style:''},
     {label:'Lucro total',value:money(totals.profit),style:tone(totals.profit)}
    ].map(m=><article className="dash-kpi" key={m.label}><span className="dash-kpi-label">{m.label}</span><strong className={'dash-kpi-value '+m.style}>{m.value}</strong></article>)}
   </div>
   <section className="dash-panel psr-panel">
    <div className="dash-panel-head"><div><h3>Relatório por produto</h3><p>Ordenado pela maior quantidade vendida</p></div><span className="psr-count">{data.products.length} produtos</span></div>
    {data.products.length>0?<div className="psr-scroll"><table className="psr-table" aria-label="Relatório de vendas por produto">
     <thead><tr><th scope="col">Produto</th><th scope="col" aria-sort="descending">Qtd. vendida ↓</th><th scope="col">Lucro unit. médio</th><th scope="col">Venda total</th><th scope="col">Lucro total</th><th scope="col">Margem de lucro</th></tr></thead>
     <tbody>{data.products.map(p=>{
      const m=margin(p.profit,p.revenue),avg=p.quantity>0?p.profit/p.quantity:null;
      return <tr key={p.id}>
       <th scope="row"><div className="psr-item"><ProductPhoto key={p.photo_path??''} path={p.photo_path}/><span>{p.name}</span></div></th>
       <td data-label="Qtd. vendida">{number(p.quantity)}</td>
       <td data-label="Lucro unit. médio" className={tone(avg)}>{avg===null?'—':money(avg)}</td>
       <td data-label="Venda total">{money(p.revenue)}</td>
       <td data-label="Lucro total" className={tone(p.profit)}>{money(p.profit)}</td>
       <td data-label="Margem de lucro" className={tone(m)}>{percentage(m)}</td>
      </tr>;
     })}</tbody>
     <tfoot><tr><th scope="row">Total geral</th><td data-label="Qtd. vendida">{number(totals.quantity)}</td><td data-label="Lucro unit. médio">—</td><td data-label="Venda total">{money(totals.revenue)}</td><td data-label="Lucro total" className={tone(totals.profit)}>{money(totals.profit)}</td><td data-label="Margem de lucro" className={tone(margin(totals.profit,totals.revenue))}>{percentage(margin(totals.profit,totals.revenue))}</td></tr></tfoot>
    </table></div>:<div className="dash-empty">Nenhum produto vendido neste período.</div>}
   </section>
   <p className="dash-footnote dash-method">Vendas registradas, inclusive fiados, sem vendas canceladas ou excluídas. Fardos convertidos em unidades. Valores dos produtos após descontos, sem taxa de entrega, tarifas ou despesas operacionais. Lucro bruto calculado pelo custo registrado na venda; margem = lucro ÷ venda total.</p>
  </>}
 </div>;
}
