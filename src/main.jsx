import React from 'react';
import ReactDOM from 'react-dom/client';
import './planetShadow.js'; // patch three's lighting before anything compiles
import App from './App.jsx';
import './styles.css';


ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
