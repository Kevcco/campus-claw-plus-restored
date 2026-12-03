"""Frozen five-path real assistant batch, isolated classroom, shared 20 CNY ledger."""
import base64,hashlib,io,json,secrets,time,urllib.request,uuid
from pathlib import Path
from PIL import Image,ImageDraw,ImageFont
import visual_acceptance_client as protocol
protocol.WORK=protocol.ROOT/'output/vision-model/p1-20261129'
ROOT,WORK=protocol.ROOT,protocol.WORK

def main():
 c=protocol.Client();folder=WORK/'assistant-live-v1';folder.mkdir(exist_ok=False)
 number=str(secrets.randbelow(900000)+100000)
 cases=[('general','为什么月亮自己不发光仍看得见？用两句话说明。'),('sources','灯塔课程暗号'),('tools','请先用长度换算工具把 285 厘米换成米，再用算式核对工具检查 285/100=2.85。两步都实际核对后告诉我结果。'),('memory','我总把同分母分数相加时的分母也相加，比如1/5+2/5=3/10，我不会这个知识点。请记住这个薄弱点并帮助我理解。'),('image','请照读刚上传图片里的六位数字，只回答数字，不需要使用计算工具。')]
 before=c.budget();assert before[0]==20_000_000 and not before[3] and before[0]-before[1]-before[2]>=8_000_000
 freeze={'cases':cases,'image_number':number,'maximum_model_calls':35,'maximum_tool_calls':30,'budget_before':before,'batch_ceiling_micro_cny':8_000_000,'no_automatic_retry':True}
 (folder/'freeze.json').write_text(json.dumps(freeze,ensure_ascii=False,indent=2),encoding='utf8')
 boundary='p1-'+uuid.uuid4().hex
 body=(f'--{boundary}\r\nContent-Disposition: form-data; name="title"\r\n\r\n灯塔课程暗号\r\n--{boundary}\r\nContent-Disposition: form-data; name="file"; filename="class-notes.txt"\r\nContent-Type: text/plain\r\n\r\n灯塔课程暗号是松柏7319。本段是本机隔离验收编写的虚构资料。\r\n--{boundary}--\r\n').encode()
 req=urllib.request.Request(c.site['origin']+'/api/v1/materials',data=body,headers={'Authorization':'Bearer '+c.tokens['teacher'],'Origin':c.site['origin'],'Content-Type':'multipart/form-data; boundary='+boundary,'Idempotency-Key':'p1-source-'+uuid.uuid4().hex})
 with c.opener.open(req,timeout=20) as reply:assert reply.status==201;material=json.loads(reply.read())
 profile=c.api('/api/v1/learning-workspace/profile');profile['tools']=[{'name':'核对算式','value':'check-arithmetic-step','enabled':True},{'name':'长度换算','value':'http://mcp-addon-units:8090/mcp#convert_length','enabled':True}]
 profile['visual_mode']='ocr';c.api('/api/v1/learning-workspace/profile',body=profile,method='PUT')
 report={'success':False,'budget_before':before,'material':material,'cases':[]}
 def save():(folder/'result.json').write_text(json.dumps(report,ensure_ascii=False,indent=2),encoding='utf8')
 save()
 for name,question in cases:
  conv=c.api('/api/v1/conversations',method='POST',want=201)['conversation_id'];path='/api/v1/learning-workspace/'+conv
  if name=='image':
   profile=c.api('/api/v1/learning-workspace/profile');profile['visual_mode']='vision';c.api('/api/v1/learning-workspace/profile',body=profile,method='PUT')
   image=Image.new('RGB',(960,360),'white');ImageDraw.Draw(image).text((45,70),number,font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',120),fill='black');buffer=io.BytesIO();image.save(buffer,format='PNG')
   c.api(path+'/files',body={'name':'six-digits.png','data':base64.b64encode(buffer.getvalue()).decode()})
  current=c.budget();assert current[1]+current[2]-before[1]-before[2]+1_512_000<=8_000_000 and not current[3]
  case={'name':name,'conversation':conv,'attempted':False,'completed':False};report['cases'].append(case);save()
  (folder/(name+'.once')).write_text('Single real message; never replay.\n');case['attempted']=True;save();started=time.monotonic()
  try:
   stream=c.api('/api/v1/conversations/'+conv+'/messages',body={'client_message_id':'p1-assistant-'+uuid.uuid4().hex,'content':question,'personal':True},raw=True).decode()
   (folder/(name+'-stream.txt')).write_text(stream,encoding='utf8');case['seconds']=round(time.monotonic()-started,3)
   history=c.api(path+'/history');turn=history['turns'][0];steps=c.api(path+'/'+turn['id']+'/steps');case.update(turn=turn,steps=steps,completed=turn['status']=='completed' and 'event: done' in stream)
   case['tool_calls']=sum(s['kind']=='tool' and s['state']=='completed' for s in steps);case['model_stages']=sum(s['kind']=='model' for s in steps)
   if name=='sources':case['source_correct']='松柏7319' in turn['answer'] and '灯塔课程暗号' in stream
   if name=='tools':case['two_tools']=case['tool_calls']>=2 and '2.85' in turn['answer']
   if name=='image':case['image_correct']=number in turn['answer']
   if name=='memory':case['notes']=c.api('/api/v1/learning-workspace/notes');case['memory_saved']=any('对话 · '+conv in n['source'] for n in case['notes'])
   for role in ('peer','teacher','visitor'):c.api(path+'/history',role,want=404);c.api(path+'/'+turn['id']+'/steps',role,want=404)
   case['isolation']=True
  except Exception as e:case['error']=type(e).__name__
  finally:case['budget_after']=c.budget();save()
  print(name+': '+('completed' if case['completed'] else 'failed; retained, no retry'),flush=True)
 report['budget_after']=c.budget();report['success']=all(x['completed'] and x.get('source_correct',True) and x.get('two_tools',True) and x.get('image_correct',True) and x.get('memory_saved',True) for x in report['cases']);save()
 print(json.dumps({'success':report['success'],'completed':sum(x['completed'] for x in report['cases']),'charged_delta':report['budget_after'][1]-before[1],'held_delta':report['budget_after'][2]-before[2]}))
 return 0 if report['success'] else 1
if __name__=='__main__':raise SystemExit(main())
