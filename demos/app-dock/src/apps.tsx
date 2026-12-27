import { AndroidIcon, type DockGroup, GlobeIcon, NetworkIcon } from "@asafarim/app-dock";

/** Made-up apps, each with a colour and one line drawing as its logo. */
const logo = (color: string, d: string) => (
  <svg viewBox="0 0 28 28" aria-hidden="true">
    <rect width="28" height="28" rx="7" fill={color} />
    <path d={d} fill="none" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);

const app = (name: string, color: string, d: string) => {
  const id = name.toLowerCase();
  return { id, name, href: `#${id}`, icon: logo(color, d) };
};

export const GROUPS: DockGroup[] = [
  {
    id: "workspace",
    label: "Workspace",
    icon: <NetworkIcon />,
    apps: [
      app("Notes", "#0f766e", "M9 8h10M9 13h10M9 18h6"),
      app("Tasks", "#6d28d9", "m8 14 4 4 8-9"),
      app("Calendar", "#b91c1c", "M7 9h14v12H7zM7 13h14M11 6v4M17 6v4"),
      app("Charts", "#1d4ed8", "M8 20v-5M14 20V8M20 20v-8"),
      app("Mail", "#a16207", "M6 9h16v11H6zM6 10l8 6 8-6"),
    ],
  },
  {
    id: "websites",
    label: "Websites",
    icon: <GlobeIcon />,
    apps: [
      app("Weather", "#0369a1", "M9 19h10a4 4 0 0 0 0-8 6 6 0 0 0-11 2 3 3 0 0 0 1 6z"),
      app("Shop", "#be185d", "M8 11h12l-1 10H9zM11 11a3 3 0 0 1 6 0"),
      app("Atlas", "#15803d", "m7 9 5-2 4 2 5-2v12l-5 2-4-2-5 2zM12 7v12M16 9v12"),
      app("Radio", "#334155", "M7 12h14v9H7zM9 12l9-5M17 16.5h.01"),
    ],
  },
  {
    id: "android",
    label: "Android apps",
    icon: <AndroidIcon />,
    apps: [
      app("Steps", "#c2410c", "M7 21h4v-4h4v-4h4V9h3"),
      app("Focus", "#4338ca", "M14 6a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM14 10v4l3 2"),
      app("Garden", "#4d7c0f", "M14 22V12M14 14c-5 0-6-3-6-6 4 0 6 2 6 6zM14 12c0-3 2-5 6-5 0 4-2 6-6 6"),
    ],
  },
];
