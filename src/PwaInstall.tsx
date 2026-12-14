/// <reference types="vite/client" />
import {useEffect,useState} from 'react';
import './pwa.css';
type InstallEvent=Event&{prompt:()=>Promise<void>;userChoice:Promise<{outcome:'accepted'|'dismissed'}>};
let pending:InstallEvent|null=null;
const isPDV=!/^\/catalogo\/?$/.test(window.location.pathname);
const standalone=()=>window.matchMedia('(display-mode: standalone)').matches||Boolean((navigator as Navigator&{standalone?:boolean}).standalone);
if(isPDV){
 window.addEventListener('beforeinstallprompt',e=>{e.preventDefault();pending=e as InstallEvent;window.dispatchEvent(new Event('geladao-install-ready'))});
 window.addEventListener('appinstalled',()=>{pending=null;window.dispatchEvent(new Event('geladao-install-ready'))});
}
export function initPwa(){
 if(!isPDV)return;
 for(const [rel,href] of [['manifest','/manifest.webmanifest'],['apple-touch-icon','/icons/geladao-180.png'],['icon','/icons/geladao-192.png']]){
  if(!document.querySelector('link[rel="'+rel+'"]')){const link=document.createElement('link');link.rel=rel;link.href=href;document.head.appendChild(link)}
 }
 if(import.meta.env.PROD&&'serviceWorker' in navigator){
  void navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'}).catch(err=>console.warn('PWA: service worker indisponível',err));
 }
}
export default function PwaInstall(){
 const [installed,setInstalled]=useState(standalone),[guide,setGuide]=useState(false),[busy,setBusy]=useState(false);
 useEffect(()=>{
  const update=()=>{setInstalled(standalone());if(standalone())setGuide(false)};
  const media=window.matchMedia('(display-mode: standalone)');
  media.addEventListener('change',update);window.addEventListener('geladao-install-ready',update);window.addEventListener('appinstalled',update);
  return()=>{media.removeEventListener('change',update);window.removeEventListener('geladao-install-ready',update);window.removeEventListener('appinstalled',update)};
 },[]);
 async function install(){
  if(busy)return;
  const event=pending;
  if(!event){setGuide(true);return}
  pending=null;setBusy(true);
  try{await event.prompt();const choice=await event.userChoice;if(choice.outcome==='accepted')setGuide(false)}
  catch{setGuide(true)}finally{setBusy(false)}
 }
 if(installed)return null;
 return <><button type="button" className="outline pwa-install-button" disabled={busy} onClick={()=>void install()}>↓ Instalar app</button>
 {guide&&<div className="pwa-guide-backdrop" onClick={()=>setGuide(false)}><section className="pwa-guide" role="dialog" aria-modal="true" aria-label="Instalar GELADÃO" onClick={e=>e.stopPropagation()}>
  <div className="pwa-guide-head"><h2>Instalar GELADÃO</h2><button type="button" aria-label="Fechar" onClick={()=>setGuide(false)}>×</button></div>
  <p>Use o navegador para adicionar o PDV como aplicativo.</p>
  <b>Android / tablet</b><p>No Chrome, toque em ⋮ e escolha Instalar aplicativo ou Adicionar à tela inicial.</p>
  <b>iPhone / iPad</b><p>No Safari, toque em Compartilhar e depois Adicionar à Tela de Início. Confirme a opção de abrir como app, se aparecer.</p>
  <b>Computador</b><p>No Chrome ou Edge, use o ícone de instalação na barra de endereços ou a opção de instalar o site no menu.</p>
  <small>O sistema exige internet para vendas, pagamentos e sincronização.</small>
  <button className="primary" type="button" onClick={()=>setGuide(false)}>Entendi</button>
 </section></div>}</>;
}
