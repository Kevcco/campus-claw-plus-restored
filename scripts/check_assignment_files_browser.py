"""Exercise current Docker pages and parser/OCR with original answer files; no grading/model calls."""
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from docx import Document
from PIL import Image, ImageDraw, ImageFont
from playwright.sync_api import expect, sync_playwright
from local_classroom_rehearsal import ROOT, firefox_executable

def fixtures():
    text='The answer is 42. Show each step clearly.'
    doc=Document();doc.add_paragraph(text);word=io.BytesIO();doc.save(word)
    canvas=Image.new('RGB',(1500,300),'white')
    font=ImageFont.truetype('C:/Windows/Fonts/arial.ttf',48)
    ImageDraw.Draw(canvas).text((45,90),text,font=font,fill='black')
    png=io.BytesIO();canvas.save(png,format='PNG')
    jpg=io.BytesIO();canvas.save(jpg,format='JPEG',quality=95)
    stream=('BT /F1 18 Tf 40 700 Td ('+text+') Tj ET').encode()
    objs=[b'<< /Type /Catalog /Pages 2 0 R >>',b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
      b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      b'<< /Length '+str(len(stream)).encode()+b' >>\nstream\n'+stream+b'\nendstream']
    pdf=bytearray(b'%PDF-1.4\n');offsets=[0]
    for i,obj in enumerate(objs,1):
        offsets.append(len(pdf));pdf.extend(str(i).encode()+b' 0 obj\n'+obj+b'\nendobj\n')
    xref=len(pdf);pdf.extend(b'xref\n0 6\n0000000000 65535 f \n')
    for pos in offsets[1:]:pdf.extend(('%010d 00000 n \n'%pos).encode())
    pdf.extend(b'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+str(xref).encode()+b'\n%%EOF\n')
    return [('answer.txt',text.encode()),('answer.docx',word.getvalue()),('answer.pdf',bytes(pdf)),('answer.png',png.getvalue()),('answer.jpg',jpg.getvalue())]

def run():
    site=json.loads((ROOT/'output/classroom-local/site.json').read_bytes())
    ready=json.loads(Path(site['ready']).read_bytes())
    users=json.loads((Path(ready['private_directory'])/'accounts.json').read_bytes())
    origin=site['origin'];out=ROOT/'output/classroom-local/assignment-files';out.mkdir(exist_ok=True)
    os.environ['NODE_EXTRA_CA_CERTS']=str(ROOT/'output/classroom-local/localhost.pem')
    evidence=[]
    with tempfile.TemporaryDirectory(dir=ROOT/'output',prefix='assignment-files-') as temp,sync_playwright() as pw:
        binary=firefox_executable(pw)
        for role in ('student','teacher'):
            profile=Path(temp)/'output/local-system'/role
            subprocess.run([sys.executable,str(ROOT/'scripts/local-system-trust.py'),str(binary.parent),str(profile),str(ROOT/'output/classroom-local/localhost.pem')],cwd=temp,capture_output=True,check=True)
            with pw.firefox.launch_persistent_context(str(profile),executable_path=str(binary),headless=True,viewport={'width':1500,'height':950},firefox_user_prefs={'network.proxy.type':0}) as context:
                page=context.pages[0];page.set_default_timeout(15000)
                page.goto(origin+'/login')
                page.get_by_label('用户名').fill(users[role]['username']);page.locator('#password').fill(users[role]['password'])
                page.get_by_role('button',name='登录',exact=True).click();expect(page.locator('.desk-rail')).to_be_visible()
                page.goto(origin+'/app/assignments');page.locator('.assignment-list a').first.click()
                expect(page.get_by_role('heading',name='作业要求',exact=True)).to_be_visible()
                if role=='student':
                    upload=page.locator('.answer-upload input')
                    expect(upload).to_be_enabled()
                    assert page.locator('.answer-file').count()==0, 'User draft files present; do not modify them'
                    for name,data in fixtures():
                        page.locator('#submission-answer').fill('')
                        with page.expect_response(lambda r:r.request.method=='POST' and r.url.endswith('/files'),timeout=65000) as received:
                            upload.set_input_files({'name':name,'mimeType':'application/octet-stream','buffer':data})
                        response=received.value
                        if response.status!=200:
                            page.screenshot(path=out/'upload-failure.png')
                            raise AssertionError(name+' upload HTTP '+str(response.status))
                        result=response.json()
                        assert result['sha256']==hashlib.sha256(data).hexdigest()
                        assert '42' in result['text'], name+' extraction missing answer'
                        expect(page.locator('#submission-answer')).to_have_value('')
                        card=page.locator('.answer-file').filter(has_text=name)
                        card.get_by_text('查看识别文字',exact=True).click()
                        card.get_by_role('button',name='加入文字答案',exact=True).click()
                        assert '42' in page.locator('#submission-answer').input_value()
                        with page.expect_download() as downloaded:
                            card.get_by_role('button',name='下载原件').click()
                        dest=Path(temp)/name;downloaded.value.save_as(dest)
                        assert dest.read_bytes()==data
                        if name.endswith('.png'):
                            card.get_by_role('button',name='查看图片').click()
                            expect(card.locator('img')).to_be_visible()
                            page.screenshot(path=out/'student-upload-image.png',full_page=True)
                        if name.endswith('.docx'):
                            page.screenshot(path=out/'student-answer-desktop.png',full_page=True)
                            page.set_viewport_size({'width':390,'height':844})
                            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                            page.screenshot(path=out/'student-answer-mobile.png',full_page=True)
                            page.set_viewport_size({'width':1500,'height':950})
                        card.get_by_role('button',name='移除附件').click()
                        expect(card).to_have_count(0)
                        evidence.append({'format':name.rsplit('.',1)[1],'upload':200,'extraction':True,'original_bytes_equal':True,'removed':True})
                        print(name+' original + extraction + download verified',flush=True)
                    page.goto(origin+'/app/assistant')
                    expect(page.locator('#assistant-question')).to_be_visible()
                    assert page.locator('.composer-label').count()==0
                else:
                    expect(page.locator('.rubric-state')).to_be_visible()
                    if page.locator('.rubric-state').inner_text()=='未设置':
                        page.get_by_text('设置评分标准',exact=True).click()
                        page.get_by_role('button',name='添加评分项').click()
                        page.get_by_role('button',name='添加评分项').click()
                        rows=page.locator('.learning-rubric-row')
                        for i in range(3):
                            rows.nth(i).locator('input').first.fill('第 '+str(i+1)+' 项：解释方法并展示完整过程')
                        boxes=[rows.nth(i).locator('input').nth(1).bounding_box() for i in range(3)]
                        assert max(b['x'] for b in boxes)-min(b['x'] for b in boxes)<1
                    else:
                        expect(page.locator('.saved-rubric')).to_be_visible()
                    page.screenshot(path=out/'teacher-rubric-desktop.png',full_page=True)
                    page.set_viewport_size({'width':390,'height':844})
                    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
                    page.screenshot(path=out/'teacher-rubric-mobile.png',full_page=True)
                    page.set_viewport_size({'width':1500,'height':950})
                    links=page.locator('.assignment-list a')
                    if links.count():
                        links.first.click()
                        expect(page.get_by_role('heading',name='原答案',exact=True)).to_be_visible()
                        expect(page.get_by_role('button',name='刷新反馈',exact=True)).to_be_enabled()
                        page.screenshot(path=out/'teacher-submission-desktop.png',full_page=True)
    (out/'result.json').write_text(json.dumps({'paid_model_calls':0,'formats':evidence,'roles':['student','teacher'],'viewports':['1500x950','390x844']},ensure_ascii=False,indent=2),encoding='utf-8')
    print('Current HTTPS assignment pages and five formats passed; no submission/model requests',flush=True)

if __name__=='__main__':run()
