import React from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import GooglePlacesTextInput from 'react-native-google-places-textinput';

export type ParsedAddress = {
  formattedAddress: string;
  latitude: number | null;
  longitude: number | null;
};

type GoogleAddressInputProps = {
  value: string;
  onChangeText: (text: string) => void;
  onParsedAddress: (parsed: ParsedAddress) => void;
  placeholder?: string;
  errorText?: string;
};

function normalizeLatLng(value: any): number | null {
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  const asNumber = typeof value === 'string' ? Number(value) : NaN;
  return Number.isFinite(asNumber) ? asNumber : null;
}

function parseAddressFromPlace(place: any): ParsedAddress {
  const details = place?.details ?? {};

  const structuredMainText = place?.structuredFormat?.mainText?.text;
  const structuredSecondaryText = place?.structuredFormat?.secondaryText?.text;
  const formattedFromPrediction = structuredSecondaryText
    ? `${structuredMainText}, ${structuredSecondaryText}`
    : structuredMainText;

  const formattedAddress: string =
    details?.formattedAddress ??
    place?.formattedAddress ??
    place?.description ??
    formattedFromPrediction ??
    '';

  const location =
    details?.location ??
    details?.geometry?.location ??
    null;

  const latitude = normalizeLatLng(location?.lat ?? location?.latitude);
  const longitude = normalizeLatLng(location?.lng ?? location?.longitude);

  return {
    formattedAddress,
    latitude,
    longitude,
  };
}

export default function GoogleAddressInput({
  value,
  onChangeText,
  onParsedAddress,
  placeholder = 'Search for address',
  errorText,
}: GoogleAddressInputProps) {
  const apiKey = process.env.EXPO_PUBLIC_BC_GCP_KEY as string | undefined;

  // Fallback for misconfiguration (avoids crashing if env var is missing in dev).
  if (!apiKey) {
    return (
      <View style={styles.container}>
        <TextInput
          style={styles.fallbackInput}
          placeholder={placeholder}
          placeholderTextColor="#9ca3af"
          value={value}
          onChangeText={onChangeText}
          autoCapitalize="words"
        />
        {errorText ? <Text style={styles.errorText}>{errorText}</Text> : null}
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <GooglePlacesTextInput
        apiKey={apiKey}
        value={value}
        placeHolderText={placeholder}
        onTextChange={onChangeText}
        onPlaceSelect={(place) => {
          const parsed = parseAddressFromPlace(place);
          onParsedAddress(parsed);
        }}
        // Fetching details lets us populate lat/lng.
        fetchDetails={true}
        // Let the library use its default field mask.
        // (Overrides here can cause "invalid argument" if field mask names don't match
        // the exact API requirements.)
        detailsFields={[]}
        // UX: keep the suggestions list from competing with the surrounding ScrollView.
        // Disable scroll so the suggestions container expands to max 3 rows.
        scrollEnabled={false}
        nestedScrollEnabled={false}
        hideOnKeyboardDismiss={true}
        // Match the modal input styling.
        style={{
          container: { width: '100%', marginHorizontal: 0 },
          input: {
            height: 48,
            fontSize: 16,
            color: '#111827',
            paddingVertical: 12,
          },
          inputContainer: {
            borderWidth: 1,
            borderColor: '#d1d5db',
            borderRadius: 8,
            backgroundColor: '#fff',
          },
          suggestionsContainer: {
            backgroundColor: '#ffffff',
            // FlatList row height can vary slightly by platform/text wrapping,
            // so we cap the dropdown height to ~3 suggestion rows.
            maxHeight: 120,
          },
          suggestionItem: {
            padding: 10,
          },
          placeholder: {
            color: '#9ca3af',
          },
        }}
      />
      {errorText ? <Text style={styles.errorText}>{errorText}</Text> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    width: '100%',
  },
  fallbackInput: {
    borderWidth: 1,
    borderColor: '#d1d5db',
    borderRadius: 8,
    padding: 12,
    fontSize: 16,
    color: '#111827',
    backgroundColor: '#fff',
  },
  errorText: {
    marginTop: 8,
    color: '#dc2626',
    fontSize: 13,
    fontWeight: '600',
  },
});

