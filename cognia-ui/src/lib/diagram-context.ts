import type { ChatMessagePayload } from '../api/chat.ts'

// A short retry contains no deliverable. Recover the last explicit choice only
// from user turns since the last complete diagram, never from assistant prose,
// tool output, or the body of an attachment.
export function diagramContext(messages: ChatMessagePayload[]) {
  const goal = messages.at(-1)?.content.trim() || ''
  const retry = /^(?:请)?(?:重试|再试一次|继续(?:执行)?|重新尝试|try again|retry|resume)[。.!！]?$/i
  let previousDiagram: string | undefined
  let plugin: 'drawio' | 'mermaid' | undefined
  let image = false
  let continuation = retry.test(goal)
  for (let i=messages.length-2; i>=Math.max(0,messages.length-24); i--) {
    const message = messages[i]!
    if (message.role === 'assistant') {
      const source = [...message.content.matchAll(/^`{3}(?:mermaid|drawio)[ \t]*\r?\n([\s\S]+?)^`{3}[ \t]*\r?$/gim)].at(-1)?.[1]?.trim()
      if (source) {
        if (source.length<=96000) previousDiagram=source
        break
      }
      continue
    }
    if (!continuation) continue
    const text = message.content.split(/\n\s*\[Attachment:/i)[0]!.trim()
    if (retry.test(text)) continue
    if (!/draw\.?io|mermaid|png|图片|图像|导出|image|diagram/i.test(text) ||
        /不要|禁止|取消|不再|不用|无需|只要源码|svg|jpe?g|do not|cancel/i.test(text)) {
      continuation = false
      continue
    }
    if (!plugin) {
      const choice = [...text.matchAll(/draw\.?io|mermaid/gi)].at(-1)?.[0]
      if (choice) plugin = choice.toLowerCase()==='mermaid' ? 'mermaid' : 'drawio'
    }
    if (/png|图片|图像|image/i.test(text)) image = true
  }
  return {goal,previousDiagram,resumeDiagram:continuation && previousDiagram && image ? plugin : undefined}
}
