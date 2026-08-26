// Web entry point (T-22): a thin pump. Constructs the shell on load, starts
// the render loop. Logic stays in the bootstrap; rules stay in the sim.

import { GameShell } from './bootstrap.js';
import { makeCoopConnector } from './net/coop.js';

const canvas = document.getElementById('game-canvas') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui-root') as HTMLElement;

const serverUrl = (import.meta.env.VITE_SERVER_URL as string | undefined) ?? 'ws://localhost:2567';
// ?solo=1 forces the in-browser authority (offline play, deterministic tests)
const forceSolo = new URLSearchParams(location.search).has('solo');
const shell = new GameShell(canvas, uiRoot, forceSolo ? null : makeCoopConnector(serverUrl));
shell.start();

// dev handle for poking around the shell from the console
(window as unknown as { redHollow: GameShell }).redHollow = shell;
