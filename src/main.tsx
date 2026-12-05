import React from 'react'
import ReactDOM from 'react-dom/client'
import FogExperience from './FogExperience'
import './index.css'
import './records-overrides.css'
import './dark-theme.css'
import './typography.css'
import './neutral-theme.css'
import './mobile-fullscreen.css'
import { initializeTabStorage } from './tab-storage'

void initializeTabStorage().then(() => {
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <FogExperience />
    </React.StrictMode>,
  )
})
