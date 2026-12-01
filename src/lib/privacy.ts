const EMAIL_PATTERN = /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi;
const AADHAAR_PATTERN = /\b\d{4}(?:[ -]?\d{4}){2}\b/g;
const PHONE_PATTERN = /(?<!\d)(?:\+?91[ .-]?)?[6-9]\d(?:[ .-]?\d){8}(?!\d)/g;

export function maskPII(value: string): string {
  return value
    .replace(AADHAAR_PATTERN, '[ID redacted]')
    .replace(EMAIL_PATTERN, '[email redacted]')
    .replace(PHONE_PATTERN, '[phone redacted]');
}

export function maskCitizenName(fullName: string): string {
  const parts = fullName.normalize('NFKC').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'C***';
  return parts.map((part) => `${Array.from(part)[0]}***`).join(' ');
}
