import { buildAdvancedSteps, validateAdvancedTabata } from './advanced-tabata';
import type { AdvancedTabataConfig } from './advanced-tabata';

export type BasicTabataKey = keyof Omit<TabataConfig, 'advanced'>;

export interface TabataConfig {
  workSeconds: number;
  rounds: number;
  roundRestSeconds: number;
  exerciseRestSeconds: number;
  preparationSeconds: number;
  blocks?: number;
  advanced?: AdvancedTabataConfig;
}

export interface ScheduledTrainingBlock {
  id: string;
  title: string;
  durationMinutes: number;
  instructions?: string;
  tabata?: Partial<TabataConfig>;
}

export interface ScheduledTraining {
  id: string;
  athleteId: string;
  athleteName: string;
  title: string;
  date: string;
  durationMinutes: number;
  avgHeartRateBpm: number;
  maxHeartRateBpm: number;
  trimpScore: number;
  type: string;
  status: string;
  blocks?: ScheduledTrainingBlock[];
}

export interface AIPlannedExercise {
  name: string;
  objective: string;
  instructions: string;
  intensityZone: string;
  coachingCues: string[];
  correctiveWorkIds: string[];
  timer?: Partial<TabataConfig>;
}

export interface AIPlannedBlock {
  name: string;
  instructions?: string;
  repetitions?: number;
  exercises: AIPlannedExercise[];
}

export interface AIPlannedSession {
  date: string;
  title: string;
  objective: string;
  type: string;
  durationMinutes: number;
  intensity: string;
  blocks?: AIPlannedBlock[];
  exercises?: AIPlannedExercise[];
  recoveryNotes: string[];
  optional: boolean;
}

export interface AIWeeklyPlan {
  schemaVersion: 1 | 2;
  weekStart: string;
  weekEnd: string;
  objective: string;
  periodizationPhase: string;
  athleteContext: {
    readinessScore?: number;
    injuryStatus?: string;
    competitionDate?: string;
    limitations: string[];
  };
  sessions: AIPlannedSession[];
  coachNotes: string[];
}

export interface AITrainingPlanRecord {
  id: string;
  athlete_id: string;
  status: "DRAFT" | "IN_REVIEW" | "APPROVED" | "PUBLISHED" | "ARCHIVED";
  objective: string;
  periodization_phase: string;
  week_start: string;
  plan: AIWeeklyPlan;
}

const timerFields: Array<[BasicTabataKey, string, number, number]> = [
  ["workSeconds", "Trabajo", 5, 300],
  ["rounds", "Vueltas", 1, 99],
  ["roundRestSeconds", "Descanso entre vueltas", 0, 300],
  ["exerciseRestSeconds", "Descanso entre ejercicios", 0, 300],
  ["preparationSeconds", "Preparación", 0, 60],
];

export function isCompleteTabataConfig(value?: Partial<TabataConfig>): value is TabataConfig {
  if (!value) return false;
  const standardFieldsValid = timerFields.every(([field, , minimum, maximum]) => {
    const fieldValue = value[field];
    return typeof fieldValue === "number" &&
      Number.isInteger(fieldValue) &&
      fieldValue >= minimum &&
      fieldValue <= maximum;
  });
  if (!standardFieldsValid) return false;
  if (value.blocks !== undefined) {
    if (
      typeof value.blocks !== "number" ||
      !Number.isInteger(value.blocks) ||
      value.blocks < 1 ||
      value.blocks > 50
    ) {
      return false;
    }
  }
  return value.advanced === undefined || validateAdvancedTabata(value.advanced) === null;
}

export function validatePlanForPublishing(plan: AIWeeklyPlan): string[] {
  const errors: string[] = [];
  if (plan.schemaVersion !== 2 || !Array.isArray(plan.sessions) || plan.sessions.length === 0) {
    return ["El plan no contiene sesiones con bloques Tabata."];
  }

  plan.sessions.forEach((session, sessionIndex) => {
    if (!Array.isArray(session.blocks) || session.blocks.length === 0) {
      errors.push(`Sesión ${sessionIndex + 1}: añade al menos un bloque.`);
      return;
    }

    session.blocks.forEach((block, blockIndex) => {
      const blockLabel = `Sesión ${sessionIndex + 1}, bloque ${blockIndex + 1}`;
      const repetitions = block.repetitions;
      if (typeof repetitions !== "number" || !Number.isInteger(repetitions) || repetitions < 1 || repetitions > 20) {
        errors.push(`${blockLabel}: las repeticiones deben estar entre 1 y 20.`);
      }
      if (typeof block.instructions !== "string" || block.instructions.trim().length < 40) {
        errors.push(`${blockLabel}: añade el desarrollo del bloque con instrucciones concretas.`);
      }
      if (!Array.isArray(block.exercises) || block.exercises.length === 0) {
        errors.push(`${blockLabel}: añade al menos un ejercicio.`);
        return;
      }

      block.exercises.forEach((exercise, exerciseIndex) => {
        const exerciseLabel = `${blockLabel}, ejercicio ${exerciseIndex + 1}`;
        if (!exercise.name.trim()) errors.push(`${exerciseLabel}: falta el nombre.`);
        if (!exercise.timer) {
          errors.push(`${exerciseLabel}: completa la configuración del Tabata.`);
          return;
        }
        if (!isCompleteTabataConfig(exercise.timer)) {
          errors.push(`${exerciseLabel}: configuración Tabata inválida${exercise.timer.advanced !== undefined ? ' (revisa también el modo avanzado)' : ''}.`);
        }
        for (const [field, label, minimum, maximum] of timerFields) {
          const value = exercise.timer[field];
          if (typeof value !== "number" || !Number.isInteger(value) || value < minimum || value > maximum) {
            errors.push(`${exerciseLabel}: ${label} debe estar entre ${minimum} y ${maximum}.`);
          }
        }
      });
    });
  });

  return errors;
}

export function totalTabataSeconds(config: {
  workSeconds: number;
  rounds: number;
  roundRestSeconds: number;
  exerciseRestSeconds: number;
  preparationSeconds: number;
  blocks?: number;
  advanced?: AdvancedTabataConfig;
}): { seconds: number; hasManualRest: boolean } {
  if (config.advanced) {
    const steps = buildAdvancedSteps(config.advanced);
    return {
      seconds: steps.reduce((sum, step) => sum + (step.manual ? 0 : step.seconds), 0),
      hasManualRest: steps.some((step) => step.manual),
    };
  }
  const blocks = Math.max(1, config.blocks ?? 1);
  const rounds = Math.max(1, config.rounds);
  const seconds =
    Math.max(0, config.preparationSeconds) +
    Math.max(0, config.workSeconds) * rounds * blocks +
    Math.max(0, config.roundRestSeconds) * Math.max(0, rounds - 1) * blocks +
    Math.max(0, config.exerciseRestSeconds) * Math.max(0, blocks - 1);
  return { seconds, hasManualRest: false };
}
