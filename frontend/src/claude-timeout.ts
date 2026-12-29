// How long the screen waits for a request the server answers with Claude. The server gives up at 240 seconds
// (`claudeBudgetMs` in backend/src/claude-call.ts); waiting a little longer shows its message instead of a timeout
// here. A shorter wait, such as the usual 30 seconds, also cancels a paid call that was about to answer (#765).
export const claudeTimeoutMs = 270_000;
