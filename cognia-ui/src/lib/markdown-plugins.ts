import markdownItCjkFriendly from 'markdown-it-cjk-friendly'

/**
 * CommonMark treats emphasis next to CJK punctuation differently from prose,
 * which leaves patterns such as `**说明。**后续内容` as literal asterisks.
 */
export const cjkFriendlyPlugin = {
  name: 'cjk-friendly',
  markdownItPlugins: [markdownItCjkFriendly],
}
