"""One authorized synthetic-image tutoring turn; shared budget and no retry."""
import base64,hashlib,io,json,re,secrets,sys,time
from PIL import Image,ImageDraw,ImageFont
from visual_acceptance_client import Client,ROOT,WORK

def main():
 marker=sys.argv[1];assert re.fullmatch('assistant-v[1-9][0-9]*',marker)
 with (WORK/(marker+'.once')).open('x') as f:f.write('At most one planner plus one Qwen turn; no paid retry.\n')
 c=Client();report={'success':False,'budget_before':c.budget()}
 try:
  profile=c.api('/api/v1/learning-workspace/profile');profile['visual_mode']='vision';profile['tools']=[]
  saved=c.api('/api/v1/learning-workspace/profile',body=profile,method='PUT');assert saved['visual_mode']=='vision'
  conv=c.api('/api/v1/conversations',method='POST',want=201)['conversation_id'];report['conversation']=conv
  number=str(secrets.randbelow(900000)+100000)
  image=Image.new('RGB',(960,360),'white');ImageDraw.Draw(image).text((45,70),number,font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',120),fill='black')
  buf=io.BytesIO();image.save(buf,format='PNG');original=buf.getvalue();report['image_sha256']=hashlib.sha256(original).hexdigest()
  path='/api/v1/learning-workspace/'+conv
  body={'name':'visual-number.png','data':base64.b64encode(original).decode()}
  for role in ('peer','teacher','visitor'):c.api(path+'/files',role,body,want=404)
  c.api(path+'/files',body=body)
  for role in ('peer','teacher','visitor'):c.api(path+'/history',role,want=404)
  started=time.monotonic();report['message_attempted']=True
  (WORK/(marker+'-result.json')).write_text(json.dumps(report),encoding='utf8')
  raw=c.api('/api/v1/conversations/'+conv+'/messages',body={'client_message_id':marker+'-one-message','content':'请照读我刚上传的图片里六位数字，不要推测，不需要调用工具。只回答数字。','personal':True},raw=True).decode()
  report['duration_ms']=round((time.monotonic()-started)*1000)
  report['completed']='event: done' in raw
  history=c.api(path+'/history');turn=history['turns'][0]
  report['number_correct']=number in turn['answer'];report['status']=turn['status'];report['persisted']=turn['status']=='completed'
  report['success']=report['number_correct'] and report['completed'] and report['persisted']
  # A private synthetic test transcript only; public evidence carries booleans.
  (WORK/(marker+'-stream.txt')).write_text(raw,encoding='utf8')
 finally:
  report['budget_after']=c.budget()
  (WORK/(marker+'-result.json')).write_text(json.dumps(report,indent=2),encoding='utf8')
 print(json.dumps(report));return 0 if report['success'] else 1
if __name__=='__main__':sys.exit(main())
