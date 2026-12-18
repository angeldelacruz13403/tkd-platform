import { Platform } from "react-native";

export type HealthMetrics = Partial<{
  restingHeartRate: number;
  avgHeartRate: number;
  minHeartRate: number;
  maxHeartRate: number;
  hrvRmssd: number;
  steps: number;
  distanceKm: number;
  activeCaloriesKcal: number;
  totalCaloriesKcal: number;
  exerciseMinutes: number;
  spo2Percent: number;
  respiratoryRate: number;
  bodyWeightKg: number;
  bodyFatPercent: number;
  vo2Max: number;
  bodyTemperatureC: number;
  hydrationLiters: number;
  sleepLightMinutes: number;
  sleepDeepMinutes: number;
  sleepRemMinutes: number;
  sleepAwakeMinutes: number;
}>;

export type HealthMetricKey = keyof HealthMetrics;

export const METRIC_LABELS: Record<HealthMetricKey, { label: string; unit: string }> = {
  restingHeartRate: { label: "FC en reposo", unit: "ppm" },
  avgHeartRate: { label: "FC media (hoy)", unit: "ppm" },
  minHeartRate: { label: "FC mínima (hoy)", unit: "ppm" },
  maxHeartRate: { label: "FC máxima (hoy)", unit: "ppm" },
  hrvRmssd: { label: "HRV (RMSSD)", unit: "ms" },
  steps: { label: "Pasos", unit: "" },
  distanceKm: { label: "Distancia", unit: "km" },
  activeCaloriesKcal: { label: "Calorías activas", unit: "kcal" },
  totalCaloriesKcal: { label: "Calorías totales", unit: "kcal" },
  exerciseMinutes: { label: "Ejercicio", unit: "min" },
  spo2Percent: { label: "Saturación de oxígeno", unit: "%" },
  respiratoryRate: { label: "Frecuencia respiratoria", unit: "rpm" },
  bodyWeightKg: { label: "Peso", unit: "kg" },
  bodyFatPercent: { label: "Grasa corporal", unit: "%" },
  vo2Max: { label: "VO2 máx", unit: "ml/kg/min" },
  bodyTemperatureC: { label: "Temperatura corporal", unit: "°C" },
  hydrationLiters: { label: "Hidratación", unit: "L" },
  sleepLightMinutes: { label: "Sueño ligero", unit: "min" },
  sleepDeepMinutes: { label: "Sueño profundo", unit: "min" },
  sleepRemMinutes: { label: "Sueño REM", unit: "min" },
  sleepAwakeMinutes: { label: "Despierto en la noche", unit: "min" },
};

export type ImportedSleep = {
  sleepHours: number;
  sleepQuality: number;
};

export type HealthImportData = {
  sleep: ImportedSleep | null;
  metrics: HealthMetrics;
  sources: string[];
  skipped: string[];
};

export type HealthImportResult =
  | { ok: true; data: HealthImportData }
  | {
      ok: false;
      reason: "UNSUPPORTED" | "UNAVAILABLE" | "UPDATE_REQUIRED" | "DENIED" | "NO_DATA" | "ERROR";
      message: string;
    };

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round = (value: number, decimals = 0) => {
  const factor = 10 ** decimals;
  return Math.round(value * factor) / factor;
};
const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

// Etapas que no cuentan como sueño: AWAKE (1) y OUT_OF_BED (3)
const STAGE = { AWAKE: 1, OUT_OF_BED: 3, LIGHT: 4, DEEP: 5, REM: 6 } as const;

const READ_TYPES = [
  "SleepSession",
  "HeartRate",
  "RestingHeartRate",
  "HeartRateVariabilityRmssd",
  "Steps",
  "Distance",
  "ActiveCaloriesBurned",
  "TotalCaloriesBurned",
  "ExerciseSession",
  "OxygenSaturation",
  "RespiratoryRate",
  "Weight",
  "BodyFat",
  "Vo2Max",
  "BodyTemperature",
  "Hydration",
] as const;

type HealthConnectModule = typeof import("react-native-health-connect");

function loadModule(): HealthConnectModule | null {
  if (Platform.OS !== "android") return null;
  try {
    return require("react-native-health-connect") as HealthConnectModule;
  } catch {
    return null;
  }
}

async function attempt<T>(skipped: string[], label: string, task: () => Promise<T | undefined>): Promise<T | undefined> {
  try {
    return await task();
  } catch {
    skipped.push(label);
    return undefined;
  }
}

/**
 * Importa de Health Connect todos los datos de salud disponibles: sueño de
 * anoche, FC en reposo, HRV, actividad del día, oxígeno, composición corporal...
 * Cada métrica se lee por separado: si falta un permiso o un dato, se omite.
 */
export async function importHealthData(options: { interactive?: boolean } = {}): Promise<HealthImportResult> {
  const interactive = options.interactive !== false;
  const hc = loadModule();
  if (!hc) {
    return { ok: false, reason: "UNSUPPORTED", message: "La importación de salud solo está disponible en Android." };
  }

  try {
    const status = await hc.getSdkStatus();
    if (status === hc.SdkAvailabilityStatus.SDK_UNAVAILABLE) {
      return { ok: false, reason: "UNAVAILABLE", message: "Este móvil no tiene Health Connect." };
    }
    if (status === hc.SdkAvailabilityStatus.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED) {
      return { ok: false, reason: "UPDATE_REQUIRED", message: "Actualiza Health Connect desde Google Play para continuar." };
    }
    if (!(await hc.initialize())) {
      return { ok: false, reason: "ERROR", message: "No se pudo iniciar Health Connect." };
    }

    // En segundo plano no se puede mostrar el diálogo: solo se usan los permisos ya concedidos
    const granted = interactive
      ? await hc.requestPermission(
          READ_TYPES.map((recordType) => ({ accessType: "read" as const, recordType })),
        )
      : await hc.getGrantedPermissions();
    const allowed = new Set(granted.map((permission) => permission.recordType as string));
    if (allowed.size === 0) {
      let settingsError = "";
      if (interactive) {
        try {
          await hc.openHealthConnectSettings();
        } catch (error) {
          settingsError = error instanceof Error ? error.message : String(error);
          console.warn("[Health Connect] No se pudieron abrir los ajustes:", settingsError);
        }
      }
      return {
        ok: false,
        reason: "DENIED",
        message: settingsError
          ? `Necesitas permitir el acceso a tus datos de salud en Health Connect. No se pudieron abrir los ajustes: ${settingsError}`
          : "Necesitas permitir el acceso a tus datos de salud en Health Connect.",
      };
    }

    const now = new Date();
    const startOfToday = new Date(now);
    startOfToday.setHours(0, 0, 0, 0);
    const sleepWindowStart = new Date(now);
    sleepWindowStart.setDate(sleepWindowStart.getDate() - 1);
    sleepWindowStart.setHours(18, 0, 0, 0);
    const recent = new Date(now.getTime() - 48 * 3_600_000);
    const month = new Date(now.getTime() - 30 * 24 * 3_600_000);

    const range = (from: Date) => ({
      operator: "between" as const,
      startTime: from.toISOString(),
      endTime: now.toISOString(),
    });

    const skipped: string[] = [];
    const sources = new Set<string>();
    const metrics: HealthMetrics = {};
    let sleep: ImportedSleep | null = null;

    const readList = async (type: (typeof READ_TYPES)[number], from: Date): Promise<any[]> => {
      if (!allowed.has(type)) return [];
      const response: any = await hc.readRecords(type as any, { timeRangeFilter: range(from) } as any);
      const records: any[] = Array.isArray(response) ? response : response?.records ?? [];
      records.forEach((record) => {
        if (record?.metadata?.dataOrigin) sources.add(record.metadata.dataOrigin);
      });
      return records;
    };
    const aggregate = async (type: (typeof READ_TYPES)[number], from: Date): Promise<any | undefined> => {
      if (!allowed.has(type)) return undefined;
      return hc.aggregateRecord({ recordType: type, timeRangeFilter: range(from) } as any);
    };
    const latest = (records: any[], pick: (record: any) => number | undefined): number | undefined => {
      const sorted = [...records].sort(
        (a, b) => new Date(b.time ?? b.endTime ?? 0).getTime() - new Date(a.time ?? a.endTime ?? 0).getTime(),
      );
      for (const record of sorted) {
        const value = pick(record);
        if (typeof value === "number" && Number.isFinite(value)) return value;
      }
      return undefined;
    };

    // Sueño de anoche
    await attempt(skipped, "sueño", async () => {
      const records = await readList("SleepSession", sleepWindowStart);
      if (records.length === 0) return undefined;
      let sleepMs = 0;
      let awakeMs = 0;
      const stageMs = { light: 0, deep: 0, rem: 0 };
      for (const record of records) {
        const start = new Date(record.startTime).getTime();
        const end = new Date(record.endTime).getTime();
        if (Array.isArray(record.stages) && record.stages.length > 0) {
          for (const stage of record.stages) {
            const duration = new Date(stage.endTime).getTime() - new Date(stage.startTime).getTime();
            if (duration <= 0) continue;
            if (stage.stage === STAGE.AWAKE || stage.stage === STAGE.OUT_OF_BED) awakeMs += duration;
            else {
              sleepMs += duration;
              if (stage.stage === STAGE.LIGHT) stageMs.light += duration;
              else if (stage.stage === STAGE.DEEP) stageMs.deep += duration;
              else if (stage.stage === STAGE.REM) stageMs.rem += duration;
            }
          }
        } else if (end > start) {
          sleepMs += end - start;
        }
      }
      if (sleepMs <= 0) return undefined;
      const hours = sleepMs / 3_600_000;
      const efficiency = sleepMs / (sleepMs + awakeMs);
      // Calidad estimada con duración (frente a 8 h) y eficiencia del sueño
      const quality = Math.round(clamp(10 * (0.6 * Math.min(hours / 8, 1) + 0.4 * efficiency), 1, 10));
      sleep = { sleepHours: clamp(round(hours * 2) / 2, 0, 14), sleepQuality: quality };
      if (stageMs.light > 0) metrics.sleepLightMinutes = round(stageMs.light / 60_000);
      if (stageMs.deep > 0) metrics.sleepDeepMinutes = round(stageMs.deep / 60_000);
      if (stageMs.rem > 0) metrics.sleepRemMinutes = round(stageMs.rem / 60_000);
      if (awakeMs > 0) metrics.sleepAwakeMinutes = round(awakeMs / 60_000);
      return true;
    });

    // Frecuencia cardíaca de hoy
    await attempt(skipped, "frecuencia cardíaca", async () => {
      const result = await aggregate("HeartRate", startOfToday);
      if (result && result.MEASUREMENTS_COUNT > 0) {
        metrics.avgHeartRate = round(result.BPM_AVG);
        metrics.minHeartRate = round(result.BPM_MIN);
        metrics.maxHeartRate = round(result.BPM_MAX);
      }
      return true;
    });

    await attempt(skipped, "FC en reposo", async () => {
      const value = latest(await readList("RestingHeartRate", recent), (record) => record.beatsPerMinute);
      if (value !== undefined) metrics.restingHeartRate = round(value);
      return true;
    });

    // HRV: media nocturna; si no hay, la última lectura reciente
    await attempt(skipped, "HRV", async () => {
      const records = await readList("HeartRateVariabilityRmssd", recent);
      const overnight = records
        .filter((record) => new Date(record.time).getTime() >= sleepWindowStart.getTime())
        .map((record) => record.heartRateVariabilityMillis)
        .filter((value) => typeof value === "number");
      const value = overnight.length ? average(overnight) : latest(records, (record) => record.heartRateVariabilityMillis);
      if (value !== undefined) metrics.hrvRmssd = round(value, 1);
      return true;
    });

    // Actividad del día
    await attempt(skipped, "pasos", async () => {
      const result = await aggregate("Steps", startOfToday);
      if (result && result.COUNT_TOTAL > 0) {
        metrics.steps = Math.round(result.COUNT_TOTAL);
        return true;
      }
      // Si no hay agregado, usar el origen con más pasos para evitar duplicar fuentes.
      const records = await readList("Steps", startOfToday);
      const byOrigin = new Map<string, number>();
      for (const record of records) {
        const count = Number(record.count);
        if (!Number.isFinite(count)) continue;
        const origin = record?.metadata?.dataOrigin ?? "";
        byOrigin.set(origin, (byOrigin.get(origin) ?? 0) + count);
      }
      const best = Math.max(0, ...byOrigin.values());
      if (best > 0) metrics.steps = Math.round(best);
      return true;
    });
    await attempt(skipped, "distancia", async () => {
      const result = await aggregate("Distance", startOfToday);
      if (result?.DISTANCE?.inKilometers > 0) metrics.distanceKm = round(result.DISTANCE.inKilometers, 2);
      return true;
    });
    await attempt(skipped, "calorías activas", async () => {
      const result = await aggregate("ActiveCaloriesBurned", startOfToday);
      if (result?.ACTIVE_CALORIES_TOTAL?.inKilocalories > 0) {
        metrics.activeCaloriesKcal = Math.round(result.ACTIVE_CALORIES_TOTAL.inKilocalories);
      }
      return true;
    });
    await attempt(skipped, "calorías totales", async () => {
      const result = await aggregate("TotalCaloriesBurned", startOfToday);
      if (result?.ENERGY_TOTAL?.inKilocalories > 0) metrics.totalCaloriesKcal = Math.round(result.ENERGY_TOTAL.inKilocalories);
      return true;
    });
    await attempt(skipped, "ejercicio", async () => {
      const result = await aggregate("ExerciseSession", startOfToday);
      const seconds = result?.EXERCISE_DURATION_TOTAL?.inSeconds;
      if (typeof seconds === "number" && seconds > 0) metrics.exerciseMinutes = Math.round(seconds / 60);
      return true;
    });
    await attempt(skipped, "hidratación", async () => {
      const result = await aggregate("Hydration", startOfToday);
      if (result?.VOLUME_TOTAL?.inLiters > 0) metrics.hydrationLiters = round(result.VOLUME_TOTAL.inLiters, 2);
      return true;
    });

    // Constantes vitales recientes
    await attempt(skipped, "oxígeno", async () => {
      const value = latest(await readList("OxygenSaturation", recent), (record) => record.percentage);
      if (value !== undefined) metrics.spo2Percent = round(value, 1);
      return true;
    });
    await attempt(skipped, "respiración", async () => {
      const value = latest(await readList("RespiratoryRate", recent), (record) => record.rate);
      if (value !== undefined) metrics.respiratoryRate = round(value, 1);
      return true;
    });
    await attempt(skipped, "temperatura", async () => {
      const value = latest(await readList("BodyTemperature", recent), (record) => record.temperature?.inCelsius);
      if (value !== undefined) metrics.bodyTemperatureC = round(value, 1);
      return true;
    });

    // Composición corporal y forma física (último dato del último mes)
    await attempt(skipped, "peso", async () => {
      const value = latest(await readList("Weight", month), (record) => record.weight?.inKilograms);
      if (value !== undefined) metrics.bodyWeightKg = round(value, 1);
      return true;
    });
    await attempt(skipped, "grasa corporal", async () => {
      const value = latest(await readList("BodyFat", month), (record) => record.percentage);
      if (value !== undefined) metrics.bodyFatPercent = round(value, 1);
      return true;
    });
    await attempt(skipped, "VO2 máx", async () => {
      const value = latest(await readList("Vo2Max", month), (record) => record.vo2MillilitersPerMinuteKilogram);
      if (value !== undefined) metrics.vo2Max = round(value, 1);
      return true;
    });

    if (!sleep && Object.keys(metrics).length === 0) {
      return {
        ok: false,
        reason: "NO_DATA",
        message: "No hay datos en Health Connect. Abre Honor Salud para sincronizar el reloj y vuelve a intentarlo.",
      };
    }

    return { ok: true, data: { sleep, metrics, sources: [...sources], skipped } };
  } catch (error) {
    return {
      ok: false,
      reason: "ERROR",
      message: error instanceof Error ? error.message : "No se pudo leer Health Connect.",
    };
  }
}

export function formatMetric(key: HealthMetricKey, value: number): string {
  const { unit } = METRIC_LABELS[key];
  const text = key === "steps" ? value.toLocaleString("es-ES") : String(value);
  return unit ? `${text} ${unit}` : text;
}
