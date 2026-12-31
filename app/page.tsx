import { SignIn } from "@/components/SignIn";
import { money } from "@/lib/domain/format";
import { FIRST_GUIDE } from "@/lib/domain/guide";
import { setupStatus } from "@/lib/workspace";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export default async function Door() {
  const { ready } = await setupStatus();
  return (
    <main className="door">
      <div>
        <span className="brand" style={{ fontSize: 22 }}>First Read</span>
        <h1>Agents do the first read. A person makes every decision.</h1>
        <p className="lead">Tarnfield&rsquo;s submission desk. A broker&rsquo;s email becomes a prepared file in under a minute, with the source of every fact one click away.</p>
        <ul className="legend">
          <li>
            <span><span className="agent-mark">Year built 1998</span></span>
            <span>Yellow marks what an agent read.</span>
          </li>
          <li>
            <span className="signature">Owen Blake</span>
            <span>Blue ink is what a person did.</span>
          </li>
        </ul>
      </div>
      <div>
        <SignIn ready={ready} limits={FIRST_GUIDE.authority.slice(0, 2).map((a) => money(a.maxTotal))} />
        <p className="small quiet" style={{ marginTop: 14 }}>Tarnfield is fictional and so is everyone in these files. No email leaves this demo. You get your own copy of the desk, so nothing you do affects anyone else.</p>
      </div>
    </main>
  );
}
