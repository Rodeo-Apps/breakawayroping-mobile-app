export type ExpandableTextProps = {
  text: string;
  /** Number of lines to show when collapsed. */
  collapsedLines?: number;
  /** Label shown when collapsed and text overflows. */
  showMoreLabel?: string;
  /** Label shown when expanded. */
  showLessLabel?: string;
  className?: string;
};

