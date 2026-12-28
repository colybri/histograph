import { operations } from '@histograph/contracts/panel';
import { colourOf, HUES, LIGHTNESS } from '@histograph/map/editor';
import { useState } from 'react';
import { ApiError, ask } from './api.ts';
import type { ChangeOf } from './change.ts';
import { ChangeForm } from './change-form.tsx';
import { type Entity, EntityPicker } from './entity-picker.tsx';
import { ErrorMessage, useAction } from './form.tsx';
import t from './i18n/es.json';
import { type Start, useStart } from './start.ts';

/** The one of the states that are not part of an empire. */
const MIDDLE = 1;

interface Props {
  change: ChangeOf<'ColourChange'> | null;
  start?: Start;
}
export function ColourEditor({ change, start }: Props) {
  const [state, setState] = useState<Entity | null>(
    change?.slug ? { slug: change.slug, name: change.name } : null,
  );
  const [{ hue, shade }, setColour] = useState(change?.colour ?? { hue: 0, shade: MIDDLE });
  const { error, run } = useAction();
  const choose = (chosen: Entity) => {
    setState(chosen);
    run(async () => {
      const { entity } = await ask(operations.Colour, { slug: chosen.slug });
      if (entity?.colour) setColour(entity.colour);
    });
  };
  const startError = useStart(start?.entity, choose);

  return (
    <ChangeForm
      change={change}
      label={t.newChanges.color}
      from={0}
      to={0}
      sourced={false}
      drawn={`${state?.slug} ${hue} ${shade}`}
      onSave={async (id, { note }) => {
        if (!state) throw new ApiError('NOT_CHOSEN', 'Nothing chosen');
        const input = { slug: state.slug, hue, shade, note };
        return (await ask(operations.SaveColourChange, { id, change: input })).saveColourChange.id;
      }}
    >
      <ErrorMessage>{error || startError}</ErrorMessage>
      <EntityPicker
        kinds={['POLITY']}
        label={t.kinds.POLITY.find}
        entity={state}
        onChoose={choose}
      />
      <Swatches
        legend={t.colour}
        hint={t.colourHint}
        colours={HUES.map((_, value) => colourOf(value, MIDDLE))}
        names={t.hues}
        value={hue}
        onChange={(value) => setColour({ hue: value, shade })}
      />
      <Swatches
        legend={t.shade}
        hint={t.shadeHint}
        colours={LIGHTNESS.map((_, value) => colourOf(hue, value))}
        names={t.shades}
        value={shade}
        onChange={(value) => setColour({ hue, shade: value })}
      />
    </ChangeForm>
  );
}

interface SwatchesProps {
  legend: string;
  hint: string;
  colours: string[];
  names: string[];
  value: number;
  onChange: (value: number) => void;
}
function Swatches({ legend, hint, colours, names, value, onChange }: SwatchesProps) {
  return (
    <fieldset>
      <legend>{legend}</legend>
      <small>{hint}</small>
      <div className="swatches">
        {colours.map((colour, i) => (
          <label key={colour} className="choice">
            <input type="radio" name={legend} checked={value === i} onChange={() => onChange(i)} />
            <span className="swatch" style={{ background: colour }} />
            {names[i]}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
