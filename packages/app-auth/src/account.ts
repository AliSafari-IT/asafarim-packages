/**
 * What the app itself keeps about a person, for "export my data" and "delete my account". The package knows its own
 * tables; each part of the app says what it has, whether the account may go, and how it cleans up.
 */
import { AppAuthConfigError, type Locale } from "./config.ts";

export type Label = string | Partial<Record<Locale, string>>;

export interface AccountPart {
  /** The key in the export, and in the answers: `orders`. */
  name: string;
  /** What the person reads: "Your orders". */
  label: Label;
  /** This person's data, as JSON. */
  export?: (userId: string) => Promise<unknown>;
  /** Why the account can't be deleted now ("You are the only administrator"), or null. Asked of every part first. */
  blocks?: (userId: string) => Promise<Label | null>;
  /**
   * Deletes or anonymizes this person's data. Must be safe to repeat: when another part fails, the person tries again
   * and every part runs again. `kept` tells the person what has to stay, such as invoices for the tax office.
   */
  erase?: (userId: string) => Promise<void | { kept: Label }>;
}

export interface AccountConfig {
  parts?: readonly AccountPart[];
  /** Let people download their data. Default false. */
  export?: boolean;
  /** Let people delete their account. Needs a `pg.Pool`. Default false. */
  close?: boolean;
}

export interface Step {
  name: string;
  label: Label;
  kept?: Label;
}

export function checkAccountConfig(c: AccountConfig): void {
  const seen = new Set(["account", "profile", "passkeys", "sessions", "activity", "roles"]);
  for (const p of c.parts ?? []) {
    if (!/^[a-z][A-Za-z0-9]{0,39}$/.test(p.name) || p.name in Object.prototype)
      throw new AppAuthConfigError(`account.parts: "${p.name}" is not a usable name`);
    if (seen.has(p.name)) throw new AppAuthConfigError(`account.parts: "${p.name}" is used twice or by the package`);
    seen.add(p.name);
    if (c.close && !p.erase)
      throw new AppAuthConfigError(`account.parts.${p.name}: say with erase() what happens when an account is deleted`);
  }
}

type Failed = (name: string, err: unknown) => void;

/** Every part's data. A part that fails is named, so an incomplete export never looks complete. */
export async function exportParts(parts: readonly AccountPart[], userId: string, onFail: Failed) {
  const data: Record<string, unknown> = {};
  const failed: string[] = [];
  for (const p of parts) {
    if (!p.export) continue;
    try {
      data[p.name] = (await p.export(userId)) ?? null;
    } catch (err) {
      onFail(p.name, err);
      failed.push(p.name);
    }
  }
  return { data, failed };
}

export async function blockers(parts: readonly AccountPart[], userId: string) {
  const reasons: { name: string; reason: Label }[] = [];
  for (const p of parts) {
    const reason = await p.blocks?.(userId);
    if (reason) reasons.push({ name: p.name, reason });
  }
  return reasons;
}

/** Runs every part, also after one failed: what can go, goes, and the person sees what is left. */
export async function eraseParts(parts: readonly AccountPart[], userId: string, onFail: Failed) {
  const done: Step[] = [];
  const failed: Step[] = [];
  for (const p of parts) {
    try {
      const r = await p.erase?.(userId);
      done.push({ name: p.name, label: p.label, ...(r?.kept ? { kept: r.kept } : {}) });
    } catch (err) {
      onFail(p.name, err);
      failed.push({ name: p.name, label: p.label });
    }
  }
  return { done, failed };
}
