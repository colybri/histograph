import { type ChangesQuery, operations } from '@histograph/contracts/panel';
import { useEffect, useState } from 'react';
import { ask } from './api.ts';
import { ErrorMessage, useAction } from './form.tsx';
import t from './i18n/es.json';
import { statusNote } from './review.tsx';
import { formatDate, formatYear } from './years.ts';

export type Change = ChangesQuery['proposedChanges'][number];

function kindOf(change: Extract<Change, { __typename: keyof typeof t.changeKinds }>) {
  if (change.__typename === 'StateChange' && change.isRegion) return 'region';
  if (change.__typename === 'StateChange' && change.isCulture) return 'culture';
  if (change.__typename === 'CityChange' && change.isSite) return 'site';
  return change.__typename;
}

function describe(change: Change): string {
  if (change.__typename === 'RelationChange') {
    const relation = `${change.typeName} ${change.objectName}`;
    return change.holds ? relation : `${t.notHeld}: ${relation}`;
  }
  if (change.__typename === 'NameChange') {
    const names = [change.newName, change.newEnglishName].filter(Boolean).join(' / ');
    return `${change.isGeneral ? t.changesGeneralName : t.newChanges.nombre}: ${names}`;
  }
  if (change.__typename === 'StagesChange') return t.newChanges.etapas;
  if (change.__typename === 'DescriptionChange') return t.newChanges.descripcion;
  if (change.__typename === 'KindChange') {
    if (change.isCulture) return t.toCulture;
    return change.isRegion ? t.toRegion : t.toState;
  }
  if (change.__typename === 'MergeChange') return `${t.mergesInto} ${change.intoName}`;
  if (change.__typename === 'ColourChange') return t.newChanges.color;
  if (change.__typename === 'DisputeChange' && !change.holds) return t.disputeGoes;
  if (change.__typename === 'PlaceNameChange') {
    if (!change.holds) return t.placeNameGoes;
    const which = t.placeNameKinds[change.placeKind];
    return change.slug ? which : `${which} ${t.newOne}`;
  }
  if (change.__typename === 'RouteChange') {
    if (!change.holds) return t.routeGoes;
    const which = t.routeKinds[change.routeKind];
    return change.slug ? which : `${which} (${t.newRouteMark})`;
  }
  if (change.__typename === 'ResourceChange') {
    if (!change.holds) return t.resourceGoes;
    const which = t.resourceKinds[change.resourceKind];
    return change.slug ? which : `${which} (${t.newResourceMark})`;
  }
  if (change.__typename === 'EventChange') {
    if (!change.holds) return t.eventGoes;
    const which = t.eventKinds[change.eventKind];
    return change.slug ? which : `${which} (${t.newEventMark})`;
  }
  if (change.__typename === 'WarChange') {
    if (!change.holds) return t.warGoes;
    const which = t.warKinds[change.warKind];
    return change.slug ? which : `${which} (${t.newWarMark})`;
  }
  if (change.__typename === 'CampaignChange') {
    if (!change.holds) return t.campaignGoes;
    return `${change.slug ? t.campaign : t.newCampaignMark}: ${change.sideName}`;
  }
  const [kind = '', fresh = ''] = t.changeKinds[kindOf(change)];
  return change.slug || change.addedBy ? kind : fresh;
}

/** While the map is on its way to what the list says. */
const REFRESH_MS = 5000;

interface Props {
  changes: Change[];
  /** They are the rows of a file, and each one says which. */
  numbered?: boolean;
  /** After one is deleted, and while the map catches up with them. */
  onChange: () => Promise<void>;
}
export function ChangeTable({ changes, numbered = false, onChange }: Props) {
  /** The one that waits for a second press before it is deleted. */
  const [doomed, setDoomed] = useState('');
  const { busy, error, run } = useAction();
  const updating = changes.some((change) => change.updating);
  useEffect(() => {
    if (!updating) return;
    // The next one will tell if this one fails.
    const timer = setInterval(() => onChange().catch(() => {}), REFRESH_MS);
    return () => clearInterval(timer);
  }, [updating, changes.length]);
  return (
    <>
      <ErrorMessage>{error}</ErrorMessage>
      <table>
        <thead>
          <tr>
            <th scope="col">{t.what}</th>
            <th scope="col">{t.years}</th>
            <th scope="col">{t.author}</th>
            <th scope="col">{t.status}</th>
            <th scope="col">{t.actions}</th>
          </tr>
        </thead>
        <tbody>
          {changes.map((change) => {
            const {
              id,
              name,
              batchRow,
              from,
              to,
              author,
              apiKey,
              updatedAt,
              status,
              editable,
              deletable,
            } = change;
            return (
              <tr key={id}>
                <th scope="row">
                  {name}
                  <small>
                    {numbered && `${t.row} ${batchRow}. `}
                    {describe(change)}
                  </small>
                </th>
                <td>
                  {formatYear(from)} – {formatYear(to)}
                </td>
                <td>
                  {author}
                  {apiKey && (
                    <small>
                      {t.withKey} {apiKey}
                    </small>
                  )}
                  <small>{formatDate(updatedAt)}</small>
                </td>
                <td>
                  {t.statuses[status]}
                  <small>{statusNote(change)}</small>
                </td>
                <td className="actions">
                  <a
                    className="button secondary"
                    href={`#/cambios/${id}`}
                    aria-label={`${editable ? t.edit : t.see}: ${name}`}
                  >
                    {editable ? t.edit : t.see}
                  </a>
                  {deletable && (
                    <button
                      type="button"
                      className="secondary"
                      aria-label={`${doomed === id ? t.reallyDelete : t.delete}: ${name}`}
                      disabled={busy}
                      onBlur={() => setDoomed('')}
                      onClick={() => {
                        if (doomed !== id) return setDoomed(id);
                        run(async () => {
                          await ask(operations.DeleteChange, { id });
                          await onChange();
                        });
                      }}
                    >
                      {doomed === id ? t.reallyDelete : t.delete}
                    </button>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </>
  );
}
