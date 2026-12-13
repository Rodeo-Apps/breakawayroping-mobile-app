import { useState, useEffect } from 'react';
import NetInfo from '@react-native-community/netinfo';
import { OfflineSync } from '../utils/offlineSync';

export function useOfflineSync() {
  const [isOnline, setIsOnline] = useState(true);
  const [queueLength, setQueueLength] = useState(0);
  const [isSyncing, setIsSyncing] = useState(false);

  useEffect(() => {
    const unsubscribe = NetInfo.addEventListener((state) => {
      setIsOnline(state.isConnected || false);
    });

    const statusInterval = setInterval(() => {
      const status = OfflineSync.getQueueStatus();
      setQueueLength(status.queueLength);
      setIsSyncing(status.isSyncing);
    }, 1000);

    return () => {
      unsubscribe();
      clearInterval(statusInterval);
    };
  }, []);

  const sync = async () => {
    const result = await OfflineSync.syncQueue();
    return result;
  };

  return {
    isOnline,
    queueLength,
    isSyncing,
    sync,
  };
}
