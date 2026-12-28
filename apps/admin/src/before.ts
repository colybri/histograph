import type { Line, Overlay, Place } from '@histograph/map/editor';
import { createContext, useContext } from 'react';

/** What the map has now of what a change is about, to draw it under the proposal. */
export interface Before {
  /** The year that is compared, if it is not the first one of the change. */
  year?: number;
  borders?: Overlay;
  place?: Place;
  lines?: Line[];
}
type SetBefore = (before: Before | null) => void;

/** The comparison is in the form, and the map beside it. */
export const BeforeContext = createContext<[Before | null, SetBefore]>([null, () => {}]);
export const useBefore = () => useContext(BeforeContext)[0];
