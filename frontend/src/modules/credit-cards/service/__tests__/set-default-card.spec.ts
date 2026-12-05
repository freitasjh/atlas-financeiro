// RF-02/RF-09 — promoção de principal via rota Nest, 1 chamada atômica.
import { beforeEach, describe, expect, it, vi } from 'vitest'

const http = vi.hoisted(() => ({ setDefaultCardHttp: vi.fn() }))
vi.mock('../cards.http', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../cards.http')>()
  return { ...actual, ...http }
})

import { CardNotFoundError, setDefaultCard } from '../credit-cards.service'

const CARD = '3f2504e0-4f89-41d3-9a0c-0305e82c3301'

beforeEach(() => http.setDefaultCardHttp.mockReset())

describe('setDefaultCard — fachada', () => {
  it('delega a promoção em uma única chamada, sem UPDATEs no cliente', async () => {
    http.setDefaultCardHttp.mockResolvedValue(undefined)
    await expect(setDefaultCard(CARD)).resolves.toBeUndefined()
    expect(http.setDefaultCardHttp).toHaveBeenCalledTimes(1)
    expect(http.setDefaultCardHttp).toHaveBeenCalledWith(CARD)
  })

  it('card-not-found preserva classe e rótulo exato', async () => {
    http.setDefaultCardHttp.mockRejectedValueOnce(new CardNotFoundError())
    const rejected = setDefaultCard(CARD)
    await expect(rejected).rejects.toBeInstanceOf(CardNotFoundError)
    await expect(rejected).rejects.toMatchObject({ message: 'card-not-found' })
  })

  it('erro desconhecido propaga sem mascarar', async () => {
    http.setDefaultCardHttp.mockRejectedValueOnce(new Error('connection reset'))
    await expect(setDefaultCard(CARD)).rejects.toMatchObject({ message: 'connection reset' })
  })
})
