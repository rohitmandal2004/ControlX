import React from 'react';
import { MotionConfig } from 'framer-motion';
import { ControlXProvider, useControlX } from './contexts/ControlXContext';
import { AppShell } from './components/AppShell';
import { WelcomePage } from './pages/WelcomePage';
import { PairingPage } from './pages/PairingPage';
import { DashboardPage } from './pages/DashboardPage';
import { TouchpadPage } from './pages/TouchpadPage';
import { KeyboardPage } from './pages/KeyboardPage';
import { MediaPage } from './pages/MediaPage';
import { SystemPage } from './pages/SystemPage';
import { PresentationPage } from './pages/PresentationPage';
import { RemoteScreenPage } from './pages/RemoteScreenPage';
import { SettingsPage } from './pages/SettingsPage';

const ActiveScreen: React.FC = () => {
  const { screen } = useControlX();
  switch (screen) {
    case 'welcome':
      return <WelcomePage />;
    case 'pair':
      return <PairingPage />;
    case 'dashboard':
      return <DashboardPage />;
    case 'touchpad':
      return <TouchpadPage />;
    case 'keyboard':
      return <KeyboardPage />;
    case 'media':
      return <MediaPage />;
    case 'system':
      return <SystemPage />;
    case 'presentation':
      return <PresentationPage />;
    case 'screen':
      return <RemoteScreenPage />;
    case 'settings':
      return <SettingsPage />;
    default:
      return <DashboardPage />;
  }
};

export const App: React.FC = () => {
  return (
    <MotionConfig reducedMotion="user">
      <ControlXProvider>
        <AppShell>
          <ActiveScreen />
        </AppShell>
      </ControlXProvider>
    </MotionConfig>
  );
};

export default App;
