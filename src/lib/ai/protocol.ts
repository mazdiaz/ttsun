export const MODELS = ['qwen/qwen3.8-27b', 'openai/gpt-oss-120b', 'openai/gpt-oss-20b'] as const;
export type Model = typeof MODELS[number];
export type Feature = 'explanation' | 'translation' | 'example';
export type StudyInput = { feature: Feature; model: Model; sentence: string; word?: string; meaning?: string };
export type Answer =
	| { meaning: string; usage: string; nuance: string }
	| { translation: string }
	| { sentence: string; translation: string };

export function isModel(value: unknown): value is Model {
	return MODELS.some(model => model === value);
}

export function readAnswer(feature: Feature, value: unknown): Answer | undefined {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return;
	const fields = feature === 'explanation'
		? ['meaning', 'usage', 'nuance']
		: feature === 'example'
			? ['sentence', 'translation']
			: ['translation'];
	const record = value as Record<string, unknown>;
	if (Object.keys(record).length !== fields.length) return;
	const result = Object.fromEntries(fields.map(field => [field, typeof record[field] === 'string' ? record[field].trim() : '']));
	if (Object.values(result).some(text => !text || text.length > 2000)) return;
	return result as Answer;
}

// Bump when a prompt or the result contract changes.
export function cacheKey({ feature, model, word, sentence }: StudyInput) {
	return JSON.stringify([1, feature, model, feature === 'explanation' || feature === 'example' ? word : null, sentence]);
}
