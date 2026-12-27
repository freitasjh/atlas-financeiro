import { useState, useEffect } from 'react'
import { Sun, Moon, ArrowRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { EsticaGranaLogo } from '@/components/brand/EsticaGranaLogo'
import { API_BASE } from '@/session/session'

export function Navbar() {
  const [theme, setTheme] = useState<'light' | 'dark'>('light')
  const [backendStatus, setBackendStatus] = useState<'checking' | 'connected' | 'offline'>('checking')

  useEffect(() => {
    let cancelled = false
    // Status = saúde pública da API Nest (`GET /health`), sem token e sem
    // consulta a tabela. `response.ok` distingue 200 de 503/erro HTTP.
    async function checkBackend() {
      try {
        const response = await fetch(`${API_BASE}/health`)
        if (!cancelled) setBackendStatus(response.ok ? 'connected' : 'offline')
      } catch {
        if (!cancelled) setBackendStatus('offline')
      }
    }
    void checkBackend()
    return () => {
      cancelled = true
    }
  }, [])

  function toggleTheme() {
    const nextTheme = theme === 'light' ? 'dark' : 'light'
    setTheme(nextTheme)
    if (nextTheme === 'dark') {
      document.documentElement.classList.add('dark')
    } else {
      document.documentElement.classList.remove('dark')
    }
  }

  return (
    <header className="sticky top-0 z-50 w-full border-b border-border/60 bg-background/80 backdrop-blur-md">
      <div className="container mx-auto flex h-16 max-w-7xl items-center justify-between px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-3">
          <EsticaGranaLogo size="lg" subtitle="Finanças Pessoais" />
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-muted-foreground">
          <a href="#/landing" className="hover:text-foreground transition-colors">
            Funcionalidades
          </a>
          <a href="#/landing" className="hover:text-foreground transition-colors">
            Arquitetura Backend
          </a>
          <a href="#/landing" className="hover:text-foreground transition-colors">
            Supabase & Edge
          </a>
        </nav>

        <div className="flex items-center gap-2.5">
          <Badge
            variant="outline"
            className="hidden sm:inline-flex items-center gap-1.5 py-1 text-xs"
          >
            <span
              className={`size-2 rounded-full ${
                backendStatus === 'connected'
                  ? 'bg-emerald-500 animate-pulse'
                  : backendStatus === 'checking'
                  ? 'bg-amber-500 animate-pulse'
                  : 'bg-rose-500'
              }`}
            />
            {backendStatus === 'connected' ? 'Supabase Online' : backendStatus === 'checking' ? 'Conectando...' : 'Supabase Local'}
          </Badge>

          <Button variant="ghost" size="icon" onClick={toggleTheme} aria-label="Alternar tema">
            {theme === 'light' ? <Moon className="size-4" /> : <Sun className="size-4" />}
          </Button>

          <Button size="sm" className="hidden sm:inline-flex gap-1.5">
            Iniciar
            <ArrowRight className="size-3.5" />
          </Button>
        </div>
      </div>
    </header>
  )
}
