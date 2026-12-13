import { supabase } from '../lib/supabase';

export async function trackListingEvent(
  listingId: string,
  eventType: 'view' | 'save' | 'share' | 'message' | 'call' | 'offer',
  viewerId?: string
) {
  try {
    await supabase.from('listing_analytics').insert({
      listing_id: listingId,
      event_type: eventType,
      viewer_id: viewerId || null,
    });
  } catch (error) {
    console.error('Analytics tracking error:', error);
  }
}

export async function getListingAnalytics(listingId: string) {
  try {
    const { data, error } = await supabase
      .from('listing_analytics')
      .select('event_type')
      .eq('listing_id', listingId);

    if (error) throw error;

    const counts: Record<string, number> = {};
    (data || []).forEach(row => {
      counts[row.event_type] = (counts[row.event_type] || 0) + 1;
    });

    return {
      views: counts.view || 0,
      saves: counts.save || 0,
      shares: counts.share || 0,
      messages: counts.message || 0,
      calls: counts.call || 0,
      offers: counts.offer || 0,
    };
  } catch (error) {
    console.error('Analytics fetch error:', error);
    return null;
  }
}
