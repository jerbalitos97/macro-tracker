// Wealth feature domain types. Mirrors the wt_* Supabase tables.

export type Asset = {
  id: string
  name: string
  estimatedAnnualReturn: number
  monthlyContribution: number
  contributionStart: string | null
  contributionEnd: string | null
  /** Manual order in the asset list; undefined = never reordered. */
  position?: number
  createdAt: string
}

export type AssetValue = {
  id: string
  assetId: string
  value: number
  recordedAt: string
  createdAt: string
  /** 'op' = pankkisynkan kirjoittama, 'manual' = käsin syötetty. */
  source: 'op' | 'manual'
}

export type Settings = {
  wealthGoal: number | null
  currency: string
}

export type ChartPoint = {
  date: string
  isProjection: boolean
  portfolio?: number | null
  portfolioProjection?: number | null
} & Record<string, number | null | string | boolean | undefined>
