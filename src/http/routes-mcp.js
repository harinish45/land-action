import { Router } from 'express';
import { handleMcpRequest, mcpToolsList } from '../mcp/mcp-core.js';
import { SERVER_INFO } from '../config.js';

export const mcpRouter = Router();

// GET /mcp — discovery metadata for browsers/clients
mcpRouter.get('/mcp', (req, res) => {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = req.headers.host || `localhost:${process.env.PORT || 3000}`;
  res.json({
    status: 'ok',
    server: SERVER_INFO,
    transports: {
      http_jsonrpc: `${proto}://${host}/mcp`,
      sse: `${proto}://${host}/mcp/sse`
    },
    total_tools: mcpToolsList.length
  });
});

// HTTP JSON-RPC 2.0 transport
mcpRouter.post('/mcp', (req, res) => {
  const response = handleMcpRequest(req.body);
  res.json(response);
});

// SSE transport: endpoint event must reflect the actual host (was hardcoded
// to localhost, which broke every non-local deployment).
mcpRouter.get('/mcp/sse', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  if (res.flushHeaders) res.flushHeaders();

  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = req.headers.host || `localhost:${process.env.PORT || 3000}`;
  const endpointUrl = `${proto}://${host}/mcp`;
  res.write(`event: endpoint\ndata: ${endpointUrl}\n\n`);

  const keepAlive = setInterval(() => res.write(': ping\n\n'), 25000);
  req.on('close', () => {
    clearInterval(keepAlive);
    res.end();
  });
});
