import type { LoggedExercise } from '../../lib/workouts'

interface Props {
  exercise: LoggedExercise
  onChange: (updated: LoggedExercise) => void
}

/** Vapaa huomio yhdestä liikkeestä tässä treenissä. Tallentuu joka
 *  painalluksella treenin mukana, joten erillistä tallennusnappia ei ole. */
export function ExerciseRemark({ exercise, onChange }: Props) {
  return (
    <label className="mt-4 block">
      <span className="mb-1.5 block text-[12px] text-fg-muted">Huomio</span>
      <textarea
        value={exercise.remark ?? ''}
        onChange={(e) => onChange({ ...exercise, remark: e.target.value || undefined })}
        rows={2}
        placeholder="Miltä tuntui, mitä muuttaa ensi kerralla"
        className="w-full resize-none rounded-[12px] border border-white/[0.18] bg-[var(--surface-2)] px-[14px] py-[11px] text-[16px] leading-6 text-text"
      />
    </label>
  )
}
