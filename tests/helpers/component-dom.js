import {JSDOM} from 'jsdom';

// Install a DOM before react-dom/client selects its browser event implementation.
const dom = new JSDOM('<!doctype html><body></body>', {url: 'http://localhost'});
globalThis.window = dom.window;
globalThis.document = dom.window.document;
globalThis.IS_REACT_ACT_ENVIRONMENT = true;
