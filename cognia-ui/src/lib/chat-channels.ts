import { channelApi, discoverApi, profileApi } from '@/api'
import type { ChannelCard } from '@/types/api'
import type { PickableChannel } from '@/components/ChatCommands.vue'

export async function chatChannels() {
  const profile = await profileApi.me()
  const channels: PickableChannel[] = profile.channels
    .map(item => ({ id: String(item.id), name: item.name, ownerLabel: '个人', embeddingReady: true }))
  for (const team of profile.teams) {
    try {
      const list: ChannelCard[] = await channelApi.list('TEAM', team.id)
      channels.push(...list.map(item => ({ id: String(item.id), name: item.name, ownerLabel: team.name || team.slug, embeddingReady: true })))
    } catch {
      // A team the viewer left or cannot read should not block chat.
    }
  }
  const subscriptions = await discoverApi.subscriptions().catch(() => [])
  for (const item of subscriptions) {
    if (!channels.some(channel => channel.id === String(item.id)))
      channels.push({ id: String(item.id), name: item.name, ownerLabel: item.ownerSlug, embeddingReady: true })
  }
  const readiness: Record<string, boolean> = await channelApi.embeddingReadiness(channels.map(channel => channel.id)).catch(() => ({} as Record<string, boolean>))
  return channels.map(channel => ({
    ...channel,
    embeddingReady: readiness[String(channel.id)] !== false,
  }))
}
