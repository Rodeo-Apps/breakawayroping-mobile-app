import React from "react"
import { GestureResponderEvent } from "react-native";

export type T_ROUNDED_BUTTON_ICON = {
    icon: React.ReactNode;
    onPress?: ((event: GestureResponderEvent) => void) | null | undefined
}