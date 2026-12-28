import { clientsClaim } from 'workbox-core'
import { cleanupOutdatedCaches, createHandlerBoundToURL, precacheAndRoute } from 'workbox-precaching'
import { NavigationRoute, registerRoute } from 'workbox-routing'
import { SHARED_BACKUP_CACHE, SHARED_BACKUP_CACHE_KEY } from './services/sharedBackup'

self.skipWaiting()
clientsClaim()
precacheAndRoute(self.__WB_MANIFEST)
cleanupOutdatedCaches()
registerRoute(new NavigationRoute(createHandlerBoundToURL('/index.html')))

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url)
  if (event.request.method !== 'POST' || url.origin !== self.location.origin || url.pathname !== '/share-backup') return

  event.respondWith(receiveSharedBackup(event.request))
})

async function receiveSharedBackup(request) {
  const redirect = error => {
    const url = new URL('/', self.location.origin)
    if (error) url.searchParams.set('sharedBackupError', error)
    else url.searchParams.set('sharedBackup', '1')
    return Response.redirect(url.href, 303)
  }

  try {
    const formData = await request.formData()
    const files = formData.getAll('backup')
    if (files.length !== 1 || !(files[0] instanceof File) || files[0].size === 0) {
      return redirect('invalid')
    }

    const file = files[0]
    const isJson = file.name.toLowerCase().endsWith('.json') ||
      file.type === 'application/json' || file.type === 'text/json'
    if (!isJson) return redirect('invalid')

    const cache = await caches.open(SHARED_BACKUP_CACHE)
    const key = new URL(SHARED_BACKUP_CACHE_KEY, self.location.origin)
    await cache.put(key, new Response(file, {
      headers: {
        'Content-Type': file.type || 'application/json',
        'X-Shared-Backup-Name': encodeURIComponent(file.name)
      }
    }))
    return redirect()
  } catch (error) {
    console.error('Could not receive the shared backup:', error)
    return redirect('receive')
  }
}
