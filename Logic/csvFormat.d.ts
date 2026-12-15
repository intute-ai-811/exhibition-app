export function escapeCSVCell(value: unknown): string;
export function rowToCSV<T>(row: T, columns: (keyof T)[]): string;
