// Limits for the AWS clients (#780). Without them a stalled S3 call never ends (SES: 5 minutes a try), and holds an
// upload slot or the reminder job until a restart. `requestTimeout` alone only logs a warning in this SDK.

/** The `requestHandler` of a client: how long to wait for a connection, and for a connection that has gone silent. */
export const awsRequestHandler = { connectionTimeout: 5_000, socketTimeout: 15_000 };

export class AwsTimeoutError extends Error {
  override name = 'TimeoutError';
}

/**
 * Runs one SDK call, its retries included, for at most `ms`. `stop` ends it earlier. Only the call is limited: a
 * download goes on reading its body after this resolves.
 */
export async function withinTime<T>(
  ms: number,
  send: (options: { abortSignal: AbortSignal }) => Promise<T>,
  stop?: AbortSignal,
): Promise<T> {
  const limit = new AbortController();
  const timer = setTimeout(() => limit.abort(), ms);
  try {
    return await send({
      abortSignal: stop ? AbortSignal.any([limit.signal, stop]) : limit.signal,
    });
  } catch (error) {
    if (limit.signal.aborted && !stop?.aborted)
      throw new AwsTimeoutError(`No answer from AWS within ${ms} ms`);
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
