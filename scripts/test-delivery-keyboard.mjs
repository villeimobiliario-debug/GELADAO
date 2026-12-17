import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';

const app=readFileSync(new URL('../src/App.tsx',import.meta.url),'utf8');
const css=readFileSync(new URL('../src/styles.css',import.meta.url),'utf8');

test('delivery continua com acesso rápido de teclado e campo de cliente inicialmente ativo',()=>{
 assert.match(app,/id="delivery-customer-search" ref=\{deliveryCustomerRef\} autoFocus/);
 assert.match(app,/if\(e\.key==='Enter'&&!e\.ctrlKey\)\{e\.preventDefault\(\);e\.stopPropagation\(\);enterDeliveryCustomer\(\)\}/);
 assert.match(app,/setCustomerSearch\(''\);setCustomerChoiceIndex\(-1\);setDeliveryError\(''\)/);
 assert.match(app,/searchRef\.current\?\.focus\(\)/);
});
test('selecionar produto abre escolha de unidade/fardo e depois quantidade',()=>{
 assert.match(app,/function prepareDeliveryProduct\(p:Product,format\?:SaleFormat\)/);
 assert.match(app,/setDeliveryChoosingFormat\(Boolean\(p\.fardo_enabled&&!format\)\)/);
 assert.ok(app.includes("if(e.key==='1'||e.key==='2'||(e.key==='Enter'&&!e.ctrlKey))"));
 assert.match(app,/id="delivery-qty"/);
 assert.match(app,/function confirmDeliveryQuantity\(\)/);
 assert.match(app,/addProduct\(product,deliverySaleFormat,qty\)/);
 assert.match(app,/setDeliveryPendingProductId\(null\);setDeliveryQty\('1'\)/);
});
test('busca vazia segue para pagamento e Ctrl Enter mantém finalização',()=>{
 assert.match(app,/if\(!productSearch\.trim\(\)\)\{nextDeliveryPayment\(\);return\}/);
 assert.match(app,/function nextDeliveryPayment\(\)/);
 assert.match(app,/document\.getElementById\('delivery-fee'\)\?\.focus\(\)/);
 assert.match(app,/if\(e\.ctrlKey&&e\.key==='Enter'\)\{e\.preventDefault\(\);void saveSale\(\)\}/);
 assert.match(app,/ref=\{deliveryFinishRef\} data-nav type="submit"/);
 assert.match(app,/if\(e\.key==='Enter'&&!e\.ctrlKey\)/);
 assert.match(app,/if\(e\.key==='Enter'&&!e\.ctrlKey\)\{e\.preventDefault\(\);e\.stopPropagation\(\);enterDeliveryCustomer\(\)\}/);
});
test('atalhos F4 F5 F6 F8 disponíveis no Delivery',()=>{
 assert.match(app,/if\(e\.key==='F4'\)\{[\s\S]*?setDeliveryPendingProductId\(null\)/);
 assert.match(app,/if\(e\.key==='F5'\)\{[\s\S]*?setCart\(lines=>lines\.slice\(0,-1\)\)/);
 assert.match(app,/if\(e\.key==='F6'\)\{[\s\S]*?deliveryDetailsRef\.current\.open=true/);
 assert.match(app,/if\(e\.key==='F8'\)\{e\.preventDefault\(\);deliveryPaymentRef\.current\?\.focus\(\);return\}/);
});
test('sem carrinho duplicado e mantendo campos antigos de endereço/pagamento',()=>{
 const section=app.slice(app.indexOf("{saleOpen&&saleChannel==='delivery'&&"),app.indexOf("{newProduct&&",app.indexOf("{saleOpen&&saleChannel==='delivery'&&")));
 assert.equal((section.match(/className="summary order-summary delivery-order-summary"/g)||[]).length,1);
 assert.doesNotMatch(section,/className="cart sale-editable-cart"/);
 for(const key of ["street","neighborhood","house_number","complement","delivery_collection_amount","collect_on_delivery","payment_method","discount","customer_phone","customer_name","note"]){
  assert.match(section,new RegExp(key),key);
 }
 assert.match(section,/aria-label=\{'Remover '\+line\.product\.name\}/);
 assert.match(section,/onChange=\{e=>changeQty\(line\.product\.id,Number\(e\.target\.value\),line\.sale_format\)\}/);
});
test('o layout é isolado no delivery e responsivo',()=>{
 assert.match(css,/\.delivery-overlay \.delivery-workspace/);
 assert.match(css,/\.delivery-overlay \.delivery-workspace \.delivery-salegrid/);
 assert.match(css,/\.delivery-overlay \.delivery-workspace \.delivery-order-summary/);
 assert.match(css,/@media\(max-width:720px\)\{[\s\S]*?\.delivery-overlay \.delivery-dialoghead/);
});

test('nova venda Delivery permanece aberta somente após confirmação do banco',()=>{
 const save=app.slice(app.indexOf('async function saveSale('),app.indexOf('const requestId=useRef('));
 const saved=save.indexOf('if(error)throw error;\n   delete pausedSalesRef.current[saleChannel]');
 assert.ok(saved>=0);
 const reset=save.indexOf("resetSale('delivery')",saved);
 assert.ok(reset>saved);
 assert.match(save,/if\(editing\)\{[\s\S]*?setSaleOpen\(false\);setEditing\(null\);setNotice\('Alterações do pedido salvas\.'\);[\s\S]*?else\{[\s\S]*?nextDeliveryFocus\.current=true;\s*resetSale\('delivery'\)/);
 assert.match(save,/if\(settings\.auto_print&&savedId&&!editing&&\(saleChannel==='balcao'\|\|\(saleChannel==='delivery'&&!mobileDelivery\)\)\)\{[\s\S]*?\.eq\('id',savedId\)[\s\S]*?await print\(orderForReceipt as Order,true\)/);
 assert.match(app,/if\(!nextDeliveryFocus\.current\|\|busy\|\|!saleOpen\|\|saleChannel!=='delivery'/);
 assert.match(app,/const input=deliveryCustomerRef\.current;\s*if\(input&&input\.isConnected\)\{\s*input\.focus\(\);\s*nextDeliveryFocus\.current=false/);
 assert.match(app,/else if\(o\.channel==='delivery'&&deliveryCustomerRef\.current\?\.isConnected/);
});

test('F2 alterna Balcão para Delivery sem descartar a venda',()=>{
 assert.match(app,/if\(\(e\.key==='F2'\|\|e\.key==='F9'\)&&saleOpen&&saleChannel==='balcao'/);
 assert.match(app,/function switchCounterToDelivery\(\)\{[\s\S]*?openSale\('delivery'\)/);
 assert.match(app,/function openSale\(channel:[\s\S]*?if\(saleOpen\)pauseSale\(\)/);
 assert.match(app,/<kbd>F2<\/kbd> Abrir Delivery/);
 assert.doesNotMatch(app,/<kbd>F2<\/kbd> Nova venda/);
});

test('Delivery gera cupom na central, não imprime automaticamente no celular',()=>{
 assert.match(app,/localStorage\.getItem\('geladao\.delivery-print-terminal'\)/);
 assert.match(app,/if\(settings\.auto_print&&savedId&&!editing&&\(saleChannel==='balcao'\|\|\(saleChannel==='delivery'&&!mobileDelivery\)\)\)/);
 assert.match(app,/sb\.rpc\('claim_delivery_print'\)/);
 assert.match(app,/await remoteReceipt\.current\(order as Order\)/);
 assert.match(app,/sb\.rpc\('finish_delivery_print'/);
});

const mobile=readFileSync(new URL('../src/MobileDelivery.tsx',import.meta.url),'utf8');
test('Delivery mobile possui três etapas e usa o mesmo carrinho e saveSale',()=>{
 assert.match(app,/saleChannel==='delivery'&&mobileDelivery&&<MobileDelivery key=\{requestId\.current\}/);
 assert.match(app,/saleChannel==='delivery'&&!mobileDelivery&&<div className="overlay sale-overlay delivery-overlay"/);
 assert.match(app,/cart=\{cart\} setCart=\{setCart\} addProduct=\{addProduct\}/);
 assert.match(app,/onSave=\{\(\)=>saveSale\(\)\}/);
 assert.match(mobile,/p\.addProduct\(selected,format,n,p\.admin\?enteredPrice:undefined\)/);
 assert.match(mobile,/onClick=\{add\}>Adicionar/);
 assert.match(mobile,/await p\.onSave\(\)/);
 assert.match(mobile,/step==='cart'/);
 assert.match(mobile,/step==='payment'/);
 assert.match(mobile,/p\.setCart\(old=>old\.map/);
 assert.match(css,/\.mdv-footer\{display:flex/);
 assert.match(css,/\.mdv-overlay\{position:fixed/);
});

test('lista Todos ordena por popularidade e permite editar preço antes de adicionar',()=>{
 assert.match(mobile,/supabase\.rpc\('delivery_popular_products'\)/);
 assert.match(mobile,/category==='all'&&!q/);
 assert.match(mobile,/popularity\[b\.id\]/);
 assert.match(mobile,/className="mdv-unit-price"/);
 assert.match(app,/const customPrice=admin&&overridePrice!==undefined/);
 assert.match(app,/unit_price:customPrice\?\?priceFor\(p,format\)/);
});

test('Delivery desktop imprime direto com reserva do pedido e celular permanece na fila',()=>{
 assert.match(app,/saleChannel==='delivery'&&!mobileDelivery/);
 const save=app.slice(app.indexOf('async function saveSale('),app.indexOf('const requestId=useRef('));
 assert.ok(save.indexOf('await print(orderForReceipt as Order,true)')<save.indexOf('await refresh()'));
 const printer=app.slice(app.indexOf('async function print(o:Order'),app.indexOf('async function printReceipt('));
 assert.match(printer,/sb\.rpc\('claim_delivery_print',\{p_order_id:o\.id\}\)/);
 assert.match(printer,/else if\(automatic\)\{setNotice\('Cupom já processado/);
 assert.match(printer,/if\(claim\)await completeDeliveryPrint\(claim,submitted\)/);
});

test('histórico Delivery permite apagar venda diretamente, com autorização e proteção do fiado recebido',()=>{
 const section=app.slice(app.indexOf('className="delivery-history-page"'),app.indexOf("{page==='balcao'&&"));
 assert.match(section,/admin&&<button type="button" className="danger delivery-history-delete"/);
 assert.match(section,/onClick=\{\(\)=>void excludeOrders\(\[o\]\)\}>Apagar/);
 assert.match(section,/disabled=\{excludingOrders\|\|busy\|\|Boolean\(credit&&Number\(credit\.paid_amount\)>0\)\}/);
 const deletion=app.slice(app.indexOf('async function excludeOrders('),app.indexOf('function configureDeliveryPrinter('));
 assert.match(deletion,/sb\.rpc\('exclude_test_orders'/);
 assert.doesNotMatch(deletion,/window\.confirm|window\.prompt/);
});

test('central no Balcão inicia no primeiro uso desktop e sinaliza falhas sem duplicar cupons',()=>{
 assert.match(app,/!deliveryPrintConfigured&&!mobileDelivery&&staff\?\.active&&settings\.auto_print&&page==='balcao'/);
 assert.match(app,/Ativar impressão Delivery/);
 assert.match(app,/document\.addEventListener\('visibilitychange',wake\)/);
 assert.match(app,/if\(stopped\|\|running\)return/);
 assert.match(app,/printWindow\.addEventListener\('beforeprint',observe/);
 assert.match(app,/submitted=!remote\|\|lifecycleObserved/);
 assert.match(app,/await completeDeliveryPrint\(claim,submitted\)/);
});

test('históricos Balcão e Delivery exibem o lucro bruto histórico por venda',()=>{
 const start=app.indexOf('function saleGrossProfit(');
 const end=app.indexOf('function SaleProfit(',start);
 assert.ok(start>=0&&end>start);
 const body=app.slice(start,end).replace('function saleGrossProfit(o:Order):number|null','function saleGrossProfit(o)');
 const calculate=new Function(body+';return saleGrossProfit;')();
 assert.equal(calculate({subtotal:100,discount:5,cost_total:65,delivery_fee:10,total:105}),30);
 assert.equal(calculate({subtotal:20,discount:3,cost_total:19}),-2);
 assert.equal(calculate({subtotal:20,discount:0,cost_total:20}),0);
 assert.equal(calculate({subtotal:20,discount:0,cost_total:null}),null);
 assert.equal(calculate({subtotal:10.1,discount:0.2,cost_total:9.9}),0);
 const delivery=app.slice(app.indexOf('className="delivery-history-page"'),app.indexOf("{page==='balcao'&&"));
 const counter=app.slice(app.indexOf('className="card counter-history-card"'),app.indexOf("{page==='fiados'&&"));
 for(const section of [delivery,counter])assert.match(section,/<SaleProfit order=\{o\}\/>/);
 assert.match(css,/\.history-sale-profit\.positive strong/);
 assert.match(css,/\.history-sale-profit\.negative strong/);
 assert.match(css,/\.history-sale-profit\.neutral strong/);
});

test('margem por venda usa receita dos produtos após desconto, sem taxa de entrega',()=>{
 const start=app.indexOf('function saleGrossMargin(');
 const end=app.indexOf('const fmt=',start);
 assert.ok(start>=0&&end>start);
 const code=app.slice(start,end).replace('function saleGrossMargin(o:Order,profit:number|null):number|null','function saleGrossMargin(o,profit)');
 const calc=new Function(code+';return saleGrossMargin;')();
 assert.equal(calc({subtotal:100,discount:20,delivery_fee:10},20),25);
 assert.equal(calc({subtotal:100,discount:20},-8),-10);
 assert.equal(calc({subtotal:100,discount:20},0),0);
 assert.equal(calc({subtotal:100,discount:100},-20),null);
 assert.equal(calc({subtotal:100,discount:0},null),null);
 assert.match(app,/className="history-profit-margin"/);
 for(const color of ['positive','negative','neutral'])assert.ok(css.includes('.history-sale-profit.'+color+' .history-profit-margin'));
});

test('histórico de vendas inicia em Hoje e consulta a data selecionada por canal',()=>{
 const start=app.indexOf('function historyToday(');
 const end=app.indexOf('function HistoryDateFilter(',start);
 assert.ok(start>=0&&end>start);
 const code=app.slice(start,end).replace('function historyToday(now=new Date()):string','function historyToday(now=new Date())').replace('const get=(type:string)','const get=(type)').replace('function historyDayBounds(day:string)','function historyDayBounds(day)');
 const {historyToday,historyDayBounds}=new Function(code+';return {historyToday,historyDayBounds};')();
 assert.equal(historyToday(new Date('2026-12-13T02:59:59Z')),'2026-12-12');
 assert.equal(historyToday(new Date('2026-12-13T03:00:00Z')),'2026-12-13');
 assert.deepEqual(historyDayBounds('2026-12-31'),{start:'2026-12-31T00:00:00-03:00',end:'2027-01-01T00:00:00-03:00'});
 assert.deepEqual(historyDayBounds('2028-02-29'),{start:'2028-02-29T00:00:00-03:00',end:'2028-03-01T00:00:00-03:00'});
 assert.match(app,/setHistoryMode\('today'\)/);
 assert.match(app,/\.eq\('status','active'\)\.eq\('channel',page\)\.gte\('sold_at',bounds\.start\)\.lt\('sold_at',bounds\.end\)/);
 assert.match(app,/\.range\(offset,offset\+499\)/);
 assert.match(app,/className="history-date-filter"/);
 assert.match(app,/className="counter-history-tools">\{historyFilter\}/);
 assert.match(app,/className="delivery-history-tools history-filter-tools">\s*\{historyFilter\}/);
 assert.match(app,/counterHistory\.slice\(0,counterHistoryLimit\)/);
 assert.match(app,/datedHistory\.filter\(o=>o\.channel==='delivery'/);
});

test('resumo diário soma todas as vendas da data e calcula margem ponderada',()=>{
 const p=app.slice(app.indexOf('function saleGrossProfit('),app.indexOf('function SaleProfit(')).replace('function saleGrossProfit(o:Order):number|null','function saleGrossProfit(o)');
 const s=app.slice(app.indexOf('function historySalesSummary('),app.indexOf('function HistorySalesSummary(')).replace('function historySalesSummary(rows:Order[])','function historySalesSummary(rows)');
 const calc=new Function(p+s+';return historySalesSummary;')();
 assert.deepEqual(calc([{total:90,subtotal:100,discount:20,cost_total:60},{total:20,subtotal:20,discount:0,cost_total:10}]),{total:110,profit:30,margin:30});
 assert.deepEqual(calc([{total:10,subtotal:10,discount:0,cost_total:12}]),{total:10,profit:-2,margin:-20});
 assert.deepEqual(calc([]),{total:0,profit:0,margin:null});
 assert.deepEqual(calc([{total:10,subtotal:10,discount:0,cost_total:null}]),{total:10,profit:null,margin:null});
 assert.match(app,/<HistorySalesSummary rows=\{datedHistory\} day=\{historyDate\}/);
 assert.match(app,/<HistorySalesSummary rows=\{counterHistory\} day=\{historyDate\}/);
 assert.match(css,/\.history-summary-metric\.positive strong/);
 assert.match(css,/\.history-summary-metric\.negative strong/);
});

test('catálogo oferece captura traseira nativa e seleção de galeria separadas',()=>{
 const catalog=readFileSync(new URL('../src/CatalogAdmin.tsx',import.meta.url),'utf8');
 const styles=readFileSync(new URL('../src/catalog.css',import.meta.url),'utf8');
 assert.match(catalog,/ref=\{cameraInput\} type="file" accept="image\/\*" capture="environment"/);
 assert.match(catalog,/ref=\{galleryInput\} type="file" accept="image\/jpeg,image\/png,image\/webp,image\/gif" hidden/);
 assert.match(catalog,/onClick=\{\(\)=>cameraInput.current\?\.click\(\)\}/);
 assert.match(catalog,/onClick=\{\(\)=>galleryInput.current\?\.click\(\)\}/);
 assert.match(catalog,/void changePhoto\(product,file\)/);
 assert.match(catalog,/resizePhoto\(file\)/);
 assert.match(styles,/\.catalog-photo-sheet/);
});

test('gerenciamento do catálogo agrupa categorias e concentra ações de foto na miniatura',()=>{
 const catalog=readFileSync(new URL('../src/CatalogAdmin.tsx',import.meta.url),'utf8');
 const styles=readFileSync(new URL('../src/catalog.css',import.meta.url),'utf8');
 const code=catalog.slice(catalog.indexOf('function groupCatalogProducts('),catalog.indexOf('function AdminProductPhoto('))
  .replace('products:Product[],categories:Cat[]','products,categories')
  .replace('new Map<string,{key:string;name:string;items:Product[]}>()','new Map()')
  .replace('groups.get(key)!.items','groups.get(key).items');
 const group=new Function(code+';return groupCatalogProducts;')();
 const result=group([{id:'1',category_id:2,name:'Z'},{id:'2',category_id:1,name:'B'},{id:'3',category_id:1,name:'A'},{id:'4',category_id:null,name:'Outro'}],[{id:1,name:'Água'},{id:2,name:'Cerveja'}]);
 assert.deepEqual(result.map(g=>[g.name,g.items.map(p=>p.name)]),[['Água',['A','B']],['Cerveja',['Z']],['Sem categoria',['Outro']]]);
 assert.match(catalog,/grouped.map\(group=>/);
 assert.match(catalog,/<AdminProductPhoto path=\{cfg\?\.photo_path\}/);
 assert.match(catalog,/<circle cx="12" cy="12" r="9"\/><path d="M8 12h8"\/>/);
 assert.match(catalog,/aria-label=\{'Exibir '\+p.name\+' no catálogo'\}/);
 assert.doesNotMatch(catalog,/className="catalog-admin-photo-actions"/);
 assert.match(catalog,/catalog-photo-choice catalog-photo-remove/);
 assert.match(styles,/\.catalog-admin-list\.compact \.catalog-admin-row/);
});

test('miniaturas do catálogo carregam diretamente e exibem estado de carregamento ou fallback',()=>{
 const catalog=readFileSync(new URL('../src/CatalogAdmin.tsx',import.meta.url),'utf8');
 const styles=readFileSync(new URL('../src/catalog.css',import.meta.url),'utf8');
 const photo=catalog.slice(catalog.indexOf('function AdminProductPhoto('),catalog.indexOf('export default function CatalogAdmin'));
 assert.match(photo,/loading="eager"/);
 assert.match(photo,/width=\{46\} height=\{46\}/);
 assert.match(photo,/onLoad=\{\(\)=>update\('loaded'\)\}/);
 assert.match(photo,/onError=\{\(\)=>update\('failed'\)\}/);
 assert.match(photo,/state.attempt>=2/);
 assert.match(photo,/catalog-photo-spinner/);
 assert.match(styles,/\.catalog-admin-thumbnail>img\{position:absolute;inset:0;width:46px;height:46px/);
 assert.match(styles,/\.catalog-admin-thumbnail>img\.loaded\{opacity:1;visibility:visible\}/);
});

test('catálogo público amplia somente fotos existentes e fecha sem alterar carrinho',()=>{
 const catalog=readFileSync(new URL('../src/PublicCatalog.tsx',import.meta.url),'utf8');
 const styles=readFileSync(new URL('../src/catalog.css',import.meta.url),'utf8');
 const viewer=catalog.slice(catalog.indexOf('function CatalogPhotoViewer('),catalog.indexOf('async function fetchCatalog('));
 assert.match(catalog,/hasPhoto&&onExpand\?<button/);
 assert.match(catalog,/setPreviewPhoto\(\{path:p.photo_path,name:p.name\}\)/);
 assert.match(catalog,/<CatalogPhotoViewer photo=\{previewPhoto\} onClose=\{\(\)=>setPreviewPhoto\(null\)\}/);
 assert.match(viewer,/dialog.showModal\(\)/);
 assert.match(viewer,/onCancel=\{e=>\{e.preventDefault\(\);onClose\(\)\}\}/);
 assert.match(viewer,/e.target===e.currentTarget/);
 assert.match(viewer,/Voltar ao catálogo/);
 assert.match(viewer,/active\?\.focus\(\{preventScroll:true\}\)/);
 assert.doesNotMatch(viewer,/setCart|location.href|scrollTo\(/);
 assert.match(styles,/\.catalog-viewer-media img\{[^}]*object-fit:contain/);
});

test('históricos permitem corrigir a data sem refazer a venda',()=>{
 assert.match(app,/function SaleDateEditor\(/);
 assert.match(app,/type="date" required max=\{historyToday\(\)\}/);
 assert.equal((app.match(/onClick=\{\(\)=>openHistoryEdit\(o\)\}/g)||[]).length,2);
 const save=app.slice(app.indexOf('async function saveHistoryDate('),app.indexOf('async function editSale('));
 assert.match(save,/sb.rpc\('change_order_sale_date',\{p_order_id:order.id,p_expected_version:order.version,p_sale_date:day\}\)/);
 assert.doesNotMatch(save,/save_order|save_balcao_checkout|print\(/);
 assert.match(save,/setHistoryCustomDate\(day\)/);
 assert.match(save,/setDashboardRevision/);
 assert.match(app,/Editar produtos e pagamento/);
 assert.match(css,/\.sale-date-editor::backdrop/);
 const sql=readFileSync(new URL('../supabase/change_order_sale_date.sql',import.meta.url),'utf8');
 assert.match(sql,/not private.is_staff\(\)/);
 assert.match(sql,/p_expected_version<>v_order.version/);
 assert.match(sql,/update public.orders set sold_at=v_sold_at,updated_at=now\(\),updated_by=v_actor,version=version\+1/);
 assert.match(sql,/insert into public.order_events/);
 assert.doesNotMatch(sql,/update public.products|delete from public.order_items|update public.order_payments/);
});

test('checkout de balcão editado informa somente a diferença e registra o total atualizado',()=>{
 const dialog=app.slice(app.indexOf('function CounterCheckoutDialog('),app.indexOf('function SaleDateEditor('));
 assert.match(dialog,/const differenceCents=totalCents-previousPaidCents/);
 assert.match(dialog,/Diferença a receber/);
 assert.match(dialog,/Não cobre novamente o valor já recebido/);
 assert.match(dialog,/if\(editingOrder\)\{setStage\('confirm'\);return\}/);
 assert.match(dialog,/splitMethod==='pix'&&!editingOrder&&<PixCodePanel/);
 assert.match(app,/allowBankPix=\{!editing\} editingOrder=\{editing\}/);
 assert.match(app,/Alterações da venda #/);
 assert.match(app,/p_order_id:editing\?\.id\|\|null,p_expected_version:editing\?\.version\|\|null/);
 assert.match(css,/\.counter-pay-edit-summary\{/);
});
test('histórico do balcão oferece exclusão administrativa por venda com proteção do fiado',()=>{
 const history=app.slice(app.indexOf("{page==='balcao'&&<>"),app.indexOf("{page==='fiados'&&",app.indexOf("{page==='balcao'&&<>")));
 assert.match(history,/aria-label=\{'Excluir venda '\+o.order_number\}/);
 assert.match(history,/onClick=\{\(\)=>void excludeOrders\(\[o\]\)\}>Excluir/);
 assert.match(history,/admin&&<button type="button" className="danger"/);
 assert.match(history,/creditBalances.some\(c=>c.order_id===o.id&&Number\(c.paid_amount\)>0\)/);
});
test('alteração do total pago é autorizada apenas no checkout reconciliado do balcão',()=>{
 const sql=readFileSync(new URL('../supabase/allow_reconciled_paid_counter_order_edits.sql',import.meta.url),'utf8');
 assert.match(sql,/private\.save_order_internal\(p_data,p_order_id,p_expected_version,false\)/);
 assert.match(sql,/private\.save_order_internal\(p_data,p_order_id,p_expected_version,true\)/);
 assert.match(sql,/and not \(coalesce\(p_reconciled_balcao,false\) and v_channel='balcao'\)/);
 assert.match(sql,/if v_sum <> v_order.total then/);
 assert.match(sql,/revoke all on function private\.save_order_internal\(jsonb,uuid,integer,boolean\) from public,anon,authenticated,service_role/);
});

test('Balcão e Delivery preservam a ordem de inclusão, inclusive ao repetir um produto',()=>{
 const callback=(name,next)=>{
  const block=app.slice(app.indexOf(name),app.indexOf(next,app.indexOf(name)));
  const from=block.indexOf('setCart(lines=>{')+'setCart('.length;
  return block.slice(from,block.indexOf('\n  });',from))+'}';
 };
 const counter=new Function('p','format','qty','unitPrice','return ('+callback('function addCounterProduct(', 'const subtotal=')+')');
 const delivery=new Function('p','format','quantity','customPrice','priceFor','return ('+callback('function addProduct(', 'function prepareDeliveryProduct(')+')');
 const products=[{id:'z',name:'Z',units_per_fardo:6},{id:'a',name:'A',units_per_fardo:6},{id:'m',name:'M',units_per_fardo:6}];
 for(const add of [
  (lines,p,format)=>counter(p,format,1,2)(lines),
  (lines,p,format)=>delivery(p,format,1,undefined,()=>2)(lines)
 ]){
  let lines=[];
  for(const p of products)lines=add(lines,p,'unidade');
  lines=add(lines,products[0],'unidade');
  lines=add(lines,products[0],'fardo');
  assert.deepEqual(lines.map(l=>[l.product.id,l.sale_format,l.quantity]),[['z','unidade',2],['a','unidade',1],['m','unidade',1],['z','fardo',1]]);
 }
 assert.match(app,/<tbody>\{cart.map\(line=>/);
 assert.match(app,/\{cart.map\(line=><div className="delivery-summary-line"/);
 const mobile=readFileSync(new URL('../src/MobileDelivery.tsx',import.meta.url),'utf8');
 assert.match(mobile,/p.cart.map\(l=><div className="mdv-cart-line"/);
});
test('sequência dos itens é persistida e consultada explicitamente na edição e no cupom',()=>{
 const sql=readFileSync(new URL('../supabase/order_item_launch_sequence.sql',import.meta.url),'utf8');
 assert.match(sql,/add column item_position integer/);
 assert.match(sql,/unique \(order_id,item_position\)/);
 assert.match(sql,/with ordinality as item\(value,ordinality\)/);
 assert.match(sql,/order by item.ordinality/);
 assert.match(sql,/v_format,v_factor,v_item_position/);
 const ordered=".order('item_position',{ascending:true,nullsFirst:false}).order('id',{ascending:true})";
 const edit=app.slice(app.indexOf('async function editSale('),app.indexOf('function addProduct('));
 const receipt=app.slice(app.indexOf('async function printReceipt('),app.indexOf('remoteReceipt.current='));
 assert.ok(edit.includes("sb.from('order_items').select('*').eq('order_id',o.id)"+ordered));
 assert.ok(receipt.includes("sb.from('order_items').select('*').eq('order_id',o.id)"+ordered));
 assert.match(receipt,/escapeHtml\(settings.store_phone\|\|''\)/);
 assert.match(sql,/store_phone='\(85\) 99176-0621'/);
});
