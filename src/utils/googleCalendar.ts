import { Linking, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { supabase } from '../lib/supabase';
import * as AuthSession from 'expo-auth-session';
import * as WebBrowser from 'expo-web-browser';

const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const STORAGE_KEY = '@google_calendar_tokens';

interface CalendarTokens {
  access_token: string;
  refresh_token?: string;
  expires_at: number;
}

interface CalendarEvent {
  summary: string;
  description?: string;
  location?: string;
  start: {
    dateTime: string;
    timeZone?: string;
  };
  end: {
    dateTime: string;
    timeZone?: string;
  };
  reminders?: {
    useDefault: boolean;
    overrides?: Array<{
      method: 'email' | 'popup';
      minutes: number;
    }>;
  };
}

export async function isCalendarConnected(): Promise<boolean> {
  try {
    const tokens = await AsyncStorage.getItem(STORAGE_KEY);
    if (!tokens) return false;

    const parsed = JSON.parse(tokens);
    return parsed.access_token && parsed.expires_at > Date.now();
  } catch (error) {
    console.error('Error checking calendar connection:', error);
    return false;
  }
}

export async function connectGoogleCalendar(): Promise<boolean> {
  try {
    const { data: { session } } = await supabase.auth.getSession();

    if (!session) {
      throw new Error('Not authenticated');
    }

    const redirectUri = AuthSession.makeRedirectUri({
      scheme: 'com.barrelracer',
      path: 'oauth',
    });

    const url = `${SUPABASE_URL}/functions/v1/google-calendar-service?action=get-auth-url&redirect_uri=${encodeURIComponent(redirectUri)}`;

    const response = await fetch(url, {
      headers: {
        'Authorization': `Bearer ${session.access_token}`,
        'Content-Type': 'application/json',
      },
    });

    if (!response.ok) {
      throw new Error(`Failed to get auth URL: ${response.status}`);
    }

    const { authUrl } = await response.json();

    const result = await WebBrowser.openAuthSessionAsync(authUrl, redirectUri);

    if (result.type === 'success' && 'url' in result) {
      const code = new URL(result.url).searchParams.get('code');
      if (code) {
        const tokenResponse = await fetch(
          `${SUPABASE_URL}/functions/v1/google-calendar-service?action=exchange-code`,
          {
            method: 'POST',
            headers: {
              'Authorization': `Bearer ${session.access_token}`,
              'Content-Type': 'application/json',
            },
            body: JSON.stringify({
              code,
              redirectUri,
            }),
          }
        );

        if (!tokenResponse.ok) {
          throw new Error('Failed to exchange code for tokens');
        }

        const tokens = await tokenResponse.json();

        const expiresAt = Date.now() + (tokens.expires_in * 1000);

        await AsyncStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            access_token: tokens.access_token,
            refresh_token: tokens.refresh_token,
            expires_at: expiresAt,
          })
        );

        return true;
      }
    }

    return false;
  } catch (error) {
    console.error('Error connecting Google Calendar:', error);
    return false;
  }
}

export async function disconnectGoogleCalendar(): Promise<void> {
  try {
    await AsyncStorage.removeItem(STORAGE_KEY);
  } catch (error) {
    console.error('Error disconnecting calendar:', error);
  }
}

async function getValidAccessToken(): Promise<string | null> {
  try {
    const tokensStr = await AsyncStorage.getItem(STORAGE_KEY);
    if (!tokensStr) return null;

    const tokens: CalendarTokens = JSON.parse(tokensStr);

    if (tokens.expires_at > Date.now() + 60000) {
      return tokens.access_token;
    }

    if (!tokens.refresh_token) {
      return null;
    }

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) return null;

    const response = await fetch(
      `${SUPABASE_URL}/functions/v1/google-calendar-service?action=refresh-token`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          refreshToken: tokens.refresh_token,
        }),
      }
    );

    if (!response.ok) {
      await AsyncStorage.removeItem(STORAGE_KEY);
      return null;
    }

    const newTokens = await response.json();

    const expiresAt = Date.now() + (newTokens.expires_in * 1000);

    await AsyncStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        access_token: newTokens.access_token,
        refresh_token: tokens.refresh_token,
        expires_at: expiresAt,
      })
    );

    return newTokens.access_token;
  } catch (error) {
    console.error('Error getting access token:', error);
    return null;
  }
}

export async function addEventToCalendar(
  title: string,
  startTime: Date,
  endTime: Date,
  options?: {
    description?: string;
    location?: string;
    reminderMinutes?: number;
  }
): Promise<boolean> {
  try {
    const accessToken = await getValidAccessToken();

    if (!accessToken) {
      throw new Error('Not connected to Google Calendar');
    }

    const { data: { session } } = await supabase.auth.getSession();
    if (!session) {
      throw new Error('Not authenticated');
    }

    const event: CalendarEvent = {
      summary: title,
      description: options?.description,
      location: options?.location,
      start: {
        dateTime: startTime.toISOString(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
      end: {
        dateTime: endTime.toISOString(),
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
      reminders: {
        useDefault: false,
        overrides: [
          {
            method: 'popup',
            minutes: options?.reminderMinutes || 60,
          },
        ],
      },
    };

    const response = await fetch(
      `${SUPABASE_URL}/functions/v1/google-calendar-service?action=create-event`,
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${session.access_token}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          accessToken,
          event,
        }),
      }
    );

    if (!response.ok) {
      const error = await response.json();
      console.error('Calendar API error:', error);
      throw new Error('Failed to create calendar event');
    }

    return true;
  } catch (error) {
    console.error('Error adding event to calendar:', error);
    return false;
  }
}

export async function addRodeoEventToCalendar(
  eventName: string,
  startDate: string,
  location?: string
): Promise<boolean> {
  const startTime = new Date(startDate);
  const endTime = new Date(startTime.getTime() + 4 * 60 * 60 * 1000);

  return addEventToCalendar(
    eventName,
    startTime,
    endTime,
    {
      description: 'Barrel Racing Event',
      location,
      reminderMinutes: 1440,
    }
  );
}

export async function addVetAppointmentToCalendar(
  horseName: string,
  appointmentDate: string,
  appointmentType: string,
  notes?: string
): Promise<boolean> {
  const startTime = new Date(appointmentDate);
  const endTime = new Date(startTime.getTime() + 60 * 60 * 1000);

  return addEventToCalendar(
    `Vet Appointment - ${horseName}`,
    startTime,
    endTime,
    {
      description: `${appointmentType}\n\n${notes || ''}`,
      reminderMinutes: 1440,
    }
  );
}

export async function addCoachingSessionToCalendar(
  trainerName: string,
  sessionDate: string,
  location?: string,
  notes?: string
): Promise<boolean> {
  const startTime = new Date(sessionDate);
  const endTime = new Date(startTime.getTime() + 2 * 60 * 60 * 1000);

  return addEventToCalendar(
    `Coaching Session with ${trainerName}`,
    startTime,
    endTime,
    {
      description: notes,
      location,
      reminderMinutes: 180,
    }
  );
}

export async function addTrainingReminderToCalendar(
  horseName: string,
  trainingDate: string,
  trainingType: string
): Promise<boolean> {
  const startTime = new Date(trainingDate);
  const endTime = new Date(startTime.getTime() + 60 * 60 * 1000);

  return addEventToCalendar(
    `Training - ${horseName}`,
    startTime,
    endTime,
    {
      description: `Training Type: ${trainingType}`,
      reminderMinutes: 60,
    }
  );
}

export function openNativeCalendar() {
  const url = Platform.select({
    ios: 'calshow://',
    android: 'content://com.android.calendar/time/',
  });

  if (url) {
    Linking.openURL(url).catch(() => {
      console.log('Could not open calendar app');
    });
  }
}
