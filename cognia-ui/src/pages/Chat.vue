<template>
  <MessageScrollerProvider auto-scroll>
    <div
      ref="chatRoot"
      class="relative flex min-h-0 w-full flex-1 flex-col overflow-hidden"
      @dragenter.prevent="onDragEnter" @dragover.prevent="onDragOver"
      @dragleave.prevent="onDragLeave" @drop.prevent="onDrop">
      <div v-if="dragActive" class="pointer-events-none absolute inset-3 z-50 flex items-center justify-center rounded-2xl border-2 border-dashed border-primary/60 bg-background/85 backdrop-blur-sm">
        <div class="flex flex-col items-center gap-2 text-center">
          <PaperclipIcon class="size-8 text-primary" />
          <p class="text-sm font-medium">松开以上传文件</p>
          <p class="text-xs text-muted-foreground">图片 JPEG / GIF / PNG / WebP，文档 PDF / Office</p>
        </div>
      </div>
      <div class="mx-auto flex h-full min-h-0 w-full max-w-4xl flex-col gap-4">
        <div class="min-h-0 flex-1">
          <Empty v-if="messages.length === 0" class="h-full">
            <FlickeringGrid
              class="absolute top-0 left-0 w-full h-full mask-[radial-gradient(450px_circle_at_center,white,transparent)]"
              :square-size="8" :grid-gap="4" :color="'#9C9C9C'" :max-opacity="0.15" :flicker-chance="0.1" />
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <MessageCircleDashedIcon />
              </EmptyMedia>
              <EmptyTitle>准备好问点什么了吗？</EmptyTitle>
              <EmptyDescription>
                {{ capabilities.retrievalAvailable === false ? '输入 / 使用技能' : '输入 @ 选择知识库，输入 / 使用技能' }}
              </EmptyDescription>
            </EmptyHeader>
          </Empty>
          <MessageScroller v-else class="h-full min-h-0">
            <MessageScrollerViewport class="mt-4 scrollbar-none">
              <MessageScrollerContent :aria-busy="busy" class="gap-6 px-8 py-0">
                <template v-for="(message, index) in messages" :key="message.id">
                  <MessageScrollerItem v-if="message.role === 'user'" :message-id="message.id" scroll-anchor
                    class="ms-anim-slide-up">
                    <Message align="end">
                      <MessageContent>
                        <Bubble align="end" variant="muted">
                          <BubbleContent data-chat-text>
                            <template v-for="(piece, i) in splitDraft(getMessageText(message), message.metrics?.skillRefs)" :key="i">
                              <template v-if="typeof piece === 'string'">{{ piece }}</template>
                              <Badge v-else variant="secondary" class="mx-0.5 max-w-full align-baseline" data-i18n-skip>
                                <span class="truncate">/{{ piece.name }}</span>
                              </Badge>
                            </template>
                          </BubbleContent>
                        </Bubble>
                        <AttachmentGroup v-if="message.attachments?.length" class="flex-wrap justify-end">
                          <Attachment v-for="(file, i) in message.attachments" :key="i" size="sm" class="max-w-64">
                            <AttachmentTrigger v-if="file.kind === 'IMAGE' && file.url" type="button" :aria-label="'预览 ' + file.name"
                              @click="showImage(resourceUrl(file.url), file.name)" />
                            <AttachmentMedia :variant="file.kind === 'IMAGE' && file.url ? 'image' : 'icon'">
                              <img v-if="file.kind === 'IMAGE' && file.url" :src="resourceUrl(file.url)" :alt="file.name" />
                              <FileTextIcon v-else />
                            </AttachmentMedia>
                            <AttachmentContent><AttachmentTitle data-i18n-skip>{{ file.name }}</AttachmentTitle></AttachmentContent>
                          </Attachment>
                        </AttachmentGroup>
                        <MessageFooter class="mt-1 gap-0.5 opacity-0 transition-opacity group-hover/message:opacity-100">
                          <TooltipProvider :delay-duration="150">
                            <Tooltip>
                              <TooltipTrigger as-child>
                                <Button type="button" variant="ghost" size="icon-xs" aria-label="复制" @click="copyMessage(message)">
                                  <CopyIcon />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>复制</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger as-child>
                                <Button type="button" variant="ghost" size="icon-xs" aria-label="编辑" @click="editMessage(message, index)">
                                  <PencilIcon />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>编辑</TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        </MessageFooter>
                      </MessageContent>
                    </Message>
                  </MessageScrollerItem>
                  <MessageScrollerItem v-else :message-id="message.id">
                    <Message>
                      <MessageContent class="gap-3">
                        <AgentTrace :steps="getSteps(message)" :notice="message.progress?.notice || message.metrics?.execution?.notice" :awaiting="message === messages.at(-1) ? approval?.name : undefined"
                          :finalizing="!!agentTurn?.finalizing && message === messages.at(-1) && !message.error && !message.parts.some(part => part.type === 'text' || part.type === 'reasoning')"
                          :planning="!!agentTurn && !message.error && !agentTurn.finalizing && message === messages.at(-1) && !message.parts.some(runningTool)" />
                        <div data-chat-text>
                          <CitationMarkdown
                            :text="getMessageText(message)"
                            :downloads="message.downloads"
                            :account="workspaces.account"
                            :citations="message.citations"
                            :streaming="busy && message === messages.at(-1)"
                            @cite="index => scrollToCitation(message, index)"
                          />
                        </div>
                        <p v-if="message.error" role="alert" data-chat-text data-agent-error
                          class="whitespace-pre-wrap text-sm text-destructive [overflow-wrap:anywhere]">{{ message.error }}</p>
                        <MessageCitations
                          v-if="message.role === 'assistant' && message.citations?.length && !(busy && message === messages.at(-1))"
                          :message-id="message.id"
                          :sources="message.citations"
                          :reveal-index="message.revealIndex"
                          @preview="openCitationPreview"
                        />
                        <div v-if="message.downloads?.length && !(busy && message === messages.at(-1))"
                          class="grid w-full grid-cols-[repeat(auto-fit,minmax(min(100%,18rem),1fr))] gap-2">
                          <AgentOutputFile v-for="file in message.downloads" :key="file.id" :file="file" :account="workspaces.account" />
                        </div>
                        <MessageFooter
                          v-if="!(busy && message === messages.at(-1))"
                          class="mt-1 gap-0.5 opacity-0 transition-opacity group-hover/message:opacity-100"
                        >
                          <TooltipProvider :delay-duration="150">
                            <Tooltip>
                              <TooltipTrigger as-child>
                                <Button type="button" variant="ghost" size="icon-xs" aria-label="有帮助"
                                  :class="message.feedback === 'LIKE' ? 'text-emerald-500' : ''"
                                  @click="submitFeedback(message, 'LIKE')">
                                  <ThumbsUpIcon :fill="message.feedback === 'LIKE' ? 'currentColor' : 'none'" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>有帮助</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger as-child>
                                <Button type="button" variant="ghost" size="icon-xs" aria-label="没帮助"
                                  :class="message.feedback === 'DISLIKE' ? 'text-destructive' : ''"
                                  @click="submitFeedback(message, 'DISLIKE')">
                                  <ThumbsDownIcon :fill="message.feedback === 'DISLIKE' ? 'currentColor' : 'none'" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>没帮助</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger as-child>
                                <Button type="button" variant="ghost" size="icon-xs" :aria-label="message.favorited ? '取消收藏' : '收藏'"
                                  @click="toggleMessageFavorite(message)">
                                  <StarIcon :fill="message.favorited ? 'currentColor' : 'none'" :class="message.favorited ? 'text-amber-500' : ''" />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>{{ message.favorited ? '取消收藏' : '收藏' }}</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger as-child>
                                <Button type="button" variant="ghost" size="icon-xs" aria-label="复制" @click="copyMessage(message)">
                                  <CopyIcon />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>复制</TooltipContent>
                            </Tooltip>
                            <Tooltip>
                              <TooltipTrigger as-child>
                                <Button type="button" variant="ghost" size="icon-xs" aria-label="分叉到新对话" @click="forkMessage(index)">
                                  <GitBranchIcon />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>分叉到新对话</TooltipContent>
                            </Tooltip>
                            <Tooltip v-if="index === messages.length - 1">
                              <TooltipTrigger as-child>
                                <Button type="button" variant="ghost" size="icon-xs" aria-label="重新生成"
                                  @click="regenerateMessage(index)">
                                  <RotateCcwIcon />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>重新生成</TooltipContent>
                            </Tooltip>
                            <Tooltip v-if="message.timeline || (message.traceId && canDebug)">
                              <TooltipTrigger as-child>
                                <Button type="button" variant="ghost" size="icon-xs" aria-label="查看链路"
                                  @click="message.timeline ? debugStore.showLocal(message.timeline) : debugStore.showTrace(message.traceId!)">
                                  <ActivityIcon />
                                </Button>
                              </TooltipTrigger>
                              <TooltipContent>{{ message.timeline ? '查看执行详情' : '查看开发链路' }}</TooltipContent>
                            </Tooltip>
                          </TooltipProvider>
                        </MessageFooter>
                      </MessageContent>
                    </Message>
                  </MessageScrollerItem>
                </template>
                <div data-composer-spacer :style="{ height: `${trayHeight}px` }" class="shrink-0 transition-[height] duration-200" aria-hidden="true" />
              </MessageScrollerContent>
            </MessageScrollerViewport>
            <MessageScrollerButton :style="{ bottom: trayVisible ? `${16 + trayHeight}px` : undefined, transition: 'bottom 240ms cubic-bezier(0.22, 1, 0.36, 1)' }" />
          </MessageScroller>
        </div>
        <div class="shrink-0 px-8 pt-0">
          <div v-if="truncatedNotice"
            class="mx-auto mb-2 flex w-full max-w-3xl items-center justify-center gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-xs text-destructive">
            <span>{{ truncatedNotice }}</span>
            <button type="button" class="rounded p-0.5 hover:bg-destructive/10" aria-label="关闭提示" @click="truncatedNotice = ''">
              <XIcon class="size-3" />
            </button>
          </div>
          <div v-if="archived"
            class="mx-auto mb-2 flex w-full max-w-3xl flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            <template v-if="workspaceArchived">
              <span>工作空间已归档，恢复后才能继续对话。</span>
              <Button variant="outline" size="sm" class="h-7" @click="workspaces.setArchived(workspaces.conversationSpace, false)">恢复工作空间</Button>
            </template>
            <template v-else>
              <span>该对话已归档，恢复后才能继续对话。</span>
              <Button variant="outline" size="sm" class="h-7" @click="restoreArchived">恢复对话</Button>
            </template>
          </div>
          <div v-if="!canUseChat" class="mx-auto mb-2 w-full max-w-3xl rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
            当前角色没有发起对话的权限，只能查看历史对话。
          </div>
          <div v-if="editingIndex !== null"
            class="mx-auto mb-2 flex w-full max-w-3xl items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2 text-xs text-primary">
            <span>正在编辑第 {{ editingIndex + 1 }} 条消息，发送后将重新生成后续回答</span>
            <button type="button" class="rounded p-0.5 hover:bg-primary/10" @click="cancelEdit">取消</button>
          </div>
          <AgentApproval v-if="approval" :key="approval.id" :request="approval" @decide="approve" />
          <AgentGuidance v-if="busy && !agentTurn && attached" :items="attached.queued" finalizing class="mb-2"
            @remove="attached.queued.splice($event, 1)" />
          <template v-if="agentTurn">
            <AgentGuidance :items="agentTurn.pending" :finalizing="agentTurn.finalizing" class="mb-2"
              @remove="agentTurn?.pending.splice($event, 1)" />
            <AgentGuidance :items="agentTurn.accepted" applied class="mb-2" />
          </template>
          <form ref="formRef" class="group relative w-full" @submit.prevent="onSubmit()">
            <Button
              v-if="hasTrayContent && !commandTrigger && !agentTurn"
              type="button"
              variant="ghost"
              class="absolute right-2.5 top-2 z-20 flex size-7 items-center justify-center rounded-full opacity-0 transition-all group-hover:opacity-100 focus-visible:opacity-100"
              :aria-label="trayOpen ? '收起状态栏' : '展开状态栏'"
              @click="toggleTray">
              <ChevronDownIcon v-if="trayOpen" class="size-4" />
              <ChevronUpIcon v-else class="size-4" />
            </Button>
            <Transition name="composer-tray">
              <div
                v-if="trayVisible"
                ref="trayRef"
                data-composer-tray
                class="absolute inset-x-0 bottom-full z-0 -mb-3.5 composer-tray-surface rounded-t-2xl px-3 pb-7 pt-3">
                <div class="flex max-h-[32vh] flex-col gap-2 overflow-y-auto">
                  <div v-if="draftWorkspace || temporary || showSearchBadge" class="flex flex-wrap items-center gap-2">
                    <Badge v-if="draftWorkspace" variant="secondary" class="max-w-full gap-1" data-draft-workspace>
                      <FolderIcon class="size-3 shrink-0" /><span class="truncate" data-i18n-skip>{{ draftWorkspace }}</span>
                    </Badge>
                    <Badge v-if="temporary" variant="outline" class="gap-1"><SparklesIcon class="size-3" />{{ supportsAgent ? '默认工作空间 · ' : '' }}临时对话 · 关闭后不保存</Badge>
                    <Badge v-if="showSearchBadge" variant="secondary" class="gap-1">
                      <GlobeIcon class="size-3" />联网搜索已开启
                    </Badge>
                  </div>
                  <div v-if="selectedChannels.length" class="flex flex-wrap gap-1.5">
                    <Badge v-for="channel in selectedChannels" :key="channel.id" variant="secondary" class="gap-1">
                      <HashIcon class="size-3" />{{ channel.ownerLabel }} / {{ channel.name }}
                      <button type="button" class="ml-1 text-muted-foreground hover:text-foreground" @click="toggleChannel(channel)">
                        <XIcon class="size-3" />
                      </button>
                    </Badge>
                  </div>
                </div>
              </div>
            </Transition>
            <ChatCommands v-if="commandTrigger" :key="commandTrigger" ref="commands"
              :trigger="commandTrigger" :query="commandQuery" :loading="commandTrigger === '@' ? loadingChannels : loadingSkills"
              :skills="skills" :selected="draft.skills.map(skill => skill.id)" :channels="availableChannels" :channel-ids="channelIds"
              @pick="applyCommand" @channel="selectMention" @close="commandTrigger = null" />
            <InputGroup class="relative z-10 rounded-3xl bg-background dark:bg-background">
              <InputGroupAddon v-if="chatAttachments.length || uploadingAttachment" align="block-start" class="px-3 pt-2 pb-0">
                <AttachmentGroup class="w-full">
                  <Attachment v-for="(file, index) in chatAttachments" :key="index" size="sm" class="max-w-64">
                    <AttachmentTrigger v-if="file.type === 'IMAGE' && imagePreview(index)" type="button" :aria-label="'预览 ' + file.name"
                      @click="openImagePreview(index)" />
                    <AttachmentMedia :variant="file.type === 'IMAGE' && imagePreview(index) ? 'image' : 'icon'">
                      <img v-if="file.type === 'IMAGE' && imagePreview(index)" :src="resourceUrl(imagePreview(index))" :alt="file.name" />
                      <FileTextIcon v-else />
                    </AttachmentMedia>
                    <AttachmentContent>
                      <AttachmentTitle data-i18n-skip>{{ file.name }}</AttachmentTitle>
                      <AttachmentDescription>{{ file.type === 'IMAGE' ? '图片' : '已解析文本' }}</AttachmentDescription>
                    </AttachmentContent>
                    <AttachmentActions>
                      <AttachmentAction type="button" :aria-label="'移除 ' + file.name" @click="removeAttachment(index)"><XIcon /></AttachmentAction>
                    </AttachmentActions>
                  </Attachment>
                  <Attachment v-if="uploadingAttachment" size="sm" state="processing">
                    <AttachmentMedia><Spinner /></AttachmentMedia><AttachmentTitle>解析中…</AttachmentTitle>
                  </Attachment>
                </AttachmentGroup>
              </InputGroupAddon>
              <SkillComposer ref="composer" v-model="draft" :disabled="archived || !canUseChat" :placeholder="canUseChat ? (agentTurn ? '继续输入补充要求，按 Enter 发送…' : agentEnabled ? '描述任务，/ 选择技能或工作空间…' : '输入问题，/ 选择技能…') : '当前角色没有发起对话的权限'"
                @cursor="onComposerInput" @keydown="onKeydown" @blur="onComposerBlur" @paste="onComposerPaste" />
              <InputGroupAddon align="block-end" class="flex-wrap gap-1 pt-1">
                <InputGroupButton type="button" size="icon-sm" variant="outline" class="rounded-full"
                  aria-label="上传附件" :disabled="busy || !supportsAttachments || uploadingAttachment"
                  :title="supportsAttachments ? '上传图片或文档' : '当前模型不支持文件上传'"
                  @click="attachmentInput?.click()">
                  <LoaderCircleIcon v-if="uploadingAttachment" class="animate-spin" />
                  <PaperclipIcon v-else />
                </InputGroupButton>
                <input ref="attachmentInput" type="file" multiple class="hidden"
                  accept="image/jpeg,image/gif,image/png,image/webp,.pdf,.docx,.xlsx,.pptx,.txt,.md,.markdown,.csv,.json,.html,.htm"
                  @change="onAttachmentInput">
                <Select v-if="supportsAgent && workspaces.conversationSpace === 'default' && !loadingConversation" v-model="mode" :disabled="busy">
                  <SelectTrigger aria-label="对话模式" size="sm" class="gap-1.5 rounded-full border-0 bg-transparent px-2.5 py-0 text-sm font-medium shadow-none hover:bg-accent dark:bg-transparent dark:hover:bg-accent [&_svg]:text-current!">
                    <DatabaseIcon v-if="mode === 'retrieve'" class="size-4" />
                    <SparklesIcon v-else class="size-4" />
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent side="top" align="start" position="popper">
                    <SelectItem value="retrieve">检索</SelectItem>
                    <SelectItem value="research">研究</SelectItem>
                  </SelectContent>
                </Select>
                <AgentPermissionMenu v-if="agentEnabled" :key="conversationId ?? route.fullPath" v-model="approvalMode" :running="!!agentTurn" :disabled="!agentTurn && (busy || workspaces.unavailable)" />
                <InputGroupButton v-if="capabilities.allowUserWebSearch && !automaticSearch" type="button" size="sm" variant="ghost"
                  class="rounded-full" :aria-pressed="webSearch" @click="webSearch = !webSearch">
                  <GlobeIcon class="size-4" />联网搜索
                </InputGroupButton>
                <Popover v-if="capabilities.retrievalAvailable !== false" v-model:open="channelPickerOpen">
                  <PopoverTrigger as-child>
                    <InputGroupButton size="sm" variant="ghost" class="rounded-full" aria-label="选择知识库频道">
                      <DatabaseIcon class="size-4" />
                      知识库
                      <Badge v-if="channelIds.length" variant="secondary" class="ml-1 h-4 px-1 text-[10px]">{{ channelIds.length }}</Badge>
                      <ChevronDownIcon />
                    </InputGroupButton>
                  </PopoverTrigger>
                  <PopoverContent align="start" class="w-80 p-0">
                    <div class="border-b px-3 py-2 text-xs font-medium text-muted-foreground">选择检索范围</div>
                    <div class="max-h-64 overflow-y-auto p-1">
                      <p v-if="availableChannels.length === 0" class="px-3 py-6 text-center text-xs text-muted-foreground">
                        暂无可用频道
                      </p>
                      <button v-for="channel in availableChannels" :key="channel.id" type="button"
                        class="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm"
                        :class="channel.embeddingReady ? 'hover:bg-muted' : 'cursor-not-allowed opacity-40'"
                        :disabled="!channel.embeddingReady"
                        @click="toggleChannel(channel)">
                        <span class="flex size-4 items-center justify-center rounded border"
                          :class="channelIds.includes(channel.id) ? 'border-primary bg-primary text-primary-foreground' : ''">
                          <CheckIcon v-if="channelIds.includes(channel.id)" class="size-3" />
                        </span>
                        <HashIcon class="size-3.5 text-muted-foreground" />
                        <span class="truncate">{{ channel.name }}</span>
                        <span v-if="!channel.embeddingReady" class="ml-auto shrink-0 text-[10px] text-destructive">未就绪</span>
                        <span v-else class="ml-auto shrink-0 text-[11px] text-muted-foreground">{{ channel.ownerLabel }}</span>
                      </button>
                    </div>
                    <div class="border-t px-3 py-1.5 text-[11px] text-muted-foreground">
                      不选择频道时，本次对话不检索知识库。
                    </div>
                  </PopoverContent>
                </Popover>
                <div class="flex-1"></div>
                <ModelEffortPicker v-if="currentModel" v-model="model" v-model:effort="effort"
                  :current="currentModel" :models="availableModels" :disabled="busy" />
                <InputGroupButton :type="showStop ? 'button' : 'submit'" variant="default" size="icon-sm"
                  class="ml-auto rounded-full" :disabled="!busy && !canSend"
                  :aria-label="showStop ? '停止生成' : agentTurn ? '发送引导' : '发送'"
                  @click="showStop && stopTurn()">
                  <SquareIcon v-if="showStop" class="size-3.5 fill-current" />
                  <ArrowUpIcon v-else />
                </InputGroupButton>
              </InputGroupAddon>
            </InputGroup>
          </form>
          <ChatMetrics :rounds="outlineRounds.length"
            :progress="busy ? messages.at(-1)?.progress : undefined"
            :steps="stepCount" :metrics="messages.at(-1)?.metrics" />
        </div>
      </div>
      <ConversationOutline
        v-if="outlineRounds.length > 0"
        :rounds="outlineRounds"
        :active-id="activeRoundId"
        :busy-id="busy ? activeRoundId : undefined"
        class="fixed top-1/2 right-3 z-30 -translate-y-1/2 sm:right-4"
        @jump="jumpToRound"
      />
    </div>
  </MessageScrollerProvider>

    <CitationPreviewDialog v-model:open="citationPreviewOpen" :source="citationPreviewSource" />
  </template>
<script setup lang="ts">
import { resourceUrl } from '@/lib/api-base'
import {
  ActivityIcon,
  SquareIcon,
  ArrowUpIcon,
  SparklesIcon,
  CheckIcon,
  ChevronDownIcon,
  ChevronUpIcon,
  DatabaseIcon,
  GlobeIcon,
  FolderIcon,
  HashIcon,
  LoaderCircleIcon,
  MessageCircleDashedIcon,
  PaperclipIcon,
  FileTextIcon,
  CopyIcon,
  PencilIcon,
  GitBranchIcon,
  RotateCcwIcon,
  StarIcon,
  ThumbsDownIcon,
  ThumbsUpIcon,
  XIcon,
} from '@lucide/vue'
import { computed, nextTick, onMounted, onUnmounted, reactive, ref, shallowRef, watch } from 'vue'
import { toast } from 'vue-sonner'
import { useRoute, useRouter } from 'vue-router'
import { useChatStore } from '@/stores/chat'
import { useDebugStore } from '@/stores/debug'
import { useUserStore } from '@/stores/user'
import ConversationOutline from '@/components/ConversationOutline.vue'
import { Bubble, BubbleContent } from '@/components/ui/bubble'
import ModelEffortPicker from '@/components/ModelEffortPicker.vue'
import { defaultEffort } from '@/lib/model-effort'
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
} from '@/components/ui/empty'
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
} from '@/components/ui/input-group'
import { Message, MessageContent, MessageFooter } from '@/components/ui/message'
import { showImage } from '@/lib/image-preview'
import {
  MessageScroller,
  MessageScrollerButton,
  MessageScrollerContent,
  MessageScrollerItem,
  MessageScrollerProvider,
  MessageScrollerViewport,
} from '@/components/ui/message-scroller'
import AgentOutputFile from '@/components/AgentOutputFile.vue'
import AgentApproval from '@/components/AgentApproval.vue'
import AgentPermissionMenu from '@/components/AgentPermissionMenu.vue'
import type { ApprovalMode } from '../../electron/policy'
import { getMessageText, useChatTasks, type ChatTask, type ChatMessage, type ChatPart } from '@/stores/chat-tasks'
import { Attachment, AttachmentActions, AttachmentAction, AttachmentMedia, AttachmentContent, AttachmentDescription,
  AttachmentTrigger, AttachmentTitle, AttachmentGroup } from '@/components/ui/attachment'
import { Spinner } from '@/components/ui/spinner'
import ChatMetrics from '@/components/ChatMetrics.vue'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import ChatCommands, { type PickableChannel } from '@/components/ChatCommands.vue'
import AgentTrace from '@/components/AgentTrace.vue'
import AgentGuidance from '@/components/AgentGuidance.vue'
import { restoreSteps, restoreTimeline } from '@/lib/agent-history'
import type { AgentStep } from '@/components/agent-steps'
import { useWorkspaces } from '@/stores/workspaces'
import FlickeringGrid from '@/components/ui/flickering-grid/FlickeringGrid.vue'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { supportsAgent, savedOutputs, localSkills } from '@/api/desktop-agent'
import SkillComposer from '@/components/SkillComposer.vue'
import { commandAt, plainDraft, splitDraft, trimDraft, type ComposerDraft } from '@/lib/inline-skills'
import { skillApi } from '@/api/skills'
import type { Skill } from '@/types/api'
import { chatApi, channelApi, discoverApi, favoriteApi, profileApi } from '@/api'
import type { ChatAttachmentPayload, ChatAttachmentResult, CitationSource } from '@/api/chat'
import CitationMarkdown from '@/components/CitationMarkdown.vue'
import CitationPreviewDialog from '@/components/CitationPreviewDialog.vue'
import MessageCitations from '@/components/MessageCitations.vue'
import type { ChannelCard, ChatCapabilities, ChatConversationDetail, PublicChatModel } from '@/types/api'

const tasks = useChatTasks()
const attached = shallowRef<ChatTask>()

const route = useRoute()
const router = useRouter()
const chatStore = useChatStore()
const debugStore = useDebugStore()
const userStore = useUserStore()
const canDebug = computed(() => userStore.hasPermission('trace:read'))
const canUseChat = computed(() => userStore.hasPermission('chat:use'))

function setActiveConversation(id: string | null, title: string) {
  chatStore.$patch({
    activeConversationId: id,
    activeTitle: title.trim() || '新对话',
  })
}
const messages = ref<ChatMessage[]>([])
const chatRoot = ref<HTMLElement | null>(null)
const activeRoundId = ref<string | undefined>()
const conversationId = ref<string | null>(null)
const conversationArchived = ref(false)
const workspaceArchived = computed(() => workspaces.archivedIds.has(workspaces.conversationSpace))
const archived = computed(() => conversationArchived.value || workspaceArchived.value)
const editingIndex = ref<number | null>(null)
const truncatedNotice = ref('')
const citationPreviewOpen = ref(false)
const citationPreviewSource = ref<CitationSource | null>(null)
let temporaryKey: string | undefined
const temporary = computed(() => route.name === 'ChatTemporary')
const capabilities = ref<ChatCapabilities>({ webSearchEnabled: false, allowUserWebSearch: false, webSearchAvailable: false })
const defaultMode = supportsAgent ? 'research' : 'retrieve'
const mode = ref<'research' | 'retrieve'>(defaultMode)
const skills = ref<Skill[]>([])
const composer = ref<InstanceType<typeof SkillComposer>>()
const loadingSkills = ref(false)
const workspaces = useWorkspaces()
const space = computed(() => workspaces.space)
const agentEnabled = computed(() => supportsAgent && (workspaces.conversationSpace !== 'default' || mode.value === 'research'))
const commandTrigger = ref<'/' | '@' | null>(null)
const commandQuery = ref('')
const commands = ref<InstanceType<typeof ChatCommands>>()
let commandStart = 0
let commandEnd = 0
const agentTurn = computed(() => attached.value?.agent)
const draftMode = ref<ApprovalMode>()
const approvalMode = computed({
  get: () => attached.value?.mode ?? draftMode.value,
  set: (value: ApprovalMode | undefined) => {
    if (attached.value && value) attached.value.mode = value
    else draftMode.value = value
  },
})
const approval = computed(() => attached.value?.approval)
function approve(allowed: boolean) {
  if (attached.value) tasks.decide(attached.value, allowed)
}
function consumeCommand(keepOpen = false, skill?: Skill) {
  if (!keepOpen) commandTrigger.value = null
  composer.value?.replace(commandStart, commandEnd, skill)
  commandEnd = commandStart
  commandQuery.value = ''
}

function applyCommand(key: string, skill?: Skill) {
  consumeCommand(false, skill)
  if (key === 'clear') composer.value?.clearSkills()
  else if (key === 'skills') return router.push('/skills')
  else if (supportsAgent && key === 'workspace') workspaces.settingsOpen = true
}
let skillRequest = 0
async function loadSkills(initialId?: string) {
  const request = ++skillRequest
  if (!canUseChat.value) return
  loadingSkills.value = true
  try {
    const [remote, local] = await Promise.all([
      skillApi.list().catch(e => { toast.error(e.message || '无法获取技能'); return [] }),
      localSkills().catch(() => { toast.error('无法读取本机技能目录'); return [] }),
    ])
    const available = [...local, ...remote]
    if (request !== skillRequest) return
    skills.value = available.filter(skill => skill.enabled)
    if (initialId) {
      const skill = skills.value.find(item => item.id === initialId)
      if (skill) composer.value?.insert(skill)
      else toast.error('该技能已失效或尚未订阅')
    }
  } catch (e) {
    toast.error(e instanceof Error ? e.message : '加载技能失败')
  } finally { if (request === skillRequest) loadingSkills.value = false }
}

function stopTurn() {
  if (attached.value) tasks.stop(attached.value)
}

function resetTools() {
  attached.value = undefined
  truncatedNotice.value = ''
  draftMode.value = undefined
  skillRequest++
  loadingSkills.value = false
  commandTrigger.value = null
  workspaces.settingsOpen = false
  mode.value = defaultMode
}
const automaticSearch = computed(() => !!userStore.profile?.autoWebSearch)
const webSearch = ref(false)
const localDraft = ref<ComposerDraft>(plainDraft())
const draft = computed({
  get: () => attached.value?.draft ?? localDraft.value,
  set: (value: ComposerDraft) => {
    if (attached.value) attached.value.draft = value
    else localDraft.value = value
  },
})
const formRef = ref<HTMLFormElement | null>(null)
const trayRef = ref<HTMLElement | null>(null)
const trayOpen = ref(false)
const trayHeight = ref(0)
let trayResizeObserver: ResizeObserver | null = null
const busy = computed(() => !!attached.value)
const stepCount = computed(() => messages.value.reduce((total, message) => {
  const usage = message.metrics?.usage
  const steps = usage?.toolSteps == null
    ? message.parts.filter(part => part.type === 'tool').length
    : usage.toolSteps + (usage.planning?.toolSteps ?? 0)
  return total + steps
}, 0))
const text = computed(() => draft.value.text)
const showStop = computed(() => busy.value && !text.value.trim())
const loadingConversation = ref(false)
const canSend = computed(() => canUseChat.value && !loadingConversation.value
  && (!supportsAgent || (!!space.value && !workspaces.loading && !workspaces.moving))
  && (text.value.trim().length > 0 || chatAttachments.value.length > 0)
  && !busy.value && !loadingSkills.value && !uploadingAttachment.value && !archived.value && !!currentModel.value)

const chatAttachments = ref<ChatAttachmentPayload[]>([])
const attachmentPreviews = ref<ChatAttachmentResult[]>([])
const uploadingAttachment = ref(false)
const attachmentInput = ref<HTMLInputElement | null>(null)
const dragActive = ref(false)
const supportsAttachments = computed(() => !!currentModel.value?.supportsVision)
const imagePreview = (index: number) => {
  const preview = attachmentPreviews.value[index]
  return preview?.kind === 'IMAGE' ? (preview.url || preview.dataUrl) : undefined
}
function openImagePreview(index: number) {
  const url = imagePreview(index)
  if (url) showImage(resourceUrl(url), attachmentPreviews.value[index]?.name)
}

async function addFiles(files: FileList | File[]) {
  if (busy.value) return
  if (!supportsAttachments.value) {
    toast.error('当前模型不支持文件上传，请选择支持图片输入的模型')
    return
  }
  const list = Array.from(files)
  if (!list.length)
    return
  if (chatAttachments.value.length + list.length > 6) {
    toast.error('最多添加 6 个附件')
    return
  }
  const origin = conversationLoadSeq
  uploadingAttachment.value = true
  try {
    for (const file of list) {
      const allowedImage = ['image/jpeg', 'image/gif', 'image/png', 'image/webp'].includes(file.type)
      const allowedDoc = /\.(pdf|docx|xlsx|pptx|txt|md|markdown|csv|json|html?)$/i.test(file.name)
      if (!allowedImage && !allowedDoc) {
        toast.error(`不支持的文件类型：${file.name}`)
        continue
      }
      const result = await chatApi.uploadAttachment(file, conversationId.value, temporary.value)
      if (origin !== conversationLoadSeq) return
      const payload: ChatAttachmentPayload = result.kind === 'IMAGE'
        ? { type: 'IMAGE', name: result.name, mimeType: result.mimeType, dataUrl: result.dataUrl, url: result.url, key: result.key }
        : { type: 'TEXT', name: result.name, mimeType: result.mimeType, text: result.text }
      chatAttachments.value.push(payload)
      attachmentPreviews.value.push(result)
    }
  }
  catch (err: any) {
    toast.error(err?.message || '附件上传失败')
  }
  finally {
    uploadingAttachment.value = false
    if (attachmentInput.value)
      attachmentInput.value.value = ''
  }
}

function removeAttachment(index: number) {
  chatAttachments.value.splice(index, 1)
  attachmentPreviews.value.splice(index, 1)
}

function onComposerPaste(event: ClipboardEvent) {
  if (!supportsAttachments.value || archived.value)
    return
  const files = Array.from(event.clipboardData?.files || []).filter(file => file.type.startsWith('image/'))
  if (!files.length)
    return
  event.preventDefault()
  void addFiles(files)
}

function onAttachmentInput(event: Event) {
  const input = event.target as HTMLInputElement
  if (input.files)
    void addFiles(input.files)
}

function onDragEnter(event: DragEvent) {
  if (!supportsAttachments.value)
    return
  event.preventDefault()
  if (event.dataTransfer)
    event.dataTransfer.dropEffect = 'copy'
  dragActive.value = true
}

function onDragOver(event: DragEvent) {
  if (!supportsAttachments.value)
    return
  event.preventDefault()
  if (event.dataTransfer)
    event.dataTransfer.dropEffect = 'copy'
}

function onDragLeave(event: DragEvent) {
  if (event.currentTarget === event.target)
    dragActive.value = false
}

function onDrop(event: DragEvent) {
  event.preventDefault()
  dragActive.value = false
  if (event.dataTransfer?.files)
    void addFiles(event.dataTransfer.files)
}


async function restoreArchived() {
  if (!conversationId.value)
    return
  try {
    await chatApi.archiveConversation(conversationId.value, false)
    conversationArchived.value = false
    toast.success('对话已恢复')
    await chatStore.loadConversations()
  } catch (err: any) {
    toast.error(err?.message || '恢复对话失败')
  }
}

async function onSubmit(options: { regenerate?: boolean } = {}) {
  if (attached.value) {
    const message = text.value.trim()
    if (!message) return
    if (attached.value.queued.join('').length + message.length > 6000)
      return toast.error('待发送的补充要求最多 6000 字')
    attached.value.queued.push(message)
    draft.value = plainDraft()
    return
  }
  commandTrigger.value = null
  if (!canUseChat.value) {
    toast.error('当前角色没有发起对话的权限')
    return
  }
  if (!canSend.value || !currentModel.value) return
  const submission = trimDraft(draft.value)
  const skillRefs = submission.skills.map(ref => ({
    ...ref, localInstructions: ref.id.startsWith('local-') ? skills.value.find(item => item.id === ref.id)?.instructions : undefined,
  }))
  if (skillRefs.some(ref => ref.id.startsWith('local-') && !ref.localInstructions))
    return toast.error('本机技能不可用，请删除对应标签或重新选择')
  const pendingAttachments = [...chatAttachments.value]
  const pendingPreviews = [...attachmentPreviews.value]
  const userMessage = reactive<ChatMessage>({
    id: `user-${Date.now()}`,
    role: 'user',
    parts: [{ type: 'text', text: submission.text }],
    metrics: { skillRefs: submission.skills },
    attachments: pendingAttachments.map((item, index) => ({
      name: item.name,
      kind: item.type,
      url: pendingPreviews[index]?.url || pendingPreviews[index]?.dataUrl,
    })),
  })
  const assistant = reactive<ChatMessage>({
    id: `assistant-${Date.now()}`,
    role: 'assistant',
    parts: [],
  })
  const editIndex = editingIndex.value
  editingIndex.value = null
  const baseMessages = editIndex === null ? messages.value : messages.value.slice(0, editIndex)
  const history = [...baseMessages, userMessage]
    .map(message => ({ role: message.role, content: getMessageText(message) }))
    .filter((message, index, all) => message.content.trim().length > 0 || index === all.length - 1)
  if (!temporary.value && !conversationId.value)
    setActiveConversation(null, (text.value.trim() || '图片消息').slice(0, 60))
  if (editIndex !== null)
    messages.value = baseMessages
  messages.value.push(userMessage, assistant)
  chatAttachments.value = []
  attachmentPreviews.value = []
  draft.value = plainDraft()
  truncatedNotice.value = ''
  attached.value = tasks.start(messages.value, {
    skillRefs: skillRefs.length ? skillRefs : undefined,
    workspaceId: supportsAgent ? (temporary.value ? 'default' : workspaces.conversationSpace) : undefined,
    modelId: currentModel.value.id,
    messages: history,
    channelIds: capabilities.value.retrievalAvailable !== false && channelIds.value.length ? channelIds.value : undefined,
    effort: currentModel.value.thinking ? effort.value : undefined,
    thinking: currentModel.value.thinking || undefined,
    conversationId: temporary.value ? undefined : (conversationId.value || undefined),
    temporary: temporary.value || undefined,
    webSearch: capabilities.value.webSearchAvailable ? webSearchEnabled.value : undefined,
    attachments: pendingAttachments.length ? pendingAttachments : undefined,
    regenerate: options.regenerate || undefined,
    editMessageIndex: editIndex ?? undefined,
    debugTopK: debugStore.enabled ? debugStore.overrides.topK : undefined,
    debugRerankEnabled: debugStore.enabled ? debugStore.overrides.rerankEnabled : undefined,
    debugToolsEnabled: debugStore.enabled ? debugStore.overrides.toolsEnabled : undefined,
  }, agentEnabled.value, draftMode.value, temporary.value && supportsAgent ? (temporaryKey ??= crypto.randomUUID()) : undefined)
}

// Never redirect the user back to a task they have already left.
watch(() => attached.value?.id, id => {
  if (!id || conversationId.value || route.name !== 'Chat' || !attached.value) return
  conversationId.value = id
  setActiveConversation(id, attached.value.title)
  void router.replace({ name: 'ChatConversation', params: { conversationId: id } })
}, { flush: 'sync' })
watch(() => attached.value?.done, done => {
  const task = attached.value
  if (!done || !task) return
  localDraft.value = task.draft
  if (task.agent) draftMode.value = task.mode
  truncatedNotice.value = task.truncated
  attached.value = undefined
}, { flush: 'sync' })

function onKeydown(event: KeyboardEvent) {
  if (event.isComposing || event.keyCode === 229) return
  if (commandTrigger.value && commands.value?.keydown(event)) return
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault()
    formRef.value?.requestSubmit()
  }
}

function scrollToCitation(message: ChatMessage, index: number) {
  message.revealIndex = undefined
  void nextTick(() => {
    message.revealIndex = index
  })
}

function openCitationPreview(source: CitationSource) {
  citationPreviewSource.value = source
  citationPreviewOpen.value = true
}

const outlineRounds = computed(() => {
  const rounds: { id: string, index: number, user: string, assistant: string }[] = []
  messages.value.forEach((message, index) => {
    if (message.role !== 'user')
      return
    const answer = messages.value[index + 1]?.role === 'assistant' ? messages.value[index + 1] : undefined
    rounds.push({
      id: message.id,
      index: rounds.length,
      user: getMessageText(message).trim() || (message.attachments?.length ? '[图片/文件消息]' : '[空消息]'),
      assistant: answer ? getMessageText(answer).replace(/\s+/g, ' ').trim().slice(0, 220) : '',
    })
  })
  return rounds
})

let spyViewport: HTMLElement | null = null
let conversationLoadSeq = 0

function updateActiveRound() {
  const viewport = spyViewport
  if (!viewport || outlineRounds.value.length === 0) {
    activeRoundId.value = undefined
    return
  }
  const threshold = viewport.getBoundingClientRect().top + Math.min(96, viewport.clientHeight * 0.18)
  let current = outlineRounds.value[0]!.id
  for (const round of outlineRounds.value) {
    const element = viewport.querySelector<HTMLElement>(`[data-message-id="${round.id}"]`)
    if (element && element.getBoundingClientRect().top <= threshold)
      current = round.id
  }
  if (viewport.scrollTop + viewport.clientHeight >= viewport.scrollHeight - 4)
    current = outlineRounds.value.at(-1)!.id
  activeRoundId.value = current
}

function unbindScrollSpy() {
  if (spyViewport)
    spyViewport.removeEventListener('scroll', updateActiveRound)
  spyViewport = null
}

async function bindScrollSpy() {
  unbindScrollSpy()
  await nextTick()
  const viewport = chatRoot.value?.querySelector<HTMLElement>('[data-slot="message-scroller-viewport"]')
  if (!viewport) {
    activeRoundId.value = undefined
    return
  }
  spyViewport = viewport
  viewport.addEventListener('scroll', updateActiveRound, { passive: true })
  updateActiveRound()
}

function jumpToRound(id: string) {
  activeRoundId.value = id
  const element = chatRoot.value?.querySelector<HTMLElement>(`[data-message-id="${id}"]`)
  element?.scrollIntoView({ behavior: 'smooth', block: 'start' })
  window.setTimeout(updateActiveRound, 500)
}

watch(() => [messages.value.length, conversationId.value], () => {
  void bindScrollSpy()
})

function runningTool(part: ChatPart) {
  return part.type === 'tool' && part.state === 'input-available'
}

function getSteps(message: ChatMessage) {
  return message.parts.filter((part): part is AgentStep => part.type !== 'text')
}

const availableModels = ref<PublicChatModel[]>([])
const MODEL_STORAGE_KEY = 'cognia:chat-model'
const model = ref(localStorage.getItem(MODEL_STORAGE_KEY) || '')
const selectedEfforts = reactive(new Map<string, string>())
const effort = computed({
  get: () => selectedEfforts.get(model.value) ?? defaultEffort(currentModel.value),
  set: (value: string) => { selectedEfforts.set(model.value, value) },
})
const currentModel = computed(() => availableModels.value.find(item => String(item.id) === model.value))
watch(model, (value) => {
  if (value)
    localStorage.setItem(MODEL_STORAGE_KEY, value)
})
watch(() => currentModel.value?.id, () => {
  if (!supportsAttachments.value && chatAttachments.value.length) {
    chatAttachments.value = []
    attachmentPreviews.value = []
  }
})

const loadingChannels = ref(true)
const channelPickerOpen = ref(false)
const availableChannels = ref<PickableChannel[]>([])
const channelIds = ref<string[]>([])
const selectedChannels = computed(() =>
  availableChannels.value.filter(channel => channelIds.value.includes(channel.id)))
const webSearchEnabled = computed(() => automaticSearch.value || webSearch.value
  || (capabilities.value.webSearchAvailable && !capabilities.value.allowUserWebSearch))
const showSearchBadge = computed(() => !automaticSearch.value && webSearchEnabled.value && capabilities.value.webSearchAvailable)
const draftWorkspace = computed(() => supportsAgent && !temporary.value && !conversationId.value && !messages.value.length
  ? space.value?.entries.find(entry => entry.id === workspaces.conversationSpace)?.name
  : undefined)
const hasTrayContent = computed(() => !!draftWorkspace.value || temporary.value
  || showSearchBadge.value
  || selectedChannels.value.length > 0)
const trayVisible = computed(() => trayOpen.value && hasTrayContent.value && !commandTrigger.value && !approval.value && !agentTurn.value)
function toggleTray() {
  if (!hasTrayContent.value) return
  trayOpen.value = !trayOpen.value
}
watch(
  [() => selectedChannels.value.length, showSearchBadge, temporary, draftWorkspace],
  () => {
    if (!hasTrayContent.value) {
      trayOpen.value = false
      return
    }
    trayOpen.value = true
  },
  { immediate: true },
)
watch(trayRef, (el) => {
  trayResizeObserver?.disconnect()
  trayResizeObserver = null
  if (!el) {
    trayHeight.value = 0
    return
  }
  const syncHeight = () => { trayHeight.value = Math.ceil(el.offsetHeight) }
  syncHeight()
  trayResizeObserver = new ResizeObserver(syncHeight)
  trayResizeObserver.observe(el)
})

function onComposerInput(before: string | null) {
  const caret = before?.length ?? 0
  const token = before && commandAt(before)
  if (!token || busy.value) {
    commandTrigger.value = null
    return
  }
  const trigger = token.startsWith('/') ? '/' : '@'
  const query = token.slice(1)
  // Agent paths like @1/scratch refer to workspace roots, not channels.
  if (trigger === '@' && (capabilities.value.retrievalAvailable === false || (agentEnabled.value && /^\d+[\\/]/.test(query)))) {
    commandTrigger.value = null
    return
  }
  if (trigger === '/' && commandTrigger.value !== '/') void loadSkills()
  commandStart = caret - token.length
  commandEnd = caret
  commandQuery.value = query
  commandTrigger.value = trigger
}

function onComposerBlur() {
  window.setTimeout(() => {
    if (!composer.value?.focused())
      commandTrigger.value = null
  }, 120)
}

function selectMention(channel: PickableChannel, keepOpen: boolean) {
  toggleChannel(channel)
  consumeCommand(keepOpen)
}

function toggleChannel(channel: PickableChannel) {
  if (!channel.embeddingReady) {
    toast.info('该频道尚未完成向量化，暂不可用于检索')
    return
  }
  if (channelIds.value.includes(channel.id))
    channelIds.value = channelIds.value.filter(id => id !== channel.id)
  else
    channelIds.value = [...channelIds.value, channel.id]
}

async function loadModels() {
  try {
    availableModels.value = await chatApi.models()
    if (!availableModels.value.length)
      return
    if (attached.value) return
    const saved = localStorage.getItem(MODEL_STORAGE_KEY) || model.value
    const exists = availableModels.value.some(item => String(item.id) === saved)
    model.value = exists ? saved : String(availableModels.value[0]!.id)
  } catch (err: any) {
    toast.error(err?.message || '加载模型列表失败')
  }
}

async function loadChannels() {
  try {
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
    availableChannels.value = channels.map(channel => ({
      ...channel,
      embeddingReady: readiness[String(channel.id)] !== false,
    }))
  } catch {
    // Channel selection is optional.
  } finally {
    loadingChannels.value = false
  }
}

function resetConversation() {
  resetTools()
  loadingConversation.value = false
  conversationLoadSeq += 1
  messages.value = []
  activeRoundId.value = undefined
  conversationId.value = null
  conversationArchived.value = false
  temporaryKey = undefined
  setActiveConversation(null, temporary.value ? '临时对话' : '新对话')
  draft.value = plainDraft()
  editingIndex.value = null
  chatAttachments.value = []
  attachmentPreviews.value = []
}

async function loadConversation(id: string) {
  resetTools()
  loadingConversation.value = true
  const seq = ++conversationLoadSeq
  const targetId = String(id)
  const knownTitle = chatStore.conversations.find(item => String(item.id) === targetId)?.title
  // Clear immediately so a slow or failed request can never leave the previous
  // conversation visible under the new route.
  conversationId.value = targetId
  messages.value = []
  activeRoundId.value = undefined
  channelIds.value = []
  conversationArchived.value = false
  draft.value = plainDraft()
  editingIndex.value = null
  chatAttachments.value = []
  attachmentPreviews.value = []
  setActiveConversation(targetId, knownTitle || '对话')
  try {
    const detail: ChatConversationDetail = await chatApi.conversation(id)
    if (seq !== conversationLoadSeq) return
    if (supportsAgent && !await workspaces.follow(detail.workspaceId))
      throw new Error('无法切换到对话所属的工作空间')
    if (seq !== conversationLoadSeq) return
    loadingConversation.value = false
    conversationId.value = String(detail.id)
    conversationArchived.value = Boolean(detail.archived)
    setActiveConversation(conversationId.value, detail.title)
    tasks.markRead(targetId)
    channelIds.value = (detail.channelIds ?? []).map(String)
    messages.value = detail.messages.map((message, index) => ({
      // Scope ids to the conversation so Vue and the message scroller never
      // reuse DOM/component instances from the previously opened chat.
      id: `${detail.id}-${message.role}-${index}`,
      serverId: message.id,
      metrics: message.metrics,
      timeline: message.metrics?.execution
        ? restoreTimeline(message.metrics.execution, detail.messages[index - 1]?.content || '研究任务') : undefined,
      downloads: message.id ? workspaces.downloads.get(String(message.id)) : undefined,
      favorited: message.favorited,
      feedback: message.feedback ?? null,
      role: message.role,
      parts: message.role === 'assistant'
        ? [
            ...restoreSteps(message.metrics?.execution),
            ...(message.reasoning ? [{ type: 'reasoning' as const, text: message.reasoning, state: 'done' as const }] : []),
            ...(message.content ? [{ type: 'text' as const, text: message.content }] : []),
          ]
        : [{ type: 'text' as const, text: message.content }],
      citations: message.citations ?? [],
      attachments: (message.attachments ?? []).map(attachment => ({
        name: attachment.name,
        kind: attachment.type,
        url: attachment.url,
      })),
    }))
    if (supportsAgent) {
      // The displayed trace is bounded and may no longer include the tool that
      // wrote a file. Look up saved turns by the same key used at write time.
      const turns = messages.value.flatMap(message => {
        const started = Number(message.metrics?.execution?.started)
        return message.role === 'assistant' && Number.isSafeInteger(started) && started > 0
          ? [{ message, started }] : []
      })
      const account = workspaces.account
      void savedOutputs(account, conversationId.value, turns.map(t => t.started)).then(files => {
        if (seq !== conversationLoadSeq || account !== workspaces.account) return
        for (const { message, started } of turns) {
          const cards = files[started]
          if (cards?.length) message.downloads = cards
        }
        if (Object.values(files).includes(null)) toast.warning('部分本机文件卡片无法加载')
      }).catch(() => toast.error('无法加载本机文件卡片'))
    }
    if (detail.modelId && availableModels.value.some(item => String(item.id) === String(detail.modelId)))
      model.value = String(detail.modelId)
    editingIndex.value = null
  } catch (err: any) {
    if (seq !== conversationLoadSeq)
      return
    toast.error(err?.message || '加载对话失败')
    void router.replace({ name: 'Chat' })
  }
}

async function submitFeedback(message: ChatMessage, type: 'LIKE' | 'DISLIKE') {
  const target = message.serverId || message.id
  if (!target || String(target).startsWith('assistant-')) {
    toast.error('消息尚未保存，暂时无法反馈')
    return
  }
  const next = message.feedback === type ? null : type
  try {
    if (next) await chatApi.submitFeedback(target, next)
    message.feedback = next
    if (next) toast.success(next === 'LIKE' ? '感谢反馈' : '已记录反馈，管理员会复核')
  } catch (err: any) {
    toast.error(err?.message || '反馈提交失败')
  }
}

async function toggleMessageFavorite(message: ChatMessage) {
  if (!message.serverId) {
    toast.error('消息尚未保存，请稍后再试')
    return
  }
  try {
    if (message.favorited)
      await favoriteApi.unfavoriteMessage(message.serverId)
    else
      await favoriteApi.favoriteMessage(message.serverId)
    message.favorited = !message.favorited
    toast.success(message.favorited ? '已收藏消息' : '已取消收藏')
  } catch (err: any) {
    toast.error(err?.message || '收藏失败')
  }
}

async function copyMessage(message: ChatMessage) {
  try {
    await navigator.clipboard.writeText(getMessageText(message))
    toast.success('已复制')
  } catch {
    toast.error('复制失败')
  }
}

async function restoreDraft(message: ChatMessage) {
  draft.value = { text: getMessageText(message), skills: message.metrics?.skillRefs ?? [] }
  if (draft.value.skills.some(ref => ref.id.startsWith('local-'))) await loadSkills()
  await nextTick()
  composer.value?.focusEnd()
}

function editMessage(message: ChatMessage, index: number) {
  if (busy.value)
    return
  editingIndex.value = index
  void restoreDraft(message)
  toast.info('正在编辑消息，发送后将重新生成后续回答')
}

function cancelEdit() {
  editingIndex.value = null
  draft.value = plainDraft()
  toast.info('已取消编辑')
}

async function forkMessage(index: number) {
  if (!conversationId.value)
    return
  try {
    const detail = await chatApi.forkConversation(conversationId.value, index + 1)
    toast.success('已分叉到新对话')
    await router.push({ name: 'ChatConversation', params: { conversationId: detail.id } })
  } catch (err: any) {
    toast.error(err?.message || '分叉失败')
  }
}

async function regenerateMessage(index: number) {
  if (busy.value) return
  const user = messages.value[index - 1]
  if (!user || user.role !== 'user')
    return
  messages.value.splice(index - 1, 2)
  await restoreDraft(user)
  await nextTick()
  await onSubmit({ regenerate: true })
}

function syncRoute() {
  const raw = route.params.conversationId
  const id = raw ? String(raw) : null
  if (attached.value && (id ? attached.value.id === id : temporary.value && attached.value.temporary)) return
  const live = tasks.find(id, temporary.value) ?? (temporary.value ? tasks.takeTemporaryResult() : undefined)
  if (live) {
    resetConversation()
    conversationId.value = live.id ?? null
    temporaryKey = live.temporaryKey
    messages.value = live.messages
    channelIds.value = live.payload.channelIds ?? []
    webSearch.value = !automaticSearch.value && !!live.payload.webSearch
    mode.value = live.agent ? 'research' : 'retrieve'
    if (live.payload.modelId) model.value = String(live.payload.modelId)
    if (live.payload.effort) effort.value = live.payload.effort
    if (live.done) {
      localDraft.value = live.draft
      draftMode.value = live.mode
    } else attached.value = live
    if (id) tasks.markRead(id)
    setActiveConversation(conversationId.value, live.title)
    if (supportsAgent) void workspaces.follow(live.payload.workspaceId)
    return
  }
  if (!id) {
    resetConversation()
    if (supportsAgent) void workspaces.follow(route.name === 'Chat' && typeof route.query.workspace === 'string' ? route.query.workspace : 'default')
    return
  }
  if (id === conversationId.value)
    return
  void loadConversation(id)
}

watch([() => route.params.conversationId, () => route.name, () => route.query.workspace], () => {
  if (['Chat', 'ChatConversation', 'ChatTemporary'].includes(String(route.name))) syncRoute()
})

function handleReset() {
  if (busy.value && temporary.value) return
  resetConversation()
  trayOpen.value = true
}

let mounted = false
onMounted(async () => {
  mounted = true
  window.addEventListener('chat:reset', handleReset)
  // Initialize a new draft before the first keystroke. A saved conversation
  // needs the model list to restore its selection.
  if (!route.params.conversationId || tasks.find(String(route.params.conversationId))) syncRoute()
  await loadModels()
  if (!mounted) return
  if (route.params.conversationId) syncRoute()
  await loadChannels()
  if (!mounted) return
  try {
    capabilities.value = await chatApi.capabilities()
  } catch { /* capabilities are optional */ }
  if (mounted && typeof route.query.skill === 'string') {
    void loadSkills(route.query.skill)
    const query = { ...route.query }
    delete query.skill
    void router.replace({ query })
  }
  void bindScrollSpy()
})

onUnmounted(() => {
  mounted = false
  resetTools()
  conversationLoadSeq += 1
  window.removeEventListener('chat:reset', handleReset)
  unbindScrollSpy()
  trayResizeObserver?.disconnect()
})

</script>

<style scoped>
.composer-tray-surface {
  background-color: color-mix(in oklab, var(--background) 36%, transparent);
  -webkit-backdrop-filter: blur(44px) saturate(185%) brightness(1.04);
  backdrop-filter: blur(44px) saturate(185%) brightness(1.04);
}
.composer-tray-enter-active,
.composer-tray-leave-active {
  transition: transform 260ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}
.composer-tray-enter-from,
.composer-tray-leave-to {
  transform: translateY(100%);
}
</style>
