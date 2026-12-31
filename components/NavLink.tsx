"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const path = usePathname();
  const here = path === href || (href === "/desk" && path.startsWith("/file") && !path.endsWith("/record")) || (href === "/records" && path.endsWith("/record"));
  return <Link href={href} aria-current={here ? "page" : undefined}>{children}</Link>;
}
