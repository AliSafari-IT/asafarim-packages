/** What the forms and the pages share: links that carry the return path, messages, loading from the app's routes. */
import { type ReactNode, useCallback, useEffect, useRef, useState } from "react";

import { ApiError, get } from "./client.ts";
import { safeReturnPath } from "./paths.ts";
import type { UiLocale } from "./strings.ts";

export const go = (_user: unknown, returnTo: string) => {
  window.location.assign(safeReturnPath(returnTo));
};

/** The form's link, with the place to return to in its query. A link that already names one is left alone. */
export function withReturn(href: string, returnTo: string | undefined): string {
  const to = safeReturnPath(returnTo);
  if (to === "/" || /[?&]returnTo=/.test(href)) return href;
  const [, path = "", hash = ""] = /^([^#]*)(#.*)?$/.exec(href) ?? [];
  return `${path}${path.includes("?") ? "&" : "?"}returnTo=${encodeURIComponent(to)}${hash}`;
}

export const asError = (err: unknown) => (err instanceof ApiError ? err : new ApiError("other", 0));

export function Message({ kind, children }: { kind: "error" | "info"; children: ReactNode }) {
  return (
    <p className={`app-auth-message app-auth-${kind}`} role={kind === "error" ? "alert" : "status"}>
      {children}
    </p>
  );
}

/** This page, to come back to after signing in. Only in a browser. */
export const here = () => `${window.location.pathname}${window.location.search}`;

export type LoadState = "loading" | "ready" | "failed" | "signed_out";

/**
 * Reads one of the app's GET routes. Only the newest request may change what is shown; starting one, or leaving the
 * page, drops the one before. `parse` returns null for an answer of another shape, which counts as a failure.
 * `parse` must be a stable function.
 */
export function useResource<R>(basePath: string, route: string, parse: (body: Record<string, unknown>) => R | null) {
  const [data, setData] = useState<R | null>(null);
  const [state, setState] = useState<LoadState>("loading");
  const current = useRef<AbortController | null>(null);

  const signedOut = useCallback(() => {
    current.current?.abort();
    setData(null);
    setState("signed_out");
  }, []);
  const load = useCallback(async () => {
    current.current?.abort();
    const mine = (current.current = new AbortController());
    setState("loading");
    try {
      const parsed = parse(await get<Record<string, unknown>>(basePath, route, mine.signal));
      if (mine.signal.aborted) return;
      if (parsed === null) throw new ApiError("other", 200);
      setData(parsed);
      setState("ready");
    } catch (err) {
      if (mine.signal.aborted) return;
      if (asError(err).status === 401) signedOut();
      else setState("failed");
    }
  }, [basePath, route, parse, signedOut]);
  useEffect(() => {
    void load();
    return () => current.current?.abort();
  }, [load]);

  return { data, state, load, signedOut };
}

export const moment = (locale: UiLocale, iso: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short" }).format(new Date(iso));
