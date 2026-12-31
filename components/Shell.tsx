import type { Person } from "@/lib/domain/types";
import { BusyBar } from "./BusyBar";
import { Go } from "./Go";
import { NavLink } from "./NavLink";
import { Warm } from "./Warm";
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
        <Go href="/desk" className="brand">First Read</Go>
        <nav aria-label="Main">
          {LINKS.filter((l) => l.for.includes(person.role)).map((l) => (
            <NavLink key={l.href} href={l.href}>{l.label}</NavLink>
          ))}
        </nav>
        <WhoMenu current={person.id} />
        <BusyBar />
      </header>
      <Warm />
      <main>{children}</main>
    </>
  );
}
