<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, toRaw, watch } from 'vue'
import { Fragment, Schema, Slice, type Node as DocNode } from 'prosemirror-model'
import { EditorState, TextSelection, type Command } from 'prosemirror-state'
import { EditorView } from 'prosemirror-view'
import { history, redo, undo, closeHistory } from 'prosemirror-history'
import { keymap } from 'prosemirror-keymap'
import 'prosemirror-view/style/prosemirror.css'
import { plainDraft, splitDraft, type ComposerDraft } from '@/lib/inline-skills'
import type { Skill } from '@/types/api'

const props = defineProps<{ modelValue: ComposerDraft, disabled: boolean, placeholder: string }>()
const emit = defineEmits<{
  'update:modelValue': [value: ComposerDraft]
  cursor: [before: string | null]
  keydown: [event: KeyboardEvent]
  blur: []
  paste: [event: ClipboardEvent]
}>()
const host = ref<HTMLDivElement>()
let view: EditorView | undefined
let current = toRaw(props.modelValue)
const schema = new Schema({
  nodes: {
    doc: { content: 'inline*' },
    text: { group: 'inline' },
    skill: {
      inline: true, group: 'inline', atom: true, selectable: false,
      attrs: { id: {}, name: {} },
      leafText: node => '/' + node.attrs.name,
      toDOM: node => ['span', {
        'data-inline-skill': node.attrs.id, contenteditable: 'false', spellcheck: 'false',
        title: node.attrs.name + (node.attrs.id.startsWith('local-') ? ' · 本机' : ''),
      }, '/' + node.attrs.name],
    },
    break: {
      inline: true, group: 'inline', selectable: false, leafText: () => '\n',
      parseDOM: [{ tag: 'br' }], toDOM: () => ['br'],
    },
  },
})

function nodes(draft: ComposerDraft) {
  const result: DocNode[] = []
  for (const part of splitDraft(draft.text, draft.skills)) {
    if (typeof part !== 'string') {
      result.push(schema.node('skill', { id: part.id, name: part.name }))
      continue
    }
    part.split(/\r?\n/).forEach((line, i) => {
      if (i) result.push(schema.node('break'))
      if (line) result.push(schema.text(line))
    })
  }
  return result
}

function serialize(doc: DocNode) {
  const draft = plainDraft()
  doc.forEach(node => {
    if (node.type.name === 'skill') {
      const { name, id } = node.attrs
      draft.skills.push({ name, id, start: draft.text.length })
      draft.text += '/' + name
    } else draft.text += node.text ?? '\n'
  })
  return draft
}

function deleteAtom(back: boolean): Command {
  return ({ selection, tr }, dispatch) => {
    if (!selection.empty) {
      dispatch?.(tr.deleteSelection().scrollIntoView())
      return true
    }
    const { $from, from } = selection
    const node = back ? $from.nodeBefore : $from.nodeAfter
    if (!node || node.isText) return false
    dispatch?.(tr.delete(back ? from - 1 : from, back ? from : from + 1).scrollIntoView())
    return true
  }
}

function createState(draft: ComposerDraft) {
  return EditorState.create({
    doc: schema.node('doc', null, nodes(draft)),
    plugins: [history(), keymap({
      'Mod-z': undo, 'Shift-Mod-z': redo, 'Mod-y': redo,
      Backspace: deleteAtom(true), Delete: deleteAtom(false),
      'Shift-Enter': ({ tr }, dispatch) => {
        dispatch?.(tr.replaceSelectionWith(schema.node('break')).scrollIntoView())
        return true
      },
    })],
  })
}

function cursor() {
  if (!view || view.composing) return
  const { doc, selection } = view.state
  emit('cursor', selection.empty
    ? doc.textBetween(0, selection.from, '', n => n.type.name === 'skill' ? '\uFFFC' : '\n')
    : null)
}

function attributes() {
  return {
    'aria-label': 'Message', 'aria-multiline': 'true', role: 'textbox',
    'data-slot': 'input-group-control', 'data-composer-editor': '', 'data-i18n-skip': '',
    'data-placeholder': props.placeholder, 'aria-placeholder': props.placeholder,
    'aria-disabled': String(props.disabled), 'data-empty': String(!current.text),
  }
}

onMounted(() => {
  view = new EditorView(host.value!, {
    state: createState(current), editable: () => !props.disabled, attributes,
    dispatchTransaction(tr) {
      if (!view) return
      const state = view.state.apply(tr)
      if (tr.docChanged) current = serialize(state.doc)
      view.updateState(state)
      if (tr.docChanged) emit('update:modelValue', current)
      if (!tr.getMeta('command') && (tr.docChanged || tr.selectionSet)) cursor()
    },
    handleKeyDown: (_, event) => {
      emit('keydown', event)
      return event.defaultPrevented
    },
    handleDOMEvents: {
      blur: () => { emit('blur'); return false },
      compositionend: () => { window.setTimeout(cursor, 30); return false },
      paste: (_, event) => {
        emit('paste', event)
        if (event.defaultPrevented) return true
        const text = event.clipboardData?.getData('text/plain')
        if (text && view) {
          view.dispatch(view.state.tr.replaceSelection(new Slice(Fragment.from(nodes(plainDraft(text))), 0, 0)).scrollIntoView())
        }
        event.preventDefault()
        return true
      },
    },
  })
})
onBeforeUnmount(() => { view?.destroy(); view = undefined })
watch(() => props.modelValue, value => {
  if (toRaw(value) === current) return
  current = toRaw(value)
  // Sending or switching conversations must also clear the old undo stack.
  view?.updateState(createState(current))
})
watch(() => [props.disabled, props.placeholder], () => view?.setProps({ attributes }))

function replace(from: number, to: number, skill?: Skill) {
  if (!view || props.disabled) return
  const tr = closeHistory(view.state.tr)
  if (skill) tr.replaceWith(from, to, schema.node('skill', { id: skill.id, name: skill.name }))
  else tr.delete(from, to)
  tr.setSelection(TextSelection.create(tr.doc, from + Number(!!skill)))
  view.dispatch(tr.setMeta('command', true).scrollIntoView())
  view.focus()
}
function focusEnd() {
  if (!view) return
  view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)).setMeta('command', true))
  view.focus()
}
function insert(skill: Skill) {
  if (view) replace(view.state.selection.from, view.state.selection.to, skill)
}
function clearSkills() {
  if (!view) return
  const tr = closeHistory(view.state.tr)
  view.state.doc.forEach((node, offset) => {
    if (node.type.name === 'skill') tr.delete(tr.mapping.map(offset), tr.mapping.map(offset + 1))
  })
  view.dispatch(tr.setMeta('command', true))
  view.focus()
}
defineExpose({ replace, insert, clearSkills, focusEnd, focused: () => view?.hasFocus() })
</script>

<template>
  <div ref="host" class="contents" />
</template>

<style scoped>
:deep([data-composer-editor]) {
  width: 100%; min-height: 3.5rem; max-height: 10rem; overflow-y: auto;
  padding: .75rem; outline: none; white-space: pre-wrap; overflow-wrap: anywhere;
  font-size: .875rem; line-height: 1.65; cursor: text;
}
:deep([data-empty=true]::before) {
  content: attr(data-placeholder); color: var(--muted-foreground); pointer-events: none; position: absolute;
  inset-inline: .75rem;
}
:deep([data-inline-skill]) {
  display: inline-block; max-width: 100%; vertical-align: middle; border-radius: .45rem;
  background: var(--secondary); color: var(--secondary-foreground); font-weight: 500;
  padding: 0 .4rem; margin: 0 .1rem; font-size: .8125rem; line-height: 1.25rem; text-align: center;
  box-shadow: inset 0 0 0 1px var(--border); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
</style>
