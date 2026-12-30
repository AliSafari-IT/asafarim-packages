"use client";
/** The person's own open sessions and recent activity. */
import { type ReactNode, useState } from "react";

import { ApiError, post } from "./client.ts";
import { S, type SecurityStrings } from "./security-strings.ts";
import { T, type UiLocale } from "./strings.ts";
import { type LoadState, Message, asError, here, moment, useResource, withReturn } from "./ui.tsx";

export interface SessionItem {
  /** What the server calls it. Not the session's token or anything made from it. */
  id: string;
  current: boolean;
  method: "code" | "passkey";
  signedInAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

const parseSessions = ({ sessions: v }: Record<string, unknown>): SessionItem[] | null =>
  Array.isArray(v) && v.every((s: Partial<SessionItem> | null) => typeof s?.id === "string" && !!s.lastSeenAt)
    ? (v as SessionItem[])
    : null;

/** Loading, failed and signed out, the same for each list. Null when there is something to show. */
function pending(o: {
  state: LoadState;
  has: boolean;
  locale: UiLocale;
  loading: string;
  failed: string;
  retry: () => void;
  signInHref?: string;
}): ReactNode {
  if (o.state === "signed_out")
    return (
      <>
        <Message kind="error">{T[o.locale].errors.signed_out}</Message>
        <a className="app-auth-signin-link" href={withReturn(o.signInHref ?? "/login", here())}>
          {T[o.locale].signIn}
        </a>
      </>
    );
  if (o.state === "failed")
    return (
      <>
        <Message kind="error">{o.failed}</Message>
        <button className="app-auth-button app-auth-retry" type="button" onClick={o.retry}>
          {T[o.locale].retry}
        </button>
      </>
    );
  return o.has ? null : <Message kind="info">{o.loading}</Message>;
}

interface Props {
  basePath?: string;
  locale?: UiLocale;
  signInHref?: string;
}

/** The person's open sessions; each other one can be ended. This one ends with `<SignOut />`. */
export function Sessions(props: Props & { onChange?: () => void }) {
  const locale = props.locale ?? "en";
  const s = S[locale];
  const basePath = props.basePath ?? "/api/auth";
  const { data, state, load, signedOut } = useResource(basePath, "/sessions", parseSessions);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  const end = async (route: string, body: object) => {
    setBusy(true);
    setFailed(false);
    try {
      await post(basePath, route, body).catch((err: unknown) => {
        // Not found: it had ended already, which is what was asked for.
        if (!(err instanceof ApiError && err.status === 404)) throw err;
      });
      await load();
      props.onChange?.();
    } catch (err) {
      if (asError(err).status === 401) signedOut();
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  };

  const others = data?.filter((x) => !x.current) ?? [];
  return (
    <section className="app-auth app-auth-sessions" aria-busy={state === "loading" || undefined}>
      <h2 className="app-auth-title">{s.sessions}</h2>
      {failed && <Message kind="error">{s.endFailed}</Message>}
      {pending({
        state,
        has: data !== null,
        locale,
        loading: s.sessionsLoading,
        failed: s.sessionsFailed,
        retry: () => void load(),
        signInHref: props.signInHref,
      })}
      {data && (
        <ul className="app-auth-list">
          {data.map((x) => (
            <li key={x.id} className="app-auth-item">
              <div className="app-auth-item-name">
                {x.current ? s.current : x.method === "passkey" ? s.byPasskey : s.byCode}
                <span className="app-auth-item-detail">
                  {x.current && `${x.method === "passkey" ? s.byPasskey : s.byCode}. `}
                  {(x.current ? s.since : s.lastSeen).replace(
                    "{time}",
                    moment(locale, x.current ? x.signedInAt : x.lastSeenAt),
                  )}
                </span>
              </div>
              {!x.current && (
                <button
                  className="app-auth-button app-auth-danger"
                  type="button"
                  disabled={busy}
                  onClick={() => void end("/sessions/revoke", { id: x.id })}
                >
                  {s.end}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      {others.length > 1 && (
        <button
          className="app-auth-button"
          type="button"
          disabled={busy}
          onClick={() => void end("/sessions/revoke-others", {})}
        >
          {s.endOthers}
        </button>
      )}
    </section>
  );
}

type ActivityItem = { type: keyof SecurityStrings["acts"]; at: string };

const parseActivity = ({ activity: v }: Record<string, unknown>): ActivityItem[] | null =>
  Array.isArray(v)
    ? // A newer server may know more kinds than this page has words for.
      v.filter(
        (a: Partial<ActivityItem> | null): a is ActivityItem => !!a?.at && Object.hasOwn(S.en.acts, a.type ?? ""),
      )
    : null;

/** What happened lately with the person's sign-in: up to 20 entries, for as long as the app keeps its audit. */
export function Activity(props: Props) {
  const locale = props.locale ?? "en";
  const s = S[locale];
  const { data, state, load } = useResource(props.basePath ?? "/api/auth", "/activity", parseActivity);
  return (
    <section className="app-auth app-auth-activity" aria-busy={state === "loading" || undefined}>
      <h2 className="app-auth-title">{s.activity}</h2>
      {pending({
        state,
        has: data !== null,
        locale,
        loading: s.activityLoading,
        failed: s.activityFailed,
        retry: () => void load(),
        signInHref: props.signInHref,
      })}
      {data?.length === 0 && <p className="app-auth-empty">{s.activityNone}</p>}
      {data && data.length > 0 && (
        <>
          <ul className="app-auth-list">
            {data.map((a, i) => (
              <li key={`${a.at}-${i}`} className="app-auth-item">
                <span className="app-auth-item-name">{s.acts[a.type]}</span>
                <time className="app-auth-item-detail" dateTime={a.at}>
                  {moment(locale, a.at)}
                </time>
              </li>
            ))}
          </ul>
          <p className="app-auth-hint">{s.activityHelp}</p>
        </>
      )}
    </section>
  );
}
