import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";

export type T_NOTIFICATION = {
  id: string;
  type: string;
  title: string;
  body: string;
  is_read: boolean;
  related_user_id: string | null;
  related_post_id: string | null;
  related_message_id: string | null;
  related_group_id: string | null;
  data: Record<string, string>;
  created_at: string;
};

export const useNotifications = () => {
  const { profile } = useAuth();
  const [notifications, setNotifications] = useState<T_NOTIFICATION[]>([]);
  const [loading, setLoading] = useState(false);
  const [unreadCount, setUnreadCount] = useState(0);

  const load = useCallback(async () => {
    if (!profile?.id) return;
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("notifications")
        .select(
          "id, type, title, body, is_read, related_user_id, related_post_id, related_message_id, related_group_id, data, created_at",
        )
        .eq("user_id", profile.id)
        .order("created_at", { ascending: false })
        .limit(100);

      if (error) throw error;
      const rows = (data ?? []) as T_NOTIFICATION[];
      setNotifications(rows);
      setUnreadCount(rows.filter((n) => !n.is_read).length);
    } catch (err) {
      console.error("useNotifications: load error", err);
    } finally {
      setLoading(false);
    }
  }, [profile?.id]);

  const markAllRead = useCallback(async () => {
    if (!profile?.id) return;
    const unreadIds = notifications.filter((n) => !n.is_read).map((n) => n.id);
    if (unreadIds.length === 0) return;

    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    setUnreadCount(0);

    await supabase
      .from("notifications")
      .update({ is_read: true })
      .in("id", unreadIds);
  }, [profile?.id, notifications]);

  const markRead = useCallback(async (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, is_read: true } : n)),
    );
    setUnreadCount((prev) => Math.max(0, prev - 1));

    await supabase
      .from("notifications")
      .update({ is_read: true })
      .eq("id", id);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return { notifications, loading, unreadCount, refresh: load, markAllRead, markRead };
};
