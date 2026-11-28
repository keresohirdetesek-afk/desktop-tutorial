// Üres térképcsempék a próbákhoz (8097).
import { createServer } from 'node:http';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'image/png', 'Access-Control-Allow-Origin': '*' });
  res.end(png);
}).listen(8097, '127.0.0.1', () => console.log('csempék: 8097'));
