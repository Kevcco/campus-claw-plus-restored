"""Exact same-model aliases; no provider traffic or real money."""
import unittest
import embeddings as e


class IdentityTests(unittest.TestCase):
    def response(self,model):
        return dict(model=model,object='list',data=[dict(object='embedding',index=0,embedding=[1]+[0]*4095)])
    def test_official_upstream_name_has_the_same_validated_vector_identity(self):
        first=e.vectors(self.response(e.MODEL),1)
        second=e.vectors(self.response('Qwen/Qwen3-Embedding-8B'),1)
        self.assertEqual(first,second)
        self.assertEqual(len(second[0]),4096)
    def test_bare_other_size_suffix_and_arbitrary_model_do_not_become_aliases(self):
        for name in ('Qwen3-Embedding-8B','qwen3-embedding-8b','Qwen/Qwen3-Embedding-4B',
                     'Qwen/Qwen3-Embedding-8B:latest','QWEN/QWEN3-EMBEDDING-8B','another-model',None):
            with self.subTest(name=name),self.assertRaises(e.EmbeddingError):e.vectors(self.response(name),1)
    def test_offline_batch_more_than_four_refuses_before_dns_or_reservation(self):
        client=e.Client.__new__(e.Client)
        with self.assertRaisesRegex(e.EmbeddingError,'calibration batch too large'):
            client.embed(['synthetic']*5,'a'*32,purpose='calibration_batch')


if __name__=='__main__':unittest.main(verbosity=2)
