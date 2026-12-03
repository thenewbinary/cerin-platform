import { Globe, Loader2, Wand2 } from 'lucide-react'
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
}

/** Reads the company's website and fills in the form from it. */
export function BrandKitExtractBar({
  initialUrl,
  extracting,
  extractedFrom,
  extractedAt,
  onExtract,
}: Props) {
  const [url, setUrl] = useState(initialUrl)
  const ready = url.trim().length >= 3 && !extracting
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
          disabled={extracting}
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
          className="!h-10 w-44 justify-center"
          disabled={!ready}
          onClick={submit}
        >
          {extracting ? <Loader2 className="size-4 animate-spin" /> : <Wand2 className="size-4" />}
          {extracting ? t('Reading the site…') : t('Extract from URL')}
        </Button>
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
