import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";

export type T_GROUP_DETAIL = {
  id: string;
  name: string;
  avatar_url: string | null;
  created_by: string;
};

export type T_GROUP_MEMBER = {
  id: string;
  user_id: string;
  role: "admin" | "member";
  profile: {
    id: string;
    name: string | null;
    username?: string | null;
    email?: string | null;
    avatar_url?: string | null;
  } | null;
};

export type T_GROUP_USER = {
  id: string;
  name: string | null;
  username?: string | null;
  email?: string | null;
  avatar_url?: string | null;
};

export const useGroupDetails = (groupId?: string, currentUserId?: string) => {
  const [group, setGroup] = useState<T_GROUP_DETAIL | null>(null);
  const [members, setMembers] = useState<T_GROUP_MEMBER[]>([]);
  const [availableUsers, setAvailableUsers] = useState<T_GROUP_USER[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isAdmin = useMemo(() => {
    if (!currentUserId) return false;
    return members.some(
      (member) => member.user_id === currentUserId && member.role === "admin",
    );
  }, [currentUserId, members]);

  const refresh = useCallback(async () => {
    if (!groupId || !currentUserId) {
      setGroup(null);
      setMembers([]);
      setAvailableUsers([]);
      setLoading(false);
      return;
    }

    try {
      setLoading(true);
      setError(null);

      const { data: groupData, error: groupError } = await supabase
        .from("group_chats")
        .select("id, name, avatar_url, created_by")
        .eq("id", groupId)
        .single();
      if (groupError) throw groupError;

      const { data: memberData, error: memberError } = await supabase
        .from("group_chat_members")
        .select("id, user_id, role, profiles(id, name, username, email, avatar_url)")
        .eq("group_id", groupId);
      if (memberError) throw memberError;

      const formattedMembers: T_GROUP_MEMBER[] = (memberData || []).map(
        (row: any) => ({
          id: row.id,
          user_id: row.user_id,
          role: row.role,
          profile: Array.isArray(row.profiles) ? row.profiles[0] : row.profiles,
        }),
      );

      const memberUserIds = new Set(formattedMembers.map((item) => item.user_id));

      const { data: profileData, error: profileError } = await supabase
        .from("profiles")
        .select("id, name, username, email, avatar_url")
        .neq("id", currentUserId)
        .order("name");
      if (profileError) throw profileError;

      const filteredUsers = (profileData || []).filter(
        (user: any) => !memberUserIds.has(user.id),
      );

      setGroup(groupData as T_GROUP_DETAIL);
      setMembers(formattedMembers);
      setAvailableUsers(filteredUsers as T_GROUP_USER[]);
    } catch (e: any) {
      setError(
        typeof e?.message === "string" ? e.message : "Failed to load group details",
      );
    } finally {
      setLoading(false);
    }
  }, [currentUserId, groupId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const assertAdmin = useCallback(() => {
    if (!isAdmin) throw new Error("Only admins can modify group settings.");
  }, [isAdmin]);

  const addMember = useCallback(
    async (userId: string) => {
      assertAdmin();
      if (!groupId) return;
      try {
        setSaving(true);
        const { error } = await supabase.from("group_chat_members").insert({
          group_id: groupId,
          user_id: userId,
          role: "member",
        });
        if (error) throw error;
        await refresh();
      } finally {
        setSaving(false);
      }
    },
    [assertAdmin, groupId, refresh],
  );

  const removeMember = useCallback(
    async (userId: string) => {
      assertAdmin();
      if (!groupId) return;
      try {
        setSaving(true);
        const { error } = await supabase
          .from("group_chat_members")
          .delete()
          .eq("group_id", groupId)
          .eq("user_id", userId);
        if (error) throw error;
        await refresh();
      } finally {
        setSaving(false);
      }
    },
    [assertAdmin, groupId, refresh],
  );

  const makeAdmin = useCallback(
    async (userId: string) => {
      assertAdmin();
      if (!groupId) return;
      try {
        setSaving(true);
        const { data, error } = await supabase
          .from("group_chat_members")
          .update({ role: "admin" })
          .eq("group_id", groupId)
          .eq("user_id", userId)
          .select("id, role")
          .maybeSingle();
        if (error) throw error;
        if (!data || data.role !== "admin") {
          throw new Error("Could not promote member.");
        }
        await refresh();
      } finally {
        setSaving(false);
      }
    },
    [assertAdmin, groupId, refresh],
  );

  const removeAdmin = useCallback(
    async (userId: string) => {
      assertAdmin();
      if (!groupId) return;
      const adminCount = members.filter((m) => m.role === "admin").length;
      if (adminCount <= 1) {
        throw new Error("There must be at least one admin in the group.");
      }
      try {
        setSaving(true);
        const { data, error } = await supabase
          .from("group_chat_members")
          .update({ role: "member" })
          .eq("group_id", groupId)
          .eq("user_id", userId)
          .select("id, role")
          .maybeSingle();
        if (error) throw error;
        if (!data || data.role !== "member") {
          throw new Error("Could not revoke admin.");
        }
        await refresh();
      } finally {
        setSaving(false);
      }
    },
    [assertAdmin, groupId, members, refresh],
  );

  const leaveGroup = useCallback(async () => {
    if (!groupId || !currentUserId) return;
    try {
      setSaving(true);
      const { data, error } = await supabase
        .from("group_chat_members")
        .delete()
        .eq("group_id", groupId)
        .eq("user_id", currentUserId)
        .select("id")
        .maybeSingle();
      if (error) throw error;
      if (!data) {
        throw new Error("Could not leave group.");
      }
    } finally {
      setSaving(false);
    }
  }, [currentUserId, groupId]);

  const deleteGroup = useCallback(async () => {
    assertAdmin();
    if (!groupId) return;
    try {
      setSaving(true);
      const { error } = await supabase.from("group_chats").delete().eq("id", groupId);
      if (error) throw error;
    } finally {
      setSaving(false);
    }
  }, [assertAdmin, groupId]);

  const updateGroupName = useCallback(
    async (name: string) => {
      assertAdmin();
      if (!groupId) return;
      const trimmed = name.trim();
      if (!trimmed) {
        throw new Error("Group name cannot be empty.");
      }
      try {
        setSaving(true);
        const { error } = await supabase
          .from("group_chats")
          .update({ name: trimmed })
          .eq("id", groupId);
        if (error) throw error;
        await refresh();
      } finally {
        setSaving(false);
      }
    },
    [assertAdmin, groupId, refresh],
  );

  const updateGroupAvatarFromUri = useCallback(
    async (uri: string) => {
      assertAdmin();
      if (!groupId || !currentUserId) return;

      const fileExt = uri.split(".").pop()?.toLowerCase() || "jpg";
      // Must match storage policy: first folder = auth.uid() (see 058_storage_avatars_bucket.sql)
      const filePath = `${currentUserId}/groups/${groupId}/avatar.${fileExt}`;

      try {
        setSaving(true);
        const response = await fetch(uri);
        const blob = await response.blob();
        const arrayBuffer = await new Response(blob).arrayBuffer();

        const { error: uploadError } = await supabase.storage
          .from("avatars")
          .upload(filePath, arrayBuffer, {
            contentType: `image/${fileExt}`,
            upsert: true,
          });
        if (uploadError) throw uploadError;

        const { error: updateError } = await supabase
          .from("group_chats")
          .update({ avatar_url: filePath })
          .eq("id", groupId);
        if (updateError) throw updateError;

        await refresh();
      } finally {
        setSaving(false);
      }
    },
    [assertAdmin, currentUserId, groupId, refresh],
  );

  return {
    group,
    members,
    availableUsers,
    isAdmin,
    loading,
    saving,
    error,
    refresh,
    addMember,
    removeMember,
    makeAdmin,
    removeAdmin,
    updateGroupName,
    updateGroupAvatarFromUri,
    leaveGroup,
    deleteGroup,
  };
};

