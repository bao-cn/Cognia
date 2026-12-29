import { shallowRef } from 'vue'

export const imagePreview = shallowRef<{ url: string, title: string }>()

export function showImage(url: string, title?: string) {
  if (url) imagePreview.value = { url, title: title || '图片预览' }
}
