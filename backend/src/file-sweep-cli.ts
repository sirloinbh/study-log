// `npm run files:sweep -w backend` lists the stored files no row points at and what it would remove;
// add `--apply` to remove them (#335). It deletes real objects when pointed at the real bucket, so
// the default is a dry run.
import { s3Storage } from './file-storage.js';
import { sweepOrphanedFiles } from './file-sweep.js';
import { connectPool } from './pool.js';
import { dbIsolated } from './user-scope.js';

const apply = process.argv.includes('--apply');
// The sweep must see every user's file rows. A role that row-level security applies to would see none and report
// every file as orphaned, so FILE_SWEEP_DATABASE_URL names a role that skips it (#577).
const pool = connectPool(process.env['FILE_SWEEP_DATABASE_URL'] ?? process.env['DATABASE_URL']);
try {
  if (await dbIsolated(pool)) {
    throw new Error(
      'This database role is subject to row-level security and would see no files; set FILE_SWEEP_DATABASE_URL to a role that skips it',
    );
  }
  const result = await sweepOrphanedFiles(pool, s3Storage(), { apply });
  console.log(
    JSON.stringify({
      event: 'file_sweep',
      mode: apply ? 'apply' : 'dry-run',
      checked: result.checked,
      orphaned: result.orphaned.length,
      removed: result.removed.length,
      keys: result.orphaned,
    }),
  );
} finally {
  await pool.end();
}
