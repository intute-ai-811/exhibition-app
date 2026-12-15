export const colors = {
  background: '#F3F6FA',
  surface: '#FFFFFF',
  ink: '#12243A',
  muted: '#52677C',
  border: '#D8E1EB',
  primary: '#1456AC',
  primaryDark: '#103A70',
  primarySoft: '#E8F1FF',
  green: '#087354',
  greenSoft: '#E2F6EC',
  amber: '#985307',
  amberSoft: '#FFF1D9',
  red: '#AB2731',
  redSoft: '#FDE9EC',
};

export const radius = { card: 20, input: 12, pill: 999 };

export function priorityTone(priority: string | null | undefined) {
  if (priority === 'Important') return { fg: colors.red, bg: colors.redSoft, label: 'Important' };
  if (priority === 'Average') return { fg: colors.amber, bg: colors.amberSoft, label: 'Average' };
  if (priority === 'Not Important') return { fg: colors.muted, bg: '#EAF0F5', label: 'Low' };
  return { fg: colors.muted, bg: '#EAF0F5', label: 'Unrated' };
}
