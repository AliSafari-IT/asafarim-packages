"use client";
/**
 * `@asafarim/app-dock`: a floating column of app logos, grouped in categories. The app passes in the groups, names,
 * addresses and logos; the package knows no app by itself. Without JavaScript the links still work.
 */
import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
} from "react";

export { AndroidIcon, GlobeIcon, NetworkIcon } from "./icons.tsx";

export interface DockApp {
  /** Unique in the dock. */
  id: string;
  /** Shown in the tooltip, and read out as the name of the link. */
  name: string;
  href: string;
  /** The address of an image, or an element such as an inline SVG. */
  icon: ReactNode;
}

export interface DockGroup {
  id: string;
  /** Name of the category: the tooltip of its icon, and read out as the name of the list. */
  label: string;
  /** The address of an image, or an element such as `<GlobeIcon />`. */
  icon: ReactNode;
  apps: readonly DockApp[];
}

export interface AppDockProps {
  /** In the order to show them. A group without apps is left out. */
  groups: readonly DockGroup[];
  /** Name of the navigation landmark. */
  label?: string;
  /** Text of the link that jumps past the dock. It shows only with keyboard focus. */
  skipLabel?: string;
  /** The app the visitor is in now. */
  currentId?: string;
  className?: string;
}

interface Tip {
  key: string;
  name: string;
  top: number;
  left: number;
}

/** Everything in the list with a tooltip: the category icons and the apps. */
const ITEMS = "[data-dock-tip]";
const FOCUS_KEYS = ["ArrowUp", "ArrowDown", "Home", "End"];

function Chevron({ up }: { up?: boolean }) {
  return (
    <svg viewBox="0 0 16 16" aria-hidden="true">
      <path d={up ? "m4 10 4-4 4 4" : "m4 6 4 4 4-4"} />
    </svg>
  );
}

const picture = (icon: ReactNode) => (typeof icon === "string" ? <img src={icon} alt="" draggable={false} /> : icon);

export function AppDock({ groups, label = "Apps", skipLabel = "Skip the apps", currentId, className }: AppDockProps) {
  const uid = useId();
  const nav = useRef<HTMLElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ up: false, down: false });
  const [tip, setTip] = useState<Tip | null>(null);

  const measure = useCallback(() => {
    const el = scroller.current;
    if (!el) return;
    // One pixel of slack: scrollTop has fractions on zoomed and high-density screens.
    const up = el.scrollTop > 1;
    const down = el.scrollTop + el.clientHeight < el.scrollHeight - 1;
    setMore((was) => (was.up === up && was.down === down ? was : { up, down }));
  }, []);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    for (const child of el.children) observer.observe(child);
    return () => observer.disconnect();
  }, [measure, groups]);

  const open = tip !== null;
  useEffect(() => {
    if (!open) return;
    const close = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape") setTip(null);
    };
    // A tap elsewhere: not every touch browser moves the focus, so there may be no blur.
    const away = (event: PointerEvent) => {
      if (!nav.current?.contains(event.target as Node)) setTip(null);
    };
    document.addEventListener("keydown", close);
    document.addEventListener("pointerdown", away);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("pointerdown", away);
    };
  }, [open]);

  /** The tooltip hangs on the nav, not in the scrolling list, which would cut it off. */
  const showTip = (item: HTMLElement) => {
    const box = item.getBoundingClientRect();
    const view = scroller.current!.getBoundingClientRect();
    const middle = box.top + box.height / 2;
    if (middle < view.top || middle > view.bottom) return setTip(null);
    const origin = nav.current!.getBoundingClientRect();
    setTip({
      key: item.dataset.dockTip!,
      name: item.getAttribute("aria-label")!,
      top: middle - origin.top,
      left: box.right - origin.left,
    });
  };

  const showTipOnFocus = (event: FocusEvent<HTMLElement>) => {
    if (event.currentTarget.matches(":focus-visible")) showTip(event.currentTarget);
  };

  const onScroll = () => {
    measure();
    if (!tip) return;
    const items = scroller.current!.querySelectorAll<HTMLElement>(ITEMS);
    const item = [...items].find((i) => i.dataset.dockTip === tip.key);
    if (item) showTip(item);
  };

  const scroll = (direction: 1 | -1) => {
    const el = scroller.current!;
    const calm = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollBy({ top: direction * el.clientHeight * 0.6, behavior: calm ? "auto" : "smooth" });
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (!FOCUS_KEYS.includes(event.key) || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    const items = [...scroller.current!.querySelectorAll<HTMLElement>(ITEMS)];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (at < 0) return;
    event.preventDefault();
    const next = { ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: items.length - 1 }[event.key]!;
    items[next]?.focus();
  };

  const shown = groups.filter((group) => group.apps.length > 0);
  if (shown.length === 0) return null;

  // The chevrons are for the pointer. The keyboard and a screen reader reach every link without them.
  const chevron = (direction: 1 | -1) => (
    <button
      type="button"
      className={`app-dock__chevron app-dock__chevron--${direction < 0 ? "up" : "down"}`}
      aria-hidden="true"
      tabIndex={-1}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => scroll(direction)}
    >
      <Chevron up={direction < 0} />
    </button>
  );

  return (
    <nav
      ref={nav}
      className={className ? `app-dock ${className}` : "app-dock"}
      aria-label={label}
      onPointerOver={(event) => {
        if (event.pointerType === "touch") return;
        const target = event.target as Element;
        const item = target.closest<HTMLElement>(ITEMS);
        if (item) showTip(item);
        else if (!target.closest(".app-dock__tip")) setTip(null);
      }}
      onPointerLeave={() => setTip(null)}
      onBlur={() => setTip(null)}
      onKeyDown={onKeyDown}
    >
      <a className="app-dock__skip" href={`#${uid}end`}>
        {skipLabel}
      </a>
      <div
        ref={scroller}
        className="app-dock__scroller"
        data-more-up={more.up || undefined}
        data-more-down={more.down || undefined}
        onScroll={onScroll}
      >
        <div className="app-dock__groups">
          {shown.map((group) => (
            <div key={group.id} className="app-dock__group">
              {/* A button, so that a finger and the keyboard can ask for the name too. */}
              <button
                type="button"
                id={`${uid}${group.id}`}
                className="app-dock__category"
                aria-label={group.label}
                data-dock-tip={`group ${group.id}`}
                onClick={(event) => showTip(event.currentTarget)}
                onFocus={showTipOnFocus}
              >
                <span className="app-dock__category-icon" aria-hidden="true">
                  {picture(group.icon)}
                </span>
              </button>
              <ul className="app-dock__list" aria-labelledby={`${uid}${group.id}`}>
                {group.apps.map((app) => (
                  <li key={app.id}>
                    <a
                      className="app-dock__app"
                      href={app.href}
                      aria-label={app.name}
                      aria-current={app.id === currentId ? "true" : undefined}
                      data-dock-app={app.id}
                      data-dock-tip={`app ${app.id}`}
                      draggable={false}
                      onFocus={showTipOnFocus}
                    >
                      <span className="app-dock__icon" aria-hidden="true">
                        {picture(app.icon)}
                      </span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      {more.up ? chevron(-1) : null}
      {more.down ? chevron(1) : null}
      {tip ? (
        // The link or button already carries the name, so the tooltip is only for the eye.
        <div className="app-dock__tip" aria-hidden="true" style={{ top: tip.top, left: tip.left }}>
          <span>{tip.name}</span>
        </div>
      ) : null}
      <span id={`${uid}end`} tabIndex={-1} />
    </nav>
  );
}
