import { GestureResponderEvent } from "react-native";

export type T_BUTTON = {
    title: string;
    variant?: 'primary' | 'secondary' | 'outlined';
    onPress?: ((event: GestureResponderEvent) => void) | null | undefined;
    loading?: boolean;
}