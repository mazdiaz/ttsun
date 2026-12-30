import { randomBytes } from 'node:crypto';
import path from 'node:path';
import {
  BENCHMARK_SCHEMA_VERSION,
  CANDIDATE_MODELS,
  DEFAULT_OPTIONS,
  GROQ_MODELS_URL,
  SMOKE_DEFAULT_CASE_ID,
  SYSTEM_PROMPTS,
  TASKS,
  buildRequestConfig,
} from './constants.mjs';
import { datasetHash, loadDataset, validateDataset } from './dataset.mjs';
import { BenchmarkError } from './errors.mjs';
import { discoverModels, defaultSleep, requestCompletion } from './groq.mjs';
import { isRecordComplete, planKey } from './metrics.mjs';
import { redactSecrets } from './redaction.mjs';
import { renderAllReports } from './reports.mjs';
import { buildRequestBody } from './request.mjs';
import {
  explanationWordCount,
  validateStructuredResponse,
} from './schema.mjs';
import {
  loadRun,
  resolveResumeRunId,
  runDirectory,
  saveRun,
  writeReportFiles,
} from './storage.mjs';

const OPTION_KEYS = [
  'pacingMs',
  'maxRetries',
  'retryBaseDelayMs',
  'maxRetryDelayMs',
  'timeoutMs',
];

function unique(values) {
  return [...new Set(values)];
}

function validateOptionValue(key, value) {
  if (key === 'maxRetries') {
    if (!Number.isInteger(value) || value < 0 || value > 10) {
      throw new BenchmarkError('invalid_option', '--max-retries must be an integer from 0 to 10');
    }
  } else if (key === 'timeoutMs') {
    if (!Number.isFinite(value) || value <= 0) {
      throw new BenchmarkError('invalid_option', '--timeout-ms must be a positive number');
    }
  } else if (!Number.isFinite(value) || value < 0) {
    throw new BenchmarkError('invalid_option', 'Pacing and retry delays must be non-negative numbers');
  }
}

function resolveOptions(base, input = {}) {
  const resolved = { ...base };
  for (const key of OPTION_KEYS) {
    if (input[key] === undefined) continue;
    validateOptionValue(key, input[key]);
    resolved[key] = input[key];
  }
  return resolved;
}

function normalizeModels(values) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new BenchmarkError('invalid_selection', 'At least one model must be selected');
  }
  for (const value of values) {
    if (!CANDIDATE_MODELS.includes(value)) {
      throw new BenchmarkError(
        'invalid_selection',
        `Unknown model "${value}". Available benchmark models: ${CANDIDATE_MODELS.join(', ')}`,
      );
    }
  }
  const selected = new Set(values);
  return CANDIDATE_MODELS.filter((model) => selected.has(model));
}

function normalizeTasks(values) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new BenchmarkError('invalid_selection', 'At least one task must be selected');
  }
  for (const value of values) {
    if (!TASKS.includes(value)) {
      throw new BenchmarkError(
        'invalid_selection',
        `Unknown task "${value}". Available tasks: ${TASKS.join(', ')}`,
      );
    }
  }
  const selected = new Set(values);
  return TASKS.filter((task) => selected.has(task));
}

function normalizeCaseIds(values, dataset) {
  if (!Array.isArray(values) || values.length === 0) {
    throw new BenchmarkError('invalid_selection', 'At least one test case must be selected');
  }
  const known = new Set(dataset.cases.map((testCase) => testCase.id));
  for (const value of values) {
    if (!known.has(value)) {
      throw new BenchmarkError('invalid_selection', `Unknown test case ID: ${value}`);
    }
  }
  const selected = new Set(values);
  return dataset.cases.map((testCase) => testCase.id).filter((id) => selected.has(id));
}

function hasValues(value) {
  return Array.isArray(value) && value.length > 0;
}

export function resolveNewRunSelections(params, dataset) {
  const smoke = params.mode === 'smoke';
  let models = hasValues(params.models) ? normalizeModels(params.models) : [...CANDIDATE_MODELS];
  let tasks = hasValues(params.tasks) ? normalizeTasks(params.tasks) : [...TASKS];
  let caseIds = hasValues(params.caseIds)
    ? normalizeCaseIds(params.caseIds, dataset)
    : smoke
      ? [SMOKE_DEFAULT_CASE_ID]
      : dataset.cases.map((testCase) => testCase.id);

  if (smoke) {
    if (models.length !== CANDIDATE_MODELS.length) {
      throw new BenchmarkError(
        'invalid_selection',
        'Smoke mode runs all three candidate models. Use --full with --models for a custom subset.',
      );
    }
    if (tasks.length !== TASKS.length) {
      throw new BenchmarkError(
        'invalid_selection',
        'Smoke mode runs both tasks. Use --full with --tasks for a custom subset.',
      );
    }
    if (caseIds.length !== 1) {
      throw new BenchmarkError(
        'invalid_selection',
        'Smoke mode runs exactly one test case (default 01). Pass one case with --cases if needed.',
      );
    }
    models = [...CANDIDATE_MODELS];
    tasks = [...TASKS];
  }

  return { models, caseIds, tasks };
}

export function buildPlan({ models, caseIds, tasks }) {
  const plan = [];
  for (const model of models) {
    for (const caseId of caseIds) {
      for (const task of tasks) {
        plan.push({ model, caseId, task });
      }
    }
  }
  return plan;
}

export function buildModelConfigs(models) {
  const configs = {};
  for (const model of models) {
    configs[model] = {};
    for (const task of TASKS) {
      configs[model][task] = buildRequestConfig(model, task);
    }
  }
  return configs;
}

export function makeRunId(mode) {
  const timestamp = new Date().toISOString().replace(/[:.]/gu, '-');
  return `${timestamp}-${mode}-${randomBytes(3).toString('hex')}`;
}

function finiteNumberOrNull(value) {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function nestedNumber(object, pathParts) {
  let current = object;
  for (const part of pathParts) {
    if (!current || typeof current !== 'object') return null;
    current = current[part];
  }
  return finiteNumberOrNull(current);
}

function cloneError(error, apiKey) {
  const cloned = {
    code: String(error?.code ?? 'unknown_error'),
    message: redactSecrets(error?.message ?? 'Unknown error', [apiKey]),
    type: error?.type ? redactSecrets(String(error.type), [apiKey]) : null,
    retryable: error?.retryable === true,
    stopRun: error?.stopRun === true,
    blockModel: error?.blockModel === true,
  };
  if (error?.quotaExhausted !== undefined) cloned.quotaExhausted = error.quotaExhausted === true;
  if (Number.isFinite(error?.retryAfterMs)) cloned.retryAfterMs = error.retryAfterMs;
  return cloned;
}

/**
 * Convert an API call result into the persistent record shape. Only
 * message.content is parsed as the final response; message.reasoning is never
 * used as a fallback.
 */
export function buildRecord({
  runId,
  model,
  caseId,
  task,
  requestConfig,
  result,
  apiKey,
}) {
  const record = {
    runId,
    timestamp: new Date().toISOString(),
    model,
    caseId,
    task,
    requestConfig: JSON.parse(JSON.stringify(requestConfig)),
    rawResponse: null,
    parsed: null,
    jsonValid: false,
    validationErrors: [],
    latencyMs: finiteNumberOrNull(result?.latencyMs),
    promptTokens: null,
    completionTokens: null,
    totalTokens: null,
    reasoningTokens: null,
    finishReason: null,
    retryCount: finiteNumberOrNull(result?.retryCount) ?? 0,
    httpStatus: finiteNumberOrNull(result?.httpStatus),
    error: null,
    explanationWordCount: null,
    truncated: false,
    status: 'api_error',
  };

  if (!result?.ok) {
    record.error = cloneError(result?.error, apiKey);
    return record;
  }

  const payload = result.payload ?? {};
  const choice = Array.isArray(payload.choices) ? payload.choices[0] ?? {} : {};
  const message = choice.message && typeof choice.message === 'object' ? choice.message : {};
  // Deliberately read only content. Reasoning fields are not final answers.
  const content = typeof message.content === 'string' ? message.content : null;
  const usage = payload.usage && typeof payload.usage === 'object' ? payload.usage : {};

  record.rawResponse = content;
  record.promptTokens = finiteNumberOrNull(usage.prompt_tokens);
  record.completionTokens = finiteNumberOrNull(usage.completion_tokens);
  record.totalTokens = finiteNumberOrNull(usage.total_tokens);
  const reasoningTokens =
    nestedNumber(usage, ['completion_tokens_details', 'reasoning_tokens']) ??
    nestedNumber(usage, ['output_tokens_details', 'reasoning_tokens']) ??
    finiteNumberOrNull(usage.reasoning_tokens);
  record.reasoningTokens = reasoningTokens;
  record.finishReason = typeof choice.finish_reason === 'string' ? choice.finish_reason : null;
  record.truncated = record.finishReason === 'length';

  const validation = validateStructuredResponse(task, content);
  record.parsed = validation.parsed;
  record.jsonValid = validation.valid;
  record.validationErrors = validation.errors;

  if (validation.valid) {
    record.status = 'ok';
    if (task === 'explanation') {
      record.explanationWordCount = explanationWordCount(validation.parsed);
    }
  } else {
    record.status = 'invalid_response';
    let code = 'invalid_json';
    if (content === null) code = 'missing_content';
    else if (!content.trim()) code = 'empty_content';
    else if (!validation.errors.some((error) => error.startsWith('invalid JSON'))) {
      code = 'schema_validation_failed';
    }
    record.error = {
      code,
      message: validation.errors.join('; ') || 'Structured response validation failed',
      type: 'response_validation',
      retryable: false,
      stopRun: false,
      blockModel: false,
    };
  }

  return record;
}

function upsertRecord(run, record) {
  const key = planKey(record);
  const index = run.records.findIndex((existing) => planKey(existing) === key);
  if (index >= 0) run.records[index] = record;
  else run.records.push(record);
  return record;
}

function logRecord(logger, record, position, totalPending) {
  const metrics = [
    `HTTP ${record.httpStatus ?? 'n/a'}`,
    `${record.latencyMs ?? 'n/a'} ms`,
    `${record.totalTokens ?? 'n/a'} tok`,
    `retries ${record.retryCount}`,
  ].join(', ');
  const outcome =
    record.status === 'ok'
      ? 'ok'
      : `${record.status}${record.error?.code ? ` (${record.error.code})` : ''}`;
  logger?.info?.(
    `[${position}/${totalPending}] ${record.model} | ${record.caseId} | ${record.task} -> ${outcome}; ${metrics}`,
  );
}

const DEFAULT_LOGGER = { info() {}, warn() {}, error() {} };

/**
 * Run or resume the standalone benchmark. All network and filesystem effects
 * are injected or injectable, which keeps automated tests fully offline.
 */
export async function runBenchmark(params = {}) {
  const mode = params.mode;
  if (!['smoke', 'full', 'resume'].includes(mode)) {
    throw new BenchmarkError('invalid_mode', 'Mode must be "smoke", "full", or "resume"');
  }
  const logger = params.logger ?? DEFAULT_LOGGER;
  const fetchImpl = params.fetchImpl ?? globalThis.fetch;
  const sleep = params.sleep ?? defaultSleep;
  const now = params.now;
  const wallNow = params.wallNow;
  const resultsDir = path.resolve(params.resultsDir);
  let dataset = params.dataset;
  if (!dataset) {
    dataset = (await loadDataset(params.datasetPath)).dataset;
  } else {
    const validation = validateDataset(dataset);
    if (!validation.valid) {
      throw new BenchmarkError(
        'invalid_dataset',
        `Invalid test case dataset:\n- ${validation.errors.join('\n- ')}`,
      );
    }
  }
  const hash = datasetHash(dataset);
  const caseMap = new Map(dataset.cases.map((testCase) => [testCase.id, testCase]));

  let run;
  let targetPlan;
  let runDir;

  if (mode === 'resume') {
    const runId = await resolveResumeRunId(resultsDir, params.resumeTarget ?? 'latest');
    run = await loadRun(resultsDir, runId);
    if (run.datasetHash !== hash) {
      throw new BenchmarkError(
        'dataset_changed',
        'The test case dataset differs from the dataset used for this run. Start a new run instead of resuming this one.',
      );
    }
    run.options = resolveOptions(run.options, params);

    const filters = {};
    if (hasValues(params.models)) filters.models = new Set(normalizeModels(params.models));
    if (hasValues(params.caseIds)) filters.cases = new Set(normalizeCaseIds(params.caseIds, dataset));
    if (hasValues(params.tasks)) filters.tasks = new Set(normalizeTasks(params.tasks));

    targetPlan = run.plan.filter(
      (entry) =>
        (!filters.models || filters.models.has(entry.model)) &&
        (!filters.cases || filters.cases.has(entry.caseId)) &&
        (!filters.tasks || filters.tasks.has(entry.task)),
    );
    if (targetPlan.length === 0) {
      throw new BenchmarkError(
        'empty_selection',
        'The resume filters do not match any planned requests in this run.',
      );
    }
    runDir = runDirectory(resultsDir, run.runId);
  } else {
    const selections = resolveNewRunSelections(params, dataset);
    const plan = buildPlan(selections);
    const createdAt = new Date().toISOString();
    run = {
      schemaVersion: BENCHMARK_SCHEMA_VERSION,
      runId: makeRunId(mode),
      mode,
      status: 'running',
      stopReason: null,
      createdAt,
      updatedAt: createdAt,
      datasetVersion: dataset.version,
      datasetHash: hash,
      selections,
      options: resolveOptions(DEFAULT_OPTIONS, params),
      prompts: { ...SYSTEM_PROMPTS },
      modelConfigs: buildModelConfigs(selections.models),
      discovery: null,
      plan,
      records: [],
    };
    targetPlan = plan;
    runDir = runDirectory(resultsDir, run.runId);
  }

  const recordsByKey = new Map(run.records.map((record) => [planKey(record), record]));
  const pending = targetPlan.filter(
    (entry) => !isRecordComplete(recordsByKey.get(planKey(entry))),
  );

  if (pending.length === 0) {
    const allComplete = run.plan.every((entry) =>
      isRecordComplete(recordsByKey.get(planKey(entry))),
    );
    if (allComplete && run.status !== 'completed') {
      run.status = 'completed';
      run.stopReason = null;
      run.updatedAt = new Date().toISOString();
      await saveRun(resultsDir, run);
    }
    await writeReportFiles(runDir, renderAllReports(run, dataset));
    logger.info(
      `Nothing to run: all selected requests already have final responses. Reports refreshed in ${runDir}`,
    );
    return {
      run,
      runDir,
      pendingBefore: 0,
      ranCount: 0,
      blockedModels: [],
    };
  }

  const apiKey = typeof params.apiKey === 'string' ? params.apiKey.trim() : '';
  if (!apiKey) {
    throw new BenchmarkError(
      'missing_api_key',
      'GROQ_API_KEY is not set. Set it in the same PowerShell session that runs the benchmark; see scripts/ai-benchmark/README.md.',
    );
  }

  const retryLogger = (context) => (info) => {
    const message = `Retrying ${context} (attempt ${info.attempt} -> ${info.nextAttempt}) after ${info.delayMs} ms: ${info.reason}${info.httpStatus ? `, HTTP ${info.httpStatus}` : ''}`;
    logger.warn?.(message);
    params.onRetry?.(info);
  };

  const pendingModels = unique(pending.map((entry) => entry.model));
  logger.info(
    `Checking model availability for ${pendingModels.join(', ')} via ${GROQ_MODELS_URL} ...`,
  );
  const discovery = await discoverModels({
    apiKey,
    fetchImpl,
    sleep,
    now,
    wallNow,
    ...run.options,
    onRetry: retryLogger('model discovery'),
  });
  if (!discovery.ok) {
    const detail = discovery.error
      ? `${discovery.error.code}: ${discovery.error.message}`
      : 'unknown error';
    throw new BenchmarkError(
      'model_discovery_failed',
      `Could not verify model availability${discovery.httpStatus ? ` (HTTP ${discovery.httpStatus})` : ''}: ${detail}`,
    );
  }
  const missingModels = pendingModels.filter((model) => !discovery.modelIds.includes(model));
  if (missingModels.length > 0) {
    throw new BenchmarkError(
      'model_unavailable',
      `Model(s) not available to this Groq account: ${missingModels.join(', ')}`,
    );
  }
  run.discovery = {
    checkedAt: new Date().toISOString(),
    source: GROQ_MODELS_URL,
    checkedModels: pendingModels,
    available: true,
  };

  if (mode === 'resume') {
    run.status = 'running';
    run.stopReason = null;
    run.updatedAt = new Date().toISOString();
  }
  await saveRun(resultsDir, run);

  const blockedModels = new Map();
  let stopReason = null;
  let madeRequest = false;
  let ranCount = 0;
  logger.info(
    `Starting run ${run.runId}: ${pending.length} request(s) to execute, ${run.plan.length} planned, pacing ${run.options.pacingMs} ms.`,
  );

  for (let index = 0; index < pending.length; index += 1) {
    const entry = pending[index];
    if (params.shouldStop?.()) {
      stopReason = 'interrupted';
      break;
    }
    if (blockedModels.has(entry.model)) continue;

    if (madeRequest && run.options.pacingMs > 0) {
      await sleep(run.options.pacingMs);
    }
    if (params.shouldStop?.()) {
      stopReason = 'interrupted';
      break;
    }

    const testCase = caseMap.get(entry.caseId);
    const requestConfig = run.modelConfigs?.[entry.model]?.[entry.task];
    if (!testCase) {
      throw new BenchmarkError('invalid_run_file', `Test case ${entry.caseId} is missing from the dataset`);
    }
    if (!requestConfig) {
      throw new BenchmarkError(
        'invalid_run_file',
        `Missing stored request configuration for ${entry.model} / ${entry.task}`,
      );
    }

    madeRequest = true;
    const body = buildRequestBody({
      model: entry.model,
      task: entry.task,
      testCase,
      requestConfig,
      prompts: run.prompts,
    });
    logger.info(`[${index + 1}/${pending.length}] ${entry.model} | ${entry.caseId} | ${entry.task}`);

    const result = await requestCompletion({
      apiKey,
      body,
      fetchImpl,
      sleep,
      now,
      wallNow,
      ...run.options,
      onRetry: retryLogger(`${entry.model} | ${entry.caseId} | ${entry.task}`),
    });
    ranCount += 1;

    const record = buildRecord({
      runId: run.runId,
      model: entry.model,
      caseId: entry.caseId,
      task: entry.task,
      requestConfig,
      result,
      apiKey,
    });
    upsertRecord(run, record);
    recordsByKey.set(planKey(record), record);
    run.updatedAt = new Date().toISOString();
    run.status = 'running';
    run.stopReason = null;
    await saveRun(resultsDir, run);
    logRecord(logger, record, index + 1, pending.length);
    params.onRecord?.(record, run);

    if (record.error?.stopRun) {
      stopReason =
        record.error.code === 'quota_exhausted'
          ? 'quota_exhausted'
          : record.error.code === 'rate_limit_exceeded'
            ? 'rate_limit_exceeded'
            : record.error.code === 'authentication_error'
              ? 'authentication_error'
              : record.error.code === 'billing_error'
                ? 'billing_error'
                : 'api_error';
      logger.warn?.(`Stopping run: ${stopReason}. Existing results are preserved.`);
      break;
    }
    if (record.error?.blockModel) {
      blockedModels.set(entry.model, record.error.code);
      logger.warn?.(
        `Stopping further requests for ${entry.model}: ${record.error.code}. Other models will continue.`,
      );
    }
  }

  if (!stopReason) {
    const missingRecords = run.plan.filter((entry) => !recordsByKey.has(planKey(entry)));
    if (missingRecords.length > 0) {
      stopReason =
        blockedModels.size > 0
          ? `model_blocked: ${[...blockedModels.keys()].join(', ')}`
          : 'incomplete';
    }
  }

  run.status = stopReason ? 'halted' : 'completed';
  run.stopReason = stopReason;
  run.updatedAt = new Date().toISOString();
  await saveRun(resultsDir, run);
  await writeReportFiles(runDir, renderAllReports(run, dataset));
  logger.info(
    `Run ${run.runId} ${run.status}${stopReason ? ` (${stopReason})` : ''}. Reports written to ${runDir}`,
  );

  return {
    run,
    runDir,
    pendingBefore: pending.length,
    ranCount,
    blockedModels: [...blockedModels.keys()],
  };
}
