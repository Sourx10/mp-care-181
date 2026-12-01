'use client';

import {
  useCallback,
  useEffect,
  useState,
  useSyncExternalStore,
} from 'react';
import type { RealtimePostgresChangesPayload } from '@supabase/supabase-js';
import { AlertTriangle, Landmark, Moon, Radio, Sun } from 'lucide-react';
import { AnimatePresence, motion } from 'framer-motion';
import OfficerDashboard from '@/components/dashboard/OfficerDashboard';
import MobileApp from '@/components/mobile/MobileApp';
import { supabase } from '@/lib/supabase';
import type { Complaint, OfficerFeedback, RootCauseCluster } from '@/types';

type ActiveView = 'officer' | 'mobile';

function subscribeToTheme(onChange: () => void) {
  window.addEventListener('storage', onChange);
  window.addEventListener('mp-care-theme-change', onChange);
  return () => {
    window.removeEventListener('storage', onChange);
    window.removeEventListener('mp-care-theme-change', onChange);
  };
}

function getThemeSnapshot() {
  return document.documentElement.classList.contains('dark');
}

function getServerThemeSnapshot() {
  return false;
}

function applyRealtimeChange<T extends { id: string }>(
  items: T[],
  payload: RealtimePostgresChangesPayload<T>
): T[] {
  if (payload.eventType === 'INSERT') {
    const inserted = payload.new;
    if (items.some((item) => item.id === inserted.id)) {
      return items.map((item) => (item.id === inserted.id ? inserted : item));
    }
    return [inserted, ...items];
  }

  if (payload.eventType === 'UPDATE') {
    const updated = payload.new;
    const exists = items.some((item) => item.id === updated.id);
    return exists
      ? items.map((item) => (item.id === updated.id ? updated : item))
      : [updated, ...items];
  }

  if (payload.eventType === 'DELETE') {
    const removedId = payload.old?.id;
    return removedId ? items.filter((item) => item.id !== removedId) : items;
  }

  return items;
}

async function loadPlatformData(): Promise<{
  complaints: Complaint[];
  clusters: RootCauseCluster[];
  error: string | null;
}> {
  const [complaintsRes, clustersRes] = await Promise.all([
    supabase
      .from('complaints')
      .select('*')
      .order('created_at', { ascending: false }),
    supabase
      .from('root_cause_clusters')
      .select('*')
      .order('created_at', { ascending: false }),
  ]);

  if (complaintsRes.error) {
    return { complaints: [], clusters: [], error: complaintsRes.error.message };
  }

  if (clustersRes.error) {
    return {
      complaints: (complaintsRes.data ?? []) as Complaint[],
      clusters: [],
      error: clustersRes.error.message,
    };
  }

  return {
    complaints: (complaintsRes.data ?? []) as Complaint[],
    clusters: (clustersRes.data ?? []) as RootCauseCluster[],
    error: null,
  };
}

export default function PlatformShell() {
  const [activeView, setActiveView] = useState<ActiveView>('officer');
  const isDark = useSyncExternalStore(
    subscribeToTheme,
    getThemeSnapshot,
    getServerThemeSnapshot
  );
  const [complaints, setComplaints] = useState<Complaint[]>([]);
  const [clusters, setClusters] = useState<RootCauseCluster[]>([]);
  const [loading, setLoading] = useState(true);
  const [realtimeStatus, setRealtimeStatus] = useState<string>('CONNECTING');
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    const savedTheme = window.localStorage.getItem('mp-care-theme');
    const shouldUseDark = savedTheme === 'dark';
    document.documentElement.classList.toggle('dark', shouldUseDark);
    window.dispatchEvent(new Event('mp-care-theme-change'));
  }, []);

  function toggleTheme() {
    const nextIsDark = !isDark;
    document.documentElement.classList.toggle('dark', nextIsDark);
    window.localStorage.setItem('mp-care-theme', nextIsDark ? 'dark' : 'light');
    window.dispatchEvent(new Event('mp-care-theme-change'));
  }

  const fetchAllData = useCallback(async () => {
    const result = await loadPlatformData();
    setLoadError(result.error);
    if (!result.error) {
      setComplaints(result.complaints);
      setClusters(result.clusters);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    let active = true;

    async function init() {
      const result = await loadPlatformData();
      if (!active) return;
      setLoadError(result.error);
      if (!result.error) {
        setComplaints(result.complaints);
        setClusters(result.clusters);
      }
      setLoading(false);
    }

    void init();

    const channel = supabase
      .channel('mp-care-realtime')
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'complaints' },
        (payload) => {
          setComplaints((prev) =>
            applyRealtimeChange(
              prev,
              payload as RealtimePostgresChangesPayload<Complaint>
            )
          );
        }
      )
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'root_cause_clusters' },
        (payload) => {
          setClusters((prev) =>
            applyRealtimeChange(
              prev,
              payload as RealtimePostgresChangesPayload<RootCauseCluster>
            )
          );
        }
      )
      .subscribe((status) => {
        if (active) setRealtimeStatus(status);
      });

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }, []);

  const handleComplaintUpserted = useCallback((complaint: Complaint) => {
    setComplaints((prev) => {
      const exists = prev.some((item) => item.id === complaint.id);
      return exists
        ? prev.map((item) => (item.id === complaint.id ? complaint : item))
        : [complaint, ...prev];
    });
  }, []);

  const handleClusterFeedbackUpdated = useCallback(
    (clusterId: string, feedback: OfficerFeedback) => {
      setClusters((prev) =>
        prev.map((cluster) =>
          cluster.id === clusterId
            ? { ...cluster, officer_feedback: feedback }
            : cluster
        )
      );
    },
    []
  );

  return (
    <div className="dot-matrix min-h-screen text-slate-900 transition-colors dark:text-slate-100">
      <div className="mp-accent-strip h-[3px]" aria-hidden="true" />
      <nav className="sticky top-0 z-30 border-b border-slate-200/90 bg-white/80 backdrop-blur-md dark:border-slate-800/90 dark:bg-slate-950/80">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <div className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-900 shadow-sm dark:border-slate-700 dark:bg-slate-900 dark:text-white">
              <span className="absolute inset-[7px] rotate-45 rounded-md border border-indigo-300 dark:border-indigo-500/60" aria-hidden="true" />
              <Landmark className="relative h-5 w-5" />
              <span className="absolute -right-1 -bottom-1 rounded bg-indigo-600 px-1 text-[8px] font-black text-white ring-2 ring-white dark:ring-slate-950">181</span>
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h1 className="font-heading text-base font-extrabold text-slate-900 dark:text-white sm:text-lg">
                  Government of Madhya Pradesh
                </h1>
                <span
                  className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold ${
                    realtimeStatus === 'SUBSCRIBED'
                      ? 'border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300'
                      : 'border-amber-500/30 bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300'
                  }`}
                >
                  <Radio className="h-3 w-3" />
                  {realtimeStatus === 'SUBSCRIBED'
                    ? 'Supabase Realtime Synced'
                    : `Realtime ${realtimeStatus.toLowerCase()}`}
                </span>
              </div>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                MP-Care · CM Helpline 181 Grievance Management
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <div
              role="tablist"
              aria-label="Platform view switcher"
              className="inline-flex max-w-full rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeView === 'officer'}
                onClick={() => setActiveView('officer')}
                className={`relative rounded-lg px-3 py-1.5 text-xs font-bold transition sm:text-sm ${
                  activeView === 'officer'
                    ? 'text-indigo-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {activeView === 'officer' && (
                  <motion.span
                    layoutId="activeNavTab"
                    className="absolute inset-0 rounded-lg bg-white shadow-xs dark:bg-indigo-600"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">Officer Console</span>
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeView === 'mobile'}
                onClick={() => setActiveView('mobile')}
                className={`relative rounded-lg px-3 py-1.5 text-xs font-bold transition sm:text-sm ${
                  activeView === 'mobile'
                    ? 'text-indigo-700 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                {activeView === 'mobile' && (
                  <motion.span
                    layoutId="activeNavTab"
                    className="absolute inset-0 rounded-lg bg-white shadow-xs dark:bg-indigo-600"
                    transition={{ type: 'spring', stiffness: 420, damping: 34 }}
                    aria-hidden="true"
                  />
                )}
                <span className="relative z-10">Citizen & Field App</span>
              </button>
            </div>

            <button
              type="button"
              onClick={toggleTheme}
              aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
              aria-pressed={isDark}
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              {isDark ? (
                <Sun className="h-4 w-4 text-amber-400" />
              ) : (
                <Moon className="h-4 w-4 text-indigo-600" />
              )}
            </button>
          </div>
        </div>
      </nav>

      {loadError && (
        <div className="mx-auto mt-4 max-w-[1440px] px-4 sm:px-6 lg:px-8">
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-50 px-4 py-3 text-xs font-medium text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              Supabase sync warning: {loadError}. Verify your tables
              (complaints, root_cause_clusters) and environment settings.
            </span>
          </div>
        </div>
      )}

      <main>
        <AnimatePresence mode="wait" initial={false}>
          {activeView === 'officer' ? (
            <motion.div
              key="officer-console"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
            >
              <OfficerDashboard
                complaints={complaints}
                clusters={clusters}
                loading={loading}
                realtimeStatus={realtimeStatus}
                onRefresh={fetchAllData}
                onClusterFeedbackUpdated={handleClusterFeedbackUpdated}
              />
            </motion.div>
          ) : (
            <motion.div
              key="citizen-field-app"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
              transition={{ duration: 0.2, ease: 'easeOut' }}
            >
              <MobileApp
                complaints={complaints}
                onComplaintUpserted={handleComplaintUpserted}
                onRefresh={fetchAllData}
              />
            </motion.div>
          )}
        </AnimatePresence>
      </main>
    </div>
  );
}
