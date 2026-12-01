'use client';

import dynamic from 'next/dynamic';
import { useEffect, useMemo, useState } from 'react';
import Image from 'next/image';
import {
  motion,
  useMotionValue,
  useSpring,
  useTransform,
  type Variants,
} from 'framer-motion';
import {
  Activity,
  AlertTriangle,
  BrainCircuit,
  CheckCircle2,
  ClipboardList,
  Clock3,
  Database,
  FileCheck2,
  FileText,
  Loader2,
  MapPin,
  PhoneCall,
  Printer,
  Radio,
  Search,
  ShieldAlert,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Wrench,
  X,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type {
  Complaint,
  ComplaintStatus,
  OfficerFeedback,
  RootCauseCluster,
  UrgencyLevel,
} from '@/types';

const RealMPMap = dynamic(() => import('./RealMPMap'), {
  ssr: false,
  loading: () => (
    <div className="flex h-[360px] items-center justify-center bg-slate-100 text-sm text-slate-500 dark:bg-slate-950 dark:text-slate-400 sm:h-[400px]">
      Loading Madhya Pradesh street map...
    </div>
  ),
});

interface OfficerDashboardProps {
  complaints: Complaint[];
  clusters: RootCauseCluster[];
  loading: boolean;
  realtimeStatus: string;
  onRefresh: () => Promise<void>;
  onClusterFeedbackUpdated?: (
    clusterId: string,
    feedback: OfficerFeedback
  ) => void;
}

const DEPARTMENT_GROUPS = [
  { label: 'Electricity', matches: ['electric'] },
  { label: 'Water Supply', matches: ['water'] },
  { label: 'Municipal / Roads', matches: ['municipal', 'road'] },
  { label: 'Sanitation', matches: ['sanitation'] },
];
const DASHBOARD_REFERENCE_TIME = Date.now();

const staggerContainer: Variants = {
  hidden: { opacity: 0 },
  visible: { opacity: 1, transition: { staggerChildren: 0.075 } },
};

const staggerItem: Variants = {
  hidden: { opacity: 0, y: 14 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { type: 'spring', stiffness: 280, damping: 26 },
  },
};

function AnimatedCounter({ value }: { value: number }) {
  const rawValue = useMotionValue(0);
  const springValue = useSpring(rawValue, { stiffness: 100, damping: 24 });
  const formattedValue = useTransform(springValue, (latest) =>
    Math.round(latest).toLocaleString()
  );

  useEffect(() => {
    rawValue.set(value);
  }, [rawValue, value]);

  return <motion.span>{formattedValue}</motion.span>;
}

function Sparkline({ values }: { values: number[] }) {
  const maxValue = Math.max(1, ...values);
  const points = values
    .map((value, index) => {
      const x = (index / Math.max(1, values.length - 1)) * 100;
      const y = 28 - (value / maxValue) * 24;
      return `${x},${y}`;
    })
    .join(' ');

  return (
    <svg viewBox="0 0 100 32" className="h-8 w-24 text-indigo-600 dark:text-indigo-400" aria-hidden="true">
      <polyline
        points={points}
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.5"
      />
    </svg>
  );
}

function matchesDepartmentFilter(value: string, filter: string) {
  if (filter === 'All departments') return true;
  const group = DEPARTMENT_GROUPS.find((item) => item.label === filter);
  return group?.matches.some((match) => value.toLowerCase().includes(match)) ?? false;
}

type DistrictFilter = 'All' | 'Bhopal' | 'Indore' | 'Gwalior' | 'Jabalpur';

interface CityAnchor {
  name: Exclude<DistrictFilter, 'All'>;
  lat: number;
  lng: number;
}

const DISTRICTS: DistrictFilter[] = [
  'All',
  'Bhopal',
  'Indore',
  'Gwalior',
  'Jabalpur',
];

const MP_CITIES: CityAnchor[] = [
  { name: 'Gwalior', lat: 26.2124, lng: 78.1772 },
  { name: 'Bhopal', lat: 23.2332, lng: 77.4343 },
  { name: 'Indore', lat: 22.7533, lng: 75.8937 },
  { name: 'Jabalpur', lat: 23.1645, lng: 79.9278 },
];

function maskCitizenName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return 'C***';
  }
  return parts.map((part) => `${part[0]}***`).join(' ');
}

const URGENCY_STYLES: Record<
  UrgencyLevel,
  { badge: string; border: string; weight: number }
> = {
  Critical: {
    badge:
      'bg-red-500/15 text-red-700 border-red-500/30 dark:bg-red-500/20 dark:text-red-300 dark:border-red-500/40',
    border: 'border-l-4 border-l-red-500',
    weight: 3,
  },
  High: {
    badge:
      'bg-amber-500/15 text-amber-700 border-amber-500/30 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40',
    border: 'border-l-4 border-l-amber-500',
    weight: 2,
  },
  Medium: {
    badge:
      'bg-sky-500/15 text-sky-700 border-sky-500/30 dark:bg-sky-500/20 dark:text-sky-300 dark:border-sky-500/40',
    border: 'border-l-4 border-l-sky-500',
    weight: 1,
  },
};

const STATUS_BADGES: Record<
  ComplaintStatus,
  { label: string; classes: string }
> = {
  Open: {
    label: 'Open',
    classes:
      'bg-slate-200/80 text-slate-700 border-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700',
  },
  Clustered: {
    label: 'Clustered',
    classes:
      'bg-indigo-500/15 text-indigo-700 border-indigo-500/30 dark:bg-indigo-500/20 dark:text-indigo-300 dark:border-indigo-500/40',
  },
  Fixed_Pending_Verify: {
    label: 'Pending Citizen Verify',
    classes:
      'bg-amber-500/15 text-amber-700 border-amber-500/30 dark:bg-amber-500/20 dark:text-amber-300 dark:border-amber-500/40',
  },
  Verified_Closed: {
    label: 'Verified Closed',
    classes:
      'bg-emerald-500/15 text-emerald-700 border-emerald-500/30 dark:bg-emerald-500/20 dark:text-emerald-300 dark:border-emerald-500/40',
  },
};

/**
 * Officer Command Center displaying KPI metrics, Madhya Pradesh geospatial
 * complaint hotspots, Gemini AI root-cause cards with feedback controls, and
 * a live PII-masked grievance stream.
 */
export default function OfficerDashboard({
  complaints,
  clusters,
  loading,
  realtimeStatus,
  onRefresh,
  onClusterFeedbackUpdated,
}: OfficerDashboardProps) {
  const [selectedDistrict, setSelectedDistrict] =
    useState<DistrictFilter>('All');
  const [selectedDepartment, setSelectedDepartment] =
    useState('All departments');
  const [searchQuery, setSearchQuery] = useState('');
  const [seeding, setSeeding] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [feedbackSavingId, setFeedbackSavingId] = useState<string | null>(null);
  const [workOrderCluster, setWorkOrderCluster] =
    useState<RootCauseCluster | null>(null);
  const [callSimulationOpen, setCallSimulationOpen] = useState(false);
  const [callAnswered, setCallAnswered] = useState(false);
  const [banner, setBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  useEffect(() => {
    if (!banner) return;
    const timeoutId = window.setTimeout(() => setBanner(null), 5000);
    return () => window.clearTimeout(timeoutId);
  }, [banner]);

  const kpis = useMemo(() => {
    const now = DASHBOARD_REFERENCE_TIME;
    const sevenDays = 7 * 24 * 60 * 60 * 1000;
    const countInWindow = (records: { created_at: string }[], start: number, end: number) =>
      records.filter((record) => {
        const createdAt = new Date(record.created_at).getTime();
        return createdAt >= start && createdAt < end;
      }).length;
    const formatDelta = (current: number, previous: number) => {
      const difference = current - previous;
      return `${difference > 0 ? '+' : ''}${difference} vs prior 7d`;
    };
    const openOrClustered = complaints.filter(
      (c) => c.status === 'Open' || c.status === 'Clustered'
    ).length;
    const pendingVerify = complaints.filter(
      (c) => c.status === 'Fixed_Pending_Verify'
    ).length;
    const verifiedClosed = complaints.filter(
      (c) => c.status === 'Verified_Closed'
    ).length;
    const criticalClusters = clusters.filter(
      (cl) => cl.urgency_level === 'Critical'
    ).length;
    const recentComplaints = countInWindow(complaints, now - sevenDays, now);
    const previousComplaints = countInWindow(
      complaints,
      now - sevenDays * 2,
      now - sevenDays
    );
    const recentClusters = countInWindow(clusters, now - sevenDays, now);
    const previousClusters = countInWindow(
      clusters,
      now - sevenDays * 2,
      now - sevenDays
    );

    return {
      totalComplaints: complaints.length,
      complaintDelta: formatDelta(recentComplaints, previousComplaints),
      openOrClustered,
      totalClusters: clusters.length,
      clusterDelta: formatDelta(recentClusters, previousClusters),
      officerReviewedClusters: clusters.filter((cluster) => cluster.officer_feedback !== null).length,
      criticalClusters,
      pendingVerify,
      verifiedClosed,
      unverifiedClosed: complaints.filter(
        (complaint) =>
          complaint.status === 'Verified_Closed' &&
          complaint.citizen_verified_count === 0
      ).length,
    };
  }, [complaints, clusters]);

  const districtStats = useMemo(() => {
    return MP_CITIES.map((city) => {
      const cityComplaints = complaints.filter((c) => c.district === city.name);
      const cityClusters = clusters.filter((cl) => cl.district === city.name);

      return {
        ...city,
        total: cityComplaints.length,
        pendingVerification: cityComplaints.filter(
          (complaint) => complaint.status === 'Fixed_Pending_Verify'
        ).length,
        verifiedClosed: cityComplaints.filter(
          (complaint) => complaint.status === 'Verified_Closed'
        ).length,
        clusterCount: cityClusters.length,
      };
    });
  }, [complaints, clusters]);

  const departmentLoads = useMemo(() => {
    const loads = DEPARTMENT_GROUPS.map((departmentGroup) => {
      const departmentComplaints = complaints.filter((complaint) => {
        const matchesDepartment = departmentGroup.matches.some((match) =>
          complaint.department.toLowerCase().includes(match)
        );
        return (
          matchesDepartment &&
          (selectedDistrict === 'All' || complaint.district === selectedDistrict)
        );
      });
      const unresolved = departmentComplaints.filter(
        (complaint) => complaint.status !== 'Verified_Closed'
      ).length;
      return { ...departmentGroup, total: departmentComplaints.length, unresolved };
    });
    const maxUnresolved = Math.max(1, ...loads.map((load) => load.unresolved));
    return loads.map((load) => ({
      ...load,
      percentage: (load.unresolved / maxUnresolved) * 100,
      risk: load.unresolved >= 4 ? 'Elevated' : load.unresolved > 0 ? 'Watch' : 'Low',
    }));
  }, [complaints, selectedDistrict]);

  const districtSparklines = useMemo(
    () => ({
      complaints: districtStats.map((city) => city.total),
      clusters: districtStats.map((city) => city.clusterCount),
      pending: districtStats.map((city) => city.pendingVerification),
      verified: districtStats.map((city) => city.verifiedClosed),
    }),
    [districtStats]
  );

  const filteredClusters = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = clusters.filter((cluster) => {
      const matchesDistrict =
        selectedDistrict === 'All' || cluster.district === selectedDistrict;
      const matchesDepartment = matchesDepartmentFilter(
        cluster.department,
        selectedDepartment
      );
      const searchable = [
        cluster.ward_area,
        cluster.department,
        cluster.pattern_summary,
        cluster.root_cause,
        cluster.preventive_action,
      ]
        .join(' ')
        .toLowerCase();
      return (
        matchesDistrict &&
        matchesDepartment &&
        (!query || searchable.includes(query))
      );
    });

    return [...list].sort((a, b) => {
      const diff =
        URGENCY_STYLES[b.urgency_level].weight -
        URGENCY_STYLES[a.urgency_level].weight;
      if (diff !== 0) return diff;
      return (
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
      );
    });
  }, [clusters, searchQuery, selectedDepartment, selectedDistrict]);

  const filteredComplaints = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    const list = complaints.filter((complaint) => {
      const matchesDistrict =
        selectedDistrict === 'All' || complaint.district === selectedDistrict;
      const matchesDepartment = matchesDepartmentFilter(
        complaint.department,
        selectedDepartment
      );
      const searchable = [
        complaint.ward_area,
        complaint.department,
        complaint.description,
        complaint.id,
      ]
        .join(' ')
        .toLowerCase();
      return (
        matchesDistrict &&
        matchesDepartment &&
        (!query || searchable.includes(query))
      );
    });

    return [...list].sort(
      (a, b) =>
        new Date(b.created_at).getTime() - new Date(a.created_at).getTime()
    );
  }, [complaints, searchQuery, selectedDepartment, selectedDistrict]);

  async function handleSeedData() {
    setSeeding(true);
    setBanner(null);
    try {
      const res = await fetch('/api/seed', { method: 'POST' });
      const data = (await res.json()) as {
        success?: boolean;
        count?: number;
        error?: string;
      };
      if (!res.ok || !data.success) {
        throw new Error(data.error ?? 'Failed to seed demo data.');
      }
      await onRefresh();
      setBanner({
        type: 'success',
        message: `Loaded ${data.count ?? 0} realistic MP civic complaints across Bhopal, Indore, Gwalior & Jabalpur.`,
      });
    } catch (error) {
      setBanner({
        type: 'error',
        message:
          error instanceof Error ? error.message : 'Unable to load demo data.',
      });
    } finally {
      setSeeding(false);
    }
  }

  async function handleAnalyzeClusters() {
    setAnalyzing(true);
    setBanner(null);
    try {
      const res = await fetch('/api/analyze', { method: 'POST' });
      const data = (await res.json()) as {
        success?: boolean;
        clustersCreated?: number;
        complaintsClustered?: number;
        usedFallback?: boolean;
        error?: string;
      };
      if (!res.ok || !data.success) {
        throw new Error(data.error ?? 'Failed to run root-cause engine.');
      }
      await onRefresh();
      if ((data.clustersCreated ?? 0) === 0) {
        setBanner({
          type: 'success',
          message:
            'No new open complaint clusters (>= 2 matching issues) found to analyze.',
        });
      } else {
        setBanner({
          type: 'success',
          message: `Generated ${data.clustersCreated} AI root-cause cluster(s) covering ${data.complaintsClustered} complaints${
            data.usedFallback ? ' (fallback intelligence active)' : ''
          }.`,
        });
      }
    } catch (error) {
      setBanner({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'Unable to run AI root-cause analysis.',
      });
    } finally {
      setAnalyzing(false);
    }
  }

  async function handleFeedback(clusterId: string, feedback: OfficerFeedback) {
    setFeedbackSavingId(clusterId);
    try {
      const { error } = await supabase
        .from('root_cause_clusters')
        .update({ officer_feedback: feedback })
        .eq('id', clusterId);

      if (error) {
        throw new Error(error.message);
      }
      onClusterFeedbackUpdated?.(clusterId, feedback);
      setBanner({
        type: 'success',
        message: `Saved officer review (${feedback}) to audit log.`,
      });
    } catch (error) {
      setBanner({
        type: 'error',
        message:
          error instanceof Error
            ? `Failed to save feedback: ${error.message}`
            : 'Failed to save officer feedback.',
      });
    } finally {
      setFeedbackSavingId(null);
    }
  }

  return (
      <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header Control Bar */}
      <div className="relative isolate flex flex-col gap-5 overflow-hidden rounded-2xl border border-slate-200 bg-white/90 p-5 shadow-sm backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/90 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold uppercase tracking-wider text-indigo-700 dark:text-indigo-300">
            <Radio className="h-3.5 w-3.5" />
            Government of Madhya Pradesh · CM Helpline 181
            <span className={`rounded-full px-2 py-0.5 text-[10px] normal-case tracking-normal ${realtimeStatus === 'SUBSCRIBED' ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300'}`}>
              {realtimeStatus === 'SUBSCRIBED' ? '● Supabase Realtime Synced' : `● Realtime ${realtimeStatus.toLowerCase()}`}
            </span>
          </div>
          <h2 className="font-heading mt-1 text-xl font-bold text-slate-900 dark:text-white sm:text-2xl">
            Officer Command Center
          </h2>
          <p className="mt-0.5 text-sm text-slate-600 dark:text-slate-400">
            Detect systemic root causes across CM Helpline 181 complaints and
            verify field resolutions.
          </p>
          <div className="mt-4 grid max-w-3xl grid-cols-1 gap-2 sm:grid-cols-[minmax(0,1fr)_220px]">
            <label className="relative block">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder="Search ward, department, docket or symptom"
                aria-label="Search grievances and root-cause clusters"
                className="h-10 w-full rounded-lg border border-slate-300 bg-white pr-3 pl-9 text-sm text-slate-900 outline-none placeholder:text-slate-400 focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-white"
              />
            </label>
            <select
              value={selectedDepartment}
              onChange={(event) => setSelectedDepartment(event.target.value)}
              aria-label="Filter by department"
              className="h-10 rounded-lg border border-slate-300 bg-white px-3 text-sm text-slate-800 outline-none focus:border-indigo-600 focus:ring-2 focus:ring-indigo-600/15 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200"
            >
              <option>All departments</option>
              {DEPARTMENT_GROUPS.map((departmentGroup) => (
                <option key={departmentGroup.label}>{departmentGroup.label}</option>
              ))}
            </select>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setCallAnswered(false);
              setCallSimulationOpen(true);
              setBanner({ type: 'success', message: '181 training call simulation started. No call was placed.' });
            }}
            className="inline-flex items-center gap-2 rounded-lg border border-emerald-700 bg-white px-3 py-2.5 text-sm font-semibold text-emerald-800 transition hover:bg-emerald-50 dark:border-emerald-500 dark:bg-slate-900 dark:text-emerald-300 dark:hover:bg-emerald-950/40"
          >
            <PhoneCall className="h-4 w-4" />
            Simulate Live 181 Call
          </button>
          <button
            type="button"
            onClick={handleSeedData}
            disabled={seeding || analyzing}
            className="inline-flex items-center gap-2 rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm font-semibold text-slate-800 shadow-xs transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-60 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 dark:hover:bg-slate-700"
          >
            {seeding ? (
              <Loader2 className="h-4 w-4 animate-spin text-indigo-500" />
            ) : (
              <Database className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
            )}
            {seeding ? 'Loading Demo Data...' : 'Load MP Demo Data'}
          </button>

          <button
            type="button"
            onClick={handleAnalyzeClusters}
            disabled={analyzing || seeding}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-3 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-indigo-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {analyzing ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Sparkles className="h-4 w-4" />
            )}
            {analyzing
              ? 'Analyzing Clusters...'
              : '✨ Run AI Root-Cause Engine'}
          </button>
        </div>
        {(analyzing || callSimulationOpen) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[3px] overflow-hidden bg-indigo-100 dark:bg-slate-800" aria-hidden="true">
            <motion.div
              className="h-full w-1/3 bg-gradient-to-r from-orange-400 via-indigo-500 to-sky-400"
              animate={{ x: ['-110%', '310%'] }}
              transition={{ duration: 1.6, ease: 'linear', repeat: Infinity }}
            />
          </div>
        )}
      </div>

      {/* Feedback Banner / Toast */}
      {banner && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-5 left-5 z-[80] flex max-w-[min(90vw,28rem)] items-center justify-between gap-3 rounded-xl border px-4 py-3 text-sm font-medium shadow-lg ${
            banner.type === 'success'
              ? 'border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300'
              : 'border-red-500/30 bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-300'
          }`}
        >
          <div className="flex items-center gap-2">
            {banner.type === 'success' ? (
              <CheckCircle2 className="h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="h-4 w-4 shrink-0" />
            )}
            <span>{banner.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="text-xs font-semibold opacity-70 hover:opacity-100"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 4 KPI Summary Cards */}
      <motion.div variants={staggerContainer} initial="hidden" animate="visible" className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <motion.div variants={staggerItem} whileHover={{ y: -2 }} className="civic-card rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Total Grievances
            </span>
            <span className="mr-auto ml-2 rounded-full bg-slate-100 px-2 py-1 text-[9px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {kpis.complaintDelta}
            </span>
            <span className="rounded-lg bg-blue-500/10 p-2 text-blue-600 dark:text-blue-400">
              <ClipboardList className="h-4 w-4" />
            </span>
          </div>
          <p className="tabular-nums mt-3 text-3xl font-bold text-slate-900 dark:text-white">
            {loading ? '—' : <AnimatedCounter value={kpis.totalComplaints} />}
          </p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">{kpis.openOrClustered} active in queue</p>
            <Sparkline values={districtSparklines.complaints} />
          </div>
          <p className="mt-1 text-[10px] text-slate-400">By district · Bhopal to Jabalpur</p>
        </motion.div>

        <motion.div variants={staggerItem} whileHover={{ y: -2 }} className="civic-card rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Systemic Root Clusters
            </span>
            <span className="mr-auto ml-2 rounded-full bg-slate-100 px-2 py-1 text-[9px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {kpis.clusterDelta}
            </span>
            <span className="rounded-lg bg-indigo-500/10 p-2 text-indigo-600 dark:text-indigo-400">
              <BrainCircuit className="h-4 w-4" />
            </span>
          </div>
          <p className="tabular-nums mt-3 text-3xl font-bold text-slate-900 dark:text-white">
            {loading ? '—' : <AnimatedCounter value={kpis.totalClusters} />}
          </p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="text-xs text-red-700 dark:text-red-400">{kpis.criticalClusters} critical patterns</p>
            <Sparkline values={districtSparklines.clusters} />
          </div>
          <p className="mt-1 text-[10px] text-slate-400">
            {kpis.officerReviewedClusters} officer review(s) · AI confidence not returned
          </p>
        </motion.div>

        <motion.div variants={staggerItem} whileHover={{ y: -2 }} className="civic-card rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Pending Citizen Audits
            </span>
            <span className="mr-auto ml-2 rounded-full bg-amber-50 px-2 py-1 text-[9px] font-semibold text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
              Citizen response due
            </span>
            <span className="rounded-lg bg-amber-500/10 p-2 text-amber-600 dark:text-amber-400">
              <Clock3 className="h-4 w-4" />
            </span>
          </div>
          <p className="tabular-nums mt-3 text-3xl font-bold text-slate-900 dark:text-white">
            {loading ? '—' : <AnimatedCounter value={kpis.pendingVerify} />}
          </p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="text-xs text-slate-500 dark:text-slate-400">Awaiting citizen response</p>
            <Sparkline values={districtSparklines.pending} />
          </div>
          <p className="mt-1 text-[10px] text-slate-400">Current queue by district</p>
        </motion.div>

        <motion.div variants={staggerItem} whileHover={{ y: -2 }} className="civic-card rounded-xl border border-slate-200 bg-white p-4 shadow-xs dark:border-slate-800 dark:bg-slate-900">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Citizen Verified Closures
            </span>
            <span className={`mr-auto ml-2 rounded-full px-2 py-1 text-[9px] font-semibold ${kpis.unverifiedClosed === 0 ? 'bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300' : 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300'}`}>
              {kpis.unverifiedClosed === 0
                ? 'No verification gaps'
                : `${kpis.unverifiedClosed} audit gap(s)`}
            </span>
            <span className="rounded-lg bg-emerald-500/10 p-2 text-emerald-600 dark:text-emerald-400">
              <FileCheck2 className="h-4 w-4" />
            </span>
          </div>
          <p className="tabular-nums mt-3 text-3xl font-bold text-slate-900 dark:text-white">
            {loading ? '—' : <AnimatedCounter value={kpis.verifiedClosed} />}
          </p>
          <div className="mt-2 flex items-center justify-between gap-2">
            <p className="text-xs text-emerald-700 dark:text-emerald-400">Confirmed by citizens</p>
            <Sparkline values={districtSparklines.verified} />
          </div>
          <p className="mt-1 text-[10px] text-slate-400">Closure distribution · Recorded confirmations</p>
        </motion.div>
      </motion.div>

      {/* MP Geospatial Hotspot Visualizer + District Filter Tabs */}
      <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900">
        <div className="flex flex-col gap-3 border-b border-slate-200/80 pb-4 dark:border-slate-800 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <MapPin className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              MP Geospatial Hotspot Visualizer
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click any city pin or district tab to filter root-cause clusters
              and live complaints.
            </p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {DISTRICTS.map((district) => {
              const count =
                district === 'All'
                  ? complaints.length
                  : complaints.filter((c) => c.district === district).length;
              const active = selectedDistrict === district;
              return (
                <button
                  key={district}
                  type="button"
                  onClick={() => setSelectedDistrict(district)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                    active
                      ? 'bg-indigo-50 text-indigo-700 shadow-xs ring-1 ring-indigo-200 dark:bg-indigo-500/15 dark:text-indigo-300 dark:ring-indigo-500/30'
                      : 'bg-slate-100 text-slate-700 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                  }`}
                >
                  <span>{district === 'All' ? 'All MP' : district}</span>
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-slate-200 text-slate-600 dark:bg-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-5 lg:grid-cols-3">
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900 lg:col-span-2">
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 px-4 py-2.5 text-xs dark:border-slate-800">
              <span className="font-semibold text-slate-800 dark:text-slate-200">
                Madhya Pradesh · Street map
              </span>
              <span className="text-[10px] text-slate-500 dark:text-slate-400">
                OpenStreetMap standard tiles
              </span>
            </div>
            <RealMPMap
              complaints={complaints}
              clusters={clusters}
              selectedDistrict={selectedDistrict}
            />
          </div>

          <aside className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 dark:border-slate-800 dark:bg-slate-950/60">
            <div className="mb-4">
              <h4 className="text-sm font-bold text-slate-900 dark:text-white">
                Departmental Load
              </h4>
              <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                Open queue pressure for {selectedDistrict === 'All' ? 'All MP' : selectedDistrict}.
                SLA risk is a volume proxy; due-date timestamps are not available.
              </p>
            </div>
            <div className="space-y-4">
              {departmentLoads.map((load) => (
                <div key={load.label}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                      {load.label}
                    </span>
                    <span className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${load.risk === 'Elevated' ? 'bg-red-100 text-red-800 dark:bg-red-500/15 dark:text-red-300' : load.risk === 'Watch' ? 'bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300' : 'bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300'}`}>
                      {load.risk === 'Elevated' ? 'Elevated risk' : load.risk === 'Watch' ? 'Watch' : 'Low queue'}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
                    <span>{load.unresolved} unresolved · {load.total} total</span>
                    <span className="tabular-nums">{load.unresolved} open</span>
                  </div>
                  <div
                    role="progressbar"
                    aria-label={`${load.label} unresolved queue load`}
                    aria-valuemin={0}
                    aria-valuemax={100}
                    aria-valuenow={Math.round(load.percentage)}
                    className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
                  >
                    <motion.div
                      className={`h-full rounded-full ${load.risk === 'Elevated' ? 'bg-red-500' : load.risk === 'Watch' ? 'bg-amber-500' : 'bg-emerald-500'}`}
                      initial={{ width: 0 }}
                      animate={{ width: `${load.percentage}%` }}
                      transition={{ duration: 0.75, ease: 'easeOut' }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </aside>
        </div>
      </section>

      {/* Main Split: AI Root-Cause Cards & Live Complaints Stream */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* AI Root-Cause & Preventive Action Cards */}
        <section className="space-y-4 lg:col-span-7">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <ShieldAlert className="h-4 w-4 text-indigo-600 dark:text-indigo-400" />
              AI Root-Cause & Preventive Action Intelligence
            </h3>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {filteredClusters.length} cluster(s)
            </span>
          </div>

          {filteredClusters.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-8 text-center dark:border-slate-700 dark:bg-slate-900/50">
              <BrainCircuit className="mx-auto h-8 w-8 text-slate-400" />
              <p className="mt-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
                No AI Root-Cause Clusters Yet
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Click &ldquo;Load MP Demo Data&rdquo; and then &ldquo;Run AI
                Root-Cause Engine&rdquo; to generate clusters.
              </p>
            </div>
          ) : (
            <motion.div
              key={`${selectedDistrict}-${selectedDepartment}-${searchQuery}`}
              className="space-y-4"
              variants={staggerContainer}
              initial="hidden"
              animate="visible"
            >
              {filteredClusters.map((cluster) => {
                const style = URGENCY_STYLES[cluster.urgency_level];
                const isSaving = feedbackSavingId === cluster.id;
                const evidence = complaints.filter(
                  (complaint) =>
                    complaint.cluster_id === cluster.id ||
                    (complaint.district === cluster.district &&
                      complaint.ward_area === cluster.ward_area &&
                      complaint.department === cluster.department)
                );
                return (
                  <motion.article
                    key={cluster.id}
                    variants={staggerItem}
                    whileHover={{ y: -2 }}
                    className={`civic-card rounded-xl border border-slate-200 bg-white p-5 shadow-xs dark:border-slate-800 dark:bg-slate-900 ${style.border}`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded-full border px-2.5 py-0.5 text-xs font-bold ${style.badge}`}
                          >
                            {cluster.urgency_level}
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                            {cluster.department}
                          </span>
                          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                            {cluster.complaint_count} linked complaints
                          </span>
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                            AI confidence not returned
                          </span>
                        </div>
                        <h4 className="mt-2 text-base font-bold text-slate-900 dark:text-white">
                          {cluster.district} · {cluster.ward_area}
                        </h4>
                      </div>
                      <button
                        type="button"
                        onClick={() => setWorkOrderCluster(cluster)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
                      >
                        <FileText className="h-3.5 w-3.5" />
                        Issue Official Work Order
                      </button>
                    </div>

                    <div className="mt-3 space-y-3 text-sm">
                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          1 · Recurring Pattern
                        </p>
                        <p className="mt-0.5 text-slate-700 dark:text-slate-200">
                          {cluster.pattern_summary}
                        </p>
                      </div>

                      <div>
                        <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          2 · Root Cause
                        </p>
                        <p className="mt-0.5 text-slate-700 dark:text-slate-200">
                          {cluster.root_cause}
                        </p>
                      </div>

                      <div className="rounded-xl border border-indigo-500/20 bg-indigo-50/70 p-3.5 dark:border-indigo-500/30 dark:bg-indigo-500/10">
                        <p className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-indigo-700 dark:text-indigo-300">
                          <Wrench className="h-3.5 w-3.5" />
                          3 · Preventive Action
                        </p>
                        <p className="mt-1 text-sm text-indigo-950 dark:text-indigo-100">
                          {cluster.preventive_action}
                        </p>
                      </div>
                    </div>

                    <details className="mt-3 rounded-lg border border-slate-200 bg-slate-50/70 px-3 py-2.5 text-sm dark:border-slate-800 dark:bg-slate-950/60">
                      <summary className="cursor-pointer text-xs font-semibold text-indigo-700 marker:text-indigo-600 dark:text-indigo-300">
                        View Extracted Symptom Evidence
                      </summary>
                      <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                        Source descriptions linked to this district, ward, and department; original wording is preserved.
                      </p>
                      {evidence.length > 0 ? (
                        <ul className="mt-2 space-y-2">
                          {evidence.slice(0, 4).map((complaint) => (
                            <li
                              key={complaint.id}
                              className="border-l-2 border-indigo-300 pl-2.5 text-xs leading-relaxed text-slate-700 dark:border-indigo-500 dark:text-slate-300"
                            >
                              {complaint.description}
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                          No linked complaint descriptions are available in the current data set.
                        </p>
                      )}
                    </details>

                    {/* Human-in-the-Loop Feedback */}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3 dark:border-slate-800">
                      <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                        Officer Validation (Human-in-the-Loop)
                      </span>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => handleFeedback(cluster.id, 'Helpful')}
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                            cluster.officer_feedback === 'Helpful'
                              ? 'border-emerald-500 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                          }`}
                        >
                          <ThumbsUp className="h-3.5 w-3.5" />
                          Helpful
                        </button>
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() =>
                            handleFeedback(cluster.id, 'Not Accurate')
                          }
                          className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold transition disabled:opacity-50 ${
                            cluster.officer_feedback === 'Not Accurate'
                              ? 'border-red-500 bg-red-500/15 text-red-700 dark:text-red-300'
                              : 'border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
                          }`}
                        >
                          <ThumbsDown className="h-3.5 w-3.5" />
                          Flag Review
                        </button>
                      </div>
                    </div>
                  </motion.article>
                );
              })}
            </motion.div>
          )}
        </section>

        {/* Live Complaints Stream */}
        <section className="space-y-4 lg:col-span-5">
          <div className="flex items-center justify-between">
            <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
              <Activity className="h-4 w-4 text-emerald-500" />
              Live Complaints Stream
            </h3>
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              {filteredComplaints.length} record(s) · PII Masked
            </span>
          </div>

          <div className="max-h-[760px] space-y-3 overflow-y-auto pr-1">
            {filteredComplaints.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 bg-white/70 p-8 text-center text-xs text-slate-500 dark:border-slate-700 dark:bg-slate-900/50 dark:text-slate-400">
                No complaints matching this district filter.
              </div>
            ) : (
              filteredComplaints.map((complaint) => {
                const badge = STATUS_BADGES[complaint.status];
                return (
                  <div
                    key={complaint.id}
                    className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-slate-900 dark:text-white">
                          {maskCitizenName(complaint.citizen_name)}
                        </p>
                        <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {complaint.district} · {complaint.ward_area} ·{' '}
                          {complaint.department}
                        </p>
                      </div>
                      <span
                        className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${badge.classes}`}
                      >
                        {badge.label}
                      </span>
                    </div>

                    <p className="mt-2.5 text-sm leading-relaxed text-slate-700 dark:text-slate-300">
                      {complaint.description}
                    </p>

                    {complaint.proof_image_url && (
                      <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                        <Image
                          src={complaint.proof_image_url}
                          alt={`Field verification proof for ${complaint.ward_area}`}
                          width={400}
                          height={220}
                          unoptimized
                          className="h-32 w-full object-cover"
                        />
                      </div>
                    )}

                    {complaint.ai_verification_note && (
                      <div className="mt-2.5 rounded-xl border border-emerald-500/25 bg-emerald-50/70 p-2.5 text-xs text-emerald-900 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200">
                        <span className="font-bold">AI Vision Audit: </span>
                        {complaint.ai_verification_note}
                      </div>
                    )}

                    <div className="mt-2.5 flex items-center justify-between text-[11px] text-slate-400">
                      <span>
                        {complaint.latitude !== null &&
                        complaint.longitude !== null
                          ? `${complaint.latitude.toFixed(4)}°N, ${complaint.longitude.toFixed(4)}°E`
                          : 'GPS pending'}
                      </span>
                      {complaint.citizen_verified_count > 0 && (
                        <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                          ✓ {complaint.citizen_verified_count} citizen verify
                        </span>
                      )}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </section>
      </div>

      {workOrderCluster && (
        <div
          className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget) setWorkOrderCluster(null);
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="work-order-title"
            className="work-order-print max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-slate-200 bg-white p-6 text-slate-900 shadow-2xl dark:border-slate-700 dark:bg-white dark:text-slate-900"
          >
            <div className="no-print mb-5 flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                Review, then print or save as PDF
              </p>
              <button
                type="button"
                aria-label="Close work order"
                onClick={() => setWorkOrderCluster(null)}
                className="rounded-lg p-2 text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <header className="border-b-2 border-slate-900 pb-4 text-center">
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-600">
                Government of Madhya Pradesh · CM Helpline 181
              </p>
              <h3 id="work-order-title" className="mt-2 text-xl font-black uppercase tracking-wide">
                Official Work Order
              </h3>
              <p className="mt-1 text-xs text-slate-600">
                Draft generated from grievance intelligence · Review and authorize before issue
              </p>
            </header>

            <div className="mt-5 grid grid-cols-2 gap-x-6 gap-y-4 text-sm">
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">Work Order Reference</p>
                <p className="mt-1 font-mono font-bold">MP181-WO-{workOrderCluster.id.slice(0, 8).toUpperCase()}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">Generated</p>
                <p className="mt-1 font-semibold">{new Date().toLocaleDateString('en-IN')}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">District / Ward</p>
                <p className="mt-1 font-semibold">{workOrderCluster.district} · {workOrderCluster.ward_area}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">Responsible Department</p>
                <p className="mt-1 font-semibold">{workOrderCluster.department}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">Priority / Linked Complaints</p>
                <p className="mt-1 font-semibold">{workOrderCluster.urgency_level} · {workOrderCluster.complaint_count}</p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase text-slate-500">Target Completion Date</p>
                <p className="mt-1 border-b border-dotted border-slate-400 pb-1">&nbsp;</p>
              </div>
            </div>

            <div className="mt-5 space-y-4 text-sm">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Issue / Pattern</p>
                <p className="mt-1 leading-relaxed">{workOrderCluster.pattern_summary}</p>
              </div>
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Root-Cause Notes</p>
                <p className="mt-1 leading-relaxed">{workOrderCluster.root_cause}</p>
              </div>
              <div className="rounded-lg border border-slate-300 p-3">
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Directed Preventive / Corrective Action</p>
                <p className="mt-1 leading-relaxed">{workOrderCluster.preventive_action}</p>
              </div>
            </div>

            <p className="mt-5 text-xs leading-relaxed text-slate-600">
              The responsible department is requested to inspect the site, complete the corrective action, and record field evidence for citizen verification through CM Helpline 181.
            </p>

            <div className="mt-10 grid grid-cols-2 gap-10 text-center text-xs">
              <div className="border-t border-slate-400 pt-2">Prepared by / Date</div>
              <div className="border-t border-slate-400 pt-2">Authorized Officer / Seal</div>
            </div>

            <div className="no-print mt-6 flex justify-end gap-2 border-t border-slate-200 pt-4">
              <button
                type="button"
                onClick={() => setWorkOrderCluster(null)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700"
              >
                <Printer className="h-4 w-4" /> Print Work Order
              </button>
            </div>
          </section>
        </div>
      )}

      {callSimulationOpen && (
        <div className="no-print fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-sm">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="call-simulation-title"
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-slate-700 dark:bg-slate-900"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="flex items-center gap-2 text-xs font-bold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                  <span className="h-2 w-2 animate-pulse rounded-full bg-emerald-500" />
                  Training simulation · No call is placed
                </p>
                <h3 id="call-simulation-title" className="mt-2 text-lg font-bold text-slate-900 dark:text-white">
                  CM Helpline 181 Call Desk
                </h3>
              </div>
              <button
                type="button"
                aria-label="Close call simulation"
                onClick={() => setCallSimulationOpen(false)}
                className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-slate-700 dark:bg-slate-800">
              <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {callAnswered ? 'Call connected · Demo transcript' : 'Incoming demo call · 00:00'}
              </p>
              <p className="mt-3 text-sm leading-relaxed text-slate-800 dark:text-slate-200">
                {callAnswered
                  ? 'Citizen: Namaste, hamare ward mein paani ki supply band hai. Kripya is samasya ko register karein.'
                  : 'A simulated citizen call is ready to demonstrate the 181 intake workflow.'}
              </p>
              {callAnswered && (
                <p className="mt-3 rounded-lg bg-indigo-50 p-3 text-xs text-indigo-900 dark:bg-indigo-500/10 dark:text-indigo-200">
                  Intake preview: Water Supply · Bhopal · Citizen consent and identity checks required before creating a real complaint.
                </p>
              )}
            </div>
            <div className="mt-5 flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCallSimulationOpen(false)}
                className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
              >
                End simulation
              </button>
              {!callAnswered && (
                <button
                  type="button"
                  onClick={() => setCallAnswered(true)}
                  className="inline-flex items-center gap-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-800"
                >
                  <PhoneCall className="h-4 w-4" /> Answer demo call
                </button>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
