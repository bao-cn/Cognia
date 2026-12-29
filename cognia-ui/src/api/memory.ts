import { http } from './http'

export interface ManualMemory {
  id: string
  content: string
  workspaceId?: string | null
  version: number
}
export interface MemorySettings {
  enabled: boolean
  items: ManualMemory[]
}

const path = '/chat/memory'
export const memoryApi = {
  list: () => http.get<MemorySettings>(path),
  toggle: (enabled: boolean) => http.put<void>(path, { enabled }),
  save(content: string, workspaceId: string | null, item?: ManualMemory) {
    const data = { content, workspaceId, version: item?.version }
    return item ? http.put<void>(path + '/manual/' + item.id, data) : http.post<void>(path + '/manual', data)
  },
  remove: (item: ManualMemory) => http.delete(path + '/manual/' + item.id, { params: { version: item.version } }),
}
