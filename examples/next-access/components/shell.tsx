"use client";
import { AccessProvider, useAccess } from "@asafarim/access-control/react";
import type { ReactNode } from "react";

import { Dock } from "./dock";

/** The same menu for everybody, without what this person cannot open. The pages check again on the server. */
const LINKS = [
  { href: "/", label: "Reports" },
  { href: "/access", label: "Your access" },
  { href: "/admin", label: "People", action: "access.manage" },
];

function Menu() {
  const access = useAccess();
  return (
    <nav aria-label="Main">
      {LINKS.filter((link) => !link.action || access.action(link.action).allowed).map((link) => (
        <a key={link.href} href={link.href}>
          {link.label}
        </a>
      ))}
    </nav>
  );
}

export function Shell({ children }: { children: ReactNode }) {
  return (
    <AccessProvider>
      <div className="with-dock">
        <Dock />
        <div className="shell">
          <Menu />
          <main>{children}</main>
        </div>
      </div>
    </AccessProvider>
  );
}
