"use client";
/**
 * `@asafarim/app-auth/pages`: whole pages, made of the components in `./react`. Import `./styles.css` for the look, or
 * style the `app-auth-…` classes yourself.
 *
 *   <SignInPage appName="Example App" returnTo={…} />     /login
 *   <RegisterPage appName="Example App" />                /register
 *   <SignInHelpPage appName="Example App" />              /help/sign-in
 *   <AccountPage appName="Example App" />                 /account
 *   <SecurityPage appName="Example App" />                /account/security
 *
 * They only show what the app's own routes answer. A page that must not be seen signed out is still guarded on the
 * server, with `currentUser`.
 */
import type { ReactNode } from "react";

import { P } from "./page-strings.ts";
import { type AuthUiProps, Passkeys, Register, SignIn, SignOut } from "./react.tsx";
import { T, type UiLocale } from "./strings.ts";
import { Message, here, useResource, withReturn } from "./ui.tsx";

/** What every page takes. Every link is a path in the app. */
export interface PageProps {
  appName: string;
  /** Default `/api/auth`. */
  basePath?: string;
  locale?: UiLocale;
  /** Shown instead of the app's name in the brand area; give an image its own alternative text. */
  logo?: ReactNode;
  /** Where the logo or name leads. Default "/". */
  homeHref?: string;
  /** Under the brand: a line about the app, a picture. Hidden on narrow screens. */
  aside?: ReactNode;
  /** Links to terms and privacy, below the content. */
  legal?: ReactNode;
  footer?: ReactNode;
  signInHref?: string;
  registerHref?: string;
  /** Default `/help/sign-in`; null leaves the link out. */
  helpHref?: string | null;
  accountHref?: string;
  securityHref?: string;
  /** Default: the colour scheme of the page. */
  theme?: "light" | "dark";
}

export interface SignInPageProps
  extends PageProps, Pick<AuthUiProps, "returnTo" | "onSignedIn" | "passkeyOnly" | "offerPasskey"> {
  /** False when nobody can register by themselves (`allowSignup: false`): leaves the link to registration out. */
  signup?: boolean;
}

const named = (text: string, app: string) => text.replaceAll("{app}", () => app);

/** The frame of the pages: the brand at the side (above, on a narrow screen), the content next to it. */
export function AuthLayout(props: PageProps & { title: string; nav?: ReactNode; children: ReactNode }) {
  return (
    <div className="app-auth-page" lang={props.locale ?? "en"} data-app-auth-theme={props.theme}>
      <header className="app-auth-brand">
        <a className="app-auth-brand-name" href={props.homeHref ?? "/"}>
          {props.logo ?? props.appName}
        </a>
        {props.nav}
        {props.aside && <div className="app-auth-aside">{props.aside}</div>}
      </header>
      <main className="app-auth-main">
        <h1 className="app-auth-heading">{props.title}</h1>
        {props.children}
        {(props.legal || props.footer) && (
          <footer className="app-auth-footer">
            {props.legal && <div className="app-auth-legal">{props.legal}</div>}
            {props.footer}
          </footer>
        )}
      </main>
    </div>
  );
}

function HelpLink(props: PageProps & { returnTo?: string }) {
  if (props.helpHref === null) return null;
  return (
    <p className="app-auth-help">
      <a href={withReturn(props.helpHref ?? "/help/sign-in", props.returnTo)}>{P[props.locale ?? "en"].help}</a>
    </p>
  );
}

export function SignInPage(props: SignInPageProps) {
  const p = P[props.locale ?? "en"];
  return (
    <AuthLayout {...props} title={named(p.signInTitle, props.appName)}>
      <SignIn
        basePath={props.basePath}
        locale={props.locale}
        returnTo={props.returnTo}
        onSignedIn={props.onSignedIn}
        passkeyOnly={props.passkeyOnly}
        registerHref={props.signup === false ? null : props.registerHref}
      />
      <HelpLink {...props} />
    </AuthLayout>
  );
}

/** In passkey-only mode, or with `signup={false}`, there is no registration: it shows the sign-in page. */
export function RegisterPage(props: SignInPageProps) {
  const p = P[props.locale ?? "en"];
  if (props.passkeyOnly || props.signup === false) return <SignInPage {...props} />;
  return (
    <AuthLayout {...props} title={named(p.registerTitle, props.appName)}>
      <p className="app-auth-intro">{p.registerIntro}</p>
      <Register
        basePath={props.basePath}
        locale={props.locale}
        returnTo={props.returnTo}
        onSignedIn={props.onSignedIn}
        signInHref={props.signInHref}
        offerPasskey={props.offerPasskey ?? true}
      />
      <HelpLink {...props} />
    </AuthLayout>
  );
}

/**
 * What to do when a code doesn't come, a passkey doesn't work, or its device is lost. `support`: how to reach the people
 * who can help, such as an address of the app's administrators; say it here in passkey-only mode.
 */
export function SignInHelpPage(props: PageProps & { passkeyOnly?: boolean; support?: ReactNode; returnTo?: string }) {
  const p = P[props.locale ?? "en"];
  const topic = (title: string, steps: readonly string[]) => (
    <section className="app-auth-topic">
      <h2 className="app-auth-title">{title}</h2>
      <ul>
        {steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ul>
    </section>
  );
  return (
    <AuthLayout {...props} title={p.helpTitle}>
      {topic(p.codeMissing, p.codeMissingSteps)}
      {topic(p.passkeyFails, p.passkeyFailsSteps)}
      {topic(p.lostPasskey, props.passkeyOnly ? [named(p.lostPasskeyOnly, props.appName)] : p.lostPasskeySteps)}
      {props.support && <div className="app-auth-support">{props.support}</div>}
      <p className="app-auth-help">
        <a href={withReturn(props.signInHref ?? "/login", props.returnTo)}>{p.backToSignIn}</a>
      </p>
    </AuthLayout>
  );
}

interface Account {
  email: string;
  createdAt: string;
  passkeys: number;
  passkeyOnly: boolean;
  session: { method: "code" | "passkey"; signedInAt: string; expiresAt: string };
}

const parseAccount = (a: Record<string, unknown>): Account | null =>
  typeof a.email === "string" && typeof a.createdAt === "string" && typeof a.session === "object" && a.session
    ? (a as unknown as Account)
    : null;

/** The frame of the account pages, with the account loaded, or why it is not. */
function AccountFrame(
  props: PageProps & {
    page: "overview" | "security";
    children: (account: Account, reload: () => void) => ReactNode;
  },
) {
  const locale = props.locale ?? "en";
  const p = P[locale];
  const { data, state, load } = useResource(props.basePath ?? "/api/auth", "/account", parseAccount);
  const link = (page: "overview" | "security", href: string) => (
    <a href={href} aria-current={props.page === page ? "page" : undefined}>
      {p[page]}
    </a>
  );
  return (
    <AuthLayout
      {...props}
      title={props.page === "overview" ? p.accountTitle : p.security}
      nav={
        <nav className="app-auth-nav" aria-label={p.accountNav}>
          {link("overview", props.accountHref ?? "/account")}
          {link("security", props.securityHref ?? "/account/security")}
        </nav>
      }
    >
      {state === "loading" && !data && <Message kind="info">{p.loading}</Message>}
      {state === "signed_out" && (
        <>
          <Message kind="error">{T[locale].errors.signed_out}</Message>
          <a className="app-auth-signin-link" href={withReturn(props.signInHref ?? "/login", here())}>
            {T[locale].signIn}
          </a>
        </>
      )}
      {state === "failed" && (
        <>
          <Message kind="error">{p.failed}</Message>
          <button className="app-auth-button app-auth-retry" type="button" onClick={() => void load()}>
            {T[locale].retry}
          </button>
        </>
      )}
      {data && props.children(data, () => void load())}
    </AuthLayout>
  );
}

const day = (locale: UiLocale, iso: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(new Date(iso));
const moment = (locale: UiLocale, iso: string) =>
  new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short" }).format(new Date(iso));

/** One or two letters for somebody without a picture: "ada.lovelace@…" gives AL. */
export function initials(name: string): string {
  const words = (name.includes("@") ? name.slice(0, name.indexOf("@")) : name)
    .split(/[\s._+-]+/)
    .filter((w) => /^[\p{L}\p{N}]/u.test(w));
  const first = (w: string | undefined) => (w ? [...w][0]! : "");
  const letters = words.length > 1 ? first(words[0]) + first(words.at(-1)) : first(words[0]);
  return letters.toLocaleUpperCase() || "?";
}

export function AccountPage(props: PageProps) {
  const locale = props.locale ?? "en";
  const p = P[locale];
  return (
    <AccountFrame {...props} page="overview">
      {(a) => (
        <>
          <p className="app-auth-person">
            <span className="app-auth-initials" aria-hidden="true">
              {initials(a.email)}
            </span>
            <strong>{a.email}</strong>
          </p>
          <dl className="app-auth-facts">
            <dt>{p.memberSince}</dt>
            <dd>{day(locale, a.createdAt)}</dd>
            <dt>{p.signInWith}</dt>
            <dd>{a.passkeyOnly ? p.withPasskey : a.passkeys > 0 ? p.withBoth : p.withCode}</dd>
          </dl>
          <p>
            <a href={props.securityHref ?? "/account/security"}>{p.toSecurity}</a>
          </p>
          <SignOut basePath={props.basePath} locale={locale} afterSignOut={props.homeHref} />
        </>
      )}
    </AccountFrame>
  );
}

export function SecurityPage(props: PageProps) {
  const locale = props.locale ?? "en";
  const p = P[locale];
  return (
    <AccountFrame {...props} page="security">
      {(a, reload) => (
        <>
          <Passkeys
            basePath={props.basePath}
            locale={locale}
            signInHref={props.signInHref}
            passkeyOnly={a.passkeyOnly}
            onChange={reload}
          />
          {a.passkeys < 2 && <p className="app-auth-hint">{a.passkeys === 0 ? p.noPasskeyTip : p.onePasskeyTip}</p>}
          <section className="app-auth-session">
            <h2 className="app-auth-title">{p.thisSession}</h2>
            <dl className="app-auth-facts">
              <dt>{p.signedInAt}</dt>
              <dd>
                {moment(locale, a.session.signedInAt)}, {a.session.method === "passkey" ? p.usedPasskey : p.usedCode}
              </dd>
              <dt>{p.until}</dt>
              <dd>{moment(locale, a.session.expiresAt)}</dd>
            </dl>
            <SignOut basePath={props.basePath} locale={locale} afterSignOut={props.homeHref} />
            <p className="app-auth-hint">{p.everywhereHelp}</p>
            <SignOut basePath={props.basePath} locale={locale} afterSignOut={props.homeHref} everywhere />
          </section>
        </>
      )}
    </AccountFrame>
  );
}
