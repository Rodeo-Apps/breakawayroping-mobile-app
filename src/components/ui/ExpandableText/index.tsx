import React, { useCallback, useMemo, useState } from "react";
import { Pressable, View } from "react-native";
import { Typography } from "@/utils/typography";
import type { ExpandableTextProps } from "./types";

export default function ExpandableText({
  text,
  collapsedLines = 4,
  showMoreLabel = "Show more",
  showLessLabel = "Show less",
  className,
}: ExpandableTextProps) {
  const [expanded, setExpanded] = useState(false);
  const [hasOverflow, setHasOverflow] = useState(false);
  const [measured, setMeasured] = useState(false);

  const onMeasureTextLayout = useCallback(
    (e: any) => {
      if (measured) return;
      const lineCount = e?.nativeEvent?.lines?.length;
      setHasOverflow(typeof lineCount === "number" && lineCount > collapsedLines);
      setMeasured(true);
    },
    [collapsedLines, measured],
  );

  const label = useMemo(() => {
    if (!hasOverflow) return null;
    return expanded ? showLessLabel : showMoreLabel;
  }, [expanded, hasOverflow, showLessLabel, showMoreLabel]);

  return (
    <View className="gap-y-1">
      {/* Measure full text (unclamped) once to know if it overflows. */}
      {!measured ? (
        <View className="absolute opacity-0" pointerEvents="none">
          <Typography.Body1
            className={className}
            textProps={{ onTextLayout: onMeasureTextLayout }}
          >
            {text}
          </Typography.Body1>
        </View>
      ) : null}

      <Typography.Body1
        className={className}
        textProps={{
          numberOfLines: expanded ? undefined : collapsedLines,
        }}
      >
        {text}
      </Typography.Body1>

      {label ? (
        <Pressable
          onPress={() => setExpanded((v) => !v)}
          accessibilityRole="button"
          accessibilityLabel={label}
          className="self-start active:opacity-70"
        >
          <Typography.Caption1 className="text-primary font-poppins-semibold">
            {label}
          </Typography.Caption1>
        </Pressable>
      ) : null}
    </View>
  );
}

