import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const result = spawnSync('npm', ['audit', '--json'], { encoding: 'utf8' });
if (result.error) throw result.error;
let audit;
try {
  audit = JSON.parse(result.stdout);
} catch {
  throw new Error('Dependency audit unavailable; refusing a false pass');
}
if (audit.error) throw new Error('Dependency audit failed; retry when the registry is available');
const failures = Object.entries(audit.vulnerabilities ?? {})
  .filter(([, advisory]) => ['high', 'critical'].includes(advisory.severity))
  .map(([name]) => name);
const production = spawnSync('npm', ['audit', '--omit=dev', '--audit-level=high', '--json'], {
  encoding: 'utf8',
});
if (production.status !== 0) failures.push('production dependency audit');
fs.mkdirSync('reports', { recursive: true });
fs.writeFileSync(
  'reports/console-dependency-audit.json',
  JSON.stringify(
    {
      counts: audit.metadata?.vulnerabilities,
      failures,
    },
    null,
    2,
  ),
);
if (failures.length) throw new Error('Dependency security gate failed: ' + failures.join(', '));
console.log('Full and production dependency audits passed the high/critical gate');
