"""Loopback-only drill receiver and MySQL dependency observer (DO-SC-16)."""
import re
import socket
from concurrent.futures import ThreadPoolExecutor
from local_alert_delivery import deliver
from local_delivery_metrics import Rule
import json
import threading
import traceback
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


def exercise(runtime, actor, homepage, receipts, *, check_failures=False):
    events, samples, errors = [], [], []
    deliveries, accepted = [], {}
    ready, fired, stable_down, recovered, stop = [threading.Event() for _ in range(5)]

    class Receiver(BaseHTTPRequestHandler):
        def do_POST(self):
            if self.path != '/events' or self.client_address[0] != '127.0.0.1':
                self.send_error(404)
                return
            size = int(self.headers['Content-Length'])
            assert 0 < size <= 512
            message = json.loads(self.rfile.read(size))
            assert message == {'project': runtime.id, 'dependency': 'mysql',
                               'state': message['state'], 'consecutive': 3}
            assert message['state'] in ('firing', 'recovered')
            event_id = self.headers.get('Idempotency-Key', '')
            assert re.fullmatch(r'[a-f0-9]{32}', event_id)
            if event_id in accepted:
                assert accepted[event_id] == message
            else:
                accepted[event_id] = message
                events.append({**message, 'received_utc_epoch': time.time()})
            self.send_response(204)
            self.end_headers()

        def log_message(self, *args):
            pass

    def observe():
        row = {}
        rule = Rule(failures=3)
        try:
            while not stop.is_set():
                row = actor.call('GET', '/health', record_body=False)
                state = {200: 'up', 503: 'down'}[row['status']]
                assert row['body'] == {'status': 'ok' if state == 'up' else 'error',
                                       'dependencies': {'mysql': state}}
                assert row['duration_ms'] <= 3000
                samples.append({'status': row['status'], 'duration_ms': row['duration_ms']})
                transition = rule.sample(state == 'down', time.monotonic())
                if state == 'up' and not rule.active:
                    ready.set()
                if transition:
                    message = {'project': runtime.id, 'dependency': 'mysql',
                               'state': transition, 'consecutive': 3}
                    receipt = deliver(message, lambda: server.server_port, receipts)
                    deliveries.append(receipt)
                    if receipt['status'] != 'delivered':
                        raise RuntimeError('See local delivery receipt for operator handoff')
                    (fired if transition == 'firing' else recovered).set()
                if rule.bad >= 4:
                    stable_down.set()
                stop.wait(0.6)
        except Exception as exc:
            detail = {'type': type(exc).__name__,
                      'line': traceback.extract_tb(exc.__traceback__)[-1].lineno,
                      'sample': {k: row.get(k) for k in ('status','duration_ms','transport_error','contract_error')},
                      'prior_samples': samples, 'notifications': [e['state'] for e in events]}
            errors.append(detail['type'])
            receipts.mkdir(parents=True, exist_ok=True)
            (receipts / 'observer-failure.json').write_text(json.dumps(detail), encoding='utf-8')

    def wait(event, seconds):
        end = time.monotonic() + seconds
        while not event.wait(0.15):
            assert not errors, 'Dependency observer failed: ' + str(errors)
            assert time.monotonic() < end, 'Timed out waiting for dependency event'

    server = ThreadingHTTPServer(('127.0.0.1', 0), Receiver)
    listener = threading.Thread(target=server.serve_forever, daemon=True)
    observer = threading.Thread(target=observe, daemon=True)
    listener.start()
    observer.start()
    try:
        wait(ready, 10)
        runtime.compose('stop only source fixture MySQL', ['stop', '--timeout', '15', 'mysql'])
        wait(fired, 20)
        business = actor.call('GET', '/api/v1/me', want=503, record_body=False)
        assert homepage() == 200
        wait(stable_down, 10)
        assert [e['state'] for e in events] == ['firing']
        failures = {}
        if check_failures:
            message = {k: v for k, v in events[0].items() if k != 'received_utc_epoch'}
            failures = check_receiver_failures(message, receipts)
        runtime.compose('restart source fixture MySQL', ['start', 'mysql'])
        wait(recovered, 60)
        actor.call('GET', '/api/v1/me', want=200, record_body=False)
        assert [e['state'] for e in events] == ['firing', 'recovered']
        return {'events': events, 'deliveries': deliveries, 'failure_cases': failures,
                'health_samples': samples, 'outage_me': business['status'],
                'outage_homepage': 200, 'recovered_me': 200}
    finally:
        stop.set()
        observer.join(5)
        server.shutdown()
        server.server_close()
        listener.join(2)


def check_receiver_failures(message, directory):
    # Hold both assigned ports for the whole exercise. A bound but unlistened
    # socket exercises a real connection refusal without contacting another app.
    received = []

    class RecoveredReceiver(BaseHTTPRequestHandler):
        def do_POST(self):
            assert self.path == '/events'
            assert json.loads(self.rfile.read(int(self.headers['Content-Length']))) == message
            received.append(self.headers['Idempotency-Key'])
            self.send_response(204)
            self.end_headers()

        def log_message(self, *args):
            pass

    with socket.socket() as offline, ThreadingHTTPServer(
            ('127.0.0.1', 0), RecoveredReceiver, bind_and_activate=False) as recovering:
        offline.bind(('127.0.0.1', 0))
        recovering.server_bind()
        listener = threading.Thread(target=recovering.serve_forever, daemon=True)
        lookups = 0

        def restored_port():
            nonlocal lookups
            lookups += 1
            if lookups == 2:
                recovering.server_activate()
                listener.start()
            return recovering.server_port

        try:
            with ThreadPoolExecutor(max_workers=3) as pool:
                futures = {name: pool.submit(deliver, message, port, directory)
                           for name, port in [('not_configured', lambda: None),
                                              ('unavailable', lambda: offline.getsockname()[1]),
                                              ('restored', restored_port)]}
                records = {name: job.result() for name, job in futures.items()}
        finally:
            if listener.is_alive():
                recovering.shutdown()
                listener.join(3)

    for name, receipt in records.items():
        assert json.loads((directory / (receipt['id'] + '.json')).read_bytes()) == receipt
        attempts = receipt['attempts']
        if name == 'restored':
            assert [a['result'] for a in attempts] == ['unavailable', 'acknowledged']
            assert receipt['status'] == 'delivered' and received == [receipt['id']]
        else:
            assert [a['result'] for a in attempts] == [name] * 4
            assert [a['delay_seconds'] for a in attempts] == [0, 1, 2, 4]
            assert receipt['status'] == 'manual_action_required'
            assert receipt['handoff']['automatic_retries_remaining'] == 0
    return records
