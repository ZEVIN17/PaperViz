import { readFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { dirname, resolve, sep } from 'node:path'
import { createRequire } from 'node:module'
import type { UserConfig } from 'tsdown'
import { transform } from 'lightningcss'

const packageId = 'dsh-client-ui-paperviz'
const cssPrefix = '\0paperviz-css:'
const globalCssPrefix = '\0paperviz-global-css:'
const rawPrefix = '\0paperviz-raw:'
const cssVirtualSuffix = '.mjs'
const typesMarker = `${sep}lib${sep}types${sep}`
const platformExternals = new Set([
  'react', 'react/jsx-runtime', 'react-dom', 'react-dom/client',
  '@deepseek-ai/cordis', '@deepseek-ai/dsh-client-store', '@deepseek-ai/dsh-client-ui-slots',
  '@deepseek-ai/dsh-client-ui-primitives',
])
const hostExternals = new Set([
  '@deepseek-ai/cordis', '@deepseek-ai/dsh-host-webserver', '@deepseek-ai/dsh-storage-domain',
  '@deepseek-ai/dsh-storage', '@deepseek-ai/schemastery', '@deepseek-ai/cosmokit', 'zod',
])

function sourceAssetPath(source: string, importer: string): string {
  const emitted = resolve(dirname(importer), source)
  if (existsSync(emitted)) return emitted
  const boundary = emitted.indexOf(typesMarker)
  return boundary < 0 ? emitted : resolve(emitted.slice(0, boundary), 'src', emitted.slice(boundary + typesMarker.length))
}

const nodeConfig: UserConfig = {
  name: packageId,
  entry: { index: 'src/index.ts', invariant: 'src/invariant.ts' },
  outDir: 'lib',
  format: ['esm'],
  platform: 'node',
  target: 'es2024',
  fixedExtension: true,
  dts: false,
  clean: false,
  deps: { neverBundle: (specifier: string) => hostExternals.has(specifier) },
}

const clientConfig: UserConfig = {
  name: `${packageId}/client`,
  entry: { client: 'src/client/index.ts' },
  outDir: 'lib',
  format: 'cjs',
  platform: 'browser',
  target: 'es2024',
  define: {
    process: 'undefined',
    'process.env.NODE_ENV': '"production"',
  },
  dts: false,
  sourcemap: true,
  clean: false,
  deps: {
    neverBundle: (specifier: string) => platformExternals.has(specifier),
    alwaysBundle: (specifier: string) => !platformExternals.has(specifier),
  },
  plugins: [{
    name: 'paperviz-css-modules',
    resolveId(source: string, importer: string | undefined) {
      if (source.endsWith('?raw')) {
        const request = source.slice(0, -4)
        return `${rawPrefix}${request.startsWith('.') ? sourceAssetPath(request, importer ?? 'src/client/index.ts') : createRequire(importer ?? import.meta.url).resolve(request)}`
      }
      if (source.endsWith('.module.css')) return `${cssPrefix}${importer === undefined ? source : sourceAssetPath(source, importer)}${cssVirtualSuffix}`
      if (!source.endsWith('.css')) return null
      const resolved = source.startsWith('.') ? sourceAssetPath(source, importer ?? 'src/client/index.ts') : createRequire(importer ?? import.meta.url).resolve(source)
      return `${globalCssPrefix}${resolved}${cssVirtualSuffix}`
    },
    async load(id: string) {
      if (id.startsWith(rawPrefix)) return `export default ${JSON.stringify((await readFile(id.slice(rawPrefix.length))).toString())}`
      const isModule = id.startsWith(cssPrefix)
      if (!isModule && !id.startsWith(globalCssPrefix)) return null
      const file = id.slice(isModule ? cssPrefix.length : globalCssPrefix.length, -cssVirtualSuffix.length)
      this.addWatchFile(file)
      const result = transform({
        filename: file,
        code: await readFile(file),
        ...(isModule ? { cssModules: { pattern: '[hash]_[local]' } } : {}),
        minify: true,
      })
      const classes = isModule ? Object.fromEntries(Object.entries(result.exports ?? {}).map(([key, value]) => [key, value.name])) : {}
      return [
        `const css=${JSON.stringify(result.code.toString())};`,
        `const tag=${JSON.stringify(`${packageId}/${file.split('/').at(-1) ?? 'style'}`)};`,
        "if(typeof document!=='undefined'&&document.querySelector('style[data-plugin-css='+JSON.stringify(tag)+']')===null){const element=document.createElement('style');element.dataset.plugin='dsh-client-ui-paperviz';element.dataset.pluginCss=tag;element.textContent=css;document.head.appendChild(element)}",
        `export default ${JSON.stringify(classes)};`,
      ].join('\n')
    },
  }],
  outputOptions: {
    entryFileNames: 'client.js',
    banner: `window.__ModuleLoader__.load({ id: ${JSON.stringify(packageId)}, factory: (require) => {`,
    intro: 'var module = { exports: {} }; var exports = module.exports;',
    footer: 'return module.exports; } });',
  },
}

export default [nodeConfig, clientConfig]
