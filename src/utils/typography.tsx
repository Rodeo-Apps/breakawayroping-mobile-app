import { Text, TextProps } from "react-native";

type T_TYPOGRAPHY_PROPS = {
  children: React.ReactNode;
  className?: string;
  textProps?: TextProps;
};

const Heading1 = ({ children, className, textProps }: T_TYPOGRAPHY_PROPS) => {
  return (
    <Text {...textProps} className={`text-4xl font-ubuntu-bold ${className}`}>
      {children}
    </Text>
  );
};

const Heading2 = ({ children, className, textProps }: T_TYPOGRAPHY_PROPS) => {
  return (
    <Text {...textProps} className={`text-2xl font-ubuntu-bold ${className}`}>
      {children}
    </Text>
  );
};

const Heading3 = ({ children, className, textProps }: T_TYPOGRAPHY_PROPS) => {
  return (
    <Text {...textProps} className={`text-xl font-ubuntu-bold ${className}`}>
      {children}
    </Text>
  );
};

const SubHeading1 = ({
  children,
  className,
  textProps,
}: T_TYPOGRAPHY_PROPS) => {
  return (
    <Text {...textProps} className={`text-lg font-poppins-medium ${className}`}>
      {children}
    </Text>
  );
};

const SubHeading2 = ({
  children,
  className,
  textProps,
}: T_TYPOGRAPHY_PROPS) => {
  return (
    <Text
      {...textProps}
      className={`text-base font-poppins-medium ${className}`}
    >
      {children}
    </Text>
  );
};

const Body1 = ({ children, className, textProps }: T_TYPOGRAPHY_PROPS) => {
  return (
    <Text
      {...textProps}
      className={`text-base font-oxygen-regular ${className}`}
    >
      {children}
    </Text>
  );
};

const Body2 = ({ children, className, textProps }: T_TYPOGRAPHY_PROPS) => {
  return (
    <Text {...textProps} className={`text-sm font-oxygen-regular ${className}`}>
      {children}
    </Text>
  );
};

const Caption1 = ({ children, className, textProps }: T_TYPOGRAPHY_PROPS) => {
  return (
    <Text
      {...textProps}
      className={`text-xs uppercase font-oxygen-regular ${className}`}
    >
      {children}
    </Text>
  );
};

export const Typography = {
  Heading1,
  Heading2,
  Heading3,
  SubHeading1,
  SubHeading2,
  Body1,
  Body2,
  Caption1,
};
