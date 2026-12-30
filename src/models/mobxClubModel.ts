import { actionBound, computed, makeObservable, observable } from 'mobx';
import { IRaceClubs, IRaceClubsProps, RaceClubs } from './resultModel';
import { PickRequired } from './typescriptPartial';

type ModuleNameTypes =
  | 'News'
  | 'Calendar'
  | 'Stars'
  | 'ScoringBoard'
  | 'Eventor'
  | 'EventMap'
  | 'Results'
  | 'Users'
  | 'Photo'
  | 'HTMLEditor'
  | 'Files'
  | 'Cup';

interface ILeagueProps {
  rankingLeagueAgeLimit: number;
  rankingRelayLeagueAgeLimit: number;
  points1000LeagueAgeLimit: number;
  pointsLeagueAgeLimit: number;
}
class League implements ILeagueProps {
  rankingLeagueAgeLimit = 0;
  rankingRelayLeagueAgeLimit = 0;
  points1000LeagueAgeLimit = 0;
  pointsLeagueAgeLimit = 0;

  constructor(options?: Partial<ILeagueProps>) {
    if (options) Object.assign(this, options);
    makeObservable(this, {
      rankingLeagueAgeLimit: observable,
      rankingRelayLeagueAgeLimit: observable,
      points1000LeagueAgeLimit: observable,
      pointsLeagueAgeLimit: observable,
      grandSlamAgeLimit: computed
    });
  }

  get grandSlamAgeLimit() {
    return Math.max(
      this.rankingLeagueAgeLimit,
      this.rankingRelayLeagueAgeLimit,
      this.points1000LeagueAgeLimit,
      this.pointsLeagueAgeLimit
    );
  }
}

interface ILogoProps {
  url: string;
  width: number;
  height: number;
}

interface IColorProps {
  main: string;
  contrastText?: string;
}

export interface IClubInfoProps {
  name: string;
  organisationNumber: string;
  address1: string;
  address2?: string;
  zip: string;
  city: string;
}

/**
 * The account the invoices are paid to. Not in the club config (it is sent to every browser): php/include/paymentAccount.php
 * on the server, loaded when somebody logs in (settings/jsonSettingsQuery.php, iKey PAYMENT_ACCOUNT). A value set in the
 * club config is used when the server has none.
 */
export type PaymentAccountKeys = 'account' | 'accountType' | 'iban' | 'bic' | 'bankName' | 'swishNumber';
export const paymentAccountKeys: PaymentAccountKeys[] = [
  'account',
  'accountType',
  'iban',
  'bic',
  'bankName',
  'swishNumber'
];

export interface IInvoiceProps {
  breakMonthDay: string;
  daysToDueDate: number;
  account?: string;
  accountType?: 'Bankgiro' | 'PlusGirot';
  /** For payments from abroad, shown on the invoices when set: the IBAN of the account, e.g. "SE35 5000 0000 0549 1000 0003" */
  iban?: string;
  /** For payments from abroad, shown on the invoices when set: the BIC/SWIFT code of the bank, e.g. "SWEDSESS" */
  bic?: string;
  /** The name of the bank, shown with the IBAN and BIC/SWIFT, e.g. "Swedbank" */
  bankName?: string;
  swishNumber?: string;
  message?: string;
  taxPercentage?: number;
  /**
   * e.g. https://yourclub.com/invoices/invoices.php, invoices on the web page that are paid with Swish
   * (see README "Invoices and Swish"). Without it, there are no invoices on the web page.
   */
  url?: string;
  /** The invoice fee added to every invoice, default 3 kr */
  invoiceFee?: number;
}

/** Settings for the whole club saved in the database (see README "Menu order"), e.g. the order of the menu */
export interface ISettingsProps {
  /** e.g. https://yourclub.com/settings/jsonSettingsQuery.php */
  queryUrl: string;
  /** e.g. https://yourclub.com/settings/save.php, only for an administrator */
  saveUrl: string;
}

interface IPaletteProps {
  primary: IColorProps;
  secondary: IColorProps;
  error: IColorProps;
  contrastThreshold?: number;
  tonalOffset?: number;
  type?: string;
}

interface ITypographyProps {
  fontFamily: string;
  fontSize: number;
  htmlFontSize?: number;
  useNextVariants?: boolean;
}

export interface IThemeProps {
  palette: IPaletteProps;
  typography: ITypographyProps;
}

interface ILinkProps {
  name: string;
  url: string;
}

/**
 * Login with Google and/or Facebook (see README). Without an account linked to a user
 * (by an administrator) you are a guest, that only can react and comment.
 */
export interface ISocialLoginProps {
  /** e.g. https://yourclub.com/oauth/google.php */
  googleUrl?: string;
  /**
   * The Client ID from Google (not secret), turns on the automatic Google login. The first time Google asks which
   * account to use, then the same account logs in automatically until the user logs out.
   */
  googleClientId?: string;
  /** e.g. https://yourclub.com/oauth/facebook.php */
  facebookUrl?: string;
  /** e.g. https://yourclub.com/oauth/apple.php, Sign in with Apple */
  appleUrl?: string;
  /** e.g. https://yourclub.com/users/accounts.php, access requests and linking of the accounts */
  accountsUrl: string;
}

/** Reactions (like, dislike, heart) and comments on news, calendar, Eventor races and cups */
export interface ISocialProps {
  /** e.g. https://yourclub.com/social/jsonSocialQuery.php */
  queryUrl: string;
  /** e.g. https://yourclub.com/social/save.php */
  updateUrl: string;
}

interface IModuleProps {
  name: ModuleNameTypes;
  addUrl?: string;
  deleteUrl?: string;
  updateUrl?: string;
  queryUrl?: string;
  league?: ILeagueProps;
}

export interface IModule extends Omit<IModuleProps, 'league'> {
  league: League;
  hasSubMenus: boolean;
}

class Module implements IModule {
  name: ModuleNameTypes;
  addUrl?: string;
  deleteUrl?: string;
  updateUrl?: string;
  queryUrl?: string;
  league: League;

  constructor({ name, ...options }: PickRequired<IModuleProps, 'name'>) {
    this.name = name;
    if (options) {
      const { league, ...rest } = options;
      Object.assign(this, rest);
      this.league = new League(league);
    } else {
      this.league = new League();
    }

    makeObservable(this, {
      name: observable,
      addUrl: observable,
      deleteUrl: observable,
      updateUrl: observable,
      queryUrl: observable,
      league: observable,
      hasSubMenus: computed
    });
  }

  get hasSubMenus() {
    return (
      this.name !== 'Eventor' &&
      this.name !== 'EventMap' &&
      this.name !== 'ScoringBoard' &&
      this.name !== 'Stars' &&
      this.name !== 'HTMLEditor' &&
      this.name !== 'Files' &&
      this.name !== 'Users'
    );
  }
}

export interface ISponsorProps {
  name: string;
  logo: ILogoProps;
  url?: string;
  active: boolean;
}

export interface IEventorProps {
  url?: string;
  eventsUrl?: string;
  organisationUrl?: string;
  entryFeeUrl?: string;
  entriesUrl?: string;
  startUrl?: string;
  classesUrl?: string;
  iofResultUrl?: string;
  resultUrl?: string;
  lengthUrl?: string;
  competitorsUrl?: string;
  personResultUrl?: string;
  externalLoginUrl?: string;
  organisationId: number;
  districtOrganisationId: number;
  oRingenOrganisationId?: number;
  defaultParentOrganisationIdsNational: string[];
  defaultParentOrganisationIdsDistrict: string[];
  defaultOrganisationIdsNearbyAndClub: string[];
}

class Eventor implements IEventorProps {
  url = 'https://eventor.orientering.se/Events';
  eventsUrl = 'https://eventor.orientering.se/api/events';
  organisationUrl = 'https://eventor.orientering.se/api/organisation/';
  organisationsUrl = 'https://eventor.orientering.se/api/organisations';
  entryFeeUrl = 'https://eventor.orientering.se/api/entryfees/events/';
  entriesUrl = 'https://eventor.orientering.se/api/entries';
  startUrl = 'https://eventor.orientering.se/api/starts/organisation';
  classesUrl = 'https://eventor.orientering.se/api/eventclasses';
  iofResultUrl = 'https://eventor.orientering.se/api/results/event/iofxml';
  resultUrl = 'https://eventor.orientering.se/api/results/organisation';
  // The start list in IOF XML 3.0 has the course lengths. The web page of the start list is behind a browser
  // check (Cloudflare) that the server cannot pass.
  lengthUrl = 'https://eventor.orientering.se/api/starts/event/iofxml';
  competitorsUrl = 'https://eventor.orientering.se/api/competitors';
  personResultUrl = 'https://eventor.orientering.se/api/results/person';
  externalLoginUrl = 'https://eventor.orientering.se/api/externalLoginUrl';
  organisationId = 0;
  districtOrganisationId = 0;
  oRingenOrganisationId = 611;
  defaultParentOrganisationIdsNational = [];
  defaultParentOrganisationIdsDistrict = [];
  defaultOrganisationIdsNearbyAndClub = [];

  constructor(options?: Partial<IEventorProps>) {
    if (options) Object.assign(this, options);
  }
}

export interface IExtentProps {
  xmin: number;
  ymin: number;
  xmax: number;
  ymax: number;
}

export interface IMapTileLayerProps {
  type: 'base-tile';
  id: string;
  title: string;
  visible?: boolean;
  urlTemplate: string;
  minZoomLevel?: number;
  maxZoomLevel?: number;
  fullExtent: IExtentProps;
  zoomExtent?: IExtentProps;
}

class MapTileLayer implements IMapTileLayerProps {
  readonly type = 'base-tile';
  id = '';
  title = '';
  visible = true;
  urlTemplate = '';
  minZoomLevel = 2;
  maxZoomLevel = 17;
  fullExtent: IExtentProps = {
    xmin: 0,
    ymin: 0,
    xmax: 0,
    ymax: 0
  };
  zoomExtent?: IExtentProps;

  constructor(options: PickRequired<IMapTileLayerProps, 'id' | 'title' | 'urlTemplate' | 'fullExtent'>) {
    Object.assign(this, options);

    makeObservable(this, {
      id: observable,
      title: observable,
      visible: observable,
      urlTemplate: observable,
      minZoomLevel: observable,
      maxZoomLevel: observable,
      fullExtent: observable,
      zoomExtent: observable
    });
  }
}

interface IMapGroupLayerProps {
  type: 'group';
  id: string;
  title: string;
  visible?: boolean;
  layers: IAnyLayerProps[];
}

export interface IMapGroupLayer extends Omit<IMapGroupLayerProps, 'layers'> {
  layers: IAnyLayer[];
  fullExtent: IExtentProps;
}

class MapGroupLayer implements IMapGroupLayer {
  readonly type = 'group';
  id = '';
  title = '';
  visible = true;
  layers: IAnyLayer[] = [];
  private _fullExtentCache?: IExtentProps;

  constructor(options: PickRequired<IMapGroupLayerProps, 'id' | 'title'>) {
    if (options) {
      const { layers, ...rest } = options;
      Object.assign(this, rest);
      if (layers)
        this.layers = layers.map(l =>
          l.type === 'base-tile'
            ? new MapTileLayer(l as IMapTileLayerProps)
            : new MapGroupLayer(l as IMapGroupLayerProps)
        );
    }

    makeObservable(this, {
      id: observable,
      title: observable,
      visible: observable,
      layers: observable,
      fullExtent: computed
    });
  }

  get fullExtent(): IExtentProps {
    if (this.layers.length === 0) {
      return {
        xmin: 0,
        ymin: 0,
        xmax: 0,
        ymax: 0
      };
    }
    const newExtent: IExtentProps = {
      xmin: 99999999999999,
      ymin: 99999999999999,
      xmax: -99999999999999,
      ymax: -99999999999999
    };
    this.layers.forEach(layer => {
      if (newExtent.xmin > layer.fullExtent.xmin) newExtent.xmin = layer.fullExtent.xmin;
      if (newExtent.ymin > layer.fullExtent.ymin) newExtent.ymin = layer.fullExtent.ymin;
      if (newExtent.xmax < layer.fullExtent.xmax) newExtent.xmax = layer.fullExtent.xmax;
      if (newExtent.ymax < layer.fullExtent.ymax) newExtent.ymax = layer.fullExtent.ymax;
    });

    if (
      this._fullExtentCache &&
      this._fullExtentCache.xmin === newExtent.xmin &&
      this._fullExtentCache.ymin === newExtent.ymin &&
      this._fullExtentCache.xmax === newExtent.xmax &&
      this._fullExtentCache.ymax === newExtent.ymax
    ) {
      return this._fullExtentCache;
    }
    this._fullExtentCache = newExtent;
    return newExtent;
  }
}

type IAnyLayerProps = IMapTileLayerProps | IMapGroupLayerProps;
export type IAnyLayer = IMapTileLayerProps | IMapGroupLayer;

interface IMapProps {
  center: number[];
  defaultZoomLevel?: number;
  minZoomLevel?: number;
  maxZoomLevel?: number;
  saveUrl: string;
  queryUrl: string;
  requireLogin?: boolean;
  /** Show the club's tracks on the dashboard (main page) map, default true */
  showTracksOnDashboard?: boolean;
  layers: IAnyLayerProps[];
}

interface IMapModel extends Omit<
  IMapProps,
  'layers' | 'defaultZoomLevel' | 'minZoomLevel' | 'maxZoomLevel' | 'requireLogin' | 'showTracksOnDashboard'
> {
  layers: IAnyLayer[];
  requireLogin: boolean;
  showTracksOnDashboard: boolean;
  fullExtent: IExtentProps;
  defaultZoomLevel: number;
  minZoomLevel: number;
  maxZoomLevel: number;
  getLayerFullExtent: (id: string) => IExtentProps | undefined;
}

class MapModel implements IMapModel {
  center: number[] = [0, 0];
  defaultZoomLevel = 0;
  minZoomLevel = 2;
  maxZoomLevel = 17;
  saveUrl = '';
  queryUrl = '';
  requireLogin = false;
  showTracksOnDashboard = true;
  layers: IAnyLayer[] = [];
  private _fullExtentCache?: IExtentProps;

  constructor(options: Partial<IMapProps>) {
    if (options) {
      const { layers, requireLogin, showTracksOnDashboard, ...rest } = options;
      Object.assign(this, rest);
      if (requireLogin != null) this.requireLogin = requireLogin;
      if (showTracksOnDashboard != null) this.showTracksOnDashboard = showTracksOnDashboard;
      if (layers)
        this.layers = layers.map(l =>
          l.type === 'base-tile'
            ? new MapTileLayer(l as IMapTileLayerProps)
            : new MapGroupLayer(l as IMapGroupLayerProps)
        );
    }

    makeObservable(this, {
      center: observable,
      defaultZoomLevel: observable,
      minZoomLevel: observable,
      maxZoomLevel: observable,
      requireLogin: observable,
      showTracksOnDashboard: observable,
      layers: observable,
      fullExtent: computed
    });
  }

  getLayerFullExtent(id: string): IExtentProps | undefined {
    return this.layers.find(l => l.id === id)?.fullExtent;
  }

  get fullExtent(): IExtentProps {
    if (this.layers.length === 0) {
      return {
        xmin: 0,
        ymin: 0,
        xmax: 0,
        ymax: 0
      };
    }
    const newExtent: IExtentProps = {
      xmin: 99999999999999,
      ymin: 99999999999999,
      xmax: -99999999999999,
      ymax: -99999999999999
    };
    this.layers.forEach(layer => {
      if (newExtent.xmin > layer.fullExtent.xmin) newExtent.xmin = layer.fullExtent.xmin;
      if (newExtent.ymin > layer.fullExtent.ymin) newExtent.ymin = layer.fullExtent.ymin;
      if (newExtent.xmax < layer.fullExtent.xmax) newExtent.xmax = layer.fullExtent.xmax;
      if (newExtent.ymax < layer.fullExtent.ymax) newExtent.ymax = layer.fullExtent.ymax;
    });

    if (
      this._fullExtentCache &&
      this._fullExtentCache.xmin === newExtent.xmin &&
      this._fullExtentCache.ymin === newExtent.ymin &&
      this._fullExtentCache.xmax === newExtent.xmax &&
      this._fullExtentCache.ymax === newExtent.ymax
    ) {
      return this._fullExtentCache;
    }
    this._fullExtentCache = newExtent;
    return newExtent;
  }
}

/** Buy the map as a PDF made on the server, see README "Buy maps" */
export interface IMapExportProps {
  /** mapExport/mapExport.php on the server */
  url: string;
  /**
   * The tile layers (in map.layers) that can be bought, e.g. ['OrienteeringTileLayer'], the buyer chooses one when there
   * are more. Each one must also be in cMAP_EXPORT_LAYERS on the server (with its tiles).
   */
  layerIds: string[];
  /**
   * The frames the buyer chooses among (the first is chosen from the start). The id is a frame on the server
   * (php/include/mapExportFrames/{id}.php), the name is shown per language, e.g. { sv: 'OK Orion', en: 'OK Orion' }.
   * Without frames the server uses its own (cMAP_EXPORT_FRAME).
   */
  frames?: IMapExportFrameProps[];
}

export interface IMapExportFrameProps {
  id: string;
  /** The name of the frame per language ('sv', 'en') */
  name: Record<string, string>;
}

export interface IMobxClubModelProps {
  title: string;
  titleLogo?: ILogoProps;
  map?: IMapProps;
  defaultLanguage: 'sv' | 'en';
  logo: ILogoProps;
  attachmentUrl: string;
  loginUrl: string;
  logoutUrl: string;
  socialLogin?: ISocialLoginProps;
  social?: ISocialProps;
  theme: IThemeProps;
  modules: IModuleProps[];
  links: ILinkProps[];
  sports: string[];
  eventor?: IEventorProps;
  raceClubs?: IRaceClubsProps;
  corsProxy?: string;
  eventorCorsProxy?: string;
  oldUrl?: string;
  sponsors: ISponsorProps[];
  facebookUrl?: string;
  invoice: IInvoiceProps;
  clubInfo: IClubInfoProps;
  settings?: ISettingsProps;
  mapExport?: IMapExportProps;
}

export interface IMobxClubModel extends Omit<IMobxClubModelProps, 'map' | 'modules' | 'raceClubs' | 'eventor'> {
  map?: IMapModel;
  modules: IModule[];
  raceClubs?: IRaceClubs;
  eventor?: Eventor;
  setRaceClubs: (raceClubs: IRaceClubsProps) => void;
  /** The account from the server over the one in the club config, undefined = only the club config (logged out) */
  setPaymentAccount: (account?: Partial<Record<PaymentAccountKeys, unknown>>) => void;
  module: (name: ModuleNameTypes) => IModule | undefined;
}

export class MobxClubModel implements IMobxClubModel {
  title = 'sportclub';
  titleLogo?: ILogoProps;
  map?: IMapModel;
  defaultLanguage: 'sv' | 'en' = 'sv';
  logo: ILogoProps;
  attachmentUrl = '/showfile.php?iFileID=';
  loginUrl = '/log_in.php';
  logoutUrl = '/log_out.php';
  socialLogin?: ISocialLoginProps;
  social?: ISocialProps;
  theme: IThemeProps;
  modules: IModule[] = [];
  links: ILinkProps[] = [];
  sports: string[] = [];
  eventor?: Eventor;
  raceClubs?: IRaceClubs;
  corsProxy?: string;
  eventorCorsProxy?: string;
  oldUrl?: string;
  sponsors: ISponsorProps[] = [];
  facebookUrl?: string;
  invoice: IInvoiceProps;
  clubInfo: IClubInfoProps;
  settings?: ISettingsProps;
  mapExport?: IMapExportProps;
  /** The invoice settings in the club config, before the account from the server */
  private configInvoice: IInvoiceProps;

  constructor(options: PickRequired<IMobxClubModelProps, 'title' | 'logo' | 'theme' | 'clubInfo'>) {
    const { title, logo, theme, map, modules, raceClubs, eventor, invoice, clubInfo, ...rest } = options;
    Object.assign(this, rest);
    this.title = title;
    this.logo = logo;
    this.theme = theme;
    this.clubInfo = clubInfo;
    if (map) this.map = new MapModel(map);
    if (modules) this.modules = modules.map(m => new Module(m));
    if (raceClubs) this.raceClubs = new RaceClubs(raceClubs);
    if (eventor) this.eventor = new Eventor(eventor);
    this.invoice = {
      breakMonthDay: '0101',
      daysToDueDate: 31,
      ...invoice
    };
    this.configInvoice = this.invoice;

    if (options?.theme?.typography.useNextVariants === undefined) this.theme.typography.useNextVariants = true;

    makeObservable(this, {
      title: observable,
      titleLogo: observable,
      map: observable,
      defaultLanguage: observable,
      logo: observable,
      attachmentUrl: observable,
      loginUrl: observable,
      logoutUrl: observable,
      socialLogin: observable,
      social: observable,
      theme: observable,
      modules: observable,
      links: observable,
      sports: observable,
      eventor: observable,
      raceClubs: observable,
      corsProxy: observable,
      eventorCorsProxy: observable,
      oldUrl: observable,
      sponsors: observable,
      facebookUrl: observable,
      invoice: observable,
      clubInfo: observable,
      settings: observable,
      mapExport: observable,
      setRaceClubs: actionBound,
      setPaymentAccount: actionBound
    });
  }

  setRaceClubs(raceClubs: IRaceClubsProps) {
    this.raceClubs = new RaceClubs(raceClubs);
    if (this.eventor?.organisationId) this.raceClubs.setSelectedClubByEventorId(this.eventor.organisationId);
  }

  setPaymentAccount(account?: Partial<Record<PaymentAccountKeys, unknown>>) {
    const invoice: IInvoiceProps = { ...this.configInvoice };
    paymentAccountKeys.forEach(key => {
      const value = account?.[key];
      if (typeof value !== 'string' || value.trim() === '') return;
      if (key === 'accountType') {
        if (value === 'Bankgiro' || value === 'PlusGirot') invoice.accountType = value;
      } else invoice[key] = value.trim();
    });
    this.invoice = invoice;
  }

  module(name: ModuleNameTypes) {
    return this.modules.find(module => module.name === name);
  }
}
