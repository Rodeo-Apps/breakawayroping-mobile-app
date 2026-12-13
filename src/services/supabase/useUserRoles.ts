import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

export type UserRoleOption = {
  id: string;
  key: string;
  label: string;
};

export const useUserRoles = () => {
  const [loadingRoles, setLoadingRoles] = useState(false);
  const [roleOptions, setRoleOptions] = useState<UserRoleOption[]>([]);

  const loadRoleOptions = useCallback(async () => {
    setLoadingRoles(true);
    try {
      const { data, error } = await supabase
        .from("user_role_options")
        .select("id, key, label")
        .eq("is_active", true)
        .order("display_order", { ascending: true });

      if (error) throw error;
      setRoleOptions((data as UserRoleOption[]) || []);
    } catch (error) {
      console.error("Error loading role options:", error);
      setRoleOptions([]);
    } finally {
      setLoadingRoles(false);
    }
  }, []);

  useEffect(() => {
    void loadRoleOptions();
  }, [loadRoleOptions]);

  return {
    loadingRoles,
    roleOptions,
    reloadRoleOptions: loadRoleOptions,
  };
};

