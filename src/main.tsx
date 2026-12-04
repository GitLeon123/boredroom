import React from 'react';
import ReactDOM from 'react-dom/client';
import './styles/tokens.css';
import './styles/base.css';
import './styles/components.css';
import './styles/shell.css';
import { WorkspaceProvider } from './storage';
import { AppShell } from './shell/AppShell';

const rootEl = document.getElementById('root');
if (!rootEl) {
  throw new Error('Root element #root not found');
}

ReactDOM.createRoot(rootEl).render(
  <React.StrictMode>
    <WorkspaceProvider>
      <AppShell />
    </WorkspaceProvider>
  </React.StrictMode>,
);
