import { TASKS } from './constants.mjs';

export function planKey({ model, caseId, task }) {
  return `${model}::${caseId}::${task}`;
}

export function isRecordComplete(record) {
  return record?.status === 'ok' || record?.status === 'invalid_response';
}

export function isTruncated(record) {
  return record?.truncated === true || record?.finishReason === 'length';
}

export function mean(values) {
  const numbers = values.filter((value) => Number.isFinite(value));
  if (numbers.length === 0) return null;
  return numbers.reduce((sum, value) => sum + value, 0) / numbers.length;
}

export function median(values) {
  const numbers = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (numbers.length === 0) return null;
  const middle = Math.floor(numbers.length / 2);
  if (numbers.length % 2 === 1) return numbers[middle];
  return (numbers[middle - 1] + numbers[middle]) / 2;
}

/** Nearest-rank percentile; values at or below the returned value cover p%. */
export function percentileNearestRank(values, percentile) {
  const numbers = values.filter((value) => Number.isFinite(value)).sort((a, b) => a - b);
  if (numbers.length === 0) return null;
  const rank = Math.ceil((percentile / 100) * numbers.length);
  const index = Math.min(numbers.length - 1, Math.max(0, rank - 1));
  return numbers[index];
}

export function aggregateRecords(records, plannedCount = records.length) {
  const attempted = records.length;
  const successful = records.filter((record) => record.status === 'ok');
  const invalidResponses = records.filter((record) => record.status === 'invalid_response');
  const apiErrors = records.filter((record) => record.status === 'api_error');
  const jsonValidCount = records.filter((record) => record.jsonValid === true).length;
  const latencies = records
    .map((record) => record.latencyMs)
    .filter((value) => Number.isFinite(value));
  const promptTokens = records
    .map((record) => record.promptTokens)
    .filter((value) => Number.isFinite(value));
  const completionTokens = records
    .map((record) => record.completionTokens)
    .filter((value) => Number.isFinite(value));
  const totalTokens = records
    .map((record) => record.totalTokens)
    .filter((value) => Number.isFinite(value));
  const reasoningTokens = records
    .map((record) => record.reasoningTokens)
    .filter((value) => Number.isFinite(value));

  const wordCounts = records
    .filter(
      (record) =>
        record.task === 'explanation' &&
        record.status === 'ok' &&
        Number.isFinite(record.explanationWordCount),
    )
    .map((record) => record.explanationWordCount);

  return {
    plannedCount,
    attemptedCount: attempted,
    successfulRequests: successful.length,
    failedRequests: attempted - successful.length,
    invalidResponseCount: invalidResponses.length,
    apiErrorCount: apiErrors.length,
    notRunCount: Math.max(0, plannedCount - attempted),
    jsonValidCount,
    jsonValidationSuccessRate: attempted > 0 ? jsonValidCount / attempted : null,
    averageLatencyMs: mean(latencies),
    medianLatencyMs: median(latencies),
    p95LatencyMs: percentileNearestRank(latencies, 95),
    latencySampleCount: latencies.length,
    tokenUsageRecordCount: totalTokens.length,
    averagePromptTokens: mean(promptTokens),
    averageCompletionTokens: mean(completionTokens),
    averageTotalTokens: mean(totalTokens),
    totalPromptTokens: promptTokens.reduce((sum, value) => sum + value, 0),
    totalCompletionTokens: completionTokens.reduce((sum, value) => sum + value, 0),
    totalTokens: totalTokens.reduce((sum, value) => sum + value, 0),
    reasoningTokenRecordCount: reasoningTokens.length,
    totalReasoningTokens: reasoningTokens.reduce((sum, value) => sum + value, 0),
    averageReasoningTokens: mean(reasoningTokens),
    explanationWordCounts: {
      count: wordCounts.length,
      average: mean(wordCounts),
      min: wordCounts.length > 0 ? Math.min(...wordCounts) : null,
      max: wordCounts.length > 0 ? Math.max(...wordCounts) : null,
      within40To80: wordCounts.filter((count) => count >= 40 && count <= 80).length,
    },
    truncatedResponses: records.filter(isTruncated).length,
    totalRetries: records.reduce(
      (sum, record) => sum + (Number.isFinite(record.retryCount) ? record.retryCount : 0),
      0,
    ),
  };
}

/**
 * Aggregate planned combinations. Records present for combinations outside the
 * plan are ignored so a filtered resume still reports the full run consistently.
 */
export function buildAggregateScopes(run) {
  const recordMap = new Map(run.records.map((record) => [planKey(record), record]));
  const recordsFor = (predicate) =>
    run.plan
      .filter(predicate)
      .map((entry) => recordMap.get(planKey(entry)))
      .filter(Boolean);
  const plannedFor = (predicate) => run.plan.filter(predicate).length;

  const overall = aggregateRecords(recordsFor(() => true), plannedFor(() => true));
  const models = [...new Set(run.plan.map((entry) => entry.model))];
  const tasks = [...new Set(TASKS.filter((task) => run.plan.some((entry) => entry.task === task)))];

  const byModel = models.map((model) => {
    const all = aggregateRecords(
      recordsFor((entry) => entry.model === model),
      plannedFor((entry) => entry.model === model),
    );
    const byTask = {};
    for (const task of tasks) {
      byTask[task] = aggregateRecords(
        recordsFor((entry) => entry.model === model && entry.task === task),
        plannedFor((entry) => entry.model === model && entry.task === task),
      );
    }
    return { model, all, tasks: byTask };
  });

  const table = [{ label: 'Overall', aggregate: overall }];
  for (const { model, all, tasks: byTask } of byModel) {
    table.push({ label: `${model} — all`, aggregate: all });
    for (const task of tasks) {
      table.push({ label: `${model} — ${task}`, aggregate: byTask[task] });
    }
  }

  return { overall, byModel, tasks, table };
}
