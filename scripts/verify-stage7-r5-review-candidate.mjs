import { createHash } from 'node:crypto';
import { readFile, stat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';

const root = resolve(process.argv[2] ?? 'artifacts/stage7-r5-lab-review-candidate-20261125-final6');
const manifest = JSON.parse(await readFile(join(root, 'MANIFEST.sha256.json'), 'utf8'));
let checked = 0;
for (const [rel, expected] of Object.entries(manifest.files)) {
  const path = resolve(root, rel);
  if (!path.startsWith(root + sep) || !(await stat(path)).isFile()) throw Error(`PACKAGE_FILE_MISSING:${rel}`);
  const actual = createHash('sha256').update(await readFile(path)).digest('hex');
  if (actual !== expected) throw Error(`PACKAGE_HASH_MISMATCH:${rel}`);
  checked++;
}
console.log(JSON.stringify({ status: 'PASS', checked, package: manifest.package, v2_migration_sha256: manifest.v2_migration_sha256, final6_dependency_sha256: manifest.final6_dependency_sha256 }));
