import unittest
from pathlib import Path
import sys

from unittest.mock import patch
import gateway_main as m

class ConfigTests(unittest.TestCase):
 def values(self):
  return {'MODEL_GATEWAY_TOKEN':'a'*64,'MODEL_SERVICE_EMBEDDING_BASE_URL':'https://openrouter.ai/api/v1',
          'MODEL_SERVICE_EMBEDDING_API_KEY':'x'*32,'MODEL_SERVICE_EMBEDDING_MODEL':'qwen/qwen3-embedding-8b',
          'MODEL_SERVICE_BUDGET_CURRENCY':'CNY','MODEL_SERVICE_BUDGET_TOTAL_LIMIT':'20',
          'MODEL_BUDGET_EXPECTED_IDENTITY':'b'*32}
 def test_exact_config_and_missing_inputs(self):
  self.assertEqual(m.config(self.values()),self.values())
  for k in m.KEYS:
   v=self.values();v.pop(k)
   with self.assertRaisesRegex(ValueError,'^gateway configuration unavailable$'):m.config(v)
 def test_secret_errors_are_constant(self):
  for k,v in [('MODEL_GATEWAY_URL','http://unapproved'),('MODEL_SERVICE_CHAT_API_KEY','do-not-read'),
              ('MODEL_SERVICE_EMBEDDING_BASE_URL','https://127.0.0.1'),('MODEL_GATEWAY_TOKEN','bad-private-token'),
              ('MODEL_SERVICE_BUDGET_TOTAL_LIMIT','21'),('MODEL_BUDGET_EXPECTED_IDENTITY','0'*31)]:
   bad=self.values();bad[k]=v
   with self.assertRaisesRegex(ValueError,'^gateway configuration unavailable$'):m.config(bad)
 def test_profile_exact_current_bytes(self):
  p=Path(__file__).resolve().parents[1]/'docs/contracts/semantic-v1/profile-v1.json';m.profile(p)
  with patch.object(Path,'read_bytes',return_value=b'{}'):
   with self.assertRaisesRegex(ValueError,'^gateway profile unavailable$'):m.profile(p)

if __name__=='__main__':unittest.main()
