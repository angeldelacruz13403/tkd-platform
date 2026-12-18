export type RestMode = 'countdown' | 'stopwatch';
export type AdvancedRound = { name: string; workSeconds: number; restSeconds: number; enabled: boolean };
export type AdvancedBlock = { name: string; preparationSeconds: number; rounds: AdvancedRound[] };
export type AdvancedTabataConfig = {
  blocks: AdvancedBlock[];
  blockRestSeconds: number;
  blockRestMode: RestMode;
  cooldownSeconds: number;
  cooldownMode: RestMode;
  finalRoundRest: boolean;
  sound: boolean;
};
export type AdvancedStep = {
  phase: 'preparation' | 'work' | 'rest' | 'block-rest' | 'cooldown';
  label: string;
  seconds: number;
  manual: boolean;
  block: number;
  round: number;
};

export function defaultAdvancedTabata(workSeconds = 20, restSeconds = 10, rounds = 8, blocks = 1, preparationSeconds = 15, blockRestSeconds = 30): AdvancedTabataConfig {
  return {
    blocks: Array.from({ length: Math.min(20, blocks) }, (_, block) => ({
      name: `Tabata ${block + 1}`,
      preparationSeconds,
      rounds: Array.from({ length: Math.min(50, rounds) }, (_, round) => ({ name: `Ejercicio ${round + 1}`, workSeconds, restSeconds, enabled: true })),
    })),
    blockRestSeconds,
    blockRestMode: 'countdown',
    cooldownSeconds: 0,
    cooldownMode: 'countdown',
    finalRoundRest: false,
    sound: true,
  };
}

const integerIn = (value: number, min: number, max: number) => Number.isInteger(value) && value >= min && value <= max;

export function validateAdvancedTabata(value: unknown): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return 'La configuración avanzada no es válida.';
  const config = value as AdvancedTabataConfig;
  if (!Array.isArray(config.blocks) || !integerIn(config.blocks.length, 1, 20)) return 'Configura entre 1 y 20 Tabatas.';
  if (typeof config.finalRoundRest !== 'boolean' || typeof config.sound !== 'boolean') return 'Indica las opciones de descanso final y sonido.';
  if (![config.blockRestMode, config.cooldownMode].every((mode) => mode === 'countdown' || mode === 'stopwatch')) return 'Selecciona un modo de descanso válido.';
  if (!integerIn(config.blockRestSeconds, 0, 3600) || !integerIn(config.cooldownSeconds, 0, 3600)) return 'Los descansos y la vuelta a la calma deben estar entre 0 y 3600 segundos.';
  for (const [index, block] of config.blocks.entries()) {
    if (!block || typeof block.name !== 'string' || !block.name.trim() || block.name.length > 100) return `Indica un nombre de hasta 100 caracteres para la Tabata ${index + 1}.`;
    if (!integerIn(block.preparationSeconds, 0, 300)) return `Preparación de Tabata ${index + 1}: entre 0 y 300 segundos.`;
    if (!Array.isArray(block.rounds) || !integerIn(block.rounds.length, 1, 50) || !block.rounds.some((round) => round?.enabled === true)) return `La Tabata ${index + 1} necesita entre 1 y 50 series y al menos una activa.`;
    for (const round of block.rounds) {
      if (!round || typeof round.enabled !== 'boolean' || typeof round.name !== 'string' || !round.name.trim() || round.name.length > 100 || !integerIn(round.workSeconds, 1, 3600) || !integerIn(round.restSeconds, 0, 3600)) return 'Cada serie necesita un nombre, trabajo de 1 a 3600 segundos y descanso de 0 a 3600 segundos.';
    }
  }
  return null;
}

export function buildAdvancedSteps(config: AdvancedTabataConfig): AdvancedStep[] {
  const error = validateAdvancedTabata(config);
  if (error) throw new Error(error);
  const steps: AdvancedStep[] = [];
  const add = (phase: AdvancedStep['phase'], label: string, seconds: number, manual: boolean, block: number, round = 0) => {
    if (seconds > 0 || manual) steps.push({ phase, label, seconds, manual, block, round });
  };
  config.blocks.forEach((block, blockIndex) => {
    add('preparation', `Preparación · ${block.name}`, block.preparationSeconds, false, blockIndex);
    const active = block.rounds.map((round, index) => ({ ...round, index })).filter((round) => round.enabled);
    active.forEach((round, index) => {
      add('work', round.name, round.workSeconds, false, blockIndex, round.index);
      if (index < active.length - 1 || config.finalRoundRest) add('rest', `Descanso · ${round.name}`, round.restSeconds, false, blockIndex, round.index);
    });
    if (blockIndex < config.blocks.length - 1) add('block-rest', 'Descanso entre Tabatas', config.blockRestSeconds, config.blockRestMode === 'stopwatch', blockIndex);
  });
  add('cooldown', 'Vuelta a la calma', config.cooldownSeconds, config.cooldownMode === 'stopwatch', config.blocks.length - 1);
  return steps;
}

export type AdvancedClock = { index: number; phaseElapsedMs: number; elapsedMs: number; running: boolean };
export const readyAdvancedClock = (): AdvancedClock => ({ index: 0, phaseElapsedMs: 0, elapsedMs: 0, running: false });

export function advanceAdvancedClock(steps: AdvancedStep[], clock: AdvancedClock, milliseconds: number): AdvancedClock {
  if (!clock.running || clock.index >= steps.length || milliseconds <= 0) return clock;
  let { index, phaseElapsedMs, elapsedMs } = clock;
  let pending = milliseconds;
  while (index < steps.length && pending > 0) {
    const step = steps[index];
    if (step.manual) {
      phaseElapsedMs += pending;
      elapsedMs += pending;
      pending = 0;
    } else {
      const consumed = Math.min(pending, Math.max(0, step.seconds * 1000 - phaseElapsedMs));
      pending -= consumed;
      elapsedMs += consumed;
      phaseElapsedMs += consumed;
      if (phaseElapsedMs >= step.seconds * 1000) {
        index += 1;
        phaseElapsedMs = 0;
      }
    }
  }
  return { index, phaseElapsedMs, elapsedMs, running: index < steps.length };
}

export function skipAdvancedStep(steps: AdvancedStep[], clock: AdvancedClock): AdvancedClock {
  if (clock.index >= steps.length) return clock;
  const index = clock.index + 1;
  return { ...clock, index, phaseElapsedMs: 0, running: clock.running && index < steps.length };
}
