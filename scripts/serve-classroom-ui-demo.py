"""Serve the local classroom design preview for an active, budgeted rehearsal."""
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import secrets
import subprocess
import sys
from threading import Lock
from urllib.parse import urlparse
from semantic_formal_protocol import FormalHTTP

ROOT = Path(__file__).resolve().parents[1]
ASSETS = ROOT / 'reports/changes/13/ui-demo'
FILES = {'/': ('index.html','text/html'), '/desk.js': ('desk.js','text/javascript'), '/desk.css': ('desk.css','text/css')}
RPC = """
import os, sys, http.client
conn = http.client.HTTPConnection('127.0.0.1',8093,timeout=62)
conn.request('POST','/internal/generations',sys.stdin.buffer.read(32001),
             {'Authorization':'Bearer '+os.environ['MODEL_GATEWAY_TOKEN'],'Content-Type':'application/json'})
response = conn.getresponse()
print(response.status, flush=True)
sys.stdout.buffer.write(response.read(131072))
conn.close()
"""
class Classroom:
    def __init__(self, run_id):
        if not re.fullmatch('[a-f0-9]{12}',run_id):
            raise ValueError('Invalid rehearsal')
        self.work = ROOT/'output/local-delivery-drill'/run_id
        config = json.loads((self.work/'config.json').read_bytes())
        project, = config['ids']
        assert config['classroom_rehearsal'] and re.fullmatch('campus-wiring-[a-f0-9]{12}',project)
        self.container = project+'-model-gateway-1'
        info = json.loads((self.work/'rehearsal-ready.json').read_bytes())
        parent = ROOT/'output/identity-wiring'/project
        folder = Path(info['private_directory']).resolve()
        assert folder.parent == parent and folder.name.startswith('classroom-rehearsal-')
        self.accounts = folder/'accounts.json'
        self.http = FormalHTTP(urlparse(info['origin']).port,parent/'ca.pem',{},[])
        self.actor = None
        self.lock = Lock()

    def remaining(self):
        slots = self.work/'interactive-quota'
        if not (self.work/'rehearsal-ready.json').is_file() or not (slots/'armed').is_file():
            return 0
        return sum(not (slots/str(n)).exists() for n in range(4))

    def tool(self, data):
        expr = data['expression']
        if not isinstance(expr,str) or not 0<len(expr)<=1000:
            raise ValueError
        with self.lock:
            if self.actor is None:
                self.actor = self.http.actor().login(json.loads(self.accounts.read_bytes())['student'])
                self.conversation = self.actor.call('POST','/api/v1/conversations',want=201)['body']['conversation_id']
            self.actor.fresh()
            result = self.actor.call('POST','/api/v1/conversations/'+self.conversation+'/tools/check-arithmetic-step',
                                     {'question':expr},want=200,record_body=False)['body']
            return {'text': result['content'][0]['text']}

    def chat(self, data):
        if not self.remaining():
            return 429, {'error':'本轮四次真实调用额度已用完，或课堂已经关闭。'}
        question, history, mode = data['question'], data['history'], data['mode']
        if not isinstance(question,str) or not 0<len(question)<=1600 or mode not in ('自动','通用对话','班级资料','错题讲解','引导解题'):
            raise ValueError
        if not isinstance(history,list) or len(history)>6:
            raise ValueError
        turns = []
        for row in history:
            if row['role'] not in ('user','assistant') or not isinstance(row['text'],str):
                raise ValueError
            turns.append([row['role'],row['text'][:600]])
        quote = data['doc']['quote'] if data['useDoc'] is True else ''
        if not isinstance(quote,str) or len(quote)>3000:
            raise ValueError
        context = {'方式':mode,'历史对话':turns,'所选原文':quote,'已发布反馈':str(data.get('feedback',''))[:1000]}
        payload = {'attempt_id':secrets.token_hex(16),'purpose':'demo-tutor','question':question,
                   'sources':[json.dumps(context,ensure_ascii=False)]}
        result = subprocess.run(['docker','exec','-i',self.container,'python','-I','-B','-c',RPC],
                                input=json.dumps(payload,ensure_ascii=False).encode(),capture_output=True,timeout=66)
        if result.returncode: raise RuntimeError
        status, _, body = result.stdout.partition(b'\n')
        if status.strip()==b'429':
            return 429, {'error':'当前调用额度或并发已达上限。'}
        if status.strip()!=b'200': raise RuntimeError
        frames = [json.loads(line) for line in body.splitlines() if line.strip()]
        if not frames or frames[-1]['kind']!='done':
            raise RuntimeError
        answer = json.loads(''.join(f['text'] for f in frames if f['kind']=='token'))
        if not isinstance(answer.get('text'),str) or not answer['text'].strip():
            raise RuntimeError
        citation = answer.get('quote','')
        return 200, {'text':answer['text'],'cited':bool(isinstance(citation,str) and citation.strip() and citation in quote)}

class Page(BaseHTTPRequestHandler):
    def log_message(self,*args): pass
    def reply(self, code, body, mime='application/json'):
        if not isinstance(body,bytes):
            body=json.dumps(body,ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header('Content-Type',mime+'; charset=utf-8')
        self.send_header('Content-Length',str(len(body)))
        self.send_header('Cache-Control','no-store')
        self.send_header('X-Frame-Options','DENY')
        self.send_header('X-Content-Type-Options','nosniff')
        self.end_headers()
        self.wfile.write(body)
    def same_host(self):
        return self.headers.get('Host')==f'127.0.0.1:{self.server.server_port}'
    def do_GET(self):
        if not self.same_host(): return self.reply(403,{})
        if self.path=='/api/status': return self.reply(200,{'live':True,'remaining':classroom.remaining()})
        if self.path not in FILES: return self.reply(404,{})
        name,mime=FILES[self.path]
        return self.reply(200,(ASSETS/name).read_bytes(),mime)
    def do_POST(self):
        if not self.same_host() or self.headers.get('Origin')!='http://'+self.headers['Host'] or self.headers.get('X-Classroom-Demo')!='1':
            return self.reply(403,{})
        if self.headers.get('Content-Type')!='application/json' or self.path not in ['/api/chat','/api/tool']:
            return self.reply(400,{})
        try:
            length=int(self.headers.get('Content-Length','0'))
            if not 0<length<=32000: raise ValueError
            data=json.loads(self.rfile.read(length))
            if self.path=='/api/tool': return self.reply(200,classroom.tool(data))
            return self.reply(*classroom.chat(data))
        except (ValueError,KeyError,TypeError):
            return self.reply(400,{'error':'输入或返回格式有误，请检查后再操作。'})
        except Exception:
            return self.reply(503,{'error':'课堂服务未完成本次请求。已保留调用记录。'})

if __name__=='__main__':
    classroom=Classroom(sys.argv[1])
    server=ThreadingHTTPServer(('127.0.0.1',0),Page)
    print(f'http://127.0.0.1:{server.server_port}/',flush=True)
    server.serve_forever()
