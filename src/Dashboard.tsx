import {useEffect,useState,useId} from 'react';
import {supabase} from './supabase';

type Metric={revenue:number;profit:number;net_products:number;orders:number;counter?:number;delivery?:number};
type Rank={id:string;name:string;quantity:number;revenue:number;profit:number};
type RankMode='quantity'|'revenue'|'profit';
type Point={label:string;date:string;value:number};
type Data={start:string;end:string;previousStart:string;previousEnd:string;hourly:boolean;current:Metric;previous:Metric;series:Point[];rankings:Record<RankMode,Rank[]>};
const money=(n:number)=>Number(n).toLocaleString('pt-BR',{style:'currency',currency:'BRL'});
const decimal=(n:number)=>Number(n).toLocaleString('pt-BR',{maximumFractionDigits:1});
const percent=(n:number)=>decimal(n)+'%';
const margin=(m:Metric)=>m.net_products>0?m.profit/m.net_products*100:null;
const ticket=(m:Metric)=>m.orders>0?m.revenue/m.orders:0;
const localDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Fortaleza',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const dateLabel=(d:string)=>d.split('-').reverse().join('/');
const periods=[['hoje','Hoje'],['ontem','Ontem'],['7dias','Últimos 7 dias'],['mes','Este mês'],['custom','Personalizado']];
const icons:Record<string,string>={revenue:'R$',profit:'↗',orders:'▤',ticket:'◫',margin:'%'};
function Delta({value,previous,points=false}:{value:number|null;previous:number|null;points?:boolean}){
 if(value===null||previous===null||(!points&&previous<=0))return <small className="dash-delta neutral">Sem base comparável</small>;
 const diff=points?value-previous:(value-previous)/previous*100;
 const rounded=Math.round(diff*10)/10;
 return <small className={'dash-delta '+(rounded>0?'up':rounded<0?'down':'neutral')}>{rounded>0?'↑ +':rounded<0?'↓ −':'– '}{decimal(Math.abs(rounded))}{points?' p.p.':'%' } <span>vs. anterior</span></small>;
}
function Channels({data}:{data:Metric}){
 const [hover,setHover]=useState<'counter'|'delivery'|null>(null);
 const values={counter:Number(data.counter||0),delivery:Number(data.delivery||0)};
 const total=values.counter+values.delivery;
 const portion=total>0?values.counter/total:0;
 const active=hover?values[hover]:total;
 const circumference=2*Math.PI*72;
 return <section className="dash-panel">
  <div className="dash-panel-head"><div><h3>Vendas por canal</h3><p>Participação no faturamento</p></div></div>
  <div className="dash-channel-body">
   <svg className="dash-donut" viewBox="0 0 200 200" aria-label="Participação de Balcão e Delivery">
    <circle cx="100" cy="100" r="72" fill="none" stroke="#e6edf6" strokeWidth="26"/>
    {total>0&&<><circle cx="100" cy="100" r="72" fill="none" stroke="#13a58a" strokeWidth="26" opacity={hover==='counter'?.3:1} onMouseEnter={()=>setHover('delivery')} onMouseLeave={()=>setHover(null)}/>
     <circle cx="100" cy="100" r="72" fill="none" stroke="#245aa6" strokeWidth="26" strokeDasharray={portion*circumference+' '+circumference} transform="rotate(-90 100 100)" opacity={hover==='delivery'?.3:1} onMouseEnter={()=>setHover('counter')} onMouseLeave={()=>setHover(null)}/></>}
    <text x="100" y="91" textAnchor="middle" className="dash-donut-label">{hover?(hover==='counter'?'Balcão':'Delivery'):'Total'}</text>
    <text x="100" y="110" textAnchor="middle" className="dash-donut-value" textLength={money(active).length>13?110:undefined} lengthAdjust="spacingAndGlyphs">{money(active)}</text>
   </svg>
   <div className="dash-channel-legend">
    {(['counter','delivery'] as const).map(key=><button key={key} type="button" className="dash-channel-key" onMouseEnter={()=>setHover(key)} onMouseLeave={()=>setHover(null)} onFocus={()=>setHover(key)} onBlur={()=>setHover(null)} onClick={()=>setHover(old=>old===key?null:key)}>
     <span className={'dash-channel-dot '+key}/><span>{key==='counter'?'Balcão':'Delivery'}<strong>{money(values[key])}</strong></span><b>{percent(total>0?values[key]/total*100:0)}</b>
    </button>)}
   </div>
  </div>
 </section>;
}
function Ranking({data}:{data:Data}){
 const [mode,setMode]=useState<RankMode>('quantity');
 const items=data.rankings[mode];const max=Math.max(1,...items.map(p=>Math.abs(p[mode])));
 return <section className="dash-panel">
  <div className="dash-panel-head"><div><h3>Top 5 produtos</h3><p>Desempenho no período</p></div><select aria-label="Classificar ranking" value={mode} onChange={e=>setMode(e.target.value as RankMode)}><option value="quantity">Quantidade</option><option value="revenue">Faturamento</option><option value="profit">Lucro bruto</option></select></div>
  <div className="dash-ranking">{items.length?items.map((p,i)=><div className="dash-rank" key={p.id}>
   <div className="dash-rank-info"><span className="dash-rank-number">{i+1}</span><span className="dash-rank-name" title={p.name}>{p.name}</span><strong>{mode==='quantity'?decimal(p.quantity)+' un.':money(p[mode])}</strong></div>
   <div className="dash-rank-track"><div className={p[mode]<0?'negative':''} style={{width:Math.abs(p[mode])/max*100+'%'}}/></div>
  </div>):<div className="dash-empty">Nenhum produto vendido no período.</div>}</div>
  <p className="dash-footnote">{mode==='quantity'?'Fardos convertidos em unidades.':'Descontos distribuídos proporcionalmente pelos produtos.'}</p>
 </section>;
}
function RevenueChart({data}:{data:Data}){
 const gradient=useId().replace(/:/g,'');
 const [selected,setSelected]=useState<number|null>(null);
 const points=data.series;
 const n=points.length,W=900,H=250,left=80,right=22,top=18,bottom=38,base=H-bottom;
 const rawMax=Math.max(1,...points.map(p=>p.value));
 const scale=Math.pow(10,Math.floor(Math.log10(rawMax)));
 const max=Math.ceil(rawMax/scale*2)/2*scale;
 const x=(i:number)=>left+(n===1?(W-left-right)/2:i*(W-left-right)/Math.max(1,n-1));
 const y=(v:number)=>base-Math.max(0,v)/max*(base-top);
 const path=points.map((p,i)=>(i?'L':'M')+x(i)+' '+y(p.value)).join(' ');
 const area=n>1?'M'+x(0)+' '+base+' '+path.replace(/^M/,'L')+' L'+x(n-1)+' '+base+' Z':'';
 const active=selected===null?null:points[Math.min(selected,n-1)];
 const step=Math.max(1,Math.ceil(n/8));
 const compact=(v:number)=>v>=1000?'R$ '+decimal(v/1000)+' mil':'R$ '+decimal(v);
 return <section className="dash-panel dash-revenue">
  <div className="dash-panel-head"><div><h3>Evolução do faturamento</h3><p>{data.hourly?'Faturamento por hora':'Faturamento por dia'} · {dateLabel(data.start)} a {dateLabel(data.end)}</p></div><strong className="dash-revenue-total">{money(data.current.revenue)}</strong></div>
  <div className="dash-chart-readout" aria-live="polite">{active?<><b>{data.hourly?active.label:dateLabel(active.date.slice(0,10))}</b> · {money(active.value)}</>:<span>Selecione um ponto para consultar o valor.</span>}</div>
  <div className="dash-chart-wrap"><svg viewBox={'0 0 '+W+' '+H} role="img" aria-label="Gráfico de faturamento do período" onPointerLeave={()=>setSelected(null)}>
   <defs><linearGradient id={gradient} x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#367bd1" stopOpacity=".25"/><stop offset="100%" stopColor="#367bd1" stopOpacity=".015"/></linearGradient></defs>
   {[0,1,2,3,4].map(i=>{const v=max*i/4;return <g key={i}><line x1={left} x2={W-right} y1={y(v)} y2={y(v)} stroke="#dce6f2" strokeDasharray="4 5"/><text x={left-10} y={y(v)+4} textAnchor="end" className="dash-axis">{compact(v)}</text></g>})}
   {n>1&&<><path d={area} fill={'url(#'+gradient+')'}/><path d={path} stroke="#245aa6" strokeWidth="3" fill="none" strokeLinejoin="round" strokeLinecap="round"/></>}
   {points.map((p,i)=><g key={p.date}>
    {(i%step===0||i===n-1)&&<text x={x(i)} y={H-13} textAnchor="middle" className="dash-axis">{p.label}</text>}
    {(n<=32||selected===i)&&<circle cx={x(i)} cy={y(p.value)} r={selected===i?6:3.5} fill="#245aa6" stroke="white" strokeWidth="1.5"/>}
    <rect x={x(i)-(W-left-right)/Math.max(n,1)/2} y={top} width={(W-left-right)/Math.max(n,1)} height={base-top} fill="transparent" onPointerEnter={()=>setSelected(i)} onClick={()=>setSelected(i)}><title>{p.date}: {money(p.value)}</title></rect>
   </g>)}
   {selected!==null&&active&&<line x1={x(Math.min(selected,n-1))} x2={x(Math.min(selected,n-1))} y1={top} y2={base} stroke="#245aa6" strokeOpacity=".45" strokeDasharray="3 4" pointerEvents="none"/>}
  </svg></div>
  <label className="dash-point-picker">Consultar ponto <select value={selected===null?'':String(selected)} onChange={e=>setSelected(e.target.value===''?null:Number(e.target.value))}><option value="">Escolha data ou hora</option>{points.map((p,i)=><option key={p.date} value={i}>{data.hourly?p.label:dateLabel(p.date.slice(0,10))} — {money(p.value)}</option>)}</select></label>
 </section>;
}
export default function Dashboard({revision}:{revision:number}){
 const [period,setPeriod]=useState('hoje'),[start,setStart]=useState(localDay),[end,setEnd]=useState(localDay);
 const [data,setData]=useState<Data|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(true),[reload,setReload]=useState(0);
 useEffect(()=>{
  let cancelled=false;const controller=new AbortController();
  setData(null);setError('');
  if(period==='custom'&&(!start||!end||start>end||end>localDay())){setLoading(false);setError('Informe um intervalo válido, sem datas futuras.');return}
  setLoading(true);
  void (async()=>{try{
   const {data:result,error:failure}=await supabase.rpc('geladao_dashboard',{p_period:period,p_start:period==='custom'?start:null,p_end:period==='custom'?end:null}).abortSignal(controller.signal);
   if(failure)throw failure;
   if(!cancelled)setData(result as Data);
  }catch(e){if(!cancelled)setError(typeof e==='object'&&e!==null&&'message' in e?String(e.message):'Não foi possível carregar os indicadores.')}
  finally{if(!cancelled)setLoading(false)}})();
  return()=>{cancelled=true;controller.abort()};
 },[period,start,end,revision,reload]);
 const current=data?.current,previous=data?.previous;
 const metrics=current&&previous?[
  {id:'revenue',label:'Faturamento',value:current.revenue,old:previous.revenue,format:money},
  {id:'profit',label:'Lucro bruto',value:current.profit,old:previous.profit,format:money},
  {id:'orders',label:'Total de pedidos',value:current.orders,old:previous.orders,format:decimal},
  {id:'ticket',label:'Ticket médio',value:ticket(current),old:ticket(previous),format:money},
  {id:'margin',label:'Margem bruta média',value:margin(current),old:margin(previous),format:percent}
 ]:null;
 return <div className="dash-modern">
  <div className="dash-top"><div><h2>Visão geral</h2><p>Desempenho e rentabilidade do GELADÃO</p></div><button className="outline dash-refresh" type="button" onClick={()=>setReload(v=>v+1)} disabled={loading}>↻ Atualizar</button></div>
  <div className="dash-filters"><div className="dash-periods" role="group" aria-label="Período do dashboard">{periods.map(([key,label])=><button key={key} type="button" aria-pressed={period===key} className={period===key?'active':''} onClick={()=>setPeriod(key)}>{label}</button>)}</div>
   {period==='custom'&&<div className="dash-custom"><label>De <input type="date" value={start} max={localDay()} onChange={e=>setStart(e.target.value)}/></label><label>Até <input type="date" value={end} min={start} max={localDay()} onChange={e=>setEnd(e.target.value)}/></label></div>}
  </div>
  {loading&&<div className="dash-panel dash-empty" role="status">Carregando indicadores do período…</div>}
  {error&&<div className="dash-panel dash-error" role="alert">{error} <button className="outline" type="button" onClick={()=>setReload(v=>v+1)}>Tentar novamente</button></div>}
  {data&&metrics&&<><div className="dash-comparison">Comparação: {dateLabel(data.previousStart)} a {dateLabel(data.previousEnd)} · mesmo intervalo de tempo anterior</div>
   <div className="dash-kpis">{metrics.map(m=><article className="dash-kpi" key={m.id}>
    <span className={'dash-kpi-icon '+(m.id==='profit'||m.id==='margin'?'green':'')} aria-hidden="true">{icons[m.id]}</span>
    <span className="dash-kpi-label">{m.label}</span>
    <strong className={'dash-kpi-value '+(m.value!==null&&m.value<0?'negative':'')}>{m.value===null?'—':m.format(m.value)}</strong>
    <Delta value={m.value} previous={m.old} points={m.id==='margin'}/>
   </article>)}</div>
   <div className="dash-pair"><Channels data={data.current}/><Ranking data={data}/></div>
   <RevenueChart key={data.start+'-'+data.end+'-'+period} data={data}/>
   <p className="dash-footnote dash-method">Faturamento: vendas registradas, inclusive fiados. Lucro e margem brutos dos produtos: receita dos itens menos descontos e custo histórico, sem taxa de entrega, despesas operacionais ou tarifas. Margem = lucro bruto ÷ receita dos produtos após descontos.</p>
  </>}
 </div>;
}
