import { App } from './game/App';
const app = new App(document.querySelector('canvas')!, document.getElementById('ui')!);
(window as unknown as { __app: App }).__app = app;
