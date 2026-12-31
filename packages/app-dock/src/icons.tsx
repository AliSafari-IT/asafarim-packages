/** Small line icons for common categories. They take the colour of the text around them. */
import type { ReactNode } from "react";

const icon = (children: ReactNode) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="1.75"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    {children}
  </svg>
);

/** Apps that hang under one address, such as subdomains. */
export const NetworkIcon = () =>
  icon(
    <>
      <rect x="9" y="3" width="6" height="6" rx="1.25" />
      <rect x="3" y="15" width="6" height="6" rx="1.25" />
      <rect x="15" y="15" width="6" height="6" rx="1.25" />
      <path d="M12 9v3M6 15v-1.5A1.5 1.5 0 0 1 7.5 12h9a1.5 1.5 0 0 1 1.5 1.5V15" />
    </>,
  );

/** Apps with a web address of their own. */
export const GlobeIcon = () =>
  icon(
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c5 5.5 5 12.5 0 18M12 3c-5 5.5-5 12.5 0 18" />
    </>,
  );

/** Android apps. */
export const AndroidIcon = () =>
  icon(
    <>
      <path d="M3 17.5a9 9 0 0 1 18 0ZM7.5 9.7 5.75 6.75M16.5 9.7l1.75-2.95" />
      <path d="M8.5 14h.01M15.5 14h.01" strokeWidth="2.25" />
    </>,
  );

/** Favorites. */
export const StarIcon = () =>
  icon(<path d="m12 3.5 2.6 5.4 5.9.8-4.3 4.1 1 5.9L12 16.9l-5.2 2.8 1-5.9L3.5 9.7l5.9-.8Z" />);
