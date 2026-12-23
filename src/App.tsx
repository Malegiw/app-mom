import { useEffect } from "react";
import { HashRouter, Route, Routes } from "react-router-dom";
import { AppShell } from "./components/AppShell";
import { NativeRecovery } from "./components/NativeRecovery";
import { RecorderProvider } from "./components/recorder/RecorderProvider";
import { ToastProvider } from "./components/Toaster";
import { tellNativeLanguage } from "./lib/native";
import { useSettings } from "./lib/settings";
import { HomePage } from "./pages/HomePage";
import { MeetingPage } from "./pages/MeetingPage";
import { SettingsPage } from "./pages/SettingsPage";

// Hash routing keeps deep links working on any static host, GitHub Pages included.
export function App() {
  // Every sentence is looked up while rendering, so following the settings here is what redraws the
  // whole app in the other language, without interrupting a recording.
  const { uiLanguage } = useSettings();
  useEffect(() => tellNativeLanguage(uiLanguage), [uiLanguage]);
  return (
    <HashRouter>
      <ToastProvider>
        <RecorderProvider>
          <NativeRecovery />
          <AppShell>
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/rapat/:id" element={<MeetingPage />} />
              <Route path="/pengaturan" element={<SettingsPage />} />
              <Route path="*" element={<HomePage />} />
            </Routes>
          </AppShell>
        </RecorderProvider>
      </ToastProvider>
    </HashRouter>
  );
}
