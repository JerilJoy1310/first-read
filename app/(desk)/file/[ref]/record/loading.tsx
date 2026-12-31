export default function Loading() {
  return (
    <div className="doc-page" aria-busy="true">
      <div className="skeleton head" />
      {[92, 76, 84, 60, 88].map((w) => <div key={w} className="skeleton" style={{ width: `${w}%` }} />)}
    </div>
  );
}
