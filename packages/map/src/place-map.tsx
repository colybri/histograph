import { Marker } from 'maplibre-gl';
import { useEffect, useRef } from 'react';
import { PROPOSAL_COLOUR } from './border-map.tsx';
import { type MapProps, useHistoryMap } from './use-history-map.ts';

/** Longitude and latitude, in degrees. */
export type Place = [longitude: number, latitude: number];

interface Props extends MapProps {
  place: Place | null;
  /** What pressing the map does. */
  tool: 'choose' | 'place';
  onChoose: (city: { slug: string; name: string }) => void;
  onPlace: (place: Place) => void;
}

/** The map of a year, to say where a city is. */
export function PlaceMap(props: Props) {
  const { place, tool, onChoose } = props;
  const latest = useRef(props);
  latest.current = props;
  /** Where the last press put the city, which is already in view. */
  const pressed = useRef<Place>(null);
  const [container, map] = useHistoryMap({
    ...props,
    onSelectCity: (city) => {
      if (tool === 'choose') onChoose(city);
    },
  });

  useEffect(() => {
    map?.engine.on('click', ({ lngLat }) => {
      const { tool, onPlace } = latest.current;
      if (tool !== 'place') return;
      const { lng, lat } = lngLat.wrap();
      // About ten metres.
      pressed.current = [Number(lng.toFixed(4)), Number(lat.toFixed(4))];
      onPlace(pressed.current);
    });
  }, [map]);

  const [longitude, latitude] = place ?? [];
  useEffect(() => {
    if (!map || longitude === undefined || latitude === undefined) return;
    const marker = new Marker({ color: PROPOSAL_COLOUR })
      .setLngLat([longitude, latitude])
      .addTo(map.engine);
    const [x, y] = pressed.current ?? [];
    if (x !== longitude || y !== latitude) {
      map.engine.easeTo({
        center: [longitude, latitude],
        zoom: Math.max(map.engine.getZoom(), 5),
      });
    }
    return () => void marker.remove();
  }, [map, longitude, latitude]);

  return <div className="editor-map" ref={container} data-ready={Boolean(map)} />;
}
