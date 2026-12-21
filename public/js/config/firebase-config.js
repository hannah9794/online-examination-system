// Public Firebase web-app configuration (Firebase console → Project settings → Your apps).
//
// These values identify the Firebase project to the browser. They are NOT secrets:
// every visitor's browser downloads them. Data is protected by Firestore Security Rules.
// Never put service-account keys, CLI tokens or passwords in this repository.
//
// Until the real values are filled in, the site works only locally against the emulators.
export const firebaseConfig = {
  apiKey: 'REPLACE_ME',
  authDomain: 'REPLACE_ME.firebaseapp.com',
  projectId: 'REPLACE_ME',
  appId: 'REPLACE_ME',
};

// Project ID used with the local Firebase Emulator Suite. The "demo-" prefix guarantees
// the emulators never touch a real Firebase project.
export const EMULATOR_PROJECT_ID = 'demo-bsems';
