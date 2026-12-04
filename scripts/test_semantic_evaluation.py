"""Metric fixtures are synthetic unit tests, never real retrieval evidence."""
import copy
import json
import os
from pathlib import Path
import tempfile
import unittest

import semantic_evaluation as ev


ROOT = Path(os.environ.get('SEMANTIC_TEST_ROOT', Path(__file__).resolve().parent.parent))
GOLD = ROOT / 'document-parser/testdata/semantic-v2/development-questions.json'
ARCHIVE = ROOT / 'document-parser/testdata/semantic-v2/candidate-inputs.zip'
FORMAL = ROOT / 'document-parser/testdata/semantic-v2/formal-questions.json'
PINNED_CORPUS = '9eb30648437d404e43cbe05cbc56ec480a8f2939fbb584778bd55c02e99d81fa'


class EvaluationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.bundle = json.loads(GOLD.read_text(encoding='utf8'))
        cls.corpus = ev.load_corpus(ARCHIVE, PINNED_CORPUS)
        cls.set_hash = ev.validate_questions(cls.bundle, cls.corpus)
        cls.formal = json.loads(FORMAL.read_text(encoding='utf8'))
        cls.formal_hash = ev.validate_questions(cls.formal, cls.corpus)

    def rankings(self, perfect=False):
        rows = []
        for q in self.bundle['questions']:
            keys = [r['chunk_key'] for r in q['relevant']] if perfect else []
            rows.append(dict(question_id=q['id'], status='ok' if keys else 'no_sources', hits=self.hits(keys)))
        return dict(format_version=1, question_set_id=self.bundle['id'], question_set_sha256=self.set_hash,
                    corpus_archive_sha256=PINNED_CORPUS, mode='vector', rows=rows)

    def hits(self, keys):
        return [dict(chunk_key=k, quote=self.corpus['chunks'][k]['quote']) for k in keys]

    def test_actual_frozen_sources_and_twenty_annotations(self):
        self.assertEqual(len(self.bundle['questions']), 20)
        self.assertEqual(sum(bool(q['relevant']) for q in self.bundle['questions']), 10)
        self.assertEqual(len(self.corpus['documents']), 106)
        self.assertEqual(len(ev.document_inputs(self.corpus, 'formal')), 1000)
        for q in self.bundle['questions']:
            for ref in q['relevant']:
                c = self.corpus['chunks'][ref['chunk_key']]
                d = self.corpus['documents'][ref['document_key']]
                self.assertEqual(d['body'][c['char_start']:c['char_end']], c['quote'])
                self.assertEqual(c['quote_sha256'], ref['quote_sha256'])
                self.assertEqual(c['cohort'], 'development')

    def test_corpus_byte_drift_rejected_before_scoring(self):
        with tempfile.TemporaryDirectory() as directory:
            altered = Path(directory) / 'changed.zip'
            altered.write_bytes(ARCHIVE.read_bytes() + b'drift')
            with self.assertRaisesRegex(ev.EvaluationError, 'digest differs'):
                ev.load_corpus(altered, PINNED_CORPUS)

    def test_actual_formal_hundred_gold_and_whole_chapter_disjointness(self):
        self.assertEqual(len(self.formal['questions']), 100)
        groups = {k: [q for q in self.formal['questions'] if q['kind'] == k]
                  for k in ('paraphrase', 'exact', 'no_answer')}
        self.assertEqual([len(groups[k]) for k in groups], [50, 30, 20])
        primary_chapters = {q['relevant'][0]['document_key'].rsplit('-', 1)[0] for q in groups['paraphrase']}
        formal_chapters = {k.rsplit('-', 1)[0] for k, d in self.corpus['documents'].items() if d['cohort'] == 'formal'}
        development_chapters = {k.rsplit('-', 1)[0] for k, d in self.corpus['documents'].items() if d['cohort'] == 'development'}
        self.assertEqual(primary_chapters, formal_chapters)
        self.assertEqual(len(primary_chapters), 50)
        self.assertFalse(formal_chapters & development_chapters)
        self.assertFalse({q['query'] for q in self.formal['questions']} & {q['query'] for q in self.bundle['questions']})
        for q in groups['exact']:
            actual_occurrences = {k for k, c in self.corpus['chunks'].items() if c['cohort'] == 'formal' and q['query'] in c['quote']}
            self.assertEqual({r['chunk_key'] for r in q['relevant']}, actual_occurrences)

    def test_formal_macro_uses_eighty_fifty_thirty_and_twenty_counts(self):
        bundle = self.formal
        rows = [dict(question_id=q['id'], status='no_sources', hits=[]) for q in bundle['questions']]
        all_gold = {r['chunk_key'] for q in bundle['questions'] for r in q['relevant']}
        other = [k for k, c in self.corpus['chunks'].items() if c['cohort'] == 'formal' and k not in all_gold][:5]
        # Hand calculation: first paraphrase gets both gold hits; second gets
        # its only gold at rank six; first exact lookup gets one of three at five.
        rows[0].update(status='ok', hits=self.hits([r['chunk_key'] for r in bundle['questions'][0]['relevant']]))
        rows[1].update(status='ok', hits=self.hits(other + [bundle['questions'][1]['relevant'][0]['chunk_key']]))
        rows[50].update(status='ok', hits=self.hits(other[:4] + [bundle['questions'][50]['relevant'][0]['chunk_key']]))
        run = dict(format_version=1, question_set_id=bundle['id'], question_set_sha256=self.formal_hash,
                   corpus_archive_sha256=PINNED_CORPUS, mode='keyword', rows=rows)
        m = ev.score(bundle, self.corpus, run)
        self.assertEqual((m['answerable_count'], m['no_answer_count'], m['correct_empty']), (80, 20, 20))
        self.assertAlmostEqual(m['recall_at_5'], 1 / 60)
        self.assertAlmostEqual(m['mrr_at_10'], 41 / 2400)
        self.assertAlmostEqual(m['paraphrase_recall_at_5'], 1 / 50)
        self.assertAlmostEqual(m['exact_recall_at_5'], 1 / 90)
        with self.assertRaisesRegex(ev.EvaluationError, 'formal questions must never'):
            ev.select_development_threshold(bundle, self.corpus, self.trials())

    def test_gold_failures_count_identity_quote_cohort_and_closed_fields(self):
        operations = [
            lambda b: b['questions'].pop(),
            lambda b: b['questions'][0].update(query=' '),
            lambda b: b['questions'][1].update(id=b['questions'][0]['id']),
            lambda b: b['questions'][1].update(query=b['questions'][0]['query']),
            lambda b: b.update(format_version=True),
            lambda b: b.update(extra='not permitted'),
            lambda b: b['questions'][0]['relevant'][0].update(quote_sha256='0' * 64),
            lambda b: b['questions'][0]['relevant'][0].update(document_key='python-c01-a', chunk_key='python-c01-a:p1'),
            lambda b: b['questions'][0]['relevant'].append(copy.deepcopy(b['questions'][0]['relevant'][0])),
            lambda b: b['questions'][0]['relevant'][0].update(reason=''),
            lambda b: b['questions'][10].update(answer_summary='should not have an answer'),
            lambda b: b['questions'][10].update(absence_reason=None),
            lambda b: b['questions'][0].update(kind='exact'),
        ]
        for alter in operations:
            with self.subTest(alter=operations.index(alter)):
                b = copy.deepcopy(self.bundle); alter(b)
                with self.assertRaises(ev.EvaluationError):
                    ev.validate_questions(b, self.corpus)

    def test_perfect_unit_rankings_and_exact_empty_denominator(self):
        metrics = ev.score(self.bundle, self.corpus, self.rankings(perfect=True))
        self.assertEqual(metrics['answerable_count'], 10)
        self.assertEqual(metrics['no_answer_count'], 10)
        self.assertEqual(metrics['correct_empty'], 10)
        self.assertEqual(metrics['recall_at_5'], 1)
        self.assertEqual(metrics['mrr_at_10'], 1)
        self.assertEqual(metrics['answerability_f1'], 1)
        self.assertIsNone(metrics['exact_recall_at_5'])

    def test_hand_computed_macro_recall_and_rank_ten_window(self):
        run = self.rankings()
        relevant = [[r['chunk_key'] for r in q['relevant']] for q in self.bundle['questions'][:3]]
        all_gold = {r['chunk_key'] for q in self.bundle['questions'] for r in q['relevant']}
        irrelevant = [k for k, c in self.corpus['chunks'].items() if c['cohort'] == 'development' and k not in all_gold][:8]
        # Three hits at rank six only; two of three relevant in top five;
        # one of two relevant at rank five. The other seven answerable rows miss.
        keys = [irrelevant[:5] + [relevant[0][0]],
                [relevant[1][0], irrelevant[0], relevant[1][1]],
                irrelevant[:4] + [relevant[2][0]]]
        for row, selected in zip(run['rows'], keys):
            row.update(status='ok', hits=self.hits(selected))
        metrics = ev.score(self.bundle, self.corpus, run)
        self.assertAlmostEqual(metrics['recall_at_5'], 7 / 60)
        self.assertAlmostEqual(metrics['mrr_at_10'], 41 / 300)
        self.assertEqual(metrics['correct_empty'], 10)
        self.assertEqual(metrics['missed_answer'], 7)

    def test_no_sources_and_false_answers_are_counted_separately(self):
        empty = ev.score(self.bundle, self.corpus, self.rankings())
        self.assertEqual((empty['recall_at_5'], empty['mrr_at_10'], empty['correct_empty'], empty['answerability_f1']), (0, 0, 10, 0))
        run = self.rankings(perfect=True)
        for row in run['rows'][10:12]:
            row.update(status='ok', hits=self.hits(['python-c09-b:p20']))
        m = ev.score(self.bundle, self.corpus, run)
        self.assertEqual((m['correct_empty'], m['false_answer']), (8, 2))
        self.assertAlmostEqual(m['answerability_f1'], 10 / 11)

    def test_failed_dependencies_never_become_correct_no_answers(self):
        for status in ('dependency_error', 'timeout', 'rate_limited', 'unauthorized', 'failed'):
            run = self.rankings(); run['rows'][10]['status'] = status
            with self.assertRaisesRegex(ev.EvaluationError, 'dependency/error'):
                ev.score(self.bundle, self.corpus, run)

    def test_rankings_refuse_incomplete_stale_foreign_duplicate_or_corrupt_hits(self):
        operations = [
            lambda r: r['rows'].pop(),
            lambda r: r['rows'][1].update(question_id=r['rows'][0]['question_id']),
            lambda r: r.update(question_set_sha256='0' * 64),
            lambda r: r.update(mode='automatic-fallback'),
            lambda r: r['rows'][0].update(status='ok'),
            lambda r: r['rows'][0].update(status='ok', hits=self.hits(['python-c01-a:p1'])),
            lambda r: r['rows'][0].update(status='ok', hits=[dict(chunk_key='python-c09-b:p20', quote='a changed quote')]),
            lambda r: r['rows'][0].update(status='ok', hits=self.hits(['python-c09-b:p20'] * 2)),
            lambda r: r['rows'][0].update(status='ok', hits=self.hits(['python-c09-b:p20'] * 11)),
            lambda r: r['rows'][0].update(extra='not permitted'),
        ]
        for alter in operations:
            with self.subTest(alter=operations.index(alter)):
                run = self.rankings(); alter(run)
                with self.assertRaises(ev.EvaluationError):
                    ev.score(self.bundle, self.corpus, run)

    def test_document_embedding_inputs_contain_no_gold_fields(self):
        inputs = ev.document_inputs(self.corpus, 'development')
        self.assertEqual(len(inputs), sum(len(d['paragraphs']) for d in self.corpus['documents'].values() if d['cohort'] == 'development'))
        for item in inputs:
            self.assertEqual(set(item), {'chunk_key', 'input', 'quote_sha256'})
            c = self.corpus['chunks'][item['chunk_key']]
            self.assertEqual(item['input'], c['title'] + '\n' + c['quote'])
            self.assertEqual(item['quote_sha256'], c['quote_sha256'])
        with self.assertRaises(ev.EvaluationError):
            ev.document_inputs(self.corpus, 'both')

    def trials(self):
        # Synthetic unit metrics only; no threshold has actually been calibrated.
        m = ev.score(self.bundle, self.corpus, self.rankings())
        return [dict(cosine=i / 100, gap=j / 100, metrics=copy.deepcopy(m))
                for i in range(35, 86, 5) for j in range(0, 13, 2)]

    def test_precommitted_grid_and_deterministic_ties(self):
        trials = self.trials()
        picked = ev.select_development_threshold(self.bundle, self.corpus, trials)
        self.assertEqual((picked['cosine'], picked['gap']), (0.85, 0.12))
        trials[0]['metrics'].update(answerability_f1=0.2, recall_at_5=0.1, mrr_at_10=0.1)
        picked = ev.select_development_threshold(self.bundle, self.corpus, trials)
        self.assertEqual((picked['cosine'], picked['gap']), (0.35, 0))
        trials[1]['metrics'].update(answerability_f1=0.2, recall_at_5=0.2, mrr_at_10=0.1)
        self.assertIs(ev.select_development_threshold(self.bundle, self.corpus, trials), trials[1])
        trials[0]['metrics'].update(recall_at_5=0.2, mrr_at_10=0.3)
        self.assertIs(ev.select_development_threshold(self.bundle, self.corpus, trials), trials[0])
        trials[1]['metrics'].update(mrr_at_10=0.3, false_answer=1)
        self.assertIs(ev.select_development_threshold(self.bundle, self.corpus, trials), trials[0])

    def test_calibration_refuses_formal_incomplete_nan_and_replaced_gold(self):
        operations = [
            lambda t: t.pop(),
            lambda t: t[0]['metrics'].update(cohort='formal'),
            lambda t: t[0]['metrics'].update(answerable_count=80),
            lambda t: t[0]['metrics'].update(question_set_sha256='0' * 64),
            lambda t: t[0]['metrics'].update(answerability_f1=float('nan')),
            lambda t: t[0].update(cosine=0.1),
            lambda t: t[0].update(cosine=True),
            lambda t: t[0].update(cosine=t[1]['cosine'], gap=t[1]['gap']),
        ]
        for alter in operations:
            with self.subTest(alter=operations.index(alter)):
                trials = self.trials(); alter(trials)
                with self.assertRaises(ev.EvaluationError):
                    ev.select_development_threshold(self.bundle, self.corpus, trials)


if __name__ == '__main__':
    unittest.main(verbosity=2)
