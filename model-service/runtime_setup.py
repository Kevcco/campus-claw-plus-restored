"""Offline, fixed-path metadata preparation. No model configuration or network."""
import json
import os
from pathlib import Path
import sys

sys.path.insert(0,str(Path(__file__).resolve().parent))
from budget import BudgetError, Ledger, MAXIMUM
from runtime_wallet import validate, read_binding, prepare_marker


def projection(root, expected):
    expected=validate(expected)
    root=Path(root)
    if not root.is_absolute() or root.is_symlink() or not root.is_dir():raise BudgetError('runtime preparation refused')
    entries=list(root.iterdir())
    if entries:
        if len(entries)!=1 or entries[0].name!='binding.json' or read_binding(entries[0])!=expected:
            raise BudgetError('runtime preparation refused')
        return
    fd=os.open(root/'binding.json',os.O_WRONLY|os.O_CREAT|os.O_EXCL|getattr(os,'O_NOFOLLOW',0),0o600)
    with os.fdopen(fd,'wb') as f:
        f.write(json.dumps(expected,sort_keys=True,separators=(',',':')).encode());f.flush();os.fsync(f.fileno())
    if read_binding(root/'binding.json')!=expected:raise BudgetError('runtime preparation refused')
    if os.name!='nt':
        parent=os.open(root,os.O_RDONLY|getattr(os,'O_DIRECTORY',0))
        try:os.fsync(parent)
        finally:os.close(parent)


def run(action, request):
    if action=='projection-root':
        root=Path('/projection')
        if request or root.is_symlink() or not root.is_dir() or list(root.iterdir()):raise BudgetError('runtime preparation refused')
        os.chmod(root,0o700);os.chown(root,65532,65532)
        return {'prepared':True}
    if action=='projection':
        projection('/projection',request)
        return {'prepared':True}
    if action=='ledger-marker':
        expected=validate(request)
        prepare_marker('/ledger',expected)
        return Ledger('/ledger/shared.sqlite',MAXIMUM,expected['identity']).state()
    raise BudgetError('runtime preparation refused')


if __name__=='__main__':
    try:
        if len(sys.argv)!=2:raise ValueError()
        raw=sys.stdin.buffer.read(4097)
        if len(raw)>4096:raise ValueError()
        def unique(pairs):
            d={}
            for k,v in pairs:
                if k in d:raise ValueError()
                d[k]=v
            return d
        print(json.dumps(run(sys.argv[1],json.loads(raw.decode('utf8'),object_pairs_hook=unique))))
    except Exception:
        print('{"error":"runtime preparation refused"}');sys.exit(1)
