export type ReviewField = 'name' | 'company_name' | 'contact';
export type CardFields = {
  name: string | null;
  designation: string | null;
  company_name: string | null;
  phone_primary: string | null;
  phone_secondary: string | null;
  email_primary: string | null;
  email_secondary: string | null;
  company_website: string | null;
  personal_website: string | null;
  raw_ocr: string;
  review_fields: ReviewField[];
};
export function extractCardFields(rawText: string): CardFields;
export function assessScan(rawText: string, fields?: CardFields): 'empty' | 'limited' | 'readable';
