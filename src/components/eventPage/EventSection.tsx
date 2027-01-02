import { EnvironmentOutlined } from '@ant-design/icons';
import { Spin } from 'antd';
import { observer } from 'mobx-react';
import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useNavigate } from 'react-router-dom';
import { styled } from 'styled-components';
import {
  eventPagePath,
  eventSocialId,
  formatEventDate,
  groupByYear,
  hasPageContent,
  IEventPage,
  isDirectlyInSection
} from '../../utils/eventPageHelper';
import SocialBar from '../social/SocialBar';
import { SpinnerDiv } from '../styled/styled';
import EventArticle from './EventArticle';
import { useEventMapApi } from './useEventMapApi';

const Container = styled.section`
  max-width: 1000px;
  margin: 24px 0;
  h3 {
    margin: 12px 0 4px 0;
  }
`;
const Program = styled.ul`
  margin: 0;
  padding-left: 20px;
  font-size: 15px;
  line-height: 1.5;
  li {
    padding: 4px 0;
  }
`;
const Item = styled.div`
  border-top: 1px solid rgba(128, 128, 128, 0.35);
  margin-top: 24px;
  padding-top: 20px;
`;

interface IEventSectionProps {
  /** The path of the web page, e.g. /Arrangemang/Sommarserien/2026 */
  menuPath: string;
  /** Shown when there are no events, for a path without a web page */
  notFound?: React.ReactNode;
}

/**
 * The events in a section of the web page: a program with all events, also from the sections below, and then the text
 * and images of the events in this section. Nothing at all when there are no events.
 */
const EventSection = observer(({ menuPath, notFound }: IEventSectionProps) => {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const { query, enabled } = useEventMapApi();
  const [loaded, setLoaded] = useState<{ menuPath: string; events: IEventPage[] }>();

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    query<IEventPage[]>({ iType: 'SECTION', menuPath })
      .then(events => !cancelled && setLoaded({ menuPath, events: Array.isArray(events) ? events : [] }))
      .catch(e => {
        // The web page itself is still shown
        console.warn(`The events of ${menuPath} could not be loaded: ${e?.message}`);
        if (!cancelled) setLoaded({ menuPath, events: [] });
      });
    return () => {
      cancelled = true;
    };
  }, [enabled, menuPath, query]);

  // Not the events of the previous page while the next is loading
  const events = loaded?.menuPath === menuPath ? loaded.events : undefined;
  if (enabled && !events)
    return notFound ? (
      <SpinnerDiv>
        <Spin size="large" />
      </SpinnerDiv>
    ) : null;
  if (!events?.length) return <>{notFound}</>;

  const years = groupByYear(events);
  const articles = years
    .flatMap(year => year.events)
    .filter(e => isDirectlyInSection(e.menuPaths, menuPath) && hasPageContent(e));

  return (
    <Container>
      <h2>{notFound ? menuPath.split('/').filter(Boolean).join(' / ') : t('eventPage.Events')}</h2>
      {years.map(({ year, events: yearEvents }) => (
        <div key={year}>
          {years.length > 1 ? <h3>{year || t('eventmap.UnknownDate')}</h3> : null}
          <Program>
            {yearEvents.map(event => (
              <li key={`${event.source}#${event.eventId}`}>
                <Link to={eventPagePath(event)}>{event.name}</Link>
                {[formatEventDate(event.date, i18n.language), event.place]
                  .filter(Boolean)
                  .map(text => ` – ${text}`)
                  .join('')}
              </li>
            ))}
          </Program>
        </div>
      ))}
      <p>
        <Link to={`/eventmap?section=${encodeURIComponent(menuPath)}`}>
          <EnvironmentOutlined aria-hidden /> {t('eventPage.ShowOnMap')}
        </Link>
      </p>
      {articles.map(event => (
        <Item key={`${event.source}#${event.eventId}`}>
          <EventArticle linkHeading event={event}>
            <div style={{ marginTop: 12 }}>
              <SocialBar
                targetType="EVENT"
                targetId={eventSocialId(event)}
                onComments={() => navigate(eventPagePath(event))}
              />
            </div>
          </EventArticle>
        </Item>
      ))}
    </Container>
  );
});

export default EventSection;
