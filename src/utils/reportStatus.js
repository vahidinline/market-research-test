export function pauseMessage(reason, english = false) {
  const capacity = /بودجه توکن دقیقه|سقف توکن|PROMPT_BUDGET/.test(reason);
  const quota = /مهلت انتظار سهمیه|429|QUOTA_WAIT_LIMIT/.test(reason);
  if (capacity) return english
    ? 'This step needs more capacity. Review the model limits in settings before resuming.'
    : 'این بخش به ظرفیت بیشتری نیاز دارد. قبل از ادامه، سقف توکن را در تنظیمات مدل بررسی کنید.';
  if (quota) return english
    ? 'The model is still busy. Please resume in a few minutes.'
    : 'ظرفیت مدل هنوز آزاد نشده است. چند دقیقه دیگر ادامه دهید.';
  return english ? 'This step could not finish. You can try it again.'
    : 'این بخش کامل نشد. می‌توانید دوباره از همین مرحله ادامه دهید.';
}

export function progressMessage(message) {
  if (/editorial:/.test(message)) return 'در حال بازبینی متن و هماهنگ‌کردن بخش‌های گزارش…';
  if (/score:/.test(message)) return 'در حال بررسی شواهد و امتیازدهی به کسب‌وکارها…';
  return message;
}
