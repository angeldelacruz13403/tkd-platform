import { shareTrainingPdf } from './training-pdf';
import AppUpdates, { hasActiveTraining, useUpdateTrainingBlock } from './AppUpdates';
import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  TouchableOpacity,
  TextInput,
  Modal,
  ActivityIndicator,
  Animated,
  FlatList,
  AppState,
  NativeModules,
  Platform,
  KeyboardAvoidingView,
  Image,
  Alert,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useKeepAwake } from 'expo-keep-awake';
import { Ionicons, MaterialCommunityIcons, FontAwesome5 } from '@expo/vector-icons';
import * as Location from 'expo-location';
import {
  getApiUrl,
  setApiUrl,
  DEFAULT_API_URL,
  fetchApi,
  requestAICoachAdvice,
  syncTrainingToCloud,
  streamLiveTelemetryToCloud,
  loginToApi,
  registerAthleteInApi,
  refreshApiSession,
  fetchOwnAthleteProfile,
  setApiToken,
  fetchAthletesFromApi,
  fetchTrainingHistoryFromApi,
  fetchPublishedAIPlans,
  fetchAssignedCorrectiveWork,
  updateAthleteCorrectiveWork,
  updateTrainingInApi,
  deleteTrainingInApi,
} from './api';
import ProfileCompletionModal from './ProfileCompletionModal';
import MoreFunctions from './MoreFunctions';
import CloseButton from './CloseButton';
import { advertisesHeartRateService, useBleHeartRate } from './ble';
import {
  clearHealthSession,
  unregisterHealthBackgroundSync,
} from './healthSync';
import TrainerApp from './TrainerApp';
import AdminApp from './AdminApp';
import RealtimePpmChart from './RealtimePpmChart';
import UpcomingTrainings, { LiveBlockTelemetry } from './UpcomingTrainings';
import ClubHub from './ClubHub';
import GamificationProgram from './GamificationProgram';
import ReadinessScreen from './ReadinessScreen';
import DrillLibrary from './DrillLibrary';
import TabataTimer, { type TabataExerciseSelection } from './TabataTimer';
import type { AdvancedTabataConfig } from './advanced-tabata';
import WorkoutSessionScreen from './WorkoutSessionScreen';
import OnboardingModal from './OnboardingModal';
import TrainingHeartRateDetail from './TrainingHeartRateDetail';
import type { HeartRateSample } from './training-heart-rate';
import { attemptLabel, sourceBlockIndex, type TrainingBlockMetric } from './training-execution';
import type { Workout } from './UpcomingTrainings';
import type { AITrainingPlanRecord, ScheduledTraining, ScheduledTrainingBlock } from './ai-workout';
import { summarizeTrainingActivity } from './training-activity';

// appMode se determina automáticamente tras el login según el rol del usuario

// ─── Foreground Service helper (Android) ──────────────────────────────────────
// Keeps the process alive when the screen is off so BLE stays connected
// and JS timers keep running.
const TrainingService = NativeModules.TrainingService;

async function startForegroundService() {
  if (Platform.OS !== 'android' || !TrainingService) return;
  try { await TrainingService.startTrainingService(); } catch (e) { console.warn('[FG-Service] start failed:', e); }
}

async function stopForegroundService() {
  if (Platform.OS !== 'android' || !TrainingService) return;
  try { await TrainingService.stopTrainingService(); } catch (e) { console.warn('[FG-Service] stop failed:', e); }
}

// Data Types
type ActiveTab = 'telemetry' | 'training' | 'tabata' | 'history' | 'ai' | 'profile' | 'club' | 'readiness' | 'family';
type TrainingMode = 'physical' | 'technical' | 'tactical' | 'round-races' | 'combat';
type RacePhase = 'idle' | 'round' | 'rest' | 'long-rest' | 'ready';

const RACE_ROUND_SECONDS = 120;
const RACE_REST_SECONDS = 60;
const RACE_LONG_REST_SECONDS = 180;

const TRAINING_MODES: Array<{ key: TrainingMode; label: string; description: string; icon: keyof typeof MaterialCommunityIcons.glyphMap }> = [
  { key: 'physical', label: 'Físico', description: 'Fuerza, potencia y capacidad anaeróbica', icon: 'dumbbell' },
  { key: 'technical', label: 'Técnico', description: 'Técnica, precisión y combinaciones', icon: 'karate' },
  { key: 'tactical', label: 'Táctico', description: 'Distancia, lectura y toma de decisiones', icon: 'strategy' },
  { key: 'round-races', label: 'Carreras por asaltos', description: 'Intervalos estructurados por asalto', icon: 'timer-outline' },
  { key: 'combat', label: 'Combate', description: 'Entrenamiento táctico de combate', icon: 'sword-cross' },
];

interface AthleteBio {
  id: string;
  name: string;
  category: string;
  club: string;
  belt: string;
  weight: number;
  height: number;
  maxBpm: number;
  maxBpmSource: 'personal' | 'estimated' | 'unavailable';
  restBpm: number;
  vo2max: number;
  readiness: number;
  favouriteKick: string;
  record: { wins: number; losses: number };
}

interface TrainingHistoryEntry {
  id: string;
  athleteId: string;
  athleteName?: string;
  title: string;
  date: string;
  durationMinutes: number;
  avgHeartRateBpm: number;
  maxHeartRateBpm: number;
  trimpScore: number;
  rpeScore?: number;
  bpmSeries?: HeartRateSample[];
  heartRateZones?: {
    zone1RecoveryMin: number;
    zone2AerobicMin: number;
    zone3TempoMin: number;
    zone4ThresholdMin: number;
    zone5AnaerobicMin: number;
  };
  blockMetrics?: TrainingBlockMetric[];
  type: string;
  status: string;
}

// ─── Perfil de atleta por defecto ─── Se rellena desde el panel web / Supabase
const DEFAULT_ATHLETE: AthleteBio = {
  id: 'unassigned',
  name: 'Atleta',
  category: 'Sin categoría',
  club: 'Sin club',
  belt: 'Sin grado',
  weight: 0,
  height: 0,
  maxBpm: 0,
  maxBpmSource: 'unavailable',
  restBpm: 0,
  vo2max: 0,
  readiness: 0,
  favouriteKick: 'Sin definir',
  record: { wins: 0, losses: 0 },
};

export default function App() {
  useKeepAwake();

  // 'athlete' | 'coach' | 'admin' — se asigna automáticamente tras el login
  const [appMode, setAppMode] = useState<'athlete' | 'coach' | 'admin'>('athlete');
  const [currentTab, setCurrentTab] = useState<ActiveTab>('training');
  const [moreVisible, setMoreVisible] = useState(false);
  const [moreRefreshing, setMoreRefreshing] = useState(false);
  const [moreError, setMoreError] = useState('');
  const moreRefreshInFlight = useRef(false);
  const [clubAccess, setClubAccess] = useState(false);
  const [clubAccessError, setClubAccessError] = useState('');
  const [profileRefresh, setProfileRefresh] = useState(0);
  const [dailyReadiness, setDailyReadiness] = useState<{ score: number; estimated: boolean } | null>(null);
  const [readinessError, setReadinessError] = useState('');
  const [currentAthlete, setCurrentAthlete] = useState<AthleteBio>(DEFAULT_ATHLETE);
  const [authenticatedUser, setAuthenticatedUser] = useState<any>(null);
  const [trainingHistory, setTrainingHistory] = useState<TrainingHistoryEntry[]>([]);
  const [trainingHistoryLoading, setTrainingHistoryLoading] = useState(false);
  const [trainingHistoryError, setTrainingHistoryError] = useState('');
  const [trainingHistoryRefresh, setTrainingHistoryRefresh] = useState(0);
  const [expandedTrainingId, setExpandedTrainingId] = useState<string | null>(null);
  const [heartRateDetail, setHeartRateDetail] = useState<TrainingHistoryEntry | null>(null);
  const trainingActivity = summarizeTrainingActivity(trainingHistory);
  const [aiPlans, setAiPlans] = useState<any[]>([]);
  const [scheduledTrainings, setScheduledTrainings] = useState<ScheduledTraining[]>([]);
  const [scheduledTabataLoading, setScheduledTabataLoading] = useState(false);
  const [scheduledTabataError, setScheduledTabataError] = useState('');
  const [tabataInitialSelection, setTabataInitialSelection] = useState<TabataExerciseSelection | null>(null);
  const [correctiveWorks, setCorrectiveWorks] = useState<any[]>([]);
  const [aiTrainingLoading, setAiTrainingLoading] = useState(false);
  const [aiTrainingError, setAiTrainingError] = useState('');
  const [loginIdentifier, setLoginIdentifier] = useState('');
  const [registerMode, setRegisterMode] = useState(false);
  const [registerName, setRegisterName] = useState('');
  const [registerBirth, setRegisterBirth] = useState('');
  const [profileModalVisible, setProfileModalVisible] = useState(false);
  const [loginPassword, setLoginPassword] = useState('');
  const [loginError, setLoginError] = useState('');
  const [isLoggingIn, setIsLoggingIn] = useState(false);

  const mapApiAthleteToBio = (athlete: any): AthleteBio => ({
    id: athlete.id || 'unknown',
    name: athlete.fullName || athlete.name || 'Atleta',
    category: athlete.category || 'Sin categoría',
    club: athlete.clubName || athlete.club || 'Sin club',
    belt: athlete.beltRank || athlete.belt || 'Sin grado',
    weight: Number(athlete.weightKg || 0),
    height: Number(athlete.heightCm || 0),
    maxBpm: Number(athlete.maxHeartRateBpm || athlete.maxBpm || 0),
    maxBpmSource: athlete.maxHeartRateSource || (athlete.maxHeartRateBpm > 0 ? 'personal' : 'unavailable'),
    restBpm: Number(athlete.restingHeartRateBpm || athlete.restBpm || 0),
    vo2max: Number(athlete.vo2MaxEstimate || athlete.vo2max || 0),
    readiness: Number(athlete.readinessScore || athlete.readiness || 0),
    favouriteKick: athlete.stats?.favouriteTechnique || athlete.favouriteKick || 'Sin definir',
    record: {
      wins: Number(athlete.stats?.matchesWon ?? athlete.record?.wins ?? 0),
      losses: Number(
        (athlete.stats?.matchesPlayed ?? athlete.record?.losses ?? 0) -
        (athlete.stats?.matchesWon ?? athlete.record?.wins ?? 0)
      ),
    },
  });

  const loadAthleteProfile = async (nameHint?: string) => {
    try {
      const athletes = await fetchAthletesFromApi();
      if (!athletes || athletes.length === 0) {
        setCurrentAthlete(DEFAULT_ATHLETE);
        return;
      }

      const selected = athletes.find((athlete: any) => athlete.userId === nameHint);
      setCurrentAthlete(selected ? mapApiAthleteToBio(selected) : DEFAULT_ATHLETE);
    } catch {
      setCurrentAthlete(DEFAULT_ATHLETE);
    }
  };

  const handleLogin = async () => {
    const normalizedIdentifier = loginIdentifier.trim();

    if (!normalizedIdentifier || !loginPassword.trim()) {
      setLoginError('Introduce usuario y contraseña para continuar.');
      return;
    }

    setIsLoggingIn(true);
    setLoginError('');

    try {
      const result = await loginToApi(normalizedIdentifier, loginPassword.trim());
      await startSession(result, normalizedIdentifier);
    } catch (error: any) {
      setLoginError(error?.message || 'No se pudo iniciar sesión con la API.');
      setAuthenticatedUser(null);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleRegisterAthlete = async () => {
    const username = loginIdentifier.trim().toLowerCase();
    const birth = registerBirth.trim();
    if (!registerName.trim() || !username || !loginPassword || !birth) {
      setLoginError('Nombres y apellidos, usuario, fecha de nacimiento y contraseña son obligatorios.');
      return;
    }
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) {
      setLoginError('El usuario debe tener entre 3 y 32 caracteres: letras, números, punto, guion o guion bajo.');
      return;
    }
    if (loginPassword.length < 8) {
      setLoginError('La contraseña debe tener al menos 8 caracteres.');
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(birth)) {
      setLoginError('La fecha de nacimiento debe tener el formato AAAA-MM-DD, por ejemplo 2000-05-20.');
      return;
    }
    setIsLoggingIn(true);
    setLoginError('');
    try {
      const result = await registerAthleteInApi({
        fullName: registerName.trim(),
        username,
        password: loginPassword,
        dateOfBirth: birth,
      });
      await startSession(result, username);
      setRegisterMode(false);
    } catch (error: any) {
      setLoginError(error?.message || 'No se pudo crear la cuenta.');
      setAuthenticatedUser(null);
    } finally {
      setIsLoggingIn(false);
    }
  };

  const startSession = async (result: Awaited<ReturnType<typeof loginToApi>>, fallbackName: string) => {
    {
      if (!['ATHLETE', 'COACH', 'CLUB', 'ADMIN'].includes(result.user?.role || '')) throw new Error('Esta cuenta no tiene acceso a los módulos internos de la app.');
      setTrainingHistory([]); setScheduledTrainings([]); setAiPlans([]); setCorrectiveWorks([]);
      setHeartRateDetail(null); setCurrentAthlete(DEFAULT_ATHLETE); setClubAccess(false);
      setCurrentTab('training'); setMoreVisible(false);
      setApiToken(result.token);
      const user = result.user;
      setAuthenticatedUser({ ...user, profile: result.profile });
      const userRole = user?.role;
      if (userRole === 'ADMIN') {
        setAppMode('admin');
      } else if (userRole === 'CLUB') {
        setAppMode('coach');
      } else {
        setAppMode('athlete');
        if (result.profile?.athleteId) {
          setCurrentAthlete((prev) => ({
            ...prev,
            id: result.profile.athleteId,
            name: result.profile.athleteName || user?.name || prev.name,
            maxBpm: Number(result.profile.maxHeartRateBpm) || 0,
            maxBpmSource: Number(result.profile.maxHeartRateBpm) > 0 ? 'personal' : 'unavailable',
            restBpm: Number(result.profile.restingHeartRateBpm) || 0,
            club: result.profile.clubId || prev.club,
          }));
        }
        await loadAthleteProfile(user?.id);
        if (result.profile?.athleteId && userRole === 'ATHLETE') {
          fetchOwnAthleteProfile()
            .then((own) => { if (!own.profileCompleted) setProfileModalVisible(true); })
            .catch(() => {});
        }
      }
    }
  };

  const openMoreFunctions = async () => {
    setMoreVisible(true);
    if (moreRefreshInFlight.current) return;
    moreRefreshInFlight.current = true;
    setMoreRefreshing(true);
    setMoreError('');
    const userId = authenticatedUser?.id || '';
    try {
      const session = await refreshApiSession(userId);
      setAuthenticatedUser((current: any) => current?.id === userId ? { ...session.user, profile: session.profile } : current);
      setClubAccessError('');
    } catch (error: unknown) {
      setMoreError(`No se pudieron actualizar los permisos: ${error instanceof Error ? error.message : 'Inténtalo de nuevo.'}`);
    } finally {
      moreRefreshInFlight.current = false;
      setMoreRefreshing(false);
    }
  };

  useEffect(() => {
    setClubAccess(false); setClubAccessError('');
    if (authenticatedUser?.role !== 'ATHLETE' || !authenticatedUser.profile?.athleteId) return;
    let active = true;
    fetchOwnAthleteProfile().then((own) => {
      if (!active) return;
      setClubAccess(own.clubAccess === true);
      setCurrentAthlete((previous) => ({ ...previous, id: own.id, club: own.clubId ? previous.club : own.declaredClubName || 'Sin club', category: own.category || previous.category, belt: own.beltRank || previous.belt, weight: own.weightKg, height: own.heightCm }));
    }).catch((cause: unknown) => { if (active) setClubAccessError(cause instanceof Error ? cause.message : 'No se pudo verificar el club.'); });
    return () => { active = false; };
  }, [authenticatedUser?.id, profileRefresh]);

  useEffect(() => {
    if (currentTab !== 'profile' || !authenticatedUser || currentAthlete.id === 'unassigned') return;
    let active = true;
    setDailyReadiness(null);
    setReadinessError('');
    fetchApi(`athlete/daily-status?athleteId=${encodeURIComponent(currentAthlete.id)}`)
      .then((result) => {
        if (!active) return;
        const scores = result.data?.scores;
        if (typeof scores?.readinessScore === 'number' && Number.isFinite(scores.readinessScore)) {
          setDailyReadiness({ score: scores.readinessScore, estimated: Boolean(scores.inputsEstimated) });
        }
      })
      .catch((error: unknown) => { if (active) setReadinessError(error instanceof Error ? error.message : 'No se pudo cargar el readiness.'); });
    return () => { active = false; };
  }, [currentTab, authenticatedUser, currentAthlete.id]);

  useEffect(() => {
    const isStaffUser = ['ADMIN', 'COACH', 'CLUB'].includes(authenticatedUser?.role || '');
    if ((currentTab !== 'history' && currentTab !== 'ai') || !authenticatedUser || (!isStaffUser && currentAthlete.id === 'unassigned')) return;
    let active = true;
    setTrainingHistoryLoading(true);
    setTrainingHistoryError('');
    fetchTrainingHistoryFromApi()
      .then((records) => {
        if (active) {
          setTrainingHistory(records.filter((record: TrainingHistoryEntry) =>
            record.status === 'COMPLETED' && (isStaffUser || record.athleteId === currentAthlete.id)
          ));
        }
      })
      .catch((error: unknown) => {
        if (active) setTrainingHistoryError(error instanceof Error ? error.message : 'No se pudo cargar el historial.');
      })
      .finally(() => { if (active) setTrainingHistoryLoading(false); });
    return () => { active = false; };
  }, [currentTab, authenticatedUser, currentAthlete.id, trainingHistoryRefresh]);

  useEffect(() => {
    if ((currentTab !== 'ai' && currentTab !== 'tabata') || !authenticatedUser || currentAthlete.id === 'unassigned') return;
    let active = true;
    setAiTrainingLoading(true);
    setAiTrainingError('');
    Promise.all([
      fetchPublishedAIPlans(currentAthlete.id),
      fetchAssignedCorrectiveWork(currentAthlete.id),
    ])
      .then(([plans, works]) => {
        if (active) {
          setAiPlans(plans);
          setCorrectiveWorks(works);
        }
      })
      .catch((error: unknown) => {
        if (active) setAiTrainingError(error instanceof Error ? error.message : 'No se pudo cargar el entrenamiento.');
      })
      .finally(() => { if (active) setAiTrainingLoading(false); });
    return () => { active = false; };
  }, [currentTab, authenticatedUser, currentAthlete.id]);

  useEffect(() => {
    if (currentTab !== 'tabata' || !authenticatedUser || currentAthlete.id === 'unassigned') return;
    let active = true;
    setScheduledTabataLoading(true);
    setScheduledTabataError('');
    fetchTrainingHistoryFromApi()
      .then((records) => {
        if (!active) return;
        const upcoming = records
          .filter((record) =>
            (record.status === 'SCHEDULED' || record.status === 'IN_PROGRESS') &&
            (appMode !== 'athlete' || record.athleteId === currentAthlete.id)
          )
          .sort((first, second) => Date.parse(first.date) - Date.parse(second.date));
        setScheduledTrainings(upcoming);
      })
      .catch((error: unknown) => {
        if (active) setScheduledTabataError(error instanceof Error ? error.message : 'No se pudieron cargar los entrenamientos programados.');
      })
      .finally(() => {
        if (active) setScheduledTabataLoading(false);
      });
    return () => { active = false; };
  }, [currentTab, authenticatedUser, currentAthlete.id, appMode, trainingHistoryRefresh]);

  const saveScheduledTrainingBlocks = async (
    training: ScheduledTraining,
    blocks: ScheduledTrainingBlock[],
  ) => {
    if (training.status !== 'SCHEDULED') throw new Error('Solo se pueden editar entrenamientos programados pendientes.');
    const result = await updateTrainingInApi({ id: training.id, blocks });
    setScheduledTrainings((current) => current.map((item) => item.id === training.id ? result.data : item));
  };

  const deleteScheduledTraining = async (training: ScheduledTraining) => {
    await deleteTrainingInApi(training.id);
    setScheduledTrainings((current) => current.filter((item) => item.id !== training.id));
  };

  const confirmDeleteCompletedTraining = (session: { id: string; title?: string }) => {
    Alert.alert('Eliminar entrenamiento', `¿Eliminar «${session.title || 'Entrenamiento'}» del historial? Esta acción no se puede deshacer.`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Eliminar',
        style: 'destructive',
        onPress: async () => {
          try {
            await deleteTrainingInApi(session.id);
            setTrainingHistory((current) => current.filter((item) => item.id !== session.id));
          } catch (error) {
            Alert.alert('No se pudo eliminar', error instanceof Error ? error.message : 'Error de conexión.');
          }
        },
      },
    ]);
  };

  const updateCorrectiveWorkStatus = async (workId: string, status: 'IN_PROGRESS' | 'COMPLETED') => {
    try {
      await updateAthleteCorrectiveWork({ athleteId: currentAthlete.id, workId, status });
      const works = await fetchAssignedCorrectiveWork(currentAthlete.id);
      setCorrectiveWorks(works);
    } catch (error) {
      setAiTrainingError(error instanceof Error ? error.message : 'No se pudo actualizar el trabajo.');
    }
  };

  // ─── BLE Hook ─────────────────────────────────────────────────────────────
  const ble = useBleHeartRate();
  const [bleScanModalVisible, setBleScanModalVisible] = useState(false);

  // ─── Telemetry State ──────────────────────────────────────────────────────
  const [isTelemetryRunning, setIsTelemetryRunning] = useState(false);
  const [trainingMode, setTrainingMode] = useState<TrainingMode>('physical');
  const [advancedTabataRequest, setAdvancedTabataRequest] = useState<{ config: AdvancedTabataConfig; requestId: number; onComplete?: () => void } | null>(null);
  const [isTrainingRunning, setIsTrainingRunning] = useState(false);
  const [trainingElapsed, setTrainingElapsed] = useState(0);
  const trainingStartedAtRef = useRef<number | null>(null);   // timestamp when training started
  const sessionStartedAtRef = useRef<number | null>(null);    // timestamp when BLE session started
  const [racePhase, setRacePhase] = useState<RacePhase>('idle');
  const [raceRound, setRaceRound] = useState(0);
  const [raceTimeLeft, setRaceTimeLeft] = useState(0);
  const [raceDistanceMeters, setRaceDistanceMeters] = useState(0);
  const [raceSpeedMps, setRaceSpeedMps] = useState(0);
  const [raceRecoveryStartBpm, setRaceRecoveryStartBpm] = useState(0);
  const [raceRecoveryDropBpm, setRaceRecoveryDropBpm] = useState(0);
  const [raceRecoveryAssessment, setRaceRecoveryAssessment] = useState('');
  const [raceRecoveryPlan, setRaceRecoveryPlan] = useState('');
  const [trainingError, setTrainingError] = useState('');
  const raceBpmSamplesRef = useRef<number[]>([]);
  const generalBpmSamplesRef = useRef<number[]>([]);
  const raceLocationRef = useRef<Location.LocationSubscription | null>(null);
  const lastRaceLocationRef = useRef<Location.LocationObject | null>(null);
  // currentBpm viene de BLE; si no hay conexión BLE usamos null
  const currentBpm: number = ble.bpm ?? 0;
  const [sessionDuration, setSessionDuration] = useState(0); // seconds
  const [trimpScore, setTrimpScore] = useState(0);
  const pulseAnim = useRef(new Animated.Value(1)).current;

  // AI Assistant State
  const [aiGenerating, setAiGenerating] = useState(false);
  const [aiAdvice, setAiAdvice] = useState<string | null>(
    'Esperando datos reales de una sesión para generar una recomendación.'
  );

  // API Config Modal State
  const [apiUrlModalVisible, setApiUrlModalVisible] = useState(false);
  const [inputApiUrl, setInputApiUrl] = useState(getApiUrl());

  // ─── Heartbeat animation — driven by real BLE BPM ─────────────────────────
  const isConnected = ble.status === 'connected';

  useEffect(() => {
    if (!isConnected || !ble.bpm) return;
    const pulse = Animated.loop(
      Animated.sequence([
        Animated.timing(pulseAnim, {
          toValue: 1.25,
          duration: 60000 / (ble.bpm * 2), // ritmo real del corazón
          useNativeDriver: true,
        }),
        Animated.timing(pulseAnim, {
          toValue: 1,
          duration: 60000 / (ble.bpm * 2),
          useNativeDriver: true,
        }),
      ])
    );
    pulse.start();
    return () => pulse.stop();
  }, [isConnected, ble.bpm]);

  const [isTransmittingLive, setIsTransmittingLive] = useState(false);
  const [scheduledWorkoutRunning, setScheduledWorkoutRunning] = useState(false);
  const [scheduledWorkout, setScheduledWorkout] = useState<Workout | null>(null);
  const [scheduledWorkoutElapsed, setScheduledWorkoutElapsed] = useState(0);
  const [scheduledWorkoutBlockIndex, setScheduledWorkoutBlockIndex] = useState(0);
  const [scheduledWorkoutBlockCompleted, setScheduledWorkoutBlockCompleted] = useState(false);
  const [finishScheduledBlockRequest, setFinishScheduledBlockRequest] = useState(0);
  const [addExtraBlockRequest, setAddExtraBlockRequest] = useState(0);
  const [startManualWorkoutRequest, setStartManualWorkoutRequest] = useState<{ requestId: number; title: string; type: string; durationMinutes: number } | null>(null);
  const [scheduledExtraBlocks, setScheduledExtraBlocks] = useState<Array<{ id: string; title: string; durationMinutes: number; instructions?: string }>>([]);
  const [finishScheduledWorkoutRequest, setFinishScheduledWorkoutRequest] = useState<{ requestId: number; extraBlockNames?: Record<string, string> }>({ requestId: 0 });
  const [scheduledWorkoutFinishing, setScheduledWorkoutFinishing] = useState(false);
  const [selectScheduledBlockRequest, setSelectScheduledBlockRequest] = useState<{ index: number; requestId: number } | null>(null);
  const [scheduledAwaitingBlock, setScheduledAwaitingBlock] = useState(false);
  const [scheduledAttemptId, setScheduledAttemptId] = useState<string>();
  const [scheduledTimer, setScheduledTimer] = useState<import('./synchronized-tabata').SynchronizedTabata>();
  const [workoutScreenVisible, setWorkoutScreenVisible] = useState(false);
  useUpdateTrainingBlock(isTrainingRunning || scheduledWorkoutRunning);
  const scheduledBlockTelemetryRef = useRef<LiveBlockTelemetry | null>(null);
  const [lastCloudSyncAt, setLastCloudSyncAt] = useState<string | null>(null);
  const [syncFeedbackMessage, setSyncFeedbackMessage] = useState<string>('');
  const [liveTelemetryError, setLiveTelemetryError] = useState<string>('');
  const liveTelemetrySnapshotRef = useRef<any>(null);
  const telemetryRequestInFlightRef = useRef(false);
  const lastProgressSentAtRef = useRef(0);
  const lastProgressAttemptIdRef = useRef('');
  const transmitLatestSampleRef = useRef<() => Promise<void>>(async () => {});

  liveTelemetrySnapshotRef.current = {
    athleteId: currentAthlete.id && currentAthlete.id !== 'unassigned'
      ? currentAthlete.id
      : authenticatedUser?.profile?.athleteId || '',
    athleteName: currentAthlete.name && currentAthlete.name !== 'Atleta'
      ? currentAthlete.name
      : authenticatedUser?.profile?.athleteName || authenticatedUser?.name || 'Atleta TKD',
    isConnected,
    isTrainingRunning: isTrainingRunning || scheduledWorkoutRunning,
    currentBpm,
    maxBpm: currentAthlete.maxBpm,
    trimpScore,
    sessionDurationSec: scheduledBlockTelemetryRef.current
      ? scheduledBlockTelemetryRef.current.elapsedSeconds
      : isTrainingRunning ? trainingElapsed : sessionDuration,
    trainingMode: scheduledBlockTelemetryRef.current?.trainingMode || trainingMode,
    batteryLevel: ble.batteryLevel,
    blockTelemetry: scheduledBlockTelemetryRef.current,
  };

  // Sesión timer — solo corre cuando BLE conectado (timestamp-based para segundo plano)
  useEffect(() => {
    if (!isConnected) {
      sessionStartedAtRef.current = null;
      return;
    }
    if (!sessionStartedAtRef.current) sessionStartedAtRef.current = Date.now() - sessionDuration * 1000;
    const interval = setInterval(() => {
      if (!sessionStartedAtRef.current) return;
      const newDuration = Math.floor((Date.now() - sessionStartedAtRef.current) / 1000);
      setSessionDuration(newDuration);
      // Actualiza TRIMP cada segundo: hr_ratio * duration_fraction
      const latest = liveTelemetrySnapshotRef.current;
      if (latest?.currentBpm && latest.maxBpm > 0) {
        const hrRatio = latest.currentBpm / latest.maxBpm;
        setTrimpScore((prev) => Math.round(prev + (1 / 60) * hrRatio * 1.92 * Math.exp(1.67 * hrRatio)));
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [isConnected]);

  // ─── Transmisión en tiempo real de PPM al servidor (telemetría simultánea) ──
  useEffect(() => {
    let active = true;
    const transmitLatestSample = async () => {
      const sample = liveTelemetrySnapshotRef.current;
      if (!sample || telemetryRequestInFlightRef.current) return;
      if (!sample.isConnected && !sample.isTrainingRunning) {
        setIsTransmittingLive(false);
        return;
      }
      if (!sample.athleteId || (sample.currentBpm <= 0 && !sample.blockTelemetry)) {
        setIsTransmittingLive(false);
        return;
      }

      const percentage = sample.maxBpm > 0 ? Math.round((sample.currentBpm / sample.maxBpm) * 100) : 0;
      const liveZone = sample.maxBpm <= 0 ? { zone: 'Z0', name: 'Sin FC máxima', color: '#64748b' }
        : percentage < 60 ? { zone: 'Z1', name: 'Recuperación', color: '#38bdf8' }
        : percentage < 70 ? { zone: 'Z2', name: 'Aeróbico Ligero', color: '#34d399' }
          : percentage < 80 ? { zone: 'Z3', name: 'Tempo / Resistencia', color: '#fbbf24' }
            : percentage < 90 ? { zone: 'Z4', name: 'Umbral Anaeróbico', color: '#fb923c' }
              : { zone: 'Z5', name: 'Anaeróbico Láctico', color: '#f43f5e' };

      const sendProgress = sample.blockTelemetry && (sample.blockTelemetry.currentBlock.id !== lastProgressAttemptIdRef.current || Date.now() - lastProgressSentAtRef.current >= 5000);
      telemetryRequestInFlightRef.current = true;
      try {
        const result = await streamLiveTelemetryToCloud({
          athleteId: sample.athleteId,
          athleteName: sample.athleteName,
          currentBpm: sample.isConnected ? sample.currentBpm : 0,
          maxHeartRateBpm: sample.maxBpm,
          zone: liveZone.zone,
          zoneName: liveZone.name,
          zoneColor: liveZone.color,
          trimpScore: sample.trimpScore,
          sessionDurationSec: sample.sessionDurationSec,
          trainingMode: sample.trainingMode,
          isTrainingRunning: sample.isTrainingRunning,
          batteryLevel: sample.batteryLevel,
          ...(sendProgress ? { blockTelemetry: sample.blockTelemetry, expectedAttemptId: sample.blockTelemetry.currentBlock.id } : {}),
        });
        if (!active) return;
        if (result.ok && sendProgress) {
          lastProgressSentAtRef.current = Date.now();
          lastProgressAttemptIdRef.current = sample.blockTelemetry.currentBlock.id;
        }
        setIsTransmittingLive(result.ok);
        if (result.ok) {
          setLastCloudSyncAt(new Date().toLocaleTimeString());
          setLiveTelemetryError('');
        } else if (result.error) {
          setLiveTelemetryError(`${result.status ? `HTTP ${result.status}: ` : ''}${result.error}`);
        }
      } finally {
        telemetryRequestInFlightRef.current = false;
      }
    };

    transmitLatestSampleRef.current = transmitLatestSample;
    void transmitLatestSample();
    const interval = setInterval(() => { void transmitLatestSample(); }, 1000);
    return () => {
      active = false;
      clearInterval(interval);
    };
  }, []);

  useEffect(() => { void transmitLatestSampleRef.current(); }, [currentBpm, isConnected]);

  const handleSyncSessionNow = async () => {
    const targetAthleteId = (currentAthlete.id && currentAthlete.id !== 'unassigned')
      ? currentAthlete.id
      : authenticatedUser?.profile?.athleteId || '';
    if (!targetAthleteId) {
      setSyncFeedbackMessage('⚠️ Tu usuario todavía no está vinculado a un atleta en el panel.');
      return;
    }
    const samples = [...generalBpmSamplesRef.current];
    if (currentBpm > 0 && samples[samples.length - 1] !== currentBpm) samples.push(currentBpm);
    const durationSec = trainingElapsed || sessionDuration;
    if (durationSec <= 0 || samples.length === 0) {
      setSyncFeedbackMessage('⚠️ Inicia un entrenamiento y registra PPM reales antes de sincronizar.');
      return;
    }
    const avgBpm = Math.round(samples.reduce((sum, bpm) => sum + bpm, 0) / samples.length);
    const maxBpm = Math.max(...samples);
    setSyncFeedbackMessage('Sincronizando entrenamiento y PPM con el servidor...');
    try {
      const syncResult = await syncTrainingToCloud({
        athleteId: targetAthleteId,
        title: TRAINING_MODES.find((mode) => mode.key === trainingMode)?.label || 'Entrenamiento TKD',
        durationMinutes: Math.max(1, Math.round(durationSec / 60)),
        avgHeartRateBpm: avgBpm,
        maxHeartRateBpm: maxBpm,
        type: trainingMode === 'combat' ? 'SPARRING_TACTICAL' : 'INTERVALS_HIGH_LOAD',
        heartRateRecovery1Min: raceRecoveryDropBpm,
        bpmSeries: samples.map((bpm, index) => ({ time: index, bpm })),
        tacticalNotes: `Sesión de ${trainingMode} sincronizada desde la app móvil. Carga TRIMP: ${trimpScore}.`,
      });
      if (syncResult.ok) {
        setSyncFeedbackMessage('✅ Entrenamiento y PPM guardados en el servidor correctamente.');
        setLastCloudSyncAt(new Date().toLocaleTimeString());
      } else {
        setSyncFeedbackMessage(`⚠️ No se guardó el entrenamiento${syncResult.status ? ` (HTTP ${syncResult.status})` : ""}: ${syncResult.error || "revisa la conexión y la sesión"}`);
      }
    } catch (error: any) {
      setSyncFeedbackMessage(`⚠️ No se guardó el entrenamiento: ${error?.message || "error de conexión"}`);
    }
    setTimeout(() => setSyncFeedbackMessage(''), 4500);
  };

  useEffect(() => {
    if (!isTrainingRunning) {
      trainingStartedAtRef.current = null;
      return;
    }
    if (!trainingStartedAtRef.current) trainingStartedAtRef.current = Date.now() - trainingElapsed * 1000;
    const interval = setInterval(() => {
      if (!trainingStartedAtRef.current) return;
      const newElapsed = Math.floor((Date.now() - trainingStartedAtRef.current) / 1000);
      setTrainingElapsed(newElapsed);
      const bpm = liveTelemetrySnapshotRef.current?.currentBpm || 0;
      if (bpm > 0) {
        generalBpmSamplesRef.current.push(bpm);
      }
    }, 1000);
    return () => clearInterval(interval);
  }, [isTrainingRunning]);

  // ─── AppState: recalculate elapsed when returning from background ────────
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active') {
        // Recalculate training elapsed from timestamp
        if (isTrainingRunning && trainingStartedAtRef.current) {
          setTrainingElapsed(Math.floor((Date.now() - trainingStartedAtRef.current) / 1000));
        }
        // Recalculate session duration from timestamp
        if (isConnected && sessionStartedAtRef.current) {
          setSessionDuration(Math.floor((Date.now() - sessionStartedAtRef.current) / 1000));
        }
      }
    });
    return () => subscription.remove();
  }, [isTrainingRunning, isConnected]);

  useEffect(() => {
    // Retira la tarea y las credenciales de sincronización de versiones anteriores.
    void Promise.all([clearHealthSession(), unregisterHealthBackgroundSync()]).catch((error) => {
      console.warn('No se pudo desactivar la sincronización automática de salud:', error);
    });
  }, []);

  useEffect(() => {
    if (trainingMode !== 'round-races' || racePhase === 'idle' || racePhase === 'ready') return;
    const interval = setInterval(() => {
      if (currentBpm > 0) raceBpmSamplesRef.current.push(currentBpm);
      setRaceTimeLeft((previous) => {
        if (previous > 1) return previous - 1;
        if (racePhase === 'round') {
          if (raceRound > 0 && raceRound % 3 === 0) {
            setRaceRecoveryStartBpm(currentBpm);
            setRacePhase('long-rest');
            return RACE_LONG_REST_SECONDS;
          }
          setRaceRecoveryStartBpm(currentBpm);
          setRacePhase('rest');
          return RACE_REST_SECONDS;
        }
        if (racePhase === 'rest') {
          setRaceRecoveryDropBpm(Math.max(0, raceRecoveryStartBpm - currentBpm));
          setRaceRound((previousRound) => previousRound + 1);
          setRacePhase('round');
          return RACE_ROUND_SECONDS;
        }
        if (racePhase === 'long-rest') {
          setRaceRecoveryDropBpm(Math.max(0, raceRecoveryStartBpm - currentBpm));
          setRaceRecoveryAssessment(
            currentBpm <= raceRecoveryStartBpm - 30 ? 'Buena recuperación' :
              currentBpm <= raceRecoveryStartBpm - 20 ? 'Recuperación mejorable' : 'Recuperación baja'
          );
          setRaceRecoveryPlan(
            currentBpm <= raceRecoveryStartBpm - 30
              ? 'Mantén el trabajo de base y conserva 3 minutos de recuperación entre bloques.'
              : 'Añade respiración controlada, carrera aeróbica suave y trabajo de recuperación entre asaltos.'
          );
          setRacePhase('ready');
          return 0;
        }
        return 0;
      });
    }, 1000);
    return () => clearInterval(interval);
  }, [trainingMode, racePhase, raceRound, currentBpm, raceRecoveryStartBpm]);

  const stopRaceLocation = () => {
    raceLocationRef.current?.remove();
    raceLocationRef.current = null;
    lastRaceLocationRef.current = null;
  };

  const startRaceLocation = async () => {
    const permission = await Location.requestForegroundPermissionsAsync();
    if (permission.status !== Location.PermissionStatus.GRANTED) {
      throw new Error('Se necesita permiso de ubicación para medir kilómetros y ritmo.');
    }
    raceLocationRef.current = await Location.watchPositionAsync(
      { accuracy: Location.Accuracy.BestForNavigation, timeInterval: 1000, distanceInterval: 1 },
      (location) => {
        const previous = lastRaceLocationRef.current;
        if (previous) {
          const latDelta = (location.coords.latitude - previous.coords.latitude) * 111320;
          const lonDelta = (location.coords.longitude - previous.coords.longitude) * 111320 * Math.cos(location.coords.latitude * Math.PI / 180);
          setRaceDistanceMeters((distance) => distance + Math.sqrt(latDelta * latDelta + lonDelta * lonDelta));
        }
        if (typeof location.coords.speed === 'number' && location.coords.speed >= 0) setRaceSpeedMps(location.coords.speed);
        lastRaceLocationRef.current = location;
      }
    );
  };

  const finishRaceBlock = async () => {
    if (racePhase !== 'ready') return;
    setIsTrainingRunning(false);
    setWorkoutScreenVisible(false);
    trainingStartedAtRef.current = null;
    await stopForegroundService();
    stopRaceLocation();
    if (isConnected && currentAthlete.id !== 'unassigned') {
      const averageBpm = raceBpmSamplesRef.current.length
        ? Math.round(raceBpmSamplesRef.current.reduce((sum, bpm) => sum + bpm, 0) / raceBpmSamplesRef.current.length)
        : 0;
      await syncTrainingToCloud({
        athleteId: currentAthlete.id,
        title: `Carrera por asaltos: ${raceRound} asaltos`,
        durationMinutes: Math.round(trainingElapsed / 60),
        avgHeartRateBpm: averageBpm,
        maxHeartRateBpm: Math.max(...raceBpmSamplesRef.current, currentBpm),
        type: 'INTERVALS_HIGH_LOAD',
        heartRateRecovery1Min: raceRecoveryDropBpm,
        bpmSeries: raceBpmSamplesRef.current.map((bpm, index) => ({ time: index, bpm })),
        tacticalNotes: `Distancia: ${(raceDistanceMeters / 1000).toFixed(2)} km. Ritmo actual: ${(raceSpeedMps > 0 ? 1000 / raceSpeedMps : 0).toFixed(0)} s/km. Recuperación: ${raceRecoveryAssessment}. Plan: ${raceRecoveryPlan}`,
      });
    }
  };

  const startTraining = async (mode: TrainingMode = trainingMode) => {
    setTrainingError('');
    generalBpmSamplesRef.current = [];
    if (mode === 'round-races') {
      if (!isConnected) {
        setTrainingError('Conecta el pulsómetro BLE antes de iniciar la carrera por asaltos.');
        return;
      }
      try {
        await startRaceLocation();
      } catch (error: any) {
        setTrainingError(error?.message || 'No se pudo activar el GPS.');
        return;
      }
      raceBpmSamplesRef.current = [];
      setRaceDistanceMeters(0);
      setRaceRound(1);
      setRacePhase('round');
      setRaceTimeLeft(RACE_ROUND_SECONDS);
      setTrainingElapsed(0);
      trainingStartedAtRef.current = Date.now();
      setIsTrainingRunning(true);
      setWorkoutScreenVisible(true);
      await startForegroundService();
      return;
    }
    if (currentAthlete.id && currentAthlete.id !== 'unassigned') {
      const modeTitle = TRAINING_MODES.find((item) => item.key === mode)?.label || 'Entrenamiento';
      setStartManualWorkoutRequest((previous) => ({
        requestId: (previous?.requestId || 0) + 1,
        title: modeTitle,
        type: mode === 'combat' ? 'SPARRING_TACTICAL' : 'INTERVALS_HIGH_LOAD',
        durationMinutes: 30,
      }));
      await startForegroundService();
      return;
    }
    setTrainingElapsed(0);
    trainingStartedAtRef.current = Date.now();
    setIsTrainingRunning(true);
    setWorkoutScreenVisible(true);
    await startForegroundService();
  };

  const toggleTraining = async () => {
    if (scheduledWorkoutRunning) return;
    if (trainingMode === 'round-races') {
      if (racePhase === 'ready') await finishRaceBlock();
      else if (racePhase === 'idle') await startTraining();
      return;
    }
    if (isTrainingRunning) {
      setIsTrainingRunning(false);
      setWorkoutScreenVisible(false);
      trainingStartedAtRef.current = null;
      await stopForegroundService();
      if (trainingElapsed > 0 && isConnected && currentAthlete.id !== 'unassigned') {
        const samples = generalBpmSamplesRef.current;
        const avgBpm = samples.length > 0
          ? Math.round(samples.reduce((a, b) => a + b, 0) / samples.length)
          : currentBpm;
        const maxBpm = samples.length > 0
          ? Math.max(...samples)
          : (currentAthlete.maxBpm || currentBpm);

        await syncTrainingToCloud({
          athleteId: currentAthlete.id,
          title: TRAINING_MODES.find((mode) => mode.key === trainingMode)?.label || 'Entrenamiento',
          durationMinutes: Math.max(1, Math.round(trainingElapsed / 60)),
          avgHeartRateBpm: avgBpm,
          maxHeartRateBpm: maxBpm,
          type: trainingMode === 'combat' ? 'SPARRING_TACTICAL' : 'INTERVALS_HIGH_LOAD',
          bpmSeries: samples.map((bpm, index) => ({ time: index, bpm })),
        });
      }
      return;
    }
    await startTraining();
  };

  const handleLogout = () => {
    if (isTrainingRunning || scheduledWorkoutRunning || hasActiveTraining()) {
      Alert.alert('Entrenamiento en curso', 'Finaliza y guarda el entrenamiento antes de cerrar sesión. Tu sesión seguirá abierta.');
      return;
    }
    setApiToken('');
    setAuthenticatedUser(null);
    setAppMode('athlete');
    setMoreVisible(false);
    setProfileModalVisible(false);
    setBleScanModalVisible(false);
    setApiUrlModalVisible(false);
  };

  if (!authenticatedUser) {
    if (appMode === 'admin') {
      return (
        <AdminApp
          user={authenticatedUser || { id: '' }}
          onLogout={handleLogout}
        />
      );
    }
    if (appMode === 'coach') {
      return (
        <TrainerApp
          onSwitchToAthlete={() => setAppMode('athlete')}
          onLogout={handleLogout}
        />
      );
    }

    return (
      <SafeAreaView style={[styles.safeArea, { backgroundColor: '#06090f' }]}>
        <StatusBar style="light" />
        <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1, justifyContent: 'center', padding: 16 }}>
        <View style={{ width: '100%', maxWidth: 520, alignSelf: 'center' }}>
          <View style={styles.card}>
            <Image
              source={require('./assets/icon.png')}
              style={{ width: 64, height: 64, borderRadius: 16, alignSelf: 'center', marginBottom: 12 }}
            />
            <Text style={[styles.cardHeaderTitle, { textAlign: 'center', fontSize: 16, marginBottom: 8 }]}>TKDCORE</Text>
            <Text style={[styles.cardDescription, { textAlign: 'center', marginBottom: 16 }]}>{registerMode ? 'Crea tu cuenta de atleta. Los campos con * son obligatorios; el resto de tu ficha (sexo, categoría, cinturón, peso y altura) te lo pediremos al entrar.' : 'Debes iniciar sesión para acceder a la app.'}</Text>
            {registerMode && (
              <>
                <Text style={styles.detailLabel}>Nombres y apellidos *</Text>
                <TextInput
                  style={styles.apiTextInput}
                  value={registerName}
                  onChangeText={setRegisterName}
                  placeholder="Tu nombre completo"
                  placeholderTextColor="#64748b"
                />
                <Text style={[styles.detailLabel, { marginTop: 12 }]}>Fecha de nacimiento * (AAAA-MM-DD)</Text>
                <TextInput
                  style={styles.apiTextInput}
                  value={registerBirth}
                  onChangeText={setRegisterBirth}
                  placeholder="2000-05-20"
                  placeholderTextColor="#64748b"
                  autoCapitalize="none"
                  maxLength={10}
                />
                <Text style={[styles.detailLabel, { marginTop: 12 }]}>Nombre de usuario * (3-32: letras, números, . _ -)</Text>
              </>
            )}
            {!registerMode && <Text style={styles.detailLabel}>Usuario</Text>}
            <TextInput
              style={styles.apiTextInput}
              value={loginIdentifier}
              onChangeText={setLoginIdentifier}
              placeholder="Tu usuario o nombre"
              placeholderTextColor="#64748b"
              autoCapitalize="none"
              autoCorrect={false}
            />
            <Text style={[styles.detailLabel, { marginTop: 12 }]}>{registerMode ? 'Contraseña * (mínimo 8 caracteres)' : 'Contraseña'}</Text>
            <TextInput
              style={styles.apiTextInput}
              value={loginPassword}
              onChangeText={setLoginPassword}
              placeholder="Introduce la contraseña"
              placeholderTextColor="#64748b"
              secureTextEntry
              autoCapitalize="none"
              autoCorrect={false}
            />
            {loginError ? <Text style={{ color: '#fca5a5', fontSize: 12, marginTop: 12 }}>{loginError}</Text> : null}
            <TouchableOpacity
              style={[styles.primaryButton, { marginTop: 18, backgroundColor: '#0284c7' }]}
              onPress={registerMode ? handleRegisterAthlete : handleLogin}
              disabled={isLoggingIn}
            >
              <Ionicons name="lock-closed-outline" size={16} color="#fff" />
              <Text style={styles.primaryButtonText}>{isLoggingIn ? 'Conectando...' : registerMode ? 'Crear cuenta de atleta' : 'Iniciar sesión'}</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => { setRegisterMode(!registerMode); setLoginError(''); }}
              accessibilityRole="button"
              style={{ marginTop: 14, paddingVertical: 6 }}
            >
              <Text style={{ color: '#38bdf8', fontSize: 12, fontWeight: '700', textAlign: 'center' }}>
                {registerMode ? '¿Ya tienes cuenta? Inicia sesión' : '¿No tienes cuenta? Regístrate como atleta'}
              </Text>
            </TouchableOpacity>


          </View>
        </View>
        </ScrollView>
        </KeyboardAvoidingView>
      </SafeAreaView>
    );
  }

  if (authenticatedUser.role === 'ATHLETE' && !authenticatedUser.profile?.athleteId) {
    return <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <ScrollView contentContainerStyle={{ padding: 16 }}><GamificationProgram /></ScrollView>
      <TouchableOpacity accessibilityRole="button" style={[styles.primaryButton, { minHeight: 48 }]} onPress={handleLogout}><Text style={styles.primaryButtonText}>Cerrar sesión</Text></TouchableOpacity>
    </SafeAreaView>;
  }

  if (appMode === 'admin') {
    return (
      <AdminApp
        user={authenticatedUser}
        onLogout={handleLogout}
      />
    );
  }

  if (appMode === 'coach') {
    return (
      <TrainerApp
        initialUser={authenticatedUser}
        onSwitchToAthlete={() => { void loadAthleteProfile(authenticatedUser?.id); setCurrentTab('training'); setAppMode('athlete'); }}
        onLogout={handleLogout}
      />
    );
  }

  // Heart rate zones
  const getBpmZone = (bpm: number) => {
    if (currentAthlete.maxBpm <= 0) return { zone: 'Z0', name: 'Sin FC máxima', color: '#64748b' };
    const pct = Math.round((bpm / currentAthlete.maxBpm) * 100);
    if (pct < 60) return { zone: 'Z1', name: 'Recuperación', color: '#38bdf8' };
    if (pct < 70) return { zone: 'Z2', name: 'Aeróbico Ligero', color: '#34d399' };
    if (pct < 80) return { zone: 'Z3', name: 'Tempo / Resistencia', color: '#fbbf24' };
    if (pct < 90) return { zone: 'Z4', name: 'Umbral Anaeróbico', color: '#fb923c' };
    return { zone: 'Z5', name: 'Anaeróbico Láctico (Asalto 3)', color: '#f43f5e' };
  };

  const currentZone = getBpmZone(currentBpm);

  const formatTimer = (sec: number) => {
    const m = Math.floor(sec / 60);
    const s = sec % 60;
    return `${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  };

  const triggerAIRecheck = async () => {
    setAiGenerating(true);
    try {
      const res = await requestAICoachAdvice({
        athleteId: currentAthlete.id,
        round: 3,
        currentBpm,
        trimpScore,
        recoveryDropBpm: raceRecoveryDropBpm,
        recoveryDurationSeconds: trainingMode === 'round-races' ? RACE_LONG_REST_SECONDS : 0,
        distanceKm: raceDistanceMeters / 1000,
        avgSpeedMps: raceSpeedMps,
        trainingMode,
      });
      setAiAdvice(res.advice);
    } catch {
      setAiAdvice(
        `No se pudo consultar la IA.\n` +
        `• FC actual: ${currentBpm || 0} BPM\n` +
        `• TRIMP acumulado: ${trimpScore}\n` +
        `No se genera una táctica sin datos reales.`
      );
    } finally {
      setAiGenerating(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
      <AppUpdates safe={!!authenticatedUser && currentTab === 'profile' && !isTrainingRunning && !scheduledWorkoutRunning && !workoutScreenVisible && !moreVisible && !profileModalVisible} />

      {/* Top Header */}
      <View style={styles.header}>
        <View style={styles.headerTitleRow}>
          <View style={[styles.logoBadge, { overflow: 'hidden', padding: 0 }]}>
            <Image
              source={require('./assets/icon.png')}
              style={{ width: 34, height: 34, borderRadius: 8 }}
            />
          </View>
          <View>
            <View style={styles.rowCenter}>
              <Text style={styles.headerTitle}>TKDCORE</Text>
              <View style={styles.proTag}>
                <Text style={styles.proTagText}>PRO WT</Text>
              </View>
            </View>
            <Text style={styles.headerSubtitle}>App Móvil • Expo Go & APK</Text>
          </View>
        </View>

        <View style={{ flexDirection: 'row', alignItems: 'center' }}>
          {/* Athlete Switcher Button */}
          <TouchableOpacity
            style={styles.athleteSwitchBtn}
            onPress={() => {
              setCurrentAthlete((prev) => ({
                ...prev,
                name: authenticatedUser?.name ?? prev.name,
              }));
            }}
          >
            <Ionicons name="person-circle-outline" size={16} color="#38bdf8" />
            <Text style={styles.athleteSwitchText} numberOfLines={1}>
              {authenticatedUser?.name?.split(' ')[0] ?? currentAthlete.name.split(' ')[0]}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cerrar sesión" onPress={handleLogout} style={{ width: 48, height: 48, alignItems: 'center', justifyContent: 'center' }}>
            <Ionicons name="log-out-outline" size={24} color="#fda4af" />
          </TouchableOpacity>
        </View>
      </View>

      {/* BLE & API Telemetry Status Bar */}
      <View style={styles.statusBarWrapper}>
        {/* BLE Status Pill */}
        <TouchableOpacity
          style={[styles.statusPill,
          isConnected
            ? { backgroundColor: '#052e16' }
            : { backgroundColor: '#1c1917' }
          ]}
          onPress={() => {
            setBleScanModalVisible(true);
            if (!isConnected) ble.startScan();
          }}
        >
          <View style={[
            styles.liveIndicator,
            {
              backgroundColor:
                ble.status === 'connected' ? '#22c55e' :
                  ble.status === 'scanning' ? '#facc15' :
                    ble.status === 'error' ? '#ef4444' :
                      '#475569',
            }
          ]} />
          <Text style={styles.statusPillText}>
            {ble.status === 'connected' ? `♥ ${ble.deviceName || 'BLE'}` :
              ble.status === 'scanning' ? 'Buscando...' :
                ble.status === 'connecting' ? 'Conectando...' :
                  ble.status === 'error' ? 'Error BLE ✕' :
                    'Sensor BLE'}
          </Text>
        </TouchableOpacity>

        {/* Live Cloud PPM Streaming Pill */}
        <TouchableOpacity
          style={[
            styles.statusPill,
            isTransmittingLive
              ? { backgroundColor: '#052e16', borderColor: '#22c55e', borderWidth: 1 }
              : { backgroundColor: '#1e293b' }
          ]}
          onPress={handleSyncSessionNow}
        >
          <Ionicons
            name={isTransmittingLive ? "radio" : "cloud-upload-outline"}
            size={12}
            color={isTransmittingLive ? "#4ade80" : "#94a3b8"}
          />
          <Text style={[styles.statusPillText, { color: isTransmittingLive ? "#4ade80" : "#94a3b8", marginLeft: 4 }]}>
            {isTransmittingLive ? `PPM en Vivo 📡` : `PPM Servidor`}
          </Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={[styles.statusPill, { backgroundColor: '#022c22' }]}
          onPress={() => {
            setInputApiUrl(getApiUrl());
            setApiUrlModalVisible(true);
          }}
        >
          <Ionicons name="cloud-done-outline" size={12} color="#34d399" />
          <Text style={[styles.statusPillText, { color: '#34d399', marginLeft: 4 }]}>
            Servidor API
          </Text>
        </TouchableOpacity>
      </View>

      {(['training', 'telemetry', 'tabata'] as ActiveTab[]).includes(currentTab) && <View style={{ flexDirection: 'row', padding: 10, gap: 8 }}>
        {([{ tab: 'training', title: 'Entrenamientos', icon: 'barbell-outline' }, { tab: 'telemetry', title: 'Pulsaciones', icon: 'heart-outline' }, { tab: 'tabata', title: 'Tabata', icon: 'timer-outline' }] as const).map(({ tab, title, icon }) => <TouchableOpacity key={tab} accessibilityRole="button" accessibilityLabel={title} onPress={() => setCurrentTab(tab)} style={{ flex: 1, alignItems: 'center', padding: 10, borderRadius: 12, backgroundColor: currentTab === tab ? '#0c4a6e' : '#0b1423' }}>
          <Ionicons name={icon} size={22} color="#38bdf8" /><Text style={{ color: '#e2e8f0', fontSize: 11, marginTop: 4 }}>{title}</Text>
        </TouchableOpacity>)}
      </View>}
      {/* Screen Body */}
      <ScrollView style={styles.contentContainer} showsVerticalScrollIndicator={false}>
        <UpcomingTrainings
          athleteId={currentAthlete.id}
          currentBpm={currentBpm}
          isConnected={isConnected}
          visible={currentTab === 'training'}
          finishBlockRequest={finishScheduledBlockRequest}
          addExtraBlockRequest={addExtraBlockRequest}
          startManualWorkoutRequest={startManualWorkoutRequest}
          finishWorkoutRequest={finishScheduledWorkoutRequest}
          selectBlockRequest={selectScheduledBlockRequest}
          onRunningChange={setScheduledWorkoutRunning}
          onFinishingChange={setScheduledWorkoutFinishing}
          onCompleted={() => setTrainingHistoryRefresh((value) => value + 1)}
          onWorkoutChange={(workout) => {
            setScheduledWorkout(workout);
            setWorkoutScreenVisible(Boolean(workout));
            if (workout) {
              setScheduledWorkoutBlockIndex(0);
              setScheduledWorkoutBlockCompleted(false);
            } else {
              setScheduledWorkoutElapsed(0);
              setScheduledWorkoutBlockIndex(0);
              setScheduledWorkoutBlockCompleted(false);
              setScheduledExtraBlocks([]);
            }
          }}
          onOpenWorkout={() => setWorkoutScreenVisible(true)}
          onBlockTelemetryChange={(telemetry) => {
            const previous = scheduledBlockTelemetryRef.current;
            const transition = previous?.currentBlock.id !== telemetry?.currentBlock.id || previous?.awaitingBlock !== telemetry?.awaitingBlock;
            scheduledBlockTelemetryRef.current = telemetry;
            const plannedBlocks = scheduledWorkout?.blocks?.length
              ? scheduledWorkout.blocks
              : scheduledWorkout
                ? [{ id: `block-${scheduledWorkout.id}`, title: scheduledWorkout.title, durationMinutes: Math.max(1, scheduledWorkout.durationMinutes || 1) }]
                : [];
            const seenIds = new Set(plannedBlocks.map((block) => block.id));
            const extras: Array<{ id: string; title: string; durationMinutes: number; instructions?: string }> = [];
            for (const attempt of telemetry?.blocks || []) {
              const sourceId = attempt.sourceBlockId || attempt.id;
              if (sourceId.startsWith('extra-') && !seenIds.has(sourceId)) {
                seenIds.add(sourceId);
                extras.push({ id: sourceId, title: attempt.title, durationMinutes: attempt.durationMinutes || 15, instructions: attempt.instructions });
              }
            }
            setScheduledExtraBlocks((prev) => (
              prev.length === extras.length && prev.every((item, idx) => item.id === extras[idx].id && item.title === extras[idx].title)
                ? prev
                : extras
            ));
            setScheduledWorkoutElapsed(telemetry?.elapsedSeconds || 0);
            setScheduledWorkoutBlockIndex(sourceBlockIndex(telemetry?.currentBlock, [...plannedBlocks, ...extras]));
            setScheduledWorkoutBlockCompleted(Boolean(telemetry?.currentBlock.completed));
            setScheduledAwaitingBlock(Boolean(telemetry?.awaitingBlock));
            setScheduledAttemptId(telemetry?.currentBlock.id);
            setScheduledTimer(telemetry?.synchronizedTabata);
            if (liveTelemetrySnapshotRef.current) {
              liveTelemetrySnapshotRef.current.blockTelemetry = telemetry;
              liveTelemetrySnapshotRef.current.sessionDurationSec = telemetry?.elapsedSeconds || 0;
              liveTelemetrySnapshotRef.current.isTrainingRunning = Boolean(telemetry) || isTrainingRunning;
              liveTelemetrySnapshotRef.current.trainingMode = telemetry?.trainingMode || trainingMode;
              if (transition) void transmitLatestSampleRef.current();
            }
          }}
        />
        {/* TAB 1: TELEMETRÍA CARDÍACA */}
        {currentTab === 'telemetry' && (
          <View style={styles.tabContent}>
            {/* Live BPM Circle */}
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <Text style={styles.cardHeaderTitle}>TELEMETRÍA CARDÍACA EN VIVO</Text>
                <View
                  style={[
                    styles.zoneTag,
                    { backgroundColor: `${currentZone.color}22`, borderColor: currentZone.color },
                  ]}
                >
                  <Text style={[styles.zoneTagText, { color: currentZone.color }]}>
                    {currentZone.zone} • {currentZone.name}
                  </Text>
                </View>
              </View>

              <View style={styles.bpmDisplayContainer}>
                <Animated.View
                  style={[styles.heartIconWrapper, { transform: [{ scale: pulseAnim }] }]}
                >
                  <Ionicons
                    name="heart"
                    size={54}
                    color={isConnected ? '#f43f5e' : '#334155'}
                  />
                </Animated.View>
                <Text style={[styles.bpmNumber, !isConnected && { color: '#475569' }]}>
                  {isConnected && ble.bpm ? ble.bpm : '---'}
                </Text>
                <Text style={styles.bpmUnit}>
                  {isConnected ? 'PULSACIONES / MINUTO (BPM)' : 'SIN CONEXIÓN BLE'}
                </Text>
              </View>

              {/* BLE Connect Button — visible cuando no está conectado */}
              {!isConnected && (
                <TouchableOpacity
                  style={[styles.primaryButton, { backgroundColor: '#0369a1', marginBottom: 12 }]}
                  onPress={() => {
                    setBleScanModalVisible(true);
                    ble.startScan();
                  }}
                >
                  <MaterialCommunityIcons name="bluetooth-connect" size={16} color="#fff" />
                  <Text style={styles.primaryButtonText}>
                    {ble.status === 'scanning' ? 'Buscando sensores BLE...' : 'Conectar sensor BLE'}
                  </Text>
                </TouchableOpacity>
              )}

              {/* Error BLE */}
              {ble.status === 'error' && ble.errorMessage && (
                <View style={{ backgroundColor: '#450a0a22', borderRadius: 8, padding: 10, marginBottom: 12 }}>
                  <Text style={{ color: '#fca5a5', fontSize: 12, lineHeight: 18 }}>
                    ⚠️ {ble.errorMessage}
                  </Text>
                </View>
              )}

              {/* Progress Bar of Max HR */}
              <View style={styles.progressBarBg}>
                <View
                  style={[
                    styles.progressBarFill,
                    {
                      width: `${Math.min(
                        100,
                        currentBpm > 0 && currentAthlete.maxBpm > 0 ? Math.round((currentBpm / currentAthlete.maxBpm) * 100) : 0
                      )}%`,
                      backgroundColor: isConnected ? currentZone.color : '#334155',
                    },
                  ]}
                />
              </View>
              <View style={styles.rowBetween}>
                <Text style={styles.statLabel}>
                  {currentAthlete.maxBpm <= 0 ? 'Añade la fecha de nacimiento o una FC máxima personal' : currentBpm > 0 ? `${Math.round((currentBpm / currentAthlete.maxBpm) * 100)}% de FC máxima` : 'Conecta el pulsómetro'}
                </Text>
                <Text style={styles.statLabel}>Máx: {currentAthlete.maxBpm || '—'}{currentAthlete.maxBpmSource === 'estimated' ? ' estimada' : ''} BPM</Text>
              </View>

              {/* Quick Metrics */}
              <View style={styles.metricsGrid}>
                <View style={styles.metricItem}>
                  <Text style={styles.metricItemLabel}>Tiempo</Text>
                  <Text style={styles.metricItemValue}>{formatTimer(sessionDuration)}</Text>
                </View>
                <View style={styles.metricItem}>
                  <Text style={styles.metricItemLabel}>Carga TRIMP</Text>
                  <Text style={[styles.metricItemValue, { color: '#fbbf24' }]}>
                    {currentAthlete.maxBpm > 0 ? `${trimpScore} pts` : 'Sin FC máxima'}
                  </Text>
                </View>
                <View style={styles.metricItem}>
                  <Text style={styles.metricItemLabel}>Batería sensor</Text>
                  <Text style={[styles.metricItemValue, { color: '#34d399' }]}>
                    {ble.batteryLevel !== null ? `${ble.batteryLevel}%` : '—'}
                  </Text>
                </View>
              </View>

              {/* Gráfica de Pulsaciones en Tiempo Real (ECG Dinámico WT) */}
              <RealtimePpmChart
                currentBpm={currentBpm}
                maxBpm={currentAthlete.maxBpm}
                restingBpm={currentAthlete.restBpm || 55}
                activeZoneColor={currentZone.color}
                isLive={isConnected}
                historyLength={32}
                height={125}
              />

              {/* Disconnect button — visible solo cuando está conectado */}
              {isConnected && (
                <TouchableOpacity
                  style={[styles.primaryButton, { backgroundColor: '#1e293b' }]}
                  onPress={() => ble.disconnect()}
                >
                  <MaterialCommunityIcons name="bluetooth-off" size={16} color="#94a3b8" />
                  <Text style={[styles.primaryButtonText, { color: '#94a3b8' }]}>
                    Desconectar {ble.deviceName || 'sensor'}
                  </Text>
                </TouchableOpacity>
              )}

              {/* Estado de transmisión en vivo al servidor (PPM → Coach) */}
              <View style={{
                marginTop: 12, flexDirection: 'row', alignItems: 'center', gap: 8,
                backgroundColor: isTransmittingLive ? '#052e16' : '#1e293b',
                borderRadius: 10, padding: 10,
                borderWidth: 1, borderColor: isTransmittingLive ? '#22c55e40' : '#334155'
              }}>
                <Ionicons
                  name={isTransmittingLive ? 'radio' : 'cloud-upload-outline'}
                  size={16}
                  color={isTransmittingLive ? '#4ade80' : '#64748b'}
                />
                <View style={{ flex: 1 }}>
                  <Text style={{
                    fontSize: 11, fontWeight: '700',
                    color: isTransmittingLive ? '#4ade80' : '#64748b'
                  }}>
                    {isTransmittingLive ? 'PPM transmitiendo al entrenador en vivo' :
                      !isConnected ? 'Conecta el pulsómetro para transmitir PPM' :
                        currentBpm <= 0 ? 'Pulsómetro conectado, esperando PPM' :
                          !liveTelemetrySnapshotRef.current?.athleteId ? 'Falta vincular este usuario a un atleta' :
                            'Servidor sin confirmar la transmisión'}
                  </Text>
                  {!isTransmittingLive && liveTelemetryError ? (
                    <Text style={{ fontSize: 10, color: '#fca5a5', marginTop: 2 }}>
                      {liveTelemetryError}
                    </Text>
                  ) : null}
                  {lastCloudSyncAt && (
                    <Text style={{ fontSize: 10, color: '#94a3b8', marginTop: 2 }}>
                      Último envío: {lastCloudSyncAt}
                    </Text>
                  )}
                </View>
                <TouchableOpacity
                  onPress={handleSyncSessionNow}
                  style={{ backgroundColor: '#0284c7', borderRadius: 6, paddingHorizontal: 8, paddingVertical: 4 }}
                >
                  <Text style={{ fontSize: 10, color: '#fff', fontWeight: '700' }}>Sync</Text>
                </TouchableOpacity>
              </View>

              {/* Feedback message de sincronización */}
              {syncFeedbackMessage ? (
                <View style={{ marginTop: 8, backgroundColor: '#0c1a2e', borderRadius: 8, padding: 8 }}>
                  <Text style={{ color: '#93c5fd', fontSize: 11, lineHeight: 16 }}>{syncFeedbackMessage}</Text>
                </View>
              ) : null}
            </View>

            {/* Physiological Zones Breakdown */}
            <View style={styles.card}>
              <Text style={styles.cardHeaderTitle}>ZONAS DE CARGA DE ASALTO WT</Text>
              <Text style={styles.cardDescription}>Sin datos de una sesión real.</Text>
            </View>
          </View>
        )}

        {/* TAB 2: MODOS DE ENTRENAMIENTO */}
        {currentTab === 'training' && (
          <View style={styles.tabContent}>
            <View style={styles.card}>
              <Text style={styles.cardHeaderTitle}>MODO DE ENTRENAMIENTO</Text>
              <Text style={styles.cardDescription}>Selecciona el tipo de sesión. El tiempo y la carga se basan en datos reales del sensor BLE.</Text>
              {scheduledWorkoutRunning && (
                <Text style={styles.trainingHint}>Hay un entrenamiento programado en curso. Se avanzará automáticamente según la duración de cada bloque.</Text>
              )}
              <View style={styles.trainingModeGrid}>
                {TRAINING_MODES.map((mode) => (
                  <TouchableOpacity
                    key={mode.key}
                    style={[styles.trainingModeCard, trainingMode === mode.key && styles.trainingModeCardActive]}
                    onPress={() => {
                      if (!isTrainingRunning) setTrainingMode(mode.key);
                    }}
                    disabled={isTrainingRunning || scheduledWorkoutRunning}
                  >
                    <MaterialCommunityIcons
                      name={mode.icon}
                      size={24}
                      color={trainingMode === mode.key ? '#38bdf8' : '#64748b'}
                    />
                    <Text style={styles.trainingModeLabel}>{mode.label}</Text>
                    <Text style={styles.trainingModeDescription}>{mode.description}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>

            {appMode === 'athlete' && authenticatedUser && <DrillLibrary />}

            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View>
                  <Text style={styles.cardHeaderTitle}>SESIÓN {TRAINING_MODES.find((mode) => mode.key === trainingMode)?.label.toUpperCase()}</Text>
                  <Text style={styles.cardDescription}>
                    {isConnected ? 'Sensor BLE conectado y listo' : 'Conecta un pulsómetro para registrar datos reales'}
                  </Text>
                </View>
                <Text style={styles.trainingTimer}>{trainingMode === 'round-races' ? formatTimer(raceTimeLeft) : formatTimer(trainingElapsed)}</Text>
              </View>
              {trainingMode === 'round-races' && (
                <View style={styles.raceProtocolBox}>
                  <Text style={styles.racePhaseLabel}>
                    {racePhase === 'round' ? `ASALTO ${raceRound} · 2:00` :
                      racePhase === 'rest' ? 'DESCANSO · 1:00' :
                        racePhase === 'long-rest' ? 'DESCANSO LARGO · 3:00' :
                          racePhase === 'ready' ? `BLOQUE DE ${raceRound} ASALTOS COMPLETADO` : 'LISTO PARA COMENZAR'}
                  </Text>
                  <Text style={styles.raceProtocolText}>Solo se puede finalizar después de completar cada bloque de 3 asaltos.</Text>
                </View>
              )}
              <View style={styles.trainingDataRow}>
                <View style={styles.metricItem}>
                  <Text style={styles.metricItemLabel}>FC actual</Text>
                  <Text style={styles.metricItemValue}>{isConnected ? `${currentBpm} BPM` : '---'}</Text>
                </View>
                <View style={styles.metricItem}>
                  <Text style={styles.metricItemLabel}>Carga TRIMP</Text>
                  <Text style={styles.metricItemValue}>{isConnected ? `${trimpScore} pts` : '---'}</Text>
                </View>
                {trainingMode === 'round-races' && (
                  <>
                    <View style={styles.metricItem}>
                      <Text style={styles.metricItemLabel}>Distancia</Text>
                      <Text style={styles.metricItemValue}>{(raceDistanceMeters / 1000).toFixed(2)} km</Text>
                    </View>
                    <View style={styles.metricItem}>
                      <Text style={styles.metricItemLabel}>Ritmo</Text>
                      <Text style={styles.metricItemValue}>{raceSpeedMps > 0 ? `${Math.round(1000 / raceSpeedMps)} s/km` : '---'}</Text>
                    </View>
                  </>
                )}
              </View>

              {/* Gráfica de Esfuerzo en Tiempo Real durante el entrenamiento */}
              {isTrainingRunning && (
                <RealtimePpmChart
                  currentBpm={currentBpm}
                  maxBpm={currentAthlete.maxBpm}
                  restingBpm={currentAthlete.restBpm || 55}
                  activeZoneColor={currentZone.color}
                  isLive={isConnected}
                  historyLength={32}
                  height={110}
                />
              )}
              {trainingMode === 'round-races' && (raceRecoveryAssessment || raceRecoveryPlan) && (
                <View style={styles.recoveryBox}>
                  <Text style={styles.cardHeaderTitle}>ANÁLISIS DE RECUPERACIÓN</Text>
                  <Text style={styles.recoveryValue}>{raceRecoveryAssessment} · caída de {raceRecoveryDropBpm} BPM</Text>
                  <Text style={styles.recoveryPlan}>{raceRecoveryPlan}</Text>
                </View>
              )}
              {trainingError ? <Text style={styles.trainingError}>{trainingError}</Text> : null}
              <TouchableOpacity
                style={[styles.primaryButton, { backgroundColor: isTrainingRunning ? '#9f1239' : '#0369a1' }]}
                onPress={() => {
                  if (trainingMode === 'round-races' && racePhase === 'ready') void finishRaceBlock();
                  else if (isTrainingRunning) setWorkoutScreenVisible(true);
                  else void startTraining();
                }}
                disabled={scheduledWorkoutRunning || (trainingMode === 'round-races' && racePhase !== 'ready' && racePhase !== 'idle' && !isTrainingRunning)}
              >
                <Ionicons name={trainingMode === 'round-races' && racePhase === 'ready' ? 'stop-circle-outline' : isTrainingRunning ? 'open-outline' : 'play-circle-outline'} size={18} color="#fff" />
                <Text style={styles.primaryButtonText}>{trainingMode === 'round-races' && racePhase === 'ready' ? 'Finalizar bloque y guardar' : isTrainingRunning ? 'Volver al entrenamiento' : 'Iniciar entrenamiento'}</Text>
              </TouchableOpacity>
              {trainingMode === 'round-races' && racePhase === 'ready' && (
                <TouchableOpacity
                  style={[styles.primaryButton, { backgroundColor: '#0f766e' }]}
                  onPress={() => {
                    setRaceRound((previous) => previous + 1);
                    setRacePhase('round');
                    setRaceTimeLeft(RACE_ROUND_SECONDS);
                  }}
                >
                  <Ionicons name="play-forward-outline" size={18} color="#fff" />
                  <Text style={styles.primaryButtonText}>Continuar con otros 3 asaltos</Text>
                </TouchableOpacity>
              )}
              {!isConnected && (
                <Text style={styles.trainingHint}>La sesión puede iniciar, pero no se guardará hasta que haya telemetría BLE real.</Text>
              )}
            </View>
          </View>
        )}

        {currentTab === 'tabata' && (
          <TabataTimer
            plans={aiPlans as AITrainingPlanRecord[]}
            initialSelection={tabataInitialSelection}
            scheduledTrainings={scheduledTrainings}
            scheduledLoading={scheduledTabataLoading}
            scheduledError={scheduledTabataError}
            canEditScheduledBlocks={appMode !== 'athlete'}
            onSaveScheduledTrainingBlocks={saveScheduledTrainingBlocks}
            onDeleteScheduledTraining={deleteScheduledTraining}
            onStartAdvanced={(config, onComplete) => {
              if (scheduledWorkoutRunning && scheduledAwaitingBlock) {
                Alert.alert('Sin bloque activo', 'Selecciona o reactiva un bloque del entrenamiento antes de iniciar el Tabata avanzado.');
                setWorkoutScreenVisible(true);
                return;
              }
              if (isTrainingRunning && trainingMode === 'round-races') {
                Alert.alert('Carrera en curso', 'Finaliza la carrera antes de iniciar un Tabata avanzado.');
                return;
              }
              setAdvancedTabataRequest((previous) => ({ config, onComplete, requestId: (previous?.requestId ?? 0) + 1 }));
              if (!scheduledWorkoutRunning && !isTrainingRunning) {
                setTrainingMode('physical');
                void startTraining('physical');
              } else setWorkoutScreenVisible(true);
            }}
          />
        )}

        {currentTab === 'history' && (
          <View style={styles.tabContent}>
            <View style={styles.rowBetween}>
              <Text style={styles.cardHeaderTitle}>HISTORIAL DE ENTRENAMIENTOS</Text>
              <TouchableOpacity onPress={() => setTrainingHistoryRefresh((value) => value + 1)} accessibilityLabel="Actualizar historial">
                <Ionicons name="refresh" size={20} color="#38bdf8" />
              </TouchableOpacity>
            </View>
            {!trainingHistoryLoading && !trainingHistoryError && (
              <View style={styles.card}>
                <Text style={styles.cardHeaderTitle}>ACTIVIDAD DE ESTA SEMANA</Text>
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 12 }}>
                  {[
                    { value: trainingActivity.sessions, label: 'Sesiones' },
                    { value: trainingActivity.minutes, label: 'Minutos' },
                    { value: trainingActivity.trimp, label: 'TRIMP' },
                    { value: trainingActivity.currentStreak, label: 'Días seguidos' },
                  ].map((metric) => (
                    <View key={metric.label} style={{ alignItems: 'center', flex: 1 }}>
                      <Text style={{ color: '#f8fafc', fontSize: 17, fontWeight: '800' }}>{metric.value}</Text>
                      <Text style={{ color: '#64748b', fontSize: 9, textAlign: 'center', marginTop: 3 }}>{metric.label}</Text>
                    </View>
                  ))}
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', height: 74, marginTop: 12 }}>
                  {trainingActivity.days.map((day) => (
                    <View key={day.key} style={{ alignItems: 'center', flex: 1, height: '100%', justifyContent: 'flex-end' }}>
                      <View
                        accessibilityLabel={`${day.key}: ${day.minutes} minutos entrenados`}
                        style={{ width: 18, maxHeight: 55, height: Math.max(day.minutes ? 8 : 3, Math.min(55, day.minutes / Math.max(1, ...trainingActivity.days.map((item) => item.minutes)) * 55)), backgroundColor: day.minutes ? '#0ea5e9' : '#1e293b', borderRadius: 5 }}
                      />
                      <Text style={{ color: '#64748b', fontSize: 9, marginTop: 5 }}>{day.label}</Text>
                    </View>
                  ))}
                </View>
                <Text style={styles.cardDescription}>
                  {trainingActivity.activeDays} de 7 días activos · Solo cuentan sesiones completadas registradas.
                </Text>
              </View>
            )}
            {trainingHistoryLoading ? <Text style={styles.cardDescription}>Cargando sesiones...</Text> : null}
            {trainingHistoryError ? <Text style={styles.trainingError}>{trainingHistoryError}</Text> : null}
            {!trainingHistoryLoading && !trainingHistoryError && trainingHistory.length === 0 ? (
              <View style={styles.card}>
                <Text style={styles.cardDescription}>
                  {['ADMIN', 'COACH', 'CLUB'].includes(authenticatedUser?.role || '') ? 'Aún no hay entrenamientos completados por tus alumnos.' : 'Aún no hay entrenamientos guardados para tu ficha.'}
                </Text>
              </View>
            ) : null}
            {trainingHistory.map((session) => {
              const chartSamples = session.bpmSeries?.slice(-32) || [];
              const sampleValues = chartSamples.map((sample) => sample.bpm);
              const minimumSample = sampleValues.length ? Math.min(...sampleValues) : 0;
              const maximumSample = sampleValues.length ? Math.max(...sampleValues) : 0;
              return (
                <View key={session.id} style={styles.card}>
                  <View style={styles.rowBetween}>
                    <Text style={styles.cardHeaderTitle}>{session.title || 'Entrenamiento'}</Text>
                    <Text style={styles.historyStatus}>{session.status || 'COMPLETED'}</Text>
                  </View>
                  {['ADMIN', 'COACH', 'CLUB'].includes(authenticatedUser?.role || '') && session.athleteName ? (
                    <Text style={{ color: '#7dd3fc', fontSize: 12, fontWeight: '700', marginTop: 2 }}>{session.athleteName}</Text>
                  ) : null}
                  <Text style={styles.cardDescription}>{new Date(session.date).toLocaleDateString('es-ES')} · {session.type}</Text>
                  <View style={styles.historyMetrics}>
                    <Text style={styles.statLabel}>{session.durationMinutes} min</Text>
                    <Text style={styles.statLabel}>{session.avgHeartRateBpm > 0 ? `${session.avgHeartRateBpm} BPM medio` : 'Sin PPM'}</Text>
                    <Text style={styles.statLabel}>TRIMP {session.trimpScore}</Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => setExpandedTrainingId((current) => current === session.id ? null : session.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`${expandedTrainingId === session.id ? 'Ocultar' : 'Ver'} resumen de ${session.title}`}
                    style={{ marginTop: 10, paddingVertical: 6 }}
                  >
                    <Text style={{ color: '#38bdf8', fontSize: 12, fontWeight: '700' }}>
                      {expandedTrainingId === session.id ? 'Ocultar resumen' : 'Ver resumen completo'}
                    </Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => setHeartRateDetail(session)}
                    accessibilityRole="button"
                    accessibilityLabel={`Ver pulsaciones por ejercicio de ${session.title}`}
                    style={{ marginTop: 4, paddingVertical: 6 }}
                  >
                    <Text style={{ color: '#7dd3fc', fontSize: 12, fontWeight: '700' }}>Ver pulsaciones por ejercicio</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => void shareTrainingPdf(session).catch((error) => Alert.alert('No se pudo generar el PDF', error instanceof Error ? error.message : 'Error al generar el PDF.'))}
                    accessibilityRole="button"
                    accessibilityLabel={`Guardar PDF de ${session.title}`}
                    style={{ marginTop: 4, paddingVertical: 6 }}
                  >
                    <Text style={{ color: '#7dd3fc', fontSize: 12, fontWeight: '700' }}>Guardar o compartir PDF</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => confirmDeleteCompletedTraining(session)}
                    accessibilityRole="button"
                    accessibilityLabel={`Eliminar entrenamiento ${session.title}`}
                    style={{ marginTop: 4, paddingVertical: 6, flexDirection: 'row', alignItems: 'center', gap: 6 }}
                  >
                    <Ionicons name="trash-outline" size={16} color="#ef4444" />
                    <Text style={{ color: '#ef4444', fontSize: 12, fontWeight: '700' }}>Eliminar</Text>
                  </TouchableOpacity>
                  {expandedTrainingId === session.id && (
                    <View style={{ marginTop: 6, paddingTop: 10, borderTopWidth: 1, borderTopColor: '#1e293b' }}>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
                        <Text style={styles.statLabel}>Máximo: {session.maxHeartRateBpm || '—'} BPM</Text>
                        <Text style={styles.statLabel}>Esfuerzo: {session.rpeScore || '—'}/10</Text>
                        <Text style={styles.statLabel}>Muestras reales: {session.bpmSeries?.length || 0}</Text>
                      </View>
                      {session.bpmSeries?.length ? (
                        <View>
                          <Text style={[styles.cardDescription, { marginTop: 12, marginBottom: 8 }]}>Curva de muestras reales de PPM</Text>
                          <View style={{ height: 68, flexDirection: 'row', alignItems: 'flex-end', gap: 2 }}>
                            {chartSamples.map((sample, index) => {
                              const ratio = maximumSample === minimumSample ? 1 : (sample.bpm - minimumSample) / (maximumSample - minimumSample);
                              return (
                                <View
                                  key={`${sample.time}-${index}`}
                                  accessibilityLabel={`${sample.bpm} pulsaciones por minuto`}
                                  style={{
                                    flex: 1,
                                    height: `${Math.round(20 + ratio * 80)}%`,
                                    minWidth: 2,
                                    borderTopLeftRadius: 2,
                                    borderTopRightRadius: 2,
                                    backgroundColor: '#f43f5e',
                                  }}
                                />
                              );
                            })}
                          </View>
                          <Text style={[styles.cardDescription, { marginTop: 5 }]}>
                            {session.bpmSeries[0].bpm} → {session.bpmSeries[session.bpmSeries.length - 1].bpm} BPM
                          </Text>
                        </View>
                      ) : (
                        <Text style={[styles.cardDescription, { marginTop: 10 }]}>
                          {session.blockMetrics?.some((block) => block.sampleCount > 0)
                            ? 'No hay curva detallada; los PPM reales por bloque aparecen abajo.'
                            : 'Esta sesión no tiene muestras reales de PPM guardadas.'}
                        </Text>
                      )}
                      {session.heartRateZones && (
                        <View style={{ marginTop: 12 }}>
                          <Text style={styles.cardDescription}>Tiempo por zonas · Z1 {session.heartRateZones.zone1RecoveryMin} min · Z2 {session.heartRateZones.zone2AerobicMin} min · Z3 {session.heartRateZones.zone3TempoMin} min · Z4 {session.heartRateZones.zone4ThresholdMin} min · Z5 {session.heartRateZones.zone5AnaerobicMin} min</Text>
                        </View>
                      )}
                      {!!session.blockMetrics?.length && (
                        <View style={{ marginTop: 12 }}>
                          <Text style={[styles.cardDescription, { fontWeight: '700', marginBottom: 5 }]}>PPM por bloque</Text>
                          {session.blockMetrics.map((block, index) => (
                            <Text key={block.id || index} style={[styles.cardDescription, { marginTop: 3 }]}>
                              {attemptLabel(block)} · ID {block.id}: {block.sampleCount > 0
                                ? `${block.avgBpm} BPM medio · ${block.maxBpm} BPM máximo · ${block.sampleCount} muestras`
                                : 'Sin muestras reales'}
                            </Text>
                          ))}
                        </View>
                      )}
                    </View>
                  )}
                </View>
              );
            })}
          </View>
        )}

        {/* TAB 3: ASISTENTE TÁCTICO & IA */}
        {currentTab === 'ai' && (
          <View style={styles.tabContent}>
            <View style={styles.card}>
              <View style={styles.rowBetween}>
                <View style={styles.rowCenter}>
                  <MaterialCommunityIcons name="brain" size={22} color="#10b981" />
                  <Text style={[styles.cardHeaderTitle, { marginLeft: 8 }]}>
                    MOTOR IA v2.4 ADAPTIVE
                  </Text>
                </View>
                <View style={styles.accuracyTag}>
                  <Text style={styles.accuracyTagText}>
                    {currentBpm > 0
                      ? `${currentBpm} BPM en vivo`
                      : trainingHistory.length > 0
                        ? `${trainingHistory.length} sesiones registradas`
                        : 'Sin datos de entrenamiento'}
                  </Text>
                </View>
              </View>

              <Text style={styles.cardDescription}>
                Consulta los planes publicados por tu entrenador y los trabajos correctivos asignados. La IA no cambia puntuaciones ni resultados de competición.
              </Text>

              {!!aiAdvice && <View style={styles.aiResultBox}><Text style={styles.aiResultText}>{aiAdvice}</Text></View>}
              <TouchableOpacity
                style={[styles.primaryButton, { backgroundColor: '#059669', marginTop: 14 }]}
                onPress={triggerAIRecheck}
                disabled={aiGenerating}
              >
                <Ionicons name="sparkles" size={16} color="#fff" />
                <Text style={styles.primaryButtonText}>
                  {aiGenerating ? 'Analizando rendimiento...' : 'Consultar recomendación de esfuerzo'}
                </Text>
              </TouchableOpacity>
            </View>

            <View style={styles.card}>
              <Text style={styles.cardHeaderTitle}>PLANIFICACIÓN SEMANAL</Text>
              {aiTrainingLoading && <ActivityIndicator color="#38bdf8" style={{ marginTop: 12 }} />}
              {!!aiTrainingError && <Text style={[styles.cardDescription, { color: '#fda4af' }]}>{aiTrainingError}</Text>}
              {!aiTrainingLoading && !aiPlans.length && !aiTrainingError && (
                <Text style={styles.cardDescription}>Tu entrenador aún no ha publicado un plan semanal.</Text>
              )}
              {aiPlans.map((record) => {
                const weeklyPlan = record.plan || {};
                return (
                  <View key={record.id} style={{ borderTopWidth: 1, borderTopColor: '#1e293b', marginTop: 12, paddingTop: 12 }}>
                    <Text style={styles.cardHeaderTitle}>{record.objective || weeklyPlan.objective || 'Plan semanal'}</Text>
                    <Text style={styles.cardDescription}>
                      Semana {record.week_start} · {record.periodization_phase}
                    </Text>
                    {(weeklyPlan.sessions || []).map((session: any, index: number) => (
                      <View key={`${session.date}-${index}`} style={{ marginTop: 10 }}>
                        <Text style={{ color: '#7dd3fc', fontWeight: '700', fontSize: 12 }}>
                          {session.date} · {session.title}{session.optional ? ' · Opcional' : ''} · {session.durationMinutes} min
                        </Text>
                        <Text style={styles.cardDescription}>{session.objective}</Text>
                        {(session.blocks || []).map((block: any, blockIndex: number) => (
                          <View key={`${block.name}-${blockIndex}`} style={{ marginTop: 8, padding: 9, backgroundColor: '#0b1726', borderRadius: 10 }}>
                            <Text style={{ color: '#cbd5e1', fontSize: 11, fontWeight: '800' }}>
                              {block.name} · repetir {block.repetitions ?? '?'} vez/veces
                            </Text>
                            {!!block.instructions?.trim() && (
                              <Text style={[styles.cardDescription, { marginTop: 5 }]}>{block.instructions}</Text>
                            )}
                            {(block.exercises || []).map((exercise: any, exerciseIndex: number) => {
                              const selection: TabataExerciseSelection = {
                                planId: record.id,
                                planTitle: record.objective || weeklyPlan.objective || 'Plan semanal',
                                sessionTitle: session.title,
                                blockKey: `${record.id}:${session.date}:${blockIndex}`,
                                block,
                                exerciseIndex,
                                exercise,
                              };
                              return (
                                <TouchableOpacity
                                  key={`${exercise.name}-${exerciseIndex}`}
                                  disabled={!exercise.timer}
                                  onPress={() => {
                                    setTabataInitialSelection(selection);
                                    setCurrentTab('tabata');
                                  }}
                                  style={{ marginTop: 6, padding: 8, backgroundColor: '#172033', borderRadius: 8, opacity: exercise.timer ? 1 : 0.55 }}
                                >
                                  <Text style={[styles.cardDescription, { color: '#7dd3fc' }]}>
                                    {exercise.name} · {exercise.objective}
                                  </Text>
                                  <Text style={[styles.cardDescription, { marginTop: 3 }]}>{exercise.instructions}</Text>
                                  {!!exercise.coachingCues?.length && (
                                    <Text style={[styles.cardDescription, { marginTop: 3 }]}>Claves técnicas: {exercise.coachingCues.join(' · ')}</Text>
                                  )}
                                  <Text style={{ color: '#7dd3fc', fontSize: 10, marginTop: 3 }}>
                                    {exercise.timer
                                      ? `${exercise.timer.workSeconds ?? '?'}s trabajo · ${exercise.timer.rounds ?? '?'} vueltas · descanso ${exercise.timer.roundRestSeconds ?? '?'}s · Tocar para cargar en Tabata`
                                      : 'Este plan no tiene parámetros Tabata.'}
                                  </Text>
                                </TouchableOpacity>
                              );
                            })}
                          </View>
                        ))}
                        {!!session.recoveryNotes?.length && (
                          <Text style={[styles.cardDescription, { color: '#7dd3fc', marginTop: 6 }]}>Recuperación: {session.recoveryNotes.join(' · ')}</Text>
                        )}
                        {(!session.blocks || session.blocks.length === 0) && (session.exercises || []).map((exercise: any, exerciseIndex: number) => (
                          <Text key={`${exercise.name}-${exerciseIndex}`} style={styles.cardDescription}>
                            • {exercise.name}: {exercise.instructions}
                          </Text>
                        ))}
                      </View>
                    ))}
                  </View>
                );
              })}
            </View>

            <View style={styles.card}>
              <Text style={styles.cardHeaderTitle}>TRABAJOS CORRECTIVOS Y OPCIONALES</Text>
              {!aiTrainingLoading && !correctiveWorks.length && (
                <Text style={styles.cardDescription}>No tienes trabajos correctivos asignados.</Text>
              )}
              {correctiveWorks.map((work) => (
                <View key={work.id} style={{ borderTopWidth: 1, borderTopColor: '#1e293b', marginTop: 12, paddingTop: 12 }}>
                  <Text style={styles.cardHeaderTitle}>{work.title}{work.optional ? ' · Opcional' : ''}</Text>
                  <Text style={styles.cardDescription}>{work.objective}</Text>
                  {work.planned_session_date && (
                    <Text style={[styles.cardDescription, { color: '#7dd3fc' }]}>Sesión: {work.planned_session_date}</Text>
                  )}
                  {(work.exercises || []).map((exercise: any, index: number) => (
                    <Text key={`${exercise.name}-${index}`} style={styles.cardDescription}>
                      • {exercise.name}: {exercise.instructions}
                    </Text>
                  ))}
                  {work.status === 'ASSIGNED' && (
                    <TouchableOpacity
                      style={[styles.primaryButton, { marginTop: 8 }]}
                      onPress={() => updateCorrectiveWorkStatus(work.id, 'IN_PROGRESS')}
                    >
                      <Text style={styles.primaryButtonText}>Empezar trabajo</Text>
                    </TouchableOpacity>
                  )}
                  {work.status === 'IN_PROGRESS' && (
                    <TouchableOpacity
                      style={[styles.primaryButton, { marginTop: 8 }]}
                      onPress={() => updateCorrectiveWorkStatus(work.id, 'COMPLETED')}
                    >
                      <Text style={styles.primaryButtonText}>Marcar como completado</Text>
                    </TouchableOpacity>
                  )}
                </View>
              ))}
            </View>
          </View>
        )}

        {/* TAB 4: MI FICHA & BIOMETRÍA */}
        {currentTab === 'profile' && (
          <View style={styles.tabContent}>
            <View style={styles.card}>
              <View style={styles.profileHeader}>
                <View style={styles.profileAvatar}>
                  <Text style={styles.profileAvatarText}>
                    {currentAthlete.name
                      .split(' ')
                      .map((n) => n[0])
                      .join('')}
                  </Text>
                </View>
                <View style={{ flex: 1 }}>
                  <Text style={styles.profileName}>{currentAthlete.name}</Text>
                  <Text style={styles.profileCategory}>{currentAthlete.category}</Text>
                  <Text style={styles.profileClub}>{currentAthlete.club}</Text>
                </View>
              </View>

              <View style={styles.bioMatrix}>
                <View style={styles.bioMatrixItem}>
                  <Text style={styles.bioMatrixLbl}>Readiness</Text>
                  <Text style={[styles.bioMatrixVal, { color: !dailyReadiness ? '#94a3b8' : dailyReadiness.score >= 65 ? '#34d399' : dailyReadiness.score >= 45 ? '#fbbf24' : '#f43f5e' }]}>
                    {dailyReadiness ? `${Math.round(dailyReadiness.score)}%` : 'Sin datos'}
                  </Text>
                </View>
                <View style={styles.bioMatrixItem}>
                  <Text style={styles.bioMatrixLbl}>VO2 Máx</Text>
                  <Text style={[styles.bioMatrixVal, { color: '#38bdf8' }]}>
                    {currentAthlete.vo2max}
                  </Text>
                </View>
                <View style={styles.bioMatrixItem}>
                  <Text style={styles.bioMatrixLbl}>FC Reposo</Text>
                  <Text style={[styles.bioMatrixVal, { color: '#f43f5e' }]}>
                    {currentAthlete.restBpm} BPM
                  </Text>
                </View>
              </View>

              <Text style={styles.cardDescription}>
                Readiness es una estimación de tu preparación para entrenar (0–100), calculada con sueño, estrés, recuperación y carga. No es un diagnóstico médico.{dailyReadiness?.estimated ? ' Se han usado valores estimados por falta de datos.' : ''}
              </Text>
              {!!readinessError && <Text style={{ color: '#fda4af', fontSize: 12 }}>{readinessError}</Text>}
              <TouchableOpacity onPress={() => setCurrentTab('readiness')}><Text style={{ color: '#38bdf8', marginBottom: 8 }}>Ver y registrar readiness</Text></TouchableOpacity>
              {authenticatedUser?.role === 'ATHLETE' && <TouchableOpacity onPress={() => setProfileModalVisible(true)}><Text style={{ color: '#38bdf8', marginBottom: 12 }}>Modificar datos opcionales de mi ficha</Text></TouchableOpacity>}
              {!!clubAccessError && <Text style={{ color: '#fda4af' }}>{clubAccessError}</Text>}
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Grado Federativo:</Text>
                <Text style={styles.detailValue}>{currentAthlete.belt}</Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Peso / Altura Oficial:</Text>
                <Text style={styles.detailValue}>
                  {currentAthlete.weight} kg / {currentAthlete.height} cm
                </Text>
              </View>
              <View style={styles.detailRow}>
                <Text style={styles.detailLabel}>Técnica Favorita:</Text>
                <Text style={[styles.detailValue, { color: '#38bdf8' }]}>
                  {currentAthlete.favouriteKick}
                </Text>
              </View>
              <View style={[styles.detailRow, { borderBottomWidth: 0 }]}>
                <Text style={styles.detailLabel}>Efectividad de Combate:</Text>
                <Text style={[styles.detailValue, { color: '#fbbf24' }]}>
                  {currentAthlete.record.wins} Victorias - {currentAthlete.record.losses} Derrotas (
                  {Math.round(
                    (currentAthlete.record.wins /
                      (currentAthlete.record.wins + currentAthlete.record.losses)) *
                    100
                  )}
                  %)
                </Text>
              </View>
            </View>

            {/* Sync & Cloud Card */}
            <View style={styles.card}>
              <Text style={styles.cardHeaderTitle}>CONEXIÓN CON PANEL DE ADMINISTRACIÓN</Text>
              <Text style={styles.cardDescription}>
                Tus datos biométricos y de pulsometría se sincronizan en tiempo real con el Director y
                Entrenador federativo a través del servidor de TKDCore.
              </Text>
              <View style={styles.syncStatusRow}>
                <Ionicons name="cloud-done" size={18} color="#34d399" />
                <Text style={styles.syncStatusText}>Base de datos PostgreSQL / SQLite en línea</Text>
              </View>
            </View>
          </View>
        )}

        {currentTab === 'club' && (clubAccess || ['ADMIN', 'CLUB', 'COACH'].includes(authenticatedUser?.role || '')) && (
          <View style={styles.tabContent}>
            <ClubHub
              athleteId={currentAthlete.id === 'unassigned' ? undefined : currentAthlete.id}
              clubId={authenticatedUser?.clubId || authenticatedUser?.profile?.clubId}
              role={authenticatedUser?.role || 'ATHLETE'}
            />
          </View>
        )}
        {currentTab === 'family' && <View style={styles.tabContent}><GamificationProgram /></View>}
        {currentTab === 'readiness' && (
          <View style={styles.tabContent}>
            <ReadinessScreen
              role={authenticatedUser?.role || 'ATHLETE'}
              clubId={authenticatedUser?.clubId || authenticatedUser?.profile?.clubId}
              hasOwnAthlete={Boolean(authenticatedUser?.profile?.athleteId)}
            />
          </View>
        )}
      </ScrollView>
      <View style={styles.navBar}>


        <TouchableOpacity
          style={styles.navItem}
          onPress={() => setCurrentTab('training')}
        >
          <MaterialCommunityIcons
            name="dumbbell"
            size={24}
            color={['training', 'telemetry', 'tabata'].includes(currentTab) ? '#38bdf8' : '#64748b'}
          />
          <Text style={[styles.navItemText, ['training', 'telemetry', 'tabata'].includes(currentTab) && styles.navItemTextActive]}>
            Entreno
          </Text>
        </TouchableOpacity>

        {(clubAccess || ['ADMIN', 'CLUB', 'COACH'].includes(authenticatedUser?.role || '')) && <TouchableOpacity style={styles.navItem} accessibilityRole="button" onPress={() => setCurrentTab('club')}>
          <Ionicons name="people-outline" size={24} color={currentTab === 'club' ? '#38bdf8' : '#64748b'} />
          <Text style={[styles.navItemText, currentTab === 'club' && styles.navItemTextActive]}>Mi club</Text>
        </TouchableOpacity>}

        <TouchableOpacity style={styles.navItem} onPress={openMoreFunctions} accessibilityRole="button" accessibilityLabel="Más funciones">
          <Ionicons name="add-circle" size={32} color="#38bdf8" />
          <Text style={styles.navItemText}>Más</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navItem}
          onPress={() => setCurrentTab('history')}
        >
          <Ionicons name="time-outline" size={22} color={currentTab === 'history' ? '#38bdf8' : '#64748b'} />
          <Text style={[styles.navItemText, currentTab === 'history' && styles.navItemTextActive]}>Historial</Text>
        </TouchableOpacity>

        <TouchableOpacity
          style={styles.navItem}
          onPress={() => setCurrentTab('profile')}
        >
          <Ionicons
            name="person"
            size={22}
            color={currentTab === 'profile' ? '#38bdf8' : '#64748b'}
          />
          <Text
            style={[
              styles.navItemText,
              currentTab === 'profile' && styles.navItemTextActive,
            ]}
          >
            Mi Ficha
          </Text>
        </TouchableOpacity>

        </View>

        <MoreFunctions visible={moreVisible} role={authenticatedUser?.role} refreshing={moreRefreshing} error={moreError} onClose={() => setMoreVisible(false)} onSelect={(destination) => {
          setMoreVisible(false);
          if (destination === 'coach') { if (authenticatedUser?.role === 'COACH') setAppMode('coach'); }
          else setCurrentTab(destination);
        }} />

        <TrainingHeartRateDetail session={heartRateDetail} onClose={() => setHeartRateDetail(null)} />
        <ProfileCompletionModal
          visible={profileModalVisible}
          onDone={() => { setProfileModalVisible(false); setProfileRefresh((value) => value + 1); }}
          onSkip={() => setProfileModalVisible(false)}
        />

        <WorkoutSessionScreen
          visible={workoutScreenVisible && (scheduledWorkoutRunning || isTrainingRunning)}
        title={scheduledWorkout?.title || TRAINING_MODES.find((mode) => mode.key === trainingMode)?.label || 'Entrenamiento'}
        modeLabel={scheduledWorkout ? 'Programado' : TRAINING_MODES.find((mode) => mode.key === trainingMode)?.label || 'Manual'}
        currentBpm={currentBpm}
        heartRateConnected={isConnected}
        elapsedSeconds={scheduledWorkout ? scheduledWorkoutElapsed : trainingElapsed}
        blocks={scheduledWorkout
          ? [
            ...(scheduledWorkout.blocks?.length
              ? scheduledWorkout.blocks
              : [{
                id: `block-${scheduledWorkout.id}`,
                title: scheduledWorkout.title,
                durationMinutes: Math.max(1, scheduledWorkout.durationMinutes || 1),
              }]),
            ...scheduledExtraBlocks,
          ]
          : undefined}
        scheduled={Boolean(scheduledWorkout)}
        scheduledBlockIndex={scheduledWorkoutBlockIndex}
        scheduledBlockCompleted={scheduledWorkoutBlockCompleted}
        scheduledAwaitingBlock={scheduledAwaitingBlock}
        scheduledAttemptId={scheduledAttemptId}
        synchronizedTabata={scheduledTimer}
        advancedRequest={advancedTabataRequest}
        sessionId={scheduledWorkout?.id || String(trainingStartedAtRef.current ?? '')}
        onSelectBlock={scheduledWorkout ? (index) => setSelectScheduledBlockRequest((previous) => ({ index, requestId: (previous?.requestId || 0) + 1 })) : undefined}
        onAddExtraBlock={scheduledWorkout ? () => setAddExtraBlockRequest((request) => request + 1) : undefined}
        onFinishBlock={scheduledWorkout
          ? () => setFinishScheduledBlockRequest((request) => request + 1)
          : undefined}
        onClose={() => setWorkoutScreenVisible(false)}
        finishing={scheduledWorkoutFinishing}
        onFinish={scheduledWorkout ? (extraBlockNames) => setFinishScheduledWorkoutRequest((previous) => ({ requestId: previous.requestId + 1, extraBlockNames })) : trainingMode === 'round-races' ? undefined : () => { void toggleTraining(); }}
      />

      {/* Selector de pulsómetros y dispositivos BLE */}
      <Modal
        visible={bleScanModalVisible}
        transparent
        animationType="slide"
        onRequestClose={() => setBleScanModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <View style={styles.rowCenter}>
                <MaterialCommunityIcons name="bluetooth" size={22} color="#38bdf8" />
                <Text style={[styles.cardHeaderTitle, { marginLeft: 8 }]}>PULSÓMETROS CERCANOS</Text>
              </View>
              <CloseButton onPress={() => setBleScanModalVisible(false)} />
            </View>
            <Text style={[styles.cardDescription, { marginTop: 8 }]}>
              Busca HONOR Band 7, COOSPO HW9 y otros anuncios BLE. Detectar un dispositivo no confirma que sea compatible: la conexión comprobará el perfil Heart Rate estándar.
            </Text>

            {ble.status === 'scanning' && (
              <View style={styles.bleSearchStatus}>
                <Ionicons name="radio-outline" size={18} color="#facc15" />
                <Text style={styles.bleSearchStatusText}>Escaneando dispositivos...</Text>
              </View>
            )}

            {ble.nearbyDevices.length === 0 && ble.status !== 'scanning' && (
              <View style={styles.bleEmptyState}>
                <MaterialCommunityIcons name="heart-pulse" size={28} color="#475569" />
                <Text style={styles.bleEmptyTitle}>No se encontraron pulsómetros</Text>
                <Text style={styles.bleEmptyText}>Enciende el sensor, activa su modo de conexión y vuelve a buscar.</Text>
              </View>
            )}

            <ScrollView style={styles.bleDeviceList} contentContainerStyle={{ gap: 8 }}>
              {[...ble.nearbyDevices]
                .sort((a, b) => Number(advertisesHeartRateService(b)) - Number(advertisesHeartRateService(a)))
                .map((device) => {
                  const advertisedServices = device.serviceUUIDs || [];
                  const hasHeartRateService = advertisesHeartRateService(device);
                  return (
                    <TouchableOpacity
                      key={device.id}
                      style={styles.bleDeviceRow}
                      onPress={async () => {
                        setBleScanModalVisible(false);
                        await ble.connect(device);
                      }}
                    >
                      <View style={styles.bleDeviceIcon}>
                        <MaterialCommunityIcons name="heart-pulse" size={20} color="#38bdf8" />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={styles.bleDeviceName}>{device.name || 'Nombre anunciado: no disponible'}</Text>
                        <Text style={styles.bleDeviceId}>Nombre local: {device.localName || 'no disponible'}</Text>
                        <Text style={styles.bleDeviceId}>{device.id}</Text>
                        <Text style={styles.bleDeviceId}>RSSI: {device.rssi !== null ? `${device.rssi} dBm` : 'no disponible'}</Text>
                        <Text style={styles.bleDeviceId}>
                          Servicios anunciados: {advertisedServices.length ? advertisedServices.join(', ') : 'ninguno'}
                        </Text>
                        <Text style={[styles.bleDeviceId, { color: hasHeartRateService ? '#4ade80' : '#facc15' }]}>
                          {hasHeartRateService
                            ? '180D anunciado; compatibilidad GATT pendiente de comprobar'
                            : 'Detectado, pero no anuncia 180D; compatibilidad pendiente de comprobar'}
                        </Text>
                      </View>
                      <Ionicons name="chevron-forward" size={18} color="#64748b" />
                    </TouchableOpacity>
                  );
                })}
            </ScrollView>

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
              <TouchableOpacity style={[styles.primaryButton, { flex: 1, backgroundColor: '#0369a1' }]} onPress={() => ble.startScan()} disabled={ble.status === 'scanning'}>
                <Ionicons name="search-outline" size={16} color="#fff" />
                <Text style={styles.primaryButtonText}>Buscar de nuevo</Text>
              </TouchableOpacity>

            </View>
          </View>
        </View>
      </Modal>

      {/* Modal de conexión al servidor */}
      <Modal
        visible={apiUrlModalVisible}
        transparent={true}
        animationType="fade"
        onRequestClose={() => setApiUrlModalVisible(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalCard}>
            <View style={styles.rowBetween}>
              <View style={styles.rowCenter}>
                <Ionicons name="cloud-upload-outline" size={22} color="#38bdf8" />
                <Text style={[styles.cardHeaderTitle, { marginLeft: 8 }]}>CONEXIÓN API TKDCORE</Text>
              </View>
              <CloseButton onPress={() => setApiUrlModalVisible(false)} />
            </View>

            <Text style={[styles.cardDescription, { marginTop: 8 }]}>
              Configura la URL de la API de TKDCore en serverfotos:
            </Text>

            <TextInput
              style={styles.apiTextInput}
              value={inputApiUrl}
              onChangeText={setInputApiUrl}
              placeholder={DEFAULT_API_URL}
              placeholderTextColor="#64748b"
              autoCapitalize="none"
              autoCorrect={false}
            />

            <View style={{ flexDirection: 'row', gap: 8, marginTop: 14 }}>
              <TouchableOpacity
                style={[styles.primaryButton, { flex: 1, backgroundColor: '#0284c7' }]}
                onPress={() => {
                  setApiUrl(inputApiUrl);
                  setApiUrlModalVisible(false);
                }}
              >
                <Ionicons name="checkmark-circle-outline" size={16} color="#fff" />
                <Text style={styles.primaryButtonText}>Guardar</Text>
              </TouchableOpacity>

              <TouchableOpacity
                style={[styles.primaryButton, { backgroundColor: '#1e293b' }]}
                onPress={() => {
                  setInputApiUrl(DEFAULT_API_URL);
                  setApiUrl(DEFAULT_API_URL);
                  setApiUrlModalVisible(false);
                }}
              >
                <Text style={[styles.primaryButtonText, { color: '#94a3b8' }]}>Por Defecto</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#06090f',
  },
  header: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
    backgroundColor: '#080c14',
  },
  headerTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  logoBadge: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: '#0c1929',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 10,
    borderWidth: 1,
    borderColor: '#0284c7',
  },
  rowCenter: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 15,
    fontWeight: '900',
    color: '#ffffff',
    letterSpacing: 0.5,
  },
  headerSubtitle: {
    fontSize: 11,
    color: '#94a3b8',
  },
  proTag: {
    backgroundColor: 'rgba(244, 63, 94, 0.2)',
    borderColor: 'rgba(244, 63, 94, 0.4)',
    borderWidth: 1,
    borderRadius: 4,
    paddingHorizontal: 5,
    paddingVertical: 1,
    marginLeft: 6,
  },
  proTagText: {
    color: '#f43f5e',
    fontSize: 9,
    fontWeight: 'bold',
  },
  athleteSwitchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#0f172a',
    borderWidth: 1,
    borderColor: '#334155',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  athleteSwitchText: {
    color: '#e2e8f0',
    fontSize: 12,
    fontWeight: '600',
    marginLeft: 4,
  },
  statusBarWrapper: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 8,
    backgroundColor: '#080c14',
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  statusPill: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#082f49',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
  },
  liveIndicator: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#38bdf8',
    marginRight: 6,
  },
  statusPillText: {
    color: '#38bdf8',
    fontSize: 10,
    fontWeight: '600',
  },
  contentContainer: {
    flex: 1,
    padding: 16,
  },
  tabContent: {
    paddingBottom: 24,
  },
  historyStatus: { color: '#34d399', fontSize: 10, fontWeight: '700' },
  historyMetrics: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', marginTop: 10, gap: 8 },
  card: {
    backgroundColor: '#0b111e',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#1e293b',
    padding: 16,
    marginBottom: 16,
  },
  disabledScoreCard: {
    opacity: 0.55,
  },
  rowBetween: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  cardHeaderTitle: {
    fontSize: 12,
    fontWeight: '800',
    color: '#94a3b8',
    letterSpacing: 0.8,
  },
  cardDescription: {
    fontSize: 12,
    color: '#94a3b8',
    marginTop: 6,
    lineHeight: 18,
  },
  trainingModeGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 14,
  },
  trainingModeCard: {
    width: '48%',
    minHeight: 108,
    padding: 12,
    borderRadius: 12,
    backgroundColor: '#080d17',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  trainingModeCardActive: {
    backgroundColor: '#082f49',
    borderColor: '#0284c7',
  },
  trainingModeLabel: {
    color: '#f8fafc',
    fontSize: 13,
    fontWeight: '800',
    marginTop: 8,
  },
  trainingModeDescription: {
    color: '#64748b',
    fontSize: 10,
    lineHeight: 14,
    marginTop: 4,
  },
  trainingTimer: {
    color: '#f8fafc',
    fontSize: 28,
    fontWeight: '900',
    fontVariant: ['tabular-nums'],
  },
  trainingDataRow: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    backgroundColor: '#080d17',
    borderRadius: 12,
    padding: 12,
    marginTop: 16,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  trainingHint: {
    color: '#fbbf24',
    fontSize: 11,
    lineHeight: 16,
    textAlign: 'center',
    marginTop: 12,
  },
  raceProtocolBox: {
    marginTop: 14,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#172554',
    borderWidth: 1,
    borderColor: '#1d4ed8',
  },
  racePhaseLabel: {
    color: '#bfdbfe',
    fontSize: 12,
    fontWeight: '900',
  },
  raceProtocolText: {
    color: '#93c5fd',
    fontSize: 10,
    lineHeight: 15,
    marginTop: 4,
  },
  recoveryBox: {
    marginTop: 12,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#052e16',
    borderWidth: 1,
    borderColor: '#166534',
  },
  recoveryValue: {
    color: '#86efac',
    fontSize: 12,
    fontWeight: '800',
    marginTop: 6,
  },
  recoveryPlan: {
    color: '#bbf7d0',
    fontSize: 11,
    lineHeight: 16,
    marginTop: 5,
  },
  trainingError: {
    color: '#fca5a5',
    fontSize: 11,
    lineHeight: 16,
    marginTop: 12,
  },
  bleSearchStatus: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    marginTop: 14,
    borderRadius: 10,
    backgroundColor: '#422006',
    borderWidth: 1,
    borderColor: '#854d0e',
  },
  bleSearchStatusText: {
    color: '#fde68a',
    fontSize: 12,
    fontWeight: '600',
  },
  bleEmptyState: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 12,
  },
  bleEmptyTitle: {
    color: '#cbd5e1',
    fontSize: 13,
    fontWeight: '700',
    marginTop: 8,
  },
  bleEmptyText: {
    color: '#64748b',
    fontSize: 11,
    textAlign: 'center',
    marginTop: 6,
    lineHeight: 16,
  },
  bleDeviceList: {
    maxHeight: 220,
    marginTop: 12,
  },
  bleDeviceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 12,
    borderRadius: 10,
    backgroundColor: '#111827',
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  bleDeviceIcon: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#082f49',
  },
  bleDeviceName: {
    color: '#f8fafc',
    fontSize: 13,
    fontWeight: '700',
  },
  bleDeviceId: {
    color: '#64748b',
    fontSize: 10,
    marginTop: 3,
  },
  zoneTag: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 8,
    borderWidth: 1,
  },
  zoneTagText: {
    fontSize: 10,
    fontWeight: 'bold',
  },
  bpmDisplayContainer: {
    alignItems: 'center',
    paddingVertical: 20,
  },
  heartIconWrapper: {
    marginBottom: 4,
  },
  bpmNumber: {
    fontSize: 58,
    fontWeight: '900',
    color: '#ffffff',
    fontVariant: ['tabular-nums'],
  },
  bpmUnit: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: 'bold',
    letterSpacing: 1,
    marginTop: -4,
  },
  progressBarBg: {
    height: 8,
    backgroundColor: '#1e293b',
    borderRadius: 4,
    overflow: 'hidden',
    marginBottom: 6,
  },
  progressBarFill: {
    height: '100%',
    borderRadius: 4,
  },
  statLabel: {
    fontSize: 11,
    color: '#64748b',
    fontWeight: '500',
  },
  metricsGrid: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#080d17',
    borderRadius: 12,
    padding: 12,
    marginTop: 16,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  metricItem: {
    alignItems: 'center',
    flex: 1,
  },
  metricItemLabel: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  metricItemValue: {
    fontSize: 16,
    fontWeight: '800',
    color: '#ffffff',
    marginTop: 2,
  },
  primaryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 12,
    marginTop: 16,
    gap: 8,
  },
  primaryButtonText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  zoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  zoneLabel: {
    fontSize: 12,
    fontWeight: '700',
    width: 85,
  },
  zoneDesc: {
    fontSize: 11,
    color: '#94a3b8',
    flex: 1,
  },
  zoneMin: {
    fontSize: 12,
    color: '#e2e8f0',
    fontVariant: ['tabular-nums'],
  },

  // AI Assistant styles
  accuracyTag: {
    backgroundColor: 'rgba(16, 185, 129, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.4)',
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  accuracyTagText: {
    color: '#10b981',
    fontSize: 10,
    fontWeight: 'bold',
  },
  aiResultBox: {
    backgroundColor: '#041d14',
    borderWidth: 1,
    borderColor: '#065f46',
    borderRadius: 12,
    padding: 14,
    marginTop: 12,
  },
  aiResultText: {
    color: '#a7f3d0',
    fontSize: 12,
    lineHeight: 18,
  },
  workoutItem: {
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  workoutDay: {
    color: '#38bdf8',
    fontSize: 11,
    fontWeight: '800',
  },
  workoutDesc: {
    color: '#94a3b8',
    fontSize: 12,
    marginTop: 2,
  },

  // Profile styles
  profileHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  profileAvatar: {
    width: 52,
    height: 52,
    borderRadius: 14,
    backgroundColor: '#0284c7',
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
    borderWidth: 2,
    borderColor: '#38bdf8',
  },
  profileAvatarText: {
    fontSize: 18,
    fontWeight: '900',
    color: '#ffffff',
  },
  profileName: {
    fontSize: 16,
    fontWeight: '800',
    color: '#ffffff',
  },
  profileCategory: {
    fontSize: 12,
    color: '#38bdf8',
    fontWeight: '600',
  },
  profileClub: {
    fontSize: 11,
    color: '#64748b',
  },
  bioMatrix: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    backgroundColor: '#080d17',
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
    borderWidth: 1,
    borderColor: '#1e293b',
  },
  bioMatrixItem: {
    alignItems: 'center',
    flex: 1,
  },
  bioMatrixLbl: {
    fontSize: 10,
    color: '#64748b',
    fontWeight: '600',
    textTransform: 'uppercase',
  },
  bioMatrixVal: {
    fontSize: 16,
    fontWeight: '900',
    marginTop: 2,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 10,
    borderBottomWidth: 1,
    borderBottomColor: '#1e293b',
  },
  detailLabel: {
    fontSize: 12,
    color: '#64748b',
  },
  detailValue: {
    fontSize: 12,
    fontWeight: '600',
    color: '#e2e8f0',
    flexShrink: 1,
    textAlign: 'right',
    maxWidth: '65%',
  },
  syncStatusRow: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#022c22',
    padding: 10,
    borderRadius: 8,
    marginTop: 12,
    gap: 8,
  },
  syncStatusText: {
    color: '#a7f3d0',
    fontSize: 11,
    fontWeight: '500',
  },

  // Bottom Navigation Bar styles
  navBar: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    backgroundColor: '#080c14',
    borderTopWidth: 1,
    borderTopColor: '#1e293b',
    paddingVertical: 8,
    paddingBottom: 12,
  },
  navItem: {
    alignItems: 'center',
    flex: 1,
  },
  navItemText: {
    fontSize: 10,
    color: '#64748b',
    marginTop: 4,
    fontWeight: '500',
  },
  navItemTextActive: {
    color: '#38bdf8',
    fontWeight: 'bold',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.75)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  modalCard: {
    backgroundColor: '#0d131f',
    borderRadius: 16,
    borderWidth: 1,
    borderColor: '#1e293b',
    padding: 20,
    width: '100%',
    maxWidth: 400,
  },
  apiTextInput: {
    backgroundColor: '#06090f',
    borderColor: '#334155',
    borderWidth: 1,
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    color: '#f8fafc',
    fontSize: 13,
    marginTop: 8,
  },
});
