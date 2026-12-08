"""Acceptance and negative cases for the bounded verifier, never touch Docker."""
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from portable_images import build_contexts
from verify_risk import admission, runtime_guard, validate_load, owned_name, completed_tests, REQUIRED


class RiskGuards(unittest.TestCase):
    def test_cached_oci_layout_has_no_drive_prefix_on_windows(self):
        project = Path(__file__).resolve().parents[1]
        with tempfile.TemporaryDirectory(prefix='oci-context-test-', dir=project) as directory:
            fixture = Path(directory)
            dockerfile = fixture / 'Dockerfile'
            image = 'golang@sha256:' + 'a' * 64
            dockerfile.write_text('FROM ' + image + '\n', encoding='utf-8')
            layout = fixture / 'layout'
            with patch('portable_images.local_base', return_value=layout) as cached:
                text, flags = build_contexts(dockerfile, fixture, None, None)
            self.assertEqual(cached.call_args.args[0], image)
            self.assertEqual(text, 'FROM portable-base-0\n')
            expected = layout.relative_to(project) if os.name == 'nt' else layout
            self.assertEqual(flags, ['--build-context', 'portable-base-0=oci-layout://' + expected.as_posix() + ':base'])

    def test_startup_capacity_independent_of_existing_projects(self):
        for rows in [[], [dict(project='unrelated')], [dict(project='other')]*12]:
            admission(rows,3584,2048)
        for docker,host in [(3583,2048),(3584,2047)]:
            with self.assertRaises(RuntimeError): admission([],docker,host)

    def test_runtime_memory_stops_before_hard_limit(self):
        row=dict(current_bytes=86,limit_bytes=100,oom=0,oom_kill=0)
        self.assertEqual(runtime_guard(1600,1200,[row]),1)
        with self.assertRaises(RuntimeError):runtime_guard(1600,1200,[row],1)
        for wsl,host in [(1535,1200),(1600,1023)]:
            with self.assertRaises(RuntimeError):runtime_guard(wsl,host,[])
        with self.assertRaises(RuntimeError):runtime_guard(1600,1200,[dict(row,oom_kill=1)])

    def test_cleanup_target_is_exact_run_not_global(self):
        self.assertTrue(owned_name('campus-risk-012345abcdef-run'))
        for value in ['campus-wiring-2be121a1d299','../campus-risk-012345abcdef','campus-risk-*','campus-risk-012345abcdef-other']:
            self.assertFalse(owned_name(value))

    def valid(self):
        return dict(passed=True,stages=[dict(concurrency=n,passed=True,scheduled_seconds=15,elapsed_seconds=15.2,
            total=dict(requests=400,errors=0,p95_ms=100,p99_ms=200),burst_errors=0,burst_requests=n,
            burst_table_delta=[1]*4,rows_unchanged_during_load=True,cases={str(i):dict(requests=100) for i in range(4)}) for n in [25,50,100,200]])

    def test_load_pass_and_wrong_results_fail(self):
        validate_load(self.valid())
        for key,value in [('requests',0),('errors',1),('p95_ms',2001),('p99_ms',5001)]:
            bad=self.valid();bad['stages'][0]['total'][key]=value
            with self.assertRaises(RuntimeError):validate_load(bad)
        for key,value in [('burst_table_delta',[2]*4),('rows_unchanged_during_load',False),('elapsed_seconds',1),('burst_errors',1)]:
            bad=self.valid();bad['stages'][0][key]=value
            with self.assertRaises(RuntimeError):validate_load(bad)
        bad=self.valid();bad['stages'].pop()
        with self.assertRaises(RuntimeError):validate_load(bad)

    def test_test_output_not_empty_or_skip(self):
        lines=['--- PASS: '+name+' (1.00s)' for name in REQUIRED]
        lines += ['--- PASS: Suite/AT-SC03-resource-chain-and-own-only-pages (1.00s)', '--- PASS: Suite/AT-SC06-concurrent-same-key-and-canonical-json (1.00s)']
        self.assertEqual(completed_tests('\n'.join(lines)),REQUIRED)
        with self.assertRaises(RuntimeError):completed_tests('PASS')
        with self.assertRaises(RuntimeError):completed_tests('\n'.join(lines).replace('--- PASS: TestRiskBoundedHTTPSLoad','--- SKIP: TestRiskBoundedHTTPSLoad'))


if __name__ == '__main__':unittest.main()
