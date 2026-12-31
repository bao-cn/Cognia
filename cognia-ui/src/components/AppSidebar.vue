<script setup lang="ts">
import { IconDeviceMobile } from '@tabler/icons-vue'
import { mobileBridge, useMobile } from '@/stores/mobile'
import { useUserStore } from '@/stores/user'
import NavHistory from '@/components/NavHistory.vue'
import NavWorkspace from '@/components/NavWorkspace.vue'
import { supportsAgent } from '@/api/desktop-agent'
import NavMain from '@/components/NavMain.vue'
import ConsoleNavMain from '@/components/console/NavMain.vue'
import NavUser from '@/components/NavUser.vue'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
} from '@/components/ui/sidebar'
import { Badge } from '@/components/ui/badge'
import { defineEmits, defineProps } from 'vue'

const mobile = mobileBridge ? useMobile() : undefined
const user = useUserStore()
const emit = defineEmits<{
  'newChat': []
  'temporaryChat': []
}>()

defineProps({
  logo: {
    type: String,
    default: '/logo.png',
  },
  title: {
    type: String,
    default: 'Cognia',
  },
  badge_status: {
    type: Boolean,
    default: false,
  },
  badge_value: {
    type: String,
    default: 'Beta',
  },
  data: {
    type: Object,
  },
  isAdmin: {
    type: Boolean,
    default: false,
  }
})



</script>

<template>
  <Sidebar collapsible="offcanvas">
    <SidebarHeader>
      <SidebarMenu>
        <SidebarMenuItem class="flex items-center gap-2">
          <SidebarMenuButton as-child class="data-[slot=sidebar-menu-button]:p-1.5! hover:bg-sidebar active:bg-sidebar">
            <router-link to="/">
              <img :src="logo" alt="Cognia Logo" class="h-8! w-8! rounded-xl" />
              <span class="text-base font-semibold">{{ title }}</span>
            </router-link>
          </SidebarMenuButton>
          <div class="flex-1"></div>
          <Badge v-if="badge_status" variant="outline" class="bg-primary text-primary-foreground">{{ badge_value }}</Badge>
        </SidebarMenuItem>
      </SidebarMenu>
    </SidebarHeader>
    <SidebarContent class="min-h-0 overflow-x-hidden overflow-y-auto overscroll-contain">
      <NavMain v-if="!isAdmin" @new-chat="emit('newChat')" @temporary-chat="emit('temporaryChat')"/>
      <ConsoleNavMain v-if="isAdmin" :items="data?.navMain" />
      <NavWorkspace v-if="!isAdmin && supportsAgent" />
      <NavHistory v-if="!isAdmin" @new="emit('newChat')" />
    </SidebarContent>
    <SidebarFooter>
      <SidebarMenuButton v-if="mobile && user.hasPermission('chat:use')" @click="mobile.open = true">
        <IconDeviceMobile />手机控制
        <span v-if="mobile.current?.phase === 'active'" class="ms-auto text-xs text-emerald-600">已连接</span>
      </SidebarMenuButton>
      <NavUser />
    </SidebarFooter>
  </Sidebar>
</template>
