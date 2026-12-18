import { attemptLabel, type TrainingBlockMetric } from './training-execution';
import type { TabataConfig } from './ai-workout';
import { buildAdvancedSteps } from './advanced-tabata';
import { readSavedAdvanced } from './saved-tabata';

export type TrainingDocument = {
  title?: string;
  athleteName?: string;
  date?: string;
  durationMinutes?: number;
  type?: string;
  aiFeedback?: string;
  blockMetrics?: TrainingBlockMetric[];
  blocks?: Array<{ title: string; durationMinutes: number; instructions?: string; tabata?: Partial<TabataConfig> }>;
};

const escapeHtml = (value: string | number) => String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));

export function tabataDocumentLines(timer?: Partial<TabataConfig>): string[] {
  if (!timer) return [];
  const advanced = readSavedAdvanced(timer);
  if (advanced) {
    const mode = (value: 'countdown' | 'stopwatch', seconds: number) => value === 'stopwatch' ? 'Cronómetro manual hasta pulsar Siguiente' : `Cuenta atrás: ${seconds} s`;
    const steps = buildAdvancedSteps(advanced);
    return [
      'Tabata avanzado (configuración autoritativa)',
      ...advanced.blocks.flatMap((block, index) => [
        `Tabata ${index + 1}: ${block.name} · Preparación: ${block.preparationSeconds} s`,
        ...block.rounds.map((round, i) => `Serie ${i + 1}: ${round.name} · ${round.enabled ? 'Activa' : 'Desactivada (no se ejecuta)'} · Trabajo: ${round.workSeconds} s · Descanso: ${round.restSeconds} s`),
      ]),
      `Descanso entre Tabatas: ${mode(advanced.blockRestMode, advanced.blockRestSeconds)}`,
      `Vuelta a la calma: ${mode(advanced.cooldownMode, advanced.cooldownSeconds)}`,
      `Descanso tras la última serie: ${advanced.finalRoundRest ? 'Sí' : 'No'}`,
      `Avisos sonoros: ${advanced.sound ? 'Sí' : 'No'}`,
      `Duración automática: ${steps.reduce((sum, step) => sum + (step.manual ? 0 : step.seconds), 0)} s${steps.some((step) => step.manual) ? ' + descansos manuales de duración variable' : ''}`,
    ];
  }
  return [
    timer.workSeconds != null ? `Trabajo: ${timer.workSeconds} s` : '',
    timer.rounds != null ? `Rondas: ${timer.rounds}` : '',
    timer.roundRestSeconds != null ? `Descanso entre rondas: ${timer.roundRestSeconds} s` : '',
    timer.exerciseRestSeconds != null ? `Descanso entre ejercicios: ${timer.exerciseRestSeconds} s` : '',
    timer.preparationSeconds != null ? `Preparación: ${timer.preparationSeconds} s` : '',
    timer.blocks != null ? `Bloques: ${timer.blocks}` : '',
  ].filter(Boolean);
}

export function classTrainingReadOnlyText(training: Pick<TrainingDocument, 'blocks'>): string {
  return [
    'Sesión compartida de clase · Solo lectura. Sus ajustes no se guardan en entrenamientos individuales.',
    ...(training.blocks || []).map((block, index) => {
      let lines: string[];
      try { lines = tabataDocumentLines(block.tabata); }
      catch (error) { lines = [error instanceof Error ? error.message : 'Configuración avanzada inválida.']; }
      return [`${index + 1}. ${block.title} · ${block.durationMinutes} min`, block.instructions || '', ...lines].filter(Boolean).join('\n');
    }),
  ].join('\n');
}

export function trainingDocumentHtml(training: TrainingDocument): string {
  const blocks = (training.blocks || []).map((block, index) => {
    const lines = tabataDocumentLines(block.tabata);
    return `<section><h2>${index + 1}. ${escapeHtml(block.title)} · ${escapeHtml(block.durationMinutes)} min</h2><p>${escapeHtml(block.instructions || 'Sin instrucciones adicionales.')}</p>${lines.length ? `<p>${lines.map(escapeHtml).join('<br>')}</p>` : ''}</section>`;
  }).join('');
  const attempts = (training.blockMetrics || []).map((metric) => `<section><h2>${escapeHtml(attemptLabel(metric))}</h2><p>ID de ejecución: ${escapeHtml(metric.id)}${metric.sourceBlockId ? `<br>Bloque del plan: ${escapeHtml(metric.sourceBlockId)}` : ''}<br>Tiempo real: ${escapeHtml(metric.elapsedSeconds)} s · ${metric.completed ? 'Cerrado' : 'En curso'}${metric.startedAt ? `<br>Inicio: ${escapeHtml(metric.startedAt)}` : ''}${metric.endedAt ? `<br>Fin: ${escapeHtml(metric.endedAt)}` : ''}<br>${metric.sampleCount ? `PPM media: ${Math.round(metric.avgBpm)} · Máxima: ${metric.maxBpm} · Muestras: ${metric.sampleCount}` : 'Sin muestras reales de PPM'}</p></section>`).join('');
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><style>body{font-family:Arial,sans-serif;color:#142033;margin:32px} h1{font-size:22px} h2{font-size:15px} section{border-top:1px solid #ddd} h2{break-after:avoid} p{white-space:pre-wrap;line-height:1.5} small{color:#475569}</style></head><body><small>TKDCORE · ENTRENAMIENTO PROGRAMADO</small><h1>${escapeHtml(training.title || 'Entrenamiento')}</h1><p>Atleta: ${escapeHtml(training.athleteName || 'No indicado')}<br>Fecha: ${escapeHtml((training.date || 'Sin fecha').slice(0, 10))}<br>Duración: ${escapeHtml(training.durationMinutes ?? 0)} min<br>Tipo: ${escapeHtml(training.type || 'No indicado')}</p>${training.aiFeedback ? `<h2>Observaciones</h2><p>${escapeHtml(training.aiFeedback)}</p>` : ''}${blocks || '<p>No hay bloques detallados.</p>'}${attempts ? `<h2>Resumen de ejecuciones y repeticiones</h2>${attempts}` : ''}</body></html>`;
}
