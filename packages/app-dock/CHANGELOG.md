# Changelog

## 0.3.0

- `layout`: `compact` with smaller logos, or `expanded` with the names beside them. The dock looks the same without it.
- `arrangeDock` leaves out apps, orders them and puts favorites in front. Also in `@asafarim/app-dock/arrange`, for a
  server.
- `favorites` and `onFavoritesChange`: a star beside each app in the expanded layout.
- `StarIcon`.
- A long name in a tooltip wraps instead of leaving a narrow window.

## 0.2.1

- A new README with animated illustrations, and keywords for the search on npm. The code is the same as in 0.2.0.

## 0.2.0

The first version on npm.

- A category shows an icon instead of its name. The name is in a tooltip, on hover, keyboard focus and tap.
- **Breaking:** every group needs an `icon`. `NetworkIcon`, `GlobeIcon` and `AndroidIcon` come with the package.
- Each category and its apps sit in a rounded panel, with a thin line under the icon. `--app-dock-group-bg` sets its
  background.
- The arrow keys, Home and End also stop at the category icons.

## 0.1.0

First version, never on npm.

- `AppDock`: a column of app logos in categories, with a tooltip beside the logo, its own scrolling with chevrons and
  edge fades, arrow keys and a skip link.
- `styles.css`: themed with `--app-dock-…` variables.
