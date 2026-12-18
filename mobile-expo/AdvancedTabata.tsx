import CloseButton from './CloseButton';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Alert, AppState, Modal, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Speech from 'expo-speech';
import useTabataRoundSound from './useTabataRoundSound';
import { advanceAdvancedClock, buildAdvancedSteps, defaultAdvancedTabata, readyAdvancedClock, skipAdvancedStep, validateAdvancedTabata } from './advanced-tabata';
import type { AdvancedBlock, AdvancedTabataConfig, RestMode } from './advanced-tabata';

const time = (seconds: number) => `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${(seconds % 60).toString().padStart(2, '0')}`;
const copyBlock = (block: AdvancedBlock): AdvancedBlock => ({ ...block, rounds: block.rounds.map((round) => ({ ...round })) });

function Button({ label, onPress, disabled = false }: { label: string; onPress: () => void; disabled?: boolean }) {
  return <TouchableOpacity accessibilityRole="button" disabled={disabled} onPress={onPress} style={[s.button, disabled && { opacity: 0.4 }]}><Text style={s.buttonText}>{label}</Text></TouchableOpacity>;
}

function Seconds({ label, value, onChange }: { label: string; value: number; onChange: (value: number) => void }) {
  return <View style={s.field}><Text style={s.muted}>{label} (s)</Text><TextInput accessibilityLabel={label} keyboardType="number-pad" value={Number.isNaN(value) ? '' : String(value)} onChangeText={(text) => onChange(/^\d+$/.test(text) ? Number(text) : Number.NaN)} style={s.input} /></View>;
}

function Mode({ value, onChange }: { value: RestMode; onChange: (mode: RestMode) => void }) {
  return <View style={s.row}><Button label={value === 'countdown' ? '✓ Cuenta atrás' : 'Cuenta atrás'} onPress={() => onChange('countdown')} /><Button label={value === 'stopwatch' ? '✓ Cronómetro' : 'Cronómetro'} onPress={() => onChange('stopwatch')} /></View>;
}

export default function AdvancedTabata({ initial, onClose, onSave, onAccept, onComplete, onStart, embedded = false }: { initial: AdvancedTabataConfig; onClose: () => void; onSave: (config: AdvancedTabataConfig) => void; onAccept?: (config: AdvancedTabataConfig) => Promise<void>; onComplete?: () => void; onStart?: (config: AdvancedTabataConfig) => void; embedded?: boolean }) {
  const [config, setConfig] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState('');
  const completedRef = useRef(false);
  const [scope, setScope] = useState(0);
  const [all, setAll] = useState(false);
  const [steps, setSteps] = useState<ReturnType<typeof buildAdvancedSteps>>(() => embedded ? buildAdvancedSteps(initial) : []);
  const [clock, setClock] = useState(() => ({ ...readyAdvancedClock(), running: embedded }));
  const clockRef = useRef(clock);
  const lastTick = useRef(0);
  const playSound = useTabataRoundSound();
  const block = config.blocks[scope];
  const edit = steps.length === 0;
  const complete = !edit && clock.index >= steps.length;
  const step = steps[clock.index];
  const configError = validateAdvancedTabata(config);
  const preview = useMemo(() => configError ? [] : buildAdvancedSteps(config), [config, configError]);
  const updateClock = (next: typeof clock) => { clockRef.current = next; setClock(next); };

  const speak = (text: string) => {
    void Speech.stop().then(() => Speech.speak(text, { language: 'es-ES', onError: () => Alert.alert('Voz no disponible', 'Comprueba que el dispositivo tenga una voz en español instalada.') })).catch((error: unknown) => Alert.alert('No se pudo leer', error instanceof Error ? error.message : 'Error del sistema de voz.'));
  };

  useEffect(() => {
    if (!clock.running) return;
    lastTick.current = Date.now();
    const tick = () => {
      const now = Date.now();
      const before = clockRef.current;
      const next = advanceAdvancedClock(steps, before, now - lastTick.current);
      lastTick.current = now;
      updateClock(next);
      if (next.index !== before.index && config.sound) playSound();
    };
    const timer = setInterval(tick, 100);
    const listener = AppState.addEventListener('change', (state) => { if (state === 'active') tick(); });
    return () => { clearInterval(timer); listener.remove(); };
  }, [clock.running, steps, config.sound, playSound]);

  useEffect(() => () => { void Speech.stop(); }, []);
  useEffect(() => {
    if (complete && !completedRef.current) { completedRef.current = true; onComplete?.(); }
    if (!complete) completedRef.current = false;
  }, [complete, onComplete]);

  const accept = async () => {
    if (saving || configError) return;
    setSaving(true);
    setSaveError('');
    const accepted = JSON.parse(JSON.stringify(config)) as AdvancedTabataConfig;
    try {
      await onAccept?.(accepted);
      onSave(accepted);
      onClose();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'No se pudieron guardar los ajustes.';
      setSaveError(message);
      Alert.alert('No se pudieron guardar los ajustes', message);
    } finally { setSaving(false); }
  };

  const changeBlock = (change: (value: AdvancedBlock) => AdvancedBlock) => {
    setConfig((current) => ({ ...current, blocks: current.blocks.map((value, index) => all || index === scope ? change(copyBlock(value)) : value) }));
  };
  const changeRound = (index: number, patch: Partial<AdvancedBlock['rounds'][number]>) => changeBlock((value) => ({ ...value, rounds: value.rounds.map((round, i) => i === index ? { ...round, ...patch } : round) }));
  const start = () => {
    const error = validateAdvancedTabata(config);
    if (error) { Alert.alert('Revisa la configuración', error); return; }
    const sequence = buildAdvancedSteps(config);
    onSave(config);
    if (onStart) { onStart(config); return; }
    setSteps(sequence);
    updateClock({ ...readyAdvancedClock(), running: true });
  };
  const close = () => {
    if (saving) return;
    if (!edit && !complete) {
      Alert.alert('Salir del temporizador', 'Se detendrá la sesión avanzada.', [{ text: 'Cancelar', style: 'cancel' }, { text: 'Salir', onPress: onClose }]);
    } else onClose();
  };
  const shownSeconds = step ? step.manual ? Math.floor(clock.phaseElapsedMs / 1000) : Math.max(0, Math.ceil(step.seconds - clock.phaseElapsedMs / 1000)) : 0;

  const content = (
        <View style={s.content}>
          {edit ? <>
            <Text style={s.muted}>{onAccept ? 'Aceptar ajustes guarda este bloque programado. Iniciar, pausar o reiniciar solo cambia el reloj local.' : 'Configura cada Tabata y sus series. Los ajustes son locales; no modifican el plan de IA.'}</Text>
            {!!saveError && <Text accessibilityRole="alert" style={s.error}>{saveError}</Text>}
            <View style={s.card}>
              <Text style={s.title}>Se aplica a</Text>
              <View style={s.row}><Text style={s.text}>Todas las Tabatas</Text><Switch accessibilityLabel="Aplicar a todas las Tabatas" value={all} onValueChange={setAll} /></View>
              <View style={s.row}>{config.blocks.map((value, i) => <Button key={i} label={`${scope === i ? '✓ ' : ''}${i + 1}. ${value.name}`} onPress={() => setScope(i)} />)}</View>
              <View style={s.row}>
                <Button label="Añadir Tabata" disabled={config.blocks.length >= 20} onPress={() => { setConfig({ ...config, blocks: [...config.blocks, { ...copyBlock(block), name: `Tabata ${config.blocks.length + 1}` }] }); setScope(config.blocks.length); }} />
                <Button label="Eliminar Tabata" disabled={config.blocks.length === 1} onPress={() => { setConfig({ ...config, blocks: config.blocks.filter((_, i) => i !== scope) }); setScope(0); }} />
                <Button label="Copiar esta a todas" onPress={() => { setConfig({ ...config, blocks: config.blocks.map((value) => ({ ...copyBlock(block), name: value.name })) }); Alert.alert('Configuración copiada', 'Preparación y series copiadas a todas las Tabatas.'); }} />
              </View>
            </View>
            <View style={s.card}>
              <Text style={s.muted}>Nombre de la Tabata</Text>
              <TextInput accessibilityLabel="Nombre de la Tabata" maxLength={100} value={block.name} onChangeText={(name) => changeBlock((value) => ({ ...value, name }))} style={s.input} />
              <Seconds label="Preparación" value={block.preparationSeconds} onChange={(preparationSeconds) => changeBlock((value) => ({ ...value, preparationSeconds }))} />
              <Text style={s.title}>Series · {block.rounds.length}</Text>
              {block.rounds.map((round, i) => <View key={i} style={s.round}>
                <View style={s.row}><Text style={s.text}>Serie {i + 1}</Text><Switch accessibilityLabel={`Activar serie ${i + 1}`} value={round.enabled} onValueChange={(enabled) => changeRound(i, { enabled })} /></View>
                <TextInput accessibilityLabel={`Ejercicio ${i + 1}`} value={round.name} maxLength={100} onChangeText={(name) => changeRound(i, { name })} style={s.input} />
                <View style={s.row}><Seconds label={`Trabajo serie ${i + 1}`} value={round.workSeconds} onChange={(workSeconds) => changeRound(i, { workSeconds })} /><Seconds label={`Descanso serie ${i + 1}`} value={round.restSeconds} onChange={(restSeconds) => changeRound(i, { restSeconds })} /></View>
                <View style={s.row}>
                  <Button label="Leer" onPress={() => speak(round.name)} />
                  <Button label="Duplicar" disabled={block.rounds.length >= 50} onPress={() => changeBlock((value) => ({ ...value, rounds: value.rounds.length >= 50 ? value.rounds : [...value.rounds.slice(0, i + 1), { ...round }, ...value.rounds.slice(i + 1)] }))} />
                  <Button label="Eliminar serie" disabled={block.rounds.length === 1} onPress={() => changeBlock((value) => ({ ...value, rounds: value.rounds.length <= 1 ? value.rounds : value.rounds.filter((_, index) => index !== i) }))} />
                </View>
              </View>)}
              <Button label="Añadir serie" disabled={block.rounds.length >= 50} onPress={() => changeBlock((value) => ({ ...value, rounds: value.rounds.length >= 50 ? value.rounds : [...value.rounds, { name: `Ejercicio ${value.rounds.length + 1}`, workSeconds: 20, restSeconds: 10, enabled: true }] }))} />
            </View>
            <View style={s.card}>
              <Text style={s.title}>Descanso entre Tabatas</Text>
              <Mode value={config.blockRestMode} onChange={(blockRestMode) => setConfig({ ...config, blockRestMode })} />
              {config.blockRestMode === 'countdown' ? <Seconds label="Descanso entre Tabatas" value={config.blockRestSeconds} onChange={(blockRestSeconds) => setConfig({ ...config, blockRestSeconds })} /> : <Text style={s.muted}>Cuenta hacia arriba. Pulsa «Siguiente» cuando quieras continuar.</Text>}
              <Text style={s.title}>Vuelta a la calma</Text>
              <Mode value={config.cooldownMode} onChange={(cooldownMode) => setConfig({ ...config, cooldownMode })} />
              {config.cooldownMode === 'countdown' ? <Seconds label="Vuelta a la calma (0 para desactivar)" value={config.cooldownSeconds} onChange={(cooldownSeconds) => setConfig({ ...config, cooldownSeconds })} /> : <Text style={s.muted}>Finaliza manualmente con «Siguiente».</Text>}
              <View style={s.row}><Text style={s.text}>Descansar tras la última serie de cada Tabata</Text><Switch value={config.finalRoundRest} onValueChange={(finalRoundRest) => setConfig({ ...config, finalRoundRest })} /></View>
              <View style={s.row}><Text style={s.text}>Avisos sonoros</Text><Switch value={config.sound} onValueChange={(sound) => setConfig({ ...config, sound })} /></View>
            </View>
            {configError ? <Text style={s.error}>{configError}</Text> : <Text style={s.text}>Duración: {time(preview.reduce((sum, item) => sum + (item.manual ? 0 : item.seconds), 0))}{preview.some((item) => item.manual) ? ' + descansos manuales' : ''}</Text>}
            <View style={s.row}>
              <Button label="Restablecer" onPress={() => Alert.alert('Restablecer', '¿Volver a la configuración inicial?', [{ text: 'Cancelar', style: 'cancel' }, { text: 'Restablecer', onPress: () => { setConfig(defaultAdvancedTabata()); setScope(0); } }])} />
              <Button label={saving ? 'Guardando…' : 'Aceptar ajustes'} disabled={!!configError || saving} onPress={() => { void accept(); }} />
              <Button label="Iniciar entrenamiento" disabled={!!configError || saving} onPress={start} />
            </View>
          </> : <View style={s.card}>
            <Text style={[s.title, { color: step?.phase === 'work' ? '#38bdf8' : '#fbbf24' }]}>{complete ? 'RELOJ TERMINADO · ENTRENO ABIERTO' : step?.label}</Text>
            {step && <Text style={s.muted}>Tabata {step.block + 1} de {config.blocks.length}{step.phase === 'work' || step.phase === 'rest' ? ` · Serie ${step.round + 1}` : ''}{step.manual ? ' · Cronómetro manual' : ''}</Text>}
            <Text adjustsFontSizeToFit numberOfLines={1} accessibilityLiveRegion="none" style={s.clock}>{time(shownSeconds)}</Text>
            <Text style={s.text}>Total transcurrido: {time(Math.floor(clock.elapsedMs / 1000))}</Text>
            <Text style={s.muted}>Siguiente: {steps[clock.index + 1]?.label || 'Completado'}</Text>
            <View style={s.row}>
              {!complete && <Button label={clock.running ? 'Pausar' : 'Reanudar'} onPress={() => { lastTick.current = Date.now(); updateClock({ ...clockRef.current, running: !clockRef.current.running }); }} />}
              {!complete && <Button label="Siguiente" onPress={() => { updateClock(skipAdvancedStep(steps, clockRef.current)); lastTick.current = Date.now(); if (config.sound) playSound(); }} />}
              <Button label="Reiniciar" onPress={() => { lastTick.current = Date.now(); updateClock({ ...readyAdvancedClock(), running: embedded }); if (!embedded) setSteps([]); }} />
            </View>
          </View>}
        </View>
  );
  return embedded ? content : <Modal visible animationType="slide" onRequestClose={close}><SafeAreaView style={s.safe}><View style={s.header}><Text accessibilityRole="header" style={s.title}>Tabata avanzado</Text><CloseButton onPress={close} disabled={saving} /></View><ScrollView keyboardShouldPersistTaps="handled">{content}</ScrollView></SafeAreaView></Modal>;
}

const s = StyleSheet.create({
  safe: { flex: 1, backgroundColor: '#06090f' },
  header: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', padding: 16, gap: 8 },
  content: { padding: 16, gap: 14, paddingBottom: 40 },
  card: { backgroundColor: '#0d1625', padding: 14, borderRadius: 14, gap: 12, borderWidth: 1, borderColor: '#1e293b' },
  round: { borderTopWidth: 1, borderColor: '#334155', paddingTop: 12, gap: 8 },
  title: { color: '#f8fafc', fontSize: 18, fontWeight: '800', flexShrink: 1 },
  text: { color: '#e2e8f0', fontSize: 14, flexShrink: 1 },
  muted: { color: '#94a3b8', fontSize: 12, flexShrink: 1 },
  error: { color: '#fca5a5', fontSize: 13 },
  row: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 8 },
  field: { flexGrow: 1, minWidth: 115, gap: 5 },
  input: { backgroundColor: '#080c14', borderWidth: 1, borderColor: '#334155', borderRadius: 8, padding: 10, color: '#f8fafc', fontSize: 14 },
  button: { borderRadius: 8, borderWidth: 1, borderColor: '#0ea5e9', padding: 10, backgroundColor: '#082f49' },
  buttonText: { color: '#bae6fd', fontSize: 13, fontWeight: '700' },
  clock: { color: '#f8fafc', fontSize: 84, lineHeight: 92, fontWeight: '900', textAlign: 'center', paddingVertical: 20, fontVariant: ['tabular-nums'] },
});
