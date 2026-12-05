<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'

interface OutlineRound {
  id: string
  index: number
  user: string
  assistant: string
}

const props = defineProps<{
  rounds: OutlineRound[]
  activeId?: string
  busyId?: string
}>()

const emit = defineEmits<{ jump: [id: string] }>()

const TURN_SPACING = 10
const FADE = 24

const scroller = ref<HTMLElement | null>(null)
const nav = ref<HTMLElement | null>(null)
const preview = ref<{ id: string, top: number, left: number } | null>(null)
const pointerInside = ref(false)
const fadeTop = ref(false)
const fadeBottom = ref(false)
let leaveTimer: ReturnType<typeof setTimeout> | undefined
let resizeObserver: ResizeObserver | undefined

const activeIndex = computed(() => props.rounds.findIndex(round => round.id === props.activeId))
const previewRound = computed(() => props.rounds.find(round => round.id === preview.value?.id))

function plainText(value: string, max: number) {
  return value
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/^[#>*+\-\d.\s]+/gm, ' ')
    .replace(/[*_~#]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max)
}

const scrollerClass = computed(() => ({
  'outline-fade-top': fadeTop.value,
  'outline-fade-bottom': fadeBottom.value,
}))

function updateFades() {
  const el = scroller.value
  if (!el)
    return
  fadeTop.value = el.scrollTop > 1
  fadeBottom.value = el.scrollTop < el.scrollHeight - el.clientHeight - 1
}

function centerActive(force = false) {
  const el = scroller.value
  if (!el || activeIndex.value < 0 || (pointerInside.value && !force))
    return
  const mark = el.querySelector<HTMLElement>(`[data-outline-id="${CSS.escape(props.activeId ?? '')}"]`)
  if (!mark)
    return
  const top = mark.offsetTop + mark.offsetHeight / 2
  const height = el.clientHeight
  const padding = Math.min(FADE + 20, height / 3)
  if (top >= el.scrollTop + padding && top <= el.scrollTop + height - padding)
    return
  el.scrollTo({ top: Math.max(0, top - height / 2), behavior: 'smooth' })
}

function previewFor(round: OutlineRound, event: MouseEvent | FocusEvent) {
  if (leaveTimer)
    clearTimeout(leaveTimer)
  const target = event.currentTarget as HTMLElement
  const rect = target.getBoundingClientRect()
  const railRect = nav.value?.getBoundingClientRect()
  preview.value = {
    id: round.id,
    top: Math.min(window.innerHeight - 76, Math.max(76, rect.top + rect.height / 2)),
    left: (railRect?.left ?? rect.left) - 10,
  }
}

function hidePreview() {
  if (leaveTimer)
    clearTimeout(leaveTimer)
  leaveTimer = setTimeout(() => {
    preview.value = null
  }, 90)
}

function jump(round: OutlineRound) {
  preview.value = null
  emit('jump', round.id)
}

function onKeydown(event: KeyboardEvent, index: number) {
  const direction = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0
  if (!direction)
    return
  event.preventDefault()
  const next = props.rounds[index + direction]
  const el = next
    ? scroller.value?.querySelector<HTMLElement>(`[data-outline-id="${CSS.escape(next.id)}"]`)
    : null
  el?.focus()
  el?.scrollIntoView({ block: 'nearest' })
}

onMounted(() => {
  updateFades()
  resizeObserver = new ResizeObserver(updateFades)
  if (scroller.value)
    resizeObserver.observe(scroller.value)
  void nextTick(centerActive)
})

onBeforeUnmount(() => {
  if (leaveTimer)
    clearTimeout(leaveTimer)
  resizeObserver?.disconnect()
})

watch(() => props.activeId, () => void nextTick(centerActive))
watch(() => props.rounds.length, () => void nextTick(() => {
  updateFades()
  centerActive()
}))
</script>

<template>
  <nav
    v-if="rounds.length > 1"
    ref="nav"
    class="relative w-7 select-none"
    aria-label="对话轮次导航"
    @pointerenter="pointerInside = true"
    @pointerleave="pointerInside = false; hidePreview()"
  >
    <div
      ref="scroller"
      class="outline-scroll max-h-[min(420px,58vh)] overflow-y-auto py-1.5 scrollbar-none"
      :class="scrollerClass"
      @scroll="updateFades(); preview = null"
    >
      <div class="relative" :style="{ height: `${rounds.length * TURN_SPACING}px` }">
        <button
          v-for="(round, index) in rounds"
          :key="round.id"
          type="button"
          class="outline-mark absolute right-0 left-0 h-2.5 rounded-sm outline-none"
          :class="{
            'outline-mark-active': round.id === activeId,
            'outline-mark-preview': round.id !== activeId && round.id === preview?.id,
            'outline-mark-busy': round.id === busyId,
          }"
          :style="{ top: `${index * TURN_SPACING}px` }"
          :data-outline-id="round.id"
          :aria-label="`第 ${round.index + 1} 轮对话`"
          :aria-current="round.id === activeId ? 'true' : undefined"
          :aria-busy="round.id === busyId ? 'true' : undefined"
          @mouseenter="previewFor(round, $event)"
          @focus="previewFor(round, $event); pointerInside = true"
          @mouseleave="hidePreview"
          @blur="hidePreview(); pointerInside = false"
          @click="jump(round)"
          @keydown="onKeydown($event, index)"
        />
      </div>
    </div>

    <Teleport to="body">
      <Transition name="outline-pop">
        <div
          v-if="previewRound"
          role="tooltip"
          class="pointer-events-none fixed z-[80] w-72 -translate-x-full -translate-y-1/2 rounded-xl border bg-popover p-3 text-popover-foreground shadow-xl"
          :style="{ top: `${preview?.top ?? 0}px`, left: `${preview?.left ?? 0}px` }"
        >
          <div class="mb-1 flex items-center justify-between text-[11px] text-muted-foreground">
            <span>第 {{ previewRound.index + 1 }} 轮</span>
            <span v-if="previewRound.id === activeId">当前</span>
          </div>
          <p class="line-clamp-1 text-xs font-medium leading-5">
            {{ plainText(previewRound.user, 120) }}
          </p>
          <p v-if="previewRound.assistant" class="mt-1 line-clamp-3 text-xs leading-5 text-muted-foreground">
            {{ plainText(previewRound.assistant, 240) }}
          </p>
        </div>
      </Transition>
    </Teleport>
  </nav>
</template>

<style scoped>
.outline-scroll {
  scrollbar-width: none;
  overscroll-behavior: contain;
}

.outline-scroll::-webkit-scrollbar {
  display: none;
}

.outline-fade-top {
  mask-image: linear-gradient(to bottom, transparent 0, #000 24px, #000 100%);
}

.outline-fade-bottom {
  mask-image: linear-gradient(to bottom, #000 0, #000 calc(100% - 24px), transparent 100%);
}

.outline-fade-top.outline-fade-bottom {
  mask-image: linear-gradient(
    to bottom,
    transparent 0,
    #000 24px,
    #000 calc(100% - 24px),
    transparent 100%
  );
}

.outline-mark::before {
  position: absolute;
  top: 50%;
  left: 0;
  width: 20px;
  height: 2px;
  border-radius: 2px;
  background: var(--muted-foreground);
  opacity: 0.3;
  content: '';
  transform: translateY(-50%) scaleX(0.6);
  transform-origin: left center;
  transition: transform 140ms ease, opacity 140ms ease, background-color 140ms ease;
}

.outline-mark-preview::before {
  opacity: 0.55;
  transform: translateY(-50%) scaleX(0.9);
}

.outline-mark-active::before {
  background: var(--primary);
  opacity: 1;
  box-shadow: 0 0 14px -4px var(--primary);
  transform: translateY(-50%) scaleX(1);
}

.outline-mark-busy::before {
  animation: outline-pulse 1s ease-in-out infinite;
}

.outline-mark:focus-visible::before {
  background: var(--ring);
  opacity: 1;
  transform: translateY(-50%) scaleX(1);
}

.outline-mark:focus-visible::after {
  position: absolute;
  inset: 0 auto 0 0;
  width: 20px;
  border-radius: 4px;
  outline: 1px solid var(--ring);
  outline-offset: -1px;
  content: '';
}

@keyframes outline-pulse {
  0%,
  100% {
    opacity: 1;
  }

  50% {
    opacity: 0.3;
  }
}

.outline-pop-enter-active,
.outline-pop-leave-active {
  transition: opacity 120ms ease, transform 120ms ease;
}

.outline-pop-enter-from,
.outline-pop-leave-to {
  opacity: 0;
  transform: translate(-100%, -50%) translateX(4px);
}

@media (prefers-reduced-motion: reduce) {
  .outline-mark::before,
  .outline-mark-busy::before,
  .outline-pop-enter-active,
  .outline-pop-leave-active {
    animation: none;
    transition: none;
  }
}
</style>
