import { useTranslation } from 'react-i18next';
import { useAuth } from '../lib/auth';
import { LanguageSwitch, Logo } from '../components/Layout';
import { Button } from '../components/ui';

export function Landing() {
  const { t } = useTranslation();
  const { login, register } = useAuth();
  const features = [
    [t('landing.f1'), t('landing.f1d')],
    [t('landing.f2'), t('landing.f2d')],
    [t('landing.f3'), t('landing.f3d')]
  ];
  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-6xl items-center justify-between px-4 py-4">
        <Logo />
        <div className="flex items-center gap-2">
          <LanguageSwitch />
          <Button variant="ghost" onClick={login}>
            {t('landing.login')}
          </Button>
        </div>
      </header>
      <main className="mx-auto max-w-6xl px-4">
        <section className="py-16 sm:py-24">
          <p className="mb-4 font-medium text-red-700">{t('app.tagline')}</p>
          <h1 className="max-w-3xl text-4xl font-bold tracking-tight sm:text-5xl">{t('landing.title')}</h1>
          <p className="mt-6 max-w-2xl text-lg text-stone-600">{t('landing.subtitle')}</p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button onClick={register}>{t('landing.register')}</Button>
            <Button variant="secondary" onClick={login}>
              {t('landing.login')}
            </Button>
          </div>
        </section>
        <section className="grid gap-4 pb-16 sm:grid-cols-3">
          {features.map(([title, text]) => (
            <div key={title} className="rounded-xl border border-stone-200 bg-white p-5">
              <h2 className="font-semibold">{title}</h2>
              <p className="mt-2 text-sm text-stone-600">{text}</p>
            </div>
          ))}
        </section>
      </main>
    </div>
  );
}
