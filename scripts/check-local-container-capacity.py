"""Read-only admission check before another heavy local verification environment."""
import json,subprocess,sys

def run(args):
 return subprocess.check_output(args,timeout=20).decode('utf-8',errors='replace')

def main():
 ids=run(['docker','ps','-q']).split()
 rows=json.loads(run(['docker','inspect',*ids])) if ids else []
 main_project='campus-wiring-2be121a1d299'
 extra=[r['Name'] for r in rows if (r['Config'].get('Labels') or {}).get('com.docker.compose.project')!=main_project]
 # Main eight services plus at most one eight-service candidate. Heavy checks
 # needing another database must first stop that candidate.
 raw=subprocess.check_output(['wsl','-d','docker-desktop','--','cat','/proc/meminfo'],timeout=15)
 mem={}
 for line in raw.decode('utf-8',errors='replace').splitlines():
  if ':' in line:
   key,value=line.split(':',1)
   if value.strip().split():mem[key]=int(value.strip().split()[0])*1024
 available=mem.get('MemAvailable',0)
 ok=len(rows)<=16 and len(extra)<=8 and available>=1536*1024*1024
 print(json.dumps(dict(allowed=ok,running_containers=len(rows),non_classroom_running=extra,available_mib=available//1048576,
  rule='one candidate maximum; heavy verification serialized; never restore all historical demos'),ensure_ascii=False))
 return 0 if ok else 1

if __name__=='__main__':raise SystemExit(main())
