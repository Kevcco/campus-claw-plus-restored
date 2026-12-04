"""Trust the local installation fixture CA only in a bounded Firefox NSS profile."""
import ctypes as c
import os
import ssl
import subprocess
import sys
from pathlib import Path

runtime, profile, certificate = map(Path, sys.argv[1:])
boundary = (Path.cwd() / 'output/local-system').resolve()
assert profile.resolve().is_relative_to(boundary)
profile.mkdir(parents=True, exist_ok=True)
if os.name != 'nt':
    # Linux CI uses the NSS command-line tool, with the same isolated profile.
    # Never import the generated CA into an OS or a person's browser store.
    database = 'sql:' + str(profile)
    if not (profile / 'cert9.db').exists():
        subprocess.run(['certutil', '-N', '-d', database, '--empty-password'], check=True, timeout=15)
    subprocess.run(['certutil', '-A', '-d', database, '-n', 'Local installation Campus CA',
                    '-t', 'CT,,', '-i', str(certificate)], check=True, timeout=15)
    print('CA trusted only in local installation Firefox profile; OS stores unchanged')
    sys.exit(0)
os.add_dll_directory(str(runtime))
nss = c.CDLL(str(runtime / 'nss3.dll'))
def function(name, result, arguments):
    f = getattr(nss, name)
    f.restype, f.argtypes = result, arguments
    return f
def success(result):
    if result != 0:
        raise RuntimeError('Local installation profile CA import failed')
class Item(c.Structure):
    _fields_ = [('type', c.c_uint), ('data', c.POINTER(c.c_ubyte)), ('len', c.c_uint)]
class Trust(c.Structure):
    _fields_ = [('ssl', c.c_uint), ('email', c.c_uint), ('object', c.c_uint)]
success(function('NSS_InitReadWrite', c.c_int, [c.c_char_p])(('sql:' + str(profile)).encode()))
certs = c.POINTER(c.c_void_p)()
try:
    db = function('CERT_GetDefaultCertDB', c.c_void_p, [])()
    slot = function('PK11_GetInternalKeySlot', c.c_void_p, [])()
    try:
        if function('PK11_NeedUserInit', c.c_int, [c.c_void_p])(slot):
            success(function('PK11_InitPin', c.c_int, [c.c_void_p, c.c_char_p, c.c_char_p])(slot, None, b''))
        success(function('PK11_Authenticate', c.c_int, [c.c_void_p, c.c_int, c.c_void_p])(slot, 1, None))
    finally:
        function('PK11_FreeSlot', None, [c.c_void_p])(slot)
    der = ssl.PEM_cert_to_DER_cert(certificate.read_text())
    buffer = (c.c_ubyte * len(der)).from_buffer_copy(der)
    item = Item(0, buffer, len(der))
    items = (c.POINTER(Item) * 1)(c.pointer(item))
    success(function('CERT_ImportCerts', c.c_int, [c.c_void_p, c.c_int, c.c_uint, c.POINTER(c.POINTER(Item)), c.POINTER(c.POINTER(c.c_void_p)), c.c_int, c.c_int, c.c_char_p])(db, 11, 1, items, c.byref(certs), 1, 1, b'Local installation Campus CA'))
    trust = Trust()
    success(function('CERT_DecodeTrustString', c.c_int, [c.POINTER(Trust), c.c_char_p])(c.byref(trust), b'CT,,'))
    success(function('CERT_ChangeCertTrust', c.c_int, [c.c_void_p, c.c_void_p, c.POINTER(Trust)])(db, certs[0], c.byref(trust)))
finally:
    if certs:
        function('CERT_DestroyCertArray', None, [c.POINTER(c.c_void_p), c.c_uint])(certs, 1)
    success(function('NSS_Shutdown', c.c_int, [])())
print('CA trusted only in local installation Firefox profile; OS stores unchanged')

