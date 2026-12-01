import type {
  ClusterAnalysisResult,
  Complaint,
  UrgencyLevel,
} from '@/types';

export interface ComplaintGroup {
  district: string;
  ward_area: string;
  department: string;
  complaints: Complaint[];
}

interface FallbackTemplate {
  keywords: string[];
  build: (group: ComplaintGroup) => ClusterAnalysisResult;
}

export const CLUSTER_TEMPORAL_WINDOW_MS = 30 * 24 * 60 * 60 * 1000;

const FALLBACK_TEMPLATES: FallbackTemplate[] = [
  {
    keywords: ['electric', 'voltage', 'transformer', 'light'],
    build: (group) => ({
      pattern_summary: `${group.complaints.length} citizens in ${group.ward_area}, ${group.district} reported repeated voltage fluctuations, transformer sparking, and street light outages.`,
      root_cause:
        'Overloaded distribution transformer and degraded feeder/street-light switching equipment unable to handle peak ward load.',
      preventive_action:
        'Inspect transformer load balance immediately, replace damaged fuses/insulators, and audit feeder & street-light relay timers.',
      urgency_level: 'Critical',
    }),
  },
  {
    keywords: ['water', 'tap', 'pani', 'pressure', 'pipeline'],
    build: (group) => ({
      pattern_summary: `${group.complaints.length} residents in ${group.ward_area}, ${group.district} reported muddy, foul-smelling tap water and severely low supply pressure.`,
      root_cause:
        'Cracked distribution pipeline allowing subsoil/drainage ingress alongside pressure drop in the local supply main.',
      preventive_action:
        'Perform immediate line-pressure and chlorine/turbidity testing, isolate and repair leaking pipeline joints, and flush affected ward lines.',
      urgency_level: 'High',
    }),
  },
  {
    keywords: ['road', 'pothole', 'gaddh', 'traffic', 'accident'],
    build: (group) => ({
      pattern_summary: `${group.complaints.length} complaints in ${group.ward_area}, ${group.district} cite deep potholes and damaged road surfaces causing skids and accident hazards.`,
      root_cause:
        'Sub-base erosion from water stagnation and delayed post-monsoon road resurfacing along high-traffic stretches.',
      preventive_action:
        'Deploy emergency cold-mix pothole patching with reflective warning signage and schedule full asphalt resurfacing with proper roadside drainage.',
      urgency_level: 'Critical',
    }),
  },
  {
    keywords: ['sanitation', 'garbage', 'kachra', 'dustbin', 'nali', 'drain'],
    build: (group) => ({
      pattern_summary: `${group.complaints.length} reports in ${group.ward_area}, ${group.district} highlight overflowing garbage bins, missed waste pickups, and choked drains.`,
      root_cause:
        'Irregular door-to-door/bin collection schedules combined with uncleaned open storm drains causing waste accumulation.',
      preventive_action:
        'Increase waste-compactor dispatch frequency for the ward, clear blocked roadside drains, and enforce daily supervisor route sign-offs.',
      urgency_level: 'High',
    }),
  },
];

function normalizedLabel(value: string): { display: string; key: string } {
  const display = value
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return {
    display,
    key: display.toLocaleLowerCase('en-IN').replace(/\s*\/\s*/g, '/'),
  };
}

export function groupComplaints(
  complaints: Complaint[],
  temporalWindowMs = CLUSTER_TEMPORAL_WINDOW_MS
): ComplaintGroup[] {
  const spatialGroups = new Map<string, ComplaintGroup>();

  for (const complaint of complaints) {
    const district = normalizedLabel(complaint.district);
    const ward = normalizedLabel(complaint.ward_area);
    const department = normalizedLabel(complaint.department);
    if (!district.key || !ward.key || !department.key) continue;

    const key = JSON.stringify([district.key, ward.key, department.key]);
    const group = spatialGroups.get(key);
    if (group) {
      group.complaints.push(complaint);
    } else {
      spatialGroups.set(key, {
        district: district.display,
        ward_area: ward.display,
        department: department.display,
        complaints: [complaint],
      });
    }
  }

  const episodes: ComplaintGroup[] = [];
  for (const spatialGroup of spatialGroups.values()) {
    const datedComplaints = spatialGroup.complaints
      .map((complaint) => ({
        complaint,
        createdAt: new Date(complaint.created_at).getTime(),
      }))
      .filter(({ createdAt }) => Number.isFinite(createdAt))
      .sort((left, right) => left.createdAt - right.createdAt);

    let episode: Complaint[] = [];
    let episodeStart = Number.NaN;
    const flushEpisode = () => {
      if (episode.length > 0) {
        episodes.push({ ...spatialGroup, complaints: episode });
      }
      episode = [];
    };

    for (const item of datedComplaints) {
      if (
        episode.length > 0 &&
        item.createdAt - episodeStart > temporalWindowMs
      ) {
        flushEpisode();
      }
      if (episode.length === 0) episodeStart = item.createdAt;
      episode.push(item.complaint);
    }
    flushEpisode();
  }

  return episodes;
}

export function buildFallbackAnalysis(
  group: ComplaintGroup
): ClusterAnalysisResult {
  const combinedText = `${group.department} ${group.complaints
    .map((complaint) => complaint.description)
    .join(' ')}`.toLowerCase();

  const matched = FALLBACK_TEMPLATES.find((template) =>
    template.keywords.some((keyword) => combinedText.includes(keyword))
  );
  if (matched) return matched.build(group);

  return {
    pattern_summary: `${group.complaints.length} recurring ${group.department} complaints reported across ${group.ward_area}, ${group.district}.`,
    root_cause:
      'Localized service disruption and deferred preventive maintenance in the affected ward zone.',
    preventive_action:
      'Dispatch a ward inspection team to resolve the immediate issue and schedule routine preventive checks.',
    urgency_level: 'Medium' satisfies UrgencyLevel,
  };
}
