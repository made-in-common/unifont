import { MCP_BATCH_SIZE } from '#shared/mcp'
import type { JsonRpcResponse } from 'nitro/h3'
import { defineEventHandler, defineJsonRpcHandler, H3Event, HTTPResponse } from 'nitro/h3'
import { MCP_TOOLS } from '../utils/mcp-tools'

/** Advertised in `initialize`. */
const SERVER_INFO = { name: 'unifont', version: '1' }

/** Newest first: the spec wants an unsupported request answered with a version we do speak. */
const PROTOCOL_VERSIONS = ['2025-06-18', '2025-03-26', '2024-11-05']

function toolError(text: string) {
  return { content: [{ type: 'text', text }], isError: true }
}

const rpc = defineJsonRpcHandler({
  maxBatchSize: MCP_BATCH_SIZE,
  methods: {
    initialize({ params }) {
      const requested = Array.isArray(params) ? undefined : params?.protocolVersion
      return {
        protocolVersion: typeof requested === 'string' && PROTOCOL_VERSIONS.includes(requested)
          ? requested
          : PROTOCOL_VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: 'Font metadata from every major CDN, through unifont. Use search_fonts to find a family, get_font to see what a provider publishes, and get_font_css when you need CSS to paste.',
      }
    },

    'ping': () => ({}),

    'tools/list': () => ({
      tools: MCP_TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema })),
    }),

    async 'tools/call'({ params }) {
      const { name, arguments: args } = Array.isArray(params) ? {} : params ?? {}
      const tool = MCP_TOOLS.find(candidate => candidate.name === name)

      if (!tool) {
        return toolError(`Unknown tool "${name}". Available: ${MCP_TOOLS.map(t => t.name).join(', ')}.`)
      }

      try {
        return { content: [{ type: 'text', text: await tool.run((args ?? {}) as Record<string, unknown>) }] }
      }
      catch (error) {
        return toolError(`${name} failed: ${error instanceof Error ? error.message : 'unknown error'}`)
      }
    },
  },
})

export default defineEventHandler(async (event) => {
  const copy = event.req.clone()
  try {
    const reply = await rpc(event) as JsonRpcResponse | JsonRpcResponse[] | HTTPResponse
    if (!('error' in reply) || reply.error.code !== -32600) {
      return reply
    }

    const batch: unknown = await copy.json()
    if (!Array.isArray(batch) || batch.length <= MCP_BATCH_SIZE
      || !batch.every(item => item?.jsonrpc === '2.0' && typeof item.method === 'string' && !('id' in item))) {
      return reply
    }

    for (let start = 0; start < batch.length; start += MCP_BATCH_SIZE) {
      const request = new Request(event.req.url, {
        method: 'POST',
        headers: event.req.headers,
        signal: event.req.signal,
        body: JSON.stringify(batch.slice(start, start + MCP_BATCH_SIZE)),
      })
      request.headers.delete('content-length')
      const response = await rpc(new H3Event(request, event.context, event.app))
      if (!(response instanceof HTTPResponse) || response.status !== 202) {
        return response
      }
    }
    return new Response(null, { status: 202 })
  }
  finally {
    if (!copy.bodyUsed) {
      void copy.body?.cancel()
    }
  }
})
