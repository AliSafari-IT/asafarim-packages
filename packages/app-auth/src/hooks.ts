"use client";
/** The account area without a look: the data, its state and the actions, for an app that draws its own pages. */
import { useCallback } from "react";

import { addPasskey, post } from "./client.ts";
import type { Part } from "./privacy.tsx";
import { S, type SecurityStrings } from "./security-strings.ts";
import { type LoadState, asError, useResource } from "./ui.tsx";

/** What every hook answers next to its data. */
export interface Resource {
  /** `signed_out`: the session has ended, so there is nothing to show. */
  state: LoadState;
  reload(): Promise<void>;
}

export interface Account {
  email: string;
  createdAt: string;
  /** How many. */
  passkeys: number;
  passkeyOnly: boolean;
  /** What the app switched on. */
  can?: { changeEmail?: boolean; export?: boolean; close?: boolean };
  parts?: Part[];
  session: { method: "code" | "passkey"; signedInAt: string; expiresAt: string };
}

export interface SessionItem {
  /** What the server calls it. Not the session's token or anything made from it. */
  id: string;
  current: boolean;
  method: "code" | "passkey";
  signedInAt: string;
  lastSeenAt: string;
  expiresAt: string;
}

export interface PasskeyItem {
  id: string;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
}

export interface ActivityItem {
  type: keyof SecurityStrings["acts"];
  at: string;
}

type Body = Record<string, unknown>;

export const parseAccount = (a: Body): Account | null =>
  typeof a.email === "string" && typeof a.createdAt === "string" && typeof a.session === "object" && a.session
    ? (a as unknown as Account)
    : null;

export const parseSessions = ({ sessions: v }: Body): SessionItem[] | null =>
  Array.isArray(v) && v.every((s: Partial<SessionItem> | null) => typeof s?.id === "string" && !!s.lastSeenAt)
    ? (v as SessionItem[])
    : null;

export const parsePasskeys = ({ passkeys: v }: Body): PasskeyItem[] | null =>
  Array.isArray(v) &&
  v.every((p: Partial<PasskeyItem> | null) => typeof p?.id === "string" && typeof p.name === "string")
    ? (v as PasskeyItem[])
    : null;

export const parseActivity = ({ activity: v }: Body): ActivityItem[] | null =>
  Array.isArray(v)
    ? // A newer server may know more kinds than this page has words for.
      v.filter(
        (a: Partial<ActivityItem> | null): a is ActivityItem => !!a?.at && Object.hasOwn(S.en.acts, a.type ?? ""),
      )
    : null;

/** The data of one route, and a way to change it: does the work, then reads the list again. */
function useEditable<R>(basePath: string, route: string, parse: (body: Body) => R | null) {
  const { data, state, load, signedOut } = useResource(basePath, route, parse);
  const change = useCallback(
    async (work: () => Promise<unknown>) => {
      try {
        await work();
      } catch (err) {
        const error = asError(err);
        if (error.status === 401) signedOut();
        throw error;
      }
      await load();
    },
    [load, signedOut],
  );
  return { data, state, reload: load, change };
}

/** The signed-in account: address, how the person signs in, and what they can do with it. */
export function useAccount(basePath = "/api/auth"): Resource & { account: Account | null } {
  const { data, state, load } = useResource(basePath, "/account", parseAccount);
  return { account: data, state, reload: load };
}

/** The person's last sign-ins, sign-outs and changes. */
export function useActivity(basePath = "/api/auth"): Resource & { activity: ActivityItem[] | null } {
  const { data, state, load } = useResource(basePath, "/activity", parseActivity);
  return { activity: data, state, reload: load };
}

export interface UseSessions extends Resource {
  sessions: SessionItem[] | null;
  /** Ends one. Throws `AuthError`, with status 404 for one that has ended already. */
  end(id: string): Promise<void>;
  /** Ends all but this one. */
  endOthers(): Promise<void>;
}

/** The person's open sessions. */
export function useSessions(basePath = "/api/auth"): UseSessions {
  const { data, state, reload, change } = useEditable(basePath, "/sessions", parseSessions);
  return {
    sessions: data,
    state,
    reload,
    end: (id) => change(() => post(basePath, "/sessions/revoke", { id })),
    endOthers: () => change(() => post(basePath, "/sessions/revoke-others")),
  };
}

export interface UsePasskeys extends Resource {
  passkeys: PasskeyItem[] | null;
  /**
   * Asks the browser for a new passkey. All three throw `AuthError`; with the key `fresh_required` the person has to
   * sign in again first, or, in passkey-only mode, confirm with `confirmPasskey()`.
   */
  add(): Promise<void>;
  rename(id: string, name: string): Promise<void>;
  remove(id: string): Promise<void>;
}

/** The person's passkeys for this app. */
export function usePasskeys(basePath = "/api/auth"): UsePasskeys {
  const { data, state, reload, change } = useEditable(basePath, "/passkeys", parsePasskeys);
  return {
    passkeys: data,
    state,
    reload,
    add: () => change(() => addPasskey(basePath)),
    rename: (id, name) => change(() => post(basePath, "/passkeys/rename", { id, name })),
    remove: (id) => change(() => post(basePath, "/passkeys/delete", { id })),
  };
}
