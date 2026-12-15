import { createApp } from './app.js';
import { connectPool } from './pool.js';
import { sesSender } from './reminder-sender.js';
import { reminderConfig, startReminderJob } from './reminders.js';
import { listenHost, sharedAuth } from './standard/auth.js';
import { accessFromEnv, userPool } from './user-scope.js';

const pool = connectPool(process.env['DATABASE_URL']);
const port = Number(process.env['PORT'] ?? 3102);
// 127.0.0.1 when the sign-in is off (local run), so the open API is not reachable from the network (#898).
const auth = sharedAuth();
const host = listenHost(auth !== undefined);
// Who may use the API while the database role does not keep users apart (#577); refuses to start without OWNER_USER_ID.
const access = auth ? await accessFromEnv(pool) : undefined;
const server = createApp(pool, {
  auth,
  access,
  toolsPublicKey: process.env['AI_TOOLS_PUBLIC_KEY'],
  meSummaryToken: process.env['ME_SUMMARY_TOKEN'],
}).listen(port, host, () => console.log(`API http://${host}:${port}`));
// The daily review reminder email (#365); off unless both addresses are set. It is the owner's, so it runs as the
// owner (#577).
const reminder = reminderConfig();
const stopReminder = reminder
  ? startReminderJob(userPool(pool, access?.ownerUserId), sesSender(), reminder)
  : undefined;
process.on('SIGTERM', () => {
  stopReminder?.();
  server.close(() => {
    void pool.end();
  });
});
