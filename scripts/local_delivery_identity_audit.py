"""Verify the identity audit transaction on a disposable schema-9 site."""
import re


def exercise_identity_audit(runtime, actor):
    assert runtime.config['real_provider'] is False and re.fullmatch(r'campus-wiring-[0-9a-f]{12}', runtime.id)
    csrf = actor.call('GET', '/api/v1/auth/csrf', want=200)['body']['csrf_token']
    runtime.private.append(csrf)
    me = actor.call('GET', '/api/v1/me', want=200)
    # Compare private rows in memory. Record only equality of the complete state.
    def state():
        return tuple(runtime.mysql(query) for query in (
            b'SELECT * FROM sessions ORDER BY id', b'SELECT * FROM access_credentials ORDER BY token_hash',
            b'SELECT * FROM auth_audit ORDER BY id'))

    def audit_rows(request_id):
        assert re.fullmatch('[a-f0-9]{32}', request_id)
        return runtime.mysql(("SELECT action,result FROM auth_audit WHERE request_id='" + request_id + "'").encode()).splitlines()

    before = state()
    runtime.mysql(b"""CREATE TRIGGER delivery_block_identity_audit BEFORE INSERT ON auth_audit
                     FOR EACH ROW SIGNAL SQLSTATE '45000' SET MESSAGE_TEXT='local audit drill'""")
    try:
        rejected = actor.call('POST', '/api/v1/auth/logout', csrf=csrf, want=503)
        observed = actor.call('GET', '/api/v1/me', want=200)
        assert observed['body'] == me['body'] and state() == before
        assert audit_rows(rejected['request_id']) == []
    finally:
        runtime.mysql(b'DROP TRIGGER delivery_block_identity_audit')
    completed = actor.call('POST', '/api/v1/auth/logout', csrf=csrf, want=204)
    assert audit_rows(completed['request_id']) == [b'logout\tallowed']
    actor.call('GET', '/api/v1/me', want=401)
    return {'scope': 'identity auth_audit only', 'failure': {'http': 503, 'sessions_credentials_audit_unchanged': True,
        'audit_rows_for_failed_request': 0, 'authorized_read': 200, 'same_principal': True},
        'recovery': {'explicit_logout': 204, 'persisted_matching_audit_rows': 1, 'old_bearer_rejected': 401},
        'general_read_alert_and_compensation_verified': False}
