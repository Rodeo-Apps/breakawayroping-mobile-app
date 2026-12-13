import { useCallback, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";
import type {
  T_SPONSOR_INQUIRY,
  T_SPONSOR_INQUIRY_STATUS,
} from "./athleteSponsorTypes";

export function useSponsorInquiries() {
  const { profile } = useAuth();
  const [inquiries, setInquiries] = useState<T_SPONSOR_INQUIRY[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    if (!profile?.id) {
      setInquiries([]);
      return;
    }
    setLoading(true);
    try {
      const { data, error } = await supabase
        .from("sponsor_inquiries")
        .select("*")
        .eq("athlete_id", profile.id)
        .order("created_at", { ascending: false });
      if (error) throw error;
      setInquiries((data as T_SPONSOR_INQUIRY[]) ?? []);
    } catch (error) {
      console.error("useSponsorInquiries load", error);
      setInquiries([]);
    } finally {
      setLoading(false);
    }
  }, [profile?.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const submitInquiry = useCallback(
    async (input: {
      athleteId: string;
      businessName: string;
      contactName: string;
      contactEmail: string;
      contactPhone?: string;
      message: string;
    }) => {
      if (!profile?.id) throw new Error("Sign in to send an inquiry.");
      const { data, error } = await supabase
        .from("sponsor_inquiries")
        .insert({
          athlete_id: input.athleteId,
          sender_id: profile.id,
          business_name: input.businessName.trim(),
          contact_name: input.contactName.trim(),
          contact_email: input.contactEmail.trim(),
          contact_phone: input.contactPhone?.trim() || null,
          message: input.message.trim(),
          disclaimer_ack: true,
          status: "new",
        })
        .select("id")
        .maybeSingle();
      if (error) throw error;

      if (data?.id) {
        try {
          await supabase.functions.invoke("send-sponsor-inquiry-email", {
            body: { inquiry_id: data.id },
          });
        } catch (emailError) {
          console.warn("sponsor inquiry email skipped", emailError);
        }
      }
    },
    [profile?.id],
  );

  const setStatus = useCallback(
    async (id: string, status: T_SPONSOR_INQUIRY_STATUS) => {
      if (!profile?.id) return;
      const { error } = await supabase
        .from("sponsor_inquiries")
        .update({ status })
        .eq("id", id)
        .eq("athlete_id", profile.id);
      if (error) throw error;
      await load();
    },
    [load, profile?.id],
  );

  return { inquiries, loading, refresh: load, submitInquiry, setStatus };
}
