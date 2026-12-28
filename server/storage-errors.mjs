export function isStorageQuotaError(error) {
  return error?.code === 8000 && /space quota|writes are blocked|storage quota/i.test(error.message || '');
}

export function storageErrorResponse(error) {
  if (!isStorageQuotaError(error)) return null;
  return 'فضای MongoDB Atlas پر است و نوشتن مسدود شده. پس از آزادسازی فضا یا افزایش ظرفیت، ادامه را بزنید.';
}
