import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type {} from '@deepseek-ai/dsh-storage-domain'
import { paperVizNativeDomainSpec } from './native/domain.ts'
import { paperVizAssetRoot, registerPaperVizNativeRoutes } from './native/http.ts'
import { PaperVizNativeRepository } from './native/repository.ts'

export { paperVizNativeDomainSpec } from './native/domain.ts'

/**
 * Host-owned local persistence. The browser client only sees its deliberately
 * narrow HTTP service; it never gets storageDomain or a filesystem path.
 */
export const inject = ['storageDomain', 'webServer']

export async function apply(ctx: Context): Promise<void> {
  const domain = await ctx.storageDomain.open(paperVizNativeDomainSpec)
  const repository = new PaperVizNativeRepository(domain, paperVizAssetRoot())
  const disposers = registerPaperVizNativeRoutes(ctx.webServer.register.bind(ctx.webServer), repository)
  ctx.effect(() => () => {
    for (const dispose of disposers.reverse()) dispose()
    return domain.close()
  }, 'paperviz.native-storage')
}
