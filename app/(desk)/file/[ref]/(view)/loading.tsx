import { Lines } from "@/components/Lines";

export default function Loading() {
  return (
    <div className="file" aria-busy="true">
      <div className="file-main">
        <div className="file-head"><div className="skeleton head" /></div>
        <Lines rows={2} />
        <Lines rows={5} />
      </div>
      <aside className="viewer" />
    </div>
  );
}
