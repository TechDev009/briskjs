import { NAME, REPO } from "./data.ts";

export type PageId = "home" | "gallery" | "tests";

const LINKS = [
  { href: "index.html#why", label: "Why", page: null },
  { href: "gallery.html", label: "Libraries", page: "gallery" },
  { href: "tests.html", label: "Tests", page: "tests" },
  { href: "index.html#numbers", label: "Benchmarks", page: null },
  { href: "index.html#switch", label: "Install", page: null },
] as const;

function Mark() {
  return (
    <a className="mark" href="index.html">
      <svg viewBox="0 0 32 32" aria-hidden="true">
        <defs>
          <linearGradient id="mark" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" className="stop-a" />
            <stop offset="1" className="stop-b" />
          </linearGradient>
        </defs>
        <rect width="32" height="32" rx="9" fill="url(#mark)" />
        <path d="M18.5 4.5 8 18h7l-2 9.5L24 13.5h-7z" className="bolt" />
      </svg>
      {NAME}
    </a>
  );
}

export function Header({ page }: { page: PageId }) {
  return (
    <header className="top">
      <div className="top-in wrap">
        <Mark />
        <nav aria-label="Primary">
          {LINKS.map((link) => (
            <a
              key={link.href}
              href={link.href}
              aria-current={link.page === page ? "page" : null}
              className={link.page === null ? "nav-extra" : ""}
            >
              {link.label}
            </a>
          ))}
        </nav>
        <a className="nav-repo" href={REPO}>
          <svg viewBox="0 0 16 16" aria-hidden="true">
            <path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.92-.89-1.17-.89-1.17-.73-.5.06-.49.06-.49.8.06 1.23.83 1.23.83.71 1.22 1.87.87 2.33.66.07-.52.28-.87.5-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.2c0 .21.15.46.55.38A8 8 0 0 0 8 0" />
          </svg>
          GitHub
        </a>
      </div>
    </header>
  );
}

const COLUMNS = [
  {
    title: "Evidence",
    links: [
      ["gallery.html", "Libraries"],
      ["tests.html", "Tests"],
      ["index.html#numbers", "Benchmarks"],
    ],
  },
  {
    title: "Project",
    links: [
      [REPO, "Source"],
      [`${REPO}/blob/main/CHANGELOG.md`, "Changelog"],
      [`${REPO}/blob/main/CONTRIBUTING.md`, "Contributing"],
    ],
  },
  {
    title: "Policy",
    links: [
      [`${REPO}/blob/main/SECURITY.md`, "Security"],
      [`${REPO}/blob/main/LICENSE`, "MIT license"],
    ],
  },
];

export function Footer() {
  return (
    <footer className="foot">
      <div className="foot-in wrap">
        <div>
          <Mark />
          <p>Version 0.0.1. Run your own test suite before you ship it.</p>
        </div>
        {COLUMNS.map((column) => (
          <nav key={column.title} aria-label={column.title}>
            <h2>{column.title}</h2>
            {column.links.map(([href, label]) => (
              <a key={href} href={href}>
                {label}
              </a>
            ))}
          </nav>
        ))}
      </div>
    </footer>
  );
}
