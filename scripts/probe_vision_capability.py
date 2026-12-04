"""Explicit one-shot VI-01 capability probe using the existing bound project ledger.

Credentials enter docker exec over stdin, never argv, logs, receipts or images.
This does not activate the classroom provider or submit any user assignment.
"""
import base64
import hashlib
import io
import json
import re
from pathlib import Path
import secrets
import subprocess
import sys
import uuid
from PIL import Image, ImageDraw, ImageFont

ROOT=Path(__file__).resolve().parents[1]
sys.path.insert(0,str(ROOT/'model-service'))
from vision import VisionProfile,VisionProvider

CHILD=r'''
import sys,json,types,os,time,sqlite3
sys.path.insert(0,'/app')
from runtime_wallet import RuntimeLedger
x=json.load(sys.stdin)
m=types.ModuleType('isolated_vision_probe');sys.modules[m.__name__]=m
exec(compile(x['source'],'isolated_vision_probe.py','exec'),m.__dict__)
ledger=RuntimeLedger('/run/model-budget/binding.json','/ledger/shared.sqlite',os.environ['MODEL_BUDGET_EXPECTED_IDENTITY'])
profile=m.VisionProfile(max_output=256)
provider=m.VisionProvider(x['credential'],x['base_url'],profile)
generator=m.VisionGeneration(ledger,provider)
def state():
 with sqlite3.connect('file:/ledger/shared.sqlite?mode=ro',uri=True) as db:
  return list(db.execute('select limit_units,charged,held,breached from budget').fetchone())
events=[];started=time.monotonic()
receipt={'budget_before':state(),'reserved_ceiling_micro_cny':profile.ceiling(profile.max_input,profile.max_output),'attempted':False}
try:
 def admit():receipt['attempted']=True
 generator.run(x['request'],time.monotonic()+60,admit,events.append,lambda:False)
 receipt['events']=events
 receipt['completed']=bool(events and events[-1]['kind']=='done' and events[-1].get('usage'))
except Exception as error:
 receipt['completed']=False;receipt['error_class']=type(error).__name__
 if isinstance(error,m.VisionUpstreamError):
  receipt['upstream_status']=error.status;receipt['upstream_code']=error.code
 elif isinstance(error,ValueError) and str(error).startswith('vision '):
  receipt['reason']=str(error)
finally:
 receipt['duration_ms']=round((time.monotonic()-started)*1000)
 receipt['budget_after']=state()
 print(json.dumps(receipt,ensure_ascii=False))
'''


def main():
    if len(sys.argv)!=2 or not re.fullmatch(r'capability-v[1-9][0-9]*',sys.argv[1]):
        raise ValueError('Explicit new capability marker required')
    marker_name=sys.argv[1]
    private=ROOT/'output/vision-model'
    values={}
    for line in (private/'.env').read_text(encoding='utf-8').splitlines():
        if line and not line.startswith('#'):
            k,v=line.split('=',1);values[k]=v
    if values.get('VISION_MODEL')!='qwen3-vl-plus':
        raise ValueError('Unexpected model; no request sent')
    profile=VisionProfile(max_output=256)
    provider=VisionProvider(values['VISION_API_KEY'],values['VISION_BASE_URL'],profile)
    number=str(secrets.randbelow(900000)+100000)
    image=Image.new('RGB',(1000,320),'white')
    ImageDraw.Draw(image).text((60,70),number,font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',120),fill='black')
    buffer=io.BytesIO();image.save(buffer,format='PNG');raw=buffer.getvalue()
    request={'attempt_id':uuid.uuid4().hex,'purpose':'vision-probe',
        'question':'Read the six-digit number printed in this image. Return JSON only: {"number":"..."}.',
        'sources':[],'pages':[{'file_id':uuid.uuid4().hex,'page':1,
            'sha256':hashlib.sha256(raw).hexdigest(),'png_base64':base64.b64encode(raw).decode()}]}
    provider.payload(request)
    public={'model':profile.model,'scope':'synthetic visual capability only, not grading quality',
        'image_sha256':hashlib.sha256(raw).hexdigest(),'expected_number':number,
        'call_limit':1,'batch_ceiling_micro_cny':32560,'source_sha256':hashlib.sha256((ROOT/'model-service/vision.py').read_bytes()).hexdigest()}
    # Exclusive marker is never removed/reused, including network failures.
    marker=private/(marker_name+'.once')
    with marker.open('x',encoding='utf8') as stream:
        stream.write(json.dumps({'attempt_id':request['attempt_id'],**public})+'\n')
    payload={'source':(ROOT/'model-service/vision.py').read_text(encoding='utf8'),
        'credential':values['VISION_API_KEY'],'base_url':values['VISION_BASE_URL'],'request':request}
    run=subprocess.run(['docker','exec','-i','campus-wiring-2be121a1d299-model-gateway-1','python','-c',CHILD],
        input=json.dumps(payload,ensure_ascii=False).encode(),capture_output=True,timeout=75)
    if run.returncode:
        public.update(completed=False,error='Private probe process failed; inspect ledger before any new attempt')
    else:
        result=json.loads(run.stdout)
        text=''.join(e.get('text','') for e in result.pop('events',[]) if e['kind']=='token')
        try:actual=json.loads(text).get('number')
        except (ValueError,AttributeError):actual=None
        public.update(result,number_correct=actual==number)
        public['success']=bool(public['completed'] and public['number_correct'])
    (private/(marker_name+'-result.json')).write_text(json.dumps(public,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    print(json.dumps(public,ensure_ascii=False),flush=True)
    return 0 if public.get('success') else 1


if __name__=='__main__':sys.exit(main())
