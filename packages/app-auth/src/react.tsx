"use client";
/**
 * `@asafarim/app-auth/react`: the sign-in, registration and passkey UI. Unstyled: every element carries an
 * `app-auth-…` class so the app styles it in its own look. Talks only to the app's own `/api/auth/*` handlers.
 *
 *   <SignIn />                    e-mail code or passkey; a link to /register
 *   <SignIn passkeyOnly />        passkey; an e-mail code only to set up a first passkey (signIn "passkey" mode)
 *   <Register offerPasskey />     e-mail code; then, if asked, offers a passkey
 *   <Passkeys />                  list, add, rename, remove (on an account page)
 *   <ProfileForm />               name, picture, language, time zone and the app's own fields; `useProfile` for your own
 *   <Sessions />, <Activity />    where the person is signed in, and what happened lately
 *   <SignOut everywhere={false} />
 *   await confirmPasskey()        step-up: re-check a passkey before a sensitive action
 */
import { type FormEvent, useEffect, useRef, useState } from "react";
import { browserSupportsWebAuthn } from "@simplewebauthn/browser";

import { ApiError, addPasskey, confirmPasskey, passkeyCeremony, post, seconds } from "./client.ts";
import { safeReturnPath } from "./paths.ts";
import { type ErrorKey, type Strings, T, type UiLocale } from "./strings.ts";
import { Message, asError, go, here, useResource, withReturn } from "./ui.tsx";

export { confirmPasskey } from "./client.ts";
export { Avatar, ProfileForm, initials, useProfile } from "./profile-form.tsx";
export type { ProfileData, ProfileFormField, SaveState, UseProfile } from "./profile-form.tsx";
export { safeReturnPath } from "./paths.ts";
export { Activity, Sessions } from "./security.tsx";
export type { SessionItem } from "./security.tsx";
export type { UiLocale } from "./strings.ts";

export interface AuthUiProps {
  /** Default `/api/auth`. */
  basePath?: string;
  locale?: UiLocale;
  /**
   * A local path to go to after signing in. Default "/". The links between the sign-in and the registration form carry
   * it along as `?returnTo=…`; the page reads it back with `safeReturnPath`.
   */
  returnTo?: string;
  /** Called after signing in; the default navigates to `returnTo` on this same origin. */
  onSignedIn?: (user: { id: string; email: string }, returnTo: string) => void;
  /** Where the other form lives. Defaults `/register` and `/login`. `registerHref={null}`: no link to registration. */
  registerHref?: string | null;
  signInHref?: string;
  /**
   * `signIn: "passkey"` mode on the server: the passkey is the way in, an e-mail code only sets up a first passkey (then
   * the person adds one and signs in with it). No link to registration.
   */
  passkeyOnly?: boolean;
  /** `<Register />`: offer to add a passkey once the account exists, before going on. Default false. */
  offerPasskey?: boolean;
}

interface SignedIn {
  user: { id: string; email: string };
  returnTo: string;
  enrolment?: boolean;
}

/** Seconds until `until` (epoch ms), counted from the clock, so a tab that slept shows the right number. */
function useSecondsLeft(until: number | null): number {
  const [, tick] = useState(0);
  useEffect(() => {
    if (until === null) return;
    const id = setInterval(() => {
      tick((n) => n + 1);
      if (Date.now() >= until) clearInterval(id);
    }, 1000);
    return () => clearInterval(id);
  }, [until]);
  return until === null ? 0 : Math.max(0, Math.ceil((until - Date.now()) / 1000));
}

/** 0:42, 12:05 or 1:02:03. */
function clock(total: number): string {
  const two = (n: number) => String(n).padStart(2, "0");
  const [h, m, s] = [Math.floor(total / 3600), Math.floor(total / 60) % 60, total % 60];
  return h > 0 ? `${h}:${two(m)}:${two(s)}` : `${m}:${two(s)}`;
}

/** After these the code field is of no use: only a new code helps. */
const NEEDS_NEW_CODE: readonly ErrorKey[] = ["expired", "used", "too_many", "no_pending_code"];

function EmailCodeFlow({
  intent,
  props,
  onEnrolment,
  onBack,
}: {
  intent: "signin" | "register";
  props: AuthUiProps;
  onEnrolment?: () => void;
  onBack?: () => void;
}) {
  const t: Strings = T[props.locale ?? "en"];
  const basePath = props.basePath ?? "/api/auth";
  const returnTo = props.returnTo ?? "/";
  const done = props.onSignedIn ?? go;
  const [step, setStep] = useState<"email" | "code" | "offer">("email");
  const [signedIn, setSignedIn] = useState<SignedIn | null>(null);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);
  const [passkeys, setPasskeys] = useState(false);
  useEffect(() => setPasskeys(browserSupportsWebAuthn()), []);

  const address = email.trim().toLowerCase();
  /** The address whose code this browser holds, and whether that code can still be entered. */
  const [sent, setSent] = useState<{ address: string; spent: boolean } | null>(null);
  /** When the server takes the next request for this address. Another address may go ahead. */
  const [wait, setWait] = useState<{ address: string; until: number } | null>(null);
  const sendLeft = useSecondsLeft(wait?.address === address ? wait.until : null);
  const [verifyUntil, setVerifyUntil] = useState<number | null>(null);
  const verifyLeft = useSecondsLeft(verifyUntil);

  // Focus follows the step, but never on arrival at the page.
  const emailField = useRef<HTMLInputElement>(null);
  const codeField = useRef<HTMLInputElement>(null);
  const [focus, setFocus] = useState<{ on: "email" | "code" } | null>(null);
  useEffect(() => {
    const field = focus?.on === "code" ? codeField.current : focus ? emailField.current : null;
    field?.focus();
    field?.select();
  }, [focus]);

  // `disabled` only applies at the next render; this also stops a second click before it.
  const running = useRef(false);
  const run = async (fn: () => Promise<void>, failed?: (err: ApiError) => void) => {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      const e = asError(err);
      setError(e.key);
      failed?.(e);
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  const send = () => {
    if (sendLeft > 0) {
      // The same address again, after going back to change it: its code still works.
      if (step === "email" && sent?.address === address) {
        setError(null);
        setStep("code");
        setFocus({ on: "code" });
      }
      return;
    }
    const later = (after: number | null) => after !== null && setWait({ address, until: Date.now() + after * 1000 });
    void run(
      async () => {
        const r = await post<{ resendAfter?: unknown }>(basePath, "/email/start", {
          email,
          intent,
          locale: props.locale ?? "en",
        });
        later(seconds(r.resendAfter));
        setSent({ address, spent: false });
        setStep("code");
        setCode("");
        setFocus({ on: "code" });
      },
      (err) => {
        later(err.retryAfter);
        if (err.key === "invalid_email") setFocus({ on: "email" });
      },
    );
  };

  const verify = () => {
    if (verifyLeft > 0) return;
    void run(
      async () => {
        const r = await post<Partial<SignedIn>>(basePath, "/email/verify", { code, returnTo });
        if (r.enrolment) onEnrolment?.();
        else if (r.user && props.offerPasskey && intent === "register" && browserSupportsWebAuthn()) {
          setSignedIn({ user: r.user, returnTo: safeReturnPath(r.returnTo) });
          setStep("offer");
        } else if (r.user) done(r.user, safeReturnPath(r.returnTo));
        else throw new ApiError("other", 200);
      },
      (err) => {
        if (NEEDS_NEW_CODE.includes(err.key)) setSent({ address, spent: true });
        else if (err.key === "invalid_code") setFocus({ on: "code" });
        else if (err.retryAfter !== null) setVerifyUntil(Date.now() + err.retryAfter * 1000);
      },
    );
  };

  const passkey = () =>
    void run(async () => {
      const r = await passkeyCeremony<Partial<SignedIn>>(basePath, "login", { returnTo });
      if (!r.user) throw new ApiError("other", 200);
      done(r.user, safeReturnPath(r.returnTo));
    });

  const addNow = () =>
    void run(async () => {
      await addPasskey(basePath);
      if (signedIn) done(signedIn.user, signedIn.returnTo);
    });

  const submit = (action: () => void) => (e: FormEvent) => {
    e.preventDefault();
    action();
  };
  const spent = sent?.spent === true;
  // "Try again in a few minutes" is over when its countdown is.
  const waited = (wait !== null || verifyUntil !== null) && sendLeft === 0 && verifyLeft === 0;
  const shown = waited && (error === "rate_limited" || error === "mail_unavailable") ? null : error;
  const canEnterCode = sent?.address === address && !spent;
  // The number changes every second; a screen reader only hears it when the person goes to the button.
  const resendLabel = sendLeft > 0 ? `${t.resendIn} ${clock(sendLeft)}` : t.resend;

  if (step === "offer" && signedIn)
    return (
      <div className={`app-auth app-auth-${intent}`}>
        {error && <Message kind="error">{t.errors[error]}</Message>}
        <div className="app-auth-form">
          <Message kind="info">{t.addPasskeyNow}</Message>
          <button className="app-auth-button app-auth-primary" type="button" disabled={busy} onClick={addNow}>
            {t.addPasskey}
          </button>
          <button
            className="app-auth-button app-auth-link"
            type="button"
            disabled={busy}
            onClick={() => done(signedIn.user, signedIn.returnTo)}
          >
            {t.later}
          </button>
        </div>
      </div>
    );

  return (
    <div className={`app-auth app-auth-${intent}`}>
      {shown && <Message kind="error">{t.errors[shown]}</Message>}
      {step === "email" ? (
        <form className="app-auth-form" onSubmit={submit(send)}>
          <label className="app-auth-label">
            {t.email}
            <input
              ref={emailField}
              className="app-auth-input"
              type="email"
              name="email"
              autoComplete="username webauthn"
              required
              aria-invalid={error === "invalid_email" || undefined}
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </label>
          <button
            className="app-auth-button app-auth-primary"
            type="submit"
            disabled={busy || (sendLeft > 0 && !canEnterCode)}
          >
            {sendLeft > 0 && !canEnterCode ? `${t.tryAgainIn} ${clock(sendLeft)}` : t.sendCode}
          </button>
          {intent === "signin" && passkeys && !props.passkeyOnly && (
            <button className="app-auth-button app-auth-passkey" type="button" disabled={busy} onClick={passkey}>
              {t.usePasskey}
            </button>
          )}
          {onBack && (
            <button className="app-auth-button app-auth-link" type="button" disabled={busy} onClick={onBack}>
              {t.back}
            </button>
          )}
          {!props.passkeyOnly && !(intent === "signin" && props.registerHref === null) && (
            <p className="app-auth-switch">
              {intent === "signin" ? t.noAccount : t.haveAccount}{" "}
              <a
                href={withReturn(
                  intent === "signin" ? (props.registerHref ?? "/register") : (props.signInHref ?? "/login"),
                  returnTo,
                )}
              >
                {intent === "signin" ? t.register : t.signIn}
              </a>
            </p>
          )}
        </form>
      ) : (
        <form className="app-auth-form" onSubmit={submit(spent ? send : verify)}>
          <Message kind="info">{spent ? t.startAgain : intent === "register" ? t.sentRegister : t.sent}</Message>
          <p className="app-auth-address">
            {t.address} <strong>{email.trim()}</strong>
          </p>
          {spent ? (
            <button className="app-auth-button app-auth-primary" type="submit" disabled={busy || sendLeft > 0}>
              {resendLabel}
            </button>
          ) : (
            <>
              <label className="app-auth-label">
                {t.code}
                <input
                  ref={codeField}
                  className="app-auth-input app-auth-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="[0-9 ]{6,7}"
                  maxLength={7}
                  required
                  aria-invalid={error === "invalid_code" || undefined}
                  value={code}
                  onChange={(e) => setCode(e.target.value)}
                />
              </label>
              <button className="app-auth-button app-auth-primary" type="submit" disabled={busy || verifyLeft > 0}>
                {verifyLeft > 0 ? `${t.tryAgainIn} ${clock(verifyLeft)}` : t.verify}
              </button>
              <p className="app-auth-hint">{t.newestCode}</p>
              <button
                className="app-auth-button app-auth-link app-auth-resend"
                type="button"
                disabled={busy || sendLeft > 0}
                onClick={send}
              >
                {resendLabel}
              </button>
            </>
          )}
          <button
            className="app-auth-button app-auth-link"
            type="button"
            disabled={busy}
            onClick={() => {
              setStep("email");
              setError(null);
              setFocus({ on: "email" });
            }}
          >
            {t.otherAddress}
          </button>
        </form>
      )}
    </div>
  );
}

export function SignIn(props: AuthUiProps) {
  if (props.passkeyOnly) return <PasskeyOnlySignIn {...props} />;
  return <EmailCodeFlow intent="signin" props={props} />;
}

/**
 * `signIn: "passkey"` mode: the passkey is the way in. Someone without a passkey here asks for an e-mail code, which
 * opens an enrolment session; they add a passkey and then sign in with it.
 */
function PasskeyOnlySignIn(props: AuthUiProps) {
  const t: Strings = T[props.locale ?? "en"];
  const basePath = props.basePath ?? "/api/auth";
  const returnTo = props.returnTo ?? "/";
  const done = props.onSignedIn ?? go;
  const [step, setStep] = useState<"passkey" | "code" | "enrol" | "enrolled">("passkey");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorKey | null>(null);

  // Back on the page with an open enrolment session (a reload): go straight to adding the passkey.
  useEffect(() => {
    void fetch(`${basePath}/session`, { credentials: "same-origin" })
      .then((r) => (r.ok ? (r.json() as Promise<{ enrolment?: unknown }>) : null))
      .then((d) => {
        if (d?.enrolment) setStep("enrol");
      })
      .catch(() => {});
  }, [basePath]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(asError(err).key);
    } finally {
      setBusy(false);
    }
  };

  const signIn = () =>
    run(async () => {
      const r = await passkeyCeremony<Partial<SignedIn>>(basePath, "login", { returnTo });
      if (!r.user) throw new ApiError("other", 200);
      done(r.user, safeReturnPath(r.returnTo));
    });

  const enrol = () =>
    run(async () => {
      await addPasskey(basePath);
      setStep("enrolled");
    });

  if (step === "code")
    return (
      <EmailCodeFlow
        intent="signin"
        props={{ ...props, passkeyOnly: true }}
        onEnrolment={() => setStep("enrol")}
        onBack={() => setStep("passkey")}
      />
    );

  return (
    <div className="app-auth app-auth-signin app-auth-passkey-only">
      {error && <Message kind="error">{t.errors[error]}</Message>}
      {step === "enrol" ? (
        <div className="app-auth-form">
          <h2 className="app-auth-title">{t.enrolTitle}</h2>
          <Message kind="info">{t.enrolHelp}</Message>
          <button
            className="app-auth-button app-auth-primary"
            type="button"
            disabled={busy}
            onClick={() => void enrol()}
          >
            {t.addPasskey}
          </button>
        </div>
      ) : (
        <div className="app-auth-form">
          {step === "enrolled" && <Message kind="info">{t.enrolDone}</Message>}
          <button
            className="app-auth-button app-auth-primary app-auth-passkey"
            type="button"
            disabled={busy}
            onClick={() => void signIn()}
          >
            {t.usePasskey}
          </button>
          {step === "passkey" && (
            <button
              className="app-auth-button app-auth-link"
              type="button"
              disabled={busy}
              onClick={() => {
                setError(null);
                setStep("code");
              }}
            >
              {t.setUpPasskey}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export function Register(props: AuthUiProps) {
  return <EmailCodeFlow intent="register" props={props} />;
}

interface PasskeyItem {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

const parsePasskeys = ({ passkeys: v }: Record<string, unknown>): PasskeyItem[] | null =>
  Array.isArray(v) &&
  v.every((p: Partial<PasskeyItem> | null) => typeof p?.id === "string" && typeof p.name === "string")
    ? (v as PasskeyItem[])
    : null;

/** The signed-in user's passkeys for this app: list, add, rename, remove. */
export function Passkeys(props: {
  basePath?: string;
  locale?: UiLocale;
  /** Where to sign in when the session has ended. Default `/login`. */
  signInHref?: string;
  /** Where to come back to from there. Default: this page. */
  returnTo?: string;
  /**
   * `signIn: "passkey"` mode on the server: a change that needs a recent check asks for a passkey here, instead of
   * sending the person to the sign-in page.
   */
  passkeyOnly?: boolean;
  /** Called after a passkey was added or removed. */
  onChange?: () => void;
}) {
  const t: Strings = T[props.locale ?? "en"];
  const basePath = props.basePath ?? "/api/auth";
  const { data: items, state, load, signedOut } = useResource(basePath, "/passkeys", parsePasskeys);
  const [error, setError] = useState<ErrorKey | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      await load();
    } catch (err) {
      const e = asError(err);
      if (e.status === 401) signedOut();
      else setError(e.key);
    } finally {
      setBusy(false);
    }
  };

  const signInLink = () => (
    <a className="app-auth-signin-link" href={withReturn(props.signInHref ?? "/login", props.returnTo ?? here())}>
      {t.signIn}
    </a>
  );

  if (state === "signed_out")
    return (
      <section className="app-auth app-auth-passkeys">
        <h2 className="app-auth-title">{t.passkeys}</h2>
        <Message kind="error">{t.errors.signed_out}</Message>
        {signInLink()}
      </section>
    );

  const add = () =>
    run(async () => {
      await addPasskey(basePath);
      props.onChange?.();
    });

  const confirm = () =>
    run(async () => {
      if (!(await confirmPasskey(basePath))) throw new ApiError("fresh_required", 0);
    });

  return (
    <section className="app-auth app-auth-passkeys" aria-busy={state === "loading" || undefined}>
      <h2 className="app-auth-title">{t.passkeys}</h2>
      {error && (
        <Message kind="error">
          {error === "fresh_required" && props.passkeyOnly ? t.confirmFirst : t.errors[error]}
        </Message>
      )}
      {error === "fresh_required" &&
        (props.passkeyOnly ? (
          <button className="app-auth-button" type="button" disabled={busy} onClick={() => void confirm()}>
            {t.confirmPasskey}
          </button>
        ) : (
          signInLink()
        ))}
      {state === "loading" && items === null && <Message kind="info">{t.loading}</Message>}
      {state === "failed" && (
        <>
          <Message kind="error">{t.errors.load_failed}</Message>
          <button className="app-auth-button app-auth-retry" type="button" disabled={busy} onClick={() => void load()}>
            {t.retry}
          </button>
        </>
      )}
      {items && items.length === 0 && <p className="app-auth-empty">{t.noPasskeys}</p>}
      <ul className="app-auth-list">
        {items?.map((p) => (
          <li key={p.id} className="app-auth-item">
            {editing === p.id ? (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void run(async () => {
                    await post(basePath, "/passkeys/rename", { id: p.id, name });
                    setEditing(null);
                  });
                }}
              >
                <input
                  className="app-auth-input"
                  value={name}
                  maxLength={60}
                  onChange={(e) => setName(e.target.value)}
                />
                <button className="app-auth-button" type="submit" disabled={busy}>
                  {t.save}
                </button>
                <button className="app-auth-button app-auth-link" type="button" onClick={() => setEditing(null)}>
                  {t.cancel}
                </button>
              </form>
            ) : (
              <>
                <span className="app-auth-item-name">{p.name}</span>
                <button
                  className="app-auth-button app-auth-link"
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    setEditing(p.id);
                    setName(p.name);
                  }}
                >
                  {t.rename}
                </button>
                <button
                  className="app-auth-button app-auth-danger"
                  type="button"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await post(basePath, "/passkeys/delete", { id: p.id });
                      props.onChange?.();
                    })
                  }
                >
                  {t.remove}
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {items && (
        <button className="app-auth-button app-auth-primary" type="button" disabled={busy} onClick={() => void add()}>
          {t.addPasskey}
        </button>
      )}
    </section>
  );
}

export function SignOut(props: { basePath?: string; locale?: UiLocale; everywhere?: boolean; afterSignOut?: string }) {
  const t: Strings = T[props.locale ?? "en"];
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const signOut = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await post(props.basePath ?? "/api/auth", "/logout", { everywhere: props.everywhere === true });
    } catch (err) {
      // 401: the session had ended already. Anything else: it may still be open, and the person has to know.
      if (!(err instanceof ApiError && err.status === 401)) {
        setFailed(true);
        setBusy(false);
        return;
      }
    }
    window.location.assign(props.afterSignOut ?? "/");
  };
  return (
    <>
      <button className="app-auth-button app-auth-signout" type="button" disabled={busy} onClick={() => void signOut()}>
        {props.everywhere ? t.signOutEverywhere : t.signOut}
      </button>
      {failed && (
        <p className="app-auth-error" role="alert">
          {t.signOutFailed}
        </p>
      )}
    </>
  );
}
