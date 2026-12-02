import { optional } from './env'

export type GrowthToolsConfig = {
  scrapeCreators: { apiKey: string; apiUrl: string } | null
  treg: { apiKey: string; apiUrl: string } | null
  phonic: { apiKey: string; apiUrl: string } | null
  openCommerce: { apiKey: string; apiUrl: string } | null
}

function trimTrailingSlash(url: string): string {
  return url.endsWith('/') ? url.slice(0, -1) : url
}

export function growthToolsConfig(): GrowthToolsConfig {
  const scrapeKey = optional('SCRAPECREATORS_API_KEY')
  const tregKey = optional('TREG_API_KEY')
  const phonicKey = optional('PHONIC_API_KEY')
  const commerceKey = optional('OPENCOMMERCE_API_KEY')

  return {
    scrapeCreators: scrapeKey
      ? {
          apiKey: scrapeKey,
          apiUrl: trimTrailingSlash(
            optional('SCRAPECREATORS_API_URL') ?? 'https://api.scrapecreators.com',
          ),
        }
      : null,
    treg: tregKey
      ? {
          apiKey: tregKey,
          apiUrl: trimTrailingSlash(optional('TREG_API_URL') ?? 'https://api.treg.to'),
        }
      : null,
    phonic: phonicKey
      ? {
          apiKey: phonicKey,
          apiUrl: trimTrailingSlash(optional('PHONIC_API_URL') ?? 'https://api.phonic.ai'),
        }
      : null,
    openCommerce: commerceKey
      ? {
          apiKey: commerceKey,
          apiUrl: trimTrailingSlash(
            optional('OPENCOMMERCE_API_URL') ?? 'https://api.opencommerce.ai',
          ),
        }
      : null,
  }
}
