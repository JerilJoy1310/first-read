import type { Metadata } from "next";
import { GuideEditor } from "@/components/GuideEditor";
import { Shell } from "@/components/Shell";
import { listGuides } from "@/lib/db/store";
import { needSession } from "@/lib/session";

export const metadata: Metadata = { title: "Appetite guide" };

export default async function GuidePage() {
  const { ws, person } = await needSession();
  const versions = await listGuides(ws);
  const now = versions[0];
  return (
    <Shell person={person}>
      <div className="page">
        <div className="page-head">
          <div>
            <h1>Appetite guide</h1>
            <p>{person.role === "cuo" ? "Change a number and see at once which files on the desk would be treated differently. Nothing changes until you publish." : "The rules every submission is checked against. The Chief Underwriting Officer owns them."}</p>
          </div>
          <p className="tag" style={{ margin: 0 }}>Version {now.version}</p>
        </div>
        <GuideEditor key={now.version} guide={now.body} version={now.version} canEdit={person.role === "cuo"} history={versions.map((v) => ({ version: v.version, note: v.note, author: v.author, at: v.created_at.toISOString() }))} />
      </div>
    </Shell>
  );
}
