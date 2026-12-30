import { SYSTEM_PROMPTS } from './constants.mjs';

/**
 * Build messages for a single task. Only the target word and sentence from
 * the test case are sent; evaluation notes, interpretations, and reference
 * translations stay local.
 */
export function buildMessages(task, testCase, prompts = SYSTEM_PROMPTS) {
  if (task === 'explanation') {
    return [
      { role: 'system', content: prompts.explanation },
      {
        role: 'user',
        content: `Target word: ${testCase.targetWord}\nSentence: ${testCase.sentence}`,
      },
    ];
  }
  if (task === 'translation') {
    return [
      { role: 'system', content: prompts.translation },
      { role: 'user', content: testCase.sentence },
    ];
  }
  throw new Error(`Unknown task: ${task}`);
}

export function buildRequestBody({ model, task, testCase, requestConfig, prompts = SYSTEM_PROMPTS }) {
  return {
    model,
    messages: buildMessages(task, testCase, prompts),
    ...requestConfig,
  };
}
