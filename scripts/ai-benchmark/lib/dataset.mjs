import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { isPlainObject } from './schema.mjs';

export const DEFAULT_TEST_CASES_PATH = fileURLToPath(
  new URL('../test-cases.json', import.meta.url),
);

export const REQUIRED_STRING_FIELDS = [
  'id',
  'targetWord',
  'sentence',
  'category',
  'focus',
  'evaluationNotes',
];

export const REQUIRED_STRING_ARRAYS = [
  'acceptableInterpretations',
  'commonIncorrectInterpretations',
  'referenceTranslations',
];

function isNonEmptyString(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function targetAppearsInSentence(targetWord, sentence) {
  if (sentence.includes(targetWord)) return true;
  // Japanese verbs and adjectives inflect, so a dictionary-form target such as
  // やり過ごす or 堪える naturally appears as やり過ごした or 堪えた.
  if (targetWord.length >= 2) {
    const stem = targetWord.slice(0, -1);
    if (stem.length >= 2 && sentence.includes(stem)) return true;
  }
  return false;
}

export function validateDataset(data, { expectedCount = 20 } = {}) {
  const errors = [];
  if (!isPlainObject(data)) {
    return { valid: false, errors: ['dataset must be a JSON object'] };
  }
  if (data.version !== 1) errors.push('dataset version must be 1');
  if (!isNonEmptyString(data.language)) errors.push('language must be a non-empty string');
  if (!Array.isArray(data.cases) || data.cases.length === 0) {
    errors.push('cases must be a non-empty array');
    return { valid: false, errors };
  }
  if (expectedCount !== null && data.cases.length !== expectedCount) {
    errors.push(`dataset must contain exactly ${expectedCount} cases (found ${data.cases.length})`);
  }

  const ids = new Set();
  data.cases.forEach((testCase, index) => {
    const label = `cases[${index}]`;
    if (!isPlainObject(testCase)) {
      errors.push(`${label} must be an object`);
      return;
    }
    for (const field of REQUIRED_STRING_FIELDS) {
      if (!isNonEmptyString(testCase[field])) {
        errors.push(`${label}.${field} must be a non-empty string`);
      }
    }
    if (isNonEmptyString(testCase.id)) {
      if (!/^\d{2}$/.test(testCase.id)) {
        errors.push(`${label}.id must be a two-digit string`);
      }
      const expectedId = String(index + 1).padStart(2, '0');
      if (expectedId !== testCase.id) {
        errors.push(`${label}.id must be ${expectedId} to keep IDs stable and sequential`);
      }
      if (ids.has(testCase.id)) errors.push(`duplicate test case id: ${testCase.id}`);
      ids.add(testCase.id);
    }
    for (const field of REQUIRED_STRING_ARRAYS) {
      const value = testCase[field];
      if (!Array.isArray(value) || value.length === 0) {
        errors.push(`${label}.${field} must be a non-empty array`);
        continue;
      }
      value.forEach((item, itemIndex) => {
        if (!isNonEmptyString(item)) {
          errors.push(`${label}.${field}[${itemIndex}] must be a non-empty string`);
        }
      });
    }
    if (
      isNonEmptyString(testCase.targetWord) &&
      isNonEmptyString(testCase.sentence) &&
      !targetAppearsInSentence(testCase.targetWord, testCase.sentence)
    ) {
      errors.push(`${label}.targetWord must appear in sentence`);
    }
  });

  return { valid: errors.length === 0, errors };
}

export function datasetHash(data) {
  return createHash('sha256').update(JSON.stringify(data), 'utf8').digest('hex');
}

export async function loadDataset(filePath = DEFAULT_TEST_CASES_PATH) {
  const text = await readFile(filePath, 'utf8');
  let data;
  try {
    data = JSON.parse(text.replace(/^\uFEFF/u, ''));
  } catch (error) {
    throw new Error(`Could not parse test cases at ${filePath}: ${error.message}`);
  }
  const validation = validateDataset(data);
  if (!validation.valid) {
    throw new Error(`Invalid test case dataset at ${filePath}:\n- ${validation.errors.join('\n- ')}`);
  }
  return { dataset: data, hash: datasetHash(data) };
}
