import * as Location from 'expo-location';
import { supabase } from '../lib/supabase';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const SUPABASE_ANON_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

interface Coordinates {
  latitude: number;
  longitude: number;
}

interface WeatherResponse {
  temp: number;
  feels_like: number;
  humidity: number;
  description: string;
  icon: string;
  wind_speed: number;
  wind_deg: number;
}

interface ForecastDay {
  dt: number;
  temp: {
    min: number;
    max: number;
  };
  weather: Array<{
    description: string;
    icon: string;
  }>;
  pop: number;
}

const DEFAULT_LOCATION = {
  latitude: 32.7555,
  longitude: -97.3308,
};

export async function getUserLocation(): Promise<Coordinates> {
  try {
    const { status } = await Location.requestForegroundPermissionsAsync();

    if (status !== 'granted') {
      return DEFAULT_LOCATION;
    }

    const location = await Location.getCurrentPositionAsync({
      accuracy: Location.Accuracy.Balanced,
    });

    return {
      latitude: location.coords.latitude,
      longitude: location.coords.longitude,
    };
  } catch (error) {
    console.error('Error getting location:', error);
    return DEFAULT_LOCATION;
  }
}

export async function fetchCurrentWeather(
  coordinates: Coordinates,
  units: 'imperial' | 'metric' = 'imperial'
): Promise<any | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    return null;
  }

  try {
    const url = `${SUPABASE_URL}/functions/v1/weather-service?endpoint=current&lat=${coordinates.latitude}&lon=${coordinates.longitude}&units=${units}`;

    const response = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`Weather API error: ${response.status}`);
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error fetching current weather:', error);
    throw error;
  }
}

export async function fetchForecast(
  coordinates: Coordinates,
  units: 'imperial' | 'metric' = 'imperial'
): Promise<any | null> {
  const {
    data: { session },
  } = await supabase.auth.getSession();

  if (!session) {
    return null;
  }

  try {
    const url = `${SUPABASE_URL}/functions/v1/weather-service?endpoint=forecast&lat=${coordinates.latitude}&lon=${coordinates.longitude}&units=${units}`;

    const response = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`Weather API error: ${response.status}`);
    }

    const data = await response.json();
    return data;
  } catch (error) {
    console.error('Error fetching forecast:', error);
    throw error;
  }
}

export function getWeatherIconName(iconCode: string): string {
  const iconMap: { [key: string]: string } = {
    '01d': 'sunny',
    '01n': 'moon',
    '02d': 'partly-sunny',
    '02n': 'cloudy-night',
    '03d': 'cloud',
    '03n': 'cloud',
    '04d': 'cloudy',
    '04n': 'cloudy',
    '09d': 'rainy',
    '09n': 'rainy',
    '10d': 'rainy',
    '10n': 'rainy',
    '11d': 'thunderstorm',
    '11n': 'thunderstorm',
    '13d': 'snow',
    '13n': 'snow',
    '50d': 'cloud',
    '50n': 'cloud',
  };
  return iconMap[iconCode] || 'cloud';
}

export function getWindDirection(degrees: number): string {
  const directions = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  const index = Math.round(degrees / 45) % 8;
  return directions[index];
}

export function generateHorseCareAlerts(temperature: number, units: 'imperial' | 'metric'): Array<{
  type: 'heat' | 'cold' | 'severe';
  severity: 'low' | 'medium' | 'high';
  message: string;
  recommendations: string[];
}> {
  const alerts = [];

  const tempInF = units === 'metric' ? (temperature * 9/5) + 32 : temperature;

  if (tempInF >= 95) {
    alerts.push({
      type: 'heat' as const,
      severity: 'high' as const,
      message: `Extreme heat warning - ${Math.round(temperature)}°${units === 'metric' ? 'C' : 'F'} expected`,
      recommendations: [
        'Provide constant access to fresh, cool water',
        'Ensure shade or shelter from direct sunlight',
        'Avoid exercise during peak heat hours',
        'Watch closely for signs of heat stress',
        'Consider using cooling aids (fans, misters)',
      ],
    });
  } else if (tempInF >= 85) {
    alerts.push({
      type: 'heat' as const,
      severity: 'medium' as const,
      message: `High temperature advisory - ${Math.round(temperature)}°${units === 'metric' ? 'C' : 'F'} expected`,
      recommendations: [
        'Ensure constant access to fresh, cool water',
        'Provide shade or shelter from direct sunlight',
        'Limit exercise during peak heat hours (11am-4pm)',
        'Watch for signs of heat stress',
      ],
    });
  }

  if (tempInF <= 20) {
    alerts.push({
      type: 'cold' as const,
      severity: 'high' as const,
      message: `Extreme cold warning - ${Math.round(temperature)}°${units === 'metric' ? 'C' : 'F'} expected`,
      recommendations: [
        'Provide adequate shelter from wind and precipitation',
        'Ensure water sources are not frozen',
        'Increase feed to maintain body heat',
        'Monitor for signs of frostbite or hypothermia',
        'Consider blanketing if appropriate for your horse',
      ],
    });
  } else if (tempInF <= 32) {
    alerts.push({
      type: 'cold' as const,
      severity: 'medium' as const,
      message: `Cold weather advisory - ${Math.round(temperature)}°${units === 'metric' ? 'C' : 'F'} expected`,
      recommendations: [
        'Provide shelter from wind and precipitation',
        'Check water sources regularly for freezing',
        'Increase feed slightly to maintain body temperature',
        'Monitor horse condition closely',
      ],
    });
  }

  return alerts;
}
