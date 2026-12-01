'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import dynamic from 'next/dynamic';
import Image from 'next/image';
import { AnimatePresence, motion } from 'framer-motion';
import {
  AlertCircle,
  Camera,
  CheckCircle2,
  ClipboardCheck,
  Loader2,
  MapPin,
  MessageSquarePlus,
  Mic,
  MicOff,
  Send,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import type { Complaint, ComplaintStatus } from '@/types';
import type { MapLocation } from './CitizenLocationMap';

const CitizenLocationMap = dynamic(() => import('./CitizenLocationMap'), {
  ssr: false,
  loading: () => (
    <div className="flex h-56 items-center justify-center rounded-xl border border-slate-200 bg-slate-100 text-xs font-medium text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400">
      Loading street map...
    </div>
  ),
});

interface MobileAppProps {
  complaints: Complaint[];
  onComplaintUpserted?: (complaint: Complaint) => void;
  onRefresh?: () => Promise<void>;
}

type MobileTab = 'lodge' | 'officer' | 'verify';
type DistrictName = 'Bhopal' | 'Indore' | 'Gwalior' | 'Jabalpur';
const MAX_FIX_IMAGE_BYTES = 4 * 1024 * 1024;

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  isFinal: boolean;
  length: number;
  [index: number]: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: SpeechRecognitionResultLike;
  };
}

interface SpeechRecognitionErrorEventLike {
  error: string;
}

interface BrowserSpeechRecognition {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecognitionConstructor = new () => BrowserSpeechRecognition;

interface SpeechWindow extends Window {
  SpeechRecognition?: SpeechRecognitionConstructor;
  webkitSpeechRecognition?: SpeechRecognitionConstructor;
}

const CITY_DEFAULTS: Record<
  DistrictName,
  { lat: number; lng: number; wards: string[] }
> = {
  Bhopal: {
    lat: 23.2332,
    lng: 77.4343,
    wards: ['MP Nagar', 'Kolar Road', 'Arera Colony'],
  },
  Indore: {
    lat: 22.7533,
    lng: 75.8937,
    wards: ['Vijay Nagar', 'Palasia', 'Rajwada'],
  },
  Gwalior: {
    lat: 26.2124,
    lng: 78.1772,
    wards: ['City Center', 'Lashkar', 'Thatipur'],
  },
  Jabalpur: {
    lat: 23.1645,
    lng: 79.9278,
    wards: ['Wright Town', 'Napier Town', 'Civil Lines'],
  },
};

const DEPARTMENTS = [
  { value: 'Electricity Dept', label: 'Electricity' },
  { value: 'Water Supply', label: 'Water Supply' },
  { value: 'Municipal/Roads', label: 'Roads' },
  { value: 'Sanitation', label: 'Sanitation' },
];

const TICKET_STAGES = [
  { label: 'Logged', status: 'Open' },
  { label: 'AI Clustered', status: 'Clustered' },
  { label: 'Field Audit', status: 'Fixed_Pending_Verify' },
  { label: 'Citizen Verified', status: 'Verified_Closed' },
] as const;

function TicketProgress({ status }: { status: ComplaintStatus }) {
  const activeStage = TICKET_STAGES.findIndex((stage) => stage.status === status);

  return (
    <ol
      aria-label={`Ticket progress: ${status.replace(/_/g, ' ')}`}
      className="mt-3 grid grid-cols-4 gap-1"
    >
      {TICKET_STAGES.map((stage, index) => {
        const complete = index <= activeStage;
        const current = index === activeStage;
        return (
          <li key={stage.label} aria-current={current ? 'step' : undefined} className="min-w-0 text-center">
            <span
              className={`mx-auto flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-bold ${
                complete
                  ? 'bg-indigo-600 text-white dark:bg-indigo-500'
                  : 'bg-slate-200 text-slate-500 dark:bg-slate-800 dark:text-slate-400'
              }`}
            >
              {index + 1}
            </span>
            <span className={`mt-1 block truncate text-[8px] leading-tight ${current ? 'font-bold text-indigo-700 dark:text-indigo-300' : 'text-slate-500 dark:text-slate-400'}`}>
              {stage.label}
            </span>
          </li>
        );
      })}
    </ol>
  );
}

function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        resolve(reader.result);
      } else {
        reject(new Error('Could not read image as base64 string.'));
      }
    };
    reader.onerror = () => reject(new Error('Failed to read selected file.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Citizen & Field Officer mobile application frame supporting Hinglish/Hindi
 * speech-to-text complaint intake, officer proof upload with Gemini Vision
 * verification, and closed-loop citizen resolution confirmation.
 */
export default function MobileApp({
  complaints,
  onComplaintUpserted,
  onRefresh,
}: MobileAppProps) {
  const [activeTab, setActiveTab] = useState<MobileTab>('lodge');

  // Lodge Complaint state
  const [citizenName, setCitizenName] = useState('');
  const [district, setDistrict] = useState<DistrictName>('Bhopal');
  const [wardArea, setWardArea] = useState('MP Nagar');
  const [selectedLocation, setSelectedLocation] = useState<MapLocation>(
    CITY_DEFAULTS.Bhopal
  );
  const [locationSource, setLocationSource] = useState<'district' | 'map' | 'gps'>(
    'district'
  );
  const [locating, setLocating] = useState(false);
  const [department, setDepartment] = useState('Electricity Dept');
  const [description, setDescription] = useState('');
  const [isListening, setIsListening] = useState(false);
  const [submittingComplaint, setSubmittingComplaint] = useState(false);

  // Field Officer Proof state
  const [selectedImages, setSelectedImages] = useState<Record<string, string>>(
    {}
  );
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [lastVisionResult, setLastVisionResult] = useState<{
    ward: string;
    note: string;
  } | null>(null);

  // Citizen Confirm state
  const [confirmingId, setConfirmingId] = useState<string | null>(null);

  const [toast, setToast] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);

  useEffect(() => {
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  const officerQueue = useMemo(
    () =>
      complaints.filter(
        (c) => c.status === 'Open' || c.status === 'Clustered'
      ),
    [complaints]
  );

  const citizenVerifyQueue = useMemo(
    () => complaints.filter((c) => c.status === 'Fixed_Pending_Verify'),
    [complaints]
  );

  const recentlyClosed = useMemo(
    () => complaints.filter((c) => c.status === 'Verified_Closed').slice(0, 4),
    [complaints]
  );

  function handleDistrictChange(nextDistrict: DistrictName) {
    setDistrict(nextDistrict);
    setWardArea(CITY_DEFAULTS[nextDistrict].wards[0]);
    setSelectedLocation(CITY_DEFAULTS[nextDistrict]);
    setLocationSource('district');
  }

  function handleUseMyLiveGps() {
    if (!navigator.geolocation) {
      setToast({
        type: 'error',
        message: 'Location services are unavailable in this browser.',
      });
      return;
    }

    setLocating(true);
    setToast(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setSelectedLocation({
          lat: Number(coords.latitude.toFixed(6)),
          lng: Number(coords.longitude.toFixed(6)),
        });
        setLocationSource('gps');
        setLocating(false);
        setToast({
          type: 'success',
          message: 'Live GPS location added to the grievance pin.',
        });
      },
      (error) => {
        setLocating(false);
        setToast({
          type: 'error',
          message:
            error.code === error.PERMISSION_DENIED
              ? 'Location permission was denied. You can place the pin on the map instead.'
              : 'Unable to get your location. You can place the pin on the map instead.',
        });
      },
      { enableHighAccuracy: true, timeout: 12000, maximumAge: 0 }
    );
  }

  function toggleSpeechRecognition() {
    if (isListening) {
      recognitionRef.current?.stop();
      setIsListening(false);
      return;
    }

    const speechWindow = window as SpeechWindow;
    const RecognitionCtor =
      speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;

    if (!RecognitionCtor) {
      setToast({
        type: 'error',
        message:
          'Speech-to-Text is not supported in this browser. Try Chrome or Edge.',
      });
      return;
    }

    try {
      const recognition = new RecognitionCtor();
      recognition.lang = 'hi-IN';
      recognition.continuous = false;
      recognition.interimResults = false;

      recognition.onresult = (event) => {
        const chunks: string[] = [];
        for (let i = event.resultIndex; i < event.results.length; i += 1) {
          const result = event.results[i];
          if (result.isFinal && result[0]?.transcript) {
            chunks.push(result[0].transcript.trim());
          }
        }
        const spoken = chunks.join(' ').trim();
        if (spoken) {
          setDescription((prev) =>
            prev.trim() ? `${prev.trim()} ${spoken}` : spoken
          );
        }
      };

      recognition.onerror = (event) => {
        setIsListening(false);
        setToast({
          type: 'error',
          message: `Mic error (${event.error}). Check microphone permissions.`,
        });
      };

      recognition.onend = () => {
        setIsListening(false);
      };

      recognitionRef.current = recognition;
      setToast(null);
      setIsListening(true);
      recognition.start();
    } catch {
      setIsListening(false);
      setToast({
        type: 'error',
        message: 'Unable to start browser voice recognition.',
      });
    }
  }

  async function handleLodgeSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!citizenName.trim() || !wardArea.trim() || !description.trim()) {
      setToast({
        type: 'error',
        message: 'Please fill Citizen Name, Ward/Area, and Description.',
      });
      return;
    }

    setSubmittingComplaint(true);
    setToast(null);
    try {
      const { data, error } = await supabase
        .from('complaints')
        .insert({
          citizen_name: citizenName.trim(),
          district,
          ward_area: wardArea.trim(),
          department,
          description: description.trim(),
          status: 'Open',
          latitude: selectedLocation.lat,
          longitude: selectedLocation.lng,
          proof_image_url: null,
          ai_verification_note: null,
          citizen_verified_count: 0,
          cluster_id: null,
        })
        .select()
        .single();

      if (error || !data) {
        throw new Error(error?.message ?? 'Failed to submit complaint.');
      }

      onComplaintUpserted?.(data as Complaint);
      setCitizenName('');
      setDescription('');
      setToast({
        type: 'success',
        message:
          'Complaint lodged to CM Helpline 181! Visible live on Officer Command Center.',
      });
    } catch (error) {
      setToast({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'Unable to submit complaint.',
      });
    } finally {
      setSubmittingComplaint(false);
    }
  }

  async function handleSelectProofImage(
    complaintId: string,
    file: File | undefined
  ) {
    if (!file) return;
    if (file.size > MAX_FIX_IMAGE_BYTES) {
      setToast({
        type: 'error',
        message: 'Proof photos must be 4 MB or smaller.',
      });
      return;
    }
    try {
      const base64 = await readFileAsBase64(file);
      setSelectedImages((prev) => ({ ...prev, [complaintId]: base64 }));
      setToast(null);
    } catch (error) {
      setToast({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'Could not process selected photo.',
      });
    }
  }

  async function handleOfficerVerify(complaint: Complaint) {
    const imageBase64 = selectedImages[complaint.id];
    if (!imageBase64) {
      setToast({
        type: 'error',
        message: 'Please select or capture a fix proof photo first.',
      });
      return;
    }

    setVerifyingId(complaint.id);
    setToast(null);
    try {
      const res = await fetch('/api/verify-fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          complaintId: complaint.id,
          imageBase64,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        complaint?: Complaint;
        error?: string;
      };

      if (!res.ok || !data.success || !data.complaint) {
        throw new Error(data.error ?? 'Failed to verify fix proof.');
      }

      onComplaintUpserted?.(data.complaint);
      await onRefresh?.();
      setSelectedImages((prev) => {
        const next = { ...prev };
        delete next[complaint.id];
        return next;
      });
      setLastVisionResult({
        ward: `${data.complaint.ward_area}, ${data.complaint.district}`,
        note:
          data.complaint.ai_verification_note ??
          'AI audit note saved for citizen review.',
      });
      setToast({
        type: 'success',
        message: 'Proof uploaded & verified by Gemini Vision! Ready for citizen sign-off.',
      });
    } catch (error) {
      setToast({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'Failed to submit proof image.',
      });
    } finally {
      setVerifyingId(null);
    }
  }

  async function handleCitizenConfirm(complaintId: string) {
    setConfirmingId(complaintId);
    setToast(null);
    try {
      const res = await fetch('/api/verify-fix', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          complaintId,
          citizenAction: 'confirm',
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        complaint?: Complaint;
        error?: string;
      };

      if (!res.ok || !data.success || !data.complaint) {
        throw new Error(data.error ?? 'Failed to confirm resolution.');
      }

      onComplaintUpserted?.(data.complaint);
      await onRefresh?.();
      setToast({
        type: 'success',
        message: 'Thank you! Issue marked Verified Closed in CM Helpline 181.',
      });
    } catch (error) {
      setToast({
        type: 'error',
        message:
          error instanceof Error
            ? error.message
            : 'Could not confirm issue resolution.',
      });
    } finally {
      setConfirmingId(null);
    }
  }

  return (
    <div className="flex w-full justify-center px-0 py-0 sm:px-4 sm:py-6">
      {/* Realistic Phone Frame on Desktop, Full-Screen on Mobile */}
      <div className="flex min-h-[calc(100vh-4.25rem)] w-full flex-col overflow-hidden bg-white shadow-xl ring-1 ring-slate-200 dark:bg-slate-950 dark:ring-slate-800 sm:h-[740px] sm:min-h-0 sm:max-w-[420px] sm:rounded-[2rem] sm:border-[6px] sm:border-slate-800 dark:sm:border-slate-700">
        {/* Mobile App Top Status + Header */}
        <header className="shrink-0 border-b border-slate-200 bg-white px-5 pt-3 pb-4 text-slate-900 dark:border-slate-800 dark:bg-slate-900 dark:text-white">
          <div className="mb-3 flex items-center justify-between border-b border-slate-100 pb-2 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:text-slate-400">
            <span>Government of Madhya Pradesh · CM Helpline 181</span>
            <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400">
              <MapPin className="h-3 w-3" /> GPS ready
            </span>
          </div>
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-lg font-bold tracking-tight">
                {activeTab === 'lodge' && 'Lodge Civic Grievance'}
                {activeTab === 'officer' && 'Field Officer Proof'}
                {activeTab === 'verify' && 'Citizen Resolution Verify'}
              </h2>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-400">
                {activeTab === 'lodge' &&
                  'Voice & text intake in Hindi, Hinglish, or English'}
                {activeTab === 'officer' &&
                  `${officerQueue.length} open/clustered issue(s) pending fix`}
                {activeTab === 'verify' &&
                  `${citizenVerifyQueue.length} fix(es) awaiting citizen confirmation`}
              </p>
            </div>
          </div>
        </header>

        {/* Scrollable Content Viewport */}
        <div className="flex-1 space-y-4 overflow-y-auto bg-slate-50 p-4 dark:bg-slate-950">
          {toast && (
            <div
              role="status"
              className={`flex items-start gap-2 rounded-xl border p-3 text-xs font-medium ${
                toast.type === 'success'
                  ? 'border-emerald-500/30 bg-emerald-50 text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300'
                  : 'border-red-500/30 bg-red-50 text-red-800 dark:bg-red-500/10 dark:text-red-300'
              }`}
            >
              {toast.type === 'success' ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
              ) : (
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              )}
              <span>{toast.message}</span>
            </div>
          )}

          <AnimatePresence mode="wait" initial={false}>
          {/* TAB 1: LODGE COMPLAINT */}
          {activeTab === 'lodge' && (
            <motion.form
              key="lodge"
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              onSubmit={handleLodgeSubmit}
              className="space-y-3.5"
            >
              <div>
                <label htmlFor="citizen-name" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Citizen Name
                </label>
                <input
                  id="citizen-name"
                  type="text"
                  value={citizenName}
                  onChange={(e) => setCitizenName(e.target.value)}
                  placeholder="e.g., Rajesh Verma"
                  autoComplete="name"
                  required
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label htmlFor="citizen-district" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    District
                  </label>
                  <select
                    id="citizen-district"
                    value={district}
                    onChange={(e) =>
                      handleDistrictChange(e.target.value as DistrictName)
                    }
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    {(['Bhopal', 'Indore', 'Gwalior', 'Jabalpur'] as const).map(
                      (d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div>
                  <label htmlFor="citizen-department" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Department
                  </label>
                  <select
                    id="citizen-department"
                    value={department}
                    onChange={(e) => setDepartment(e.target.value)}
                    className="w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                  >
                    {DEPARTMENTS.map((dept) => (
                      <option key={dept.value} value={dept.value}>
                        {dept.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label htmlFor="citizen-ward" className="mb-1 block text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Ward / Area
                </label>
                <input
                  id="citizen-ward"
                  type="text"
                  value={wardArea}
                  onChange={(e) => setWardArea(e.target.value)}
                  placeholder="e.g., MP Nagar"
                  required
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {CITY_DEFAULTS[district].wards.map((preset) => (
                    <button
                      key={preset}
                      type="button"
                      onClick={() => setWardArea(preset)}
                      className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium transition ${
                        wardArea === preset
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-200/80 text-slate-700 hover:bg-slate-300 dark:bg-slate-800 dark:text-slate-300'
                      }`}
                    >
                      {preset}
                    </button>
                  ))}
                </div>
              </div>

              <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-bold text-slate-900 dark:text-white">
                      Grievance Location
                    </h3>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      Tap the street map to place or move the pin
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleUseMyLiveGps}
                    disabled={locating}
                    className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-2.5 py-2 text-[10px] font-semibold text-indigo-700 transition hover:bg-indigo-100 disabled:cursor-wait disabled:opacity-60 dark:border-indigo-500/30 dark:bg-indigo-500/10 dark:text-indigo-300"
                  >
                    {locating ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <MapPin className="h-3.5 w-3.5" />
                    )}
                    {locating ? 'Locating...' : 'Use My Live GPS'}
                  </button>
                </div>

                <CitizenLocationMap
                  district={district}
                  position={selectedLocation}
                  interactive
                  onLocationSelect={(position) => {
                    setSelectedLocation(position);
                    setLocationSource('map');
                  }}
                />

                <div className="flex flex-wrap items-center justify-between gap-1.5 text-[10px]">
                  <span className="font-mono font-semibold tabular-nums text-slate-800 dark:text-slate-200">
                    {selectedLocation.lat.toFixed(5)}, {selectedLocation.lng.toFixed(5)}
                  </span>
                  <span className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                    {locationSource === 'gps'
                      ? 'Live GPS'
                      : locationSource === 'map'
                        ? 'Map pin'
                        : 'District center'}
                  </span>
                </div>
                <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
                  Area context: {wardArea}, {district}. Adjust the pin to the affected street before submitting.
                </p>
              </section>

              <div>
                <div className="mb-1 flex items-center justify-between">
                  <label htmlFor="complaint-description" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                    Complaint Description (Hindi / Hinglish)
                  </label>
                  <button
                    type="button"
                    onClick={toggleSpeechRecognition}
                    className={`relative inline-flex items-center gap-1 overflow-hidden rounded-full px-2.5 py-1 text-[11px] font-semibold transition ${
                      isListening
                        ? 'bg-red-600 text-white ring-4 ring-red-500/20'
                        : 'bg-indigo-50 text-indigo-700 hover:bg-indigo-100 dark:bg-indigo-500/20 dark:text-indigo-300'
                    }`}
                  >
                    {isListening && <span className="absolute inset-0 animate-ping rounded-full bg-white/15" aria-hidden="true" />}
                    {isListening ? (
                      <>
                        <MicOff className="relative h-3 w-3" />
                        <span className="relative">Listening in Hindi... Tap to Stop</span>
                      </>
                    ) : (
                      <>
                        <Mic className="relative h-3 w-3" />
                        <span className="relative">Speak in Hindi / Hinglish</span>
                      </>
                    )}
                  </button>
                </div>

                <textarea
                  id="complaint-description"
                  rows={4}
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  placeholder="Apni samasya likhein ya Speak button dabayein (e.g., MP Nagar mein transformer spark ho raha hai)..."
                  required
                  className="w-full rounded-xl border border-slate-300 bg-white px-3.5 py-2.5 text-sm text-slate-900 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-500/20 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </div>

              <button
                type="submit"
                disabled={submittingComplaint}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white shadow-md shadow-indigo-600/20 transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submittingComplaint ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Send className="h-4 w-4" />
                )}
                {submittingComplaint
                  ? 'Submitting to 181...'
                  : 'Submit Grievance'}
              </button>
            </motion.form>
          )}

          {/* TAB 2: FIELD OFFICER PROOF */}
          {activeTab === 'officer' && (
            <motion.div
              key="officer"
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="space-y-3"
            >
              {lastVisionResult && (
                <div className="rounded-xl border border-indigo-500/30 bg-indigo-50 p-3 text-xs dark:bg-indigo-500/10">
                  <p className="flex items-center gap-1 font-bold text-indigo-700 dark:text-indigo-300">
                    <Sparkles className="h-3.5 w-3.5" />
                    Latest Gemini Vision Audit · {lastVisionResult.ward}
                  </p>
                  <p className="mt-1 text-slate-700 dark:text-slate-200">
                    {lastVisionResult.note}
                  </p>
                </div>
              )}

              {officerQueue.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  No Open or Clustered complaints waiting for field proof.
                </div>
              ) : (
                officerQueue.map((complaint) => {
                  const preview = selectedImages[complaint.id];
                  const isBusy = verifyingId === complaint.id;
                  return (
                    <div
                      key={complaint.id}
                      className="rounded-2xl border border-slate-200 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            {complaint.district} · {complaint.ward_area}
                          </p>
                          <p className="text-[11px] font-medium text-indigo-600 dark:text-indigo-400">
                            {complaint.department}
                          </p>
                        </div>
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-semibold text-slate-700 dark:bg-slate-800 dark:text-slate-300">
                          {complaint.status}
                        </span>
                      </div>

                      <p className="mt-2 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
                        {complaint.description}
                      </p>

                      {preview && (
                        <div className="mt-2.5 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-700">
                          <Image
                            src={preview}
                            alt="Selected officer fix proof"
                            width={360}
                            height={180}
                            unoptimized
                            className="h-32 w-full object-cover"
                          />
                        </div>
                      )}

                      <div className="mt-3 flex flex-col gap-2">
                        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 bg-slate-50 px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800/60 dark:text-slate-200">
                          <Camera className="h-3.5 w-3.5 text-indigo-500" />
                          {preview ? 'Change Proof Photo' : 'Upload Fix Photo'}
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,image/gif"
                            className="sr-only"
                            onChange={(e) =>
                              handleSelectProofImage(
                                complaint.id,
                                e.target.files?.[0]
                              )
                            }
                          />
                        </label>
                        {preview && (
                          <p className="text-center text-[10px] font-medium text-emerald-700 dark:text-emerald-400">
                            Proof photo ready for AI verification
                          </p>
                        )}

                        <button
                          type="button"
                          disabled={!preview || isBusy}
                          onClick={() => handleOfficerVerify(complaint)}
                          className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-indigo-600 px-3 py-2 text-xs font-bold text-white transition hover:bg-indigo-500 disabled:cursor-not-allowed disabled:opacity-50"
                        >
                          {isBusy ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Upload className="h-3.5 w-3.5" />
                          )}
                          {isBusy
                            ? 'Verifying with Gemini Vision...'
                            : 'Submit Proof & AI Verify'}
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </motion.div>
          )}

          {/* TAB 3: CITIZEN VERIFY (CLOSED-LOOP) */}
          {activeTab === 'verify' && (
            <motion.div
              key="verify"
              initial={{ opacity: 0, x: 12 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -10 }}
              transition={{ duration: 0.18, ease: 'easeOut' }}
              className="space-y-3"
            >
              {citizenVerifyQueue.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-6 text-center text-xs text-slate-500 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-400">
                  No issues pending citizen verification right now. Submit proof
                  in the Field Officer tab first!
                </div>
              ) : (
                citizenVerifyQueue.map((complaint) => {
                  const isConfirming = confirmingId === complaint.id;
                  return (
                    <div
                      key={complaint.id}
                      className="rounded-2xl border border-amber-500/30 bg-white p-3.5 shadow-2xs dark:bg-slate-900"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="text-xs font-bold text-slate-900 dark:text-white">
                            {complaint.district} · {complaint.ward_area}
                          </p>
                          <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            {complaint.department}
                          </p>
                        </div>
                        <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                          Verify Fix
                        </span>
                      </div>

                      <p className="mt-2 text-xs text-slate-700 dark:text-slate-300">
                        {complaint.description}
                      </p>

                      <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                        {complaint.latitude !== null &&
                        complaint.longitude !== null ? (
                          <>
                            <div className="h-32 overflow-hidden">
                              <CitizenLocationMap
                                district={complaint.district}
                                position={{
                                  lat: complaint.latitude,
                                  lng: complaint.longitude,
                                }}
                                heightClass="h-full"
                              />
                            </div>
                            <p className="bg-slate-50 px-2.5 py-1.5 font-mono text-[9px] tabular-nums text-slate-600 dark:bg-slate-950 dark:text-slate-400">
                              Resolved location · {complaint.latitude.toFixed(5)}, {complaint.longitude.toFixed(5)}
                            </p>
                          </>
                        ) : (
                          <p className="bg-slate-50 px-3 py-4 text-center text-[10px] text-slate-500 dark:bg-slate-950 dark:text-slate-400">
                            Location coordinates were not recorded for this grievance.
                          </p>
                        )}
                      </div>

                      {complaint.proof_image_url && (
                        <div className="mt-2.5 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800">
                          <Image
                            src={complaint.proof_image_url}
                            alt={`Officer proof for ${complaint.ward_area}`}
                            width={360}
                            height={180}
                            unoptimized
                            className="h-32 w-full object-cover"
                          />
                        </div>
                      )}

                      {complaint.ai_verification_note && (
                        <div className="mt-2.5 rounded-xl border border-indigo-500/20 bg-indigo-50/70 p-2.5 text-[11px] text-indigo-950 dark:bg-indigo-500/10 dark:text-indigo-200">
                          <span className="font-bold">Gemini Vision Note: </span>
                          {complaint.ai_verification_note}
                        </div>
                      )}

                      <button
                        type="button"
                        disabled={isConfirming}
                        onClick={() => handleCitizenConfirm(complaint.id)}
                        className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-xl bg-emerald-600 px-3 py-2.5 text-xs font-bold text-white shadow-sm transition hover:bg-emerald-500 disabled:opacity-60"
                      >
                        {isConfirming ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        )}
                        {isConfirming
                          ? 'Closing Grievance...'
                          : '✅ Confirm Issue Resolved'}
                      </button>
                    </div>
                  );
                })
              )}

              {recentlyClosed.length > 0 && (
                <div className="pt-2">
                  <p className="mb-2 text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Recently Closed by Citizens
                  </p>
                  <div className="space-y-2">
                    {recentlyClosed.map((c) => (
                      <div
                        key={c.id}
                        className="flex items-center justify-between rounded-xl border border-emerald-500/20 bg-emerald-50/50 px-3 py-2 text-xs dark:bg-emerald-500/10"
                      >
                        <div className="min-w-0 pr-2">
                          <p className="truncate font-semibold text-slate-900 dark:text-white">
                            {c.ward_area} · {c.department}
                          </p>
                          <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                            {c.description}
                          </p>
                          <TicketProgress status={c.status} />
                        </div>
                        <span className="shrink-0 font-bold text-emerald-700 dark:text-emerald-300">
                          ✓ {c.citizen_verified_count}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </motion.div>
          )}
          </AnimatePresence>
        </div>

        {/* Bottom 3-Tab Navigation */}
        <nav
          aria-label="Mobile app navigation"
          className="grid shrink-0 grid-cols-3 gap-1 border-t border-slate-200 bg-white px-2 py-1.5 dark:border-slate-800 dark:bg-slate-900"
        >
          <button
            type="button"
            onClick={() => setActiveTab('lodge')}
            aria-pressed={activeTab === 'lodge'}
            className={`flex flex-col items-center gap-0.5 rounded-lg py-2 text-[10px] font-semibold transition ${
              activeTab === 'lodge'
                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
            }`}
          >
            <MessageSquarePlus className="h-4 w-4" />
            <span>Lodge Grievance</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('officer')}
            aria-pressed={activeTab === 'officer'}
            className={`relative flex flex-col items-center gap-0.5 rounded-lg py-2 text-[10px] font-semibold transition ${
              activeTab === 'officer'
                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
            }`}
          >
            <ClipboardCheck className="h-4 w-4" />
            <span>Field Proof</span>
            {officerQueue.length > 0 && (
              <span className="absolute top-1 right-4 rounded-full bg-indigo-600 px-1.5 text-[9px] text-white">
                {officerQueue.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('verify')}
            aria-pressed={activeTab === 'verify'}
            className={`relative flex flex-col items-center gap-0.5 rounded-lg py-2 text-[10px] font-semibold transition ${
              activeTab === 'verify'
                ? 'bg-indigo-50 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300'
                : 'text-slate-500 hover:text-slate-800 dark:text-slate-400'
            }`}
          >
            <ShieldCheck className="h-4 w-4" />
            <span>Citizen Audit</span>
            {citizenVerifyQueue.length > 0 && (
              <span className="absolute top-1 right-4 rounded-full bg-amber-500 px-1.5 text-[9px] text-white">
                {citizenVerifyQueue.length}
              </span>
            )}
          </button>
        </nav>
      </div>
    </div>
  );
}
