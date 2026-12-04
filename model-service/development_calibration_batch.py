"""Fixed offline development batch entry; unavailable to ordinary query calls."""
import json
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from development_calibration import run

if __name__=='__main__':
    try:
        raw=sys.stdin.buffer.read(16385)
        if len(raw)>16384:raise ValueError()
        request=json.loads(raw)
        if 'recovery' not in request:raise ValueError()
        proof=run(request,offline_batch=True)
        print(json.dumps({'success':proof['success'],'completed_batches':sum(b['success'] for b in proof['batches']),'after':proof['after']}))
        sys.exit(0 if proof['success'] else 1)
    except Exception:
        print(json.dumps({'success':False,'error':'offline development batch refused; inspect retained fees/holds'}));sys.exit(1)
