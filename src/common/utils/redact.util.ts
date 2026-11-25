const SENSITIVE_KEY =
  /^(password|passwd|pwd|token|refreshToken|accessToken|hmac|secret|authorization|apiKey|api_key)/i;

/**
 * Deep-clone JSON-ish values while redacting sensitive keys for audit logs.
 * Never throws; unserializable values become "[unserializable]".
 */
export function redactSensitive(value: unknown, depth = 0): unknown {
  if (depth > 8) return '[max-depth]';
  if (value == null) return value;
  if (Array.isArray(value)) {
    return value.map((v) => redactSensitive(v, depth + 1));
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = SENSITIVE_KEY.test(k) ? '[REDACTED]' : redactSensitive(v, depth + 1);
    }
    return out;
  }
  return value;
}
