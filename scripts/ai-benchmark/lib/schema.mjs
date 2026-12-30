import { TASKS } from './constants.mjs';

export function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function countWords(text) {
  if (typeof text !== 'string') return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/u).length;
}

export function explanationWordCount(parsed) {
  if (!isPlainObject(parsed)) return null;
  const fields = ['meaning', 'usage', 'nuance'];
  if (!fields.every((field) => typeof parsed[field] === 'string')) return null;
  return fields.reduce((total, field) => total + countWords(parsed[field]), 0);
}

/**
 * Validate the final assistant content for a task. Reasoning fields are never
 * passed here: only choices[0].message.content is a final response.
 */
export function validateStructuredResponse(task, content) {
  if (!TASKS.includes(task)) {
    return { valid: false, parsed: null, errors: [`unknown task: ${String(task)}`] };
  }
  if (typeof content !== 'string') {
    return { valid: false, parsed: null, errors: ['response content is not a string'] };
  }
  const trimmed = content.replace(/^\uFEFF/u, '').trim();
  if (!trimmed) {
    return { valid: false, parsed: null, errors: ['response content is empty'] };
  }

  let parsed;
  try {
    parsed = JSON.parse(trimmed);
  } catch (error) {
    return {
      valid: false,
      parsed: null,
      errors: [`invalid JSON: ${error.message}`],
    };
  }

  if (!isPlainObject(parsed)) {
    return { valid: false, parsed: null, errors: ['response must be a JSON object'] };
  }

  const errors = [];
  const keys = Object.keys(parsed);
  if (task === 'explanation') {
    const required = ['meaning', 'usage', 'nuance'];
    for (const key of required) {
      if (!(key in parsed)) errors.push(`missing required key: ${key}`);
    }
    for (const key of keys) {
      if (!required.includes(key)) errors.push(`unexpected key: ${key}`);
    }
    for (const key of required) {
      if (key in parsed && typeof parsed[key] !== 'string') {
        errors.push(`${key} must be a string`);
      }
    }
    if (typeof parsed.meaning === 'string' && !parsed.meaning.trim()) {
      errors.push('meaning must not be empty');
    }
    if (typeof parsed.usage === 'string' && !parsed.usage.trim()) {
      errors.push('usage must not be empty');
    }
  } else {
    const required = ['translation'];
    for (const key of required) {
      if (!(key in parsed)) errors.push(`missing required key: ${key}`);
    }
    for (const key of keys) {
      if (!required.includes(key)) errors.push(`unexpected key: ${key}`);
    }
    if ('translation' in parsed && typeof parsed.translation !== 'string') {
      errors.push('translation must be a string');
    }
    if (typeof parsed.translation === 'string' && !parsed.translation.trim()) {
      errors.push('translation must not be empty');
    }
  }

  return {
    valid: errors.length === 0,
    parsed,
    errors,
  };
}
