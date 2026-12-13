import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { useOfflineSync } from '../hooks/useOfflineSync';

export function OfflineIndicator() {
  const { isOnline, queueLength, isSyncing } = useOfflineSync();

  if (isOnline && queueLength === 0) {
    return null;
  }

  return (
    <View style={[styles.container, !isOnline && styles.offline]}>
      <Text style={styles.text}>
        {!isOnline ? (
          '📵 Offline Mode'
        ) : isSyncing ? (
          `🔄 Syncing ${queueLength} items...`
        ) : (
          `⚠️ ${queueLength} items waiting to sync`
        )}
      </Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#f59e0b',
    paddingVertical: 8,
    paddingHorizontal: 16,
    alignItems: 'center',
  },
  offline: {
    backgroundColor: '#ef4444',
  },
  text: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '600',
  },
});
