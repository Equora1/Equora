'use client'

import { useId, useState } from 'react'

export function PasswordField({ name = 'password', autoComplete, label, showLabel, hideLabel, className }: {
  name?: string
  autoComplete: 'current-password' | 'new-password'
  label: string
  showLabel: string
  hideLabel: string
  className: string
}) {
  const [visible, setVisible] = useState(false)
  const inputId = useId()

  return (
    <div className="relative">
      <input id={inputId} type={visible ? 'text' : 'password'} name={name} autoComplete={autoComplete}
        aria-label={label} placeholder={label} spellCheck={false} autoCapitalize="none" autoCorrect="off" required
        className={`${className} pr-12`} />
      <button type="button" aria-label={visible ? hideLabel : showLabel} aria-controls={inputId}
        onClick={() => setVisible((previous) => !previous)}
        className="absolute inset-y-0 right-0 inline-flex w-11 items-center justify-center rounded-r-xl text-[#c8b69b] hover:text-white focus-visible:outline-2 focus-visible:outline-[#f0a855]">
        <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
          strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12s3.5-6 10-6 10 6 10 6-3.5 6-10 6-10-6-10-6Z" />
          <circle cx="12" cy="12" r="2.5" />
          {visible ? <path d="M3 3l18 18" /> : null}
        </svg>
      </button>
    </div>
  )
}
