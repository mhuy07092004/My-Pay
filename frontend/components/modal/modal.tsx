import { useEffect, type ReactNode } from 'react'

type ModalProps = {
  open: boolean
  ariaLabel: string
  onClose: () => void
  children: ReactNode
  footer?: ReactNode
  className?: string
}

export function Modal({ open, ariaLabel, onClose, children, footer, className = '' }: ModalProps) {
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [open, onClose])

  if (!open) return null

  return (
    <div className="fixed inset-0 z-50" onClick={onClose} role="presentation">
      <div aria-hidden className="absolute inset-0 bg-black/60" />
      <div className="relative flex h-full max-h-[100dvh] items-end justify-center md:items-center md:p-4">
        <div
          role="dialog"
          aria-label={ariaLabel}
          className={`flex max-h-[92vh] w-full max-w-none flex-col rounded-t-2xl border border-[#27272A] bg-[#18181B] shadow-2xl md:max-h-[min(92vh,40rem)] md:w-[min(28rem,calc(100vw-2rem))] md:rounded-xl ${className}`}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex-1 overflow-y-auto p-4 pb-2">{children}</div>
          {footer ? (
            <div className="shrink-0 border-t border-[#27272A] px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 md:pb-4">
              {footer}
            </div>
          ) : null}
        </div>
      </div>
    </div>
  )
}