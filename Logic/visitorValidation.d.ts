export type Contact = { email: string; whatsapp: string; secondaryEmail?: string; secondaryPhone?: string };
export function normalizeEmail(value: string): string;
export function normalizePhone(value: string): string;
export function validateVisitor(form: Contact & { name: string }): string | null;
export function matchesContact(a: Contact, b: Contact): boolean;
