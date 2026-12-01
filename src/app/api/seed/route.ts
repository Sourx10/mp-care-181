import { NextResponse } from 'next/server';
import {
  readJsonBody,
  validateEmptyObjectBody,
} from '@/lib/api-validation';
import { supabase } from '@/lib/supabase';
import type { Complaint } from '@/types';

export const dynamic = 'force-dynamic';

type SeedComplaintInput = Omit<Complaint, 'id' | 'created_at'>;

const DEMO_COMPLAINTS: SeedComplaintInput[] = [
  // Bhopal - MP Nagar (Electricity Dept)
  {
    citizen_name: 'Ramesh Sharma',
    district: 'Bhopal',
    ward_area: 'MP Nagar',
    department: 'Electricity Dept',
    description:
      'MP Nagar Zone-1 mein subah se baar-baar voltage fluctuation ho raha hai aur transformer se sparking ho rahi hai.',
    status: 'Open',
    latitude: 23.2332,
    longitude: 77.4343,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },
  {
    citizen_name: 'Priya Tiwari',
    district: 'Bhopal',
    ward_area: 'MP Nagar',
    department: 'Electricity Dept',
    description:
      'DB Mall ke paas wali road par pichle 3 din se street lights band hain, raat ko chalna unsafe lagta hai.',
    status: 'Open',
    latitude: 23.2345,
    longitude: 77.4356,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },
  {
    citizen_name: 'Ankit Verma',
    district: 'Bhopal',
    ward_area: 'MP Nagar',
    department: 'Electricity Dept',
    description:
      'High voltage surge ke kaaran hamare block mein kaafi logon ke AC aur fridge kharab ho gaye hain, bijli vibhag dhyan de.',
    status: 'Open',
    latitude: 23.2319,
    longitude: 77.4328,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },
  {
    citizen_name: 'Sunita Joshi',
    district: 'Bhopal',
    ward_area: 'MP Nagar',
    department: 'Electricity Dept',
    description:
      'MP Nagar Zone-2 ki galiyon mein light har 2 ghante mein trip ho rahi hai aur main pole ki street light kharab hai.',
    status: 'Open',
    latitude: 23.2351,
    longitude: 77.4335,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },

  // Bhopal - Kolar Road (Water Supply)
  {
    citizen_name: 'Deepak Patel',
    district: 'Bhopal',
    ward_area: 'Kolar Road',
    department: 'Water Supply',
    description:
      'Kolar Road Sector-B mein subah nal mein bahut ganda aur mitti wala pani aa raha hai, peene layak bilkul nahi hai.',
    status: 'Open',
    latitude: 23.1765,
    longitude: 77.419,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },
  {
    citizen_name: 'Neha Chouhan',
    district: 'Bhopal',
    ward_area: 'Kolar Road',
    department: 'Water Supply',
    description:
      'Pichle 4 din se Kolar main road colony mein water pressure bilkul low hai, upar ki tanki nahi bhar paa rahi.',
    status: 'Open',
    latitude: 23.1781,
    longitude: 77.4204,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },
  {
    citizen_name: 'Vikram Singh',
    district: 'Bhopal',
    ward_area: 'Kolar Road',
    department: 'Water Supply',
    description:
      'Pipeline leakage ki wajah se tap water mein badbu aur kechad aa raha hai, bacche bimar pad rahe hain.',
    status: 'Open',
    latitude: 23.1749,
    longitude: 77.4176,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },

  // Indore - Vijay Nagar (Municipal/Roads)
  {
    citizen_name: 'Aarti Kulkarni',
    district: 'Indore',
    ward_area: 'Vijay Nagar',
    department: 'Municipal/Roads',
    description:
      'Vijay Nagar Square ke paas main road par bahut gehre gaddhe (potholes) hain, kal raat ek two-wheeler slip ho gaya.',
    status: 'Open',
    latitude: 22.7533,
    longitude: 75.8937,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },
  {
    citizen_name: 'Rohit Malviya',
    district: 'Indore',
    ward_area: 'Vijay Nagar',
    department: 'Municipal/Roads',
    description:
      'Scheme No 54 Vijay Nagar mein road ke beech bada gaddha hai jisse daily traffic jam aur accident ka khatra rehta hai.',
    status: 'Open',
    latitude: 22.7548,
    longitude: 75.8952,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },
  {
    citizen_name: 'Pooja Jain',
    district: 'Indore',
    ward_area: 'Vijay Nagar',
    department: 'Municipal/Roads',
    description:
      'Barish ke baad Vijay Nagar service lane poori tarah toot gayi hai, gaddhon mein pani bharne se gadiyan gir rahi hain.',
    status: 'Open',
    latitude: 22.7519,
    longitude: 75.8921,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },

  // Gwalior - City Center (Sanitation)
  {
    citizen_name: 'Manish Tomar',
    district: 'Gwalior',
    ward_area: 'City Center',
    department: 'Sanitation',
    description:
      'City Center Patel Nagar ke paas kachra gaadi 4 din se nahi aayi, bada dustbin overflow ho kar road par fail raha hai.',
    status: 'Open',
    latitude: 26.2124,
    longitude: 78.1772,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },
  {
    citizen_name: 'Kavita Bhadoria',
    district: 'Gwalior',
    ward_area: 'City Center',
    department: 'Sanitation',
    description:
      'City Center market ke peeche kachre ka dher jama hai, bahut tez badbu aur makkhiyan ho rahi hain.',
    status: 'Open',
    latitude: 26.2138,
    longitude: 78.1789,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },
  {
    citizen_name: 'Saurabh Agrawal',
    district: 'Gwalior',
    ward_area: 'City Center',
    department: 'Sanitation',
    description:
      'Sabhi public garbage bins full ho chuke hain, safai karamchari kachra uthane nahi aa rahe.',
    status: 'Open',
    latitude: 26.2111,
    longitude: 78.1758,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },

  // Jabalpur - Wright Town (Sanitation)
  {
    citizen_name: 'Nitin Dubey',
    district: 'Jabalpur',
    ward_area: 'Wright Town',
    department: 'Sanitation',
    description:
      'Wright Town stadium ke paas nali jaam hone se ganda pani sadak par beh raha hai, aane-jaane mein dikkat ho rahi hai.',
    status: 'Open',
    latitude: 23.1645,
    longitude: 79.9278,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },
  {
    citizen_name: 'Shruti Mishra',
    district: 'Jabalpur',
    ward_area: 'Wright Town',
    department: 'Sanitation',
    description:
      'Wright Town main gali mein drainage aur kachra block hone se macchar bahut badh gaye hain, turant safai karwayein.',
    status: 'Open',
    latitude: 23.1659,
    longitude: 79.9291,
    proof_image_url: null,
    ai_verification_note: null,
    citizen_verified_count: 0,
    cluster_id: null,
  },
];

/**
 * Resets existing demo rows and inserts 15 realistic Madhya Pradesh civic
 * complaints so the dashboard and AI clustering pipeline start cleanly.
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
    // Delete complaints before clusters to respect any cluster_id foreign key.
    const { error: deleteComplaintsError } = await supabase
      .from('complaints')
      .delete()
      .not('id', 'is', null);

    let rowsToInsert = DEMO_COMPLAINTS;

    if (deleteComplaintsError) {
      // If DELETE is restricted by RLS, avoid duplicates by skipping existing descriptions.
      const { data: existingRows, error: fetchError } = await supabase
        .from('complaints')
        .select('description');

      if (fetchError) {
        return NextResponse.json(
          {
            success: false,
            error: `Failed to clear or inspect complaints: ${fetchError.message}`,
          },
          { status: 500 }
        );
      }

      const existingDescriptions = new Set(
        (existingRows ?? []).map((row) => row.description as string)
      );
      rowsToInsert = DEMO_COMPLAINTS.filter(
        (item) => !existingDescriptions.has(item.description)
      );
    } else {
      const { error: deleteClustersError } = await supabase
        .from('root_cause_clusters')
        .delete()
        .not('id', 'is', null);

      if (deleteClustersError) {
        console.warn(
          'Could not clear root_cause_clusters during seed:',
          deleteClustersError.message
        );
      }
    }

    if (rowsToInsert.length === 0) {
      return NextResponse.json({
        success: true,
        count: 0,
      });
    }

    const { data: inserted, error: insertError } = await supabase
      .from('complaints')
      .insert(rowsToInsert)
      .select();

    if (insertError) {
      return NextResponse.json(
        {
          success: false,
          error: `Failed to insert seed complaints: ${insertError.message}`,
        },
        { status: 500 }
      );
    }

    return NextResponse.json({
      success: true,
      count: inserted?.length ?? 0,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : 'Unexpected error during seeding.';
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
