import { beforeEach, describe, expect, it, vi, type Mock } from 'vitest';
import type { Complaint } from '@/types';

vi.mock('@/lib/supabase', () => ({ supabase: { from: vi.fn() } }));
vi.mock('@/lib/gemini', () => ({
  analyzeComplaintsCluster: vi.fn(),
  parseBase64Image: vi.fn((value: string) => ({
    mimeType: 'image/jpeg',
    base64Data: 'aGVsbG8=',
    dataUrl: value,
  })),
  verifyFixWithVision: vi.fn(async (dataUrl: string) => ({
    note: 'The repair appears complete.',
    dataUrl,
  })),
}));

import { POST as seedPost } from '@/app/api/seed/route';
import { POST as analyzePost } from '@/app/api/analyze/route';
import { POST as verifyPost } from '@/app/api/verify-fix/route';
import {
  analyzeComplaintsCluster,
  verifyFixWithVision,
} from '@/lib/gemini';
import { supabase } from '@/lib/supabase';

interface DbResult {
  data: unknown;
  error: { message: string; code?: string } | null;
}

interface QueryChain extends PromiseLike<DbResult> {
  delete(): QueryChain;
  not(...args: unknown[]): QueryChain;
  select(...args: unknown[]): QueryChain;
  insert(...args: unknown[]): QueryChain;
  update(...args: unknown[]): QueryChain;
  eq(...args: unknown[]): QueryChain;
  in(...args: unknown[]): QueryChain;
  single(): Promise<DbResult>;
}

function queryChain(result: DbResult, singleResult = result): QueryChain {
  const chain = {} as QueryChain;
  chain.delete = vi.fn(() => chain);
  chain.not = vi.fn(() => chain);
  chain.select = vi.fn(() => chain);
  chain.insert = vi.fn(() => chain);
  chain.update = vi.fn(() => chain);
  chain.eq = vi.fn(() => chain);
  chain.in = vi.fn(() => chain);
  chain.single = vi.fn(async () => singleResult);
  chain.then = (onfulfilled, onrejected) =>
    Promise.resolve(result).then(onfulfilled, onrejected);
  return chain;
}

const supabaseFrom = supabase.from as unknown as Mock;
const TEST_ID = '00000000-0000-4000-8000-000000000001';

function jsonRequest(path: string, value: unknown, headers: HeadersInit = {}) {
  return new Request(`http://localhost${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(value),
  });
}

function makeComplaint(overrides: Partial<Complaint> = {}): Complaint {
  return {
    id: TEST_ID,
    created_at: '2026-01-01T12:00:00.000Z',
    citizen_name: 'Test Citizen',
    district: 'Bhopal',
    ward_area: 'MP Nagar',
    department: 'Water Supply',
    description: 'Water supply interruption.',
    status: 'Fixed_Pending_Verify',
    latitude: 23.2332,
    longitude: 77.4343,
    proof_image_url: null,
    ai_verification_note: 'AI review completed.',
    citizen_verified_count: 0,
    cluster_id: null,
    ...overrides,
  };
}

beforeEach(() => {
  supabaseFrom.mockReset();
});

describe('/api/seed', () => {
  it('rejects malformed JSON without calling Supabase', async () => {
    const response = await seedPost(
      new Request('http://localhost/api/seed', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{',
      })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ success: false });
    expect(supabaseFrom).not.toHaveBeenCalled();
  });

  it('rejects unsupported request fields', async () => {
    const response = await seedPost(
      jsonRequest('/api/seed', { district: 'Bhopal' })
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ success: false });
    expect(supabaseFrom).not.toHaveBeenCalled();
  });

  it('preserves the no-body demo seed contract and returns its response schema', async () => {
    supabaseFrom
      .mockReturnValueOnce(queryChain({ data: null, error: null }))
      .mockReturnValueOnce(queryChain({ data: null, error: null }))
      .mockReturnValueOnce(
        queryChain({ data: Array.from({ length: 15 }, () => ({})), error: null })
      );

    const response = await seedPost(
      new Request('http://localhost/api/seed', { method: 'POST' })
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toEqual({ success: true, count: 15 });
    expect(supabaseFrom).toHaveBeenCalledTimes(3);
  });

  it('returns a server error when seed inspection fails', async () => {
    supabaseFrom
      .mockReturnValueOnce(
        queryChain({ data: null, error: { message: 'delete denied' } })
      )
      .mockReturnValueOnce(
        queryChain({ data: null, error: { message: 'select denied' } })
      );

    const response = await seedPost(
      new Request('http://localhost/api/seed', { method: 'POST' })
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ success: false });
  });
});

describe('/api/analyze', () => {
  it('rejects body fields because the analysis route takes no inputs', async () => {
    const response = await analyzePost(
      jsonRequest('/api/analyze', { complaintIds: ['x'] })
    );

    expect(response.status).toBe(400);
    expect(supabaseFrom).not.toHaveBeenCalled();
  });

  it('returns the empty-cluster response schema when no complaints are open', async () => {
    supabaseFrom.mockReturnValueOnce(
      queryChain({ data: [], error: null })
    );

    const response = await analyzePost(
      new Request('http://localhost/api/analyze', { method: 'POST' })
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      success: true,
      clustersCreated: 0,
      complaintsClustered: 0,
      usedFallback: false,
      clusters: [],
    });
  });

  it('returns a server error when open complaints cannot be read', async () => {
    supabaseFrom.mockReturnValueOnce(
      queryChain({ data: null, error: { message: 'database unavailable' } })
    );

    const response = await analyzePost(
      new Request('http://localhost/api/analyze', { method: 'POST' })
    );

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({ success: false });
  });

  it('omits citizen names and masks contact details before Gemini analysis', async () => {
    const complaints = [
      {
        id: 'one',
        created_at: '2026-01-01T12:00:00.000Z',
        citizen_name: 'Private Citizen One',
        district: 'Bhopal',
        ward_area: 'MP Nagar',
        department: 'Water Supply',
        description: 'Leak by 98765 43210, write to citizen@example.in',
        status: 'Open',
      },
      {
        id: 'two',
        created_at: '2026-01-02T12:00:00.000Z',
        citizen_name: 'Private Citizen Two',
        district: 'bhopal',
        ward_area: 'mp nagar',
        department: 'water supply',
        description: 'Water pressure is low near the main road.',
        status: 'Open',
      },
    ];
    const analysis = {
      pattern_summary: 'Repeated water disruption.',
      root_cause: 'A local pipeline issue.',
      preventive_action: 'Inspect the affected line.',
      urgency_level: 'Medium' as const,
    };
    const insertedCluster = {
      id: 'cluster-one',
      created_at: '2026-01-02T12:00:00.000Z',
      district: 'Bhopal',
      ward_area: 'MP Nagar',
      department: 'Water Supply',
      complaint_count: 2,
      ...analysis,
      officer_feedback: null,
    };

    vi.mocked(analyzeComplaintsCluster).mockResolvedValue(analysis);
    supabaseFrom
      .mockReturnValueOnce(queryChain({ data: complaints, error: null }))
      .mockReturnValueOnce(
        queryChain(
          { data: insertedCluster, error: null },
          { data: insertedCluster, error: null }
        )
      )
      .mockReturnValueOnce(queryChain({ data: null, error: null }));

    const response = await analyzePost(
      new Request('http://localhost/api/analyze', { method: 'POST' })
    );
    const prompt = vi.mocked(analyzeComplaintsCluster).mock.calls[0]?.[0] ?? '';

    expect(response.status).toBe(200);
    expect(prompt).not.toContain('Private Citizen');
    expect(prompt).not.toContain('98765 43210');
    expect(prompt).not.toContain('citizen@example.in');
    expect(prompt).toContain('[phone redacted]');
    expect(prompt).toContain('[email redacted]');
    expect(await response.json()).toMatchObject({
      success: true,
      clustersCreated: 1,
      complaintsClustered: 2,
      usedFallback: false,
    });
  });
});

describe('/api/verify-fix', () => {
  it('rejects malformed JSON and invalid complaint IDs before database access', async () => {
    const malformed = await verifyPost(
      new Request('http://localhost/api/verify-fix', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: '{',
      })
    );
    expect(malformed.status).toBe(400);

    const invalidId = await verifyPost(
      jsonRequest('/api/verify-fix', {
        complaintId: 'not-a-uuid',
        citizenAction: 'confirm',
      })
    );
    expect(invalidId.status).toBe(400);
    expect(supabaseFrom).not.toHaveBeenCalled();
  });

  it('rejects oversized payloads before reading or querying', async () => {
    const response = await verifyPost(
      new Request('http://localhost/api/verify-fix', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'content-length': String(6 * 1024 * 1024 + 1),
        },
      })
    );

    expect(response.status).toBe(413);
    expect(supabaseFrom).not.toHaveBeenCalled();
  });

  it('rejects unknown keys and conflicting actions', async () => {
    const unknownKey = await verifyPost(
      jsonRequest('/api/verify-fix', {
        complaintId: TEST_ID,
        citizenAction: 'confirm',
        admin: true,
      })
    );
    expect(unknownKey.status).toBe(400);

    const conflictingActions = await verifyPost(
      jsonRequest('/api/verify-fix', {
        complaintId: TEST_ID,
        citizenAction: 'confirm',
        imageBase64: 'data:image/jpeg;base64,aGVsbG8=',
      })
    );
    expect(conflictingActions.status).toBe(400);
    expect(supabaseFrom).not.toHaveBeenCalled();
  });

  it('confirms a citizen resolution and returns the updated complaint schema', async () => {
    const existing = makeComplaint();
    const updated = makeComplaint({
      status: 'Verified_Closed',
      citizen_verified_count: 1,
    });
    supabaseFrom
      .mockReturnValueOnce(
        queryChain({ data: existing, error: null }, { data: existing, error: null })
      )
      .mockReturnValueOnce(
        queryChain({ data: updated, error: null }, { data: updated, error: null })
      );

    const response = await verifyPost(
      jsonRequest('/api/verify-fix', {
        complaintId: TEST_ID,
        citizenAction: 'confirm',
      })
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      success: true,
      complaint: {
        id: TEST_ID,
        status: 'Verified_Closed',
        citizen_verified_count: 1,
      },
    });
  });

  it('validates and stores officer image proof using the existing response schema', async () => {
    const existing = makeComplaint({ status: 'Open' });
    const updated = makeComplaint({
      status: 'Fixed_Pending_Verify',
      ai_verification_note: 'The repair appears complete.',
      proof_image_url: 'data:image/jpeg;base64,aGVsbG8=',
    });
    supabaseFrom
      .mockReturnValueOnce(
        queryChain({ data: existing, error: null }, { data: existing, error: null })
      )
      .mockReturnValueOnce(
        queryChain({ data: updated, error: null }, { data: updated, error: null })
      );

    const response = await verifyPost(
      jsonRequest('/api/verify-fix', {
        complaintId: TEST_ID,
        imageBase64: 'data:image/jpeg;base64,aGVsbG8=',
      })
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body).toMatchObject({
      success: true,
      usedFallback: false,
      complaint: {
        id: TEST_ID,
        status: 'Fixed_Pending_Verify',
        ai_verification_note: 'The repair appears complete.',
      },
    });
    expect(verifyFixWithVision).toHaveBeenCalledOnce();
  });

  it('rejects missing complaint records with a not-found response', async () => {
    supabaseFrom.mockReturnValueOnce(
      queryChain(
        { data: null, error: { message: 'not found', code: 'PGRST116' } },
        { data: null, error: { message: 'not found', code: 'PGRST116' } }
      )
    );

    const response = await verifyPost(
      jsonRequest('/api/verify-fix', {
        complaintId: TEST_ID,
        citizenAction: 'confirm',
      })
    );

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ success: false });
  });
});
