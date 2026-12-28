import type { Place } from '@histograph/map/editor';
import { useState } from 'react';
import { Field } from './form.tsx';
import t from './i18n/es.json';

/** A point as it is typed, because it can be half written. */
export interface TypedPoint {
  longitude: string;
  latitude: string;
}

export function usePoint(start: { longitude: number; latitude: number } | null) {
  const [point, setPoint] = useState<TypedPoint>({
    longitude: String(start?.longitude ?? ''),
    latitude: String(start?.latitude ?? ''),
  });
  return {
    point,
    setPoint,
    placeAt: ([longitude, latitude]: Place) =>
      setPoint({ longitude: String(longitude), latitude: String(latitude) }),
  };
}

interface Props {
  point: TypedPoint;
  onPoint: (point: TypedPoint) => void;
}
export const PointFields = ({ point, onPoint }: Props) => (
  <div className="pair">
    <Field
      label={t.latitude}
      name="latitude"
      type="number"
      step="any"
      min={-90}
      max={90}
      value={point.latitude}
      onChange={({ target }) => onPoint({ ...point, latitude: target.value })}
    />
    <Field
      label={t.longitude}
      name="longitude"
      type="number"
      step="any"
      min={-180}
      max={180}
      value={point.longitude}
      onChange={({ target }) => onPoint({ ...point, longitude: target.value })}
    />
  </div>
);

/** Nothing until both are typed and in the world. */
export function toPlace({ longitude, latitude }: TypedPoint): Place | null {
  if (!longitude || !latitude) return null;
  const [x, y] = [Number(longitude), Number(latitude)];
  return Math.abs(x) <= 180 && Math.abs(y) <= 90 ? [x, y] : null;
}
