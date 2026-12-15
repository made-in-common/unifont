import { expect, it, vi } from 'vitest'
import { MCP_TOOLS } from '../../server/utils/mcp-tools'

const resolveFont = vi.fn(async () => ({ fonts: [] }))
vi.mock('../../server/utils/catalogue', () => ({ searchCatalogue: vi.fn() }))
vi.mock('../../server/utils/unifont', () => ({
  PROVIDER_NAMES: ['google'],
  SEARCHABLE_PROVIDERS: ['google'],
  useUnifont: () => ({
    getFontProperties: () => ({ weights: [] }),
    resolveFont,
  }),
}))

it.each([
  { weights: '100 400,200,700', expected: ['100 400', '200', '700'] },
  { weights: undefined, expected: ['400'] },
])('passes the CSS weight selection to the provider: $expected', async ({ weights, expected }) => {
  const tool = MCP_TOOLS.find(tool => tool.name === 'get_font_css')!
  await tool.run({ family: 'Example', weights })
  expect(resolveFont).toHaveBeenLastCalledWith('Example', expect.objectContaining({ weights: expected }))
})
