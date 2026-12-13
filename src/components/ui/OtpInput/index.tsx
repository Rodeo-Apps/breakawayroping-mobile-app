import React, { useRef } from "react";
import { TextInput, View } from "react-native";
import { useCSSVariable } from "uniwind";

type OtpInputProps = {
  value: string;
  onChange: (value: string) => void;
  length?: number;
};

const OtpInput = ({ value, onChange, length = 6 }: OtpInputProps) => {
  const refs = useRef<(TextInput | null)[]>([]);
  const primaryColor = useCSSVariable("--accent-color-primary") as string;
  const primaryText = useCSSVariable("--color-primaryText") as string;
  const bgSecondary = useCSSVariable("--color-background-secondary") as string;

  const digits = Array.from({ length }, (_, i) => value[i] ?? "");

  const handleChange = (text: string, index: number) => {
    const digit = text.replace(/[^0-9]/g, "").slice(-1);
    const next = [...digits];
    next[index] = digit;
    onChange(next.join(""));
    if (digit && index < length - 1) {
      refs.current[index + 1]?.focus();
    }
  };

  const handleKeyPress = (key: string, index: number) => {
    if (key === "Backspace" && !digits[index] && index > 0) {
      const next = [...digits];
      next[index - 1] = "";
      onChange(next.join(""));
      refs.current[index - 1]?.focus();
    }
  };

  return (
    <View className="flex-row justify-center gap-x-3">
      {digits.map((digit, index) => (
        <TextInput
          key={index}
          ref={(ref) => {
            refs.current[index] = ref;
          }}
          value={digit}
          onChangeText={(text) => handleChange(text, index)}
          onKeyPress={({ nativeEvent }) =>
            handleKeyPress(nativeEvent.key, index)
          }
          keyboardType="number-pad"
          maxLength={1}
          cursorColor={primaryColor}
          selectionColor={primaryColor}
          style={{
            width: 48,
            height: 56,
            textAlign: "center",
            fontSize: 22,
            fontFamily: "Poppins-SemiBold",
            color: primaryText,
            backgroundColor: bgSecondary,
            borderRadius: 12,
          }}
        />
      ))}
    </View>
  );
};

export default OtpInput;
