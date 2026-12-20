export type Appearance='light'|'dark';
export const APPEARANCE_KEY='geladao.appearance';
type ThemeStorage=Pick<Storage,'getItem'|'setItem'>;
export function readAppearance(storage?:ThemeStorage):Appearance{
 try{return (storage??localStorage).getItem(APPEARANCE_KEY)==='dark'?'dark':'light'}catch{return 'light'}
}
export function saveAppearance(appearance:Appearance,storage?:ThemeStorage):void{
 try{(storage??localStorage).setItem(APPEARANCE_KEY,appearance)}catch{/* The active theme still works if storage is unavailable. */}
}
