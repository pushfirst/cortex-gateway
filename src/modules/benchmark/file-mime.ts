const MIME_BY_EXTENSION: Record<string, string> = {
  '.pdf': 'application/pdf',
  '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv',
  '.json': 'application/json',
  '.sqlite': 'application/vnd.sqlite3',
  '.sqlite3': 'application/x-sqlite3',
  '.db': 'application/vnd.sqlite3'
};

export function inferBenchmarkFileMimeType(fileName: string, fallback = 'application/octet-stream'): string {
  const lower = fileName.trim().toLowerCase();
  for (const [suffix, mimeType] of Object.entries(MIME_BY_EXTENSION)) {
    if (lower.endsWith(suffix)) {
      return mimeType;
    }
  }
  return fallback;
}

export function normalizeBenchmarkFileMimeType(fileName: string, reportedMimeType?: string | null): string {
  const trimmed = reportedMimeType?.trim();
  if (trimmed && trimmed !== 'application/octet-stream') {
    return trimmed;
  }
  return inferBenchmarkFileMimeType(fileName, 'application/octet-stream');
}
