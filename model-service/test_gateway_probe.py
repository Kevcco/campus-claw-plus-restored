import sys
from pathlib import Path

import json
import socket
import threading
import time
import unittest
from unittest.mock import patch
import gateway_main as m

class ProbeTests(unittest.TestCase):
 def run_server(self,slow):
  listener=socket.socket();listener.bind(('127.0.0.1',0));listener.listen(1);port=listener.getsockname()[1]
  token='a'*64;received=[];errors=[]
  def serve():
   try:
    s,_=listener.accept();s.settimeout(1)
    with s:
     received.append(s.recv(4096))
     if slow:
      for i in range(20):s.sendall(b'x' if i else b'HTTP/1.1 200 OK\r\nX-Drip: ');time.sleep(0.08)
     else:
      body=json.dumps({'status':'ready','profile_id':m.PROFILE}).encode()
      s.sendall(b'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nConnection: close\r\nContent-Length: '+str(len(body)).encode()+b'\r\n\r\n'+body)
   except OSError:pass
   except Exception as e:errors.append(type(e).__name__)
   finally:listener.close()
  t=threading.Thread(target=serve);t.start();actual=socket.create_connection
  def connect(address,timeout):
   self.assertEqual(address,('127.0.0.1',8093));return actual(('127.0.0.1',port),timeout=timeout)
  start=time.monotonic()
  with patch.object(m.socket,'create_connection',side_effect=connect):result=m.probe({'MODEL_GATEWAY_TOKEN':token})
  elapsed=time.monotonic()-start;t.join(2);self.assertFalse(t.is_alive());self.assertFalse(errors)
  self.assertEqual(len(received),1);self.assertIn(('Authorization: Bearer '+token).encode(),received[0])
  return result,elapsed
 def test_real_local_health_probe(self):
  result,elapsed=self.run_server(False);self.assertEqual(result,0);self.assertLess(elapsed,0.5)
 def test_header_drip_cannot_extend_probe_deadline(self):
  result,elapsed=self.run_server(True);self.assertEqual(result,1);self.assertLess(elapsed,0.65)

if __name__=='__main__':unittest.main()
