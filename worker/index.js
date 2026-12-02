// Read-only Mercado Pago API; no creation of charges or movement of money.
const SB='https://ugtypmwxptmlqabgugxv.supabase.co';
const PUB='sb_publishable_YHe5AJBEFOMIu3_3dScEww_b4fjsaZ5';
const MP='https://api.mercadopago.com';
const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const paymentId=/^[0-9]{1,30}$/;
const json=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}});
class ApiError extends Error{constructor(status,message){super(message);this.status=status}}
async function getJson(url,options,errMsg){
 const response=await fetch(url,{...options,signal:AbortSignal.timeout(8000)});
 if(!response.ok)throw new ApiError(response.status===429?429:502,errMsg);
 return response.json();
}
async function authorize(request){
 const auth=request.headers.get('Authorization')||'';
 if(!/^Bearer [A-Za-z0-9._-]+$/.test(auth))throw new ApiError(401,'Faça login novamente.');
 const headers={apikey:PUB,Authorization:auth};
 const userResponse=await fetch(SB+'/auth/v1/user',{headers,signal:AbortSignal.timeout(8000)});
 if(!userResponse.ok)throw new ApiError(401,'Sessão inválida. Faça login novamente.');
 const user=await userResponse.json();
 if(!uuid.test(user.id||''))throw new ApiError(401,'Sessão inválida.');
 const staff=await getJson(SB+'/rest/v1/staff_profiles?select=user_id,active&user_id=eq.'+user.id+'&active=eq.true',{headers},'Falha na autorização do operador.');
 if(!Array.isArray(staff)||!staff.some(s=>s.user_id===user.id&&s.active===true))throw new ApiError(403,'Operador sem autorização.');
 return {userId:user.id,headers};
}
async function rpc(name,body,auth){
 const response=await fetch(SB+'/rest/v1/rpc/'+name,{method:'POST',headers:{...auth.headers,'Content-Type':'application/json'},body:JSON.stringify(body),signal:AbortSignal.timeout(15000)});
 if(!response.ok){const e=await response.json().catch(()=>({}));throw new ApiError(409,typeof e.message==='string'?e.message.slice(0,240):'Não foi possível confirmar a venda. Confira o histórico.')}
 return response.json();
}
function validQuery(data){
 const {amountCents,startedAt,requestId}=data;
 if(!Number.isSafeInteger(amountCents)||amountCents<1||amountCents>99999999||!uuid.test(requestId||'')||!Number.isSafeInteger(startedAt)||startedAt>Date.now()+5000||startedAt<Date.now()-1800000)throw new ApiError(400,'Consulta expirada ou inválida. Confira o banco manualmente.');
 return {amountCents,startedAt,requestId:requestId.toLowerCase()};
}
function candidate(p,q,collector){
 const created=Date.parse(p.date_created||''),approved=Date.parse(p.date_approved||'');
 if(!paymentId.test(String(p.id))||String(p.collector_id)!==String(collector)||p.currency_id!=='BRL'||p.payment_method_id!=='pix'||p.status!=='approved'||p.status_detail!=='accredited'||Math.round(Number(p.transaction_amount)*100)!==q.amountCents||Number(p.transaction_amount_refunded||0)>0||(Array.isArray(p.refunds)&&p.refunds.length)||!Number.isFinite(created)||!Number.isFinite(approved)||created<q.startedAt||approved<q.startedAt||approved>Date.now()+5000)return null;
 return {id:String(p.id),amountCents:q.amountCents,approvedAt:new Date(approved).toISOString()};
}
async function sign(secret,message){
 if(!/^[0-9a-f]{64}$/i.test(secret||''))throw new ApiError(503,'Falta configurar a chave de validação Pix no servidor.');
 const bytes=Uint8Array.from(secret.match(/../g),v=>parseInt(v,16));
 const key=await crypto.subtle.importKey('raw',bytes,{name:'HMAC',hash:'SHA-256'},false,['sign']);
 return Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(message))),b=>b.toString(16).padStart(2,'0')).join('');
}
export default {
 async fetch(request,env){
  const url=new URL(request.url);
  if(!url.pathname.startsWith('/api/'))return env.ASSETS.fetch(request);
  if(!['/api/pix/search','/api/pix/confirm'].includes(url.pathname))return json({error:'Not found'},404);
  if(request.method!=='POST')return json({error:'Método não permitido'},405);
  try{
   const origin=request.headers.get('Origin');
   if(origin&&origin!==url.origin)throw new ApiError(403,'Origem inválida');
   const auth=await authorize(request);
   if(!env.MERCADO_PAGO_ACCESS_TOKEN||!env.PIX_SIGNING_KEY)throw new ApiError(503,'Integração Pix ainda não configurada.');
   const raw=await request.text();if(raw.length>40000)throw new ApiError(413,'Requisição muito grande');
   let data;try{data=JSON.parse(raw)}catch{throw new ApiError(400,'Requisição inválida')}
   if(!data||typeof data!=='object')throw new ApiError(400,'Requisição inválida');
   const q=validQuery(data);
   const headers={Authorization:'Bearer '+env.MERCADO_PAGO_ACCESS_TOKEN};
   const me=await getJson(MP+'/users/me',{headers},'Não foi possível consultar a conta Mercado Pago.');
   if(!me.id)throw new ApiError(502,'Conta Mercado Pago não identificada.');
   const searchMatches=async()=>{
    const params=new URLSearchParams({sort:'date_created',criteria:'desc',range:'date_created',begin_date:new Date(q.startedAt).toISOString(),end_date:new Date().toISOString(),limit:'100'});
    const result=await getJson(MP+'/v1/payments/search?'+params,{headers},'Consulta bancária indisponível.');
    if(!Array.isArray(result.results))throw new ApiError(502,'Resposta bancária inválida.');
    if(Number(result.paging?.total)>result.results.length)throw new ApiError(409,'Muitos recebimentos no intervalo. Confira manualmente.');
    const matches=result.results.map(p=>candidate(p,q,me.id)).filter(Boolean);
    const used=matches.length?await rpc('pix_used_ids',{p_ids:matches.map(p=>p.id)},auth):[];
    return matches.filter(p=>!used.includes(p.id));
   };
   if(url.pathname==='/api/pix/search')return json({matches:await searchMatches()});
   if(!paymentId.test(String(data.paymentId))||!data.sale||typeof data.sale!=='object'||data.sale.request_id!==q.requestId||data.sale.channel!=='balcao'||data.sale.payment_method!=='pix'||data.sale.paid!==true)throw new ApiError(400,'Venda ou pagamento inválido.');
   // Automatic association is permitted only for one still-unused matching receipt.
   // Manual selection remains available for ambiguous receipts.
   if(data.automatic===true){
    const matches=await searchMatches();
    if(matches.length!==1||matches[0].id!==String(data.paymentId))throw new ApiError(409,'Recebimento deixou de ser único. Confira o Pix e confirme manualmente.');
   }
   const payment=await getJson(MP+'/v1/payments/'+encodeURIComponent(data.paymentId),{headers},'Não foi possível reconfirmar o pagamento.');
   const verified=candidate(payment,q,me.id);
   if(!verified||verified.id!==String(data.paymentId))throw new ApiError(409,'Pix não confirmado ou incompatível com esta venda.');
   const approvedEpoch=Math.floor(Date.parse(verified.approvedAt)/1000),issuedEpoch=Math.floor(Date.now()/1000);
   const message=[auth.userId,q.requestId,verified.id,q.amountCents,approvedEpoch,issuedEpoch].join('|');
   const signature=await sign(env.PIX_SIGNING_KEY,message);
   const orderId=await rpc('save_balcao_verified_pix',{p_data:data.sale,p_payment_id:verified.id,p_amount_cents:q.amountCents,p_approved_epoch:approvedEpoch,p_issued_epoch:issuedEpoch,p_signature:signature},auth);
   return json({orderId});
  }catch(e){return json({error:e instanceof ApiError?e.message:'Consulta bancária indisponível. Confira o recebimento manualmente.'},e instanceof ApiError?e.status:503)}
 }
};
