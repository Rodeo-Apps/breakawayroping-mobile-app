import React from "react";
import { Controller } from "react-hook-form";
import { T_INPUT_CONTROLLER } from "./types";

const InputController: React.FC<T_INPUT_CONTROLLER> = ({
  control,
  name,
  renderInput,
}) => {
  return <Controller control={control} name={name} render={renderInput} />;
};

export default InputController;
