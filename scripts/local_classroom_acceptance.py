"""Measure and capture the isolated classroom release candidate."""
from concurrent.futures import ThreadPoolExecutor
from hashlib import sha256
from math import ceil
from threading import Barrier
from time import monotonic
from urllib.parse import urlencode

from local_delivery_generation import QUESTION, SOURCE_TEXT
from semantic_formal_protocol import FormalHTTP, closed_error


SAMPLES = 20


def capture_page(page, directory, label, width, height, *, focus=None):
    if directory is None:
        return None
    page.set_viewport_size({'width': width, 'height': height})
    if focus is not None:
        focus.scroll_into_view_if_needed()
    assert page.evaluate('document.documentElement.scrollWidth <= window.innerWidth'), label
    file = directory / (label + '.png')
    assert not file.exists()
    payload = page.screenshot(path=file, animations='disabled', scale='css')
    return {'file': file.name, 'width': width, 'height': height, 'sha256': sha256(payload).hexdigest()}


def sample_read_load(actors, paths, original, ca_path):
    teacher, student, outsider, _ = actors
    health = lambda response: response['body'] == {'status': 'ok', 'dependencies': {'mysql': 'up'}}
    grade = lambda response: response['body'] == original['grade']
    correction = lambda response: response['body'] == original['correction']
    identity = lambda response: response['body'] == teacher.principal

    def search(response):
        matches = response['body']['items']
        return len(matches) == 1 and matches[0]['url'] == paths['material'] and matches[0]['quote'] == SOURCE_TEXT

    restricted = lambda response: closed_error(response, 404) is None
    cases = [
        ('health', student.http.actor(), '/health', 200, health, 3000),
        ('identity', teacher, '/api/v1/me', 200, identity, 5000),
        ('published-grade', student, paths['grade'], 200, grade, 5000),
        ('correction', student, paths['correction'], 200, correction, 5000),
        ('keyword-source', student, '/api/v1/search?' + urlencode({'q': QUESTION}), 200, search, 5000),
        ('cross-class-denial', outsider, paths['grade'], 404, restricted, 5000),
    ]
    # Every lane uses its own protocol collector. Login tokens are copied in
    # memory, avoiding parallel mutation of an actor's transport state.
    started = []
    barrier = Barrier(len(cases), action=lambda: started.append(monotonic()), timeout=15)

    def lane(case):
        label, original_actor, path, status, check, deadline = case
        protocol = FormalHTTP(original_actor.http.port, ca_path, {}, [])
        actor = protocol.actor()
        actor.access = original_actor.access
        warm = actor.call('GET', path, want=status, record_body=False)
        assert check(warm), label
        barrier.wait()
        observed = []
        for _ in range(SAMPLES):
            row = actor.call('GET', path, want=status, record_body=False)
            assert check(row), label
            assert 0 <= row['duration_ms'] <= deadline, label
            observed.append(row['duration_ms'])
        ordered = sorted(observed)
        return {'case': label, 'expected_http': status, 'responses': SAMPLES, 'deadline_ms': deadline,
                'durations_ms': observed, 'p50_ms': ordered[ceil(0.50 * SAMPLES) - 1],
                'p95_ms': ordered[ceil(0.95 * SAMPLES) - 1], 'max_ms': ordered[-1]}

    with ThreadPoolExecutor(max_workers=len(cases)) as pool:
        results = list(pool.map(lane, cases))
    elapsed = monotonic() - started[0]
    return {'transport': 'loopback-https', 'concurrent_lanes': len(cases), 'warmups': len(cases),
            'expected_responses': SAMPLES * len(cases), 'wall_ms': round(elapsed * 1000, 3), 'cases': results}
