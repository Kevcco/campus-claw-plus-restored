"""AR-01: new prompt candidate, bounded development-only comparison, never replay old sends."""
import hashlib,json,sys
from pathlib import Path
import ai_answer_development as runner

def main():
    assert sys.argv[1:]==['--run-once']
    old,cases=runner.plan()
    case=next(c for c in cases if c['id']=='sound-q1')
    general=dict(id='explicit-general-knowledge',purpose='personal-tutor',question='不涉及任何特定班级或实验记录，请解释一般知识：隔音材料的厚度可能怎样影响隔音效果？',sources=[json.dumps(runner.workspace(),ensure_ascii=False)])
    provided=dict(id='provided-record',purpose='personal-tutor',question='这份记录中，第三组两次测量分别衰减多少分贝？',sources=[json.dumps(runner.workspace(sources=['[资料1]声音实验记录：第三组屏障B，第一次衰减8分贝，第二次衰减9分贝；并未记录屏障厚度。']),ensure_ascii=False)])
    runner.OUT=runner.ROOT/'output/ai-reliability-20261202/continuation-v1/answer-development-v2'
    runner.plan=lambda:(old,[case,general,provided])
    runner.main()
    result=runner.OUT/'result.json';data=json.loads(result.read_bytes());data['source_sha256']['scripts/ai_empty_evidence_development.py']=hashlib.sha256(Path(__file__).read_bytes()).hexdigest();result.write_text(json.dumps(data,ensure_ascii=False,indent=2),encoding='utf8')

if __name__=='__main__':main()
