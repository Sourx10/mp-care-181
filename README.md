
# MP-Care 181

MP-Care is a Madhya Pradesh civic grievance operations portal for CM Helpline 181. It supports officer review of recurring complaint patterns, district-level map monitoring, field proof submission, and citizen confirmation of completed work.

## Architecture Overview

- `src/app/page.tsx` is the force-dynamic route entry and renders the client-side `PlatformShell`.
- `src/app/PlatformShell.tsx` owns Supabase initial loading, Realtime subscriptions, theme persistence, and switching between officer and citizen/field views.
- `src/components/dashboard/OfficerDashboard.tsx` presents complaint and cluster metrics, filters, map, officer feedback, call simulation, and printable draft work orders.
- `src/components/dashboard/RealMPMap.tsx` is the client-only Leaflet map using standard OpenStreetMap tiles.
- `src/components/mobile/MobileApp.tsx` provides complaint intake, field proof, and citizen audit workflows. `CitizenLocationMap.tsx` supplies the client-only location picker and audit maps.
- `src/app/api/seed/route.ts`, `src/app/api/analyze/route.ts`, and `src/app/api/verify-fix/route.ts` implement demo seeding, cluster analysis, and the proof/confirmation lifecycle.
- `src/lib/clustering.ts`, `src/lib/privacy.ts`, and `src/lib/api-validation.ts` contain reusable grouping, redaction, and bounded request parsing helpers.

The system uses Supabase for complaint and root-cause-cluster persistence. Gemini is used for cluster analysis and image-based field verification; deterministic fallback analysis remains available when the model call fails.

## Tech Stack

- Next.js App Router, React, TypeScript, and Tailwind CSS
- Supabase database and Realtime subscriptions
- Gemini API for root-cause analysis and proof-image review
- Leaflet / React Leaflet with standard OpenStreetMap tiles
- Framer Motion for interface transitions
- Vitest for unit and route-handler tests

## Local Setup

Requirements: Node.js 20.19 or newer and npm.

1. Install dependencies:

	```bash
	npm ci
	```

2. Create `.env.local` in the project root and configure:

	```dotenv
	NEXT_PUBLIC_SUPABASE_URL=https://your-project.supabase.co
	NEXT_PUBLIC_SUPABASE_ANON_KEY=your-supabase-anon-key
	GEMINI_API_KEY=your-gemini-api-key
	```

	Use a Supabase anon/public key protected by suitable Row Level Security policies. Never put a Supabase service-role key or a Gemini key in a `NEXT_PUBLIC_*` variable or commit credentials.

3. Start the development server:

	```bash
	npm run dev
	```

4. Open [http://localhost:3000](http://localhost:3000).

The officer console can load the demo complaint set and run the root-cause analyzer. The citizen/field view supports grievance intake, location pinning, proof-image review, and citizen closure confirmation. Live map tiles require an internet connection and are subject to OpenStreetMap tile-use policies.

## API Contracts

- `POST /api/seed` accepts no body or an empty JSON object and loads the fixed demo dataset.
- `POST /api/analyze` accepts no body or an empty JSON object and analyzes open complaints grouped by normalized district, ward, department, and a 30-day episode window.
- `POST /api/verify-fix` accepts either `{ "complaintId": "<uuid>", "imageBase64": "<data-url-or-base64>" }` or `{ "complaintId": "<uuid>", "citizenAction": "confirm" }`. Actions cannot be combined. Proof images are limited to 4 MiB decoded and JPEG, PNG, WebP, or GIF.

All endpoints return JSON with a `success` boolean. Invalid JSON, unsupported fields, invalid IDs, and oversized payloads are rejected before database/model work.

## Security & Privacy Guardrails

- Global response headers deny framing, disable MIME sniffing, set a strict-origin referrer policy, and limit camera, geolocation, and microphone permissions to the same origin.
- API bodies are streamed with endpoint-specific byte limits. Verification validates UUIDs, allowed keys, mutually exclusive actions, image formats, valid base64, and decoded image size.
- Database writes use Supabase's client API. Production access must be protected by Row Level Security; this application does not use a service-role key in the browser.
- Citizen names are masked in the officer stream. Citizen names are omitted from Gemini clustering prompts. The shared `maskPII` utility redacts email addresses, Indian phone numbers, and Aadhaar-like numeric identifiers when processing free text.
- Complaint descriptions and model-generated text are rendered as React text, not injected as HTML. No request body or credential is intentionally written to application logs.
- CI uses placeholder environment values only to typecheck/build; configure real secrets in the deployment environment.

## Quality Checks

```bash
npm run lint
npm test
npx tsc --noEmit
npm run build
npm audit
```

Vitest tests cover spatial/temporal grouping, ward/department normalization, fallback analysis, PII masking, request validation, route error handling, and success response shapes. GitHub Actions runs install, lint, tests, and production build on pushes and pull requests.

