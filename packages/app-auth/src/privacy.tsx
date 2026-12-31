"use client";
/** Changing the address, downloading one's data, deleting the account. Each needs the server's own switch. */
import { type ReactNode, useEffect, useRef, useState } from "react";

import { ApiError, post } from "./client.ts";
import { V } from "./privacy-strings.ts";
import { type ErrorKey, T, type UiLocale } from "./strings.ts";
import { Message, Refusal, asError, say } from "./ui.tsx";

type Label = string | Partial<Record<UiLocale, string>>;
export interface Part {
  name: string;
  label: Label;
}
interface Step extends Part {
  kept?: Label;
}

interface Common {
  basePath?: string;
  locale?: UiLocale;
  /** `signIn: "passkey"` mode: a recent check is asked for here. */
  passkeyOnly?: boolean;
  signInHref?: string;
}

/** One request at a time, with its refusal. */
function useAction(props: Common) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);
  const running = useRef(false);
  /** `handled` returns true for a refusal that the caller shows itself. */
  const run = async (fn: () => Promise<void>, handled?: (err: ApiError) => boolean) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      const e = asError(err);
      if (!handled?.(e)) setError(e.key);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };
  const refusal: ReactNode = error && (
    <Refusal
      error={error}
      basePath={props.basePath ?? "/api/auth"}
      locale={props.locale ?? "en"}
      passkeyOnly={props.passkeyOnly}
      signInHref={props.signInHref}
      onConfirmed={() => setError(null)}
    />
  );
  return { busy, run, refusal, clear: () => setError(null) };
}

/** Needs `emailChange` on the server. `email`: the address now. */
export function ChangeEmail(props: Common & { email: string; onChanged?: (email: string) => void }) {
  const locale = props.locale ?? "en";
  const v = V[locale];
  const basePath = props.basePath ?? "/api/auth";
  const { busy, run, refusal, clear } = useAction(props);
  const [step, setStep] = useState<"email" | "code" | "done">("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (step === "code") field.current?.focus();
  }, [step]);

  return (
    <section className="app-auth app-auth-change-email">
      <h2 className="app-auth-title">{v.changeTitle}</h2>
      {refusal}
      {step === "done" && <Message kind="info">{v.changed.replace("{email}", () => email)}</Message>}
      {step === "email" && (
        <form
          className="app-auth-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              await post(basePath, "/email/change/start", { email, locale });
              setCode("");
              setStep("code");
            });
          }}
        >
          <p className="app-auth-hint">{v.changeHelp.replace("{email}", () => props.email)}</p>
          <label className="app-auth-label">
            {v.newEmail}
            <input
              className="app-auth-input"
              type="email"
              name="new-email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <button className="app-auth-button" type="submit" disabled={busy}>
            {v.sendCode}
          </button>
        </form>
      )}
      {step === "code" && (
        <form
          className="app-auth-form"
          onSubmit={(e) => {
            e.preventDefault();
            void run(async () => {
              const r = await post<{ email?: unknown }>(basePath, "/email/change/verify", { code, locale });
              if (typeof r.email !== "string") throw new ApiError("other", 200);
              setEmail(r.email);
              setStep("done");
              props.onChanged?.(r.email);
            });
          }}
        >
          <Message kind="info">{v.sentTo.replace("{email}", () => email.trim())}</Message>
          <label className="app-auth-label">
            {v.code}
            <input
              ref={field}
              className="app-auth-input app-auth-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9 ]{6,7}"
              maxLength={7}
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
            />
          </label>
          <button className="app-auth-button app-auth-primary" type="submit" disabled={busy}>
            {v.finish}
          </button>
          <button
            className="app-auth-button app-auth-link"
            type="button"
            disabled={busy}
            onClick={() => {
              clear();
              setStep("email");
            }}
          >
            {v.cancel}
          </button>
        </form>
      )}
    </section>
  );
}

/** Needs `account.export` on the server. */
export function ExportData(props: Common & { parts?: readonly Part[]; fileName?: string }) {
  const locale = props.locale ?? "en";
  const v = V[locale];
  const { busy, run, refusal } = useAction(props);
  const [missing, setMissing] = useState<string[] | null>(null);
  const download = () =>
    run(async () => {
      setMissing(null);
      const r = await post<{ data?: unknown; incomplete?: unknown }>(props.basePath ?? "/api/auth", "/account/export");
      if (!r.data || !Array.isArray(r.incomplete)) throw new ApiError("other", 200);
      const url = URL.createObjectURL(new Blob([JSON.stringify(r, null, 2)], { type: "application/json" }));
      const a = document.createElement("a");
      a.href = url;
      a.download = props.fileName ?? "my-data.json";
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
      setMissing(
        (r.incomplete as string[]).map((name) => {
          const part = props.parts?.find((p) => p.name === name);
          return part ? say(part.label, locale) : name;
        }),
      );
    });
  return (
    <section className="app-auth app-auth-export">
      <h2 className="app-auth-title">{v.exportTitle}</h2>
      <p className="app-auth-hint">{v.exportHelp}</p>
      {refusal}
      {missing && missing.length === 0 && <Message kind="info">{v.exported}</Message>}
      {missing && missing.length > 0 && (
        <Message kind="error">{v.exportIncomplete.replace("{parts}", () => missing.join(", "))}</Message>
      )}
      <button className="app-auth-button" type="button" disabled={busy} onClick={() => void download()}>
        {v.exportButton}
      </button>
    </section>
  );
}

const steps = (v: unknown): Step[] => (Array.isArray(v) ? (v as Step[]) : []);

/** Needs `account.close` on the server. Asks the person to type their address first. */
export function CloseAccount(
  props: Common & { email: string; parts?: readonly Part[]; homeHref?: string; onClosed?: () => void },
) {
  const locale = props.locale ?? "en";
  const v = V[locale];
  const { busy, run, refusal, clear } = useAction(props);
  const [open, setOpen] = useState(false);
  const [confirm, setConfirm] = useState("");
  const [blocked, setBlocked] = useState<Label[] | null>(null);
  const [left, setLeft] = useState<Step[] | null>(null);
  const [closed, setClosed] = useState<Step[] | null>(null);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) field.current?.focus();
  }, [open]);

  const list = (labels: readonly Label[]) => (
    <ul className="app-auth-steps">
      {labels.map((l, i) => (
        <li key={i}>{say(l, locale)}</li>
      ))}
    </ul>
  );

  if (closed) {
    const kept = closed.flatMap((s) => (s.kept ? [s.kept] : []));
    return (
      <section className="app-auth app-auth-close">
        <Message kind="info">{v.closed}</Message>
        {kept.length > 0 && (
          <>
            <p>{v.kept}</p>
            {list(kept)}
          </>
        )}
        <a href={props.homeHref ?? "/"}>{v.home}</a>
      </section>
    );
  }

  const close = () =>
    run(
      async () => {
        setBlocked(null);
        setLeft(null);
        const r = await post<{ done?: unknown }>(props.basePath ?? "/api/auth", "/account/close", { confirm });
        setClosed(steps(r.done));
        props.onClosed?.();
      },
      (err) => {
        if (err.body.error === "close_blocked") setBlocked(steps(err.body.reasons).map((r) => reasonOf(r)));
        else if (err.body.error === "close_incomplete") setLeft(steps(err.body.failed));
        else return false;
        return true;
      },
    );

  return (
    <section className="app-auth app-auth-close">
      <h2 className="app-auth-title">{v.closeTitle}</h2>
      <p>{v.closeHelp}</p>
      {props.parts && props.parts.length > 0 && (
        <>
          <p>{v.closeParts}</p>
          {list(props.parts.map((p) => p.label))}
        </>
      )}
      {!open && (
        <button className="app-auth-button app-auth-danger" type="button" onClick={() => setOpen(true)}>
          {v.closeStart}
        </button>
      )}
      {open && (
        <form
          className="app-auth-form"
          onSubmit={(e) => {
            e.preventDefault();
            void close();
          }}
        >
          <label className="app-auth-label">
            <span>{v.closeConfirm.replace("{email}", () => props.email)}</span>
            <input
              ref={field}
              className="app-auth-input"
              name="confirm-email"
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
            />
          </label>
          {refusal}
          {blocked && (
            <div role="alert">
              <p className="app-auth-message app-auth-error">{v.closeBlocked}</p>
              {list(blocked)}
            </div>
          )}
          {left && (
            <div role="alert">
              <p className="app-auth-message app-auth-error">{v.closeIncomplete}</p>
              <p>{v.closeLeft}</p>
              {list(left.map((s) => s.label))}
            </div>
          )}
          <div className="app-auth-actions">
            <button className="app-auth-button app-auth-danger" type="submit" disabled={busy}>
              {v.closeButton}
            </button>
            <button
              className="app-auth-button"
              type="button"
              disabled={busy}
              onClick={() => {
                clear();
                setBlocked(null);
                setLeft(null);
                setConfirm("");
                setOpen(false);
              }}
            >
              {T[locale].cancel}
            </button>
          </div>
        </form>
      )}
    </section>
  );
}

const reasonOf = (r: Step & { reason?: Label }): Label => r.reason ?? r.name;
