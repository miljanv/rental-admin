import type { Correction } from '@/features/driver-workplace/lib/corrections';
import { formatDateTime } from '@/lib/format';

/** "Izmenjeno u kancelariji" with what the driver had sent, field by field. */
export function OfficeCorrections({
  editedAt,
  corrections,
}: {
  editedAt: string | null;
  corrections: Correction[];
}) {
  if (!editedAt || corrections.length === 0) {
    return null;
  }

  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
      <p className="font-medium">Izmenjeno u kancelariji · {formatDateTime(editedAt)}</p>
      <ul className="text-muted-foreground mt-1 space-y-0.5 text-xs">
        {corrections.map((row) => (
          <li key={row.label}>
            {row.label}: vozač je uneo <span className="line-through">{row.from}</span>, sada{' '}
            <span className="text-foreground font-medium">{row.to}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}
