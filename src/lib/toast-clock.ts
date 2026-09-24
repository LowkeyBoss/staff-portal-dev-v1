/** One clock owns the toast lifetime. CSS progress uses the same duration and
 * pauses on the same hover/focus boundary; this clock owns actual dismissal. */
export class ToastClock {
  private entries = new Map<string, { remaining: number; startedAt: number; timer: ReturnType<typeof setTimeout> | null }>();

  constructor(private dismiss: (id: string) => void, private now = () => Date.now()) {}

  start(id: string, duration: number) {
    this.cancel(id);
    const remaining = Math.max(0, duration);
    this.entries.set(id, { remaining, startedAt: this.now(), timer: setTimeout(() => this.finish(id), remaining) });
  }

  pause(id: string) {
    const entry = this.entries.get(id);
    if (!entry || entry.timer === null) return;
    clearTimeout(entry.timer);
    entry.remaining = Math.max(0, entry.remaining - (this.now() - entry.startedAt));
    entry.timer = null;
  }

  resume(id: string) {
    const entry = this.entries.get(id);
    if (!entry || entry.timer !== null) return;
    entry.startedAt = this.now();
    entry.timer = setTimeout(() => this.finish(id), entry.remaining);
  }

  cancel(id: string) {
    const entry = this.entries.get(id);
    if (entry?.timer !== null && entry?.timer !== undefined) clearTimeout(entry.timer);
    this.entries.delete(id);
  }

  ids() { return this.entries.keys(); }

  clear() {
    for (const id of this.entries.keys()) this.cancel(id);
  }

  private finish(id: string) {
    this.cancel(id);
    this.dismiss(id);
  }
}
