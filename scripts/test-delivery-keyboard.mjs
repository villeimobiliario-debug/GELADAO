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
