import {
  type DisputeQuery,
  type DisputeRole,
  type DisputesQuery,
  operations,
} from '@histograph/contracts/panel';
import { BorderMap, type Shape, type Tool } from '@histograph/map/editor';
import { useEffect, useState } from 'react';
import { ApiError, ask } from './api.ts';
import { ChangeForm, type ChangeOf, TILES_URL, Tools, YearsFields } from './change-form.tsx';
import { EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, Field, useAction, YearField } from './form.tsx';
import t from './i18n/es.json';
import { ShapeFields } from './shape-fields.tsx';

/** One of the forms, with a key because they come and go. */
interface Party {
  key: number;
  role: DisputeRole;
  name: string;
  slug: string | null;
  /** Nothing if it was there all the years of the dispute. */
  years: { from: number; to: number } | null;
}
type Found = NonNullable<DisputeQuery['dispute']>;

let lastKey = 0;
const newParty = (role: DisputeRole): Party => ({
  ...{ key: ++lastKey, role, name: '', slug: null, years: null },
});
const readParties = ({ from, to, parties }: Pick<Found, 'from' | 'to' | 'parties'>): Party[] =>
  parties.map(({ role, name, slug, ...years }) => ({
    ...{ key: ++lastKey, role, name, slug },
    years: years.from === from && years.to === to ? null : years,
  }));

export function DisputeEditor({ change }: { change: ChangeOf<'DisputeChange'> | null }) {
  const readOnly = change !== null && !change.editable;
  const [disputes, setDisputes] = useState<DisputesQuery['disputes']>([]);
  /** Nothing for a new one. */
  const [slug, setSlug] = useState(change?.slug ?? '');
  const [name, setName] = useState(change?.disputeName ?? '');
  const [englishName, setEnglishName] = useState(change?.disputeEnglishName ?? '');
  const [holds, setHolds] = useState(change?.holds ?? true);
  const [from, setFrom] = useState(change?.from ?? 1950);
  const [to, setTo] = useState(change?.to ?? new Date().getFullYear());
  const [parties, setParties] = useState<Party[]>(() =>
    change ? readParties(change) : [newParty('CONTROLS'), newParty('CLAIMS')],
  );
  const [shapes, setShapes] = useState<(Shape | null)[]>([change?.borders ?? null]);
  const [tool, setTool] = useState<Exclude<Tool, 'choose'>>('add');
  const [mapError, setMapError] = useState('');
  const { error, run } = useAction();
  const shape = shapes.at(-1) ?? null;
  // Only when the page opens.
  useEffect(() => {
    run(async () => setDisputes((await ask(operations.Disputes, {})).disputes));
  }, []);

  /** It starts from what the map has, so that only what is wrong has to change. */
  const choose = (chosen: string) => {
    setSlug(chosen);
    if (!chosen) return setHolds(true);
    run(async () => {
      const { dispute } = await ask(operations.Dispute, { slug: chosen });
      if (!dispute) return;
      setName(dispute.name);
      setEnglishName(dispute.englishName);
      setFrom(dispute.from);
      setTo(dispute.to);
      setParties(readParties(dispute));
      setShapes([dispute.borders]);
    });
  };
  const edit = (key: number, changed: Partial<Party>) =>
    setParties((all) => all.map((one) => (one.key === key ? { ...one, ...changed } : one)));

  return (
    <div className="editor">
      <ChangeForm
        change={change}
        label={t.newChanges.disputa}
        from={from}
        to={to}
        drawn={shape}
        onSave={async (id, common) => {
          if (!shape) throw new ApiError('NO_BORDERS', 'No borders');
          if (!parties.length) throw new ApiError('NO_PARTIES', 'No parties');
          if (parties.some(({ years }) => years && (years.from < from || years.to > to)))
            throw new ApiError('PARTY_YEARS', 'Years out of the dispute');
          const input = {
            ...common,
            ...{ slug: slug || null, name, englishName, holds, borders: shape },
            parties: parties.map(({ role, name, slug, years }) => ({
              ...{ role, name, slug },
              ...(years ?? { from: null, to: null }),
            })),
          };
          return (await ask(operations.SaveDisputeChange, { id, change: input })).saveDisputeChange
            .id;
        }}
      >
        <ErrorMessage>{error}</ErrorMessage>
        <fieldset>
          <legend>{t.dispute}</legend>
          <label className="field">
            {t.whichDispute}
            <select value={slug} onChange={({ target }) => choose(target.value)}>
              <option value="">{t.newDispute}</option>
              {/* The one of an old change may no longer be on the map. */}
              {change?.slug && !disputes.some((one) => one.slug === change.slug) && (
                <option value={change.slug}>{change.name}</option>
              )}
              {disputes.map((one) => (
                <option key={one.slug} value={one.slug}>
                  {one.name}
                </option>
              ))}
            </select>
          </label>
          {slug &&
            [true, false].map((value) => (
              <label key={String(value)} className="choice">
                <input
                  type="radio"
                  name="holds"
                  checked={holds === value}
                  onChange={() => setHolds(value)}
                />
                {value ? t.disputeStays : t.disputeGoes}
              </label>
            ))}
          <Field
            label={t.spanishName}
            name="disputeName"
            maxLength={200}
            value={name}
            onChange={({ target }) => setName(target.value)}
          />
          <Field
            label={t.englishName}
            name="disputeEnglishName"
            maxLength={200}
            value={englishName}
            onChange={({ target }) => setEnglishName(target.value)}
          />
        </fieldset>
        <YearsFields from={from} to={to} onFrom={setFrom} onTo={setTo} />
        {parties.map((party, i) => (
          <PartyFields
            key={party.key}
            title={`${t.party} ${i + 1}`}
            party={party}
            all={{ from, to }}
            onEdit={(changed) => edit(party.key, changed)}
            onRemove={() => setParties((all) => all.filter(({ key }) => key !== party.key))}
          />
        ))}
        <button
          type="button"
          className="secondary"
          onClick={() => setParties((all) => [...all, newParty('CLAIMS')])}
        >
          {t.addParty}
        </button>
        <fieldset>
          <legend>{t.disputedLand}</legend>
          <small>{t.disputedLandHint}</small>
          <ShapeFields shapes={shapes} onShapes={setShapes} error={mapError} />
        </fieldset>
      </ChangeForm>

      <section className="map-column" aria-label={t.disputedLand}>
        {!readOnly && (
          <Tools
            tools={{ add: t.borderTools.add, remove: t.borderTools.remove }}
            tool={tool}
            onTool={setTool}
          />
        )}
        <BorderMap
          tilesUrl={TILES_URL}
          year={from}
          shape={shape}
          tool={readOnly ? 'choose' : tool}
          onChoose={() => {}}
          onDraw={(next) => {
            setMapError('');
            setShapes((all) => [...all, next]);
          }}
          onError={(problem) => {
            console.error(problem);
            setMapError(t.mapFailed);
          }}
        />
      </section>
    </div>
  );
}

interface PartyFieldsProps {
  title: string;
  party: Party;
  /** The years of the dispute. */
  all: { from: number; to: number };
  onEdit: (changed: Partial<Party>) => void;
  onRemove: () => void;
}
function PartyFields({ title, party, all, onEdit, onRemove }: PartyFieldsProps) {
  const { key, role, name, slug, years } = party;
  return (
    <fieldset>
      <legend>{title}</legend>
      <label className="field">
        {t.partyRole}
        <select
          value={role}
          onChange={({ target }) => onEdit({ role: target.value as DisputeRole })}
        >
          <option value="CONTROLS">{t.partyRoles.CONTROLS}</option>
          <option value="CLAIMS">{t.partyRoles.CLAIMS}</option>
        </select>
      </label>
      <Field
        label={t.name}
        name={`party${key}`}
        maxLength={200}
        value={name}
        onChange={({ target }) => onEdit({ name: target.value })}
      />
      <EntityPicker
        kinds={['POLITY']}
        label={t.partyState}
        hint={t.partyStateHint}
        entity={slug ? { slug, name: name || slug } : null}
        onChoose={(state) => onEdit({ slug: state.slug, name: name || state.name })}
      />
      {slug && (
        <button type="button" className="secondary" onClick={() => onEdit({ slug: null })}>
          {t.partyWithoutState}
        </button>
      )}
      <label className="choice">
        <input
          type="checkbox"
          checked={!years}
          onChange={({ target }) => onEdit({ years: target.checked ? null : all })}
        />
        {t.partyAllYears}
      </label>
      {years && (
        <>
          <YearField
            label={t.from}
            value={years.from}
            onChange={(from) => onEdit({ years: { ...years, from } })}
          />
          <YearField
            label={t.to}
            value={years.to}
            onChange={(to) => onEdit({ years: { ...years, to } })}
          />
        </>
      )}
      <button type="button" className="secondary" onClick={onRemove}>
        {t.removeParty} {title.toLowerCase()}
      </button>
    </fieldset>
  );
}
