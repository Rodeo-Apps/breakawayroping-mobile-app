import { supabase } from '../lib/supabase';

export async function checkAndAwardBadges(type: string, userId: string) {
  try {
    const { data: badges } = await supabase
      .from('badge_definitions')
      .select('*')
      .eq('trigger_type', 'auto');
    if (!badges) return null;

    const { data: earned } = await supabase
      .from('user_badges')
      .select('badge_id')
      .eq('user_id', userId);
    const earnedIds = new Set(earned?.map(e => e.badge_id) || []);

    for (const badge of badges) {
      if (earnedIds.has(badge.id)) continue;
      const condition = badge.trigger_condition;
      if (!condition || condition.type !== type) continue;

      const met = await checkCondition(userId, condition);
      if (met) {
        await supabase.from('user_badges').insert({
          user_id: userId,
          badge_id: badge.id,
          badge_name: badge.name,
          badge_icon: badge.icon,
        });
        return badge;
      }
    }
  } catch (error) {
    console.error('Badge check error:', error);
  }
  return null;
}

async function checkCondition(userId: string, condition: any): Promise<boolean> {
  const { type, threshold } = condition;
  switch (type) {
    case 'run_count': {
      const { count } = await supabase.from('runs').select('*', { count: 'exact', head: true }).eq('user_id', userId);
      return (count || 0) >= threshold;
    }
    case 'best_time': {
      const { data } = await supabase.from('runs').select('time_seconds').eq('user_id', userId).order('time_seconds', { ascending: true }).limit(1);
      return (data?.[0]?.time_seconds || 999) <= threshold;
    }
    case 'following_count': {
      const { count } = await supabase.from('user_follows').select('*', { count: 'exact', head: true }).eq('follower_id', userId);
      return (count || 0) >= threshold;
    }
    case 'follower_count': {
      const { count } = await supabase.from('user_follows').select('*', { count: 'exact', head: true }).eq('following_id', userId);
      return (count || 0) >= threshold;
    }
    case 'horse_count': {
      const { count } = await supabase.from('horses').select('*', { count: 'exact', head: true }).eq('user_id', userId);
      return (count || 0) >= threshold;
    }
    case 'group_created': {
      const { count } = await supabase.from('group_chats').select('*', { count: 'exact', head: true }).eq('created_by', userId);
      return (count || 0) >= threshold;
    }
    default:
      return false;
  }
}
