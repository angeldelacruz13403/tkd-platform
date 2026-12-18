/**
 * ble.ts — Módulo BLE de diagnóstico para HONOR Band 7 y sensores compatibles, incluido COOSPO HW9
 *
 * Protocolo: Bluetooth Heart Rate Service (UUID 0x180D)
 * Característica: Heart Rate Measurement (UUID 0x2A37)
 *
 * Uso:
 *   import { useBleHeartRate } from './ble';
 *   const { bpm, status, startScan, connect, disconnect, deviceName } = useBleHeartRate();
 *
 * IMPORTANTE: Requiere react-native-ble-plx instalado y los permisos de BLE
 * declarados en app.json (android.permissions y ios.infoPlist).
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform, PermissionsAndroid, AppState } from 'react-native';
import { BleManager, Device, Characteristic, State, Subscription } from 'react-native-ble-plx';
import { Buffer } from 'buffer';

// ─── UUIDs estándar BLE ───────────────────────────────────────────────────────
const HR_SERVICE_UUID        = '0000180d-0000-1000-8000-00805f9b34fb'; // Heart Rate Service
const HR_MEASUREMENT_UUID    = '00002a37-0000-1000-8000-00805f9b34fb'; // Heart Rate Measurement
const BATTERY_SERVICE_UUID   = '0000180f-0000-1000-8000-00805f9b34fb'; // Battery Service (opcional)
const BATTERY_LEVEL_UUID     = '00002a19-0000-1000-8000-00805f9b34fb'; // Battery Level

// ─── Tipos ───────────────────────────────────────────────────────────────────
export type BleStatus =
  | 'idle'          // Sin actividad
  | 'scanning'      // Buscando dispositivos
  | 'connecting'    // Conectando al dispositivo
  | 'connected'     // Conectado y recibiendo datos
  | 'disconnected'  // Desconectado (por el usuario o el dispositivo)
  | 'error';        // Error

export interface BleHeartRateState {
  bpm: number | null;           // Último BPM recibido
  batteryLevel: number | null;  // Nivel de batería del sensor (0-100)
  status: BleStatus;            // Estado de la conexión BLE
  deviceName: string | null;    // Nombre del dispositivo conectado
  errorMessage: string | null;  // Mensaje de error si status === 'error'
  nearbyDevices: Device[];      // Pulsómetros y dispositivos BLE detectados
  startScan: () => void;        // Iniciar escaneo
  connect: (device: Device) => void; // Conectar a un dispositivo específico
  disconnect: () => void;       // Desconectar
  reconnect: () => void;        // Reconectar al último dispositivo (auto-reconnect)
}

let bleManagerInstance: BleManager | null = null;
let bleManagerInitError: string | null = null;

function getBleManager(): BleManager | null {
  if (bleManagerInstance) return bleManagerInstance;
  try {
    bleManagerInstance = new BleManager();
    bleManagerInitError = null;
    return bleManagerInstance;
  } catch (err) {
    bleManagerInitError = err instanceof Error ? err.message : String(err);
    console.warn('[BLE] No se pudo inicializar BleManager:', bleManagerInitError);
    return null;
  }
}

function normalizeUuid(uuid: string): string {
  const compact = uuid.replace(/-/g, '').toLowerCase();
  if (compact.length === 4) return `0000${compact}00001000800000805f9b34fb`;
  if (compact.length === 8) return `${compact}00001000800000805f9b34fb`;
  return compact;
}

export function advertisesHeartRateService(device: Device): boolean {
  return (device.serviceUUIDs || []).some(
    (uuid) => normalizeUuid(uuid) === normalizeUuid(HR_SERVICE_UUID)
  );
}

async function verifyHeartRateGatt(device: Device): Promise<void> {
  const services = await device.services();
  const heartRateService = services.find(
    (service) => normalizeUuid(service.uuid) === normalizeUuid(HR_SERVICE_UUID)
  );
  if (!heartRateService) {
    throw new Error('El dispositivo no expone el servicio Heart Rate estándar (180D).');
  }

  const characteristics = await device.characteristicsForService(HR_SERVICE_UUID);
  const measurement = characteristics.find(
    (characteristic) => normalizeUuid(characteristic.uuid) === normalizeUuid(HR_MEASUREMENT_UUID)
  );
  if (!measurement) {
    throw new Error('El servicio 180D no contiene la característica Heart Rate Measurement (2A37).');
  }
  if (!measurement.isNotifiable && !measurement.isIndicatable) {
    throw new Error('La característica 2A37 no admite notificaciones ni indicaciones.');
  }
}

// ─── Parsear Heart Rate Measurement (Spec: BT SIG GATT 0x2A37) ───────────────
// Byte 0: Flags
//   Bit 0: 0 = BPM es uint8, 1 = BPM es uint16
//   Bit 4: 1 = RR-intervals presentes
// Byte 1 (o 1-2 si uint16): BPM
function parseHeartRateMeasurement(base64Value: string): number | null {
  const bytes = Buffer.from(base64Value, 'base64');
  if (bytes.length < 2) return null;
  const flags = bytes[0];
  const isUint16 = (flags & 0x01) !== 0;
  if (isUint16 && bytes.length < 3) return null;
  const bpm = isUint16
    ? bytes.readUInt16LE(1)  // Little-endian 16-bit
    : bytes[1];              // 8-bit
  return Number.isInteger(bpm) && bpm > 0 && bpm <= 300 ? bpm : null;
}

// ─── Permisos Android ─────────────────────────────────────────────────────────
async function requestAndroidBlePermissions(): Promise<boolean> {
  if (Platform.OS !== 'android') return true;

  const apiLevel = Number.parseInt(String(Platform.Version), 10);

  if (apiLevel >= 31) {
    // Android 12+: BLUETOOTH_SCAN + BLUETOOTH_CONNECT
    const results = await PermissionsAndroid.requestMultiple([
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN,
      PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT,
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION,
    ]);
    return (
      results[PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN]  === 'granted' &&
      results[PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT] === 'granted'
    );
  } else {
    // Android < 12: ACCESS_FINE_LOCATION
    const granted = await PermissionsAndroid.request(
      PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION
    );
    return granted === 'granted';
  }
}

// ─── Hook principal ───────────────────────────────────────────────────────────
export function useBleHeartRate(): BleHeartRateState {
  const manager = getBleManager();

  const [bpm, setBpm] = useState<number | null>(null);
  const [batteryLevel, setBatteryLevel] = useState<number | null>(null);
  const [status, setStatus] = useState<BleStatus>('idle');
  const [deviceName, setDeviceName] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [nearbyDevices, setNearbyDevices] = useState<Device[]>([]);

  const connectedDeviceRef = useRef<Device | null>(null);
  const lastConnectedDeviceRef = useRef<Device | null>(null); // Remember last device for reconnect
  const subscriptionRef = useRef<ReturnType<Characteristic['monitor']> | null>(null);
  const disconnectSubscriptionRef = useRef<Subscription | null>(null);
  const scanTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scanRunningRef = useRef(false);
  const scanStartingRef = useRef(false);
  const connectingDeviceIdRef = useRef<string | null>(null);
  const isReconnectingRef = useRef(false);

  // Limpiar al desmontar
  useEffect(() => {
    return () => {
      _disconnect();
      if (scanTimeoutRef.current) clearTimeout(scanTimeoutRef.current);
      if (manager) {
        try {
          manager.stopDeviceScan();
        } catch (error) {
          console.warn('[BLE] No se pudo detener el escaneo al desmontar:', error);
        }
      }
    };
  }, [manager]);

  // ─── Desconectar ─────────────────────────────────────────────────────────
  const _disconnect = useCallback(async () => {
    lastConnectedDeviceRef.current = null;
    disconnectSubscriptionRef.current?.remove();
    disconnectSubscriptionRef.current = null;
    if (subscriptionRef.current) {
      subscriptionRef.current.remove();
      subscriptionRef.current = null;
    }
    const connectedDevice = connectedDeviceRef.current;
    connectedDeviceRef.current = null;
    if (connectedDevice && manager) {
      try {
        await manager.cancelDeviceConnection(connectedDevice.id);
      } catch (error) {
        console.warn('[BLE] Error al cerrar la conexión:', error);
      }
    }
  }, [manager]);

  const disconnect = useCallback(async () => {
    await _disconnect();
    setStatus('disconnected');
    setBpm(null);
    setBatteryLevel(null);
    setDeviceName(null);
  }, [_disconnect]);

  // Solicitar permisos al abrir la app, antes de intentar descubrir sensores.
  useEffect(() => {
    if (!manager || Platform.OS !== 'android') return;

    let cancelled = false;
    requestAndroidBlePermissions().then((granted) => {
      if (cancelled || granted) return;
      setStatus('error');
      setErrorMessage('Permiso Bluetooth denegado. Concede Bluetooth/Dispositivos cercanos en Ajustes.');
    }).catch((error: unknown) => {
      if (!cancelled) {
        setStatus('error');
        setErrorMessage(`No se pudieron solicitar los permisos Bluetooth: ${error instanceof Error ? error.message : String(error)}`);
      }
    });

    return () => {
      cancelled = true;
    };
  }, [manager]);

  // ─── Conectar a un dispositivo ────────────────────────────────────────────
  const connect = useCallback(async (device: Device) => {
    if (!manager) {
      setStatus('error');
      setErrorMessage(
        `BLE nativo no disponible${bleManagerInitError ? `: ${bleManagerInitError}` : '. Usa una development build, no Expo Go.'}`
      );
      return;
    }
    if (connectingDeviceIdRef.current || connectedDeviceRef.current?.id === device.id) return;

    scanRunningRef.current = false;
    try {
      manager.stopDeviceScan();
    } catch (error) {
      console.warn('[BLE] No se pudo detener el escaneo antes de conectar:', error);
    }
    if (scanTimeoutRef.current) clearTimeout(scanTimeoutRef.current);

    if (connectedDeviceRef.current) {
      await _disconnect();
    }

    connectingDeviceIdRef.current = device.id;
    setStatus('connecting');
    setBpm(null);
    setBatteryLevel(null);
    setDeviceName(null);
    setErrorMessage(null);
    setNearbyDevices([]);

    let stage = 'conexión';
    try {
      const connectedDevice = await manager.connectToDevice(device.id, {
        requestMTU: 256,
      });
      connectedDeviceRef.current = connectedDevice;

      stage = 'descubrimiento GATT';
      await connectedDevice.discoverAllServicesAndCharacteristics();
      await verifyHeartRateGatt(connectedDevice);

      const name = connectedDevice.name || connectedDevice.localName || 'Pulsómetro BLE';
      setDeviceName(name);
      lastConnectedDeviceRef.current = connectedDevice;

      disconnectSubscriptionRef.current?.remove();
      disconnectSubscriptionRef.current = manager.onDeviceDisconnected(connectedDevice.id, (error) => {
        console.log('[BLE] Dispositivo desconectado, intentando reconectar...');
        disconnectSubscriptionRef.current = null;
        subscriptionRef.current?.remove();
        connectedDeviceRef.current = null;
        subscriptionRef.current = null;
        if (error) console.warn('[BLE] Motivo de desconexión:', error.message);
        if (lastConnectedDeviceRef.current && !isReconnectingRef.current) {
          attemptReconnect();
        } else {
          setStatus('disconnected');
          setBpm(null);
          setDeviceName(null);
        }
      });

      try {
        const battChar = await connectedDevice.readCharacteristicForService(
          BATTERY_SERVICE_UUID,
          BATTERY_LEVEL_UUID
        );
        if (battChar.value) {
          const battBytes = Buffer.from(battChar.value, 'base64');
          setBatteryLevel(battBytes[0]);
        }
      } catch (error) {
        console.info('[BLE] El dispositivo no expone Battery Service:', error);
      }

      stage = 'suscripción a 2A37';
      subscriptionRef.current = connectedDevice.monitorCharacteristicForService(
        HR_SERVICE_UUID,
        HR_MEASUREMENT_UUID,
        (error, characteristic) => {
          if (error) {
            console.warn('[BLE] Error en notificación HR:', error.message);
            setStatus('error');
            setErrorMessage(`Error de suscripción/lectura BLE en 2A37: ${error.message}`);
            return;
          }
          if (characteristic?.value) {
            const heartRate = parseHeartRateMeasurement(characteristic.value);
            if (heartRate === null) {
              console.warn('[BLE] Notificación 2A37 inválida o incompleta.');
              return;
            }
            setBpm(heartRate);
          }
        }
      );
      setStatus('connected');
    } catch (error: unknown) {
      subscriptionRef.current?.remove();
      subscriptionRef.current = null;
      disconnectSubscriptionRef.current?.remove();
      disconnectSubscriptionRef.current = null;
      const message = error instanceof Error ? error.message : String(error);
      if (connectedDeviceRef.current?.id === device.id) {
        connectedDeviceRef.current = null;
        try {
          await manager.cancelDeviceConnection(device.id);
        } catch (disconnectError) {
          console.warn('[BLE] Error al cerrar una conexión GATT incompleta:', disconnectError);
        }
      }
      setStatus('error');
      const honorHint = /180d|2a37|Heart Rate/i.test(message)
        ? ' Si es una HONOR Band 7, confirma que Heart Rate Broadcast esté activado; la detección no garantiza que use el perfil estándar.'
        : '';
      setErrorMessage(`Error de ${stage}: ${message}.${honorHint}`);
    } finally {
      connectingDeviceIdRef.current = null;
    }
  }, [_disconnect, manager]);

  // ─── Auto-reconectar ──────────────────────────────────────────────────────
  const attemptReconnect = useCallback(async () => {
    const device = lastConnectedDeviceRef.current;
    if (!device || !manager || isReconnectingRef.current || connectedDeviceRef.current?.id === device.id) return;
    isReconnectingRef.current = true;
    setStatus('connecting');
    console.log('[BLE] Intentando reconexión automática...');

    // Retry up to 3 times with exponential backoff
    for (let attempt = 1; attempt <= 3; attempt++) {
      try {
        const isAlreadyConnected = await manager.isDeviceConnected(device.id);
        if (isAlreadyConnected) {
          // Device is still connected at native level — just re-subscribe
          const reconnected = await manager.devices([device.id]).then(ds => ds[0]);
          if (reconnected) {
            await reconnected.discoverAllServicesAndCharacteristics();
            await verifyHeartRateGatt(reconnected);
            connectedDeviceRef.current = reconnected;
            subscriptionRef.current = reconnected.monitorCharacteristicForService(
              HR_SERVICE_UUID,
              HR_MEASUREMENT_UUID,
              (error, characteristic) => {
                if (error) {
                  console.warn('[BLE] Error en notificación HR tras reconexión:', error.message);
                  return;
                }
                if (characteristic?.value) {
                  const heartRate = parseHeartRateMeasurement(characteristic.value);
                  if (heartRate !== null) setBpm(heartRate);
                }
              }
            );
            disconnectSubscriptionRef.current?.remove();
            disconnectSubscriptionRef.current = manager.onDeviceDisconnected(reconnected.id, () => {
              disconnectSubscriptionRef.current = null;
              subscriptionRef.current?.remove();
              subscriptionRef.current = null;
              connectedDeviceRef.current = null;
              if (!isReconnectingRef.current) attemptReconnect();
            });
            setStatus('connected');
            console.log('[BLE] Reconexión exitosa (dispositivo aún conectado)');
            isReconnectingRef.current = false;
            return;
          }
        }

        // Not connected — try full reconnect
        const reconnectedDevice = await manager.connectToDevice(device.id, { requestMTU: 256 });
        connectedDeviceRef.current = reconnectedDevice;
        await reconnectedDevice.discoverAllServicesAndCharacteristics();
        await verifyHeartRateGatt(reconnectedDevice);

        subscriptionRef.current = reconnectedDevice.monitorCharacteristicForService(
          HR_SERVICE_UUID,
          HR_MEASUREMENT_UUID,
          (error, characteristic) => {
            if (error) {
              console.warn('[BLE] Error HR tras reconexión:', error.message);
              return;
            }
            if (characteristic?.value) {
              const heartRate = parseHeartRateMeasurement(characteristic.value);
              if (heartRate !== null) setBpm(heartRate);
            }
          }
        );

        disconnectSubscriptionRef.current?.remove();
        disconnectSubscriptionRef.current = manager.onDeviceDisconnected(reconnectedDevice.id, () => {
          disconnectSubscriptionRef.current = null;
          subscriptionRef.current?.remove();
          subscriptionRef.current = null;
          connectedDeviceRef.current = null;
          if (!isReconnectingRef.current) attemptReconnect();
        });

        setStatus('connected');
        setDeviceName(reconnectedDevice.name || reconnectedDevice.localName || 'Pulsómetro BLE');
        console.log(`[BLE] Reconexión exitosa (intento ${attempt})`);
        isReconnectingRef.current = false;
        return;
      } catch (e: any) {
        console.warn(`[BLE] Reconexión intento ${attempt}/3 falló:`, e?.message);
        if (attempt < 3) {
          await new Promise((r) => setTimeout(r, attempt * 2000)); // 2s, 4s backoff
        }
      }
    }

    // All retries failed
    isReconnectingRef.current = false;
    setStatus('disconnected');
    setBpm(null);
    setDeviceName(null);
    console.log('[BLE] Reconexión fallida tras 3 intentos.');
  }, [manager]);

  // ─── AppState: reconectar al volver al primer plano ───────────────────────
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'active' && lastConnectedDeviceRef.current && status === 'disconnected') {
        console.log('[BLE] App volvió al primer plano, intentando reconectar...');
        attemptReconnect();
      }
    });
    return () => subscription.remove();
  }, [attemptReconnect, status]);

  // ─── Escanear ─────────────────────────────────────────────────────────────
  const startScan = useCallback(async () => {
    if (scanRunningRef.current || scanStartingRef.current) return;
    scanStartingRef.current = true;
    if (connectedDeviceRef.current) {
      await _disconnect();
    }

    setStatus('scanning');
    setNearbyDevices([]);
    setErrorMessage(null);

    if (!manager) {
      setStatus('error');
      setErrorMessage(
        `El Bluetooth real requiere una compilación nativa; Expo Go no admite react-native-ble-plx.${bleManagerInitError ? ` Detalle: ${bleManagerInitError}` : ''}`
      );
      scanStartingRef.current = false;
      return;
    }

    if (scanTimeoutRef.current) clearTimeout(scanTimeoutRef.current);
    try {
      let hasPermissions: boolean;
      try {
        hasPermissions = await requestAndroidBlePermissions();
      } catch (permissionError: unknown) {
        setStatus('error');
        setErrorMessage(`Error de permisos Bluetooth: ${permissionError instanceof Error ? permissionError.message : String(permissionError)}`);
        return;
      }
      if (!hasPermissions) {
        setStatus('error');
        setErrorMessage('Permiso Bluetooth denegado. Concede Bluetooth/Dispositivos cercanos en Ajustes.');
        return;
      }

      const bleState = await manager.state();
      if (bleState !== State.PoweredOn) {
        setStatus('error');
        const stateMessage = bleState === State.Unauthorized
          ? 'Bluetooth no está autorizado. Revisa los permisos de la app.'
          : bleState === State.Unsupported
            ? 'Este dispositivo no admite Bluetooth Low Energy.'
            : bleState === State.Resetting
              ? 'Bluetooth se está reiniciando; inténtalo de nuevo en unos segundos.'
              : 'Bluetooth está apagado. Actívalo en Ajustes.';
        setErrorMessage(stateMessage);
        return;
      }

      const found = new Map<string, Device>();
      scanRunningRef.current = true;
      manager.startDeviceScan(null, { allowDuplicates: true }, (error, scannedDevice) => {
        if (error) {
          scanRunningRef.current = false;
          if (scanTimeoutRef.current) clearTimeout(scanTimeoutRef.current);
          setStatus('error');
          setErrorMessage(`Error de escaneo BLE (${error.errorCode}): ${error.message}`);
          try {
            manager.stopDeviceScan();
          } catch (stopError) {
            console.warn('[BLE] Error al detener un escaneo fallido:', stopError);
          }
          return;
        }

        if (!scannedDevice) return;
        if (!found.has(scannedDevice.id)) {
          console.info('[BLE] Dispositivo detectado:', {
            id: scannedDevice.id,
            name: scannedDevice.name,
            localName: scannedDevice.localName,
            rssi: scannedDevice.rssi,
            serviceUUIDs: scannedDevice.serviceUUIDs,
          });
        }
        found.set(scannedDevice.id, scannedDevice);
        setNearbyDevices(Array.from(found.values()));
      });

      scanTimeoutRef.current = setTimeout(() => {
        scanRunningRef.current = false;
        try {
          manager.stopDeviceScan();
        } catch (error) {
          console.warn('[BLE] Error al detener el escaneo:', error);
        }
        setStatus('error');
        setErrorMessage(
          found.size === 0
            ? 'No se detectaron anuncios BLE. Comprueba que la HONOR Band 7 esté encendida, cerca y con Heart Rate Broadcast activado.'
            : null
        );
        if (found.size > 0) setStatus('idle');
      }, 15000);
    } catch (error: unknown) {
      scanRunningRef.current = false;
      setStatus('error');
      setErrorMessage(`Error al iniciar el escaneo BLE: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      scanStartingRef.current = false;
    }
  }, [_disconnect, manager]);

  return {
    bpm,
    batteryLevel,
    status,
    deviceName,
    errorMessage,
    nearbyDevices,
    startScan,
    connect,
    disconnect,
    reconnect: attemptReconnect,
  };
}
