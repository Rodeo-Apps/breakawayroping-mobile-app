import { useState } from 'react';
import { Alert } from 'react-native';
import { supabase } from '../lib/supabase';
import { useAuth } from '../contexts/AuthContext';

export function useMarketplacePayment() {
  const { profile } = useAuth();
  const [processing, setProcessing] = useState(false);

  const initiatePayment = async (listingId: string, sellerId: string, amountCents: number) => {
    if (!profile?.id) return null;
    setProcessing(true);

    try {
      const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
      const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

      const response = await fetch(
        `${supabaseUrl}/functions/v1/create-marketplace-payment`,
        {
          method: 'POST',
          headers: {
            'Authorization': `Bearer ${supabaseKey}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            listingId,
            buyerId: profile.id,
            sellerId,
            amountCents,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok) throw new Error(data.error || 'Payment failed');

      const { error } = await supabase.from('marketplace_payments').insert({
        listing_id: listingId,
        buyer_id: profile.id,
        seller_id: sellerId,
        amount_cents: amountCents,
        platform_fee_cents: Math.round(amountCents * 0.05),
        stripe_payment_intent_id: data.paymentIntentId || null,
        payment_status: 'processing',
      });

      if (error) throw error;

      return data;
    } catch (error: any) {
      Alert.alert('Payment Error', error.message || 'Failed to process payment');
      return null;
    } finally {
      setProcessing(false);
    }
  };

  return { initiatePayment, processing };
}
