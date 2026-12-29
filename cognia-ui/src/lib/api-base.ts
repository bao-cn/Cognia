import { resolveResourceUrl } from './resource-url'

export const API_BASE = (import.meta.env.VITE_API_BASE_URL || '/api/v1').replace(/\/+$/, '')

export function resourceUrl(value?: string | null): string {
  return resolveResourceUrl(value || '', API_BASE, import.meta.env.BASE_URL)
}
