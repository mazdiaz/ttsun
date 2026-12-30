import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  CANDIDATE_MODELS,
  GROQ_CHAT_COMPLETIONS_URL,
  GROQ_MODELS_URL,
  SYSTEM_PROMPTS,
  TASKS,
  buildRequestConfig,
} from '../lib/constants.mjs';
import { datasetHash, loadDataset, validateDataset } from '../lib/dataset.mjs';
import { BenchmarkError } from '../lib/errors.mjs';
import {
  discoverModels,
  isJsonGenerationFailure,
  parseDurationMs,
  parseRetryAfter,
  requestCompletion,
} from '../lib/groq.mjs';
import { aggregateRecords, buildAggregateScopes, median, percentileNearestRank } from '../lib/metrics.mjs';
import { redactSecrets } from '../lib/redaction.mjs';
import {
  renderCsvSummary,
  renderEvaluationWorksheet,
  renderMarkdownReport,
} from '../lib/reports.mjs';
import { buildMessages, buildRequestBody } from '../lib/request.mjs';
import { countWords, explanationWordCount, validateStructuredResponse } from '../lib/schema.mjs';
import {
  buildModelConfigs,
  buildPlan,
  buildRecord,
  resolveNewRunSelections,
  runBenchmark,
} from '../lib/benchmark.mjs';
import { parseCliArgs, runCli } from '../lib/cli.mjs';
import {
  CSV_FILENAME,
  REPORT_FILENAME,
  RESULTS_FILENAME,
  WORKSHEET_FILENAME,
  loadRun,
  saveRun,
} from '../lib/storage.mjs';

const { dataset } = await loadDataset();
const TEST_API_KEY = 'gsk_test_abcdefghijklmnopqrstuvwxyz0123456789';
const silentLogger = { info() {}, warn() {}, error() {} };
const JSON_GENERATION_400_MESSAGE =
  "Failed to generate JSON. Please adjust your prompt. See 'failed_generation' for more details.";

function jsonGenerationFailureResponse({ includeCode = false } = {}) {
  const error = {
    message: JSON_GENERATION_400_MESSAGE,
    type: 'invalid_request_error',
    param: null,
    failed_generation: '{"meaning": "cut off',
  };
  if (includeCode) error.code = 'json_validate_failed';
  return jsonResponse({ error }, { status: 400 });
}

async function makeTempDir(t, prefix = 'ttsun-ai-benchmark-') {
  const directory = await mkdtemp(path.join(os.tmpdir(), prefix));
  t.after(async () => {
    await rm(directory, { recursive: true, force: true });
  });
  return directory;
}

function usagePayload({ prompt = 100, completion = 50, total = 150, reasoning = null } = {}) {
  const usage = {
    prompt_tokens: prompt,
    completion_tokens: completion,
    total_tokens: total,
  };
  if (reasoning !== null) usage.completion_tokens_details = { reasoning_tokens: reasoning };
  return usage;
}

function apiPayload({
  content = '{}',
  includeContent = true,
  reasoning = undefined,
  finishReason = 'stop',
  usage = usagePayload(),
} = {}) {
  const message = { role: 'assistant' };
  if (includeContent) message.content = content;
  if (reasoning !== undefined) message.reasoning = reasoning;
  return {
    id: 'chatcmpl-test',
    object: 'chat.completion',
    model: 'test-model',
    choices: [{ index: 0, message, finish_reason: finishReason }],
    usage,
  };
}

function jsonResponse(payload, { status = 200, headers = {} } = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', ...headers },
  });
}

function okChat(content, options = {}) {
  return jsonResponse(apiPayload({ content, ...options }));
}

function taskOf(body) {
  return body.messages[0].content === SYSTEM_PROMPTS.explanation ? 'explanation' : 'translation';
}

function explanationCaseId(body) {
  const userContent = body.messages[1].content;
  return dataset.cases.find((testCase) => userContent.includes(testCase.sentence))?.id ?? null;
}

function validContentFor(body) {
  return taskOf(body) === 'explanation'
    ? JSON.stringify({
        meaning: `Contextual meaning from ${body.model}.`,
        usage: 'Natural usage explanation.',
        nuance: 'Relevant nuance for this context.',
      })
    : JSON.stringify({ translation: `Natural English translation from ${body.model}.` });
}

function mockApi({
  chatHandler = (body) => okChat(validContentFor(body)),
  modelsHandler = null,
  modelIds = CANDIDATE_MODELS,
} = {}) {
  const calls = { chat: [], discovery: [] };
  const fetchImpl = async (url, init) => {
    if (url === GROQ_MODELS_URL) {
      calls.discovery.push({ init });
      if (modelsHandler) return modelsHandler(calls.discovery.length, init);
      return jsonResponse({
        object: 'list',
        data: modelIds.map((id) => ({ id, object: 'model', owned_by: id.split('/')[0] })),
      });
    }
    if (url === GROQ_CHAT_COMPLETIONS_URL) {
      const body = JSON.parse(init.body);
      const entry = { body, init, headers: init.headers, index: calls.chat.length + 1 };
      calls.chat.push(entry);
      return chatHandler(body, entry, calls);
    }
    throw new Error(`Unexpected fetch URL in test: ${url}`);
  };
  return { fetchImpl, calls };
}

function responseFactories(responses) {
  let index = 0;
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, init });
    const factory = responses[Math.min(index, responses.length - 1)];
    index += 1;
    return factory(url, init);
  };
  return { fetchImpl, calls };
}

function retryNow() {
  let tick = 0;
  return () => {
    tick += 10;
    return tick;
  };
}

// ---------------------------------------------------------------------------
// Dataset
// ---------------------------------------------------------------------------

test('dataset validation accepts the shipped 20 cases and preserves Japanese text', () => {
  const validation = validateDataset(dataset);
  assert.equal(validation.valid, true);
  assert.deepEqual(validation.errors, []);
  assert.equal(dataset.cases.length, 20);
  assert.deepEqual(
    dataset.cases.map((testCase) => testCase.id),
    Array.from({ length: 20 }, (_, index) => String(index + 1).padStart(2, '0')),
  );
  assert.equal(dataset.cases[0].targetWord, '適当');
  assert.equal(dataset.cases[0].sentence, '彼は適当に返事をして、その場を立ち去った。');
  assert.equal(dataset.cases[19].sentence, 'まさか彼が来るとは思わなかった。');
  assert.match(datasetHash(dataset), /^[a-f0-9]{64}$/u);
  for (const testCase of dataset.cases) {
    for (const field of [
      'acceptableInterpretations',
      'commonIncorrectInterpretations',
      'referenceTranslations',
    ]) {
      assert.ok(Array.isArray(testCase[field]) && testCase[field].length > 0, `${testCase.id}.${field}`);
    }
  }
});

test('dataset validation rejects duplicates, missing fields, empty arrays and absent target words', () => {
  const clone = () => JSON.parse(JSON.stringify(dataset));

  const duplicateId = clone();
  duplicateId.cases[1].id = '01';
  assert.equal(validateDataset(duplicateId).valid, false);

  const missingField = clone();
  delete missingField.cases[4].evaluationNotes;
  assert.equal(validateDataset(missingField).valid, false);

  const emptyReferences = clone();
  emptyReferences.cases[7].referenceTranslations = [];
  assert.ok(validateDataset(emptyReferences).errors.some((error) => error.includes('referenceTranslations')));

  const absentTarget = clone();
  absentTarget.cases[0].targetWord = '存在しない語';
  assert.ok(validateDataset(absentTarget).errors.some((error) => error.includes('targetWord')));

  const shortDataset = clone();
  shortDataset.cases.pop();
  assert.ok(validateDataset(shortDataset).errors.some((error) => error.includes('exactly 20')));
});

// ---------------------------------------------------------------------------
// Structured response validation and parsing
// ---------------------------------------------------------------------------

test('structured response validation accepts valid explanation and translation objects', () => {
  const explanation = validateStructuredResponse(
    'explanation',
    JSON.stringify({
      meaning: 'Half-heartedly or carelessly',
      usage: 'Describes responding without much thought or effort.',
      nuance: '',
    }),
  );
  assert.equal(explanation.valid, true);
  assert.equal(explanation.parsed.meaning, 'Half-heartedly or carelessly');
  assert.equal(explanation.parsed.nuance, '');
  assert.equal(
    explanationWordCount(explanation.parsed),
    countWords('Half-heartedly or carelessly') +
      countWords('Describes responding without much thought or effort.'),
  );

  const withBom = validateStructuredResponse('translation', '\uFEFF  {"translation":"He left."}  ');
  assert.equal(withBom.valid, true);
  assert.equal(withBom.parsed.translation, 'He left.');
});

test('structured response validation rejects invalid JSON and invalid shapes', () => {
  const cases = [
    ['explanation', 'not json', 'invalid JSON'],
    ['explanation', '[]', 'JSON object'],
    ['explanation', 'null', 'JSON object'],
    ['explanation', '{"meaning":"x","usage":"y"}', 'missing required key: nuance'],
    ['explanation', '{"meaning":"x","usage":"y","nuance":"","extra":"z"}', 'unexpected key: extra'],
    ['explanation', '{"meaning":"","usage":"y","nuance":""}', 'meaning must not be empty'],
    ['explanation', '{"meaning":"x","usage":"   ","nuance":""}', 'usage must not be empty'],
    ['explanation', '{"meaning":"x","usage":"y","nuance":null}', 'nuance must be a string'],
    ['explanation', '{"meaning":1,"usage":"y","nuance":""}', 'meaning must be a string'],
    ['translation', '{"translation":""}', 'translation must not be empty'],
    ['translation', '{"translation":"   "}', 'translation must not be empty'],
    ['translation', '{"translation":42}', 'translation must be a string'],
    ['translation', '{"translation":"ok","extra":true}', 'unexpected key: extra'],
    ['translation', '{}', 'missing required key: translation'],
  ];
  for (const [task, content, expectedError] of cases) {
    const result = validateStructuredResponse(task, content);
    assert.equal(result.valid, false, content);
    assert.ok(
      result.errors.some((error) => error.includes(expectedError)),
      `${content} -> ${result.errors.join('; ')}`,
    );
  }
  assert.equal(validateStructuredResponse('translation', null).valid, false);
  assert.equal(validateStructuredResponse('unknown', '{}').valid, false);
});

// ---------------------------------------------------------------------------
// Request configuration, prompts, selections and CLI parsing
// ---------------------------------------------------------------------------

test('model parameters are compatible per model and all common settings match the spec', () => {
  const qwen = buildRequestConfig('qwen/qwen3.8-27b', 'explanation');
  assert.deepEqual(qwen, {
    temperature: 0.3,
    max_completion_tokens: 1024,
    stream: false,
    response_format: { type: 'json_object' },
    reasoning_format: 'hidden',
  });
  assert.equal('include_reasoning' in qwen, false);

  const qwenTranslation = buildRequestConfig('qwen/qwen3.8-27b', 'translation');
  assert.equal(qwenTranslation.temperature, 0.2);
  assert.equal(qwenTranslation.max_completion_tokens, 512);

  for (const model of ['openai/gpt-oss-120b', 'openai/gpt-oss-20b']) {
    const explanation = buildRequestConfig(model, 'explanation');
    assert.equal(explanation.temperature, 0.3);
    assert.equal(explanation.max_completion_tokens, 1024);
    assert.equal(explanation.stream, false);
    assert.deepEqual(explanation.response_format, { type: 'json_object' });
    assert.equal(explanation.include_reasoning, false);
    assert.equal('reasoning_format' in explanation, false);

    const translation = buildRequestConfig(model, 'translation');
    assert.equal(translation.temperature, 0.2);
    assert.equal(translation.max_completion_tokens, 512);
  }
});

test('model messages contain only task instructions, target word and sentence', () => {
  const testCase = dataset.cases[0];
  const explanation = buildMessages('explanation', testCase);
  assert.equal(explanation.length, 2);
  assert.equal(explanation[0].role, 'system');
  assert.equal(explanation[0].content, SYSTEM_PROMPTS.explanation);
  assert.match(explanation[1].content, /^Target word: 適当\nSentence: 彼は適当に返事をして、その場を立ち去った。$/u);

  const translation = buildMessages('translation', testCase);
  assert.equal(translation[0].content, SYSTEM_PROMPTS.translation);
  assert.equal(translation[1].content, testCase.sentence);

  const serialized = JSON.stringify([
    ...explanation,
    ...translation,
  ]);
  for (const secretReference of [
    testCase.evaluationNotes,
    ...testCase.acceptableInterpretations,
    ...testCase.commonIncorrectInterpretations,
    ...testCase.referenceTranslations,
  ]) {
    assert.equal(
      serialized.includes(secretReference),
      false,
      `reference material leaked into messages: ${secretReference}`,
    );
  }

  const requestConfig = buildRequestConfig('qwen/qwen3.8-27b', 'explanation');
  const body = buildRequestBody({
    model: 'qwen/qwen3.8-27b',
    task: 'explanation',
    testCase,
    requestConfig,
  });
  assert.equal(body.model, 'qwen/qwen3.8-27b');
  assert.deepEqual(body.messages, explanation);
  assert.equal(body.reasoning_format, 'hidden');
});

test('smoke and full selections produce 6 and 120 planned requests', () => {
  const smokeSelections = resolveNewRunSelections({ mode: 'smoke' }, dataset);
  assert.deepEqual(smokeSelections, {
    models: CANDIDATE_MODELS,
    caseIds: ['01'],
    tasks: TASKS,
  });
  const smokePlan = buildPlan(smokeSelections);
  assert.equal(smokePlan.length, 6);
  assert.deepEqual(
    [...new Set(smokePlan.map((entry) => entry.model))],
    CANDIDATE_MODELS,
  );
  assert.deepEqual(
    [...new Set(smokePlan.map((entry) => entry.task))],
    TASKS,
  );

  const smokeOtherCase = resolveNewRunSelections(
    { mode: 'smoke', caseIds: ['05'] },
    dataset,
  );
  assert.deepEqual(smokeOtherCase.caseIds, ['05']);

  assert.throws(
    () => resolveNewRunSelections({ mode: 'smoke', caseIds: ['01', '02'] }, dataset),
    /exactly one test case/,
  );
  assert.throws(
    () => resolveNewRunSelections({ mode: 'smoke', models: ['qwen/qwen3.8-27b'] }, dataset),
    /all three candidate models/,
  );
  assert.throws(
    () => resolveNewRunSelections({ mode: 'smoke', tasks: ['explanation'] }, dataset),
    /both tasks/,
  );

  const full = resolveNewRunSelections({ mode: 'full' }, dataset);
  assert.equal(full.caseIds.length, 20);
  assert.equal(buildPlan(full).length, 120);

  const filtered = resolveNewRunSelections(
    {
      mode: 'full',
      models: ['openai/gpt-oss-20b', 'qwen/qwen3.8-27b'],
      caseIds: ['03', '01'],
      tasks: ['translation'],
    },
    dataset,
  );
  assert.deepEqual(filtered.models, ['qwen/qwen3.8-27b', 'openai/gpt-oss-20b']);
  assert.deepEqual(filtered.caseIds, ['01', '03']);
  assert.deepEqual(filtered.tasks, ['translation']);
  assert.equal(buildPlan(filtered).length, 4);

  const configs = buildModelConfigs(CANDIDATE_MODELS);
  assert.deepEqual(configs['qwen/qwen3.8-27b'].explanation, buildRequestConfig('qwen/qwen3.8-27b', 'explanation'));
  assert.deepEqual(configs['openai/gpt-oss-20b'].translation, buildRequestConfig('openai/gpt-oss-20b', 'translation'));
});

test('CLI parsing supports modes, filters, ranges, custom results directory and resume targets', () => {
  assert.deepEqual(parseCliArgs(['--smoke']), { mode: 'smoke' });
  assert.deepEqual(parseCliArgs(['--smoke', '--cases', '5']), {
    mode: 'smoke',
    caseIds: ['05'],
  });

  const parsed = parseCliArgs([
    '--full',
    '--models',
    'openai/gpt-oss-20b,qwen/qwen3.8-27b',
    '--cases',
    '01,03,05-07',
    '--tasks',
    'translation',
    '--results-dir',
    'C:\\path with spaces\\結果',
    '--pacing-ms',
    '0',
    '--max-retries',
    '2',
    '--timeout-ms=15000',
  ]);
  assert.equal(parsed.mode, 'full');
  assert.deepEqual(parsed.models, ['qwen/qwen3.8-27b', 'openai/gpt-oss-20b']);
  assert.deepEqual(parsed.caseIds, ['01', '03', '05', '06', '07']);
  assert.deepEqual(parsed.tasks, ['translation']);
  assert.equal(parsed.resultsDir, 'C:\\path with spaces\\結果');
  assert.equal(parsed.pacingMs, 0);
  assert.equal(parsed.maxRetries, 2);
  assert.equal(parsed.timeoutMs, 15000);

  assert.deepEqual(parseCliArgs(['--resume', 'latest', '--pacing-ms', '250']), {
    mode: 'resume',
    resumeTarget: 'latest',
    pacingMs: 250,
  });
  assert.deepEqual(parseCliArgs(['--resume=2026-12-17-run-full', '--cases', '01-02']), {
    mode: 'resume',
    resumeTarget: '2026-12-17-run-full',
    caseIds: ['01', '02'],
  });
  assert.deepEqual(parseCliArgs(['--help']), { help: true });

  const invalidInvocations = [
    [[]],
    [['--smoke', '--full']],
    [['--smoke', '--resume', 'latest']],
    [['--smoke', '--cases', '01,02']],
    [['--smoke', '--models', 'qwen/qwen3.8-27b']],
    [['--smoke', '--tasks', 'explanation']],
    [['--full', '--cases', '05-03']],
    [['--full', '--cases', 'abc']],
    [['--full', '--tasks', 'summary']],
    [['--full', '--models', 'unknown/model']],
    [['--full', '--pacing-ms', '-1']],
    [['--full', '--max-retries', '11']],
    [['--full', '--timeout-ms', '0']],
    [['--full', '--unknown']],
    [['--resume']],
  ];
  for (const [argv] of invalidInvocations) {
    assert.throws(() => parseCliArgs(argv), BenchmarkError, JSON.stringify(argv));
  }
});

// ---------------------------------------------------------------------------
// Redaction and low-level HTTP retry behavior
// ---------------------------------------------------------------------------

test('secret redaction removes known keys, gsk tokens, bearer tokens and auth headers', () => {
  const raw = `key=${TEST_API_KEY} other=gsk_abcdefghijklmnop Authorization: Bearer topsecretvalue123 Bearer anothersecret456 "api_key":"jsonsecret"`;
  const redacted = redactSecrets(raw, [TEST_API_KEY]);
  assert.equal(redacted.includes(TEST_API_KEY), false);
  assert.equal(redacted.includes('gsk_abcdefghijklmnop'), false);
  assert.equal(redacted.includes('topsecretvalue123'), false);
  assert.equal(redacted.includes('anothersecret456'), false);
  assert.equal(redacted.includes('jsonsecret'), false);
  assert.ok(redacted.includes('[REDACTED]'));
  assert.equal(redactSecrets('ordinary benchmark text', [TEST_API_KEY]), 'ordinary benchmark text');
});

test('Retry-After and Groq duration headers are parsed correctly', () => {
  assert.equal(parseRetryAfter('2'), 2000);
  assert.equal(parseRetryAfter('0.5'), 500);
  const now = Date.UTC(2026, 0, 1, 0, 0, 0);
  assert.equal(parseRetryAfter('Thu, 01 Jan 2026 00:00:03 GMT', now), 3000);
  assert.equal(parseRetryAfter('not-a-date', now), null);
  assert.equal(parseRetryAfter(null), null);

  assert.equal(parseDurationMs('7.66s'), 7660);
  assert.equal(parseDurationMs('2m59.56s'), 179560);
  assert.equal(parseDurationMs('1h2m3s'), 3723000);
  assert.equal(parseDurationMs('500ms'), 500);
  assert.equal(parseDurationMs('nonsense'), null);
  assert.equal(parseDurationMs('1m junk'), null);
});

test('rate-limited requests honor Retry-After headers before retrying', async () => {
  const sleeps = [];
  const retries = [];
  const { fetchImpl, calls } = responseFactories([
    () =>
      jsonResponse(
        { error: { message: 'Rate limit reached for tokens per minute (TPM)', type: 'rate_limit_exceeded' } },
        { status: 429, headers: { 'Retry-After': '1', 'x-ratelimit-reset-tokens': '0.5s' } },
      ),
    () => okChat('{"translation":"ok"}'),
  ]);
  const result = await requestCompletion({
    apiKey: TEST_API_KEY,
    body: { model: 'test', messages: [] },
    fetchImpl,
    sleep: async (ms) => sleeps.push(ms),
    now: retryNow(),
    maxRetries: 3,
    retryBaseDelayMs: 100,
    maxRetryDelayMs: 60000,
    onRetry: (info) => retries.push(info),
  });
  assert.equal(result.ok, true);
  assert.equal(result.httpStatus, 200);
  assert.equal(result.retryCount, 1);
  assert.equal(result.latencyMs, 10);
  assert.deepEqual(sleeps, [1000]);
  assert.equal(retries.length, 1);
  assert.equal(retries[0].delayMs, 1000);
  assert.equal(retries[0].reason, 'rate_limit_exceeded');
  assert.equal(retries[0].httpStatus, 429);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].init.headers.Authorization, `Bearer ${TEST_API_KEY}`);
});

test('HTTP-date Retry-After and reset headers are respected when present', async () => {
  const wallNow = () => Date.UTC(2026, 0, 1, 0, 0, 0);
  const dateSleeps = [];
  const dateFetch = responseFactories([
    () =>
      jsonResponse(
        { error: { message: 'Rate limit reached', type: 'rate_limit_exceeded' } },
        { status: 429, headers: { 'Retry-After': 'Thu, 01 Jan 2026 00:00:03 GMT' } },
      ),
    () => okChat('{}'),
  ]);
  const dated = await requestCompletion({
    apiKey: TEST_API_KEY,
    body: {},
    fetchImpl: dateFetch.fetchImpl,
    sleep: async (ms) => dateSleeps.push(ms),
    now: retryNow(),
    wallNow,
    maxRetries: 1,
  });
  assert.equal(dated.ok, true);
  assert.deepEqual(dateSleeps, [3000]);

  const resetSleeps = [];
  const resetFetch = responseFactories([
    () =>
      jsonResponse(
        { error: { message: 'Rate limit reached', type: 'rate_limit_exceeded' } },
        {
          status: 429,
          headers: {
            'x-ratelimit-reset-tokens': '1.5s',
            'x-ratelimit-reset-requests': '1m',
          },
        },
      ),
    () => okChat('{}'),
  ]);
  const reset = await requestCompletion({
    apiKey: TEST_API_KEY,
    body: {},
    fetchImpl: resetFetch.fetchImpl,
    sleep: async (ms) => resetSleeps.push(ms),
    now: retryNow(),
    maxRetries: 1,
  });
  assert.equal(reset.ok, true);
  assert.deepEqual(resetSleeps, [1500]);
});

test('temporary server errors retry with bounded exponential backoff', async () => {
  const sleeps = [];
  const { fetchImpl, calls } = responseFactories([
    () => jsonResponse({ error: { message: 'temporarily unavailable' } }, { status: 503 }),
  ]);
  const result = await requestCompletion({
    apiKey: TEST_API_KEY,
    body: {},
    fetchImpl,
    sleep: async (ms) => sleeps.push(ms),
    now: retryNow(),
    maxRetries: 2,
    retryBaseDelayMs: 100,
    maxRetryDelayMs: 1000,
  });
  assert.equal(result.ok, false);
  assert.equal(result.httpStatus, 503);
  assert.equal(result.retryCount, 2);
  assert.equal(result.error.code, 'server_error');
  assert.equal(result.error.retryable, true);
  assert.equal(result.error.stopRun, false);
  assert.equal(calls.length, 3);
  assert.deepEqual(sleeps, [100, 200]);
});

test('network failures retry and then succeed or return a sanitized error', async () => {
  const sleeps = [];
  let calls = 0;
  const fetchImpl = async () => {
    calls += 1;
    if (calls === 1) throw new TypeError('fetch failed with socket reset');
    return okChat('{}');
  };
  const recovered = await requestCompletion({
    apiKey: TEST_API_KEY,
    body: {},
    fetchImpl,
    sleep: async (ms) => sleeps.push(ms),
    now: retryNow(),
    maxRetries: 1,
    retryBaseDelayMs: 50,
  });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.retryCount, 1);
  assert.deepEqual(sleeps, [50]);

  const secretError = new Error(`connect failed using ${TEST_API_KEY}`);
  const failed = await requestCompletion({
    apiKey: TEST_API_KEY,
    body: {},
    fetchImpl: async () => {
      throw secretError;
    },
    sleep: async () => {},
    now: retryNow(),
    maxRetries: 0,
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.error.code, 'network_error');
  assert.equal(failed.error.message.includes(TEST_API_KEY), false);
  assert.ok(failed.error.message.includes('[REDACTED]'));
});

test('permanent client errors are not retried and are classified for model blocking', async () => {
  let calls = 0;
  const authFetch = async () => {
    calls += 1;
    return jsonResponse(
      { error: { message: `Invalid API key ${TEST_API_KEY}`, type: 'invalid_request_error' } },
      { status: 401 },
    );
  };
  const auth = await requestCompletion({
    apiKey: TEST_API_KEY,
    body: {},
    fetchImpl: authFetch,
    sleep: async () => {},
    now: retryNow(),
    maxRetries: 5,
  });
  assert.equal(calls, 1);
  assert.equal(auth.error.code, 'authentication_error');
  assert.equal(auth.error.retryable, false);
  assert.equal(auth.error.stopRun, true);
  assert.equal(auth.error.message.includes(TEST_API_KEY), false);
  assert.ok(auth.error.message.includes('[REDACTED]'));

  let badCalls = 0;
  const unsupported = await requestCompletion({
    apiKey: TEST_API_KEY,
    body: {},
    fetchImpl: async () => {
      badCalls += 1;
      return jsonResponse(
        { error: { message: 'Unsupported parameter: reasoning_format', type: 'invalid_request_error' } },
        { status: 400 },
      );
    },
    sleep: async () => {},
    now: retryNow(),
    maxRetries: 5,
  });
  assert.equal(badCalls, 1);
  assert.equal(unsupported.error.code, 'unsupported_parameter');
  assert.equal(unsupported.error.retryable, false);
  assert.equal(unsupported.error.blockModel, true);
  assert.equal(unsupported.retryCount, 0);
});

test('HTTP 400 JSON generation failures retry with bounded backoff and can recover', async () => {
  assert.equal(isJsonGenerationFailure(JSON_GENERATION_400_MESSAGE), true);
  assert.equal(isJsonGenerationFailure('Failed to validate JSON output'), true);
  assert.equal(isJsonGenerationFailure('Bad request', 'json_validate_failed'), true);
  assert.equal(isJsonGenerationFailure('Unsupported parameter: reasoning_format'), false);

  const sleeps = [];
  const retries = [];
  const { fetchImpl, calls } = responseFactories([
    () => jsonGenerationFailureResponse(),
    () => jsonGenerationFailureResponse({ includeCode: true }),
    () => okChat('{"translation":"ok"}'),
  ]);
  const result = await requestCompletion({
    apiKey: TEST_API_KEY,
    body: {},
    fetchImpl,
    sleep: async (ms) => sleeps.push(ms),
    now: retryNow(),
    maxRetries: 2,
    retryBaseDelayMs: 100,
    maxRetryDelayMs: 1000,
    onRetry: (info) => retries.push(info),
  });
  assert.equal(result.ok, true);
  assert.equal(result.httpStatus, 200);
  assert.equal(result.retryCount, 2);
  assert.equal(calls.length, 3);
  assert.deepEqual(sleeps, [100, 200]);
  assert.deepEqual(
    retries.map((info) => ({
      reason: info.reason,
      httpStatus: info.httpStatus,
      delayMs: info.delayMs,
    })),
    [
      { reason: 'json_generation_failed', httpStatus: 400, delayMs: 100 },
      { reason: 'json_generation_failed', httpStatus: 400, delayMs: 200 },
    ],
  );
});

test('exhausted HTTP 400 JSON generation failures stay request-specific and never block the model', async () => {
  const sleeps = [];
  const { fetchImpl, calls } = responseFactories([
    () => jsonGenerationFailureResponse(),
  ]);
  const result = await requestCompletion({
    apiKey: TEST_API_KEY,
    body: {},
    fetchImpl,
    sleep: async (ms) => sleeps.push(ms),
    now: retryNow(),
    maxRetries: 2,
    retryBaseDelayMs: 100,
    maxRetryDelayMs: 1000,
  });
  assert.equal(calls.length, 3);
  assert.deepEqual(sleeps, [100, 200]);
  assert.equal(result.ok, false);
  assert.equal(result.httpStatus, 400);
  assert.equal(result.retryCount, 2);
  assert.equal(result.error.code, 'json_generation_failed');
  assert.equal(result.error.message, JSON_GENERATION_400_MESSAGE);
  assert.equal(result.error.retryable, true);
  assert.equal(result.error.stopRun, false);
  assert.equal(result.error.blockModel, false);
});

test('quota exhaustion and oversized Retry-After stop without retrying', async () => {
  const quotaSleeps = [];
  let quotaCalls = 0;
  const quota = await requestCompletion({
    apiKey: TEST_API_KEY,
    body: {},
    fetchImpl: async () => {
      quotaCalls += 1;
      return jsonResponse(
        {
          error: {
            message: 'Rate limit reached for requests per day (RPD). Please try again tomorrow.',
            type: 'rate_limit_exceeded',
          },
        },
        { status: 429, headers: { 'Retry-After': '30' } },
      );
    },
    sleep: async (ms) => quotaSleeps.push(ms),
    now: retryNow(),
    maxRetries: 3,
    retryBaseDelayMs: 100,
  });
  assert.equal(quotaCalls, 1);
  assert.equal(quota.retryCount, 0);
  assert.deepEqual(quotaSleeps, []);
  assert.equal(quota.error.code, 'quota_exhausted');
  assert.equal(quota.error.quotaExhausted, true);
  assert.equal(quota.error.retryable, true);
  assert.equal(quota.error.stopRun, true);

  const longSleeps = [];
  let longCalls = 0;
  const longWait = await requestCompletion({
    apiKey: TEST_API_KEY,
    body: {},
    fetchImpl: async () => {
      longCalls += 1;
      return jsonResponse(
        { error: { message: 'Rate limit reached for tokens per minute (TPM)', type: 'rate_limit_exceeded' } },
        { status: 429, headers: { 'Retry-After': '120' } },
      );
    },
    sleep: async (ms) => longSleeps.push(ms),
    now: retryNow(),
    maxRetries: 3,
    maxRetryDelayMs: 60000,
  });
  assert.equal(longCalls, 1);
  assert.deepEqual(longSleeps, []);
  assert.equal(longWait.error.code, 'rate_limit_exceeded');
  assert.equal(longWait.error.stopRun, true);
  assert.equal(longWait.error.quotaExhausted, false);
});

test('model discovery retries temporary failures and never retries authentication failures', async () => {
  const sleeps = [];
  const discovery = responseFactories([
    () => jsonResponse({ error: { message: 'temporarily unavailable' } }, { status: 503 }),
    () =>
      jsonResponse({
        object: 'list',
        data: CANDIDATE_MODELS.map((id) => ({ id, object: 'model' })),
      }),
  ]);
  const ok = await discoverModels({
    apiKey: TEST_API_KEY,
    fetchImpl: discovery.fetchImpl,
    sleep: async (ms) => sleeps.push(ms),
    now: retryNow(),
    maxRetries: 1,
    retryBaseDelayMs: 100,
  });
  assert.equal(ok.ok, true);
  assert.equal(ok.retryCount, 1);
  assert.deepEqual(ok.modelIds, CANDIDATE_MODELS);
  assert.deepEqual(sleeps, [100]);

  let authCalls = 0;
  const auth = await discoverModels({
    apiKey: TEST_API_KEY,
    fetchImpl: async () => {
      authCalls += 1;
      return jsonResponse(
        { error: { message: `bad key ${TEST_API_KEY}`, type: 'invalid_request_error' } },
        { status: 401 },
      );
    },
    sleep: async () => {},
    now: retryNow(),
    maxRetries: 3,
  });
  assert.equal(authCalls, 1);
  assert.equal(auth.ok, false);
  assert.equal(auth.error.code, 'authentication_error');
  assert.equal(auth.error.message.includes(TEST_API_KEY), false);
});

// ---------------------------------------------------------------------------
// Record building
// ---------------------------------------------------------------------------

test('record building keeps reasoning output separate from final content', () => {
  const requestConfig = buildRequestConfig('openai/gpt-oss-120b', 'translation');
  const valid = buildRecord({
    runId: 'run-test',
    model: 'openai/gpt-oss-120b',
    caseId: '01',
    task: 'translation',
    requestConfig,
    apiKey: TEST_API_KEY,
    result: {
      ok: true,
      httpStatus: 200,
      retryCount: 1,
      latencyMs: 321,
      payload: apiPayload({
        content: JSON.stringify({ translation: 'He left.' }),
        reasoning: JSON.stringify({ translation: 'WRONG REASONING' }),
        usage: usagePayload({ reasoning: 12 }),
      }),
    },
  });
  assert.equal(valid.status, 'ok');
  assert.equal(valid.jsonValid, true);
  assert.deepEqual(valid.parsed, { translation: 'He left.' });
  assert.equal(valid.reasoningTokens, 12);
  assert.equal(valid.rawResponse, JSON.stringify({ translation: 'He left.' }));
  assert.equal(valid.retryCount, 1);
  assert.equal(valid.httpStatus, 200);
  assert.equal(JSON.stringify(valid).includes('WRONG REASONING'), false);

  const missingContent = buildRecord({
    runId: 'run-test',
    model: 'openai/gpt-oss-120b',
    caseId: '01',
    task: 'translation',
    requestConfig,
    apiKey: TEST_API_KEY,
    result: {
      ok: true,
      httpStatus: 200,
      retryCount: 0,
      latencyMs: 100,
      payload: apiPayload({
        includeContent: false,
        reasoning: JSON.stringify({ translation: 'REASONING ONLY' }),
      }),
    },
  });
  assert.equal(missingContent.status, 'invalid_response');
  assert.equal(missingContent.error.code, 'missing_content');
  assert.equal(missingContent.rawResponse, null);
  assert.equal(missingContent.parsed, null);
  assert.equal(JSON.stringify(missingContent).includes('REASONING ONLY'), false);
});

// ---------------------------------------------------------------------------
// Full smoke execution, reports, UTF-8 and secrets
// ---------------------------------------------------------------------------

test('smoke run performs six requests, persists metrics and writes UTF-8 reports', async (t) => {
  const resultsDir = await makeTempDir(t);
  const unicodeTranslation = 'She said, “It’s fine”—and left… 彼女は「大丈夫」と言った。';
  const unicodeNuance = '“Casual” — with a mildly dismissive tone; 日本語も保持。';
  const logs = [];
  const logger = {
    info: (message) => logs.push(message),
    warn: (message) => logs.push(message),
    error: (message) => logs.push(message),
  };
  const mock = mockApi({
    chatHandler: (body) => {
      if (taskOf(body) === 'explanation') {
        return okChat(
          JSON.stringify({
            meaning: 'Half-heartedly or carelessly',
            usage: 'Describes replying without much thought or effort.',
            nuance: unicodeNuance,
          }),
          {
            reasoning: body.model.startsWith('openai/') ? 'reasoning field text' : undefined,
            usage: usagePayload({ reasoning: body.model.startsWith('openai/') ? 17 : null }),
          },
        );
      }
      return okChat(JSON.stringify({ translation: unicodeTranslation }), {
        reasoning: '{"translation":"do not parse this reasoning"}',
        usage: usagePayload({ reasoning: 9 }),
      });
    },
  });

  const result = await runBenchmark({
    mode: 'smoke',
    resultsDir,
    dataset,
    apiKey: TEST_API_KEY,
    pacingMs: 0,
    fetchImpl: mock.fetchImpl,
    sleep: async () => {},
    logger,
  });

  assert.equal(result.run.status, 'completed');
  assert.equal(result.run.stopReason, null);
  assert.equal(result.run.mode, 'smoke');
  assert.equal(result.run.plan.length, 6);
  assert.equal(result.run.records.length, 6);
  assert.equal(mock.calls.discovery.length, 1);
  assert.equal(mock.calls.chat.length, 6);
  assert.equal(result.ranCount, 6);

  // Request-level checks: exactly six unique model/task pairs; reference data never sent.
  const seen = new Set();
  const testCase = dataset.cases[0];
  for (const call of mock.calls.chat) {
    const body = call.body;
    const task = taskOf(body);
    const key = `${body.model}::${task}`;
    assert.equal(seen.has(key), false);
    seen.add(key);
    assert.equal(call.init.method, 'POST');
    assert.equal(call.headers.Authorization, `Bearer ${TEST_API_KEY}`);
    assert.equal(call.headers['Content-Type'], 'application/json');
    assert.equal(body.stream, false);
    assert.deepEqual(body.response_format, { type: 'json_object' });
    assert.equal(body.messages[0].content, SYSTEM_PROMPTS[task]);
    if (task === 'explanation') {
      assert.equal(body.temperature, 0.3);
      assert.equal(body.max_completion_tokens, 1024);
      assert.equal(body.messages[1].content.includes('Target word: 適当'), true);
      assert.equal(body.messages[1].content.includes(testCase.sentence), true);
    } else {
      assert.equal(body.temperature, 0.2);
      assert.equal(body.max_completion_tokens, 512);
      assert.equal(body.messages[1].content, testCase.sentence);
    }
    if (body.model === 'qwen/qwen3.8-27b') {
      assert.equal(body.reasoning_format, 'hidden');
      assert.equal('include_reasoning' in body, false);
    } else {
      assert.equal(body.include_reasoning, false);
      assert.equal('reasoning_format' in body, false);
    }
    const serialized = JSON.stringify(body);
    for (const reference of [
      testCase.evaluationNotes,
      ...testCase.acceptableInterpretations,
      ...testCase.commonIncorrectInterpretations,
      ...testCase.referenceTranslations,
    ]) {
      assert.equal(serialized.includes(reference), false);
    }
  }
  assert.equal(seen.size, 6);

  for (const record of result.run.records) {
    assert.equal(record.status, 'ok');
    assert.equal(record.jsonValid, true);
    assert.equal(record.httpStatus, 200);
    assert.equal(record.finishReason, 'stop');
    assert.equal(record.truncated, false);
    assert.equal(record.retryCount, 0);
    assert.equal(record.promptTokens, 100);
    assert.equal(record.completionTokens, 50);
    assert.equal(record.totalTokens, 150);
    assert.ok(record.latencyMs >= 0);
    if (record.task === 'translation') {
      assert.equal(record.reasoningTokens, 9);
    } else if (record.model.startsWith('openai/')) {
      assert.equal(record.reasoningTokens, 17);
    } else {
      assert.equal(record.reasoningTokens, null);
    }
    if (record.task === 'explanation') {
      assert.equal(record.parsed.nuance, unicodeNuance);
      assert.ok(record.explanationWordCount > 0);
    } else {
      assert.equal(record.parsed.translation, unicodeTranslation);
      assert.equal(record.rawResponse, JSON.stringify({ translation: unicodeTranslation }));
      assert.equal(JSON.stringify(record).includes('do not parse this reasoning'), false);
    }
  }

  // Persisted files and UTF-8 preservation.
  const runDir = result.runDir;
  const resultsText = await readFile(path.join(runDir, RESULTS_FILENAME), 'utf8');
  const report = await readFile(path.join(runDir, REPORT_FILENAME), 'utf8');
  const csv = await readFile(path.join(runDir, CSV_FILENAME), 'utf8');
  const worksheet = await readFile(path.join(runDir, WORKSHEET_FILENAME), 'utf8');
  const parsedResults = JSON.parse(resultsText);
  assert.equal(parsedResults.records.length, 6);
  assert.equal(parsedResults.runId, result.run.runId);
  assert.ok(resultsText.includes(unicodeNuance));
  assert.ok(report.includes(unicodeNuance));
  assert.ok(report.includes(unicodeTranslation));
  assert.ok(csv.charCodeAt(0) === 0xfeff, 'CSV should start with a UTF-8 BOM');
  assert.ok(csv.includes(unicodeTranslation));
  assert.equal(report.split('## Test case 01 — 適当').length - 1, 1);
  assert.equal(report.includes('## Test case 02'), false);
  assert.equal(report.includes('### Contextual word explanation'), true);
  assert.equal(report.includes('### Sentence translation'), true);
  for (const model of CANDIDATE_MODELS) assert.ok(report.includes(model));
  assert.equal(report.includes('Aggregate metrics'), true);
  assert.equal(report.includes('100.0%'), true);
  assert.equal(report.includes('Manual Evaluation Worksheet'), false);
  assert.ok(worksheet.includes('0.35 * contextual_accuracy'));
  assert.ok(worksheet.includes('Not-run responses'));
  assert.ok(worksheet.includes('Failed or schema-invalid responses'));

  // No credentials in generated files or logs.
  for (const text of [resultsText, report, csv, worksheet, ...logs]) {
    assert.equal(text.includes(TEST_API_KEY), false);
  }
  assert.equal(resultsText.includes('Bearer '), false);

  // Configs stored in results reflect effective request settings.
  assert.deepEqual(parsedResults.modelConfigs['qwen/qwen3.8-27b'].explanation, {
    temperature: 0.3,
    max_completion_tokens: 1024,
    stream: false,
    response_format: { type: 'json_object' },
    reasoning_format: 'hidden',
  });
  assert.deepEqual(parsedResults.modelConfigs['openai/gpt-oss-20b'].translation, {
    temperature: 0.2,
    max_completion_tokens: 512,
    stream: false,
    response_format: { type: 'json_object' },
    include_reasoning: false,
  });
});

test('invalid structured responses are recorded, counted, reported and never retried', async (t) => {
  const resultsDir = await makeTempDir(t);
  const mock = mockApi({
    chatHandler: (body) => {
      const task = taskOf(body);
      if (body.model === 'qwen/qwen3.8-27b' && task === 'explanation') {
        return okChat('not json at all');
      }
      if (body.model === 'qwen/qwen3.8-27b' && task === 'translation') {
        return okChat('[]');
      }
      if (body.model === 'openai/gpt-oss-120b' && task === 'explanation') {
        return okChat(JSON.stringify({ meaning: '', usage: 'some usage', nuance: '' }));
      }
      if (body.model === 'openai/gpt-oss-120b' && task === 'translation') {
        return jsonResponse(
          apiPayload({
            includeContent: false,
            reasoning: JSON.stringify({ translation: 'reasoning must not be used' }),
          }),
        );
      }
      if (body.model === 'openai/gpt-oss-20b' && task === 'explanation') {
        return okChat('{"meaning":"cut off', { finishReason: 'length' });
      }
      return okChat(JSON.stringify({ translation: 'A valid but truncated translation.' }), {
        finishReason: 'length',
      });
    },
  });

  const result = await runBenchmark({
    mode: 'smoke',
    resultsDir,
    dataset,
    apiKey: TEST_API_KEY,
    pacingMs: 0,
    fetchImpl: mock.fetchImpl,
    sleep: async () => {},
    logger: silentLogger,
  });

  assert.equal(result.run.status, 'completed');
  assert.equal(mock.calls.chat.length, 6);
  assert.equal(result.run.records.length, 6);
  const byKey = new Map(
    result.run.records.map((record) => [`${record.model}::${record.task}`, record]),
  );

  const qwenExplanation = byKey.get('qwen/qwen3.8-27b::explanation');
  assert.equal(qwenExplanation.status, 'invalid_response');
  assert.equal(qwenExplanation.jsonValid, false);
  assert.equal(qwenExplanation.error.code, 'invalid_json');
  assert.equal(qwenExplanation.rawResponse, 'not json at all');
  assert.equal(qwenExplanation.parsed, null);
  assert.equal(qwenExplanation.retryCount, 0);

  const qwenTranslation = byKey.get('qwen/qwen3.8-27b::translation');
  assert.equal(qwenTranslation.status, 'invalid_response');
  assert.equal(qwenTranslation.error.code, 'schema_validation_failed');
  assert.equal(qwenTranslation.parsed, null);
  assert.equal(qwenTranslation.rawResponse, '[]');

  const gpt120Explanation = byKey.get('openai/gpt-oss-120b::explanation');
  assert.equal(gpt120Explanation.status, 'invalid_response');
  assert.equal(gpt120Explanation.error.code, 'schema_validation_failed');
  assert.equal(gpt120Explanation.parsed.meaning, '');
  assert.ok(gpt120Explanation.error.message.includes('meaning must not be empty'));

  const gpt120Translation = byKey.get('openai/gpt-oss-120b::translation');
  assert.equal(gpt120Translation.status, 'invalid_response');
  assert.equal(gpt120Translation.error.code, 'missing_content');
  assert.equal(gpt120Translation.rawResponse, null);
  assert.equal(gpt120Translation.parsed, null);

  const gpt20Explanation = byKey.get('openai/gpt-oss-20b::explanation');
  assert.equal(gpt20Explanation.status, 'invalid_response');
  assert.equal(gpt20Explanation.error.code, 'invalid_json');
  assert.equal(gpt20Explanation.finishReason, 'length');
  assert.equal(gpt20Explanation.truncated, true);
  assert.equal(gpt20Explanation.rawResponse, '{"meaning":"cut off');

  const gpt20Translation = byKey.get('openai/gpt-oss-20b::translation');
  assert.equal(gpt20Translation.status, 'ok');
  assert.equal(gpt20Translation.jsonValid, true);
  assert.equal(gpt20Translation.finishReason, 'length');
  assert.equal(gpt20Translation.truncated, true);

  const fullJson = JSON.stringify(result.run);
  assert.equal(fullJson.includes('reasoning must not be used'), false);

  const scopes = buildAggregateScopes(result.run);
  assert.equal(scopes.overall.successfulRequests, 1);
  assert.equal(scopes.overall.failedRequests, 5);
  assert.equal(scopes.overall.invalidResponseCount, 5);
  assert.equal(scopes.overall.apiErrorCount, 0);
  assert.equal(scopes.overall.jsonValidCount, 1);
  assert.equal(scopes.overall.jsonValidationSuccessRate, 1 / 6);
  assert.equal(scopes.overall.truncatedResponses, 2);

  const report = await readFile(path.join(result.runDir, REPORT_FILENAME), 'utf8');
  const csv = await readFile(path.join(result.runDir, CSV_FILENAME), 'utf8');
  assert.ok(report.includes('Response details for non-valid results'));
  assert.ok(report.includes('Raw final response: "not json at all"'));
  assert.ok(report.includes('invalid response'));
  assert.ok(report.includes('16.7%'));
  assert.ok(report.includes('Raw final response: ' + JSON.stringify(gpt20Explanation.rawResponse)));
  assert.equal(report.includes('reasoning must not be used'), false);
  assert.ok(csv.includes('invalid_json'));
  assert.ok(csv.includes('missing_content'));
  assert.ok(csv.includes('A valid but truncated translation.'));
});

test('secret-bearing API errors are redacted in results, reports and logs', async (t) => {
  const resultsDir = await makeTempDir(t);
  const logs = [];
  const leakyKey = TEST_API_KEY;
  const bearerSecret = 'supersecretbearer123';
  const mock = mockApi({
    chatHandler: () =>
      jsonResponse(
        {
          error: {
            message: `Invalid API key: ${leakyKey}. Authorization: Bearer ${bearerSecret}`,
            type: 'invalid_request_error',
          },
        },
        { status: 401 },
      ),
  });
  const result = await runBenchmark({
    mode: 'smoke',
    resultsDir,
    dataset,
    apiKey: leakyKey,
    pacingMs: 0,
    fetchImpl: mock.fetchImpl,
    sleep: async () => {},
    logger: { info: (m) => logs.push(m), warn: (m) => logs.push(m), error: (m) => logs.push(m) },
  });

  assert.equal(result.run.status, 'halted');
  assert.equal(result.run.stopReason, 'authentication_error');
  assert.equal(mock.calls.chat.length, 1);
  assert.equal(result.run.records.length, 1);
  assert.equal(result.run.records[0].error.code, 'authentication_error');
  assert.equal(result.run.records[0].error.retryable, false);
  assert.equal(result.run.records[0].retryCount, 0);
  assert.ok(result.run.records[0].error.message.includes('[REDACTED]'));

  const runDir = result.runDir;
  const files = await Promise.all([
    readFile(path.join(runDir, RESULTS_FILENAME), 'utf8'),
    readFile(path.join(runDir, REPORT_FILENAME), 'utf8'),
    readFile(path.join(runDir, CSV_FILENAME), 'utf8'),
    readFile(path.join(runDir, WORKSHEET_FILENAME), 'utf8'),
  ]);
  for (const text of [...files, ...logs]) {
    assert.equal(text.includes(leakyKey), false);
    assert.equal(text.includes(bearerSecret), false);
  }
  const report = files[1];
  assert.ok(report.includes('not run'));
  assert.ok(report.includes('— 5 / 6 —') || report.includes('1 recorded / 6 planned'));
});

// ---------------------------------------------------------------------------
// Benchmark orchestration: discovery, quota stop, incremental saves and resume
// ---------------------------------------------------------------------------

test('model discovery prevents generation requests when a model is unavailable', async (t) => {
  const resultsDir = await makeTempDir(t);
  const mock = mockApi({
    modelIds: ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b'],
  });
  await assert.rejects(
    () =>
      runBenchmark({
        mode: 'smoke',
        resultsDir,
        dataset,
        apiKey: TEST_API_KEY,
        pacingMs: 0,
        fetchImpl: mock.fetchImpl,
        sleep: async () => {},
        logger: silentLogger,
      }),
    (error) =>
      error instanceof BenchmarkError &&
      error.code === 'model_unavailable' &&
      error.message.includes('openai/gpt-oss-20b'),
  );
  assert.equal(mock.calls.chat.length, 0);
  assert.deepEqual(await readdir(resultsDir), []);
});

test('model discovery authentication failures stop before creating a run and redact secrets', async (t) => {
  const resultsDir = await makeTempDir(t);
  const mock = mockApi({
    modelsHandler: () =>
      jsonResponse(
        { error: { message: `Invalid API key: ${TEST_API_KEY}`, type: 'invalid_request_error' } },
        { status: 401 },
      ),
  });
  await assert.rejects(
    () =>
      runBenchmark({
        mode: 'smoke',
        resultsDir,
        dataset,
        apiKey: TEST_API_KEY,
        pacingMs: 0,
        fetchImpl: mock.fetchImpl,
        sleep: async () => {},
        logger: silentLogger,
      }),
    (error) =>
      error instanceof BenchmarkError &&
      error.code === 'model_discovery_failed' &&
      error.message.includes('[REDACTED]') &&
      !error.message.includes(TEST_API_KEY),
  );
  assert.equal(mock.calls.chat.length, 0);
  assert.deepEqual(await readdir(resultsDir), []);
});

test('quota exhaustion halts gracefully, preserves results, and resume skips completed requests', async (t) => {
  const resultsDir = await makeTempDir(t);
  let quotaMode = true;
  const mock = mockApi({
    chatHandler: (body, entry) => {
      const task = taskOf(body);
      if (quotaMode && entry.index === 2) {
        return jsonResponse(
          {
            error: {
              message: 'Rate limit reached for requests per day (RPD). Please try again tomorrow.',
              type: 'rate_limit_exceeded',
            },
          },
          { status: 429, headers: { 'Retry-After': '30' } },
        );
      }
      return okChat(validContentFor(body));
    },
  });

  const first = await runBenchmark({
    mode: 'smoke',
    resultsDir,
    dataset,
    apiKey: TEST_API_KEY,
    pacingMs: 0,
    fetchImpl: mock.fetchImpl,
    sleep: async () => {},
    logger: silentLogger,
  });

  assert.equal(first.run.status, 'halted');
  assert.equal(first.run.stopReason, 'quota_exhausted');
  assert.equal(first.ranCount, 2);
  assert.equal(mock.calls.chat.length, 2);
  assert.equal(first.run.records.length, 2);
  assert.equal(first.run.records[0].status, 'ok');
  assert.equal(first.run.records[1].status, 'api_error');
  assert.equal(first.run.records[1].error.code, 'quota_exhausted');
  assert.equal(first.run.records[1].error.quotaExhausted, true);
  assert.equal(first.run.records[1].error.stopRun, true);
  assert.equal(first.run.records[1].retryCount, 0);

  const savedAfterQuota = await loadRun(resultsDir, first.run.runId);
  assert.equal(savedAfterQuota.records.length, 2);
  assert.equal(savedAfterQuota.status, 'halted');
  const reportAfterQuota = await readFile(path.join(first.runDir, REPORT_FILENAME), 'utf8');
  assert.ok(reportAfterQuota.includes('quota_exhausted'));
  assert.ok(reportAfterQuota.includes('not run'));

  const firstCompletedKey = `${first.run.records[0].model}::${first.run.records[0].task}`;
  quotaMode = false;
  const second = await runBenchmark({
    mode: 'resume',
    resumeTarget: first.run.runId,
    resultsDir,
    dataset,
    apiKey: TEST_API_KEY,
    pacingMs: 0,
    fetchImpl: mock.fetchImpl,
    sleep: async () => {},
    logger: silentLogger,
  });

  assert.equal(second.run.status, 'completed');
  assert.equal(second.run.stopReason, null);
  assert.equal(second.pendingBefore, 5);
  assert.equal(second.ranCount, 5);
  assert.equal(second.run.records.length, 6);
  assert.ok(second.run.records.every((record) => record.status === 'ok'));
  assert.equal(mock.calls.chat.length, 7);
  assert.equal(mock.calls.discovery.length, 2);
  const repeatedFirst = mock.calls.chat.filter((call) => {
    const body = call.body;
    return `${body.model}::${taskOf(body)}` === firstCompletedKey;
  });
  assert.equal(repeatedFirst.length, 1);

  const finalJson = await loadRun(resultsDir, first.run.runId);
  assert.equal(finalJson.records.length, 6);
  assert.equal(finalJson.status, 'completed');

  // A completed run has nothing to do and does not require a key or network.
  let fetchCalls = 0;
  const noop = await runBenchmark({
    mode: 'resume',
    resumeTarget: first.run.runId,
    resultsDir,
    dataset,
    apiKey: '',
    fetchImpl: async () => {
      fetchCalls += 1;
      throw new Error('network should not be used when nothing is pending');
    },
    logger: silentLogger,
  });
  assert.equal(fetchCalls, 0);
  assert.equal(noop.pendingBefore, 0);
  assert.equal(noop.ranCount, 0);
  assert.equal(noop.run.records.length, 6);
  assert.equal(noop.run.status, 'completed');
});

test('incremental saves allow interruption and latest-run resume without repeating completed requests', async (t) => {
  const resultsDir = await makeTempDir(t);
  const sleeps = [];
  const observedSavedRecords = [];
  let stopRequested = false;
  const mock = mockApi({
    chatHandler: async (body, entry) => {
      if (entry.index === 3) {
        // Before handling the first resumed request, the interrupted run's
        // results file must already contain the two completed records.
        const directories = (await readdir(resultsDir)).filter((name) => !name.startsWith('.'));
        assert.equal(directories.length, 1);
        const saved = JSON.parse(
          await readFile(path.join(resultsDir, directories[0], RESULTS_FILENAME), 'utf8'),
        );
        observedSavedRecords.push(saved.records.length);
      }
      return okChat(validContentFor(body));
    },
  });

  const first = await runBenchmark({
    mode: 'smoke',
    resultsDir,
    dataset,
    apiKey: TEST_API_KEY,
    pacingMs: 250,
    fetchImpl: mock.fetchImpl,
    sleep: async (ms) => sleeps.push(ms),
    logger: silentLogger,
    shouldStop: () => stopRequested,
    onRecord: (record, run) => {
      if (run.records.length === 2) stopRequested = true;
    },
  });

  assert.equal(first.run.status, 'halted');
  assert.equal(first.run.stopReason, 'interrupted');
  assert.equal(first.run.records.length, 2);
  assert.equal(mock.calls.chat.length, 2);
  assert.deepEqual(sleeps, [250]);

  const completedBeforeResume = first.run.records.map(
    (record) => `${record.model}::${record.task}`,
  );
  stopRequested = false;

  const second = await runBenchmark({
    mode: 'resume',
    resumeTarget: 'latest',
    resultsDir,
    dataset,
    apiKey: TEST_API_KEY,
    pacingMs: 250,
    fetchImpl: mock.fetchImpl,
    sleep: async (ms) => sleeps.push(ms),
    logger: silentLogger,
  });

  assert.equal(second.run.runId, first.run.runId);
  assert.equal(second.run.status, 'completed');
  assert.equal(second.pendingBefore, 4);
  assert.equal(second.ranCount, 4);
  assert.equal(second.run.records.length, 6);
  assert.equal(mock.calls.chat.length, 6);
  assert.deepEqual(observedSavedRecords, [2]);
  assert.deepEqual(sleeps, [250, 250, 250, 250]);
  for (const key of completedBeforeResume) {
    const occurrences = mock.calls.chat.filter(
      (call) => `${call.body.model}::${taskOf(call.body)}` === key,
    );
    assert.equal(occurrences.length, 1, `completed request repeated: ${key}`);
  }
});

test('permanent model-specific client errors block only that model and preserve other models', async (t) => {
  const resultsDir = await makeTempDir(t);
  const mock = mockApi({
    chatHandler: (body) => {
      if (body.model === 'qwen/qwen3.8-27b') {
        return jsonResponse(
          { error: { message: 'Unsupported parameter: reasoning_format', type: 'invalid_request_error' } },
          { status: 400 },
        );
      }
      return okChat(validContentFor(body));
    },
  });
  const result = await runBenchmark({
    mode: 'smoke',
    resultsDir,
    dataset,
    apiKey: TEST_API_KEY,
    pacingMs: 0,
    fetchImpl: mock.fetchImpl,
    sleep: async () => {},
    logger: silentLogger,
  });
  assert.equal(mock.calls.chat.length, 5);
  const qwenCalls = mock.calls.chat.filter((call) => call.body.model === 'qwen/qwen3.8-27b');
  assert.equal(qwenCalls.length, 1);
  assert.equal(result.run.status, 'halted');
  assert.ok(result.run.stopReason.startsWith('model_blocked: qwen/qwen3.8-27b'));
  const qwenRecord = result.run.records.find((record) => record.model === 'qwen/qwen3.8-27b');
  assert.equal(qwenRecord.error.code, 'unsupported_parameter');
  assert.equal(qwenRecord.error.blockModel, true);
  assert.equal(qwenRecord.retryCount, 0);
  assert.equal(result.run.records.filter((record) => record.status === 'ok').length, 4);
});

test('exhausted JSON generation 400 records the failure, continues later cases, and resume retries only it', async (t) => {
  const resultsDir = await makeTempDir(t);
  const model = 'openai/gpt-oss-120b';
  const sleeps = [];
  let failCase03 = true;
  const mock = mockApi({
    chatHandler: (body) => {
      if (failCase03 && explanationCaseId(body) === '03' && taskOf(body) === 'explanation') {
        return jsonGenerationFailureResponse();
      }
      return okChat(validContentFor(body));
    },
  });

  const first = await runBenchmark({
    mode: 'full',
    models: [model],
    caseIds: ['03', '04'],
    tasks: ['explanation'],
    resultsDir,
    dataset,
    apiKey: TEST_API_KEY,
    pacingMs: 0,
    maxRetries: 2,
    retryBaseDelayMs: 10,
    maxRetryDelayMs: 1000,
    fetchImpl: mock.fetchImpl,
    sleep: async (ms) => sleeps.push(ms),
    logger: silentLogger,
  });

  // The first case consumes all bounded retries, is recorded as an individual
  // failure, and does not block the model from running case 04.
  assert.equal(first.run.status, 'completed');
  assert.equal(first.run.stopReason, null);
  assert.equal(first.run.records.length, 2);
  const failedRecord = first.run.records.find((record) => record.caseId === '03');
  const okRecord = first.run.records.find((record) => record.caseId === '04');
  assert.equal(failedRecord.status, 'api_error');
  assert.equal(failedRecord.httpStatus, 400);
  assert.equal(failedRecord.retryCount, 2);
  assert.equal(failedRecord.error.code, 'json_generation_failed');
  assert.equal(failedRecord.error.message, JSON_GENERATION_400_MESSAGE);
  assert.equal(failedRecord.error.retryable, true);
  assert.equal(failedRecord.error.stopRun, false);
  assert.equal(failedRecord.error.blockModel, false);
  assert.equal(okRecord.status, 'ok');
  assert.equal(okRecord.caseId, '04');
  assert.equal(mock.calls.chat.length, 4); // 3 attempts for case 03 + 1 for case 04
  assert.deepEqual(sleeps, [10, 20]);
  assert.equal(
    mock.calls.chat.filter((call) => explanationCaseId(call.body) === '03').length,
    3,
  );
  assert.equal(
    mock.calls.chat.filter((call) => explanationCaseId(call.body) === '04').length,
    1,
  );
  const savedAfterFailure = await loadRun(resultsDir, first.run.runId);
  assert.equal(savedAfterFailure.records.length, 2);
  assert.equal(savedAfterFailure.records.find((record) => record.caseId === '03').status, 'api_error');

  // Resume retries the failed request, skips the successful case 04, and
  // completes the run without repeating case 04.
  failCase03 = false;
  const resumeSleeps = [];
  const second = await runBenchmark({
    mode: 'resume',
    resumeTarget: first.run.runId,
    resultsDir,
    dataset,
    apiKey: TEST_API_KEY,
    pacingMs: 0,
    fetchImpl: mock.fetchImpl,
    sleep: async (ms) => resumeSleeps.push(ms),
    logger: silentLogger,
  });
  assert.equal(second.pendingBefore, 1);
  assert.equal(second.ranCount, 1);
  assert.equal(second.run.status, 'completed');
  assert.equal(second.run.stopReason, null);
  assert.equal(second.run.records.length, 2);
  assert.ok(second.run.records.every((record) => record.status === 'ok'));
  assert.equal(mock.calls.chat.length, 5);
  assert.deepEqual(resumeSleeps, []);
  assert.equal(
    mock.calls.chat.filter((call) => explanationCaseId(call.body) === '03').length,
    4,
  );
  assert.equal(
    mock.calls.chat.filter((call) => explanationCaseId(call.body) === '04').length,
    1,
  );
});

test('resume retries legacy failed JSON generation records and executes skipped requests without repeating successes', async (t) => {
  const resultsDir = await makeTempDir(t);
  const model = 'openai/gpt-oss-120b';

  // First create a real run containing one successful case 01 response.
  let stopAfterFirst = false;
  const initialMock = mockApi();
  const initial = await runBenchmark({
    mode: 'full',
    models: [model],
    caseIds: ['01', '03', '04'],
    tasks: ['explanation'],
    resultsDir,
    dataset,
    apiKey: TEST_API_KEY,
    pacingMs: 0,
    fetchImpl: initialMock.fetchImpl,
    sleep: async () => {},
    logger: silentLogger,
    shouldStop: () => stopAfterFirst,
    onRecord: () => {
      stopAfterFirst = true;
    },
  });
  assert.equal(initial.run.status, 'halted');
  assert.equal(initial.run.stopReason, 'interrupted');
  assert.equal(initial.run.records.length, 1);
  assert.equal(initial.run.records[0].caseId, '01');
  assert.equal(initial.run.records[0].status, 'ok');
  assert.equal(initialMock.calls.chat.length, 1);

  // Simulate the previously halted saved run: case 03 has the old HTTP 400
  // classification (retryable=false, blockModel=true), and case 04 was skipped.
  const legacy = await loadRun(resultsDir, initial.run.runId);
  const legacyFailure = buildRecord({
    runId: legacy.runId,
    model,
    caseId: '03',
    task: 'explanation',
    requestConfig: legacy.modelConfigs[model].explanation,
    apiKey: TEST_API_KEY,
    result: {
      ok: false,
      httpStatus: 400,
      retryCount: 0,
      latencyMs: 250,
      error: {
        code: 'invalid_request',
        message: JSON_GENERATION_400_MESSAGE,
        type: 'invalid_request_error',
        retryable: false,
        stopRun: false,
        blockModel: true,
      },
    },
  });
  assert.equal(legacyFailure.status, 'api_error');
  assert.equal(legacyFailure.error.retryable, false);
  assert.equal(legacyFailure.error.blockModel, true);
  legacy.records.push(legacyFailure);
  legacy.status = 'halted';
  legacy.stopReason = `model_blocked: ${model}`;
  legacy.updatedAt = new Date().toISOString();
  await saveRun(resultsDir, legacy);
  const successBefore = JSON.parse(JSON.stringify(legacy.records[0]));

  const resumeMock = mockApi();
  const resumed = await runBenchmark({
    mode: 'resume',
    resumeTarget: legacy.runId,
    resultsDir,
    dataset,
    apiKey: TEST_API_KEY,
    pacingMs: 0,
    fetchImpl: resumeMock.fetchImpl,
    sleep: async () => {},
    logger: silentLogger,
  });

  // Pending requests: retry failed case 03 and run skipped case 04. Case 01 is
  // preserved exactly and is not sent to the API again.
  assert.equal(resumed.pendingBefore, 2);
  assert.equal(resumed.ranCount, 2);
  assert.equal(resumed.run.status, 'completed');
  assert.equal(resumed.run.stopReason, null);
  assert.equal(resumeMock.calls.chat.length, 2);
  assert.deepEqual(
    resumeMock.calls.chat.map((call) => explanationCaseId(call.body)).sort(),
    ['03', '04'],
  );
  assert.equal(resumed.run.records.length, 3);
  assert.ok(resumed.run.records.every((record) => record.status === 'ok'));
  assert.deepEqual(resumed.run.records.find((record) => record.caseId === '01'), successBefore);
  assert.equal(resumed.run.records.find((record) => record.caseId === '03').status, 'ok');
  assert.equal(resumed.run.records.find((record) => record.caseId === '04').status, 'ok');
  const finalSaved = await loadRun(resultsDir, legacy.runId);
  assert.equal(finalSaved.status, 'completed');
  assert.equal(finalSaved.records.length, 3);
});

test('resume rejects a changed dataset and leaves the existing run untouched', async (t) => {
  const resultsDir = await makeTempDir(t);
  const mock = mockApi();
  const first = await runBenchmark({
    mode: 'full',
    models: ['qwen/qwen3.8-27b'],
    caseIds: ['01'],
    tasks: ['translation'],
    resultsDir,
    dataset,
    apiKey: TEST_API_KEY,
    pacingMs: 0,
    fetchImpl: mock.fetchImpl,
    sleep: async () => {},
    logger: silentLogger,
  });
  const before = await readFile(path.join(first.runDir, RESULTS_FILENAME), 'utf8');
  const changedDataset = JSON.parse(JSON.stringify(dataset));
  changedDataset.cases[0].evaluationNotes += ' Changed.';
  const callCountBefore = mock.calls.chat.length;
  await assert.rejects(
    () =>
      runBenchmark({
        mode: 'resume',
        resumeTarget: first.run.runId,
        resultsDir,
        dataset: changedDataset,
        apiKey: TEST_API_KEY,
        pacingMs: 0,
        fetchImpl: mock.fetchImpl,
        sleep: async () => {},
        logger: silentLogger,
      }),
    (error) => error instanceof BenchmarkError && error.code === 'dataset_changed',
  );
  assert.equal(mock.calls.chat.length, callCountBefore);
  assert.equal(await readFile(path.join(first.runDir, RESULTS_FILENAME), 'utf8'), before);
});

// ---------------------------------------------------------------------------
// Aggregate calculations and report helpers
// ---------------------------------------------------------------------------

test('aggregate metrics calculate outcomes, percentiles, tokens, word counts and truncation', () => {
  const records = [
    {
      task: 'explanation',
      status: 'ok',
      jsonValid: true,
      latencyMs: 100,
      promptTokens: 10,
      completionTokens: 5,
      totalTokens: 15,
      reasoningTokens: 2,
      retryCount: 0,
      finishReason: 'stop',
      explanationWordCount: 50,
    },
    {
      task: 'explanation',
      status: 'ok',
      jsonValid: true,
      latencyMs: 200,
      promptTokens: 20,
      completionTokens: 10,
      totalTokens: 30,
      reasoningTokens: null,
      retryCount: 1,
      finishReason: 'length',
      explanationWordCount: 90,
    },
    {
      task: 'translation',
      status: 'invalid_response',
      jsonValid: false,
      latencyMs: 300,
      promptTokens: 15,
      completionTokens: 15,
      totalTokens: 30,
      reasoningTokens: null,
      retryCount: 0,
      finishReason: 'stop',
      explanationWordCount: null,
    },
    {
      task: 'translation',
      status: 'api_error',
      jsonValid: false,
      latencyMs: 400,
      promptTokens: null,
      completionTokens: null,
      totalTokens: null,
      reasoningTokens: null,
      retryCount: 2,
      finishReason: null,
      explanationWordCount: null,
    },
  ];
  const aggregate = aggregateRecords(records, 6);
  assert.equal(aggregate.plannedCount, 6);
  assert.equal(aggregate.attemptedCount, 4);
  assert.equal(aggregate.notRunCount, 2);
  assert.equal(aggregate.successfulRequests, 2);
  assert.equal(aggregate.failedRequests, 2);
  assert.equal(aggregate.invalidResponseCount, 1);
  assert.equal(aggregate.apiErrorCount, 1);
  assert.equal(aggregate.jsonValidCount, 2);
  assert.equal(aggregate.jsonValidationSuccessRate, 0.5);
  assert.equal(aggregate.averageLatencyMs, 250);
  assert.equal(aggregate.medianLatencyMs, 250);
  assert.equal(aggregate.p95LatencyMs, 400);
  assert.equal(aggregate.latencySampleCount, 4);
  assert.equal(aggregate.tokenUsageRecordCount, 3);
  assert.equal(aggregate.averagePromptTokens, 15);
  assert.equal(aggregate.averageCompletionTokens, 10);
  assert.equal(aggregate.averageTotalTokens, 25);
  assert.equal(aggregate.totalTokens, 75);
  assert.equal(aggregate.totalPromptTokens, 45);
  assert.equal(aggregate.totalCompletionTokens, 30);
  assert.equal(aggregate.reasoningTokenRecordCount, 1);
  assert.equal(aggregate.totalReasoningTokens, 2);
  assert.equal(aggregate.averageReasoningTokens, 2);
  assert.deepEqual(aggregate.explanationWordCounts, {
    count: 2,
    average: 70,
    min: 50,
    max: 90,
    within40To80: 1,
  });
  assert.equal(aggregate.truncatedResponses, 1);
  assert.equal(aggregate.totalRetries, 3);

  const empty = aggregateRecords([], 3);
  assert.equal(empty.attemptedCount, 0);
  assert.equal(empty.notRunCount, 3);
  assert.equal(empty.jsonValidationSuccessRate, null);
  assert.equal(empty.averageLatencyMs, null);
  assert.equal(empty.medianLatencyMs, null);
  assert.equal(empty.p95LatencyMs, null);
  assert.equal(empty.totalTokens, 0);
  assert.equal(empty.explanationWordCounts.average, null);
  assert.equal(empty.explanationWordCounts.min, null);

  assert.equal(median([1, 3, 5, 7]), 4);
  assert.equal(median([10]), 10);
  assert.equal(median([]), null);
  assert.equal(percentileNearestRank([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20], 95), 19);
  assert.equal(percentileNearestRank([100, 200, 300, 400], 95), 400);
  assert.equal(percentileNearestRank([], 95), null);
});

test('aggregate scopes count planned, attempted and not-run combinations per model and task', () => {
  const run = {
    plan: [
      { model: 'm1', caseId: '01', task: 'explanation' },
      { model: 'm1', caseId: '01', task: 'translation' },
      { model: 'm2', caseId: '01', task: 'explanation' },
    ],
    records: [
      {
        model: 'm1',
        caseId: '01',
        task: 'explanation',
        status: 'ok',
        jsonValid: true,
        latencyMs: 100,
        retryCount: 0,
      },
      {
        model: 'm1',
        caseId: '01',
        task: 'translation',
        status: 'invalid_response',
        jsonValid: false,
        latencyMs: 300,
        retryCount: 0,
      },
      // Record outside the plan must be ignored by report aggregates.
      {
        model: 'm2',
        caseId: '02',
        task: 'translation',
        status: 'ok',
        jsonValid: true,
        latencyMs: 50,
        retryCount: 0,
      },
    ],
  };
  const scopes = buildAggregateScopes(run);
  assert.equal(scopes.overall.plannedCount, 3);
  assert.equal(scopes.overall.attemptedCount, 2);
  assert.equal(scopes.overall.notRunCount, 1);
  assert.equal(scopes.overall.averageLatencyMs, 200);
  assert.equal(scopes.byModel.length, 2);
  const m1 = scopes.byModel.find((entry) => entry.model === 'm1');
  assert.equal(m1.all.plannedCount, 2);
  assert.equal(m1.all.successfulRequests, 1);
  assert.equal(m1.all.failedRequests, 1);
  assert.equal(m1.tasks.explanation.successfulRequests, 1);
  assert.equal(m1.tasks.translation.averageLatencyMs, 300);
  const m2 = scopes.byModel.find((entry) => entry.model === 'm2');
  assert.equal(m2.all.plannedCount, 1);
  assert.equal(m2.all.attemptedCount, 0);
  assert.equal(m2.all.notRunCount, 1);
  assert.ok(scopes.table.some((entry) => entry.label === 'm1 — explanation'));
});

test('CSV and Markdown reports escape commas, quotes, pipes and newlines while preserving Unicode', () => {
  const translation = 'He said, "Stop!"\nThen left. 彼は「止まれ」と言った。';
  const record = {
    runId: 'run-report-test',
    timestamp: '2026-12-17T00:00:00.000Z',
    model: 'qwen/qwen3.8-27b',
    caseId: '01',
    task: 'translation',
    status: 'ok',
    jsonValid: true,
    httpStatus: 200,
    finishReason: 'stop',
    truncated: false,
    latencyMs: 123,
    promptTokens: 10,
    completionTokens: 20,
    totalTokens: 30,
    reasoningTokens: null,
    explanationWordCount: null,
    retryCount: 0,
    error: null,
    validationErrors: [],
    parsed: { translation },
    rawResponse: JSON.stringify({ translation }),
  };
  const run = {
    schemaVersion: 1,
    runId: 'run-report-test',
    mode: 'full',
    status: 'completed',
    stopReason: null,
    createdAt: '2026-12-17T00:00:00.000Z',
    updatedAt: '2026-12-17T00:00:01.000Z',
    datasetVersion: 1,
    datasetHash: datasetHash(dataset),
    options: { pacingMs: 0 },
    modelConfigs: {
      'qwen/qwen3.8-27b': {
        explanation: buildRequestConfig('qwen/qwen3.8-27b', 'explanation'),
        translation: buildRequestConfig('qwen/qwen3.8-27b', 'translation'),
      },
    },
    plan: [{ model: 'qwen/qwen3.8-27b', caseId: '01', task: 'translation' }],
    records: [record],
  };
  const csv = renderCsvSummary(run, dataset);
  assert.equal(csv.charCodeAt(0), 0xfeff);
  assert.ok(csv.includes(',適当,translation,qwen/qwen3.8-27b,ok,true,200,stop,false,123,10,20,30,'));
  assert.ok(csv.includes('"He said, ""Stop!""\nThen left. 彼は「止まれ」と言った。"'));
  const expectedRawCell = `"${record.rawResponse.replace(/"/gu, '""')}"`;
  assert.ok(csv.trimEnd().endsWith(expectedRawCell));

  const report = renderMarkdownReport(run, dataset);
  assert.ok(report.includes('He said, "Stop!"<br>Then left. 彼は「止まれ」と言った。'));
  assert.ok(report.includes('## Test case 01 — 適当'));
  assert.ok(report.includes('does not score linguistic quality or declare a winner'));

  const worksheet = renderEvaluationWorksheet(run, dataset);
  assert.ok(worksheet.includes('Speed normalization'));
  assert.ok(worksheet.includes('Response speed'));
  assert.ok(worksheet.includes('0.05 * token_efficiency'));
  assert.ok(worksheet.includes('`qwen/qwen3.8-27b`'));
  assert.ok(worksheet.includes('5')); // auto score for the single valid response
});

// ---------------------------------------------------------------------------
// CLI integration with mocked API
// ---------------------------------------------------------------------------

test('CLI returns 0 for a mocked smoke run and writes the expected report files', async (t) => {
  const resultsDir = await makeTempDir(t);
  const mock = mockApi();
  const stdout = [];
  const stderr = [];
  const exitCode = await runCli(
    ['--smoke', '--results-dir', resultsDir, '--pacing-ms', '0'],
    {
      env: { GROQ_API_KEY: TEST_API_KEY },
      stdout: (line) => stdout.push(line),
      stderr: (line) => stderr.push(line),
      fetchImpl: mock.fetchImpl,
      sleep: async () => {},
      handleSignals: false,
    },
  );
  assert.equal(exitCode, 0);
  assert.equal(mock.calls.chat.length, 6);
  assert.ok(stdout.some((line) => line.startsWith('Run ID: ')));
  assert.ok(stdout.some((line) => line.includes('Markdown report:')));
  assert.equal(stdout.join('\n').includes(TEST_API_KEY), false);
  assert.equal(stderr.join('\n').includes(TEST_API_KEY), false);

  const directories = (await readdir(resultsDir)).filter((name) => !name.startsWith('.'));
  assert.equal(directories.length, 1);
  const runDir = path.join(resultsDir, directories[0]);
  const names = await readdir(runDir);
  for (const expected of [RESULTS_FILENAME, REPORT_FILENAME, CSV_FILENAME, WORKSHEET_FILENAME]) {
    assert.ok(names.includes(expected), `missing ${expected}`);
  }
});

test('CLI reports missing credentials with PowerShell instructions and makes no network calls', async (t) => {
  const resultsDir = await makeTempDir(t);
  const stdout = [];
  const stderr = [];
  let fetchCalls = 0;
  const exitCode = await runCli(
    ['--smoke', '--results-dir', resultsDir, '--pacing-ms', '0'],
    {
      env: {},
      stdout: (line) => stdout.push(line),
      stderr: (line) => stderr.push(line),
      fetchImpl: async () => {
        fetchCalls += 1;
        throw new Error('network must not be called without credentials');
      },
      sleep: async () => {},
      handleSignals: false,
    },
  );
  assert.equal(exitCode, 1);
  assert.equal(fetchCalls, 0);
  const errorText = stderr.join('\n');
  assert.ok(errorText.includes('GROQ_API_KEY is not set'));
  assert.ok(errorText.includes('Read-Host -MaskInput'));
  assert.ok(errorText.includes('-AsSecureString'));
  assert.equal(errorText.includes(TEST_API_KEY), false);
  assert.deepEqual(await readdir(resultsDir), []);
});

test('CLI returns usage exit code 2 for invalid arguments', async () => {
  const stdout = [];
  const stderr = [];
  const exitCode = await runCli(['--smoke', '--full'], {
    stdout: (line) => stdout.push(line),
    stderr: (line) => stderr.push(line),
    handleSignals: false,
  });
  assert.equal(exitCode, 2);
  assert.ok(stderr.join('\n').includes('Choose only one mode'));
  assert.ok(stderr.join('\n').includes('Usage:'));
});
