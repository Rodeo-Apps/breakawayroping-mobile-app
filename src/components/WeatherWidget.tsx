import React, { useCallback, useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAuth } from '../contexts/AuthContext';
import { useFocusEffect } from "expo-router";
import {
  getUserLocation,
  fetchCurrentWeather,
  getWeatherIconName,
  generateHorseCareAlerts
} from '../utils/weatherApi';
import { AppUnits, fetchUserUnits, windUnitLabel } from '../utils/userSettings';

interface WeatherWidgetProps {
  onPress?: () => void;
}

export default function WeatherWidget({ onPress }: WeatherWidgetProps) {
  const { profile } = useAuth();
  const [loading, setLoading] = useState(true);
  const [weatherData, setWeatherData] = useState<any>(null);
  const [alerts, setAlerts] = useState<any[]>([]);
  const [units, setUnits] = useState<AppUnits>('imperial');

  useEffect(() => {
    let isActive = true;

    const run = async () => {
      if (!profile) {
        if (isActive) {
          setWeatherData(null);
          setAlerts([]);
          setLoading(false);
        }
        return;
      }
      await loadWeather(isActive);
    };

    run();

    return () => {
      isActive = false;
    };
  }, [profile]);

  useFocusEffect(
    useCallback(() => {
      if (profile?.id) {
        loadWeather();
      }
    }, [profile?.id])
  );

  const loadWeather = async (isActive = true) => {
    try {
      if (isActive) setLoading(true);
      const location = await getUserLocation();
      const preferredUnits = await fetchUserUnits(profile?.id);
      if (isActive) setUnits(preferredUnits);

      const weather = await fetchCurrentWeather(location, preferredUnits);
      if (isActive) setWeatherData(weather);

      if (
        weather &&
        profile?.weather_preferences?.horse_care_alerts
      ) {
        const careAlerts = generateHorseCareAlerts(
          weather.main.temp,
          preferredUnits,
        );
        if (isActive) setAlerts(careAlerts);
      } else if (isActive) {
        setAlerts([]);
      }
    } catch (error: any) {
      if (error?.message === 'Not authenticated') {
        return;
      }
      console.error('Error loading weather:', error);
    } finally {
      if (isActive) setLoading(false);
    }
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <ActivityIndicator size="small" color="#3b82f6" />
      </View>
    );
  }

  if (!weatherData) {
    return null;
  }

  const temperature = Math.round(weatherData.main.temp);
  const condition = weatherData.weather[0].description
    .split(' ')
    .map((w: string) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
  const icon = getWeatherIconName(weatherData.weather[0].icon);
  const humidity = weatherData.main.humidity;
  const windSpeed = Math.round(weatherData.wind.speed);

  const getAlertColor = (type: string) => {
    switch (type) {
      case 'heat':
        return '#f59e0b';
      case 'cold':
        return '#3b82f6';
      case 'storm':
        return '#ef4444';
      default:
        return '#6b7280';
    }
  };

  const getAlertIcon = (type: string) => {
    switch (type) {
      case 'heat':
        return 'sunny';
      case 'cold':
        return 'snow';
      case 'storm':
        return 'thunderstorm';
      default:
        return 'alert-circle';
    }
  };

  return (
    <TouchableOpacity
      style={styles.container}
      onPress={onPress}
      activeOpacity={0.7}
    >
      <View style={styles.header}>
        <Text style={styles.title}>Weather Conditions</Text>
        <Ionicons name="chevron-forward" size={20} color="#6b7280" />
      </View>

      <View style={styles.currentWeather}>
        <View style={styles.weatherMain}>
          <Ionicons
            name={icon as any}
            size={48}
            color="#3b82f6"
          />
          <View style={styles.tempContainer}>
            <Text style={styles.temperature}>{temperature}°</Text>
            <Text style={styles.condition}>{condition}</Text>
          </View>
        </View>

        <View style={styles.weatherDetails}>
          <View style={styles.detailItem}>
            <Ionicons name="water" size={16} color="#6b7280" />
            <Text style={styles.detailText}>{humidity}%</Text>
          </View>
          <View style={styles.detailItem}>
            <Ionicons name="flag" size={16} color="#6b7280" />
            <Text style={styles.detailText}>
              {windSpeed} {windUnitLabel(units)}
            </Text>
          </View>
        </View>
      </View>

      {alerts.length > 0 && (
        <View style={styles.alertsContainer}>
          {alerts.map((alert, index) => (
            <View
              key={index}
              style={[
                styles.alert,
                { backgroundColor: `${getAlertColor(alert.type)}15` },
              ]}
            >
              <Ionicons
                name={getAlertIcon(alert.type) as any}
                size={16}
                color={getAlertColor(alert.type)}
              />
              <Text
                style={[styles.alertText, { color: getAlertColor(alert.type) }]}
                numberOfLines={2}
              >
                {alert.message}
              </Text>
            </View>
          ))}
        </View>
      )}
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#fff',
    borderRadius: 12,
    padding: 16,
    marginHorizontal: 20,
    marginVertical: 12,
    borderWidth: 1,
    borderColor: '#e5e7eb',
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 18,
    fontWeight: 'bold',
    color: '#111827',
  },
  currentWeather: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  weatherMain: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  tempContainer: {
    gap: 2,
  },
  temperature: {
    fontSize: 32,
    fontWeight: 'bold',
    color: '#111827',
  },
  condition: {
    fontSize: 14,
    color: '#6b7280',
  },
  weatherDetails: {
    gap: 8,
  },
  detailItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  detailText: {
    fontSize: 14,
    color: '#6b7280',
  },
  alertsContainer: {
    gap: 8,
  },
  alert: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 8,
  },
  alertText: {
    flex: 1,
    fontSize: 13,
    fontWeight: '500',
  },
});
