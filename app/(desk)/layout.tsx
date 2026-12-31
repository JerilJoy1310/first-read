import { redirect } from "next/navigation";
import { Shell } from "@/components/Shell";
import { getSession } from "@/lib/session";

/** One setting for every page here, so they share a server that is already warm. Some pages start agent runs that outlive the response. */
export const maxDuration = 300;

/** The bar stays where it is while the page under it changes. */
export default async function DeskLayout({ children }: { children: React.ReactNode }) {
  const s = await getSession();
  if (!s) redirect("/");
  return <Shell person={s.person}>{children}</Shell>;
}
