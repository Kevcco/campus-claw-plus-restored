"""Fixed DoH policy unit tests; synthetic answers, no network/model calls."""
from copy import deepcopy
import time
import unittest
from unittest.mock import patch
import google_embeddings as g
import embeddings as e


class DNSTests(unittest.TestCase):
    def setUp(self):self.saved=g._cache;g._cache=(0,())
    def tearDown(self):g._cache=self.saved
    def response(self):
        return dict(Status=0,Question=[dict(name='openrouter.ai.',type=1)],Answer=[dict(name='openrouter.ai.',type=1,TTL=300,data='1.1.1.1')])
    def test_only_fixed_native_public_answers_and_bounded_ttl(self):
        self.assertEqual(g.answer(self.response()),(['1.1.1.1'],60))
        for change in [lambda d:d.update(Status=2),lambda d:d['Question'][0].update(name='other.invalid'),
                       lambda d:d['Answer'][0].update(data='198.18.0.1'),lambda d:d['Answer'][0].update(data='127.0.0.1'),
                       lambda d:d['Answer'][0].update(data='2606:4700:4700::1111'),lambda d:d['Answer'][0].update(type=5),
                       lambda d:d['Answer'][0].update(name='another.invalid'),lambda d:d['Answer'][0].update(TTL=-1),
                       lambda d:d['Answer'].append(dict(name='openrouter.ai.',type=1,TTL=30,data='10.0.0.1'))]:
            value=self.response();change(value)
            with self.assertRaises(e.EmbeddingError):g.answer(value)
    def test_cache_is_dns_only_and_expiry_does_not_fallback(self):
        with patch.object(g,'fetch',return_value=(['1.1.1.1'],60)) as fetch:
            self.assertEqual(g.resolve(time.monotonic()+2),['1.1.1.1'])
            self.assertEqual(g.resolve(time.monotonic()+2),['1.1.1.1'])
            self.assertEqual(fetch.call_count,1)
        g._cache=(time.monotonic()-1,('1.1.1.1',))
        with patch.object(g,'fetch',side_effect=OSError('no public body may escape')):
            with self.assertRaisesRegex(e.EmbeddingError,'^Trusted DNS unavailable$'):g.resolve(time.monotonic()+2)
    def test_tampered_cache_and_expired_budget_refuse(self):
        g._cache=(time.monotonic()+30,('198.18.0.1',))
        with self.assertRaises(e.EmbeddingError):g.resolve(time.monotonic()+2)
        with self.assertRaises(e.EmbeddingError):g.resolve(time.monotonic()-1)
    def test_singleflight_wait_is_bounded(self):
        g._lock.acquire()
        try:
            started=time.monotonic()
            with self.assertRaises(e.EmbeddingError):g.resolve(started+0.02)
            self.assertLess(time.monotonic()-started,0.2)
        finally:g._lock.release()
    def test_explicit_client_uses_trusted_resolver_not_system(self):
        with patch.object(g,'resolve',return_value=['1.1.1.1']) as selected,patch.object(e,'resolve',side_effect=AssertionError('No fallback')):
            self.assertEqual(g.GoogleClient.resolve(None,123),['1.1.1.1']);selected.assert_called_once_with(123)


if __name__=='__main__':unittest.main(verbosity=2)
