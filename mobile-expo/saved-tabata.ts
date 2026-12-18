import { validateAdvancedTabata } from './advanced-tabata';
import type { AdvancedTabataConfig } from './advanced-tabata';
import type { TabataConfig, ScheduledTrainingBlock } from './ai-workout';
import { isCompleteTabataConfig } from './ai-workout';

/** Never downgrade an explicitly supplied advanced payload to the basic timer. */
export function readSavedAdvanced(timer?: Partial<TabataConfig>): AdvancedTabataConfig | null {
  if (!timer || timer.advanced === undefined) return null;
  const error = validateAdvancedTabata(timer.advanced);
  if (error) throw new Error(`Tabata avanzado inválido: ${error}`);
  return JSON.parse(JSON.stringify(timer.advanced)) as AdvancedTabataConfig;
}

export function saveAdvancedBlock(blocks: ScheduledTrainingBlock[], blockId: string, advanced: AdvancedTabataConfig): ScheduledTrainingBlock[] {
  const validated = readSavedAdvanced({ advanced })!;
  if (!blocks.some((block) => block.id === blockId)) throw new Error('El bloque programado ya no existe. Actualiza la lista.');
  return blocks.map((block) => {
    if (block.id !== blockId) return block;
    const tabata = { ...block.tabata, advanced: validated };
    if (!isCompleteTabataConfig(tabata)) throw new Error('Completa los cinco parámetros básicos obligatorios y los bloques (1–50).');
    return { ...block, tabata };
  });
}

const canonical = (value: unknown): string => JSON.stringify(value, (_key, item) =>
  item && typeof item === 'object' && !Array.isArray(item)
    ? Object.fromEntries(Object.keys(item).sort().map((key) => [key, item[key]]))
    : item);

export function assertAdvancedBlocksSaved(requested: ScheduledTrainingBlock[], returned?: ScheduledTrainingBlock[]): void {
  for (const block of requested) {
    if (block.tabata?.advanced === undefined) continue;
    const saved = returned?.find((item) => item.id === block.id);
    if (!saved || canonical(readSavedAdvanced(saved.tabata)) !== canonical(readSavedAdvanced(block.tabata))) {
      throw new Error('El servidor no ha conservado la configuración avanzada. Actualiza la API antes de guardar.');
    }
  }
}
