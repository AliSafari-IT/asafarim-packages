import { AppDock, StarIcon, arrangeDock } from "@asafarim/app-dock";
import { type CSSProperties, useEffect, useState } from "react";
import { GROUPS } from "./apps.tsx";
import { CodeBlock } from "./CodeBlock.tsx";

const REPO = "https://github.com/AliSafari-IT/asafarim-packages";
const DOCS = `${REPO}/tree/main/packages/app-dock#readme`;
const NPM = "https://www.npmjs.com/package/@asafarim/app-dock";
const THEME_KEY = "app-dock-demo-theme";

type Theme = "dark" | "light";
type Layout = "compact" | "normal" | "expanded";

const FEATURES = [
  ["Categories", "Each category is a small panel with an icon. Its name shows in a tooltip."],
  ["Your logos and links", "You pass in the names, addresses and logos. The package fetches nothing."],
  ["Scrolls by itself", "Wheel, touch or chevrons. A chevron and a fade show only where there is more."],
  ["Keyboard and screen readers", "Tab, arrow keys, Home and End. Escape closes a tooltip, and a link skips the dock."],
  ["Favorites and layouts", "Compact, normal, or expanded with names and stars. You store what people choose."],
  ["Your theme", "CSS variables take your design tokens. Without them it follows light and dark."],
  ["Works with Next.js", "It renders on the server, and the links work without JavaScript."],
] as const;

const USAGE = `import { AppDock, GlobeIcon } from "@asafarim/app-dock";
import "@asafarim/app-dock/styles.css";

const groups = [
  {
    id: "websites",
    label: "Websites",
    icon: <GlobeIcon />,
    apps: [
      { id: "shop", name: "Shop", href: "https://shop.example", icon: "/logos/shop.svg" },
      { id: "atlas", name: "Atlas", href: "https://atlas.example", icon: <AtlasLogo /> },
    ],
  },
];

export function Layout({ children }) {
  return (
    <div style={{ display: "flex" }}>
      <AppDock groups={groups} currentId="shop" />
      <main>{children}</main>
    </div>
  );
}`;

const DEFAULTS = { accent: "", size: 0, radius: 0.8, current: "notes", layout: "normal" as Layout };

function savedTheme(): Theme {
  try {
    return localStorage.getItem(THEME_KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function App() {
  const [theme, setTheme] = useState(savedTheme);
  const [accent, setAccent] = useState(DEFAULTS.accent);
  const [size, setSize] = useState(DEFAULTS.size);
  const [radius, setRadius] = useState(DEFAULTS.radius);
  const [current, setCurrent] = useState(DEFAULTS.current);
  const [layout, setLayout] = useState(DEFAULTS.layout);
  const [favorites, setFavorites] = useState<string[]>([]);
  const shown = arrangeDock(GROUPS, { favorites, favoritesGroup: { label: "Favorites", icon: <StarIcon /> } });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      // Without storage the choice lasts until the page closes.
    }
  }, [theme]);

  const variables: Record<string, string> = {
    ...(accent && { "--app-dock-accent": accent }),
    ...(size && {
      "--app-dock-size": `${size}rem`,
      "--app-dock-icon-size": `${Number((size * 0.64).toFixed(2))}rem`,
    }),
    "--app-dock-radius": `${radius}rem`,
  };
  const css = [".app-dock {", ...Object.entries(variables).map(([name, value]) => `  ${name}: ${value};`), "}"];
  const jsx = `<AppDock groups={groups}${current && ` currentId="${current}"`}${layout === "normal" ? "" : ` layout="${layout}"`} />`;

  const reset = () => {
    setAccent(DEFAULTS.accent);
    setSize(DEFAULTS.size);
    setRadius(DEFAULTS.radius);
    setCurrent(DEFAULTS.current);
    setLayout(DEFAULTS.layout);
    setFavorites([]);
  };

  return (
    <>
      <header className="nav">
        <a href="#top" className="brand">
          app<span>-dock</span> <small className="badge">v{__APP_VERSION__}</small>
        </a>
        <nav aria-label="Page">
          <a href="#playground" className="wide">
            Playground
          </a>
          <a href="#install" className="wide">
            Install
          </a>
          <a href={REPO}>GitHub</a>
          <a href={NPM}>npm</a>
          <button type="button" className="btn" onClick={() => setTheme(theme === "dark" ? "light" : "dark")}>
            {theme === "dark" ? "Light" : "Dark"} theme
          </button>
        </nav>
      </header>

      <div className="layout" style={variables as CSSProperties}>
        <AppDock
          groups={shown}
          label="Example apps"
          currentId={current}
          layout={layout}
          favorites={favorites}
          onFavoritesChange={setFavorites}
        />

        <main id="top">
          <section className="hero">
            <h1>
              All your apps, <span>one dock</span>
            </h1>
            <p className="lead">
              <strong>app-dock</strong> is a floating column of app logos for React, sorted in categories. It is the one
              on the left: hover a logo, scroll it, or reach it with the Tab key.
            </p>
            <CodeBlock title="terminal" code="npm install @asafarim/app-dock" />
          </section>

          <ul className="features">
            {FEATURES.map(([title, text]) => (
              <li key={title} className="card">
                <h2>{title}</h2>
                <p>{text}</p>
              </li>
            ))}
          </ul>

          <section id="playground">
            <h2>Playground</h2>
            <p className="lead">Change the dock on the left and copy the code. The apps in it are made up.</p>
            <div className="playground">
              <form className="card" onSubmit={(event) => event.preventDefault()}>
                <label>
                  Current app
                  <select value={current} onChange={(event) => setCurrent(event.target.value)}>
                    <option value="">None</option>
                    {GROUPS.map((group) => (
                      <optgroup key={group.id} label={group.label}>
                        {group.apps.map((app) => (
                          <option key={app.id} value={app.id}>
                            {app.name}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
                <label>
                  Layout
                  <select value={layout} onChange={(event) => setLayout(event.target.value as Layout)}>
                    <option value="compact">Compact</option>
                    <option value="normal">Normal</option>
                    <option value="expanded">Expanded, with stars for favorites</option>
                  </select>
                </label>
                <label>
                  Button size: {size ? `${size}rem` : "from the layout"}
                  <input
                    type="range"
                    min="2.25"
                    max="3.5"
                    step="0.25"
                    value={size || 2.75}
                    onChange={(event) => setSize(event.target.valueAsNumber)}
                  />
                </label>
                <label>
                  Corner radius: {radius}rem
                  <input
                    type="range"
                    min="0"
                    max="1.6"
                    step="0.2"
                    value={radius}
                    onChange={(event) => setRadius(event.target.valueAsNumber)}
                  />
                </label>
                <label>
                  Accent colour
                  <input
                    type="color"
                    value={accent || (theme === "dark" ? "#58a6ff" : "#0969da")}
                    onChange={(event) => setAccent(event.target.value)}
                  />
                </label>
                <button type="button" className="btn" onClick={reset}>
                  Reset
                </button>
              </form>
              <div className="stack">
                <CodeBlock title="tsx" code={jsx} />
                <CodeBlock title="css" code={css.join("\n")} />
              </div>
            </div>
          </section>

          <section id="install">
            <h2>Use it</h2>
            <p className="lead">
              It needs React 19. The <a href={DOCS}>documentation</a> lists every prop and CSS variable, and explains
              how to place the dock under a header and hide it on a phone.
            </p>
            <CodeBlock title="Layout.jsx" code={USAGE} />
          </section>

          <footer>
            <span>
              © {new Date().getFullYear()} <a href="https://github.com/AliSafari-IT">Ali Safari</a>, Apache License 2.0
            </span>
            <a href={`${REPO}/issues`}>Report an issue</a>
          </footer>
        </main>
      </div>
    </>
  );
}
