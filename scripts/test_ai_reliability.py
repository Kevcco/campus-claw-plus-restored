"""AQ-01: batch budget and evaluation isolation, without network or model calls."""
import copy, unittest
from ai_reliability_live import guard
from build_ai_reliability_corpus import build
from rag_quality import validate_dataset, InvalidEvidence

class ReliabilityBatchTests(unittest.TestCase):
    def test_unknown_hold_counts_toward_batch_and_shared_balance(self):
        before=[20_000_000,2_300_095,1_559_040,0]
        guard(before,before,208_896,500_000)
        unknown=[20_000_000,2_300_095,1_959_040,0]
        with self.assertRaises(AssertionError):guard(before,unknown,208_896,500_000)
        with self.assertRaises(AssertionError):guard(before,[20_000_000,2_300_095,0,0],1,500_000)
        with self.assertRaises(AssertionError):guard(before,[20_000_000,19_000_000,1_559_040,0],1,20_000_000)
        with self.assertRaises(AssertionError):guard(before,[20_000_000,2_300_095,1_559_040,1],1,500_000)

    def test_development_and_formal_sources_cannot_cross(self):
        data=build();validate_dataset(data)
        leaked=copy.deepcopy(data)
        formal=next(s for s in leaked['sources'] if s['split']=='formal')
        leaked['questions'][0]['allowed_sources'].append(formal['id'])
        with self.assertRaises(InvalidEvidence):validate_dataset(leaked)
        duplicated=copy.deepcopy(data)
        formal=next(s for s in duplicated['sources'] if s['split']=='formal')
        formal['text']=duplicated['sources'][0]['text']
        with self.assertRaises(InvalidEvidence):validate_dataset(duplicated)

if __name__=='__main__':unittest.main()
