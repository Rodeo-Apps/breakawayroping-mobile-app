import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useBlockedUsersContext } from "@/provider/BlockedUsersProvider";
import { filterByUserId, filterConversations } from "@/utils/blockFilter";
import { onBlocksChanged } from "@/utils/feedEvents";

const isMissingTableError = (error: any) => error?.code === "PGRST205";

export type T_CONVERSATION = {
  id: string;
  type: "dm" | "group";
  name: string;
  avatar_url?: string | null;
  last_message: string;
  last_message_time: string;
  unread_count: number;
  other_user_id?: string;
};

export type T_MESSAGE_USER = {
  id: string;
  name: string | null;
  username?: string | null;
  email?: string | null;
  avatar_url?: string | null;
};

export type T_CHAT_MESSAGE = {
  id: string;
  sender_id: string;
  recipient_id?: string;
  content: string;
  created_at: string;
  media_url?: string | null;
  read_at?: string | null;
  sender_name?: string;
};

export type T_GROUP_INFO = {
  id: string;
  name: string;
  avatar_url?: string | null;
};

const applySearch = (items: T_CONVERSATION[], query: string) => {
  if (!query.trim()) return items;
  const normalized = query.toLowerCase();
  return items.filter((item) => item.name.toLowerCase().includes(normalized));
};

const getSignature = (items: T_CONVERSATION[]) =>
  items
    .map(
      (item) =>
        `${item.type}:${item.id}:${item.name}:${item.avatar_url ?? ""}:${item.last_message_time}:${item.unread_count}:${item.last_message}`,
    )
    .join("|");

const loadDMConversations = async (userId: string): Promise<T_CONVERSATION[]> => {
  const { data: messages, error } = await supabase
    .from("messages")
    .select("*")
    .or(`sender_id.eq.${userId},recipient_id.eq.${userId}`)
    .order("created_at", { ascending: false });

  if (error) {
    if (isMissingTableError(error)) return [];
    throw error;
  }
  if (!messages?.length) return [];

  const otherUserIds = new Set<string>();
  (messages as any[]).forEach((message: any) => {
    if (message.sender_id !== userId) otherUserIds.add(message.sender_id);
    if (message.recipient_id !== userId) otherUserIds.add(message.recipient_id);
  });

  const profilesMap: Record<string, T_MESSAGE_USER> = {};
  if (otherUserIds.size > 0) {
    const { data: profiles } = await supabase
      .from("profiles")
      .select("id, name, avatar_url, username, email")
      .in("id", Array.from(otherUserIds));

    (profiles || []).forEach((profile: any) => {
      profilesMap[profile.id] = profile;
    });
  }

  const conversationsMap = new Map<string, T_CONVERSATION>();
  (messages as any[]).forEach((message: any) => {
    const otherUserId =
      message.sender_id === userId ? message.recipient_id : message.sender_id;
    const otherUser = profilesMap[otherUserId];
    if (!otherUserId || conversationsMap.has(otherUserId)) return;

    const unreadCount = (messages as any[]).filter(
      (m: any) =>
        m.recipient_id === userId && m.sender_id === otherUserId && !m.read_at,
    ).length;

    conversationsMap.set(otherUserId, {
      id: otherUserId,
      type: "dm",
      name: otherUser?.name || otherUser?.email || "Unknown User",
      avatar_url: otherUser?.avatar_url || null,
      last_message: message.content || "Photo",
      last_message_time: message.created_at,
      unread_count: unreadCount,
      other_user_id: otherUserId,
    });
  });

  return Array.from(conversationsMap.values());
};

const loadGroupConversations = async (userId: string): Promise<T_CONVERSATION[]> => {
  try {
    const { data: memberships, error } = await supabase
      .from("group_chat_members")
      .select("group_id, joined_at, group_chats(id, name, avatar_url)")
      .eq("user_id", userId);

    if (error) {
      if (isMissingTableError(error)) return [];
      throw error;
    }

    const conversations = await Promise.all(
      (memberships || []).map(async (membership: any) => {
        const groupData = Array.isArray(membership.group_chats)
          ? membership.group_chats[0]
          : membership.group_chats;
        if (!groupData) return null;

        const { data: lastMessage } = await supabase
          .from("group_messages")
          .select("content, media_url, created_at")
          .eq("group_id", groupData.id)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        return {
          id: groupData.id,
          type: "group" as const,
          name: groupData.name || "Group",
          avatar_url: groupData.avatar_url || null,
          last_message:
            lastMessage?.content || (lastMessage?.media_url ? "Photo" : "No messages yet"),
          last_message_time:
            lastMessage?.created_at ||
            membership?.joined_at ||
            new Date().toISOString(),
          unread_count: 0,
        };
      }),
    );

    return conversations.filter(Boolean) as T_CONVERSATION[];
  } catch {
    return [];
  }
};

/** Deletes all direct messages between the current user and one peer (both directions). */
export const deleteAllMessagesWithPeer = async (
  userId: string,
  peerUserId: string,
): Promise<void> => {
  const a = await supabase
    .from("messages")
    .delete()
    .match({ sender_id: userId, recipient_id: peerUserId });
  if (a.error) throw a.error;
  const b = await supabase
    .from("messages")
    .delete()
    .match({ sender_id: peerUserId, recipient_id: userId });
  if (b.error) throw b.error;
};

export const conversationSelectionKey = (item: T_CONVERSATION) =>
  `${item.type}:${item.id}`;

export const useMessagesConversations = (userId?: string, searchQuery = "") => {
  const { isHidden } = useBlockedUsersContext();
  const [conversations, setConversations] = useState<T_CONVERSATION[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(
    async ({ showLoader = false }: { showLoader?: boolean } = {}) => {
      if (!userId) {
        setConversations([]);
        setLoading(false);
        return;
      }

      try {
        if (showLoader) setLoading(true);
        setError(null);

        const [dmConversations, groupConversations] = await Promise.all([
          loadDMConversations(userId),
          loadGroupConversations(userId),
        ]);

        const merged = filterConversations(
          [...dmConversations, ...groupConversations].sort(
            (a, b) =>
              new Date(b.last_message_time).getTime() -
              new Date(a.last_message_time).getTime(),
          ),
          isHidden,
        );

        setConversations((previous) =>
          getSignature(previous) === getSignature(merged) ? previous : merged,
        );
      } catch (e: any) {
        setError(
          typeof e?.message === "string"
            ? e.message
            : "Failed to load conversations",
        );
      } finally {
        setLoading(false);
      }
    },
    [isHidden, userId],
  );

  useEffect(() => {
    void refresh({ showLoader: true });
    if (!userId) return;
    const interval = setInterval(() => {
      void refresh({ showLoader: false });
    }, 5000);
    const blocksSub = onBlocksChanged(() => {
      void refresh({ showLoader: false });
    });
    return () => {
      clearInterval(interval);
      blocksSub.remove();
    };
  }, [refresh, userId]);

  const filteredConversations = useMemo(
    () => applySearch(conversations, searchQuery),
    [conversations, searchQuery],
  );

  return {
    conversations,
    filteredConversations,
    loading,
    error,
    refresh,
  };
};

export const useMessageUsers = (userId?: string, searchQuery = "") => {
  const { isHidden } = useBlockedUsersContext();
  const [users, setUsers] = useState<T_MESSAGE_USER[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!userId) {
      setUsers([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);
      const { data, error } = await supabase
        .from("profiles")
        .select("id, name, avatar_url, username, email")
        .neq("id", userId)
        .order("name");

      if (error) throw error;
      setUsers(
        filterByUserId(
          (data || []) as T_MESSAGE_USER[],
          (row) => row.id,
          isHidden,
        ),
      );
    } catch (e: any) {
      setError(typeof e?.message === "string" ? e.message : "Failed to load users");
    } finally {
      setLoading(false);
    }
  }, [isHidden, userId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const filteredUsers = useMemo(() => {
    if (!searchQuery.trim()) return users;
    const normalized = searchQuery.toLowerCase();
    return users.filter(
      (user) =>
        user.name?.toLowerCase().includes(normalized) ||
        user.username?.toLowerCase().includes(normalized) ||
        user.email?.toLowerCase().includes(normalized),
    );
  }, [users, searchQuery]);

  return { users, filteredUsers, loading, error, refresh };
};

export const useDirectMessages = (userId?: string, targetUserId?: string) => {
  const { isHidden } = useBlockedUsersContext();
  const [messages, setMessages] = useState<T_CHAT_MESSAGE[]>([]);
  const [peer, setPeer] = useState<T_MESSAGE_USER | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const peerBlocked = isHidden(targetUserId);

  const loadPeer = useCallback(async () => {
    if (!targetUserId) return;
    const { data } = await supabase
      .from("profiles")
      .select("id, name, avatar_url, username, email")
      .eq("id", targetUserId)
      .maybeSingle();
    setPeer((data as T_MESSAGE_USER) || null);
  }, [targetUserId]);

  const markAsRead = useCallback(
    async (loadedMessages: T_CHAT_MESSAGE[]) => {
      if (!userId) return;
      const unreadIds = loadedMessages
        .filter((message) => message.recipient_id === userId && !message.read_at)
        .map((message) => message.id);

      if (unreadIds.length === 0) return;
      await supabase
        .from("messages")
        .update({ read_at: new Date().toISOString() })
        .in("id", unreadIds);
    },
    [userId],
  );

  const refresh = useCallback(async () => {
    if (!userId || !targetUserId) {
      setMessages([]);
      setLoading(false);
      return;
    }

    const { data, error } = await supabase
      .from("messages")
      .select("*")
      .or(
        `and(sender_id.eq.${userId},recipient_id.eq.${targetUserId}),and(sender_id.eq.${targetUserId},recipient_id.eq.${userId})`,
      )
      .order("created_at", { ascending: true });

    if (error) throw error;
    const loaded = (data || []) as T_CHAT_MESSAGE[];
    setMessages(loaded);
    await markAsRead(loaded);
  }, [markAsRead, targetUserId, userId]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        setLoading(true);
        await Promise.all([loadPeer(), refresh()]);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    void load();
    if (!userId || !targetUserId) return () => void 0;
    const interval = setInterval(() => {
      void refresh();
    }, 3000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [loadPeer, refresh, targetUserId, userId]);

  const sendMessage = useCallback(
    async (content: string) => {
      if (!userId || !targetUserId || !content.trim() || peerBlocked) return;
      try {
        setSending(true);
        const { error } = await supabase.from("messages").insert({
          sender_id: userId,
          recipient_id: targetUserId,
          content: content.trim(),
        });
        if (error) throw error;
        await refresh();
      } finally {
        setSending(false);
      }
    },
    [peerBlocked, refresh, targetUserId, userId],
  );

  const deleteConversation = useCallback(async () => {
    if (!userId || !targetUserId) return;
    const a = await supabase
      .from("messages")
      .delete()
      .match({ sender_id: userId, recipient_id: targetUserId });
    if (a.error) throw a.error;
    const b = await supabase
      .from("messages")
      .delete()
      .match({ sender_id: targetUserId, recipient_id: userId });
    if (b.error) throw b.error;
    setMessages([]);
  }, [targetUserId, userId]);

  return {
    messages,
    peer,
    loading,
    sending,
    refresh,
    sendMessage,
    deleteConversation,
    peerBlocked,
  };
};

export const useGroupMessages = (userId?: string, groupId?: string) => {
  const [messages, setMessages] = useState<T_CHAT_MESSAGE[]>([]);
  const [groupInfo, setGroupInfo] = useState<T_GROUP_INFO | null>(null);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);

  const loadGroupInfo = useCallback(async () => {
    if (!groupId) return;
    const { data } = await supabase
      .from("group_chats")
      .select("id, name, avatar_url")
      .eq("id", groupId)
      .maybeSingle();
    setGroupInfo((data as T_GROUP_INFO) || null);
  }, [groupId]);

  const refresh = useCallback(async () => {
    if (!groupId || !userId) {
      setMessages([]);
      setLoading(false);
      return;
    }
    const { data, error } = await supabase
      .from("group_messages")
      .select("id, sender_id, content, media_url, created_at, profiles:profiles!group_messages_sender_id_fkey(name)")
      .eq("group_id", groupId)
      .order("created_at", { ascending: true });

    if (error) throw error;
    const formatted: T_CHAT_MESSAGE[] = (data || []).map((item: any) => ({
      id: item.id,
      sender_id: item.sender_id,
      content: item.content,
      media_url: item.media_url,
      created_at: item.created_at,
      sender_name: item.profiles?.name || "Unknown",
    }));
    setMessages(formatted);
  }, [groupId, userId]);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      try {
        setLoading(true);
        await Promise.all([loadGroupInfo(), refresh()]);
      } finally {
        if (mounted) setLoading(false);
      }
    };

    void load();
    if (!groupId || !userId) return () => void 0;
    const interval = setInterval(() => {
      void refresh();
    }, 3000);
    return () => {
      mounted = false;
      clearInterval(interval);
    };
  }, [groupId, loadGroupInfo, refresh, userId]);

  const sendMessage = useCallback(
    async (content: string) => {
      if (!userId || !groupId || !content.trim()) return;
      try {
        setSending(true);
        const { error } = await supabase.from("group_messages").insert({
          group_id: groupId,
          sender_id: userId,
          content: content.trim(),
        });
        if (error) throw error;
        await refresh();
      } finally {
        setSending(false);
      }
    },
    [groupId, refresh, userId],
  );

  return {
    messages,
    groupInfo,
    loading,
    sending,
    refresh,
    sendMessage,
    loadGroupInfo,
  };
};

export const useCreateGroupChat = (userId?: string) => {
  const [loading, setLoading] = useState(false);

  const createGroup = useCallback(
    async (memberIds: string[], groupName?: string) => {
      if (!userId) throw new Error("You must be logged in to create a group.");
      const uniqueMemberIds = Array.from(new Set(memberIds)).filter(
        (memberId) => memberId && memberId !== userId,
      );

      if (uniqueMemberIds.length === 0) {
        throw new Error("Select at least one member.");
      }

      try {
        setLoading(true);
        const { data: group, error: groupError } = await supabase
          .from("group_chats")
          .insert({
            name: groupName?.trim() || `Group (${uniqueMemberIds.length + 1})`,
            created_by: userId,
          })
          .select("id, name")
          .single();

        if (groupError) throw groupError;

        const membersPayload = [
          { group_id: group.id, user_id: userId, role: "admin" },
          ...uniqueMemberIds.map((memberId) => ({
            group_id: group.id,
            user_id: memberId,
            role: "member",
          })),
        ];

        const { error: membersError } = await supabase
          .from("group_chat_members")
          .insert(membersPayload);
        if (membersError) throw membersError;

        return group as { id: string; name: string };
      } finally {
        setLoading(false);
      }
    },
    [userId],
  );

  return { loading, createGroup };
};

