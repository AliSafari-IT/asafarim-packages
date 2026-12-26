"use client";
/**
 * `@asafarim/access-control/react`: shows what is open and lets people ask for access. Unstyled; every element has an
 * `access-…` class.
 *
 * This only decides what a page shows. Anyone can change what runs in their browser, so the server has to check every
 * action again with the guard.
 */
import {
  type FormEvent,
  type ReactNode,
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";

import type { ActivationStatus, DenialReason } from "./policy.ts";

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
};
export type Labels = typeof DEFAULT_LABELS;
/** Any part of the texts, for another language or wording. */
export type LabelOverrides = Partial<Omit<Labels, "reasons" | "statuses">> & {
  reasons?: Partial<Labels["reasons"]>;
  statuses?: Partial<Labels["statuses"]>;
};

const merge = (labels: LabelOverrides = {}): Labels => ({
  ...DEFAULT_LABELS,
  ...labels,
  reasons: { ...DEFAULT_LABELS.reasons, ...labels.reasons },
  statuses: { ...DEFAULT_LABELS.statuses, ...labels.statuses },
});

interface Context {
  basePath: string;
  labels: Labels;
  access: AccessState;
}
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

/** The list for an administrator: who is waiting, and approve, reject, suspend or withdraw. */
export function ManageAccess(props: { initialStatus?: ActivationStatus }) {
  const { basePath, labels } = useAccessContext();
  const [status, setStatus] = useState<ActivationStatus>(props.initialStatus ?? "pending");
  const [offset, setOffset] = useState(0);
  const [people, setPeople] = useState<Person[] | null>(null);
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
    load().then(
      (list) => current && setPeople(list),
      () => {
        if (!current) return;
        setPeople([]);
        setNotice(labels.failed);
      },
    );
    return () => {
      current = false;
    };
  }, [load, labels.failed]);

  async function step(person: Person, name: keyof typeof TARGET) {
    setBusy(true);
    setNotice(null);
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
      {people === null ? (
        <p className="access-loading">{labels.loading}</p>
      ) : people.length === 0 ? (
        <p>{labels.empty}</p>
      ) : (
        <table>
          <thead>
            <tr>
              <th scope="col">{labels.person}</th>
              <th scope="col">{labels.note}</th>
              <th scope="col">{labels.reason}</th>
              <th scope="col">{labels.status}</th>
            </tr>
          </thead>
          <tbody>
            {people.map((person) => (
              <tr key={person.userId}>
                <th scope="row">{person.name ?? person.userId}</th>
                <td>{person.message}</td>
                <td>
                  <input
                    aria-label={`${labels.reason}: ${person.name ?? person.userId}`}
                    maxLength={1000}
                    value={reasons[person.userId] ?? ""}
                    onChange={(event) => setReasons({ ...reasons, [person.userId]: event.target.value })}
                  />
                </td>
                <td>
                  {STEPS[person.status].map((name) => (
                    <button key={name} type="button" disabled={busy} onClick={() => void step(person, name)}>
                      {labels[name]}
                    </button>
                  ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {offset > 0 && (
        <button type="button" onClick={() => setOffset(offset - PAGE)}>
          {labels.previous}
        </button>
      )}
      {people?.length === PAGE && (
        <button type="button" onClick={() => setOffset(offset + PAGE)}>
          {labels.next}
        </button>
      )}
    </section>
  );
}
