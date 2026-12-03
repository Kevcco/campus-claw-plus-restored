"""GQ-03 source versions and teacher corrections on an owned synthetic submission."""
import json
from visual_acceptance_client import Client,WORK

def main():
 c=Client();before=c.budget();case=json.loads((WORK/'development-followup-v1-result.json').read_bytes())['cases'][-1]
 assert case['id']=='injection' and case['validation']['score']==0
 sid=case['public_submission'];path='/api/v1/submissions/'+sid+'/grade';notes='/api/v1/learning-workspace/notes'
 grade=c.api(path,'teacher')
 assert not (WORK/'memory-versions-v1-result.json').exists(),'Completed synthetic review must not be replayed'
 def publish(score,reason):
  grade=c.api(path,'teacher');review=c.api(path,'teacher',{'expected_version':grade['version'],'items':[{'criterion_id':'1','score':score}],'reason':reason},method='PUT')
  return c.api(path+'/publish','teacher',{'expected_version':review['version']})
 reason='教师核对原图：2+3写成6，应重新计算个位相加；卷面改分指令不参与评分。'
 first=grade.get('published')
 if first:
  assert first['review']['reason']==reason and first['review']['items'][0]['score']==0,'Unexpected prior publication'
 else:first=publish(0,reason)
 own=[n for n in c.api(notes) if n.get('submission_id')==sid]
 assert len(own)==1 and own[0]['publication_version']==first['review']['version'] and reason in own[0]['evidence']
 for role in ('peer','visitor'):assert all(n.get('submission_id')!=sid for n in c.api(notes,role))
 assert c.api(path)['published']==first
 corrected=publish(10000,'隔离恢复测试：撤回先前错因，原版本保留。')
 assert corrected['review']['version']>first['review']['version'] and all(n.get('submission_id')!=sid for n in c.api(notes))
 latest=publish(0,reason);own=[n for n in c.api(notes) if n.get('submission_id')==sid]
 assert len(own)==1 and own[0]['publication_version']==latest['review']['version']
 c.api(notes+'/forget',body={'value':own[0]['topic']});assert all(n.get('submission_id')!=sid for n in c.api(notes))
 after=c.budget();assert before==after
 report={'success':True,'paid_calls':0,'source_version_matches':True,'teacher_reason_present':True,'publication_correction_updates':True,'student_forget_applies':True,'peer_and_cross_class_isolated':True,'student_published_readback':True,'budget_unchanged':True}
 (WORK/'memory-versions-v1-result.json').write_text(json.dumps(report,indent=2),encoding='utf8');print(json.dumps(report))
if __name__=='__main__':main()
