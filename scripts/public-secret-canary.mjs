import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
export const upstreamHexStopwords=Object.freeze(['000000','6fe4476ee5a1832882e326b506d14126','aaaaaa','dead','feed'])
export function defaultScannerCanary(bytes=randomBytes){
 for(let i=0;i<16;i++){
  const raw=bytes(48);assert.ok(Buffer.isBuffer(raw)&&raw.length===48)
  const text=raw.toString('hex'),counts=new Map();for(const c of text)counts.set(c,(counts.get(c)??0)+1)
  const entropy=-[...counts.values()].reduce((n,c)=>n+c/96*Math.log2(c/96),0)
  if(entropy>=3.5&&!upstreamHexStopwords.some(word=>text.includes(word)))return 'sk-proj-'+text
 }
 throw new Error('Cannot construct a bounded default-scanner positive canary')
}
