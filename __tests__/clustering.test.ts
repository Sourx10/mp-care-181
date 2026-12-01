import { describe, expect, it } from 'vitest';
import {
  buildFallbackAnalysis,
  CLUSTER_TEMPORAL_WINDOW_MS,
  groupComplaints,
} from '@/lib/clustering';
import { maskCitizenName, maskPII } from '@/lib/privacy';
import { sanitizeInputText } from '@/lib/api-validation';
import type { Complaint } from '@/types';

function makeComplaint(
  id: string,
  overrides: Partial<Complaint> = {}
): Complaint {
  return {
    id,
    created_at: '2026-01-01T12:00:00.000Z',
    citizen_name: 'Sample Citizen',
    district: 'Bhopal',
    ward_area: 'MP Nagar',
    department: 'Electricity Dept',
    description: 'Transformer sparking and voltage fluctuations.',
    status: 'Open',
    latitude: 23.2332,
    longitude: 77.4343,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
    ...overrides,
  };
}

describe('spatio-temporal complaint grouping', () => {
  it('normalizes district, ward, and department case and whitespace', () => {
    const complaints = [
      makeComplaint('one', { department: 'Municipal / Roads' }),
      makeComplaint('two', {
        district: '  bhopal ',
        ward_area: 'mp   nagar',
        department: 'municipal/roads',
        created_at: '2026-01-10T12:00:00.000Z',
      }),
    ];

    const groups = groupComplaints(complaints);

    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      district: 'Bhopal',
      ward_area: 'MP Nagar',
      department: 'Municipal / Roads',
    });
    expect(groups[0].complaints).toHaveLength(2);
  });

  it('separates distinct locations and departments', () => {
    const groups = groupComplaints([
      makeComplaint('one'),
      makeComplaint('two', { district: 'Indore' }),
      makeComplaint('three', { department: 'Water Supply' }),
    ]);

    expect(groups).toHaveLength(3);
  });

  it('starts a new episode when complaints are outside the 30-day window', () => {
    const groups = groupComplaints([
      makeComplaint('one'),
      makeComplaint('two', {
        created_at: new Date(
          Date.parse('2026-01-01T12:00:00.000Z') + CLUSTER_TEMPORAL_WINDOW_MS - 1
        ).toISOString(),
      }),
      makeComplaint('three', {
        created_at: new Date(
          Date.parse('2026-01-01T12:00:00.000Z') + CLUSTER_TEMPORAL_WINDOW_MS + 1
        ).toISOString(),
      }),
    ]);

    expect(groups).toHaveLength(2);
    expect(groups.map((group) => group.complaints.length)).toEqual([2, 1]);
  });

  it('ignores records with invalid timestamps instead of joining unrelated episodes', () => {
    const groups = groupComplaints([
      makeComplaint('valid'),
      makeComplaint('invalid', { created_at: 'not-a-date' }),
    ]);

    expect(groups).toHaveLength(1);
    expect(groups[0].complaints.map((complaint) => complaint.id)).toEqual([
      'valid',
    ]);
  });
});

describe('fallback root-cause analysis', () => {
  it('selects the electricity fallback for related complaint wording', () => {
    const group = groupComplaints([
      makeComplaint('one'),
      makeComplaint('two', {
        description: 'Voltage keeps dropping near the transformer.',
      }),
    ])[0];

    expect(buildFallbackAnalysis(group)).toMatchObject({
      urgency_level: 'Critical',
      root_cause: expect.stringContaining('transformer'),
    });
  });

  it('provides a safe general fallback for unrecognized symptoms', () => {
    const group = groupComplaints([
      makeComplaint('one', { department: 'Other Services', description: 'Noise.' }),
      makeComplaint('two', { department: 'Other Services', description: 'Noise.' }),
    ])[0];

    expect(buildFallbackAnalysis(group)).toMatchObject({
      urgency_level: 'Medium',
      preventive_action: expect.stringContaining('inspection team'),
    });
  });
});

describe('PII masking', () => {
  it('redacts email, Indian phone number, and Aadhaar-like identifiers', () => {
    expect(
      maskPII('Reach me at citizen@example.in or +91 98765 43210; ID 1234 5678 9012')
    ).toBe(
      'Reach me at [email redacted] or [phone redacted]; ID [ID redacted]'
    );
  });

  it('leaves text without PII unchanged', () => {
    expect(maskPII('Water supply is intermittent in MP Nagar.')).toBe(
      'Water supply is intermittent in MP Nagar.'
    );
  });

  it('masks citizen names for the officer grievance stream', () => {
    expect(maskCitizenName('Ramesh Sharma')).toBe('R*** S***');
    expect(maskCitizenName('  ')).toBe('C***');
  });

  it('normalizes unicode, removes control characters, and applies field length limits', () => {
    expect(sanitizeInputText('  ＭＰ\u0000 Nagar  ', 7)).toBe('MP Naga');
  });
});
