import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, AppState, Modal, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { deleteTrainingInApi, fetchApi, postponeTrainingInApi, streamLiveTelemetryToCloud } from "./api";
import { shareTrainingPdf } from "./training-pdf";
import type { TabataConfig } from "./ai-workout";
import type { HeartRateSample } from "./training-heart-rate";
import { serverClockOffset } from './synchronized-tabata';
import { attemptLabel, beginBlock, closeActiveBlock, executionTelemetry, resumeExecution, sampleExecution, sourceBlockIndex, startExecution, type TrainingExecution, type TrainingBlockMetric, type TrainingBlockTelemetry } from './training-execution';

type Block = {
  id: string;
  title: string;
  durationMinutes: number;
  instructions?: string;
  tabata?: Partial<TabataConfig>;
};

type BlockMetric = TrainingBlockMetric;

export type Workout = {
  id: string;
  athleteId: string;
  title: string;
  athleteName?: string;
  date: string;
  durationMinutes: number;
  type: string;
  status: string;
  aiFeedback?: string;
  blocks?: Block[];
  blockMetrics?: BlockMetric[];
  bpmSeries?: HeartRateSample[];
};

export type LiveBlockTelemetry = TrainingBlockTelemetry;

const localDateKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const formatTime = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

export default function UpcomingTrainings({
  athleteId,
  currentBpm,
  isConnected,
  visible,
  onRunningChange,
  onBlockTelemetryChange,
  finishBlockRequest,
  selectBlockRequest,
  addExtraBlockRequest = 0,
  startManualWorkoutRequest = null,
  finishWorkoutRequest,
  onWorkoutChange,
  onOpenWorkout,
  onCompleted,
  onFinishingChange,
}: {
  athleteId: string;
  currentBpm: number;
  isConnected: boolean;
  visible: boolean;
  onRunningChange: (running: boolean) => void;
  onBlockTelemetryChange: (telemetry: LiveBlockTelemetry | null) => void;
  finishBlockRequest: number;
  selectBlockRequest: { index: number; requestId: number } | null;
  addExtraBlockRequest?: number;
  startManualWorkoutRequest?: { requestId: number; title: string; type: string; durationMinutes: number } | null;
  finishWorkoutRequest: { requestId: number; extraBlockNames?: Record<string, string> } | number;
  onWorkoutChange: (workout: Workout | null) => void;
  onOpenWorkout: () => void;
  onCompleted: () => void;
  onFinishingChange?: (finishing: boolean) => void;
}) {
  const [sessions, setSessions] = useState<Workout[]>([]);
  const [activeWorkout, setActiveWorkout] = useState<Workout | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = useState(0);
  const [execution, setExecution] = useState<TrainingExecution | null>(null);
  const [loading, setLoading] = useState(false);
  const [startingId, setStartingId] = useState("");
  const [postponeTarget, setPostponeTarget] = useState<Workout | null>(null);
  const [postponeDate, setPostponeDate] = useState("");
  const [postponing, setPostponing] = useState(false);
  const [error, setError] = useState("");
  const finishingRef = useRef(false);
  const completedSessionIdsRef = useRef(new Set<string>());
  const handledFinishBlockRequestRef = useRef(finishBlockRequest);
  const handledSelectBlockRequestRef = useRef(selectBlockRequest?.requestId);
  const handledAddExtraBlockRequestRef = useRef(addExtraBlockRequest);
  const handledStartManualWorkoutRequestRef = useRef(startManualWorkoutRequest?.requestId ?? 0);
  const finishRequestId = typeof finishWorkoutRequest === "number" ? finishWorkoutRequest : finishWorkoutRequest.requestId;
  const handledFinishWorkoutRequestRef = useRef(finishRequestId);
  const executionRef = useRef<TrainingExecution | null>(null);
  const activeRef = useRef<Workout | null>(null);
  const refreshInFlight = useRef(false);
  const sharedTimerRef = useRef<TrainingBlockTelemetry['synchronizedTabata']>(undefined);
  const liveInputRef = useRef({ currentBpm, isConnected });
  liveInputRef.current = { currentBpm, isConnected };

  const commitExecution = (next: TrainingExecution | null) => {
    executionRef.current = next;
    setExecution(next);
  };
  const clearActive = () => {
    activeRef.current = null;
    setActiveWorkout(null);
    setStartedAt(null);
    setElapsedSeconds(0);
    commitExecution(null);
    onBlockTelemetryChange(null);
    onRunningChange(false);
    onWorkoutChange(null);
  };

  const blocks = useMemo(() => {
    if (!activeWorkout) return [];
    const planned = activeWorkout.blocks?.length
      ? activeWorkout.blocks
      : [{ id: `block-${activeWorkout.id}`, title: activeWorkout.title, durationMinutes: Math.max(1, activeWorkout.durationMinutes || 1) }];
    const seenIds = new Set(planned.map((block) => block.id));
    const extras: Block[] = [];
    for (const attempt of execution?.attempts || []) {
      const sourceId = attempt.sourceBlockId || attempt.id;
      if (sourceId.startsWith("extra-") && !seenIds.has(sourceId)) {
        seenIds.add(sourceId);
        extras.push({
          id: sourceId,
          title: attempt.title,
          durationMinutes: attempt.durationMinutes || 15,
          instructions: attempt.instructions,
        });
      }
    }
    return [...planned, ...extras];
  }, [activeWorkout, execution?.attempts]);

  const telemetry = execution ? { ...executionTelemetry(execution, blocks), synchronizedTabata: sharedTimerRef.current } : null;
  const metrics = telemetry?.blocks || [];
  const current = { index: sourceBlockIndex(telemetry?.currentBlock, blocks), elapsed: telemetry?.currentBlock.elapsedSeconds || 0 };

  const refresh = async () => {
    if (!athleteId || athleteId === 'unassigned' || refreshInFlight.current || finishingRef.current) return;
    refreshInFlight.current = true;
    if (!activeRef.current) setLoading(true);
    try {
      const requestedAt = Date.now();
      const [trainingResponse, liveResponse] = await Promise.all([
        fetchApi("trainings"),
        fetchApi("telemetry/live").then((response) => ({ ...response, serverOffsetMs: serverClockOffset(response.timestamp, response.serverReceivedAt, requestedAt, Date.now()) })),
      ]);
      if (finishingRef.current) return;
      for (const session of (trainingResponse.data || []) as Workout[]) {
        if (session.status === "COMPLETED") completedSessionIdsRef.current.add(session.id);
      }
      const today = localDateKey(new Date());
      const athleteSessions = (trainingResponse.data || []).filter((session: Workout) =>
        session.athleteId === athleteId &&
        !completedSessionIdsRef.current.has(session.id) &&
        (session.status === "SCHEDULED" || session.status === "IN_PROGRESS") &&
        (session.status === "IN_PROGRESS" || String(session.date).slice(0, 10) >= today)
      ) as Workout[];
      setSessions(athleteSessions);
      if (activeRef.current && completedSessionIdsRef.current.has(activeRef.current.id)) {
        const closed = executionRef.current ? closeActiveBlock(executionRef.current) : null;
        if (closed?.bpmSeries.length) {
          await fetchApi('trainings', {
            method: 'PUT', headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ id: activeRef.current.id, operation: 'final-samples', blockMetrics: closed.attempts, bpmSeries: closed.bpmSeries }),
          });
        }
        clearActive();
        onCompleted();
      }
      if (liveResponse.warnings?.length) setError(liveResponse.warnings.join(' '));
      else setError('');
      const inProgress = athleteSessions.find((session) => session.status === 'IN_PROGRESS');
      const liveRow = (liveResponse.data || []).find((row: any) => row.athleteId === athleteId);
      const remote = liveRow?.blockTelemetry as LiveBlockTelemetry | undefined;
      sharedTimerRef.current = remote?.synchronizedTabata ? { ...remote.synchronizedTabata, serverOffsetMs: liveResponse.serverOffsetMs } : undefined;
      if (inProgress && activeRef.current?.id === inProgress.id && remote?.sessionId === inProgress.id && executionRef.current && (remote.currentBlock.id !== executionRef.current.activeAttemptId || remote.awaitingBlock)) {
        const plan = inProgress.blocks?.length ? inProgress.blocks : [{ id: `block-${inProgress.id}`, title: inProgress.title, durationMinutes: Math.max(1, inProgress.durationMinutes || 1) }];
        commitExecution(resumeExecution(inProgress.id, inProgress.title, plan, remote, inProgress.blockMetrics, executionRef.current.bpmSeries));
      }
      if (inProgress && !activeRef.current) {
        const saved = remote;
        const planBlocks = inProgress.blocks?.length
          ? inProgress.blocks
          : [{ id: `block-${inProgress.id}`, title: inProgress.title, durationMinutes: Math.max(1, inProgress.durationMinutes || 1) }];
        const next = resumeExecution(inProgress.id, inProgress.title, planBlocks, saved, inProgress.blockMetrics, inProgress.bpmSeries);
        activeRef.current = inProgress;
        setActiveWorkout(inProgress);
        onWorkoutChange(inProgress);
        setStartedAt(Date.parse(next.startedAt));
        commitExecution(next);
        onRunningChange(true);
      }
    } catch (value) {
      setError(value instanceof Error ? value.message : "No se pudieron cargar los próximos entrenos.");
    } finally {
      refreshInFlight.current = false;
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, [athleteId]);

  useEffect(() => {
    const interval = setInterval(() => { void refresh(); }, 1000);
    return () => clearInterval(interval);
  }, [athleteId]);

  useEffect(() => {
    let mounted = true;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state !== "active") return;
      // Primero comprobar un posible cierre remoto; el tiempo ausente nunca completa la sesión.
      void refresh().then(() => {
        if (!mounted || !executionRef.current || completedSessionIdsRef.current.has(executionRef.current.sessionId)) return;
        const { currentBpm: bpm, isConnected: connected } = liveInputRef.current;
        commitExecution(sampleExecution(executionRef.current, connected ? bpm : 0));
        setElapsedSeconds(Math.max(0, Math.floor((Date.now() - Date.parse(executionRef.current.startedAt)) / 1000)));
      });
    });
    return () => { mounted = false; subscription.remove(); };
  }, [athleteId]);

  useEffect(() => {
    if (!activeWorkout || startedAt === null) return;
    const timer = setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    }, 1000);
    return () => clearInterval(timer);
  }, [activeWorkout?.id, startedAt]);

  useEffect(() => {
    if (!activeWorkout || startedAt === null) return;
    const sampler = setInterval(() => {
      const state = executionRef.current;
      if (!state || completedSessionIdsRef.current.has(state.sessionId)) return;
      const { currentBpm: bpm, isConnected: connected } = liveInputRef.current;
      commitExecution(sampleExecution(state, connected ? bpm : 0));
    }, 1000);
    return () => clearInterval(sampler);
  }, [activeWorkout?.id, startedAt]);

  const makeTelemetry = () => executionRef.current ? { ...executionTelemetry(executionRef.current, blocks), synchronizedTabata: sharedTimerRef.current } : null;

  useEffect(() => {
    onBlockTelemetryChange(makeTelemetry());
  }, [execution, elapsedSeconds]);

  const finish = async (extraBlockNames?: Record<string, string>) => {
    const workout = activeRef.current;
    if (!workout || finishingRef.current) return;
    finishingRef.current = true;
    onFinishingChange?.(true);
    completedSessionIdsRef.current.add(workout.id);
    const closed = executionRef.current ? closeActiveBlock(executionRef.current) : null;
    const finalMetrics = (closed?.attempts || []).map((attempt) => {
      const sourceId = attempt.sourceBlockId || attempt.id;
      const customName = extraBlockNames?.[sourceId]?.trim();
      if (sourceId.startsWith("extra-")) {
        return {
          ...attempt,
          ...(customName ? { title: customName } : {}),
          durationMinutes: Math.max(1, Math.round((attempt.elapsedSeconds || 60) / 60)),
        };
      }
      return attempt;
    });
    const samples = finalMetrics.reduce((sum, block) => sum + block.sampleCount, 0);
    const average = samples
      ? Math.round(finalMetrics.reduce((sum, block) => sum + block.avgBpm * block.sampleCount, 0) / samples)
      : 0;
    const maximum = Math.max(0, ...finalMetrics.map((block) => block.maxBpm));
    const elapsed = Math.max(1, Math.floor((makeTelemetry()?.elapsedSeconds || 0) / 60));
    try {
      await fetchApi("trainings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: workout.id,
          status: "COMPLETED",
          durationMinutes: elapsed,
          avgHeartRateBpm: average,
          maxHeartRateBpm: maximum,
          blockMetrics: finalMetrics,
          bpmSeries: closed?.bpmSeries || [],
        }),
      });
      clearActive();
      onCompleted();
      void streamLiveTelemetryToCloud({ athleteId, currentBpm: liveInputRef.current.isConnected ? liveInputRef.current.currentBpm : 0, isTrainingRunning: false, blockTelemetry: null }).catch(() => {});
      void refresh();
    } catch (value) {
      completedSessionIdsRef.current.delete(workout.id);
      setError(value instanceof Error ? value.message : "No se pudo guardar el resumen por bloques.");
    } finally {
      finishingRef.current = false;
      onFinishingChange?.(false);
    }
  };

  const persistTransition = async (next: TrainingExecution) => {
    if (finishingRef.current) return;
    finishingRef.current = true;
    try {
      const progress = executionTelemetry(next, blocks);
      const expectedAttemptId = executionRef.current ? executionTelemetry(executionRef.current, blocks).currentBlock.id : undefined;
      await fetchApi('trainings', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: next.sessionId, expectedAttemptId, status: 'IN_PROGRESS', blockMetrics: progress.blocks, bpmSeries: progress.bpmSeries, blockTelemetry: progress }) });
      sharedTimerRef.current = undefined;
      commitExecution(next); setError('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo cambiar el bloque. Reintenta.'); }
    finally { finishingRef.current = false; }
  };
  useEffect(() => {
    if (handledFinishBlockRequestRef.current === finishBlockRequest) return;
    handledFinishBlockRequestRef.current = finishBlockRequest;
    if (executionRef.current && !finishingRef.current) void persistTransition(closeActiveBlock(executionRef.current));
  }, [finishBlockRequest]);

  useEffect(() => {
    if (!selectBlockRequest || handledSelectBlockRequestRef.current === selectBlockRequest.requestId) return;
    handledSelectBlockRequestRef.current = selectBlockRequest.requestId;
    const block = blocks[selectBlockRequest.index];
    if (executionRef.current && block && !finishingRef.current) void persistTransition(beginBlock(executionRef.current, block));
  }, [selectBlockRequest]);

  useEffect(() => {
    if (handledAddExtraBlockRequestRef.current === addExtraBlockRequest) return;
    handledAddExtraBlockRequestRef.current = addExtraBlockRequest;
    const workout = activeRef.current;
    if (!workout || !executionRef.current || finishingRef.current) return;
    const existingExtraCount = new Set(
      executionRef.current.attempts
        .map((attempt) => attempt.sourceBlockId || attempt.id)
        .filter((id) => id.startsWith("extra-"))
    ).size;
    const extraBlock: Block = {
      id: `extra-${workout.id}-${existingExtraCount + 1}`,
      title: `Bloque extra ${existingExtraCount + 1}`,
      durationMinutes: 15,
      instructions: "Bloque extra añadido durante el entrenamiento.",
    };
    void persistTransition(beginBlock(executionRef.current, extraBlock));
  }, [addExtraBlockRequest]);

  useEffect(() => {
    const requestId = typeof finishWorkoutRequest === "number" ? finishWorkoutRequest : finishWorkoutRequest.requestId;
    if (handledFinishWorkoutRequestRef.current === requestId) return;
    handledFinishWorkoutRequestRef.current = requestId;
    const extraBlockNames = typeof finishWorkoutRequest === "number" ? undefined : finishWorkoutRequest.extraBlockNames;
    void finish(extraBlockNames);
  }, [finishWorkoutRequest]);

  useEffect(() => {
    if (!startManualWorkoutRequest || handledStartManualWorkoutRequestRef.current === startManualWorkoutRequest.requestId) return;
    handledStartManualWorkoutRequestRef.current = startManualWorkoutRequest.requestId;
    if (!athleteId || athleteId === 'unassigned' || activeRef.current || finishingRef.current) return;
    const startManual = async () => {
      setError("");
      try {
        const blockId = `block-manual-${Date.now().toString(36)}`;
        const created = await fetchApi("trainings", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            athleteId,
            title: startManualWorkoutRequest.title,
            date: new Date().toISOString(),
            durationMinutes: startManualWorkoutRequest.durationMinutes,
            type: startManualWorkoutRequest.type,
            status: "IN_PROGRESS",
            blocks: [{ id: blockId, title: startManualWorkoutRequest.title, durationMinutes: startManualWorkoutRequest.durationMinutes }],
          }),
        });
        if (created?.data) {
          await start(created.data as Workout);
        }
      } catch (value) {
        setError(value instanceof Error ? value.message : "No se pudo iniciar el entrenamiento en vivo.");
      }
    };
    void startManual();
  }, [startManualWorkoutRequest]);

  const start = async (workout: Workout) => {
    if (completedSessionIdsRef.current.has(workout.id)) return;
    if (workout.status !== "IN_PROGRESS" && String(workout.date).slice(0, 10) !== localDateKey(new Date())) return;
    setStartingId(workout.id);
    setError("");
    try {
      if (workout.status !== "IN_PROGRESS") {
        await fetchApi("trainings", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: workout.id, status: "IN_PROGRESS" }),
        });
      }
      const plannedBlocks = workout.blocks?.length
        ? workout.blocks
        : [{ id: `block-${workout.id}`, title: workout.title, durationMinutes: Math.max(1, workout.durationMinutes || 1) }];
      const liveResponse = await fetchApi("telemetry/live");
      const saved = (liveResponse.data || []).find((row: any) => row.blockTelemetry?.sessionId === workout.id)?.blockTelemetry;
      const next = saved || workout.status === "IN_PROGRESS"
        ? resumeExecution(workout.id, workout.title, plannedBlocks, saved, workout.blockMetrics, workout.bpmSeries)
        : startExecution(workout.id, workout.title, plannedBlocks);
      activeRef.current = { ...workout, status: "IN_PROGRESS" };
      setActiveWorkout(activeRef.current);
      onWorkoutChange(activeRef.current);
      setStartedAt(Date.parse(next.startedAt));
      setElapsedSeconds(0);
      commitExecution(next);
      onRunningChange(true);
      setSessions((previous) => previous.map((item) => item.id === workout.id ? { ...item, status: "IN_PROGRESS" } : item));
    } catch (value) {
      setError(value instanceof Error ? value.message : "No se pudo iniciar el entrenamiento.");
    } finally {
      setStartingId("");
    }
  };

  const openPostpone = (workout: Workout) => {
    const base = new Date(`${String(workout.date).slice(0, 10)}T12:00:00`);
    const next = Number.isNaN(base.getTime()) ? new Date() : base;
    next.setDate(next.getDate() + 1);
    setPostponeTarget(workout);
    setPostponeDate(localDateKey(next));
  };

  const confirmPostpone = async () => {
    if (!postponeTarget || !postponeDate.trim() || postponing) return;
    setPostponing(true);
    setError("");
    try {
      const targetDate = postponeDate.trim();
      await postponeTrainingInApi(postponeTarget.id, targetDate);
      setSessions((previous) =>
        previous.map((item) =>
          item.id === postponeTarget.id ? { ...item, date: `${targetDate}T12:00:00.000Z` } : item
        )
      );
      setPostponeTarget(null);
      void refresh();
    } catch (value) {
      setError(value instanceof Error ? value.message : "No se pudo aplazar el entrenamiento.");
    } finally {
      setPostponing(false);
    }
  };

  const confirmDelete = (workout: Workout) => {
    Alert.alert("Eliminar entrenamiento", `¿Eliminar «${workout.title}»? Esta acción no se puede deshacer.`, [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Eliminar",
        style: "destructive",
        onPress: async () => {
          setError("");
          try {
            await deleteTrainingInApi(workout.id);
            setSessions((previous) => previous.filter((item) => item.id !== workout.id));
          } catch (value) {
            setError(value instanceof Error ? value.message : "No se pudo eliminar el entrenamiento.");
          }
        },
      },
    ]);
  };

  const today = localDateKey(new Date());
  const currentBlock = blocks[current.index];
  const currentMetric = telemetry?.currentBlock;
  const currentBlockElapsed = currentMetric?.completed
    ? currentMetric.elapsedSeconds
    : current.elapsed;
  const blocksDone = metrics.filter((metric) => metric.completed).length;

  return (
    <View style={{ display: visible ? "flex" : "none", marginBottom: 14 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
        <Text style={{ color: "#fbbf24", fontSize: 13, fontWeight: "800" }}>PRÓXIMOS ENTRENOS</Text>
        <TouchableOpacity onPress={() => void refresh()} disabled={loading} accessibilityLabel="Actualizar próximos entrenos">
          {loading ? <ActivityIndicator size="small" color="#38bdf8" /> : <Ionicons name="refresh" size={19} color="#38bdf8" />}
        </TouchableOpacity>
      </View>
      {!!error && <Text style={{ color: "#fda4af", fontSize: 12, marginBottom: 8 }}>{error}</Text>}

      {activeWorkout && currentBlock ? (
        <View style={{ backgroundColor: "#0d1f17", borderRadius: 16, padding: 14, borderWidth: 1, borderColor: "#22c55e60" }}>
          <Text style={{ color: "#4ade80", fontSize: 11, fontWeight: "800" }}>ENTRENAMIENTO EN CURSO · {activeWorkout.title}</Text>
          <Text style={{ color: "#94a3b8", fontSize: 11, marginTop: 8 }}>TIEMPO DE ENTRENAMIENTO</Text>
          <Text accessibilityLabel="Tiempo de entrenamiento transcurrido" style={{ color: "#fff", fontSize: 36, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{formatTime(telemetry?.elapsedSeconds ?? elapsedSeconds)}</Text>
          <Text style={{ color: "#cbd5e1", fontSize: 12, marginTop: 5 }}>
            {telemetry?.awaitingBlock ? "Sin bloque activo: elige cualquier bloque o finaliza el entreno" : `Bloque ${current.index + 1}/${blocks.length}: ${currentBlock.title} · ${formatTime(currentBlockElapsed)} transcurridos`}
          </Text>
          <View style={{ flexDirection: "row", justifyContent: "space-between", marginTop: 12 }}>
            <Text style={{ color: isConnected ? "#4ade80" : "#fbbf24", fontSize: 12, fontWeight: "700" }}>
              {isConnected && currentBpm > 0 ? `${currentBpm} BPM actuales` : "Conecta el pulsómetro BLE"}
            </Text>
            <Text style={{ color: "#94a3b8", fontSize: 11 }}>
              Media bloque: {currentMetric?.avgBpm || "—"} · Máx: {currentMetric?.maxBpm || "—"}
            </Text>
          </View>
          {blocks.map((block, index) => {
            const metric = [...metrics].reverse().find((item) => (item.sourceBlockId || item.id) === block.id);
            const completed = Boolean(metric?.completed);
            return (
              <View key={block.id} style={{ flexDirection: "row", justifyContent: "space-between", paddingTop: 8 }}>
                <Text style={{ color: completed || (!telemetry?.awaitingBlock && index === current.index) ? "#4ade80" : "#94a3b8", fontSize: 11 }}>
                  {completed ? "✓" : (!telemetry?.awaitingBlock && index === current.index) ? "▶" : "○"} {block.title}
                </Text>
                <Text style={{ color: "#94a3b8", fontSize: 11 }}>
                  {metric?.sampleCount ? `${metric.avgBpm} / ${metric.maxBpm} BPM` : "Sin datos"}
                </Text>
              </View>
            );
          })}
          {metrics.map((metric) => <Text key={metric.id} selectable style={{ color: "#94a3b8", fontSize: 10, marginTop: 5 }}>
            {attemptLabel(metric)} · ID {metric.id} · {metric.elapsedSeconds} s · {metric.completed ? "Cerrado" : "En curso"}
          </Text>)}
          <Text style={{ color: "#64748b", fontSize: 10, marginTop: 8 }}>
            Intentos cerrados: {blocksDone} · PPM por bloque visibles para el entrenador en directo.
          </Text>
          <TouchableOpacity
            onPress={onOpenWorkout}
            style={{ backgroundColor: "#0284c7", borderRadius: 10, padding: 11, alignItems: "center", marginTop: 12 }}
          >
            <Text style={{ color: "#fff", fontWeight: "800" }}>Abrir pantalla del entrenamiento</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <>
          {sessions.map((workout) => {
            const isToday = String(workout.date).slice(0, 10) === today;
            const canStart = isToday || workout.status === "IN_PROGRESS";
            return (
              <View key={workout.id} style={{ backgroundColor: "#111c2e", borderRadius: 14, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: isToday ? "#f59e0b80" : "#1e293b" }}>
                <Text style={{ color: "#fff", fontWeight: "700", fontSize: 14 }}>{workout.title}</Text>
                <Text style={{ color: "#94a3b8", fontSize: 11, marginTop: 3 }}>
                  {isToday ? "HOY" : new Date(`${String(workout.date).slice(0, 10)}T12:00:00`).toLocaleDateString("es-ES")} · {workout.durationMinutes} min · {workout.blocks?.length || 1} bloques
                </Text>
                {!!workout.aiFeedback && <Text numberOfLines={3} style={{ color: "#cbd5e1", fontSize: 12, marginTop: 6 }}>{workout.aiFeedback}</Text>}
                <TouchableOpacity onPress={() => void shareTrainingPdf(workout).catch((value) => setError(value instanceof Error ? value.message : "No se pudo generar el PDF."))} accessibilityLabel={`Guardar PDF de ${workout.title}`} style={{ borderColor: "#38bdf8", borderWidth: 1, borderRadius: 10, padding: 10, alignItems: "center", marginTop: 8 }}>
                  <Text style={{ color: "#7dd3fc", fontWeight: "700" }}>Guardar o compartir PDF</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  disabled={!canStart || !!startingId}
                  onPress={() => void start(workout)}
                  style={{ backgroundColor: canStart ? "#22c55e" : "#334155", borderRadius: 10, padding: 10, alignItems: "center", marginTop: 8, flexDirection: "row", justifyContent: "center", gap: 6 }}
                >
                  {startingId === workout.id ? <ActivityIndicator size="small" color="#052e16" /> : <Ionicons name="play" size={16} color={canStart ? "#052e16" : "#94a3b8"} />}
                  <Text style={{ color: canStart ? "#052e16" : "#94a3b8", fontWeight: "800" }}>
                    {workout.status === "IN_PROGRESS" ? "Reanudar" : isToday ? "Iniciar entrenamiento de hoy" : "Programado"}
                  </Text>
                </TouchableOpacity>
                {workout.status === "SCHEDULED" && (
                  <TouchableOpacity
                    disabled={!!startingId || postponing}
                    onPress={() => openPostpone(workout)}
                    accessibilityLabel={`Aplazar entrenamiento ${workout.title}`}
                    style={{ borderColor: "#a78bfa", borderWidth: 1, borderRadius: 10, padding: 10, alignItems: "center", marginTop: 8, flexDirection: "row", justifyContent: "center", gap: 6 }}
                  >
                    <Ionicons name="calendar-outline" size={16} color="#a78bfa" />
                    <Text style={{ color: "#c4b5fd", fontWeight: "800" }}>Aplazar a otro día</Text>
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  disabled={!!startingId}
                  onPress={() => confirmDelete(workout)}
                  accessibilityLabel={`Eliminar entrenamiento ${workout.title}`}
                  style={{ borderColor: "#ef4444", borderWidth: 1, borderRadius: 10, padding: 10, alignItems: "center", marginTop: 8, flexDirection: "row", justifyContent: "center", gap: 6 }}
                >
                  <Ionicons name="trash-outline" size={16} color="#ef4444" />
                  <Text style={{ color: "#ef4444", fontWeight: "800" }}>Eliminar</Text>
                </TouchableOpacity>
              </View>
            );
          })}
          {!sessions.length && !loading && !error && (
            <View style={{ backgroundColor: "#111c2e", borderRadius: 14, padding: 14 }}>
              <Text style={{ color: "#94a3b8", fontSize: 12 }}>No tienes entrenamientos programados próximos.</Text>
            </View>
          )}
        </>
      )}

      <Modal transparent visible={!!postponeTarget} animationType="fade" onRequestClose={() => setPostponeTarget(null)}>
        <View style={{ flex: 1, justifyContent: "center", backgroundColor: "#000000bb", padding: 20 }}>
          <View style={{ backgroundColor: "#0b1220", borderRadius: 16, padding: 18, borderWidth: 1, borderColor: "#334155", gap: 12 }}>
            <Text style={{ color: "#fff", fontSize: 16, fontWeight: "800" }}>Aplazar entrenamiento</Text>
            <Text style={{ color: "#cbd5e1", fontSize: 13 }}>
              {postponeTarget?.title} · Fecha actual: {String(postponeTarget?.date || "").slice(0, 10)}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
              {[
                { label: "Mañana", days: 1 },
                { label: "+2 días", days: 2 },
                { label: "+1 semana", days: 7 },
              ].map(({ label, days }) => {
                const base = new Date(`${String(postponeTarget?.date || localDateKey(new Date())).slice(0, 10)}T12:00:00`);
                const target = Number.isNaN(base.getTime()) ? new Date() : base;
                target.setDate(target.getDate() + days);
                const iso = localDateKey(target);
                const selected = postponeDate === iso;
                return (
                  <TouchableOpacity
                    key={label}
                    onPress={() => setPostponeDate(iso)}
                    style={{
                      paddingHorizontal: 10,
                      paddingVertical: 7,
                      borderRadius: 8,
                      borderWidth: 1,
                      borderColor: selected ? "#8b5cf6" : "#334155",
                      backgroundColor: selected ? "#4c1d95" : "#111827",
                    }}
                  >
                    <Text style={{ color: selected ? "#ede9fe" : "#cbd5e1", fontSize: 12, fontWeight: "700" }}>{label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>
            <View>
              <Text style={{ color: "#94a3b8", fontSize: 12, marginBottom: 6 }}>Nueva fecha (AAAA-MM-DD)</Text>
              <TextInput
                value={postponeDate}
                onChangeText={setPostponeDate}
                placeholder="2026-11-30"
                placeholderTextColor="#64748b"
                style={{ backgroundColor: "#06090f", color: "#fff", borderRadius: 10, borderWidth: 1, borderColor: "#334155", padding: 10, fontSize: 14 }}
              />
            </View>
            <View style={{ flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 4 }}>
              <TouchableOpacity onPress={() => setPostponeTarget(null)} disabled={postponing} style={{ paddingHorizontal: 14, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: "#334155" }}>
                <Text style={{ color: "#cbd5e1", fontWeight: "700" }}>Cancelar</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => void confirmPostpone()} disabled={postponing || !postponeDate.trim()} style={{ paddingHorizontal: 16, paddingVertical: 10, borderRadius: 10, backgroundColor: "#7c3aed" }}>
                <Text style={{ color: "#fff", fontWeight: "800" }}>{postponing ? "Aplazando..." : "Confirmar"}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
