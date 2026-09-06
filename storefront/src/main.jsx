import './electrocom_storefront_s1.css'
import React from 'react'
import ReactDOM from 'react-dom/client'
import App from './App.jsx'
import './style.css' // This ensures your styles load!
import './storefront_redesign_v3.css'
import 'leaflet/dist/leaflet.css'

import { BrowserRouter } from 'react-router-dom'
import './electrocom_s1_visual_patch.css'

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </React.StrictMode>,
)