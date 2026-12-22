// Drafts stay visible immediately; blur, week changes, and navigation flush the latest value.
export function createDebouncedNotes(onError: () => void, delay = 800) {
  const pending = new Map<string, { timer: ReturnType<typeof setTimeout>; save: () => Promise<void> }>();
  const flush = () => {
    for (const [key, entry] of pending) {
      clearTimeout(entry.timer);
      pending.delete(key);
      void entry.save().catch(onError);
    }
  };
  return {
    schedule(key: string, save: () => Promise<void>) {
      const previous = pending.get(key);
      if (previous) clearTimeout(previous.timer);
      const timer = setTimeout(() => {
        pending.delete(key);
        void save().catch(onError);
      }, delay);
      pending.set(key, { timer, save });
    },
    flush,
  };
}