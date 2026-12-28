import { operations, type WarKind, type WarQuery } from '@histograph/contracts/panel';
import type { HistoricalDate } from '@histograph/domain';
import { useMemo, useState } from 'react';
import { ApiError, ask } from './api.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm } from './change-form.tsx';
import { DateField } from './date-field.tsx';
import { DatingFields, readDate, requireDates, useDating } from './dating-fields.tsx';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, Field, Fold, useAction } from './form.tsx';
import t from './i18n/es.json';
import { useWars, WarDates, WarPicker } from './war-picker.tsx';

const KINDS: WarKind[] = ['WAR', 'CIVIL_WAR', 'REVOLT', 'OTHER'];

type Found = Pick<NonNullable<WarQuery['war']>, 'sides' | 'parentSlug' | 'parentName'>;
/** With a key because they come and go, like the next one. */
interface Side {
  key: number;
  /** Nothing for a new one. Its campaigns know it by this. */
  id: string | null;
  name: string;
  won: boolean;
  members: Member[];
}
interface Member {
  key: number;
  name: string;
  /** Its state or its region on the map. */
  slug: string | null;
  /** Nothing if it was there from the start, or until the end. */
  joined: HistoricalDate | null;
  withdrew: HistoricalDate | null;
}

let lastKey = 0;
const newMember = (): Member => ({
  ...{ key: ++lastKey, name: '', slug: null, joined: null, withdrew: null },
});
const newSide = (): Side => ({
  ...{ key: ++lastKey, id: null, name: '', won: false, members: [newMember()] },
});
const readSides = ({ sides }: Found): Side[] =>
  sides.map(({ id, name, won, members }) => ({
    ...{ key: ++lastKey, id, name, won },
    members: members.map(({ name, slug, joined, withdrew }) => ({
      ...{ key: ++lastKey, name, slug },
      joined: joined && readDate(joined),
      withdrew: withdrew && readDate(withdrew),
    })),
  }));
const readParent = ({ parentSlug, parentName }: Found): Entity | null =>
  parentSlug ? { slug: parentSlug, name: parentName ?? parentSlug } : null;

const without = <One extends { key: number }>(all: One[], key: number) =>
  all.filter((one) => one.key !== key);
const edited = <One extends { key: number }>(all: One[], key: number, changed: Partial<One>) =>
  all.map((one) => (one.key === key ? { ...one, ...changed } : one));

/** A war: its dates, the larger one that it is part of, and its sides with their members. */
export function WarEditor({ change }: { change: ChangeOf<'WarChange'> | null }) {
  const { wars, error: listError } = useWars();
  /** Nothing for a new one. */
  const [war, setWar] = useState<Entity | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  const [kind, setKind] = useState<WarKind>(change?.warKind ?? 'WAR');
  const [name, setName] = useState(change?.warName ?? '');
  const [englishName, setEnglishName] = useState(change?.warEnglishName ?? '');
  const [holds, setHolds] = useState(change?.holds ?? true);
  const when = useDating(change, {
    first: { year: 1, month: null, day: null },
    last: { year: 10, month: null, day: null },
  });
  const [parent, setParent] = useState(() => (change ? readParent(change) : null));
  const [sides, setSides] = useState<Side[]>(() =>
    change ? readSides(change) : [newSide(), newSide()],
  );
  const [result, setResult] = useState(change?.result ?? '');
  const { error, run } = useAction();
  const drawn = useMemo(() => ({ when, sides }), [when, sides]);

  /** It starts from what the map has, so that only what is wrong has to change. */
  const choose = (chosen: Entity | null) => {
    setWar(chosen);
    if (!chosen) return setHolds(true);
    run(async () => {
      const found = (await ask(operations.War, { slug: chosen.slug })).war;
      if (!found) return;
      setKind(found.kind);
      setName(found.name);
      setEnglishName(found.englishName ?? '');
      when.read(found);
      setParent(readParent(found));
      setSides(readSides(found));
      setResult(found.result ?? '');
    });
  };

  return (
    <ChangeForm
      change={change}
      label={t.newChanges.guerra}
      from={when.from}
      to={when.to}
      drawn={drawn}
      onSave={async (id, { source, note }) => {
        const dates = when.toInput();
        if (sides.length < 2) throw new ApiError('NO_SIDES', 'There are not two sides');
        if (sides.some(({ members }) => !members.length))
          throw new ApiError('NO_MEMBERS', 'A side has no members');
        for (const { joined, withdrew } of sides.flatMap(({ members }) => members)) {
          const [first, last] = [joined ?? when.dating.first, withdrew ?? when.dating.last];
          if (first.year < when.from || last.year > when.to)
            throw new ApiError('MEMBER_DATES', 'Out of the war');
          requireDates(first, last, when.dating.calendar);
        }
        const input = {
          ...{ source, note, slug: war?.slug ?? null, kind, name, englishName, holds, result },
          ...{ ...dates, parent: parent?.slug ?? null },
          sides: sides.map(({ id, name, won, members }) => ({
            ...{ id, name, won, members: members.map(({ key, ...member }) => member) },
          })),
        };
        return (await ask(operations.SaveWarChange, { id, change: input })).saveWarChange.id;
      }}
    >
      <ErrorMessage>{error || listError}</ErrorMessage>
      <fieldset>
        <legend>{t.war}</legend>
        <WarPicker label={t.whichWar} none={t.newWar} wars={wars} war={war} onChoose={choose} />
        {war &&
          [true, false].map((value) => (
            <label key={String(value)} className="choice">
              <input
                type="radio"
                name="holds"
                checked={holds === value}
                onChange={() => setHolds(value)}
              />
              {value ? t.warStays : t.warGoes}
            </label>
          ))}
        {war && !holds && <small>{t.warGoesHint}</small>}
        <label className="field">
          {t.warKind}
          <select value={kind} onChange={({ target }) => setKind(target.value as WarKind)}>
            {KINDS.map((value) => (
              <option key={value} value={value}>
                {t.warKinds[value]}
              </option>
            ))}
          </select>
        </label>
        <Field
          label={t.spanishName}
          name="warName"
          maxLength={200}
          value={name}
          onChange={({ target }) => setName(target.value)}
        />
        <Field
          label={t.optionalEnglishName}
          name="warEnglishName"
          maxLength={200}
          required={false}
          value={englishName}
          onChange={({ target }) => setEnglishName(target.value)}
        />
      </fieldset>
      <DatingFields value={when} />
      <Fold title={t.largerWarShort} summary={parent?.name}>
        <WarPicker
          label={t.largerWar}
          none={t.noLargerWar}
          wars={wars.filter(({ slug }) => slug !== war?.slug)}
          war={parent}
          onChoose={setParent}
        />
      </Fold>
      <WarDates wars={wars} war={parent} from={when.from} to={when.to} />
      {sides.map((side, i) => (
        <SideFields
          key={side.key}
          number={i + 1}
          side={side}
          whole={when.dating}
          onEdit={(changed) => setSides((all) => edited(all, side.key, changed))}
          onRemove={() => setSides((all) => without(all, side.key))}
        />
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() => setSides((all) => [...all, newSide()])}
      >
        {t.addSide}
      </button>
      <Fold title={t.result} summary={result}>
        <Field
          label={t.howItEnded}
          name="result"
          hint={t.howWarEndedHint}
          maxLength={500}
          required={false}
          value={result}
          onChange={({ target }) => setResult(target.value)}
        />
      </Fold>
    </ChangeForm>
  );
}

interface SideFieldsProps {
  number: number;
  side: Side;
  /** The dates of the war. */
  whole: { first: HistoricalDate; last: HistoricalDate };
  onEdit: (changed: Partial<Side>) => void;
  onRemove: () => void;
}
function SideFields({ number, side, whole, onEdit, onRemove }: SideFieldsProps) {
  const { key, name, won, members } = side;
  return (
    <Fold
      title={`${t.side} ${number}`}
      summary={[name, ...members.map((one) => one.name)].filter(Boolean).join(', ')}
      open={!name}
    >
      <Field
        label={t.sideName}
        name={`side${key}`}
        maxLength={200}
        value={name}
        onChange={({ target }) => onEdit({ name: target.value })}
      />
      <label className="choice">
        <input
          type="checkbox"
          checked={won}
          onChange={({ target }) => onEdit({ won: target.checked })}
        />
        {t.participantWon}
      </label>
      {members.map((member, i) => (
        <MemberFields
          key={member.key}
          title={`${t.member} ${number}.${i + 1}`}
          member={member}
          whole={whole}
          onEdit={(changed) => onEdit({ members: edited(members, member.key, changed) })}
          onRemove={() => onEdit({ members: without(members, member.key) })}
        />
      ))}
      <button
        type="button"
        className="secondary"
        onClick={() => onEdit({ members: [...members, newMember()] })}
      >
        {`${t.addSideMember} ${number}`}
      </button>
      <button type="button" className="secondary" onClick={onRemove}>
        {`${t.remove} ${t.side.toLowerCase()} ${number}`}
      </button>
    </Fold>
  );
}

interface MemberFieldsProps {
  title: string;
  member: Member;
  whole: { first: HistoricalDate; last: HistoricalDate };
  onEdit: (changed: Partial<Member>) => void;
  onRemove: () => void;
}
function MemberFields({ title, member, whole, onEdit, onRemove }: MemberFieldsProps) {
  const { key, name, slug, joined, withdrew } = member;
  return (
    <Fold title={title} summary={name} open={!name}>
      <Field
        label={t.name}
        name={`member${key}`}
        maxLength={200}
        value={name}
        onChange={({ target }) => onEdit({ name: target.value })}
      />
      <EntityPicker
        kinds={['POLITY', 'REGION']}
        label={t.participantState}
        hint={t.memberStateHint}
        entity={slug ? { slug, name: name || slug } : null}
        onChoose={(state) => onEdit({ slug: state.slug, name: name || state.name })}
      />
      {slug && (
        <button type="button" className="secondary" onClick={() => onEdit({ slug: null })}>
          {t.participantWithoutState}
        </button>
      )}
      <label className="choice">
        <input
          type="checkbox"
          checked={!joined}
          onChange={({ target }) => onEdit({ joined: target.checked ? null : whole.first })}
        />
        {t.fromTheStart}
      </label>
      {joined && (
        <DateField label={t.joined} value={joined} onChange={(date) => onEdit({ joined: date })} />
      )}
      <label className="choice">
        <input
          type="checkbox"
          checked={!withdrew}
          onChange={({ target }) => onEdit({ withdrew: target.checked ? null : whole.last })}
        />
        {t.untilTheEnd}
      </label>
      {withdrew && (
        <DateField
          label={t.withdrew}
          value={withdrew}
          onChange={(date) => onEdit({ withdrew: date })}
        />
      )}
      <button type="button" className="secondary" onClick={onRemove}>
        {`${t.remove} ${title.toLowerCase()}`}
      </button>
    </Fold>
  );
}
