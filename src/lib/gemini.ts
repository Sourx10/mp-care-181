import {
  GoogleGenerativeAI,
  SchemaType,
  type GenerationConfig,
} from '@google/generative-ai';
import type { ClusterAnalysisResult, UrgencyLevel } from '@/types';

const VALID_URGENCY_LEVELS: ReadonlySet<UrgencyLevel> = new Set([
  'Critical',
  'High',
  'Medium',
]);

const geminiApiKey = process.env.GEMINI_API_KEY ?? '';

export const genAI = new GoogleGenerativeAI(geminiApiKey);

const CLUSTER_GENERATION_CONFIG: GenerationConfig = {
  responseMimeType: 'application/json',
  responseSchema: {
    type: SchemaType.OBJECT,
    properties: {
      pattern_summary: {
        type: SchemaType.STRING,
        description:
          'Concise summary of the recurring issue across the citizen complaints.',
      },
      root_cause: {
        type: SchemaType.STRING,
        description:
          'Likely underlying infrastructural, operational, or systemic root cause.',
      },
      preventive_action: {
        type: SchemaType.STRING,
        description:
          'Concrete preventive or corrective action for municipal authorities.',
      },
      urgency_level: {
        type: SchemaType.STRING,
        format: 'enum',
        enum: ['Critical', 'High', 'Medium'],
        description: 'Overall urgency classification for the complaint cluster.',
      },
    },
    required: [
      'pattern_summary',
      'root_cause',
      'preventive_action',
      'urgency_level',
    ],
  },
};

function getConfiguredModel(generationConfig?: GenerationConfig) {
  const configuredKey = process.env.GEMINI_API_KEY;
  if (!configuredKey || configuredKey === 'YOUR_ACTUAL_GEMINI_KEY') {
    throw new Error(
      'GEMINI_API_KEY is not configured. Set a valid key in .env.local.'
    );
  }

  const client =
    configuredKey === geminiApiKey ? genAI : new GoogleGenerativeAI(configuredKey);

  return client.getGenerativeModel({
    model: 'gemini-2.5-flash',
    ...(generationConfig ? { generationConfig } : {}),
  });
}

function isUrgencyLevel(value: unknown): value is UrgencyLevel {
  return (
    typeof value === 'string' &&
    VALID_URGENCY_LEVELS.has(value as UrgencyLevel)
  );
}

function parseClusterAnalysis(rawText: string): ClusterAnalysisResult {
  // Strip optional markdown code fences in case the model wraps JSON output.
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');

  const parsed: unknown = JSON.parse(cleaned);
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error('Gemini response was not a JSON object.');
  }

  const record = parsed as Record<string, unknown>;
  const { pattern_summary, root_cause, preventive_action, urgency_level } =
    record;

  if (
    typeof pattern_summary !== 'string' ||
    !pattern_summary.trim() ||
    typeof root_cause !== 'string' ||
    !root_cause.trim() ||
    typeof preventive_action !== 'string' ||
    !preventive_action.trim() ||
    !isUrgencyLevel(urgency_level)
  ) {
    throw new Error(
      'Gemini response JSON is missing required cluster analysis fields.'
    );
  }

  return {
    pattern_summary: pattern_summary.trim(),
    root_cause: root_cause.trim(),
    preventive_action: preventive_action.trim(),
    urgency_level,
  };
}

/**
 * Analyzes a cluster of Hinglish, Hindi, or English civic complaints using
 * Gemini 2.5 Flash and returns structured root-cause and urgency insights.
 */
export async function analyzeComplaintsCluster(
  complaintsText: string
): Promise<ClusterAnalysisResult> {
  if (!complaintsText.trim()) {
    throw new Error('complaintsText must not be empty.');
  }

  const model = getConfiguredModel(CLUSTER_GENERATION_CONFIG);

  const prompt = [
    'You are an AI civic-operations analyst for Madhya Pradesh municipal governance (MP-Care).',
    'Analyze the following citizen complaints, which may be written in Hinglish, Hindi (Devanagari or Romanized), or English.',
    'Identify the shared pattern, diagnose the likely root cause, recommend a practical preventive action for officers, and assign urgency_level as "Critical", "High", or "Medium".',
    'Respond strictly with clean JSON in clear English.',
    '',
    'Complaints:',
    complaintsText,
  ].join('\n');

  const result = await model.generateContent(prompt);
  return parseClusterAnalysis(result.response.text());
}

export interface ParsedBase64Image {
  mimeType: string;
  base64Data: string;
  dataUrl: string;
}

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

function validateBase64Image(mimeType: string, base64Data: string) {
  const allowedMimeTypes = new Set([
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
  ]);
  if (!allowedMimeTypes.has(mimeType.toLowerCase())) {
    throw new Error('Image must be JPEG, PNG, WebP, or GIF.');
  }
  if (!/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(base64Data)) {
    throw new Error('Image base64 payload is malformed.');
  }
  const padding = base64Data.endsWith('==') ? 2 : base64Data.endsWith('=') ? 1 : 0;
  const byteLength = Math.floor((base64Data.length * 3) / 4) - padding;
  if (byteLength > MAX_IMAGE_BYTES) {
    throw new Error('Image must be 4 MB or smaller.');
  }
}

/**
 * Normalizes either a data URL (`data:image/...;base64,...`) or raw base64 string
 * into MIME type, clean base64 payload, and canonical data URL.
 */
export function parseBase64Image(imageBase64: string): ParsedBase64Image {
  const trimmed = imageBase64.trim();
  const dataUrlMatch = trimmed.match(
    /^data:(image\/[a-zA-Z0-9.+-]+);base64,([\s\S]+)$/
  );

  if (dataUrlMatch) {
    const mimeType = dataUrlMatch[1];
    const base64Data = dataUrlMatch[2].replace(/\s+/g, '');
    if (!base64Data) {
      throw new Error('Image base64 payload is empty.');
    }
    validateBase64Image(mimeType, base64Data);
    return {
      mimeType,
      base64Data,
      dataUrl: `data:${mimeType};base64,${base64Data}`,
    };
  }

  const base64Data = trimmed.replace(/\s+/g, '');
  if (!base64Data) {
    throw new Error('Image base64 payload is empty.');
  }

  const mimeType = 'image/jpeg';
  validateBase64Image(mimeType, base64Data);
  return {
    mimeType,
    base64Data,
    dataUrl: `data:${mimeType};base64,${base64Data}`,
  };
}

export interface FixVerificationContext {
  department?: string;
  district?: string;
  ward_area?: string;
  description?: string;
}

/**
 * Uses Gemini 2.5 Flash Vision to inspect a field officer's proof photo and
 * assess whether the reported civic issue appears resolved.
 */
export async function verifyFixWithVision(
  imageBase64: string,
  context?: FixVerificationContext
): Promise<{ note: string; dataUrl: string }> {
  const { mimeType, base64Data, dataUrl } = parseBase64Image(imageBase64);
  const model = getConfiguredModel();

  const contextLines = [
    context?.department ? `Department: ${context.department}` : '',
    context?.district || context?.ward_area
      ? `Location: ${[context.ward_area, context.district].filter(Boolean).join(', ')}`
      : '',
    context?.description ? `Reported Issue: ${context.description}` : '',
  ].filter(Boolean);

  const prompt = [
    'You are an AI field-audit inspector for MP-Care civic grievance verification.',
    'Examine the attached proof photo submitted by a municipal field officer.',
    ...contextLines,
    'In 1-2 concise sentences, state whether the civic issue appears resolved in the photo and highlight any remaining concern for citizen verification.',
  ].join('\n');

  const result = await model.generateContent([
    prompt,
    {
      inlineData: {
        mimeType,
        data: base64Data,
      },
    },
  ]);

  const note = result.response.text().trim();
  if (!note) {
    throw new Error('Gemini Vision returned an empty verification note.');
  }

  return { note, dataUrl };
}
