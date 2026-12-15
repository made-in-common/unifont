import { H3 } from 'nitro/h3'
import { describe, expect, it, vi } from 'vitest'
import handler from '../../server/routes/mcp'

const { echo } = vi.hoisted(() => ({ echo: vi.fn(async ({ message }: { message: string }) => message) }))
vi.mock('../../server/utils/mcp-tools', () => ({
  MCP_TOOLS: [{
    name: 'echo',
    description: 'Echo a message.',
    inputSchema: { type: 'object' },
    run: echo,
  }],
}))

const app = new H3().post('/mcp', handler)
const notification = { jsonrpc: '2.0', method: 'notifications/initialized' }

function post(body: unknown) {
  return app.request('/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
}

describe('POST /mcp', () => {
  it('negotiates the requested protocol version', async () => {
    const response = await post({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-03-26' } })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-03-26' } })
  })

  it('returns only replies from a mixed batch', async () => {
    const response = await post([
      { jsonrpc: '2.0', id: 0, method: 'ping' },
      notification,
      { jsonrpc: '2.0', id: 'tool', method: 'tools/call', params: { name: 'echo', arguments: { message: 'hello' } } },
    ])
    expect(await response.json()).toEqual([
      { jsonrpc: '2.0', id: 0, result: {} },
      { jsonrpc: '2.0', id: 'tool', result: { content: [{ type: 'text', text: 'hello' }] } },
    ])
  })

  it('reports an unknown method as a protocol error and an unknown tool as a tool error', async () => {
    const response = await post([
      { jsonrpc: '2.0', id: 1, method: 'unknown' },
      { jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'unknown' } },
    ])
    expect(await response.json()).toMatchObject([
      { id: 1, error: { code: -32601 } },
      { id: 2, result: { isError: true } },
    ])
  })

  it.each([
    { body: notification },
    { body: [notification, { jsonrpc: '2.0', method: 'ping' }] },
  ])('accepts a notification-only POST with an empty body', async ({ body }) => {
    const response = await post(body)
    expect(response.status).toBe(202)
    expect(await response.text()).toBe('')
  })

  it('dispatches every notification in a batch above the limit exactly once', async () => {
    echo.mockClear()
    const body = Array.from({ length: 51 }, (_, index) => ({
      jsonrpc: '2.0', method: 'tools/call', params: { name: 'echo', arguments: { message: String(index) } },
    }))
    const response = await post(body)
    expect(response.status).toBe(202)
    expect(await response.text()).toBe('')
    expect(echo.mock.calls.map(([args]) => args.message)).toEqual(body.map(request => request.params.arguments.message))
  })

  it('rejects a batch above the limit when any entry asks for a reply', async () => {
    const response = await post([...Array(50).fill(notification), { jsonrpc: '2.0', id: 1, method: 'ping' }])
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ id: null, error: { code: -32600 } })
  })

  it('returns a JSON-RPC parse error for malformed JSON', async () => {
    const response = await app.request('/mcp', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{' })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({ id: null, error: { code: -32700 } })
  })

  it.each([
    { headers: { 'content-type': 'text/plain' }, status: 415 },
    { headers: { 'content-type': 'application/json', 'origin': 'https://other.example' }, status: 403 },
  ])('enforces HTTP checks before dispatching notifications: $status', async ({ headers, status }) => {
    const response = await app.request('/mcp', { method: 'POST', headers, body: JSON.stringify(Array(51).fill(notification)) })
    expect(response.status).toBe(status)
  })
})
