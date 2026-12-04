"""Exercise a disposable portable installation over CA-verified host HTTPS.

Requires --name acceptance-* to avoid selecting a normal user's installation.
Creates test assignments; the caller owns and later removes the disposable DB.
"""
import argparse
from base64 import b64encode
from datetime import datetime,timedelta,timezone
import http.client
import json
import secrets
import socket
import ssl
import time
from urllib.parse import urlsplit

from campus import state_path,check_ownership,compose,digest,installation_compose,json_write,lock,upgrade_assistant_materials


class Client:
    def __init__(self,directory,site):
        self.origin=site['origin'];self.port=urlsplit(self.origin).port
        self.context=ssl.create_default_context(cafile=str(directory/'credentials/ca.pem'))
        self.tokens={}
        accounts=json.loads((directory/'accounts.json').read_bytes())
        for role,user in accounts.items():
            value=self.api('/api/v1/auth/login',role,body={k:user[k] for k in ['username','password']},method='POST')
            self.tokens[role]=value['access_token']

    def api(self,path,role='student',*,body=None,method='GET',want=200,key=None,raw=False):
        connection=http.client.HTTPSConnection('localhost',self.port,context=self.context,timeout=60)
        # Keep TLS verification and Host=localhost, avoid OS IPv6 fallback.
        connection.sock=self.context.wrap_socket(socket.create_connection(('127.0.0.1',self.port),10),server_hostname='localhost')
        headers={'Origin':self.origin,'Content-Type':'application/json'}
        if role in self.tokens:headers['Authorization']='Bearer '+self.tokens[role]
        if key:headers['Idempotency-Key']=key
        try:
            connection.request(method,path,None if body is None else json.dumps(body).encode(),headers)
            response=connection.getresponse();data=response.read()
            if response.status!=want:raise AssertionError(path+': HTTP '+str(response.status)+', expected '+str(want))
            return data if raw else json.loads(data)
        finally:connection.close()


def verify(directory,site,*,upgrade=False):
    if not site['name'].startswith('acceptance'):
        raise RuntimeError('Use a disposable --name acceptance-* installation')
    check_ownership(site)
    report=dict(success=False,model_calls=0,checks=[])
    record=lambda name:report['checks'].append(name)
    client=Client(directory,site)
    assert client.api('/health')['status']=='ok';record('host HTTPS with CA and hostname verification')
    assert b'<html' in client.api('/app',raw=True).lower();record('frontend application served')
    for role in ['teacher','student']:
        assert client.api('/api/v1/me',role)['role']==role
        client.api('/api/v1/auth/session-policy',role)
        client.api('/api/v1/learning-workspace/profile',role)
    record('both roles login, session policy and settings')
    path='/api/v1/learning-workspace/models'
    # Saving a disabled configuration does not contact a provider.
    key='portable-verification-'+secrets.token_hex(16)
    previous=client.api(path,'teacher')
    version=next((x['version'] for x in previous if x['purpose']=='chat'),0)
    value=client.api(path,'teacher',method='PUT',body=dict(purpose='chat',version=version,
        endpoint='https://example.com/v1',model='verification-only',api_key=key))
    assert value['has_key'] and not value['enabled'] and key not in json.dumps(value)
    student=client.api(path,'student')
    assert not any(row['has_key'] for row in student)
    record('personal configuration stored without key echo; other account cannot read it')
    assignment=client.api('/api/v1/assignments','teacher',method='POST',want=201,
        body=dict(title='独立安装验证',description='请计算 1 + 1。',
                  deadline=(datetime.now(timezone.utc)+timedelta(days=7)).strftime('%Y-%m-%dT%H:%M:%S.000Z')))
    client.api('/api/v1/assignments/'+assignment['id'])
    submission=client.api('/api/v1/assignments/'+assignment['id']+'/submissions',method='POST',want=202,
        key=secrets.token_hex(16),body=dict(answer='2',assignment_version=assignment['version']))
    detail=client.api('/api/v1/submissions/'+submission['submission_id'],'teacher')
    assert detail['answer']=='2';record('teacher publishes assignment, student submits, teacher reads answer')
    # Check platform refusal inside our gateway without sending anything externally.
    code='''import http.client,json,os
c=http.client.HTTPConnection("127.0.0.1",8093,timeout=3)
c.request("POST","/internal/generate",body="{}",headers={"Authorization":"Bearer "+os.environ["MODEL_GATEWAY_TOKEN"],"Content-Type":"application/json"})
r=c.getresponse();b=json.loads(r.read());assert r.status==503 and b["reason"]=="platform_not_configured"
print("platform request refused")'''
    compose(directory,site,['exec','-T','model-gateway','python','-c',code],label='verify-platform-refusal')
    record('platform model request explicitly refused without credentials')
    files=['accounts.json','tokens.json','credential.key','credentials/ca.pem','credentials/https.pem']
    original_compose = installation_compose(directory,site)
    files.append(original_compose.name)
    before={name:digest(directory/name) for name in files}
    if upgrade:
        with lock(directory):
            upgrade_assistant_materials(directory,site)
        updated=json.loads((directory/'site.json').read_bytes())
        assert updated['project']==site['project'] and updated['origin']==site['origin']
        candidate=installation_compose(directory,updated)
        assert candidate != original_compose
        assert json.loads(candidate.read_bytes())['volumes']==json.loads(original_compose.read_bytes())['volumes']
        site=updated
        assert client.api('/health')['status']=='ok'
        assert client.api('/api/v1/submissions/'+submission['submission_id'],'teacher')['answer']=='2'
        assert any(row['has_key'] and row['model']=='verification-only' for row in client.api(path,'teacher'))
        record('assistant upgrade preserves existing assignment, personal configuration and pre-upgrade sessions')
        notes='/api/v1/learning-workspace/personal-materials'
        content='升级回读测试笔记'
        item=client.api(notes,method='POST',body={'name':'upgrade-check.txt','data':b64encode(content.encode()).decode()})
        assert client.api(notes+'/'+item['id'])['text']==content
        client.api(notes+'/'+item['id'],'teacher',want=404)
        record('student can save and read a new note after upgrade, teacher cannot read it')

    compose(directory,site,['stop'],label='verify-stop')
    compose(directory,site,['up','-d','--no-build','--pull','never','--wait','--wait-timeout','120'],label='verify-restart')
    assert before=={name:digest(directory/name) for name in files}
    assert client.api('/api/v1/submissions/'+submission['submission_id'],'teacher')['answer']=='2'
    assert any(row['has_key'] and row['model']=='verification-only' for row in client.api(path,'teacher'))
    record('restart preserves credentials, database, settings and pre-restart sessions')
    report['success']=True
    json_write(directory/'verification.json',report)
    print(json.dumps(report,ensure_ascii=False))


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--name',required=True)
    parser.add_argument('--assistant-materials-upgrade',action='store_true',help='Upgrade the disposable installation in place, then verify note and data readback')
    args=parser.parse_args();directory=state_path(args.name)
    verify(directory,json.loads((directory/'site.json').read_bytes()),upgrade=args.assistant_materials_upgrade)
