import Link from "next/link";

export default function NotFound() {
  return (
    <main className="page" style={{ paddingTop: 80 }}>
      <h1>There is no page here</h1>
      <p style={{ margin: "10px 0 22px" }}>If you followed a link to a file, it may be on someone else&rsquo;s copy of the desk. Each visitor has their own.</p>
      <Link href="/desk" className="btn primary">Go to the desk</Link>
    </main>
  );
}
