"""RQ-01 frozen real annotation checks; no retrieval score or paid calls."""
import copy
import json
import unittest
from build_rag_quality_corpus import DIRECTORY, artifacts, compile_corpus, prior_query_review
from rag_quality import InvalidEvidence, digest, validate_dataset


class CorpusTests(unittest.TestCase):
    def setUp(self):
        self.authoring=json.loads((DIRECTORY/'authoring.json').read_bytes())
        self.data=json.loads((DIRECTORY/'dataset.json').read_bytes())

    def test_frozen_files_are_reproducible_and_strata_are_exact(self):
        data=compile_corpus(self.authoring)
        self.assertEqual(data,self.data)
        for name,raw in artifacts(data).items():self.assertEqual((DIRECTORY/name).read_bytes(),raw)
        self.assertEqual(digest(data),json.loads((DIRECTORY/'freeze.json').read_bytes())['dataset_sha256'])
        validate_dataset(data,formal=True)
        self.assertEqual(sum(q['kind']=='multi' and q['split']=='formal' for q in data['questions']),10)
        self.assertTrue(all(len(q['gold'])>=2 for q in data['questions'] if q['kind']=='multi'))

    def test_historical_dedup_and_authorship_are_not_blind_quality_claims(self):
        history=prior_query_review(self.data)
        self.assertEqual(len(history),3)
        self.assertTrue(all(h['queries']>0 for h in history))
        self.assertFalse(self.data['independent_blind_review'])
        self.assertEqual(self.data['author'],'Codex')

    def test_source_inputs_exclude_questions_and_gold(self):
        docs=json.loads(artifacts(self.data)['documents.json'])['documents']
        self.assertEqual(len(docs),28)
        self.assertTrue(all(set(d)=={'key','split','title','paragraphs'} for d in docs))
        body='\n'.join(p for d in docs for p in d['paragraphs'])
        self.assertTrue(all(q['query'] not in body for q in self.data['questions'] if q['kind']=='unanswerable'))

    def test_corrupted_multi_gold_or_copied_source_fails(self):
        bad=copy.deepcopy(self.authoring);bad['families'][0]['questions'][3][1]=[0]
        with self.assertRaises(InvalidEvidence):compile_corpus(bad)
        bad=copy.deepcopy(self.data);s=next(s for s in bad['sources'] if s['split']=='formal')
        s['text']=bad['sources'][0]['text']
        with self.assertRaises(InvalidEvidence):validate_dataset(bad)

    def test_exact_query_has_real_literal_evidence(self):
        sources={s['id']:s for s in self.data['sources']}
        for q in self.data['questions']:
            if q['kind']=='exact':self.assertTrue(any(q['query'] in sources[g['source_id']]['text'] for g in q['gold']))
            for g in q['gold']:
                s=sources[g['source_id']];self.assertEqual(s['text'][g['start']:g['end']],s['text'])
                self.assertEqual(s['family'],q['family'])


if __name__=='__main__':unittest.main()
