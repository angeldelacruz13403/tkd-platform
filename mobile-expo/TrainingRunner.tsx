import React, { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Alert, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { deleteTrainingInApi, fetchApi, streamLiveTelemetryToCloud } from "./api";
import { shareTrainingPdf } from './training-pdf';
import SynchronizedTabata from './SynchronizedTabata';
import { serverClockOffset, type SynchronizedTabata as SharedClock } from './synchronized-tabata';
import type { ScheduledTrainingBlock } from './ai-workout';
import { attemptLabel, beginBlock, closeActiveBlock, executionTelemetry, resumeExecution, startExecution, type TrainingExecution, type TrainingBlockMetric, type TrainingBlockTelemetry } from './training-execution';
import type { HeartRateSample } from './training-heart-rate';
import { useUpdateTrainingBlock } from './AppUpdates';

type Session = {
  id: string;
  title?: string;
  athleteName?: string;
  athleteId?: string;
  blockMetrics?: TrainingBlockMetric[];
  bpmSeries?: HeartRateSample[];
  date?: string;
  status?: string;
  durationMinutes?: number;
  type?: string;
  blocks?: ScheduledTrainingBlock[];
  aiFeedback?: string;
};

const parseExercises = (plan: string) =>
  plan
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^([-*•]|\d+[.)])\s+/.test(line))
    .map((line) => line.replace(/^([-*•]|\d+[.)])\s+/, "").replace(/\*\*/g, ""));

const fmt = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

const todayKey = () => new Date().toISOString().slice(0, 10);

export default function TrainingRunner({ sessions, onChanged }: { sessions: Session[]; onChanged: () => void }) {
  useUpdateTrainingBlock();
  const pending = useMemo(
    () => sessions.filter((s) => (s.status === "SCHEDULED" || s.status === "IN_PROGRESS")),
    [sessions]
  );
  const [activeId, setActiveId] = useState<string | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [now, setNow] = useState(Date.now());
  const [done, setDone] = useState<Record<number, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [execution, setExecution] = useState<TrainingExecution | null>(null);
  const executionRef = useRef<TrainingExecution | null>(null);
  const [observingLive, setObservingLive] = useState(false);
  const [syncError, setSyncError] = useState("");
  const publishingRef = useRef(false);
  const refreshingRef = useRef(false);
  const [timer, setTimer] = useState<SharedClock>();
  const setCurrentExecution = (next: TrainingExecution | null) => {
    executionRef.current = next;
    setExecution(next);
  };

  useEffect(() => {
    if (!startedAt) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt]);

  const active = pending.find((s) => s.id === activeId) || null;
  const planBlocks = useMemo(() => active?.blocks?.length ? active.blocks : active
    ? [{ id: `block-${active.id}`, title: active.title || 'Entrenamiento', durationMinutes: Math.max(1, active.durationMinutes || 1) }]
    : [], [active]);
  const live = execution ? executionTelemetry(execution, planBlocks, now) : null;

  const publish = async () => {
    const state = executionRef.current;
    if (!active?.athleteId || !state || observingLive || publishingRef.current || busy) return;
    publishingRef.current = true;
    try {
      const progress = executionTelemetry(state, planBlocks);
      await update(active, { status: 'IN_PROGRESS', expectedAttemptId: progress.currentBlock.id, blockTelemetry: progress, blockMetrics: progress.blocks, bpmSeries: progress.bpmSeries });
      setSyncError('');
    } catch (cause) { setSyncError(cause instanceof Error ? cause.message : 'No se pudo guardar el estado vivo.'); }
    finally { publishingRef.current = false; }
  };

  useEffect(() => {
    if (!active || !execution) return;
    if (!observingLive) void publish();
    let cancelled = false;
    const refreshLive = async () => {
      if (refreshingRef.current || publishingRef.current) return;
      refreshingRef.current = true;
      const requestedAt = Date.now();
      try {
        const [response, trainings] = await Promise.all([
          fetchApi('telemetry/live').then((response) => ({ ...response, serverOffsetMs: serverClockOffset(response.timestamp, response.serverReceivedAt, requestedAt, Date.now()) })),
          fetchApi('trainings'),
        ]);
        if (cancelled || publishingRef.current) return;
        if ((trainings.data || []).some((item: Session) => item.id === active.id && item.status === "COMPLETED")) {
          const closed = executionRef.current ? closeActiveBlock(executionRef.current) : null;
          if (closed?.bpmSeries.length) {
            await fetchApi('trainings', {
              method: 'PUT', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ id: active.id, operation: 'final-samples', blockMetrics: closed.attempts, bpmSeries: closed.bpmSeries }),
            });
          }
          setActiveId(null); setStartedAt(null); setCurrentExecution(null); onChanged(); return;
        }
        const saved = (response.data || []).find((row: any) => row.blockTelemetry?.sessionId === active.id)?.blockTelemetry;
        if (saved) setCurrentExecution(resumeExecution(active.id, active.title || 'Entrenamiento', planBlocks, saved, active.blockMetrics, executionRef.current?.bpmSeries));
        setTimer(saved?.synchronizedTabata ? { ...saved.synchronizedTabata, serverOffsetMs: response.serverOffsetMs } : undefined);
        setSyncError(response.warnings?.join(' ') || '');
      } catch (error) { if (!cancelled) setSyncError(error instanceof Error ? error.message : 'No se pudo actualizar la sesión.'); }
      finally { refreshingRef.current = false; }
    };
    void refreshLive();
    const interval = setInterval(() => void refreshLive(), 1000);
    return () => { cancelled = true; clearInterval(interval); };
  }, [active?.id, observingLive]);

  const exercises = useMemo(() => parseExercises(active?.aiFeedback || ""), [active?.aiFeedback]);
  const elapsed = startedAt ? Math.max(0, Math.floor((now - startedAt) / 1000)) : 0;
  const doneCount = exercises.filter((_, i) => done[i]).length;

  const update = async (session: Session, body: Record<string, unknown>) => {
    await fetchApi("trainings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: session.id, ...body }),
    });
  };

  const transition = async (block?: ScheduledTrainingBlock) => {
    if (!active || !executionRef.current || publishingRef.current) return;
    publishingRef.current = true; setBusy(true);
    try {
      const expected = executionTelemetry(executionRef.current, planBlocks).currentBlock.id;
      const next = block ? beginBlock(executionRef.current, block) : closeActiveBlock(executionRef.current);
      const progress = executionTelemetry(next, planBlocks);
      await update(active, { status: 'IN_PROGRESS', expectedAttemptId: expected, blockTelemetry: progress, blockMetrics: progress.blocks, bpmSeries: progress.bpmSeries });
      setCurrentExecution(next); setTimer(undefined); setSyncError('');
    } catch (cause) { setSyncError(cause instanceof Error ? cause.message : 'No se pudo cambiar el bloque.'); }
    finally { publishingRef.current = false; setBusy(false); }
  };

  const start = async (session: Session) => {
    setBusy(true);
    try {
      const response = await fetchApi("telemetry/live");
      let saved = (response.data || []).find((row: any) => row.blockTelemetry?.sessionId === session.id)?.blockTelemetry as TrainingBlockTelemetry | undefined;
      const existingController = Boolean(saved);
      if (session.status !== "IN_PROGRESS") {
        await update(session, { status: "IN_PROGRESS" });
        const startedLive = await fetchApi("telemetry/live");
        saved = (startedLive.data || []).find((row: any) => row.blockTelemetry?.sessionId === session.id)?.blockTelemetry;
      }
      const blocks = session.blocks?.length ? session.blocks : [{ id: `block-${session.id}`, title: session.title || 'Entrenamiento', durationMinutes: Math.max(1, session.durationMinutes || 1) }];
      const next = saved || session.status === "IN_PROGRESS"
        ? resumeExecution(session.id, session.title || 'Entrenamiento', blocks, saved, session.blockMetrics, session.bpmSeries)
        : startExecution(session.id, session.title || 'Entrenamiento', blocks);
      setObservingLive(existingController);
      setSyncError("");
      setCurrentExecution(next);
      setActiveId(session.id);
      setStartedAt(Date.parse(next.startedAt));
      setNow(Date.now());
      setDone({});
      onChanged();
    } catch (error) {
      Alert.alert("No se pudo iniciar", error instanceof Error ? error.message : "Error de red");
    } finally {
      setBusy(false);
    }
  };

  const finish = async () => {
    if (!active) return;
    setBusy(true);
    try {
      // El atleta puede haber cambiado de bloque desde el último refresco del coach.
      const response = await fetchApi("telemetry/live");
      const saved = (response.data || []).find((row: any) => row.blockTelemetry?.sessionId === active.id)?.blockTelemetry;
      if (observingLive && !saved) throw new Error("Actualiza la sesión antes de finalizar: falta su estado vivo.");
      const latest = observingLive && saved
        ? resumeExecution(active.id, active.title || 'Entrenamiento', planBlocks, saved, active.blockMetrics, executionRef.current?.bpmSeries || active.bpmSeries)
        : executionRef.current;
      const closed = latest ? closeActiveBlock(latest) : null;
      const finalMetrics = closed?.attempts || active.blockMetrics || [];
      const samples = finalMetrics.reduce((sum, metric) => sum + metric.sampleCount, 0);
      const minutes = Math.max(1, Math.floor((Date.now() - Date.parse(closed?.startedAt || new Date().toISOString())) / 60000));
      const summary = `Entrenamiento realizado: ${doneCount}/${exercises.length} ejercicios completados en ${minutes} min.`;
      await update(active, {
        status: "COMPLETED",
        durationMinutes: minutes,
        blockMetrics: finalMetrics,
        bpmSeries: closed?.bpmSeries || active.bpmSeries || [],
        avgHeartRateBpm: samples ? Math.round(finalMetrics.reduce((sum, metric) => sum + metric.avgBpm * metric.sampleCount, 0) / samples) : 0,
        maxHeartRateBpm: Math.max(0, ...finalMetrics.map((metric) => metric.maxBpm)),
        aiFeedback: `${summary}\n\n${active.aiFeedback || ""}`.slice(0, 4000),
      });
      setCurrentExecution(null);
      if (active.athleteId) await streamLiveTelemetryToCloud({ athleteId: active.athleteId, currentBpm: 0, isTrainingRunning: false, blockTelemetry: null });
      setActiveId(null);
      setStartedAt(null);
      onChanged();
    } catch (error) {
      Alert.alert("No se pudo finalizar", error instanceof Error ? error.message : "Error de red");
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = (session: Session) => {
    Alert.alert("Eliminar entrenamiento", `¿Eliminar «${session.title}» programado? Esta acción no se puede deshacer.`, [
      { text: "Cancelar", style: "cancel" },
      {
        text: "Eliminar",
        style: "destructive",
        onPress: async () => {
          setBusy(true);
          try {
            await deleteTrainingInApi(session.id);
            if (activeId === session.id) {
              setActiveId(null);
              setStartedAt(null);
            }
            onChanged();
          } catch (error) {
            Alert.alert("No se pudo eliminar", error instanceof Error ? error.message : "Error de red");
          } finally {
            setBusy(false);
          }
        },
      },
    ]);
  };

  if (!pending.length) return null;

  if (active && startedAt) {
    return (
      <View style={{ backgroundColor: "#0d1f17", borderRadius: 16, padding: 14, borderWidth: 1, borderColor: "#22c55e60", marginBottom: 14 }}>
        <Text style={{ color: "#4ade80", fontSize: 11, fontWeight: "700" }}>ENTRENANDO · {active.athleteName || "Atleta"}</Text>
        <Text style={{ color: "#fff", fontSize: 15, fontWeight: "700", marginTop: 2 }}>{active.title}</Text>
        <Text adjustsFontSizeToFit numberOfLines={1} style={{ color: '#a6e22e', fontSize: 40, fontWeight: '800', textAlign: 'center', marginVertical: 8 }}>{fmt(elapsed)}</Text>
        {!!live && <SynchronizedTabata key={live.currentBlock.id} sessionId={active.id} snapshot={timer} disabled={busy || live.awaitingBlock || live.currentBlock.completed} config={{ workSeconds: 20, rounds: 8, blocks: 1, roundRestSeconds: 10, exerciseRestSeconds: 30, preparationSeconds: 0, ...live.currentBlock.tabata }} />}
        <Text style={{ color: "#94a3b8", fontSize: 11, textAlign: "center", marginBottom: 8 }}>
          {exercises.length ? `${doneCount}/${exercises.length} ejercicios` : "Sin lista de ejercicios en el plan"}
        </Text>
        {!!syncError && <Text style={{ color: "#fda4af", marginBottom: 8 }}>{syncError}</Text>}
        {!!live && <View style={{ marginBottom: 12 }}>
          <Text style={{ color: "#38bdf8", fontWeight: "800" }}>{live.awaitingBlock ? "Sin bloque activo: elige cualquier bloque" : attemptLabel(live.currentBlock)}</Text>
          {observingLive ? <Text style={{ color: "#94a3b8", marginTop: 6 }}>Control de bloques en el dispositivo del atleta. Puedes finalizar el entreno aquí.</Text> : <>
            {planBlocks.map((block, index) => <TouchableOpacity key={block.id} disabled={busy} onPress={() => {
              void transition(block);
            }} style={{ padding: 10, backgroundColor: "#111c2e", borderRadius: 8, marginTop: 6 }}>
              <Text style={{ color: "#e2e8f0" }}>{index + 1}. {block.title} · Elegir / repetir</Text>
            </TouchableOpacity>)}
            {!live.awaitingBlock && <TouchableOpacity disabled={busy} onPress={() => {
              void transition();
            }} style={{ padding: 12, marginTop: 8, backgroundColor: "#047857", borderRadius: 8 }}><Text style={{ color: "#fff", fontWeight: "800" }}>Terminar bloque</Text></TouchableOpacity>}
          </>}
          {live.blocks.map((metric) => <Text key={metric.id} style={{ color: "#94a3b8", fontSize: 11, marginTop: 5 }}>{attemptLabel(metric)} · ID {metric.id} · {metric.elapsedSeconds} s</Text>)}
        </View>}
        <ScrollView style={{ maxHeight: 280 }} nestedScrollEnabled>
          {exercises.map((exercise, index) => (
            <TouchableOpacity
              key={index}
              onPress={() => setDone((current) => ({ ...current, [index]: !current[index] }))}
              style={{ flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: "#1e293b" }}
            >
              <Ionicons name={done[index] ? "checkbox" : "square-outline"} size={22} color={done[index] ? "#4ade80" : "#64748b"} />
              <Text style={{ flex: 1, color: done[index] ? "#64748b" : "#e2e8f0", fontSize: 13, textDecorationLine: done[index] ? "line-through" : "none" }}>
                {exercise}
              </Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
        <TouchableOpacity
          disabled={busy}
          onPress={() =>
            Alert.alert("Finalizar entrenamiento", `${doneCount}/${exercises.length} ejercicios · ${fmt(elapsed)}`, [
              { text: "Seguir", style: "cancel" },
              { text: "Finalizar", onPress: finish },
            ])
          }
          style={{ backgroundColor: "#ef4444", borderRadius: 12, padding: 12, alignItems: "center", marginTop: 12 }}
        >
          {busy ? <ActivityIndicator color="#fff" /> : <Text style={{ color: "#fff", fontWeight: "800" }}>Finalizar entreno</Text>}
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={{ color: "#fbbf24", fontSize: 12, fontWeight: "700", marginBottom: 6 }}>PROGRAMADOS</Text>
      {pending.map((session) => {
        const isToday = (session.date || "").slice(0, 10) === todayKey();
        return (
          <View key={session.id} style={{ backgroundColor: "#111c2e", borderRadius: 14, padding: 12, marginBottom: 8, borderWidth: 1, borderColor: isToday ? "#f59e0b80" : "#1e293b" }}>
            <Text style={{ color: "#fff", fontWeight: "700", fontSize: 14 }}>{session.title}</Text>
            <Text style={{ color: "#94a3b8", fontSize: 11, marginTop: 2 }}>
              {session.athleteName || "Atleta"} · {(session.date || "").slice(0, 10)}{isToday ? " · HOY" : ""} · {session.status === "IN_PROGRESS" ? "EN CURSO" : "PENDIENTE"}
            </Text>
            <Text numberOfLines={3} style={{ color: "#cbd5e1", fontSize: 12, marginTop: 6 }}>{session.aiFeedback}</Text>
            <TouchableOpacity onPress={() => void shareTrainingPdf(session).catch((error) => Alert.alert("No se pudo generar el PDF", error instanceof Error ? error.message : "Error al generar el PDF."))} accessibilityLabel={`Guardar PDF de ${session.title || "entrenamiento"}`} style={{ borderColor: "#38bdf8", borderWidth: 1, borderRadius: 10, padding: 10, alignItems: "center", marginTop: 8 }}>
              <Text style={{ color: "#7dd3fc", fontWeight: "700" }}>Guardar o compartir PDF</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={busy}
              onPress={() => start(session)}
              style={{ backgroundColor: "#22c55e", borderRadius: 10, padding: 10, alignItems: "center", marginTop: 8, flexDirection: "row", justifyContent: "center", gap: 6 }}
            >
              <Ionicons name="play" size={16} color="#052e16" />
              <Text style={{ color: "#052e16", fontWeight: "800" }}>{session.status === "IN_PROGRESS" ? "Reanudar" : "Iniciar entreno"}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              disabled={busy}
              onPress={() => confirmDelete(session)}
              accessibilityLabel={`Eliminar entrenamiento ${session.title}`}
              style={{ borderColor: "#ef4444", borderWidth: 1, borderRadius: 10, padding: 10, alignItems: "center", marginTop: 8, flexDirection: "row", justifyContent: "center", gap: 6 }}
            >
              <Ionicons name="trash-outline" size={16} color="#ef4444" />
              <Text style={{ color: "#ef4444", fontWeight: "800" }}>Eliminar</Text>
            </TouchableOpacity>
          </View>
        );
      })}
    </View>
  );
};
