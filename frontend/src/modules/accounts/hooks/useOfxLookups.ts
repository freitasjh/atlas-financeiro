// O3 amarelo (a) — lookups reais do OFX: categorias via fachada HTTP e
// rules via helper legado. Erro → fallback vazio honesto (sem categorias fantasmas).
import { useEffect, useState } from 'react'
import { listCategories } from '@/modules/categories/service/categories.service'
import { loadLegacyRules } from './useOfxLegacyRules'
import type { StagingCategory } from '../components/ImportStagingTable'
import type { RuleLike } from '@/lib/rules/applyRules'

export interface OfxLookups {
  categories: StagingCategory[]
  rules: RuleLike[]
  loaded: boolean
}

export function useOfxLookups(open: boolean): OfxLookups {
  const [categories, setCategories] = useState<StagingCategory[]>([])
  const [rules, setRules] = useState<RuleLike[]>([])
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    if (!open) return
    let cancelled = false
    setLoaded(false)
    async function load(): Promise<void> {
      try {
        const [rows, legacyRules] = await Promise.all([listCategories(), loadLegacyRules()])
        if (cancelled) return
        setCategories(rows.map((row) => ({ id: row.id, name: row.name })))
        setRules(legacyRules)
      } catch {
        if (!cancelled) {
          setCategories([])
          setRules([])
        }
      } finally {
        if (!cancelled) setLoaded(true)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [open])

  return { categories, rules, loaded }
}
