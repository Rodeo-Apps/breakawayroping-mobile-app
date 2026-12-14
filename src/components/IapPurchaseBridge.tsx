import React, { useEffect, useRef } from "react";
import { AppState } from "react-native";
import { purchaseErrorListener, purchaseUpdatedListener } from "react-native-iap";
import { useAuth } from "@/contexts/AuthContext";
import {
  hasIapSkuConfiguration,
  isCreditPackProduct,
  processCreditPackPurchase,
  processPremiumPurchaseFromStore,
  reconcilePremiumAfterAuth,
} from "@/services/iapService";

/**
 * Registers global IAP listeners and reconciles entitlements after auth.
 * Must render inside AuthProvider.
 */
const IapPurchaseBridge: React.FC = () => {
  const { user, refreshProfile } = useAuth();
  const userId = user?.id;
  const refreshProfileRef = useRef(refreshProfile);
  useEffect(() => {
    refreshProfileRef.current = refreshProfile;
  });

  useEffect(() => {
    if (!userId || !hasIapSkuConfiguration()) {
      return;
    }

    const sync = () =>
      reconcilePremiumAfterAuth(userId).then(() => {
        void refreshProfileRef.current();
      });

    void sync();

    const appStateSub = AppState.addEventListener("change", (state) => {
      if (state === "active") {
        void sync();
      }
    });

    const purchaseSub = purchaseUpdatedListener((purchase) => {
      void (async () => {
        try {
          if (isCreditPackProduct(purchase.productId)) {
            await processCreditPackPurchase(purchase);
            return;
          }
          await processPremiumPurchaseFromStore(purchase, userId);
          await refreshProfileRef.current();
        } catch (error) {
          console.error("IAP purchase handling failed:", error);
        }
      })();
    });

    const errorSub = purchaseErrorListener((error) => {
      console.warn("IAP purchase error:", error.message, error.code);
    });

    return () => {
      purchaseSub.remove();
      errorSub.remove();
      appStateSub.remove();
    };
  }, [userId]);

  return null;
};

export default IapPurchaseBridge;
