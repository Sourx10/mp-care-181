'use client';

import { useEffect } from 'react';
import L from 'leaflet';
import {
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet';

export interface MapLocation {
  lat: number;
  lng: number;
}

interface CitizenLocationMapProps {
  district: string;
  position: MapLocation | null;
  interactive?: boolean;
  onLocationSelect?: (position: MapLocation) => void;
  heightClass?: string;
}

const DISTRICT_CENTERS: Record<string, MapLocation> = {
  Bhopal: { lat: 23.2332, lng: 77.4343 },
  Indore: { lat: 22.7533, lng: 75.8937 },
  Gwalior: { lat: 26.2124, lng: 78.1772 },
  Jabalpur: { lat: 23.1645, lng: 79.9278 },
};

const LOCATION_PIN = L.divIcon({
  className: 'mp-location-marker',
  html: '<span class="mp-map-pin" aria-hidden="true"></span>',
  iconSize: [28, 36],
  iconAnchor: [14, 34],
});

function MapEvents({
  interactive,
  onLocationSelect,
}: Pick<CitizenLocationMapProps, 'interactive' | 'onLocationSelect'>) {
  useMapEvents(
    interactive && onLocationSelect
      ? {
          click(event) {
            onLocationSelect({
              lat: Number(event.latlng.lat.toFixed(6)),
              lng: Number(event.latlng.lng.toFixed(6)),
            });
          },
        }
      : {}
  );
  return null;
}

function MapViewport({ center, zoom }: { center: MapLocation; zoom: number }) {
  const map = useMap();

  useEffect(() => {
    map.flyTo([center.lat, center.lng], zoom, { duration: 0.8 });
  }, [center.lat, center.lng, map, zoom]);

  return null;
}

export default function CitizenLocationMap({
  district,
  position,
  interactive = false,
  onLocationSelect,
  heightClass = 'h-56',
}: CitizenLocationMapProps) {
  const districtCenter = DISTRICT_CENTERS[district] ?? DISTRICT_CENTERS.Bhopal;
  const center = position ?? districtCenter;
  const zoom = interactive ? (position ? 15 : 12) : 15;

  return (
    <div className={`relative z-0 w-full overflow-hidden rounded-xl ${heightClass}`}>
      <MapContainer
        center={[center.lat, center.lng]}
        zoom={zoom}
        scrollWheelZoom={interactive}
        dragging={interactive}
        doubleClickZoom={interactive}
        zoomControl={interactive}
        className="h-full w-full"
      >
        <MapViewport center={center} zoom={zoom} />
        <MapEvents
          interactive={interactive}
          onLocationSelect={onLocationSelect}
        />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={20}
        />
        {position && (
          <Marker
            position={[position.lat, position.lng]}
            icon={LOCATION_PIN}
            keyboard={interactive}
          >
            <Popup>
              <strong>{district}</strong>
              <br />
              {position.lat.toFixed(6)}, {position.lng.toFixed(6)}
            </Popup>
          </Marker>
        )}
      </MapContainer>
    </div>
  );
}
