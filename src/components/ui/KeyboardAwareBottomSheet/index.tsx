import React, { type ReactNode } from "react";
import { Modal, Platform, Pressable, View } from "react-native";
import {
  KeyboardAwareScrollView,
  KeyboardAvoidingView,
} from "react-native-keyboard-controller";
import {
  SafeAreaProvider,
  SafeAreaView,
} from "react-native-safe-area-context";
import { useCSSVariable } from "uniwind";
import SheetFormHeader from "../SheetFormHeader";
import type { T_KEYBOARD_AWARE_BOTTOM_SHEET } from "./types";

const SCROLL_PROPS = {
  keyboardDismissMode: "interactive" as const,
  keyboardShouldPersistTaps: "handled" as const,
  automaticallyAdjustKeyboardInsets: true,
  bottomOffset: 24,
  showsVerticalScrollIndicator: false,
};

/**
 * Nested provider is required: RN Modal is a separate native window, so the
 * root SafeAreaProvider insets (especially Android nav bar) are often 0.
 */
export const SheetModalSafeArea = ({
  children,
  className = "flex-1",
  edges = ["bottom"] as ("top" | "bottom" | "left" | "right")[],
}: {
  children: ReactNode;
  className?: string;
  edges?: ("top" | "bottom" | "left" | "right")[];
}) => {
  const backgroundColor = useCSSVariable("--color-background") as string;
  return (
    <SafeAreaProvider>
      <SafeAreaView
        className={className}
        edges={edges}
        style={{ backgroundColor }}
      >
        {children}
      </SafeAreaView>
    </SafeAreaProvider>
  );
};

const SheetBody = ({
  title,
  onClose,
  primaryAction,
  footer,
  scroll,
  compactHeader,
  fillScroll,
  children,
}: Pick<
  T_KEYBOARD_AWARE_BOTTOM_SHEET,
  "title" | "onClose" | "primaryAction" | "footer" | "scroll" | "children"
> & { compactHeader: boolean; fillScroll: boolean }) => (
  <>
    <SheetFormHeader
      title={title}
      onClose={onClose}
      primaryAction={primaryAction}
      compact={compactHeader}
    />
    {scroll === false ? (
      <View
        className="bg-background"
        style={{ flex: fillScroll ? 1 : undefined, flexShrink: 1 }}
      >
        {children}
      </View>
    ) : (
      <View
        className="bg-background"
        style={{ flex: fillScroll ? 1 : undefined, flexShrink: 1 }}
      >
        <KeyboardAwareScrollView
          {...SCROLL_PROPS}
          className={fillScroll ? "flex-1 bg-background" : "bg-background"}
          contentContainerClassName="px-5 py-6 gap-y-4"
        >
          {children}
        </KeyboardAwareScrollView>
      </View>
    )}
    {footer ? (
      <View className="px-5 pb-2 pt-1 bg-background">{footer}</View>
    ) : null}
  </>
);

const KeyboardAwareBottomSheet: React.FC<T_KEYBOARD_AWARE_BOTTOM_SHEET> = ({
  visible,
  onClose,
  title,
  children,
  presentation = "bottom",
  primaryAction,
  footer,
  scroll = true,
}) => {
  const backgroundColor = useCSSVariable("--color-background") as string;

  const body = (
    <SheetBody
      title={title}
      onClose={onClose}
      primaryAction={primaryAction}
      footer={footer}
      scroll={scroll}
      compactHeader={presentation === "bottom"}
      fillScroll={presentation === "page"}
    >
      {children}
    </SheetBody>
  );

  if (presentation === "page") {
    return (
      <Modal
        visible={visible}
        animationType="slide"
        presentationStyle={Platform.OS === "ios" ? "pageSheet" : undefined}
        onRequestClose={onClose}
      >
        <SheetModalSafeArea>{body}</SheetModalSafeArea>
      </Modal>
    );
  }

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={onClose}
    >
      <SafeAreaProvider>
        <View className="flex-1">
          <Pressable
            className="absolute inset-0 bg-black/40"
            onPress={onClose}
            accessibilityLabel="Dismiss"
          />
          <KeyboardAvoidingView
            behavior="padding"
            style={{ flex: 1, justifyContent: "flex-end" }}
            pointerEvents="box-none"
          >
            <SafeAreaView
              edges={["bottom"]}
              className="rounded-t-3xl overflow-hidden"
              style={{ maxHeight: "90%", backgroundColor }}
              pointerEvents="auto"
            >
              <View className="bg-background rounded-t-3xl overflow-hidden">
                {body}
              </View>
            </SafeAreaView>
          </KeyboardAvoidingView>
        </View>
      </SafeAreaProvider>
    </Modal>
  );
};

export default KeyboardAwareBottomSheet;
