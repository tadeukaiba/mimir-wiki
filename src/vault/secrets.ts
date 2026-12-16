import { createHash } from 'node:crypto';

/** `excerpt` is masked for messages; `fingerprint` identifies the full value for comparisons. */
export type CredentialHit = { kind: string; excerpt: string; fingerprint: string };

const fp = (s: string) => createHash('sha256').update(s).digest('hex');

const PATTERNS: { kind: string; re: RegExp }[] = [
  { kind: 'aws', re: /\bAKIA[0-9A-Z]{16}\b/g },
  { kind: 'api-key', re: /\bsk-(?:ant-)?[A-Za-z0-9_-]{20,}/g },
  { kind: 'github', re: /\bgh[pousr]_[A-Za-z0-9]{36,}/g },
  { kind: 'github', re: /\bgithub_pat_\w{22,}/g },
  { kind: 'slack', re: /\bxox[abprs]-[A-Za-z0-9-]{10,}/g },
  { kind: 'jwt', re: /\beyJ[\w-]{8,}\.[\w-]{8,}\.[\w-]{8,}/g },
  { kind: 'private-key', re: /-----BEGIN [A-Z ]*PRIVATE KEY-----/g },
  {
    kind: 'secret-field',
    re: /\b(?:senha|password|passwd|pwd|token|secret|api[_-]?key)\b\s*[:=]\s*\S{6,}/gi,
  },
];

const CARD_CANDIDATE = /(?<![\d./])\d(?:[ -]?\d){12,18}(?![\d./])/g;

function luhn(digits: string): boolean {
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

/** Card networks by prefix and length, so long phone numbers or IDs that pass Luhn by chance are not flagged. */
function looksLikeCard(d: string): boolean {
  const n = d.length;
  if (/^4/.test(d)) return n === 13 || n === 16 || n === 19;
  if (/^(5[1-5]|222[1-9]|22[3-9]\d|2[3-6]\d\d|27[01]\d|2720)/.test(d)) return n === 16;
  if (/^3[47]/.test(d)) return n === 15;
  if (/^3(0[0-5]|[68])/.test(d)) return n === 14;
  if (/^(6011|65|64[4-9]|636368|438935|504175|451416|636297|5067|4576|4011|506699)/.test(d)) {
    return n >= 16 && n <= 19;
  }
  if (/^35(2[89]|[3-8]\d)/.test(d)) return n >= 16 && n <= 19;
  return false;
}

const mask = (s: string) => `${s.slice(0, 4)}…`;

/** Finds credentials (things that grant access). Personal data such as CPF, CNPJ or phones is not flagged. */
export function scanCredentials(text: string): CredentialHit[] {
  const hits: CredentialHit[] = [];
  for (const { kind, re } of PATTERNS) {
    for (const m of text.matchAll(re))
      hits.push({ kind, excerpt: mask(m[0]), fingerprint: fp(m[0]) });
  }
  for (const m of text.matchAll(CARD_CANDIDATE)) {
    const digits = m[0].replace(/[ -]/g, '');
    if (looksLikeCard(digits) && luhn(digits))
      hits.push({ kind: 'card', excerpt: mask(digits), fingerprint: fp(digits) });
  }
  return hits;
}
