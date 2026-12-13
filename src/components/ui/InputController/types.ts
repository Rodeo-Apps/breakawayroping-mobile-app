import { ControllerFieldState, ControllerRenderProps, FieldValues, UseFormStateReturn } from "react-hook-form";

export type T_INPUT_CONTROLLER = {
    control?: any;
    name: string;
    renderInput: ({ field, fieldState, formState, }: {
        field: ControllerRenderProps<FieldValues, any>;
        fieldState: ControllerFieldState;
        formState: UseFormStateReturn<FieldValues>;
    }) => React.ReactElement
}