"""RQ-03 free HTTPS checks: restored vectors, citations, permissions and fallback."""
import hashlib,json,re,shutil,subprocess,sys
from pathlib import Path
from urllib.parse import urlencode
from semantic_formal_runtime import FormalRuntime
from semantic_formal_protocol import FormalHTTP,public_citation,closed_error
from verify_semantic_formal import permission_probes,quota_probe,gateway_calls


class ReadinessRuntime(FormalRuntime):
    def compose(self,label,args,**kw):
        # Renew only this disposable fixture's expired certificates; checkpoint,
        # passwords and original classroom remain untouched.
        if not getattr(self,'certificates_prepared',False):
            target=Path(self.config['artifacts'])/'private-certificates'
            target.mkdir(mode=0o700)
            toolchain=json.loads((self.root/'scripts/toolchain.json').read_bytes())
            name=self.id+'-certificates'
            try:
                self.run('renew only owned fixture certificates',['run','--rm','--name',name,'--label','campus.rag.certificates='+self.id,'--network','none','--memory','512m','--cpus','1','--pids-limit','128','-e','GOTOOLCHAIN=local','-v','campus-claw-plus-go-cache:/root/.cache/go-build','--mount','type=bind,source='+str(self.root/'scripts/local-system-certificates.go')+',target=/prepare.go,readonly','--mount','type=bind,source='+str(target)+',target=/state',toolchain['goImage'],'go','run','/prepare.go','/state'],timeout=30,sensitive=True)
            finally:
                probe=subprocess.run(['docker','inspect','--format','{{index .Config.Labels "campus.rag.certificates"}}',name],capture_output=True,timeout=10)
                if probe.returncode==0:
                    assert probe.stdout.decode().strip()==self.id
                    self.run('remove owned certificate helper',['rm','-f',name])
            for name in ('ca.pem','server.pem','server.key','https.pem','https.key'):
                shutil.copyfile(target/name,self.directory/name)
            self.certificates_prepared=True
        return super().compose(label,args,**kw)


def execute(config):
    root=Path(config['root']).resolve();assert root==Path(__file__).resolve().parents[1]
    assert config['real_provider'] is False
    out=Path(config['artifacts']).resolve();assert out.parent==root/'output/rag-quality-20261201'
    private=[];proof=dict(exit_code=1,scope='RQ-03 isolated free current-image HTTPS; not formal quality',permissions=[],http=[],provider_calls=0)
    runtime=ReadinessRuntime(root,config,proof,private)
    try:
        meta=runtime.setup();http=FormalHTTP(runtime.port,runtime.directory/'ca.pem',proof,private)
        http.actor().call('GET','/health',want=200)
        users={u['username']:u for u in runtime.seed['users']}
        actors=[http.actor().login(users['semantic-teacher-'+str(i)]) for i in range(1,5)]
        prepared=Path(config['prepared_directory'])
        rows=json.loads((prepared/'keyword-persistent-rows.json').read_bytes())
        source=json.loads((prepared/'source-results.json').read_bytes())
        doc_keys={u['document_id']:u['source'] for u in source['uploads']}
        assert len(rows)==1000 and len(doc_keys)==100
        columns="JSON_OBJECT('document_id',CAST(c.document_id AS CHAR),'chunk_id',CAST(c.id AS CHAR),'class_id',CAST(c.class_id AS CHAR),'version',c.document_version,'unit',c.unit,'ordinal',c.ordinal,'char_start',c.char_start,'char_end',c.char_end,'quote',c.quote,'title',d.title,'status',d.status)"
        actual=[json.loads(x) for x in runtime.mysql(('SELECT '+columns+' FROM document_chunks c JOIN documents d ON d.id=c.document_id AND d.class_id=c.class_id AND d.version=c.document_version WHERE c.class_id='+meta['class_id']+' ORDER BY c.document_id DESC,c.unit,c.ordinal,c.id;').encode()).decode().splitlines()]
        assert actual==rows;proof['sources_rechecked']=1000
        vector_sql=b'SELECT HEX(source_key),HEX(input_digest),HEX(vector_digest),SHA2(vector_bytes,256),OCTET_LENGTH(vector_bytes) FROM semantic_vector_artifacts ORDER BY class_id,profile_id,source_key,input_digest;'
        vectors=runtime.mysql(vector_sql);lines=vectors.decode().splitlines();assert len(lines)==1000
        assert all((p:=s.split('\t'))[2].lower()==p[3] and p[4]=='16384' for s in lines)
        status=actors[0].call('GET','/api/v1/document-index',want=200)['body']
        assert status['state']=='ready' and status['index_version']==meta['completed_index_version']
        proof['index_version']=status['index_version'];proof['vectors_sha256']=hashlib.sha256(vectors).hexdigest()
        # New literal probes from the original sources; no old formal questions.
        keyword=[]
        for row in rows[::10]:
            q=row['quote'][:min(32,len(row['quote']))]
            response=actors[0].call('GET','/api/v1/document-search?'+urlencode(dict(q=q,mode='keyword',top_k=10)),want=200)['body']
            expected=[r for r in rows if q in r['quote']][:10]
            assert response['mode']=='keyword' and len(response['items'])==len(expected)>0
            for hit,r in zip(response['items'],expected):public_citation(hit,r)
            keyword.append(dict(query=q,hits=len(expected)))
        proof['keyword_probes']=keyword
        for doc in doc_keys:
            document=actors[1].call('GET','/api/v1/documents/'+doc,want=200)['body']['document']
            assert document['id']==doc and document['status']=='ready'
        proof['authorized_source_reads']=100
        permission_probes(http,runtime,actors,users,meta,proof,doc_keys)
        quota_probe(http,runtime,users,proof)
        runtime.compose('restart own backend without rebuilding vectors',['restart','--timeout','15','backend'],timeout=25)
        runtime.compose('wait for own restarted backend',['up','--no-build','--pull','never','--no-deps','-d','--wait','--wait-timeout','30','backend'],timeout=40)
        assert runtime.mysql(vector_sql)==vectors
        after=actors[0].call('GET','/api/v1/document-index',want=200)['body']
        assert after['index_version']==status['index_version'] and after['state']=='ready'
        proof['persisted_vectors']=1000;proof['restart_without_rebuild']=True
        # The mutation is confined to the disposable restored database.
        before=len(gateway_calls(runtime))
        runtime.mysql(('UPDATE semantic_source_epochs SET source_epoch=source_epoch+1 WHERE class_id='+meta['class_id']+';').encode())
        state=actors[0].call('GET','/api/v1/document-index',want=200)['body']
        assert state['state']!='ready'
        result=actors[0].call('GET','/api/v1/document-search?'+urlencode(dict(q='新版本权限检查',mode='hybrid',top_k=10)))
        closed_error(result,503);assert len(gateway_calls(runtime))==before
        assert runtime.mysql(vector_sql)==vectors
        proof['stale_source_epoch_rejected_before_model']=True
        proof['version_probe']='Owned SQL source-epoch advance; immutable original documents and vector bytes retained'
        proof['exit_code']=0
    except Exception as error:
        message=str(error)
        for s in private:
            if s:message=message.replace(s,'<private>')
        proof['error']=type(error).__name__+': '+message
        raise
    finally:
        runtime.close()
        if not all(r['ok'] for r in proof.get('cleanup',[])):proof['exit_code']=1
        text=json.dumps(proof,ensure_ascii=False,indent=2)+'\n'
        assert all(not s or s not in text for s in private)
        (out/'results.json').write_text(text,encoding='utf8')
    return proof['exit_code']


if __name__=='__main__':sys.exit(execute(json.loads(Path(sys.argv[1]).read_bytes())))
