import React from "react";
import { TextInputProps } from "react-native";

export type T_INPUT = {
    label?: string;
    placeholder?: string;
    value?: string;
    onChangeText?: (text: string) => void;
    isPassword?: boolean;
    icon?: React.ReactNode;
    errorText?: string;
    inputProps?: TextInputProps;
}