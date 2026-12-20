type DebtProgressProps = {
  done: number
  total: number | null
  complete: boolean
}

export function DebtProgress({ done, total, complete }: DebtProgressProps) {
  if (total == null || total <= 0) return null
  const progressPct = Math.min(100, (done / total) * 100)
  return (
    <div
      className="mt-2 h-1.5 overflow-hidden rounded-full bg-[#27272A]"
      role="progressbar"
      aria-valuenow={done}
      aria-valuemin={0}
      aria-valuemax={total}
    >
      <div
        className={`h-full rounded-full transition-all ${complete ? 'bg-[#52525B]' : 'bg-[#C8E664]'}`}
        style={{ width: `${progressPct}%` }}
      />
    </div>
  )
}