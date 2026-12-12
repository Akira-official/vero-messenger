/**
 * Landing page for Google sign-in on web and desktop (and a fallback for the
 * vero://auth-callback deep link on phones, where the in-app browser session
 * normally handles it). See src/features/auth/googleAuth.ts.
 */

import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, Text, View } from 'react-native';
import { router } from 'expo-router';
import { useAuthStore } from '../src/features/auth/useAuthStore';
import { isAuthCallbackUrl, takeOAuthReturnPath } from '../src/features/auth/googleAuth';
import { useTheme } from '../src/shared/theme/ThemeProvider';
import { useT } from '../src/shared/i18n';
import { Button } from '../src/shared/ui';

export default function AuthCallback() {
  const { c, type } = useTheme();
  const t = useT();
  const completeOAuth = useAuthStore((s) => s.completeOAuth);
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  useEffect(() => {
    if (started.current) return;
    started.current = true;

    const url = Platform.OS === 'web' && typeof window !== 'undefined' ? window.location.href : '';
    if (!url || !isAuthCallbackUrl(url)) {
      // Phones: the in-app browser session already finished the sign-in.
      const timer = setTimeout(() => router.replace('/'), 400);
      return () => clearTimeout(timer);
    }
    // Never leave tokens in the address bar or browser history.
    try {
      window.history.replaceState(null, '', '/auth-callback');
    } catch {
      // ignore
    }
    void completeOAuth(url).then((result) => {
      if (result.success) router.replace((takeOAuthReturnPath() ?? '/(tabs)/chats') as any);
      else setError(result.error || t('auth.signInFailedBody'));
    });
  }, [completeOAuth, t]);

  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 18, padding: 24, backgroundColor: c.bg }}>
      {error ? (
        <>
          <Text style={[type.title, { textAlign: 'center' }]}>{t('auth.signInFailed')}</Text>
          <Text style={[type.bodyMuted, { textAlign: 'center', maxWidth: 420 }]}>{error}</Text>
          <Button label={t('common.back')} onPress={() => router.replace(isAuthenticated ? '/(tabs)/chats' : '/(auth)/login')} />
        </>
      ) : (
        <>
          <ActivityIndicator color={c.accent} size="large" />
          <Text style={type.bodyMuted}>{t('auth.googleFinishing')}</Text>
        </>
      )}
    </View>
  );
}
