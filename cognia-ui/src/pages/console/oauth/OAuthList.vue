<script setup lang="ts" generic="T">
import { onMounted, ref, shallowRef } from 'vue'
import { IconRefresh, IconSearch } from '@tabler/icons-vue'
import type { PageResult } from '@/types/api'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Spinner } from '@/components/ui/spinner'

const props = defineProps<{
  fetchPage: (page: number, keyword: string) => Promise<PageResult<T>>
  searchLabel: string
  empty: string
}>()
const data = shallowRef<PageResult<T>>()
const keyword = ref('')
const query = ref('')
const loading = ref(true)
const error = ref('')
let sequence = 0

async function load(page = 1): Promise<void> {
  const current = ++sequence
  loading.value = true
  error.value = ''
  try {
    const result = await props.fetchPage(page, query.value)
    if (current !== sequence) return
    if (page > 1 && !result.records.length) return load(Math.max(1, result.pages))
    data.value = result
  } catch (e) {
    if (current === sequence) error.value = e instanceof Error ? e.message : '加载失败'
  } finally {
    if (current === sequence) loading.value = false
  }
}
function search(term: string) {
  keyword.value = query.value = term.trim()
  void load()
}
function refresh() { void load(data.value?.page) }
defineExpose({ refresh, search })
onMounted(() => load())
</script>

<template>
  <section class="min-w-0 rounded-xl border bg-card">
    <form class="flex flex-wrap items-center gap-2 border-b p-3" role="search" @submit.prevent="search(keyword)">
      <Input v-model="keyword" type="search" class="min-w-0 basis-48 sm:max-w-sm grow" maxlength="100"
        :placeholder="searchLabel" :aria-label="searchLabel" />
      <Button variant="outline" size="sm" type="submit" :disabled="loading"><IconSearch />搜索</Button>
      <Button v-if="query" variant="ghost" size="sm" type="button" @click="search('')">清除筛选</Button>
      <Button variant="ghost" size="sm" class="ms-auto" type="button" :disabled="loading" @click="refresh">
        <IconRefresh />刷新
      </Button>
    </form>
    <div v-if="loading" role="status" class="flex justify-center gap-2 p-8 text-sm"><Spinner />正在加载…</div>
    <div v-else-if="error" role="alert" class="p-6 text-center text-sm text-destructive">
      {{ error }} <Button variant="link" @click="refresh">重试</Button>
    </div>
    <p v-else-if="!data?.records.length" class="p-8 text-center text-sm text-muted-foreground">
      {{ query ? '没有匹配的结果，请更换关键词或清除筛选。' : empty }}
    </p>
    <template v-else>
      <div class="divide-y"><slot :rows="data.records" /></div>
      <footer class="flex flex-wrap items-center justify-end gap-2 border-t p-3 text-xs tabular-nums text-muted-foreground">
        <span class="me-auto">共 {{ data.total }} 项 · 第 {{ data.page }} / {{ data.pages }} 页</span>
        <template v-if="data.pages > 1">
          <Button variant="outline" size="sm" :disabled="data.page <= 1" @click="load(data.page - 1)">上一页</Button>
          <Button variant="outline" size="sm" :disabled="data.page >= data.pages" @click="load(data.page + 1)">下一页</Button>
        </template>
      </footer>
    </template>
  </section>
</template>
