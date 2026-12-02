/** Preço de um item de Balcão: texto em reais sem botões ou máscara intrusiva. */
export function formatCounterPrice(value:number):string{
 return Number.isFinite(value)?value.toFixed(2).replace('.',','):'0,00';
}

/** Aceita vírgula ou ponto e impede valores negativos, quebrados ou com mais de 2 centavos. */
export function parseCounterPrice(value:string):number|null{
 const raw=value.trim();
 if(!/^\d{1,6}(?:[.,]\d{1,2})?$/.test(raw))return null;
 const price=Number(raw.replace(',','.'));
 if(!Number.isFinite(price)||price<0||price>999999)return null;
 return Math.round(price*100)/100;
}
