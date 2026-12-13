import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { supabase } from '../lib/supabase';

interface OfflineAction {
  id: string;
  actionType: string;
  tableName: string;
  actionData: any;
  timestamp: number;
}

const OFFLINE_QUEUE_KEY = '@barrel_connect_offline_queue';
const OFFLINE_DATA_KEY = '@barrel_connect_offline_data';

export class OfflineSync {
  private static queue: OfflineAction[] = [];
  private static isOnline: boolean = true;
  private static isSyncing: boolean = false;

  static async initialize() {
    await this.loadQueue();

    NetInfo.addEventListener((state) => {
      const wasOffline = !this.isOnline;
      this.isOnline = state.isConnected || false;

      if (wasOffline && this.isOnline) {
        this.syncQueue();
      }
    });
  }

  static async queueAction(
    actionType: 'insert' | 'update' | 'delete',
    tableName: string,
    data: any
  ) {
    const action: OfflineAction = {
      id: `${Date.now()}_${Math.random()}`,
      actionType,
      tableName,
      actionData: data,
      timestamp: Date.now(),
    };

    this.queue.push(action);
    await this.saveQueue();

    if (this.isOnline) {
      this.syncQueue();
    }
  }

  private static async loadQueue() {
    try {
      const queueJson = await AsyncStorage.getItem(OFFLINE_QUEUE_KEY);
      if (queueJson) {
        this.queue = JSON.parse(queueJson);
      }
    } catch (error) {
      console.error('Error loading offline queue:', error);
    }
  }

  private static async saveQueue() {
    try {
      await AsyncStorage.setItem(OFFLINE_QUEUE_KEY, JSON.stringify(this.queue));
    } catch (error) {
      console.error('Error saving offline queue:', error);
    }
  }

  static async syncQueue() {
    if (this.isSyncing || this.queue.length === 0 || !this.isOnline) {
      return;
    }

    this.isSyncing = true;
    const failedActions: OfflineAction[] = [];

    for (const action of this.queue) {
      try {
        await this.executeAction(action);
      } catch (error) {
        console.error('Failed to sync action:', error);
        failedActions.push(action);
      }
    }

    this.queue = failedActions;
    await this.saveQueue();
    this.isSyncing = false;

    return {
      synced: this.queue.length === 0,
      remaining: this.queue.length,
    };
  }

  private static async executeAction(action: OfflineAction) {
    const { actionType, tableName, actionData } = action;

    switch (actionType) {
      case 'insert':
        await supabase.from(tableName).insert(actionData);
        break;
      case 'update':
        await supabase
          .from(tableName)
          .update(actionData)
          .eq('id', actionData.id);
        break;
      case 'delete':
        await supabase.from(tableName).delete().eq('id', actionData.id);
        break;
    }
  }

  static async cacheData(key: string, data: any) {
    try {
      const cacheKey = `${OFFLINE_DATA_KEY}_${key}`;
      await AsyncStorage.setItem(cacheKey, JSON.stringify(data));
    } catch (error) {
      console.error('Error caching data:', error);
    }
  }

  static async getCachedData(key: string) {
    try {
      const cacheKey = `${OFFLINE_DATA_KEY}_${key}`;
      const data = await AsyncStorage.getItem(cacheKey);
      return data ? JSON.parse(data) : null;
    } catch (error) {
      console.error('Error getting cached data:', error);
      return null;
    }
  }

  static getQueueStatus() {
    return {
      isOnline: this.isOnline,
      queueLength: this.queue.length,
      isSyncing: this.isSyncing,
    };
  }

  static async clearCache() {
    try {
      const keys = await AsyncStorage.getAllKeys();
      const cacheKeys = keys.filter((key) => key.startsWith(OFFLINE_DATA_KEY));
      await AsyncStorage.multiRemove(cacheKeys);
    } catch (error) {
      console.error('Error clearing cache:', error);
    }
  }
}

export const offlineRunLogger = {
  async logRun(runData: any) {
    await OfflineSync.queueAction('insert', 'runs', {
      ...runData,
      synced: false,
    });

    const cachedRuns = (await OfflineSync.getCachedData('recent_runs')) || [];
    cachedRuns.unshift(runData);
    await OfflineSync.cacheData('recent_runs', cachedRuns.slice(0, 50));
  },

  async getRecentRuns() {
    const online = OfflineSync.getQueueStatus().isOnline;

    if (online) {
      try {
        const { data } = await supabase
          .from('runs')
          .select('*')
          .order('created_at', { ascending: false })
          .limit(50);

        if (data) {
          await OfflineSync.cacheData('recent_runs', data);
          return data;
        }
      } catch (error) {
        console.error('Error fetching runs:', error);
      }
    }

    return (await OfflineSync.getCachedData('recent_runs')) || [];
  },
};

export default OfflineSync;
