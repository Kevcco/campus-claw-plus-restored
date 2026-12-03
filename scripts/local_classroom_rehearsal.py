"""Hold an isolated classroom with disposable accounts for an in-person rehearsal."""
import json
from pathlib import Path
import re
import secrets
import subprocess
import sys
from tempfile import TemporaryDirectory


ROOT = Path(__file__).resolve().parents[1]
ROLES = ('teacher', 'student', 'visitor')
FIREFOX_PREFS = {
    'network.dns.forceResolve': '127.0.0.1',
    'network.proxy.type': 0,
    'security.enterprise_roots.enabled': False,
    'browser.shell.checkDefaultBrowser': False,
    'browser.startup.homepage_override.mstone': 'ignore',
}


def firefox_executable(playwright):
    binary = Path(playwright.firefox.executable_path)
    if not binary.exists():
        binary = max(binary.parents[2].glob('firefox-*/firefox/firefox.exe'),
                     key=lambda path: int(path.parents[1].name.split('-')[1]))
    return binary


def hold_classroom_rehearsal(runtime, work, protocol, material_path, *, personal=False):
    from playwright.sync_api import expect, sync_playwright

    assert not runtime.config['real_provider']
    classes = {item['key']: item for item in runtime.seed['classes']}
    users = [{'username': 'rehearsal-' + role, 'password': secrets.token_urlsafe(24),
              'role': 'teacher' if role == 'teacher' else 'student',
              'class_keys': ['semantic-b' if role == 'visitor' else 'semantic-a']} for role in ROLES]
    runtime.private.extend(user['password'] for user in users)
    seed = {'classes': [classes[key] for key in ('semantic-a', 'semantic-b')], 'users': users}
    runtime.compose('initialize disposable rehearsal participants', ['run', '--rm', '--no-deps', '-T', 'admin', 'initialize'],
                    input=json.dumps(seed).encode(), sensitive=True)
    teacher, student, visitor = [protocol.actor().login(user) for user in users]
    assert [actor.principal['role'] for actor in (teacher, student, visitor)] == ['teacher', 'student', 'student']
    assert teacher.principal['class_id'] == student.principal['class_id'] != visitor.principal['class_id']
    for actor, want in ((teacher, 200), (student, 200), (visitor, 404)):
        actor.call('GET', material_path, want=want, record_body=False)

    ready = work / 'rehearsal-ready.json'
    origin = protocol.origin
    material = material_path.replace('/api/v1/', '/app/', 1)
    with TemporaryDirectory(prefix='classroom-rehearsal-', dir=runtime.directory) as directory, sync_playwright() as pw:
        folder = Path(directory)
        binary = firefox_executable(pw)
        profiles = folder / 'output/local-system'
        prefs = ''.join(f'user_pref({json.dumps(name)}, {json.dumps(value)});\n' for name, value in FIREFOX_PREFS.items())
        for role in ROLES:
            profile = profiles / role
            result = subprocess.run([sys.executable, str(ROOT / 'scripts/local-system-trust.py'),
                                     str(binary.parent), str(profile), str(runtime.directory / 'ca.pem')],
                                    cwd=folder, capture_output=True, timeout=30)
            assert result.returncode == 0, 'Disposable rehearsal CA import failed'
            (profile / 'user.js').write_text(prefs, encoding='utf-8')
        with pw.firefox.launch_persistent_context(str(profiles / 'student'), executable_path=str(binary),
                headless=True, ignore_https_errors=False, timeout=30000, firefox_user_prefs=FIREFOX_PREFS) as browser:
            page = browser.pages[0]
            assert page.goto(origin + '/login').status == 200
            expect(page.get_by_role('button', name='登录', exact=True)).to_be_visible()
        accounts = folder / 'accounts.json'
        accounts.write_text(json.dumps(dict(zip(ROLES, users)), ensure_ascii=False, indent=2), encoding='utf-8')
        addon = runtime.id + '-units'
        if personal:
            gateway_image = runtime.run('identify private service runtime', ['inspect','--format','{{.Image}}',runtime.id+'-model-gateway-1']).decode().strip()
            assert re.fullmatch('sha256:[a-f0-9]{64}',gateway_image)
            runtime.run('start independent length conversion MCP service', ['run','-d','--rm','--name',addon,
                '--label','campus.personal.workspace='+runtime.id,'--network',runtime.id+'_classroom_tools',
                '--network-alias','mcp-addon-units','--read-only','--cap-drop','ALL','--security-opt','no-new-privileges',
                '--memory','64m','--pids-limit','32','--mount','type=bind,source='+str(ROOT/'scripts/classroom_units_mcp.py')+',target=/run/units.py,readonly',
                '--entrypoint','python',gateway_image,'-I','-B','/run/units.py'])
        ready.write_text(json.dumps({'origin': origin, 'material': origin + material, 'private_directory': str(folder)}),
                         encoding='utf-8')
        print('课堂体验就绪。运行编号 ' + work.name, flush=True)
        print('账号文件（仅本轮本机） ' + str(accounts), flush=True)
        print('在另一个终端运行 python scripts/local_classroom_rehearsal.py open ' + work.name + ' teacher', flush=True)
        try:
            input('关闭体验浏览器后，在此按 Enter 清理临时课堂。\n')
        except EOFError:
            pass
        finally:
            ready.unlink()
            if personal:
                runtime.run('stop owned length conversion MCP service',['stop','--time','2',addon])
    return {'roles': list(ROLES), 'browser_https_ok': True, 'cross_class_material_status': 404,
            **({'generation_mode': 'personal-tutor'} if personal else {'real_provider_calls': 0})}


def open_rehearsal(run_id, role, *, desk=False):
    from playwright.sync_api import sync_playwright

    assert re.fullmatch('[a-f0-9]{12}', run_id) and role in ROLES
    ready = ROOT / 'output/local-delivery-drill' / run_id / 'rehearsal-ready.json'
    if not ready.is_file():
        raise SystemExit('该临时课堂尚未就绪，或已经结束。')
    details = json.loads(ready.read_bytes())
    folder = Path(details['private_directory']).resolve()
    assert folder.parent.parent == ROOT / 'output/identity-wiring'
    assert re.fullmatch('campus-wiring-[a-f0-9]{12}', folder.parent.name)
    assert folder.name.startswith('classroom-rehearsal-')
    origin = details['origin']
    assert re.fullmatch(r'https://campus\.test:[1-9][0-9]{3,4}', origin)
    profile = (folder / 'output/local-system' / role).resolve(strict=True)
    assert profile.is_relative_to(folder) and (profile / 'cert9.db').is_file()
    personal = json.loads((ready.parent / 'config.json').read_bytes()).get('personal_workspace') is True
    with sync_playwright() as pw:
        binary = firefox_executable(pw)
        if personal:
            # Credentials stay in the dedicated local profile and browser transport.
            user = json.loads((folder / 'accounts.json').read_bytes())[role]
            with pw.firefox.launch_persistent_context(str(profile), executable_path=str(binary),
                    headless=False, ignore_https_errors=False, firefox_user_prefs=FIREFOX_PREFS) as browser:
                page = browser.pages[0]
                page.goto(origin + ('/app' if desk else '/app/assistant'))
                from playwright.sync_api import expect
                login = page.get_by_role('button', name='登录', exact=True)
                assistant = page.get_by_role('heading', name='班级工作台' if desk else '学习助手', exact=True)
                expect(login.or_(assistant)).to_be_visible(timeout=15000)
                if login.is_visible():
                    page.get_by_label('用户名').fill(user['username'])
                    page.locator('#password').fill(user['password'])
                    login.click()
                expect(assistant).to_be_visible(timeout=15000)
                if desk:
                    expect(page.locator('.desk-stats strong')).to_have_count(4, timeout=15000)
                    print('班级工作台已打开，四项实时统计已显示。', flush=True)
                browser.wait_for_event('close', timeout=0)
        else:
            subprocess.run([str(binary), '-no-remote', '-profile', str(profile), origin + '/login'], check=True)


def current_personal_workspace():
    base = ROOT / 'output/local-delivery-drill'
    for ready in sorted(base.glob('*/rehearsal-ready.json'), key=lambda path: path.stat().st_mtime, reverse=True):
        if json.loads((ready.parent / 'config.json').read_bytes()).get('personal_workspace') is True:
            return ready.parent.name
    raise SystemExit('个人学习空间尚未启动。请运行 node scripts/run-local-delivery-drill.mjs --personal-workspace')


if __name__ == '__main__':
    if len(sys.argv) in (2,3) and sys.argv[1] in ('desk','personal'):
        open_rehearsal(current_personal_workspace(), sys.argv[2] if len(sys.argv) == 3 else 'student', desk=sys.argv[1] == 'desk')
    elif len(sys.argv) == 4 and sys.argv[1] == 'open':
        open_rehearsal(sys.argv[2], sys.argv[3])
    else:
        raise SystemExit('用法：python scripts/local_classroom_rehearsal.py personal [teacher|student] 或 open <运行编号> <角色>')
