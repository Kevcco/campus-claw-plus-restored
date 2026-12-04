"""C1.1: actual default HTTPS uploads/worker/SQL/search; no model/config call."""
import hashlib
import http.client
from http.cookies import SimpleCookie
import json
import os
from pathlib import Path
import re
import socket
import ssl
import subprocess
import sys
import time
from urllib.parse import urlencode, urlsplit
import uuid
from zipfile import ZipFile

import semantic_evaluation as evaluation


def check(condition, message):
    if not condition:
        raise ValueError(message)


def run(config):
    root = Path(__file__).resolve().parent.parent
    fixture, artifacts = Path(config['directory']).resolve(), Path(config['artifacts']).resolve()
    check(Path(config['root']).resolve() == root and fixture.parent == root / 'output/identity-wiring', 'foreign fixture root')
    check(re.fullmatch(r'campus-wiring-[0-9a-f]{12}', config['id']) and fixture.name == config['id'], 'foreign fixture identity')
    check(artifacts == root / 'output/semantic-keyword' / config['id'] and artifacts.is_dir(), 'foreign evidence path')
    check(re.fullmatch('[0-9a-f]{64}', config['mysql']), 'invalid owned MySQL identity')
    port, origin = config['port'], config['origin']
    check(type(port) is int and 1 <= port <= 65535 and origin == 'https://campus.test' + (f':{port}' if port != 443 else ''), 'invalid HTTPS origin')
    ctx = ssl.create_default_context(cafile=str(fixture / 'ca.pem'))
    ctx.minimum_version = ssl.TLSVersion.TLSv1_2
    check(ctx.check_hostname and ctx.verify_mode == ssl.CERT_REQUIRED, 'TLS verification must remain on')
    seed = json.loads((fixture / 'document-seed.json').read_text(encoding='utf8'))
    private = [u['password'] for u in seed['users']]
    root_password = (fixture / 'root-password').read_text().strip()
    private.append(root_password)
    proof = dict(exit_code=1, scope='Actual default HTTPS/worker/parser/MySQL keyword baseline only; no semantic/model quality claim',
                 model_calls=0, tls_errors_ignored=False, http_calls=[], uploads=[], query_rows=[], authorization={})

    def save(name, value):
        raw = json.dumps(value, ensure_ascii=False, indent=2) + '\n'
        check(not any(s and s in raw for s in private), 'private value entered public evidence')
        (artifacts / name).write_text(raw, encoding='utf8')

    class Connection(http.client.HTTPSConnection):
        def connect(self):
            raw = socket.create_connection(('127.0.0.1', port), timeout=7)
            try:
                self.sock = ctx.wrap_socket(raw, server_hostname='campus.test')
            except BaseException:
                raw.close()
                raise

    class Actor:
        def __init__(self):
            self.access, self.refresh = '', ''

        def call(self, method, path, want=200, body=None, content_type=None, key=None, csrf=None, token=None):
            headers = {'Origin': origin}
            access = self.access if token is None else token
            if access:
                headers['Authorization'] = 'Bearer ' + access
            if self.refresh and path.startswith('/api/v1/auth'):
                headers['Cookie'] = 'campus_refresh=' + self.refresh
            if content_type:
                headers['Content-Type'] = content_type
            if key:
                headers['Idempotency-Key'] = key
            if csrf:
                headers['X-CSRF-Token'] = csrf
            connection = Connection('campus.test', port, timeout=7, context=ctx)
            started = time.monotonic()
            try:
                connection.request(method, path, body=body, headers=headers)
                tls_version = connection.sock.version()
                response = connection.getresponse()
                data = response.read((2 << 20) + 1)
                check(len(data) <= 2 << 20, 'HTTP response exceeds bound')
                rid = response.getheader('X-Request-ID')
                check(re.fullmatch('[a-f0-9]{32}', rid or ''), 'missing correlation ID')
                check(response.getheader('Cache-Control') == 'no-store', 'unexpected response cache policy')
                check(response.status == want, f'{method} {path}: expected{want}, actual{response.status}')
                cookies = SimpleCookie()
                for name, value in response.getheaders():
                    if name.lower() == 'set-cookie':
                        cookies.load(value)
                if 'campus_refresh' in cookies:
                    self.refresh = cookies['campus_refresh'].value
                    if self.refresh:
                        private.append(self.refresh)
                proof['http_calls'].append(dict(method=method, path=path, status=response.status, request_id=rid,
                                               tls=tls_version, duration_ms=round((time.monotonic()-started)*1000, 3)))
                return data
            finally:
                connection.close()

        def json(self, method, path, payload=None, want=200, **kwargs):
            body = json.dumps(payload).encode() if payload is not None else None
            data = self.call(method, path, want, body, 'application/json' if body else None, **kwargs)
            return json.loads(data)

        def login(self, username):
            user = next(u for u in seed['users'] if u['username'] == username)
            result = self.json('POST', '/api/v1/auth/login', dict(username=username, password=user['password']))
            self.access = result['access_token']; private.append(self.access)
            check(result['principal']['class_id'] == classes['semantic-a'], 'actor not in its trusted initial class')
            return self

        def switch(self, class_id):
            csrf = self.json('GET', '/api/v1/auth/csrf')['csrf_token']; private.append(csrf)
            out = self.json('POST', '/api/v1/auth/switch-class', dict(class_id=class_id), csrf=csrf)
            self.access = out['access_token']; private.append(self.access)
            check(out['principal']['class_id'] == class_id, 'actual class rotation differs')

    def sql(query):
        # Exact owned container and generated root secret; no password in argv.
        result = subprocess.run(['docker', 'exec', '-e', 'MYSQL_PWD', config['mysql'], 'mysql',
                                 '--protocol=TCP', '-h127.0.0.1', '-uroot', '--default-character-set=utf8mb4',
                                 '--batch', '--raw', '--skip-column-names', 'idf_test_0', '-e', query],
                                env={**os.environ, 'MYSQL_PWD': root_password}, capture_output=True, timeout=15)
        check(result.returncode == 0 and len(result.stdout) <= 8 << 20, 'owned read-only SQL inspection failed')
        return [json.loads(line) for line in result.stdout.decode('utf8').splitlines() if line]

    try:
        contract = json.loads((root / 'docs/contracts/semantic-corpus/keyword-baseline.json').read_text(encoding='utf8'))
        check(contract['status'] == 'owner-frozen-local-baseline' and contract['model_calls'] == 0, 'baseline contract not frozen')
        archive = root / contract['inputs']['corpus']
        corpus = evaluation.load_corpus(archive, contract['inputs']['corpus_sha256'])
        bundle = json.loads((root / contract['inputs']['gold']).read_text(encoding='utf8'))
        set_hash = evaluation.validate_questions(bundle, corpus)
        check(bundle['cohort'] == 'formal', 'baseline must use the frozen formal set')
        lookup = sql("SELECT JSON_OBJECT('stable_key',stable_key,'id',CAST(id AS CHAR)) FROM classes WHERE stable_key IN ('semantic-a','semantic-b')")
        classes = {v['stable_key']: v['id'] for v in lookup}
        check(set(classes) == {'semantic-a','semantic-b'} and all(re.fullmatch('[1-9][0-9]{0,18}', v) for v in classes.values()), 'fixture class IDs missing')
        teachers = [Actor().login('semantic-teacher-' + str(i)) for i in range(1,10)]
        student = Actor().login('semantic-student')
        docs = [d for d in corpus['documents'].values() if d['cohort'] == 'formal']
        by_id, bytes_by_key = {}, {}
        with ZipFile(archive) as sources:
            bytes_by_key = {d['key']: sources.read(d['file']) for d in docs}

        def upload(actor, d, title):
            boundary = 'campus' + uuid.uuid4().hex
            header = (f'--{boundary}\r\nContent-Disposition: form-data; name="title"\r\n\r\n{title}\r\n'
                      f'--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="{d["file"]}"\r\n'
                      'Content-Type: application/vnd.openxmlformats-officedocument.wordprocessingml.document\r\n\r\n').encode()
            body = header + bytes_by_key[d['key']] + f'\r\n--{boundary}--\r\n'.encode()
            result = json.loads(actor.call('POST','/api/v1/documents',202,body,'multipart/form-data; boundary='+boundary,'semantic_'+uuid.uuid4().hex))
            check(re.fullmatch('[1-9][0-9]{0,18}', result['id']) and result['version']==1, 'upload result identity differs')
            return result

        ingestion_started = time.monotonic()
        for i,d in enumerate(docs):
            result = upload(teachers[i%9],d,d['title'])
            check(result['id'] not in by_id, 'upload reused another document')
            by_id[result['id']] = d
            proof['uploads'].append(dict(source=d['key'],document_id=result['id'],status=202,original_sha256=d['file_sha256']))
        waiting = set(by_id)
        while waiting:
            check(time.monotonic()-ingestion_started < 180, 'actual ingestion exceeded180seconds')
            for doc_id in list(waiting):
                detail = teachers[0].json('GET','/api/v1/documents/'+doc_id)
                document = detail['document']; check(document['status'] not in ('failed','needs_ocr'), 'actual DOCX parser failed')
                if document['status'] != 'ready':
                    continue
                d = by_id[doc_id]
                check(document['version']==1 and detail['body']==d['body'] and len(detail['locations'])==10, 'actual persisted body/version/location count differs')
                for location, c in zip(detail['locations'], d['content_chunks']):
                    check(location==dict(kind='docx_paragraph',unit=c['unit'],char_start=c['char_start'],char_end=c['char_end']), 'actual persisted codepoint location differs')
                original = student.call('GET','/api/v1/documents/'+doc_id+'/download')
                check(hashlib.sha256(original).hexdigest()==d['file_sha256'], 'actual original download differs')
                waiting.remove(doc_id)
            if waiting:
                time.sleep(0.1)
        proof['ingestion_ms']=round((time.monotonic()-ingestion_started)*1000,3)
        proof['original_downloads']=100

        # A genuine foreign ready document with a matching phrase, never a
        # vector payload or a SQL-seeded fake ready record.
        actor = teachers[-1]; old_access = actor.access
        actor.switch(classes['semantic-b'])
        actor.call('GET','/api/v1/documents/'+next(iter(by_id)),401,token=old_access)
        decoy_source = corpus['documents']['python-c01-a']
        decoy = upload(actor,decoy_source,'Foreign semantic decoy')['id']
        while True:
            check(time.monotonic()-ingestion_started < 180, 'foreign real ingestion exceeded180seconds')
            state = actor.json('GET','/api/v1/documents/'+decoy)['document']['status']
            check(state not in ('failed','needs_ocr'), 'foreign DOCX failed')
            if state=='ready': break
            time.sleep(0.1)
        actor.switch(classes['semantic-a'])
        student.call('GET','/api/v1/documents/'+decoy,404)
        student.call('POST','/api/v1/documents',403,body=b'{}',content_type='application/json')
        proof['authorization']=dict(foreign_read=404,foreign_hits=0,student_write=403,old_session=401)
        columns="JSON_OBJECT('document_id',CAST(c.document_id AS CHAR),'chunk_id',CAST(c.id AS CHAR),'class_id',CAST(c.class_id AS CHAR),'version',c.document_version,'unit',c.unit,'ordinal',c.ordinal,'char_start',c.char_start,'char_end',c.char_end,'quote',c.quote,'title',d.title,'status',d.status)"
        rows=sql('SELECT '+columns+' FROM document_chunks c JOIN documents d ON d.id=c.document_id AND d.class_id=c.class_id AND d.version=c.document_version WHERE c.class_id='+classes['semantic-a']+' ORDER BY c.document_id DESC,c.unit,c.ordinal,c.id')
        check(len(rows)==1000, 'actual SQL index does not contain1000 chunks')
        check(len({r['document_id'] for r in rows})==100 and len({r['chunk_id'] for r in rows})==1000, 'actual SQL documents/chunks are missing or duplicated')
        for r in rows:
            check(r['document_id'] in by_id and r['class_id']==classes['semantic-a'] and r['version']==1 and r['status']=='ready' and r['ordinal']==1, 'SQL source crosses version/class/state')
            d=by_id[r['document_id']];c=d['content_chunks'][r['unit']-1]
            check((r['unit'],r['char_start'],r['char_end'],r['quote'],r['title'])==(c['unit'],c['char_start'],c['char_end'],c['text'],d['title']), 'SQL quote/offset/title differs from authoritative source')
        save('persistent-rows.json',rows)
        proof['sources_rechecked']=1000
        proof['documents']=100;proof['actual_chunks']=1000
        result=dict(format_version=1,question_set_id=bundle['id'],question_set_sha256=set_hash,
                    corpus_archive_sha256=corpus['archive_sha256'],mode='keyword',rows=[])
        foreign=sql('SELECT JSON_OBJECT(\'count\',COUNT(*)) FROM document_chunks WHERE class_id='+classes['semantic-b'])[0]['count']
        check(foreign==10, 'foreign real ready index missing')
        for q in bundle['questions']:
            path='/api/v1/document-search?'+urlencode(dict(q=q['query'],mode='keyword',top_k=10))
            response=student.json('GET',path)
            check(response['mode']=='keyword', 'mode silently changed')
            expected=[r for r in rows if q['query'] in r['quote']][:10]
            check(len(response['items'])==len(expected), 'actual literal keyword hit count differs')
            ranked=[]
            for hit,r in zip(response['items'],expected):
                location=dict(kind='docx_paragraph',unit=r['unit'],char_start=r['char_start'],char_end=r['char_end'])
                check(hit==dict(document_id=r['document_id'],chunk_id=r['chunk_id'],document_version=1,title=r['title'],location=location,quote=r['quote'],url='/api/v1/documents/'+r['document_id']), 'actual hit identity/order/version/quote/offset differs from SQL')
                ranked.append(dict(chunk_key=by_id[r['document_id']]['key']+':p'+str(r['unit']),quote=r['quote']))
            result['rows'].append(dict(question_id=q['id'],status='ok' if ranked else 'no_sources',hits=ranked))
            proof['query_rows'].append(dict(question_id=q['id'],request_id=proof['http_calls'][-1]['request_id'],response=response,duration_ms=proof['http_calls'][-1]['duration_ms']))
        proof['queries']=100
        proof['metrics']=evaluation.score(bundle,corpus,result)
        save('rankings.json',result)
        save('metrics.json',proof['metrics'])
        proof['input_sources']=[dict(path=str(p.relative_to(root)).replace('\\','/'),sha256=hashlib.sha256(p.read_bytes()).hexdigest()) for p in (archive,root/contract['inputs']['gold'],root/'scripts/semantic_evaluation.py',Path(__file__))]
        proof['exit_code']=0
        print('Actual keyword baseline:100 HTTPS uploads,1000 SQL-backed chunks,100 unchanged queries, complete citations and authorization verified.',flush=True)
    except BaseException as error:
        message=str(error)
        for secret in private:
            if secret:message=message.replace(secret,'<redacted>')
        proof['error']=message
        raise
    finally:
        # Kept only in the owned ignored fixture so the parent can check ALL
        # service logs for newly issued access/CSRF/refresh secrets too.
        (fixture/'keyword-private-values.json').write_text(json.dumps(private),encoding='utf8')
        save('results.json',proof)


if __name__=='__main__':
    try:
        run(json.loads(Path(sys.argv[1]).read_text(encoding='utf8')))
    except BaseException:
        print('Actual keyword proof failed; inspect sanitized results.json.',file=sys.stderr)
        sys.exit(1)
