import { describe, expect, it } from 'vitest';
import worker from '../src/index.js';

describe('worker skeleton', () => {
  it('answers /health', async () => {
    const res = await worker.fetch(new Request('https://lic.example/health'));
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
  });

  it('returns JSON 404 for unknown routes', async () => {
    const res = await worker.fetch(new Request('https://lic.example/nope'));
    expect(res.status).toBe(404);
    expect(res.headers.get('content-type')).toContain('application/json');
  });
});
