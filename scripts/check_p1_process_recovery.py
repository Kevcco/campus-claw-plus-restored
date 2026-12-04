"""Actual SIGKILL after durable admission, no real provider dispatch or replay."""
import json,time,subprocess,uuid
from check_p1_browser import protocol,sql,WORK

def main():
 c=protocol.Client();project=c.site['project'];assert project=='campus-visual-e54f0c020d'
 folder=WORK/'process-recovery-v1';folder.mkdir(exist_ok=False);before=c.budget();conv=c.api('/api/v1/conversations',method='POST',want=201)['conversation_id'];attempt=uuid.uuid4().hex
 sql(c,f"INSERT INTO assistant_turns(conversation_id,client_message_id,message_digest,attempt_id,status,body,deadline_at,updated_at) VALUES({int(conv)},'p1-crash-boundary',UNHEX(REPEAT('ab',32)),'{attempt}','generating','',UTC_TIMESTAMP(3)+INTERVAL 60 SECOND,UTC_TIMESTAMP(3));")
 turn=sql(c,f'SELECT id FROM assistant_turns WHERE conversation_id={int(conv)};');assert turn.isdigit()
 sql(c,f"INSERT INTO assistant_questions(turn_id,question) VALUES({turn},'本机持久步骤恢复测试'); INSERT INTO assistant_agent_steps(turn_id,step_number,kind,name,state,summary) VALUES({turn},1,'model','已持久受理但尚未发送','running','');")
 started=time.monotonic();subprocess.run(['docker','kill','--signal','KILL',project+'-backend-1'],capture_output=True,check=True,timeout=15)
 subprocess.run(['docker','compose','-p',project,'-f',str(WORK/'compose.yaml'),'up','-d','--no-build','--no-deps','--wait','--wait-timeout','90','backend'],capture_output=True,check=True,timeout=110)
 while time.monotonic()-started<61:time.sleep(1)
 path='/api/v1/learning-workspace/'+conv;steps=c.api(path+'/'+turn+'/steps');history=c.api(path+'/history');assert steps[0]['state']=='interrupted' and history['turns'][0]['status']=='failed'
 assert sql(c,f'SELECT attempt_id FROM assistant_turns WHERE id={turn};')==attempt
 for role in ('peer','teacher','visitor'):c.api(path+'/'+turn+'/steps',role,want=404)
 after=c.budget();assert after==before
 report={'success':True,'real_backend_sigkill':True,'fixture':'Durable admitted step before provider send; no paid request replayed','seconds':round(time.monotonic()-started,3),'history_failed':True,'step_interrupted':True,'attempt_unchanged':True,'isolation':True,'budget_before':before,'budget_after':after}
 (folder/'result.json').write_text(json.dumps(report,indent=2));print(json.dumps(report))
if __name__=='__main__':main()
