import React, { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  Image,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../contexts/AuthContext';
import { supabase } from '../lib/supabase';
import { router, useFocusEffect } from "expo-router";
import { trackInteraction } from '../analytics';

interface Story {
  id: string;
  user_id: string;
  media_url: string;
  media_type: string;
  created_at: string;
  profiles: {
    name: string;
    avatar_url: string;
  };
}

interface UserStories {
  user_id: string;
  name: string;
  avatar_url: string;
  stories: Story[];
  has_unviewed: boolean;
}

export default function StoriesBar() {
  const { profile, user } = useAuth();
  const [storiesGroups, setStoriesGroups] = useState<UserStories[]>([]);
  const [loading, setLoading] = useState(false);

  useFocusEffect(
    React.useCallback(() => {
      loadStories();
    }, [profile?.id])
  );

  const loadStories = async () => {
    if (!profile?.id) return;

    setLoading(true);
    try {
      const { data: stories, error } = await supabase
        .from('stories')
        .select('*')
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false });

      if (error) throw error;

      const userIds = [...new Set((stories || []).map((s: any) => s.user_id))];
      let profilesMap: Record<string, { name?: string; avatar_url?: string }> = {};

      if (userIds.length > 0) {
        const { data: profiles } = await supabase
          .from('profiles')
          .select('id, name, avatar_url')
          .in('id', userIds);
        profilesMap = (profiles || []).reduce(
          (acc: Record<string, { name?: string; avatar_url?: string }>, p: any) => {
            acc[p.id] = { name: p.name, avatar_url: p.avatar_url };
            return acc;
          },
          {}
        );
      }

      const currentUserDisplayName =
        profile?.name ||
        (profile as any)?.name ||
        (user?.user_metadata?.full_name as string) || (user?.user_metadata?.name as string) ||
        'Unknown';
      const currentUserAvatar = profile?.avatar_url || '';

      const storiesWithProfiles = (stories || []).map((s: any) => {
        const isCurrentUser = s.user_id === profile.id;
        const profileData = isCurrentUser
          ? { name: currentUserDisplayName, avatar_url: currentUserAvatar }
          : profilesMap[s.user_id];
        return {
          ...s,
          profiles: profileData || { name: 'Unknown', avatar_url: '' },
        };
      });

      const groupedStories = new Map<string, UserStories>();

      storiesWithProfiles.forEach((story: any) => {
        if (!groupedStories.has(story.user_id)) {
          groupedStories.set(story.user_id, {
            user_id: story.user_id,
            name: story.profiles?.name || 'Unknown',
            avatar_url: story.profiles?.avatar_url || '',
            stories: [],
            has_unviewed: false,
          });
        }
        groupedStories.get(story.user_id)!.stories.push(story);
      });

      const { data: viewedStories } = await supabase
        .from('story_views')
        .select('story_id')
        .eq('viewer_id', profile.id);

      const viewedIds = new Set(viewedStories?.map(v => v.story_id) || []);

      groupedStories.forEach(group => {
        group.has_unviewed = group.stories.some(s => !viewedIds.has(s.id));
      });

      setStoriesGroups(Array.from(groupedStories.values()));
    } catch (error) {
      console.error('Error loading stories:', error);
    } finally {
      setLoading(false);
    }
  };

  const openStoryViewer = (userId: string, startIndex = 0) => {
    void trackInteraction('stories', 'story_viewer_open', { author_user_id: userId });
    router.push({
      pathname: "/stories-viewer",
      params: { userId, startIndex: String(startIndex) },
    });
  };

  const openCreateStory = () => {
    void trackInteraction('stories', 'create_story_open', {});
    router.push("/create-story");
  };

  if (loading && storiesGroups.length === 0) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="small" color="#3b82f6" />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.scrollView}>
        <TouchableOpacity style={styles.addStoryButton} onPress={openCreateStory}>
          <View style={[styles.storyRing, styles.addStoryRing]}>
            {profile?.avatar_url ? (
              <Image source={{ uri: profile.avatar_url }} style={styles.avatar} />
            ) : (
              <View style={styles.avatarPlaceholder}>
                <Ionicons name="person" size={24} color="#9ca3af" />
              </View>
            )}
            <View style={styles.addIcon}>
              <Ionicons name="add-circle" size={24} color="#3b82f6" />
            </View>
          </View>
          <Text style={styles.storyLabel} numberOfLines={1}>
            Your Story
          </Text>
        </TouchableOpacity>

        {storiesGroups.map((group, index) => (
          <TouchableOpacity
            key={group.user_id}
            style={styles.storyButton}
            onPress={() => openStoryViewer(group.user_id, 0)}
          >
            <View style={[styles.storyRing, group.has_unviewed && styles.unviewedRing]}>
              {group.avatar_url ? (
                <Image source={{ uri: group.avatar_url }} style={styles.avatar} />
              ) : (
                <View style={styles.avatarPlaceholder}>
                  <Ionicons name="person" size={24} color="#9ca3af" />
                </View>
              )}
            </View>
            <Text style={styles.storyLabel} numberOfLines={1}>
              {group.name}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#fff',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
    paddingVertical: 12,
  },
  loadingContainer: {
    backgroundColor: '#fff',
    paddingVertical: 20,
    alignItems: 'center',
    borderBottomWidth: 1,
    borderBottomColor: '#e5e7eb',
  },
  scrollView: {
    paddingHorizontal: 12,
  },
  addStoryButton: {
    marginRight: 12,
    alignItems: 'center',
    width: 70,
  },
  storyButton: {
    marginRight: 12,
    alignItems: 'center',
    width: 70,
  },
  storyRing: {
    width: 68,
    height: 68,
    borderRadius: 34,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 2,
    borderColor: '#e5e7eb',
    marginBottom: 4,
    position: 'relative',
  },
  unviewedRing: {
    borderColor: '#3b82f6',
    borderWidth: 3,
  },
  addStoryRing: {
    borderColor: '#e5e7eb',
    borderStyle: 'dashed',
  },
  avatar: {
    width: 60,
    height: 60,
    borderRadius: 30,
  },
  avatarPlaceholder: {
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: '#f3f4f6',
    justifyContent: 'center',
    alignItems: 'center',
  },
  addIcon: {
    position: 'absolute',
    bottom: -2,
    right: -2,
    backgroundColor: '#fff',
    borderRadius: 12,
  },
  storyLabel: {
    fontSize: 12,
    color: '#374151',
    textAlign: 'center',
    width: '100%',
  },
});
