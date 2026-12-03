import http.client
import json
import socket
import threading
import time
import unittest
import os
from pathlib import Path
import test_gateway_core as core_fixtures
from gateway_http import Server

class HTTPTests(unittest.TestCase):
    def setUp(self):
        self.fixture=core_fixtures.CoreTests();self.fixture.setUp()
        self.events=[]
        self.server=Server(('127.0.0.1',0),self.fixture.gateway,'a'*64,audit=self.events.append)
        self.thread=threading.Thread(target=self.server.serve_forever,kwargs={'poll_interval':0.01})
        self.thread.start();self.port=self.server.server_port
        self.responses=[]
    def tearDown(self):
        self.server.stop();self.thread.join(3);self.assertFalse(self.thread.is_alive());self.fixture.tearDown()
        folder=os.environ.get('GATEWAY_TEST_EVIDENCE')
        if folder:
            Path(folder,self._testMethodName+'.json').write_text(json.dumps(self.responses),encoding='utf8')
    def call(self,method,path,body=None,auth=True):
        c=http.client.HTTPConnection('127.0.0.1',self.port,timeout=3)
        headers={'Content-Type':'application/json'}
        if auth:headers['Authorization']='Bearer '+'a'*64
        c.request(method,path,body,headers)
        r=c.getresponse();result=(r.status,json.loads(r.read()),dict(r.getheaders()));c.close()
        self.responses.append({'status':result[0],'body':result[1],'headers':result[2],
                               'request':json.loads(body) if result[0]==200 and method=='POST' else None})
        return result
    def test_auth_before_json_and_no_paid_probe(self):
        status,body,headers=self.call('POST','/internal/embeddings',b'{',False)
        self.assertEqual(status,401);self.assertEqual(body['attempt_id'],None)
        self.assertEqual(self.fixture.calls,0)
        self.assertEqual(self.call('GET','/internal/health')[0],200)
        self.assertEqual(self.fixture.calls,0);self.assertEqual(headers['Cache-Control'],'no-store')
        self.assertTrue(self.events)
        for event in self.events:
            encoded=json.dumps(event)
            self.assertNotIn('a'*64,encoded);self.assertNotIn('x'*32,encoded)
            self.assertEqual(len(event['request_id']),32)
    def test_real_http_exact_response_and_closed_route(self):
        self.assertEqual(self.call('POST','/internal/embeddings',self.fixture.raw())[0],200)
        self.assertEqual(self.call('GET','/internal/health?query=secret')[0],400)
        self.assertEqual(self.call('POST','/internal/embeddings',b'{}')[0],400)
        self.assertEqual(self.fixture.calls,1)
        paid=[e for e in self.events if e['budget_units'] is not None]
        self.assertEqual(len(paid),1);self.assertEqual(paid[0]['budget_units'],1)
        self.assertEqual(paid[0]['total_tokens'],1)
        self.assertEqual(paid[0]['provider_cost_usd'],'0.00000001')
        self.assertGreater(paid[0]['model_timings']['elapsed_ms'],0)
        self.assertEqual(set(paid[0]['model_timings']),{'elapsed_ms'})
        self.assertNotIn('course',json.dumps(self.events))
    def test_duplicate_auth_or_length_and_chunked_rejected(self):
        for extra in ['Authorization: Bearer '+'a'*64+'\r\n','Content-Length: 2\r\n','Transfer-Encoding: chunked\r\n']:
            s=socket.create_connection(('127.0.0.1',self.port),timeout=3)
            raw=('POST /internal/embeddings HTTP/1.1\r\nHost: test\r\nAuthorization: Bearer '+'a'*64+'\r\nContent-Type: application/json\r\nContent-Length: 2\r\n'+extra+'\r\n{}').encode()
            s.sendall(raw);data=s.recv(4096);s.close()
            self.assertTrue(data.startswith(b'HTTP/1.1 400') or data.startswith(b'HTTP/1.1 401'))
        self.assertEqual(self.fixture.calls,0)
    def test_absolute_slow_header_deadline_no_provider(self):
        s=socket.create_connection(('127.0.0.1',self.port),timeout=3)
        start=time.monotonic();s.sendall(b'GET /internal/health HTTP/1.1\r\nHost: test\r\n')
        while time.monotonic()-start<2.2:
            try:s.sendall(b'x');time.sleep(0.1)
            except OSError:break
        try:self.assertEqual(s.recv(1024),b'')
        except (ConnectionAbortedError,ConnectionResetError):pass
        finally:s.close()
        self.assertLess(time.monotonic()-start,2.8);self.assertEqual(self.fixture.calls,0)

if __name__=='__main__':unittest.main()
