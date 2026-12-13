import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  TextInput,
  ScrollView,
  ActivityIndicator,
  Alert,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';
import DatePicker from "@/components/ui/DatePicker";

interface Association {
  id: string;
  name: string;
  description: string;
  website_url: string;
}

interface UserAssociation {
  id: string;
  association_id: string;
  member_number: string | null;
  membership_expires: string | null;
  is_active: boolean;
  associations: Association;
}

interface AssociationStats {
  association_id: string;
  association_name: string;
  total_points: number;
  events_count: number;
  best_placement: number | null;
  last_earned: string | null;
}

interface AssociationRanking {
  user_rank: number;
  total_points: number;
  total_participants: number;
}

export default function AssociationsManager() {
  const { profile } = useAuth();
  const [userAssociations, setUserAssociations] = useState<UserAssociation[]>([]);
  const [allAssociations, setAllAssociations] = useState<Association[]>([]);
  const [associationStats, setAssociationStats] = useState<AssociationStats[]>([]);
  const [loading, setLoading] = useState(true);
  const [showAddModal, setShowAddModal] = useState(false);
  const [selectedAssociation, setSelectedAssociation] = useState<string>('');
  const [memberNumber, setMemberNumber] = useState('');
  const [expirationDate, setExpirationDate] = useState('');
  const [rankings, setRankings] = useState<Map<string, AssociationRanking>>(new Map());

  useEffect(() => {
    if (profile?.id) {
      loadData();
    }
  }, [profile?.id]);

  const loadData = async () => {
    try {
      setLoading(true);
      await Promise.all([
        loadUserAssociations(),
        loadAllAssociations(),
        loadAssociationStats(),
      ]);
    } catch (error) {
      console.error('Error loading associations:', error);
    } finally {
      setLoading(false);
    }
  };

  const loadUserAssociations = async () => {
    const { data, error } = await supabase
      .from('user_associations')
      .select('*, associations(*)')
      .eq('user_id', profile?.id)
      .order('created_at', { ascending: false });

    if (!error && data) {
      setUserAssociations(data);
    }
  };

  const loadAllAssociations = async () => {
    const { data, error } = await supabase
      .from('associations')
      .select('*')
      .order('name');

    if (!error && data) {
      setAllAssociations(data);
    }
  };

  const loadAssociationStats = async () => {
    const currentYear = new Date().getFullYear();
    const { data, error } = await supabase.rpc('calculate_all_season_points', {
      p_user_id: profile?.id,
      p_season_year: currentYear,
    });

    if (!error && data) {
      setAssociationStats(data);

      for (const stat of data) {
        if (stat.total_points > 0) {
          loadRanking(stat.association_id, currentYear);
        }
      }
    }
  };

  const loadRanking = async (associationId: string, year: number) => {
    const { data, error } = await supabase.rpc('get_user_association_ranking', {
      p_user_id: profile?.id,
      p_association_id: associationId,
      p_season_year: year,
    });

    if (!error && data && data.length > 0) {
      setRankings((prev) => new Map(prev).set(associationId, data[0]));
    }
  };

  const handleAddAssociation = async () => {
    if (!selectedAssociation) {
      Alert.alert('Error', 'Please select an association');
      return;
    }

    try {
      const { error } = await supabase.from('user_associations').insert({
        user_id: profile?.id,
        association_id: selectedAssociation,
        member_number: memberNumber || null,
        membership_expires: expirationDate || null,
        is_active: true,
      });

      if (error) throw error;

      Alert.alert('Success', 'Association added successfully');
      setShowAddModal(false);
      setSelectedAssociation('');
      setMemberNumber('');
      setExpirationDate('');
      loadData();
    } catch (error: any) {
      Alert.alert('Error', error.message);
    }
  };

  const handleRemoveAssociation = (associationId: string, associationName: string) => {
    Alert.alert(
      'Remove Association',
      `Are you sure you want to remove ${associationName}?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              const { error } = await supabase
                .from('user_associations')
                .delete()
                .eq('user_id', profile?.id)
                .eq('association_id', associationId);

              if (error) throw error;
              loadData();
            } catch (error: any) {
              Alert.alert('Error', error.message);
            }
          },
        },
      ]
    );
  };

  const getAvailableAssociations = () => {
    const userAssociationIds = userAssociations.map((ua) => ua.association_id);
    return allAssociations.filter((a) => !userAssociationIds.includes(a.id));
  };

  const getStats = (associationId: string) => {
    return associationStats.find((s) => s.association_id === associationId);
  };

  const getRanking = (associationId: string) => {
    return rankings.get(associationId);
  };

  if (loading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color="#3b82f6" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <View style={styles.header}>
        <View>
          <Text style={styles.title}>My Associations</Text>
          <Text style={styles.subtitle}>Track your points across organizations</Text>
        </View>
        <TouchableOpacity
          style={styles.addButton}
          onPress={() => setShowAddModal(true)}
        >
          <Ionicons name="add" size={24} color="#fff" />
        </TouchableOpacity>
      </View>

      {userAssociations.length === 0 ? (
        <View style={styles.emptyState}>
          <Ionicons name="trophy-outline" size={64} color="#d1d5db" />
          <Text style={styles.emptyText}>No associations yet</Text>
          <Text style={styles.emptySubtext}>
            Add your association memberships to track points
          </Text>
        </View>
      ) : (
        <View style={styles.associationsList}>
          {userAssociations.map((ua) => {
            const stats = getStats(ua.association_id);
            const ranking = getRanking(ua.association_id);

            return (
              <View key={ua.id} style={styles.associationCard}>
                <View style={styles.associationHeader}>
                  <View style={styles.associationIcon}>
                    <Ionicons name="trophy" size={24} color="#3b82f6" />
                  </View>
                  <View style={styles.associationInfo}>
                    <Text style={styles.associationName}>{ua.associations.name}</Text>
                    {ua.member_number && (
                      <Text style={styles.memberNumber}>#{ua.member_number}</Text>
                    )}
                  </View>
                  <TouchableOpacity
                    onPress={() =>
                      handleRemoveAssociation(ua.association_id, ua.associations.name)
                    }
                  >
                    <Ionicons name="close-circle" size={24} color="#ef4444" />
                  </TouchableOpacity>
                </View>

                {stats && (
                  <View style={styles.statsGrid}>
                    <View style={styles.statItem}>
                      <Text style={styles.statValue}>{stats.total_points}</Text>
                      <Text style={styles.statLabel}>Points</Text>
                    </View>
                    <View style={styles.statItem}>
                      <Text style={styles.statValue}>{stats.events_count}</Text>
                      <Text style={styles.statLabel}>Events</Text>
                    </View>
                    {stats.best_placement && (
                      <View style={styles.statItem}>
                        <Text style={styles.statValue}>
                          {stats.best_placement}
                          {stats.best_placement === 1
                            ? 'st'
                            : stats.best_placement === 2
                            ? 'nd'
                            : stats.best_placement === 3
                            ? 'rd'
                            : 'th'}
                        </Text>
                        <Text style={styles.statLabel}>Best</Text>
                      </View>
                    )}
                    {ranking && (
                      <View style={styles.statItem}>
                        <Text style={styles.statValue}>#{ranking.user_rank}</Text>
                        <Text style={styles.statLabel}>
                          of {ranking.total_participants}
                        </Text>
                      </View>
                    )}
                  </View>
                )}

                {ua.membership_expires && (
                  <View style={styles.expirationContainer}>
                    <Ionicons name="calendar" size={14} color="#6b7280" />
                    <Text style={styles.expirationText}>
                      Expires: {new Date(ua.membership_expires).toLocaleDateString()}
                    </Text>
                  </View>
                )}
              </View>
            );
          })}
        </View>
      )}

      <Modal
        visible={showAddModal}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setShowAddModal(false)}
      >
        <View style={styles.modalOverlay}>
          <View style={styles.modalContent} className="bg-background">
            <View style={styles.modalHeader}>
              <Text style={styles.modalTitle}>Add Association</Text>
              <TouchableOpacity onPress={() => setShowAddModal(false)}>
                <Ionicons name="close" size={28} color="#6b7280" />
              </TouchableOpacity>
            </View>

            <ScrollView style={styles.modalBody}>
              <Text style={styles.label}>Association *</Text>
              {getAvailableAssociations().map((assoc) => (
                <TouchableOpacity
                  key={assoc.id}
                  style={[
                    styles.associationOption,
                    selectedAssociation === assoc.id && styles.associationOptionSelected,
                  ]}
                  onPress={() => setSelectedAssociation(assoc.id)}
                >
                  <View>
                    <Text
                      style={[
                        styles.associationOptionName,
                        selectedAssociation === assoc.id &&
                          styles.associationOptionNameSelected,
                      ]}
                    >
                      {assoc.name}
                    </Text>
                    <Text style={styles.associationOptionDescription}>
                      {assoc.description}
                    </Text>
                  </View>
                  {selectedAssociation === assoc.id && (
                    <Ionicons name="checkmark-circle" size={24} color="#3b82f6" />
                  )}
                </TouchableOpacity>
              ))}

              {selectedAssociation && (
                <>
                  <Text style={styles.label}>Member Number (Optional)</Text>
                  <TextInput
                    style={styles.input}
                    placeholder="Enter your member number"
                    placeholderTextColor="#9ca3af"
                    value={memberNumber}
                    onChangeText={setMemberNumber}
                  />

                  <DatePicker
                    label="Membership Expires (Optional)"
                    placeholder="Select expiration date"
                    value={expirationDate}
                    onChangeValue={setExpirationDate}
                  />
                </>
              )}
            </ScrollView>

            <View style={styles.modalActions}>
              <TouchableOpacity
                style={styles.cancelButton}
                onPress={() => setShowAddModal(false)}
              >
                <Text style={styles.cancelButtonText}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={styles.saveButton}
                onPress={handleAddAssociation}
              >
                <Text style={styles.saveButtonText}>Add Association</Text>
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    marginHorizontal: 20,
    marginBottom: 20,
  },
  loadingContainer: {
    padding: 40,
    alignItems: 'center',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#111827',
  },
  subtitle: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 2,
  },
  addButton: {
    backgroundColor: '#3b82f6',
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyState: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 40,
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  emptyText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#6b7280',
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#9ca3af',
    marginTop: 8,
    textAlign: 'center',
  },
  associationsList: {
    gap: 12,
  },
  associationCard: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  associationHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 12,
  },
  associationIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: '#eff6ff',
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  associationInfo: {
    flex: 1,
  },
  associationName: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#111827',
  },
  memberNumber: {
    fontSize: 14,
    color: '#6b7280',
    marginTop: 2,
  },
  statsGrid: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 8,
  },
  statItem: {
    flex: 1,
    backgroundColor: '#f9fafb',
    padding: 12,
    borderRadius: 8,
    alignItems: 'center',
  },
  statValue: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#111827',
  },
  statLabel: {
    fontSize: 11,
    color: '#6b7280',
    marginTop: 2,
  },
  expirationContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: '#f3f4f6',
    gap: 6,
  },
  expirationText: {
    fontSize: 13,
    color: '#6b7280',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    maxHeight: '90%',
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 20,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: 'bold',
    color: '#111827',
  },
  modalBody: {
    padding: 20,
  },
  label: {
    fontSize: 14,
    fontWeight: '600',
    color: '#374151',
    marginBottom: 8,
    marginTop: 16,
  },
  associationOption: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: 16,
    borderRadius: 8,
    borderWidth: 2,
    borderColor: '#e5e7eb',
    marginBottom: 12,
  },
  associationOptionSelected: {
    borderColor: '#3b82f6',
    backgroundColor: '#eff6ff',
  },
  associationOptionName: {
    fontSize: 16,
    fontWeight: '600',
    color: '#111827',
  },
  associationOptionNameSelected: {
    color: '#3b82f6',
  },
  associationOptionDescription: {
    fontSize: 13,
    color: '#6b7280',
    marginTop: 2,
  },
  input: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    color: '#111827',
    backgroundColor: '#fff',
  },
  modalActions: {
    flexDirection: 'row',
    padding: 20,
    gap: 12,
    borderTopWidth: 1,
    borderTopColor: '#e5e7eb',
  },
  cancelButton: {
    flex: 1,
    padding: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: '#d1d5db',
    alignItems: 'center',
  },
  cancelButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#6b7280',
  },
  saveButton: {
    flex: 1,
    padding: 16,
    borderRadius: 8,
    backgroundColor: '#3b82f6',
    alignItems: 'center',
  },
  saveButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#fff',
  },
});
