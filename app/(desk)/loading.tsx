import { Lines } from "@/components/Lines";

export default function Loading() {
  return (
    <div className="page" aria-busy="true">
      <div className="page-head"><div className="skeleton head" /></div>
      <Lines rows={4} />
      <Lines rows={3} />
    </div>
  );
}
