/** The commit this build was made from (Vercel sets VERCEL_GIT_COMMIT_SHA), so a customer can compare it with the commit they reviewed. Only a git sha, never other environment text. */
export const buildCommit = (env: Record<string, string | undefined> = process.env): string | null => {
  const v = env.VERCEL_GIT_COMMIT_SHA?.trim().toLowerCase();
  return v && /^[0-9a-f]{7,64}$/.test(v) ? v : null;
};
