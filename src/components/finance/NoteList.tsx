import { useState } from 'react'
import { Button, Sheet, snack } from '../ui'
import { Danger, Input, Row, Save, Section } from './parts'
import { planDo } from '../../lib/finance/store'
import { newId } from '../../lib/finance/model'
import type { Plan, PlanNote } from '../../lib/finance/types'

/** Vapaamuotoiset rivit: ostorajat, tulevat muutokset, kassan toivelista. */
export function NoteList({ plan, list, title, addLabel, onEdit }: {
  plan: Plan; list: string; title: string; addLabel: string
  /** Paneelin sisällä muokkaus avautuu sen omana sivuna, ei toisena paneelina. */
  onEdit?: (n: PlanNote) => void
}) {
  const [edit, setEdit] = useState<PlanNote | null>(null)
  const start = onEdit ?? setEdit
  const notes = plan.notes.filter((n) => n.list === list)
  return (
    <Section title={title}>
      {notes.map((n) => (
        <Row key={n.id} title={n.title} sub={n.text && <span className="whitespace-pre-line">{n.text}</span>} onClick={() => start(n)} />
      ))}
      <div className="mt-2 flex">
        <Button type="button" variant="ghost" className="flex-1" onClick={() => start({ id: newId(), list, title: '', text: '' })}>{addLabel}</Button>
      </div>
      <NoteSheet note={edit} exists={!!edit && notes.some((n) => n.id === edit.id)} onClose={() => setEdit(null)} />
    </Section>
  )
}

function NoteSheet({ note, exists, onClose }: { note: PlanNote | null; exists: boolean; onClose: () => void }) {
  return (
    <Sheet open={!!note} onClose={onClose} title={exists ? 'Muokkaa' : 'Lisää'}>
      {note && <NoteForm key={note.id} note={note} exists={exists} onDone={onClose} />}
    </Sheet>
  )
}

export function NoteForm({ note, exists, onDone }: { note: PlanNote; exists: boolean; onDone: () => void }) {
  const [title, setTitle] = useState(note.title)
  const [text, setText] = useState(note.text)
  return (
    <div className="flex flex-col gap-4">
      <Input label="Otsikko" value={title} onChange={(e) => setTitle(e.target.value)} />
      <label className="block">
        <span className="mb-1.5 block text-[14px] text-fg-muted">Tarkennus</span>
        <textarea
          rows={4} value={text} onChange={(e) => setText(e.target.value)}
          className="w-full rounded-xl border border-white/[0.18] bg-[var(--surface-2)] px-4 py-3 text-base text-text"
        />
      </label>
      <Save disabled={!title.trim()} onClick={() => { planDo({ type: 'putNote', note: { ...note, title: title.trim(), text: text.trim() } }); onDone() }}>Tallenna</Save>
      {exists && (
        <Danger onClick={() => {
          planDo({ type: 'remove', from: 'notes', id: note.id })
          snack({ text: `${note.title} poistettu`, onAction: () => planDo({ type: 'putNote', note }) })
          onDone()
        }}>Poista</Danger>
      )}
    </div>
  )
}
