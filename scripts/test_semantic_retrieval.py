"""Synthetic basis vectors only; not evidence of real retrieval quality."""
from array import array
import math
import unittest
import semantic_evaluation as ev
import semantic_retrieval as r


def basis(a,b=0):return array('f',[a,b]+[0]*4094)


class RetrievalTests(unittest.TestCase):
    def test_exact_cosine_and_stable_source_ties(self):
        chunks=[dict(key=str(i),quote='course') for i in range(12)]
        vectors={str(i):basis(1) for i in range(12)}
        ranking=r.rank('unmatched',chunks,vectors,basis(1))
        self.assertEqual(r.select_hits(ranking,'vector',0.85,0),[str(i) for i in range(10)])
        self.assertEqual(r.select_hits(ranking,'vector',0.85,0.02),[])
        self.assertEqual(r.select_hits(ranking,'hybrid',0.85,0.02),[])
    def test_literal_semantics_and_eligible_hybrid_are_explicit(self):
        chunks=[dict(key=str(i),quote='Needle' if i==4 else 'course') for i in range(12)]
        vectors={str(i):basis(0.8,0.6) for i in range(12)}
        ranking=r.rank('Needle',chunks,vectors,basis(1))
        self.assertEqual(r.select_hits(ranking,'keyword',0.85,0),['4'])
        self.assertEqual(r.select_hits(ranking,'hybrid',0.85,0),['4'])
        self.assertEqual(r.select_hits(ranking,'vector',0.85,0),[])
        self.assertEqual(r.rank('needle',chunks,vectors,basis(1))['keyword'],[])
    def test_rrf_uses_both_rankings_and_source_ties(self):
        ranking=dict(keyword=['b','a'],vector=[('a',0.9),('b',0.85)]+[(str(i),0.5) for i in range(8)],order={'a':0,'b':1,**{str(i):i+2 for i in range(8)}})
        self.assertEqual(r.select_hits(ranking,'hybrid',0.7,0.02)[:2],['a','b'])
    def test_binary_vectors_reject_wrong_size_nonfinite_and_wrong_norm(self):
        good=basis(1);self.assertEqual(len(r.decode_vector(good.tobytes())),4096)
        for raw in (b'wrong',basis(0).tobytes(),basis(math.nan).tobytes(),basis(0.8).tobytes()):
            with self.assertRaises(ev.EvaluationError):r.decode_vector(raw)
    def test_formal_rankings_cannot_enter_development_selection(self):
        with self.assertRaises(ev.EvaluationError):r.ranking_result({'cohort':'formal'},{},{},'hybrid',0.7,0.02)


if __name__=='__main__':unittest.main(verbosity=2)
