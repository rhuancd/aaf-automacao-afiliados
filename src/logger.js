import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const logDir = path.join(rootDir, 'logs');
fs.mkdirSync(logDir, { recursive: true });

const logFile = path.join(logDir, `bot-${new Date().toISOString().slice(0, 10)}.log`);

function write(level, message, details) {
  const suffix = details === undefined
    ? ''
    : ` ${details instanceof Error ? details.stack : JSON.stringify(details)}`;
  const line = `${new Date().toISOString()} [${level}] ${message}${suffix}`;
  console.log(line);
  fs.appendFileSync(logFile, `${line}\n`, 'utf8');
}

export const logger = {
  info: (message, details) => write('INFO', message, details),
  warn: (message, details) => write('WARN', message, details),
  error: (message, details) => write('ERROR', message, details)
};

export { rootDir };
