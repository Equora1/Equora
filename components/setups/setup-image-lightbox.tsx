'use client'

import { journalText, type JournalLocale } from '@/lib/i18n/journal'
import Image from 'next/image'
import { useId, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type MouseEvent } from 'react'

type SetupImageLightboxProps = {
  src: string
  alt: string
  caption?: string | null
  badge?: string | null
  hint?: string
  locale?: JournalLocale
  className?: string
  imageClassName?: string
  stopPropagation?: boolean
  dialogClassName?: string
  dialogImageClassName?: string
}

function joinClasses(...classes: Array<string | undefined | false | null>) {
  return classes.filter(Boolean).join(' ')
}

export function SetupImageLightbox({
  src,
  alt,
  caption,
  badge,
  hint,
  locale = 'de',
  className,
  imageClassName,
  stopPropagation = false,
  dialogClassName,
  dialogImageClassName,
}: SetupImageLightboxProps) {
  const text = journalText(locale)
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [isOpen, setIsOpen] = useState(false)
  const titleId = useId()
  const descriptionId = useId()

  const detailLine = badge && caption
    ? `${badge} · ${caption}`
    : badge || caption || text('Mit Escape oder einem Klick neben das Bild wieder schließen.', 'Press Escape or click outside the image to close.')

  function openLightbox() {
    const dialog = dialogRef.current
    if (!dialog || dialog.open) return

    dialog.showModal()
    setIsOpen(true)
  }

  function handleTriggerEvent(event: MouseEvent<HTMLButtonElement>) {
    if (stopPropagation) {
      event.stopPropagation()
    }

    openLightbox()
  }

  function handleTriggerKeyDown(event: ReactKeyboardEvent<HTMLButtonElement>) {
    if (stopPropagation) {
      event.stopPropagation()
    }

    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      openLightbox()
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={handleTriggerEvent}
        onDoubleClick={handleTriggerEvent}
        onKeyDown={handleTriggerKeyDown}
        className={joinClasses(
          'group relative block w-full overflow-hidden rounded-xl text-left outline-none transition duration-200 focus-visible:ring-2 focus-visible:ring-[#f0a855]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0d0d0d]',
          className,
        )}
        aria-label={text(`${alt} in Großansicht öffnen`, `Enlarge ${alt}`)}
      >
        <Image unoptimized src={src} alt={alt} width={1280} height={720} sizes="(min-width: 1024px) 640px, 100vw" className={joinClasses('aspect-video w-full bg-[#0d0d0e] object-contain', imageClassName)} />
        <span className="block px-3 py-2 text-right text-xs text-[#b8a58b] transition group-hover:text-[#f0a855]">
          {hint ?? text('Großansicht', 'Enlarge')}
        </span>
      </button>

      <dialog
        ref={dialogRef}
        className={joinClasses(
          'fixed inset-0 m-auto max-h-[calc(100dvh-1.5rem)] w-[calc(100%-1rem)] max-w-[2200px] overflow-y-auto overscroll-contain rounded-[1.75rem] border border-white/10 bg-[#070707] p-0 text-white shadow-[0_32px_120px_rgba(0,0,0,0.68)] backdrop:bg-black/90 backdrop:backdrop-blur-md md:w-[calc(100%-2rem)]',
          dialogClassName,
        )}
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        onClose={(event) => {
          if (!event.currentTarget.open) setIsOpen(false)
        }}
        onClick={(event) => {
          event.stopPropagation()
          if (event.target === event.currentTarget) dialogRef.current?.close()
        }}
        onKeyDown={(event) => {
          if (stopPropagation) event.stopPropagation()
        }}
      >
        <div className="sticky top-0 z-10 flex items-start justify-between gap-3 border-b border-white/10 bg-[#070707] px-4 py-3 md:px-6">
          <div className="min-w-0 break-words">
            <p id={titleId} className="text-sm font-semibold tracking-[0.06em] text-white">{alt}</p>
          </div>
          <button
            type="button"
            onClick={() => dialogRef.current?.close()}
            className="shrink-0 rounded-full border border-white/15 bg-black/55 px-3 py-1.5 text-sm font-medium text-white transition hover:border-[#f0a855]/55 hover:text-[#f0a855]"
          >
            {text('Schließen', 'Close')}
          </button>
        </div>
        <p id={descriptionId} className="break-words px-4 py-3 text-sm text-white/60 md:px-6">{detailLine}</p>
        {isOpen && (
          <div className="bg-[#040404] p-2 md:p-3">
            <Image unoptimized src={src} alt={alt} width={1920} height={1080} sizes="100vw" className={joinClasses('max-h-[calc(100dvh-9rem)] w-full rounded-[1.65rem] object-contain', dialogImageClassName)} />
          </div>
        )}
      </dialog>
    </>
  )
}
