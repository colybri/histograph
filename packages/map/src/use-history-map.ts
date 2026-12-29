import 'maplibre-gl/dist/maplibre-gl.css';
import { type RefObject, useEffect, useRef, useState } from 'react';
import { type City, fetchManifest, type Territory } from './data.ts';
import { HistoryMap } from './history-map.ts';
import { readTheme, useTheme } from './theme.ts';
import { Timeline } from './timeline.ts';

export interface MapProps {
  tilesUrl: string;
  /** The map shows the states and the cities of this year. */
  year: number;
  onError: (error: unknown) => void;
}
interface Options extends MapProps {
  onSelect?: (territory: Territory) => void;
  onSelectCity?: (city: City) => void;
}

/** The map of a year in `container`, once it is there, to draw or to choose something on it. */
export function useHistoryMap(
  options: Options,
): [container: RefObject<HTMLDivElement | null>, map: HistoryMap | undefined] {
  const { tilesUrl, year } = options;
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<HistoryMap>();
  const latest = useRef(options);
  latest.current = options;

  useEffect(() => {
    let cancelled = false;
    let created: HistoryMap | undefined;
    (async () => {
      const manifest = await fetchManifest(tilesUrl);
      if (cancelled || !container.current) return;
      const { onSelectCity } = latest.current;
      created = await HistoryMap.create({
        container: container.current,
        tilesUrl,
        manifest,
        timeline: new Timeline(manifest.epochs),
        hash: false,
        theme: readTheme(),
        onSelect: (territory) => territory && latest.current.onSelect?.(territory),
        ...(onSelectCity && { onSelectCity: (city) => latest.current.onSelectCity?.(city) }),
      });
      if (cancelled) return created.remove();
      setMap(created);
    })().catch((error) => {
      if (!cancelled) latest.current.onError(error);
    });
    return () => {
      cancelled = true;
      created?.remove();
    };
  }, [tilesUrl]);

  useEffect(() => {
    map?.show(year).catch((error) => latest.current.onError(error));
  }, [map, year]);

  const theme = useTheme();
  useEffect(() => map?.setTheme(theme), [map, theme]);

  return [container, map];
}
