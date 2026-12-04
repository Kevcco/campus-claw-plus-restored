"""Standalone personal-credential gateway; no platform keys or shared wallet."""
import hmac
import os
from pathlib import Path
import signal
import sys
import threading

sys.path.insert(0, str(Path(__file__).resolve().parent))
from gateway_core import Failure, PROFILE
from gateway_http import Handler, Server
from gateway_main import probe
import personal_models


class PersonalGateway:
    def health(self):
        # Same transport profile; this is readiness, not a provider capability test.
        return {'status': 'ready', 'profile_id': PROFILE}

    def stop(self):
        pass


class PersonalHandler(Handler):
    def do_POST(self):
        if self.path == '/internal/personal-model':
            personal_models.handle(self)
            return
        auth = self.headers.get_all('Authorization') or []
        authenticated = (len(auth) == 1 and auth[0].isascii()
                         and hmac.compare_digest(auth[0], 'Bearer ' + self.server.token))
        self.read_timer.cancel()
        error = Failure(503, 'platform_not_configured') if authenticated else Failure(401, 'unauthenticated')
        self.reply(error.status, error.body)


def make_server(address, token, audit=None):
    server = Server(address, PersonalGateway(), token, audit=audit)
    server.RequestHandlerClass = PersonalHandler
    return server


def main():
    if sys.argv[1:] == ['--probe']:
        return probe(os.environ)
    if sys.argv[1:]:
        return 2
    try:
        server = make_server(('0.0.0.0', 8093), os.environ.get('MODEL_GATEWAY_TOKEN', ''))
    except Exception:
        print('{"event":"startup_refused","service":"model-gateway"}', file=sys.stderr)
        return 1
    def stop(*_):
        threading.Thread(target=server.shutdown, daemon=True).start()
    signal.signal(signal.SIGINT, stop)
    signal.signal(signal.SIGTERM, stop)
    try:
        server.serve_forever(poll_interval=.1)
    finally:
        server.server_close()
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
