import { NAME } from "./data.ts";

export type PageId = "home" | "gallery" | "tests";

const LINKS = [
  { href: "gallery.html", label: "Libraries", page: "gallery" },
  { href: "tests.html", label: "Tests", page: "tests" },
  { href: "index.html#numbers", label: "Benchmarks", page: null },
  { href: "index.html#switch", label: "Install", page: null },
] as const;

export function Header({ page }: { page: PageId }) {
  return (
    <header className="top">
      <div className="top-in">
        <a className="mark" href="index.html">
          {NAME.toLowerCase()}
        </a>
        <nav aria-label="Primary">
          {LINKS.map((link) => (
            <a key={link.href} href={link.href} aria-current={link.page === page ? "page" : null}>
              {link.label}
            </a>
          ))}
        </nav>
      </div>
    </header>
  );
}

export function Footer() {
  return (
    <footer>
      <p className="mark">{NAME.toLowerCase()}</p>
      <p>MIT licensed. Version 0.0.1: run your own test suite before you ship it.</p>
    </footer>
  );
}
