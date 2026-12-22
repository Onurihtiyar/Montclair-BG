/* ============================================================
   Firebase config for the LIVE tournament view (remote spectators).
   Leave databaseURL EMPTY to keep the Live tab local-only (same device, no backend).
   To enable remote live viewing, create a free Firebase project, turn on the
   Realtime Database, and paste its config values below. (These keys are meant to
   be public — access is controlled by the database rules, not by hiding them.)
   ============================================================ */
window.MC_FIREBASE = {
  apiKey: "",
  authDomain: "",
  databaseURL: "",   // e.g. "https://montclair-bg-default-rtdb.firebaseio.com"
  projectId: "",
  appId: ""
};
