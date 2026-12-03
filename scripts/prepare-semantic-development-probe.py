"""Fixed licensed development passage only; no questions/config/model calls."""
import hashlib
import json
from pathlib import Path
import sys
sys.path.insert(0,str(Path(__file__).resolve().parent))
from semantic_evaluation import load_corpus

try:
    corpus=load_corpus(sys.argv[1],'9eb30648437d404e43cbe05cbc56ec480a8f2939fbb584778bd55c02e99d81fa')
    chunk=corpus['chunks']['python-c09-a:p4']
    if chunk['cohort']!='development':raise ValueError()
    value=chunk['title']+'\n'+chunk['quote']
    digest=hashlib.sha256(value.encode()).hexdigest()
    if digest!='e11466318c341409f2ffca7873167570f522ff64f5d8f444a2378ef651e6e568' or len(value.encode())!=230:raise ValueError()
    print(json.dumps(dict(input=value,input_sha256=digest,chunk_key=chunk['key'],cohort='development')))
except Exception:
    print(json.dumps({'error':'fixed development input unavailable'}));sys.exit(1)
