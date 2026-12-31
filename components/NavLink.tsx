"use client";
import { usePathname } from "next/navigation";
import { Go } from "./Go";

export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const path = usePathname();
  const here = path === href || (href === "/desk" && path.startsWith("/file") && !path.endsWith("/record")) || (href === "/records" && path.endsWith("/record"));
  return <Go href={href} aria-current={here ? "page" : undefined}>{children}</Go>;
}
