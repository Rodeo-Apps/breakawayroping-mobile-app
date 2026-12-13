import { useCallback, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/provider/AuthProvider";

type RedeemPromoCodeResult = {
  success: boolean;
  message: string;
  expiresAt: string | null;
  isLifetime: boolean;
};

export function usePromoCode() {
  const { refreshProfile } = useAuth();
  const [redeeming, setRedeeming] = useState(false);

  const redeemPromoCode = useCallback(
    async (code: string): Promise<RedeemPromoCodeResult> => {
      const trimmed = code.trim();
      if (!trimmed) {
        return {
          success: false,
          message: "Enter a promo code.",
          expiresAt: null,
          isLifetime: false,
        };
      }

      try {
        setRedeeming(true);
        const { data, error } = await supabase.rpc("redeem_promo_code", {
          p_code: trimmed,
        });

        if (error) {
          throw error;
        }

        const row = Array.isArray(data) ? data[0] : data;
        const success = row?.success === true;
        const message =
          typeof row?.message === "string"
            ? row.message
            : success
              ? "Promo code redeemed successfully."
              : "Could not redeem promo code.";

        if (success) {
          await refreshProfile();
        }

        return {
          success,
          message,
          expiresAt:
            typeof row?.expires_at === "string" ? row.expires_at : null,
          isLifetime: row?.is_lifetime === true,
        };
      } catch (error) {
        return {
          success: false,
          message:
            error instanceof Error
              ? error.message
              : "Could not redeem promo code. Please try again.",
          expiresAt: null,
          isLifetime: false,
        };
      } finally {
        setRedeeming(false);
      }
    },
    [refreshProfile],
  );

  return {
    redeemPromoCode,
    redeeming,
  };
}
