import { afterEach, describe, expect, it, vi } from 'vitest'
import { createUnifont, providers } from '../src'
import { resolveAPIBase } from '../src/api-base'

const HOSTED = 'https://proxy.unifont.dev'

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('default apiBase', () => {
  it('does not proxy on a server, where the provider APIs are reachable', () => {
    vi.stubGlobal('process', { env: {} })
    expect(resolveAPIBase(undefined)).toBeUndefined()
  })

  it('proxies in a browser', () => {
    vi.stubGlobal('window', {})
    vi.stubGlobal('process', undefined)
    expect(resolveAPIBase(undefined)).toBe(HOSTED)
  })

  it('does not proxy in a worker without window or process', () => {
    vi.stubGlobal('process', undefined)
    expect(resolveAPIBase(undefined)).toBeUndefined()
  })

  it.each([
    { env: { STACKBLITZ: '1' } },
    { env: { SHELL: '/bin/jsh' }, versions: { webcontainer: '1' } },
  ])('proxies in a StackBlitz web container: %j', (process) => {
    vi.stubGlobal('process', process)
    expect(resolveAPIBase(undefined)).toBe(HOSTED)
  })

  it.each([
    { env: { CODESANDBOX_SSE: '1' } },
    { env: { SHELL: '/bin/jsh' } },
    { env: {}, versions: { webcontainer: '1' } },
  ])('does not proxy for environments that merely resemble a web container: %j', (process) => {
    vi.stubGlobal('process', process)
    expect(resolveAPIBase(undefined)).toBeUndefined()
  })

  it('prefers an explicit apiBase over the hosted default', () => {
    vi.stubGlobal('window', {})
    expect(resolveAPIBase('https://fonts.example.com')).toBe('https://fonts.example.com')
  })

  it('opts out of proxying entirely with `false`', () => {
    vi.stubGlobal('window', {})
    expect(resolveAPIBase(false)).toBeUndefined()
  })

  it('routes an unconfigured browser instance through the hosted proxy', async () => {
    vi.stubGlobal('window', {})

    const requests: string[] = []
    const fetchMock = vi.fn((input: RequestInfo | URL) => {
      requests.push(String(input))
      return Promise.resolve(new Response('{}'))
    })
    vi.stubGlobal('fetch', fetchMock)

    const unifont = await createUnifont([providers.bunny()])
    await unifont.resolveFont('Mock')

    expect(requests).toEqual([`${HOSTED}/bunny/v1/list`])
  })
})
