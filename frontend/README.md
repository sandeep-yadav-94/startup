# React + TypeScript + Vite

This template provides a minimal setup to get React working in Vite with HMR and some ESLint rules.

## Android app

The Android app uses Capacitor and the existing Vite frontend. From this directory, build and sync the web assets before opening Android Studio:

```sh
npm install
npm run build
npx cap sync android
npx cap open android
```

In Android Studio, build the debug APK from **Build > Build Bundle(s) / APK(s) > Build APK(s)**. The application ID is `com.pronex.app`; the Android Firebase app and `android/app/google-services.json` must use the same ID. The custom order sound is bundled at `android/app/src/main/res/raw/order_alert.mp3`. Native push registration is for merchant/rider accounts; the browser continues using Web Push.

Android launcher icons are generated from `src/assets/logo.png` into `android/app/src/main/res/mipmap-*`. Rider profile and ID-proof uploads are limited to 10 MB per image; the client and rider API enforce the same limit.

Android builds require JDK 21 for the native geolocation plugin; set Android Studio's Gradle JDK to a JDK 21 installation.

Native location access uses Capacitor Geolocation and requests Android location permission when a location feature is first used. Rider live-location updates run while the app is in use; background location is not requested.

### Android Google sign-in

The Android app uses native Google sign-in and sends its ID token to the auth service for verification. In the same Google Cloud project as the existing web OAuth client:

1. Create an **Android** OAuth client with package name `com.pronex.app` and the app's signing SHA-1 fingerprint. From PowerShell, get the debug fingerprint with `cd android; .\gradlew signingReport`; use the SHA-1 listed under the `debug` variant. Add a separate client for release signing (and the Play App Signing fingerprint when distributing through Play).
2. If the Google consent screen is in Testing, add the Google account used for testing as a test user.
3. Keep the web OAuth client ID in `src/config.ts` and set the auth service's `GOOGLE_CLIENT_ID` to that same web client ID. Deploy the auth service changes before testing native sign-in.

The Android OAuth client is identified by the package name and signing certificate; do not use its client ID as the frontend `webClientId`.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the ESLint configuration

If you are developing a production application, we recommend updating the configuration to enable type-aware lint rules:

```js
export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...

      // Remove tseslint.configs.recommended and replace with this
      tseslint.configs.recommendedTypeChecked,
      // Alternatively, use this for stricter rules
      tseslint.configs.strictTypeChecked,
      // Optionally, add this for stylistic rules
      tseslint.configs.stylisticTypeChecked,

      // Other configs...
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```

You can also install [eslint-plugin-react-x](https://npmx.dev/package/eslint-plugin-react-x) and [eslint-plugin-react-dom](https://npmx.dev/package/eslint-plugin-react-dom) for React-specific lint rules:

```js
// eslint.config.js
import reactX from 'eslint-plugin-react-x'
import reactDom from 'eslint-plugin-react-dom'

export default defineConfig([
  globalIgnores(['dist']),
  {
    files: ['**/*.{ts,tsx}'],
    extends: [
      // Other configs...
      // Enable lint rules for React
      reactX.configs['recommended-typescript'],
      // Enable lint rules for React DOM
      reactDom.configs.recommended,
    ],
    languageOptions: {
      parserOptions: {
        project: ['./tsconfig.node.json', './tsconfig.app.json'],
        tsconfigRootDir: import.meta.dirname,
      },
      // other options...
    },
  },
])

```
