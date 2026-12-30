import { base } from '$app/paths';
import { openDB, type DBSchema } from 'idb';
import { cacheKey, isModel, MODELS, readAnswer, type Answer, type StudyInput } from './protocol';

export const AI_PREFERENCES = 'ttsun:study-ai-v1';
const defaults = {
	enabled: false,
	explanation: true,
	translation: true,
	model: MODELS[0] as StudyInput['model'],
	layout: 'compact' as 'compact' | 'editorial'
};
export type AiPreferences = typeof defaults;

export function readAiPreferences(): AiPreferences {
	try {
		const value = JSON.parse(localStorage.getItem(AI_PREFERENCES) ?? 'null');
		return {
			enabled: value?.enabled === true,
			explanation: value?.explanation !== false,
			translation: value?.translation !== false,
			model: isModel(value?.model) ? value.model : defaults.model,
			layout: value?.layout === 'editorial' ? 'editorial' : 'compact'
		};
	} catch { return { ...defaults }; }
}

export function saveAiPreferences(patch: Partial<AiPreferences>) {
	const next = { ...readAiPreferences(), ...patch };
	localStorage.setItem(AI_PREFERENCES, JSON.stringify(next));
	return next;
}

interface CacheDatabase extends DBSchema {
	answers: { key: string; value: Answer };
	metadata: { key: 'revision'; value: number };
}

let opening: ReturnType<typeof connect> | undefined;
function connect() {
	return openDB<CacheDatabase>('ttsun-study-ai', 1, {
		upgrade(database) {
			database.createObjectStore('answers');
			database.createObjectStore('metadata');
		},
		terminated() { opening = undefined; }
	}).catch(cause => {
		opening = undefined;
		throw cause;
	});
}
const cache = () => opening ??= connect();

export async function cachedAnswer(input: StudyInput) {
	return readAnswer(input.feature, await (await cache()).get('answers', cacheKey(input)));
}

export async function countAnswers() {
	return (await cache()).count('answers');
}

export async function clearAnswers() {
	const transaction = (await cache()).transaction(['answers', 'metadata'], 'readwrite');
	const metadata = transaction.objectStore('metadata');
	const revision = await metadata.get('revision') ?? 0;
	await Promise.all([
		transaction.objectStore('answers').clear(),
		metadata.put(revision + 1, 'revision'),
		transaction.done
	]);
}

type LocalReply = { configured?: boolean; connected?: boolean; answer?: unknown; error?: string; retryAt?: number };

export class AiRequestError extends Error {
	constructor(message: string, readonly retryAt = 0) { super(message); }
}

export async function localAiRequest(body: object): Promise<LocalReply> {
	let response: Response;
	try {
		response = await fetch(`${base}/__ttsun-study-ai`, {
			method: 'POST',
			headers: { 'Content-Type': 'application/json' },
			body: JSON.stringify(body),
			signal: AbortSignal.timeout(30_000),
			redirect: 'error'
		});
	} catch (cause) {
		throw new AiRequestError(cause instanceof DOMException && cause.name === 'TimeoutError'
			? 'AI request timed out. Try again.' : 'Could not reach the local AI service. Try again.');
	}
	if (!response.headers.get('content-type')?.startsWith('application/json')) {
		throw new AiRequestError('AI assistance is available on the local Ttsun development server.');
	}
	const payload: LocalReply = await response.json().catch(() => { throw new AiRequestError('The local AI service returned an invalid response.'); });
	if (response.status === 429) {
		const retryAt = Number.isFinite(payload.retryAt) ? payload.retryAt! : Date.now() + 60_000;
		throw new AiRequestError('Groq rate limit reached.', retryAt);
	}
	if (!response.ok) throw new AiRequestError(payload.error ?? 'The local AI request failed.');
	return payload;
}

type Generation = { answer: Answer; saved: boolean };
const pending = new Map<string, Promise<Generation>>();

export function pendingAnswer(input: StudyInput) {
	return pending.get(cacheKey(input));
}

export function generateAnswer(input: StudyInput) {
	const identity = cacheKey(input);
	const existing = pending.get(identity);
	if (existing) return existing;
	const job = requestAnswer(input, identity).finally(() => pending.delete(identity));
	pending.set(identity, job);
	return job;
}

async function requestAnswer(input: StudyInput, identity: string): Promise<Generation> {
	const target = await cache().catch(() => undefined);
	const revision = target ? (await target.get('metadata', 'revision').catch(() => undefined)) ?? 0 : 0;
	const payload = await localAiRequest({ action: 'generate', ...input });
	const answer = readAnswer(input.feature, payload.answer);
	if (!answer) throw new AiRequestError('Groq returned an incomplete or invalid response. Try again.');
	try {
		if (target) {
			const transaction = target.transaction(['answers', 'metadata'], 'readwrite');
			const current = await transaction.objectStore('metadata').get('revision') ?? 0;
			const saved = current === revision;
			if (saved) await transaction.objectStore('answers').put(answer, identity);
			await transaction.done;
			return { answer, saved };
		}
	} catch { /* A temporary storage failure must not hide a valid answer. */ }
	return { answer, saved: false };
}
