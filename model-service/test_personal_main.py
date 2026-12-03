import http.client
import json
import threading
import unittest
from unittest.mock import patch

from personal_main import make_server
from gateway_core import PROFILE


class PersonalDeployment(unittest.TestCase):
    def setUp(self):
        self.server = make_server(('127.0.0.1', 0), 'a'*64, audit=lambda event: None)
        self.thread = threading.Thread(target=self.server.serve_forever, kwargs={'poll_interval': .01})
        self.thread.start()

    def tearDown(self):
        self.server.shutdown(); self.server.server_close(); self.thread.join()

    def request(self, path, token='a'*64, method='POST', body=b'{}'):
        connection = http.client.HTTPConnection('127.0.0.1', self.server.server_port, timeout=3)
        try:
            connection.request(method, path, body=None if method=='GET' else body,
                               headers={'Authorization':'Bearer '+token,'Content-Type':'application/json'})
            response = connection.getresponse()
            return response.status, json.loads(response.read())
        finally: connection.close()

    def test_no_platform_keys_required_and_probe_authenticated(self):
        self.assertEqual(self.request('/internal/health',method='GET'),(200,{'status':'ready','profile_id':PROFILE}))
        self.assertEqual(self.request('/internal/health',token='bad',method='GET')[0],401)

    def test_platform_requests_fail_without_provider_send(self):
        with patch('personal_models.call', side_effect=AssertionError('No provider allowed')):
            for path in ['/internal/embeddings','/internal/generate','/internal/vision']:
                status,body=self.request(path)
                self.assertEqual(status,503)
                self.assertEqual(body['reason'],'platform_not_configured')
                self.assertEqual(self.request(path,token='bad')[0],401)

    def test_personal_route_uses_existing_validator_and_does_not_fallback(self):
        self.assertEqual(self.request('/internal/personal-model',token='bad')[0],401)
        self.assertEqual(self.request('/internal/personal-model')[1]['state'],'unsupported')
        with patch('personal_main.personal_models.handle',side_effect=lambda handler:handler.reply(502,{'reason':'personal_provider_failed'})) as call:
            self.assertEqual(self.request('/internal/personal-model')[0],502)
            self.assertEqual(call.call_count,1)


if __name__=='__main__': unittest.main()
