"""DI-SC-18/22/24 source-input-v2; no project model calls or real wallet."""
import json
import unittest
from unittest.mock import patch

import embeddings as e
import gateway_core as gateway
import test_gateway_core as core_fixtures
import test_gateway_http as http_fixtures


LONGEST = '😀'*200+'\n'+'😀'*4096


class SourceInputTests(unittest.TestCase):
    def test_explicit_document_bound_preserves_full_context_reservation(self):
        self.assertEqual(len(LONGEST.encode('utf8')),17185)
        self.assertEqual(e.input_bound([LONGEST],purpose='document'),4096)
        self.assertEqual(e.input_bound(['x'*16384]*8,purpose='document'),32768)
        for inputs in [[LONGEST+'x'],['x'*16384]*8+['x'],['x']*17]:
            with self.assertRaises(e.EmbeddingError):e.input_bound(inputs,purpose='document')
        for purpose in [None,'query','calibration_batch']:
            with self.assertRaises(e.EmbeddingError):e.input_bound(['x'*12289],purpose=purpose)
        self.assertEqual(e.CONTEXT,40960)
        self.assertEqual(e.input_bound(['x']*16),65536)

    def test_gateway_exact_utf8_bound_and_query_controls(self):
        value={'attempt_id':'1'*32,'profile_id':gateway.PROFILE,'purpose':'document','inputs':[LONGEST]}
        raw=json.dumps(value,ensure_ascii=False).encode('utf8')
        self.assertEqual(gateway.request(raw)['inputs'],[LONGEST])
        for inputs in [[LONGEST+'x'],['a\x00'],['a\x85'],['x'*16384]*8+['x']]:
            with self.assertRaises(gateway.Failure):gateway.request(json.dumps({**value,'inputs':inputs}).encode())
        with self.assertRaises(gateway.Failure):gateway.request(json.dumps({**value,'purpose':'query'}).encode())
        with self.assertRaises(gateway.Failure):gateway.request(json.dumps({**value,'purpose':'calibration_batch'}).encode())

    def test_real_client_document_preflight_reaches_transport_without_truncation(self):
        fixture=core_fixtures.CoreTests();fixture.setUp()
        try:
            before=fixture.wallet.state();client=e.Client('x'*32,fixture.wallet)
            class Reached(Exception):pass
            with patch.object(e,'resolve',side_effect=Reached):
                with self.assertRaises(Reached):client.embed([LONGEST],'1'*32,purpose='document')
                with self.assertRaises(e.EmbeddingError):client.embed([LONGEST+'x'],'2'*32,purpose='document')
                with self.assertRaises(e.EmbeddingError):client.embed(['x'*12289],'3'*32,purpose='calibration_batch')
            self.assertEqual(before,fixture.wallet.state())
        finally:fixture.tearDown()

    def test_actual_private_http_accepts_complete_source_and_rejects_extra_byte(self):
        fixture=http_fixtures.HTTPTests();fixture.setUp()
        try:
            request={'attempt_id':'4'*32,'profile_id':gateway.PROFILE,'purpose':'document','inputs':[LONGEST]}
            status,body,headers=fixture.call('POST','/internal/embeddings',json.dumps(request,ensure_ascii=False).encode())
            self.assertEqual(status,200);self.assertEqual(fixture.fixture.calls,1)
            request={**request,'attempt_id':'5'*32,'inputs':[LONGEST+'x']}
            status,body,headers=fixture.call('POST','/internal/embeddings',json.dumps(request,ensure_ascii=False).encode())
            self.assertEqual(status,400);self.assertEqual(fixture.fixture.calls,1)
        finally:fixture.tearDown()


if __name__=='__main__':unittest.main()
