import React, { useMemo, useState } from "react";
import { ActivityIndicator, Text, TextInput, TouchableOpacity, View } from "react-native";
import { validatePlanForPublishing } from "./ai-workout";
import type {
  AIPlannedExercise,
  AITrainingPlanRecord,
  TabataConfig,
  BasicTabataKey,
} from "./ai-workout";
import { generateWorkoutPlanFromApi, updateAITrainingPlanInApi } from "./api";

interface Props {
  athleteId: string;
  objective: string;
}

interface NumberFieldProps {
  label: string;
  value: number;
  minimum: number;
  maximum: number;
  onChange: (value: number) => void;
}

function NumberField({ label, value, minimum, maximum, onChange }: NumberFieldProps) {
  const [text, setText] = useState(String(value));

  return (
    <View style={{ width: "48%", marginTop: 8 }}>
      <Text style={{ color: "#9bb0c4", fontSize: 10, fontWeight: "700", marginBottom: 4 }}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        value={text}
        onChangeText={setText}
        onEndEditing={(event) => {
          const nextValue = Number(event.nativeEvent.text);
          if (Number.isInteger(nextValue)) {
            onChange(nextValue);
            setText(String(nextValue));
          } else {
            setText(String(value));
          }
        }}
        keyboardType="number-pad"
        selectTextOnFocus
        style={{
          backgroundColor: "#07111f",
          borderWidth: 1,
          borderColor: value < minimum || value > maximum ? "#ef4444" : "#26374a",
          borderRadius: 8,
          color: "#f2f7fb",
          paddingHorizontal: 9,
          paddingVertical: 8,
          fontSize: 13,
        }}
      />
    </View>
  );
}

const timerFields: Array<{
  key: BasicTabataKey;
  label: string;
  minimum: number;
  maximum: number;
}> = [
  { key: "workSeconds", label: "Trabajo (seg)", minimum: 5, maximum: 300 },
  { key: "rounds", label: "Vueltas", minimum: 1, maximum: 99 },
  { key: "roundRestSeconds", label: "Descanso/vuelta (seg)", minimum: 0, maximum: 300 },
  { key: "exerciseRestSeconds", label: "Descanso/ejercicio (seg)", minimum: 0, maximum: 300 },
  { key: "preparationSeconds", label: "Preparación (seg)", minimum: 0, maximum: 60 },
];

export default function AIWorkoutReview({ athleteId, objective }: Props) {
  const [record, setRecord] = useState<AITrainingPlanRecord | null>(null);
  const [generating, setGenerating] = useState(false);
  const [publishing, setPublishing] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const validationErrors = useMemo(
    () => record ? validatePlanForPublishing(record.plan) : [],
    [record]
  );

  const generate = async () => {
    if (!athleteId) {
      setError("Selecciona un atleta antes de generar el plan.");
      return;
    }
    setError("");
    setMessage("");
    setGenerating(true);
    try {
      const response = await generateWorkoutPlanFromApi(athleteId, objective);
      setRecord(response.data);
      setMessage("Borrador generado. Revisa y ajusta los parámetros de cada ejercicio antes de publicarlo.");
    } catch (value) {
      setError(value instanceof Error ? value.message : "No se pudo generar el plan.");
    } finally {
      setGenerating(false);
    }
  };

  const updateExercise = (
    sessionIndex: number,
    blockIndex: number,
    exerciseIndex: number,
    timerKey: BasicTabataKey,
    value: number
  ) => {
    setRecord((current) => {
      if (!current) return current;
      const sessions = current.plan.sessions.map((session, currentSessionIndex) => {
        if (currentSessionIndex !== sessionIndex) return session;
        return {
          ...session,
          blocks: session.blocks?.map((block, currentBlockIndex) => {
            if (currentBlockIndex !== blockIndex) return block;
            return {
              ...block,
              exercises: block.exercises.map((exercise, currentExerciseIndex) =>
                currentExerciseIndex === exerciseIndex
                  ? {
                      ...exercise,
                      timer: { ...exercise.timer, [timerKey]: value } as TabataConfig,
                    }
                  : exercise
              ),
            };
          }),
        };
      });
      return { ...current, plan: { ...current.plan, sessions } };
    });
  };

  const updateBlockRepetitions = (sessionIndex: number, blockIndex: number, value: number) => {
    setRecord((current) => {
      if (!current) return current;
      const sessions = current.plan.sessions.map((session, currentSessionIndex) =>
        currentSessionIndex !== sessionIndex
          ? session
          : {
              ...session,
              blocks: session.blocks?.map((block, currentBlockIndex) =>
                currentBlockIndex === blockIndex ? { ...block, repetitions: value } : block
              ),
            }
      );
      return { ...current, plan: { ...current.plan, sessions } };
    });
  };

  const publish = async () => {
    if (!record || validationErrors.length > 0) return;
    setError("");
    setMessage("");
    setPublishing(true);
    try {
      let currentRecord = await updateAITrainingPlanInApi({
        athleteId,
        planId: record.id,
        plan: record.plan,
      });
      setRecord(currentRecord.data);

      while (currentRecord.data.status !== "PUBLISHED") {
        const nextStatus = currentRecord.data.status === "DRAFT"
          ? "IN_REVIEW"
          : currentRecord.data.status === "IN_REVIEW"
            ? "APPROVED"
            : currentRecord.data.status === "APPROVED"
              ? "PUBLISHED"
              : null;
        if (!nextStatus) throw new Error(`No se puede publicar un plan en estado ${currentRecord.data.status}.`);
        currentRecord = await updateAITrainingPlanInApi({
          athleteId,
          planId: record.id,
          status: nextStatus,
        });
        setRecord(currentRecord.data);
      }
      setMessage("Entrenamiento publicado al atleta con los bloques y ajustes Tabata revisados.");
    } catch (value) {
      setError(value instanceof Error ? value.message : "No se pudo publicar el plan.");
    } finally {
      setPublishing(false);
    }
  };

  const updateable = record && (record.status === "DRAFT" || record.status === "IN_REVIEW");

  return (
    <View>
      <TouchableOpacity
        style={{ backgroundColor: "#a6e22e", borderRadius: 10, padding: 12, alignItems: "center", marginTop: 12 }}
        onPress={generate}
        disabled={generating || publishing}
      >
        {generating ? <ActivityIndicator color="#07111f" /> : <Text style={{ color: "#07111f", fontWeight: "900" }}>Generar borrador para revisar</Text>}
      </TouchableOpacity>

      {!!message && <Text accessibilityRole="text" style={{ color: "#4ade80", fontSize: 12, marginTop: 10 }}>{message}</Text>}
      {!!error && <Text accessibilityRole="alert" style={{ color: "#fda4af", fontSize: 12, marginTop: 10 }}>{error}</Text>}

      {record && (
        <View style={{ marginTop: 14 }}>
          <Text style={{ color: "#a6e22e", fontWeight: "900", fontSize: 14 }}>
            {record.objective} · {record.status}
          </Text>
          <Text style={{ color: "#9bb0c4", fontSize: 11, marginTop: 3 }}>
            Semana {record.week_start} · revisa todos los tiempos y vueltas antes de publicar.
          </Text>

          {record.plan.sessions.map((session, sessionIndex) => (
            <View key={`${session.date}-${sessionIndex}`} style={{ backgroundColor: "#0b1726", borderRadius: 12, padding: 11, marginTop: 10 }}>
              <Text style={{ color: "#f2f7fb", fontWeight: "800", fontSize: 13 }}>
                {session.date} · {session.title}
              </Text>
              <Text style={{ color: "#9bb0c4", fontSize: 11, marginTop: 3 }}>{session.objective}</Text>

              {(session.blocks || []).map((block, blockIndex) => (
                <View key={`${block.name}-${blockIndex}`} style={{ borderTopWidth: 1, borderTopColor: "#26374a", marginTop: 10, paddingTop: 9 }}>
                  <Text style={{ color: "#7dd3fc", fontWeight: "800", fontSize: 12 }}>{block.name}</Text>
                  {!!block.instructions?.trim() && (
                    <Text style={{ color: "#cbd5e1", fontSize: 11, lineHeight: 17, marginTop: 5 }}>{block.instructions}</Text>
                  )}
                  <NumberField
                    label="Repeticiones del bloque"
                    value={block.repetitions ?? 0}
                    minimum={1}
                    maximum={20}
                    onChange={(value) => updateBlockRepetitions(sessionIndex, blockIndex, value)}
                  />
                  {block.exercises.map((exercise: AIPlannedExercise, exerciseIndex) => (
                    <View key={`${exercise.name}-${exerciseIndex}`} style={{ backgroundColor: "#101f32", borderRadius: 10, padding: 9, marginTop: 9 }}>
                      <Text style={{ color: "#fff", fontWeight: "700", fontSize: 12 }}>{exercise.name}</Text>
                      <Text style={{ color: "#7dd3fc", fontSize: 10, fontWeight: "700", marginTop: 4 }}>Objetivo · {exercise.objective}</Text>
                      <Text style={{ color: "#9bb0c4", fontSize: 11, lineHeight: 16, marginTop: 3 }}>{exercise.instructions}</Text>
                      {!!exercise.coachingCues?.length && (
                        <Text style={{ color: "#cbd5e1", fontSize: 10, lineHeight: 15, marginTop: 4 }}>Claves del entrenador · {exercise.coachingCues.join(" · ")}</Text>
                      )}
                      <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>
                        {timerFields.map((field) => (
                          <NumberField
                            key={field.key}
                            label={field.label}
                            value={exercise.timer?.[field.key] ?? 0}
                            minimum={field.minimum}
                            maximum={field.maximum}
                            onChange={(value) => updateExercise(sessionIndex, blockIndex, exerciseIndex, field.key, value)}
                          />
                        ))}
                      </View>
                    </View>
                  ))}
                </View>
              ))}
              {!!session.recoveryNotes?.length && (
                <Text style={{ color: "#7dd3fc", fontSize: 10, lineHeight: 15, marginTop: 8 }}>Recuperación · {session.recoveryNotes.join(" · ")}</Text>
              )}
            </View>
          ))}

          {!!record.plan.coachNotes?.length && (
            <View style={{ backgroundColor: "#101f32", borderRadius: 10, padding: 10, marginTop: 12 }}>
              <Text style={{ color: "#7dd3fc", fontSize: 11, fontWeight: "800" }}>Notas para el entrenador</Text>
              {record.plan.coachNotes.map((note, index) => (
                <Text key={`${index}-${note}`} style={{ color: "#cbd5e1", fontSize: 11, lineHeight: 16, marginTop: 4 }}>• {note}</Text>
              ))}
            </View>
          )}

          {validationErrors.length > 0 && (
            <View style={{ backgroundColor: "#3b1620", borderRadius: 10, padding: 10, marginTop: 12 }}>
              <Text style={{ color: "#fecaca", fontSize: 12, fontWeight: "800" }}>Completa estos datos antes de enviar:</Text>
              {validationErrors.slice(0, 8).map((validationError) => (
                <Text key={validationError} style={{ color: "#fecaca", fontSize: 11, marginTop: 4 }}>• {validationError}</Text>
              ))}
              {validationErrors.length > 8 && (
                <Text style={{ color: "#fecaca", fontSize: 11, marginTop: 4 }}>• y {validationErrors.length - 8} datos más.</Text>
              )}
            </View>
          )}

          <TouchableOpacity
            style={{
              backgroundColor: "#0369a1",
              borderRadius: 10,
              padding: 12,
              alignItems: "center",
              marginTop: 12,
              opacity: !updateable || validationErrors.length > 0 || publishing ? 0.5 : 1,
            }}
            onPress={publish}
            disabled={!updateable || validationErrors.length > 0 || publishing}
          >
            {publishing ? <ActivityIndicator color="#fff" /> : (
              <Text style={{ color: "#fff", fontWeight: "900" }}>
                {record.status === "PUBLISHED" ? "Publicado al atleta" : "Guardar revisión y publicar al atleta"}
              </Text>
            )}
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}
