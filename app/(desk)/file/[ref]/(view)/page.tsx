import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { FileView } from "@/components/file/FileView";
import { Reading } from "@/components/file/Reading";
import { getSubmission, latestRun } from "@/lib/db/store";
import { needSession } from "@/lib/session";
import { fileView } from "@/lib/view";
import { TryAgain } from "@/components/file/TryAgain";

type Props = { params: Promise<{ ref: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  return { title: `File ${(await params).ref}` };
}

export default async function FilePage({ params }: Props) {
  const ref = Number((await params).ref);
  const { ws, person, stamp } = await needSession(Number.isInteger(ref) ? ref : undefined);
  const s = Number.isInteger(ref) ? await getSubmission(ws, ref) : null;
  if (!s) notFound();

  if (s.state === "reading" || s.state === "failed" || !s.file) {
    const run = await latestRun(ws, ref);
    return (
      <div className="page" style={{ maxWidth: 820 }}>
        <div className="page-head">
          <div>
            <h1>{s.insured ?? s.subject}</h1>
            <p>From {s.broker}, submission {s.ref}.</p>
          </div>
        </div>
        {s.state === "failed" ? <TryAgain refNo={ref} why={run?.error ?? null} /> : <Reading refNo={ref} />}
      </div>
    );
  }
  return <FileView view={await fileView(ws, s, person, stamp)} />;
}
