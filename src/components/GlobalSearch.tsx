import React, { useState } from 'react';
import {
  View,
  TextInput,
  StyleSheet,
  TouchableOpacity,
  Modal,
  ScrollView,
  Text,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';

interface SearchResult {
  id: string;
  type: 'event' | 'horse' | 'trainer' | 'post' | 'run' | 'user';
  title: string;
  subtitle?: string;
  metadata?: any;
}

interface GlobalSearchProps {
  visible: boolean;
  onClose: () => void;
  onSelectResult: (result: SearchResult) => void;
}

export default function GlobalSearch({ visible, onClose, onSelectResult }: GlobalSearchProps) {
  const { user } = useAuth();
  const [searchQuery, setSearchQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [recentSearches, setRecentSearches] = useState<string[]>([]);

  const performSearch = async (query: string) => {
    if (query.length < 2) {
      setResults([]);
      return;
    }

    setLoading(true);

    try {
      const searchPattern = `%${query}%`;
      const allResults: SearchResult[] = [];

      const [events, horses, trainers, posts, runs] = await Promise.all([
        supabase
          .from('rodeo_events')
          .select('id, event_name, location_name, start_date')
          .ilike('event_name', searchPattern)
          .limit(5),
        supabase
          .from('horses')
          .select('id, horse_name, breed, age')
          .ilike('horse_name', searchPattern)
          .limit(5),
        supabase
          .from('trainers')
          .select('id, trainer_name, specialization, city')
          .ilike('trainer_name', searchPattern)
          .limit(5),
        supabase
          .from('posts')
          .select('id, content, created_at')
          .ilike('content', searchPattern)
          .limit(5),
        supabase
          .from('runs')
          .select('id, time_seconds, pattern_type, created_at')
          .eq('user_id', user?.id)
          .limit(5),
      ]);

      if (events.data) {
        events.data.forEach((event) => {
          allResults.push({
            id: event.id,
            type: 'event',
            title: event.event_name,
            subtitle: `${event.location_name} • ${new Date(event.start_date).toLocaleDateString()}`,
            metadata: event,
          });
        });
      }

      if (horses.data) {
        horses.data.forEach((horse) => {
          allResults.push({
            id: horse.id,
            type: 'horse',
            title: horse.horse_name,
            subtitle: `${horse.breed} • ${horse.age} years`,
            metadata: horse,
          });
        });
      }

      if (trainers.data) {
        trainers.data.forEach((trainer) => {
          allResults.push({
            id: trainer.id,
            type: 'trainer',
            title: trainer.trainer_name,
            subtitle: `${trainer.specialization} • ${trainer.city}`,
            metadata: trainer,
          });
        });
      }

      if (posts.data) {
        posts.data.forEach((post) => {
          allResults.push({
            id: post.id,
            type: 'post',
            title: post.content.substring(0, 50) + '...',
            subtitle: new Date(post.created_at).toLocaleDateString(),
            metadata: post,
          });
        });
      }

      if (runs.data) {
        runs.data.forEach((run) => {
          allResults.push({
            id: run.id,
            type: 'run',
            title: `${run.time_seconds.toFixed(2)}s - ${run.pattern_type}`,
            subtitle: new Date(run.created_at).toLocaleDateString(),
            metadata: run,
          });
        });
      }

      setResults(allResults);

      await supabase.from('search_history').insert({
        user_id: user?.id,
        search_query: query,
        search_type: 'global',
        results_count: allResults.length,
      });
    } catch (error) {
      console.error('Search error:', error);
    } finally {
      setLoading(false);
    }
  };

  const handleSearch = (text: string) => {
    setSearchQuery(text);
    performSearch(text);
  };

  const getResultIcon = (type: string) => {
    switch (type) {
      case 'event':
        return 'calendar';
      case 'horse':
        return 'paw';
      case 'trainer':
        return 'person';
      case 'post':
        return 'chatbubble';
      case 'run':
        return 'stopwatch';
      case 'user':
        return 'person-circle';
      default:
        return 'search';
    }
  };

  const getResultColor = (type: string) => {
    switch (type) {
      case 'event':
        return '#3b82f6';
      case 'horse':
        return '#10b981';
      case 'trainer':
        return '#8b5cf6';
      case 'post':
        return '#f59e0b';
      case 'run':
        return '#ef4444';
      default:
        return '#6b7280';
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent>
      <View style={styles.modalOverlay}>
        <View style={styles.modal}>
          <View style={styles.searchHeader}>
            <View style={styles.searchBar}>
              <Ionicons name="search" size={20} color="#6b7280" />
              <TextInput
                style={styles.searchInput}
                placeholder="Search events, horses, trainers..."
                placeholderTextColor="#9ca3af"
                value={searchQuery}
                onChangeText={handleSearch}
                autoFocus
              />
              {loading && <ActivityIndicator size="small" color="#3b82f6" />}
            </View>
            <TouchableOpacity onPress={onClose} style={styles.closeButton}>
              <Ionicons name="close" size={24} color="#1f2937" />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false}>
            {results.length > 0 && (
              <View style={styles.resultsSection}>
                <Text style={styles.sectionTitle}>Results ({results.length})</Text>
                {results.map((result) => (
                  <TouchableOpacity
                    key={result.id}
                    style={styles.resultItem}
                    onPress={() => {
                      onSelectResult(result);
                      onClose();
                    }}
                  >
                    <View
                      style={[
                        styles.resultIcon,
                        { backgroundColor: getResultColor(result.type) + '20' },
                      ]}
                    >
                      <Ionicons
                        name={getResultIcon(result.type) as any}
                        size={24}
                        color={getResultColor(result.type)}
                      />
                    </View>
                    <View style={styles.resultInfo}>
                      <Text style={styles.resultTitle}>{result.title}</Text>
                      {result.subtitle && (
                        <Text style={styles.resultSubtitle}>{result.subtitle}</Text>
                      )}
                    </View>
                    <View style={styles.resultType}>
                      <Text style={styles.resultTypeText}>
                        {result.type.toUpperCase()}
                      </Text>
                    </View>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            {searchQuery.length >= 2 && results.length === 0 && !loading && (
              <View style={styles.emptyState}>
                <Ionicons name="search-outline" size={64} color="#9ca3af" />
                <Text style={styles.emptyText}>No results found</Text>
                <Text style={styles.emptySubtext}>
                  Try searching with different keywords
                </Text>
              </View>
            )}

            {searchQuery.length < 2 && (
              <View style={styles.suggestionsSection}>
                <Text style={styles.sectionTitle}>Quick Search</Text>
                <View style={styles.quickSearchButtons}>
                  <TouchableOpacity
                    style={styles.quickSearchBtn}
                    onPress={() => handleSearch('event')}
                  >
                    <Ionicons name="calendar" size={20} color="#3b82f6" />
                    <Text style={styles.quickSearchText}>Events</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.quickSearchBtn}
                    onPress={() => handleSearch('horse')}
                  >
                    <Ionicons name="paw" size={20} color="#10b981" />
                    <Text style={styles.quickSearchText}>Horses</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    style={styles.quickSearchBtn}
                    onPress={() => handleSearch('trainer')}
                  >
                    <Ionicons name="person" size={20} color="#8b5cf6" />
                    <Text style={styles.quickSearchText}>Trainers</Text>
                  </TouchableOpacity>
                </View>
              </View>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.5)',
    justifyContent: 'flex-start',
    paddingTop: 60,
  },
  modal: {
    flex: 1,
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
  },
  searchHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 16,
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  searchBar: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f3f4f6',
    borderRadius: 12,
    paddingHorizontal: 12,
    marginRight: 12,
  },
  searchInput: {
    flex: 1,
    height: 44,
    fontSize: 16,
    color: '#1f2937',
    marginLeft: 8,
  },
  closeButton: {
    width: 40,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  resultsSection: {
    padding: 16,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: '#1f2937',
    marginBottom: 12,
  },
  resultItem: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f9fafb',
    borderRadius: 12,
    padding: 12,
    marginBottom: 8,
  },
  resultIcon: {
    width: 48,
    height: 48,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  resultInfo: {
    flex: 1,
  },
  resultTitle: {
    fontSize: 15,
    fontWeight: '600',
    color: '#1f2937',
    marginBottom: 2,
  },
  resultSubtitle: {
    fontSize: 13,
    color: '#6b7280',
  },
  resultType: {
    backgroundColor: '#f3f4f6',
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  resultTypeText: {
    fontSize: 10,
    fontWeight: 'bold',
    color: '#6b7280',
  },
  emptyState: {
    alignItems: 'center',
    paddingVertical: 80,
    paddingHorizontal: 40,
  },
  emptyText: {
    fontSize: 18,
    fontWeight: '600',
    color: '#9ca3af',
    marginTop: 16,
  },
  emptySubtext: {
    fontSize: 14,
    color: '#9ca3af',
    marginTop: 8,
    textAlign: 'center',
  },
  suggestionsSection: {
    padding: 16,
  },
  quickSearchButtons: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  quickSearchBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#f3f4f6',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderRadius: 12,
  },
  quickSearchText: {
    fontSize: 14,
    fontWeight: '600',
    color: '#1f2937',
    marginLeft: 8,
  },
});
