# @asafarim/app-dock

[![npm version](https://img.shields.io/npm/v/@asafarim/app-dock.svg)](https://www.npmjs.com/package/@asafarim/app-dock)
[![CI](https://github.com/AliSafari-IT/asafarim-packages/actions/workflows/ci.yml/badge.svg)](https://github.com/AliSafari-IT/asafarim-packages/actions/workflows/ci.yml)
[![Demo](https://github.com/AliSafari-IT/asafarim-packages/actions/workflows/deploy.yml/badge.svg)](https://alisafari-it.github.io/asafarim-packages/app-dock/)
[![License: Apache 2.0](https://img.shields.io/badge/License-Apache_2.0-blue.svg)](https://github.com/AliSafari-IT/asafarim-packages/blob/main/LICENSE)
[![TypeScript](https://img.shields.io/badge/%3C%2F%3E-TypeScript-%230074c1.svg)](https://www.typescriptlang.org/)

All your apps, one dock. `app-dock` is a floating column of app logos for React, sorted in categories, for the side of a
page. Each logo is a link, and its name shows in a tooltip beside it.

**[Live demo](https://alisafari-it.github.io/asafarim-packages/app-dock/)** · **[Playground](https://alisafari-it.github.io/asafarim-packages/app-dock/#playground)** ·
**[Changelog](https://github.com/AliSafari-IT/asafarim-packages/blob/main/packages/app-dock/CHANGELOG.md)**

![A dock of app logos at the left of a web page. The pointer moves over the category icons and the logos, and the name of each one shows beside it](https://raw.githubusercontent.com/AliSafari-IT/asafarim-packages/main/packages/app-dock/docs/dock.svg)

## Features

- 🗂️ **Categories**: each one is a small rounded panel with an icon on top
- 🖼️ **Your logos and links**: you pass in the names, addresses and logos; the package fetches nothing and knows no app
- 🖱️ **Scrolls by itself**: wheel, touch or chevrons, with a fade only where there is more
- ⌨️ **Accessible**: real links, arrow keys, focus tooltips, a skip link and reduced motion
- ⭐ **Favorites and order**: optional, and stored by you
- ↔️ **Three layouts**: compact, normal, and expanded with names
- 🎨 **Your theme**: CSS variables for your design tokens; without them it follows light and dark
- ⚡ **Next.js ready**: it renders on the server, and the links work without JavaScript
- 📦 **Small**: no dependencies besides React

## Install

```bash
npm install @asafarim/app-dock
# or
pnpm add @asafarim/app-dock
# or
yarn add @asafarim/app-dock
```

It needs React 19. It renders on the server and works in Next.js.

## Quick start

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

## Props

| Prop                | What it does                                                                          |
| ------------------- | ------------------------------------------------------------------------------------- |
| `groups`            | The categories in order. A category without apps is left out                          |
| `label`             | Name of the navigation landmark, `Apps` by default                                    |
| `skipLabel`         | Text of the link that jumps past the dock, `Skip the apps` by default                 |
| `currentId`         | The app the visitor is in now. It gets an accent border and is announced as current   |
| `layout`            | `normal`, `compact` with smaller logos, or `expanded` with the names beside the logos |
| `favorites`         | Ids of the favorites, for the stars                                                   |
| `onFavoritesChange` | Shows a star beside each app when `expanded`, and receives the new list               |
| `favoriteLabel`     | Name of a star button, `Favorite: {name}` by default                                  |
| `className`         | Extra class on the dock                                                               |

`NetworkIcon`, `GlobeIcon`, `AndroidIcon` and `StarIcon` come with the package. A category icon can also be any other element or the
address of an image; an SVG with `stroke="currentColor"` follows the theme.

## Favorites, order and permissions

`arrangeDock` makes the list to show. It keeps nothing itself: you store the favorites and the order, for example with
the preferences of an account.

```tsx
import { AppDock, StarIcon, arrangeDock } from "@asafarim/app-dock";

const shown = arrangeDock(groups, {
  show: (app) => !app.permission || permissions.includes(app.permission),
  order: ["tasks", "notes"],
  favorites,
  favoritesGroup: { label: "Favorites", icon: <StarIcon /> },
});
<AppDock groups={shown} layout="expanded" favorites={favorites} onFavoritesChange={setFavorites} />;
```

`show` only hides a link. **The app behind it still has to check who opens it**, because anybody can type the address. On
a server, import `arrangeDock` from `@asafarim/app-dock/arrange`: what it leaves out never reaches the browser.

[examples/next-access](https://github.com/AliSafari-IT/asafarim-packages/tree/main/examples/next-access) shows a dock in
an app with accounts and roles.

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

![The same dock in a dark theme, a light theme and a purple brand theme, each set with CSS variables](https://raw.githubusercontent.com/AliSafari-IT/asafarim-packages/main/packages/app-dock/docs/themes.svg)

Point the variables at your own design tokens. Without them the dock follows the `color-scheme` of the page.

| Variable                                                       | Default                                     |
| -------------------------------------------------------------- | ------------------------------------------- |
| `--app-dock-bg`, `--app-dock-bg-hover`                         | Background of a button                      |
| `--app-dock-group-bg`                                          | Background of a category                    |
| `--app-dock-line`, `--app-dock-ink`, `--app-dock-muted`        | Borders, text, category icons               |
| `--app-dock-accent`                                            | Hover, focus, current                       |
| `--app-dock-shadow`                                            | A soft shadow                               |
| `--app-dock-size`, `--app-dock-icon-size`, `--app-dock-radius` | 2.75rem, 1.75rem, .8rem                     |
| `--app-dock-width`, `--app-dock-top`, `--app-dock-z`           | 5rem, 0px, 40; 4rem compact, 15rem expanded |

## Scrolling

![The dock scrolls from the top to the end. At the top only the lower chevron shows, in the middle both, at the end only the upper one](https://raw.githubusercontent.com/AliSafari-IT/asafarim-packages/main/packages/app-dock/docs/scrolling.svg)

When the logos do not fit, the dock scrolls by itself with the wheel, a finger or the chevrons, and the page stays where
it is. A chevron and a fade show only on an edge that has more behind it.

## Keyboard and accessibility

![Tab enters the dock at the first category, the arrow keys move from app to app, End jumps to the last app and Escape closes the tooltip](https://raw.githubusercontent.com/AliSafari-IT/asafarim-packages/main/packages/app-dock/docs/keyboard.svg)

| Key                            | What it does                                        |
| ------------------------------ | --------------------------------------------------- |
| <kbd>Tab</kbd>                 | Goes through the skip link, the categories and apps |
| <kbd>↑</kbd> <kbd>↓</kbd>      | Previous or next category or app                    |
| <kbd>Home</kbd> <kbd>End</kbd> | First or last one                                   |
| <kbd>Enter</kbd>               | Opens the app, or uses the skip link                |
| <kbd>Esc</kbd>                 | Closes the tooltip                                  |

- A tooltip shows on hover and keyboard focus, and for a category also on a tap.
- The dock is a navigation landmark, and the current app is announced as current.
- With `prefers-reduced-motion` nothing animates. It does not print.

## Licence

[Apache License 2.0](https://github.com/AliSafari-IT/asafarim-packages/blob/main/LICENSE). Made by [Ali Safari](https://github.com/AliSafari-IT). Something wrong or
missing? [Open an issue](https://github.com/AliSafari-IT/asafarim-packages/issues).
