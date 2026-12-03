"""Run FPS browser checks against this workspace's isolated local installation."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

root = Path(__file__).resolve().parent.parent
os.chdir(root)
uploads = sys.argv[1:] == ["--fixture-uploads"]
if uploads:
    assert root.name.startswith("fps-catalog-fixture-") and root.parent.name == "output"
state = root / "output/local-system"
info = json.loads((state / "installation.json").read_text())
samples = json.loads((state / "sample-materials.json").read_text())
origin = info["url"]
evidence = root / "reports/changes/FPS/unified-catalog"
evidence.mkdir(parents=True, exist_ok=True)
results = []

ticket_script = """
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { validateInstallation } from './scripts/local-system.mjs';
import { preparePairFile, ticketRegistration, assertLoopbackBinding } from './scripts/local-seed-install.mjs';
const dir=resolve('output/local-system');
const info=validateInstallation(JSON.parse(readFileSync(dir+'/installation.json','utf8')));
const compose=['compose','--project-name',info.id,'--env-file',dir+'/compose.env',
  '-f','compose.yaml','-f',dir+'/override.json','-f',dir+'/seed-overlay.json'];
const front=execFileSync('docker',[...compose,'ps','-q','frontend'],{encoding:'utf8'}).trim();
assertLoopbackBinding(execFileSync('docker',['inspect','--format','{{json .HostConfig.PortBindings}}',front],{encoding:'utf8'}),info.port);
const page=preparePairFile(info.url,entry=>execFileSync('docker',[...compose,...ticketRegistration],
  {input:JSON.stringify(entry),stdio:['pipe','ignore','pipe']}));
console.log(page);
"""


def mark(label):
    results.append(label)
    print(label, flush=True)


def check_width(page, width, height, title, screenshot=False):
    page.set_viewport_size({"width": width, "height": height})
    assert page.evaluate("document.documentElement.scrollWidth <= innerWidth"), title
    if screenshot:
        page.screenshot(path=evidence / f"{title}-{width}.png", full_page=True)


with sync_playwright() as pw:
    profile = state / "fps-browser"
    browser = Path(pw.firefox.executable_path)
    if not browser.exists():
        browser = max(browser.parents[2].glob("firefox-*/firefox/firefox.exe"),
                      key=lambda candidate: int(candidate.parents[1].name.split("-")[1]))
    subprocess.run([sys.executable, "scripts/local-system-trust.py", str(browser.parent),
                    str(profile), str(state / "ca.pem")], check=True)
    context = pw.firefox.launch_persistent_context(
        str(profile), executable_path=str(browser), headless=True, ignore_https_errors=False, accept_downloads=True,
        firefox_user_prefs={"network.dns.forceResolve": "127.0.0.1", "network.proxy.type": 0,
                            "security.enterprise_roots.enabled": False},
    )
    context.clear_cookies()
    page = context.pages[0]
    try:
        public_requests = []
        page.on("request", lambda request: public_requests.append(urlparse(request.url).path))
        for url in ("/", "/missing"):
            page.goto(origin + url, wait_until="networkidle")
        assert not any(path.startswith(("/api/", "/local-seed/")) for path in public_requests)
        page.goto(origin + "/")
        expect(page.get_by_role("link", name="登录并进入班级")).to_be_visible()
        check_width(page, 360, 800, "home", True)
        mark("Homepage and 404 make no identity or resource requests")
        page.goto(origin + "/login")
        expect(page.get_by_role("button", name="登录", exact=True)).to_be_visible()
        expect(page.get_by_role("heading", name="本机体验账号")).to_have_count(0)
        mark("Unpaired browser requires manual login")
        pair_url = subprocess.check_output(["node", "--input-type=module", "-e", ticket_script], text=True).strip()
        assert urlparse(pair_url).scheme == "file"
        with page.expect_response(lambda res: urlparse(res.url).path == "/local-seed/pair") as pairing:
            page.goto(pair_url, wait_until="commit")
        assert pairing.value.status == 303, f"Pairing returned {pairing.value.status}"
        expect(page.get_by_role("heading", name="本机体验账号")).to_be_visible()
        assert page.url == origin + "/login"
        mark("Real browser file POST pairs on trusted HTTPS")
        for width in (360, 767, 768, 1440):
            check_width(page, width, 800 if width == 360 else 900, "login", width in (360, 1440))
        page.locator("#username").focus()
        for _ in range(3):
            page.keyboard.press("Tab")
        expect(page.get_by_role("button", name="以教师身份登录")).to_be_focused()
        page.keyboard.press("Enter")
        expect(page.get_by_role("heading", name="班级工作台")).to_be_visible()
        expect(page.get_by_text("教师 · 班级ID 1")).to_be_visible()
        expect(page.get_by_role("link", name="查看资料", exact=True)).to_have_count(1)
        expect(page.get_by_role("link", name="上传资料", exact=True)).to_have_count(0)
        for width in (360, 767, 768, 1440):
            check_width(page, width, 900, "workspace-teacher", width in (360, 1440))
        mark("Real teacher login from keyboard and responsive workbench")
        page.get_by_role("link", name="查看资料", exact=True).click()
        expect(page.get_by_role("navigation", name="应用导航").get_by_text("资料", exact=True)).to_have_attribute("aria-current", "page")
        expect(page.get_by_role("link", name="上传资料", exact=True)).to_have_count(1)
        expect(page.get_by_role("navigation", name="资料类型")).to_have_count(0)
        all_rows = page.locator(".material-list > li")
        for format_name in ("TXT", "PDF", "Word"):
            expect(all_rows.filter(has_text=format_name).first).to_be_visible()
        for width in (360, 767, 768, 1440):
            check_width(page, width, 800 if width == 360 else 900, "unified-list", width in (360, 1440))
        page.goto(origin + "/app/materials/documents")
        expect(page.get_by_role("heading", name="班级资料")).to_be_visible()
        assert page.url == origin + "/app/materials"
        mark("One workbench entry and one mixed list, both navigation paths preserved")
        # Force one read to fail without modifying stored data. Retry must send
        # only the failed request and retain the successful records.
        def fail_documents(route):
            route.abort()
        page.route("**/api/v1/documents?page=1&page_size=20", fail_documents)
        try:
            page.reload()
            expect(page.get_by_text("部分资料加载失败", exact=False)).to_be_visible()
            expect(page.get_by_role("link", name="开始使用：班级资料指南")).to_be_visible()
            expect(page.get_by_text("当前班级还没有资料")).to_have_count(0)
            check_width(page, 360, 800, "partial-list", True)
        finally:
            page.unroute("**/api/v1/documents?page=1&page_size=20", fail_documents)
        from_retry = len(public_requests)
        page.get_by_role("button", name="重试加载").click()
        expect(all_rows.filter(has_text="Word").first).to_be_visible()
        assert "/api/v1/materials" not in public_requests[from_retry:]
        mark("Partial list recovery reuses successful records and retries only documents")
        page.get_by_label("关键词").fill("数据库事务")
        page.get_by_role("button", name="搜索").click()
        page.get_by_role("link", name="开始使用：班级资料指南").click()
        expect(page.locator("mark")).to_be_visible()
        with page.expect_download() as download:
            page.get_by_role("button", name="下载原文件").click()
        assert hashlib.sha256(Path(download.value.path()).read_bytes()).hexdigest() == samples["text"]["sha256"]
        mark("Teacher searches TXT, views highlight and downloads original bytes")
        for item in samples["documents"]:
            page.goto(f"{origin}/app/materials/documents/{item['id']}")
            expect(page.get_by_role("heading", name="原文与出处")).to_be_visible()
            with page.expect_download() as document:
                page.get_by_role("button", name="下载原件").click()
            assert hashlib.sha256(Path(document.value.path()).read_bytes()).hexdigest() == item["sha256"]
        mark("Teacher reads PDF and Word and downloads original bytes")
        for url in ("/app/materials/upload", "/app/materials/documents/upload"):
            page.goto(origin + url)
            expect(page.get_by_role("heading", name="上传资料", exact=True)).to_be_visible()
            expect(page.locator("input[type=file]")).to_have_attribute("accept", ".txt,.pdf,.docx")
            assert page.url == origin + "/app/materials/upload"
        check_width(page, 360, 800, "unified-upload", True)
        if uploads:
            posts = []
            page.on("request", lambda request: posts.append(urlparse(request.url).path)
                    if request.method == "POST" and urlparse(request.url).path in ("/api/v1/materials", "/api/v1/documents") else None)
            page.get_by_label("标题").fill("无效文件验收")
            page.locator("input[type=file]").set_input_files(
                {"name": "unsupported.jpg", "mimeType": "image/jpeg", "buffer": b"fixture"})
            page.get_by_role("button", name="上传资料", exact=True).click()
            expect(page.get_by_role("alert")).to_contain_text("请选择 TXT、PDF")
            assert posts == []
            fixtures = root / "document-parser/testdata/acceptance-v1"
            phrase = "跨班资料不可访问"
            payloads = [
                ("TXT", {"name": "catalog.txt", "mimeType": "text/plain", "buffer": phrase.encode()}, phrase.encode(), "/api/v1/materials"),
                ("PDF", str(fixtures / "clear-01.pdf"), (fixtures / "clear-01.pdf").read_bytes(), "/api/v1/documents"),
                ("Word", str(fixtures / "clear-01.docx"), (fixtures / "clear-01.docx").read_bytes(), "/api/v1/documents"),
            ]
            real_pages = []
            for name, source, payload, endpoint in payloads:
                page.goto(origin + "/app/materials/upload")
                title = "统一入口验收 " + name
                page.get_by_label("标题").fill(title)
                page.locator("input[type=file]").set_input_files(source)
                with page.expect_response(lambda res: urlparse(res.url).path == endpoint and res.request.method == "POST") as upload:
                    page.get_by_role("button", name="上传资料", exact=True).click()
                assert upload.value.status == (201 if name == "TXT" else 202)
                expect(page.get_by_role("heading", name=title)).to_be_visible()
                if name != "TXT":
                    expect(page.get_by_role("heading", name="原文与出处")).to_be_visible(timeout=45000)
                real_pages.append(page.url)
                with page.expect_download() as accepted:
                    page.get_by_role("button", name="下载原文件" if name == "TXT" else "下载原件").click()
                assert Path(accepted.value.path()).read_bytes() == payload
                page.get_by_role("link", name="返回资料列表").click()
                expect(page.get_by_role("heading", name="班级资料")).to_be_visible()
                assert page.url == origin + "/app/materials"
            assert posts == ["/api/v1/materials", "/api/v1/documents", "/api/v1/documents"]
            mark("One picker uploads and returns original TXT, PDF and Word bytes through exactly three authorized writes")
            page.get_by_label("关键词").fill(phrase)
            page.get_by_role("button", name="搜索").click()
            for name in ("TXT", "PDF", "Word"):
                expect(page.get_by_role("link", name="统一入口验收 " + name).first).to_be_visible()
            check_width(page, 1440, 900, "unified-search", True)
            for name in ("TXT", "PDF", "Word"):
                page.get_by_role("link", name="统一入口验收 " + name).first.click()
                expect(page.locator("mark").first).to_contain_text(phrase)
                page.get_by_role("link", name="返回资料列表").click()
                page.get_by_label("关键词").fill(phrase)
                page.get_by_role("button", name="搜索").click()
            mark("A single search returns all three formats and each selected citation highlights the original")
        page.get_by_role("link", name="账号与班级", exact=True).click()
        check_width(page, 360, 800, "account-teacher", True)
        page.get_by_role("button", name="切换班级").click()
        page.get_by_label("目标班级ID").fill("2")
        page.get_by_role("button", name="确认切换").click()
        expect(page.get_by_text("教师 · 班级ID 2")).to_be_visible()
        expect(page.get_by_text("当前班级还没有资料")).to_be_visible()
        check_width(page, 360, 800, "materials-empty", True)
        mark("Teacher switches to second class and sees isolated empty state")
        for display, class_id in [("一班学生", 1), ("二班学生", 2)]:
            page.get_by_role("link", name="账号与班级", exact=True).click()
            page.get_by_role("button", name="退出登录").click()
            expect(page.get_by_role("heading", name="登录你的账号")).to_be_visible()
            detail_path = f"/app/materials/{samples['text']['id']}"
            page.goto(origin + detail_path)
            expect(page.get_by_role("heading", name="登录你的账号")).to_be_visible()
            page.get_by_role("button", name=f"以{display}身份登录").click()
            expect(page.get_by_text(f"学生 · 班级ID {class_id}")).to_be_visible()
            assert page.url == origin + detail_path
            if class_id == 1:
                expect(page.get_by_role("button", name="下载原文件")).to_be_visible()
                check_width(page, 360, 800, "student-reading", True)
            else:
                expect(page.get_by_text("资料不存在或当前不可查看。")).to_be_visible()
            page.goto(origin + "/app/materials/documents/upload")
            expect(page.get_by_role("heading", name="无权上传资料")).to_be_visible()
            assert page.url == origin + "/app/materials/upload"
            if uploads:
                assert len(posts) == 3
                for resource in real_pages:
                    page.goto(resource)
                    if class_id == 2:
                        expect(page.get_by_text("资料不存在或当前不可查看。")).to_be_visible()
                    else:
                        expect(page.get_by_role("button", name="下载", exact=False)).to_be_visible()
            mark(f"Real student class {class_id} deep link, class isolation, upload denial")
        page.get_by_role("link", name="账号与班级", exact=True).click()
        page.get_by_role("button", name="退出登录").click()
        expect(page.get_by_role("heading", name="登录你的账号")).to_be_visible()
        mark("Logout returns to manual form without automatic sign-in")
    finally:
        context.close()
        (evidence / "browser.json").write_text(json.dumps(results, ensure_ascii=False, indent=2), encoding="utf8")
