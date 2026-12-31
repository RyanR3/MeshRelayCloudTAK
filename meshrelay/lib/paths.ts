// Paths on the MeshRelay server. Edit here only.

/** Answers who is signed in, as JSON */
export const WHOAMI_PATH = '/api/console/whoami';

/** Console WebSocket */
export const WS_PATH = '/ws/dispatch';

/** MeshRelay's own console */
export const COMMAND_PATH = '/command';

/** Page the sign-in window ends on: it closes itself and opens no console */
const AFTER_SIGN_IN = '/console-signed-in';

/** Starts single sign-on */
export const SSO_START_PATH = `/api/oidc/login?next=${AFTER_SIGN_IN}`;

/** Sign-in page for accounts with a MeshRelay password */
export const PASSWORD_LOGIN_PATH = `/login.html?next=${AFTER_SIGN_IN}`;

/** Where a unit's body cam plays from: `?agency=&unit=` */
export const BODYCAM_PATH = '/api/dispatch/bodycam';

/** Its video through the server, a WebSocket: `?agency=&unit=`, `&audio=0` for no sound */
export const BODYCAM_STREAM_PATH = '/api/dispatch/bodycam/stream';

/** The recordings of a day: `?date=&limit=`. One's sound is at `/<id>/audio` */
export const RECORDINGS_PATH = '/api/recordings';

/** MeshRelay's own page with one body cam: `?agency=&unit=` */
export const BODYCAM_PAGE_PATH = '/bodycam';
