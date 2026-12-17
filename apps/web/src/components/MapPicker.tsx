import { useEffect } from 'react';
import { CircleMarker, MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import { useTranslation } from 'react-i18next';
import { Button } from './ui';

export interface Point {
  lat: number;
  lng: number;
}

const MOROCCO_CENTER: Point = { lat: 33.5731, lng: -7.5898 };

function ClickHandler({ onPick }: { onPick: (p: Point) => void }) {
  useMapEvents({ click: (e) => onPick({ lat: +e.latlng.lat.toFixed(6), lng: +e.latlng.lng.toFixed(6) }) });
  return null;
}

function Recenter({ point }: { point: Point | null }) {
  const map = useMap();
  useEffect(() => {
    if (point) map.setView([point.lat, point.lng], Math.max(map.getZoom(), 13));
  }, [point, map]);
  return null;
}

/** Click on the map (or use the browser location) to choose a point. */
export function MapPicker({ value, onChange }: { value: Point | null; onChange: (p: Point) => void }) {
  const { t } = useTranslation();
  const locate = () =>
    navigator.geolocation?.getCurrentPosition((pos) =>
      onChange({ lat: +pos.coords.latitude.toFixed(6), lng: +pos.coords.longitude.toFixed(6) })
    );
  return (
    <div className="flex flex-col gap-2">
      <div className="h-64 overflow-hidden rounded-lg border border-slate-300" dir="ltr">
        <MapContainer
          center={value ?? MOROCCO_CENTER}
          zoom={value ? 13 : 6}
          className="h-full w-full"
          scrollWheelZoom
        >
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <ClickHandler onPick={onChange} />
          <Recenter point={value} />
          {value && (
            <CircleMarker center={value} radius={9} pathOptions={{ color: '#b91c1c', fillOpacity: 0.7 }} />
          )}
        </MapContainer>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
        <span>{value ? `${value.lat}, ${value.lng}` : t('profile.mapHint')}</span>
        <Button type="button" variant="secondary" size="sm" onClick={locate}>
          {t('profile.locate')}
        </Button>
      </div>
    </div>
  );
}
