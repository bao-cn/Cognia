/** Resolve only for display. Keep the original server-relative value when saving profiles. */
export function resolveResourceUrl(value: string, apiBase: string, publicBase: string) {
  if (!value || !value.startsWith('/') || value.startsWith('//')) return value
  if (/^\/api\/v1(?:[/?#]|$)/.test(value)) return apiBase.replace(/\/+$/, '') + value.slice(7)
  // Only bundled public assets should become paths on the local filesystem.
  if (/^\/(?:logo\.png(?:[?#]|$)|avaters\/|vendor\/)/.test(value)
      && !/(?:\.{2}|%2e|\\)/i.test(value.split(/[?#]/)[0]!))
    return publicBase + value.slice(1)
  if (/^https?:\/\//.test(apiBase)) return new URL(apiBase).origin + value
  return value
}
