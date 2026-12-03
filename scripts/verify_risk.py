"""Bounded local HTTPS/MySQL risk verification. No live classroom writes or models."""
from __future__ import annotations

from datetime import datetime, timezone
import hashlib
import json
import os
from pathlib import Path
from portable_support import memory as docker_memory, builder, build, ensure_image
import re
import secrets
import subprocess
import sys
import time

ROOT = Path(__file__).resolve().parents[1]
MIB = 1024 * 1024
STAGES = [25, 50, 100, 200]
REQUIRED = [
    'TestRiskHistogramBoundaries',
    'TestATRealHTTPAuthorizationInputsAndIdempotency',
    'TestATBusinessWritePointRollbackAndControlledDeadline',
    'TestRiskBoundedHTTPSLoad',
]


def admission(running, wsl_mib, host_mib):
    if wsl_mib < 3584 or host_mib < 2048:
        raise RuntimeError('Not enough memory to reserve the two bounded test containers')


def runtime_guard(wsl_mib, host_mib, rows, previous_high=0):
    if wsl_mib < 1536 or host_mib < 1024:
        raise RuntimeError('Available memory reached the stop threshold')
    if any(row['oom_kill'] or row['oom'] for row in rows):
        raise RuntimeError('Container memory OOM event; stop without retry')
    high = any(row['current_bytes'] > row['limit_bytes'] * .85 for row in rows)
    high_count = previous_high + 1 if high else 0
    if high_count >= 2:
        raise RuntimeError('Container memory exceeded 85 percent on two samples')
    return high_count


def validate_load(report):
    rows = report.get('stages', [])
    if report.get('passed') is not True or [x.get('concurrency') for x in rows] != STAGES:
        raise RuntimeError('Load stages missing, stopped, or failed')
    for row in rows:
        m = row['total']
        if (not row['passed'] or row['scheduled_seconds'] != 15 or row['elapsed_seconds'] < 15
                or m['requests'] < 200 or m['errors'] != 0 or m['p95_ms'] > 2000
                or m['p99_ms'] > 5000 or row['burst_errors'] != 0
                or row['burst_requests'] != row['concurrency']
                or row['burst_table_delta'] != [1, 1, 1, 1]
                or row['rows_unchanged_during_load'] is not True):
            raise RuntimeError('Load result did not meet the frozen acceptance rules')
        if len(row['cases']) != 4 or sum(x['requests'] for x in row['cases'].values()) != m['requests']:
            raise RuntimeError('Load case accounting mismatch')


def completed_tests(text):
    names = re.findall(r'^--- PASS: (\w+) ', text, re.M)
    if any(name not in names for name in REQUIRED):
        raise RuntimeError('Required risk suite did not actually finish')
    for suffix in ['AT-SC03-resource-chain-and-own-only-pages', 'AT-SC06-concurrent-same-key-and-canonical-json']:
        if not re.search(r'--- PASS: [^\n]*' + re.escape(suffix), text):
            raise RuntimeError('Required authorization/idempotency scenario missing')
    return names


def owned_name(value):
    return bool(re.fullmatch(r'campus-risk-[a-f0-9]{12}(?:-(?:prep|db|run))?', value))


def command(args, timeout=30, ok=True):
    result = subprocess.run(args, cwd=ROOT, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                            timeout=timeout, encoding='utf-8', errors='replace')
    if ok and result.returncode:
        # Commands may mention private mount paths; raw output stays private.
        raise RuntimeError('Command failed: ' + args[0] + ' ' + (args[1] if len(args) > 1 else ''))
    return result


def docker_json(args):
    return json.loads(command(['docker', *args]).stdout)


def container_state():
    ids = command(['docker', 'ps', '-aq']).stdout.split()
    rows = []
    for i in range(0, len(ids), 50):
        # Return only selected state: never return Env or mounts containing keys.
        template = '{{json .Id}}|{{json .Name}}|{{json .State}}|{{json .Config.Labels}}|{{json .Image}}'
        text = command(['docker', 'inspect', '--format', template, *ids[i:i+50]]).stdout
        for line in text.splitlines():
            cid, name, state, labels, image = map(json.loads, line.split('|'))
            rows.append(dict(id=cid, name=name.lstrip('/'), status=state['Status'],
                             running=state['Running'], oom_killed=state['OOMKilled'],
                             health=state.get('Health', {}).get('Status'), image=image,
                             project=(labels or {}).get('com.docker.compose.project', ''),
                             service=(labels or {}).get('com.docker.compose.service', '')))
    return sorted(rows, key=lambda x: x['id'])


def memory(container=None):
    return docker_memory(container)


def cgroup(name):
    if not owned_name(name):
        raise RuntimeError('Unexpected monitoring target')
    raw = command(['docker', 'exec', name, 'sh', '-c',
                   'set -e; cd /sys/fs/cgroup; cat memory.current memory.max; '
                   'if test -f memory.peak; then cat memory.peak; else cat memory.current; fi; '
                   'cat memory.events'], timeout=10).stdout.splitlines()
    events = dict(line.split() for line in raw[3:])
    return dict(name=name, current_bytes=int(raw[0]), limit_bytes=int(raw[1]), peak_bytes=int(raw[2]),
                oom=int(events.get('oom', 0)), oom_kill=int(events.get('oom_kill', 0)))


class Run:
    def __init__(self):
        self.id = 'campus-risk-' + secrets.token_hex(6)
        self.directory = ROOT / 'output/risk-verification' / self.id
        self.directory.mkdir(parents=True)
        self.prep, self.db, self.worker = (self.id + '-' + x for x in ['prep', 'db', 'run'])
        self.created = []
        self.network_created = False
        self.samples = []
        self.report = dict(schema=1, run_id=self.id, started_utc=datetime.now(timezone.utc).isoformat(),
                           command='python scripts/campus.py check', success=False, model_calls=0,
                           limits=dict(go_mib=1536, mysql_mib=1024, cpu_each=2, swap_extra_mib=0,
                                       docker_stop_mib=1536, host_stop_mib=1024, total_timeout_seconds=600),
                           workload_limits=dict(concurrency=STAGES, warmup_seconds=2, measure_seconds=15,
                                                p95_ms=2000, p99_ms=5000, errors=0),
                           phases=[], cleanup=[])
        self.started = time.monotonic()

    def owned(self, name):
        if name not in [self.prep, self.db, self.worker] or not owned_name(name):
            raise RuntimeError('Refuse non-owned container operation')

    def sample(self, names):
        mem = memory(next((name for name in names if command(['docker', 'inspect', '--format', '{{.State.Running}}', name], ok=False).stdout.strip() == 'true'), None))
        rows = []
        for name in names:
            try:
                rows.append(cgroup(name))
            except RuntimeError:
                running = command(['docker', 'inspect', '--format', '{{.State.Running}}', name], ok=False).stdout.strip()
                if running != 'false':
                    raise
        row = dict(seconds=round(time.monotonic()-self.started, 3), **mem, containers=rows)
        self.samples.append(row)
        self.high = runtime_guard(mem['docker_available_mib'], mem['host_available_mib'], rows, getattr(self, 'high', 0))
        if len(self.samples) > 180:
            raise RuntimeError('Memory sample budget exhausted')

    def start(self, name, args):
        self.owned(name)
        self.created.append(name)  # cleanup also covers partially created containers
        command(['docker', 'run', '-d', '--name', name, '--label', 'campus.risk.owner='+self.id, *args], timeout=45)

    def wait(self, name, seconds, monitor):
        deadline = time.monotonic() + seconds
        self.high = 0
        while True:
            state = docker_json(['inspect', '--format', '{{json .State}}', name])
            if not state['Running']:
                raw = command(['docker', 'logs', name], ok=False)
                text = raw.stdout + raw.stderr
                (self.directory / (name.rsplit('-', 1)[-1]+'.log')).write_text(text, encoding='utf-8')
                self.report['phases'].append(dict(name=name.rsplit('-', 1)[-1], exit_code=state['ExitCode'], oom_killed=state['OOMKilled']))
                if state['ExitCode'] != 0 or state['OOMKilled']:
                    raise RuntimeError('Isolated '+name.rsplit('-', 1)[-1]+' phase failed; log preserved')
                return text
            if time.monotonic() > deadline or time.monotonic()-self.started > 600:
                raise RuntimeError('Bounded verification timed out')
            self.sample(monitor)
            time.sleep(3)

    def remove(self, name):
        self.owned(name)
        if name not in self.created:
            return
        check = command(['docker', 'inspect', '--format', '{{index .Config.Labels "campus.risk.owner"}}', name], ok=False)
        if check.returncode == 0:
            if check.stdout.strip() != self.id:
                raise RuntimeError('Refuse cleanup of a different owner')
            command(['docker', 'rm', '-f', '-v', name])
        elif 'No such' not in check.stderr:
            raise RuntimeError('Cannot verify cleanup ownership')
        self.created.remove(name)
        self.report['cleanup'].append(dict(resource=name, removed=True))

    def execute(self):
        # Run guard/evidence negative cases as part of the same command.
        unit = command([sys.executable, '-X', 'utf8', '-m', 'unittest', 'discover', '-s', 'scripts', '-p', 'test_verify_risk.py'], timeout=30)
        self.report['guard_selftests'] = dict(exit_code=unit.returncode, output=unit.stdout+unit.stderr)
        self.before = container_state()
        running = [r for r in self.before if r['running']]
        mem = memory()
        admission(running, mem['docker_available_mib'], mem['host_available_mib'])
        self.report['admission'] = dict(**mem, running_containers=len(running))
        mysql_source = ROOT/'deploy/identity/mysql/Dockerfile'
        mysql_tag = 'campus-portable-mysql:' + hashlib.sha256(mysql_source.read_bytes()).hexdigest()[:16]
        if command(['docker', 'image', 'inspect', mysql_tag], ok=False).returncode:
            print('Building the isolated database from public source...', flush=True)
            with builder(self.directory/'build', self.id) as name:
                build(name, mysql_source.parent, mysql_tag, self.directory/'build-mysql.log')
        mysql = {'image': command(['docker', 'image', 'inspect', '--format', '{{.Id}}', mysql_tag]).stdout.strip()}
        self.report['mysql_image'] = mysql['image']
        self.report['mysql_source_sha256'] = hashlib.sha256(mysql_source.read_bytes()).hexdigest()
        self.report['preparation_seconds'] = round(time.monotonic()-self.started, 3)
        self.started = time.monotonic()
        go = json.loads((ROOT / 'scripts/toolchain.json').read_text(encoding='utf-8'))['goImage']
        ensure_image(go)
        self.report['go_image'] = go
        self.report['source_hashes'] = {}
        for path in ['backend/internal/integration/risk_load_test.go', 'backend/internal/integration/assignment_business_test.go',
                     'backend/internal/integration/identity_test.go', 'backend/internal/integration/fixture/main.go',
                     'scripts/verify_risk.py', 'scripts/verify-risk.mjs', 'scripts/test_verify_risk.py',
                     'scripts/portable_support.py', 'scripts/portable_images.py', 'scripts/campus.py', 'deploy/identity/mysql/Dockerfile']:
            self.report['source_hashes'][path] = hashlib.sha256((ROOT/path).read_bytes()).hexdigest()
        print('Capacity accepted; compiling one bounded Go fixture (1536 MiB / 2 CPU).', flush=True)
        go_args = ['--memory=1536m', '--memory-swap=1536m', '--cpus=2', '--pids-limit=512',
                   '-e', 'GOTOOLCHAIN=local', '-e', 'GOMAXPROCS=2', '-e', 'GOMEMLIMIT=768MiB',
                   '-v', self.id+'-cache:/root/.cache/go-build',
                   '--mount', f'type=bind,source={ROOT / "backend"},target=/src,readonly',
                   '--mount', f'type=bind,source={self.directory},target=/fixtures', '-w', '/src']
        command(['docker', 'volume', 'create', '--label', 'campus.risk.owner='+self.id, self.id+'-cache'])
        self.cache_created = True
        self.start(self.prep, [*go_args, '--network', 'none', go, 'sh', '-c',
            'go run -p=1 ./internal/integration/fixture /fixtures && go test -p=1 -c -tags=integration,boundedrisk -o /fixtures/risk.test ./internal/integration'])
        self.wait(self.prep, 240, [self.prep])
        self.remove(self.prep)
        # Separate internal network; no host ports, no platform or personal model credentials.
        command(['docker', 'network', 'create', '--internal', '--label', 'campus.risk.owner='+self.id, self.id])
        self.network_created = True
        self.start(self.db, ['--network', self.id, '--network-alias', 'mysql', '--memory=1024m',
            '--memory-swap=1024m', '--cpus=2', '--pids-limit=256',
            '--mount', f'type=bind,source={self.directory},target=/fixtures,readonly',
            '--mount', f'type=bind,source={self.directory / "initialize.sql"},target=/docker-entrypoint-initdb.d/initialize.sql,readonly',
            '-e', 'MYSQL_ROOT_PASSWORD_FILE=/fixtures/root-password', mysql['image'],
            '--require-secure-transport=ON', '--ssl-ca=/fixtures/ca.pem', '--ssl-cert=/fixtures/server.pem',
            '--ssl-key=/fixtures/server.key', '--innodb-buffer-pool-size=134217728', '--max-connections=80', '--performance-schema=OFF'])
        print('Running authorization, rollback, and 25/50/100/200 concurrent HTTPS load; existing services remain untouched.', flush=True)
        self.start(self.worker, [*go_args, '--network', self.id, '--env-file', str(self.directory/'test.env'),
            '-e', 'CAMPUS_RISK_LOAD=1', '-e', 'CAMPUS_RISK_REPORT=/fixtures/risk-load.json', go,
            '/fixtures/risk.test', '-test.v', '-test.timeout=300s', '-test.run=^('+'|'.join(REQUIRED)+')$'])
        text = self.wait(self.worker, 330, [self.db, self.worker])
        self.report['passed_tests'] = completed_tests(text)
        load = json.loads((self.directory/'risk-load.json').read_text(encoding='utf-8'))
        validate_load(load)
        self.report['load'] = load
        self.sample([self.db])
        for path, expected in self.report['source_hashes'].items():
            if hashlib.sha256((ROOT/path).read_bytes()).hexdigest() != expected:
                raise RuntimeError('Source changed during verification')
        self.report['source_unchanged'] = True

    def finish(self):
        errors = []
        # Even an abort during monitoring must preserve available observations.
        partial = self.directory/'risk-load.json'
        if partial.is_file() and 'load' not in self.report:
            try:
                self.report['load'] = json.loads(partial.read_text(encoding='utf-8'))
            except (OSError, ValueError):
                self.report['load_report_incomplete'] = True
        for name in list(reversed(self.created)):
            try:
                logs = command(['docker', 'logs', name], ok=False)
                (self.directory/(name.rsplit('-', 1)[-1]+'.log')).write_text(logs.stdout+logs.stderr, encoding='utf-8')
                state = docker_json(['inspect', '--format', '{{json .State}}', name])
                self.report.setdefault('final_container_states', []).append(dict(name=name, oom_killed=state['OOMKilled'], exit_code=state['ExitCode']))
                self.remove(name)
            except Exception as e:
                errors.append(str(e))
        if getattr(self, 'cache_created', False):
            try:
                name = self.id+'-cache'
                owner = command(['docker', 'volume', 'inspect', '--format', '{{index .Labels "campus.risk.owner"}}', name]).stdout.strip()
                if owner != self.id: raise RuntimeError('Cache ownership mismatch')
                command(['docker', 'volume', 'rm', name])
                self.report['cleanup'].append(dict(resource=name, removed=True))
            except Exception as e: errors.append(str(e))
        if self.network_created:
            try:
                command(['docker', 'network', 'rm', self.id])
                self.report['cleanup'].append(dict(resource=self.id, removed=True))
            except Exception as e:
                errors.append(str(e))
        try:
            after = container_state()
            self.report['original_containers_unchanged'] = after == getattr(self, 'before', [])
            self.report['running_after'] = sum(x['running'] for x in after)
            if not self.report['original_containers_unchanged']:
                errors.append('Existing container state changed or test resource remains')
        except Exception as e:
            errors.append(str(e))
        # Only files generated under this exact random workspace run directory.
        if self.directory.resolve().parent != (ROOT/'output/risk-verification').resolve() or not owned_name(self.id):
            errors.append('Private fixture cleanup boundary failed')
        else:
            for filename in ['ca.pem', 'server.pem', 'server.key', 'https.pem', 'https.key', 'root-password',
                             'backup-client.cnf', 'initialize.sql', 'test.env', 'risk.test']:
                try:
                    (self.directory/filename).unlink(missing_ok=True)
                except OSError:
                    errors.append('Private fixture cleanup failed: '+filename)
        self.report['cleanup_errors'] = errors
        if errors:
            self.report['success'] = False
        self.report['samples'] = self.samples
        self.report['duration_seconds'] = round(time.monotonic()-self.started, 3)
        self.report['finished_utc'] = datetime.now(timezone.utc).isoformat()
        self.report['exit_code'] = 0 if self.report['success'] else 1
        path = self.directory/'results.json'
        path.write_text(json.dumps(self.report, ensure_ascii=False, indent=2)+'\n', encoding='utf-8')
        (self.directory.parent/'latest.json').write_text(json.dumps(dict(directory=str(self.directory), exit_code=self.report['exit_code']))+'\n', encoding='utf-8')
        print(json.dumps(dict(run=self.id, exit_code=self.report['exit_code'], seconds=self.report['duration_seconds'],
                              report=str(path.relative_to(ROOT)), error=self.report.get('error')), ensure_ascii=False), flush=True)


def main(argv=None):
    os.chdir(ROOT)
    if (sys.argv[1:] if argv is None else argv):
        raise SystemExit('No unbounded concurrency/duration overrides are supported')
    job = Run()
    try:
        job.execute()
        job.report['success'] = True
    except (Exception, KeyboardInterrupt) as e:
        job.report['error'] = str(e) or type(e).__name__
        print('Risk check stopped: '+job.report['error'], flush=True)
    finally:
        job.finish()
    return job.report['exit_code']


if __name__ == '__main__':
    raise SystemExit(main())
