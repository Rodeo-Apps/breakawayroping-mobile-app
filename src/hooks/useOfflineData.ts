import { useState, useEffect } from 'react';
import { OfflineSync } from '../utils/offlineSync';
import { supabase } from '../lib/supabase';

export function useOfflineData<T>(
  tableName: string,
  cacheKey: string,
  queryBuilder?: (query: any) => any
) {
  const [data, setData] = useState<T[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [isFromCache, setIsFromCache] = useState(false);

  useEffect(() => {
    loadData();
  }, [tableName, cacheKey]);

  async function loadData() {
    const status = OfflineSync.getQueueStatus();

    if (status.isOnline) {
      try {
        let query = supabase.from(tableName).select('*');

        if (queryBuilder) {
          query = queryBuilder(query);
        }

        const { data: freshData, error: fetchError } = await query;

        if (fetchError) throw fetchError;

        if (freshData) {
          await OfflineSync.cacheData(cacheKey, freshData);
          setData(freshData);
          setIsFromCache(false);
        }
      } catch (err: any) {
        console.error(`Error fetching ${tableName}:`, err);
        setError(err.message);

        const cachedData = await OfflineSync.getCachedData(cacheKey);
        if (cachedData) {
          setData(cachedData);
          setIsFromCache(true);
        }
      }
    } else {
      const cachedData = await OfflineSync.getCachedData(cacheKey);
      if (cachedData) {
        setData(cachedData);
        setIsFromCache(true);
      } else {
        setError('No cached data available');
      }
    }

    setLoading(false);
  }

  async function refresh() {
    setLoading(true);
    setError(null);
    await loadData();
  }

  return {
    data,
    loading,
    error,
    isFromCache,
    refresh,
  };
}
