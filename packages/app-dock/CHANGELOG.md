# Changelog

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
