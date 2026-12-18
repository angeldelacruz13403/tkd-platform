import type { ScheduledTrainingBlock } from './ai-workout';
import type { HeartRateSample } from './training-heart-rate';

export type TrainingBlockMetric = ScheduledTrainingBlock & {
  sourceBlockId?: string;
  attemptNumber?: number;
  repeated?: boolean;
  startedAt?: string;
  endedAt?: string;
  elapsedSeconds: number;
  avgBpm: number;
  maxBpm: number;
  sampleCount: number;
  completed: boolean;
};

export type TrainingBlockTelemetry = {
  sessionId: string;
  startedAt: string;
  elapsedSeconds: number;
  trainingMode: string;
  awaitingBlock?: boolean;
  blockTimeOffsetSeconds?: number;
  manuallyFinishedBlockIds?: string[];
  synchronizedTabata?: import('./synchronized-tabata').SynchronizedTabata;
  currentBlock: TrainingBlockMetric & { index: number };
  blocks: TrainingBlockMetric[];
  bpmSeries: HeartRateSample[];
};

export type TrainingExecution = {
  sessionId: string;
  startedAt: string;
  title: string;
  attempts: TrainingBlockMetric[];
  activeAttemptId: string | null;
  bpmSeries: HeartRateSample[];
};

export function sourceBlockIndex(metric: Pick<TrainingBlockMetric, 'id' | 'sourceBlockId'> | undefined, plan: ScheduledTrainingBlock[]): number {
  return Math.max(0, plan.findIndex((block) => block.id === (metric?.sourceBlockId || metric?.id)));
}

let sequence = 0;
const elapsed = (start: string, now: number) => Math.max(0, Math.floor((now - Date.parse(start)) / 1000) || 0);
export const attemptLabel = (metric: Pick<TrainingBlockMetric, 'title' | 'attemptNumber' | 'repeated'>) =>
  `${metric.title}${metric.attemptNumber ? ` · Intento ${metric.attemptNumber}${metric.repeated ? ' (repetido)' : ''}` : ''}`;

export function snapshotExecution(state: TrainingExecution, now = Date.now()): TrainingExecution {
  return {
    ...state,
    attempts: state.attempts.map((attempt) => attempt.id === state.activeAttemptId
      ? { ...attempt, elapsedSeconds: attempt.startedAt ? elapsed(attempt.startedAt, now) : attempt.elapsedSeconds }
      : attempt),
  };
}

export function closeActiveBlock(state: TrainingExecution, now = Date.now()): TrainingExecution {
  const snapshot = snapshotExecution(state, now);
  return {
    ...snapshot,
    activeAttemptId: null,
    attempts: snapshot.attempts.map((attempt) => attempt.id === state.activeAttemptId
      ? { ...attempt, completed: true, endedAt: new Date(now).toISOString() }
      : attempt),
  };
}

export function beginBlock(state: TrainingExecution, block: ScheduledTrainingBlock, now = Date.now()): TrainingExecution {
  const closed = closeActiveBlock(state, now);
  const previous = closed.attempts.filter((attempt) => (attempt.sourceBlockId || attempt.id) === block.id);
  const attemptNumber = previous.reduce((max, attempt) => Math.max(max, attempt.attemptNumber || 1), 0) + 1;
  const attempt: TrainingBlockMetric = {
    ...block,
    id: `${state.sessionId}:${now.toString(36)}:${(++sequence).toString(36)}:${Math.random().toString(36).slice(2, 10)}`,
    sourceBlockId: block.id,
    attemptNumber,
    repeated: attemptNumber > 1,
    startedAt: new Date(now).toISOString(),
    elapsedSeconds: 0,
    avgBpm: 0,
    maxBpm: 0,
    sampleCount: 0,
    completed: false,
  };
  return { ...closed, activeAttemptId: attempt.id, attempts: [...closed.attempts, attempt] };
}

export function startExecution(sessionId: string, title: string, blocks: ScheduledTrainingBlock[], now = Date.now()): TrainingExecution {
  const state: TrainingExecution = { sessionId, title, startedAt: new Date(now).toISOString(), attempts: [], activeAttemptId: null, bpmSeries: [] };
  return blocks[0] ? beginBlock(state, blocks[0], now) : state;
}

export function sampleExecution(state: TrainingExecution, bpm: number, now = Date.now()): TrainingExecution {
  const snapshot = snapshotExecution(state, now);
  if (!Number.isInteger(bpm) || bpm < 30 || bpm > 250) return snapshot;
  const time = elapsed(state.startedAt, now);
  const last = state.bpmSeries[state.bpmSeries.length - 1];
  const blockId = state.activeAttemptId || undefined;
  if (last && last.blockId === blockId && time <= last.time) return snapshot;
  const bpmSeries = [...state.bpmSeries, { time, bpm, ...(blockId ? { blockId } : {}) }];
  const values = bpmSeries.filter((point) => point.blockId === blockId).map((point) => point.bpm);
  return {
    ...snapshot,
    bpmSeries,
    attempts: snapshot.attempts.map((attempt) => attempt.id === blockId ? {
      ...attempt,
      avgBpm: Math.round(values.reduce((sum, value) => sum + value, 0) / values.length),
      maxBpm: values.reduce((max, value) => Math.max(max, value), 0),
      sampleCount: values.length,
    } : attempt),
  };
}

export function executionTelemetry(state: TrainingExecution, plan: ScheduledTrainingBlock[], now = Date.now()): TrainingBlockTelemetry {
  const snapshot = snapshotExecution(state, now);
  const active = snapshot.attempts.find((attempt) => attempt.id === state.activeAttemptId);
  const last = active || snapshot.attempts[snapshot.attempts.length - 1];
  const fallback: TrainingBlockMetric = { id: '', title: 'Elige un bloque', durationMinutes: 0, elapsedSeconds: 0, avgBpm: 0, maxBpm: 0, sampleCount: 0, completed: true };
  const current = last || fallback;
  return {
    sessionId: state.sessionId,
    startedAt: state.startedAt,
    elapsedSeconds: elapsed(state.startedAt, now),
    trainingMode: state.title,
    awaitingBlock: !active,
    currentBlock: { ...current, index: Math.max(0, snapshot.attempts.findIndex((attempt) => attempt.id === current.id)) },
    blocks: snapshot.attempts,
    bpmSeries: snapshot.bpmSeries,
  };
}

export function resumeExecution(
  sessionId: string,
  title: string,
  plan: ScheduledTrainingBlock[],
  saved?: TrainingBlockTelemetry,
  metrics: TrainingBlockMetric[] = [],
  bpmSeries: HeartRateSample[] = [],
  now = Date.now(),
): TrainingExecution {
  const live = saved?.sessionId === sessionId ? saved : undefined;
  const source = live?.blocks || metrics;
  const currentId = live?.awaitingBlock ? undefined : live?.currentBlock?.id;
  const attempts = source.filter((metric) => metric.sourceBlockId || metric.completed || metric.sampleCount > 0 || metric.elapsedSeconds > 0 || metric.id === currentId)
    .map((metric) => ({ ...metric }));
  const candidate = currentId ? attempts.find((metric) => metric.id === currentId && !metric.completed)
    : live?.awaitingBlock ? undefined : [...attempts].reverse().find((metric) => !metric.completed);
  if (candidate && !candidate.startedAt) {
    candidate.startedAt = new Date(now - candidate.elapsedSeconds * 1000).toISOString();
  }
  const validStartedAt = live?.startedAt && Number.isFinite(Date.parse(live.startedAt)) ? live.startedAt
    : new Date(now - attempts.reduce((sum, metric) => sum + metric.elapsedSeconds, 0) * 1000).toISOString();
  const samples = new Map(bpmSeries.map((point) => [`${point.time}:${point.blockId || ''}`, point]));
  for (const point of live?.bpmSeries || []) samples.set(`${point.time}:${point.blockId || ''}`, point);
  const state: TrainingExecution = { sessionId, title, startedAt: validStartedAt, attempts, activeAttemptId: candidate?.id || null, bpmSeries: [...samples.values()].sort((a, b) => a.time - b.time) };
  // Sin instantánea, solo arrancamos el primer bloque si no existe ninguna ejecución previa.
  return !live && !attempts.length && plan[0] ? beginBlock(state, plan[0], now) : state;
}
