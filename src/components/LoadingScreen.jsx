import { useEffect, useState } from 'react';
import { pauseMessage, progressMessage } from '../utils/reportStatus.js';
import { PauseCircle, Loader2, CheckCircle2, Circle } from 'lucide-react';
import { useLanguage } from '../i18n.jsx';

const STEPS = [
  {
    id: 'fetch',
    label: 'دریافت داده‌های اینستاگرام از Apify...',
    duration: 3000,
  },
  { id: 'analyze', label: 'تحلیل اطلاعات رقبا...', duration: 2000 },
  { id: 'ai', label: 'در حال تحلیل داده‌ها...', duration: 4000 },
  { id: 'generate', label: 'تولید گزارش نهایی...', duration: 2000 },
];

export default function LoadingScreen({
  currentStep,
  message,
  error,
  saved, onBack, onResume, language = 'fa',
}) {
  const { t } = useLanguage();
  const [animatedStep, setAnimatedStep] = useState(0);

  useEffect(() => {
    if (currentStep !== undefined) {
      setAnimatedStep(currentStep);
    }
  }, [currentStep]);

  return (
    <div
      className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900 flex items-center justify-center p-8"
      dir={language === 'fa' ? 'rtl' : 'ltr'}>
      <div className="max-w-md w-full">
        {/* Spinner */}
        {!error && (
          <div className="flex justify-center mb-8">
            <div className="relative">
              <div className="w-20 h-20 rounded-full border-4 border-slate-700" />
              <div className="absolute inset-0 w-20 h-20 rounded-full border-4 border-blue-500 border-t-transparent animate-spin" />
              <div className="absolute inset-0 flex items-center justify-center">
                <Loader2
                  size={28}
                  className="text-blue-400 animate-spin"
                  style={{ animationDuration: '1.5s' }}
                />
              </div>
            </div>
          </div>
        )}

        {error ? (
          <section role="status" className="rounded-2xl border border-slate-600 bg-slate-800 p-6 text-center shadow-xl">
            <PauseCircle size={36} className="mx-auto mb-4 text-sky-300" />
            <h2 className="text-xl font-bold text-white">{language === 'fa' ? 'تحلیل فعلاً متوقف شده' : 'Analysis paused'}</h2>
            <p className="my-4 text-sm leading-7 text-slate-200">{pauseMessage(error, language !== 'fa')}</p>
            <p className="mb-5 text-sm text-sky-200">{saved
              ? (language === 'fa' ? 'پیشرفت شما ذخیره شده است. می‌توانید بعداً از آرشیو ادامه دهید.' : 'Progress saved. Resume later from the archive.')
              : (language === 'fa' ? 'ذخیره آخرین تغییرات تأیید نشده است. این صفحه را باز نگه دارید.' : 'Save not confirmed. Keep this page open.')}</p>
            {onResume && <button type="button" onClick={onResume} className="w-full rounded-lg bg-blue-600 px-4 py-3 text-white hover:bg-blue-500">{language === 'fa' ? 'ادامه تحلیل' : 'Resume analysis'}</button>}
            {saved && <button type="button" onClick={onBack} className="mt-3 px-4 py-2 text-slate-200">{language === 'fa' ? 'بازگشت به آرشیو' : 'Back to archive'}</button>}
            <details className="mt-4 text-start text-xs leading-6 text-slate-300">
              <summary className="cursor-pointer">{language === 'fa' ? 'جزئیات فنی' : 'Technical details'}</summary>
              <p dir="auto" className="break-words">{error}</p>
            </details>
          </section>
        ) : (
          <>
            <h2 className="text-white text-2xl font-bold text-center mb-2">
              {t.loading.title}
            </h2>
            <p className="text-slate-400 text-center text-sm mb-8">
              {progressMessage(message) ||
                t.loading.wait}
            </p>

            <p className="text-center text-sm leading-6 text-slate-300 mb-5">{language === 'fa'
              ? 'می‌توانید در تب دیگری کار کنید. برای ادامه خودکار، این تب را باز نگه دارید. اگر آن را بستید، پروژه را از آرشیو باز کنید تا از آخرین مرحله ذخیره‌شده ادامه دهید.'
              : 'Keep this tab open while working elsewhere. If you close it, reopen the project from the archive to resume from the last saved step.'}</p>
            <div className="space-y-4">
              {STEPS.map((step, index) => {
                const isDone = index < animatedStep;
                const isActive = index === animatedStep;
                return (
                  <div
                    key={step.id}
                    className={`flex items-center gap-4 p-4 rounded-xl border transition-all duration-500 ${
                      isDone
                        ? 'bg-green-500/10 border-green-500/30'
                        : isActive
                          ? 'bg-blue-500/10 border-blue-500/40'
                          : 'bg-slate-800/40 border-slate-700/30'
                    }`}>
                    <div className="shrink-0">
                      {isDone ? (
                        <CheckCircle2 size={22} className="text-green-400" />
                      ) : isActive ? (
                        <Loader2
                          size={22}
                          className="text-blue-400 animate-spin"
                        />
                      ) : (
                        <Circle size={22} className="text-slate-600" />
                      )}
                    </div>
                    <span
                      className={`text-sm font-medium ${
                        isDone
                          ? 'text-green-300'
                          : isActive
                            ? 'text-blue-200'
                            : 'text-slate-500'
                      }`}>
                      {step.label}
                    </span>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </div>
    </div>
  );
}
