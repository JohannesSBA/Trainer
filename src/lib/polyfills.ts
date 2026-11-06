// Hermes lacks crypto.randomUUID; expo-crypto provides a secure implementation.
import * as Crypto from 'expo-crypto';

const g = globalThis as { crypto?: { randomUUID?: () => string } };
if (!g.crypto) g.crypto = {};
if (!g.crypto.randomUUID) g.crypto.randomUUID = () => Crypto.randomUUID();
