import CloseButton from './CloseButton';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Modal, NativeModules, Platform, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { fetchApi } from './api';
import { compatibleUpdate, mayUpdate, type AppRelease, type InstalledApp } from './update-policy';

const native = NativeModules?.ApkUpdates;
let trainingBlocks = 0;
export const hasActiveTraining = () => trainingBlocks > 0;
const listeners = new Set<(blocked: boolean) => void>();
export function useUpdateTrainingBlock(active = true) {
  useEffect(() => {
    if (!active) return;
    trainingBlocks++; native?.setTraining(true); listeners.forEach(listener => listener(true));
    return () => { trainingBlocks = Math.max(0, trainingBlocks - 1); const blocked = trainingBlocks > 0; native?.setTraining(blocked); listeners.forEach(listener => listener(blocked)); };
  }, [active]);
}
export default function AppUpdates({ safe }: { safe: boolean }) {
  const [blocked, setBlocked] = useState(trainingBlocks > 0);
  const [foreground, setForeground] = useState(AppState.currentState === 'active');
  const [release, setRelease] = useState<AppRelease | null>(null);
  const [dismissed, setDismissed] = useState('');
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [permission, setPermission] = useState(false);
  const allowed = mayUpdate(safe, blocked, foreground);
  const allowedRef = useRef(allowed); allowedRef.current = allowed;
  const checking = useRef(false);
  const lastCheck = useRef(0);
  const generation = useRef(0);
  const cancel = () => { generation.current++; native?.cancel(); setReady(false); setPermission(false); };
  useEffect(() => {
    listeners.add(setBlocked);
    const subscription = AppState.addEventListener('change', state => setForeground(state === 'active'));
    return () => { allowedRef.current = false; generation.current++; listeners.delete(setBlocked); subscription.remove(); native?.cancel(); };
  }, []);
  useEffect(() => { if (!safe || blocked) cancel(); }, [safe, blocked]);
  useEffect(() => {
    if (Platform.OS !== 'android' || !native || !allowed) return;
    let mounted = true;
    const check = async () => {
      if (checking.current || !allowedRef.current || Date.now() - lastCheck.current < 30 * 60 * 1000) return;
      checking.current = true;
      try {
        const info: InstalledApp = await native.getInfo();
        const query = new URLSearchParams({ channel: info.channel, packageName: info.packageName, versionCode: String(info.versionCode), signerSha256: info.signerSha256 });
        const result = await fetchApi(`mobile-releases?${query}`);
        if (mounted) { setRelease(compatibleUpdate(result.data, info) ? result.data : null); lastCheck.current = Date.now(); }
      } catch { console.warn('[Actualizaciones] No se pudo consultar la nueva versión. Se reintentará en una pantalla segura.'); }
      finally { checking.current = false; }
    };
    void check(); const timer = setInterval(() => void check(), 60 * 1000);
    return () => { mounted = false; clearInterval(timer); };
  }, [allowed]);
  const download = async () => {
    if (!release || !allowedRef.current || trainingBlocks > 0) return;
    const operation = ++generation.current;
    setBusy(true); setError('');
    try {
      const result = await fetchApi(`mobile-releases/${release.id}`);
      const installed: InstalledApp = await native.getInfo();
      if (!compatibleUpdate(result.data, installed) || result.data.sha256 !== release.sha256) throw new Error('La versión ya no está disponible o sus metadatos han cambiado.');
      if (!allowedRef.current || trainingBlocks > 0 || operation !== generation.current) return;
      await native.download({ ...result.data, downloadUrl: result.downloadUrl });
      if (allowedRef.current && trainingBlocks === 0 && operation === generation.current) setReady(true);
    } catch (cause) { if (operation === generation.current) setError(cause instanceof Error && !(cause instanceof TypeError) ? cause.message : 'No se pudo descargar y verificar la APK. Comprueba la conexión e inténtalo de nuevo.'); }
    finally { setBusy(false); }
  };
  const install = async () => {
    if (!ready || !allowedRef.current || trainingBlocks > 0 || AppState.currentState !== 'active') return;
    setBusy(true); setError('');
    try {
      await fetchApi(`mobile-releases/${release!.id}`);
      if (!allowedRef.current || trainingBlocks > 0) return;
      const result = await native.install();
      setPermission(result === 'permission');
      if (result === 'installer') setDismissed(release!.id);
    } catch (cause) { setError(cause instanceof Error && !(cause instanceof TypeError) ? cause.message : 'No se pudo abrir el instalador de Android. Comprueba la conexión y los permisos.'); }
    finally { setBusy(false); }
  };
  if (Platform.OS !== 'android' || !native || !release) return null;
  return <>
    {allowed && dismissed === release.id && <TouchableOpacity accessibilityRole="button" onPress={() => setDismissed('')}><Text style={{ color: '#38bdf8', padding: 12 }}>Actualización disponible · {release.versionName}</Text></TouchableOpacity>}
    <Modal transparent visible={allowed && dismissed !== release.id} onRequestClose={() => { cancel(); setDismissed(release.id); }}>
      <View style={{ flex: 1, justifyContent: 'center', backgroundColor: '#000b', padding: 24 }}><ScrollView style={{ maxHeight: '100%', width: '100%', maxWidth: 560, alignSelf: 'center', flexGrow: 0 }} contentContainerStyle={{ backgroundColor: '#080c14', borderColor: '#334155', borderWidth: 1, borderRadius: 16, padding: 24, gap: 16 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text style={{ flex: 1, color: '#fff', fontSize: 22, fontWeight: 'bold' }}>Nueva versión · {release.versionName}</Text><CloseButton onPress={() => { cancel(); setDismissed(release.id); }} /></View>
        <Text style={{ color: '#cbd5e1' }}>{release.releaseNotes || 'Hay una nueva versión de TKDCore.'}</Text>
        <Text style={{ color: '#94a3b8' }}>{Math.ceil(release.fileSizeBytes / 1048576)} MB · Se comprobarán SHA-256, paquete, versión y firma. Android te pedirá confirmar la instalación. Actualiza solo después de finalizar el entrenamiento.</Text>
        {permission && <Text style={{ color: '#fbbf24' }}>Autoriza «Instalar apps desconocidas» para TKDCore en Android. Vuelve aquí y pulsa «Instalar» de nuevo. No se instala automáticamente.</Text>}
        {!!error && <Text accessibilityRole="alert" style={{ color: '#f87171' }}>{error}</Text>}
        {busy ? <><ActivityIndicator color="#38bdf8" /><Text style={{ color: '#38bdf8' }}>Procesando y verificando…</Text></> : <TouchableOpacity accessibilityRole="button" style={{ padding: 12, backgroundColor: '#0369a1', borderRadius: 8 }} onPress={() => void (ready ? install() : download())}><Text style={{ color: '#fff', textAlign: 'center' }}>{ready ? 'Instalar · confirmar en Android' : 'Descargar actualización'}</Text></TouchableOpacity>}

      </ScrollView></View>
    </Modal>
  </>;
}
