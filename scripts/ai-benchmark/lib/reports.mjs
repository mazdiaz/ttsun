import { CANDIDATE_MODELS, TASKS } from './constants.mjs';
import {
  buildAggregateScopes,
  isTruncated,
  mean,
  planKey,
} from './metrics.mjs';

const TASK_TITLES = {
  explanation: 'Contextual word explanation',
  translation: 'Sentence translation',
};

const STATUS_LABELS = {
  ok: 'ok',
  invalid_response: 'invalid response',
  api_error: 'API error',
  not_run: 'not run',
};

function fmtInt(value) {
  if (!Number.isFinite(value)) return '—';
  return Math.round(value).toLocaleString('en-US');
}

function fmtDecimal(value, digits = 1) {
  if (!Number.isFinite(value)) return '—';
  return value.toFixed(digits);
}

function fmtMs(value) {
  if (!Number.isFinite(value)) return '—';
  return Number.isInteger(value) ? String(value) : value.toFixed(1);
}

function fmtRate(value) {
  if (!Number.isFinite(value)) return 'n/a';
  return `${(value * 100).toFixed(1)}%`;
}

function fmtScore(value) {
  if (!Number.isFinite(value)) return 'N/A';
  return value.toFixed(2).replace(/\.?0+$/u, '') || '0';
}

function fmtScore2(value) {
  if (!Number.isFinite(value)) return 'N/A';
  return value.toFixed(2);
}

function escapeCell(value) {
  return String(value ?? '')
    .replace(/\r\n|\r|\n/gu, '<br>')
    .replace(/\|/gu, '\\|');
}

function statusLabel(record) {
  return STATUS_LABELS[record?.status ?? 'not_run'] ?? String(record?.status ?? 'not_run');
}

function modelOrder(run) {
  const ordered = [];
  for (const entry of run.plan) {
    if (!ordered.includes(entry.model)) ordered.push(entry.model);
  }
  const candidateIndex = new Map(CANDIDATE_MODELS.map((model, index) => [model, index]));
  return ordered.sort(
    (a, b) => (candidateIndex.get(a) ?? 999) - (candidateIndex.get(b) ?? 999),
  );
}

function datasetCaseMap(dataset) {
  return new Map(dataset.cases.map((testCase) => [testCase.id, testCase]));
}

/**
 * Return planned cases grouped by dataset order, then task order. Within a
 * case/task, models stay together for side-by-side comparison.
 */
function buildContexts(run, dataset) {
  const contexts = [];
  const orderedModels = modelOrder(run);
  for (const testCase of dataset.cases) {
    for (const task of TASKS) {
      const models = orderedModels.filter((model) =>
        run.plan.some(
          (entry) => entry.model === model && entry.caseId === testCase.id && entry.task === task,
        ),
      );
      if (models.length === 0) continue;
      const recordMap = new Map(run.records.map((record) => [planKey(record), record]));
      const rows = models.map((model) => ({
        model,
        record: recordMap.get(planKey({ model, caseId: testCase.id, task })) ?? null,
      }));
      contexts.push({ testCase, task, rows });
    }
  }
  return contexts;
}

function normalizeTableRow(cells) {
  return `| ${cells.map((cell) => escapeCell(cell)).join(' | ')} |`;
}

function tokenTriplet(record) {
  if (!record) return '—';
  return `${fmtInt(record.promptTokens)} / ${fmtInt(record.completionTokens)} / ${fmtInt(record.totalTokens)}`;
}

function reasoningCell(record) {
  if (!record) return '—';
  return fmtInt(record.reasoningTokens);
}

function configJson(config) {
  return JSON.stringify(config ?? {});
}

function nonValidDetails(rows) {
  const lines = [];
  const problems = rows.filter(({ record }) => record && record.status !== 'ok');
  if (problems.length === 0) return lines;
  lines.push('', '**Response details for non-valid results**', '');
  for (const { model, record } of problems) {
    const error = record.error;
    const reason = error ? `${error.code}: ${error.message}` : 'No valid structured response';
    lines.push(`- **${model}** — ${reason}`);
    if (Array.isArray(record.validationErrors) && record.validationErrors.length > 0) {
      lines.push(`  - Validation errors: ${record.validationErrors.join('; ')}`);
    }
    if (record.rawResponse !== null && record.rawResponse !== undefined) {
      lines.push(`  - Raw final response: ${JSON.stringify(record.rawResponse)}`);
    }
  }
  return lines;
}

export function renderMarkdownReport(run, dataset) {
  const lines = [];
  const scopes = buildAggregateScopes(run);
  const models = modelOrder(run);
  const plannedCount = run.plan.length;
  const attemptedCount = run.records.filter((record) =>
    run.plan.some((entry) => planKey(entry) === planKey(record)),
  ).length;

  lines.push('# Ttsun AI Benchmark Report', '');
  lines.push(`- **Run ID:** \`${run.runId}\``);
  lines.push(`- **Status:** ${run.status}${run.stopReason ? ` (${run.stopReason})` : ''}`);
  lines.push(`- **Mode:** ${run.mode}`);
  lines.push(`- **Created:** ${run.createdAt}`);
  lines.push(`- **Updated:** ${run.updatedAt}`);
  lines.push(`- **Dataset:** version ${dataset.version}, hash \`${run.datasetHash ?? 'unknown'}\``);
  lines.push(`- **Requests:** ${attemptedCount} recorded / ${plannedCount} planned`);
  lines.push(`- **Pacing between requests:** ${run.options?.pacingMs ?? '—'} ms`);
  lines.push(
    '- **Interpretation:** This report contains raw responses and automatically measured request metrics. It does not score linguistic quality or declare a winner; use `manual-evaluation.md` for that.',
    '',
  );

  lines.push('## Model configurations', '');
  const tasksInRun = TASKS.filter((task) => run.plan.some((entry) => entry.task === task));
  lines.push(
    normalizeTableRow(['Model', ...tasksInRun.map((task) => `${task} effective request config`)]),
  );
  lines.push(normalizeTableRow(['---', ...tasksInRun.map(() => '---')]));
  for (const model of models) {
    const configs = run.modelConfigs?.[model] ?? {};
    lines.push(
      normalizeTableRow([
        `\`${model}\``,
        ...tasksInRun.map((task) => configJson(configs[task])),
      ]),
    );
  }
  lines.push(
    '',
    'Provider-specific parameters are applied only to models documented as supporting them. Qwen receives `reasoning_format: "hidden"`; GPT-OSS models receive `include_reasoning: false` instead because they do not support `reasoning_format`. Temperatures, completion-token limits, streaming, and JSON object mode are identical across models. Reasoning-token usage is recorded separately when the API reports it and is never treated as final response content.',
    '',
  );

  lines.push('## Aggregate metrics', '');
  lines.push(
    'Successful means an HTTP-successful final response that passed the task schema. Failed includes API errors and schema-invalid responses. JSON validation rate uses attempted requests as its denominator. Average latency is the final HTTP attempt latency (retry waits excluded), P95 uses nearest-rank, and token averages use records where the API reported usage. Explanation word counts cover valid explanation responses.',
    '',
  );
  lines.push('### Outcomes and validation', '');
  lines.push(
    normalizeTableRow([
      'Scope',
      'Planned',
      'Attempted',
      'OK',
      'Invalid response',
      'API errors',
      'Not run',
      'JSON valid rate',
      'Truncated',
      'Retries',
    ]),
  );
  lines.push(normalizeTableRow(Array(10).fill('---')));
  for (const { label, aggregate: a } of scopes.table) {
    lines.push(
      normalizeTableRow([
        label,
        fmtInt(a.plannedCount),
        fmtInt(a.attemptedCount),
        fmtInt(a.successfulRequests),
        fmtInt(a.invalidResponseCount),
        fmtInt(a.apiErrorCount),
        fmtInt(a.notRunCount),
        fmtRate(a.jsonValidationSuccessRate),
        fmtInt(a.truncatedResponses),
        fmtInt(a.totalRetries),
      ]),
    );
  }

  lines.push('', '### Latency and token usage', '');
  lines.push(
    normalizeTableRow([
      'Scope',
      'Latency n',
      'Avg latency (ms)',
      'Median latency (ms)',
      'P95 latency (ms)',
      'Token n',
      'Avg prompt',
      'Avg completion',
      'Avg total',
      'Total tokens',
      'Reasoning tokens (total / n)',
    ]),
  );
  lines.push(normalizeTableRow(Array(11).fill('---')));
  for (const { label, aggregate: a } of scopes.table) {
    lines.push(
      normalizeTableRow([
        label,
        fmtInt(a.latencySampleCount),
        fmtDecimal(a.averageLatencyMs),
        fmtDecimal(a.medianLatencyMs),
        fmtDecimal(a.p95LatencyMs),
        fmtInt(a.tokenUsageRecordCount),
        fmtDecimal(a.averagePromptTokens),
        fmtDecimal(a.averageCompletionTokens),
        fmtDecimal(a.averageTotalTokens),
        fmtInt(a.totalTokens),
        a.reasoningTokenRecordCount > 0
          ? `${fmtInt(a.totalReasoningTokens)} / ${fmtInt(a.reasoningTokenRecordCount)}`
          : '—',
      ]),
    );
  }

  const explanationScopes = scopes.table.filter(
    ({ aggregate }) => aggregate.explanationWordCounts.count > 0,
  );
  if (explanationScopes.length > 0) {
    lines.push('', '### Explanation word counts', '');
    lines.push(
      normalizeTableRow([
        'Scope',
        'Valid explanations',
        'Avg words',
        'Min',
        'Max',
        'Within 40–80 words',
        'Truncated responses',
      ]),
    );
    lines.push(normalizeTableRow(Array(7).fill('---')));
    for (const { label, aggregate: a } of explanationScopes) {
      const words = a.explanationWordCounts;
      lines.push(
        normalizeTableRow([
          label,
          fmtInt(words.count),
          fmtDecimal(words.average),
          fmtInt(words.min),
          fmtInt(words.max),
          fmtInt(words.within40To80),
          fmtInt(a.truncatedResponses),
        ]),
      );
    }
  }

  lines.push('', '## Test cases', '');
  let currentCaseId = null;
  for (const context of buildContexts(run, dataset)) {
    const { testCase, task, rows } = context;
    if (testCase.id !== currentCaseId) {
      currentCaseId = testCase.id;
      lines.push(`## Test case ${testCase.id} — ${testCase.targetWord}`, '');
      lines.push(`- **Sentence:** ${testCase.sentence}`);
      lines.push(`- **Linguistic category:** ${testCase.category}`);
      lines.push(`- **Focus:** ${testCase.focus}`);
      lines.push(`- **Reference evaluation notes:** ${testCase.evaluationNotes}`);
      lines.push(
        `- **Acceptable contextual interpretations:** ${testCase.acceptableInterpretations.join('; ')}`,
      );
      lines.push(
        `- **Common incorrect interpretations:** ${testCase.commonIncorrectInterpretations.join('; ')}`,
      );
      lines.push(
        `- **Reference translations (acceptable examples, not the only valid translations):** ${testCase.referenceTranslations.join(' | ')}`,
        '',
      );
    }

    lines.push(`### ${TASK_TITLES[task]}`, '');
    if (task === 'explanation') {
      lines.push(
        normalizeTableRow([
          'Model',
          'Status',
          'Meaning',
          'Usage',
          'Nuance',
          'Words',
          'Latency (ms)',
          'Prompt / Completion / Total tokens',
          'Reasoning tokens',
          'Finish',
          'Retries',
        ]),
      );
      lines.push(normalizeTableRow(Array(11).fill('---')));
      for (const { model, record } of rows) {
        const ok = record?.status === 'ok';
        lines.push(
          normalizeTableRow([
            `\`${model}\``,
            statusLabel(record),
            ok ? record.parsed?.meaning ?? '' : '—',
            ok ? record.parsed?.usage ?? '' : '—',
            ok ? record.parsed?.nuance ?? '' : '—',
            ok ? fmtInt(record.explanationWordCount) : '—',
            record ? fmtMs(record.latencyMs) : '—',
            tokenTriplet(record),
            reasoningCell(record),
            record?.finishReason ?? '—',
            record ? fmtInt(record.retryCount) : '—',
          ]),
        );
      }
    } else {
      lines.push(
        normalizeTableRow([
          'Model',
          'Status',
          'Translation',
          'Latency (ms)',
          'Prompt / Completion / Total tokens',
          'Reasoning tokens',
          'Finish',
          'Retries',
        ]),
      );
      lines.push(normalizeTableRow(Array(8).fill('---')));
      for (const { model, record } of rows) {
        const ok = record?.status === 'ok';
        lines.push(
          normalizeTableRow([
            `\`${model}\``,
            statusLabel(record),
            ok ? record.parsed?.translation ?? '' : '—',
            record ? fmtMs(record.latencyMs) : '—',
            tokenTriplet(record),
            reasoningCell(record),
            record?.finishReason ?? '—',
            record ? fmtInt(record.retryCount) : '—',
          ]),
        );
      }
    }
    lines.push(...nonValidDetails(rows), '');
  }

  return `${lines.join('\n')}\n`;
}

const CSV_COLUMNS = [
  'run_id',
  'timestamp',
  'test_case_id',
  'target_word',
  'task_type',
  'model_id',
  'status',
  'json_valid',
  'http_status',
  'finish_reason',
  'truncated',
  'latency_ms',
  'prompt_tokens',
  'completion_tokens',
  'total_tokens',
  'reasoning_tokens',
  'explanation_word_count',
  'retry_count',
  'error_code',
  'error_message',
  'validation_errors',
  'meaning',
  'usage',
  'nuance',
  'translation',
  'raw_response',
];

function csvCell(value) {
  if (value === null || value === undefined) return '';
  const text = typeof value === 'string' ? value : String(value);
  if (/[",\r\n]/u.test(text) || /^\s|\s$/u.test(text)) {
    return `"${text.replace(/"/gu, '""')}"`;
  }
  return text;
}

function blankable(value) {
  return value === null || value === undefined ? '' : value;
}

/**
 * UTF-8 CSV with BOM so spreadsheet applications on Windows open Japanese text
 * correctly. One row per planned model/case/task combination, including not-run
 * rows, with the raw final response kept as the last column.
 */
export function renderCsvSummary(run, dataset) {
  const caseById = datasetCaseMap(dataset);
  const recordMap = new Map(run.records.map((record) => [planKey(record), record]));
  const lines = [CSV_COLUMNS.map(csvCell).join(',')];

  for (const entry of run.plan) {
    const record = recordMap.get(planKey(entry)) ?? null;
    const testCase = caseById.get(entry.caseId);
    const parsed = record?.parsed ?? null;
    const row = {
      run_id: run.runId,
      timestamp: record?.timestamp ?? '',
      test_case_id: entry.caseId,
      target_word: testCase?.targetWord ?? '',
      task_type: entry.task,
      model_id: entry.model,
      status: record?.status ?? 'not_run',
      json_valid: record ? record.jsonValid === true : '',
      http_status: blankable(record?.httpStatus),
      finish_reason: blankable(record?.finishReason),
      truncated: record ? isTruncated(record) : '',
      latency_ms: blankable(record?.latencyMs),
      prompt_tokens: blankable(record?.promptTokens),
      completion_tokens: blankable(record?.completionTokens),
      total_tokens: blankable(record?.totalTokens),
      reasoning_tokens: blankable(record?.reasoningTokens),
      explanation_word_count: blankable(record?.explanationWordCount),
      retry_count: blankable(record?.retryCount),
      error_code: blankable(record?.error?.code),
      error_message: blankable(record?.error?.message),
      validation_errors: record?.validationErrors?.join('; ') ?? '',
      meaning: entry.task === 'explanation' && typeof parsed?.meaning === 'string' ? parsed.meaning : '',
      usage: entry.task === 'explanation' && typeof parsed?.usage === 'string' ? parsed.usage : '',
      nuance: entry.task === 'explanation' && typeof parsed?.nuance === 'string' ? parsed.nuance : '',
      translation:
        entry.task === 'translation' && typeof parsed?.translation === 'string' ? parsed.translation : '',
      raw_response: blankable(record?.rawResponse),
    };
    lines.push(CSV_COLUMNS.map((column) => csvCell(row[column])).join(','));
  }

  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function round2(value) {
  return Math.round(value * 100) / 100;
}

function buildAutoScorers(rows) {
  const okRecords = rows.map((row) => row.record).filter((record) => record?.status === 'ok');
  const positiveLatencies = okRecords
    .map((record) => record.latencyMs)
    .filter((value) => Number.isFinite(value) && value > 0);
  const positiveTokens = okRecords
    .map((record) => record.totalTokens)
    .filter((value) => Number.isFinite(value) && value > 0);
  const minLatency = positiveLatencies.length > 0 ? Math.min(...positiveLatencies) : null;
  const minTokens = positiveTokens.length > 0 ? Math.min(...positiveTokens) : null;

  return (record) => {
    if (!record) return { speed: null, token: null };
    if (record.status !== 'ok') return { speed: 0, token: 0 };
    const speed =
      minLatency === null || !(record.latencyMs > 0)
        ? 5
        : round2(Math.min(5, (5 * minLatency) / record.latencyMs));
    const token =
      minTokens === null || !(record.totalTokens > 0)
        ? 5
        : round2(Math.min(5, (5 * minTokens) / record.totalTokens));
    return { speed, token };
  };
}

export function renderEvaluationWorksheet(run, dataset) {
  const lines = [];
  const contexts = buildContexts(run, dataset);
  const models = modelOrder(run);

  lines.push('# Ttsun AI Benchmark — Manual Evaluation Worksheet', '');
  lines.push(`- **Run ID:** \`${run.runId}\``);
  lines.push(`- **Run status:** ${run.status}${run.stopReason ? ` (${run.stopReason})` : ''}`);
  lines.push(`- **Dataset:** version ${dataset.version}, hash \`${run.datasetHash ?? 'unknown'}\``);
  lines.push('- **Evaluator:** ____________________');
  lines.push('- **Evaluation date:** ____________________');
  lines.push('');

  lines.push('## Rubric (score each criterion from 0 to 5)', '');
  lines.push('| Criterion | Weight | What to assess |');
  lines.push('|---|---:|---|');
  lines.push('| Contextual accuracy | 35% | Does the explanation identify the correct contextual sense and avoid unsupported claims or overinterpretation? |');
  lines.push('| Explanation quality | 25% | Is the explanation clear, accurate, and useful, with appropriate nuance and detail for a learner? |');
  lines.push('| Translation naturalness | 20% | Is the English fluent and natural while remaining faithful to the Japanese meaning, tone, and register? |');
  lines.push('| Output consistency | 10% | Does the response follow the requested JSON schema and all instructions, including length and no extra content? |');
  lines.push('| Response speed | 5% | Relative latency score, pre-filled from measured latency (higher is faster). |');
  lines.push('| Token efficiency | 5% | Relative total-token score, pre-filled from measured usage (lower usage is better). |');
  lines.push('');
  lines.push('Suggested anchors: `0` = wrong or unusable; `1` = largely wrong; `2` = partly correct with major issues; `3` = adequate with noticeable issues; `4` = strong with minor issues; `5` = accurate, natural, and fully compliant.');
  lines.push('');

  lines.push('## How to calculate the combined weighted score', '');
  lines.push('Do not declare a linguistic winner before completing this worksheet. Report latency and token metrics separately as well.');
  lines.push('');
  lines.push('For each model, average each criterion over the responses where it applies:');
  lines.push('');
  lines.push('- **Contextual accuracy** and **Explanation quality**: attempted explanation responses.');
  lines.push('- **Translation naturalness**: attempted translation responses.');
  lines.push('- **Output consistency**: all attempted responses (both tasks).');
  lines.push('- **Response speed** and **Token efficiency**: all attempted responses (both tasks), using the pre-filled automatic scores.');
  lines.push('');
  lines.push('Then calculate the model score on a 0–5 scale:');
  lines.push('');
  lines.push('```text');
  lines.push('weighted = 0.35 * contextual_accuracy');
  lines.push('         + 0.25 * explanation_quality');
  lines.push('         + 0.20 * translation_naturalness');
  lines.push('         + 0.10 * output_consistency');
  lines.push('         + 0.05 * response_speed');
  lines.push('         + 0.05 * token_efficiency');
  lines.push('```');
  lines.push('');
  lines.push('Normalization and missing-data rules:');
  lines.push('');
  lines.push('- **Speed normalization:** within each test case and task, among valid responses (`status = ok`), the fastest latency receives 5; each other valid response receives `min(5, 5 × fastest_latency / own_latency)`, rounded to two decimals. Invalid or failed responses receive 0.');
  lines.push('- **Token normalization:** within each test case and task, among valid responses, the lowest total-token count receives 5; each other valid response receives `min(5, 5 × lowest_tokens / own_tokens)`, rounded to two decimals. Total tokens include reasoning tokens when reported. Invalid or failed responses receive 0.');
  lines.push('- **Failed or schema-invalid responses:** count as 0 on every applicable criterion and in the speed/token averages; they are already pre-filled as 0.');
  lines.push('- **Not-run responses:** excluded from every average and flagged in the table. If any criterion has no attempted, scored responses for a model, leave the weighted score as N/A rather than treating it as zero. An incomplete run should be resumed before final comparison.');
  lines.push('- **Blank manual cells:** a blank linguistic score means “not yet scored”; do not treat it as zero. Compute the weighted score only after all applicable linguistic cells are filled.');
  lines.push('- **Reference answers:** `referenceTranslations` and the evaluation notes are guides, not the only acceptable answers. Accept any linguistically valid response that fits the context.');
  lines.push('');

  const autoByKey = new Map();
  for (const context of contexts) {
    const scorer = buildAutoScorers(context.rows);
    for (const row of context.rows) {
      const key = planKey({
        model: row.model,
        caseId: context.testCase.id,
        task: context.task,
      });
      autoByKey.set(key, scorer(row.record));
    }
  }

  for (const context of contexts) {
    const { testCase, task, rows } = context;
    lines.push(`## Test case ${testCase.id} — ${testCase.targetWord} — ${TASK_TITLES[task]}`, '');
    lines.push(`- **Sentence:** ${testCase.sentence}`);
    lines.push(`- **Focus:** ${testCase.focus}`);
    lines.push(`- **Reference notes:** ${testCase.evaluationNotes}`);
    lines.push(
      `- **Reference translations (not exhaustive):** ${testCase.referenceTranslations.join(' | ')}`,
    );
    lines.push(
      `- **Acceptable interpretations:** ${testCase.acceptableInterpretations.join('; ')}`,
    );
    lines.push(
      `- **Watch for:** ${testCase.commonIncorrectInterpretations.join('; ')}`,
      '',
    );

    lines.push(
      '| Model | Status | Contextual accuracy (35%) | Explanation quality (25%) | Translation naturalness (20%) | Output consistency (10%) | Speed (5%, auto) | Tokens (5%, auto) | Notes |',
    );
    lines.push('|---|---|---|---|---|---|---|---|---|');
    for (const row of rows) {
      const key = planKey({ model: row.model, caseId: testCase.id, task });
      const auto = autoByKey.get(key);
      const record = row.record;
      const status = statusLabel(record);
      let ca;
      let eq;
      let tn;
      let oc;
      let speed;
      let token;
      if (!record) {
        ca = 'N/A';
        eq = 'N/A';
        tn = 'N/A';
        oc = 'N/A';
        speed = 'N/A';
        token = 'N/A';
      } else if (record.status === 'ok') {
        ca = task === 'explanation' ? '____' : 'N/A';
        eq = task === 'explanation' ? '____' : 'N/A';
        tn = task === 'translation' ? '____' : 'N/A';
        oc = '____';
        speed = fmtScore(auto.speed);
        token = fmtScore(auto.token);
      } else {
        ca = task === 'explanation' ? '0' : 'N/A';
        eq = task === 'explanation' ? '0' : 'N/A';
        tn = task === 'translation' ? '0' : 'N/A';
        oc = '0';
        speed = '0';
        token = '0';
      }
      lines.push(
        normalizeTableRow([
          `\`${row.model}\``,
          status,
          ca,
          eq,
          tn,
          oc,
          speed,
          token,
          '',
        ]),
      );
    }
    lines.push('');
  }

  lines.push('## Model summary', '');
  lines.push(
    'Copy the averages into the manual columns, then compute the weighted score using the formula above. Speed and token averages are pre-filled from all attempted responses for that model.',
    '',
  );
  lines.push(
    '| Model | Avg contextual accuracy (35%) | Avg explanation quality (25%) | Avg translation naturalness (20%) | Avg output consistency (10%) | Avg speed (5%, auto) | Avg tokens (5%, auto) | Weighted score (0–5) |',
  );
  lines.push('|---|---|---|---|---|---|---|---|');
  for (const model of models) {
    const plannedTasks = new Set(
      run.plan.filter((entry) => entry.model === model).map((entry) => entry.task),
    );
    const attemptedKeys = contexts
      .flatMap((context) =>
        context.rows
          .filter((row) => row.model === model && row.record)
          .map((row) => ({
            key: planKey({ model, caseId: context.testCase.id, task: context.task }),
          })),
      )
      .map((entry) => entry.key);
    const speedScores = attemptedKeys
      .map((key) => autoByKey.get(key)?.speed)
      .filter((value) => Number.isFinite(value));
    const tokenScores = attemptedKeys
      .map((key) => autoByKey.get(key)?.token)
      .filter((value) => Number.isFinite(value));
    lines.push(
      normalizeTableRow([
        `\`${model}\``,
        plannedTasks.has('explanation') ? '____' : 'N/A',
        plannedTasks.has('explanation') ? '____' : 'N/A',
        plannedTasks.has('translation') ? '____' : 'N/A',
        plannedTasks.size > 0 && attemptedKeys.length > 0 ? '____' : 'N/A',
        speedScores.length > 0 ? fmtScore2(mean(speedScores)) : 'N/A',
        tokenScores.length > 0 ? fmtScore2(mean(tokenScores)) : 'N/A',
        '____',
      ]),
    );
  }
  lines.push('');
  lines.push('### Evaluator notes', '');
  lines.push('_Record overall observations, disagreements between models, and any cases requiring a second opinion here._', '');
  lines.push('- ');
  lines.push('');

  return `${lines.join('\n')}\n`;
}

export function renderAllReports(run, dataset) {
  return {
    report: renderMarkdownReport(run, dataset),
    csv: renderCsvSummary(run, dataset),
    worksheet: renderEvaluationWorksheet(run, dataset),
  };
}
