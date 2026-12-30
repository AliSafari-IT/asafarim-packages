/**
 * Optional profiles: what a person says about themselves and how they like the app. Nothing here identifies anybody or
 * gives a permission. The app switches it on with `profile` in `createAppAuth`, adds its own fields, and may bring its own
 * store.
 */
import { type Locale, type Queryable, AppAuthConfigError } from "./config.ts";

/** One field the app adds. `label` is shown in the form; `public` shows it to others once the person opts in. */
export type ProfileField = {
  label: string | Partial<Record<Locale, string>>;
  /** Which part of the form it belongs to. Default "profile". */
  group?: "profile" | "preferences";
  public?: boolean;
} & (
  | { type: "text" | "longtext"; /** Default 120, or 2000 for longtext. */ max?: number }
  /** An http or https address. */
  | { type: "url" }
  | { type: "boolean" }
  | { type: "choice"; options: readonly { value: string; label: string | Partial<Record<Locale, string>> }[] }
);

export interface AvatarChoice {
  /** What is stored. The app's own reference, never an address typed by the person. */
  ref: string;
  /** Where the picture is, for the browser. */
  url: string;
  /** What it shows, for somebody who can't see it. */
  label: string;
}

export type ProfileValue = string | boolean | null;

export interface Profile {
  displayName: string | null;
  locale: string | null;
  /** An IANA name, such as Europe/Brussels. */
  timeZone: string | null;
  avatar: string | null;
  /** The person lets others see their public fields. Never true by default. */
  public: boolean;
  /** The app's own fields. */
  fields: Record<string, ProfileValue>;
}

export interface StoredProfile {
  profile: Profile;
  /** Goes up with every change. */
  revision: number;
}

/** Where profiles are kept. `postgresProfiles(pool)` is the default. */
export interface ProfileStore {
  read(userId: string): Promise<StoredProfile | null>;
  /**
   * Saves the whole profile, but only if the stored revision is still `expected` (0: there is none yet). Must check and
   * write in one step. The new revision, or null when somebody else was first.
   */
  write(userId: string, profile: Profile, expected: number): Promise<number | null>;
  remove(userId: string): Promise<void>;
}

export interface ProfileConfig {
  /** Languages to choose from. Default: those of the package. */
  locales?: readonly string[];
  fields?: Readonly<Record<string, ProfileField>>;
  /**
   * The pictures this person may choose from: a fixed set, or what they uploaded to the app. Only these can be saved.
   * Without it there are initials only.
   */
  avatars?: (userId: string) => Promise<readonly AvatarChoice[]> | readonly AvatarChoice[];
  /** Let people make their public fields visible to others (`auth.publicProfile`). Default false. */
  allowPublic?: boolean;
  store?: ProfileStore;
}

/** What others may see. No address, no language, no time zone. */
export interface PublicProfile {
  displayName: string | null;
  avatarUrl: string | null;
  fields: Record<string, ProfileValue>;
}

export type FieldError = "too_long" | "invalid" | "not_allowed";

const BUILT_IN = ["displayName", "locale", "timeZone", "avatar", "public", "fields"];
const NAME = /^[a-z][A-Za-z0-9]{0,39}$/;
const DISPLAY_NAME_MAX = 80;

export const emptyProfile = (): Profile => ({
  displayName: null,
  locale: null,
  timeZone: null,
  avatar: null,
  public: false,
  fields: {},
});

export function checkProfileConfig(c: ProfileConfig): void {
  for (const [name, f] of Object.entries(c.fields ?? {})) {
    if (!NAME.test(name) || BUILT_IN.includes(name) || name in Object.prototype)
      throw new AppAuthConfigError(`profile.fields.${name}: not a usable name`);
    if ((f.type === "text" || f.type === "longtext") && f.max !== undefined && !(f.max >= 1 && f.max <= 4000))
      throw new AppAuthConfigError(`profile.fields.${name}.max must be between 1 and 4000`);
    if (f.type === "choice" && f.options.length === 0)
      throw new AppAuthConfigError(`profile.fields.${name}: a choice needs options`);
  }
}

const maxOf = (f: ProfileField) =>
  f.type === "text" ? (f.max ?? 120) : f.type === "longtext" ? (f.max ?? 2000) : f.type === "url" ? 500 : null;

// Control characters, and marks that reverse the direction of what follows them (a name that reads as another).
// eslint-disable-next-line no-control-regex
const UNSAFE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/;

type Checked = { value: ProfileValue } | { error: FieldError };

function text(raw: unknown, max: number, lines = false): Checked {
  if (raw === null) return { value: null };
  if (typeof raw !== "string") return { error: "invalid" };
  const value = raw.normalize("NFC").replace(/\r\n?/g, "\n").trim();
  if (value === "") return { value: null };
  if (UNSAFE.test(lines ? value.replace(/[\n\t]/g, "") : value)) return { error: "invalid" };
  return [...value].length > max ? { error: "too_long" } : { value };
}

function isTimeZone(v: string): boolean {
  // The letters rule leaves out offsets such as +02:00, which are not places.
  if (!/^[A-Za-z][A-Za-z0-9_+/-]{1,63}$/.test(v)) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: v });
    return true;
  } catch {
    return false;
  }
}

function custom(f: ProfileField, raw: unknown): Checked {
  switch (f.type) {
    case "text":
    case "longtext":
      return text(raw, maxOf(f)!, f.type === "longtext");
    case "boolean":
      return typeof raw === "boolean" || raw === null ? { value: raw } : { error: "invalid" };
    case "choice":
      if (raw === null || raw === "") return { value: null };
      return f.options.some((o) => o.value === raw) ? { value: raw as string } : { error: "invalid" };
    case "url": {
      const t = text(raw, 500);
      if ("error" in t || t.value === null) return t;
      try {
        const u = new URL(t.value as string);
        return (u.protocol === "https:" || u.protocol === "http:") && !u.username && !u.password
          ? { value: u.href }
          : { error: "invalid" };
      } catch {
        return { error: "invalid" };
      }
    }
  }
}

export function createProfiles(c: ProfileConfig, defaultLocales: readonly string[], db: Queryable) {
  checkProfileConfig(c);
  const store = c.store ?? postgresProfiles(db);
  const locales = c.locales ?? defaultLocales;
  const fields = c.fields ?? {};
  const choices = async (userId: string) => (c.avatars ? await c.avatars(userId) : []);

  const load = async (userId: string): Promise<StoredProfile> =>
    (await store.read(userId)) ?? { profile: emptyProfile(), revision: 0 };

  /** The profile as the person's own browser gets it, with what the form needs. */
  async function view(userId: string, s: StoredProfile) {
    return {
      profile: { ...s.profile, fields: known(s.profile.fields) },
      revision: s.revision,
      form: {
        locales,
        avatars: await choices(userId),
        allowPublic: c.allowPublic === true,
        fields: Object.entries(fields).map(([name, f]) => ({
          name,
          type: f.type,
          label: f.label,
          group: f.group ?? "profile",
          public: f.public === true,
          max: maxOf(f),
          options: f.type === "choice" ? f.options : null,
        })),
      },
    };
  }

  /** Only fields that the app still has. */
  const known = (values: Record<string, ProfileValue>) =>
    Object.fromEntries(Object.keys(fields).map((name) => [name, Object.hasOwn(values, name) ? values[name]! : null]));

  /** Applies the allowed changes, or says for each field what is wrong. Nothing is saved unless all are right. */
  async function apply(userId: string, now: Profile, changes: Record<string, unknown>) {
    const next: Profile = { ...now, fields: { ...now.fields } };
    const errors: Record<string, FieldError> = {};
    for (const [name, raw] of Object.entries(changes)) {
      let r: Checked;
      if (name === "displayName") r = text(raw, DISPLAY_NAME_MAX);
      else if (name === "locale")
        r =
          raw === null || raw === ""
            ? { value: null }
            : locales.includes(raw as string)
              ? { value: raw as string }
              : { error: "invalid" };
      else if (name === "timeZone")
        r =
          raw === null || raw === ""
            ? { value: null }
            : typeof raw === "string" && isTimeZone(raw)
              ? { value: raw }
              : { error: "invalid" };
      else if (name === "avatar" && c.avatars)
        r =
          raw === null || raw === ""
            ? { value: null }
            : (await choices(userId)).some((a) => a.ref === raw)
              ? { value: raw as string }
              : { error: "invalid" };
      else if (name === "public" && c.allowPublic) r = typeof raw === "boolean" ? { value: raw } : { error: "invalid" };
      else if (Object.hasOwn(fields, name)) {
        r = custom(fields[name]!, raw);
        if ("value" in r) next.fields[name] = r.value;
      } else r = { error: "not_allowed" };
      if ("error" in r) errors[name] = r.error;
      else if (BUILT_IN.includes(name)) (next as unknown as Record<string, ProfileValue>)[name] = r.value;
    }
    return Object.keys(errors).length > 0 ? { errors } : { next };
  }

  return {
    load,
    view,
    apply,
    write: store.write.bind(store),
    remove: store.remove.bind(store),
    async publicView(userId: string): Promise<PublicProfile | null> {
      const { profile } = await load(userId);
      if (!c.allowPublic || !profile.public) return null;
      const avatar = profile.avatar && (await choices(userId)).find((a) => a.ref === profile.avatar);
      return {
        displayName: profile.displayName,
        avatarUrl: avatar ? avatar.url : null,
        fields: Object.fromEntries(Object.entries(known(profile.fields)).filter(([name]) => fields[name]!.public)),
      };
    },
  };
}

/** Profiles in the package's own table, `app_auth_profiles` (migration 4). A deleted user takes theirs along. */
export function postgresProfiles(db: Queryable): ProfileStore {
  return {
    async read(userId) {
      const { rows } = await db.query<Record<string, unknown>>(
        "SELECT display_name, locale, time_zone, avatar, is_public, fields, revision FROM app_auth_profiles WHERE user_id = $1",
        [userId],
      );
      const r = rows[0];
      if (!r) return null;
      return {
        profile: {
          displayName: r.display_name as string | null,
          locale: r.locale as string | null,
          timeZone: r.time_zone as string | null,
          avatar: r.avatar as string | null,
          public: r.is_public === true,
          fields: r.fields as Record<string, ProfileValue>,
        },
        revision: Number(r.revision),
      };
    },
    async write(userId, p, expected) {
      const values = [
        userId,
        p.displayName,
        p.locale,
        p.timeZone,
        p.avatar,
        p.public,
        JSON.stringify(p.fields),
        expected,
      ];
      const { rows } = await db.query<{ revision: number }>(
        expected === 0
          ? `INSERT INTO app_auth_profiles (user_id, display_name, locale, time_zone, avatar, is_public, fields, revision)
             VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::integer + 1) ON CONFLICT (user_id) DO NOTHING RETURNING revision`
          : `UPDATE app_auth_profiles
                SET display_name = $2, locale = $3, time_zone = $4, avatar = $5, is_public = $6, fields = $7::jsonb,
                    revision = revision + 1, updated_at = now()
              WHERE user_id = $1 AND revision = $8::integer RETURNING revision`,
        values,
      );
      return rows[0] ? Number(rows[0].revision) : null;
    },
    async remove(userId) {
      await db.query("DELETE FROM app_auth_profiles WHERE user_id = $1", [userId]);
    },
  };
}
