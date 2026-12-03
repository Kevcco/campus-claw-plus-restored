import test from 'node:test'
import assert from 'node:assert/strict'
import {defaultScannerCanary,upstreamHexStopwords} from './public-secret-canary.mjs'
const good=()=>Buffer.from(Array.from({length:48},(_,i)=>(i*73+41)%256))
test('DO-SC-13 default-positive canary is bounded, high entropy and outside upstream synthetic stopwords',()=>{
 const token=defaultScannerCanary(good);assert.match(token,/^sk-proj-[a-f0-9]{96}$/);assert.ok(upstreamHexStopwords.every(w=>!token.includes(w)))
})
test('DO-SC-13 reject a feed-shaped or low-entropy canary rather than weakening expected red',()=>{
 let calls=0;assert.throws(()=>defaultScannerCanary(()=>{calls++;return Buffer.from('feed'.repeat(24),'hex')}));assert.equal(calls,16)
 assert.throws(()=>defaultScannerCanary(()=>Buffer.alloc(48,1)));assert.throws(()=>defaultScannerCanary(()=>Buffer.alloc(47)))
})
test('DO-SC-13 generate one replacement only for the synthetic positive; no source/finding is filtered',()=>{
 let calls=0;const token=defaultScannerCanary(()=>++calls===1?Buffer.from('feed'.repeat(24),'hex'):good());assert.equal(calls,2);assert.equal(token,defaultScannerCanary(good))
})
