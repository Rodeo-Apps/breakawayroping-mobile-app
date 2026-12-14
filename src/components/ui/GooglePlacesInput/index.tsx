import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  TextInput,
  View,
} from "react-native";
import { Feather } from "@expo/vector-icons";
import { useCSSVariable } from "uniwind";
import { Typography } from "@/utils/typography";
import { T_GOOGLE_PLACE_META, T_GOOGLE_PLACES_INPUT } from "./types";
import {
  hasTextInputValue,
  nativeColor,
  NATIVE_PLACEHOLDER_COLOR,
  NATIVE_PRIMARY_TEXT_COLOR,
  textInputFontFamily,
} from "../Input/nativeTextInput";

type T_PLACE_SUGGESTION = {
  place_id: string;
  description: string;
};

type T_GOOGLE_NEW_AUTOCOMPLETE_RESPONSE = {
  suggestions?: {
    placePrediction?: {
      placeId?: string;
      text?: {
        text?: string;
      };
    };
  }[];
};

type T_GOOGLE_PLACE_DETAILS_RESPONSE = {
  id?: string;
  formattedAddress?: string;
  location?: {
    latitude?: number;
    longitude?: number;
  };
};

const GooglePlacesInput: React.FC<T_GOOGLE_PLACES_INPUT> = ({
  label = "Location (Optional)",
  placeholder = "Search location",
  value,
  onChangeValue,
  onSelectPlace,
  errorText,
  debounceMs = 400,
  minCharsToSearch = 2,
}) => {
  const apiKey = process.env.EXPO_PUBLIC_BC_GCP_KEY;
  const placeholderTextColor = nativeColor(
    useCSSVariable("--color-placeholderText"),
    NATIVE_PLACEHOLDER_COLOR,
  );
  const primaryTextColor = nativeColor(
    useCSSVariable("--color-primaryText"),
    NATIVE_PRIMARY_TEXT_COLOR,
  );

  const [query, setQuery] = useState(value || "");
  const [loading, setLoading] = useState(false);
  const [suggestions, setSuggestions] = useState<T_PLACE_SUGGESTION[]>([]);
  const [isFocused, setIsFocused] = useState(false);
  const activeRequestIdRef = useRef(0);

  // Follow the controlled value when the parent changes it (state adjusted
  // during render rather than in an effect).
  const [seenValue, setSeenValue] = useState(value);
  if (seenValue !== value) {
    setSeenValue(value);
    setQuery(value || "");
  }

  useEffect(() => {
    const normalized = query.trim();
    if (!apiKey || !isFocused || normalized.length < minCharsToSearch) {
      // Invalidate any in-flight request; results are hidden via searchActive.
      activeRequestIdRef.current += 1;
      return;
    }

    const requestId = ++activeRequestIdRef.current;
    const timer = setTimeout(async () => {
      try {
        setLoading(true);
        const response = await fetch(
          "https://places.googleapis.com/v1/places:autocomplete",
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Goog-Api-Key": apiKey,
              "X-Goog-FieldMask":
                "suggestions.placePrediction.placeId,suggestions.placePrediction.text.text",
            },
            body: JSON.stringify({
              input: normalized,
            }),
          },
        );
        const data =
          (await response.json()) as T_GOOGLE_NEW_AUTOCOMPLETE_RESPONSE;

        if (activeRequestIdRef.current !== requestId) return;

        if (!response.ok) {
          setSuggestions([]);
          return;
        }

        const parsedSuggestions = (data.suggestions || [])
          .map((item) => {
            const placeId = item.placePrediction?.placeId;
            const text = item.placePrediction?.text?.text;
            if (!placeId || !text) return null;
            return {
              place_id: placeId,
              description: text,
            } as T_PLACE_SUGGESTION;
          })
          .filter(Boolean) as T_PLACE_SUGGESTION[];

        setSuggestions(parsedSuggestions);
      } catch {
        if (activeRequestIdRef.current !== requestId) return;
        setSuggestions([]);
      } finally {
        if (activeRequestIdRef.current === requestId) {
          setLoading(false);
        }
      }
    }, debounceMs);

    return () => clearTimeout(timer);
  }, [apiKey, debounceMs, isFocused, minCharsToSearch, query]);

  const searchActive = !!apiKey && isFocused && query.trim().length >= minCharsToSearch;
  const visibleSuggestions = useMemo(
    () => (searchActive ? suggestions : []),
    [searchActive, suggestions],
  );
  const showSuggestions = isFocused && visibleSuggestions.length > 0;

  const handleChange = (text: string) => {
    setQuery(text);
    if (onChangeValue) onChangeValue(text);
    if (onSelectPlace) onSelectPlace(null);
  };

  const handleSelectSuggestion = async (item: T_PLACE_SUGGESTION) => {
    setQuery(item.description);
    if (onChangeValue) onChangeValue(item.description);
    setSuggestions([]);
    setIsFocused(false);

    if (!apiKey) {
      if (onSelectPlace) {
        onSelectPlace({
          placeId: item.place_id,
          address: item.description,
          latitude: null,
          longitude: null,
        });
      }
      return;
    }

    try {
      const response = await fetch(
        `https://places.googleapis.com/v1/places/${encodeURIComponent(item.place_id)}`,
        {
          method: "GET",
          headers: {
            "X-Goog-Api-Key": apiKey,
            "X-Goog-FieldMask": "id,formattedAddress,location",
          },
        },
      );

      const detailsData =
        (await response.json()) as T_GOOGLE_PLACE_DETAILS_RESPONSE;

      if (!onSelectPlace) return;

      if (!response.ok) {
        onSelectPlace({
          placeId: item.place_id,
          address: item.description,
          latitude: null,
          longitude: null,
        });
        return;
      }

      const placeMeta: T_GOOGLE_PLACE_META = {
        placeId: detailsData.id || item.place_id,
        address: detailsData.formattedAddress || item.description,
        latitude:
          typeof detailsData.location?.latitude === "number"
            ? detailsData.location.latitude
            : null,
        longitude:
          typeof detailsData.location?.longitude === "number"
            ? detailsData.location.longitude
            : null,
      };

      onSelectPlace(placeMeta);
    } catch {
      if (!onSelectPlace) return;
      onSelectPlace({
        placeId: item.place_id,
        address: item.description,
        latitude: null,
        longitude: null,
      });
    }
  };

  return (
    <View className="gap-y-2">
      {!!label && (
        <Typography.SubHeading2 className="text-primaryText">
          {label}
        </Typography.SubHeading2>
      )}

      <View className="bg-background-secondary rounded-3xl px-4 py-3 gap-y-2">
        <View className="flex-row items-center gap-x-3 h-8">
          <Feather name="map-pin" size={20} color={primaryTextColor} />
          <TextInput
            value={query}
            onChangeText={handleChange}
            onFocus={() => setIsFocused(true)}
            onBlur={() => {
              setTimeout(() => setIsFocused(false), 120);
            }}
            placeholder={placeholder}
            placeholderTextColor={placeholderTextColor}
            className="flex-1 text-base"
            style={[
              { color: primaryTextColor, paddingVertical: 0 },
              textInputFontFamily(hasTextInputValue(query), "Poppins-Medium"),
            ]}
            underlineColorAndroid="transparent"
            autoCapitalize="words"
            autoCorrect={false}
            returnKeyType="done"
          />
          {searchActive && loading && (
            <ActivityIndicator size="small" color={placeholderTextColor} />
          )}
        </View>

        {showSuggestions && (
          <View className="bg-background rounded-2xl border border-border overflow-hidden">
            <ScrollView
              keyboardShouldPersistTaps="handled"
              style={{ maxHeight: 220 }}
            >
              {visibleSuggestions.map((item, index) => (
                <Pressable
                  key={item.place_id}
                  className="px-4 py-3"
                  onPress={() => {
                    void handleSelectSuggestion(item);
                  }}
                >
                  <Typography.Body2 className="text-primaryText">
                    {item.description}
                  </Typography.Body2>
                  {index < visibleSuggestions.length - 1 && (
                    <View className="h-px bg-border mt-3" />
                  )}
                </Pressable>
              ))}
            </ScrollView>
          </View>
        )}
      </View>

      {!apiKey && (
        <Typography.Body2 className="text-warning">
          Google Places key missing. Enter location manually.
        </Typography.Body2>
      )}

      {!!errorText && (
        <Typography.Body2 className="text-danger">{errorText}</Typography.Body2>
      )}
    </View>
  );
};

export default GooglePlacesInput;
