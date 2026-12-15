import RNFS from 'react-native-fs';
import { createBackup, restoreBackup } from '../utils/backup';
import { emptyForm, getAllVisitors, getExhibitions, restoreVisitors } from '../Database/visitorDB';
import { validateBackup } from '../Logic/backupFormat';

const files = new Map<string, string>();
const fs = RNFS as jest.Mocked<typeof RNFS>;
const rows = getAllVisitors as jest.MockedFunction<typeof getAllVisitors>;
const events = getExhibitions as jest.MockedFunction<typeof getExhibitions>;
const photo = '/mock/documents/VisitorCards/photo.jpg';

beforeEach(() => {
  jest.clearAllMocks();
  files.clear();
  files.set(photo,'YWJj');
  fs.exists.mockImplementation(async path => files.has(path));
  fs.stat.mockImplementation(async path => ({ size: files.get(path)?.length || 0 } as RNFS.StatResult));
  fs.readFile.mockImplementation(async path => { if(!files.has(path))throw new Error('Missing file'); return files.get(path)!; });
  fs.writeFile.mockImplementation(async(path,value) => {files.set(path,value);});
  fs.appendFile.mockImplementation(async(path,value) => {files.set(path,(files.get(path)||'')+value);});
  fs.moveFile.mockImplementation(async(from,to) => {files.set(to,files.get(from)!);files.delete(from);});
  fs.unlink.mockImplementation(async path => {files.delete(path);});
  rows.mockResolvedValue([{ ...emptyForm(), name:'Test visitor', email:'test@example.com',
    id:1, recordKey:'a'.repeat(32), createdAt:'2026-01-01', updatedAt:'2026-01-01', raw_ocr:'test',
    exhibitionName:'', cardPhotos:[photo], selfiePath:null }]);
  events.mockResolvedValue([]);
});

test('streams a valid full backup and restores photos for missing records', async () => {
  const backup = await createBackup(true);
  const path = '/mock/documents/ExhibitionBackups/' + backup.name;
  const parsed = validateBackup(JSON.parse(files.get(path)!));
  expect(parsed.visitors[0].cards[0].base64).toBe('YWJj');
  expect(fs.appendFile).toHaveBeenCalled();
  rows.mockResolvedValue([]);
  const restored = await restoreBackup(backup.name);
  expect(restored).toEqual({added:1,skipped:0});
  expect(restoreVisitors).toHaveBeenCalledWith([], [expect.objectContaining({name:'Test visitor',cardPhotos:[expect.stringContaining('/RestoredPhotos/') ]})]);
});

test('an existing record is not overwritten when restoring a backup', async () => {
  const backup = await createBackup(false);
  const restored = await restoreBackup(backup.name);
  expect(restored).toEqual({added:0,skipped:1});
  expect(restoreVisitors).toHaveBeenCalledWith([],[]);
});

test('failed file write does not expose a partial backup', async () => {
  fs.appendFile.mockRejectedValueOnce(new Error('Disk full'));
  await expect(createBackup(true)).rejects.toThrow('Disk full');
  expect([...files.keys()].some(path => path.includes('/ExhibitionBackups/'))).toBe(false);
});
