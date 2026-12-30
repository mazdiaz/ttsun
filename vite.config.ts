import { sveltekit } from '@sveltejs/kit/vite';
import { defineConfig } from 'vite';
import { localStudyAi } from './scripts/local-study-ai.ts';
import { localCovers } from './scripts/local-covers.ts';

export default defineConfig({ plugins: [localStudyAi(), localCovers(), sveltekit()] });
