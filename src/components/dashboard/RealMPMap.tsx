'use client';

import { useEffect } from 'react';
import L from 'leaflet';
import {
  MapContainer,
  Marker,
  Popup,
  TileLayer,
  useMap,
} from 'react-leaflet';
import type { Complaint, RootCauseCluster } from '@/types';

type DistrictFilter = 'All' | 'Bhopal' | 'Indore' | 'Gwalior' | 'Jabalpur';

interface RealMPMapProps {
  complaints: Complaint[];
  clusters: RootCauseCluster[];
  selectedDistrict: DistrictFilter;
}

const DISTRICT_CENTERS: Record<DistrictFilter, [number, number]> = {
  All: [23.4733, 77.9479],
  Bhopal: [23.2313, 77.4326],
  Indore: [22.7533, 75.8937],
  Gwalior: [26.2124, 78.1772],
  Jabalpur: [23.1686, 79.9339],
};

function complaintIcon(status: Complaint['status']) {
  const colorClass =
    status === 'Verified_Closed'
      ? 'is-verified'
      : status === 'Fixed_Pending_Verify'
        ? 'is-pending'
        : status === 'Clustered'
          ? 'is-clustered'
          : 'is-open';

  return L.divIcon({
    className: 'real-map-marker',
    html: `<span class="real-map-pin ${colorClass}" aria-hidden="true"></span>`,
    iconSize: [28, 36],
    iconAnchor: [14, 34],
  });
}

function DistrictViewport({ district }: { district: DistrictFilter }) {
  const map = useMap();
  const [latitude, longitude] = DISTRICT_CENTERS[district];
  const zoom = district === 'All' ? 6 : 13;

  useEffect(() => {
    map.flyTo([latitude, longitude], zoom, { duration: 0.9 });
  }, [latitude, longitude, map, zoom]);

  return null;
}

export default function RealMPMap({
  complaints,
  clusters,
  selectedDistrict,
}: RealMPMapProps) {
  const center = DISTRICT_CENTERS[selectedDistrict];
  const visibleClusters = clusters.filter(
    (cluster) =>
      selectedDistrict === 'All' || cluster.district === selectedDistrict
  ).length;

  return (
    <div className="relative h-[360px] w-full overflow-hidden sm:h-[400px]">
      <MapContainer
        center={center}
        zoom={selectedDistrict === 'All' ? 6 : 13}
        scrollWheelZoom
        className="h-full w-full"
      >
        <DistrictViewport district={selectedDistrict} />
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          maxZoom={20}
        />
        {complaints.map((complaint) => {
          if (
            complaint.latitude === null ||
            complaint.longitude === null ||
            (selectedDistrict !== 'All' &&
              complaint.district !== selectedDistrict)
          ) {
            return null;
          }

          return (
            <Marker
              key={complaint.id}
              position={[complaint.latitude, complaint.longitude]}
              icon={complaintIcon(complaint.status)}
            >
              <Popup>
                <div className="min-w-44 space-y-1 text-xs">
                  <p className="font-mono font-bold text-slate-500">
                    MP181-{complaint.id.slice(0, 6).toUpperCase()}
                  </p>
                  <p className="font-bold text-slate-900">
                    {complaint.ward_area}, {complaint.district}
                  </p>
                  <p className="text-blue-700">{complaint.department}</p>
                  <p className="text-slate-600">
                    Status: {complaint.status.replace(/_/g, ' ')}
                  </p>
                </div>
              </Popup>
            </Marker>
          );
        })}
      </MapContainer>
      <div className="pointer-events-none absolute bottom-3 left-3 z-[1000] flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-slate-200 bg-white/95 px-3 py-2 text-[10px] font-medium text-slate-700 shadow-sm dark:border-slate-700 dark:bg-slate-900/95 dark:text-slate-200">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-blue-600" /> Open
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-red-600" /> Clustered
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-amber-500" /> Pending audit
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full bg-emerald-600" /> Verified
        </span>
        <span className="border-l border-slate-300 pl-3 dark:border-slate-700">
          {visibleClusters} cluster(s)
        </span>
      </div>
    </div>
  );
}
