"""Bounded private HTTP transport; no environment, model keys or startup IO."""
import hmac
from http.server import BaseHTTPRequestHandler, HTTPServer
import http.client
import json
import re
import socket
from socketserver import ThreadingMixIn
import threading
import time
import sys
import uuid

from gateway_core import Failure, request as validate_request


class HeaderReader:
    def __init__(self, stream):self.stream=stream;self.remaining=8192
    def readline(self, size=-1):
        if self.remaining is None:return self.stream.readline(size)
        size=min(self.remaining+1,size) if size>=0 else self.remaining+1
        line=self.stream.readline(size);self.remaining-=len(line)
        if self.remaining<0:raise http.client.LineTooLong('headers')
        return line
    def __getattr__(self, key):return getattr(self.stream,key)


class Handler(BaseHTTPRequestHandler):
    protocol_version='HTTP/1.1'
    def setup(self):
        super().setup()
        self.started=time.monotonic();self.connection.settimeout(2)
        self.request_id=uuid.uuid4().hex;self.purpose=None;self.model_timings=None
        self.rfile=HeaderReader(self.rfile)
        self.read_timer=threading.Timer(2,self.abort);self.read_timer.daemon=True;self.read_timer.start()
    def abort(self):
        try:self.connection.shutdown(socket.SHUT_RDWR)
        except OSError:pass
    def finish(self):
        self.read_timer.cancel();self.read_timer.join(0.05)
        super().finish()
    def handle_one_request(self):
        try:super().handle_one_request()
        except (http.client.HTTPException,ValueError):
            self.reply(400,Failure(400,'invalid_request').body)
    def parse_request(self):
        ok=super().parse_request()
        self.rfile.remaining=None
        return ok
    def log_message(self,*args):pass
    def send_error(self,*args,**kwargs):self.reply(400,Failure(400,'invalid_request').body)
    def reply(self,status,body):
        self.close_connection=True
        usage=body.get('usage') if status==200 else None
        self.server.audit({'event':'request_complete','service':'model-gateway','request_id':self.request_id,
                           'operation':'embeddings' if self.purpose else 'local', 'purpose':self.purpose,
                           'status':status,'reason':body.get('reason','ok'),
                           'duration_ms':round((time.monotonic()-self.started)*1000,3),
                           'prompt_tokens':usage['prompt_tokens'] if usage else None,
                           'total_tokens':usage['total_tokens'] if usage else None,
                           'provider_cost_usd':usage['provider_cost_usd'] if usage else None,
                           'budget_units':usage['budget_units'] if usage else None,
                           'attempt_state':body.get('attempt_state','settled' if usage else 'absent'),
                           **({'model_timings':self.model_timings} if self.model_timings is not None else {})})
        raw=json.dumps(body,ensure_ascii=False,allow_nan=False,separators=(',',':')).encode('utf8')
        try:
            self.send_response_only(status)
            for k,v in [('Content-Type','application/json'),('Content-Length',str(len(raw))),('Cache-Control','no-store'),('X-Content-Type-Options','nosniff'),('Connection','close')]:self.send_header(k,v)
            self.end_headers();self.wfile.write(raw)
        except OSError:pass
    def route(self, method):
        try:
            auth=self.headers.get_all('Authorization') or []
            if len(auth)!=1 or not auth[0].isascii() or not hmac.compare_digest(auth[0],'Bearer '+self.server.token):
                raise Failure(401,'unauthenticated')
            lengths=self.headers.get_all('Content-Length') or []
            if len(lengths)>1 or self.headers.get_all('Transfer-Encoding') or self.headers.get_all('Expect'):
                raise Failure(400,'invalid_request')
            text=lengths[0] if lengths else '0'
            if not re.fullmatch('[0-9]{1,7}',text) or int(text)>1048576:raise Failure(400,'invalid_request')
            size=int(text)
            if method=='GET' and self.path=='/internal/health' and size==0:
                self.read_timer.cancel()
                self.reply(200,self.server.gateway.health());return
            if method!='POST' or self.path!='/internal/embeddings' or len(lengths)!=1:
                raise Failure(400,'invalid_request')
            content=self.headers.get_all('Content-Type') or []
            if len(content)!=1 or not re.fullmatch(r'application/json(?:;\s*charset=utf-8)?',content[0],re.I):
                raise Failure(400,'invalid_request')
            raw=self.rfile.read(size)
            if len(raw)!=size:raise Failure(400,'invalid_request')
            self.read_timer.cancel()
            self.purpose=validate_request(raw)['purpose']
            self.reply(200,self.server.gateway.embed(raw,started=self.started,timing_observer=self.capture_timings))
        except Failure as error:self.reply(error.status,error.body)
        except (OSError,ValueError):self.reply(400,Failure(400,'invalid_request').body)
    def do_GET(self):self.route('GET')
    def do_POST(self):self.route('POST')
    def capture_timings(self, value):self.model_timings=value


class Server(ThreadingMixIn, HTTPServer):
    daemon_threads=False
    block_on_close=True
    request_queue_size=8
    def __init__(self, address, gateway, token, audit=None):
        if type(token) is not str or not re.fullmatch('[0-9a-f]{64}',token):raise ValueError('gateway configuration unavailable')
        self.gateway,self.token=gateway,token
        self.audit=audit if audit is not None else self.write_event
        self.connections=threading.BoundedSemaphore(8)
        super().__init__(address,Handler)
    @staticmethod
    def write_event(value):
        sys.stdout.write(json.dumps(value,separators=(',',':'),allow_nan=False)+'\n');sys.stdout.flush()
    def process_request(self,request,address):
        if not self.connections.acquire(blocking=False):
            self.shutdown_request(request);return
        try:super().process_request(request,address)
        except BaseException:self.connections.release();raise
    def process_request_thread(self,request,address):
        try:super().process_request_thread(request,address)
        finally:self.connections.release()
    def handle_error(self,*args):pass
    def stop(self):
        self.gateway.stop()
        self.shutdown()
        self.server_close()
