import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {APPEARANCE_KEY,readAppearance,saveAppearance} from '../src/appearance.ts';
const source=(path)=>readFileSync(new URL('../'+path,import.meta.url),'utf8');

test('modo claro por padrão; preferências inválidas não ativam modo escuro',()=>{
 assert.equal(readAppearance({getItem:()=>null}),'light');
 assert.equal(readAppearance({getItem:()=>'invalid'}),'light');
});
test('preferência continua após reabrir o aplicativo',()=>{
 const values=new Map(),storage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
 saveAppearance('dark',storage);assert.equal(values.get(APPEARANCE_KEY),'dark');assert.equal(readAppearance(storage),'dark');
 saveAppearance('light',storage);assert.equal(readAppearance(storage),'light');
});
test('aplicativo funciona mesmo quando o armazenamento local não está disponível',()=>{
 const blocked={getItem(){throw Error('blocked')},setItem(){throw Error('blocked')}};
 assert.equal(readAppearance(blocked),'light');assert.doesNotThrow(()=>saveAppearance('dark',blocked));
});
test('a aparência escura está condicionada à escolha do usuário e a tabela usa a paleta compartilhada',()=>{
 const css=source('src/styles.css'),report=source('src/product-sales-report.css'),app=source('src/App.tsx');
 assert.match(app,/data-theme=\{appearance\}/);
 assert.match(css,/\.app\[data-theme="dark"\] \.main:has\(> \.dash-modern\)/);
 assert.doesNotMatch(css,/^\.main:has\(> \.dash-modern\)/m);
 assert.match(css,/\.app\[data-theme="light"\] \.dash-modern\{[^}]*color-scheme:light/);
 for(const name of ['head','hover','photo','total'])assert.match(report,new RegExp('background:var\\(--dash-table-'+name+'\\)'));
});
