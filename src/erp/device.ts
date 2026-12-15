import { NativeModules } from 'react-native';
import RNFS from 'react-native-fs';
import { photoUri, removeFile } from '../../utils/visitorFiles';
import type { EmployeeSession } from './contract';
import type { ERPAccount, ERPQueuedPhoto, ERPMode } from './types';

type StoredSession = { mode?: ERPMode; employee: EmployeeSession; account: ERPAccount | null };
const bridge = NativeModules.ERPDevice as undefined | {
  saveSession(value: string): Promise<void>; readSession(): Promise<string | null>;
  clearSession(): Promise<void>; preparePhoto(path: string): Promise<string>;
};
// Platforms without a native secure bridge keep sessions in RAM only.
let memory: StoredSession | null = null;
export async function saveSession(value: StoredSession) {
  if (bridge) await bridge.saveSession(JSON.stringify(value));
  memory = value;
}
export async function readSession(): Promise<StoredSession | null> {
  if (!bridge) return memory;
  const raw = await bridge.readSession();
  if (!raw) return null;
  const value = JSON.parse(raw) as StoredSession;
  if (!value.employee?.token || typeof value.employee.role !== 'string' || !value.employee.role.trim()) return null;
  return value;
}
export async function clearSession() {
  memory = null;
  if (bridge) await bridge.clearSession();
}
export async function preparePhoto(photo: ERPQueuedPhoto) {
  const path = photo.path.replace(/^file:\/\//, '');
  const prepared = bridge ? await bridge.preparePhoto(path) : path;
  try {
    const bytes = Number((await RNFS.stat(prepared)).size);
    const ext = prepared.split('.').pop()?.toLowerCase();
    const type: 'image/jpeg' | 'image/png' | 'image/webp' | null = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : null;
    if (!type || !Number.isFinite(bytes) || bytes <= 0 || bytes > 10_000_000) throw new Error('Photo file invalid or too large');
    return {
      input: { uri: photoUri(prepared), name: photo.clientPhotoId + '.' + ext, type, bytes, kind: photo.kind, clientPhotoId: photo.clientPhotoId },
      cleanup: () => prepared === path ? Promise.resolve() : removeFile(prepared),
    };
  } catch (error) {
    if (prepared !== path) await removeFile(prepared);
    throw error;
  }
}
