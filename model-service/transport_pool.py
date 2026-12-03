"""Fixed-origin verified TLS preparation. Never holds model inputs or credentials."""
import select
import ssl
import threading
import time

import embeddings as e
from google_embeddings import GoogleClient, GoogleDocumentConnection, resolve, refresh


def usable(connection):
    peer = connection.peer
    if peer is None or connection.sock is not peer:
        return False
    try:
        if peer.fileno() < 0 or peer.pending():
            return False
        if select.select([peer], [], [], 0)[0]:
            # Drain only TLS control records without waiting. Any application
            # byte or EOF makes this connection unsafe for another request.
            previous = peer.gettimeout()
            try:
                peer.settimeout(0)
                peer.recv(1)
                return False
            except (ssl.SSLWantReadError, BlockingIOError):
                pass
            finally:
                peer.settimeout(previous)
        return True
    except (OSError, ValueError):
        return False


class Lease:
    def __init__(self, pool, connection, deadline):
        self.pool, self.connection, self.deadline = pool, connection, deadline
        self._lock = threading.Lock()
        self._released = self._invalid = False

    @property
    def peer(self):
        return self.connection.peer

    def connect(self):
        with self._lock:
            e.require(not self._released and not self._invalid and usable(self.connection), 'prepared transport unavailable')
            self.connection.deadline = self.deadline
            self.connection.peer.settimeout(e.remaining(self.deadline))

    def request(self, *args, **kwargs):
        e.remaining(self.deadline)
        return self.connection.request(*args, **kwargs)

    def getresponse(self):
        return self.connection.getresponse()

    def abort(self):
        with self._lock:
            if self._released:
                return
            self._invalid = True
            self.connection.abort()

    def close(self):
        self.finish(False)

    def finish(self, reusable):
        with self._lock:
            if self._released:
                return
            self._released = True
            keep = reusable and not self._invalid
        self.pool.give_back(self.connection, keep)


class TransportPool:
    maximum = 3
    desired_idle = 2
    idle_seconds = 20
    lifetime_seconds = 300

    def __init__(self, resolver=resolve, factory=GoogleDocumentConnection, *, start=True):
        self.resolver, self.factory = resolver, factory
        self.refresher = refresh if resolver is resolve else lambda: False
        self._cv = threading.Condition()
        self._all, self._idle = {}, []
        self._opening = None
        self._address_cursor = 0
        self._preparing = self._stopped = False
        self._thread = None
        if start:
            self._thread = threading.Thread(target=self._run, name='verified-tls-preparation', daemon=False)
            self._thread.start()

    @staticmethod
    def _close(connection):
        try:
            connection.abort()
        finally:
            connection.close()

    def _discard(self, connection):
        self._all.pop(connection, None)
        if connection in self._idle:
            self._idle.remove(connection)
        self._close(connection)

    def _prune(self):
        now = time.monotonic()
        for connection in list(self._idle):
            born, idle = self._all[connection]
            if now-born >= self.lifetime_seconds or now-idle >= self.idle_seconds or not usable(connection):
                self._discard(connection)

    def prepare_one(self):
        with self._cv:
            self._prune()
            if self._stopped or self._preparing:
                return False
            now = time.monotonic()
            def due(connection):
                born, idle = self._all[connection]
                return now-idle >= min(5, self.idle_seconds/4) or now-born >= self.lifetime_seconds-min(30, self.lifetime_seconds/4)
            retiring = [connection for connection in self._idle if due(connection)]
            # Make the replacement before retiring an idle transport. Active
            # leases are never candidates; the original hard expiries stay.
            if retiring and len(self._idle) > self.desired_idle:
                oldest = min(retiring, key=lambda connection: self._all[connection])
                self._discard(oldest)
                retiring.remove(oldest)
            if len(self._all) >= self.maximum or len(self._idle) >= self.desired_idle and not retiring:
                return False
            self._preparing = True
        connection, installed = None, False
        try:
            deadline = time.monotonic()+4
            addresses = e.public_addresses(self.resolver(min(deadline, time.monotonic()+2)))
            with self._cv:
                if self._stopped:
                    return False
            address = addresses[self._address_cursor % len(addresses)]
            self._address_cursor += 1
            connection = self.factory(address, min(deadline, time.monotonic()+2))
            with self._cv:
                self._opening = connection
                if self._stopped:
                    return False
            connection.connect()
            # http.client must never reconnect implicitly while sending a model.
            connection.auto_open = 0
            with self._cv:
                if self._stopped or not usable(connection):
                    return False
                now = time.monotonic()
                self._all[connection] = (now, now)
                self._idle.append(connection)
                installed = True
                return True
        except (e.EmbeddingError, OSError, ValueError):
            return False
        finally:
            with self._cv:
                if self._opening is connection:
                    self._opening = None
                self._preparing = False
                if connection is not None and not installed:
                    self._close(connection)
                self._cv.notify_all()

    def acquire(self, addresses, deadline, purpose):
        e.require(isinstance(addresses, (list, tuple)), 'DNS invalid')
        allowed = set(e.public_addresses(list(addresses)))
        # Queries never wait for a handshake. Documents may wait only within
        # their original two-second connection budget and total deadline.
        wait_until = min(deadline, time.monotonic()+(2 if purpose == 'document' else 0))
        with self._cv:
            while True:
                e.remaining(deadline)
                e.require(not self._stopped, 'prepared transport unavailable')
                self._prune()
                for connection in list(self._idle):
                    if connection.address not in allowed:
                        self._discard(connection)
                        continue
                    self._idle.remove(connection)
                    return Lease(self, connection, deadline)
                left = wait_until-time.monotonic()
                e.require(left > 0, 'prepared transport unavailable')
                self._cv.wait(left)

    def give_back(self, connection, reusable):
        with self._cv:
            if connection not in self._all:
                return
            born, _ = self._all[connection]
            if reusable and not self._stopped and time.monotonic()-born < self.lifetime_seconds and usable(connection):
                self._all[connection] = (born, time.monotonic())
                self._idle.append(connection)
            else:
                self._discard(connection)
            self._cv.notify_all()

    def _run(self):
        while True:
            with self._cv:
                if self._stopped:
                    return
            self.refresher()
            prepared = self.prepare_one()
            with self._cv:
                if self._stopped:
                    return
                self._cv.wait(.05 if prepared else .5)

    def stop(self):
        with self._cv:
            self._stopped = True
            for connection in list(self._all):
                self._discard(connection)
            if self._opening is not None:
                self._close(self._opening)
            self._cv.notify_all()
        if self._thread is not None and self._thread is not threading.current_thread():
            self._thread.join(4.5)
            e.require(not self._thread.is_alive(), 'transport preparation stop unavailable')


class PooledGoogleClient(GoogleClient):
    def __init__(self, credential, ledger, pool):
        super().__init__(credential, ledger)
        self._pool, self._addresses = pool, ()

    def resolve(self, deadline):
        self._addresses = tuple(super().resolve(deadline))
        return list(self._addresses)

    def connection(self, address, deadline, purpose):
        return self._pool.acquire(self._addresses, deadline, purpose)

    def release_connection(self, connection, response, reusable):
        keep = bool(reusable and not self._cancelled.is_set() and response is not None
                    and response.isclosed() and not response.will_close and response.length in (None, 0))
        try:
            if response is not None:
                response.close()
        finally:
            connection.finish(keep)
