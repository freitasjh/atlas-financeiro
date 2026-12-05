// Lookup único de categorias (id → nome) para o extrato, via fachada HTTP.
// 1 GET /categories; erro → mapa vazio honesto; loaded no finally. Sem N+1.
import { useEffect, useState } from 'react'
import { listCategories } from '@/modules/categories/service/categories.service'

export function useCategoryNames(): { categoryNames: Map<string, string>; loaded: boolean } {
  const [categoryNames, setCategoryNames] = useState<Map<string, string>>(new Map())
  const [loaded, setLoaded] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function load(): Promise<void> {
      try {
        const rows = await listCategories()
        if (cancelled) return
        const map = new Map<string, string>()
        for (const row of rows) {
          if (row.id && row.name) map.set(row.id, row.name)
        }
        setCategoryNames(map)
      } catch {
        if (!cancelled) setCategoryNames(new Map())
      } finally {
        if (!cancelled) setLoaded(true)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  return { categoryNames, loaded }
}
