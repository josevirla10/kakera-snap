import React from 'react'
import ReactDOM from 'react-dom/client'
import { LanguageProvider } from '../../context/LanguageContext'
import { Settings } from './Settings'

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <LanguageProvider>
      <Settings />
    </LanguageProvider>
  </React.StrictMode>,
)
