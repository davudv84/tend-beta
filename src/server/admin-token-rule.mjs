/**
 * Why an admin token is not acceptable, or undefined. The token is the only thing standing between the internet and every approval, so a production
 * build refuses a weak one: at least 32 characters with real variety (a random 24-byte base64 token has about 20 distinct characters; "aaaa…",
 * "password1234…" or a repeated short word has few). Development and tests keep the old 24-character floor so local setups do not change.
 */
/** @param {string} t @param {boolean} [production] @returns {string | undefined} */
export function adminTokenProblem(t, production = process.env.NODE_ENV === "production") {
  if (t.length < 24) return "shorter than 24 characters";
  if (!production) return undefined;
  if (t.length < 32) return "shorter than 32 characters";
  if (new Set(t).size < 14) return "too little variety (fewer than 14 distinct characters)";
  if (/^(.{1,8})\1+.{0,7}$/.test(t)) return "a repeated pattern";
  return undefined;
}
