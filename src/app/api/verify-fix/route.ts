import { NextResponse } from 'next/server';
import { parseBase64Image, verifyFixWithVision } from '@/lib/gemini';
import { supabase } from '@/lib/supabase';
import type { Complaint } from '@/types';

export const dynamic = 'force-dynamic';

interface VerifyFixBody {
  complaintId?: unknown;
  imageBase64?: unknown;
  citizenAction?: unknown;
}

/**
 * Handles field-officer proof image verification via Gemini Vision and citizen
 * fix confirmation to close resolved complaints.
 */
export async function POST(request: Request) {
  let body: VerifyFixBody;
  try {
    body = (await request.json()) as VerifyFixBody;
  } catch {
    return NextResponse.json(
      { success: false, error: 'Invalid JSON request body.' },
      { status: 400 }
    );
  }

  const complaintId =
    typeof body.complaintId === 'string' ? body.complaintId.trim() : '';

  if (!complaintId) {
    return NextResponse.json(
      { success: false, error: 'complaintId is required.' },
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
      typeof body.imageBase64 === 'string' ? body.imageBase64.trim() : '';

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

    if (body.citizenAction === 'confirm') {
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
      {
        success: false,
        error: 'Provide either imageBase64 or citizenAction: "confirm".',
      },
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
