# @asafarim/app-dock

**[Demo and playground](https://alisafari-it.github.io/asafarim-packages/app-dock/)**

A floating column of app logos for React, in categories, for the side of a page. Each category is a small
panel with an icon on top. Each logo is a link. The names of the apps and the categories show in a tooltip beside them.

You pass in the categories, names, addresses and logos. The package fetches nothing and knows no app by itself.

## Install

```bash
npm install @asafarim/app-dock
```

It needs React 19. It renders on the server and works in Next.js.

## Use

```tsx
import { AppDock, GlobeIcon } from "@asafarim/app-dock";
import "@asafarim/app-dock/styles.css";

const groups = [
  {
    id: "tools",
    label: "Tools",
    icon: <GlobeIcon />,
    apps: [
      { id: "notes", name: "Notes", href: "https://notes.example", icon: "/logos/notes.svg" },
      { id: "tasks", name: "Tasks", href: "https://tasks.example", icon: <TasksLogo /> },
    ],
  },
];

<div style={{ display: "flex" }}>
  <AppDock groups={groups} currentId="notes" />
  <main>…</main>
</div>;
```

| Prop        | What it does                                                                        |
| ----------- | ----------------------------------------------------------------------------------- |
| `groups`    | The categories in order. A category without apps is left out                        |
| `label`     | Name of the navigation landmark, `Apps` by default                                  |
| `skipLabel` | Text of the link that jumps past the dock, `Skip the apps` by default               |
| `currentId` | The app the visitor is in now. It gets an accent border and is announced as current |
| `className` | Extra class on the dock                                                             |

`NetworkIcon`, `GlobeIcon` and `AndroidIcon` come with the package. A category icon can also be any other element or the
address of an image; an SVG with `stroke="currentColor"` follows the theme.

## Place it

The dock is `position: sticky` and as tall as the window, so its parent has to be as tall as the page. A flex row with
the content does that. Under a sticky header, give the dock the height of the header:

```css
.app-dock {
  --app-dock-top: 4rem;
}

/* No room for it on a phone. */
@media (max-width: 45rem) {
  .app-dock {
    display: none;
  }
}
```

An ancestor with `overflow: hidden` stops it from sticking, and cuts off the tooltips.

## Theme

Point the variables at your own design tokens. Without them the dock follows the `color-scheme` of the page.

| Variable                                                       | Default                       |
| -------------------------------------------------------------- | ----------------------------- |
| `--app-dock-bg`, `--app-dock-bg-hover`                         | Background of a button        |
| `--app-dock-group-bg`                                          | Background of a category      |
| `--app-dock-line`, `--app-dock-ink`, `--app-dock-muted`        | Borders, text, category icons |
| `--app-dock-accent`                                            | Hover, focus, current         |
| `--app-dock-shadow`                                            | A soft shadow                 |
| `--app-dock-size`, `--app-dock-icon-size`, `--app-dock-radius` | 2.75rem, 1.75rem, .8rem       |
| `--app-dock-width`, `--app-dock-top`, `--app-dock-z`           | 5rem, 0px, 40                 |

## Behaviour

- When the logos do not fit, the dock scrolls by itself with the wheel, a finger or the chevrons. A chevron and a fade
  show only on an edge that has more behind it.
- A tooltip shows on hover and keyboard focus, and for a category also on a tap.
- Tab goes through the categories and links, the arrow keys, Home and End move between them, Escape closes the tooltip, and a skip link
  jumps past the dock.
- With `prefers-reduced-motion` nothing animates.
- It does not print.
