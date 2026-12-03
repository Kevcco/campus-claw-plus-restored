"""Unchanged full gate for the local P1 candidate; original classroom stays up."""
import run_visual_gate as gate
from visual_acceptance_client import Client,ROOT

class BudgetOnly:
 def budget(self):
  client=Client.__new__(Client);client.site={'project':'campus-wiring-2be121a1d299'}
  return client.budget()

gate.WORK=ROOT/'output/vision-model/p1-20261129'
gate.Client=BudgetOnly
if __name__=='__main__':raise SystemExit(gate.main())
