"use client";
/**
 * `@asafarim/app-auth/pages`: whole pages, made of the components in `./react`. Import `./styles.css` for the look, or
 * style the `app-auth-…` classes yourself.
 *
 *   <SignInPage appName="Example App" returnTo={…} />     /login
 *   <RegisterPage appName="Example App" />                /register
 *   <SignInHelpPage appName="Example App" />              /help/sign-in
 *   <AccountPage appName="Example App" />                 /account
 *   <ProfilePage appName="Example App" />                 /account/profile
 *   <SecurityPage appName="Example App" />                /account/security
 *   <PrivacyPage appName="Example App" />                 /account/privacy
 *
 * They only show what the app's own routes answer. A page that must not be seen signed out is still guarded on the
 * server, with `currentUser`.
 */
import type { ReactNode } from "react";

import { type Account, parseAccount } from "./hooks.ts";
import { P } from "./page-strings.ts";
import { ChangeEmail, CloseAccount, ExportData } from "./privacy.tsx";
import { V } from "./privacy-strings.ts";
import { Avatar, ProfileForm, useProfile } from "./profile-form.tsx";
import { R } from "./profile-strings.ts";
import { type AuthUiProps, Passkeys, Register, SignIn, SignOut } from "./react.tsx";
import { Activity, Sessions } from "./security.tsx";
import { T, type UiLocale } from "./strings.ts";
import { Message, here, useResource, withReturn } from "./ui.tsx";

export { Avatar, initials } from "./profile-form.tsx";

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
  profileHref?: string;
  privacyHref?: string;
  /** Which parts of the account area the app has. */
  features?: {
    /** Needs `profile` in `createAppAuth`. Default false. */
    profile?: boolean;
    /** Needs `account.export` or `account.close` in `createAppAuth`. Default false. */
    privacy?: boolean;
    /** The choice of a picture in the profile. Default true. */
    avatar?: boolean;
    /** Language, time zone and the app's own preferences in the profile. Default true. */
    preferences?: boolean;
    /** On the security page. Default true. This hides them; the routes stay. */
    passkeys?: boolean;
    sessions?: boolean;
    activity?: boolean;
  };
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

/** The frame of the account pages, with the account loaded, or why it is not. */
function AccountFrame(
  props: PageProps & {
    page: "overview" | "profile" | "security" | "privacy";
    children: (account: Account, reload: () => void) => ReactNode;
  },
) {
  const locale = props.locale ?? "en";
  const p = P[locale];
  const { data, state, load } = useResource(props.basePath ?? "/api/auth", "/account", parseAccount);
  const names = { overview: p.overview, profile: p.profile, security: p.security, privacy: V[locale].title };
  const link = (page: typeof props.page, href: string) => (
    <a href={href} aria-current={props.page === page ? "page" : undefined}>
      {names[page]}
    </a>
  );
  return (
    <AuthLayout
      {...props}
      title={{ ...names, overview: p.accountTitle, profile: R[locale].title }[props.page]}
      nav={
        <nav className="app-auth-nav" aria-label={p.accountNav}>
          {link("overview", props.accountHref ?? "/account")}
          {props.features?.profile && link("profile", props.profileHref ?? "/account/profile")}
          {link("security", props.securityHref ?? "/account/security")}
          {props.features?.privacy && link("privacy", props.privacyHref ?? "/account/privacy")}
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
/** Name, picture and address. Without its profile, somebody is still their address. */
function Person({ basePath, email }: { basePath?: string; email: string }) {
  const { data } = useProfile(basePath);
  const { displayName, avatar } = data?.profile ?? { displayName: null, avatar: null };
  return (
    <p className="app-auth-person">
      <Avatar name={displayName ?? email} url={data?.form.avatars.find((a) => a.ref === avatar)?.url} />
      <span>
        <strong>{displayName ?? email}</strong>
        {displayName && <span className="app-auth-person-email">{email}</span>}
      </span>
    </p>
  );
}

export function ProfilePage(props: PageProps & Pick<Parameters<typeof ProfileForm>[0], "onSaved">) {
  return (
    <AccountFrame {...props} features={{ ...props.features, profile: true }} page="profile">
      {(a) => (
        <ProfileForm
          basePath={props.basePath}
          locale={props.locale}
          account={a.email}
          signInHref={props.signInHref}
          onSaved={props.onSaved}
          avatar={props.features?.avatar}
          preferences={props.features?.preferences}
        />
      )}
    </AccountFrame>
  );
}

export function AccountPage(props: PageProps) {
  const locale = props.locale ?? "en";
  const p = P[locale];
  return (
    <AccountFrame {...props} page="overview">
      {(a) => (
        <>
          {props.features?.profile ? (
            <Person basePath={props.basePath} email={a.email} />
          ) : (
            <p className="app-auth-person">
              <Avatar name={a.email} />
              <strong>{a.email}</strong>
            </p>
          )}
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
  const { passkeys = true, sessions = true, activity = true } = props.features ?? {};
  return (
    <AccountFrame {...props} page="security">
      {(a, reload) => (
        <>
          {passkeys && (
            <Passkeys
              basePath={props.basePath}
              locale={locale}
              signInHref={props.signInHref}
              passkeyOnly={a.passkeyOnly}
              onChange={reload}
            />
          )}
          {passkeys && a.passkeys < 2 && (
            <p className="app-auth-hint">{a.passkeys === 0 ? p.noPasskeyTip : p.onePasskeyTip}</p>
          )}
          {a.can?.changeEmail && (
            <ChangeEmail
              basePath={props.basePath}
              locale={locale}
              email={a.email}
              passkeyOnly={a.passkeyOnly}
              signInHref={props.signInHref}
              onChanged={reload}
            />
          )}
          {sessions && <Sessions basePath={props.basePath} locale={locale} signInHref={props.signInHref} />}
          <section className="app-auth-session">
            <SignOut basePath={props.basePath} locale={locale} afterSignOut={props.homeHref} />
            <p className="app-auth-hint">{p.everywhereHelp}</p>
            <SignOut basePath={props.basePath} locale={locale} afterSignOut={props.homeHref} everywhere />
          </section>
          {activity && <Activity basePath={props.basePath} locale={locale} signInHref={props.signInHref} />}
        </>
      )}
    </AccountFrame>
  );
}

export function PrivacyPage(props: PageProps) {
  return (
    <AccountFrame {...props} features={{ ...props.features, privacy: true }} page="privacy">
      {(a) => {
        const own = {
          basePath: props.basePath,
          locale: props.locale,
          passkeyOnly: a.passkeyOnly,
          signInHref: props.signInHref,
          parts: a.parts,
        };
        return (
          <>
            {a.can?.export && <ExportData {...own} />}
            {a.can?.close && <CloseAccount {...own} email={a.email} homeHref={props.homeHref} />}
          </>
        );
      }}
    </AccountFrame>
  );
}
