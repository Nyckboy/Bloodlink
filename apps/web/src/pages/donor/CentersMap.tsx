import { CircleMarker, MapContainer, Popup, TileLayer } from 'react-leaflet';
import { useTranslation } from 'react-i18next';
import { api, PublicCenter } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Card, Empty, ErrorBox, PageTitle, Spinner } from '../../components/ui';

const MOROCCO = { lat: 32.3, lng: -6.8 };
const directions = (c: PublicCenter) => `https://www.openstreetmap.org/directions?to=${c.lat}%2C${c.lng}`;

/** Verified donation centres (shortage invitations link here). */
export function CentersMap() {
  const { t } = useTranslation();
  const centers = useAsync(() => api<PublicCenter[]>('/centers/directory'));

  if (centers.error) return <ErrorBox error={centers.error} onRetry={centers.reload} />;
  if (centers.loading && !centers.data) return <Spinner />;
  const list = centers.data!;

  return (
    <>
      <PageTitle title={t('centers.title')} subtitle={t('centers.subtitle')} />
      {list.length === 0 ? (
        <Empty>{t('centers.empty')}</Empty>
      ) : (
        <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
          <div className="h-[28rem] overflow-hidden rounded-xl border border-slate-200" dir="ltr">
            <MapContainer center={MOROCCO} zoom={6} className="h-full w-full" scrollWheelZoom>
              <TileLayer
                attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
                url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
              />
              {list.map((c) => (
                <CircleMarker
                  key={c.id}
                  center={[c.lat, c.lng]}
                  radius={9}
                  pathOptions={{ color: '#b91c1c', fillColor: '#dc2626', fillOpacity: 0.8 }}
                >
                  <Popup>
                    <strong>{c.name}</strong>
                    <br />
                    {c.address}
                  </Popup>
                </CircleMarker>
              ))}
            </MapContainer>
          </div>
          <div className="flex flex-col gap-3">
            {list.map((c) => (
              <Card key={c.id}>
                <h2 className="font-semibold">{c.name}</h2>
                <p className="text-sm text-slate-600">
                  {c.address}, {c.city}
                </p>
                {c.openingHours && (
                  <p className="text-sm text-slate-600">
                    {t('centers.hours')} : {c.openingHours}
                  </p>
                )}
                <div className="mt-2 flex gap-3 text-sm">
                  {c.phone && (
                    <a dir="ltr" className="underline" href={`tel:${c.phone.replace(/\s/g, '')}`}>
                      {c.phone}
                    </a>
                  )}
                  <a
                    className="font-medium text-primary underline"
                    target="_blank"
                    rel="noreferrer"
                    href={directions(c)}
                  >
                    {t('donor.directions')}
                  </a>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
