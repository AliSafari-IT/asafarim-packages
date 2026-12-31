/**
 * `@asafarim/app-dock/arrange`: which apps the dock shows, and in which order. A plain function without React, so a
 * server can use it too, for example to leave out apps before they reach the browser.
 */
import type { ReactNode } from "react";

import type { DockApp, DockGroup } from "./index.tsx";

export interface Arrangement<App extends DockApp = DockApp> {
  /** Leave out what returns false. This only hides a link: the app behind it still has to check who opens it. */
  show?: (app: App) => boolean;
  /** Ids in the order the person wants. Apps that are not in it come after, in their own order. */
  order?: readonly string[];
  /** Ids of favorites, in order. They move from their category to one in front. An unknown id is skipped. */
  favorites?: readonly string[];
  /** The category for the favorites. Without it, favorites stay where they are. */
  favoritesGroup?: { label: string; icon: ReactNode; id?: string };
}

/** A new list of groups; the one you pass in stays as it is. */
export function arrangeDock<App extends DockApp>(
  groups: readonly (Omit<DockGroup, "apps"> & { apps: readonly App[] })[],
  { show = () => true, order = [], favorites = [], favoritesGroup }: Arrangement<App>,
): DockGroup[] {
  const place = new Map(order.map((id, i) => [id, i]));
  const placeOf = (app: App) => place.get(app.id) ?? Infinity;
  const visible = groups.map((group) => ({
    ...group,
    apps: group.apps
      .filter(show)
      // Equal for two apps without a place: `sort` keeps their order.
      .sort((a, b) => (placeOf(a) === placeOf(b) ? 0 : placeOf(a) - placeOf(b))),
  }));
  if (!favoritesGroup) return visible;
  const wanted = new Set(favorites);
  const known = new Map(visible.flatMap((group) => group.apps).map((app) => [app.id, app]));
  return [
    {
      id: "favorites",
      ...favoritesGroup,
      apps: [...wanted].flatMap((id) => known.get(id) ?? []),
    },
    ...visible.map((group) => ({ ...group, apps: group.apps.filter((app) => !wanted.has(app.id)) })),
  ];
}
