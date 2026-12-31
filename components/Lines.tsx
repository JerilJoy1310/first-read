/** An empty sheet with the lines ruled, shown for the moment before the page arrives. */
export function Lines({ rows }: { rows: number }) {
  return (
    <section className="sheet">
      {Array.from({ length: rows }, (_, i) => <div key={i} className="ruled"><div className="skeleton" style={{ width: `${[26, 34, 22, 30, 28][i % 5]}%` }} /><div className="skeleton" style={{ width: `${[46, 38, 52, 42, 48][i % 5]}%` }} /></div>)}
    </section>
  );
}
