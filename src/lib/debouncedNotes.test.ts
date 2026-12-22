import { afterEach, describe, expect, test, vi } from 'vitest';
import { createDebouncedNotes } from './debouncedNotes';
import { weeklyPlanService } from '@/services/weeklyPlanService';

const { upsert, from } = vi.hoisted(() => ({ upsert: vi.fn(), from: vi.fn() }));
vi.mock('@/integrations/supabase/client', () => ({ supabase: { from } }));
afterEach(() => { vi.useRealTimers(); vi.clearAllMocks(); });

describe('weekly note autosave', () => {
  test('typing replaces the pending draft, never appends older versions', async () => {
    vi.useFakeTimers();
    const old = vi.fn().mockResolvedValue(undefined);
    const latest = vi.fn().mockResolvedValue(undefined);
    const saver = createDebouncedNotes(vi.fn());
    saver.schedule('dinner', old);
    saver.schedule('dinner', latest);
    await vi.advanceTimersByTimeAsync(800);
    expect(old).not.toHaveBeenCalled();
    expect(latest).toHaveBeenCalledTimes(1);
  });

  test('leaving a field or page flushes all notes, including empty text', async () => {
    vi.useFakeTimers();
    const save = vi.fn().mockResolvedValue(undefined);
    const saver = createDebouncedNotes(vi.fn());
    saver.schedule('lunch', () => save('lunch', 'Lunch'));
    saver.schedule('dinner', () => save('dinner', ''));
    saver.flush();
    expect(save.mock.calls).toEqual([['lunch', 'Lunch'], ['dinner', '']]);
    await vi.advanceTimersByTimeAsync(800);
    expect(save).toHaveBeenCalledTimes(2);
  });

  test('failed saves report an error', async () => {
    const onError = vi.fn();
    const saver = createDebouncedNotes(onError);
    saver.schedule('dinner', () => Promise.reject(new Error('offline')));
    saver.flush();
    await Promise.resolve();
    expect(onError).toHaveBeenCalledTimes(1);
  });

  test('each meal uses an atomic replacement and clearing stores empty content', async () => {
    from.mockReturnValue({ upsert });
    upsert.mockResolvedValue({ error: null });
    for (const type of ['lunch', 'dinner', 'general'] as const) {
      await weeklyPlanService.upsertNote('plan', 2, type, 'Current text');
      await weeklyPlanService.upsertNote('plan', 2, type, '');
    }
    expect(upsert).toHaveBeenCalledTimes(6);
    expect(upsert).toHaveBeenLastCalledWith(expect.objectContaining({ content: '', note_type: 'general' }),
      { onConflict: 'plan_id,day_of_week,note_type' });
  });

  test('a slow older save finishes before the next save and Daily View waits for both', async () => {
    let finish: (value: unknown) => void;
    const slow = new Promise(resolve => { finish = resolve; });
    upsert.mockReturnValueOnce(slow).mockResolvedValue({ error: null });
    const order = vi.fn();
    const select = vi.fn();
    const query = { select, eq: vi.fn(), order };
    select.mockReturnValue(query);
    query.eq.mockReturnValue(query);
    order.mockReturnValueOnce(query).mockReturnValueOnce(query).mockResolvedValue({ data: [], error: null });
    from.mockReturnValue({ ...query, upsert });
    const first = weeklyPlanService.upsertNote('slow-plan', 2, 'dinner', 'Older');
    const second = weeklyPlanService.upsertNote('slow-plan', 2, 'dinner', 'Latest');
    const read = weeklyPlanService.getNotes('slow-plan');
    await Promise.resolve();
    expect(upsert).toHaveBeenCalledTimes(1);
    expect(select).not.toHaveBeenCalled();
    finish({ error: null });
    await Promise.all([first, second, read]);
    expect(upsert.mock.calls.map(([row]) => row.content)).toEqual(['Older', 'Latest']);
    expect(select).toHaveBeenCalledTimes(1);
  });

  test('server errors propagate instead of silently appearing saved', async () => {
    from.mockReturnValue({ upsert });
    upsert.mockResolvedValue({ error: new Error('save failed') });
    await expect(weeklyPlanService.upsertNote('failed-plan', 2, 'dinner', 'Text')).rejects.toThrow('save failed');
  });
});