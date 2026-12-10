import { version } from '../package.json'
import { hash } from './hash'

type Awaitable<T> = T | Promise<T>

type StorageValue = string | Record<string, unknown>
export interface Storage {
  getItem: (key: string) => Awaitable<any | null>
  setItem: <T extends StorageValue = StorageValue>(key: string, value: T) => Awaitable<void>
}

export function memoryStorage() {
  const cache = new Map<string, unknown>()
  return {
    getItem(key: string) {
      return cache.get(key)
    },
    setItem(key: string, value: StorageValue) {
      cache.set(key, value)
    },
  } satisfies Storage
}

const ONE_WEEK = 1000 * 60 * 60 * 24 * 7

interface CachedStorageOptions {
  /**
   * Array of values used to create an isolated cache key namespace.
   * Each element is stringified or hashed to form a unique cache key prefix.
   *
   * @example
   * ```ts
   * const providerName = 'google-fonts'
   * const providerOptions = { apiKey: 'xxx', subset: 'latin' }
   * createAsyncStorage(storage, {
   *   cachedBy: [providerName, providerOptions]
   * })
   * // Results in cache keys like: 'google-fonts:hash_of_options:actual_key'
   * ```
   */
  cachedBy?: unknown[]
}

export function createAsyncStorage(storage: Storage, options: CachedStorageOptions = {}) {
  const prefix = options?.cachedBy?.length ? `${createCacheKey(...options.cachedBy)}:` : ''
  const resolveKey = (key: string) => `${prefix}${key}`
  const pending = new Map<string, { result: Promise<unknown>, shared: boolean }>()

  async function write(key: string, value: StorageValue) {
    try {
      await storage.setItem(key, value)
    }
    catch (error) {
      console.warn(`Could not cache \`${key}\`. Continuing without caching it.`, error)
    }
  }

  async function read<T>(key: string, init?: () => Awaitable<T>) {
    const now = Date.now()
    const res = await storage.getItem(key)
    if (res && res.expires > now && res.version === version) {
      return res.data
    }
    if (!init) {
      return null
    }
    const data = await init()
    // A cache that cannot be written to is still a working cache miss, so a read-only or full
    // storage must not discard data that has already been fetched.
    await write(key, { expires: now + ONE_WEEK, version, data })
    return data
  }

  return {
    async getItem<T = unknown>(key: string, init?: () => Awaitable<T>) {
      const resolvedKey = resolveKey(key)
      if (!init) {
        return read(resolvedKey)
      }

      const existing = pending.get(resolvedKey)
      if (existing) {
        existing.shared = true
        return copySharedValue(await existing.result)
      }

      const entry = { result: read(resolvedKey, init), shared: false }
      pending.set(resolvedKey, entry)
      try {
        const data = await entry.result
        return entry.shared ? copySharedValue(data) : data
      }
      finally {
        pending.delete(resolvedKey)
      }
    },
    async setItem(key: string, data: unknown) {
      await write(resolveKey(key), { expires: Date.now() + ONE_WEEK, version, data })
    },
  }
}

function copySharedValue<T>(value: T): T {
  try {
    return structuredClone(value)
  }
  catch {
    return value
  }
}

function createCacheKey(...fragments: unknown[]): string {
  const parts = fragments.map((f) => {
    // Don't hash string values to maintain readability.
    const part = typeof f === 'string' ? f : hash(f)
    return sanitize(part)
  })

  return parts.join(':')
}

const RE = /[^\w.-]/g

function sanitize(input: string): string {
  if (!input)
    return ''

  return input.replace(RE, '_')
}
