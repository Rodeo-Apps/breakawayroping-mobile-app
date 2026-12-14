import React, { useMemo, useState } from "react";
import { Modal, Pressable, ScrollView, View } from "react-native";
import { Feather } from "@expo/vector-icons";
import { Typography } from "@/utils/typography";
import { useCSSVariable } from "uniwind";
import { T_DROPDOWN } from "./types";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Button from "../SolidButton";

const Dropdown: React.FC<T_DROPDOWN> = ({
  label,
  placeholder = "Select option",
  value,
  onChangeValue,
  options,
  multiSelect = false,
  icon,
  errorText,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const insets = useSafeAreaInsets();
  const placeholderTextColor = useCSSVariable(
    "--color-placeholderText",
  ) as string;
  const successTextColor = useCSSVariable("--color-success") as string;

  const selectedValues = useMemo(() => {
    if (multiSelect) {
      return Array.isArray(value) ? value : [];
    }
    if (typeof value === "string" && value) return [value];
    return [];
  }, [multiSelect, value]);

  const selectedLabel = useMemo(() => {
    if (selectedValues.length === 0) return placeholder;
    const labels = options
      .filter((option) => selectedValues.includes(option.value))
      .map((option) => option.label);
    return labels.join(", ");
  }, [options, placeholder, selectedValues]);

  const onSelect = (selectedValue: string) => {
    if (!onChangeValue) return;

    if (multiSelect) {
      const current = Array.isArray(value) ? value : [];
      const exists = current.includes(selectedValue);
      const next = exists
        ? current.filter((v) => v !== selectedValue)
        : [...current, selectedValue];
      onChangeValue(next);
      return;
    }

    onChangeValue(selectedValue);
    setIsOpen(false);
  };

  return (
    <View className="gap-y-2">
      {label && (
        <Typography.SubHeading2 className="text-primaryText">
          {label}
        </Typography.SubHeading2>
      )}

      <Pressable
        className="flex-row items-center bg-background-secondary rounded-full px-4 gap-x-3 h-14"
        onPress={() => setIsOpen(true)}
      >
        {icon}
        <Typography.SubHeading2
          className={`flex-1 ${selectedValues.length ? "text-primaryText" : "text-placeholderText"}`}
          textProps={{
            numberOfLines: 1,
            ellipsizeMode: "tail",
          }}
        >
          {selectedLabel}
        </Typography.SubHeading2>
        <Feather
          name={isOpen ? "chevron-up" : "chevron-down"}
          size={22}
          color={placeholderTextColor}
        />
      </Pressable>

      <Modal
        visible={isOpen}
        transparent
        animationType="slide"
        onRequestClose={() => setIsOpen(false)}
      >
        <Pressable
          className="flex-1 bg-black/50"
          onPress={() => setIsOpen(false)}
        >
          <View className="flex-1 justify-end">
            <Pressable
              className="bg-background rounded-t-4xl px-5 py-6 gap-y-6 max-h-[70%]"
              style={{ paddingBottom: insets.bottom }}
              onPress={(e) => e.stopPropagation()}
            >
              <Typography.Heading3 className="text-primaryText">
                {label || "Select options"}
              </Typography.Heading3>

              <ScrollView
                className="max-h-72"
                showsVerticalScrollIndicator={false}
              >
                {options.map((option) => {
                  const isSelected = selectedValues.includes(option.value);
                  return (
                    <Pressable
                      key={option.value}
                      className="py-3 flex-row items-center justify-between"
                      onPress={() => onSelect(option.value)}
                    >
                      <Typography.SubHeading2 className="text-primaryText">
                        {option.label}
                      </Typography.SubHeading2>
                      <Feather
                        name={isSelected ? "check-square" : "square"}
                        size={24}
                        color={
                          isSelected ? successTextColor : placeholderTextColor
                        }
                      />
                    </Pressable>
                  );
                })}
              </ScrollView>

              <Button title="Done" onPress={() => setIsOpen(false)} />
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {errorText && (
        <Typography.Body2 className="text-danger">{errorText}</Typography.Body2>
      )}
    </View>
  );
};

export default Dropdown;
