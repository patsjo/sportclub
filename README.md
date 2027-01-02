# sportclub 2.8

This is a react app for sports like orienteering or any other sport, with the following key functionality:

- Dashboard, with news, calendar, map, facebook and race results
- News
- Calendar with map connection
- Maps
- Editable tracks with nice markings (and customized if wanted)
- Results with statistics, club/personal list, invoice verification, send invoice to members, and much more
- Member presentation, Stars, where we present each runners personal skils
- Integration to the swedish orienteering fedartion system Eventor (import results)
- Cups, with their own page and theme, seasons, races from Eventor, point systems, standings and race reports (see [Cups](#cups))
- Create/Edit custom webpages (user friendly, and can include images, tables and much more styling), and connect them into the menu
- Create/Edit external links into the menu
- Upload files, and connect them into the menu
- Administrate members
- Login with Eventor, Google, Facebook or Apple, guests can react (👍 👎 ❤️) and comment, and apply for membership (see [Login with Google, Facebook and Apple](#login-with-google-facebook-and-apple-reactions-and-comments))
- News and cup reports can use simple tags: links, bold, italic, underline, strikethrough, superscript and subscript
- Buy the orienteering map (or a training package with courses) as a PDF, paid with Swish, the whole PDF is made on the server (see [Buy maps](#buy-maps))

## License

This project is licensed under the GNU General Public License v2.0 (GPL-2.0).
See the LICENSE file for details.

## Contribute

It's free to use this as you like, but I will be happy if:

- You pay a small amount for all the time spent. 40000+ lines of code and 900+ hours. Swish between 50 SEK and 3500 SEK to 0723-750908 (Patrik Sjökvist).
- If you contribute with some development or testing.

## Clubs using sportclub / Samples

- [OK Orion](https://okorion.com/)
- [OK Norrvirdarna](https://oknorrvirdarna.se/)
- [Värend GN](https://varendgn.se/)
- [Njurunda OK](https://njurundaok.se/)

![OK Orion](readme/okorion.png)
![Map tracks](readme/map-tracks.png)
![Edit map tracks](readme/map-tracks-edit.png)
![OK Norrvirdarna](readme/oknorrvirdarna.png)
![Värend GN](readme/varendgn.png)
![Njurunda OK](readme/njurundaok.png)

_Please email patrik@sjokvistarna.se if your club has started to use this great webpage._

## Cups

Administrate club cups, e.g. a night cup or a youth cup, where every cup gets its own page.

![Cup with the halloween theme](readme/cup-nattcup.png)

- **Own page and theme** - every cup has its own address (`/cup/nattcupen`) and a comic book / graphic novel theme: Night, Halloween, Youth, Winter, Summer, Spring and Autumn. The colors of the cup can be changed, the club colors are available as presets. A race can have its own theme, and on the cup page the theme of the next race is used (e.g. a halloween premiere).
- **Seasons** - limited in time, all races must be within the dates of the season. The cup page shows the season closest in time.
- **Races** - chosen from Eventor (also the total result after a stage instead of the stage result), or added manually.
- **Categories of classes** - e.g. All, Youth classes, Beginners, with class patterns like `H1*`, one standing per class or one for the whole category, the order of the classes, and age limits (counted as in the orienteering classes, the year the season starts minus the year of birth).
- **Point systems** - points per position (20, 17, 15, ...), fixed points for the winner, based on the number of starters, run to 1000, time behind the winner or percent of the winner time. Lowest points, points for not approved and decimals.
- **Participants** - only the club members or everyone. With only club members, the positions for the points can be among everyone in the class or only among the club members. Participants from other clubs are only saved in the cup, never in the result tables of the club.
- **Counting** - max number of races counted in the season, and extra points for every additional finished race.
- **Results** - in first hand from the results the club already has imported. A race in the result import can be linked to one or more cup races, and the results are then saved to the cups automatically. Results can also be fetched from Eventor (all participants), or added and changed manually.
- **Standings** - a podium for the top three, a column per race with the counted points, and the same person is recognized over the whole season (also when entered on site without an Eventor id).
- **Pursuit** - the last race can be a pursuit: the leader starts first and the others after with a number of seconds per point behind (default 4), with a start time and a mass start (for those too far behind) per class. The result list can have individual times or times from the first start. The finish order is the final placing, shown as +time, and the start list can be exported to CSV.
- **Reports with images** - for every race and for the whole season.
- **Eventor links** - entry for the next races, and the results for the finished races.
- **Menu and toolbar** - every cup in the menu, and optionally as a button in the toolbar. The night themes give a black toolbar with the club logo in grayscale.

To use the cups, add the `Cup` module to your club config file:

```ts
{
  name: 'Cup',
  addUrl: 'https://yourclub.com/cup/save.php',
  deleteUrl: 'https://yourclub.com/cup/delete.php',
  updateUrl: 'https://yourclub.com/cup/save.php',
  queryUrl: 'https://yourclub.com/cup/jsonCupQuery.php'
}
```

## Event map and event pages

The event map (`/eventmap`) shows the events of the club, from Eventor and older ones added by hand. Every event has its own page, linked from the map, with place, text, links (results, split times, Livelox, ...), maps and images with captions, reactions and comments.

An administrator edits the page with _Edit the page_, and writes the text in the same editor as the web pages, and chooses the sections of the web page, the same paths as in the menu (e.g. `/Arrangemang/Sommarserien/2026`). An event can be in several sections, e.g. a club championship that also is a local race. The events are then shown below the content of those web pages, and in a program on the pages above them. Several events are added to or removed from a section at once in `/eventmap/admin`. The sync from Eventor never changes the pages.

To use the event map, create the tables with `mysql/eventmap.sql` (after the file tables, it refers to them) and add the `EventMap` module to your club config file:

```ts
{
  name: 'EventMap',
  addUrl: 'https://yourclub.com/eventmap/save.php',
  deleteUrl: 'https://yourclub.com/eventmap/delete.php',
  updateUrl: 'https://yourclub.com/eventmap/save.php',
  queryUrl: 'https://yourclub.com/eventmap/jsonEventMapQuery.php'
}
```

## Visual Studio Code Setup

Download font "Fira Code" and use font ligatures, for a nice look and feel.

I use the following extensions

- ESLint
- Prettier - Code formatter
- Javascript (ES6) code snippets
- Simple React Snippets
- npm Intellisence
- Version Lens
- Bracket Pair Colorizer

and the following seetings:

```json
{
  "git.autofetch": true,
  "[php]": {
    "files.encoding": "utf8"
  },
  "[javascript]": {
    "editor.formatOnSave": true,
    "files.encoding": "utf8"
  },
  "versionlens.showDependencyStatusesAtStartup": true,
  "versionlens.showTaggedVersionsAtStartup": true,
  "prettier.printWidth": 120,
  "editor.codeActionsOnSave": {
    "source.fixAll.eslint": true
  },
  "git.confirmSync": false,
  "[javascriptreact]": {
    "editor.formatOnSave": true,
    "files.encoding": "utf8",
    "editor.defaultFormatter": "esbenp.prettier-vscode"
  },
  "eslint.format.enable": true,
  "extensions.ignoreRecommendations": true,
  "editor.fontFamily": "Fira Code",
  "editor.fontLigatures": true,
  "editor.formatOnSave": true
}
```

## Howto get it up and running

1. You need a webhost that's supporting
   - PHP
   - MySql with InnoDB
2. Create all tables (within "mysql" folder). Create the cup tables (`cupTables.sql`) after the file and result tables, they refer to them. If you already have a database, run the patches in "mysql/patches" that you haven't run yet (e.g. `sportclub_patch_2.4.sql` for the cups and `sportclub_patch_2.5.sql` for the login with Google/Facebook, reactions and comments).
3. Copy all php scripts (within "php" folder) to your public html root folder
4. If you **not** using https://eventor.orientering.se/ as authorization provider (used by all orienteering clubs in sweden), you may need to update the following login files.
   - php/log_in.php
   - php/log_out.php
   - php/include/users.php
   - To also log in with Google, Facebook and Apple, see [Login with Google, Facebook and Apple](#login-with-google-facebook-and-apple-reactions-and-comments).
5. Create your own club config file in the "src/models/clubs" folder.
6. Change "src/App.tsx" to import your config instead. (import clubJson from './models/clubs/...';)
7. npm install
8. npm run build (or "npm run start" to just start it locally)
9. Copy "index.html" and "static" folder from the "dist" folder to your public html root folder.
10. Done!!

## Make tiled open streetmap images from Ocad

For this task I uses three programs

- OCad orienteering
- GIMP
- QGIS

First export from OCad:

1. Transform map
   - Rotate map to zero degrees, if it's rotated
   - Change coordinate system to Google Mercator (WGS84)
2. If you exporting course do the following
   - Add a grey boxarea where you put the results (purple text)
3. Export PNG
   - Include georeference file
   - 1,0m / pixel (0,5m / pixel for courses)

GIMP (map):

1. Remove surrounding areas that doesn't belong to the map and make them 100% transparent
2. Save
3. Copy that file (and the georeference file) to a purple only png file.
4. Open the purple only png file
   1. Colors > Adjust Contrast to -127
   2. Colors > Adjust Balance magenta (rgb 255, 0, 255) to -100
   3. Colors > Color to alpha (color: white, opacity threshold: 0,015)
   4. Select by color
   5. Edit stroke 20px (line color: rgb 132, 0, 142)
5. Save

GIMP (course):

1. Colors > Color to alpha (color: white, opacity threshold: 0)
2. Colors > Adjust Contrast to +127
3. Colors > Color to alpha (color: white, blending opacity: 20,0)

QGIS:

1. Add png file(s)
   - Drag it into map
   - (Use openstreetmap layer to see that your layer ends up correctly)
   - Edit properities for map layer
     - Rendering > Set min scale to 1:40000
     - Symbology > Resampling Cubic + Oversampling 4,0
   - Edit properities for purple map layer
     - Rendering > Set max scale to 1:40000
     - Symbology > Resampling Cubic + Oversampling 4,0
   - Edit properities for course layer
     - Symbology > Resampling Linear + Oversampling 4,0
2. Raster > Generate XYZ tiles
   - Only show the layers you want to export (all maps at once, or one course layer at a time)
   - Extent > By your layer is a simple choice
   - Minimum zoom: 7 (12 for course layer)
   - Maximum zoom: 17
   - Set Output directory
3. You can remove \*.png files that are totally empty (1,21 kB)

## Login with Google, Facebook and Apple, reactions and comments

Besides the login with Eventor (or your own user/password), visitors can log in with Google, Facebook and/or Apple (each one can be turned on by itself).

- **Guests** - an account from Google/Facebook/Apple that isn't linked to a user is a guest. A guest can only react (👍 👎 ❤️) and comment, everything else needs a user. Nothing about a guest is saved on the server (not in the database and not in a session) until the guest reacts, comments or asks for access, the login is a token signed by the server that only the browser keeps.
- **Stays logged in** - a login with Google, Facebook or Apple is remembered until the user logs out. With `googleClientId` in the club config, Google also logs in automatically ("One Tap"): the first time Google asks which account to use (if there are several), after that the same account is logged in automatically, every time the page is opened and also in a new browser. After a logout Google asks again (choose the account, or "Continue as" when there is only one), then it is automatic again. Facebook and Apple have no automatic login for web pages, the login is remembered instead.
- **Access requests** - a guest can apply for membership, or for an access group (e.g. Coach). A logged in member can also request an access group. The requests are found by the administrators under _Users → Accounts_, and the administrator is told about them after the login.
- **Linking** - the administrator approves a request (or links any account) to an existing user, or creates a new user from the name and email of the account. The user can also be linked to a competitor, used e.g. to renounce results when the user has no Eventor login. The reactions and comments made as a guest follow to the user.
- **Reactions and comments** - on news and banners, calendar activities, the map on the dashboard, and on the cup pages (every report and every race). Everyone can read the comments and see the counts, users and guests can react and comment, and click on a count to see who reacted. You can delete your own comments, an administrator can delete all.
- **Login tokens** - the password is never saved in the browser. The login gives a random token (only its hash is saved in the database), that the page sends as `Authorization: Bearer <token>`. Without _Remember me_ the token lives one day after it was last used (only in that browser tab), with _Remember me_ 90 days. A login saved by an older version is changed to a token automatically the first time.

Both Google and Facebook login are free to use, neither charges for login (no billing account or paid API key is needed). Facebook does however require a _Business verification_ of the club (see below), that is free too. Sign in with Apple needs a membership in the Apple Developer Program, that normally costs 99 USD a year, but non profit organisations can apply for a fee waiver (see [Apple](#4-apple)).

### 1. Database

Run `mysql/patches/sportclub_patch_2.5.sql` (a new database gets the same from `userTables.sql` and `socialTables.sql`).

### 2. Google

1. Go to [Google Cloud Console](https://console.cloud.google.com/) and create a project (e.g. "OK Orion web").
2. Open **Google Auth Platform** (APIs & Services → OAuth consent screen) and click _Get started_:
   - **Branding** - app name, support email, the home page, a privacy policy page and the authorized domain (e.g. `okorion.com`). Skip the logo, a logo means Google has to verify the app first.
   - **Audience** - _External_, then _Publish app_ (In production). The login only asks for `openid`, `email` and `profile`, they are non sensitive and need no verification by Google.
3. **Clients → Create client**, type _Web application_.
   - **Authorized redirect URIs** - `https://yourclub.com/oauth/google.php` (add `https://www.yourclub.com/oauth/google.php` too if the page is also used with www).
   - **Authorized JavaScript origins** - needed for the automatic login (without them Google answers "Error 401: invalid_client", the login button still works), the pages it is used on: `https://yourclub.com`, `https://www.yourclub.com`, and while developing `http://localhost` and `http://localhost:5173`.
4. Copy the **Client ID** and **Client secret** to `GetGoogleClientId()` and `GetGoogleClientSecret()` in `php/include/oauthKeys.php`. The Client ID (not the secret) also goes to `googleClientId` in the club config file, for the automatic login.

### 3. Facebook

1. Go to [Meta for Developers](https://developers.facebook.com/apps/), log in with Facebook and register as a developer if you haven't.
2. **Create app** → use case _Authenticate and request data from users with Facebook Login_ (app type _Consumer_ if asked).
3. **Use cases → Facebook Login → Customize**
   - **Permissions** - add `email` (`public_profile` is already there).
   - **Settings** - _Valid OAuth Redirect URIs_: `https://yourclub.com/oauth/facebook.php`. _Client OAuth login_, _Web OAuth login_, _Enforce HTTPS_ and _Use Strict Mode for redirect URIs_ on.
4. **App settings → Basic** - App domains (`yourclub.com`), a _Privacy Policy URL_, _User data deletion_ (an URL to a page that tells how to get your data deleted, e.g. "email the club, we delete the account under Users → Accounts"), category and an icon. Copy the **App ID** and **App Secret** to `GetFacebookAppId()` and `GetFacebookAppSecret()` in `php/include/oauthKeys.php`.
5. **Business verification** - Facebook requires that the club (the business portfolio that owns the app) is verified before the app can be used by everyone. Do it in [Meta Business Suite](https://business.facebook.com/) → _Settings → Business info → Business verification_, with the club's legal name, address, phone and organisation number, and a document that shows them (e.g. the registration certificate or a bill to the club). It's free and usually takes a few days. Then link the app to the verified business portfolio under **App settings → Basic**.
6. **Publish** the app (switch from _Development_ to _Live_), otherwise only you and the app testers can log in.
7. Facebook removes old versions of the Graph API after about two years, keep `GetFacebookGraphVersion()` in `oauthKeys.php` updated.

### 4. Apple

Sign in with Apple is mostly used by iPhone and Mac users, and lets them hide their email (Apple then gives a relay address, `...@privaterelay.appleid.com`).

**The membership and the fee waiver.** Sign in with Apple needs a membership in the [Apple Developer Program](https://developer.apple.com/programs/), enrolled as an **organisation** (not as an individual, then your private name is shown to the users). The membership normally costs 99 USD a year, but Apple offers a **fee waiver for non profit organisations**, and it also applies to Swedish organisations (e.g. an ideell förening) that meet the requirements:

- The club is a legal entity that is a non profit organisation, e.g. registered with an _organisationsnummer_ at Skatteverket (or Bolagsverket).
- The club has a **D-U-N-S number** (free, Apple checks the legal entity with it). Look it up or apply for it with the [D-U-N-S lookup at Apple](https://developer.apple.com/enroll/duns-lookup/), it can take a couple of weeks.
- The person enrolling has an Apple Account with two-factor authentication, and the right to sign agreements for the club (e.g. the chairman, or someone with a power of attorney from the board).
- No paid apps or in-app purchases, the waiver is for organisations that don't charge for their apps. A login on the web page is fine.

How to do it:

1. Get the D-U-N-S number for the club (see above).
2. Apply for the fee waiver on [Membership fee waivers](https://developer.apple.com/support/membership-fee-waiver/) _before_ you pay for the enrollment, with the club's documents (e.g. the registration certificate and the statutes that tell that the club is non profit). Apple answers by email, then the club enrolls without paying.
3. If the waiver isn't approved, the club can still enroll and pay 99 USD a year.

**The setup** (in [Certificates, Identifiers & Profiles](https://developer.apple.com/account/resources/identifiers/list), when the membership is active):

1. **Identifiers → + → App IDs**, type _App_. A description (e.g. "OK Orion") and a Bundle ID (e.g. `com.okorion.app`), check **Sign in with Apple**. The App ID is needed even without an app, the Services ID below is grouped under it.
2. **Identifiers → + → Services IDs**. A description (shown to the users when they log in, e.g. "OK Orion") and an identifier (e.g. `com.okorion.web`), this is the client id. Check **Sign in with Apple → Configure**:
   - **Primary App ID** - the App ID above.
   - **Domains and Subdomains** - `yourclub.com` (and `www.yourclub.com` if it is used).
   - **Return URLs** - `https://yourclub.com/oauth/apple.php`. Apple doesn't allow `localhost`, but that isn't needed, the return URL is always the server, also while developing locally.
3. **Keys → +**. A name, check **Sign in with Apple → Configure** and choose the App ID above. Download the key file `AuthKey_<Key ID>.p8`, it can only be downloaded once, keep it safe.
4. In `php/include/oauthKeys.php`:
   - `GetAppleTeamId()` - the Team ID (top right on the developer page, or under _Membership details_).
   - `GetAppleServicesId()` - the identifier of the Services ID, e.g. `com.okorion.web`.
   - `GetAppleKeyId()` - the Key ID of the key.
   - `GetApplePrivateKey()` - the whole content of the `.p8` file, including the `-----BEGIN PRIVATE KEY-----` and `-----END PRIVATE KEY-----` lines (see the example in the file).

Good to know:

- Apple only sends the name the **first time** someone logs in to the club, the email is sent every time. A guest that hasn't reacted yet, and logs in again on another device, is called "Apple" until the name comes again.
- The relay address only forwards emails from domains registered under _Sign in with Apple for Email Communication_ at Apple. The web page doesn't send emails to the guests, but if the club wants to email members that use a relay address, register the domain there.
- The membership must be renewed every year (also with a fee waiver), otherwise the login with Apple stops working.

### 5. The server

In `php/include/oauthKeys.php` (permissions 0600, like `eventorApiKey.php`):

- The keys from Google, Facebook and Apple above. Leave a key empty to turn the provider off. An `oauthKeys.php` from an older version without the Apple functions works too, then Apple is off.
- `GetOAuthAllowedReturnOrigins()` - the pages that may get the login back, e.g. `https://yourclub.com`, `https://www.yourclub.com` and `http://localhost:5173` while developing. Empty means the same host as the PHP scripts. The redirect URI at Google/Facebook/Apple is always the server, also while developing locally.
- `GetLoginTokenSecret()` (optional) - signs the logins of guests. Empty uses the Google/Facebook/Apple secrets instead. Changing it, or the secrets, logs out all guests.

Never put the secrets in the club config file in `src/models/clubs`, it is sent to every browser.

### 6. The club config file

Add to e.g. `src/models/clubs/okorion.ts` (remove `googleUrl`, `facebookUrl` or `appleUrl` to hide that button, remove `social` to turn off reactions and comments):

```ts
socialLogin: {
  googleUrl: 'https://yourclub.com/oauth/google.php',
  googleClientId: '1234567890-abc123.apps.googleusercontent.com', // the automatic Google login, remove to turn it off
  facebookUrl: 'https://yourclub.com/oauth/facebook.php',
  appleUrl: 'https://yourclub.com/oauth/apple.php',
  accountsUrl: 'https://yourclub.com/users/accounts.php'
},
social: {
  queryUrl: 'https://yourclub.com/social/jsonSocialQuery.php',
  updateUrl: 'https://yourclub.com/social/save.php'
},
```

The names of the ones who comment are shown to everyone, tell about it (and about Google/Facebook/Apple) in the privacy policy of the club. The automatic Google login loads Google's script (`accounts.google.com/gsi/client`) for visitors that aren't logged in, mention that too.

## Invoices and Swish

Invoices on the web page that the members pay with Swish. Every logged in user sees and can pay the invoices of the whole family under _My invoices_: to the user, to the competitor linked to the user, to the family of that competitor, and to the other competitors in the family and their users. The reminders go to the same users. A warning is shown at the top of every page when the user has overdue invoices.

- **Who can do what** - an administrator (group 1) and the economy responsible (group 8000, _Ekonomiansvarig_) create invoices and see all of them under _Invoices (economy)_. Only the economy responsible changes the status, sends reminders and deletes. The amount is what is paid now (negative = paid back) and the date is required (the payment date, the refund date, the cancellation date or the date of the status change): paid = what is left, partly paid = less than what is left, overpaid = more than what is left, refunded = negative (at most what is paid), back to unpaid = all that is paid back. Only another status can be selected (except a new partial payment or refund), cancelled only when nothing is paid (otherwise refunded), and partly paid or overpaid one invoice at a time. Every change is saved in the history with the date and who made it. The economy responsible can't be requested (like the administrators), an administrator adds the user to the group.
- **Paid with Swish** - the member clicks _Pay with Swish_, scans the QR code (or the Swish app opens on the mobile). When Swish says the payment is done the invoice is paid automatically, with the amount from Swish. Two payments of the same invoice gives overpaid. A partly paid invoice is shown as _Partly paid_ with what is left to pay, Swish then pays the rest.
- **Marked as handled by the member** - a member who paid in the bank (or registered a payment there) clicks _Mark as handled_ under _My invoices_ and enters the payment date: a date that has passed (from the invoice date, late payments too), or a future date registered in the bank, at most 7 days after the due date. A comment is optional. The invoice is still unpaid, but the economy responsible sees the tag _Paid ... according to member_ / _Payment registered for ..._ (who and when in the tooltip), a count per batch and a status filter _Handled by member_, to check against the bank. The member can change or remove the mark. Marked invoices don't count in the warning about overdue invoices and get no reminders. The mark is saved in the history and is cleared when the economy responsible changes the status. Needs the `MEMBER_HANDLED` part of `sportclub_patch_2.8.sql`.
- **A new invoice** - three steps. 1: title, message (`{namn}` is replaced with the name of each recipient), due date, the invoice fee (default 3,00 kr, `invoiceFee` in the club config) and an amount for a family (the same for all ages), a member in a family (only when the family is selected too, otherwise the amount of a single member) and a single member (users without family). The members can have different amounts by age: add age ranges (0–16, 17–20 …), the last row _Others_ (_All_ without ranges) is always there. The age is the one the member turns the year of the due date, from the birthday of the competitor (a user by the linked competitor), members without a birthday are _Others_. Extra services (e.g. a license or a club shirt) can be added with a price per person, with age ranges too (a family gets the price of _All_/_Others_). In step 3 each recipient has a checkbox per service (and one for all shown), a checked service is added to the amount and to the specification of the invoice. 2: the recipients (users and families, with buttons for all families, no families and so on). 3: the amount and the message of each recipient can be adjusted, one by one or all reset, and an empty amount must be filled in before the invoices are created. Event fees go through the same steps, with the fees as the amounts. The invoice date is today.
- **Change the amount** - the economy responsible changes the amount (without the invoice fee) of one invoice or the selected ones (the _kr_ button), not cancelled or refunded ones. The status follows what is paid (a paid invoice with a higher amount is partly paid, a lower amount than paid is overpaid). The old and the new amount are saved in the history with an optional comment. Needs the `OLD_AMOUNT` part of `sportclub_patch_2.8.sql`, without it the amount is not changed (the error tells it). Invoices that nobody has paid can be deleted (select one or several), otherwise they must be cancelled. When the last invoice of a batch is deleted the batch is deleted too.
- **Event fees** - _Results → Create invoices for event fees_ creates invoices from the event fees, one per family or competitor, with the races as a specification. The period should start the day after the last invoiced period, another start date is allowed but gives a warning (overlap or gap), and it must end at least two days ago.
- **Email templates** (_E-postmallar_) - the economy responsible edits the subject and the text of the mail of the invoice and of the reminder, saved for the club (`CLUB_SETTINGS`, the key `INVOICE_MAIL_TEMPLATES`, `iType=MAIL_TEMPLATES` / `SAVE_MAIL_TEMPLATES`; without `CLUB_SETTINGS` of `sportclub_patch_2.7.sql` the defaults are used and nothing can be saved). The defaults are the templates of the treasurer of OK Orion (from the workbook of the event fees) with `{fields}` for what changes. A field is clicked in to put it at the cursor, Swedish or English names in any case: `{namn}`/`{name}`, `{rubrik}`/`{title}`, `{meddelande}`/`{message}` (the message of the payment), `{fakturanr}`, `{fakturadatum}`, `{förfallodatum}`, `{period}` (of event fees), `{belopp}` (left to pay), `{totalt}`, `{betalt}` (paid so far), `{mottagare}` (the club), `{kontotyp}`, `{konto}`, `{swish}`, `{iban}`, `{bic}`, `{bank}`, `{länk}` (_My invoices_, `GetInvoiceWebUrl()`), `{specifikation}` (the rows), `{avsändare}` (the logged in user who sends) and `{epost}` (the address of `GetInvoiceEmailFrom()`). **A line with a field that is empty is removed**, e.g. `IBAN: {iban}` when the club has no IBAN or `Betalt hittills: {betalt} av {totalt}` when nothing is paid, and at most one empty line is kept in a row; an unknown field is sent as it is (the editor warns). The account of the club comes from the browser (`payment` of the request, the server doesn't know it). The preview is made by the server for a chosen invoice (`iType=MAIL_TEXTS` with the template being edited), the same text as the mail. _Återställ standard_ goes back to the default, a template that is the same as the default isn't saved (it follows the default when it is changed).
- **Send the invoice and reminders** - by email to the users that see the invoice (the recipient and the family), one invoice, the selected ones of a batch or all selected (_Skicka faktura_, `iType=SEND_INVOICES`; _Påminn_, `iType=REMIND`), only unpaid ones that the member hasn't marked as handled. When the invoice is sent is saved (`INVOICES.EMAIL_SENT_DATE`, _Faktura skickad 2026-12-01_ in the column _Utskick_ with the reminders, needs the last part of `sportclub_patch_2.8.sql`), the reminders are counted. The server must be able to send emails with PHP `mail()`.
- **Members without email** - an unpaid invoice where no linked user has an email address gets the tag _Saknar e-post_ and the status filter _Saknar e-post_. They are printed instead: _Skriv ut → Fakturor / Påminnelser_ for the selected invoices (or the printer on the row) makes one PDF (`src/utils/pdfInvoiceLetters.ts`) with, for each invoice, a letter (the club, the date, the name of the recipient where a window envelope shows it, the subject and the text of the template) and then the invoice with the payment QR codes, the same as under _My invoices_. When invoices or reminders are emailed the ones without email are told in the confirmation and the result, with a button that prints them. A printed reminder isn't counted as a reminder.
- **Register payments from the bookkeeping** (_Registrera betalningar_) - the economy responsible marks invoices as paid from an export of the accounting system, in four steps. **Nothing of the file is saved**: the transactions are only in the browser until the payments are registered, and only the payments of the invoices are saved (in the history of each invoice). 1. _Fil_: the system (Fortnox, Bokio, Spiris/Visma eEkonomi, SpeedLedger, Björn Lundén or other, with where each exports) and the file, read in the browser (`src/utils/accountingImport.ts`). SIE 4 is exported by all of them (`#VER`/`#TRANS`, `#RTRANS`/`#BTRANS` as the SIE 4C standard says; Fortnox _Företagsnamn → Export → SIE 4_, Bokio _Inställningar → Exportera data → SIE 4_, Spiris _Inställningar → Import och export → SIE_, SpeedLedger _Bokföring → Fler rapporter → Export SIE_, BL _Arkiv → Export → SIE (bokföring)_, type 4, BL only exports SIE). A table is read too: CSV/TSV/text (the Fortnox report with Vernr, Bokföringsdatum, Konto, Benämning, Verifikationstext, Transaktionsinfo, Debet, Kredit, Bokio _Verifikationer (.tsv)_, the reports of Spiris and SpeedLedger as CSV), Excel `.xlsx` (the first sheet, dates as dates) or `.xls` saved as an HTML table (an old binary `.xls` must be saved as `.xlsx`/CSV), or a zip with one of them (the SIE file first, e.g. the company export of Spiris). UTF-8, Windows-1252 or CP437. The exports of the systems aren't documented column by column and change, so a table is **mapped** (_Kolumner_): the separator, the header row (one of the first 30 rows, or none: every row with a date is a transaction), the column of the date, voucher, account, account name, voucher text, row text, debit and credit or a signed amount (debit positive as SIE, or positive = paid in), with a preview. With a header the columns are found from their names. The mapping is saved in the browser for the system when the file is used (`localStorage` `invoicePaymentImportMappings`: the names of the columns with a header, so they may move, else their places) and used for the next file of the system when it fits. 2. _Filtrera_: all transactions with the match (a bar, green over 90 %, orange over 50 %, else red) to the best invoice: first the message of the payment, then the amount (what is left, or the total; at most 0,50 kr from it is öresavrundning, a little less and marked orange), last the name (the recipient, a saved payer, a lower match for someone in the family); without a message (a Swish batch) only the amount and the name, 5 % less. The words of the name, the text and the amount are marked green (right for the invoice), orange (only the family, or partly right) or red (wrong). Sorted on the match, any column can be sorted and filtered (the filters are shown as tags over the table, each can be removed), the search filters on everything (`>500`, `<90%`). From the start the accounts with the most good matches, the dates from the oldest unpaid invoice and the transactions not registered before. The payments for the next step are chosen: all new ones shown with a match from a limit (70 % from the start, the limit and whether it is used are saved for the next import in `localStorage` `invoicePaymentImportLimit`, not the _Kanske registrerad_), and single rows checked or unchecked by hand to take one below the limit or leave out one above. Each invoice is chosen for one payment only (not a correction): the one chosen by hand, else the best match; checking another payment of a chosen invoice asks first, with the payment it replaces and its match (the choices by hand stay when the limit or the filters change, a payment chosen by hand stays chosen when the filters hide it). A transaction already in the history (the same date, amount and voucher, `Fortnox ver A935: Name` in the comment) is _Registrerad_, a payment of the same amount within a week without voucher (e.g. Swish on the web) _Kanske registrerad_. 3. _Koppla_: the chosen transactions with their invoice, filled in automatically where the match is good enough (at least 50 % and the name or the message must match, never the amount only; the best pairs first, so two payments don't take the same invoice). The invoice, the amount (a payment can be split over several invoices) and whether a payer outside the family is saved can be changed, with the status after. A negative amount (a correction in the bookkeeping) lowers what is paid. At most 0,50 kr left or paid too much is öresavrundning: the invoice is paid (`invoiceRounding()` in `php/include/invoices.php`, also for Swish and a changed amount). 4. _Spara_: a summary, then `iType=REGISTER_PAYMENTS`; a payment already in the history is skipped, so the same file can be read again. The payers outside the family (e.g. a grandparent) are saved in `INVOICE_PAYERS` and found by name the next time (the list can be cleaned in step 1), needs the last part of `sportclub_patch_2.8.sql`.

### 1. Database

Run `mysql/patches/sportclub_patch_2.6.sql` (a new database gets the same from `userTables.sql` and `invoiceTables.sql`). The group _Ekonomiansvarig_ (8000) is created, add the economy responsible to it under _Users_.

### 2. Swish Handel

The API needs **Swish Handel** (Swish for merchants), not Swish Företag. Ask the bank for a Swish Handel agreement on the club's Swish number (or a new number), and to register a certificate administrator (a person with BankID). Then:

1. Log in to [Swish Certificate Management](https://portal.swish.nu/) with BankID (the person the bank has registered as certificate administrator).
2. Create a certificate signing request (CSR) on the server or your computer, e.g. `openssl req -new -newkey rsa:4096 -nodes -keyout swish.key -out swish.csr`, upload the CSR and download the certificate (PEM). Keep `swish.key` secret, it never leaves the server.
3. Download `Swish_TLS_RootCA.pem` from [developer.swish.nu](https://developer.swish.nu/).
4. Put the files outside the web root (e.g. `/home/yourclub/swish/`), permissions 0600.
5. The certificate is valid for two years, create a new one before it expires.

**Test first** in the Swish test environment (MSS): the test certificate and the test Swish number `1234679304` are on [developer.swish.nu](https://developer.swish.nu/) under _Test environment_, and `GetSwishApiUrl()` is `https://mss.cpc.getswish.net/swish-cpcapi/api`. No money is paid in MSS, the payment is paid automatically after a few seconds.

### 3. The server

In `php/include/swishKeys.php` (permissions 0600, like `oauthKeys.php`):

- `GetSwishPayeeAlias()` - the Swish number of the club, only digits. Empty turns Swish off (the invoices still work, they are marked as paid by the economy responsible).
- `GetSwishApiUrl()` - production or test (MSS).
- `GetSwishCertificateFile()`, `GetSwishKeyFile()`, `GetSwishKeyPassword()` and `GetSwishCaFile()` - the certificate, the key and the root certificate above.
- `GetSwishCallbackUrl()` - `https://yourclub.com/invoices/swishCallback.php`. Swish posts the result there, it must be https on port 443 with a valid certificate. The callback is never trusted, the server asks Swish about the payment with the certificate before the invoice is paid.
- `GetInvoiceEmailFrom()` - the sender of the invoices and the reminders (its address is `{epost}` in the templates), e.g. `OK Orion <ekonomi@okorion.com>` (an address on the same domain as the server, otherwise the emails are often stopped as spam).
- `GetInvoiceWebUrl()` - the page with _My invoices_, `{länk}` in the mails, e.g. `https://yourclub.com/invoices`.

PHP needs the `curl` extension.

The account the invoices are paid to is in `php/include/paymentAccount.php` (permissions 0600, committed with empty values, fill them in on the server only), not in the club config file that is sent to every browser:

- `GetPaymentAccountType()` - `Bankgiro` or `PlusGirot` (the account and the QR code for the Swedish bank apps).
- `GetPaymentAccount()` - the bankgiro or plusgiro number, e.g. `123-4567`.
- `GetPaymentIban()`, `GetPaymentBic()` and `GetPaymentBankName()` - optional, for payments from abroad, shown on the invoices (IBAN, BIC/SWIFT and the name of the bank).
- `GetPaymentSwishNumber()` - the Swish number printed on the invoices, e.g. `123-456 78 90`.

The web page gets them when somebody logs in (`settings/jsonSettingsQuery.php` with `iKey: 'PAYMENT_ACCOUNT'`, a visitor who isn't logged in gets nothing), everyone who makes or pays an invoice is logged in. An empty value uses the one in the club config file, if there is one (a club that hasn't moved them yet), otherwise it isn't on the invoices. When they can't be loaded, an administrator or the economy responsible gets a warning with the cause and what the invoices get instead (the account in the club config, or none).

### 4. The club config file

```ts
invoice: {
  ...
  url: 'https://yourclub.com/invoices/invoices.php', // remove to turn off the invoices on the web page
  invoiceFee: 3 // the invoice fee added to every invoice
},
```

The account (`account`, `accountType`, `iban`, `bic`, `bankName` and `swishNumber`) can still be set here, but it is sent to every browser, put it in `php/include/paymentAccount.php` instead (above).

## Menu order

An administrator drags the top level of the menu in the order that everyone sees, under _My pages → Administration → Menu order_. Dividers can be moved, added and deleted. _My pages_ (logged in) and _Login_ (not logged in) share the same place. New menu items (a new page, folder or module) are put after the item before them in the default order. _Reset to default order_ and save goes back to the default order, then new menu items keep their default place.

### 1. Database

Run `mysql/patches/sportclub_patch_2.7.sql` (a new database gets the same from `settingsTables.sql`).

### 2. The club config file

```ts
settings: {
  queryUrl: 'https://yourclub.com/settings/jsonSettingsQuery.php',
  saveUrl: 'https://yourclub.com/settings/save.php'
},
```

Without `settings` the menu is shown in the default order. If the order can't be loaded (e.g. the patch isn't run), the menu is shown in the default order and a warning with the url is written in the console of the browser.

## Buy maps

Anyone (no login needed) buys the orienteering map as a PDF under _Buy map_, paid with Swish (the same Swish Handel as [Invoices and Swish](#invoices-and-swish)), or with an invoice when logged in (see _Pay with an invoice_ below). The whole PDF is made on the server from the tiles on disk, so the best zoom level only needs to be on the server (permissions 0600, nobody can download it from the web).

1. **Map only, or a training package** - a package has courses. When the club sells more than one map (`layerIds`), the buyer chooses the map, a package has its own. Each card looks like a button and tells clearly when the maps are drawn (_The map is drawn 2008–2024_, from the areas of the map, see _Map areas_ below; for a package the areas under its courses), and the lowest price of the older maps when there is a break year.
2. **Map only: paper and extent** - A4 or A3, portrait or landscape, the scale (1:15 000, 1:10 000, 1:7 500, 1:5 000, 1:4 000 or 1:3 000), the quality (about how many MB a page is, estimated in the browser from the pixels of the zoom level, and the same piece of the map in the zoom level of each quality side by side, to compare) an optional title (at most 50 characters) and _Fill with OpenStreetMap where the orienteering map is not drawn_ (see _OpenStreetMap_ below, also for a training package). Then the pages across and down (at most 3 × 3), dragged in the map (or click in the map). The pages overlap 10 mm. A page without any tiles in the chosen quality (the best zoom level is often not everywhere) is red and can't be bought (also with OpenStreetMap, a page of only OpenStreetMap isn't sold). Each page shows the years its maps are drawn, and _Older map_ when it has the price of the older maps.
3. **Training package: courses** - the buyer adds courses, each with its paper, orientation (_best_ = fewest pages, portrait or landscape), scale and number of copies. The same course can be added several times, e.g. in another scale. The server places the pages around each course with at least 5 mm (`$cMAP_EXPORT_COURSE_MARGIN_MM`) from what is drawn (the pixels of a PNG that aren't transparent, the controls with their circles and numbers of IOF XML, the course of an OCAD file as it is drawn) to the edge of the map. A course costs per course, however many pages it gets (the price of one page): more pages to fit it, or the parts of a course with map exchanges. Each part of an OCAD course with map exchanges gets its own pages (its own grid, all in the same orientation), printed one after the other, and the frame says _Sida 2 av 3_ over all of them. An OCAD course with layouts (see below) is only sold in the scales and papers the administrator chose, with the pages and the control description where the administrator placed them, each page in its own orientation.
4. **Quality** - normal (`$cMAP_EXPORT_ZOOM_BASE`, e.g. zoom level 16) or high (`$cMAP_EXPORT_ZOOM_GOOD`, e.g. 18), the same for the whole purchase. A lower zoom level is used when it still gives more than `cMAP_EXPORT_ENOUGH_DPI` (500) on the paper, e.g. 17 instead of 18 at 1:15 000.
5. **Pay** - a preview of all pages (made on the server, the same as the PDF, with _EJ BETALD_ at 45 degrees over the map, about ten on a page, until it is paid), the price of each choice and the total. The buyer pays per print: `pages × (base price + (copies - 1) × extra copy)` for each choice, the first copy is in the base price. The prices are set per quality and paper, 0 kr is free (no payment). With a break year (the map without courses) every page gets its own price: a page where less than 25 % of the whole page is drawn after the break year has the price of the older maps, the others the normal price. The buyer then sees each page with the years of its maps, _Older map_ or _Newer map_ and its price. The frame of every page tells what is paid for: _Betald 2026-11-29 av 070-123 45 67, 110 SEK (3 kopior)_ and the payment id. Without Swish only free maps can be downloaded. An administrator (logged in) pays as anyone with the button (Swish or an invoice), or chooses _Hämta kartan utan att betala_ in the menu of the button (the arrow, `asAdmin` of `ORDER`; an older web that doesn't send it gets the map without paying as before) and doesn't need Swish: the map is downloaded right away, the frame says _Uttagen av administratör 2026-11-29 (3 kopior)_ and the purchase has the status _Administrator (not paid)_.
6. **Download** - each choice is a PDF of its own (print the A3 maps on the A3 printer), the server makes one page at a time (with a progress bar). The payment id (e.g. `K123`, also in the Swish message) is shown, and the purchases are remembered in the browser. A buyer who is logged in has the maps on every device, with any of the logins of the person: the order saves the user (Eventor) and the Google/Facebook account (`MAP_ORDERS.USER_ID`, `OAUTH_ID`), _My maps_ shows the maps of the user and of every Google/Facebook account linked to the user (or of the Google/Facebook account without a member), and the maps bought in the browser before the login (without an owner) become the person's (`iType=MY_ORDERS`). An administrator finds a purchase by the payment id, the Swish id or the Swish reference under _Map sales → Purchases_ and downloads each map.

**Pay with an invoice**: instead of Swish the buyer chooses _Invoice_ in the pay step (needs a login, a member or Google/Facebook, and `GetInvoiceEmailFrom()` of the server, see [Invoices and Swish](#invoices-and-swish)) and enters an email address (the one of the login from the start). The order (`iType=ORDER` with `paymentMethod: 'INVOICE'`, `email` and `dueDays`, the `daysToDueDate` of the club) gets the payment id as the invoice number and the message of the payment (e.g. `K123`, no invoice fee). The browser makes the invoice as the other invoices of the club (`src/utils/pdfMapInvoice.ts`: the payment QR codes, IBAN and BIC/SWIFT, then a page with the low resolution preview of each page, smaller with more than six pages so the mail is at most a few MB) and the server mails it as an attachment (`iType=SEND_INVOICE`, once per order), the buyer can also download it. At most 50 invoices per email address and day (`MAP_EXPORT_INVOICES_PER_DAY`). The administrator sees the invoice purchases under _Map sales → Invoice purchases_ (the unpaid first, the overdue ones red, whether the invoice and the link are sent) with a badge of the unpaid ones in the menu (counted at the login, `unpaidMapInvoices`). When the payment is seen on the account, _Paid – send link_ marks the purchase as paid and mails the buyer a link to download the maps (`iType=INVOICE_LINK`, the link is `/shop?order=…&token=…` of the web site of the administrator), the link can be sent again. An unpaid purchase made by mistake can be deleted (`iType=DELETE_INVOICE_ORDER`, not a paid one). Unpaid invoice purchases are kept until they are deleted (unpaid Swish purchases are removed after a week). Needs the `PAYMENT_METHOD` part of `sportclub_patch_2.8.sql`, without it only Swish is offered.

**Printed by the club**: in the pay step the buyer chooses _A PDF you print yourself_ or _Printed by the club_ when the package (or the map without a course) has a price per print. The copies are then the runners (the map, or each course, printed for each of them) and the price is `runners × price per runner` whatever the paper and the number of pages (`delivery: 'PRINT'` in `QUOTE`, `PREVIEW` and `ORDER`). The buyer enters the date of the training (at least the days before of the package, at most a year ahead), who fetches the maps (name and phone) and an optional message, and pays with Swish or an invoice as usual. The buyer can't download the PDFs (they aren't in _My maps_); the responsible of the package gets one email with the order (`sendMapOrderPrintMail` in `invoices.php`, `MAP_ORDERS.PRINT_MAIL_SENT_DATE`): when it is paid with Swish, when the invoice is sent (printed before the invoice is paid, the frame says _Faktura K123_), or right away when it is free or ordered by an administrator. The email has a link to download the PDFs with a token of its own (`PRINT_TOKEN`, `/shop?order=…&token=…`, the shop is `$cMAP_EXPORT_SHOP_URL` of the server or `/shop` on the site of `GetInvoiceWebUrl()`), the purchase is also under _Map sales_ with the tag _Printed for 2026-12-20_ (orange until the email is sent). For an invoice, _Paid – send receipt_ marks it paid and mails a receipt instead of a link. The settings (_Printed maps_: on/off, price per print, days before the training and the email of the responsible) are on the tab _Prices_ for the map without a course (the setting `MAP_EXPORT_PRINT`) and in each package (`MAP_PACKAGES.PRINT_PRICE`, `PRINT_DAYS`, `PRINT_EMAIL`), printing needs both a price and a responsible. Needs the `PRINT` part of `sportclub_patch_2.8.sql`, without it the tab tells it and only PDFs are sold. Under _Fakturaköp_ the administrator also sees every printed map that is paid (with Swish, an invoice or free) and sets its status, _Beställd_, _Betald_, _Utskriven_ or _Levererad_ (`MAP_ORDERS.PRINT_STATUS`, `SET_PRINT_STATUS`): _Betald_ of an unpaid invoice is the same as _Betald – skicka kvitto_ (it is paid and the buyer gets the receipt), a Swish payment sets it by itself. Every change is saved with when and by whom (`MAP_ORDER_HISTORY`, `PRINT_HISTORY`, shown with the history button), an order from before the status is _Beställd_ when unpaid, else _Betald_. Needs the last part of `sportclub_patch_2.8.sql`, without it the status is shown but can't be changed.

**Map with tracks**: when the club has running or ski tracks (`MAP_TRACKS`, drawn under _Map_ → tracks, `CONFIG` returns them as `tracks`), the first step has the card _spårkarta_. The buyer chooses the same as for the map only (map, frame, paper, scale, quality, OpenStreetMap, title, copies) and the tracks (each track centre can be chosen at once), the orientation also _Bäst_ (each page its own). The buyer chooses _Alla spår tillsammans_ (all tracks on as few pages as possible, whatever their track centres; a part for each track centre only when they don't fit together) or _Ett spår per sida_ (a part for each track, its pages show only that track). The pages are placed in the browser as the pages of an OCAD course (`trackLayout.ts` → `autoCourseLayout`), the tracks drawn in 1 mm pixels (3 mm wide lines), the fewest pages (split in pieces or a grid when they don't fit on one, at most `maxCols × maxRows` pages for each part) with as close to 300 m to the edge as possible, and the legend (a row per track, as a control description with `corner: true`) only in a corner of the map (or right beside what the frame reserves there) where it covers the least of the tracks. The pages are shown in the map (they can't be dragged) with the tracks. The order has `trackIds` and `trackPages` (the part, orientation, middle in Mercator, the place of the legend and the `trackIds` drawn on the page); the server checks them (`mapExportValidTracks`, `mapExportValidTrackPages`: at most 30 tracks, at most the pages of the map, the middles inside `cMAP_EXPORT_EXTENT`) and uses them as the pages of a course layout. The price is the one of the map: per page and paper (with the older maps of a break year), copies as for the map. The tracks are drawn from the database on every page (`mapExportTracksSvg`, over the map, clipped to it) as on the map of the web: two 0.45 mm lines in the colour of the track (the first fill of its symbol) 1.5 mm apart, its symbol every 50 mm, a line across it and the kilometres at each km on the ground, and the finish flag; the first track of the order on top. The legend has the tracks seen on the page (the symbol, the two lines, the name and the length, on white with a thin frame), in colour (`mapExportTrackLegend`, `mapExportPlacedDescriptionSvg`). The server places it when the order is checked (`mapExportPlaceTrackLegends`, saved with the pages, so the preview and the PDF are the same; the place of the web is only its guess when it places the pages): in a corner of the map, never over what the frame reserves (the copyright, the waves and the shield of OK Orion); where the frame has something in the corner it is moved along each edge (down/up and right/left) until it is free. Of these places, in this order: not over a track (1.5 mm), a corner without the orienteering map (the tiles of the preview zoom level are transparent there, `mapExportMapShare`), the farthest from the tracks (5 mm steps), the least of the map in 5 mm around it. The frame has the track centres under the title. A symbol is drawn only when it is a valid SVG (as an advertisement, `mapExportValidAdSvg`), else the track has no symbol on the paper.

**Training packages** (_My pages → Administration → Map sales_): name, description, the group (_Training packages_ or _Older ranking events_, the heading the package is shown under when the map is bought, after the map only and the map with tracks; `PACKAGE_GROUP`, the last part of `sportclub_patch_2.8.sql`, without it every package is a training package and only that group can be saved), the map (when there are more than one), the base scale (_Grundskala_: chosen from the start for new courses and for the XML/PNG courses, the cards of the packages show the scales the courses are sold in, `packageScales`), the diameter of the control circle, the prices, shown or hidden. The courses get a name and a difficulty (the colours of the results: green, white, yellow, orange, red, purple, blue, black), from:

- **IOF XML 3.0** - exported from OCAD (_Course setting → Export → Courses, IOF XML 3.0_), Purple Pen or Condes. The map must be georeferenced (the controls need lat/lng). The web page draws the courses in purple (in the order of the colours below): start, control circles with numbers (`3/7` for a control visited twice), straight lines between the controls and finish. Bent legs, forbidden areas, marked routes, control descriptions and other text are not in IOF XML, use a PNG for that.
- **OCAD course setting file** (`.ocd`, OCAD 12 or later) - read in the browser of the administrator (`src/components/mapExport/ocad`, a TypeScript port of the reader of the skill `ocad_to_svg`) and drawn as SVG as in OCAD: the course symbols of the file (start, control, finish, marked route, map exchange, forbidden areas with their hatch, ...), the course lines and the control numbers where the course setter put them (the layout objects of the course, a leg without them is a straight line), the numbers go on over the map exchanges. The courses are the courses of the file (the `x` in a course is a map exchange, a new part), a list without a start (e.g. for placing the controls) isn't chosen from the start. **Replacing a course** (a new version of the file): a course of the file with the same name and as many parts as an OCAD course of the package replaces it (_Ersätter_ in the list, `replacedCourse`, `courseId` to `SAVE_SVG_COURSES`): its SVG, control description, relay, length and climb are replaced, its pages and the places of the control descriptions in every scale and paper, its white areas, template and advertisements stay. Cut control circles are drawn with their gaps (each point after the first of the control object is a gap: its start and end angle in tenths of a degree, `circleGaps`), cut course lines are their pieces. Texts, white masks and registration marks are not drawn. The **control description** of each part is drawn with the control description symbols of the file (`ocadDescription.ts`): the event (the course setting string 1031), the course with its length and climb, the start, each control with its number, code and the columns C-H from the course setting object (`c`, `d`, `e`, `g`, `h` are symbol numbers as `1.009`, a value with fewer decimals is only the kind of feature; `s` is the dimensions in F), marked routes with their length, the map exchange and the finish (marked or not, with the distance), thin lines, thick lines every third control and between C/D and F/G. The symbols are drawn for a 5 mm box, the SVG is in boxes (8 across, one box per row) so it can be printed in any size. The map must be georeferenced in OCAD: SWEREF 99 TM and 12 00-23 15, UTM (WGS84, ETRS89, NAD83), ETRS-TM35FIN or Google Mercator, projected exactly to Google Mercator point by point. The SVG of each part is in Mercator meters from an origin (y down), so the symbols get the size of the scale of the file and larger in a larger scale, as when OCAD prints it. The server (`SAVE_SVG_COURSES`, `SOURCE_TYPE` `SVG`, the origin and the parts with their extent and SVG as JSON in `CONTROLS`) only accepts the elements and attributes of the course (`mapExportValidCourseSvg`), places the part on each page (`mapExportCourseSvgPart`), its colours in the order of the IOF (see _The order of the colours_ below), with the control description on a white background where the page says.
  - **Scales, pages and the control description**: when the OCAD file is read, the administrator chooses the scales the courses are sold in (the base scale of the package from the start, not forced: any scale can be unchecked, the courses can't be saved until at least one is chosen). For each scale the browser places the pages as well as possible on one paper (`courseLayout.ts`; A4, or A3 when the course doesn't fit on A4; the administrator chooses the paper of each scale and the course is sold in that scale only on that paper): the course is drawn in 1 mm pixels. A part that doesn't fit on one page is split along the course at controls (the start, controls and finish in order are saved with the part as `points`), so that every leg is whole on a page and two pages share the control where they meet: the fewest pages (at least 5 mm to the edge), then for each page the orientation and place around its piece of the course with as close to 300 m on the ground to the edge of the map as possible (`TARGET_MARGIN_M`) and the control description (6 mm rows, on every page) where it covers the least of the course, preferably outside the extent of the course. So the pages overlap as much as possible and aren't in a line. Portrait and landscape are mixed (_Blandat_), or all pages in the chosen orientation. Courses saved without `points` (a warning tells to upload the OCAD file again), or with a leg longer than a page, are split from what is drawn instead: by straight lines in any direction (12 directions, 10 places), the fewest pieces (up to 3) that each fit on a page with the most margin, each page put around its piece as above; a grid (the fewest pages spread over the course, the most overlap) only when it needs more pages. The control description has a 2 mm white edge around it and can be split in up to 4 columns side by side (_rader/kolumn_, `rowsPerColumn`: the first column has that many rows, the next columns the rest, each with its thick frame; all in one column from the start). The **anchor** is the corner of the description closest to a corner of the paper (`descriptionAnchor`): the first column is at its side and the next columns go inwards (a description at the right edge gives its rows to a column to the left), the columns are even at its edge (at the bottom edge they end at the bottom), and it stays where it is when the description gets larger or smaller (another row height, rows per column, or made smaller to fit a smaller map in another frame). The white follows the columns: when the last column is shorter the map is seen beside it, in the corner opposite to the anchor (`descriptionRectsMm`, also when the description is placed). It is drawn in black and white (`blackAndWhite`, also for courses saved before, on the server too) and never over what the frame reserves (`reserved` of each layout from the server: the copyright with the longest club line and OpenStreetMap, and `overMap` of the frame, e.g. the silhouettes of Karlskrona and the waves of OK Orion); in a corner it is put right beside them (0.5 mm). _Sidor och angivelse_ on the course in the admin opens the map of the course with its pages: add and remove scales (also the last one, then _Välj minst en skala_ and the layouts can't be saved), choose the paper of the scale (the pages are suggested again for the other paper; the pages of the first paper are kept until the layouts are saved, so going back gives them again, and only the chosen paper of each scale is saved: an older course with both papers keeps the first one of each scale when it is saved), orientation (_Blandat_, portrait or landscape, all pages suggested again) and part, drag the pages, add pages, click a page to turn it (portrait/landscape), remove it (at least one page for each part) or remove its control description, drag a control description (inside its page), make it larger or smaller (mm per row, the chosen page or all pages of the part), _Föreslå sidor_ and _Placera angivelserna_. A page, control description, advertisement, white area or hole is dragged or edited only when it is chosen (click it first; the description of the chosen page), else a drag pans the map, and a click beside everything chooses nothing. _Visa_ (Utan ram, then each frame of the club) shows the pages in another frame as they are printed: the map on the page of that frame around the same middle, the frame drawn by the server (`FRAME_OVERLAY`: the frame of a page without the map, with the longest copyright, `ADMIN` returns the layouts of all frames of the club with `mapX`/`mapY`) and the control description moved and made smaller as the server does; the pages are placed in the first frame (Utan ram) and can't be dragged in another frame. The control descriptions and the advertisements can be moved in a frame (an advertisement also made larger or smaller and turned), also out to the edge of the paper (a description over the frame, an advertisement under it); that is saved as a change from Utan ram for that frame (`frames`: the frame id => `dx`, `dy` in mm, `scale` and `rotation` for an advertisement), so what is moved in Utan ram moves in every frame, and _Som utan ram_ removes the change of the frame. **Advertisements** (_Reklam_): the pictures of the library (see _Advertisements_ below) are dragged to a page of the map (`defaultAdWidth`: as wide as the same picture nearest, on the page, else the course, else another course of the package; another picture covers as much as the average of the advertisements on the page, else the course, else the package; else a quarter of the map), click one to choose it, then it has handles in the map (only the chosen one): drag a corner to make it larger or smaller with the same ratio (the opposite corner stays), the round handle above it to turn it (whole degrees, 15° at a time with Shift), the red icon removes it; drag it to move it (`ads` of the page: `adId`, the middle in mm from the upper left corner of the map, `width`, `rotation`, `frames`, `onlyFrame`, `hiddenFrames`, at most 20 on a page). In Utan ram an advertisement is added to or removed from all frames; dragged to a page shown in a frame it is only in that frame (`onlyFrame`, not seen in Utan ram), removed in a frame it is removed only there (`hiddenFrames`, an advertisement of only that frame is removed). Each advertisement is printed on white that follows the outside of its logo with a 5 mm white edge, round outside the corners (`AD_BORDER_MM`, kept inside the map, in a frame inside the paper; `adShapeMm` in `adOutline.ts`, `mapExportAdShapeMm`), the picture clipped to it so the white around the logo in a PNG or JPEG is not drawn over the map. The outside of the logo (`outline` of the advertisement on the page) is the convex hull of what is seen in the picture (not transparent and not white, no holes and nothing bent inwards, at most 48 corners in parts of the picture): the dialog finds it from each picture when it is opened and saves it with the advertisements on the pages (no column in the database), without it the white is the whole picture. A course placed before gets it when its pages are opened and saved again. It is over the map and the course and under the frame (`mapExportCourseAdsSvg`, also under _EJ BETALD_): moved over the frame it is covered by it. The control description is drawn after the frame (`mapExportCourseOverlaySvg`). **White areas** (_Vita områden_, `whiteAreas` of the course, saved with `SAVE_COURSE_LAYOUTS`: `points`, the corners in Google Mercator, and `frames` with `dx`/`dy` in Mercator meters, at most 20): a polygon drawn on the map (click a corner at a time, double-click the last), its corners dragged (alt-click removes one) or the whole area moved (in a frame saved as a change for that frame, _Som utan ram_ removes it). It is on all pages of the course in all scales and papers: it covers the map with white under the course (`mapExportCourseWhiteSvg`, clipped to the map), the advertisements and the frame over it. **Holes in the frame** (_Klipp ett hål i ramen_, only in a frame, `frameCuts` of the page: the frame id => polygons with the corners in mm from the upper left corner of the paper, at most 20): in special cases a part of the frame is cut away; what is under the frame is seen there: the map and the course also outside the map rectangle, as in the admin, and the advertisements and white areas. The server clips the frame with an even-odd `clipPath` (`W* n` in the PDF) and draws the map (PDF and preview) in the rectangle around the map and the holes (inside the paper), clipped to the map and the holes (`mapExportMapArea`, `mapExportMapClip`; the course with the `clipPath` `mapClip` of the page). The holes are turned the same way as the map rectangle, so with the nonzero rule they are one area with it where they overlap. The vector tiles under the holes are kept too (`mapExportVectorCull` gets the larger pages). The page is drawn in this order: the map, the white areas, the course, the advertisements, _EJ BETALD_, the frame without its holes, the control description, the copyright. The layouts are saved in `CONTROLS` with the parts (`SAVE_COURSE_LAYOUTS`, `layouts`: scale, paper, orientation, pages with the middle in Mercator, the part, the orientation of the page and the place of the description (the upper left corner of its white edge in mm from the upper left corner of the map, mm per row, rows per column and the changes per frame, or null) and the advertisements). The quote uses the pages of the layout (`coursePages`), each page on its own; the description is made smaller and moved inside the map when the frame of the buyer has a smaller map than the frame of the club. A course without layouts (saved before) is fitted by the server as before. **Templates** (_Mall_ on the row of an OCAD course): _Dela mall med banor…_ chooses the courses of the package that share the template of the course (the same number of parts, at least one layout; a course that shared another template leaves it): the same pages, advertisements, control description sizes, scales, papers and white areas, changed together. The modal opens with all of them: _Bana_ (_Alla banor_, then each course) works as _Visa_ for the frames: in _Alla banor_ all courses are drawn and what is changed is the template; for a course its own control descriptions are shown (each course has its own, placed for it when it comes to the template) and a page moved, or an advertisement moved, made larger or smaller, turned, added or removed is only for that course (_Som för alla banor_ removes the change; in a frame an advertisement is changed in the frame for all courses). The template is saved with `SAVE_LAYOUT_TEMPLATE` (`template`: `courseIds`, `layouts` with `courseShifts` and `descriptions` per course on the pages and `courses`, `onlyCourse`, `hiddenCourses` on the advertisements, `whiteAreas`; `courses`: the layouts of each course made from it in the browser, checked as `SAVE_COURSE_LAYOUTS`), in `CONTROLS` of each course as `layoutTemplate` (only for the admin) next to its own `layouts`, so the buyers and the PDF use the layouts of each course as before. The row shows _Delad mall_ (the other courses on the tooltip) and the button that removes the link (`LEAVE_LAYOUT_TEMPLATE`, also when a course is deleted): the course keeps its pages as they are. _Kopiera mall till bana…_ copies the layouts and white areas of the course once to another course (not one that shares a template), the control descriptions are placed for that course and the modal opens to save it.
  - **Relay courses** (_Stafett_, `relay.ts`): a course with forks (`r3 v … v … q` in the course string, the variants A, B, C…) and leg variations (`l b1-4 … b2-3 … p`, parts that only some legs run, the legs 1 and 4, then 2 and 3; `L` the number of legs) is read as its structure (`nodes`: `"c:38"`, `"x"` a map exchange, only outside the forks, `{ v: variants }`, `{ b: [{ l: legs, n: nodes }] }`). Its parts have all variants, each start (with the point after it, for the triangle), control, finish, marked route, leg and number tagged (`data-p`), so the admin places the pages once for all maps. A map is a team on a leg: its variant code has a letter for each fork on the way of the leg (`relayPath`). The teams get their codes in order (`relayTeams`, the same for a team every time): every team runs every variant of a fork over its legs (each leg another variant, or every variant by some leg when there are more legs), and team after team the way that costs the least: on each leg each variant of a fork as often as possible, then each pair of variants of two forks (A at a fork, then A, B and C as often at the next; three legs and three forks of three variants: after 3 teams every variant once on each leg, after 9 teams every pair once). All ways of a team are tried, the cheapest first, at most 20 000. The rows of the control description without what changes (`rows` by key in row 0, the sizes of the texts and lines), the meters between the points (`dist`) and of the marked routes (`marked`) are saved with the course (`relay` in `CONTROLS`, checked by `mapExportValidRelay`). The buyer chooses the legs, the first team and the number of teams (`relay.maps`: team, leg and code of each map, at most 100; `copies` is the number of maps, the price as for copies); the server checks each code (`mapExportRelayPath`), the item has the pages of the course for each map one after the other (`relayMaps`, one print each), draws only the variants of the map (`mapExportRelaySvg`, with its numbers) and puts its control description together (`mapExportRelayDescription`, as `relayDescription`): _Lag 2, Str 3_ larger and the variant code (`ABC`) smaller first, then the rows with the numbers and the lengths of the map.
- **Georeferenced PNG** - exported from OCAD as a PNG with a world file (`.pgw`) in Google Mercator (WGS84) as the tiles (see [Make tiled open streetmap images from Ocad](#make-tiled-open-streetmap-images-from-ocad), _GIMP (course)_ for the transparency), e.g. 0.5 m/pixel. Exactly as in OCAD. Such an image is often 100 megapixels, too large for PHP, so the browser of the administrator cuts it in pieces of 1024 × 1024 pixels (the empty pieces are skipped) and uploads them one by one, with a small overview for the preview.

A package or course that someone has bought can't be deleted (the PDF must be possible to make again), the package is hidden instead.

**Advertisements** (_Map sales → Reklambilder_): the library of advertisements of the club, SVG, PNG or JPEG pictures (at most 5 MB) dropped there. SVG is best: it is drawn as vectors in the PDF, sharp in any size and the smallest (a PNG/JPEG is put in with all its pixels). The browser makes the SVG so the PDF draws it as it is seen (`adSvg.ts`): the style the browser computes (also from CSS classes, as Illustrator writes them) as attributes, `<use>` and `<symbol>` copied, a gradient as the average colour of its stops, masks, filters, scripts and linked pictures removed; the administrator is told what was changed (text is written in Helvetica, convert it to curves). The server accepts only what the PDF draws (`mapExportValidAdSvg`, no scripts, styles, links or entities) and serves the picture with a Content-Security-Policy. The pictures are saved in `MAP_ADS` (`iType=SAVE_AD`, `ADS`, `DELETE_AD` for the administrator, the picture by GET `iType=AD_IMAGE&adId=`) and dragged to the pages of the OCAD courses (see above). A picture removed from the library is no longer printed on the pages it was on. Needs the `MAP_ADS` part of `sportclub_patch_2.8.sql`, without it the tab tells it.

**Map areas** (_Map sales → Map areas_): the administrator draws the areas of each map in the map (a click per corner, double-click the last one, the corners can be dragged afterwards) with the year the area is drawn and an optional name (`MAP_AREAS`, the polygon as lng/lat). The areas may overlap, the newest year counts where they do. From them:

- the buyers see when the maps are drawn in the first step (the first and the last year of each map)
- every page gets `© OK Orion 2008–2024` at the bottom right of the map (9 pt, on a little white): the first and the last year of the map areas seen on at least 10 % of the orienteering map seen on the page (`MAP_EXPORT_YEAR_MIN_PERCENT`; 48 × 48 points on the map of the page, the newest area at each is the one seen, of the points where an area is, not the rest of the map rectangle). The same for all maps: the map only, the courses and the map with tracks. The years are saved with the order, so a PDF made again later is the same. The club is set on the same tab (empty = `cMAP_EXPORT_TITLE`).
- the **break year**: a page where less than 25 % of the whole page is drawn after the break year has the prices of the older maps (`MAP_EXPORT_NEW_MIN_PERCENT` in `php/include/mapExport.php`, the newest area counts where they overlap) (set on the same tab, base price and extra print per quality and paper, what is sold follows the prices of the map). Only the map without courses, a training package has its own prices. A page without any area has the normal price.

**OpenStreetMap** (when the buyer chooses it): where the orienteering map isn't drawn (a missing tile, or the transparent pixels of a tile at the edge of the map) OpenStreetMap is drawn instead of white. The tiles of the orienteering map with holes are found while the map is drawn (each tile in a small copy of 16 × 16 pixels, which also tells how many pixels of the page are holes), only the OpenStreetMap tiles over them are downloaded. OpenStreetMap is drawn on a page only when at least 100 m² of it (on the ground) is seen (`MAP_EXPORT_OSM_MIN_AREA` in `php/include/mapExport.php`), else nothing is downloaded and the few holes are white. In the PDF the map is drawn with the almost white colour `#FFFEFF` where it isn't drawn, that colour is transparent (a colour key mask), and the OpenStreetMap tiles are one image under it at their own zoom level (about 200 dpi on the paper, `$cMAP_EXPORT_OSM_DPI`, so the text of OpenStreetMap is about as large as on a screen and the PDF stays small). Under the vector maps there is no OpenStreetMap. A page where OpenStreetMap is seen (at least 100 m²) gets `© OpenStreetMap contributors` at the bottom right of the map, 10 mm to the right of the copyright of the club, each on its own little white. A frame can move the copyright (`attributionRight`, `attributionBottom` in its layout, e.g. above the waves of OK Orion and to the left of the silhouette of Karlskrona). The tiles are saved in the cache directory (`osm/{z}/{x}/{y}.png`) for `$cMAP_EXPORT_OSM_CACHE_DAYS`; when a tile can't be downloaded the preview tells why (the host, HTTP status or error) and that part is white. Follow the [tile usage policy](https://operations.osmfoundation.org/policies/tiles/) of tile.openstreetmap.org (a User-Agent that tells who you are, saved tiles, the attribution), or use another tile server.

**Georeference of the PDF**: the PDF has no layers (optional content). It had them (the base maps, the course and the advertisements) until 2026-12-08, but PDF readers drew the lines in the wrong order with them, so everything is drawn in the order of the page. Every page is georeferenced (ISO 32000 geospatial, the Adobe extension level 3): the map rectangle of the page is a viewport with the latitude and longitude of its corners in EPSG:3857 (the projection of the tiles, so the map is exactly linear in it), so the PDF can be used with GPS in e.g. Avenza Maps, and opened in QGIS/GDAL. The PDF is version 1.7.

**The frame** is different for every club, and a club can let the buyer choose among several: each frame has an id, the name of a file in `php/include/mapExportFrames` (e.g. `okorion.php` with the class `MapExportFrame_okorion`). The frames the buyer chooses among are in the club config, `mapExport.frames` with the id and the name per language (e.g. `{ id: 'karlskrona', name: { sv: 'JWOC 2026 Karlskrona', en: 'JWOC 2026 Karlskrona' } }`), the first one is chosen from the start. The buyer sees an A4 page of each frame over the map side by side (made by the server from the tiles at the example of the layer, GET `iType=FRAME_EXAMPLE`, saved in the cache directory) and clicks one. The server makes only the frames it has (and `cMAP_EXPORT_FRAMES` when it is set), the frame is saved with each choice of the order. `cMAP_EXPORT_FRAME` is the frame when none is chosen (and of the orders made before there were frames). `default.php` works for every club (the logo, the title, the scale with a scale bar, the page and what is paid for). `okorion.php` is made from the frame of OK Orion (drawn in OCAD for A4 1:7 500, the shapes are copied into the file), the stars and the waves are repeated over the width so it works on A4/A3, portrait and landscape. `karlskrona.php` is the frame of JWOC 2026 Karlskrona (from `Karlskrona RAM.pdf`): the silhouettes of the town are traced to vectors from the images of the PDF, with a smooth 4 mm white edge around them, the map goes to the frame and the bar elsewhere. The title in the band is the club (`cMAP_EXPORT_TITLE`), the training package or the name the buyer gave the map, with the course and the page under it, in capital letters. The frames are 5 mm from the edge of the paper, most printers print all of it (HP and Brother laser about 4.2 mm, inkjet 3-5 mm). A frame decides where the map is on the page (`layout`) and draws the frame as SVG in mm (`svg`), the same SVG is the preview in the browser and is drawn in the PDF by `php/include/mapExportPdf.php` (paths, shapes, text in Helvetica, PNG/JPEG images, groups, transforms, clip paths, opacity and multiply).

### 1. Database

Run `mysql/patches/sportclub_patch_2.8.sql` (a new database gets the same from `invoiceTables.sql` and `mapExportTables.sql`). A Swish payment is then for an invoice or for a map. When the patch was run before the map areas were added, run only that part (`MAP_AREAS`), without it the areas can't be saved (the tab tells it) and the maps have no years. The same for the later parts at the end of the patch (`MEMBER_HANDLED` and `OLD_AMOUNT` of the invoices, `MAP_ADS` of the advertisements, `PAYMENT_METHOD` of the maps paid with an invoice, `DELIVERY` of the printed maps, `INVOICE_PAYERS` and `EMAIL_SENT_DATE` of the payments from the bookkeeping and the emailed invoices).

### 2. The server

The configuration is at the top of `php/mapExport/mapExport.php`:

- `$cMAP_EXPORT_LAYERS` - the maps that can be bought, the layer id (as in `layerIds` in the club config) => the tiles on the server, e.g. `'OrienteeringTileLayer' => '/home/yourclub/public_html/maptiles/orienteering/wgs84/{z}/{x}/{y}.png'`
- `$cMAP_EXPORT_ZOOM_BASE`, `$cMAP_EXPORT_ZOOM_GOOD` - the zoom levels of the normal and the high quality (e.g. 15 and 18), `$cMAP_EXPORT_ZOOM_PREVIEW` the lowest zoom level with the real map (14)
- `$cMAP_EXPORT_VECTORS` - per layer the vector maps, e.g. `'OrienteeringTileLayer' => '/home/yourclub/public_html/maptiles/orienteering/wgs84/svg/{z}/{x}/{y}.mxv'`, `$cMAP_EXPORT_VECTOR_ZOOM` (15) the zoom level of their tiles and `$cMAP_EXPORT_VECTOR_MIN_ZOOM` (17) from which zoom level they are used (see _Vector maps_ below)
- `$cMAP_EXPORT_EXAMPLES`: per layer the place (lng, lat) and the size in metres of the example of the zoom levels, made from the tiles (GET `iType=EXAMPLE`) and saved in the cache directory
- `$cMAP_EXPORT_SCALES`, `$cMAP_EXPORT_DEFAULT_SCALE`, `$cMAP_EXPORT_MAX_COLS` and `$cMAP_EXPORT_MAX_ROWS` (3 × 3, also for a course that is placed on its pages), `$cMAP_EXPORT_OVERLAP_MM` (10), `$cMAP_EXPORT_COURSE_MARGIN_MM` (5, from the course to the edge of the map)
- `$cMAP_EXPORT_EXTENT` - where the map is (lng/lat), the middle of the pages must be inside
- `$cMAP_EXPORT_FRAME`, `$cMAP_EXPORT_FRAMES`, `$cMAP_EXPORT_TITLE`, `$cMAP_EXPORT_COPYRIGHT`, `$cMAP_EXPORT_LOGO_FILE` - the frame
- `$cMAP_EXPORT_CACHE_DIR` - where the PDF files are saved, outside the web root, removed after `$cMAP_EXPORT_CACHE_DAYS` (made again from the purchase when needed)
- `$cMAP_EXPORT_OSM_URL` - the OpenStreetMap tiles (`https://tile.openstreetmap.org/{z}/{x}/{y}.png`, `''` = the buyer can't choose OpenStreetMap), `$cMAP_EXPORT_OSM_USER_AGENT` (`''` = `sportclub map export (your host)`), `$cMAP_EXPORT_OSM_CACHE_DAYS` (30, at least 7) and `$cMAP_EXPORT_OSM_DPI` (200). PHP needs curl or `allow_url_fopen`.
- `$cMAP_EXPORT_SHOP_URL` - the shop on the web site, e.g. `https://yourclub.com/shop`, in the email to the responsible of the printed maps (`''` = `/shop` on the site of `GetInvoiceWebUrl()`)

PHP needs GD (with PNG and JPEG) and zlib, PHP 7.4 and later. A page at zoom level 18 takes about 5 seconds and 15 MB (A4), the memory is at most about 60 MB. The prices are set on the web page (_Map sales → Prices_), the zoom levels only on the server.

**Vector maps** (the high quality, sharper and smaller): the OCAD maps are made into vector tiles that are used instead of the PNG tiles from `$cMAP_EXPORT_VECTOR_MIN_ZOOM` (17, i.e. the high quality: zoom level 18, or 17 for 1:15 000). The PNG tiles are still used where there is no vector map (e.g. older maps that only are PNG), clipped away under the vector maps, and they aren't read where the vector maps cover them completely (each tile has 8 × 8 cells, the PNG tiles of zoom level 18, that tell it). A page of a vector map is about 1-3 MB instead of 15-40 MB, and the lines, the symbols and the text are sharp at any size.

1. Make an SVG of each OCAD map (the Claude Code skill `ocad_to_svg` in `.claude/skills`, the OCAD folder → the SVG folder; the skills ask for the folders once per computer and remember them in `.claude/skills/map_paths.local.json`): only the visible symbols, in the drawing order of OCAD, Google Mercator.
2. Cut all of them into tiles of zoom level 15 (about 1 × 1 km): `python .claude/skills/ocad_to_svg/svg_to_tiles.py` → `<tiles>\svg\15\{x}\{y}.mxv`, next to the zoom levels of the PNG tiles. A tile is the PDF operators of the maps in it (zlib), the patterns of the area symbols and the part of the tile the maps cover. `index.json` lists every tile with its size and how much of it the maps cover: CONFIG sends it to the web (`vectors`), which shows the size of a page and how much of the map is vector graphics. Where two maps overlap, the newer one (the date in the name) is drawn and the older one is clipped away under it.
3. Upload the folder `svg` next to the zoom levels on the server (e.g. `maptiles/orienteering/wgs84/svg`) and make it readable only by the server: `chmod 700` on the folders and `chmod 600` on the files (`find svg -type d -exec chmod 700 {} \;` and `find svg -type f -exec chmod 600 {} \;`).

Course PNGs are laid over the vector map as images (multiplied), the IOF XML courses as before.

**The size of the PDF**: where there is a vector tile no PNG tile is drawn (the vector maps are the maps there, outside their cover the paper is white; with OpenStreetMap the PNG tiles there are only read for its holes), so a page of the vector maps has no raster at all. Each vector tile is a Form XObject that is in the PDF once and drawn by every page that shows it (`MapExportPdfPage::form`, the pages of a course and the maps of a relay share them), with its patterns and opacities in its own resources. What no page of the item shows and what is under the white areas of the course is left out of it (`mapExportVectorCull`, `mapExportCullOperators`: a path whose points are outside all pages or completely inside a white area). The white areas aren't drawn in the PDF: they clip the map away (`mapExportWhiteClip`), in the preview they are white over the map image. The coordinates of the tiles are 0.1 m. A course at A3 1:10 000 on Persmala (2 pages) went from 39 MB (20 MB raster, 19 MB vectors) to about 8 MB.

**The order of the colours (IOF, Map Specifications: Printing and Colour Definitions)**: a course at 1:4000 or 1:3000 is printed as a sprint (ISSprOM 2019-2), every other scale as a forest course (ISOM 2017-2) (`mapExportIsSprint`). From the bottom: the map, the white areas of the admin, (forest) the white for the course overprint, the lower purple (circles, lines, start, finish), the colours of the map over the lower purple (black 100 %, green 100 % point symbols, in a forest course also the blue and brown 100 % line and point symbols and the dark green lines), (sprint) the white for the course overprint, the upper purple (e.g. forbidden areas), the advertisements, the frame, the control description and the control numbers on top of everything (also over the frame up to 5 mm from the map, `MAP_EXPORT_NUMBER_MARGIN_MM`). The skill `ocad_to_svg` tells each colour of a map by its CMYK and its name (`overprint.py`, `data-overprint` in the SVG, not by its place in the colour table: older maps have their old colours at the top of it), `svg_to_tiles.py` marks where each colour begins in the tiles (`%@L:<flags>`, PDF comments), and the server draws the colours of the map over the lower purple after the course (`mapExportSplitOverprint`, `mapExportDrawMap`, `<g data-pdf-insert="mapOver"/>`), not over the white areas. The OCAD courses tell the role of each colour (`data-o`: `white`, `lower`, `upper`, `number`, from the name of the colour in the course file: _Övre/Upper_ is the upper purple, white is white, the rest is lower; the control numbers are `number`), the IOF XML courses have the circles and lines lower and the numbers on top. The purple covers the map (not multiplied, it looked too transparent): where the map is PNG tiles (or the tiles were made before the markers) the black, blue and brown are under it. Courses saved before the roles are drawn covering over the whole map (upload them again). The preview in the browser is one image of the map, so it shows the course over the whole map.

### 3. The club config file

```ts
mapExport: {
  url: 'https://yourclub.com/mapExport/mapExport.php',
  layerIds: ['OrienteeringTileLayer'] // the tile layers (in map.layers) that can be bought, also in $cMAP_EXPORT_LAYERS
},
```
