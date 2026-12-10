import { createStorage } from 'unstorage'
import { describe, expect, it, vi } from 'vitest'

import { createAsyncStorage, memoryStorage } from '../src/cache'
import { createUnifont, defineFontProvider } from '../src/index'

describe('cache storage', () => {
  it('memory storage`', async () => {
    const storage = memoryStorage()

    await storage.setItem('key', 'value')
    expect(await storage.getItem('key')).toBe('value')
  })

  const storageTypes = { unstorage: createStorage(), memoryStorage: memoryStorage() }

  it.each(Object.entries(storageTypes))('createAsyncStorage works with %s', async (name, storage) => {
    const asyncStorage = createAsyncStorage(storage)

    await asyncStorage.setItem('key', 'value')
    expect(await asyncStorage.getItem('key')).toBe('value')

    const setter = vi.fn(() => 'value')
    expect(await asyncStorage.getItem('key', () => setter())).toBe('value')
    expect(setter).toHaveBeenCalledTimes(0)
    expect(await asyncStorage.getItem('other', () => setter())).toBe('value')
    expect(setter).toHaveBeenCalledTimes(1)

    expect(await asyncStorage.getItem('unset')).toBe(null)
  })

  it('initializes concurrent misses once and returns independent copies', async () => {
    const storage = memoryStorage()
    const setItem = vi.spyOn(storage, 'setItem')
    const cache = createAsyncStorage(storage)
    const init = vi.fn(async () => ({ src: [{ url: 'font.woff2' }] }))

    const [first, second] = await Promise.all([cache.getItem('font', init), cache.getItem('font', init)])

    expect(init).toHaveBeenCalledTimes(1)
    expect(setItem).toHaveBeenCalledTimes(1)
    first.src[0].url = 'local.woff2'
    expect(second.src[0].url).toBe('font.woff2')
    expect(await cache.getItem('font')).toEqual(second)
  })

  it('preserves values that memory storage accepts but cannot clone', async () => {
    const cache = createAsyncStorage(memoryStorage())
    const callback = () => 'font'
    const init = vi.fn(() => callback)

    expect(await Promise.all([cache.getItem('key', init), cache.getItem('key', init)])).toEqual([callback, callback])
    expect(init).toHaveBeenCalledTimes(1)
  })

  it('retries after concurrent callers share an initialization failure', async () => {
    const cache = createAsyncStorage(memoryStorage())
    const error = new Error('font request failed')
    const init = vi.fn().mockRejectedValueOnce(error).mockResolvedValue('font')

    const results = await Promise.allSettled([cache.getItem('key', init), cache.getItem('key', init)])
    expect(results).toEqual([{ status: 'rejected', reason: error }, { status: 'rejected', reason: error }])
    expect(await cache.getItem('key', init)).toBe('font')
    expect(init).toHaveBeenCalledTimes(2)
  })

  it('should return fetched data when the cache cannot be written to', async () => {
    const storage = {
      getItem: () => null,
      setItem: () => {
        throw new Error('EROFS: read-only file system')
      },
    }
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const asyncStorage = createAsyncStorage(storage)

    expect(await asyncStorage.getItem('key', () => 'value')).toBe('value')
    await expect(asyncStorage.setItem('key', 'value')).resolves.toBeUndefined()
    expect(warn).toHaveBeenCalled()

    warn.mockRestore()
  })

  it('unifont works with custom storage', async () => {
    const customStorage = {
      getItem: vi.fn(() => 'value'),
      setItem: vi.fn(),
    }
    const provider = defineFontProvider('custom-storage', async (_options, ctx) => {
      await ctx.storage.setItem('key', 'value')
      return {
        async resolveFont() {
          await ctx.storage.setItem('another-key', 'value')
          await ctx.storage.getItem('key')
          return { fonts: [] }
        },
      }
    })
    const unifont = await createUnifont([provider()], { storage: customStorage })
    await unifont.resolveFont('Poppins')

    expect(customStorage.getItem).toHaveBeenCalledWith(expect.stringMatching(/key$/))
    expect(customStorage.setItem).toHaveBeenCalledWith(
      expect.stringMatching(/key$/),
      expect.objectContaining({ data: 'value' }),
    )
    expect(customStorage.setItem).toHaveBeenCalledWith(
      expect.stringMatching(/another-key$/),
      expect.objectContaining({ data: 'value' }),
    )
  })

  describe('namespace option', () => {
    it('preserves string fragments in cache key', async () => {
      const storage = {
        getItem: vi.fn(),
        setItem: vi.fn(),
      }
      const cached = createAsyncStorage(storage, {
        cachedBy: ['provider-name', { a: 1 }, 'variant-a'],
      })
      await cached.setItem('test-key', 'data')

      const cacheKey = storage.setItem.mock.calls.at(0)?.at(0) as string | undefined
      expect(cacheKey).toContain('provider-name')
      expect(cacheKey).toContain('variant-a')
    })

    it('generates different keys for different object fragments', async () => {
      const storage = {
        getItem: vi.fn(),
        setItem: vi.fn(),
      }

      const cachedA = createAsyncStorage(storage, {
        cachedBy: [{ variant: 'A' }],
      })
      const cachedB = createAsyncStorage(storage, {
        cachedBy: [{ variant: 'B' }],
      })
      await cachedA.setItem('key', 'data')
      await cachedB.setItem('key', 'data')

      const keyA = storage.setItem.mock.calls.at(0)?.at(0) as string | undefined
      const keyB = storage.setItem.mock.calls.at(1)?.at(0) as string | undefined

      expect(storage.setItem).toHaveBeenCalledTimes(2)
      expect(keyA).toBeDefined()
      expect(keyB).toBeDefined()
      expect(keyA).not.toBe(keyB)
    })

    it.each([
      { input: 'provider/name' },
      { input: 'provider@v2' },
      { input: 'provider name' },
      { input: 'provider:name' },
    ])('sanitizes "$input" in fragments', async ({ input }) => {
      const storage = {
        getItem: vi.fn(),
        setItem: vi.fn(),
      }
      const cached = createAsyncStorage(storage, {
        cachedBy: [input],
      })

      await cached.setItem('test-key', 'data')

      const cacheKey = storage.setItem.mock.calls.at(0)?.at(0) as string | undefined
      expect(cacheKey).not.toContain(input)
    })

    it('sanitizes an empty string fragment to an empty segment', async () => {
      const storage = {
        getItem: vi.fn(),
        setItem: vi.fn(),
      }
      const cached = createAsyncStorage(storage, {
        cachedBy: ['', 'provider'],
      })

      await cached.setItem('test-key', 'data')

      expect(storage.setItem).toHaveBeenCalledWith(':provider:test-key', expect.anything())
    })
  })
})
