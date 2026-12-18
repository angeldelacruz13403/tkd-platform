import React, { useEffect, useRef, useState } from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { fetchApi } from './api';
import type { TabataConfig } from './ai-workout';
import { sharedClock, sharedTimerSeconds, serverClockOffset } from './synchronized-tabata';
import type { SynchronizedTabata as Snapshot } from './synchronized-tabata';
import useTabataRoundSound from './useTabataRoundSound';

export default function SynchronizedTabata({ sessionId, snapshot, config, disabled, startRequest }: {
  sessionId: string; snapshot?: Snapshot; config: TabataConfig; disabled: boolean;
  startRequest?: { id: number; config: TabataConfig };
}) {
  const playRoundEnd = useTabataRoundSound();
  const [local, setLocal] = useState<Snapshot>();
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const commandInFlight = useRef(false);
  const lastIndexRef = useRef<number | null>(null);
  const lastRunningRef = useRef(false);
  const current = disabled ? undefined : snapshot && (!local || Date.parse(snapshot.updatedAt) >= Date.parse(local.updatedAt)) ? snapshot : local;
  const command = async (action: string, values = config) => {
    if (disabled || commandInFlight.current) return;
    commandInFlight.current = true; setBusy(true);
    const requestedAt = Date.now();
    try {
      const result = await fetchApi('trainings/timer', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ sessionIds: [sessionId], action, config: values }) });
      const saved = result.data?.find((row: { session_id: string }) => row.session_id === sessionId);
      if (!saved?.snapshot) throw new Error('No se recibió el estado del reloj compartido.');
      setLocal({ ...saved.snapshot, serverOffsetMs: serverClockOffset(result.timestamp, result.serverReceivedAt, requestedAt, Date.now()) }); setError('');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'No se pudo sincronizar el Tabata.'); }
    finally { commandInFlight.current = false; setBusy(false); }
  };
  useEffect(() => { setLocal(undefined); setError(''); lastIndexRef.current = null; lastRunningRef.current = false; }, [sessionId]);
  useEffect(() => { if (startRequest) void command('start', startRequest.config); }, [startRequest?.id]);
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 100); return () => clearInterval(timer); }, []);
  const clock = current ? sharedClock(current, now) : undefined;
  const step = clock ? current?.steps[clock.index] : undefined;
  const seconds = current ? sharedTimerSeconds(current, now) : 0;

  useEffect(() => {
    if (!clock || !current) {
      lastIndexRef.current = null;
      lastRunningRef.current = false;
      return;
    }
    const soundEnabled = config.advanced?.sound !== false && (config as any).sound !== false;
    const currentIndex = clock.index;
    const isRunning = clock.running;
    const wasRunning = lastRunningRef.current;
    const previousIndex = lastIndexRef.current;

    if (previousIndex === null) {
      lastIndexRef.current = currentIndex;
      lastRunningRef.current = isRunning;
      return;
    }

    if (isRunning && currentIndex !== previousIndex) {
      lastIndexRef.current = currentIndex;
      if (soundEnabled) playRoundEnd();
    } else if (wasRunning && !isRunning && previousIndex < current.steps.length && currentIndex >= current.steps.length) {
      lastIndexRef.current = currentIndex;
      if (soundEnabled) playRoundEnd();
    }

    lastRunningRef.current = isRunning;
  }, [clock?.index, clock?.running, current?.steps.length, config, playRoundEnd]);
  const time = `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
  const totalSeconds = current?.steps?.reduce((sum, item) => sum + (item.manual ? 0 : item.seconds), 0) ?? 0;
  const totalTime = `${String(Math.floor(totalSeconds / 60)).padStart(2, '0')}:${String(totalSeconds % 60).padStart(2, '0')}`;
  const button = (title: string, action: string) => <TouchableOpacity accessibilityRole="button" disabled={busy || disabled} onPress={() => void command(action)} style={{ flexGrow: 1, minWidth: 120, padding: 12, borderRadius: 12, backgroundColor: '#0c4a6e', opacity: busy || disabled ? 0.5 : 1 }}><Text style={{ color: '#e0f2fe', fontWeight: '700', textAlign: 'center' }}>{title}</Text></TouchableOpacity>;
  return <View testID="shared-tabata" style={{ padding: 16, backgroundColor: '#080c14', borderRadius: 16, marginBottom: 16 }}>
    <Text style={{ color: '#38bdf8', fontWeight: '800' }}>TABATA SINCRONIZADO</Text>
    <Text style={{ color: '#e2e8f0', marginTop: 8 }}>{step?.label || (current ? 'Reloj terminado · entreno abierto' : 'Listo para iniciar desde cualquier dispositivo')}</Text>
    <Text adjustsFontSizeToFit numberOfLines={1} testID="shared-tabata-clock" style={{ color: '#fff', fontSize: 80, lineHeight: 88, fontVariant: ['tabular-nums'], fontWeight: '900', textAlign: 'center', marginVertical: 12 }}>{time}</Text>
    {step && <Text style={{ color: '#94a3b8' }}>Tabata {step.block + 1} · Serie {step.round + 1}{step.manual ? ' · Cronómetro' : ''}{clock?.running ? '' : ' · Pausado'}</Text>}
    {totalSeconds > 0 && <Text style={{ color: '#38bdf8', fontSize: 13, fontWeight: '800', marginTop: 4 }}>Tiempo total: {totalTime}</Text>}
    {!!error && <Text accessibilityRole="alert" style={{ color: '#fda4af', marginVertical: 8 }}>{error}</Text>}
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 12 }}>
      {button(current ? 'Reiniciar Tabata' : 'Iniciar Tabata', current ? 'reset' : 'start')}
      {step && button(clock?.running ? 'Pausar Tabata' : 'Reanudar Tabata', clock?.running ? 'pause' : 'resume')}
      {step && button('Siguiente fase', 'next')}
    </View>
    <Text style={{ color: '#64748b', fontSize: 12, marginTop: 10 }}>Este reloj se comparte con el ordenador. Su final no cierra el bloque ni el entreno.</Text>
  </View>;
}
