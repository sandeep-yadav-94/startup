import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { GoogleOAuthProvider } from '@react-oauth/google';
import { AppProvider } from './context/AppContext.tsx';
import { Capacitor } from '@capacitor/core';
import { googleWebClientId } from "./config";
import "leaflet/dist/leaflet.css"
import { SocketProvider } from './context/SocketContext.tsx';

export const utilsService =  "https://utils-service-todn.onrender.com";
export { realtimeService } from "./config";
export const riderService = "https://rider-service-mbgc.onrender.com";

if (!Capacitor.isNativePlatform() && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/push-sw.js").catch((error: unknown) => {
    console.error("Service worker registration failed:", error);
  });
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <GoogleOAuthProvider clientId={googleWebClientId}>
      <AppProvider>
        <SocketProvider>
          <App />
        </SocketProvider>
      </AppProvider>
    </GoogleOAuthProvider>
  </StrictMode>,
)

  
 

