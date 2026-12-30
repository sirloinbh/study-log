// One JSON line for a failure outside a request. The daily report counts the lines with "level":"error", and a deploy
// keeps only those of the old container (deploy/report.sh, deploy/remote-deploy.sh), so every such line needs it (#779).
export function logError(event: string, fields: Record<string, unknown> = {}) {
  console.error(
    JSON.stringify({ time: new Date().toISOString(), level: 'error', event, ...fields }),
  );
}
