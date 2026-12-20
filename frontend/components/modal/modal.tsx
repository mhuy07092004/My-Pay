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
    <>
      <div aria-hidden className="fixed inset-0 z-50 bg-black/60" onClick={onClose} />
      <div
        role="dialog"
        aria-label={ariaLabel}
        className={`fixed inset-x-0 bottom-0 z-50 flex max-h-[92vh] flex-col rounded-t-2xl border border-[#27272A] bg-[#18181B] shadow-2xl md:inset-auto md:top-1/2 md:left-1/2 md:w-[min(28rem,calc(100vw-2rem))] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-xl ${className}`}
      >
        <div className="flex-1 overflow-y-auto p-4 pb-2">{children}</div>
        {footer ? (
          <div className="shrink-0 border-t border-[#27272A] px-4 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3 md:pb-4">
            {footer}
          </div>
        ) : null}
      </div>
    </>
  )
}