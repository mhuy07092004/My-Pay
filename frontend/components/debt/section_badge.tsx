import { contrastText } from '../../src/lib/debtSections'

type SectionBadgeProps = {
  name: string
  color: string
  className?: string
}

export function SectionBadge({ name, color, className = '' }: SectionBadgeProps) {
  const text = contrastText(color)
  return (
    <span
      className={`inline-flex max-w-full items-center rounded-full px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${className}`}
      style={{ backgroundColor: color, color: text }}
    >
      <span className="truncate">{name}</span>
    </span>
  )
}