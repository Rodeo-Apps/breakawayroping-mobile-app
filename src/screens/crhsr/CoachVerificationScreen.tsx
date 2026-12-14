import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";
import { Button, Input, ScreenWrapper } from "@/components";
import { Typography } from "@/utils/typography";
import { showAlert } from "@/utils/toast";
import {
  startCoachVerification,
  confirmCoachVerification,
} from "@/services/supabase/crhsr";

type Step = "email" | "code";

const CoachVerificationScreen = () => {
  const primary = useCSSVariable("--color-primary") as string;
  const params = useLocalSearchParams<{ schoolId?: string; schoolName?: string }>();
  const schoolId = typeof params.schoolId === "string" ? params.schoolId : "";
  const schoolName =
    typeof params.schoolName === "string" ? params.schoolName : "this school";

  const [step, setStep] = useState<Step>("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [requestId, setRequestId] = useState<string | null>(null);
  const [emailed, setEmailed] = useState(true);
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const onSendCode = async () => {
    if (!schoolId) {
      showAlert("Missing school. Please go back and try again.", "error");
      return;
    }
    if (!email.trim()) {
      showAlert("Please enter your school email", "warning");
      return;
    }
    setSending(true);
    try {
      const result = await startCoachVerification({
        schoolId,
        email: email.trim(),
        role: "coach",
        schoolName,
      });
      setRequestId(result.requestId);
      setEmailed(result.emailed);
      setStep("code");
      if (result.emailed) {
        showAlert("Verification code sent to your email", "success");
      } else {
        showAlert(
          "Request created, but email delivery isn't configured yet. Ask your admin to check the code.",
          "warning",
        );
      }
    } catch (e: any) {
      showAlert(e?.message || "Failed to send verification code", "error");
    } finally {
      setSending(false);
    }
  };

  const onConfirm = async () => {
    if (!requestId) {
      showAlert("Please request a new code", "warning");
      setStep("email");
      return;
    }
    if (code.trim().length !== 6) {
      showAlert("Enter the 6-digit code", "warning");
      return;
    }
    setConfirming(true);
    try {
      const ok = await confirmCoachVerification(requestId, code.trim());
      if (ok) {
        showAlert("You're verified! 🎉", "success");
        router.replace(`/crhsr/${schoolId}`);
      } else {
        showAlert("That code is incorrect. Please try again.", "error");
      }
    } catch (e: any) {
      // Expired / too many attempts surface as thrown errors.
      showAlert(
        e?.message ||
          "This code has expired or too many attempts were made. Request a new code.",
        "error",
      );
      setStep("email");
      setCode("");
      setRequestId(null);
    } finally {
      setConfirming(false);
    }
  };

  return (
    <ScreenWrapper>
      {/* Header */}
      <View className="flex-row items-center justify-between px-5 pt-2 pb-3">
        <Pressable onPress={() => router.back()} hitSlop={10}>
          <Ionicons name="chevron-back" size={26} color="#000" />
        </Pressable>
        <Typography.Heading3 className="text-primaryText">
          Verify Coach
        </Typography.Heading3>
        <View style={{ width: 26 }} />
      </View>

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          className="flex-1 px-5"
          contentContainerClassName="pb-10 gap-y-5"
          keyboardShouldPersistTaps="handled"
        >
          <View className="items-center pt-4 gap-y-3">
            <View
              className="w-16 h-16 rounded-3xl items-center justify-center"
              style={{ backgroundColor: `${primary}22` }}
            >
              <Ionicons
                name={step === "email" ? "mail" : "shield-checkmark"}
                size={32}
                color={primary}
              />
            </View>
            <Typography.SubHeading1
              className="text-primaryText text-center"
              textProps={{ numberOfLines: 2 }}
            >
              {schoolName}
            </Typography.SubHeading1>
          </View>

          {step === "email" ? (
            <>
              <Typography.Body2 className="text-secondaryText text-center">
                Enter your school email to confirm you&apos;re a coach here. We&apos;ll send
                you a 6-digit verification code.
              </Typography.Body2>
              <Input
                label="School email"
                placeholder="coach@school.edu"
                value={email}
                onChangeText={setEmail}
                inputProps={{
                  autoCapitalize: "none",
                  keyboardType: "email-address",
                  autoFocus: true,
                }}
              />
              <Button title="Send code" onPress={onSendCode} loading={sending} />
            </>
          ) : (
            <>
              <Typography.Body2 className="text-secondaryText text-center">
                {emailed
                  ? `We sent a 6-digit code to ${email}. Enter it below to finish verifying.`
                  : "Email delivery isn't configured. Enter the 6-digit code your admin shares with you."}
              </Typography.Body2>
              <Input
                label="Verification code"
                placeholder="123456"
                value={code}
                onChangeText={(t) => setCode(t.replace(/[^0-9]/g, "").slice(0, 6))}
                inputProps={{ keyboardType: "number-pad", autoFocus: true, maxLength: 6 }}
              />
              <Button
                title="Verify"
                onPress={onConfirm}
                loading={confirming}
              />
              <Button
                title="Use a different email"
                variant="outlined"
                onPress={() => {
                  setStep("email");
                  setCode("");
                  setRequestId(null);
                }}
              />
            </>
          )}
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenWrapper>
  );
};

export default CoachVerificationScreen;
