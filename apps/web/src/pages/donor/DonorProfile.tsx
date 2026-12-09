import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { api, Donor } from '../../lib/api';
import { useAsync } from '../../lib/useAsync';
import { Button, Card, ErrorBox, PageTitle, Spinner } from '../../components/ui';
import { DonorProfileForm, ProfileValues } from './DonorProfileForm';

export function DonorProfile() {
  const { t } = useTranslation();
  const me = useAsync(() => api<Donor>('/donors/me'));
  if (me.error) return <ErrorBox error={me.error} onRetry={me.reload} />;
  if (!me.data) return <Spinner />;
  const save = async (values: ProfileValues) => {
    me.setData(await api<Donor>('/donors/me', { method: 'PATCH', body: values }));
  };
  return (
    <div className="mx-auto max-w-3xl">
      <PageTitle
        title={t('profile.editTitle')}
        actions={
          <Link to="/donor">
            <Button variant="ghost">{t('common.back')}</Button>
          </Link>
        }
      />
      <Card>
        <DonorProfileForm key={me.data.id} mode="edit" initial={me.data} onSubmit={save} />
      </Card>
    </div>
  );
}
