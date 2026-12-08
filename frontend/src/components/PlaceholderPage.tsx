export function PlaceholderPage({
  phase,
  title,
  description,
  features,
}: {
  phase: string;
  title: string;
  description: string;
  features: string[];
}) {
  return (
    <div className="flex min-h-[420px] flex-1 items-center justify-center p-4">
      <div className="card-surface w-full max-w-lg p-6">
        <div className="mb-2 inline-block rounded-full bg-accent/15 px-3 py-0.5 text-xs font-semibold text-accent">
          {phase} 即將推出
        </div>
        <h2 className="mb-2 text-xl font-bold text-ink">{title}</h2>
        <p className="mb-4 text-sm leading-relaxed text-muted">{description}</p>
        <ul className="space-y-2 border-t border-line pt-4 text-xs text-ink">
          {features.map((f) => (
            <li key={f} className="flex items-start gap-2">
              <span className="text-accent">•</span>
              <span>{f}</span>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
