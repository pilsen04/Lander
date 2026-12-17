// Servidor local. En Vercel, /public lo sirve el CDN y /api la función api/index.js
import express from 'express';
import api from './api/index.js';

const app = express();
app.use(express.static('public', { extensions: ['html'] }));
app.use(api);
app.listen(process.env.PORT || 3100, () => console.log('http://localhost:' + (process.env.PORT || 3100)));
