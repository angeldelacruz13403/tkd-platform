import CloseButton from './CloseButton';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Alert, Modal, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import type {
  AIPlannedBlock,
  AIPlannedExercise,
  AITrainingPlanRecord,
  ScheduledTraining,
  ScheduledTrainingBlock,
  TabataConfig,
  BasicTabataKey,
} from './ai-workout';
import { isCompleteTabataConfig, totalTabataSeconds } from './ai-workout';
import useTabataRoundSound from './useTabataRoundSound';
import AdvancedTabata from './AdvancedTabata';
import { defaultAdvancedTabata } from './advanced-tabata';
import type { AdvancedTabataConfig } from './advanced-tabata';
import { readSavedAdvanced, saveAdvancedBlock } from './saved-tabata';
import { useUpdateTrainingBlock } from './AppUpdates';

type TabataPhase = 'ready' | 'preparation' | 'work' | 'round-rest' | 'exercise-rest' | 'complete';

const DEFAULT_WORK_SECONDS = 20;
const DEFAULT_REST_SECONDS = 10;
const DEFAULT_EXERCISE_REST_SECONDS = 30;
const DEFAULT_PREPARATION_SECONDS = 0;
const DEFAULT_ROUNDS = 8;
const DEFAULT_BLOCKS = 1;
const SETTING_STEP_SECONDS = 5;

const TABATA_CONFIG_FIELDS: Array<{ key: BasicTabataKey; label: string; min: number; max: number }> = [
  { key: 'workSeconds', label: 'Trabajo (segundos)', min: 5, max: 300 },
  { key: 'rounds', label: 'Rondas por bloque', min: 1, max: 99 },
  { key: 'blocks', label: 'Bloques', min: 1, max: 50 },
  { key: 'roundRestSeconds', label: 'Descanso entre rondas (segundos)', min: 0, max: 300 },
  { key: 'exerciseRestSeconds', label: 'Descanso entre bloques (segundos)', min: 0, max: 300 },
  { key: 'preparationSeconds', label: 'Preparación (segundos)', min: 0, max: 60 },
];

type TabataDraft = Record<BasicTabataKey, string>;

function emptyTabataDraft(): TabataDraft {
  return {
    workSeconds: '',
    rounds: '',
    blocks: '',
    roundRestSeconds: '',
    exerciseRestSeconds: '',
    preparationSeconds: '',
  };
}

function tabataDraftFromBlock(block: ScheduledTrainingBlock): TabataDraft {
  const config = block.tabata;
  return {
    workSeconds: config?.workSeconds?.toString() || '',
    rounds: config?.rounds?.toString() || '',
    blocks: config?.blocks?.toString() || '',
    roundRestSeconds: config?.roundRestSeconds?.toString() || '',
    exerciseRestSeconds: config?.exerciseRestSeconds?.toString() || '',
    preparationSeconds: config?.preparationSeconds?.toString() || '',
  };
}

export interface TabataExerciseSelection {
  planId: string;
  planTitle: string;
  sessionTitle: string;
  blockKey: string;
  block: AIPlannedBlock;
  exerciseIndex: number;
  exercise: AIPlannedExercise;
}

interface ExpectedBlockStep {
  blockKey: string;
  blockRepetition: number;
  exerciseIndex: number;
  complete: boolean;
}

interface ScheduledBlockSelection {
  trainingId: string;
  trainingTitle: string;
  athleteName: string;
  date: string;
  blockId: string;
  blockTitle: string;
  instructions?: string;
}

function formatTime(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const remainingSeconds = total % 60;
  if (hours > 0) {
    return `${hours}:${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
  }
  return `${String(minutes).padStart(2, '0')}:${String(remainingSeconds).padStart(2, '0')}`;
}

interface SettingProps {
  label: string;
  value: number;
  unit: string;
  disabled: boolean;
  onDecrease: () => void;
  onIncrease: () => void;
}

function Setting({ label, value, unit, disabled, onDecrease, onIncrease }: SettingProps) {
  return (
    <View style={styles.setting}>
      <Text style={styles.settingLabel}>{label}</Text>
      <View style={styles.settingControls}>
        <TouchableOpacity
          accessibilityLabel={`Reducir ${label}`}
          style={[styles.adjustButton, disabled && styles.disabledButton]}
          onPress={onDecrease}
          disabled={disabled}
        >
          <Ionicons name="remove" size={18} color="#e2e8f0" />
        </TouchableOpacity>
        <View style={styles.settingValueWrap}>
          <Text style={styles.settingValue}>{value}</Text>
          <Text style={styles.settingUnit}>{unit}</Text>
        </View>
        <TouchableOpacity
          accessibilityLabel={`Aumentar ${label}`}
          style={[styles.adjustButton, disabled && styles.disabledButton]}
          onPress={onIncrease}
          disabled={disabled}
        >
          <Ionicons name="add" size={18} color="#e2e8f0" />
        </TouchableOpacity>
      </View>
    </View>
  );
}

export default function TabataTimer({
  plans = [],
  initialSelection,
  scheduledTrainings = [],
  scheduledLoading = false,
  scheduledError = '',
  canEditScheduledBlocks = false,
  onSaveScheduledTrainingBlocks,
  onDeleteScheduledTraining,
  onStartAdvanced,
}: {
  plans?: AITrainingPlanRecord[];
  initialSelection?: TabataExerciseSelection | null;
  scheduledTrainings?: ScheduledTraining[];
  scheduledLoading?: boolean;
  scheduledError?: string;
  canEditScheduledBlocks?: boolean;
  onSaveScheduledTrainingBlocks?: (
    training: ScheduledTraining,
    blocks: ScheduledTrainingBlock[],
  ) => Promise<void>;
  onDeleteScheduledTraining?: (training: ScheduledTraining) => Promise<void>;
  onStartAdvanced?: (config: AdvancedTabataConfig, onComplete?: () => void) => void;
}) {
  useUpdateTrainingBlock();
  const playRoundEnd = useTabataRoundSound();
  const [workSeconds, setWorkSeconds] = useState(DEFAULT_WORK_SECONDS);
  const [restSeconds, setRestSeconds] = useState(DEFAULT_REST_SECONDS);
  const [exerciseRestSeconds, setExerciseRestSeconds] = useState(DEFAULT_EXERCISE_REST_SECONDS);
  const [preparationSeconds, setPreparationSeconds] = useState(DEFAULT_PREPARATION_SECONDS);
  const [rounds, setRounds] = useState(DEFAULT_ROUNDS);
  const [blocks, setBlocks] = useState(DEFAULT_BLOCKS);
  const [phase, setPhase] = useState<TabataPhase>('ready');
  const [currentRound, setCurrentRound] = useState(1);
  const [currentBlock, setCurrentBlock] = useState(1);
  const [remainingSeconds, setRemainingSeconds] = useState(DEFAULT_WORK_SECONDS);
  const [isRunning, setIsRunning] = useState(false);
  const [selectedExercise, setSelectedExercise] = useState<(TabataExerciseSelection & { blockRepetition: number }) | null>(null);
  const [expectedBlockStep, setExpectedBlockStep] = useState<ExpectedBlockStep | null>(null);
  const [selectedScheduledBlock, setSelectedScheduledBlock] = useState<ScheduledBlockSelection | null>(null);
  const [editingScheduledBlock, setEditingScheduledBlock] = useState<{
    training: ScheduledTraining;
    block: ScheduledTrainingBlock | null;
  } | null>(null);
  const [blockTitleDraft, setBlockTitleDraft] = useState('');
  const [blockDurationDraft, setBlockDurationDraft] = useState('');
  const [blockInstructionsDraft, setBlockInstructionsDraft] = useState('');
  const [tabataDraft, setTabataDraft] = useState<TabataDraft>(emptyTabataDraft);
  const [tabataEditError, setTabataEditError] = useState('');
  const [isSavingBlock, setIsSavingBlock] = useState(false);
  const deadlineRef = useRef<number | null>(null);
  const isConfigLocked = phase !== 'ready';
  const [advancedVisible, setAdvancedVisible] = useState(false);
  const [advancedConfig, setAdvancedConfig] = useState<AdvancedTabataConfig | null>(null);

  const markExerciseComplete = useCallback(() => {
    if (!selectedExercise) return;
    const nextExerciseIndex = selectedExercise.exerciseIndex + 1;
    if (nextExerciseIndex < selectedExercise.block.exercises.length) {
      setExpectedBlockStep({
        blockKey: selectedExercise.blockKey,
        blockRepetition: selectedExercise.blockRepetition,
        exerciseIndex: nextExerciseIndex,
        complete: false,
      });
      return;
    }
    if (selectedExercise.blockRepetition < (selectedExercise.block.repetitions ?? 1)) {
      setExpectedBlockStep({
        blockKey: selectedExercise.blockKey,
        blockRepetition: selectedExercise.blockRepetition + 1,
        exerciseIndex: 0,
        complete: false,
      });
      return;
    }
    setExpectedBlockStep({
      blockKey: selectedExercise.blockKey,
      blockRepetition: selectedExercise.blockRepetition,
      exerciseIndex: selectedExercise.exerciseIndex,
      complete: true,
    });
  }, [selectedExercise]);

  useEffect(() => {
    if (!isRunning) return undefined;

    const deadline = Date.now() + remainingSeconds * 1000;
    deadlineRef.current = deadline;
    const interval = setInterval(() => {
      const millisecondsLeft = deadline - Date.now();
      const secondsLeft = Math.max(0, Math.ceil(millisecondsLeft / 1000));
      setRemainingSeconds(secondsLeft);

      if (millisecondsLeft > 0) return;
      playRoundEnd();

      if (phase === 'preparation') {
        setPhase('work');
        setRemainingSeconds(workSeconds);
        return;
      }

      if (phase === 'work' && currentRound < rounds) {
        if (restSeconds > 0) {
          setPhase('round-rest');
          setRemainingSeconds(restSeconds);
        } else {
          setCurrentRound((round) => round + 1);
          setRemainingSeconds(workSeconds);
        }
        return;
      }

      if (phase === 'round-rest') {
        setCurrentRound((round) => round + 1);
        setPhase('work');
        setRemainingSeconds(workSeconds);
        return;
      }

      if (phase === 'work' && currentRound >= rounds) {
        if (currentBlock < blocks) {
          if (exerciseRestSeconds > 0) {
            setPhase('exercise-rest');
            setRemainingSeconds(exerciseRestSeconds);
          } else {
            setCurrentBlock((b) => b + 1);
            setCurrentRound(1);
            setPhase('work');
            setRemainingSeconds(workSeconds);
          }
          return;
        } else {
          setPhase('complete');
          setIsRunning(false);
          markExerciseComplete();
          return;
        }
      }

      if (phase === 'exercise-rest') {
        if (currentBlock < blocks) {
          setCurrentBlock((b) => b + 1);
          setCurrentRound(1);
          setPhase('work');
          setRemainingSeconds(workSeconds);
          return;
        } else {
          setPhase('complete');
          setIsRunning(false);
          markExerciseComplete();
          return;
        }
      }
    }, 200);

    return () => clearInterval(interval);
  }, [
    blocks,
    currentBlock,
    currentRound,
    exerciseRestSeconds,
    isRunning,
    markExerciseComplete,
    phase,
    playRoundEnd,
    restSeconds,
    rounds,
    workSeconds,
  ]);

  const adjustWorkSeconds = (amount: number) => {
    const nextValue = Math.min(300, Math.max(5, workSeconds + amount));
    setWorkSeconds(nextValue);
    setRemainingSeconds(nextValue);
  };

  const adjustRestSeconds = (amount: number) => {
    setRestSeconds((seconds) => Math.min(300, Math.max(0, seconds + amount)));
  };

  const loadPlannedExercise = (selection: TabataExerciseSelection) => {
    const config = selection.exercise.timer;
    const repetitions = selection.block.repetitions;
    let advanced: AdvancedTabataConfig | null;
    try { advanced = readSavedAdvanced(config); }
    catch (error) { Alert.alert('No se pudo cargar', (error as Error).message); return; }
    if (!isCompleteTabataConfig(config) || typeof repetitions !== 'number' || !Number.isInteger(repetitions) || repetitions < 1) { Alert.alert('No se pudo cargar', 'Completa los parámetros básicos y las repeticiones del bloque.'); return; }
    setAdvancedConfig(advanced);
    setAdvancedVisible(advanced !== null);
    const completeSelection = {
      ...selection,
      block: { ...selection.block, repetitions },
    };
    const useExpectedStep = expectedBlockStep &&
      expectedBlockStep.blockKey === selection.blockKey &&
      expectedBlockStep.exerciseIndex === selection.exerciseIndex &&
      !expectedBlockStep.complete;
    const blockRepetition = useExpectedStep ? expectedBlockStep.blockRepetition : 1;
    setSelectedExercise({ ...completeSelection, blockRepetition });
    setSelectedScheduledBlock(null);
    setExpectedBlockStep(null);
    setWorkSeconds(config.workSeconds);
    setRestSeconds(config.roundRestSeconds);
    setExerciseRestSeconds(config.exerciseRestSeconds);
    setPreparationSeconds(config.preparationSeconds);
    setRounds(config.rounds);
    setBlocks(config.blocks ?? selection.block.repetitions ?? 1);
    setCurrentBlock(1);
    setCurrentRound(1);
    setRemainingSeconds(config.workSeconds);
    setPhase('ready');
    setIsRunning(false);
    deadlineRef.current = null;
  };

  const loadScheduledBlock = (training: ScheduledTraining, block: ScheduledTrainingBlock) => {
    const config = block.tabata;
    let advanced: AdvancedTabataConfig | null;
    try { advanced = readSavedAdvanced(config); }
    catch (error) { Alert.alert('No se pudo cargar', (error as Error).message); return; }
    if (!isCompleteTabataConfig(config)) { Alert.alert('No se pudo cargar', 'Completa todos los parámetros básicos del Tabata.'); return; }
    setAdvancedConfig(advanced);
    setAdvancedVisible(advanced !== null);
    setSelectedExercise(null);
    setExpectedBlockStep(null);
    setSelectedScheduledBlock({
      trainingId: training.id,
      trainingTitle: training.title,
      athleteName: training.athleteName,
      date: training.date,
      blockId: block.id,
      blockTitle: block.title,
      instructions: block.instructions,
    });
    setWorkSeconds(config.workSeconds);
    setRestSeconds(config.roundRestSeconds);
    setExerciseRestSeconds(config.exerciseRestSeconds);
    setPreparationSeconds(config.preparationSeconds);
    setRounds(config.rounds);
    setBlocks(config.blocks ?? 1);
    setCurrentBlock(1);
    setCurrentRound(1);
    setRemainingSeconds(config.workSeconds);
    setPhase('ready');
    setIsRunning(false);
    deadlineRef.current = null;
  };

  const openScheduledBlockEditor = (training: ScheduledTraining, block: ScheduledTrainingBlock) => {
    setEditingScheduledBlock({ training, block });
    setBlockTitleDraft(block.title);
    setBlockDurationDraft(String(block.durationMinutes));
    setBlockInstructionsDraft(block.instructions || '');
    setTabataDraft(tabataDraftFromBlock(block));
    setTabataEditError('');
  };

  const openNewScheduledBlockEditor = (training: ScheduledTraining) => {
    setEditingScheduledBlock({ training, block: null });
    setBlockTitleDraft('');
    setBlockDurationDraft('');
    setBlockInstructionsDraft('');
    setTabataDraft(emptyTabataDraft());
    setTabataEditError('');
  };

  const saveScheduledBlockConfig = async () => {
    if (!editingScheduledBlock || !onSaveScheduledTrainingBlocks || isSavingBlock) return;
    const title = blockTitleDraft.trim();
    const durationMinutes = Number(blockDurationDraft);
    if (!title || !Number.isInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 240) {
      setTabataEditError('Indica un nombre y una duración válida de 1 a 240 minutos.');
      return;
    }

    const hasTabataValues = Object.values(tabataDraft).some((value) => value.trim() !== '');
    const savedAdvanced = editingScheduledBlock.block?.tabata?.advanced;
    if (savedAdvanced !== undefined) {
      try { readSavedAdvanced(editingScheduledBlock.block?.tabata); }
      catch (error) { setTabataEditError((error as Error).message); return; }
      if (!hasTabataValues) { setTabataEditError('Conserva los parámetros básicos del Tabata avanzado.'); return; }
    }
    let tabata: TabataConfig | undefined;
    if (hasTabataValues) {
      const parsedValues: TabataConfig = {
        workSeconds: tabataDraft.workSeconds.trim() === '' ? Number.NaN : Number(tabataDraft.workSeconds),
        rounds: tabataDraft.rounds.trim() === '' ? Number.NaN : Number(tabataDraft.rounds),
        blocks: tabataDraft.blocks.trim() === '' ? 1 : Number(tabataDraft.blocks),
        roundRestSeconds: tabataDraft.roundRestSeconds.trim() === '' ? Number.NaN : Number(tabataDraft.roundRestSeconds),
        exerciseRestSeconds: tabataDraft.exerciseRestSeconds.trim() === '' ? Number.NaN : Number(tabataDraft.exerciseRestSeconds),
        preparationSeconds: tabataDraft.preparationSeconds.trim() === '' ? Number.NaN : Number(tabataDraft.preparationSeconds),
      };
      if (!isCompleteTabataConfig(parsedValues)) {
        setTabataEditError('Completa todos los tiempos Tabata dentro de sus rangos o deja todos vacíos.');
        return;
      }
      tabata = { ...parsedValues, ...(savedAdvanced !== undefined ? { advanced: savedAdvanced } : {}) };
    }

    const updatedBlock: ScheduledTrainingBlock = {
      id: editingScheduledBlock.block?.id || `tabata-${Date.now()}`,
      title,
      durationMinutes,
      ...(blockInstructionsDraft.trim() ? { instructions: blockInstructionsDraft.trim() } : {}),
      ...(tabata ? { tabata } : {}),
    };
    const currentBlocks = editingScheduledBlock.training.blocks || [];
    const trainingBlocks = editingScheduledBlock.block
      ? currentBlocks.map((block) => block.id === updatedBlock.id ? updatedBlock : block)
      : [...currentBlocks, updatedBlock];

    setIsSavingBlock(true);
    setTabataEditError('');
    try {
      await onSaveScheduledTrainingBlocks(editingScheduledBlock.training, trainingBlocks);
      setEditingScheduledBlock(null);
    } catch (error) {
      setTabataEditError(error instanceof Error ? error.message : 'No se pudieron guardar los tiempos del bloque.');
    } finally {
      setIsSavingBlock(false);
    }
  };

  useEffect(() => {
    if (initialSelection) loadPlannedExercise(initialSelection);
  }, [initialSelection]);

  const resetTimer = () => {
    setIsRunning(false);
    setPhase('ready');
    setCurrentBlock(1);
    setCurrentRound(1);
    setRemainingSeconds(workSeconds);
    deadlineRef.current = null;
  };

  const launchAdvanced = (advanced: AdvancedTabataConfig) => {
    setAdvancedVisible(false);
    onStartAdvanced?.(advanced, selectedExercise ? () => { markExerciseComplete(); setPhase('complete'); } : undefined);
  };

  const toggleTimer = () => {
    if (advancedConfig) { if (onStartAdvanced) launchAdvanced(advancedConfig); else setAdvancedVisible(true); return; }
    if (isRunning) {
      const millisecondsLeft = (deadlineRef.current ?? Date.now()) - Date.now();
      setRemainingSeconds(Math.max(0, Math.ceil(millisecondsLeft / 1000)));
      setIsRunning(false);
      return;
    }

    if (phase === 'ready' || phase === 'complete') {
      setCurrentBlock(1);
      setCurrentRound(1);
      if (preparationSeconds > 0) {
        setPhase('preparation');
        setRemainingSeconds(preparationSeconds);
      } else {
        setPhase('work');
        setRemainingSeconds(workSeconds);
      }
    }
    setIsRunning(true);
  };

  const phaseLabel = phase === 'preparation' ? 'PREPARACIÓN'
    : phase === 'work' ? 'TRABAJO'
      : phase === 'round-rest' ? 'DESCANSO ENTRE VUELTAS'
        : phase === 'exercise-rest' ? (blocks > 1 ? 'DESCANSO ENTRE BLOQUES' : 'DESCANSO ENTRE EJERCICIOS')
      : phase === 'complete' ? 'ENTRENAMIENTO COMPLETADO'
        : 'LISTO PARA EMPEZAR';
  const phaseColor = phase === 'work' ? '#38bdf8'
    : phase === 'preparation' ? '#c084fc'
      : phase === 'round-rest' || phase === 'exercise-rest' ? '#fbbf24'
      : phase === 'complete' ? '#34d399'
        : '#94a3b8';
  const totalRounds = blocks * rounds;
  const completedRounds = phase === 'complete'
    ? totalRounds
    : phase === 'exercise-rest'
      ? currentBlock * rounds
      : phase === 'round-rest'
        ? (currentBlock - 1) * rounds + currentRound
        : (currentBlock - 1) * rounds + Math.max(0, currentRound - 1);
  const progress = Math.min(100, Math.round((completedRounds / Math.max(1, totalRounds)) * 100));
  const nextBlockExercise = selectedExercise && expectedBlockStep &&
    expectedBlockStep.blockKey === selectedExercise.blockKey &&
    !expectedBlockStep.complete
      ? selectedExercise.block.exercises[expectedBlockStep.exerciseIndex]
      : null;

  return (
    <View style={styles.container}>
      <View style={styles.intro}>
        <View style={styles.titleRow}>
          <View style={styles.iconBadge}>
            <Ionicons name="timer-outline" size={23} color="#38bdf8" />
          </View>
          <View style={styles.titleCopy}>
            <Text style={styles.title}>TABATA TIMER</Text>
            <Text style={styles.subtitle}>Intervalos de alta intensidad</Text>
          </View>
        </View>
      </View>

      {selectedExercise && (
        <View style={styles.selectedExerciseCard}>
          <Text style={styles.selectedExerciseLabel}>{selectedExercise.planTitle} · {selectedExercise.sessionTitle}</Text>
          <Text style={styles.selectedExerciseTitle}>{selectedExercise.block.name} · VUELTA {selectedExercise.blockRepetition}/{selectedExercise.block.repetitions ?? '?'}</Text>
          <Text style={styles.selectedExerciseName}>{selectedExercise.exercise.name}</Text>
          <Text style={styles.selectedExerciseCopy}>{selectedExercise.exercise.instructions}</Text>
          {phase === 'complete' && (
            <Text style={styles.nextExerciseCopy}>
              {expectedBlockStep?.complete
                ? 'Bloque completado. Puedes elegir otro ejercicio.'
                : nextBlockExercise
                  ? `Siguiente manual: ${nextBlockExercise.name} · vuelta ${expectedBlockStep?.blockRepetition}/${selectedExercise.block.repetitions ?? '?'}`
                  : 'Ejercicio completado. Elige manualmente el siguiente.'}
            </Text>
          )}
        </View>
      )}

      {selectedScheduledBlock && (
        <View style={styles.selectedExerciseCard}>
          <Text style={styles.selectedExerciseLabel}>
            {selectedScheduledBlock.athleteName} · {selectedScheduledBlock.date.slice(0, 10)} · {selectedScheduledBlock.trainingTitle}
          </Text>
          <Text style={styles.selectedExerciseTitle}>{selectedScheduledBlock.blockTitle}</Text>
          <Text style={styles.selectedExerciseCopy}>
            {selectedScheduledBlock.instructions || 'Bloque cargado. El entrenador no ha añadido una explicación para este bloque.'}
          </Text>
        </View>
      )}

      <View style={styles.timerCard}>
        <Text style={[styles.phaseLabel, { color: phaseColor }]}>{phaseLabel}</Text>
        <Text adjustsFontSizeToFit numberOfLines={1} style={styles.clock}>{formatTime(remainingSeconds)}</Text>
        <Text style={styles.roundLabel}>
          {phase === 'complete'
            ? `${blocks > 1 ? `${blocks} bloques · ` : ''}${rounds} rondas completadas`
            : blocks > 1
              ? `BLOQUE ${currentBlock} DE ${blocks} · RONDA ${currentRound} DE ${rounds}`
              : `RONDA ${currentRound} DE ${rounds}`}
        </Text>
        {(() => {
          const total = totalTabataSeconds({
            workSeconds,
            rounds,
            roundRestSeconds: restSeconds,
            exerciseRestSeconds,
            preparationSeconds,
            blocks,
            advanced: advancedConfig || undefined,
          });
          return (
            <Text style={styles.totalTimeLabel}>
              Tiempo total: {formatTime(total.seconds)}{total.hasManualRest ? ' + descansos manuales' : ''}
            </Text>
          );
        })()}
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${progress}%`, backgroundColor: phaseColor }]} />
        </View>

        <View style={styles.actions}>
          <TouchableOpacity
            accessibilityRole="button"
            style={[
              styles.mainButton,
              isRunning ? styles.pauseButton : styles.startButton,
              phase === 'complete' && styles.disabledButton,
            ]}
            onPress={toggleTimer}
            disabled={phase === 'complete'}
          >
            <Ionicons name={isRunning ? 'pause' : 'play'} size={20} color="#fff" />
            <Text style={styles.mainButtonText}>
              {isRunning ? 'Pausar' : phase === 'ready' ? 'Iniciar Tabata' : 'Reanudar'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            accessibilityRole="button"
            style={styles.resetButton}
            onPress={resetTimer}
          >
            <Ionicons name="refresh" size={20} color="#cbd5e1" />
            <Text style={styles.resetButtonText}>Reiniciar</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.settingsCard}>
        <Text style={styles.sectionTitle}>CONFIGURACIÓN</Text>
        <Text style={styles.sectionDescription}>
          {isConfigLocked ? 'Reinicia el temporizador para modificar los intervalos.' : 'Ajusta los tiempos, las rondas y los bloques.'}
        </Text>
        {(() => {
          const total = totalTabataSeconds({
            workSeconds,
            rounds,
            roundRestSeconds: restSeconds,
            exerciseRestSeconds,
            preparationSeconds,
            blocks,
            advanced: advancedConfig || undefined,
          });
          return (
            <View style={styles.totalSummaryPill}>
              <Ionicons name="time-outline" size={16} color="#38bdf8" />
              <Text style={styles.totalSummaryText}>
                Tiempo total del Tabata: {formatTime(total.seconds)}{total.hasManualRest ? ' + descansos manuales' : ''}
              </Text>
            </View>
          );
        })()}
        <TouchableOpacity accessibilityRole="button" disabled={isConfigLocked} onPress={() => {
          if (!advancedConfig && (blocks > 20 || rounds > 50)) { Alert.alert('Modo avanzado', 'El modo avanzado admite hasta 20 Tabatas y 50 series. Ajusta el modo básico antes de convertir.'); return; }
          setAdvancedVisible(true);
        }} style={[styles.resetButton, isConfigLocked && styles.disabledButton]}>
          <Ionicons name="options-outline" size={20} color="#38bdf8" />
          <Text style={styles.resetButtonText}>Configuración avanzada</Text>
        </TouchableOpacity>
        {advancedVisible && <AdvancedTabata
          initial={advancedConfig || defaultAdvancedTabata(workSeconds, restSeconds, rounds, blocks, preparationSeconds, exerciseRestSeconds)}
          onSave={setAdvancedConfig}
          onStart={onStartAdvanced ? launchAdvanced : undefined}
          onComplete={selectedExercise ? () => { markExerciseComplete(); setPhase('complete'); } : undefined}
          onAccept={selectedScheduledBlock && canEditScheduledBlocks && onSaveScheduledTrainingBlocks ? async (advanced) => {
            const training = scheduledTrainings.find((item) => item.id === selectedScheduledBlock.trainingId);
            if (!training || training.status !== 'SCHEDULED') throw new Error('Solo se pueden editar entrenamientos programados pendientes. Actualiza la lista.');
            const nextBlocks = saveAdvancedBlock(training.blocks || [], selectedScheduledBlock.blockId, advanced);
            await onSaveScheduledTrainingBlocks(training, nextBlocks);
          } : undefined}
          onClose={() => setAdvancedVisible(false)}
        />}
        {!!advancedConfig && <Text style={styles.sectionDescription}>El modo avanzado es autoritativo. Los controles básicos no lo modifican.</Text>}
        <Setting
          label="Trabajo"
          value={workSeconds}
          unit="seg"
          disabled={isConfigLocked}
          onDecrease={() => adjustWorkSeconds(-SETTING_STEP_SECONDS)}
          onIncrease={() => adjustWorkSeconds(SETTING_STEP_SECONDS)}
        />
        <Setting
          label="Descanso"
          value={restSeconds}
          unit="seg"
          disabled={isConfigLocked}
          onDecrease={() => adjustRestSeconds(-SETTING_STEP_SECONDS)}
          onIncrease={() => adjustRestSeconds(SETTING_STEP_SECONDS)}
        />
        <Setting
          label="Rondas por bloque"
          value={rounds}
          unit=""
          disabled={isConfigLocked}
          onDecrease={() => setRounds((value) => Math.max(1, value - 1))}
          onIncrease={() => setRounds((value) => Math.min(99, value + 1))}
        />
        <Setting
          label="Bloques"
          value={blocks}
          unit=""
          disabled={isConfigLocked}
          onDecrease={() => setBlocks((value) => Math.max(1, value - 1))}
          onIncrease={() => setBlocks((value) => Math.min(50, value + 1))}
        />
        <Setting
          label={blocks > 1 ? 'Descanso entre bloques' : 'Descanso entre bloques / ejercicios'}
          value={exerciseRestSeconds}
          unit="seg"
          disabled={isConfigLocked}
          onDecrease={() => setExerciseRestSeconds((seconds) => Math.max(0, seconds - SETTING_STEP_SECONDS))}
          onIncrease={() => setExerciseRestSeconds((seconds) => Math.min(300, seconds + SETTING_STEP_SECONDS))}
        />
        <Setting
          label="Preparación"
          value={preparationSeconds}
          unit="seg"
          disabled={isConfigLocked}
          onDecrease={() => setPreparationSeconds((seconds) => Math.max(0, seconds - SETTING_STEP_SECONDS))}
          onIncrease={() => setPreparationSeconds((seconds) => Math.min(60, seconds + SETTING_STEP_SECONDS))}
        />
      </View>

      <View style={styles.planCard}>
        <Text style={styles.sectionTitle}>ENTRENAMIENTOS PROGRAMADOS Y EN CURSO</Text>
        <Text style={styles.sectionDescription}>Reloj independiente: cargar o terminar un Tabata no inicia, cambia ni finaliza una sesión registrada. Gestiona los intentos y pulsa «Finalizar entreno» en la pantalla del entrenamiento.</Text>
        {scheduledLoading && <Text style={styles.sectionDescription}>Cargando entrenamientos...</Text>}
        {!!scheduledError && <Text style={styles.scheduledError}>{scheduledError}</Text>}
        {!scheduledLoading && !scheduledError && scheduledTrainings.length === 0 && (
          <Text style={styles.sectionDescription}>No hay entrenamientos programados para mostrar.</Text>
        )}
        {scheduledTrainings.map((training) => (
          <View key={training.id} style={styles.planSection}>
            <Text style={styles.planTitle}>{training.title}</Text>
            <Text style={styles.planSessionTitle}>
              {training.athleteName} · {new Date(training.date).toLocaleDateString()} · {training.status === 'IN_PROGRESS' ? 'EN CURSO' : 'PENDIENTE'}
            </Text>
            {onDeleteScheduledTraining && (
              <TouchableOpacity
                onPress={() =>
                  Alert.alert('Eliminar entrenamiento', `¿Eliminar «${training.title}»? Esta acción no se puede deshacer.`, [
                    { text: 'Cancelar', style: 'cancel' },
                    {
                      text: 'Eliminar',
                      style: 'destructive',
                      onPress: () => {
                        onDeleteScheduledTraining(training).catch((error) =>
                          Alert.alert('No se pudo eliminar', error instanceof Error ? error.message : 'Error de conexión.'),
                        );
                      },
                    },
                  ])
                }
                accessibilityLabel={`Eliminar entrenamiento ${training.title}`}
                style={{ borderColor: '#ef4444', borderWidth: 1, borderRadius: 10, padding: 10, alignItems: 'center', marginBottom: 8 }}
              >
                <Text style={{ color: '#ef4444', fontWeight: '800' }}>Eliminar entrenamiento</Text>
              </TouchableOpacity>
            )}
            {canEditScheduledBlocks && (
              <TouchableOpacity
                onPress={() => openNewScheduledBlockEditor(training)}
                disabled={(training.blocks || []).length >= 20}
                style={[
                  styles.planExerciseButton,
                  styles.addScheduledBlockButton,
                  (training.blocks || []).length >= 20 && styles.planExerciseDisabled,
                ]}
              >
                <Text style={styles.planExerciseName}>
                  {(training.blocks || []).length >= 20 ? 'Máximo 20 bloques' : 'Añadir bloque manual'}
                </Text>
              </TouchableOpacity>
            )}
            {(training.blocks || []).map((block) => {
              const isConfigured = isCompleteTabataConfig(block.tabata);
              const isSelected = selectedScheduledBlock?.trainingId === training.id &&
                selectedScheduledBlock.blockId === block.id;
              return (
                <View key={block.id} style={styles.planBlock}>
                  <Text style={styles.planBlockTitle}>{block.title} · {block.durationMinutes} min</Text>
                  {isConfigured && (
                    <Text style={styles.planExerciseDetails}>
                      {block.tabata?.workSeconds}s trabajo · {block.tabata?.rounds} rondas{block.tabata?.blocks && block.tabata.blocks > 1 ? ` · ${block.tabata.blocks} bloques` : ''} · descanso {block.tabata?.roundRestSeconds}s
                    </Text>
                  )}
                  {!isConfigured && <Text style={styles.planExerciseDetails}>{block.tabata?.advanced !== undefined ? 'Configuración avanzada inválida: revisa los tiempos. No se usará el modo básico.' : 'Pendiente de configurar en Tabata.'}</Text>}
                  <View style={styles.scheduledBlockActions}>
                    <TouchableOpacity
                      disabled={!isConfigured && block.tabata?.advanced === undefined}
                      onPress={() => loadScheduledBlock(training, block)}
                      style={[
                        styles.planExerciseButton,
                        styles.scheduledBlockLoadButton,
                        isSelected && styles.planExerciseSelected,
                        !isConfigured && styles.planExerciseDisabled,
                      ]}
                    >
                      <Text style={styles.planExerciseName}>{isSelected ? 'Tiempos cargados' : 'Cargar en Tabata'}</Text>
                    </TouchableOpacity>
                    {canEditScheduledBlocks && (
                      <TouchableOpacity
                        onPress={() => openScheduledBlockEditor(training, block)}
                        style={[styles.planExerciseButton, styles.scheduledBlockEditButton]}
                      >
                        <Text style={styles.planExerciseName}>{isConfigured ? 'Editar tiempos' : 'Configurar tiempos'}</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              );
            })}
            {(!training.blocks || training.blocks.length === 0) && (
              <Text style={styles.sectionDescription}>Este entrenamiento todavía no tiene bloques.</Text>
            )}
          </View>
        ))}
      </View>

      {!!plans.length && (
        <View style={styles.planCard}>
          <Text style={styles.sectionTitle}>ENTRENAMIENTOS POR BLOQUES</Text>
          <Text style={styles.sectionDescription}>Toca un ejercicio para cargar su configuración. El timer no se iniciará automáticamente.</Text>
          {plans.map((record) => (
            <View key={record.id} style={styles.planSection}>
              <Text style={styles.planTitle}>{record.objective || record.plan.objective}</Text>
              {(record.plan.sessions || []).map((session, sessionIndex) => (
                <View key={`${session.date}-${sessionIndex}`} style={styles.planSession}>
                  <Text style={styles.planSessionTitle}>{session.date} · {session.title}</Text>
                  {(session.blocks || []).map((block, blockIndex) => (
                    <View key={`${block.name}-${blockIndex}`} style={styles.planBlock}>
                      <Text style={styles.planBlockTitle}>{block.name} · repetir {block.repetitions ?? '?'} vez/veces</Text>
                      {block.exercises.map((exercise, exerciseIndex) => {
                        const selection: TabataExerciseSelection = {
                          planId: record.id,
                          planTitle: record.objective || record.plan.objective,
                          sessionTitle: session.title,
                          blockKey: `${record.id}:${session.date}:${blockIndex}`,
                          block,
                          exerciseIndex,
                          exercise,
                        };
                        const selected = selectedExercise?.planId === selection.planId &&
                          selectedExercise.blockKey === selection.blockKey &&
                          selectedExercise.exerciseIndex === exerciseIndex;
                        return (
                          <TouchableOpacity
                            key={`${exercise.name}-${exerciseIndex}`}
                            disabled={!exercise.timer || typeof block.repetitions !== 'number' || block.repetitions < 1}
                            onPress={() => loadPlannedExercise(selection)}
                            style={[styles.planExerciseButton, selected && styles.planExerciseSelected, !exercise.timer && styles.planExerciseDisabled]}
                          >
                            <Text style={styles.planExerciseName}>{exercise.name}</Text>
                            <Text style={styles.planExerciseDetails}>
                              {exercise.timer
                                ? `${exercise.timer.workSeconds}s · ${exercise.timer.rounds} vueltas · descanso ${exercise.timer.roundRestSeconds}s`
                                : exercise.timer ? 'Configura las repeticiones del bloque antes de cargar' : 'Plan antiguo sin parámetros Tabata'}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>
                  ))}
                  {(!session.blocks || session.blocks.length === 0) && (
                    <Text style={styles.sectionDescription}>Este plan no contiene bloques Tabata.</Text>
                  )}
                </View>
              ))}
            </View>
          ))}
        </View>
      )}
      <Modal
        visible={editingScheduledBlock !== null}
        transparent
        animationType="fade"
        onRequestClose={() => {
          if (!isSavingBlock) setEditingScheduledBlock(null);
        }}
      >
        <View style={styles.modalBackdrop}>
          <View style={styles.editorCard}>
            <Text style={styles.editorTitle}>
              {editingScheduledBlock?.block ? 'Editar bloque del entrenamiento' : 'Añadir bloque al entrenamiento'}
            </Text>
            <Text style={styles.editorSubtitle}>
              {editingScheduledBlock?.training.title}
            </Text>
            <ScrollView keyboardShouldPersistTaps="handled">
              <View style={styles.editorField}>
                <Text style={styles.editorLabel}>Nombre del bloque</Text>
                <TextInput
                  accessibilityLabel="Nombre del bloque"
                  value={blockTitleDraft}
                  onChangeText={setBlockTitleDraft}
                  maxLength={120}
                  style={styles.editorInput}
                />
              </View>
              <View style={styles.editorField}>
                <Text style={styles.editorLabel}>Duración del bloque (minutos)</Text>
                <TextInput
                  accessibilityLabel="Duración del bloque en minutos"
                  value={blockDurationDraft}
                  onChangeText={setBlockDurationDraft}
                  keyboardType="number-pad"
                  style={styles.editorInput}
                />
              </View>
              <View style={styles.editorField}>
                <Text style={styles.editorLabel}>Explicación de los ejercicios</Text>
                <TextInput
                  accessibilityLabel="Explicación de los ejercicios del bloque"
                  value={blockInstructionsDraft}
                  onChangeText={setBlockInstructionsDraft}
                  maxLength={2000}
                  multiline
                  textAlignVertical="top"
                  style={[styles.editorInput, { minHeight: 96 }]}
                />
              </View>
              <Text style={styles.editorSectionTitle}>Tiempos Tabata · opcionales hasta que quieras cargar el bloque</Text>
              {TABATA_CONFIG_FIELDS.map((field) => (
                <View key={field.key} style={styles.editorField}>
                  <Text style={styles.editorLabel}>{field.label} · {field.min}–{field.max}</Text>
                  <TextInput
                    accessibilityLabel={field.label}
                    value={tabataDraft[field.key]}
                    onChangeText={(value) => setTabataDraft((current) => ({ ...current, [field.key]: value }))}
                    keyboardType="number-pad"
                    selectTextOnFocus
                    style={styles.editorInput}
                  />
                </View>
              ))}
            </ScrollView>
            {!!tabataEditError && <Text style={styles.scheduledError}>{tabataEditError}</Text>}
            <View style={styles.editorActions}>
              <CloseButton disabled={isSavingBlock} onPress={() => setEditingScheduledBlock(null)} />
              <TouchableOpacity
                disabled={isSavingBlock}
                onPress={saveScheduledBlockConfig}
                style={[styles.editorButton, styles.editorSaveButton, isSavingBlock && styles.disabledButton]}
              >
                <Text style={styles.editorButtonText}>{isSavingBlock ? 'Guardando...' : 'Guardar bloque'}</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingBottom: 24,
  },
  intro: {
    marginBottom: 14,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconBadge: {
    width: 44,
    height: 44,
    borderRadius: 13,
    backgroundColor: '#082f49',
    borderWidth: 1,
    borderColor: '#075985',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 12,
  },
  titleCopy: {
    flex: 1,
  },
  title: {
    color: '#f8fafc',
    fontSize: 15,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  subtitle: {
    color: '#94a3b8',
    fontSize: 12,
    marginTop: 3,
  },
  timerCard: {
    alignItems: 'center',
    backgroundColor: '#0b111e',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#1e293b',
    padding: 22,
    marginBottom: 16,
  },
  selectedExerciseCard: {
    backgroundColor: '#0c2533',
    borderRadius: 14,
    borderWidth: 1,
    borderColor: '#075985',
    padding: 14,
    marginBottom: 14,
  },
  selectedExerciseLabel: {
    color: '#7dd3fc',
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  selectedExerciseTitle: {
    color: '#bae6fd',
    fontSize: 11,
    fontWeight: '800',
    marginTop: 5,
  },
  selectedExerciseName: {
    color: '#f8fafc',
    fontSize: 16,
    fontWeight: '900',
    marginTop: 4,
  },
  selectedExerciseCopy: {
    color: '#cbd5e1',
    fontSize: 12,
    lineHeight: 18,
    marginTop: 8,
  },
  nextExerciseCopy: {
    color: '#38bdf8',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 10,
  },
  phaseLabel: {
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 1.5,
    marginBottom: 8,
  },
  clock: {
    color: '#f8fafc',
    fontSize: 88,
    lineHeight: 96,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
    letterSpacing: -1,
  },
  roundLabel: {
    color: '#94a3b8',
    fontSize: 13,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginTop: 4,
    marginBottom: 6,
  },
  totalTimeLabel: {
    color: '#38bdf8',
    fontSize: 14,
    fontWeight: '800',
    marginBottom: 14,
  },
  totalSummaryPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#082f49',
    borderColor: '#0ea5e950',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 9,
    marginBottom: 12,
  },
  totalSummaryText: {
    color: '#e0f2fe',
    fontSize: 13,
    fontWeight: '800',
  },
  progressTrack: {
    width: '100%',
    height: 6,
    backgroundColor: '#1e293b',
    borderRadius: 3,
    overflow: 'hidden',
    marginBottom: 20,
  },
  progressFill: {
    height: '100%',
    borderRadius: 3,
  },
  actions: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  mainButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 14,
    borderRadius: 12,
    gap: 8,
  },
  startButton: {
    backgroundColor: '#0284c7',
  },
  pauseButton: {
    backgroundColor: '#d97706',
  },
  mainButtonText: {
    color: '#fff',
    fontSize: 15,
    fontWeight: '800',
  },
  resetButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 18,
    paddingVertical: 14,
    borderRadius: 12,
    backgroundColor: '#1e293b',
    borderWidth: 1,
    borderColor: '#334155',
    gap: 6,
  },
  resetButtonText: {
    color: '#cbd5e1',
    fontSize: 14,
    fontWeight: '700',
  },
  settingsCard: {
    backgroundColor: '#0b111e',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#1e293b',
    padding: 18,
    marginBottom: 16,
  },
  planCard: {
    backgroundColor: '#0b111e',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#1e293b',
    padding: 18,
    marginBottom: 16,
  },
  planSection: {
    marginTop: 14,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
  },
  planTitle: {
    color: '#e2e8f0',
    fontSize: 14,
    fontWeight: '800',
  },
  planSession: {
    marginTop: 10,
  },
  planSessionTitle: {
    color: '#38bdf8',
    fontSize: 11,
    fontWeight: '700',
    marginTop: 4,
    marginBottom: 8,
  },
  planBlock: {
    marginTop: 8,
    backgroundColor: '#111c2e',
    borderRadius: 12,
    padding: 12,
  },
  planBlockTitle: {
    color: '#cbd5e1',
    fontSize: 12,
    fontWeight: '700',
    marginBottom: 8,
  },
  planExerciseButton: {
    backgroundColor: '#0f172a',
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#1e293b',
    padding: 10,
    marginTop: 6,
  },
  planExerciseSelected: {
    borderColor: '#0284c7',
    backgroundColor: '#0c2533',
  },
  planExerciseDisabled: {
    opacity: 0.45,
  },
  planExerciseName: {
    color: '#e2e8f0',
    fontSize: 12,
    fontWeight: '700',
  },
  planExerciseDetails: {
    color: '#64748b',
    fontSize: 10,
    marginTop: 3,
  },
  scheduledError: {
    color: '#f87171',
    fontSize: 11,
    marginTop: 8,
  },
  addScheduledBlockButton: {
    backgroundColor: '#075985',
    borderColor: '#0284c7',
    alignItems: 'center',
    marginBottom: 10,
  },
  scheduledBlockActions: {
    flexDirection: 'row',
    gap: 8,
    marginTop: 8,
  },
  scheduledBlockLoadButton: {
    flex: 1,
  },
  scheduledBlockEditButton: {
    backgroundColor: '#1e293b',
    borderColor: '#334155',
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'center',
    padding: 20,
  },
  editorCard: {
    maxHeight: '90%',
    backgroundColor: '#0b111e',
    borderRadius: 18,
    borderWidth: 1,
    borderColor: '#1e293b',
    padding: 20,
  },
  editorTitle: {
    color: '#f8fafc',
    fontSize: 16,
    fontWeight: '900',
  },
  editorSubtitle: {
    color: '#38bdf8',
    fontSize: 12,
    fontWeight: '700',
    marginTop: 4,
    marginBottom: 14,
  },
  editorField: {
    marginBottom: 12,
  },
  editorLabel: {
    color: '#cbd5e1',
    fontSize: 11,
    fontWeight: '700',
    marginBottom: 6,
  },
  editorInput: {
    backgroundColor: '#111c2e',
    borderRadius: 10,
    borderWidth: 1,
    borderColor: '#1e293b',
    color: '#f8fafc',
    fontSize: 13,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  editorSectionTitle: {
    color: '#94a3b8',
    fontSize: 11,
    fontWeight: '900',
    letterSpacing: 0.5,
    marginTop: 8,
    marginBottom: 10,
  },
  editorActions: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 14,
  },
  editorButton: {
    flex: 1,
    borderRadius: 10,
    paddingVertical: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  editorCancelButton: {
    backgroundColor: '#1e293b',
  },
  editorSaveButton: {
    backgroundColor: '#0284c7',
  },
  editorButtonText: {
    color: '#fff',
    fontSize: 12,
    fontWeight: '800',
  },
  sectionTitle: {
    color: '#94a3b8',
    fontSize: 12,
    fontWeight: '900',
    letterSpacing: 0.8,
  },
  sectionDescription: {
    color: '#64748b',
    fontSize: 11,
    marginTop: 5,
    marginBottom: 8,
  },
  setting: {
    minHeight: 54,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  settingLabel: {
    color: '#e2e8f0',
    fontSize: 13,
    fontWeight: '700',
  },
  settingControls: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  adjustButton: {
    width: 32,
    height: 32,
    borderRadius: 9,
    backgroundColor: '#172033',
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabledButton: {
    opacity: 0.45,
  },
  settingValueWrap: {
    minWidth: 50,
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 4,
  },
  settingValue: {
    color: '#f8fafc',
    fontSize: 16,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  settingUnit: {
    color: '#64748b',
    fontSize: 10,
  },
});
