import { operations } from '@histograph/contracts/panel';
import { useEffect } from 'react';
import { ask } from './api.ts';
import type { Entity, EntityKind } from './entity-picker.tsx';
import { useAction } from './form.tsx';

/** What a new change begins with, when it comes from the card of a state. */
export interface Start {
  /** The slug of the one whose card it comes from. */
  card?: string | undefined;
  /** The slug of the one that changes. */
  entity?: string | undefined;
  /** The other end of a relation, and its type. */
  object?: string | undefined;
  type?: string | undefined;
  /** The slug of a video or the like, to change it. */
  resource?: string | undefined;
  /** Both or none. */
  from?: number | undefined;
  to?: number | undefined;
}

const year = (text: string | null) =>
  text !== null && /^-?\d{1,4}$/.test(text) ? Number(text) : undefined;

/** It goes in the address after a ?, so that the page can load again. */
export function readStart(query = ''): Start {
  const values = new URLSearchParams(query);
  const [from, to] = [year(values.get('desde')), year(values.get('hasta'))];
  return {
    card: values.get('ficha') ?? undefined,
    entity: values.get('de') ?? undefined,
    object: values.get('a') ?? undefined,
    type: values.get('tipo') ?? undefined,
    resource: values.get('recurso') ?? undefined,
    ...(from !== undefined && to !== undefined && { from, to }),
  };
}

export function linkToChange(
  page: string,
  { card, entity, object, type, resource, from, to }: Start,
): string {
  const values = Object.entries({
    ficha: card,
    de: entity,
    a: object,
    tipo: type,
    recurso: resource,
    desde: from,
    hasta: to,
  });
  const query = new URLSearchParams(
    values.flatMap(([name, value]) => (value === undefined ? [] : [[name, String(value)]])),
  );
  return `#/cambios/${page}?${query}`;
}

/** Chooses that one when the page opens, as if someone had looked for it. Returns what went wrong. */
export function useStart(
  slug: string | undefined,
  choose: (entity: Entity & { kind: EntityKind }) => void,
): string {
  const { error, run } = useAction();
  useEffect(() => {
    if (!slug) return;
    run(async () => {
      const { entity } = await ask(operations.Entity, { slug });
      if (entity) choose(entity);
    });
  }, []);
  return error;
}
