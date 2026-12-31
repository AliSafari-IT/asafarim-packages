"use client";
import { useAccess } from "@asafarim/access-control/react";
import { AppDock, GlobeIcon, NetworkIcon, arrangeDock } from "@asafarim/app-dock";

/** Shortcuts, some with the action a person needs. In a real app they lead to other apps, which check by themselves. */
const GROUPS = [
  {
    id: "work",
    label: "Work",
    icon: <NetworkIcon />,
    apps: [
      { id: "reports", name: "Reports", href: "/", icon: <GlobeIcon /> },
      { id: "people", name: "People", href: "/admin", icon: <NetworkIcon />, action: "access.manage" },
    ],
  },
];

/** Leaves out what this person cannot open. That is for the eye only: `/admin` checks again on the server. */
export function Dock() {
  const access = useAccess();
  const show = (app: { action?: string }) => !app.action || access.action(app.action).allowed;
  return <AppDock groups={arrangeDock(GROUPS, { show })} label="Shortcuts" />;
}
