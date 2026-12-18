export type SharedTimerStep = { label: string; seconds: number; manual: boolean; block: number; round: number; work: boolean };
export type SharedTimerClock = { index: number; phaseMs: number; elapsedMs: number; running: boolean };
export type SynchronizedTabata = { steps: SharedTimerStep[]; clock: SharedTimerClock; updatedAt: string; serverOffsetMs?: number };

export function serverClockOffset(timestamp: unknown, receivedAt: unknown, sent: number, received: number): number {
  const end = typeof timestamp === 'string' ? Date.parse(timestamp) : NaN;
  const start = typeof receivedAt === 'string' ? Date.parse(receivedAt) : NaN;
  if (!Number.isFinite(end)) return 0;
  return Number.isFinite(start) && end >= start && end - start <= received - sent
    ? ((start - sent) + (end - received)) / 2
    : end - (sent + received) / 2;
}

export function sharedClock(snapshot: SynchronizedTabata, now = Date.now()): SharedTimerClock {
  let { index, phaseMs, elapsedMs, running } = snapshot.clock;
  let pending = running ? Math.max(0, now + (snapshot.serverOffsetMs ?? 0) - Date.parse(snapshot.updatedAt)) : 0;
  while (pending > 0 && index < snapshot.steps.length) {
    const step = snapshot.steps[index];
    const consumed = step.manual ? pending : Math.min(pending, Math.max(0, step.seconds * 1000 - phaseMs));
    phaseMs += consumed; elapsedMs += consumed; pending -= consumed;
    if (!step.manual && phaseMs >= step.seconds * 1000) { index++; phaseMs = 0; }
  }
  return { index, phaseMs, elapsedMs, running: running && index < snapshot.steps.length };
}
export function sharedTimerSeconds(snapshot: SynchronizedTabata, now = Date.now()): number {
  const clock = sharedClock(snapshot, now);
  const step = snapshot.steps[clock.index];
  return step ? step.manual ? Math.floor(clock.phaseMs / 1000) : Math.max(0, Math.ceil(step.seconds - clock.phaseMs / 1000)) : 0;
}
