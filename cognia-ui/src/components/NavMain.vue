<script setup lang="ts">
import {
  IconCirclePlusFilled,
  IconSpy,
  IconBrandSafari,
  IconHome,
  IconUserCircle,
  IconSearch,
  IconRobot,
} from "@tabler/icons-vue"
import { Button } from '@/components/ui/button'
import { Kbd, KbdGroup } from '@/components/ui/kbd'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { computed } from 'vue'
import { LoaderCircleIcon, ShieldAlertIcon } from '@lucide/vue'
import { useChatTasks } from '@/stores/chat-tasks'
import { useRouter } from 'vue-router'
import { useSearchStore } from '@/stores/search'
import { useUserStore } from '@/stores/user'
import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'

const tasks = useChatTasks()
const temporaryTask = computed(() => tasks.find(null, true))
const router = useRouter()
const searchStore = useSearchStore()
const userStore = useUserStore()
const emit = defineEmits<{ 'newChat': []; 'temporaryChat': [] }>()
</script>

<template>
  <SidebarGroup>
    <SidebarGroupContent class="flex flex-col gap-2">
      <SidebarMenu>
        <SidebarMenuItem class="flex items-center gap-2">
          <SidebarMenuButton @click="emit('newChat')"
            class="bg-primary text-primary-foreground hover:bg-primary/90 hover:text-primary-foreground active:bg-primary/90 active:text-primary-foreground min-w-8 duration-200 ease-linear cursor-pointer">
            <IconCirclePlusFilled />
            <span>新建对话</span>
          </SidebarMenuButton>
          <TooltipProvider>
            <Tooltip disable-hoverable-content>
              <TooltipTrigger as-child>
                <Button size="icon" class="relative size-8 group-data-[collapsible=icon]:opacity-0 cursor-pointer"
                  variant="outline" aria-label="临时对话" @click="emit('temporaryChat')">
                  <ShieldAlertIcon v-if="temporaryTask?.approval" aria-label="等待授权" class="text-amber-500" />
                  <LoaderCircleIcon v-else-if="temporaryTask" aria-label="正在执行" class="animate-spin" />
                  <IconSpy v-else />
                  <span v-if="tasks.temporaryResult" role="status" aria-label="任务结果未读"
                    class="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-blue-500" />
                </Button>
              </TooltipTrigger>
              <TooltipContent data-sidebar-tip class="pointer-events-none">
                <p>{{ temporaryTask?.approval ? '返回临时对话完成授权' : temporaryTask ? '返回进行中的临时对话' : tasks.temporaryResult ? '查看临时对话的任务结果' : '进入临时对话' }}</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>
        </SidebarMenuItem>
      </SidebarMenu>

      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton class="text-sidebar-foreground/70 cursor-pointer" @click="searchStore.openSearch()">
            <IconSearch />
            <span>搜索</span>
            <KbdGroup class="ml-auto">
              <Kbd>⌘</Kbd>
              <Kbd>K</Kbd>
            </KbdGroup>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>

      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton :is-active="$route.name === 'Discover'" @click="router.push('/discover')">
            <IconBrandSafari />
            <span>发现广场</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>

      <SidebarMenu v-if="userStore.profile?.username">
        <SidebarMenuItem>
          <SidebarMenuButton :is-active="$route.name === 'OwnerProfile' && $route.params.identifier === userStore.profile.username"
            @click="router.push({ name: 'OwnerProfile', params: { identifier: userStore.profile.username } })">
            <IconHome />
            <span>我的主页</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>

      <SidebarMenu>
        <SidebarMenuItem>
          <SidebarMenuButton :is-active="$route.name === 'Skills' || $route.name === 'MyChannels'" @click="router.push('/channels')">
            <IconUserCircle />
            <span>个人空间</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>

      <SidebarMenu v-if="userStore.hasPermission('bot:read')">
        <SidebarMenuItem>
          <SidebarMenuButton @click="router.push('/bots')">
            <IconRobot />
            <span>机器人</span>
          </SidebarMenuButton>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarGroupContent>
  </SidebarGroup>
</template>
