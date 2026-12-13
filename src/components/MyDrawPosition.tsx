import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';

interface DrawPosition {
  id: string;
  event_id: string;
  draw_number: number;
  estimated_run_time: string | null;
  has_completed: boolean;
  event_name?: string;
  riders_ahead?: number;
}

interface MyDrawPositionProps {
  eventId?: string;
  onPress?: () => void;
}

export default function MyDrawPosition({ eventId, onPress }: MyDrawPositionProps) {
  const { profile } = useAuth();
  const [drawPosition, setDrawPosition] = useState<DrawPosition | null>(null);
  const [ridersAhead, setRidersAhead] = useState<number>(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (profile?.id) {
      loadDrawPosition();
      subscribeToUpdates();
    }
  }, [profile?.id, eventId]);

  const loadDrawPosition = async () => {
    try {
      setLoading(true);
      setError(null);

      let query = supabase
        .from('draw_positions')
        .select(`
          id,
          event_id,
          draw_number,
          estimated_run_time,
          has_completed,
          rodeo_events!inner(event_name)
        `)
        .eq('user_id', profile?.id)
        .eq('has_completed', false)
        .order('created_at', { ascending: false });

      if (eventId) {
        query = query.eq('event_id', eventId);
      }

      const { data, error: fetchError } = await query.limit(1).maybeSingle();

      if (fetchError) throw fetchError;

      if (data) {
        const position = {
          id: data.id,
          event_id: data.event_id,
          draw_number: data.draw_number,
          estimated_run_time: data.estimated_run_time,
          has_completed: data.has_completed,
          event_name: (data as any).rodeo_events?.event_name,
        };
        setDrawPosition(position);

        const { data: ridersData, error: ridersError } = await supabase
          .rpc('calculate_riders_ahead', {
            p_event_id: position.event_id,
            p_user_id: profile?.id,
          });

        if (!ridersError && ridersData !== null) {
          setRidersAhead(ridersData);
        }
      } else {
        setDrawPosition(null);
      }
    } catch (err: any) {
      console.error('Error loading draw position:', err);
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const subscribeToUpdates = () => {
    const subscription = supabase
      .channel('draw_position_updates')
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'draw_positions',
          filter: `user_id=eq.${profile?.id}`,
        },
        () => {
          loadDrawPosition();
        }
      )
      .subscribe();

    return () => {
      subscription.unsubscribe();
    };
  };

  const formatEstimatedTime = (estimatedTime: string | null) => {
    if (!estimatedTime) return null;

    const now = new Date();
    const runTime = new Date(estimatedTime);
    const diffMinutes = Math.round((runTime.getTime() - now.getTime()) / 60000);

    if (diffMinutes <= 0) return 'Soon';
    if (diffMinutes < 60) return `~${diffMinutes} min`;

    const hours = Math.floor(diffMinutes / 60);
    const minutes = diffMinutes % 60;
    return `~${hours}h ${minutes}m`;
  };

  const getStatusColor = () => {
    if (ridersAhead === 0) return '#ef4444';
    if (ridersAhead <= 3) return '#f59e0b';
    if (ridersAhead <= 5) return '#eab308';
    if (ridersAhead <= 10) return '#3b82f6';
    return '#6b7280';
  };

  const getStatusText = () => {
    if (ridersAhead === 0) return 'ON DECK - You\'re Next!';
    if (ridersAhead === 1) return 'You\'re 1 Out';
    return `You're ${ridersAhead} Out`;
  };

  const getStatusIcon = () => {
    if (ridersAhead === 0) return 'flag';
    if (ridersAhead <= 3) return 'warning';
    if (ridersAhead <= 5) return 'time';
    return 'information-circle';
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="small" color="#3b82f6" />
      </View>
    );
  }

  if (error || !drawPosition) {
    return null;
  }

  const statusColor = getStatusColor();
  const estimatedTime = formatEstimatedTime(drawPosition.estimated_run_time);

  return (
    <TouchableOpacity
      style={[styles.container, { borderLeftColor: statusColor }]}
      onPress={onPress}
      activeOpacity={onPress ? 0.7 : 1}
    >
      <View style={[styles.statusIndicator, { backgroundColor: statusColor }]}>
        <Ionicons name={getStatusIcon() as any} size={24} color="#fff" />
      </View>

      <View style={styles.content}>
        <View style={styles.header}>
          <Text style={styles.title}>{getStatusText()}</Text>
          {ridersAhead === 0 && (
            <View style={styles.urgentBadge}>
              <Text style={styles.urgentText}>URGENT</Text>
            </View>
          )}
        </View>

        {drawPosition.event_name && (
          <Text style={styles.eventName}>{drawPosition.event_name}</Text>
        )}

        <View style={styles.details}>
          <View style={styles.detailItem}>
            <Ionicons name="list" size={16} color="#6b7280" />
            <Text style={styles.detailText}>Draw #{drawPosition.draw_number}</Text>
          </View>

          {ridersAhead > 0 && (
            <View style={styles.detailItem}>
              <Ionicons name="people" size={16} color="#6b7280" />
              <Text style={styles.detailText}>
                {ridersAhead} {ridersAhead === 1 ? 'rider' : 'riders'} ahead
              </Text>
            </View>
          )}

          {estimatedTime && (
            <View style={styles.detailItem}>
              <Ionicons name="time" size={16} color="#6b7280" />
              <Text style={styles.detailText}>{estimatedTime}</Text>
            </View>
          )}
        </View>
      </View>

      {onPress && (
        <Ionicons name="chevron-forward" size={20} color="#d1d5db" style={styles.chevron} />
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  loadingContainer: {
    padding: 20,
    alignItems: 'center',
  },
  container: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginHorizontal: 16,
    marginVertical: 8,
    borderLeftWidth: 4,
    flexDirection: 'row',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
  statusIndicator: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  content: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 4,
  },
  title: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#111827',
    flex: 1,
  },
  urgentBadge: {
    backgroundColor: '#fee2e2',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
  },
  urgentText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#dc2626',
  },
  eventName: {
    fontSize: 14,
    color: '#6b7280',
    marginBottom: 8,
  },
  details: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  detailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  detailText: {
    fontSize: 13,
    color: '#6b7280',
  },
  chevron: {
    marginLeft: 8,
  },
});
