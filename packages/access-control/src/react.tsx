"use client";
/**
 * `@asafarim/access-control/react`: shows what is open and lets people ask for access. Every part has an `access-…`
 * class; `styles.css` is an optional look.
 *
 * This only decides what a page shows. Anyone can change what runs in their browser, so the server has to check every
 * action again with the guard.
 */
import {
  Fragment,
  type FormEvent,
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import type { ActivationStatus, DenialReason, QuotaRule } from "./policy.ts";

export interface ActionState {
  allowed: boolean;
  reason?: DenialReason;
  quota?: { name: string; used?: number; limit?: number; resetsAt?: string };
}

interface Snapshot {
  signedIn: boolean;
  status: ActivationStatus;
  actions: Record<string, ActionState>;
}

export interface AccessState {
  loading: boolean;
  signedIn: boolean;
  status: ActivationStatus;
  /** A name the server did not answer is refused. */
  action(name: string): ActionState;
  refresh(): Promise<void>;
  requestAccess(message?: string): Promise<void>;
}

export const DEFAULT_LABELS = {
  loading: "Loading…",
  failed: "Something went wrong. Try again.",
  reasons: {
    anonymous: "Sign in to use this.",
    account_suspended: "Your account is suspended.",
    activation_required: "This needs approval. You can ask for access.",
    activation_pending: "Your request is waiting for approval.",
    activation_rejected: "Your request was not approved.",
    activation_revoked: "Your access was withdrawn.",
    permission_missing: "Your account does not have permission for this.",
    profile_incomplete: "Complete your profile first.",
    quota_exhausted: "The limit is reached.",
    unavailable: "This is not available right now.",
  } satisfies Record<DenialReason, string> as Record<DenialReason, string>,
  message: "Why do you want access? (optional)",
  request: "Ask for access",
  statuses: {
    none: "New",
    pending: "Waiting",
    approved: "Approved",
    rejected: "Rejected",
    suspended: "Suspended",
    revoked: "Withdrawn",
  } satisfies Record<ActivationStatus, string> as Record<ActivationStatus, string>,
  person: "Person",
  status: "Status",
  note: "Message",
  reason: "Reason (optional)",
  approve: "Approve",
  reject: "Reject",
  suspend: "Suspend",
  revoke: "Withdraw access",
  changed: "Somebody else changed this person. The list is up to date again.",
  ownAccount: "You cannot change your own access.",
  empty: "Nobody here.",
  previous: "Previous",
  next: "Next",
  retry: "Try again",
  /** `AccessDashboard`. */
  yourAccess: "Your access",
  yourActions: "What you can do",
  yourUsage: "Your usage",
  available: "Available",
  noQuotas: "There are no limits on what you use.",
  periods: {
    hour: "this hour",
    day: "today",
    month: "this month",
    total: "in total",
    active: "running now",
  } satisfies Record<QuotaRule["period"], string> as Record<QuotaRule["period"], string>,
  /** `{used}`, `{limit}`, `{period}` and `{time}` are filled in. */
  usage: "{used} of {limit} used {period}",
  resets: "Starts again {time}",
  /** `ManageAccess`. `{person}` and `{status}` are filled in. */
  saved: "{person}: {status}",
  details: "Details",
  history: "History",
  noHistory: "No changes yet.",
  system: "System",
  limit: "Limit",
  saveLimit: "Save limit",
  defaultLimit: "Use the default",
  limitSaved: "The limit is saved.",
  invalidLimit: "Enter a whole number, 0 or more.",
};
export type Labels = typeof DEFAULT_LABELS;
/** Any part of the texts, for another language or wording. */
export type LabelOverrides = Partial<Omit<Labels, "reasons" | "statuses" | "periods">> & {
  reasons?: Partial<Labels["reasons"]>;
  statuses?: Partial<Labels["statuses"]>;
  periods?: Partial<Labels["periods"]>;
};

const merge = (labels: LabelOverrides = {}): Labels => ({
  ...DEFAULT_LABELS,
  ...labels,
  reasons: { ...DEFAULT_LABELS.reasons, ...labels.reasons },
  statuses: { ...DEFAULT_LABELS.statuses, ...labels.statuses },
  periods: { ...DEFAULT_LABELS.periods, ...labels.periods },
});

interface Context {
  basePath: string;
  labels: Labels;
  access: AccessState;
  /** The last answer of the server; a new object after every refresh. */
  snapshot: Snapshot | null;
}
/** `{name}` in a label, from `values`. */
const fill = (text: string, values: Record<string, string>) =>
  text.replace(/\{(\w+)\}/g, (all, name: string) => (Object.hasOwn(values, name) ? values[name]! : all));
/** In the language of the page. */
const when = (iso: string) =>
  new Date(iso).toLocaleString(document.documentElement.lang || undefined, { dateStyle: "medium", timeStyle: "short" });

const AccessContext = createContext<Context | null>(null);

function useAccessContext(): Context {
  const context = useContext(AccessContext);
  if (!context) throw new Error("Put <AccessProvider> around this component");
  return context;
}

async function call<T>(url: string, body?: unknown): Promise<{ status: number; data: T }> {
  const response = await fetch(url, {
    credentials: "same-origin",
    ...(body === undefined
      ? {}
      : { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  });
  return { status: response.status, data: (await response.json()) as T };
}

export function AccessProvider(props: {
  /** Where `createAccessHandler` lives. Default `/api/access`. */
  basePath?: string;
  labels?: LabelOverrides;
  children: ReactNode;
}) {
  const { basePath = "/api/access", labels, children } = props;
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const { status, data } = await call<Snapshot>(`${basePath}/me`);
      setSnapshot(status === 200 ? data : null);
    } catch {
      setSnapshot(null);
    } finally {
      setLoading(false);
    }
  }, [basePath]);

  useEffect(() => void refresh(), [refresh]);

  const value = useMemo<Context>(
    () => ({
      basePath,
      labels: merge(labels),
      snapshot,
      access: {
        loading,
        signedIn: snapshot?.signedIn ?? false,
        status: snapshot?.status ?? "none",
        action: (name) =>
          snapshot && Object.hasOwn(snapshot.actions, name)
            ? snapshot.actions[name]!
            : { allowed: false, reason: "unavailable" },
        refresh,
        async requestAccess(message) {
          const { status } = await call(`${basePath}/request`, message ? { message } : {});
          if (status !== 200) throw new Error("request failed");
          await refresh();
        },
      },
    }),
    [basePath, labels, loading, snapshot, refresh],
  );
  return <AccessContext.Provider value={value}>{children}</AccessContext.Provider>;
}

export function useAccess(): AccessState {
  return useAccessContext().access;
}

/** Shows its children when the action is open, else why it is not. The server still has to check the action. */
export function ProtectedAction(props: {
  action: string;
  children: ReactNode;
  /** Instead of the default text and the request form. */
  fallback?: (state: ActionState) => ReactNode;
}) {
  const { access, labels } = useAccessContext();
  if (access.loading) return <span className="access-loading">{labels.loading}</span>;
  const state = access.action(props.action);
  if (state.allowed) return <>{props.children}</>;
  if (props.fallback) return <>{props.fallback(state)}</>;
  return (
    <div className="access-denied">
      <p>{labels.reasons[state.reason ?? "unavailable"]}</p>
      {state.reason === "activation_required" && <RequestAccess />}
    </div>
  );
}

export function RequestAccess() {
  const { access, labels } = useAccessContext();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const message = String(new FormData(event.currentTarget).get("message") ?? "");
    setBusy(true);
    setFailed(false);
    try {
      await access.requestAccess(message);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="access-request" onSubmit={(event) => void submit(event)}>
      <label>
        {labels.message}
        <textarea name="message" maxLength={1000} />
      </label>
      <button type="submit" disabled={busy}>
        {labels.request}
      </button>
      {failed && <p role="alert">{labels.failed}</p>}
    </form>
  );
}

/** How a quota is called and written. Without it, people see its name in the policy and the bare number. */
export interface QuotaText {
  label?: string;
  /** For example money: `(n) => euro.format(n / 1_000_000)`. */
  format?(amount: number): string;
}
export type QuotaTexts = Record<string, QuotaText>;

interface Usage {
  name: string;
  period: QuotaRule["period"];
  used: number;
  limit: number;
  resetsAt?: string;
}

const quotaText = (texts: QuotaTexts | undefined, name: string) => {
  const text = texts && Object.hasOwn(texts, name) ? texts[name]! : {};
  return { label: text.label ?? name, format: text.format ?? String };
};

function UsageBar({ quota, texts }: { quota: Usage; texts?: QuotaTexts | undefined }) {
  const { labels } = useAccessContext();
  const { label, format } = quotaText(texts, quota.name);
  const full = quota.used >= quota.limit;
  return (
    <div className="access-quota" data-full={full || undefined}>
      <strong>{label}</strong>
      <span>
        {fill(labels.usage, {
          used: format(quota.used),
          limit: format(quota.limit),
          period: labels.periods[quota.period],
        })}
      </span>
      {/* The text above says the same, so a screen reader can skip the bar. */}
      <progress
        aria-hidden="true"
        max={Math.max(quota.limit, 1)}
        value={full ? Math.max(quota.limit, 1) : quota.used}
      />
      {quota.resetsAt && <small>{fill(labels.resets, { time: when(quota.resetsAt) })}</small>}
      {full && <span className="access-full">{labels.reasons.quota_exhausted}</span>}
    </div>
  );
}

/**
 * For the person: where the request stands, which actions are open and why the others are not, and how much of each
 * personal limit is used.
 */
export function AccessDashboard(props: {
  /** The actions to show, by their name in the policy, with the words for people. */
  actions: Record<string, string>;
  quotas?: QuotaTexts;
}) {
  const { access, basePath, labels, snapshot } = useAccessContext();
  const [usage, setUsage] = useState<Usage[] | "failed" | null>(null);
  const { loading, signedIn, status, refresh } = access;

  const load = useCallback(async () => {
    try {
      const answer = await call<{ quotas: Usage[] }>(`${basePath}/usage`);
      setUsage(answer.status === 200 ? answer.data.quotas : "failed");
    } catch {
      setUsage("failed");
    }
  }, [basePath]);
  // Again after every refresh, so that the bars follow what the person just did.
  useEffect(() => {
    if (signedIn) void load();
  }, [signedIn, load, snapshot]);

  if (loading) return <p className="access-loading">{labels.loading}</p>;
  if (!signedIn) {
    // No answer is not the same as "nobody is signed in".
    const offline = snapshot === null;
    return (
      <div className="access-dashboard">
        <p role={offline ? "alert" : undefined}>{offline ? labels.failed : labels.reasons.anonymous}</p>
        {offline && (
          <button type="button" onClick={() => void refresh()}>
            {labels.retry}
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="access-dashboard">
      <section>
        <h2>{labels.yourAccess}</h2>
        <p className="access-status" data-status={status}>
          {status === "approved"
            ? labels.statuses.approved
            : labels.reasons[
                (
                  {
                    none: "activation_required",
                    pending: "activation_pending",
                    rejected: "activation_rejected",
                    suspended: "account_suspended",
                    revoked: "activation_revoked",
                  } as const
                )[status]
              ]}
        </p>
        {status === "none" && <RequestAccess />}
      </section>
      <section>
        <h2>{labels.yourActions}</h2>
        <ul className="access-actions">
          {Object.entries(props.actions).map(([name, label]) => {
            const state = access.action(name);
            return (
              <li key={name} data-allowed={state.allowed}>
                <strong>{label}</strong>
                <span>{state.allowed ? labels.available : labels.reasons[state.reason ?? "unavailable"]}</span>
              </li>
            );
          })}
        </ul>
      </section>
      <section>
        <h2>{labels.yourUsage}</h2>
        {usage === null ? (
          <p className="access-loading">{labels.loading}</p>
        ) : usage === "failed" ? (
          <>
            <p role="alert">{labels.failed}</p>
            <button type="button" onClick={() => void load()}>
              {labels.retry}
            </button>
          </>
        ) : usage.length === 0 ? (
          <p>{labels.noQuotas}</p>
        ) : (
          usage.map((quota) => <UsageBar key={quota.name} quota={quota} texts={props.quotas} />)
        )}
      </section>
    </div>
  );
}

interface Person {
  userId: string;
  name: string | null;
  status: ActivationStatus;
  message: string | null;
}

const STEPS: Record<ActivationStatus, readonly ("approve" | "reject" | "suspend" | "revoke")[]> = {
  none: ["approve"],
  pending: ["approve", "reject", "suspend"],
  approved: ["suspend", "revoke"],
  rejected: ["approve", "suspend"],
  suspended: ["approve", "revoke"],
  revoked: ["approve", "suspend"],
};
const TARGET = { approve: "approved", reject: "rejected", suspend: "suspended", revoke: "revoked" } as const;
const PAGE = 50;

interface Change {
  to: ActivationStatus;
  actorId: string;
  actorName: string | null;
  reason: string | null;
  at: string;
}

/** What happened to one person before, and the limits that hold for them. */
function PersonDetails({ userId, texts }: { userId: string; texts?: QuotaTexts | undefined }) {
  const { basePath, labels } = useAccessContext();
  const [data, setData] = useState<{ history: Change[]; quotas: Usage[] } | "failed" | null>(null);
  const [notice, setNotice] = useState<{ text: string; failed: boolean } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const of = `?${new URLSearchParams({ userId })}`;
    try {
      const [history, usage] = await Promise.all([
        call<{ history: Change[] }>(`${basePath}/admin/history${of}`),
        call<{ quotas: Usage[] }>(`${basePath}/admin/usage${of}`),
      ]);
      if (history.status !== 200 || usage.status !== 200) throw new Error("details failed");
      setData({ history: history.data.history, quotas: usage.data.quotas });
    } catch {
      setData("failed");
    }
  }, [basePath, userId]);
  useEffect(() => void load(), [load]);

  async function setLimit(quota: string, limit: number | null) {
    if (limit !== null && (!Number.isSafeInteger(limit) || limit < 0))
      return setNotice({ text: labels.invalidLimit, failed: true });
    setBusy(true);
    setNotice(null);
    try {
      const { status } = await call(`${basePath}/admin/limit`, { userId, quota, limit });
      if (status !== 200) throw new Error("limit failed");
      await load();
      setNotice({ text: labels.limitSaved, failed: false });
    } catch {
      setNotice({ text: labels.failed, failed: true });
    } finally {
      setBusy(false);
    }
  }

  if (data === null) return <p className="access-loading">{labels.loading}</p>;
  if (data === "failed")
    return (
      <>
        <p role="alert">{labels.failed}</p>
        <button type="button" onClick={() => void load()}>
          {labels.retry}
        </button>
      </>
    );
  return (
    <div className="access-details">
      {notice && <p role={notice.failed ? "alert" : "status"}>{notice.text}</p>}
      {data.quotas.map((quota) => {
        const { label } = quotaText(texts, quota.name);
        return (
          <form
            key={`${quota.name} ${quota.limit}`}
            noValidate
            onSubmit={(event) => {
              event.preventDefault();
              const value = String(new FormData(event.currentTarget).get("limit")).trim();
              void setLimit(quota.name, value === "" ? NaN : Number(value));
            }}
          >
            <UsageBar quota={quota} texts={texts} />
            <label>
              {labels.limit}
              <input
                name="limit"
                type="number"
                min={0}
                step={1}
                aria-label={`${labels.limit}: ${label}`}
                defaultValue={quota.limit}
              />
            </label>
            <button type="submit" disabled={busy}>
              {labels.saveLimit}
            </button>
            <button type="button" disabled={busy} onClick={() => void setLimit(quota.name, null)}>
              {labels.defaultLimit}
            </button>
          </form>
        );
      })}
      <h3>{labels.history}</h3>
      {data.history.length === 0 ? (
        <p>{labels.noHistory}</p>
      ) : (
        <ol className="access-history">
          {data.history.map((h, i) => (
            <li key={i}>
              <strong>{labels.statuses[h.to]}</strong> <time dateTime={h.at}>{when(h.at)}</time>{" "}
              <span>{h.actorName ?? (h.actorId === "system" ? labels.system : h.actorId)}</span>
              {h.reason && <p>{h.reason}</p>}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/**
 * The list for an administrator: who is waiting, and approve, reject, suspend or withdraw. `Details` opens the history
 * and the limits of one person.
 */
export function ManageAccess(props: { initialStatus?: ActivationStatus; quotas?: QuotaTexts }) {
  const { basePath, labels } = useAccessContext();
  const [status, setStatus] = useState<ActivationStatus>(props.initialStatus ?? "pending");
  const [offset, setOffset] = useState(0);
  const [people, setPeople] = useState<Person[] | "failed" | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [open, setOpen] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [reasons, setReasons] = useState<Record<string, string>>({});
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const query = new URLSearchParams({ status, offset: String(offset) });
    const answer = await call<{ people: Person[] }>(`${basePath}/admin/people?${query}`);
    if (answer.status !== 200) throw new Error("list failed");
    return answer.data.people;
  }, [basePath, status, offset]);

  useEffect(() => {
    let current = true;
    setPeople(null);
    setOpen(null);
    load().then(
      (list) => current && setPeople(list),
      () => current && setPeople("failed"),
    );
    return () => {
      current = false;
    };
  }, [load, attempt]);

  async function step(person: Person, name: keyof typeof TARGET) {
    setBusy(true);
    setNotice(null);
    setDone(null);
    try {
      const reason = reasons[person.userId]?.trim();
      const answer = await call<{ error?: string }>(`${basePath}/admin/status`, {
        userId: person.userId,
        to: TARGET[name],
        expected: person.status,
        ...(reason ? { reason } : {}),
      });
      if (answer.status !== 200)
        setNotice(
          answer.data.error === "own_account"
            ? labels.ownAccount
            : answer.data.error === "status_changed"
              ? labels.changed
              : labels.failed,
        );
      else {
        setReasons(({ [person.userId]: _sent, ...others }) => others);
        setDone(fill(labels.saved, { person: person.name ?? person.userId, status: labels.statuses[TARGET[name]] }));
      }
      setPeople(await load());
    } catch {
      setNotice(labels.failed);
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="access-manage">
      <label>
        {labels.status}
        <select
          value={status}
          onChange={(event) => {
            setOffset(0);
            setNotice(null);
            setDone(null);
            setStatus(event.target.value as ActivationStatus);
          }}
        >
          {(["pending", "approved", "rejected", "suspended", "revoked"] as const).map((s) => (
            <option key={s} value={s}>
              {labels.statuses[s]}
            </option>
          ))}
        </select>
      </label>
      {notice && <p role="alert">{notice}</p>}
      {/* Always in the page, so that a screen reader hears the change. */}
      <p role="status" className="access-done">
        {done}
      </p>
      {people === "failed" ? (
        <>
          <p role="alert">{labels.failed}</p>
          <button type="button" onClick={() => setAttempt(attempt + 1)}>
            {labels.retry}
          </button>
        </>
      ) : people === null ? (
        <p className="access-loading">{labels.loading}</p>
      ) : people.length === 0 ? (
        <p>{labels.empty}</p>
      ) : (
        // Roles in full: without them the narrow layout of styles.css is no table for a screen reader.
        <table role="table">
          <thead role="rowgroup">
            <tr role="row">
              <th scope="col" role="columnheader">
                {labels.person}
              </th>
              <th scope="col" role="columnheader">
                {labels.note}
              </th>
              <th scope="col" role="columnheader">
                {labels.reason}
              </th>
              <th scope="col" role="columnheader">
                {labels.status}
              </th>
            </tr>
          </thead>
          <tbody role="rowgroup">
            {people.map((person) => (
              <Fragment key={person.userId}>
                <tr role="row">
                  <th scope="row" role="rowheader">
                    {person.name ?? person.userId}
                  </th>
                  <td role="cell">{person.message}</td>
                  <td role="cell">
                    <input
                      aria-label={`${labels.reason}: ${person.name ?? person.userId}`}
                      placeholder={labels.reason}
                      maxLength={1000}
                      value={reasons[person.userId] ?? ""}
                      onChange={(event) => setReasons({ ...reasons, [person.userId]: event.target.value })}
                    />
                  </td>
                  <td role="cell">
                    {STEPS[person.status].map((name) => (
                      <button key={name} type="button" disabled={busy} onClick={() => void step(person, name)}>
                        {labels[name]}
                      </button>
                    ))}
                    <button
                      type="button"
                      aria-expanded={open === person.userId}
                      aria-label={`${labels.details}: ${person.name ?? person.userId}`}
                      onClick={() => setOpen(open === person.userId ? null : person.userId)}
                    >
                      {labels.details}
                    </button>
                  </td>
                </tr>
                {open === person.userId && (
                  <tr role="row">
                    <td colSpan={4} role="cell">
                      <PersonDetails userId={person.userId} texts={props.quotas} />
                    </td>
                  </tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
      )}
      {offset > 0 && (
        <button type="button" onClick={() => setOffset(offset - PAGE)}>
          {labels.previous}
        </button>
      )}
      {people !== "failed" && people?.length === PAGE && (
        <button type="button" onClick={() => setOffset(offset + PAGE)}>
          {labels.next}
        </button>
      )}
    </section>
  );
}
