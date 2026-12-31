"use client";
import Link, { useLinkStatus } from "next/link";
import type { ComponentProps } from "react";
import { useWorking } from "@/lib/working";

/**
 * A link inside the desk. The page behind it is fetched as soon as the link is on screen, so opening it
 * is immediate. The page then checks for itself that nothing has changed since (see Live).
 */
export function Go({ children, ...props }: ComponentProps<typeof Link>) {
  return <Link prefetch={true} {...props}>{children}<Heard /></Link>;
}

function Heard() {
  useWorking(useLinkStatus().pending);
  return null;
}
