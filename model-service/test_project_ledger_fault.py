"""Test-only volume mutation; host driver refuses non-test profiles/mounts."""
from contextlib import closing
import json
from pathlib import Path
import sqlite3
import sys
import uuid
sys.path.insert(0, str(Path(__file__).resolve().parent))
from budget import Ledger, MAXIMUM

def run(mode):
    path=Path('/ledger/shared.sqlite')
    if mode=='exists':
        return {'exists':path.exists()}
    if mode=='corrupt':
        path.write_bytes(b'owned simulated ledger corruption')
        return {'corrupted':True}
    if mode=='unknown-id':
        with closing(sqlite3.connect(path.as_uri()+'?mode=rw',uri=True)) as db:
            row=db.execute("SELECT id FROM attempts WHERE state='unknown'").fetchone()
        if row is None:raise RuntimeError('owned test has no unknown attempt')
        return {'attempt_id':row[0]}
    if mode=='probe-fee':
        with closing(sqlite3.connect(path.as_uri()+'?mode=rw',uri=True)) as db:
            identity=db.execute('SELECT identity FROM budget').fetchone()[0]
        ledger=Ledger(path,MAXIMUM,identity)
        identifier='b'*32
        ledger.reserve(identifier,'embedding',4096);ledger.begin_send(identifier);ledger.settle(identifier,6)
        return ledger.state()
    if mode=='calibration-prefix':
        identifiers=json.load(sys.stdin)
        if len(identifiers)!=90 or len(set(identifiers))!=90:raise RuntimeError('test identities invalid')
        with closing(sqlite3.connect(path.as_uri()+'?mode=rw',uri=True)) as db:
            identity=db.execute('SELECT identity FROM budget').fetchone()[0]
        ledger=Ledger(path,MAXIMUM,identity)
        for identifier in identifiers[:20]:
            ledger.reserve(identifier,'embedding',16384);ledger.begin_send(identifier);ledger.settle(identifier,1)
        ledger.reserve(identifiers[20],'embedding',16384);ledger.begin_send(identifiers[20]);ledger.unknown(identifiers[20])
        return ledger.state()
    if mode!='fees':
        raise RuntimeError('unsupported test mutation')
    with closing(sqlite3.connect(path.as_uri()+'?mode=rw',uri=True)) as db:
        identity=db.execute('SELECT identity FROM budget').fetchone()[0]
    ledger=Ledger(path,MAXIMUM,identity)
    charged,unknown=uuid.uuid4().hex,uuid.uuid4().hex
    ledger.reserve(charged,'chat',2000);ledger.begin_send(charged);ledger.settle(charged,1234)
    ledger.reserve(unknown,'embedding',5678);ledger.begin_send(unknown);ledger.unknown(unknown)
    return ledger.state()


if __name__=='__main__':
    print(json.dumps(run(sys.argv[1])))
