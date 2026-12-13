import { Linking, Platform } from 'react-native';
import { supabase } from '../lib/supabase';
import * as Location from 'expo-location';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || '';

export interface Coordinates {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_KM = 6371;

function toRadians(deg: number) {
  return (deg * Math.PI) / 180;
}

/**
 * Calculates the great-circle distance between two points on earth.
 * Returns kilometers and meters (Haversine formula).
 */
export function calculateDistanceBetweenCoordinates(
  origin: Coordinates,
  destination: Coordinates
): { distanceKm: number; distanceMeters: number } {
  const lat1 = toRadians(origin.latitude);
  const lon1 = toRadians(origin.longitude);
  const lat2 = toRadians(destination.latitude);
  const lon2 = toRadians(destination.longitude);

  const dLat = lat2 - lat1;
  const dLon = lon2 - lon1;

  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLon / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

  const distanceKm = EARTH_RADIUS_KM * c;
  return { distanceKm, distanceMeters: distanceKm * 1000 };
}

interface DistanceResult {
  distance: {
    text: string;
    value: number;
  };
  duration: {
    text: string;
    value: number;
  };
}

interface DirectionsResult {
  distance: number;
  duration: number;
  steps: Array<{
    instruction: string;
    distance: string;
    duration: string;
  }>;
  polyline: string;
}

export type LocationPermissionStatus = 'granted' | 'denied' | 'unavailable';

export async function getUserCurrentLocation(): Promise<{
  coords: Coordinates | null;
  status: LocationPermissionStatus;
}> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();

    if (status !== 'granted') {
      return { coords: null, status: 'denied' };
    }

    const location = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });

    return {
      coords: {
        latitude: location.coords.latitude,
        longitude: location.coords.longitude,
      },
      status: 'granted',
    };
  } catch (error) {
    console.error('Error getting current location:', error);
    return { coords: null, status: 'unavailable' };
  }
}

export async function calculateDistance(
  origin: string | Coordinates,
  destination: string | Coordinates
): Promise<DistanceResult | null> {
  try {
    const { data: { session } } = await supabase.auth.getSession();

    if (!session) {
      throw new Error('Not authenticated');
    }

    const originStr = typeof origin === 'string'
      ? origin
      : `${origin.latitude},${origin.longitude}`;

    const destStr = typeof destination === 'string'
      ? destination
      : `${destination.latitude},${destination.longitude}`;

    const url = `${SUPABASE_URL}/functions/v1/google-maps-service?service=distance&origins=${encodeURIComponent(originStr)}&destinations=${encodeURIComponent(destStr)}&units=imperial`;

    const response = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`Distance API error: ${response.status}`);
    }

    const data = await response.json();

    if (data.status === 'OK' && data.rows?.[0]?.elements?.[0]?.status === 'OK') {
      return data.rows[0].elements[0];
    }

    return null;
  } catch (error) {
    console.error('Error calculating distance:', error);
    return null;
  }
}

export async function getDirections(
  origin: string | Coordinates,
  destination: string | Coordinates,
  waypoints?: string[]
): Promise<DirectionsResult | null> {
  try {
    const { data: { session } } = await supabase.auth.getSession();

    if (!session) {
      throw new Error('Not authenticated');
    }

    const originStr = typeof origin === 'string'
      ? origin
      : `${origin.latitude},${origin.longitude}`;

    const destStr = typeof destination === 'string'
      ? destination
      : `${destination.latitude},${destination.longitude}`;

    let url = `${SUPABASE_URL}/functions/v1/google-maps-service?service=directions&origin=${encodeURIComponent(originStr)}&destination=${encodeURIComponent(destStr)}`;

    if (waypoints && waypoints.length > 0) {
      url += `&waypoints=${encodeURIComponent(waypoints.join('|'))}`;
    }

    const response = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`Directions API error: ${response.status}`);
    }

    const data = await response.json();

    if (data.status === 'OK' && data.routes?.[0]) {
      const route = data.routes[0];
      const leg = route.legs[0];

      return {
        distance: leg.distance.value,
        duration: leg.duration.value,
        steps: leg.steps.map((step: any) => ({
          instruction: step.html_instructions.replace(/<[^>]*>/g, ''),
          distance: step.distance.text,
          duration: step.duration.text,
        })),
        polyline: route.overview_polyline.points,
      };
    }

    return null;
  } catch (error) {
    console.error('Error getting directions:', error);
    return null;
  }
}

export function openGoogleMapsDirections(
  destination: string | Coordinates,
  origin?: string | Coordinates
) {
  let url = '';

  const destStr = typeof destination === 'string'
    ? destination
    : `${destination.latitude},${destination.longitude}`;

  if (Platform.OS === 'ios') {
    if (origin) {
      const originStr = typeof origin === 'string'
        ? origin
        : `${origin.latitude},${origin.longitude}`;
      url = `maps://maps.apple.com/?saddr=${encodeURIComponent(originStr)}&daddr=${encodeURIComponent(destStr)}`;
    } else {
      url = `maps://maps.apple.com/?daddr=${encodeURIComponent(destStr)}`;
    }
  } else {
    if (origin) {
      const originStr = typeof origin === 'string'
        ? origin
        : `${origin.latitude},${origin.longitude}`;
      url = `https://www.google.com/maps/dir/?api=1&origin=${encodeURIComponent(originStr)}&destination=${encodeURIComponent(destStr)}`;
    } else {
      url = `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destStr)}`;
    }
  }

  Linking.openURL(url).catch(() => {
    const fallbackUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(destStr)}`;
    Linking.openURL(fallbackUrl);
  });
}

export function formatDistance(meters: number): string {
  const miles = meters * 0.000621371;

  if (miles < 1) {
    return `${Math.round(meters * 3.28084)} ft`;
  } else if (miles < 10) {
    return `${miles.toFixed(1)} mi`;
  } else {
    return `${Math.round(miles)} mi`;
  }
}

export function formatDuration(seconds: number): string {
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);

  if (hours === 0) {
    return `${minutes} min`;
  } else if (minutes === 0) {
    return `${hours} hr`;
  } else {
    return `${hours} hr ${minutes} min`;
  }
}

export function getMapUrl(
  latitude: number,
  longitude: number,
  zoom: number = 15
): string {
  return `https://maps.googleapis.com/maps/api/staticmap?center=${latitude},${longitude}&zoom=${zoom}&size=600x300&markers=color:red%7C${latitude},${longitude}&key=YOUR_API_KEY`;
}
