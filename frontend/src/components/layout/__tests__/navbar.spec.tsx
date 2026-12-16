// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { Navbar } from '../Navbar'
import { API_BASE } from '@/session/session'

// RF-02: status da Navbar = GET /health público. 200 => connected,
// 503/erro HTTP => offline, exceção => offline. Nenhuma consulta a `tenants`.

function stubFetch(impl: () => Promise<Response>): ReturnType<typeof vi.fn> {
  const fetchMock = vi.fn(impl)
  vi.stubGlobal('fetch', fetchMock)
  return fetchMock
}

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('Navbar — status por GET /health', () => {
  it('health 200 => badge conectado e chamada pública sem header', async () => {
    const fetchMock = stubFetch(async () => new Response('{}', { status: 200 }))
    render(<Navbar />)
    await waitFor(() => expect(screen.getByText(/Online/)).toBeTruthy())
    expect(fetchMock).toHaveBeenCalledTimes(1)
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit | undefined]
    expect(url).toBe(`${API_BASE}/health`)
    expect(init?.headers).toBeUndefined()
  })

  it('health 503 => badge offline', async () => {
    stubFetch(async () => new Response('{"status":"degraded"}', { status: 503 }))
    render(<Navbar />)
    await waitFor(() => expect(screen.getByText(/Local/)).toBeTruthy())
  })

  it('rejeição de rede => badge offline', async () => {
    stubFetch(async () => {
      throw new Error('network down')
    })
    render(<Navbar />)
    await waitFor(() => expect(screen.getByText(/Local/)).toBeTruthy())
  })
})
