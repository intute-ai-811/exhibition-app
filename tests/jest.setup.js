/* eslint-env jest */
// Native bridges cannot run in a Node/Jest process. Mock their boundaries,
// while keeping actual React components and navigation logic under test.
jest.mock('react-native-safe-area-context', () => require('react-native-safe-area-context/jest/mock').default);
jest.mock('react-native-vision-camera', () => {
  const React = require('react');
  const { View } = require('react-native');
  const Camera = React.forwardRef((props, ref) =>
    React.createElement(View, { ...props, ref }),
  );
  Camera.getCameraPermissionStatus = jest.fn(() => 'granted');
  Camera.requestCameraPermission = jest.fn(async () => 'granted');
  return { Camera, useCameraDevice: () => ({ id: 'mock', supportsFocus: true, hasTorch: true }) };
});
jest.mock('@react-native-ml-kit/text-recognition', () => ({
  __esModule: true, default: { recognize: jest.fn(async () => ({ blocks: [] })) },
}));
jest.mock('react-native-image-picker', () => ({ launchImageLibrary: jest.fn(async () => ({ didCancel: true })) }));
jest.mock('react-native-fs', () => ({
  DocumentDirectoryPath: '/mock/documents', CachesDirectoryPath: '/mock/cache',
  mkdir: jest.fn(async () => {}), exists: jest.fn(async () => false),
  readDir: jest.fn(async () => []), unlink: jest.fn(async () => {}),
  copyFile: jest.fn(async () => {}), writeFile: jest.fn(async () => {}), appendFile: jest.fn(async () => {}),
  readFile: jest.fn(async () => ''), moveFile: jest.fn(async () => {}), stat: jest.fn(async () => ({size:0})),
}));
jest.mock('react-native-share', () => ({ __esModule: true, default: { open: jest.fn(async () => ({})) } }));
jest.mock('react-native-blob-util', () => ({ __esModule: true, default: { android: { getContentIntent: jest.fn(async () => null) } } }));
jest.mock('../Database/visitorDB', () => ({
  emptyForm: () => ({ name:'', designation:'', email:'', whatsapp:'', company:'', secondaryEmail:'', secondaryPhone:'', companyWebsite:'', personalWebsite:'', comments:'', visitorCategory:'', leadImportance:'', clientType:'', exhibitionId:'' }),
  getDashboardSnapshot: jest.fn(async () => ({ today: 0, importantToday: 0, total: 0, activeEvent:'', activeName:'', activeCount:0, recent:[] })),
  getAllVisitors: jest.fn(async () => []), getVisitorList: jest.fn(async () => []),
  loadDraft: jest.fn(async () => null), getExhibitions: jest.fn(async () => []), getActiveExhibition: jest.fn(async () => ''),
  saveDraft: jest.fn(async () => {}), insertVisitor: jest.fn(async () => {}),
  findDuplicateVisitor: jest.fn(async () => undefined), clearDraft: jest.fn(async () => {}),
  recordForm: jest.fn(record => { const keys=['name','designation','email','whatsapp','company','secondaryEmail','secondaryPhone','companyWebsite','personalWebsite','comments','visitorCategory','leadImportance','clientType','exhibitionId']; return Object.fromEntries(keys.map(key=>[key,record[key] || ''])); }),
  restoreVisitors: jest.fn(async () => {}),
  readERPRegistration: jest.fn(async () => null),
  readERPReference: jest.fn(async () => null),
  getERPQueue: jest.fn(async () => []),
  setERPDataScope: jest.fn(), cacheERPReference: jest.fn(async()=>{}), selectERPExhibition: jest.fn(),
  clearERPRegistration: jest.fn(async()=>{}), getLocalERPLead: jest.fn(async()=>null),
}));
