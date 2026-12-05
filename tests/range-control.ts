import { expect, type Locator } from '@playwright/test';

export async function setRange(range: Locator, value: number) {
	const { current, step } = await range.evaluate((input: HTMLInputElement) => ({
		current: input.valueAsNumber, step: Number(input.step)
	}));
	const key = value > current ? 'ArrowRight' : 'ArrowLeft';
	for (let press = 0; press < Math.round(Math.abs(value - current) / step); press++) {
		await range.press(key);
	}
	await expect(range).toHaveValue(String(value));
}
