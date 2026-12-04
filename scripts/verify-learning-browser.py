"""Exercise the real candidate UI against an isolated HTTP contract fixture."""
import http.client
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import sys
from threading import Event, Thread
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from playwright.sync_api import expect, sync_playwright


root = Path(__file__).resolve().parent.parent
preview_port = int(sys.argv[1])
assert 1024 <= preview_port <= 65535
evidence = root / "output" / "learning-browser"
if len(sys.argv) > 2:
    assert re.fullmatch(r'[a-z0-9-]+', sys.argv[2])
    evidence = evidence / sys.argv[2]
evidence.mkdir(parents=True, exist_ok=True)
stamp = "2026-11-24T09:00:00.000Z"
request_id = "a" * 32
assignment = dict(id="1", class_id="1", teacher_id="2", title="整数运算练习", description="计算 3 + 4，并说明步骤。",
                  deadline="2035-01-01T00:00:00.000Z", version=1, created_at=stamp)
submission = dict(id="2", assignment_id="1", assignment_version=1, student_id="1", answer="7", task_id="3", created_at=stamp)
task = dict(task_id="3", submission_id="2", status="succeeded", attempt=1, execution_epoch=1, version=3,
            cancel_requested=False, created_at=stamp, updated_at=stamp, error=None)
standard = dict(criterion_id="1", max_score=10000, description="写出计算过程")
suggestion = dict(schema_version="1", submission_id="2", submission_version=1, rubric_version=1, skill_id="grading",
                  skill_version="1", total_score=10000, max_total=10000,
                  items=[dict(criterion_id="1", score=10000, max_score=10000, reason="结果正确", citations=[])])
quote = "同分母分数可以直接相加。"
citation = dict(material_id="1", chunk_id="1", material_version=1, title="分数练习讲义",
                ordinal=0, char_start=0, char_end=len(quote), quote=quote, url="/api/v1/materials/1")
grade_path = "/api/v1/submissions/2/grade"
correction_path = grade_path + "/publications/2/mistakes/1/correction"
state = {"review": None, "publication": None, "correction": None, "correction_count": 0,
         "rubric": None, "streams": 0, "tool_calls": 0, "guides": 0, "explanations": 0, "turns": {}}
stopped = Event()


def principal(role):
    uid = "2" if role == "teacher" else "1"
    return dict(user_id=uid, class_id="1", role=role, session_id=uid * 32, session_version=1,
                expires_at="2035-01-01T00:00:00.000Z")


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_args):
        pass

    def reply(self, body, status=200, extra=None):
        payload = b"" if body is None else json.dumps(body, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header("Content-Type", "application/json")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Request-ID", request_id)
        self.send_header("Content-Length", str(len(payload)))
        for key, value in (extra or {}).items():
            self.send_header(key, value)
        self.end_headers()
        try:
            self.wfile.write(payload)
        except ConnectionError:
            self.close_connection = True

    def error(self, status):
        codes = {400: "VALIDATION_ERROR", 401: "UNAUTHENTICATED", 403: "FORBIDDEN", 404: "NOT_FOUND", 409: "CONFLICT",503:"DEPENDENCY_UNAVAILABLE"}
        self.reply(dict(request_id=request_id, error=dict(code=codes[status], message="样本", fields=[], details=None)), status)

    def proxy(self):
        connection = http.client.HTTPConnection("127.0.0.1", preview_port, timeout=5)
        try:
            connection.request("GET", self.path)
            result = connection.getresponse()
            payload = result.read()
            self.send_response(result.status)
            self.send_header("Content-Type", result.getheader("Content-Type", "text/plain"))
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)
        finally:
            connection.close()

    def stream(self, body):
        assert body.get("personal") is True
        state["streams"] += 1
        state.setdefault("questions", {})[str(state["streams"])] = body["content"]
        number = str(state["streams"])
        stop_case = "停止" in body["content"]
        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Request-ID", request_id)
        self.end_headers()

        def frame(event, data):
            self.wfile.write(("event: " + event + "\ndata: " + json.dumps(data, ensure_ascii=False) + "\n\n").encode())
            self.wfile.flush()

        frame("meta", {"turn_id": number, "conversation_id": "1", "request_id": request_id,
                       "assistant_version": 1, "citations": [citation] if not stop_case else [], "skill": None})
        text = "已保留出发点。" if stop_case else '**' + quote + '**'
        frame("token", {"turn_id": number, "seq": 1, "text": text})
        failure = None
        if stop_case:
            assert stopped.wait(15), "No explicit browser cancellation"
            failure = dict(code="CANCELLED", message="已取消", retryable=False)
        state["turns"][number] = dict(turn_id=number, conversation_id="1", status="cancelled" if failure else "completed",
                                      text=text, last_seq=1, version=3, error=failure, updated_at=stamp)
        if failure:
            frame("error", dict(turn_id=number, **failure))
        else:
            frame("done", dict(turn_id=number, status="completed", usage=None,
                               usage_unavailable_reason="provider_unavailable", duration_ms=1))

    def handle_method(self):
        if not self.path.startswith("/api/"):
            return self.proxy() if self.command == "GET" else self.error(404)
        role = re.search(r"fixture-role=(teacher|student)", self.headers.get("Cookie", ""))
        role = role.group(1) if role else None
        size = int(self.headers.get("Content-Length", 0))
        body = json.loads(self.rfile.read(size)) if size else None
        path = self.path.split("?")[0]
        if path == "/api/v1/auth/login":
            role = body["username"]
            assert role in {"teacher", "student"} and body["password"] == "fixture"
            return self.reply(dict(access_token="fixture-" + role, token_type="Bearer", expires_in=900, principal=principal(role)),
                              extra={"Set-Cookie": f"fixture-role={role}; Path=/; HttpOnly; SameSite=Lax"})
        if not role:
            return self.error(401)
        if path == "/api/v1/auth/csrf":
            return self.reply(dict(csrf_token=request_id))
        if path == "/api/v1/auth/refresh":
            return self.reply(dict(access_token="fixture-" + role, token_type="Bearer", expires_in=900, principal=principal(role)))
        if path == "/api/v1/auth/logout":
            return self.reply(None, 204, {"Set-Cookie": "fixture-role=; Max-Age=0; Path=/"})
        assert self.headers.get("Authorization") == "Bearer fixture-" + role
        if path=='/api/v1/submissions/2/visual-report' and self.command=='GET':
            return self.reply(dict(report=None))
        if re.fullmatch(r'/api/v1/assignment-files/[a-f0-9]{32}/transcription',path) and self.command=='GET':
            return self.reply(dict(state='none',version=0,text='',model_text='',reason='',editable=role=='student',available=False))
        if path == "/api/v1/me":
            return self.reply(principal(role))
        if path == "/api/v1/assignments/1":
            return self.reply(assignment)
        if path == "/api/v1/assignments/1/submissions":
            return self.reply(dict(items=[submission], page=1, page_size=20, total=1))
        if path == "/api/v1/assignments/1/rubric" and self.command == "GET":
            assert role == "teacher"
            return self.reply(dict(assignment_version=1, rubric_version=state.get('rubric_version',1) if state['rubric'] else 0,
                                   criteria=state['rubric']['criteria'] if state['rubric'] else []))
        if path == "/api/v1/assignments/1/rubric" and self.command == "PUT":
            assert role == 'teacher' and body['assignment_version']==1
            if body['expected_rubric_version']!=state.get('rubric_version',1): return self.error(409)
            state['rubric_version']=body['expected_rubric_version']+1
            state['rubric']={'assignment_version':1,'criteria':body['criteria']}
            return self.reply(dict(state['rubric'],rubric_version=state['rubric_version']))
        if path == "/api/v1/assignments/1/rubric" and self.command == "POST":
            assert role == "teacher" and body["assignment_version"] == 1 and body["criteria"] == [standard]
            state["rubric"] = body
            return self.reply(dict(assignment_version=1, rubric_version=1), 201)
        if path == "/api/v1/submissions/2":
            return self.reply(submission)
        if path == "/api/v1/tasks/3":
            return self.reply(task)
        if path == grade_path and self.command == "GET":
            if role == "student":
                return self.reply(dict(submission_id="2", published=state["publication"])) if state["publication"] else self.error(404)
            result = dict(submission_id="2", version=state["review"]["version"] if state["review"] else 1,
                          criteria=[standard], suggestion=suggestion)
            if state["review"]:
                result["draft"] = state["review"]
            if state["publication"]:
                result["published"] = state["publication"]
            return self.reply(result)
        if path == grade_path and self.command == "PUT":
            assert role == "teacher"
            if state.pop('save_fail_once',False):return self.error(409)
            expected=state['review']['version'] if state['review'] else 1
            assert body['expected_version']==expected
            score=10000 if state.get('adopt_case') else state.get('manual_score',5500)
            assert body['items']==[{'criterion_id':'1','score':score}]
            state['review_writes']=state.get('review_writes',0)+1
            state["review"] = dict(version=expected+1, items=[dict(standard, score=score)], reason=body["reason"], total_score=score, max_total=10000)
            return self.reply(state["review"])
        if path == grade_path + "/publish":
            assert role == "teacher" and body["expected_version"] == state['review']['version']
            state['publish_attempts']=state.get('publish_attempts',0)+1
            if state.pop('publish_fail_once',False):return self.error(503)
            state["publication"] = dict(review=state["review"], original_answer="7")
            return self.reply(state["publication"])
        if path == correction_path and role == "student":
            if self.command == "GET":
                return self.reply(dict(publication_version=2, item=dict(standard, score=5500), feedback="请补齐计算过程。",
                                       original_answer="7", correction=state["correction"]))
            if self.command == "PUT":
                assert body["expected_version"] == 0 and self.headers.get("Idempotency-Key")
                state["correction_count"] += 1
                state["correction"] = dict(version=1, status="submitted", body=body["body"])
                self.connection.shutdown(socket.SHUT_RDWR)
                self.close_connection = True
                return
        if path == correction_path.removesuffix("correction") + "explanation" and self.command == "POST":
            assert role == "student" and state["publication"] and set(body) == {"request_key"}
            state["explanations"] += 1
            return self.reply(dict(kind="explanation", text="先写出两个加数，再补齐过程。", citations=[], usage=None))
        if path == '/api/v1/assignments/1/files':
            if self.command=='GET': return self.reply(state.get('answer_files',[]))
            if body['name']=='damaged.png': return self.error(400)
            data=base64.b64decode(body['data'])
            file=dict(id='b'*32,name=body['name'],media_type='image/png',size_bytes=len(data),sha256=hashlib.sha256(data).hexdigest(),text='')
            state['answer_files']=[file]
            return self.reply(file)
        if path == '/api/v1/assignments/1/file-submissions':
            assert body==dict(answer='',assignment_version=1,file_ids=['b'*32])
            assert self.headers.get('Idempotency-Key')
            state['file_only_submitted']=True
            return self.reply(dict(submission_id='4',task_id='5',status='pending'),202)
        if path == '/api/v1/submissions/4':
            return self.reply(dict(submission,id='4',task_id='5',answer='已提交答案附件，请教师查看原件批阅。'))
        if path == '/api/v1/tasks/5': return self.reply(dict(task,task_id='5',submission_id='4'))
        if path == '/api/v1/submissions/4/files': return self.reply(state['answer_files'])
        if path == '/api/v1/submissions/4/grade': return self.error(404)
        if path == '/api/v1/submissions/2/files' and self.command == 'GET':
            return self.reply([])
        if path == "/api/v1/learning-workspace/profile":
            profiles = state.setdefault("profiles", {})
            profile = profiles.setdefault(role, dict(version=0,prompt="逐步解释",grade="",topics="",progress="",skills=[],tools=[]))
            if self.command == "PUT":
                assert body["version"] == profile["version"]
                profiles[role] = dict(body, version=body["version"]+1)
            return self.reply(profiles[role])
        if path == "/api/v1/learning-workspace/history":
            return self.reply([dict(id="1",title="分数怎么加")] if state["turns"] else [])
        if path == "/api/v1/learning-workspace/1/history":
            return self.reply(dict(turns=[dict(id=k,question=state["questions"][k],answer=v["text"],status=v["status"])
                                    for k,v in reversed(state["turns"].items())], files=state.get("files",[])))
        if path == "/api/v1/learning-workspace/1/files":
            assert body == {"name":"笔记.txt","data":"bm90ZQ=="}
            state["files"] = [{"name":"笔记.txt"}]
            return self.reply({"name":"笔记.txt"})
        if path == "/api/v1/conversations" and self.command == "POST":
            return self.reply(dict(conversation_id="1"), 201)
        if path == "/api/v1/conversations/1/messages":
            return self.stream(body)
        if path == "/api/v1/conversations/1/skills/guided-solving" and self.command == "POST":
            assert body["question"] == "我该从哪一步开始" and set(body) == {"question", "request_key"}
            state["guides"] += 1
            return self.reply(dict(kind="hint", text="先列出已知条件。", citations=[], usage=None))
        if path == "/api/v1/conversations/1/turns/2/cancel":
            stopped.set()
            return self.reply(dict(turn_id="2", status="cancel_requested"), 202)
        if path.startswith("/api/v1/conversations/1/turns/"):
            turn = state["turns"].get(path.rsplit("/", 1)[1])
            return self.reply(turn) if turn else self.error(404)
        if path == "/api/v1/conversations/1/tools/check-arithmetic-step":
            assert body == {"question": "1 ÷ 2 = 2/4"}
            state["tool_calls"] += 1
            return self.reply(dict(content=[dict(type="text", text="这一步成立。")], isError=False))
        if path == "/api/v1/materials/1":
            return self.reply(dict(material=dict(id="1", title="分数练习讲义", version=1, index_status="ready",
                                                 size_bytes=len(quote.encode()), created_at=stamp), body=quote))
        return self.error(404)

    do_GET = handle_method
    do_POST = handle_method
    do_PUT = handle_method


server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
origin = f"http://127.0.0.1:{server.server_port}"
thread = Thread(target=server.serve_forever, daemon=True)
thread.start()
try:
    with sync_playwright() as pw:
        runtime = Path(pw.firefox.executable_path)
        if not runtime.exists():
            runtime = max((Path(os.environ["LOCALAPPDATA"]) / "ms-playwright").glob("firefox-*/firefox/firefox.exe"),
                          key=lambda p: int(p.parents[1].name.split("-")[1]))
        browser = pw.firefox.launch(executable_path=str(runtime), headless=True)
        errors = []

        def login(role, destination):
            page = browser.new_page(viewport={"width": 1280, "height": 900})
            page.on("pageerror", lambda e: errors.append(str(e)))
            page.goto(origin + destination)
            page.get_by_label("用户名").fill(role)
            page.locator("#password").fill("fixture")
            page.get_by_role("button", name="登录", exact=True).click()
            if role=='teacher' and destination.startswith('/app/submissions/'):
                expect(page.locator('.manual-review')).to_be_attached()
                if not page.locator('.manual-review').evaluate('(e)=>e.open'):page.locator('.manual-review summary').click()
            return page

        answer_page=login('student','/app/assignments/1')
        expect(answer_page.locator('.answer-upload input')).to_be_enabled()
        answer_page.locator('.answer-upload input').set_input_files(dict(name='damaged.png',mimeType='image/png',buffer=b'bad'))
        expect(answer_page.get_by_role('alert')).to_contain_text('文件未上传成功')
        expect(answer_page.locator('#answer-error')).to_have_text('')
        answer_page.locator('.answer-upload input').set_input_files(dict(name='handwriting.png',mimeType='image/png',buffer=b'fixture-image'))
        expect(answer_page.locator('.answer-file')).to_contain_text('原文件已保存')
        expect(answer_page.locator('#submission-answer')).to_have_value('')
        expect(answer_page.get_by_role('alert')).to_have_count(0)
        answer_page.reload()
        expect(answer_page.locator('.answer-file')).to_contain_text('handwriting.png')
        expect(answer_page.locator('#submission-answer')).to_have_value('')
        assert answer_page.locator('#submission-answer').bounding_box()['height']<220
        answer_page.screenshot(path=evidence/'answer-file-only-desktop.png',full_page=True)
        answer_page.set_viewport_size({'width':390,'height':844})
        assert answer_page.evaluate('document.documentElement.scrollWidth<=innerWidth')
        answer_page.screenshot(path=evidence/'answer-file-only-mobile.png',full_page=True)
        answer_page.get_by_role('button',name='提交答案',exact=True).click()
        expect(answer_page.get_by_text('已收件 · 等待老师批阅',exact=True)).to_be_visible()
        expect(answer_page.get_by_text('本次附件已转交老师人工批阅，未生成自动评分。',exact=False)).to_be_visible()
        assert state['file_only_submitted']
        answer_page.close()
        print('File-only image: upload errors separated, refresh preserves draft, blank text submitted, manual-review receipt shown')
        student = login("student", "/app/submissions/2")
        expect(student.get_by_text("教师还没有发布本次提交的反馈。")).to_be_visible()
        teacher = login("teacher", "/app/assignments/1")
        expect(teacher.get_by_text('设置评分标准',exact=True)).to_be_visible()
        teacher.route('**/api/v1/assignments/1/rubric', lambda route: route.abort())
        teacher.reload()
        expect(teacher.get_by_role('button',name='重新读取评分标准')).to_be_visible()
        expect(teacher.get_by_text('设置评分标准',exact=True)).to_have_count(0)
        teacher.unroute('**/api/v1/assignments/1/rubric')
        teacher.get_by_role('button',name='重新读取评分标准').click()
        teacher.get_by_text("设置评分标准", exact=True).click()
        teacher.get_by_label("第 1 项评分要求").fill("写出计算过程")
        teacher.get_by_role("button", name="保存评分标准").click()
        expect(teacher.locator('.saved-rubric [role=status]')).to_contain_text('评分标准已保存')
        assert state["rubric"]
        teacher.reload()
        expect(teacher.locator('.saved-rubric').get_by_text('写出计算过程',exact=True)).to_be_visible()
        expect(teacher.locator('.rubric-total')).to_contain_text('100 分')
        expect(teacher.get_by_role('button',name='保存评分标准')).to_have_count(0)
        teacher.goto(origin + '/app/submissions/2')
        teacher.goto(origin + '/app/assignments/1')
        expect(teacher.locator('.saved-rubric').get_by_text('写出计算过程',exact=True)).to_be_visible()
        teacher.get_by_role('button',name='修改评分标准',exact=True).click()
        expect(teacher.get_by_label('第 1 项评分要求')).to_have_value('写出计算过程')
        teacher.get_by_label('第 1 项评分要求').fill('新版计算过程')
        state['rubric_version']=2
        teacher.get_by_role('button',name='保存修改',exact=True).click()
        expect(teacher.get_by_text('评分标准已被其他页面修改。',exact=False)).to_be_visible()
        expect(teacher.get_by_label('第 1 项评分要求')).to_have_value('新版计算过程')
        expect(teacher.get_by_role('button',name='保存修改',exact=True)).to_be_disabled()
        teacher.get_by_role('button',name='重新读取当前标准',exact=True).click()
        expect(teacher.get_by_label('第 1 项评分要求')).to_have_value('新版计算过程')
        teacher.get_by_role('button',name='保存修改',exact=True).click()
        expect(teacher.locator('.saved-rubric').get_by_text('新版计算过程',exact=True)).to_be_visible()
        teacher.reload()
        expect(teacher.locator('.saved-rubric')).to_contain_text('第 3 版')
        teacher.get_by_role('button',name='修改评分标准',exact=True).click()
        teacher.get_by_label('第 1 项评分要求').fill('取消的草稿')
        teacher.get_by_role('button',name='取消修改',exact=True).click()
        expect(teacher.locator('.saved-rubric').get_by_text('新版计算过程',exact=True)).to_be_visible()
        teacher.goto(origin + "/app/submissions/2")
        expect(teacher.get_by_role("heading", name="批改建议 100 / 100 分")).to_be_visible()
        teacher.locator(".manual-review summary").click()
        teacher.get_by_label("写出计算过程的人工分数").fill("55")
        teacher.get_by_label("复核理由").fill("请补齐计算过程。")
        teacher.get_by_role("button", name="保存草稿").click()
        expect(teacher.get_by_text("草稿已保存，学生暂时看不到本次修改。")).to_be_visible()
        saved_writes=state['review_writes']
        assert state['publication'] is None
        expect(teacher.get_by_role('button',name='保存草稿',exact=True)).to_be_disabled()
        teacher.get_by_role("button", name="发布给学生",exact=True).click()
        expect(teacher.get_by_text("成绩与反馈已发布。")).to_be_visible()
        assert state['review_writes']==saved_writes
        expect(teacher.get_by_role('button',name='已发布给学生',exact=True)).to_be_disabled()
        teacher.screenshot(path=evidence / "teacher-review.png", full_page=True)
        teacher.close()

        student.get_by_role("button", name="刷新反馈").click()
        expect(student.get_by_text("已发布 55 / 100 分")).to_be_visible()
        student.get_by_text("查看并订正", exact=True).click()
        note = "先计算 3 + 4，再写出等号右边。"
        student.get_by_label("订正文").fill(note)
        student.get_by_role("button", name="讲解这道错题").click()
        expect(student.get_by_text("先写出两个加数，再补齐过程。")).to_be_visible()
        expect(student.get_by_label("订正文")).to_have_value(note)
        assert state["correction_count"] == 0
        student.get_by_role("button", name="保存订正", exact=True).click()
        expect(student.get_by_role("alert")).to_contain_text("尚未确认")
        expect(student.get_by_label("订正文")).to_have_value(note)
        student.get_by_role("button", name="重新读取已保存内容").click()
        expect(student.get_by_text("已确认本次订正保存成功。")).to_be_visible()
        assert state["correction_count"] == 1
        student.get_by_label('订正文').fill('尚未保存的第二版订正')
        student.get_by_role('button',name='重新读取已保存内容',exact=True).click()
        expect(student.get_by_text('已重新读取保存的订正，编辑框中的文字保持不变。',exact=True)).to_be_visible()
        expect(student.get_by_label('订正文')).to_have_value('尚未保存的第二版订正')
        assert state['correction']['body']==note and state['correction_count']==1
        student.set_viewport_size({"width": 390, "height": 820})
        assert student.evaluate("document.documentElement.scrollWidth <= innerWidth")
        student.screenshot(path=evidence / "student-correction.png", full_page=True)

        student.get_by_role("link", name="学习助手").click()
        student.get_by_label("发消息", exact=True).fill("分数怎么加")
        student.get_by_role("button", name="发送问题").click()
        expect(student.get_by_text("已完成", exact=True)).to_be_visible()
        expect(student.locator('.assistant-answer strong')).to_have_text(quote)
        student.get_by_text("资料出处", exact=True).click()
        expect(student.get_by_role("button", name="分数练习讲义")).to_be_visible()
        # The registered classroom tools retain their original authenticated endpoints.
        def private_post(path, payload):
            response = student.request.post(origin + path, data=payload, headers={"Authorization":"Bearer fixture-student"})
            assert response.status == 200
            return response.json()
        assert private_post("/api/v1/conversations/1/tools/check-arithmetic-step", {"question":"1 ÷ 2 = 2/4"})["content"][0]["text"] == "这一步成立。"
        assert private_post("/api/v1/conversations/1/skills/guided-solving", {"question":"我该从哪一步开始","request_key":"browser-test-guided"})["text"] == "先列出已知条件。"
        student.locator('input[type=file]').set_input_files(dict(name="笔记.txt", mimeType="text/plain", buffer=b"note"))
        expect(student.get_by_text("本会话文件 · 笔记.txt")).to_be_visible()
        student.set_viewport_size({"width": 1280, "height": 900})
        assert student.evaluate("document.documentElement.scrollWidth <= innerWidth")
        student.screenshot(path=evidence / "assistant.png", full_page=True)
        student.get_by_role("button", name="分数练习讲义").click()
        expect(student.get_by_role("heading", name="分数练习讲义")).to_be_visible()

        student.get_by_role("link", name="学习助手").click()
        student.get_by_label("发消息", exact=True).fill("这次用来停止生成")
        student.get_by_role("button", name="发送问题").click()
        expect(student.get_by_text("已保留出发点。")).to_be_visible()
        student.get_by_role("button", name="停止生成").click()
        expect(student.get_by_text("已停止", exact=True)).to_be_visible()
        student.reload()
        expect(student.get_by_text("已保留出发点。")).to_be_visible()
        expect(student.get_by_text("已停止", exact=True)).to_be_visible()
        student.get_by_role("link", name="我的技能").click()
        student.get_by_role("button", name="添加技能").click()
        student.get_by_label("名称",exact=True).fill("用例子解释")
        student.get_by_label("希望助手怎么做").fill("请用生活中的例子")
        student.get_by_role("button",name="保存更改").click()
        expect(student.locator(".settings-feedback")).to_contain_text("已保存")
        student.reload()
        student.locator('.capability-card').filter(has=student.get_by_role('heading',name='用例子解释',exact=True)).get_by_role('button',name='编辑',exact=True).click()
        expect(student.get_by_label("名称",exact=True)).to_have_value("用例子解释")
        student.get_by_role('button',name='关闭',exact=True).click()
        student.get_by_role("link",name="MCP 工具").click()
        student.get_by_role("button",name="添加课堂工具").click()
        student.get_by_label("名称",exact=True).fill("验算")
        student.get_by_role("button",name="保存更改").click()
        expect(student.locator(".settings-feedback")).to_contain_text("已保存")
        student.get_by_role("link",name="学习助手").click()
        student.get_by_role("button",name="分数怎么加", exact=True).click()
        expect(student.get_by_text("本会话文件 · 笔记.txt")).to_be_visible()
        expect(student.get_by_text("已保留出发点。")).to_be_visible()
        assert state["streams"] == 2 and state["tool_calls"] == 1 and state["guides"] == state["explanations"] == 1
        state['review']=None;state['publication']=None
        waiting=login('student','/app/submissions/2')
        expect(waiting.get_by_text('教师还没有发布本次提交的反馈。')).to_be_visible()
        publisher=login('teacher','/app/submissions/2')
        publisher.get_by_label('写出计算过程的人工分数').fill('55')
        publisher.get_by_label('复核理由').fill('保存并发布联验。')
        state['publish_fail_once']=True
        publisher.get_by_role('button',name='发布给学生',exact=True).click()
        expect(publisher.get_by_text('本次修改尚未发布，学生暂时看不到这一版。确认后点击“发布给学生”。',exact=True)).to_be_visible()
        expect(publisher.locator('.learning-section > .learning-error')).to_contain_text('当前服务暂不可用')
        expect(publisher.get_by_label('复核理由')).to_have_value('保存并发布联验。')
        assert state['review'] and state['publication'] is None
        expect(waiting.get_by_text('教师还没有发布本次提交的反馈。')).to_be_visible()
        saved_writes=state['review_writes']
        publisher.get_by_role('button',name='发布给学生',exact=True).click()
        expect(publisher.get_by_text('成绩与反馈已发布。',exact=True)).to_be_visible()
        assert state['review_writes']==saved_writes
        expect(waiting.get_by_text('已发布 55 / 100 分',exact=True)).to_be_visible(timeout=15000)
        expect(waiting.get_by_text('保存并发布联验。',exact=True)).to_be_visible()
        # CJ-SC-05: publish saves new edits, but retry never resaves a draft.
        state['manual_score']=7700
        publisher.get_by_label('写出计算过程的人工分数').fill('101')
        publisher.get_by_role('button',name='发布给学生',exact=True).click()
        expect(publisher.locator('.learning-section > .learning-error')).to_contain_text('每项分数须在 0 和满分之间')
        assert state['review_writes']==saved_writes
        publisher.get_by_label('写出计算过程的人工分数').fill('77')
        publisher.get_by_label('复核理由').fill('修改后直接发布。')
        attempts=state['publish_attempts'];state['save_fail_once']=True
        publisher.get_by_role('button',name='发布给学生',exact=True).click()
        expect(publisher.locator('.learning-section > .learning-error')).to_contain_text('刷新反馈')
        assert state['review_writes']==saved_writes and state['publish_attempts']==attempts
        expect(publisher.get_by_role('button',name='发布给学生',exact=True)).to_be_disabled()
        publisher.get_by_role('button',name='刷新反馈',exact=True).click()
        publisher.get_by_label('写出计算过程的人工分数').fill('77')
        publisher.get_by_label('复核理由').fill('修改后直接发布。')
        publisher.get_by_role('button',name='发布给学生',exact=True).click()
        expect(publisher.get_by_text('已发布 77 / 100 分',exact=True)).to_be_visible()
        assert state['review_writes']==saved_writes+1 and state['publish_attempts']==attempts+1
        expect(waiting.get_by_text('已发布 77 / 100 分',exact=True)).to_be_visible(timeout=15000)
        expect(publisher.get_by_role('button',name='已发布给学生',exact=True)).to_be_disabled()
        state.pop('manual_score')
        print('CJ-SC-05/LR-SC-04: draft privacy, direct publish, validation, conflict, publish-only retry, student receipt and unsaved correction preservation passed')
        publisher.close();waiting.close()
        # GQ-02: adoption is a teacher click; no manual form entry or extra model request.
        state.update(review=None,publication=None,adopt_case=True,review_writes=0,publish_attempts=0)
        adopter=login('teacher','/app/submissions/2')
        adopt=adopter.get_by_role('button',name='采用 AI 建议并发布',exact=True)
        expect(adopt).to_be_enabled()
        adopter.get_by_label('写出计算过程的人工分数').fill('12')
        expect(adopt).to_be_disabled()
        adopter.get_by_role('button',name='放弃未保存的修改').click()
        state['save_fail_once']=True;adopt.click()
        expect(adopter.locator('.learning-section > .learning-error')).to_contain_text('刷新反馈')
        assert state['review_writes']==0 and state['publish_attempts']==0
        expect(adopt).to_be_disabled()
        adopter.get_by_role('button',name='刷新反馈',exact=True).click()
        expect(adopt).to_be_enabled();state['publish_fail_once']=True;adopt.click()
        expect(adopter.locator('.learning-section > .learning-error')).to_contain_text('当前草稿已保留')
        assert state['review_writes']==1 and state['publication'] is None
        expect(adopter.get_by_label('复核理由')).to_contain_text('结果正确')
        # Retry adoption of the same saved suggestion publishes the existing version.
        adopt.click();expect(adopter.get_by_text('成绩与反馈已发布。',exact=True)).to_be_visible()
        assert state['review_writes']==1 and state['publication']['review']['version']==2
        expect(adopter.get_by_role('button',name='已采用 AI 建议并发布',exact=True)).to_be_disabled()
        adopter.reload();expect(adopter.get_by_role('button',name='已采用 AI 建议并发布',exact=True)).to_be_disabled()
        for width in (1440,390):
            adopter.set_viewport_size({'width':width,'height':1000})
            assert adopter.evaluate('document.documentElement.scrollWidth<=innerWidth')
            adopter.screenshot(path=evidence/f'adopt-ai-{width}.png',full_page=True)
        recipient=login('student','/app/submissions/2')
        expect(recipient.get_by_text('已发布 100 / 100 分',exact=True)).to_be_visible()
        expect(recipient.get_by_text('教师已确认采用 AI 批改建议。',exact=False)).to_be_visible()
        expect(recipient.get_by_role('button',name='采用 AI 建议并发布',exact=True)).to_have_count(0)
        recipient.reload();expect(recipient.get_by_text('已发布 100 / 100 分',exact=True)).to_be_visible()
        adopter.close();recipient.close()
        print('GQ-02 AI adoption: manual edit guard, save conflict, publish failure/retry, exact version, no duplicate save, student feedback and responsive layout passed')
        assert not errors, errors
        browser.close()
    print("Teacher review, student confirmation after a dropped reply, guided solving, error explanation, streamed citation, cancellation and restored turn passed")
finally:
    server.shutdown()
    server.server_close()
    thread.join()
