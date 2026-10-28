interface ListPageSkeletonProps {
  loadingLabel: string;
}

const pulse = 'animate-pulse rounded bg-white/[0.06]';

// Esqueleto aberto: barra de busca e linhas separadas por linha fina (como a lista final).
const ListPageSkeleton = ({ loadingLabel }: ListPageSkeletonProps) => (
  <div className="space-y-4" aria-busy="true" aria-label={loadingLabel}>
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div className="h-10 w-full animate-pulse rounded-lg bg-white/[0.045] sm:w-[22rem]" />
      <p className="text-[13px] text-text-secondary" aria-live="polite">{loadingLabel}</p>
    </div>

    <div>
      <div className="hidden gap-6 border-b border-line pb-2.5 md:flex">
        <span className={`${pulse} h-3 w-20`} />
        <span className={`${pulse} h-3 w-16`} />
        <span className={`${pulse} ml-auto h-3 w-14`} />
      </div>
      {Array.from({ length: 6 }, (_, rowIndex) => (
        <div key={rowIndex} className="flex items-center gap-3 border-b border-line py-4 last:border-b-0">
          <span className="flex min-w-0 flex-1 flex-col gap-2">
            <span className={`${pulse} h-3.5 ${rowIndex % 2 ? 'w-2/5' : 'w-1/2'}`} />
            <span className="h-3 w-1/4 animate-pulse rounded bg-white/[0.04]" />
          </span>
          <span className={`${pulse} hidden h-3.5 w-20 md:block`} />
          <span className={`${pulse} h-3.5 w-16`} />
        </div>
      ))}
    </div>
  </div>
);

export default ListPageSkeleton;
