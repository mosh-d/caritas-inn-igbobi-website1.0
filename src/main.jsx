import React from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import './utils/axios-interceptor';
import { captureReferral } from './utils/referral';
import App from './App.jsx';

// A ?ref= link from an affiliate (backend phase-110): remembered and counted.
captureReferral();

const container = document.getElementById('root');
const root = createRoot(container);

root.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
