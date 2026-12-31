import type { Metadata } from "next";
import { FileTable } from "@/components/FileTable";
import { ReceiveEmail } from "@/components/ReceiveEmail";
import { Live } from "@/components/Live";
import { agentsHeld } from "@/lib/approval";
import { currentGuide, firstPapers, listDecisions, listSubmissions } from "@/lib/db/store";
import { groupsFor } from "@/lib/desk-view";
import { plural } from "@/lib/domain/format";
import { brokerOf, SAMPLES } from "@/lib/samples";
import { Papers } from "@/components/Warm";
import { needSession } from "@/lib/session";

export const metadata: Metadata = { title: "Desk" };
export default async function Desk() {
  const { ws, person, stamp } = await needSession();
  const [all, guide, decisions, papers, held] = await Promise.all([listSubmissions(ws), currentGuide(ws), listDecisions(ws), firstPapers(ws), agentsHeld(ws)]);
  const last = new Map(decisions.map((d) => [d.ref, d]));
  const groups = groupsFor(person, all);
  const mine = groups[0].items.length;
  const waiting = all.filter((s) => s.state === "broker").length;
  const worker = person.role === "assistant" || person.level > 0;
  const samples = SAMPLES.filter((c) => c.group === "live").map((c) => ({ key: c.key, label: c.label!, subject: c.subject, broker: brokerOf(c).name, files: c.files.length, here: all.some((s) => s.sample === c.key) }));

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>{worker ? (mine ? `${plural(mine, "file")} ${mine === 1 ? "needs" : "need"} you` : "Nothing needs you right now") : "The desk"}</h1>
          <p>
            {person.role === "assistant"
              ? `The agents have read everything in the inbox. What is here is what they could not settle${waiting ? `, and ${plural(waiting, "file")} waiting for a broker` : ""}. Oldest first.`
              : person.level > 0
                ? "Files reach you once they are complete, or once it is clear that nothing missing would change the answer. Oldest first."
                : "Every submission and where it has got to."}
          </p>
        </div>
        <ReceiveEmail samples={samples} />
      </div>
      {held && <p className="error" style={{ marginBottom: 16 }}>{held}</p>}
      {groups.map((g, i) =>
        g.items.length || (i === 0 && worker) ? (
          <section className="sheet" key={g.title} aria-label={g.title}>
            <header>
              <h2>{g.title}</h2>
              {g.items.length > 0 && <p>{plural(g.items.length, "file")}</p>}
            </header>
            {g.items.length ? <FileTable items={g.items} guide={guide.body} decisions={last} /> : <p className="empty">{g.empty}</p>}
          </section>
        ) : null,
      )}
      <Papers urls={groups.flatMap((g) => g.items).flatMap((s) => papers.filter((p) => p.ref === s.ref)).slice(0, 10).map((p) => `/api/doc/${p.ref}/${p.id}?v=${p.print}`)} />
      <Live stamp={stamp} every={all.some((s) => s.state === "reading") ? 2000 : undefined} />
    </div>
  );
}
