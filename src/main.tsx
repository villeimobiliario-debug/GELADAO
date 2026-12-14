import React from 'react';
import {createRoot} from 'react-dom/client';
import App from './App';
import PublicCatalog from './PublicCatalog';
import './styles.css';
const publicCatalog=/^\/catalogo\/?$/.test(window.location.pathname);
createRoot(document.getElementById('root')!).render(<React.StrictMode>{publicCatalog?<PublicCatalog/>:<App/>}</React.StrictMode>);
