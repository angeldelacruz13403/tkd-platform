import CloseButton from './CloseButton';
import React from 'react';
import { Modal, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Ionicons } from '@expo/vector-icons';

export default function MoreFunctions({ visible, role, refreshing, error, onClose, onSelect }: {
  visible: boolean;
  role?: string;
  refreshing?: boolean;
  error?: string;
  onClose: () => void;
  onSelect: (destination: 'ai' | 'readiness' | 'coach' | 'family') => void;
}) {
  const modules = [
    ...(['ADMIN', 'CLUB', 'COACH', 'ATHLETE'].includes(role || '') ? [{ destination: 'family' as const, title: 'Gamificación de mi familia', icon: 'people-outline' as const }] : []),
    { destination: 'ai' as const, title: 'Táctica IA', icon: 'sparkles-outline' as const },
    { destination: 'readiness' as const, title: 'Readiness', icon: 'fitness-outline' as const },
    ...(role === 'COACH' ? [{ destination: 'coach' as const, title: 'Panel Coach', icon: 'shield-checkmark-outline' as const }] : []),
  ];
  return <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
    <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.75)' }}>
      <SafeAreaView style={{ backgroundColor: '#0b1423', borderTopLeftRadius: 20, borderTopRightRadius: 20, maxHeight: '80%', padding: 20 }}>
        <ScrollView>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}><Text accessibilityRole="header" style={{ color: 'white', fontSize: 20, fontWeight: '800', marginBottom: 12 }}>Más funciones</Text><CloseButton onPress={onClose} /></View>
          {refreshing && <Text style={{ color: '#94a3b8', marginBottom: 12 }}>Actualizando permisos…</Text>}
          {!!error && <Text accessibilityRole="alert" style={{ color: '#fda4af', marginBottom: 12 }}>{error}</Text>}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
            {modules.map(({ destination, title, icon }) => <TouchableOpacity key={destination} accessibilityRole="button" accessibilityLabel={title} onPress={() => onSelect(destination)} style={{ width: '47%', alignItems: 'center', padding: 24, borderWidth: 1, borderColor: '#1e293b', borderRadius: 16, backgroundColor: '#0d1a2c' }}>
              <Ionicons name={icon} size={38} color={destination === 'coach' ? '#a6e22e' : '#38bdf8'} />
              <Text style={{ color: '#e2e8f0', fontSize: 15, marginTop: 10 }}>{title}</Text>
            </TouchableOpacity>)}
          </View>
        </ScrollView>
      </SafeAreaView>
    </View>
  </Modal>;
}
