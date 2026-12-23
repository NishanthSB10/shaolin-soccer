import { App } from './game/App';
import { notice } from './game/Overlay';

const canvas = document.querySelector('canvas')!, root = document.getElementById('ui')!;
const probe = document.createElement('canvas').getContext('webgl2');
if (!probe) notice('This game needs WebGL 2', 'Your browser or graphics driver has it switched off. Use a current Chrome, Edge or Firefox on a PC, turn on "Use graphics acceleration" in the browser settings, and restart the browser.', ['Try again', () => location.reload()]);
else {
  probe.getExtension('WEBGL_lose_context')?.loseContext();
  try { (window as unknown as { __app: App }).__app = new App(canvas, root); }
  catch (e) { console.error(e); notice('The game could not start', 'Something went wrong while setting up graphics. Reload the page; if it keeps happening, update your browser and graphics driver.', ['Reload', () => location.reload()]); }
}
