import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {runSequence} from './gate-runner.mjs'

// Keep npm for hooks, shell syntax, builds and unknown commands. Only the
// literal Node commands and plain npm-run references in check scripts expand.
export function expandCheckCommands(name,scripts,npmPath,seen=[]) {
  assert.ok(typeof scripts[name]==='string'&&!seen.includes(name),'Unknown or recursive check script')
  const fallback=()=>[{command:process.execPath,args:[npmPath,'run',name]}]
  if(!name.startsWith('check:')||scripts['pre'+name]||scripts['post'+name])return fallback()
  const parts=scripts[name].split(' && '),commands=[]
  for(const part of parts) {
    if(/^node(?: [A-Za-z0-9_./:=@-]+)+$/.test(part))commands.push({command:process.execPath,args:part.split(' ').slice(1)})
    else if(/^npm run [a-z0-9:-]+$/.test(part))commands.push(...expandCheckCommands(part.slice(8),scripts,npmPath,[...seen,name]))
    else return fallback()
  }
  return commands
}
export function checkStep(name,timeoutMs,scripts=JSON.parse(readFileSync('package.json')).scripts) {
  assert.ok(process.env.npm_execpath)
  const commands=expandCheckCommands(name,scripts,process.env.npm_execpath)
  return {name,timeoutMs,...(commands.length===1?commands[0]:
    {command:process.execPath,args:[fileURLToPath(import.meta.url),name]})}
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)) {
  assert.equal(process.argv.length,3);assert.ok(process.env.npm_execpath)
  const commands=expandCheckCommands(process.argv[2],JSON.parse(readFileSync('package.json')).scripts,process.env.npm_execpath)
  const controller=new AbortController(),cancel=()=>controller.abort()
  process.on('SIGINT',cancel);process.on('SIGTERM',cancel)
  try {
    const result=await runSequence(commands.map((command,i)=>({...command,name:process.argv[2]+'/'+i,timeoutMs:600000})),{signal:controller.signal})
    process.exitCode=result.exitCode
  } finally {process.off('SIGINT',cancel);process.off('SIGTERM',cancel)}
}
