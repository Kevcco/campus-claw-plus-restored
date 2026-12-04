import assert from 'node:assert/strict'

// Use one Docker attachment, with a fresh mysql client session and the
// original 30-second statement deadline for every fixture in the batch.
export function runMySQLProbeWrites(docker, container, database, cases, record) {
  assert.ok(cases.length > 0)
  const input = cases.map(([, statement, expected]) => {
    assert.ok(!statement.includes('\0'))
    assert.ok(Number.isInteger(expected ?? 0))
    return [String(expected ?? 0), statement, ''].join('\0')
  }).join('')
  const driver = `
set -eu
while IFS= read -r -d '' expected; do
  IFS= read -r -d '' statement || exit 65
  status=0
  message=$(timeout 30s mysql --protocol=TCP -h127.0.0.1 -uroot --batch --raw --skip-column-names --default-character-set=utf8mb4 "$1" <<< "$statement" 2>&1) || status=$?
  code=0
  if [[ "$message" =~ ERROR[[:space:]]+([0-9]+)[[:space:]] ]]; then code=\${BASH_REMATCH[1]}; fi
  printf '%s %s\\n' "$status" "$code"
  if [[ "$expected" == 0 ]]; then [[ "$status" == 0 ]] || exit 1
  else [[ "$status" == 1 && "$code" == "$expected" ]] || exit 1; fi
done`
  const child = docker(['exec', '-i', '-e', 'MYSQL_PWD', container, 'bash', '-c', driver, 'probe', database], input, 30000 * cases.length)
  const rows = (child.stdout ?? '').trim().split('\n')
  for (const [index, [label,, expected]] of cases.entries()) {
    const row = /^(\d+) (\d+)$/.exec(rows[index] ?? '')
    assert.ok(row, label + ': missing MySQL receipt')
    const status = Number(row[1]), actual = Number(row[2]) || null
    record(label, status, expected, actual)
    assert.equal(status, expected ? 1 : 0, label + ': unexpected MySQL exit status')
    if (expected) assert.equal(actual, expected, label + ': unexpected MySQL error')
  }
  assert.equal(rows.length, cases.length)
  assert.equal(child.status, 0, 'Incomplete MySQL probe batch')
}
