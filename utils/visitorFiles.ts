import RNFS from 'react-native-fs';

export async function removeFile(path: string | null) {
  if (!path) return;
  try {
    if (await RNFS.exists(path)) await RNFS.unlink(path);
  } catch {
    // Best effort cleanup: never mask the original operation.
  }
}

export async function storeSelfie(source: string) {
  const dir = `${RNFS.DocumentDirectoryPath}/VisitorSelfies`;
  await RNFS.mkdir(dir, { NSURLIsExcludedFromBackupKey: true });
  const destination = `${dir}/visitor_${Date.now()}_${Math.random().toString(36).slice(2)}.jpg`;
  try {
    await RNFS.copyFile(source, destination);
    return destination;
  } catch (error) {
    await removeFile(destination);
    throw error;
  }
}

export async function storeCardPhoto(uri: string) {
  const dir = `${RNFS.DocumentDirectoryPath}/VisitorCards`;
  await RNFS.mkdir(dir, { NSURLIsExcludedFromBackupKey: true });
  const extension = /\.(jpg|jpeg|png|heic|heif|webp)(?:$|[?#])/i.exec(uri)?.[1]?.toLowerCase() || 'jpg';
  const destination = `${dir}/card_${Date.now()}_${Math.random().toString(36).slice(2)}.${extension}`;
  try {
    await RNFS.copyFile(uri.replace(/^file:\/\//, ''), destination);
    return destination;
  } catch (error) {
    await removeFile(destination);
    throw error;
  }
}

export function photoUri(path: string) {
  return path.startsWith('file://') || path.startsWith('content://') ? path : 'file://' + path;
}

export async function removeManagedPhotos(paths: (string | null)[]) {
  for (const path of paths) {
    if (!path) continue;
    const local = path.replace(/^file:\/\//, '');
    if (local.includes('/../') || local.includes('/./')) continue;
    if (local.startsWith(`${RNFS.DocumentDirectoryPath}/VisitorCards/`) ||
        local.startsWith(`${RNFS.DocumentDirectoryPath}/VisitorSelfies/`) ||
        local.startsWith(`${RNFS.DocumentDirectoryPath}/RestoredPhotos/`) ||
        (RNFS.PicturesDirectoryPath && local.startsWith(`${RNFS.PicturesDirectoryPath}/VisitorSelfies/`))) {
      await removeFile(local);
    }
  }
}
