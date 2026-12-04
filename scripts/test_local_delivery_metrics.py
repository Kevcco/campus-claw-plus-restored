"""D5 fixed-time boundaries for the real ingress collector and dependency observer."""
import json
import unittest
from datetime import datetime, timezone

from local_delivery_metrics import DEDUP, HTTPAlerts, Rule, window


def row(t, status=200, duration=100, route='/health', stream=False):
    return json.dumps({'ts':datetime.fromtimestamp(t,timezone.utc).isoformat(),
        'completed_at':str(t),'module':'frontend','message':'request completed','method':'GET','path':route,
        'status':str(status),'seconds':str(duration/1000),'stream':'1' if stream else '0'})


class Metrics(unittest.TestCase):
    def evaluate(self, codes, duration=100):
        end = 900
        report = window((row(end, code, duration) for code in codes), end)
        return report, HTTPAlerts().evaluate(report,end)

    def test_error_rate_and_sample_quality(self):
        for size, quality in [(19, 'insufficient_data'), (20, 'sufficient_data')]:
            metrics, flags = self.evaluate([503]*size)
            self.assertEqual((metrics['quality'], metrics['error_rate']), (quality,1))
            self.assertEqual(flags['error_rate']['event'],'firing')
            self.assertFalse(flags['latency']['active'])
        for failures, expected in [(1,False),(2,True)]:
            m,f = self.evaluate([503]*failures+[404]*(20-failures))
            self.assertEqual(m['error_rate'],failures/20)
            self.assertEqual(f['error_rate']['active'],expected)

    def test_p95_in_milliseconds_for_all_nonempty_windows(self):
        for n in (19,20):
            for ms in (500,501):
                metrics,flags = self.evaluate([404]*n,ms)
                self.assertEqual(metrics['routes'][0]['p95_ms'],ms)
                self.assertEqual(flags['latency']['active'], ms>500)
        # One slow sample is above nearest-rank 95th in a window of 20.
        r = window([row(990,duration=500)]*19+[row(990,duration=2000)],1000)
        self.assertEqual(r['routes'][0]['p95_ms'],500)

    def test_window_boundary_and_sse_separation(self):
        metrics = window([row(0),row(300,duration=5100,stream=True),row(100,duration=30),row(301)],300)
        self.assertEqual(metrics['count'],2)
        self.assertEqual([r['p95_ms'] for r in metrics['routes']],[30,5100])
        self.assertFalse(HTTPAlerts().evaluate(metrics,300)['latency']['active'])
        with self.assertRaises(ValueError):
            window([row(300,route='/api/v1/documents/12345')],300)

    def test_no_data_cannot_recover_or_produce_zero_percent(self):
        empty,flags = self.evaluate([])
        self.assertEqual((empty['quality'],empty['error_rate'],empty['routes']),('no_data',None,[]))
        self.assertFalse(flags['error_rate']['active'])
        alerts = HTTPAlerts()
        bad = window([row(300,503)],300)
        good = window([row(300)],300)
        for end,m,expected in [(300,bad,'firing'),(600,good,None),(900,empty,None),
                               (1200,good,None),(1500,good,None),(1800,good,'recovered')]:
            self.assertEqual(alerts.evaluate(m,end)['error_rate']['event'],expected)
        with self.assertRaises(ValueError):
            alerts.evaluate(good,1800)

    def test_overlapping_slides_detect_promptly_but_only_full_periods_recover(self):
        rules = HTTPAlerts()
        good = window([row(900)],900)
        bad = window([row(900,503)],900)
        self.assertFalse(rules.evaluate(good,900)['error_rate']['active'])
        self.assertEqual(rules.evaluate(bad,930)['error_rate']['event'],'firing')
        for t in range(960,1830,30):
            self.assertTrue(rules.evaluate(good,t)['error_rate']['active'])
        self.assertEqual(rules.evaluate(good,1830)['error_rate']['event'],'recovered')

    def test_dedup_counts_events_and_recovers(self):
        r = Rule()
        self.assertEqual([r.sample(True,at) for at in (0,300,600,DEDUP)],
                         ['firing',None,None,'firing'])
        self.assertEqual(r.occurrences,4)
        self.assertEqual([r.sample(False,at) for at in (1200,1500,1800)],[None,None,'recovered'])

    def test_dependency_threshold_reset_and_minimum_recovery(self):
        r = Rule(failures=3)
        sequence = [True,True,False,True,True,True,True,False,False,True,False,False,False]
        got = [r.sample(v,i) for i,v in enumerate(sequence)]
        self.assertEqual([(i,x) for i,x in enumerate(got) if x],[(5,'firing'),(12,'recovered')])


if __name__ == '__main__':
    unittest.main()
