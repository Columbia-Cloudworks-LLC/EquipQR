import { afterEach, describe, expect, it, vi } from 'vitest';
import { recordSteps } from './capture';
import {
  redact,
  safeRoute,
  validReplay,
  replaySvg,
  type Replay,
} from '../../../../supabase/functions/_shared/ticket-data';

describe('report privacy', () => {
  afterEach(() => {
    document.body.replaceChildren();
    vi.useRealTimers();
  });
  it('removes links, credentials, email, query strings and private route segments', () => {
    const cleaned = redact(
      'Failed https://user.example/api?a=secret me@example.test\nCookie: secret\nAuthorization: Bearer secret\napi_key=secret',
    );
    expect(cleaned.replaceAll('[secret removed]', '')).not.toMatch(/secret|example|Cookie|Bearer/);
    expect(safeRoute('/dashboard/equipment/user@example.test?secret')).toBe('/dashboard/equipment');
    expect(safeRoute('/dashboard/personal-record')).toBe('/dashboard');
  });
  it('records bounded geometry and allowed labels, never typed text or DOM attributes', () => {
    vi.useFakeTimers();
    const button = document.createElement('button');
    button.textContent = 'Private customer';
    button.id = 'internal-id';
    button.getBoundingClientRect = () => new DOMRect(4, 5, 80, 50);
    document.body.append(button);
    let result: Replay | undefined;
    const stop = recordSteps((value) => {
      result = value;
    });
    vi.advanceTimersByTime(1000);
    button.textContent = 'Save';
    vi.advanceTimersByTime(31000);
    stop();
    expect(validReplay(result)).toBe(true);
    if (!result) throw Error('No replay');
    expect(result.duration).toBeLessThanOrEqual(30000);
    expect(JSON.stringify(result)).not.toMatch(/Private customer|internal-id/);
    expect(replaySvg(result)).toContain('Save');
    expect(replaySvg(result)).not.toMatch(/script|href|foreignObject/);
  });
});
