<script setup lang="ts">
import { createReusableTemplate } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import { IconArrowUpRight, IconBolt, IconPlus, IconLock, IconWorld } from '@tabler/icons-vue'
import { toast } from 'vue-sonner'
import { localSkills } from '@/api/desktop-agent'
import { skillApi } from '@/api/skills'
import { teamApi } from '@/api/team'
import type { Skill, SkillDraft } from '@/types/api'
import { useUserStore } from '@/stores/user'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Spinner } from '@/components/ui/spinner'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'

const [DefineSkillActions, SkillActions] = createReusableTemplate<{ skill: Skill }>()
const props = defineProps<{ discover?: boolean, ownerType?: 'USER' | 'TEAM', ownerId?: string, ownerName?: string, writable?: boolean }>()
const personal = computed(() => !!props.ownerId && props.ownerType === 'USER')
const user = useUserStore()
const tab = ref(props.discover ? 'discover' : 'mine')
const skills = ref<Skill[]>([])
const loading = ref(false)
const busy = ref(false)
const error = ref('')
const keyword = ref('')
const spaces = ref<{ key: string, label: string }[]>([])
const selectedSpace = ref('')
const editing = ref<Skill>()
const open = ref(false)
const deleting = ref<Skill>()
const preview = ref<Skill>()
const blank = () => ({ name: '', description: '', instructions: '', isPublic: false })
const form = ref(blank())
const visible = computed(() => skills.value.filter(s =>
  (props.ownerId || tab.value === 'discover' || (tab.value === 'mine' ? s.member : s.subscribed))
  && [s.name, s.description, s.ownerSlug].join(' ').toLowerCase().includes(keyword.value.trim().toLowerCase())))
let revision = 0
async function load() {
  const seq = ++revision
  loading.value = true
  error.value = ''
  try {
    const result = await skillApi.list({ ownerType: props.ownerType, ownerId: props.ownerId, discover: tab.value === 'discover' })
    const local = !props.ownerId && tab.value === 'mine' ? await localSkills().catch(() => {
      toast.error('无法读取本机技能目录')
      return []
    }) : []
    if (seq === revision) skills.value = [...local, ...result]
  } catch (e) {
    if (seq === revision) error.value = e instanceof Error ? e.message : '技能加载失败'
  } finally {
    if (seq === revision) loading.value = false
  }
}
watch([tab, () => props.ownerId], load, { immediate: true })

async function edit(skill?: Skill) {
  editing.value = skill
  form.value = skill ? { name: skill.name, description: skill.description, instructions: skill.instructions, isPublic: skill.isPublic } : blank()
  if (skill || props.ownerId) {
    spaces.value = [{ key: skill ? skill.ownerType + '/' + skill.ownerId : props.ownerType + '/' + props.ownerId,
      label: skill?.ownerSlug || props.ownerName || '' }]
  } else {
    spaces.value = [{ key: 'USER/' + user.profile?.id, label: '个人空间 · ' + user.profile?.username }]
    try {
      const teams = await teamApi.mine()
      for (const team of teams.filter(t => ['OWNER', 'MANAGER', 'EDITOR', 'MAINTAINER'].includes(t.role || '')))
        spaces.value.push({ key: 'TEAM/' + team.id, label: '团队 · ' + team.name })
    } catch { toast.error('无法加载团队，可在个人空间创建') }
  }
  selectedSpace.value = spaces.value[0]!.key
  open.value = true
}

async function change(action: () => Promise<unknown>, message: string) {
  if (busy.value) return
  busy.value = true
  try {
    await action()
    open.value = false
    deleting.value = undefined
    preview.value = undefined
    toast.success(message)
    await load()
  } catch (e) {
    toast.error(e instanceof Error ? e.message : '操作失败')
  } finally { busy.value = false }
}

function save() {
  if (!form.value.name.trim() || !form.value.instructions.trim()) return toast.error('请填写名称和技能指令')
  const [type, id] = selectedSpace.value.split('/')
  const draft: SkillDraft = { ...form.value, ownerType: type === 'TEAM' ? 'TEAM' : 'USER', ownerId: id! }
  void change(async () => {
    await skillApi.save(draft, editing.value?.id)
    if (!editing.value) tab.value = 'mine'
  }, '技能已保存')
}
</script>

<template>
  <DefineSkillActions v-slot="{ skill }">
    <Button v-if="skill.canEdit && !discover" size="sm" variant="ghost" @click="edit(skill); preview = undefined">编辑</Button>
    <Button v-if="skill.canEdit && !discover" size="sm" variant="ghost" class="text-destructive" @click="deleting = skill; preview = undefined">删除</Button>
    <Button v-if="!skill.member || skill.subscribed" size="sm" class="ml-auto" :variant="skill.subscribed ? 'secondary' : 'default'"
      :disabled="busy" @click="change(() => skillApi.subscribe(skill.id, !skill.subscribed), skill.subscribed ? '已取消订阅' : '已订阅，可在对话中选择')">
      {{ skill.subscribed ? '取消订阅' : '订阅' }}
    </Button>
    <Button v-if="skill.enabled && (skill.member || skill.subscribed)" as-child size="sm" class="ml-auto">
      <RouterLink :to="{ name: 'Chat', query: { skill: skill.id } }">用于对话</RouterLink>
    </Button>
  </DefineSkillActions>
  <section :class="discover ? 'space-y-4' : 'overflow-hidden rounded-xl border bg-card'">
    <header v-if="personal" class="flex items-center justify-between border-b px-4 py-3">
      <div>
        <h2 class="flex items-center gap-2 text-sm font-semibold"><IconBolt class="size-4" />个人技能</h2>
        <p class="mt-0.5 text-xs text-muted-foreground">{{ skills.length }} 个技能</p>
      </div>
      <Button v-if="writable" variant="ghost" size="sm" @click="edit()">
        <IconPlus class="mr-1 size-4" />新建
      </Button>
    </header>
    <header v-else-if="!discover" class="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
      <h2 class="flex items-center gap-2 text-sm font-semibold"><IconBolt class="size-4" />{{ ownerType === 'TEAM' ? '团队技能' : '技能库' }}</h2>
      <Tabs v-if="!ownerId" v-model="tab">
        <TabsList>
          <TabsTrigger value="mine">我的空间</TabsTrigger>
          <TabsTrigger value="subscribed">已订阅</TabsTrigger>
        </TabsList>
      </Tabs>
      <Button v-if="!ownerId || writable" size="sm" @click="edit()"><IconPlus />新建技能</Button>
    </header>
    <div v-if="!ownerId || skills.length > 5" class="flex items-center gap-3" :class="!discover && 'px-4 pt-4'">
      <Input v-model="keyword" :class="discover && 'max-w-md'" placeholder="搜索名称、简介或空间" aria-label="搜索技能" />
      <span v-if="discover && !loading" class="ml-auto shrink-0 text-xs text-muted-foreground">共 {{ visible.length }} 个技能</span>
    </div>
    <div v-if="loading" class="flex justify-center p-8"><Spinner /></div>
    <div v-else-if="error" class="p-6 text-center text-sm text-destructive">{{ error }} <Button variant="link" @click="load">重试</Button></div>

    <div v-else-if="personal && visible.length" class="flex flex-col divide-y">
      <button v-for="skill in visible" :key="skill.id" type="button"
        class="flex items-center gap-3 px-4 py-3 text-left hover:bg-muted/50"
        @click="preview = skill">
        <div class="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
          <IconBolt class="size-4 text-muted-foreground" />
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-2">
            <p data-i18n-skip class="truncate text-sm font-medium">{{ skill.name }}</p>
            <Badge variant="outline" class="shrink-0">{{ skill.isPublic ? '公开' : '私密' }}</Badge>
            <Badge v-if="!skill.enabled" variant="destructive">已停用</Badge>
          </div>
          <p class="truncate text-xs text-muted-foreground"><span data-i18n-skip>{{ skill.description || '暂无简介' }}</span></p>
        </div>
        <IconArrowUpRight class="size-4 shrink-0 text-muted-foreground" />
      </button>
    </div>
    <div v-else-if="personal && !skills.length" class="flex flex-col items-center gap-2 px-4 py-10 text-center">
      <IconBolt class="size-8 text-muted-foreground/50" />
      <p class="text-sm text-muted-foreground">还没有技能</p>
      <Button v-if="writable" size="sm" variant="outline" @click="edit()">
        <IconPlus class="mr-1 size-4" />创建第一个技能
      </Button>
    </div>
    <div v-else-if="!visible.length" class="p-8 text-center text-sm text-muted-foreground">
      {{ keyword ? '没有匹配的技能' : tab === 'subscribed' ? '还没有订阅技能，可前往发现广场查看。' : '暂无可见技能' }}
    </div>
    <div v-else class="grid gap-4" :class="{ 'md:grid-cols-2': !ownerId, 'xl:grid-cols-3': discover, 'p-4': !discover }">
      <article v-for="skill in visible" :key="skill.id" class="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-4 transition hover:border-primary/25 hover:shadow-sm">
        <div class="flex items-center gap-2">
          <IconBolt v-if="discover" class="size-7 shrink-0 rounded-lg bg-teal-500/10 p-1 text-teal-600" />
          <h3 data-i18n-skip class="truncate text-sm font-semibold">{{ skill.name }}</h3>
          <Badge v-if="skill.builtin && skill.canEdit" variant="secondary">内置模板</Badge>
          <Badge v-if="!skill.enabled" variant="destructive">已停用</Badge>
          <Badge variant="outline" class="shrink-0 gap-1">
            <IconWorld v-if="skill.isPublic" /><IconLock v-else />{{ skill.local ? '本机' : skill.isPublic ? '公开' : '私有' }}
          </Badge>
        </div>
        <p v-if="skill.local" class="text-xs text-muted-foreground">本机 · ~/.cognia/skills</p>
        <RouterLink v-else :to="'/' + skill.ownerSlug" class="truncate text-xs text-muted-foreground hover:underline">
          {{ skill.ownerType === 'TEAM' ? '团队' : '个人' }} · @{{ skill.ownerSlug }}
        </RouterLink>
        <p data-i18n-skip class="line-clamp-2 break-words text-sm text-muted-foreground">{{ skill.description || skill.instructions }}</p>
        <div class="mt-auto flex flex-wrap items-center gap-1 pt-1">
          <Button size="sm" variant="outline" @click="preview = skill">查看指令</Button>
          <SkillActions :skill="skill" />
        </div>
      </article>
    </div>
    <Dialog v-model:open="open">
      <DialogContent class="max-h-[90vh] overflow-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{{ editing ? '编辑技能' : '新建技能' }}</DialogTitle>
          <DialogDescription>在对话中选择技能后，模型会按指令回答。技能不会增加工具权限。</DialogDescription>
        </DialogHeader>
        <form class="grid gap-4" @submit.prevent="save">
          <div class="grid gap-2">
            <Label>所属空间</Label>
            <Select v-model="selectedSpace" :disabled="!!editing || !!ownerId">
              <SelectTrigger class="w-full"><SelectValue /></SelectTrigger>
              <SelectContent><SelectItem v-for="space in spaces" :key="space.key" :value="space.key">{{ space.label }}</SelectItem></SelectContent>
            </Select>
          </div>
          <div class="grid gap-2"><Label for="skill-name">名称</Label><Input id="skill-name" v-model="form.name" maxlength="80" required placeholder="例如，论文摘要助手" /></div>
          <div class="grid gap-2"><Label for="skill-desc">简介（选填）</Label><Input id="skill-desc" v-model="form.description" maxlength="300" /></div>
          <div class="grid gap-2"><Label for="skill-instructions">技能指令</Label>
            <Textarea id="skill-instructions" v-model="form.instructions" class="min-h-36" maxlength="12000" required placeholder="概括研究问题、方法和结论。单独列出证据不足的部分。" />
          </div>
          <div class="flex items-center justify-between gap-4">
            <div><Label for="skill-public">公开技能</Label>
              <p class="mt-1 text-xs text-muted-foreground">{{ form.isPublic ? '其他用户可查看完整指令并订阅，请勿填写敏感信息。' : (selectedSpace.startsWith('TEAM/') ? '仅团队成员可用。' : '仅你自己可用。') + (editing?.isPublic ? ' 保存后将移除外部订阅。' : '') }}</p>
            </div>
            <Switch id="skill-public" v-model="form.isPublic" />
          </div>
          <DialogFooter><Button type="button" variant="outline" @click="open = false">取消</Button><Button type="submit" :disabled="busy">保存技能</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
    <Dialog :open="!!preview" @update:open="preview = undefined">
      <DialogContent>
        <DialogHeader><DialogTitle>{{ preview?.name }}</DialogTitle><DialogDescription>技能指令 · @{{ preview?.ownerSlug }}</DialogDescription></DialogHeader>
        <pre data-i18n-skip class="max-h-[55vh] overflow-auto whitespace-pre-wrap break-words rounded-lg bg-muted p-3 text-sm">{{ preview?.instructions }}</pre>
        <DialogFooter v-if="personal && preview"><SkillActions :skill="preview" /></DialogFooter>
      </DialogContent>
    </Dialog>
    <Dialog :open="!!deleting" @update:open="deleting = undefined">
      <DialogContent>
        <DialogHeader><DialogTitle>删除「{{ deleting?.name }}」？</DialogTitle><DialogDescription>删除后将取消所有订阅，空间成员也无法再使用该技能。</DialogDescription></DialogHeader>
        <DialogFooter><Button variant="outline" @click="deleting = undefined">取消</Button>
          <Button variant="destructive" :disabled="busy" @click="change(() => skillApi.remove(deleting!.id), '已删除技能')">确认删除</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </section>
</template>
