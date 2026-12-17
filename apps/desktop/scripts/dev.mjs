import { spawn } from 'node:child_process';
import process from 'node:process';

const args = ['dev'];
const wayland =
  process.env.XDG_SESSION_TYPE === 'wayland' || Boolean(process.env.WAYLAND_DISPLAY);
if (process.platform === 'linux' && wayland) {
  args.push('--', '--ozone-platform=x11');
}

const child = spawn('electron-vite', args, {
  stdio: 'inherit',
  shell: process.platform === 'win32',
});

child.on('exit', (code, signal) => {
  if (signal) process.kill(process.pid, signal);
  else process.exit(code ?? 0);
});
