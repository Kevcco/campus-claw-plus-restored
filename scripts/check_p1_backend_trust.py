"""Verify the exact scratch application image has usable public trust roots."""
import json,subprocess
from prepare_p1_classroom import ROOT,WORK

PROBE=r'''package main
import("crypto/x509";"encoding/pem";"fmt";"os")
func main(){p,e:=x509.SystemCertPool();if e!=nil||len(p.Subjects())<100{os.Exit(1)};b,e:=os.ReadFile("/etc/ssl/certs/ca-certificates.crt");if e!=nil{os.Exit(2)};valid:=0;for len(b)>0{var block *pem.Block;block,b=pem.Decode(b);if block==nil{break};c,e:=x509.ParseCertificate(block.Bytes);if e!=nil{os.Exit(3)};if _,e=c.Verify(x509.VerifyOptions{Roots:p});e==nil{valid++}};if valid<100{os.Exit(4)};fmt.Printf("{\"roots\":%d,\"verified_roots\":%d}",len(p.Subjects()),valid)}
'''
def main():
 folder=WORK/'backend-trust-v1';folder.mkdir(exist_ok=False);(folder/'probe.go').write_text(PROBE);(folder/'empty.pem').write_bytes(b'')
 image=json.loads((ROOT/'scripts/toolchain.json').read_bytes())['goImage'];candidate='campus-visual-e54f0c020d:backend'
 def run(args,expected=0):
  r=subprocess.run(args,capture_output=True,timeout=120);assert r.returncode==expected,'Application image trust probe failed';return r.stdout
 run(['docker','run','--rm','--network','none','-e','GOTOOLCHAIN=local','-e','CGO_ENABLED=0','-v',str(folder)+':/probe','-v','campus-claw-plus-go-cache:/root/.cache/go-build',image,'go','build','-o','/probe/probe','/probe/probe.go'])
 base=['docker','run','--rm','--network','none','--read-only','--memory','64m','--cpus','1','--mount','type=bind,source='+str(folder)+',target=/probe,readonly','--entrypoint','/probe/probe']
 result=json.loads(run(base+[candidate]));run(base+['-e','SSL_CERT_FILE=/probe/empty.pem','-e','SSL_CERT_DIR=/absent',candidate],expected=1)
 result.update(success=True,image=run(['docker','image','inspect','--format','{{.Id}}',candidate]).decode().strip(),empty_trust_rejected=True,network='none',private_credentials_mounted=False)
 (folder/'result.json').write_text(json.dumps(result,indent=2));print(json.dumps(result))
if __name__=='__main__':main()
