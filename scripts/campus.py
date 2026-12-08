"""Independent Docker installation. Python 3.11+, Docker Compose v2 and Buildx."""
from __future__ import annotations
import argparse
from contextlib import contextmanager
import hashlib
import importlib.util
import ipaddress
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import socket
import sys
from tempfile import TemporaryDirectory

from portable_support import ROOT, run, builder, build, capacity, toolchain, ensure_image

OWNER = 'campus.portable.owner'
CLASSROOM_NGINX = ROOT/'deploy/identity/learning-nginx.conf.template'
NGINX_TEMPLATE_TARGET = '/etc/nginx/templates/nginx.conf.template'
SERVICES = ['mysql', 'backend', 'frontend', 'document-parser', 'document-ocr', 'model-gateway', 'mcp', 'units']


def write(path, value):
    path = Path(path); path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(value if isinstance(value, bytes) else value.encode('utf-8'))


def json_write(path, value):
    write(path, json.dumps(value, ensure_ascii=False, indent=2)+'\n')


def digest(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


def state_path(name):
    if not re.fullmatch('[a-z][a-z0-9-]{0,31}', name):
        raise ValueError('Installation name: 1-32 lowercase letters, digits or hyphens')
    path = ROOT/'output/portable'/name
    for item in [path, path.parent, path.parent.parent]:
        if item.is_symlink() or item.resolve() != item.absolute():
            raise ValueError('Installation directory must not be a link')
    return path


@contextmanager
def lock(directory):
    fresh = not directory.exists()
    directory.mkdir(parents=True, exist_ok=True, mode=0o700)
    if fresh and os.name == 'nt':
        # Restrict this newly created private directory only. Do not change any
        # existing workspace ACL, Docker setting or other installation.
        identity = run(['whoami', '/user', '/fo', 'csv', '/nh']).stdout.decode(errors='replace')
        sid = re.search(r'S-1-5-[0-9-]+', identity)
        if not sid: raise RuntimeError('Cannot identify the current Windows user')
        run(['icacls', directory, '/inheritance:r', '/grant:r', '*'+sid[0]+':(OI)(CI)F', '*S-1-5-18:(OI)(CI)F'])
    path = directory/'operation.lock'
    try:
        with path.open('x', encoding='utf-8') as f:
            f.write(str(os.getpid()))
    except FileExistsError:
        raise RuntimeError('Another operation or interrupted run holds '+str(path)+'. Check that process before removing this lock.')
    try: yield
    finally: path.unlink()


def free_port(port):
    if port and not 1024 <= port <= 65535:
        raise ValueError('Port must be between 1024 and 65535')
    with socket.socket() as sock:
        sock.bind(('127.0.0.1', port or 0))
        return sock.getsockname()[1]


def choose_subnets(existing):
    occupied = [ipaddress.ip_network(s) for s in existing if s]
    for index in range(64*256):
        candidate = ipaddress.ip_network('10.%d.%d.0/24' % (128+index//256, index%256))
        if not any(candidate.overlaps(net) for net in occupied if net.version == 4):
            return [str(n) for n in list(candidate.subnets(new_prefix=28))[:8]]
    raise RuntimeError('No unused private subnet available')


def new_site(name, port):
    ids = run(['docker', 'network', 'ls', '-q']).stdout.decode().split()
    networks = json.loads(run(['docker', 'network', 'inspect', *ids]).stdout) if ids else []
    subnets = [x.get('Subnet') for net in networks for x in (net.get('IPAM', {}).get('Config') or [])]
    owner = secrets.token_hex(8)
    return dict(schema=1, name=name, owner=owner, project='campus-portable-'+owner,
                origin='https://localhost:'+str(free_port(port)), subnets=choose_subnets(subnets), images={}, installed=False,ready=False)


def bind(source, target):
    return dict(type='bind', source=str(Path(source).resolve()), target=target, read_only=True,
                bind=dict(create_host_path=False))


def check_ownership(site):
    if not re.fullmatch('[a-f0-9]{16}', site.get('owner', '')) or site.get('project') != 'campus-portable-'+site['owner']:
        raise RuntimeError('Invalid installation ownership')
    project = site['project']
    for kind in ['container', 'network', 'volume']:
        args = ['docker', kind, 'ls', '-q', '--filter', 'label=com.docker.compose.project='+project]
        if kind == 'container': args.insert(3, '-a')
        for resource in run(args).stdout.decode().split():
            template = '{{index .Config.Labels "'+OWNER+'"}}' if kind == 'container' else '{{index .Labels "'+OWNER+'"}}'
            actual = run(['docker', kind, 'inspect', '--format', template, resource]).stdout.decode().strip()
            if actual != site['owner']:
                raise RuntimeError('Resource belongs to another owner: '+kind)


def installation_compose(directory, site):
    compose_hash = site.get('compose_sha256', '')
    if not re.fullmatch('[a-f0-9]{64}', compose_hash):
        raise RuntimeError('Compose differs from installation manifest; refusing resource changes')
    path = directory/(f'compose-{compose_hash}.json' if site.get('versioned_compose') else 'compose.json')
    if digest(path) != site.get('compose_sha256'):
        raise RuntimeError('Compose differs from installation manifest; refusing resource changes')
    return path


def compose(directory, site, args, *, input=None, timeout=180, label='compose'):
    check_ownership(site)
    path = installation_compose(directory, site)
    return run(['docker', 'compose', '-p', site['project'], '-f', path, *args], input=input,
               timeout=timeout, log=directory/(label+'.log'))


def prepare_credentials(directory, site):
    credentials = directory/'credentials'
    if not (credentials/'ready.json').exists():
        # Build all credentials in a fresh temporary directory. A partial previous run
        # is retained for diagnosis, never mistaken for a usable installation.
        temporary = directory/('credentials-'+secrets.token_hex(4))
        temporary.mkdir(mode=0o700)
        go = toolchain()['goImage']; ensure_image(go)
        helper = site['project']+'-credentials'
        try:
            run(['docker', 'run', '--rm', '--name', helper, '--platform', 'linux/amd64', '--network', 'none',
             '--memory=1024m', '--memory-swap=1024m', '--cpus=2', '--pids-limit=256',
             '--label', OWNER+'='+site['owner'], '-e', 'GOTOOLCHAIN=local', '-e', 'GOMAXPROCS=2',
             '--user', str(os.getuid() if hasattr(os,'getuid') else 0)+':'+str(os.getgid() if hasattr(os,'getgid') else 0),
             '-e', 'GOCACHE=/tmp/go-cache',
             '--mount', 'type=bind,source='+str(ROOT/'scripts/portable-certificates.go')+',target=/certificates.go,readonly',
             '--mount', 'type=bind,source='+str(temporary)+',target=/state', go,
             'go', 'run', '-p=1', '/certificates.go', '/state'], timeout=240, log=directory/'credentials.log')
        finally:
            actual = run(['docker','inspect','--format','{{index .Config.Labels "'+OWNER+'"}}',helper],ok=False)
            if actual.returncode == 0 and actual.stdout.decode().strip() == site['owner']:
                run(['docker','rm','-f',helper])
        (temporary/'ready.json').write_text('{}\n')
        temporary.rename(credentials)
    env = dict(line.split('=', 1) for line in (credentials/'private.env').read_text().splitlines())
    mysql = directory/'mysql'; mysql.mkdir(exist_ok=True)
    for name in ['ca.pem', 'server.pem', 'server.key', 'root-password', 'initialize.sql']:
        shutil.copyfile(credentials/name, mysql/name)
    # Root client secret is scoped to this new database only, never passed on argv.
    write(mysql/'client.cnf', '[client]\nuser=root\npassword='+ (mysql/'root-password').read_text()+'\n')
    if not (directory/'accounts.json').exists():
        accounts = {role: dict(username=role, password=secrets.token_urlsafe(24), role=role,
                               class_keys=['demo']) for role in ['teacher', 'student']}
        if site.get('demo_accounts'):
            for role in ['student','teacher']:
                accounts[role+'-b']=dict(username=role+'-b',password=secrets.token_urlsafe(24),role=role,class_keys=['demo-b'])
        json_write(directory/'accounts.json', accounts)
        write(directory/'accounts.txt', '\n'.join(role+': '+x['username']+' / '+x['password'] for role,x in accounts.items())+'\n')
    if not (directory/'tokens.json').exists():
        json_write(directory/'tokens.json', dict(gateway=secrets.token_hex(32), mcp=secrets.token_hex(32)))
        write(directory/'credential.key', secrets.token_bytes(32))
    tokens = json.loads((directory/'tokens.json').read_bytes())
    def env_file(name, values): write(directory/name, ''.join(k+'='+v+'\n' for k,v in values.items()))
    proxy_ip = str(ipaddress.ip_network(site['subnets'][1])[3])
    mcp_ip = str(ipaddress.ip_network(site['subnets'][5])[3])
    env_file('admin.env', {k:env[k] for k in ['MYSQL_DSN', 'MYSQL_MIGRATION_DSN', 'MYSQL_CA_FILE']})
    env_file('backend.env', dict(MYSQL_DSN=env['MYSQL_DSN'], MYSQL_CA_FILE=env['MYSQL_CA_FILE'], HTTP_PORT='8080',
        AUTH_TRUSTED_ORIGIN=site['origin'], AUTH_TRUSTED_PROXY_CIDRS=proxy_ip+'/32',
        DOCUMENT_PARSER_URL='http://document-parser:8091', DOCUMENT_PARSER_TOKEN=env['DOCUMENT_PARSER_TOKEN'],
        DOCUMENT_OCR_URL='http://document-ocr:8092', DOCUMENT_OCR_TOKEN=env['DOCUMENT_OCR_TOKEN'],
        MODEL_GATEWAY_URL='http://model-gateway:8093', MODEL_GATEWAY_TOKEN=tokens['gateway'],
        MCP_TOKEN=tokens['mcp'], MCP_SERVICE_IP=mcp_ip, MCP_ENABLED_CLASS_ID='1',
        MCP_CREDENTIAL_KEY_FILE='/run/private/credential.key', VISUAL_GRADING_ENABLED='true', LOGIN_SESSION_MANAGEMENT='1'))
    if site.get('demo_accounts'):
        accounts=json.loads((directory/'accounts.json').read_bytes())
        rows=[dict(alias=alias,username=accounts[alias]['username'],password=accounts[alias]['password'],role=accounts[alias]['role'],class_id='2' if alias.endswith('-b') else '1') for alias in ['student','student-b','teacher','teacher-b']]
        json_write(directory/'demo-accounts.json',rows)
        (directory/'demo-accounts.json').chmod(0o644)
        with (directory/'backend.env').open('a',encoding='utf-8') as f:f.write('LOCAL_DEMO_ACCOUNTS_FILE=/run/private/demo-accounts.json\n')
    env_file('gateway.env', dict(MODEL_GATEWAY_TOKEN=tokens['gateway']))
    env_file('parser.env', dict(DOCUMENT_PARSER_TOKEN=env['DOCUMENT_PARSER_TOKEN']))
    env_file('ocr.env', dict(DOCUMENT_OCR_TOKEN=env['DOCUMENT_OCR_TOKEN']))
    env_file('mcp.env', dict(MCP_TOKEN=tokens['mcp']))
    # The enclosing directory is private; these exact bind files must be readable
    # by the non-root runtime UID on Linux. Never mount the complete directory.
    (directory/'credential.key').chmod(0o644)
    return proxy_ip, mcp_ip


def prepare_backend_context(contexts):
    backend = contexts/'backend'; backend.mkdir(parents=True, exist_ok=True)
    for name in ['cmd', 'internal', 'vendor']:
        shutil.copytree(ROOT/'backend'/name, backend/name, dirs_exist_ok=True)
    for name in ['go.mod', 'go.sum']:
        shutil.copyfile(ROOT/'backend'/name, backend/name)
    base = (ROOT/'backend/Dockerfile').read_text()
    # Each target shares the same bounded Go compilation cache in our own builder.
    for target, command in [('backend','server'), ('admin','identity-admin'), ('mcp','mcp')]:
        text = base.replace('./cmd/server', './cmd/'+command).replace('/server', '/'+command)
        if target != 'backend':
            text = '\n'.join(line for line in text.splitlines() if not line.startswith('HEALTHCHECK'))+'\n'
        write(backend/(target+'.Dockerfile'), text.replace('CGO_ENABLED=0 go build', 'GOMAXPROCS=2 CGO_ENABLED=0 go build -p=1'))
    return backend


def prepare_contexts(directory):
    contexts = directory/'build'
    prepare_backend_context(contexts)
    gateway = contexts/'gateway'; gateway.mkdir(exist_ok=True)
    names = ['budget.py','embeddings.py','google_embeddings.py','transport_pool.py','runtime_wallet.py',
             'gateway_core.py','gateway_http.py','gateway_main.py','generation.py','vision.py','personal_models.py','personal_main.py']
    for name in names: shutil.copyfile(ROOT/'model-service'/name, gateway/name)
    shutil.copyfile(ROOT/'docs/contracts/semantic-v1/profile-v1.json', gateway/'profile-v1.json')
    dockerfile = (ROOT/'model-service/Dockerfile').read_text()
    dockerfile = dockerfile.replace('gateway_main.py profile-v1.json /app/',
        'gateway_main.py generation.py vision.py personal_models.py personal_main.py profile-v1.json /app/')
    write(gateway/'Dockerfile', dockerfile.replace('/app/gateway_main.py','/app/personal_main.py'))
    ocr = contexts/'ocr'
    if not ocr.exists():
        spec = importlib.util.spec_from_file_location('restore', ROOT/'scripts/ocr-sdk-build/restore_runtime_bundle.py')
        module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module)
        contract = json.loads((ROOT/'docs/contracts/ocr-v2/runtime-bundle.json').read_bytes())
        module.restore(ROOT/'document-parser/runtime/source-runtime-context.zip', ocr, ROOT, contract)
    security = json.loads((ROOT/'docs/contracts/ocr-v2/system-security-20261202.json').read_bytes())
    text = (ROOT/'scripts/ocr-sdk-build/SourceRuntime.Dockerfile').read_text()
    anchor = 'RUN --network=none python -B /tools/runtime_inside.py install\n'
    text = text.replace(anchor, anchor+'RUN apk add --no-cache '+security['packages']+'\n')
    if hashlib.sha256(text.encode()).hexdigest() != security['source_sha256']:
        raise RuntimeError('OCR security build contract changed')
    additions = ['assignment_ocr_server.py','assignment_ocr_service.py','assignment_line_process.py',
                 'assignment_document_process.py','visual_pages_process.py']
    (ocr/'assignment').mkdir(exist_ok=True)
    for name in additions: shutil.copyfile(ROOT/'document-parser'/name, ocr/'assignment'/name)
    fonts = json.loads((ROOT/'document-parser/visual-fonts.lock.json').read_bytes())
    for item in fonts['files']:
        target = ocr/'visual-fonts'/item['name']
        if not target.exists() or digest(target) != item['sha256']:
            print('Downloading verified public font: '+item['name'],flush=True)
            run([sys.executable,ROOT/'scripts/portable_download.py',item['source'],target,
                 str(item['bytes']),item['sha256']],timeout=180,log=directory/'font-download.log')
    shutil.copyfile(ROOT/'document-parser/visual-fonts.lock.json', ocr/'assignment/visual-fonts.lock.json')
    text += '\nCOPY assignment/ /app/\nCOPY visual-fonts/ /usr/share/fonts/truetype/\nENTRYPOINT ["python","-I","-B","/app/assignment_ocr_service.py"]\n'
    write(ocr/'Dockerfile', text)
    ignored=(ocr/'.dockerignore').read_text()
    if '!assignment/**' not in ignored: write(ocr/'.dockerignore',ignored+'\n!assignment/**\n!visual-fonts/**\n')
    units = contexts/'units'; units.mkdir(exist_ok=True)
    shutil.copyfile(ROOT/'scripts/classroom_units_mcp.py', units/'units.py')
    # Reuse the gateway base security updates, but only copy the public tool server.
    text = (ROOT/'model-service/Dockerfile').read_text().split('COPY budget.py')[0]
    write(units/'Dockerfile', text+'COPY units.py /app/units.py\nUSER 65532:65532\nENTRYPOINT ["python","-I","-B","/app/units.py"]\n')
    return contexts


def build_images(directory, site):
    expected=set(SERVICES+['admin'])
    if expected==set(site['images']) and all(
            run(['docker','image','inspect','--format','{{.Id}}',site['project']+':'+name],ok=False).stdout.decode().strip()==site['images'][name]
            for name in expected):
        return
    contexts = prepare_contexts(directory)
    jobs = [('mysql', ROOT/'deploy/identity/mysql', None, []),
            *[(x, contexts/'backend', contexts/'backend'/(x+'.Dockerfile'), []) for x in ['backend','admin','mcp']],
            ('frontend', ROOT/'frontend', None, ['--build-arg','CAMPUS_LEARNING_UI=1']),
            ('document-parser', ROOT/'document-parser', None, []),
            ('document-ocr', contexts/'ocr', None, []),
            ('model-gateway', contexts/'gateway', None, []), ('units',contexts/'units',None,[])]
    with builder(directory/'build', site['owner'],keep_failed_cache=True) as name:
        for service, context, dockerfile, extra in jobs:
            tag = site['project']+':'+service
            if service in site['images']:
                found = run(['docker','image','inspect','--format','{{.Id}}',tag],ok=False)
                if found.returncode == 0 and found.stdout.decode().strip() == site['images'][service]:
                    continue
            print('Building '+service+' (one build at a time)...', flush=True)
            build(name, context, tag, directory/('build-'+service+'.log'), dockerfile=dockerfile, extra=extra)
            site['images'][service] = run(['docker','image','inspect','--format','{{.Id}}',tag]).stdout.decode().strip()
            json_write(directory/'site.json',site)


def compose_config(directory, site, proxy_ip, mcp_ip):
    labels = {OWNER:site['owner']}
    networks = dict(zip(['data','proxy','parser','ocr','model','tools','egress','ingress'], site['subnets']))
    def service(name, mib, nets, **kw):
        return dict(image=site['images'][name], platform='linux/amd64', labels=labels,
                    mem_limit=str(mib)+'m', memswap_limit=str(mib)+'m', cpus=1, pids_limit=128,
                    networks={n:{} for n in nets}, security_opt=['no-new-privileges:true'],
                    stop_grace_period='15s', **kw)
    def health(command): return dict(test=['CMD',*command], interval='3s', timeout='3s', retries=30, start_period='10s')
    ca = bind(directory/'credentials/ca.pem','/fixtures/ca.pem')
    services = {}
    services['mysql'] = service('mysql',768,['data'], entrypoint=['/bin/sh','/wiring/mysql-entrypoint.sh'],
        command=['mysqld','--require-secure-transport=ON','--ssl-ca=/run/mysql-tls/ca.pem',
                 '--ssl-cert=/run/mysql-tls/server.pem','--ssl-key=/run/mysql-tls/server.key',
                 '--innodb-buffer-pool-size=134217728','--max-connections=80','--performance-schema=OFF'],
        environment={'MYSQL_ROOT_PASSWORD_FILE':'/input/root-password'},
        volumes=[bind(directory/'mysql','/input'),bind(ROOT/'deploy/identity/mysql-entrypoint.sh','/wiring/mysql-entrypoint.sh'),'mysql-data:/var/lib/mysql'],
        tmpfs=['/run/mysql-tls','/docker-entrypoint-initdb.d'],
        healthcheck=health(['mysqladmin','ping','--protocol=tcp','--host=127.0.0.1','--silent']))
    services['admin'] = service('admin',256,['data'], profiles=['tools'], read_only=True,
                               env_file=[str(directory/'admin.env')],volumes=[ca], cap_drop=['ALL'])
    services['backend'] = service('backend',256,['data','proxy','parser','ocr','model','tools','egress'],
        command=['--audited-classroom'], env_file=[str(directory/'backend.env')], read_only=True, cap_drop=['ALL'],
        volumes=[ca, bind(directory/'credential.key','/run/private/credential.key')],
        healthcheck=health(['/server','--healthcheck']), depends_on={'mysql':{'condition':'service_healthy'}})
    services['backend']['networks']['egress']['gw_priority']=1
    services['frontend'] = service('frontend',128,['proxy','ingress'], entrypoint=['/docker-entrypoint.sh'],
        command=['nginx','-g','daemon off;'], environment={'HTTP_PORT':'8080','IDENTITY_HTTPS_HOST':site['origin'][8:],
            'NGINX_ENVSUBST_OUTPUT_DIR':'/etc/nginx','NGINX_ENVSUBST_FILTER':'^(IDENTITY_HTTPS_HOST|HTTP_PORT)$$',
            'NGINX_ENTRYPOINT_WORKER_PROCESSES_AUTOTUNE':'1'},
        ports=['127.0.0.1:'+site['origin'].rsplit(':',1)[1]+':443'],
        volumes=[bind(CLASSROOM_NGINX, NGINX_TEMPLATE_TARGET),
                 bind(ROOT/'deploy/identity/production-proxy.conf.template','/etc/nginx/templates/identity-proxy.conf.template'),
                 bind(directory/'credentials/https.pem','/run/https/cert.pem'),bind(directory/'credentials/https.key','/run/https/key.pem')],
        depends_on={'backend':{'condition':'service_healthy'}},healthcheck=health(['nginx','-t']))
    services['frontend']['networks']['proxy']['ipv4_address']=proxy_ip
    for name, network, env, memory_mib, entry, probe in [
        ('document-parser','parser','parser.env',256,'server.py','health.py'),
        ('document-ocr','ocr','ocr.env',512,'assignment_ocr_service.py','ocr_health.py'),
        ('model-gateway','model','gateway.env',256,'personal_main.py','personal_main.py')]:
        services[name] = service(name,memory_mib,[network],read_only=True,cap_drop=['ALL'],
            env_file=[str(directory/env)], tmpfs=['/tmp:rw,noexec,nosuid,size=64m'],
            entrypoint=['python','-I','-B','/app/'+entry],
            healthcheck=health(['python','-I','-B','/app/'+probe]+(['--probe'] if name=='model-gateway' else [])))
    if site.get('demo_accounts'): services['backend']['volumes'].append(bind(directory/'demo-accounts.json','/run/private/demo-accounts.json'))
    services['model-gateway']['networks']['egress']={'gw_priority':1}
    services['mcp'] = service('mcp',64,['tools'],command=['--container'],env_file=[str(directory/'mcp.env')],
                              read_only=True,cap_drop=['ALL'],healthcheck=health(['/mcp','--healthcheck']))
    services['mcp']['networks']['tools']['ipv4_address']=mcp_ip
    services['units'] = service('units',64,['tools'],read_only=True,cap_drop=['ALL'],
        healthcheck=health(['python','-c','import socket; socket.create_connection(("127.0.0.1",8090),2).close()']))
    services['units']['networks']['tools']['aliases']=['mcp-addon-units']
    return dict(name=site['project'], services=services,
        networks={name:dict(internal=name not in ['egress','ingress'],labels=labels,ipam={'config':[{'subnet':subnet}]}) for name,subnet in networks.items()},
        volumes={'mysql-data':{'labels':labels}})


def initialize(directory,site):
    compose(directory,site,['up','-d','--no-build','--pull','never','--wait','--wait-timeout','120','mysql'],label='mysql-start')
    for action in ['migrate','assistant-install','assignment-grading-install','grade-review-install',
                   'visual-grading-install','assignment-transcriptions-install','session-policies-install']:
        compose(directory,site,['run','--rm','--no-deps','-T','admin',action],label=action)
    # Windows bind mounts may appear world-writable. MySQL correctly refuses
    # those client files; copy into this container's private tmpfs first.
    client=['exec','-T','mysql','sh','-c',
            'set -eu; f=$(mktemp /run/mysql-tls/portable-client.XXXXXX); '
            'trap \'rm -f "$f"\' EXIT; install -m 600 /input/client.cnf "$f"; '
            'mysql --defaults-extra-file="$f" "$@"','sh']
    compose(directory,site,[*client,'campus_local'],
            input=(ROOT/'deploy/identity/public-audit-v1.sql').read_bytes(),label='public-audit-install')
    # Seed only an empty database. A successful initialize interrupted before the
    # marker is safely detected; existing accounts must match the stored seed.
    count = compose(directory,site,[*client,'-N','-B',
                    'campus_local','-e','SELECT COUNT(*) FROM users'],label='seed-check').stdout.strip()
    accounts=json.loads((directory/'accounts.json').read_bytes())
    if count == b'0':
        classes=[dict(key='demo',name='一班' if site.get('demo_accounts') else '示例班级')]
        if site.get('demo_accounts'):classes.append(dict(key='demo-b',name='二班'))
        seed = dict(classes=classes,users=list(accounts.values()))
        compose(directory,site,['run','--rm','--no-deps','-T','admin','initialize'],
                input=json.dumps(seed,ensure_ascii=False).encode(),label='initialize')
    elif count != str(len(accounts)).encode():
        raise RuntimeError('Unexpected nonempty database during first initialization; refusing to overwrite')
    site['installed']=True
    json_write(directory/'site.json',site)


def upgrade_assistant_materials(directory, site):
    if not site.get('ready') or not site.get('installed'):
        raise RuntimeError('Finish the original installation before upgrading')

    document = json.loads(installation_compose(directory, site).read_bytes())
    for mount in document['services']['frontend']['volumes']:
        if mount['target'] == NGINX_TEMPLATE_TARGET:
            mount['source'] = str(CLASSROOM_NGINX)
    capacity(docker_min=4096, host_min=1536)
    work = directory/'assistant-materials-build'
    work.mkdir(exist_ok=True)
    images = dict(site['images'])
    with TemporaryDirectory(dir=work) as attempt, builder(work, site['owner'], keep_failed_cache=True) as name:
        backend = prepare_backend_context(Path(attempt))
        targets = [('admin', backend, backend/'admin.Dockerfile', []),
                   ('backend', backend, backend/'backend.Dockerfile', []),
                   ('frontend', ROOT/'frontend', None, ['--build-arg', 'CAMPUS_LEARNING_UI=1'])]
        for service, context, dockerfile, extra in targets:
            tag = site['project']+':assistant-materials-'+service
            build(name, context, tag, directory/('upgrade-build-'+service+'.log'), dockerfile=dockerfile, extra=extra)
            image = run(['docker', 'image', 'inspect', '--format', '{{.Id}}', tag]).stdout.decode().strip()
            if not re.fullmatch('sha256:[a-f0-9]{64}', image):
                raise RuntimeError('Build did not return an immutable image ID for '+service)
            images[service] = image
            document['services'][service]['image'] = image

    raw = (json.dumps(document, ensure_ascii=False, indent=2)+'\n').encode('utf-8')
    manifest_hash = hashlib.sha256(raw).hexdigest()
    write(directory/f'compose-{manifest_hash}.json', raw)
    candidate = dict(site, images=images, compose_sha256=manifest_hash, versioned_compose=True)
    up = ['up', '-d', '--no-build', '--pull', 'never', '--wait', '--wait-timeout', '120']
    compose(directory, site, [*up, 'mysql'], label='upgrade-mysql')
    compose(directory, candidate, ['run', '--rm', '--no-deps', '-T', 'admin', 'assistant-install'], label='upgrade-assistant-install')
    try:
        compose(directory, candidate, up, label='upgrade-start')
        pending = directory/'site-upgrade.json'
        json_write(pending, candidate)
        pending.replace(directory/'site.json')
    except (Exception, KeyboardInterrupt):
        compose(directory, site, up, label='upgrade-rollback-start')
        raise


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action',choices=['up','status','stop','check','upgrade-assistant-materials'])
    parser.add_argument('--name',default='demo')
    parser.add_argument('--port',type=int)
    parser.add_argument('--demo-accounts',action='store_true',help='Enable four local demo sign-ins for a NEW installation')
    args=parser.parse_args()
    if sys.version_info < (3,11): raise RuntimeError('Python 3.11+ required')
    if args.action=='check':
        if args.port or args.demo_accounts: raise ValueError('--port and --demo-accounts only apply to an installation')
        import verify_risk
        return verify_risk.main([])
    if args.action=='upgrade-assistant-materials' and (args.port or args.demo_accounts):
        raise ValueError('Use the existing site name without port or demo-account options')
    directory=state_path(args.name)
    run(['docker','compose','version']);run(['docker','buildx','version'])
    with lock(directory):
        path=directory/'site.json'
        if not path.exists():
            if args.action!='up': raise RuntimeError('Installation does not exist')
            capacity(docker_min=4096,host_min=1536)
            site=new_site(args.name,args.port);site['demo_accounts']=args.demo_accounts;json_write(path,site)
        else:
            site=json.loads(path.read_bytes());check_ownership(site)
            if args.demo_accounts and not site.get('demo_accounts'):raise ValueError('Use a new --name to enable demo accounts; existing installations are preserved')
            if args.port and str(args.port)!=site['origin'].rsplit(':',1)[1]:
                raise ValueError('Existing installation keeps its port; use another --name for a separate installation')
        if args.action=='upgrade-assistant-materials':
            upgrade_assistant_materials(directory, site)
            print('Upgraded: '+site['origin']+'/app')
        elif args.action=='up':
            if not site.get('ready',False):
                capacity(docker_min=4096,host_min=1536)
                proxy,mcp=prepare_credentials(directory,site)
                build_images(directory,site)
                json_write(directory/'compose.json',compose_config(directory,site,proxy,mcp))
                site['compose_sha256']=digest(directory/'compose.json');json_write(path,site)
                if not site['installed']: initialize(directory,site)
            # An already running installation needs no second capacity reservation.
            active=run(['docker','ps','-q','--filter','label='+OWNER+'='+site['owner']]).stdout.split()
            if len(active)<len(SERVICES): capacity(docker_min=3072,host_min=1536)
            compose(directory,site,['up','-d','--no-build','--pull','never','--wait','--wait-timeout','120'],label='start')
            site['ready']=True;json_write(path,site)
            print('Ready: '+site['origin']+'/app\nAccounts: '+str(directory/'accounts.txt')+'\nRefresh the page with Ctrl + F5.')
        elif args.action=='stop':
            compose(directory,site,['stop'],label='stop')
            print('Stopped this installation; database and credentials preserved.')
        else:
            result=compose(directory,site,['ps'],label='status')
            print(result.stdout.decode('utf-8',errors='replace'))
            print(site['origin']+'/app')
    return 0


if __name__=='__main__':
    try: raise SystemExit(main())
    except (Exception,KeyboardInterrupt) as error:
        print('Stopped: '+(str(error) or type(error).__name__),file=sys.stderr)
        raise SystemExit(1)
