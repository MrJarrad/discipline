export function ProjectReadView({ title, body, onClose }: { title: string; body: string; onClose: () => void }) {
  return (
    <div className="fixed inset-0 bg-[var(--paper)] p-[var(--space-4)]">
      <div className="text-2xl">{title}</div>
      <div>{body}</div>
    </div>
  );
}
