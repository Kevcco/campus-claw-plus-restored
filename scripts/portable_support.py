"""Public Docker build and memory helpers. No existing deployment configuration."""
from contextlib import contextmanager
import ctypes
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import signal
import shutil
import subprocess
import sys
import time
from urllib.parse import urlsplit
from portable_images import build_contexts

ROOT = Path(__file__).resolve().parents[1]
MIB = 1024 * 1024
BUILDKIT = 'moby/buildkit@sha256:baf6138eb8c37644800c7c913fba051e840ebb9ba13eaf92d92ef9a1712d0b4c'


def stop_process(process):
    if process.poll() is not None: return
    if os.name == 'nt':
        subprocess.run(['taskkill','/PID',str(process.pid),'/T','/F'],capture_output=True,timeout=10)
    else:
        os.killpg(process.pid,signal.SIGTERM)
    try: process.wait(timeout=5)
    except subprocess.TimeoutExpired:
        if os.name != 'nt': os.killpg(process.pid,signal.SIGKILL)
        else: process.kill()
        process.wait(timeout=5)


def run(args, *, timeout=60, input=None, log=None, ok=True):
    process = subprocess.Popen([str(x) for x in args], cwd=ROOT, stdin=subprocess.PIPE,
                               stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                               start_new_session=os.name != 'nt')
    try:
        stdout,stderr = process.communicate(input=input,timeout=timeout)
        result = subprocess.CompletedProcess(args,process.returncode,stdout,stderr)
    except subprocess.TimeoutExpired:
        stop_process(process)
        stdout,stderr = process.communicate(timeout=5)
        if log: Path(log).write_bytes(stdout+stderr)
        raise RuntimeError('Command timed out: '+' '.join(str(x) for x in args[:2])
                           + ('. See '+str(log) if log else '')) from None
    except BaseException:
        stop_process(process)
        raise
    if log:
        Path(log).write_bytes(result.stdout + result.stderr)
    if ok and result.returncode:
        raise RuntimeError('Command failed: ' + ' '.join(str(x) for x in args[:2])
                           + ('. See ' + str(log) if log else ' (private values omitted)'))
    return result


def toolchain():
    return json.loads((ROOT/'scripts/toolchain.json').read_bytes())


def host_memory():
    if os.name == 'nt':
        class Status(ctypes.Structure):
            _fields_ = [('length', ctypes.c_ulong), ('load', ctypes.c_ulong)] + [
                (n, ctypes.c_ulonglong) for n in ['total', 'available', 'page_total', 'page_available',
                                               'virtual_total', 'virtual_available', 'extended']]
        state = Status(); state.length = ctypes.sizeof(state)
        if not ctypes.windll.kernel32.GlobalMemoryStatusEx(ctypes.byref(state)):
            raise RuntimeError('Host memory monitor unavailable')
        return state.available // MIB, state.total // MIB
    if sys.platform.startswith('linux'):
        return parse_memory(Path('/proc/meminfo').read_text())
    if sys.platform == 'darwin':
        raw = run(['vm_stat']).stdout.decode()
        page = int(re.search(r'page size of (\d+) bytes', raw)[1])
        counts = dict(re.findall(r'^(Pages [\w ]+):\s+(\d+)\.', raw, re.M))
        available = sum(int(counts.get(k, 0)) for k in ['Pages free', 'Pages inactive', 'Pages speculative'])
        total = int(run(['sysctl', '-n', 'hw.memsize']).stdout)
        return available * page // MIB, total // MIB
    raise RuntimeError('Supported hosts: Windows, Linux, macOS')


def parse_memory(raw):
    values = {k: int(v)//1024 for k, v in re.findall(r'^(MemTotal|MemAvailable):\s+(\d+) kB', raw, re.M)}
    if set(values) != {'MemTotal', 'MemAvailable'}:
        raise RuntimeError('Docker memory monitor unavailable')
    return values['MemAvailable'], values['MemTotal']


def ensure_image(image):
    if run(['docker', 'image', 'inspect', image], ok=False).returncode:
        print('Downloading pinned tooling image...', flush=True)
        run(['docker', 'pull', '--platform', 'linux/amd64', image], timeout=600)


def memory(container=None):
    if container:
        raw = run(['docker', 'exec', container, 'cat', '/proc/meminfo'], timeout=15).stdout
    else:
        image = toolchain()['documentPythonImage']
        ensure_image(image)
        name = 'campus-memory-' + secrets.token_hex(6)
        try:
            raw = run(['docker', 'run', '--rm', '--name', name, '--platform', 'linux/amd64',
                       '--label', 'campus.memory.owner='+name, '--network', 'none', '--memory=64m',
                       '--memory-swap=64m', '--cpus=.25', '--pids-limit=16', '--read-only',
                       '--entrypoint', 'cat', image, '/proc/meminfo'], timeout=30).stdout
        finally:
            # Random exact name; never select unrelated containers for cleanup.
            owner = run(['docker', 'inspect', '--format', '{{index .Config.Labels "campus.memory.owner"}}', name], ok=False)
            if owner.returncode == 0 and owner.stdout.decode().strip() == name:
                run(['docker', 'rm', '-f', name])
    available, total = parse_memory(raw.decode())
    host_available, host_total = host_memory()
    return dict(docker_available_mib=available, docker_total_mib=total,
                host_available_mib=host_available, host_total_mib=host_total)


def capacity(docker_min=3584, host_min=2048):
    state = memory()
    if state['docker_available_mib'] < docker_min or state['host_available_mib'] < host_min:
        raise RuntimeError('Not enough free memory. Need Docker %d MiB and host %d MiB; found %d/%d MiB. '
                           'Close other applications or increase Docker memory, then retry.' %
                           (docker_min, host_min, state['docker_available_mib'], state['host_available_mib']))
    return state


@contextmanager
def builder(directory, owner, keep_failed_cache=False):
    """Never changes the selected builder. One worker, bounded cgroup, own cache."""
    capacity(host_min=1536)
    directory = Path(directory); directory.mkdir(parents=True, exist_ok=True)
    config = directory/'buildkit.toml'
    configuration='[worker.oci]\n  max-parallelism = 1\n  gc = true\n  reservedSpace = "512MB"\n  maxUsedSpace = "2GB"\n'
    network=json.loads(run(['docker','info','--format',
        '{"http":{{json .HTTPProxy}},"https":{{json .HTTPSProxy}},"mirrors":{{json .RegistryConfig.Mirrors}}}']).stdout)
    mirrors=[]
    for value in network.get('mirrors') or []:
        uri=urlsplit(value)
        if uri.scheme=='https' and not uri.username and not uri.password:
            mirrors.append(uri.netloc+uri.path.rstrip('/'))
    if mirrors: configuration+='\n[registry."docker.io"]\n  mirrors = '+json.dumps(mirrors)+'\n'
    config.write_text(configuration, encoding='utf-8')
    options=[]
    for key in ['http','https']:
        value=network.get(key)
        if value:
            # Inherit the engine's proxy for this builder, without changing the
            # engine/global builder configuration or printing proxy credentials.
            value=value if '://' in value else 'http://'+value
            options+=['--driver-opt','env.'+key.upper()+'_PROXY='+value]
    name = 'campus-build-' + hashlib.sha256(owner.encode()).hexdigest()[:16]
    (directory/'builder.json').write_text(json.dumps(dict(name=name,owner=owner,image=BUILDKIT,
        memory_mib=2048,cpus=2)),encoding='utf-8')
    created = False
    succeeded = False
    try:
        run(['docker', 'buildx', 'create', '--name', name, '--driver', 'docker-container',
             '--buildkitd-config', config, '--driver-opt',
             'image='+BUILDKIT+',memory=2g,memory-swap=2g,cpu-period=100000,cpu-quota=200000,restart-policy=no',*options], timeout=60)
        created = True
        run(['docker', 'buildx', 'inspect', '--bootstrap', name], timeout=240,
            log=directory/'builder-bootstrap.log')
        yield name
        succeeded = True
    finally:
        if created:
            run(['docker', 'buildx', 'rm', *(['--keep-state'] if keep_failed_cache and not succeeded else []),name],
                timeout=120, log=directory/'builder-cleanup.log')
        if succeeded:
            public_cache=(directory/'bases').resolve()
            if public_cache.is_relative_to(directory.resolve()) and public_cache.parent==directory.resolve() and public_cache.exists():
                shutil.rmtree(public_cache)


def build(name, context, image, logfile, *, dockerfile=None, extra=()):
    build_directory=Path(logfile).parent/'build'
    build_directory.mkdir(exist_ok=True)
    text,contexts=build_contexts(dockerfile or Path(context)/'Dockerfile',build_directory/'bases',run,ensure_image)
    prepared=build_directory/(Path(logfile).name+'.Dockerfile')
    prepared.write_text(text,encoding='utf-8',newline='\n')
    args = ['docker', 'buildx', 'build', '--builder', name, '--platform', 'linux/amd64',
            '--load', '--provenance=false', '--progress=plain', '-t', image]
    args += ['-f',str(prepared),*contexts,*extra,str(context)]
    # Builder is hard-limited; poll host/VM availability during long downloads/builds.
    with Path(logfile).open('wb') as out:
        process = subprocess.Popen(args, cwd=ROOT, stdout=out, stderr=subprocess.STDOUT,
                                   start_new_session=os.name != 'nt')
        start = time.monotonic()
        samples=[]
        try:
            while process.poll() is None:
                time.sleep(3)
                if time.monotonic()-start > 1200:
                    raise RuntimeError('Build exceeded 20 minutes; log: '+str(logfile))
                # The generated builder name is exact and never selects the user's builder.
                container = 'buildx_buildkit_'+name+'0'
                state = memory(container)
                raw=run(['docker','exec',container,'sh','-c',
                         'cat /sys/fs/cgroup/memory.current /sys/fs/cgroup/memory.max /sys/fs/cgroup/memory.events']).stdout.decode().splitlines()
                events=dict(line.split() for line in raw[2:])
                samples.append(dict(seconds=round(time.monotonic()-start,2),**state,
                                    current_bytes=int(raw[0]),limit_bytes=int(raw[1]),
                                    oom=int(events.get('oom',0)),oom_kill=int(events.get('oom_kill',0))))
                if int(events.get('oom',0)) or int(events.get('oom_kill',0)):
                    raise RuntimeError('Builder OOM event; stopping without automatic retry')
                if state['docker_available_mib'] < 1536 or state['host_available_mib'] < 1024:
                    raise RuntimeError('Build stopped at memory threshold; log: '+str(logfile))
            if process.returncode:
                raise RuntimeError('Image build failed; log: '+str(logfile))
        finally:
            stop_process(process)
            Path(str(logfile)+'.memory.json').write_text(json.dumps(samples,indent=2),encoding='utf-8')
