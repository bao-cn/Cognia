<script setup lang="ts">
import AppSidebar from "@/components/AppSidebar.vue"
import WindowActions from "@/components/WindowActions.vue"
import { useUserStore } from '@/stores/user'
import { useSiteStore } from "@/stores/site"
import {
  SidebarInset,
  SidebarProvider,
} from "@/components/ui/sidebar"
import {
  IconUsers,
  IconBooks,
  IconCpu,
  IconShield,
  IconSubtask,
  IconSettings2,
  IconDashboard,
  IconMail,
  IconThumbUp,
} from "@tabler/icons-vue"
const user = useUserStore()
const data = {
  navMain: [
    {
      title: "运营看板",
      url: "/console/dashboard",
      icon: IconDashboard,
    },
    {
      title: "组织管理",
      url: "#",
      icon: IconUsers,
      isActive: true,
      items: [
        {
          title: "用户管理",
          url: "/console/org/user",
        },
        {
          title: "角色管理",
          url: "/console/org/role",
        },
        {
          title: "团队管理",
          url: "/console/org/team",
        },
      ],
    },
    {
      title: "知识库管理",
      url: "#",
      icon: IconBooks,
      items: [
        {
          title: "知识库列表",
          url: "/console/kb/list",
        },
        {
          title: "文档回收站",
          url: "/console/kb/recycle",
        },
      ],
    },
    {
      title: "系统配置",
      url: "#",
      icon: IconCpu,
      items: [
        {
          title: "对象存储",
          url: "/console/system/object-storage",
        },
        {
          title: "登录方式",
          url: "/console/system/oauth",
        },
        {
          title: "插件授权",
          url: "/console/system/plugin-oauth",
        },
        ...(user.hasPermission('settings:read')
          ? [{ title: 'OAuth 应用管理', url: '/console/system/oauth-apps' }] : []),
        {
          title: "模型配置",
          url: "/console/system/model",
        },
        ...(user.hasPermission('tool:read') || user.hasPermission('settings:read')
          ? [{ title: '工具配置', url: '/console/system/tool' }] : []),
        ...(user.hasPermission('skill:read') ? [{ title: '技能管理', url: '/console/skills' }] : []),
        {
          title: "检索参数配置",
          url: "/console/system/retrieval",
        },
        {
          title: "文档处理",
          url: "/console/system/ingestion",
        },
        {
          title: "提示词配置",
          url: "/console/system/prompt",
        },
        {
          title: "开发模式",
          url: "/console/system/dev",
        },
      ],
    },
    // {
    //   title: "API 配置",
    //   url: "#",
    //   icon: IconApi,
    //   items: [
    //     {
    //       title: "API 密钥",
    //       url: "/console/api/key",
    //     },
    //     {
    //       title: "Webhook",
    //       url: "/console/api/webhook",
    //     },
    //     {
    //       title: "限流策略",
    //       url: "/console/api/rate-limit",
    //     },
    //   ],
    // },
    {
      title: "安全审计",
      url: "/console/security/audit",
      icon: IconShield,
    },
    {
      title: "质量评估",
      url: "/console/quality",
      icon: IconThumbUp,
    },
    {
      title: "计划任务",
      url: "/console/task",
      icon: IconSubtask,
    },
    {
      title: "邮件服务",
      url: "/console/mail",
      icon: IconMail,
    },
    {
      title: "系统设置",
      url: "/console/setting",
      icon: IconSettings2,
    },
  ]
}
const siteStore = useSiteStore()
</script>

<template>
  <SidebarProvider class="h-full min-h-0 overflow-hidden" :style="{
    '--sidebar-width': 'calc(var(--spacing) * 72)',
    '--header-height': 'calc(var(--spacing) * 12)',
  }">
    <AppSidebar variant="inset" :isAdmin="true" :data="data" :logo="siteStore.logo"
      :title="siteStore.siteName + ' Console'" :badge_status="true" :badge_value="'Beta'" />
    <SidebarInset class="flex h-full min-h-0 flex-1 flex-col overflow-hidden">
      <header class="flex h-12 shrink-0 items-center justify-end border-b px-4">
        <WindowActions />
      </header>
      <div class="@container/main flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto">
        <router-view v-slot="{ Component }">
          <KeepAlive include="ChannelDetail">
            <component :is="Component" />
          </KeepAlive>
        </router-view>
      </div>
    </SidebarInset>
  </SidebarProvider>
</template>
