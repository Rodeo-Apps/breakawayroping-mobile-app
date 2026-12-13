import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import type {
  T_EMERGENCY_ALERT_ROW,
  T_EMERGENCY_CONTACT_ROW,
} from "./emergencyTypes";

export type T_NEW_EMERGENCY_CONTACT = {
  contact_name: string;
  relationship: string;
  phone_number: string;
  email: string;
  is_primary: boolean;
};

export function useEmergencySafety(userId: string | undefined) {
  const [contacts, setContacts] = useState<T_EMERGENCY_CONTACT_ROW[]>([]);
  const [alerts, setAlerts] = useState<T_EMERGENCY_ALERT_ROW[]>([]);
  const [loading, setLoading] = useState(true);

  const loadContacts = useCallback(async () => {
    if (!userId) {
      setContacts([]);
      return;
    }
    const { data, error } = await supabase
      .from("emergency_contacts")
      .select("*")
      .eq("user_id", userId)
      .order("is_primary", { ascending: false })
      .order("created_at", { ascending: true });

    if (error) throw error;
    setContacts((data as T_EMERGENCY_CONTACT_ROW[]) ?? []);
  }, [userId]);

  const loadAlerts = useCallback(async () => {
    if (!userId) {
      setAlerts([]);
      return;
    }
    const { data, error } = await supabase
      .from("emergency_alerts")
      .select("*")
      .eq("user_id", userId)
      .order("created_at", { ascending: false })
      .limit(25);

    if (error) throw error;
    setAlerts((data as T_EMERGENCY_ALERT_ROW[]) ?? []);
  }, [userId]);

  const refresh = useCallback(async () => {
    if (!userId) {
      setContacts([]);
      setAlerts([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      await Promise.all([loadContacts(), loadAlerts()]);
    } catch (e) {
      console.error("Emergency safety load error:", e);
    } finally {
      setLoading(false);
    }
  }, [userId, loadContacts, loadAlerts]);

  const addContact = useCallback(
    async (payload: T_NEW_EMERGENCY_CONTACT) => {
      if (!userId) throw new Error("Not signed in");
      const { error } = await supabase.from("emergency_contacts").insert({
        user_id: userId,
        contact_name: payload.contact_name.trim(),
        relationship: payload.relationship.trim() || null,
        phone_number: payload.phone_number.trim(),
        email: payload.email.trim() || null,
        is_primary: payload.is_primary,
        contact_type: "emergency",
      });
      if (error) throw error;
      await loadContacts();
    },
    [userId, loadContacts],
  );

  const deleteContact = useCallback(
    async (contactId: string) => {
      const { error } = await supabase
        .from("emergency_contacts")
        .delete()
        .eq("id", contactId);
      if (error) throw error;
      await loadContacts();
    },
    [loadContacts],
  );

  const sendPanicAlert = useCallback(async () => {
    if (!userId) throw new Error("Not signed in");
    const { error } = await supabase.from("emergency_alerts").insert({
      user_id: userId,
      alert_type: "panic_button",
      alert_status: "active",
      location_address: "Location services would determine actual location",
      user_message: "Emergency assistance needed",
    });
    if (error) throw error;
    await loadAlerts();
  }, [userId, loadAlerts]);

  return {
    contacts,
    alerts,
    loading,
    refresh,
    addContact,
    deleteContact,
    sendPanicAlert,
  };
}
