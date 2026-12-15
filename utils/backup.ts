import RNFS from 'react-native-fs';
import Share from 'react-native-share';
import ReactNativeBlobUtil from 'react-native-blob-util';
import { AppState, Platform } from 'react-native';
import { getAllVisitors, getExhibitions, recordForm, restoreVisitors, RestoreRow } from '../Database/visitorDB';
import { BackupImage, BackupRecord, missingRecords, validateBackup } from '../Logic/backupFormat';
import { removeManagedPhotos } from './visitorFiles';

const DIRECTORY = `${RNFS.DocumentDirectoryPath}/ExhibitionBackups`;
const MAX_BYTES = 40 * 1024 * 1024; // bound memory usage when decoding JSON
const MAX_IMAGE_BYTES = 16 * 1024 * 1024;
const safeName = /^backup_\d+_[a-z0-9]+\.json$/;
export type BackupEntry = { name: string; size: number; date: string };

function pathFor(name: string) {
  if (!safeName.test(name)) throw new Error('Invalid backup name');
  return DIRECTORY + '/' + name;
}
const ensureDir = () => RNFS.mkdir(DIRECTORY, { NSURLIsExcludedFromBackupKey: true });

export async function listBackups(): Promise<BackupEntry[]> {
  await ensureDir();
  const files = await RNFS.readDir(DIRECTORY);
  // A process kill during a backup can leave an unpublished temporary file.
  // Only remove old files matching this app's own temporary naming scheme.
  for (const file of files) {
    const match = /^backup_(\d+)_[a-z0-9]+\.json\.tmp$/.exec(file.name);
    if (file.isFile() && match && Number(match[1]) < Date.now() - 86400000) {
      await RNFS.unlink(file.path).catch(() => {});
    }
  }
  return files.filter(file => file.isFile() && safeName.test(file.name)).map(file => ({
    name: file.name, size: Number(file.size), date: new Date(Number(file.name.split('_')[1])).toISOString(),
  })).sort((a,b) => b.date.localeCompare(a.date));
}

export async function createBackup(includesPhotos: boolean) {
  await ensureDir();
  const [records, exhibitions] = await Promise.all([getAllVisitors(), getExhibitions()]);
  if (!records.length && !exhibitions.length) throw new Error('No saved visitor or exhibition data.');
  let encodedBytes = 0, missingPhotos = 0;
  const image = async (path: string | null): Promise<BackupImage | null> => {
    if (!path || !includesPhotos) return null;
    const file = path.replace(/^file:\/\//, '');
    const exists = await RNFS.exists(file);
    if (!exists) { missingPhotos++; return null; }
    const stat = await RNFS.stat(file);
    if (Number(stat.size) > MAX_IMAGE_BYTES) throw new Error('A photo is too large for a full backup. Use a data-only backup instead.');
    if (encodedBytes + Math.ceil(Number(stat.size) * 4 / 3) > MAX_BYTES) throw new Error('Photo backup is too large. Create a data-only backup instead.');
    const base64 = await RNFS.readFile(file, 'base64');
    encodedBytes += base64.length;
    const extension = /\.(jpg|jpeg|png|heic|heif|webp)$/i.exec(file)?.[1]?.toLowerCase() || 'jpg';
    return { base64, extension };
  };
  const header = { format: 'ExhibitionApp' as const, version: 1 as const, createdAt: new Date().toISOString(),
    exhibitions, includesPhotos };
  validateBackup({ ...header, visitors: [], missingPhotos: 0 });
  const name=`backup_${Date.now()}_${Math.random().toString(36).slice(2) || 'local'}.json`;
  const path=pathFor(name);
  const temporary=path+'.tmp';
  const append = async (chunk: string) => {
    await RNFS.appendFile(temporary, chunk, 'utf8');
    if (Number((await RNFS.stat(temporary)).size)>MAX_BYTES) throw new Error('Backup is too large for safe restore. Use a data-only backup instead.');
  };
  try {
    // Keep at most one visitor's images encoded in memory at a time.
    // A partial file is never exposed as a valid backup.
    await RNFS.writeFile(temporary, JSON.stringify(header).slice(0,-1) + ',"visitors":[', 'utf8');
    let count = 0;
    for (const record of records) {
      const selfie = await image(record.selfiePath);
      const cards: BackupImage[] = [];
      for (const photoPath of record.cardPhotos) { const photo = await image(photoPath); if (photo) cards.push(photo); }
      const visitor: BackupRecord = { recordKey: record.recordKey, createdAt: record.createdAt, updatedAt: record.updatedAt,
        raw_ocr: record.raw_ocr, form: recordForm(record), selfie, cards };
      validateBackup({ ...header, visitors: [visitor], missingPhotos: 0 });
      await append((count ? ',' : '') + JSON.stringify(visitor));
      count++;
    }
    await append('],"missingPhotos":' + missingPhotos + '}');
    await RNFS.moveFile(temporary,path);
    return { name, count, missingPhotos };
  } catch (error) {
    if (await RNFS.exists(temporary)) await RNFS.unlink(temporary);
    throw error;
  }

}
export async function shareBackup(name: string) {
  await Share.open({ url:'file://'+pathFor(name), type:'application/json', filename:name, failOnCancel:false });
}
export async function deleteBackup(name: string) { await RNFS.unlink(pathFor(name)); }
export async function restoreBackup(name: string) {
  const path=pathFor(name);
  if (Number((await RNFS.stat(path)).size)>MAX_BYTES) throw new Error('Backup exceeds safe restore size.');
  const backup=validateBackup(JSON.parse(await RNFS.readFile(path,'utf8')));
  const existing=await getAllVisitors();
  const missing=missingRecords(backup.visitors,existing.map(record=>record.recordKey));
  const restored: RestoreRow[]=[];
  const written:string[]=[];
  const dir=`${RNFS.DocumentDirectoryPath}/RestoredPhotos`;
  await RNFS.mkdir(dir,{NSURLIsExcludedFromBackupKey:true});
  const writeImage=async(image:BackupImage|null)=>{
    if(!image)return null;
    const destination=`${dir}/photo_${Date.now()}_${Math.random().toString(36).slice(2)}.${image.extension}`;
    written.push(destination);
    await RNFS.writeFile(destination,image.base64,'base64');
    return destination;
  };
  try {
    for (const record of missing) {
      const selfiePath=await writeImage(record.selfie);
      const cardPhotos:string[]=[];
      for (const card of record.cards) { const saved=await writeImage(card); if(saved)cardPhotos.push(saved); }
      restored.push({...recordForm(record.form),selfiePath,cardPhotos,raw_ocr:record.raw_ocr,
        recordKey:record.recordKey,createdAt:record.createdAt,updatedAt:record.updatedAt});
    }
    await restoreVisitors(backup.exhibitions,restored);
    return { added:restored.length, skipped:backup.visitors.length-restored.length };
  } catch(error) { await removeManagedPhotos(written); throw error; }
}

// The installed Android picker resolves on selection, but not on dismissal.
// Resolve null after returning to the foreground without a selection. The
// explicit cancel action below also covers devices with unusual lifecycles.
export async function pickBackupFile(cancel: Promise<null>): Promise<string | null> {
  if (Platform.OS !== 'android') throw new Error('External backup import is available on Android only.');
  let timer: ReturnType<typeof setTimeout> | undefined;
  let left = false;
  let resolveDismiss: (value: null) => void = () => {};
  const dismissed = new Promise<null>(resolve => { resolveDismiss = resolve; });
  const subscription = AppState.addEventListener('change', state => {
    if (state !== 'active') left = true;
    else if (left) timer = setTimeout(() => resolveDismiss(null), 2000);
  });
  try {
    const uri = await Promise.race([ReactNativeBlobUtil.android.getContentIntent('*/*'), dismissed, cancel]);
    return typeof uri === 'string' ? uri : null;
  } finally {
    subscription.remove();
    if (timer) clearTimeout(timer);
  }
}

export async function importBackupFile(uri: string): Promise<void> {
  await ensureDir();
  const name = `backup_${Date.now()}_${Math.random().toString(36).slice(2) || 'import'}.json`;
  const destination = pathFor(name);
  const temporary = destination + '.tmp';
  const source = uri.replace(/^file:\/\//, '');
  try {
    // Android document providers may expose only a content stream, not a
    // filesystem path. Check size again after copying when stat is unavailable.
    const original = await RNFS.stat(source).catch(() => null);
    if (original && Number(original.size) > MAX_BYTES) throw new Error('Backup exceeds the 40 MB import limit.');
    await RNFS.copyFile(source, temporary);
    if (Number((await RNFS.stat(temporary)).size)>MAX_BYTES) throw new Error('Backup exceeds the 40 MB import limit.');
    validateBackup(JSON.parse(await RNFS.readFile(temporary,'utf8')));
    await RNFS.moveFile(temporary,destination);
  } finally {
    if (await RNFS.exists(temporary)) await RNFS.unlink(temporary);
  }
}
