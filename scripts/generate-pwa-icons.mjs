import {mkdirSync,writeFileSync} from 'node:fs';
import {deflateSync} from 'node:zlib';
import {fileURLToPath} from 'node:url';
const out=fileURLToPath(new URL('../public/icons/',import.meta.url));
mkdirSync(out,{recursive:true});
const table=Uint32Array.from({length:256},(_,n)=>{let c=n;for(let k=0;k<8;k++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0});
function chunk(name,data){
 const type=Buffer.from(name),payload=Buffer.concat([type,data]);
 let crc=0xffffffff;for(const b of payload)crc=table[(crc^b)&255]^(crc>>>8);
 const len=Buffer.alloc(4),tail=Buffer.alloc(4);len.writeUInt32BE(data.length);tail.writeUInt32BE((crc^0xffffffff)>>>0);
 return Buffer.concat([len,payload,tail]);
}
// Same navy, blue and white identity used in the PDV sidebar. Supersampling smooths the G.
function color(x,y){
 const bg=[16,31,59],blue=[37,99,235],white=[255,255,255];
 const dx=Math.max(Math.abs(x-.5)-.23,0),dy=Math.max(Math.abs(y-.5)-.23,0);
 if(dx*dx+dy*dy>.10*.10)return bg;
 const px=x-.50,py=y-.50,r=Math.hypot(px,py),angle=Math.atan2(py,px);
 const ring=r>=.155&&r<=.216&&!(angle>-.72&&angle<.12);
 const bar=x>=.50&&x<=.716&&y>=.488&&y<=.548;
 const stem=x>=.656&&x<=.716&&y>=.52&&y<=.617;
 return ring||bar||stem?white:blue;
}
for(const size of [180,192,512]){
 const raw=Buffer.alloc(size*(size*3+1));
 for(let y=0;y<size;y++)for(let x=0;x<size;x++){
  let rgb=[0,0,0];for(let a=0;a<4;a++)for(let b=0;b<4;b++){const c=color((x+(a+.5)/4)/size,(y+(b+.5)/4)/size);for(let i=0;i<3;i++)rgb[i]+=c[i]}
  for(let i=0;i<3;i++)raw[y*(size*3+1)+1+x*3+i]=Math.round(rgb[i]/16);
 }
 const header=Buffer.alloc(13);header.writeUInt32BE(size,0);header.writeUInt32BE(size,4);header[8]=8;header[9]=2;
 const png=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk('IHDR',header),chunk('IDAT',deflateSync(raw)),chunk('IEND',Buffer.alloc(0))]);
 writeFileSync(out+'/geladao-'+size+'.png',png);
}
