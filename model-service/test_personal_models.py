"""PMC-02/04: free transport and payload tests; no supplier calls."""
import json
import ssl
import time
import unittest
import http.client
import threading
from unittest.mock import patch
import personal_models as p

class PersonalModelTests(unittest.TestCase):
    def test_exact_deepseek_host_reuses_address_policy_without_credential_fallback(self):
        with patch.object(p,'resolve_provider',return_value='1.2.3.4') as resolve,patch.object(p,'DNSConnection') as other:
            result=p.resolve('api.deepseek.com',time.monotonic()+10)
            self.assertEqual(result[-1],('1.2.3.4',443));resolve.assert_called_once();other.assert_not_called()
        for address in ('127.0.0.1','169.254.169.254','198.18.1.1','::ffff:127.0.0.1'):
            with patch.object(p,'resolve_provider',return_value=address),self.assertRaises(p.Rejected):p.resolve('api.deepseek.com',time.monotonic()+10)
        with patch.object(p,'resolve_provider',side_effect=ssl.SSLCertVerificationError('untrusted certificate')),patch.object(p,'DNSConnection') as other:
            with self.assertRaises(ssl.SSLCertVerificationError):p.resolve('api.deepseek.com',time.monotonic()+10)
            other.assert_not_called()
        with patch.object(p,'resolve_provider') as special,patch.object(p,'DNSConnection',side_effect=p.Rejected('unavailable')):
            with self.assertRaises(p.Rejected):p.resolve('api.deepseek.com.example.org',time.monotonic()+10)
            special.assert_not_called()
    def test_addresses(self):
        self.assertEqual(p.target('https://api.example.com/v1'),('api.example.com','/v1'))
        for url in ['http://api.example.com/v1','https://127.0.0.1/v1','https://localhost/v1',
                    'https://api.example.com:444/v1','https://user:password@api.example.com/v1',
                    'https://api.example.com/v1?','https://api.example.com/v1#x','https://api.example.com/../secret']:
            with self.subTest(url=url),self.assertRaises(p.Rejected):p.target(url)
    def test_all_dns_answers_must_be_public(self):
        for address in ['127.0.0.1','10.0.0.1','169.254.169.254','100.64.0.1','198.18.0.1','::1','::ffff:127.0.0.1','2002::1','192.0.2.1','224.0.0.1']:
            self.assertFalse(p.public(address),address)
        self.assertTrue(p.public('8.8.8.8'))
        value={'Status':0,'Question':[{'name':'api.example.com.','type':1}],
               'Answer':[{'name':'api.example.com.','type':1,'TTL':60,'data':'8.8.8.8'},
                         {'name':'api.example.com.','type':1,'TTL':60,'data':'10.0.0.1'}]}
        with self.assertRaises(p.Rejected):p.dns_answer(value,'api.example.com')
        value['Answer'].pop();self.assertEqual(p.dns_answer(value,'api.example.com')[4],('8.8.8.8',443))
        value['Answer'][0]['name']='unrelated.example.com.'
        with self.assertRaises(p.Rejected):p.dns_answer(value,'api.example.com')
    def test_frozen_embedding_parameters(self):
        config={'purpose':'embedding','endpoint':'https://openrouter.ai/api/v1','model':'qwen/qwen3-embedding-8b'}
        body,path=p.payload(config,{'purpose':'query','inputs':['question']})
        self.assertEqual(path,'/embeddings');self.assertFalse(body['provider']['allow_fallbacks'])
        self.assertEqual(body['provider']['only'],['nebius/bf16']);self.assertEqual(body['provider']['data_collection'],'deny')
    def test_chat_reuses_instructions(self):
        config={'purpose':'chat','model':'custom-chat'}
        body,path=p.payload(config,{'attempt_id':'a'*32,'purpose':'grading','question':'grade','sources':['rubric']})
        self.assertEqual(body['model'],'custom-chat');self.assertFalse(body['stream'])
        self.assertEqual(body['response_format'],{'type':'json_object'});self.assertIn('评分',body['messages'][0]['content'])
        self.assertNotIn('thinking',body);self.assertNotIn('stream_options',body)
    def test_bad_key_rejected_before_network(self):
        with patch.object(p,'resolve') as resolver,self.assertRaises(p.Rejected):
            p.call({'purpose':'chat','endpoint':'https://api.example.com/v1','model':'model','api_key':'bad\nheader'}, {},time.monotonic()+1)
        resolver.assert_not_called()

    def test_private_http_usage_and_log_boundary(self):
        from generation import GenerationServer
        audit=[]
        server=GenerationServer(('127.0.0.1',0),None,'a'*64,None);server.audit=audit.append
        worker=threading.Thread(target=server.serve_forever);worker.start()
        body={'config':{'purpose':'chat','api_key':'private-synthetic-value'},'input':{}}
        try:
            with patch.object(p,'call',return_value={'state':'ready','text':'OK','model':'model','usage':{'input_tokens':2,'output_tokens':1}}) as call:
                connection=http.client.HTTPConnection(*server.server_address,timeout=3)
                connection.request('POST','/internal/personal-model',json.dumps(body),{'Authorization':'Bearer '+'a'*64,'Content-Type':'application/json'})
                response=connection.getresponse();self.assertEqual(response.status,200)
                result=json.loads(response.read());self.assertEqual(result['usage']['input_tokens'],2)
                connection.close();self.assertEqual(call.call_count,1)
            with patch.object(p,'call',return_value={'state':'unavailable','usage':None}):
                connection=http.client.HTTPConnection(*server.server_address,timeout=3)
                connection.request('POST','/internal/personal-model',json.dumps(body),{'Authorization':'Bearer '+'a'*64,'Content-Type':'application/json'})
                response=connection.getresponse();self.assertEqual(json.loads(response.read()),{'state':'unavailable'});connection.close()
            self.assertNotIn('private-synthetic-value',json.dumps(audit));self.assertEqual(audit[-1]['operation'],'personal-model')
            with patch.object(p,'call') as call:
                connection=http.client.HTTPConnection(*server.server_address,timeout=3)
                connection.request('POST','/internal/personal-model',json.dumps(body),{'Content-Type':'application/json'})
                response=connection.getresponse();self.assertEqual(response.status,401);response.read();connection.close();call.assert_not_called()
        finally: server.shutdown();server.server_close();worker.join()


    def test_response_boundaries_and_no_retry(self):
        from email.message import Message
        class Response:
            status=200
            headers=Message();headers['Content-Type']='application/json'
            data=b'{}'
            def __enter__(self):return self
            def __exit__(self,*args):pass
            def read(self,limit):return self.data[:limit]
        class Wire:
            sock=None
            def __init__(self,*args):self.response=Response()
            def connect(self):pass
            def request(self,*args):pass
            def getresponse(self):return self.response
            def close(self):pass
        config={'purpose':'chat','endpoint':'https://api.example.com/v1','model':'model','api_key':'synthetic'}
        data={'attempt_id':'a'*32,'purpose':'materials_question','question':'test','sources':['test']}
        cases=[(302,b'{}','unsupported'),(401,b'{"error":"secret"}','auth_failed'),(200,b'x'*4194305,'unknown'),(200,b'not-json','unknown'),(200,b'{"choices":[{"finish_reason":"stop","message":{"content":"OK"}}]}','ready')]
        for status,raw,want in cases:
            wire=Wire();wire.response.status=status;wire.response.data=raw
            with patch.object(p,'resolve',return_value=('safe',)),patch.object(p,'PinnedHTTPS',return_value=wire) as constructor,patch.object(wire,'request',wraps=wire.request) as send:
                result=p.call(config,data,time.monotonic()+1)
                self.assertEqual(result['state'],want);self.assertIsNone(result['usage']);self.assertEqual(send.call_count,1);self.assertEqual(constructor.call_count,1)
        with patch.object(p,'resolve',return_value=('safe',)),patch.object(p,'PinnedHTTPS',return_value=Wire()) as constructor:
            constructor.return_value.getresponse=lambda: (_ for _ in ()).throw(TimeoutError())
            result=p.call(config,data,time.monotonic()+.1);self.assertEqual(result['state'],'unknown');self.assertEqual(constructor.call_count,1)

if __name__=='__main__':unittest.main()
