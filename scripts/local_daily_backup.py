"""Daily, current-user encrypted backups of an explicitly selected local drill MySQL."""
import argparse
import hashlib
import json
import os
import re
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
from contextlib import closing
from pathlib import Path

import pywintypes

from local_mysql_backup import MAX_AGE_NS, decode_for_restore, seal

DAY = MAX_AGE_NS
ROOT = Path(__file__).resolve().parents[1]


def backup_due(vault, project, capture, *, clock=time.time_ns):
    """Publish a checked snapshot and prune expired rows in one transaction."""
    with closing(sqlite3.connect(vault, timeout=90, isolation_level=None)) as db:
        db.execute('PRAGMA secure_delete=ON')
        db.execute('PRAGMA synchronous=FULL')
        db.execute('BEGIN IMMEDIATE')
        db.execute('CREATE TABLE IF NOT EXISTS owner (id INTEGER PRIMARY KEY CHECK(id=1), project TEXT NOT NULL)')
        db.execute('CREATE TABLE IF NOT EXISTS snapshots (day INTEGER PRIMARY KEY, captured_ns INTEGER NOT NULL, ciphertext BLOB NOT NULL)')
        db.execute('INSERT OR IGNORE INTO owner VALUES(1,?)', (project,))
        if db.execute('SELECT project FROM owner WHERE id=1').fetchone() != (project,):
            raise ValueError('Backup vault belongs to another project')
        captured = clock()
        day = captured // DAY
        if db.execute('SELECT 1 FROM snapshots WHERE captured_ns>? LIMIT 1', (captured,)).fetchone():
            raise ValueError('Clock precedes the latest published snapshot')
        existing = db.execute('SELECT captured_ns,ciphertext FROM snapshots WHERE day=?', (day,)).fetchone()
        created = existing is None
        if created:
            sql = capture()
            if not sql:
                raise ValueError('Empty MySQL dump')
            ciphertext = seal(sql, captured)
            if decode_for_restore(ciphertext, now_ns=captured) != sql:
                raise ValueError('Backup verification failed')
            db.execute('INSERT INTO snapshots VALUES(?,?,?)', (day, captured, ciphertext))
        else:
            captured_at, ciphertext = existing
            sql = decode_for_restore(ciphertext, now_ns=captured)
        removed = db.execute('DELETE FROM snapshots WHERE captured_ns<=?', (captured - 7 * DAY,)).rowcount
        db.commit()
        return {'day': day, 'captured_ns': captured if created else captured_at, 'created': created,
                'expired_removed': removed, 'sql_sha256': hashlib.sha256(sql).hexdigest(), 'bytes': len(sql)}


def export_snapshot(vault, day, destination):
    """Export only the encrypted artifact for an isolated restore."""
    with closing(sqlite3.connect(vault.resolve().as_uri() + '?mode=ro', uri=True)) as db:
        row = db.execute('SELECT ciphertext FROM snapshots WHERE day=?', (day,)).fetchone()
        if row is None:
            raise FileNotFoundError('No backup for the selected day')
        with tempfile.NamedTemporaryFile(dir=destination.parent, delete=False) as output:
            temporary = Path(output.name)
        try:
            with temporary.open('wb') as output:
                output.write(row[0])
                output.flush()
                os.fsync(output.fileno())
            # Publish without replacing an earlier export or exposing a partial file.
            os.link(temporary, destination)
        finally:
            temporary.unlink(missing_ok=True)


def schedule(vault, project, capture, stop, report, *, clock=time.time_ns):
    while not stop.is_set():
        try:
            receipt = backup_due(vault, project, capture, clock=clock)
        except (ValueError, OSError, sqlite3.Error, subprocess.SubprocessError, pywintypes.error) as exc:
            report({'status': 'backup_failed', 'kind': type(exc).__name__})
            stop.wait(60)
            continue
        report({'status': 'ready', **receipt})
        next_midnight = (receipt['day'] + 1) * DAY
        stop.wait(max(0, (next_midnight - clock()) / 10**9))


def local_dump(project):
    """Only a MySQL container with this Compose identity and this project's volume."""
    def docker(args, limit):
        result = subprocess.run(['docker', *args], capture_output=True, timeout=limit)
        if result.returncode:
            raise OSError('Local MySQL backup command failed')
        return result.stdout

    if not re.fullmatch(r'campus-wiring-[0-9a-f]{12}', project):
        raise ValueError('Expected an isolated wiring project')
    ids = docker(['ps', '--no-trunc', '-q', '--filter', 'label=com.docker.compose.project=' + project,
                  '--filter', 'label=com.docker.compose.service=mysql'], 10).decode().split()
    if len(ids) != 1 or not re.fullmatch('[0-9a-f]{64}', ids[0]):
        raise ValueError('Expected one running project MySQL container')
    mounts = json.loads(docker(['inspect', '--format', '{{json .Mounts}}', ids[0]], 10))
    storage = [m for m in mounts if m['Destination'] == '/var/lib/mysql']
    if len(storage) != 1 or storage[0]['Type'] != 'volume' or storage[0]['Name'] != project + '_mysql-data':
        raise ValueError('Unexpected MySQL data volume')
    # Copy the local fixture credential to a private tmpfs file for this process.
    prepare = ('set -eu; f=$(mktemp /run/mysql-tls/daily-client.XXXXXX); '
               'trap \'rm -f "$f"\' EXIT; chmod 600 "$f"; cat /input/backup-client.cnf > "$f"; '
               'mysqldump --defaults-extra-file="$f" --single-transaction --skip-comments '
               '--hex-blob --routines --triggers --set-gtid-purged=OFF idf_test_0')
    return docker(['exec', ids[0], 'sh', '-c', prepare], 120)



if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--project', required=True)
    parser.add_argument('--once', action='store_true', help='Check today and exit')
    args = parser.parse_args()
    if not re.fullmatch(r'campus-wiring-[0-9a-f]{12}', args.project):
        parser.error('Only an isolated wiring project is supported')
    directory = ROOT / 'output/local-daily-backups' / args.project
    directory.mkdir(parents=True, exist_ok=True)
    database = directory / 'daily.sqlite'
    def capture():
        return local_dump(args.project)
    def report(event):
        print(json.dumps(event), flush=True)
    if args.once:
        report(backup_due(database, args.project, capture))
    else:
        try:
            schedule(database, args.project, capture, threading.Event(), report)
        except KeyboardInterrupt:
            sys.exit(0)
