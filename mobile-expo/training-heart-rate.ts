export type HeartRateSample = { time: number; bpm: number; blockId?: string };
export type ExerciseMetric = {
  id: string;
  title: string;
  avgBpm: number;
  maxBpm: number;
  sampleCount: number;
  elapsedSeconds?: number;
  sourceBlockId?: string;
  attemptNumber?: number;
  repeated?: boolean;
  startedAt?: string;
  endedAt?: string;
};

export function samplesForExercise(samples: HeartRateSample[] | undefined, blockId: string): HeartRateSample[] {
  return (samples || []).filter((sample) => sample.blockId === blockId && Number.isFinite(sample.time) && Number.isFinite(sample.bpm) && sample.bpm > 0);
}

export function formatSampleTime(seconds: number): string {
  const value = Math.max(0, Math.floor(seconds));
  return `${Math.floor(value / 60)}:${String(value % 60).padStart(2, "0")}`;
}
