export interface SkillRef {
  id: string
  name: string
  start: number
}

export interface ComposerDraft {
  text: string
  skills: SkillRef[]
}

export function plainDraft(text = ''): ComposerDraft {
  return { text, skills: [] }
}

export function trimDraft(draft: ComposerDraft): ComposerDraft {
  const shift = draft.text.length - draft.text.trimStart().length
  return { text: draft.text.trim(), skills: draft.skills.map(skill => ({ ...skill, start: skill.start - shift })) }
}

export function splitDraft(text: string, skills: SkillRef[] = []) {
  const parts: Array<string | SkillRef> = []
  let offset = 0
  for (const skill of skills) {
    const label = '/' + skill.name
    if (skill.start < offset || !text.startsWith(label, skill.start)) continue
    if (offset < skill.start) parts.push(text.slice(offset, skill.start))
    parts.push(skill)
    offset = skill.start + label.length
  }
  if (offset < text.length) parts.push(text.slice(offset))
  return parts
}

// Return document positions, with each inline atom counting as one character.
export function commandAt(before: string) {
  const mention = before.match(/(?:^|[\s\uFFFC])(@[^\s@\uFFFC]*)$/)?.[1]
  if (mention) return mention
  const word = before.split(/[\s\uFFFC]/).at(-1) ?? ''
  if (word.includes('://') || /^@\d+[\\/]/.test(word) || /^[A-Za-z]:[\\/]/.test(word)) return
  return word.match(/\/[^/]*$/)?.[0]
}
