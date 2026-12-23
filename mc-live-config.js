/* ============================================================
   Firebase config for the LIVE tournament view (remote spectators).
   These values are public (they ship in client code — access is controlled
   by the Realtime Database Rules, not by hiding them).
   Leave databaseURL EMPTY to turn remote live off (same-device only).
   ============================================================ */
window.MC_FIREBASE = {
  apiKey: "AIzaSyAaJGnH6SmhxcW8n39rkIm5qJJRExpD4hs",
  authDomain: "montclair-bg.firebaseapp.com",
  databaseURL: "https://montclair-bg-default-rtdb.firebaseio.com",
  projectId: "montclair-bg",
  storageBucket: "montclair-bg.firebasestorage.app",
  messagingSenderId: "736781304223",
  appId: "1:736781304223:web:42f016dc3859d58fb5bdaa"
};
