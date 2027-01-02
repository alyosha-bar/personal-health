import { useEffect, useRef } from 'react'

export function useDialog(open: boolean, onClosed: () => void) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = ref.current
    if (!dialog) return
    if (open && !dialog.open) dialog.showModal()
    if (!open && dialog.open) dialog.close()
  }, [open])
  return { ref, onClose: onClosed }
}
