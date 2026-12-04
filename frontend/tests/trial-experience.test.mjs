import test from 'node:test'
import assert from 'node:assert/strict'
import {build} from '../node_modules/esbuild/lib/main.js'
import {mkdir,rm} from 'node:fs/promises'
import {pathToFileURL} from 'node:url'
import path from 'node:path'
import {normalizeMath} from '../src/learning/math.ts'
const folder=path.resolve('output/trial-component-tests-'+process.pid)
await mkdir(folder,{recursive:true})
await build({stdin:{contents:`import React from 'react';import{renderToStaticMarkup}from'react-dom/server';import{Answer}from'./src/learning/Answer';import{Pager}from'./src/assignments/Pages';export const answer=text=>renderToStaticMarkup(React.createElement(Answer,{text}));export const pager=(total,page=1)=>renderToStaticMarkup(React.createElement(Pager,{data:{total,page,page_size:20,items:[]},busy:false,change:()=>{}}));`,resolveDir:path.resolve('frontend'),loader:'tsx'},bundle:true,platform:'node',format:'esm',jsx:'automatic',outfile:path.join(folder,'render.mjs'),loader:{'.css':'empty'},external:['react','react-dom/server']})
// Resolve React from frontend for this isolated generated bundle.
// ESM external packages are instead provided via a colocated node_modules link.
const {symlink}=await import('node:fs/promises')
await symlink(path.resolve('frontend/node_modules'),path.join(folder,'node_modules'),'junction')
const {answer,pager}=await import(pathToFileURL(path.join(folder,'render.mjs')).href)
test.after(async()=>{await rm(folder,{recursive:true,force:true})})
test('CTE math delimiters, broken model line and streamed fragments',()=>{
 for(const text of [String.raw`\(x=-2\)`,String.raw`\[x=-\frac{8}{4}=-2\]`,'$x=-2$','$$x=-2$$',String.raw`x=-\frac{8}{2\times2}=-\frac{8}{4}=-2 ]`]) assert.match(answer(text),/class="katex"/)
 assert.doesNotMatch(answer(String.raw`\[x=\frac{8}`),/class="katex"/)
 for(const literal of [String.raw`\(x\)`,String.raw`\[x\]`]){
  for(const code of ['`'+literal+'`','```tex\n'+literal+'\n```']){assert.equal(normalizeMath(code),code);assert.doesNotMatch(answer(code),/class="katex"/)}
 }
})
test('CTE rendering does not enable HTML, JavaScript links or trusted TeX commands',()=>{
 const html=answer(String.raw`<img src=x onerror=alert(1)> $\href{javascript:alert(1)}{click}$ $\htmlClass{danger}{x}$`)
 assert.doesNotMatch(html,/<img|href="javascript:|class="danger"/)
 assert.match(html,/&lt;img/)
})

test('CTE renders inline and display formulas alongside ordinary Markdown',()=>{
 const html=answer('由 $a^2+b^2=c^2$ 得到：\n\n$$\nc=5\n$$\n\n[阅读讲义](https://example.com/notes)')
 assert.equal((html.match(/class="katex"/g)??[]).length,2)
 assert.match(html,/class="katex-display"/)
 assert.match(html,/<a href="https:\/\/example\.com\/notes"[^>]*>阅读讲义<\/a>/)
})
test('CTE page count explains single-page controls and preserves multi-page boundaries',()=>{
 assert.equal(pager(0),'')
 for(const n of [6,20]){assert.match(pager(n),/第 1 页 · 共 1 页/);assert.doesNotMatch(pager(n),/<button/)}
 assert.match(pager(21),/第 1 页 · 共 2 页/)
 assert.match(pager(41,3),/第 3 页 · 共 3 页/)
 assert.equal((pager(41,2).match(/disabled/g)||[]).length,0)
 assert.equal((pager(41,3).match(/disabled/g)||[]).length,1)
})
