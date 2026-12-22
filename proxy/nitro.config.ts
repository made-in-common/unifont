import { defineConfig } from 'nitro'

export default defineConfig({
  compatibilityDate: '2026-06-10',
  // Routes and handlers live at the package root rather than in a `server/` directory.
  serverDir: './',
  routeRules: {
    '/**': {
      cors: { maxAge: '21600' },
      headers: {
        'x-proxy-status': 'experimental; see https://github.com/made-in-common/unifont/tree/main/proxy',
      },
    },
  },
})
