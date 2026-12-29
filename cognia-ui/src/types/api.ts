export interface ApiResponse<T> {
  code: number
  message: string
  data: T
  timestamp: number
}

export interface PageResult<T> {
  records: T[]
  total: number
  page: number
  size: number
  pages: number
}

export interface RoleSummary {
  id: string
  code: string
  name: string
}

export interface UserProfile {
  id: string
  username: string
  nickname?: string
  email: string
  phone?: string
  avatar?: string
  status: number
  roles: RoleSummary[]
  permissions?: string[]
  lastLoginTime?: string
  lastLoginIp?: string
  createTime?: string
  remark?: string
  autoWebSearch?: boolean
  twoFactorEnabled?: boolean
  hasPassword?: boolean
}

export interface LoginPayload {
  account: string
  password: string
  turnstileToken?: string
  rememberMe?: boolean
  twoFactorCode?: string
}

export interface LoginOptions {
  hasPassword: boolean
  twoFactorEnabled: boolean
  emailCodeLoginEnabled: boolean
}

export interface LoginEmailCodePayload {
  account: string
  code: string
  rememberMe?: boolean
  turnstileToken?: string
}

export interface PasswordResetPayload {
  account: string
  code: string
  newPassword: string
}

export interface LoginTwoFactorPayload {
  account: string
  code: string
  rememberMe?: boolean
  turnstileToken?: string
}

export interface LoginResult {
  accessToken: string
  refreshToken: string
  tokenType: string
  expiresIn: number
  refreshExpiresIn: number
  user: UserProfile
}

export interface AvailabilityResult {
  available: boolean
  message?: string
}

export interface RegisterPayload {
  username: string
  nickname?: string
  email: string
  password: string
  code?: string
}

export interface SendCodeResult {
  message: string
  expiresInSeconds: number
  resendAfterSeconds: number
  devCode?: string
}

export interface CreateUserPayload {
  username: string
  nickname?: string
  email: string
  password: string
  phone?: string
  status?: number
  roleIds?: string[]
}

export interface UpdateUserPayload {
  nickname?: string
  email?: string
  phone?: string
  avatar?: string
  status?: number
  remark?: string
}

export interface UserQuery {
  page?: number
  size?: number
  keyword?: string
  status?: number
  roleId?: string
}

export interface RoleItem {
  id: string
  code: string
  name: string
  description?: string
  sort: number
  status: number
  builtin: boolean
  permissionIds: string[]
  userCount: number
  createTime?: string
}

export interface RolePayload {
  code: string
  name: string
  description?: string
  sort?: number
  status?: number
  permissionIds?: string[]
}

export interface PermissionItem {
  id: string
  code: string
  name: string
  type: string
  resource?: string
  method?: string
  parentId?: string
  sort: number
}

// ---------------------------------------------------------------------------
// Site settings
// ---------------------------------------------------------------------------

export type LanguageCode = 'zhCn' | 'enUs'

export interface PublicSiteSettings {
  siteName: string
  logoUrl: string
  siteDescription?: string
  keywords: string[]
  routeSuffix: string
  defaultLanguage: LanguageCode
  timezone: string
  allowedUploadTypes: string[]
  registrationEnabled: boolean
  registrationEmailVerification: boolean
  registrationEmailWhitelistEnabled: boolean
  registerEmailCaptchaEnabled: boolean
  loginCaptchaEnabled: boolean
  twoFactorEnabled: boolean
  emailCodeLoginEnabled: boolean
  passwordResetEnabled: boolean
  turnstileConfigured: boolean
  turnstileSiteKey?: string
  turnstileRegion?: 'global' | 'china'
  teamCreationLimit: number
  teamJoinLimit: number
}

export interface AdminSiteSettings {
  logoUrl?: string
  siteName: string
  siteDescription?: string
  keywords: string[]
  routeSuffix: string
  defaultLanguage: LanguageCode
  timezone: string
  allowedUploadTypes: string[]
  registrationEnabled: boolean
  registrationEmailVerification: boolean
  registerEmailCaptchaEnabled: boolean
  loginCaptchaEnabled: boolean
  twoFactorEnabled: boolean
  emailCodeLoginEnabled: boolean
  passwordResetEnabled: boolean
  registrationEmailWhitelistEnabled: boolean
  registrationEmailWhitelist: string[]
  turnstileSiteKey?: string
  turnstileRegion?: 'global' | 'china'
  turnstileSecretKeyConfigured: boolean
  smtpEnabled: boolean
  smtpHost?: string
  smtpPort: number
  smtpUsername?: string
  smtpPasswordConfigured: boolean
  smtpFrom?: string
  smtpSsl: boolean
  smtpStarttls: boolean
  smtpAuth: boolean
  teamCreationLimit: number
  teamJoinLimit: number
  maxFolderDepth: number
  recycleRetentionDays: number
  updatedAt?: string
}

export interface UpdateSiteSettingsPayload {
  logoUrl?: string
  siteName: string
  siteDescription?: string
  keywords?: string[]
  routeSuffix?: string
  defaultLanguage: LanguageCode
  timezone: string
  allowedUploadTypes?: string[]
  registrationEnabled?: boolean
  registrationEmailVerification?: boolean
  registerEmailCaptchaEnabled?: boolean
  loginCaptchaEnabled?: boolean
  twoFactorEnabled?: boolean
  emailCodeLoginEnabled?: boolean
  passwordResetEnabled?: boolean
  registrationEmailWhitelistEnabled?: boolean
  registrationEmailWhitelist?: string[]
  turnstileSiteKey?: string
  turnstileRegion?: 'global' | 'china'
  turnstileSecretKey?: string
  clearTurnstileSecretKey?: boolean
  smtpEnabled?: boolean
  smtpHost?: string
  smtpPort?: number
  smtpUsername?: string
  smtpPassword?: string
  smtpFrom?: string
  smtpSsl?: boolean
  smtpStarttls?: boolean
  smtpAuth?: boolean
  clearSmtpPassword?: boolean
  teamCreationLimit?: number
  teamJoinLimit?: number
  maxFolderDepth?: number
  recycleRetentionDays?: number
}

// ---------------------------------------------------------------------------
// Teams
// ---------------------------------------------------------------------------

export interface TeamMember {
  userId: string
  username: string
  nickname: string
  avatar: string
  role: 'OWNER' | 'MANAGER' | 'EDITOR' | 'MEMBER' | string
  joinedAt?: string
}

export interface TeamLink {
  label: string
  url: string
}

export interface TeamChannel {
  id: string
  name: string
  description?: string
  isPublic: boolean
  pinned: boolean
  pinnedOrder: number
  createdBy: string
  creatorName: string
  createTime?: string
}

export interface AdminTeam {
  id: string
  name: string
  slug: string
  description?: string
  logoUrl?: string
  ownerId?: string
  ownerName?: string
  ownerUsername?: string
  memberCount: number
  channelCount: number
  createTime?: string
}

export interface TeamSummary {
  id: string
  name: string
  slug: string
  description?: string
  logoUrl?: string
  ownerId: string
  ownerName: string
  memberCount: number
  role?: 'OWNER' | 'MANAGER' | 'EDITOR' | 'MEMBER' | string | null
  joinedAt?: string | null
  createTime?: string
}

export interface TeamDetail {
  id: string
  name: string
  slug: string
  description?: string
  logoUrl?: string
  readme?: string
  links: TeamLink[]
  joinRequestsEnabled: boolean
  defaultMemberRole: 'MANAGER' | 'EDITOR' | 'MEMBER' | string
  owner?: TeamMember | null
  memberCount: number
  members: TeamMember[]
  channels: TeamChannel[]
  member: boolean
  isOwner: boolean
  viewerRole: 'OWNER' | 'MANAGER' | 'EDITOR' | 'MEMBER' | string
  canManageSettings: boolean
  canCreateChannel: boolean
  canPinChannel: boolean
  canDeleteAnyChannel: boolean
  createTime?: string
}

export interface TeamInvitation {
  id: string
  teamId: string
  teamName: string
  teamDescription?: string
  teamLogoUrl?: string
  inviterId: string
  inviterName: string
  inviteeId: string
  inviteeName: string
  status: 'PENDING' | 'ACCEPTED' | 'DECLINED' | string
  createTime?: string
}

export interface TeamUserSearch {
  id: string
  username: string
  nickname: string
  avatar: string
  member: boolean
  invited: boolean
}

export interface TeamLimits {
  createdCount: number
  creationLimit: number
  joinedCount: number
  joinLimit: number
}

export interface CreateTeamPayload {
  name: string
  slug?: string
  description?: string
  logoUrl?: string
}

// ---------------------------------------------------------------------------
// Legal documents / consent
// ---------------------------------------------------------------------------

export type LegalDocType = 'PRIVACY' | 'TERMS' | 'OPEN_SOURCE'

export interface LegalDocument {
  id: string
  type: LegalDocType
  title: string
  content: string
  version: string
  publishedAt?: string
  updatedAt?: string
}

export interface ConsentStatus {
  documents: LegalDocument[]
  consents: Record<string, string>
  requiresConsent: boolean
}

export interface UpdateLegalDocumentPayload {
  title: string
  version: string
  content: string
}

// ---------------------------------------------------------------------------
// Mail templates
// ---------------------------------------------------------------------------

export interface MailTemplate {
  code: string
  name: string
  description?: string
  subject: string
  content: string
  placeholders: string[]
  updatedAt?: string
}

export interface UpdateMailTemplatePayload {
  subject: string
  content: string
}

export interface MailTemplatePreview {
  subject: string
  html: string
  text: string
}

// ---------------------------------------------------------------------------
// Desktop download assets
// ---------------------------------------------------------------------------

export interface DownloadAsset {
  code: string
  name: string
  platform: 'macos' | 'windows' | 'linux' | string
  arch: string
  packageType?: string
  version: string
  downloadUrl?: string
  sha256?: string
  fileSize?: number
  enabled: boolean
  updatedAt?: string
}

export interface UpdateDownloadAssetPayload {
  name: string
  version: string
  downloadUrl?: string
  sha256?: string
  fileSize?: number
  enabled: boolean
}

// ---------------------------------------------------------------------------
// S3-compatible object storage
// ---------------------------------------------------------------------------

export interface AdminStorageSettings {
  enabled: boolean
  configured: boolean
  endpoint?: string
  region: string
  bucket?: string
  accessKey?: string
  secretKeyConfigured: boolean
  pathStyleAccess: boolean
  publicBaseUrl?: string
  objectPrefix?: string
  maxFileSizeMb: number
  presignedUrlExpirySeconds: number
  publicFileExpirySeconds: number
  tempRetentionDays?: number
  updatedAt?: string
}

export interface UpdateStorageSettingsPayload {
  enabled: boolean
  endpoint?: string
  region: string
  bucket?: string
  accessKey?: string
  secretKey?: string
  clearSecretKey?: boolean
  pathStyleAccess: boolean
  publicBaseUrl?: string
  objectPrefix?: string
  maxFileSizeMb: number
  presignedUrlExpirySeconds: number
  publicFileExpirySeconds: number
  tempRetentionDays?: number
}

export interface StorageConnectionTestResult {
  success: boolean
  bucketExists: boolean
  canWrite: boolean
  canRead: boolean
  canDelete: boolean
  latencyMs: number
  endpoint?: string
  region: string
  bucket?: string
  message: string
  testedAt: string
}

export interface StoredObject {
  key: string
  url?: string
  size: number
  contentType: string
  uploadedAt: string
}

export interface StoragePresignedUrl {
  key: string
  url: string
  expiresInSeconds: number
  expiresAt: string
}

// ---------------------------------------------------------------------------
// Audit log, notifications and preset scheduled tasks
// ---------------------------------------------------------------------------

export interface AuditLogEntry {
  id: number
  userId?: number
  username?: string
  module: string
  action: string
  description?: string
  resourceType?: string
  resourceId?: string
  method?: string
  path?: string
  ip?: string
  userAgent?: string
  payload?: string
  status: 'SUCCESS' | 'FAILED' | string
  errorMessage?: string
  durationMs?: number
  createTime: string
}

export interface AppNotification {
  id: number
  type: string
  title: string
  content?: string
  payload?: Record<string, unknown>
  read: boolean
  createTime: string
}

export interface ScheduledTask {
  id: number
  code: string
  name: string
  description?: string
  enabled: boolean
  cronExpression: string
  thresholdMinutes?: number
  retentionDays?: number
  olderThanHours?: number
  batchSize?: number
  lastRunAt?: string
  lastStatus?: string
  lastMessage?: string
  lastDurationMs?: number
}

export interface UpdateScheduledTaskPayload {
  enabled?: boolean
  cronExpression?: string
  thresholdMinutes?: number
  retentionDays?: number
  olderThanHours?: number
  batchSize?: number
}

export interface TaskRunResult {
  code: string
  status: string
  message: string
  durationMs: number
  ranAt: string
}

export interface ProfileLink {
  label: string
  url: string
}

export interface OwnerTeamRef {
  id: string
  name: string
  slug: string
  logoUrl?: string
  role: string
  memberCount: number
}

export interface ChannelCard {
  id: string
  name: string
  slug: string
  description?: string
  isPublic: boolean
  pinned: boolean
  pinnedOrder: number
  documentCount: number
  updateTime: string
  featured?: boolean
  webSearchEnabled?: boolean
  issueEnabled?: boolean
  archived?: boolean
}

export interface ChannelAboutContributor {
  id: string
  username: string
  nickname: string
  avatar?: string
  documentCount: number
}

export interface ChannelAboutFileType {
  type: string
  count: number
  size: number
}

export interface ChannelAbout {
  description?: string
  hasReadme: boolean
  readmeDocumentId?: string
  readmeName?: string
  archived: boolean
  subscriberCount: number
  notifyCount: number
  embeddingReady: boolean
  pendingEmbeddingChunks: number
  reembedding?: boolean
  contributors: ChannelAboutContributor[]
  fileTypes: ChannelAboutFileType[]
}

export interface DiscoverChannel extends ChannelCard {
  ownerType: 'USER' | 'TEAM'
  ownerId: string
  ownerName: string
  ownerSlug: string
  subscriberCount: number
  subscribed: boolean
  notifySubscribed: boolean
}

export interface ChatCapabilities {
  retrievalAvailable?: boolean
  webSearchEnabled: boolean
  allowUserWebSearch: boolean
  webSearchAvailable: boolean
}

export interface OwnerProfile {
  type: 'USER' | 'TEAM'
  id: string
  username: string
  nickname: string
  avatar?: string
  gender?: string
  bio?: string
  company?: string
  hometown?: string
  timezone?: string
  email?: string
  readme?: string
  links: ProfileLink[]
  badges: string[]
  teams: OwnerTeamRef[]
  channels: ChannelCard[]
  pinnedChannels: ChannelCard[]
  memberCount: number
  viewerRole?: string
  self: boolean
  canEdit: boolean
  createTime: string
}

export interface UpdateOwnerProfilePayload {
  username?: string
  nickname?: string
  gender?: string
  bio?: string
  company?: string
  hometown?: string
  timezone?: string
  readme?: string
  links?: ProfileLink[]
}

export interface ChannelFolder {
  id: string
  parentId?: string
  name: string
  depth: number
}

export interface DocumentChunkItem {
  id: number
  chunkId?: string
  chunkIndex: number
  text: string
  pageNumber?: number
  title?: string
  embeddingModel?: string
  embeddingStatus?: string
}

export interface ChannelDocument {
  id: string
  name: string
  folderId?: string
  size: number
  contentType?: string
  status: 'PENDING' | 'PROCESSING' | 'READY' | 'FAILED' | 'DELETED'
  errorMessage?: string
  retryCount: number
  title?: string
  documentType?: string
  expirationTime?: string
  createTime?: string
  processedAt?: string
}

export interface ChannelEmbeddingJob {
  id: string
  documentId: string
  step: string
  status: string
  attempts?: number
  maxAttempts?: number
  errorMessage?: string
  createdAt?: string
  finishedAt?: string
}

export interface ChannelProcessingRecord {
  jobId?: string
  documentId: string
  name: string
  documentType?: string
  size?: number
  uploadedAt?: string
  status: string
  stage: string
  chunkTotal: number
  chunkDone: number
  attempts: number
  errorMessage?: string
  updatedAt?: string
  batchId?: string
  reembedding: boolean
}

export interface EmbeddingDimensionCheck {
  currentDimension: number
  modelDimension?: number
  compatible: boolean
  message: string
}

export interface ChannelEmbeddingStatus {
  visualEnabled: boolean
  visualCount: number
  embeddingReady: boolean
  pendingChunks: number
  reembedding: boolean
  totalDocuments: number
  completedDocuments: number
  totalChunks: number
  embeddedChunks: number
  records: ChannelProcessingRecord[]
  jobs: ChannelEmbeddingJob[]
}

export interface ChannelDetail {
  channel: ChannelCard & {
    ownerType: 'USER' | 'TEAM'
    ownerId: string
    ownerName?: string
    readmeKey?: string
    agentKey?: string
    agentName?: string
    agentDescription?: string
    agentTags?: string
  }
  folders: ChannelFolder[]
  documents: ChannelDocument[]
  canWrite: boolean
  canManage: boolean
  canNotify: boolean
  canViewInsights: boolean
  about: ChannelAbout
}

export interface CreateChannelPayload {
  ownerType: 'USER' | 'TEAM'
  ownerId?: string
  name: string
  slug: string
  description?: string
  isPublic: boolean
}

export interface UpdateChannelPayload {
  name: string
  description?: string
  isPublic?: boolean
  webSearchEnabled?: boolean
  issueEnabled?: boolean
}

export interface RecycleBinEntry {
  id: string
  documentId?: string
  ownerType: 'USER' | 'TEAM'
  ownerId: string
  channelId?: string
  name: string
  size: number
  contentType?: string
  deletedBy?: string
  deleteTime: string
  retentionDays: number
  expiresAt?: string
}

export interface AdminRecycleBinEntry extends RecycleBinEntry {
  ownerName?: string
  channelName?: string
  channelSlug?: string
  deletedByName?: string
}

export interface RecycleChannelOption {
  id: string
  name: string
  slug: string
  ownerType: 'USER' | 'TEAM'
  ownerName?: string
}

export type ProviderProtocol = 'OPENAI_CHAT' | 'OPENAI_RESPONSE' | 'ANTHROPIC_MESSAGES'

export interface ModelProvider {
  id: number
  name: string
  vendor?: string
  baseUrl: string
  protocol?: ProviderProtocol
  apiKeyConfigured: boolean
  enabled: boolean
  modelCount: number
  createTime?: string
  updatedAt?: string
}

export interface SaveModelProviderPayload {
  name: string
  vendor?: string
  baseUrl: string
  protocol?: ProviderProtocol
  apiKey?: string
  clearApiKey?: boolean
  enabled?: boolean
}

export interface RemoteModel {
  id: string
  ownedBy?: string
}

export type ModelType = 'CHAT' | 'EMBEDDING' | 'VISUAL_EMBEDDING' | 'RERANK'

/** One selectable reasoning level and the provider value it maps to. */
export interface ReasoningLevel {
  label: string
  value?: string
}

export interface ModelConfig {
  id: number
  providerId: number
  providerName: string
  modelId: string
  displayName: string
  modelType: ModelType
  enabled: boolean
  visible: boolean
  supportsTools: boolean
  supportsText?: boolean
  thinkingEnabled: boolean
  supportsVision?: boolean
  reasoningEffort?: string
  reasoningLevels?: string
  extraBody?: string
  dimension?: number
  contextWindow?: number
  maxOutputTokens?: number
  updatedAt?: string
}

export interface SaveModelConfigPayload {
  providerId: number
  modelId: string
  modelType: ModelType
  displayName?: string
  enabled?: boolean
  visible?: boolean
  supportsTools?: boolean
  supportsText?: boolean
  thinkingEnabled?: boolean
  supportsVision?: boolean
  reasoningEffort?: string
  reasoningLevels?: string
  extraBody?: string
  dimension?: number
  contextWindow?: number
  maxOutputTokens?: number
}

export interface PublicChatModel {
  id: number
  provider: string
  model: string
  name: string
  supportsTools: boolean
  thinking: boolean
  supportsVision?: boolean
  reasoningEffort?: string | null
  reasoningLevels?: string[]
}

export interface RagSettings {
  chatModelId?: number
  embeddingModelId?: number
  rerankEnabled: boolean
  rerankModelId?: number
  chunkSize: number
  chunkOverlap: number
  retrievalTopK: number
  retrievalTopN: number
  webSearchEnabled: boolean
  allowUserWebSearch: boolean
  semanticCacheEnabled: boolean
  retrievalCacheEnabled: boolean
  semanticCacheThreshold: number
  semanticCacheTtlMinutes: number
  semanticCacheMaxEntries: number
  retrievalCacheTtlMinutes: number
  retrievalCacheMaxEntries: number
  titleGenerationEnabled: boolean
  contextCompressionThreshold: number
  visualEmbeddingEnabled?: boolean
  visualEmbeddingModelId?: number
  visualContextEnabled?: boolean
  imageEmbeddingEnabled?: boolean
  imageCaptionModelId?: number
  imageCaptionPrompt?: string
  updatedAt?: string
}

export interface UpdateRagSettingsPayload {
  chatModelId?: number
  embeddingModelId?: number
  rerankEnabled?: boolean
  rerankModelId?: number
  chunkSize?: number
  chunkOverlap?: number
  retrievalTopK?: number
  retrievalTopN?: number
  webSearchEnabled?: boolean
  allowUserWebSearch?: boolean
  semanticCacheEnabled?: boolean
  retrievalCacheEnabled?: boolean
  semanticCacheThreshold?: number
  semanticCacheTtlMinutes?: number
  semanticCacheMaxEntries?: number
  retrievalCacheTtlMinutes?: number
  retrievalCacheMaxEntries?: number
  titleGenerationEnabled?: boolean
  contextCompressionThreshold?: number
  visualEmbeddingEnabled?: boolean
  visualEmbeddingModelId?: number
  visualContextEnabled?: boolean
  imageEmbeddingEnabled?: boolean
  imageCaptionModelId?: number
  imageCaptionPrompt?: string
}

export interface PromptSettings {
  systemPrompt: string
  ragPrompt?: string
  expiredPrompt?: string
  toolPrompt?: string
  agentPlanPrompt?: string
  agentAnswerPrompt?: string
  botSystemPrompt?: string
  compressionPrompt?: string
  imageCaptionPrompt?: string
  templates?: Record<string, string>
  updatedAt?: string
}

export interface UpdatePromptSettingsPayload {
  systemPrompt?: string
  ragPrompt?: string
  expiredPrompt?: string
  toolPrompt?: string
  agentPlanPrompt?: string
  agentAnswerPrompt?: string
  botSystemPrompt?: string
  compressionPrompt?: string
  imageCaptionPrompt?: string
  templates?: Record<string, string>
}

export interface ToolSettings {
  agent?: import('../../electron/policy').AgentSettings
  disabledTools?: string[]
  webSearchEnabled: boolean
  webSearchEndpoint?: string
  webSearchApiKeyConfigured: boolean
  webFetchEnabled: boolean
  maxResults: number
  updatedAt?: string
}

export interface UpdateToolSettingsPayload {
  agent?: import('../../electron/policy').AgentSettings
  disabledTools?: string[]
  webSearchEnabled?: boolean
  webSearchEndpoint?: string
  webSearchApiKey?: string
  clearWebSearchApiKey?: boolean
  webFetchEnabled?: boolean
  maxResults?: number
}

export interface ChatTraceSummary {
  traceId: string
  conversationId?: string
  userId?: number
  modelName?: string
  protocol?: string
  question?: string
  status: string
  durationMs?: number
  createTime?: string
}

export interface ChatTraceDetail extends ChatTraceSummary {
  answer?: string
  trace: Record<string, any>
}

export interface TraceStats {
  total: number
  success: number
  failed: number
  truncated: number
  today: number
  avgDurationMs: number
}

export interface DebugSetting {
  enabled: boolean
  hardcodedUsername: string
  updatedAt?: string
}

export interface TraceReplayResult {
  traceId: string
  stage: string
  status: string
  durationMs: number
  result: Record<string, any>
  message?: string
}

export interface ChatConversation {
  workspaceId?: string
  id: string
  title: string
  modelId?: number
  channelIds?: number[]
  createTime?: string
  updateTime?: string
  pinned?: boolean
  favorited?: boolean
  archived?: boolean
}

export interface CitationSource {
  index: number
  documentId?: number | string
  channelId?: number | string
  channelName?: string
  channelSlug?: string
  ownerType?: string
  ownerId?: number | string
  fileName?: string
  title?: string
  documentType?: string
  pageNumber?: number
  chunkIndex?: number
  snippet?: string
  score?: number
  url?: string
  kind?: 'DOCUMENT' | 'WEB'
}

export interface ChatMessageAttachment {
  type: 'IMAGE' | 'TEXT'
  name: string
  mimeType?: string
  dataUrl?: string
  text?: string
  url?: string
  key?: string
}

export interface PlanningUsage {
  promptTokens: number
  completionTokens: number
  cacheHitTokens: number
  cacheKnown: boolean
  estimated: boolean
  summaryTokens: number
  llmRounds: number
  toolSteps: number
  modelMs: number
  toolMs: number
}

export interface ChatUsageInfo extends Partial<PlanningUsage> {
  promptTokens: number
  completionTokens: number
  cacheHitTokens?: number
  cacheMissTokens?: number
  ttftMs?: number
  legacy?: boolean
  planning?: PlanningUsage
}

export interface ChatContextInfo {
  usedTokens: number
  maxTokens: number
  percent?: number
  estimated?: boolean
  compressionThreshold?: number
  summaryTokens?: number
  compressed?: boolean
  droppedMessages?: number
}

export interface ChatMessageMetrics {
  skillRefs?: import('@/lib/inline-skills').SkillRef[]
  execution?: import('@/lib/agent-history').TurnHistory
  cache?: {
    hitType?: 'SEMANTIC' | 'RETRIEVAL' | 'NONE'
    similarity?: number
    cacheKey?: string
    hits?: number
    requests?: number
    hitRate?: number
  }
  context?: ChatContextInfo
  usage?: ChatUsageInfo
}

export interface ChatConversationMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  reasoning?: string
  citations?: CitationSource[]
  attachments?: ChatMessageAttachment[]
  createTime?: string
  favorited?: boolean
  metrics?: ChatMessageMetrics
  feedback?: 'LIKE' | 'DISLIKE' | null
}

export interface ChatConversationDetail extends ChatConversation {
  messages: ChatConversationMessage[]
  archived?: boolean
}

export interface SearchChannelHit {
  id: number
  name: string
  slug: string
  description?: string
  ownerType: 'USER' | 'TEAM'
  ownerSlug: string
}

export interface SearchUserHit {
  id: number
  username: string
  nickname?: string
  avatar?: string
}

export interface SearchConversationHit {
  id: string
  title: string
  updateTime?: string
  archived?: boolean
}

export interface GlobalSearchResult {
  channels: SearchChannelHit[]
  users: SearchUserHit[]
  conversations: SearchConversationHit[]
}

export interface FavoriteConversation {
  id: string
  conversationId: string
  title: string
  createTime?: string
}

export interface FavoriteMessage {
  id: string
  messageId: string
  conversationId: string
  conversationTitle: string
  role: string
  content: string
  createTime?: string
}

export interface FavoriteList {
  conversations: FavoriteConversation[]
  messages: FavoriteMessage[]
}

export interface DashboardOverview {
  totalUsers: number
  activeUsers: number
  bannedUsers: number
  inactiveUsers: number
  newUsersToday: number
  newUsersWeek: number
  newUsersMonth: number
  totalChannels: number
  publicChannels: number
  privateChannels: number
  totalFiles: number
  storageBytes: number
  conversations: number
  avgRounds: number
  qaRequests: number
  retrievalRequests: number
  llmCalls: number
  qaToday: number
  qaWeek: number
  qaMonth: number
  retrievalHitRate: number
  noRetrievalRate: number
  refusalRate: number
  sessionRetentionRate: number
}

export interface DashboardLatency {
  avgRetrievalMs: number
  avgVectorMs?: number
  avgRerankMs: number
  avgQaMs: number
  p50QaMs: number
  p90QaMs: number
  p99QaMs: number
}

export interface DashboardTrend { date: string; qa: number; retrieval: number; llm: number }
export interface DashboardFileType { type: string; count: number; bytes: number }
export interface DashboardModelStat { key: string; requests: number; modelName: string; calls: number; inputTokens: number; outputTokens: number; errors: number; avgDurationMs: number }
export interface DashboardTokenStat { key: string; name: string; inputTokens: number; outputTokens: number; embeddingTokens: number }
export interface DashboardErrorCode { errorType: string; count: number }
export interface DashboardTask {
  code: string; name: string; enabled: boolean; lastStatus?: string; lastRunAt?: string; lastMessage?: string
}
export interface DashboardOps {
  apiStatus: string; sseStatus: string; sseOnline: number
  documentWorkerStatus: string; documentQueue: number
  vectorWorkerStatus: string; vectorQueue: number
  scheduledStatus: string; scheduledEnabled: number; scheduledFailed: number
  dbConnections: number; vectorIndexBytes: number; slowQueries: number
  redisMemory: string; redisHitRate?: number
  minioStorageBytes: number; minioObjects: number; lifecycleDays?: number
  queueAvailable: boolean; queueBacklog: number; queueConsumeRate: number; queueFailed: number; queueRetry: number
  queueRunning: number; queueExpired: number; queueUnresolved: number; scheduledNeverRun: number
  embeddingCalls: number; embeddingFailures: number; consecutiveFailures: number; embeddingSuccessRate?: number
  embeddingUnhealthy: boolean; healthFailureThreshold: number; queueAlertDepth: number
  jobFailureRate: number; failureAlertPercent: number; alertEmailEnabled: boolean
  visualIndexBytes: number; invalidIndexes: number
  warnings: string[]
}

export interface AdminDashboard {
  overview: DashboardOverview
  latency: DashboardLatency
  trends: DashboardTrend[]
  fileTypes: DashboardFileType[]
  models: DashboardModelStat[]
  tokensByUser: DashboardTokenStat[]
  tokensByModel: DashboardTokenStat[]
  ops: DashboardOps
  tasks: DashboardTask[]
  errorCodes: DashboardErrorCode[]
  generatedAt: string
}

export interface ChannelInsights {
  channel: { id: number; name: string; slug: string; isPublic: boolean; members: number }
  documentCount: number
  storageBytes: number
  subscribers: number
  qaRequests: number
  retrievalRequests: number
  inputTokens: number
  outputTokens: number
  retrievalHitRate: number
  refusalRate: number
  avgLatencyMs: number
  p90LatencyMs: number
  fileTypes: DashboardFileType[]
  trends: DashboardTrend[]
  topDocuments: Array<{ id: number; name: string; type: string; size: number; status: string; createTime: string }>
  generatedAt: string
}

export interface FeedbackRecord {
  id: number
  messageId: number
  conversationId: number
  userId: number
  username?: string
  nickname?: string
  feedbackType: 'LIKE' | 'DISLIKE'
  reason?: string
  problemType?: string
  status: 'PENDING' | 'RESOLVED' | 'DISMISSED'
  note?: string
  traceId?: string
  question?: string
  answer?: string
  createTime?: string
  updateTime?: string
}

export interface FeedbackMessage {
  id: string
  role: string
  content: string
  reasoning?: string
  createTime?: string
}

export interface FeedbackDetail {
  feedback: FeedbackRecord
  messages: FeedbackMessage[]
  traceJson?: string
}

export interface ContributionDaily { date: string; count: number }
export interface ContributionTeam { id: number; name: string; slug?: string | null; count: number }
export interface ContributionRadar { create: number; delete: number; update: number; ticket: number }
export interface ContributionActivity {
  id: number
  eventType: string
  channelId?: number | null
  channelName?: string | null
  teamId?: number | null
  teamName?: string | null
  amount: number
  createTime: string
}
export interface UserContribution {
  publicVisible: boolean
  canEdit: boolean
  year: number
  total: number
  channelCount: number
  daily: ContributionDaily[]
  teams: ContributionTeam[]
  topChannels: string[]
  radar: ContributionRadar
  activities: ContributionActivity[]
  hasMore: boolean
  nextBefore?: number | null
}

export interface IssueUser {
  id?: number | null
  username: string
  nickname: string
  avatar?: string | null
}

export interface IssueLabel {
  id: number
  name: string
  color: string
}

export interface IssueComment {
  id: number
  author: IssueUser
  body: string
  quoteCommentId?: number | null
  quoteAuthor?: IssueUser | null
  quoteBody?: string | null
  createTime: string
}

export interface IssueSummary {
  id: number
  number: number
  title: string
  status: 'OPEN' | 'CLOSED'
  author: IssueUser
  assignee?: IssueUser | null
  labels: IssueLabel[]
  commentCount: number
  createTime: string
  updateTime: string
}

export interface IssueDetail extends IssueSummary {
  body: string
  canManage: boolean
  canClose: boolean
  comments: IssueComment[]
}

export interface CreateIssuePayload {
  title: string
  body: string
}

export interface CreateIssueCommentPayload {
  body: string
  quoteCommentId?: number | null
}

// ---------------------------------------------------------------------------
// Chat bots
// ---------------------------------------------------------------------------
export type BotPlatform = 'FEISHU' | 'DINGTALK' | 'QQ'

export interface BotChannelOption {
  id: number
  name: string
  slug: string
  ownerType: 'USER' | 'TEAM'
  ownerId: number
  ownerName: string
  ownerSlug: string
  isPublic: boolean
  subscribed: boolean
  url?: string
}

export interface Bot {
  id: string
  name: string
  platform: BotPlatform
  platformLabel: string
  systemPrompt?: string
  securityMode: boolean
  enabled: boolean
  credentialConfigured: boolean
  callbackUrl: string
  channels: BotChannelOption[]
  createTime?: string
  updateTime?: string
}

export interface SaveBotPayload {
  name: string
  platform: BotPlatform
  callbackToken?: string
  credentials?: Record<string, string>
  systemPrompt?: string
  channelIds: number[]
  securityMode?: boolean
  enabled?: boolean
}

export interface BotUserBinding {
  id: number
  platformUserId: string
  userId: number
  username?: string
  nickname?: string
  createTime?: string
}

export interface SkillDraft {
  ownerType: 'USER' | 'TEAM'
  ownerId: string
  name: string
  description: string
  instructions: string
  isPublic: boolean
}

export interface Skill extends SkillDraft {
  local?: boolean
  builtin?: boolean
  enabled: boolean
  id: string
  ownerSlug: string
  member: boolean
  canEdit: boolean
  subscribed: boolean
}

export interface AdminSkill {
  id: string
  ownerType: 'USER' | 'TEAM'
  ownerSlug: string
  name: string
  isPublic: boolean
  enabled: boolean
  subscribers: number
  publicInstructions?: string
}
