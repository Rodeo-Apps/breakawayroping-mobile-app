export type T_GOOGLE_PLACE_META = {
  placeId: string;
  address: string;
  latitude: number | null;
  longitude: number | null;
};

export type T_GOOGLE_PLACES_INPUT = {
  label?: string;
  placeholder?: string;
  value?: string;
  onChangeValue?: (value: string) => void;
  onSelectPlace?: (place: T_GOOGLE_PLACE_META | null) => void;
  errorText?: string;
  debounceMs?: number;
  minCharsToSearch?: number;
};
