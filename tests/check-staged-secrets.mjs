import { execFileSync } from 'node:child_process';

const git = (args) => execFileSync('git', ['--no-pager', ...args], { maxBuffer: 32 * 1024 * 1024 });
const files = git(['diff', '--cached', '--name-only', '--diff-filter=ACMRT', '-z']).toString().split('\0').filter(Boolean);
const patterns = [
  /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/,
  /["']private_key["']\s*:/,
  /(?:ghp_|github_pat_|AKIA)[A-Za-z0-9_]{16,}/,
  /["'](?:refresh_token|client_secret|access_token)["']\s*:\s*["'][^"']{8,}/,
  /(?:VERCEL_TOKEN|FIREBASE_TOKEN)\s*=\s*\S+/,
];
let failed = false;
for (const file of files) {
  const data = git(['show', `:${file}`]);
  if (data.includes(0)) continue;
  if (patterns.some((pattern) => pattern.test(data.toString()))) {
    console.error(`Potential secret in staged file: ${file}`);
    failed = true;
  }
}
console.log(`Reviewed ${files.length} staged files with credential-pattern checks. Binary assets skipped; this is not an exhaustive secret audit.`);
console.log('Existing Firebase browser config is public client configuration, not a service-account credential.');
if (failed) process.exitCode = 1;