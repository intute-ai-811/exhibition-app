import { ERP_TEST_EXHIBITION_ID } from './config';
import type { ERPExhibition } from './contract';
import type { ERPAccount, ERPReference, ERPMode } from './types';

const normalized = (name: string) => name.trim().replace(/[‐‑‒–—−]/g, '-').replace(/\s+/g, ' ').toLowerCase();
export function testExhibitions(account: ERPAccount, exhibitions: ERPExhibition[]): ERPExhibition[] {
  if (account.company !== 'compage') return [];
  const matching = exhibitions.filter(e => normalized(e.name) === 'test - exhibitionapp integration');
  // Ambiguous names must be resolved by Rahul before any test writes.
  return matching.length === 1 && matching[0].id === ERP_TEST_EXHIBITION_ID ? matching : [];
}
export function restrictTestReference(reference: ERPReference): ERPReference {
  return { ...reference, exhibitions: testExhibitions(reference.account, reference.exhibitions) };
}
export function testVisitorIssue(visitor: {name: string; email: string; whatsapp: string}): string | null {
  if (!/^TEST\s+\S/i.test(visitor.name.trim())) return 'Start the fictional visitor name with TEST, e.g. TEST Visitor 01.';
  if (!/^[^\s@]+@(?:example\.(?:com|net|org)|[a-z0-9.-]+\.invalid)$/i.test(visitor.email.trim())) return 'Use a fictional email at example.com, example.net, example.org or a .invalid domain.';
  if (visitor.whatsapp.trim()) return 'Leave the mobile number empty during the initial test.';
  return null;
}

export function restrictReference(reference: ERPReference, mode: ERPMode): ERPReference {
  if (mode === 'test') return { ...restrictTestReference(reference), mode };
  return { ...reference, mode, exhibitions: reference.exhibitions.filter(e =>
    e.id !== ERP_TEST_EXHIBITION_ID && !/^test(?:[\s_-]|$)/i.test(normalized(e.name))) };
}
