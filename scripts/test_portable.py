import json
import re
from pathlib import Path
import tempfile
import sys
import time
import unittest
from types import SimpleNamespace
from unittest.mock import patch

import campus
from portable_support import parse_memory, capacity, run


class PortableBoundaries(unittest.TestCase):
    def test_name_and_network_collision(self):
        for name in ['../demo','Demo','x/y','', 'a'*33]:
            with self.assertRaises(ValueError): campus.state_path(name)
        self.assertEqual(campus.choose_subnets(['10.128.0.0/24'])[0],'10.128.1.0/28')
        self.assertEqual(len(set(campus.choose_subnets([]))),8)

    def test_host_network_without_ipam_is_not_a_subnet(self):
        with patch('campus.run',side_effect=[SimpleNamespace(stdout=b'one\ntwo\n'),
                    SimpleNamespace(stdout=b'[{"IPAM":{"Config":null}},{"IPAM":{"Config":[{"Subnet":"10.128.0.0/24"}]}}]')]),patch('campus.free_port',return_value=44443):
            self.assertEqual(campus.new_site('demo',None)['subnets'][0],'10.128.1.0/28')

    def test_linux_memory_and_missing_monitor_fail_closed(self):
        self.assertEqual(parse_memory('MemTotal: 8192000 kB\nMemAvailable: 4096000 kB\n'),(4000,8000))
        with self.assertRaises(RuntimeError): parse_memory('MemTotal: 8192000 kB')

    def test_memory_admission_fails_before_any_build(self):
        with patch('portable_support.memory',return_value=dict(docker_available_mib=4095,host_available_mib=3000)):
            with self.assertRaises(RuntimeError): capacity(docker_min=4096,host_min=1536)
        with patch('portable_support.memory',return_value=dict(docker_available_mib=5000,host_available_mib=1535)):
            with self.assertRaises(RuntimeError): capacity(docker_min=4096,host_min=1536)

    def test_invalid_ownership_stops_before_docker(self):
        with patch('campus.run',side_effect=AssertionError('Must not execute')):
            for site in [dict(owner='other',project='user'),dict(owner='a'*16,project='user')]:
                with self.assertRaises(RuntimeError): campus.check_ownership(site)

    def test_manifest_drift_stops_before_compose(self):
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory);(path/'compose.json').write_text('{}')
            with patch('campus.check_ownership'),patch('campus.run',side_effect=AssertionError('Must not execute')):
                with self.assertRaises(RuntimeError): campus.compose(path,{'compose_sha256':'wrong'},['stop'])

    def test_compose_is_bounded_and_private_inputs_scoped(self):
        site=dict(owner='a'*16,project='campus-portable-'+'a'*16,subnets=campus.choose_subnets([]),
                  images={name:'sha256:'+'b'*64 for name in campus.SERVICES+['admin']},origin='https://localhost:44443')
        spec=campus.compose_config(Path('/new install'),site,'10.128.0.19','10.128.0.83')
        for service in spec['services'].values():
            self.assertEqual(service['mem_limit'],service['memswap_limit'])
            self.assertLessEqual(service['cpus'],2)
            self.assertNotIn('privileged',service)
        self.assertEqual(spec['services']['frontend']['ports'],['127.0.0.1:44443:443'])
        volumes = spec['services']['frontend']['volumes']
        mounts = {m['target']: Path(m['source']) for m in volumes}
        nginx = mounts['/etc/nginx/templates/nginx.conf.template'].read_text(encoding='utf-8')
        defaults = mounts['/etc/nginx/templates/identity-proxy.conf.template'].read_text(encoding='utf-8')
        self.assertIn('proxy_read_timeout 11s;', defaults)
        routes = re.findall(r'location ~ (\^[^\s]+) \{\s*proxy_pass [^;]+;\s*proxy_read_timeout (\d+)s;', nginx)
        for path, wait in [('practice/drafts/2/generate', '65'), ('practice/drafts/2', None),
                           ('practice/drafts/2/generate/extra', None), ('practice/drafts/0/generate', None)]:
            actual = next((timeout for pattern, timeout in routes if re.fullmatch(pattern, '/api/v1/learning-workspace/'+path)), None)
            self.assertEqual(actual, wait, path)
        self.assertEqual(spec['services']['admin']['profiles'],['tools'])
        self.assertEqual(spec['services']['model-gateway']['env_file'],[str(Path('/new install/gateway.env'))])
        self.assertNotIn('classroom-local',json.dumps(spec))

    def test_demo_mount_is_opt_in_and_keeps_eight_services(self):
        site=dict(owner='a'*16,project='campus-portable-'+'a'*16,subnets=campus.choose_subnets([]),
                  images={name:'sha256:'+'b'*64 for name in campus.SERVICES+['admin']},origin='https://localhost:44443')
        normal=campus.compose_config(Path('/new install'),site,'10.128.0.19','10.128.0.83')
        self.assertNotIn('demo-accounts.json',json.dumps(normal))
        site['demo_accounts']=True
        demo=campus.compose_config(Path('/new install'),site,'10.128.0.19','10.128.0.83')
        self.assertEqual(len(demo['services']),9)  # eight runtime services plus offline admin
        added=[v for v in demo['services']['backend']['volumes'] if v['target']=='/run/private/demo-accounts.json']
        self.assertEqual(len(added),1)
        self.assertTrue(added[0]['read_only'])

    def test_assistant_upgrade_switches_manifest_after_success_or_restores_it_after_failure(self):
        for outcome in ('success', 'migration failed', 'startup failed'):
            with self.subTest(outcome=outcome), tempfile.TemporaryDirectory() as directory:
                path = Path(directory)
                names = [*campus.SERVICES, 'admin']
                old_image = 'sha256:' + 'a'*64
                new_image = 'sha256:' + 'b'*64
                prior = {'services': {name: {'image': old_image} for name in names}, 'volumes': {'mysql-data': {}}}
                frontend_template = '/etc/nginx/templates/nginx.conf.template'
                prior['services']['frontend']['volumes'] = [campus.bind(campus.ROOT/'deploy/identity/nginx.conf.template', frontend_template)]
                campus.json_write(path/'compose.json', prior)
                site = dict(ready=True, installed=True, owner='a'*16, project='campus-portable-'+'a'*16,
                            images=dict.fromkeys(names, old_image), compose_sha256=campus.digest(path/'compose.json'))
                campus.json_write(path/'site.json', site)
                calls = []

                def start(directory, manifest, args, *, label):
                    calls.append(label)
                    self.assertEqual(json.loads((path/'site.json').read_bytes()), site)
                    current = json.loads(campus.installation_compose(directory, manifest).read_bytes())
                    self.assertEqual(current['volumes'], prior['volumes'])
                    if label == 'upgrade-assistant-install':
                        self.assertEqual(args[-2:], ['admin', 'assistant-install'])
                        self.assertEqual(current['services']['admin']['image'], new_image)
                        self.assertEqual(current['services']['frontend']['volumes'],
                                         [campus.bind(campus.ROOT/'deploy/identity/learning-nginx.conf.template', frontend_template)])
                        if outcome == 'migration failed':
                            raise RuntimeError(outcome)
                    if label == 'upgrade-start' and outcome == 'startup failed':
                        raise RuntimeError(outcome)
                    if label == 'upgrade-rollback-start':
                        self.assertEqual(current, prior)

                with patch('campus.capacity'), patch('campus.prepare_backend_context', return_value=path), \
                     patch('campus.builder'), patch('campus.build') as build_images, patch('campus.run', return_value=SimpleNamespace(stdout=new_image.encode())), \
                     patch('campus.compose', side_effect=start):
                    if outcome == 'success':
                        campus.upgrade_assistant_materials(path, site)
                    else:
                        with self.assertRaisesRegex(RuntimeError, outcome):
                            campus.upgrade_assistant_materials(path, site)
                    self.assertEqual(build_images.call_count, 3)

                saved = json.loads((path/'site.json').read_bytes())
                self.assertEqual(calls[:2], ['upgrade-mysql', 'upgrade-assistant-install'])
                if outcome == 'success':
                    self.assertEqual(calls[2:], ['upgrade-start'])
                    self.assertTrue(saved['versioned_compose'])
                    self.assertEqual(saved['images']['frontend'], new_image)
                    self.assertEqual(saved['images']['mysql'], old_image)
                    self.assertTrue(campus.installation_compose(path, saved).is_file())
                else:
                    self.assertEqual(calls[2:], [] if outcome == 'migration failed' else ['upgrade-start', 'upgrade-rollback-start'])
                    self.assertEqual(saved, site)

    def test_exclusive_lock_preserves_existing_owner(self):
        with tempfile.TemporaryDirectory() as directory:
            with campus.lock(Path(directory)):
                with self.assertRaises(RuntimeError):
                    with campus.lock(Path(directory)): pass
                self.assertTrue((Path(directory)/'operation.lock').exists())
            self.assertFalse((Path(directory)/'operation.lock').exists())

    def test_timeout_stops_own_descendant_process(self):
        with tempfile.TemporaryDirectory() as directory:
            marker=Path(directory)/'unexpected.txt'
            child='import time;from pathlib import Path;time.sleep(2);Path('+repr(str(marker))+').write_text("orphan")'
            parent='import subprocess,sys,time;subprocess.Popen([sys.executable,"-c",'+repr(child)+']);time.sleep(10)'
            with self.assertRaises(RuntimeError):run([sys.executable,'-c',parent],timeout=.5)
            time.sleep(2)
            self.assertFalse(marker.exists(),'Timed-out command left a running child')


if __name__=='__main__': unittest.main()
