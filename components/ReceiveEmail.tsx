"use client";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { working } from "@/lib/working";

interface Sample {
  key: string;
  label: string;
  subject: string;
  broker: string;
  files: number;
  here: boolean;
}

/** Stands in for the shared inbox: lets a new email arrive, and the agents start on it at once. */
export function ReceiveEmail({ samples }: { samples: Sample[] }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [own, setOwn] = useState(false);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");

  async function send(form: FormData, key: string) {
    setBusy(key);
    setError("");
    try {
      const res = await working(fetch("/api/emails", { method: "POST", body: form }));
      const j = await res.json().catch(() => ({ error: res.status === 413 ? "The attachments are too large. Keep them under 4 MB in total." : "That did not go through. Try again." }));
      if (!res.ok) throw new Error(j.error);
      dialog.current?.close();
      router.push(`/file/${j.ref}`);
      router.refresh(); // so that the desk behind it knows about the new file too
    } catch (e) {
      setError(e instanceof Error ? e.message : "That did not go through. Try again.");
      setBusy("");
    }
  }
  const sendSample = (key: string) => {
    const f = new FormData();
    f.set("sample", key);
    void send(f, key);
  };

  return (
    <>
      <button className="btn" onClick={() => { setOwn(false); setError(""); setBusy(""); dialog.current?.showModal(); }}>Receive an email</button>
      <dialog ref={dialog} aria-labelledby="receive-title">
        <div className="sheet" style={{ border: 0 }}>
          <header>
            <h2 id="receive-title">{own ? "Write to the shared inbox" : "Choose an email to arrive"}</h2>
            <button className="link" onClick={() => dialog.current?.close()}>Close</button>
          </header>
          {error && <p className="error" style={{ margin: "14px 20px 0" }}>{error}</p>}
          {!own ? (
            <>
              <ul className="choices">
                {samples.map((s) => (
                  <li key={s.key}>
                    <button disabled={Boolean(busy)} onClick={() => sendSample(s.key)}>
                      <strong>{s.label}</strong>
                      <span className="small quiet" style={{ display: "block" }}>
                        {s.subject}. {s.broker}, {s.files ? `${s.files} attachments` : "no attachments"}{s.here ? ". Already sent once" : ""}{busy === s.key ? ". Sending" : ""}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
              <div className="pad">
                <button className="link" onClick={() => setOwn(true)}>Write your own and attach files</button>
                <p className="small quiet" style={{ marginTop: 6 }}>The agents start reading as soon as it arrives. Each one is read live.</p>
              </div>
            </>
          ) : (
            <form className="pad stack" onSubmit={(e) => { e.preventDefault(); void send(new FormData(e.currentTarget), "own"); }}>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12 }}>
                <label className="field"><span>Broker&rsquo;s name</span><input className="input" name="fromName" defaultValue="Claire Donnelly" /></label>
                <label className="field"><span>Broker&rsquo;s email</span><input className="input" name="fromEmail" type="email" required defaultValue="claire.donnelly@haldenbrokerage.example" /></label>
              </div>
              <label className="field"><span>Subject</span><input className="input" name="subject" placeholder="New submission: " /></label>
              <label className="field"><span>Message</span><textarea name="body" rows={6} placeholder="What the broker writes" /></label>
              <label className="field">
                <span>Attachments</span>
                <small>PDF, Excel, CSV, Word, text or images. Up to 10 files and 4 MB in total. Please use made-up documents.</small>
                <input name="files" type="file" multiple accept=".pdf,.xlsx,.xls,.csv,.docx,.txt,.eml,.png,.jpg,.jpeg" />
              </label>
              <div className="row">
                <button className="btn primary" disabled={Boolean(busy)}>{busy ? "Sending" : "Send to the inbox"}</button>
                <button type="button" className="link" onClick={() => setOwn(false)}>Back to the samples</button>
              </div>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
