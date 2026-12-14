// Network-only PDV: never cache sales, authentication, PIX, customer or API data.
self.addEventListener('install',()=>{self.skipWaiting()});
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
const offlineHtml='<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="theme-color" content="#101f3b"><title>GELADÃO — Sem conexão</title><style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#101f3b;color:white;font:16px system-ui,sans-serif}main{max-width:340px;padding:24px;text-align:center}h1{font-size:28px}p{line-height:1.5;color:#dce8f9}a{display:inline-block;background:#2563eb;color:white;padding:12px 20px;border-radius:10px;text-decoration:none;font-weight:700}</style></head><body><main><h1>GELADÃO</h1><h2>Sem conexão</h2><p>Conecte-se à internet para acessar o sistema. Nenhuma venda ou pagamento é registrado offline.</p><a href="/">Tentar novamente</a></main></body></html>';
self.addEventListener('fetch',event=>{
 const r=event.request,u=new URL(r.url);
 if(r.method!=='GET'||r.mode!=='navigate'||u.origin!==self.location.origin||u.pathname!=='/')return;
 event.respondWith(fetch(r).catch(()=>new Response(offlineHtml,{headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'},status:503})));
});
