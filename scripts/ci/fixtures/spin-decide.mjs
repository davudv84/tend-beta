// A decide() that never answers: the watchdog test (GUARD-72) injects this in place of the real one.
export function decide() { for (;;); }
