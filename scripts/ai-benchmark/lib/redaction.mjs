const REDACTED = '[REDACTED]';

/**
 * Remove known secret values and common credential patterns from text that
 * may be stored in results or printed. Never pass headers or environment dumps
 * through logging in the first place.
 */
export function redactSecrets(value, secrets = []) {
  let text = String(value ?? '');
  for (const secret of secrets) {
    if (typeof secret !== 'string' || secret.length === 0) continue;
    text = text.split(secret).join(REDACTED);
  }
  // Groq API keys use the gsk_ prefix.
  text = text.replace(/\bgsk_[A-Za-z0-9_-]{8,}\b/g, REDACTED);
  // Authorization headers and bearer tokens.
  text = text.replace(
    /(Authorization\s*[:=]\s*Bearer\s+)[^\s"',}]+/gi,
    `$1${REDACTED}`,
  );
  text = text.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]{8,}/gi, `$1${REDACTED}`);
  // Common secret-bearing JSON fields or key=value pairs.
  text = text.replace(
    /("?(?:api[_-]?key|authorization|access_token|x-api-key)"?\s*[:=]\s*"?)[^"\s,}]+/gi,
    `$1${REDACTED}`,
  );
  return text;
}
