/** Which paths may be gone to after signing in. Used by the server and by the browser. */

/** A local path to return to after sign-in, or "/" when the value isn't one (no other origin, no `//host`). */
export function safeReturnPath(raw: unknown): string {
  if (typeof raw !== "string" || raw.length > 512) return "/";
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.includes("\\")) return "/";
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(raw)) return "/";
  try {
    const u = new URL(raw, "https://app.invalid");
    if (u.origin !== "https://app.invalid") return "/";
    const path = `${u.pathname}${u.search}${u.hash}`;
    // "/.//host" is only another origin once its dots are resolved.
    return path.startsWith("//") ? "/" : path;
  } catch {
    return "/";
  }
}
