// Public Firebase web-app configuration (Firebase console → Project settings → Your apps).
//
// These values identify the Firebase project to the browser. They are NOT secrets:
// every visitor's browser downloads them. Data is protected by Firestore Security Rules.
// Never put service-account keys, CLI tokens or passwords in this repository.
//
// On localhost the site always uses the local emulators instead (see core/firebase.js).
export const firebaseConfig = {
  apiKey: 'AIzaSyCq5avS276AWgaIGXvGhWJhgfPEIO9esN8',
  authDomain: 'bsems-demo.firebaseapp.com',
  projectId: 'bsems-demo',
  appId: '1:821941533996:web:f354207b0128235a004089',
};

// Project ID used with the local Firebase Emulator Suite. The "demo-" prefix guarantees
// the emulators never touch a real Firebase project.
export const EMULATOR_PROJECT_ID = 'demo-bsems';
