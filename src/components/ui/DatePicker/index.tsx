import React, { useMemo, useState } from "react";
import { Modal, Platform, Pressable, View } from "react-native";
import DateTimePicker, {
  DateTimePickerEvent,
} from "@react-native-community/datetimepicker";
import { Feather } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";
import { Typography } from "@/utils/typography";
import { T_DATE_PICKER } from "./types";

const formatDate = (date: Date) => {
  const year = date.getFullYear();
  const month = `${date.getMonth() + 1}`.padStart(2, "0");
  const day = `${date.getDate()}`.padStart(2, "0");
  return `${year}-${month}-${day}`;
};

const parseDate = (value?: string) => {
  if (!value) return new Date();
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? new Date() : parsed;
};

const DatePicker: React.FC<T_DATE_PICKER> = ({
  label,
  placeholder = "Select date",
  value,
  onChangeValue,
  errorText,
  minimumDate,
  maximumDate,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [tempDate, setTempDate] = useState<Date>(parseDate(value));
  const placeholderTextColor = useCSSVariable("--color-placeholderText") as string;

  const displayText = useMemo(() => value || placeholder, [placeholder, value]);

  const handleOpen = () => {
    setTempDate(parseDate(value));
    setIsOpen(true);
  };

  const handleAndroidChange = (event: DateTimePickerEvent, selected?: Date) => {
    if (event.type === "dismissed") {
      setIsOpen(false);
      return;
    }
    if (selected && onChangeValue) {
      onChangeValue(formatDate(selected));
    }
    setIsOpen(false);
  };

  const handleIOSConfirm = () => {
    if (onChangeValue) {
      onChangeValue(formatDate(tempDate));
    }
    setIsOpen(false);
  };

  return (
    <View className="gap-y-2">
      {!!label && (
        <Typography.SubHeading2 className="text-primaryText">
          {label}
        </Typography.SubHeading2>
      )}

      <Pressable
        className="flex-row items-center bg-background-secondary rounded-full px-4 gap-x-3 h-14"
        onPress={handleOpen}
      >
        <Feather name="calendar" size={20} color={placeholderTextColor} />
        <Typography.SubHeading2
          className={`flex-1 ${value ? "text-primaryText" : "text-placeholderText"}`}
        >
          {displayText}
        </Typography.SubHeading2>
      </Pressable>

      {isOpen && Platform.OS === "android" && (
        <DateTimePicker
          value={parseDate(value)}
          mode="date"
          display="default"
          onChange={handleAndroidChange}
          minimumDate={minimumDate}
          maximumDate={maximumDate}
        />
      )}

      <Modal
        visible={isOpen && Platform.OS === "ios"}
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
              className="bg-background rounded-t-4xl px-5 py-6 gap-y-4"
              onPress={(event) => event.stopPropagation()}
            >
              <View className="flex-row items-center justify-between">
                <Pressable onPress={() => setIsOpen(false)}>
                  <Typography.SubHeading2 className="text-secondaryText">
                    Cancel
                  </Typography.SubHeading2>
                </Pressable>
                <Pressable onPress={handleIOSConfirm}>
                  <Typography.SubHeading2 className="text-primary">
                    Done
                  </Typography.SubHeading2>
                </Pressable>
              </View>
              <DateTimePicker
                value={tempDate}
                mode="date"
                display="spinner"
                onChange={(_, selected) => {
                  if (selected) setTempDate(selected);
                }}
                minimumDate={minimumDate}
                maximumDate={maximumDate}
              />
            </Pressable>
          </View>
        </Pressable>
      </Modal>

      {!!errorText && (
        <Typography.Body2 className="text-danger">{errorText}</Typography.Body2>
      )}
    </View>
  );
};

export default DatePicker;
