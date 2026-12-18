import CloseButton from "./CloseButton";
import { attemptLabel } from "./training-execution";
import React, { useMemo, useState } from "react";
import { LayoutChangeEvent, Modal, ScrollView, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { formatSampleTime, samplesForExercise, type ExerciseMetric, type HeartRateSample } from "./training-heart-rate";

type Session = {
  title: string;
  date: string;
  durationMinutes?: number;
  avgHeartRateBpm?: number;
  maxHeartRateBpm?: number;
  blockMetrics?: ExerciseMetric[];
  bpmSeries?: HeartRateSample[];
};

type Division = {
  id: string;
  shortTitle: string;
  title: string;
  startRatio: number;
  endRatio: number;
};

const ZONES = [
  { key: "z1", label: "Z1", name: "Recuperación", range: "<60%", color: "#10b981", bg: "rgba(16,185,129,0.14)" },
  { key: "z2", label: "Z2", name: "Aeróbico", range: "60-70%", color: "#38bdf8", bg: "rgba(56,189,248,0.14)" },
  { key: "z3", label: "Z3", name: "Tempo", range: "70-80%", color: "#eab308", bg: "rgba(234,179,8,0.14)" },
  { key: "z4", label: "Z4", name: "Umbral", range: "80-90%", color: "#f97316", bg: "rgba(249,115,22,0.14)" },
  { key: "z5", label: "Z5", name: "Anaeróbico", range: ">90%", color: "#f43f5e", bg: "rgba(244,63,94,0.14)" },
] as const;

function zoneForBpm(bpm: number, maxBpm: number) {
  const pct = (bpm / Math.max(1, maxBpm)) * 100;
  if (pct >= 90) return ZONES[4];
  if (pct >= 80) return ZONES[3];
  if (pct >= 70) return ZONES[2];
  if (pct >= 60) return ZONES[1];
  return ZONES[0];
}

function downsample<T>(items: T[], maxPoints: number): T[] {
  if (items.length <= maxPoints) return items;
  const step = items.length / maxPoints;
  const out: T[] = [];
  for (let i = 0; i < maxPoints; i++) {
    out.push(items[Math.min(items.length - 1, Math.floor(i * step))]);
  }
  return out;
}

function InteractiveLineChart({
  samples,
  maxSessionBpm,
  height = 120,
  divisions = [],
  title,
}: {
  samples: HeartRateSample[];
  maxSessionBpm: number;
  height?: number;
  divisions?: Division[];
  title: string;
}) {
  const [chartWidth, setChartWidth] = useState(0);
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const visible = useMemo(() => downsample(samples, 90), [samples]);
  const startTime = visible[0]?.time ?? 0;
  const endTime = visible[visible.length - 1]?.time ?? 1;
  const totalTime = Math.max(1, endTime - startTime);

  const minBpm = useMemo(() => Math.max(50, Math.min(...visible.map((s) => s.bpm)) - 10), [visible]);
  const maxBpm = useMemo(() => Math.max(maxSessionBpm, ...visible.map((s) => s.bpm), minBpm + 20), [visible, maxSessionBpm, minBpm]);

  const padTop = divisions.length ? 22 : 8;
  const padBottom = 8;
  const plotHeight = Math.max(30, height - padTop - padBottom);

  const points = useMemo(() => {
    if (!chartWidth || visible.length < 2) return [];
    return visible.map((s) => {
      const x = ((s.time - startTime) / totalTime) * chartWidth;
      const y = padTop + plotHeight - ((s.bpm - minBpm) / Math.max(1, maxBpm - minBpm)) * plotHeight;
      return { ...s, x, y };
    });
  }, [chartWidth, visible, startTime, totalTime, padTop, plotHeight, minBpm, maxBpm]);

  const handleTouch = (locationX: number) => {
    if (!points.length || !chartWidth) return;
    const clampedX = Math.max(0, Math.min(chartWidth, locationX));
    let best = 0;
    let bestDist = Infinity;
    for (let i = 0; i < points.length; i++) {
      const d = Math.abs(points[i].x - clampedX);
      if (d < bestDist) {
        bestDist = d;
        best = i;
      }
    }
    setActiveIdx(best);
  };

  const active = activeIdx !== null ? points[activeIdx] : null;
  const activeZone = active ? zoneForBpm(active.bpm, maxSessionBpm) : null;
  const activeDivision = useMemo(() => {
    if (!active || !divisions.length) return null;
    const ratio = (active.time - startTime) / totalTime;
    return divisions.find((d) => ratio >= d.startRatio && ratio <= d.endRatio) ?? null;
  }, [active, divisions, startTime, totalTime]);

  if (samples.length < 2) return null;

  return (
    <View style={{ marginTop: 10 }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 6 }}>
        <Text style={{ color: "#94a3b8", fontSize: 11, fontWeight: "700" }}>{title}</Text>
        {active && activeZone ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: activeZone.bg, paddingHorizontal: 8, paddingVertical: 2, borderRadius: 6 }}>
            <Text style={{ color: activeZone.color, fontSize: 11, fontWeight: "800" }}>
              {active.bpm} BPM · {activeZone.label} · {formatSampleTime(active.time)}
            </Text>
          </View>
        ) : (
          <Text style={{ color: "#64748b", fontSize: 11 }}>
            Toca o desliza · Máx {Math.max(...visible.map((s) => s.bpm))} BPM
          </Text>
        )}
      </View>

      {active && activeDivision ? (
        <Text style={{ color: "#38bdf8", fontSize: 11, fontWeight: "600", marginBottom: 4 }} numberOfLines={1}>
          Ejercicio: {activeDivision.title}
        </Text>
      ) : null}

      <View
        onLayout={(e: LayoutChangeEvent) => setChartWidth(e.nativeEvent.layout.width)}
        onStartShouldSetResponder={() => true}
        onMoveShouldSetResponder={() => true}
        onResponderGrant={(e) => handleTouch(e.nativeEvent.locationX)}
        onResponderMove={(e) => handleTouch(e.nativeEvent.locationX)}
        onResponderRelease={() => setActiveIdx(null)}
        style={{
          height,
          backgroundColor: "#020617",
          borderRadius: 10,
          borderWidth: 1,
          borderColor: "#1e293b",
          overflow: "hidden",
          position: "relative",
        }}
      >
        {/* Líneas discontinuas leves por ejercicio */}
        {chartWidth > 0 &&
          divisions.map((div, idx) => {
            const left = div.startRatio * chartWidth;
            const width = (div.endRatio - div.startRatio) * chartWidth;
            return (
              <React.Fragment key={div.id}>
                {idx > 0 ? (
                  <View
                    pointerEvents="none"
                    style={{
                      position: "absolute",
                      left,
                      top: padTop - 4,
                      bottom: 4,
                      width: 1,
                      borderLeftWidth: 1,
                      borderStyle: "dashed",
                      borderColor: "rgba(148,163,184,0.28)",
                    }}
                  />
                ) : null}
                <Text
                  pointerEvents="none"
                  numberOfLines={1}
                  style={{
                    position: "absolute",
                    left: left + 2,
                    top: 3,
                    width: Math.max(20, width - 4),
                    textAlign: "center",
                    fontSize: 9,
                    color: "#94a3b8",
                    opacity: 0.75,
                  }}
                >
                  {div.shortTitle}
                </Text>
              </React.Fragment>
            );
          })}

        {/* Relleno sutil bajo la curva + segmentos continuos */}
        {points.map((pt, idx) => {
          const barHeight = Math.max(2, height - padBottom - pt.y);
          const colW = Math.max(2, chartWidth / Math.max(1, points.length));
          const next = points[idx + 1];
          return (
            <React.Fragment key={`${pt.time}-${idx}`}>
              <View
                pointerEvents="none"
                style={{
                  position: "absolute",
                  left: pt.x - colW / 2,
                  bottom: padBottom,
                  width: colW + 0.5,
                  height: barHeight,
                  backgroundColor: "rgba(244,63,94,0.14)",
                }}
              />
              {next ? (() => {
                const dx = next.x - pt.x;
                const dy = next.y - pt.y;
                const len = Math.sqrt(dx * dx + dy * dy);
                const angle = Math.atan2(dy, dx);
                const midX = (pt.x + next.x) / 2;
                const midY = (pt.y + next.y) / 2;
                return (
                  <View
                    pointerEvents="none"
                    style={{
                      position: "absolute",
                      left: midX - len / 2,
                      top: midY - 1.25,
                      width: len,
                      height: 2.5,
                      backgroundColor: "#f43f5e",
                      borderRadius: 2,
                      transform: [{ rotate: `${angle}rad` }],
                    }}
                  />
                );
              })() : null}
            </React.Fragment>
          );
        })}

        {/* Línea guía azul discontinua + punto activo */}
        {active ? (
          <>
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: active.x,
                top: padTop - 4,
                bottom: 4,
                width: 1,
                borderLeftWidth: 1.5,
                borderStyle: "dashed",
                borderColor: "#38bdf8",
              }}
            />
            <View
              pointerEvents="none"
              style={{
                position: "absolute",
                left: active.x - 5,
                top: active.y - 5,
                width: 10,
                height: 10,
                borderRadius: 5,
                backgroundColor: "#ffffff",
                borderWidth: 2.5,
                borderColor: "#f43f5e",
              }}
            />
          </>
        ) : null}
      </View>
    </View>
  );
}

function ExerciseCard({
  block,
  index,
  samples,
  maxSessionBpm,
}: {
  block: ExerciseMetric;
  index: number;
  samples: HeartRateSample[];
  maxSessionBpm: number;
}) {
  const [showZones, setShowZones] = useState(false);

  const zoneSeconds = useMemo(() => {
    const acc: Record<string, number> = { z1: 0, z2: 0, z3: 0, z4: 0, z5: 0 };
    for (let i = 1; i < samples.length; i++) {
      const dt = samples[i].time - samples[i - 1].time;
      if (dt <= 0 || dt > 60) continue;
      const z = zoneForBpm(samples[i - 1].bpm, maxSessionBpm);
      acc[z.key] += dt;
    }
    return acc;
  }, [samples, maxSessionBpm]);

  const totalZoneSecs = Object.values(zoneSeconds).reduce((a, b) => a + b, 0);
  const hasCurve = samples.length >= 2;

  return (
    <View style={{ backgroundColor: "#0d1625", borderColor: "#1e293b", borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 12 }}>
      <View style={{ flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 10 }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: "#f8fafc", fontWeight: "800", fontSize: 15 }}>
            {index + 1}. {attemptLabel(block)}
          </Text>
          <Text selectable style={{ color: "#64748b", fontSize: 11, marginTop: 4 }}>
            ID: {block.id}{block.elapsedSeconds !== undefined ? ` · ${block.elapsedSeconds} s` : ""}
          </Text>
          {block.sampleCount > 0 ? (
            <Text style={{ color: "#fda4af", marginTop: 6, fontSize: 12 }}>
              Media {Math.round(block.avgBpm)} BPM · Máxima {block.maxBpm} BPM · {block.sampleCount} muestras
            </Text>
          ) : (
            <Text style={{ color: "#94a3b8", marginTop: 6, fontSize: 12 }}>Sin pulsaciones registradas para este ejercicio.</Text>
          )}
        </View>

        {hasCurve ? (
          <TouchableOpacity
            onPress={() => setShowZones((v) => !v)}
            accessibilityLabel={showZones ? "Mostrar curva de pulsaciones" : "Mostrar tiempo por zonas"}
            style={{
              width: 32,
              height: 32,
              borderRadius: 10,
              borderWidth: 1,
              borderColor: showZones ? "#38bdf8" : "#334155",
              backgroundColor: "#020617",
              alignItems: "center",
              justifyContent: "center",
            }}
          >
            <Ionicons name={showZones ? "remove" : "add"} size={18} color={showZones ? "#38bdf8" : "#cbd5e1"} />
          </TouchableOpacity>
        ) : null}
      </View>

      {hasCurve && !showZones ? (
        <InteractiveLineChart
          samples={samples}
          maxSessionBpm={maxSessionBpm}
          height={92}
          title="Pulsaciones del ejercicio"
        />
      ) : null}

      {hasCurve && showZones ? (
        <View style={{ marginTop: 12 }}>
          <Text style={{ color: "#94a3b8", fontSize: 11, fontWeight: "700", marginBottom: 8 }}>
            Tiempo en cada zona cardíaca
          </Text>
          <View style={{ flexDirection: "row", gap: 6 }}>
            {ZONES.map((z) => {
              const secs = zoneSeconds[z.key] || 0;
              const pct = totalZoneSecs > 0 ? Math.round((secs / totalZoneSecs) * 100) : 0;
              return (
                <View
                  key={z.key}
                  style={{
                    flex: 1,
                    backgroundColor: z.bg,
                    borderColor: z.color,
                    borderWidth: 1,
                    borderRadius: 10,
                    paddingVertical: 8,
                    paddingHorizontal: 4,
                    alignItems: "center",
                  }}
                >
                  <Text style={{ color: z.color, fontWeight: "800", fontSize: 11 }}>{z.label}</Text>
                  <Text style={{ color: "#94a3b8", fontSize: 9, marginBottom: 4 }}>{z.range}</Text>
                  <Text style={{ color: "#f8fafc", fontWeight: "800", fontSize: 11 }}>{formatSampleTime(secs)}</Text>
                  <Text style={{ color: "#cbd5e1", fontSize: 9, marginTop: 2 }}>{pct}%</Text>
                </View>
              );
            })}
          </View>
        </View>
      ) : null}

      {!hasCurve && block.sampleCount > 0 ? (
        <Text style={{ color: "#94a3b8", fontSize: 12, marginTop: 8 }}>
          El resumen está disponible, pero no se guardó una curva por ejercicio en esta sesión.
        </Text>
      ) : null}
    </View>
  );
}

export default function TrainingHeartRateDetail({ session, onClose }: { session: Session | null; onClose: () => void }) {
  const maxSessionBpm = useMemo(() => {
    const fromSeries = session?.bpmSeries?.length ? Math.max(...session.bpmSeries.map((s) => s.bpm)) : 0;
    return Math.max(session?.maxHeartRateBpm || 0, fromSeries, 185);
  }, [session]);

  const divisions = useMemo<Division[]>(() => {
    const blocks = session?.blockMetrics;
    if (!blocks?.length) return [];
    const total = blocks.reduce((sum, b) => sum + Math.max(1, b.elapsedSeconds || 60), 0) || 1;
    let acc = 0;
    return blocks.map((b, i) => {
      const dur = Math.max(1, b.elapsedSeconds || 60);
      const startRatio = acc / total;
      acc += dur;
      const endRatio = Math.min(1, acc / total);
      const title = b.title || `Ejercicio ${i + 1}`;
      const shortTitle = title.length > 14 ? `${title.slice(0, 12)}…` : title;
      return { id: b.id || `b-${i}`, title, shortTitle, startRatio, endRatio };
    });
  }, [session?.blockMetrics]);

  return (
    <Modal visible={session !== null} animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: "#06090f" }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12, padding: 16, borderBottomWidth: 1, borderBottomColor: "#1e293b" }}>
          <CloseButton onPress={onClose} />
          <View style={{ flex: 1 }}>
            <Text accessibilityRole="header" style={{ color: "white", fontWeight: "800", fontSize: 18 }}>
              Pulsaciones por ejercicio
            </Text>
            <Text style={{ color: "#94a3b8", marginTop: 4 }}>
              {session?.title} · {session?.date ? new Date(session.date).toLocaleDateString("es-ES") : ""}
            </Text>
          </View>
        </View>

        <ScrollView contentContainerStyle={{ padding: 16, paddingBottom: 32 }}>
          {(session?.bpmSeries?.length ?? 0) >= 2 ? (
            <View style={{ backgroundColor: "#0d1625", borderColor: "#1e293b", borderWidth: 1, borderRadius: 14, padding: 14, marginBottom: 16 }}>
              <InteractiveLineChart
                samples={session?.bpmSeries || []}
                maxSessionBpm={maxSessionBpm}
                height={138}
                divisions={divisions}
                title="Curva Continua de Pulsaciones"
              />
            </View>
          ) : null}

          <Text style={{ color: "#94a3b8", marginBottom: 14, lineHeight: 19 }}>
            Toca o desliza sobre cualquier gráfica para ver los BPM exactos. Pulsa + en cada ejercicio para ver el tiempo en cada zona cardíaca.
          </Text>

          {!session?.blockMetrics?.length && (
            <Text style={{ color: "#cbd5e1" }}>Este entrenamiento no tiene pulsaciones guardadas por ejercicio.</Text>
          )}

          {session?.blockMetrics?.map((block, index) => (
            <ExerciseCard
              key={`${block.id}-${index}`}
              block={block}
              index={index}
              samples={samplesForExercise(session.bpmSeries, block.id)}
              maxSessionBpm={maxSessionBpm}
            />
          ))}
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
