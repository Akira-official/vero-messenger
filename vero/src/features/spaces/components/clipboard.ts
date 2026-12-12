import * as ExpoClipboard from 'expo-clipboard';

export async function setString(text: string): Promise<void> {
  try {
    await ExpoClipboard.setStringAsync(text);
  } catch {
    // clipboard unavailable (e.g. insecure web context) — ignore
  }
}
