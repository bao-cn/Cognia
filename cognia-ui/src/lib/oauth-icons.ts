import { IconBrandAppleFilled, IconBrandGoogleFilled, IconBrandGithub, IconLink } from '@tabler/icons-vue'
import type { Component } from 'vue'

const providers = new Map<string, Component>([
  ['GOOGLE', IconBrandGoogleFilled],
  ['APPLE', IconBrandAppleFilled],
  ['GITHUB', IconBrandGithub],
  ['OIDC', IconLink],
])

export function oauthIcon(code: string) {
  return providers.get(code.toUpperCase()) ?? IconLink
}
