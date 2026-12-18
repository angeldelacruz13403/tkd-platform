import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Alert,
  Modal,
  useWindowDimensions,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SafeAreaView } from 'react-native-safe-area-context';
import SynchronizedTabata from './SynchronizedTabata';
import type { SynchronizedTabata as SharedSnapshot } from './synchronized-tabata';
import type { ScheduledTrainingBlock, TabataConfig, BasicTabataKey } from "./ai-workout";
import { isCompleteTabataConfig, totalTabataSeconds } from './ai-workout';
import useTabataRoundSound from "./useTabataRoundSound";
import AdvancedTabata from './AdvancedTabata';
import { defaultAdvancedTabata, validateAdvancedTabata } from './advanced-tabata';
import type { AdvancedTabataConfig } from './advanced-tabata';

type TabataPhase = "ready" | "preparation" | "work" | "round-rest" | "exercise-rest" | "complete";

const DEFAULT_CONFIG: TabataConfig = {
  workSeconds: 20,
  rounds: 8,
  blocks: 1,
  roundRestSeconds: 10,
  exerciseRestSeconds: 30,
  preparationSeconds: 0,
};
const NO_BLOCKS: ScheduledTrainingBlock[] = [];

const TABATA_PRESETS: Array<{
  id: string;
  name: string;
  badge: string;
  config: TabataConfig;
}> = [
    {
      id: "sparring-wt",
      name: "Sparring WT",
      badge: "3×2 min",
      config: {
        workSeconds: 120,
        rounds: 3,
        blocks: 1,
        roundRestSeconds: 60,
        exerciseRestSeconds: 60,
        preparationSeconds: 5,
      },
    },
    {
      id: "anaerobico",
      name: "Anaeróbico",
      badge: "8×20s",
      config: {
        workSeconds: 20,
        rounds: 8,
        blocks: 1,
        roundRestSeconds: 10,
        exerciseRestSeconds: 30,
        preparationSeconds: 5,
      },
    },
    {
      id: "poomsae",
      name: "Poomsae",
      badge: "5×45s",
      config: {
        workSeconds: 45,
        rounds: 5,
        blocks: 1,
        roundRestSeconds: 15,
        exerciseRestSeconds: 30,
        preparationSeconds: 5,
      },
    },
  ];

const SETTINGS: Array<{
  key: BasicTabataKey;
  label: string;
  min: number;
  max: number;
  step: number;
}> = [
    { key: "workSeconds", label: "Trabajo", min: 5, max: 300, step: 5 },
    { key: "rounds", label: "Rondas", min: 1, max: 99, step: 1 },
    { key: "blocks", label: "Bloques", min: 1, max: 50, step: 1 },
    { key: "roundRestSeconds", label: "Descanso", min: 0, max: 300, step: 5 },
    { key: "exerciseRestSeconds", label: "Entre bloques", min: 0, max: 300, step: 5 },
    { key: "preparationSeconds", label: "Preparación", min: 0, max: 60, step: 5 },
  ];

const formatTime = (seconds: number) =>
  `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;

function configForBlock(block?: ScheduledTrainingBlock): TabataConfig {
  const config = { ...DEFAULT_CONFIG, ...(block?.tabata?.advanced !== undefined ? { advanced: block.tabata.advanced } : {}) };
  for (const setting of SETTINGS) {
    const value = block?.tabata?.[setting.key];
    if (typeof value === "number" && Number.isInteger(value) && value >= setting.min && value <= setting.max) {
      config[setting.key] = value;
    }
  }
  return config;
}

function phaseDuration(phase: TabataPhase, config: TabataConfig) {
  if (phase === "preparation") return config.preparationSeconds;
  if (phase === "work") return config.workSeconds;
  if (phase === "round-rest") return config.roundRestSeconds;
  if (phase === "exercise-rest") return config.exerciseRestSeconds;
  return 0;
}

export default function WorkoutSessionScreen({
  visible,
  title,
  modeLabel,
  currentBpm,
  heartRateConnected,
  elapsedSeconds,
  blocks = NO_BLOCKS,
  scheduled = false,
  scheduledBlockIndex = 0,
  scheduledBlockCompleted = false,
  scheduledAwaitingBlock = false,
  scheduledAttemptId,
  synchronizedTabata,
  advancedRequest,
  sessionId,
  onSelectBlock,
  onAddExtraBlock,
  onClose,
  onFinish,
  onFinishBlock,
  finishing = false,
}: {
  visible: boolean;
  title: string;
  modeLabel: string;
  currentBpm: number;
  heartRateConnected: boolean;
  elapsedSeconds: number;
  blocks?: ScheduledTrainingBlock[];
  scheduled?: boolean;
  scheduledBlockIndex?: number;
  scheduledBlockCompleted?: boolean;
  scheduledAwaitingBlock?: boolean;
  scheduledAttemptId?: string;
  synchronizedTabata?: SharedSnapshot;
  advancedRequest?: { config: AdvancedTabataConfig; requestId: number; onComplete?: () => void } | null;
  sessionId?: string;
  onSelectBlock?: (index: number) => void;
  onAddExtraBlock?: () => void;
  onClose: () => void;
  onFinish?: (extraBlockNames?: Record<string, string>) => void;
  onFinishBlock?: () => void;
  finishing?: boolean;
}) {
  const playRoundEnd = useTabataRoundSound();
  const { width, height } = useWindowDimensions();
  const compact = width < 380 || height < 600;
  const [sharedStart, setSharedStart] = useState<{ id: number; config: TabataConfig }>();
  const scrollRef = useRef<React.ComponentRef<typeof ScrollView>>(null);
  const advancedCompleteRef = useRef<(() => void) | undefined>(undefined);
  const [selectedBlockIndex, setSelectedBlockIndex] = useState(0);
  const [advancedVisible, setAdvancedVisible] = useState(false);
  const [advancedActive, setAdvancedActive] = useState<AdvancedTabataConfig | null>(null);
  const [advancedRun, setAdvancedRun] = useState(0);
  const [config, setConfig] = useState<TabataConfig>(() => configForBlock(blocks[0]));
  const [phase, setPhase] = useState<TabataPhase>("ready");
  const [currentRound, setCurrentRound] = useState(1);
  const [currentBlock, setCurrentBlock] = useState(1);
  const [remainingSeconds, setRemainingSeconds] = useState(config.workSeconds);
  const [isRunning, setIsRunning] = useState(false);
  const [isAdvancingBlock, setIsAdvancingBlock] = useState(false);
  const [extraNamesModalVisible, setExtraNamesModalVisible] = useState(false);
  const [extraBlockNames, setExtraBlockNames] = useState<Record<string, string>>({});
  const extraBlocks = useMemo(() => blocks.filter((block) => block.id.startsWith("extra-")), [blocks]);
  const deadlineRef = useRef<number | null>(null);
  const roundRef = useRef(1);
  const blockRef = useRef(1);
  const phaseRef = useRef<TabataPhase>("ready");
  const configRef = useRef(config);
  const selectedBlock = blocks[selectedBlockIndex];
  const progressBlockIndex = useMemo(() => {
    if (!scheduled || blocks.length === 0) return selectedBlockIndex;
    return Math.max(0, Math.min(blocks.length - 1, scheduledBlockIndex));
  }, [blocks.length, scheduled, scheduledBlockIndex, selectedBlockIndex]);
  const progressBlock = blocks[progressBlockIndex];

  configRef.current = config;
  roundRef.current = currentRound;
  blockRef.current = currentBlock;
  phaseRef.current = phase;

  const sessionKey = useMemo(
    () => `${sessionId ?? ''}:${title}:${blocks.filter((block) => !block.id.startsWith("extra-")).map((block) => block.id).join(",")}`,
    [sessionId, title, blocks],
  );

  useEffect(() => {
    setAdvancedActive(null); setSharedStart(undefined);
    advancedCompleteRef.current = undefined;
    setAdvancedVisible(false);
    setIsAdvancingBlock(false);
    setSelectedBlockIndex(0);
    const initialConfig = configForBlock(blocks[0]);
    setConfig(initialConfig);
    setPhase("ready");
    setCurrentRound(1);
    setCurrentBlock(1);
    roundRef.current = 1;
    blockRef.current = 1;
    setRemainingSeconds(initialConfig.workSeconds);
    setIsRunning(false);
    deadlineRef.current = null;
  }, [sessionKey]);

  useEffect(() => {
    setAdvancedActive(null); setSharedStart(undefined);
    advancedCompleteRef.current = undefined;
    setAdvancedVisible(false);
    if (!selectedBlock) return;
    const nextConfig = configForBlock(selectedBlock);
    setConfig(nextConfig);
    configRef.current = nextConfig;
    setPhase("ready");
    phaseRef.current = "ready";
    setCurrentRound(1);
    setCurrentBlock(1);
    roundRef.current = 1;
    blockRef.current = 1;
    setRemainingSeconds(nextConfig.workSeconds);
    setIsRunning(false);
    deadlineRef.current = null;
  }, [selectedBlock?.id, scheduledAttemptId]);

  useEffect(() => {
    if (!advancedRequest) return;
    advancedCompleteRef.current = advancedRequest.onComplete;
    if (scheduled && sessionId) {
      const values = { ...configRef.current, advanced: advancedRequest.config };
      setConfig(values); setSharedStart({ id: advancedRequest.requestId, config: values });
    } else { setAdvancedActive(advancedRequest.config); setAdvancedRun((current) => current + 1); }
    setAdvancedVisible(false);
    setIsRunning(false);
    deadlineRef.current = null;
  }, [advancedRequest]);

  useEffect(() => {
    if (advancedActive) scrollRef.current?.scrollTo({ y: 0, animated: true });
  }, [advancedActive, advancedRun]);

  const prevScheduledBlockCompletedRef = useRef(false);
  useEffect(() => {
    if (scheduledAwaitingBlock || scheduledBlockCompleted) setAdvancedActive(null);
    setIsAdvancingBlock(false);
    // Sonido al completar bloque recibido desde el servidor: el Tabata sincronizado
    // queda deshabilitado (disabled=true) y no puede emitir el aviso acústico él solo.
    if (scheduledBlockCompleted && !prevScheduledBlockCompletedRef.current) {
      playRoundEnd();
    }
    prevScheduledBlockCompletedRef.current = scheduledBlockCompleted;
  }, [scheduledAttemptId, scheduledBlockCompleted, scheduledAwaitingBlock, playRoundEnd]);

  useEffect(() => {
    if (scheduled) setSelectedBlockIndex(scheduledBlockIndex);
  }, [scheduled, scheduledBlockIndex]);

  useEffect(() => {
    if (!isRunning) return;
    const interval = setInterval(() => {
      const deadline = deadlineRef.current;
      if (deadline === null) return;
      const secondsLeft = Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      setRemainingSeconds(secondsLeft);
      if (secondsLeft > 0) return;
      playRoundEnd();

      const currentConfig = configRef.current;
      const currentPhase = phaseRef.current;
      const round = roundRef.current;
      const blockNum = blockRef.current;
      const totalBlocks = currentConfig.blocks ?? 1;
      let nextPhase: TabataPhase = currentPhase;
      let nextRound = round;
      let nextBlockNum = blockNum;

      if (currentPhase === "preparation") {
        nextPhase = "work";
      } else if (currentPhase === "work" && round < currentConfig.rounds) {
        if (currentConfig.roundRestSeconds > 0) nextPhase = "round-rest";
        else {
          nextPhase = "work";
          nextRound += 1;
        }
      } else if (currentPhase === "round-rest") {
        nextPhase = "work";
        nextRound += 1;
      } else if (currentPhase === "work" && round >= currentConfig.rounds) {
        if (blockNum < totalBlocks) {
          if (currentConfig.exerciseRestSeconds > 0) {
            nextPhase = "exercise-rest";
          } else {
            nextPhase = "work";
            nextBlockNum += 1;
            nextRound = 1;
          }
        } else {
          deadlineRef.current = null;
          setIsRunning(false);
          setPhase("complete");
          phaseRef.current = "complete";
          setRemainingSeconds(0);
          return;
        }
      } else if (currentPhase === "exercise-rest") {
        if (blockNum < totalBlocks) {
          nextPhase = "work";
          nextBlockNum += 1;
          nextRound = 1;
        } else {
          deadlineRef.current = null;
          setIsRunning(false);
          setPhase("complete");
          phaseRef.current = "complete";
          setRemainingSeconds(0);
          return;
        }
      }

      const nextDuration = phaseDuration(nextPhase, currentConfig);
      setPhase(nextPhase);
      phaseRef.current = nextPhase;
      setCurrentRound(nextRound);
      roundRef.current = nextRound;
      setCurrentBlock(nextBlockNum);
      blockRef.current = nextBlockNum;
      setRemainingSeconds(nextDuration);
      deadlineRef.current = Date.now() + nextDuration * 1000;
    }, 200);
    return () => clearInterval(interval);
  }, [isRunning, playRoundEnd]);

  const startTimer = () => {
    if (config.advanced !== undefined) {
      const error = validateAdvancedTabata(config.advanced) || (selectedBlock?.tabata?.advanced !== undefined && !isCompleteTabataConfig(selectedBlock.tabata) ? 'Completa los cinco parámetros básicos obligatorios y los bloques (1–50).' : null);
      if (error) Alert.alert('Tabata avanzado inválido', error);
      else {
        advancedCompleteRef.current = undefined;
        setAdvancedActive(config.advanced);
        setAdvancedRun((current) => current + 1);
      }
      return;
    }
    const nextPhase: TabataPhase = config.preparationSeconds > 0 ? "preparation" : "work";
    const duration = phaseDuration(nextPhase, config);
    setPhase(nextPhase);
    setCurrentRound(1);
    setCurrentBlock(1);
    roundRef.current = 1;
    blockRef.current = 1;
    phaseRef.current = nextPhase;
    setRemainingSeconds(duration);
    deadlineRef.current = Date.now() + duration * 1000;
    setIsRunning(true);
  };

  const resetTimer = () => {
    setAdvancedActive(null);
    setIsRunning(false);
    deadlineRef.current = null;
    setPhase("ready");
    phaseRef.current = "ready";
    setCurrentRound(1);
    setCurrentBlock(1);
    roundRef.current = 1;
    blockRef.current = 1;
    setRemainingSeconds(config.workSeconds);
  };

  const finishScheduledBlock = () => {
    if (
      !scheduled ||
      !progressBlock ||
      !onFinishBlock ||
      scheduledBlockCompleted ||
      isAdvancingBlock
    ) return;

    setIsAdvancingBlock(true);
    setAdvancedActive(null);
    playRoundEnd();
    onFinishBlock();

    deadlineRef.current = null;
    setIsRunning(false);
    setAdvancedVisible(false);
    setPhase("complete");
    phaseRef.current = "complete";
    setRemainingSeconds(0);
  };

  const pauseTimer = () => {
    if (deadlineRef.current !== null) {
      setRemainingSeconds(Math.max(0, Math.ceil((deadlineRef.current - Date.now()) / 1000)));
    }
    deadlineRef.current = null;
    setIsRunning(false);
  };

  const resumeTimer = () => {
    if (phase === "ready" || phase === "complete") {
      startTimer();
      return;
    }
    deadlineRef.current = Date.now() + remainingSeconds * 1000;
    setIsRunning(true);
  };

  const updateSetting = (key: BasicTabataKey, amount: number) => {
    setConfig((current) => {
      const setting = SETTINGS.find((item) => item.key === key);
      if (!setting) return current;
      const currentVal = current[key] ?? (key === "blocks" ? 1 : 0);
      const value = Math.max(setting.min, Math.min(setting.max, currentVal + amount));
      const next = { ...current, [key]: value };
      configRef.current = next;
      if (key === "workSeconds" && phaseRef.current === "ready") setRemainingSeconds(value);
      return next;
    });
  };

  const phaseLabel = phase === "preparation"
    ? "PREPARACIÓN"
    : phase === "work"
      ? "TRABAJO"
      : phase === "round-rest"
        ? "DESCANSO"
        : phase === "exercise-rest"
          ? (config.blocks && config.blocks > 1 ? "DESCANSO ENTRE BLOQUES" : "DESCANSO ENTRE EJERCICIOS")
          : phase === "complete"
            ? "TEMPORIZADOR TERMINADO"
            : "LISTO";

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}
    >
      <SafeAreaView style={{ flex: 1, backgroundColor: "#06090f" }}>
        <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 20, paddingVertical: 12 }}>
          <View style={{ flex: 1, paddingRight: 12 }}>
            <Text style={{ color: "#4ade80", fontSize: 11, fontWeight: "800", letterSpacing: 1 }}>
              ENTRENAMIENTO EN CURSO
            </Text>
            <Text numberOfLines={1} style={{ color: "#fff", fontSize: 18, fontWeight: "800", marginTop: 3 }}>
              {title}
            </Text>
          </View>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Cerrar ventana de entrenamiento"
            accessibilityHint="Oculta la ventana sin finalizar el entrenamiento"
            onPress={onClose}
            style={{ padding: 10, minWidth: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 12, backgroundColor: "#172033" }}
          >
            <Ionicons name="close" size={24} color="#e2e8f0" />
          </TouchableOpacity>
        </View>

        <ScrollView ref={scrollRef} contentContainerStyle={{ padding: compact ? 10 : 18, paddingBottom: 32, width: '100%', maxWidth: 1000, alignSelf: 'center' }} showsVerticalScrollIndicator={false}>
          <View style={{ alignItems: "center", backgroundColor: "#101827", borderRadius: 24, borderWidth: 1, borderColor: heartRateConnected ? "#22c55e70" : "#334155", paddingVertical: 24, marginBottom: 16 }}>
            <Ionicons name="heart" size={38} color={heartRateConnected ? "#fb7185" : "#64748b"} />
            <Text adjustsFontSizeToFit numberOfLines={1} accessibilityLabel={`Frecuencia cardíaca ${heartRateConnected && currentBpm > 0 ? `${currentBpm} pulsaciones por minuto` : "sin señal"}`} style={{ color: "#fff", fontSize: compact ? 52 : 76, lineHeight: compact ? 62 : 88, fontWeight: "900", fontVariant: ["tabular-nums"] }}>
              {heartRateConnected && currentBpm > 0 ? currentBpm : "--"}
            </Text>
            <Text style={{ color: heartRateConnected ? "#fda4af" : "#fbbf24", fontSize: 14, fontWeight: "800", letterSpacing: 2 }}>
              {heartRateConnected ? "PULSACIONES / MIN" : "CONECTA EL PULSÓMETRO"}
            </Text>
            <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 20, marginTop: 18 }}>
              <View style={{ alignItems: "center" }}>
                <Text style={{ color: "#94a3b8", fontSize: 11 }}>TIEMPO DE ENTRENAMIENTO</Text>
                <Text accessibilityLabel="Tiempo de entrenamiento transcurrido" style={{ color: "#e2e8f0", fontSize: 36, fontWeight: "900", fontVariant: ["tabular-nums"] }}>{formatTime(elapsedSeconds)}</Text>
              </View>
              <View style={{ width: 1, backgroundColor: "#334155" }} />
              <View style={{ alignItems: "center" }}>
                <Text style={{ color: "#64748b", fontSize: 11 }}>MODALIDAD</Text>
                <Text style={{ color: "#e2e8f0", fontSize: 14, fontWeight: "700", marginTop: 4 }}>{modeLabel}</Text>
              </View>
            </View>
          </View>

          {scheduled && sessionId && <SynchronizedTabata key={scheduledAttemptId} sessionId={sessionId} snapshot={synchronizedTabata} config={config} disabled={scheduledAwaitingBlock || scheduledBlockCompleted} startRequest={sharedStart} />}

          {(!scheduled || !sessionId) && advancedActive && <View testID="training-advanced-timer" style={{ marginBottom: 16 }}><AdvancedTabata
            key={advancedRun}
            embedded
            initial={advancedActive}
            onSave={() => { }}
            onClose={() => setAdvancedActive(null)}
            onComplete={() => { setPhase('complete'); phaseRef.current = 'complete'; advancedCompleteRef.current?.(); }}
          /></View>}

          {progressBlock && (
            <View style={{ backgroundColor: "#0f1d2e", borderRadius: 16, borderWidth: 1, borderColor: "#0ea5e980", padding: 14, marginBottom: 14 }}>
              <Text style={{ color: "#38bdf8", fontSize: 10, fontWeight: "900", letterSpacing: 1 }}>
                {scheduled
                  ? `${scheduledAwaitingBlock ? "SIN BLOQUE ACTIVO · ELIGE UN BLOQUE" : "BLOQUE EN CURSO"} · ${progressBlockIndex + 1}/${blocks.length}`
                  : `EJERCICIO · BLOQUE ${progressBlockIndex + 1}/${blocks.length}`}
              </Text>
              <Text style={{ color: "#fff", fontSize: 18, fontWeight: "900", marginTop: 4 }}>
                {progressBlock.title}
              </Text>
              {scheduled && scheduledAttemptId && <Text selectable style={{ color: "#64748b", fontSize: 10, marginTop: 4 }}>ID de ejecución: {scheduledAttemptId}</Text>}
              <Text style={{ color: "#cbd5e1", fontSize: 14, lineHeight: 21, marginTop: 8 }}>
                {progressBlock.instructions?.trim() || "El entrenador aún no ha añadido una explicación para este bloque."}
              </Text>
            </View>
          )}

          {blocks.length > 0 && (
            <View style={{ marginBottom: 14 }}>
              <Text style={{ color: "#94a3b8", fontSize: 11, fontWeight: "800", letterSpacing: 1, marginBottom: 8 }}>
                BLOQUES DEL ENTRENAMIENTO
              </Text>
              {scheduled && <Text style={{ color: "#64748b", fontSize: 11, marginBottom: 8 }}>Elegir abre un intento nuevo y cierra el anterior. Puedes repetir cualquier bloque.</Text>}
              <ScrollView horizontal showsHorizontalScrollIndicator={false}>
                {blocks.map((block, index) => (
                  <TouchableOpacity
                    key={block.id}
                    onPress={() => {
                      resetTimer();
                      setSelectedBlockIndex(index);
                      setConfig(configForBlock(block));
                      setAdvancedVisible(false);
                      if (scheduled) onSelectBlock?.(index);
                    }}
                    style={{
                      backgroundColor: index === selectedBlockIndex ? "#064e3b" : "#111c2e",
                      borderColor: index === selectedBlockIndex ? "#22c55e" : "#263449",
                      borderWidth: 1,
                      borderRadius: 12,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      marginRight: 8,
                      maxWidth: 220,
                    }}
                  >
                    <Text numberOfLines={1} style={{ color: index === selectedBlockIndex ? "#86efac" : "#cbd5e1", fontWeight: "800" }}>
                      {index + 1}. {block.title}
                    </Text>
                    <Text style={{ color: "#94a3b8", fontSize: 11, marginTop: 3 }}>
                      {block.durationMinutes} min · {block.tabata ? "Tabata precargado" : "Configurable"}
                    </Text>
                  </TouchableOpacity>
                ))}
                {scheduled && onAddExtraBlock && (
                  <TouchableOpacity
                    onPress={onAddExtraBlock}
                    accessibilityRole="button"
                    accessibilityLabel="Añadir bloque extra"
                    style={{
                      backgroundColor: "#172554",
                      borderColor: "#38bdf8",
                      borderWidth: 1,
                      borderStyle: "dashed",
                      borderRadius: 12,
                      paddingHorizontal: 14,
                      paddingVertical: 10,
                      justifyContent: "center",
                    }}
                  >
                    <Text style={{ color: "#7dd3fc", fontWeight: "800" }}>+ Bloque extra</Text>
                    <Text style={{ color: "#94a3b8", fontSize: 11, marginTop: 3 }}>Seguir entrenando</Text>
                  </TouchableOpacity>
                )}
              </ScrollView>
            </View>
          )}

          <View style={{ backgroundColor: "#101827", borderRadius: 20, borderWidth: 1, borderColor: "#263449", padding: 16 }}>
            {!advancedActive && <>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12, justifyContent: 'space-between', alignItems: 'center' }}>
                <View style={{ flex: 1, minWidth: 160 }}>
                  <Text style={{ color: "#38bdf8", fontSize: 11, fontWeight: "800", letterSpacing: 1 }}>TABATA · RELOJ AUXILIAR</Text>
                  <Text style={{ color: "#fff", fontSize: 17, fontWeight: "800", marginTop: 4 }}>
                    {selectedBlock?.title || "Configura tus rondas"}
                  </Text>
                </View>
              </View>
              {(!scheduled || !sessionId) && <View style={{ alignItems: "center", marginTop: 12, marginBottom: 6 }}>
                <Text style={{ color: "#38bdf8", fontSize: 11, fontWeight: "800", letterSpacing: 1 }}>{phaseLabel}</Text>
                <Text adjustsFontSizeToFit numberOfLines={1} style={{ color: "#fff", fontSize: 64, lineHeight: 72, fontWeight: "900", fontVariant: ["tabular-nums"], marginTop: 2 }}>
                  {formatTime(remainingSeconds)}
                </Text>
              </View>}
              <Text style={{ color: "#94a3b8", fontSize: 12, marginTop: 8, textAlign: (!scheduled || !sessionId) ? "center" : "left" }}>
                {config.blocks && config.blocks > 1
                  ? `Bloque ${currentBlock} / ${config.blocks} · `
                  : ""}
                Ronda {Math.min(currentRound, config.rounds)} / {config.rounds}
                {selectedBlock && ` · ${selectedBlock.durationMinutes} min`}
              </Text>
              {(() => {
                const total = totalTabataSeconds(config);
                return (
                  <Text style={{ color: "#38bdf8", fontSize: 13, fontWeight: "800", marginTop: 4, textAlign: (!scheduled || !sessionId) ? "center" : "left" }}>
                    Tiempo total Tabata: {formatTime(total.seconds)}{total.hasManualRest ? " + descansos manuales" : ""}
                  </Text>
                );
              })()}

              <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 4 }}>
                <TouchableOpacity onPress={() => {
                  if (config.advanced === undefined && ((config.blocks ?? 1) > 20 || config.rounds > 50)) { Alert.alert('Modo avanzado', 'El modo avanzado admite hasta 20 Tabatas y 50 series.'); return; }
                  setAdvancedVisible(true);
                }} disabled={isRunning || (scheduled && scheduledAwaitingBlock)} style={{ paddingVertical: 10, opacity: scheduled && scheduledAwaitingBlock ? 0.4 : 1 }}>
                  <Text style={{ color: '#38bdf8', fontWeight: '700' }}>Configuración avanzada{config.advanced !== undefined ? ' · guardada' : ''}</Text>
                </TouchableOpacity>
              </View>

              {!isRunning && (
                <View style={{ marginTop: 4, marginBottom: 8 }}>
                  <Text style={{ color: '#94a3b8', fontSize: 10, fontWeight: '800', letterSpacing: 0.8, marginBottom: 6 }}>
                    PRESETS RÁPIDOS TKD
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {TABATA_PRESETS.map((preset) => (
                      <TouchableOpacity
                        key={preset.id}
                        onPress={() => {
                          setConfig({ ...preset.config });
                          setRemainingSeconds(preset.config.workSeconds);
                          setPhase("ready");
                          setCurrentRound(1);
                          setCurrentBlock(1);
                        }}
                        style={{
                          backgroundColor: '#1e293b',
                          borderColor: '#38bdf840',
                          borderWidth: 1,
                          borderRadius: 8,
                          paddingHorizontal: 8,
                          paddingVertical: 5,
                        }}
                      >
                        <Text style={{ color: '#38bdf8', fontSize: 11, fontWeight: '800' }}>
                          {preset.name} <Text style={{ color: '#94a3b8', fontSize: 10, fontWeight: '400' }}>({preset.badge})</Text>
                        </Text>
                      </TouchableOpacity>
                    ))}
                  </View>
                </View>
              )}
              <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", marginTop: 14 }}>
                {SETTINGS.map((setting) => (
                  <View key={setting.key} style={{ width: "48%", backgroundColor: "#0b1220", borderRadius: 12, padding: 10, marginBottom: 8 }}>
                    <Text style={{ color: "#94a3b8", fontSize: 11, textAlign: "center" }}>{setting.label}</Text>
                    <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginTop: 5 }}>
                      <TouchableOpacity
                        disabled={isRunning}
                        accessibilityLabel={`Reducir ${setting.label}`}
                        onPress={() => updateSetting(setting.key, -setting.step)}
                        style={{ padding: 6, opacity: isRunning ? 0.4 : 1 }}
                      >
                        <Ionicons name="remove-circle-outline" size={24} color="#38bdf8" />
                      </TouchableOpacity>
                      <Text style={{ color: "#fff", fontSize: 18, fontWeight: "800" }}>
                        {config[setting.key] ?? (setting.key === "blocks" ? 1 : 0)}{setting.key === "rounds" || setting.key === "blocks" ? "" : "s"}
                      </Text>
                      <TouchableOpacity
                        disabled={isRunning}
                        accessibilityLabel={`Aumentar ${setting.label}`}
                        onPress={() => updateSetting(setting.key, setting.step)}
                        style={{ padding: 6, opacity: isRunning ? 0.4 : 1 }}
                      >
                        <Ionicons name="add-circle-outline" size={24} color="#38bdf8" />
                      </TouchableOpacity>
                    </View>
                  </View>
                ))}
              </View>

              {(!scheduled || !sessionId) && <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 4 }}>
                <TouchableOpacity
                  onPress={() => {
                    if (scheduled && (scheduledAwaitingBlock || phase === "complete")) {
                      onSelectBlock?.(selectedBlockIndex);
                      resetTimer();
                      return;
                    }
                    if (isRunning) pauseTimer(); else resumeTimer();
                  }}
                  style={{ flex: 1, backgroundColor: isRunning ? "#92400e" : "#0284c7", borderRadius: 12, padding: 14, alignItems: "center" }}
                >
                  <Text style={{ color: "#fff", fontWeight: "900" }}>
                    {scheduled && scheduledAwaitingBlock ? "Reactivar / repetir bloque" : isRunning ? "Pausar Tabata" : phase === "complete" ? "Repetir bloque" : phase === "ready" ? "Iniciar Tabata" : "Reanudar Tabata"}
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={resetTimer}
                  accessibilityLabel="Reiniciar reloj Tabata del mismo intento"
                  style={{ backgroundColor: "#263449", borderRadius: 12, padding: 14, alignItems: "center" }}
                >
                  <Ionicons name="refresh" size={20} color="#e2e8f0" />
                </TouchableOpacity>
              </View>}
            </>}
            {scheduled && progressBlock && onFinishBlock && !scheduledBlockCompleted && !scheduledAwaitingBlock && (
              <TouchableOpacity
                onPress={finishScheduledBlock}
                disabled={isAdvancingBlock}
                accessibilityRole="button"
                accessibilityLabel={progressBlockIndex < blocks.length - 1
                  ? "Finalizar bloque y empezar el siguiente"
                  : "Finalizar último bloque"}
                style={{
                  backgroundColor: "#047857",
                  borderRadius: 12,
                  padding: 14,
                  alignItems: "center",
                  marginTop: 10,
                  opacity: isAdvancingBlock ? 0.6 : 1,
                }}
              >
                <Text style={{ color: "#fff", fontWeight: "900" }}>
                  Terminar bloque
                </Text>
              </TouchableOpacity>
            )}
            {scheduled && scheduledAwaitingBlock && onAddExtraBlock && (
              <TouchableOpacity
                onPress={onAddExtraBlock}
                accessibilityRole="button"
                accessibilityLabel="Añadir bloque extra y seguir entrenando"
                style={{
                  backgroundColor: "#0369a1",
                  borderRadius: 12,
                  padding: 14,
                  alignItems: "center",
                  marginTop: 10,
                }}
              >
                <Text style={{ color: "#fff", fontWeight: "900" }}>
                  + Añadir bloque extra (seguir entrenando)
                </Text>
              </TouchableOpacity>
            )}
          </View>

          {onFinish && (
            <TouchableOpacity
              disabled={finishing}
              onPress={() => {
                if (finishing) return;
                if (scheduled && extraBlocks.length > 0) {
                  setExtraBlockNames((previous) => {
                    const next: Record<string, string> = {};
                    for (const block of extraBlocks) {
                      next[block.id] = previous[block.id] ?? "";
                    }
                    return next;
                  });
                  setExtraNamesModalVisible(true);
                  return;
                }
                Alert.alert("Finalizar entrenamiento", "¿Quieres guardar y finalizar esta sesión?", [
                  { text: "Seguir entrenando", style: "cancel" },
                  { text: "Finalizar", style: "destructive", onPress: onFinish },
                  { text: "Finalizar", style: "destructive", onPress: () => onFinish() },
                ]);
              }}
              style={{ backgroundColor: "#9f1239", borderRadius: 14, padding: 15, alignItems: "center", marginTop: 14, opacity: finishing ? 0.65 : 1, flexDirection: "row", justifyContent: "center", gap: 8 }}
            >
              {finishing && <ActivityIndicator size="small" color="#fff" />}
              <Text style={{ color: "#fff", fontWeight: "900" }}>{finishing ? "Finalizando..." : "Finalizar entreno"}</Text>
            </TouchableOpacity>
          )}
        </ScrollView>
        <Modal
          visible={extraNamesModalVisible}
          transparent
          animationType="fade"
          onRequestClose={() => setExtraNamesModalVisible(false)}
        >
          <View style={{ flex: 1, backgroundColor: "rgba(2, 6, 23, 0.82)", justifyContent: "center", padding: 18 }}>
            <View style={{ backgroundColor: "#0f172a", borderRadius: 18, borderWidth: 1, borderColor: "#334155", padding: 18, maxHeight: "85%" }}>
              <Text style={{ color: "#fff", fontSize: 17, fontWeight: "900" }}>Nombres de los bloques extra</Text>
              <Text style={{ color: "#94a3b8", fontSize: 12, marginTop: 6, lineHeight: 18 }}>
                Indica qué se ha trabajado en cada bloque extra para que el competidor y el entrenador lo identifiquen en el análisis.
              </Text>
              <ScrollView style={{ marginTop: 12 }} keyboardShouldPersistTaps="handled">
                {extraBlocks.map((block) => (
                  <View key={block.id} style={{ marginBottom: 12 }}>
                    <Text style={{ color: "#7dd3fc", fontSize: 12, fontWeight: "800", marginBottom: 5 }}>{block.title}</Text>
                    <TextInput
                      value={extraBlockNames[block.id] ?? ""}
                      onChangeText={(text) => setExtraBlockNames((previous) => ({ ...previous, [block.id]: text }))}
                      placeholder="Ej: Combate libre, técnica de giro, físico..."
                      placeholderTextColor="#64748b"
                      maxLength={100}
                      style={{
                        backgroundColor: "#1e293b",
                        color: "#fff",
                        borderRadius: 10,
                        borderWidth: 1,
                        borderColor: "#334155",
                        paddingHorizontal: 12,
                        paddingVertical: 10,
                        fontSize: 14,
                      }}
                    />
                  </View>
                ))}
              </ScrollView>
              <View style={{ flexDirection: "row", gap: 10, marginTop: 10 }}>
                <TouchableOpacity
                  onPress={() => setExtraNamesModalVisible(false)}
                  style={{ flex: 1, backgroundColor: "#1e293b", borderRadius: 10, padding: 13, alignItems: "center" }}
                >
                  <Text style={{ color: "#cbd5e1", fontWeight: "800" }}>Seguir entrenando</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => {
                    const resolved: Record<string, string> = {};
                    for (const block of extraBlocks) {
                      const typed = (extraBlockNames[block.id] ?? "").trim();
                      resolved[block.id] = typed || block.title;
                    }
                    setExtraNamesModalVisible(false);
                    onFinish?.(resolved);
                  }}
                  style={{ flex: 1, backgroundColor: "#9f1239", borderRadius: 10, padding: 13, alignItems: "center" }}
                >
                  <Text style={{ color: "#fff", fontWeight: "900" }}>Guardar y finalizar</Text>
                </TouchableOpacity>
              </View>
            </View>
          </View>
        </Modal>
        {advancedVisible && <AdvancedTabata
          initial={config.advanced ?? defaultAdvancedTabata(config.workSeconds, config.roundRestSeconds, config.rounds, config.blocks ?? 1, config.preparationSeconds, config.exerciseRestSeconds)}
          onSave={(advanced) => setConfig((current) => ({ ...current, advanced }))}
          onStart={(advanced) => {
            advancedCompleteRef.current = undefined;
            if (scheduled && sessionId) {
              const values = { ...config, advanced };
              setConfig(values); setSharedStart({ id: Date.now(), config: values });
            } else { setAdvancedActive(advanced); setAdvancedRun((current) => current + 1); }
            setAdvancedVisible(false);
          }}
          onClose={() => setAdvancedVisible(false)}
        />}
      </SafeAreaView>
    </Modal>
  );
}
