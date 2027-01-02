import { EditOutlined, EnvironmentOutlined } from '@ant-design/icons';
import { Alert, Breadcrumb, Button, Spin } from 'antd';
import { observer } from 'mobx-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { styled } from 'styled-components';
import { eventSocialId, hasPageContent, IEventPage } from '../../utils/eventPageHelper';
import { useMobxStore } from '../../utils/mobxStore';
import SocialSection from '../social/SocialSection';
import { SpinnerDiv } from '../styled/styled';
import EventArticle from './EventArticle';
import EventPageEditModal from './EventPageEditModal';
import { useEventMapApi } from './useEventMapApi';

const Container = styled.div`
  max-width: 1000px;
  margin-bottom: 24px;
`;

/** The page of one event on the event map: /eventmap/event/eventor/57683 */
const EventPage = observer(() => {
  const { source, eventId } = useParams();
  const { sessionModel } = useMobxStore();
  const { t } = useTranslation();
  const { query, canSave } = useEventMapApi();
  const [event, setEvent] = useState<IEventPage | null>();
  const [error, setError] = useState<string>();
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setEvent(undefined);
    setError(undefined);
    query<{ event: IEventPage | null }>({ iType: 'EVENT', eventId, source })
      .then(json => !cancelled && setEvent(json?.event ?? null))
      .catch(e => !cancelled && setError(e?.message));
    return () => {
      cancelled = true;
    };
  }, [eventId, query, source]);

  if (error !== undefined || event === null)
    return <Alert showIcon type="error" title={error ?? t('eventPage.NotFound')} />;
  if (!event)
    return (
      <SpinnerDiv>
        <Spin size="large" />
      </SpinnerDiv>
    );

  return (
    <Container>
      {event.menuPaths?.length ? (
        <div style={{ marginBottom: 12 }}>
          {event.menuPaths.map(menuPath => (
            <Breadcrumb
              key={menuPath}
              items={menuPath
                .split('/')
                .filter(Boolean)
                .map((name, index, names) => ({
                  title: <Link to={encodeURI(`/${names.slice(0, index + 1).join('/')}`)}>{name}</Link>
                }))}
            />
          ))}
        </div>
      ) : null}
      <EventArticle event={event}>
        {!hasPageContent(event) ? <p>{t('eventPage.NoContent')}</p> : null}
        <p>
          <Link to={`/eventmap?event=${encodeURIComponent(`${event.source}:${event.eventId}`)}`}>
            <EnvironmentOutlined aria-hidden /> {t('eventPage.ShowOnMap')}
          </Link>
        </p>
        {sessionModel.isAdmin && canSave ? (
          <Button icon={<EditOutlined />} onClick={() => setEditing(true)}>
            {t('eventPage.Edit')}
          </Button>
        ) : null}
      </EventArticle>
      <SocialSection targetType="EVENT" targetId={eventSocialId(event)} />
      {editing ? (
        <EventPageEditModal
          event={event}
          onClose={() => setEditing(false)}
          onSaved={saved => {
            setEvent(saved);
            setEditing(false);
          }}
        />
      ) : null}
    </Container>
  );
});

export default EventPage;
