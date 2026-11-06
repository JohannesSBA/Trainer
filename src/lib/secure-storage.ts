// Auth-token storage for Supabase. Uses the iOS Keychain / Android Keystore via
// expo-secure-store; values are chunked because SecureStore warns above ~2 KB.
// On web (dev preview only) falls back to localStorage.
import * as SecureStore from 'expo-secure-store';
import { Platform } from 'react-native';

const CHUNK = 1800;
const key = (k: string) => k.replace(/[^A-Za-z0-9._-]/g, '_');

export const secureStorage = {
  async getItem(k: string): Promise<string | null> {
    if (Platform.OS === 'web') return globalThis.localStorage?.getItem(k) ?? null;
    const count = await SecureStore.getItemAsync(`${key(k)}.n`);
    if (!count) return SecureStore.getItemAsync(key(k));
    const parts: string[] = [];
    for (let i = 0; i < Number(count); i++) parts.push((await SecureStore.getItemAsync(`${key(k)}.${i}`)) ?? '');
    return parts.join('');
  },
  async setItem(k: string, value: string): Promise<void> {
    if (Platform.OS === 'web') return void globalThis.localStorage?.setItem(k, value);
    await this.removeItem(k);
    const n = Math.ceil(value.length / CHUNK);
    for (let i = 0; i < n; i++) await SecureStore.setItemAsync(`${key(k)}.${i}`, value.slice(i * CHUNK, (i + 1) * CHUNK));
    await SecureStore.setItemAsync(`${key(k)}.n`, String(n));
  },
  async removeItem(k: string): Promise<void> {
    if (Platform.OS === 'web') return void globalThis.localStorage?.removeItem(k);
    const count = await SecureStore.getItemAsync(`${key(k)}.n`);
    if (count) for (let i = 0; i < Number(count); i++) await SecureStore.deleteItemAsync(`${key(k)}.${i}`);
    await SecureStore.deleteItemAsync(`${key(k)}.n`);
    await SecureStore.deleteItemAsync(key(k));
  },
};
