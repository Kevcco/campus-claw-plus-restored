"""Private five-minute metrics for a local delivery project's HTTPS ingress."""
import argparse
import json
import math
import re
import subprocess
import time
from collections import defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
REGISTER = json.loads((ROOT / 'docs/contracts/endpoint-register.json').read_bytes())
ROUTES = sorted({r['path'] for r in REGISTER['operations'] if r['status'] == 'current'} | {'/'})
METHODS = {'GET', 'HEAD', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS', 'OTHER'}
LABELS = {*ROUTES, 'unknown'}
WINDOW = 300
DEDUP = 900


def ingress_template():
    """Normalize before writing any access log, including Nginx-only responses."""
    base = (ROOT / 'deploy/identity/nginx.conf.template').read_text(encoding='utf-8')
    marker = '    access_log off;'
    if base.count(marker) != 1:
        raise ValueError('Unexpected default ingress template')
    lines = ['map $request_uri $delivery_route {', '    default unknown;']
    for route in ROUTES:
        pattern = re.escape(route)
        for field in ('id', 'revision'):
            pattern = pattern.replace(re.escape('{' + field + '}'), '[0-9]+')
        # request_uri stays the original URI after try_files redirects to index.html.
        lines.append(f'    "~^{pattern}(?:[?].*)?$" "{route}";')
    lines += ['}', 'map $request_method $delivery_method {', '    default OTHER;']
    lines += [f'    {method} {method};' for method in sorted(METHODS - {'OTHER'})]
    lines += ['}', 'map $sent_http_content_type $delivery_stream {',
              '    default 0;', '    "~*^text/event-stream(?:;|$)" 1;', '}',
              'map $upstream_http_x_request_id $delivery_id {',
              '    default $request_id;', '    "~^[0-9a-f]{32}$" $upstream_http_x_request_id;', '}']
    fields = {'ts':'$time_iso8601', 'completed_at':'$msec', 'module':'frontend', 'level':'info', 'message':'request completed',
              'request_id':'$delivery_id', 'method':'$delivery_method', 'path':'$delivery_route',
              'status':'$status','seconds':'$request_time','stream':'$delivery_stream'}
    lines += ["log_format delivery escape=json '" + json.dumps(fields, separators=(',', ':')) + "';",
              'access_log /dev/stdout delivery;']
    return base.replace(marker, '\n'.join(lines))


def window(lines, end):
    """Count each ingress completion once. Keep the interval (end - 300, end]."""
    groups = defaultdict(list)
    total = failed = 0
    for line in lines:
        if not line.lstrip().startswith('{'):
            continue  # Docker entrypoint startup messages
        row = json.loads(line)
        if row.get('module') != 'frontend' or row.get('message') != 'request completed':
            continue
        stamp = float(row['completed_at'])
        if not math.isfinite(stamp):
            raise ValueError('Invalid completion time')
        if not end - WINDOW < stamp <= end:
            continue
        route, method = row['path'], row['method']
        status, seconds = int(row['status']), float(row['seconds'])
        if (route not in LABELS or method not in METHODS or row['stream'] not in ('0','1')
                or not 100 <= status <= 599 or not math.isfinite(seconds) or seconds < 0):
            raise ValueError('Ingress record outside the bounded metrics contract')
        total += 1
        failed += status >= 500
        groups[route, method, row['stream'] == '1'].append(seconds * 1000)
    routes = []
    for (route, method, stream), values in sorted(groups.items()):
        values.sort()
        routes.append({'route': route, 'method': method, 'sse': stream, 'count': len(values),
                       'p95_ms': values[(95 * len(values) + 99) // 100 - 1]})
    return {'count': total, 'server_errors': failed, 'error_rate': failed / total if total else None,
            'quality': ('no_data' if not total else 'insufficient_data' if total < 20 else 'sufficient_data'),
            'routes': routes}


class Rule:
    """Per environment/service/rule, preserve recovery independently of notification suppression."""
    def __init__(self, failures=1):
        self.threshold = failures
        self.bad = self.good = self.occurrences = 0
        self.active = False
        self.last_sent = -math.inf

    def sample(self, failing, at):
        if failing is None:
            self.good = self.bad = 0
            return None
        if failing:
            self.bad += 1
            self.good = 0
            if self.bad >= self.threshold:
                self.active = True
                self.occurrences += 1
                if at - self.last_sent >= DEDUP:
                    self.last_sent = at
                    return 'firing'
        else:
            self.bad = 0
            self.good += 1
            if self.active and self.good >= 3:
                self.active = False
                return 'recovered'
        return None


class HTTPAlerts:
    def __init__(self):
        self.rules = {'error_rate': Rule(), 'latency': Rule()}
        self.previous_end = None
        self.recovery_after = {}

    def evaluate(self, metrics, end):
        if self.previous_end is not None:
            if end <= self.previous_end:
                raise ValueError('Window end must advance')
            if end - self.previous_end > WINDOW:
                for rule in self.rules.values():
                    rule.sample(None, end)
                self.recovery_after.clear()
        self.previous_end = end
        ordinary = [r['p95_ms'] for r in metrics['routes'] if not r['sse']]
        flags = {'error_rate': metrics['server_errors'] * 20 > metrics['count'] if metrics['count'] else None,
                 'latency': max(ordinary) > 500 if ordinary else None}
        result = {}
        for name, rule in self.rules.items():
            failing = flags[name]
            event = None
            # Violations are evaluated on every rolling window. Count a healthy
            # period only after a complete window since the last failure or vote.
            if failing is not False or end >= self.recovery_after.get(name, -math.inf):
                event = rule.sample(failing, end)
                self.recovery_after[name] = end + WINDOW
            result[name] = {'active': rule.active, 'event': event, 'occurrences': rule.occurrences}
        return result


def private_frontend(project):
    if not re.fullmatch(r'campus-wiring-[0-9a-f]{12}', project):
        raise ValueError('Expected an isolated delivery project')
    lookup = subprocess.run(['docker', 'ps', '--no-trunc', '-q', '--filter',
        'label=com.docker.compose.project=' + project, '--filter', 'label=com.docker.compose.service=frontend'],
        capture_output=True, check=True, timeout=10)
    cid = lookup.stdout.decode().strip()
    if not re.fullmatch('[a-f0-9]{64}', cid):
        raise ValueError('Expected one running ingress container')
    return cid


def dependency_probe(project):
    from semantic_formal_protocol import FormalHTTP
    cid = private_frontend(project)
    port_json = subprocess.check_output(['docker','inspect','--format',
        '{{json (index .NetworkSettings.Ports "443/tcp")}}',cid],timeout=10)
    ports = json.loads(port_json)
    if len(ports) != 1 or ports[0]['HostIp'] != '127.0.0.1':
        raise ValueError('Expected a loopback-only HTTPS ingress')
    ca = ROOT / 'output/identity-wiring' / project / 'ca.pem'
    protocol = FormalHTTP(int(ports[0]['HostPort']),ca,{},[])
    sample = protocol.actor().call('GET','/health',record_body=False)
    for status, state, value in [(200,'ok','up'),(503,'error','down')]:
        if (sample['status'] == status and sample['duration_ms'] <= 3000
                and sample['body'] == {'status':state,'dependencies':{'mysql':value}}):
            return value
    return 'probe_failed'


def private_window(project, end):
    cid = private_frontend(project)
    # The daemon enforces local access. No HTTP metrics endpoint or new port.
    proc = subprocess.Popen(['docker', 'logs', '--since', str(int(end)-WINDOW-1),
                             '--until', str(int(end)+1), cid], stdout=subprocess.PIPE,
                            stderr=subprocess.DEVNULL, text=True, encoding='utf-8')
    try:
        result = window(proc.stdout, end)
        if proc.wait(timeout=10):
            raise RuntimeError('Container log read failed')
        return result
    finally:
        proc.stdout.close()
        if proc.poll() is None:
            proc.kill()
            proc.wait()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project', required=True)
    parser.add_argument('--watch', action='store_true', help='Evaluate each complete five-minute window')
    args = parser.parse_args()
    alerts = HTTPAlerts()
    dependency = Rule(failures=3)
    while True:
        now = time.time()
        end = now
        metrics = private_window(args.project, end)
        state = dependency_probe(args.project)
        event = dependency.sample(state != 'up', end)
        print(json.dumps({'end': end, 'metrics': metrics, 'rules': alerts.evaluate(metrics,end),
                          'mysql': {'state':state,'active':dependency.active,'event':event,
                                    'occurrences':dependency.occurrences}}), flush=True)
        if not args.watch:
            break
        time.sleep(max(0, end + 30 - time.time()))
