"""Fail early if Linux Firefox or isolated NSS trust cannot run."""
import os
import subprocess
import sys
import tempfile
from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parents[1]
assert os.name == 'posix'
parent = root / 'output/local-system'
parent.mkdir(parents=True, exist_ok=True)
with tempfile.TemporaryDirectory(prefix='ci-browser-', dir=parent) as name:
    directory = Path(name)
    certificate = directory / 'probe-ca.pem'
    subprocess.run(['openssl', 'req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1',
                    '-subj', '/CN=Disposable browser verification CA', '-keyout', str(directory / 'probe-ca.key'),
                    '-out', str(certificate)], check=True, capture_output=True, timeout=15)
    with sync_playwright() as p:
        runtime = Path(p.firefox.executable_path)
        assert runtime.is_file()
        profile = directory / 'profile'
        subprocess.run([sys.executable, '-B', str(root / 'scripts/local-system-trust.py'),
                        str(runtime.parent), str(profile), str(certificate)], cwd=root, check=True, timeout=30)
        certificates = subprocess.check_output(['certutil', '-L', '-d', 'sql:' + str(profile)], text=True)
        assert 'Local installation Campus CA' in certificates and 'CT,,' in certificates
        browser = p.firefox.launch_persistent_context(str(profile), headless=True, ignore_https_errors=False)
        browser.pages[0].goto('about:blank')
        browser.close()
    print('Linux Firefox started; isolated NSS CA imported; generated keys/profile removed on exit')
