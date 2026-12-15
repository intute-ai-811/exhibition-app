import type { CardFields } from '../../Logic/Extraction';

export type RootStackParamList = {
  Home: undefined;
  CaptureCard: undefined;
  VisitorDetails: { ocrData?: CardFields; rawOcr?: string; cardPhotos?: string[] } | undefined;
  Visitors: undefined;
  EditVisitor: { id: number };
  Exhibitions: undefined;
  Backups: undefined;
  ERP: undefined;
  ERPPhotos: {id:number};
};
