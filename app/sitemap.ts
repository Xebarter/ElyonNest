import type { MetadataRoute } from 'next'
import { getBranches, getUnitTypes, siteUrl } from '@/lib/public/data'

export const revalidate = 3600

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const base = siteUrl()
  const entries: MetadataRoute.Sitemap = [
    { url: `${base}/`, changeFrequency: 'weekly', priority: 1 },
    { url: `${base}/stay`, changeFrequency: 'weekly', priority: 0.9 },
    { url: `${base}/faq`, changeFrequency: 'monthly', priority: 0.4 },
    { url: `${base}/contact`, changeFrequency: 'monthly', priority: 0.5 },
  ]
  try {
    const branches = await getBranches()
    for (const branch of branches) {
      entries.push({ url: `${base}/stay/${branch.slug}`, changeFrequency: 'weekly', priority: 0.8 })
      for (const type of await getUnitTypes(branch.id)) {
        entries.push({ url: `${base}/stay/${branch.slug}/${type.slug}`, changeFrequency: 'weekly', priority: 0.7 })
      }
    }
  } catch {
    // The static entries are still valid if the database is unreachable.
  }
  return entries
}
