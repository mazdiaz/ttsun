import { performance } from 'node:perf_hooks';
import { GROQ_CHAT_COMPLETIONS_URL, GROQ_MODELS_URL } from './constants.mjs';
import { redactSecrets } from './redaction.mjs';

export const defaultSleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const defaultMonotonicNow = () => performance.now();
const defaultWallNow = () => Date.now();
const RETRYABLE_STATUSES = new Set([408, 425, 429, 500, 502, 503, 504]);
const MODEL_BLOCKING_STATUSES = new Set([400, 404, 405, 413, 415, 422]);

function headerValue(headers, name) {
  if (!headers) return null;
  if (typeof headers.get === 'function') return headers.get(name);
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === name);
  return key ? headers[key] : null;
}

/** Parse an HTTP Retry-After value (delta-seconds or HTTP-date) to milliseconds. */
export function parseRetryAfter(value, nowMs = Date.now()) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) return Math.round(Number(trimmed) * 1000);
  const dateMs = Date.parse(trimmed);
  if (!Number.isFinite(dateMs)) return null;
  return Math.max(0, dateMs - nowMs);
}

/** Parse Groq duration headers such as "2m59.56s", "7.66s", or "500ms". */
export function parseDurationMs(value) {
  if (typeof value !== 'string') return null;
  const compact = value.trim().replace(/\s+/g, '').toLowerCase();
  if (!compact) return null;
  const units = { ms: 1, s: 1000, m: 60000, h: 3600000, d: 86400000 };
  const token = /(\d+(?:\.\d+)?)(ms|s|m|h|d)/g;
  let total = 0;
  let consumed = 0;
  let match;
  while ((match = token.exec(compact)) !== null) {
    if (match.index !== consumed) return null;
    consumed = token.lastIndex;
    total += Number(match[1]) * units[match[2]];
  }
  if (consumed !== compact.length) return null;
  return Math.round(total);
}

function parseIntegerHeader(headers, name) {
  const value = headerValue(headers, name);
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
}

export function parseRateLimitHeaders(headers, nowMs = Date.now()) {
  return {
    retryAfterMs: parseRetryAfter(headerValue(headers, 'retry-after'), nowMs),
    resetRequestsMs: parseDurationMs(headerValue(headers, 'x-ratelimit-reset-requests')),
    resetTokensMs: parseDurationMs(headerValue(headers, 'x-ratelimit-reset-tokens')),
    limitRequests: parseIntegerHeader(headers, 'x-ratelimit-limit-requests'),
    remainingRequests: parseIntegerHeader(headers, 'x-ratelimit-remaining-requests'),
    limitTokens: parseIntegerHeader(headers, 'x-ratelimit-limit-tokens'),
    remainingTokens: parseIntegerHeader(headers, 'x-ratelimit-remaining-tokens'),
  };
}

function serverRetryDelayMs(headers, wallNow) {
  const rate = parseRateLimitHeaders(headers, wallNow());
  if (rate.retryAfterMs !== null) return rate.retryAfterMs;
  const resets = [rate.resetTokensMs, rate.resetRequestsMs].filter((value) => value !== null);
  return resets.length > 0 ? Math.min(...resets) : null;
}

function exponentialDelayMs(attempt, retryBaseDelayMs, maxRetryDelayMs) {
  const raw = retryBaseDelayMs * 2 ** Math.max(0, attempt - 1);
  return Math.min(raw, maxRetryDelayMs);
}

export function isQuotaExhaustedMessage(message, type = '') {
  const haystack = `${message ?? ''} ${type ?? ''}`;
  return /\b(?:per[- ]day|daily|rpd|tpd)\b|requests? per day|tokens? per day|exceeded your current quota|insufficient_quota|billing/i.test(
    haystack,
  );
}

export function isJsonGenerationFailure(message, code = '', type = '') {
  const haystack = `${message ?? ''}\n${code ?? ''}\n${type ?? ''}`;
  return (
    /\bfailed to (?:generate|validate) json\b/i.test(haystack) ||
    /\bjson (?:generation|validation) (?:failed|failure)\b/i.test(haystack) ||
    /\b(?:json_validate_failed|json_generation_failed)\b/i.test(haystack)
  );
}

function extractProviderError(payload, text, statusText) {
  let message = null;
  let type = '';
  let code = '';
  if (payload && typeof payload === 'object') {
    const error = payload.error;
    if (error && typeof error === 'object') {
      if (typeof error.message === 'string') message = error.message;
      if (typeof error.type === 'string') type = error.type;
      if (typeof error.code === 'string') code = error.code;
      if (!type && code) type = code;
    } else if (typeof payload.message === 'string') {
      message = payload.message;
    }
  }
  if (!message) {
    const trimmed = typeof text === 'string' ? text.trim() : '';
    message = trimmed ? trimmed.slice(0, 1000) : statusText || 'Unknown API error';
  }
  return { message, type, code };
}

function parseJsonText(text) {
  try {
    return { ok: true, value: JSON.parse(String(text).replace(/^\uFEFF/u, '')) };
  } catch {
    return { ok: false, value: null };
  }
}

function timeoutSignal(timeoutMs) {
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) return undefined;
  if (typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function') {
    return AbortSignal.timeout(timeoutMs);
  }
  return undefined;
}

function authHeaders(apiKey) {
  return {
    Authorization: `Bearer ${apiKey}`,
    'Content-Type': 'application/json',
    Accept: 'application/json',
  };
}

function normalizeMaxRetries(value) {
  return Number.isInteger(value) && value >= 0 ? value : 3;
}

/**
 * Call the chat completions endpoint with bounded retries. Returns a result
 * object instead of throwing for API, network, timeout, and HTTP errors.
 * Headers and the API key are never included in the returned value or errors.
 */
export async function requestCompletion({
  apiKey,
  body,
  fetchImpl = globalThis.fetch,
  sleep = defaultSleep,
  now = defaultMonotonicNow,
  wallNow = defaultWallNow,
  maxRetries = 3,
  retryBaseDelayMs = 2000,
  maxRetryDelayMs = 60000,
  timeoutMs = 60000,
  onRetry = null,
}) {
  if (!apiKey) throw new Error('API key is required for a live request');
  if (typeof fetchImpl !== 'function') throw new Error('A fetch implementation is required');
  const retriesAllowed = normalizeMaxRetries(maxRetries);
  let attempt = 0;

  for (;;) {
    attempt += 1;
    const startedAt = now();
    let response;
    let text = '';
    try {
      response = await fetchImpl(GROQ_CHAT_COMPLETIONS_URL, {
        method: 'POST',
        headers: authHeaders(apiKey),
        body: JSON.stringify(body),
        signal: timeoutSignal(timeoutMs),
      });
      text = await response.text();
    } catch (error) {
      const latencyMs = Math.max(0, Math.round(now() - startedAt));
      const isTimeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      const code = isTimeout ? 'request_timeout' : 'network_error';
      const message = redactSecrets(
        isTimeout ? `Request timed out after ${timeoutMs} ms` : error?.message || 'Network request failed',
        [apiKey],
      );
      const retryable = true;
      if (attempt <= retriesAllowed) {
        const delayMs = exponentialDelayMs(attempt, retryBaseDelayMs, maxRetryDelayMs);
        if (onRetry) {
          await onRetry({ attempt, nextAttempt: attempt + 1, delayMs, reason: code, httpStatus: null });
        }
        if (delayMs > 0) await sleep(delayMs);
        continue;
      }
      return {
        ok: false,
        httpStatus: null,
        retryCount: attempt - 1,
        latencyMs,
        payload: null,
        error: {
          code,
          message,
          type: isTimeout ? 'timeout' : 'network_error',
          retryable,
          stopRun: false,
          blockModel: false,
        },
      };
    }

    const latencyMs = Math.max(0, Math.round(now() - startedAt));
    const httpStatus = response.status;
    const parsed = parseJsonText(text);
    const payload = parsed.ok ? parsed.value : null;

    if (response.ok) {
      const hasChoices = payload && Array.isArray(payload.choices) && payload.choices.length > 0;
      if (parsed.ok && hasChoices) {
        return {
          ok: true,
          httpStatus,
          retryCount: attempt - 1,
          latencyMs,
          payload,
          error: null,
        };
      }
      const code = 'invalid_api_response';
      const message = redactSecrets(
        parsed.ok
          ? 'API response did not contain a non-empty choices array'
          : 'API response body was not valid JSON',
        [apiKey],
      );
      if (attempt <= retriesAllowed) {
        const delayMs = exponentialDelayMs(attempt, retryBaseDelayMs, maxRetryDelayMs);
        if (onRetry) {
          await onRetry({ attempt, nextAttempt: attempt + 1, delayMs, reason: code, httpStatus });
        }
        if (delayMs > 0) await sleep(delayMs);
        continue;
      }
      return {
        ok: false,
        httpStatus,
        retryCount: attempt - 1,
        latencyMs,
        payload: null,
        error: {
          code,
          message,
          type: 'invalid_response',
          retryable: true,
          stopRun: false,
          blockModel: false,
        },
      };
    }

    const providerError = extractProviderError(payload, text, response.statusText);
    const message = redactSecrets(providerError.message, [apiKey]);
    const type = redactSecrets(providerError.type, [apiKey]);
    const providerCode = redactSecrets(providerError.code, [apiKey]);

    if (httpStatus === 429) {
      const quotaExhausted = isQuotaExhaustedMessage(message, type);
      const headerDelayMs = serverRetryDelayMs(response.headers, wallNow);
      const delayMs = headerDelayMs ?? exponentialDelayMs(attempt, retryBaseDelayMs, maxRetryDelayMs);
      const canWait = delayMs <= maxRetryDelayMs;
      if (!quotaExhausted && attempt <= retriesAllowed && canWait) {
        if (onRetry) {
          await onRetry({
            attempt,
            nextAttempt: attempt + 1,
            delayMs,
            reason: 'rate_limit_exceeded',
            httpStatus,
          });
        }
        if (delayMs > 0) await sleep(delayMs);
        continue;
      }
      return {
        ok: false,
        httpStatus,
        retryCount: attempt - 1,
        latencyMs,
        payload: null,
        error: {
          code: quotaExhausted ? 'quota_exhausted' : 'rate_limit_exceeded',
          message,
          type: type || 'rate_limit',
          retryable: true,
          stopRun: true,
          blockModel: false,
          quotaExhausted,
          retryAfterMs: delayMs,
        },
      };
    }

    if (RETRYABLE_STATUSES.has(httpStatus)) {
      const headerDelayMs = serverRetryDelayMs(response.headers, wallNow);
      const delayMs = headerDelayMs ?? exponentialDelayMs(attempt, retryBaseDelayMs, maxRetryDelayMs);
      if (attempt <= retriesAllowed && delayMs <= maxRetryDelayMs) {
        if (onRetry) {
          await onRetry({
            attempt,
            nextAttempt: attempt + 1,
            delayMs,
            reason: 'server_error',
            httpStatus,
          });
        }
        if (delayMs > 0) await sleep(delayMs);
        continue;
      }
      return {
        ok: false,
        httpStatus,
        retryCount: attempt - 1,
        latencyMs,
        payload: null,
        error: {
          code: 'server_error',
          message,
          type: type || 'server_error',
          retryable: true,
          stopRun: false,
          blockModel: false,
        },
      };
    }

    if (httpStatus === 401 || httpStatus === 403) {
      return {
        ok: false,
        httpStatus,
        retryCount: attempt - 1,
        latencyMs,
        payload: null,
        error: {
          code: 'authentication_error',
          message,
          type: type || 'authentication_error',
          retryable: false,
          stopRun: true,
          blockModel: false,
        },
      };
    }

    if (httpStatus === 402) {
      return {
        ok: false,
        httpStatus,
        retryCount: attempt - 1,
        latencyMs,
        payload: null,
        error: {
          code: 'billing_error',
          message,
          type: type || 'billing_error',
          retryable: false,
          stopRun: true,
          blockModel: false,
        },
      };
    }

    // Groq can return HTTP 400 with this body when JSON mode generation fails
    // for a particular prompt. It is request-specific and non-deterministic,
    // not a model configuration error, so retry it with the normal bounded
    // backoff and never block the model because of it.
    if (httpStatus === 400 && isJsonGenerationFailure(message, providerCode, type)) {
      const headerDelayMs = serverRetryDelayMs(response.headers, wallNow);
      const delayMs = headerDelayMs ?? exponentialDelayMs(attempt, retryBaseDelayMs, maxRetryDelayMs);
      if (attempt <= retriesAllowed && delayMs <= maxRetryDelayMs) {
        if (onRetry) {
          await onRetry({
            attempt,
            nextAttempt: attempt + 1,
            delayMs,
            reason: 'json_generation_failed',
            httpStatus,
          });
        }
        if (delayMs > 0) await sleep(delayMs);
        continue;
      }
      return {
        ok: false,
        httpStatus,
        retryCount: attempt - 1,
        latencyMs,
        payload: null,
        error: {
          code: 'json_generation_failed',
          message,
          type: type || providerCode || 'json_generation_error',
          retryable: true,
          stopRun: false,
          blockModel: false,
        },
      };
    }

    const lowerMessage = message.toLowerCase();
    let code = httpStatus === 404 ? 'model_not_found' : 'invalid_request';
    if (
      httpStatus === 400 &&
      /unsupported|not support|unknown (?:parameter|field)|invalid (?:parameter|field)|unrecognized/.test(lowerMessage)
    ) {
      code = 'unsupported_parameter';
    } else if (httpStatus >= 500) {
      code = 'server_error';
    } else if (httpStatus < 400) {
      code = 'client_error';
    }

    return {
      ok: false,
      httpStatus,
      retryCount: attempt - 1,
      latencyMs,
      payload: null,
      error: {
        code,
        message,
        type: type || 'client_error',
        retryable: false,
        stopRun: false,
        blockModel: MODEL_BLOCKING_STATUSES.has(httpStatus),
      },
    };
  }
}

/**
 * Check which models are available to the account before making generation
 * requests. This uses the read-only model discovery endpoint and never
 * includes credentials in its return value.
 */
export async function discoverModels({
  apiKey,
  fetchImpl = globalThis.fetch,
  sleep = defaultSleep,
  now = defaultMonotonicNow,
  wallNow = defaultWallNow,
  maxRetries = 3,
  retryBaseDelayMs = 2000,
  maxRetryDelayMs = 60000,
  timeoutMs = 60000,
  onRetry = null,
}) {
  if (!apiKey) throw new Error('API key is required for model discovery');
  if (typeof fetchImpl !== 'function') throw new Error('A fetch implementation is required');
  const retriesAllowed = normalizeMaxRetries(maxRetries);
  let attempt = 0;

  for (;;) {
    attempt += 1;
    const startedAt = now();
    let response;
    let text = '';
    try {
      response = await fetchImpl(GROQ_MODELS_URL, {
        method: 'GET',
        headers: authHeaders(apiKey),
        signal: timeoutSignal(timeoutMs),
      });
      text = await response.text();
    } catch (error) {
      const isTimeout = error?.name === 'TimeoutError' || error?.name === 'AbortError';
      const code = isTimeout ? 'request_timeout' : 'network_error';
      const message = redactSecrets(
        isTimeout ? `Request timed out after ${timeoutMs} ms` : error?.message || 'Network request failed',
        [apiKey],
      );
      const httpStatus = null;
      if (attempt <= retriesAllowed) {
        const delayMs = exponentialDelayMs(attempt, retryBaseDelayMs, maxRetryDelayMs);
        if (onRetry) {
          await onRetry({ attempt, nextAttempt: attempt + 1, delayMs, reason: code, httpStatus });
        }
        if (delayMs > 0) await sleep(delayMs);
        continue;
      }
      return {
        ok: false,
        httpStatus,
        retryCount: attempt - 1,
        latencyMs: Math.max(0, Math.round(now() - startedAt)),
        modelIds: [],
        error: {
          code,
          message,
          type: isTimeout ? 'timeout' : 'network_error',
          retryable: true,
          stopRun: false,
          blockModel: false,
        },
      };
    }

    const latencyMs = Math.max(0, Math.round(now() - startedAt));
    const httpStatus = response.status;
    const parsed = parseJsonText(text);
    const payload = parsed.ok ? parsed.value : null;

    if (response.ok) {
      const data = payload && Array.isArray(payload.data) ? payload.data : null;
      if (data) {
        const modelIds = data
          .map((entry) => (entry && typeof entry.id === 'string' ? entry.id : null))
          .filter(Boolean);
        return {
          ok: true,
          httpStatus,
          retryCount: attempt - 1,
          latencyMs,
          modelIds,
          error: null,
        };
      }
      const message = redactSecrets('Model discovery response did not contain a data array', [apiKey]);
      if (attempt <= retriesAllowed) {
        const delayMs = exponentialDelayMs(attempt, retryBaseDelayMs, maxRetryDelayMs);
        if (onRetry) {
          await onRetry({ attempt, nextAttempt: attempt + 1, delayMs, reason: 'invalid_api_response', httpStatus });
        }
        if (delayMs > 0) await sleep(delayMs);
        continue;
      }
      return {
        ok: false,
        httpStatus,
        retryCount: attempt - 1,
        latencyMs,
        modelIds: [],
        error: {
          code: 'invalid_api_response',
          message,
          type: 'invalid_response',
          retryable: true,
          stopRun: false,
          blockModel: false,
        },
      };
    }

    const providerError = extractProviderError(payload, text, response.statusText);
    const message = redactSecrets(providerError.message, [apiKey]);
    const type = redactSecrets(providerError.type, [apiKey]);
    const isRateLimit = httpStatus === 429;
    const retryable = RETRYABLE_STATUSES.has(httpStatus);

    if (retryable) {
      const quotaExhausted = isRateLimit && isQuotaExhaustedMessage(message, type);
      const headerDelayMs = serverRetryDelayMs(response.headers, wallNow);
      const delayMs = headerDelayMs ?? exponentialDelayMs(attempt, retryBaseDelayMs, maxRetryDelayMs);
      if (!quotaExhausted && attempt <= retriesAllowed && delayMs <= maxRetryDelayMs) {
        if (onRetry) {
          await onRetry({
            attempt,
            nextAttempt: attempt + 1,
            delayMs,
            reason: isRateLimit ? 'rate_limit_exceeded' : 'server_error',
            httpStatus,
          });
        }
        if (delayMs > 0) await sleep(delayMs);
        continue;
      }
      return {
        ok: false,
        httpStatus,
        retryCount: attempt - 1,
        latencyMs,
        modelIds: [],
        error: {
          code: quotaExhausted ? 'quota_exhausted' : isRateLimit ? 'rate_limit_exceeded' : 'server_error',
          message,
          type: type || (isRateLimit ? 'rate_limit' : 'server_error'),
          retryable: true,
          stopRun: false,
          blockModel: false,
        },
      };
    }

    const code =
      httpStatus === 401 || httpStatus === 403 ? 'authentication_error' : 'model_discovery_error';
    return {
      ok: false,
      httpStatus,
      retryCount: attempt - 1,
      latencyMs,
      modelIds: [],
      error: {
        code,
        message,
        type: type || 'client_error',
        retryable: false,
        stopRun: false,
        blockModel: false,
      },
    };
  }
}
