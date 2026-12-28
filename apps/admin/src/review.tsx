import { operations, type ReviewQuery } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ApiError, ask } from './api.ts';
import { Comparison } from './comparison.tsx';
import { ErrorMessage, useAction } from './form.tsx';
import t from './i18n/es.json';
import { formatDate, formatYear } from './years.ts';

/** The rest are on the map already, or were. */
const COMPARED = new Set<Review['status']>(['DRAFT', 'REVIEW', 'REJECTED']);

type Review = NonNullable<ReviewQuery['proposedChange']>;

/** What the status does not say by itself: that the map is not there yet, or why it will not be. */
export const statusNote = ({ updating, problem }: Pick<Review, 'updating' | 'problem'>) =>
  problem ? t.problems[problem] : updating ? t.updating : '';

interface Props {
  id: string;
  /** What is on the screen is not what is saved. */
  unsaved: boolean;
}
/** Where a change is on its way to the map, how it got there, and what can be done with it. */
export function ReviewSection({ id, unsaved }: Props) {
  const [review, setReview] = useState<Review | null>(null);
  const [note, setNote] = useState('');
  const { busy, error, run } = useAction();
  useEffect(() => {
    // What has just been saved can match now.
    if (!unsaved) run(async () => setReview((await ask(operations.Review, { id })).proposedChange));
  }, [id, unsaved]);

  const move = (step: Review['steps'][number]) =>
    run(async () => {
      if (step === 'REJECT' && !note.trim()) throw new ApiError('NO_REASON', 'No reason');
      await ask(operations.StepChange, { id, step, note });
      location.hash = '#/cambios';
    });

  if (!review) return <ErrorMessage>{error}</ErrorMessage>;
  const { status, steps, history, laterChanges } = review;
  const mismatches = review.__typename === 'StateChange' ? review.mismatches : [];
  const isRegion = review.__typename === 'StateChange' && review.isRegion;
  return (
    <section className="form" aria-label={t.review}>
      <h2>{t.review}</h2>
      <p>
        <strong>{t.statuses[status]}</strong> {statusNote(review)}
      </p>
      {!unsaved && COMPARED.has(status) && <Comparison id={id} />}
      {mismatches.length > 0 && (
        <>
          <p>{t.mismatches}</p>
          <ul aria-label={t.mismatches}>
            {mismatches.map(({ name, problem, from, to }) => (
              <li key={`${name} ${problem} ${from}`}>
                {(isRegion ? t.regionOut : t.mismatchProblems[problem]).replace('{name}', name)}{' '}
                <small>
                  {formatYear(from)} – {formatYear(to)}
                </small>
              </li>
            ))}
          </ul>
        </>
      )}
      {history.length > 0 && (
        <ol aria-label={t.history}>
          {history.map(({ step, author, note, at }) => (
            <li key={at}>
              {t.done[step]} <strong>{author}</strong>, {formatDate(at)}
              {note && <q>{note}</q>}
            </li>
          ))}
        </ol>
      )}
      {steps.length > 0 && (
        <>
          <label className="field">
            {steps.includes('REJECT') ? t.reviewNote : t.stepNote}
            <textarea
              rows={2}
              maxLength={2000}
              value={note}
              onChange={({ target }) => setNote(target.value)}
            />
          </label>
          {unsaved && steps.includes('SUBMIT') && <p>{t.saveFirst}</p>}
          {laterChanges > 0 && steps.includes('UNDO') && (
            <p>{t.laterChanges.replace('{count}', String(laterChanges))}</p>
          )}
          <ErrorMessage>{error}</ErrorMessage>
          <div className="actions">
            {steps.map((step) => (
              <button
                key={step}
                type="button"
                className={step === 'SUBMIT' || step === 'PUBLISH' ? undefined : 'secondary'}
                disabled={busy || (unsaved && step === 'SUBMIT')}
                onClick={() => move(step)}
              >
                {t.steps[step]}
              </button>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
