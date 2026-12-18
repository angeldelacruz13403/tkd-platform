import CloseButton from './CloseButton';
import React, { useCallback, useEffect, useState } from "react";
import {
  ActivityIndicator,
  Modal,
  Platform,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { fetchApi } from "./api";
import {
  formatMetric,
  importHealthData,
  METRIC_LABELS,
  type HealthMetricKey,
  type HealthMetrics,
} from "./healthImport";

type TrafficLight = "GREEN" | "YELLOW" | "RED" | "NO_DATA";

type Scores = {
  readinessScore: number;
  recoveryScore: number;
  fatigueScore: number;
  cardioLoadScore: number;
  stressScore: number;
  energyBank: number;
  inputsEstimated?: boolean;
};

const MANUAL_FIELDS = ["sleepHours", "sleepQuality", "rpeDay", "stressLevel"] as const;
type ManualField = typeof MANUAL_FIELDS[number];
const FIELD_LABELS: Record<ManualField, string> = {
  sleepHours: "Horas de sueño", sleepQuality: "Calidad del sueño", rpeDay: "Esfuerzo del día (RPE)", stressLevel: "Estrés percibido",
};
const missingFields = (status: DailyStatus | null): ManualField[] =>
  (["sleepHours", "sleepQuality", "stressLevel"] as const).filter((key) => status?.[key] == null);
const estimatedMessage = (fields?: ManualField[]) => fields?.length
  ? `Valores estimados. Falta registrar: ${fields.map((key) => FIELD_LABELS[key].toLowerCase()).join(", ")}.`
  : "Valores estimados: revisa los datos de salud registrados.";

type DailyStatus = {
  inputSources?: Partial<Record<ManualField, "MANUAL" | "HEALTH_CONNECT">>;
  dataRecorded?: boolean;
  sleepHours: number | null;
  sleepQuality: number | null;
  rpeDay: number | null;
  stressLevel: number | null;
  trimpDay: number | null;
  acwr: number | null;
  hrr1Min: number | null;
  healthMetrics?: HealthMetrics;
};

type SquadAthlete = {
  athleteId: string;
  name: string;
  wtCategory?: string;
  injuryStatus?: string;
  readinessScore: number | null;
  trafficLight: TrafficLight;
  scores: Scores | null;
  dataRecorded?: boolean;
  missingInputs?: ManualField[];
  recommendation?: { intensity?: string; text?: string } | null;
};

type SquadData = {
  date: string;
  totalAthletes: number;
  averageReadiness: number | null;
  summary: Record<TrafficLight, number>;
  squadRecommendation: string;
  athletes: SquadAthlete[];
};

type Props = {
  role?: string;
  athleteId?: string;
  clubId?: string;
  hasOwnAthlete?: boolean;
};

const LIGHT_COLORS: Record<TrafficLight, string> = {
  GREEN: "#22c55e",
  YELLOW: "#facc15",
  RED: "#ef4444",
  NO_DATA: "#475569",
};

const LIGHT_LABELS: Record<TrafficLight, string> = {
  GREEN: "Listo para entrenar",
  YELLOW: "Carga moderada",
  RED: "Recuperación",
  NO_DATA: "Aún no importado",
};

const lightFor = (score: number | null | undefined): TrafficLight => {
  if (score === null || score === undefined) return "NO_DATA";
  if (score >= 65) return "GREEN";
  if (score >= 45) return "YELLOW";
  return "RED";
};

const SCORE_ROWS: Array<{ key: keyof Scores; label: string; color: string }> = [
  { key: "recoveryScore", label: "Recuperación", color: "#38bdf8" },
  { key: "energyBank", label: "Banco de energía", color: "#a3e635" },
  { key: "cardioLoadScore", label: "Carga cardio", color: "#0ea5e9" },
  { key: "fatigueScore", label: "Fatiga", color: "#f87171" },
  { key: "stressScore", label: "Estrés", color: "#fb923c" },
];

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));
const round1 = (value: number) => Math.round(value * 10) / 10;

function ScoreBars({ scores }: { scores: Scores }) {
  return (
    <View style={styles.bars}>
      {SCORE_ROWS.map(({ key, label, color }) => {
        const value = clamp(Number(scores[key]) || 0, 0, 100);
        return (
          <View key={key} style={styles.barRow}>
            <View style={styles.barHeader}>
              <Text style={styles.barLabel}>{label}</Text>
              <Text style={styles.barValue}>{Math.round(value)}</Text>
            </View>
            <View style={styles.barTrack}>
              <View style={[styles.barFill, { width: `${value}%`, backgroundColor: color }]} />
            </View>
          </View>
        );
      })}
    </View>
  );
}

function Stepper({
  label,
  hint,
  value,
  min,
  max,
  step,
  unit,
  onChange,
}: {
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  onChange: (next: number) => void;
}) {
  const update = (delta: number) => onChange(clamp(round1(value + delta), min, max));
  return (
    <View style={styles.stepper}>
      <View style={{ flex: 1 }}>
        <Text style={styles.stepperLabel}>{label}</Text>
        <Text style={styles.stepperHint}>{hint}</Text>
      </View>
      <TouchableOpacity
        style={styles.stepperButton}
        onPress={() => update(-step)}
        accessibilityLabel={`Reducir ${label}`}
      >
        <Ionicons name="remove" size={20} color="#38bdf8" />
      </TouchableOpacity>
      <Text style={styles.stepperValue}>
        {value}
        {unit ?? ""}
      </Text>
      <TouchableOpacity
        style={styles.stepperButton}
        onPress={() => update(step)}
        accessibilityLabel={`Aumentar ${label}`}
      >
        <Ionicons name="add" size={20} color="#38bdf8" />
      </TouchableOpacity>
    </View>
  );
}

export function AthleteReadiness({ athleteId }: { athleteId?: string }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [scores, setScores] = useState<Scores | null>(null);
  const [status, setStatus] = useState<DailyStatus | null>(null);
  const [sleepHours, setSleepHours] = useState(7.5);
  const [sleepQuality, setSleepQuality] = useState(7);
  const [rpeDay, setRpeDay] = useState(5);
  const [stressLevel, setStressLevel] = useState(4);
  const [importing, setImporting] = useState(false);
  const [importNote, setImportNote] = useState("");
  const [importedMetrics, setImportedMetrics] = useState<HealthMetrics | null>(null);
  const [formVisible, setFormVisible] = useState(false);
  const [formError, setFormError] = useState("");
  const [formMode, setFormMode] = useState<"manual" | "import">("manual");
  const [importedSleepHours, setImportedSleepHours] = useState<number | null>(null);
  const [selectedFields, setSelectedFields] = useState<Partial<Record<ManualField, boolean>>>({});
  const [mealType, setMealType] = useState<"DESAYUNO" | "COMIDA" | "MERIENDA" | "CENA" | "SNACK">("COMIDA");
  const [foodsText, setFoodsText] = useState("");
  const [analyzingFood, setAnalyzingFood] = useState(false);
  const [foodError, setFoodError] = useState("");
  const [foodSummary, setFoodSummary] = useState("");

  const query = athleteId ? `?athleteId=${encodeURIComponent(athleteId)}` : "";

  const load = useCallback(async () => {
    setError("");
    try {
      const result = await fetchApi(`athlete/daily-status${query}`);
      const day = result.data || {};
      setScores(day.status?.dataRecorded === false ? null : day.scores || null);
      setStatus(day.status || null);
    } catch (value) {
      setError(value instanceof Error ? value.message : "No se pudo cargar tu readiness.");
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  const openForm = () => {
    setFormMode("manual");
    setSelectedFields({});
    setImportedSleepHours(null);
    setSleepHours(status?.sleepHours ?? 7.5);
    setSleepQuality(status?.sleepQuality ?? 7);
    setRpeDay(status?.rpeDay ?? 5);
    setStressLevel(status?.stressLevel ?? 4);
    setImportedMetrics(null);
    setImportNote("");
    setFormError("");
    setSaved(false);
    setFormVisible(true);
  };

  const closeForm = () => {
    if (importing || saving) return;
    setFormVisible(false);
    setImportedSleepHours(null);
    setImportedMetrics(null);
    setImportNote("");
    setFormError("");
  };

  const importSleep = async () => {
    if (importing || saving) return;
    setFormMode("import");
    setImportedSleepHours(null);
    setImportedMetrics(null);
    setImportNote("");
    setFormError("");
    setSaved(false);
    setFormVisible(true);
    setImporting(true);
    try {
      const result = await importHealthData();
      if (result.ok) {
        const { sleep, metrics, skipped } = result.data;
        setImportedSleepHours(sleep?.sleepHours ?? null);
        setImportedMetrics(metrics);
        setImportNote(
          `${Object.keys(metrics).length} métricas leídas de Health Connect${sleep ? ` y ${sleep.sleepHours} h de sueño` : ""}. Solo se importarán los datos mostrados al confirmar.${skipped.length ? ` No se pudieron leer: ${skipped.join(", ")}.` : ""}`,
        );
      } else {
        setFormError(result.message);
      }
    } catch (value) {
      setFormError(value instanceof Error ? value.message : "No se pudieron leer los datos de Health Connect.");
    } finally {
      setImporting(false);
    }
  };

  const hasImportedData = importedSleepHours !== null || !!(importedMetrics && Object.keys(importedMetrics).length);
  const hasManualSelection = MANUAL_FIELDS.some((key) => selectedFields[key]);
  const save = async () => {
    if (saving || importing) return;
    if (formMode === "manual" && !hasManualSelection) {
      setFormError("Selecciona los campos que quieres registrar manualmente.");
      return;
    }
    if (formMode === "import" && !hasImportedData) {
      setFormError("No hay datos de Health Connect para importar.");
      return;
    }
    setSaving(true);
    setFormError("");
    setSaved(false);
    try {
      const result = await fetchApi("athlete/daily-status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(athleteId ? { athleteId } : {}),
          ...(formMode === "manual" ? {
            ...Object.fromEntries(MANUAL_FIELDS.filter((key) => selectedFields[key]).map((key) => [key, { sleepHours, sleepQuality, rpeDay, stressLevel }[key]])),
            inputSources: Object.fromEntries(MANUAL_FIELDS.filter((key) => selectedFields[key]).map((key) => [key, "MANUAL"])),
          } : {
            ...(importedSleepHours !== null ? { sleepHours: importedSleepHours, inputSources: { sleepHours: "HEALTH_CONNECT" } } : {}),
            ...(importedMetrics && Object.keys(importedMetrics).length ? { healthMetrics: importedMetrics } : {}),
          }),
          calculateScores: true,
        }),
      });
      setScores(result.data?.scores || null);
      setStatus(result.data?.status || null);
      setImportedMetrics(null);
      setFormVisible(false);
      setSaved(true);
    } catch (value) {
      setFormError(value instanceof Error ? value.message : "No se pudo guardar tu registro.");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return <ActivityIndicator color="#38bdf8" style={{ marginTop: 40 }} />;
  }

  const light = lightFor(scores?.readinessScore);
  const color = LIGHT_COLORS[light];

  return (
    <View style={styles.content}>
      <View style={styles.titleRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Readiness</Text>
          <Text style={styles.subtitle}>Tu estado físico de hoy</Text>
        </View>
        <TouchableOpacity
          style={styles.refreshButton}
          onPress={() => { setLoading(true); void load(); }}
          accessibilityLabel="Actualizar"
        >
          <Ionicons name="refresh" size={20} color="#38bdf8" />
        </TouchableOpacity>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={[styles.hero, { borderColor: color }]}>
        <Text style={[styles.heroScore, { color }]}>
          {scores ? Math.round(scores.readinessScore) : "--"}
        </Text>
        <Text style={styles.heroLabel}>{light === "NO_DATA" && status?.dataRecorded ? "Datos registrados; cálculo pendiente" : LIGHT_LABELS[light]}</Text>
        {scores?.inputsEstimated ? (
          <Text style={styles.estimated}>
            {estimatedMessage(missingFields(status))}
          </Text>
        ) : null}
      </View>

      {scores ? <ScoreBars scores={scores} /> : (
        <Text style={styles.empty}>Todavía no hay cálculo para hoy. Registra tu día abajo.</Text>
      )}

      {status && (status.trimpDay !== null || status.acwr !== null) ? (
        <View style={styles.metricsRow}>
          <View style={styles.metric}>
            <Text style={styles.metricValue}>{Math.round(status.trimpDay ?? 0)}</Text>
            <Text style={styles.metricLabel}>TRIMP hoy</Text>
          </View>
          <View style={styles.metric}>
            <Text style={styles.metricValue}>{status.acwr !== null ? status.acwr.toFixed(2) : "--"}</Text>
            <Text style={styles.metricLabel}>ACWR</Text>
          </View>
          <View style={styles.metric}>
            <Text style={styles.metricValue}>{status.hrr1Min !== null ? Math.round(status.hrr1Min) : "--"}</Text>
            <Text style={styles.metricLabel}>HRR 1 min</Text>
          </View>
        </View>
      ) : null}

      {(() => {
        const shown = status?.healthMetrics ?? {};
        const keys = (Object.keys(shown) as HealthMetricKey[]).filter((key) => METRIC_LABELS[key] && typeof shown[key] === "number");
        if (keys.length === 0) return null;
        return (
          <>
            <Text style={styles.section}>Datos de salud importados</Text>
            <View style={[styles.metricsRow, { flexWrap: "wrap" }]}>
              {keys.map((key) => (
                <View key={key} style={[styles.metric, { minWidth: "30%", marginBottom: 8 }]}>
                  <Text style={styles.metricValue}>{formatMetric(key, shown[key] as number)}</Text>
                  <Text style={styles.metricLabel}>{METRIC_LABELS[key].label}</Text>
                </View>
              ))}
            </View>
          </>
        );
      })()}

      <Text style={styles.section}>Registro de hoy</Text>
      {Platform.OS === "android" ? (
        <TouchableOpacity style={styles.importButton} onPress={importSleep} disabled={importing}>
          {importing ? (
            <ActivityIndicator color="#38bdf8" />
          ) : (
            <>
              <Ionicons name="watch-outline" size={18} color="#38bdf8" />
              <Text style={styles.importText}>Importar datos de salud (Health Connect)</Text>
            </>
          )}
        </TouchableOpacity>
      ) : null}
      <TouchableOpacity style={styles.importButton} onPress={openForm} disabled={importing || saving}>
        <Text style={styles.importText}>Registrar datos manualmente</Text>
      </TouchableOpacity>
      {saved ? <Text style={styles.savedText}>Registro guardado y readiness recalculado.</Text> : null}

      <Text style={styles.section}>Nutrición y Calorías (IA → Readiness)</Text>
      <View style={{ backgroundColor: "#0f172a", borderRadius: 12, padding: 12, borderWidth: 1, borderColor: "#1e293b", marginBottom: 12 }}>
        {(status?.healthMetrics as Record<string, number> | undefined)?.intakeCaloriesKcal != null ? (
          <Text style={{ color: "#fbbf24", fontWeight: "700", fontSize: 13, marginBottom: 8 }}>
            Ingesta hoy: {(status?.healthMetrics as Record<string, number>).intakeCaloriesKcal} kcal · Nutri {(status?.healthMetrics as Record<string, number>).nutritionScore ?? "--"}/100
          </Text>
        ) : null}
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginBottom: 8 }}>
          {(["DESAYUNO", "COMIDA", "MERIENDA", "CENA", "SNACK"] as const).map((m) => (
            <TouchableOpacity
              key={m}
              onPress={() => setMealType(m)}
              style={{
                paddingHorizontal: 10,
                paddingVertical: 5,
                borderRadius: 8,
                borderWidth: 1,
                borderColor: mealType === m ? "#38bdf8" : "#334155",
                backgroundColor: mealType === m ? "rgba(56,189,248,0.18)" : "#020617",
              }}
            >
              <Text style={{ color: mealType === m ? "#38bdf8" : "#94a3b8", fontSize: 11, fontWeight: "600" }}>{m}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <TextInput
          value={foodsText}
          onChangeText={setFoodsText}
          placeholder="Ej: 200g pollo, 150g arroz, 1 plátano..."
          placeholderTextColor="#64748b"
          multiline
          style={{
            backgroundColor: "#020617",
            color: "#f8fafc",
            borderRadius: 10,
            borderWidth: 1,
            borderColor: "#334155",
            padding: 10,
            fontSize: 13,
            minHeight: 60,
            marginBottom: 8,
          }}
        />
        {foodError ? <Text style={styles.error}>{foodError}</Text> : null}
        {foodSummary ? <Text style={{ color: "#34d399", fontSize: 12, marginBottom: 8 }}>{foodSummary}</Text> : null}
        <TouchableOpacity
          style={[styles.importButton, { marginTop: 2 }]}
          disabled={analyzingFood || !foodsText.trim()}
          onPress={async () => {
            setFoodError("");
            setFoodSummary("");
            setAnalyzingFood(true);
            try {
              const res = await fetchApi("athlete/nutrition", {
                method: "POST",
                body: JSON.stringify({
                  ...(athleteId ? { athleteId } : {}),
                  mealType,
                  foodsText: foodsText.trim(),
                  mode: "ADD",
                }),
              });
              const d = res.data || {};
              if (d.scores) setScores(d.scores);
              if (d.status) setStatus(d.status);
              setFoodSummary(d.summary || `${d.meal?.kcal || 0} kcal calculadas e incorporadas a Readiness.`);
              setFoodsText("");
            } catch (err) {
              setFoodError(err instanceof Error ? err.message : "No se pudo calcular la comida.");
            } finally {
              setAnalyzingFood(false);
            }
          }}
        >
          {analyzingFood ? <ActivityIndicator color="#38bdf8" /> : <Text style={styles.importText}>Calcular kcal con IA e incorporar</Text>}
        </TouchableOpacity>
      </View>

      <Modal visible={formVisible} animationType="slide" transparent onRequestClose={closeForm}>
        <SafeAreaView style={styles.modalOverlay}>
          <View style={styles.modalCard} accessibilityViewIsModal>
            <ScrollView contentContainerStyle={{ padding: 16 }} keyboardShouldPersistTaps="handled">
              <Text accessibilityRole="header" style={styles.title}>{formMode === "import" ? "Importar datos de Health Connect" : "Registro manual de salud"}</Text>
              <Text style={styles.subtitle}>{formMode === "import" ? "Revisa los datos leídos. Solo se actualizarán las mediciones mostradas al confirmar; los demás campos se conservarán." : "Marca solo los campos que quieres añadir o corregir. Los demás conservarán su valor. El estrés y la calidad del sueño se registran manualmente."}</Text>
              {importing ? <ActivityIndicator accessibilityLabel="Leyendo Health Connect" color="#38bdf8" /> : null}
              {formError ? <Text accessibilityRole="alert" style={styles.error}>{formError}</Text> : null}
              {importNote ? <Text style={styles.subtitle}>{importNote}</Text> : null}
              <View pointerEvents={importing || saving ? "none" : "auto"} style={{ opacity: importing || saving ? 0.5 : 1 }}>
                {importedMetrics ? (Object.keys(importedMetrics) as HealthMetricKey[]).map((key) => {
                  const value = importedMetrics[key];
                  return typeof value === "number" && METRIC_LABELS[key] ? (
                    <Text key={key} style={styles.barLabel}>{METRIC_LABELS[key].label}: {formatMetric(key, value)}</Text>
                  ) : null;
                }) : null}
                {formMode === "import" ? <>
                  {importedSleepHours !== null ? <Text style={styles.barLabel}>Horas de sueño: {importedSleepHours} h</Text> : null}
                  {!importing && !hasImportedData ? <Text style={styles.subtitle}>No hay datos disponibles para importar.</Text> : null}
                </> : <>
                  {MANUAL_FIELDS.map((key) => {
                    const selected = selectedFields[key] === true;
                    const value = status?.[key];
                    const source = status?.inputSources?.[key];
                    const origin = value == null ? "Aún no registrado" : source === "HEALTH_CONNECT" ? `Health Connect: ${value}` : source === "MANUAL" ? `Registrado manualmente: ${value}` : `Ya registrado: ${value} (origen no disponible)`;
                    const controls = {
                      sleepHours: { value: sleepHours, max: 14, min: 0, step: 0.5, unit: " h", onChange: setSleepHours },
                      sleepQuality: { value: sleepQuality, max: 10, min: 1, step: 1, onChange: setSleepQuality },
                      rpeDay: { value: rpeDay, max: 10, min: 0, step: 1, onChange: setRpeDay },
                      stressLevel: { value: stressLevel, max: 10, min: 0, step: 1, onChange: setStressLevel },
                    }[key];
                    return <View key={key}>
                      <TouchableOpacity accessibilityRole="checkbox" accessibilityLabel={`Registrar manualmente: ${FIELD_LABELS[key]}`} accessibilityState={{ checked: selected }} onPress={() => setSelectedFields((previous) => ({ ...previous, [key]: !previous[key] }))} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 48 }}>
                        <Ionicons name={selected ? "checkbox" : "square-outline"} color="#38bdf8" size={24} />
                        <Text style={[styles.barLabel, { flex: 1 }]}>{FIELD_LABELS[key]} · {origin}</Text>
                      </TouchableOpacity>
                      {selected ? <Stepper label={FIELD_LABELS[key]} hint={key === "sleepQuality" ? "1 mala · 10 excelente" : key === "sleepHours" ? "Anoche" : "0 nada · 10 máximo"} {...controls} /> : null}
                    </View>;
                  })}
                </>}
              </View>
              <TouchableOpacity style={[styles.saveButton, (saving || importing || (formMode === "import" ? !hasImportedData : !hasManualSelection)) && { opacity: 0.6 }]} onPress={save} disabled={saving || importing || (formMode === "import" ? !hasImportedData : !hasManualSelection)}>
                {saving ? <ActivityIndicator color="#06090f" /> : <Text style={styles.saveText}>{formMode === "import" ? "Confirmar importación" : "Guardar y calcular"}</Text>}
              </TouchableOpacity>
              <CloseButton onPress={closeForm} disabled={saving || importing} />
            </ScrollView>
          </View>
        </SafeAreaView>
      </Modal>
    </View>
  );
}

export function CoachReadiness({ role, clubId }: { role?: string; clubId?: string }) {
  const isAdmin = role === "ADMIN";
  const [adminClubId, setAdminClubId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [data, setData] = useState<SquadData | null>(null);
  const [expanded, setExpanded] = useState("");

  const targetClubId = isAdmin ? adminClubId.trim() : clubId || "";

  const load = useCallback(async () => {
    if (isAdmin && !targetClubId) {
      setData(null);
      setLoading(false);
      return;
    }
    setError("");
    try {
      const suffix = targetClubId ? `?clubId=${encodeURIComponent(targetClubId)}` : "";
      const result = await fetchApi(`coach/squad/status${suffix}`);
      setData(result.data || null);
    } catch (value) {
      setData(null);
      setError(value instanceof Error ? value.message : "No se pudo cargar el estado del equipo.");
    } finally {
      setLoading(false);
    }
  }, [isAdmin, targetClubId]);

  useEffect(() => {
    void load();
  }, [load]);

  const summary = data?.summary;

  return (
    <View style={styles.content}>
      <View style={styles.titleRow}>
        <View style={{ flex: 1 }}>
          <Text style={styles.title}>Readiness del equipo</Text>
          <Text style={styles.subtitle}>{data?.date ? `Estado a fecha ${data.date}` : "Semáforo diario de tus atletas"}</Text>
        </View>
        <TouchableOpacity
          style={styles.refreshButton}
          onPress={() => { setLoading(true); void load(); }}
          accessibilityLabel="Actualizar"
        >
          <Ionicons name="refresh" size={20} color="#38bdf8" />
        </TouchableOpacity>
      </View>

      {isAdmin ? (
        <View style={styles.adminBox}>
          <TextInput
            style={styles.input}
            placeholder="ID del club"
            placeholderTextColor="#64748b"
            value={adminClubId}
            onChangeText={setAdminClubId}
            autoCapitalize="none"
            onSubmitEditing={() => { setLoading(true); void load(); }}
          />
          <TouchableOpacity style={styles.adminButton} onPress={() => { setLoading(true); void load(); }}>
            <Text style={styles.saveText}>Ver</Text>
          </TouchableOpacity>
        </View>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}
      {loading ? <ActivityIndicator color="#38bdf8" style={{ marginTop: 30 }} /> : null}

      {data && !loading ? (
        <>
          <View style={styles.metricsRow}>
            {(["GREEN", "YELLOW", "RED", "NO_DATA"] as TrafficLight[]).map((key) => (
              <View key={key} style={[styles.metric, { borderColor: LIGHT_COLORS[key] }]}>
                <Text style={[styles.metricValue, { color: LIGHT_COLORS[key] }]}>{summary?.[key] ?? 0}</Text>
                <Text style={styles.metricLabel}>{key === "NO_DATA" ? "Pendientes" : LIGHT_LABELS[key]}</Text>
              </View>
            ))}
          </View>

          <View style={styles.recommendation}>
            <Text style={styles.recommendationTitle}>
              Media del equipo: {data.averageReadiness !== null ? Math.round(data.averageReadiness) : "--"}
            </Text>
            <Text style={styles.recommendationText}>{data.squadRecommendation}</Text>
          </View>

          {data.athletes.length === 0 ? (
            <Text style={styles.empty}>Este club todavía no tiene atletas.</Text>
          ) : null}

          {data.athletes.map((athlete) => {
            const open = expanded === athlete.athleteId;
            const lightColor = LIGHT_COLORS[athlete.trafficLight];
            return (
              <View key={athlete.athleteId} style={styles.athleteCard}>
                <TouchableOpacity
                  style={styles.athleteHeader}
                  onPress={() => setExpanded(open ? "" : athlete.athleteId)}
                >
                  <View style={[styles.dot, { backgroundColor: lightColor }]} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.athleteName}>{athlete.name}</Text>
                    <Text style={styles.athleteMeta}>
                      {athlete.wtCategory || "Sin categoría"}
                      {athlete.injuryStatus && athlete.injuryStatus !== "FIT" ? ` · ${athlete.injuryStatus}` : ""}
                    </Text>
                    {athlete.trafficLight === "NO_DATA" ? <Text style={styles.athleteMeta}>{athlete.dataRecorded ? "Datos registrados; cálculo pendiente" : "Aún no importado ni registrado"}</Text> : null}
                  </View>
                  <Text style={[styles.athleteScore, { color: lightColor }]}>
                    {athlete.readinessScore !== null ? Math.round(athlete.readinessScore) : "--"}
                  </Text>
                  <Ionicons name={open ? "chevron-up" : "chevron-down"} size={18} color="#64748b" />
                </TouchableOpacity>
                {open ? (
                  <View style={styles.athleteBody}>
                    {athlete.scores ? <ScoreBars scores={athlete.scores} /> : (
                      <Text style={styles.empty}>{athlete.dataRecorded ? "Datos registrados; cálculo aún no disponible." : "Aún no se han importado ni registrado datos para este día."}</Text>
                    )}
                    {athlete.scores?.inputsEstimated ? (
                      <Text style={styles.estimated}>{estimatedMessage(athlete.missingInputs)}</Text>
                    ) : null}
                    {athlete.recommendation?.text ? (
                      <Text style={styles.recommendationText}>{athlete.recommendation.text}</Text>
                    ) : null}
                  </View>
                ) : null}
              </View>
            );
          })}
        </>
      ) : null}

      {isAdmin && !targetClubId && !loading ? (
        <Text style={styles.empty}>Introduce el ID de un club para ver su estado.</Text>
      ) : null}
    </View>
  );
}

export default function ReadinessScreen({ role = "ATHLETE", athleteId, clubId, hasOwnAthlete }: Props) {
  const isStaff = role === "ADMIN" || role === "COACH" || role === "CLUB";
  const [view, setView] = useState<"own" | "team">("own");
  const showTabs = isStaff && Boolean(hasOwnAthlete);
  const showTeam = isStaff && (!showTabs || view === "team");
  return (
    <View style={styles.screen}>
      {showTabs ? (
        <View style={styles.tabsRow}>
          {([["own", "Mi estado"], ["team", "Equipo"]] as const).map(([key, label]) => (
            <TouchableOpacity
              key={key}
              style={[styles.tabButton, view === key && styles.tabButtonActive]}
              onPress={() => setView(key)}
            >
              <Text style={[styles.tabText, view === key && styles.tabTextActive]}>{label}</Text>
            </TouchableOpacity>
          ))}
        </View>
      ) : null}
      {showTeam ? <CoachReadiness role={role} clubId={clubId} /> : <AthleteReadiness athleteId={athleteId} />}
    </View>
  );
}

const styles = StyleSheet.create({
  modalOverlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.75)", justifyContent: "center", padding: 16 },
  modalCard: { maxHeight: "90%", backgroundColor: "#06090f", borderRadius: 20, borderColor: "#334155", borderWidth: 1 },
  tabsRow: { flexDirection: "row", gap: 8, paddingHorizontal: 16, paddingTop: 12 },
  tabButton: {
    flex: 1,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    borderColor: "#1e293b",
    alignItems: "center",
  },
  tabButtonActive: { backgroundColor: "rgba(14,165,233,0.15)", borderColor: "#0ea5e9" },
  tabText: { color: "#94a3b8", fontWeight: "700", fontSize: 13 },
  tabTextActive: { color: "#38bdf8" },
  screen: { backgroundColor: "#06090f" },
  content: { padding: 16, paddingBottom: 40 },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  refreshButton: {
    width: 38,
    height: 38,
    borderRadius: 19,
    borderWidth: 1,
    borderColor: "#1e293b",
    alignItems: "center",
    justifyContent: "center",
  },
  title: { color: "#f1f5f9", fontSize: 24, fontWeight: "800" },
  subtitle: { color: "#94a3b8", fontSize: 13, marginTop: 2, marginBottom: 14 },
  error: {
    color: "#fca5a5",
    backgroundColor: "rgba(239,68,68,0.12)",
    borderColor: "#ef4444",
    borderWidth: 1,
    borderRadius: 10,
    padding: 10,
    marginBottom: 12,
    fontSize: 13,
  },
  hero: {
    alignItems: "center",
    backgroundColor: "#0b1220",
    borderWidth: 2,
    borderRadius: 20,
    paddingVertical: 22,
    paddingHorizontal: 16,
    marginBottom: 14,
  },
  heroScore: { fontSize: 64, fontWeight: "900" },
  heroLabel: { color: "#e2e8f0", fontSize: 16, fontWeight: "700", marginTop: 2 },
  estimated: { color: "#facc15", fontSize: 12, textAlign: "center", marginTop: 8 },
  bars: { backgroundColor: "#0b1220", borderRadius: 16, padding: 14, marginBottom: 14, gap: 10 },
  barRow: { gap: 4 },
  barHeader: { flexDirection: "row", justifyContent: "space-between" },
  barLabel: { color: "#cbd5e1", fontSize: 13 },
  barValue: { color: "#f1f5f9", fontSize: 13, fontWeight: "700" },
  barTrack: { height: 8, borderRadius: 4, backgroundColor: "#1e293b", overflow: "hidden" },
  barFill: { height: 8, borderRadius: 4 },
  empty: { color: "#64748b", fontSize: 13, textAlign: "center", marginVertical: 14 },
  metricsRow: { flexDirection: "row", gap: 8, marginBottom: 14 },
  metric: {
    flex: 1,
    backgroundColor: "#0b1220",
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "#1e293b",
    alignItems: "center",
    paddingVertical: 12,
    paddingHorizontal: 4,
  },
  metricValue: { color: "#f1f5f9", fontSize: 22, fontWeight: "800" },
  metricLabel: { color: "#94a3b8", fontSize: 11, marginTop: 2, textAlign: "center" },
  section: { color: "#f1f5f9", fontSize: 17, fontWeight: "700", marginTop: 6, marginBottom: 10 },
  stepper: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: "#0b1220",
    borderRadius: 14,
    padding: 12,
    marginBottom: 8,
    gap: 10,
  },
  stepperLabel: { color: "#e2e8f0", fontSize: 14, fontWeight: "600" },
  stepperHint: { color: "#64748b", fontSize: 11, marginTop: 2 },
  stepperButton: {
    width: 36,
    height: 36,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "#0ea5e9",
    alignItems: "center",
    justifyContent: "center",
  },
  stepperValue: { color: "#f1f5f9", fontSize: 17, fontWeight: "700", minWidth: 52, textAlign: "center" },
  saveButton: {
    backgroundColor: "#0ea5e9",
    borderRadius: 14,
    paddingVertical: 14,
    alignItems: "center",
    marginTop: 10,
  },
  saveText: { color: "#06090f", fontSize: 15, fontWeight: "800" },
  savedText: { color: "#4ade80", textAlign: "center", marginTop: 10, fontSize: 13 },
  importButton: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
    borderWidth: 1,
    borderColor: "#0ea5e9",
    borderRadius: 12,
    paddingVertical: 11,
    marginBottom: 10,
  },
  importText: { color: "#38bdf8", fontSize: 14, fontWeight: "700" },
  adminBox: { flexDirection: "row", gap: 8, marginBottom: 14 },
  input: {
    flex: 1,
    backgroundColor: "#0b1220",
    borderColor: "#1e293b",
    borderWidth: 1,
    borderRadius: 12,
    color: "#f1f5f9",
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  adminButton: {
    backgroundColor: "#0ea5e9",
    borderRadius: 12,
    paddingHorizontal: 18,
    justifyContent: "center",
  },
  recommendation: {
    backgroundColor: "#0b1220",
    borderLeftWidth: 4,
    borderLeftColor: "#0ea5e9",
    borderRadius: 12,
    padding: 14,
    marginBottom: 14,
  },
  recommendationTitle: { color: "#f1f5f9", fontSize: 15, fontWeight: "700", marginBottom: 4 },
  recommendationText: { color: "#cbd5e1", fontSize: 13, lineHeight: 19 },
  athleteCard: { backgroundColor: "#0b1220", borderRadius: 14, marginBottom: 8, overflow: "hidden" },
  athleteHeader: { flexDirection: "row", alignItems: "center", padding: 12, gap: 10 },
  dot: { width: 14, height: 14, borderRadius: 7 },
  athleteName: { color: "#f1f5f9", fontSize: 15, fontWeight: "700" },
  athleteMeta: { color: "#64748b", fontSize: 12, marginTop: 1 },
  athleteScore: { fontSize: 22, fontWeight: "800" },
  athleteBody: { paddingHorizontal: 12, paddingBottom: 12, gap: 10 },
});
