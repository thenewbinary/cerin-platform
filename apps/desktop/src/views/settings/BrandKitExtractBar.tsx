import { Globe, Loader2, Rocket, Wand2 } from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { LIMITS } from './brandKit'
import { inputClasses } from './styles'

type Props = {
  initialUrl: string
  extracting: boolean
  extractedFrom?: string
  extractedAt?: string
  onExtract: (url: string) => void
  /** Offered only while the kit is empty: sets up the kit and a Social Studio from the URL. */
  onQuickSetup?: (url: string) => void
  settingUp?: boolean
}

/** Reads the company's website and fills in the form from it. */
export function BrandKitExtractBar({
  initialUrl,
  extracting,
  extractedFrom,
  extractedAt,
  onExtract,
  onQuickSetup,
  settingUp = false,
}: Props) {
  const [url, setUrl] = useState(initialUrl)
  const busy = extracting || settingUp
  const ready = url.trim().length >= 3 && !busy
  const submit = () => {
    if (ready) onExtract(url.trim())
  }

  return (
    <div className="mb-6 rounded-xl border border-line-control bg-surface p-4">
      <p className="flex items-center gap-2 text-[12.5px] text-tertiary">
        <Globe className="size-4 shrink-0" aria-hidden />
        {t('Cerin reads the page and fills in what it finds. What you already wrote is kept.')}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <input
          value={url}
          maxLength={LIMITS.websiteUrl}
          placeholder="https://yourcompany.com"
          spellCheck={false}
          aria-label={t('Website URL')}
          disabled={busy}
          className={`${inputClasses} min-w-[12rem] flex-1`}
          onChange={(event) => setUrl(event.target.value)}
          onKeyDown={(event) => {
            if (event.key !== 'Enter') return
            event.preventDefault()
            submit()
          }}
        />
        {/* A fixed width, so the progress label never moves the row. */}
        <Button
          type="button"
          size="md"
          variant={onQuickSetup ? 'secondary' : 'primary'}
          className="!h-10 w-44 justify-center"
          disabled={!ready}
          onClick={submit}
        >
          {extracting ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />}
          {extracting ? t('Reading the site…') : t('Extract from URL')}
        </Button>
        {onQuickSetup && (
          <Button
            type="button"
            size="md"
            className="!h-10 justify-center"
            disabled={!ready}
            onClick={() => {
              if (ready) onQuickSetup(url.trim())
            }}
          >
            {settingUp ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <Rocket className="size-4" />
            )}
            {settingUp ? t('Setting up…') : t('Quick setup: Brand Kit + Social Studio')}
          </Button>
        )}
      </div>
      {extractedFrom && extractedAt && (
        <p className="mt-2 text-[12px] tabular-nums text-tertiary">
          {t('Last filled in from {url} on {date}', {
            url: extractedFrom,
            date: new Date(extractedAt).toLocaleDateString(),
          })}
        </p>
      )}
    </div>
  )
}
