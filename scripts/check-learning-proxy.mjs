import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { verificationSubnets } from './verification-subnets.mjs'

const { nginxImage, nodeImage } = JSON.parse(readFileSync('scripts/toolchain.json', 'utf8'))
const id = 'campus-learning-proxy-' + randomBytes(6).toString('hex')
const label = 'campus.learning.proxy=' + id
const output = resolve('output')
mkdirSync(output, { recursive: true })
const dir = mkdtempSync(resolve(output, 'learning-proxy-'))
const network = id, backend = id + '-backend', proxy = id + '-nginx'
const owned = []
let networkCreated = false

function execute(command, args, timeout = 40000) {
  const result = spawnSync(command, args, { timeout, encoding: 'utf8', windowsHide: true })
  assert.equal(result.status, 0, (result.stdout + result.stderr).trim())
  return result.stdout.trim()
}
const docker = (args, timeout) => execute('docker', args, timeout)
const bind = (source, destination) => 'type=bind,source=' + resolve(source) + ',target=' + destination + ',readonly'

try {
  const config = resolve(dir,'request.cnf')
  writeFileSync(config,'[req]\ndistinguished_name=req_distinguished_name\n[req_distinguished_name]\n')
  execute('openssl', ['req','-config',config,'-x509','-nodes','-newkey','rsa:2048','-days','1','-subj','/CN=proxy',
    '-addext','subjectAltName=DNS:proxy','-keyout',resolve(dir,'key.pem'),'-out',resolve(dir,'cert.pem')])
  const ids = docker(['network','ls','-q']).split(/\s+/).filter(Boolean)
  const inventory = docker(['network','inspect','--format','{{range .IPAM.Config}}{{.Subnet}} {{end}}',...ids])
  const [subnet] = verificationSubnets([...inventory.matchAll(/\d+\.\d+\.\d+\.\d+\/\d+/g)].map(m=>m[0]), 1)
  docker(['network','create','--internal','--label',label,'--subnet',subnet,network])
  networkCreated = true
  const server = `require('node:http').createServer((req,res)=>{
    const body=()=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify({path:req.url,proto:req.headers['x-forwarded-proto']}))}
    if(req.url==='/health') return body()
    req.resume();setTimeout(body,12300)
  }).listen(18080,'0.0.0.0')`
  docker(['run','-d','--name',backend,'--label',label,'--network',network,'--network-alias','backend',nodeImage,'node','-e',server])
  owned.push(backend)
  docker(['run','-d','--name',proxy,'--label',label,'--network',network,'--network-alias','proxy',
    '-e','IDENTITY_HTTPS_HOST=proxy','-e','HTTP_PORT=18080','-e','NGINX_ENVSUBST_OUTPUT_DIR=/etc/nginx',
    '-e','NGINX_ENVSUBST_FILTER=^(IDENTITY_HTTPS_HOST|HTTP_PORT)$',
    '--mount',bind('deploy/identity/learning-nginx.conf.template','/etc/nginx/templates/nginx.conf.template'),
    '--mount',bind('deploy/identity/production-proxy.conf.template','/etc/nginx/templates/identity-proxy.conf.template'),
    '--mount',bind(resolve(dir,'cert.pem'),'/run/https/cert.pem'),
    '--mount',bind(resolve(dir,'key.pem'),'/run/https/key.pem'),nginxImage])
  owned.push(proxy)
  const client = `const assert=require('node:assert/strict'),https=require('node:https'),fs=require('node:fs');
  const ca=fs.readFileSync('/fixture/ca.pem'), paths=[
    '/api/v1/conversations/1/skills/guided-solving',
    '/api/v1/submissions/1/grade/publications/2/mistakes/1/explanation',
    '/api/v1/document-search'];
  const request=path=>new Promise((resolve,reject)=>{
    const method=path.includes('/skills/')||path.endsWith('/explanation')?'POST':'GET';
    const req=https.request({hostname:'proxy',port:443,path,ca,method,timeout:22000},res=>{
      let text='';res.setEncoding('utf8');res.on('data',part=>text+=part);res.on('end',()=>resolve({status:res.statusCode,text}));
    });req.on('error',reject);req.on('timeout',()=>req.destroy(new Error('fixture request timed out')));req.end();
  });
  (async()=>{let ready=false;
    for(let i=0;i<12&&!ready;i++){try{ready=(await request('/health')).status===200}catch{}if(!ready)await new Promise(r=>setTimeout(r,500))}
    assert.ok(ready);
    const result=await Promise.all(paths.map(request));assert.deepEqual(result.map(r=>r.status),[200,200,504]);
    for(let i=0;i<2;i++)assert.deepEqual(JSON.parse(result[i].text),{path:paths[i],proto:'https'});
    console.log('Learning routes accepted 12.3s through TLS; ordinary document search still timed out at 11s.');
  })().catch(e=>{console.error(e);process.exitCode=1})`
  console.log(docker(['run','--rm','--network',network,'--mount',bind(resolve(dir,'cert.pem'),'/fixture/ca.pem'),
    nodeImage,'node','-e',client],35000))
} finally {
  for (const name of owned.reverse()) {
    assert.equal(docker(['inspect','--format','{{index .Config.Labels "campus.learning.proxy"}}',name]),id)
    docker(['rm','-f',name])
  }
  if (networkCreated) {
    assert.equal(docker(['network','inspect','--format','{{index .Labels "campus.learning.proxy"}}',network]),id)
    docker(['network','rm',network])
  }
  for (const file of readdirSync(dir)) {
    assert.ok(['cert.pem','key.pem','request.cnf'].includes(file))
    unlinkSync(resolve(dir,file))
  }
  rmdirSync(dir)
}
