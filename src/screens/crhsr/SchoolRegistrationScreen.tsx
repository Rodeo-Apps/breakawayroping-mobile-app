import React, { useState } from "react";
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, View } from "react-native";
import { router } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import {
  Button,
  Dropdown,
  Input,
  ScreenWrapper,
} from "@/components";
import { Typography } from "@/utils/typography";
import { showAlert } from "@/utils/toast";
import { createSchool, claimSchoolStaff } from "@/services/supabase/crhsr";
import type { SchoolType } from "@/services/supabase/crhsr";

const TYPE_OPTIONS = [
  { label: "College / University", value: "college" },
  { label: "High School", value: "high_school" },
];

const SchoolRegistrationScreen = () => {
  const [name, setName] = useState("");
  const [type, setType] = useState<SchoolType>("college");
  const [state, setState] = useState("");
  const [city, setCity] = useState("");
  const [association, setAssociation] = useState("");
  const [mascot, setMascot] = useState("");
  const [colors, setColors] = useState("");
  const [website, setWebsite] = useState("");
  const [saving, setSaving] = useState(false);

  const onSubmit = async () => {
    if (!name.trim()) {
      showAlert("Please enter the school name", "warning");
      return;
    }
    setSaving(true);
    try {
      const school = await createSchool({
        name: name.trim(),
        type,
        state: state.trim() || null,
        city: city.trim() || null,
        association: association.trim() || null,
        mascot: mascot.trim() || null,
        colors: colors.trim() || null,
        website: website.trim() || null,
      });

      await claimSchoolStaff(school.id, "coach");

      showAlert(
        "School page created. Coach tools unlock when you redeem the sponsor code Rodeo Apps sent you.",
        "success",
      );
      router.replace("/sponsor-code" as never);
    } catch (e: any) {
      showAlert(e?.message || "Failed to create school", "error");
    } finally {
      setSaving(false);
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
          New School Page
        </Typography.Heading3>
        <View style={{ width: 26 }} />
      </View>

      <KeyboardAvoidingView
        className="flex-1"
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          className="flex-1 px-5"
          contentContainerClassName="pb-10 gap-y-4"
          keyboardShouldPersistTaps="handled"
        >
          <Typography.Body2 className="text-secondaryText">
            Create the page for your program. Coach tools and your riders&apos; free
            Premium come from the sponsor code Rodeo Apps sends you.
          </Typography.Body2>

          <Input
            label="School name *"
            placeholder="e.g. West Texas A&M University"
            value={name}
            onChangeText={setName}
          />

          <Dropdown
            label="Type"
            placeholder="Select type"
            value={type}
            onChangeValue={(v) => setType(v as SchoolType)}
            options={TYPE_OPTIONS}
          />

          <View className="flex-row gap-x-3">
            <View className="flex-1">
              <Input
                label="State"
                placeholder="e.g. TX"
                value={state}
                onChangeText={setState}
                inputProps={{ autoCapitalize: "characters", maxLength: 2 }}
              />
            </View>
            <View className="flex-[2]">
              <Input
                label="City"
                placeholder="e.g. Canyon"
                value={city}
                onChangeText={setCity}
              />
            </View>
          </View>

          <Input
            label="Association"
            placeholder="e.g. NIRA, NHSRA"
            value={association}
            onChangeText={setAssociation}
          />

          <Input
            label="Mascot"
            placeholder="e.g. Buffaloes"
            value={mascot}
            onChangeText={setMascot}
          />

          <Input
            label="Team colors"
            placeholder="e.g. Maroon & White"
            value={colors}
            onChangeText={setColors}
          />

          <Input
            label="Website"
            placeholder="https://..."
            value={website}
            onChangeText={setWebsite}
            inputProps={{ autoCapitalize: "none", keyboardType: "url" }}
          />

          <Button
            title="Create school page"
            onPress={onSubmit}
            loading={saving}
          />
        </ScrollView>
      </KeyboardAvoidingView>
    </ScreenWrapper>
  );
};

export default SchoolRegistrationScreen;
