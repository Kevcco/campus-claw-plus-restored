import json
import math
import types
import unittest
import test_gateway_core as fixtures
from gateway_core import Failure, safe_timings


class TimingTests(unittest.TestCase):
    def setUp(self):
        self.fixture=fixtures.CoreTests();self.fixture.setUp()
    def tearDown(self):self.fixture.tearDown()

    def test_closed_fields_refuse_strings_nonfinite_negative_and_secrets(self):
        client=types.SimpleNamespace(timings={'stage':'headers','dns_ms':1.2,'connect_tls_ms':.1,
            'headers_ms':math.nan,'body_ms':math.inf,'send_ms':-1,'response_bytes':True,
            'credential':'private fixture','input':'course question','url':'foreign URL'})
        value=safe_timings(client,.3)
        self.assertEqual(value,{'stage':'headers','elapsed_ms':300.,'dns_ms':1.2,'connect_tls_ms':.1})
        client.timings={'stage':'private fixture','dns_ms':'private fixture'}
        self.assertEqual(safe_timings(client,0),{'elapsed_ms':0.})

    def test_success_observes_elapsed_without_changing_response_or_charge(self):
        events=[];result=self.fixture.gateway.embed(self.fixture.raw(),timing_observer=events.append)
        self.assertEqual(len(events),1);self.assertGreater(events[0]['elapsed_ms'],0)
        self.assertNotIn('model_timings',result);self.assertEqual(self.fixture.wallet.state()['charged'],1)

    def test_unknown_fee_failure_still_observes_without_exposing_exception(self):
        events=[];self.fixture.unknown=True
        original=self.fixture.gateway._factory
        def factory(*args):
            client=original(*args)
            client.timings={'stage':'headers','connect_tls_ms':.1,'send_ms':.2}
            return client
        self.fixture.gateway._factory=factory
        with self.assertRaises(Failure) as caught:
            self.fixture.gateway.embed(self.fixture.raw(),timing_observer=events.append)
        self.assertEqual(caught.exception.body['attempt_state'],'unknown')
        self.assertEqual(len(events),1);self.assertGreater(events[0]['elapsed_ms'],0)
        self.assertEqual(events[0]['stage'],'headers');self.assertEqual(events[0]['connect_tls_ms'],.1)
        self.assertNotIn('synthetic unavailable',json.dumps(events))
        self.assertEqual(self.fixture.wallet.state()['held'],4096)

    def test_broken_observer_cannot_turn_settled_success_into_failure(self):
        def broken(value):raise RuntimeError('private fixture')
        result=self.fixture.gateway.embed(self.fixture.raw(),timing_observer=broken)
        self.assertEqual(result['dimensions'],4096)
        self.assertEqual(self.fixture.wallet.state()['charged'],1)


if __name__=='__main__':unittest.main()
