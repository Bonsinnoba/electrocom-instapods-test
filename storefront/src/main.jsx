import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './style.css'
import './storefront.css'
import './shopping-pages.css'
import './account-pages.css'
import './admin-config.css'
import 'leaflet/dist/leaflet.css'
import './scrollbars.css'
import { BrowserRouter } from 'react-router-dom'
import { installChunkRecovery } from './utils/chunkRecovery'

installChunkRecovery();

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)
