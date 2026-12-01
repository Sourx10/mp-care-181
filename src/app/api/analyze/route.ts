import { NextResponse } from 'next/server';
import { analyzeComplaintsCluster } from '@/lib/gemini';
import { buildFallbackAnalysis, groupComplaints } from '@/lib/clustering';
import {
  readJsonBody,
  sanitizeInputText,
  validateEmptyObjectBody,
} from '@/lib/api-validation';
import { maskPII } from '@/lib/privacy';
import { supabase } from '@/lib/supabase';
import type {
  ClusterAnalysisResult,
  Complaint,
  RootCauseCluster,
} from '@/types';

export const dynamic = 'force-dynamic';

/**
 * Groups open complaints by district, ward area, and department, analyzes
 * recurring clusters (>= 2 complaints) with Gemini 2.5 Flash (falling back
 * cleanly on API/rate-limit errors), persists clusters, and updates complaints.
 */
export async function POST(request: Request) {
  const parsedBody = await readJsonBody(request, 1024);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { success: false, error: parsedBody.error },
      { status: parsedBody.status }
    );
  }

  const bodyError = validateEmptyObjectBody(parsedBody.value);
  if (bodyError) {
    return NextResponse.json(
      { success: false, error: bodyError },
      { status: 400 }
    );
  }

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
        .map(
          (complaint, index) =>
            `${index + 1}. ${maskPII(sanitizeInputText(complaint.description, 2000))}`
        )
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
