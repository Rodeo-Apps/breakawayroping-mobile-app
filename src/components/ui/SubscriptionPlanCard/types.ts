import type { ProductSubscription } from "react-native-iap";
import type { TrialInfo } from "@/utils/subscriptionProductDisplay";

export type T_SubscriptionPlanCard = {
  product: ProductSubscription;
  loading?: boolean;
  trialInfo?: TrialInfo | null;
  onSubscribe: (sku: string) => void;
};
