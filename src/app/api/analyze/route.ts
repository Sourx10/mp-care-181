import { NextResponse } from 'next/server';
import { analyzeComplaintsCluster } from '@/lib/gemini';
import { supabase } from '@/lib/supabase';
import type {
  ClusterAnalysisResult,
  Complaint,
  RootCauseCluster,
} from '@/types';

export const dynamic = 'force-dynamic';

interface ComplaintGroup {
  district: string;
  ward_area: string;
  department: string;
  complaints: Complaint[];
}

interface FallbackTemplate {
  keywords: string[];
  build: (group: ComplaintGroup) => ClusterAnalysisResult;
}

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

function buildFallbackAnalysis(group: ComplaintGroup): ClusterAnalysisResult {
  const combinedText = `${group.department} ${group.complaints
    .map((c) => c.description)
    .join(' ')}`.toLowerCase();

  const matched = FALLBACK_TEMPLATES.find((template) =>
    template.keywords.some((kw) => combinedText.includes(kw))
  );

  if (matched) {
    return matched.build(group);
  }

  return {
    pattern_summary: `${group.complaints.length} recurring ${group.department} complaints reported across ${group.ward_area}, ${group.district}.`,
    root_cause:
      'Localized service disruption and deferred preventive maintenance in the affected ward zone.',
    preventive_action:
      'Dispatch a ward inspection team to resolve the immediate issue and schedule routine preventive checks.',
    urgency_level: 'Medium',
  };
}

function groupComplaints(complaints: Complaint[]): ComplaintGroup[] {
  const groups = new Map<string, ComplaintGroup>();

  for (const complaint of complaints) {
    const district = complaint.district.trim();
    const ward_area = complaint.ward_area.trim();
    const department = complaint.department.trim();
    const key = JSON.stringify([district, ward_area, department]);

    const existing = groups.get(key);
    if (existing) {
      existing.complaints.push(complaint);
    } else {
      groups.set(key, {
        district,
        ward_area,
        department,
        complaints: [complaint],
      });
    }
  }

  return Array.from(groups.values());
}

/**
 * Groups open complaints by district, ward area, and department, analyzes
 * recurring clusters (>= 2 complaints) with Gemini 2.5 Flash (falling back
 * cleanly on API/rate-limit errors), persists clusters, and updates complaints.
 */
export async function POST() {
  try {
    const { data: openComplaints, error: fetchError } = await supabase
      .from('complaints')
      .select('*')
      .eq('status', 'Open');

    if (fetchError) {
      return NextResponse.json(
        {
          success: false,
          error: `Failed to fetch open complaints: ${fetchError.message}`,
        },
        { status: 500 }
      );
    }

    const complaints = (openComplaints ?? []) as Complaint[];
    const recurringGroups = groupComplaints(complaints).filter(
      (group) => group.complaints.length >= 2
    );

    if (recurringGroups.length === 0) {
      return NextResponse.json({
        success: true,
        clustersCreated: 0,
        complaintsClustered: 0,
        usedFallback: false,
        clusters: [],
      });
    }

    const createdClusters: RootCauseCluster[] = [];
    let complaintsClustered = 0;
    let usedFallback = false;

    for (const group of recurringGroups) {
      const complaintsText = group.complaints
        .map((c, idx) => `${idx + 1}. [${c.citizen_name}] ${c.description}`)
        .join('\n');

      let analysis: ClusterAnalysisResult;
      try {
        analysis = await analyzeComplaintsCluster(complaintsText);
      } catch (aiError) {
        console.warn(
          `Gemini analysis failed for ${group.district} / ${group.ward_area} (${group.department}); using fallback:`,
          aiError
        );
        analysis = buildFallbackAnalysis(group);
        usedFallback = true;
      }

      const { data: insertedCluster, error: clusterError } = await supabase
        .from('root_cause_clusters')
        .insert({
          district: group.district,
          ward_area: group.ward_area,
          department: group.department,
          complaint_count: group.complaints.length,
          pattern_summary: analysis.pattern_summary,
          root_cause: analysis.root_cause,
          preventive_action: analysis.preventive_action,
          urgency_level: analysis.urgency_level,
          officer_feedback: null,
        })
        .select()
        .single();

      if (clusterError || !insertedCluster) {
        return NextResponse.json(
          {
            success: false,
            error: `Failed to save cluster: ${
              clusterError?.message ?? 'Unknown insert error'
            }`,
          },
          { status: 500 }
        );
      }

      const cluster = insertedCluster as RootCauseCluster;
      const complaintIds = group.complaints.map((c) => c.id);

      const { error: updateError } = await supabase
        .from('complaints')
        .update({
          status: 'Clustered',
          cluster_id: cluster.id,
        })
        .in('id', complaintIds);

      if (updateError) {
        return NextResponse.json(
          {
            success: false,
            error: `Cluster saved but failed to update complaints: ${updateError.message}`,
          },
          { status: 500 }
        );
      }

      createdClusters.push(cluster);
      complaintsClustered += complaintIds.length;
    }

    return NextResponse.json({
      success: true,
      clustersCreated: createdClusters.length,
      complaintsClustered,
      usedFallback,
      clusters: createdClusters,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Unexpected error during cluster analysis.';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
