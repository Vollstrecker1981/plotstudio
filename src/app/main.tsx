import { createRoot } from 'react-dom/client';
import '@fontsource-variable/hanken-grotesk';
import './styles.css';
import { App } from './App';
import { Crash } from './Crash';
import { connect } from './api';

connect();
createRoot(document.getElementById('root')!).render(<Crash><App /></Crash>);
