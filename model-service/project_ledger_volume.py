"""Fixed-path offline ledger lifecycle helper. No credentials or network."""
from contextlib import closing
import json
import os
from pathlib import Path
import sqlite3
import sys

sys.path.insert(0, str(Path(__file__).resolve().parent))
from budget import Ledger, MAXIMUM, BudgetError, attempt, initialize

ROOT = Path('/ledger')
FILE = ROOT/'shared.sqlite'


def run(action, request):
    if ROOT.is_symlink() or not ROOT.is_dir():
        raise BudgetError('ledger mount unavailable')
    if action == 'prepare':
        if request or list(ROOT.iterdir()):
            raise BudgetError('ledger volume is not empty')
        os.chmod(ROOT, 0o700)
        os.chown(ROOT, 65532, 65532)
        return {'prepared': True}
    if action == 'initialize':
        if request or list(ROOT.iterdir()):
            raise BudgetError('ledger initialization refused')
        initialize(FILE, MAXIMUM)
    elif action == 'status':
        if set(request) != {'identity'}:
            raise BudgetError('binding unavailable')
        attempt(request['identity'])
        state = Ledger(FILE, MAXIMUM, request['identity']).state()
        return {'identity': request['identity'], 'state': state}
    elif action == 'attempt':
        if set(request) != {'identity','attempt_id'}:
            raise BudgetError('binding unavailable')
        attempt(request['identity']);attempt(request['attempt_id'])
        ledger=Ledger(FILE,MAXIMUM,request['identity'])
        state=ledger.state()
        with ledger.transaction() as (db,_):
            row=db.execute('SELECT state,ceiling,actual FROM attempts WHERE id=?',(request['attempt_id'],)).fetchone()
        return {'identity':request['identity'],'state':state,'attempt':None if row is None else {'state':row[0],'reserved':row[1],'actual':row[2]}}
    elif action == 'attempts':
        if set(request)!={'identity','attempt_ids'}:raise BudgetError('binding unavailable')
        identifiers=request['attempt_ids']
        if not isinstance(identifiers,list) or not 1<=len(identifiers)<=90 or len(set(identifiers))!=len(identifiers):raise BudgetError('attempt list invalid')
        for identifier in identifiers:attempt(identifier)
        ledger=Ledger(FILE,MAXIMUM,request['identity'])
        with ledger.transaction() as (db,_):
            rows={identifier:db.execute('SELECT state,ceiling,actual FROM attempts WHERE id=?',(identifier,)).fetchone() for identifier in identifiers}
        return {'attempts':{key:None if row is None else {'state':row[0],'reserved':row[1],'actual':row[2]} for key,row in rows.items()},'state':ledger.state()}
    elif action == 'adopt':
        if request:
            raise BudgetError('binding unavailable')
    else:
        raise BudgetError('unsupported lifecycle action')
    if not FILE.is_file() or FILE.is_symlink():
        raise BudgetError('ledger file unavailable')
    with closing(sqlite3.connect(FILE.as_uri()+'?mode=rw', uri=True, timeout=5)) as db:
        row = db.execute('SELECT identity FROM budget WHERE singleton=1').fetchone()
    if not row:
        raise BudgetError('ledger identity unavailable')
    identity = attempt(row[0])
    return {'identity': identity, 'state': Ledger(FILE, MAXIMUM, identity).state()}


if __name__ == '__main__':
    try:
        if len(sys.argv) != 2:
            raise BudgetError('one lifecycle action required')
        raw = sys.stdin.buffer.read(4097)
        if len(raw) > 4096:
            raise BudgetError('lifecycle input too large')
        request = json.loads(raw)
        if not isinstance(request, dict):
            raise BudgetError('invalid lifecycle input')
        print(json.dumps(run(sys.argv[1], request), separators=(',', ':')))
    except Exception:
        print(json.dumps({'error': 'ledger lifecycle refused'}))
        sys.exit(1)
