"""Current-user encrypted MySQL snapshots for the local Windows delivery drill."""
import hashlib
import struct
import time

import pywintypes
import win32crypt

HEADER = struct.Struct('>8sQ32s')
FORMAT = b'CCSQL9V1'
MAX_AGE_NS = 24 * 3600 * 10**9


class InvalidBackup(ValueError):
    pass


def seal(data, captured_ns):
    header = HEADER.pack(FORMAT, captured_ns, hashlib.sha256(data).digest())
    return win32crypt.CryptProtectData(header + data, 'Campus local schema9 backup', None, None, None, 1)


def read_for_restore(path, *, now_ns=None):
    try:
        encrypted = path.read_bytes()
    except FileNotFoundError:
        raise InvalidBackup('missing') from None
    return decode_for_restore(encrypted, now_ns=now_ns)


def decode_for_restore(encrypted, *, now_ns=None):
    try:
        _, envelope = win32crypt.CryptUnprotectData(encrypted, None, None, None, 1)
    except pywintypes.error:
        raise InvalidBackup('damaged') from None
    if len(envelope) <= HEADER.size:
        raise InvalidBackup('invalid_format')
    version, captured_ns, checksum = HEADER.unpack_from(envelope)
    if version != FORMAT:
        raise InvalidBackup('invalid_format')
    age_ns = (time.time_ns() if now_ns is None else now_ns) - captured_ns
    if age_ns < 0:
        raise InvalidBackup('future')
    if age_ns > MAX_AGE_NS:
        raise InvalidBackup('expired')
    sql = envelope[HEADER.size:]
    if hashlib.sha256(sql).digest() != checksum:
        raise InvalidBackup('damaged')
    return sql
