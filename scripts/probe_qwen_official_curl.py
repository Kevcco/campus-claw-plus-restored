"""One explicitly authorized official-style curl request, independent of vision.py.

Only the existing budget ledger is reused. The credential is supplied to curl
over stdin; raw response files remain in the restricted ignored directory.
"""
import hashlib
import argparse
import json
from pathlib import Path
import re
import subprocess
import sys
import time
import uuid

ROOT=Path(__file__).resolve().parents[1]
PRIVATE=ROOT/'output/vision-model'
MARKER='official-curl-v1'
CEILING=32560
LEDGER=r'''
import json,os,sys
sys.path.insert(0,'/app')
from runtime_wallet import RuntimeLedger
x=json.load(sys.stdin)
l=RuntimeLedger('/run/model-budget/binding.json','/ledger/shared.sqlite',os.environ['MODEL_BUDGET_EXPECTED_IDENTITY'])
if x['action']=='reserve':l.reserve(x['id'],'chat',32560)
elif x['action']=='send':l.begin_send(x['id'])
elif x['action']=='unknown':l.unknown(x['id'])
elif x['action']=='settle':l.settle(x['id'],x['actual'],force_block=x['overrun'])
elif x['action']!='state':raise ValueError('invalid action')
print(json.dumps(l.state()))
'''


def wallet(action,identifier,**extra):
    result=subprocess.run(['docker','exec','-i','campus-wiring-2be121a1d299-model-gateway-1','python','-c',LEDGER],
        input=json.dumps(dict(action=action,id=identifier,**extra)).encode(),capture_output=True,timeout=15)
    if result.returncode:raise RuntimeError('Budget operation failed; private diagnostics withheld')
    return json.loads(result.stdout)


def main():
    global MARKER
    parser=argparse.ArgumentParser()
    parser.add_argument('--marker',default=MARKER)
    parser.add_argument('--container',action='store_true')
    parser.add_argument('--synthetic',action='store_true')
    args=parser.parse_args()
    if not re.fullmatch(r'official-[a-z0-9-]{1,60}',args.marker):raise ValueError('Invalid marker')
    MARKER=args.marker
    values=dict(line.split('=',1) for line in (PRIVATE/'.env').read_text().splitlines() if '=' in line)
    base=values['VISION_BASE_URL'];key=values['VISION_API_KEY']
    if not re.fullmatch(r'https://[a-z0-9-]+\.cn-beijing\.maas\.aliyuncs\.com/compatible-mode/v1',base):
        raise ValueError('Unexpected endpoint')
    if not re.fullmatch(r'[A-Za-z0-9._-]{16,4096}',key):raise ValueError('Invalid private credential')
    # Official one-image example. Only max_tokens is added to bound output cost.
    body={'model':'qwen3-vl-plus','messages':[{'role':'user','content':[
        {'type':'text','text':'这是什么'},
        {'type':'image_url','image_url':{'url':'https://dashscope.oss-cn-beijing.aliyuncs.com/images/dog_and_girl.jpeg'}}]}],
        'max_tokens':256}
    if args.synthetic:
        import base64,io
        from PIL import Image,ImageDraw,ImageFont
        picture=Image.new('RGB',(640,240),'white')
        ImageDraw.Draw(picture).text((35,45),'376 / 100 = 3.76',fill='black',font=ImageFont.truetype('arial.ttf',64))
        buffer=io.BytesIO();picture.save(buffer,format='PNG')
        body['messages'][0]['content'][0]['text']='Read the equation in this image. Return only the equation.'
        body['messages'][0]['content'][1]['image_url']['url']='data:image/png;base64,'+base64.b64encode(buffer.getvalue()).decode()
    identifier=uuid.uuid4().hex
    with (PRIVATE/(MARKER+'.once')).open('x',encoding='utf8') as stream:
        stream.write(json.dumps({'attempt_id':identifier,'ceiling_micro_cny':CEILING,'call_limit':1}))
    payload=PRIVATE/(MARKER+'-request.json');payload.write_text(json.dumps(body,ensure_ascii=False),encoding='utf8')
    response=PRIVATE/(MARKER+'-response.json');headers=PRIVATE/(MARKER+'-headers.txt')
    receipt={'method':'official-style curl.exe, host network, no custom model adapter',
        'model':'qwen3-vl-plus','call_limit':1,'added_parameter':{'max_tokens':256},
        'request_sha256':hashlib.sha256(payload.read_bytes()).hexdigest(),
        'budget_before':wallet('state',identifier),'reserved_ceiling_micro_cny':CEILING}
    wallet('reserve',identifier)
    wallet('send',identifier)
    state='sent';started=time.monotonic()
    try:
        config='url = "'+base+'/chat/completions"\nheader = "Authorization: Bearer '+key+'"\nheader = "Content-Type: application/json"\n'
        if args.container:
            program='''import sys,json,http.client,urllib.parse
x=json.load(sys.stdin);u=urllib.parse.urlsplit(x['url'])
c=http.client.HTTPSConnection(u.hostname,timeout=60)
try:
 c.request('POST',u.path,json.dumps(x['body']).encode(),{'Authorization':'Bearer '+x['key'],'Content-Type':'application/json'})
 r=c.getresponse();raw=r.read(1048577)
 print(json.dumps({'status':r.status,'body':raw.decode(),'request_id':r.getheader('x-request-id','')}))
finally:c.close()
'''
            run=subprocess.run(['docker','exec','-i','campus-wiring-2be121a1d299-model-gateway-1','python','-c',program],input=json.dumps({'url':base+'/chat/completions','key':key,'body':body}).encode(),capture_output=True,timeout=70)
            if run.returncode:raise RuntimeError('Container request failed (private diagnostics withheld)')
            result=json.loads(run.stdout);response.write_text(result['body'],encoding='utf8')
            headers.write_text('x-request-id: '+result['request_id'],encoding='utf8')
            receipt['method']='official minimal body, container standard HTTPS, system DNS'
            run.stdout=str(result['status']).encode()
        else:
            run=subprocess.run(['curl.exe','--config','-','--silent','--show-error','--retry','0',
            '--connect-timeout','10','--max-time','60','--request','POST','--data-binary','@'+str(payload),
            '--output',str(response),'--dump-header',str(headers),'--write-out','%{http_code}'],
            input=config.encode(),capture_output=True,timeout=70)
        receipt.update(curl_exit_code=run.returncode,http_status=int(run.stdout) if run.stdout.isdigit() else None)
        raw=response.read_bytes() if response.exists() else b''
        receipt['response_sha256']=hashlib.sha256(raw).hexdigest()
        try:value=json.loads(raw)
        except ValueError:value={}
        error=value.get('error',{}) if isinstance(value,dict) else {}
        if isinstance(error,dict):
            for field in ('code','type','message'):
                v=error.get(field)
                if isinstance(v,str):receipt['upstream_'+field]=v.replace(key,'[REDACTED]').replace(base,'[ENDPOINT]')[:1000]
        if isinstance(value,dict):
            for field in ('request_id','requestId'):
                v=value.get(field)
                if isinstance(v,str) and re.fullmatch(r'[A-Za-z0-9_-]{1,128}',v):receipt['provider_request_id']=v
        if headers.exists():
            for line in headers.read_text(errors='replace').splitlines():
                if ':' in line:
                    name,v=line.split(':',1);v=v.strip()
                    if name.lower() in ('x-request-id','x-dashscope-request-id') and re.fullmatch(r'[A-Za-z0-9_-]{1,128}',v):
                        receipt['provider_request_id']=v
        usage=value.get('usage') if isinstance(value,dict) else None
        if isinstance(usage,dict):
            prompt,completion=usage.get('prompt_tokens'),usage.get('completion_tokens')
            details=usage.get('prompt_tokens_details') or {};hit=details.get('cached_tokens',0)
            if (type(prompt) is int and prompt>0 and type(completion) is int and completion>=0
                and type(hit) is int and 0<=hit<=prompt and usage.get('total_tokens')==prompt+completion):
                factor=2 if prompt<=32768 else 3 if prompt<=131072 else 6
                actual=((prompt-hit)*1000000+hit*200000+completion*10000000)*factor
                actual=(actual+1999999)//2000000
                wallet('settle',identifier,actual=actual,overrun=prompt>30000 or completion>256)
                state='settled';receipt.update(usage={'input_tokens':prompt,'output_tokens':completion},cost_micro_cny=actual)
        if receipt.get('http_status')==200 and isinstance(value.get('choices'),list):
            content=value['choices'][0].get('message',{}).get('content')
            if isinstance(content,str):receipt['answer']=content[:1500]
            receipt['finish_reason']=value['choices'][0].get('finish_reason')
            receipt['answer_complete']=receipt['finish_reason']=='stop'
        receipt['success']=bool(receipt.get('http_status')==200 and receipt.get('answer'))
    finally:
        if state=='sent':wallet('unknown',identifier);state='unknown'
        receipt.update(duration_ms=round((time.monotonic()-started)*1000),ledger_state=state,
            budget_after=wallet('state',identifier))
        (PRIVATE/(MARKER+'-result.json')).write_text(json.dumps(receipt,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    # Windows console encodings must not turn a settled successful HTTP call
    # into an apparent failure merely because the model emitted an emoji.
    print(json.dumps(receipt,ensure_ascii=True),flush=True)
    return 0 if receipt.get('success') else 1


if __name__=='__main__':sys.exit(main())
