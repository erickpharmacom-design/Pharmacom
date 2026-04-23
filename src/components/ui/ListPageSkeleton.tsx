interface ListPageSkeletonProps {
  loadingLabel: string;
}

const pulseClass = 'animate-pulse rounded-xl bg-white/[0.06]';

const ListPageSkeleton = ({ loadingLabel }: ListPageSkeletonProps) => (
  <div className="space-y-4">
    <div className="flex items-center gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-4 py-3 text-sm text-text-secondary">
      <div className={`${pulseClass} h-2.5 w-2.5 rounded-full`} />
      {loadingLabel}
    </div>

    <div className="mb-4 flex flex-col gap-2 md:flex-row md:items-center md:justify-between">
      <div className="relative w-full md:max-w-md">
        <div className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 rounded-full bg-white/[0.08]" />
        <div className={`${pulseClass} h-[42px] w-full rounded-lg border border-white/5`} />
      </div>
      <div className={`${pulseClass} h-4 w-52`} />
    </div>

    <div className="overflow-hidden rounded-2xl border border-white/5">
      <table className="min-w-full table-grid text-sm">
        <thead className="bg-white/5">
          <tr>
            {Array.from({ length: 7 }).map((_, idx) => (
              <th key={idx}>
                <div className={`${pulseClass} h-3 ${idx === 6 ? 'w-10' : 'w-16'}`} />
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-white/5">
          {Array.from({ length: 6 }).map((_, rowIndex) => (
            <tr key={`skeleton-row-${rowIndex}`} className="transition-colors">
              {Array.from({ length: 7 }).map((__, colIndex) => (
                <td key={colIndex}>
                  <div className="space-y-2">
                    <div className={`${pulseClass} h-4 ${colIndex === 0 ? 'w-36' : 'w-28'}`} />
                    {colIndex < 3 && <div className={`${pulseClass} h-3 w-20`} />}
                  </div>
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>

    <div className="mt-4 flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
      <div className={`${pulseClass} h-4 w-64`} />
      <div className="flex items-center gap-2">
        <div className={`${pulseClass} h-9 w-24 rounded-lg`} />
        <div className={`${pulseClass} h-9 w-24 rounded-lg`} />
      </div>
    </div>
  </div>
);

export default ListPageSkeleton;
