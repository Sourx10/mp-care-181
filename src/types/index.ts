export type ComplaintStatus =
  | 'Open'
  | 'Clustered'
  | 'Fixed_Pending_Verify'
  | 'Verified_Closed';

export type UrgencyLevel = 'Critical' | 'High' | 'Medium';

export type OfficerFeedback = 'Helpful' | 'Not Accurate';

export interface Complaint {
  id: string;
  created_at: string;
  citizen_name: string;
  district: string;
  ward_area: string;
  department: string;
  description: string;
  status: ComplaintStatus;
  latitude: number | null;
  longitude: number | null;
  proof_image_url: string | null;
  ai_verification_note: string | null;
  citizen_verified_count: number;
  cluster_id: string | null;
}

export interface RootCauseCluster {
  id: string;
  created_at: string;
  district: string;
  ward_area: string;
  department: string;
  complaint_count: number;
  pattern_summary: string;
  root_cause: string;
  preventive_action: string;
  urgency_level: UrgencyLevel;
  officer_feedback: OfficerFeedback | null;
}

export type ClusterAnalysisResult = Pick<
  RootCauseCluster,
  'pattern_summary' | 'root_cause' | 'preventive_action' | 'urgency_level'
>;
