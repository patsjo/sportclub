import { observer } from 'mobx-react';
import { lazy } from 'react';
import { Route, Routes } from 'react-router-dom';
import { styled } from 'styled-components';
import OverdueInvoicesAlert from './components/invoices/OverdueInvoicesAlert';

const Dashboard = lazy(() => import('./components/dashboard/Dashboard'));
const Maps = lazy(() => import('./components/map/Maps'));
const MapTracks = lazy(() => import('./components/map/MapTracks'));
const EventMap = lazy(() => import('./components/map/EventMap'));
const EventMapAdmin = lazy(() => import('./components/map/EventMapAdmin'));
const EventPage = lazy(() => import('./components/eventPage/EventPage'));
const News = lazy(() => import('./components/news/News'));
const UsersAndCompetitors = lazy(() => import('./components/users/UsersAndCompetitors'));
const League = lazy(() => import('./components/results/League'));
const ResultsWizard = lazy(() => import('./components/results/ResultsWizard'));
const InvoiceWizard = lazy(() => import('./components/results/InvoiceWizard'));
const ViewResults = lazy(() => import('./components/results/ViewResults'));
const ResultsFees = lazy(() => import('./components/results/ResultsFees'));
const ResultsStatistics = lazy(() => import('./components/results/ResultsStatistics'));
const WeeklyCalendar = lazy(() => import('./components/calendar/weekly/WeeklyCalendar'));
const MonthlyCalendar = lazy(() => import('./components/calendar/monthly/MonthlyCalendar'));
const EventSelector = lazy(() => import('./components/calendar/eventSelector/EventSelectorWizard'));
const AllSponsors = lazy(() => import('./components/sponsors/AllSponsors'));
const CupList = lazy(() => import('./components/cup/CupList'));
const CupPage = lazy(() => import('./components/cup/CupPage'));
const OtherRoutes = lazy(() => import('./components/routes/OhterRoutes'));
const AllCompetitorsPresentation = lazy(() => import('./components/competitor/AllCompetitorsPresentation'));
const MyInvoices = lazy(() => import('./components/invoices/MyInvoices'));
const InvoiceOverview = lazy(() => import('./components/invoices/InvoiceOverview'));
const MenuOrder = lazy(() => import('./components/menu/MenuOrder'));
const BuyMap = lazy(() => import('./components/mapExport/BuyMap'));
const MapExportAdmin = lazy(() => import('./components/mapExport/MapExportAdmin'));

const NoMonthlyContainer = styled.div`
  & {
    display: block;
  }
  @media screen and (min-width: 1000px) {
    display: none !important;
  }
`;

const ContentArea = styled.div`
  & {
    margin-top: 24px;
    margin-left: 12px;
    margin-right: 12px;
  }
`;

const AppContent = observer(() => {
  return (
    <ContentArea>
      <OverdueInvoicesAlert />
      <Routes>
        <Route path="/" element={<Dashboard key="dashboard" />} />
        <Route path="/maps/tracks" element={<MapTracks />} />
        <Route path="/spårkartor" element={<MapTracks />} />
        <Route path="/maps" element={<Maps />} />
        <Route path="/kartor" element={<Maps />} />
        <Route path="/eventmap/admin" element={<EventMapAdmin key="eventMapAdmin" />} />
        <Route path="/arrangemangskarta/admin" element={<EventMapAdmin key="eventMapAdmin" />} />
        <Route path="/eventmap/event/:source/:eventId" element={<EventPage key="eventPage" />} />
        <Route path="/arrangemangskarta/arrangemang/:source/:eventId" element={<EventPage key="eventPage" />} />
        <Route path="/eventmap" element={<EventMap key="eventMap" />} />
        <Route path="/arrangemangskarta" element={<EventMap key="eventMap" />} />
        <Route path="/news" element={<News key="news" />} />
        <Route path="/users" element={<UsersAndCompetitors key="users" />} />
        <Route path="/invoices/overview" element={<InvoiceOverview key="invoiceOverview" />} />
        <Route path="/invoices" element={<MyInvoices key="myInvoices" />} />
        <Route path="/admin/menu" element={<MenuOrder key="menuOrder" />} />
        <Route path="/admin/mapexport" element={<MapExportAdmin key="mapExportAdmin" />} />
        <Route path="/shop" element={<BuyMap key="buyMap" />} />
        <Route path="/calendar/eventselector" element={<EventSelector key="eventSelector" />} />
        <Route
          path="/calendar"
          element={
            <>
              <NoMonthlyContainer>
                <WeeklyCalendar />
              </NoMonthlyContainer>
              <MonthlyCalendar />
            </>
          }
        />
        <Route path="/league" element={<League key="league" />} />
        <Route
          path="/competitor/presentation"
          element={<AllCompetitorsPresentation key="allCompetitorsPresentation" />}
        />
        <Route path="/results/import" element={<ResultsWizard key="importResult" />} />
        <Route path="/results/verifyinvoice" element={<InvoiceWizard key="verifyInvoiceResult" />} />
        <Route path="/results/individual" element={<ViewResults key="individualViewResult" isIndividual={true} />} />
        <Route path="/results/fees" element={<ResultsFees key="resultsFees" />} />
        <Route path="/results/statistics" element={<ResultsStatistics key="resultsStatistics" />} />
        <Route path="/results" element={<ViewResults key="clubViewResult" isIndividual={false} />} />
        <Route path="/cups" element={<CupList key="cupList" />} />
        <Route path="/cup/:slug/race/:cupRaceId" element={<CupPage />} />
        <Route path="/cup/:slug" element={<CupPage />} />
        <Route path="/sponsors" element={<AllSponsors key="individualViewResult" />} />
        <Route path="/*" element={<OtherRoutes key="otherRoutes" />} />
      </Routes>
    </ContentArea>
  );
});

export default AppContent;
