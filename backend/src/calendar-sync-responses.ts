import { z } from 'zod/v4';

// What the calendar sync routes send (the operation table in openapi.ts describes them, and the API tests check them).
const calendarSyncResult = z.object({
  created: z.int(),
  updated: z.int(),
  removed: z.int(),
});

export const calendarSyncStatusResponse = z.object({
  configured: z.boolean(),
  connected: z.boolean(),
  calendarName: z.string(),
  connectedAt: z.string().nullable().describe('ISO date and time'),
  lastSyncedAt: z.string().nullable().describe('ISO date and time'),
  lastError: z.string().nullable(),
  events: z.int(),
  syncing: z.boolean().describe('A sync is running or about to start'),
  lastResult: calendarSyncResult
    .nullable()
    .describe('What the last finished sync changed; null after a server restart'),
});

export const calendarSyncConnectResponse = z.object({ url: z.string() });

export const calendarSyncStartedResponse = z.object({ syncing: z.literal(true) });
