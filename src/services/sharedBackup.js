export const SHARED_BACKUP_CACHE = 'khmer-reader-shared-backup-v1'
export const SHARED_BACKUP_CACHE_KEY = '/__khmer-reader-shared-backup__'

const getCacheKey = () => new URL(SHARED_BACKUP_CACHE_KEY, window.location.origin).href

export async function readSharedBackup() {
  const cache = await caches.open(SHARED_BACKUP_CACHE)
  const response = await cache.match(getCacheKey())
  if (!response) return null

  const blob = await response.blob()
  const encodedName = response.headers.get('X-Shared-Backup-Name')
  const name = encodedName ? decodeURIComponent(encodedName) : 'shared-backup.json'
  return new File([blob], name, { type: response.headers.get('Content-Type') || 'application/json' })
}

export async function clearSharedBackup() {
  const cache = await caches.open(SHARED_BACKUP_CACHE)
  await cache.delete(getCacheKey())
}
