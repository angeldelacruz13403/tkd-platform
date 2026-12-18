import React from 'react';
import { TouchableOpacity } from 'react-native';
import { Ionicons } from '@expo/vector-icons';

export default function CloseButton({ onPress, disabled = false }: { onPress: () => void; disabled?: boolean }) {
  return <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cerrar" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={{ width: 48, height: 48, flexShrink: 0, alignItems: 'center', justifyContent: 'center', opacity: disabled ? 0.4 : 1 }}><Ionicons name="close" size={24} color="#94a3b8" /></TouchableOpacity>;
}
