import assert from 'node:assert/strict'

// Operate only exact CIDs belonging to the current disposable verifier project.
export async function verifyOCRRuntime({id,compose,run,evidence,ocrHTTPClient}) {
  const own=service=>{
    const cid=compose('DI OCR resolve '+service,['ps','--all','-q',service]).trim()
    assert.match(cid,/^[a-f0-9]{64}$/)
    const info=JSON.parse(run('DI OCR inspect '+service,['inspect',cid]))[0]
    assert.equal(info.Config.Labels['com.docker.compose.project'],id)
    return info
  }
  const ocr=own('document-ocr'),backend=own('backend'),network=id+'_document_ocr'
  assert.deepEqual(Object.keys(ocr.NetworkSettings.Networks),[network])
  assert.equal(ocr.Config.User,'65532:65532');assert.equal(ocr.HostConfig.ReadonlyRootfs,true)
  assert.equal(ocr.HostConfig.Memory,536870912);assert.equal(ocr.HostConfig.MemorySwap,536870912)
  assert.equal(ocr.HostConfig.NanoCpus,1e9);assert.equal(ocr.HostConfig.PidsLimit,32)
  assert.deepEqual(ocr.HostConfig.CapDrop,['ALL']);assert.ok(ocr.HostConfig.SecurityOpt.includes('no-new-privileges:true'))
  assert.ok(ocr.HostConfig.Tmpfs['/tmp'].includes('size=64m'));assert.deepEqual(ocr.HostConfig.PortBindings,{})
  assert.deepEqual(ocr.Config.Entrypoint,['python','-B','-I','/app/ocr_service.py'])
  assert.deepEqual(ocr.Config.Env.map(s=>s.split('=')[0]).filter(s=>/^(?:DOCUMENT_|MYSQL_|AUTH_|MODEL_|HTTP_PROXY$|HTTPS_PROXY$)/i.test(s)),['DOCUMENT_OCR_TOKEN'])
  const net=JSON.parse(run('DI inspect actual OCR-only network',['network','inspect',network]))[0]
  assert.equal(net.Internal,true)
  assert.deepEqual(Object.keys(net.Containers).sort(),[ocr.Id,backend.Id].sort())
  compose('DI OCR cannot route to public network',['exec','-T','document-ocr','python','-B','-I','-c',
    'import socket,sys\ntry:\n s=socket.create_connection(("1.1.1.1",443),timeout=.2);s.close()\nexcept OSError: sys.exit(0)\nsys.exit(1)'])
  evidence.push({label:'DI-SC-19 actual OCR service isolation',exit_code:0,ocr_image:ocr.Image,backend_image:backend.Image,
    internal:true,network_members:['backend','document-ocr'],host_ports:false,database_secrets:false,egress:false,
    nonroot:true,readonly:true,memory_bytes:536870912,cpus:1,pids:32})
  ocrHTTPClient('main')
  compose('DI stop actual OCR only',['stop','--timeout','15','document-ocr'])
  compose('DI OCR outage preserves public MySQL health',['exec','-T','backend','/server','--healthcheck'])
  ocrHTTPClient('outage')
  compose('DI restore actual OCR',['up','-d','--wait','--wait-timeout','45','document-ocr'])
  assert.equal(own('document-ocr').Image,ocr.Image)
}
