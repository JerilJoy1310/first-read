import Link from "next/link";
import type { Person } from "@/lib/domain/types";
import { NavLink } from "./NavLink";
import { WhoMenu } from "./WhoMenu";

const LINKS: { href: string; label: string; for: Person["role"][] }[] = [
  { href: "/desk", label: "Desk", for: ["assistant", "underwriter", "cuo", "operations", "compliance"] },
  { href: "/overview", label: "Overview", for: ["cuo", "operations"] },
  { href: "/records", label: "Records", for: ["compliance", "cuo", "operations", "underwriter"] },
  { href: "/guide", label: "Appetite guide", for: ["assistant", "underwriter", "cuo", "compliance", "operations"] },
  { href: "/checks", label: "Agent checks", for: ["compliance", "cuo", "operations"] },
  { href: "/policy-system", label: "Policy system", for: ["assistant", "underwriter", "operations"] },
];

export function Shell({ person, children }: { person: Person; children: React.ReactNode }) {
  return (
    <>
      <header className="bar no-print">
        <Link href="/desk" className="brand">First Read</Link>
        <nav aria-label="Main">
          {LINKS.filter((l) => l.for.includes(person.role)).map((l) => (
            <NavLink key={l.href} href={l.href}>{l.label}</NavLink>
          ))}
        </nav>
        <WhoMenu current={person.id} />
      </header>
      <main>{children}</main>
    </>
  );
}
