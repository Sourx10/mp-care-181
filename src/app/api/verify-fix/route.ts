import { NextResponse } from 'next/server';
import { parseBase64Image, verifyFixWithVision } from '@/lib/gemini';
import {
  isJsonRecord,
  readJsonBody,
  sanitizeInputText,
} from '@/lib/api-validation';
import { supabase } from '@/lib/supabase';
import type { Complaint } from '@/types';

export const dynamic = 'force-dynamic';

interface VerifyFixBody {
  complaintId?: unknown;
  imageBase64?: unknown;
  citizenAction?: unknown;
}

const MAX_VERIFY_BODY_BYTES = 6 * 1024 * 1024;
const COMPLAINT_ID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const ALLOWED_BODY_KEYS = new Set([
  'complaintId',
  'imageBase64',
  'citizenAction',
]);

/**
 * Handles field-officer proof image verification via Gemini Vision and citizen
 * fix confirmation to close resolved complaints.
 */
export async function POST(request: Request) {
  const parsedBody = await readJsonBody(request, MAX_VERIFY_BODY_BYTES);
  if (!parsedBody.ok) {
    return NextResponse.json(
      { success: false, error: parsedBody.error },
      { status: parsedBody.status }
    );
  }

  if (!isJsonRecord(parsedBody.value)) {
    return NextResponse.json(
      { success: false, error: 'Request body must be a JSON object.' },
      { status: 400 }
    );
  }

  const body = parsedBody.value as VerifyFixBody;
  const hasUnknownKey = Object.keys(body).some(
    (key) => !ALLOWED_BODY_KEYS.has(key)
  );
  if (hasUnknownKey) {
    return NextResponse.json(
      { success: false, error: 'Request body contains unsupported fields.' },
      { status: 400 }
    );
  }

  const complaintId =
    typeof body.complaintId === 'string'
      ? sanitizeInputText(body.complaintId, 64)
      : '';

  if (!complaintId) {
    return NextResponse.json(
      { success: false, error: 'complaintId is required.' },
      { status: 400 }
    );
  }

  if (!COMPLAINT_ID_PATTERN.test(complaintId)) {
    return NextResponse.json(
      { success: false, error: 'complaintId must be a valid UUID.' },
      { status: 400 }
    );
  }

  if (
    body.imageBase64 !== undefined &&
    (typeof body.imageBase64 !== 'string' || body.citizenAction !== undefined)
  ) {
    return NextResponse.json(
      { success: false, error: 'Provide only one valid verification action.' },
      { status: 400 }
    );
  }

  if (
    body.citizenAction !== undefined &&
    body.citizenAction !== 'confirm'
  ) {
    return NextResponse.json(
      { success: false, error: 'citizenAction must be "confirm".' },
      { status: 400 }
    );
  }

  if (
    body.imageBase64 === undefined &&
    body.citizenAction !== 'confirm'
  ) {
    return NextResponse.json(
      {
        success: false,
        error: 'Provide either imageBase64 or citizenAction: "confirm".',
      },
      { status: 400 }
    );
  }

  if (typeof body.imageBase64 === 'string' && !body.imageBase64.trim()) {
    return NextResponse.json(
      { success: false, error: 'imageBase64 must not be empty.' },
      { status: 400 }
    );
  }

  try {
    const { data: existingRow, error: fetchError } = await supabase
      .from('complaints')
      .select('*')
      .eq('id', complaintId)
      .single();

    if (fetchError || !existingRow) {
      const statusCode = fetchError?.code === 'PGRST116' ? 404 : 500;
      return NextResponse.json(
        {
          success: false,
          error:
            statusCode === 404
              ? `Complaint ${complaintId} not found.`
              : `Failed to fetch complaint: ${
                  fetchError?.message ?? 'Unknown error'
                }`,
        },
        { status: statusCode }
      );
    }

    const existing = existingRow as Complaint;
    const imageBase64 =
      typeof body.imageBase64 === 'string'
        ? sanitizeInputText(body.imageBase64, MAX_VERIFY_BODY_BYTES)
        : '';

    if (imageBase64) {
      let parsedImage;
      try {
        parsedImage = parseBase64Image(imageBase64);
      } catch (imageError) {
        const message =
          imageError instanceof Error
            ? imageError.message
            : 'Invalid imageBase64 payload.';
        return NextResponse.json(
          { success: false, error: message },
          { status: 400 }
        );
      }

      let verificationNote: string;
      let usedFallback = false;

      try {
        const visionResult = await verifyFixWithVision(parsedImage.dataUrl, {
          department: existing.department,
          district: existing.district,
          ward_area: existing.ward_area,
          description: existing.description,
        });
        verificationNote = visionResult.note;
      } catch (aiError) {
        console.warn(
          `Gemini Vision failed for complaint ${complaintId}; using fallback note:`,
          aiError
        );
        verificationNote = `AI Verification (Fallback): Proof photo submitted for ${existing.department} issue in ${existing.ward_area}, ${existing.district}. Pending citizen confirmation.`;
        usedFallback = true;
      }

      const { data: updatedRow, error: updateError } = await supabase
        .from('complaints')
        .update({
          status: 'Fixed_Pending_Verify',
          ai_verification_note: verificationNote,
          proof_image_url: parsedImage.dataUrl,
        })
        .eq('id', complaintId)
        .select()
        .single();

      if (updateError || !updatedRow) {
        return NextResponse.json(
          {
            success: false,
            error: `Failed to update complaint verification status: ${
              updateError?.message ?? 'Unknown error'
            }`,
          },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        usedFallback,
        complaint: updatedRow as Complaint,
      });
    }

    if (body.citizenAction === 'confirm' && !imageBase64) {
      const nextCount = (existing.citizen_verified_count ?? 0) + 1;

      const { data: updatedRow, error: updateError } = await supabase
        .from('complaints')
        .update({
          citizen_verified_count: nextCount,
          status: 'Verified_Closed',
        })
        .eq('id', complaintId)
        .select()
        .single();

      if (updateError || !updatedRow) {
        return NextResponse.json(
          {
            success: false,
            error: `Failed to confirm complaint closure: ${
              updateError?.message ?? 'Unknown error'
            }`,
          },
          { status: 500 }
        );
      }

      return NextResponse.json({
        success: true,
        complaint: updatedRow as Complaint,
      });
    }

    return NextResponse.json(
      { success: false, error: 'A valid verification action is required.' },
      { status: 400 }
    );
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : 'Unexpected error during fix verification.';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
