import { useEffect, useState } from 'react';
import { type Before, BeforeContext } from './before.ts';
import { CampaignEditor } from './campaign-editor.tsx';
import { type Change, readChange } from './change.ts';
import { CityEditor, SiteEditor } from './city-editor.tsx';
import { ColourEditor } from './colour-editor.tsx';
import { DescriptionEditor } from './description-editor.tsx';
import { DisputeEditor } from './dispute-editor.tsx';
import { EventEditor } from './event-editor.tsx';
import { ErrorMessage, useAction } from './form.tsx';
import t from './i18n/es.json';
import { KindEditor } from './kind-editor.tsx';
import { MergeEditor } from './merge.tsx';
import { NameEditor } from './name-editor.tsx';
import { PlaceNameEditor } from './place-name-editor.tsx';
import { RelationEditor } from './relation-editor.tsx';
import { ResourceEditor } from './resource-editor.tsx';
import { RouteEditor } from './route-editor.tsx';
import { StagesEditor } from './stages-editor.tsx';
import type { Start } from './start.ts';
import { RegionEditor, StateEditor } from './state-editor.tsx';
import { WarEditor } from './war-editor.tsx';

const NEW = {
  estado: { title: t.newChanges.estado, Editor: StateEditor },
  region: { title: t.newChanges.region, Editor: RegionEditor },
  clase: { title: t.newChanges.clase, Editor: KindEditor },
  etapas: { title: t.newChanges.etapas, Editor: StagesEditor },
  ciudad: { title: t.newChanges.ciudad, Editor: CityEditor },
  yacimiento: { title: t.newChanges.yacimiento, Editor: SiteEditor },
  descripcion: { title: t.newChanges.descripcion, Editor: DescriptionEditor },
  recurso: { title: t.newChanges.recurso, Editor: ResourceEditor },
  relacion: { title: t.newChanges.relacion, Editor: RelationEditor },
  nombre: { title: t.newChanges.nombre, Editor: NameEditor },
  color: { title: t.newChanges.color, Editor: ColourEditor },
  toponimo: { title: t.newChanges.toponimo, Editor: PlaceNameEditor },
  ruta: { title: t.newChanges.ruta, Editor: RouteEditor },
  suceso: { title: t.newChanges.suceso, Editor: EventEditor },
  guerra: { title: t.newChanges.guerra, Editor: WarEditor },
  campana: { title: t.newChanges.campana, Editor: CampaignEditor },
  disputa: { title: t.newChanges.disputa, Editor: DisputeEditor },
};

const ABOUT_ENTITIES = new Set<Change['__typename']>([
  ...(['StateChange', 'CityChange', 'NameChange', 'ColourChange'] as const),
  ...(['KindChange', 'StagesChange', 'RelationChange', 'MergeChange'] as const),
  'DescriptionChange',
]);

interface Props {
  page: string;
  /** What a new one begins with. */
  start: Start;
}
/** A new change of a kind, or the one with that id. */
export default function ChangeEditor({ page, start }: Props) {
  const [change, setChange] = useState<Change | null>();
  const compared = useState<Before | null>(null);
  const { error, run } = useAction();
  const fresh = page in NEW ? NEW[page as keyof typeof NEW] : null;
  // The page has another key for each change.
  useEffect(() => {
    if (!fresh) run(async () => setChange(await readChange(page)));
  }, []);

  // A war, a route or a video has no card.
  const card = change?.slug && ABOUT_ENTITIES.has(change.__typename) ? change : null;

  return (
    <BeforeContext value={compared}>
      <p>
        {change?.batchId ? (
          <a href={`#/cambios/lote/${change.batchId}`}>{t.backToBatch}</a>
        ) : (
          <a href="#/cambios">{t.back}</a>
        )}
        {fresh && start.card && (
          <>
            {' · '}
            <a href={`#/ficha/${start.card}`}>{t.backToCard}</a>
          </>
        )}
        {card && (
          <>
            {' · '}
            <a href={`#/ficha/${card.slug}`}>
              {t.cardOf} {card.name}
            </a>
          </>
        )}
      </p>
      <h1>{fresh ? fresh.title : (change?.name ?? t.change)}</h1>
      <ErrorMessage>{error || (change === null ? t.notFound : '')}</ErrorMessage>
      {!fresh && change === undefined && !error && <p>{t.loading}</p>}
      {fresh && <fresh.Editor change={null} start={start} />}
      {change?.__typename === 'StateChange' && <StateEditor change={change} />}
      {change?.__typename === 'StagesChange' && <StagesEditor change={change} />}
      {change?.__typename === 'CityChange' && <CityEditor change={change} />}
      {change?.__typename === 'DescriptionChange' && <DescriptionEditor change={change} />}
      {change?.__typename === 'RelationChange' && <RelationEditor change={change} />}
      {change?.__typename === 'NameChange' && <NameEditor change={change} />}
      {change?.__typename === 'DisputeChange' && <DisputeEditor change={change} />}
      {change?.__typename === 'PlaceNameChange' && <PlaceNameEditor change={change} />}
      {change?.__typename === 'RouteChange' && <RouteEditor change={change} />}
      {change?.__typename === 'ResourceChange' && <ResourceEditor change={change} />}
      {change?.__typename === 'EventChange' && <EventEditor change={change} />}
      {change?.__typename === 'WarChange' && <WarEditor change={change} />}
      {change?.__typename === 'CampaignChange' && <CampaignEditor change={change} />}
      {change?.__typename === 'KindChange' && <KindEditor change={change} />}
      {change?.__typename === 'MergeChange' && <MergeEditor change={change} />}
      {change?.__typename === 'ColourChange' && <ColourEditor change={change} />}
    </BeforeContext>
  );
}
