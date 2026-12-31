"use client";
/** The person's own profile: `useProfile` for a form of your own, `<ProfileForm />` for a ready one. */
import { type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";

import { ApiError, post } from "./client.ts";
import { R } from "./profile-strings.ts";
import { T, type UiLocale } from "./strings.ts";
import { type LoadState, Message, asError, here, say, useResource, withReturn } from "./ui.tsx";

type Label = string | Partial<Record<UiLocale, string>>;
type Value = string | boolean | null;

/** One of the app's own fields, as the server describes it. */
export interface ProfileFormField {
  name: string;
  type: "text" | "longtext" | "url" | "boolean" | "choice";
  label: Label;
  group: "profile" | "preferences";
  public: boolean;
  max: number | null;
  options: readonly { value: string; label: Label }[] | null;
}

export interface ProfileData {
  profile: {
    displayName: string | null;
    locale: string | null;
    timeZone: string | null;
    avatar: string | null;
    public: boolean;
    fields: Record<string, Value>;
  };
  revision: number;
  form: {
    locales: readonly string[];
    avatars: readonly { ref: string; url: string; label: string }[];
    allowPublic: boolean;
    fields: readonly ProfileFormField[];
  };
}

const parse = (body: Record<string, unknown>): ProfileData | null => {
  const d = body as unknown as Partial<ProfileData>;
  return d.profile?.fields && typeof d.revision === "number" && d.form && Array.isArray(d.form.fields)
    ? (d as ProfileData)
    : null;
};

const valueOf = (d: ProfileData, name: string): Value =>
  Object.hasOwn(d.profile.fields, name)
    ? d.profile.fields[name]!
    : ((d.profile as unknown as Record<string, Value | undefined>)[name] ?? null);
// An empty field, an unset one and an unticked box are the same to the person.
const same = (a: Value, b: Value) => (a || null) === (b || null);

export type SaveState =
  | { is: "idle" }
  | { is: "saving" }
  | { is: "saved" }
  | { is: "conflict" }
  | { is: "failed" }
  | { is: "signed_out" }
  | { is: "invalid"; fields: Record<string, "too_long" | "invalid" | "not_allowed"> };

export interface UseProfile {
  data: ProfileData | null;
  state: LoadState;
  load: () => Promise<void>;
  /** What the form shows: the person's edit, or else what is stored. */
  value: (name: string) => Value;
  edit: (name: string, value: Value) => void;
  /** Is there anything to save? */
  changed: boolean;
  /** Drops the edits. */
  reset: () => void;
  /** Sends only what was edited. The edits stay until the server has them. */
  save: () => Promise<boolean>;
  saving: SaveState;
}

export function useProfile(basePath = "/api/auth"): UseProfile {
  const { data: loaded, state, load } = useResource(basePath, "/profile", parse);
  /** The newest answer to a save; it replaces what was loaded. */
  const [newer, setNewer] = useState<ProfileData | null>(null);
  useEffect(() => setNewer(null), [loaded]);
  const data = newer ?? loaded;
  const [edits, setEdits] = useState<Record<string, Value>>({});
  const [saving, setSaving] = useState<SaveState>({ is: "idle" });

  const value = (name: string) => (Object.hasOwn(edits, name) ? edits[name]! : data ? valueOf(data, name) : null);
  const changes = data ? Object.entries(edits).filter(([name, v]) => !same(v, valueOf(data, name))) : [];

  const running = useRef(false);
  const save = async () => {
    if (!data || running.current) return false;
    running.current = true;
    setSaving({ is: "saving" });
    const sent = Object.fromEntries(changes);
    try {
      const saved = parse(await post(basePath, "/profile", { revision: data.revision, changes: sent }));
      if (!saved) throw new ApiError("other", 200);
      setNewer(saved);
      // Something typed while the save was on its way is not saved yet.
      setEdits((e) => Object.fromEntries(Object.entries(e).filter(([n, v]) => n in sent && sent[n] !== v)));
      setSaving({ is: "saved" });
      return true;
    } catch (err) {
      const e = asError(err);
      const now = e.status === 409 ? parse(e.body) : null;
      if (now) {
        setNewer(now);
        setSaving({ is: "conflict" });
      } else if (e.status === 400 && e.body.error === "invalid_profile")
        setSaving({ is: "invalid", fields: e.body.fields as Record<string, "too_long" | "invalid" | "not_allowed"> });
      else setSaving({ is: e.status === 401 ? "signed_out" : "failed" });
      return false;
    } finally {
      running.current = false;
    }
  };

  return {
    data,
    state,
    load,
    value,
    edit: useCallback((name: string, v: Value) => {
      setEdits((e) => ({ ...e, [name]: v }));
      // The message of one field goes when that field changes; "saved" goes with any change.
      setSaving((s) => {
        if (s.is === "saved") return { is: "idle" };
        if (s.is !== "invalid" || !(name in s.fields)) return s;
        const fields = Object.fromEntries(Object.entries(s.fields).filter(([n]) => n !== name));
        return Object.keys(fields).length > 0 ? { is: "invalid", fields } : { is: "idle" };
      });
    }, []),
    changed: changes.length > 0,
    reset: () => {
      setEdits({});
      setSaving({ is: "idle" });
    },
    save,
    saving,
  };
}

/** One or two letters for somebody without a picture: "ada.lovelace@…" gives AL. */
export function initials(name: string): string {
  const words = (name.includes("@") ? name.slice(0, name.indexOf("@")) : name)
    .split(/[\s._+-]+/)
    .filter((w) => /^[\p{L}\p{N}]/u.test(w));
  const first = (w: string | undefined) => (w ? [...w][0]! : "");
  const letters = words.length > 1 ? first(words[0]) + first(words.at(-1)) : first(words[0]);
  return letters.toLocaleUpperCase() || "?";
}

/** A person's picture, or their initials. Decorative: put the name next to it. */
export function Avatar({ name, url }: { name: string; url?: string | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  return (
    <span className="app-auth-avatar" aria-hidden="true">
      {url && broken !== url ? <img src={url} alt="" onError={() => setBroken(url)} /> : initials(name)}
    </span>
  );
}

function languageName(code: string): string {
  try {
    return new Intl.DisplayNames([code], { type: "language" }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** `account`: the address, for the initials of somebody without a name. `onSaved`: the app may switch language, say. */
export function ProfileForm(props: {
  basePath?: string;
  locale?: UiLocale;
  account?: string;
  signInHref?: string;
  onSaved?: (profile: ProfileData["profile"]) => void;
  /** The choice of a picture. Default true. */
  avatar?: boolean;
  /** Language, time zone and the app's own preferences. Default true. */
  preferences?: boolean;
}) {
  const locale = props.locale ?? "en";
  const r = R[locale];
  const p = useProfile(props.basePath);
  const { data, saving } = p;
  const id = useId();
  const form = useRef<HTMLFormElement>(null);

  const { onSaved } = props;
  const savedProfile = saving.is === "saved" ? data?.profile : undefined;
  const reported = useRef<unknown>(undefined);
  useEffect(() => {
    if (savedProfile && reported.current !== savedProfile) onSaved?.(savedProfile);
    reported.current = savedProfile;
  }, [savedProfile, onSaved]);
  const [refused, setRefused] = useState(0);
  useEffect(() => {
    if (refused > 0) form.current?.querySelector<HTMLElement>("[aria-invalid=true]")?.focus();
  }, [refused]);

  if (!data) {
    if (p.state === "signed_out")
      return (
        <div className="app-auth">
          <Message kind="error">{T[locale].errors.signed_out}</Message>
          <a className="app-auth-signin-link" href={withReturn(props.signInHref ?? "/login", here())}>
            {T[locale].signIn}
          </a>
        </div>
      );
    if (p.state === "failed")
      return (
        <div className="app-auth">
          <Message kind="error">{r.loadFailed}</Message>
          <button className="app-auth-button app-auth-retry" type="button" onClick={() => void p.load()}>
            {T[locale].retry}
          </button>
        </div>
      );
    return <Message kind="info">{r.loading}</Message>;
  }

  const errorOf = (name: string) => (saving.is === "invalid" ? saving.fields[name] : undefined);
  /** A labelled field with its help and its error, tied together for a screen reader. */
  const field = (
    name: string,
    label: ReactNode,
    control: (a: { id: string; "aria-invalid"?: true; "aria-describedby"?: string }) => ReactNode,
    o: { help?: string; max?: number | null; url?: boolean } = {},
  ) => {
    const error = errorOf(name);
    const at = `${id}-${name}`;
    const described = [o.help && `${at}-help`, error && `${at}-error`].filter(Boolean).join(" ");
    return (
      <div className="app-auth-field" key={name}>
        <label className="app-auth-label" htmlFor={at}>
          <span>{label}</span>
        </label>
        {control({
          id: at,
          "aria-invalid": error ? true : undefined,
          "aria-describedby": described || undefined,
        })}
        {o.help && (
          <p className="app-auth-hint" id={`${at}-help`}>
            {o.help}
          </p>
        )}
        {error && (
          <p className="app-auth-error" id={`${at}-error`}>
            {error === "too_long"
              ? o.max
                ? r.too_long_max.replace("{max}", String(o.max))
                : r.too_long
              : o.url
                ? r.invalid_url
                : r.invalid}
          </p>
        )}
      </div>
    );
  };
  const str = (name: string) => (p.value(name) as string | null) ?? "";
  const input = (name: string, type = "text", autoComplete?: string) =>
    function Input(a: object) {
      return (
        <input
          {...a}
          className="app-auth-input"
          type={type}
          name={name}
          autoComplete={autoComplete}
          value={str(name)}
          onChange={(e) => p.edit(name, e.target.value)}
        />
      );
    };
  const select = (name: string, options: readonly { value: string; label: string }[]) =>
    function Select(a: object) {
      const missing = str(name) !== "" && !options.some((o) => o.value === str(name));
      return (
        <select
          {...a}
          className="app-auth-input"
          name={name}
          value={str(name)}
          onChange={(e) => p.edit(name, e.target.value || null)}
        >
          <option value="">{r.notSet}</option>
          {missing && <option value={str(name)}>{str(name)}</option>}
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    };
  const box = (name: string, label: ReactNode, help?: string) => (
    <div className="app-auth-field" key={name}>
      <label className="app-auth-check">
        <input
          type="checkbox"
          name={name}
          aria-describedby={help ? `${id}-${name}-help` : undefined}
          checked={p.value(name) === true}
          onChange={(e) => p.edit(name, e.target.checked)}
        />
        <span>{label}</span>
      </label>
      {help && (
        <p className="app-auth-hint" id={`${id}-${name}-help`}>
          {help}
        </p>
      )}
    </div>
  );

  const own = (f: ProfileFormField) => {
    const label = (
      <>
        {say(f.label, locale)}
        {data.form.allowPublic && f.public && <small className="app-auth-public"> ({r.isPublic})</small>}
      </>
    );
    if (f.type === "boolean") return box(f.name, label);
    if (f.type === "choice")
      return field(
        f.name,
        label,
        select(
          f.name,
          (f.options ?? []).map((o) => ({ value: o.value, label: say(o.label, locale) })),
        ),
      );
    if (f.type === "longtext")
      return field(
        f.name,
        label,
        (a) => (
          <textarea
            {...a}
            className="app-auth-input"
            name={f.name}
            rows={4}
            value={str(f.name)}
            onChange={(e) => p.edit(f.name, e.target.value)}
          />
        ),
        { max: f.max },
      );
    return field(f.name, label, input(f.name, f.type === "url" ? "url" : "text"), {
      max: f.max,
      url: f.type === "url",
    });
  };

  const name = str("displayName").trim() || props.account || "";
  const device = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const busy = saving.is === "saving";
  const trouble = {
    failed: r.saveFailed,
    conflict: r.conflict,
    signed_out: r.signedOut,
    invalid: r.check,
  } as Record<string, string | undefined>;

  return (
    <form
      ref={form}
      className="app-auth app-auth-form app-auth-profile"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (p.changed) void p.save().then((ok) => ok || setRefused((n) => n + 1));
      }}
    >
      {field("displayName", r.displayName, input("displayName", "text", "nickname"), {
        help: r.displayNameHelp,
        max: 80,
      })}
      {props.avatar !== false && data.form.avatars.length > 0 && (
        <fieldset className="app-auth-avatars">
          <legend>{r.avatar}</legend>
          {[{ ref: "", url: "", label: r.initials }, ...data.form.avatars].map((a) => (
            <label key={a.ref}>
              <input
                type="radio"
                name={`${id}-avatar`}
                checked={str("avatar") === a.ref}
                onChange={() => p.edit("avatar", a.ref || null)}
              />
              <Avatar name={name} url={a.url} />
              <span className="app-auth-avatar-label">{a.label}</span>
            </label>
          ))}
        </fieldset>
      )}
      {data.form.fields.filter((f) => f.group === "profile").map(own)}
      {data.form.allowPublic && box("public", r.visibility, r.visibilityHelp)}

      {props.preferences !== false && (
        <>
          <h2 className="app-auth-title">{r.preferences}</h2>
          {field(
            "locale",
            r.language,
            select(
              "locale",
              data.form.locales.map((l) => ({ value: l, label: languageName(l) })),
            ),
          )}
          {field(
            "timeZone",
            r.timeZone,
            select(
              "timeZone",
              Intl.supportedValuesOf("timeZone").map((z) => ({ value: z, label: z.replaceAll("_", " ") })),
            ),
          )}
          {device && str("timeZone") !== device && (
            <button className="app-auth-button app-auth-link" type="button" onClick={() => p.edit("timeZone", device)}>
              {r.useDevice} ({device.replaceAll("_", " ")})
            </button>
          )}
          {data.form.fields.filter((f) => f.group === "preferences").map(own)}
        </>
      )}

      {trouble[saving.is] && <Message kind="error">{trouble[saving.is]}</Message>}
      {saving.is === "saved" && !p.changed && <Message kind="info">{r.saved}</Message>}
      <div className="app-auth-actions">
        <button className="app-auth-button app-auth-primary" type="submit" disabled={busy || !p.changed}>
          {r.save}
        </button>
        {p.changed && (
          <button className="app-auth-button" type="button" disabled={busy} onClick={p.reset}>
            {r.cancel}
          </button>
        )}
      </div>
    </form>
  );
}
